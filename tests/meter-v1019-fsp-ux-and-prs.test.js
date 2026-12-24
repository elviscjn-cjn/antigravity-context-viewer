'use strict';

/**
 * 完整会话面板 12 卡比例起伏、去雾、零 crosshair 四级手势、单选/框选双模协同及 PR 合入专项回归测试
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');
const { spawn } = require('node:child_process');

const core = require('../lib/meter-core');
const accounts = require('../lib/meter-accounts');
const cliLauncher = require('../lib/meter-cli-launcher');
const launcherConfig = require('../lib/launcher-config');

const ROOT = path.resolve(__dirname, '..');
const FSP_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/full-session-panel.js'), 'utf8');
const STYLES_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/styles.css'), 'utf8');
const TEMPLATE_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/template.html'), 'utf8');
const I18N_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/i18n.js'), 'utf8');
const CORE_SRC = fs.readFileSync(path.join(ROOT, 'lib', 'meter-core.js'), 'utf8');

function loadFspExports() {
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
  return ctx.__AGFullSessionPanel || ctx.window.__AGFullSessionPanel;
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

/**
 * 构造含 50 笔常规请求 + 1 笔高费/长耗时离群请求、多文件活跃矩阵、多分类宿主 DB 与完整 12 卡数据的测试会话
 */
function createOutlierAndMatrixPayload(extraCalls = 0) {
  const nowMs = 1796100600000;
  const totalCalls = 51 + extraCalls;
  const baseTs = nowMs - totalCalls * 18000;
  const calls = [];
  // 使用 gemini-2.5-pro：fresh=$1.25/M, cache=$0.125/M, out=$10/M
  // 常规低档：fresh=48000 ($0.060) + cache=40000 ($0.005) + out=1500 ($0.015) = $0.080
  // 常规中档：fresh=72000 ($0.090) + cache=80000 ($0.010) + out=2000 ($0.020) = $0.120
  // 常规高档：fresh=96000 ($0.120) + cache=80000 ($0.010) + out=3000 ($0.030) = $0.160
  // 离群峰值（第 26 笔）：fresh=1080000 ($1.350) + cache=0 + out=30000 ($0.300) = $1.650, duration=330s
  for (let i = 1; i <= totalCalls; i++) {
    const isOutlier = i === 26;
    const band = i % 3;
    const freshInput = isOutlier ? 1080000 : (band === 1 ? 48000 : (band === 2 ? 72000 : 96000));
    const cacheRead = isOutlier ? 0 : (band === 1 ? 40000 : 80000);
    const output = isOutlier ? 30000 : (band === 1 ? 1500 : (band === 2 ? 2000 : 3000));
    const thinking = Math.round(output * 0.25);
    const ttftSec = isOutlier ? 8.4 : (0.6 + (i % 5) * 0.55);
    const durationSec = isOutlier ? 330.0 : (band === 1 ? 9.2 : (band === 2 ? 15.8 : 23.4));
    const streamingSec = Math.max(1.2, durationSec - ttftSec - 1.0);
    const ctxUsed = 28000 + Math.min(155000, i * 2400);
    calls.push({
      callId: `call-out-${i}`,
      stepIndex: i * 2,
      turnIndex: Math.ceil(i / 3),
      timestamp: baseTs + i * 18000,
      model: 'gemini-2.5-pro',
      modelLabel: 'Gemini 2.5 Pro',
      inputTokens: freshInput,
      cacheReadTokens: cacheRead,
      outputTokens: output,
      thinkingTokens: thinking,
      contextWindowTokens: ctxUsed,
      ttftSec,
      streamingSec,
      durationSec,
      streamingTps: isOutlier ? 93.2 : (42 + (i % 7) * 8.5),
      status: i === 42 ? 'failed' : 'completed',
      error: i === 42 ? 'HTTP 429 rate limited' : null,
      retryCount: i === 41 ? 1 : 0,
      agentRole: i % 9 === 0 ? 'subagent' : 'main',
      subagentRole: i % 9 === 0 ? 'verifier' : null
    });
  }

  const turns = [];
  const maxTurn = Math.ceil(totalCalls / 3);
  for (let ti = 1; ti <= maxTurn; ti++) {
    const tCalls = calls.filter((c) => c.turnIndex === ti);
    turns.push({
      turnIndex: ti,
      stepIndex: tCalls[0]?.stepIndex || ti * 6,
      userSummary: `第 ${ti} 轮：检查多卡比例与手势交互`,
      calls: tCalls
    });
  }

  const contextFromDb = {
    source: 'host_db',
    usedTokens: 138000,
    maxTokens: 200000,
    groups: [
      { key: 'system', label: 'System Prompt', tokens: 12000 },
      { key: 'tools', label: 'MCP Tools', tokens: 18000, children: [{ label: 'read_file', tokens: 9000 }, { label: 'edit_file', tokens: 9000 }] },
      { key: 'rules', label: 'Rules & Instructions', tokens: 8000 },
      { key: 'skills', label: 'Skills', tokens: 6000 },
      { key: 'dialogue', label: 'User & Assistant Messages', tokens: 34000 },
      { key: 'toolResults', label: 'Tool Outputs', tokens: 28000 },
      { key: 'files', label: 'Workspace Files', tokens: 22000 },
      { key: 'thinking', label: 'Thinking Trace', tokens: 10000 }
    ]
  };

  // 8 个文件分布在不同时间片（步数 2..102），确保 fmatrix 同时存在活跃格与空白底格
  const fileSpecs = [
    { name: 'alpha.js', steps: [4, 6], kind: 'write', r: 1, w: 2 },
    { name: 'beta.js', steps: [16, 18], kind: 'write', r: 1, w: 2 },
    { name: 'gamma.css', steps: [30, 32], kind: 'read', r: 2, w: 0 },
    { name: 'delta.html', steps: [44, 46], kind: 'write', r: 0, w: 2 },
    { name: 'epsilon.js', steps: [58, 60], kind: 'read', r: 2, w: 0 },
    { name: 'zeta.js', steps: [72, 74], kind: 'write', r: 1, w: 1 },
    { name: 'eta.json', steps: [86, 88], kind: 'read', r: 2, w: 0 },
    { name: 'theta.md', steps: [98, 100], kind: 'write', r: 0, w: 2 }
  ];
  const fileActivities = fileSpecs.map((f) => ({
    path: `src/renderer/${f.name}`,
    basename: f.name,
    primaryKind: f.kind,
    readCount: f.r,
    writeCount: f.w,
    totalCount: f.r + f.w,
    addedLines: f.w * 24,
    removedLines: f.w * 4,
    lastStepIndex: f.steps[f.steps.length - 1],
    operations: f.steps.map((stIdx) => ({ kind: f.kind, stepIndex: stIdx }))
  }));

  const timeline = {
    cascadeId: 'sess-ux-regression-001',
    turns,
    contextFromDb,
    contextChangeEvents: [
      { stepIndex: 20, type: 'injection', summary: '载入规则上下文', deltaTokens: 6500 },
      { stepIndex: 52, type: 'cache_break', summary: '提示词前缀变动触发缓存重建', deltaTokens: 14200 },
      { stepIndex: 82, type: 'compaction', summary: '历史上下文压缩释放窗口', tokensSaved: 36000 }
    ],
    fileActivities,
    commandExecutions: [
      { id: 'cmd-a', stepIndex: 14, program: 'npm', command: 'npm run build:renderer', exitCode: 0, status: 'completed', durationSec: 1.6, timestamp: baseTs + 120000 },
      { id: 'cmd-b', stepIndex: 48, program: 'node', command: 'node scripts/check-clean.js --no-release', exitCode: 0, status: 'completed', durationSec: 1.1, timestamp: baseTs + 420000 },
      { id: 'cmd-c', stepIndex: 84, program: 'node', command: 'node --test meter-accounts.test.js', exitCode: 1, status: 'failed', durationSec: 2.8, timestamp: baseTs + 740000 }
    ],
    attachmentsDetail: [
      { name: 'report-sample.md', status: 'ok', chars: 5200, tokens: 1400, readable: true, reqNum: 5 },
      { name: 'snapshot-meta.json', status: 'ok', chars: 1800, tokens: 520, readable: true, reqNum: 12 }
    ]
  };

  const latest = {
    cascadeId: 'sess-ux-regression-001',
    tokens: 138000,
    maxTokens: 200000,
    percent: 69.0,
    model: 'gemini-2.5-pro',
    status: 'reported'
  };

  const scan = {
    cascadeId: 'sess-ux-regression-001',
    steps: totalCalls * 2,
    userMessages: maxTurn,
    assistantMessages: totalCalls,
    attachments: [
      { name: 'report-sample.md', source: 'user', chars: 5200, readable: true, reqNum: 5 },
      { name: 'snapshot-meta.json', source: 'user', chars: 1800, readable: true, reqNum: 12 }
    ],
    unknownFiles: 0,
    groups: {
      system: { low: 11000, high: 13000 },
      definitions: { low: 17000, high: 19000 },
      user: { low: 15000, high: 18000 },
      assistant: { low: 16000, high: 19000 },
      tools: { low: 25000, high: 30000 },
      thinking: { low: 9000, high: 11000 }
    }
  };

  return { nowMs, timeline, latest, scan, contextFromDb };
}

// =========================================================================
// 1. 算法与 PR 合入集成校验：抗离群比例函数、PR #256/#257 能力及 #242 双槽位凭据
// =========================================================================
test('1. 抗离群比例函数 computeRobustPulseRatio、PR #256/#257 入口与 #242 CLI 双槽位凭据', async () => {
  const fsp = loadFspExports();
  assert.equal(typeof fsp.computeRobustPulseRatio, 'function', '必须导出 computeRobustPulseRatio');

  // 50 笔常规值 (0.08 / 0.12 / 0.16) + 1 笔离群值 (1.65)
  const sample = [];
  for (let i = 0; i < 50; i++) {
    sample.push(i % 3 === 0 ? 0.08 : (i % 3 === 1 ? 0.12 : 0.16));
  }
  sample.push(1.65);
  sample.sort((a, b) => a - b);

  assert.equal(fsp.computeRobustPulseRatio(0, sample), 0);
  assert.equal(fsp.computeRobustPulseRatio(-1, sample), 0);
  const r08 = fsp.computeRobustPulseRatio(0.08, sample);
  const r12 = fsp.computeRobustPulseRatio(0.12, sample);
  const r16 = fsp.computeRobustPulseRatio(0.16, sample);
  const rOut = fsp.computeRobustPulseRatio(1.65, sample);

  assert.ok(r08 >= 0.45 && r08 <= 0.68, `0.08 比例应落在饱满可见区间 [0.45, 0.68]，实际 ${r08}`);
  assert.ok(r12 > r08 + 0.08, `0.12 (${r12}) 必须显著高于 0.08 (${r08})`);
  assert.ok(r16 > r12 + 0.08 && r16 <= 0.805, `0.16 (${r16}) 应贴近 P90 上界 0.80 且高于 0.12`);
  assert.ok(rOut > 0.95 && rOut <= 1.0, `离群峰值 1.65 应落在顶部压缩带 (0.95, 1.0]，实际 ${rOut}`);

  // 无离群均匀序列
  const flat = [0.10, 0.12, 0.14, 0.16, 0.18];
  const fLow = fsp.computeRobustPulseRatio(0.10, flat);
  const fHigh = fsp.computeRobustPulseRatio(0.18, flat);
  assert.ok(fLow > 0.4 && fHigh === 1, `无离群序列应温和非线性映射: low=${fLow}, high=${fHigh}`);

  // PR #256 Windows 重启辅助模块与导出核验
  assert.equal(typeof launcherConfig.relaunchDesktopHost, 'function', 'PR #256 relaunchDesktopHost 必须可用');

  // PR #257 非实时缓存态判定与待重启和解辅助核验
  assert.equal(typeof accounts.isNonLiveQuotaCacheResult, 'function', 'PR #257 isNonLiveQuotaCacheResult 必须可用');
  assert.equal(accounts.isNonLiveQuotaCacheResult({ ok: true, cacheHit: true, source: 'disk_cache' }), true);

  // #242 CLI 双槽位隔离凭据同步落盘核验
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cli-dual-slot-'));
  try {
    const stateDir = path.join(tmpDir, 'state');
    const profilesDir = path.join(tmpDir, 'profiles');
    fs.mkdirSync(stateDir, { recursive: true });
    const mgr = accounts.getSharedAccountsManager({ stateDir, forceNew: true });
    mgr.saveStore({
      version: 1,
      activeEmail: 'alpha@example.com',
      accounts: {
        'alpha@example.com': {
          email: 'alpha@example.com',
          credential: {
            accessToken: 'ya29.alpha-token-demo',
            refreshToken: '1//alpha-refresh-demo',
            expiresAt: Date.now() + 3600000
          }
        }
      }
    });
    const prof = await cliLauncher.resolveCliAccountProfile('alpha@example.com', {
      stateDir,
      cliProfilesDir: profilesDir,
      skipRefresh: true
    });
    assert.equal(prof.ok, true);
    assert.equal(prof.isolated, true);
    assert.ok(fs.existsSync(prof.tokenFile), '传统槽位 antigravity-oauth-token 必须落盘');
    assert.ok(fs.existsSync(prof.unifiedTokenFile), '统一槽位 antigravity-unified-oauth-token 必须同步落盘');
    assert.ok(fs.existsSync(prof.standaloneTokenFile), '独立槽位 jetski-standalone-oauth-token 必须同步落盘');
    assert.equal(
      fs.readFileSync(prof.tokenFile, 'utf8'),
      fs.readFileSync(prof.unifiedTokenFile, 'utf8'),
      '双槽位隔离凭据 payload 必须完全一致'
    );
    assert.equal(
      fs.readFileSync(prof.tokenFile, 'utf8'),
      fs.readFileSync(prof.standaloneTokenFile, 'utf8'),
      'standalone 隔离凭据 payload 必须完全一致'
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// =========================================================================
// 2. 真实无头 Chromium 端到端验证：reqpulse 像素起伏、KPI 去雾、12 卡零 crosshair 四级手势与单选/框选双模协同
// =========================================================================
test('2. 真实 Chromium: reqpulse 抗离群像素高度、KPI 零雾气、12 卡零 crosshair 四级手势与 fmatrix/memmap/wfall/spdist 双模交互', async (t) => {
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
  const payload1 = createOutlierAndMatrixPayload(0);
  const payload2 = createOutlierAndMatrixPayload(1);

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>
  html, body { margin: 0; padding: 0; background: #181818; color: #ececef; overflow: hidden; }
  #host-wrap { width: 1080px; height: 900px; overflow: auto; }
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
  window.__fspPayload1 = ${JSON.stringify(payload1)};
  window.__fspPayload2 = ${JSON.stringify(payload2)};
  window.__fspCtrl = window.__AGFullSessionPanel.createFullSessionPanelController({
    getShadowRoot: () => shadow,
    getHostEl: () => host,
    getPanelEl: () => hostWrap,
    t: (k, v) => t(k, v),
    getLang: () => currentPanelLanguage,
    isLightTheme: () => host.getAttribute('data-theme') === 'light',
    isRtl: () => host.getAttribute('dir') === 'rtl',
    onPersistLayout: () => {},
    getCore: () => window.__AGContextMeterCore
  });
  window.__fspCtrl.mount();
  window.__fspCtrl.updateData(window.__fspPayload1);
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
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-fsp-ux-'));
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
      '--window-size=1600,1000',
      `http://127.0.0.1:${httpPort}/`
    ], { stdio: 'ignore', windowsHide: true });

    const targets = await waitForJson(`http://127.0.0.1:${debugPort}/json/list`, 12000);
    const pageTarget = targets.find((item) => item.type === 'page' && item.webSocketDebuggerUrl);
    assert.ok(pageTarget, '必须发现 Headless 页面 CDP 目标');

    cdp = new SimpleCdp(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });

    for (let attempt = 0; attempt < 40; attempt++) {
      try {
        const ready = await cdp.eval(`Boolean(window.__fspCtrl && window.__fspShadow && window.__fspShadow.querySelectorAll('#fsp-grid .fsp-card').length > 0)`);
        if (ready) break;
      } catch (e) {
        if (!/Execution context was destroyed/i.test(String(e && e.message))) throw e;
      }
      await new Promise((r) => setTimeout(r, 100));
    }

    const report = await cdp.eval(`(async () => {
      const sh = window.__fspShadow;
      const waitFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const rootEl = sh.getElementById('fsp-root');

      const resetFilters = async () => {
        const rb = sh.querySelector('#fsp-fb [data-fsp-fb="root"]');
        if (rb) rb.click();
        await waitFrame();
      };

      const dispatchHover = async (cv, rx, ry) => {
        const rect = cv.getBoundingClientRect();
        const cx = rect.left + rx;
        const cy = rect.top + ry;
        cv.dispatchEvent(new MouseEvent('mousemove', { clientX: cx, clientY: cy, bubbles: true, composed: true }));
        await waitFrame();
        return {
          cursor: getComputedStyle(cv).cursor,
          hit: cv._hit || null,
          brushKind: cv._brush ? cv._brush.kind : null
        };
      };

      const dispatchClick = async (cv, rx, ry, shiftKey = false) => {
        const rect = cv.getBoundingClientRect();
        const cx = rect.left + rx;
        const cy = rect.top + ry;
        cv.dispatchEvent(new MouseEvent('mousemove', { clientX: cx, clientY: cy, shiftKey, bubbles: true, composed: true }));
        cv.dispatchEvent(new MouseEvent('mousedown', { clientX: cx, clientY: cy, button: 0, shiftKey, bubbles: true, composed: true }));
        window.dispatchEvent(new MouseEvent('mouseup', { clientX: cx, clientY: cy, button: 0, shiftKey, bubbles: true, composed: true }));
        cv.dispatchEvent(new MouseEvent('click', { clientX: cx, clientY: cy, button: 0, shiftKey, bubbles: true, composed: true }));
        await waitFrame();
      };

      const dispatchDrag = async (cv, rx0, ry0, rx1, ry1) => {
        const rect = cv.getBoundingClientRect();
        const x0 = rect.left + rx0;
        const y0 = rect.top + ry0;
        const x1 = rect.left + rx1;
        const y1 = rect.top + ry1;
        cv.dispatchEvent(new MouseEvent('mousemove', { clientX: x0, clientY: y0, bubbles: true, composed: true }));
        cv.dispatchEvent(new MouseEvent('mousedown', { clientX: x0, clientY: y0, button: 0, bubbles: true, composed: true }));
        window.dispatchEvent(new MouseEvent('mousemove', { clientX: (x0 + x1) * 0.5, clientY: (y0 + y1) * 0.5, bubbles: true }));
        window.dispatchEvent(new MouseEvent('mousemove', { clientX: x1, clientY: y1, bubbles: true }));
        await waitFrame();
        const duringCursor = getComputedStyle(cv).cursor;
        const duringRootCursor = getComputedStyle(rootEl).cursor;
        const duringBrushingCls = rootEl.classList.contains('fsp-brushing');
        window.dispatchEvent(new MouseEvent('mouseup', { clientX: x1, clientY: y1, button: 0, bubbles: true }));
        await waitFrame();
        const afterCursor = getComputedStyle(cv).cursor;
        const afterBrushingCls = rootEl.classList.contains('fsp-brushing');
        return {
          duringCursor,
          duringRootCursor,
          duringBrushingCls,
          afterCursor,
          afterBrushingCls,
          state: window.__fspCtrl.getState()
        };
      };

      // ======================== A. reqpulse 离群样本柱高像素对比 ========================
      window.__fspWrap.style.width = '1080px';
      window.__fspCtrl.loadPreset('panorama');
      window.__fspCtrl.layout(true);
      await sleep(360);
      await waitFrame();
      const readPulseStats = () => {
        const cv = sh.querySelector('[data-fsp-id="request-cost"] canvas[data-fsp-v="reqpulse"]');
        const g = cv?._pulseGeom;
        if (!cv || !g || !g.bars?.length) return null;
        const regular = g.bars.filter((b) => b.costUSD > 0 && b.costUSD < 0.5);
        const lowGroup = regular.filter((b) => b.costUSD <= 0.095);
        const highGroup = regular.filter((b) => b.costUSD >= 0.145);
        const outlier = g.bars.find((b) => b.costUSD >= 1.0);
        const avg = (arr, k) => arr.length ? Number((arr.reduce((a, x) => a + x[k], 0) / arr.length).toFixed(2)) : 0;
        const minRegCostPx = regular.length ? Number(Math.min(...regular.map((b) => b.costPx)).toFixed(2)) : 0;
        const minRegDurPx = regular.length ? Number(Math.min(...regular.map((b) => b.durPx)).toFixed(2)) : 0;
        const maxCost = Math.max(...g.bars.map((b) => b.costUSD || 0));
        const maxDur = Math.max(...g.bars.map((b) => b.durSec || 0));
        const naiveLowCostPx = maxCost > 0 ? Number(((0.08 / maxCost) * g.upMaxH).toFixed(2)) : 0;
        const naiveLowDurPx = maxDur > 0 ? Number(((9.2 / maxDur) * g.dnMaxH).toFixed(2)) : 0;
        return {
          tier: rootEl.getAttribute('data-fsp-tier'),
          pulseH: Math.round(cv.getBoundingClientRect().height),
          upMaxH: Number(g.upMaxH.toFixed(2)),
          dnMaxH: Number(g.dnMaxH.toFixed(2)),
          barCount: g.bars.length,
          lowCostPx: avg(lowGroup, 'costPx'),
          highCostPx: avg(highGroup, 'costPx'),
          outlierCostPx: outlier ? Number(outlier.costPx.toFixed(2)) : 0,
          lowDurPx: avg(lowGroup, 'durPx'),
          highDurPx: avg(highGroup, 'durPx'),
          outlierDurPx: outlier ? Number(outlier.durPx.toFixed(2)) : 0,
          minRegCostPx,
          minRegDurPx,
          minRegCostRatio: Number((minRegCostPx / Math.max(1, g.upMaxH)).toFixed(3)),
          minRegDurRatio: Number((minRegDurPx / Math.max(1, g.dnMaxH)).toFixed(3)),
          naiveLowCostPx,
          naiveLowDurPx
        };
      };
      const pulseL = readPulseStats();

      window.__fspWrap.style.width = '1480px';
      window.__fspCtrl.loadPreset('cost_perf');
      window.__fspCtrl.layout(true);
      await waitFrame();
      const pulseXL = readPulseStats();

      window.__fspCtrl.loadPreset('panorama');
      window.__fspCtrl.layout(true);
      await waitFrame();

      window.__fspCtrl.setFullscreen('request-cost');
      await waitFrame();
      const pulseFS = readPulseStats();
      window.__fspCtrl.setFullscreen(null);
      await waitFrame();

      // ======================== B. 总览 KPI 去雾 & 类名解耦 ========================
      window.__fspCtrl.updateData(window.__fspPayload2);
      await waitFrame();
      const kpiBsAfterUpdate = [...sh.querySelectorAll('[data-fsp-id="overview-kpi"] .fsp-k b')];
      const bumpCount = kpiBsAfterUpdate.filter((b) => b.classList.contains('fsp-kpi-bump')).length;
      const legacyFlCount = kpiBsAfterUpdate.filter((b) => b.classList.contains('fsp-fl')).length;
      const kpiNormalStyles = kpiBsAfterUpdate.map((b) => ({
        text: b.textContent,
        cls: b.className,
        textShadow: getComputedStyle(b).textShadow,
        filter: getComputedStyle(b).filter
      }));

      // 联动选中态（让蓝色语义文字出现）检查全部蓝色与语义文字
      window.__fspCtrl.applyAction('req:5');
      await waitFrame();
      const kpiScopedStyles = [...sh.querySelectorAll('[data-fsp-id="overview-kpi"] .fsp-k b')].map((b) => ({
        text: b.textContent,
        textShadow: getComputedStyle(b).textShadow,
        filter: getComputedStyle(b).filter
      }));
      const semanticEls = [...sh.querySelectorAll('#fsp-root .fsp-fc, #fsp-root .fsp-ru, #fsp-root .fsp-wa, #fsp-root .fsp-bad, #fsp-root .fsp-ok')];
      const semanticBadShadows = semanticEls
        .map((el) => ({ cls: el.className, textShadow: getComputedStyle(el).textShadow }))
        .filter((x) => x.textShadow !== 'none');
      await resetFilters();

      // 还原为 payload1 以保持固定样本数
      window.__fspCtrl.updateData(window.__fspPayload1);
      await waitFrame();

      // ======================== C. 全部 12 卡手势矩阵与矮画布防裁切浮窗 ========================
      const cardIds = window.__AGFullSessionPanel.FULL_PANEL_CARD_META.map((c) => c.id);
      const cursorMatrix = [];
      let anyCrosshair = false;

      // 检查总览 KPI 卡片（12 个 KPI 格 + .fsp-kbg + ctxmap）
      const kpiCells = [...sh.querySelectorAll('[data-fsp-id="overview-kpi"] .fsp-k > div')];
      const kpiBrushKbgs = [...sh.querySelectorAll('[data-fsp-id="overview-kpi"] .fsp-k > div[data-fsp-brush="1"] .fsp-kbg')];
      const kpiCellCursors = [...new Set(kpiCells.map((el) => getComputedStyle(el).cursor))];
      const kpiKbgCursors = [...new Set(kpiBrushKbgs.map((el) => getComputedStyle(el).cursor))];
      if (kpiCellCursors.includes('crosshair') || kpiKbgCursors.includes('crosshair')) anyCrosshair = true;

      // 验证矮画布 ctxmap (13px) 悬停时启用 DOM 防裁切浮窗 #fsp-ftip
      const ctxMapCv = sh.querySelector('[data-fsp-id="overview-kpi"] canvas[data-fsp-v="ctxmap"]');
      let floatTipCheck = null;
      if (ctxMapCv) {
        const cr = ctxMapCv.getBoundingClientRect();
        await dispatchHover(ctxMapCv, Math.min(24, cr.width * 0.15), cr.height * 0.5);
        const ftip = sh.getElementById('fsp-ftip');
        const tr = ftip ? ftip.getBoundingClientRect() : null;
        const rr = rootEl.getBoundingClientRect();
        floatTipCheck = {
          canvasH: Math.round(cr.height),
          tipActive: Boolean(ftip && ftip.classList.contains('fsp-on')),
          pointerEvents: ftip ? getComputedStyle(ftip).pointerEvents : null,
          textLen: (ftip?.textContent || '').trim().length,
          withinRoot: Boolean(tr && tr.left >= rr.left - 2 && tr.right <= rr.right + 2 && tr.top >= rr.top - 2)
        };
        ctxMapCv.dispatchEvent(new MouseEvent('mouseleave', { bubbles: true }));
        await waitFrame();
      }

      const getLiveCv = (cid, v) => sh.querySelector('[data-fsp-id="' + cid + '"] canvas[data-fsp-v="' + v + '"]');

      // 遍历全部 12 卡（在 FS 视图下确保所有子画布均展开可测）
      for (const cid of cardIds) {
        window.__fspCtrl.setFullscreen(cid);
        await waitFrame();
        const card = sh.querySelector('[data-fsp-id="' + cid + '"]');
        const cvKeys = [...card.querySelectorAll('canvas[data-fsp-v]')].map((c) => c.getAttribute('data-fsp-v'));
        const cardEntry = { cardId: cid, canvases: [] };
        for (const v of cvKeys) {
          let cv = getLiveCv(cid, v);
          if (!cv) continue;
          const rect = cv.getBoundingClientRect();
          if (rect.width < 4 || rect.height < 4) continue;
          const initCursor = getComputedStyle(cv).cursor;
          const observed = new Set([initCursor]);
          let hitCursor = null;
          let blankCursor = null;
          const isSpark = cv.classList.contains('fsp-ags');

          if (!isSpark) {
            // 先尝试精确命中点（如 fmatrix 活跃格），再补充网格采样
            const probePoints = [];
            if (v === 'fmatrix' && cv._brush?.activeCells?.length) {
              const ac = cv._brush.activeCells[0];
              probePoints.push([ac.x + ac.w * 0.5, ac.y + ac.h * 0.5]);
            }
            const gridFracs = [
              [0.08, 0.25], [0.16, 0.4], [0.24, 0.55], [0.34, 0.3], [0.42, 0.6],
              [0.5, 0.5], [0.58, 0.35], [0.68, 0.5], [0.76, 0.65], [0.86, 0.4],
              [0.92, 0.88], [0.95, 0.15]
            ];
            for (const [fx, fy] of gridFracs) {
              probePoints.push([rect.width * fx, rect.height * fy]);
            }
            if (v === 'ticks' || v === 'trace' || v === 'evline') {
              for (let fx = 0.04; fx <= 0.96; fx += 0.03) {
                probePoints.push([rect.width * fx, rect.height * 0.18]);
                probePoints.push([rect.width * fx, rect.height * 0.5]);
              }
            }
            for (const [px, py] of probePoints) {
              const r = await dispatchHover(cv, px, py);
              observed.add(r.cursor);
              if (r.hit && !hitCursor) hitCursor = r.cursor;
              if (!r.hit && !blankCursor) blankCursor = r.cursor;
              if (hitCursor && blankCursor) break;
            }
          }

          let dragCursor = null;
          let rootDragCursor = null;
          const liveBrushKind = cv._brush ? cv._brush.kind : null;
          if (cv._brush && !isSpark) {
            const isVertical = cv._brush.kind === 'wfallRows';
            const isSpdist = cv._brush.kind === 'spdist';
            const dr = isVertical
              ? await dispatchDrag(cv, rect.width * 0.5, rect.height * 0.28, rect.width * 0.5, rect.height * 0.72)
              : (isSpdist
                ? await dispatchDrag(cv, rect.width * 0.58, rect.height * 0.5, rect.width * 0.85, rect.height * 0.5)
                : await dispatchDrag(cv, rect.width * 0.35, rect.height * 0.5, rect.width * 0.58, rect.height * 0.5));
            dragCursor = dr.duringCursor;
            rootDragCursor = dr.duringRootCursor;
            observed.add(dr.duringCursor);
            observed.add(dr.duringRootCursor);
            await resetFilters();
            cv = getLiveCv(cid, v);
            if (cv) observed.add(getComputedStyle(cv).cursor);
          }

          if (cv) {
            cv.dispatchEvent(new MouseEvent('mouseleave', { bubbles: true }));
            await waitFrame();
          }
          if ([...observed].includes('crosshair')) anyCrosshair = true;
          cardEntry.canvases.push({
            v,
            brushKind: liveBrushKind,
            initCursor,
            hitCursor,
            blankCursor,
            dragCursor,
            rootDragCursor,
            pointerEvents: cv ? getComputedStyle(cv).pointerEvents : 'auto',
            observed: [...observed]
          });
        }

        const liveCard = sh.querySelector('[data-fsp-id="' + cid + '"]');
        if (cid === 'agent-collab') {
          const agSparks = [...liveCard.querySelectorAll('canvas.fsp-ags')];
          cardEntry.agSparkCount = agSparks.length;
          cardEntry.agSparkClean = agSparks.every((c) => getComputedStyle(c).pointerEvents === 'none' && c._brush === null && c._hit === null);
        }
        if (cid === 'tech-drawer') {
          const staticTrs = [...liveCard.querySelectorAll('table.fsp-tbl tbody tr:not([data-fsp-f])')];
          const actionTrs = [...liveCard.querySelectorAll('table.fsp-tbl tbody tr[data-fsp-f]')];
          cardEntry.staticRowCount = staticTrs.length;
          cardEntry.staticRowCursors = [...new Set(staticTrs.map((tr) => getComputedStyle(tr).cursor))];
          cardEntry.actionRowCount = actionTrs.length;
          cardEntry.actionRowCursors = [...new Set(actionTrs.map((tr) => getComputedStyle(tr).cursor))];
        }
        cursorMatrix.push(cardEntry);
      }
      window.__fspCtrl.setFullscreen(null);
      await resetFilters();
      await waitFrame();

      // ======================== D. 重点卡片单选 + 框选双模验证 ========================
      // D1. 卡片 9 fmatrix：舒适格宽、空白格无假命中、活跃格单选、Shift 多格合并 fset、再点取消、2D 矩形框选
      window.__fspCtrl.setFullscreen('file-radar');
      await waitFrame();
      let fmatCv = getLiveCv('file-radar', 'fmatrix');
      const fb = fmatCv._brush;
      const activeSet = new Set((fb.activeCells || []).map((c) => c.fi + ',' + c.bi));
      const rhFmat = fb.ph / Math.max(1, fb.rows);
      const firstActive = (fb.activeCells || [])[0];
      const fmatGeom = {
        cols: fb.cols,
        rows: fb.rows,
        slotW: Number(fb.slotW.toFixed(2)),
        drawCellW: firstActive ? Number(firstActive.w.toFixed(2)) : 0,
        activeCells: (fb.activeCells || []).length
      };
      // 找一个空白格坐标与两个不同文件的活跃格坐标
      let blankCoord = null;
      const activeByFile = [];
      for (let fi = 0; fi < fb.cols; fi++) {
        for (let bi = 0; bi < fb.rows; bi++) {
          const key = fi + ',' + bi;
          if (!activeSet.has(key) && !blankCoord) {
            blankCoord = { fi, bi, cx: fb.x0 + fi * fb.slotW + fb.slotW * 0.5, cy: bi * rhFmat + rhFmat * 0.5 };
          }
        }
      }
      for (const c of (fb.activeCells || [])) {
        if (!activeByFile.some((a) => a.fi === c.fi)) {
          activeByFile.push({ fi: c.fi, bi: c.bi, cx: c.x + c.w * 0.5, cy: c.y + c.h * 0.5, w: c.w, h: c.h, name: c.fn });
        }
      }
      const findActiveCell = (cvRef, targetFn) => {
        const list = cvRef?._brush?.activeCells || [];
        const c = targetFn ? list.find((item) => item.fn === targetFn) : list[0];
        return c ? { fi: c.fi, bi: c.bi, cx: c.x + c.w * 0.5, cy: c.y + c.h * 0.5, w: c.w, h: c.h, name: c.fn } : null;
      };
      const blankHover = blankCoord ? await dispatchHover(fmatCv, blankCoord.cx, blankCoord.cy) : null;
      const cellA = activeByFile[0];
      const cellB = activeByFile[1];
      const hoverA = await dispatchHover(fmatCv, cellA.cx, cellA.cy);
      await dispatchClick(fmatCv, cellA.cx, cellA.cy, false);
      const afterSingleA = window.__fspCtrl.getState();
      // 每次交互后抽屉展开/收起可能改变画布宽度，重新查询最新活 canvas 与活跃格当前坐标
      fmatCv = getLiveCv('file-radar', 'fmatrix');
      const liveB1 = findActiveCell(fmatCv, cellB.name);
      await dispatchClick(fmatCv, liveB1.cx, liveB1.cy, true);
      const afterShiftB = window.__fspCtrl.getState();
      fmatCv = getLiveCv('file-radar', 'fmatrix');
      const liveA2 = findActiveCell(fmatCv, cellA.name);
      await dispatchClick(fmatCv, liveA2.cx, liveA2.cy, true);
      const afterShiftUnselectA = window.__fspCtrl.getState();
      fmatCv = getLiveCv('file-radar', 'fmatrix');
      const liveB2 = findActiveCell(fmatCv, cellB.name);
      await dispatchClick(fmatCv, liveB2.cx, liveB2.cy, false);
      const afterToggleOffB = window.__fspCtrl.getState();

      // 2D 矩形框选：框住前两个文件的活跃格（排除后半文件）
      fmatCv = getLiveCv('file-radar', 'fmatrix');
      const fbNow = fmatCv._brush;
      const rhNow = fbNow.ph / Math.max(1, fbNow.rows);
      const liveA3 = findActiveCell(fmatCv, cellA.name);
      const liveB3 = findActiveCell(fmatCv, cellB.name);
      const rectX0 = Math.max(fbNow.x0 + 1, Math.min(liveA3.cx, liveB3.cx) - fbNow.slotW * 0.45);
      const rectX1 = Math.min(fbNow.x0 + fbNow.pw - 1, Math.max(liveA3.cx, liveB3.cx) + fbNow.slotW * 0.45);
      const rectY0 = Math.max(1, Math.min(liveA3.cy, liveB3.cy) - rhNow * 0.45);
      const rectY1 = Math.min(fbNow.ph - 1, Math.max(liveA3.cy, liveB3.cy) + rhNow * 0.45);
      const fmat2dRes = await dispatchDrag(fmatCv, rectX0, rectY0, rectX1, rectY1);
      await resetFilters();

      // D2. 卡片 7 memmap：多行折行精确 mrange（row0 col2 -> row1 col5）+ 单格 cat 与 Shift 单格 mrange
      window.__fspCtrl.setFullscreen('context-inspector');
      await waitFrame();
      let memCv = getLiveCv('context-inspector', 'memmap');
      const memPoint = (cvRef, col, row) => {
        const b = cvRef._brush;
        return {
          x: b.x0 + (col + 0.5) * (b.pw / b.cols),
          y: b.y0 + (row + 0.5) * (b.ph / b.rows),
          b
        };
      };
      const m0Col = 2;
      const m0Row = 0;
      const p0 = memPoint(memCv, m0Col, m0Row);
      const m1Col = Math.min(p0.b.cols - 1, 5);
      const m1Row = Math.min(p0.b.rows - 1, 1);
      // 单格点击（普通 -> cat:*）
      await dispatchClick(memCv, p0.x, p0.y, false);
      const memSingleCat = window.__fspCtrl.getState().chain.map((x) => x.k + ':' + x.v);
      await resetFilters();
      // Shift 单格点击 -> 精确单格 mrange
      memCv = getLiveCv('context-inspector', 'memmap');
      const pShift = memPoint(memCv, m0Col, m0Row);
      await dispatchClick(memCv, pShift.x, pShift.y, true);
      const memShiftCell = window.__fspCtrl.getState().winScope;
      await resetFilters();
      // 多行折行拖选
      memCv = getLiveCv('context-inspector', 'memmap');
      const pDrag0 = memPoint(memCv, m0Col, m0Row);
      const pDrag1 = memPoint(memCv, m1Col, m1Row);
      const mb = pDrag0.b;
      const memDragRes = await dispatchDrag(memCv, pDrag0.x, pDrag0.y, pDrag1.x, pDrag1.y);
      const expectedIdx0 = m0Row * mb.cols + m0Col;
      const expectedIdx1 = m1Row * mb.cols + m1Col;
      const expectedMemVal = (expectedIdx0 * mb.unit) + '-' + ((expectedIdx1 + 1) * mb.unit);
      await resetFilters();

      // D3. 卡片 6 timing-speed：无「无框选」文案，wfall 单选+纵向多行拖选，spdist 左柱点击+右曲线单选+横向拖选
      window.__fspCtrl.setFullscreen('timing-speed');
      await waitFrame();
      const timeCard = sh.querySelector('[data-fsp-id="timing-speed"]');
      const timeHeadText = timeCard.querySelector('.fsp-h')?.textContent || '';
      let wfallCv = getLiveCv('timing-speed', 'wfall');
      const wr = wfallCv.getBoundingClientRect();
      await dispatchClick(wfallCv, wr.width * 0.4, wfallCv._brush.topH + wfallCv._brush.rh * 1.5, false);
      const wfallClickState = window.__fspCtrl.getState().chain.map((x) => x.k + ':' + x.v);
      await resetFilters();
      wfallCv = getLiveCv('timing-speed', 'wfall');
      const wfallDragRes = await dispatchDrag(
        wfallCv,
        wr.width * 0.45,
        wfallCv._brush.topH + wfallCv._brush.rh * 0.5,
        wr.width * 0.45,
        wfallCv._brush.topH + wfallCv._brush.rh * 4.5
      );
      await resetFilters();

      let spdistCv = getLiveCv('timing-speed', 'spdist');
      const sr = spdistCv.getBoundingClientRect();
      // 右侧速度曲线单击与横向拖选
      await dispatchClick(spdistCv, sr.width * 0.72, sr.height * 0.5, false);
      const spRightClickState = window.__fspCtrl.getState().chain.map((x) => x.k + ':' + x.v);
      await resetFilters();
      spdistCv = getLiveCv('timing-speed', 'spdist');
      const spRightDragRes = await dispatchDrag(spdistCv, sr.width * 0.56, sr.height * 0.5, sr.width * 0.88, sr.height * 0.5);
      await resetFilters();
      // 左侧 TTFT 柱点击（扫描左侧直方图找到慢首字柱或非空柱）
      spdistCv = getLiveCv('timing-speed', 'spdist');
      const srNow = spdistCv.getBoundingClientRect();
      let spLeftClickHit = null;
      let spLeftClickResult = null;
      for (let fx = 0.42; fx >= 0.02; fx -= 0.02) {
        const hv = await dispatchHover(spdistCv, srNow.width * fx, srNow.height * 0.55);
        if (hv.hit) {
          spLeftClickHit = hv.hit;
          await dispatchClick(spdistCv, srNow.width * fx, srNow.height * 0.55, false);
          const sNow = window.__fspCtrl.getState();
          spLeftClickResult = {
            chain: sNow.chain.map((x) => x.k + ':' + x.v),
            winScope: sNow.winScope
          };
          await resetFilters();
          break;
        }
      }

      // D4. 7px 灵敏点击/框选防误吞 + unmatchedAlpha 阻尼过渡
      window.__fspCtrl.setFullscreen('request-cost');
      await sleep(260);
      await waitFrame();
      const rpCv = getLiveCv('request-cost', 'reqpulse');
      const rpr = rpCv.getBoundingClientRect();
      const alphaBefore = window.__fspCtrl.getState().unmatchedAlpha;
      const jitterX = rpr.left + rpr.width * 0.5;
      const jitterY = rpr.top + rpr.height * 0.5;
      rpCv.dispatchEvent(new MouseEvent('mousemove', { clientX: jitterX, clientY: jitterY, bubbles: true, composed: true }));
      rpCv.dispatchEvent(new MouseEvent('mousedown', { clientX: jitterX, clientY: jitterY, button: 0, bubbles: true, composed: true }));
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: jitterX + 4, clientY: jitterY + 1, bubbles: true }));
      window.dispatchEvent(new MouseEvent('mouseup', { clientX: jitterX + 4, clientY: jitterY + 1, button: 0, bubbles: true }));
      rpCv.dispatchEvent(new MouseEvent('click', { clientX: jitterX + 4, clientY: jitterY + 1, button: 0, bubbles: true, composed: true }));
      await waitFrame();
      const afterJitterClick = window.__fspCtrl.getState().chain.map((x) => x.k + ':' + x.v);
      await sleep(260);
      await waitFrame();
      const alphaAfter = window.__fspCtrl.getState().unmatchedAlpha;
      await resetFilters();

      return {
        pulseL,
        pulseXL,
        pulseFS,
        kpi: { bumpCount, legacyFlCount, kpiNormalStyles, kpiScopedStyles, semanticBadShadows },
        gestures: { anyCrosshair, kpiCellCursors, kpiKbgCursors, floatTipCheck, cursorMatrix },
        fmatrix: {
          fmatGeom,
          blankHover,
          hoverA,
          cellAName: cellA.name,
          cellBName: cellB.name,
          afterSingleA: afterSingleA.chain.map((x) => x.k + ':' + x.v),
          afterShiftB: afterShiftB.winScope,
          afterShiftUnselectA: afterShiftUnselectA.chain.map((x) => x.k + ':' + x.v),
          afterToggleOffB: afterToggleOffB.chain.map((x) => x.k + ':' + x.v),
          fmat2dScope: fmat2dRes.state.winScope,
          fmat2dDuringCursor: fmat2dRes.duringCursor
        },
        memmap: {
          rows: mb.rows,
          cols: mb.cols,
          unit: mb.unit,
          memSingleCat,
          memShiftCell,
          memDragScope: memDragRes.state.winScope,
          expectedMemVal
        },
        timing: {
          timeHeadText,
          wfallClickState,
          wfallDragScope: wfallDragRes.state.winScope,
          spRightClickState,
          spRightDragScope: spRightDragRes.state.winScope,
          spLeftClickHit,
          spLeftClickResult
        },
        afterJitterClick,
        alphaMotion: { alphaBefore, alphaAfter }
      };
    })()`);

    // 输出结构化实测数据供验收回执直接核对
    console.log('[fsp-ux-metrics] ' + JSON.stringify({
      pulseL: report.pulseL,
      pulseXL: report.pulseXL,
      pulseFS: report.pulseFS,
      kpiShadowSample: report.kpi.kpiNormalStyles.slice(0, 4),
      kpiScopedShadowCount: report.kpi.kpiScopedStyles.filter((s) => s.textShadow !== 'none').length,
      anyCrosshair: report.gestures.anyCrosshair,
      kpiCellCursors: report.gestures.kpiCellCursors,
      kpiKbgCursors: report.gestures.kpiKbgCursors,
      floatTipCheck: report.gestures.floatTipCheck,
      fmatrix: report.fmatrix,
      memmap: report.memmap,
      timing: report.timing
    }));
    console.log('[fsp-cursor-matrix] ' + JSON.stringify(report.gestures.cursorMatrix));

    // A. 断言 reqpulse 离群样本柱高像素与多档高度
    assert.ok(report.pulseL.pulseH >= 52, `L 档 reqpulse 高度必须 >= 52px，实际 ${report.pulseL.pulseH}px`);
    assert.ok(report.pulseXL.pulseH >= 70, `XL 档 reqpulse 高度必须 >= 70px，实际 ${report.pulseXL.pulseH}px`);
    assert.ok(report.pulseFS.pulseH >= 120, `FS 档 reqpulse 高度必须 >= 120px，实际 ${report.pulseFS.pulseH}px`);
    assert.ok(report.pulseL.minRegCostRatio >= 0.25, `L 档常规费用柱像素占比必须 >= 25%，实际 ${report.pulseL.minRegCostRatio}`);
    assert.ok(report.pulseL.minRegDurRatio >= 0.25, `L 档常规耗时柱像素占比必须 >= 25%，实际 ${report.pulseL.minRegDurRatio}`);
    assert.ok(report.pulseL.highCostPx - report.pulseL.lowCostPx >= 2.5, `L 档 $0.16 (${report.pulseL.highCostPx}px) 与 $0.08 (${report.pulseL.lowCostPx}px) 必须有明显像素差`);
    assert.ok(report.pulseXL.highCostPx - report.pulseXL.lowCostPx >= 4.0, `XL 档 $0.16 (${report.pulseXL.highCostPx}px) 与 $0.08 (${report.pulseXL.lowCostPx}px) 必须有明显像素差`);
    assert.ok(report.pulseFS.highCostPx - report.pulseFS.lowCostPx >= 8.0, `FS 档 $0.16 (${report.pulseFS.highCostPx}px) 与 $0.08 (${report.pulseFS.lowCostPx}px) 必须有明显像素差`);

    // B. 断言总览 KPI 零雾气与类名解耦
    assert.ok(report.kpi.bumpCount >= 1, '数值更新后必须使用新微动效类 .fsp-kpi-bump');
    assert.equal(report.kpi.legacyFlCount, 0, 'KPI 数字绝不得挂接 .fsp-fl 类名');
    for (const s of [...report.kpi.kpiNormalStyles, ...report.kpi.kpiScopedStyles]) {
      assert.equal(s.textShadow, 'none', `KPI 数字 ${s.text} 的 textShadow 必须为 none，实际 ${s.textShadow}`);
      assert.equal(s.filter, 'none', `KPI 数字 ${s.text} 的 filter 必须为 none，实际 ${s.filter}`);
    }
    assert.equal(report.kpi.semanticBadShadows.length, 0, `全面板语义文字不得含 textShadow: ${JSON.stringify(report.kpi.semanticBadShadows)}`);

    // C. 断言 12 卡零 crosshair 四级手势与矮画布 DOM 防裁切浮窗
    assert.equal(report.gestures.anyCrosshair, false, '全部 12 张卡片任何状态下都不得出现 crosshair 光标');
    assert.deepEqual(report.gestures.kpiCellCursors, ['pointer'], 'KPI 指标格光标必须为 pointer');
    assert.deepEqual(report.gestures.kpiKbgCursors, ['grab'], 'KPI 底部可拖选迷你图光标必须为 grab');
    assert.equal(report.gestures.floatTipCheck?.tipActive, true, '矮画布 ctxmap 悬停时必须启用 DOM 浮窗 #fsp-ftip');
    assert.equal(report.gestures.floatTipCheck?.pointerEvents, 'none', 'DOM 浮窗必须设置 pointer-events: none');
    assert.equal(report.gestures.floatTipCheck?.withinRoot, true, 'DOM 浮窗必须完整位于面板内不被裁切');

    const agEntry = report.gestures.cursorMatrix.find((c) => c.cardId === 'agent-collab');
    assert.ok(agEntry && agEntry.agSparkCount > 0 && agEntry.agSparkClean, '卡片 11 行内火花线必须禁用指针与独立手势');
    const techEntry = report.gestures.cursorMatrix.find((c) => c.cardId === 'tech-drawer');
    assert.ok(techEntry && techEntry.staticRowCount > 0, '卡片 12 必须包含静态诊断行');
    assert.deepEqual(techEntry.staticRowCursors, ['default'], '卡片 12 无 data-fsp-f 静态行必须为 default 光标');
    assert.ok(techEntry.actionRowCount > 0 && techEntry.actionRowCursors.every((c) => c === 'pointer'), '卡片 12 可点击附件行必须为 pointer 光标');

    for (const card of report.gestures.cursorMatrix) {
      for (const cv of card.canvases) {
        assert.equal(cv.observed.includes('crosshair'), false, `${card.cardId}/${cv.v} 不得出现 crosshair`);
        if (cv.hitCursor) assert.equal(cv.hitCursor, 'pointer', `${card.cardId}/${cv.v} 命中元素时必须为 pointer`);
        if (cv.brushKind && cv.dragCursor) {
          assert.equal(cv.dragCursor, 'grabbing', `${card.cardId}/${cv.v} 拖选中必须为 grabbing`);
          assert.equal(cv.rootDragCursor, 'grabbing', `${card.cardId}/${cv.v} 拖选中面板根必须为 grabbing`);
        }
      }
    }

    // D1. 断言卡片 9 fmatrix 单选 + Shift 多选 + 再点取消 + 2D 矩形框选
    assert.ok(report.fmatrix.fmatGeom.slotW >= 12, `fmatrix 列宽必须 >= 12px，实际 ${report.fmatrix.fmatGeom.slotW}px`);
    assert.equal(report.fmatrix.blankHover?.hit, null, 'fmatrix 空白格不得生成假命中 _hit');
    assert.equal(report.fmatrix.blankHover?.cursor, 'grab', 'fmatrix 空白格光标应为 grab 供按住框选');
    assert.equal(report.fmatrix.hoverA?.cursor, 'pointer', 'fmatrix 活跃格悬停光标应为 pointer');
    assert.deepEqual(report.fmatrix.afterSingleA, [`file:${report.fmatrix.cellAName}`]);
    assert.equal(report.fmatrix.afterShiftB?.k, 'fset');
    assert.ok(
      String(report.fmatrix.afterShiftB?.v || '').includes(report.fmatrix.cellAName)
        && String(report.fmatrix.afterShiftB?.v || '').includes(report.fmatrix.cellBName),
      `Shift 点击第二格必须合并进 fset: ${JSON.stringify(report.fmatrix.afterShiftB)}`
    );
    assert.deepEqual(report.fmatrix.afterShiftUnselectA, [`file:${report.fmatrix.cellBName}`], 'Shift 再点已选格应仅移除该格');
    assert.deepEqual(report.fmatrix.afterToggleOffB, [], '再次单击已选格应取消筛选');
    assert.equal(report.fmatrix.fmat2dDuringCursor, 'grabbing');
    assert.equal(report.fmatrix.fmat2dScope?.k, 'fset');
    const f2dList = String(report.fmatrix.fmat2dScope?.v || '').split(',').filter(Boolean);
    assert.ok(f2dList.includes(report.fmatrix.cellAName) && f2dList.includes(report.fmatrix.cellBName), `2D 矩形框选必须命中矩形内活跃文件: ${JSON.stringify(f2dList)}`);
    assert.equal(f2dList.includes('theta.md'), false, '2D 矩形框选不得误选矩形外文件');

    // D2. 断言卡片 7 memmap 多行折行精确 mrange 无错位
    assert.ok(report.memmap.rows >= 2, 'memmap 全屏必须为多行网格');
    assert.ok(report.memmap.memSingleCat.some((x) => x.startsWith('cat:')), 'memmap 普通单格点击应选中分类');
    assert.equal(report.memmap.memShiftCell?.k, 'mrange', 'memmap Shift 单格点击应锁定单格 mrange');
    assert.equal(report.memmap.memDragScope?.k, 'mrange');
    assert.equal(report.memmap.memDragScope?.v, report.memmap.expectedMemVal, `多行折行拖选地址区间必须精确为 ${report.memmap.expectedMemVal}，实际 ${report.memmap.memDragScope?.v}`);

    // D3. 断言卡片 6 timing-speed 补齐单选与框选且无「无框选」字样
    assert.equal(report.timing.timeHeadText.includes('无框选'), false, '耗时与速度卡头部不得再拼接「无框选」');
    assert.ok(report.timing.wfallClickState.some((x) => x.startsWith('req:')), 'wfall 单击行必须单选 req:N');
    assert.equal(report.timing.wfallDragScope?.k, 'range', 'wfall 纵向拖选必须产出 range 区间');
    assert.ok(report.timing.spRightClickState.some((x) => x.startsWith('req:')), 'spdist 右侧速度曲线单击必须单选 req:N');
    assert.equal(report.timing.spRightDragScope?.k, 'range', 'spdist 右侧速度曲线横向拖选必须产出 range 区间');
    assert.ok(report.timing.spLeftClickHit && (report.timing.spLeftClickResult?.chain?.length > 0 || Boolean(report.timing.spLeftClickResult?.winScope)), 'spdist 左侧 TTFT 直方图单击必须触发筛选');

    // D4. 断言 4px 轻抖点击不被 brush 吞掉 + 非匹配项阻尼过渡生效
    assert.ok(report.afterJitterClick.some((x) => x.startsWith('req:')), `4px 轻抖松手必须触发单选，实际 ${JSON.stringify(report.afterJitterClick)}`);
    assert.ok(report.alphaMotion.alphaBefore > 0.9 && report.alphaMotion.alphaAfter < 0.35, `筛选后 unmatchedAlpha 应平滑阻尼降至约 0.22，实际 before=${report.alphaMotion.alphaBefore}, after=${report.alphaMotion.alphaAfter}`);
  } finally {
    if (cdp) cdp.close();
    if (proc) {
      try { proc.kill(); } catch { }
    }
    try { server.close(); } catch { }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
});
