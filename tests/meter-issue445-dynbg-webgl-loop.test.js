'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const dynamicBgMod = require('../src/renderer/dynamic-bg.js');
const { openTestBrowser } = require('./isolated-browser');

function createMockElement(tagName, ownerDoc, hooks = {}) {
  const attrs = new Map();
  const children = [];
  const listeners = new Map();
  const classSet = new Set();
  const styleProps = new Map();
  const notifyAttrChange = (attrName) => {
    if (typeof hooks.onAttributeMutation === 'function') {
      hooks.onAttributeMutation(el, attrName);
    }
  };

  const styleProxy = new Proxy({}, {
    get(_, prop) {
      if (prop === 'setProperty') return (k, v) => { styleProps.set(String(k), String(v)); notifyAttrChange('style'); };
      if (prop === 'removeProperty') return (k) => { styleProps.delete(String(k)); notifyAttrChange('style'); };
      if (prop === 'getPropertyValue') return (k) => styleProps.get(String(k)) || '';
      return styleProps.get(String(prop)) || '';
    },
    set(_, prop, val) {
      styleProps.set(String(prop), String(val));
      notifyAttrChange('style');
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
      notifyAttrChange('class');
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
      add: (...cs) => {
        let changed = false;
        for (const c of cs) {
          if (!classSet.has(c)) {
            classSet.add(c);
            changed = true;
          }
        }
        if (changed) notifyAttrChange('class');
      },
      remove: (...cs) => {
        let changed = false;
        for (const c of cs) {
          if (classSet.delete(c)) changed = true;
        }
        if (changed) notifyAttrChange('class');
      },
      toggle: (c, force) => {
        const had = classSet.has(c);
        let next = had;
        if (force === undefined) {
          if (had) { classSet.delete(c); next = false; }
          else { classSet.add(c); next = true; }
        } else if (force) {
          classSet.add(c);
          next = true;
        } else {
          classSet.delete(c);
          next = false;
        }
        if (next !== had) notifyAttrChange('class');
        return next;
      },
      contains: (c) => classSet.has(c)
    },
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      const prev = attrs.get(key);
      attrs.set(key, val);
      if (prev !== val) notifyAttrChange(key);
    },
    getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
    hasAttribute(k) { return attrs.has(String(k)); },
    removeAttribute(k) {
      const key = String(k);
      if (attrs.delete(key)) notifyAttrChange(key);
    },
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
    getBoundingClientRect() {
      if (styleProps.get('display') === 'none') {
        return { left: 0, top: 0, width: 0, height: 0 };
      }
      return { ...this.__rect };
    },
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
        if (typeof hooks.onWebGLContextCreated === 'function') {
          hooks.onWebGLContextCreated(this);
        }
        let contextLostFlag = false;
        const glCtx = {
          VERTEX_SHADER: 35633,
          FRAGMENT_SHADER: 35632,
          COMPILE_STATUS: 35713,
          LINK_STATUS: 35714,
          ARRAY_BUFFER: 34962,
          STATIC_DRAW: 35044,
          FLOAT: 5126,
          TRIANGLE_STRIP: 5,
          isContextLost: () => contextLostFlag,
          getExtension: (extName) => {
            if (extName !== 'WEBGL_lose_context') return null;
            return {
              loseContext: () => {
                if (contextLostFlag) return;
                contextLostFlag = true;
                if (typeof hooks.onWebGLContextLostByExtension === 'function') {
                  hooks.onWebGLContextLostByExtension(this);
                }
                this.dispatchEvent({ type: 'webglcontextlost', preventDefault: () => {} });
              }
            };
          },
          createShader: (t) => ({ t }),
          shaderSource: () => {},
          compileShader: () => {},
          getShaderParameter: () => true,
          deleteShader: () => {},
          createProgram: () => ({}),
          attachShader: () => {},
          linkProgram: () => {},
          getProgramParameter: () => true,
          deleteProgram: () => {},
          useProgram: () => {},
          createBuffer: () => ({}),
          bindBuffer: () => {},
          bufferData: () => {},
          deleteBuffer: () => {},
          getAttribLocation: () => 0,
          enableVertexAttribArray: () => {},
          vertexAttribPointer: () => {},
          getUniformLocation: (_, name) => name,
          viewport: (...args) => this.__glCalls.push(['viewport', ...args]),
          uniform1f: (loc, v) => this.__glCalls.push(['u1f', loc, v]),
          uniform2f: (loc, a, b) => this.__glCalls.push(['u2f', loc, a, b]),
          uniform3f: (loc, a, b, c) => this.__glCalls.push(['u3f', loc, a, b, c]),
          drawArrays: (...args) => this.__glCalls.push(['drawArrays', ...args])
        };
        return glCtx;
      }
      if (kind === '2d') {
        return {
          fillStyle: '',
          fillRect: (...args) => this.__ctx2dCalls.push(['fillRect', ...args]),
          createRadialGradient: () => ({ addColorStop: () => {} }),
          createLinearGradient: () => ({ addColorStop: () => {} })
        };
      }
      return null;
    }
  };
  return el;
}

function createInteractiveEnv() {
  let nowMs = 1000;
  let nextRafId = 1;
  const rafQueue = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const mutationObservers = [];
  let webglCreatedCount = 0;
  let webglLostExtCount = 0;
  let activeWebglCount = 0;
  let maxConcurrentWebglCount = 0;
  let pendingMicroMutationFlush = false;
  let pendingMutations = [];

  const flushMutationObservers = () => {
    pendingMicroMutationFlush = false;
    let guard = 0;
    while (pendingMutations.length > 0 && guard < 100) {
      guard += 1;
      const batch = pendingMutations.splice(0, pendingMutations.length);
      for (const obs of Array.from(mutationObservers)) {
        if (obs.disconnected) continue;
        const matched = batch.filter((m) => obs.matches(m));
        if (matched.length > 0) obs.cb(matched, obs);
      }
    }
  };

  const hooks = {
    onAttributeMutation(target, attrName) {
      pendingMutations.push({ type: 'attributes', target, attributeName: attrName });
      if (!pendingMicroMutationFlush) {
        pendingMicroMutationFlush = true;
        queueMicrotask(flushMutationObservers);
      }
    },
    onWebGLContextCreated() {
      webglCreatedCount += 1;
      activeWebglCount += 1;
      if (activeWebglCount > maxConcurrentWebglCount) {
        maxConcurrentWebglCount = activeWebglCount;
      }
    },
    onWebGLContextLostByExtension() {
      webglLostExtCount += 1;
      activeWebglCount = Math.max(0, activeWebglCount - 1);
    }
  };

  class FakeMutationObserver {
    constructor(cb) {
      this.cb = cb;
      this.targets = [];
      this.disconnected = false;
      mutationObservers.push(this);
    }
    observe(target, opts = {}) {
      this.targets.push({ target, opts });
    }
    disconnect() {
      this.disconnected = true;
      this.targets = [];
    }
    matches(record) {
      return this.targets.some(({ target, opts }) => {
        if (target !== record.target) return false;
        if (!opts.attributes) return false;
        if (Array.isArray(opts.attributeFilter) && !opts.attributeFilter.includes(record.attributeName)) {
          return false;
        }
        return true;
      });
    }
  }

  class FakeResizeObserver {
    observe() {}
    disconnect() {}
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    documentElement: null,
    head: null,
    body: null,
    createElement(tag) { return createMockElement(tag, doc, hooks); },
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
      return doc.head.querySelectorAll(sel).concat(doc.body.querySelectorAll(sel));
    },
    querySelector(sel) { return doc.querySelectorAll(sel)[0] || null; },
    getElementById(id) { return doc.querySelector(`#${id}`); }
  };

  doc.documentElement = createMockElement('html', doc, hooks);
  doc.head = createMockElement('head', doc, hooks);
  doc.body = createMockElement('body', doc, hooks);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    innerWidth: 1280,
    innerHeight: 800,
    devicePixelRatio: 1,
    performance: { now: () => nowMs },
    ResizeObserver: FakeResizeObserver,
    MutationObserver: FakeMutationObserver,
    CustomEvent: class CustomEvent {
      constructor(type, init = {}) {
        this.type = type;
        this.detail = init.detail;
      }
    },
    matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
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
    removeEventListener(ev, fn) { winListeners.get(ev)?.delete(fn); },
    dispatchEvent(evObj) {
      const set = winListeners.get(evObj.type);
      if (set) for (const fn of Array.from(set)) fn(evObj);
    }
  };

  const stepRaf = (dtMs = 16) => {
    nowMs += dtMs;
    const entries = Array.from(rafQueue.entries());
    rafQueue.clear();
    for (const [, cb] of entries) cb(nowMs);
    return entries.length;
  };

  return {
    doc,
    win,
    FakeMutationObserver,
    flushMutationObservers,
    stepRaf,
    getStats: () => ({
      webglCreatedCount,
      webglLostExtCount,
      activeWebglCount,
      maxConcurrentWebglCount
    })
  };
}

test('Issue #445: 启用动态光学背景(themeMode=auto, colorLogo=true)从欢迎页切旧会话不触发 themeObserver/WebGL 死循环', async () => {
  const env = createInteractiveEnv();
  const rootEl = env.doc.documentElement;
  rootEl.classList.add('dark');
  rootEl.setAttribute('data-theme', 'dark');

  let currentBgHex = '#181818';
  let currentFgHex = '#f4f4f5';
  const mockComputedStyle = () => ({
    backgroundColor: currentBgHex,
    color: currentFgHex,
    backgroundImage: 'none',
    position: 'relative',
    getPropertyValue: (k) => {
      if (k === '--background' || k === '--editor-background') return currentBgHex;
      if (k === '--foreground' || k === '--editor-foreground') return currentFgHex;
      if (k === '--primary') return '#3b82f6';
      return '';
    }
  });
  env.win.getComputedStyle = mockComputedStyle;

  // 构造欢迎页：带启发式匹配的 72x72 SVG（无 data-testid="welcome-logo"，切旧会话瞬间暂留在舞台）
  const stage = env.doc.createElement('div');
  stage.setAttribute('data-testid', 'conversation-view');
  const logoWrap = env.doc.createElement('div');
  const heuristicLogo = env.doc.createElement('svg');
  heuristicLogo.setAttribute('viewBox', '0 0 180 180');
  heuristicLogo.setAttribute('aria-label', 'Antigravity');
  heuristicLogo.__rect = { left: 600, top: 200, width: 72, height: 72 };
  const logoPath = env.doc.createElement('path');
  heuristicLogo.appendChild(logoPath);
  logoWrap.appendChild(heuristicLogo);
  const editor = env.doc.createElement('textarea');
  stage.appendChild(logoWrap);
  stage.appendChild(editor);
  env.doc.body.appendChild(stage);

  // 加载真实 colors.js 并把 syncHostSettingsThemeAttrs 接到真实 dynamicBgCtrl.notifyThemeChange()
  const colorsSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'colors.js'), 'utf8');
  const meterHost = env.doc.createElement('div');
  meterHost.id = 'ag-context-meter';
  let overlaySyncCount = 0;
  let fanoutCalls = 0;
  let notifyThemeCalls = 0;
  let dynBgCtrl = null;

  const sb = vm.createContext({
    console,
    Math,
    Date,
    Set,
    Map,
    Array,
    Object,
    String,
    Number,
    Boolean,
    JSON,
    Promise,
    parseInt,
    parseFloat,
    isFinite,
    isNaN,
    setTimeout: () => 1,
    clearTimeout: () => {},
    requestAnimationFrame: env.win.requestAnimationFrame.bind(env.win),
    cancelAnimationFrame: env.win.cancelAnimationFrame.bind(env.win),
    MutationObserver: env.FakeMutationObserver,
    document: env.doc,
    window: env.win,
    getComputedStyle: mockComputedStyle,
    CustomEvent: env.win.CustomEvent,
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    host: meterHost,
    state: { disposed: false },
    activeDisposers: new Set(),
    el: () => null,
    t: (k) => k,
    renderAll: () => {},
    applyHeatmapPalette: () => {},
    syncSwatchAndResetButtons: () => {},
    refreshActiveChartViews: () => {},
    syncHostChatCanvasBg: () => {},
    syncClassicTopbarHostAppearance: () => {},
    syncQuotaBoardSurfaceTheme: () => {},
    pushThemeToNativeSwarmFrame: () => {},
    syncHostSettingsThemeAttrs: () => {
      fanoutCalls += 1;
      if (dynBgCtrl) {
        notifyThemeCalls += 1;
        dynBgCtrl.notifyThemeChange();
      }
    },
    syncNativeOverlayTheme: () => { overlaySyncCount += 1; }
  });
  sb.window.matchMedia = () => ({ matches: currentBgHex === '#181818', addEventListener: () => {}, removeEventListener: () => {} });
  vm.runInContext(colorsSrc, sb);
  // 替换真实 syncNativeOverlayTheme 计数包装（colors.js 内定义了该函数）
  vm.runInContext(`
    const __origSyncNativeOverlayTheme = syncNativeOverlayTheme;
    syncNativeOverlayTheme = function() {
      __overlaySyncCounter += 1;
      return __origSyncNativeOverlayTheme.apply(this, arguments);
    };
  `, Object.assign(sb, { __overlaySyncCounter: 0 }));

  assert.equal(vm.runInContext('currentThemeMode', sb), 'auto');
  const fanoutAfterBoot = fanoutCalls;

  dynBgCtrl = dynamicBgMod.createDynamicBgController({
    document: env.doc,
    window: env.win,
    initialConfig: {
      dynamicBgEnabled: true,
      dynamicBgColorLogo: true,
      dynamicBgScope: 'canvas'
    },
    getIsLightTheme: () => vm.runInContext("resolveTheme() === 'light'", sb),
    getMainStageEl: () => stage
  });

  // 1. 欢迎页启动：挂载 1 个 WebGL Canvas、加上 ag-dynbg-active、替换启发式原 Logo 为彩色 Logo
  dynBgCtrl.start();
  await new Promise((r) => setTimeout(r, 0));
  env.flushMutationObservers();

  assert.equal(dynBgCtrl.getMetrics().activeState, 'entrance');
  assert.equal(dynBgCtrl.getMetrics().canvasMounted, true);
  assert.equal(dynBgCtrl.getMetrics().colorLogoMounted, true);
  assert.equal(heuristicLogo.style.display, 'none', '欢迎页彩色 Logo 挂载后原 SVG 被隐藏');
  assert.equal(rootEl.classList.contains('ag-dynbg-active'), true);
  assert.equal(fanoutCalls, fanoutAfterBoot, 'ag-dynbg-* 类添加绝不得触发 themeObserver -> applyTheme 扇出');
  assert.equal(notifyThemeCalls, 0, 'ag-dynbg-* 类添加绝不得回调 dynamicBgCtrl.notifyThemeChange');
  assert.equal(env.getStats().webglCreatedCount, 1);

  // 2. 空欢迎页即使移除 composer 且原 SVG 已 display:none (0x0)，重复 syncTargets/notifyThemeChange 仍稳定为 entrance
  editor.remove();
  dynBgCtrl.syncTargets();
  dynBgCtrl.notifyThemeChange();
  assert.equal(dynBgCtrl.getMetrics().activeState, 'entrance', '彩色 Logo 已替换态下不得因原 SVG 0x0 翻转为 done');
  assert.equal(env.getStats().webglCreatedCount, 1);

  // 3. 点击左侧栏旧会话（route 变为非空 /c/old-session-445，且首帧消息气泡尚未渲染、启发式 SVG 尚在 DOM 中）
  dynBgCtrl.updateHostSignal({
    route: '/c/old-session-445',
    phase: 'idle',
    isGenerating: false,
    streamingTps: 0
  });
  await new Promise((r) => setTimeout(r, 0));
  env.flushMutationObservers();

  assert.equal(dynBgCtrl.getMetrics().activeState, 'done', '切入非空旧会话路由必须立即离开欢迎页进入 done');
  assert.equal(dynBgCtrl.getMetrics().canvasMounted, false, '切入空闲旧会话后应立即卸载画布');
  assert.equal(rootEl.classList.contains('ag-dynbg-active'), false);
  assert.equal(heuristicLogo.style.display, '', '退出欢迎页后原 SVG 样式必须恢复');
  assert.equal(fanoutCalls, fanoutAfterBoot, '移除 ag-dynbg-active 绝不得触发 themeObserver 递归扇出');
  assert.equal(notifyThemeCalls, 0);
  assert.equal(env.getStats().webglCreatedCount, 1, '整个切旧会话过程 WebGL 上下文创建总次数必须严格保持 1 次，绝不震荡重建');
  assert.equal(env.getStats().webglLostExtCount, 1, '卸载画布时必须显式调用 WEBGL_lose_context.loseContext() 释放槽位');
  assert.equal(env.getStats().activeWebglCount, 0, '释放后活跃 WebGL 上下文数必须归零');

  // 4. 真实宿主切换主题（dark -> light）：themeObserver 必须仍然正常触发并通知 dynamicBgCtrl，且空闲旧会话不误重建画布
  currentBgHex = '#ffffff';
  currentFgHex = '#18181b';
  rootEl.classList.remove('dark');
  rootEl.classList.add('light');
  rootEl.setAttribute('data-theme', 'light');
  await new Promise((r) => setTimeout(r, 0));
  env.flushMutationObservers();

  assert.ok(fanoutCalls > fanoutAfterBoot, '真实宿主主题类名变更必须仍然触发 fanoutThemeToAllSurfaces');
  assert.equal(dynBgCtrl.getMetrics().isLightTheme, true, '真实宿主切浅色后 dynamicBgCtrl 必须同步 isLightTheme=true');
  assert.equal(dynBgCtrl.getMetrics().canvasMounted, false, '空闲旧会话下切主题不得误重建画布');
  assert.equal(env.getStats().webglCreatedCount, 1);

  dynBgCtrl.dispose();
});

test('Issue #445: applyTheme 无真实变化时跳过冗余 fanout，变化或 forceFanout 时正常扇出', () => {
  const env = createInteractiveEnv();
  const rootEl = env.doc.documentElement;
  rootEl.classList.add('dark');
  rootEl.setAttribute('data-theme', 'dark');
  let bg = '#181818';
  let fg = '#f4f4f5';
  const cs = () => ({
    backgroundColor: bg,
    color: fg,
    getPropertyValue: (k) => (k === '--background' ? bg : (k === '--foreground' ? fg : ''))
  });
  env.win.getComputedStyle = cs;

  let syncSettingsCount = 0;
  const meterHost = env.doc.createElement('div');
  meterHost.id = 'ag-context-meter';
  const colorsSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'colors.js'), 'utf8');
  const sb = vm.createContext({
    console, Math, Date, Set, Map, Array, Object, String, Number, Boolean, JSON, Promise,
    parseInt, parseFloat, isFinite, isNaN,
    setTimeout: () => 1, clearTimeout: () => {},
    MutationObserver: env.FakeMutationObserver,
    document: env.doc, window: env.win, getComputedStyle: cs,
    CustomEvent: env.win.CustomEvent,
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    host: meterHost, state: { disposed: false }, activeDisposers: new Set(),
    el: () => null, t: (k) => k,
    renderAll: () => {}, applyHeatmapPalette: () => {}, syncSwatchAndResetButtons: () => {},
    refreshActiveChartViews: () => {}, syncHostChatCanvasBg: () => {},
    syncClassicTopbarHostAppearance: () => {}, syncQuotaBoardSurfaceTheme: () => {},
    pushThemeToNativeSwarmFrame: () => {},
    syncHostSettingsThemeAttrs: () => { syncSettingsCount += 1; },
    __fanoutCalls: 0
  });
  vm.runInContext(colorsSrc, sb);
  vm.runInContext(`
    const __origFanout = fanoutThemeToAllSurfaces;
    fanoutThemeToAllSurfaces = function() {
      __fanoutCalls += 1;
      return __origFanout.apply(this, arguments);
    };
  `, sb);
  const afterInitSync = syncSettingsCount;
  assert.ok(afterInitSync >= 1, '首次 applyTheme 必须完成初始化扇出');

  // 重复调用无变化的 applyTheme -> 0 次冗余 fanout
  vm.runInContext('applyTheme(); applyTheme(); applyTheme();', sb);
  assert.equal(sb.__fanoutCalls, 0, '主题与表面 token 未变时不得重复触发 fanoutThemeToAllSurfaces');
  assert.equal(syncSettingsCount, afterInitSync, '主题与表面 token 未变时不得重复触发 syncHostSettingsThemeAttrs');

  // 显式 forceFanout: true -> 正常扇出 1 次
  vm.runInContext('applyTheme({ forceFanout: true });', sb);
  assert.equal(sb.__fanoutCalls, 1);

  // 同明暗下宿主换底色（surfaceSync.changed === true）-> 正常扇出 1 次
  bg = '#242933';
  vm.runInContext('applyTheme();', sb);
  assert.equal(sb.__fanoutCalls, 2, '宿主表面底色变化时必须触发 fanoutThemeToAllSurfaces');
});

test('Issue #445: 活跃画布内同主题重复 notifyThemeChange 与切主题均不销毁重建 WebGL，重入调用安全短路', () => {
  const env = createInteractiveEnv();
  const stage = env.doc.createElement('div');
  stage.setAttribute('data-testid', 'conversation-view');
  const logo = env.doc.createElement('svg');
  logo.setAttribute('data-testid', 'welcome-logo');
  logo.__rect = { left: 600, top: 200, width: 72, height: 72 };
  stage.appendChild(logo);
  env.doc.body.appendChild(stage);

  let isLight = false;
  let ctrl = null;
  let reenterOnThemeRead = false;
  ctrl = dynamicBgMod.createDynamicBgController({
    document: env.doc,
    window: env.win,
    initialConfig: { dynamicBgEnabled: true, dynamicBgColorLogo: true },
    getIsLightTheme: () => {
      if (reenterOnThemeRead && ctrl) {
        reenterOnThemeRead = false;
        ctrl.notifyThemeChange();
      }
      return isLight;
    },
    getMainStageEl: () => stage
  });

  ctrl.start();
  assert.equal(ctrl.getMetrics().activeState, 'entrance');
  assert.equal(env.getStats().webglCreatedCount, 1);

  // 同明暗下高频调用 notifyThemeChange 50 次 -> 0 次重建、0 次释放
  for (let i = 0; i < 50; i += 1) {
    ctrl.notifyThemeChange();
  }
  assert.equal(env.getStats().webglCreatedCount, 1);
  assert.equal(env.getStats().webglLostExtCount, 0);

  // 真实切换浅色 -> 原地平滑过渡，不销毁重建 WebGL
  isLight = true;
  ctrl.notifyThemeChange();
  assert.equal(ctrl.getMetrics().isLightTheme, true);
  assert.equal(env.doc.documentElement.classList.contains('ag-dynbg-light'), true);
  assert.equal(env.getStats().webglCreatedCount, 1, '切换主题时不得销毁重建 Canvas/WebGL');
  assert.equal(env.getStats().webglLostExtCount, 0);

  // 根路由 '/' 仍识别为空欢迎页，同步重入不崩溃
  reenterOnThemeRead = true;
  ctrl.updateHostSignal({ route: '/', phase: 'idle', isGenerating: false });
  assert.equal(ctrl.getMetrics().activeState, 'entrance');
  assert.equal(env.getStats().webglCreatedCount, 1);

  // WebGL context lost -> restored 复用同一 canvas 不应把即将复用的上下文再次 loseContext
  const lostBeforeRestore = env.getStats().webglLostExtCount;
  assert.equal(ctrl.simulateContextLostForTest(), '2d');
  assert.equal(ctrl.simulateContextRestoredForTest(), 'webgl');
  assert.equal(env.getStats().webglLostExtCount, lostBeforeRestore, '同 canvas restore/init 不得误调用 WEBGL_lose_context');

  // 释放时必须调用 WEBGL_lose_context 且先解绑监听避免把已销毁对象误判为 contextLost
  ctrl.dispose();
  assert.equal(env.getStats().webglLostExtCount, lostBeforeRestore + 1, 'dispose 必须调用 WEBGL_lose_context.loseContext()');
});

test('Issue #445: 活跃静置画布下同极性/跨极性切自定义主题底色正确重采重绘（0 WebGL 重建），根路由 query 与重入状态变更不丢状态', () => {
  const env = createInteractiveEnv();
  const stage = env.doc.createElement('div');
  stage.setAttribute('data-testid', 'conversation-view');
  const logo = env.doc.createElement('svg');
  logo.setAttribute('data-testid', 'welcome-logo');
  logo.__rect = { left: 600, top: 200, width: 72, height: 72 };
  stage.appendChild(logo);
  env.doc.body.appendChild(stage);

  let isLight = false;
  let rootBgVar = '#141415';
  env.win.getComputedStyle = () => ({
    backgroundColor: 'rgba(0, 0, 0, 0)',
    getPropertyValue: (k) => (k === '--background' ? rootBgVar : '')
  });

  let ctrl = null;
  let hideDuringSync = false;
  ctrl = dynamicBgMod.createDynamicBgController({
    document: env.doc,
    window: env.win,
    initialConfig: { dynamicBgEnabled: true, dynamicBgColorLogo: true, dynamicBgDotDuration: 0.8 },
    getIsLightTheme: () => {
      if (hideDuringSync && ctrl) {
        hideDuringSync = false;
        ctrl.setChatViewHidden(true);
      }
      return isLight;
    },
    getMainStageEl: () => stage
  });

  ctrl.start();
  assert.equal(ctrl.getMetrics().activeState, 'entrance');
  assert.equal(env.doc.documentElement.classList.contains('ag-dynbg-active'), true);

  // 推进虚拟时钟让开场点阵收敛至静置态（entranceSettled === true）
  for (let i = 0; i < 160; i += 1) {
    env.stepRaf(30);
  }
  assert.equal(ctrl.getMetrics().entranceSettled, true, '空欢迎页开场点阵应收敛进入静置态');
  assert.equal(ctrl.getMetrics().rafActive, false, '静置态下 rAF 应已休眠');
  const framesBeforeSamePolaritySwitch = ctrl.getMetrics().frameCount;
  assert.equal(env.getStats().webglCreatedCount, 1);

  // 1. ag-dynbg-active 激活且静置态下，同极性深色换自定义底色（#141415 -> #242933）
  rootBgVar = '#242933';
  ctrl.notifyThemeChange();
  assert.equal(ctrl.getMetrics().hostBaseHex, '#242933', 'ag-dynbg-active 激活时 notifyThemeChange 必须从 :root 变量重采宿主新底色');
  assert.ok(ctrl.getMetrics().frameCount > framesBeforeSamePolaritySwitch, '静置态下同极性底色变化必须补画一帧以刷新背景底色');
  assert.equal(env.getStats().webglCreatedCount, 1, '同极性底色更新不得重建 WebGL 上下文');
  assert.equal(env.getStats().webglLostExtCount, 0);

  // 2. 暗色 -> 暖浅色主题（#f5f2eb）：同时采到新浅色底色且不重建 WebGL
  isLight = true;
  rootBgVar = 'rgb(245 242 235)';
  ctrl.notifyThemeChange();
  assert.equal(ctrl.getMetrics().isLightTheme, true);
  assert.equal(ctrl.getMetrics().hostLightBaseHex, '#f5f2eb', '跨极性切换必须采集新极性真实底色（含现代 rgb 空格语法）');
  assert.equal(env.getStats().webglCreatedCount, 1);

  // 3. 带 query/hash 的欢迎根路由与 default 仍判定为空欢迎页
  ctrl.updateHostSignal({ route: '/?from=launcher', phase: 'idle', isGenerating: false });
  assert.equal(ctrl.getMetrics().activeState, 'entrance');
  ctrl.updateHostSignal({ route: 'default', phase: 'idle', isGenerating: false });
  assert.equal(ctrl.getMetrics().activeState, 'entrance');

  // 4. syncLifecycle 同步重入期间触发 setChatViewHidden(true) 不应丢失隐藏状态
  hideDuringSync = true;
  ctrl.syncTargets();
  assert.equal(ctrl.getMetrics().chatViewHidden, true);
  assert.equal(ctrl.getMetrics().canvasMounted, false, 'syncLifecycle 重入期间的隐藏状态变更必须落盘释放画布');
  assert.equal(env.getStats().activeWebglCount, 0);

  ctrl.dispose();
});

test('Issue #445: createDynamicBgPreviewController dispose 亦显式调用 WEBGL_lose_context 释放槽位', () => {
  const env = createInteractiveEnv();
  const root = env.doc.createElement('div');
  const sec = env.doc.createElement('div');
  sec.id = 'ag-ns-sec-dynamic-bg';
  const advBody = env.doc.createElement('div');
  advBody.id = 'ag-dbg-advanced-body';
  const card = env.doc.createElement('div');
  card.id = 'ag-dbg-preview-card';
  const stage = env.doc.createElement('div');
  stage.id = 'ag-dbg-preview-stage';
  stage.__rect = { left: 0, top: 0, width: 440, height: 132 };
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
  env.stepRaf(20);
  assert.equal(env.getStats().webglCreatedCount, 1);
  assert.equal(env.getStats().activeWebglCount, 1);

  pv.dispose();
  assert.equal(env.getStats().webglLostExtCount, 1, '预览卡 dispose 时必须显式释放 WebGL 上下文');
  assert.equal(env.getStats().activeWebglCount, 0);
});

test('Issue #445: 真实 Chromium 加载完整编译产物 meter-renderer.js 切旧会话 0 WebGL 风暴与告警', { timeout: 60000 }, async (t) => {
  const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue445-'));

  const browser = await openTestBrowser(t, homeDir, function setupHostFor445() {
    window.__ag445WebglGets = 0;
    window.__ag445LoseContextCalls = 0;
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function wrappedGetContext(type, attrs) {
      const ctx = origGetContext.call(this, type, attrs);
      if ((type === 'webgl' || type === 'experimental-webgl') && ctx) {
        window.__ag445WebglGets += 1;
        const origGetExt = typeof ctx.getExtension === 'function' ? ctx.getExtension.bind(ctx) : null;
        ctx.getExtension = function wrappedGetExtension(name) {
          const ext = origGetExt ? origGetExt(name) : null;
          if (name === 'WEBGL_lose_context' && ext && typeof ext.loseContext === 'function') {
            return {
              loseContext: () => {
                window.__ag445LoseContextCalls += 1;
                return ext.loseContext();
              },
              restoreContext: typeof ext.restoreContext === 'function' ? () => ext.restoreContext() : undefined
            };
          }
          return ext;
        };
      }
      return ctx;
    };

    document.documentElement.classList.add('dark');
    document.documentElement.setAttribute('data-theme', 'dark');
    const dynBgCfg = {
      dynamicBgEnabled: true,
      dynamicBgColorLogo: true,
      dynamicBgScope: 'canvas'
    };
    window.__AGContextMeterSettings = {
      ok: true,
      uiPreferences: {
        themeMode: 'auto',
        dynamicBg: { ...dynBgCfg },
        ...dynBgCfg
      },
      dynamicBg: { ...dynBgCfg },
      ...dynBgCfg
    };
    if (window.contextMeterAPI && typeof window.contextMeterAPI.getSettings === 'function') {
      const origGetSettings = window.contextMeterAPI.getSettings.bind(window.contextMeterAPI);
      window.contextMeterAPI.getSettings = async (...args) => {
        const base = await origGetSettings(...args);
        return {
          ...(base && typeof base === 'object' ? base : { ok: true }),
          ok: true,
          dynamicBg: { ...dynBgCfg },
          ...dynBgCfg,
          uiPreferences: {
            ...(base?.uiPreferences && typeof base.uiPreferences === 'object' ? base.uiPreferences : {}),
            themeMode: 'auto',
            dynamicBg: { ...dynBgCfg },
            ...dynBgCfg
          }
        };
      };
    }

    const stage = document.createElement('div');
    stage.setAttribute('data-testid', 'conversation-view');
    stage.style.cssText = 'position:fixed;left:232px;top:32px;width:880px;height:760px;background:#181818;';
    const logoWrap = document.createElement('div');
    logoWrap.style.cssText = 'display:flex;justify-content:center;align-items:center;margin-top:160px;';
    logoWrap.innerHTML = '<svg viewBox="0 0 180 180" width="72" height="72" aria-label="Antigravity"><path d="M20 150 L90 20 L160 150 Z" fill="#fff"/></svg>';
    const editor = document.createElement('textarea');
    editor.className = 'surface-composer';
    stage.appendChild(logoWrap);
    stage.appendChild(editor);
    document.body.appendChild(stage);
  });
  t.after(() => {
    try { fs.rmSync(homeDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 80 }); } catch { }
  });
  if (!browser) return;

  const consoleWarnings = [];
  browser.cdp.ws.addEventListener('message', (ev) => {
    try {
      const msg = JSON.parse(String(ev.data || ''));
      if (msg.method === 'Runtime.consoleAPICalled') {
        const txt = (msg.params?.args || []).map((a) => String(a?.value ?? a?.description ?? '')).join(' ');
        if (/Too many active WebGL contexts/i.test(txt)) consoleWarnings.push(txt);
      } else if (msg.method === 'Log.entryAdded') {
        const txt = String(msg.params?.entry?.text || '');
        if (/Too many active WebGL contexts/i.test(txt)) consoleWarnings.push(txt);
      }
    } catch { }
  });
  await browser.cdp.send('Log.enable').catch(() => {});

  const res = await browser.evaluate(`(async () => {
    const deadline = Date.now() + 8000;
    while (!window.__AGContextMeter?.dynamicBg && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 40));
    }
    const api = window.__AGContextMeter?.dynamicBg;
    if (!api) return { missingApi: true };

    const activeDeadline = Date.now() + 4000;
    while (api.getMetrics()?.activeState !== 'entrance' && Date.now() < activeDeadline) {
      await new Promise((r) => setTimeout(r, 40));
    }

    const beforeSwitch = api.getMetrics();
    const webglBeforeSwitch = window.__ag445WebglGets;

    // 模拟点击左侧栏旧会话：路由切到 /c/old-session-445，同时启发式 SVG 尚未卸载、消息气泡尚未渲染
    api.updateHostSignal({
      route: '/c/old-session-445',
      phase: 'idle',
      isGenerating: false,
      streamingTps: 0
    });
    await new Promise((r) => setTimeout(r, 350));

    const afterSwitch = api.getMetrics();
    return {
      missingApi: false,
      beforeSwitch,
      afterSwitch,
      webglBeforeSwitch,
      webglAfterSwitch: window.__ag445WebglGets,
      loseContextCalls: window.__ag445LoseContextCalls,
      hasActiveClassAfter: document.documentElement.classList.contains('ag-dynbg-active')
    };
  })()`);

  assert.equal(res.missingApi, false, 'meter-renderer.js 必须正常挂载 window.__AGContextMeter.dynamicBg');
  assert.equal(res.beforeSwitch.activeState, 'entrance');
  assert.equal(res.afterSwitch.activeState, 'done', '切入旧会话后必须稳定停在 done');
  assert.equal(res.afterSwitch.canvasMounted, false, '切入旧会话后必须卸载画布');
  assert.equal(res.hasActiveClassAfter, false, '切入旧会话后必须移除 ag-dynbg-active');
  assert.equal(res.webglAfterSwitch, res.webglBeforeSwitch, '切入旧会话后 350ms 内 WebGL 上下文重建次数必须严格为 0');
  if (res.webglBeforeSwitch > 0) {
    assert.ok(res.loseContextCalls >= 1, '销毁 WebGL 画布时必须调用 WEBGL_lose_context.loseContext()');
  }
  assert.equal(consoleWarnings.length, 0, `不得出现 WebGL 上下文超限告警: ${consoleWarnings.join('; ')}`);
});

