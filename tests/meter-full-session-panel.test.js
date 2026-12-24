'use strict';

/**
 * 完整会话面板布局与主干四卡专项测试（含数据口径修复、双合布局引擎、持久化隔离与真实 Chromium 几何/性能压测）
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');
const { spawn } = require('node:child_process');

const core = require('../lib/meter-core');
const collector = require('../lib/meter-collector');

const ROOT = path.resolve(__dirname, '..');
const FSP_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/full-session-panel.js'), 'utf8');
const STYLES_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/styles.css'), 'utf8');
const TEMPLATE_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/template.html'), 'utf8');
const I18N_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/i18n.js'), 'utf8');
const CORE_SRC = fs.readFileSync(path.join(ROOT, 'lib', 'meter-core.js'), 'utf8');

function sha256(str) {
  return crypto.createHash('sha256').update(String(str)).digest('hex');
}

function loadFspModuleInVm() {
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
  return ctx;
}

function createSyntheticSessionPayload({ withSubagents = true, withHostContextDb = true } = {}) {
  const nowMs = 1796000300000;
  const baseTs = nowMs - 260000;
  const calls = [];
  for (let i = 1; i <= 14; i++) {
    const isUnpriced = i === 12;
    const isFailed = i === 10;
    const isInterrupted = i === 13;
    const isStreaming = i === 14;
    const freshInput = 2400 + i * 520;
    const cacheRead = i === 1 ? 0 : (i === 6 ? 1200 : 14000 + i * 3800);
    const thinking = 420 + (i % 4) * 180;
    const regularOutput = 560 + (i % 5) * 210;
    const output = regularOutput + thinking;
    const ctxUsed = i === 9 ? 22000 : (20000 + i * 7200);
    calls.push({
      callId: `call-${i}`,
      stepIndex: i * 3,
      turnIndex: Math.ceil(i / 2),
      timestamp: baseTs + i * 18000,
      model: isUnpriced ? 'custom-unpriced-xyz-model' : (i % 3 === 0 ? 'gemini-3.8-flash' : 'gemini-2.5-pro'),
      modelLabel: isUnpriced ? 'Custom Unpriced XYZ' : (i % 3 === 0 ? 'Gemini 3.8 Flash' : 'Gemini 2.5 Pro'),
      inputTokens: freshInput,
      cacheReadTokens: cacheRead,
      outputTokens: output,
      thinkingTokens: thinking,
      contextWindowTokens: ctxUsed,
      ttftSec: 0.45 + (i % 4) * 0.28,
      streamingSec: isStreaming ? 1.2 : (1.6 + (i % 5) * 0.9),
      durationSec: isStreaming ? null : (2.1 + (i % 5) * 1.15),
      streamingTps: isStreaming ? 48.2 : (38 + (i % 6) * 7.5),
      status: isFailed ? 'failed' : (isInterrupted ? 'interrupted' : (isStreaming ? 'streaming' : 'completed')),
      error: isFailed ? 'HTTP 429 rate limited' : null,
      retryCount: i === 7 ? 2 : 0,
      agentRole: withSubagents && i % 5 === 0 ? 'subagent' : 'main',
      subagentRole: withSubagents && i % 5 === 0 ? 'researcher' : null
    });
  }

  const turns = [];
  for (let ti = 1; ti <= 7; ti++) {
    turns.push({
      turnIndex: ti,
      stepIndex: (ti * 2 - 1) * 3,
      userSummary: `第 ${ti} 轮任务：核查完整面板布局与账本统计`,
      calls: calls.filter((c) => c.turnIndex === ti)
    });
  }

  const contextFromDb = withHostContextDb ? {
    source: 'host_db',
    usedTokens: 104800,
    maxTokens: 200000,
    groups: [
      { key: 'system', label: 'System Prompt', tokens: 8400 },
      { key: 'tools', label: 'MCP Tools', tokens: 12600, children: [{ label: 'read_file', tokens: 6200 }, { label: 'run_command', tokens: 6400 }] },
      { key: 'rules', label: 'Rules & Instructions', tokens: 4200 },
      { key: 'skills', label: 'Skills', tokens: 3800 },
      { key: 'dialogue', label: 'User & Assistant Messages', tokens: 28500 },
      { key: 'toolResults', label: 'Tool Outputs', tokens: 24900 },
      { key: 'files', label: 'Workspace Files', tokens: 16200 },
      { key: 'thinking', label: 'Thinking Trace', tokens: 6200 }
    ]
  } : null;

  const timeline = {
    cascadeId: 'sess-fsp-test-001',
    turns,
    contextFromDb,
    contextChangeEvents: [
      { stepIndex: 18, type: 'cache_break', summary: '规则文件变更触发缓存重建', deltaTokens: 8200 },
      { stepIndex: 27, type: 'compaction', summary: '自动压缩历史上下文', tokensSaved: 42000 }
    ],
    fileActivities: [
      { path: 'src/renderer/full-session-panel.js', basename: 'full-session-panel.js', primaryKind: 'write', readCount: 2, writeCount: 3, totalCount: 5, addedLines: 420, removedLines: 12, lastStepIndex: 12, operations: [{ kind: 'write', stepIndex: 12 }] },
      { path: 'meter-core.js', basename: 'meter-core.js', primaryKind: 'write', readCount: 1, writeCount: 2, totalCount: 3, addedLines: 185, removedLines: 8, lastStepIndex: 25, operations: [{ kind: 'write', stepIndex: 25 }] },
      { path: 'src/renderer/styles.css', basename: 'styles.css', primaryKind: 'read', readCount: 2, writeCount: 0, totalCount: 2, addedLines: 0, removedLines: 0, lastStepIndex: 9, operations: [{ kind: 'read', stepIndex: 9 }] }
    ],
    commandExecutions: [
      { id: 'cmd-1', stepIndex: 14, program: 'npm', command: 'npm run build:renderer', exitCode: 0, status: 'completed', durationSec: 1.4, timestamp: baseTs + 90000 },
      { id: 'cmd-2', stepIndex: 20, program: 'node', command: 'node scripts/check-clean.js --no-release', exitCode: 1, status: 'failed', durationSec: 0.9, timestamp: baseTs + 126000 },
      { id: 'cmd-3', stepIndex: 24, program: 'git', command: 'git status --short', exitCode: null, status: '', durationSec: null, timestamp: baseTs + 144000 }
    ],
    executionTrace: {
      nodes: [
        { stepIndex: 3, category: 'model', label: 'llm_call', summary: '读取工作区基线', durationSec: 2.3, startMs: baseTs + 18000, status: 'completed' },
        { stepIndex: 9, category: 'file', label: 'read_file', summary: 'src/renderer/styles.css', durationSec: null, startMs: baseTs + 54000, status: 'completed', filePath: 'src/renderer/styles.css' },
        { stepIndex: 12, category: 'file', label: 'edit_file', summary: 'src/renderer/full-session-panel.js', durationSec: 0.35, startMs: baseTs + 72000, status: 'completed', filePath: 'src/renderer/full-session-panel.js' },
        ...(withSubagents ? [{ stepIndex: 30, category: 'subagent', agentRole: 'subagent', label: 'invoke_subagent', summary: 'researcher', durationSec: 3.1, startMs: baseTs + 180000, status: 'completed' }] : [])
      ]
    },
    agentFleetSummary: withSubagents ? { subagents: [{ name: 'researcher', status: 'completed' }] } : { subagents: [] }
  };

  const latest = {
    actual: 104800,
    budget: 200000,
    serviceLimit: 200000,
    percent: 52.4,
    model: 'gemini-2.5-pro',
    status: 'reported'
  };

  const scan = {
    cascadeId: 'sess-fsp-test-001',
    steps: 42,
    userMessages: 7,
    assistantMessages: 14,
    attachments: [
      { name: 'design-spec.md', source: 'user', chars: 4800, readable: true },
      { name: 'locked-binary.bin', source: 'user', chars: 0, readable: false }
    ],
    unknownFiles: 1,
    groups: {
      system: { low: 7000, high: 9000 },
      definitions: { low: 10000, high: 12000 },
      user: { low: 12000, high: 15000 },
      assistant: { low: 14000, high: 18000 },
      tools: { low: 20000, high: 26000 },
      thinking: { low: 5000, high: 7000 }
    }
  };

  return { nowMs, timeline, latest, scan, contextFromDb };
}

function assertNoOverlapAndNoOverflow(rects, gridWidth, label) {
  for (let i = 0; i < rects.length; i++) {
    const a = rects[i];
    assert.ok(a.w > 0 && a.h > 0, `${label}: 卡片 ${a.id} 宽高必须 > 0, 实际 ${a.w}x${a.h}`);
    assert.ok(a.x >= -1, `${label}: 卡片 ${a.id} 左边界溢出 x=${a.x}`);
    assert.ok(a.x + a.w <= gridWidth + 1.5, `${label}: 卡片 ${a.id} 右边界溢出 (${a.x + a.w} > ${gridWidth})`);
    for (let j = i + 1; j < rects.length; j++) {
      const b = rects[j];
      const ox = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
      const oy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
      assert.equal(ox * oy, 0, `${label}: 卡片 ${a.id} 与 ${b.id} 重叠 (${ox}x${oy}px)`);
    }
  }
}

function findBrowserExecutable() {
  const candidates = [
    process.env.AG_CM_TEST_BROWSER,
    process.env.AG_TEST_BROWSER_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ].filter(Boolean);
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch { }
  }
  return null;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
  });
}

async function waitForJson(url, timeoutMs = 12000) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch (e) {
      lastErr = e;
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error(`Timeout waiting for ${url}: ${lastErr?.message || 'no response'}`);
}

class SimpleCdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.seq = 0;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve(), { once: true });
      this.ws.addEventListener('error', (err) => reject(err), { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(String(ev.data || ''));
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve, reject } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
          else resolve(msg.result);
        }
      } catch { }
    });
  }
  async connect() { await this.ready; }
  send(method, params = {}) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (res?.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Eval error');
    }
    return res?.result?.value;
  }
  close() { try { this.ws.close(); } catch { } }
}

// =========================================================================
// 1. 统一会话派生账本与 5 大历史数据口径修复
// =========================================================================
test('1. 统一派生账本：思考 Token 不重复加总、筛选同源重算、无费率标明、宿主 DB 优先、缺退出码标未知', () => {
  const payload = createSyntheticSessionPayload({ withSubagents: true, withHostContextDb: true });
  const ledger = core.buildFullSessionLedger(payload);

  assert.equal(ledger.requests.length, 14, '应保留全部请求，包括流式/失败/中断请求');
  assert.ok(ledger.requests.some((r) => r.status === 'streaming'), '必须保留流式进行中请求');
  assert.ok(ledger.requests.some((r) => r.status === 'failed'), '必须保留失败请求');
  assert.ok(ledger.requests.some((r) => r.status === 'interrupted'), '必须保留中断请求');

  // 口径 1：思考 Token 不重复计入总 Token（freshInputTokens + cacheReadTokens + outputTokens === totalTokens）
  const tot = ledger.totals;
  assert.equal(tot.freshInputTokens + tot.cacheReadTokens + tot.outputTokens, tot.totalTokens, '总 Token 必须严格等于 fresh + cache + output');
  assert.equal(tot.regularOutputTokens + tot.thinkingTokens, tot.outputTokens, '常规输出 + 思考输出 必须等于总输出');
  assert.ok(tot.thinkingTokens > 0 && tot.thinkingTokens <= tot.outputTokens);

  // 口径 2：无费率请求单独计数不伪造 $0.00，且筛选集同源重算
  assert.equal(tot.unpricedCount, 1, '第 12 笔无费率请求必须计入 unpricedCount');
  const onlyUnpriced = core.computeFullSessionScopedStats(ledger, new Set([12]), null);
  assert.equal(onlyUnpriced.hasAnyPriced, false, '全为无费率请求的筛选集 hasAnyPriced 必须为 false');
  assert.equal(onlyUnpriced.unpricedCount, 1);

  const subset = core.computeFullSessionScopedStats(ledger, new Set([2, 3, 4, 5]), null);
  const expectedSubCost = [2, 3, 4, 5].reduce((acc, n) => acc + ledger.requests.find((r) => r.n === n).costUSD, 0);
  assert.ok(Math.abs(subset.totalCostUSD - expectedSubCost) < 1e-5, '筛选集费用必须与选中请求之和严格相等');

  // 口径 3：上下文 8 类优先宿主 contextFromDb，缺失时回退估算标 isEstimated=true
  assert.equal(ledger.contextStructure.isEstimated, false, '存在宿主 contextFromDb 时应标为非估算');
  assert.equal(ledger.contextStructure.items.length, 8);
  const estLedger = core.buildFullSessionLedger(createSyntheticSessionPayload({ withHostContextDb: false }));
  assert.equal(estLedger.contextStructure.isEstimated, true, '无宿主 contextFromDb 时回退估算必须明确标 isEstimated=true');

  // 口径 4：无退出码命令不得标成功，必须标 unknown；缺耗时工具不得填 120ms 假值
  assert.equal(core.normalizeFullPanelCommandStatus({ exitCode: null, status: '' }), 'unknown');
  assert.equal(core.normalizeFullPanelCommandStatus({ exitCode: 0 }), 'completed');
  assert.equal(core.normalizeFullPanelCommandStatus({ exitCode: 2 }), 'failed');
  const unknownCmd = ledger.commands.find((c) => c.command === 'git status --short');
  assert.equal(unknownCmd.status, 'unknown', '缺失退出码命令必须标 unknown');
  assert.equal(unknownCmd.durationSec, null, '缺失耗时不得伪造 120ms');
  const noDurStep = ledger.steps.find((s) => s.opName === 'read_file');
  assert.equal(noDurStep.durationSec, null, '缺失工具耗时必须保持 null');

  // 校验新派生的 growthSources、readSearchLogs、programStats、flowSamples 与 fieldCoverage
  assert.ok(Array.isArray(ledger.contextStructure.growthSources) && ledger.contextStructure.growthSources.length > 0, '应派生真实上下文增长来源');
  assert.ok(Array.isArray(ledger.readSearchLogs) && ledger.readSearchLogs.length > 0, '应派生真实读取与检索流水');
  assert.ok(Array.isArray(ledger.programStats) && ledger.programStats.length === 3, '应按程序聚合 3 个程序统计');
  const gitProg = ledger.programStats.find((p) => p.program === 'git');
  assert.equal(gitProg.successRatePct, null, '全为未知退出码的程序成功率必须为 null');
  const npmProg = ledger.programStats.find((p) => p.program === 'npm');
  assert.equal(npmProg.successRatePct, 100);
  const nodeProg = ledger.programStats.find((p) => p.program === 'node');
  assert.equal(nodeProg.successRatePct, 0);
  assert.ok(Array.isArray(ledger.flowSamples) && ledger.flowSamples.length >= ledger.requests.length, '应派生实时吞吐采样序列');
  assert.equal(ledger.fieldCoverage.length, 6, '应统计 6 项核心字段覆盖率');
  assert.equal(ledger.fieldCoverage.find((f) => f.key === 'promptTokens').coveragePct, 100);
  assert.equal(ledger.fieldCoverage.find((f) => f.key === 'contextStructure').precision, 'exact');
  assert.equal(estLedger.fieldCoverage.find((f) => f.key === 'contextStructure').precision, 'estimated');

  // 四维账单 Token 之和 === 多模型表各模型 Token 之和 === totalTokens；四维费用之和 === 多模型费用之和 === totalCostUSD
  const modelTokSum = tot.byModel.reduce((a, m) => a + m.totalTokens, 0);
  assert.equal(modelTokSum, tot.totalTokens, '多模型 Token 之和必须严格等于 totalTokens');
  const fourDimCost = (tot.freshInputCostUSD || 0) + (tot.cacheReadCostUSD || 0) + (tot.regularOutputCostUSD || 0) + (tot.thinkingCostUSD || 0);
  const modelCostSum = tot.byModel.reduce((a, m) => a + (m.costUSD || 0), 0);
  assert.ok(Math.abs(fourDimCost - tot.totalCostUSD) < 1e-4, `四维费用之和 ${fourDimCost} 必须等于总费用 ${tot.totalCostUSD}`);
  assert.ok(Math.abs(modelCostSum - tot.totalCostUSD) < 1e-4, `多模型费用之和 ${modelCostSum} 必须等于总费用 ${tot.totalCostUSD}`);

  // 验证 collector.extractSessionToolInsights 同样不把缺退出码命令标成 completed
  const ins = collector.extractSessionToolInsights([
    { name: 'run_command', args: { CommandLine: 'echo hi' }, stepIndex: 1 },
    { name: 'run_command', args: { CommandLine: 'npm test' }, exitCode: 0, stepIndex: 2 }
  ]);
  assert.equal(ins.commandSummary.unknownCount, 1, '无退出码命令应计入 unknownCount');
  assert.equal(ins.commandSummary.totalCount, 2, '应记录 2 条命令');
  assert.equal(ins.commandExecutions.find((c) => c.command === 'echo hi').status, 'unknown');
  assert.equal(ins.commandExecutions.find((c) => c.command === 'npm test').status, 'completed');
});

// =========================================================================
// 2. 纯函数布局引擎 300px -> 2600px 步进与回返、滞回防抖、3 卡贴底、RTL 与无子代理自动收合
// =========================================================================
test('2. 布局引擎 computeFullPanelLayout: 300->2600px 零重叠零溢出、±16px 滞回、核心三视图贴底与 RTL 镜像', () => {
  const vmCtx = loadFspModuleInVm();
  const fspApi = vmCtx.__AGFullSessionPanel;
  const { computeFullPanelLayout, FULL_PANEL_CARD_META, FULL_PANEL_BUILTIN_PRESETS } = fspApi;
  assert.equal(typeof computeFullPanelLayout, 'function');
  assert.equal(FULL_PANEL_CARD_META.length, 12);

  const cardsCfgOf = (pid) => {
    const p = FULL_PANEL_BUILTIN_PRESETS[pid];
    assert.ok(p, `预设 ${pid} 必须存在`);
    return p.items.map(([id, span24, hWeight, customH]) => ({ id, vis: true, span24, hWeight, customH: customH ?? null }));
  };

  const widthsForward = [300, 364, 420, 540, 560, 580, 674, 900, 920, 940, 1034, 1260, 1280, 1300, 1434, 1660, 1680, 1700, 2100, 2560, 2600];
  const widthsAll = [...widthsForward, ...[...widthsForward].reverse()];

  // 2.1 全景极客 12 卡全宽步进与回返
  let prevTier = null;
  for (const w of widthsAll) {
    const res = computeFullPanelLayout({
      width: w,
      availHeight: 900,
      presetId: 'panorama',
      cardsCfg: cardsCfgOf('panorama'),
      prevTier,
      hasSubagentActivity: true,
      isRtl: false
    });
    prevTier = res.tier;
    const rects = Object.values(res.boxes);
    assert.equal(rects.length, 12, `width=${w} 全景预设含子代理时应渲染 12 张卡`);
    assertNoOverlapAndNoOverflow(rects, w, `panorama@${w}`);
  }

  // 2.2 核心三剑客 3 卡自动铺满与贴底误差 <= 2px
  for (const w of [674, 1034, 1434, 2100, 2560]) {
    const res = computeFullPanelLayout({
      width: w,
      availHeight: 900,
      presetId: 'triad',
      cardsCfg: cardsCfgOf('triad'),
      forceGrid: true,
      prevTier: null,
      hasSubagentActivity: true,
      isRtl: false
    });
    const rects = Object.values(res.boxes);
    assert.equal(rects.length, 3, `triad@${w} 应恰好 3 张卡`);
    assertNoOverlapAndNoOverflow(rects, w, `triad@${w}`);
    const reqR = res.boxes['request-cost'];
    const trdR = res.boxes['trend-pulse'];
    if (w >= 920) {
      const bottomDiff = Math.abs((reqR.y + reqR.h) - (trdR.y + trdR.h));
      assert.ok(bottomDiff <= 2, `triad@${w} 并排双卡底边差必须 <= 2px，实际 ${bottomDiff}px`);
    }
  }

  // 2.3 排障模式与成本性能预设零重叠零溢出
  for (const pid of ['debug', 'cost_perf']) {
    for (const w of [364, 674, 1034, 1434, 2100]) {
      const res = computeFullPanelLayout({
        width: w,
        availHeight: 900,
        presetId: pid,
        cardsCfg: cardsCfgOf(pid),
        forceGrid: true,
        hasSubagentActivity: true
      });
      assertNoOverlapAndNoOverflow(Object.values(res.boxes), w, `${pid}@${w}`);
    }
  }

  // 2.4 断点 ±16px 滞回防抖（PAN_TEMPLATE_DEFS.L.min = 920）
  const atL = computeFullPanelLayout({ width: 1034, availHeight: 900, presetId: 'panorama', cardsCfg: cardsCfgOf('panorama'), prevTier: null, hasSubagentActivity: true });
  assert.equal(atL.tier, 'L');
  const nearDown = computeFullPanelLayout({ width: 910, availHeight: 900, presetId: 'panorama', cardsCfg: cardsCfgOf('panorama'), prevTier: 'L', hasSubagentActivity: true });
  assert.equal(nearDown.tier, 'L', '920 - 10 = 910 在 ±16px 滞回带内不应抖动回 M');
  const pastDown = computeFullPanelLayout({ width: 895, availHeight: 900, presetId: 'panorama', cardsCfg: cardsCfgOf('panorama'), prevTier: 'L', hasSubagentActivity: true });
  assert.equal(pastDown.tier, 'M', '跌破 920 - 16 = 904 后应切回 M');
  const nearUp = computeFullPanelLayout({ width: 928, availHeight: 900, presetId: 'panorama', cardsCfg: cardsCfgOf('panorama'), prevTier: 'M', hasSubagentActivity: true });
  assert.equal(nearUp.tier, 'M', '920 + 8 = 928 在 ±16px 滞回带内不应抖动升 L');
  const pastUp = computeFullPanelLayout({ width: 942, availHeight: 900, presetId: 'panorama', cardsCfg: cardsCfgOf('panorama'), prevTier: 'M', hasSubagentActivity: true });
  assert.equal(pastUp.tier, 'L', '超过 920 + 16 = 936 后应升为 L');

  // 2.5 全景预设无子代理时自动收合 agent-collab
  const noSub = computeFullPanelLayout({ width: 1434, availHeight: 900, presetId: 'panorama', cardsCfg: cardsCfgOf('panorama'), hasSubagentActivity: false });
  assert.equal(noSub.boxes['agent-collab'], undefined, '无子代理时全景模式应自动收合子代理卡片');
  assertNoOverlapAndNoOverflow(Object.values(noSub.boxes), 1434, 'panorama-noSub@1434');

  // 2.6 阿拉伯语 RTL 镜像坐标零越界零重叠
  const ltr = computeFullPanelLayout({ width: 1434, availHeight: 900, presetId: 'panorama', cardsCfg: cardsCfgOf('panorama'), hasSubagentActivity: true, isRtl: false });
  const rtl = computeFullPanelLayout({ width: 1434, availHeight: 900, presetId: 'panorama', cardsCfg: cardsCfgOf('panorama'), hasSubagentActivity: true, isRtl: true });
  assertNoOverlapAndNoOverflow(Object.values(rtl.boxes), 1434, 'panorama-rtl@1434');
  const ltrReq = ltr.boxes['request-cost'];
  const rtlReq = rtl.boxes['request-cost'];
  assert.ok(Math.abs((ltrReq.x + ltrReq.w) - (1434 - rtlReq.x)) <= 2, 'RTL 下卡片 x 坐标应镜像对称');
});

// =========================================================================
// 3. 新布局 fullPanelLayoutV1 持久化隔离，旧 sessionCockpitLayout SHA256 零改写
// =========================================================================
test('3. fullPanelLayoutV1 独立持久化往返，旧 sessionCockpitLayout SHA256 读写前后完全一致', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-fsp-persist-'));
  try {
    const legacyCockpit = {
      presetId: 'debug',
      activeCustomId: 'legacy-custom-1',
      presetOrder: ['legacy-custom-1', 'debug', 'cockpit', 'speed_cost', 'collab', 'minimal'],
      customPresets: [
        { id: 'legacy-custom-1', name: 'Old Preset', presetId: 'debug', widgets: [{ id: 'overview-kpi', visible: true, span: 12, order: 0 }] }
      ],
      widgets: [
        { id: 'overview-kpi', visible: true, span: 12, order: 0 },
        { id: 'execution-trace', visible: true, span: 6, order: 1 }
      ]
    };
    const r0 = collector.savePluginSettings({ sessionCockpitLayout: legacyCockpit }, { agDir: tmpDir });
    assert.equal(r0.ok, true);
    const beforeLegacy = collector.getPluginSettings({ agDir: tmpDir }).sessionCockpitLayout;
    const beforeHash = sha256(JSON.stringify(beforeLegacy));

    const newLayout = {
      version: 1,
      presetId: 'cust_1',
      modified: true,
      forceGrid: true,
      guideHidden: true,
      cards: [
        { id: 'overview-kpi', vis: true, span24: 24, hWeight: 0.72, customH: null },
        { id: 'request-cost', vis: true, span24: 14, hWeight: 2.2, customH: 460 },
        { id: 'trend-pulse', vis: true, span24: 10, hWeight: 2.2, customH: null },
        { id: 'execution-trace', vis: true, span24: 24, hWeight: 1.8, customH: null }
      ],
      panColShares: { XL: [1.9, 1.0, 1.0] },
      panCardH: { 'request-cost': 460 },
      customPresets: [
        {
          id: 'cust_1',
          name: 'My Four Cards',
          desc: '4 cards',
          items: [
            ['overview-kpi', 24, 0.72, null],
            ['request-cost', 14, 2.2, 460],
            ['trend-pulse', 10, 2.2, null],
            ['execution-trace', 24, 1.8, null]
          ]
        }
      ]
    };

    const r1 = collector.savePluginSettings({ fullPanelLayoutV1: newLayout }, { agDir: tmpDir });
    assert.equal(r1.ok, true);
    const loaded = collector.getPluginSettings({ agDir: tmpDir });
    assert.equal(loaded.fullPanelLayoutV1.presetId, 'cust_1');
    assert.equal(loaded.fullPanelLayoutV1.guideHidden, true);
    assert.equal(loaded.fullPanelLayoutV1.modified, true);
    assert.equal(loaded.fullPanelLayoutV1.customPresets.length, 1);
    assert.equal(loaded.fullPanelLayoutV1.customPresets[0].name, 'My Four Cards');
    assert.equal(loaded.fullPanelLayoutV1.panCardH['request-cost'], 460);

    const afterHash = sha256(JSON.stringify(loaded.sessionCockpitLayout));
    assert.equal(afterHash, beforeHash, '保存 fullPanelLayoutV1 不得修改旧 sessionCockpitLayout 一字节');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// =========================================================================
// 4. 20 种语言词典 100% 同步与 12 张卡片新短标题校验
// =========================================================================
test('4. 20 种语言词典均含 12 张卡片新短标题及全部 fsp.* 词条且占位符一致', () => {
  const expectedZhTitles = {
    'session.widget.overviewKpi': '总览',
    'session.widget.requestCost': '请求明细',
    'session.widget.trendPulse': '上下文趋势',
    'session.widget.executionTrace': '执行轨迹',
    'session.widget.tokenBreakdown': 'Token 与费用',
    'session.widget.timingSpeed': '耗时与速度',
    'session.widget.contextInspector': '上下文来源',
    'session.widget.contextEvents': '上下文事件',
    'session.widget.fileRadar': '文件',
    'session.widget.commandAudit': '命令',
    'session.widget.agentCollab': '子代理',
    'session.widget.techDrawer': '技术信息与附件'
  };
  for (const [k, zh] of Object.entries(expectedZhTitles)) {
    assert.ok(I18N_SRC.includes(`'${k}': { 'zh-CN': "${zh}"`), `i18n.js 必须更新 ${k} 为短标题 "${zh}"`);
  }

  const localeFiles = fs.readdirSync(path.join(ROOT, 'src/renderer/locales')).filter((f) => f.endsWith('.json')).sort();
  assert.equal(localeFiles.length, 18, '必须存在全部 18 个扩展语言包');
  const fspKeys = new Set();
  for (const m of I18N_SRC.matchAll(/'(fsp\.[a-zA-Z0-9_.-]+)':\s*\{/g)) fspKeys.add(m[1]);
  assert.ok(fspKeys.size >= 250, `应定义充足的 fsp.* 词条，实际 ${fspKeys.size}`);

  for (const lf of localeFiles) {
    const bundle = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/renderer/locales', lf), 'utf8'));
    for (const k of [...Object.keys(expectedZhTitles), ...fspKeys]) {
      assert.ok(typeof bundle[k] === 'string' && bundle[k].trim().length > 0, `${lf} 缺少非空键 ${k}`);
    }
  }
});

// =========================================================================
// 5. 真实 Chromium 几何、全交互闭环、RTL/浅色主题与 200 次拖拽重排性能压测
// =========================================================================
test('5. 真实 Chromium: 五档断点坐标零重叠、11px 恒定表字、12卡全屏/滚位恢复、跨图联动、搜索隐藏卡闭环与 200 次重排性能', async (t) => {
  const browserPath = findBrowserExecutable();
  if (!browserPath) {
    t.skip('未检测到本机 Chrome/Edge 可执行文件');
    return;
  }

  const fspStart = TEMPLATE_SRC.indexOf('<div id="fsp-root"');
  const fspEnd = TEMPLATE_SRC.lastIndexOf('</div>', TEMPLATE_SRC.indexOf('<div id="pane-ctx-settings"'));
  assert.ok(fspStart > 0 && fspEnd > fspStart, 'template.html 必须包含 #fsp-root 区块');
  const fspHtml = TEMPLATE_SRC.slice(fspStart, fspEnd);

  const localesDir = path.join(ROOT, 'src/renderer/locales');
  const localeBundlesObj = {};
  for (const lf of fs.readdirSync(localesDir).filter((f) => f.endsWith('.json')).sort()) {
    localeBundlesObj[lf.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(localesDir, lf), 'utf8'));
  }
  const i18nBundled = I18N_SRC.replace('/* @INSERT_PANEL_LOCALES */ {}', () => JSON.stringify(localeBundlesObj));
  const payloadJson = JSON.stringify(createSyntheticSessionPayload({ withSubagents: true, withHostContextDb: true }));

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>
  html, body { margin: 0; padding: 0; background: #181818; color: #ececef; overflow: hidden; }
  #host-wrap { width: 1434px; height: 900px; overflow: auto; }
</style>
</head>
<body>
<div id="host-wrap"></div>
<script src="/meter-core.js"></script>
<script src="/i18n.js"></script>
<script src="/full-session-panel.js"></script>
<script>
  const hostWrap = document.getElementById('host-wrap');
  const host = document.createElement('div');
  host.id = 'ag-test-host';
  host.setAttribute('data-theme', 'dark');
  host.style.display = 'block';
  host.style.width = '100%';
  host.style.minHeight = '100%';
  hostWrap.appendChild(host);
  const shadow = host.attachShadow({ mode: 'open' });
  const styleEl = document.createElement('style');
  styleEl.textContent = ${JSON.stringify(STYLES_SRC + '\n:host { display: block !important; width: 100% !important; height: auto !important; margin: 0 !important; }\n#fsp-root { width: 100%; }')};
  shadow.appendChild(styleEl);
  const wrap = document.createElement('div');
  wrap.id = 'pane-ctx-session';
  wrap.innerHTML = ${JSON.stringify(fspHtml)};
  shadow.appendChild(wrap);

  window.__fspHost = host;
  window.__fspWrap = hostWrap;
  window.__fspShadow = shadow;
  window.__fspPayload = ${payloadJson};
  window.__fspSaved = [];
  window.__fspXssTriggered = 0;
  window.__fspRevealCalls = [];
  window.__fspCtrl = window.__AGFullSessionPanel.createFullSessionPanelController({
    getShadowRoot: () => shadow,
    getHostEl: () => host,
    getPanelEl: () => hostWrap,
    t: (k, v) => t(k, v),
    getLang: () => currentPanelLanguage,
    isLightTheme: () => host.getAttribute('data-theme') === 'light',
    isRtl: () => host.getAttribute('dir') === 'rtl',
    onPersistLayout: (layout) => { window.__fspSaved.push(layout); },
    getCore: () => window.__AGContextMeterCore,
    readContextItem: async (itemId) => ({
      ok: true,
      itemId,
      name: 'AGENTS.md',
      ext: '.md',
      content: '# Rule Line 1\\n<script>window.__fspXssTriggered=1<' + '/script><img src=x onerror="window.__fspXssTriggered=2">\\nLine 3',
      truncated: false,
      totalBytes: 120,
      shownBytes: 120
    }),
    revealContextItem: async (itemId) => { window.__fspRevealCalls.push({ kind: 'inj', itemId }); return { ok: true }; },
    readSessionFile: async ({ filePath }) => ({
      ok: true,
      name: 'demo.js',
      ext: '.js',
      content: 'line1\\nline2\\nconst x = "<img src=x onerror=\\"window.__fspXssTriggered=3\\">";\\nline4\\nline5',
      truncated: false,
      totalBytes: 90,
      shownBytes: 90
    }),
    revealLocalFile: async (filePath) => { window.__fspRevealCalls.push({ kind: 'file', filePath }); return { ok: true }; }
  });
  window.__fspCtrl.mount();
  window.__fspCtrl.updateData(window.__fspPayload);
  window.__fspCtrl.layout(true);
</script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    if (req.url === '/meter-core.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(CORE_SRC);
    } else if (req.url === '/i18n.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(i18nBundled);
    } else if (req.url === '/full-session-panel.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(FSP_SRC);
    } else {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    }
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const httpPort = server.address().port;
  const debugPort = await getFreePort();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-fsp-chrome-'));
  let proc = null;
  let cdp = null;

  try {
    proc = spawn(browserPath, [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${userDataDir}`,
      '--window-size=2560,1440',
      `http://127.0.0.1:${httpPort}/`
    ], { stdio: 'ignore', windowsHide: true });

    const targets = await waitForJson(`http://127.0.0.1:${debugPort}/json/list`, 12000);
    const pageTarget = targets.find((item) => item.type === 'page' && item.webSocketDebuggerUrl);
    assert.ok(pageTarget, '必须发现 Headless 页面 CDP 目标');

    cdp = new SimpleCdp(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 2560, height: 1440, deviceScaleFactor: 1, mobile: false });

    for (let attempt = 0; attempt < 40; attempt++) {
      try {
        const ready = await cdp.eval(`Boolean(window.__fspCtrl && window.__fspShadow && window.__fspShadow.querySelectorAll('#fsp-grid .fsp-card').length > 0)`);
        if (ready) break;
      } catch (e) {
        if (!/Execution context was destroyed/i.test(String(e && e.message))) throw e;
      }
      await new Promise((r) => setTimeout(r, 100));
    }

    // 5.1 五档断点与 2560x1440 真实 DOM 几何采集 + 表格 11px 恒定字号校验（含 debug / cost_perf 预设）
    const geomReport = await cdp.eval(`(() => {
      const report = { panorama: {}, triad: {}, debug2560: null, costPerf2560: null, tableFonts: [] };
      const sampleWidths = [364, 674, 1034, 1434, 2100, 2560];
      const measure = () => {
        const grid = window.__fspShadow.getElementById('fsp-grid');
        const gr = grid.getBoundingClientRect();
        const cards = [...grid.querySelectorAll('.fsp-card')].filter((el) => getComputedStyle(el).display !== 'none').map((el) => {
          const r = el.getBoundingClientRect();
          return {
            id: el.getAttribute('data-fsp-id'),
            x: Math.round(r.left - gr.left),
            y: Math.round(r.top - gr.top),
            w: Math.round(r.width),
            h: Math.round(r.height)
          };
        });
        const tds = [...grid.querySelectorAll('table td')].slice(0, 12);
        const fonts = tds.map((td) => getComputedStyle(td).fontSize);
        return { gridW: Math.round(gr.width), tier: window.__fspCtrl.getState().tier, cards, fonts };
      };
      window.__fspCtrl.loadPreset('panorama');
      for (const w of sampleWidths) {
        window.__fspWrap.style.width = w + 'px';
        window.__fspWrap.style.height = (w === 2560 ? 1440 : 900) + 'px';
        window.__fspCtrl.layout(true);
        const m = measure();
        report.panorama[w] = m;
        report.tableFonts.push(...m.fonts);
      }
      window.__fspCtrl.loadPreset('triad');
      for (const w of [674, 1034, 1434, 2100, 2560]) {
        window.__fspWrap.style.width = w + 'px';
        window.__fspWrap.style.height = (w === 2560 ? 1440 : 900) + 'px';
        window.__fspCtrl.layout(true);
        report.triad[w] = measure();
      }
      window.__fspWrap.style.width = '2560px';
      window.__fspWrap.style.height = '1440px';
      window.__fspCtrl.loadPreset('debug');
      window.__fspCtrl.layout(true);
      report.debug2560 = measure();
      report.tableFonts.push(...report.debug2560.fonts);
      window.__fspCtrl.loadPreset('cost_perf');
      window.__fspCtrl.layout(true);
      report.costPerf2560 = measure();
      report.tableFonts.push(...report.costPerf2560.fonts);
      return report;
    })()`);

    assertNoOverlapAndNoOverflow(geomReport.debug2560.cards, geomReport.debug2560.gridW, 'Chromium-debug@2560');
    assertNoOverlapAndNoOverflow(geomReport.costPerf2560.cards, geomReport.costPerf2560.gridW, 'Chromium-cost_perf@2560');

    for (const [wStr, m] of Object.entries(geomReport.panorama)) {
      assert.equal(m.cards.length, 12, `Chromium panorama@${wStr} 必须渲染 12 张卡`);
      assertNoOverlapAndNoOverflow(m.cards, m.gridW, `Chromium-panorama@${wStr}`);
    }
    for (const [wStr, m] of Object.entries(geomReport.triad)) {
      assert.equal(m.cards.length, 3, `Chromium triad@${wStr} 必须渲染 3 张卡`);
      assertNoOverlapAndNoOverflow(m.cards, m.gridW, `Chromium-triad@${wStr}`);
      if (Number(wStr) >= 920) {
        const reqC = m.cards.find((c) => c.id === 'request-cost');
        const trdC = m.cards.find((c) => c.id === 'trend-pulse');
        const diff = Math.abs((reqC.y + reqC.h) - (trdC.y + trdC.h));
        assert.ok(diff <= 2, `Chromium triad@${wStr} 底边差必须 <= 2px，实际 ${diff}px`);
      }
    }
    assert.ok(geomReport.tableFonts.length > 0, '必须检测到至少 1 个表格单元格');
    for (const fz of geomReport.tableFonts) {
      assert.equal(fz, '11px', `表格字号在全宽度档位必须恒定 11px，实际 ${fz}`);
    }

    // 5.2 全部 12 张卡片逐一切换单卡全屏与 Esc 退出恢复滚位
    const fsRes = await cdp.eval(`(() => {
      window.__fspWrap.style.width = '1434px';
      window.__fspWrap.style.height = '900px';
      window.__fspCtrl.loadPreset('panorama');
      window.__fspCtrl.layout(true);
      const ids = window.__AGFullSessionPanel.FULL_PANEL_CARD_META.map((c) => c.id);
      const results = [];
      for (const id of ids) {
        window.__fspWrap.scrollTop = 180;
        window.__fspCtrl.setFullscreen(id);
        const inFs = window.__fspCtrl.getState().fsId;
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        const outFs = window.__fspCtrl.getState().fsId;
        results.push({ id, inFs, outFs, restoredScroll: window.__fspWrap.scrollTop });
      }
      return results;
    })()`);
    assert.equal(fsRes.length, 12);
    for (const r of fsRes) {
      assert.equal(r.inFs, r.id, `进入 ${r.id} 单卡全屏失败`);
      assert.equal(r.outFs, null, `按 Esc 退出 ${r.id} 全屏失败`);
    }

    // 5.3 跨图拖选联动 + _brush 归属校验 + 搜索隐藏卡片抽屉提示条一键展开 + 排序 + H 键重点强调 + RTL/浅色
    const interactRes = await cdp.eval(`(async () => {
      const sh = window.__fspShadow;
      const waitFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      window.__fspCtrl.loadPreset('panorama');
      window.__fspCtrl.layout(true);
      await waitFrame();

      // 校验 _brush 归属：总览 0,1,2,3,4,6 允许拖选，5,7,8,9,10,11 禁止；timing-speed 支持单选与范围拖选
      const ovCanvases = [...sh.querySelectorAll('[data-fsp-id="overview-kpi"] canvas[data-fsp-kidx]')];
      const ovBrushMap = {};
      for (const c of ovCanvases) {
        ovBrushMap[c.getAttribute('data-fsp-kidx')] = Boolean(c._brush);
      }
      const timingCanvases = [...sh.querySelectorAll('[data-fsp-id="timing-speed"] canvas')];
      const timingAnyBrush = timingCanvases.some((c) => Boolean(c._brush));

      // 跨图联动：设置区间 R2..R6，校验总览/请求明细同源重算一致
      window.__fspCtrl.applyAction('range:2-6');
      const linkedState = window.__fspCtrl.getState();

      // 切换 H 键重点强调
      const spBefore = window.__fspCtrl.getState().spotlight;
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true }));
      const spAfter = window.__fspCtrl.getState().spotlight;

      // 切到核心三视图（隐藏 command-audit），搜索命令条目检查隐藏卡片提示条并一键展开
      const errs = [];
      window.addEventListener('error', (ev) => errs.push(String(ev.error?.stack || ev.message || ev)));
      const clearBtn = sh.querySelector('#fsp-fb [data-fsp-fb="root"]');
      if (clearBtn) clearBtn.click();
      window.__fspCtrl.loadPreset('triad');
      window.__fspCtrl.layout(true);
      const qInput = sh.getElementById('fsp-q');
      qInput.focus();
      qInput.value = 'check-clean';
      qInput.dispatchEvent(new Event('input', { bubbles: true }));
      const hitBtn = sh.querySelector('#fsp-qpop [data-fsp-qi]');
      const hitQiVal = hitBtn ? hitBtn.getAttribute('data-fsp-qi') : null;
      if (hitBtn) hitBtn.click();
      const hiddenTipEl = sh.querySelector('#fsp-drawer .fsp-hcard-tip');
      const hasHiddenTip = Boolean(hiddenTipEl);
      const debugDrawer = {
        errs,
        hitQiVal,
        qpopClass: sh.getElementById('fsp-qpop')?.className,
        drawerOpen: window.__fspCtrl.getState().drawerOpen,
        chain: window.__fspCtrl.getState().chain,
        winScope: window.__fspCtrl.getState().winScope,
        cardsVis: window.__fspCtrl.getState().cardsCfg.filter((c) => c.vis).map((c) => c.id),
        dbLen: (sh.querySelector('#fsp-drawer .fsp-db')?.innerHTML || '').length
      };
      const expandBtn = sh.querySelector('#fsp-drawer [data-fsp-showcard]');
      const expandedCardId = expandBtn ? expandBtn.getAttribute('data-fsp-showcard') : null;
      if (expandBtn) expandBtn.click();
      const cardsAfterExpand = window.__fspCtrl.getState().cardsCfg.filter((c) => c.vis).map((c) => c.id);

      // 表头排序测试
      const sortTh = sh.querySelector('[data-fsp-id="request-cost"] th[data-fsp-sort]');
      let sortPillShown = false;
      if (sortTh) {
        sortTh.click();
        sortPillShown = Boolean(sh.querySelector('#fsp-fb .fsp-spill'));
      }

      // 浅色主题 + 阿拉伯语 RTL 渲染切换
      window.__fspHost.setAttribute('data-theme', 'light');
      window.__fspHost.setAttribute('dir', 'rtl');
      currentPanelLanguage = 'ar';
      window.__fspCtrl.refreshI18nAndTheme();
      const arDir = getComputedStyle(sh.getElementById('fsp-root')).direction;
      const arTitle = sh.querySelector('[data-fsp-id="overview-kpi"] .fsp-t')?.textContent || '';
      // 还原深色与中文
      window.__fspHost.setAttribute('data-theme', 'dark');
      window.__fspHost.removeAttribute('dir');
      currentPanelLanguage = 'zh-CN';
      window.__fspCtrl.refreshI18nAndTheme();

      return {
        ovBrushMap,
        timingAnyBrush,
        linkedReqCount: linkedState.scopedStats.reqCount,
        linkedBounds: linkedState.bounds,
        spBefore,
        spAfter,
        hasHiddenTip,
        debugDrawer,
        expandedCardId,
        cardsAfterExpand,
        sortPillShown,
        arDir,
        arTitle
      };
    })()`);

    for (const idx of [0, 1, 2, 3, 4, 6]) {
      if (Object.prototype.hasOwnProperty.call(interactRes.ovBrushMap, String(idx))) {
        assert.equal(interactRes.ovBrushMap[String(idx)], true, `总览 KPI 索引 ${idx} 应支持拖选`);
      }
    }
    for (const idx of [5, 7, 8, 9, 10, 11]) {
      if (Object.prototype.hasOwnProperty.call(interactRes.ovBrushMap, String(idx))) {
        assert.equal(interactRes.ovBrushMap[String(idx)], false, `总览 KPI 索引 ${idx} 必须 _brush === null`);
      }
    }
    assert.equal(interactRes.timingAnyBrush, true, '耗时与速度卡 Canvas 应支持单选与划定范围框选');
    assert.equal(interactRes.linkedReqCount, 5, 'R2–R6 区间必须联动 5 笔请求');
    assert.notEqual(interactRes.spBefore, interactRes.spAfter, '按 H 键必须切换重点强调态');
    assert.equal(interactRes.hasHiddenTip, true, `3 卡预设搜隐藏卡片条目打开抽屉必须显示隐藏卡片提示条: ${JSON.stringify(interactRes.debugDrawer)}`);
    assert.ok(interactRes.cardsAfterExpand.includes(interactRes.expandedCardId), '点击提示条一键展开后该卡片必须出现在面板中');
    assert.equal(interactRes.sortPillShown, true, '点击表头必须激活排序底条胶囊');
    assert.equal(interactRes.arDir, 'rtl', '阿拉伯语下 #fsp-root 必须切换为 RTL');

    // 5.5 副卡八卡五级规格、6 类画布拖选、20 类抽屉深钻与 4 项视觉微瑕回归验证
    const secondaryRes = await cdp.eval(`(async () => {
      const sh = window.__fspShadow;
      const waitFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      window.__fspWrap.style.width = '1434px';
      window.__fspWrap.style.height = '900px';
      window.__fspCtrl.loadPreset('panorama');
      window.__fspCtrl.layout(true);
      await waitFrame();

      const dragCanvas = async (cv) => {
        const r = cv.getBoundingClientRect();
        const x1 = r.left + r.width * 0.25;
        const x2 = r.left + r.width * 0.72;
        const y = r.top + r.height * 0.5;
        cv.dispatchEvent(new MouseEvent('mousedown', { clientX: x1, clientY: y, button: 0, bubbles: true, composed: true }));
        window.dispatchEvent(new MouseEvent('mousemove', { clientX: x2, clientY: y, bubbles: true }));
        window.dispatchEvent(new MouseEvent('mouseup', { clientX: x2, clientY: y, bubbles: true }));
        await waitFrame();
        return { winScope: window.__fspCtrl.getState().winScope, bounds: window.__fspCtrl.getState().bounds };
      };

      // 先清空筛选与抽屉，保证 1434px 完整净宽验证 8 张副卡 FS 规格与专属画布
      const resetBeforeFs = sh.querySelector('#fsp-fb [data-fsp-fb="root"]');
      if (resetBeforeFs) resetBeforeFs.click();
      await waitFrame();
      const fsCheck = {};
      const secIds = ['token-breakdown', 'timing-speed', 'context-inspector', 'context-events', 'file-radar', 'command-audit', 'agent-collab', 'tech-drawer'];
      for (const cid of secIds) {
        window.__fspCtrl.setFullscreen(cid);
        await waitFrame();
        const card = sh.querySelector('[data-fsp-id="' + cid + '"]');
        const canvases = [...card.querySelectorAll('canvas[data-fsp-v]')].map((c) => ({
          v: c.getAttribute('data-fsp-v'),
          brushKind: c._brush ? c._brush.kind : null
        }));
        const hasSplit3 = Boolean(card.querySelector('.fsp-split3'));
        const hasSplit2 = Boolean(card.querySelector('.fsp-split2'));
        const histRows = cid === 'timing-speed' ? card.querySelectorAll('[data-fsp-sort^="time_hist:"]').length && card.querySelectorAll('.fsp-split2 .fsp-pane:last-child tbody tr').length : 0;
        const evLeftRows = cid === 'context-events' ? card.querySelectorAll('.fsp-split2 .fsp-pane:first-child tbody tr').length : 0;
        const evRightSum = cid === 'context-events'
          ? [...card.querySelectorAll('.fsp-split2 .fsp-pane:last-child tbody tr')].reduce((acc, tr) => acc + (parseInt(tr.children[1]?.textContent || '0', 10) || 0), 0)
          : 0;
        const agReqSum = cid === 'agent-collab'
          ? [...card.querySelectorAll('table.fsp-ag tbody tr')].reduce((acc, tr) => acc + (parseInt(tr.children[3]?.textContent || '0', 10) || 0), 0)
          : 0;
        const overflowX = card.scrollWidth - card.clientWidth;
        fsCheck[cid] = { canvases, hasSplit3, hasSplit2, histRows, evLeftRows, evRightSum, agReqSum, overflowX };
      }
      window.__fspCtrl.setFullscreen(null);
      await waitFrame();

      // 6 类画布真实鼠标拖选验证（scope, evline, ticks, fmatrix, memmap）
      const brushResults = {};
      for (const [cid, cvKey] of [['token-breakdown', 'scope'], ['context-events', 'evline'], ['command-audit', 'ticks'], ['file-radar', 'fmatrix'], ['context-inspector', 'memmap']]) {
        window.__fspCtrl.setFullscreen(cid);
        await waitFrame();
        const cv = sh.querySelector('[data-fsp-id="' + cid + '"] canvas[data-fsp-v="' + cvKey + '"]');
        brushResults[cvKey] = cv ? await dragCanvas(cv) : null;
      }
      window.__fspCtrl.setFullscreen(null);
      await waitFrame();

      // 20 类详情抽屉深钻零报错渲染检查
      const drawerNodes = [
        'req:2', 'step:12', 'prompt:P1', 'file:full-session-panel.js', 'cmd:npm run build:renderer',
        'prog:npm', 'tool:edit_file', 'flag:failed', 'model:Gemini 2.5 Pro', 'agent:researcher',
        'ev:compaction', 'tok:cache', 'phase:ttft', 'cat:files', 'mrange:0-64',
        'fset:full-session-panel.js,meter-core.js', 'range:2-6', 'trange:-240,0', 'srange:3-25', 'q:panel'
      ];
      const drawerCheck = {};
      for (const act of drawerNodes) {
        window.__fspCtrl.applyAction(act, { openDrawer: true });
        await waitFrame();
        const db = sh.querySelector('#fsp-drawer .fsp-db');
        drawerCheck[act.split(':')[0]] = {
          len: (db?.innerHTML || '').length,
          hasTitle: Boolean(db?.querySelector('.fsp-dt'))
        };
      }
      const rootBtn = sh.querySelector('#fsp-fb [data-fsp-fb="root"]');
      if (rootBtn) rootBtn.click();
      await waitFrame();

      // 4 项视觉微瑕回归检测
      const spotBtnText = sh.querySelector('#fsp-fb .fsp-spotbtn')?.textContent || '';
      window.__fspCtrl.setFullscreen('overview-kpi');
      await waitFrame();
      const emEls = [...sh.querySelectorAll('[data-fsp-id="overview-kpi"] .fsp-k em')];
      const emWhiteSpaces = emEls.map((el) => getComputedStyle(el).whiteSpace);
      window.__fspCtrl.setFullscreen(null);

      // 阿拉伯语动态左轴留白测量
      window.__fspHost.setAttribute('dir', 'rtl');
      currentPanelLanguage = 'ar';
      window.__fspCtrl.refreshI18nAndTheme();
      await waitFrame();
      const trendCv = sh.querySelector('[data-fsp-id="trend-pulse"] canvas[data-fsp-v="trend"]');
      let arAxisLeft = 0;
      let arTtftWidth = 0;
      if (trendCv) {
        arAxisLeft = trendCv._axisLeft || 0;
        const c2 = trendCv.getContext('2d');
        c2.font = '10px "Cascadia Mono", Consolas, monospace';
        arTtftWidth = Number(c2.measureText(t('fsp.col.ttft')).width.toFixed(1));
      }
      window.__fspHost.removeAttribute('dir');
      currentPanelLanguage = 'zh-CN';
      window.__fspCtrl.refreshI18nAndTheme();
      await waitFrame();

      return { fsCheck, brushResults, drawerCheck, spotBtnText, emWhiteSpaces, arAxisLeft, arTtftWidth };
    })()`);

    // 断言 8 张副卡 FS 规格与闭合关系
    assert.equal(secondaryRes.fsCheck['token-breakdown'].hasSplit3, true, 'token-breakdown FS 宽屏应展开 3 栏');
    assert.equal(secondaryRes.fsCheck['token-breakdown'].canvases[0].v, 'scope');
    assert.equal(secondaryRes.fsCheck['token-breakdown'].canvases[0].brushKind, 'time');

    const timeCanvases = secondaryRes.fsCheck['timing-speed'].canvases;
    assert.ok(timeCanvases.some((c) => c.v === 'wfall') && timeCanvases.some((c) => c.v === 'spdist'), 'timing-speed FS 必须同时渲染 wfall 和 spdist');
    const wfallCvMeta = timeCanvases.find((c) => c.v === 'wfall');
    const spdistCvMeta = timeCanvases.find((c) => c.v === 'spdist');
    assert.equal(wfallCvMeta.brushKind, 'wfallRows', 'timing-speed 的 wfall 画布应提供纵向多行范围框选');
    assert.equal(spdistCvMeta.brushKind, 'spdist', 'timing-speed 的 spdist 画布应提供右侧速度曲线范围框选');
    assert.equal(secondaryRes.fsCheck['timing-speed'].histRows, 14, 'timing-speed FS 必须保留全部 14 行历史请求日志');

    assert.equal(secondaryRes.fsCheck['context-inspector'].hasSplit3, true, 'context-inspector FS 宽屏应展开 3 栏');
    assert.equal(secondaryRes.fsCheck['context-inspector'].canvases[0].v, 'memmap');
    assert.equal(secondaryRes.fsCheck['context-events'].hasSplit2, true, 'context-events FS 应展开左右 2 栏');
    assert.equal(secondaryRes.fsCheck['context-events'].evLeftRows, secondaryRes.fsCheck['context-events'].evRightSum, 'context-events 左右双栏事件总数必须严格相等');
    assert.equal(secondaryRes.fsCheck['file-radar'].hasSplit2, true);
    assert.equal(secondaryRes.fsCheck['command-audit'].hasSplit2, true);
    assert.equal(secondaryRes.fsCheck['agent-collab'].agReqSum, 14, 'agent-collab 各代理请求数之和必须等于总请求数 14');
    assert.ok(secondaryRes.fsCheck['agent-collab'].canvases.some((c) => c.v === 'agmulti'), 'agent-collab FS 必须渲染 agmulti 多轨并发波形');
    assert.equal(secondaryRes.fsCheck['tech-drawer'].hasSplit3, true, 'tech-drawer FS 宽屏应展开 3 栏');
    assert.ok(secondaryRes.fsCheck['tech-drawer'].canvases.some((c) => c.v === 'ipclat'), 'tech-drawer FS 必须渲染 ipclat 采集延迟波形');

    for (const [cid, info] of Object.entries(secondaryRes.fsCheck)) {
      assert.ok(info.overflowX <= 1, `${cid} FS 模式下不允许横向溢出，实际 ${info.overflowX}px`);
    }

    // 断言 5 类副卡画布拖选全部生效
    assert.equal(secondaryRes.brushResults.scope.winScope.k, 'trange');
    assert.equal(secondaryRes.brushResults.evline.winScope.k, 'srange');
    assert.equal(secondaryRes.brushResults.ticks.winScope.k, 'srange');
    assert.equal(secondaryRes.brushResults.fmatrix.winScope.k, 'fset');
    assert.equal(secondaryRes.brushResults.memmap.winScope.k, 'mrange');
    assert.ok(secondaryRes.brushResults.evline.bounds && secondaryRes.brushResults.evline.bounds.sMin != null, 'evline 拖选必须产出 M.bounds.sMin/sMax');
    assert.ok(secondaryRes.brushResults.ticks.bounds && secondaryRes.brushResults.ticks.bounds.sMin != null, 'ticks 拖选必须产出 M.bounds.sMin/sMax');

    // 断言 20 类详情抽屉全部正常渲染
    assert.equal(Object.keys(secondaryRes.drawerCheck).length, 20);
    for (const [k, info] of Object.entries(secondaryRes.drawerCheck)) {
      assert.equal(info.hasTitle, true, `抽屉节点 ${k} 必须渲染标题块`);
      assert.ok(info.len > 60, `抽屉节点 ${k} 必须渲染有效内容`);
    }

    // 断言 4 项微瑕回归
    assert.ok(secondaryRes.spotBtnText.includes('✦'), '重点强调按钮必须包含 ✦ 前缀');
    assert.ok(secondaryRes.emWhiteSpaces.length > 0 && secondaryRes.emWhiteSpaces.every((ws) => ws === 'nowrap'), '总览 XL/FS 第三行 em 必须单行防折行');
    assert.ok(secondaryRes.arAxisLeft > secondaryRes.arTtftWidth, `阿语动态左轴 x0 (${secondaryRes.arAxisLeft}px) 必须大于阿语左轴标签宽度 (${secondaryRes.arTtftWidth}px)`);

    // 5.3.5 宽屏搜索框占位符完整显示、cost_perf 下 timing-speed 双图双表、以及抽屉原地源码预览防 XSS
    const previewAndGeomRes = await cdp.eval(`(async () => {
      currentPanelLanguage = 'zh-CN';
      window.__fspHost.removeAttribute('dir');
      window.__fspWrap.style.width = '2560px';
      window.__fspWrap.style.height = '1440px';
      window.__fspCtrl.loadPreset('cost_perf');
      window.__fspCtrl.layout(true);
      const tsCard = window.__fspShadow.querySelector('.fsp-card[data-fsp-id="timing-speed"]');
      const hasWfall = Boolean(tsCard && tsCard.querySelector('canvas[data-fsp-v="wfall"]'));
      const hasSpdist = Boolean(tsCard && tsCard.querySelector('canvas[data-fsp-v="spdist"]'));
      const hasTimeHist = Boolean(tsCard && tsCard.querySelector('[data-fsp-sort^="time_hist:"]'));

      window.__fspWrap.style.width = '1434px';
      window.__fspCtrl.loadPreset('panorama');
      window.__fspCtrl.layout(true);
      const qInp = window.__fspShadow.getElementById('fsp-q');
      const qCanvas = document.createElement('canvas').getContext('2d');
      qCanvas.font = getComputedStyle(qInp).font;
      const phWidth = Math.ceil(qCanvas.measureText(qInp.placeholder).width);
      const qClientW = qInp.clientWidth;

      window.__fspCtrl.openInjectedItemPreview({ itemId: 'ctxfile_1111222233334444', name: 'AGENTS.md', kind: 'rule', scope: 'user', tokens: 320 });
      await new Promise((r) => setTimeout(r, 80));
      const injLines = window.__fspShadow.querySelectorAll('#fsp-drawer [data-testid="fsp-codeview-lines"] .fsp-cv-line');
      const injScripts = window.__fspShadow.querySelectorAll('#fsp-drawer script, #fsp-drawer img');
      const injLine2 = injLines[1] ? injLines[1].textContent : '';

      return {
        hasWfall,
        hasSpdist,
        hasTimeHist,
        phWidth,
        qClientW,
        placeholder: qInp.placeholder,
        injLineCount: injLines.length,
        injScriptCount: injScripts.length,
        injLine2,
        xssHit: window.__fspXssTriggered
      };
    })()`);

    assert.equal(previewAndGeomRes.hasWfall, true, 'cost_perf@2560 下 timing-speed 必须渲染 wfall');
    assert.equal(previewAndGeomRes.hasSpdist, true, 'cost_perf@2560 下 timing-speed 必须渲染 spdist');
    assert.equal(previewAndGeomRes.hasTimeHist, true, 'cost_perf@2560 下 timing-speed 必须渲染 time_hist');
    assert.ok(previewAndGeomRes.qClientW >= previewAndGeomRes.phWidth, `宽屏搜索框宽度(${previewAndGeomRes.qClientW}px) 必须容纳完整占位符(${previewAndGeomRes.phWidth}px: ${previewAndGeomRes.placeholder})`);
    assert.equal(previewAndGeomRes.injLineCount, 3, '抽屉原地源码预览必须渲染 3 行内容');
    assert.equal(previewAndGeomRes.injScriptCount, 0, '抽屉预览绝不可解析 HTML 为 script/img 节点');
    assert.match(previewAndGeomRes.injLine2, /<script>/, '原始标签必须以纯文本展示');
    assert.equal(previewAndGeomRes.xssHit, 0, '恶意 XSS 负载必须零执行');

    // 5.4 连续 200 次面板宽度拖拽重排性能压测
    const perfRes = await cdp.eval(`(() => {
      window.__fspCtrl.loadPreset('panorama');
      window.__fspCtrl.layout(true);
      const samples = [];
      const beforeRebuilds = window.__fspCtrl.getState().listRebuildCount || 0;
      for (let i = 0; i < 200; i++) {
        const w = 360 + Math.round((Math.sin(i * 0.14) * 0.5 + 0.5) * 1840);
        window.__fspWrap.style.width = w + 'px';
        const t0 = performance.now();
        window.__fspCtrl.layout(false);
        const dt = performance.now() - t0;
        samples.push(dt);
      }
      const afterRebuilds = window.__fspCtrl.getState().listRebuildCount || 0;
      const sorted = [...samples].sort((a, b) => a - b);
      return {
        count: samples.length,
        p50: Number(sorted[Math.floor(sorted.length * 0.5)].toFixed(3)),
        p95: Number(sorted[Math.floor(sorted.length * 0.95)].toFixed(3)),
        max: Number(sorted[sorted.length - 1].toFixed(3)),
        rebuildDelta: afterRebuilds - beforeRebuilds
      };
    })()`);

    assert.equal(perfRes.count, 200);
    assert.ok(perfRes.p95 < 120, `200 次连续宽度重排 P95 耗时过高: ${perfRes.p95}ms`);
    if (process.env.AG_FSP_DUMP_REPORT === '1') {
      console.log('FSP_BROWSER_REPORT_JSON:' + JSON.stringify({
        perf: perfRes,
        arAxisLeft: secondaryRes.arAxisLeft,
        arTtftWidth: secondaryRes.arTtftWidth,
        spotBtnText: secondaryRes.spotBtnText,
        fsCheck: secondaryRes.fsCheck,
        brushResults: secondaryRes.brushResults,
        debug2560: geomReport.debug2560,
        costPerf2560: geomReport.costPerf2560,
        panoramaCoords: Object.fromEntries(Object.entries(geomReport.panorama).map(([k, v]) => [k, { tier: v.tier, gridW: v.gridW, cards: v.cards }])),
        triadCoords: Object.fromEntries(Object.entries(geomReport.triad).map(([k, v]) => [k, { tier: v.tier, gridW: v.gridW, cards: v.cards }]))
      }));
    }
  } finally {
    if (cdp) cdp.close();
    if (proc) {
      try { proc.kill(); } catch { }
    }
    try { server.close(); } catch { }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
});

// =========================================================================
// 6. 双模式并排预览引导、持久化独立触发、对称切换与上下文多来源 itemId 关联
// =========================================================================
test('6. 双模式并排视觉预览引导持久化、重复唤起、对称模式互切按钮与多来源 injectedItems 独立 itemId', (t) => {
  const compactPane = require('../src/renderer/compact-right-pane');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-dual-showcase-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  // 6.1 旧版 compactModeToggleGuideSeen=true 时，新版 dualModeShowcaseV1017Seen 仍独立默认为 false，确认后持久化为 true
  collector.savePluginSettings({ compactModeToggleGuideSeen: true }, { agDir: tmpDir });
  const before = collector.getPluginSettings({ agDir: tmpDir });
  assert.equal(before.compactModeToggleGuideSeen, true);
  assert.equal(before.dualModeShowcaseV1017Seen, false);

  collector.savePluginSettings({ dualModeShowcaseV1017Seen: true }, { agDir: tmpDir });
  const after = collector.getPluginSettings({ agDir: tmpDir });
  assert.equal(after.dualModeShowcaseV1017Seen, true);

  // 6.2 双模式并排预览引导控制器渲染、选择模式与 forceOpen 重复唤起
  const makeFakeEl = (tag) => {
    const attrs = new Map();
    const listeners = new Map();
    const classes = new Set();
    const el = {
      tagName: String(tag).toUpperCase(),
      id: '',
      className: '',
      textContent: '',
      title: '',
      type: '',
      isConnected: true,
      children: [],
      childNodes: [],
      style: {},
      classList: {
        add: (...cs) => cs.forEach((c) => classes.add(c)),
        contains: (c) => classes.has(c)
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
      appendChild: (ch) => { el.childNodes.push(ch); if (ch && ch.tagName) el.children.push(ch); return ch; },
      replaceChildren: (...kids) => { el.children = []; el.childNodes = []; kids.forEach((k) => el.appendChild(k)); },
      remove: () => { el.isConnected = false; },
      addEventListener: (tp, fn) => { if (!listeners.has(tp)) listeners.set(tp, []); listeners.get(tp).push(fn); },
      removeEventListener: (tp, fn) => { if (listeners.has(tp)) listeners.set(tp, listeners.get(tp).filter((x) => x !== fn)); },
      dispatchEvent: (ev) => { for (const fn of (listeners.get(ev.type) || [])) fn(ev); },
      get childElementCount() { return el.children.length; }
    };
    return el;
  };
  const allCreated = [];
  const fakeDoc = {
    head: makeFakeEl('head'),
    body: makeFakeEl('body'),
    createElement: (tag) => { const n = makeFakeEl(tag); allCreated.push(n); return n; },
    createElementNS: (_ns, tag) => { const n = makeFakeEl(tag); allCreated.push(n); return n; },
    getElementById: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
    removeEventListener: () => {}
  };

  const chosenModes = [];
  const dismissReasons = [];
  const showcase = compactPane.createDualModeShowcaseController({
    document: fakeDoc,
    onChooseMode: (m) => chosenModes.push(m),
    onDismiss: (r) => dismissReasons.push(r)
  });

  const r1 = showcase.sync({ shouldShow: true, displayMode: 'compact', lang: 'ar', theme: 'light' });
  assert.equal(r1.visible, true);
  assert.equal(showcase.isVisible(), true);
  const overlay = allCreated.find((n) => n.getAttribute('data-testid') === 'ag-dual-mode-showcase');
  assert.ok(overlay);
  assert.equal(overlay.getAttribute('dir'), 'rtl');
  assert.equal(overlay.getAttribute('data-theme'), 'light');

  const btnFull = allCreated.find((n) => n.getAttribute('data-testid') === 'ag-dual-mode-choose-full');
  assert.ok(btnFull);
  btnFull.dispatchEvent({ type: 'click', stopPropagation: () => {} });
  assert.deepEqual(chosenModes, ['full']);
  assert.equal(showcase.isVisible(), false);

  // 设置页重复唤起
  const r2 = showcase.open({ force: true, displayMode: 'full', lang: 'zh-CN', theme: 'dark' });
  assert.equal(r2.visible, true);
  const btnCompact = [...allCreated].reverse().find((n) => n.getAttribute('data-testid') === 'ag-dual-mode-choose-compact');
  assert.ok(btnCompact);
  btnCompact.dispatchEvent({ type: 'click', stopPropagation: () => {} });
  assert.deepEqual(chosenModes, ['full', 'compact']);

  // 6.3 校验模板与原生设置页对称按钮及多来源同名注入项独立 itemId
  assert.match(TEMPLATE_SRC, /id="btn-panel-switch-compact"/);
  assert.match(TEMPLATE_SRC, /id="panel-display-mode-segmented"/);
  assert.match(TEMPLATE_SRC, /id="btn-open-dual-mode-showcase"/);
  const ctxSettingsSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/context-settings-ui.js'), 'utf8');
  assert.match(ctxSettingsSrc, /data-testid="ag-ns-open-dual-mode-showcase"/);
  const compactSrc = fs.readFileSync(path.join(ROOT, 'src/renderer/compact-right-pane.js'), 'utf8');
  assert.doesNotMatch(compactSrc, /ag-compact-header-switch-full/);
  assert.doesNotMatch(compactSrc, /data-testid', 'ag-compact-switch-full'/);
  assert.match(compactSrc, /OVERVIEW_MODE_TOGGLE_ID = 'ag-overview-mode-toggle-btn'/);
  assert.match(compactSrc, /ag-compact-topbar-switch-full/);

  const ledger = core.buildFullSessionLedger({
    ...createSyntheticSessionPayload(),
    contextInventory: {
      memoryFiles: [
        { itemId: 'ctxfile_aaaa1111bbbb2222', name: 'AGENTS.md', scope: 'user', estimatedTokens: 120 },
        { itemId: 'ctxfile_cccc3333dddd4444', name: 'AGENTS.md', scope: 'plugin:demo', estimatedTokens: 180 }
      ],
      skills: [{ itemId: 'ctxfile_eeee5555ffff6666', name: 'frontend-design', scope: 'agents', estimatedTokens: 240 }],
      mcpInstructions: [],
      mcpTools: []
    }
  });
  const agentsItems = ledger.contextStructure.injectedItems.filter((x) => x.name === 'AGENTS.md');
  assert.equal(agentsItems.length, 2, '同名多来源 AGENTS.md 必须保留独立条目');
  assert.notEqual(agentsItems[0].itemId, agentsItems[1].itemId);
  assert.equal(agentsItems[0].path, undefined, '注入项不得包含明文绝对路径');
});

// =========================================================================
// 7. 全场景几何越界压测：五档宽度定制弹窗局部坐标夹紧、方形磁贴、双端拖拽、预设自由删复、窄屏防截断与双频动态休眠
// =========================================================================
test('7. 全场景真实 Chromium: 五档面板宽度定制面板零越界、方形点亮磁贴、双端拖拽排序、预设自由删复与动态休眠', { timeout: 60000 }, async (t) => {
  const browserPath = findBrowserExecutable();
  if (!browserPath) {
    t.skip('未检测到本机 Chrome/Edge 可执行文件');
    return;
  }

  const fspStart = TEMPLATE_SRC.indexOf('<div id="fsp-root"');
  const fspEnd = TEMPLATE_SRC.lastIndexOf('</div>', TEMPLATE_SRC.indexOf('<div id="pane-ctx-settings"'));
  assert.ok(fspStart > 0 && fspEnd > fspStart, 'template.html 必须包含 #fsp-root 区块');
  const fspHtml = TEMPLATE_SRC.slice(fspStart, fspEnd);

  const localesDir = path.join(ROOT, 'src/renderer/locales');
  const localeBundlesObj = {};
  for (const lf of fs.readdirSync(localesDir).filter((f) => f.endsWith('.json')).sort()) {
    localeBundlesObj[lf.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(localesDir, lf), 'utf8'));
  }
  const i18nBundled = I18N_SRC.replace('/* @INSERT_PANEL_LOCALES */ {}', () => JSON.stringify(localeBundlesObj));
  const payloadJson = JSON.stringify(createSyntheticSessionPayload({ withSubagents: true, withHostContextDb: true }));

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>
  html, body { margin: 0; padding: 0; width: 2560px; height: 1440px; background: #181818; color: #ececef; overflow: hidden; }
  /* 精确模拟非全屏顶栏浮层与右侧辅助栏容器：贴靠视口右侧且带有 contain + transform */
  #panel-shell {
    position: fixed;
    top: 40px;
    right: 0;
    width: 450px;
    height: 960px;
    overflow: auto;
    contain: layout paint;
    transform: translateX(0);
    background: #181818;
  }
</style>
</head>
<body>
<div id="panel-shell"></div>
<script src="/meter-core.js"></script>
<script src="/i18n.js"></script>
<script src="/full-session-panel.js"></script>
<script>
  const panelShell = document.getElementById('panel-shell');
  const host = document.createElement('div');
  host.id = 'ag-test-host';
  host.setAttribute('data-theme', 'dark');
  host.style.display = 'block';
  host.style.width = '100%';
  host.style.minHeight = '100%';
  panelShell.appendChild(host);
  const shadow = host.attachShadow({ mode: 'open' });
  const styleEl = document.createElement('style');
  styleEl.textContent = ${JSON.stringify(STYLES_SRC + '\n:host { display: block !important; width: 100% !important; height: auto !important; margin: 0 !important; }\n#fsp-root { width: 100%; }')};
  shadow.appendChild(styleEl);
  const wrap = document.createElement('div');
  wrap.id = 'pane-ctx-session';
  wrap.innerHTML = ${JSON.stringify(fspHtml)};
  shadow.appendChild(wrap);

  window.__fspHost = host;
  window.__fspPanel = panelShell;
  window.__fspShadow = shadow;
  window.__fspPayload = ${payloadJson};
  window.__fspSaved = [];

  function mountCtrl(initialLayout) {
    if (window.__fspCtrl) {
      try { window.__fspCtrl.dispose(); } catch {}
    }
    window.__fspCtrl = window.__AGFullSessionPanel.createFullSessionPanelController({
      getShadowRoot: () => shadow,
      getHostEl: () => host,
      getPanelEl: () => panelShell,
      t: (k, v) => t(k, v),
      getLang: () => currentPanelLanguage,
      isLightTheme: () => host.getAttribute('data-theme') === 'light',
      isRtl: () => host.getAttribute('dir') === 'rtl',
      onPersistLayout: (layout) => { window.__fspSaved.push(JSON.parse(JSON.stringify(layout))); },
      getCore: () => window.__AGContextMeterCore
    });
    window.__fspCtrl.mount();
    if (initialLayout) window.__fspCtrl.applySavedLayout(initialLayout);
    window.__fspCtrl.updateData(window.__fspPayload);
    window.__fspCtrl.layout(true);
  }
  window.__mountCtrl = mountCtrl;
  mountCtrl(null);
</script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    if (req.url === '/meter-core.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(CORE_SRC);
    } else if (req.url === '/i18n.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(i18nBundled);
    } else if (req.url === '/full-session-panel.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(FSP_SRC);
    } else {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    }
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const httpPort = server.address().port;
  const debugPort = await getFreePort();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-fsp-geom5-'));
  let proc = null;
  let cdp = null;

  try {
    proc = spawn(browserPath, [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${userDataDir}`,
      '--window-size=2560,1440',
      `http://127.0.0.1:${httpPort}/`
    ], { stdio: 'ignore', windowsHide: true });

    const targets = await waitForJson(`http://127.0.0.1:${debugPort}/json/list`, 12000);
    const pageTarget = targets.find((item) => item.type === 'page' && item.webSocketDebuggerUrl);
    assert.ok(pageTarget, '必须发现 Headless 页面 CDP 目标');

    cdp = new SimpleCdp(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 2560, height: 1440, deviceScaleFactor: 1, mobile: false });

    for (let attempt = 0; attempt < 40; attempt++) {
      const ready = await cdp.eval(`Boolean(window.__fspCtrl && window.__fspShadow.querySelectorAll('#fsp-grid .fsp-card').length > 0)`);
      if (ready) break;
      await new Promise((r) => setTimeout(r, 80));
    }

    const res = await cdp.eval(`(async () => {
      const sh = window.__fspShadow;
      const panel = window.__fspPanel;
      const waitFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const measureWidthBand = async (w) => {
        panel.style.width = w + 'px';
        panel.style.height = (w === 2560 ? 1380 : 960) + 'px';
        window.__fspCtrl.layout(true);
        await waitFrame();

        const panelRect = panel.getBoundingClientRect();
        const cbtn = sh.querySelector('#fsp-pbar .fsp-cbtn');
        const cbtnRect = cbtn.getBoundingClientRect();

        // 总览卡 0 坍塌与 KPI 文本/折线 0px 重叠几何测量
        const measureOverviewGeom = () => {
          const ov = sh.getElementById('fsp-card-overview-kpi') || sh.querySelector('.fsp-card[data-fsp-id="overview-kpi"]');
          if (!ov) return null;
          const ovRect = ov.getBoundingClientRect();
          const cells = [...ov.querySelectorAll('.fsp-k > div')];
          let maxTextOverlap = -999;
          let maxCellOverflowBottom = -999;
          const badCells = [];
          cells.forEach((cell, ci) => {
            const cr = cell.getBoundingClientRect();
            const kbg = cell.querySelector('canvas.fsp-kbg');
            const textEls = [...cell.querySelectorAll('span, b, em')].filter((el) => el.getBoundingClientRect().height > 0);
            const lastText = textEls[textEls.length - 1];
            const tr = lastText ? lastText.getBoundingClientRect() : null;
            const kr = kbg ? kbg.getBoundingClientRect() : null;
            if (tr && kr) {
              const ovp = Number((tr.bottom - kr.top).toFixed(2));
              if (ovp > maxTextOverlap) maxTextOverlap = ovp;
              if (ovp > 1) badCells.push({ ci, textBottom: tr.bottom, kbgTop: kr.top, ovp });
            }
            const botDiff = Number((cr.bottom - (ovRect.bottom - 4)).toFixed(2));
            if (botDiff > maxCellOverflowBottom) maxCellOverflowBottom = botDiff;
          });
          return {
            scrollH: ov.scrollHeight,
            clientH: ov.clientHeight,
            rectH: Math.round(ovRect.height),
            cellCount: cells.length,
            maxTextOverlap,
            maxCellOverflowBottom,
            badCells
          };
        };
        const ovGeom = measureOverviewGeom();

        // 打开定制面板并测量局部坐标夹紧结果
        if (!window.__fspCtrl.getState().custOpen) cbtn.click();
        await waitFrame();
        const custPop = sh.getElementById('fsp-custpop');
        const custRect = custPop.getBoundingClientRect();
        const checkboxes = custPop.querySelectorAll('input[type="checkbox"]').length;
        const toggles = custPop.querySelectorAll('.fsp-ctoggle').length;
        const drags = custPop.querySelectorAll('.fsp-cdrag').length;
        const compactAttr = custPop.getAttribute('data-compact');
        const fullWidthBtns = [...custPop.querySelectorAll('.fsp-spb[data-fsp-cspan$=":24"]')].map((b) => b.textContent.trim());
        const onCsq = custPop.querySelector('.fsp-ctoggle.fsp-on .fsp-csq');
        const csqAfterTransform = onCsq ? getComputedStyle(onCsq, '::after').transform : '';
        sh.querySelector('#fsp-pbar .fsp-cbtn').click();
        await waitFrame();

        // 预设按钮可见性与名称
        const presetBtns = [...sh.querySelectorAll('#fsp-pbar .fsp-pbtn')].map((b) => {
          const r = b.getBoundingClientRect();
          return {
            id: b.getAttribute('data-fsp-preset'),
            text: b.textContent.trim(),
            w: Math.round(r.width),
            h: Math.round(r.height),
            inPanel: r.left >= panelRect.left - 1 && r.right <= panelRect.right + 2
          };
        });

        // 搜索框占位符实测完整可读
        const qInp = sh.getElementById('fsp-q');
        const qCv = document.createElement('canvas').getContext('2d');
        qCv.font = getComputedStyle(qInp).font;
        const phWidth = Math.ceil(qCv.measureText(qInp.placeholder).width);
        const qClientW = qInp.clientWidth;

        // 筛选提示栏防横向裁切
        const fb = sh.getElementById('fsp-fb');
        const fbOverflowX = fb.scrollWidth - fb.clientWidth;

        // 请求明细表防超窄竖向硬切检测
        const reqTbl = sh.querySelector('.fsp-card[data-fsp-id="request-cost"] table.fsp-req');
        const reqWrap = reqTbl ? reqTbl.parentElement : null;
        const reqFlagCells = reqTbl ? reqTbl.querySelectorAll('.fsp-fl').length : 0;
        const reqOverflowX = (reqTbl && reqWrap) ? Math.round(reqTbl.scrollWidth - reqWrap.clientWidth) : 0;

        return {
          width: w,
          band: sh.getElementById('fsp-root').getAttribute('data-fsp-w'),
          winH: window.innerHeight,
          panelRect: { left: Math.round(panelRect.left), right: Math.round(panelRect.right), top: Math.round(panelRect.top), bottom: Math.round(panelRect.bottom), width: Math.round(panelRect.width) },
          cbtnRect: { left: Math.round(cbtnRect.left), right: Math.round(cbtnRect.right), top: Math.round(cbtnRect.top), bottom: Math.round(cbtnRect.bottom) },
          custRect: { left: Math.round(custRect.left), right: Math.round(custRect.right), top: Math.round(custRect.top), bottom: Math.round(custRect.bottom), width: Math.round(custRect.width), height: Math.round(custRect.height) },
          checkboxes,
          toggles,
          drags,
          compactAttr,
          fullWidthBtns,
          csqAfterTransform,
          ovGeom,
          presetBtns,
          placeholder: qInp.placeholder,
          phWidth,
          qClientW,
          fbOverflowX,
          reqFlagCells,
          reqOverflowX
        };
      };

      const widths = [340, 380, 450, 680, 960, 1080, 2560];
      const byWidth = {};
      for (const w of widths) byWidth[w] = await measureWidthBand(w);

      // 切换回 1080px 测试方形磁贴切换 + 配置列表内手柄拖拽 + 主网格卡片头拖拽 + 自由删除初始预设并恢复
      panel.style.width = '1080px';
      panel.style.height = '960px';
      window.__fspCtrl.layout(true);
      await waitFrame();

      // 1) 点击方形磁贴切换第二张卡隐藏再恢复
      const cbtn = sh.querySelector('#fsp-pbar .fsp-cbtn');
      cbtn.click();
      await waitFrame();
      const firstToggle = sh.querySelector('#fsp-custpop .fsp-ctoggle[data-fsp-ctog="request-cost"]');
      const checkedBefore = firstToggle.getAttribute('aria-checked');
      firstToggle.click();
      await waitFrame();
      const checkedAfter = sh.querySelector('#fsp-custpop .fsp-ctoggle[data-fsp-ctog="request-cost"]').getAttribute('aria-checked');
      const cardHiddenAfter = !window.__fspCtrl.getState().cardsCfg.find((c) => c.id === 'request-cost').vis;
      sh.querySelector('#fsp-custpop .fsp-ctoggle[data-fsp-ctog="request-cost"]').click();
      await waitFrame();

      // 2) 配置列表内手柄拖拽：把 request-cost 拖到 execution-trace 下方
      const orderBeforeCustDrag = window.__fspCtrl.getState().cardsCfg.map((c) => c.id);
      const dragHandle = sh.querySelector('#fsp-custpop .fsp-cdrag[data-fsp-cdrag="request-cost"]');
      const targetRow = sh.querySelector('#fsp-custpop .fsp-crow[data-fsp-cid="execution-trace"]');
      const dhR = dragHandle.getBoundingClientRect();
      const trR = targetRow.getBoundingClientRect();
      dragHandle.dispatchEvent(new PointerEvent('pointerdown', { clientX: dhR.left + 4, clientY: dhR.top + 6, button: 0, pointerId: 1, bubbles: true, composed: true }));
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: dhR.left + 4, clientY: trR.bottom - 2, pointerId: 1, bubbles: true }));
      window.dispatchEvent(new PointerEvent('pointerup', { clientX: dhR.left + 4, clientY: trR.bottom - 2, pointerId: 1, bubbles: true }));
      await waitFrame();
      const orderAfterCustDrag = window.__fspCtrl.getState().cardsCfg.map((c) => c.id);
      // 另存一条自定义预设验证恢复初始预设时不误删自定义预设
      const nameInp = sh.getElementById('fsp-cpname');
      nameInp.value = '我的自定义';
      sh.querySelector('#fsp-custpop [data-fsp-act="savepreset"]').click();
      await waitFrame();
      // 关闭定制面板
      if (window.__fspCtrl.getState().custOpen) sh.querySelector('#fsp-pbar .fsp-cbtn').click();
      await waitFrame();

      // 3) 主网格卡片头拖拽换位
      window.__fspCtrl.loadPreset('panorama');
      window.__fspCtrl.layout(true);
      await waitFrame();
      const orderBeforeGridDrag = window.__fspCtrl.getState().cardsCfg.map((c) => c.id);
      const srcHead = sh.querySelector('.fsp-card[data-fsp-id="request-cost"] .fsp-h');
      const dstCard = sh.querySelector('.fsp-card[data-fsp-id="trend-pulse"]');
      const shR = srcHead.getBoundingClientRect();
      const dcR = dstCard.getBoundingClientRect();
      srcHead.dispatchEvent(new PointerEvent('pointerdown', { clientX: shR.left + 32, clientY: shR.top + 10, button: 0, pointerId: 2, bubbles: true, composed: true }));
      window.dispatchEvent(new PointerEvent('pointermove', { clientX: dcR.left + dcR.width * 0.6, clientY: dcR.top + 14, pointerId: 2, bubbles: true }));
      window.dispatchEvent(new PointerEvent('pointerup', { clientX: dcR.left + dcR.width * 0.6, clientY: dcR.top + 14, pointerId: 2, bubbles: true }));
      await waitFrame();
      const orderAfterGridDrag = window.__fspCtrl.getState().cardsCfg.map((c) => c.id);

      // 3.5) 拖拽进 grid24 后在 680px / 960px / 1080px 下校验总览卡 0 坍塌与 0 压字
      const grid24OvChecks = {};
      for (const gw of [380, 680, 960, 1080]) {
        panel.style.width = gw + 'px';
        window.__fspCtrl.layout(true);
        await waitFrame();
        const ov = sh.getElementById('fsp-card-overview-kpi');
        const ovR = ov.getBoundingClientRect();
        const cells = [...ov.querySelectorAll('.fsp-k > div')];
        let maxOvp = -999;
        let maxBotOver = -999;
        for (const cell of cells) {
          const cr = cell.getBoundingClientRect();
          const kbg = cell.querySelector('canvas.fsp-kbg');
          const textEls = [...cell.querySelectorAll('span, b, em')].filter((el) => el.getBoundingClientRect().height > 0);
          const lt = textEls[textEls.length - 1];
          if (lt && kbg) {
            const d = Number((lt.getBoundingClientRect().bottom - kbg.getBoundingClientRect().top).toFixed(2));
            if (d > maxOvp) maxOvp = d;
          }
          const bd = Number((cr.bottom - (ovR.bottom - 4)).toFixed(2));
          if (bd > maxBotOver) maxBotOver = bd;
        }
        grid24OvChecks[gw] = { scrollH: ov.scrollHeight, clientH: ov.clientHeight, maxOvp, maxBotOver };
      }
      panel.style.width = '1080px';
      window.__fspCtrl.layout(true);
      await waitFrame();

      // 3.6) 阿拉伯语 RTL 下统计徽标 .fsp-cnt BiDi direction=ltr、空闲筛选栏去常驻长句与完整悬停提示检查
      currentPanelLanguage = 'ar';
      window.__fspHost.setAttribute('dir', 'rtl');
      panel.style.width = '720px';
      window.__fspCtrl.refreshI18nAndTheme();
      window.__fspCtrl.layout(true);
      await waitFrame();
      const arFbEl = sh.querySelector('#fsp-fb');
      const arCntEl = sh.querySelector('#fsp-fb .fsp-cnt');
      const arHintEl = sh.querySelector('#fsp-fb .fsp-idle-hint');
      const arSpotBtn = sh.querySelector('#fsp-fb [data-fsp-fb="spot"]');
      const arCheck = {
        fbIdle: arFbEl ? arFbEl.getAttribute('data-fsp-idle') : '',
        hasIdleHintNode: Boolean(arHintEl),
        cntDir: arCntEl ? getComputedStyle(arCntEl).direction : '',
        cntBidi: arCntEl ? getComputedStyle(arCntEl).unicodeBidi : '',
        cntText: arCntEl ? arCntEl.textContent.trim() : '',
        spotTitle: arSpotBtn ? String(arSpotBtn.getAttribute('title') || '').trim() : ''
      };
      currentPanelLanguage = 'zh-CN';
      window.__fspHost.removeAttribute('dir');
      panel.style.width = '1080px';
      window.__fspCtrl.refreshI18nAndTheme();
      window.__fspCtrl.layout(true);
      await waitFrame();

      // 4) 自由删除初始预设（执行排障 debug）+ 模拟重启加载持久化绝不复活 + 恢复初始预设保留自定义预设
      const delDebugBtn = sh.querySelector('#fsp-pbar [data-fsp-delpreset="debug"]');
      delDebugBtn.click();
      await waitFrame();
      const visibleAfterDelete = window.__fspCtrl.getState().visiblePresetIds;
      const persistedAfterDelete = window.__fspSaved[window.__fspSaved.length - 1];
      // 模拟重启重新挂载并注入持久化
      window.__mountCtrl(persistedAfterDelete);
      await waitFrame();
      const visibleAfterReload = window.__fspCtrl.getState().visiblePresetIds;

      // 打开定制面板点击「恢复初始预设」
      sh.querySelector('#fsp-pbar .fsp-cbtn').click();
      await waitFrame();
      sh.querySelector('#fsp-custpop [data-fsp-act="restorebuiltin"]').click();
      await waitFrame();
      const visibleAfterRestore = window.__fspCtrl.getState().visiblePresetIds;
      const customPresetsAfterRestore = window.__fspCtrl.getState().customPresets.map((p) => p.name);
      if (window.__fspCtrl.getState().custOpen) sh.querySelector('#fsp-pbar .fsp-cbtn').click();
      await waitFrame();

      // 5) 双频动态引擎推进与 panel.hidden=true 0 CPU 彻底休眠
      const m0 = window.__fspCtrl.getState().motionFrameCount;
      const p0 = window.__fspCtrl.getState().pulse;
      await new Promise((r) => setTimeout(r, 420));
      const m1 = window.__fspCtrl.getState().motionFrameCount;
      const p1 = window.__fspCtrl.getState().pulse;
      panel.hidden = true;
      await new Promise((r) => setTimeout(r, 220));
      const mHiddenA = window.__fspCtrl.getState().motionFrameCount;
      await new Promise((r) => setTimeout(r, 360));
      const mHiddenB = window.__fspCtrl.getState().motionFrameCount;
      panel.hidden = false;
      await new Promise((r) => setTimeout(r, 350));
      const mResumed = window.__fspCtrl.getState().motionFrameCount;

      return {
        byWidth,
        checkedBefore,
        checkedAfter,
        cardHiddenAfter,
        orderBeforeCustDrag,
        orderAfterCustDrag,
        orderBeforeGridDrag,
        orderAfterGridDrag,
        grid24OvChecks,
        arCheck,
        visibleAfterDelete,
        deletedBuiltinsSaved: persistedAfterDelete?.deletedBuiltinPresets || [],
        visibleAfterReload,
        visibleAfterRestore,
        customPresetsAfterRestore,
        motion: { m0, p0, m1, p1, mHiddenA, mHiddenB, mResumed }
      };
    })()`);

    // 断言七档宽度下定制面板 100% 在面板与视口内零越界，且 KPI 文字与折线 0px 重叠、总览卡 0 坍塌、340px 超窄表格 0 硬切
    for (const w of [340, 380, 450, 680, 960, 1080, 2560]) {
      const m = res.byWidth[w];
      assert.ok(m.cbtnRect.left >= m.panelRect.left - 1 && m.cbtnRect.right <= m.panelRect.right + 1, `${w}px 定制按钮必须在面板内部`);
      assert.ok(m.custRect.width > 180 && m.custRect.height > 120, `${w}px 定制面板必须正常渲染尺寸`);
      assert.ok(m.custRect.left >= m.panelRect.left - 1, `${w}px 定制面板左侧越界: custLeft=${m.custRect.left}, panelLeft=${m.panelRect.left}`);
      assert.ok(m.custRect.right <= m.panelRect.right + 1, `${w}px 定制面板右侧越界: custRight=${m.custRect.right}, panelRight=${m.panelRect.right}`);
      assert.ok(m.custRect.top >= m.panelRect.top - 1, `${w}px 定制面板顶部越界: custTop=${m.custRect.top}, panelTop=${m.panelRect.top}`);
      assert.ok(m.custRect.bottom <= m.winH + 1, `${w}px 定制面板底部越界: custBottom=${m.custRect.bottom}, winH=${m.winH}`);
      assert.equal(m.checkboxes, 0, `${w}px 定制面板不得包含原生 checkbox 开关`);
      assert.equal(m.toggles, 12, `${w}px 定制面板必须包含 12 个方形点亮磁贴`);
      assert.equal(m.drags, 12, `${w}px 定制面板必须包含 12 个拖拽手柄`);
      assert.ok(m.fullWidthBtns.length === 12 && m.fullWidthBtns.every((t) => t === '全宽'), `${w}px 第 6 档比例胶囊文案必须为全宽`);
      assert.equal(m.csqAfterTransform, 'none', `${w}px 方形 LED 点亮灯块不得包含旋转对勾: ${m.csqAfterTransform}`);
      assert.ok(m.ovGeom && m.ovGeom.cellCount >= 6, `${w}px 总览卡必须正常渲染 KPI 格`);
      assert.ok(m.ovGeom.maxTextOverlap <= 1, `${w}px KPI 文本底边不得压入 .fsp-kbg 折线带: maxOverlap=${m.ovGeom.maxTextOverlap}px, bad=${JSON.stringify(m.ovGeom.badCells)}`);
      assert.ok(m.ovGeom.scrollH <= m.ovGeom.clientH + 2, `${w}px 总览卡不得发生纵向坍塌裁切: scrollH=${m.ovGeom.scrollH}, clientH=${m.ovGeom.clientH}`);
      assert.ok(m.ovGeom.maxCellOverflowBottom <= 1, `${w}px KPI 格底边不得越出总览卡内边: diff=${m.ovGeom.maxCellOverflowBottom}px`);
      if (w <= 340) {
        assert.equal(m.reqFlagCells, 0, `${w}px 超窄面板下请求明细表必须隐藏最右标记列以防半字硬切`);
        assert.ok(m.reqOverflowX <= 1, `${w}px 超窄面板下请求明细表不得出现横向裁切溢出: overflowX=${m.reqOverflowX}px`);
      }
      if (w <= 450) {
        assert.equal(m.compactAttr, 'true', `${w}px 窄面板下定制列表必须启用双层紧凑布局 data-compact="true"`);
      }
      assert.equal(m.presetBtns.length, 4, `${w}px 应渲染全部 4 个初始预设`);
      for (const pb of m.presetBtns) {
        assert.equal(pb.inPanel, true, `${w}px 预设按钮 ${pb.id} 不得越出面板边界`);
        assert.doesNotMatch(pb.text, /极客|三剑客/, `预设名不得包含旧昵称: ${pb.text}`);
      }
      assert.ok(m.qClientW + 2 >= m.phWidth, `${w}px 搜索框宽度(${m.qClientW}px) 必须容纳完整占位符(${m.phWidth}px: ${m.placeholder})`);
      assert.ok(m.fbOverflowX <= 2, `${w}px 筛选提示栏不得出现横向裁切，overflowX=${m.fbOverflowX}px`);
    }

    // 断言拖拽调序进入 grid24 后总览卡 0 坍塌与 0 压字
    for (const gw of [380, 680, 960, 1080]) {
      const g = res.grid24OvChecks[gw];
      assert.ok(g.scrollH <= g.clientH + 2, `grid24@${gw}px 总览卡不得坍塌: scrollH=${g.scrollH}, clientH=${g.clientH}`);
      assert.ok(g.maxOvp <= 1, `grid24@${gw}px KPI 文本不得压入 .fsp-kbg: maxOvp=${g.maxOvp}px`);
      assert.ok(g.maxBotOver <= 1, `grid24@${gw}px KPI 格底边不得被卡片裁断: maxBotOver=${g.maxBotOver}px`);
    }

    // 断言阿拉伯语 RTL 统计徽标 BiDi 隔离、空闲筛选栏无常驻长句且提示完整收纳进悬停标题
    assert.equal(res.arCheck.fbIdle, 'true', '无筛选空闲态 #fsp-fb 必须标记 data-fsp-idle="true"');
    assert.equal(res.arCheck.hasIdleHintNode, false, '空闲态筛选栏不得再渲染常驻三行教学长句 .fsp-idle-hint');
    assert.equal(res.arCheck.cntDir, 'ltr', 'RTL 下 .fsp-cnt 必须锁定 direction: ltr 防 BiDi 乱序');
    assert.equal(res.arCheck.cntBidi, 'isolate', 'RTL 下 .fsp-cnt 必须启用 unicode-bidi: isolate');
    assert.ok(res.arCheck.spotTitle.endsWith('الحجم'), `RTL 提示语收纳到重点强调悬停标题后必须完整闭合不漏末词: ${res.arCheck.spotTitle}`);

    // 校验 4 个初始预设新命名
    const presetTexts1080 = res.byWidth[1080].presetBtns.map((b) => b.text);
    assert.ok(presetTexts1080.some((s) => s.includes('全景')));
    assert.ok(presetTexts1080.some((s) => s.includes('核心三视图')));
    assert.ok(presetTexts1080.some((s) => s.includes('执行排障')));
    assert.ok(presetTexts1080.some((s) => s.includes('成本与耗时')));

    // 断言方形磁贴切换与双端拖拽排序
    assert.equal(res.checkedBefore, 'true');
    assert.equal(res.checkedAfter, 'false');
    assert.equal(res.cardHiddenAfter, true);
    assert.notDeepEqual(res.orderAfterCustDrag, res.orderBeforeCustDrag, '配置面板内手柄拖拽必须真实改变卡片排序');
    assert.notDeepEqual(res.orderAfterGridDrag, res.orderBeforeGridDrag, '主网格卡片头拖拽必须真实改变卡片排序');

    // 断言自由删除初始预设、重启不复活、恢复初始预设且保留自定义预设
    assert.equal(res.visibleAfterDelete.includes('debug'), false, '点击 × 后初始预设 debug 必须立即消失');
    assert.ok(res.deletedBuiltinsSaved.includes('debug'), '删除的初始预设必须持久化至 deletedBuiltinPresets');
    assert.equal(res.visibleAfterReload.includes('debug'), false, '重载持久化后被删初始预设绝不可复活');
    assert.ok(['panorama', 'triad', 'debug', 'cost_perf'].every((id) => res.visibleAfterRestore.includes(id)), '点击恢复初始预设后全部 4 个初始预设必须恢复');
    assert.ok(res.customPresetsAfterRestore.includes('我的自定义'), '恢复初始预设不得清空用户自定义预设');

    // 断言双频动态引擎运转与隐藏态 0 CPU 休眠
    assert.ok(res.motion.m1 > res.motion.m0 && res.motion.p1 !== res.motion.p0, `面板可见时动态引擎必须推进: ${JSON.stringify(res.motion)}`);
    assert.equal(res.motion.mHiddenB, res.motion.mHiddenA, `面板隐藏后动态引擎必须彻底休眠停止计数: ${JSON.stringify(res.motion)}`);
    assert.ok(res.motion.mResumed > res.motion.mHiddenB, `恢复可见后动态引擎必须重新唤醒: ${JSON.stringify(res.motion)}`);

    // 断言静置轮询快速指纹短路零重算与详情抽屉 DOM 引用保持（不冲毁用户文字选区）
    const idlePollRes = await cdp.eval(`(() => {
      const baseInput = {
        route: 'sess-idle-fast-poll',
        sessionTitle: '静置轮询性能验证',
        contextUsed: 42000,
        contextBudget: 200000,
        calls: [
          { callId: 'c1', stepIndex: 1, model: 'gemini-4-neon', inputTokens: 2000, cacheReadTokens: 1000, outputTokens: 300, status: 'final', endedAtMs: 1700000001000 },
          { callId: 'c2', stepIndex: 3, model: 'gemini-4-neon', inputTokens: 3500, cacheReadTokens: 2200, outputTokens: 480, status: 'final', endedAtMs: 1700000005000 }
        ],
        timeline: { turns: [{ turnIndex: 1, calls: [] }], commandExecutions: [], fileActivities: [], contextChangeEvents: [] },
        latest: { actual: 42000, budget: 200000, model: 'gemini-4-neon', status: 'reported' }
      };
      window.__fspCtrl.updateData(baseInput);
      window.__fspCtrl.applyAction('req:2', { openDrawer: true });
      const dbEl = window.__fspShadow.querySelector('#fsp-drawer .fsp-db');
      const firstChildBefore = dbEl ? dbEl.firstElementChild : null;
      const stBefore = window.__fspCtrl.getState();
      const rebuildBefore = stBefore.listRebuildCount || 0;
      const buildCountBefore = stBefore.ledgerBuildCount || 0;

      for (let i = 0; i < 6; i++) {
        window.__fspCtrl.updateData({ ...baseInput, calls: [...baseInput.calls] });
      }
      const stIdle = window.__fspCtrl.getState();
      const idleBuildCalls = (stIdle.ledgerBuildCount || 0) - buildCountBefore;
      const firstChildAfterIdle = dbEl ? dbEl.firstElementChild : null;
      const rebuildAfterIdle = stIdle.listRebuildCount || 0;

      const nextInput = {
        ...baseInput,
        contextUsed: 48500,
        calls: [
          ...baseInput.calls,
          { callId: 'c3', stepIndex: 5, model: 'gemini-4-neon', inputTokens: 4200, cacheReadTokens: 3000, outputTokens: 610, status: 'final', endedAtMs: 1700000009000 }
        ]
      };
      window.__fspCtrl.updateData(nextInput);
      const stAfter = window.__fspCtrl.getState();
      return {
        hasDrawerNode: Boolean(firstChildBefore),
        sameDrawerDomRef: firstChildBefore === firstChildAfterIdle,
        idleBuildCalls,
        idleRebuildDelta: rebuildAfterIdle - rebuildBefore,
        afterChangeBuildCalls: (stAfter.ledgerBuildCount || 0) - buildCountBefore,
        reqCountAfterChange: stAfter.totals.reqCount
      };
    })()`);
    assert.equal(idlePollRes.hasDrawerNode, true, '详情抽屉必须正常挂载内容节点');
    assert.equal(idlePollRes.idleBuildCalls, 0, '静置会话连续 6 次轮询必须零次重跑 buildFullSessionLedger');
    assert.equal(idlePollRes.idleRebuildDelta, 0, '静置会话连续 6 次轮询不得触发列表 DOM 重建');
    assert.equal(idlePollRes.sameDrawerDomRef, true, '静置轮询不得重写抽屉 innerHTML 冲毁既有 DOM 引用与用户选区');
    assert.equal(idlePollRes.afterChangeBuildCalls, 1, '新增请求到达后必须立即穿透指纹缓存重新构建账本');
    assert.equal(idlePollRes.reqCountAfterChange, 3, '新增请求后统计总数必须更新为 3');

    // P1-5: 断言中间调用回填 (calls[1].inputTokens)、任务状态原地变更 (taskList[0].status)、配置项 token 变更及 refreshI18nAndTheme 均零漏检穿透短路
    const p15Res = await cdp.eval(`(() => {
      const makeInput = () => ({
        route: 'sess-p15-rolling-hash',
        sessionTitle: 'P1-5 滚动哈希零漏检验证',
        contextUsed: 64000,
        contextBudget: 200000,
        calls: [
          { callId: 'c0', stepIndex: 1, model: 'gemini-4-neon', inputTokens: 1000, cacheReadTokens: 0, outputTokens: 100, status: 'final', endedAtMs: 1700000001000 },
          { callId: 'c1', stepIndex: 2, model: 'gemini-4-neon', inputTokens: 2000, cacheReadTokens: 500, outputTokens: 120, status: 'final', endedAtMs: 1700000002000 },
          { callId: 'c2', stepIndex: 3, model: 'gemini-4-neon', inputTokens: 3000, cacheReadTokens: 1000, outputTokens: 150, status: 'final', endedAtMs: 1700000003000 },
          { callId: 'c3', stepIndex: 4, model: 'gemini-4-neon', inputTokens: 4000, cacheReadTokens: 1500, outputTokens: 180, status: 'final', endedAtMs: 1700000004000 },
          { callId: 'c4', stepIndex: 5, model: 'gemini-4-neon', inputTokens: 5000, cacheReadTokens: 2000, outputTokens: 200, status: 'final', endedAtMs: 1700000005000 }
        ],
        taskList: [
          { title: 'Step 1', status: 'in_progress' },
          { title: 'Step 2', status: 'pending' },
          { title: 'Step 3', status: 'pending' }
        ],
        contextInventory: {
          totalTokens: 1200,
          rules: [{ itemId: 'r1', name: 'AGENTS.md', tokens: 1200 }],
          skills: [],
          mcpServers: [],
          memoryFiles: []
        },
        timeline: {
          turns: [{ turnIndex: 1, calls: [] }],
          commandExecutions: [],
          fileActivities: [],
          contextChangeEvents: [
            { type: 'compaction', stepIndex: 2, beforeTokens: 180000, afterTokens: 0, tokensSaved: 0 },
            { type: 'compaction', stepIndex: 4, beforeTokens: 160000, afterTokens: 64000, tokensSaved: 96000 }
          ]
        },
        latest: { actual: 64000, budget: 200000, model: 'gemini-4-neon', status: 'reported' }
      });

      const base = makeInput();
      window.__fspCtrl.updateData(base);
      const b0 = window.__fspCtrl.getState().ledgerBuildCount || 0;

      // (a) 仅修改中间 calls[1].inputTokens（长度 5 与 calls[0]/calls[3]/calls[4] 完全不变）
      const mutMidCall = makeInput();
      mutMidCall.calls[1].inputTokens = 2888;
      window.__fspCtrl.updateData(mutMidCall);
      const bAfterMidCall = window.__fspCtrl.getState().ledgerBuildCount || 0;

      // (b) 仅修改 taskList[0].status = 'done'（长度 3 不变）
      const mutTask = makeInput();
      mutTask.calls[1].inputTokens = 2888;
      mutTask.taskList[0].status = 'done';
      window.__fspCtrl.updateData(mutTask);
      const bAfterTask = window.__fspCtrl.getState().ledgerBuildCount || 0;

      // (c) 仅回填历史 contextChangeEvents[0].afterTokens（非末尾事件）
      const mutHistEv = makeInput();
      mutHistEv.calls[1].inputTokens = 2888;
      mutHistEv.taskList[0].status = 'done';
      mutHistEv.timeline.contextChangeEvents[0].afterTokens = 52000;
      mutHistEv.timeline.contextChangeEvents[0].tokensSaved = 128000;
      window.__fspCtrl.updateData(mutHistEv);
      const bAfterHistEv = window.__fspCtrl.getState().ledgerBuildCount || 0;

      // (d) 完全不变再连续轮询 4 次 -> 短路必须生效 (+0)
      for (let i = 0; i < 4; i++) {
        const cloneSame = JSON.parse(JSON.stringify(mutHistEv));
        window.__fspCtrl.updateData(cloneSame);
      }
      const bAfterIdle = window.__fspCtrl.getState().ledgerBuildCount || 0;

      // (e) refreshI18nAndTheme 后清掉 lastFastPollSig，相同数据下一次 updateData 必须重建 (+1)
      window.__fspCtrl.refreshI18nAndTheme();
      window.__fspCtrl.updateData(JSON.parse(JSON.stringify(mutHistEv)));
      const bAfterThemeRefresh = window.__fspCtrl.getState().ledgerBuildCount || 0;

      return {
        midCallDelta: bAfterMidCall - b0,
        taskDelta: bAfterTask - bAfterMidCall,
        histEvDelta: bAfterHistEv - bAfterTask,
        idleDelta: bAfterIdle - bAfterHistEv,
        themeRefreshDelta: bAfterThemeRefresh - bAfterIdle
      };
    })()`);
    assert.equal(p15Res.midCallDelta, 1, '修改中间 calls[1].inputTokens 必须穿透短路重建账本 (+1)');
    assert.equal(p15Res.taskDelta, 1, '修改 taskList[0].status 必须穿透短路刷新 (+1)');
    assert.equal(p15Res.histEvDelta, 1, '回填历史压缩事件 afterTokens 必须穿透短路刷新 (+1)');
    assert.equal(p15Res.idleDelta, 0, '数据完全不变时滚动哈希必须稳定短路 (+0)');
    assert.equal(p15Res.themeRefreshDelta, 1, 'refreshI18nAndTheme 必须清空签名使下次 updateData 刷新 (+1)');

    // 7.9 (V21-P0-1) 同代理断缓存隔离、cache_break 标签悬停 title 与单请求/标记抽屉三类根因展示
    const v21CbRes = await cdp.eval(`(() => {
      const root = window.__fspShadow;
      const panBtn = root.querySelector('[data-fsp-preset="panorama"]');
      if (panBtn) panBtn.click();
      const t0 = 1765600000000;
      window.__fspCtrl.updateData({
        route: 'sess-v21-p0-1-cb',
        cascadeId: 'v21-p0-1-cb',
        nowMs: t0 + 600000,
        contextUsed: 108000,
        contextBudget: 200000,
        calls: [
          { callId: 'm1', stepIndex: 1, turnIndex: 1, timestamp: t0, agentRole: 'main', model: 'claude-sonnet-5-5', inputTokens: 5000, cacheReadTokens: 95000, outputTokens: 500, status: 'completed' },
          { callId: 's1', stepIndex: 2, turnIndex: 1, timestamp: t0 + 5000, agentRole: 'subagent', subagentRole: 'Researcher', model: 'gemini-4-flash', inputTokens: 22000, cacheReadTokens: 0, outputTokens: 300, status: 'completed' },
          { callId: 'm2-idle', stepIndex: 3, turnIndex: 2, timestamp: t0 + 485000, agentRole: 'main', model: 'claude-sonnet-5-5', inputTokens: 102000, cacheReadTokens: 0, outputTokens: 500, status: 'completed' },
          { callId: 'm3-model', stepIndex: 4, turnIndex: 2, timestamp: t0 + 500000, agentRole: 'main', model: 'claude-opus-5-5', inputTokens: 96000, cacheReadTokens: 8000, outputTokens: 600, status: 'completed' },
          { callId: 'm4-prefix', stepIndex: 5, turnIndex: 2, timestamp: t0 + 520000, agentRole: 'main', model: 'claude-opus-5-5', inputTokens: 92000, cacheReadTokens: 16000, outputTokens: 600, status: 'completed' }
        ],
        timeline: { turns: [{ turnIndex: 1, calls: [] }, { turnIndex: 2, calls: [] }], commandExecutions: [], fileActivities: [], contextChangeEvents: [] },
        latest: { actual: 108000, budget: 200000, model: 'claude-opus-5-5', status: 'reported' }
      });

      const breakSpans = Array.from(root.querySelectorAll('[data-fsp-f="flag:cache_break"] [title], [data-fsp-f="flag:cache_break"][title]'));
      const titles = breakSpans.map((el) => el.getAttribute('title') || '').filter(Boolean);

      // 打开 R3 (m2-idle) 单请求详情抽屉
      window.__fspCtrl.applyAction('req:3', { openDrawer: true });
      const drawerAfterReq = (root.querySelector('#fsp-drawer .fsp-db') || {}).textContent || '';

      // 打开 flag:cache_break 断缓存过滤抽屉看三类分类统计
      window.__fspCtrl.applyAction('flag:cache_break', { openDrawer: true });
      const drawerAfterFlag = (root.querySelector('#fsp-drawer .fsp-db') || {}).textContent || '';

      return { titles, drawerAfterReq, drawerAfterFlag };
    })()`);
    assert.ok(v21CbRes.titles.some((t) => t.includes('8m') && t.includes('5m')), `应包含空闲 8m 过期悬停说明, 实际: ${JSON.stringify(v21CbRes.titles)}`);
    assert.ok(v21CbRes.titles.some((t) => t.includes('claude-sonnet-5-5') && t.includes('claude-opus-5-5')), `应包含模型切换悬停说明, 实际: ${JSON.stringify(v21CbRes.titles)}`);
    assert.ok(v21CbRes.titles.some((t) => t.includes('前缀') || t.includes('prefix')), `应包含前缀变更悬停说明, 实际: ${JSON.stringify(v21CbRes.titles)}`);
    assert.ok(v21CbRes.drawerAfterReq.includes('8m'), `R3 请求详情抽屉应显示空闲 8m 断缓存原因, 实际: ${v21CbRes.drawerAfterReq}`);
    assert.ok(v21CbRes.drawerAfterFlag.includes('3 R'), `flag:cache_break 抽屉应仅统计主代理 3 次真断缓存（排除子代理首轮）, 实际: ${v21CbRes.drawerAfterFlag}`);

    // 7.10 (V21-P1-2) 顶栏「复制交接词」data-fsp-act="copyhandoff" 零弹窗原位状态反馈与多语言模板联动
    const v21HandoffRes = await cdp.eval(`(() => {
      const root = window.__fspShadow;
      currentPanelLanguage = 'zh-CN';
      window.__fspCtrl.refreshI18nAndTheme();
      window.__fspCtrl.updateData({
        route: 'sess-v21-handoff',
        sessionTitle: 'FSP Handoff Smoke',
        contextUsed: 136000,
        contextBudget: 200000,
        taskList: [
          { title: 'Done step A', status: 'done' },
          { title: 'Next step B', status: 'in_progress' },
          { title: 'Pending step C', status: 'pending' }
        ],
        calls: [
          { callId: 'h1', stepIndex: 1, turnIndex: 1, timestamp: 1765600000000, agentRole: 'main', model: 'gemini-4-carbon-high', inputTokens: 135000, cacheReadTokens: 120000, outputTokens: 1000, status: 'completed' }
        ],
        timeline: {
          turns: [{ turnIndex: 1, userSummary: 'Finish handoff button and run tests', calls: [] }],
          fileActivities: [
            { path: 'src/renderer/full-session-panel.js', readCount: 2, writeCount: 3, addedLines: 68, removedLines: 0 },
            { path: 'README.md', readCount: 4, writeCount: 0, addedLines: 0, removedLines: 0 }
          ],
          commandExecutions: [
            { stepIndex: 2, command: 'npm test', exitCode: 1, status: 'failed', outputPreview: '1 test failed' }
          ],
          contextChangeEvents: []
        },
        latest: { actual: 136000, budget: 200000, model: 'gemini-4-carbon-high', status: 'reported' }
      });

      const btnBefore = root.querySelector('#fsp-pbar [data-fsp-act="copyhandoff"]');
      const labelBefore = btnBefore ? btnBefore.textContent.trim() : '';
      const hasCbtnClass = btnBefore ? btnBefore.classList.contains('fsp-cbtn') : true;
      btnBefore.click();

      const btnAfterZh = root.querySelector('#fsp-pbar [data-fsp-act="copyhandoff"]');
      const labelAfterZh = btnAfterZh ? btnAfterZh.textContent.trim() : '';
      const hasOkClass = btnAfterZh ? btnAfterZh.classList.contains('fsp-handoff-ok') : false;
      const stZh = window.__fspCtrl.getState();

      // 切换到挪威语 nb-NO 验证 21 语联动
      currentPanelLanguage = 'nb-NO';
      window.__fspCtrl.refreshI18nAndTheme();
      root.querySelector('#fsp-pbar [data-fsp-act="copyhandoff"]').click();
      const labelAfterNb = (root.querySelector('#fsp-pbar [data-fsp-act="copyhandoff"]') || {}).textContent || '';
      const stNb = window.__fspCtrl.getState();

      // 恢复 zh-CN
      currentPanelLanguage = 'zh-CN';
      window.__fspCtrl.refreshI18nAndTheme();

      return {
        labelBefore,
        hasCbtnClass,
        labelAfterZh,
        hasOkClass,
        zhPrompt: stZh.lastHandoffPrompt,
        zhChars: stZh.handoffCopiedChars,
        labelAfterNb: labelAfterNb.trim(),
        nbPrompt: stNb.lastHandoffPrompt
      };
    })()`);
    assert.equal(v21HandoffRes.labelBefore, '复制交接词');
    assert.equal(v21HandoffRes.hasCbtnClass, false, 'copyhandoff 按钮不得占用 .fsp-cbtn 以免干扰定制弹窗选择器');
    assert.equal(v21HandoffRes.hasOkClass, true, '点击后应立即点亮 .fsp-handoff-ok 状态');
    assert.ok(v21HandoffRes.zhChars > 100 && v21HandoffRes.zhChars <= 1800);
    assert.equal(v21HandoffRes.labelAfterZh, `已复制新会话交接词 (${v21HandoffRes.zhChars} 字符)`);
    assert.ok(v21HandoffRes.zhPrompt.includes('`src/renderer/full-session-panel.js` — modified (+68/-0)'));
    assert.ok(v21HandoffRes.zhPrompt.includes('`README.md` — read-only'));
    assert.ok(v21HandoffRes.zhPrompt.includes('[进行中] Next step B'));
    assert.ok(v21HandoffRes.labelAfterNb.startsWith('Overlevering for ny økt kopiert ('));
    assert.ok(v21HandoffRes.nbPrompt.includes('# Overleveringsnotat for ny økt'));

    // V22-P0-1: 验证 cacheWriteTokens=0 时保持原 4 行零干扰，cacheWriteTokens>0 时渲染 tok:cache_write 行与倍增微标并支持点击过滤
    const v22CacheWriteRes = await cdp.eval(`(() => {
      const shell = document.getElementById('panel-shell');
      if (shell) shell.style.width = '1440px';
      window.__mountCtrl(null);
      const root = window.__fspShadow;
      // 1) 喂入纯 Gemini 会话 (cacheWriteTokens=0)，确认 token-breakdown 第一张四维表无 tok:cache_write 行（恰好 4 行）
      window.__fspCtrl.updateData({
        route: 'v22-zero-write-route',
        sessionTitle: 'Zero Cache Write Smoke',
        contextUsed: 64000,
        contextBudget: 200000,
        calls: [
          { callId: 'g1', stepIndex: 1, turnIndex: 1, timestamp: 1765600001000, agentRole: 'main', model: 'gemini-4-carbon-high', inputTokens: 12000, cacheReadTokens: 50000, outputTokens: 800, thinkingTokens: 200, status: 'completed' }
        ],
        timeline: { turns: [], fileActivities: [], commandExecutions: [], contextChangeEvents: [] },
        latest: { actual: 64000, budget: 200000, model: 'gemini-4-carbon-high', status: 'reported' }
      });
      const zeroWriteRow = root.querySelector('#fsp-card-token-breakdown tr[data-fsp-f="tok:cache_write"]');
      const firstTblZero = root.querySelector('#fsp-card-token-breakdown table');
      const zeroWriteRowCount = firstTblZero ? firstTblZero.querySelectorAll('tbody tr').length : 0;

      // 2) 喂入含非首轮隐性写缓存重算的会话 (R1 首轮写缓存, R2 纯命中 0 写缓存, R3/R4 非首轮隐性写缓存重算)
      window.__fspCtrl.updateData({
        route: 'v22-cache-write-route',
        sessionTitle: 'Cache Rewrite Smoke',
        contextUsed: 92000,
        contextBudget: 200000,
        calls: [
          { callId: 'c1', stepIndex: 1, turnIndex: 1, timestamp: 1765600010000, agentRole: 'main', model: 'claude-sonnet-5-5', inputTokens: 1000, cacheCreationInputTokens: 48000, cacheReadTokens: 0, outputTokens: 600, status: 'completed' },
          { callId: 'c2', stepIndex: 2, turnIndex: 1, timestamp: 1765600020000, agentRole: 'main', model: 'claude-sonnet-5-5', inputTokens: 800, cacheCreationInputTokens: 0, cacheReadTokens: 49000, outputTokens: 500, status: 'completed' },
          { callId: 'c3', stepIndex: 3, turnIndex: 2, timestamp: 1765600030000, agentRole: 'main', model: 'claude-sonnet-5-5', inputTokens: 500, cacheCreationInputTokens: 32000, cacheReadTokens: 52000, outputTokens: 700, status: 'completed' },
          { callId: 'c4', stepIndex: 4, turnIndex: 2, timestamp: 1765600040000, agentRole: 'main', model: 'claude-sonnet-5-5', inputTokens: 400, cacheCreationInputTokens: 30000, cacheReadTokens: 58000, outputTokens: 650, status: 'completed' }
        ],
        timeline: { turns: [], fileActivities: [], commandExecutions: [], contextChangeEvents: [] },
        latest: { actual: 92000, budget: 200000, model: 'claude-sonnet-5-5', status: 'reported' }
      });

      const cwRow = root.querySelector('#fsp-card-token-breakdown tr[data-fsp-f="tok:cache_write"]');
      const firstTblActive = root.querySelector('#fsp-card-token-breakdown table');
      const activeRowCount = firstTblActive ? firstTblActive.querySelectorAll('tbody tr').length : 0;
      const badgeEl = root.querySelector('[data-testid="fsp-cache-rewrite-badge"]');
      const badgeTextZh = badgeEl ? badgeEl.textContent.trim() : '';
      const badgeTitleZh = badgeEl ? (badgeEl.getAttribute('title') || '') : '';

      // 点击 tok:cache_write 触发请求联动过滤 (4 笔请求中仅 R1/R3/R4 的 cacheWriteTokens > 0，R2 应被过滤掉)
      cwRow.click();
      const matchedReqRows = Array.from(root.querySelectorAll('#fsp-card-request-cost tbody tr[data-fsp-f^="req:"]'))
        .map((tr) => tr.getAttribute('data-fsp-f'));

      // 切换到挪威语 nb-NO 验证微标 21 语联动
      currentPanelLanguage = 'nb-NO';
      window.__fspCtrl.refreshI18nAndTheme();
      const badgeElNb = root.querySelector('[data-testid="fsp-cache-rewrite-badge"]');
      const badgeTextNb = badgeElNb ? badgeElNb.textContent.trim() : '';
      currentPanelLanguage = 'zh-CN';
      window.__fspCtrl.refreshI18nAndTheme();

      // 清理筛选器防止影响后续检查
      const clearBtn = root.querySelector('[data-fsp-act="clearall"]');
      if (clearBtn) clearBtn.click();

      return {
        hasZeroWriteRow: Boolean(zeroWriteRow),
        zeroWriteRowCount,
        hasCwRow: Boolean(cwRow),
        activeRowCount,
        badgeTextZh,
        badgeTitleZh,
        badgeTextNb,
        matchedReqRows
      };
    })()`);
    assert.equal(v22CacheWriteRes.hasZeroWriteRow, false, 'cacheWriteTokens === 0 时不得渲染 tok:cache_write 行');
    assert.equal(v22CacheWriteRes.zeroWriteRowCount, 4);
    assert.equal(v22CacheWriteRes.hasCwRow, true, 'cacheWriteTokens > 0 时必须渲染 tok:cache_write 行');
    assert.equal(v22CacheWriteRes.activeRowCount, 5);
    assert.ok(v22CacheWriteRes.badgeTextZh.includes('写缓存倍增'), `应渲染写缓存倍增微标，实际为: ${v22CacheWriteRes.badgeTextZh}`);
    assert.ok(v22CacheWriteRes.badgeTitleZh.includes('2 次非首轮请求'), `悬停提示应准确指明 2 次非首轮重算: ${v22CacheWriteRes.badgeTitleZh}`);
    assert.ok(v22CacheWriteRes.badgeTextNb.includes('Hurtigbuffer omskrevet'), `nb-NO 微标译文应生效: ${v22CacheWriteRes.badgeTextNb}`);
    assert.deepEqual(v22CacheWriteRes.matchedReqRows.sort(), ['req:1', 'req:3', 'req:4'], '点击 tok:cache_write 必须精准过滤出 cacheWriteTokens > 0 的请求');

    if (process.env.AG_FSP_DUMP_REPORT === '1') {
      console.log('FSP_GEOM5_REPORT_JSON:' + JSON.stringify(res.byWidth));
    }
  } finally {
    if (cdp) cdp.close();
    if (proc) {
      try { proc.kill(); } catch { }
    }
    try { server.close(); } catch { }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
});
