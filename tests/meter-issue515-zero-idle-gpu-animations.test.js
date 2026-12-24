'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

/**
 * Issue #515 零空闲 GPU/Renderer 动画空转与高 CPU 根治门禁回归单测
 *
 * 覆盖：
 * 1. 静态 CSS 门禁：解析全部 8 个独占渲染模块的样式规则，断言所有 infinite 动画必须严格挂载在
 *    显式交互态或短暂活跃态选择器上，禁止任何默认常驻静止态选择器挂载 infinite 动画。
 * 2. 常驻 will-change 门禁：主题开关、支持者徽章与社区弹幕默认静止态不得常驻 will-change。
 * 3. 运行时门禁：挂载 AGThemeTriSwitch、AGStarFounderBadge、AGStatusPill、ComposerGlow、
 *    DynamicBg、CommunityLounge 与 OrbPositioning，验证静止/关闭/隐藏态 0 活跃动画、0 rAF 循环、
 *    0 后台泄漏观察器/定时器，且悬停/点击切换等交互反馈保持正常可用。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function readUtf8(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

/**
 * 去除 CSS 注释并递归提取所有样式规则的 { selector, body }，跳过 @keyframes 内部帧定义。
 */
function parseCssRules(cssText) {
  const cleaned = String(cssText || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];

  function walk(str) {
    let i = 0;
    const len = str.length;
    while (i < len) {
      while (i < len && /[\s;]/.test(str[i])) i += 1;
      if (i >= len) break;

      const headerStart = i;
      let parenDepth = 0;
      let inQuote = '';
      while (i < len) {
        const ch = str[i];
        if (inQuote) {
          if (ch === '\\') { i += 2; continue; }
          if (ch === inQuote) inQuote = '';
          i += 1;
          continue;
        }
        if (ch === '"' || ch === "'") { inQuote = ch; i += 1; continue; }
        if (ch === '(') { parenDepth += 1; i += 1; continue; }
        if (ch === ')') { parenDepth = Math.max(0, parenDepth - 1); i += 1; continue; }
        if (parenDepth === 0 && (ch === '{' || ch === ';')) break;
        i += 1;
      }
      if (i >= len) break;
      if (str[i] === ';') { i += 1; continue; }

      const header = str.slice(headerStart, i).trim();
      let depth = 1;
      const bodyStart = i + 1;
      i += 1;
      inQuote = '';
      while (i < len && depth > 0) {
        const ch = str[i];
        if (inQuote) {
          if (ch === '\\') { i += 2; continue; }
          if (ch === inQuote) inQuote = '';
          i += 1;
          continue;
        }
        if (ch === '"' || ch === "'") { inQuote = ch; i += 1; continue; }
        if (ch === '{') depth += 1;
        else if (ch === '}') depth -= 1;
        i += 1;
      }
      const body = str.slice(bodyStart, i - 1);
      if (/^@(?:-\w+-)?keyframes\b/i.test(header) || /^@property\b/i.test(header) || /^@font-face\b/i.test(header)) {
        continue;
      }
      if (/^@(?:media|supports|layer|container)\b/i.test(header)) {
        walk(body);
        continue;
      }
      if (header) {
        rules.push({ selector: header, body });
      }
    }
  }

  walk(cleaned);
  return rules;
}

/**
 * 顶层逗号拆分选择器（保留 :not(...) / :is(...) / :has(...) 内部逗号）。
 */
function splitSelectors(selectorList) {
  const parts = [];
  let cur = '';
  let depth = 0;
  for (let i = 0; i < selectorList.length; i += 1) {
    const ch = selectorList[i];
    if (ch === '(' || ch === '[') depth += 1;
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      if (cur.trim()) parts.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

/**
 * 判断单个选择器是否具备合法的非静止活跃/交互门控（允许挂载 infinite 动画）。
 */
function isAllowedActiveOrInteractiveInfiniteSelector(sel) {
  const s = String(sel || '').replace(/\s+/g, ' ').trim();
  const allowedPatterns = [
    /:hover\b/,
    /:focus-visible\b/,
    /:has\([^)]*:focus-visible[^)]*\)/,
    /\.is-switching\b/,
    /\.is-dragging\b/,
    /\.is-loading\b/,
    /\.is-spinning\b/,
    /\.is-refreshing\b/,
    /\.is-streaming\b/,
    /\.is-active-anim\b/,
    /\.is-fetching\b/,
    /\.is-syncing\b/,
    /\.is-live\b/,
    /\.is-active\b/,
    /\.fsp-live\b/,
    /\btr\.live\b/,
    /\.dot\.live\b/,
    /\.card\.live\b/,
    /\[data-live="1"\]/,
    /\.kr\.now\b/,
    /\.st-b\.running\b/,
    /\.lane-pilot\.moving\b/,
    /\[data-transitioning="true"\]/,
    /\[data-syncing="true"\]/,
    /\[data-compacting="true"\]/,
    /\[data-quota-syncing="true"\]/,
    /\[data-busy="true"\]/,
    /\[data-refresh-state="loading"\]/,
    /\[data-refresh-phase="fetching"\]/,
    /\[data-theme-syncing="true"\]/,
    /\[data-streaming="true"\]/,
    /\[data-track-phase="empty"\]/,
    /\[data-orb-mode="waiting"\]/,
    /\[data-anim-state="running"\]/,
    /\[data-status="in_progress"\]/,
    /\[data-st="working"\]/,
    /\.st-working\b/,
    /\.speed-wait-svg:not\(\[hidden\]\)/,
    /\.ag-om-aux-skeleton-(?:bar|card)\b/,
    /#ag-community-(?:lounge-page|floating-card):not\(\[hidden\]\):not\(\[data-cl-paused="true"\]\):not\(\[data-cl-page-hidden="true"\]\)\s+\.ag-cl-marquee-track\b/,
    /#fsp-card-agent-collab\s+\.card:not\(\.paused\):not\(\.frozen\)\s+\.topo-pt\.(?:fwd|rev)\b/
  ];
  return allowedPatterns.some((re) => re.test(s));
}

function extractCssFromJsModule(relPath) {
  const src = readUtf8(relPath);
  if (relPath.endsWith('theme-tri-switch.js')) {
    const m = src.match(/const STYLE = `([\s\S]*?)`;/);
    assert.ok(m, '应能提取 theme-tri-switch.js 的 STYLE 模板');
    return m[1].replace(/\$\{[^}]+\}/g, '68');
  }
  if (relPath.endsWith('star-founder-badge.js')) {
    const mod = require('../src/renderer/star-founder-badge.js');
    return mod.buildStarBadgeCss();
  }
  if (relPath.endsWith('status-pill.js')) {
    const mod = loadStatusPillModule();
    return `${mod.SHARED_STATUS_ANIMATION_CSS}\n${extractTemplateLiteral(src, 'const PILL_CSS = `')}\n${extractTemplateLiteral(src, 'const MENU_CSS = `')}`;
  }
  if (relPath.endsWith('composer-glow.js')) {
    return extractTemplateLiteral(src, 'style.textContent = `');
  }
  if (relPath.endsWith('dynamic-bg.js')) {
    const m1 = src.match(/function buildRuntimeStylesCss\(\)[\s\S]*?return `([\s\S]*?)`;/);
    assert.ok(m1, '应能提取 dynamic-bg.js buildRuntimeStylesCss 样式模板');
    const m2 = src.match(/function buildSettingsCss\(\)[\s\S]*?return `([\s\S]*?)`;/);
    const combined = m1[1] + '\n' + (m2 ? m2[1] : '');
    return combined.replace(/\$\{[^}]+\}/g, 'ag-dynamic-bg');
  }
  if (relPath.endsWith('community-lounge.js')) {
    const m = src.match(/const COMMUNITY_LOUNGE_CSS = `([\s\S]*?)`;/);
    assert.ok(m, '应能提取 community-lounge.js 样式模板');
    return m[1]
      .replace(/\$\{COMMUNITY_FULLPAGE_ID\}/g, 'ag-community-lounge-page')
      .replace(/\$\{COMMUNITY_FLOATING_CARD_ID\}/g, 'ag-community-floating-card')
      .replace(/\$\{[^}]+\}/g, '999');
  }
  return src;
}

function extractTemplateLiteral(src, marker) {
  const idx = src.indexOf(marker);
  assert.ok(idx >= 0, `应找到样式片段标记: ${marker}`);
  const start = idx + marker.length;
  let end = start;
  while (end < src.length) {
    if (src[end] === '\\') { end += 2; continue; }
    if (src[end] === '`') break;
    end += 1;
  }
  return src.slice(start, end).replace(/\$\{[^}]+\}/g, '');
}

function loadThemeTriSwitchModule() {
  const src = readUtf8('src/renderer/theme-tri-switch.js');
  const fakeWindow = {};
  const fn = new Function('window', 'module', 'exports', src + '\n;');
  fn(fakeWindow, {}, {});
  return fakeWindow.AGThemeTriSwitch;
}

function loadStatusPillModule() {
  const src = readUtf8('src/renderer/status-pill.js');
  const fakeWindow = {};
  const fn = new Function('window', 'module', 'exports', src + '\n;');
  fn(fakeWindow, {}, {});
  return fakeWindow.AGStatusPill;
}

function createMockCanvas2d() {
  const noop = () => {};
  const grad = { addColorStop: noop };
  const ctx = {
    canvas: { style: {} },
    save: noop, restore: noop, clearRect: noop, setTransform: noop,
    translate: noop, scale: noop, rotate: noop, rect: noop, ellipse: noop, clip: noop,
    beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop,
    quadraticCurveTo: noop, arc: noop, roundRect: noop, fill: noop, stroke: noop, fillRect: noop,
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
    globalCompositeOperation: 'source-over',
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1
  };
  return ctx;
}

function createMockWebGL() {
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
    uniform3f: noop,
    uniform4f: noop,
    drawArrays: noop,
    isContextLost: () => false
  };
}

function createRichMockDom(opts = {}) {
  let nowMs = Number(opts.startMs) || 1000;
  let nextRafId = 1;
  let nextTimerId = 1;
  const rafQueue = new Map();
  const timerQueue = new Map();
  const intervalQueue = new Map();
  const docListeners = new Map();
  const winListeners = new Map();
  const stats = {
    rafScheduled: 0,
    intervalScheduled: 0,
    getComputedStyleCalls: 0,
    mutationObserversCreated: 0,
    resizeObserversCreated: 0,
    waapiAnimateCalls: 0
  };

  function makeStyleObj() {
    const props = new Map();
    return new Proxy({
      cssText: '',
      setProperty(k, v) { props.set(String(k), String(v)); this[k] = String(v); },
      getPropertyValue(k) { return props.has(String(k)) ? props.get(String(k)) : (this[k] || ''); },
      removeProperty(k) { props.delete(String(k)); delete this[k]; }
    }, {
      set(target, prop, value) {
        target[prop] = value;
        if (typeof prop === 'string') props.set(prop, String(value ?? ''));
        return true;
      }
    });
  }

  function makeEl(tag, ownerDoc) {
    const attrs = new Map();
    const classSet = new Set();
    const listeners = new Map();
    const children = [];
    const style = makeStyleObj();
    const el = {
      nodeType: 1,
      tagName: String(tag || 'DIV').toUpperCase(),
      ownerDocument: ownerDoc,
      parentElement: null,
      parentNode: null,
      children,
      style,
      dataset: {},
      hidden: false,
      disabled: false,
      isConnected: false,
      value: '',
      title: '',
      placeholder: '',
      type: '',
      width: 0,
      height: 0,
      _textContent: '',
      _innerHTML: '',
      shadowRoot: null,
      get id() { return attrs.get('id') || ''; },
      set id(v) {
        const prev = attrs.get('id');
        if (prev && ownerDoc._byId.get(prev) === el) ownerDoc._byId.delete(prev);
        attrs.set('id', String(v || ''));
        if (v) ownerDoc._byId.set(String(v), el);
      },
      get className() { return Array.from(classSet).join(' '); },
      set className(v) {
        classSet.clear();
        String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classSet.add(c));
      },
      classList: {
        add(...cs) { cs.forEach((c) => classSet.add(c)); },
        remove(...cs) { cs.forEach((c) => classSet.delete(c)); },
        contains(c) { return classSet.has(c); },
        toggle(c, force) {
          if (force === undefined) {
            if (classSet.has(c)) { classSet.delete(c); return false; }
            classSet.add(c); return true;
          }
          if (force) classSet.add(c); else classSet.delete(c);
          return Boolean(force);
        }
      },
      get textContent() {
        if (!children.length) return el._textContent;
        return el._textContent + children.map((c) => c.textContent).join('');
      },
      set textContent(v) {
        el._textContent = String(v ?? '');
        children.length = 0;
      },
      get innerHTML() { return el._innerHTML; },
      set innerHTML(v) {
        el._innerHTML = String(v ?? '');
        children.length = 0;
        el._textContent = '';
      },
      get nextSibling() {
        if (!el.parentElement) return null;
        const idx = el.parentElement.children.indexOf(el);
        return idx >= 0 ? (el.parentElement.children[idx + 1] || null) : null;
      },
      get firstChild() { return children[0] || null; },
      get childElementCount() { return children.length; },
      setAttribute(k, v) {
        const key = String(k);
        const val = String(v);
        attrs.set(key, val);
        if (key === 'id' && val) ownerDoc._byId.set(val, el);
        if (key === 'class') el.className = val;
      },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      hasAttribute(k) { return attrs.has(String(k)); },
      removeAttribute(k) { attrs.delete(String(k)); },
      attachShadow() {
        const sr = makeEl('#shadow-root', ownerDoc);
        sr.host = el;
        sr.isConnected = el.isConnected;
        el.shadowRoot = sr;
        return sr;
      },
      appendChild(child) {
        if (!child) return child;
        if (child.parentElement) child.remove();
        child.parentElement = el;
        child.parentNode = el;
        const propagateConnect = (node, connected) => {
          node.isConnected = connected;
          if (node.shadowRoot) propagateConnect(node.shadowRoot, connected);
          for (const ch of node.children || []) propagateConnect(ch, connected);
        };
        propagateConnect(child, el.isConnected);
        children.push(child);
        return child;
      },
      append(...nodes) {
        for (const n of nodes) el.appendChild(n);
      },
      insertBefore(child, ref) {
        if (!child) return child;
        if (child.parentElement) child.remove();
        child.parentElement = el;
        child.parentNode = el;
        child.isConnected = el.isConnected;
        const idx = ref ? children.indexOf(ref) : -1;
        if (idx >= 0) children.splice(idx, 0, child);
        else children.push(child);
        return child;
      },
      replaceChildren(...nodes) {
        for (const ch of children.slice()) ch.remove();
        for (const n of nodes) el.appendChild(n);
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
      removeEventListener(ev, fn) { listeners.get(ev)?.delete(fn); },
      dispatchEvent(ev) {
        const list = listeners.get(ev.type);
        if (list) for (const fn of Array.from(list)) fn(ev);
      },
      click() {
        el.dispatchEvent({ type: 'click', target: el, stopPropagation() {}, preventDefault() {} });
      },
      focus() { ownerDoc.activeElement = el; },
      blur() {},
      contains(node) {
        if (!node) return false;
        if (node === el) return true;
        return children.some((c) => c.contains?.(node));
      },
      matches(sel) {
        const s = String(sel || '').trim();
        if (s.startsWith('#')) return el.id === s.slice(1);
        if (s.startsWith('.')) return classSet.has(s.slice(1));
        const am = s.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
        if (am) return am[2] === undefined ? attrs.has(am[1]) : attrs.get(am[1]) === am[2];
        return el.tagName.toLowerCase() === s.toLowerCase();
      },
      closest(sel) {
        const parts = String(sel || '').split(',').map((p) => p.trim()).filter(Boolean);
        let cur = el;
        while (cur) {
          if (parts.some((p) => cur.matches?.(p))) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      querySelectorAll(sel) {
        const results = [];
        const parts = String(sel || '').split(',').map((p) => p.trim()).filter(Boolean);
        const matchSingle = (node, s) => {
          const tokens = s.split(/\s+/).filter(Boolean);
          const leaf = tokens[tokens.length - 1] || s;
          if (leaf.includes('.') && !leaf.startsWith('.')) {
            const [tagPart, ...clsParts] = leaf.split('.');
            return node.tagName.toLowerCase() === tagPart.toLowerCase() && clsParts.every((c) => node.classList.contains(c));
          }
          if (leaf.startsWith('.') && leaf.slice(1).includes('.')) {
            return leaf.slice(1).split('.').every((c) => node.classList.contains(c));
          }
          return node.matches(leaf);
        };
        const walk = (n) => {
          for (const ch of n.children || []) {
            if (parts.some((p) => matchSingle(ch, p))) results.push(ch);
            walk(ch);
          }
        };
        walk(el);
        return results;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
      getElementById(id) {
        return el.querySelectorAll('#' + id)[0] || null;
      },
      getBoundingClientRect() {
        return { left: 100, top: 80, width: 640, height: 120, right: 740, bottom: 200 };
      },
      getContext(type) {
        if (type === '2d') {
          const c2d = createMockCanvas2d();
          c2d.canvas = el;
          return c2d;
        }
        return createMockWebGL();
      },
      animate() {
        stats.waapiAnimateCalls += 1;
        let finishCb = null;
        return {
          cancel() {},
          finished: {
            then(cb) { finishCb = cb; }
          },
          finishNow() { if (finishCb) finishCb(); }
        };
      }
    };
    return el;
  }

  class MockMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this.disconnected = false;
      stats.mutationObserversCreated += 1;
    }
    observe() {}
    disconnect() { this.disconnected = true; }
  }

  class MockResizeObserver {
    constructor(cb) {
      this._cb = cb;
      this.disconnected = false;
      stats.resizeObserversCreated += 1;
    }
    observe() {}
    disconnect() { this.disconnected = true; }
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    activeElement: null,
    _byId: new Map(),
    createElement(tag) { return makeEl(tag, doc); },
    createElementNS(_ns, tag) { return makeEl(tag, doc); },
    getElementById(id) { return doc._byId.get(id) || null; },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(ev, fn) {
      if (!docListeners.has(ev)) docListeners.set(ev, new Set());
      docListeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) { docListeners.get(ev)?.delete(fn); },
    dispatchEvent(ev) {
      const set = docListeners.get(ev.type);
      if (set) for (const fn of Array.from(set)) fn(ev);
    }
  };

  doc.documentElement = makeEl('html', doc);
  doc.documentElement.isConnected = true;
  doc.head = makeEl('head', doc);
  doc.body = makeEl('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    document: doc,
    devicePixelRatio: 1,
    innerWidth: 1440,
    innerHeight: 900,
    screenX: 0,
    screenY: 0,
    performance: { now: () => nowMs },
    MutationObserver: MockMutationObserver,
    ResizeObserver: MockResizeObserver,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => {
      stats.getComputedStyleCalls += 1;
      return {
        position: 'static',
        display: 'block',
        visibility: 'visible',
        opacity: '1',
        backgroundColor: 'rgb(24, 24, 26)',
        color: 'rgb(240, 240, 244)',
        borderTopLeftRadius: '16px',
        borderTopWidth: '1px',
        zIndex: 'auto',
        transform: 'none',
        filter: 'none',
        backdropFilter: 'none',
        getPropertyValue: () => ''
      };
    },
    requestAnimationFrame(cb) {
      stats.rafScheduled += 1;
      const id = nextRafId++;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) { rafQueue.delete(id); },
    setTimeout(cb, delay) {
      const id = nextTimerId++;
      timerQueue.set(id, { cb, at: nowMs + Math.max(0, Number(delay) || 0) });
      return id;
    },
    clearTimeout(id) { timerQueue.delete(id); },
    setInterval(cb, delay) {
      stats.intervalScheduled += 1;
      const id = nextTimerId++;
      const step = Math.max(10, Number(delay) || 1000);
      intervalQueue.set(id, { cb, step, nextAt: nowMs + step });
      return id;
    },
    clearInterval(id) { intervalQueue.delete(id); },
    addEventListener(ev, fn) {
      if (!winListeners.has(ev)) winListeners.set(ev, new Set());
      winListeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) { winListeners.get(ev)?.delete(fn); },
    dispatchEvent(ev) {
      const set = winListeners.get(ev.type);
      if (set) for (const fn of Array.from(set)) fn(ev);
    }
  };
  doc.defaultView = win;

  function stepClock(deltaMs, frameStepMs = 16) {
    const end = nowMs + deltaMs;
    while (nowMs < end) {
      nowMs = Math.min(end, nowMs + frameStepMs);
      for (const [id, item] of Array.from(timerQueue.entries())) {
        if (item.at <= nowMs) {
          timerQueue.delete(id);
          item.cb();
        }
      }
      for (const [, item] of Array.from(intervalQueue.entries())) {
        if (item.nextAt <= nowMs) {
          item.nextAt = nowMs + item.step;
          item.cb();
        }
      }
      const pending = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of pending) cb(nowMs);
    }
  }

  return { doc, win, rafQueue, timerQueue, intervalQueue, stats, stepClock, getNow: () => nowMs };
}

// =========================================================================
// 1. 静态 CSS 门禁：8 个独占文件严禁任何默认常驻静止态选择器挂载 infinite 动画
// =========================================================================
test('静态门禁：全部独占渲染模块的 CSS 规则中，默认常驻静止态选择器严禁挂载 infinite 动画', () => {
  const targets = [
    'src/renderer/theme-tri-switch.js',
    'src/renderer/star-founder-badge.js',
    'src/renderer/styles.css',
    'src/renderer/composer-glow.js',
    'src/renderer/dynamic-bg.js',
    'src/renderer/community-lounge.js',
    'src/renderer/status-pill.js'
  ];

  const violations = [];
  for (const relPath of targets) {
    const css = extractCssFromJsModule(relPath);
    const rules = parseCssRules(css);
    for (const rule of rules) {
      if (!/\banimation(?:-[a-z-]+)?\s*:[^;]*\binfinite\b/i.test(rule.body)) continue;
      const selectors = splitSelectors(rule.selector);
      for (const sel of selectors) {
        if (!isAllowedActiveOrInteractiveInfiniteSelector(sel)) {
          violations.push(`${relPath} => ${sel}`);
        }
      }
    }
  }

  assert.deepEqual(
    violations,
    [],
    `发现默认常驻静止态 infinite 动画违规选择器:\n${violations.join('\n')}`
  );
});

test('静态门禁：核心毒瘤选择器均已清除默认 infinite 与常驻 will-change', () => {
  // 1. theme-tri-switch.js
  const triCss = extractCssFromJsModule('src/renderer/theme-tri-switch.js');
  const triRules = parseCssRules(triCss);
  const defaultTriGlowRules = triRules.filter((r) => (
    splitSelectors(r.selector).includes('.bloom::before')
    && !/:hover|:focus-visible|is-switching|is-dragging|data-transitioning|data-syncing|data-page-hidden|data-suspended|data-reduced-motion/.test(r.selector)
  ));
  assert.ok(defaultTriGlowRules.length > 0, '应存在 .bloom::before 默认静止态规则');
  const defaultTriGlowMergedBody = defaultTriGlowRules.map((r) => r.body).join('\n');
  assert.match(defaultTriGlowMergedBody, /animation\s*:\s*none/i, '静止态 .bloom::before 必须为 animation: none');
  assert.match(defaultTriGlowMergedBody, /will-change\s*:\s*auto/i, '静止态 .bloom::before 必须为 will-change: auto');
  assert.doesNotMatch(defaultTriGlowMergedBody, /\binfinite\b/i, '静止态 .bloom::before 严禁包含 infinite');
  assert.doesNotMatch(defaultTriGlowMergedBody, /will-change\s*:\s*transform/i, '静止态 .bloom::before 严禁常驻 will-change: transform');

  const defaultAnchorRule = triRules.find((r) => r.selector.trim() === '.anchor');
  assert.ok(defaultAnchorRule, '应存在 .anchor 默认规则');
  assert.doesNotMatch(defaultAnchorRule.body, /will-change\s*:\s*transform/i, '静止态 .anchor 不得常驻 will-change: transform');

  // 2. star-founder-badge.js
  const badgeCss = extractCssFromJsModule('src/renderer/star-founder-badge.js');
  const badgeRules = parseCssRules(badgeCss);
  const founderPillDefault = badgeRules.find((r) => r.selector.trim() === '.ag-star-corner-pill.is-founder::after');
  assert.ok(founderPillDefault, '应存在 .ag-star-corner-pill.is-founder::after 常态规则');
  assert.match(founderPillDefault.body, /animation\s*:\s*none/i, '创世徽章常态必须 animation: none');
  assert.doesNotMatch(founderPillDefault.body, /will-change\s*:\s*transform/i, '创世徽章常态不得常驻 will-change: transform');

  const founderPillHover = badgeRules.find((r) => r.selector.includes('.ag-star-corner-pill.is-founder:hover::after'));
  assert.ok(founderPillHover, '创世徽章应保留 :hover 单次扫光反馈');
  assert.match(founderPillHover.body, /agFounderBadgeSheen[\s\S]*\b1\b/, '创世徽章悬停扫光应为单次（iteration-count: 1）');
  assert.doesNotMatch(founderPillHover.body, /\binfinite\b/i, '创世徽章悬停扫光不得为 infinite');

  // 3. dynamic-bg.js 欢迎页彩色 Logo 不得跑带 blur 的无限呼吸动画
  const dynCss = extractCssFromJsModule('src/renderer/dynamic-bg.js');
  assert.doesNotMatch(dynCss, /agDynbgLogoIdleBreath[^;]*infinite/i, '欢迎页 Logo 模糊光晕不得常驻 infinite 呼吸');

  // 4. community-lounge.js 弹幕轨道常态必须 animation: none 且 will-change: auto
  const clCss = extractCssFromJsModule('src/renderer/community-lounge.js');
  const clRules = parseCssRules(clCss);
  const defaultMarquee = clRules.find((r) => r.selector.trim() === '.ag-cl-marquee-track');
  assert.ok(defaultMarquee, '应存在 .ag-cl-marquee-track 默认规则');
  assert.match(defaultMarquee.body, /animation\s*:\s*none/i);
  assert.match(defaultMarquee.body, /will-change\s*:\s*auto/i);

  // 5. status-pill.js 非活跃态不得无限循环
  const spMod = loadStatusPillModule();
  for (const idleStatus of ['draft', 'todo', 'in_review', 'completed', 'shipped', 'paused']) {
    const bareInfiniteRe = new RegExp(`\\[data-status="${idleStatus}"\\]\\s+\\.ag-status-pill-[^{]*\\{[^}]*infinite`, 'i');
    assert.doesNotMatch(spMod.SHARED_STATUS_ANIMATION_CSS, bareInfiniteRe, `状态 ${idleStatus} 常态不得运行 infinite 动画`);
  }
});

// =========================================================================
// 2. 运行时门禁：AGThemeTriSwitch 静止 0 动画 / 0 rAF，点击切换激活后即刻收敛停帧
// =========================================================================
test('运行时门禁：AGThemeTriSwitch 挂载静止态 0 rAF、0 切换态，切换期间激活并结束后彻底停帧', () => {
  const mod = loadThemeTriSwitchModule();
  const env = createRichMockDom();
  const parent = env.doc.createElement('div');
  env.doc.body.appendChild(parent);

  const selectedModes = [];
  const sw = mod.mount({
    document: env.doc,
    window: env.win,
    getMode: () => 'auto',
    onSelect: (m) => selectedModes.push(m)
  });
  parent.appendChild(sw.host);

  // 执行 bootTimer(0) 后推进 1 秒静止时间
  env.stepClock(1000, 16);

  const wrap = sw.host.shadowRoot.querySelector('.wrap');
  assert.ok(wrap, '应挂载 ShadowRoot .wrap');
  assert.equal(env.rafQueue.size, 0, '静止空闲态 rAF 队列必须严格为 0');
  assert.equal(env.stats.rafScheduled, 0, '挂载静止态未交互前不得调度持续 rAF 循环');
  assert.equal(wrap.classList.contains('is-switching'), false, '静止态不得残留 is-switching 类');
  assert.equal(sw.host.hasAttribute('data-transitioning'), false, '静止态不得残留 data-transitioning 属性');
  assert.equal(sw.getState().animating, false);

  // 点击切换到 dark：过渡期间正常激活动画与视觉反馈
  sw.choose('dark');
  assert.deepEqual(selectedModes, ['dark']);
  assert.equal(wrap.classList.contains('is-switching'), true, '切换过渡期间应挂载 is-switching 激活流光');
  assert.equal(sw.host.getAttribute('data-transitioning'), 'true', '切换过渡期间应挂载 data-transitioning');
  assert.ok(env.rafQueue.size > 0 || env.stats.waapiAnimateCalls > 0, '切换期间应触发合成位移或点阵粒子形变');

  // 推进 300ms 超过 DURATION_MS(200ms)：切换完毕立即停帧归零
  env.stepClock(320, 16);
  assert.equal(wrap.classList.contains('is-switching'), false, '切换完成后必须立即移除 is-switching 停帧');
  assert.equal(sw.host.hasAttribute('data-transitioning'), false, '切换完成后必须移除 data-transitioning');
  assert.equal(env.rafQueue.size, 0, '切换完成后 rAF 队列必须立即归 0');
  assert.equal(sw.getState().animating, false);

  // 重复点击当前已激活档位 dark：不应空跑 rAF 与切换动画
  const rafBeforeSame = env.stats.rafScheduled;
  sw.choose('dark');
  assert.equal(env.stats.rafScheduled, rafBeforeSame, '点击已选中的相同档位不应空跑 rAF');
  assert.equal(wrap.classList.contains('is-switching'), false);

  // 窗口隐藏时同步 data-page-hidden="true"
  env.doc.hidden = true;
  env.doc.visibilityState = 'hidden';
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(sw.host.getAttribute('data-page-hidden'), 'true');

  sw.dispose();
  assert.equal(env.rafQueue.size, 0);
});

// =========================================================================
// 3. 运行时门禁：StarFounderBadge 挂载静止态 0 无限扫光，后台自动暂停
// =========================================================================
test('运行时门禁：StarFounderBadge 创世金徽章与流光黑金外观静止态无常驻无限扫光且支持隐藏暂停', () => {
  const starBadgeUi = require('../src/renderer/star-founder-badge.js');
  const env = createRichMockDom();

  const host = env.doc.createElement('div');
  const shadow = host.attachShadow({ mode: 'open' });
  const panel = env.doc.createElement('div');
  panel.id = 'panel';
  const hdr = env.doc.createElement('div');
  hdr.className = 'panel-header-bar';
  const actions = env.doc.createElement('div');
  actions.className = 'panel-header-actions';
  hdr.appendChild(actions);
  panel.appendChild(hdr);
  shadow.appendChild(panel);
  env.doc.body.appendChild(host);

  const founderBadge = {
    username: 'founder-tester',
    claimed: true,
    badgeNumber: 42,
    tier: 'founder',
    founderThemeActive: true
  };

  const ctrl = starBadgeUi.createStarBadgePanelController({
    document: env.doc,
    shadow,
    initialBadge: founderBadge
  });
  ctrl.render(founderBadge);
  starBadgeUi.applyFounderGoldThemeAttrs([host, panel], founderBadge, { document: env.doc });

  const cornerPill = shadow.querySelector('#ag-star-corner-pill');
  assert.ok(cornerPill, '应渲染顶栏创世徽章胶囊');
  assert.equal(cornerPill.classList.contains('is-founder'), true);
  assert.equal(host.getAttribute('data-founder-gold-theme'), 'true');
  assert.equal(env.rafQueue.size, 0, '徽章挂载静止态 0 rAF');
  assert.equal(env.intervalQueue.size, 0, '徽章挂载静止态 0 定时器');

  // 精简右栏徽章同样正常挂载且 0 定时/0 rAF
  const compactEl = starBadgeUi.buildCompactCornerBadgeEl(env.doc, founderBadge);
  assert.ok(compactEl.querySelector('.ag-star-corner-pill.is-founder'), '精简右栏创世徽章应正常渲染');

  // 隐藏态挂载暂停属性
  env.doc.hidden = true;
  starBadgeUi.applyFounderGoldThemeAttrs([host, panel], founderBadge, { document: env.doc });
  assert.equal(host.getAttribute('data-founder-gold-paused'), 'true');

  ctrl.dispose();
});

// =========================================================================
// 4. 运行时门禁：AGStatusPill 静止态 0 rAF、隐藏暂停与切换形变正常
// =========================================================================
test('运行时门禁：AGStatusPill 静止态 0 持续 rAF，切换状态可触发短暂形变，隐藏时同步暂停属性', () => {
  const spMod = loadStatusPillModule();
  const env = createRichMockDom();
  const ctrl = spMod.createSessionStatusPillController({
    document: env.doc,
    window: env.win,
    theme: 'dark'
  });
  env.doc.body.appendChild(ctrl.host);

  env.stepClock(600, 16);
  assert.equal(env.rafQueue.size, 0, '状态胶囊静止态 0 rAF');
  const rootBox = ctrl.host.shadowRoot.querySelector('#ag-status-pill-root');
  assert.equal(rootBox.getAttribute('data-status'), 'draft');

  // 点击切换到下一态（todo）触发短暂形变
  ctrl.sync({ status: 'completed', animate: true });
  assert.equal(rootBox.getAttribute('data-status'), 'completed');
  assert.equal(rootBox.classList.contains('ag-status-pill-is-morphing'), true);

  // 推进 600ms 形变类名清理完毕
  env.stepClock(600, 16);
  assert.equal(rootBox.classList.contains('ag-status-pill-is-morphing'), false);
  assert.equal(env.rafQueue.size, 0);

  // 窗口隐藏时挂起 data-page-hidden="true"
  env.doc.hidden = true;
  env.doc.visibilityState = 'hidden';
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(rootBox.getAttribute('data-page-hidden'), 'true');

  ctrl.destroy();
});

// =========================================================================
// 5. 运行时门禁：ComposerGlow 默认关闭零观察器零 rAF，开启休眠同步暂停 fallback
// =========================================================================
test('运行时门禁：ComposerGlow 默认关闭态 0 MutationObserver/0 ResizeObserver/0 rAF，开启休眠后停帧', () => {
  const composerGlowMod = require('../src/renderer/composer-glow.js');
  const env = createRichMockDom();

  const shell = env.doc.createElement('div');
  shell.setAttribute('data-testid', 'composer');
  const editor = env.doc.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  editor.isContentEditable = true;
  const btn = env.doc.createElement('button');
  shell.appendChild(editor);
  shell.appendChild(btn);
  env.doc.body.appendChild(shell);

  // 1) 默认关闭态：严禁挂载全局 MutationObserver / ResizeObserver 或启动 rAF
  const ctrl = composerGlowMod.createComposerGlowController({
    document: env.doc,
    window: env.win,
    initialConfig: { enabled: false },
    getExtraComposers: () => [shell],
    canvasContextFactory: () => null, // 强制走 CSS fallback 路径以验证 fallback 休眠暂停
    watchDocumentMutations: true
  });
  ctrl.start();
  env.stepClock(500, 16);

  assert.equal(env.stats.mutationObserversCreated, 0, '默认关闭态不得创建全局 MutationObserver');
  assert.equal(env.stats.resizeObserversCreated, 0, '默认关闭态不得创建全局 ResizeObserver');
  assert.equal(env.rafQueue.size, 0, '默认关闭态 rAF 队列必须为 0');

  // 2) 开启流光并走 CSS fallback -> 先让淡入过渡收敛，确认 fallback 处于 running -> 再推进 31 秒进入深度休眠 -> fallback 切为 paused 且 0 rAF
  ctrl.setConfig({ enabled: true, trigger: 'always', style: 'comet' });
  env.stepClock(1500, 16);
  const fbEl = env.doc.querySelector('.ag-composer-glow-fallback');
  assert.ok(fbEl, '无 WebGL 时应挂载 CSS fallback 层');
  assert.equal(fbEl.getAttribute('data-anim-state'), 'running', '活跃期 CSS fallback 应处于 running');

  env.stepClock(31500, 250);
  const metrics = ctrl.getMetrics();
  assert.equal(metrics.idleSleeping, true, '30 秒无操作后必须进入休眠');
  assert.equal(metrics.rafRunning, false, '休眠后 rafRunning 必须为 false');
  assert.equal(env.rafQueue.size, 0, '休眠后 rAF 队列必须为 0');
  assert.equal(fbEl.getAttribute('data-anim-state'), 'paused', '休眠后 CSS fallback 必须切为 paused 停帧');

  ctrl.dispose();
});

// =========================================================================
// 6. 运行时门禁：DynamicBg 默认关闭 0 rAF/0 定时；开启后打字静置 12s 自动休眠停帧
// =========================================================================
test('运行时门禁：DynamicBg 默认关闭 0 渲染，开启后输入静置 12 秒自动停帧休眠且隐藏停帧', () => {
  const dynBgMod = require('../src/renderer/dynamic-bg.js');
  const env = createRichMockDom({ startMs: 1000 });

  const stage = env.doc.createElement('main');
  const editor = env.doc.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  editor.isContentEditable = true;
  editor.textContent = 'hello';
  stage.appendChild(editor);
  env.doc.body.appendChild(stage);

  // 1) 默认关闭态：0 rAF、0 interval
  const ctrl = dynBgMod.createDynamicBgController({
    document: env.doc,
    window: env.win,
    initialConfig: { dynamicBgEnabled: false },
    getMainStageEl: () => stage,
    nowMs: env.getNow
  });
  ctrl.start();
  env.stepClock(1000, 50);
  assert.equal(env.rafQueue.size, 0, '默认关闭态 0 rAF');
  assert.equal(env.intervalQueue.size, 0, '默认关闭态 0 setInterval');

  // 2) 开启并进入 typing 态后，无继续键入超过 12s 自动停帧
  ctrl.setConfig({ dynamicBgEnabled: true, dynamicBgDotTrigger: 'cold_only' });
  ctrl.updateHostSignal({ route: '', phase: 'idle', isGenerating: false, isEmptyWelcome: true });
  env.doc.dispatchEvent({ type: 'input', target: editor });
  env.stepClock(500, 16);
  assert.equal(ctrl.getMetrics().activeState, 'typing');

  env.stepClock(13500, 50);
  const stAfterIdle = ctrl.getMetrics();
  assert.equal(stAfterIdle.pausedReason, 'typing_idle', `输入静置 12s 后应自动休眠停帧，实际 pausedReason=${stAfterIdle.pausedReason}`);
  assert.equal(stAfterIdle.rafActive, false, '输入静置休眠后 rafActive 必须为 false');
  assert.equal(env.rafQueue.size, 0, '输入静置休眠后 rAF 队列必须为 0');

  // 再次键入应立即唤醒绘制
  editor.textContent = 'hello world';
  env.doc.dispatchEvent({ type: 'input', target: editor });
  assert.equal(ctrl.getMetrics().rafActive, true, '新输入到来后应立即唤醒绘制');

  // 窗口隐藏立即停帧
  env.doc.hidden = true;
  env.doc.visibilityState = 'hidden';
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(ctrl.getMetrics().rafActive, false, '窗口隐藏后必须立即停止 rAF');
  assert.equal(env.rafQueue.size, 0);

  ctrl.dispose();
});

// =========================================================================
// 7. 运行时门禁：CommunityLounge 关闭与隐藏态彻底清除弹幕轨道并停帧
// =========================================================================
test('运行时门禁：CommunityLounge 关闭社区页/悬浮卡后清除弹幕轨道节点，页面隐藏时挂起停帧标记', () => {
  const clMod = require('../src/renderer/community-lounge.js');
  const env = createRichMockDom();

  const ctrl = clMod.createCommunityLoungeController({
    document: env.doc,
    window: env.win,
    fetchHubData: async () => ({
      ok: true,
      threads: [
        { number: 161, kind: 'issue', title: 'Test topic', author: 'elvis', state: 'open', commentsCount: 1, updatedAt: '2026-12-24T00:00:00Z' }
      ],
      danmaku: [
        { key: 'd1', threadNumber: 161, author: 'elvis', text: 'hello world', isFresh: true }
      ]
    })
  });

  // 打开全页社区页 -> 应渲染弹幕轨道
  ctrl.openFullPage();
  const pageEl = env.doc.getElementById('ag-community-lounge-page');
  assert.ok(pageEl, '应创建社区全页容器');
  assert.equal(pageEl.hidden, false);

  // 文档隐藏时必须挂载 data-cl-page-hidden="true"
  env.doc.hidden = true;
  env.doc.visibilityState = 'hidden';
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(pageEl.getAttribute('data-cl-page-hidden'), 'true', '文档隐藏时社区页必须标记 data-cl-page-hidden="true" 强制停帧');

  // 恢复可见
  env.doc.hidden = false;
  env.doc.visibilityState = 'visible';
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(pageEl.hasAttribute('data-cl-page-hidden'), false);

  // 关闭社区全页 -> 必须彻底清除弹幕轨道 DOM 且标记 paused
  ctrl.closeFullPage({ viaNativeNav: true });
  assert.equal(pageEl.hidden, true);
  assert.equal(pageEl.getAttribute('data-cl-paused'), 'true');
  assert.equal(pageEl.querySelectorAll('.ag-cl-marquee-track').length, 0, '关闭社区页后 DOM 中严禁残留后台弹幕轨道');

  // 打开悬浮卡（折叠条含弹幕）-> 关闭悬浮卡后同样 0 弹幕残留
  ctrl.detachToFloatingCard({ collapsed: true });
  const floatEl = env.doc.getElementById('ag-community-floating-card');
  assert.ok(floatEl);
  assert.equal(floatEl.hidden, false);
  ctrl.closeFloatingCard();
  assert.equal(floatEl.hidden, true);
  assert.equal(floatEl.getAttribute('data-cl-paused'), 'true');
  assert.equal(floatEl.querySelectorAll('.ag-cl-marquee-track').length, 0, '关闭社区悬浮卡后严禁残留后台弹幕轨道');

  ctrl.destroy();
});

// =========================================================================
// 8. 运行时门禁：OrbPositioning 静止态 0 rAF，页面隐藏时取消未决拖拽与重排 rAF
// =========================================================================
test('运行时门禁：OrbPositioning 静止态 0 rAF，窗口隐藏时立即取消进行中拖拽与挂起 rAF', () => {
  const orbMod = require('../src/renderer/orb-positioning.js');
  const env = createRichMockDom();
  const orbEl = env.doc.createElement('button');
  env.doc.body.appendChild(orbEl);

  const ctrl = orbMod.createOrbPositioningController({
    document: env.doc,
    window: env.win,
    initialAnchor: { x: 1200, y: 500 }
  });
  ctrl.attach(orbEl);
  assert.equal(env.rafQueue.size, 0, '悬浮球静止挂载 0 rAF');

  // 触发一次窗口 resize 挂起单帧 rAF，然后窗口隐藏应立即取消
  env.win.dispatchEvent({ type: 'resize' });
  assert.equal(env.rafQueue.size, 1);
  env.doc.hidden = true;
  env.doc.visibilityState = 'hidden';
  env.doc.dispatchEvent({ type: 'visibilitychange' });
  assert.equal(env.rafQueue.size, 0, '窗口隐藏后挂起的 resize rAF 必须立即取消');

  ctrl.destroy();
});
