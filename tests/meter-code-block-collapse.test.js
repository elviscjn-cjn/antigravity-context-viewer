'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  CODE_COLLAPSE_STYLE_ID,
  CODE_COLLAPSE_BAR_ATTR,
  CODE_COLLAPSE_STATE_ATTR,
  CODE_COLLAPSE_USER_ATTR,
  DEFAULT_THRESHOLD_LINES,
  countCodeLines,
  extractCodeText,
  normalizePrefs,
  createCodeBlockCollapseController
} = require('../src/renderer/code-block-collapse');

function createMockElement(tagName, ownerDoc) {
  const attrs = new Map();
  const listeners = new Map();
  const el = {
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
    get nextElementSibling() {
      return this.nextSibling;
    },
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      attrs.set(key, val);
      if (key === 'id') this.id = val;
      if (key === 'class') this.className = val;
    },
    getAttribute(k) {
      return attrs.has(String(k)) ? attrs.get(String(k)) : null;
    },
    removeAttribute(k) {
      attrs.delete(String(k));
    },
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
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    click() {
      const fns = listeners.get('click') || [];
      for (const fn of fns) fn({ stopPropagation() {} });
    },
    closest(selector) {
      const parts = String(selector).split(',').map(s => s.trim());
      let cur = this;
      while (cur) {
        for (const p of parts) {
          if (p === '#ag-meter-root' && cur.id === 'ag-meter-root') return cur;
          if (p === '[contenteditable="true"]' && cur.getAttribute('contenteditable') === 'true') return cur;
          if (p === '[data-ag-code-collapse-ignore="true"]' && cur.getAttribute('data-ag-code-collapse-ignore') === 'true') return cur;
        }
        cur = cur.parentNode;
      }
      return null;
    },
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    },
    querySelectorAll(sel) {
      const out = [];
      const match = (node) => {
        if (sel === 'pre') return node.tagName === 'PRE';
        if (sel === 'code') return node.tagName === 'CODE';
        if (sel === '.code-line') return String(node.className || '').split(/\s+/).includes('code-line');
        if (sel === '.line-content') return String(node.className || '').split(/\s+/).includes('line-content');
        if (sel === '.ag-cc-meta') return node.className === 'ag-cc-meta';
        if (sel === 'button[data-ag-cc-action="toggle"]') {
          return node.tagName === 'BUTTON' && node.getAttribute('data-ag-cc-action') === 'toggle';
        }
        if (sel === 'button[data-ag-cc-action="copy"]') {
          return node.tagName === 'BUTTON' && node.getAttribute('data-ag-cc-action') === 'copy';
        }
        return false;
      };
      const walk = (node) => {
        for (const ch of node.children) {
          if (match(ch)) out.push(ch);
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
  const doc = {
    head: null,
    body: null,
    createElement(tag) {
      return createMockElement(tag, doc);
    },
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
    querySelectorAll(sel) {
      return doc.body ? doc.body.querySelectorAll(sel) : [];
    }
  };
  doc.head = createMockElement('head', doc);
  doc.body = createMockElement('body', doc);
  return doc;
}

function makeCodeBlock(doc, parent, lineCount) {
  const pre = doc.createElement('pre');
  const code = doc.createElement('code');
  const lines = [];
  for (let i = 1; i <= lineCount; i += 1) {
    lines.push(`Write-Output "line ${i}"`);
  }
  code.textContent = lines.join('\n') + '\n';
  pre.appendChild(code);
  parent.appendChild(pre);
  return pre;
}

test('default threshold is 12 lines and countCodeLines ignores single trailing newline', () => {
  assert.equal(DEFAULT_THRESHOLD_LINES, 12);
  assert.equal(normalizePrefs(null).thresholdLines, 12);
  const doc = createMockDocument();
  const pre12 = makeCodeBlock(doc, doc.body, 12);
  const pre13 = makeCodeBlock(doc, doc.body, 13);
  assert.equal(countCodeLines(pre12), 12);
  assert.equal(countCodeLines(pre13), 13);
});

test('auto-collapses blocks over 12 lines, keeps <=12 lines untouched, supports toggle/copy/i18n and dispose', async () => {
  const doc = createMockDocument();
  const chatWrap = doc.createElement('div');
  doc.body.appendChild(chatWrap);

  const shortPre = makeCodeBlock(doc, chatWrap, 12);
  const longPre = makeCodeBlock(doc, chatWrap, 18);

  const meterRoot = doc.createElement('div');
  meterRoot.id = 'ag-meter-root';
  doc.body.appendChild(meterRoot);
  const pluginInternalPre = makeCodeBlock(doc, meterRoot, 25);

  let copiedText = '';
  const ctrl = createCodeBlockCollapseController({
    document: doc,
    window: {},
    lang: 'zh-CN',
    prefs: { enabled: true },
    copyText: (txt) => {
      copiedText = txt;
      return true;
    }
  });

  ctrl.start();

  // <= 12 行不折叠，插件内部面板也不折叠
  assert.equal(shortPre.getAttribute(CODE_COLLAPSE_STATE_ATTR), null);
  assert.equal(pluginInternalPre.getAttribute(CODE_COLLAPSE_STATE_ATTR), null);

  // > 12 行自动折叠，底部挂载操作栏
  assert.equal(longPre.getAttribute(CODE_COLLAPSE_STATE_ATTR), 'true');
  const bar = longPre.nextElementSibling;
  assert.ok(bar);
  assert.equal(bar.getAttribute(CODE_COLLAPSE_BAR_ATTR), 'true');
  assert.ok(bar.querySelector('.ag-cc-meta').textContent.includes('18'));

  // 手动展开后，再次 scanOnce 尊重用户展开状态
  const toggleBtn = bar.querySelector('button[data-ag-cc-action="toggle"]');
  assert.equal(toggleBtn.textContent, '展开代码');
  toggleBtn.click();
  assert.equal(longPre.getAttribute(CODE_COLLAPSE_STATE_ATTR), 'false');
  assert.equal(longPre.getAttribute(CODE_COLLAPSE_USER_ATTR), 'expanded');
  assert.equal(toggleBtn.textContent, '收起代码');
  ctrl.scanOnce();
  assert.equal(longPre.getAttribute(CODE_COLLAPSE_STATE_ATTR), 'false');

  // 底部复制按钮生效
  const copyBtn = bar.querySelector('button[data-ag-cc-action="copy"]');
  copyBtn.click();
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(copiedText.includes('Write-Output "line 18"'));
  assert.equal(copyBtn.textContent, '已复制');

  // 英文切换生效
  ctrl.setLang('en');
  assert.equal(toggleBtn.textContent, 'Collapse');

  // dispose 清理全部注入节点与样式
  ctrl.dispose();
  assert.equal(doc.getElementById(CODE_COLLAPSE_STYLE_ID), null);
  assert.equal(longPre.getAttribute(CODE_COLLAPSE_STATE_ATTR), null);
  assert.equal(longPre.nextElementSibling, null);
});

test('supports Antigravity native .md-code-surface > .code-block > .code-line structure without newlines', () => {
  const doc = createMockDocument();
  const pre = doc.createElement('pre');
  const surface = doc.createElement('div');
  surface.className = 'md-code-surface';
  const header = doc.createElement('div');
  header.textContent = 'powershell';
  surface.appendChild(header);
  const block = doc.createElement('div');
  block.className = 'code-block';
  for (let i = 1; i <= 15; i += 1) {
    const line = doc.createElement('div');
    line.className = 'code-line';
    const content = doc.createElement('div');
    content.className = 'line-content';
    content.textContent = `echo "row ${i}"`;
    line.appendChild(content);
    block.appendChild(line);
  }
  surface.appendChild(block);
  pre.appendChild(surface);
  doc.body.appendChild(pre);

  assert.equal(countCodeLines(pre), 15);
  const extracted = extractCodeText(pre);
  assert.equal(extracted.split('\n').length, 15);
  assert.ok(!extracted.includes('powershell'), 'extracted code should not include header language label');
  assert.ok(extracted.startsWith('echo "row 1"\necho "row 2"'));

  const ctrl = createCodeBlockCollapseController({ document: doc, window: {}, lang: 'zh-CN', prefs: { enabled: true } });
  ctrl.start();
  assert.equal(pre.getAttribute(CODE_COLLAPSE_STATE_ATTR), 'true');
  assert.ok(pre.nextElementSibling && pre.nextElementSibling.getAttribute(CODE_COLLAPSE_BAR_ATTR) === 'true');
  ctrl.dispose();
});

test('built meter-renderer.js includes AGCodeBlockCollapse module', () => {
  const bundlePath = path.join(__dirname, '..', 'lib', 'meter-renderer.js');
  if (!fs.existsSync(bundlePath)) return;
  const content = fs.readFileSync(bundlePath, 'utf8');
  assert.ok(content.includes('AGCodeBlockCollapse'), 'meter-renderer.js should include AGCodeBlockCollapse');
  assert.ok(content.includes('DEFAULT_THRESHOLD_LINES = 12'), 'default threshold should be 12 lines');
});
