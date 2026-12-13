'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const core = require(path.join(ROOT, 'lib', 'meter-core.js'));
const { generateMeterPreloadCode } = require(path.join(ROOT, 'lib', 'modular-installer.js'));
const {
  resolveTargetWindow,
  createWindowDragController,
  registerMeterIpcHandlers,
  MAIN_CAPABILITIES
} = require(path.join(ROOT, 'lib', 'meter-main.js'));

function createFakeLocalEvent(sender) {
  return {
    sender,
    senderFrame: { url: 'http://127.0.0.1:43123/c/11111111-1111-1111-1111-111111111111' }
  };
}

function createMockBaseWindow({
  id = 1,
  bounds = { x: 100, y: 80, width: 1200, height: 800 },
  restoredBounds = { x: 120, y: 90, width: 1000, height: 700 },
  maximized = false,
  fullScreen = false,
  destroyed = false,
  withSetBounds = true,
  contentView = null
} = {}) {
  let curBounds = { ...bounds };
  let isMax = Boolean(maximized);
  let isFs = Boolean(fullScreen);
  let isDest = Boolean(destroyed);
  const calls = {
    setBounds: [],
    setPosition: [],
    maximize: 0,
    unmaximize: 0
  };
  const win = {
    id,
    contentView,
    calls,
    isDestroyed: () => isDest,
    setDestroyed: (v) => { isDest = Boolean(v); },
    isFullScreen: () => isFs,
    setFullScreen: (v) => { isFs = Boolean(v); },
    isMaximized: () => isMax,
    getBounds: () => ({ ...curBounds }),
    maximize() {
      calls.maximize += 1;
      isMax = true;
      curBounds = { x: 0, y: 0, width: 1920, height: 1040 };
    },
    unmaximize() {
      calls.unmaximize += 1;
      isMax = false;
      curBounds = { ...restoredBounds };
    },
    setPosition(x, y) {
      calls.setPosition.push({ x, y });
      curBounds = { ...curBounds, x, y };
    }
  };
  if (withSetBounds) {
    win.setBounds = (next) => {
      calls.setBounds.push({ ...next });
      curBounds = { ...next };
    };
  }
  return win;
}

test('Issue #266: preload bridge exposes windowDragAction and windowDragMove with exact IPC channels', () => {
  const preloadCode = generateMeterPreloadCode();
  assert.ok(
    preloadCode.includes('windowDragAction: (payload) => electron_1.ipcRenderer.invoke("context-meter:window-drag-action", payload)'),
    'preload must expose windowDragAction via ipcRenderer.invoke'
  );
  assert.ok(
    preloadCode.includes('windowDragMove: (payload) => electron_1.ipcRenderer.send("context-meter:window-drag-move", payload)'),
    'preload must expose windowDragMove via ipcRenderer.send'
  );
  assert.equal(MAIN_CAPABILITIES.windowDrag, true);

  // 同时验证 registerMeterIpcHandlers 绑定两个通道
  const handleChannels = new Map();
  const onChannels = new Map();
  registerMeterIpcHandlers({
    handle(ch, fn) { handleChannels.set(ch, fn); },
    on(ch, fn) { onChannels.set(ch, fn); }
  });
  assert.equal(typeof handleChannels.get('context-meter:window-drag-action'), 'function');
  assert.equal(typeof onChannels.get('context-meter:window-drag-move'), 'function');
});

test('Issue #266: resolveTargetWindow recursively locates parent BaseWindow via contentView.children (with cycle guard)', () => {
  const targetSender = {
    id: 42,
    getURL: () => 'http://127.0.0.1:43123/'
  };
  const otherSender = {
    id: 7,
    getURL: () => 'http://127.0.0.1:43123/'
  };

  // 构造嵌套视图树及环形引用，确保递归反查不死循环且准确命中顶层 BaseWindow
  const hubWcv = { webContents: { id: 42 } };
  const nestedGroup = { children: [hubWcv] };
  const rootContentView = { children: [{ webContents: otherSender }, nestedGroup] };
  nestedGroup.children.push(rootContentView); // 故意制造环引用

  const baseWin = createMockBaseWindow({
    id: 101,
    contentView: rootContentView
  });
  const unrelatedWin = createMockBaseWindow({
    id: 102,
    contentView: { children: [{ webContents: otherSender }] }
  });

  const mockElectron = {
    BrowserWindow: {
      fromWebContents: () => null,
      getAllWindows: () => []
    },
    BaseWindow: {
      getAllWindows: () => [unrelatedWin, baseWin]
    }
  };

  const resolved = resolveTargetWindow(targetSender, {
    electron: mockElectron,
    hostUtils: null
  });
  assert.equal(resolved, baseWin, 'must resolve top-level BaseWindow when BrowserWindow.fromWebContents and hostUtils are unavailable');

  // 已销毁窗口必须忽略
  baseWin.setDestroyed(true);
  const afterDestroy = resolveTargetWindow(targetSender, {
    electron: mockElectron,
    hostUtils: null
  });
  assert.equal(afterDestroy, null, 'must ignore destroyed BaseWindow');
});

test('Issue #266: normal drag locks width/height using main-process screen cursor, isolates senders, and falls back to setPosition', () => {
  let cursor = { x: 500, y: 120 };
  const senderA = {
    id: 11,
    getURL: () => 'http://127.0.0.1:43123/',
    _onceHandlers: new Map(),
    once(ev, fn) { this._onceHandlers.set(ev, fn); }
  };
  const senderB = {
    id: 22,
    getURL: () => 'http://127.0.0.1:43123/',
    once() { }
  };

  const winA = createMockBaseWindow({
    id: 201,
    bounds: { x: 100, y: 80, width: 1280, height: 820 },
    contentView: { children: [{ webContents: senderA }] }
  });
  const winB = createMockBaseWindow({
    id: 202,
    bounds: { x: 300, y: 200, width: 900, height: 600 },
    withSetBounds: false,
    contentView: { children: [{ webContents: senderB }] }
  });

  const ctrl = createWindowDragController({
    electron: {
      screen: { getCursorScreenPoint: () => ({ ...cursor }) },
      BrowserWindow: { fromWebContents: () => null, getAllWindows: () => [] },
      BaseWindow: { getAllWindows: () => [winA, winB] }
    },
    hostUtils: null
  });

  const evA = createFakeLocalEvent(senderA);
  const evB = createFakeLocalEvent(senderB);

  // 开始拖拽窗口 A
  const startA = ctrl.handleAction(evA, { action: 'start', screenX: 1, screenY: 1, clientY: 16 });
  assert.deepEqual(startA, { ok: true, maximized: false });
  assert.equal(ctrl.getSessionCount(), 1);

  // 移动光标 (+145, +63)，故意传入错误的渲染层 DPI 偏移坐标，验证主进程以 screen.getCursorScreenPoint 为准并锁死宽高
  cursor = { x: 645, y: 183 };
  const moveA = ctrl.handleMove(evA, { action: 'move', screenX: 9999, screenY: 9999 });
  assert.equal(moveA.ok, true);
  assert.deepEqual(winA.calls.setBounds[0], { x: 245, y: 143, width: 1280, height: 820 });

  // 同时开始拖拽无 setBounds 的窗口 B，验证多窗口会话隔离及 setPosition 回退
  cursor = { x: 400, y: 220 };
  assert.equal(ctrl.handleAction(evB, { action: 'start', clientY: 20 }).ok, true);
  assert.equal(ctrl.getSessionCount(), 2);

  cursor = { x: 460, y: 270 };
  const moveB = ctrl.handleMove(evB, { action: 'move' });
  assert.equal(moveB.ok, true);
  assert.deepEqual(winB.calls.setPosition[0], { x: 360, y: 250 });
  assert.equal(winA.calls.setBounds.length, 1, 'dragging window B must not mutate window A');

  // 结束窗口 A 会话，验证窗口 B 会话仍在，且 senderA destroyed 清理安全
  assert.deepEqual(ctrl.handleAction(evA, { action: 'end' }), { ok: true });
  assert.equal(ctrl.hasSession(senderA), false);
  assert.equal(ctrl.hasSession(senderB), true);

  // 再次 start 后触发 senderA destroyed 自动回收
  cursor = { x: 500, y: 120 };
  assert.equal(ctrl.handleAction(evA, { action: 'start' }).ok, true);
  assert.equal(ctrl.hasSession(senderA), true);
  senderA._onceHandlers.get('destroyed')?.();
  assert.equal(ctrl.hasSession(senderA), false, 'destroyed sender must release drag session automatically');
});

test('Issue #266: maximized window ignores <5px jitter, unmaximizes beyond 5px with proportional cursor snap, and supports double-click toggle', () => {
  let cursor = { x: 960, y: 18 };
  const sender = { id: 33, getURL: () => 'http://127.0.0.1:43123/' };
  const win = createMockBaseWindow({
    id: 301,
    bounds: { x: 0, y: 0, width: 1920, height: 1040 },
    restoredBounds: { x: 150, y: 100, width: 1000, height: 700 },
    maximized: true,
    contentView: { children: [{ webContents: sender }] }
  });

  const ctrl = createWindowDragController({
    electron: {
      screen: { getCursorScreenPoint: () => ({ ...cursor }) },
      BrowserWindow: { fromWebContents: () => null, getAllWindows: () => [] },
      BaseWindow: { getAllWindows: () => [win] }
    },
    hostUtils: null
  });
  const ev = createFakeLocalEvent(sender);

  const startRes = ctrl.handleAction(ev, { action: 'start', clientY: 18 });
  assert.deepEqual(startRes, { ok: true, maximized: true });

  // 微抖 3px（hypot(3, 2) = 3.605 < 5）不应解除最大化
  cursor = { x: 963, y: 20 };
  const jitterRes = ctrl.handleMove(ev, { action: 'move' });
  assert.equal(jitterRes.ok, true);
  assert.equal(jitterRes.skipped, true);
  assert.equal(win.calls.unmaximize, 0);
  assert.equal(win.calls.setBounds.length, 0);

  // 拖动超过 5px：x 移动 +20，y 移动 +12
  // ratioX = (960 - 0) / 1920 = 0.5 -> anchorX = Math.round(980 - 1000 * 0.5) = 480, anchorY = Math.round(30 - 18) = 12
  cursor = { x: 980, y: 30 };
  const snapRes = ctrl.handleMove(ev, { action: 'move' });
  assert.equal(snapRes.ok, true);
  assert.equal(snapRes.unmaximized, true);
  assert.equal(win.calls.unmaximize, 1);
  assert.deepEqual(win.calls.setBounds[0], { x: 480, y: 12, width: 1000, height: 700 });

  // 解除最大化后继续拖动 (+40, +50)，应基于新锚点平滑移动并锁死 1000x700
  cursor = { x: 1020, y: 80 };
  const followRes = ctrl.handleMove(ev, { action: 'move' });
  assert.equal(followRes.ok, true);
  assert.deepEqual(win.calls.setBounds[1], { x: 520, y: 62, width: 1000, height: 700 });

  ctrl.handleAction(ev, { action: 'end' });

  // 双击 toggle-maximize：当前非最大化 -> 最大化 -> 再次双击还原
  const toggle1 = ctrl.handleAction(ev, { action: 'toggle-maximize' });
  assert.deepEqual(toggle1, { ok: true, maximized: true });
  assert.equal(win.calls.maximize, 1);

  const toggle2 = ctrl.handleAction(ev, { action: 'toggle-maximize' });
  assert.deepEqual(toggle2, { ok: true, maximized: false });
  assert.equal(win.calls.unmaximize, 2);

  // 全屏态拒绝 start 与 toggle-maximize
  win.setFullScreen(true);
  assert.deepEqual(ctrl.handleAction(ev, { action: 'start' }), { ok: false, reason: 'unavailable' });
  assert.deepEqual(ctrl.handleAction(ev, { action: 'toggle-maximize' }), { ok: false, reason: 'unavailable' });
});

function createRendererDragHarness({ platform = 'Win32', includeExplicitControlsRect = true, windowWidth = 1280 } = {}) {
  const rendererSource = fs.readFileSync(path.join(ROOT, 'lib', 'meter-renderer.js'), 'utf8');
  const winListeners = new Map();
  const docListeners = new Map();
  const rafQueue = [];
  let nextRafId = 1;

  const actionCalls = [];
  const moveCalls = [];

  function makeNode(tag, {
    id = '',
    className = '',
    attrs = {},
    rect = { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 },
    appRegion = '',
    parent = null
  } = {}) {
    const attrMap = new Map(Object.entries(attrs));
    if (id) attrMap.set('id', id);
    if (className) attrMap.set('class', className);
    const node = {
      nodeType: 1,
      tagName: String(tag || 'DIV').toUpperCase(),
      style: {
        display: '',
        opacity: '',
        setProperty() { },
        removeProperty() { },
        getPropertyValue() { return ''; }
      },
      children: [],
      hidden: false,
      textContent: '',
      parentElement: parent,
      parentNode: parent,
      _appRegion: appRegion,
      _rect: rect,
      get id() { return attrMap.get('id') || ''; },
      set id(v) { attrMap.set('id', String(v || '')); },
      get className() { return attrMap.get('class') || ''; },
      set className(v) { attrMap.set('class', String(v || '')); },
      classList: {
        add(c) {
          const cur = (attrMap.get('class') || '').split(/\s+/).filter(Boolean);
          if (!cur.includes(c)) cur.push(c);
          attrMap.set('class', cur.join(' '));
        },
        remove(c) {
          const cur = (attrMap.get('class') || '').split(/\s+/).filter((x) => x && x !== c);
          attrMap.set('class', cur.join(' '));
        },
        contains(c) {
          return (attrMap.get('class') || '').split(/\s+/).includes(c);
        }
      },
      addEventListener() { },
      removeEventListener() { },
      setAttribute(k, v) { attrMap.set(k, String(v)); },
      getAttribute(k) { return attrMap.has(k) ? attrMap.get(k) : null; },
      removeAttribute(k) { attrMap.delete(k); },
      appendChild(child) {
        if (child) {
          child.parentElement = this;
          child.parentNode = this;
          this.children.push(child);
        }
        return child;
      },
      remove() { },
      replaceChildren() { this.children = []; },
      querySelectorAll() { return []; },
      querySelector() { return null; },
      getBoundingClientRect() { return { ...this._rect }; },
      matches(selector) {
        const parts = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
        const tagLower = this.tagName.toLowerCase();
        const myId = this.id;
        const myClasses = String(this.className || '').split(/\s+/).filter(Boolean);
        for (const p of parts) {
          if (p === tagLower) return true;
          if (p.startsWith('#') && myId === p.slice(1)) return true;
          if (p.startsWith('.') && myClasses.includes(p.slice(1))) return true;
          const attrEq = p.match(/^\[([a-zA-Z0-9_-]+)="([^"]+)"\]$/);
          if (attrEq && this.getAttribute(attrEq[1]) === attrEq[2]) return true;
          const attrContains = p.match(/^\[([a-zA-Z0-9_-]+)\*="([^"]+)"(?:\s+i)?\]$/);
          if (attrContains) {
            const actual = String(this.getAttribute(attrContains[1]) || '');
            if (p.includes(' i]') ? actual.toLowerCase().includes(attrContains[2].toLowerCase()) : actual.includes(attrContains[2])) {
              return true;
            }
          }
          const attrPresence = p.match(/^\[([a-zA-Z0-9_-]+)\]$/);
          if (attrPresence && this.getAttribute(attrPresence[1]) !== null) return true;
          const tagClassContains = p.match(/^([a-z]+)\[class\*="([^"]+)"(?:\s+i)?\]$/i);
          if (tagClassContains && tagLower === tagClassContains[1].toLowerCase()) {
            const actual = String(this.className || '');
            if (actual.toLowerCase().includes(tagClassContains[2].toLowerCase())) return true;
          }
        }
        return false;
      }
    };
    if (parent) parent.appendChild(node);
    return node;
  }

  const bodyEl = makeNode('body');
  const htmlEl = makeNode('html');
  htmlEl.appendChild(bodyEl);

  const topbarEl = makeNode('div', {
    attrs: { 'data-testid': 'title-menu-bar' },
    rect: { left: 0, top: 0, width: windowWidth, height: 36, right: windowWidth, bottom: 36 },
    parent: bodyEl
  });
  const blankSpacerEl = makeNode('div', {
    className: 'topbar-blank-spacer',
    rect: { left: 260, top: 0, width: 600, height: 36, right: 860, bottom: 36 },
    parent: topbarEl
  });
  const menuBtnEl = makeNode('button', {
    attrs: { 'data-testid': 'title-menu-bar-item' },
    rect: { left: 40, top: 4, width: 50, height: 28, right: 90, bottom: 32 },
    parent: topbarEl
  });
  const capsuleHostEl = makeNode('div', {
    id: 'ag-om-main-capsule-host',
    rect: { left: 500, top: 4, width: 120, height: 28, right: 620, bottom: 32 },
    parent: topbarEl
  });
  const capsuleInnerEl = makeNode('span', {
    className: 'capsule-label',
    rect: { left: 510, top: 8, width: 80, height: 20, right: 590, bottom: 28 },
    parent: capsuleHostEl
  });
  const noDragChildEl = makeNode('div', {
    className: 'custom-widget',
    appRegion: 'no-drag',
    rect: { left: 700, top: 4, width: 80, height: 28, right: 780, bottom: 32 },
    parent: topbarEl
  });
  const windowControlsEl = includeExplicitControlsRect
    ? makeNode('div', {
      attrs: { 'data-testid': 'custom-window-controls' },
      rect: { left: windowWidth - 138, top: 0, width: 138, height: 36, right: windowWidth, bottom: 36 },
      parent: topbarEl
    })
    : null;
  const chatBodyEl = makeNode('div', {
    className: 'chat-main-content',
    rect: { left: 0, top: 36, width: windowWidth, height: 764, right: windowWidth, bottom: 800 },
    parent: bodyEl
  });

  const allDomNodes = [
    topbarEl,
    blankSpacerEl,
    menuBtnEl,
    capsuleHostEl,
    capsuleInnerEl,
    noDragChildEl,
    ...(windowControlsEl ? [windowControlsEl] : []),
    chatBodyEl
  ];

  const shadowEls = new Map();
  const docElements = new Map();
  const makeShadowEl = () => {
    const el = makeNode('div');
    el.attachShadow = () => ({
      set innerHTML(_v) { },
      getElementById(id) {
        if (!shadowEls.has(id)) shadowEls.set(id, makeNode('div', { id }));
        return shadowEls.get(id);
      },
      querySelectorAll() { return []; },
      querySelector() { return null; }
    });
    return el;
  };

  const timers = [];
  const docObj = {
    hidden: false,
    body: bodyEl,
    documentElement: htmlEl,
    head: makeNode('head'),
    createElement: () => makeShadowEl(),
    getElementById: (id) => docElements.get(id) || allDomNodes.find((n) => n.id === id) || null,
    querySelectorAll: (sel) => allDomNodes.filter((n) => n.matches(sel)),
    querySelector: (sel) => allDomNodes.find((n) => n.matches(sel)) || null,
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      for (const fn of Array.from(docListeners.get(ev.type) || [])) fn(ev);
    }
  };

  const winObj = {
    innerWidth: windowWidth,
    innerHeight: 800,
    __APP_CONFIG__: { csrfToken: 'test-token' },
    contextMeterAPI: {
      scan: () => new Promise(() => { }),
      windowDragAction: (payload) => {
        actionCalls.push(payload);
        return Promise.resolve({ ok: true, maximized: false });
      },
      windowDragMove: (payload) => {
        moveCalls.push(payload);
      }
    },
    getComputedStyle(node) {
      return {
        webkitAppRegion: node?._appRegion || '',
        getPropertyValue(prop) {
          if (prop === '-webkit-app-region' || prop === 'app-region') return node?._appRegion || '';
          return '';
        }
      };
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      for (const fn of Array.from(winListeners.get(ev.type) || [])) fn(ev);
    }
  };

  const sandbox = {
    location: { protocol: 'http:', hostname: '127.0.0.1', pathname: '/c/11111111-1111-1111-1111-111111111111', hash: '' },
    navigator: { platform, userAgent: platform === 'MacIntel' ? 'Macintosh' : 'Windows NT 10.0' },
    document: docObj,
    window: winObj,
    __AGContextMeterCore: core,
    AbortController,
    Date,
    Math,
    URL,
    CustomEvent: function CustomEvent(type, init = {}) { return { type, detail: init.detail }; },
    console: { log() { }, warn() { }, error() { }, debug() { } },
    setTimeout(fn) { const id = timers.length + 1; timers.push(fn); return id; },
    clearTimeout() { },
    setInterval() { return 1; },
    clearInterval() { },
    requestAnimationFrame(fn) {
      const id = nextRafId++;
      rafQueue.push({ id, fn });
      return id;
    },
    cancelAnimationFrame(id) {
      const idx = rafQueue.findIndex((item) => item.id === id);
      if (idx >= 0) rafQueue.splice(idx, 1);
    },
    fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({}) })
  };
  sandbox.globalThis = sandbox;
  sandbox.window.document = docObj;
  sandbox.window.navigator = sandbox.navigator;
  sandbox.window.location = sandbox.location;

  vm.runInNewContext(rendererSource, sandbox);

  const flushRaf = () => {
    const batch = rafQueue.splice(0, rafQueue.length);
    for (const item of batch) item.fn();
  };

  const makeMouseEvent = (type, target, {
    button = 0,
    buttons = 1,
    clientX = 400,
    clientY = 18,
    screenX = 500,
    screenY = 118,
    ctrlKey = false,
    altKey = false,
    shiftKey = false,
    metaKey = false
  } = {}) => {
    const pathChain = [];
    let cur = target;
    while (cur) {
      pathChain.push(cur);
      cur = cur.parentElement || null;
    }
    pathChain.push(docObj, winObj);
    return {
      type,
      target,
      button,
      buttons,
      clientX,
      clientY,
      screenX,
      screenY,
      ctrlKey,
      altKey,
      shiftKey,
      metaKey,
      composedPath: () => pathChain
    };
  };

  return {
    sandbox,
    winObj,
    docObj,
    winListeners,
    docListeners,
    actionCalls,
    moveCalls,
    flushRaf,
    makeMouseEvent,
    nodes: {
      topbarEl,
      blankSpacerEl,
      menuBtnEl,
      capsuleHostEl,
      capsuleInnerEl,
      noDragChildEl,
      windowControlsEl,
      chatBodyEl
    }
  };
}

test('Issue #266: renderer blank-area guard prevents false triggers on buttons, capsules, no-drag nodes, window controls, 5px resize edges, chat area, and macOS', () => {
  const h = createRendererDragHarness({ platform: 'Win32', includeExplicitControlsRect: true, windowWidth: 1280 });
  const meter = h.sandbox.__AGContextMeter;
  assert.ok(meter, 'renderer must mount __AGContextMeter');
  assert.equal(meter.getTopbarDragFallbackStateForTest().enabled, true);

  // 1) 顶栏真实空白区 -> 允许
  assert.equal(
    meter.isSafeTopbarBlankDragEventForTest(h.makeMouseEvent('mousedown', h.nodes.blankSpacerEl, { clientX: 400, clientY: 18 })),
    true,
    'blank topbar spacer at (400, 18) must be draggable'
  );
  // 2) 顶栏根容器本身空白处 -> 允许
  assert.equal(
    meter.isSafeTopbarBlankDragEventForTest(h.makeMouseEvent('mousedown', h.nodes.topbarEl, { clientX: 320, clientY: 20 })),
    true,
    'blank topbar root container must be draggable'
  );
  // 3) 顶栏按钮 -> 拒绝
  assert.equal(
    meter.isSafeTopbarBlankDragEventForTest(h.makeMouseEvent('mousedown', h.nodes.menuBtnEl, { clientX: 60, clientY: 18 })),
    false,
    'topbar button must not trigger window drag'
  );
  // 4) 插件胶囊及其内部文字 -> 拒绝
  assert.equal(
    meter.isSafeTopbarBlankDragEventForTest(h.makeMouseEvent('mousedown', h.nodes.capsuleInnerEl, { clientX: 540, clientY: 18 })),
    false,
    'plugin capsule child must not trigger window drag'
  );
  // 5) CSS webkitAppRegion: no-drag 子节点 -> 拒绝
  assert.equal(
    meter.isSafeTopbarBlankDragEventForTest(h.makeMouseEvent('mousedown', h.nodes.noDragChildEl, { clientX: 730, clientY: 18 })),
    false,
    'no-drag computed style child must not trigger window drag'
  );
  // 6) 右上角自定义窗口控制按钮区 -> 拒绝
  assert.equal(
    meter.isSafeTopbarBlankDragEventForTest(h.makeMouseEvent('mousedown', h.nodes.topbarEl, { clientX: 1180, clientY: 18 })),
    false,
    'top-right custom-window-controls zone must not trigger window drag'
  );
  // 7) 顶部 5px 系统缩放带 -> 拒绝
  assert.equal(
    meter.isSafeTopbarBlankDragEventForTest(h.makeMouseEvent('mousedown', h.nodes.blankSpacerEl, { clientX: 400, clientY: 5 })),
    false,
    'top 5px resize edge must not trigger window drag'
  );
  // 8) 左/右 5px 边缘 -> 拒绝
  assert.equal(
    meter.isSafeTopbarBlankDragEventForTest(h.makeMouseEvent('mousedown', h.nodes.topbarEl, { clientX: 4, clientY: 18 })),
    false,
    'left 5px resize edge must not trigger window drag'
  );
  assert.equal(
    meter.isSafeTopbarBlankDragEventForTest(h.makeMouseEvent('mousedown', h.nodes.topbarEl, { clientX: 1276, clientY: 18 })),
    false,
    'right 5px resize edge must not trigger window drag'
  );
  // 9) 聊天正文区 -> 拒绝
  assert.equal(
    meter.isSafeTopbarBlankDragEventForTest(h.makeMouseEvent('mousedown', h.nodes.chatBodyEl, { clientX: 400, clientY: 120 })),
    false,
    'chat body area must never trigger window drag'
  );
  // 10) 非左键或带修饰键 -> 拒绝
  assert.equal(
    meter.isSafeTopbarBlankDragEventForTest(h.makeMouseEvent('mousedown', h.nodes.blankSpacerEl, { button: 2, clientX: 400, clientY: 18 })),
    false,
    'right click must not trigger window drag'
  );
  assert.equal(
    meter.isSafeTopbarBlankDragEventForTest(h.makeMouseEvent('mousedown', h.nodes.blankSpacerEl, { ctrlKey: true, clientX: 400, clientY: 18 })),
    false,
    'modifier key click must not trigger window drag'
  );

  // 无显式窗控 DOM 时，右侧 140px 兜底区拒绝拖拽
  const hFallback = createRendererDragHarness({ platform: 'Win32', includeExplicitControlsRect: false, windowWidth: 1280 });
  assert.equal(
    hFallback.sandbox.__AGContextMeter.isSafeTopbarBlankDragEventForTest(
      hFallback.makeMouseEvent('mousedown', hFallback.nodes.topbarEl, { clientX: 1150, clientY: 18 })
    ),
    false,
    'rightmost 140px fallback window-controls reserve must be excluded'
  );

  // macOS 平台不启用回退拖拽
  const hMac = createRendererDragHarness({ platform: 'MacIntel', windowWidth: 1280 });
  assert.equal(hMac.sandbox.__AGContextMeter.getTopbarDragFallbackStateForTest().enabled, false);
  assert.equal(hMac.winListeners.get('mousedown')?.size || 0, 0);
  assert.equal(hMac.winListeners.get('dblclick')?.size || 0, 0);

  meter.dispose();
  hFallback.sandbox.__AGContextMeter.dispose();
  hMac.sandbox.__AGContextMeter.dispose();
});

test('Issue #266: renderer attaches zero idle mousemove listeners and cleans up completely on mouseup, blur, buttons===0, plugin suspend, and dispose', async () => {
  const h = createRendererDragHarness({ platform: 'Win32' });
  const meter = h.sandbox.__AGContextMeter;

  // 记录空闲基线 mousemove 监听器数量（应包含 0 个顶栏拖拽临时监听）
  const baselineMoveCount = h.winListeners.get('mousemove')?.size || 0;
  assert.equal(meter.getTopbarDragFallbackStateForTest().tempListenersBound, false);
  assert.equal(meter.getTopbarDragFallbackStateForTest().dragging, false);

  // 场景 A：按下 -> 多次 mousemove 合帧 -> mouseup 松手
  h.winObj.dispatchEvent(h.makeMouseEvent('mousedown', h.nodes.blankSpacerEl, { clientX: 400, clientY: 18, screenX: 500, screenY: 118 }));
  assert.equal(meter.getTopbarDragFallbackStateForTest().dragging, true);
  assert.equal(meter.getTopbarDragFallbackStateForTest().tempListenersBound, true);
  assert.equal((h.winListeners.get('mousemove')?.size || 0), baselineMoveCount + 1);
  assert.equal(h.actionCalls.at(-1)?.action, 'start');

  // 同一帧连续 3 次 mousemove 应合并为 1 次 windowDragMove
  h.winObj.dispatchEvent(h.makeMouseEvent('mousemove', h.nodes.blankSpacerEl, { buttons: 1, screenX: 510, screenY: 120 }));
  h.winObj.dispatchEvent(h.makeMouseEvent('mousemove', h.nodes.blankSpacerEl, { buttons: 1, screenX: 525, screenY: 130 }));
  h.winObj.dispatchEvent(h.makeMouseEvent('mousemove', h.nodes.blankSpacerEl, { buttons: 1, screenX: 540, screenY: 145 }));
  assert.equal(h.moveCalls.length, 0, 'moves should be coalesced until rAF flushes');
  h.flushRaf();
  assert.equal(h.moveCalls.length, 1);
  assert.equal(h.moveCalls[0].screenX, 540);
  assert.equal(h.moveCalls[0].screenY, 145);

  // mouseup 松手 -> 立刻移除临时监听并发送 end
  h.winObj.dispatchEvent({ type: 'mouseup' });
  assert.equal(meter.getTopbarDragFallbackStateForTest().dragging, false);
  assert.equal(meter.getTopbarDragFallbackStateForTest().tempListenersBound, false);
  assert.equal((h.winListeners.get('mousemove')?.size || 0), baselineMoveCount);
  assert.equal(h.actionCalls.at(-1)?.action, 'end');

  // 场景 B：blur 失焦清理
  h.winObj.dispatchEvent(h.makeMouseEvent('mousedown', h.nodes.blankSpacerEl, { clientX: 400, clientY: 18 }));
  assert.equal((h.winListeners.get('mousemove')?.size || 0), baselineMoveCount + 1);
  h.winObj.dispatchEvent({ type: 'blur' });
  assert.equal(meter.getTopbarDragFallbackStateForTest().dragging, false);
  assert.equal((h.winListeners.get('mousemove')?.size || 0), baselineMoveCount);
  assert.equal(h.actionCalls.at(-1)?.action, 'end');

  // 场景 C：mousemove 检测到 buttons === 0（在窗口外松手）立即释放
  h.winObj.dispatchEvent(h.makeMouseEvent('mousedown', h.nodes.blankSpacerEl, { clientX: 400, clientY: 18 }));
  assert.equal((h.winListeners.get('mousemove')?.size || 0), baselineMoveCount + 1);
  h.winObj.dispatchEvent(h.makeMouseEvent('mousemove', h.nodes.blankSpacerEl, { buttons: 0, screenX: 600, screenY: 200 }));
  assert.equal(meter.getTopbarDragFallbackStateForTest().dragging, false);
  assert.equal((h.winListeners.get('mousemove')?.size || 0), baselineMoveCount);
  assert.equal(h.actionCalls.at(-1)?.action, 'end');

  // 场景 D：双击空白区触发 toggle-maximize
  h.winObj.dispatchEvent(h.makeMouseEvent('dblclick', h.nodes.blankSpacerEl, { clientX: 400, clientY: 18 }));
  assert.equal(h.actionCalls.at(-1)?.action, 'toggle-maximize');

  // 场景 E：visibilitychange (hidden) 立即释放临时监听
  h.winObj.dispatchEvent(h.makeMouseEvent('mousedown', h.nodes.blankSpacerEl, { clientX: 400, clientY: 18 }));
  assert.equal((h.winListeners.get('mousemove')?.size || 0), baselineMoveCount + 1);
  h.docObj.hidden = true;
  h.docObj.dispatchEvent({ type: 'visibilitychange' });
  h.docObj.hidden = false;
  assert.equal(meter.getTopbarDragFallbackStateForTest().dragging, false);
  assert.equal(meter.getTopbarDragFallbackStateForTest().tempListenersBound, false);
  assert.equal((h.winListeners.get('mousemove')?.size || 0), baselineMoveCount);
  assert.equal(h.actionCalls.at(-1)?.action, 'end');

  // 场景 F：拖拽期间触发 pluginToggleGate 暂停（core-host-ui.dispose）立即释放，且暂停期间不再触发拖拽
  h.winObj.dispatchEvent(h.makeMouseEvent('mousedown', h.nodes.blankSpacerEl, { clientX: 400, clientY: 18 }));
  assert.equal((h.winListeners.get('mousemove')?.size || 0), baselineMoveCount + 1);
  meter.setPluginGateEnabledForTest?.(false);
  assert.equal(meter.getTopbarDragFallbackStateForTest().dragging, false);
  assert.equal(meter.getTopbarDragFallbackStateForTest().tempListenersBound, false);
  assert.equal((h.winListeners.get('mousemove')?.size || 0), baselineMoveCount);
  const callsBeforeSuspendedClick = h.actionCalls.length;
  h.winObj.dispatchEvent(h.makeMouseEvent('mousedown', h.nodes.blankSpacerEl, { clientX: 400, clientY: 18 }));
  assert.equal(h.actionCalls.length, callsBeforeSuspendedClick, 'suspended plugin must not start topbar drag');

  // 场景 G：恢复后开始拖拽并直接 dispose() -> 顶栏拖拽添加的 mousemove / mousedown / dblclick 监听器全部清零
  meter.setPluginGateEnabledForTest?.(true);
  const moveFnsBeforeDisposeDrag = new Set(h.winListeners.get('mousemove') || []);
  h.winObj.dispatchEvent(h.makeMouseEvent('mousedown', h.nodes.blankSpacerEl, { clientX: 400, clientY: 18 }));
  const addedDragMoveFns = Array.from(h.winListeners.get('mousemove') || []).filter((fn) => !moveFnsBeforeDisposeDrag.has(fn));
  assert.equal(addedDragMoveFns.length, 1, 'dragging must attach exactly one temporary topbar mousemove listener');
  meter.dispose();
  for (const fn of addedDragMoveFns) {
    assert.equal(Boolean(h.winListeners.get('mousemove')?.has(fn)), false, 'dispose must remove temporary topbar mousemove listener');
  }
  assert.equal(meter.getTopbarDragFallbackStateForTest().dragging, false);
  assert.equal(meter.getTopbarDragFallbackStateForTest().tempListenersBound, false);
  assert.equal(h.winListeners.get('mousedown')?.size || 0, 0);
  assert.equal(h.winListeners.get('dblclick')?.size || 0, 0);
  assert.equal(h.actionCalls.at(-1)?.action, 'end');
});
