'use strict';
/**
 * 战区 W3-B 专项回归测试 (tests/meter-wave3b-subwidgets-perf-motion.test.js)
 *
 * 覆盖：
 * 1. kernel-xray / execution-trace / agent-collab-hub / context-inspector 相同快照重复渲染零 DOM 重建（保留展开态、滚动条与焦点）
 * 2. 超长执行轨迹（240 步）防同步回流缓存 rect、ResizeObserver 与 pointermove rAF 帧合并
 * 3. 0 步骤空闲态、缺失/反转时间戳、负耗时、NaN/Infinity 与超长工具参数/路径边缘态加固
 * 4. document.visibilityState === 'hidden' 后台隐藏态动画挂起、定时器暂停与恢复，以及 dispose/cleanup 零泄漏
 * 5. 四模块静态样式红线校验：font-weight <= 500、prefers-reduced-motion: reduce、GPU 合成层过渡、无禁用词与亮紫硬编码
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const TARGET_FILES = [
  'src/renderer/kernel-xray.js',
  'src/renderer/execution-trace.js',
  'src/renderer/agent-collab-hub.js',
  'src/renderer/context-inspector.js'
];

const kernelXray = require('../src/renderer/kernel-xray.js');

function createRichMockDom() {
  class MockClassList {
    constructor(el) { this._el = el; this._set = new Set(); }
    add(...cls) { cls.forEach((c) => { if (c) this._set.add(c); }); this._sync(); }
    remove(...cls) { cls.forEach((c) => this._set.delete(c)); this._sync(); }
    toggle(c, force) {
      const on = force !== undefined ? Boolean(force) : !this._set.has(c);
      if (on) this._set.add(c); else this._set.delete(c);
      this._sync();
      return on;
    }
    contains(c) { return this._set.has(c); }
    _sync() { this._el._className = [...this._set].join(' '); }
    _fromStr(s) { this._set = new Set(String(s || '').split(/\s+/).filter(Boolean)); }
  }

  class MockEl {
    constructor(tag, doc) {
      this.tagName = String(tag || 'DIV').toUpperCase();
      this.ownerDocument = doc;
      this.nodeType = 1;
      this.parentElement = null;
      this.parentNode = null;
      this.children = [];
      this._attrs = new Map();
      this._listeners = new Map();
      this._className = '';
      this.classList = new MockClassList(this);
      this.style = {
        _props: new Map(),
        setProperty(k, v) { this._props.set(k, String(v)); },
        removeProperty(k) { this._props.delete(k); },
        getPropertyValue(k) { return this._props.get(k) || ''; }
      };
      this._textContent = '';
      this.title = '';
      this.hidden = false;
      this.disabled = false;
      this.tabIndex = -1;
      this.value = '';
      this.scrollTop = 0;
      this.scrollLeft = 0;
      this.clientHeight = 520;
      this.clientWidth = 760;
      this.offsetWidth = 88;
      this.offsetLeft = 2;
      this._rectCalls = 0;
    }
    get childNodes() { return this.children; }
    get firstChild() { return this.children[0] || null; }
    get nextSibling() {
      const p = this.parentElement || this.parentNode;
      if (!p) return null;
      const idx = p.children.indexOf(this);
      return idx >= 0 && idx + 1 < p.children.length ? p.children[idx + 1] : null;
    }
    get id() { return this._attrs.get('id') || ''; }
    set id(v) { this._attrs.set('id', String(v || '')); }
    get className() { return this._className; }
    set className(v) { this._className = String(v || ''); this.classList._fromStr(v); }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.body || cur === this.ownerDocument.head) return true;
        cur = cur.parentElement || cur.parentNode;
      }
      return false;
    }
    get textContent() {
      if (!this.children.length) return this._textContent;
      return this.children.map((c) => c.textContent ?? c.nodeValue ?? '').join('');
    }
    set textContent(v) {
      this.children = [];
      this._textContent = String(v ?? '');
    }
    setAttribute(k, v) {
      this._attrs.set(k, String(v));
      if (k === 'class') this.className = String(v);
    }
    getAttribute(k) { return this._attrs.has(k) ? this._attrs.get(k) : null; }
    hasAttribute(k) { return this._attrs.has(k); }
    removeAttribute(k) { this._attrs.delete(k); }
    getRootNode() { return this.ownerDocument; }
    getBoundingClientRect() {
      this._rectCalls += 1;
      return { left: 0, top: 0, width: 920, height: 58 };
    }
    setPointerCapture() {}
    releasePointerCapture() {}
    focus() { this.ownerDocument.activeElement = this; }
    scrollIntoView() {}
    appendChild(child) {
      if (!child) return child;
      if (child.nodeType === 11) {
        for (const c of child.children.slice()) this.appendChild(c);
        child.children = [];
        return child;
      }
      if (child.parentElement) {
        const idx = child.parentElement.children.indexOf(child);
        if (idx >= 0) child.parentElement.children.splice(idx, 1);
      }
      child.parentElement = this;
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    append(...kids) { for (const k of kids) this.appendChild(k); }
    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      if (child.parentElement) {
        const idx = child.parentElement.children.indexOf(child);
        if (idx >= 0) child.parentElement.children.splice(idx, 1);
      }
      const pos = this.children.indexOf(ref);
      child.parentElement = this;
      child.parentNode = this;
      if (pos >= 0) this.children.splice(pos, 0, child);
      else this.children.push(child);
      return child;
    }
    replaceChildren(...kids) {
      for (const c of this.children) { c.parentElement = null; c.parentNode = null; }
      this.children = [];
      for (const k of kids) this.appendChild(k);
    }
    remove() {
      const p = this.parentElement || this.parentNode;
      if (!p) return;
      const idx = p.children.indexOf(this);
      if (idx >= 0) p.children.splice(idx, 1);
      this.parentElement = null;
      this.parentNode = null;
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement || cur.parentNode;
      }
      return false;
    }
    matches(sel) {
      const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
      return parts.some((p) => {
        if (p.startsWith('#')) return this.id === p.slice(1);
        if (p.startsWith('.')) {
          const classes = p.slice(1).split('.').filter(Boolean);
          return classes.length > 0 && classes.every((c) => this.classList.contains(c));
        }
        if (/^[a-z0-9-]+$/i.test(p)) return this.tagName === p.toUpperCase();
        const m = p.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
        if (m) {
          const val = this.getAttribute(m[1]);
          return m[2] !== undefined ? val === m[2] : val !== null;
        }
        return false;
      });
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches?.(sel)) return cur;
        cur = cur.parentElement || cur.parentNode;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const ch of n.children || []) {
          if (ch instanceof MockEl) {
            if (ch.matches(sel)) out.push(ch);
            walk(ch);
          }
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    addEventListener(type, fn) {
      const list = this._listeners.get(type) || [];
      list.push(fn);
      this._listeners.set(type, list);
    }
    removeEventListener(type, fn) {
      const list = this._listeners.get(type) || [];
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    }
    dispatch(type, ev = {}) {
      const evt = { type, target: this, preventDefault() {}, stopPropagation() {}, ...ev };
      for (const fn of (this._listeners.get(type) || []).slice()) fn(evt);
    }
    click() { this.dispatch('click', { detail: 1 }); }
  }

  const docListeners = new Map();
  let qsaCalls = 0;
  let rafSeq = 0;
  const rafQueue = new Map();
  const resizeObservers = [];

  class MockResizeObserver {
    constructor(cb) {
      this._cb = cb;
      this.observed = [];
      this.disconnected = false;
      resizeObservers.push(this);
    }
    observe(target) { this.observed.push(target); }
    disconnect() { this.disconnected = true; this.observed = []; }
    trigger() { if (!this.disconnected) this._cb([{ target: this.observed[0] }]); }
  }

  const winListeners = new Map();
  const win = {
    ResizeObserver: MockResizeObserver,
    requestAnimationFrame(cb) {
      const id = ++rafSeq;
      rafQueue.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafQueue.delete(id);
    },
    addEventListener(type, fn) {
      const arr = winListeners.get(type) || [];
      arr.push(fn);
      winListeners.set(type, arr);
    },
    removeEventListener(type, fn) {
      const arr = winListeners.get(type) || [];
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    flushRaf() {
      const entries = Array.from(rafQueue.entries());
      rafQueue.clear();
      for (const [, cb] of entries) cb(Date.now());
      return entries.length;
    },
    pendingRafCount() { return rafQueue.size; },
    resizeObservers
  };

  const doc = {
    nodeType: 9,
    visibilityState: 'visible',
    activeElement: null,
    defaultView: win,
    head: null,
    body: null,
    _elementFromPointCalls: 0,
    _elementFromPointTarget: null,
    createElement(tag) { return new MockEl(tag, doc); },
    createElementNS(_ns, tag) { return new MockEl(tag, doc); },
    createTextNode(txt) { return { nodeType: 3, nodeValue: String(txt ?? ''), textContent: String(txt ?? '') }; },
    createDocumentFragment() {
      return {
        nodeType: 11,
        children: [],
        appendChild(c) { this.children.push(c); return c; }
      };
    },
    getElementById(id) { return doc.body.querySelector(`#${id}`) || doc.head.querySelector(`#${id}`) || null; },
    querySelector(sel) { return doc.body.querySelector(sel); },
    querySelectorAll(sel) {
      qsaCalls += 1;
      return doc.body.querySelectorAll(sel);
    },
    elementFromPoint() {
      doc._elementFromPointCalls += 1;
      return doc._elementFromPointTarget;
    },
    addEventListener(type, fn) {
      const arr = docListeners.get(type) || [];
      arr.push(fn);
      docListeners.set(type, arr);
    },
    removeEventListener(type, fn) {
      const arr = docListeners.get(type) || [];
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
    setVisibility(nextState) {
      doc.visibilityState = nextState;
      for (const fn of (docListeners.get('visibilitychange') || []).slice()) {
        fn({ type: 'visibilitychange', target: doc });
      }
    },
    getVisibilityListenerCount() {
      return (docListeners.get('visibilitychange') || []).length;
    },
    getQsaCalls() { return qsaCalls; },
    resetQsaCalls() { qsaCalls = 0; }
  };
  doc.head = new MockEl('head', doc);
  doc.body = new MockEl('body', doc);

  return { doc, win };
}

function loadRendererModule(relPath, { doc, win }) {
  const sandbox = {
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    document: doc,
    window: win,
    ResizeObserver: win.ResizeObserver,
    requestAnimationFrame: win.requestAnimationFrame,
    cancelAnimationFrame: win.cancelAnimationFrame,
    __AGKernelXray: kernelXray,
    require,
    __dirname: path.join(ROOT, 'src/renderer')
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const src = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
  vm.runInContext(src, sandbox);
  return sandbox;
}

test('1. execution-trace: 相同快照重复渲染零 DOM 重建（保留展开详情、滚动位置与焦点）+ 单行原地展开零兄弟行重建', () => {
  const { doc, win } = createRichMockDom();
  const sb = loadRendererModule('src/renderer/execution-trace.js', { doc, win });
  const container = doc.createElement('div');
  doc.body.appendChild(container);

  const payload = {
    modelLabel: 'Gemini Neon',
    executionTrace: {
      totalSpanSec: 12,
      nodes: [
        { id: 'n1', lane: 'input', category: 'user', label: 'user', startMs: 1700000000000, endMs: 1700000001000, durationSec: 1, tokens: 400, status: 'ok', turnIndex: 1, stepIndex: 1, detail: 'hello' },
        { id: 'n2', lane: 'tool', category: 'tool', label: 'read_file', startMs: 1700000001200, endMs: 1700000001800, durationSec: 0.6, argsSummary: '{"Path":"/very/long/path/a.js"}', outputSummary: 'ok', status: 'ok', turnIndex: 1, stepIndex: 2 },
        { id: 'n3', lane: 'model', category: 'assistant', label: 'Gemini Neon', startMs: 1700000002000, endMs: 1700000005000, durationSec: 3, tokens: 1800, status: 'ok', turnIndex: 1, stepIndex: 3 }
      ]
    },
    sessionCalls: [
      { callId: 'c1', turnIndex: 1, stepIndex: 2, contextWindowTokens: 32000, windowTokens: 512000, inputTokens: 8000, cacheReadTokens: 24000, outputTokens: 400, ttftMs: 420, durationMs: 2100 }
    ]
  };

  const handle = sb.renderExecutionTraceInto(container, payload, { lang: 'zh-CN', active: true });
  assert.equal(handle.getState().renderCount, 1);

  const row1Before = container.querySelector('[data-om-trace-row="n1"]');
  const row2Before = container.querySelector('[data-om-trace-row="n2"]');
  const row3Before = container.querySelector('[data-om-trace-row="n3"]');
  const hdr2 = row2Before.querySelector('.om-trace-row-hdr');
  hdr2.focus();
  hdr2.click();

  // 单行原地展开：n2 展开详情，兄弟节点 n1/n3 未被重建，焦点仍停留在 hdr2
  const detail2Before = container.querySelector('[data-om-trace-detail="n2"]');
  assert.ok(detail2Before, '点击展开后存在入参详情节点');
  assert.equal(container.querySelector('[data-om-trace-row="n1"]'), row1Before, '兄弟节点 n1 零重建');
  assert.equal(container.querySelector('[data-om-trace-row="n3"]'), row3Before, '兄弟节点 n3 零重建');
  assert.equal(doc.activeElement, hdr2, '焦点保留在展开行标题上');

  const scrollBox = container.querySelector('[data-om-trace-stream="true"]');
  scrollBox.scrollTop = 188;

  // 相同快照重复 update：零 DOM 重建、保留展开态与滚动条位置
  handle.update(payload, { lang: 'zh-CN', active: true });
  handle.update(JSON.parse(JSON.stringify(payload)), { lang: 'zh-CN', active: true });
  assert.equal(handle.getState().renderCount, 1, '相同轨迹快照重复刷新 renderCount 保持 1');
  assert.equal(container.querySelector('[data-om-trace-detail="n2"]'), detail2Before, '展开详情 DOM 引用零重建');
  assert.equal(scrollBox.scrollTop, 188, '滚动条位置原样保留');

  // 切换到内核透视视图并验证相同快照零重绘
  handle.setView('xray');
  assert.equal(handle.getState().xrayRenderCount, 1);
  const pipeBefore = container.querySelector('[data-om-kx-pipeline="true"]');
  handle.update(JSON.parse(JSON.stringify(payload)), { lang: 'zh-CN', active: true });
  assert.equal(handle.getState().xrayRenderCount, 1, '内核透视相同快照零重建');
  assert.equal(container.querySelector('[data-om-kx-pipeline="true"]'), pipeBefore);

  // 实时信号变化时精确触发重绘
  handle.update(payload, { lang: 'zh-CN', active: true, liveSignal: { isRunning: true, phase: 'safety_review', safetyReviewMs: 1250 } });
  assert.equal(handle.getState().xrayRenderCount, 2, 'liveSignal 变化触发内核透视更新');

  handle.cleanup();
});

test('2. execution-trace: 240 步超长轨迹拖拽缓存 rect 防同步回流 + ResizeObserver 帧合并', () => {
  const { doc, win } = createRichMockDom();
  const sb = loadRendererModule('src/renderer/execution-trace.js', { doc, win });
  const container = doc.createElement('div');
  doc.body.appendChild(container);

  const baseMs = 1700000000000;
  const nodes = [];
  for (let i = 0; i < 240; i++) {
    nodes.push({
      id: `step-${i}`,
      lane: i % 3 === 0 ? 'input' : (i % 3 === 1 ? 'model' : 'tool'),
      category: i % 3 === 0 ? 'user' : (i % 3 === 1 ? 'assistant' : 'tool'),
      label: `tool_${i}`,
      startMs: baseMs + i * 500,
      endMs: baseMs + i * 500 + 300,
      durationSec: 0.3,
      turnIndex: Math.floor(i / 6) + 1,
      stepIndex: i + 1,
      status: 'ok'
    });
  }

  const handle = sb.renderExecutionTraceInto(container, { executionTrace: { totalSpanSec: 125, nodes } }, { lang: 'zh-CN', active: true });
  const svg = container.querySelector('.om-trace-swimlane-svg');
  assert.ok(svg);
  svg._rectCalls = 0;

  // 一次 pointerdown + 连续 12 次 pointermove + pointerup：只应测量一次 rect，避免每帧强制回流
  svg.dispatch('pointerdown', { clientX: 120, button: 0, pointerId: 1 });
  for (let k = 1; k <= 12; k++) {
    svg.dispatch('pointermove', { clientX: 120 + k * 25, pointerId: 1 });
  }
  assert.equal(svg._rectCalls, 1, '连续 12 次 pointermove 复用缓存 rect，零额外同步回流');
  assert.equal(win.pendingRafCount() >= 1, true, '拖拽重绘合并进 requestAnimationFrame');
  win.flushRaf();
  svg.dispatch('pointerup', { clientX: 420, pointerId: 1 });
  assert.equal(svg._rectCalls, 1, 'pointerup 同样复用缓存 rect');

  // ResizeObserver 连续触发多次也仅合并到 1 个 rAF
  assert.equal(win.resizeObservers.length, 1);
  win.flushRaf();
  win.resizeObservers[0].trigger();
  win.resizeObservers[0].trigger();
  win.resizeObservers[0].trigger();
  assert.equal(win.pendingRafCount(), 1, '连续多次 ResizeObserver 回调合并为单帧 rAF');
  win.flushRaf();

  handle.cleanup();
  assert.equal(win.resizeObservers[0].disconnected, true, 'cleanup 后断开 ResizeObserver 零泄漏');
});

test('3. kernel-xray / agent-collab-hub / context-inspector: 相同快照零重建、呼吸灯与指针 rAF 合并', () => {
  const { doc, win } = createRichMockDom();

  // 3A. kernel-xray: 签名稳定性 + 聊天微副标脏检查短路零重复扫描
  const row = doc.createElement('div');
  const nativeRun = doc.createElement('span');
  nativeRun.textContent = 'Running';
  row.appendChild(nativeRun);
  doc.body.appendChild(row);

  const s1 = kernelXray.buildKernelXraySnapshot({ lang: 'zh-CN', contextUsed: 64000, contextBudget: 200000 }, { isRunning: true, phase: 'context', nowMs: 1700000001000 });
  const s2 = kernelXray.buildKernelXraySnapshot({ lang: 'zh-CN', contextUsed: 64000, contextBudget: 200000 }, { isRunning: true, phase: 'context', nowMs: 1700000009000 });
  assert.equal(kernelXray.computeKernelXraySignature(s1), kernelXray.computeKernelXraySignature(s2), '仅时间戳不同时快照签名稳定一致');

  doc.resetQsaCalls();
  const r1 = kernelXray.syncChatRunningBadge(doc, s1);
  assert.equal(r1.mounted, 1);
  assert.equal(r1.skipped, false);
  const qsaAfterFirst = doc.getQsaCalls();
  const r2 = kernelXray.syncChatRunningBadge(doc, s2);
  assert.equal(r2.skipped, true, '相同运行状态与文案直接脏检查短路');
  assert.equal(doc.getQsaCalls(), qsaAfterFirst, '短路时零全树 DOM 扫描');
  kernelXray.clearChatRunningBadges(doc);

  // 3B. agent-collab-hub: 呼吸灯 + 重复 update 零重建（保留检查器与滚动条）
  const collabSb = loadRendererModule('src/renderer/agent-collab-hub.js', { doc, win });
  const collabHost = doc.createElement('div');
  doc.body.appendChild(collabHost);
  const collabPayload = {
    sessionTitle: 'Squad Alpha',
    latest: { actual: 16000, budget: 128000 },
    agentCollabHub: {
      mainAgent: { title: 'Main', status: 'running', totalTokens: 12000, inputTokens: 8000, cacheReadTokens: 3000, outputTokens: 1000, callCount: 3, durationSec: 12 },
      subagents: [
        { childCid: 'sub-1', role: 'Researcher', title: 'Researcher', status: 'running', totalTokens: 4000, inputTokens: 2000, cacheReadTokens: 1500, outputTokens: 500, callCount: 1, durationSec: 4.5 }
      ],
      delegatedTasks: [],
      interactionReceipts: [],
      collaborationTimeline: []
    }
  };
  const collabHandle = collabSb.renderAgentCollabInto(collabHost, collabPayload, { lang: 'zh-CN', active: true });
  assert.ok(collabHost.querySelector('.om-collab-status-dot.is-running'), '运行态子代理展示 GPU 状态呼吸灯');

  const subChip = collabHost.querySelector('[data-om-graph-node="sub-1"]');
  subChip.click();
  const inspBefore = collabHost.querySelector('[data-om-collab-inspector="sub-1"]');
  assert.ok(inspBefore);
  const collabScroll = collabHost.querySelector('.om-collab-scroll');
  collabScroll.scrollTop = 144;
  const rcBefore = collabHandle.getState().renderCount;

  collabHandle.update(JSON.parse(JSON.stringify(collabPayload)), { lang: 'zh-CN', active: true });
  assert.equal(collabHandle.getState().renderCount, rcBefore, '编队视图相同快照零重建');
  assert.equal(collabHost.querySelector('[data-om-collab-inspector="sub-1"]'), inspBefore, '检查器 DOM 引用未重建');
  assert.equal(collabScroll.scrollTop, 144, '滚动位置完整保留');
  collabHandle.cleanup();

  // 3C. context-inspector: 相同快照零重建（保留分类下钻展开态与滚动条）+ pointermove rAF 合并
  const ctxSb = loadRendererModule('src/renderer/context-inspector.js', { doc, win });
  const ctxHost = doc.createElement('div');
  doc.body.appendChild(ctxHost);
  const ctxPayload = {
    route: 'conv-wave3b',
    modelLabel: 'Gemini Neon',
    latest: { actual: 42000, budget: 200000, timestamp: Date.now() - 10000 },
    breakdown: {
      items: [
        { key: 'rules', median: 12000, count: 2, entries: [{ label: 'AGENTS.md', tokens: 8000, preview: 'rule content' }, { label: 'GLOBAL.md', tokens: 4000, preview: 'global' }] },
        { key: 'user', median: 30000, count: 1, entries: [{ label: 'User msg', tokens: 30000, preview: 'prompt' }] }
      ]
    },
    timeline: {
      turns: [{
        turnIndex: 1,
        preview: 'inspect',
        calls: [
          { stepIndex: 1, inputTokens: 10000, cacheReadTokens: 10000, outputTokens: 500, durationSec: 1.5, ttftSec: 0.4, tps: 50, timestamp: Date.now() - 15000 },
          { stepIndex: 2, inputTokens: 12000, cacheReadTokens: 30000, outputTokens: 700, durationSec: 2.1, ttftSec: 0.5, tps: 52, timestamp: Date.now() - 10000 }
        ]
      }]
    }
  };
  const ctxHandle = ctxSb.renderContextInspectorInto(ctxHost, ctxPayload, { lang: 'zh-CN', active: true });
  const sourceBtnBefore = ctxHost.querySelector('.om-source');
  assert.ok(sourceBtnBefore, '分类下钻子项已展开');
  const ctxScroll = ctxHost.querySelector('.om-ctx-scroll');
  ctxScroll.scrollTop = 96;
  const ctxRcBefore = ctxHandle.getState().renderCount;

  ctxHandle.update(JSON.parse(JSON.stringify(ctxPayload)), { lang: 'zh-CN', active: true });
  assert.equal(ctxHandle.getState().renderCount, ctxRcBefore, '上下文检查器相同快照零重建');
  assert.equal(ctxHost.querySelector('.om-source'), sourceBtnBefore, '分类下钻子项 DOM 引用保留');
  assert.equal(ctxScroll.scrollTop, 96, '上下文检查器滚动条位置保留');

  // pointermove 合并至 rAF 验证
  const chart = ctxHost.querySelector('[data-om-ctx-timeline-chart="true"]');
  const bars = ctxHost.querySelectorAll('[data-om-timeline-bar="true"]');
  assert.equal(bars.length, 2);
  doc._elementFromPointCalls = 0;
  doc._elementFromPointTarget = bars[1];
  bars[0].dispatch('pointerdown', { button: 0, pointerId: 1 });
  chart.dispatch('pointermove', { clientX: 100, clientY: 20 });
  chart.dispatch('pointermove', { clientX: 120, clientY: 20 });
  chart.dispatch('pointermove', { clientX: 140, clientY: 20 });
  assert.equal(doc._elementFromPointCalls, 0, 'pointermove 在 rAF 刷新前零同步命中查询');
  win.flushRaf();
  assert.equal(doc._elementFromPointCalls, 1, '3 次连续 pointermove 在同一帧合并为 1 次 elementFromPoint');
  chart.dispatch('pointerup', {});
  ctxHandle.cleanup();
});

test('4. 极端空值、缺失/反转时间戳、负耗时与超长路径零 NaN / Infinity', () => {
  const { doc, win } = createRichMockDom();
  const longPath = '/workspace/' + 'nested_directory_segment/'.repeat(16) + 'ultra_long_filename_without_spaces.js';
  const longArgs = '{"command":"' + 'echo_very_long_argument_token_'.repeat(18) + '"}';

  // 4A. kernel-xray 空态 + 异常时间戳/负耗时
  const emptyKx = kernelXray.buildKernelXraySnapshot({}, null);
  assert.equal(emptyKx.hasAnyData, false);
  assert.equal(Number.isNaN(emptyKx.elapsedMs), false);
  assert.equal(emptyKx.elapsedMs >= 0, true);

  const badKx = kernelXray.buildKernelXraySnapshot({
    contextUsed: -100,
    contextBudget: NaN,
    sessionCalls: [{
      turnIndex: 1,
      stepIndex: 1,
      inputTokens: NaN,
      cacheReadTokens: -50,
      outputTokens: Infinity,
      ttftMs: -200,
      durationMs: -999,
      toolCalls: [{
        id: 'bad-tc',
        name: 'edit_file',
        path: longPath,
        startLine: -5,
        endLine: NaN,
        startMs: 1700000050000,
        endMs: 1700000010000, // 反转时间戳
        durationMs: -120,
        safetyReviewMs: -40,
        resultTokens: NaN
      }]
    }]
  }, { isRunning: true, startedAtMs: 1799999999999, nowMs: 1700000000000 });
  assert.equal(Number.isFinite(badKx.elapsedMs) && badKx.elapsedMs >= 0, true);
  assert.equal(badKx.atomicSteps[0].durationMs, 0, '反转时间戳与负耗时钳制为 0');
  assert.equal(badKx.atomicSteps[0].target.length <= 92, true, '超长路径安全截断防撑破');
  assert.equal(JSON.stringify(badKx).includes('NaN'), false, '快照序列化结果零 NaN');

  // 4B. execution-trace 0 步骤空态 + 异常节点
  const traceSb = loadRendererModule('src/renderer/execution-trace.js', { doc, win });
  const tHostEmpty = doc.createElement('div');
  doc.body.appendChild(tHostEmpty);
  const hEmpty = traceSb.renderExecutionTraceInto(tHostEmpty, { executionTrace: { nodes: [] } }, { lang: 'zh-CN' });
  assert.equal(tHostEmpty.textContent.includes('NaN'), false);
  hEmpty.cleanup();

  const tHostBad = doc.createElement('div');
  doc.body.appendChild(tHostBad);
  const hBad = traceSb.renderExecutionTraceInto(tHostBad, {
    executionTrace: {
      totalSpanSec: NaN,
      nodes: [
        { id: 'bad-1', category: 'tool', label: 'run_command', startMs: 'invalid', endMs: null, durationSec: -3.5, startOffsetSec: -10, tokens: NaN, argsSummary: longArgs, status: 'ok' },
        { id: 'bad-2', category: 'assistant', label: 'Model', startMs: 1700000050000, endMs: 1700000010000, durationSec: NaN, tokens: -99, status: 'ok' }
      ]
    }
  }, { lang: 'zh-CN' });
  assert.equal(tHostBad.textContent.includes('NaN'), false, '异常轨迹渲染零 NaN');
  assert.equal(tHostBad.textContent.includes('Infinity'), false, '异常轨迹渲染零 Infinity');
  assert.equal(/-\d+\s*(?:ms|s)/.test(tHostBad.textContent), false, '异常轨迹零负数耗时');
  hBad.cleanup();

  // 4C. agent-collab-hub 0 子代理与异常数值
  const collabSb = loadRendererModule('src/renderer/agent-collab-hub.js', { doc, win });
  const cHost = doc.createElement('div');
  doc.body.appendChild(cHost);
  const hCollab = collabSb.renderAgentCollabInto(cHost, {
    agentCollabHub: {
      mainAgent: { title: longPath, status: 'completed', totalTokens: NaN, durationSec: -5, avgStreamTps: Infinity },
      subagents: [{ childCid: 's-bad', role: 'Bad', durationSec: -12, contextPct: NaN, totalTokens: -30 }]
    }
  }, { lang: 'zh-CN' });
  assert.equal(cHost.textContent.includes('NaN'), false, '编队视图异常数值零 NaN');
  assert.equal(cHost.textContent.includes('Infinity'), false, '编队视图异常数值零 Infinity');
  hCollab.cleanup();

  // 4D. context-inspector 0 步骤空闲态与异常时间戳/负耗时
  const ctxSb = loadRendererModule('src/renderer/context-inspector.js', { doc, win });
  const iHost = doc.createElement('div');
  doc.body.appendChild(iHost);
  const hCtx = ctxSb.renderContextInspectorInto(iHost, {
    latest: { actual: -10, budget: NaN, timestamp: 'not-a-date' },
    timeline: {
      turns: [{
        turnIndex: 1,
        calls: [{ stepIndex: 1, inputTokens: NaN, outputTokens: -5, durationMs: -800, ttftMs: -200, tps: NaN, timestamp: null }]
      }]
    },
    commandExecutions: [{ command: longArgs, durationMs: -400, timestamp: 'bad' }]
  }, { lang: 'zh-CN' });
  assert.equal(iHost.textContent.includes('NaN'), false, '上下文检查器异常数值零 NaN');
  assert.equal(iHost.textContent.includes('Infinity'), false, '上下文检查器异常数值零 Infinity');
  hCtx.cleanup();
});

test('5. 后台隐藏态 (document.visibilityState === hidden) 动画挂起、省电停表与恢复 + cleanup 零泄漏', () => {
  const { doc, win } = createRichMockDom();

  // 5A. kernel-xray observer 后台挂起与恢复
  const chatRow = doc.createElement('div');
  const runLbl = doc.createElement('span');
  runLbl.textContent = 'Running';
  chatRow.appendChild(runLbl);
  doc.body.appendChild(chatRow);

  const runningSnap = kernelXray.buildKernelXraySnapshot({ lang: 'zh-CN', contextUsed: 80000, contextBudget: 200000 }, { isRunning: true, phase: 'context' });
  const obs = kernelXray.installChatRunningBadgeObserver(doc, () => runningSnap);
  const badge = doc.querySelector(`[${kernelXray.CHAT_BADGE_ATTR}="true"]`);
  assert.ok(badge);
  doc.setVisibility('hidden');
  assert.equal(badge.getAttribute('data-kx-motion-paused'), 'true', '隐藏态挂起主聊天微副标动画');
  doc.setVisibility('visible');
  assert.equal(badge.getAttribute('data-kx-motion-paused'), null, '恢复可见后解除挂起');
  obs.dispose();

  // 5B. execution-trace 后台挂起与延迟补渲
  const traceSb = loadRendererModule('src/renderer/execution-trace.js', { doc, win });
  const tHost = doc.createElement('div');
  doc.body.appendChild(tHost);
  const tHandle = traceSb.renderExecutionTraceInto(tHost, { executionTrace: { nodes: [] } }, { lang: 'zh-CN', active: true });
  doc.setVisibility('hidden');
  assert.equal(tHandle.getState().motionPaused, true, 'execution-trace 隐藏态挂起脉冲与过渡动画');
  const rcHidden = tHandle.getState().renderCount;
  tHandle.update({ executionTrace: { nodes: [{ id: 'x1', category: 'user', label: 'user', durationSec: 1 }] } }, { lang: 'zh-CN' });
  assert.equal(tHandle.getState().renderCount, rcHidden, '隐藏态跳过后台重绘');
  doc.setVisibility('visible');
  assert.equal(tHandle.getState().motionPaused, false, '恢复可见解除挂起');
  assert.equal(tHandle.getState().renderCount, rcHidden + 1, '恢复可见后补渲最新快照');
  tHandle.cleanup();

  // 5C. agent-collab-hub 后台挂起与恢复
  const collabSb = loadRendererModule('src/renderer/agent-collab-hub.js', { doc, win });
  const cHost = doc.createElement('div');
  doc.body.appendChild(cHost);
  const cHandle = collabSb.renderAgentCollabInto(cHost, { agentCollabHub: { mainAgent: { status: 'running' }, subagents: [] } }, { lang: 'zh-CN', active: true });
  doc.setVisibility('hidden');
  assert.equal(cHandle.getState().motionPaused, true, 'agent-collab-hub 隐藏态挂起呼吸灯动画');
  doc.setVisibility('visible');
  assert.equal(cHandle.getState().motionPaused, false, 'agent-collab-hub 恢复可见解除挂起');
  cHandle.cleanup();

  // 5D. context-inspector 后台挂起动画且停掉 5m Cache setInterval
  const ctxSb = loadRendererModule('src/renderer/context-inspector.js', { doc, win });
  const iHost = doc.createElement('div');
  doc.body.appendChild(iHost);
  const iHandle = ctxSb.renderContextInspectorInto(iHost, {
    latest: { actual: 10000, budget: 100000, timestamp: Date.now() - 5000 }
  }, { lang: 'zh-CN', active: true });
  assert.equal(iHandle.getState().timerActive, true, '可见态 5m 倒计时定时器运行中');
  doc.setVisibility('hidden');
  assert.equal(iHandle.getState().motionPaused, true, 'context-inspector 隐藏态挂起动画');
  assert.equal(iHandle.getState().timerActive, false, 'context-inspector 隐藏态暂停倒计时零后台耗电');
  doc.setVisibility('visible');
  assert.equal(iHandle.getState().motionPaused, false);
  assert.equal(iHandle.getState().timerActive, true, '恢复可见后重启倒计时');
  iHandle.cleanup();

  assert.equal(doc.getVisibilityListenerCount(), 0, '全部模块 cleanup/dispose 后零 visibilitychange 监听泄漏');
});

test('6. 全局样式与文本红线：font-weight <= 500、prefers-reduced-motion、GPU 过渡、无亮紫硬编码与禁用词', () => {
  const BRIGHT_PURPLE_RE = /#(?:9333ea|a855f7|c084fc|7c3aed|8b5cf6|d946ef|e879f9|a21caf|6d28d9|5b21b6|7e22ce)\b/i;
  const FORBIDDEN_WORD_RE = /\u9a7e\u9a76\u8231|\u5168\u666f\u9a7e\u9a76\u8231|\u5723\u8bde/;
  const HEAVY_FW_RE = /font-weight\s*[:=]\s*['"]?(?:[6-9]\d\d|bold)|font-weight['"]?\s*,\s*[^;\n]*(?:[6-9]\d\d|bold)/i;

  for (const rel of TARGET_FILES) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(HEAVY_FW_RE.test(src), false, `${rel} 严禁存在 font-weight >= 600 或 bold`);
    assert.equal(BRIGHT_PURPLE_RE.test(src), false, `${rel} 严禁存在刺眼亮紫色硬编码`);
    assert.equal(FORBIDDEN_WORD_RE.test(src), false, `${rel} 严禁存在违禁词条`);
    assert.equal(src.includes('prefers-reduced-motion: reduce'), true, `${rel} 必须包含 prefers-reduced-motion: reduce 静默降级`);
    assert.equal(src.includes('animation-play-state: paused'), true, `${rel} 必须包含后台隐藏态动画暂停规则`);
    assert.equal(src.includes('translate3d('), true, `${rel} 必须使用 GPU 合成层 transform 过渡`);
    if (rel !== 'src/renderer/kernel-xray.js') {
      assert.equal(src.includes('scale(0.97)'), true, `${rel} 必须包含按钮 :active 微缩放反馈`);
      assert.equal(/overflow-wrap\s*:\s*anywhere/.test(src), true, `${rel} 必须包含超长参数/路径折行防撑破保护`);
    }
  }
});
