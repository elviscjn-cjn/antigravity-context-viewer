'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const insightsMod = require('../src/renderer/insights-and-views.js');
const requestsTableMod = require('../src/renderer/requests-table.js');
const sortDropdownMod = require('../src/renderer/req-sort-dropdown.js');

/**
 * 轻量可验证 DOM 模拟器（覆盖 querySelector/querySelectorAll/insertBefore/remove/Event/MutationObserver）
 */
function createMiniDom({ vw = 1280, vh = 800 } = {}) {
  const mutationObservers = [];

  class MiniClassList {
    constructor(el) {
      this._el = el;
      this._set = new Set();
    }
    _sync(str) {
      this._set = new Set(String(str || '').split(/\s+/).filter(Boolean));
    }
    add(...cls) { cls.forEach((c) => c && this._set.add(c)); this._el._className = Array.from(this._set).join(' '); }
    remove(...cls) { cls.forEach((c) => this._set.delete(c)); this._el._className = Array.from(this._set).join(' '); }
    toggle(c, force) {
      const want = force === undefined ? !this._set.has(c) : Boolean(force);
      if (want) this._set.add(c);
      else this._set.delete(c);
      this._el._className = Array.from(this._set).join(' ');
      return want;
    }
    contains(c) { return this._set.has(c); }
  }

  class MiniStyle {
    constructor() { this._map = new Map(); }
    setProperty(k, v) { this._map.set(k, String(v)); }
    getPropertyValue(k) { return this._map.get(k) || ''; }
    removeProperty(k) { this._map.delete(k); }
  }

  function matchSingleSelector(el, sel) {
    if (!el || el.nodeType !== 1) return false;
    const s = sel.trim();
    if (!s) return false;
    // 支持 tag, #id, .cls, [attr], [attr="val"], [attr*="val"]
    let rem = s;
    const tagMatch = rem.match(/^([a-zA-Z][a-zA-Z0-9-]*)/);
    if (tagMatch) {
      if (el.tagName.toLowerCase() !== tagMatch[1].toLowerCase()) return false;
      rem = rem.slice(tagMatch[0].length);
    }
    const idMatches = [...rem.matchAll(/#([a-zA-Z0-9_-]+)/g)];
    for (const m of idMatches) {
      if (el.id !== m[1]) return false;
    }
    const clsMatches = [...rem.matchAll(/\.([a-zA-Z0-9_-]+)/g)];
    for (const m of clsMatches) {
      if (!el.classList.contains(m[1])) return false;
    }
    const attrMatches = [...rem.matchAll(/\[([a-zA-Z0-9_-]+)(?:(\*?=)"([^"]*)")?\]/g)];
    for (const m of attrMatches) {
      const [, attr, op, val] = m;
      const actual = el.getAttribute(attr);
      if (!op) {
        if (actual === null) return false;
      } else if (op === '=') {
        if (actual !== val) return false;
      } else if (op === '*=') {
        if (actual === null || !String(actual).includes(val)) return false;
      }
    }
    return true;
  }

  function matchesSelector(el, selector) {
    const parts = String(selector || '').split(',').map((x) => x.trim()).filter(Boolean);
    return parts.some((part) => {
      if (part.includes(' ')) {
        const tokens = part.split(/\s+/).filter(Boolean);
        let cur = el;
        if (!matchSingleSelector(cur, tokens[tokens.length - 1])) return false;
        for (let i = tokens.length - 2; i >= 0; i--) {
          let p = cur.parentElement;
          let hit = false;
          while (p) {
            if (matchSingleSelector(p, tokens[i])) {
              cur = p;
              hit = true;
              break;
            }
            p = p.parentElement;
          }
          if (!hit) return false;
        }
        return true;
      }
      return matchSingleSelector(el, part);
    });
  }

  class MiniNode {
    constructor(tagName, ownerDocument) {
      this.nodeType = tagName === '#fragment' ? 11 : 1;
      this.tagName = String(tagName || 'div').toUpperCase();
      this.ownerDocument = ownerDocument;
      this.parentNode = null;
      this.children = [];
      this._attrs = new Map();
      this._listeners = new Map();
      this._className = '';
      this.classList = new MiniClassList(this);
      this.style = new MiniStyle();
      this.hidden = false;
      this.textContent = '';
      this.scrollTop = 0;
      this.scrollLeft = 0;
      this.clientWidth = 1120;
      this.clientHeight = 580;
      this.scrollHeight = 580;
      this._rect = { left: 0, top: 0, right: 1120, bottom: 580, width: 1120, height: 580 };
      this.focused = false;
    }
    get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement || cur === this.ownerDocument.body) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    get firstChild() { return this.children[0] || null; }
    get lastElementChild() { return this.children[this.children.length - 1] || null; }
    get nextSibling() {
      if (!this.parentNode) return null;
      const idx = this.parentNode.children.indexOf(this);
      return idx >= 0 ? (this.parentNode.children[idx + 1] || null) : null;
    }
    get id() { return this._attrs.get('id') || ''; }
    set id(v) { this._attrs.set('id', String(v || '')); }
    get className() { return this._className; }
    set className(v) { this._className = String(v || ''); this.classList._sync(this._className); }
    setAttribute(k, v) {
      this._attrs.set(k, String(v));
      if (k === 'class') this.className = v;
    }
    getAttribute(k) { return this._attrs.has(k) ? this._attrs.get(k) : null; }
    hasAttribute(k) { return this._attrs.has(k); }
    removeAttribute(k) { this._attrs.delete(k); }
    getBoundingClientRect() { return { ...this._rect }; }
    focus() { this.focused = true; this.ownerDocument.activeElement = this; }
    attachShadow() {
      const sr = new MiniNode('shadow-root', this.ownerDocument);
      this.shadowRoot = sr;
      return sr;
    }
    appendChild(child) {
      if (!child) return child;
      if (child.nodeType === 11) {
        const moved = child.children.slice();
        for (const c of moved) this.appendChild(c);
        return child;
      }
      if (child.parentNode) child.remove();
      child.parentNode = this;
      this.children.push(child);
      notifyMutation(this, [child]);
      return child;
    }
    insertBefore(child, refNode) {
      if (!child) return child;
      if (!refNode) return this.appendChild(child);
      if (child.parentNode) child.remove();
      const idx = this.children.indexOf(refNode);
      child.parentNode = this;
      if (idx < 0) this.children.push(child);
      else this.children.splice(idx, 0, child);
      notifyMutation(this, [child]);
      return child;
    }
    remove() {
      if (!this.parentNode) return;
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) this.parentNode.children.splice(idx, 1);
      this.parentNode = null;
    }
    replaceChildren(...nodes) {
      for (const ch of this.children.slice()) ch.remove();
      for (const n of nodes) this.appendChild(n);
    }
    addEventListener(type, fn, capture = false) {
      const list = this._listeners.get(type) || [];
      list.push({ fn, capture: Boolean(capture) });
      this._listeners.set(type, list);
    }
    removeEventListener(type, fn, capture = false) {
      const list = this._listeners.get(type) || [];
      this._listeners.set(type, list.filter((it) => it.fn !== fn || it.capture !== Boolean(capture)));
    }
    dispatchEvent(ev) {
      const e = ev && typeof ev === 'object' ? ev : { type: String(ev || '') };
      if (!e.target) e.target = this;
      let stopped = false;
      let immediateStopped = false;
      e.preventDefault = e.preventDefault || (() => { e.defaultPrevented = true; });
      e.stopPropagation = e.stopPropagation || (() => { stopped = true; });
      e.stopImmediatePropagation = e.stopImmediatePropagation || (() => { stopped = true; immediateStopped = true; });

      const ancestors = [];
      let p = this.parentNode;
      while (p) { ancestors.unshift(p); p = p.parentNode; }

      // 捕获阶段
      for (const anc of ancestors) {
        for (const item of (anc._listeners.get(e.type) || []).slice()) {
          if (item.capture) {
            item.fn(e);
            if (immediateStopped) return !e.defaultPrevented;
          }
        }
        if (stopped) return !e.defaultPrevented;
      }
      // 目标阶段
      for (const item of (this._listeners.get(e.type) || []).slice()) {
        item.fn(e);
        if (immediateStopped) return !e.defaultPrevented;
      }
      if (stopped) return !e.defaultPrevented;
      // 冒泡阶段
      for (let i = ancestors.length - 1; i >= 0; i--) {
        const anc = ancestors[i];
        for (const item of (anc._listeners.get(e.type) || []).slice()) {
          if (!item.capture) {
            item.fn(e);
            if (immediateStopped) return !e.defaultPrevented;
          }
        }
        if (stopped) return !e.defaultPrevented;
      }
      return !e.defaultPrevented;
    }
    click() { this.dispatchEvent({ type: 'click', target: this }); }
    closest(selector) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (matchesSelector(cur, selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (ch.nodeType === 1 && matchesSelector(ch, selector)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  }

  const doc = {
    documentElement: null,
    body: null,
    activeElement: null,
    _listeners: new Map(),
    createElement(tag) { return new MiniNode(tag, doc); },
    createElementNS(_ns, tag) { return new MiniNode(tag, doc); },
    createDocumentFragment() { return new MiniNode('#fragment', doc); },
    getElementById(id) { return doc.documentElement.querySelector(`#${id}`); },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(type, fn, capture = false) {
      const list = doc._listeners.get(type) || [];
      list.push({ fn, capture: Boolean(capture) });
      doc._listeners.set(type, list);
    },
    removeEventListener(type, fn, capture = false) {
      const list = doc._listeners.get(type) || [];
      doc._listeners.set(type, list.filter((it) => it.fn !== fn || it.capture !== Boolean(capture)));
    }
  };
  doc.documentElement = new MiniNode('html', doc);
  doc.body = new MiniNode('body', doc);
  doc.documentElement.appendChild(doc.body);

  class MiniMutationObserver {
    constructor(cb) {
      this._cb = cb;
      this._active = false;
      this.disconnected = false;
    }
    observe() {
      this._active = true;
      mutationObservers.push(this);
    }
    disconnect() {
      this._active = false;
      this.disconnected = true;
    }
  }

  function notifyMutation(target, addedNodes) {
    if (!addedNodes || !addedNodes.length) return;
    for (const obs of mutationObservers.slice()) {
      if (obs._active) {
        obs._cb([{ type: 'childList', target, addedNodes }]);
      }
    }
  }

  const win = {
    innerWidth: vw,
    innerHeight: vh,
    MutationObserver: MiniMutationObserver,
    navigator: { platform: 'Win32', userAgent: 'Windows' },
    getComputedStyle: () => ({})
  };

  return { doc, win, mutationObservers };
}

function buildOldOrderTopbar(doc) {
  const bar = doc.createElement('div');
  bar.id = 'ag-om-session-tabs';
  bar.setAttribute('data-om-session-tabs', 'true');
  const tablist = doc.createElement('div');
  tablist.className = 'om-st-tablist';
  tablist.setAttribute('role', 'tablist');
  tablist.setAttribute('data-om-overflow', 'false');

  // 插入磁吸滑块背景节点，验证重排绝不破坏或误删滑块节点
  const hoverPill = doc.createElement('div');
  hoverPill.className = 'ag-seg-hover-pill';
  const activePill = doc.createElement('div');
  activePill.className = 'ag-seg-active-pill';
  tablist.appendChild(hoverPill);
  tablist.appendChild(activePill);

  // 旧顺序：studio 被错误插在 stream 和 trace 中间
  const oldKeys = ['chat', 'context', 'stream', 'studio', 'trace', 'collab'];
  const labels = {
    chat: '对话',
    context: '上下文解剖',
    stream: '请求流谱',
    studio: '完整工作台',
    trace: '时间线',
    collab: 'swarm'
  };
  const clicked = [];
  const btnMap = {};

  for (const k of oldKeys) {
    const btn = doc.createElement('button');
    btn.className = 'om-st-tab';
    btn.setAttribute('role', 'tab');
    btn.setAttribute('data-om-tab', k);
    btn.setAttribute('data-om-view', k);
    btn.setAttribute('aria-selected', k === 'context' ? 'true' : 'false');
    btn.textContent = labels[k];
    btn.addEventListener('click', () => {
      clicked.push(k);
      for (const other of Object.values(btnMap)) {
        other.setAttribute('aria-selected', other === btn ? 'true' : 'false');
      }
    });
    btnMap[k] = btn;
    tablist.appendChild(btn);
  }
  bar.appendChild(tablist);
  return { bar, tablist, btnMap, clicked, hoverPill, activePill };
}

test('1. 顶栏 6 标签紧邻标准顺序与原地重排：不销毁按钮、保留点击监听与选中态、不破坏磁吸滑块节点', () => {
  assert.deepEqual(
    insightsMod.SESSION_TOPBAR_TAB_ORDER,
    ['chat', 'context', 'stream', 'trace', 'studio', 'collab'],
    '标准顺序必须严格为 对话|上下文解剖|请求流谱|时间线|完整工作台|swarm'
  );
  assert.deepEqual(
    insightsMod.SESSION_VIEW_KEYS,
    ['chat', 'context', 'trace', 'squad'],
    '四视角列表也应让 上下文 与 时间线 紧邻排列'
  );

  const { doc } = createMiniDom();
  const { bar, tablist, btnMap, clicked, hoverPill, activePill } = buildOldOrderTopbar(doc);
  doc.body.appendChild(bar);

  const res = insightsMod.syncSessionTopbarTabOrder(doc);
  assert.equal(res.found, true);
  assert.equal(res.reordered, true);
  assert.deepEqual(res.order, ['chat', 'context', 'stream', 'trace', 'studio', 'collab']);

  const ownedAfter = tablist.children.filter((el) => el.classList.contains('om-st-tab'));
  assert.deepEqual(
    ownedAfter.map((b) => b.getAttribute('data-om-tab')),
    ['chat', 'context', 'stream', 'trace', 'studio', 'collab']
  );

  // 验证按钮引用 100% 保持原对象、磁吸滑块节点完好、选中态与点击监听不丢
  assert.strictEqual(ownedAfter[3], btnMap.trace, 'trace 按钮必须为原地移动而非重建');
  assert.strictEqual(ownedAfter[4], btnMap.studio, 'studio 按钮必须为原地移动而非重建');
  assert.ok(tablist.children.includes(hoverPill) && tablist.children.includes(activePill), '磁吸滑块节点必须保留');
  assert.equal(btnMap.context.getAttribute('aria-selected'), 'true', '原选中态必须保持');

  btnMap.trace.click();
  assert.deepEqual(clicked, ['trace'], '原有 click 事件监听必须 100% 存活');
  assert.equal(btnMap.trace.getAttribute('aria-selected'), 'true');

  // 幂等校验：再次调用不得触发冗余重排
  const res2 = insightsMod.syncSessionTopbarTabOrder(doc);
  assert.equal(res2.reordered, false);
});

test('2. 顶栏左右方向键捕获导航遵循重排后的紧邻顺序，且切到 studio 仅聚焦不误弹完整工作台', () => {
  const { doc } = createMiniDom();
  const { bar, btnMap, clicked } = buildOldOrderTopbar(doc);
  doc.body.appendChild(bar);
  insightsMod.syncSessionTopbarTabOrder(doc);

  // 当前在 context -> ArrowRight -> stream -> ArrowRight -> trace -> ArrowRight -> studio(仅聚焦不触发click)
  btnMap.context.dispatchEvent({ type: 'keydown', key: 'ArrowRight', target: btnMap.context });
  assert.equal(clicked[clicked.length - 1], 'stream');
  assert.equal(doc.activeElement, btnMap.stream);

  btnMap.stream.dispatchEvent({ type: 'keydown', key: 'ArrowRight', target: btnMap.stream });
  assert.equal(clicked[clicked.length - 1], 'trace');
  assert.equal(doc.activeElement, btnMap.trace);

  const clicksBeforeStudio = clicked.length;
  btnMap.trace.dispatchEvent({ type: 'keydown', key: 'ArrowRight', target: btnMap.trace });
  assert.equal(doc.activeElement, btnMap.studio, '右移应聚焦到紧邻时间线右侧的 studio');
  assert.equal(clicked.length, clicksBeforeStudio, '切到 studio 时不得自动触发 click 弹开工作台');

  // 从 studio 左移回 trace
  btnMap.studio.dispatchEvent({ type: 'keydown', key: 'ArrowLeft', target: btnMap.studio });
  assert.equal(clicked[clicked.length - 1], 'trace');
  assert.equal(doc.activeElement, btnMap.trace);
});

test('3. MutationObserver 监听延迟挂载顶栏时自动首帧纠偏，且具备防重入与干净 disconnect', async () => {
  const { doc, win, mutationObservers } = createMiniDom();
  const guard = insightsMod.installSessionTopbarTabOrderObserver(doc, win);
  assert.equal(mutationObservers.length, 1);

  const { bar, tablist } = buildOldOrderTopbar(doc);
  doc.body.appendChild(bar);
  // 等待 microtask 刷新
  await new Promise((r) => queueMicrotask(r));

  const keys = tablist.children
    .filter((el) => el.classList.contains('om-st-tab'))
    .map((b) => b.getAttribute('data-om-tab'));
  assert.deepEqual(keys, ['chat', 'context', 'stream', 'trace', 'studio', 'collab']);

  guard.disconnect();
  assert.equal(mutationObservers[0].disconnected, true, 'disconnect 后观察器必须释放');
});

test('4. 独立页右上角防与系统窗口 × 上下贴死：动态测算 windowControlsInsetTop 且 CSS 顶部预留充足呼吸间距', () => {
  const { doc, win } = createMiniDom({ vw: 1280, vh: 800 });

  // 模拟无独立顶栏行、主区从 top=0 开始，但右上角悬浮系统关闭键占 [0..34px]
  const sheet = doc.createElement('div');
  sheet.className = 'agy-sheet';
  sheet._rect = { left: 240, top: 0, right: 1280, bottom: 800, width: 1040, height: 800 };
  doc.body.appendChild(sheet);

  const closeBtn = doc.createElement('button');
  closeBtn.setAttribute('aria-label', '关闭');
  closeBtn._rect = { left: 1234, top: 0, right: 1280, bottom: 34, width: 46, height: 34 };
  doc.body.appendChild(closeBtn);

  const rect = insightsMod.computeMainContentRect(doc, win, null);
  assert.equal(rect.windowControlsInsetTop, 34, '必须精准测出悬浮关闭按钮侵入高度 34px');

  // 确认独立页 CSS 中使用 max(--ag-si-float-inset-top, --ag-si-win-controls-inset-top) 并提升顶部安全留白至 28px+
  assert.match(
    insightsMod.SIDEBAR_INSIGHTS_HOST_CSS,
    /padding:\s*calc\(28px \+ max\(var\(--ag-si-float-inset-top, 0px\), var\(--ag-si-win-controls-inset-top, 0px\)\)\)/,
    '独立页壳顶部必须结合 windowControlsInsetTop 预留至少 28px 呼吸留白'
  );
});

function makeSyntheticRequests(count) {
  const baseTs = Date.now() - count * 10000;
  return Array.from({ length: count }, (_, idx) => ({
    callId: `call_${String(idx + 1).padStart(4, '0')}`,
    cascadeId: `sess_${idx % 5}`,
    sessionTitle: `验证会话 #${idx % 5}`,
    source: idx % 4 === 0 ? 'cli' : 'desktop',
    timestamp: baseTs + idx * 10000,
    modelKey: idx % 3 === 0 ? 'gemini-3.5-flash' : 'gemini-3.5-pro-high',
    inputTokens: 1200 + idx * 10,
    cacheReadTokens: idx % 7 === 0 ? 0 : 18000,
    outputTokens: 320 + idx,
    durationSec: 3.4,
    ttftSec: 0.9,
    streamingSec: 2.5,
    isPriced: true,
    costUSD: 0.015 + idx * 0.0001,
    outcomeStatus: idx % 19 === 0 ? 'error' : 'success',
    error: idx % 19 === 0 ? 'timeout' : ''
  }));
}

test('5. requests-table.js 大列表（>150 条）优化：自动开启 content-visibility、全量签名跳过、单行原地 Patch 与行节点复用', () => {
  const { doc, win } = createMiniDom();
  const mount = doc.createElement('div');
  doc.body.appendChild(mount);

  const records = makeSyntheticRequests(220);
  const tbl = requestsTableMod.createRequestsTable(mount, {
    document: doc,
    window: win,
    sortDropdownMod,
    initialWidth: 1180,
    initialRecords: records
  });

  // 翻页加载至 200 条（> LARGE_LIST_ROW_THRESHOLD = 150）
  tbl.loadNextPage();
  const st1 = tbl.getState();
  assert.equal(st1.renderedCount, 200);
  assert.equal(st1.perfStats.largeListOptimized, true, '超过 150 条必须激活大列表优化标志');
  const tableEl = tbl.shadow.querySelector('table.rt-table');
  assert.equal(tableEl.getAttribute('data-rt-large'), 'true');

  // 5a. 相同数据重复 update 必须命中全量签名跳过，零 DOM 重建
  const rebuildBefore = st1.perfStats.domRebuildCount;
  const skipBefore = st1.perfStats.renderSkipCount;
  tbl.update({ records });
  const st2 = tbl.getState();
  assert.equal(st2.perfStats.domRebuildCount, rebuildBefore, '无变化轮询不得重建 DOM');
  assert.equal(st2.perfStats.renderSkipCount, skipBefore + 1, '无变化轮询必须命中全量签名跳过');

  // 5b. 仅修改第 1 条记录（模拟 streaming 输出增长）：必须走原地单行 Patch，其余 199 行 100% 复用旧 DOM
  const tbody = tbl.shadow.querySelector('[data-rt-tbody]');
  const rowsBefore = tbody.querySelectorAll('tr.rt-row');
  const secondRowRef = rowsBefore[1];

  const updated = records.slice();
  updated[updated.length - 1] = { ...updated[updated.length - 1], outputTokens: 9999 };
  tbl.update({ records: updated });

  const st3 = tbl.getState();
  const rowsAfter = tbody.querySelectorAll('tr.rt-row');
  assert.equal(st3.perfStats.inPlacePatchCount, 1, '仅单行数值变动必须走同键局部单行 Patch');
  assert.equal(st3.perfStats.domRebuildCount, rebuildBefore, '单行 Patch 不得触发全表重建');
  assert.ok(st3.perfStats.rowReuseCount >= 199, `其余 199 行必须零新建复用 (实测=${st3.perfStats.rowReuseCount})`);
  assert.strictEqual(rowsAfter[1], secondRowRef, '未变动行必须保持原有 DOM 引用');

  tbl.destroy();
});

test('6. requests-table.js 显式虚拟滚动模式（virtualize: true / setVirtualize）：220 条仅渲染可视窗切片且窄宽同步占位行 colspan', () => {
  const { doc, win } = createMiniDom();
  const mount = doc.createElement('div');
  doc.body.appendChild(mount);

  const records = makeSyntheticRequests(220);
  const tbl = requestsTableMod.createRequestsTable(mount, {
    document: doc,
    window: win,
    sortDropdownMod,
    initialWidth: 1180,
    virtualize: true,
    initialRecords: records
  });

  tbl.loadNextPage(); // 200 条可见 -> 触发虚拟窗切片
  const tbody = tbl.shadow.querySelector('[data-rt-tbody]');
  const domRows = tbody.querySelectorAll('tr.rt-row');
  const spacers = tbody.querySelectorAll('tr.rt-vspacer');
  const st = tbl.getState();

  assert.equal(st.perfStats.virtualWindowActive, true, '虚拟滚动窗口必须激活');
  assert.ok(domRows.length > 0 && domRows.length < 60, `虚拟窗应仅挂载可视区 + 缓冲切片 (实测=${domRows.length} 行)`);
  assert.ok(spacers.length >= 1, '必须渲染虚拟占位行以维持真实滚动条高度');

  // 缩窄容器宽度（700px 隐藏 4 列 -> 剩余 5 列），验证占位行 colspan 同步更新
  tbl.setWidth(700);
  for (const sp of tbody.querySelectorAll('tr.rt-vspacer td')) {
    assert.equal(sp.getAttribute('colspan'), '5', '窄宽隐藏列后虚拟占位行 colspan 必须同步为 5');
  }

  // 运行时切回普通模式
  tbl.setVirtualize(false);
  assert.equal(tbl.getState().perfStats.virtualWindowActive, false);
  assert.equal(tbody.querySelectorAll('tr.rt-row').length, 200);

  tbl.destroy();
});

test('7. D:/Downloads/三界面重构预览/ 10 个单文件离线 HTML 交付完整性、零 CDN 与零彩色 Emoji 守卫', (t) => {
  const previewDir = 'D:/Downloads/三界面重构预览';
  if (!fs.existsSync(previewDir)) {
    t.skip('非本机交付环境跳过 D:/Downloads 预览目录校验');
    return;
  }

  const expectedFiles = [
    '00-三界面九版重构总览导航台.html',
    '01-上下文解剖-版本A-空间树图与膨胀猎手版.html',
    '02-上下文解剖-版本B-分层解剖刀与双栏对比版.html',
    '03-上下文解剖-版本C-极客内存映射与轮次热力版.html',
    '04-请求流谱-版本A-财务账单与断缓诊断流版.html',
    '05-请求流谱-版本B-高密瀑布甘特与吞吐脉冲版.html',
    '06-请求流谱-版本C-对话气泡联动时间轴版.html',
    '07-时间线-版本A-多轨泳道行车记录仪版.html',
    '08-时间线-版本B-极简垂直故事流与里程碑版.html',
    '09-时间线-版本C-命令与文件变更因果图谱版.html'
  ];

  // 禁止外部 CDN 脚本/样式与 Windows 彩色 Emoji（U+1F300~U+1FAFF）
  const externalCdnRe = /https?:\/\/(?:cdn\.|unpkg\.com|fonts\.googleapis\.com|cdnjs\.)/i;
  const emojiRe = /[\u{1F300}-\u{1FAFF}]/u;

  for (const fname of expectedFiles) {
    const fullPath = path.join(previewDir, fname);
    assert.equal(fs.existsSync(fullPath), true, `缺少预览文件: ${fname}`);
    const content = fs.readFileSync(fullPath, 'utf8');
    assert.ok(content.length >= 6000, `${fname} 体积过小 (${content.length} chars)，疑似未完整生成`);
    assert.match(content, /<!DOCTYPE html>/i, `${fname} 必须为完整单文件 HTML`);
    assert.match(content, /data-theme="dark"/, `${fname} 必须支持深浅主题切换`);
    assert.equal(externalCdnRe.test(content), false, `${fname} 严禁引用外部 CDN`);
    assert.equal(emojiRe.test(content), false, `${fname} 严禁包含 Windows 彩色 Emoji`);
  }
});
