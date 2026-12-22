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

  const doc = {
    documentElement: null,
    head: null,
    body: null,
    activeElement: null,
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

test('1. styles.css 中 .panel-mode-switch-btn 与 #btn-panel-switch-compact 全规则块 100% 零蓝色，且 template.html 含纯线条图标', () => {
  const blocks = extractCssBlocksBySelector(STYLES_SRC, /\.panel-mode-switch-btn|#btn-panel-switch-compact/);
  assert.ok(blocks.length >= 6, `应匹配到完整深/浅主题 .panel-mode-switch-btn 规则块，实际=${blocks.length}`);

  const combined = blocks.map((b) => b.full).join('\n\n');
  assertNoBlueTokens(combined, 'styles.css (.panel-mode-switch-btn)');

  // 确认深色/浅色均覆盖 :hover、:active、:focus、:focus-visible 且强制清除 outline / box-shadow
  assert.match(combined, /\.panel-mode-switch-btn:hover\b/, '必须存在 .panel-mode-switch-btn:hover 中性规则');
  assert.match(combined, /\.panel-mode-switch-btn:active\b/, '必须存在 .panel-mode-switch-btn:active 中性规则');
  assert.match(combined, /\.panel-mode-switch-btn:focus-visible\b/, '必须存在 .panel-mode-switch-btn:focus-visible 中性规则');
  assert.match(combined, /outline:\s*none\s*!important;/, '必须强制清除焦点 outline');
  assert.match(combined, /box-shadow:\s*none\s*!important;/, '必须强制清除阴影/蓝色外框');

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

test('2. compact-right-pane.js 中 OVERVIEW_MODE_TOGGLE_CSS 与全部模式切换按钮 CSS 100% 零蓝色且高特异性封死', () => {
  const omtStart = COMPACT_SRC.indexOf('const OVERVIEW_MODE_TOGGLE_CSS =');
  const omtEnd = COMPACT_SRC.indexOf('const MODE_TOGGLE_GUIDE_CSS =', omtStart);
  assert.ok(omtStart > 0 && omtEnd > omtStart, '必须能提取 OVERVIEW_MODE_TOGGLE_CSS');
  const omtCss = COMPACT_SRC.slice(omtStart, omtEnd);

  assertNoBlueTokens(omtCss, 'compact-right-pane.js (OVERVIEW_MODE_TOGGLE_CSS)');
  assert.match(omtCss, /html\s+body\s+#\$\{OVERVIEW_MODE_TOGGLE_ID\}/, 'OVERVIEW_MODE_TOGGLE_CSS 必须使用 html body #ag-overview-mode-toggle-btn 高特异性选择器');
  assert.match(omtCss, /\[aria-pressed\]/, '必须覆写 [aria-pressed] 防止宿主蓝底污染');
  assert.match(omtCss, /\[data-active\]/, '必须覆写 [data-active] 防止宿主蓝底污染');
  assert.match(omtCss, /\[data-state\]/, '必须覆写 [data-state] 防止宿主蓝底污染');
  assert.match(omtCss, /\[data-mode-icon\]/, '必须覆写 [data-mode-icon] 保持双态无色');
  assert.match(omtCss, /\[data-theme="light"\]/, '必须覆写浅色主题 [data-theme="light"] 全状态');
  assert.equal(/data-guide-highlight/.test(omtCss), false, '不得包含 data-guide-highlight 彩色高亮');
  assert.equal(/data-active="true"/.test(omtCss), false, '不得包含 data-active="true" 彩色激活覆写');

  // 检查精简顶栏兜底完整模式按钮 (.ag-ctb-full) 与精简侧栏头部切换按钮 (.ag-cp-hdr-switch-btn)
  const topbarStart = COMPACT_SRC.indexOf('const COMPACT_TOPBAR_CSS =');
  const topbarCss = COMPACT_SRC.slice(topbarStart, omtStart);
  const ctbFullBlocks = extractCssBlocksBySelector(topbarCss, /\.ag-ctb-full\b/);
  assert.ok(ctbFullBlocks.length >= 2, '应匹配到 .ag-ctb-full 深浅主题样式块');
  assertNoBlueTokens(ctbFullBlocks.map((b) => b.full).join('\n'), 'compact-right-pane.js (.ag-ctb-full)');

  const cpHdrSwitchBlocks = extractCssBlocksBySelector(COMPACT_SRC.slice(0, topbarStart), /\.ag-cp-hdr-switch-btn\b/);
  assert.ok(cpHdrSwitchBlocks.length >= 2, '应匹配到 .ag-cp-hdr-switch-btn 样式块');
  assertNoBlueTokens(cpHdrSwitchBlocks.map((b) => b.full).join('\n'), 'compact-right-pane.js (.ag-cp-hdr-switch-btn)');
});

test('3. #ag-overview-mode-toggle-btn 点击前后仅切换 compact/full 双形态 SVG，拦截指针焦点且清除激活属性', () => {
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

  // 完整态应为 2x2 四宫格纯线条 SVG（4 个 rect，0 个 path）
  const fullSvg = btn.querySelector('svg');
  assert.ok(fullSvg, 'full 态必须渲染 SVG 图标');
  assert.equal(fullSvg.querySelectorAll('rect').length, 4, 'full 态 SVG 应为 2x2 四个独立卡片 rect');
  assert.equal(fullSvg.querySelectorAll('path').length, 0, 'full 态 SVG 不含额外 path');

  // pointerdown 与 mousedown 必须 preventDefault() 阻止按钮获焦触发宿主蓝色焦点框
  const pdEv = btn.dispatchEvent('pointerdown');
  assert.equal(pdEv.defaultPrevented, true, 'pointerdown 必须调用 preventDefault() 阻止焦点锁定');
  const mdEv = btn.dispatchEvent('mousedown');
  assert.equal(mdEv.defaultPrevented, true, 'mousedown 必须调用 preventDefault() 阻止焦点锁定');

  // 模拟宿主企图强塞激活属性，再执行点击切换
  btn.setAttribute('aria-pressed', 'true');
  btn.setAttribute('data-active', 'true');
  btn.setAttribute('data-state', 'on');
  btn.focus();
  const blurBefore = btn.blurCount;
  const clickEv = btn.click();
  assert.equal(clickEv.propagationStopped, true, 'click 必须阻止向上冒泡');
  assert.equal(btn.blurCount, blurBefore + 1, 'click 必须立即执行 btnEl.blur()');
  assert.notEqual(doc.activeElement, btn, '点击后焦点不得停留在切换按钮上');
  assert.equal(mode, 'compact');

  // 同步到精简态：图标准确切换为单侧栏纯线条 SVG，且三大激活属性全清零
  ctrl.sync({ displayMode: mode, lang: 'zh-CN', theme: 'light' });
  assert.equal(btn.getAttribute('data-mode-icon'), 'compact');
  assert.equal(btn.getAttribute('aria-pressed'), null);
  assert.equal(btn.getAttribute('data-active'), null);
  assert.equal(btn.getAttribute('data-state'), null);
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

  // 销毁后全部监听（含 pointerdown / mousedown / click）严格归零
  ctrl.dispose();
  assert.equal(ctrl.getListenerStats().listenerCount, 0);
  assert.equal(ctrl.getListenerStats().mounted, false);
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
