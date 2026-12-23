'use strict';
/**
 * 专项回归单测：全插件精简/完整模式切换按钮彻底清零蓝色悬停/点按/焦点/激活染色
 *
 * 覆盖范围：
 * 1. src/renderer/styles.css 中 .panel-mode-switch-btn / #btn-panel-switch-compact 全规则块零蓝色；
 * 2. src/renderer/template.html 中 #btn-panel-switch-compact 具备纯线条精简侧栏 SVG 图标；
 * 3. src/renderer/compact-right-pane.js 中 OVERVIEW_MODE_TOGGLE_CSS、.ag-ctb-full、.ag-cp-hdr-switch-btn 全零蓝色；
 * 4. #ag-overview-mode-toggle-btn 与兜底 .ag-ctb-full 指针按下 preventDefault 防焦、点击 blur、
 *    data-mode-icon 在 compact / full 双形态 SVG 间准确切换，且 aria-pressed / data-active / data-state 恒不存在。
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
    defaultView: { MutationObserver: FakeMutationObserver },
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

test('1. styles.css 中 .panel-mode-switch-btn 与 #btn-panel-switch-compact 全场景零颜色变化且零蓝色，template.html 含纯线条图标', () => {
  const blocks = extractCssBlocksBySelector(STYLES_SRC, /\.panel-mode-switch-btn|#btn-panel-switch-compact/);
  assert.ok(blocks.length >= 6, `应匹配到完整深/浅主题 .panel-mode-switch-btn 规则块，实际=${blocks.length}`);

  const combined = blocks.map((b) => b.full).join('\n\n');
  assertNoBlueTokens(combined, 'styles.css (.panel-mode-switch-btn)');

  // 确认深色/浅色均覆盖 :hover、:active、:focus、:focus-visible 且强制清除 outline / box-shadow / 颜色过渡
  assert.match(combined, /\.panel-mode-switch-btn:hover\b/, '必须存在 .panel-mode-switch-btn:hover 零色变规则');
  assert.match(combined, /\.panel-mode-switch-btn:active\b/, '必须存在 .panel-mode-switch-btn:active 零色变规则');
  assert.match(combined, /\.panel-mode-switch-btn:focus-visible\b/, '必须存在 .panel-mode-switch-btn:focus-visible 零色变规则');
  assert.match(combined, /outline:\s*none\s*!important;/, '必须强制清除焦点 outline');
  assert.match(combined, /box-shadow:\s*none\s*!important;/, '必须强制清除阴影/蓝色外框');
  assert.equal(/transition\s*:[^;]*(?:background-color|border-color|color)/i.test(combined), false, '.panel-mode-switch-btn 严禁包含颜色过渡动画');

  // 校验深色与浅色下默认、:hover、:active、:focus-visible 的 background / border-color / color 严格保持一致（零颜色变化）
  const darkBase = blocks.find((b) => b.selector === '.panel-mode-switch-btn');
  const darkFocus = blocks.find((b) => !b.selector.includes('light') && b.selector.includes('.panel-mode-switch-btn:focus-visible') && !b.selector.includes(':active'));
  const darkHover = blocks.find((b) => b.selector === '.panel-mode-switch-btn:hover');
  const darkActive = blocks.find((b) => !b.selector.includes('light') && b.selector.includes('.panel-mode-switch-btn:active'));
  assert.ok(darkBase && darkFocus && darkHover && darkActive, '必须存在深色静态/focus/hover/active 全套规则块');
  for (const prop of ['background', 'background-color', 'border-color', 'color']) {
    const baseVal = extractCssDecl(darkBase.body, prop);
    assert.ok(baseVal.length > 0, `深色静态规则须声明 ${prop}`);
    assert.equal(extractCssDecl(darkFocus.body, prop), baseVal, `深色 :focus-visible 的 ${prop} 须与静态完全一致`);
    assert.equal(extractCssDecl(darkHover.body, prop), baseVal, `深色 :hover 的 ${prop} 须与静态完全一致`);
    assert.equal(extractCssDecl(darkActive.body, prop), baseVal, `深色 :active 的 ${prop} 须与静态完全一致`);
  }

  const lightBase = blocks.find((b) => b.selector.includes('light') && b.selector.includes('.panel-mode-switch-btn:focus-visible') && !b.selector.includes(':active'));
  const lightHover = blocks.find((b) => b.selector.includes('light') && b.selector.includes('.panel-mode-switch-btn:hover') && !b.selector.includes(':active'));
  const lightActive = blocks.find((b) => b.selector.includes('light') && b.selector.includes('.panel-mode-switch-btn:active'));
  assert.ok(lightBase && lightHover && lightActive, '必须存在浅色静态/hover/active 全套规则块');
  for (const prop of ['background', 'background-color', 'border-color', 'color']) {
    const baseVal = extractCssDecl(lightBase.body, prop);
    assert.ok(baseVal.length > 0, `浅色静态规则须声明 ${prop}`);
    assert.equal(extractCssDecl(lightHover.body, prop), baseVal, `浅色 :hover 的 ${prop} 须与静态完全一致`);
    assert.equal(extractCssDecl(lightActive.body, prop), baseVal, `浅色 :active 的 ${prop} 须与静态完全一致`);
  }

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

test('2. compact-right-pane.js 中 OVERVIEW_MODE_TOGGLE_CSS 与全部模式切换按钮全场景零颜色变化且高特异性焊死', () => {
  const omtStart = COMPACT_SRC.indexOf('const OVERVIEW_MODE_TOGGLE_CSS =');
  const omtEnd = COMPACT_SRC.indexOf('const MODE_TOGGLE_GUIDE_CSS =', omtStart);
  assert.ok(omtStart > 0 && omtEnd > omtStart, '必须能提取 OVERVIEW_MODE_TOGGLE_CSS');
  const omtCss = COMPACT_SRC.slice(omtStart, omtEnd);

  assertNoBlueTokens(omtCss, 'compact-right-pane.js (OVERVIEW_MODE_TOGGLE_CSS)');
  assert.match(omtCss, /html\s+body\s+#\$\{OVERVIEW_MODE_TOGGLE_ID\}/, 'OVERVIEW_MODE_TOGGLE_CSS 必须使用 html body #ag-overview-mode-toggle-btn 高特异性选择器');
  assert.match(omtCss, /:hover\b/, 'OVERVIEW_MODE_TOGGLE_CSS 必须显式覆写 :hover 保持透明无色变');
  assert.match(omtCss, /:active\b/, 'OVERVIEW_MODE_TOGGLE_CSS 必须显式覆写 :active 保持透明无色变');
  assert.match(omtCss, /:focus-visible\b/, 'OVERVIEW_MODE_TOGGLE_CSS 必须显式覆写 :focus-visible 保持透明无色变');
  assert.match(omtCss, /\[aria-pressed\]/, '必须覆写 [aria-pressed] 防止宿主蓝底污染');
  assert.match(omtCss, /\[data-active\]/, '必须覆写 [data-active] 防止宿主蓝底污染');
  assert.match(omtCss, /\[data-state\]/, '必须覆写 [data-state] 防止宿主蓝底污染');
  assert.match(omtCss, /\[data-mode-icon\]/, '必须覆写 [data-mode-icon] 保持双态无色');
  assert.match(omtCss, /\[data-theme="light"\]/, '必须覆写浅色主题 [data-theme="light"] 全状态');
  assert.equal(/data-guide-highlight/.test(omtCss), false, '不得包含 data-guide-highlight 彩色高亮');
  assert.equal(/data-active="true"/.test(omtCss), false, '不得包含 data-active="true" 彩色激活覆写');
  assert.equal(/transition\s*:[^;]*(?:background-color|border-color|color|opacity)/i.test(omtCss), false, 'OVERVIEW_MODE_TOGGLE_CSS 严禁包含颜色/背景/透明度过渡');
  assert.equal(/background(?:-color)?\s*:\s*rgba\(/i.test(omtCss), false, 'OVERVIEW_MODE_TOGGLE_CSS 任何状态下严禁出现半透明底色变化，必须恒为 transparent');

  const normalizedOmtCss = omtCss.replace(/\$\{OVERVIEW_MODE_TOGGLE_ID\}/g, 'ag-overview-mode-toggle-btn');
  const omtBlocks = extractCssBlocksBySelector(normalizedOmtCss, /#ag-overview-mode-toggle-btn/);
  const darkBtnBlock = omtBlocks.find((b) => !b.selector.includes('[data-theme="light"]') && !b.selector.includes('::before') && !b.selector.includes(' svg'));
  const lightBtnBlock = omtBlocks.find((b) => b.selector.includes('[data-theme="light"]'));
  assert.ok(darkBtnBlock && lightBtnBlock, 'OVERVIEW_MODE_TOGGLE_CSS 必须包含深/浅两套统一全状态零色变规则块');
  for (const [label, block, expectedColor] of [
    ['深色', darkBtnBlock, 'var(--ag-host-fg-secondary, rgba(188, 189, 198, 0.88)) !important'],
    ['浅色', lightBtnBlock, 'var(--ag-host-fg-secondary, rgba(63, 63, 70, 0.88)) !important']
  ]) {
    assert.ok(block.selector.includes(':hover') && block.selector.includes(':active') && block.selector.includes(':focus-visible'), `${label}规则块必须统一覆盖默认/:hover/:active/:focus-visible`);
    assert.equal(extractCssDecl(block.body, 'background'), 'transparent !important', `${label}背景必须恒为 transparent`);
    assert.equal(extractCssDecl(block.body, 'background-color'), 'transparent !important', `${label}background-color 必须恒为 transparent`);
    assert.equal(extractCssDecl(block.body, 'border'), 'none !important', `${label}边框必须恒为 none`);
    assert.equal(extractCssDecl(block.body, 'box-shadow'), 'none !important', `${label}阴影必须恒为 none`);
    assert.equal(extractCssDecl(block.body, 'outline'), 'none !important', `${label}轮廓必须恒为 none`);
    assert.equal(extractCssDecl(block.body, 'color'), expectedColor, `${label}图标色必须恒定无变化`);
    assert.equal(extractCssDecl(block.body, 'transition'), 'none !important', `${label}必须禁用一切颜色过渡`);
  }

  // 检查精简顶栏兜底完整模式按钮 (.ag-ctb-full) 与精简侧栏头部切换按钮 (.ag-cp-hdr-switch-btn) 均全态零变色
  const topbarStart = COMPACT_SRC.indexOf('const COMPACT_TOPBAR_CSS =');
  const topbarCss = COMPACT_SRC.slice(topbarStart, omtStart)
    .replace(/\$\{COMPACT_TOPBAR_HOST_ID\}/g, 'ag-compact-topbar-host');
  const ctbFullBlocks = extractCssBlocksBySelector(topbarCss, /\.ag-ctb-full\b/)
    .filter((b) => !b.selector.includes(':not(.ag-ctb-full)'));
  assert.ok(ctbFullBlocks.length >= 2, '应匹配到 .ag-ctb-full 深浅主题样式块');
  const ctbCombined = ctbFullBlocks.map((b) => b.full).join('\n');
  assertNoBlueTokens(ctbCombined, 'compact-right-pane.js (.ag-ctb-full)');
  for (const b of ctbFullBlocks) {
    assert.ok(b.selector.includes(':hover') && b.selector.includes(':active') && b.selector.includes(':focus-visible'), '.ag-ctb-full 须全伪类统一零色变');
    assert.equal(extractCssDecl(b.body, 'transition'), 'none !important', '.ag-ctb-full 须禁用过渡动画');
  }

  const cpHdrCss = COMPACT_SRC.slice(0, topbarStart)
    .replace(/\$\{COMPACT_ROOT_ID\}/g, 'ag-compact-right-pane-root');
  const cpHdrSwitchBlocks = extractCssBlocksBySelector(cpHdrCss, /\.ag-cp-hdr-switch-btn\b/);
  assert.ok(cpHdrSwitchBlocks.length >= 2, '应匹配到 .ag-cp-hdr-switch-btn 样式块');
  assertNoBlueTokens(cpHdrSwitchBlocks.map((b) => b.full).join('\n'), 'compact-right-pane.js (.ag-cp-hdr-switch-btn)');
  for (const b of cpHdrSwitchBlocks) {
    assert.ok(b.selector.includes(':hover') && b.selector.includes(':active') && b.selector.includes(':focus-visible'), '.ag-cp-hdr-switch-btn 须全伪类统一零色变');
    assert.equal(extractCssDecl(b.body, 'transition'), 'none !important', '.ag-cp-hdr-switch-btn 须禁用过渡动画');
  }
});

test('3. #ag-overview-mode-toggle-btn 双形态 currentColor SVG、MutationObserver 属性守卫与 style 强制覆写', () => {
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

  // 完整态应为 2x2 四宫格圆角框且右上格带实心圆点（4 个 rect + 1 个 r=1.15 currentColor circle，0 个 path）
  const fullSvg = btn.querySelector('svg');
  assert.ok(fullSvg, 'full 态必须渲染 SVG 图标');
  assert.equal(fullSvg.querySelectorAll('rect').length, 4, 'full 态 SVG 应为 2x2 四个独立卡片 rect');
  assert.equal(fullSvg.querySelectorAll('path').length, 0, 'full 态 SVG 不含额外 path');
  const fullCircles = fullSvg.querySelectorAll('circle');
  assert.equal(fullCircles.length, 1, 'full 态 SVG 右上格内应带 1 个实心圆点 circle');
  assert.equal(fullCircles[0].getAttribute('r'), '1.15');
  assert.equal(fullCircles[0].getAttribute('fill'), 'currentColor');

  // 模拟外部注入蓝色内联样式与激活属性：MutationObserver 守卫应立即当场清除
  btn.setAttribute('aria-pressed', 'true');
  btn.setAttribute('data-active', 'true');
  btn.setAttribute('data-state', 'on');
  btn.setAttribute('style', 'background:#2563eb;color:#3b82f6;border:1px solid #60a5fa;');
  assert.equal(btn.getAttribute('aria-pressed'), null, 'MutationObserver 守卫必须立即清除外部 aria-pressed');
  assert.equal(btn.getAttribute('data-active'), null, 'MutationObserver 守卫必须立即清除外部 data-active');
  assert.equal(btn.getAttribute('data-state'), null, 'MutationObserver 守卫必须立即清除外部 data-state');
  assert.equal(btn.getAttribute('style'), null, 'MutationObserver 守卫必须立即清除外部蓝色内联 style');

  // 模拟页面上已有旧版带色 <style id="ag-overview-mode-toggle-style"> 被外部篡改：即使 sync 命中 skipped 快路径也必须覆写为最新无色 CSS
  const styleEl = doc.getElementById('ag-overview-mode-toggle-style');
  assert.ok(styleEl, '必须注入 #ag-overview-mode-toggle-style');
  const latestCss = styleEl.textContent;
  styleEl.textContent = '#ag-overview-mode-toggle-btn:hover { background: #3b82f6 !important; color: #ffffff !important; }';
  const syncSkipped = ctrl.sync({ displayMode: mode, lang: 'zh-CN', theme: 'dark' });
  assert.equal(syncSkipped.mounted, true);
  assert.equal(styleEl.textContent, latestCss, 'sync() 每次执行必须检测并强制覆盖写入最新无色 OVERVIEW_MODE_TOGGLE_CSS');

  // pointerdown 与 mousedown 必须 preventDefault() 阻止按钮获焦触发宿主蓝色焦点框
  const pdEv = btn.dispatchEvent('pointerdown');
  assert.equal(pdEv.defaultPrevented, true, 'pointerdown 必须调用 preventDefault() 阻止焦点锁定');
  const mdEv = btn.dispatchEvent('mousedown');
  assert.equal(mdEv.defaultPrevented, true, 'mousedown 必须调用 preventDefault() 阻止焦点锁定');

  // 执行点击切换
  btn.focus();
  const blurBefore = btn.blurCount;
  const clickEv = btn.click();
  assert.equal(clickEv.propagationStopped, true, 'click 必须阻止向上冒泡');
  assert.equal(btn.blurCount, blurBefore + 1, 'click 必须立即执行 btnEl.blur()');
  assert.notEqual(doc.activeElement, btn, '点击后焦点不得停留在切换按钮上');
  assert.equal(mode, 'compact');

  // 同步到精简态：图标准确切换为单侧栏纯线条 SVG，且三大激活属性与内联样式全清零
  ctrl.sync({ displayMode: mode, lang: 'zh-CN', theme: 'light' });
  assert.equal(btn.getAttribute('data-mode-icon'), 'compact');
  assert.equal(btn.getAttribute('aria-pressed'), null);
  assert.equal(btn.getAttribute('data-active'), null);
  assert.equal(btn.getAttribute('data-state'), null);
  assert.equal(btn.getAttribute('style'), null);
  const compactSvg = btn.querySelector('svg');
  assert.ok(compactSvg, 'compact 态必须渲染 SVG 图标');
  assert.equal(compactSvg.querySelectorAll('rect').length, 1, 'compact 态 SVG 应为 1 个外框圆角矩形');
  assert.ok(compactSvg.querySelectorAll('path').length >= 2, 'compact 态 SVG 应包含右侧单栏分割线与侧栏纹理 path');

  // 再次点击切回完整态
  btn.click();
  assert.equal(mode, 'full');
  ctrl.sync({ displayMode: mode, lang: 'zh-CN', theme: 'dark' });
  assert.equal(btn.getAttribute('data-mode-icon'), 'full');
  assert.equal(btn.getAttribute('aria-pressed'), null);
  assert.equal(btn.getAttribute('data-active'), null);
  assert.equal(btn.getAttribute('data-state'), null);
  assert.equal(btn.querySelector('svg').querySelectorAll('rect').length, 4);
  assert.equal(btn.querySelector('svg').querySelectorAll('circle').length, 1);

  // 销毁后全部监听与 MutationObserver 严格归零
  ctrl.dispose();
  assert.equal(ctrl.getListenerStats().listenerCount, 0);
  assert.equal(ctrl.getListenerStats().mounted, false);
  assert.equal(doc._observers.size, 0, 'dispose 后必须断开 MutationObserver 守卫');
});

test('4. 精简顶栏兜底「完整」按钮 .ag-ctb-full 同样拦截指针焦点并在点击后 blur', () => {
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
  assert.equal(fullBtn.dispatchEvent('pointerdown').defaultPrevented, true, '.ag-ctb-full pointerdown 必须 preventDefault');
  assert.equal(fullBtn.dispatchEvent('mousedown').defaultPrevented, true, '.ag-ctb-full mousedown 必须 preventDefault');

  fullBtn.focus();
  fullBtn.click();
  assert.equal(switchedCount, 1);
  assert.notEqual(doc.activeElement, fullBtn, '.ag-ctb-full 点击后必须 blur 释放焦点');

  topbarCtrl.dispose();
  assert.equal(topbarCtrl.getListenerStats().listenerCount, 0);
});
