'use strict';

process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const workStepsMod = require('../src/renderer/work-steps-translator');

function createInstantDomHarness() {
  const observers = [];
  const docListeners = new Map();
  const winListeners = new Map();

  function matchSimpleSelector(el, rawSel) {
    if (!el || el.nodeType !== 1) return false;
    const s = String(rawSel || '').trim();
    if (!s) return false;
    if (s === '*') return true;
    if (s.startsWith('#')) return el.id === s.slice(1);
    if (s.startsWith('.')) return el.className.split(/\s+/).filter(Boolean).includes(s.slice(1));
    const attrRe = /^([a-zA-Z0-9_-]+)?\[([^\]=*^$]+)(?:([*^$]?=)"([^"]*)"(?:\s+i)?)?\]$/;
    const am = s.match(attrRe);
    if (am) {
      if (am[1] && el.tagName !== am[1].toUpperCase()) return false;
      const attrName = am[2].trim();
      const op = am[3];
      const expected = am[4] || '';
      const actual = el.getAttribute(attrName);
      if (!op) return actual !== null;
      if (actual === null) return false;
      const caseInsensitive = /\s+i\]$/.test(s);
      const lhs = caseInsensitive ? actual.toLowerCase() : actual;
      const rhs = caseInsensitive ? expected.toLowerCase() : expected;
      if (op === '=') return lhs === rhs;
      if (op === '*=') return lhs.includes(rhs);
      if (op === '^=') return lhs.startsWith(rhs);
      if (op === '$=') return lhs.endsWith(rhs);
      return false;
    }
    return el.tagName === s.toUpperCase();
  }

  class MockNode {
    constructor(nodeType, tagName, nodeValue = '') {
      this.nodeType = nodeType;
      this.tagName = tagName ? String(tagName).toUpperCase() : null;
      this.nodeValue = String(nodeValue ?? '');
      this.childNodes = [];
      this.children = [];
      this.parentElement = null;
      this.parentNode = null;
      this._attrs = new Map();
      this.isContentEditable = false;
      this.className = '';
      this.id = '';
      this.ownerDocument = null;
    }

    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === doc.body || cur === doc.documentElement) return true;
        cur = cur.parentNode;
      }
      return false;
    }

    get textContent() {
      if (this.nodeType === 3) return this.nodeValue;
      return this.childNodes.map((c) => c.textContent).join('');
    }

    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      this._attrs.set(key, val);
      if (key === 'id') this.id = val;
      if (key === 'class') this.className = val;
      if (key === 'contenteditable') this.isContentEditable = val === 'true';
    }

    getAttribute(k) {
      return this._attrs.has(String(k)) ? this._attrs.get(String(k)) : null;
    }

    hasAttribute(k) {
      return this._attrs.has(String(k));
    }

    appendChild(child) {
      if (child.parentNode && typeof child.parentNode.removeChild === 'function') {
        child.parentNode.removeChild(child);
      }
      child.parentNode = this;
      child.parentElement = this.nodeType === 1 ? this : null;
      child.ownerDocument = doc;
      this.childNodes.push(child);
      if (child.nodeType === 1) this.children.push(child);
      return child;
    }

    removeChild(child) {
      const idx = this.childNodes.indexOf(child);
      if (idx >= 0) this.childNodes.splice(idx, 1);
      const eIdx = this.children.indexOf(child);
      if (eIdx >= 0) this.children.splice(eIdx, 1);
      child.parentNode = null;
      child.parentElement = null;
      return child;
    }

    matches(selector) {
      return String(selector || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .some((part) => matchSimpleSelector(this, part));
    }

    closest(selector) {
      let cur = this.nodeType === 1 ? this : this.parentElement;
      while (cur) {
        if (cur.matches(selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
  }

  class MockMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this.active = false;
      observers.push(this);
    }
    observe() {
      this.active = true;
    }
    disconnect() {
      this.active = false;
    }
    emit(records) {
      if (this.active) this._cb(records);
    }
  }

  const doc = {
    hidden: false,
    visibilityState: 'visible',
    documentElement: null,
    body: null,
    createElement(tag) {
      const el = new MockNode(1, tag);
      el.ownerDocument = doc;
      return el;
    },
    createTextNode(text) {
      const tn = new MockNode(3, null, text);
      tn.ownerDocument = doc;
      return tn;
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    }
  };
  doc.documentElement = doc.createElement('html');
  doc.body = doc.createElement('body');
  doc.documentElement.appendChild(doc.body);

  const win = {
    document: doc,
    location: { href: 'https://antigravity.local/c/instant-timer-test', pathname: '/c/instant-timer-test' },
    MutationObserver: MockMutationObserver,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    }
  };

  function emitMutations(records) {
    for (const obs of observers) obs.emit(records);
  }

  return { doc, win, emitMutations, MockMutationObserver };
}

test('1. 静态契约：work-steps-translator.js 与编译产物包含思考计时 0ms 本地同步快路径', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'work-steps-translator.js'), 'utf8');
  const bundle = fs.readFileSync(path.join(ROOT, 'lib', 'meter-renderer.js'), 'utf8');
  for (const [label, code] of [['src/renderer/work-steps-translator.js', src], ['lib/meter-renderer.js', bundle]]) {
    assert.match(code, /function isInstantLocalText\s*\(/, `${label} 必须定义 isInstantLocalText`);
    assert.match(code, /function processInstantLocalSubtree\s*\(/, `${label} 必须定义 processInstantLocalSubtree`);
    assert.match(code, /INSTANT_LOCAL_SUBTREE_TEXT_CAP\s*=\s*64/, `${label} 必须限制同步子树扫描上限防止卡顿`);
  }
});

test('2. characterData 实时秒数跳变：Thinking for 1s~5s 与 Working/Worked 0ms 同步翻写，无 240ms 英文闪回', async () => {
  const { doc, win, emitMutations, MockMutationObserver } = createInstantDomHarness();
  const prevMO = global.MutationObserver;
  global.MutationObserver = MockMutationObserver;
  const conv = doc.createElement('div');
  conv.setAttribute('data-testid', 'agent-response');
  const trigger = doc.createElement('button');
  trigger.setAttribute('data-testid', 'thinking-collapsible-trigger');
  const labelSpan = doc.createElement('span');
  const textNode = doc.createTextNode('Thinking...');
  labelSpan.appendChild(textNode);
  trigger.appendChild(labelSpan);
  conv.appendChild(trigger);
  doc.body.appendChild(conv);

  const ctrl = workStepsMod.createWorkStepsTranslatorController({
    document: doc,
    window: win,
    enabled: true,
    forceActiveForTest: true,
    streamDebounceMs: 240
  });
  ctrl.start();

  try {
    assert.equal(textNode.nodeValue, '思考中...');

    const sequence = [
      ['Thinking for 1s', '思考中 1 秒'],
      ['Thinking for 2s', '思考中 2 秒'],
      ['Thinking for 3s', '思考中 3 秒'],
      ['Thinking for 5s', '思考中 5 秒'],
      ['Thought for 5s', '已思考 5 秒'],
      ['Working...', '工作中...'],
      ['Worked for 4s', '已工作 4 秒']
    ];
    for (const [raw, expected] of sequence) {
      textNode.nodeValue = raw;
      emitMutations([{ type: 'characterData', target: textNode }]);
      // 必须在 MutationObserver 回调返回时同步完成，无需等待 240ms 防抖
      assert.equal(textNode.nodeValue, expected, `characterData("${raw}") 应 0ms 同步译为 "${expected}"`);
    }

    // 等待超过 240ms，确认无残留防抖定时器覆写漂移
    await new Promise((r) => setTimeout(r, 280));
    assert.equal(textNode.nodeValue, '已工作 4 秒', '280ms 后不应发生旧计时器漂移');
  } finally {
    ctrl.dispose();
    global.MutationObserver = prevMO;
  }
});

test('3. childList 动态挂载与安全边界：新增思考触发器 0ms 翻写，隐藏态与代码块严格跳过', () => {
  const { doc, win, emitMutations, MockMutationObserver } = createInstantDomHarness();
  const prevMO = global.MutationObserver;
  global.MutationObserver = MockMutationObserver;
  const conv = doc.createElement('div');
  conv.setAttribute('data-testid', 'agent-response');
  doc.body.appendChild(conv);

  const ctrl = workStepsMod.createWorkStepsTranslatorController({
    document: doc,
    window: win,
    enabled: true,
    forceActiveForTest: true,
    streamDebounceMs: 240
  });
  ctrl.start();

  try {
    // 新增包含思考标题的元素节点 -> 0ms 同步翻写
    const trigger = doc.createElement('button');
    trigger.setAttribute('data-testid', 'thinking-collapsible-trigger');
    const tn = doc.createTextNode('Thinking for 2s');
    trigger.appendChild(tn);
    conv.appendChild(trigger);
    emitMutations([{ type: 'childList', target: conv, addedNodes: [trigger] }]);
    assert.equal(tn.nodeValue, '思考中 2 秒', 'childList 新增思考触发器应 0ms 同步翻写');

    // 代码块内即使文本匹配 Thinking for 3s 也绝不翻译
    const codeEl = doc.createElement('code');
    const codeText = doc.createTextNode('Thinking for 3s');
    codeEl.appendChild(codeText);
    conv.appendChild(codeEl);
    emitMutations([{ type: 'childList', target: conv, addedNodes: [codeEl] }]);
    assert.equal(codeText.nodeValue, 'Thinking for 3s', '<code> 内文本不得被误翻');

    // 文档隐藏态下跳过同步改写，遵守后台静默约定
    doc.hidden = true;
    doc.visibilityState = 'hidden';
    tn.nodeValue = 'Thinking for 9s';
    emitMutations([{ type: 'characterData', target: tn }]);
    assert.equal(tn.nodeValue, 'Thinking for 9s', 'document.hidden 为 true 时应跳过改写');
  } finally {
    ctrl.dispose();
    global.MutationObserver = prevMO;
  }
});
