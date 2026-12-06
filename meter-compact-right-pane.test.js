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

const compactMod = require('./src/renderer/compact-right-pane.js');
const rpMod = require('./src/renderer/right-pane-session.js');
const collector = require('./meter-collector.js');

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

    // 一键切回完整模式
    doc.querySelector('[data-testid="ag-compact-switch-full"]').click();
    assert.equal(switchedMode, 'full');

    // 卸载后所有观察器与文档监听器严格归零
    ctrl.unmount();
    assert.equal(ctrl.getListenerStats().observerCount, 0);
    assert.equal(ctrl.getListenerStats().listenerCount, 0);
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
