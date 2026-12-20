'use strict';

/**
 * 完整面板 12 张定稿重塑卡片与丝滑微动画 1:1 实装专项回归测试
 * 覆盖：
 * 1. 中性微透墨色框选令牌、零禁用词审计、分段滑动胶囊 (.fsp-vseg-ind) 与 360° 刷新旋钮动画
 * 2. 01 卡 4 阶段临界转折色折线 + 连续平滑任务进度条 (.fsp-task-pbar)
 * 3. 03 / 05 / 06 / 08 / 09 / 10 卡单维指标点击切换、自适应重拉坐标轴撑满 90% 与恢复堆叠
 * 4. 07 卡 5 视图切换（默认空间格 treemap）+ WizTree 嵌套空间格多层级点击下钻、面包屑回退与表格联动
 * 5. 11 卡索尼 Astro Bot 呆萌小机器人 SVG 微动画、明亮活力/硬核暗灰双配色、7 代理零截断完整工位编队与 4 视图切换
 * 6. 12 卡 5 种表现手法切换 + ipclat 波形拖选实时联动下方诊断明细条与右侧 #fsp-drawer 尖峰详情抽屉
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
const FSP_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/full-session-panel.js'), 'utf8');
const STYLES_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/styles.css'), 'utf8');
const TEMPLATE_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/template.html'), 'utf8');
const I18N_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/i18n.js'), 'utf8');
const CORE_SRC = fs.readFileSync(path.join(ROOT, 'lib/meter-core.js'), 'utf8');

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

function buildRich12CardsPayload() {
  const nowMs = Date.now();
  const baseTs = nowMs - 85000;
  const subRoles = ['explorer', 'architect', 'reviewer', 'tester', 'auditor', 'perf-tuner'];
  const calls = [];
  for (let i = 1; i <= 18; i++) {
    const isSub = i % 2 === 0 && (i / 2) <= subRoles.length;
    const role = isSub ? subRoles[(i / 2) - 1] : null;
    const fresh = 6000 + (i % 5) * 3200;
    const cw = i === 4 || i === 11 ? 14000 : 0;
    const cache = 22000 + i * 2800;
    const out = 900 + (i % 4) * 650;
    const think = 300 + (i % 3) * 420;
    const ctx = 32000 + i * 3100; // 最大约 87.8K，远低于 512K 上限，用于测试 03 卡自适应纵轴
    calls.push({
      callId: `c12-${i}`,
      stepIndex: i * 3,
      turnIndex: Math.ceil(i / 3),
      timestamp: baseTs + i * 4500,
      model: 'claude-sonnet-4-6',
      modelLabel: 'Claude Sonnet 4.6',
      inputTokens: fresh,
      cacheCreationInputTokens: cw,
      cacheReadTokens: cache,
      outputTokens: out,
      thinkingTokens: think,
      contextWindowTokens: ctx,
      ttftSec: 0.7 + (i % 6) * 1.1,
      streamingSec: 2.2 + (i % 5) * 1.4,
      durationSec: 4.5 + (i % 5) * 2.3,
      streamingTps: 52 + (i % 6) * 11,
      status: i === 12 ? 'failed' : (i === 18 ? 'streaming' : 'completed'),
      error: i === 12 ? 'Subagent timeout' : null,
      agentRole: isSub ? 'subagent' : 'main',
      subagentRole: role
    });
  }

  const turns = [];
  for (let ti = 1; ti <= 6; ti++) {
    turns.push({
      turnIndex: ti,
      stepIndex: ti * 9 - 6,
      userSummary: `Turn ${ti}: Refactor 12 cards visual architecture`,
      calls: calls.filter((c) => c.turnIndex === ti)
    });
  }

  const contextFromDb = {
    source: 'host_db',
    usedTokens: 88000,
    maxTokens: 512000,
    groups: [
      { key: 'system', label: 'System Instructions', tokens: 12000 },
      { key: 'tools', label: 'MCP Tool Schemas', tokens: 16000 },
      { key: 'rules', label: 'Workspace Rules', tokens: 9000 },
      { key: 'skills', label: 'Loaded Skills', tokens: 7000 },
      { key: 'dialogue', label: 'Dialogue History', tokens: 18000 },
      { key: 'toolResults', label: 'Tool Outputs', tokens: 15000 },
      { key: 'files', label: 'Active Files', tokens: 7000 },
      { key: 'thinking', label: 'Reasoning Blocks', tokens: 4000 }
    ]
  };

  const contextInventory = {
    totalTokens: 44000,
    usedTokens: 88000,
    rules: [
      { itemId: 'rule-global', name: 'AGENTS.md', tokens: 5200, enabled: true, scope: 'workspace' },
      { itemId: 'rule-style', name: 'ui-guidelines.md', tokens: 3800, enabled: true, scope: 'user' }
    ],
    skills: [
      { itemId: 'skill-a11y', name: 'accessibility-engineering', tokens: 4100, enabled: true },
      { itemId: 'skill-perf', name: 'fixing-motion-performance', tokens: 2900, enabled: true }
    ],
    mcpServers: [
      { itemId: 'mcp-figma', name: 'figma_figma', tokens: 9500, enabled: true },
      { itemId: 'mcp-canva', name: 'canva_canva', tokens: 6500, enabled: true }
    ]
  };

  const fileActivities = [
    { path: 'src/renderer/full-session-panel.js', basename: 'full-session-panel.js', primaryKind: 'write', readCount: 5, writeCount: 4, totalCount: 9, addedLines: 320, removedLines: 64, lastStepIndex: 48, operations: [{ kind: 'read', stepIndex: 6 }, { kind: 'write', stepIndex: 48 }] },
    { path: 'src/renderer/styles.css', basename: 'styles.css', primaryKind: 'write', readCount: 3, writeCount: 2, totalCount: 5, addedLines: 185, removedLines: 12, lastStepIndex: 42, operations: [{ kind: 'write', stepIndex: 42 }] },
    { path: 'src/renderer/i18n.js', basename: 'i18n.js', primaryKind: 'write', readCount: 2, writeCount: 1, totalCount: 3, addedLines: 82, removedLines: 0, lastStepIndex: 24, operations: [{ kind: 'write', stepIndex: 24 }] },
    { path: 'tests/meter-full-session-panel.test.js', basename: 'meter-full-session-panel.test.js', primaryKind: 'read', readCount: 4, writeCount: 0, totalCount: 4, addedLines: 0, removedLines: 0, lastStepIndex: 51, operations: [{ kind: 'read', stepIndex: 51 }] }
  ];

  const commandExecutions = [
    { id: 'cmd-1', stepIndex: 12, program: 'node', command: 'node scripts/check-locales.js --check', exitCode: 0, status: 'completed', durationSec: 1.4, timestamp: baseTs + 15000 },
    { id: 'cmd-2', stepIndex: 27, program: 'npm', command: 'npm run build:renderer', exitCode: 0, status: 'completed', durationSec: 3.2, timestamp: baseTs + 34000 },
    { id: 'cmd-3', stepIndex: 39, program: 'node', command: 'node --test tests/meter-v1070.test.js', exitCode: 1, status: 'failed', durationSec: 6.8, timestamp: baseTs + 52000 },
    { id: 'cmd-4', stepIndex: 45, program: 'git', command: 'git status --short', exitCode: 0, status: 'completed', durationSec: 0.35, timestamp: baseTs + 66000 },
    { id: 'cmd-5', stepIndex: 53, program: 'node', command: 'node scripts/dev-watch.js', exitCode: null, status: 'background', durationSec: 12.5, timestamp: baseTs + 78000 }
  ];

  const taskList = [
    { title: 'Sync 21 locale dictionaries', status: 'completed' },
    { title: 'Implement WizTree drill-down & Astro Bot', status: 'completed' },
    { title: 'Verify 12 cards zero regression', status: 'in_progress' },
    { title: 'Export 2x screenshots', status: 'pending' }
  ];

  const timeline = {
    cascadeId: 'sess-12cards-overhaul-001',
    sessionTitle: '12 Cards Visual & Motion Overhaul',
    turns,
    contextFromDb,
    contextChangeEvents: [
      { stepIndex: 9, type: 'injection', summary: 'Loaded workspace rules', deltaTokens: 9000 },
      { stepIndex: 33, type: 'cache_break', summary: 'Toolset updated', deltaTokens: 14000 },
      { stepIndex: 46, type: 'compaction', summary: 'Context compacted', tokensSaved: 28000 }
    ],
    fileActivities,
    commandExecutions,
    taskEvents: taskList,
    attachmentsDetail: [
      { name: 'blueprint-12cards.md', status: 'ok', chars: 8400, tokens: 2100, readable: true, reqNum: 3 }
    ]
  };

  return {
    timeline,
    contextFromDb,
    contextInventory,
    taskList,
    ipcLatencyMs: 2.4,
    latest: {
      cascadeId: 'sess-12cards-overhaul-001',
      tokens: 88000,
      maxTokens: 512000,
      model: 'claude-sonnet-4-6',
      isStreaming: true
    }
  };
}

test('1. 静态代码与词典红线审计：中性墨色框选色值、清透钴蓝令牌与零禁用词', () => {
  assert.ok(FSP_SRC.includes("selFill: 'rgba(236,236,239,0.06)'"), '深色框选填充必须为中性微透墨色 rgba(236,236,239,0.06)');
  assert.ok(FSP_SRC.includes("selStroke: 'rgba(236,236,239,0.56)'"), '深色框选描边必须为 rgba(236,236,239,0.56)');
  assert.ok(FSP_SRC.includes("selFill: 'rgba(28,29,34,0.05)'"), '浅色框选填充必须为 rgba(28,29,34,0.05)');
  assert.ok(FSP_SRC.includes("selStroke: 'rgba(28,29,34,0.46)'"), '浅色框选描边必须为 rgba(28,29,34,0.46)');
  assert.ok(FSP_SRC.includes("genCobalt: '#3B87E8'") && FSP_SRC.includes("genCobalt: '#2E74D6'"), '必须锁定清透钴蓝生成段色值');
  assert.ok(FSP_SRC.includes('function snapFspTablesToWholeRows('), '必须实现滚动表格整数行高吸附函数 snapFspTablesToWholeRows');

  // 严禁残留任何紫系色值（#8C72D8, #9B82E0, #B7A2F0, #7A5AC8, #C76293, #D56C9E, #A855F7, #8B5CF6）
  const bannedPurples = ['#8C72D8', '#9B82E0', '#B7A2F0', '#7A5AC8', '#C76293', '#D56C9E', '#A855F7', '#8B5CF6'];
  for (const hex of bannedPurples) {
    assert.equal(FSP_SRC.toUpperCase().includes(hex), false, `full-session-panel.js 严禁残留紫色色值: ${hex}`);
  }

  const forbidden = ['火焰尺', '存储舱', '元凶', '全景驾驶舱', '圣诞'];
  for (const word of forbidden) {
    assert.equal(I18N_SRC.includes(word), false, `i18n.js 严禁包含禁用词: ${word}`);
    assert.equal(FSP_SRC.includes(word), false, `full-session-panel.js 严禁包含禁用词: ${word}`);
  }
});

test('2. 真实 Chromium 端到端验收：12 卡多视图切换、WizTree 下钻、单维柱切换、Astro Bot 双配色与 12 卡波形框选抽屉联动', async (t) => {
  const browserPath = findBrowserExecutable();
  if (!browserPath) {
    t.skip('未检测到本机 Chrome/Edge 可执行文件');
    return;
  }

  const fspStart = TEMPLATE_SRC.indexOf('<div id="fsp-root"');
  const fspEnd = TEMPLATE_SRC.indexOf('<!-- 设置与系统配置');
  const fspHtml = TEMPLATE_SRC.slice(fspStart, fspEnd).replace(/<\/div>\s*$/, '');

  const localesDir = path.join(ROOT, 'src/renderer/locales');
  const localeBundlesObj = {};
  for (const lf of fs.readdirSync(localesDir).filter((f) => f.endsWith('.json')).sort()) {
    localeBundlesObj[lf.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(localesDir, lf), 'utf8'));
  }
  const i18nBundled = I18N_SRC.replace('/* @INSERT_PANEL_LOCALES */ {}', () => JSON.stringify(localeBundlesObj));
  const payload = buildRich12CardsPayload();

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>
  html, body { margin: 0; padding: 0; background: #0C0D10; color: #ECECEF; overflow: hidden; }
  #host-wrap { width: 1440px; height: 920px; overflow: auto; }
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
  window.__fspPayload = ${JSON.stringify(payload)};
  window.__rescanCount = 0;
  window.__fspCtrl = window.__AGFullSessionPanel.createFullSessionPanelController({
    getShadowRoot: () => shadow,
    getHostEl: () => host,
    getPanelEl: () => hostWrap,
    t: (k, v) => t(k, v),
    getLang: () => currentPanelLanguage,
    isLightTheme: () => host.getAttribute('data-theme') === 'light',
    isRtl: () => host.getAttribute('dir') === 'rtl',
    onTriggerRescan: () => { window.__rescanCount += 1; },
    onPersistLayout: () => {},
    getCore: () => window.__AGContextMeterCore
  });
  window.__fspCtrl.mount();
  window.__fspCtrl.updateData(Object.assign({}, window.__fspPayload, { ipcLatencyMs: 2.1 }));
  window.__fspCtrl.updateData(Object.assign({}, window.__fspPayload, { ipcLatencyMs: 21.8 }));
  window.__fspCtrl.updateData(Object.assign({}, window.__fspPayload, { ipcLatencyMs: 3.4 }));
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
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-fsp-12cards-'));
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
      '--window-size=1440,920',
      `http://127.0.0.1:${httpPort}/`
    ], { stdio: 'ignore', windowsHide: true });

    const targets = await waitForJson(`http://127.0.0.1:${debugPort}/json/list`, 12000);
    const pageTarget = targets.find((item) => item.type === 'page' && item.webSocketDebuggerUrl);
    assert.ok(pageTarget, '必须连接 Headless Chromium 页面');

    cdp = new SimpleCdp(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 920, deviceScaleFactor: 1, mobile: false });

    for (let i = 0; i < 40; i++) {
      const ok = await cdp.eval(`Boolean(window.__fspShadow && window.__fspShadow.querySelectorAll('#fsp-grid .fsp-card').length === 12)`);
      if (ok) break;
      await new Promise((r) => setTimeout(r, 80));
    }

    const res = await cdp.eval(`(async () => {
      const sh = window.__fspShadow;
      const ctrl = window.__fspCtrl;
      const waitFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const resetAll = async () => {
        const rb = sh.querySelector('#fsp-fb [data-fsp-fb="root"]');
        if (rb) rb.click();
        await waitFrame();
      };

      // 1. 卡片 01 overview-kpi：4 阶段转折色折线 + 连续进度条 .fsp-task-pbar
      await waitFrame();
      const ovCard = sh.querySelector('[data-fsp-id="overview-kpi"]');
      const hasSeg = Boolean(ovCard.querySelector('.fsp-seg'));
      const hasTaskPbar = Boolean(ovCard.querySelector('.fsp-task-pbar > i'));
      const kp0Cv = ovCard.querySelector('canvas[data-fsp-v="kp0"]');
      const kp8Cv = ovCard.querySelector('canvas[data-fsp-v="kp8"]');
      const kpStages = [...new Set([...(kp0Cv?._kpStages || []), ...(kp8Cv?._kpStages || [])])];

      // 刷新旋钮 360° 动画验证
      const rfBtn = sh.querySelector('[data-fsp-rf="context-inspector"]');
      if (rfBtn) rfBtn.click();
      await waitFrame();
      const rfSpinning = Boolean(sh.querySelector('[data-fsp-rf="context-inspector"]')?.classList.contains('fsp-spinning'));

      // 2. 卡片 03 trend-pulse：自适应纵轴 + 分类胶囊单维切换
      ctrl.setFullscreen('trend-pulse');
      await waitFrame();
      let trCv = sh.querySelector('[data-fsp-id="trend-pulse"] canvas[data-fsp-v="trend"]');
      const trendBaseTop = trCv._trendAxisTopTok;
      const firstCatPill = sh.querySelector('[data-fsp-id="trend-pulse"] .fsp-catpill');
      firstCatPill.click();
      await waitFrame();
      trCv = sh.querySelector('[data-fsp-id="trend-pulse"] canvas[data-fsp-v="trend"]');
      const trendSoloCat = trCv._trendSoloCat;
      const trendSoloTop = trCv._trendAxisTopTok;
      await resetAll();

      // 3. 卡片 05 token-breakdown：保留首画布 scope + 新增 tokbars 五维单维切换与 Y 轴重拉撑满 90%
      ctrl.setFullscreen('token-breakdown');
      await waitFrame();
      const tokCard = sh.querySelector('[data-fsp-id="token-breakdown"]');
      const tokCanvases = [...tokCard.querySelectorAll('canvas[data-fsp-v]')].map((c) => c.dataset.fspV);
      let tbCv = tokCard.querySelector('canvas[data-fsp-v="tokbars"]');
      const tbStackYMax = tbCv._tokbarsYMax;
      const thinkPill = sh.querySelector('[data-fsp-dim="token-breakdown:thinking"]');
      thinkPill.click();
      await waitFrame();
      tbCv = sh.querySelector('[data-fsp-id="token-breakdown"] canvas[data-fsp-v="tokbars"]');
      const tbSoloKey = tbCv._tokbarsSolo;
      const tbSoloYMax = tbCv._tokbarsYMax;
      sh.querySelector('[data-fsp-dim="token-breakdown:thinking"]').click();
      await waitFrame();
      tbCv = sh.querySelector('[data-fsp-id="token-breakdown"] canvas[data-fsp-v="tokbars"]');
      const tbRestoredSolo = tbCv._tokbarsSolo;

      // 4. 卡片 06 timing-speed：三阶段胶囊单维横轴自适应重拉
      ctrl.setFullscreen('timing-speed');
      await waitFrame();
      let wfCv = sh.querySelector('[data-fsp-id="timing-speed"] canvas[data-fsp-v="wfall"]');
      const wfStackXMax = wfCv._wfallXMax;
      sh.querySelector('[data-fsp-dim="timing-speed:ttft"]').click();
      await waitFrame();
      wfCv = sh.querySelector('[data-fsp-id="timing-speed"] canvas[data-fsp-v="wfall"]');
      const wfSoloKey = wfCv._wfallSolo;
      const wfSoloXMax = wfCv._wfallXMax;
      sh.querySelector('[data-fsp-dim="timing-speed:ttft"]').click();
      await waitFrame();

      // 5. 卡片 07 context-inspector：默认 treemap 空间格 + WizTree 多级点击下钻 + 面包屑回退 + 5 视图切换
      ctrl.setFullscreen('context-inspector');
      await waitFrame();
      let memCv = sh.querySelector('[data-fsp-id="context-inspector"] canvas[data-fsp-v="memmap"]');
      const ctxDefaultMode = memCv._ctxViewMode;
      const hasSlidingInd = Boolean(sh.querySelector('[data-fsp-id="context-inspector"] .fsp-vseg .fsp-vseg-ind'));
      const clickMemAt = async (fx, fy) => {
        const cvNow = sh.querySelector('[data-fsp-id="context-inspector"] canvas[data-fsp-v="memmap"]');
        const r = cvNow.getBoundingClientRect();
        const cx = r.left + r.width * fx;
        const cy = r.top + r.height * fy;
        cvNow.dispatchEvent(new MouseEvent('mousemove', { clientX: cx, clientY: cy, bubbles: true, composed: true }));
        await waitFrame();
        cvNow.dispatchEvent(new MouseEvent('mousedown', { clientX: cx, clientY: cy, button: 0, bubbles: true, composed: true }));
        window.dispatchEvent(new MouseEvent('mouseup', { clientX: cx, clientY: cy, button: 0, bubbles: true }));
        cvNow.dispatchEvent(new MouseEvent('click', { clientX: cx, clientY: cy, button: 0, bubbles: true, composed: true }));
        await waitFrame();
      };
      const crumbs0 = sh.querySelectorAll('[data-testid="fsp-wiztree-crumb"] .fsp-wz-node').length;
      const injRows0 = sh.querySelectorAll('[data-fsp-id="context-inspector"] .fsp-split3 .fsp-pane:nth-child(3) tbody tr').length;
      await clickMemAt(0.18, 0.35); // 深度 0 -> 深度 1 分区
      const crumbs1 = sh.querySelectorAll('[data-testid="fsp-wiztree-crumb"] .fsp-wz-node').length;
      await clickMemAt(0.22, 0.35); // 深度 1 -> 深度 2 分类具体条目
      const crumbs2 = sh.querySelectorAll('[data-testid="fsp-wiztree-crumb"] .fsp-wz-node').length;
      const injRows2 = sh.querySelectorAll('[data-fsp-id="context-inspector"] .fsp-split3 .fsp-pane:nth-child(3) tbody tr').length;
      await clickMemAt(0.22, 0.35); // 深度 2 -> 深度 3 条目内部构成
      const crumbs3 = sh.querySelectorAll('[data-testid="fsp-wiztree-crumb"] .fsp-wz-node').length;
      // 点击上级按钮与根面包屑回退
      sh.querySelector('[data-fsp-id="context-inspector"] [data-fsp-wz-up="1"]').click();
      await waitFrame();
      const crumbsAfterUp = sh.querySelectorAll('[data-testid="fsp-wiztree-crumb"] .fsp-wz-node').length;
      sh.querySelector('[data-fsp-id="context-inspector"] [data-fsp-wz-lv="0"]').click();
      await waitFrame();
      const crumbsAfterRoot = sh.querySelectorAll('[data-testid="fsp-wiztree-crumb"] .fsp-wz-node').length;

      const ctxModesVisited = [];
      for (const m of ['flame', 'bars', 'sankey', 'radial', 'treemap']) {
        sh.querySelector('[data-fsp-vsw="context-inspector:' + m + '"]').click();
        await waitFrame();
        const c = sh.querySelector('[data-fsp-id="context-inspector"] canvas[data-fsp-v="memmap"]');
        ctxModesVisited.push({ mode: c._ctxViewMode, brushKind: c._brush?.kind });
      }
      await resetAll();

      // 6. 卡片 08 / 09 / 10 多视图与单维切换验证
      ctrl.setFullscreen('context-events');
      await waitFrame();
      sh.querySelector('[data-fsp-vsw="context-events:bars"]').click();
      await waitFrame();
      const evBarsMode = sh.querySelector('[data-fsp-id="context-events"] canvas[data-fsp-v="evline"]')._evMode;
      sh.querySelector('[data-fsp-vsw="context-events:pulse"]').click();
      await waitFrame();

      ctrl.setFullscreen('file-radar');
      await waitFrame();
      const fileModes = [];
      for (const fm of ['tree', 'treemap', 'bars', 'fmatrix']) {
        sh.querySelector('[data-fsp-vsw="file-radar:' + fm + '"]').click();
        await waitFrame();
        const c = sh.querySelector('[data-fsp-id="file-radar"] canvas[data-fsp-v="fmatrix"]');
        if (fm === 'bars') {
          sh.querySelector('[data-fsp-dim="file-radar:added"]').click();
          await waitFrame();
        }
        const cAfter = sh.querySelector('[data-fsp-id="file-radar"] canvas[data-fsp-v="fmatrix"]');
        fileModes.push({ mode: cAfter._fileViewMode, brushKind: cAfter._brush?.kind });
      }

      ctrl.setFullscreen('command-audit');
      await waitFrame();
      let cmdCv = sh.querySelector('[data-fsp-id="command-audit"] canvas[data-fsp-v="ticks"]');
      sh.querySelector('[data-fsp-dim="command-audit:review"]').click();
      await waitFrame();
      cmdCv = sh.querySelector('[data-fsp-id="command-audit"] canvas[data-fsp-v="ticks"]');
      const cmdSoloReview = { dim: cmdCv._cmdSoloDim, yMax: cmdCv._cmdBarsYMax };
      sh.querySelector('[data-fsp-dim="command-audit:review"]').click();
      await waitFrame();
      const cmdModes = [];
      for (const cm of ['gantt', 'stream', 'butterfly', 'treemap', 'bars']) {
        sh.querySelector('[data-fsp-vsw="command-audit:' + cm + '"]').click();
        await waitFrame();
        const c = sh.querySelector('[data-fsp-id="command-audit"] canvas[data-fsp-v="ticks"]');
        cmdModes.push({ mode: c._cmdViewMode, brushKind: c._brush?.kind });
      }

      // 7. 卡片 11 agent-collab：Astro Bot 7 代理完整展示 + 双配色 + 4 视图 + children[3] 请求列保护
      ctrl.setFullscreen('agent-collab');
      await waitFrame();
      const agWrap1 = sh.querySelector('[data-fsp-id="agent-collab"] .fsp-ag-wrap');
      const defaultAgPal = agWrap1.getAttribute('data-ag-pal');
      const squadPodCount = sh.querySelectorAll('[data-testid="fsp-astro-squad-deck"] .fsp-astro-pod').length;
      const astroEyeFillCount = sh.querySelectorAll('[data-testid="fsp-astro-squad-deck"] svg.fsp-astro-svg [fill="#3CE6FF"], [data-testid="fsp-astro-squad-deck"] svg.fsp-astro-svg [stroke="#3CE6FF"]').length;
      const agReqColSum = [...sh.querySelectorAll('[data-fsp-id="agent-collab"] table.fsp-ag tbody tr')]
        .reduce((s, tr) => s + Number(tr.children[3]?.textContent || 0), 0);
      sh.querySelector('[data-fsp-agpal="agent-pal:muted"]').click();
      await waitFrame();
      const switchedAgPal = sh.querySelector('[data-fsp-id="agent-collab"] .fsp-ag-wrap').getAttribute('data-ag-pal');
      sh.querySelector('[data-fsp-agpal="agent-pal:vibrant"]').click();
      await waitFrame();
      sh.querySelector('[data-fsp-vsw="agent-collab:topology"]').click();
      await waitFrame();
      const hasTopoFlow = Boolean(sh.querySelector('[data-fsp-id="agent-collab"] .fsp-topo-flow'));
      sh.querySelector('[data-fsp-vsw="agent-collab:lanes"]').click();
      await waitFrame();
      const laneBotCount = sh.querySelectorAll('[data-fsp-id="agent-collab"] .fsp-lane-bot svg.fsp-astro-svg').length;
      sh.querySelector('[data-fsp-vsw="agent-collab:board"]').click();
      await waitFrame();
      const boardColCount = sh.querySelectorAll('[data-fsp-id="agent-collab"] .fsp-ag-board .fsp-ag-bcol').length;
      sh.querySelector('[data-fsp-vsw="agent-collab:squad"]').click();
      await waitFrame();

      // 8. 卡片 12 tech-drawer：5 种表现手法 + ipclat 波形拖选实时弹出诊断条与右侧详情抽屉
      ctrl.setFullscreen('tech-drawer');
      await waitFrame();
      sh.querySelector('[data-fsp-vsw="tech-drawer:digest"]').click();
      await waitFrame();
      const hasDigestGrid = Boolean(sh.querySelector('[data-testid="fsp-tech-digest-grid"]'));
      sh.querySelector('[data-fsp-vsw="tech-drawer:pipeline"]').click();
      await waitFrame();
      const hasPipeline = Boolean(sh.querySelector('[data-testid="fsp-tech-pipeline"]'));
      sh.querySelector('[data-fsp-vsw="tech-drawer:triage"]').click();
      await waitFrame();
      const hasTriage = Boolean(sh.querySelector('[data-testid="fsp-tech-triage"]'));
      sh.querySelector('[data-fsp-vsw="tech-drawer:classic"]').click();
      await waitFrame();

      const ipcCv = sh.querySelector('[data-fsp-id="tech-drawer"] canvas[data-fsp-v="ipclat"]');
      const ir = ipcCv.getBoundingClientRect();
      const x0 = ir.left + ir.width * 0.25;
      const x1 = ir.left + ir.width * 0.92;
      const ym = ir.top + ir.height * 0.5;
      ipcCv.dispatchEvent(new MouseEvent('mousemove', { clientX: x0, clientY: ym, bubbles: true, composed: true }));
      ipcCv.dispatchEvent(new MouseEvent('mousedown', { clientX: x0, clientY: ym, button: 0, bubbles: true, composed: true }));
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: (x0 + x1) * 0.5, clientY: ym, bubbles: true }));
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: x1, clientY: ym, bubbles: true }));
      await waitFrame();
      window.dispatchEvent(new MouseEvent('mouseup', { clientX: x1, clientY: ym, button: 0, bubbles: true }));
      await waitFrame();

      const diagBar = sh.querySelector('[data-testid="fsp-ipc-brush-diagbar"]');
      const diagBarText = diagBar ? diagBar.textContent : '';
      const drawerEl = sh.getElementById('fsp-drawer');
      const drawerOpenAfterBrush = Boolean(drawerEl && drawerEl.classList.contains('fsp-on'));
      const drawerText = drawerEl ? drawerEl.textContent : '';
      const hasSpikeTable = drawerText.includes('21.8ms') || drawerText.includes('P95');
      const hasSpikeScrollBox = Boolean(drawerEl?.querySelector('.fsp-dr-spikes-box'));
      const dbRect = drawerEl?.querySelector('.fsp-db')?.getBoundingClientRect();
      let visibleDrawerSteps = 0;
      for (const trEl of drawerEl?.querySelectorAll('table.fsp-li3 tbody tr') || []) {
        const rr = trEl.getBoundingClientRect();
        if (dbRect && rr.height > 0 && rr.top >= dbRect.top && rr.bottom <= dbRect.bottom + 1) visibleDrawerSteps += 1;
      }

      // 点击 × 一键清除框选并退出全屏检查三列平齐与零半行腰斩
      const clrBtn = sh.querySelector('[data-fsp-act="clearipcbrush"]');
      if (clrBtn) clrBtn.click();
      await waitFrame();
      const diagBarAfterClear = Boolean(sh.querySelector('[data-testid="fsp-ipc-brush-diagbar"]'));

      ctrl.setFullscreen(null);
      sh.querySelector('#fsp-drawer [data-fsp-fb="close"]')?.click();
      ctrl.loadPreset('panorama');
      ctrl.layout(true);
      await waitFrame();
      const visCards = [...sh.querySelectorAll('#fsp-grid .fsp-card')].filter((c) => c.style.display !== 'none' && c.dataset.fspId !== 'overview-kpi');
      const colBots = new Map();
      for (const c of visCards) {
        const cr = c.getBoundingClientRect();
        const ck = Math.round(cr.left / 40);
        colBots.set(ck, Math.max(colBots.get(ck) || 0, Math.round(cr.bottom)));
      }
      const botVals = [...colBots.values()];
      const colBottomDiff = botVals.length ? (Math.max(...botVals) - Math.min(...botVals)) : 0;
      let halfCutRows = 0;
      for (const bd of sh.querySelectorAll('#fsp-grid .fsp-bd')) {
        if (bd.scrollHeight <= bd.clientHeight + 1) continue;
        const br = bd.getBoundingClientRect();
        for (const rEl of bd.querySelectorAll('tbody tr')) {
          const rr = rEl.getBoundingClientRect();
          if (rr.height > 0 && rr.top < br.bottom - 1.5 && rr.bottom > br.bottom + 1.5) halfCutRows += 1;
        }
      }

      // 检查所有 table td 字号恒为 11px
      const badTdFonts = [...sh.querySelectorAll('#fsp-root table td')]
        .map((td) => getComputedStyle(td).fontSize)
        .filter((fs) => fs !== '11px');

      return {
        ov: { hasSeg, hasTaskPbar, kpStages },
        rfSpinning,
        trend: { trendBaseTop, trendSoloCat, trendSoloTop },
        tok: { tokCanvases, tbStackYMax, tbSoloKey, tbSoloYMax, tbRestoredSolo },
        wfall: { wfStackXMax, wfSoloKey, wfSoloXMax },
        ctx: { ctxDefaultMode, hasSlidingInd, crumbs0, crumbs1, crumbs2, crumbs3, crumbsAfterUp, crumbsAfterRoot, injRows0, injRows2, ctxModesVisited },
        evBarsMode,
        fileModes,
        cmd: { cmdSoloReview, cmdModes },
        ag: { defaultAgPal, switchedAgPal, squadPodCount, astroEyeFillCount, agReqColSum, hasTopoFlow, laneBotCount, boardColCount },
        tech: { hasDigestGrid, hasPipeline, hasTriage, hasDiagBar: Boolean(diagBar), diagBarText, drawerOpenAfterBrush, hasSpikeTable, hasSpikeScrollBox, visibleDrawerSteps, diagBarAfterClear },
        colBottomDiff,
        halfCutRows,
        badTdFontCount: badTdFonts.length
      };
    })()`);

    assert.equal(res.ov.hasSeg, true, '01 卡必须保留步进格 .fsp-seg');
    assert.equal(res.ov.hasTaskPbar, true, '01 卡必须渲染连续平滑任务进度条 .fsp-task-pbar');
    assert.ok(res.ov.kpStages.length >= 2, '01 卡背景折线必须包含多阶段临界转折色');
    assert.equal(res.rfSpinning, true, '刷新旋钮点击后必须挂载 360° 旋转动画类 .fsp-spinning');

    assert.ok(res.trend.trendBaseTop < 200000, `03 卡低占用会话纵轴应自适应拉低 (<200K)，实际 ${res.trend.trendBaseTop}`);
    assert.ok(Boolean(res.trend.trendSoloCat) && res.trend.trendSoloTop < res.trend.trendBaseTop, '03 卡点击分类胶囊应切换单维并进一步自适应缩放纵轴');

    assert.equal(res.tok.tokCanvases[0], 'scope', '05 卡首画布必须保持为 scope');
    assert.ok(res.tok.tokCanvases.includes('tokbars'), '05 卡必须包含逐请求五维柱状图 tokbars');
    assert.equal(res.tok.tbSoloKey, 'thinking', '05 卡点击思考胶囊应进入 thinking 单维模式');
    assert.ok(res.tok.tbSoloYMax < res.tok.tbStackYMax * 0.25, '05 卡单维模式 Y 轴必须按单一指标峰值自适应缩小撑满 90%');
    assert.equal(res.tok.tbRestoredSolo, null, '05 卡再次点击同一胶囊必须恢复五维堆叠');

    assert.equal(res.wfall.wfSoloKey, 'ttft', '06 卡点击首字胶囊应进入 ttft 单维模式');
    assert.ok(res.wfall.wfSoloXMax !== res.wfall.wfStackXMax, '06 卡单维模式横轴应按单阶段峰值重拉');

    assert.equal(res.ctx.ctxDefaultMode, 'treemap', '07 卡默认激活视图必须为空间格 treemap');
    assert.equal(res.ctx.hasSlidingInd, true, '多视图滑动胶囊必须挂载 .fsp-vseg-ind 平滑底块');
    assert.ok(res.ctx.crumbs0 === 1 && res.ctx.crumbs1 >= 2 && res.ctx.crumbs2 >= 3 && res.ctx.crumbs3 >= 4, `07 卡 WizTree 单击格子应逐级下钻面包屑: ${JSON.stringify([res.ctx.crumbs0, res.ctx.crumbs1, res.ctx.crumbs2, res.ctx.crumbs3])}`);
    assert.ok(res.ctx.injRows2 < res.ctx.injRows0, '07 卡 WizTree 下钻分类后下方注入明细表必须联动过滤');
    assert.ok(res.ctx.crumbsAfterUp < res.ctx.crumbs3 && res.ctx.crumbsAfterRoot === 1, '07 卡点击 ↑ 与根面包屑必须逐级回退');
    assert.equal(res.ctx.ctxModesVisited.every((x) => x.brushKind === 'mem'), true, '07 卡全部 5 视图均须保留 mem 拖选兼容');

    assert.equal(res.evBarsMode, 'bars', '08 卡必须支持切换至事件柱图 bars');
    assert.equal(res.fileModes.length, 4);
    assert.equal(res.fileModes.every((x) => x.brushKind === 'fmat'), true, '09 卡全部 4 视图均须保留 fmat 拖选兼容');

    assert.equal(res.cmd.cmdSoloReview.dim, 'review', '10 卡脉冲柱必须支持点击审查胶囊切换单维');
    assert.ok(res.cmd.cmdSoloReview.yMax > 0 && res.cmd.cmdSoloReview.yMax < 5, '10 卡审查单维模式纵轴应按审查耗时峰值自适应重拉');
    assert.equal(res.cmd.cmdModes.every((x) => x.brushKind === 'ticks'), true, '10 卡全部 5 视图均须保留 ticks 拖选兼容');

    assert.equal(res.ag.defaultAgPal, 'vibrant', '11 卡默认配色必须为明亮活力 vibrant');
    assert.equal(res.ag.switchedAgPal, 'muted', '11 卡必须支持切换至硬核暗灰 muted');
    assert.equal(res.ag.squadPodCount, 7, '11 卡工位编队必须 100% 完整展示全部 7 个代理，绝不截断为 5 个');
    assert.ok(res.ag.astroEyeFillCount >= 7, '11 卡每个 Astro Bot 必须渲染 #3CE6FF 发光冰蓝萌眼');
    assert.equal(res.ag.agReqColSum, 18, '11 卡 table.fsp-ag 的 children[3] 必须保持为请求数列且总和为 18');
    assert.equal(res.ag.hasTopoFlow, true, '11 卡拓扑网络必须包含双向流动连线 .fsp-topo-flow');
    assert.equal(res.ag.laneBotCount, 7, '11 卡领航泳道必须为全部 7 个代理渲染前端 Astro Bot 游标');
    assert.equal(res.ag.boardColCount, 4, '11 卡状态看板必须渲染 4 状态分组列');

    assert.equal(res.tech.hasDigestGrid && res.tech.hasPipeline && res.tech.hasTriage, true, '12 卡 5 种表现手法切换必须全部生效');
    assert.equal(res.tech.hasDiagBar, true, '12 卡 ipclat 波形框选松手后必须在波形下方实时显示框选区间诊断明细条');
    assert.ok(res.tech.diagBarText.includes('IPC') && res.tech.diagBarText.includes('16.7ms'), '12 卡框选诊断明细条必须包含 IPC/渲染统计与 16.7ms 帧预算指标');
    assert.equal(res.tech.drawerOpenAfterBrush, true, '12 卡 ipclat 波形框选松手后必须自动打开右侧 #fsp-drawer 抽屉');
    assert.equal(res.tech.hasSpikeTable, true, '右侧抽屉 trange 详情必须展示 P95 与超 16.7ms 尖峰采样时刻');
    assert.equal(res.tech.hasSpikeScrollBox, true, '右侧抽屉尖峰表必须使用紧凑整数行限高容器 .fsp-dr-spikes-box');
    assert.ok(res.tech.visibleDrawerSteps >= 4, `右侧抽屉底部匹配步骤表必须完整露出 >=4 行，实际 ${res.tech.visibleDrawerSteps}`);
    assert.equal(res.tech.diagBarAfterClear, false, '点击 × 清除按钮后框选区间诊断条必须干净收起');
    assert.ok(res.colBottomDiff <= 1, `12 卡全景三列底边必须严整平齐 (<=1px)，实际差值 ${res.colBottomDiff}px`);
    assert.equal(res.halfCutRows, 0, '完整面板内所有滚动表格必须整数行吸附，严禁出现半行水平腰斩');
    assert.equal(res.badTdFontCount, 0, '面板内所有 table td 字号必须恒为 11px');
  } finally {
    if (cdp) cdp.close();
    if (proc) {
      try { proc.kill(); } catch { }
    }
    try { server.close(); } catch { }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
});
