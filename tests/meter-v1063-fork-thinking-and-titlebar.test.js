'use strict';

/**
 * v1.0.63 专项回归测试：
 * 1. Fork 分支会话（顶部含 `⑂ 分支自 ...` / `Forked from ...` 状态横条）思考态动态背景顶部零断层、
 *    findStageAssociatedHeaders 全量捕获横条与包装壳、syncCanvasBoundsNow 自下而上迭代吸附至 0px、
 *    无真实可见浏览器洞时自动防退化满血触发思考态。
 * 2. 无独立可见菜单栏（[data-testid="title-menu-bar"] 不存在或不可见）的现代一体化顶栏窗口：
 *    resolveNativeTitlebarOverlayColors 优先读取 --ag-host-chat-bg / 可见 @container/titlebar / --background，
 *    syncNativeOverlayTheme 传递 #00000000 全透明底板 + 精确 frameColor/symbolColor，根除右上角 `— □ ×` 黑补丁块。
 * 3. 真实无头 Chromium (deviceScaleFactor=2) 像素与布局级验证。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const dynamicBgMod = require('../src/renderer/dynamic-bg.js');
const core = require('../lib/meter-core.js');
const RENDERER_BUNDLE = fs.readFileSync(path.join(ROOT, 'lib', 'meter-renderer.js'), 'utf8');

function createMockNode(tagName, ownerDoc) {
  const attrs = new Map();
  const children = [];
  const classSet = new Set();
  const styleProps = new Map();
  const listeners = new Map();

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
    hidden: false,
    textContent: '',
    innerHTML: '',
    width: 0,
    height: 0,
    __rect: { left: 0, top: 0, width: 1280, height: 800 },
    __computedStyle: null,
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
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx > 0 ? this.parentElement.children[idx - 1] : null;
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
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    addEventListener(ev, fn) {
      if (!listeners.has(ev)) listeners.set(ev, new Set());
      listeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) { listeners.get(ev)?.delete(fn); },
    dispatchEvent(evObj) {
      const set = listeners.get(evObj.type);
      if (set) for (const fn of Array.from(set)) fn(evObj);
    },
    getBoundingClientRect() {
      return {
        ...this.__rect,
        right: this.__rect.left + this.__rect.width,
        bottom: this.__rect.top + this.__rect.height
      };
    },
    matches(sel) {
      const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
      return parts.some((p) => {
        if (p.includes(':not(')) {
          const base = p.split(':not(')[0].trim();
          if (base && !this.matches(base)) return false;
          const notMatches = Array.from(p.matchAll(/:not\(([^)]+)\)/g));
          for (const m of notMatches) {
            if (this.matches(m[1].trim())) return false;
          }
          return true;
        }
        if (p.startsWith('#')) return this.id === p.slice(1);
        if (p.startsWith('.')) return classSet.has(p.slice(1));
        const attrContains = /^\[([^=\]]+)\*="([^"]*)"\]$/.exec(p);
        if (attrContains) {
          const val = attrContains[1] === 'class' ? this.className : (this.getAttribute(attrContains[1]) || '');
          return val.includes(attrContains[2]);
        }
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
      if (kind === '2d') {
        return {
          fillStyle: '',
          fillRect: () => { },
          createRadialGradient: () => ({ addColorStop: () => { } }),
          createLinearGradient: () => ({ addColorStop: () => { } })
        };
      }
      return null;
    }
  };
  return el;
}

function createMockDynEnv(opts = {}) {
  let nowMs = 1000;
  let nextRafId = 1;
  const rafQueue = new Map();
  const doc = {
    hidden: false,
    documentElement: null,
    head: null,
    body: null,
    createElement(tag) { return createMockNode(tag, doc); },
    addEventListener() { },
    removeEventListener() { },
    querySelectorAll(sel) { return doc.head.querySelectorAll(sel).concat(doc.body.querySelectorAll(sel)); },
    querySelector(sel) { return doc.querySelectorAll(sel)[0] || null; },
    getElementById(id) { return doc.querySelector(`#${id}`); }
  };
  doc.documentElement = createMockNode('html', doc);
  doc.head = createMockNode('head', doc);
  doc.body = createMockNode('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    innerWidth: opts.innerWidth || 1280,
    innerHeight: opts.innerHeight || 800,
    devicePixelRatio: opts.dpr || 1,
    performance: { now: () => nowMs },
    matchMedia: () => ({ matches: false }),
    getComputedStyle: (el) => ({
      backgroundColor: el?.__computedStyle?.backgroundColor || el?.style?.backgroundColor || 'rgba(0, 0, 0, 0)',
      backgroundImage: el?.__computedStyle?.backgroundImage || 'none',
      display: el?.__computedStyle?.display || 'block',
      visibility: el?.__computedStyle?.visibility || 'visible',
      opacity: el?.__computedStyle?.opacity ?? '1',
      position: el?.__computedStyle?.position || 'static',
      borderTopLeftRadius: '0px',
      borderRadius: '0px',
      getPropertyValue: (k) => (k === '--background' ? '#18181a' : '')
    }),
    requestAnimationFrame(cb) { const id = nextRafId++; rafQueue.set(id, cb); return id; },
    cancelAnimationFrame(id) { rafQueue.delete(id); },
    addEventListener() { },
    removeEventListener() { }
  };
  return { doc, win, rafQueue };
}

function createRendererOverlayHarness({
  hasVisibleMenuBar = false,
  menuBarDisplay = 'none',
  titlebarBg = 'rgb(24, 24, 26)',
  hostChatBg = '#18181a',
  rootBg = '#18181a',
  vscodeTitlebarBg = '#131313',
  sidebarBg = '#131313',
  menuBarBg = '#212121',
  isLight = false,
  dynBgActive = false
} = {}) {
  const overlayCalls = [];
  const docElements = new Map();
  const makeEl = (tag = 'div') => {
    const attrs = new Map();
    const classes = new Set();
    const props = new Map();
    const el = {
      tagName: tag.toUpperCase(),
      hidden: false,
      children: [],
      style: {
        setProperty(k, v) { props.set(k, v); },
        removeProperty(k) { props.delete(k); },
        getPropertyValue(k) { return props.get(k) || ''; }
      },
      classList: {
        add: (...cs) => cs.forEach((c) => classes.add(c)),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        contains: (c) => classes.has(c)
      },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') docElements.set(String(v), el); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); },
      addEventListener() { },
      removeEventListener() { },
      appendChild(c) { if (c) { c.parentElement = el; el.children.push(c); } return c; },
      querySelectorAll() { return []; },
      replaceChildren() { el.children = []; },
      remove() { },
      getBoundingClientRect() { return { left: 0, top: 0, width: 1000, height: 44, right: 1000, bottom: 44 }; }
    };
    return el;
  };

  const docEl = makeEl('html');
  if (isLight) docEl.classList.add('light');
  else docEl.classList.add('dark');
  if (dynBgActive) docEl.classList.add('ag-dynbg-active');

  const bodyEl = makeEl('body');
  const titlebarNode = {
    _tag: 'titlebar',
    hidden: false,
    getAttribute: () => null,
    getBoundingClientRect: () => ({ left: 240, top: 0, width: 1040, height: 44 })
  };
  const menuBarNode = {
    _tag: 'title-menu-bar',
    hidden: !hasVisibleMenuBar,
    getAttribute: () => null,
    getBoundingClientRect: () => (hasVisibleMenuBar ? { left: 0, top: 0, width: 1280, height: 30 } : { left: 0, top: 0, width: 0, height: 0 })
  };

  const host = makeEl('div');
  const shadowEls = new Map();
  host.attachShadow = () => ({
    set innerHTML(_) { },
    getElementById(id) {
      if (!shadowEls.has(id)) shadowEls.set(id, makeEl('div'));
      return shadowEls.get(id);
    }
  });

  const cssVars = {
    '--ag-host-chat-bg': hostChatBg,
    '--background': rootBg,
    '--vscode-titleBar-activeBackground': vscodeTitlebarBg,
    '--sidebar': sidebarBg,
    '--vscode-titleBar-activeForeground': isLight ? '#383a42' : '#f4f4f6',
    '--secondary-foreground': isLight ? '#383a42' : '#e4e4e7',
    '--foreground': isLight ? '#18181b' : '#fafafa'
  };

  let firstCreate = true;
  const sandbox = {
    location: { protocol: 'https:', hostname: '127.0.0.1', pathname: '/c/fork-test-001' },
    document: {
      documentElement: docEl,
      body: bodyEl,
      hidden: false,
      createElement: () => {
        if (firstCreate) { firstCreate = false; return host; }
        return makeEl('div');
      },
      getElementById: (id) => docElements.get(id) || null,
      querySelector: (sel) => {
        if (sel === '[data-testid="title-menu-bar"]') return hasVisibleMenuBar ? menuBarNode : (menuBarDisplay === 'none' ? menuBarNode : null);
        if (sel === '[class*="@container/titlebar"]' || String(sel || '').includes('@container/titlebar')) return titlebarNode;
        return null;
      },
      querySelectorAll: () => [],
      addEventListener() { },
      removeEventListener() { }
    },
    getComputedStyle: (target) => {
      if (target === docEl) {
        return {
          backgroundColor: rootBg,
          color: cssVars['--foreground'],
          getPropertyValue: (k) => cssVars[k] || ''
        };
      }
      if (target === bodyEl) {
        return {
          backgroundColor: rootBg,
          color: cssVars['--foreground'],
          getPropertyValue: () => ''
        };
      }
      if (target === titlebarNode) {
        return {
          display: 'flex',
          visibility: 'visible',
          opacity: '1',
          backgroundColor: titlebarBg,
          color: cssVars['--foreground'],
          getPropertyValue: () => ''
        };
      }
      if (target === menuBarNode) {
        return {
          display: hasVisibleMenuBar ? 'flex' : menuBarDisplay,
          visibility: hasVisibleMenuBar ? 'visible' : 'hidden',
          opacity: hasVisibleMenuBar ? '1' : '0',
          backgroundColor: menuBarBg,
          color: cssVars['--foreground'],
          getPropertyValue: () => ''
        };
      }
      return { backgroundColor: '', color: '', getPropertyValue: () => '' };
    },
    window: {
      __APP_CONFIG__: { csrfToken: 'test' },
      matchMedia: (q) => ({ matches: q.includes('dark') ? !isLight : false }),
      contextMeterAPI: {
        scan: () => new Promise(() => { }),
        getSettings: async () => ({ ok: true, settings: {} }),
        syncOverlay: (opts) => overlayCalls.push(opts)
      }
    },
    __AGContextMeterCore: core,
    AbortController,
    Date,
    setTimeout: () => 1,
    clearTimeout() { },
    setInterval: () => 1,
    clearInterval() { },
    fetch: () => new Promise(() => { })
  };
  sandbox.window.getComputedStyle = sandbox.getComputedStyle;
  vm.createContext(sandbox);
  vm.runInContext(RENDERER_BUNDLE, sandbox);
  return { sandbox, overlayCalls, docEl };
}

test('1. Fork 分支会话：findStageAssociatedHeaders 全量捕获标题栏、分支横条与外包壳，syncCanvasBoundsNow 自下而上吸附至 0px', () => {
  // 场景 A：直接平铺兄弟（标题栏 0..46px + Fork 分支条 46..80px + stage 80..800px）
  const envA = createMockDynEnv({ innerWidth: 1280, innerHeight: 800, dpr: 1 });
  const paneA = envA.doc.createElement('div');
  paneA.__rect = { left: 240, top: 0, width: 1040, height: 800 };
  const titleA = envA.doc.createElement('div');
  titleA.className = '@container/titlebar flex items-center';
  titleA.__rect = { left: 240, top: 0, width: 1040, height: 46 };
  const forkA = envA.doc.createElement('div');
  forkA.className = 'flex items-center px-4 bg-muted border-b';
  forkA.textContent = '⑂ 分支自 Stash的CA证书作用与安装解析';
  forkA.__rect = { left: 240, top: 46, width: 1040, height: 34 };
  const forkInnerA = envA.doc.createElement('div');
  forkInnerA.__rect = { left: 240, top: 46, width: 1040, height: 34 };
  forkInnerA.__computedStyle = { backgroundColor: 'rgb(24, 24, 26)' };
  forkA.appendChild(forkInnerA);
  const stageA = envA.doc.createElement('div');
  stageA.setAttribute('data-testid', 'conversation-view');
  stageA.__rect = { left: 240, top: 80, width: 1040, height: 720 };
  paneA.appendChild(titleA);
  paneA.appendChild(forkA);
  paneA.appendChild(stageA);
  envA.doc.body.appendChild(paneA);

  const assocA = dynamicBgMod.findStageAssociatedHeaders(envA.doc, stageA);
  assert.ok(assocA.headers.includes(titleA), '必须捕获主标题栏');
  assert.ok(assocA.headers.includes(forkA), '必须捕获 Fork 分支来源横条');

  // 即使没有预先挂 user-message 且 route 为空，只要有 Fork 横条与思考信号就必须满血触发思考态
  const ctrlA = dynamicBgMod.createDynamicBgController({
    document: envA.doc,
    window: envA.win,
    initialConfig: { dynamicBgEnabled: true, dynamicBgScope: 'canvas', dynamicBgThinkingMode: 'every' },
    getIsLightTheme: () => false,
    getMainStageEl: () => stageA
  });
  ctrlA.start();
  ctrlA.updateHostSignal({ route: '', phase: 'waiting', isGenerating: true, isThinking: true });
  assert.equal(ctrlA.getMetrics().activeState, 'thinking', 'Fork 会话思考态不得误判成空欢迎页而退化');
  const canvasA = envA.doc.getElementById(dynamicBgMod.DYNAMIC_BG_CANVAS_ID);
  assert.equal(canvasA.style.top, '0px', 'Canvas 顶边必须自下而上吸附至 0px');
  assert.equal(canvasA.style.height, '800px', 'Canvas 必须无缝铺满顶部标题栏+Fork横条+主舞台');
  assert.equal(forkA.getAttribute('data-ag-dynbg-header'), 'true');
  assert.equal(forkInnerA.getAttribute('data-ag-dynbg-surface'), 'true', 'Fork 横条内部实色容器必须同步透明化');
  ctrlA.dispose();

  // 场景 B：stageEl 外包了一层滚动包装壳，顶部组合壳包含英文 Forked from 横条（高 32px）+ 标题栏（高 44px）
  const envB = createMockDynEnv({ innerWidth: 1280, innerHeight: 800, dpr: 1 });
  const paneB = envB.doc.createElement('div');
  paneB.__rect = { left: 260, top: 0, width: 1020, height: 800 };
  const topStackWrap = envB.doc.createElement('div');
  topStackWrap.className = 'top-chrome-stack';
  topStackWrap.__rect = { left: 260, top: 0, width: 1020, height: 76 };
  const titleB = envB.doc.createElement('div');
  titleB.className = '@container/titlebar';
  titleB.__rect = { left: 260, top: 0, width: 1020, height: 44 };
  const forkB = envB.doc.createElement('div');
  forkB.className = 'border-b';
  forkB.textContent = 'Forked from Upstream CA Cert Investigation';
  forkB.__rect = { left: 260, top: 44, width: 1020, height: 32 };
  topStackWrap.appendChild(titleB);
  topStackWrap.appendChild(forkB);

  const stageWrapB = envB.doc.createElement('div');
  stageWrapB.className = 'chat-body-outer';
  stageWrapB.__rect = { left: 260, top: 76, width: 1020, height: 724 };
  const stageB = envB.doc.createElement('div');
  stageB.setAttribute('data-testid', 'conversation-view');
  stageB.__rect = { left: 260, top: 76, width: 1020, height: 724 };
  stageWrapB.appendChild(stageB);

  paneB.appendChild(topStackWrap);
  paneB.appendChild(stageWrapB);
  envB.doc.body.appendChild(paneB);

  const assocB = dynamicBgMod.findStageAssociatedHeaders(envB.doc, stageB);
  assert.ok(assocB.headers.includes(titleB), '外包壳场景必须捕获标题栏');
  assert.ok(assocB.headers.includes(forkB), '外包壳场景必须捕获英文 Forked from 横条');
  assert.ok(assocB.wrappers.includes(topStackWrap), '外包壳场景必须将组合顶壳收入 wrappers 透明化');

  const ctrlB = dynamicBgMod.createDynamicBgController({
    document: envB.doc,
    window: envB.win,
    initialConfig: { dynamicBgEnabled: true, dynamicBgScope: 'canvas', dynamicBgThinkingMode: 'every' },
    getIsLightTheme: () => false,
    getMainStageEl: () => stageB
  });
  ctrlB.start();
  ctrlB.updateHostSignal({ route: 'fork-sess-2', phase: 'waiting', isGenerating: true, isThinking: true });
  const canvasB = envB.doc.getElementById(dynamicBgMod.DYNAMIC_BG_CANVAS_ID);
  assert.equal(canvasB.style.top, '0px', '组合顶壳 + stageParent 外包场景下 Canvas 顶边也必须直达 0px');
  assert.equal(topStackWrap.getAttribute('data-ag-dynbg-surface'), 'true', '组合顶壳必须标上 data-ag-dynbg-surface="true"');
  ctrlB.dispose();
});

test('2. 浏览器挖洞保护：隐藏/残留 data-ag-browser-hole-active 自愈清理防退化，真实可见洞口继续 evenodd 精准挖洞', () => {
  const env = createMockDynEnv({ innerWidth: 1280, innerHeight: 800, dpr: 1 });
  const stage = env.doc.createElement('div');
  stage.setAttribute('data-testid', 'conversation-view');
  stage.__rect = { left: 240, top: 44, width: 1040, height: 756 };
  const msg = env.doc.createElement('div');
  msg.setAttribute('data-testid', 'user-message');
  stage.appendChild(msg);
  env.doc.body.appendChild(stage);

  // 放置一个 display:none 的不可见 [data-browser-hole] + 残留的 data-ag-browser-hole-active="true"
  const hiddenHole = env.doc.createElement('div');
  hiddenHole.setAttribute('data-browser-hole', 'true');
  hiddenHole.__rect = { left: 780, top: 44, width: 500, height: 756 };
  hiddenHole.__computedStyle = { display: 'none', visibility: 'visible', opacity: '1' };
  env.doc.body.appendChild(hiddenHole);
  env.doc.documentElement.setAttribute('data-ag-browser-hole-active', 'true');

  const ctrl = dynamicBgMod.createDynamicBgController({
    document: env.doc,
    window: env.win,
    initialConfig: { dynamicBgEnabled: true, dynamicBgScope: 'full', dynamicBgThinkingMode: 'every' },
    getIsLightTheme: () => false,
    getMainStageEl: () => stage
  });
  ctrl.start();
  ctrl.updateHostSignal({ route: 'sess-hole-test', phase: 'waiting', isGenerating: true, isThinking: true });
  const canvas = env.doc.getElementById(dynamicBgMod.DYNAMIC_BG_CANVAS_ID);
  assert.equal(env.doc.documentElement.hasAttribute('data-ag-browser-hole-active'), false, '仅有隐藏洞时必须自愈清除 data-ag-browser-hole-active');
  assert.equal(canvas.style.clipPath || '', '', '不可见洞口不得错误裁剪动态背景 Canvas');

  // 让洞口变为真实可见 -> 必须恢复 evenodd 挖洞保护
  hiddenHole.__computedStyle = { display: 'block', visibility: 'visible', opacity: '1' };
  env.doc.documentElement.setAttribute('data-ag-browser-hole-active', 'true');
  ctrl.notifyLayoutBoundsChanged();
  assert.match(canvas.style.clipPath || '', /^polygon\(evenodd,/, '真实可见内置浏览器洞必须继续启用 evenodd 精准裁洞');
  ctrl.dispose();
});

test('3. 原生标题栏覆层：无独立菜单栏窗口透明底板 #00000000 + 精准 frameColor，根除右上角异色黑方块', () => {
  // 场景 A：现代无菜单栏深色窗口（--vscode-titleBar-activeBackground / --sidebar 为更黑的 #131313，实际顶栏与聊天底色为 #18181a）
  const hDark = createRendererOverlayHarness({
    hasVisibleMenuBar: false,
    menuBarDisplay: 'none',
    titlebarBg: 'rgb(24, 24, 26)',
    hostChatBg: '#18181a',
    rootBg: '#18181a',
    vscodeTitlebarBg: '#131313',
    sidebarBg: '#131313',
    isLight: false,
    dynBgActive: false
  });
  try {
    assert.ok(hDark.overlayCalls.length >= 1, '启动时必须同步一次原生标题栏覆层');
    const last = hDark.overlayCalls[hDark.overlayCalls.length - 1];
    assert.equal(last.color, '#00000000', '无独立菜单栏窗口的 titleBarOverlay 底板必须全透明 #00000000，根除右上角黑块');
    assert.equal(last.frameColor, '#18181a', 'frameColor 必须优先取 --ag-host-chat-bg / @container/titlebar / --background，而非更黑的 #131313');
    assert.equal(last.symbolColor, '#f4f4f6');
  } finally {
    hDark.sandbox.__AGContextMeter.dispose();
  }

  // 场景 B：现代无菜单栏窗口且 --ag-host-chat-bg 未设置，应回落可见 @container/titlebar 背景色而非 --sidebar #131313
  const hBarFallback = createRendererOverlayHarness({
    hasVisibleMenuBar: false,
    menuBarDisplay: 'none',
    titlebarBg: 'rgb(28, 29, 34)',
    hostChatBg: '',
    rootBg: '#1c1d22',
    vscodeTitlebarBg: '#131313',
    sidebarBg: '#131313',
    isLight: false,
    dynBgActive: false
  });
  try {
    const last = hBarFallback.overlayCalls[hBarFallback.overlayCalls.length - 1];
    assert.equal(last.color, '#00000000');
    assert.equal(last.frameColor, '#1c1d22', '应取可见 @container/titlebar 的不透明背景 #1c1d22');
  } finally {
    hBarFallback.sandbox.__AGContextMeter.dispose();
  }

  // 场景 C：存在可见独立菜单栏 [data-testid="title-menu-bar"] 时，常规态保留菜单栏精确底色，动态背景激活态再透明
  const hMenu = createRendererOverlayHarness({
    hasVisibleMenuBar: true,
    menuBarBg: '#212121',
    titlebarBg: 'rgb(24, 24, 26)',
    hostChatBg: '#18181a',
    vscodeTitlebarBg: '#131313',
    isLight: false,
    dynBgActive: false
  });
  try {
    const lastNormal = hMenu.overlayCalls[hMenu.overlayCalls.length - 1];
    assert.equal(lastNormal.color, '#212121', '带可见独立菜单栏的经典窗口在常规态应保留精确菜单栏底色');
  } finally {
    hMenu.sandbox.__AGContextMeter.dispose();
  }
});

function findBrowserExecutable() {
  const candidates = [
    process.env.AG_CM_TEST_BROWSER,
    process.env.AG_TEST_BROWSER_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium'
  ].filter(Boolean);
  for (const p of candidates) {
    try { if (fs.existsSync(p)) return p; } catch { }
  }
  return null;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
  });
}

async function waitForJson(url, timeoutMs = 12000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch { }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error(`Timeout waiting for ${url}`);
}

class SimpleCdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.seq = 0;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve(), { once: true });
      this.ws.addEventListener('error', (err) => reject(err), { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(String(ev.data || ''));
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve, reject } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
          else resolve(msg.result);
        }
      } catch { }
    });
  }
  async connect() { await this.ready; }
  send(method, params = {}) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (res?.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Eval error');
    }
    return res?.result?.value;
  }
  close() { try { this.ws.close(); } catch { } }
}

test('4. 真实无头 Chromium (2x DPR): Fork 分支会话思考态 Canvas top===0 零断层且右上角窗口控制区零黑补丁块', async (t) => {
  const browserBin = findBrowserExecutable();
  if (!browserBin) {
    t.skip('未检测到 Chrome / Edge 可执行文件');
    return;
  }

  const dynBgSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'dynamic-bg.js'), 'utf8');
  const html = `<!doctype html>
<html lang="zh-CN" class="dark">
<head>
<meta charset="utf-8">
<style>
  :root {
    --background: #18181a;
    --ag-host-chat-bg: #18181a;
    --sidebar: #131315;
    --vscode-titleBar-activeBackground: #131313;
    --foreground: #f4f4f6;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; width: 1280px; height: 800px;
    background: var(--background); color: var(--foreground);
    font-family: "Segoe UI", "Microsoft YaHei UI", sans-serif;
    overflow: hidden;
  }
  .agy-shell { display: flex; width: 1280px; height: 800px; background: var(--background); }
  aside.bg-sidebar {
    width: 248px; height: 800px; background: var(--sidebar);
    border-right: 1px solid rgba(255,255,255,0.06);
    flex-shrink: 0; padding: 14px 12px;
  }
  .main-pane {
    flex: 1; display: flex; flex-direction: column; min-width: 0; height: 800px;
    background: var(--background);
  }
  .titlebar-row {
    height: 44px; display: flex; align-items: center; justify-content: space-between;
    padding: 0 0 0 18px; background: #18181a;
    border-bottom: 1px solid rgba(255,255,255,0.06);
  }
  .wco-controls {
    display: flex; align-items: center; width: 138px; height: 44px;
    background: #131313;
  }
  .wco-controls button {
    flex: 1; height: 100%; border: 0; background: transparent; color: #e4e4e7; font-size: 13px;
  }
  .fork-banner {
    height: 34px; display: flex; align-items: center; gap: 8px;
    padding: 0 18px; background: #1c1d22;
    border-bottom: 1px solid rgba(255,255,255,0.06);
    font-size: 12px; color: #a1a1aa;
  }
  .conv-stage {
    flex: 1; display: flex; flex-direction: column; justify-content: space-between;
    padding: 24px 36px 20px; background: #18181a;
  }
  .user-bubble {
    align-self: flex-end; max-width: 560px; padding: 12px 16px; border-radius: 14px;
    background: #27272a; color: #f4f4f6; font-size: 14px;
  }
  .thinking-row { display: inline-flex; align-items: center; gap: 8px; margin-top: 16px; font-size: 13px; color: #93c5fd; }
  .surface-composer {
    height: 82px; border-radius: 16px; background: #202024;
    border: 1px solid rgba(255,255,255,0.09); padding: 14px 16px;
  }
</style>
</head>
<body>
  <div class="agy-shell">
    <aside class="bg-sidebar" data-testid="sidebar" role="navigation">
      <div style="font-size:13px;font-weight:600;color:#e4e4e7;margin-bottom:12px;">Antigravity</div>
      <div data-testid="conversation-row-sidebar" aria-current="page" style="padding:8px 10px;border-radius:8px;background:#23242a;font-size:12px;">
        Stash CA 证书安装排障（分支）
      </div>
    </aside>
    <div class="main-pane">
      <div class="@container/titlebar titlebar-row" id="main-titlebar">
        <span style="font-size:13px;font-weight:600;">Stash CA 证书安装排障</span>
        <div class="wco-controls" data-testid="custom-window-controls" id="wco-bar">
          <button aria-label="Minimize">—</button>
          <button aria-label="Maximize">□</button>
          <button aria-label="Close">×</button>
        </div>
      </div>
      <div class="fork-banner bg-sidebar" id="fork-banner">
        <span>⑂</span>
        <span>分支自 Stash的CA证书作用与安装解析</span>
      </div>
      <div class="conv-stage" data-testid="conversation-view" id="conv-stage">
        <div>
          <div data-testid="user-message"><div class="user-bubble" data-testid="user-message-bubble">解释一下为什么配置了 MITM 证书后还需要开启系统信任</div></div>
          <div class="thinking-row" data-testid="thinking-collapsible-trigger" data-active="true">
            <span class="animate-shimmer-text">正在思考中...</span>
          </div>
        </div>
        <div class="surface-composer" data-testid="composer"><textarea style="width:100%;height:100%;background:transparent;border:0;color:#fff;outline:none;resize:none;" placeholder="继续提问..."></textarea></div>
      </div>
    </div>
  </div>
  <script>${dynBgSrc}</script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const httpPort = server.address().port;
  const debugPort = await getFreePort();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1063-fork-'));
  const proc = spawn(browserBin, [
    '--headless=new',
    '--disable-gpu-sandbox',
    '--no-sandbox',
    '--disable-background-timer-throttling',
    '--window-size=1280,800',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${userDataDir}`,
    'about:blank'
  ], { stdio: 'ignore' });

  let cdp = null;
  try {
    const targets = await waitForJson(`http://127.0.0.1:${debugPort}/json/list`);
    const pageTarget = targets.find((x) => x.type === 'page') || targets[0];
    cdp = new SimpleCdp(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 2, mobile: false });
    await cdp.send('Page.enable');
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${httpPort}/` });
    await new Promise((r) => setTimeout(r, 450));

    const result = await cdp.eval(`(async () => {
      const stage = document.getElementById('conv-stage');
      const ctrl = window.AGDynamicBg.createDynamicBgController({
        document,
        window,
        initialConfig: {
          dynamicBgEnabled: true,
          dynamicBgScope: 'canvas',
          dynamicBgThinkingMode: 'every',
          dynamicBgAmbientTint: true
        },
        getIsLightTheme: () => false,
        getMainStageEl: () => stage
      });
      ctrl.start();
      ctrl.updateHostSignal({ route: 'fork-live-1', phase: 'waiting', isGenerating: true, isThinking: true });
      ctrl.setStateForTest('thinking', { snapWeights: true });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const canvas = document.getElementById(window.AGDynamicBg.DYNAMIC_BG_CANVAS_ID);
      const forkEl = document.getElementById('fork-banner');
      const titleEl = document.getElementById('main-titlebar');
      const wcoEl = document.getElementById('wco-bar');
      const cr = canvas ? canvas.getBoundingClientRect() : null;
      const fr = forkEl.getBoundingClientRect();
      const tr = titleEl.getBoundingClientRect();
      return {
        metrics: ctrl.getMetrics(),
        canvasRect: cr ? { left: cr.left, top: cr.top, width: cr.width, height: cr.height } : null,
        titleRect: { left: tr.left, top: tr.top, width: tr.width, height: tr.height },
        forkRect: { left: fr.left, top: fr.top, width: fr.width, height: fr.height },
        forkHeaderAttr: forkEl.getAttribute('data-ag-dynbg-header'),
        titleHeaderAttr: titleEl.getAttribute('data-ag-dynbg-header'),
        forkBg: getComputedStyle(forkEl).backgroundColor,
        titleBg: getComputedStyle(titleEl).backgroundColor,
        wcoBg: getComputedStyle(wcoEl).backgroundColor,
        wcoAttr: wcoEl.getAttribute('data-ag-dynbg-wco-bar')
      };
    })()`);

    assert.ok(result.canvasRect, 'Canvas 必须成功挂载');
    assert.equal(result.canvasRect.top, 0, `Fork 会话思考态 Canvas top 必须为 0px，实际=${result.canvasRect.top}`);
    assert.equal(result.canvasRect.height, 800, `Canvas 高度应铺满 800px，实际=${result.canvasRect.height}`);
    assert.equal(result.forkHeaderAttr, 'true', 'Fork 分支横条必须标上 data-ag-dynbg-header="true"');
    assert.equal(result.titleHeaderAttr, 'true', '主标题栏必须标上 data-ag-dynbg-header="true"');
    assert.equal(result.forkBg, 'rgba(0, 0, 0, 0)', `Fork 横条背景必须透明，实际=${result.forkBg}`);
    assert.equal(result.titleBg, 'rgba(0, 0, 0, 0)', `标题栏背景必须透明，实际=${result.titleBg}`);
    assert.equal(result.wcoBg, 'rgba(0, 0, 0, 0)', `右上角窗口控制区背景必须全透明零黑块，实际=${result.wcoBg}`);
  } finally {
    try { cdp?.close(); } catch { }
    try { proc.kill(); } catch { }
    try { server.close(); } catch { }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
});

test('v1.0.63: 新版 customWindowControls 下主进程与渲染层均不得调用 setTitleBarOverlay 或插入右侧 WCO 垫片', () => {
  const fs = require('fs');
  const path = require('path');
  const meterMainSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-main.js'), 'utf8');
  const colorsSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'colors.js'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  assert.match(meterMainSrc, /require\('\.\/customWindowControls'\)/, 'meter-main.js 必须识别宿主同级 customWindowControls 模块');
  assert.match(meterMainSrc, /options\.customWindowControls === true/, 'meter-main.js 必须尊重渲染层传入的 customWindowControls 标记');
  assert.match(colorsSrc, /customWindowControls:\s*hasCustomControls/, 'colors.js syncOverlay 必须透传 customWindowControls 状态');
  assert.match(mainSrc, /window\.electronNative\?\.customWindowControls === true/, 'main.js 在 customWindowControls 开启时不得计算额外 WCO 右侧留白');
});
