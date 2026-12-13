'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  CODE_COLLAPSE_BAR_ATTR,
  CODE_COLLAPSE_STATE_ATTR,
  CODE_COLLAPSE_STORAGE_KEY,
  extractCodeText,
  shouldSkipPre,
  createCodeBlockCollapseController
} = require('../src/renderer/code-block-collapse');

function createMockElement(tagName, ownerDoc) {
  const attrs = new Map();
  const listeners = new Map();
  const el = {
    nodeType: 1,
    tagName: String(tagName || 'div').toUpperCase(),
    id: '',
    className: '',
    type: '',
    textContent: '',
    style: {},
    parentNode: null,
    children: [],
    ownerDocument: ownerDoc,
    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.children.indexOf(this);
      return idx >= 0 && idx + 1 < this.parentNode.children.length ? this.parentNode.children[idx + 1] : null;
    },
    get nextElementSibling() { return this.nextSibling; },
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      attrs.set(key, val);
      if (key === 'id') this.id = val;
      if (key === 'class') this.className = val;
    },
    getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
    removeAttribute(k) { attrs.delete(String(k)); },
    appendChild(child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    insertBefore(newNode, refNode) {
      if (!refNode) return this.appendChild(newNode);
      if (newNode.parentNode) newNode.parentNode.removeChild(newNode);
      const idx = this.children.indexOf(refNode);
      if (idx < 0) return this.appendChild(newNode);
      newNode.parentNode = this;
      this.children.splice(idx, 0, newNode);
      return newNode;
    },
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    },
    contains(node) {
      let cur = node;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    click() {
      for (const fn of (listeners.get('click') || [])) fn({ stopPropagation() {} });
    },
    matches(sel) {
      const parts = String(sel).split(',').map(s => s.trim()).filter(Boolean);
      const clsList = String(this.className || '').split(/\s+/).filter(Boolean);
      for (const p of parts) {
        if (p.startsWith('#') && this.id === p.slice(1)) return true;
        if (p.startsWith('.') && clsList.includes(p.slice(1))) return true;
        if (/^[a-z]+$/i.test(p) && this.tagName === p.toUpperCase()) return true;
        const m = p.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
        if (m) {
          const val = this.getAttribute(m[1]);
          if (m[2] === undefined ? val !== null : val === m[2]) return true;
        }
      }
      return false;
    },
    closest(selector) {
      let cur = this;
      while (cur) {
        if (typeof cur.matches === 'function' && cur.matches(selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (typeof ch.matches === 'function' && ch.matches(sel)) out.push(ch);
          else if (sel === 'button[data-ag-cc-action="toggle"]' && ch.tagName === 'BUTTON' && ch.getAttribute('data-ag-cc-action') === 'toggle') out.push(ch);
          else if (sel === 'button[data-ag-cc-action="copy"]' && ch.tagName === 'BUTTON' && ch.getAttribute('data-ag-cc-action') === 'copy') out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
  };
  return el;
}

function createMockDocument() {
  const docListeners = new Map();
  const doc = {
    hidden: false,
    visibilityState: 'visible',
    head: null,
    body: null,
    documentElement: null,
    createElement(tag) { return createMockElement(tag, doc); },
    getElementById(id) {
      const find = (node) => {
        if (!node) return null;
        if (node.id === id) return node;
        for (const ch of node.children) {
          const hit = find(ch);
          if (hit) return hit;
        }
        return null;
      };
      return find(doc.head) || find(doc.body);
    },
    querySelector(sel) { return doc.body ? doc.body.querySelector(sel) : null; },
    querySelectorAll(sel) { return doc.body ? doc.body.querySelectorAll(sel) : []; },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = docListeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(type) {
      for (const fn of (docListeners.get(type) || [])) fn({ type });
    }
  };
  doc.documentElement = createMockElement('html', doc);
  doc.head = createMockElement('head', doc);
  doc.body = createMockElement('body', doc);
  return doc;
}

function makeNativeCodeBlock(doc, parent, lines) {
  const pre = doc.createElement('pre');
  const surface = doc.createElement('div');
  surface.className = 'md-code-surface';
  const hdr = doc.createElement('div');
  hdr.className = 'code-header';
  const langSpan = doc.createElement('span');
  langSpan.textContent = 'javascript';
  const nativeCopyBtn = doc.createElement('button');
  nativeCopyBtn.textContent = 'Copy';
  hdr.appendChild(langSpan);
  hdr.appendChild(nativeCopyBtn);
  surface.appendChild(hdr);
  const block = doc.createElement('div');
  block.className = 'code-block';
  lines.forEach((txt, idx) => {
    const line = doc.createElement('div');
    line.className = 'code-line';
    const num = doc.createElement('span');
    num.className = 'line-number';
    num.textContent = String(idx + 1);
    const content = doc.createElement('span');
    content.className = 'line-content';
    content.textContent = txt;
    line.appendChild(num);
    line.appendChild(content);
    block.appendChild(line);
  });
  surface.appendChild(block);
  pre.appendChild(surface);
  parent.appendChild(pre);
  return pre;
}

test('20 种语言与阿拉伯语 RTL: 所有 locale 包含完整 codeCollapse 键，RTL 栏带 dir=rtl', () => {
  const i18nSrc = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/i18n.js'), 'utf8');
  const requiredKeys = [
    'codeCollapse.expand',
    'codeCollapse.collapse',
    'codeCollapse.copy',
    'codeCollapse.copied',
    'codeCollapse.copyFailed',
    'codeCollapse.collapsedSummary',
    'codeCollapse.expandedSummary',
    'settings.codeCollapse.title',
    'settings.codeCollapse.desc',
    'settings.codeCollapse.thresholdTitle',
    'settings.codeCollapse.thresholdDesc',
    'settings.codeCollapse.thresholdUnit'
  ];
  for (const k of requiredKeys) {
    assert.ok(i18nSrc.includes(`'${k}'`), `src/renderer/i18n.js 必须包含键 ${k}`);
  }
  const localesDir = path.join(__dirname, '..', 'src/renderer/locales');
  const localeFiles = fs.readdirSync(localesDir).filter(f => f.endsWith('.json'));
  assert.equal(localeFiles.length, 18, '应存在 18 个扩展语言包');
  for (const lf of localeFiles) {
    const dict = JSON.parse(fs.readFileSync(path.join(localesDir, lf), 'utf8'));
    for (const k of requiredKeys) {
      assert.equal(typeof dict[k], 'string', `${lf} 缺少键 ${k}`);
      assert.ok(dict[k].trim().length > 0, `${lf} 键 ${k} 不能为空`);
    }
  }

  // 验证阿拉伯语 RTL 布局与自定义 t() 注入
  const doc = createMockDocument();
  const chat = doc.createElement('div');
  chat.setAttribute('data-testid', 'conversation-view');
  doc.body.appendChild(chat);
  const lines = Array.from({ length: 16 }, (_, i) => `const x${i} = ${i};`);
  const pre = makeNativeCodeBlock(doc, chat, lines);

  const arDict = JSON.parse(fs.readFileSync(path.join(localesDir, 'ar.json'), 'utf8'));
  const tMock = (lang, key, vars = {}) => {
    let str = (lang === 'ar' ? arDict[key] : key) || key;
    for (const [vk, vv] of Object.entries(vars)) str = str.split(`{${vk}}`).join(String(vv));
    return str;
  };
  const ctrl = createCodeBlockCollapseController({
    document: doc,
    window: {},
    lang: 'ar',
    prefs: { enabled: true },
    t: (key, vars) => tMock(ctrl.getLang ? ctrl.getLang() : 'ar', key, vars)
  });
  ctrl.start();
  const bar = pre.nextElementSibling;
  assert.ok(bar && bar.getAttribute(CODE_COLLAPSE_BAR_ATTR) === 'true');
  assert.equal(bar.getAttribute('dir'), 'rtl', '阿拉伯语下操作栏必须带 dir="rtl"');
  assert.equal(bar.querySelector('button[data-ag-cc-action="toggle"]').textContent, arDict['codeCollapse.expand']);
  ctrl.dispose();
});

test('性能隔离与窗口隐藏暂停: 观察器限定聊天区、忽略输入框与插件面板、窗口隐藏停止扫描', async () => {
  const doc = createMockDocument();
  const chat = doc.createElement('div');
  chat.setAttribute('data-testid', 'conversation-view');
  doc.body.appendChild(chat);

  const composer = doc.createElement('div');
  composer.setAttribute('contenteditable', 'true');
  doc.body.appendChild(composer);

  const pluginHost = doc.createElement('div');
  pluginHost.id = 'ag-context-meter';
  doc.body.appendChild(pluginHost);

  const observedTargets = [];
  let mutationCb = null;
  class FakeMutationObserver {
    constructor(cb) { mutationCb = cb; }
    observe(target, opts) { observedTargets.push({ target, opts }); }
    disconnect() {}
  }

  let scanCalls = 0;
  const origQsa = chat.querySelectorAll.bind(chat);
  chat.querySelectorAll = (sel) => {
    if (sel === 'pre') scanCalls += 1;
    return origQsa(sel);
  };

  const ctrl = createCodeBlockCollapseController({
    document: doc,
    window: { MutationObserver: FakeMutationObserver },
    lang: 'zh-CN',
    prefs: { enabled: true }
  });
  ctrl.start();

  // 1) 必须优先锁定聊天容器而非整颗 document.body
  assert.equal(observedTargets.length, 1);
  assert.equal(observedTargets[0].target, chat, 'MutationObserver 应优先观察聊天消息区容器而非整个 document.body');

  const baseScans = scanCalls;
  // 2) 输入框与插件面板内的变动绝不触发扫描
  mutationCb([
    { target: composer, type: 'characterData', addedNodes: [], removedNodes: [] },
    { target: pluginHost, type: 'childList', addedNodes: [doc.createElement('span')], removedNodes: [] }
  ]);
  await new Promise(r => setTimeout(r, 260));
  assert.equal(scanCalls, baseScans, '输入框和插件面板变动不得触发代码块重扫');

  // 3) 窗口隐藏时暂停扫描，恢复可见后才补扫
  doc.hidden = true;
  doc.visibilityState = 'hidden';
  doc.dispatchEvent('visibilitychange');

  const lines = Array.from({ length: 16 }, (_, i) => `console.log(${i});`);
  const pre = makeNativeCodeBlock(doc, chat, lines);
  mutationCb([{ target: chat, type: 'childList', addedNodes: [pre], removedNodes: [] }]);
  await new Promise(r => setTimeout(r, 320));
  assert.equal(scanCalls, baseScans, '窗口隐藏期间不得执行扫描');
  assert.equal(pre.getAttribute(CODE_COLLAPSE_STATE_ATTR), null, '窗口隐藏期间应暂缓折叠处理');

  doc.hidden = false;
  doc.visibilityState = 'visible';
  doc.dispatchEvent('visibilitychange');
  await new Promise(r => setTimeout(r, 260));
  assert.ok(scanCalls > baseScans, '窗口恢复可见后应自动补扫积压变更');
  assert.equal(pre.getAttribute(CODE_COLLAPSE_STATE_ATTR), 'true');

  ctrl.dispose();
});

test('安全边界与原样纯文本复制: 跳过插件面板和文件查看器，原样复制含 HTML 特殊字符代码不含行号', () => {
  const doc = createMockDocument();

  const containers = [
    ['div', { id: 'ag-context-meter' }],
    ['div', { id: 'ag-compact-right-pane-root' }],
    ['div', { id: 'ag-profile-home-page' }],
    ['div', { 'data-ag-context-jump-viewer': 'true' }],
    ['div', { class: 'monaco-editor' }],
    ['div', { 'data-testid': 'file-viewer' }],
    ['div', { 'data-testid': 'overview-panel' }],
    ['aside', {}]
  ];
  for (const [tag, attrs] of containers) {
    const wrap = doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) wrap.setAttribute(k, v);
    doc.body.appendChild(wrap);
    const pre = makeNativeCodeBlock(doc, wrap, Array.from({ length: 20 }, (_, i) => `line ${i}`));
    assert.equal(shouldSkipPre(pre), true, `必须跳过容器 ${tag} ${JSON.stringify(attrs)} 内的代码块`);
  }

  // 原样纯文本复制校验（包含 HTML 标签、尖括号与引号，且不得混入行号和顶栏按钮文字）
  const chat = doc.createElement('div');
  chat.setAttribute('data-testid', 'conversation-view');
  doc.body.appendChild(chat);
  const rawLines = [
    '<script>alert("xss & 1")</script>',
    'const html = `<div data-x="1">a & b</div>`;',
    'return a < b && c > d;'
  ];
  const pre = makeNativeCodeBlock(doc, chat, rawLines);
  const extracted = extractCodeText(pre);
  assert.equal(extracted, rawLines.join('\n'), '提取的代码必须与原始代码逐字符完全一致且不含行号或标题');
});

test('打字隔离: 当 conversation-view 同时包含消息滚动区与输入框时，观察器必须收窄至纯消息区且不含输入框', () => {
  const doc = createMockDocument();
  const convView = doc.createElement('div');
  convView.setAttribute('data-testid', 'conversation-view');
  const msgScroller = doc.createElement('div');
  msgScroller.className = 'overflow-y-auto';
  const turn = doc.createElement('div');
  turn.setAttribute('data-turn-index', '0');
  msgScroller.appendChild(turn);
  const composerWrap = doc.createElement('div');
  const composer = doc.createElement('div');
  composer.setAttribute('contenteditable', 'true');
  composerWrap.appendChild(composer);
  convView.appendChild(msgScroller);
  convView.appendChild(composerWrap);
  doc.body.appendChild(convView);

  const observed = [];
  class FakeMO {
    observe(target, opts) { observed.push({ target, opts }); }
    disconnect() {}
  }

  const ctrl = createCodeBlockCollapseController({
    document: doc,
    window: { MutationObserver: FakeMO },
    lang: 'zh-CN',
    prefs: { enabled: true }
  });
  ctrl.start();
  assert.equal(observed.length, 1);
  assert.equal(observed[0].target, msgScroller, '观察目标应收窄到不含输入框的消息滚动子容器');
  assert.equal(observed[0].target.contains(composer), false, '观察目标绝不能包含输入框');
  ctrl.dispose();
});

test('SPA 切会话重绑: 切换会话后旧消息区被替换且新消息异步挂载时，必须自动重绑观察器并折叠新代码块', async () => {
  const doc = createMockDocument();
  const convA = doc.createElement('div');
  convA.setAttribute('data-testid', 'conversation-view');
  const decorA = doc.createElement('div');
  decorA.className = 'pointer-events-none absolute inset-y-0 left-0 z-10 w-7';
  const msgA = doc.createElement('div');
  msgA.className = 'relative self-stretch flex-grow basis-0 min-h-0';
  const compWrapA = doc.createElement('div');
  const compA = doc.createElement('div');
  compA.setAttribute('contenteditable', 'true');
  compWrapA.appendChild(compA);
  convA.appendChild(decorA);
  convA.appendChild(msgA);
  convA.appendChild(compWrapA);
  doc.body.appendChild(convA);

  const observed = [];
  class FakeMO {
    observe(target, opts) { observed.push({ target, opts }); }
    disconnect() {}
  }

  const ctrl = createCodeBlockCollapseController({
    document: doc,
    window: { MutationObserver: FakeMO },
    lang: 'zh-CN',
    prefs: { enabled: true }
  });
  ctrl.start();
  assert.equal(observed[observed.length - 1].target, msgA, '对话 A 应锁定到不含输入框的 flex-grow 消息区，而非 pointer-events-none 装饰层或整颗 conversation-view');

  // 模拟 SPA 路由先触发，随后异步卸载对话 A 并挂载对话 B 与 15 行长代码块
  ctrl.notifyRouteChange();
  await new Promise((r) => setTimeout(r, 180));
  doc.body.removeChild(convA);

  const convB = doc.createElement('div');
  convB.setAttribute('data-testid', 'conversation-view');
  const msgB = doc.createElement('div');
  msgB.className = 'relative self-stretch flex-grow basis-0 min-h-0';
  const preB = makeNativeCodeBlock(doc, msgB, Array.from({ length: 15 }, (_, i) => `const b${i} = ${i};`));
  convB.appendChild(msgB);
  doc.body.appendChild(convB);

  await new Promise((r) => setTimeout(r, 450));
  assert.equal(preB.getAttribute('data-ag-code-collapsed'), 'true', '切到新对话异步渲染出的长代码块必须自动折叠');
  assert.ok(preB.nextElementSibling && preB.nextElementSibling.getAttribute(CODE_COLLAPSE_BAR_ATTR) === 'true', '新对话长代码块必须挂出底部操作栏');
  assert.ok(observed.some((entry) => entry.target === convB || entry.target === msgB), '观察器必须重新绑定到新对话容器');
  ctrl.dispose();
});
