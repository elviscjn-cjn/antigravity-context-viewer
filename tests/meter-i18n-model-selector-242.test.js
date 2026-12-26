'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT_DIR = path.resolve(__dirname, '..');

function makeDomNode(tag, opts = {}) {
  const attrs = new Map(Object.entries(opts.attrs || {}));
  const el = {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    id: opts.id || '',
    className: opts.className || '',
    isContentEditable: Boolean(opts.isContentEditable),
    parentElement: null,
    parentNode: null,
    firstChild: null,
    lastChild: null,
    nextSibling: null,
    previousSibling: null,
    childNodes: [],
    children: [],
    style: {},
    hasAttribute: (k) => attrs.has(k),
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    setAttribute: (k, v) => attrs.set(k, String(v)),
    querySelector: () => null,
    querySelectorAll: () => [],
    get textContent() {
      return this.childNodes.map((n) => (n.nodeType === 3 ? n.nodeValue : n.textContent)).join('');
    },
    closest(selList) {
      const sels = String(selList || '').split(',').map((s) => s.trim()).filter(Boolean);
      let cur = this;
      while (cur && cur.nodeType === 1) {
        for (const s of sels) {
          if (s.startsWith('#') && cur.id === s.slice(1)) return cur;
          if (s.startsWith('.') && (cur.className || '').split(/\s+/).includes(s.slice(1))) return cur;
          const mAttr = s.match(/^([a-z]+)?\[([^=\]]+)(?:="([^"]*)")?\]$/i);
          if (mAttr) {
            const [, tg, at, vl] = mAttr;
            if ((!tg || cur.tagName === tg.toUpperCase()) && cur.hasAttribute(at)) {
              if (vl === undefined || cur.getAttribute(at) === vl) return cur;
            }
            continue;
          }
          if (/^[a-z]+$/i.test(s) && cur.tagName === s.toUpperCase()) return cur;
        }
        cur = cur.parentElement;
      }
      return null;
    }
  };
  return el;
}

function appendChild(parent, child) {
  child.parentElement = parent;
  child.parentNode = parent;
  child.previousSibling = parent.lastChild;
  child.nextSibling = null;
  if (parent.lastChild) parent.lastChild.nextSibling = child;
  else parent.firstChild = child;
  parent.lastChild = child;
  parent.childNodes.push(child);
  if (child.nodeType === 1) parent.children.push(child);
  return child;
}

function makeText(val) {
  return {
    nodeType: 3,
    nodeValue: val,
    parentElement: null,
    parentNode: null,
    previousSibling: null,
    nextSibling: null,
    get textContent() { return this.nodeValue; }
  };
}

test('1. 双份运行时逐字节同步：i18n/i18n-runtime.js 与 src/i18n/i18n-runtime.js 均包含 2.42+ 模型选择器边界', () => {
  const rootRt = fs.readFileSync(path.join(ROOT_DIR, 'i18n', 'i18n-runtime.js'), 'utf8');
  const srcRt = fs.readFileSync(path.join(ROOT_DIR, 'src', 'i18n', 'i18n-runtime.js'), 'utf8');
  assert.equal(rootRt, srcRt, 'i18n/i18n-runtime.js 与 src/i18n/i18n-runtime.js 必须逐字节一致');
  for (const tid of ['model-selector-effort-group-row', 'model-selector-orchestrator', 'model-selector-orchestrator-model']) {
    assert.ok(rootRt.includes(tid), `i18n-runtime.js 必须识别 ${tid}`);
  }
});

test('2. Antigravity 2.42+ 模型选择器边界：effort-group-row 与 orchestrator 统一走 MODEL_EFFORT_ZH_MAP，不再掉入全局 exactDict 产生术语分裂', () => {
  const dict = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'i18n', 'zh-CN.json'), 'utf8'));
  const rtSrc = fs.readFileSync(path.join(ROOT_DIR, 'i18n', 'i18n-runtime.js'), 'utf8');

  const body = makeDomNode('body');
  const fakeDoc = {
    body,
    documentElement: body,
    readyState: 'complete',
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {}
  };
  const sb = {
    window: null,
    document: fakeDoc,
    NodeFilter: { SHOW_TEXT: 4, SHOW_ELEMENT: 1 },
    MutationObserver: class { observe() {} disconnect() {} },
    setTimeout: () => 0,
    clearTimeout: () => {},
    console
  };
  sb.window = sb;
  sb.globalThis = sb;
  sb.__AGY_I18N_CONFIG__ = { enabled: true, language: 'zh-CN', brandTitle: 'english' };
  sb.__AGY_I18N_DATA__ = dict;
  vm.runInNewContext(rtSrc, sb);

  const panel = appendChild(body, makeDomNode('div', { attrs: { 'data-testid': 'model-selector-panel' } }));
  const panelHeader = appendChild(panel, makeDomNode('div'));
  appendChild(panelHeader, makeText('Settings'));

  const effortRow = appendChild(panel, makeDomNode('div', { attrs: { 'data-testid': 'model-selector-effort-group-row' } }));
  const modelName = appendChild(effortRow, makeDomNode('span'));
  appendChild(modelName, makeText('Gemini Neon'));
  const effortHigh = appendChild(effortRow, makeDomNode('span'));
  appendChild(effortHigh, makeText('High'));
  const effortLow = appendChild(effortRow, makeDomNode('span'));
  appendChild(effortLow, makeText('Low'));
  const effortMedium = appendChild(effortRow, makeDomNode('span'));
  appendChild(effortMedium, makeText('Medium'));

  const orchBox = appendChild(panel, makeDomNode('div', { attrs: { 'data-testid': 'model-selector-orchestrator' } }));
  const orchTitle = appendChild(orchBox, makeDomNode('span'));
  appendChild(orchTitle, makeText('Settings'));
  const orchModel = appendChild(orchBox, makeDomNode('div', { attrs: { 'data-testid': 'model-selector-orchestrator-model' } }));
  const orchModelVal = appendChild(orchModel, makeDomNode('span'));
  appendChild(orchModelVal, makeText('Gemini Neon High'));

  sb.__AGY_RUN_FULL_SCAN__();

  assert.equal(panelHeader.textContent, '设置', '面板非模型边界文案应正常翻译');
  assert.equal(modelName.textContent, 'Gemini Neon', 'effort-group-row 内模型名不得被误译');
  assert.equal(effortHigh.textContent, '高思考', 'effort-group-row 内 High 应统一走 MODEL_EFFORT_ZH_MAP（高思考）而非全局 exactDict（高）');
  assert.equal(effortLow.textContent, '低思考', 'effort-group-row 内 Low 应统一走 MODEL_EFFORT_ZH_MAP（低思考）而非全局 exactDict（低）');
  assert.equal(effortMedium.textContent, '中等', 'effort-group-row 内 Medium 应统一走 MODEL_EFFORT_ZH_MAP（中等）');
  assert.equal(orchTitle.textContent, 'Settings', 'orchestrator 边界内普通文本不被全局 exactDict 误译');
  assert.equal(orchModelVal.textContent, 'Gemini Neon 高思考', 'orchestrator-model 尾部推理档位应统一走 MODEL_EFFORT_ZH_MAP');
});
