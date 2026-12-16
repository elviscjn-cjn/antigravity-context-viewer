'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createElement(doc, tag) {
  const el = {
    tagName: String(tag || '').toUpperCase(),
    ownerDocument: doc,
    nodeType: 1,
    children: [],
    get childNodes() { return this.children; },
    get firstChild() { return this.children[0] || null; },
    style: { setProperty() {}, removeProperty() {}, getPropertyValue() { return ''; } },
    classList: {
      _s: new Set(),
      add(c) { this._s.add(c); },
      remove(c) { this._s.delete(c); },
      toggle(c, force) {
        if (force === undefined) return this._s.has(c) ? (this._s.delete(c), false) : (this._s.add(c), true);
        if (force) this._s.add(c); else this._s.delete(c);
        return Boolean(force);
      },
      contains(c) { return this._s.has(c); }
    },
    _attrs: new Map(),
    _listeners: new Map(),
    textContent: '',
    title: '',
    className: '',
    hidden: false,
    disabled: false,
    isConnected: true,
    scrollTop: 0,
    scrollHeight: 0,
    clientHeight: 0,
    clientWidth: 0,
    setAttribute(k, v) { this._attrs.set(k, String(v)); },
    getAttribute(k) { return this._attrs.has(k) ? this._attrs.get(k) : null; },
    removeAttribute(k) { this._attrs.delete(k); },
    appendChild(child) {
      if (!child) return child;
      if (child.nodeType === 11) {
        for (const kid of child.children) this.appendChild(kid);
        child.children = [];
        return child;
      }
      this.children.push(child);
      child.parentNode = this;
      return child;
    },
    append(...kids) { for (const k of kids) this.appendChild(k); },
    replaceChildren(...kids) { this.children = []; for (const k of kids) this.appendChild(k); },
    remove() {},
    addEventListener(type, cb) {
      const arr = this._listeners.get(type) || [];
      arr.push(cb);
      this._listeners.set(type, arr);
    },
    removeEventListener() {},
    dispatch(type, ev = {}) {
      for (const cb of (this._listeners.get(type) || [])) cb({ target: this, preventDefault() {}, stopPropagation() {}, ...ev });
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    getRootNode() { return doc; },
    cloneNode(deep) {
      const copy = createElement(doc, this.tagName);
      copy.className = this.className;
      copy.textContent = this.textContent;
      copy.title = this.title;
      for (const [k, v] of this._attrs) copy._attrs.set(k, v);
      for (const c of this.classList._s) copy.classList.add(c);
      if (deep) for (const kid of this.children) copy.appendChild(kid && kid.cloneNode ? kid.cloneNode(true) : kid);
      return copy;
    }
  };
  return el;
}

function makeDomShim() {
  const doc = { nodeType: 9 };
  doc.createElement = (tag) => createElement(doc, tag);
  doc.createElementNS = (_ns, tag) => createElement(doc, tag);
  doc.createDocumentFragment = () => { const f = createElement(doc, 'fragment'); f.nodeType = 11; return f; };
  doc.getElementById = () => null;
  doc.querySelector = () => null;
  doc.createTextNode = (text) => ({ nodeType: 3, textContent: String(text) });
  doc.head = createElement(doc, 'head');
  doc.body = createElement(doc, 'body');
  doc.defaultView = null;
  return doc;
}

function walk(root, visit) {
  for (const child of root.children || []) {
    if (!child || child.nodeType === 3) continue;
    visit(child);
    walk(child, visit);
  }
}

function loadTraceSandbox() {
  const doc = makeDomShim();
  const sandbox = { console, setTimeout, clearTimeout, document: doc };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const src = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/execution-trace.js'), 'utf8');
  vm.runInContext(src, sandbox);
  return { doc, sandbox };
}

function traceData() {
  return {
    executionTrace: {
      totalSpanSec: 12,
      nodes: [
        { id: 'n1', lane: 'input', category: 'user', label: 'user', startMs: 1700000000000, endMs: 1700000002000, durationSec: 2, tokens: 1000, inputTokens: 1000, outputTokens: 0, status: 'ok', turnIndex: 1, stepIndex: 1, agentRole: 'main' },
        { id: 'n2', lane: 'model', category: 'assistant', label: 'Gemini 4 Argon', startMs: 1700000003000, endMs: 1700000009000, durationSec: 6, inputTokens: 4000, cacheReadTokens: 2000, outputTokens: 800, status: 'ok', turnIndex: 1, stepIndex: 2, agentRole: 'main' },
        { id: 'n3', lane: 'tool', category: 'tool', label: 'read_file', startMs: 1700000010000, endMs: 1700000011500, durationSec: 1.5, status: 'error', turnIndex: 1, stepIndex: 3, agentRole: 'main' }
      ]
    },
    contextChangeEvents: [
      { type: 'compact', timestamp: 1700000006000, stepIndex: 2 },
      { type: 'inject', timestamp: 1700000007000, stepIndex: 2 }
    ]
  };
}

test('轨迹 Tab：压缩里程碑标线与悬浮卡含输入缓存输出', () => {
  const { doc, sandbox } = loadTraceSandbox();
  const container = doc.createElement('div');
  doc.body.appendChild(container);
  const handle = sandbox.renderExecutionTraceInto(container, traceData(), { lang: 'zh-CN', active: true, initialMode: 'duration' });
  assert.ok(handle, '渲染句柄存在');

  const milestoneEls = [];
  walk(container, (el) => {
    if (el.getAttribute('data-om-trace-milestone') === 'compact') milestoneEls.push(el);
  });
  assert.equal(milestoneEls.length, 2, '压缩事件画一条竖线加一个圆点');
  assert.deepEqual(milestoneEls.map(el => el.tagName).sort(), ['CIRCLE', 'LINE']);
  assert.equal(milestoneEls[0].getAttribute('stroke') || milestoneEls[1].getAttribute('stroke'), 'var(--ag-viz-tool-mid, #BF8128)');

  const rects = [];
  walk(container, (el) => { if (el.getAttribute('data-om-node-id') === 'n2') rects.push(el); });
  assert.equal(rects.length, 1, '存在模型节点泳道矩形');
  const titleEl = (rects[0].children || []).find(c => c.tagName === 'TITLE');
  assert.ok(titleEl, '矩形带原生 title');
  assert.match(titleEl.textContent, /Gemini 4 Argon/);
  assert.match(titleEl.textContent, /Token 输入\/缓存\/输出 4\.0k\/2\.0k\/800/);

  const tips = [];
  walk(container, (el) => { if (String(el.className || '') === 'om-trace-hover-tip') tips.push(el); });
  assert.equal(tips.length, 1, '悬浮卡容器唯一');
  rects[0].dispatch('mouseenter');
  assert.equal(tips[0].hidden, false, '悬浮后显示');
  assert.match(tips[0].textContent, /4\.0k\/2\.0k\/800/);
  rects[0].dispatch('mouseleave');
  assert.equal(tips[0].hidden, true, '移出后隐藏');

  const errorRects = [];
  walk(container, (el) => { if (el.getAttribute('data-om-node-id') === 'n3') errorRects.push(el); });
  const errTitle = (errorRects[0].children || []).find(c => c.tagName === 'TITLE');
  assert.match(errTitle.textContent, /状态 error/);

  const plain = doc.createElement('div');
  doc.body.appendChild(plain);
  sandbox.renderExecutionTraceInto(plain, { executionTrace: { nodes: traceData().executionTrace.nodes.slice(0, 1), totalSpanSec: 2 }, contextChangeEvents: [] }, { lang: 'zh-CN', initialMode: 'duration' });
  let noMilestone = 0;
  walk(plain, (el) => { if (el.getAttribute('data-om-trace-milestone')) noMilestone += 1; });
  assert.equal(noMilestone, 0, '无压缩事件时不画标线');
});

function findAll(root, pred) { const out = []; walk(root, (el) => { if (pred(el)) out.push(el); }); return out; }

test('轨迹 Tab：泳道拖选时间区间——区间外变淡、列表与计数只含区间内、可清除、小位移不算拖选', () => {
  const { doc, sandbox } = loadTraceSandbox();
  const container = doc.createElement('div');
  doc.body.appendChild(container);
  sandbox.renderExecutionTraceInto(container, traceData(), { lang: 'zh-CN', active: true, initialMode: 'duration' });
  const svg = findAll(container, (el) => String(el.getAttribute('class') || '') === 'om-trace-swimlane-svg')[0];
  assert.ok(svg, '泳道 svg 存在');
  svg.getBoundingClientRect = () => ({ left: 0, width: 920 });
  svg.setPointerCapture = () => {};
  svg.releasePointerCapture = () => {};
  const count = () => findAll(container, (el) => String(el.className || '') === 'om-trace-count')[0].textContent;
  const chip = () => findAll(container, (el) => el.getAttribute('data-om-trace-range-chip') === 'true')[0];
  const clearBtn = () => findAll(container, (el) => el.getAttribute('data-om-trace-range-clear') === 'true')[0];
  const overlay = () => findAll(container, (el) => el.getAttribute('data-om-trace-range-overlay') === 'true');
  const dimmed = () => findAll(container, (el) => el.getAttribute('data-om-trace-out-of-range') === 'true').map((el) => el.getAttribute('data-om-node-id')).sort();
  assert.match(count(), /^3 \/ 3/);
  assert.equal(chip().hidden, true);
  assert.equal(overlay().length, 0);

  // 小位移（2px）不算拖选
  svg.dispatch('pointerdown', { clientX: 300, button: 0, pointerId: 1 });
  svg.dispatch('pointermove', { clientX: 302, pointerId: 1 });
  svg.dispatch('pointerup', { clientX: 302, pointerId: 1 });
  assert.match(count(), /^3 \/ 3/, '小位移不改变筛选');

  // 拖选 ratio 0.2~0.8（x = 44 + r * 868）：只覆盖 n2
  svg.dispatch('pointerdown', { clientX: 217.6, button: 0, pointerId: 1 });
  svg.dispatch('pointermove', { clientX: 500, pointerId: 1 });
  svg.dispatch('pointermove', { clientX: 738.4, pointerId: 1 });
  svg.dispatch('pointerup', { clientX: 738.4, pointerId: 1 });
  assert.match(count(), /^1 \/ 3/, '计数只含区间内节点');
  assert.equal(overlay().length, 1, '画出选区覆盖层');
  assert.deepEqual(dimmed(), ['n1', 'n3'], '区间外节点变淡');
  assert.equal(chip().hidden, false);
  assert.match(chip().textContent, /^区间 /);
  assert.equal(clearBtn().hidden, false);
  assert.equal(clearBtn().textContent, '清除区间');

  // 拖选结束后紧随的 click 不得选中节点（吞掉）
  const n2 = findAll(container, (el) => el.getAttribute('data-om-node-id') === 'n2')[0];
  n2.dispatch('click');
  const rows = findAll(container, (el) => el.getAttribute('data-om-trace-row') != null);
  assert.ok(rows.every((r) => r.getAttribute('data-om-trace-row') === 'n2'), '列表只剩区间内的行');

  // 清除
  clearBtn().dispatch('click');
  assert.match(count(), /^3 \/ 3/);
  assert.equal(overlay().length, 0);
  assert.equal(chip().hidden, true);

  // Esc 清除（泳道容器）
  svg.dispatch('pointerdown', { clientX: 217.6, button: 0, pointerId: 1 });
  svg.dispatch('pointermove', { clientX: 738.4, pointerId: 1 });
  svg.dispatch('pointerup', { clientX: 738.4, pointerId: 1 });
  assert.match(count(), /^1 \/ 3/);
  const swimWrap = findAll(container, (el) => el.getAttribute('data-om-trace-swimlane') === 'true')[0];
  swimWrap.dispatch('keydown', { key: 'Escape' });
  assert.match(count(), /^3 \/ 3/, 'Esc 清除区间');
});

test('轨迹区间纯函数：三种模式的节点横向占位与重叠判定', () => {
  const { sandbox } = loadTraceSandbox();
  const n = { startOffsetSec: 3, durationSec: 6, turnIndex: 2 };
  const [a, b] = sandbox.omTraceNodeRatioSpan(n, 0, 3, 4, 12, 'duration');
  assert.equal(a, 0.25);
  assert.equal(b, 0.75);
  assert.deepEqual(Array.from(sandbox.omTraceNodeRatioSpan(n, 1, 4, 4, 12, 'call')), [0.25, 0.5]);
  assert.deepEqual(Array.from(sandbox.omTraceNodeRatioSpan(n, 0, 4, 4, 12, 'turn')), [0.25, 0.5]);
  assert.equal(sandbox.omTraceNodeInRange([0.25, 0.75], null), true);
  assert.equal(sandbox.omTraceNodeInRange([0.25, 0.75], { r0: 0.8, r1: 0.9 }), false);
  assert.equal(sandbox.omTraceNodeInRange([0.25, 0.75], { r0: 0.9, r1: 0.7 }), true, '区间端点顺序无关，边界重叠算在内');
});
