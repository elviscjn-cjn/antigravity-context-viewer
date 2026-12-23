'use strict';
/**
 * 右栏精简模式全面单元测试 (meter-compact-right-pane.test.js)
 * 覆盖：
 * 1. 压缩线观测学习：同模型+同窗口最近最多 5 次中位数、优先级（宿主阈值 > 观测中位数 > 无观测不画线）、
 *    防模型切换/跨会话/重复事件误记、本地持久化与恢复。
 * 2. 预测逻辑：明确区分窗口剩余 vs 距离自动压缩、<= 15% 温和预警、最近 5 轮至少 2 次可比正增长才估轮数、
 *    无压缩线且 >= 95% 硬上限警示。
 * 3. 七类与官方分段归一化：用户/助手合并为「消息」且下钻保留区分、工具结果与工具定义分开、
 *    MCP/系统工具仅在可靠数据下拆分且严禁父子重复加总、实报/估算/未归因标注、延迟加载单列且不计入已占用、
 *    缺字段显未知真零显零。
 * 4. 额度视图：单账号脱敏、仅适用额度池 5H/7D、30%/10% 阈值分级与文字标记、仅开启自动切号时显示实际阈值、
 *    失败/陈旧/未登录/自动查询关闭状态。
 * 5. 原生「概览」右栏自然文档流挂载、新增后台任务后仍居末尾、单实例去重、悬停与键盘聚焦联动、
 *    一次展开细项、模式切换菜单与卸载后监听器计数归零。
 * 6. collector 偏好持久化：displayMode ('compact'/'full') 与 compactionLineObservations 落盘且不破坏 sessionCockpitLayout。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const compactMod = require('../src/renderer/compact-right-pane.js');
const rpMod = require('../src/renderer/right-pane-session.js');
const collector = require('../lib/meter-collector.js');

// 轻量可审计 DOM 桩（支持 childList MutationObserver、事件监听器计数、focus/click/mouseenter）
function createMockDom() {
  const observers = [];
  class MockClassList {
    constructor(el) { this._el = el; this._set = new Set(); }
    add(...cls) { cls.forEach(c => this._set.add(c)); this._sync(); }
    remove(...cls) { cls.forEach(c => this._set.delete(c)); this._sync(); }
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

  class MockNode {
    constructor(tag, doc) {
      this.tagName = String(tag || 'DIV').toUpperCase();
      this.ownerDocument = doc;
      this.parentElement = null;
      this.children = [];
      this.attributes = new Map();
      this.style = {};
      this.hidden = false;
      this.disabled = false;
      this.tabIndex = -1;
      this._className = '';
      this.classList = new MockClassList(this);
      this._textContent = '';
      this.title = '';
      this._listeners = new Map();
    }
    get id() { return this.attributes.get('id') || ''; }
    set id(v) { this.attributes.set('id', String(v || '')); }
    get className() { return this._className; }
    set className(v) { this._className = String(v || ''); this.classList._fromStr(v); }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.body || cur === this.ownerDocument.head) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    get childElementCount() { return this.children.filter(c => c instanceof MockNode).length; }
    get lastElementChild() {
      const els = this.children.filter(c => c instanceof MockNode);
      return els.length ? els[els.length - 1] : null;
    }
    get nextSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 && idx + 1 < this.parentElement.children.length ? this.parentElement.children[idx + 1] : null;
    }
    getBoundingClientRect() {
      return this.hidden ? { left: 0, top: 0, width: 0, height: 0 } : { left: 960, top: 12, width: 28, height: 24 };
    }
    get textContent() {
      if (!this.children.length) return this._textContent;
      return this.children.map(c => c.textContent ?? c.nodeValue ?? '').join('');
    }
    set textContent(v) {
      this.children = [];
      this._textContent = String(v ?? '');
    }
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
    hasAttribute(k) { return this.attributes.has(k); }
    removeAttribute(k) { this.attributes.delete(k); }
    getClientRects() { return this.hidden ? [] : [{ width: 340, height: 600 }]; }
    _notifyObservers() {
      for (const ob of observers) {
        if (ob.active && ob.target === this) {
          ob.cb([{ type: 'childList', target: this }]);
        }
      }
    }
    appendChild(child) {
      if (!child) return child;
      if (child._isFrag) {
        for (const c of child.children.slice()) this.appendChild(c);
        return child;
      }
      if (child.parentElement) {
        const idx = child.parentElement.children.indexOf(child);
        if (idx >= 0) child.parentElement.children.splice(idx, 1);
      }
      child.parentElement = this;
      this.children.push(child);
      this._notifyObservers();
      return child;
    }
    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      if (child.parentElement) {
        const oldIdx = child.parentElement.children.indexOf(child);
        if (oldIdx >= 0) child.parentElement.children.splice(oldIdx, 1);
      }
      const idx = this.children.indexOf(ref);
      child.parentElement = this;
      if (idx >= 0) this.children.splice(idx, 0, child);
      else this.children.push(child);
      this._notifyObservers();
      return child;
    }
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentElement = null;
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    remove() {
      if (!this.parentElement) return;
      const p = this.parentElement;
      const idx = p.children.indexOf(this);
      if (idx >= 0) p.children.splice(idx, 1);
      this.parentElement = null;
      p._notifyObservers();
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    matches(sel) {
      const parts = String(sel || '').split(',').map(s => s.trim()).filter(Boolean);
      return parts.some((p) => {
        if (p.startsWith('#')) return this.id === p.slice(1);
        if (p.startsWith('.')) return this.classList.contains(p.slice(1));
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
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const ch of n.children || []) {
          if (ch instanceof MockNode) {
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
    dispatchEvent(type, ev = {}) {
      const list = (this._listeners.get(type) || []).slice();
      const evt = { type, target: this, preventDefault() {}, stopPropagation() {}, ...ev };
      for (const fn of list) fn(evt);
    }
    click() { this.dispatchEvent('click'); }
    focus() { this.dispatchEvent('focus'); }
    blur() { this.dispatchEvent('blur'); }
  }

  const doc = {
    head: null,
    body: null,
    _docListeners: new Map(),
    createElement(tag) { return new MockNode(tag, doc); },
    createTextNode(txt) { return { nodeValue: String(txt ?? ''), textContent: String(txt ?? ''), parentElement: null }; },
    createDocumentFragment() {
      return {
        _isFrag: true,
        children: [],
        appendChild(c) { this.children.push(c); return c; }
      };
    },
    getElementById(id) { return doc.body.querySelector(`#${id}`) || doc.head.querySelector(`#${id}`) || null; },
    querySelector(sel) { return doc.body.querySelector(sel); },
    querySelectorAll(sel) { return doc.body.querySelectorAll(sel); },
    addEventListener(type, fn) {
      const list = doc._docListeners.get(type) || [];
      list.push(fn);
      doc._docListeners.set(type, list);
    },
    removeEventListener(type, fn) {
      const list = doc._docListeners.get(type) || [];
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    getDocListenerCount() {
      let c = 0;
      for (const l of doc._docListeners.values()) c += l.length;
      return c;
    }
  };
  doc.head = new MockNode('head', doc);
  doc.body = new MockNode('body', doc);

  class MockMutationObserver {
    constructor(cb) { this.cb = cb; this.target = null; this.active = false; observers.push(this); }
    observe(target) { this.target = target; this.active = true; }
    disconnect() { this.active = false; this.target = null; }
  }

  return { doc, MockMutationObserver, getActiveObservers: () => observers.filter(o => o.active).length };
}

test('1. 压缩线观测学习：同模型同窗口最近 5 次中位数、去重与防误记', () => {
  const storeMap = new Map();
  const mockStorage = {
    getItem: (k) => storeMap.get(k) || null,
    setItem: (k, v) => storeMap.set(k, v)
  };
  const store = compactMod.createCompactionLineStore({ storage: mockStorage });

  // 初始无观测不画线
  const th0 = store.getThreshold({ modelKey: 'Gemini 4 Neon', windowTokens: 512000 });
  assert.equal(th0.tokens, null);
  assert.equal(th0.source, 'none');

  // 拒绝模型切换、跨会话、未确认或未下降的观测
  assert.equal(store.recordObservation({
    confirmed: true, modelSwitched: true, sessionId: 's1', modelKey: 'Gemini 4 Neon',
    windowTokens: 512000, beforeTokens: 400000, afterTokens: 80000, eventKey: 'bad-switch'
  }).recorded, false);
  assert.equal(store.recordObservation({
    confirmed: true, prevSessionId: 's0', sessionId: 's1', modelKey: 'Gemini 4 Neon',
    windowTokens: 512000, beforeTokens: 400000, afterTokens: 80000, eventKey: 'bad-cross'
  }).recorded, false);
  assert.equal(store.recordObservation({
    confirmed: false, sessionId: 's1', modelKey: 'Gemini 4 Neon',
    windowTokens: 512000, beforeTokens: 400000, afterTokens: 80000, eventKey: 'bad-unconfirmed'
  }).recorded, false);
  assert.equal(store.getThreshold({ modelKey: 'Gemini 4 Neon', windowTokens: 512000 }).tokens, null);

  // 构造 3 次有效观测：41.8万、42.0万、42.3万 => 中位数精确 42.0万
  for (const [idx, before] of [[1, 418000], [2, 420000], [3, 423000]]) {
    const r = store.recordObservation({
      confirmed: true, sessionId: 's1', modelKey: 'Gemini 4 Neon · High',
      windowTokens: 512000, beforeTokens: before, afterTokens: 86000, eventKey: `ev-${idx}`
    });
    assert.equal(r.recorded, true);
  }
  // 同事件重复刷新不重复计入
  assert.equal(store.recordObservation({
    confirmed: true, sessionId: 's1', modelKey: 'Gemini 4 Neon',
    windowTokens: 512000, beforeTokens: 420000, afterTokens: 86000, eventKey: 'ev-2'
  }).reason, 'duplicate_event');

  const th3 = store.getThreshold({ modelKey: 'Gemini 4 Neon', windowTokens: 512000 });
  assert.equal(th3.tokens, 420000);
  assert.equal(th3.source, 'observed_median');
  assert.equal(th3.sampleCount, 3);

  // 不同模型/不同窗口互不串扰
  assert.equal(store.getThreshold({ modelKey: 'Claude Sonnet', windowTokens: 512000 }).tokens, null);
  assert.equal(store.getThreshold({ modelKey: 'Gemini 4 Neon', windowTokens: 1000000 }).tokens, null);

  // 超过 5 次只保留最近 5 次
  for (const [idx, before] of [[4, 430000], [5, 440000], [6, 450000]]) {
    store.recordObservation({
      confirmed: true, sessionId: 's1', modelKey: 'Gemini 4 Neon',
      windowTokens: 512000, beforeTokens: before, afterTokens: 90000, eventKey: `ev-${idx}`
    });
  }
  const obs = store.getObservations('Gemini 4 Neon', 512000);
  assert.equal(obs.length, 5);
  // 最近 5 次：420k, 423k, 430k, 440k, 450k => 中位数 430k
  assert.equal(store.getThreshold({ modelKey: 'Gemini 4 Neon', windowTokens: 512000 }).tokens, 430000);

  // 宿主原生阈值优先于观测估算
  const thHost = store.getThreshold({ modelKey: 'Gemini 4 Neon', windowTokens: 512000, hostThresholdTokens: 410000 });
  assert.equal(thHost.tokens, 410000);
  assert.equal(thHost.source, 'host');

  // 重启恢复
  const storeReloaded = compactMod.createCompactionLineStore({ storage: mockStorage });
  assert.equal(storeReloaded.getThreshold({ modelKey: 'Gemini 4 Neon', windowTokens: 512000 }).tokens, 430000);
});

test('2. 压缩预测：区分窗口剩余与距压缩线、15% 阈值、至少 2 次可比正增长才估轮数', () => {
  const line = { tokens: 420000, source: 'observed_median', sampleCount: 3, pctOfWindow: 82.03 };

  // 距离 26000 <= 420000 * 0.15 (63000) => 接近压缩；只有 1 次正增长 => 不预测轮数
  const fc1 = compactMod.computeCompactionForecast({
    usedTokens: 394000,
    limitTokens: 512000,
    compactionLine: line,
    annotatedTurns: [
      { record: { stepIndex: 1 }, comparison: { comparable: false, delta: null } },
      { record: { stepIndex: 2 }, comparison: { comparable: true, delta: 14000 } }
    ]
  });
  assert.equal(fc1.distanceToCompactionTokens, 26000);
  assert.equal(fc1.windowRemainingTokens, 118000);
  assert.equal(fc1.isNearCompaction, true);
  assert.equal(fc1.estimatedTurnsLeft, null);

  // 2 次可比正增长（12000、14000 => 均值 13000）=> 约 2 轮
  const fc2 = compactMod.computeCompactionForecast({
    usedTokens: 394000,
    limitTokens: 512000,
    compactionLine: line,
    annotatedTurns: [
      { record: { stepIndex: 1 }, comparison: { comparable: true, delta: 12000 } },
      { record: { stepIndex: 2 }, comparison: { comparable: false, delta: null, reasonCode: 'model_switched' } },
      { record: { stepIndex: 3 }, comparison: { comparable: true, delta: 14000 } }
    ]
  });
  assert.equal(fc2.isNearCompaction, true);
  assert.equal(fc2.estimatedTurnsLeft, 2);

  // 无压缩线且超过 95% => 硬上限警示
  const fcCap = compactMod.computeCompactionForecast({
    usedTokens: 498000,
    limitTokens: 512000,
    compactionLine: { tokens: null, source: 'none' },
    annotatedTurns: []
  });
  assert.equal(fcCap.hasCompactionLine, false);
  assert.equal(fcCap.isNearCompaction, false);
  assert.equal(fcCap.isNearWindowHardCap, true);
  assert.equal(fcCap.distanceToCompactionTokens, null);
  assert.equal(fcCap.windowRemainingTokens, 14000);
});

test('3. 七类与官方分段归一：消息下钻保留区分、工具结果与定义分离、MCP 不重复加总、延迟加载单列、缺字段显未知真零显零', () => {
  // 缺字段显未知，真零显零
  assert.equal(compactMod.formatTokensDisplay(null, 'zh-CN'), '未知');
  assert.equal(compactMod.formatTokensDisplay(undefined, 'en'), 'Unknown');
  assert.equal(compactMod.formatTokensDisplay(0, 'zh-CN'), '0');
  assert.equal(compactMod.formatTokensDisplay(301000, 'zh-CN'), '30.1万');

  const rpDetail = rpMod.computeRightPaneSessionDetail({
    sessionId: 'sess-abc-123456',
    latest: { actual: 301000, budget: 512000, model: 'Gemini 4 Neon' },
    calls: [{
      callId: 'c1', cascadeId: 'sess-abc-123456', stepIndex: 10,
      model: 'Gemini 4 Neon', inputTokens: 31000, cacheReadTokens: 270000, windowTokens: 512000
    }]
  });

  // 官方分段包含 MCP Tools、Tools、Chat Messages(含 user/assistant/tool)、System Prompt 和 Deferred
  const model = compactMod.buildCompactContextModel({
    lang: 'zh-CN',
    theme: 'dark',
    rpDetail,
    dbContext: {
      usedTokens: 301000,
      maxTokens: 512000,
      groups: [
        {
          label: 'Chat Messages',
          tokens: 233000,
          children: [
            { label: 'step 1: USER_INPUT', tokens: 30000 },
            { label: 'step 2: ASSISTANT', tokens: 61000 },
            { label: 'step 3: TOOL_RESULT', tokens: 142000 }
          ]
        },
        { label: 'Tools', tokens: 15000, children: [{ label: 'read_file', tokens: 15000 }] },
        { label: 'MCP Tools', tokens: 11000, children: [{ label: 'mcp_fast', tokens: 11000 }] },
        { label: 'System Prompt', tokens: 24000, children: [] },
        { label: 'MCP Tools (Deferred)', tokens: 149000, deferred: true, children: [] }
      ]
    }
  });

  assert.equal(model.usedTokens, 301000);
  assert.equal(model.limitTokens, 512000);
  assert.equal(model.usedSource, 'reported');
  assert.equal(model.hasReliableToolSourceSplit, true);

  // 所有已占用分段之和精确等于 301000（含 18000 未归因残差，绝不含 149000 延迟加载！）
  const rowSum = model.rows.reduce((s, r) => s + r.tokens, 0);
  assert.equal(rowSum, 301000);

  const msgRow = model.rows.find(r => r.key === 'messages');
  assert.ok(msgRow);
  assert.equal(msgRow.tokens, 91000); // 30000 + 61000
  assert.equal(msgRow.children.length, 2);
  assert.equal(msgRow.children.find(c => c.key === 'user').rawTokens, 30000);
  assert.equal(msgRow.children.find(c => c.key === 'assistant').rawTokens, 61000);

  // 工具结果与工具定义分开
  assert.equal(model.rows.find(r => r.key === 'toolResults').tokens, 142000);
  assert.equal(model.rows.find(r => r.key === 'systemTools').tokens, 15000);
  assert.equal(model.rows.find(r => r.key === 'mcpTools').tokens, 11000);
  assert.equal(model.rows.find(r => r.key === 'unaccounted').tokens, 18000);

  // 延迟加载单列且未加入已占用
  assert.equal(model.deferredItems.length, 1);
  assert.equal(model.deferredItems[0].tokens, 149000);
});

test('4. 额度视图：脱敏账号、5H/7D 分级、仅开启自动切号显示实际阈值、异常态文案', () => {
  assert.equal(compactMod.maskAccountEmail('elvis2006@gmail.com'), 'elv***006');

  const now = Date.now();
  const qView = {
    syncState: 'ok',
    fetchedAtMs: now - 180000,
    planTierName: 'PRO',
    activePool: {
      key: 'gemini',
      title: 'Gemini',
      buckets: [
        { windowKey: '5h', remainingFraction: 0.24, resetAtMs: now + 3720000 },
        { windowKey: 'weekly', remainingFraction: 0.08, resetAtMs: now + 86400000 * 3 }
      ]
    }
  };

  // 未开启自动切号：不显示自动切号阈值
  const qOff = compactMod.buildCompactQuotaModel({
    lang: 'zh-CN',
    quotaView: qView,
    accountEmail: 'elvis2006@gmail.com',
    autoQuotaEnabled: true,
    autoSwitchConfig: { enabled: false, poolKey: 'gemini', windowKey: '5h', thresholdPct: 20 },
    nowMs: now
  });
  assert.equal(qOff.accountDisplay, 'elv***006 · PRO');
  assert.equal(qOff.windows[0].tone, 'warn');
  assert.equal(qOff.windows[0].toneText, '偏低');
  assert.equal(qOff.windows[0].autoSwitchText, '');
  assert.equal(qOff.windows[1].tone, 'bad');
  assert.equal(qOff.windows[1].toneText, '极低');

  // 开启自动切号且匹配 5H：仅 5H 显示实际阈值 20%
  const qOn = compactMod.buildCompactQuotaModel({
    lang: 'zh-CN',
    quotaView: qView,
    accountEmail: 'elvis2006@gmail.com',
    autoQuotaEnabled: false,
    autoSwitchConfig: { enabled: true, targets: [{ poolKey: 'gemini', windowKey: '5h', thresholdPct: 20 }] },
    nowMs: now
  });
  assert.match(qOn.windows[0].autoSwitchText, /20%/);
  assert.equal(qOn.windows[1].autoSwitchText, '');
  assert.equal(qOn.statusText, '自动查询已关闭');

  // 未登录/陈旧态
  const qUnauth = compactMod.buildCompactQuotaModel({ lang: 'zh-CN', quotaView: { syncState: 'unauthenticated' } });
  assert.equal(qUnauth.isUnauth, true);
  assert.equal(qUnauth.statusText, '未登录');
});

test('5. 概览右栏自然文档流挂载、新增任务后保底末尾、单实例、联动高亮、一次展开与卸载归零', () => {
  const { doc, MockMutationObserver, getActiveObservers } = createMockDom();
  const prevMO = global.MutationObserver;
  global.MutationObserver = MockMutationObserver;
  try {
    // 构造原生概览右栏 DOM（审查、后台任务、已修改文件、上传内容）
    const overview = doc.createElement('div');
    overview.setAttribute('data-testid', 'overview-panel');
    const scrollBox = doc.createElement('div');
    scrollBox.className = 'flex flex-col overflow-y-auto divide-y divide-border';
    const secTasks = doc.createElement('div');
    secTasks.textContent = '后台任务 5';
    const secUploads = doc.createElement('div');
    secUploads.textContent = '上传内容 1';
    scrollBox.appendChild(secTasks);
    scrollBox.appendChild(secUploads);
    overview.appendChild(scrollBox);
    doc.body.appendChild(overview);

    let switchedMode = null;
    const ctrl = compactMod.createCompactRightPaneController({
      document: doc,
      onSelectDisplayMode: (m) => { switchedMode = m; }
    });

    const ctxModel = compactMod.buildCompactContextModel({
      lang: 'zh-CN',
      theme: 'dark',
      rpDetail: {
        sessionId: 's-live', usedTokens: 301000, usedSource: 'reported',
        limitTokens: 512000, modelKey: 'gemini 4 neon', recentTurns: []
      },
      dbContext: {
        usedTokens: 301000,
        maxTokens: 512000,
        groups: [
          { label: 'Chat Messages', tokens: 91000, children: [{ label: 'USER_INPUT', tokens: 30000 }, { label: 'ASSISTANT', tokens: 61000 }] },
          { label: 'Tools', tokens: 26000, children: [] }
        ]
      },
      compactionLine: { tokens: 420000, source: 'observed_median', sampleCount: 3 }
    });
    const qModel = compactMod.buildCompactQuotaModel({
      lang: 'zh-CN',
      accountEmail: 'elvis123@gmail.com',
      quotaView: {
        syncState: 'ok', fetchedAtMs: Date.now() - 60000, planTierName: 'PRO',
        activePool: { key: 'gemini', title: 'Gemini', buckets: [{ windowKey: '5h', remainingFraction: 0.59 }, { windowKey: 'weekly', remainingFraction: 0.89 }] }
      }
    });

    const res = ctrl.render(ctxModel, qModel);
    assert.equal(res.mounted, true);
    assert.equal(ctrl.getState().instanceCount, 1);
    assert.equal(scrollBox.lastElementChild.id, compactMod.COMPACT_ROOT_ID);

    // 宿主新增一个后台任务 section 到 scrollBox 末尾 => 观察器自动将精简面板保底留在自然文档流末尾
    const newTask = doc.createElement('div');
    newTask.textContent = '后台任务 6';
    scrollBox.appendChild(newTask);
    assert.equal(scrollBox.lastElementChild.id, compactMod.COMPACT_ROOT_ID);
    assert.equal(ctrl.getState().instanceCount, 1);

    // 键盘聚焦联动高亮与点击一次展开消息下钻
    const msgRow = doc.querySelector('[data-cp-row-key="messages"]');
    const msgSeg = doc.querySelector('[data-cp-seg-key="messages"]');
    assert.ok(msgRow && msgSeg);
    msgRow.focus();
    assert.equal(msgSeg.classList.contains('is-hl'), true);
    msgRow.blur();
    assert.equal(msgSeg.classList.contains('is-hl'), false);

    msgRow.click();
    const detail = doc.querySelector('[data-testid="ag-compact-detail-messages"]');
    assert.ok(detail);
    assert.match(detail.textContent, /助手消息/);
    assert.match(detail.textContent, /用户消息/);

    // 折叠与展开上下文下拉栏（不再弹模式菜单）
    assert.equal(doc.querySelector('[data-testid="ag-compact-mode-menu"]'), null);
    const ctxToggle = doc.querySelector('[data-testid="ag-compact-context-toggle"]');
    assert.ok(ctxToggle);
    assert.equal(ctxToggle.getAttribute('aria-expanded'), 'true');
    assert.equal(doc.querySelector('[data-testid="ag-compact-context-body"]').hidden, false);
    ctxToggle.click();
    assert.equal(doc.querySelector('[data-testid="ag-compact-context-toggle"]').getAttribute('aria-expanded'), 'false');
    assert.equal(doc.querySelector('[data-testid="ag-compact-context-body"]').hidden, true);
    doc.querySelector('[data-testid="ag-compact-context-toggle"]').click();
    assert.equal(doc.querySelector('[data-testid="ag-compact-context-body"]').hidden, false);

    // 精简模式卡片内不再渲染多余的「⇄ 完整模式」按钮，仅通过右上角概览顶栏唯一切换键切回完整模式
    assert.equal(doc.querySelector('[data-testid="ag-compact-header-switch-full"]'), null);
    assert.equal(doc.querySelector('[data-testid="ag-compact-switch-full"]'), null);
    const headerBar = doc.createElement('div');
    const ovAnchorBtn = doc.createElement('button');
    ovAnchorBtn.setAttribute('aria-label', '切换概览面板');
    headerBar.appendChild(ovAnchorBtn);
    doc.body.appendChild(headerBar);
    const ovModeCtrl = compactMod.createOverviewModeToggleController({
      document: doc,
      onToggleDisplayMode: () => { switchedMode = 'full'; }
    });
    ovModeCtrl.sync({ displayMode: 'compact', lang: 'zh-CN', theme: 'dark' });
    const topRightToggle = doc.querySelector('#ag-overview-mode-toggle-btn');
    assert.ok(topRightToggle);
    topRightToggle.click();
    assert.equal(switchedMode, 'full');
    ovModeCtrl.dispose();
    headerBar.remove();

    // 卸载后所有观察器、定时器与文档监听器严格归零
    ctrl.unmount();
    assert.equal(ctrl.getListenerStats().observerCount, 0);
    assert.equal(ctrl.getListenerStats().listenerCount, 0);
    assert.equal(ctrl.getListenerStats().timerCount, 0);
    assert.equal(getActiveObservers(), 0);
    assert.equal(doc.getDocListenerCount(), 0);
    assert.equal(doc.querySelectorAll(`[data-ag-compact-right-pane="true"]`).length, 0);
  } finally {
    global.MutationObserver = prevMO;
  }
});

test('6. collector 持久化 displayMode 与 compactionLineObservations 且不破坏 sessionCockpitLayout', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-compact-settings-'));
  try {
    // 先保存老用户完整模式布局
    collector.savePluginSettings({
      sessionCockpitLayout: {
        presetId: 'cockpit',
        widgets: [
          { id: 'overview-kpi', visible: true, span: 12 },
          { id: 'context-inspector', visible: true, span: 6 }
        ]
      }
    }, { agDir: tmpDir });

    // 切到精简模式并保存压缩线观测
    const obsDump = {
      schemaVersion: 1,
      buckets: {
        'gemini 4 neon::512000': [
          { eventKey: 'e1', sessionId: 's1', modelKey: 'gemini 4 neon', windowTokens: 512000, beforeTokens: 420000, afterTokens: 86000, releasedTokens: 334000, timestamp: 1733500000000 }
        ]
      }
    };
    collector.savePluginSettings({
      displayMode: 'compact',
      compactionLineObservations: obsDump
    }, { agDir: tmpDir });

    const loaded = collector.getPluginSettings({ agDir: tmpDir });
    assert.equal(loaded.displayMode, 'compact');
    assert.deepEqual(loaded.compactionLineObservations, obsDump);
    assert.ok(loaded.sessionCockpitLayout);
    assert.equal(loaded.sessionCockpitLayout.widgets[0].id, 'overview-kpi');

    // 切回完整模式，老布局完好无损
    collector.savePluginSettings({ displayMode: 'full' }, { agDir: tmpDir });
    const loadedFull = collector.getPluginSettings({ agDir: tmpDir });
    assert.equal(loadedFull.displayMode, 'full');
    assert.equal(loadedFull.sessionCockpitLayout.widgets[0].id, 'overview-kpi');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('7. 概览旁常驻精简/完整快捷开关：精确挂载在切换概览面板按钮正左侧、双态切换与卸载归零', () => {
  const { doc } = createMockDom();
  const headerBar = doc.createElement('div');
  const openIdeBtn = doc.createElement('button');
  openIdeBtn.textContent = '打开 IDE';
  const ovToggleBtn = doc.createElement('button');
  ovToggleBtn.setAttribute('aria-label', '切换概览面板');
  headerBar.appendChild(openIdeBtn);
  headerBar.appendChild(ovToggleBtn);
  doc.body.appendChild(headerBar);

  let mode = 'full';
  const ctrl = compactMod.createOverviewModeToggleController({
    document: doc,
    onToggleDisplayMode: () => { mode = mode === 'compact' ? 'full' : 'compact'; }
  });

  // 完整模式下挂载于「切换概览面板」按钮正左侧，且使用纯图标形态（无「精简」文字）
  const r1 = ctrl.sync({ displayMode: mode, lang: 'zh-CN', theme: 'dark' });
  assert.equal(r1.mounted, true);
  const toggleBtn = doc.querySelector('[data-testid="ag-overview-mode-toggle"]');
  assert.ok(toggleBtn);
  assert.equal(toggleBtn.nextSibling, ovToggleBtn);
  assert.equal(toggleBtn.getAttribute('data-active'), null);
  assert.equal(toggleBtn.getAttribute('aria-pressed'), null);
  assert.equal(toggleBtn.getAttribute('data-state'), null);
  assert.equal(toggleBtn.getAttribute('data-mode-icon'), 'full');
  assert.equal(String(toggleBtn.textContent || '').includes('精简'), false, '切换按钮应使用纯图标而非文字标签');
  assert.equal(toggleBtn.getAttribute('title'), null, '纯图标按钮改用原生同款胶囊 Tooltip，不应保留系统原生 title 属性');
  assert.ok(toggleBtn.getAttribute('aria-label'), '纯图标按钮须保留可读的 aria-label');

  // 点击切换到精简模式并同步图标态（不写 aria-pressed / data-active 避免触发宿主蓝底）
  toggleBtn.click();
  assert.equal(mode, 'compact');
  ctrl.sync({ displayMode: mode, lang: 'zh-CN', theme: 'light' });
  assert.equal(toggleBtn.getAttribute('data-active'), null);
  assert.equal(toggleBtn.getAttribute('aria-pressed'), null);
  assert.equal(toggleBtn.getAttribute('data-state'), null);
  assert.equal(toggleBtn.getAttribute('data-mode-icon'), 'compact');
  assert.equal(toggleBtn.getAttribute('data-theme'), 'light');

  // 重复同步不产生重复实例
  ctrl.sync({ displayMode: mode, lang: 'zh-CN', theme: 'light' });
  assert.equal(doc.querySelectorAll('[data-ag-overview-mode-toggle="true"]').length, 1);

  // 首次进入客户端一次性引导 UI：锚定右上角切换图标，点击「知道了」后关闭且不再重复弹出
  let dismissCount = 0;
  const guideCtrl = compactMod.createModeToggleOnboardingGuideController({
    document: doc,
    window: { innerWidth: 1280, addEventListener() {}, removeEventListener() {} },
    getAnchorEl: () => ctrl.getButtonEl(),
    onDismiss: () => { dismissCount += 1; }
  });
  const g1 = guideCtrl.sync({ shouldShow: true, lang: 'zh-CN', theme: 'dark' });
  assert.equal(g1.visible, true);
  const guideNode = doc.querySelector('[data-testid="ag-mode-toggle-onboarding-guide"]');
  assert.ok(guideNode, '首次引导卡片应成功渲染');
  assert.equal(toggleBtn.getAttribute('data-guide-highlight'), 'true', '引导展示期间目标图标应高亮');
  const okBtn = guideNode.querySelector('[data-testid="ag-mode-toggle-guide-ok"]');
  assert.ok(okBtn);
  okBtn.click();
  assert.equal(dismissCount, 1);
  assert.equal(guideCtrl.isDismissed(), true);
  assert.equal(doc.querySelector('[data-testid="ag-mode-toggle-onboarding-guide"]'), null);
  assert.equal(toggleBtn.getAttribute('data-guide-highlight'), null);
  assert.equal(guideCtrl.getListenerStats().listenerCount, 0);
  const g2 = guideCtrl.sync({ shouldShow: true, lang: 'zh-CN', theme: 'dark' });
  assert.equal(g2.visible, false, '关闭后同一周期内不得再次弹出');
  guideCtrl.dispose();

  // 卸载后监听与节点全部归零
  ctrl.dispose();
  assert.equal(ctrl.getListenerStats().listenerCount, 0);
  assert.equal(ctrl.getListenerStats().mounted, false);
  assert.equal(doc.querySelectorAll('[data-ag-overview-mode-toggle="true"]').length, 0);
});

test('8. 精简右栏新增自动压缩可选值、手动压缩按钮与折叠式模型上下文长度控件', () => {
  const { doc, MockMutationObserver } = createMockDom();
  const prevMO = global.MutationObserver;
  global.MutationObserver = MockMutationObserver;

  try {
    const overviewPanel = doc.createElement('div');
    overviewPanel.setAttribute('data-testid', 'overview-panel');
    const scrollBox = doc.createElement('div');
    scrollBox.className = 'flex flex-col overflow-y-auto w-full flex-grow min-h-0';
    overviewPanel.appendChild(scrollBox);
    doc.body.appendChild(overviewPanel);

    const calls = { autoCompact: [], manual: 0, scope: [], saveCtx: [], restore: 0, restart: 0 };
    const ctrl = compactMod.createCompactRightPaneController({
      document: doc,
      onSaveAutoCompact: (v) => calls.autoCompact.push(v),
      onTriggerManualCompact: () => { calls.manual += 1; },
      onSetContextScope: (s) => calls.scope.push(s),
      onSaveContextLength: (p) => calls.saveCtx.push(p),
      onRestoreContextUnlock: () => { calls.restore += 1; },
      onRestartHost: () => { calls.restart += 1; }
    });

    const ctxModel = compactMod.buildCompactContextModel({
      lang: 'zh-CN',
      theme: 'dark',
      latest: { actual: 180000, budget: 512000, model: 'Gemini 4 Neon' }
    });
    ctxModel.controls = {
      autoCompact: { enabled: false, threshold: 85, busy: false },
      manualCompact: { busy: false, available: true, feedbackText: '' },
      contextLength: {
        scope: 'per_model',
        targetLabel: 'Gemini 4 Neon',
        activeMode: 'fixed',
        activeLimit: 512000,
        modelMaxTokens: 983040,
        summaryBadge: '512K · 动态跟随',
        baseStatusBadge: '动态跟随 (已生效)',
        baseStatusTone: 'ok',
        needsRestart: false,
        hostSupportsRestart: true,
        applyDisabled: false,
        canRestore: true,
        busy: false,
        feedbackText: ''
      }
    };
    const qModel = compactMod.buildCompactQuotaModel({ lang: 'zh-CN', quotaView: null });

    ctrl.render(ctxModel, qModel, { force: true });

    // 默认折叠状态：自动压缩显示「自动」、模型上下文长度默认收起仅单行
    const acTrigger = doc.querySelector('[data-testid="ag-compact-autocompact-trigger"]');
    assert.ok(acTrigger && acTrigger.textContent.includes('自动'));
    assert.equal(doc.querySelector('[data-testid="ag-compact-ctxlen-panel"]'), null);

    // 打开自动压缩菜单（512K 窗口 -> 48万/40万/35万/30万）并选择 40万 (78%)，当前 180K 不触发立即压缩
    acTrigger.click();
    const btn40w = doc.querySelector('[data-testid="ag-compact-autocompact-78"]');
    assert.ok(btn40w && btn40w.textContent.includes('40万'));
    assert.equal(btn40w.textContent.includes('将立即压缩'), false);
    btn40w.click();
    assert.deepEqual(calls.autoCompact[0], { enabled: true, threshold: 78, triggerImmediately: false });

    // 当已用 380K / 512K (74.2%) 时，35万 (68%) 与 30万 (59%) 标注「将立即压缩」，点击传 triggerImmediately: true
    const highCtx = compactMod.buildCompactContextModel({
      lang: 'zh-CN',
      theme: 'dark',
      latest: { actual: 380000, budget: 512000, model: 'Gemini 4 Neon' }
    });
    highCtx.controls = ctxModel.controls;
    ctrl.render(highCtx, qModel, { force: true });
    doc.querySelector('[data-testid="ag-compact-autocompact-trigger"]').click();
    const btn35w = doc.querySelector('[data-testid="ag-compact-autocompact-68"]');
    assert.ok(btn35w && btn35w.textContent.includes('35万') && btn35w.textContent.includes('将立即压缩'));
    btn35w.click();
    assert.deepEqual(calls.autoCompact[1], { enabled: true, threshold: 68, triggerImmediately: true });

    // 验证 1M 窗口 76.3万已用下的档位与「将立即压缩」判定
    const presets1m = compactMod.buildAutoCompactPresets(1000000, 763000, 'zh-CN');
    assert.deepEqual(
      presets1m.map(p => ({ label: p.label, pct: p.pct, now: p.willCompactNow })),
      [
        { label: '95万', pct: 95, now: false },
        { label: '80万', pct: 80, now: false },
        { label: '65万', pct: 65, now: true },
        { label: '50万', pct: 50, now: true }
      ]
    );

    // 验证自定义阈值解析与下拉内「自定义…」原地输入提交（支持百分比与万/K 简写）
    assert.deepEqual(compactMod.parseAutoCompactCustomInput('82%', 512000), { ok: true, pct: 82, tokens: 419840 });
    assert.deepEqual(compactMod.parseAutoCompactCustomInput('42万', 512000), { ok: true, pct: 82, tokens: 420000 });
    assert.deepEqual(compactMod.parseAutoCompactCustomInput('400k', 512000), { ok: true, pct: 78, tokens: 400000 });
    assert.equal(compactMod.parseAutoCompactCustomInput('40%', 512000).ok, false);
    assert.equal(compactMod.parseAutoCompactCustomInput('100', 512000).ok, false);
    assert.equal(compactMod.parseAutoCompactCustomInput('abc', 512000).ok, false);

    // 在高占用 380K/512K (74.2%) 状态下点开「自定义…」并输入 62% -> triggerImmediately: true
    doc.querySelector('[data-testid="ag-compact-autocompact-trigger"]').click();
    const openCustomBtn = doc.querySelector('[data-testid="ag-compact-autocompact-custom-open"]');
    assert.ok(openCustomBtn);
    openCustomBtn.click();
    const customInp = doc.querySelector('[data-testid="ag-compact-autocompact-input"]');
    const customOk = doc.querySelector('[data-testid="ag-compact-autocompact-apply"]');
    assert.ok(customInp && customOk);
    customInp.value = '62%';
    customInp.dispatchEvent('input');
    customOk.click();
    assert.deepEqual(calls.autoCompact[2], { enabled: true, threshold: 62, triggerImmediately: true });

    // 点击手动压缩按钮
    const manualBtn = doc.querySelector('[data-testid="ag-compact-manual-btn"]');
    assert.ok(manualBtn);
    manualBtn.click();
    assert.equal(calls.manual, 1);

    // 展开模型上下文长度面板，切换预设 256K 并点击「保存并解锁」与「还原底座」
    const lenToggle = doc.querySelector('[data-testid="ag-compact-ctxlen-toggle"]');
    lenToggle.click();
    assert.ok(doc.querySelector('[data-testid="ag-compact-ctxlen-panel"]'));
    doc.querySelector('[data-testid="ag-compact-ctxlen-preset-256k"]').click();
    doc.querySelector('[data-testid="ag-compact-ctxlen-apply"]').click();
    assert.deepEqual(calls.saveCtx[0], { mode: 'fixed', limitTokens: 256000, applyUnlock: true });

    doc.querySelector('[data-testid="ag-compact-ctxlen-restore"]').click();
    assert.equal(calls.restore, 1);

    doc.querySelector('[data-testid="ag-compact-ctxlen-scope-unified"]').click();
    assert.deepEqual(calls.scope, ['unified']);

    ctrl.dispose();
  } finally {
    global.MutationObserver = prevMO;
  }
});

test('9. 开关概览面板彻底销毁重建后自动极速重挂，卸载后监听器与定时器全归零', async () => {
  const { doc, MockMutationObserver } = createMockDom();
  const prevMO = global.MutationObserver;
  global.MutationObserver = MockMutationObserver;

  try {
    const ovBtn = doc.createElement('button');
    ovBtn.setAttribute('aria-label', '切换概览面板');
    doc.body.appendChild(ovBtn);

    const makeOverview = () => {
      const ov = doc.createElement('div');
      ov.setAttribute('data-testid', 'overview-panel');
      const sb = doc.createElement('div');
      sb.className = 'flex flex-col overflow-y-auto w-full flex-grow min-h-0';
      ov.appendChild(sb);
      doc.body.appendChild(ov);
      return { ov, sb };
    };

    const first = makeOverview();
    const ctrl = compactMod.createCompactRightPaneController({ document: doc });
    const ctxModel = compactMod.buildCompactContextModel({
      lang: 'zh-CN', theme: 'dark',
      latest: { actual: 120000, budget: 512000, model: 'Gemini 4 Neon' }
    });
    const qModel = compactMod.buildCompactQuotaModel({ lang: 'zh-CN', quotaView: null });

    assert.equal(ctrl.render(ctxModel, qModel).mounted, true);
    assert.equal(first.sb.lastElementChild.id, compactMod.COMPACT_ROOT_ID);

    // 模拟宿主彻底关闭并销毁概览面板
    first.ov.remove();
    assert.equal(ctrl.getState().mounted, false);

    // 模拟用户再次点击原生「切换概览面板」按钮并由宿主新建概览 DOM
    const second = makeOverview();
    // 模拟文档捕获点击事件
    const clickList = doc._docListeners.get('click') || [];
    for (const fn of clickList.slice()) fn({ target: ovBtn });

    await new Promise(r => setTimeout(r, 60));
    assert.equal(ctrl.getState().mounted, true);
    assert.equal(ctrl.getState().instanceCount, 1);
    assert.equal(second.sb.lastElementChild.id, compactMod.COMPACT_ROOT_ID);

    // 卸载后监听器与所有重挂定时器严格归零
    ctrl.dispose();
    const stats = ctrl.getListenerStats();
    assert.equal(stats.observerCount, 0);
    assert.equal(stats.listenerCount, 0);
    assert.equal(stats.timerCount, 0);
  } finally {
    global.MutationObserver = prevMO;
  }
});

test('10. 官方分段精准拆出 MCP 工具/指令/记忆文件/延迟加载，且官方弹窗与 Swarm 同级插件菜单桥正常挂载卸载', () => {
  const { doc } = createMockDom();

  // 1) 官方 dbContext + envInventory 精确拆源且不重复加总
  const dbContext = {
    usedTokens: 257267,
    maxTokens: 512000,
    groups: [
      { label: 'System Prompt', tokens: 1185, children: [{ label: 'identity', tokens: 99 }, { label: 'guidelines', tokens: 1086 }] },
      { label: 'Mcp Tools', tokens: 168, children: [{ label: 'mcp_servers', tokens: 168 }] },
      { label: 'Skills', tokens: 13330, children: [{ label: 'skills', tokens: 13330 }] },
      { label: 'Rules', tokens: 16087, children: [{ label: 'user_rules', tokens: 16087 }] },
      {
        label: 'Tools',
        tokens: 2000,
        children: [
          { label: 'read_file', tokens: 300 },
          { label: 'run_command', tokens: 700 },
          { label: 'mcp_agy-fast_fast_batch_search', tokens: 550 },
          { label: 'mcp_agy-fast_fast_apply_edits', tokens: 450 }
        ]
      },
      { label: 'Chat Messages', tokens: 224497, children: [{ label: '1: USER_INPUT', tokens: 4497 }, { label: '2: PLANNER_RESPONSE', tokens: 220000 }] }
    ]
  };
  const envInventory = {
    mcpTools: [
      { server: 'agy-fast_fast', tool: 'batch_search', fullName: 'mcp_agy-fast_fast_batch_search', estimatedTokens: 550 },
      { server: 'agy-fast_fast', tool: 'apply_edits', fullName: 'mcp_agy-fast_fast_apply_edits', estimatedTokens: 450 },
      { server: 'chrome_devtools', tool: 'click', fullName: 'mcp_chrome_devtools_click', estimatedTokens: 600 },
      { server: 'linear_linear', tool: 'list_issues', fullName: 'mcp_linear_linear_list_issues', estimatedTokens: 900 }
    ],
    mcpInstructions: [{ server: 'linear_linear', name: 'linear_linear/instructions.md', estimatedTokens: 897 }],
    memoryFiles: [
      { name: 'elvis-global-full.md', scope: 'user', estimatedTokens: 5662 },
      { name: 'AGENTS.md', scope: 'plugin:agy-fast', estimatedTokens: 1821 }
    ],
    skillsCount: 101
  };
  const model = compactMod.buildCompactContextModel({
    lang: 'zh-CN',
    theme: 'dark',
    latest: { actual: 257267, budget: 512000, model: 'Gemini 4 Neon' },
    dbContext,
    envInventory
  });

  const byKey = Object.fromEntries(model.rows.map(r => [r.key, r]));
  assert.equal(byKey.systemTools.tokens, 1000);
  assert.equal(byKey.mcpTools.tokens, 1000);
  assert.equal(byKey.mcpInstructions.tokens, 168);
  assert.equal(byKey.memoryFiles.tokens, 16087);
  assert.equal(byKey.skills.tokens, 13330);
  // 严格不重复加总：总分类之和 === 257267
  const sumUsed = model.rows.reduce((s, r) => s + r.tokens, 0);
  assert.equal(sumUsed, 257267);
  // 2 个未加载 MCP 工具进入延迟加载（600+900=1500），不计入已占用
  assert.equal(model.deferredItems.length, 1);
  assert.equal(model.deferredItems[0].tokens, 1500);
  assert.deepEqual(model.inventoryLists.map(x => [x.key, x.count]), [
    ['mcp_tools', 2],
    ['memory_files', 2],
    ['deferred_mcp', 2]
  ]);

  // 2) 官方原生上下文弹窗细分渲染器
  const pop = doc.createElement('div');
  pop.setAttribute('data-testid', 'context-usage-panel');
  pop.appendChild(doc.createElement('div')); // title
  const oldRow = doc.createElement('div');
  const oldBar = doc.createElement('div');
  pop.appendChild(oldRow);
  pop.appendChild(oldBar);
  doc.body.appendChild(pop);

  assert.equal(compactMod.renderCompactContextIntoNativePopover(pop, model, { document: doc }), true);
  assert.equal(oldRow.hidden, true);
  assert.equal(oldBar.hidden, true);
  const popWrap = pop.querySelector('[data-ag-native-popover-compact="true"]');
  assert.ok(popWrap && popWrap.querySelectorAll('.ag-cp-seg').length >= 5);

  // 3) Swarm 同级「插件」子菜单桥
  const menu = doc.createElement('div');
  menu.setAttribute('role', 'menu');
  const swarmItem = doc.createElement('div');
  swarmItem.setAttribute('role', 'menuitem');
  swarmItem.setAttribute('data-testid', 'plugins-submenu-item');
  swarmItem.setAttribute('data-sidecar-id', 'swarm/swarm_board');
  menu.appendChild(swarmItem);
  doc.body.appendChild(menu);

  let toggled = 0;
  const pBridge = compactMod.createPluginsSubmenuBridgeController({
    document: doc,
    getLang: () => 'zh-CN',
    isFullPanelOpen: () => false,
    onToggleFullPanel: () => { toggled += 1; }
  });
  assert.equal(pBridge.syncNow(), true);
  const cmItem = menu.querySelector('[data-testid="ag-plugins-submenu-context-meter"]');
  assert.ok(cmItem && cmItem.textContent.includes('Context Viewer 完整面板'));
  cmItem.click();
  assert.equal(toggled, 1);
  pBridge.dispose();
  assert.deepEqual(pBridge.getListenerStats(), { listenerCount: 0, timerCount: 0 });
  assert.equal(menu.querySelector('[data-testid="ag-plugins-submenu-context-meter"]'), null);
});

test('11. 压缩完成后上下文数值立即回落至 postCompactEstimate，概览置顶融合与刷新旋转按钮均生效', () => {
  const { doc, MockMutationObserver } = createMockDom();
  const prevMO = global.MutationObserver;
  global.MutationObserver = MockMutationObserver;

  try {
    // 1) 压缩刚完成、新请求尚未发出：latest.actual === null, postCompactEstimate === 55000，
    //    但 activeCall 仍是压缩前 300000、dbContext 仍是压缩前 300000
    const rpDetail = rpMod.computeRightPaneSessionDetail({
      sessionId: 'sess-post-compact',
      latest: { compacted: true, actual: null, postCompactEstimate: 55000, budget: 512000, model: 'Gemini 4 Neon' },
      calls: [{ callId: 'c-before', stepIndex: 80, contextWindowTokens: 300000, budget: 512000, timestamp: 1796570000000 }],
      activeCall: { callId: 'c-before', stepIndex: 80, contextWindowTokens: 300000, budget: 512000, timestamp: 1796570000000 }
    });
    assert.equal(rpDetail.usedTokens, 55000);
    assert.equal(rpDetail.usedSource, 'estimated');
    assert.equal(rpDetail.isPostCompactEstimate, true);

    const ctxModel = compactMod.buildCompactContextModel({
      lang: 'zh-CN',
      theme: 'dark',
      rpDetail,
      latest: { compacted: true, actual: null, postCompactEstimate: 55000, budget: 512000, model: 'Gemini 4 Neon' },
      dbContext: {
        usedTokens: 300000,
        maxTokens: 512000,
        groups: [{ label: 'Chat Messages', tokens: 300000, children: [] }]
      },
      breakdown: {
        items: [
          { key: 'messages', tokens: 40000, count: 4 },
          { key: 'system', tokens: 15000, count: 1 }
        ]
      },
      compactionLine: { tokens: 300000, source: 'observed', sampleCount: 1, pctOfWindow: 58.6 }
    });
    assert.equal(ctxModel.usedTokens, 55000);
    assert.equal(ctxModel.usedSource, 'estimated');
    assert.equal(ctxModel.forecast.isNearCompaction, false);
    assert.equal(ctxModel.forecast.distanceToCompactionTokens, 245000);

    // 2) 概览置顶标记与刷新旋转按钮类
    const ov = doc.createElement('div');
    ov.setAttribute('data-testid', 'overview-panel');
    const sb = doc.createElement('div');
    sb.className = 'flex flex-col overflow-y-auto w-full flex-grow min-h-0';
    ov.appendChild(sb);
    doc.body.appendChild(ov);

    const ctrl = compactMod.createCompactRightPaneController({ document: doc });
    const qRefreshing = compactMod.buildCompactQuotaModel({ lang: 'zh-CN', quotaView: null, refreshing: true });
    ctrl.render(ctxModel, qRefreshing, { force: true });

    assert.equal(sb.getAttribute('data-ag-compact-overview'), 'true');
    const refBtn = doc.querySelector('[data-testid="ag-compact-quota-refresh"]');
    assert.ok(refBtn && refBtn.classList.contains('is-spinning'));
    assert.ok(refBtn.querySelector('.ag-cp-refresh-icon'));

    ctrl.unmount();
    assert.equal(sb.getAttribute('data-ag-compact-overview'), null);
    ctrl.dispose();
  } finally {
    global.MutationObserver = prevMO;
  }
});

test('12. 概览快捷入口置顶、子智能体/已使用技能融合进精简上下文面板，且侧面板插件菜单同级注入生效', () => {
  const { doc, MockMutationObserver } = createMockDom();
  const prevMO = global.MutationObserver;
  global.MutationObserver = MockMutationObserver;

  try {
    // 1) 真实概览结构：actions + 子智能体 + 后台任务 + 已使用技能
    const ov = doc.createElement('div');
    ov.setAttribute('data-testid', 'overview-panel');
    const sb = doc.createElement('div');
    sb.className = 'flex flex-col overflow-y-auto w-full flex-grow min-h-0';

    const actions = doc.createElement('div');
    const reviewBtn = doc.createElement('button');
    reviewBtn.setAttribute('data-testid', 'overview-panel-row-review');
    reviewBtn.textContent = '审查';
    actions.appendChild(reviewBtn);

    const mkNativeSec = (label, count) => {
      const box = doc.createElement('div');
      box.className = 'p-1';
      const btn = doc.createElement('button');
      const sp = doc.createElement('span');
      sp.textContent = label;
      const cnt = doc.createElement('span');
      cnt.textContent = String(count);
      btn.appendChild(sp);
      btn.appendChild(cnt);
      box.appendChild(btn);
      return box;
    };
    const subagentsBox = mkNativeSec('子智能体', 12);
    const tasksBox = mkNativeSec('后台任务', 50);
    const filesBox = mkNativeSec('已修改文件', 5);
    const uploadsBox = mkNativeSec('上传内容', 19);
    const skillsBox = mkNativeSec('已使用技能', 2);

    sb.appendChild(actions);
    sb.appendChild(subagentsBox);
    sb.appendChild(tasksBox);
    sb.appendChild(filesBox);
    sb.appendChild(uploadsBox);
    sb.appendChild(skillsBox);
    ov.appendChild(sb);
    doc.body.appendChild(ov);

    const ctxModel = compactMod.buildCompactContextModel({
      lang: 'zh-CN',
      theme: 'dark',
      latest: { actual: 180000, budget: 512000, model: 'Gemini 4 Neon' }
    });
    const qModel = compactMod.buildCompactQuotaModel({ lang: 'zh-CN', quotaView: null });
    const ctrl = compactMod.createCompactRightPaneController({ document: doc });
    ctrl.render(ctxModel, qModel, { force: true });

    // 验证零 DOM 搬迁 + 全部 5 项原生区精确融合 slot 标记 + split-flow
    assert.equal(subagentsBox.parentElement, sb);
    assert.equal(tasksBox.parentElement, sb);
    assert.equal(filesBox.parentElement, sb);
    assert.equal(uploadsBox.parentElement, sb);
    assert.equal(skillsBox.parentElement, sb);
    assert.equal(actions.getAttribute('data-ag-ov-slot'), 'actions');
    assert.equal(subagentsBox.getAttribute('data-ag-ov-slot'), 'fused-subagents');
    assert.equal(skillsBox.getAttribute('data-ag-ov-slot'), 'fused-skills');
    assert.equal(tasksBox.getAttribute('data-ag-ov-slot'), 'fused-tasks');
    assert.equal(filesBox.getAttribute('data-ag-ov-slot'), 'fused-files');
    assert.equal(uploadsBox.getAttribute('data-ag-ov-slot'), 'fused-uploads');
    for (const bx of [subagentsBox, skillsBox, tasksBox, filesBox, uploadsBox]) {
      assert.equal(bx.getAttribute('data-ag-ov-fused'), 'true');
    }
    assert.equal(sb.getAttribute('data-ag-ov-has-tail'), 'false');
    const root = doc.getElementById(compactMod.COMPACT_ROOT_ID);
    assert.equal(root.getAttribute('data-ag-split-flow'), 'true');
    assert.ok(root.querySelector('[data-testid="ag-compact-part-top"]'));
    assert.ok(root.querySelector('[data-testid="ag-compact-part-bottom"]'));
    assert.equal(sb.getAttribute('data-ag-compact-ctx-collapsed'), 'false');

    // 收起上下文时同步标记折叠态
    doc.querySelector('[data-testid="ag-compact-context-toggle"]').click();
    assert.equal(sb.getAttribute('data-ag-compact-ctx-collapsed'), 'true');

    // 卸载后彻底清除所有槽位标记
    ctrl.unmount();
    assert.equal(actions.getAttribute('data-ag-ov-slot'), null);
    for (const bx of [subagentsBox, skillsBox, tasksBox, filesBox, uploadsBox]) {
      assert.equal(bx.getAttribute('data-ag-ov-slot'), null);
      assert.equal(bx.getAttribute('data-ag-ov-fused'), null);
    }
    assert.equal(sb.getAttribute('data-ag-compact-ctx-collapsed'), null);
    assert.equal(sb.getAttribute('data-ag-ov-has-tail'), null);
    ctrl.dispose();

    // 2) 侧面板新标签页插件按钮（new-tab-card-extensions）触发 role="group" 内 Swarm 同级注入
    const extBtn = doc.createElement('button');
    extBtn.setAttribute('data-testid', 'new-tab-card-extensions');
    extBtn.setAttribute('aria-haspopup', 'menu');
    extBtn.textContent = '插件';
    doc.body.appendChild(extBtn);

    const menu = doc.createElement('div');
    menu.setAttribute('role', 'menu');
    const grp = doc.createElement('div');
    grp.setAttribute('role', 'group');
    const swarmItem = doc.createElement('div');
    swarmItem.setAttribute('role', 'menuitem');
    swarmItem.setAttribute('data-testid', 'plugins-submenu-item');
    swarmItem.setAttribute('data-sidecar-id', 'swarm/swarm_board');
    swarmItem.className = 'agy-overlay-item !py-1.5 !text-base';
    grp.appendChild(swarmItem);
    menu.appendChild(grp);
    doc.body.appendChild(menu);

    let opened = 0;
    const bridge = compactMod.createPluginsSubmenuBridgeController({
      document: doc,
      getLang: () => 'zh-CN',
      getTheme: () => 'dark',
      isFullPanelOpen: () => false,
      onToggleFullPanel: () => { opened += 1; }
    });
    for (const fn of (doc._docListeners.get('click') || []).slice()) {
      fn({ type: 'click', target: extBtn, preventDefault() {}, stopPropagation() {} });
    }
    const injected = grp.querySelector('[data-testid="ag-plugins-submenu-context-meter"]');
    assert.ok(injected, '侧面板插件菜单 role="group" 内应直接注入 Context Meter 完整面板');
    assert.ok(injected.className.includes('!text-base'));
    injected.click();
    assert.equal(opened, 1);
    bridge.dispose();
    assert.equal(grp.querySelector('[data-testid="ag-plugins-submenu-context-meter"]'), null);
  } finally {
    global.MutationObserver = prevMO;
  }
});

test('13. 双模式预设持久化（精简默认保留状态胶囊）与全项目主题化滚动条防退化', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const collector = require('../lib/meter-collector.js');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-mode-presets-'));
  try {
    // 1) 默认值：#161 极简默认配置下附加挂件均默认关闭，仅完整模式默认保留顶栏入口
    const init = collector.getPluginSettings({ targetDir: tmpDir });
    assert.equal(init.displayModePresets.compact.sessionStatusPill, false);
    assert.equal(init.displayModePresets.compact.composerStatusBar, true);
    assert.equal(init.displayModePresets.compact.topbarUsage, false);
    assert.equal(init.displayModePresets.compact.radialOrb, false);
    assert.equal(init.displayModePresets.full.radialOrb, false);
    assert.equal(init.displayModePresets.full.topbarUsage, true);

    // 2) 自定义编辑精简/完整预设并过滤非法键
    collector.savePluginSettings({
      displayModePresets: {
        compact: { radialOrb: true, sessionFourViews: true, unknownJunk: true },
        full: { profileHome: true, sessionStatusPill: true }
      }
    }, { targetDir: tmpDir });
    const after = collector.getPluginSettings({ targetDir: tmpDir });
    assert.equal(after.displayModePresets.compact.sessionStatusPill, false);
    assert.equal(after.displayModePresets.compact.radialOrb, true);
    assert.equal(after.displayModePresets.compact.sessionFourViews, true);
    assert.equal(after.displayModePresets.compact.unknownJunk, undefined);
    assert.equal(after.displayModePresets.full.profileHome, true);
    assert.equal(after.displayModePresets.full.sessionStatusPill, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 3) 关键 Shadow DOM 与全局样式必须声明主题化滚动条且禁用原生上下箭头
  for (const rel of [
    'src/renderer/session-export.js',
    'src/renderer/styles.css',
    'src/renderer/host-settings.js',
    'src/renderer/context-settings-ui.js',
    'src/renderer/requests-table.js',
    'src/renderer/sidebar-account.js',
    'src/renderer/main.js'
  ]) {
    const src = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
    assert.ok(src.includes('::-webkit-scrollbar-button'), `${rel} 必须禁用原生滚动条上下三角箭头`);
    assert.ok(src.includes('::-webkit-scrollbar-thumb'), `${rel} 必须定义插件主题化滚动条滑块`);
  }
});

test('14. 设置侧栏选中插件项不压暗原生项字色，且全项目所有 Pro/Ultra 头像统一佩戴官方会员圆环', () => {
  const fs = require('node:fs');
  const path = require('node:path');

  // 1) host-settings.js 绝不能给原生未选中设置项强压 opacity: 0.72，并须还原原选中原生项字色
  const hsSrc = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/host-settings.js'), 'utf8');
  assert.equal(hsSrc.includes('opacity: 0.72'), false, '选中插件设置项时不得压暗其余原生设置项透明度');
  assert.ok(hsSrc.includes('[data-ag-hs-muted="true"]:not(:hover) *'), '选中插件设置项时原生项及其子文本应还原为原生未选中字色与字重');

  // 2) 全项目所有含头像的模块均包含同源官方蓝+淡薰衣草 is-paid-ring 渐变圆环与 data-paid-ring 合约
  for (const rel of [
    'src/renderer/context-settings-ui.js',
    'src/renderer/sidebar-account.js',
    'src/renderer/insights-and-views.js',
    'src/renderer/plan-page-redesign.js'
  ]) {
    const src = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
    assert.ok(src.includes('.is-paid-ring'), `${rel} 必须提供付费会员头像圆环样式`);
    assert.ok(src.includes('#3186ff') && src.includes('#a9a8ff'), `${rel} 必须对齐官方蓝 + 淡薰衣草会员圆环配色`);
    assert.ok(src.includes('data-paid-ring'), `${rel} 必须输出 data-paid-ring 状态属性`);
  }
});

test('15. 刷新冷却倒计时自动递减归零且卸载零残留，并校验小字号圆润字体与分段光谱和耗时瀑布', async () => {
  // 1) 真实定时验证冷却从 2s -> 1s -> 0s 自动恢复可点击，不卡死在 2s
  const { doc, MockMutationObserver } = createMockDom();
  const prevMO = global.MutationObserver;
  global.MutationObserver = MockMutationObserver;

  const overview = doc.createElement('div');
  overview.setAttribute('data-testid', 'overview-panel');
  const scrollBox = doc.createElement('div');
  scrollBox.className = 'flex-1 overflow-y-auto';
  const taskSection = doc.createElement('div');
  taskSection.textContent = '后台任务 1';
  scrollBox.appendChild(taskSection);
  overview.appendChild(scrollBox);
  doc.body.appendChild(overview);

  const ctxModel = compactMod.buildCompactContextModel({
    lang: 'zh-CN',
    theme: 'dark',
    rpDetail: {
      sessionId: 'sess-cooldown-test', usedTokens: 120000, usedSource: 'reported',
      limitTokens: 512000, modelKey: 'gemini-3-pro', recentTurns: []
    }
  });
  const qModel = compactMod.buildCompactQuotaModel({
    lang: 'zh-CN',
    accountEmail: 'elvis123@gmail.com',
    quotaView: {
      syncState: 'ok', fetchedAtMs: Date.now(), planTierName: 'ULTRA',
      activePool: { key: 'gemini', title: 'Gemini', buckets: [{ windowKey: '5h', remainingFraction: 0.95 }] }
    },
    cooldownRemainSec: 2,
    refreshing: false
  });

  const ctrl = compactMod.createCompactRightPaneController({
    document: doc,
    cooldownTickIntervalMs: 30
  });
  try {
    const r0 = ctrl.render(ctxModel, qModel, { force: true });
    assert.equal(r0.mounted, true);
    let refBtn = doc.querySelector('[data-testid="ag-compact-quota-refresh"]');
    assert.ok(refBtn, '应渲染底部刷新按钮');
    assert.equal(refBtn.disabled, true, '冷却 2s 时按钮应禁用');
    assert.ok(refBtn.textContent.includes('2s'), `初始应显示 2s，实际: ${refBtn.textContent}`);
    assert.equal(ctrl.getListenerStats().timerCount, 1, '冷却中应激活 1 个倒计时定时器');

    // 等待两次 30ms tick 后自动归零并恢复可点击
    await new Promise((r) => setTimeout(r, 120));
    refBtn = doc.querySelector('[data-testid="ag-compact-quota-refresh"]');
    assert.equal(refBtn.disabled, false, '冷却归零后按钮必须恢复可点击，不能卡死在 2s');
    assert.equal(refBtn.textContent.includes('2s'), false, `冷却归零后不应再残留 2s，实际: ${refBtn.textContent}`);
    assert.equal(ctrl.getListenerStats().timerCount, 0, '冷却归零后定时器必须自动清零');

    // 再次进入冷却后立即 unmount/dispose，确保 timerCount 严格归零
    ctrl.render(ctxModel, { ...qModel, cooldownRemainSec: 3 }, { force: true });
    assert.equal(ctrl.getListenerStats().timerCount, 1);
    ctrl.unmount();
    assert.equal(ctrl.getListenerStats().timerCount, 0, 'unmount 后冷却定时器必须彻底归零');
  } finally {
    ctrl.dispose();
    global.MutationObserver = prevMO;
  }

  // 2) 精简面板与全项目宿主原生 Google Sans Flex 字体栈继承、精简面板微缩字号与全目录零 >=600 粗体防退化
  const cpSrc = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/compact-right-pane.js'), 'utf8');
  assert.ok(
    cpSrc.includes('--ag-host-font-family') || cpSrc.includes('"Google Sans Flex"'),
    '精简面板应优先继承宿主原生 Google Sans Flex 字体栈'
  );
  assert.ok(!cpSrc.includes('"SF Pro Rounded"'), '精简面板不得硬编码 "SF Pro Rounded" 覆盖宿主字体');
  assert.ok(cpSrc.includes('font-size: 12px;') && cpSrc.includes('font-size: 13.5px;'), '精简面板根字号与百分比字号应微缩');

  for (const rel of [
    'src/renderer/styles.css',
    'src/renderer/context-settings-ui.js',
    'src/renderer/insights-and-views.js',
    'src/renderer/context-inspector.js'
  ]) {
    const src = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
    assert.ok(
      src.includes('--ag-host-font-family') || src.includes('"Google Sans Flex"') || src.includes('font-family: inherit'),
      `${rel} 必须优先继承宿主原生字体栈`
    );
    assert.ok(!src.includes('"SF Pro Rounded"'), `${rel} 不得硬编码 "SF Pro Rounded" 截胡宿主字体`);
  }

  // 全 src/renderer/ 目录零处 font-weight >= 600 或 bold（排除 host-settings-nav-align.js 的检测正则与注释）
  const rendererDir = path.join(__dirname, '..', 'src/renderer');
  for (const fileName of fs.readdirSync(rendererDir).filter((f) => /\.(js|css|html)$/.test(f))) {
    if (fileName === 'host-settings-nav-align.js') continue;
    const lines = fs.readFileSync(path.join(rendererDir, fileName), 'utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) continue;
      assert.doesNotMatch(
        lines[i],
        /font-weight\s*:\s*(?:[6-9]\d\d|bold|bolder)\b/i,
        `src/renderer/${fileName}:${i + 1} 不可包含 font-weight >= 600 或 bold`
      );
    }
  }

  // 3) 会话与汇总各自使用轨道，独立审计组件仍检查弧端。
  const inspector = fs.readFileSync(path.join(__dirname,'../src/renderer/context-inspector.js'),'utf8');
  const hub = fs.readFileSync(path.join(__dirname,'../src/renderer/insights-and-views.js'),'utf8');
  assert.match(inspector,/om-pressure/);
  assert.match(hub,/ag-ci-spectrum/);
  assert.match(hub,/is-waterfall/);
  assert.doesNotMatch(inspector+hub,/createDonutSvg|omCtxBuildDonutSvg/);
  for (const rel of [
    'src/renderer/audit-widgets.js'
  ]) {
    const src = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
    assert.ok(src.includes("'stroke-linecap', 'round'") || src.includes("'stroke-linecap': 'round'"), `${rel} 环形图必须启用圆角弧端 stroke-linecap="round"`);
    assert.ok(src.includes('innerRing') || src.includes('r: 29.8'), `${rel} 环形图必须包含内圈细装饰环提升层次感`);
  }
});

test('16. 原生上下文弹窗双向幂等锚定：既不双重上推飘到顶部悬空，也不下溢遮挡输入框', () => {
  const { doc } = createMockDom();
  doc.defaultView = {
    innerWidth: 1440,
    innerHeight: 900,
    getComputedStyle: (el) => ({
      position: el.getAttribute('data-radix-popper-content-wrapper') !== null ? 'fixed' : 'static',
      maxHeight: 'none'
    })
  };

  // 构造底部触发圆环（top=820）与 Radix Popper 浮层容器
  const ind = doc.createElement('button');
  ind.setAttribute('data-testid', 'context-usage-indicator');
  ind.getBoundingClientRect = () => ({ left: 960, top: 820, right: 984, bottom: 844, width: 24, height: 24 });
  doc.body.appendChild(ind);

  const popper = doc.createElement('div');
  popper.setAttribute('data-radix-popper-content-wrapper', '');
  const card = doc.createElement('div');
  const panel = doc.createElement('div');
  panel.setAttribute('data-testid', 'context-usage-panel');
  panel.appendChild(doc.createElement('div'));
  card.appendChild(panel);
  popper.appendChild(card);
  doc.body.appendChild(popper);

  const ctxModel = compactMod.buildCompactContextModel({
    lang: 'zh-CN',
    theme: 'dark',
    rpDetail: { sessionId: 's-pop', usedTokens: 286000, usedSource: 'reported', limitTokens: 512000, modelKey: 'gemini-4-neon', recentTurns: [] }
  });

  // 场景 A：模拟此前被推飞到天花板悬空（top=56, bottom=556，距 safeBottom=810 悬空 254px）且残留旧 marginTop=-220px
  popper.style.marginTop = '-220px';
  popper.getBoundingClientRect = () => {
    const mt = parseFloat(popper.style.marginTop || '0') || 0;
    return { left: 740, top: 56 + mt, right: 1020, bottom: 556 + mt, width: 280, height: 500 };
  };
  compactMod.renderCompactContextIntoNativePopover(panel, ctxModel, { document: doc });
  const rectA = popper.getBoundingClientRect();
  assert.equal(rectA.bottom, 810, `飘到顶部时必须双向拉回底边紧贴圆环上方 10px (810)，实际=${rectA.bottom}`);
  assert.ok(rectA.top >= 52, `顶边不得侵入顶栏，实际=${rectA.top}`);

  // 场景 B：模拟底边下溢遮挡输入框（top=420, bottom=920 > safeBottom=810）
  popper.getBoundingClientRect = () => {
    const mt = parseFloat(popper.style.marginTop || '0') || 0;
    return { left: 740, top: 420 + mt, right: 1020, bottom: 920 + mt, width: 280, height: 500 };
  };
  compactMod.renderCompactContextIntoNativePopover(panel, ctxModel, { document: doc });
  const rectB = popper.getBoundingClientRect();
  assert.equal(rectB.bottom, 810, `底边下溢时必须精确上收至圆环上方 10px (810)，实际=${rectB.bottom}`);

  // 重复调用幂等（绝不双重叠加推飞）
  compactMod.renderCompactContextIntoNativePopover(panel, ctxModel, { document: doc });
  const rectB2 = popper.getBoundingClientRect();
  assert.equal(rectB2.bottom, 810, `重复调用必须保持幂等贴合在 810，实际=${rectB2.bottom}`);
});

test('17. 精简模式隐藏侧栏入口时绝不禁用或关闭「个人 Token 用量主页」', () => {
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/main.js'), 'utf8');
  assert.ok(
    mainSrc.includes('insightsHostCtrl?.setProfileHomeEnabled?.(Boolean(profileHomeEnabled))'),
    'applyActiveModePresets 必须按用户的 profileHomeEnabled 总开关同步，不得被精简模式预设强行关闭个人主页'
  );
  assert.ok(
    mainSrc.includes('insightsHostCtrl.setProfileHomeEnabled?.(Boolean(profileHomeEnabled))'),
    '主渲染循环 syncInsightsHost 必须同样按用户的 profileHomeEnabled 总开关同步，防止冷启动或定时 render() 把个人主页重新禁用'
  );
  assert.equal(
    /setProfileHomeEnabled\?\.\(\s*showProfileHome(?:Now)?\s*\)/.test(mainSrc),
    false,
    '严禁任何调用点将精简模式侧栏显隐状态 showProfileHome/showProfileHomeNow 传给 setProfileHomeEnabled 导致个人 Token 用量主页打不开'
  );
  assert.equal(
    mainSrc.includes('if (showProfileHomeNow) insightsHostCtrl.syncMount('),
    false,
    '精简模式隐藏侧栏入口时仍须调用 syncMount 静默绑定宿主侧栏容器以正确计算个人主页避让区域'
  );

  const ivSrc = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/insights-and-views.js'), 'utf8');
  const fnIdx = ivSrc.indexOf('function setSidebarNavEntryHidden(hidden)');
  assert.ok(fnIdx > 0);
  const fnBody = ivSrc.slice(fnIdx, fnIdx + 650);
  assert.equal(
    fnBody.includes('closeProfileHome('),
    false,
    '隐藏侧栏「详细上下文」导航按钮时不得关闭正在打开的个人 Token 用量主页'
  );
});

test('18. 额度耗尽预测：验收两组数值、7D 窗口、冷启动与超速门槛、零余额、切号/重置/过期快照/缺重置时间', () => {
  const fixedNow = new Date(2026, 11, 7, 15, 0, 0, 0).getTime(); // 本地 2026-12-07 15:00
  const HOUR = 3600_000;
  const MIN = 60_000;
  const DAY = 86400_000;

  // 验收组 1：5H 已过 3 小时（剩余 2 小时重置），剩余 28%
  // 推算：used=72%, elapsedRatio=0.6, projectedEndUsedPct=120% > 105%, depleteIn=70m(1小时10分), earlyBy=50m(50分钟)
  const qCase1 = compactMod.buildCompactQuotaModel({
    lang: 'zh-CN',
    accountScopeKey: 'acct_a',
    accountEmail: 'elvis@example.com',
    nowMs: fixedNow,
    quotaView: {
      accountScopeKey: 'acct_a',
      syncState: 'fresh',
      fetchedAtMs: fixedNow - 15_000,
      pools: [{
        poolKey: 'shared_gemini_main',
        title: 'Gemini',
        buckets: [
          { windowKey: '5h', remainingFraction: 0.28, resetAtMs: fixedNow + 2 * HOUR },
          { windowKey: 'weekly', remainingFraction: 0.20, resetAtMs: fixedNow + 3.5 * DAY }
        ]
      }]
    }
  });
  const w5Case1 = qCase1.windows[0];
  assert.equal(w5Case1.forecast.kind, 'over_pace');
  assert.equal(w5Case1.forecast.inlineText, '按本周期速度，约 1 小时 10 分后用完');
  assert.equal(w5Case1.forecast.earlyByText, '比重置早 50 分钟');
  assert.equal(w5Case1.forecast.depleteAtText, '16:10');
  assert.equal(w5Case1.forecast.resetAtText, '17:00');
  assert.equal(w5Case1.forecast.hasDetail, true);
  assert.equal(w5Case1.forecast.projectedEndUsedPct, 120);

  // 7D 窗口超速验证：已过 3.5 天，剩余 20% -> used=80%, projected=160%, 预计 21 小时后用完，比重置早 2 天 15 小时
  const w7Case1 = qCase1.windows[1];
  assert.equal(w7Case1.forecast.kind, 'over_pace');
  assert.equal(w7Case1.forecast.inlineText, '按本周期速度，约 21 小时后用完');
  assert.equal(w7Case1.forecast.earlyByText, '比重置早 2 天 15 小时');
  assert.match(w7Case1.forecast.depleteAtText, /^\d{2}-\d{2} \d{2}:\d{2}$/);
  assert.match(w7Case1.forecast.resetAtText, /^\d{2}-\d{2} \d{2}:\d{2}$/);

  // 验收组 2：5H 已过 4 小时 30 分（剩余 30 分重置），剩余 64%
  // 推算：used=36%, elapsedRatio=0.9, projectedEndUsedPct=40% <= 105%, projectedEndRemPct=60%
  const qCase2 = compactMod.buildCompactQuotaModel({
    lang: 'zh-CN',
    accountScopeKey: 'acct_a',
    accountEmail: 'elvis@example.com',
    nowMs: fixedNow,
    quotaView: {
      accountScopeKey: 'acct_a',
      syncState: 'fresh',
      fetchedAtMs: fixedNow - 15_000,
      pools: [{
        poolKey: 'shared_gemini_main',
        title: 'Gemini',
        buckets: [
          { windowKey: '5h', remainingFraction: 0.64, resetAtMs: fixedNow + 30 * MIN },
          { windowKey: 'weekly', remainingFraction: 0.85, resetAtMs: fixedNow + 3.5 * DAY }
        ]
      }]
    }
  });
  const w5Case2 = qCase2.windows[0];
  assert.equal(w5Case2.forecast.kind, 'normal_pace');
  assert.equal(w5Case2.forecast.inlineText, '', '正常速度不得在额度条下方显示提前耗尽提示');
  assert.equal(w5Case2.forecast.detailSummary, '预计重置时剩余约 60%');
  assert.equal(w5Case2.forecast.projectedEndRemPct, 60);
  assert.equal(w5Case2.forecast.resetAtText, '15:30');
  assert.equal(w5Case2.forecast.hasDetail, true);

  // 7D 正常速度：已过 3.5 天，剩余 85% -> used=15%, projected=30%, 预计重置时剩余约 70%
  assert.equal(qCase2.windows[1].forecast.kind, 'normal_pace');
  assert.equal(qCase2.windows[1].forecast.inlineText, '');
  assert.equal(qCase2.windows[1].forecast.detailSummary, '预计重置时剩余约 70%');

  // 门槛验证 A：推算周期末用量 104%（<= 105%）归入正常速度，不报提前耗尽
  const fc104 = compactMod.computeCompactQuotaDepletionForecast({
    lang: 'zh-CN',
    windowKey: '5h',
    hasData: true,
    remainingPct: 48, // used=52%, elapsed=2.5h(0.5) => projected=104%
    bucket: { windowKey: '5h', resetAtMs: fixedNow + 2.5 * HOUR },
    nowMs: fixedNow
  });
  assert.equal(fc104.kind, 'normal_pace');
  assert.equal(fc104.inlineText, '');

  // 门槛验证 B：推算超 105% 但预计早于重置不足 1 分钟（~59.8 秒），不报提前耗尽
  // 构造：windowMs = 20m, elapsed = 16m (ratio=0.8), remaining = 4m, rem = 15.8% (used = 84.2%)
  // projectedEndUsedPct = 105.25% > 105%, deplete = 3.0024m, early = 0.9976m < 1m
  const fcUnder1Min = compactMod.computeCompactQuotaDepletionForecast({
    lang: 'zh-CN',
    windowKey: '5h',
    hasData: true,
    remainingPct: 15.8,
    bucket: { windowKey: '5h', windowDurationMs: 20 * MIN, resetAtMs: fixedNow + 4 * MIN },
    nowMs: fixedNow
  });
  assert.ok(fcUnder1Min.projectedEndUsedPct > 105);
  assert.equal(fcUnder1Min.kind, 'normal_pace', '提前耗尽少于 1 分钟不得报提前耗尽');
  assert.equal(fcUnder1Min.inlineText, '');

  // 冷启动：刚开周期无消耗、已过 3% 且仅用 2% -> 均隐藏预测保留原有额度显示
  const fcIdle = compactMod.computeCompactQuotaDepletionForecast({
    lang: 'zh-CN', windowKey: '5h', hasData: true, remainingPct: 100,
    bucket: { windowKey: '5h', resetAtMs: fixedNow + 5 * HOUR - 30_000 }, nowMs: fixedNow
  });
  assert.equal(fcIdle.kind, 'none');
  const fcCold = compactMod.computeCompactQuotaDepletionForecast({
    lang: 'zh-CN', windowKey: '5h', hasData: true, remainingPct: 98,
    bucket: { windowKey: '5h', resetAtMs: fixedNow + 5 * HOUR - 9 * MIN }, nowMs: fixedNow
  });
  assert.equal(fcCold.kind, 'none');
  // 冷启动快速消耗分支：已过 2 分钟且已用 20% (>=15%) -> 允许预测
  const fcFastBurn = compactMod.computeCompactQuotaDepletionForecast({
    lang: 'zh-CN', windowKey: '5h', hasData: true, remainingPct: 80,
    bucket: { windowKey: '5h', resetAtMs: fixedNow + 5 * HOUR - 2 * MIN }, nowMs: fixedNow
  });
  assert.equal(fcFastBurn.kind, 'over_pace');
  assert.match(fcFastBurn.inlineText, /按本周期速度，约 8 分钟后用完/);

  // 零余额：直接显示「已耗尽」，10 格全空
  const qZero = compactMod.buildCompactQuotaModel({
    lang: 'zh-CN',
    accountScopeKey: 'acct_a',
    nowMs: fixedNow,
    quotaView: {
      accountScopeKey: 'acct_a',
      syncState: 'fresh',
      fetchedAtMs: fixedNow - 10_000,
      pools: [{
        poolKey: 'shared_gemini_main',
        title: 'Gemini',
        buckets: [{ windowKey: '5h', remainingFraction: 0, resetAtMs: fixedNow + 2 * HOUR }]
      }]
    }
  });
  assert.equal(qZero.windows[0].forecast.kind, 'exhausted');
  assert.equal(qZero.windows[0].forecast.inlineText, '已耗尽');
  assert.equal(qZero.windows[0].usageTier, 'exhausted');
  assert.equal(qZero.windows[0].segments.every(s => s.fillPct === 0), true);

  // 缺重置时间：不显示预测，保留原有显示
  const qNoReset = compactMod.buildCompactQuotaModel({
    lang: 'zh-CN',
    nowMs: fixedNow,
    quotaView: {
      syncState: 'fresh',
      fetchedAtMs: fixedNow - 10_000,
      pools: [{
        poolKey: 'shared_gemini_main',
        title: 'Gemini',
        buckets: [{ windowKey: '5h', remainingFraction: 0.28 }]
      }]
    }
  });
  assert.equal(qNoReset.windows[0].forecast.kind, 'none');
  assert.equal(qNoReset.windows[0].forecast.reason, 'missing_reset_time');
  assert.equal(qNoReset.windows[0].forecast.inlineText, '');
  assert.equal(qNoReset.windows[0].forecast.hasDetail, false);

  // 快照过期（> 180s 或 syncState='stale'）：清除旧预测
  const qExpired = compactMod.buildCompactQuotaModel({
    lang: 'zh-CN',
    nowMs: fixedNow,
    staleThresholdMs: 180_000,
    quotaView: {
      syncState: 'fresh',
      fetchedAtMs: fixedNow - 240_000,
      pools: [{
        poolKey: 'shared_gemini_main',
        title: 'Gemini',
        buckets: [{ windowKey: '5h', remainingFraction: 0.28, resetAtMs: fixedNow + 2 * HOUR }]
      }]
    }
  });
  assert.equal(qExpired.isStale, true);
  assert.equal(qExpired.windows[0].forecast.kind, 'stale');
  assert.equal(qExpired.windows[0].forecast.inlineText, '');
  assert.equal(qExpired.windows[0].forecast.hasDetail, false);

  // 切号（当前账号与残留 view 账号不一致）：清除旧预测
  const qSwitched = compactMod.buildCompactQuotaModel({
    lang: 'zh-CN',
    accountScopeKey: 'acct_b',
    accountEmail: 'other@example.com',
    nowMs: fixedNow,
    quotaView: {
      accountScopeKey: 'acct_a',
      accountEmail: 'elvis@example.com',
      syncState: 'fresh',
      fetchedAtMs: fixedNow - 10_000,
      pools: [{
        poolKey: 'shared_gemini_main',
        title: 'Gemini',
        buckets: [{ windowKey: '5h', remainingFraction: 0.28, resetAtMs: fixedNow + 2 * HOUR }]
      }]
    }
  });
  assert.equal(qSwitched.accountMismatchWithView, true);
  assert.equal(qSwitched.windows[0].forecast.inlineText, '');
  assert.equal(qSwitched.windows[0].forecast.hasDetail, false);

  // 额度重置（resetAtMs 已过 或 推进到全新满额周期）：清除旧预测
  const qResetPassed = compactMod.buildCompactQuotaModel({
    lang: 'zh-CN',
    nowMs: fixedNow,
    quotaView: {
      syncState: 'fresh',
      fetchedAtMs: fixedNow - 10_000,
      pools: [{
        poolKey: 'shared_gemini_main',
        title: 'Gemini',
        buckets: [{ windowKey: '5h', remainingFraction: 0.28, resetAtMs: fixedNow - 1000 }]
      }]
    }
  });
  assert.equal(qResetPassed.windows[0].forecast.kind, 'none');
  assert.equal(qResetPassed.windows[0].forecast.reason, 'reset_passed');
  assert.equal(qResetPassed.windows[0].forecast.inlineText, '');
});

test('19. Claude 模型切换同步切池+专属橙色主题（无 GPT 字样）与 10 格 5 档使用率色阶', () => {
  const fixedNow = new Date(2026, 11, 7, 15, 0, 0, 0).getTime();
  const HOUR = 3600_000;
  const dualView = {
    accountScopeKey: 'acct_ultra',
    syncState: 'fresh',
    fetchedAtMs: fixedNow - 10_000,
    planTierName: '20X ULTRA',
    pools: [
      {
        poolKey: 'shared_gemini_main',
        title: 'Gemini Models',
        buckets: [
          { windowKey: '5h', remainingFraction: 0.95, resetAtMs: fixedNow + 3 * HOUR },
          { windowKey: 'weekly', remainingFraction: 0.89, resetAtMs: fixedNow + 6 * 86400_000 }
        ]
      },
      {
        poolKey: 'shared_3p_pool',
        title: 'Claude / GPT Models',
        buckets: [
          { windowKey: '5h', remainingFraction: 0.59, resetAtMs: fixedNow + 2 * HOUR },
          { windowKey: 'weekly', remainingFraction: 0.18, resetAtMs: fixedNow + 4 * 86400_000 }
        ]
      }
    ]
  };

  // 切换到 Claude 模型：必须自动选中 Claude 池、标题纯净为 Claude 5H / Claude 7D、无 GPT 字样、采用橙色主题
  const qClaude = compactMod.buildCompactQuotaModel({
    lang: 'zh-CN',
    theme: 'dark',
    activeModel: { modelId: 'claude-sonnet-4-5', label: 'Claude Sonnet 4.5' },
    quotaView: dualView,
    nowMs: fixedNow
  });
  assert.equal(qClaude.isClaudePool, true);
  assert.equal(qClaude.poolTheme, 'claude');
  assert.equal(qClaude.poolTitle, 'Claude');
  assert.equal(qClaude.windows[0].label, 'Claude 5H');
  assert.equal(qClaude.windows[1].label, 'Claude 7D');
  assert.equal(/gpt/i.test(qClaude.windows[0].label), false);
  assert.equal(/gpt/i.test(qClaude.windows[1].label), false);
  assert.equal(qClaude.poolAccentColor, compactMod.COMPACT_QUOTA_TIER_COLORS.claude.dark.accent);

  // 10 格分块精确验证：59% => 5 满格 + 第 6 格 90% + 后 4 空格
  const segs59 = qClaude.windows[0].segments;
  assert.equal(segs59.length, 10);
  assert.deepEqual(segs59.map(s => s.fillPct), [100, 100, 100, 100, 100, 90, 0, 0, 0, 0]);

  // 5 档颜色严格区分（满状态 / 使用 20% / 使用 40% / 使用 50%-60% / 使用 80%+）
  const samples = [
    { rem: 100, expectTier: 'full' },      // 满状态
    { rem: 80, expectTier: 'used_20' },    // 使用 20%
    { rem: 60, expectTier: 'used_40' },    // 使用 40%
    { rem: 45, expectTier: 'used_50_60' }, // 使用 55%（50%-60%）
    { rem: 18, expectTier: 'used_80_plus' } // 使用 82%（快用完了）
  ];
  for (const poolTheme of ['gemini', 'claude']) {
    const colors = new Set();
    for (const s of samples) {
      const tier = compactMod.resolveQuotaUsageTier(s.rem);
      assert.equal(tier, s.expectTier);
      const hex = compactMod.COMPACT_QUOTA_TIER_COLORS[poolTheme].dark[tier];
      assert.match(hex, /^#[0-9A-F]{6}$/i);
      colors.add(hex.toUpperCase());
    }
    assert.equal(colors.size, 5, `${poolTheme} 池 5 档使用率颜色必须互不相同`);
  }

  // 验证 DOM 渲染：10 格、预测文本、悬停/聚焦详情浮层、Claude 橙色顶栏与切号清理
  const { doc, MockMutationObserver } = createMockDom();
  const prevMO = global.MutationObserver;
  global.MutationObserver = MockMutationObserver;
  try {
    const overview = doc.createElement('div');
    overview.setAttribute('data-testid', 'overview-panel');
    const scrollBox = doc.createElement('div');
    scrollBox.className = 'flex flex-col overflow-y-auto divide-y divide-border';
    overview.appendChild(scrollBox);
    doc.body.appendChild(overview);

    const ctrl = compactMod.createCompactRightPaneController({ document: doc });
    const ctxModel = compactMod.buildCompactContextModel({
      lang: 'zh-CN', theme: 'dark', sessionId: 's_fc',
      latest: { actual: 180000, budget: 512000, model: 'Claude Sonnet 4.5' }
    });

    // 渲染验收组 1（5H 已过 3h 剩 28%）+ 组 2（另一轮）+ Claude 池
    const qRender1 = compactMod.buildCompactQuotaModel({
      lang: 'zh-CN', theme: 'dark', accountScopeKey: 'acct_1', accountEmail: 'elvis@example.com',
      activeModel: 'Claude Sonnet 4.5', nowMs: fixedNow,
      quotaView: {
        accountScopeKey: 'acct_1', syncState: 'fresh', fetchedAtMs: fixedNow - 10_000,
        pools: [{
          poolKey: 'shared_3p_pool', title: 'Claude & GPT',
          buckets: [
            { windowKey: '5h', remainingFraction: 0.28, resetAtMs: fixedNow + 2 * HOUR },
            { windowKey: 'weekly', remainingFraction: 0.85, resetAtMs: fixedNow + 3.5 * 86400_000 }
          ]
        }]
      }
    });
    ctrl.render(ctxModel, qRender1, { force: true });

    const row5h = doc.querySelector('[data-testid="ag-compact-quota-5h"]');
    assert.ok(row5h);
    assert.equal(row5h.getAttribute('tabindex'), '0', '额度行必须支持键盘聚焦');
    assert.equal(row5h.getAttribute('data-pool-theme'), 'claude');
    assert.equal(row5h.getAttribute('data-forecast-kind'), 'over_pace');
    const bar5h = doc.querySelector('[data-testid="ag-compact-quota-bar-5h"]');
    assert.ok(bar5h);
    assert.equal(bar5h.children.length, 10, '必须渲染 10 格分块进度条');
    assert.equal(bar5h.children.filter(c => c.className === 'ag-cp-q-cell').length, 10);
    // 28% => 前 2 格 100%, 第 3 格 80%, 后 7 格 0%
    assert.deepEqual(bar5h.children.map(c => c.children[0]?.style?.width), ['100%', '100%', '80%', '0%', '0%', '0%', '0%', '0%', '0%', '0%']);
    const fc5h = doc.querySelector('[data-testid="ag-compact-quota-forecast-5h"]');
    assert.ok(fc5h);
    assert.equal(fc5h.textContent, '按本周期速度，约 1 小时 10 分后用完');
    const tip5h = doc.querySelector('[data-testid="ag-compact-quota-tip-5h"]');
    assert.ok(tip5h);
    assert.match(tip5h.textContent, /16:10/);
    assert.match(tip5h.textContent, /17:00/);
    assert.match(tip5h.textContent, /比重置早 50 分钟/);

    // 7D 正常速度：条下无提前耗尽行，但详情浮层包含「预计重置时剩余约 70%」
    assert.equal(doc.querySelector('[data-testid="ag-compact-quota-forecast-weekly"]'), null);
    const tip7d = doc.querySelector('[data-testid="ag-compact-quota-tip-weekly"]');
    assert.ok(tip7d);
    assert.match(tip7d.textContent, /预计重置时剩余约 70%/);

    // 切号为 stale/无预测新账号时，DOM 中旧预测必须立即消失
    const qSwitchClean = compactMod.buildCompactQuotaModel({
      lang: 'zh-CN', theme: 'dark', accountScopeKey: 'acct_2', accountEmail: 'next@example.com',
      nowMs: fixedNow,
      quotaView: {
        accountScopeKey: 'acct_2', syncState: 'stale', fetchedAtMs: fixedNow - 300_000,
        pools: [{
          poolKey: 'shared_gemini_main', title: 'Gemini',
          buckets: [{ windowKey: '5h', remainingFraction: 0.28, resetAtMs: fixedNow + 2 * HOUR }]
        }]
      }
    });
    ctrl.render(ctxModel, qSwitchClean, { force: true });
    assert.equal(doc.querySelector('[data-testid="ag-compact-quota-forecast-5h"]'), null);
    assert.equal(doc.querySelector('[data-testid="ag-compact-quota-tip-5h"]'), null);

    // 顶栏 Claude 橙色同步验证
    const tbParent = doc.createElement('div');
    doc.body.appendChild(tbParent);
    const tbCtrl = compactMod.createCompactTopbarController({ document: doc });
    tbCtrl.render({ parent: tbParent }, ctxModel, qRender1);
    const tbQuotaBtn = doc.querySelector('[data-testid="ag-compact-topbar-quota"]');
    assert.ok(tbQuotaBtn);
    assert.equal(tbQuotaBtn.getAttribute('data-pool-theme'), 'claude');
    assert.match(tbQuotaBtn.textContent, /Claude/);

    tbCtrl.dispose();
    ctrl.dispose();
    assert.equal(ctrl.getListenerStats().listenerCount, 0);
    assert.equal(ctrl.getListenerStats().observerCount, 0);
  } finally {
    global.MutationObserver = prevMO;
  }
});

test('20. 发版前代码审查修复回归：切号未知态同步、观测并集合并、局部预设不覆盖、输入框聚焦防抢焦与总开关停用清理', () => {
  const fixedNow = new Date(2026, 11, 7, 15, 0, 0, 0).getTime();

  // P1 #5: 切号过渡期 accountMismatchWithView=true 时，pctText / remainingPct / usageTier 同步回落未知态
  const qMis = compactMod.buildCompactQuotaModel({
    lang: 'zh-CN',
    accountScopeKey: 'acct_b',
    accountEmail: 'b@example.com',
    nowMs: fixedNow,
    quotaView: {
      accountScopeKey: 'acct_a',
      accountEmail: 'a@example.com',
      syncState: 'fresh',
      fetchedAtMs: fixedNow - 10_000,
      pools: [{
        poolKey: 'shared_gemini_main',
        title: 'Gemini',
        buckets: [{ windowKey: '5h', remainingFraction: 0.24, resetAtMs: fixedNow + 2 * 3600_000 }]
      }]
    }
  });
  assert.equal(qMis.accountMismatchWithView, true);
  assert.equal(qMis.windows[0].hasData, false);
  assert.equal(qMis.windows[0].remainingPct, null);
  assert.equal(qMis.windows[0].pctText, '未知');
  assert.equal(qMis.windows[0].usageTier, 'unknown');
  assert.equal(qMis.windows[0].tone, 'unknown');

  // P2 #11: mergeExternalData 不得覆写内存已有新观测，并按 eventKey 去重与遵守 MAX_OBS_BUCKETS 上限
  const store = compactMod.createCompactionLineStore();
  store.recordObservation({
    confirmed: true, sessionId: 's1', modelKey: 'Gemini 4 Neon', windowTokens: 512000,
    beforeTokens: 440000, afterTokens: 80000, eventKey: 'mem_ev_1', timestamp: fixedNow
  });
  store.mergeExternalData({
    buckets: {
      'gemini 4 neon::512000': [{
        sessionId: 's0', modelKey: 'Gemini 4 Neon', windowTokens: 512000,
        beforeTokens: 410000, afterTokens: 70000, eventKey: 'disk_ev_0', timestamp: fixedNow - 60000
      }]
    }
  });
  const mergedObs = store.getObservations('Gemini 4 Neon', 512000);
  assert.equal(mergedObs.length, 2, 'mergeExternalData 必须保留内存与磁盘的并集观测');
  assert.equal(mergedObs[0].eventKey, 'disk_ev_0');
  assert.equal(mergedObs[1].eventKey, 'mem_ev_1');

  // P1 #4: collector 顶层 displayModePresets 局部补丁不覆盖另一模式已有定制
  const collector = require('../lib/meter-collector.js');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-preset-merge-'));
  try {
    const r1 = collector.savePluginSettings({ displayModePresets: { compact: { radialOrb: true } } }, { targetDir: tmpDir });
    assert.equal(r1.ok, true);
    const r2 = collector.savePluginSettings({ displayModePresets: { full: { profileHome: false } } }, { targetDir: tmpDir });
    assert.equal(r2.ok, true);
    const loaded = collector.getPluginSettings({ targetDir: tmpDir });
    assert.equal(loaded.displayModePresets.compact.radialOrb, true, '局部保存 full 预设时不得把已定制的 compact.radialOrb 刷回默认 false');
    assert.equal(loaded.displayModePresets.full.profileHome, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // P1 #1 & #3 & #6: 验证 main.js 总开关停用守卫、pluginToggleGate 精简组件注册、完整模式 topbarUsage 守卫及手动压缩不污染观测
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src/renderer/main.js'), 'utf8');
  assert.ok(mainSrc.includes("pluginToggleGate.register('compact-right-pane-suite'"), 'pluginToggleGate 必须接管精简模式组件');
  assert.ok(mainSrc.includes("rec?.source !== 'plugin_manual'"), '手动 /compact 不得写入自动压缩观测学习');
  assert.ok(mainSrc.includes("if (featureKey === 'topbarUsage') return Boolean(presetOn && topbarUsageStyle !== 'off');"));
});

test('V21-P1-1: 精简面板 Prompt Cache 5m 保温胶囊零空转刷新、周限额 1.5x 配速微提示、账号卡片副标题与 21 语覆盖', async () => {
  const settingsUiMod = require('../src/renderer/context-settings-ui.js');
  const localesDir = path.join(__dirname, '..', 'src/renderer/locales');
  const localeFiles = fs.readdirSync(localesDir).filter((f) => f.endsWith('.json')).sort();
  assert.equal(localeFiles.length, 18, '扩展语言包应有 18 个（合计 21 种面板语言）');

  // 1) 验证全部 21 种语言的缓存保温三态文案与周配速预警文案非空且无残留占位符
  const prevLocalize = globalThis.__AG_LOCALIZE_DICT__;
  const prevNormLang = globalThis.__AG_NORMALIZE_PANEL_LANG__;
  const bundles = {};
  for (const lf of localeFiles) {
    bundles[lf.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(localesDir, lf), 'utf8'));
  }
  const all21 = ['zh-CN', 'zh-TW', 'en', ...Object.keys(bundles)];
  globalThis.__AG_NORMALIZE_PANEL_LANG__ = (l) => (all21.includes(l) ? l : 'zh-CN');
  globalThis.__AG_LOCALIZE_DICT__ = (lang, triDict, ns) => {
    if (lang === 'zh-CN' || lang === 'zh-TW' || lang === 'en') return triDict[lang];
    const b = bundles[lang] || {};
    const out = {};
    for (const [k, enVal] of Object.entries(triDict.en)) {
      out[k] = b[`${ns}.${k}`] || enVal;
    }
    return out;
  };
  try {
    for (const lang of all21) {
      const vWarm = compactMod.formatCacheWarmthView(
        { active: true, state: 'warm', remainingSec: 252, mmss: '4:12', warnRewarmPenalty: false, contextTokens: 84000 },
        lang
      );
      assert.ok(vWarm.text.includes('4:12'), `${lang} warm 状态必须包含 4:12`);
      assert.ok(!/\{\w+\}/.test(vWarm.text), `${lang} warm 不得残留占位符`);

      const vExp = compactMod.formatCacheWarmthView(
        { active: true, state: 'expiring', remainingSec: 42, mmss: '0:42', warnRewarmPenalty: false, contextTokens: 84000 },
        lang
      );
      assert.ok(vExp.text.includes('<1m'), `${lang} expiring 状态必须包含 <1m`);

      const vCold = compactMod.formatCacheWarmthView(
        { active: true, state: 'cold', remainingSec: 0, mmss: '0:00', warnRewarmPenalty: true, contextTokens: 84000 },
        lang
      );
      assert.ok(vCold.text.length > 0);
      assert.ok(vCold.tooltip.includes('/compact'), `${lang} cold >=60k Tooltip 必须给出 /compact 决策建议`);
      assert.ok(!/\{\w+\}/.test(vCold.tooltip), `${lang} cold Tooltip 不得残留占位符`);

      const qOver = compactMod.buildCompactQuotaModel({
        lang,
        nowMs: 1_765_600_000_000,
        quotaView: {
          syncState: 'ok',
          fetchedAtMs: 1_765_600_000_000 - 30_000,
          activePool: {
            key: 'gemini',
            title: 'Gemini',
            buckets: [
              { windowKey: '5h', remainingFraction: 0.80, resetAtMs: 1_765_600_000_000 + 4 * 3600_000 },
              { windowKey: 'weekly', remainingFraction: 0.50, resetAtMs: 1_765_600_000_000 + 112 * 3600_000 }
            ]
          }
        }
      });
      assert.ok(qOver.windows[1].weeklyPacingText.includes('1.5x'), `${lang} 周限额 1.5x 超速应包含 1.5x`);
      assert.ok(!/\{\w+\}/.test(qOver.windows[1].weeklyPacingText), `${lang} 周配速文案不得残留占位符`);
    }

    // 2) 账号卡片周配额池副标题：1.5x 超速生成 pacingWarnText，0.8x 健康配速为空
    const fixedNow = 1_765_600_000_000;
    const barsOver = settingsUiMod.buildAccountQuotaBarsSpec({
      email: 'elvis@example.com',
      quotaSnapshot: {
        fetchedAtMs: fixedNow - 20_000,
        pools: [{
          poolKey: 'shared_gemini_main',
          title: 'Gemini',
          buckets: [
            { windowKey: '5h', remainingFraction: 0.2, resetAtMs: fixedNow + 4 * 3600_000 },
            { windowKey: 'weekly', remainingFraction: 0.5, resetAtMs: fixedNow + 112 * 3600_000 }
          ]
        }]
      }
    }, {}, { nowMs: fixedNow, lang: 'zh-CN' });
    const bar5h = barsOver.find((b) => b.barKey === 'gemini:5h');
    const bar7d = barsOver.find((b) => b.barKey === 'gemini:7d');
    assert.equal(Boolean(bar5h?.pacingWarnText), false, '5H 池不应挂周配速微标');
    assert.ok(bar7d?.pacingWarnText && bar7d.pacingWarnText.includes('1.5x'), '7D 超速池必须带 1.5x 微提示');

    const barsHealthy = settingsUiMod.buildAccountQuotaBarsSpec({
      email: 'healthy@example.com',
      quotaSnapshot: {
        fetchedAtMs: fixedNow - 20_000,
        pools: [{
          poolKey: 'shared_gemini_main',
          title: 'Gemini',
          buckets: [
            { windowKey: 'weekly', remainingFraction: 0.6, resetAtMs: fixedNow + 84 * 3600_000 }
          ]
        }]
      }
    }, {}, { nowMs: fixedNow, lang: 'zh-CN' });
    assert.equal(Boolean(barsHealthy[0]?.pacingWarnText), false, '0.8x 健康周配速不应展示多余警告文字');

    // 3) 精简面板 DOM 胶囊渲染与非空转定时器生命周期（hidden 停表、cold 停表、unmount 归零）
    const { doc, MockMutationObserver } = createMockDom();
    const prevMO = global.MutationObserver;
    global.MutationObserver = MockMutationObserver;
    try {
      const overview = doc.createElement('div');
      overview.setAttribute('data-testid', 'overview-panel');
      const scrollBox = doc.createElement('div');
      scrollBox.className = 'flex flex-col overflow-y-auto divide-y divide-border';
      overview.appendChild(scrollBox);
      doc.body.appendChild(overview);

      const ctrl = compactMod.createCompactRightPaneController({
        document: doc,
        cacheWarmthTickIntervalMs: 15
      });

      const realNow = Date.now();
      const ctxWarm = compactMod.buildCompactContextModel({
        lang: 'zh-CN',
        theme: 'dark',
        nowMs: realNow,
        rpDetail: { sessionId: 's-cache', usedTokens: 84000, usedSource: 'reported', limitTokens: 200000, recentTurns: [] },
        calls: [{ callId: 'c1', timestamp: realNow - 48_000, inputTokens: 8000, cacheReadTokens: 76000, isStreaming: false }],
        cacheTtlMs: 50_000 // 剩 2 秒即冷失效，加速验证自动停表
      });
      const qHealthy = compactMod.buildCompactQuotaModel({
        lang: 'zh-CN',
        nowMs: realNow,
        quotaView: {
          syncState: 'ok',
          fetchedAtMs: realNow - 10_000,
          activePool: {
            key: 'gemini',
            title: 'Gemini',
            buckets: [{ windowKey: 'weekly', remainingFraction: 0.5, resetAtMs: realNow + 112 * 3600_000 }]
          }
        }
      });

      ctrl.render(ctxWarm, qHealthy);
      const chip = doc.querySelector('[data-testid="ag-compact-cache-warmth"]');
      assert.ok(chip, '满足 >=30k 且有缓存时应挂载缓存保温微胶囊');
      assert.equal(chip.getAttribute('data-cache-state'), 'expiring');
      assert.equal(ctrl.getListenerStats().timerCount, 1, 'expiring 可见状态下仅挂 1 个单发 setTimeout');
      const pacingBadge = doc.querySelector('[data-testid="ag-compact-quota-pacing-weekly"]');
      assert.ok(pacingBadge && pacingBadge.textContent.includes('1.5x'), '周配额副标题应渲染 1.5x 提前耗尽微提示');

      // 窗口隐藏时立即停表 (0 空转开销)
      doc.hidden = true;
      for (const fn of (doc._docListeners.get('visibilitychange') || [])) fn({ type: 'visibilitychange' });
      assert.equal(ctrl.getListenerStats().timerCount, 0, 'document.hidden=true 时必须立即清除保温计时器');

      // 恢复可见并将 ttl 设为已过期 => 原地切换为 cold 且不再重排任何定时器
      ctxWarm.cacheWarmth._input.lastCompletedAtMs = Date.now() - 60_000;
      doc.hidden = false;
      for (const fn of (doc._docListeners.get('visibilitychange') || [])) fn({ type: 'visibilitychange' });
      assert.equal(chip.getAttribute('data-cache-state'), 'cold');
      assert.equal(chip.textContent, '缓存已冷');
      assert.match(chip.title, /\/compact/);
      assert.equal(ctrl.getListenerStats().timerCount, 0, '进入 cold 状态后必须保持 0 空转定时器');

      ctrl.unmount();
      assert.equal(ctrl.getListenerStats().timerCount, 0);
      assert.equal(ctrl.getListenerStats().listenerCount, 0);
    } finally {
      global.MutationObserver = prevMO;
    }
  } finally {
    globalThis.__AG_LOCALIZE_DICT__ = prevLocalize;
    globalThis.__AG_NORMALIZE_PANEL_LANG__ = prevNormLang;
  }
});

test('V22-P1-1: 精简面板开场固定底座税占比 (Harness Ballast Ratio) 轻量首轮防误报、重型底座微标/Top 3 Tooltip 与 21 语覆盖', () => {
  const localesDir = path.join(__dirname, '..', 'src/renderer/locales');
  const localeFiles = fs.readdirSync(localesDir).filter((f) => f.endsWith('.json')).sort();
  const prevLocalize = globalThis.__AG_LOCALIZE_DICT__;
  const prevNormLang = globalThis.__AG_NORMALIZE_PANEL_LANG__;
  const bundles = {};
  for (const lf of localeFiles) {
    bundles[lf.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(localesDir, lf), 'utf8'));
  }
  const all21 = ['zh-CN', 'zh-TW', 'en', ...Object.keys(bundles)];
  globalThis.__AG_NORMALIZE_PANEL_LANG__ = (l) => (all21.includes(l) ? l : 'zh-CN');
  globalThis.__AG_LOCALIZE_DICT__ = (lang, triDict, ns) => {
    if (lang === 'zh-CN' || lang === 'zh-TW' || lang === 'en') return triDict[lang];
    const b = bundles[lang] || {};
    const out = {};
    for (const [k, enVal] of Object.entries(triDict.en)) {
      out[k] = b[`${ns}.${k}`] || enVal;
    }
    return out;
  };
  try {
    // 1) 21 语格式化无占位符残留校验
    for (const lang of all21) {
      const view = compactMod.formatBallastSummaryView({
        active: true,
        heavyWarn: true,
        ballastTokens: 44000,
        sessionNetTokens: 16000,
        effectiveUsed: 60000,
        shareOfUsedPct: 73.3,
        shareOfWindowPct: 22.0,
        topBallastItems: [
          { name: 'mcp_figma', category: 'mcpTools', tokens: 20000 },
          { name: 'AGENTS.md', category: 'memoryFiles', tokens: 14000 }
        ]
      }, lang);
      assert.ok(view.summaryText.length > 0 && !/\{\w+\}/.test(view.summaryText), `${lang} summaryText 不得残留占位符`);
      assert.ok(view.heavyBadgeText.includes('73%') && !/\{\w+\}/.test(view.heavyBadgeText), `${lang} heavyBadgeText 应含 73%`);
      assert.ok(view.tooltip.includes('mcp_figma') && !/\{\w+\}/.test(view.tooltip), `${lang} tooltip 应包含 Top 常驻项`);
    }

    // 2) DOM 渲染核验：轻量首轮 (12k / 14k) 不挂载偏重微标，重型底座 (44k / 60k) 挂载偏重微标与合并 Tooltip
    const { doc, MockMutationObserver } = createMockDom();
    const prevMO = global.MutationObserver;
    global.MutationObserver = MockMutationObserver;
    try {
      const overview = doc.createElement('div');
      overview.setAttribute('data-testid', 'overview-panel');
      const scrollBox = doc.createElement('div');
      scrollBox.className = 'flex flex-col overflow-y-auto divide-y divide-border';
      overview.appendChild(scrollBox);
      doc.body.appendChild(overview);

      const ctrl = compactMod.createCompactRightPaneController({ document: doc });
      const qIdle = compactMod.buildCompactQuotaModel({ lang: 'zh-CN', quotaView: { syncState: 'idle', pools: [] } });

      const ctxLight = compactMod.buildCompactContextModel({
        lang: 'zh-CN',
        rpDetail: { sessionId: 's-light', usedTokens: 14000, usedSource: 'reported', limitTokens: 200000, recentTurns: [] },
        dbContext: {
          usedTokens: 14000,
          maxTokens: 200000,
          groups: [
            { label: 'System Prompt', tokens: 7000, children: [] },
            { label: 'Rules', tokens: 5000, children: [{ label: 'AGENTS.md', tokens: 5000 }] },
            { label: 'Chat Messages', tokens: 2000, children: [] }
          ]
        }
      });
      assert.equal(ctxLight.ballastSummary.heavyWarn, false);
      ctrl.render(ctxLight, qIdle, { force: true });
      assert.equal(doc.querySelector('[data-testid="ag-compact-ballast-badge"]'), null, '轻量首轮不得渲染偏重微标');
      const barLight = doc.querySelector('[data-testid="ag-compact-bar-wrap"]');
      assert.ok(barLight && barLight.title.includes('固定底座'), '拆解进度条 Tooltip 应展示固定底座与会话净增');

      const ctxHeavy = compactMod.buildCompactContextModel({
        lang: 'zh-CN',
        rpDetail: { sessionId: 's-heavy', usedTokens: 60000, usedSource: 'reported', limitTokens: 200000, recentTurns: [] },
        dbContext: {
          usedTokens: 60000,
          maxTokens: 200000,
          groups: [
            { label: 'System Prompt', tokens: 10000, children: [] },
            { label: 'MCP Tools', tokens: 22000, children: [{ label: 'mcp_figma', tokens: 22000 }] },
            { label: 'Rules', tokens: 12000, children: [{ label: 'AGENTS.md', tokens: 12000 }] },
            { label: 'Chat Messages', tokens: 16000, children: [] }
          ]
        }
      });
      assert.equal(ctxHeavy.ballastSummary.heavyWarn, true);
      ctrl.render(ctxHeavy, qIdle, { force: true });
      const heavyBadge = doc.querySelector('[data-testid="ag-compact-ballast-badge"]');
      assert.ok(heavyBadge, '重型底座 >=30k 应渲染偏重微标');
      assert.equal(heavyBadge.textContent, '底座偏重 73%');
      assert.ok(heavyBadge.title.includes('mcp_figma') && heavyBadge.title.includes('AGENTS.md'));

      ctrl.dispose();
    } finally {
      global.MutationObserver = prevMO;
    }
  } finally {
    globalThis.__AG_LOCALIZE_DICT__ = prevLocalize;
    globalThis.__AG_NORMALIZE_PANEL_LANG__ = prevNormLang;
  }
});

test('2.40.0 空会话顶栏兜底：缺原生 toggle-overview-panel 时稳挂 pane-titlebar-toolbar 右侧，排除左侧栏/窗口控制区并在原生出现后自动迁移', () => {
  const { doc } = createMockDom();

  // 1) 只有左侧栏与窗口控制按钮区时绝不误挂载
  const sidebar = doc.createElement('aside');
  const sidebarBtn = doc.createElement('button');
  sidebarBtn.setAttribute('aria-label', 'Sidebar Toggle');
  sidebarBtn.getBoundingClientRect = () => ({ left: 16, top: 12, width: 28, height: 24 });
  sidebar.appendChild(sidebarBtn);
  doc.body.appendChild(sidebar);

  const winCtrlHeader = doc.createElement('header');
  const winCtrls = doc.createElement('div');
  winCtrls.className = 'window-controls-container';
  const minBtn = doc.createElement('button');
  minBtn.setAttribute('aria-label', 'Minimize');
  const closeBtn = doc.createElement('button');
  closeBtn.setAttribute('aria-label', 'Close Window');
  winCtrls.appendChild(minBtn);
  winCtrls.appendChild(closeBtn);
  winCtrlHeader.appendChild(winCtrls);
  doc.body.appendChild(winCtrlHeader);

  assert.equal(compactMod.findOverviewToggleButton(doc), null);
  assert.equal(compactMod.findFallbackToolbarAnchor(doc), null, '仅有左侧栏与窗口控制按钮时不得命中兜底锚点');

  let mode = 'full';
  const ctrl = compactMod.createOverviewModeToggleController({
    document: doc,
    onToggleDisplayMode: () => { mode = mode === 'compact' ? 'full' : 'compact'; }
  });
  const rNone = ctrl.sync({ displayMode: mode, lang: 'zh-CN', theme: 'dark', force: true });
  assert.equal(rNone.mounted, false);

  // 2) 空会话页出现 [data-testid="pane-titlebar-toolbar"] 但宿主 D2d 未渲染原生概览按钮：应兜底挂在工具栏右侧且位于窗口控制前
  const toolbar = doc.createElement('div');
  toolbar.setAttribute('data-testid', 'pane-titlebar-toolbar');
  toolbar.getBoundingClientRect = () => ({ left: 820, top: 10, width: 160, height: 28 });
  const moreBtn = doc.createElement('button');
  moreBtn.setAttribute('aria-label', 'More Actions');
  moreBtn.getBoundingClientRect = () => ({ left: 920, top: 12, width: 24, height: 24 });
  toolbar.appendChild(moreBtn);
  doc.body.appendChild(toolbar);

  const fbAnchor = compactMod.findFallbackToolbarAnchor(doc);
  assert.ok(fbAnchor && fbAnchor.parent === toolbar && fbAnchor.kind === 'pane-titlebar-toolbar');

  const rFallback = ctrl.sync({ displayMode: mode, lang: 'zh-CN', theme: 'dark', force: true });
  assert.equal(rFallback.mounted, true);
  assert.equal(rFallback.fallback, true);
  const toggleBtn = ctrl.getButtonEl();
  assert.ok(toggleBtn && toggleBtn.parentElement === toolbar);
  assert.equal(toggleBtn.getAttribute('data-ag-mount-kind'), 'fallback');

  // 点击切换模式在兜底态下正常工作
  toggleBtn.click();
  assert.equal(mode, 'compact');
  const rFallbackCompact = ctrl.sync({ displayMode: mode, lang: 'zh-CN', theme: 'dark' });
  assert.equal(rFallbackCompact.mounted, true);
  assert.equal(rFallbackCompact.fallback, true);
  assert.equal(toggleBtn.getAttribute('data-mode-icon'), 'compact');
  assert.equal(toggleBtn.getAttribute('data-active'), null);
  assert.equal(toggleBtn.getAttribute('aria-pressed'), null);

  // 3) 用户发消息后宿主渲染出原生 [data-testid="toggle-overview-panel"]：下次 sync 自动无缝迁移至原生按钮正左侧
  const ovBtn = doc.createElement('button');
  ovBtn.setAttribute('data-testid', 'toggle-overview-panel');
  ovBtn.getBoundingClientRect = () => ({ left: 890, top: 12, width: 24, height: 24 });
  toolbar.insertBefore(ovBtn, moreBtn);

  const rMigrated = ctrl.sync({ displayMode: mode, lang: 'zh-CN', theme: 'dark' });
  assert.equal(rMigrated.mounted, true);
  assert.equal(rMigrated.fallback, false);
  assert.equal(toggleBtn.nextSibling, ovBtn, '原生概览按钮出现后必须自动迁移到其正左侧');
  assert.equal(toggleBtn.getAttribute('data-ag-mount-kind'), 'overview');
  assert.equal(doc.querySelectorAll('[data-ag-overview-mode-toggle="true"]').length, 1);

  // 4) 切回新空会话导致原生 ovBtn 销毁：再次同步无缝回落到工具栏兜底位不失踪
  ovBtn.remove();
  const rBackToFb = ctrl.sync({ displayMode: mode, lang: 'zh-CN', theme: 'dark' });
  assert.equal(rBackToFb.mounted, true);
  assert.equal(rBackToFb.fallback, true);
  assert.equal(toggleBtn.getAttribute('data-ag-mount-kind'), 'fallback');

  // 5) main.js 顶栏唤醒选择器补齐 2.40.0 的 [data-testid="toggle-overview-panel"] 与 [data-overview-panel-toggle]
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  assert.ok(
    mainSrc.includes('[data-testid="toggle-overview-panel"], [data-overview-panel-toggle], [data-testid="overview-panel-overview-toggle"]'),
    'src/renderer/main.js 顶栏唤醒选择器须包含 2.40.0 的 toggle-overview-panel 与 data-overview-panel-toggle'
  );

  ctrl.dispose();
  assert.equal(ctrl.getListenerStats().listenerCount, 0);
  assert.equal(doc.querySelectorAll('[data-ag-overview-mode-toggle="true"]').length, 0);
});

test('双模式对比弹窗：真机 WebP 实拍图深浅双主题切换与点击灯箱 Esc 优先关闭', () => {
  const { doc } = createMockDom();
  const dispatchDocKey = (key) => {
    const list = (doc._docListeners.get('keydown') || []).slice();
    const ev = { key, preventDefault() {}, stopPropagation() {} };
    for (const fn of list) fn(ev);
  };

  // 1) 四张 WebP 资产均可解析为有效 data:image/webp;base64, 且深浅/双模式各不相同
  const cDark = compactMod.resolveShowcasePreviewSrc('compact', 'dark');
  const cLight = compactMod.resolveShowcasePreviewSrc('compact', 'light');
  const fDark = compactMod.resolveShowcasePreviewSrc('full', 'dark');
  const fLight = compactMod.resolveShowcasePreviewSrc('full', 'light');
  for (const [label, uri] of [['compact-dark', cDark], ['compact-light', cLight], ['full-dark', fDark], ['full-light', fLight]]) {
    assert.ok(uri.startsWith('data:image/webp;base64,'), `${label} 应返回有效 WebP Data URI`);
    assert.ok(uri.length > 5000, `${label} WebP Data URI 不应为空占位`);
  }
  assert.notEqual(cDark, cLight, '精简模式深浅主题截图应独立区分');
  assert.notEqual(fDark, fLight, '完整模式深浅主题截图应独立区分');
  assert.notEqual(cDark, fDark, '精简模式与完整模式截图应独立区分');

  // 2) 打开深色双模式对比弹窗，验证真实 <img> 节点与属性
  const dismissed = [];
  const chosen = [];
  const showcase = compactMod.createDualModeShowcaseController({
    document: doc,
    onDismiss: (r) => dismissed.push(r),
    onChooseMode: (m) => chosen.push(m)
  });

  showcase.open({ force: true, displayMode: 'compact', lang: 'zh-CN', theme: 'dark' });
  assert.equal(showcase.isVisible(), true);
  assert.equal(showcase.isLightboxVisible(), false);

  const imgCompactDark = doc.querySelector('[data-testid="ag-dual-mode-img-compact"]');
  const imgFullDark = doc.querySelector('[data-testid="ag-dual-mode-img-full"]');
  assert.ok(imgCompactDark && imgCompactDark.tagName === 'IMG');
  assert.ok(imgFullDark && imgFullDark.tagName === 'IMG');
  assert.equal(imgCompactDark.className, 'ag-dms-preview-img');
  assert.equal(imgFullDark.className, 'ag-dms-preview-img');
  assert.equal(imgCompactDark.src, cDark);
  assert.equal(imgFullDark.src, fDark);
  assert.equal(imgCompactDark.draggable, false);
  assert.equal(imgCompactDark.decoding, 'async');
  assert.ok(String(imgCompactDark.alt || '').length > 0);

  // 3) 切换至浅色主题时自动更新为浅色实拍 WebP
  showcase.sync({ displayMode: 'compact', lang: 'zh-CN', theme: 'light' });
  const imgCompactLight = doc.querySelector('[data-testid="ag-dual-mode-img-compact"]');
  const imgFullLight = doc.querySelector('[data-testid="ag-dual-mode-img-full"]');
  assert.equal(imgCompactLight.src, cLight);
  assert.equal(imgFullLight.src, fLight);

  // 4) 点击预览图打开灯箱，按 Escape 仅关闭灯箱不关闭外层双模式弹窗
  const previewFull = doc.querySelector('[data-testid="ag-dual-mode-preview-full"]');
  assert.ok(previewFull);
  previewFull.click();
  assert.equal(showcase.isLightboxVisible(), true);
  const lb = doc.querySelector('[data-testid="ag-dual-mode-lightbox"]');
  const lbImg = doc.querySelector('[data-testid="ag-dual-mode-lightbox-img"]');
  assert.ok(lb && lbImg && lbImg.src === fLight);

  dispatchDocKey('Escape');
  assert.equal(showcase.isLightboxVisible(), false, '首次 Escape 应关闭灯箱');
  assert.equal(showcase.isVisible(), true, '首次 Escape 关闭灯箱时不得关闭外层双模式弹窗');
  assert.deepEqual(dismissed, []);

  // 5) 再次打开灯箱后点关闭按钮仅关闭灯箱；再按 Escape 才关闭主弹窗
  previewFull.click();
  assert.equal(showcase.isLightboxVisible(), true);
  const lbClose = doc.querySelector('[data-testid="ag-dual-mode-lightbox-close"]');
  assert.ok(lbClose);
  lbClose.click();
  assert.equal(showcase.isLightboxVisible(), false);
  assert.equal(showcase.isVisible(), true);

  dispatchDocKey('Escape');
  assert.equal(showcase.isVisible(), false, '无灯箱时按 Escape 应正常关闭双模式弹窗');
  assert.deepEqual(dismissed, ['escape']);
  assert.equal(showcase.getListenerStats().listenerCount, 0);

  // 6) 校验构建产物已内联 4 张 WebP 实拍截图且无占位符残留
  const builtRenderer = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-renderer.js'), 'utf8');
  assert.equal(/@INSERT_SHOWCASE_/.test(builtRenderer), false, '构建产物中不应残留 @INSERT_SHOWCASE_ 占位符');
  assert.ok(builtRenderer.includes(cDark), '构建产物应内联精简模式深色 WebP');
  assert.ok(builtRenderer.includes(cLight), '构建产物应内联精简模式浅色 WebP');
  assert.ok(builtRenderer.includes(fDark), '构建产物应内联完整模式深色 WebP');
  assert.ok(builtRenderer.includes(fLight), '构建产物应内联完整模式浅色 WebP');
  assert.deepEqual(chosen, []);
  showcase.dispose();
});

test('精简右侧工作台原地主题切换：setTheme 与纯 theme 变化 render 均 0 次 DOM 重建且同步更新调色板色块与额度色条', () => {
  const { doc } = createMockDom();
  const scroll = doc.createElement('div');
  scroll.className = 'flex flex-col overflow-y-auto divide-y divide-border';
  scroll.setAttribute('data-testid', 'overview-panel-scroll-container');
  const overview = doc.createElement('div');
  overview.setAttribute('data-testid', 'overview-panel');
  overview.appendChild(scroll);
  doc.body.appendChild(overview);

  const ctrl = compactMod.createCompactRightPaneController({ document: doc });
  const ctxDark = compactMod.buildCompactContextModel({
    lang: 'zh-CN',
    theme: 'dark',
    sessionId: 'sess-theme-fast',
    usedTokens: 64000,
    limitTokens: 200000,
    groups: [
      { key: 'system', label: 'System', tokens: 12000 },
      { key: 'messages', label: 'Messages', tokens: 52000 }
    ]
  });
  const qModel = compactMod.buildCompactQuotaModel({
    lang: 'zh-CN',
    quotaView: {
      syncState: 'fresh',
      fetchedAtMs: Date.now(),
      pools: [{
        poolKey: 'shared_gemini_main',
        title: 'Gemini',
        buckets: [{ windowKey: '5h', remainingFraction: 0.72, resetAtMs: Date.now() + 3600000 }]
      }]
    }
  });

  const first = ctrl.render(ctxDark, qModel);
  assert.equal(first.mounted, true);
  assert.equal(first.rendered, true);
  const rootEl = doc.getElementById(compactMod.COMPACT_ROOT_ID);
  assert.equal(rootEl.getAttribute('data-theme'), 'dark');
  const firstChildRef = rootEl.children[0];

  let replaceCalls = 0;
  const origReplace = rootEl.replaceChildren.bind(rootEl);
  rootEl.replaceChildren = (...args) => {
    replaceCalls += 1;
    return origReplace(...args);
  };

  // 1) 直接调用 setTheme('light') 零重建切主题
  assert.equal(ctrl.setTheme('light'), true);
  assert.equal(replaceCalls, 0, 'setTheme 必须原地换肤，禁止 replaceChildren 重建 DOM');
  assert.equal(rootEl.getAttribute('data-theme'), 'light');
  assert.equal(scroll.getAttribute('data-ag-theme'), 'light');
  assert.equal(rootEl.children[0], firstChildRef, 'DOM 根节点引用必须保持不变');
  const availSwLight = rootEl.querySelector('[data-cp-pal-key="free"]');
  assert.equal(availSwLight?.style.backgroundColor, compactMod.COMPACT_PALETTE.light.free);

  // 2) 通过 render() 传入仅 theme 变化的新模型同样走零重建原地换肤
  const ctxDarkAgain = { ...ctxDark, theme: 'dark' };
  const second = ctrl.render(ctxDarkAgain, qModel);
  assert.equal(second.rendered, false);
  assert.equal(second.themeInPlace, true);
  assert.equal(replaceCalls, 0, '仅 theme 变化的 render 必须走原地换肤快路径');
  assert.equal(rootEl.getAttribute('data-theme'), 'dark');
  assert.equal(availSwLight?.style.backgroundColor, compactMod.COMPACT_PALETTE.dark.free);
  assert.equal(ctrl.getState().themeInPlaceCount >= 2, true);

  // 3) setSyncing 立即切换 data-theme-syncing 属性反馈
  assert.equal(ctrl.setSyncing(true), true);
  assert.equal(rootEl.getAttribute('data-theme-syncing'), 'true');
  assert.equal(ctrl.setSyncing(false), true);
  assert.equal(rootEl.getAttribute('data-theme-syncing'), null);

  // 4) 精简顶栏原地 setTheme 零重建切色
  const tbParent = doc.createElement('div');
  doc.body.appendChild(tbParent);
  const tbCtrl = compactMod.createCompactTopbarController({ document: doc });
  const tbFirst = tbCtrl.render({ parent: tbParent }, ctxDark, qModel);
  assert.equal(tbFirst.mounted, true);
  const tbHost = doc.getElementById(compactMod.COMPACT_TOPBAR_HOST_ID);
  assert.equal(tbHost.getAttribute('data-theme'), 'dark');
  const tbDot = tbHost.querySelector('[data-cp-pal-key]');
  assert.ok(tbDot, 'compact topbar context dot must carry data-cp-pal-key');
  let tbReplaces = 0;
  const origTbReplace = tbHost.replaceChildren.bind(tbHost);
  tbHost.replaceChildren = (...a) => { tbReplaces += 1; return origTbReplace(...a); };
  assert.equal(tbCtrl.setTheme('light'), true);
  assert.equal(tbReplaces, 0, 'compact topbar setTheme must update in place without replaceChildren');
  assert.equal(tbHost.getAttribute('data-theme'), 'light');
  assert.equal(tbDot.style.backgroundColor, compactMod.COMPACT_PALETTE.light[tbDot.getAttribute('data-cp-pal-key')]);
  tbCtrl.dispose();
  ctrl.dispose();
});

test('Issue #458: uiPreferences.compactAutoOpenOverviewOnNewSession 默认关闭并支持持久化读写', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-compact-auto-open-pref-'));
  try {
    const initial = collector.getPluginSettings({ stateDir: tmpDir });
    assert.equal(initial.ok, true);
    assert.equal(initial.compactAutoOpenOverviewOnNewSession, false);

    const savedOn = collector.savePluginSettings({
      stateDir: tmpDir,
      compactAutoOpenOverviewOnNewSession: true
    });
    assert.equal(savedOn.ok, true);
    const afterOn = collector.getPluginSettings({ stateDir: tmpDir });
    assert.equal(afterOn.compactAutoOpenOverviewOnNewSession, true);
    assert.equal(afterOn.uiPreferences?.compactAutoOpenOverviewOnNewSession, true);

    const savedOff = collector.savePluginSettings({
      stateDir: tmpDir,
      uiPreferences: { compactAutoOpenOverviewOnNewSession: false }
    });
    assert.equal(savedOff.ok, true);
    const afterOff = collector.getPluginSettings({ stateDir: tmpDir });
    assert.equal(afterOff.compactAutoOpenOverviewOnNewSession, false);
    assert.equal(afterOff.uiPreferences?.compactAutoOpenOverviewOnNewSession, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Issue #458: 精简模式新会话自动展开右侧概览栏默认关闭，开启后仅触发一次并尊重手动关闭/隐藏态/冷却期', () => {
  const { doc } = createMockDom();
  const qModel = compactMod.buildCompactQuotaModel({
    lang: 'zh-CN',
    quotaView: {
      syncState: 'ok',
      fetchedAtMs: Date.now() - 10_000,
      planTierName: 'PRO',
      activePool: { key: 'gemini', title: 'Gemini', buckets: [{ windowKey: '5h', remainingFraction: 0.8 }] }
    }
  });
  const makeCtx = (sessionId) => compactMod.buildCompactContextModel({
    lang: 'zh-CN',
    theme: 'dark',
    rpDetail: { sessionId, usedTokens: 12000, usedSource: 'reported', limitTokens: 200000, modelKey: 'gemini 4 neon', recentTurns: [] }
  });

  let overviewEl = null;
  let toggleClicks = 0;
  const ovBtn = doc.createElement('button');
  ovBtn.setAttribute('data-testid', 'toggle-overview-panel');
  ovBtn.setAttribute('aria-label', '切换概览面板');
  ovBtn.setAttribute('aria-pressed', 'false');
  const openOverviewDom = () => {
    if (overviewEl && overviewEl.isConnected) return;
    overviewEl = doc.createElement('div');
    overviewEl.setAttribute('data-testid', 'overview-panel');
    const scrollBox = doc.createElement('div');
    scrollBox.className = 'flex flex-col overflow-y-auto divide-y divide-border';
    overviewEl.appendChild(scrollBox);
    doc.body.appendChild(overviewEl);
    ovBtn.setAttribute('aria-pressed', 'true');
  };
  const closeOverviewDom = () => {
    if (overviewEl && overviewEl.isConnected) overviewEl.remove();
    overviewEl = null;
    ovBtn.setAttribute('aria-pressed', 'false');
  };
  ovBtn.addEventListener('click', () => {
    toggleClicks++;
    if (overviewEl && overviewEl.isConnected) closeOverviewDom();
    else openOverviewDom();
  });
  doc.body.appendChild(ovBtn);

  // 1) 默认关闭：不自动点击原生概览按钮
  const defaultCtrl = compactMod.createCompactRightPaneController({ document: doc, autoOpenCooldownMs: 1 });
  defaultCtrl.render(makeCtx('sess-default-off'), qModel, { force: true });
  assert.equal(toggleClicks, 0, '默认关闭时不应自动展开概览栏');
  defaultCtrl.dispose();

  // 2) 开启后、窗口隐藏态不触发
  doc.hidden = true;
  const ctrl = compactMod.createCompactRightPaneController({
    document: doc,
    autoOpenOverview: true,
    autoOpenCooldownMs: 1
  });
  ctrl.render(makeCtx('sess-hidden'), qModel, { force: true });
  assert.equal(toggleClicks, 0, '窗口处于隐藏态时不应自动展开');

  // 3) 窗口可见 + 精简模式 + 概览栏未展开 -> 自动点击一次
  doc.hidden = false;
  ctrl.render(makeCtx('sess-1'), qModel, { force: true });
  assert.equal(toggleClicks, 1, '新会话进入精简模式应自动触发一次展开');
  assert.ok(overviewEl && overviewEl.isConnected, '点击后概览栏应已展开');

  // 4) 用户手动点击切换按钮关闭概览栏 -> 当前会话不再自动弹回
  ovBtn.click(); // 模拟用户手动关闭（toggleClicks=2）
  assert.equal(toggleClicks, 2);
  assert.equal(overviewEl, null);
  ctrl.render(makeCtx('sess-1'), qModel, { force: true });
  assert.equal(toggleClicks, 2, '同一会话手动收起后不得再次自动弹回');

  // 5) 切换到新会话 ID（超出冷却期）-> 自动展开一次
  const waitUntil = Date.now() + 5;
  while (Date.now() < waitUntil) { /* brief spin past 1ms cooldown */ }
  ctrl.render(makeCtx('sess-2'), qModel, { force: true });
  assert.equal(toggleClicks, 3, '切换到新会话 ID 后应自动展开一次');
  assert.ok(overviewEl && overviewEl.isConnected);

  // 6) 冷却期内即便切到新会话也不重复触发
  const cooldownCtrl = compactMod.createCompactRightPaneController({
    document: doc,
    autoOpenOverview: true,
    autoOpenCooldownMs: 60_000
  });
  closeOverviewDom();
  const clicksBeforeCooldown = toggleClicks;
  cooldownCtrl.render(makeCtx('sess-cd-1'), qModel, { force: true });
  assert.equal(toggleClicks, clicksBeforeCooldown + 1);
  closeOverviewDom();
  cooldownCtrl.render(makeCtx('sess-cd-2'), qModel, { force: true });
  assert.equal(toggleClicks, clicksBeforeCooldown + 1, '冷却期内不应重复触发自动展开');

  ctrl.dispose();
  cooldownCtrl.dispose();
});

test('Issue #458: 设置面板包含精简模式新会话自动展开开关，完整模式置灰且精简模式可操作', () => {
  const settingsUiSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'context-settings-ui.js'), 'utf8');
  assert.ok(
    settingsUiSrc.includes('id="ag-ns-row-compact-auto-open-overview-on-new-session"'),
    '设置面板模板应包含新会话自动展开概览栏开关行'
  );
  assert.ok(
    settingsUiSrc.includes('data-ag-ns-switch="compactAutoOpenOverviewOnNewSession"'),
    '设置面板开关按钮应绑定 compactAutoOpenOverviewOnNewSession'
  );
  assert.ok(
    settingsUiSrc.includes("applySubRowDisabled('ag-ns-row-compact-auto-open-overview-on-new-session', isFullDisplayMode, compactOnlyHint)"),
    '完整模式下该开关应跟随精简模式分组置灰提示仅精简模式生效'
  );
});
