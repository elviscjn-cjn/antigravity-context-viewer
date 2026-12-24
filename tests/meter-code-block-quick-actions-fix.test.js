'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const ROOT_DIR = path.resolve(__dirname, '..');
const cmdkMod = require(path.join(ROOT_DIR, 'src', 'renderer', 'command-palette-and-nav'));
const collapseMod = require(path.join(ROOT_DIR, 'src', 'renderer', 'code-block-collapse'));
const fileReveal = require(path.join(ROOT_DIR, 'lib', 'meter-file-reveal'));
const searchIndex = require(path.join(ROOT_DIR, 'lib', 'meter-session-search-index'));
const liveHost = require(path.join(ROOT_DIR, 'lib', 'live-host'));
const collector = require(path.join(ROOT_DIR, 'lib', 'meter-collector'));

function makeTmpDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { }
  });
  return dir;
}

/**
 * 真实感 DOM 模拟：
 * - 严格区分 childNodes (含 TextNode) 与 children (非 Array 的类 HTMLCollection 对象)；
 * - 严格区分 nextSibling (可返回 TextNode) 与 nextElementSibling (跳过 TextNode)；
 * - 支持基础属性、class、id、tag 与逗号分隔选择器。
 */
function createRealisticDom() {
  function makeHtmlCollection(getElements) {
    return new Proxy({}, {
      get(_target, prop) {
        const list = getElements();
        if (prop === 'length') return list.length;
        if (prop === Symbol.iterator) return () => list[Symbol.iterator]();
        if (typeof prop === 'string' && /^\d+$/.test(prop)) return list[Number(prop)];
        if (prop === 'item') return (i) => list[i] || null;
        return undefined;
      },
      has(_target, prop) {
        const list = getElements();
        if (prop === 'length') return true;
        if (typeof prop === 'string' && /^\d+$/.test(prop)) return Number(prop) < list.length;
        return false;
      },
      ownKeys() {
        const list = getElements();
        return [...list.map((_, i) => String(i)), 'length'];
      },
      getOwnPropertyDescriptor(_target, prop) {
        const list = getElements();
        if (prop === 'length') return { enumerable: false, configurable: true, value: list.length };
        if (typeof prop === 'string' && /^\d+$/.test(prop) && Number(prop) < list.length) {
          return { enumerable: true, configurable: true, value: list[Number(prop)] };
        }
        return undefined;
      }
    });
  }

  function matchSingleToken(el, token) {
    let rest = String(token || '').trim();
    if (!rest) return false;
    // tag prefix
    const tagMatch = rest.match(/^[a-zA-Z][a-zA-Z0-9-]*/);
    if (tagMatch) {
      if (String(el.tagName || '').toUpperCase() !== tagMatch[0].toUpperCase()) return false;
      rest = rest.slice(tagMatch[0].length);
    }
    while (rest.length) {
      if (rest[0] === '#') {
        const m = rest.match(/^#([A-Za-z0-9_-]+)/);
        if (!m || el.id !== m[1]) return false;
        rest = rest.slice(m[0].length);
      } else if (rest[0] === '.') {
        const m = rest.match(/^\.([A-Za-z0-9_-]+)/);
        if (!m) return false;
        const classes = String(el.className || '').split(/\s+/).filter(Boolean);
        if (!classes.includes(m[1])) return false;
        rest = rest.slice(m[0].length);
      } else if (rest[0] === '[') {
        const m = rest.match(/^\[([A-Za-z0-9_-]+)(?:([\^*]?=)(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/);
        if (!m) return false;
        const val = el.getAttribute(m[1]);
        if (val == null) return false;
        const op = m[2];
        const expected = m[3] !== undefined ? m[3] : (m[4] !== undefined ? m[4] : m[5]);
        if (op === '=' && val !== expected) return false;
        if (op === '^=' && !val.startsWith(expected)) return false;
        if (op === '*=' && !val.includes(expected)) return false;
        rest = rest.slice(m[0].length);
      } else {
        return false;
      }
    }
    return true;
  }

  class RealTextNode {
    constructor(value, ownerDoc) {
      this.nodeType = 3;
      this.nodeValue = String(value == null ? '' : value);
      this.ownerDocument = ownerDoc;
      this.parentNode = null;
    }

    get textContent() {
      return this.nodeValue;
    }

    set textContent(v) {
      this.nodeValue = String(v == null ? '' : v);
    }

    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.childNodes.indexOf(this);
      return idx >= 0 && idx + 1 < this.parentNode.childNodes.length ? this.parentNode.childNodes[idx + 1] : null;
    }

    get nextElementSibling() {
      let cur = this.nextSibling;
      while (cur && cur.nodeType !== 1) cur = cur.nextSibling;
      return cur || null;
    }

    get isConnected() {
      let cur = this.parentNode;
      while (cur) {
        if (cur === this.ownerDocument.documentElement) return true;
        cur = cur.parentNode;
      }
      return false;
    }
  }

  class RealElement {
    constructor(tag, ownerDoc) {
      this.nodeType = 1;
      this.tagName = String(tag || 'div').toUpperCase();
      this.ownerDocument = ownerDoc;
      this.id = '';
      this.className = '';
      this.type = '';
      this.hidden = false;
      this.style = {};
      this.attrs = new Map();
      this.childNodes = [];
      this.parentNode = null;
      this.listeners = new Map();
      this._innerHTML = '';
      this.children = makeHtmlCollection(() => this.childNodes.filter((n) => n.nodeType === 1));
    }

    get parentElement() {
      return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null;
    }

    get firstChild() {
      return this.childNodes[0] || null;
    }

    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.childNodes.indexOf(this);
      return idx >= 0 && idx + 1 < this.parentNode.childNodes.length ? this.parentNode.childNodes[idx + 1] : null;
    }

    get nextElementSibling() {
      let cur = this.nextSibling;
      while (cur && cur.nodeType !== 1) cur = cur.nextSibling;
      return cur || null;
    }

    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement) return true;
        cur = cur.parentNode;
      }
      return false;
    }

    get innerHTML() {
      return this._innerHTML;
    }

    set innerHTML(val) {
      this._innerHTML = String(val == null ? '' : val);
      this.childNodes = [];
    }

    get textContent() {
      if (this.childNodes.length) {
        return this.childNodes.map((n) => n.textContent || '').join('');
      }
      return '';
    }

    set textContent(val) {
      this._innerHTML = '';
      this.childNodes = [];
      if (val != null && String(val).length > 0) {
        const tn = new RealTextNode(String(val), this.ownerDocument);
        tn.parentNode = this;
        this.childNodes.push(tn);
      }
    }

    setAttribute(name, value) {
      const k = String(name);
      const v = String(value);
      this.attrs.set(k, v);
      if (k === 'id') this.id = v;
      if (k === 'class') this.className = v;
      if (k === 'type') this.type = v;
    }

    getAttribute(name) {
      const k = String(name);
      if (this.attrs.has(k)) return this.attrs.get(k);
      if (k === 'id' && this.id) return this.id;
      if (k === 'class' && this.className) return this.className;
      return null;
    }

    removeAttribute(name) {
      const k = String(name);
      this.attrs.delete(k);
      if (k === 'id') this.id = '';
      if (k === 'class') this.className = '';
    }

    appendChild(node) {
      if (node.parentNode) node.parentNode.removeChild(node);
      node.parentNode = this;
      this.childNodes.push(node);
      return node;
    }

    insertBefore(newNode, refNode) {
      if (!refNode) return this.appendChild(newNode);
      if (newNode.parentNode) newNode.parentNode.removeChild(newNode);
      const idx = this.childNodes.indexOf(refNode);
      if (idx < 0) return this.appendChild(newNode);
      newNode.parentNode = this;
      this.childNodes.splice(idx, 0, newNode);
      return newNode;
    }

    removeChild(node) {
      const idx = this.childNodes.indexOf(node);
      if (idx >= 0) {
        this.childNodes.splice(idx, 1);
        node.parentNode = null;
      }
      return node;
    }

    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }

    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }

    removeEventListener(type, fn) {
      const list = this.listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    }

    click() {
      const evt = {
        target: this,
        defaultPrevented: false,
        propagationStopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this.propagationStopped = true; }
      };
      let cur = this;
      while (cur) {
        for (const fn of (cur.listeners.get('click') || []).slice()) fn(evt);
        if (evt.propagationStopped) break;
        cur = cur.parentNode;
      }
      return evt;
    }

    matches(selector) {
      const parts = String(selector || '').split(',').map((s) => s.trim()).filter(Boolean);
      return parts.some((p) => matchSingleToken(this, p));
    }

    closest(selector) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (cur.matches(selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }

    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.childNodes) {
          if (ch.nodeType !== 1) continue;
          if (ch.matches(selector)) out.push(ch);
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
    hidden: false,
    visibilityState: 'visible',
    createElement(tag) { return new RealElement(tag, doc); },
    createTextNode(txt) { return new RealTextNode(txt, doc); },
    getElementById(id) {
      return doc.documentElement.querySelector(`#${id}`);
    },
    querySelector(sel) {
      return doc.documentElement.querySelector(sel);
    },
    querySelectorAll(sel) {
      return doc.documentElement.querySelectorAll(sel);
    },
    addEventListener() {},
    removeEventListener() {}
  };
  doc.documentElement = new RealElement('html', doc);
  doc.head = new RealElement('head', doc);
  doc.body = new RealElement('body', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  return { doc, win: { document: doc } };
}

function buildNativeSurfacePre(doc, langLabel, lines, opts = {}) {
  const pre = doc.createElement('pre');
  const surface = doc.createElement('div');
  surface.className = 'md-code-surface';

  const header = doc.createElement('div');
  header.className = 'flex items-center justify-between';
  const langSpan = doc.createElement('span');
  langSpan.textContent = langLabel;
  header.appendChild(langSpan);

  let mentionBtn = null;
  let copyBtn = null;
  let actionsGroup = null;

  if (opts.directButtonOnly) {
    copyBtn = doc.createElement('button');
    copyBtn.type = 'button';
    copyBtn.setAttribute('aria-label', 'Copy');
    copyBtn.textContent = 'Copy';
    header.appendChild(copyBtn);
  } else {
    actionsGroup = doc.createElement('div');
    actionsGroup.className = 'flex items-center gap-1';
    mentionBtn = doc.createElement('button');
    mentionBtn.type = 'button';
    mentionBtn.setAttribute('aria-label', 'Mention');
    mentionBtn.textContent = '@';
    copyBtn = doc.createElement('button');
    copyBtn.type = 'button';
    copyBtn.setAttribute('aria-label', 'Copy');
    copyBtn.textContent = 'Copy';

    if (opts.tooltipWrappers) {
      const wrap1 = doc.createElement('span');
      wrap1.setAttribute('data-state', 'closed');
      wrap1.appendChild(mentionBtn);
      const wrap2 = doc.createElement('span');
      wrap2.setAttribute('data-state', 'closed');
      wrap2.appendChild(copyBtn);
      actionsGroup.appendChild(wrap1);
      actionsGroup.appendChild(wrap2);
    } else {
      actionsGroup.appendChild(mentionBtn);
      actionsGroup.appendChild(copyBtn);
    }
    header.appendChild(actionsGroup);
  }

  surface.appendChild(header);

  const block = doc.createElement('div');
  block.className = 'code-block';
  for (let i = 0; i < lines.length; i += 1) {
    const line = doc.createElement('div');
    line.className = 'code-line';
    const content = doc.createElement('span');
    content.className = 'line-content';
    content.textContent = lines[i];
    line.appendChild(content);
    block.appendChild(line);
  }
  surface.appendChild(block);
  pre.appendChild(surface);
  return { pre, surface, header, actionsGroup, mentionBtn, copyBtn };
}

// ============================================================================
// 1. P0 DOM 回归：紧致列表 + 原生 .md-code-surface 头部集成 + 文本流零劈裂
// ============================================================================

test('P0 回归: 紧致列表原生 .md-code-surface 头部集成紧凑单色图标，零兄弟 DOM 插入且 100% 保留原生 @ 与复制按钮', () => {
  const { doc } = createRealisticDom();
  const conv = doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  doc.body.appendChild(conv);

  const ol = doc.createElement('ol');
  const li = doc.createElement('li');
  li.appendChild(doc.createTextNode('构建并安装：\n'));
  const { pre, surface, actionsGroup, mentionBtn, copyBtn } = buildNativeSurfacePre(doc, 'powershell', [
    'npm run build:renderer',
    'node cli.js install',
    'node cli.js status'
  ]);
  li.appendChild(pre);
  const confirmText = doc.createTextNode('确认 ');
  const code1 = doc.createElement('code');
  code1.textContent = 'asarPatched: true';
  const andText = doc.createTextNode(' 且 ');
  const code2 = doc.createElement('code');
  code2.textContent = 'diskRendererBuildId';
  const tailText = doc.createTextNode(' 已更新为新哈希值。');
  li.appendChild(confirmText);
  li.appendChild(code1);
  li.appendChild(andText);
  li.appendChild(code2);
  li.appendChild(tailText);
  ol.appendChild(li);
  conv.appendChild(ol);

  // 确认测试环境确实使用非 Array 的 HTMLCollection 类数组
  assert.equal(Array.isArray(surface.children), false);
  assert.equal(cmdkMod.detectCodeBlockLanguage(pre), 'powershell', '真实 HTMLCollection 下必须精准提取 powershell 且不拼入 @/Copy');

  let nativeCopyClicked = 0;
  copyBtn.addEventListener('click', () => { nativeCopyClicked += 1; });

  const saved = [];
  const enhancer = cmdkMod.createCodeBlockEnhancer({
    document: doc,
    lang: 'zh-CN',
    now: () => 1700000000000,
    testMode: () => true,
    onSaveCodeBlock: (p) => { saved.push(p); return { ok: true }; }
  });

  const mounted = enhancer.enhanceAll();
  assert.equal(mounted, 1);
  assert.equal(enhancer.enhanceAll(), 0, '重复扫描严格幂等');

  // <li> 子节点完全不被插入任何同级 bar，文本流完整连续
  assert.equal(li.childNodes.length, 7);
  assert.equal(pre.nextSibling, confirmText, 'pre 后方紧跟的 TextNode("确认 ") 绝不能被替换或劈裂');
  assert.equal(confirmText.nextSibling, code1);
  assert.equal(li.querySelectorAll('[data-ag-cb-bar="true"]').length, 1);

  // 按钮组干净地插在原生按钮组内、@ 与 Copy 左侧
  assert.equal(actionsGroup.children.length, 3);
  const headerBar = actionsGroup.children[0];
  assert.equal(headerBar.getAttribute('data-ag-cb-bar'), 'true');
  assert.equal(headerBar.getAttribute('data-ag-cb-placement'), 'header');
  assert.equal(actionsGroup.children[1], mentionBtn, '原生 @ 按钮原位保留');
  assert.equal(actionsGroup.children[2], copyBtn, '原生 Copy 按钮原位保留');

  // 紧凑单色图标按钮带 title/aria-label 且无多余文字节点（不会污染语言检测）
  const saveBtn = headerBar.querySelector('[data-ag-cb-action="save"]');
  const editorBtn = headerBar.querySelector('[data-ag-cb-action="open-editor"]');
  assert.ok(saveBtn && editorBtn);
  assert.ok(saveBtn.className.includes('is-icon-only'));
  assert.ok(saveBtn.getAttribute('title') && saveBtn.getAttribute('aria-label'));
  assert.ok(editorBtn.getAttribute('title') && editorBtn.getAttribute('aria-label'));
  assert.ok(saveBtn.innerHTML.includes('<svg') && !saveBtn.innerHTML.includes('<span>'));
  assert.equal(cmdkMod.detectCodeBlockLanguage(pre), 'powershell', '挂载图标后语言检测仍准确无污染');

  saveBtn.click();
  assert.equal(saved.length, 1);
  assert.equal(saved[0].language, 'powershell');
  assert.equal(saved[0].ext, 'ps1');
  assert.equal(saved[0].code, 'npm run build:renderer\nnode cli.js install\nnode cli.js status');

  copyBtn.click();
  assert.equal(nativeCopyClicked, 1, '原生 Copy 按钮点击事件不受影响');

  enhancer.dispose();
  assert.equal(actionsGroup.children.length, 2, 'dispose 后原生头部干净复原');
  assert.equal(pre.getAttribute('data-ag-cb-enhanced'), null);
});

test('P0 回归: Radix Tooltip 包装器与单按钮直挂 header 变体均不破坏宿主节点', () => {
  const { doc } = createRealisticDom();
  const conv = doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  doc.body.appendChild(conv);

  const wrapped = buildNativeSurfacePre(doc, 'bash', ['echo hi'], { tooltipWrappers: true });
  const direct = buildNativeSurfacePre(doc, 'javascript', ['const x = 1;'], { directButtonOnly: true });
  conv.appendChild(wrapped.pre);
  conv.appendChild(direct.pre);

  const enhancer = cmdkMod.createCodeBlockEnhancer({ document: doc, lang: 'en', testMode: () => true });
  assert.equal(enhancer.enhanceAll(), 2);

  // Tooltip 包装器场景：bar 插在 actionsGroup 中第一个 <span data-state="closed"> 之前，而不是塞进 Tooltip span 内部
  const wrappedBar = wrapped.actionsGroup.children[0];
  assert.equal(wrappedBar.getAttribute('data-ag-cb-bar'), 'true');
  assert.equal(wrapped.mentionBtn.parentNode.getAttribute('data-state'), 'closed');
  assert.equal(wrapped.mentionBtn.parentNode.children.length, 1, '绝不侵入原生 Tooltip wrapper 内部');

  // 单按钮直挂 header 场景：bar 插在 Copy 按钮左侧并带 is-header-direct
  const directBar = direct.header.children[1];
  assert.equal(directBar.getAttribute('data-ag-cb-bar'), 'true');
  assert.ok(directBar.className.includes('is-header-direct'));
  assert.equal(direct.header.children[2], direct.copyBtn);
  assert.equal(cmdkMod.detectCodeBlockLanguage(direct.pre), 'javascript');

  enhancer.dispose();
});

test('P0 回归: 无原生头部降级路径严格使用 preEl.nextSibling，绝不劈裂紧邻 TextNode 与行内 <code>', () => {
  const { doc } = createRealisticDom();
  const conv = doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  doc.body.appendChild(conv);

  // 场景 A: 紧致列表 <pre> 后紧跟 "确认 " TextNode 和 <code>
  const liA = doc.createElement('li');
  liA.appendChild(doc.createTextNode('步骤 1：'));
  const preA = doc.createElement('pre');
  const codeA = doc.createElement('code');
  codeA.setAttribute('class', 'language-powershell');
  codeA.textContent = 'node cli.js status';
  preA.appendChild(codeA);
  const textConfirm = doc.createTextNode('确认 ');
  const inlineCode = doc.createElement('code');
  inlineCode.textContent = 'asarPatched: true';
  liA.appendChild(preA);
  liA.appendChild(textConfirm);
  liA.appendChild(inlineCode);
  conv.appendChild(liA);

  // 场景 B: <pre> 后只有纯文本节点（nextElementSibling === null）
  const liB = doc.createElement('li');
  const preB = doc.createElement('pre');
  const codeB = doc.createElement('code');
  codeB.textContent = 'echo 1';
  preB.appendChild(codeB);
  const tailOnlyText = doc.createTextNode('后续仅纯文本说明。');
  liB.appendChild(preB);
  liB.appendChild(tailOnlyText);
  conv.appendChild(liB);

  assert.equal(preB.nextElementSibling, null);
  assert.equal(preB.nextSibling, tailOnlyText);

  const enhancer = cmdkMod.createCodeBlockEnhancer({ document: doc, lang: 'zh-CN', testMode: () => true });
  assert.equal(enhancer.enhanceAll(), 2);

  // 场景 A 顺序必须是：[Text("步骤 1："), <pre>, bar, Text("确认 "), <code>]
  assert.equal(liA.childNodes[1], preA);
  assert.equal(liA.childNodes[2].getAttribute('data-ag-cb-bar'), 'true');
  assert.equal(liA.childNodes[2].getAttribute('data-ag-cb-placement'), 'fallback-bar');
  assert.equal(liA.childNodes[3], textConfirm, 'bar 必须插在 TextNode("确认 ") 之前，绝不拆散确认与行内代码');
  assert.equal(liA.childNodes[4], inlineCode);

  // 场景 B 顺序必须是：[<pre>, bar, Text("后续仅纯文本说明。")]，绝不被 appendChild 推到文本后
  assert.equal(liB.childNodes[0], preB);
  assert.equal(liB.childNodes[1].getAttribute('data-ag-cb-bar'), 'true');
  assert.equal(liB.childNodes[2], tailOnlyText);

  enhancer.dispose();
});

// ============================================================================
// 2. P0 回归：真实 code-block-collapse.js 与 command-palette-and-nav.js 双向共存
// ============================================================================

test('P0 回归: 真实 data-ag-code-collapse-bar 双向挂载顺序均零双栏，且取消折叠后安全还原降级条', () => {
  assert.equal(cmdkMod.COLLAPSE_BAR_ATTR, collapseMod.CODE_COLLAPSE_BAR_ATTR);
  assert.equal(cmdkMod.COLLAPSE_BAR_ATTR, 'data-ag-code-collapse-bar');

  const longLines = Array.from({ length: 18 }, (_, i) => `console.log(${i + 1});`).join('\n');

  // --- 顺序 1：先 code-block-collapse，后 command-palette-and-nav ---
  {
    const { doc, win } = createRealisticDom();
    const conv = doc.createElement('div');
    conv.setAttribute('data-testid', 'conversation-view');
    doc.body.appendChild(conv);

    const pre = doc.createElement('pre');
    const code = doc.createElement('code');
    code.setAttribute('class', 'language-js');
    code.textContent = longLines;
    pre.appendChild(code);
    conv.appendChild(pre);

    const collapseCtrl = collapseMod.createCodeBlockCollapseController({
      document: doc,
      window: win,
      lang: 'zh-CN',
      prefs: { enabled: true, thresholdLines: 12, previewLines: 6 }
    });
    collapseCtrl.start();

    const enhancer = cmdkMod.createCodeBlockEnhancer({ document: doc, lang: 'zh-CN', testMode: () => true });
    assert.equal(enhancer.enhanceAll(), 1);
    assert.equal(enhancer.enhanceAll(), 0);

    // <pre> 外部只有 1 个折叠条，快捷动作内联在 .ag-cc-actions 中
    assert.equal(conv.children.length, 2, '只能有 <pre> 和 1 个折叠条，不得出现双栏');
    const collapseBar = conv.children[1];
    assert.equal(collapseBar.getAttribute('data-ag-code-collapse-bar'), 'true');
    const inlineBar = collapseBar.querySelector('[data-ag-cb-bar="true"]');
    assert.ok(inlineBar, '动作栏必须挂入真实 data-ag-code-collapse-bar 中');
    assert.ok(inlineBar.className.includes('is-inline'));

    enhancer.dispose();
    collapseCtrl.dispose();
  }

  // --- 顺序 2：先 command-palette-and-nav，后 code-block-collapse，再关闭折叠 ---
  {
    const { doc, win } = createRealisticDom();
    const conv = doc.createElement('div');
    conv.setAttribute('data-testid', 'conversation-view');
    doc.body.appendChild(conv);

    const li = doc.createElement('li');
    const pre = doc.createElement('pre');
    const code = doc.createElement('code');
    code.setAttribute('class', 'language-js');
    code.textContent = longLines;
    pre.appendChild(code);
    const trailingText = doc.createTextNode('确认状态正常');
    li.appendChild(pre);
    li.appendChild(trailingText);
    conv.appendChild(li);

    const enhancer = cmdkMod.createCodeBlockEnhancer({ document: doc, lang: 'zh-CN', testMode: () => true });
    assert.equal(enhancer.enhanceAll(), 1);
    assert.equal(li.childNodes[1].getAttribute('data-ag-cb-bar'), 'true');
    assert.equal(li.childNodes[2], trailingText);

    const collapseCtrl = collapseMod.createCodeBlockCollapseController({
      document: doc,
      window: win,
      lang: 'zh-CN',
      prefs: { enabled: true, thresholdLines: 12, previewLines: 6 }
    });
    collapseCtrl.start();

    // 折叠条启动后自动吸收已存在的外部降级条，li 下仍是 [<pre>, collapseBar, trailingText]，零双栏！
    assert.equal(li.childNodes.length, 3);
    assert.equal(li.childNodes[0], pre);
    assert.equal(li.childNodes[1].getAttribute('data-ag-code-collapse-bar'), 'true');
    assert.equal(li.childNodes[2], trailingText);
    const absorbedBar = li.childNodes[1].querySelector('[data-ag-cb-bar="true"]');
    assert.ok(absorbedBar && absorbedBar.className.includes('is-inline'));

    // 重复扫描双向幂等
    collapseCtrl.scanOnce({ force: true });
    assert.equal(enhancer.enhanceAll(), 0);
    assert.equal(li.querySelectorAll('[data-ag-code-collapse-bar="true"]').length, 1);
    assert.equal(li.querySelectorAll('[data-ag-cb-bar="true"]').length, 1);

    // 调高阈值取消折叠：折叠条移除，但被吸收的动作条还原回 <pre> 后方且仍在 trailingText 前
    collapseCtrl.setPrefs({ enabled: true, thresholdLines: 50 }, { persist: false });
    assert.equal(li.querySelectorAll('[data-ag-code-collapse-bar="true"]').length, 0);
    assert.equal(li.childNodes.length, 3);
    assert.equal(li.childNodes[1], absorbedBar);
    assert.equal(absorbedBar.className, 'ag-cb-bar');
    assert.equal(li.childNodes[2], trailingText);

    enhancer.dispose();
    assert.equal(li.childNodes.length, 2);
    collapseCtrl.dispose();
  }
});

// ============================================================================
// 3. P1 回归：范围隔离、嵌套 <pre> 隔离与设置开关持久化/热切换
// ============================================================================

test('P1 回归: 范围限定聊天区、跳过文件查看器/Monaco/PDF/侧栏/弹窗/嵌套外层 pre，且支持开关热切换与持久化', (t) => {
  const { doc } = createRealisticDom();
  const conv = doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');

  // 正常消息代码块
  const msgPre = buildNativeSurfacePre(doc, 'typescript', ['const ok: boolean = true;']).pre;
  conv.appendChild(msgPre);

  // 嵌套复合 <pre>（外层包含内层 <pre>）：只应增强内层，绝不增强外层
  const outerPre = doc.createElement('pre');
  const innerPre = doc.createElement('pre');
  const innerCode = doc.createElement('code');
  innerCode.textContent = 'echo nested';
  innerPre.appendChild(innerCode);
  outerPre.appendChild(innerPre);
  conv.appendChild(outerPre);

  // 聊天输入框内 <pre> 跳过
  const composer = doc.createElement('div');
  composer.setAttribute('contenteditable', 'true');
  const composerPre = doc.createElement('pre');
  composer.appendChild(composerPre);
  conv.appendChild(composer);
  doc.body.appendChild(conv);

  // 各种排除容器中的 <pre> 均应跳过
  const excludedContainers = [
    ['div', 'data-testid', 'file-viewer'],
    ['div', 'class', 'monaco-editor'],
    ['div', 'class', 'pdf-viewport'],
    ['div', 'data-testid', 'sidebar'],
    ['aside', 'class', 'side-panel'],
    ['div', 'role', 'dialog'],
    ['div', 'id', 'ag-meter-root'],
    ['div', 'id', 'ag-cmdk-nav-root']
  ];
  const excludedPres = [];
  for (const [tag, attr, val] of excludedContainers) {
    const box = doc.createElement(tag);
    box.setAttribute(attr, val);
    const p = doc.createElement('pre');
    p.appendChild(doc.createElement('code'));
    box.appendChild(p);
    doc.body.appendChild(box);
    excludedPres.push(p);
  }

  // 初始禁用时零挂载
  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    document: doc,
    lang: 'zh-CN',
    observeChatDom: false,
    observeLayout: false,
    codeBlockActionsEnabled: false
  });
  assert.equal(ctrl.isCodeBlockActionsEnabled(), false);
  assert.equal(ctrl.enhanceCodeBlocks(), 0);
  assert.equal(msgPre.getAttribute('data-ag-cb-enhanced'), null);

  // 热开启：只增强 msgPre 与 innerPre
  ctrl.setCodeBlockActionsEnabled(true);
  assert.equal(ctrl.isCodeBlockActionsEnabled(), true);
  assert.equal(msgPre.getAttribute('data-ag-cb-enhanced'), 'true');
  assert.equal(innerPre.getAttribute('data-ag-cb-enhanced'), 'true');
  assert.equal(outerPre.getAttribute('data-ag-cb-enhanced'), null, '嵌套外层复合 <pre> 必须跳过');
  assert.equal(composerPre.getAttribute('data-ag-cb-enhanced'), null, '输入框内 <pre> 必须跳过');
  for (const ep of excludedPres) {
    assert.equal(ep.getAttribute('data-ag-cb-enhanced'), null, '排除容器内 <pre> 绝不能挂载');
  }

  // 热关闭：立即清空全部已挂载节点
  ctrl.setCodeBlockActionsEnabled(false);
  assert.equal(doc.querySelectorAll('[data-ag-cb-bar="true"]').length, 0);
  assert.equal(msgPre.getAttribute('data-ag-cb-enhanced'), null);
  assert.equal(innerPre.getAttribute('data-ag-cb-enhanced'), null);
  ctrl.dispose();

  // 设置持久化检查
  const tmpStateDir = makeTmpDir(t, 'acv-cb-actions-setting-');
  const defaults = collector.getPluginSettings({ stateDir: tmpStateDir });
  assert.equal(defaults.codeBlockQuickActionsEnabled, true);
  collector.savePluginSettings({ codeBlockQuickActionsEnabled: false }, { stateDir: tmpStateDir });
  const reloadedOff = collector.getPluginSettings({ stateDir: tmpStateDir });
  assert.equal(reloadedOff.codeBlockQuickActionsEnabled, false);
  collector.savePluginSettings({ codeBlockQuickActionsEnabled: true }, { stateDir: tmpStateDir });
  const reloadedOn = collector.getPluginSettings({ stateDir: tmpStateDir });
  assert.equal(reloadedOn.codeBlockQuickActionsEnabled, true);
});

// ============================================================================
// 4. P0 安全回归：统一安全闸门消灭脚本 FileProtocolHandler 执行风险与临时文件有界清理
// ============================================================================

test('P0 安全回归: openCodeSnippetSafe 与 openCodeBlockWithDefaultEditor 对 ps1/bat/cmd/js/exe/html 均绝不调用 FileProtocolHandler 执行脚本', async (t) => {
  const tmpDir = makeTmpDir(t, 'acv-snippet-sec-');

  // 1) 脚本类后缀在 Windows 上必须路由到 openLocalFileSafe 的安全纯文本打开（notepad.exe），绝不调用 rundll32 FileProtocolHandler
  for (const scriptCase of [
    { ext: 'powershell', expectedExt: 'ps1', code: 'Write-Host "safe"' },
    { ext: 'ps1', expectedExt: 'ps1', code: 'Get-ChildItem' },
    { ext: 'bat', expectedExt: 'bat', code: '@echo off\necho hi' },
    { ext: 'cmd', expectedExt: 'cmd', code: 'dir' },
    { ext: 'js', expectedExt: 'js', code: 'console.log(1);' },
    { ext: 'vbs', expectedExt: 'vbs', code: 'MsgBox "hi"' },
    { ext: 'sh', expectedExt: 'sh', code: 'echo hi' },
    { ext: 'py', expectedExt: 'py', code: 'print(1)' },
    { ext: 'html', expectedExt: 'html', code: '<script>alert(1)</script>' }
  ]) {
    const calls = [];
    const res = await fileReveal.openCodeSnippetSafe(
      { content: scriptCase.code, ext: scriptCase.ext },
      {
        snippetDir: tmpDir,
        platform: 'win32',
        env: { AG_METER_TEST_MODE: '', NODE_TEST_CONTEXT: '' },
        spawnProcess: (cmd, args, opts) => {
          calls.push({ cmd, args, opts });
          return { unref() {} };
        }
      }
    );
    assert.equal(res.ok, true, `${scriptCase.ext} 应安全打开`);
    assert.equal(res.openedAsText, true, `${scriptCase.ext} 必须标记为 openedAsText`);
    assert.equal(res.extension, scriptCase.expectedExt);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].cmd, 'notepad.exe', `Windows 下 ${scriptCase.ext} 必须用 notepad.exe 以纯文本打开`);
    assert.ok(!calls[0].args.some((a) => String(a).includes('FileProtocolHandler')), `${scriptCase.ext} 严禁调用 FileProtocolHandler`);
  }

  // 2) BLOCKED_BINARY_EXTENSIONS、双后缀伪装与未知后缀一律降级为 .txt
  for (const badExt of ['exe', '.msi', 'lnk', 'com', 'scr', 'payload.ps1.exe', '../../evil.exe', 'weirdunknown']) {
    const calls = [];
    const res = await fileReveal.openCodeSnippetSafe(
      { content: 'not a binary', ext: badExt },
      {
        snippetDir: tmpDir,
        platform: 'win32',
        env: { AG_METER_TEST_MODE: '', NODE_TEST_CONTEXT: '' },
        spawnProcess: (cmd, args, opts) => {
          calls.push({ cmd, args, opts });
          return { unref() {} };
        }
      }
    );
    assert.equal(res.ok, true, `${badExt} 降级后应以 .txt 打开`);
    assert.equal(res.extension, 'txt', `${badExt} 必须降级为 .txt`);
    assert.equal(res.downgradedExtension, true);
    assert.ok(res.filePath.endsWith('.txt'));
    assert.equal(calls.length, 1);
  }

  // 3) openCodeBlockWithDefaultEditor 对 powershell/bat/cmd/js/exe 同样走安全闸门
  for (const lang of ['powershell', 'bat', 'cmd', 'js']) {
    const calls = [];
    const res = await searchIndex.openCodeBlockWithDefaultEditor(
      { code: 'echo test', language: lang },
      {
        stateDir: tmpDir,
        platform: 'win32',
        env: { AG_METER_TEST_MODE: '', NODE_TEST_CONTEXT: '' },
        spawn: (cmd, args, opts) => {
          calls.push({ cmd, args, opts });
          return { unref() {} };
        }
      }
    );
    assert.equal(res.ok, true);
    assert.equal(res.openedAsText, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].cmd, 'notepad.exe', `openCodeBlockWithDefaultEditor(${lang}) 必须走 notepad.exe`);
  }

  // exe 经 openCodeBlockWithDefaultEditor 降级为 .txt
  {
    const calls = [];
    const res = await searchIndex.openCodeBlockWithDefaultEditor(
      { code: 'MZ...', language: 'exe' },
      {
        stateDir: tmpDir,
        platform: 'win32',
        env: { AG_METER_TEST_MODE: '', NODE_TEST_CONTEXT: '' },
        spawn: (cmd, args, opts) => {
          calls.push({ cmd, args, opts });
          return { unref() {} };
        }
      }
    );
    assert.equal(res.ok, true);
    assert.equal(res.extension, 'txt');
    assert.equal(res.downgradedExtension, true);
    assert.ok(res.filePath.endsWith('.txt'));
  }
});

test('P0 安全回归: live-host /code-snippet-open-editor 使用安全闸门且三端源码零裸 FileProtocolHandler 代码片段执行', async () => {
  const spawned = [];
  let boundPort = 0;
  const handler = liveHost.createLiveRequestHandler({
    secret: 'sec-snippet-test-token',
    getAllowedOrigins: () => [`http://127.0.0.1:${boundPort}`],
    getBridgeOrigin: () => `http://127.0.0.1:${boundPort}`,
    _spawnExternal: (cmd, args, opts) => {
      spawned.push({ cmd, args, opts });
      return { unref() {} };
    }
  });
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    boundPort = server.address().port;
    const resp = await fetch(`http://127.0.0.1:${boundPort}/code-snippet-open-editor`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Origin': `http://127.0.0.1:${boundPort}`,
        'X-AG-Context-Token': 'sec-snippet-test-token'
      },
      body: JSON.stringify({ content: 'Write-Host "hello"', ext: 'ps1' })
    });
    const json = await resp.json();
    assert.equal(json.ok, true);
    assert.equal(json.openedAsText, true);
    assert.equal(json.extension, 'ps1');
    assert.equal(spawned.length, 1);
    if (process.platform === 'win32') {
      assert.equal(spawned[0].cmd, 'notepad.exe');
    }
    assert.ok(!spawned[0].args.some((a) => String(a).includes('FileProtocolHandler')));
    if (json.filePath) {
      try { fs.unlinkSync(json.filePath); } catch { }
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  // 静态源码审计：meter-main / live-host / meter-session-search-index 不得再对代码片段裸调 FileProtocolHandler
  const mainSrc = fs.readFileSync(path.join(ROOT_DIR, 'lib', 'meter-main.js'), 'utf8');
  const liveSrc = fs.readFileSync(path.join(ROOT_DIR, 'lib', 'live-host.js'), 'utf8');
  const idxSrc = fs.readFileSync(path.join(ROOT_DIR, 'lib', 'meter-session-search-index.js'), 'utf8');

  const mainHandlerStart = mainSrc.indexOf("ipcMain.handle('context-meter:code-snippet-open-editor'");
  const mainHandlerSlice = mainSrc.slice(mainHandlerStart, mainHandlerStart + 1800);
  assert.ok(mainHandlerSlice.includes('openCodeSnippetSafe'));
  assert.ok(!mainHandlerSlice.includes('FileProtocolHandler'));

  const liveRouteStart = liveSrc.indexOf("routePath === '/code-snippet-open-editor'");
  const liveRouteSlice = liveSrc.slice(liveRouteStart, liveRouteStart + 1800);
  assert.ok(liveRouteSlice.includes('openCodeSnippetSafe'));
  assert.ok(!liveRouteSlice.includes('FileProtocolHandler'));

  assert.ok(!idxSrc.includes('FileProtocolHandler'), 'meter-session-search-index.js 不得再出现裸 FileProtocolHandler');
});

test('P0 安全回归: 临时代码片段目录有界清理（清除 >24h 过期文件并限制最大文件数）', (t) => {
  const tmpDir = makeTmpDir(t, 'acv-snippet-cleanup-');
  const nowMs = Date.now();
  const oldFile = path.join(tmpDir, 'snippet-old.txt');
  fs.writeFileSync(oldFile, 'old', 'utf8');
  const oldDate = new Date(nowMs - 26 * 60 * 60 * 1000);
  fs.utimesSync(oldFile, oldDate, oldDate);

  // 写入 6 个新文件，设置 maxFiles = 3
  const recentFiles = [];
  for (let i = 0; i < 6; i += 1) {
    const fp = path.join(tmpDir, `snippet-recent-${i}.txt`);
    fs.writeFileSync(fp, `v${i}`, 'utf8');
    const d = new Date(nowMs - (6 - i) * 1000);
    fs.utimesSync(fp, d, d);
    recentFiles.push(fp);
  }
  const keepFile = recentFiles[recentFiles.length - 1];

  const out = fileReveal.cleanupCodeSnippetDir(tmpDir, {
    maxAgeMs: 24 * 60 * 60 * 1000,
    maxFiles: 3,
    nowMs,
    keepFilePath: keepFile
  });
  assert.equal(out.ok, true);
  assert.equal(fs.existsSync(oldFile), false, '超过 24 小时的文件应被清理');
  assert.equal(fs.existsSync(keepFile), true, '刚写入的受保护文件必须保留');
  const remaining = fs.readdirSync(tmpDir);
  assert.equal(remaining.length, 3, '剩余文件数量必须收敛至 maxFiles 上限');
});

test('P0/P1 边界回归: 原生头部按钮延迟水合自动从降级栏无缝升级，且控制字符/超大片段/macOS 纯文本打开符合安全边界', async (t) => {
  // 1) 延迟水合无缝升级测试
  const { doc } = createRealisticDom();
  const conv = doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  const li = doc.createElement('li');
  const pre = doc.createElement('pre');
  const surface = doc.createElement('div');
  surface.className = 'md-code-surface';
  const header = doc.createElement('div');
  const langSpan = doc.createElement('span');
  langSpan.textContent = 'powershell';
  header.appendChild(langSpan);
  surface.appendChild(header);
  const block = doc.createElement('div');
  block.className = 'code-block';
  const line = doc.createElement('div');
  line.className = 'code-line';
  line.textContent = 'echo hi';
  block.appendChild(line);
  surface.appendChild(block);
  pre.appendChild(surface);
  const trailing = doc.createTextNode('确认完成');
  li.appendChild(pre);
  li.appendChild(trailing);
  conv.appendChild(li);
  doc.body.appendChild(conv);

  const enhancer = cmdkMod.createCodeBlockEnhancer({ document: doc, lang: 'zh-CN', testMode: () => true });
  assert.equal(enhancer.enhanceAll(), 1);
  assert.equal(li.childNodes.length, 3);
  assert.equal(li.childNodes[1].getAttribute('data-ag-cb-placement'), 'fallback-bar');
  assert.equal(li.childNodes[2], trailing);

  // 随后宿主异步渲染出原生按钮组
  const actionsGroup = doc.createElement('div');
  const copyBtn = doc.createElement('button');
  copyBtn.textContent = 'Copy';
  actionsGroup.appendChild(copyBtn);
  header.appendChild(actionsGroup);

  assert.equal(enhancer.enhanceAll(), 1, '检测到延迟水合的原生头部按钮后应自动升级迁移');
  assert.equal(li.childNodes.length, 2, '旧降级外部栏已被清除，<li> 恢复零额外兄弟节点');
  assert.equal(pre.nextSibling, trailing);
  assert.equal(actionsGroup.children[0].getAttribute('data-ag-cb-placement'), 'header');
  assert.equal(actionsGroup.children[1], copyBtn);
  enhancer.dispose();

  // 2) openCodeSnippetSafe 异常输入与 macOS 安全文本路径
  const tmpDir = makeTmpDir(t, 'acv-snippet-edge-');
  const emptyRes = await fileReveal.openCodeSnippetSafe({ content: '', ext: 'ps1' }, { snippetDir: tmpDir });
  assert.equal(emptyRes.ok, false);
  assert.equal(emptyRes.error, 'invalid_or_oversized_snippet');

  const hugeRes = await fileReveal.openCodeSnippetSafe({ content: 'a'.repeat(2 * 1024 * 1024 + 1), ext: 'txt' }, { snippetDir: tmpDir });
  assert.equal(hugeRes.ok, false);
  assert.equal(hugeRes.error, 'invalid_or_oversized_snippet');

  const ctrlCalls = [];
  const ctrlRes = await fileReveal.openCodeSnippetSafe(
    { content: 'hello', ext: 'txt\x00.exe' },
    {
      snippetDir: tmpDir,
      platform: 'darwin',
      env: { AG_METER_TEST_MODE: '', NODE_TEST_CONTEXT: '' },
      spawnProcess: (cmd, args) => { ctrlCalls.push({ cmd, args }); return { unref() {} }; }
    }
  );
  assert.equal(ctrlRes.ok, true);
  assert.equal(ctrlRes.extension, 'txt');
  assert.equal(ctrlRes.downgradedExtension, true);

  const macCalls = [];
  const macRes = await fileReveal.openCodeSnippetSafe(
    { content: '#!/bin/sh\necho hi', ext: 'sh' },
    {
      snippetDir: tmpDir,
      platform: 'darwin',
      env: { AG_METER_TEST_MODE: '', NODE_TEST_CONTEXT: '' },
      spawnProcess: (cmd, args) => { macCalls.push({ cmd, args }); return { unref() {} }; }
    }
  );
  assert.equal(macRes.ok, true);
  assert.equal(macRes.openedAsText, true);
  assert.equal(macCalls.length, 1);
  assert.equal(macCalls[0].cmd, 'open');
  assert.equal(macCalls[0].args[0], '-t', 'macOS 脚本类片段必须使用 open -t 以纯文本打开');
});

// ============================================================================
// 5. 深度审查回归：左按钮避让、sr-only 防误判、collapse-bar 延迟升级、安全/磁盘零污染与真实 Chromium E2E
// ============================================================================

test('深度回归: 左侧折叠按钮头、包装层嵌套 header 与 sr-only/行数徽章不污染语言检测及正文提取', () => {
  const { doc } = createRealisticDom();
  const conv = doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  doc.body.appendChild(conv);

  // 场景 1：header 左侧有折叠按钮，右侧有 @ 与 Copy 按钮
  const preLeftBtn = doc.createElement('pre');
  const surf1 = doc.createElement('div');
  surf1.className = 'md-code-surface';
  const hdr1 = doc.createElement('div');
  const leftGroup = doc.createElement('div');
  const foldBtn = doc.createElement('button');
  foldBtn.textContent = 'v';
  const langSpan1 = doc.createElement('span');
  langSpan1.textContent = 'powershell';
  leftGroup.appendChild(foldBtn);
  leftGroup.appendChild(langSpan1);
  const rightGroup = doc.createElement('div');
  const mentionBtn = doc.createElement('button');
  mentionBtn.textContent = '@';
  const copyBtn = doc.createElement('button');
  copyBtn.textContent = 'Copy';
  rightGroup.appendChild(mentionBtn);
  rightGroup.appendChild(copyBtn);
  hdr1.appendChild(leftGroup);
  hdr1.appendChild(rightGroup);
  const cb1 = doc.createElement('div');
  cb1.className = 'code-block';
  cb1.textContent = 'Write-Host "clean body"';
  surf1.appendChild(hdr1);
  surf1.appendChild(cb1);
  preLeftBtn.appendChild(surf1);
  conv.appendChild(preLeftBtn);

  // 场景 2：无语言代码块，但动作组含 <span class="sr-only">Copy</span> 和 <span>3 lines</span>
  const preNoLang = doc.createElement('pre');
  const surf2 = doc.createElement('div');
  surf2.className = 'md-code-surface';
  const innerWrap = doc.createElement('div');
  innerWrap.className = 'surface-inner';
  const hdr2 = doc.createElement('div');
  const hdr2Inner = doc.createElement('div');
  const lineBadge = doc.createElement('span');
  lineBadge.textContent = '3 lines';
  const act2 = doc.createElement('div');
  const srCopy = doc.createElement('span');
  srCopy.className = 'sr-only';
  srCopy.textContent = 'Copy';
  const copyBtn2 = doc.createElement('button');
  copyBtn2.setAttribute('aria-label', 'Copy');
  act2.appendChild(srCopy);
  act2.appendChild(copyBtn2);
  hdr2Inner.appendChild(lineBadge);
  hdr2Inner.appendChild(act2);
  hdr2.appendChild(hdr2Inner);
  const cb2 = doc.createElement('div');
  cb2.className = 'code-block';
  const ln2 = doc.createElement('div');
  ln2.className = 'code-line';
  ln2.textContent = 'plain text body';
  cb2.appendChild(ln2);
  innerWrap.appendChild(hdr2);
  innerWrap.appendChild(cb2);
  surf2.appendChild(innerWrap);
  preNoLang.appendChild(surf2);
  conv.appendChild(preNoLang);

  assert.equal(cmdkMod.detectCodeBlockLanguage(preLeftBtn), 'powershell');
  assert.equal(cmdkMod.detectCodeBlockLanguage(preNoLang), '', 'sr-only Copy 与 "3 lines" 绝不能误判为语言名');

  const saved = [];
  const enhancer = cmdkMod.createCodeBlockEnhancer({
    document: doc,
    lang: 'zh-CN',
    testMode: () => true,
    onSaveCodeBlock: (p) => { saved.push(p); return { ok: true }; }
  });
  assert.equal(enhancer.enhanceAll(), 2);

  // 场景 1 必须挂在右侧 rightGroup 内 @ 左侧，绝不插在左侧 foldBtn 前
  assert.equal(hdr1.children[0], leftGroup);
  assert.equal(rightGroup.children.length, 3);
  assert.equal(rightGroup.children[0].getAttribute('data-ag-cb-placement'), 'header');
  assert.equal(rightGroup.children[1], mentionBtn);
  assert.equal(rightGroup.children[2], copyBtn);

  // 场景 2 穿透单子包装器 innerWrap 与 hdr2Inner，正确挂在 act2 内 copyBtn2 左侧
  assert.equal(act2.querySelector('[data-ag-cb-placement="header"]')?.nextSibling, copyBtn2);

  // 保存场景 1 时正文提取不混入 header 的 powershell / @ / Copy 文本
  rightGroup.children[0].querySelector('[data-ag-cb-action="save"]').click();
  assert.equal(saved.length, 1);
  assert.equal(saved[0].code, 'Write-Host "clean body"');
  assert.equal(saved[0].ext, 'ps1');

  // 保存场景 2 时扩展名为 .txt（不是 .copy / .3）
  act2.querySelector('[data-ag-cb-action="save"]').click();
  assert.equal(saved.length, 2);
  assert.equal(saved[1].ext, 'txt');
  assert.equal(saved[1].code, 'plain text body');

  enhancer.dispose();
});

test('深度回归: 长代码块原生 .md-code-surface 与折叠条双向共存，以及 collapse-bar 延迟水合无缝升级到 header', () => {
  const longLines = Array.from({ length: 18 }, (_, i) => `Write-Host "line ${i + 1}"`);

  // 1) 原生头部就绪的长代码块：先折叠后增强 & 先增强后折叠，均保持头部图标 + 底部独立折叠条且零重复
  for (const collapseFirst of [true, false]) {
    const { doc, win } = createRealisticDom();
    const conv = doc.createElement('div');
    conv.setAttribute('data-testid', 'conversation-view');
    doc.body.appendChild(conv);

    const { pre, actionsGroup, mentionBtn, copyBtn } = buildNativeSurfacePre(doc, 'powershell', longLines);
    conv.appendChild(pre);

    const collapseCtrl = collapseMod.createCodeBlockCollapseController({
      document: doc,
      window: win,
      lang: 'zh-CN',
      prefs: { enabled: true, thresholdLines: 12, previewLines: 6 }
    });
    const enhancer = cmdkMod.createCodeBlockEnhancer({ document: doc, lang: 'zh-CN', testMode: () => true });

    if (collapseFirst) {
      collapseCtrl.start();
      assert.equal(enhancer.enhanceAll(), 1);
    } else {
      assert.equal(enhancer.enhanceAll(), 1);
      collapseCtrl.start();
    }

    assert.equal(actionsGroup.children[0].getAttribute('data-ag-cb-placement'), 'header');
    assert.equal(actionsGroup.children[1], mentionBtn);
    assert.equal(actionsGroup.children[2], copyBtn);
    const collapseBar = pre.nextSibling;
    assert.equal(collapseBar.getAttribute('data-ag-code-collapse-bar'), 'true');
    assert.equal(collapseBar.querySelector('[data-ag-cb-bar="true"]'), null, '头部已挂载图标时底部折叠条绝不重复挂动作按钮');
    assert.equal(conv.querySelectorAll('[data-ag-cb-bar="true"]').length, 1);

    enhancer.dispose();
    collapseCtrl.dispose();
  }

  // 2) 长代码块先因延迟水合走 fallback-bar -> 被折叠条吸收成 collapse-bar -> 随后原生头部按钮水合 -> 自动从折叠条升级迁移到原生头部
  {
    const { doc, win } = createRealisticDom();
    const conv = doc.createElement('div');
    conv.setAttribute('data-testid', 'conversation-view');
    doc.body.appendChild(conv);

    const pre = doc.createElement('pre');
    const surface = doc.createElement('div');
    surface.className = 'md-code-surface';
    const header = doc.createElement('div');
    const langSpan = doc.createElement('span');
    langSpan.textContent = 'powershell';
    header.appendChild(langSpan);
    surface.appendChild(header);
    const block = doc.createElement('div');
    block.className = 'code-block';
    for (const lnText of longLines) {
      const ln = doc.createElement('div');
      ln.className = 'code-line';
      ln.textContent = lnText;
      block.appendChild(ln);
    }
    surface.appendChild(block);
    pre.appendChild(surface);
    conv.appendChild(pre);

    const enhancer = cmdkMod.createCodeBlockEnhancer({ document: doc, lang: 'zh-CN', testMode: () => true });
    assert.equal(enhancer.enhanceAll(), 1);

    const collapseCtrl = collapseMod.createCodeBlockCollapseController({
      document: doc,
      window: win,
      lang: 'zh-CN',
      prefs: { enabled: true, thresholdLines: 12, previewLines: 6 }
    });
    collapseCtrl.start();

    const collapseBar = pre.nextSibling;
    assert.equal(collapseBar.getAttribute('data-ag-code-collapse-bar'), 'true');
    assert.equal(collapseBar.querySelector('[data-ag-cb-bar="true"]')?.getAttribute('data-ag-cb-placement'), 'collapse-bar');

    // 异步水合原生头部按钮组
    const actionsGroup = doc.createElement('div');
    const copyBtn = doc.createElement('button');
    copyBtn.textContent = 'Copy';
    actionsGroup.appendChild(copyBtn);
    header.appendChild(actionsGroup);

    assert.equal(enhancer.enhanceAll(), 1, '已吸收进 collapse-bar 的动作栏在头部水合后也应无缝升级至 header');
    assert.equal(collapseBar.querySelector('[data-ag-cb-bar="true"]'), null, '旧 collapse-bar 内联动作栏已被清理');
    assert.equal(actionsGroup.children[0].getAttribute('data-ag-cb-placement'), 'header');
    assert.equal(actionsGroup.children[1], copyBtn);
    assert.equal(conv.querySelectorAll('[data-ag-cb-bar="true"]').length, 1);

    enhancer.dispose();
    collapseCtrl.dispose();
  }
});

test('深度安全回归: 测试态外部进程拦截且不拉起 OS 进程、Windows 盘符大小写保活、csv/xsl/xslt/xml 纯文本降级与多字节 UTF-8 上限校验', async (t) => {
  // 1) 测试态严格拦截外部进程（保留 sanitized filePath 契约兼容既有 live-host/RSI 契约）
  const parentTmp = makeTmpDir(t, 'acv-snippet-no-io-');
  const blockedDir = path.join(parentTmp, 'blocked-snippets');
  const blockedExplicit = await fileReveal.openCodeSnippetSafe(
    { content: 'Write-Host 1', ext: 'ps1' },
    { snippetDir: blockedDir, blockedInTestMode: true }
  );
  assert.equal(blockedExplicit.ok, false);
  assert.equal(blockedExplicit.blockedInTestMode, true);
  assert.equal(blockedExplicit.extension, 'ps1');
  assert.ok(blockedExplicit.filePath && fs.existsSync(blockedExplicit.filePath));

  const blockedByEnv = await fileReveal.openCodeSnippetSafe(
    { content: 'Write-Host 1', ext: 'exe' },
    { snippetDir: blockedDir, env: { AG_METER_TEST_MODE: '1', NODE_TEST_CONTEXT: '' } }
  );
  assert.equal(blockedByEnv.ok, false);
  assert.equal(blockedByEnv.blockedInTestMode, true);
  assert.equal(blockedByEnv.extension, 'txt', '被拦截的可执行扩展名同样必须先降级为 .txt');
  assert.equal(blockedByEnv.downgradedExtension, true);

  // 2) 空白片段与多字节 UTF-8 超限拦截（绝不写盘）
  const noWriteDir = path.join(parentTmp, 'must-not-write');
  const wsRes = await fileReveal.openCodeSnippetSafe({ content: '   \n\t  ', ext: 'ps1' }, { snippetDir: noWriteDir });
  assert.equal(wsRes.ok, false);
  assert.equal(wsRes.error, 'invalid_or_oversized_snippet');
  assert.equal(fs.existsSync(noWriteDir), false);

  const utf8Over = await fileReveal.openCodeSnippetSafe(
    { content: '中'.repeat(400), ext: 'txt' },
    { snippetDir: noWriteDir, maxBytes: 1000 }
  );
  assert.equal(utf8Over.ok, false, '400 个中文字符为 1200 UTF-8 字节，必须按字节长度拦截');
  assert.equal(utf8Over.error, 'invalid_or_oversized_snippet');
  assert.equal(fs.existsSync(noWriteDir), false);

  // 3) csv / xsl / xslt / xml 片段在 Windows 均走纯文本编辑器（防 Excel DDE 公式执行与 XSLT 执行）
  const safeTmp = makeTmpDir(t, 'acv-snippet-data-text-');
  for (const activeExt of ['csv', 'xsl', 'xslt', 'xml']) {
    const calls = [];
    const res = await fileReveal.openCodeSnippetSafe(
      { content: '=cmd|\'/C calc\'!A0', ext: activeExt },
      {
        snippetDir: safeTmp,
        platform: 'win32',
        env: { AG_METER_TEST_MODE: '', NODE_TEST_CONTEXT: '' },
        spawnProcess: (cmd, args, opts) => {
          calls.push({ cmd, args, opts });
          return { unref() {} };
        }
      }
    );
    assert.equal(res.ok, true, `${activeExt} 应安全打开`);
    assert.equal(res.openedAsText, true, `${activeExt} 代码片段必须以纯文本模式打开`);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].cmd, 'notepad.exe', `Windows 下 ${activeExt} 代码片段必须走 notepad.exe 防止 Excel/XSLT 执行`);
  }

  // openCodeBlockWithDefaultEditor 支持 payload.ext 并同样对 csv/xsl 强制纯文本
  {
    const calls = [];
    const res = await searchIndex.openCodeBlockWithDefaultEditor(
      { code: '=cmd|\'/C calc\'!A0', ext: 'csv' },
      {
        stateDir: safeTmp,
        platform: 'win32',
        env: { AG_METER_TEST_MODE: '', NODE_TEST_CONTEXT: '' },
        spawn: (cmd, args) => { calls.push({ cmd, args }); return { unref() {} }; }
      }
    );
    assert.equal(res.ok, true);
    assert.equal(res.extension, 'csv');
    assert.equal(res.openedAsText, true);
    assert.equal(calls[0].cmd, 'notepad.exe');
  }

  // 4) Windows 盘符大小写差异下 cleanupCodeSnippetDir 仍精确保活 keepFilePath
  const caseTmp = makeTmpDir(t, 'acv-snippet-wincase-');
  const nowMs = Date.now();
  const f1 = path.join(caseTmp, 'snippet-1.txt');
  const f2 = path.join(caseTmp, 'snippet-2.txt');
  fs.writeFileSync(f1, 'one', 'utf8');
  fs.writeFileSync(f2, 'two', 'utf8');
  // 故意令 keepFilePath 比另一文件更旧且盘符大小写翻转，验证即便超过 maxFiles=1 也不会误删 keepFilePath
  fs.utimesSync(f1, new Date(nowMs - 5000), new Date(nowMs - 5000));
  fs.utimesSync(f2, new Date(nowMs - 1000), new Date(nowMs - 1000));
  const flippedKeep = /^[A-Za-z]:/.test(f1)
    ? (f1[0] === f1[0].toUpperCase() ? f1[0].toLowerCase() : f1[0].toUpperCase()) + f1.slice(1)
    : f1;
  const cleanOut = fileReveal.cleanupCodeSnippetDir(caseTmp, {
    platform: process.platform === 'win32' ? 'win32' : process.platform,
    maxAgeMs: 24 * 60 * 60 * 1000,
    maxFiles: 1,
    nowMs,
    keepFilePath: flippedKeep
  });
  assert.equal(cleanOut.ok, true);
  assert.equal(fs.existsSync(f1), true, 'keepFilePath 在盘符大小写不同时仍必须保留');
  assert.equal(fs.existsSync(f2), false, '其余超量文件应被清理');
});

test('真实 Chromium E2E: 紧致列表零换行劈裂、原生头部图标水平对齐与 MutationObserver 延迟水合/重渲染自愈', async (t) => {
  const { spawn } = require('node:child_process');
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
  const browserPath = candidates.find((p) => { try { return fs.existsSync(p); } catch { return false; } });
  if (!browserPath) {
    t.skip('No local Chromium/Edge binary available');
    return;
  }

  const cmdkSrc = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'command-palette-and-nav.js'), 'utf8');
  const collapseSrc = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'code-block-collapse.js'), 'utf8');

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 16px; background: #1e222a; color: #e5e7eb; font-family: system-ui, sans-serif; font-size: 14px; line-height: 1.6; }
  pre { margin: 8px 0; }
  .md-code-surface { border: 1px solid rgba(255,255,255,0.14); border-radius: 10px; background: #262b36; overflow: hidden; }
  .md-code-header { display: flex; align-items: center; justify-content: space-between; padding: 6px 10px; border-bottom: 1px solid rgba(255,255,255,0.08); font-size: 12px; }
  .md-code-actions { display: inline-flex; align-items: center; gap: 4px; }
  .md-code-actions > button { width: 24px; height: 24px; display: inline-flex; align-items: center; justify-content: center; background: transparent; border: 0; color: inherit; cursor: pointer; }
  .code-block { padding: 8px 12px; font-family: monospace; font-size: 13px; line-height: 20px; }
  .code-line { height: 20px; white-space: pre; }
</style>
</head>
<body>
  <div data-testid="conversation-view">
    <ol>
      <li id="tight-li">执行命令：
        <pre id="tight-pre"><div class="md-code-surface"><div class="md-code-header"><span>powershell</span><div class="md-code-actions" id="tight-actions"><button type="button" id="native-mention" aria-label="Mention">@</button><button type="button" id="native-copy" aria-label="Copy">Copy</button></div></div><div class="code-block"><div class="code-line"><span class="line-content">npm run build:renderer</span></div><div class="code-line"><span class="line-content">node cli.js install</span></div><div class="code-line"><span class="line-content">node cli.js status</span></div></div></div></pre>确认 <code id="inline-code-1">asarPatched: true</code> 且 <code id="inline-code-2">diskRendererBuildId</code> 已更新为新哈希值。
      </li>
      <li id="delayed-li">延迟水合：
        <pre id="delayed-pre"><div class="md-code-surface"><div class="md-code-header" id="delayed-header"><span>powershell</span></div><div class="code-block"><div class="code-line"><span class="line-content">node cli.js check</span></div></div></div></pre>后续状态 <code id="delayed-inline-code">ok</code>。
      </li>
      <li id="long-li">长代码块：
        <pre id="long-pre"><div class="md-code-surface"><div class="md-code-header"><span>powershell</span><div class="md-code-actions" id="long-actions"><button type="button" aria-label="Mention">@</button><button type="button" aria-label="Copy">Copy</button></div></div><div class="code-block" id="long-code-block"></div></div></pre>
      </li>
    </ol>
  </div>
  <script src="/code-block-collapse.js"></script>
  <script src="/command-palette-and-nav.js"></script>
  <script>
    (async function () {
      try {
        const longCb = document.getElementById('long-code-block');
        for (let i = 1; i <= 18; i += 1) {
          const ln = document.createElement('div');
          ln.className = 'code-line';
          ln.textContent = 'Write-Host "line ' + i + '"';
          longCb.appendChild(ln);
        }

        const collapseCtrl = window.AGCodeBlockCollapse.createCodeBlockCollapseController({
          document,
          window,
          lang: 'zh-CN',
          prefs: { enabled: true, thresholdLines: 12, previewLines: 6 }
        });
        collapseCtrl.start();

        const ctrl = window.__AGCommandPaletteAndNav.createCommandPaletteAndNavController({
          document,
          window,
          lang: 'zh-CN',
          observeChatDom: true,
          observeLayout: false,
          codeBlockActionsEnabled: true
        });
        ctrl.start();
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

        // 1) 检查紧致列表 "确认 " 与 <code>asarPatched: true</code> 是否在同一水平行（零换行劈裂）
        const tightPre = document.getElementById('tight-pre');
        const confirmNode = tightPre.nextSibling;
        const inlineCode1 = document.getElementById('inline-code-1');
        const confirmRange = document.createRange();
        confirmRange.selectNodeContents(confirmNode);
        const confirmRect = confirmRange.getBoundingClientRect();
        const code1Rect = inlineCode1.getBoundingClientRect();

        // 2) 检查头部按钮位置、尺寸与对齐
        const tightActions = document.getElementById('tight-actions');
        const headerBar = tightActions.querySelector('[data-ag-cb-bar="true"]');
        const saveBtn = headerBar?.querySelector('[data-ag-cb-action="save"]');
        const editorBtn = headerBar?.querySelector('[data-ag-cb-action="open-editor"]');
        const mentionBtn = document.getElementById('native-mention');
        const copyBtn = document.getElementById('native-copy');
        const saveRect = saveBtn.getBoundingClientRect();
        const editorRect = editorBtn.getBoundingClientRect();
        const mentionRect = mentionBtn.getBoundingClientRect();
        const copyRect = copyBtn.getBoundingClientRect();

        // 3) 真实 MutationObserver 延迟水合自动升级（不手动调用 enhanceCodeBlocks！）
        const delayedPre = document.getElementById('delayed-pre');
        const beforeHydratePlacement = delayedPre.nextSibling?.getAttribute?.('data-ag-cb-placement') || '';
        const delayedHeader = document.getElementById('delayed-header');
        const hydratedGroup = document.createElement('div');
        hydratedGroup.className = 'md-code-actions';
        const hCopy = document.createElement('button');
        hCopy.type = 'button';
        hCopy.textContent = 'Copy';
        hydratedGroup.appendChild(hCopy);
        delayedHeader.appendChild(hydratedGroup);
        await new Promise((r) => setTimeout(r, 80));
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const afterHydrateNextIsText = delayedPre.nextSibling?.nodeType === 3;
        const afterHydrateHeaderBar = hydratedGroup.querySelector('[data-ag-cb-placement="header"]');

        // 4) 真实 MutationObserver React 重渲染擦除自愈（宿主移除我们的 header bar 后自动重建）
        headerBar.parentNode.removeChild(headerBar);
        await new Promise((r) => setTimeout(r, 80));
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const restoredHeaderBars = tightActions.querySelectorAll('[data-ag-cb-placement="header"]').length;

        // 5) 长代码块头部按钮可见且 .code-block 正常折叠
        const longHeaderRect = document.getElementById('long-actions').querySelector('[data-ag-cb-placement="header"]').getBoundingClientRect();
        const longCbRect = longCb.getBoundingClientRect();
        const longCollapseBar = document.getElementById('long-pre').nextSibling;

        window.__TEST_RESULT__ = {
          confirmTopDelta: Math.abs(confirmRect.top - code1Rect.top),
          tightPreNextIsConfirmText: confirmNode?.nodeType === 3 && confirmNode.nodeValue.includes('确认'),
          saveSize: { w: Math.round(saveRect.width), h: Math.round(saveRect.height) },
          editorLeftOfMention: editorRect.right <= mentionRect.left + 1,
          headerVerticalAlignDelta: Math.abs(saveRect.top - copyRect.top),
          beforeHydratePlacement,
          afterHydrateNextIsText,
          afterHydrateUpgraded: Boolean(afterHydrateHeaderBar),
          restoredHeaderBars,
          longHeaderVisible: longHeaderRect.width > 20 && longHeaderRect.height > 16,
          longCodeCollapsed: longCbRect.height < 220,
          longCollapseBarHasNoDupCb: !longCollapseBar?.querySelector?.('[data-ag-cb-bar="true"]')
        };
        ctrl.dispose();
        collapseCtrl.dispose();
        window.__TEST_DONE__ = true;
      } catch (e) {
        window.__TEST_ERROR__ = String(e && e.stack ? e.stack : e);
      }
    })();
  </script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    const reqPath = (req.url || '/').split('?')[0];
    if (reqPath === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    if (reqPath === '/command-palette-and-nav.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(cmdkSrc);
      return;
    }
    if (reqPath === '/code-block-collapse.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(collapseSrc);
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const userDataDir = makeTmpDir(t, 'acv-cb-chrome-');
  let cdpProc = null;
  try {
    cdpProc = spawn(browserPath, [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--window-size=1280,900',
      `--user-data-dir=${userDataDir}`,
      '--remote-debugging-port=0',
      `http://127.0.0.1:${port}/`
    ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });

    const wsUrl = await new Promise((resolve, reject) => {
      let buf = '';
      const timer = setTimeout(() => reject(new Error(`DevTools timeout: ${buf.slice(0, 300)}`)), 15000);
      const onData = (chunk) => {
        buf += chunk.toString('utf8');
        const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) { clearTimeout(timer); cdpProc.stderr?.off('data', onData); resolve(m[1]); }
      };
      cdpProc.stderr?.on('data', onData);
      cdpProc.once('exit', (code) => { clearTimeout(timer); reject(new Error(`Browser exited (${code})`)); });
    });

    const dbgPort = new URL(wsUrl).port;
    let pageTarget = null;
    for (let i = 0; i < 40; i += 1) {
      const list = await new Promise((resolve, reject) => {
        http.get(`http://127.0.0.1:${dbgPort}/json`, (r) => {
          let b = '';
          r.on('data', (d) => { b += d.toString('utf8'); });
          r.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(e); } });
        }).on('error', reject);
      });
      pageTarget = (Array.isArray(list) ? list : []).find((x) => x.type === 'page' && String(x.url || '').includes(`127.0.0.1:${port}`));
      if (pageTarget?.webSocketDebuggerUrl) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(pageTarget?.webSocketDebuggerUrl);

    const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    let rpcId = 0;
    const pending = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data || '{}'));
      if (msg.id && pending.has(msg.id)) {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message || 'CDP error'));
        else p.resolve(msg.result);
      }
    });
    const evalVal = async (expression) => {
      const id = ++rpcId;
      const r = await new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } }));
      });
      if (r?.exceptionDetails) throw new Error(r.exceptionDetails.text || 'JS eval error');
      return r?.result?.value;
    };
    try {
      for (let i = 0; i < 100; i += 1) {
        const st = await evalVal('({ done: Boolean(window.__TEST_DONE__), err: window.__TEST_ERROR__ || null })');
        if (st?.err) throw new Error(st.err);
        if (st?.done) break;
        await new Promise((r) => setTimeout(r, 80));
      }
      const res = await evalVal('window.__TEST_RESULT__');
      assert.ok(res, 'Expected Chromium E2E test result');
      assert.equal(res.tightPreNextIsConfirmText, true);
      assert.ok(res.confirmTopDelta < 6, `"确认 " 与 <code>asarPatched: true</code> 必须位于同一水平行 (delta=${res.confirmTopDelta})`);
      assert.ok(res.saveSize.w >= 20 && res.saveSize.h >= 20, `图标按钮应可见且约 24x24 (${JSON.stringify(res.saveSize)})`);
      assert.equal(res.editorLeftOfMention, true, '注入图标必须位于原生 @ 按钮左侧且零重叠');
      assert.ok(res.headerVerticalAlignDelta < 6, `注入图标必须与原生 Copy 按钮水平对齐 (delta=${res.headerVerticalAlignDelta})`);
      assert.equal(res.beforeHydratePlacement, 'fallback-bar');
      assert.equal(res.afterHydrateUpgraded, true, 'MutationObserver 必须自动检测到延迟水合的原生头部按钮并升级');
      assert.equal(res.afterHydrateNextIsText, true, '自动升级后原外部降级条被移除，紧邻文本流恢复完整');
      assert.equal(res.restoredHeaderBars, 1, '宿主 React 重渲染移除头部图标后 MutationObserver 必须自动重建且仅保留 1 组');
      assert.equal(res.longHeaderVisible, true, '长代码块折叠时头部图标仍保持可见');
      assert.equal(res.longCodeCollapsed, true, '长代码块主体 .code-block 正常折叠');
      assert.equal(res.longCollapseBarHasNoDupCb, true, '长代码块底部折叠条不再重复挂载快捷按钮');
    } finally {
      try { ws.close(); } catch { }
    }
  } finally {
    if (cdpProc) {
      try { cdpProc.kill('SIGKILL'); } catch { }
    }
    await new Promise((resolve) => server.close(resolve));
  }
});

test('收尾审查回归: 扩展名映射前后端一致(pwsh/bat/cmd 等)、点击异步错误无未捕获拒绝、且测试已注册到 run-tests.js', async (t) => {
  // 1) 前后端语言 -> 扩展名映射完全一致（含 meter-file-reveal / command-palette-and-nav / meter-session-search-index 三端一致）
  for (const [lang, expectedExt] of Object.entries(fileReveal.CODE_SNIPPET_LANGUAGE_TO_EXT)) {
    assert.equal(
      cmdkMod.CODE_LANGUAGE_EXTENSIONS[lang],
      expectedExt,
      `CODE_LANGUAGE_EXTENSIONS[${lang}] 应与 CODE_SNIPPET_LANGUAGE_TO_EXT 一致`
    );
    assert.equal(cmdkMod.inferCodeExtension(lang), expectedExt, `inferCodeExtension(${lang}) 应返回 ${expectedExt}`);
    assert.equal(
      searchIndex.CODE_LANGUAGE_EXTENSIONS[lang],
      expectedExt,
      `searchIndex.CODE_LANGUAGE_EXTENSIONS[${lang}] 应与 CODE_SNIPPET_LANGUAGE_TO_EXT 一致`
    );
    assert.equal(searchIndex.resolveCodeBlockExtension(lang), expectedExt, `resolveCodeBlockExtension(${lang}) 应返回 ${expectedExt}`);
  }
  for (const [inp, expected] of [
    ['pwsh', 'ps1'],
    ['language-pwsh', 'ps1'],
    ['lang-pwsh', 'ps1'],
    ['.pwsh', 'ps1'],
    ['.powershell', 'ps1'],
    ['bat', 'bat'],
    ['lang-bat', 'bat'],
    ['cmd', 'cmd'],
    ['.c#', 'cs'],
    ['.c++', 'cpp'],
    ['f#', 'f'],
    ['obj-c++', 'objc'],
    ['exe', 'txt'],
    ['.msi', 'txt'],
    ['lnk', 'txt'],
    ['../../evil.exe', 'txt'],
    ['payload.ps1.exe', 'txt'],
    ['txt\x00.exe', 'txt']
  ]) {
    assert.equal(cmdkMod.inferCodeExtension(inp), expected, `inferCodeExtension(${JSON.stringify(inp)})`);
    assert.equal(searchIndex.resolveCodeBlockExtension(inp), expected, `resolveCodeBlockExtension(${JSON.stringify(inp)})`);
  }

  // 2) bindButtons 与 onRootClick 抽屉按钮在异步拒绝/同步抛错下均绝不冒泡 unhandledRejection
  const unhandled = [];
  const onUnhandled = (reason) => { unhandled.push(reason); };
  process.on('unhandledRejection', onUnhandled);
  t.after(() => { process.off('unhandledRejection', onUnhandled); });

  const { doc } = createRealisticDom();
  const conv = doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  const { pre, actionsGroup } = buildNativeSurfacePre(doc, 'pwsh', ['Write-Host "ok"']);
  conv.appendChild(pre);
  doc.body.appendChild(conv);

  let saveCalls = 0;
  let editorCalls = 0;
  const enhancer = cmdkMod.createCodeBlockEnhancer({
    document: doc,
    lang: 'zh-CN',
    testMode: () => false,
    onSaveCodeBlock: async (payload) => {
      saveCalls += 1;
      assert.equal(payload.ext, 'ps1');
      assert.ok(payload.fileName.endsWith('.ps1'));
      throw new Error('simulated_save_bridge_failure');
    },
    openCodeBlock: async () => {
      editorCalls += 1;
      throw new Error('simulated_editor_bridge_failure');
    }
  });
  assert.equal(enhancer.enhanceAll(), 1);
  const saveBtn = actionsGroup.querySelector('[data-ag-cb-action="save"]');
  const editorBtn = actionsGroup.querySelector('[data-ag-cb-action="open-editor"]');
  assert.ok(saveBtn && editorBtn);

  saveBtn.click();
  editorBtn.click();
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(saveCalls, 1);
  assert.equal(editorCalls, 1);
  enhancer.dispose();

  // 2b) 强制让 runAction('open-editor') 本身返回 rejected Promise（通过 now() 抛错）以及同步抛错 onSaveCodeBlock
  let syncSaveCalls = 0;
  let editorNowThrows = 0;
  const rejectEnhancer = cmdkMod.createCodeBlockEnhancer({
    document: doc,
    lang: 'zh-CN',
    testMode: () => false,
    now: () => {
      editorNowThrows += 1;
      throw new Error('simulated_now_sync_throw_inside_async');
    },
    onSaveCodeBlock: () => {
      syncSaveCalls += 1;
      throw new Error('simulated_sync_save_throw');
    }
  });
  assert.equal(rejectEnhancer.enhanceAll(), 1);
  const rSaveBtn = actionsGroup.querySelector('[data-ag-cb-action="save"]');
  const rEditorBtn = actionsGroup.querySelector('[data-ag-cb-action="open-editor"]');
  assert.doesNotThrow(() => { rSaveBtn.click(); });
  assert.doesNotThrow(() => { rEditorBtn.click(); });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(syncSaveCalls, 0, 'now() 先抛错导致 saveCodeBlock 返回 rejected Promise，应被静默捕获');
  assert.ok(editorNowThrows >= 2, 'save 与 open-editor 的 async rejection 均应真实触发并被捕获');
  rejectEnhancer.dispose();

  // 2c) onRootClick 抽屉动作 (data-ag-artifact-save / data-ag-artifact-editor / data-ag-artifact-copy) 拒绝与抛错保护
  const artDom = createRealisticDom();
  let artSaveCalls = 0;
  let artCopyCalls = 0;
  let artNowThrow = false;
  const artCtrl = cmdkMod.createCommandPaletteAndNavController({
    document: artDom.doc,
    lang: 'zh-CN',
    observeChatDom: false,
    observeLayout: false,
    env: { AG_METER_TEST_MODE: '0', NODE_TEST_CONTEXT: '' },
    now: () => {
      if (artNowThrow) throw new Error('simulated_artifact_editor_reject');
      return 1700000000000;
    },
    getCurrentSessionMessages: () => [{ role: 'assistant', text: '```pwsh\nWrite-Host "art"\n```' }],
    onSaveCodeBlock: async (payload) => {
      artSaveCalls += 1;
      assert.equal(payload.ext, 'ps1');
      throw new Error('simulated_artifact_save_reject');
    },
    writeClipboard: async () => {
      artCopyCalls += 1;
      throw new Error('simulated_artifact_copy_reject');
    },
    openSnippetInEditor: async () => {
      throw new Error('simulated_artifact_open_reject');
    }
  });
  artCtrl.start();
  artCtrl.openArtifactsPanel();
  const artRoot = artDom.doc.getElementById('ag-cmdk-nav-root');
  assert.ok(artRoot);
  const artSaveBtn = artDom.doc.createElement('button');
  artSaveBtn.setAttribute('data-ag-artifact-save', 'code:0');
  const artEditorBtn = artDom.doc.createElement('button');
  artEditorBtn.setAttribute('data-ag-artifact-editor', 'code:0');
  const artCopyBtn = artDom.doc.createElement('button');
  artCopyBtn.setAttribute('data-ag-artifact-copy', 'code:0');
  artRoot.appendChild(artSaveBtn);
  artRoot.appendChild(artEditorBtn);
  artRoot.appendChild(artCopyBtn);

  artSaveBtn.click();
  artCopyBtn.click();
  artNowThrow = true;
  artEditorBtn.click();
  artNowThrow = false;
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(artSaveCalls, 1);
  assert.equal(artCopyCalls, 1);
  assert.equal(unhandled.length, 0, 'bindButtons 与 onRootClick 注入桥接异步失败均绝不能产生 unhandledRejection');
  artCtrl.dispose();

  // 3) 确认本测试文件已注册到 scripts/run-tests.js
  const runnerSrc = fs.readFileSync(path.join(ROOT_DIR, 'scripts', 'run-tests.js'), 'utf8');
  assert.ok(
    runnerSrc.includes("'tests/meter-code-block-quick-actions-fix.test.js'"),
    'scripts/run-tests.js 必须注册 tests/meter-code-block-quick-actions-fix.test.js'
  );
});

test('深挖边界回归: ext-only 透传、callOptions 覆盖、空白 ext 回退、null options 与 Windows 保留设备名及离树孤立降级栏清理', async (t) => {
  const tmpDir = makeTmpDir(t, 'acv-snippet-deep-edge-');

  // 1) openCodeSnippetSafe: 空白 ext 正确回退到 language；null options 不崩溃；Windows 保留设备名 CON 安全前缀化
  const wsExtRes = await fileReveal.openCodeSnippetSafe(
    { content: 'Write-Host 1', ext: '   ', language: 'pwsh' },
    { snippetDir: tmpDir, blockedInTestMode: true }
  );
  assert.equal(wsExtRes.blockedInTestMode, true);
  assert.equal(wsExtRes.extension, 'ps1');
  assert.ok(wsExtRes.filePath && wsExtRes.filePath.endsWith('.ps1'));

  const nullOptRes = await fileReveal.openCodeSnippetSafe({ content: '' }, null);
  assert.equal(nullOptRes.ok, false);
  assert.equal(nullOptRes.error, 'invalid_or_oversized_snippet');

  const reservedRes = await fileReveal.openCodeSnippetSafe(
    { content: 'Write-Host "safe"', ext: 'ps1' },
    { snippetDir: tmpDir, fileName: 'CON.ps1', blockedInTestMode: true }
  );
  assert.equal(reservedRes.blockedInTestMode, true);
  assert.ok(!/^con\./i.test(reservedRes.fileName), `Windows 保留设备名不得裸用作文件名: ${reservedRes.fileName}`);
  assert.ok(reservedRes.filePath && fs.existsSync(reservedRes.filePath));

  // openCodeBlockWithDefaultEditor: 空白 language 回退到 ext
  const idxCalls = [];
  const idxRes = await searchIndex.openCodeBlockWithDefaultEditor(
    { code: 'Write-Host 2', language: '   ', ext: 'pwsh' },
    {
      stateDir: tmpDir,
      platform: 'win32',
      env: { AG_METER_TEST_MODE: '', NODE_TEST_CONTEXT: '' },
      spawn: (cmd, args) => { idxCalls.push({ cmd, args }); return { unref() {} }; }
    }
  );
  assert.equal(idxRes.ok, true);
  assert.equal(idxRes.extension, 'ps1');
  assert.equal(idxRes.openedAsText, true);
  assert.equal(idxCalls[0].cmd, 'notepad.exe');

  // 2) controller.openCodeBlockWithEditor: 仅传 ext 时正确透传 .ps1；单次 callOptions.openCodeBlock 覆盖生效
  let snippetBridgeGot = null;
  let overrideGot = null;
  const ctrl = cmdkMod.createCommandPaletteAndNavController({
    lang: 'zh-CN',
    env: { AG_METER_TEST_MODE: '0', NODE_TEST_CONTEXT: '' },
    now: () => 1700000000000,
    openSnippetInEditor: (p) => { snippetBridgeGot = p; return { ok: true }; }
  });
  const extOnlyRes = await ctrl.openCodeBlockWithEditor({ code: 'Write-Host 3', ext: 'pwsh' });
  assert.equal(extOnlyRes.ok, true);
  assert.equal(snippetBridgeGot.ext, 'ps1');
  assert.equal(snippetBridgeGot.fileName, 'code-snippet-1700000000000.ps1');

  const overrideRes = await ctrl.openCodeBlockWithEditor(
    { code: 'Write-Host 4', language: 'pwsh' },
    { openCodeBlock: (p) => { overrideGot = p; return { ok: true, custom: true }; } }
  );
  assert.equal(overrideRes.ok, true);
  assert.equal(overrideRes.custom, true);
  assert.equal(overrideGot.fileName, 'code-snippet-1700000000000.ps1');
  ctrl.dispose();

  // 3) React 卸载 <pre> 后自动清理孤立的兄弟 fallback-bar 并释放离树引用
  const { doc } = createRealisticDom();
  const conv = doc.createElement('div');
  conv.setAttribute('data-testid', 'conversation-view');
  const li = doc.createElement('li');
  const pre = doc.createElement('pre');
  const code = doc.createElement('code');
  code.textContent = 'echo orphan';
  pre.appendChild(code);
  const tail = doc.createTextNode('尾随说明');
  li.appendChild(pre);
  li.appendChild(tail);
  conv.appendChild(li);
  doc.body.appendChild(conv);

  const enhancer = cmdkMod.createCodeBlockEnhancer({ document: doc, lang: 'zh-CN', testMode: () => true });
  assert.equal(enhancer.enhanceAll(), 1);
  assert.equal(li.childNodes.length, 3);
  const orphanCandidate = li.childNodes[1];
  assert.equal(orphanCandidate.getAttribute('data-ag-cb-placement'), 'fallback-bar');
  assert.equal(enhancer.isTrackedPre(pre), true);

  // 模拟 React 移除 <pre>（但不了解我们插入的兄弟 fallback-bar）
  li.removeChild(pre);
  assert.equal(li.childNodes.length, 2, '移除 <pre> 瞬间兄弟 bar 暂留');
  enhancer.enhanceAll();
  assert.equal(li.childNodes.length, 1, '下一次扫描必须自动清理孤立的 fallback-bar');
  assert.equal(li.childNodes[0], tail);
  assert.equal(enhancer.isTrackedPre(pre), false);
  assert.equal(enhancer.isTrackedBar(orphanCandidate), false);
  enhancer.dispose();
});
