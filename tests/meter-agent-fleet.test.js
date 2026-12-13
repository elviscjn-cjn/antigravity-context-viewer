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

function textOf(node) {
  if (!node) return '';
  if (node.nodeType === 3) return String(node.textContent || '');
  if (node.textContent) return String(node.textContent);
  return (node.children || []).map(textOf).join('');
}

function loadCollabSandbox() {
  const doc = makeDomShim();
  const sandbox = { console, setTimeout, clearTimeout, document: doc };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const src = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/agent-collab-hub.js'), 'utf8');
  vm.runInContext(src, sandbox);
  return { doc, sandbox };
}

function fleetData() {
  return {
    sessionTitle: 'Fleet Session',
    latest: { actual: 32000, budget: 64000 },
    timeline: {
      turns: [],
      sessionTokenTotals: { inputTokens: 20000, cacheReadTokens: 8000, outputTokens: 4000, totalTokens: 32000 }
    },
    agentCollabHub: {
      mainAgent: {
        title: 'Main Runner',
        modelLabel: 'Gemini 4 Argon',
        models: ['Gemini 4 Argon'],
        modelBreakdown: [{ modelLabel: 'Gemini 4 Argon', callCount: 4, totalTokens: 20000 }],
        avgStreamTps: 41.5,
        totalTokens: 20000,
        inputTokens: 12000,
        cacheReadTokens: 5000,
        outputTokens: 3000,
        callCount: 4,
        durationSec: 32.5,
        status: 'completed'
      },
      subagents: [
        {
          childCid: 'sub-aaa',
          role: 'Code Explorer',
          type: 'research',
          title: 'Code Explorer',
          modelLabel: 'Gemini 4 Neon',
          models: ['Gemini 4 Neon'],
          modelBreakdown: [{ modelLabel: 'Gemini 4 Neon', callCount: 2, totalTokens: 9000 }],
          avgStreamTps: 28.4,
          totalTokens: 9000,
          inputTokens: 5000,
          cacheReadTokens: 3000,
          outputTokens: 1000,
          callCount: 2,
          durationSec: 18.2,
          parentStepIndex: 7,
          contextPct: 22.5,
          confidence: 'verified',
          status: 'completed'
        },
        {
          childCid: 'sub-bbb',
          role: 'Test Runner',
          type: 'execution',
          title: 'Test Runner',
          modelLabel: 'Claude Sonnet 5',
          modelBreakdown: [],
          totalTokens: 3000,
          inputTokens: 2000,
          cacheReadTokens: 500,
          outputTokens: 500,
          callCount: 1,
          durationSec: 6.4,
          parentStepIndex: 9,
          status: 'failed'
        }
      ],
      delegatedTasks: [],
      interactionReceipts: [],
      collaborationTimeline: [
        { stepIndex: 7, timestamp: 1700000000000, kind: 'subagent_call', role: 'Code Explorer', agentId: 'sub-aaa', totalTokens: 9000, status: 'completed', detail: 'research' },
        { stepIndex: 9, timestamp: 1700000005000, kind: 'subagent_call', role: 'Test Runner', agentId: 'sub-bbb', totalTokens: 3000, status: 'failed', detail: 'execution' }
      ]
    }
  };
}

test('编队 Tab：拓扑图主从节点、点击联动检查器与关闭', () => {
  const { doc, sandbox } = loadCollabSandbox();
  const container = doc.createElement('div');
  doc.body.appendChild(container);
  const handle = sandbox.renderAgentCollabInto(container, fleetData(), { lang: 'zh-CN', active: true });
  assert.ok(handle, '渲染句柄存在');

  const graph = [];
  walk(container, (el) => { if (el.getAttribute('data-om-collab-graph') === 'true') graph.push(el); });
  assert.equal(graph.length, 1, '拓扑图存在');

  const rootChip = [];
  walk(container, (el) => { if (el.getAttribute('data-om-graph-node') === 'main') rootChip.push(el); });
  assert.equal(rootChip.length, 1);
  assert.match(textOf(rootChip[0]), /Fleet Session/);

  const chips = [];
  walk(container, (el) => {
    const node = el.getAttribute('data-om-graph-node');
    if (node && node !== 'main') chips.push(el);
  });
  assert.equal(chips.length, 2, '两个子代理各一个拓扑节点');
  assert.match(textOf(chips[0]), /Code Explorer/);
  assert.match(textOf(chips[0]), /9\.0k tok/);

  let inspector = [];
  walk(container, (el) => { if (el.getAttribute('data-om-collab-inspector')) inspector.push(el); });
  assert.equal(inspector.length, 0, '未选中时不渲染检查器');

  chips[0].dispatch('click');
  inspector = [];
  walk(container, (el) => { if (el.getAttribute('data-om-collab-inspector')) inspector.push(el); });
  assert.equal(inspector.length, 1, '选中子代理后出现检查器');
  assert.equal(inspector[0].getAttribute('data-om-collab-inspector'), 'sub-aaa');
  const cells = [];
  walk(inspector[0], (el) => { if (String(el.className || '').includes('om-collab-insp-cell')) cells.push(el); });
  assert.equal(cells.length, 6, '六项指标格');
  const cellText = cells.map(textOf).join(' | ');
  assert.match(cellText, /调用/);
  assert.match(cellText, /18s/);
  assert.match(cellText, /28\.4/);
  assert.match(cellText, /22\.5%/);
  assert.match(cellText, /verified/);
  assert.match(cellText, /S7/);
  const modelRows = [];
  walk(inspector[0], (el) => { if (String(el.className || '').trim() === 'om-collab-insp-model') modelRows.push(el); });
  assert.equal(modelRows.length, 1, '模型明细一行');
  assert.match(textOf(modelRows[0]), /Gemini 4 Neon/);
  assert.match(textOf(modelRows[0]), /9\.0k tok/);

  const closeBtn = [];
  walk(inspector[0], (el) => { if (el.getAttribute('data-om-collab-inspector-close') === 'true') closeBtn.push(el); });
  assert.equal(closeBtn.length, 1);
  closeBtn[0].dispatch('click');
  inspector = [];
  walk(container, (el) => { if (el.getAttribute('data-om-collab-inspector')) inspector.push(el); });
  assert.equal(inspector.length, 0, '关闭后检查器消失');

  const empty = doc.createElement('div');
  doc.body.appendChild(empty);
  sandbox.renderAgentCollabInto(empty, {
    sessionTitle: 'Solo',
    latest: { actual: 1000, budget: 20000 },
    timeline: { turns: [] },
    agentCollabHub: { mainAgent: { title: 'Solo Main', totalTokens: 1000, inputTokens: 900, cacheReadTokens: 50, outputTokens: 50 }, subagents: [] }
  }, { lang: 'zh-CN' });
  let graphInEmpty = 0;
  walk(empty, (el) => { if (el.getAttribute('data-om-collab-graph') === 'true') graphInEmpty += 1; });
  assert.equal(graphInEmpty, 1, '无子代理也保留主节点拓扑');
  let chipsInEmpty = 0;
  walk(empty, (el) => { const n = el.getAttribute('data-om-graph-node'); if (n && n !== 'main') chipsInEmpty += 1; });
  assert.equal(chipsInEmpty, 0);
});
