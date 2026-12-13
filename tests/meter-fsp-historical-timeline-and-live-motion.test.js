'use strict';

/**
 * 历史静置长会话时间轴锚定、五大显示缺陷回归与全 12 卡 30fps 实时仪器级动态像素差分专项测试
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const core = require(path.join(ROOT, 'lib', 'meter-core'));

const FSP_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/full-session-panel.js'), 'utf8');
const STYLES_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/styles.css'), 'utf8');
const TEMPLATE_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/template.html'), 'utf8');
const CORE_SRC = fs.readFileSync(path.join(ROOT, 'lib', 'meter-core.js'), 'utf8');
const I18N_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/i18n.js'), 'utf8');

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

/**
 * 构造贴近真实排障现场的 21.3 小时前（idle = 76,963s）109 次请求历史长会话测试夹具
 */
function buildHistorical109ReqPayload() {
  const nowMs = 1796600000000;
  const idleMs = 76963 * 1000; // 1282m43s = 21.37 小时前
  const lastActivityMs = nowMs - idleMs;
  const sessionSpanMs = 1472 * 1000; // 24m32s
  const startBaseMs = lastActivityMs - sessionSpanMs;

  const calls = [];
  let mainCtx = 54000;
  for (let i = 1; i <= 109; i++) {
    const isSub = (i === 18 || i === 36 || i === 54 || i === 72 || i === 90 || i === 101);
    const subRole = i % 36 === 0 ? 'verifier' : 'researcher';
    const ts = Math.round(startBaseMs + ((i - 1) / 108) * sessionSpanMs);
    const freshIn = isSub ? (1400 + (i % 5) * 280) : (1600 + (i % 7) * 420);
    if (!isSub) {
      if (i === 45 || i === 82) mainCtx = Math.round(mainCtx * 0.42);
      else mainCtx = Math.min(268000, mainCtx + freshIn + 650);
    }
    const ctxTokens = isSub ? (14800 + (i % 4) * 1800) : mainCtx;
    const cacheRead = Math.max(0, ctxTokens - freshIn);
    const thinking = 320 + (i % 5) * 140;
    const regularOut = 480 + (i % 6) * 190;
    const ttftSec = Number((0.45 + (i % 6) * 0.35 + (i % 23 === 0 ? 5.8 : 0)).toFixed(2));
    const streamSec = Number((1.1 + (i % 5) * 0.65).toFixed(2));
    const durSec = Number((ttftSec + streamSec).toFixed(2));

    calls.push({
      callId: `hist-call-${i}`,
      stepIndex: i * 4,
      turnIndex: Math.ceil(i / 6),
      timestamp: ts,
      endedAtMs: ts,
      model: i % 9 === 0 ? 'gemini-3.8-flash' : 'gemini-4-hydrogen',
      modelLabel: i % 9 === 0 ? 'Gemini 3.8 Flash' : 'Gemini 4 Hydrogen',
      inputTokens: freshIn,
      cacheReadTokens: cacheRead,
      outputTokens: regularOut + thinking,
      thinkingTokens: thinking,
      contextWindowTokens: ctxTokens,
      ttftSec,
      streamingSec: streamSec,
      durationSec: durSec,
      streamingTps: Number((42 + (i % 9) * 8.4).toFixed(1)),
      status: i === 61 ? 'failed' : 'completed',
      error: i === 61 ? 'HTTP 503 upstream timeout' : null,
      retryCount: i === 62 ? 1 : 0,
      agentRole: isSub ? 'subagent' : 'main',
      subagentRole: isSub ? subRole : null
    });
  }

  // R90 为子代理（~15K 上下文），R91 为主代理（~240K 上下文）：验证不跨代理相减；
  // 同时 R95 为主代理缓存失效重读（freshInput=225K, cacheRead=0，实际净增仅 +6K）：验证不虚报 +225K
  calls[89].contextWindowTokens = 15200;
  calls[89].inputTokens = 1800;
  calls[89].cacheReadTokens = 13400;
  calls[90].contextWindowTokens = 240200;
  calls[90].inputTokens = 2400;
  calls[90].cacheReadTokens = 237800;
  calls[94].contextWindowTokens = calls[93].contextWindowTokens + 6000;
  calls[94].inputTokens = calls[94].contextWindowTokens;
  calls[94].cacheReadTokens = 0;

  const turns = [];
  for (let ti = 1; ti <= 19; ti++) {
    const tCalls = calls.filter((c) => c.turnIndex === ti);
    turns.push({
      turnIndex: ti,
      stepIndex: tCalls[0]?.stepIndex ?? ti * 20,
      userSummary: `第 ${ti} 轮架构检查与性能调优验证`,
      calls: tCalls
    });
  }

  const fileNames = [
    'src/renderer/full-session-panel.js',
    'meter-core.js',
    'src/renderer/styles.css',
    'src/renderer/main.js',
    'src/renderer/i18n.js',
    'src/renderer/template.html',
    'meter-collector.js',
    'cli.js',
    'scripts/build-renderer.js',
    'scripts/check-clean.js',
    'scripts/check-i18n-strict.js',
    'scripts/check-locales.js',
    'scripts/package-release.js',
    'package.json'
  ];
  const fileActivities = fileNames.map((fp, idx) => {
    const stepA = (idx + 1) * 26;
    const stepB = stepA + 6;
    const isSearch = idx % 3 === 0;
    const isWrite = idx % 2 === 0;
    const ops = [
      { kind: 'read', stepIndex: stepA, range: `L${10 + idx * 5}-L${80 + idx * 5}` },
      ...(isWrite ? [{ kind: 'write', stepIndex: stepB, range: `L${20 + idx * 3}-L${45 + idx * 3}` }] : []),
      ...(isSearch ? [{ kind: 'search', stepIndex: stepA + 2, query: 'timelineAnchorMs' }] : [])
    ];
    return {
      path: fp,
      basename: fp.split('/').pop(),
      primaryKind: isWrite ? 'write' : 'read',
      readCount: 2 + (idx % 3),
      writeCount: isWrite ? 1 + (idx % 2) : 0,
      searchCount: isSearch ? 2 : 0,
      totalCount: 3 + (idx % 4),
      addedLines: isWrite ? 18 + idx * 7 : 0,
      removedLines: isWrite ? 4 + idx * 2 : 0,
      lastStepIndex: stepB,
      operations: ops
    };
  });

  const commandExecutions = [];
  for (let ci = 1; ci <= 18; ci++) {
    const stIdx = ci * 22 + 1;
    const ts = ci % 4 === 0
      ? 0 // 刻意构造缺失时间戳的历史命令，验证回退到关联请求时间而不是 nowMs
      : Math.round(startBaseMs + (ci / 19) * sessionSpanMs);
    commandExecutions.push({
      id: `hist-cmd-${ci}`,
      stepIndex: stIdx,
      program: ci % 3 === 0 ? 'npm' : (ci % 3 === 1 ? 'node' : 'git'),
      command: ci % 3 === 0 ? 'npm run build:renderer' : (ci % 3 === 1 ? 'node scripts/check-clean.js --no-release' : 'git status --short'),
      exitCode: ci === 11 ? 1 : 0,
      status: ci === 11 ? 'failed' : 'completed',
      durationSec: Number((0.4 + (ci % 6) * 0.95).toFixed(2)),
      timestamp: ts
    });
  }

  // 包含真实 buildExecutionTrace 可能产生的总上下文大数模型节点（tokens=265700 且 stepIndex 与 asc 差 1）以及工具/后台节点，验证去重与真实净增口径
  const executionTrace = {
    nodes: [
      { stepIndex: 14, category: 'tool', label: 'grep_search', summary: 'buildFullSessionLedger', durationSec: 0.42, startMs: 0, status: 'completed' },
      { stepIndex: 120, category: 'background', label: 'bg_watcher', summary: 'watch daemon health', durationSec: 2.8, startMs: startBaseMs + 420000, status: 'completed' },
      { stepIndex: calls[94].stepIndex + 1, category: 'assistant', label: '助手输出', summary: 'G4 Hydrogen 响应', durationSec: calls[94].durationSec, startMs: calls[94].timestamp - 1800, endMs: calls[94].timestamp, status: 'ok', tokens: 265700, agentRole: 'main' },
      { stepIndex: calls[108].stepIndex, category: 'assistant', label: '助手输出', summary: 'G4 Hydrogen 最终响应', durationSec: calls[108].durationSec, startMs: calls[108].timestamp - 1500, endMs: calls[108].timestamp, status: 'ok', tokens: 261400, agentRole: 'main' }
    ]
  };

  // 包含真实用户现场暴露的 17 条 unknown_drop 与 1 条 model 裸英文事件
  const contextChangeEvents = [];
  for (let ei = 1; ei <= 17; ei++) {
    contextChangeEvents.push({
      stepIndex: ei * 20 + 2,
      type: 'unknown_drop',
      summary: 'unknown_drop',
      deltaTokens: -(12000 + ei * 800)
    });
  }
  contextChangeEvents.push({
    stepIndex: 196,
    type: 'model',
    summary: 'model',
    fromModel: 'Gemini 4 Hydrogen',
    toModel: 'Gemini 3.8 Flash',
    deltaTokens: 0
  });
  contextChangeEvents.push({
    stepIndex: 180,
    type: 'compaction',
    summary: '自动折叠历史上下文释放窗口空间',
    tokensSaved: 84000
  });
  contextChangeEvents.push({
    stepIndex: 256,
    type: 'cache_break',
    summary: '前缀变更触发缓存重建',
    deltaTokens: 16400
  });

  const contextFromDb = {
    source: 'host_db',
    usedTokens: 260500,
    maxTokens: 786432,
    groups: [
      { key: 'system', label: 'System Prompt', tokens: 16800 },
      { key: 'tools', label: 'MCP Tools', tokens: 21500, children: [{ label: 'read_file', tokens: 11200 }, { label: 'run_command', tokens: 10300 }] },
      { key: 'rules', label: 'Rules', tokens: 8200 },
      { key: 'skills', label: 'Skills', tokens: 5800 },
      { key: 'dialogue', label: 'Dialogue', tokens: 96200 },
      { key: 'toolResults', label: 'Tool Outputs', tokens: 61500 },
      { key: 'files', label: 'Workspace Files', tokens: 38200 },
      { key: 'thinking', label: 'Thinking Trace', tokens: 12300 }
    ]
  };

  return {
    nowMs,
    route: 'hist-109-session-test',
    sessionTitle: '云端监控服务部署与架构排障',
    timeline: {
      cascadeId: 'hist-109-session-test',
      sessionTitle: '云端监控服务部署与架构排障',
      turns,
      contextFromDb,
      contextChangeEvents,
      fileActivities,
      commandExecutions,
      executionTrace,
      agentFleetSummary: { subagents: [{ name: 'researcher', status: 'completed' }, { name: 'verifier', status: 'completed' }] }
    },
    latest: {
      actual: 260500,
      budget: 786432,
      serviceLimit: 786432,
      percent: 33.1,
      model: 'gemini-4-hydrogen',
      status: 'reported'
    },
    scan: {
      cascadeId: 'hist-109-session-test',
      steps: 432,
      userMessages: 19,
      assistantMessages: 109,
      attachments: [
        { name: 'architecture-audit.md', source: 'user', chars: 6400, readable: true }
      ]
    },
    contextFromDb
  };
}

// =========================================================================
// 1. 后端账本：21.3 小时前 109 请求历史长会话时间轴锚定与五大显示缺陷全量硬断言
// =========================================================================
test('1. buildFullSessionLedger: 历史 21.3h 长会话锚定、四源 6 轨无漏轨、同代理增长归因与事件归一化', () => {
  const payload = buildHistorical109ReqPayload();
  const ld = core.buildFullSessionLedger(payload);

  // A2: 物理空闲秒表分秒不差，同时时间轴锚定末次活动时刻而非墙上 nowMs
  assert.ok(ld.idleSec >= 76960 && ld.idleSec <= 76970, `idleSec 应约 76963s，实际 ${ld.idleSec}`);
  assert.equal(ld.isTimelineLiveAnchored, false, '历史静置会话 isTimelineLiveAnchored 必须为 false');
  assert.equal(ld.timelineAnchorMs, ld.lastActivityMs, 'timelineAnchorMs 必须等于 lastActivityMs');
  assert.ok(ld.sessionSpanSec >= 1470 && ld.sessionSpanSec <= 1550, `sessionSpanSec 应约 1472s，实际 ${ld.sessionSpanSec}`);

  const latestReq = ld.requests[0];
  assert.ok(latestReq.relSec >= -5 && latestReq.relSec <= 0, `最新请求 relSec 应位于 [-5, 0]，实际 ${latestReq.relSec}`);
  const newestStepRel = Math.max(...ld.steps.map((s) => s.endRelSec ?? s.relSec));
  assert.ok(newestStepRel >= -5 && newestStepRel <= 0.05, `最后步骤 endRelSec 应位于 [-5, 0]，实际 ${newestStepRel}`);
  assert.ok(ld.steps.every((s) => s.relSec <= 0.5 && s.relSec >= -2000), '所有历史步骤坐标均不得被墙上 nowMs 污染或飞出 -2000s');

  // A1: 完整 6 轨融合
  const lanesPresent = new Set(ld.steps.map((s) => s.lane));
  for (const lane of ['model', 'command', 'file', 'search', 'subagent', 'background']) {
    assert.ok(lanesPresent.has(lane), `steps 必须包含 ${lane} 泳道，实际已有: ${Array.from(lanesPresent).join(', ')}`);
  }
  const modelAndSubSteps = ld.steps.filter((s) => s.lane === 'model' || s.lane === 'subagent');
  assert.equal(modelAndSubSteps.length, 109, '全部 109 次模型/子代理请求必须完整入轨且与 rawTraceNodes 去重不重复');
  const maxModelStepTok = Math.max(...modelAndSubSteps.map((s) => s.tokens || 0));
  assert.ok(maxModelStepTok < 50000, `模型步骤增量 tokens 不得等于 250K+ 总上下文或断缓重传，实际最大 ${maxModelStepTok}`);
  const r95Step = modelAndSubSteps.find((s) => s.reqNum === 95);
  assert.ok(r95Step, '必须存在 R95 模型步骤');
  assert.equal(r95Step.tokens, 6000, `R95 断缓重传步骤应按真实净增 6000 统计，实际 ${r95Step.tokens}`);

  // A3: 4 点立体脉冲包络采样
  assert.equal(ld.flowSamples.length, 109 * 4, 'flowSamples 应为每次请求生成 4 个立体脉冲包络采样点');
  const maxFlowRel = Math.max(...ld.flowSamples.map((s) => s.relSec));
  assert.ok(maxFlowRel >= -5 && maxFlowRel <= 0.05, `flowSamples 最新采样点 relSec 应位于 [-5, 0]，实际 ${maxFlowRel}`);

  // A4: growthSources 彻底消除跨主/子代理相减产生的假大数与重复 R90 前缀
  const gs = ld.contextStructure.growthSources || [];
  assert.ok(gs.length > 0, '应派生有效 growthSources');
  const maxAdded = Math.max(...gs.map((g) => g.addedTokens));
  assert.ok(maxAdded < 100000, `growthSources 不得出现跨主/子代理误减产生的 >100K 假大数，实际最大 ${maxAdded}`);
  const dupPrefix = gs.filter((g) => /^R\d+\s/.test(g.label));
  assert.equal(dupPrefix.length, 0, `growthSources.label 不得带重复 Rxx 前缀: ${JSON.stringify(dupPrefix.slice(0, 3))}`);

  // A5: 全部事件归一化到标准 8 类枚举，0 裸英文 unknown_drop / model
  const validTypes = new Set(['compaction', 'injection', 'cache_break', 'retry', 'trim', 'error', 'switch', 'other']);
  for (const ev of ld.events) {
    assert.ok(validTypes.has(ev.type), `事件类型必须归一化到标准 8 类之一，实际 ${ev.type}`);
  }
  assert.equal(ld.events.filter((e) => e.type === 'trim').length, 17, '17 条 unknown_drop 应全部归一化为 trim');
  assert.equal(ld.events.filter((e) => e.type === 'switch').length, 1, '1 条 model 应归一化为 switch');
  assert.ok(ld.events.filter((e) => e.rawType === 'unknown_drop').every((e) => e.summaryNeedsLocale === true), '裸 unknown_drop 摘要必须标 summaryNeedsLocale=true');

  // A6: 源码级反扫描线禁令断言（严禁残留任何竖向/横向扫描光束与跑马灯彗星）
  assert.equal(/createSweepBeamState|drawSweepBeam|drawPathSignalComet/.test(FSP_SRC), false, 'full-session-panel.js 必须彻底清除 createSweepBeamState / drawSweepBeam / drawPathSignalComet');
});

// =========================================================================
// 2. 真实无头 Chromium 端到端硬核断言：历史长会话非空画布、跨图刷选命中、零裸英文与全 12 卡 30fps 逐帧像素差分
// =========================================================================
test('2. 真实 Chromium: 历史长会话非空波形、跨图刷选命中、一键恢复预设及全 12 卡 30fps 逐帧像素差分与后台停表', async (t) => {
  const browserBin = findBrowserExecutable();
  if (!browserBin) {
    t.skip('未检测到 Chrome / Edge 可执行文件');
    return;
  }

  const payload = buildHistorical109ReqPayload();

  // 从 i18n.js 提取 zh-CN 词条，保证与正式渲染器中文文案 100% 一致
  const zhDict = {};
  const i18nRe = /'(fsp\.[^']+|session\.widget\.[^']+|session\.tech\.[^']+)'\s*:\s*\{\s*'zh-CN'\s*:\s*"([^"]*)"/g;
  let m;
  while ((m = i18nRe.exec(I18N_SRC)) !== null) {
    zhDict[m[1]] = m[2];
  }

  const htmlPage = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 0; background: #141519; color: #ececef; font-family: "Segoe UI", "Microsoft YaHei UI", sans-serif; }
  #host { width: 1600px; min-height: 2400px; }
</style>
</head>
<body>
<div id="host"></div>
<script>
${CORE_SRC}
</script>
<script>
${FSP_SRC}
</script>
<script>
  const ZH_DICT = ${JSON.stringify(zhDict)};
  const PAYLOAD = ${JSON.stringify(payload)};
  const host = document.getElementById('host');
  host.setAttribute('data-display-mode', 'full');
  const sr = host.attachShadow({ mode: 'open' });
  const styleEl = document.createElement('style');
  styleEl.textContent = ${JSON.stringify(STYLES_SRC)};
  sr.appendChild(styleEl);

  const tplWrap = document.createElement('div');
  tplWrap.innerHTML = ${JSON.stringify(TEMPLATE_SRC)};
  const panelEl = tplWrap.querySelector('#panel') || document.createElement('div');
  panelEl.id = 'panel';
  panelEl.hidden = false;
  panelEl.style.position = 'relative';
  panelEl.style.width = '1580px';
  panelEl.style.height = '2380px';
  panelEl.style.maxHeight = 'none';
  panelEl.style.overflow = 'auto';
  panelEl.style.display = 'flex';
  panelEl.style.flexDirection = 'column';
  const sessPane = panelEl.querySelector('#pane-ctx-session');
  if (sessPane) {
    sessPane.hidden = false;
    sessPane.style.display = 'flex';
    sessPane.style.flexDirection = 'column';
    sessPane.style.flex = '1';
  }
  sr.appendChild(panelEl);

  const translate = (key, params) => {
    let txt = ZH_DICT[key] || key;
    if (params && typeof params === 'object') {
      for (const [k, v] of Object.entries(params)) {
        txt = txt.replace(new RegExp('\\\\{' + k + '\\\\}', 'g'), String(v));
      }
    }
    return txt;
  };

  window.__fspSr = sr;
  window.__fspPanel = panelEl;
  window.__fspCtrl = window.__AGFullSessionPanel.createFullSessionPanelController({
    getShadowRoot: () => sr,
    getHostEl: () => host,
    getPanelEl: () => panelEl,
    t: translate,
    getLang: () => 'zh-CN',
    isLightTheme: () => false,
    isRtl: () => false,
    getCore: () => window.__AGContextMeterCore
  });
  window.__fspCtrl.mount();
  window.__fspCtrl.updateData(PAYLOAD);
  window.__fspCtrl.layout(true);
</script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(htmlPage);
  });
  const httpPort = await getFreePort();
  await new Promise((resolve) => server.listen(httpPort, '127.0.0.1', resolve));

  const debugPort = await getFreePort();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-fsp-b6-'));
  const proc = spawn(browserBin, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${userDataDir}`,
    '--window-size=1640,2440',
    `http://127.0.0.1:${httpPort}/`
  ], { stdio: 'ignore' });

  let cdp = null;
  try {
    const targets = await waitForJson(`http://127.0.0.1:${debugPort}/json/list`, 15000);
    const pageTarget = targets.find((x) => x.type === 'page' && x.webSocketDebuggerUrl) || targets[0];
    assert.ok(pageTarget?.webSocketDebuggerUrl, '必须连上无头浏览器页签 CDP');
    cdp = new SimpleCdp(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1640,
      height: 2440,
      deviceScaleFactor: 1,
      mobile: false
    });
    // 轮询等待 18MB 级 HTML 与内联脚本在并发高负载下彻底挂载完成（超时 10s），消除固定 sleep 竞态
    const readyDeadline = Date.now() + 10000;
    let pageReady = false;
    while (Date.now() < readyDeadline) {
      try {
        pageReady = Boolean(await cdp.eval(`Boolean(window.__fspSr && window.__fspCtrl && window.__fspSr.querySelector('#fsp-card-overview-kpi'))`));
        if (pageReady) break;
      } catch { }
      await new Promise((r) => setTimeout(r, 80));
    }
    assert.equal(pageReady, true, '无头页面 window.__fspSr 与 window.__fspCtrl 必须在 10s 内挂载就绪');
    await new Promise((r) => setTimeout(r, 150));

    // A. 验证 DOM 文本无裸英文枚举、上下文来源标题口径一致、一键恢复内置预设、三块核心历史画布非空像素 > 300
    const audit = await cdp.eval(`(async () => {
      const sr = window.__fspSr;
      const ctrl = window.__fspCtrl;

      // 展开 tech-drawer 使 ipclat 与 hb 同时可见，同时把 agent-collab 拉高使 agmulti 渲染
      const techBtn = sr.querySelector('#fsp-card-tech-drawer [data-fsp-techexp="1"]');
      if (techBtn) techBtn.click();
      await new Promise((r) => setTimeout(r, 120));

      const evCardText = sr.querySelector('#fsp-card-context-events')?.textContent || '';
      const srcHeadText = sr.querySelector('#fsp-card-context-inspector .fsp-h')?.textContent || '';
      const srcTableText = sr.querySelector('#fsp-card-context-inspector .fsp-bd')?.textContent || '';
      const hasUnknownDrop = /unknown_drop/i.test(evCardText);
      const hasRawModelEnum = /\\bmodel\\s+1\\b/i.test(evCardText);
      const hasDupR90 = /R90\\s+R90/.test(srcTableText);

      // 统计画布内部波形区彩色像素数（排除左侧轴文字区与纯灰/黑背景）
      const countColoredPixels = (vKey) => {
        const cv = sr.querySelector('canvas[data-fsp-v="' + vKey + '"]');
        if (!cv || cv.width === 0 || cv.height === 0) return { found: false, colored: 0, w: 0, h: 0 };
        const ctx = cv.getContext('2d');
        const img = ctx.getImageData(0, 0, cv.width, cv.height).data;
        const xStart = Math.min(cv.width - 1, Math.max(0, Math.round(cv._axisLeft || 44)));
        let colored = 0;
        for (let y = 0; y < cv.height; y++) {
          for (let x = xStart; x < cv.width; x++) {
            const idx = (y * cv.width + x) * 4;
            const r = img[idx], g = img[idx + 1], b = img[idx + 2], a = img[idx + 3];
            if (a < 25) continue;
            const maxC = Math.max(r, g, b);
            const minC = Math.min(r, g, b);
            if (maxC - minC >= 18) colored++;
          }
        }
        return { found: true, colored, w: cv.width, h: cv.height };
      };

      // 先测 panorama 下的 trace、scope（含第 3 通道 $/min）与默认全景 M 档 reqpulse
      const pxTrace = countColoredPixels('trace');
      const pxScope = countColoredPixels('scope');
      const scopeCvEl = sr.querySelector('canvas[data-fsp-v="scope"]');
      const scopeTriMeta = (() => {
        if (!scopeCvEl || !scopeCvEl.width || !scopeCvEl.height) {
          return { found: false, tri: false, channels: [], cssH: 0, ch3Colored: 0 };
        }
        const ctx = scopeCvEl.getContext('2d');
        const img = ctx.getImageData(0, 0, scopeCvEl.width, scopeCvEl.height).data;
        const xStart = Math.min(scopeCvEl.width - 1, Math.max(0, Math.round(scopeCvEl._axisLeft || 40)));
        const yStart = Math.floor(scopeCvEl.height * 0.58);
        const yEnd = Math.floor(scopeCvEl.height * 0.90);
        let ch3Colored = 0;
        for (let y = yStart; y < yEnd; y++) {
          for (let x = xStart; x < scopeCvEl.width; x++) {
            const idx = (y * scopeCvEl.width + x) * 4;
            const r = img[idx], g = img[idx + 1], b = img[idx + 2], a = img[idx + 3];
            if (a < 25) continue;
            if (Math.max(r, g, b) - Math.min(r, g, b) >= 18) ch3Colored++;
          }
        }
        return {
          found: true,
          tri: Boolean(scopeCvEl._scopeTri),
          channels: Array.isArray(scopeCvEl._scopeChannels) ? scopeCvEl._scopeChannels : [],
          cssH: Math.round(scopeCvEl.getBoundingClientRect().height),
          ch3Colored
        };
      })();

      // 在典型桌面宽度（1360px 全景 3 列 -> request-cost 落入 M 档）验证 reqpulse 常驻 >= 30px 且有两帧动态差分
      const hostEl = document.getElementById('host');
      const prevHostW = hostEl.style.width;
      const prevPanelW = window.__fspPanel.style.width;
      hostEl.style.width = '1360px';
      window.__fspPanel.style.width = '1340px';
      ctrl.layout(true);
      await new Promise((r) => setTimeout(r, 140));
      const reqCardM = sr.querySelector('#fsp-card-request-cost');
      const reqPulseM = sr.querySelector('#fsp-card-request-cost canvas[data-fsp-v="reqpulse"]');
      const reqPulseMHeight = reqPulseM ? Math.round(reqPulseM.getBoundingClientRect().height) : 0;
      const reqCardMTier = reqCardM?.dataset?.tier || '';
      let reqPulseMDiff = -1;
      if (reqPulseM && reqPulseM.width > 0 && reqPulseM.height > 0) {
        const ctxM = reqPulseM.getContext('2d');
        const bufA = new Uint8ClampedArray(ctxM.getImageData(0, 0, reqPulseM.width, reqPulseM.height).data);
        await new Promise((r) => setTimeout(r, 320));
        const bufB = new Uint8ClampedArray(ctxM.getImageData(0, 0, reqPulseM.width, reqPulseM.height).data);
        let d = 0;
        for (let i = 0; i < bufA.length; i += 4) {
          if (bufA[i] !== bufB[i] || bufA[i + 1] !== bufB[i + 1] || bufA[i + 2] !== bufB[i + 2] || bufA[i + 3] !== bufB[i + 3]) d++;
        }
        reqPulseMDiff = d;
      }
      hostEl.style.width = prevHostW;
      window.__fspPanel.style.width = prevPanelW;
      ctrl.layout(true);
      await new Promise((r) => setTimeout(r, 120));

      // 测 agmulti（在全景或全屏打开 agent-collab 以确保呈现多轨 agmulti）
      let pxAg = countColoredPixels('agmulti');
      if (!pxAg.found) {
        ctrl.setFullscreen('agent-collab');
        await new Promise((r) => setTimeout(r, 140));
        pxAg = countColoredPixels('agmulti');
        ctrl.setFullscreen(null);
        await new Promise((r) => setTimeout(r, 140));
      }

      // 测预设栏误删内置「全景」后一键恢复按钮直接出现并可一键恢复 4 个内置预设
      const delBtn = sr.querySelector('#fsp-pbar [data-fsp-delpreset="panorama"]');
      let restoreBtnAppeared = false;
      let restoredCount = 0;
      if (delBtn) {
        delBtn.click();
        await new Promise((r) => setTimeout(r, 80));
        const rstBtn = sr.querySelector('#fsp-pbar [data-fsp-act="restorebuiltin"]');
        restoreBtnAppeared = Boolean(rstBtn);
        if (rstBtn) {
          rstBtn.click();
          await new Promise((r) => setTimeout(r, 80));
        }
        restoredCount = ctrl.getState().visiblePresetIds.length;
        ctrl.loadPreset('panorama', { persist: false });
        await new Promise((r) => setTimeout(r, 120));
      }

      return {
        hasUnknownDrop,
        hasRawModelEnum,
        hasDupR90,
        srcHeadText,
        pxTrace,
        pxScope,
        scopeTriMeta,
        reqCardMTier,
        reqPulseMHeight,
        reqPulseMDiff,
        pxAg,
        restoreBtnAppeared,
        restoredCount
      };
    })()`);

    assert.equal(audit.hasUnknownDrop, false, 'context-events DOM 必须 0 处 unknown_drop');
    assert.equal(audit.hasRawModelEnum, false, 'context-events DOM 必须 0 处未翻译 model 1');
    assert.equal(audit.hasDupR90, false, 'context-inspector 增长排行表不得重复 R90 R90');
    assert.ok(audit.srcHeadText.includes('260.5K'), `context-inspector 标题栏必须包含总占用 260.5K，实际: ${audit.srcHeadText}`);
    assert.ok(audit.pxTrace.colored > 300, `历史会话 trace 画布彩色像素应 > 300，实际 ${JSON.stringify(audit.pxTrace)}`);
    assert.ok(audit.pxScope.colored > 300, `历史会话 scope 画布彩色像素应 > 300，实际 ${JSON.stringify(audit.pxScope)}`);
    assert.equal(audit.scopeTriMeta.tri, true, `全景模式 scope 必须开启三通道示波器: ${JSON.stringify(audit.scopeTriMeta)}`);
    assert.ok(audit.scopeTriMeta.channels.includes('$/min'), `全景模式 scope 必须包含 $/min 第 3 通道: ${JSON.stringify(audit.scopeTriMeta)}`);
    assert.ok(audit.scopeTriMeta.cssH >= 58, `全景模式 scope 高度应 >= 58px，实际 ${audit.scopeTriMeta.cssH}px`);
    assert.ok(audit.scopeTriMeta.ch3Colored > 20, `全景模式 scope 第 3 通道 $/min 区域必须渲染真实彩色脉冲像素，实际 ${audit.scopeTriMeta.ch3Colored}`);
    assert.ok(audit.reqPulseMHeight >= 30, `全景 M 档 reqpulse 高度应 >= 30px (tier=${audit.reqCardMTier})，实际 ${audit.reqPulseMHeight}px`);
    assert.ok(audit.reqPulseMDiff > 0, `全景 M 档 reqpulse 两帧像素差分必须 > 0，实际 ${audit.reqPulseMDiff}`);
    assert.ok(audit.pxAg.colored > 300, `历史会话 agmulti 画布彩色像素应 > 300，实际 ${JSON.stringify(audit.pxAg)}`);
    assert.equal(audit.restoreBtnAppeared, true, '删除内置预设后预设栏尾部应直接出现一键恢复按钮');
    assert.ok(audit.restoredCount >= 4, `一键恢复后应找回全部 4 个内置预设，实际 ${audit.restoredCount}`);

    // B. 跨图时间刷选命中硬断言（trace 全屏 + scope 画布各拖选 30%~75%）
    const brushCheck = await cdp.eval(`(async () => {
      const sr = window.__fspSr;
      const ctrl = window.__fspCtrl;
      const dragBrushOnCanvas = async (cv) => {
        const rect = cv.getBoundingClientRect();
        const xStart = rect.left + (cv._axisLeft || 50) + (rect.width - (cv._axisLeft || 50) - 44) * 0.30;
        const xEnd = rect.left + (cv._axisLeft || 50) + (rect.width - (cv._axisLeft || 50) - 44) * 0.75;
        const yMid = rect.top + rect.height * 0.45;
        cv.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, composed: true, button: 0, clientX: xStart, clientY: yMid }));
        window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, composed: true, buttons: 1, clientX: (xStart + xEnd) / 2, clientY: yMid }));
        window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, composed: true, buttons: 1, clientX: xEnd, clientY: yMid }));
        window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, composed: true, button: 0, clientX: xEnd, clientY: yMid }));
        await new Promise((r) => setTimeout(r, 120));
      };

      // 1) 在「执行轨迹 全屏」拖选 30%~75%
      ctrl.setFullscreen('execution-trace');
      await new Promise((r) => setTimeout(r, 160));
      const traceCv = sr.querySelector('canvas[data-fsp-v="trace"]');
      await dragBrushOnCanvas(traceCv);
      const traceState = ctrl.getState();
      const auditRows = sr.querySelectorAll('#fsp-card-execution-trace .fsp-split2 .fsp-pane:first-child tbody tr:not(:has(.fsp-emp))').length;
      const laneRows = Array.from(sr.querySelectorAll('#fsp-card-execution-trace .fsp-split2 .fsp-pane:last-child table:first-of-type tbody tr'));
      const nonZeroLanes = laneRows.filter((tr) => Number(tr.children[1]?.textContent?.trim() || '0') > 0).length;

      // 重置并退出全屏，在 scope 画布拖选 30%~75%
      const resetBtn = sr.querySelector('#fsp-fb [data-fsp-fb="root"]');
      if (resetBtn) resetBtn.click();
      ctrl.setFullscreen(null);
      await new Promise((r) => setTimeout(r, 160));
      const scopeCv = sr.querySelector('canvas[data-fsp-v="scope"]');
      await dragBrushOnCanvas(scopeCv);
      const scopeState = ctrl.getState();

      // 清理筛选
      const resetBtn2 = sr.querySelector('#fsp-fb [data-fsp-fb="root"]');
      if (resetBtn2) resetBtn2.click();
      await new Promise((r) => setTimeout(r, 100));

      return {
        traceWinScope: traceState.winScope,
        traceMatch: traceState.matchCounts,
        auditRows,
        nonZeroLanes,
        scopeWinScope: scopeState.winScope,
        scopeMatch: scopeState.matchCounts
      };
    })()`);

    assert.equal(brushCheck.traceWinScope?.k, 'trange', 'trace 拖选应生成 trange 窗口筛选');
    assert.ok(brushCheck.traceMatch.reqs > 0 && brushCheck.traceMatch.steps > 0, `trace 刷选必须命中请求与步骤: ${JSON.stringify(brushCheck.traceMatch)}`);
    assert.ok(brushCheck.auditRows > 0, `执行轨迹全屏步骤审计表行数必须 > 0，实际 ${brushCheck.auditRows}`);
    assert.ok(brushCheck.nonZeroLanes >= 3, `通道耗时汇总非零通道数必须 >= 3，实际 ${brushCheck.nonZeroLanes}`);
    assert.equal(brushCheck.scopeWinScope?.k, 'trange', 'scope 拖选应生成 trange 窗口筛选');
    assert.ok(brushCheck.scopeMatch.reqs > 0 && brushCheck.scopeMatch.steps > 0, `scope 刷选必须命中请求与步骤: ${JSON.stringify(brushCheck.scopeMatch)}`);

    // C. 全 12 卡真 30fps 实时动态逐帧像素差分 + 隐藏态停表 0 增量硬断言
    const motionRes = await cdp.eval(`(async () => {
      const sr = window.__fspSr;
      const ctrl = window.__fspCtrl;
      const panelEl = window.__fspPanel;

      // 展开 tech-drawer 确保 ipclat 与 hb 同时在全景中渲染，等待 320ms 完成卡片高度过渡动画
      const techBtn = sr.querySelector('#fsp-card-tech-drawer [data-fsp-techexp="1"]');
      if (techBtn) techBtn.click();
      await new Promise((r) => setTimeout(r, 320));

      // 1) 测量 600ms 实测帧率（静置无新请求态）
      const t0 = performance.now();
      const f0 = ctrl.getState().motionFrameCount;
      await new Promise((r) => setTimeout(r, 600));
      const t1 = performance.now();
      const st1 = ctrl.getState();
      const f1 = st1.motionFrameCount;
      const measuredFps = Number((((f1 - f0) / ((t1 - t0) / 1000))).toFixed(2));
      const drawMs = st1.lastCanvasDrawDurationMs;

      // 2) 抓取 12 卡全量主 Canvas 在 t=120ms 与 t=480ms 两帧之间的像素差异点数
      const captureCanvases = (keys) => {
        const out = {};
        for (const k of keys) {
          const cv = sr.querySelector('canvas[data-fsp-v="' + k + '"]');
          if (!cv || cv.width === 0 || cv.height === 0) continue;
          const ctx = cv.getContext('2d');
          out[k] = {
            w: cv.width,
            h: cv.height,
            axisLeft: Math.round(cv._axisLeft || 44),
            data: new Uint8ClampedArray(ctx.getImageData(0, 0, cv.width, cv.height).data)
          };
        }
        return out;
      };
      const diffBuffers = (a, b) => {
        if (!a || !b || !a.data || !b.data || a.data.length !== b.data.length) return -1;
        let diff = 0;
        for (let i = 0; i < a.data.length; i += 4) {
          if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2] || a.data[i + 3] !== b.data[i + 3]) {
            diff++;
          }
        }
        return diff;
      };
      // 反扫描线区域检测：采样图表左中段静态历史/空白区（避开最右侧前沿呼吸光点与预测框），两帧差分必须严格为 0
      const diffStaticMidRegion = (a, b) => {
        if (!a || !b || !a.data || !b.data || a.w !== b.w || a.h !== b.h) return -1;
        const x0 = Math.min(a.w - 4, Math.max(8, a.axisLeft + 6));
        const plotW = Math.max(10, a.w - x0 - 80);
        const x1 = Math.min(a.w - 60, Math.round(x0 + plotW * 0.55));
        let diff = 0;
        for (let y = 2; y < Math.max(3, a.h - 2); y++) {
          for (let x = x0; x < x1; x++) {
            const idx = (y * a.w + x) * 4;
            if (a.data[idx] !== b.data[idx] || a.data[idx + 1] !== b.data[idx + 1] || a.data[idx + 2] !== b.data[idx + 2] || a.data[idx + 3] !== b.data[idx + 3]) {
              diff++;
            }
          }
        }
        return diff;
      };

      const panoramaKeys = ['ctxmap', 'kp0', 'reqpulse', 'trend', 'trace', 'scope', 'wfall', 'memmap', 'evline', 'fmatrix', 'ticks', 'agmulti', 'ag0', 'hb', 'ipclat'];
      await new Promise((r) => setTimeout(r, 120));
      const snapA = captureCanvases(panoramaKeys);
      await new Promise((r) => setTimeout(r, 360));
      const snapB = captureCanvases(panoramaKeys);

      const diffTable = {};
      for (const k of Object.keys(snapA)) {
        diffTable[k] = diffBuffers(snapA[k], snapB[k]);
      }
      const staticMidDiff = {
        trend: diffStaticMidRegion(snapA.trend, snapB.trend),
        trace: diffStaticMidRegion(snapA.trace, snapB.trace),
        scope: diffStaticMidRegion(snapA.scope, snapB.scope)
      };

      // 若全景中 spdist（需卡片内宽 >= 640）或 agmulti / ipclat 尚未呈现在当前列宽下，切至对应全屏待过渡完成后补测两帧差分
      if (diffTable.spdist == null) {
        ctrl.setFullscreen('timing-speed');
        await new Promise((r) => setTimeout(r, 320));
        const sA = captureCanvases(['spdist']);
        await new Promise((r) => setTimeout(r, 360));
        const sB = captureCanvases(['spdist']);
        diffTable.spdist = diffBuffers(sA.spdist, sB.spdist);
        ctrl.setFullscreen(null);
        await new Promise((r) => setTimeout(r, 320));
      }
      if (diffTable.agmulti == null) {
        ctrl.setFullscreen('agent-collab');
        await new Promise((r) => setTimeout(r, 320));
        const aA = captureCanvases(['agmulti']);
        await new Promise((r) => setTimeout(r, 360));
        const aB = captureCanvases(['agmulti']);
        diffTable.agmulti = diffBuffers(aA.agmulti, aB.agmulti);
        ctrl.setFullscreen(null);
        await new Promise((r) => setTimeout(r, 320));
      }
      if (diffTable.ipclat == null) {
        ctrl.setFullscreen('tech-drawer');
        await new Promise((r) => setTimeout(r, 320));
        const iA = captureCanvases(['ipclat']);
        await new Promise((r) => setTimeout(r, 360));
        const iB = captureCanvases(['ipclat']);
        diffTable.ipclat = diffBuffers(iA.ipclat, iB.ipclat);
        ctrl.setFullscreen(null);
        await new Promise((r) => setTimeout(r, 320));
      }

      // 3) 面板隐藏态 0% CPU 停表硬断言
      panelEl.hidden = true;
      await new Promise((r) => setTimeout(r, 150));
      const h0 = ctrl.getState().motionFrameCount;
      await new Promise((r) => setTimeout(r, 300));
      const h1 = ctrl.getState().motionFrameCount;
      panelEl.hidden = false;

      return {
        measuredFps,
        drawMs,
        diffTable,
        staticMidDiff,
        hiddenDelta: h1 - h0,
        motionMode: st1.motionMode
      };
    })()`);

    console.log('[batch6-live-motion-metrics]', JSON.stringify(motionRes));

    assert.ok(
      motionRes.measuredFps >= 20 && motionRes.measuredFps <= 36,
      `静置态实测帧率应在 20~36 fps 之间，实际 ${motionRes.measuredFps} fps`
    );
    const mustAnimate = ['ctxmap', 'kp0', 'reqpulse', 'trend', 'trace', 'scope', 'wfall', 'spdist', 'memmap', 'evline', 'fmatrix', 'ticks', 'agmulti', 'hb', 'ipclat'];
    for (const k of mustAnimate) {
      const diff = motionRes.diffTable[k];
      assert.ok(typeof diff === 'number' && diff > 0, `画布 ${k} 两帧像素差异必须 > 0，实际 ${diff}`);
    }
    for (const k of ['trend', 'trace', 'scope']) {
      assert.equal(motionRes.staticMidDiff[k], 0, `反扫描线硬断言：画布 ${k} 左中段静态历史/空白背景两帧像素差分必须严格为 0，实际 ${motionRes.staticMidDiff[k]}`);
    }
    assert.equal(motionRes.hiddenDelta, 0, `面板隐藏后 300ms 内帧增量必须严格为 0，实际 ${motionRes.hiddenDelta}`);
  } finally {
    if (cdp) cdp.close();
    try { proc.kill('SIGKILL'); } catch { }
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
});
