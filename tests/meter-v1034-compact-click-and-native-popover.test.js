'use strict';
/**
 * v1.0.34 专项回归与真实 Chromium 验证测试（指令 7、8、9）
 * 覆盖：
 * 1. 必改项 7：精简上下文卡片 & 原生上下文浮层点按进度条色段 (.ag-cp-seg) / 分类行 (.ag-cp-row)
 *    原地零 DOM 重建锁定高亮、进度条宽度 0.0px 零坍缩闪烁、子项原地展开/收起。
 * 2. 必改项 8：模式感知右栏呼出（compact 模式点击浮层右上角图标激活右侧原生概览精简面板且 0 报错框；
 *    full 模式点击同一图标展开右侧完整上下文面板），且 compact 模式下彻底阻断 aux fallback 报错。
 * 3. 必改项 9：原生上下文浮层无内部下滑条一次性展示全部 10 项分类、删除底部大宽按钮改为顶部与
 *    「上下文窗口大小」垂直中心 <= 2px 齐平的 24x24 侧边栏小图标按钮、与下方原生「用量」区块左右对齐无缝融合。
 * 4. 可选通过环境变量 AG_EXPORT_SCREENSHOTS_DIR 导出 4 张 2x 高清实测截图。
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const { buildRenderer } = require(path.join(ROOT_DIR, 'scripts', 'build-renderer.js'));

const CORE_CODE = fs.readFileSync(path.join(ROOT_DIR, 'lib', 'meter-core.js'), 'utf8');
const COMPACT_SRC_CODE = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'compact-right-pane.js'), 'utf8');
const RP_SESSION_SRC_CODE = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'right-pane-session.js'), 'utf8');
const UI_FEEDBACK_SRC_CODE = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'ui-feedback.js'), 'utf8');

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

function getSafeTmpRoot() {
  const configured = process.env.AG_TEST_TMP_ROOT || process.env.TEMP || process.env.TMP;
  const base = configured && path.isAbsolute(configured)
    ? configured
    : path.resolve(ROOT_DIR, '..', '.tmp-test', 'w-neon');
  fs.mkdirSync(base, { recursive: true });
  return base;
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.seq = 0;
    this.pending = new Map();
    this.exceptions = [];
    this.readyPromise = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve(), { once: true });
      this.ws.addEventListener('error', (err) => reject(err), { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(String(ev.data || ''));
        if (msg.method === 'Runtime.exceptionThrown') {
          const det = msg.params?.exceptionDetails || {};
          this.exceptions.push(det.exception?.description || det.text || JSON.stringify(det));
        }
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve, reject } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
          else resolve(msg.result);
        }
      } catch { }
    });
  }
  async connect() { await this.readyPromise; }
  async send(method, params = {}) {
    const id = ++this.seq;
    const p = new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
    this.ws.send(JSON.stringify({ id, method, params }));
    return p;
  }
  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (res?.exceptionDetails) {
      throw new Error(`Page eval error: ${res.exceptionDetails.exception?.description || JSON.stringify(res.exceptionDetails)}`);
    }
    return res?.result?.value;
  }
  async screenshotClip(clip, outPath) {
    const params = { format: 'png' };
    if (clip) {
      params.clip = {
        x: Math.max(0, Math.floor(clip.x)),
        y: Math.max(0, Math.floor(clip.y)),
        width: Math.max(10, Math.ceil(clip.width)),
        height: Math.max(10, Math.ceil(clip.height)),
        scale: 1
      };
    }
    const res = await this.send('Page.captureScreenshot', params);
    const buf = Buffer.from(res.data, 'base64');
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, buf);
    return buf.length;
  }
  close() { try { this.ws.close(); } catch { } }
}

async function launchHeadlessChrome(url, userDataDir, viewport = { width: 1280, height: 860, deviceScaleFactor: 2 }) {
  const exe = findBrowserExecutable();
  assert.ok(exe, '需要系统安装 Chrome 或 Edge 以执行真实 Chromium 验证');
  const port = 19222 + Math.floor(Math.random() * 8000);
  const env = {
    ...process.env,
    TEMP: userDataDir,
    TMP: userDataDir,
    TMPDIR: userDataDir
  };
  const proc = spawn(exe, [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-extensions',
    `--window-size=${viewport.width},${viewport.height}`,
    url
  ], { stdio: 'ignore', env });

  const deadline = Date.now() + 15000;
  let wsUrl = null;
  while (Date.now() < deadline) {
    try {
      const resp = await fetch(`http://127.0.0.1:${port}/json/list`);
      const pages = await resp.json();
      const target = pages.find(p => p.type === 'page' && p.webSocketDebuggerUrl);
      if (target) {
        wsUrl = target.webSocketDebuggerUrl;
        break;
      }
    } catch { }
    await new Promise(r => setTimeout(r, 120));
  }
  assert.ok(wsUrl, '无法连接无头 Chrome CDP 调试端口');

  const cdp = new CdpClient(wsUrl);
  await cdp.connect();
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: viewport.width,
    height: viewport.height,
    deviceScaleFactor: viewport.deviceScaleFactor || 2,
    mobile: false
  });
  await new Promise(r => setTimeout(r, 200));

  return {
    cdp,
    async close() {
      cdp.close();
      try { proc.kill('SIGKILL'); } catch { }
      await new Promise(r => setTimeout(r, 200));
    }
  };
}

function buildMockTenRowContextModel(theme = 'dark') {
  const rows = [
    {
      key: 'systemPrompt', label: '系统提示词', tokens: 6400, pctOfDenom: 1.25, barWidthPct: 2.5,
      color: '#5b8def', count: 1, source: 'host_db',
      children: [{ label: 'system-core.md', tokens: 6400, displayTokens: 6400, pctOfDenom: 1.25, color: '#5b8def' }]
    },
    {
      key: 'systemTools', label: '系统工具', tokens: 43200, pctOfDenom: 8.44, barWidthPct: 16.5,
      color: '#34c38f', count: 14, source: 'host_db',
      children: [
        { label: 'run_command', tokens: 12400, displayTokens: 12400, pctOfDenom: 2.42, color: '#34c38f', meta: 'shell' },
        { label: 'read_file / edit_file', tokens: 11800, displayTokens: 11800, pctOfDenom: 2.30, color: '#34c38f', meta: 'fs' },
        { label: 'browser_subagent', tokens: 10200, displayTokens: 10200, pctOfDenom: 1.99, color: '#34c38f', meta: 'browser' },
        { label: 'grep_search / find_by_name', tokens: 8800, displayTokens: 8800, pctOfDenom: 1.72, color: '#34c38f', meta: 'search' }
      ]
    },
    {
      key: 'mcpTools', label: 'MCP 工具', tokens: 24800, pctOfDenom: 4.84, barWidthPct: 9.5,
      color: '#a78bfa', count: 6, source: 'host_db',
      children: [
        { label: 'agy-fast_fast::batch_search', tokens: 9600, displayTokens: 9600, pctOfDenom: 1.88, color: '#a78bfa' },
        { label: 'agy-fast_fast::apply_edits', tokens: 8400, displayTokens: 8400, pctOfDenom: 1.64, color: '#a78bfa' },
        { label: 'chrome-devtools::evaluate', tokens: 6800, displayTokens: 6800, pctOfDenom: 1.33, color: '#a78bfa' }
      ]
    },
    {
      key: 'mcpInstructions', label: 'MCP 指令', tokens: 9200, pctOfDenom: 1.80, barWidthPct: 3.6,
      color: '#c084fc', count: 3, source: 'host_db',
      children: [{ label: 'agy-fast instructions', tokens: 9200, displayTokens: 9200, pctOfDenom: 1.80, color: '#c084fc' }]
    },
    {
      key: 'skills', label: '技能', tokens: 14600, pctOfDenom: 2.85, barWidthPct: 5.6,
      color: '#f59e0b', count: 5, source: 'host_db',
      children: [
        { label: 'frontend-ui-engineering', tokens: 7800, displayTokens: 7800, pctOfDenom: 1.52, color: '#f59e0b' },
        { label: 'code-review-and-quality', tokens: 6800, displayTokens: 6800, pctOfDenom: 1.33, color: '#f59e0b' }
      ]
    },
    {
      key: 'memoryFiles', label: '记忆与规则文件', tokens: 18900, pctOfDenom: 3.69, barWidthPct: 7.3,
      color: '#ec4899', count: 4, source: 'host_db',
      children: [
        { label: 'AGENTS.md', tokens: 9400, displayTokens: 9400, pctOfDenom: 1.84, color: '#ec4899' },
        { label: 'elvis-global-full.md', tokens: 9500, displayTokens: 9500, pctOfDenom: 1.85, color: '#ec4899' }
      ]
    },
    {
      key: 'toolResults', label: '工具结果', tokens: 34200, pctOfDenom: 6.68, barWidthPct: 13.1,
      color: '#06b6d4', count: 9, source: 'estimated',
      children: [{ label: 'read_file outputs', tokens: 34200, displayTokens: 34200, pctOfDenom: 6.68, color: '#06b6d4' }]
    },
    {
      key: 'messages', label: '消息', tokens: 39800, pctOfDenom: 7.77, barWidthPct: 15.3,
      color: '#38bdf8', count: 18, source: 'reported',
      children: [
        { label: '用户消息', tokens: 14200, displayTokens: 14200, pctOfDenom: 2.77, color: '#38bdf8' },
        { label: '助手回复', tokens: 25600, displayTokens: 25600, pctOfDenom: 5.00, color: '#60a5fa' }
      ]
    },
    {
      key: 'attachments', label: '附件与文件', tokens: 8100, pctOfDenom: 1.58, barWidthPct: 3.1,
      color: '#14b8a6', count: 2, source: 'estimated',
      children: []
    },
    {
      key: 'unaccounted', label: '其他未归因', tokens: 4800, pctOfDenom: 0.94, barWidthPct: 1.9,
      color: '#71717a', count: 0, source: 'unaccounted',
      children: []
    }
  ];

  return {
    lang: 'zh-CN',
    theme,
    sessionId: 'sess-neon-v1034',
    usedTokens: 204000,
    limitTokens: 512000,
    denomTokens: 512000,
    denomKind: 'window',
    usedPct: 39.84,
    usedSource: 'reported',
    rows,
    deferredItems: [
      { key: 'mcpDeferred', label: '延迟加载 MCP 工具', tokens: 12600 }
    ],
    inventoryLists: [],
    forecast: {
      hasCompactionLine: true,
      compactionLineTokens: 435200,
      compactionLinePctOfWindow: 85,
      compactionLineSource: 'host',
      distanceToCompactionTokens: 231200,
      distanceToCompactionPctOfWindow: 45.16,
      windowRemainingTokens: 308000,
      windowRemainingPct: 60.16,
      estimatedTurnsLeft: 14,
      isNearCompaction: false,
      isNearWindowHardCap: false
    },
    controls: null
  };
}

function buildMockQuotaModel(theme = 'dark') {
  return {
    lang: 'zh-CN',
    theme,
    accountDisplay: 'el***@gmail.com',
    accountScopeKey: 'acct-neon',
    poolKey: 'gemini',
    poolTheme: 'gemini',
    statusText: '正常',
    statusTone: 'ok',
    refreshing: false,
    cooldownRemainSec: 0,
    isUnauth: false,
    isError: false,
    isStale: false,
    windows: [
      {
        windowKey: '5h',
        label: '5 小时限额',
        poolTheme: 'gemini',
        hasData: true,
        remainingPct: 66,
        pctText: '66% 可用',
        tone: 'ok',
        usageTier: 'low',
        barColor: '#2fbf71',
        resetText: '3 小时 12 分钟后重置',
        autoSwitchText: ''
      },
      {
        windowKey: '7d',
        label: '周限额',
        poolTheme: 'gemini',
        hasData: true,
        remainingPct: 82,
        pctText: '82% 可用',
        tone: 'ok',
        usageTier: 'low',
        barColor: '#2fbf71',
        resetText: '5 天后重置',
        autoSwitchText: ''
      }
    ]
  };
}

function buildHarnessPageHtml() {
  return `<!doctype html>
<html lang="zh-CN" data-theme="dark" class="dark">
<head>
<meta charset="utf-8" />
<title>v1.0.34 Compact Click & Native Popover Verification</title>
<style>
  :root {
    --background: #141417;
    --popover: #1c1c20;
    --foreground: #f4f4f5;
    --muted-foreground: #a1a1aa;
    --border: rgba(255, 255, 255, 0.09);
    --card: #19191d;
    --primary: #3274f6;
  }
  html[data-theme="light"] {
    --background: #f5f5f7;
    --popover: #ffffff;
    --foreground: #18181b;
    --muted-foreground: #71717a;
    --border: rgba(24, 24, 27, 0.10);
    --card: #ffffff;
    --primary: #2563eb;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden;
    background: var(--background); color: var(--foreground);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI Variable Text", "Segoe UI", "Microsoft YaHei UI", sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .workspace {
    display: flex; width: 100%; height: 100%; position: relative;
  }
  .chat-pane {
    flex: 1 1 auto; display: flex; flex-direction: column; padding: 18px 22px; position: relative;
    border-right: 1px solid var(--border);
  }
  .composer-bar {
    margin-top: auto;
    display: flex; align-items: center; justify-content: flex-end; gap: 10px;
    padding: 10px 14px; border-radius: 12px; border: 1px solid var(--border);
    background: var(--card);
  }
  .ctx-ring-btn {
    display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px;
    border-radius: 999px; border: 1px solid var(--border); background: transparent;
    color: var(--muted-foreground); font-size: 12px; cursor: pointer;
  }
  [data-radix-popper-content-wrapper] {
    position: fixed;
    right: 420px;
    bottom: 72px;
    z-index: 1000;
  }
  .native-popover-card {
    width: 344px;
    border-radius: 12px;
    border: 1px solid var(--border);
    background: var(--popover);
    box-shadow: 0 18px 48px rgba(0, 0, 0, 0.42);
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    max-height: 460px;
    overflow-y: auto;
  }
  html[data-theme="light"] .native-popover-card {
    box-shadow: 0 14px 36px rgba(15, 23, 42, 0.14);
  }
  [data-testid="context-usage-panel"] {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .native-ctx-title {
    font-size: 13.5px;
    font-weight: 600;
    line-height: 24px;
    color: var(--foreground);
  }
  .native-usage-section {
    border-top: 1px solid var(--border);
    padding-top: 10px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .native-usage-title {
    font-size: 13.5px;
    font-weight: 600;
    color: var(--foreground);
  }
  .native-usage-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 12.5px;
    line-height: 1.4;
  }
  .native-usage-name { color: var(--foreground); font-weight: 500; }
  .native-usage-sub { color: var(--muted-foreground); font-size: 11.5px; }
  .native-usage-right {
    display: inline-flex; align-items: center; gap: 6px;
    color: var(--muted-foreground); font-variant-numeric: tabular-nums;
  }
  .native-ring {
    width: 12px; height: 12px; border-radius: 50%;
    border: 2px solid #2fbf71; border-right-color: rgba(128,128,128,0.28);
    display: inline-block;
  }
  .overview-sidebar {
    width: 380px;
    flex: 0 0 380px;
    height: 100%;
    background: var(--card);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .overview-header {
    display: flex; align-items: center; justify-content: space-between;
    padding: 10px 14px; border-bottom: 1px solid var(--border);
    font-size: 13px; font-weight: 600;
  }
  .overview-scroll {
    flex: 1 1 auto;
    overflow-y: auto;
    padding: 12px 14px;
  }
</style>
</head>
<body>
  <div class="workspace">
    <main class="chat-pane">
      <div style="font-size:13px; color: var(--muted-foreground);">Antigravity Conversation Mock</div>
      <div class="composer-bar">
        <button type="button" class="ctx-ring-btn" data-testid="context-usage-indicator" aria-expanded="true">
          <span>39.8%</span>
        </button>
      </div>
      <div data-radix-popper-content-wrapper="true" id="mock-popper-wrapper">
        <div class="native-popover-card" id="mock-popover-card">
          <div data-testid="context-usage-panel" id="mock-context-usage-panel">
            <div class="native-ctx-title" id="mock-native-ctx-title">上下文窗口大小</div>
            <div class="native-old-bar">旧粗灰进度条</div>
            <dl class="native-old-dl"><dt>Used</dt><dd>204K</dd></dl>
          </div>
          <div class="native-usage-section" id="mock-native-usage-section">
            <div class="native-usage-title">用量</div>
            <div class="native-usage-row">
              <div>
                <div class="native-usage-name">Gemini 模型</div>
                <div class="native-usage-sub">5 小时限额 · 3 小时后重置</div>
              </div>
              <div class="native-usage-right"><span>66% 可用</span><span class="native-ring"></span></div>
            </div>
            <div class="native-usage-row">
              <div>
                <div class="native-usage-name">Claude 与 GPT 模型</div>
                <div class="native-usage-sub">周限额 · 5 天后重置</div>
              </div>
              <div class="native-usage-right"><span>82% 可用</span><span class="native-ring"></span></div>
            </div>
          </div>
        </div>
      </div>
    </main>
    <aside class="overview-sidebar" data-testid="overview-panel" id="mock-overview-panel">
      <div class="overview-header">
        <span>概览</span>
        <button type="button" data-testid="toggle-overview-panel" aria-pressed="true" style="background:transparent;border:none;color:var(--muted-foreground);cursor:pointer;">◫</button>
      </div>
      <div class="overview-scroll" id="mock-overview-scroll"></div>
    </aside>
  </div>
</body>
</html>`;
}

function buildFullRendererPageHtml(cid) {
  return `<!doctype html>
<html lang="zh-CN" data-theme="dark" class="dark">
<head>
<meta charset="utf-8" />
<title>Antigravity Mode-Aware Right Pane Test</title>
<style>
  :root {
    --background: #141417;
    --popover: #1c1c20;
    --foreground: #f4f4f5;
    --muted-foreground: #a1a1aa;
    --secondary-foreground: #a1a1aa;
    --border: rgba(255, 255, 255, 0.10);
    --card: #19191d;
    --primary: #3274f6;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden;
    background: var(--background); color: var(--foreground);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI Variable Text", "Segoe UI", "Microsoft YaHei UI", sans-serif;
  }
  .agy-sheet { display: flex; width: 100%; height: 100%; overflow: hidden; }
  .chat-pane {
    flex: 1 1 auto; min-width: 300px; display: flex; flex-direction: column;
    border-right: 1px solid var(--border); padding: 14px 18px; position: relative;
  }
  .topbar-right {
    display: flex; align-items: center; justify-content: flex-end; gap: 8px;
    padding-bottom: 10px; border-bottom: 1px solid var(--border);
  }
  .composer-box {
    margin-top: auto; border: 1px solid var(--border); border-radius: 10px;
    padding: 10px 12px; display: flex; align-items: center; justify-content: space-between;
    background: var(--card);
  }
  [data-radix-popper-content-wrapper] {
    position: fixed; left: 260px; bottom: 72px; z-index: 900;
  }
  .native-popover-card {
    width: 336px; border-radius: 12px; border: 1px solid var(--border);
    background: var(--popover); padding: 14px 16px;
    box-shadow: 0 18px 44px rgba(0, 0, 0, 0.45);
    display: flex; flex-direction: column; gap: 10px;
  }
  .native-ctx-title { font-size: 13.5px; font-weight: 600; line-height: 24px; color: var(--foreground); }
  .native-usage-section { border-top: 1px solid var(--border); padding-top: 10px; font-size: 12.5px; display: flex; flex-direction: column; gap: 6px; }
  .aux-sidebar {
    width: 380px; flex: 0 0 380px; height: 100%; background: var(--card);
    display: flex; flex-direction: column; overflow: hidden;
  }
  .aux-sidebar[hidden] { display: none !important; }
  .aux-strip {
    display: flex; align-items: center; gap: 6px; padding: 8px 12px;
    border-bottom: 1px solid var(--border);
  }
  .aux-tab {
    appearance: none; border: none; background: transparent; color: var(--muted-foreground);
    padding: 4px 10px; border-radius: 6px; font-size: 12px; cursor: pointer;
  }
  .aux-tab[aria-selected="true"] {
    background: rgba(255,255,255,0.08); color: var(--foreground); font-weight: 600;
  }
  .aux-body { flex: 1 1 auto; display: flex; flex-direction: column; min-height: 0; overflow: hidden; }
  [data-testid="overview-panel"] { flex: 1 1 auto; display: flex; flex-direction: column; min-height: 0; }
  [data-testid="overview-panel"][hidden] { display: none !important; }
  .overview-scroll { flex: 1 1 auto; overflow-y: auto; padding: 12px 14px; }
  .browser-pane { flex: 1 1 auto; padding: 16px; color: var(--muted-foreground); font-size: 12.5px; }
  .browser-pane[hidden] { display: none !important; }
</style>
</head>
<body>
  <div class="agy-sheet">
    <section class="chat-pane" data-conversation-id="${cid}">
      <div class="topbar-right" data-testid="pane-titlebar-toolbar">
        <button type="button" data-testid="toggle-aux-sidebar" aria-expanded="false" aria-label="Toggle right sidebar" style="padding:4px 8px;border-radius:6px;border:1px solid var(--border);background:transparent;color:var(--foreground);cursor:pointer;">右栏</button>
        <button type="button" data-testid="toggle-overview-panel" aria-pressed="false" aria-label="切换概览面板" style="padding:4px 8px;border-radius:6px;border:1px solid var(--border);background:transparent;color:var(--foreground);cursor:pointer;">概览</button>
      </div>
      <div style="padding: 16px 0; font-size: 13px; color: var(--muted-foreground);">
        会话 ${cid.slice(0, 8)} · 精简/完整模式右栏直达验证
      </div>
      <div class="composer-box">
        <span style="color: var(--muted-foreground); font-size: 12.5px;">Ask anything...</span>
        <button type="button" data-testid="context-usage-indicator" aria-expanded="false" style="padding:4px 10px;border-radius:999px;border:1px solid var(--border);background:transparent;color:var(--foreground);font-size:12px;cursor:pointer;">39.8%</button>
      </div>
    </section>

    <aside class="aux-sidebar" id="mock-aux-sidebar" data-testid="aux-pane-split" data-side-panel-open="false" hidden>
      <div data-side-panel-focus-scope="true" style="display:flex;flex-direction:column;flex:1 1 auto;min-height:0;width:100%;">
        <div class="aux-strip" data-side-panel-strip="true" role="tablist">
          <button type="button" class="aux-tab" role="tab" id="tab-overview" data-testid="overview-tab" aria-selected="false">概览</button>
          <button type="button" class="aux-tab" role="tab" id="tab-browser" data-testid="browser-tab" aria-selected="true">Browser</button>
        </div>
        <div class="aux-body" id="mock-aux-body" data-side-panel-body="true">
          <div class="browser-pane" id="mock-browser-pane">Native Browser Preview</div>
          <div data-testid="overview-panel" id="mock-overview-panel" hidden>
            <div class="overview-scroll" id="mock-overview-scroll">
              <div style="font-size:12px;color:var(--muted-foreground);margin-bottom:8px;">原生概览区域</div>
            </div>
          </div>
        </div>
      </div>
    </aside>
  </div>

  <script>
    (function setupHostStub() {
      const auxEl = document.getElementById('mock-aux-sidebar');
      const toggleAuxBtn = document.querySelector('[data-testid="toggle-aux-sidebar"]');
      const toggleOvBtn = document.querySelector('[data-testid="toggle-overview-panel"]');
      const tabOverview = document.getElementById('tab-overview');
      const tabBrowser = document.getElementById('tab-browser');
      const ovPanel = document.getElementById('mock-overview-panel');
      const browserPane = document.getElementById('mock-browser-pane');
      const indicator = document.querySelector('[data-testid="context-usage-indicator"]');

      function setAuxOpen(open) {
        auxEl.hidden = !open;
        auxEl.setAttribute('data-side-panel-open', open ? 'true' : 'false');
        toggleAuxBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      }
      function selectTab(which) {
        const isOv = which === 'overview';
        tabOverview.setAttribute('aria-selected', isOv ? 'true' : 'false');
        tabBrowser.setAttribute('aria-selected', isOv ? 'false' : 'true');
        ovPanel.hidden = !isOv;
        browserPane.hidden = isOv;
        toggleOvBtn.setAttribute('aria-pressed', isOv && !auxEl.hidden ? 'true' : 'false');
      }
      toggleAuxBtn.addEventListener('click', () => {
        setAuxOpen(auxEl.hidden);
      });
      toggleOvBtn.addEventListener('click', () => {
        if (auxEl.hidden) setAuxOpen(true);
        selectTab('overview');
      });
      tabOverview.addEventListener('click', () => selectTab('overview'));
      tabBrowser.addEventListener('click', () => selectTab('browser'));

      indicator.addEventListener('click', () => {
        const isOpen = indicator.getAttribute('aria-expanded') === 'true';
        const existing = document.getElementById('live-popper-wrap');
        if (isOpen) {
          indicator.setAttribute('aria-expanded', 'false');
          if (existing) existing.remove();
          return;
        }
        indicator.setAttribute('aria-expanded', 'true');
        const wrap = document.createElement('div');
        wrap.id = 'live-popper-wrap';
        wrap.setAttribute('data-radix-popper-content-wrapper', 'true');
        wrap.innerHTML = \`
          <div class="native-popover-card">
            <div data-testid="context-usage-panel">
              <div class="native-ctx-title">上下文窗口大小</div>
              <div class="native-old-bar">旧进度条</div>
            </div>
            <div class="native-usage-section">
              <div style="font-weight:600;">用量</div>
              <div style="display:flex;justify-content:space-between;color:var(--muted-foreground);">
                <span>Gemini 模型</span><span>66% 可用</span>
              </div>
            </div>
          </div>
        \`;
        document.body.appendChild(wrap);
      });

      window.__hostStub = { setAuxOpen, selectTab };

      // 预设 URL 为会话路径，避免首页隐藏逻辑干扰
      try { window.history.replaceState({}, '', '/c/${cid}'); } catch { }
      try {
        localStorage.setItem('ag_dock_position', 'aux');
        localStorage.setItem('ag_display_mode', 'compact');
        localStorage.setItem('ag_aux_coexist_mode', 'native-tab');
      } catch { }

      window.__persistedSettings = {
        ok: true,
        dockPosition: 'aux',
        panelDockMode: 'aux',
        displayMode: 'compact',
        auxCoexistMode: 'native-tab',
        rightPaneNativePopoverEntry: true,
        compactModeToggleGuideSeen: true,
        dualModeShowcaseV1017Seen: true,
        uiPreferences: {
          panelLanguage: 'zh-CN',
          themeMode: 'dark',
          dockPosition: 'aux',
          panelDockMode: 'aux',
          displayMode: 'compact',
          auxCoexistMode: 'native-tab',
          rightPaneNativePopoverEntry: true,
          compactModeToggleGuideSeen: true,
          dualModeShowcaseV1017Seen: true
        }
      };

      const nowMs = Date.now();
      window.contextMeterAPI = {
        getRuntimeInfo: async () => ({ ok: true, backendVersion: '1.0.34', backendSource: 'electron-ipc', hostSupportsRestart: true }),
        getSettings: async () => JSON.parse(JSON.stringify(window.__persistedSettings)),
        saveSettings: async (patch) => {
          if (patch && typeof patch === 'object') {
            Object.assign(window.__persistedSettings, patch);
            if (patch.uiPreferences) Object.assign(window.__persistedSettings.uiPreferences, patch.uiPreferences);
          }
          return { ok: true, uiPreferences: window.__persistedSettings.uiPreferences };
        },
        scan: async () => ({
          ok: true,
          data: {
            found: true,
            cascadeId: '${cid}',
            title: 'Neon Mode-Aware Session',
            model: 'gemini-4-neon-high',
            contextUsed: 204000,
            contextLimit: 512000,
            inputTokens: 204000,
            outputTokens: 6400,
            cacheReadTokens: 162000,
            turns: 6,
            steps: 14
          }
        }),
        getSessionTimeline: async () => ({
          ok: true,
          data: {
            cascadeId: '${cid}',
            revision: 3,
            turns: [
              {
                stepIndex: 1,
                turnIndex: 1,
                timestampMs: nowMs - 60000,
                model: 'gemini-4-neon-high',
                inputTokens: 204000,
                outputTokens: 6400,
                cacheReadTokens: 162000,
                contextLimit: 512000
              }
            ],
            contextFromDb: { groups: [] }
          }
        }),
        getQuota: async () => ({
          ok: true,
          data: {
            accountEmail: 'elvis@example.com',
            windows: [
              { windowKey: '5h', label: '5h', remainingPct: 66, resetAtMs: nowMs + 3 * 3600 * 1000 },
              { windowKey: '7d', label: '7d', remainingPct: 82, resetAtMs: nowMs + 5 * 86400 * 1000 }
            ]
          }
        }),
        getUnlockStatus: async () => ({ ok: true, supported: false }),
        getPricingConfig: async () => ({ ok: true, pricing: {} }),
        getUsageAnalytics: async () => ({ ok: true, totals: {}, daily: [] }),
        onUpdate: () => () => {}
      };
    })();
  </script>
  <script src="/meter-core.js"></script>
  <script src="/meter-renderer.js"></script>
</body>
</html>`;
}

test('v1.0.34 真实 Chromium 专项验收：项7零闪烁点按 + 项8模式感知右栏零报错 + 项9原生浮层无滚条齐平图标', async () => {
  const browserExe = findBrowserExecutable();
  assert.ok(browserExe, '缺少本机 Chrome/Edge，无法执行真实 Chromium 验证');

  const tmpRoot = getSafeTmpRoot();
  const runDir = path.join(tmpRoot, `run-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const userDataDir1 = path.join(runDir, 'chrome-profile-1');
  const userDataDir2 = path.join(runDir, 'chrome-profile-2');
  const tmpRendererBundlePath = path.join(runDir, 'meter-renderer-v1034-test.js');
  const screenshotDir = process.env.AG_EXPORT_SCREENSHOTS_DIR || '';

  fs.mkdirSync(userDataDir1, { recursive: true });
  fs.mkdirSync(userDataDir2, { recursive: true });

  // 在临时工作目录构建测试用最新 renderer bundle，绝不触碰仓库内的 lib/meter-renderer.js
  buildRenderer({ targetFile: tmpRendererBundlePath });
  const tempRendererCode = fs.readFileSync(tmpRendererBundlePath, 'utf8');

  const cid = '88888888-8888-4888-8888-888888888888';
  let server = null;
  let browser1 = null;
  let browser2 = null;

  try {
    server = http.createServer((req, res) => {
      if (req.url === '/harness') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(buildHarnessPageHtml());
      } else if (req.url === '/full-renderer' || req.url.startsWith('/c/')) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(buildFullRendererPageHtml(cid));
      } else if (req.url === '/meter-core.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
        res.end(CORE_CODE);
      } else if (req.url === '/meter-renderer.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
        res.end(tempRendererCode);
      } else {
        res.writeHead(404);
        res.end('not found');
      }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    // =========================================================================
    // 阶段 A：项 7（精简上下文点按零闪烁）+ 项 9（原生上下文浮层无滚条/顶部齐平图标/双主题原生融合）
    // =========================================================================
    browser1 = await launchHeadlessChrome(`${baseUrl}/harness`, userDataDir1, {
      width: 1280,
      height: 860,
      deviceScaleFactor: 2
    });
    const cdp1 = browser1.cdp;

    // 注入真实源码模块（ui-feedback + compact-right-pane + right-pane-session）
    await cdp1.evaluate(UI_FEEDBACK_SRC_CODE);
    await cdp1.evaluate(COMPACT_SRC_CODE);
    await cdp1.evaluate(RP_SESSION_SRC_CODE);

    const ctxDark = buildMockTenRowContextModel('dark');
    const ctxLight = buildMockTenRowContextModel('light');
    const quotaDark = buildMockQuotaModel('dark');

    // 初始化精简概览面板与原生上下文浮层桥接
    await cdp1.evaluate(`
      (() => {
        window.__ctxDark = ${JSON.stringify(ctxDark)};
        window.__ctxLight = ${JSON.stringify(ctxLight)};
        window.__quotaDark = ${JSON.stringify(quotaDark)};
        window.__currentMode = 'compact';
        window.__currentTheme = 'dark';
        window.__popOpenCalls = 0;
        window.__popExpandedSet = new Set();

        window.__AGUiFeedback?.ensureUiFeedbackStyles?.(document);

        window.__cpCtrl = window.__AGCompactRightPane.createCompactRightPaneController({
          document
        });
        window.__cpCtrl.render(window.__ctxDark, window.__quotaDark, { force: true });

        window.__rpBridge = window.__AGRightPaneSession.createNativeContextPopoverBridge({
          document,
          enabled: true,
          lang: 'zh-CN',
          getDisplayMode: () => window.__currentMode,
          getTheme: () => window.__currentTheme,
          onOpenRightPane: () => { window.__popOpenCalls += 1; },
          onRenderCompactIntoPopover: (panel) => {
            const m = window.__currentTheme === 'light' ? window.__ctxLight : window.__ctxDark;
            window.__AGCompactRightPane.renderCompactContextIntoNativePopover(panel, m, {
              document,
              expandedSet: window.__popExpandedSet
            });
          }
        });
        window.__rpBridge.syncNow();
      })();
    `);

    await new Promise(r => setTimeout(r, 180));

    // ---- 断言 3：原生上下文浮层无下滑条 + 顶部齐平图标 + 原生紧贴融合（深色）----
    const darkPopoverMetrics = await cdp1.evaluate(`
      (() => {
        const panel = document.querySelector('[data-testid="context-usage-panel"]');
        const card = document.getElementById('mock-popover-card');
        const titleEl = document.getElementById('mock-native-ctx-title');
        const entryBtn = panel.querySelector('[data-testid="ag-context-meter-native-popover-entry"]');
        const scrollArea = panel.querySelector('.ag-cp-pop-scroll');
        const usageSec = document.getElementById('mock-native-usage-section');
        const rows = Array.from(panel.querySelectorAll('.ag-cp-rows > li > .ag-cp-row'));
        const firstRow = rows[0];
        const titleRect = titleEl.getBoundingClientRect();
        const btnRect = entryBtn.getBoundingClientRect();
        const cardRect = card.getBoundingClientRect();
        const usageRect = usageSec.getBoundingClientRect();
        const firstPctRect = firstRow.querySelector('.ag-cp-pct').getBoundingClientRect();
        const firstSwRect = firstRow.querySelector('.ag-cp-sw').getBoundingClientRect();
        const usageRightRect = usageSec.querySelector('.native-usage-right').getBoundingClientRect();
        const usageNameRect = usageSec.querySelector('.native-usage-name').getBoundingClientRect();
        const scrollCs = getComputedStyle(scrollArea);
        const cardCs = getComputedStyle(card);
        const allVisible = rows.every(r => {
          const rr = r.getBoundingClientRect();
          return rr.height > 10 && rr.top >= cardRect.top && rr.bottom <= cardRect.bottom + 1;
        });
        return {
          hasOldBtnText: panel.textContent.includes('在右栏打开会话详情'),
          btnTextTrimmed: (entryBtn.textContent || '').trim(),
          hasSvgIcon: Boolean(entryBtn.querySelector('svg')),
          btnWidth: Math.round(btnRect.width),
          btnHeight: Math.round(btnRect.height),
          btnTitle: entryBtn.title,
          btnAria: entryBtn.getAttribute('aria-label'),
          titleCenterY: titleRect.top + titleRect.height / 2,
          btnCenterY: btnRect.top + btnRect.height / 2,
          verticalCenterDeltaPx: Math.abs((titleRect.top + titleRect.height / 2) - (btnRect.top + btnRect.height / 2)),
          scrollOverflowY: scrollCs.overflowY,
          scrollHeight: scrollArea.scrollHeight,
          clientHeight: scrollArea.clientHeight,
          cardOverflowY: cardCs.overflowY,
          cardScrollHeight: card.scrollHeight,
          cardClientHeight: card.clientHeight,
          rowCount: rows.length,
          allRowsVisibleWithoutClip: allVisible,
          leftEdgeDeltaPx: Math.abs(firstSwRect.left - usageNameRect.left),
          rightEdgeDeltaPx: Math.abs(firstPctRect.right - usageRightRect.right),
          cardClip: { x: cardRect.left - 18, y: cardRect.top - 18, width: cardRect.width + 36, height: cardRect.height + 36 }
        };
      })();
    `);

    assert.equal(darkPopoverMetrics.hasOldBtnText, false, '旧宽按钮文案「在右栏打开会话详情」不得存在');
    assert.equal(darkPopoverMetrics.btnTextTrimmed, '', '顶部侧边栏按钮不得包含文字');
    assert.equal(darkPopoverMetrics.hasSvgIcon, true, '顶部侧边栏按钮应包含 SVG 图标');
    assert.equal(darkPopoverMetrics.btnWidth, 24, '侧边栏小图标按钮宽度应为 24px');
    assert.equal(darkPopoverMetrics.btnHeight, 24, '侧边栏小图标按钮高度应为 24px');
    assert.ok(darkPopoverMetrics.verticalCenterDeltaPx <= 2, `图标与标题垂直中心偏差过大: ${darkPopoverMetrics.verticalCenterDeltaPx}px`);
    assert.notEqual(darkPopoverMetrics.scrollOverflowY, 'auto', '.ag-cp-pop-scroll 不得使用 overflow-y: auto');
    assert.ok(darkPopoverMetrics.scrollHeight <= darkPopoverMetrics.clientHeight + 1, `.ag-cp-pop-scroll 出现内部滚条: ${darkPopoverMetrics.scrollHeight} > ${darkPopoverMetrics.clientHeight}`);
    assert.ok(darkPopoverMetrics.cardScrollHeight <= darkPopoverMetrics.cardClientHeight + 1, `浮层卡片出现内部滚条: ${darkPopoverMetrics.cardScrollHeight} > ${darkPopoverMetrics.cardClientHeight}`);
    assert.equal(darkPopoverMetrics.rowCount, 10, '应一次性渲染全部 10 项上下文分类');
    assert.equal(darkPopoverMetrics.allRowsVisibleWithoutClip, true, '全部 10 行上下文分类应完整可见无截断');
    assert.ok(darkPopoverMetrics.leftEdgeDeltaPx <= 1, `上下文区与原生用量区左边缘未对齐: ${darkPopoverMetrics.leftEdgeDeltaPx}px`);
    assert.ok(darkPopoverMetrics.rightEdgeDeltaPx <= 1, `上下文区与原生用量区右边缘未对齐: ${darkPopoverMetrics.rightEdgeDeltaPx}px`);

    // 导出截图 01（深色原生浮层）
    if (screenshotDir) {
      await cdp1.screenshotClip(darkPopoverMetrics.cardClip, path.join(screenshotDir, '01-native-popover-all-items-no-scrollbar-dark.png'));
    }

    // 切换浅色模式并验证 + 导出截图 02
    const lightPopoverMetrics = await cdp1.evaluate(`
      (() => {
        document.documentElement.setAttribute('data-theme', 'light');
        document.documentElement.classList.remove('dark');
        document.documentElement.style.colorScheme = 'light';
        window.__currentTheme = 'light';
        window.__rpBridge.syncNow();
        const card = document.getElementById('mock-popover-card');
        const panel = document.querySelector('[data-testid="context-usage-panel"]');
        const scrollArea = panel.querySelector('.ag-cp-pop-scroll');
        const rect = card.getBoundingClientRect();
        return {
          wrapTheme: panel.querySelector('[data-ag-native-popover-compact="true"]').getAttribute('data-theme'),
          btnTheme: panel.querySelector('[data-testid="ag-context-meter-native-popover-entry"]').getAttribute('data-theme'),
          scrollOverflowY: getComputedStyle(scrollArea).overflowY,
          scrollHeight: scrollArea.scrollHeight,
          clientHeight: scrollArea.clientHeight,
          cardClip: { x: rect.left - 18, y: rect.top - 18, width: rect.width + 36, height: rect.height + 36 }
        };
      })();
    `);
    assert.equal(lightPopoverMetrics.wrapTheme, 'light');
    assert.equal(lightPopoverMetrics.btnTheme, 'light');
    assert.notEqual(lightPopoverMetrics.scrollOverflowY, 'auto');
    assert.ok(lightPopoverMetrics.scrollHeight <= lightPopoverMetrics.clientHeight + 1);

    await new Promise(r => setTimeout(r, 120));
    if (screenshotDir) {
      await cdp1.screenshotClip(lightPopoverMetrics.cardClip, path.join(screenshotDir, '02-native-popover-all-items-no-scrollbar-light.png'));
    }

    // 切回深色模式测断言 1（精简概览面板与原生浮层点按零闪烁）
    await cdp1.evaluate(`
      (() => {
        document.documentElement.setAttribute('data-theme', 'dark');
        document.documentElement.classList.add('dark');
        document.documentElement.style.colorScheme = 'dark';
        window.__currentTheme = 'dark';
        window.__rpBridge.syncNow();
      })();
    `);

    const clickZeroFlickerRes = await cdp1.evaluate(`
      (async () => {
        const root = document.getElementById('ag-compact-right-pane-root');
        const barBefore = root.querySelector('.ag-cp-bar');
        const segsBefore = Array.from(root.querySelectorAll('.ag-cp-seg'));
        const widthsBefore = segsBefore.map(s => s.getBoundingClientRect().width);

        // 1. 点击进度条「系统工具」色段
        const sysToolSeg = root.querySelector('.ag-cp-seg[data-cp-seg-key="systemTools"]');
        sysToolSeg.click();

        const barAfterSegClick = root.querySelector('.ag-cp-bar');
        const segsAfterSegClick = Array.from(root.querySelectorAll('.ag-cp-seg'));
        const widthsAfterSegClick = segsAfterSegClick.map(s => s.getBoundingClientRect().width);
        const sameBarAfterSegClick = barBefore === barAfterSegClick;
        const sameSegsAfterSegClick = segsBefore.length === segsAfterSegClick.length && segsBefore.every((s, i) => s === segsAfterSegClick[i]);
        const maxWidthDeltaSegClick = Math.max(...widthsBefore.map((w, i) => Math.abs(w - widthsAfterSegClick[i])));
        const hlKeyAfterSegClick = root.getAttribute('data-hl-key');
        const sysSegHasHl = sysToolSeg.classList.contains('is-hl');
        await new Promise(r => setTimeout(r, 180));
        const otherSegOpacity = parseFloat(getComputedStyle(root.querySelector('.ag-cp-seg[data-cp-seg-key="messages"]')).opacity);
        const sysDetailExists = Boolean(root.querySelector('[data-testid="ag-compact-detail-systemTools"]'));

        // 2. 模拟鼠标移出进度条，验证锁定项仍常亮
        sysToolSeg.dispatchEvent(new MouseEvent('mouseleave', { bubbles: true }));
        const hlKeyAfterLeave = root.getAttribute('data-hl-key');
        const sysSegStillHlAfterLeave = sysToolSeg.classList.contains('is-hl');

        // 3. 点击下方分类行「MCP 工具」
        const mcpRow = root.querySelector('.ag-cp-row[data-cp-row-key="mcpTools"]');
        mcpRow.click();
        const segsAfterRowClick = Array.from(root.querySelectorAll('.ag-cp-seg'));
        const widthsAfterRowClick = segsAfterRowClick.map(s => s.getBoundingClientRect().width);
        const sameSegsAfterRowClick = segsBefore.every((s, i) => s === segsAfterRowClick[i]);
        const maxWidthDeltaRowClick = Math.max(...widthsBefore.map((w, i) => Math.abs(w - widthsAfterRowClick[i])));
        const hlKeyAfterRowClick = root.getAttribute('data-hl-key');
        const mcpDetailExists = Boolean(root.querySelector('[data-testid="ag-compact-detail-mcpTools"]'));

        // 4. 触发一次同构轮询 render（非 force），验证不会重建 DOM 或重置锁定态
        window.__cpCtrl.render(window.__ctxDark, window.__quotaDark);
        const segsAfterPoll = Array.from(root.querySelectorAll('.ag-cp-seg'));
        const sameSegsAfterPoll = segsBefore.every((s, i) => s === segsAfterPoll[i]);

        // 5. 再次点击已锁定的 mcpTools 行，取消锁定并原地收起
        mcpRow.click();
        const sameSegsAfterUnpin = segsBefore.every((s, i) => s === root.querySelectorAll('.ag-cp-seg')[i]);
        const hlKeyAfterUnpin = root.getAttribute('data-hl-key');
        const mcpDetailRemoved = !root.querySelector('[data-testid="ag-compact-detail-mcpTools"]');

        // 6. 原生弹窗内点按「系统工具」色段同样验证零重建
        const popWrap = document.querySelector('[data-ag-native-popover-compact="true"]');
        const popSegsBefore = Array.from(popWrap.querySelectorAll('.ag-cp-seg'));
        const popSysSeg = popWrap.querySelector('.ag-cp-seg[data-cp-seg-key="systemTools"]');
        popSysSeg.click();
        const popSegsAfter = Array.from(popWrap.querySelectorAll('.ag-cp-seg'));
        const popSameSegs = popSegsBefore.every((s, i) => s === popSegsAfter[i]);
        const popDetailExists = Boolean(popWrap.querySelector('[data-testid="ag-popover-detail-systemTools"]'));

        // 7. 最后让精简概览卡片停在「系统工具」高亮展开状态，供截图 03 拍摄
        sysToolSeg.click(); // 取消展开若已展开
        if (!root.querySelector('[data-testid="ag-compact-detail-systemTools"]')) {
          sysToolSeg.click();
        }
        const ovRect = document.getElementById('mock-overview-panel').getBoundingClientRect();

        return {
          sameBarAfterSegClick,
          sameSegsAfterSegClick,
          maxWidthDeltaSegClick,
          hlKeyAfterSegClick,
          sysSegHasHl,
          otherSegOpacity,
          sysDetailExists,
          hlKeyAfterLeave,
          sysSegStillHlAfterLeave,
          sameSegsAfterRowClick,
          maxWidthDeltaRowClick,
          hlKeyAfterRowClick,
          mcpDetailExists,
          sameSegsAfterPoll,
          sameSegsAfterUnpin,
          hlKeyAfterUnpin,
          mcpDetailRemoved,
          popSameSegs,
          popDetailExists,
          ovClip: { x: ovRect.left, y: ovRect.top, width: ovRect.width, height: ovRect.height }
        };
      })();
    `);

    assert.equal(clickZeroFlickerRes.sameBarAfterSegClick, true, '点击色段后 .ag-cp-bar 必须是同一 DOM 实例');
    assert.equal(clickZeroFlickerRes.sameSegsAfterSegClick, true, '点击色段后所有 .ag-cp-seg 必须是同一 DOM 实例');
    assert.equal(clickZeroFlickerRes.maxWidthDeltaSegClick, 0, `点击色段后进度条色段宽度必须 0.0px 变化，实测 ${clickZeroFlickerRes.maxWidthDeltaSegClick}`);
    assert.equal(clickZeroFlickerRes.hlKeyAfterSegClick, 'systemTools');
    assert.equal(clickZeroFlickerRes.sysSegHasHl, true);
    assert.ok(clickZeroFlickerRes.otherSegOpacity < 0.4, `非高亮色段应柔和变暗，实测 opacity=${clickZeroFlickerRes.otherSegOpacity}`);
    assert.equal(clickZeroFlickerRes.sysDetailExists, true, '点击色段应原地展开对应子项');
    assert.equal(clickZeroFlickerRes.hlKeyAfterLeave, 'systemTools', '移出鼠标后已锁定项应保持高亮');
    assert.equal(clickZeroFlickerRes.sysSegStillHlAfterLeave, true);
    assert.equal(clickZeroFlickerRes.sameSegsAfterRowClick, true, '点击分类行后所有 .ag-cp-seg 必须是同一 DOM 实例');
    assert.equal(clickZeroFlickerRes.maxWidthDeltaRowClick, 0, '点击分类行后进度条色段宽度必须 0.0px 变化');
    assert.equal(clickZeroFlickerRes.hlKeyAfterRowClick, 'mcpTools');
    assert.equal(clickZeroFlickerRes.mcpDetailExists, true);
    assert.equal(clickZeroFlickerRes.sameSegsAfterPoll, true, '常规轮询 render 不得重建已原地展开的 DOM');
    assert.equal(clickZeroFlickerRes.sameSegsAfterUnpin, true, '再次点击取消锁定时不得重建 DOM');
    assert.equal(clickZeroFlickerRes.hlKeyAfterUnpin, null);
    assert.equal(clickZeroFlickerRes.mcpDetailRemoved, true);
    assert.equal(clickZeroFlickerRes.popSameSegs, true, '原生弹窗内点按色段不得重建 DOM');
    assert.equal(clickZeroFlickerRes.popDetailExists, true);

    await new Promise(r => setTimeout(r, 140));
    if (screenshotDir) {
      await cdp1.screenshotClip(clickZeroFlickerRes.ovClip, path.join(screenshotDir, '03-compact-bar-segment-click-in-place-highlight.png'));
    }

    await browser1.close();
    browser1 = null;

    // =========================================================================
    // 阶段 B：项 8（完整渲染器端到端：compact 点击浮层图标呼出概览零报错框 + full 点击展开完整面板）
    // =========================================================================
    browser2 = await launchHeadlessChrome(`${baseUrl}/full-renderer`, userDataDir2, {
      width: 1280,
      height: 820,
      deviceScaleFactor: 2
    });
    const cdp2 = browser2.cdp;

    // 等待通过 <script src="/meter-renderer.js"> 自动加载的完整渲染器启动完成
    const bootDeadline = Date.now() + 10000;
    let bootReady = false;
    while (Date.now() < bootDeadline) {
      bootReady = await cdp2.evaluate(`Boolean(window.__AGContextMeter && document.getElementById('ag-context-meter')?.shadowRoot)`);
      if (bootReady) break;
      await new Promise(r => setTimeout(r, 120));
    }
    assert.equal(bootReady, true, '完整渲染器应在真实 Chromium 中成功启动');

    // 场景 1：displayMode === 'compact'，右栏初始关闭（且默认选中 Browser 标签），打开浮层后点击右上角侧边栏小图标
    const compactModeRes = await cdp2.evaluate(`
      (async () => {
        const api = window.__AGContextMeter;
        if (typeof api.setDisplayModeForTest === 'function') api.setDisplayModeForTest('compact');
        else if (typeof api.setDisplayMode === 'function') api.setDisplayMode('compact', { persist: false });
        window.__hostStub.selectTab('browser');
        window.__hostStub.setAuxOpen(false);
        await new Promise(r => setTimeout(r, 150));

        // 点击底部圆环触发原生上下文浮层
        document.querySelector('[data-testid="context-usage-indicator"]').click();
        await new Promise(r => setTimeout(r, 180));

        const entryBtn = document.querySelector('[data-testid="ag-context-meter-native-popover-entry"]');
        const compactTip = entryBtn ? (entryBtn.title || entryBtn.getAttribute('aria-label') || '') : '';
        const hasBtn = Boolean(entryBtn);
        if (entryBtn) entryBtn.click();

        // 等待异步展开与潜在任何定时器（避免旧版 3 次自愈弹出报错框）
        await new Promise(r => setTimeout(r, 700));

        const auxEl = document.getElementById('mock-aux-sidebar');
        const ovPanel = document.getElementById('mock-overview-panel');
        const cpRoot = document.getElementById('ag-compact-right-pane-root');
        const fallbackCount = document.querySelectorAll('[data-om-aux-fallback="true"], [data-om-aux-fallback-host="true"]').length;
        const pageHasErrorText = (document.body.textContent || '').includes('右侧面板内容加载失败');
        const hostEl = document.getElementById('ag-context-meter');
        const hostHidden = Boolean(hostEl && hostEl.hidden);

        return {
          hasBtn,
          compactTip,
          auxOpened: Boolean(auxEl && !auxEl.hidden),
          overviewActive: Boolean(ovPanel && !ovPanel.hidden),
          compactRootMounted: Boolean(cpRoot && cpRoot.isConnected && cpRoot.childElementCount > 0),
          fallbackCount,
          pageHasErrorText,
          hostHidden
        };
      })();
    `);

    assert.equal(compactModeRes.hasBtn, true, 'compact 模式下原生浮层应挂载右上角侧边栏小图标');
    assert.ok(compactModeRes.compactTip.includes('概览') || compactModeRes.compactTip.toLowerCase().includes('compact'), `compact 提示文案应对应精简概览: ${compactModeRes.compactTip}`);
    assert.equal(compactModeRes.auxOpened, true, 'compact 模式点击图标后应自动展开右侧辅助栏');
    assert.equal(compactModeRes.overviewActive, true, 'compact 模式点击图标后应自动切回原生「概览」标签页');
    assert.equal(compactModeRes.compactRootMounted, true, 'compact 模式点击图标后应挂载精简上下文面板');
    assert.equal(compactModeRes.fallbackCount, 0, 'compact 模式下严禁出现 [data-om-aux-fallback="true"] 报错框');
    assert.equal(compactModeRes.pageHasErrorText, false, 'compact 模式下严禁出现「右侧面板内容加载失败」报错文案');

    // 导出截图 04（精简模式下点击小图标后干净呼出右侧概览精简面板，零报错框）
    if (screenshotDir) {
      await cdp2.screenshotClip(null, path.join(screenshotDir, '04-compact-mode-icon-click-opens-overview-cleanly.png'));
    }

    // 场景 2：切换到 displayMode === 'full'，点击同一侧边栏小图标，验证完整上下文面板成功展开显示
    const fullModeRes = await cdp2.evaluate(`
      (async () => {
        const api = window.__AGContextMeter;
        if (typeof api.setDisplayModeForTest === 'function') api.setDisplayModeForTest('full');
        else if (typeof api.setDisplayMode === 'function') api.setDisplayMode('full', { persist: false });
        window.__hostStub.setAuxOpen(false);
        await new Promise(r => setTimeout(r, 150));

        document.querySelector('[data-testid="context-usage-indicator"]').click();
        await new Promise(r => setTimeout(r, 180));

        const entryBtn = document.querySelector('[data-testid="ag-context-meter-native-popover-entry"]');
        const fullTip = entryBtn ? (entryBtn.title || entryBtn.getAttribute('aria-label') || '') : '';
        if (entryBtn) entryBtn.click();
        await new Promise(r => setTimeout(r, 400));

        const hostEl = document.getElementById('ag-context-meter');
        const panelEl = hostEl?.shadowRoot?.getElementById('panel');
        const auxEl = document.getElementById('mock-aux-sidebar');
        const fallbackCount = document.querySelectorAll('[data-om-aux-fallback="true"], [data-om-aux-fallback-host="true"]').length;

        return {
          fullTip,
          auxOpened: Boolean(auxEl && !auxEl.hidden),
          hostVisible: Boolean(hostEl && !hostEl.hidden),
          panelOpen: Boolean(panelEl && !panelEl.hidden),
          fallbackCount
        };
      })();
    `);

    assert.ok(fullModeRes.fullTip.includes('完整') || fullModeRes.fullTip.toLowerCase().includes('full'), `full 提示文案应对应完整面板: ${fullModeRes.fullTip}`);
    assert.equal(fullModeRes.auxOpened, true, 'full 模式点击图标后应展开右侧辅助栏');
    assert.equal(fullModeRes.hostVisible, true, 'full 模式点击图标后完整面板 host 应可见');
    assert.equal(fullModeRes.panelOpen, true, 'full 模式点击图标后完整上下文面板应打开');
    assert.equal(fullModeRes.fallbackCount, 0, 'full 模式正常展开后不应出现报错框');

    assert.equal(cdp1.exceptions.length, 0, `Harness 页存在未捕获异常: ${cdp1.exceptions.join('; ')}`);
    assert.equal(cdp2.exceptions.length, 0, `Full renderer 页存在未捕获异常: ${cdp2.exceptions.join('; ')}`);
  } finally {
    if (browser1) await browser1.close();
    if (browser2) await browser2.close();
    if (server) {
      await new Promise(resolve => server.close(() => resolve()));
    }
    try { fs.rmSync(runDir, { recursive: true, force: true }); } catch { }
  }
});

function buildCompactVoidSidebarPageHtml(cid1, cid2) {
  return `<!doctype html>
<html lang="zh-CN" data-theme="dark" class="dark">
<head>
<meta charset="utf-8" />
<title>Antigravity Compact Mode No Black Void Sidebar Verification</title>
<style>
  :root {
    --background: #141417;
    --popover: #1c1c20;
    --foreground: #f4f4f5;
    --muted-foreground: #a1a1aa;
    --secondary-foreground: #a1a1aa;
    --border: rgba(255, 255, 255, 0.10);
    --card: #19191d;
    --primary: #3274f6;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden;
    background: var(--background); color: var(--foreground);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI Variable Text", "Segoe UI", "Microsoft YaHei UI", sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .app-shell { display: flex; flex-direction: column; width: 100%; height: 100%; }
  .titlebar {
    height: 38px; flex: 0 0 38px; display: flex; align-items: center; justify-content: space-between;
    padding: 0 14px; border-bottom: 1px solid var(--border); background: #16161a; font-size: 12.5px;
  }
  .titlebar-left { display: flex; align-items: center; gap: 10px; color: var(--muted-foreground); }
  .titlebar-badge {
    padding: 2px 8px; border-radius: 999px; background: rgba(47, 191, 113, 0.14);
    color: #34d399; font-weight: 600; font-size: 11.5px;
  }
  .titlebar-right { display: flex; align-items: center; gap: 8px; }
  .tb-btn {
    padding: 4px 10px; border-radius: 6px; border: 1px solid var(--border);
    background: rgba(255,255,255,0.03); color: var(--foreground); font-size: 12px; cursor: pointer;
  }
  .tb-btn[aria-expanded="true"], .tb-btn[aria-pressed="true"] {
    background: rgba(255,255,255,0.12); border-color: rgba(255,255,255,0.22);
  }
  .agy-sheet {
    flex: 1 1 auto; min-height: 0; display: flex; flex-direction: row; width: 100%; overflow: hidden;
  }
  .chat-pane {
    flex: 1 1 0px; min-width: 0; display: flex; flex-direction: column; padding: 20px 28px; position: relative;
    background: var(--background);
  }
  .chat-header {
    display: flex; align-items: center; justify-content: space-between; padding-bottom: 14px;
    border-bottom: 1px solid var(--border); margin-bottom: 18px;
  }
  .session-tabs { display: flex; gap: 8px; }
  .session-pill {
    padding: 5px 12px; border-radius: 8px; border: 1px solid var(--border);
    background: transparent; color: var(--muted-foreground); font-size: 12px; cursor: pointer;
  }
  .session-pill.active {
    background: rgba(50, 116, 246, 0.16); border-color: rgba(50, 116, 246, 0.45); color: #f4f4f5; font-weight: 600;
  }
  .chat-feed {
    flex: 1 1 auto; display: flex; flex-direction: column; gap: 14px; max-width: 860px; width: 100%; margin: 0 auto;
    justify-content: center;
  }
  .msg-bubble {
    padding: 14px 18px; border-radius: 12px; border: 1px solid var(--border); background: var(--card);
    font-size: 13.5px; line-height: 1.65;
  }
  .msg-bubble.user {
    align-self: flex-end; max-width: 72%; background: rgba(50, 116, 246, 0.14); border-color: rgba(50, 116, 246, 0.30);
  }
  .msg-meta {
    font-size: 11.5px; color: var(--muted-foreground); margin-bottom: 6px; display: flex; justify-content: space-between;
  }
  .status-strip {
    display: flex; flex-wrap: wrap; gap: 10px; padding: 10px 14px; border-radius: 10px;
    border: 1px solid rgba(47, 191, 113, 0.28); background: rgba(47, 191, 113, 0.08);
    font-size: 12px; color: #d1fae5;
  }
  .composer-box {
    margin-top: auto; max-width: 860px; width: 100%; margin-left: auto; margin-right: auto;
    border: 1px solid var(--border); border-radius: 12px; padding: 12px 16px;
    display: flex; align-items: center; justify-content: space-between; background: var(--card);
  }
  .aux-sidebar {
    width: 420px; flex: 0 0 420px; height: 100%; background: #09090b;
    border-left: 1px solid var(--border); display: flex; flex-direction: column; overflow: hidden;
  }
  .aux-sidebar[hidden] { display: none !important; }
  .aux-strip {
    display: flex; align-items: center; gap: 6px; padding: 8px 12px; border-bottom: 1px solid var(--border);
  }
  .aux-body { flex: 1 1 auto; display: flex; flex-direction: column; min-height: 0; overflow: hidden; }
  [data-testid="overview-panel"] {
    width: 360px; flex: 0 0 360px; height: 100%; background: var(--card);
    border-left: 1px solid var(--border); display: flex; flex-direction: column; overflow: hidden;
  }
  [data-testid="overview-panel"][hidden] { display: none !important; }
  .overview-header {
    padding: 10px 14px; border-bottom: 1px solid var(--border); font-size: 13px; font-weight: 600;
    display: flex; align-items: center; justify-content: space-between;
  }
  .overview-scroll { flex: 1 1 auto; overflow-y: auto; padding: 12px 14px; }
</style>
</head>
<body>
  <div class="app-shell">
    <header class="titlebar" data-testid="title-menu-bar">
      <div class="titlebar-left">
        <strong style="color:var(--foreground);">Antigravity</strong>
        <span class="titlebar-badge" id="mode-status-badge">精简模式 · 零黑洞自愈校验</span>
      </div>
      <div class="titlebar-right" data-testid="pane-titlebar-toolbar">
        <button type="button" class="tb-btn" data-testid="toggle-overview-panel" aria-pressed="false" aria-label="切换概览面板">≡ 概览</button>
        <button type="button" class="tb-btn" data-testid="toggle-aux-sidebar" aria-expanded="false" aria-label="Toggle right sidebar">◫ 右栏</button>
      </div>
    </header>

    <div class="agy-sheet" id="workspace-row">
      <section class="chat-pane" id="chat-pane-1" data-testid="conversation-view" data-pane-id="pane-1" data-cascade-id="${cid1}" data-conversation-id="${cid1}">
        <div class="chat-header">
          <div class="session-tabs">
            <button type="button" class="session-pill active" id="btn-sess-1">会话 A · ${cid1.slice(0, 8)}</button>
            <button type="button" class="session-pill" id="btn-sess-2">会话 B · ${cid2.slice(0, 8)}</button>
          </div>
          <span style="font-size:12px;color:var(--muted-foreground);" id="pane-width-readout">主会话区全宽</span>
        </div>

        <div class="chat-feed">
          <div class="msg-bubble user">
            <div class="msg-meta"><span>Elvis</span><span>精简模式切换会话实测</span></div>
            从完整模式开启右侧常驻侧栏后切到精简模式并切换会话，检查右侧是否还会冒出 35% 宽纯黑空壳死洞。
          </div>
          <div class="msg-bubble">
            <div class="msg-meta"><span>Gemini 4 Neon</span><span>自愈巡检已就绪</span></div>
            跨会话常驻侧栏系统已全面隔离精简模式：绝不自动点击 <code>toggle-aux-sidebar</code>、绝不挂载 <code>#ag-ws-pinned-aux-dock</code>，且遇到空壳侧栏自动收起并清零残留宽度。
          </div>
          <div class="status-strip" id="verify-status-strip">
            <span>✓ 零纯黑空壳辅助栏</span>
            <span>✓ 无 #ag-ws-pinned-aux-dock</span>
            <span>✓ 无残留 data-ag-aux-* 遮罩</span>
            <span>✓ 主对话区全宽舒展</span>
          </div>
        </div>

        <form class="composer-box surface-composer" data-testid="composer">
          <span style="color:var(--muted-foreground);font-size:12.5px;">Ask anything in Antigravity...</span>
          <button type="button" class="tb-btn" data-testid="context-usage-indicator" aria-expanded="false">39.8%</button>
        </form>
      </section>

      <aside data-testid="overview-panel" id="standalone-overview-panel" hidden>
        <div class="overview-header">
          <span>概览</span>
          <span style="font-size:11.5px;color:var(--muted-foreground);">原生概览 + 精简上下文</span>
        </div>
        <div class="overview-scroll" id="standalone-overview-scroll">
          <div style="font-size:12px;color:var(--muted-foreground);margin-bottom:8px;">原生概览区域</div>
        </div>
      </aside>

      <aside class="aux-sidebar" id="void-aux-sidebar" data-testid="aux-pane-split" data-side-panel-open="false" hidden>
        <div data-side-panel-focus-scope="true" id="void-aux-scope" style="display:flex;flex-direction:column;flex:1 1 auto;min-height:0;width:100%;">
          <div class="aux-strip" data-side-panel-strip="true" id="void-aux-strip" role="tablist"></div>
          <div class="aux-body" id="void-aux-body" data-side-panel-body="true"></div>
        </div>
      </aside>
    </div>
  </div>

  <script>
    (function setupVoidHostStub() {
      const auxEl = document.getElementById('void-aux-sidebar');
      const ovEl = document.getElementById('standalone-overview-panel');
      const toggleAuxBtn = document.querySelector('[data-testid="toggle-aux-sidebar"]');
      const toggleOvBtn = document.querySelector('[data-testid="toggle-overview-panel"]');
      const paneEl = document.getElementById('chat-pane-1');
      const btnSess1 = document.getElementById('btn-sess-1');
      const btnSess2 = document.getElementById('btn-sess-2');

      window.__counters = { auxToggleClicks: 0, ovToggleClicks: 0 };
      window.__ovToggleWorks = true;

      function setAuxOpen(open, opts = {}) {
        auxEl.hidden = !open;
        auxEl.setAttribute('data-side-panel-open', open ? 'true' : 'false');
        toggleAuxBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (opts.inlineWidthPx) {
          auxEl.style.width = opts.inlineWidthPx + 'px';
          auxEl.style.flexBasis = opts.inlineWidthPx + 'px';
        }
      }

      function setOverviewOpen(open) {
        ovEl.hidden = !open;
        toggleOvBtn.setAttribute('aria-pressed', open ? 'true' : 'false');
      }

      toggleAuxBtn.addEventListener('click', () => {
        window.__counters.auxToggleClicks += 1;
        setAuxOpen(auxEl.hidden);
      });

      toggleOvBtn.addEventListener('click', () => {
        window.__counters.ovToggleClicks += 1;
        if (window.__ovToggleWorks) {
          setOverviewOpen(ovEl.hidden);
        }
      });

      function switchSession(cid) {
        paneEl.setAttribute('data-cascade-id', cid);
        paneEl.setAttribute('data-conversation-id', cid);
        btnSess1.classList.toggle('active', cid === '${cid1}');
        btnSess2.classList.toggle('active', cid === '${cid2}');
        try { window.history.pushState({}, '', '/c/' + cid); } catch { }
        window.dispatchEvent(new PopStateEvent('popstate'));
      }

      btnSess1.addEventListener('click', () => switchSession('${cid1}'));
      btnSess2.addEventListener('click', () => switchSession('${cid2}'));

      window.__voidHostStub = { setAuxOpen, setOverviewOpen, switchSession };

      try { window.history.replaceState({}, '', '/c/${cid1}'); } catch { }
      try {
        localStorage.setItem('ag_dock_position', 'aux');
        localStorage.setItem('ag_display_mode', 'full');
        localStorage.setItem('ag_aux_coexist_mode', 'native-tab');
      } catch { }

      window.__persistedSettings = {
        ok: true,
        dockPosition: 'aux',
        panelDockMode: 'aux',
        displayMode: 'full',
        auxCoexistMode: 'native-tab',
        rightPaneNativePopoverEntry: true,
        compactModeToggleGuideSeen: true,
        dualModeShowcaseV1017Seen: true,
        uiPreferences: {
          panelLanguage: 'zh-CN',
          themeMode: 'dark',
          dockPosition: 'aux',
          panelDockMode: 'aux',
          displayMode: 'full',
          auxCoexistMode: 'native-tab',
          rightPaneNativePopoverEntry: true,
          compactModeToggleGuideSeen: true,
          dualModeShowcaseV1017Seen: true
        }
      };

      const nowMs = Date.now();
      window.contextMeterAPI = {
        getRuntimeInfo: async () => ({ ok: true, backendVersion: '1.0.34', backendSource: 'electron-ipc', hostSupportsRestart: true }),
        getSettings: async () => JSON.parse(JSON.stringify(window.__persistedSettings)),
        saveSettings: async (patch) => {
          if (patch && typeof patch === 'object') {
            Object.assign(window.__persistedSettings, patch);
            if (patch.uiPreferences) Object.assign(window.__persistedSettings.uiPreferences, patch.uiPreferences);
          }
          return { ok: true, uiPreferences: window.__persistedSettings.uiPreferences };
        },
        scan: async () => ({
          ok: true,
          data: {
            found: true,
            cascadeId: paneEl.getAttribute('data-cascade-id') || '${cid1}',
            title: 'Compact Void Guard Session',
            model: 'gemini-4-neon-high',
            contextUsed: 204000,
            contextLimit: 512000,
            inputTokens: 204000,
            outputTokens: 6400,
            cacheReadTokens: 162000,
            turns: 6,
            steps: 14
          }
        }),
        getSessionTimeline: async () => ({
          ok: true,
          data: {
            cascadeId: paneEl.getAttribute('data-cascade-id') || '${cid1}',
            revision: 3,
            turns: [
              {
                stepIndex: 1,
                turnIndex: 1,
                timestampMs: nowMs - 60000,
                model: 'gemini-4-neon-high',
                inputTokens: 204000,
                outputTokens: 6400,
                cacheReadTokens: 162000,
                contextLimit: 512000
              }
            ],
            contextFromDb: { groups: [] }
          }
        }),
        getQuota: async () => ({
          ok: true,
          data: {
            accountEmail: 'elvis@example.com',
            windows: [
              { windowKey: '5h', label: '5h', remainingPct: 66, resetAtMs: nowMs + 3 * 3600 * 1000 },
              { windowKey: '7d', label: '7d', remainingPct: 82, resetAtMs: nowMs + 5 * 86400 * 1000 }
            ]
          }
        }),
        getUnlockStatus: async () => ({ ok: true, supported: false }),
        getPricingConfig: async () => ({ ok: true, pricing: {} }),
        getUsageAnalytics: async () => ({ ok: true, totals: {}, daily: [] }),
        onUpdate: () => () => {}
      };
    })();
  </script>
  <script src="/meter-core.js"></script>
  <script src="/meter-renderer.js"></script>
</body>
</html>`;
}

test('v1.0.34 Item 10 专项验收：精简模式跨会话侧栏全面隔离、空壳黑洞自动收起与概览按钮优先触发', async () => {
  const browserExe = findBrowserExecutable();
  assert.ok(browserExe, '缺少本机 Chrome/Edge，无法执行真实 Chromium 验证');

  const tmpRoot = getSafeTmpRoot();
  const runDir = path.join(tmpRoot, `run-void-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const userDataDir = path.join(runDir, 'chrome-profile-void');
  const tmpRendererBundlePath = path.join(runDir, 'meter-renderer-void-test.js');
  const screenshotDir = process.env.AG_EXPORT_SCREENSHOTS_DIR || '';

  fs.mkdirSync(userDataDir, { recursive: true });
  buildRenderer({ targetFile: tmpRendererBundlePath });
  const tempRendererCode = fs.readFileSync(tmpRendererBundlePath, 'utf8');

  const cid1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const cid2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  let server = null;
  let browser = null;

  try {
    server = http.createServer((req, res) => {
      if (req.url === '/void-test' || req.url.startsWith('/c/')) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(buildCompactVoidSidebarPageHtml(cid1, cid2));
      } else if (req.url === '/meter-core.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
        res.end(CORE_CODE);
      } else if (req.url === '/meter-renderer.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
        res.end(tempRendererCode);
      } else {
        res.writeHead(404);
        res.end('not found');
      }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    browser = await launchHeadlessChrome(`${baseUrl}/void-test`, userDataDir, {
      width: 1280,
      height: 820,
      deviceScaleFactor: 2
    });
    const cdp = browser.cdp;

    const bootDeadline = Date.now() + 10000;
    let bootReady = false;
    while (Date.now() < bootDeadline) {
      bootReady = await cdp.evaluate(`Boolean(window.__AGContextMeter && document.getElementById('ag-context-meter')?.shadowRoot)`);
      if (bootReady) break;
      await new Promise(r => setTimeout(r, 120));
    }
    assert.equal(bootReady, true, '渲染器应在真实 Chromium 中成功启动');

    // 场景 1：完整模式开启 auxGlobalSidePanelPin = 'open' -> 切到 compact 模式 -> 切换会话并触发跨会话侧栏同步
    const scenario1 = await cdp.evaluate(`
      (async () => {
        const api = window.__AGContextMeter;
        // 模拟完整模式下右侧常驻固定为 open
        api.setDisplayMode('full', { persist: false });
        api.setAuxGlobalSidePanelPinForTest('open');
        await new Promise(r => setTimeout(r, 100));

        // 切入精简模式（保留 auxGlobalSidePanelPin = 'open' 的历史遗留态）
        api.setDisplayMode('compact', { persist: false });
        api.setAuxGlobalSidePanelPinForTest('open');
        window.__voidHostStub.setAuxOpen(false);
        window.__counters.auxToggleClicks = 0;
        window.__counters.ovToggleClicks = 0;

        // 模拟在精简模式下切换会话并直接触发跨会话侧栏同步 + DOM 巡检
        window.__voidHostStub.switchSession('${cid2}');
        api.triggerCrossSessionPinSyncForTest(document.getElementById('chat-pane-1'), 'open');
        api.flushHostDomMutationCheckForTest();
        await new Promise(r => setTimeout(r, 360));

        const wsRect = document.getElementById('workspace-row').getBoundingClientRect();
        const paneRect = document.getElementById('chat-pane-1').getBoundingClientRect();
        const auxEl = document.getElementById('void-aux-sidebar');
        const guardState = api.getCompactVoidGuardStateForTest();

        return {
          auxToggleClicks: window.__counters.auxToggleClicks,
          hasPinnedDock: Boolean(document.getElementById('ag-ws-pinned-aux-dock')),
          forceKeepCount: document.querySelectorAll('[data-ag-ws-force-keep-open="true"]').length,
          auxHidden: Boolean(auxEl && auxEl.hidden),
          paneWidth: Math.round(paneRect.width),
          wsWidth: Math.round(wsRect.width),
          rightVoidPx: Math.round(wsRect.right - paneRect.right),
          guardState
        };
      })();
    `);

    assert.equal(scenario1.auxToggleClicks, 0, '精简模式切会话绝不得自动点击 toggle-aux-sidebar');
    assert.equal(scenario1.hasPinnedDock, false, '精简模式绝不得挂载 #ag-ws-pinned-aux-dock');
    assert.equal(scenario1.forceKeepCount, 0, '精简模式绝不得设置 data-ag-ws-force-keep-open="true"');
    assert.equal(scenario1.auxHidden, true, '精简模式切会话后空右侧辅助栏必须保持收起');
    assert.equal(scenario1.guardState.pluginWorkspaceLayoutActive, false, '精简模式下 isPluginWorkspaceLayoutActive 必须返回 false');
    assert.ok(scenario1.rightVoidPx <= 2, `主会话区右侧出现黑洞残留: ${scenario1.rightVoidPx}px`);

    // 场景 2：精简模式下出现无原生页签的纯黑空壳辅助栏 + 5 种残留属性 + 固定宽度 -> 自愈收起并彻底清零
    const scenario2 = await cdp.evaluate(`
      (async () => {
        const api = window.__AGContextMeter;
        const auxEl = document.getElementById('void-aux-sidebar');
        const bodyEl = document.getElementById('void-aux-body');
        // 人为构造纯黑空壳辅助栏（展开态、420px 固定宽、0 原生页签、0 概览、0 实质内容）与 5 种残留属性
        window.__voidHostStub.setAuxOpen(true, { inlineWidthPx: 420 });
        auxEl.setAttribute('data-ag-aux-split-single', 'true');
        auxEl.setAttribute('data-ag-aux-meter-host', 'true');
        bodyEl.setAttribute('data-ag-aux-host-hidden', 'true');
        bodyEl.setAttribute('data-ag-aux-native-occluded', 'true');
        bodyEl.setAttribute('data-ag-aux-body-hosted', 'true');
        bodyEl.style.visibility = 'hidden';
        bodyEl.style.pointerEvents = 'none';
        window.__counters.auxToggleClicks = 0;

        // 触发 DOM 巡检自愈
        api.flushHostDomMutationCheckForTest();
        await new Promise(r => setTimeout(r, 160));

        const wsRect = document.getElementById('workspace-row').getBoundingClientRect();
        const paneRect = document.getElementById('chat-pane-1').getBoundingClientRect();
        const residualAttrsCount = document.querySelectorAll(
          '[data-ag-aux-split-single="true"], [data-ag-aux-meter-host="true"], [data-ag-aux-host-hidden="true"], [data-ag-aux-native-occluded="true"], [data-ag-aux-body-hosted="true"]'
        ).length;

        const readout = document.getElementById('pane-width-readout');
        if (readout) readout.textContent = '主会话区全宽 ' + Math.round(paneRect.width) + 'px / ' + Math.round(wsRect.width) + 'px（右侧黑洞 0px）';

        return {
          auxToggleClicks: window.__counters.auxToggleClicks,
          auxHidden: Boolean(auxEl.hidden),
          auxInlineWidth: auxEl.style.width || '',
          residualAttrsCount,
          bodyVisibility: bodyEl.style.visibility || '',
          paneWidth: Math.round(paneRect.width),
          wsWidth: Math.round(wsRect.width),
          rightVoidPx: Math.round(wsRect.right - paneRect.right)
        };
      })();
    `);

    assert.equal(scenario2.auxToggleClicks, 1, '精简模式发现 0 内容纯黑空壳辅助栏时应自动点击原生开关收起');
    assert.equal(scenario2.auxHidden, true, '空壳辅助栏应已被收起隐藏');
    assert.equal(scenario2.auxInlineWidth, '', '空壳辅助栏残留内联宽度应已清零');
    assert.equal(scenario2.residualAttrsCount, 0, '5 种残留 data-ag-aux-* 属性必须全部清零');
    assert.equal(scenario2.bodyVisibility, '', '残留 visibility:hidden 遮罩必须恢复');
    assert.ok(scenario2.rightVoidPx <= 2, `空壳自愈后主会话区右侧仍有黑洞: ${scenario2.rightVoidPx}px`);

    // 导出高保真截图 05（精简模式切会话 + 空壳辅助栏自动收起后，主对话区 100% 全宽舒展，零纯黑空洞）
    if (screenshotDir) {
      await new Promise(r => setTimeout(r, 120));
      await cdp.screenshotClip(null, path.join(screenshotDir, '05-compact-no-black-void-sidebar.png'));
    }

    // 场景 3A：openModeAwareContextInRightPane 在精简模式下优先触发宿主原生 Overview 按钮（不先误点 toggle-aux-sidebar）
    const scenario3a = await cdp.evaluate(`
      (async () => {
        const api = window.__AGContextMeter;
        window.__ovToggleWorks = true;
        window.__voidHostStub.setAuxOpen(false);
        window.__voidHostStub.setOverviewOpen(false);
        window.__counters.auxToggleClicks = 0;
        window.__counters.ovToggleClicks = 0;

        // 通过逐轮入口/模式感知入口打开精简右栏
        const res = await api.openModeAwareContextInRightPaneForTest('${cid2}');
        await new Promise(r => setTimeout(r, 120));
        const ovEl = document.getElementById('standalone-overview-panel');
        const auxEl = document.getElementById('void-aux-sidebar');

        return {
          res,
          ovToggleClicks: window.__counters.ovToggleClicks,
          auxToggleClicks: window.__counters.auxToggleClicks,
          overviewVisible: Boolean(ovEl && !ovEl.hidden),
          auxStillHidden: Boolean(auxEl && auxEl.hidden),
          compactRootMounted: Boolean(document.getElementById('ag-compact-right-pane-root')?.isConnected)
        };
      })();
    `);

    assert.equal(scenario3a.ovToggleClicks, 1, '精简模式应优先点击宿主原生 Overview 概览按钮');
    assert.equal(scenario3a.auxToggleClicks, 0, '点击 Overview 按钮已出现 overview-panel 时不得再点击 toggle-aux-sidebar');
    assert.equal(scenario3a.overviewVisible, true, '原生概览面板应已展开');
    assert.equal(scenario3a.auxStillHidden, true, '空辅助栏应保持关闭');
    assert.equal(scenario3a.compactRootMounted, true, '精简上下文卡片应成功挂载到原生概览面板内');

    // 场景 3B：当 Overview 按钮无效且展开的辅助栏本身为 0 原生页签纯黑空壳时，立即自动收起刚点开的空辅助栏
    const scenario3b = await cdp.evaluate(`
      (async () => {
        const api = window.__AGContextMeter;
        window.__ovToggleWorks = false;
        window.__voidHostStub.setAuxOpen(false);
        window.__voidHostStub.setOverviewOpen(false);
        window.__counters.auxToggleClicks = 0;
        window.__counters.ovToggleClicks = 0;

        await api.openModeAwareContextInRightPaneForTest('${cid2}');
        await new Promise(r => setTimeout(r, 120));
        const auxEl = document.getElementById('void-aux-sidebar');
        const wsRect = document.getElementById('workspace-row').getBoundingClientRect();
        const paneRect = document.getElementById('chat-pane-1').getBoundingClientRect();

        return {
          ovToggleClicks: window.__counters.ovToggleClicks,
          auxToggleClicks: window.__counters.auxToggleClicks,
          auxCollapsedBack: Boolean(auxEl && auxEl.hidden),
          rightVoidPx: Math.round(wsRect.right - paneRect.right)
        };
      })();
    `);

    assert.ok(scenario3b.ovToggleClicks >= 1, '兜底场景应先尝试点击 Overview 按钮');
    assert.equal(scenario3b.auxToggleClicks, 2, '兜底点开 0 内容空辅助栏后必须立即自动收起（1 开 + 1 关）');
    assert.equal(scenario3b.auxCollapsedBack, true, '0 内容空辅助栏绝不得残留在屏幕上');
    assert.ok(scenario3b.rightVoidPx <= 2, `空辅助栏收起后主会话区右侧必须 0px 黑洞，实测 ${scenario3b.rightVoidPx}px`);

    assert.equal(cdp.exceptions.length, 0, `Void test 页存在未捕获异常: ${cdp.exceptions.join('; ')}`);
  } finally {
    if (browser) await browser.close();
    if (server) {
      await new Promise(resolve => server.close(() => resolve()));
    }
    try { fs.rmSync(runDir, { recursive: true, force: true }); } catch { }
  }
});

function buildCompactBrowserAuxTopbarHtml(cid) {
  return `<!doctype html>
<html lang="zh-CN" data-theme="dark" class="dark">
<head>
<meta charset="utf-8" />
<title>Compact Mode + Aux Browser Sidebar Topbar Single-Line Regression</title>
<style>
  :root {
    --background: #141416;
    --foreground: #ececef;
    --secondary: rgba(255, 255, 255, 0.08);
    --secondary-foreground: #a1a1aa;
    --muted: rgba(255, 255, 255, 0.06);
    --muted-foreground: #8e8e98;
    --border: rgba(255, 255, 255, 0.10);
    --primary: #3b82f6;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden;
    background: #121214; color: var(--foreground);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI Variable", "Segoe UI", "Microsoft YaHei UI", sans-serif;
  }
  .app-shell {
    display: flex; width: 100%; height: 100%; overflow: hidden;
  }
  .left-rail {
    width: 224px; flex: 0 0 224px; background: #161618; border-right: 1px solid rgba(255,255,255,0.08);
    display: flex; flex-direction: column; padding: 12px 10px; gap: 8px;
  }
  .rail-title {
    font-size: 12px; font-weight: 600; color: #a1a1aa; padding: 4px 8px; letter-spacing: 0.02em;
  }
  .rail-item {
    display: flex; align-items: center; justify-content: space-between;
    padding: 7px 10px; border-radius: 8px; font-size: 12.5px; color: #c8c8d0;
  }
  .rail-item.is-active {
    background: rgba(255,255,255,0.08); color: #f4f4f6; font-weight: 500;
  }
  .agy-sheet {
    flex: 1 1 auto; min-width: 0; display: flex; flex-direction: row; height: 100%; overflow: hidden;
  }
  .chat-pane {
    flex: 1 1 0; min-width: 320px; display: flex; flex-direction: column;
    background: #141416; border-right: 1px solid rgba(255,255,255,0.09); overflow: hidden;
  }
  .chat-titlebar {
    height: 44px; flex: 0 0 44px; padding: 0 12px;
    display: flex; align-items: center; justify-content: space-between; gap: 10px;
    border-bottom: 1px solid rgba(255,255,255,0.08);
    background: #17171a;
  }
  .chat-breadcrumb {
    display: flex; align-items: center; gap: 6px; min-width: 0; flex: 1 1 auto;
    font-size: 13px; color: #d4d4d8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .chat-breadcrumb .muted { color: #8e8e98; }
  .chat-titlebar-actions {
    display: flex; align-items: center; gap: 4px; flex: 0 0 auto; min-width: 0;
  }
  .native-hdr-btn {
    appearance: none; height: 28px; min-width: 28px; padding: 0 8px;
    border-radius: 7px; border: 1px solid transparent; background: transparent;
    color: #b4b4bd; font: inherit; font-size: 12px; cursor: pointer;
    display: inline-flex; align-items: center; justify-content: center; gap: 5px;
    flex: 0 0 auto; white-space: nowrap;
  }
  .native-hdr-btn:hover { background: rgba(255,255,255,0.07); color: #f4f4f6; }
  .native-hdr-btn.is-icon { width: 28px; padding: 0; }
  .chat-body {
    flex: 1 1 auto; overflow-y: auto; padding: 20px 22px; display: flex; flex-direction: column; gap: 16px;
  }
  .msg-user {
    align-self: flex-end; max-width: 82%; padding: 10px 14px; border-radius: 12px;
    background: #232328; border: 1px solid rgba(255,255,255,0.08); font-size: 13px; line-height: 1.55;
  }
  .msg-assistant {
    align-self: flex-start; max-width: 92%; font-size: 13.5px; line-height: 1.65; color: #e4e4e7;
  }
  .msg-meta-pill {
    display: inline-flex; align-items: center; gap: 8px; margin-top: 8px;
    padding: 5px 10px; border-radius: 8px; background: rgba(34,197,94,0.10);
    border: 1px solid rgba(34,197,94,0.28); color: #86efac; font-size: 11.5px;
  }
  .chat-composer {
    margin: 0 18px 16px; padding: 12px 14px; border-radius: 12px;
    border: 1px solid rgba(255,255,255,0.10); background: #1c1c20;
    color: #8e8e98; font-size: 13px;
  }
  .aux-sidebar {
    width: 560px; flex: 0 0 560px; height: 100%; display: flex; flex-direction: column;
    background: #18181b; min-width: 0;
  }
  .aux-sidebar[data-side-panel-open="false"] { display: none; }
  .aux-focus-scope {
    display: flex; flex-direction: column; width: 100%; height: 100%; min-width: 0;
  }
  .aux-strip {
    height: 38px; flex: 0 0 38px; padding: 0 10px;
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    border-bottom: 1px solid rgba(255,255,255,0.09); background: #1a1a1e;
  }
  .aux-strip-tabs { display: flex; align-items: center; gap: 6px; min-width: 0; }
  .aux-tab {
    display: inline-flex; align-items: center; gap: 6px; height: 26px; padding: 0 10px;
    border-radius: 7px; border: 1px solid rgba(255,255,255,0.10);
    background: rgba(255,255,255,0.08); color: #f4f4f6; font-size: 12px; cursor: pointer;
  }
  .aux-body {
    flex: 1 1 auto; min-height: 0; min-width: 0; display: flex; flex-direction: column; overflow: hidden;
  }
  .browser-toolbar {
    height: 38px; flex: 0 0 38px; padding: 0 10px; display: flex; align-items: center; gap: 8px;
    border-bottom: 1px solid rgba(255,255,255,0.08); background: #141417;
  }
  .browser-url {
    flex: 1 1 auto; height: 26px; padding: 0 10px; border-radius: 7px;
    border: 1px solid rgba(255,255,255,0.10); background: #1e1e23;
    color: #d4d4d8; font-size: 12px; display: flex; align-items: center;
  }
  .browser-viewport {
    flex: 1 1 auto; padding: 24px; background: #111114; color: #d4d4d8;
    display: flex; flex-direction: column; gap: 14px;
  }
  .browser-card {
    padding: 16px 18px; border-radius: 12px; background: #19191e;
    border: 1px solid rgba(255,255,255,0.08);
  }
  .browser-card h3 { margin: 0 0 8px; font-size: 15px; color: #f4f4f6; }
  .browser-card p { margin: 0; font-size: 12.5px; line-height: 1.6; color: #a1a1aa; }
  .overview-drawer {
    width: 320px; flex: 0 0 320px; height: 100%; overflow-y: auto;
    border-left: 1px solid rgba(255,255,255,0.08); background: #17171a; padding: 12px;
  }
  .overview-drawer[hidden] { display: none !important; }
</style>
</head>
<body>
  <div class="app-shell">
    <nav class="left-rail" aria-label="Conversations">
      <div class="rail-title">project-memory-test</div>
      <div class="rail-item is-active"><span>精简模式顶栏防叠行回归</span></div>
      <div class="rail-item"><span>内置浏览器侧栏共存检查</span></div>
      <div class="rail-item"><span>AGY Harness Hook Tricks</span></div>
    </nav>
    <div class="agy-sheet" data-side-panel-maximized="false">
      <main id="chat-pane" class="chat-pane" data-testid="conversation-view" data-cascade-id="${cid}">
        <header id="chat-titlebar" class="chat-titlebar" data-testid="titlebar">
          <div class="chat-breadcrumb">
            <span class="muted">project-memory-test</span>
            <span class="muted">/</span>
            <span>精简模式打开右侧内置浏览器侧栏回归测试</span>
          </div>
          <div id="chat-titlebar-actions" class="chat-titlebar-actions shrink-0" data-testid="pane-titlebar-toolbar">
            <button id="btn-native-overview" class="native-hdr-btn is-icon" type="button" data-testid="toggle-overview-panel" aria-label="Toggle overview panel" title="切换概览面板">
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="2.5" width="12" height="11" rx="2"/><line x1="10" y1="2.5" x2="10" y2="13.5"/></svg>
            </button>
            <button id="btn-native-share" class="native-hdr-btn" type="button" aria-label="Share" title="Share">
              <span>Share</span><span>↑</span>
            </button>
            <button id="btn-native-more" class="native-hdr-btn is-icon" type="button" aria-label="More options" title="More">⋮</button>
          </div>
        </header>
        <section class="chat-body">
          <div class="msg-user">精简模式下在右侧打开内置浏览器侧边栏时，聊天顶栏右上角绝不能漏出 ⇄ 精简模式 与 GitHub 图标叠成两行。</div>
          <div class="msg-assistant">
            已完成 <code>syncAuxContextBar()</code>、<code>syncAuxHeaderMerge()</code>、<code>ensureHostDocked()</code> 状态隔离与 <code>styles.css</code> 双保险封死，聊天顶栏仅保留单行水平居中对齐的原生操作按钮。
            <div id="verify-status-pill" class="msg-meta-pill">✓ 顶栏单行对齐 · 零辅助栏按钮泄漏 · 右侧内置浏览器共存正常</div>
          </div>
        </section>
        <div class="chat-composer">Ask anything...</div>
      </main>

      <aside id="browser-aux-sidebar" class="aux-sidebar" data-side-panel-open="true">
        <div id="browser-aux-scope" class="aux-focus-scope" data-side-panel-focus-scope="true">
          <div id="browser-aux-strip" class="aux-strip" data-side-panel-strip="true" data-active-tab-id="browser-live-1">
            <div class="aux-strip-tabs">
              <button id="native-browser-tab" class="aux-tab agy-aux-tab" type="button" role="tab" data-tab-id="browser-live-1" data-active="true" aria-selected="true">
                <span>Browser</span>
              </button>
            </div>
            <button id="btn-close-aux" class="native-hdr-btn is-icon" type="button" aria-label="Close side panel" title="Close">×</button>
          </div>
          <div id="browser-aux-body" class="aux-body" data-side-panel-body="true">
            <div class="browser-toolbar">
              <div class="browser-url">https://agy-harness-hook-tricks.pages.dev/</div>
            </div>
            <div class="browser-viewport">
              <div class="browser-card">
                <h3>内置浏览器侧边栏（右侧分栏已展开）</h3>
                <p>当前处于精简模式（displayMode = compact）且历史停靠偏好为 dockPosition = aux。右侧侧边栏展开使 auxEl 存在且 dockFallbackReason 为空，用于验证聊天顶栏绝不会误触 syncAuxContextBar() / syncAuxHeaderMerge(true)。</p>
              </div>
              <div class="browser-card">
                <h3>AGY Harness Hook Tricks</h3>
                <p>Post-Compact Rehydration & Anti-Silence Progress Nudge 合集站预览视图。</p>
              </div>
            </div>
          </div>
        </div>
      </aside>

      <aside id="overview-panel-mock" class="overview-drawer" data-testid="overview-panel" hidden>
        <div style="font-size:12px;font-weight:600;color:#d4d4d8;margin-bottom:8px;">Overview</div>
      </aside>
    </div>
  </div>

  <script>
    (function setupCompactAuxBrowserStub() {
      const auxEl = document.getElementById('browser-aux-sidebar');
      const ovEl = document.getElementById('overview-panel-mock');
      const ovBtn = document.getElementById('btn-native-overview');
      const closeAuxBtn = document.getElementById('btn-close-aux');
      ovBtn.addEventListener('click', () => {
        ovEl.hidden = !ovEl.hidden;
      });
      closeAuxBtn.addEventListener('click', () => {
        auxEl.setAttribute('data-side-panel-open', 'false');
      });
      window.__setBrowserAuxOpen = (open) => {
        auxEl.setAttribute('data-side-panel-open', open ? 'true' : 'false');
      };
      window.__persistedSettings = {
        panelLanguage: 'zh-CN',
        panelDockMode: 'aux',
        dockPosition: 'aux',
        auxCoexistMode: 'tab',
        displayMode: 'compact',
        dualModeShowcaseV1017Seen: true,
        compactModeToggleGuideSeen: true,
        uiPreferences: {
          displayMode: 'compact',
          dualModeShowcaseV1017Seen: true,
          compactModeToggleGuideSeen: true
        }
      };
      const nowMs = Date.now();
      window.__APP_CONFIG__ = { csrfToken: 'compact-aux-topbar-csrf' };
      window.contextMeterAPI = {
        getSettings: async () => JSON.parse(JSON.stringify(window.__persistedSettings)),
        saveSettings: async (patch) => {
          if (patch && typeof patch === 'object') {
            Object.assign(window.__persistedSettings, patch);
            if (patch.uiPreferences) Object.assign(window.__persistedSettings.uiPreferences, patch.uiPreferences);
          }
          return { ok: true, uiPreferences: window.__persistedSettings.uiPreferences };
        },
        scan: async () => ({
          ok: true,
          data: {
            found: true,
            cascadeId: '${cid}',
            title: '精简模式顶栏防叠行回归',
            model: 'gemini-4-neon-high',
            contextUsed: 186000,
            contextLimit: 512000,
            inputTokens: 186000,
            outputTokens: 5200,
            cacheReadTokens: 148000,
            turns: 5,
            steps: 12
          }
        }),
        getSessionTimeline: async () => ({
          ok: true,
          data: {
            cascadeId: '${cid}',
            revision: 2,
            turns: [{
              stepIndex: 1, turnIndex: 1, timestampMs: nowMs - 45000,
              model: 'gemini-4-neon-high', inputTokens: 186000, outputTokens: 5200,
              cacheReadTokens: 148000, contextLimit: 512000
            }],
            contextFromDb: { groups: [] }
          }
        }),
        getQuota: async () => ({
          ok: true,
          data: {
            accountEmail: 'elvis@example.com',
            windows: [
              { windowKey: '5h', label: '5h', remainingPct: 78, resetAtMs: nowMs + 3 * 3600 * 1000 },
              { windowKey: '7d', label: '7d', remainingPct: 86, resetAtMs: nowMs + 5 * 86400 * 1000 }
            ]
          }
        }),
        getUnlockStatus: async () => ({ ok: true, supported: false }),
        getPricingConfig: async () => ({ ok: true, pricing: {} }),
        getUsageAnalytics: async () => ({ ok: true, totals: {}, daily: [] }),
        onUpdate: () => () => {}
      };
    })();
  </script>
  <script src="/meter-core.js"></script>
  <script src="/meter-renderer.js"></script>
</body>
</html>`;
}

test('精简模式 + dockPosition=aux + 右侧内置浏览器侧边栏展开：#dock-aux-context-bar 彻底隐藏、零按钮泄漏且聊天顶栏严格单行对齐', async () => {
  const browserExe = findBrowserExecutable();
  assert.ok(browserExe, '缺少本机 Chrome/Edge，无法执行真实 Chromium 验证');

  const tmpRoot = getSafeTmpRoot();
  const runDir = path.join(tmpRoot, `run-compact-aux-topbar-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const userDataDir = path.join(runDir, 'chrome-profile-compact-topbar');
  const tmpRendererBundlePath = path.join(runDir, 'meter-renderer-compact-topbar.js');
  const screenshotOutPath = process.env.AG_COMPACT_TOPBAR_SCREENSHOT_PATH || '';

  fs.mkdirSync(userDataDir, { recursive: true });
  buildRenderer({ targetFile: tmpRendererBundlePath });
  const tempRendererCode = fs.readFileSync(tmpRendererBundlePath, 'utf8');

  const cid = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  let server = null;
  let browser = null;

  try {
    server = http.createServer((req, res) => {
      if (req.url === '/compact-aux-topbar' || req.url.startsWith('/c/')) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(buildCompactBrowserAuxTopbarHtml(cid));
      } else if (req.url === '/meter-core.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
        res.end(CORE_CODE);
      } else if (req.url === '/meter-renderer.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
        res.end(tempRendererCode);
      } else {
        res.writeHead(404);
        res.end('not found');
      }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    browser = await launchHeadlessChrome(`${baseUrl}/c/${cid}`, userDataDir, {
      width: 1360,
      height: 820,
      deviceScaleFactor: 2
    });
    const cdp = browser.cdp;

    const bootDeadline = Date.now() + 10000;
    let bootReady = false;
    while (Date.now() < bootDeadline) {
      bootReady = await cdp.evaluate(`Boolean(window.__AGContextMeter && document.getElementById('ag-context-meter')?.shadowRoot)`);
      if (bootReady) break;
      await new Promise(r => setTimeout(r, 120));
    }
    assert.equal(bootReady, true, '渲染器应在真实 Chromium 中成功启动');

    // 1. 复现现场：先在 full + aux 态让 .panel-header-actions 合入 #dock-aux-context-bar，再切入 compact 模式且右侧内置浏览器侧边栏持续展开
    // 并人为将 #ag-context-meter 停留在聊天顶栏动作区内 (data-dock="flow") 后反复触发 syncAuxContextBar / syncAuxHeaderMerge(true) / ensureHostDocked / DOM 巡检
    const compactState = await cdp.evaluate(`
      (async () => {
        const api = window.__AGContextMeter;
        const host = document.getElementById('ag-context-meter');
        const sr = host.shadowRoot;
        const actionsBar = document.getElementById('chat-titlebar-actions');

        // 先激活一次 full + aux 合并态，确保测到从完整模式切到精简模式的归位闭环
        window.__setBrowserAuxOpen(true);
        api.setDisplayMode('full', { persist: false });
        api.setDockPosition('aux', { persist: false });
        api.syncAuxContextBarForTest();
        await new Promise(r => setTimeout(r, 140));

        // 切入精简模式并保持右侧内置浏览器侧边栏展开
        api.setDisplayMode('compact', { persist: false });
        window.__setBrowserAuxOpen(true);

        // 模拟真实 Bug 现场：宿主 #ag-context-meter 留在聊天顶栏动作组内 (data-dock="flow")
        const shareBtn = document.getElementById('btn-native-share');
        if (host.parentElement !== actionsBar) {
          actionsBar.insertBefore(host, shareBtn);
        }
        host.setAttribute('data-dock', 'flow');

        // 反复触发所有可能把 aux bar 召回的同步入口
        api.syncAuxContextBarForTest();
        api.syncAuxHeaderMergeForTest(true);
        api.ensureHostDockedForTest();
        api.flushHostDomMutationCheckForTest();
        window.dispatchEvent(new Event('resize'));
        await new Promise(r => setTimeout(r, 220));

        const bar = sr.getElementById('dock-aux-context-bar');
        const panel = sr.getElementById('panel');
        const switchBtn = sr.getElementById('btn-panel-switch-compact');
        const ghBtn = sr.getElementById('btn-github-repo');
        const panelActions = sr.querySelector('.panel-header-actions');

        const hostCs = getComputedStyle(host);
        const barCs = bar ? getComputedStyle(bar) : null;
        const hostRect = host.getBoundingClientRect();
        const barRect = bar ? bar.getBoundingClientRect() : { width: 0, height: 0 };
        const switchRect = switchBtn ? switchBtn.getBoundingClientRect() : { width: 0, height: 0 };
        const ghRect = ghBtn ? ghBtn.getBoundingClientRect() : { width: 0, height: 0 };

        // 测量聊天顶栏右侧动作区所有可见子元素是否严格处于同一水平行（中心 Y 偏差 <= 1px）
        const visibleTopbarItems = Array.from(actionsBar.children)
          .filter((el) => {
            const cs = getComputedStyle(el);
            const r = el.getBoundingClientRect();
            return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0;
          })
          .map((el) => {
            const r = el.getBoundingClientRect();
            const cs = getComputedStyle(el);
            return {
              id: el.id || el.tagName.toLowerCase(),
              left: r.left,
              right: r.right,
              top: r.top,
              bottom: r.bottom,
              width: r.width,
              height: r.height,
              centerY: (r.top + r.bottom) / 2,
              flexShrink: cs.flexShrink,
              whiteSpace: cs.whiteSpace,
              alignSelf: cs.alignSelf
            };
          });

        const centersY = visibleTopbarItems.map(i => i.centerY);
        const maxCenterYDiff = centersY.length >= 2
          ? Math.max(...centersY) - Math.min(...centersY)
          : 0;

        // 检查相邻按钮零重叠、零换行
        let maxOverlapPx = 0;
        const sortedByLeft = [...visibleTopbarItems].sort((a, b) => a.left - b.left);
        for (let i = 1; i < sortedByLeft.length; i++) {
          const overlap = sortedByLeft[i - 1].right - sortedByLeft[i].left;
          if (overlap > maxOverlapPx) maxOverlapPx = overlap;
        }

        const titlebarRect = document.getElementById('chat-titlebar').getBoundingClientRect();
        const actionsRect = actionsBar.getBoundingClientRect();
        const modeToggle = document.getElementById('ag-overview-mode-toggle-btn');

        return {
          displayModeAttr: host.getAttribute('data-display-mode'),
          hostHidden: Boolean(host.hidden),
          hostParentIsBody: host.parentElement === document.body,
          hostDisplay: hostCs.display,
          hostRect: { w: hostRect.width, h: hostRect.height },
          barHidden: Boolean(bar && bar.hidden),
          barDisplay: barCs ? barCs.display : null,
          barRect: { w: barRect.width, h: barRect.height },
          actionsInPanelHeader: Boolean(panelActions && panel && panel.contains(panelActions)),
          actionsHasMergedClass: Boolean(panelActions && panelActions.classList.contains('is-merged-into-aux-bar')),
          switchBtnVisible: switchRect.width > 0 && switchRect.height > 0,
          ghBtnVisible: ghRect.width > 0 && ghRect.height > 0,
          modeToggleMounted: Boolean(modeToggle && actionsBar.contains(modeToggle)),
          visibleTopbarItems,
          maxCenterYDiff,
          maxOverlapPx,
          actionsHeight: actionsRect.height,
          titlebarHeight: titlebarRect.height
        };
      })();
    `);

    assert.equal(compactState.displayModeAttr, 'compact', '纯精简模式下 :host 必须保持 data-display-mode="compact"');
    assert.equal(compactState.hostHidden, false, '纯精简模式下 host 应保持挂载为透明零占地承载体以放行底栏悬浮卡');
    assert.equal(compactState.hostParentIsBody, true, '纯精简模式下 #ag-context-meter 必须挂载在 document.body 不得留在顶栏或右侧辅助栏内');
    assert.equal(compactState.hostRect.w, 0, '纯精简模式下 #ag-context-meter 外壳宽度必须为 0');
    assert.equal(compactState.hostRect.h, 0, '纯精简模式下 #ag-context-meter 外壳高度必须为 0');
    assert.equal(compactState.barHidden, true, '纯精简模式 + 右侧内置浏览器侧边栏展开时 #dock-aux-context-bar 必须严格 hidden=true');
    assert.equal(compactState.barDisplay, 'none', '#dock-aux-context-bar 的 computed display 必须严格为 none');
    assert.equal(compactState.barRect.w, 0, '#dock-aux-context-bar 宽度必须为 0');
    assert.equal(compactState.barRect.h, 0, '#dock-aux-context-bar 高度必须为 0');
    assert.equal(compactState.actionsInPanelHeader, true, '.panel-header-actions 必须归位回 #panel 内');
    assert.equal(compactState.actionsHasMergedClass, false, '.panel-header-actions 必须移除 is-merged-into-aux-bar 类');
    assert.equal(compactState.switchBtnVisible, false, '聊天顶栏严禁泄漏可见的 #btn-panel-switch-compact（⇄ 精简模式）');
    assert.equal(compactState.ghBtnVisible, false, '聊天顶栏严禁泄漏可见的 #btn-github-repo（GitHub 图标）');
    assert.equal(compactState.modeToggleMounted, true, '聊天顶栏右侧动作区应正常挂载 #ag-overview-mode-toggle-btn');
    assert.ok(compactState.visibleTopbarItems.length >= 4, `聊天顶栏右侧应存在完整单行按钮组，实测 ${compactState.visibleTopbarItems.length} 个`);
    assert.ok(compactState.maxCenterYDiff <= 1.0, `聊天顶栏右侧动作按钮必须严格处于同一水平行（中心 Y 偏差 <= 1px），实测 ${compactState.maxCenterYDiff.toFixed(2)}px: ${JSON.stringify(compactState.visibleTopbarItems)}`);
    assert.ok(compactState.maxOverlapPx <= 0.5, `聊天顶栏按钮间不得相互重叠，实测重叠 ${compactState.maxOverlapPx.toFixed(2)}px`);
    assert.ok(compactState.actionsHeight <= compactState.titlebarHeight + 0.5, `聊天顶栏动作区不得折成两行撑高顶栏: actions=${compactState.actionsHeight}px, titlebar=${compactState.titlebarHeight}px`);

    // 如指定截图导出路径，在此真实修复后状态下导出 2x 高清实机验证图
    if (screenshotOutPath) {
      await new Promise(r => setTimeout(r, 150));
      await cdp.screenshotClip(null, screenshotOutPath);
    }

    // 2. 生命周期验证：精简模式下打开临时完整面板浮层 -> 正常可用 -> 关闭后立刻恢复零泄漏
    const overlayCycle = await cdp.evaluate(`
      (async () => {
        const api = window.__AGContextMeter;
        const host = document.getElementById('ag-context-meter');
        const sr = host.shadowRoot;
        const bar = sr.getElementById('dock-aux-context-bar');

        api.toggleCompactFullPanelOverlayForTest(true);
        await new Promise(r => setTimeout(r, 140));
        const openSnap = {
          overlayAttr: host.getAttribute('data-compact-full-overlay'),
          displayModeAttr: host.getAttribute('data-display-mode'),
          hostHidden: Boolean(host.hidden),
          hostDisplay: getComputedStyle(host).display,
          panelVisible: !sr.getElementById('panel').hidden
        };

        api.toggleCompactFullPanelOverlayForTest(false);
        await new Promise(r => setTimeout(r, 140));
        const closeSnap = {
          overlayAttr: host.getAttribute('data-compact-full-overlay'),
          displayModeAttr: host.getAttribute('data-display-mode'),
          hostHidden: Boolean(host.hidden),
          hostParentIsBody: host.parentElement === document.body,
          hostRect: (() => { const r = host.getBoundingClientRect(); return { w: r.width, h: r.height }; })(),
          hostDisplay: getComputedStyle(host).display,
          barHidden: Boolean(bar && bar.hidden),
          barDisplay: bar ? getComputedStyle(bar).display : null
        };
        return { openSnap, closeSnap };
      })();
    `);

    assert.equal(overlayCycle.openSnap.overlayAttr, 'true', '开启临时完整面板覆盖层应设置 data-compact-full-overlay="true"');
    assert.equal(overlayCycle.openSnap.displayModeAttr, 'full', '开启临时完整面板覆盖层应切换 data-display-mode="full"');
    assert.equal(overlayCycle.openSnap.hostHidden, false, '开启临时完整面板覆盖层时 host 应可见');
    assert.notEqual(overlayCycle.openSnap.hostDisplay, 'none', '开启临时完整面板覆盖层时 CSS 不得误杀宿主显示');
    assert.equal(overlayCycle.openSnap.panelVisible, true, '开启临时完整面板覆盖层时完整面板应可见');
    assert.equal(overlayCycle.closeSnap.overlayAttr, null, '关闭覆盖层后应移除 data-compact-full-overlay');
    assert.equal(overlayCycle.closeSnap.displayModeAttr, 'compact', '关闭覆盖层后应还原 data-display-mode="compact"');
    assert.equal(overlayCycle.closeSnap.hostHidden, false, '关闭覆盖层后 host 应恢复为零占地透明承载体以放行底栏悬浮卡');
    assert.equal(overlayCycle.closeSnap.hostParentIsBody, true, '关闭覆盖层后 host 必须留在 document.body');
    assert.equal(overlayCycle.closeSnap.hostRect.w, 0, '关闭覆盖层后 host 外壳宽度必须为 0');
    assert.equal(overlayCycle.closeSnap.hostRect.h, 0, '关闭覆盖层后 host 外壳高度必须为 0');
    assert.equal(overlayCycle.closeSnap.barHidden, true, '关闭覆盖层后 #dock-aux-context-bar 必须恢复隐藏');
    assert.equal(overlayCycle.closeSnap.barDisplay, 'none', '关闭覆盖层后 #dock-aux-context-bar 必须严格 display:none');

    // 3. 生命周期验证：从精简模式切回完整模式 -> #dock-aux-context-bar 与 .panel-header-actions 100% 恢复正常工作
    const backToFull = await cdp.evaluate(`
      (async () => {
        const api = window.__AGContextMeter;
        const host = document.getElementById('ag-context-meter');
        const sr = host.shadowRoot;
        window.__setBrowserAuxOpen(true);
        api.setDisplayMode('full', { persist: false });
        api.setDockPosition('aux', { persist: false });
        api.syncAuxContextBarForTest();
        await new Promise(r => setTimeout(r, 180));
        const bar = sr.getElementById('dock-aux-context-bar');
        const actions = bar ? bar.querySelector('.panel-header-actions') : null;
        return {
          displayModeAttr: host.getAttribute('data-display-mode'),
          barHidden: Boolean(bar && bar.hidden),
          actionsMergedInBar: Boolean(actions && actions.classList.contains('is-merged-into-aux-bar')),
          hasSwitchCompactBtn: Boolean(actions && actions.querySelector('#btn-panel-switch-compact')),
          hasGithubBtn: Boolean(actions && actions.querySelector('#btn-github-repo'))
        };
      })();
    `);

    assert.equal(backToFull.displayModeAttr, 'full', '切回完整模式后 data-display-mode 必须为 full');
    assert.equal(backToFull.barHidden, false, '切回完整模式且 aux 侧栏展开时 #dock-aux-context-bar 应正常显示');
    assert.equal(backToFull.actionsMergedInBar, true, '切回完整模式后 .panel-header-actions 应正常合入 #dock-aux-context-bar');
    assert.equal(backToFull.hasSwitchCompactBtn, true, '切回完整模式后 #btn-panel-switch-compact 应正常工作');
    assert.equal(backToFull.hasGithubBtn, true, '切回完整模式后 #btn-github-repo 应正常工作');

    assert.equal(cdp.exceptions.length, 0, `Compact aux topbar regression 页存在未捕获异常: ${cdp.exceptions.join('; ')}`);
  } finally {
    if (browser) await browser.close();
    if (server) {
      await new Promise(resolve => server.close(() => resolve()));
    }
    try { fs.rmSync(runDir, { recursive: true, force: true }); } catch { }
  }
});
