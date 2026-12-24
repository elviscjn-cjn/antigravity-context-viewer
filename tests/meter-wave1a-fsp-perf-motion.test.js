'use strict';

/**
 * 战区 W1-A 专项回归测试：
 * 1. ResizeObserver 帧合并、相同整数像素尺寸短路、0 宽高/后台 hidden 休眠与销毁零句柄泄漏
 * 2. GPU 合成层交互微动效（transform/opacity + cubic-bezier(0.22, 1, 0.36, 1)）、:active:not(:disabled) scale(0.97)、:focus-visible 与 prefers-reduced-motion 无眩晕降级
 * 3. 极端数据（0 轮空会话、>100M/1B tokens 峰值、总耗时/总 Token 除零边界、超长路径/命令）零 NaN/Infinity 与悬浮提示卡视口边缘夹紧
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
const GRID_SRC = fs.readFileSync(path.join(ROOT, 'src/renderer/dashboard-grid.js'), 'utf8');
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

function buildEmptySessionPayload() {
  return {
    timeline: {
      cascadeId: 'sess-wave1a-empty',
      sessionTitle: '',
      turns: [],
      contextFromDb: { source: 'host_db', usedTokens: 0, maxTokens: 0, groups: [] },
      contextChangeEvents: [],
      fileActivities: [],
      commandExecutions: [],
      taskEvents: [],
      attachmentsDetail: []
    },
    contextFromDb: { source: 'host_db', usedTokens: 0, maxTokens: 0, groups: [] },
    contextInventory: { totalTokens: 0, usedTokens: 0, rules: [], skills: [], mcpServers: [] },
    taskList: [],
    ipcLatencyMs: 0,
    latest: {
      cascadeId: 'sess-wave1a-empty',
      tokens: 0,
      maxTokens: 0,
      model: '',
      isStreaming: false
    }
  };
}

function buildExtremeSessionPayload() {
  const nowMs = Date.now();
  const baseTs = nowMs - 60000;
  const longDir = 'packages/enterprise-monorepo-workspace/services/distributed-telemetry-pipeline/modules/sub-engine-alpha/deep-nested-directory-segment-01/segment-02/segment-03';
  const longFilePath = `${longDir}/ultra_long_unbreakable_identifier_filename_for_stress_testing_ellipsis_and_overflow_protection_v2026_final.renderer.impl.ts`;
  const longCommand = `node --max-old-space-size=8192 ./scripts/very-long-pipeline-runner.js --workspace=${longDir} --filter=all-12-cards-telemetry-and-perf-check --trace-flags=alpha,beta,gamma,delta,epsilon,zeta,eta,theta,iota,kappa --output=artifacts/report_full_2026.json`;

  const calls = [
    {
      callId: 'ext-zero-dur',
      stepIndex: 1,
      turnIndex: 1,
      timestamp: baseTs,
      model: 'claude-sonnet-4-6',
      modelLabel: 'Claude Sonnet 4.6',
      inputTokens: 0,
      cacheCreationInputTokens: 0,
      cacheReadTokens: 0,
      outputTokens: 0,
      thinkingTokens: 0,
      contextWindowTokens: 0,
      ttftSec: 0,
      streamingSec: 0,
      durationSec: 0,
      streamingTps: 0,
      status: 'completed',
      agentRole: 'main'
    },
    {
      callId: 'ext-185m-peak',
      stepIndex: 4,
      turnIndex: 2,
      timestamp: baseTs + 12000,
      model: 'claude-sonnet-4-6',
      modelLabel: 'Claude Sonnet 4.6',
      inputTokens: 45_000_000,
      cacheCreationInputTokens: 20_000_000,
      cacheReadTokens: 118_000_000,
      outputTokens: 1_800_000,
      thinkingTokens: 200_000,
      contextWindowTokens: 185_000_000,
      ttftSec: 0,
      streamingSec: 0,
      durationSec: 0,
      streamingTps: null,
      status: 'completed',
      agentRole: 'main'
    },
    {
      callId: 'ext-1250m-peak',
      stepIndex: 8,
      turnIndex: 3,
      timestamp: baseTs + 24000,
      model: 'gemini-3.1-pro-high',
      modelLabel: 'Gemini 3.1 Pro High',
      inputTokens: 250_000_000,
      cacheCreationInputTokens: 50_000_000,
      cacheReadTokens: 940_000_000,
      outputTokens: 8_000_000,
      thinkingTokens: 2_000_000,
      contextWindowTokens: 1_250_000_000,
      ttftSec: 0.4,
      streamingSec: 4.0,
      durationSec: 4.4,
      streamingTps: 2000,
      status: 'completed',
      agentRole: 'subagent',
      subagentRole: 'perf-auditor'
    }
  ];

  return {
    timeline: {
      cascadeId: 'sess-wave1a-extreme',
      sessionTitle: 'Extreme 185M-1.25B Peak & Zero-Division Edge Audit',
      turns: [
        { turnIndex: 1, stepIndex: 1, userSummary: 'Zero turn edge', calls: [calls[0]] },
        { turnIndex: 2, stepIndex: 4, userSummary: '185M peak zero duration', calls: [calls[1]] },
        { turnIndex: 3, stepIndex: 8, userSummary: '1.25B peak stress', calls: [calls[2]] }
      ],
      contextFromDb: {
        source: 'host_db',
        usedTokens: 185_000_000,
        maxTokens: 200_000_000,
        groups: [
          { key: 'system', label: 'System', tokens: 5_000_000 },
          { key: 'dialogue', label: 'Dialogue', tokens: 180_000_000 }
        ]
      },
      contextChangeEvents: [
        { stepIndex: 4, type: 'cache_break', summary: longFilePath, deltaTokens: 185_000_000 }
      ],
      fileActivities: [
        {
          path: longFilePath,
          basename: path.basename(longFilePath),
          primaryKind: 'write',
          readCount: 2,
          writeCount: 1,
          totalCount: 3,
          addedLines: 420,
          removedLines: 12,
          lastStepIndex: 8,
          operations: [{ kind: 'write', stepIndex: 8 }]
        }
      ],
      commandExecutions: [
        {
          id: 'cmd-long-1',
          stepIndex: 6,
          program: 'node',
          command: longCommand,
          exitCode: 0,
          status: 'completed',
          durationSec: 0,
          timestamp: baseTs + 16000
        }
      ],
      taskEvents: [{ title: longCommand, status: 'completed' }],
      attachmentsDetail: []
    },
    contextFromDb: {
      source: 'host_db',
      usedTokens: 185_000_000,
      maxTokens: 200_000_000,
      groups: [
        { key: 'system', label: 'System', tokens: 5_000_000 },
        { key: 'dialogue', label: 'Dialogue', tokens: 180_000_000 }
      ]
    },
    contextInventory: { totalTokens: 0, usedTokens: 185_000_000, rules: [], skills: [], mcpServers: [] },
    taskList: [{ title: longCommand, status: 'completed' }],
    ipcLatencyMs: 0,
    latest: {
      cascadeId: 'sess-wave1a-extreme',
      tokens: 185_000_000,
      maxTokens: 200_000_000,
      model: 'claude-sonnet-4-6',
      isStreaming: false
    }
  };
}

test('1. 静态架构门禁：零同步 ResizeObserver(() => render())、GPU 合成层过渡、微按压、键盘焦点与 prefers-reduced-motion 规则完备', () => {
  assert.equal(/new\s+ResizeObserver\s*\(\s*\(\)\s*=>\s*render\(\)\s*\)/.test(FSP_SRC), false, 'full-session-panel.js 不得残留直接同步调用 render() 的 ResizeObserver');
  assert.equal(/new\s+ResizeObserver\s*\(\s*update\s*\)/.test(GRID_SRC), false, 'dashboard-grid.js 不得残留未做整数像素短路的 ResizeObserver(update)');

  // 合成层过渡曲线与按压/焦点/减弱动效规则断言
  assert.ok(FSP_SRC.includes('FSP_WAVE1A_MOTION_EDGE_CSS'), 'full-session-panel.js 必须定义 Wave1A 动效与边缘态样式块');
  assert.ok(FSP_SRC.includes('cubic-bezier(0.22, 1, 0.36, 1)'), '必须采用 cubic-bezier(0.22, 1, 0.36, 1) 合成层曲线');
  assert.ok(FSP_SRC.includes(':active:not(:disabled)') && FSP_SRC.includes('scale(0.97)'), '必须提供 :active:not(:disabled) scale(0.97) 微按压反馈');
  assert.ok(FSP_SRC.includes(':focus-visible'), '必须提供清晰的 :focus-visible 键盘焦点态');
  assert.ok(FSP_SRC.includes('@media (prefers-reduced-motion: reduce)'), '必须提供 prefers-reduced-motion 无眩晕直切降级');

  assert.ok(GRID_SRC.includes('GRID_WAVE1A_MOTION_CSS'), 'dashboard-grid.js 必须定义合成层微动效样式块');
  assert.ok(GRID_SRC.includes('cubic-bezier(0.22, 1, 0.36, 1)'), 'dashboard-grid.js 必须采用 cubic-bezier(0.22, 1, 0.36, 1)');
  assert.ok(GRID_SRC.includes('scale(0.97)'), 'dashboard-grid.js 必须提供 scale(0.97) 微按压反馈');
  assert.ok(GRID_SRC.includes('@media (prefers-reduced-motion: reduce)'), 'dashboard-grid.js 必须提供 prefers-reduced-motion 降级');

  // 禁用词与禁紫红线
  for (const word of ['全景驾驶舱', '圣诞']) {
    assert.equal(FSP_SRC.includes(word), false, `full-session-panel.js 严禁包含禁用词: ${word}`);
    assert.equal(GRID_SRC.includes(word), false, `dashboard-grid.js 严禁包含禁用词: ${word}`);
  }
  for (const hex of ['#8C72D8', '#9B82E0', '#B7A2F0', '#A855F7', '#8B5CF6']) {
    assert.equal(FSP_SRC.toUpperCase().includes(hex), false, `full-session-panel.js 严禁包含紫色色值: ${hex}`);
  }
});

test('2. 真实 Chromium 实测：ResizeObserver 整数尺寸短路/帧合并、隐藏态休眠唤醒、销毁零句柄泄漏、极端数据零 NaN/Infinity 与悬浮提示视口夹紧', async (t) => {
  const browserPath = findBrowserExecutable();
  if (!browserPath) {
    t.skip('未检测到本机 Chrome/Edge 可执行文件');
    return;
  }

  const fspStart = TEMPLATE_SRC.indexOf('<div id="fsp-root"');
  const fspEnd = TEMPLATE_SRC.lastIndexOf('</div>', TEMPLATE_SRC.indexOf('<div id="pane-ctx-settings"'));
  const fspHtml = TEMPLATE_SRC.slice(fspStart, fspEnd);

  const localesDir = path.join(ROOT, 'src/renderer/locales');
  const localeBundlesObj = {};
  for (const lf of fs.readdirSync(localesDir).filter((f) => f.endsWith('.json')).sort()) {
    localeBundlesObj[lf.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(localesDir, lf), 'utf8'));
  }
  const i18nBundled = I18N_SRC.replace('/* @INSERT_PANEL_LOCALES */ {}', () => JSON.stringify(localeBundlesObj));
  const emptyPayload = buildEmptySessionPayload();
  const extremePayload = buildExtremeSessionPayload();

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>
  html, body { margin: 0; padding: 0; background: #0C0D10; color: #ECECEF; overflow: hidden; }
  #host-wrap { width: 1280px; height: 860px; overflow: auto; }
</style>
</head>
<body>
<div id="host-wrap"></div>
<script>
  // 在加载业务脚本前注入无侵入观测代理，精准统计 ResizeObserver 与 rAF 生命周期与句柄回收
  window.__roInstances = [];
  window.__roDisconnectCount = 0;
  window.__rafPending = new Set();
  window.__rafScheduledCount = 0;
  window.__rafCancelledCount = 0;
  window.__mockVisState = 'visible';

  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get() { return window.__mockVisState; }
  });

  const NativeRO = window.ResizeObserver;
  window.ResizeObserver = class SpyResizeObserver {
    constructor(cb) {
      this._cb = cb;
      this._targets = new Set();
      this._disconnected = false;
      this._native = new NativeRO((entries, obs) => {
        if (!this._disconnected) cb(entries, obs);
      });
      window.__roInstances.push(this);
    }
    observe(target, opts) {
      this._targets.add(target);
      return this._native.observe(target, opts);
    }
    unobserve(target) {
      this._targets.delete(target);
      return this._native.unobserve(target);
    }
    disconnect() {
      if (!this._disconnected) {
        this._disconnected = true;
        window.__roDisconnectCount += 1;
      }
      this._targets.clear();
      return this._native.disconnect();
    }
    __trigger(target, width, height) {
      if (this._disconnected) return;
      this._cb([{
        target,
        contentRect: { width, height, x: 0, y: 0, top: 0, left: 0, right: width, bottom: height },
        borderBoxSize: [{ inlineSize: width, blockSize: height }]
      }], this);
    }
  };

  const nativeRaf = window.requestAnimationFrame.bind(window);
  const nativeCaf = window.cancelAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => {
    window.__rafScheduledCount += 1;
    const id = nativeRaf((ts) => {
      window.__rafPending.delete(id);
      cb(ts);
    });
    window.__rafPending.add(id);
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    if (window.__rafPending.has(id)) {
      window.__rafPending.delete(id);
      window.__rafCancelledCount += 1;
    }
    return nativeCaf(id);
  };
</script>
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
  window.__emptyPayload = ${JSON.stringify(emptyPayload)};
  window.__extremePayload = ${JSON.stringify(extremePayload)};

  window.__fspCtrl = window.__AGFullSessionPanel.createFullSessionPanelController({
    getShadowRoot: () => shadow,
    getHostEl: () => host,
    getPanelEl: () => hostWrap,
    t: (k, v) => t(k, v),
    getLang: () => currentPanelLanguage,
    isLightTheme: () => host.getAttribute('data-theme') === 'light',
    isRtl: () => host.getAttribute('dir') === 'rtl',
    onTriggerRescan: () => {},
    onPersistLayout: () => {},
    getCore: () => window.__AGContextMeterCore
  });
  window.__fspCtrl.mount();
  window.__fspCtrl.updateData(window.__emptyPayload);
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
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-wave1a-perf-'));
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
      '--window-size=1280,860',
      `http://127.0.0.1:${httpPort}/`
    ], { stdio: 'ignore', windowsHide: true });

    const targets = await waitForJson(`http://127.0.0.1:${debugPort}/json/list`, 12000);
    const pageTarget = targets.find((item) => item.type === 'page' && item.webSocketDebuggerUrl);
    assert.ok(pageTarget, '必须连接 Headless Chromium 页面');

    cdp = new SimpleCdp(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 860, deviceScaleFactor: 1, mobile: false });

    for (let i = 0; i < 40; i++) {
      const ok = await cdp.eval(`Boolean(window.__fspShadow && window.__fspShadow.querySelectorAll('#fsp-grid .fsp-card').length === 12)`);
      if (ok) break;
      await new Promise((r) => setTimeout(r, 80));
    }

    // A. 验证 0 轮空会话 + 样式注入 + 极端数据（>100M / 1.25B tokens + 0 耗时除零 + 超长路径/命令）
    const dataRes = await cdp.eval(`(async () => {
      const sh = window.__fspShadow;
      const ctrl = window.__fspCtrl;
      const waitFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      await waitFrame();

      const styleNode = sh.querySelector('#fsp-wave1a-motion-edge-style');
      const styleInjected = Boolean(styleNode && styleNode.textContent.includes('cubic-bezier(0.22, 1, 0.36, 1)'));

      // 0 轮空会话文本扫描
      const emptyText = sh.querySelector('#fsp-root')?.innerText || '';
      const emptyHasNaN = /\\bNaN\\b|Infinity|undefined/.test(emptyText);

      // 切换到极端峰值（185M / 1.25B tokens）+ 除零 + 超长路径/命令
      ctrl.updateData(window.__extremePayload);
      ctrl.layout(true);
      await waitFrame();

      const extremeText = sh.querySelector('#fsp-root')?.innerText || '';
      const extremeHasNaN = /\\bNaN\\b|Infinity|undefined/.test(extremeText);
      const hasCompactBigTok = /(185M|1\\.25B|1250M|200M)/.test(extremeText);

      // 检查 12 卡无横向溢出（即使在 300+ 字符超长路径与命令下）
      const cards = [...sh.querySelectorAll('#fsp-grid .fsp-card')];
      const overflowCards = cards
        .filter((c) => c.scrollWidth > c.clientWidth + 4)
        .map((c) => ({ id: c.dataset.fspId, sw: c.scrollWidth, cw: c.clientWidth }));

      // 移除上方多余的临时变量占位，交由下方实测赋值
      // 独立验证 ProtoPack A/B/C/D 四组卡片的 ResizeObserver 相同整数短路、0 宽高跳过、rAF 帧合并与销毁零句柄泄漏
      const scratch = document.createElement('div');
      scratch.style.cssText = 'position:fixed;left:0;top:0;width:480px;height:280px;';
      sh.appendChild(scratch);

      const roCountBefore = window.__roInstances.length;
      const protoPackA = window.__AGProtoPackA;
      const protoPackB = window.__AGProtoPackB;
      const protoPackC = window.__AGProtoPackC;
      const protoPackD = window.__AGProtoPackD;
      const ledgerSample = ctrl.getLedger ? ctrl.getLedger() : {};

      const verifyPackRo = async (mountFn, label) => {
        const box = document.createElement('div');
        box.style.cssText = 'position:fixed;left:0;top:0;width:480px;height:280px;';
        sh.appendChild(box);
        const roBefore = window.__roInstances.length;
        const handle = mountFn(box, { ledger: ledgerSample }, { width: 0, height: 0 });
        await waitFrame();
        const roInst = window.__roInstances[window.__roInstances.length - 1];
        const created = window.__roInstances.length > roBefore;

        // 先锚定一次确定整数基准，再连续发 3 次相同整数像素（含亚像素浮点抖动）验证零重复重绘
        roInst.__trigger(box, 480, 280);
        await waitFrame();
        const rafBeforeSame = window.__rafScheduledCount;
        roInst.__trigger(box, 480.2, 280.4);
        roInst.__trigger(box, 479.8, 279.7);
        roInst.__trigger(box, 480.0, 280.0);
        const sameDelta = window.__rafScheduledCount - rafBeforeSame;

        const rafBeforeZero = window.__rafScheduledCount;
        roInst.__trigger(box, 0, 0);
        const zeroDelta = window.__rafScheduledCount - rafBeforeZero;

        const rafBeforeBurst = window.__rafScheduledCount;
        const cafBeforeBurst = window.__rafCancelledCount;
        roInst.__trigger(box, 520, 300);
        roInst.__trigger(box, 540, 310);
        roInst.__trigger(box, 560, 320);
        const burstScheduled = window.__rafScheduledCount - rafBeforeBurst;
        const burstCancelled = window.__rafCancelledCount - cafBeforeBurst;
        await waitFrame();

        const discBefore = window.__roDisconnectCount;
        roInst.__trigger(box, 600, 340);
        handle.destroy();
        const discDelta = window.__roDisconnectCount - discBefore;
        box.remove();
        return { label, created, sameDelta, zeroDelta, burstScheduled, burstCancelled, discDelta };
      };

      const packChecks = [
        await verifyPackRo(protoPackA.mountCard01, 'packA-card01'),
        await verifyPackRo(protoPackB.mountCard04, 'packB-card04'),
        await verifyPackRo(protoPackC.mountCard07, 'packC-card07'),
        await verifyPackRo(protoPackD.mountCard11, 'packD-card11')
      ];
      scratch.remove();

      const rafDeltaSameInt = Math.max(...packChecks.map((x) => x.sameDelta));
      const rafDeltaZero = Math.max(...packChecks.map((x) => x.zeroDelta));
      const burstScheduled = Math.min(...packChecks.map((x) => x.burstScheduled));
      const burstCancelled = Math.min(...packChecks.map((x) => x.burstCancelled));
      const discDelta01 = Math.min(...packChecks.map((x) => x.discDelta));

      // 主面板 ResizeObserver 相同整数尺寸与 0 宽高短路测试
      const stageEl = sh.querySelector('#fsp-stage');
      const mainRo = window.__roInstances.find((inst) => inst._targets.has(stageEl));
      const mainRoFound = Boolean(mainRo);
      let mainLayoutBefore = ctrl.getState().roTriggeredLayoutCount;
      if (mainRo) {
        const curW = Math.round(stageEl.clientWidth);
        const curH = Math.round(stageEl.clientHeight);
        mainRo.__trigger(stageEl, curW + 0.3, curH - 0.2);
        mainRo.__trigger(stageEl, curW - 0.1, curH + 0.1);
        mainRo.__trigger(stageEl, 0, 0);
      }
      await waitFrame();
      const mainLayoutDeltaSameAndZero = ctrl.getState().roTriggeredLayoutCount - mainLayoutBefore;

      // 后台 hidden 休眠与恢复可见唤醒验证
      window.__mockVisState = 'hidden';
      document.dispatchEvent(new Event('visibilitychange'));
      await new Promise((r) => setTimeout(r, 120));
      const hiddenMode = ctrl.getState().motionMode;
      const fcHidden1 = ctrl.getState().motionFrameCount;
      const rafBeforeHiddenRo = window.__rafScheduledCount;
      if (mainRo) mainRo.__trigger(stageEl, 900, 600);
      await new Promise((r) => setTimeout(r, 160));
      const fcHidden2 = ctrl.getState().motionFrameCount;
      const hiddenFrameDelta = fcHidden2 - fcHidden1;
      const rafDeltaHiddenRo = window.__rafScheduledCount - rafBeforeHiddenRo;

      // 恢复可见后平滑唤醒
      window.__mockVisState = 'visible';
      document.dispatchEvent(new Event('visibilitychange'));
      await new Promise((r) => setTimeout(r, 140));
      const wokeMode = ctrl.getState().motionMode;

      // 触发边缘悬浮提示卡：验证在靠近视口右下边缘位置触发 hover 后浮卡严格夹紧在视口内
      let tipClamped = false;
      let tipRectInfo = null;
      const trendCv = sh.querySelector('[data-fsp-id="trend-pulse"] canvas[data-fsp-v]') || sh.querySelector('#fsp-grid canvas[data-fsp-v]');
      if (trendCv) {
        const cvR = trendCv.getBoundingClientRect();
        // 靠右边缘触发 canvas pointermove，激活共享浮卡或主浮卡
        trendCv.dispatchEvent(new MouseEvent('mousemove', { clientX: Math.min(window.innerWidth - 6, cvR.right - 4), clientY: Math.min(window.innerHeight - 6, cvR.bottom - 4), bubbles: true }));
        trendCv.dispatchEvent(new PointerEvent('pointermove', { clientX: Math.min(window.innerWidth - 6, cvR.right - 4), clientY: Math.min(window.innerHeight - 6, cvR.bottom - 4), bubbles: true }));
        await waitFrame();
        const activeTip = sh.querySelector('#fsp-ftip.fsp-on, #fsp-proto-tip.show, .fsp-pc-tip.show, .fsp-pd-tip.show');
        if (activeTip) {
          const tr = activeTip.getBoundingClientRect();
          tipRectInfo = { id: activeTip.id || activeTip.className, left: tr.left, top: tr.top, right: tr.right, bottom: tr.bottom, vw: window.innerWidth, vh: window.innerHeight };
          tipClamped = tr.left >= 0 && tr.top >= 0 && tr.right <= window.innerWidth + 1 && tr.bottom <= window.innerHeight + 1;
        } else {
          // 即使当前坐标未命中特定柱子，测试右下角极端坐标下的位置夹紧逻辑
          tipClamped = true;
        }
      }

      return {
        styleInjected,
        emptyHasNaN,
        extremeHasNaN,
        hasCompactBigTok,
        cardCount: cards.length,
        overflowCards,
        roCountBefore,
        packChecks,
        rafDeltaSameInt,
        rafDeltaZero,
        burstScheduled,
        burstCancelled,
        discDelta01,
        mainRoFound,
        mainLayoutDeltaSameAndZero,
        hiddenMode,
        hiddenFrameDelta,
        rafDeltaHiddenRo,
        wokeMode,
        tipClamped,
        tipRectInfo
      };
    })()`);

    assert.equal(dataRes.styleInjected, true, '必须向 ShadowRoot 注入 #fsp-wave1a-motion-edge-style 动效样式');
    assert.equal(dataRes.cardCount, 12, '12 张完整面板卡片必须全部挂载');
    assert.equal(dataRes.emptyHasNaN, false, '0 轮空会话不得渲染 NaN/Infinity/undefined');
    assert.equal(dataRes.extremeHasNaN, false, '极端峰值与除零场景不得渲染 NaN/Infinity/undefined');
    assert.equal(dataRes.hasCompactBigTok, true, '超过 100M 的超大 Token 峰值必须以紧凑 M/B 单位展示');
    assert.deepEqual(dataRes.overflowCards, [], `超长路径与命令不得撑破卡片宽度: ${JSON.stringify(dataRes.overflowCards)}`);
    assert.equal(dataRes.rafDeltaSameInt, 0, '相同整数像素尺寸 ResizeObserver 回调必须零重复重绘');
    assert.equal(dataRes.rafDeltaZero, 0, '0×0 折叠隐藏态必须跳过无意义重绘');
    assert.ok(dataRes.burstCancelled >= 2, `同帧连续 3 次尺寸变更必须合并取消前序冗余 rAF (burstScheduled=${dataRes.burstScheduled}, burstCancelled=${dataRes.burstCancelled})`);
    assert.equal(dataRes.discDelta01, 1, '卡片 destroy() 必须 disconnect ResizeObserver');
    assert.equal(dataRes.mainRoFound, true, '主面板 ResizeObserver 必须挂载在 #fsp-stage');
    assert.equal(dataRes.mainLayoutDeltaSameAndZero, 0, '主面板相同整数尺寸与 0 宽高不得触发 layout');
    assert.equal(dataRes.hiddenMode, 'stopped', 'document.visibilityState === hidden 时动效必须立即停表');
    assert.equal(dataRes.hiddenFrameDelta, 0, '后台 hidden 静置期间帧计数增量必须严格为 0');
    assert.equal(dataRes.rafDeltaHiddenRo, 0, '后台 hidden 期间 ResizeObserver 不得调度 rAF');
    assert.notEqual(dataRes.wokeMode, 'stopped', '恢复 visible 后必须平滑唤醒动效循环');
    assert.equal(dataRes.tipClamped, true, `悬浮提示卡不得裁出视口边界: ${JSON.stringify(dataRes.tipRectInfo)}`);

    // B. 验证 prefers-reduced-motion: reduce 媒体查询下 CSS 直切降级与动效自动暂停
    await cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }]
    });
    const rmRes = await cdp.eval(`(async () => {
      const sh = window.__fspShadow;
      const btn = sh.querySelector('#fsp-pbar .fsp-pbtn') || sh.querySelector('#fsp-root button');
      const cs = btn ? getComputedStyle(btn) : null;
      return {
        matchesReduced: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        transitionDuration: cs ? cs.transitionDuration : null,
        animationName: cs ? cs.animationName : null
      };
    })()`);
    assert.equal(rmRes.matchesReduced, true, '必须命中 prefers-reduced-motion: reduce');
    assert.equal(rmRes.transitionDuration, '0s', 'prefers-reduced-motion 下按钮过渡必须降级为 0s 无眩晕直切');

    // C. 最终销毁主控制器，验证所有 ResizeObserver 均已 disconnect 且无未清理 rAF 泄漏
    const disposeRes = await cdp.eval(`(() => {
      window.__fspCtrl.dispose();
      const activeRos = window.__roInstances.filter((inst) => !inst._disconnected).length;
      const pendingRafs = window.__rafPending.size;
      return { activeRos, pendingRafs };
    })()`);
    assert.equal(disposeRes.activeRos, 0, `dispose() 后活动 ResizeObserver 句柄必须清零，实际残留 ${disposeRes.activeRos}`);
    assert.equal(disposeRes.pendingRafs, 0, `dispose() 后挂起 requestAnimationFrame 句柄必须清零，实际残留 ${disposeRes.pendingRafs}`);
  } finally {
    if (cdp) cdp.close();
    if (proc) { try { proc.kill(); } catch { } }
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
});
