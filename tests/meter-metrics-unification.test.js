'use strict';
/**
 * 全插件统一指标计算源与同屏口径对齐单元测试 (tests/meter-metrics-unification.test.js)
 *
 * 覆盖：
 * 1. UMD / globalThis.__AGMetricsSpec 与 module.exports 导出契约及 13 项口径目录完整性；
 * 2. 单轮缓存命中率 vs 会话累计加权缓存命中率（含「顶条本轮 0% vs 底栏累计 41%」实景防打架验证）；
 * 3. 上下文占用百分比精度统一（13.6% 绝不打架成 14%，整数去尾零，极小正值 <0.1%）；
 * 4. 全指标 0 除保护与非法入参免疫（0 / 负数 / null / '' / boolean / NaN / Infinity）；
 * 5. 5H / 7D 配额有效快照回退防假「待同步」（同账号保活 vs 切号/未登录/无权限严格隔离）；
 * 6. compact-right-pane.js 顶条脉冲摘要 DOM 渲染与增量签名触发验证；
 * 7. docs/METRICS_SPECIFICATION.md 13 项指标完整度与标点规范验证.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const metricsSpec = require('../lib/meter-metrics-spec.js');
const compactPane = require('../src/renderer/compact-right-pane.js');

function createLightweightDoc() {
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
      this._textContent = '';
      this.title = '';
      this._listeners = new Map();
      this.classList = {
        add: (...cls) => {
          const s = new Set(String(this._className || '').split(/\s+/).filter(Boolean));
          cls.forEach((c) => s.add(c));
          this._className = [...s].join(' ');
        },
        remove: (...cls) => {
          const s = new Set(String(this._className || '').split(/\s+/).filter(Boolean));
          cls.forEach((c) => s.delete(c));
          this._className = [...s].join(' ');
        },
        contains: (c) => String(this._className || '').split(/\s+/).includes(c)
      };
    }
    get id() { return this.attributes.get('id') || ''; }
    set id(v) { this.attributes.set('id', String(v || '')); }
    get className() { return this._className; }
    set className(v) { this._className = String(v || ''); }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.body || cur === this.ownerDocument.head) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    get childElementCount() { return this.children.filter((c) => c instanceof MockNode).length; }
    get lastElementChild() {
      const els = this.children.filter((c) => c instanceof MockNode);
      return els.length ? els[els.length - 1] : null;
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
    getBoundingClientRect() { return { left: 0, top: 0, width: 340, height: 600 }; }
    getClientRects() { return this.hidden ? [] : [{ width: 340, height: 600 }]; }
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
      return child;
    }
    insertBefore(child, ref) {
      if (!ref) return this.appendChild(child);
      const idx = this.children.indexOf(ref);
      child.parentElement = this;
      if (idx >= 0) this.children.splice(idx, 0, child);
      else this.children.push(child);
      return child;
    }
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentElement = null;
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    remove() {
      if (!this.parentElement) return;
      const idx = this.parentElement.children.indexOf(this);
      if (idx >= 0) this.parentElement.children.splice(idx, 1);
      this.parentElement = null;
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
      return String(sel || '').split(',').map((s) => s.trim()).filter(Boolean).some((p) => {
        if (p.startsWith('#')) return this.id === p.slice(1);
        if (p.startsWith('.')) return this.classList.contains(p.slice(1));
        const m = p.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
        if (m) {
          const val = this.getAttribute(m[1]);
          return m[2] !== undefined ? val === m[2] : val !== null;
        }
        return this.tagName === p.toUpperCase();
      });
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
  }

  const doc = {
    head: null,
    body: null,
    createElement(tag) { return new MockNode(tag, doc); },
    createTextNode(txt) { return { nodeValue: String(txt ?? ''), textContent: String(txt ?? ''), parentElement: null }; },
    createDocumentFragment() {
      return { _isFrag: true, children: [], appendChild(c) { this.children.push(c); return c; } };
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

test('1. UMD 导出契约：globalThis.__AGMetricsSpec 与 module.exports 一致且 13 项指标目录完整', () => {
  assert.strictEqual(globalThis.__AGMetricsSpec, metricsSpec, '必须挂载 globalThis.__AGMetricsSpec');
  assert.equal(typeof metricsSpec.SPEC_VERSION, 'string');
  assert.equal(typeof metricsSpec.formatContextUsedPercent, 'function');
  assert.equal(typeof metricsSpec.computeContextUsedPercent, 'function');
  assert.equal(typeof metricsSpec.computeTurnCacheHitRate, 'function');
  assert.equal(typeof metricsSpec.computeSessionCacheHitRate, 'function');
  assert.equal(typeof metricsSpec.computeDualCacheMetrics, 'function');
  assert.equal(typeof metricsSpec.resolveQuotaSnapshotWithFallback, 'function');
  assert.equal(typeof metricsSpec.computeDistanceToCompaction, 'function');
  assert.equal(typeof metricsSpec.computeDailyDeltaPercent, 'function');
  assert.equal(typeof metricsSpec.computeGenerationSpeed, 'function');
  assert.equal(typeof metricsSpec.computeEstimatedCostUsd, 'function');
  assert.equal(metricsSpec.METRICS_SPEC_CATALOG.length, 13, '口径目录必须覆盖 13 项核心指标');
  assert.strictEqual(compactPane.resolveMetricsSpecApi(), metricsSpec, 'compact-right-pane 必须成功解析统一指标模块');
});

test('2. 上下文占用百分比精度统一：13.6% 全视图一致，不四舍五入成 14%，且保护 0 除与边界', () => {
  // 典型实拍场景：13.6% 不允许被 Math.round 成 14%
  assert.equal(metricsSpec.computeContextUsedPercent(13600, 100000), 13.6);
  assert.equal(metricsSpec.formatContextUsedPercent(13600, 100000), '13.6%');
  assert.equal(metricsSpec.formatContextUsedPercent(69632, 512000), '13.6%');
  assert.equal(compactPane.formatPctDisplay(13.6, { lang: 'zh-CN' }), '13.6%');
  assert.equal(compactPane.formatPctDisplay(null, { lang: 'zh-CN', usedTokens: 69632, limitTokens: 512000 }), '13.6%');

  // 整数百分比不带冗余 .0，0 与 100 精确输出
  assert.equal(metricsSpec.formatContextUsedPercent(0, 100000), '0%');
  assert.equal(metricsSpec.formatContextUsedPercent(14000, 100000), '14%');
  assert.equal(metricsSpec.formatContextUsedPercent(100000, 100000), '100%');
  assert.equal(metricsSpec.formatContextUsedPercent(120000, 100000), '100%');
  assert.equal(metricsSpec.formatContextUsedPercent(120000, 100000, { allowOverflow: true }), '120%');
  assert.equal(metricsSpec.formatContextUsedPercent(20, 100000), '<0.1%');

  // 0 除与非法输入保护
  for (const badLimit of [0, -1, null, undefined, '', false, true, NaN, Infinity]) {
    assert.equal(metricsSpec.computeContextUsedPercent(13600, badLimit), null);
    assert.equal(metricsSpec.formatContextUsedPercent(13600, badLimit, { dashWhenMissing: true }), '—');
    assert.equal(metricsSpec.formatContextUsedPercent(13600, badLimit, { lang: 'zh-CN' }), '未知');
    assert.equal(metricsSpec.formatContextUsedPercent(13600, badLimit, { lang: 'en' }), 'Unknown');
  }
  for (const badUsed of [-5, null, undefined, '', false, true, NaN, Infinity]) {
    assert.equal(metricsSpec.computeContextUsedPercent(badUsed, 100000), null);
  }
});

test('3. 缓存命中率双口径统一：单轮 0% vs 会话累计 41% 严格区分、加权计算不求均值、0 除与缺字段保护', () => {
  // 构造会话 2 次调用：
  // 调用 1: input=18000, cacheRead=41000 (单轮 69.5%)
  // 调用 2 (最近单轮): input=41000, cacheRead=0 (单轮 0%)
  // 会话累计加权: sum(cacheRead)=41000 / sum(input+cacheRead)=100000 => 41%（绝非简单平均 (69.5+0)/2 = 34.8%）
  const calls = [
    { callId: 'c1', inputTokens: 18000, cacheReadTokens: 41000, outputTokens: 800 },
    { callId: 'c2', inputTokens: 41000, cacheReadTokens: 0, outputTokens: 500 }
  ];

  const turnStat = metricsSpec.computeTurnCacheHitRate(calls[1]);
  assert.equal(turnStat.hasData, true);
  assert.equal(turnStat.hitPct, 0);
  assert.equal(turnStat.formattedPct, '0%');
  assert.equal(turnStat.status, 'zero_cache');

  const sessStat = metricsSpec.computeSessionCacheHitRate(calls);
  assert.equal(sessStat.hasData, true);
  assert.equal(sessStat.hitPct, 41);
  assert.equal(sessStat.formattedPct, '41%');
  assert.equal(sessStat.cacheReadTokens, 41000);
  assert.equal(sessStat.totalInputTokens, 100000);

  const dualZh = metricsSpec.computeDualCacheMetrics({ lang: 'zh-CN', calls });
  assert.equal(dualZh.diverged, true);
  assert.equal(dualZh.displayScope, 'both');
  assert.equal(dualZh.shortText, '本轮缓存 0% · 累计缓存 41%');
  assert.match(dualZh.tooltip, /最近单轮请求缓存命中率: 0%/);
  assert.match(dualZh.tooltip, /当前会话累计缓存命中率: 41%/);

  const dualEn = metricsSpec.computeDualCacheMetrics({ lang: 'en', calls });
  assert.equal(dualEn.shortText, 'Turn cache 0% · Session cache 41%');

  // 单轮与累计一致时不冗余重复
  const singleCall = [{ callId: 'c-only', inputTokens: 20000, cacheReadTokens: 80000 }];
  const dualSame = metricsSpec.computeDualCacheMetrics({ lang: 'zh-CN', calls: singleCall });
  assert.equal(dualSame.diverged, false);
  assert.equal(dualSame.displayScope, 'turn');
  assert.equal(dualSame.shortText, '本轮缓存 80%');

  // 含 cacheWriteTokens 时纳入未命中输入分母：40000 / (10000 + 10000 + 40000) = 66.7%
  const withWrite = metricsSpec.computeTurnCacheHitRate({
    inputTokens: 10000,
    cacheWriteTokens: 10000,
    cacheReadTokens: 40000
  });
  assert.equal(withWrite.hitPct, 66.7);
  assert.equal(withWrite.formattedPct, '66.7%');

  // 0 除与缺字段保护（绝不伪造 0%）
  const missingTurn = metricsSpec.computeTurnCacheHitRate({ outputTokens: 1200 });
  assert.equal(missingTurn.hasData, false);
  assert.equal(missingTurn.hitPct, null);
  assert.equal(missingTurn.status, 'missing');
  assert.equal(missingTurn.formattedPct, '—');

  const zeroInTurn = metricsSpec.computeTurnCacheHitRate({ inputTokens: 0, cacheReadTokens: 0 });
  assert.equal(zeroInTurn.hasData, false);
  assert.equal(zeroInTurn.hitPct, null);
  assert.equal(zeroInTurn.status, 'zero_input');
  assert.equal(zeroInTurn.formattedPct, '—');

  const emptySess = metricsSpec.computeSessionCacheHitRate([]);
  assert.equal(emptySess.hasData, false);
  assert.equal(emptySess.hitPct, null);
});

test('4. compact-right-pane 顶条脉冲、上下文区与顶栏：同屏 13.6% 与本轮/累计双口径严格对齐', () => {
  const doc = createLightweightDoc();
  const overview = doc.createElement('div');
  overview.setAttribute('data-testid', 'overview-panel');
  const scrollBox = doc.createElement('div');
  scrollBox.className = 'flex flex-col overflow-y-auto';
  overview.appendChild(scrollBox);
  doc.body.appendChild(overview);

  const calls = [
    { callId: 'c1', turnIndex: 1, inputTokens: 18000, cacheReadTokens: 41000, outputTokens: 800, durationMs: 1200 },
    { callId: 'c2', turnIndex: 2, inputTokens: 41000, cacheReadTokens: 0, outputTokens: 500, durationMs: 900 }
  ];

  const ctxModel = compactPane.buildCompactContextModel({
    lang: 'zh-CN',
    theme: 'dark',
    sessionId: 'sess-unify-1',
    latest: { actual: 69632, budget: 512000, model: 'Gemini 4 Neon' },
    calls,
    kernelXray: {
      hasAnyData: true,
      isRunning: false,
      elapsedMs: 900,
      totalLayerMs: 900,
      readySummaryText: '900ms · 缓存 0% · 安全 0ms · 0 工具',
      activeActionText: '900ms · 缓存 0% · 安全 0ms · 0 工具',
      layers: [],
      atomicSteps: [],
      contextCache: { cacheHitPct: 0 },
      safetyAudit: { localAllowlistCount: 0, cloudReviewCount: 0, totalSafetyMs: 0 }
    }
  });

  // 模型层：精确 13.6% 与双口径缓存
  assert.equal(ctxModel.usedPctText, '13.6%');
  assert.equal(ctxModel.cacheMetrics.turn.hitPct, 0);
  assert.equal(ctxModel.cacheMetrics.session.hitPct, 41);
  assert.equal(ctxModel.cacheMetrics.shortText, '本轮缓存 0% · 累计缓存 41%');

  const ctrl = compactPane.createCompactRightPaneController({ document: doc });
  const qModel = compactPane.buildCompactQuotaModel({ lang: 'zh-CN', quotaView: null });
  const res = ctrl.render(ctxModel, qModel);
  assert.equal(res.mounted, true);

  // 顶条脉冲条必须消除裸「缓存 0%」，明确标出本轮缓存 vs 累计缓存
  const kxWrap = doc.querySelector('[data-testid="ag-compact-kernel-xray"]');
  assert.ok(kxWrap, '应渲染顶部内核脉冲条');
  assert.equal(kxWrap.getAttribute('data-cache-scope'), 'both');
  assert.equal(kxWrap.getAttribute('data-cache-turn-pct'), '0');
  assert.equal(kxWrap.getAttribute('data-cache-session-pct'), '41');
  const summaryEl = kxWrap.querySelector('.ag-cp-kx-summary');
  assert.ok(summaryEl, '应渲染脉冲条摘要文本');
  assert.ok(summaryEl.textContent.includes('本轮缓存 0% · 累计缓存 41%'), `顶条文案应明确双口径，实测=${summaryEl.textContent}`);
  assert.ok(!/(?<!本轮|累计)缓存 0%/.test(summaryEl.textContent), '严禁裸写无定语的“缓存 0%”');
  assert.match(summaryEl.title, /最近单轮请求缓存命中率: 0%/);
  assert.match(summaryEl.title, /当前会话累计缓存命中率: 41%/);

  // 上下文区主百分比精确展示 13.6%
  const usedPctEl = doc.querySelector('[data-testid="ag-compact-used-pct"]');
  assert.equal(usedPctEl.textContent, '已使用 13.6%');

  // 精简顶栏直达按钮同样精确展示 13.6%（而非 Math.round 成 14%）
  const topbarParent = doc.createElement('div');
  doc.body.appendChild(topbarParent);
  const tbCtrl = compactPane.createCompactTopbarController({ document: doc });
  tbCtrl.render({ parent: topbarParent }, ctxModel, qModel);
  const tbCtx = topbarParent.querySelector('[data-testid="ag-compact-topbar-context"]');
  assert.ok(tbCtx.textContent.includes('13.6%'), `精简顶栏必须保留 13.6% 精度，实测=${tbCtx.textContent}`);
  assert.ok(!tbCtx.textContent.includes('14%'), '精简顶栏不得将 13.6% 粗暴舍入成 14%');

  tbCtrl.dispose();
  ctrl.dispose();
});

test('5. 5H / 7D 配额防假「待同步」：同账号暂态同步优先沿用有效快照，切号与未登录严格阻断', () => {
  const nowMs = Date.parse('2026-12-24T08:00:00Z');
  const validSnapshot = {
    accountScopeKey: 'ACCT_ELVIS_01',
    accountEmail: 'elvis@example.com',
    syncState: 'ok',
    fetchedAtMs: nowMs - 25_000,
    planTierName: 'PRO',
    pools: [{
      poolKey: 'shared_gemini_main',
      title: 'Gemini',
      buckets: [
        { windowKey: '5h', remainingFraction: 0.88, resetAtMs: nowMs + 3 * 3600_000 },
        { windowKey: 'weekly', remainingFraction: 0.94, resetAtMs: nowMs + 5 * 86400_000 }
      ]
    }]
  };

  // 5.1 纯函数层：当前视图处于 pending_sync 空池，传入同账号 lastValidQuotaView -> 自动保留 88% / 94%
  const qPendingWithFallback = compactPane.buildCompactQuotaModel({
    lang: 'zh-CN',
    nowMs,
    accountScopeKey: 'acct_elvis_01',
    accountEmail: 'elvis@example.com',
    quotaView: {
      accountScopeKey: 'ACCT_ELVIS_01',
      accountEmail: 'elvis@example.com',
      syncState: 'pending_sync',
      pools: []
    },
    lastValidQuotaView: validSnapshot
  });
  assert.equal(qPendingWithFallback.usedFallbackSnapshot, true);
  assert.equal(qPendingWithFallback.windows.length, 2);
  assert.equal(qPendingWithFallback.windows[0].hasData, true);
  assert.equal(qPendingWithFallback.windows[0].pctText, '88%');
  assert.equal(qPendingWithFallback.windows[1].pctText, '94%');

  // 5.2 bucket 单字段暂态缺失但带有 lastValidRemainingFraction -> 同样保留有效百分比
  const qBucketFallback = compactPane.buildCompactQuotaModel({
    lang: 'zh-CN',
    nowMs,
    accountScopeKey: 'acct_elvis_01',
    quotaView: {
      accountScopeKey: 'acct_elvis_01',
      syncState: 'ok',
      fetchedAtMs: nowMs - 5_000,
      pools: [{
        poolKey: 'shared_gemini_main',
        title: 'Gemini',
        buckets: [
          { windowKey: '5h', status: 'pending_sync', remainingFraction: null, lastValidRemainingFraction: 0.73, resetAtMs: nowMs + 2 * 3600_000 },
          { windowKey: 'weekly', remainingFraction: 0.91, resetAtMs: nowMs + 4 * 86400_000 }
        ]
      }]
    }
  });
  assert.equal(qBucketFallback.windows[0].hasData, true);
  assert.equal(qBucketFallback.windows[0].pctText, '73%');

  // 5.3 控制器层：连续渲染遇到同账号 pending_sync/refreshing 空态时，界面不闪回空态/未知
  const doc = createLightweightDoc();
  const overview = doc.createElement('div');
  overview.setAttribute('data-testid', 'overview-panel');
  const scrollBox = doc.createElement('div');
  scrollBox.className = 'flex flex-col overflow-y-auto';
  overview.appendChild(scrollBox);
  doc.body.appendChild(overview);

  const ctrl = compactPane.createCompactRightPaneController({ document: doc });
  const ctxModel = compactPane.buildCompactContextModel({
    lang: 'zh-CN',
    latest: { actual: 69632, budget: 512000, model: 'Gemini 4 Neon' }
  });
  const qGood = compactPane.buildCompactQuotaModel({
    lang: 'zh-CN',
    nowMs,
    accountScopeKey: 'acct_elvis_01',
    accountEmail: 'elvis@example.com',
    quotaView: validSnapshot
  });
  ctrl.render(ctxModel, qGood);
  assert.ok(doc.querySelector('[data-testid="ag-compact-quota-5h"]').textContent.includes('88%'));

  // 下一帧收到同账号 syncing 空快照 -> 应保留 88% / 94% 而非刷成暂无可用额度池
  const qSyncingEmpty = compactPane.buildCompactQuotaModel({
    lang: 'zh-CN',
    nowMs: nowMs + 5000,
    accountScopeKey: 'acct_elvis_01',
    accountEmail: 'elvis@example.com',
    refreshing: true,
    quotaView: { accountScopeKey: 'acct_elvis_01', syncState: 'pending_sync', pools: [] }
  });
  ctrl.render(ctxModel, qSyncingEmpty);
  const q5NodeAfterSync = doc.querySelector('[data-testid="ag-compact-quota-5h"]');
  assert.ok(q5NodeAfterSync && q5NodeAfterSync.textContent.includes('88%'), '同账号暂态同步时必须保活展示 88% 而非空白/待同步');

  // 5.4 安全边界：切换不同账号或未登录时严禁复用旧账号有效快照
  const qOtherAcct = compactPane.buildCompactQuotaModel({
    lang: 'zh-CN',
    nowMs,
    accountScopeKey: 'acct_other_02',
    accountEmail: 'other@example.com',
    quotaView: { accountScopeKey: 'acct_other_02', syncState: 'pending_sync', pools: [] },
    lastValidQuotaView: validSnapshot
  });
  assert.equal(qOtherAcct.usedFallbackSnapshot, false);
  assert.equal(qOtherAcct.windows.length, 0);

  const qUnauth = compactPane.buildCompactQuotaModel({
    lang: 'zh-CN',
    nowMs,
    accountScopeKey: 'acct_elvis_01',
    quotaView: { syncState: 'unauthenticated' },
    lastValidQuotaView: validSnapshot
  });
  assert.equal(qUnauth.isUnauth, true);
  assert.equal(qUnauth.usedFallbackSnapshot, false);

  ctrl.dispose();
});

test('6. 其余统一指标公式边界测试：压缩距离、今日涨跌比、生成速度、估算费用（全 0 除保护）', () => {
  // 压缩距离 vs 可用空间
  const dist = metricsSpec.computeDistanceToCompaction(69632, 512000, 420000);
  assert.equal(dist.windowRemainingTokens, 442368);
  assert.equal(dist.windowRemainingPct, 86.4);
  assert.equal(dist.distanceTokens, 350368);
  assert.equal(dist.distancePctOfWindow, 68.4);
  assert.equal(metricsSpec.computeDistanceToCompaction(100, 0, 0).distanceTokens, null);

  // 今日涨跌比
  assert.equal(metricsSpec.computeDailyDeltaPercent(125000, 100000), 25);
  assert.equal(metricsSpec.computeDailyDeltaPercent(85400, 100000), -14.6);
  assert.equal(metricsSpec.computeDailyDeltaPercent(100000, 0), null);
  assert.equal(metricsSpec.computeDailyDeltaPercent(100000, null), null);

  // 生成速度
  const spd = metricsSpec.computeGenerationSpeed({ outputTokens: 240, streamingSec: 3.2, totalDurationSec: 4.0 });
  assert.equal(spd.streamingTps, 75);
  assert.equal(spd.e2eTps, 60);
  assert.equal(spd.displayTps, 75);
  assert.equal(spd.isSettled, true);
  const spdZero = metricsSpec.computeGenerationSpeed({ outputTokens: 240, streamingSec: 0, totalDurationSec: 0 });
  assert.equal(spdZero.streamingTps, null);
  assert.equal(spdZero.e2eTps, null);

  // 估算费用
  const cost = metricsSpec.computeEstimatedCostUsd(
    { inputTokens: 100000, cacheReadTokens: 200000, cacheWriteTokens: 50000, outputTokens: 10000 },
    { input: 2, cache: 0.2, write: 2.5, output: 10 }
  );
  // (100k*2 + 200k*0.2 + 50k*2.5 + 10k*10) / 1e6 = (200000 + 40000 + 125000 + 100000)/1e6 = 0.465
  assert.equal(cost, 0.465);
  assert.equal(metricsSpec.computeEstimatedCostUsd({ inputTokens: 100 }, null), null);
});

test('7. 《全插件指标口径表》文档完整度与红线核验', () => {
  const docPath = path.join(ROOT, 'docs', 'METRICS_SPECIFICATION.md');
  assert.ok(fs.existsSync(docPath), 'docs/METRICS_SPECIFICATION.md 必须存在');
  const md = fs.readFileSync(docPath, 'utf8');
  assert.ok(!md.includes('。'), '文档中文说明必须使用英文实心句点 `.`，严禁包含中文空心句号 `。`');
  const requiredMetrics = [
    '上下文已用 Token',
    '窗口上限 Token',
    '上下文占用百分比',
    '距自动压缩距离',
    '本轮缓存命中率',
    '会话累计缓存命中率',
    '今日总 Token 与涨跌比',
    '5H 剩余额度与消耗速率',
    '7D 周剩余额度',
    '生成速度 (tok/s)',
    '估算费用 ($)',
    '工具调用数',
    '轮次与步骤数'
  ];
  for (const name of requiredMetrics) {
    assert.ok(md.includes(name), `口径表必须完整覆盖指标：${name}`);
  }
});
