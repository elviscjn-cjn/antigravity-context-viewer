'use strict';
/**
 * v1.0.63 底层 7 层内核透视全面单元测试 (tests/meter-v1063-kernel-xray.test.js)
 *
 * 覆盖：
 * 1. kernel-xray.js 核心状态机 buildKernelXraySnapshot：L1 暗装注入 / L2 缓存判定与压缩 /
 *    L3 首字等待 vs 429 限流退避 / L4 思考流与正文流分离 / L5 本地白名单 vs 云端审查暗卡 /
 *    L6 原子工具步骤 / L7 子代理并发与后置回环。
 * 2. 主聊天区原生「正在运行 / Running」微状态副标挂载器（幂等挂载、排除插件自身 DOM、运行结束自动清除）。
 * 3. 形态一 · 精简面板实时内核透视脉冲条（运行态/就绪态、点击原地展开 L1-L7 比例条与微动作流水、销毁零泄漏）。
 * 4. 形态二 · 完整面板「时间泳道 | 内核透视」双视图（Sliding Pill 滑动药丸底块、禁用词红线、L1-L7 全链路与筛选）。
 * 5. 21 国语言包完整性及构建产物 lib/meter-renderer.js 符号校验。
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const kernelXray = require('../src/renderer/kernel-xray.js');
const compactMod = require('../src/renderer/compact-right-pane.js');

function loadI18nRuntime(targetGlobal = globalThis) {
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/i18n.js'), 'utf8');
  const localesDir = path.join(ROOT, 'src/renderer/locales');
  const bundles = {};
  for (const lf of fs.readdirSync(localesDir).filter((f) => f.endsWith('.json')).sort()) {
    bundles[lf.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(localesDir, lf), 'utf8'));
  }
  const ctx = vm.createContext({
    console, Intl, URL, Date, Math, JSON, Object, Array, Map, Set, RegExp, String, Number, Boolean
  });
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.runInContext(
    i18nSrc.replace('/* @INSERT_PANEL_LOCALES */ {}', () => JSON.stringify(bundles)),
    ctx
  );
  if (targetGlobal) {
    targetGlobal.__AG_T_FOR_LANG__ = ctx.__AG_T_FOR_LANG__;
    targetGlobal.__AG_T__ = ctx.__AG_T__;
    targetGlobal.__AG_TR__ = ctx.__AG_TR__;
    targetGlobal.__AG_NORMALIZE_PANEL_LANG__ = ctx.__AG_NORMALIZE_PANEL_LANG__;
    targetGlobal.__AG_LOCALIZE_DICT__ = ctx.__AG_LOCALIZE_DICT__;
  }
  return ctx;
}

function createLightweightDom() {
  class MockClassList {
    constructor(el) { this._el = el; this._set = new Set(); }
    add(...cls) { cls.forEach((c) => this._set.add(c)); this._sync(); }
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

  class MockNode {
    constructor(tag, doc) {
      this.tagName = String(tag || 'DIV').toUpperCase();
      this.ownerDocument = doc;
      this.nodeType = 1;
      this.parentElement = null;
      this.parentNode = null;
      this.children = [];
      this.attributes = new Map();
      this.style = { setProperty() {}, removeProperty() {}, getPropertyValue() { return ''; } };
      this.hidden = false;
      this.disabled = false;
      this.tabIndex = -1;
      this._className = '';
      this.classList = new MockClassList(this);
      this._textContent = '';
      this.title = '';
      this._listeners = new Map();
    }
    get childNodes() { return this.children; }
    get childElementCount() { return this.children.filter((c) => c instanceof MockNode).length; }
    get firstChild() { return this.children[0] || null; }
    get lastElementChild() {
      const els = this.children.filter((c) => c instanceof MockNode);
      return els.length ? els[els.length - 1] : null;
    }
    get nextSibling() {
      const p = this.parentElement || this.parentNode;
      if (!p) return null;
      const idx = p.children.indexOf(this);
      return idx >= 0 && idx + 1 < p.children.length ? p.children[idx + 1] : null;
    }
    get id() { return this.attributes.get('id') || ''; }
    set id(v) { this.attributes.set('id', String(v || '')); }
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
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
    hasAttribute(k) { return this.attributes.has(k); }
    removeAttribute(k) { this.attributes.delete(k); }
    getRootNode() { return this.ownerDocument; }
    getBoundingClientRect() {
      return this.hidden ? { left: 0, top: 0, width: 0, height: 0 } : { left: 0, top: 0, width: 340, height: 500 };
    }
    getClientRects() { return this.hidden ? [] : [{ width: 340, height: 500 }]; }
    appendChild(child) {
      if (!child) return child;
      if (child._isFrag || child.nodeType === 11) {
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
    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      if (child.parentElement) {
        const oldIdx = child.parentElement.children.indexOf(child);
        if (oldIdx >= 0) child.parentElement.children.splice(oldIdx, 1);
      }
      const idx = this.children.indexOf(ref);
      child.parentElement = this;
      child.parentNode = this;
      if (idx >= 0) this.children.splice(idx, 0, child);
      else this.children.push(child);
      return child;
    }
    replaceChildren(...nodes) {
      for (const c of this.children) { c.parentElement = null; c.parentNode = null; }
      this.children = [];
      for (const n of nodes) this.appendChild(n);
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
        cur = cur.parentElement || cur.parentNode;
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
  }

  const doc = {
    nodeType: 9,
    head: null,
    body: null,
    defaultView: null,
    createElement(tag) { return new MockNode(tag, doc); },
    createElementNS(_ns, tag) { return new MockNode(tag, doc); },
    createTextNode(txt) { return { nodeType: 3, nodeValue: String(txt ?? ''), textContent: String(txt ?? ''), parentElement: null, parentNode: null }; },
    createDocumentFragment() {
      return {
        nodeType: 11,
        _isFrag: true,
        children: [],
        appendChild(c) { this.children.push(c); return c; }
      };
    },
    getElementById(id) { return doc.body.querySelector(`#${id}`) || doc.head.querySelector(`#${id}`) || null; },
    querySelector(sel) { return doc.body.querySelector(sel); },
    querySelectorAll(sel) { return doc.body.querySelectorAll(sel); },
    addEventListener() {},
    removeEventListener() {}
  };
  doc.head = new MockNode('head', doc);
  doc.body = new MockNode('body', doc);
  return doc;
}

function buildRichTurnSessionData() {
  const baseMs = 1766000000000;
  return {
    lang: 'zh-CN',
    sessionId: 'sess-xray-001',
    modelLabel: 'Gemini Neon (XHigh)',
    contextUsed: 249000,
    contextBudget: 512000,
    breakdown: {
      items: [
        {
          key: 'rules',
          label: 'System Rules',
          tokens: 11200,
          entries: [
            { label: 'AGENTS.md', category: 'rules', tokens: 6400 },
            { label: 'user_global_rules', category: 'rules', tokens: 4800 }
          ]
        },
        {
          key: 'memoryFiles',
          label: 'Global Memory',
          tokens: 8300,
          entries: [
            { label: 'elvis-global-full.md', category: 'memory', tokens: 5600 },
            { label: 'elvis-soul-memory.md', category: 'memory', tokens: 2700 }
          ]
        },
        {
          key: 'skills',
          label: 'Skills',
          tokens: 4100,
          entries: [
            { label: 'emil-design-eng/SKILL.md', category: 'skills', tokens: 2600 },
            { label: 'micro-interactions/SKILL.md', category: 'skills', tokens: 1500 }
          ]
        },
        {
          key: 'mcpInstructions',
          label: 'MCP & Ephemeral Prompt',
          tokens: 1850,
          entries: [
            { label: 'SessionStart snapshot', category: 'ephemeral', tokens: 1850 }
          ]
        }
      ]
    },
    sessionCalls: [
      {
        callId: 'c1',
        turnIndex: 4,
        stepIndex: 12,
        actualModel: 'Gemini Neon (XHigh)',
        contextWindowTokens: 241000,
        windowTokens: 512000,
        inputTokens: 16000,
        cacheReadTokens: 222000,
        cacheWriteTokens: 3000,
        thinkingTokens: 1240,
        outputTokens: 480,
        ttftMs: 780,
        thinkingMs: 2100,
        outputMs: 740,
        durationMs: 3620,
        startedAtMs: baseMs,
        endedAtMs: baseMs + 3620,
        toolCalls: [
          {
            id: 'tc-read-1',
            stepIndex: 13,
            name: 'read_file',
            path: 'src/renderer/execution-trace.js',
            startLine: 1,
            endLine: 200,
            startMs: baseMs + 3627,
            endMs: baseMs + 3655,
            durationMs: 28,
            safetyReviewMs: 7,
            resultTokens: 2800,
            exitCode: 0
          },
          {
            id: 'tc-edit-1',
            stepIndex: 14,
            name: 'edit_file',
            path: 'src/renderer/compact-right-pane.js',
            startLine: 6850,
            endLine: 6910,
            startMs: baseMs + 4895,
            endMs: baseMs + 4985,
            durationMs: 90,
            resultTokens: 620,
            exitCode: 0
          }
        ]
      },
      {
        callId: 'c2',
        turnIndex: 4,
        stepIndex: 15,
        actualModel: 'Gemini Neon (XHigh)',
        contextWindowTokens: 249000,
        windowTokens: 512000,
        inputTokens: 17000,
        cacheReadTokens: 229000,
        cacheWriteTokens: 3000,
        thinkingTokens: 980,
        outputTokens: 610,
        ttftMs: 820,
        thinkingMs: 1800,
        outputMs: 920,
        durationMs: 3540,
        startedAtMs: baseMs + 5050,
        endedAtMs: baseMs + 8590,
        toolCalls: [
          {
            id: 'tc-cmd-1',
            stepIndex: 16,
            name: 'run_command',
            command: 'node --test tests/meter-v1063-kernel-xray.test.js',
            startMs: baseMs + 9920,
            endMs: baseMs + 10540,
            durationMs: 620,
            safetyReviewMs: 1330,
            resultTokens: 940,
            exitCode: 0
          }
        ]
      }
    ],
    agentCollabHub: {
      subagents: [
        { id: 'sub-1', role: 'i18n Verifier', model: 'Gemini Carbon', status: 'done', elapsedMs: 640 },
        { id: 'sub-2', role: 'Visual QA Probe', model: 'Gemini Neon', status: 'running', elapsedMs: 410 }
      ]
    },
    executionTrace: {
      totalSpanSec: 10.6,
      nodes: [
        { id: 'n1', category: 'user', label: 'user', turnIndex: 4, stepIndex: 12, startMs: baseMs, endMs: baseMs + 100, durationSec: 0.1, tokens: 1200, status: 'ok' },
        { id: 'n2', category: 'assistant', label: 'Gemini Neon (XHigh)', turnIndex: 4, stepIndex: 12, startMs: baseMs + 100, endMs: baseMs + 3620, durationSec: 3.52, inputTokens: 16000, cacheReadTokens: 222000, outputTokens: 480, status: 'ok' },
        { id: 'n3', category: 'tool', label: 'run_command', turnIndex: 4, stepIndex: 16, startMs: baseMs + 9920, endMs: baseMs + 10540, durationSec: 0.62, status: 'ok' }
      ]
    }
  };
}

test('1. buildKernelXraySnapshot: 完整推演 L1-L7 七层底层内核状态机', () => {
  loadI18nRuntime(globalThis);
  const data = buildRichTurnSessionData();
  const snap = kernelXray.buildKernelXraySnapshot(data, {
    isRunning: true,
    phase: 'safety_review',
    activeToolName: 'run_command',
    safetyReviewMs: 1240,
    elapsedMs: 6420,
    nowMs: 1766000010800
  });

  assert.equal(snap.isRunning, true);
  assert.equal(snap.activeLayerId, 'l5_safety');
  assert.equal(snap.activeLayerCode, 'L5');
  assert.equal(snap.layers.length, 7);
  assert.deepEqual(snap.layers.map((l) => l.code), ['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7']);

  // L1 暗装注入四类完整拆解
  assert.equal(snap.injections.breakdownByKind.rules, 11200);
  assert.equal(snap.injections.breakdownByKind.memory, 8300);
  assert.equal(snap.injections.breakdownByKind.skills, 4100);
  assert.equal(snap.injections.breakdownByKind.ephemeral, 1850);
  assert.equal(snap.injections.totalTokens, 25450);
  assert.ok(snap.injections.items.some((i) => i.label === 'AGENTS.md'));

  // L2 上下文装配与缓存命中率
  assert.equal(snap.contextCache.packedTokens, 249000);
  assert.equal(snap.contextCache.limitTokens, 512000);
  assert.equal(snap.contextCache.cacheHitPct, 92);
  assert.equal(snap.contextCache.compactionTriggered, false);

  // L3 TTFT 等待（无 429 退避）
  assert.equal(snap.waitRateLimit.ttftMs, 820);
  assert.equal(snap.waitRateLimit.rateLimitActive, false);
  assert.equal(snap.waitRateLimit.waitKind, 'ttft');

  // L4 思考流与正文流分离
  assert.equal(snap.streamSplit.thinkingEffort, 'XHigh');
  assert.equal(snap.streamSplit.thinkingTokens, 980);
  assert.equal(snap.streamSplit.outputTokens, 610);
  assert.ok(snap.streamSplit.thinkingTps > 400);
  assert.equal(snap.streamSplit.thinkingSharePct + snap.streamSplit.outputSharePct, 100);

  // L5 本地白名单 vs 云端安全审查对比（read_file=7ms vs edit_file 实测间隙 1240ms + run_command 1330ms）
  assert.equal(snap.safetyAudit.localAllowlistCount, 1);
  assert.equal(snap.safetyAudit.localAllowlistMs, 7);
  assert.equal(snap.safetyAudit.cloudReviewCount, 3); // edit_file + run_command + live running tool
  assert.ok(snap.safetyAudit.cloudReviewMs >= 3000);

  // L6 原子工具步骤含行号定位
  const readStep = snap.atomicSteps.find((s) => s.toolName === 'read_file');
  assert.ok(readStep);
  assert.equal(readStep.safetyGate, 'local_allowlist');
  assert.match(readStep.target, /execution-trace\.js:L1-L200/);

  // L7 子代理并发与回环
  assert.equal(snap.loopSummary.loopCount, 2);
  assert.equal(snap.loopSummary.subagentTotal, 2);
  assert.equal(snap.loopSummary.subagentRunning, 1);
  assert.ok(snap.loopSummary.toolReturnAddedTokens >= 4360);

  // 实时聊天微副标
  assert.match(snap.chatMicroBadgeText, /L5 安全审查 1\.2s/);
});

test('2. L3 限流退避 (429) 与 L2 压缩触发分支精确区分', () => {
  loadI18nRuntime(globalThis);
  const snap = kernelXray.buildKernelXraySnapshot({
    lang: 'zh-CN',
    contextUsed: 118000,
    contextBudget: 512000,
    contextChangeEvents: [
      { type: 'compact', stepIndex: 5, beforeTokens: 430000, afterTokens: 118000 }
    ],
    sessionCalls: [{
      stepIndex: 5,
      inputTokens: 96000,
      cacheReadTokens: 12000,
      cacheWriteTokens: 10000,
      httpStatus: 429,
      rateLimitBackoffMs: 3200,
      retryCount: 2,
      ttftMs: 450
    }]
  }, {
    isRunning: true,
    phase: 'rate_limit',
    rateLimitBackoffMs: 3200,
    rateLimitRetryCount: 2
  });

  assert.equal(snap.activeLayerCode, 'L3');
  assert.equal(snap.contextCache.compactionTriggered, true);
  assert.equal(snap.contextCache.compactionFreedTokens, 312000);
  assert.equal(snap.waitRateLimit.waitKind, 'rate_limit');
  assert.equal(snap.waitRateLimit.retryCount, 2);
  assert.equal(snap.layers[2].status, 'warn');
  assert.match(snap.chatMicroBadgeText, /L3 限流退避 3\.2s/);
});

test('3. 主聊天区原生「正在运行 / Running」微状态副标挂载器：幂等挂载、隔离插件 DOM、结束自动清除', () => {
  loadI18nRuntime(globalThis);
  const doc = createLightweightDom();
  const chatRow = doc.createElement('div');
  const spinner = doc.createElement('span');
  const nativeRunSpan = doc.createElement('span');
  nativeRunSpan.textContent = '正在运行';
  chatRow.appendChild(spinner);
  chatRow.appendChild(nativeRunSpan);
  // 模拟真实浏览器非 Array 的 NodeList 类数组对象，防止父容器被误当成叶节点双重挂载
  Object.defineProperty(chatRow, 'childNodes', {
    get() { return { length: this.children.length, [Symbol.iterator]: () => this.children[Symbol.iterator]() }; }
  });
  doc.body.appendChild(chatRow);

  // 插件自有节点内的「运行中」不得被误挂
  const pluginBox = doc.createElement('div');
  pluginBox.setAttribute('data-ag-plugin-owned', 'true');
  const pluginSpan = doc.createElement('span');
  pluginSpan.textContent = 'Running';
  pluginBox.appendChild(pluginSpan);
  doc.body.appendChild(pluginBox);

  const runningSnap = kernelXray.buildKernelXraySnapshot(buildRichTurnSessionData(), {
    isRunning: true,
    phase: 'context'
  });

  const res1 = kernelXray.syncChatRunningBadge(doc, runningSnap);
  assert.equal(res1.mounted, 1);
  const badges1 = doc.querySelectorAll(`[${kernelXray.CHAT_BADGE_ATTR}="true"]`);
  assert.equal(badges1.length, 1);
  assert.match(badges1[0].textContent, /L2 装填 249K \(缓存 92%\) · 等首字/);

  // 重复同步幂等更新，不会重复插入
  const runningSnap2 = kernelXray.buildKernelXraySnapshot(buildRichTurnSessionData(), {
    isRunning: true,
    phase: 'safety_review',
    safetyReviewMs: 1200
  });
  const res2 = kernelXray.syncChatRunningBadge(doc, runningSnap2);
  assert.equal(res2.mounted, 1);
  const badges2 = doc.querySelectorAll(`[${kernelXray.CHAT_BADGE_ATTR}="true"]`);
  assert.equal(badges2.length, 1);
  assert.match(badges2[0].textContent, /L5 安全审查 1\.2s/);

  // 运行结束后自动清除，零残留
  const idleSnap = kernelXray.buildKernelXraySnapshot(buildRichTurnSessionData(), { isRunning: false });
  const res3 = kernelXray.syncChatRunningBadge(doc, idleSnap);
  assert.equal(res3.mounted, 0);
  assert.equal(res3.cleared, 1);
  assert.equal(doc.querySelectorAll(`[${kernelXray.CHAT_BADGE_ATTR}="true"]`).length, 0);
});

test('4. 形态一 · 精简面板实时内核透视脉冲条：胶囊展示、点击原地展开 L1-L7 与微动作单、卸载归零', () => {
  loadI18nRuntime(globalThis);
  const doc = createLightweightDom();
  const overview = doc.createElement('div');
  overview.setAttribute('data-testid', 'overview-panel');
  const scroll = doc.createElement('div');
  overview.appendChild(scroll);
  doc.body.appendChild(overview);

  const ctrl = compactMod.createCompactRightPaneController({
    document: doc,
    kernelXrayTickIntervalMs: 60000
  });
  const richData = buildRichTurnSessionData();
  const ctxModel = compactMod.buildCompactContextModel({
    lang: 'zh-CN',
    theme: 'dark',
    sessionId: 'sess-xray-001',
    latest: { actual: 249000, budget: 512000, model: 'Gemini Neon (XHigh)' },
    calls: richData.sessionCalls,
    breakdown: richData.breakdown,
    isStreaming: true,
    liveSignal: { isRunning: true, phase: 'safety_review', activeToolName: 'run_command', safetyReviewMs: 1240, elapsedMs: 6420 }
  });
  const qModel = compactMod.buildCompactQuotaModel({ lang: 'zh-CN', theme: 'dark', quotaView: null });

  const renderRes = ctrl.render(ctxModel, qModel, { force: true });
  assert.equal(renderRes.mounted, true);

  const kxWrap = doc.querySelector('[data-testid="ag-compact-kernel-xray"]');
  assert.ok(kxWrap, '精简面板存在实时内核透视脉冲条');
  assert.equal(kxWrap.getAttribute('data-kx-running'), 'true');
  assert.equal(kxWrap.getAttribute('data-kx-expanded'), 'false');
  assert.ok(doc.querySelector('[data-testid="ag-compact-kernel-xray-timer"]'), '运行态显示读秒');
  assert.equal(doc.querySelector('[data-testid="ag-compact-kernel-xray-drawer"]'), null, '默认收起抽屉');

  // 点击展开抽屉
  const toggleBtn = doc.querySelector('[data-testid="ag-compact-kernel-xray-toggle"]');
  toggleBtn.click();
  assert.equal(kxWrap.getAttribute('data-kx-expanded'), 'true');
  assert.ok(doc.querySelector('[data-testid="ag-compact-kernel-xray-bars"]'), '展开后显示 7 层比例横条');
  const stepsBox = doc.querySelector('[data-testid="ag-compact-kernel-xray-steps"]');
  assert.ok(stepsBox, '展开后显示原子微动作流水单');
  assert.ok(stepsBox.children.length >= 2);

  // 再次点击原地收起
  toggleBtn.click();
  assert.equal(kxWrap.getAttribute('data-kx-expanded'), 'false');
  assert.equal(doc.querySelector('[data-testid="ag-compact-kernel-xray-drawer"]'), null);

  // 检查样式包含触觉缩放反馈
  const styleEl = doc.getElementById('ag-compact-right-pane-style');
  assert.ok(styleEl && styleEl.textContent.includes('scale(0.98)'));

  // 销毁后无残留定时器与监听器
  ctrl.dispose();
  const stAfter = ctrl.getState();
  assert.equal(stAfter.remountTimerActive, false);
  assert.equal(stAfter.trackedListenerCount, 0);
});

test('5. 形态二 · 完整面板「时间泳道 | 内核透视」双视图切换、Sliding Pill、禁用词红线与层级筛选', () => {
  const doc = createLightweightDom();
  const sandbox = { console, setTimeout, clearTimeout, document: doc, require, __dirname: path.join(ROOT, 'src/renderer') };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  loadI18nRuntime(sandbox);
  sandbox.__AGKernelXray = kernelXray;
  vm.createContext(sandbox);
  const traceSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/execution-trace.js'), 'utf8');
  vm.runInContext(traceSrc, sandbox);

  const container = doc.createElement('div');
  doc.body.appendChild(container);
  const richData = buildRichTurnSessionData();
  const handle = sandbox.renderExecutionTraceInto(container, richData, {
    lang: 'zh-CN',
    active: true,
    initialMode: 'duration'
  });

  // 默认时间泳道激活
  const switchEl = container.querySelector('[data-om-trace-view-switch="true"]');
  const sliderEl = container.querySelector('[data-om-trace-view-slider="true"]');
  const btnTimeline = container.querySelector('[data-om-trace-view="timeline"]');
  const btnXray = container.querySelector('[data-om-trace-view="xray"]');
  assert.ok(switchEl && sliderEl && btnTimeline && btnXray);
  assert.equal(btnTimeline.textContent, '时间泳道');
  assert.equal(btnXray.textContent, '内核透视');
  assert.equal(handle.getState().view, 'timeline');
  assert.equal(container.querySelector('[data-om-trace-xray-view="true"]').hidden, true);

  // 点击切换到内核透视
  btnXray.click();
  assert.equal(handle.getState().view, 'xray');
  assert.equal(sliderEl.style.transform, 'translate3d(100%, 0, 0)');
  const xrayStage = container.querySelector('[data-om-trace-xray-view="true"]');
  assert.equal(xrayStage.hidden, false);

  // 严禁出现「驾驶舱」禁用词
  assert.equal(xrayStage.textContent.includes('驾驶舱'), false, '界面严禁出现禁用词驾驶舱');
  assert.equal(switchEl.textContent.includes('驾驶舱'), false, '顶栏切换严禁出现禁用词驾驶舱');

  // 核验 L1 -> L7 七个流程节点全部渲染
  const nodes = container.querySelectorAll('[data-om-kx-node]');
  assert.equal(nodes.length, 7);
  assert.deepEqual(nodes.map((n) => n.getAttribute('data-om-kx-node')), ['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7']);

  // 核验 7 层比例横条、暗装清单、安全审查对比、原子流水表与回环条
  assert.ok(container.querySelector('[data-om-kx-ratio-bar="true"]'));
  assert.ok(container.querySelector('[data-om-kx-injections="true"]').textContent.includes('AGENTS.md'));
  assert.ok(container.querySelector('[data-om-kx-safety-local="true"]').textContent.includes('1 次'));
  assert.ok(container.querySelector('[data-om-kx-safety-cloud="true"]').textContent.includes('2 次'));
  const allStepRows = container.querySelectorAll('[data-om-kx-step-row]');
  assert.equal(allStepRows.length, 3);
  assert.ok(container.querySelector('[data-om-kx-loop="true"]').textContent.includes('i18n Verifier'));

  // 点击 L5 节点仅筛选云端审查步骤，点击重置恢复
  const l5Node = container.querySelector('[data-om-kx-node="L5"]');
  l5Node.click();
  assert.equal(container.querySelectorAll('[data-om-kx-step-row]').length, 2, '选中 L5 仅展示云端审查步骤');
  const resetBtn = container.querySelector('[data-om-kx-reset-filter="true"]');
  assert.ok(resetBtn);
  resetBtn.click();
  assert.equal(container.querySelectorAll('[data-om-kx-step-row]').length, 3, '点击全部层级恢复全部步骤');

  // 核验隐藏规则不会被 display: inline-flex 覆盖
  const traceStyleEl = doc.getElementById('ag-om-execution-trace-view-style');
  assert.ok(traceStyleEl && traceStyleEl.textContent.includes('.om-trace-modes[hidden]') && traceStyleEl.textContent.includes('display: none !important'));

  handle.cleanup();
});

test('6. 21 国语言词条完整性与打包产物 lib/meter-renderer.js 校验', () => {
  const { validateAllLocales } = require('../scripts/check-locales.js');
  const locReport = validateAllLocales();
  assert.equal(locReport.ok, true, '21 国语言包全量校验通过');

  const bundlePath = path.join(ROOT, 'lib/meter-renderer.js');
  assert.equal(fs.existsSync(bundlePath), true, 'lib/meter-renderer.js 已生成');
  const bundleCode = fs.readFileSync(bundlePath, 'utf8');
  assert.ok(bundleCode.includes('__AGKernelXray'), '构建产物已包含 __AGKernelXray');
  assert.ok(bundleCode.includes('ag-compact-kernel-xray'), '构建产物已包含精简面板脉冲条');
  assert.ok(bundleCode.includes('om-trace-view-slider'), '构建产物已包含完整面板滑动药丸切换器');
});
