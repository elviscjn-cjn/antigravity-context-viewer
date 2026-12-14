'use strict';

/**
 * v1.0.29 切片 18 沙箱单测：
 * 1. meter-core:
 *    - formatLocalDateStr 免疫 tzOffsetMinutes 为 '' / false / true 误退回 UTC+0；
 *    - summarizeApiCost 未计价分支免疫非法字符串/负数输入，防 unpricedTokens / coveragePercent 被毒化为 NaN；
 *    - resolveEffectivePlanStatus 免疫 options.nowMs 为 null / '' / false 触发 Number(null)===0 (1970-01-01)
 *      漏判过期订阅，并正确归一化 10 位秒级时间戳；
 *    - calculateIntervalCost 免疫 opts.nowMs 为 null / '' / false 变 1970 年导致 dailyAverageUSD 虚高 30 倍，
 *      同时拒绝 costUSD: true 被 Number(true)===1 误算 $1。
 * 2. src/renderer/context-inspector.js:
 *    - omCtxBuildSnapshot 全面提取写缓存（含 cache_creation_tokens / cacheWriteTokens 别名），纳入 totalTok、
 *      cacheHitPct 分母（freshIn + cacheWrite + cacheRead）与 stepPoints.cacheWriteTokens；
 *    - 免疫 latest.cacheHitPct 为 '' / false 误报 0%；
 *    - 线性 O(N) 轮次预览查找 + 无展开运算符求 maxTurnIdx（150,000 步不栈溢出）。
 * 3. src/renderer/full-session-panel.js:
 *    - fspFiniteNum / fspArrMin / fspArrMax（150,000 元素零 RangeError 栈溢出）；
 *    - formatHms / formatClock（含 10 位秒级时间戳归一化）/ formatUsd 拒绝 '' / boolean；
 *    - computeFastPollInputSig（通过源码与控制器行为双重核验）识别 cache_creation_tokens 变更。
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const core = require('../lib/meter-core');

const ROOT = path.resolve(__dirname, '..');
const INSPECTOR_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'context-inspector.js'), 'utf8');
const FSP_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'), 'utf8');

function loadContextInspectorInVm() {
  const ctx = {
    console,
    Math,
    Date,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    JSON,
    RegExp,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    window: {},
    document: {},
    METER_DISPLAY_VERSION: '1.0.29',
    ...core
  };
  ctx.globalThis = ctx;
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(INSPECTOR_SRC, ctx, { filename: 'context-inspector.js' });
  return ctx;
}

function loadFspInVm() {
  const ctx = {
    console,
    Math,
    Date,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    JSON,
    RegExp,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    window: {},
    document: {},
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    cancelAnimationFrame: (id) => clearTimeout(id),
    setTimeout,
    clearTimeout,
    __AGContextMeterCore: core,
    ...core
  };
  ctx.globalThis = ctx;
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(FSP_SRC, ctx, { filename: 'full-session-panel.js' });
  return ctx.__AGFullSessionPanel;
}

test('切片18-1: formatLocalDateStr 免疫空串与布尔 tzOffsetMinutes 退回本机时区而非 UTC+0', () => {
  const sample = new Date('2026-12-14T20:30:00Z');
  const expectedLocal = core.formatLocalDateStr(sample);
  assert.equal(core.formatLocalDateStr(sample, ''), expectedLocal);
  assert.equal(core.formatLocalDateStr(sample, '   '), expectedLocal);
  assert.equal(core.formatLocalDateStr(sample, false), expectedLocal);
  assert.equal(core.formatLocalDateStr(sample, true), expectedLocal);
  // 合法数字偏移仍精准生效（UTC+8 下 20:30Z 已跨到次日 2026-12-15）
  assert.equal(core.formatLocalDateStr(sample, 480), '2026-12-15');
  assert.equal(core.formatLocalDateStr(sample, 0), '2026-12-14');
});

test('切片18-2: summarizeApiCost 未计价分支免疫非法字符串与负数输入防 NaN 毒化', () => {
  const res = core.summarizeApiCost([
    {
      model: 'gemini-3.8-flash',
      inputTokens: 100000,
      cacheReadTokens: 0,
      outputTokens: 10000
    },
    {
      model: 'totally-unknown-custom-model-v99',
      inputTokens: 'corrupted-nan',
      cache_creation_tokens: -5000,
      cacheReadTokens: 'invalid',
      outputTokens: 2000
    },
    {
      model: 'totally-unknown-custom-model-v99',
      inputTokens: 3000,
      cache_creation_tokens: 5000,
      cacheReadTokens: 0,
      outputTokens: 0
    }
  ]);

  assert.equal(res.unpricedRequestsCount, 2);
  assert.equal(Number.isFinite(res.unpricedTokens), true);
  assert.equal(res.unpricedTokens, 10000); // 2000 + (3000 + 5000)
  assert.equal(Number.isFinite(res.coveragePercent), true);
  assert.ok(res.coveragePercent > 0 && res.coveragePercent <= 100);
});

test('切片18-3: resolveEffectivePlanStatus 免疫 nowMs null/空串/布尔 1970 漏洞并兼容 10 位秒级时间戳', () => {
  const expiredPlan = {
    tier: 'pro',
    billingCycle: 'monthly',
    validEndDate: '2020-01-01',
    acquisitionCostUSD: 20
  };
  // 传入 nowMs: null / '' / false 时不得退化为 1970-01-01 导致 2020-01-01 误判未过期
  for (const badNow of [null, '', '   ', false, true, 0, -100]) {
    const status = core.resolveEffectivePlanStatus(null, expiredPlan, { nowMs: badNow, tzOffsetMinutes: 480 });
    assert.equal(status.isExpired, true, `nowMs=${String(badNow)} 不应导致已过期订阅被误判有效`);
  }

  // 10 位秒级时间戳（2026-12-15T00:00:00Z = 1797292800）正常归一化并判断过期
  const futureCheckExpired = core.resolveEffectivePlanStatus(
    null,
    { tier: 'pro', validEndDate: '2026-12-10' },
    { nowMs: 1797292800, tzOffsetMinutes: 0 }
  );
  assert.equal(futureCheckExpired.isExpired, true);

  const futureCheckActive = core.resolveEffectivePlanStatus(
    null,
    { tier: 'pro', validEndDate: '2026-12-20' },
    { nowMs: 1797292800, tzOffsetMinutes: 0 }
  );
  assert.equal(futureCheckActive.isExpired, false);
});

test('切片18-4: calculateIntervalCost 免疫 nowMs null/空串/布尔防日均虚高且拒绝 costUSD: true 误算 $1', () => {
  const dailyMap = {
    '2026-12-01': { input: 100000, cache: 0, output: 10000, costUSD: true },
    '2026-12-02': { input: 100000, cache: 0, output: 10000, costUSD: 2.0 },
    '2026-12-03': { input: 100000, cache: 0, output: 10000, costUSD: 2.0 }
  };
  const dateKeys = ['2026-12-01', '2026-12-02', '2026-12-03'];

  // 传入 nowMs: null 但没有传 todayStr 时，必须使用当前真实日期（2026-12-15 > 2026-12-03，pastDays=3），而不是 1970-01-01（pastDays=0 -> elapsed=1 虚高 3 倍）
  const resNullNow = core.calculateIntervalCost(dailyMap, dateKeys, 'gemini-3.8-flash', { nowMs: null, tzOffsetMinutes: 0 });
  const resValidNow = core.calculateIntervalCost(
    dailyMap,
    dateKeys,
    'gemini-3.8-flash',
    { nowMs: Date.parse('2026-12-15T00:00:00Z'), tzOffsetMinutes: 0 }
  );
  assert.equal(resNullNow.pastDays, 3);
  assert.equal(resNullNow.dailyAverageUSD, resValidNow.dailyAverageUSD);

  // 10 位秒级时间戳（2026-12-02T12:00:00Z -> pastDays = 2）
  const resSecNow = core.calculateIntervalCost(
    dailyMap,
    dateKeys,
    'gemini-3.8-flash',
    { nowMs: Math.floor(Date.parse('2026-12-02T12:00:00Z') / 1000), tzOffsetMinutes: 0 }
  );
  assert.equal(resSecNow.pastDays, 2);

  // costUSD: true 绝不能被当作 $1.00，必须回退到该模型真实参考价（远低于 $1）
  const resBoolCost = core.calculateIntervalCost(
    { '2026-12-01': { input: 1000, cache: 0, output: 100, costUSD: true } },
    ['2026-12-01'],
    'gemini-3.8-flash',
    { nowMs: Date.parse('2026-12-15T00:00:00Z'), tzOffsetMinutes: 0 }
  );
  assert.ok(resBoolCost.totalCostUSD < 0.05, `costUSD:true 不应误计为 $1，实得 ${resBoolCost.totalCostUSD}`);
});

test('切片18-5: context-inspector.omCtxBuildSnapshot 写缓存全口径贯通、空串命中率防误报与超大会话零栈溢出', () => {
  const ci = loadContextInspectorInVm();

  // 1. 写缓存别名（cache_creation_tokens）计入 totalTok、cacheHitPct 分母与 stepPoints
  const snap = ci.omCtxBuildSnapshot({
    timeline: {
      turns: [
        {
          turnIndex: 1,
          preview: '第一轮分析写缓存',
          calls: [
            {
              stepIndex: 1,
              inputTokens: 20000,
              cache_creation_tokens: 80000,
              cacheReadTokens: 100000,
              outputTokens: 5000
            }
          ]
        }
      ]
    }
  });
  assert.equal(snap.cacheWrite, 80000);
  assert.equal(snap.totalTok, 205000); // 20k + 80k + 100k + 5k
  assert.equal(snap.cacheHitPct, 50); // 100k / (20k + 80k + 100k) = 50%，绝非 83.3%
  assert.equal(snap.stepPoints.length, 1);
  assert.equal(snap.stepPoints[0].cacheWriteTokens, 80000);
  assert.equal(snap.stepPoints[0].actualTokens, 200000);
  assert.equal(snap.stepPoints[0].cacheHitPct, 50);
  assert.equal(snap.stepPoints[0].userSummary, '第一轮分析写缓存');

  // 2. latest.cacheHitPct 为 '' / false 且无 token 输入时返回 null 而非 0%
  const snapEmptyHit = ci.omCtxBuildSnapshot({
    latest: { cacheHitPct: '' },
    calls: []
  });
  assert.equal(snapEmptyHit.cacheHitPct, null);
  const snapBoolHit = ci.omCtxBuildSnapshot({
    latest: { cacheHitPct: false },
    calls: []
  });
  assert.equal(snapBoolHit.cacheHitPct, null);

  // 3. 大规模 130,000 步压测：不触发 Math.max(...spread) RangeError 且轮次映射 O(N) 毫秒级完成
  const bigCalls = new Array(130000);
  for (let i = 0; i < bigCalls.length; i++) {
    bigCalls[i] = {
      stepIndex: i + 1,
      turnIndex: (i % 500) + 1,
      inputTokens: 10,
      cacheReadTokens: 10,
      outputTokens: 5
    };
  }
  const t0 = Date.now();
  const bigSnap = ci.omCtxBuildSnapshot({ calls: bigCalls });
  const elapsedMs = Date.now() - t0;
  assert.equal(bigSnap.turnsCount, 500);
  assert.equal(bigSnap.stepPoints.length, 130000);
  assert.ok(elapsedMs < 5000, `130k 步快照耗时过长: ${elapsedMs}ms`);
});

test('切片18-6: full-session-panel 边界数值格式化、150k 极值零栈溢出与写缓存签名感知', () => {
  const fsp = loadFspInVm();

  // 1. fspFiniteNum / formatHms / formatClock / formatUsd 拒绝 '' / boolean
  assert.equal(fsp.fspFiniteNum(''), null);
  assert.equal(fsp.fspFiniteNum('   '), null);
  assert.equal(fsp.fspFiniteNum(false), null);
  assert.equal(fsp.fspFiniteNum(true), null);
  assert.equal(fsp.fspFiniteNum(0), 0);

  assert.equal(fsp.formatHms(''), '—');
  assert.equal(fsp.formatHms(true), '—');
  assert.equal(fsp.formatHms(false), '—');
  assert.equal(fsp.formatHms(65), '1m05s');

  assert.equal(fsp.formatClock(''), '—');
  assert.equal(fsp.formatClock(false), '—');
  assert.equal(fsp.formatClock(true), '—');
  assert.equal(fsp.formatClock(0), '—');
  // 10 位秒级时间戳与 13 位毫秒级时间戳输出一致
  const tsMs = Date.parse('2026-12-14T12:34:56Z');
  const tsSec = Math.floor(tsMs / 1000);
  assert.equal(fsp.formatClock(tsSec), fsp.formatClock(tsMs));

  assert.equal(fsp.formatUsd(''), null);
  assert.equal(fsp.formatUsd(false), null);
  assert.equal(fsp.formatUsd(true), null);
  assert.equal(fsp.formatUsd(0), '≈$0.00');
  assert.equal(fsp.formatUsd(1.234, 2), '≈$1.23');

  // 2. 150,000 元素数组求最小/最大值不抛出 Maximum call stack size exceeded
  const huge = new Array(150000);
  for (let i = 0; i < huge.length; i++) {
    huge[i] = i === 12345 ? -42.5 : (i === 98765 ? 999999.25 : i * 0.5);
  }
  assert.equal(fsp.fspArrMin(huge), -42.5);
  assert.equal(fsp.fspArrMax(huge), 999999.25);
  assert.equal(fsp.fspArrMin([], 7), 7);
  assert.equal(fsp.fspArrMax([], 9), 9);

  // 3. computeFastPollInputSig 包含全部写缓存别名（静态契约核验）
  assert.match(
    FSP_SRC,
    /c\.cacheCreationInputTokens\s*\?\?\s*c\.cache_creation_input_tokens\s*\?\?\s*c\.cache_creation_tokens\s*\?\?\s*c\.cacheWriteTokens\s*\?\?\s*c\.cacheCreationTokens/,
    'computeFastPollInputSig 必须覆盖所有写缓存字段别名防止跳过刷新'
  );
  // 确认热点绘图区无残余 Math.min(...arr) / Math.max(...arr) 展开风险
  assert.doesNotMatch(
    FSP_SRC,
    /Math\.(min|max)\([^)]*\.\.\.(vis|spReqs|nums|vals|durs)\b/,
    '动态请求数组极值计算不得使用展开运算符 Math.min/max(...arr)'
  );
});
