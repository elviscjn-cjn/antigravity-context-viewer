'use strict';
/**
 * 专项回归单测：全插件精简/完整模式切换按钮
 * 1. 100% 零蓝色染色与零 aria-pressed/data-active/data-state 常驻激活染色；
 * 2. 顶栏 #ag-overview-mode-toggle-btn 正圆悬浮中性选中圈、原生同款圆角胶囊 Tooltip、
 *    pointerdown 不阻断 :active + data-pressing 双保险 scale(0.88) 物理按压反馈；
 * 3. .panel-mode-switch-btn / .ag-cp-hdr-switch-btn / .ag-ctb-full 零蓝色中性悬浮与物理按压反馈。
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const STYLES_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'styles.css'), 'utf8');
const TEMPLATE_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'template.html'), 'utf8');
const COMPACT_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'compact-right-pane.js'), 'utf8');
const compactMod = require(path.join(ROOT, 'src', 'renderer', 'compact-right-pane.js'));

const FORBIDDEN_BLUE_PATTERNS = [
  { name: '#4f8ef7', re: /#4f8ef7/i },
  { name: '79, 142, 247', re: /79\s*,\s*142\s*,\s*247/ },
  { name: '59, 130, 246', re: /59\s*,\s*130\s*,\s*246/ },
  { name: '#3b82f6', re: /#3b82f6/i },
  { name: '#60a5fa', re: /#60a5fa/i },
  { name: '#2563eb', re: /#2563eb/i },
  { name: '37, 99, 235', re: /37\s*,\s*99\s*,\s*235/ },
  { name: '#338ced', re: /#338ced/i },
  { name: '51, 140, 237', re: /51\s*,\s*140\s*,\s*237/ },
  { name: '91, 147, 248', re: /91\s*,\s*147\s*,\s*248/ },
  { name: '--ag-accent', re: /--ag-accent\b/ }
];

/**
 * 从 CSS 文本中提取所有选择器包含指定关键字的完整规则块。
 */
function extractCssBlocksBySelector(cssText, selectorRe) {
  const blocks = [];
  const ruleRe = /([^{}@][^{}]*)\{([^{}]*)\}/g;
  let m;
  while ((m = ruleRe.exec(cssText)) !== null) {
    const selector = m[1].trim();
    const body = m[2].trim();
    if (selectorRe.test(selector)) {
      blocks.push({ selector, body, full: `${selector} {\n${body}\n}` });
    }
  }
  return blocks;
}

function extractCssDecl(body, propName) {
  const re = new RegExp(`(?:^|;|\\s)${propName}\\s*:\\s*([^;]+)`, 'i');
  const m = body.match(re);
  return m ? m[1].trim().replace(/\s+/g, ' ') : '';
}

/**
 * 断言给定 CSS 文本片段不含任何禁止的蓝色色值或 --ag-accent 引用。
 */
function assertNoBlueTokens(cssChunk, label) {
  for (const item of FORBIDDEN_BLUE_PATTERNS) {
    assert.equal(
      item.re.test(cssChunk),
      false,
      `${label} 严禁包含蓝色样式值 ${item.name}`
    );
  }
}

/**
 * 构造支持事件分发、preventDefault、blur 与 SVG 子节点的轻量 DOM，用于纯 Node 单元测试。
 */
function createLightweightDom() {
  class FakeElement {
    constructor(tagName, ownerDocument) {
      this.tagName = String(tagName || 'div').toUpperCase();
      this.ownerDocument = ownerDocument;
      this.parentElement = null;
      this.children = [];
      this.attrs = new Map();
      this.style = {};
      this.listeners = new Map();
      this._textContent = '';
      this.id = '';
      this.className = '';
      this.title = '';
      this.type = '';
      this.blurCount = 0;
      this._rect = { left: 1000, top: 8, right: 1028, bottom: 36, width: 28, height: 28 };
    }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement || cur === this.ownerDocument.body || cur === this.ownerDocument.head) {
          return true;
        }
        cur = cur.parentElement;
      }
      return false;
    }
    get childElementCount() { return this.children.length; }
    get nextSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 && idx + 1 < this.parentElement.children.length
        ? this.parentElement.children[idx + 1]
        : null;
    }
    get textContent() { return this._textContent; }
    set textContent(v) { this._textContent = String(v ?? ''); }
    setAttribute(name, value) {
      const k = String(name);
      const val = String(value);
      this.attrs.set(k, val);
      if (k === 'id') this.id = val;
      if (k === 'class') this.className = val;
      if (k === 'title') this.title = val;
      if (k === 'style') this.style.cssText = val;
      if (typeof this.ownerDocument._notifyAttrMutation === 'function') {
        this.ownerDocument._notifyAttrMutation(this, k);
      }
    }
    getAttribute(name) {
      const k = String(name);
      if (k === 'id' && this.id) return this.id;
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }
    removeAttribute(name) {
      const k = String(name);
      this.attrs.delete(k);
      if (k === 'id') this.id = '';
      if (k === 'title') this.title = '';
      if (k === 'style') this.style.cssText = '';
    }
    appendChild(child) {
      if (!child) return child;
      if (child.tagName === '#DOCUMENT-FRAGMENT') {
        for (const item of child.children.slice()) this.appendChild(item);
        child.children = [];
        return child;
      }
      if (child.parentElement) child.remove();
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    insertBefore(newNode, refNode) {
      if (!refNode) return this.appendChild(newNode);
      if (newNode.parentElement) newNode.remove();
      const idx = this.children.indexOf(refNode);
      if (idx < 0) return this.appendChild(newNode);
      newNode.parentElement = this;
      this.children.splice(idx, 0, newNode);
      return newNode;
    }
    replaceChildren(...nodes) {
      for (const ch of this.children) ch.parentElement = null;
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    remove() {
      if (!this.parentElement) return;
      const idx = this.parentElement.children.indexOf(this);
      if (idx >= 0) this.parentElement.children.splice(idx, 1);
      this.parentElement = null;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }
    dispatchEvent(type, ev = {}) {
      let defaultPrevented = false;
      let propagationStopped = false;
      const eventObj = {
        type,
        target: this,
        ...ev,
        preventDefault() { defaultPrevented = true; },
        stopPropagation() { propagationStopped = true; },
        get defaultPrevented() { return defaultPrevented; },
        get propagationStopped() { return propagationStopped; }
      };
      for (const fn of Array.from(this.listeners.get(type) || [])) {
        fn(eventObj);
      }
      return eventObj;
    }
    click() {
      return this.dispatchEvent('click');
    }
    blur() {
      this.blurCount += 1;
      if (this.ownerDocument.activeElement === this) {
        this.ownerDocument.activeElement = this.ownerDocument.body;
      }
    }
    focus() {
      this.ownerDocument.activeElement = this;
    }
    getBoundingClientRect() {
      return { ...this._rect };
    }
    matchesSelector(sel) {
      const s = sel.trim();
      if (s.startsWith('#')) return this.id === s.slice(1);
      if (s.startsWith('.')) return String(this.className || '').split(/\s+/).includes(s.slice(1));
      const attrMatch = s.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
      if (attrMatch) {
        const val = this.getAttribute(attrMatch[1]);
        return attrMatch[2] === undefined ? val !== null : val === attrMatch[2];
      }
      return this.tagName.toLowerCase() === s.toLowerCase();
    }
    querySelectorAll(selector) {
      const parts = String(selector || '').split(',').map((x) => x.trim()).filter(Boolean);
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (parts.some((p) => ch.matchesSelector(p))) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
  }

  const observers = new Set();
  class FakeMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this._target = null;
      this._filter = null;
      this.disconnected = false;
    }
    observe(target, opts = {}) {
      this._target = target;
      this._filter = Array.isArray(opts.attributeFilter) ? new Set(opts.attributeFilter) : null;
      this.disconnected = false;
      observers.add(this);
    }
    disconnect() {
      this.disconnected = true;
      observers.delete(this);
    }
  }

  const doc = {
    documentElement: null,
    head: null,
    body: null,
    activeElement: null,
    defaultView: { MutationObserver: FakeMutationObserver, innerWidth: 1280 },
    _observers: observers,
    _notifyAttrMutation(target, attrName) {
      for (const obs of Array.from(observers)) {
        if (obs._target === target && (!obs._filter || obs._filter.has(attrName))) {
          obs._cb([{ type: 'attributes', target, attributeName: attrName }], obs);
        }
      }
    },
    createElement(tag) { return new FakeElement(tag, doc); },
    createElementNS(_ns, tag) { return new FakeElement(tag, doc); },
    createDocumentFragment() { return new FakeElement('#document-fragment', doc); },
    getElementById(id) {
      const all = [...doc.head.querySelectorAll(`#${id}`), ...doc.body.querySelectorAll(`#${id}`)];
      return all[0] || null;
    },
    querySelectorAll(sel) {
      return [...doc.head.querySelectorAll(sel), ...doc.body.querySelectorAll(sel)];
    },
    querySelector(sel) {
      return doc.querySelectorAll(sel)[0] || null;
    }
  };
  doc.documentElement = new FakeElement('html', doc);
  doc.head = new FakeElement('head', doc);
  doc.body = new FakeElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  doc.activeElement = doc.body;
  return doc;
}

test('1. styles.css 中 .panel-mode-switch-btn 零蓝色且具备中性悬浮与 scale(0.94) 按压反馈，template.html 含纯线条图标', () => {
  const blocks = extractCssBlocksBySelector(STYLES_SRC, /\.panel-mode-switch-btn|#btn-panel-switch-compact/);
  assert.ok(blocks.length >= 6, `应匹配到完整深/浅主题 .panel-mode-switch-btn 规则块，实际=${blocks.length}`);

  const combined = blocks.map((b) => b.full).join('\n\n');
  assertNoBlueTokens(combined, 'styles.css (.panel-mode-switch-btn)');
  assert.equal(/transition\s*:\s*all\b/i.test(combined), false, '.panel-mode-switch-btn 严禁使用 transition: all');

  // 确认深色/浅色均覆盖常态、:focus-visible、:hover、:active 且清除 outline / box-shadow
  assert.match(combined, /\.panel-mode-switch-btn:hover\b/, '必须存在 .panel-mode-switch-btn:hover 规则');
  assert.match(combined, /\.panel-mode-switch-btn:active\b/, '必须存在 .panel-mode-switch-btn:active 规则');
  assert.match(combined, /\.panel-mode-switch-btn:focus-visible\b/, '必须存在 .panel-mode-switch-btn:focus-visible 规则');
  assert.match(combined, /outline:\s*none\s*!important;/, '必须强制清除焦点 outline');
  assert.match(combined, /box-shadow:\s*none\s*!important;/, '必须强制清除阴影/蓝色外框');

  const darkBase = blocks.find((b) => b.selector === '.panel-mode-switch-btn');
  const darkFocus = blocks.find((b) => !b.selector.includes('light') && b.selector.includes('.panel-mode-switch-btn:focus-visible') && !b.selector.includes(':active'));
  const darkHover = blocks.find((b) => b.selector === '.panel-mode-switch-btn:hover');
  const darkActive = blocks.find((b) => !b.selector.includes('light') && b.selector.includes('.panel-mode-switch-btn:active'));
  assert.ok(darkBase && darkFocus && darkHover && darkActive, '必须存在深色静态/focus/hover/active 全套规则块');

  assert.match(extractCssDecl(darkBase.body, 'transition'), /transform\s+85ms.*background-color\s+120ms/, '深色常态应声明合成器 transform + background-color 轻量过渡');
  assert.equal(extractCssDecl(darkFocus.body, 'background-color'), extractCssDecl(darkBase.body, 'background-color'), '深色 :focus-visible 不得产生染色');
  assert.match(extractCssDecl(darkHover.body, 'background-color'), /rgba\(255,\s*255,\s*255,\s*0\.10?\)/, '深色 :hover 必须具备中性微亮底色');
  assert.match(extractCssDecl(darkActive.body, 'background-color'), /rgba\(255,\s*255,\s*255,\s*0\.15\)/, '深色 :active 必须具备中性按压底色');
  assert.match(extractCssDecl(darkActive.body, 'transform'), /scale\(0\.94\)\s*!important/, '深色 :active 必须具备 scale(0.94) 按压缩放');

  const lightBase = blocks.find((b) => b.selector.includes('light') && b.selector.includes('.panel-mode-switch-btn:focus-visible') && !b.selector.includes(':active'));
  const lightHover = blocks.find((b) => b.selector.includes('light') && b.selector.includes('.panel-mode-switch-btn:hover') && !b.selector.includes(':active'));
  const lightActive = blocks.find((b) => b.selector.includes('light') && b.selector.includes('.panel-mode-switch-btn:active'));
  assert.ok(lightBase && lightHover && lightActive, '必须存在浅色静态/hover/active 全套规则块');
  assert.match(extractCssDecl(lightHover.body, 'background-color'), /rgba\(24,\s*24,\s*27,\s*0\.08\)/, '浅色 :hover 必须具备中性微亮底色');
  assert.match(extractCssDecl(lightActive.body, 'background-color'), /rgba\(24,\s*24,\s*27,\s*0\.12\)/, '浅色 :active 必须具备中性按压底色');
  assert.match(extractCssDecl(lightActive.body, 'transform'), /scale\(0\.94\)\s*!important/, '浅色 :active 必须具备 scale(0.94) 按压缩放');

  // 验证 template.html 中 #btn-panel-switch-compact 包含纯线条精简侧栏 SVG 图标且保留三档文案占位
  const btnMatch = TEMPLATE_SRC.match(/<button\s+id="btn-panel-switch-compact"[\s\S]*?<\/button>/);
  assert.ok(btnMatch, 'template.html 必须包含 #btn-panel-switch-compact 按钮');
  const btnHtml = btnMatch[0];
  assert.match(btnHtml, /class="panel-mode-switch-icon"/, '#btn-panel-switch-compact 必须包含 .panel-mode-switch-icon 图标节点');
  assert.match(btnHtml, /<svg\b[^>]*stroke="currentColor"/, '图标必须为继承 currentColor 的纯线条 SVG');
  assert.match(btnHtml, /class="panel-mode-lbl-full"/, '必须保留 .panel-mode-lbl-full 节点');
  assert.match(btnHtml, /class="panel-mode-lbl-compact"/, '必须保留 .panel-mode-lbl-compact 节点');
  assert.match(btnHtml, /class="panel-mode-lbl-tight"/, '必须保留 .panel-mode-lbl-tight 节点');
  assertNoBlueTokens(btnHtml, 'template.html (#btn-panel-switch-compact)');
});

test('2. compact-right-pane.js 中顶栏正圆悬浮圈、scale(0.88) 按压、胶囊 Tooltip 与 .ag-ctb-full/.ag-cp-hdr-switch-btn 零蓝色反馈', () => {
  const omtStart = COMPACT_SRC.indexOf('const OVERVIEW_MODE_TOGGLE_CSS =');
  const omtEnd = COMPACT_SRC.indexOf('const MODE_TOGGLE_GUIDE_CSS =', omtStart);
  assert.ok(omtStart > 0 && omtEnd > omtStart, '必须能提取 OVERVIEW_MODE_TOGGLE_CSS');
  const omtCss = COMPACT_SRC.slice(omtStart, omtEnd);

  assertNoBlueTokens(omtCss, 'compact-right-pane.js (OVERVIEW_MODE_TOGGLE_CSS)');
  assert.equal(/transition\s*:\s*all\b/i.test(omtCss), false, 'OVERVIEW_MODE_TOGGLE_CSS 严禁使用 transition: all');
  assert.match(omtCss, /html\s+body\s+#\$\{OVERVIEW_MODE_TOGGLE_ID\}/, 'OVERVIEW_MODE_TOGGLE_CSS 必须使用高特异性选择器');
  assert.match(omtCss, /\[aria-pressed\]/, '必须覆写 [aria-pressed] 防止宿主蓝底污染');
  assert.match(omtCss, /\[data-active\]/, '必须覆写 [data-active] 防止宿主蓝底污染');
  assert.match(omtCss, /\[data-state\]/, '必须覆写 [data-state] 防止宿主蓝底污染');
  assert.match(omtCss, /\[data-mode-icon\]/, '必须覆写 [data-mode-icon] 保持双态无常驻亮底');
  assert.match(omtCss, /\[data-theme="light"\]/, '必须覆写浅色主题 [data-theme="light"] 全状态');
  assert.equal(/data-guide-highlight/.test(omtCss), false, '不得包含 data-guide-highlight 彩色高亮');
  assert.equal(/data-active="true"/.test(omtCss), false, '不得包含 data-active="true" 彩色激活覆写');

  const normalizedOmtCss = omtCss
    .replace(/\$\{OVERVIEW_MODE_TOGGLE_ID\}/g, 'ag-overview-mode-toggle-btn')
    .replace(/\$\{OVERVIEW_MODE_TOGGLE_TOOLTIP_ID\}/g, 'ag-overview-mode-toggle-tooltip');
  const omtBlocks = extractCssBlocksBySelector(normalizedOmtCss, /#ag-overview-mode-toggle-btn\b/);

  const darkIdle = omtBlocks.find((b) => !b.selector.includes('[data-theme="light"]') && !b.selector.includes(':hover') && !b.selector.includes(':active') && !b.selector.includes('::before') && !b.selector.includes(' svg') && !b.selector.includes('#ag-overview-mode-toggle-tooltip'));
  const darkHover = omtBlocks.find((b) => !b.selector.includes('[data-theme="light"]') && b.selector.includes(':hover:not(:active):not([data-pressing="true"])'));
  const darkActive = omtBlocks.find((b) => !b.selector.includes('[data-theme="light"]') && !b.selector.includes(':not(:active)') && b.selector.includes('[data-pressing="true"]') && b.selector.includes(':active'));

  const lightIdle = omtBlocks.find((b) => b.selector.includes('[data-theme="light"]') && !b.selector.includes(':hover') && !b.selector.includes(':active'));
  const lightHover = omtBlocks.find((b) => b.selector.includes('[data-theme="light"]') && b.selector.includes(':hover:not(:active):not([data-pressing="true"])'));
  const lightActive = omtBlocks.find((b) => b.selector.includes('[data-theme="light"]') && !b.selector.includes(':not(:active)') && b.selector.includes('[data-pressing="true"]') && b.selector.includes(':active'));

  assert.ok(darkIdle && darkHover && darkActive, '深色模式必须包含常态/悬浮/按压三套独立规则块');
  assert.ok(lightIdle && lightHover && lightActive, '浅色模式必须包含常态/悬浮/按压三套独立规则块');

  // 常态：正圆 9999px + 严格 transparent + 轻量合成器过渡
  assert.equal(extractCssDecl(darkIdle.body, 'border-radius'), '9999px !important', '顶栏主按钮必须为 9999px 正圆');
  assert.equal(extractCssDecl(darkIdle.body, 'background'), 'transparent !important', '深色常态背景必须严格 transparent');
  assert.equal(extractCssDecl(darkIdle.body, 'background-color'), 'transparent !important');
  assert.equal(extractCssDecl(darkIdle.body, 'border'), 'none !important');
  assert.equal(extractCssDecl(darkIdle.body, 'outline'), 'none !important');
  assert.equal(extractCssDecl(darkIdle.body, 'box-shadow'), 'none !important');
  assert.match(extractCssDecl(darkIdle.body, 'transition'), /transform\s+85ms.*background-color\s+120ms.*color\s+120ms/, '常态须使用 transform + background-color + color 过渡');

  assert.equal(extractCssDecl(lightIdle.body, 'border-radius'), '9999px !important', '浅色顶栏主按钮必须为 9999px 正圆');
  assert.equal(extractCssDecl(lightIdle.body, 'background'), 'transparent !important', '浅色常态背景必须严格 transparent');
  assert.match(extractCssDecl(lightIdle.body, 'color'), /rgba\(63,\s*63,\s*70,\s*0\.86\)/);

  // 悬浮态：正圆中性选中底圈（零蓝色！）
  assert.match(extractCssDecl(darkHover.body, 'background-color'), /rgba\(255,\s*255,\s*255,\s*0\.10?\)\s*!important/, '深色 :hover 必须渲染正圆中性底圈');
  assert.equal(extractCssDecl(darkHover.body, 'color'), '#f4f4f5 !important');
  assert.match(extractCssDecl(lightHover.body, 'background-color'), /rgba\(24,\s*24,\s*27,\s*0\.08\)\s*!important/, '浅色 :hover 必须渲染正圆中性底圈');
  assert.equal(extractCssDecl(lightHover.body, 'color'), '#18181b !important');

  // 按压态：:active 与 [data-pressing="true"] 双保险 + scale(0.88) + 加深中性底圈
  assert.equal(extractCssDecl(darkActive.body, 'transform'), 'scale(0.88) !important', '深色按压态必须具备 scale(0.88) 物理下沉');
  assert.match(extractCssDecl(darkActive.body, 'background-color'), /rgba\(255,\s*255,\s*255,\s*0\.16\)\s*!important/, '深色按压态必须加深中性圆底');
  assert.equal(extractCssDecl(darkActive.body, 'color'), '#ffffff !important');

  assert.equal(extractCssDecl(lightActive.body, 'transform'), 'scale(0.88) !important', '浅色按压态必须具备 scale(0.88) 物理下沉');
  assert.match(extractCssDecl(lightActive.body, 'background-color'), /rgba\(24,\s*24,\s*27,\s*0\.13\)\s*!important/, '浅色按压态必须加深中性圆底');
  assert.equal(extractCssDecl(lightActive.body, 'color'), '#09090b !important');

  // 胶囊 Tooltip 样式校验
  const tipBlocks = extractCssBlocksBySelector(normalizedOmtCss, /#ag-overview-mode-toggle-tooltip\b/);
  const tipBase = tipBlocks.find((b) => b.selector === 'html body #ag-overview-mode-toggle-tooltip');
  const tipVisible = tipBlocks.find((b) => b.selector.includes('[data-visible="true"]'));
  const tipLight = tipBlocks.find((b) => b.selector.includes('[data-theme="light"]'));
  assert.ok(tipBase && tipVisible && tipLight, '必须定义原生同款胶囊 Tooltip 深/浅及显隐规则');
  assert.equal(extractCssDecl(tipBase.body, 'pointer-events'), 'none');
  assert.equal(extractCssDecl(tipBase.body, 'border-radius'), '9999px');
  assert.equal(extractCssDecl(tipBase.body, 'background'), '#1c1c1f');
  assert.equal(extractCssDecl(tipLight.body, 'background'), '#ffffff');

  // 检查 .ag-ctb-full 与 .ag-cp-hdr-switch-btn 均零蓝色、具备中性 :hover 与 :active scale(0.93)
  const topbarStart = COMPACT_SRC.indexOf('const COMPACT_TOPBAR_CSS =');
  const topbarCss = COMPACT_SRC.slice(topbarStart, omtStart)
    .replace(/\$\{COMPACT_TOPBAR_HOST_ID\}/g, 'ag-compact-topbar-host');
  const ctbFullBlocks = extractCssBlocksBySelector(topbarCss, /\.ag-ctb-full\b/)
    .filter((b) => !b.selector.includes(':not(.ag-ctb-full)'));
  assert.ok(ctbFullBlocks.length >= 6, '应匹配到 .ag-ctb-full 深浅常态/hover/active 完整样式块');
  const ctbCombined = ctbFullBlocks.map((b) => b.full).join('\n');
  assertNoBlueTokens(ctbCombined, 'compact-right-pane.js (.ag-ctb-full)');
  const ctbHoverBlocks = ctbFullBlocks.filter((b) => b.selector.includes(':hover:not(:active)'));
  const ctbActiveBlocks = ctbFullBlocks.filter((b) => !b.selector.includes(':not(:active)') && b.selector.includes(':active') && b.selector.includes('[data-pressing="true"]'));
  assert.equal(ctbHoverBlocks.length, 2, '.ag-ctb-full 深/浅主题均须声明中性 :hover');
  assert.equal(ctbActiveBlocks.length, 2, '.ag-ctb-full 深/浅主题均须声明 :active + [data-pressing="true"]');
  for (const b of ctbActiveBlocks) {
    assert.equal(extractCssDecl(b.body, 'transform'), 'scale(0.93) !important', '.ag-ctb-full 按压态须具备 scale(0.93)');
  }

  const cpHdrCss = COMPACT_SRC.slice(0, topbarStart)
    .replace(/\$\{COMPACT_ROOT_ID\}/g, 'ag-compact-right-pane-root');
  const cpHdrSwitchBlocks = extractCssBlocksBySelector(cpHdrCss, /\.ag-cp-hdr-switch-btn\b/);
  assert.ok(cpHdrSwitchBlocks.length >= 6, '应匹配到 .ag-cp-hdr-switch-btn 深浅常态/hover/active 完整样式块');
  assertNoBlueTokens(cpHdrSwitchBlocks.map((b) => b.full).join('\n'), 'compact-right-pane.js (.ag-cp-hdr-switch-btn)');
  const cpHdrHoverBlocks = cpHdrSwitchBlocks.filter((b) => b.selector.endsWith(':hover'));
  const cpHdrActiveBlocks = cpHdrSwitchBlocks.filter((b) => b.selector.includes(':active'));
  assert.equal(cpHdrHoverBlocks.length, 2, '.ag-cp-hdr-switch-btn 深/浅主题均须声明中性 :hover');
  assert.equal(cpHdrActiveBlocks.length, 2, '.ag-cp-hdr-switch-btn 深/浅主题均须声明 :active');
  for (const b of cpHdrActiveBlocks) {
    assert.equal(extractCssDecl(b.body, 'transform'), 'scale(0.93) !important', '.ag-cp-hdr-switch-btn 按压态须具备 scale(0.93)');
  }
});

test('3. #ag-overview-mode-toggle-btn 双形态 SVG、data-pressing 物理按压生命周期、胶囊 Tooltip 与属性守卫', () => {
  const doc = createLightweightDom();
  const headerBar = doc.createElement('div');
  const nativeOvBtn = doc.createElement('button');
  nativeOvBtn.setAttribute('aria-label', '切换概览面板');
  headerBar.appendChild(nativeOvBtn);
  doc.body.appendChild(headerBar);

  let mode = 'full';
  const ctrl = compactMod.createOverviewModeToggleController({
    document: doc,
    onToggleDisplayMode: () => {
      mode = mode === 'compact' ? 'full' : 'compact';
    }
  });

  const syncRes1 = ctrl.sync({ displayMode: mode, lang: 'zh-CN', theme: 'dark' });
  assert.equal(syncRes1.mounted, true);

  const btn = doc.getElementById('ag-overview-mode-toggle-btn');
  assert.ok(btn, '#ag-overview-mode-toggle-btn 必须已挂载');
  assert.equal(btn.getAttribute('data-mode-icon'), 'full');
  assert.equal(btn.getAttribute('aria-pressed'), null);
  assert.equal(btn.getAttribute('data-active'), null);
  assert.equal(btn.getAttribute('data-state'), null);
  assert.equal(btn.getAttribute('style'), null);
  // 必须彻底移除原生 title 属性并保留 aria-label
  assert.equal(btn.getAttribute('title'), null, '按钮严禁存在原生 title 属性以免弹出系统白框 Tooltip');
  assert.equal(btn.title, '', 'btn.title 必须为空字符串');
  assert.ok(btn.getAttribute('aria-label'), '必须保留 aria-label 无障碍属性');

  // 完整态应为 2x2 四宫格圆角框且右上格带实心圆点
  const fullSvg = btn.querySelector('svg');
  assert.ok(fullSvg, 'full 态必须渲染 SVG 图标');
  assert.equal(fullSvg.querySelectorAll('rect').length, 4);
  assert.equal(fullSvg.querySelectorAll('path').length, 0);
  const fullCircles = fullSvg.querySelectorAll('circle');
  assert.equal(fullCircles.length, 1);
  assert.equal(fullCircles[0].getAttribute('r'), '1.15');
  assert.equal(fullCircles[0].getAttribute('fill'), 'currentColor');

  // 模拟外部注入蓝色内联样式、激活属性与原生 title：MutationObserver 守卫应立即清除
  btn.setAttribute('aria-pressed', 'true');
  btn.setAttribute('data-active', 'true');
  btn.setAttribute('data-state', 'on');
  btn.setAttribute('title', '外部注入原生白框');
  btn.setAttribute('style', 'background:#2563eb;color:#3b82f6;border:1px solid #60a5fa;');
  assert.equal(btn.getAttribute('aria-pressed'), null);
  assert.equal(btn.getAttribute('data-active'), null);
  assert.equal(btn.getAttribute('data-state'), null);
  assert.equal(btn.getAttribute('title'), null);
  assert.equal(btn.getAttribute('style'), null);

  // 模拟页面上已有旧版 <style> 被篡改：sync 命中 skipped 快路径也必须覆写为最新 CSS
  const styleEl = doc.getElementById('ag-overview-mode-toggle-style');
  assert.ok(styleEl);
  const latestCss = styleEl.textContent;
  styleEl.textContent = '#ag-overview-mode-toggle-btn:hover { background: #3b82f6 !important; color: #ffffff !important; }';
  const syncSkipped = ctrl.sync({ displayMode: mode, lang: 'zh-CN', theme: 'dark' });
  assert.equal(syncSkipped.mounted, true);
  assert.equal(styleEl.textContent, latestCss);

  // 1) 原生同款胶囊 Tooltip：pointerenter / mouseenter 弹出并显示中文提示，且位于按钮下方 6px 并做右边界夹紧
  btn.dispatchEvent('pointerenter');
  const tipEl = doc.getElementById('ag-overview-mode-toggle-tooltip');
  assert.ok(tipEl, 'pointerenter 必须挂载胶囊 Tooltip #ag-overview-mode-toggle-tooltip');
  assert.equal(tipEl.parentElement, doc.body, 'Tooltip 必须挂在 doc.body 顶层');
  assert.equal(tipEl.getAttribute('data-visible'), 'true');
  assert.equal(tipEl.getAttribute('data-theme'), 'dark');
  assert.ok(tipEl.textContent.includes('精简'), `完整态悬浮提示应引导开启精简模式，实测=${tipEl.textContent}`);
  assert.equal(tipEl.style.top, '42px', 'Tooltip 应定位在按钮 bottom(36px) 正下方 6px');

  // pointerleave 立即收起 Tooltip
  btn.dispatchEvent('pointerleave');
  assert.equal(tipEl.getAttribute('data-visible'), 'false', 'pointerleave 必须立即收起胶囊 Tooltip');

  // mouseenter 同样支持唤起，点击时立即收起
  btn.dispatchEvent('mouseenter');
  assert.equal(tipEl.getAttribute('data-visible'), 'true');

  // 2) 点按物理按压事件修复：pointerdown 不阻断 :active 且写 data-pressing="true"，mousedown preventDefault 防焦
  const pdEv = btn.dispatchEvent('pointerdown');
  assert.equal(pdEv.defaultPrevented, false, 'pointerdown 严禁调用 preventDefault()，以确保 Chromium 激活 CSS :active');
  assert.equal(btn.getAttribute('data-pressing'), 'true', 'pointerdown 必须设置 data-pressing="true" 双保险按压态');
  assert.equal(tipEl.getAttribute('data-visible'), 'false', '按下按钮时应立即收起悬浮提示框');

  const mdEv = btn.dispatchEvent('mousedown');
  assert.equal(mdEv.defaultPrevented, true, 'mousedown 必须调用 preventDefault() 阻止键盘焦点锁定');

  // pointerup / pointerleave / pointercancel / blur 均自动清除 data-pressing
  btn.dispatchEvent('pointerup');
  assert.equal(btn.getAttribute('data-pressing'), null, 'pointerup 必须清除 data-pressing');

  btn.dispatchEvent('pointerdown');
  assert.equal(btn.getAttribute('data-pressing'), 'true');
  btn.dispatchEvent('pointercancel');
  assert.equal(btn.getAttribute('data-pressing'), null, 'pointercancel 必须清除 data-pressing');

  btn.dispatchEvent('pointerdown');
  assert.equal(btn.getAttribute('data-pressing'), 'true');
  btn.dispatchEvent('pointerleave');
  assert.equal(btn.getAttribute('data-pressing'), null, 'pointerleave 必须清除 data-pressing');

  // 执行点击切换：释放焦点 + 清除 data-pressing + 收起 Tooltip
  btn.dispatchEvent('pointerenter');
  btn.dispatchEvent('pointerdown');
  btn.focus();
  const blurBefore = btn.blurCount;
  const clickEv = btn.click();
  assert.equal(clickEv.propagationStopped, true, 'click 必须阻止向上冒泡');
  assert.equal(btn.getAttribute('data-pressing'), null, 'click 必须清除 data-pressing');
  assert.equal(tipEl.getAttribute('data-visible'), 'false', 'click 必须立即收起胶囊 Tooltip');
  assert.equal(btn.blurCount, blurBefore + 1, 'click 必须立即执行 btnEl.blur()');
  assert.notEqual(doc.activeElement, btn, '点击后焦点不得停留在切换按钮上');
  assert.equal(mode, 'compact');

  // 同步到精简态 + 浅色 + 英文：切换图标且胶囊 Tooltip 文案与主题同步更新
  ctrl.sync({ displayMode: mode, lang: 'en', theme: 'light' });
  assert.equal(btn.getAttribute('data-mode-icon'), 'compact');
  assert.equal(btn.getAttribute('title'), null);
  assert.equal(btn.getAttribute('aria-pressed'), null);
  assert.equal(btn.getAttribute('data-active'), null);
  assert.equal(btn.getAttribute('data-state'), null);
  assert.equal(btn.getAttribute('style'), null);
  const compactSvg = btn.querySelector('svg');
  assert.ok(compactSvg);
  assert.equal(compactSvg.querySelectorAll('rect').length, 1);
  assert.ok(compactSvg.querySelectorAll('path').length >= 2);

  btn.dispatchEvent('mouseenter');
  assert.equal(tipEl.getAttribute('data-visible'), 'true');
  assert.equal(tipEl.getAttribute('data-theme'), 'light');
  assert.match(tipEl.textContent, /full mode/i, `英文精简态 Tooltip 应展示切回完整模式英文文案，实测=${tipEl.textContent}`);

  // 再次点击切回完整态
  btn.click();
  assert.equal(mode, 'full');
  ctrl.sync({ displayMode: mode, lang: 'zh-CN', theme: 'dark' });
  assert.equal(btn.getAttribute('data-mode-icon'), 'full');
  assert.equal(btn.querySelector('svg').querySelectorAll('rect').length, 4);
  assert.equal(btn.querySelector('svg').querySelectorAll('circle').length, 1);

  // 销毁后全部监听、Tooltip 节点与 MutationObserver 严格归零
  ctrl.dispose();
  assert.equal(ctrl.getListenerStats().listenerCount, 0);
  assert.equal(ctrl.getListenerStats().mounted, false);
  assert.equal(doc.getElementById('ag-overview-mode-toggle-tooltip'), null, 'dispose/unmount 后必须彻底移除胶囊 Tooltip');
  assert.equal(doc._observers.size, 0, 'dispose 后必须断开 MutationObserver 守卫');
});

test('4. 精简顶栏兜底「完整」按钮 .ag-ctb-full 支持物理按压态（不阻断 pointerdown）、mousedown 防焦与点击 blur', () => {
  const doc = createLightweightDom();
  const hostContainer = doc.createElement('div');
  doc.body.appendChild(hostContainer);

  let switchedCount = 0;
  const topbarCtrl = compactMod.createCompactTopbarController({
    document: doc,
    isRightPaneMounted: () => false,
    onSwitchToFull: () => { switchedCount += 1; }
  });

  const res = topbarCtrl.render(
    { parent: hostContainer, beforeNode: null },
    { usedPct: 42, usedTokens: 120000, limitTokens: 256000, lang: 'zh-CN', theme: 'dark' },
    { windows: [], lang: 'zh-CN' }
  );
  assert.equal(res.mounted, true);

  const fullBtn = doc.querySelector('[data-testid="ag-compact-topbar-switch-full"]');
  assert.ok(fullBtn, '概览未挂载时应渲染兜底切换完整按钮');
  const pdEv = fullBtn.dispatchEvent('pointerdown');
  assert.equal(pdEv.defaultPrevented, false, '.ag-ctb-full pointerdown 不得调用 preventDefault 以保留 :active');
  assert.equal(fullBtn.getAttribute('data-pressing'), 'true', '.ag-ctb-full pointerdown 必须写入 data-pressing="true"');
  assert.equal(fullBtn.dispatchEvent('mousedown').defaultPrevented, true, '.ag-ctb-full mousedown 必须 preventDefault 防焦');
  fullBtn.dispatchEvent('pointerup');
  assert.equal(fullBtn.getAttribute('data-pressing'), null, '.ag-ctb-full pointerup 必须清除 data-pressing');

  fullBtn.dispatchEvent('pointerdown');
  fullBtn.focus();
  fullBtn.click();
  assert.equal(switchedCount, 1);
  assert.equal(fullBtn.getAttribute('data-pressing'), null, '.ag-ctb-full click 后必须清除 data-pressing');
  assert.notEqual(doc.activeElement, fullBtn, '.ag-ctb-full 点击后必须 blur 释放焦点');

  topbarCtrl.dispose();
  assert.equal(topbarCtrl.getListenerStats().listenerCount, 0);
});
