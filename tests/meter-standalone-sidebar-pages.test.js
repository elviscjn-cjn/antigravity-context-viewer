'use strict';
/**
 * 专项回归单测：左侧栏「上下文汇总」「个人主页」「社区讨论」真正独立页面隔离 + 原生插件模式外链跳转通道
 *
 * 验证要点：
 * 1. 打开「上下文汇总」或「社区讨论」(#ag-community-lounge-page) 时，html[data-om-fullpage-active] 稳定保持 'true'，
 *    调用 syncRadialOrbVisibility() 后绝不会被重置为 'false'，且 80% 悬浮圆球 (#ctx-radial-orb) 与底部状态条同步隐藏；
 * 2. orb-positioning.detectBlockingHostModal 准确识别 communityLoungeActive 与 #ag-community-lounge-page；
 * 3. computeMainContentRect 与独立页定位逻辑将高度直铺到底边 vh（bottom: 0px）、宽度铺满右侧主区直达 vw（覆盖分屏辅助栏）；
 * 4. syncStandaloneTitlebarMask 精确覆盖中间旧会话顶栏，动态避让左上角全局工具按钮簇（含深浅三态胶囊）与右上角窗口控制区（兜底 140px），
 *    并支持仅打开「社区讨论」时同步启用、关闭时自动隐藏；
 * 5. 左侧栏旧会话列表项在独立页激活时彻底压灭双高亮；
 * 6. 原生插件模式（hasHostTransport() === true 但 window.__AGContextMeterLive === undefined）下，
 *    点击 X 外链（onOpenExternal / openQuickPortalUrlSafe）通过 callBackendWithPriority 准确触发 /open-external 路由。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = path.resolve(__dirname, '..');
const MAIN_JS_PATH = path.join(ROOT_DIR, 'src/renderer/main.js');
const INSIGHTS_JS_PATH = path.join(ROOT_DIR, 'src/renderer/insights-and-views.js');
const ORB_POS_JS_PATH = path.join(ROOT_DIR, 'src/renderer/orb-positioning.js');
const HOST_TRANSPORT_JS_PATH = path.join(ROOT_DIR, 'src/renderer/host-transport.js');
const QUICK_PORTAL_JS_PATH = path.join(ROOT_DIR, 'src/renderer/quick-issue-pr-portal.js');

const insightsMod = require(INSIGHTS_JS_PATH);
const orbPosMod = require(ORB_POS_JS_PATH);
const quickPortalMod = require(QUICK_PORTAL_JS_PATH);

/**
 * 轻量 DOM 模拟器：支持 querySelector/querySelectorAll/closest/style.setProperty/classList/getBoundingClientRect
 */
function createMockDom({ width = 1400, height = 900 } = {}) {
  class MockClassList {
    constructor(el) {
      this._el = el;
    }
    _tokens() {
      return String(this._el._className || '').split(/\s+/).filter(Boolean);
    }
    _write(arr) {
      this._el._className = arr.join(' ');
    }
    add(...cls) {
      const set = new Set(this._tokens());
      for (const c of cls) if (c) set.add(c);
      this._write(Array.from(set));
    }
    remove(...cls) {
      const drop = new Set(cls);
      this._write(this._tokens().filter((c) => !drop.has(c)));
    }
    contains(c) {
      return this._tokens().includes(c);
    }
  }

  class MockStyle {
    constructor() {
      this._props = new Map();
    }
    setProperty(k, v) {
      const key = String(k);
      const val = String(v);
      this._props.set(key, val);
      const camel = key.replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      this[camel] = val;
    }
    getPropertyValue(k) {
      return this._props.get(String(k)) || '';
    }
    removeProperty(k) {
      const key = String(k);
      this._props.delete(key);
      const camel = key.replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      delete this[camel];
    }
  }

  function matchSingleSelector(el, rawSel) {
    const sel = String(rawSel || '').trim();
    if (!sel || !el || el.nodeType !== 1) return false;

    // 处理后代组合（空格分隔，如 "[data-testid=\"title-menu-bar\"] button"）
    const parts = [];
    let buf = '';
    let bracketDepth = 0;
    let inQuote = '';
    for (let i = 0; i < sel.length; i += 1) {
      const ch = sel[i];
      if (inQuote) {
        buf += ch;
        if (ch === inQuote) inQuote = '';
        continue;
      }
      if (ch === '"' || ch === "'") {
        inQuote = ch;
        buf += ch;
        continue;
      }
      if (ch === '[') bracketDepth += 1;
      else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);
      if (/\s/.test(ch) && bracketDepth === 0) {
        if (buf.trim()) parts.push(buf.trim());
        buf = '';
      } else {
        buf += ch;
      }
    }
    if (buf.trim()) parts.push(buf.trim());

    if (parts.length > 1) {
      // 处理 ">" 子代组合
      const last = parts[parts.length - 1];
      if (!matchSimpleCompound(el, last)) return false;
      let idx = parts.length - 2;
      let cur = el.parentElement;
      while (idx >= 0) {
        if (parts[idx] === '>') {
          idx -= 1;
          if (!cur || !matchSimpleCompound(cur, parts[idx])) return false;
          cur = cur.parentElement;
          idx -= 1;
        } else {
          let found = false;
          while (cur) {
            if (matchSimpleCompound(cur, parts[idx])) {
              found = true;
              cur = cur.parentElement;
              break;
            }
            cur = cur.parentElement;
          }
          if (!found) return false;
          idx -= 1;
        }
      }
      return true;
    }
    return matchSimpleCompound(el, sel);
  }

  function matchSimpleCompound(el, raw) {
    let s = String(raw || '').trim();
    if (!s || s === '*') return true;
    if (s.includes(':not(')) {
      const notMatch = s.match(/:not\(([^)]+)\)/);
      if (notMatch) {
        if (matchSimpleCompound(el, notMatch[1])) return false;
        s = s.replace(notMatch[0], '');
      }
    }
    // 属性选择器
    const attrRe = /\[\s*([a-zA-Z0-9_-]+)(?:\s*(\*?=)\s*(?:"([^"]*)"|'([^']*)'|([^\]]*)))?(?:\s+[iI])?\s*\]/g;
    let m;
    while ((m = attrRe.exec(s)) !== null) {
      const attrName = m[1];
      const op = m[2];
      const expected = m[3] ?? m[4] ?? m[5] ?? '';
      const isCI = /\s+[iI]\s*\]$/.test(m[0]);
      const actual = attrName === 'class' ? String(el.className || '') : el.getAttribute(attrName);
      if (!op) {
        if (actual == null) return false;
      } else if (op === '=') {
        if (actual == null) return false;
        if (isCI) {
          if (String(actual).toLowerCase() !== String(expected).toLowerCase()) return false;
        } else if (String(actual) !== String(expected)) {
          return false;
        }
      } else if (op === '*=') {
        if (actual == null) return false;
        if (isCI) {
          if (!String(actual).toLowerCase().includes(String(expected).toLowerCase())) return false;
        } else if (!String(actual).includes(String(expected))) {
          return false;
        }
      }
    }
    const stripped = s.replace(attrRe, '');
    const idMatches = stripped.match(/#[a-zA-Z0-9_-]+/g) || [];
    for (const idTok of idMatches) {
      if (el.id !== idTok.slice(1)) return false;
    }
    const clsMatches = stripped.match(/\.[a-zA-Z0-9_-]+/g) || [];
    for (const clsTok of clsMatches) {
      if (!el.classList.contains(clsTok.slice(1))) return false;
    }
    const tagMatch = stripped.match(/^([a-zA-Z0-9_-]+)/);
    if (tagMatch && String(el.tagName || '').toLowerCase() !== tagMatch[1].toLowerCase()) {
      return false;
    }
    return true;
  }

  function splitSelectorList(selector) {
    const out = [];
    let cur = '';
    let depth = 0;
    let quote = '';
    for (let i = 0; i < selector.length; i += 1) {
      const ch = selector[i];
      if (quote) {
        cur += ch;
        if (ch === quote) quote = '';
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        cur += ch;
        continue;
      }
      if (ch === '[' || ch === '(') depth += 1;
      else if (ch === ']' || ch === ')') depth = Math.max(0, depth - 1);
      if (ch === ',' && depth === 0) {
        if (cur.trim()) out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }

  function matchSelectorList(el, selector) {
    return splitSelectorList(String(selector || '')).some((part) => matchSingleSelector(el, part));
  }

  class MockElement {
    constructor(tag, ownerDoc) {
      this.nodeType = 1;
      this.tagName = String(tag || 'div').toUpperCase();
      this.ownerDocument = ownerDoc;
      this.id = '';
      this._className = '';
      this.classList = new MockClassList(this);
      this.attrs = new Map();
      this.dataset = {};
      this.style = new MockStyle();
      this.children = [];
      this.parentElement = null;
      this.hidden = false;
      this._textContent = '';
      this._listeners = new Map();
      this._rect = null;
      this._computedStyle = {};
    }
    get className() { return this._className; }
    set className(v) { this._className = String(v || ''); }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument?.documentElement) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this._textContent + this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) {
      this._textContent = String(v ?? '');
      this.children = [];
    }
    get firstChild() { return this.children[0] || null; }
    get nextSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 ? (this.parentElement.children[idx + 1] || null) : null;
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      if (key === 'id') this.id = val;
      if (key === 'class') this._className = val;
      this.attrs.set(key, val);
    }
    getAttribute(k) {
      const key = String(k);
      if (key === 'id') return this.id || null;
      if (key === 'class') return this._className;
      return this.attrs.has(key) ? this.attrs.get(key) : null;
    }
    hasAttribute(k) {
      return this.getAttribute(k) != null;
    }
    removeAttribute(k) {
      const key = String(k);
      if (key === 'id') this.id = '';
      this.attrs.delete(key);
    }
    appendChild(child) {
      if (!child) return child;
      if (child.parentElement) child.parentElement.removeChild(child);
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (!child) return child;
      if (child.parentElement) child.parentElement.removeChild(child);
      child.parentElement = this;
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx >= 0) this.children.splice(idx, 0, child);
      else this.children.push(child);
      return child;
    }
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        child.parentElement = null;
      }
      return child;
    }
    remove() {
      if (this.parentElement) this.parentElement.removeChild(this);
    }
    contains(node) {
      if (!node) return false;
      let cur = node;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    matches(sel) {
      return matchSelectorList(this, sel);
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (matchSelectorList(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (matchSelectorList(ch, sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }
    getBoundingClientRect() {
      return this._rect || { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }
    removeEventListener(type, fn) {
      const arr = this._listeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    }
    click() {
      for (const fn of (this._listeners.get('click') || []).slice()) {
        fn({ type: 'click', target: this, currentTarget: this, preventDefault() {}, stopPropagation() {} });
      }
    }
    focus() {
      if (this.ownerDocument) this.ownerDocument.activeElement = this;
    }
  }

  const doc = {
    documentElement: null,
    head: null,
    body: null,
    activeElement: null,
    visibilityState: 'visible',
    hidden: false,
    _listeners: new Map(),
    createElement(tag) {
      return new MockElement(tag, doc);
    },
    createElementNS(_ns, tag) {
      return new MockElement(tag, doc);
    },
    getElementById(id) {
      if (!id) return null;
      const walk = (node) => {
        if (!node) return null;
        if (node.id === id) return node;
        for (const ch of node.children) {
          const hit = walk(ch);
          if (hit) return hit;
        }
        return null;
      };
      return walk(doc.documentElement);
    },
    querySelectorAll(sel) {
      return doc.documentElement ? doc.documentElement.querySelectorAll(sel) : [];
    },
    querySelector(sel) {
      return doc.documentElement ? doc.documentElement.querySelector(sel) : null;
    },
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = this._listeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    }
  };
  doc.documentElement = new MockElement('html', doc);
  doc.documentElement.clientWidth = width;
  doc.documentElement.clientHeight = height;
  doc.head = new MockElement('head', doc);
  doc.body = new MockElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);

  const win = {
    innerWidth: width,
    innerHeight: height,
    document: doc,
    _listeners: new Map(),
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = this._listeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    getComputedStyle(node) {
      const cs = node?._computedStyle || {};
      return {
        backgroundColor: cs.backgroundColor || 'rgba(0, 0, 0, 0)',
        borderBottomWidth: cs.borderBottomWidth || '0px',
        borderBottomStyle: cs.borderBottomStyle || 'none',
        borderBottomColor: cs.borderBottomColor || 'transparent',
        getPropertyValue: (prop) => cs[prop] || node?.style?.getPropertyValue?.(prop) || ''
      };
    },
    setTimeout,
    clearTimeout
  };

  return { doc, win };
}

/**
 * 从 main.js 提取指定函数源码段，用于精准单元测试真实函数行为
 */
function extractTopLevelFunction(source, funcHeader) {
  const start = source.indexOf(funcHeader);
  assert.notEqual(start, -1, `未找到函数定义: ${funcHeader}`);
  const parenStart = source.indexOf('(', start);
  assert.notEqual(parenStart, -1, `未找到函数参数括号: ${funcHeader}`);
  let pDepth = 0;
  let parenEnd = -1;
  let pStr = '';
  let pEsc = false;
  for (let i = parenStart; i < source.length; i += 1) {
    const ch = source[i];
    if (pStr) {
      if (pEsc) { pEsc = false; continue; }
      if (ch === '\\') { pEsc = true; continue; }
      if (ch === pStr) pStr = '';
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { pStr = ch; continue; }
    if (ch === '(') pDepth += 1;
    else if (ch === ')') {
      pDepth -= 1;
      if (pDepth === 0) { parenEnd = i; break; }
    }
  }
  assert.notEqual(parenEnd, -1, `函数参数括号未闭合: ${funcHeader}`);
  let braceIdx = source.indexOf('{', parenEnd);
  assert.notEqual(braceIdx, -1, `未找到函数体左花括号: ${funcHeader}`);
  let depth = 0;
  let inStr = '';
  let inLineComment = false;
  let inBlockComment = false;
  let escaped = false;
  for (let i = braceIdx; i < source.length; i += 1) {
    const ch = source[i];
    const next = source[i + 1] || '';
    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 1;
      }
      continue;
    }
    if (inStr) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (ch === inStr) inStr = '';
      continue;
    }
    if (ch === '/' && next === '/') {
      inLineComment = true;
      i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      inStr = ch;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`函数花括号未闭合: ${funcHeader}`);
}

test('1. orb-positioning.detectBlockingHostModal 准确识别社区讨论独立页选项与 DOM 节点', () => {
  const { doc } = createMockDom();
  assert.deepEqual(
    orbPosMod.detectBlockingHostModal(doc, { communityLoungeActive: true }),
    { blocked: true, reason: 'community-lounge' }
  );

  const clPage = doc.createElement('section');
  clPage.id = 'ag-community-lounge-page';
  clPage.setAttribute('data-ag-community-page', 'true');
  clPage._rect = { left: 260, top: 36, right: 1400, bottom: 900, width: 1140, height: 864 };
  doc.body.appendChild(clPage);

  assert.deepEqual(
    orbPosMod.detectBlockingHostModal(doc, {}),
    { blocked: true, reason: 'community-lounge' },
    '可见的 #ag-community-lounge-page 必须阻塞悬浮圆球'
  );

  clPage.hidden = true;
  assert.deepEqual(
    orbPosMod.detectBlockingHostModal(doc, {}),
    { blocked: false, reason: null },
    '关闭 #ag-community-lounge-page 后不再阻塞悬浮圆球'
  );
});

test('2. main.js syncRadialOrbVisibility 在上下文汇总或社区讨论打开时稳定保持 data-om-fullpage-active="true" 且隐藏 #ctx-radial-orb', () => {
  const mainSrc = fs.readFileSync(MAIN_JS_PATH, 'utf8');
  const syncOrbSrc = extractTopLevelFunction(mainSrc, 'function syncRadialOrbVisibility()');

  const { doc, win } = createMockDom({ width: 1400, height: 900 });
  const titleBar = doc.createElement('div');
  titleBar.setAttribute('data-testid', 'title-menu-bar');
  titleBar._rect = { left: 0, top: 0, right: 1400, bottom: 36, width: 1400, height: 36 };
  titleBar._computedStyle = { backgroundColor: 'rgb(24, 24, 27)' };
  doc.body.appendChild(titleBar);

  const orbEl = doc.createElement('button');
  orbEl.id = 'ctx-radial-orb';
  doc.body.appendChild(orbEl);

  const hostEl = doc.createElement('div');
  hostEl.id = 'ag-context-meter';
  doc.body.appendChild(hostEl);

  const clPage = doc.createElement('section');
  clPage.id = 'ag-community-lounge-page';
  clPage._rect = { left: 260, top: 36, right: 1400, bottom: 900, width: 1140, height: 864 };
  clPage.hidden = true;
  doc.body.appendChild(clPage);

  const insPage = doc.createElement('section');
  insPage.id = 'ag-context-insights-page';
  insPage._rect = { left: 260, top: 36, right: 1400, bottom: 900, width: 1140, height: 864 };
  insPage.hidden = true;
  doc.body.appendChild(insPage);

  win.AGOrbPositioning = orbPosMod;
  win.AGInsightsAndViews = insightsMod;

  let clFullPageOpen = false;
  let insPageVisible = false;
  const ctx = {
    window: win,
    document: doc,
    state: { disposed: false, radialMenuOpen: false },
    radialDisposed: false,
    host: hostEl,
    hostSettingsModalOpen: false,
    hostSettingsCtrl: null,
    insightsHostCtrl: { getState: () => ({ pageVisible: insPageVisible, profileVisible: false }) },
    communityLoungeCtrl: { getState: () => ({ fullPageOpen: clFullPageOpen }) },
    panelDockMode: 'aux',
    dockPosition: 'aux',
    dockFallbackReason: '',
    el: (id) => (id === 'ctx-radial-orb' ? orbEl : null),
    setAttrIfChanged: (node, k, v) => { if (node && node.getAttribute?.(k) !== v) node.setAttribute?.(k, v); },
    isModeFeatureEnabled: () => true,
    ensureRadialHostAtBodyEnd: () => {},
    applyOrbPositionToDom: () => {},
    syncFloatingOrbState: () => {},
    closeRadialMenu: () => {},
    syncRadialOrbHiddenUi: () => {},
    syncDynamicBgViewVisibility: () => {}
  };
  vm.createContext(ctx);
  vm.runInContext(`${syncOrbSrc}\nthis.runSync = syncRadialOrbVisibility;`, ctx);

  // 初始会话态：圆球可见，data-om-fullpage-active 为 false
  ctx.runSync();
  assert.equal(doc.documentElement.getAttribute('data-om-fullpage-active'), 'false');
  assert.equal(orbEl.hidden, false);

  // 打开「社区讨论」：即使连续多次调用 syncRadialOrbVisibility，也必须稳定保持 'true' 并隐藏圆球与启用顶栏遮罩
  clFullPageOpen = true;
  clPage.hidden = false;
  ctx.runSync();
  ctx.runSync();
  assert.equal(doc.documentElement.getAttribute('data-om-fullpage-active'), 'true', '社区讨论打开后 data-om-fullpage-active 不得被重置为 false');
  assert.equal(orbEl.hidden, true, '社区讨论打开时 80% 悬浮圆球必须隐藏');
  assert.equal(orbEl.style.display, 'none');
  const maskForCl = doc.getElementById('ag-standalone-titlebar-mask');
  assert.ok(maskForCl && !maskForCl.hidden, '社区讨论打开时必须同步激活顶栏遮罩带');

  // 切回会话：恢复圆球、关闭顶栏遮罩
  clFullPageOpen = false;
  clPage.hidden = true;
  ctx.runSync();
  assert.equal(doc.documentElement.getAttribute('data-om-fullpage-active'), 'false');
  assert.equal(orbEl.hidden, false);
  assert.equal(doc.getElementById('ag-standalone-titlebar-mask')?.hidden, true);

  // 打开「上下文汇总」：保持 'true' 且隐藏圆球
  insPageVisible = true;
  insPage.hidden = false;
  ctx.runSync();
  assert.equal(doc.documentElement.getAttribute('data-om-fullpage-active'), 'true');
  assert.equal(orbEl.hidden, true);
});

test('3. computeMainContentRect 直铺到底边 vh 且横跨整个右侧主区到 vw（覆盖底栏缝隙与右侧分屏）', () => {
  const { doc, win } = createMockDom({ width: 1440, height: 900 });

  const shell = doc.createElement('div');
  shell.className = 'agy-shell';
  const titleRow = doc.createElement('div');
  titleRow.className = 'shrink-0';
  const titleMenu = doc.createElement('div');
  titleMenu.setAttribute('data-testid', 'title-menu-bar');
  titleMenu._rect = { left: 0, top: 0, right: 1440, bottom: 36, width: 1440, height: 36 };
  titleRow._rect = { left: 0, top: 0, right: 1440, bottom: 36, width: 1440, height: 36 };
  titleRow.appendChild(titleMenu);

  const sidebar = doc.createElement('aside');
  sidebar._rect = { left: 0, top: 36, right: 256, bottom: 900, width: 256, height: 864 };

  // 模拟旧会话 .agy-sheet 底部留出 64px 状态条区且右侧因开着辅助分屏只到 980px
  const sheet = doc.createElement('div');
  sheet.className = 'agy-sheet';
  sheet._rect = { left: 257, top: 36, right: 980, bottom: 836, width: 723, height: 800 };

  shell.appendChild(titleRow);
  shell.appendChild(sidebar);
  shell.appendChild(sheet);
  doc.body.appendChild(shell);

  const rect = insightsMod.computeMainContentRect(doc, win, sidebar);
  assert.equal(rect.left, 257);
  assert.equal(rect.top, 36);
  assert.equal(rect.right, 1440, '独立页必须铺满到窗口最右边界 vw，覆盖右侧分屏辅助栏');
  assert.equal(rect.bottom, 900, '独立页必须直铺到窗口最底边 vh，消除底部状态条露出');
  assert.equal(rect.width, 1183);
  assert.equal(rect.height, 864);
});

test('4. syncStandaloneTitlebarMask 精确遮盖中间旧会话顶栏，避让左上全局按钮与右上窗口三键', () => {
  const { doc, win } = createMockDom({ width: 1400, height: 900 });

  const shell = doc.createElement('div');
  shell.className = 'agy-shell';
  const titleRow = doc.createElement('div');
  titleRow.className = 'shrink-0';
  titleRow._rect = { left: 0, top: 0, right: 1400, bottom: 38, width: 1400, height: 38 };
  titleRow._computedStyle = {
    backgroundColor: 'rgb(28, 28, 32)',
    borderBottomWidth: '1px',
    borderBottomStyle: 'solid',
    borderBottomColor: 'rgba(255, 255, 255, 0.08)'
  };

  const titleMenu = doc.createElement('div');
  titleMenu.setAttribute('data-testid', 'title-menu-bar');
  titleMenu._rect = { left: 0, top: 0, right: 1400, bottom: 38, width: 1400, height: 38 };

  // 左上角全局工具簇：A 菜单 + 侧栏开关 + 后退前进 + 搜索 + 深浅三态胶囊 (最右 292px)
  const appMenu = doc.createElement('button');
  appMenu.setAttribute('data-testid', 'app-menu-button');
  appMenu._rect = { left: 8, top: 6, right: 36, bottom: 32, width: 28, height: 26 };

  const sbToggle = doc.createElement('button');
  sbToggle.setAttribute('data-testid', 'sidebar-toggle');
  sbToggle._rect = { left: 42, top: 6, right: 70, bottom: 32, width: 28, height: 26 };

  const searchBtn = doc.createElement('button');
  searchBtn.setAttribute('aria-label', '全局搜索');
  searchBtn._rect = { left: 140, top: 6, right: 204, bottom: 32, width: 64, height: 26 };

  const triSwitch = doc.createElement('div');
  triSwitch.id = 'ag-theme-tri-switch-host';
  triSwitch._rect = { left: 212, top: 6, right: 292, bottom: 32, width: 80, height: 26 };

  // 中间旧会话面包屑与「打开 IDE」按钮（位于 330px ~ 1120px，必须被完全遮盖）
  const crumbBtn = doc.createElement('button');
  crumbBtn.textContent = 'antigravity-test / 打标签';
  crumbBtn._rect = { left: 330, top: 6, right: 520, bottom: 32, width: 190, height: 26 };

  // 最右上角窗口三键（1262 ~ 1400, 宽 138px）
  const winCtrls = doc.createElement('div');
  winCtrls.setAttribute('data-testid', 'custom-window-controls');
  winCtrls._rect = { left: 1262, top: 0, right: 1400, bottom: 38, width: 138, height: 38 };

  titleMenu.appendChild(appMenu);
  titleMenu.appendChild(sbToggle);
  titleMenu.appendChild(searchBtn);
  titleMenu.appendChild(triSwitch);
  titleMenu.appendChild(crumbBtn);
  titleRow.appendChild(titleMenu);
  titleRow.appendChild(winCtrls);

  const sidebar = doc.createElement('aside');
  sidebar._rect = { left: 0, top: 38, right: 256, bottom: 900, width: 256, height: 862 };

  shell.appendChild(titleRow);
  shell.appendChild(sidebar);
  doc.body.appendChild(shell);

  const res = insightsMod.syncStandaloneTitlebarMask(doc, win, { active: true, sidebarContainer: sidebar });
  assert.equal(res.visible, true);
  assert.equal(res.left, 300, 'maskLeft 必须是三态胶囊右沿 292 + 8 = 300，绝不遮挡左上全局工具簇且能盖住 330px 起的旧会话面包屑');
  assert.equal(res.right, 138, 'winControlsReserveRight 必须精确避让右上角 138px 窗口控制区');
  assert.equal(res.height, 38);
  assert.equal(res.background, 'rgb(28, 28, 32)');

  const maskEl = doc.getElementById('ag-standalone-titlebar-mask');
  assert.ok(maskEl && !maskEl.hidden);
  assert.equal(maskEl.style.getPropertyValue('left'), '300px');
  assert.equal(maskEl.style.getPropertyValue('right'), '138px');
  assert.equal(maskEl.style.getPropertyValue('height'), '38px');
  assert.equal(maskEl.style.getPropertyValue('-webkit-app-region'), 'drag');

  // 移除自定义窗口控制容器，验证兜底 140px
  winCtrls.remove();
  const fallbackRes = insightsMod.syncStandaloneTitlebarMask(doc, win, { active: true, sidebarContainer: sidebar });
  assert.equal(fallbackRes.right, 140, '缺失窗口控制容器时必须兜底预留 140px');

  // 切出独立页 -> 自动隐藏遮罩
  const offRes = insightsMod.syncStandaloneTitlebarMask(doc, win, { active: false });
  assert.equal(offRes.visible, false);
  assert.equal(maskEl.hidden, true);
});

test('5. 独立页打开时彻底压灭左侧旧会话双高亮、设置 bottom:0px 并注入全方位 CSS 隔离屏障', () => {
  const css = insightsMod.SIDEBAR_INSIGHTS_HOST_CSS;
  assert.doesNotMatch(css, /body:has\(/, '严禁引入 body:has(...) 选择器');
  for (const token of [
    'html[data-om-fullpage-active="true"] #ag-om-main-capsule-host { display: none !important; }',
    'html[data-om-fullpage-active="true"] #ctx-radial-orb',
    'html[data-om-fullpage-active="true"] #composer-status-bar',
    'html[data-om-fullpage-active="true"] #ag-composer-status-bar',
    'html[data-om-fullpage-active="true"] #ag-classic-topbar-strip-host',
    'html[data-om-fullpage-active="true"] #ag-compact-right-pane-root',
    'html[data-om-fullpage-active="true"] [class*="@container/titlebar"]',
    'html[data-om-fullpage-active="true"] [data-testid="pane-titlebar-toolbar"]',
    'html[data-om-fullpage-active="true"] aside [data-session-id]',
    'html[data-om-fullpage-active="true"] aside a[href*="/c/"]'
  ]) {
    assert.ok(css.includes(token), `样式表缺少独立页隔离规则: ${token}`);
  }

  const { doc, win } = createMockDom({ width: 1400, height: 900 });
  const titleRow = doc.createElement('div');
  titleRow.className = 'shrink-0';
  titleRow.setAttribute('data-testid', 'title-menu-bar');
  titleRow._rect = { left: 0, top: 0, right: 1400, bottom: 36, width: 1400, height: 36 };
  doc.body.appendChild(titleRow);

  const sidebar = doc.createElement('aside');
  sidebar.setAttribute('data-testid', 'left-sidebar');
  sidebar._rect = { left: 0, top: 36, right: 256, bottom: 900, width: 256, height: 864 };
  const pluginsBtn = doc.createElement('button');
  pluginsBtn.setAttribute('data-testid', 'plugins-button');
  pluginsBtn.textContent = '自定义扩展';
  sidebar.appendChild(pluginsBtn);

  const oldSessionRow = doc.createElement('div');
  oldSessionRow.className = 'left-nav-item bg-sidebar-secondary active';
  oldSessionRow.setAttribute('data-session-id', 'sess-old-1');
  oldSessionRow.setAttribute('aria-current', 'page');
  oldSessionRow.textContent = '旧会话项';
  sidebar.appendChild(oldSessionRow);

  const oldSessionLink = doc.createElement('a');
  oldSessionLink.setAttribute('href', '/c/sess-old-2');
  oldSessionLink.className = 'bg-accent selected';
  oldSessionLink.setAttribute('data-active', 'true');
  oldSessionLink.textContent = '旧会话链接';
  sidebar.appendChild(oldSessionLink);

  const sheet = doc.createElement('div');
  sheet.className = 'agy-sheet';
  sheet._rect = { left: 257, top: 36, right: 1100, bottom: 840, width: 843, height: 804 };

  doc.body.appendChild(sidebar);
  doc.body.appendChild(sheet);

  const ctrl = insightsMod.createSidebarInsightsHostController({
    document: doc,
    window: win,
    lang: 'zh-CN',
    tokenData: { summary: { totalTokens: 1000 }, dailyMap: {}, crossSessionInsights: { sessionArchives: [] } },
    liveState: {},
    accountState: { activeAccount: null, accounts: [] }
  });
  ctrl.syncMount('zh-CN');
  ctrl.openContextDetails();

  assert.equal(doc.documentElement.getAttribute('data-om-fullpage-active'), 'true');
  assert.equal(oldSessionRow.getAttribute('data-ag-si-muted'), 'true');
  assert.equal(oldSessionRow.getAttribute('aria-current'), 'false');
  assert.equal(oldSessionRow.classList.contains('bg-sidebar-secondary'), false);
  assert.equal(oldSessionLink.getAttribute('data-ag-si-muted'), 'true');
  assert.equal(oldSessionLink.getAttribute('data-active'), 'false');
  assert.equal(oldSessionLink.classList.contains('bg-accent'), false);

  const insightsBtn = doc.getElementById('ag-sidebar-insights-btn');
  assert.equal(insightsBtn.getAttribute('data-active'), 'true');
  assert.equal(insightsBtn.getAttribute('aria-current'), 'page');

  const pageEl = doc.getElementById('ag-context-insights-page');
  assert.equal(pageEl.style.getPropertyValue('bottom'), '0px', '上下文汇总独立页必须直铺 bottom: 0px');
  assert.equal(pageEl.style.getPropertyValue('right'), '0px', '上下文汇总独立页必须直铺 right: 0px');
  assert.equal(doc.getElementById('ag-standalone-titlebar-mask')?.hidden, false);

  // 关闭独立页返回原会话，恢复旧会话高亮并撤除顶栏遮罩
  ctrl.closeContextDetails({ viaNativeNav: false });
  assert.equal(doc.documentElement.getAttribute('data-om-fullpage-active'), 'false');
  assert.equal(oldSessionRow.getAttribute('aria-current'), 'page');
  assert.equal(oldSessionRow.classList.contains('bg-sidebar-secondary'), true);
  assert.equal(doc.getElementById('ag-standalone-titlebar-mask')?.hidden, true);
  ctrl.destroy();
});

test('6. 原生插件 hostTransport 模式下（无 __AGContextMeterLive）外链点击准确调用 /open-external 并透传社区 #161 能力', async () => {
  const mainSrc = fs.readFileSync(MAIN_JS_PATH, 'utf8');
  const hostTransportSrc = fs.readFileSync(HOST_TRANSPORT_JS_PATH, 'utf8');

  // 确认 main.js 同步社区控制器时已完整透传 #161 读写与鉴权能力及全通道外链，且 btn-panel-switch-compact 主动 blur
  assert.match(mainSrc, /onOpenExternal:\s*\(url\)\s*=>\s*\{\s*void openExternalViaHostPriority\(url\);\s*\}/);
  assert.match(mainSrc, /getSubmitStatus:\s*\(opts\)\s*=>\s*fetchCommunitySubmitStatusFromHost\(opts\)/);
  assert.match(mainSrc, /liveRoute:\s*'\/community-lounge-feed'/);
  assert.match(mainSrc, /liveRoute:\s*'\/community-lounge-comment'/);
  assert.match(mainSrc, /liveRoute:\s*'\/community-auth-start'/);
  assert.match(mainSrc, /liveRoute:\s*'\/community-auth-poll'/);
  assert.match(mainSrc, /el\('btn-panel-switch-compact'\)\?\.addEventListener\('click',\s*\(\)\s*=>\s*\{[\s\S]{0,120}\.blur\?\.\(\)/);

  // 真实提取并运行 host-transport + hasLiveHttpBridge + callBackendWithPriority + openExternalViaHostPriority + openQuickPortalUrlSafe
  const hasLiveFn = extractTopLevelFunction(mainSrc, 'function hasLiveHttpBridge()');
  const shouldPreferFn = extractTopLevelFunction(mainSrc, 'function shouldPreferLiveHost(');
  const callBackendFn = extractTopLevelFunction(mainSrc, 'async function callBackendWithPriority(');
  const openExtFn = extractTopLevelFunction(mainSrc, 'async function openExternalViaHostPriority(');
  const openQuickPortalFn = extractTopLevelFunction(mainSrc, 'function openQuickPortalUrlSafe(');

  const invokedCalls = [];
  const fakeTransport = {
    backendSource: 'native-sidecar',
    version: '1.1.3',
    capabilities: { openExternal: true, communitySubmit: true },
    async invoke(route, body) {
      invokedCalls.push({ route, body });
      return { ok: true, opened: true };
    }
  };

  let windowOpenCalled = false;
  const fakeWindow = {
    __AGContextMeterLive: undefined,
    contextMeterAPI: undefined,
    open: () => {
      windowOpenCalled = true;
      return {};
    }
  };

  const sandbox = {
    window: fakeWindow,
    globalThis: null,
    console,
    URL,
    Set,
    Map,
    WeakMap,
    Promise,
    Date,
    Object,
    Array,
    Number,
    String,
    Boolean,
    RegExp,
    JSON,
    Math,
    AbortController,
    setTimeout,
    clearTimeout,
    METER_RENDERER_VERSION: '1.1.3',
    failedLiveHostRoutes: new Set(),
    backendStatus: { liveHealthy: true, ipcBackendVersion: '' },
    syncObservedBackendMeta: () => {},
    QUICK_PORTAL_MOD: quickPortalMod
  };
  sandbox.globalThis = sandbox;
  sandbox.__AGContextMeterHostTransport = fakeTransport;

  vm.createContext(sandbox);
  vm.runInContext(
    `${hostTransportSrc}\n${hasLiveFn}\n${shouldPreferFn}\n${callBackendFn}\n${openExtFn}\n${openQuickPortalFn}\n`
    + `this.openExternalViaHostPriority = openExternalViaHostPriority;\n`
    + `this.openQuickPortalUrlSafe = openQuickPortalUrlSafe;\n`,
    sandbox
  );

  // 场景 A：社区讨论 onOpenExternal -> openExternalViaHostPriority('https://x.com/nan_elvis')
  const r1 = await sandbox.openExternalViaHostPriority('https://x.com/nan_elvis');
  assert.equal(r1.ok, true, '原生插件 hostTransport 模式下点击 X 按钮必须成功打开');
  assert.equal(invokedCalls.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(invokedCalls[0])), {
    route: '/open-external',
    body: { url: 'https://x.com/nan_elvis' }
  });
  assert.equal(windowOpenCalled, false, 'hostTransport 成功打开后不应降级调用 window.open');

  // 场景 B：QuickPortal openQuickPortalUrlSafe('https://x.com/nan_elvis')
  const r2 = await sandbox.openQuickPortalUrlSafe('https://x.com/nan_elvis');
  assert.equal(r2.ok, true);
  assert.equal(invokedCalls.length, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(invokedCalls[1])), {
    route: '/open-external',
    body: { url: 'https://x.com/nan_elvis' }
  });
});

test('7. ensureComposerStatusBarMounted 在独立页激活时立刻隐藏底部状态条并清理克隆条', () => {
  const mainSrc = fs.readFileSync(MAIN_JS_PATH, 'utf8');
  const csbMountSrc = extractTopLevelFunction(mainSrc, 'function ensureComposerStatusBarMounted(');

  const { doc, win } = createMockDom({ width: 1400, height: 900 });
  const csbBar = doc.createElement('div');
  csbBar.id = 'composer-status-bar';
  csbBar.hidden = false;
  doc.body.appendChild(csbBar);

  let clonesRemoved = 0;
  const ctx = {
    window: win,
    document: doc,
    console,
    state: { disposed: false, pluginSuspended: false },
    el: (id) => (id === 'composer-status-bar' ? csbBar : null),
    isHostMarketplaceActive: () => false,
    sessionViewsFullPageActive: () => false,
    isModeFeatureEnabled: () => true,
    removeAllPaneCloneStatusBars: () => { clonesRemoved += 1; }
  };
  vm.createContext(ctx);
  vm.runInContext(`${csbMountSrc}\nthis.runMount = ensureComposerStatusBarMounted;`, ctx);

  // 独立页激活 -> 底栏必须立即隐藏且清理所有克隆底栏
  doc.documentElement.setAttribute('data-om-fullpage-active', 'true');
  const res = ctx.runMount();
  assert.equal(Array.from(res || []).length, 0);
  assert.equal(csbBar.hidden, true, '独立页打开时 #composer-status-bar 必须隐藏');
  assert.equal(clonesRemoved, 1, '独立页打开时必须清理所有克隆底栏');
});

test('8. Issue #491：完整工作台（pageDockFullVisible）不得将 data-om-fullpage-active 误设为 true，同时保持悬浮圆球隐藏与动态背景让位', () => {
  const mainSrc = fs.readFileSync(MAIN_JS_PATH, 'utf8');
  const syncOrbSrc = extractTopLevelFunction(mainSrc, 'function syncRadialOrbVisibility()');

  const { doc, win } = createMockDom({ width: 1400, height: 900 });
  const titleBar = doc.createElement('div');
  titleBar.setAttribute('data-testid', 'title-menu-bar');
  titleBar._rect = { left: 0, top: 0, right: 1400, bottom: 36, width: 1400, height: 36 };
  titleBar._computedStyle = { backgroundColor: 'rgb(24, 24, 27)' };
  doc.body.appendChild(titleBar);

  const orbEl = doc.createElement('button');
  orbEl.id = 'ctx-radial-orb';
  doc.body.appendChild(orbEl);

  const hostEl = doc.createElement('div');
  hostEl.id = 'ag-context-meter';
  hostEl.setAttribute('data-dock', 'page');
  doc.body.appendChild(hostEl);

  const panelEl = doc.createElement('div');
  panelEl.id = 'panel';
  panelEl.hidden = false;
  doc.body.appendChild(panelEl);

  const insPage = doc.createElement('section');
  insPage.id = 'ag-context-insights-page';
  insPage._rect = { left: 260, top: 36, right: 1400, bottom: 900, width: 1140, height: 864 };
  insPage.hidden = true;
  doc.body.appendChild(insPage);

  win.AGOrbPositioning = orbPosMod;
  win.AGInsightsAndViews = insightsMod;

  let insPageVisible = false;
  let lastDynBgArg = null;
  const ctx = {
    window: win,
    document: doc,
    state: { disposed: false, radialMenuOpen: false },
    radialDisposed: false,
    host: hostEl,
    hostSettingsModalOpen: false,
    hostSettingsCtrl: null,
    insightsHostCtrl: { getState: () => ({ pageVisible: insPageVisible, profileVisible: false }) },
    communityLoungeCtrl: { getState: () => ({ fullPageOpen: false }) },
    panelDockMode: 'page',
    dockPosition: 'page',
    dockFallbackReason: '',
    el: (id) => (id === 'ctx-radial-orb' ? orbEl : (id === 'panel' ? panelEl : null)),
    setAttrIfChanged: (node, k, v) => { if (node && node.getAttribute?.(k) !== v) node.setAttribute?.(k, v); },
    isModeFeatureEnabled: () => true,
    ensureRadialHostAtBodyEnd: () => {},
    applyOrbPositionToDom: () => {},
    syncFloatingOrbState: () => {},
    closeRadialMenu: () => {},
    syncRadialOrbHiddenUi: () => {},
    syncDynamicBgViewVisibility: (arg) => { lastDynBgArg = arg; }
  };
  vm.createContext(ctx);
  vm.runInContext(`${syncOrbSrc}\nthis.runSync = syncRadialOrbVisibility;`, ctx);

  // 场景 A：仅打开会话内完整工作台（pageDockFullVisible = true, standalonePageActive = false）
  ctx.runSync();
  assert.equal(
    doc.documentElement.getAttribute('data-om-fullpage-active'),
    'false',
    '完整工作台打开时 html[data-om-fullpage-active] 必须保持 false，不得误杀顶部会话标题栏与四视角浮条'
  );
  assert.equal(orbEl.hidden, true, '完整工作台打开时 80% 悬浮圆球仍须隐藏');
  assert.equal(orbEl.style.display, 'none');
  assert.equal(lastDynBgArg?.fullpageBlocked, true, '完整工作台打开时动态背景仍须收到 fullpageBlocked=true 让位');
  const maskInStudio = doc.getElementById('ag-standalone-titlebar-mask');
  assert.ok(!maskInStudio || maskInStudio.hidden, '完整工作台打开时不得激活独立页顶栏遮罩带');

  // 场景 B：在完整工作台打开状态下进入真正独立页（上下文汇总）
  insPageVisible = true;
  insPage.hidden = false;
  ctx.runSync();
  assert.equal(
    doc.documentElement.getAttribute('data-om-fullpage-active'),
    'true',
    '切入真正独立页后 html[data-om-fullpage-active] 必须立即变为 true'
  );
  const maskInStandalone = doc.getElementById('ag-standalone-titlebar-mask');
  assert.ok(maskInStandalone && !maskInStandalone.hidden, '切入真正独立页后必须激活顶栏遮罩带');

  // 场景 C：退出独立页回到完整工作台，属性回落 false 且圆球仍隐藏
  insPageVisible = false;
  insPage.hidden = true;
  ctx.runSync();
  assert.equal(doc.documentElement.getAttribute('data-om-fullpage-active'), 'false');
  assert.equal(orbEl.hidden, true);
  assert.equal(doc.getElementById('ag-standalone-titlebar-mask')?.hidden, true);
});
