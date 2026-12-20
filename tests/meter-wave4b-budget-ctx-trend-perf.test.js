'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const core = require(path.join(ROOT, 'lib', 'meter-core.js'));
const budgetEngine = require(path.join(ROOT, 'src', 'renderer', 'context-budget-engine.js'));
const ctxBreakdown = require(path.join(ROOT, 'src', 'renderer', 'ctx-breakdown.js'));

function createMiniDom() {
  function makeEl(tag, doc) {
    const attrs = new Map();
    const listeners = new Map();
    const classSet = new Set();
    const styleWrites = [];
    const styleTarget = {
      setProperty(k, v) {
        this[k] = String(v);
        styleWrites.push([k, String(v)]);
      },
      getPropertyValue(k) {
        return this[k] || '';
      }
    };
    const style = new Proxy(styleTarget, {
      set(target, prop, value) {
        target[prop] = value;
        styleWrites.push([String(prop), String(value)]);
        return true;
      }
    });

    const el = {
      tagName: String(tag || 'div').toUpperCase(),
      ownerDocument: doc,
      parentNode: null,
      get parentElement() { return this.parentNode; },
      children: [],
      style,
      _styleWrites: styleWrites,
      _attrs: attrs,
      _listeners: listeners,
      hidden: false,
      title: '',
      type: '',
      id: '',
      _text: '',
      get textContent() { return this._text; },
      set textContent(v) { this._text = String(v ?? ''); },
      get className() { return Array.from(classSet).join(' '); },
      set className(v) {
        classSet.clear();
        for (const tok of String(v || '').split(/\s+/).filter(Boolean)) classSet.add(tok);
      },
      classList: {
        add(...toks) { for (const t of toks) if (t) classSet.add(t); },
        remove(...toks) { for (const t of toks) classSet.delete(t); },
        toggle(tok, force) {
          if (force === undefined) return classSet.has(tok) ? (classSet.delete(tok), false) : (classSet.add(tok), true);
          if (force) classSet.add(tok);
          else classSet.delete(tok);
          return Boolean(force);
        },
        contains(tok) { return classSet.has(tok); }
      },
      setAttribute(k, v) {
        attrs.set(String(k), String(v));
        if (k === 'id') this.id = String(v);
      },
      getAttribute(k) { return attrs.has(String(k)) ? attrs.get(String(k)) : null; },
      removeAttribute(k) { attrs.delete(String(k)); },
      appendChild(child) {
        if (!child) return child;
        if (child.parentNode && child.parentNode !== this) child.parentNode.removeChild(child);
        child.parentNode = this;
        this.children.push(child);
        return child;
      },
      insertBefore(newNode, refNode) {
        if (!newNode) return newNode;
        if (newNode.parentNode) newNode.parentNode.removeChild(newNode);
        const idx = this.children.indexOf(refNode);
        newNode.parentNode = this;
        if (idx >= 0) this.children.splice(idx, 0, newNode);
        else this.children.push(newNode);
        return newNode;
      },
      removeChild(child) {
        const idx = this.children.indexOf(child);
        if (idx >= 0) {
          this.children.splice(idx, 1);
          child.parentNode = null;
        }
        return child;
      },
      remove() {
        if (this.parentNode) this.parentNode.removeChild(this);
      },
      replaceChildren(...nodes) {
        for (const c of this.children) c.parentNode = null;
        this.children = [];
        for (const n of nodes) this.appendChild(n);
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      dispatchEvent(ev) {
        const e = { type: ev.type, preventDefault() {}, stopPropagation() {}, ...ev };
        for (const fn of (listeners.get(e.type) || [])) fn(e);
        return e;
      },
      click() { return this.dispatchEvent({ type: 'click' }); },
      querySelectorAll(sel) {
        const out = [];
        const walk = (node) => {
          for (const ch of node.children || []) {
            const matched = (sel.startsWith('#') && ch.id === sel.slice(1))
              || (sel.startsWith('.') && ch.classList?.contains?.(sel.slice(1)))
              || (sel.startsWith('[') && sel.endsWith(']') && ch.getAttribute(sel.slice(1, -1)) !== null);
            if (matched) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      getRootNode() { return doc; }
    };
    return el;
  }

  const doc = {
    createElement(tag) { return makeEl(tag, doc); },
    createElementNS(_ns, tag) { return makeEl(tag, doc); }
  };
  doc.head = makeEl('head', doc);
  doc.body = makeEl('body', doc);
  doc.documentElement = makeEl('html', doc);
  return doc;
}

// =========================================================================
// 1. 预算引擎相同签名缓存命中与边界安全
// =========================================================================
test('context-budget-engine: 预算分桶相同签名 O(1) 缓存命中，输入变化立即失效重算', () => {
  budgetEngine.clearBudgetBucketCache();

  const inputA = {
    used: 180000,
    budget: 256000,
    categories: [
      { key: 'messages', tokens: 120000, color: 'var(--ag-viz-user-mid, #59A167)' },
      { key: 'tools', tokens: 40000, color: 'var(--ag-viz-tool-defs-mid, #BA8A28)' },
      { key: 'system', tokens: 20000, color: 'var(--ag-viz-system-mid, #8693A8)' }
    ]
  };
  const inputASameValues = {
    usedTokens: 180000,
    maxTokens: 256000,
    categories: [
      { key: 'messages', tokens: 120000, color: 'var(--ag-viz-user-mid, #59A167)' },
      { key: 'tools', tokens: 40000, color: 'var(--ag-viz-tool-defs-mid, #BA8A28)' },
      { key: 'system', tokens: 20000, color: 'var(--ag-viz-system-mid, #8693A8)' }
    ]
  };

  assert.equal(
    budgetEngine.buildBudgetBucketSignature(inputA),
    budgetEngine.buildBudgetBucketSignature(inputASameValues),
    '等价字段别名应产出一致签名'
  );

  const first = budgetEngine.computeBudgetBuckets(inputA);
  const second = budgetEngine.computeBudgetBuckets(inputASameValues);
  assert.strictEqual(first, second, '相同签名轮询必须 O(1) 返回同一缓存引用');

  const statsAfterHit = budgetEngine.getBudgetBucketCacheStats();
  assert.equal(statsAfterHit.hits, 1);
  assert.equal(statsAfterHit.misses, 1);
  assert.equal(first.used, 180000);
  assert.equal(first.budget, 256000);
  assert.equal(first.remaining, 76000);
  assert.equal(first.level, 'normal');
  assert.equal(first.buckets.length, 3);
  assert.equal(first.buckets[0].key, 'messages');

  // 输入任意数值变化即触发新签名重算
  const changed = budgetEngine.computeBudgetBuckets({
    used: 240000,
    budget: 256000,
    categories: inputA.categories
  });
  assert.notStrictEqual(changed, first);
  assert.equal(changed.level, 'critical');
  assert.equal(budgetEngine.getBudgetBucketCacheStats().misses, 2);

  // 异常极值清洗：NaN / Infinity / 负值不产生 NaN
  const extreme = budgetEngine.computeBudgetBuckets({
    used: NaN,
    budget: Infinity,
    categories: [{ key: 'a', tokens: -50 }, { key: 'b', tokens: Infinity }]
  });
  assert.equal(Number.isFinite(extreme.usedPct), true);
  assert.equal(Number.isFinite(extreme.remainingPct), true);

  // 高频能力汇总与统一预测同样支持签名缓存命中
  const prod = {
    productKey: 'product:google:gemini-4-neon',
    productLabel: 'Gemini 4 Neon',
    members: [{ modelId: 'gemini-4-neon', maxTokens: 1048576, maxOutputTokens: 65536 }]
  };
  const unlock = { status: 'patched_loaded', configuredMode: 'dynamic' };
  const cap1 = budgetEngine.deriveModelCapabilitySummary(prod, unlock);
  const cap2 = budgetEngine.deriveModelCapabilitySummary(
    { ...prod, members: [{ ...prod.members[0] }] },
    { ...unlock }
  );
  assert.strictEqual(cap1, cap2, '相同模型与解锁状态应命中能力汇总缓存');

  const proj1 = budgetEngine.projectUnifiedBudgetForProducts({ mode: 'fixed', limitTokens: 512000 }, [prod], unlock);
  const proj2 = budgetEngine.projectUnifiedBudgetForProducts({ mode: 'fixed', limitTokens: 512000 }, [prod], unlock);
  assert.strictEqual(proj1, proj2, '相同统一预算预测参数应命中缓存');
});

// =========================================================================
// 2. 上下文拆解条重复渲染零节点重建（保留悬停元素引用）与细粒度脏检查
// =========================================================================
test('ctx-breakdown: 重复渲染零节点重建、保留悬停元素引用，且细粒度跳过未变宽度与图例百分比写入', () => {
  ctxBreakdown.clearBreakdownCache();

  const dbCtx = {
    usedTokens: 200000,
    maxTokens: 512000,
    groups: [
      { label: 'Chat Messages', tokens: 150000, children: [{ label: '1: USER_INPUT', tokens: 20000 }] },
      { label: 'Tools', tokens: 30000, children: [{ label: 'read_file', tokens: 30000 }] },
      { label: 'System Prompt', tokens: 20000, children: [{ label: 'identity', tokens: 20000 }] }
    ]
  };
  const view1 = ctxBreakdown.normalizeDbContext(dbCtx, 'zh-CN');
  const view2 = ctxBreakdown.normalizeDbContext(dbCtx, 'zh-CN');
  assert.strictEqual(view1, view2, '相同 dbContext 归一化应命中缓存');
  assert.ok(ctxBreakdown.getBreakdownCacheStats().hits >= 1);

  const doc = createMiniDom();
  const barEl = doc.createElement('div');
  const legendEl = doc.createElement('div');
  doc.body.appendChild(barEl);
  doc.body.appendChild(legendEl);

  const initialSegs = [
    { key: 'messages', label: 'Messages', tokens: 150000, widthPct: 50, pct: 75, color: 'var(--ag-viz-user-mid, #59A167)' },
    { key: 'tools', label: 'Tools', tokens: 30000, widthPct: 10, pct: 15, color: 'var(--ag-viz-tool-defs-mid, #BA8A28)' },
    { key: 'system', label: 'System', tokens: 20000, widthPct: 6.67, pct: 10, color: 'var(--ag-viz-system-mid, #8693A8)' }
  ];

  const firstRun = ctxBreakdown.patchBreakdownBarAndLegend(barEl, legendEl, initialSegs, { budget: 300000 });
  assert.equal(firstRun.createdSegments, 3);
  assert.equal(firstRun.createdLegend, 3);
  assert.equal(barEl.children.length, 3);
  assert.equal(legendEl.children.length, 3);

  // 记录用户当前悬停的分段节点引用与图例节点引用
  const hoveredSegRef = barEl.children[0];
  const hoveredToolRef = barEl.children[1];
  const legendRef0 = legendEl.children[0];
  hoveredSegRef._styleWrites.length = 0;

  // 相同数据二次渲染：必须零重建、零宽度样式写入、零图例百分比写入，悬停引用不变
  const secondRun = ctxBreakdown.patchBreakdownBarAndLegend(barEl, legendEl, initialSegs, { budget: 300000 });
  assert.equal(secondRun.createdSegments, 0, '相同数据不应创建任何新分段节点');
  assert.equal(secondRun.reusedSegments, 3, '应 100% 复用既有分段节点');
  assert.equal(secondRun.updatedWidths, 0, '宽度未变时应跳过 style.width 写入');
  assert.equal(secondRun.skippedWidths, 3);
  assert.equal(secondRun.updatedLegendPct, 0, '图例百分比未变时应跳过 textContent 写入');
  assert.equal(secondRun.skippedLegendPct, 3);
  assert.strictEqual(barEl.children[0], hoveredSegRef, '悬停中的分段 DOM 引用必须完整保留');
  assert.strictEqual(legendEl.children[0], legendRef0, '图例 DOM 引用必须完整保留');
  assert.equal(hoveredSegRef._styleWrites.length, 0, '未变化的悬停分段不应产生任何 style 写操作');

  // 仅更新 messages 宽度与占比，tools / system 保持不变：零重建且仅脏项更新
  const partialSegs = [
    { key: 'messages', label: 'Messages', tokens: 180000, widthPct: 60, pct: 78.3, color: 'var(--ag-viz-user-mid, #59A167)' },
    { key: 'tools', label: 'Tools', tokens: 30000, widthPct: 10, pct: 15, color: 'var(--ag-viz-tool-defs-mid, #BA8A28)' },
    { key: 'system', label: 'System', tokens: 20000, widthPct: 6.67, pct: 10, color: 'var(--ag-viz-system-mid, #8693A8)' }
  ];
  hoveredToolRef._styleWrites.length = 0;
  const thirdRun = ctxBreakdown.patchBreakdownBarAndLegend(barEl, legendEl, partialSegs, { budget: 300000 });
  assert.equal(thirdRun.createdSegments, 0);
  assert.equal(thirdRun.reusedSegments, 3);
  assert.equal(thirdRun.updatedWidths, 1, '仅 messages 宽度变化，其余 2 项应跳过');
  assert.equal(thirdRun.skippedWidths, 2);
  assert.equal(thirdRun.updatedLegendPct, 1);
  assert.equal(thirdRun.skippedLegendPct, 2);
  assert.strictEqual(barEl.children[0], hoveredSegRef, '局部宽度变化后仍不得销毁重建悬停节点');
  assert.equal(barEl.children[0].style.width, '60%');
  assert.equal(hoveredToolRef._styleWrites.length, 0, '未变分段零样式写入');
});

// =========================================================================
// 3. 趋势折线：全 0 / 单点 / 10M 超大值零 NaN/Infinity 与点集签名跳过
// =========================================================================
test('trend-pulse: 全 0 点集、单点会话与 10M 超大上下文零 NaN/Infinity，点集签名比对避免重复重绘', () => {
  const doc = createMiniDom();
  const trendSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'trend-pulse.js'), 'utf8');
  const quickbarEl = doc.createElement('div');
  const elements = new Map([['ctx-trend-step-quickbar', quickbarEl]]);

  const sandbox = {
    document: doc,
    console,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    state: { trendCompressAll: false, trendLatencyOverlay: true },
    el: (id) => elements.get(id) || null,
    t: (k) => k,
    short: (n) => String(n),
    createSvgEl: (tag, attrs) => {
      const node = doc.createElementNS('http://www.w3.org/2000/svg', tag);
      if (attrs) for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
      return node;
    }
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(trendSrc, sandbox);
  const tp = sandbox.__AGTrendPulse;
  assert.ok(tp && typeof tp.projectTrendSparklinePoints === 'function');

  const assertCoordsClean = (projected, label) => {
    assert.ok(!/NaN|Infinity/i.test(projected.pathD), `${label}: pathD 严禁出现 NaN/Infinity (${projected.pathD})`);
    assert.ok(!/NaN|Infinity/i.test(projected.areaD), `${label}: areaD 严禁出现 NaN/Infinity (${projected.areaD})`);
    for (const c of projected.coords) {
      assert.equal(Number.isFinite(c.x), true, `${label}: x 必须为有限数`);
      assert.equal(Number.isFinite(c.y), true, `${label}: y 必须为有限数`);
      assert.ok(c.x >= 8 && c.x <= 312, `${label}: x=${c.x} 应在绘图区内`);
      assert.ok(c.y >= 8 && c.y <= 88, `${label}: y=${c.y} 应在绘图区内`);
    }
  };

  const layout = { width: 320, height: 96, padL: 8, padR: 8, padT: 8, padB: 8, plotW: 304, plotH: 80 };

  // A. 全 0 点集
  const allZeroPts = [
    { index: 0, totalContextTokens: 0 },
    { index: 1, totalContextTokens: 0 },
    { index: 2, totalContextTokens: 0 }
  ];
  const zeroProj = tp.projectTrendSparklinePoints(allZeroPts, layout);
  assert.equal(zeroProj.isAllZero, true);
  assert.ok(zeroProj.bounds.span > 0);
  assertCoordsClean(zeroProj, '全 0 点集');

  // B. 单点会话
  const singlePt = [{ index: 0, stepIndex: 1, totalContextTokens: 42000, durationSec: 2.5 }];
  const singleProj = tp.projectTrendSparklinePoints(singlePt, layout);
  assert.equal(singleProj.isSinglePoint, true);
  assert.equal(singleProj.coords.length, 1);
  assert.equal(singleProj.coords[0].x, 160, '单点会话水平坐标应安全居中');
  assertCoordsClean(singleProj, '单点会话');

  // C. 10M 超大上下文 + 混入脏值 NaN / Infinity / 负数
  const hugePts = [
    { index: 0, totalContextTokens: 0, durationSec: 0 },
    { index: 1, totalContextTokens: 5_000_000, durationSec: 12.4 },
    { index: 2, totalContextTokens: 10_000_000, durationSec: 99.9 },
    { index: 3, totalContextTokens: NaN, durationSec: Infinity },
    { index: 4, totalContextTokens: -100, durationSec: -5 }
  ];
  const hugeProj = tp.projectTrendSparklinePoints(hugePts, layout);
  assert.equal(hugeProj.bounds.rawMax, 10_000_000);
  assertCoordsClean(hugeProj, '10M 超大上下文');

  // D. 火花线签名比对跳过重复重绘
  const sparkSvg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const r1 = tp.renderTrendSparkline(sparkSvg, hugePts, layout);
  assert.equal(r1.skipped, false);
  const firstPathNode = sparkSvg.children[0];
  assert.ok(firstPathNode && !/NaN|Infinity/i.test(firstPathNode.getAttribute('d') || ''));

  const r2 = tp.renderTrendSparkline(sparkSvg, hugePts, layout);
  assert.equal(r2.skipped, true, '点集签名未变时应跳过 SVG 重绘');
  assert.strictEqual(sparkSvg.children[0], firstPathNode, '跳过重绘时原有 SVG 路径节点引用保留');

  // E. renderTrendPulseExtras 在耗时叠加下的极值保护与签名去重
  const overlaySvg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  tp.renderTrendPulseExtras({ totalPoints: 1 }, singlePt, overlaySvg, {}, { ...layout, slotW: 0, displayPt: singlePt[0] });
  const countAfterFirst = overlaySvg.children.length;
  assert.ok(countAfterFirst > 0, '单点耗时叠加层应安全绘制');
  for (const ch of overlaySvg.children) {
    for (const attr of ['cx', 'cy', 'x', 'y', 'd']) {
      const val = ch.getAttribute(attr);
      if (val !== null) assert.ok(!/NaN|Infinity/i.test(val), `叠加层属性 ${attr}=${val} 不可含 NaN/Infinity`);
    }
  }
  tp.renderTrendPulseExtras({ totalPoints: 1 }, singlePt, overlaySvg, {}, { ...layout, slotW: 0, displayPt: singlePt[0] });
  assert.equal(overlaySvg.children.length, countAfterFirst, '相同签名重复调用不得叠加泄漏节点');
});

// =========================================================================
// 4. 跨会话洞察与配额看板 GPU 动效、按压回弹与 reduced-motion 降级
// =========================================================================
test('cross-session-insights & quota-board: GPU transform+opacity 过渡、:active 按压回弹与 prefers-reduced-motion 降级', () => {
  // A. Cross-Session Insights
  const csiDoc = createMiniDom();
  const csiSec = csiDoc.createElement('section');
  csiSec.id = 'cross-session-insights-section';
  const archiveList = csiDoc.createElement('div');
  archiveList.id = 'csi-archive-list';
  const svg7d = csiDoc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg7d.id = 'csi-7d-chart-svg';
  csiSec.appendChild(svg7d);
  csiSec.appendChild(archiveList);
  csiDoc.body.appendChild(csiSec);

  const byId = new Map([
    ['cross-session-insights-section', csiSec],
    ['csi-archive-list', archiveList],
    ['csi-7d-chart-svg', svg7d]
  ]);
  const csiSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'cross-session-insights.js'), 'utf8');
  const csiSandbox = {
    document: csiDoc,
    console,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    state: { csiSelectedDate: null, csiWorkspaceFilter: 'all', csiSortBy: 'recent', csiSearchQuery: '' },
    ANTIGRAVITY_TOKEN_DATA: {
      crossSessionInsights: {
        dailyInsights: {
          '2026-12-20': { tokens: 120000, costUSD: 0.42, calls: 5, sessions: 1 }
        },
        sessionArchives: [
          {
            cascadeId: 'cid-expand-1',
            title: 'Perf Wave4B Session',
            date: '2026-12-20',
            totalTokens: 120000,
            cacheReadPct: 68,
            costUSD: 0.42,
            callCount: 5,
            updatedAt: 1700000000000,
            compositionRatios: { inputPct: 20, cacheWritePct: 10, cachePct: 60, outputPct: 10 }
          }
        ],
        topTools: [],
        topCommands: [],
        topSkills: []
      }
    },
    el: (id) => byId.get(id) || null,
    t: (k) => k,
    short: (n) => String(n),
    createSvgEl: (tag, attrs) => {
      const node = csiDoc.createElementNS('http://www.w3.org/2000/svg', tag);
      if (attrs) for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
      return node;
    }
  };
  csiSandbox.globalThis = csiSandbox;
  vm.createContext(csiSandbox);
  vm.runInContext(csiSrc, csiSandbox);
  const csi = csiSandbox.__AGCrossSessionInsights;
  assert.ok(csi && typeof csi.CSI_MOTION_CSS === 'string');

  csi.renderCrossSessionInsightsSection();
  const csiStyleNode = csiDoc.head.querySelector('#ag-csi-motion-styles');
  assert.ok(csiStyleNode, '应幂等注入跨会话洞察 GPU 动效样式');
  assert.match(csi.CSI_MOTION_CSS, /transition:\s*transform\b[^\n]*opacity/);
  assert.match(csi.CSI_MOTION_CSS, /:active[\s\S]*scale\(0\.9/);
  assert.match(csi.CSI_MOTION_CSS, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*transition:\s*none\s*!important/);

  const cardBefore = archiveList.children[0];
  assert.ok(cardBefore, '应渲染会话档案卡片');
  assert.equal(cardBefore.getAttribute('aria-expanded'), 'false');
  // 相同数据二次渲染应跳过重建，保留卡片 DOM 引用
  csi.renderCrossSessionInsightsSection();
  assert.strictEqual(archiveList.children[0], cardBefore, '签名一致时应保留卡片 DOM 引用');
  // 点击展开后同步 aria-expanded 与 is-expanded
  cardBefore.click();
  assert.equal(cardBefore.getAttribute('aria-expanded'), 'true');
  assert.equal(cardBefore.classList.contains('is-expanded'), true);

  // B. Quota Board
  const qbDoc = createMiniDom();
  const boardEl = qbDoc.createElement('div');
  boardEl.setAttribute('data-surface-tone', 'dark');
  qbDoc.body.appendChild(boardEl);

  let reducedMotionActive = false;
  const qbSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'quota-board.js'), 'utf8');
  const qbSandbox = {
    document: qbDoc,
    window: {
      matchMedia: (q) => ({ matches: q.includes('prefers-reduced-motion') ? reducedMotionActive : false }),
      getComputedStyle: () => ({ backgroundColor: 'rgb(24, 24, 28)', getPropertyValue: () => '' })
    },
    console,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Map,
    Set,
    Date,
    RegExp,
    Promise,
    setTimeout,
    clearTimeout,
    __AGContextMeterCore: core,
    currentPanelLanguage: 'en',
    t: (k) => k,
    formatCountdownMsCompact: () => '2h 10m',
    formatQuotaWindowTitle: (b) => String(b?.windowKey || '5h')
  };
  qbSandbox.globalThis = qbSandbox;
  vm.createContext(qbSandbox);
  vm.runInContext(`${qbSrc}\nthis.__qb = { buildQuotaBoardItemsFromView, createQuotaBoardController, QUOTA_BOARD_MOTION_CSS };`, qbSandbox);

  const qb = qbSandbox.__qb;
  const ctrl = qb.createQuotaBoardController(boardEl, {});
  const qbStyleNode = qbDoc.head.querySelector('#ag-qb-motion-styles');
  assert.ok(qbStyleNode, '配额看板应自动幂等注入 GPU 动效样式至 head，不污染 boardEl.children');
  assert.equal(boardEl.querySelector('#ag-qb-motion-styles'), null, '样式节点严禁塞入 boardEl 内部子节点');

  const motionCss = ctrl.getMotionStylesCss();
  assert.match(motionCss, /\.quota-row[\s\S]*transition:\s*transform\b[^\n]*opacity/, '配额卡片行需具备 GPU transform+opacity 过渡');
  assert.match(motionCss, /\.quota-row\.is-pool-switching[\s\S]*opacity:\s*0\.72/, '池切换需具备 GPU opacity+transform 过渡');
  assert.match(motionCss, /#btn-quota-refresh:active[\s\S]*scale\(0\.96\)/, '刷新按钮需具备 :active 微按压回弹');
  assert.match(motionCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*transition:\s*none\s*!important[\s\S]*animation:\s*none\s*!important[\s\S]*transform:\s*none\s*!important/, 'reduced-motion 必须静默直切');

  const nowMs = Date.UTC(2026, 11, 20, 10, 0);
  const sampleView = {
    accountScopeKey: 'acct_test',
    currentModel: { poolKey: 'shared_gemini_main' },
    pools: [
      {
        poolKey: 'shared_gemini_main',
        models: ['gemini-4-neon-high'],
        buckets: [
          { bucketId: 'gemini_weekly', windowKey: 'weekly', windowShort: '7d', remainingFraction: 0.82, hasResetTime: true, resetAtMs: nowMs + 86400000 },
          { bucketId: 'gemini_5h', windowKey: '5h', windowShort: '5h', remainingFraction: 0.65, hasResetTime: true, resetAtMs: nowMs + 7200000 }
        ]
      }
    ]
  };
  const spec = qb.buildQuotaBoardItemsFromView(sampleView, nowMs, {});
  ctrl.syncStatic(spec.items, { forceStatic: true });
  const row0 = boardEl.querySelector('.quota-row');
  assert.ok(row0);
  // 重复静默同步：DOM 行引用与结构零重建
  ctrl.syncStatic(spec.items);
  assert.strictEqual(boardEl.querySelector('.quota-row'), row0, '配额行静默轮询应原地复用 DOM');

  // 卡片展开与池切换 + reduced-motion 降级静默直切
  assert.equal(ctrl.setRowExpanded('gemini-7d', true), true);
  assert.equal(row0.classList.contains('is-expanded'), true);
  assert.equal(row0.getAttribute('aria-expanded'), 'true');

  assert.equal(ctrl.triggerPoolSwitchTransition(), true, '正常动效模式应触发池切换过渡');
  assert.equal(row0.classList.contains('is-pool-switching'), true);

  reducedMotionActive = true;
  assert.equal(ctrl.triggerPoolSwitchTransition(), false, 'prefers-reduced-motion: reduce 必须静默直切');
  assert.equal(row0.classList.contains('is-pool-switching'), false);
  ctrl.destroy();
});

// =========================================================================
// 5. 全局红线静态门禁（零亮紫硬编码 / font-weight < 600 / 零禁用词）
// =========================================================================
test('wave4b 门禁自检: 目标文件零亮紫色硬编码、零 font-weight >= 600、零禁用中文词', () => {
  const targets = [
    'src/renderer/context-budget-engine.js',
    'src/renderer/ctx-breakdown.js',
    'src/renderer/trend-pulse.js',
    'src/renderer/cross-session-insights.js',
    'src/renderer/quota-board.js'
  ];
  const brightPurpleRe = /#(?:a855f7|8b5cf6|9333ea|c026d3|d946ef|7c3aed)\b/i;
  const heavyFontRe = /font-weight['"\s:=]+(?:[6-9]00|bold)\b/i;
  const bannedCnRe = /\u9a7e\u9a76\u8231|\u5168\u666f\u9a7e\u9a76\u8231|\u5723\u8bde/;

  for (const rel of targets) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(brightPurpleRe.test(src), false, `${rel} 不得包含刺眼亮紫色硬编码`);
    assert.equal(heavyFontRe.test(src), false, `${rel} 不得包含 font-weight >= 600 或 bold`);
    assert.equal(bannedCnRe.test(src), false, `${rel} 不得包含禁用词`);
  }
});
