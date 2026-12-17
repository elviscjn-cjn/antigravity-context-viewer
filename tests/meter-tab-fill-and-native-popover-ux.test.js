'use strict';
/**
 * 端到端真实无头 Chromium 回归验收测试：
 * - Bug A：Tab 预测输入胶囊徽章样式（.ag-np-tab-hint）、未聚焦/工具栏按钮/外部选区全局安全 Tab 采纳（覆盖 next-prompt 与 typing-predictor 双引擎）、
 *   Lexical 原子填入后末尾折叠光标态，以及弹窗/其他输入框不误拦截。
 * - Bug B：官方原生「上下文使用统计」双圆环浮窗（顶栏右上角 + 输入框右下角）单一真源展开/折叠（3 轮无死锁）、
 *   新开实例干净全折叠、17 项子列表 +9 展开全部/收起、140 字超长子行横向省略零溢出、以及双圆环视口高度/定位安全钳制防切头不乱飞。
 *
 * 环境变量：
 * - AG_EXPORT_SCREENSHOTS_DIR：指定目录时导出 6 张 2x 验证截图。
 * - AG_WRITE_METRICS_JSON：指定路径时写出真实浏览器几何与交互实测指标 JSON。
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const NP_ALIGN_SRC = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'next-prompt-alignment.js'), 'utf8');
const NP_SRC = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'next-prompt.js'), 'utf8');
const TFX_SRC = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'typing-prediction-fx.js'), 'utf8');
const TP_SRC = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'typing-predictor.js'), 'utf8');
const COMPACT_SRC = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'compact-right-pane.js'), 'utf8');
const RP_SESSION_SRC = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'right-pane-session.js'), 'utf8');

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

function createIsolatedTmpDir(prefix) {
  const base = path.resolve(ROOT_DIR, '..', '.tmp-test');
  fs.mkdirSync(base, { recursive: true });
  const dir = path.join(base, `${prefix}-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

async function removeDirWithRetry(dirPath, maxAttempts = 12) {
  if (!dirPath) return;
  for (let i = 0; i < maxAttempts; i++) {
    try {
      if (!fs.existsSync(dirPath)) return;
      fs.rmSync(dirPath, { recursive: true, force: true });
      if (!fs.existsSync(dirPath)) return;
    } catch { }
    await new Promise(r => setTimeout(r, 180));
  }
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
  async pressTabRealKey() {
    await this.send('Input.dispatchKeyEvent', {
      type: 'rawKeyDown',
      key: 'Tab',
      code: 'Tab',
      windowsVirtualKeyCode: 9,
      nativeVirtualKeyCode: 9
    });
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'Tab',
      code: 'Tab',
      windowsVirtualKeyCode: 9,
      nativeVirtualKeyCode: 9
    });
  }
  async screenshotViewport(outPath, clip = null) {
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

async function launchHeadlessBrowser(url, userDataDir, viewport = { width: 1440, height: 900, deviceScaleFactor: 2 }) {
  const exe = findBrowserExecutable();
  assert.ok(exe, '需要本机 Chrome 或 Edge 执行真实无头浏览器验证');
  const port = 20222 + Math.floor(Math.random() * 7000);
  const env = { ...process.env };
  delete env.HTTP_PROXY;
  delete env.HTTPS_PROXY;
  delete env.ALL_PROXY;
  delete env.http_proxy;
  delete env.https_proxy;
  delete env.all_proxy;
  env.TEMP = userDataDir;
  env.TMP = userDataDir;
  env.TMPDIR = userDataDir;

  const proc = spawn(exe, [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    '--headless=new',
    '--no-proxy-server',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-extensions',
    `--window-size=${viewport.width},${viewport.height}`,
    url
  ], { stdio: 'ignore', env, windowsHide: true });

  const exitedPromise = new Promise((resolve) => {
    proc.once('exit', () => resolve());
    proc.once('close', () => resolve());
  });

  const deadline = Date.now() + 18000;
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
  assert.ok(wsUrl, '无法连接无头浏览器 CDP 调试端口');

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
  await new Promise(r => setTimeout(r, 220));

  return {
    cdp,
    async close() {
      try { await cdp.send('Browser.close'); } catch { }
      cdp.close();
      try { proc.kill('SIGKILL'); } catch { }
      await Promise.race([exitedPromise, new Promise(r => setTimeout(r, 2500))]);
      await new Promise(r => setTimeout(r, 180));
    }
  };
}

function buildRichContextModel() {
  const longConvLabel = '我重启完PixPin了，帮我确认一下快捷保存路径没被覆盖，同时把所有超长对话记录摘要与文件路径完整保留在截断边界内部不溢出右侧背景边界测试文本ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const longFileLabel = 'D:/AntigravityContextViewer/wt-v1.0.20/src/renderer/very-long-nested-subdirectory-for-overflow-clip-regression-check/compact-right-pane-details-inspector-module.js';

  const builtinToolsChildren = Array.from({ length: 17 }, (_, idx) => ({
    label: idx === 0
      ? `run_command · ${longFileLabel}`
      : `builtin_tool_${String(idx + 1).padStart(2, '0')}_${idx % 2 === 0 ? 'workspace_inspector_handler' : 'context_analyzer'}`,
    tokens: 3400 - idx * 120,
    displayTokens: 3400 - idx * 120,
    pctOfDenom: Number(((3400 - idx * 120) / 512000 * 100).toFixed(2)),
    color: '#34c38f',
    meta: idx % 3 === 0 ? 'tool' : 'schema'
  }));

  return {
    lang: 'zh-CN',
    theme: 'dark',
    sessionId: 'sess-e2e-tab-popover',
    usedTokens: 218400,
    limitTokens: 512000,
    denomTokens: 512000,
    denomKind: 'window',
    usedPct: 42.66,
    usedSource: 'reported',
    rows: [
      {
        key: 'conversation',
        label: '对话',
        tokens: 68200,
        pctOfDenom: 13.32,
        barWidthPct: 24.5,
        color: '#38bdf8',
        count: 4,
        source: 'reported',
        children: [
          { label: longConvLabel, tokens: 24800, displayTokens: 24800, pctOfDenom: 4.84, color: '#38bdf8', meta: '用户' },
          { label: `助手回复 · ${longFileLabel}`, tokens: 21400, displayTokens: 21400, pctOfDenom: 4.18, color: '#60a5fa', meta: '助手' },
          { label: '第 2 轮 · 检查快捷保存路径配置与截图目录映射', tokens: 12600, displayTokens: 12600, pctOfDenom: 2.46, color: '#38bdf8', meta: '用户' },
          { label: '第 1 轮 · 核对 Windows 注册表与本地配置文件哈希', tokens: 9400, displayTokens: 9400, pctOfDenom: 1.84, color: '#60a5fa', meta: '助手' }
        ]
      },
      {
        key: 'systemPrompt',
        label: '系统提示词',
        tokens: 18400,
        pctOfDenom: 3.59,
        barWidthPct: 6.8,
        color: '#5b8def',
        count: 3,
        source: 'host_db',
        children: [
          { label: `system-core-prompt · ${longFileLabel}`, tokens: 9200, displayTokens: 9200, pctOfDenom: 1.80, color: '#5b8def', meta: 'core' },
          { label: 'AGENTS.md · 工程与交互规范约束指令集', tokens: 5600, displayTokens: 5600, pctOfDenom: 1.09, color: '#5b8def', meta: 'rules' },
          { label: 'chinese-interaction-rules.md', tokens: 3600, displayTokens: 3600, pctOfDenom: 0.70, color: '#5b8def', meta: 'rules' }
        ]
      },
      {
        key: 'systemTools',
        label: '内置工具',
        tokens: 58600,
        pctOfDenom: 11.45,
        barWidthPct: 21.2,
        color: '#34c38f',
        count: 17,
        source: 'host_db',
        children: builtinToolsChildren
      },
      {
        key: 'mcpTools',
        label: 'MCP 工具',
        tokens: 34200,
        pctOfDenom: 6.68,
        barWidthPct: 12.4,
        color: '#a78bfa',
        count: 4,
        source: 'host_db',
        children: [
          { label: 'agy-fast_fast::batch_search', tokens: 11200, displayTokens: 11200, pctOfDenom: 2.19, color: '#a78bfa', meta: 'mcp' },
          { label: 'agy-fast_fast::apply_edits', tokens: 9800, displayTokens: 9800, pctOfDenom: 1.91, color: '#a78bfa', meta: 'mcp' },
          { label: 'figma::get_design_context', tokens: 7400, displayTokens: 7400, pctOfDenom: 1.45, color: '#a78bfa', meta: 'mcp' },
          { label: 'canva::export_design', tokens: 5800, displayTokens: 5800, pctOfDenom: 1.13, color: '#a78bfa', meta: 'mcp' }
        ]
      },
      {
        key: 'skills',
        label: '技能',
        tokens: 18600,
        pctOfDenom: 3.63,
        barWidthPct: 6.7,
        color: '#f59e0b',
        count: 2,
        source: 'host_db',
        children: [
          { label: 'emil-design-eng', tokens: 10200, displayTokens: 10200, pctOfDenom: 1.99, color: '#f59e0b' },
          { label: 'fixing-accessibility', tokens: 8400, displayTokens: 8400, pctOfDenom: 1.64, color: '#f59e0b' }
        ]
      },
      {
        key: 'attachments',
        label: '附件与图片',
        tokens: 12400,
        pctOfDenom: 2.42,
        barWidthPct: 4.5,
        color: '#14b8a6',
        count: 0,
        source: 'estimated',
        children: []
      },
      {
        key: 'unaccounted',
        label: '其他未归因',
        tokens: 8000,
        pctOfDenom: 1.56,
        barWidthPct: 2.9,
        color: '#71717a',
        count: 0,
        source: 'unaccounted',
        children: []
      }
    ],
    deferredItems: [
      { key: 'mcpDeferred', label: '延迟加载 MCP 工具', tokens: 14200 }
    ],
    inventoryLists: [],
    forecast: {
      hasCompactionLine: true,
      compactionLineTokens: 435200,
      compactionLinePctOfWindow: 85,
      compactionLineSource: 'host',
      distanceToCompactionTokens: 216800,
      distanceToCompactionPctOfWindow: 42.34,
      windowRemainingTokens: 293600,
      windowRemainingPct: 57.34,
      estimatedTurnsLeft: 12,
      isNearCompaction: false,
      isNearWindowHardCap: false
    }
  };
}

function buildHarnessHtml() {
  return `<!doctype html>
<html lang="zh-CN" data-theme="dark" class="dark">
<head>
<meta charset="utf-8" />
<title>Antigravity 2.41.1 Tab Fill & Dual Context Popover E2E</title>
<style>
  :root {
    --background: #131316;
    --surface: #1b1b20;
    --popover: #1c1c21;
    --foreground: #f4f4f5;
    --muted-foreground: #a1a1aa;
    --border: rgba(255, 255, 255, 0.10);
    --accent: #3b82f6;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 1440px;
    height: 900px;
    overflow: hidden;
    background: var(--background);
    color: var(--foreground);
    font-family: "Segoe UI", "Microsoft YaHei UI", system-ui, -apple-system, sans-serif;
    font-size: 14px;
    -webkit-font-smoothing: antialiased;
  }
  .topbar {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    height: 48px;
    background: #17171b;
    border-bottom: 1px solid var(--border);
    display: flex;
    align-items: center;
    padding: 0 20px;
    z-index: 10;
  }
  .topbar-title {
    font-size: 13px;
    font-weight: 600;
    color: #e4e4e7;
    letter-spacing: 0.01em;
  }
  .topbar-ring-btn {
    position: fixed;
    top: 14px;
    left: 1280px;
    height: 28px;
    padding: 0 10px;
    border-radius: 999px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    background: #232329;
    color: #e4e4e7;
    font-size: 12px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
    z-index: 20;
  }
  .topbar-ring-btn:focus-visible,
  .composer-ring-btn:focus-visible,
  .toolbar-btn:focus-visible {
    outline: 2px solid #60a5fa;
    outline-offset: 2px;
  }
  .ring-dot {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    border: 2px solid #38bdf8;
    border-top-color: rgba(255, 255, 255, 0.22);
    display: inline-block;
  }
  .chat-stage {
    position: fixed;
    top: 48px;
    left: 0;
    right: 0;
    bottom: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 28px 32px 24px;
  }
  .chat-thread {
    width: 820px;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 16px;
    overflow: hidden;
  }
  .msg-bubble {
    border-radius: 12px;
    padding: 14px 18px;
    line-height: 1.6;
    font-size: 14px;
    max-width: 760px;
  }
  .msg-user {
    align-self: flex-end;
    background: #252732;
    border: 1px solid rgba(255, 255, 255, 0.08);
    color: #f4f4f5;
  }
  .msg-assistant {
    align-self: flex-start;
    background: #1a1a20;
    border: 1px solid rgba(255, 255, 255, 0.07);
    color: #e4e4e7;
  }
  .msg-code-actions {
    margin-top: 8px;
    display: flex;
    gap: 8px;
  }
  .msg-action-btn {
    padding: 3px 10px;
    border-radius: 6px;
    border: 1px solid rgba(255, 255, 255, 0.12);
    background: #222229;
    color: #a1a1aa;
    font-size: 12px;
    cursor: pointer;
  }
  .surface-composer {
    position: fixed;
    left: 310px;
    top: 718px;
    width: 820px;
    background: #1d1d22;
    border: 1px solid rgba(255, 255, 255, 0.13);
    border-radius: 16px;
    padding: 14px 16px 12px;
    box-shadow: 0 12px 36px rgba(0, 0, 0, 0.42);
  }
  .editor-shell {
    position: relative;
    min-height: 44px;
    width: 100%;
  }
  .native-placeholder {
    position: absolute;
    top: 6px;
    left: 6px;
    color: rgba(161, 161, 170, 0.55);
    pointer-events: none;
    font-size: 14px;
    line-height: 22px;
  }
  [data-lexical-editor="true"] {
    min-height: 40px;
    padding: 6px;
    outline: none;
    color: #f4f4f5;
    font-size: 14px;
    line-height: 22px;
    white-space: pre-wrap;
    word-break: break-word;
  }
  [data-lexical-editor="true"] p {
    margin: 0;
  }
  .composer-toolbar {
    margin-top: 10px;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .composer-toolbar-left, .composer-toolbar-right {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .toolbar-btn {
    height: 28px;
    padding: 0 10px;
    border-radius: 8px;
    border: 1px solid rgba(255, 255, 255, 0.11);
    background: #25252c;
    color: #d4d4d8;
    font-size: 12px;
    cursor: pointer;
  }
  .composer-ring-btn {
    position: fixed;
    top: 816px;
    left: 980px;
    height: 26px;
    padding: 0 9px;
    border-radius: 999px;
    border: 1px solid rgba(255, 255, 255, 0.15);
    background: #26262d;
    color: #e4e4e7;
    font-size: 11.5px;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    cursor: pointer;
    z-index: 20;
  }
  .other-input-box {
    position: fixed;
    top: 10px;
    left: 260px;
    width: 240px;
    height: 28px;
    padding: 0 10px;
    border-radius: 7px;
    border: 1px solid rgba(255, 255, 255, 0.12);
    background: #222228;
    color: #e4e4e7;
    font-size: 12px;
    z-index: 15;
  }
  .mock-dialog {
    position: fixed;
    top: 90px;
    left: 560px;
    width: 320px;
    padding: 16px;
    border-radius: 12px;
    background: #222229;
    border: 1px solid rgba(255, 255, 255, 0.15);
    z-index: 60;
  }
  .mock-dialog[hidden] { display: none; }

  /* Radix Popper 宿主原生浮窗仿真 */
  [data-radix-popper-content-wrapper] {
    position: fixed;
    top: 0;
    left: 0;
    z-index: 80;
    width: 332px;
  }
  .native-popover-card {
    width: 332px;
    background: var(--popover);
    border: 1px solid rgba(255, 255, 255, 0.13);
    border-radius: 12px;
    padding: 12px 14px;
    box-shadow: 0 18px 48px rgba(0, 0, 0, 0.58);
    color: var(--foreground);
  }
  .native-panel-header {
    font-size: 13px;
    font-weight: 600;
    color: #f4f4f5;
    margin-bottom: 2px;
  }
  .native-quota-section {
    margin-top: 8px;
    padding-top: 8px;
    border-top: 1px solid rgba(255, 255, 255, 0.09);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .native-quota-block {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .native-quota-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 12px;
  }
  .native-quota-title {
    font-weight: 600;
    color: #e4e4e7;
  }
  .native-quota-val {
    color: #a1a1aa;
    font-variant-numeric: tabular-nums;
  }
  .native-quota-track {
    width: 100%;
    height: 5px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.09);
    overflow: hidden;
  }
  .native-quota-fill {
    height: 100%;
    border-radius: 999px;
  }
</style>
</head>
<body>
  <header class="topbar">
    <span class="topbar-title">Antigravity · 会话上下文与输入预测验证工作台</span>
    <input id="search-other-input" class="other-input-box" type="text" placeholder="全局搜索会话..." />
  </header>

  <!-- 顶栏右上角圆环 (top=14, left=1280) -->
  <button
    id="topbar-indicator"
    type="button"
    class="topbar-ring-btn"
    data-testid="context-usage-indicator"
    aria-expanded="false"
    aria-controls="topbar-popper-content"
  ><span class="ring-dot"></span><span>42.7%</span></button>

  <main class="chat-stage">
    <section class="chat-thread" id="chat-thread">
      <div class="msg-bubble msg-user" id="msg-user-1" tabindex="0">
        帮我把 PixPin 的快捷保存路径改到 D:\\Downloads\\PixPin，重启后确认配置没被覆盖。
      </div>
      <div class="msg-bubble msg-assistant" id="msg-assistant-1" tabindex="0">
        <div id="msg-assistant-text">已写入 PixPin 配置并确认快捷保存路径指向 D:\\Downloads\\PixPin。重启 PixPin 后可再次检查配置文件的校验值与最近修改时间。</div>
        <div class="msg-code-actions">
          <button id="chat-copy-btn" type="button" class="msg-action-btn">复制代码</button>
          <button id="chat-retry-btn" type="button" class="msg-action-btn">重新生成</button>
        </div>
      </div>
    </section>

    <section class="surface-composer" id="main-composer" data-cascade-id="conv-e2e-tab-001">
      <div class="editor-shell" id="editor-shell">
        <div class="native-placeholder">询问任何问题，按 @ 提及文件...</div>
        <div
          id="lexical-editor"
          data-lexical-editor="true"
          contenteditable="true"
          role="textbox"
          aria-multiline="true"
        ><p><br></p></div>
      </div>
      <div class="composer-toolbar">
        <div class="composer-toolbar-left">
          <button id="composer-attach-btn" type="button" class="toolbar-btn">+ 附件</button>
          <button id="composer-model-btn" type="button" class="toolbar-btn">Gemini 4 Neon</button>
          <button id="composer-mode-btn" type="button" class="toolbar-btn">极速模式</button>
        </div>
        <div class="composer-toolbar-right">
          <button id="composer-send-btn" type="button" class="toolbar-btn" data-testid="send-button">发送</button>
        </div>
      </div>
    </section>
  </main>

  <!-- 输入框右下角小圆环 (top=816, left=980) -->
  <button
    id="bottom-indicator"
    type="button"
    class="composer-ring-btn"
    data-testid="context-usage-indicator"
    aria-expanded="false"
    aria-controls="bottom-popper-content"
  ><span class="ring-dot"></span><span>42.7%</span></button>

  <!-- 模态弹窗（测试不误拦截 Tab） -->
  <div id="test-dialog" class="mock-dialog" role="dialog" aria-modal="true" hidden>
    <div style="margin-bottom:10px;font-weight:600;">确认弹窗</div>
    <button id="dialog-btn-1" type="button" class="toolbar-btn">取消</button>
    <button id="dialog-btn-2" type="button" class="toolbar-btn">确定</button>
  </div>

  <!-- 原生上下文浮窗挂载宿主 -->
  <div id="popover-portal"></div>
</body>
</html>`;
}

function buildNextPromptBootstrapScript() {
  return `
(() => {
  const activeDisposers = new Set();
  const state = {
    disposed: false,
    route: 'conv-e2e-tab-001',
    count: 1,
    latest: {
      promptText: '帮我把 PixPin 的快捷保存路径改到 D:\\\\Downloads\\\\PixPin',
      responseText: '已写入 PixPin 配置，重启后可确认快捷保存路径是否生效。',
      isStreaming: false,
      error: null
    },
    sessionCalls: [{ status: 'final', requestedModel: 'MODEL_GEMINI_FLASH' }],
    livePendingRequest: false,
    compacting: false,
    lastDomCompactingActive: false,
    awaitingAutoRecovery: false,
    modelCatalog: []
  };
  const t = (key) => {
    if (key === 'nextPrompt.tabToFill') return '填入';
    return key;
  };
  const sameRouteId = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  const resolveSessionScope = () => ({ routeId: 'conv-e2e-tab-001', projectKey: 'proj-e2e', scopeKey: 'proj-e2e::conv-e2e-tab-001' });
  const getCurrentConversationRoute = () => 'conv-e2e-tab-001';
  const typingPredictorCtrl = null;
  ${NP_SRC}
  bindNextPromptComposerListeners();
  window.__agNextPromptTestApi = {
    state: nextPromptState,
    showSuggestion(composer, text) {
      nextPromptState.suggestion = text;
      nextPromptState.composerEl = composer;
      nextPromptState.editorEl = resolveComposerEditorEl(composer);
      renderNextPromptGhost(composer, text);
    },
    dismiss() {
      dismissNextPromptSuggestion(true);
    },
    dispose() {
      for (const fn of activeDisposers) {
        try { fn(); } catch { }
      }
      activeDisposers.clear();
    }
  };
})();
`;
}

test('真浏览器 E2E：Bug A（Tab 胶囊样式 + 4 场景全局安全 Tab 采纳双引擎）+ Bug B（双圆环浮窗单源折叠 + 横向防溢出 + 视口防切头定位）', async () => {
  const browserExe = findBrowserExecutable();
  assert.ok(browserExe, '本机缺少 Chrome/Edge，无法运行真实浏览器 E2E');

  const tmpDir = createIsolatedTmpDir('tab-popover-e2e');
  const exportDir = process.env.AG_EXPORT_SCREENSHOTS_DIR || '';
  const metricsOutPath = process.env.AG_WRITE_METRICS_JSON || '';

  const html = buildHarnessHtml();
  const nextPromptScript = buildNextPromptBootstrapScript();
  const server = http.createServer((req, res) => {
    if (req.url === '/next-prompt-alignment.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(NP_ALIGN_SRC);
      return;
    }
    if (req.url === '/next-prompt-runtime.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(nextPromptScript);
      return;
    }
    if (req.url === '/typing-prediction-fx.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(TFX_SRC);
      return;
    }
    if (req.url === '/typing-predictor.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(TP_SRC);
      return;
    }
    if (req.url === '/compact-right-pane.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(COMPACT_SRC);
      return;
    }
    if (req.url === '/right-pane-session.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(RP_SESSION_SRC);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/`;

  let browser = null;
  try {
    browser = await launchHeadlessBrowser(baseUrl, tmpDir, { width: 1440, height: 900, deviceScaleFactor: 2 });
    const { cdp } = browser;

    // 按真实加载顺序注入全部前端模块
    await cdp.evaluate(`
      (async () => {
        const load = (src) => new Promise((resolve, reject) => {
          const s = document.createElement('script');
          s.src = src;
          s.onload = () => resolve();
          s.onerror = (e) => reject(new Error('Failed to load ' + src));
          document.head.appendChild(s);
        });
        await load('/next-prompt-alignment.js');
        await load('/next-prompt-runtime.js');
        await load('/typing-prediction-fx.js');
        await load('/typing-predictor.js');
        await load('/compact-right-pane.js');
        await load('/right-pane-session.js');

        // 禁用粒子动画延迟，确保按 Tab 同步落草稿便于精确断言，同时保留真实 Lexical DOM 写入路径
        window.AGNextPromptParticles = null;

        // 在 window 捕获阶段保存最近一次 Tab 事件对象引用（即使 document 捕获阶段 stopPropagation 仍可读到真实 defaultPrevented）
        window.__lastTabEvent = null;
        window.addEventListener('keydown', (ev) => {
          if (ev.key === 'Tab') {
            window.__lastTabEvent = ev;
          }
        }, true);
        return true;
      })();
    `);

    const suggestionText = '我重启完PixPin了，帮我确认一下快捷保存路径没被覆盖';

    // =========================================================================
    // Part 1: Bug A — next-prompt 路径（胶囊样式 + 4 种焦点/选区场景 + 不误拦截）
    // =========================================================================
    const capsuleMetrics = await cdp.evaluate(`
      (() => {
        const comp = document.getElementById('main-composer');
        const ed = document.getElementById('lexical-editor');
        ed.innerHTML = '<p><br></p>';
        document.body.focus();
        window.__agNextPromptTestApi.showSuggestion(comp, ${JSON.stringify(suggestionText)});
        const ghost = comp.querySelector('[data-ag-next-prompt-ghost="true"]');
        const hint = ghost.querySelector('.ag-np-tab-hint');
        const textSpan = ghost.querySelector('.ag-np-ghost-text');
        const cs = getComputedStyle(hint);
        const hintRect = hint.getBoundingClientRect();
        const textRect = textSpan.getBoundingClientRect();
        return {
          ghostHidden: ghost.hidden,
          hintDisplay: cs.display,
          marginRightPx: parseFloat(cs.marginRight) || 0,
          borderTopWidthPx: parseFloat(cs.borderTopWidth) || 0,
          borderRadiusPx: parseFloat(cs.borderTopLeftRadius) || 0,
          gapToTextPx: textRect.left - hintRect.right,
          hintText: hint.textContent.trim(),
          ghostText: textSpan.textContent
        };
      })();
    `);

    assert.equal(capsuleMetrics.ghostHidden, false, '空框预测幽灵字应可见');
    assert.equal(capsuleMetrics.hintDisplay, 'inline-flex', '.ag-np-tab-hint 应为 inline-flex 胶囊');
    assert.ok(capsuleMetrics.marginRightPx >= 6, `.ag-np-tab-hint 右侧间距应 >= 6px，实测 ${capsuleMetrics.marginRightPx}`);
    assert.ok(capsuleMetrics.borderTopWidthPx >= 0.8, `.ag-np-tab-hint 应带独立边框，实测 ${capsuleMetrics.borderTopWidthPx}`);
    assert.ok(capsuleMetrics.gapToTextPx >= 5, `Tab 胶囊与预测文字间不得粘连，实测 gap=${capsuleMetrics.gapToTextPx}px`);

    if (exportDir) {
      await cdp.screenshotViewport(path.join(exportDir, '01-tab-hint-capsule-before-accept.png'));
    }

    // 场景 A-1：document.activeElement === document.body 时按真实 Tab 键
    await cdp.evaluate(`
      (() => {
        if (document.activeElement && document.activeElement !== document.body) {
          document.activeElement.blur();
        }
        window.__lastTabEvent = null;
        return document.activeElement === document.body;
      })();
    `);
    await cdp.pressTabRealKey();
    await new Promise(r => setTimeout(r, 80));

    const npBodyRes = await cdp.evaluate(`
      (() => {
        const ed = document.getElementById('lexical-editor');
        const ph = document.querySelector('#editor-shell .native-placeholder');
        const phCs = ph ? getComputedStyle(ph) : null;
        const sel = window.getSelection();
        return {
          defaultPrevented: Boolean(window.__lastTabEvent && window.__lastTabEvent.defaultPrevented),
          activeIsEditor: document.activeElement === ed || ed.contains(document.activeElement),
          editorText: (ed.textContent || '').trim(),
          selCollapsed: Boolean(sel && sel.isCollapsed),
          selInsideEditor: Boolean(sel && sel.anchorNode && (sel.anchorNode === ed || ed.contains(sel.anchorNode))),
          placeholderHidden: Boolean(phCs && (phCs.visibility === 'hidden' || phCs.opacity === '0'))
        };
      })();
    `);
    assert.equal(npBodyRes.defaultPrevented, true, 'next-prompt: body 焦点下按 Tab 必须被 preventDefault 拦截');
    assert.equal(npBodyRes.activeIsEditor, true, 'next-prompt: body 焦点按 Tab 后焦点应落入输入框而非框选按钮');
    assert.equal(npBodyRes.editorText, suggestionText, 'next-prompt: body 焦点按 Tab 应单次完整填入建议文本');
    assert.equal(npBodyRes.selCollapsed, true, 'next-prompt: 填入后 Selection 必须处于折叠光标态');
    assert.equal(npBodyRes.selInsideEditor, true, 'next-prompt: 填入后光标必须在编辑器内');
    assert.equal(npBodyRes.placeholderHidden, true, 'next-prompt: 按 Tab 采纳填入后底层宿主 placeholder 必须保持隐藏零叠字重影');

    if (exportDir) {
      await cdp.screenshotViewport(path.join(exportDir, '02-tab-accepted-from-unfocused-body.png'));
    }

    // 验证清空输入框并触发 input 后，宿主原生 placeholder 干净恢复可见
    const phRestoredAfterClear = await cdp.evaluate(`
      (() => {
        const ed = document.getElementById('lexical-editor');
        const ph = document.querySelector('#editor-shell .native-placeholder');
        ed.innerHTML = '<p><br></p>';
        ed.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }));
        const phCs = ph ? getComputedStyle(ph) : null;
        return Boolean(phCs && phCs.visibility !== 'hidden' && phCs.opacity !== '0');
      })();
    `);
    assert.equal(phRestoredAfterClear, true, 'next-prompt: 清空草稿并触发 input 后宿主原生 placeholder 必须恢复可见');

    // 场景 A-2 / A-3 / A-4（next-prompt 引擎）：聊天消息节点、工具栏按钮、聊天区非折叠外部选区
    const nextPromptScenarios = ['chat-message', 'toolbar-button', 'external-selection'];
    for (const sc of nextPromptScenarios) {
      await cdp.evaluate(`
        (() => {
          const comp = document.getElementById('main-composer');
          const ed = document.getElementById('lexical-editor');
          ed.innerHTML = '<p><br></p>';
          window.__agNextPromptTestApi.showSuggestion(comp, ${JSON.stringify(suggestionText)});
          window.__lastTabEvent = null;
          if (${JSON.stringify(sc)} === 'chat-message') {
            document.getElementById('msg-assistant-1').focus();
          } else if (${JSON.stringify(sc)} === 'toolbar-button') {
            document.getElementById('composer-model-btn').focus();
          } else if (${JSON.stringify(sc)} === 'external-selection') {
            document.getElementById('msg-assistant-1').focus();
            const txtNode = document.getElementById('msg-assistant-text').firstChild;
            const r = document.createRange();
            r.setStart(txtNode, 0);
            r.setEnd(txtNode, 12);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(r);
          }
          return !comp.querySelector('[data-ag-next-prompt-ghost="true"]').hidden;
        })();
      `);
      await cdp.pressTabRealKey();
      await new Promise(r => setTimeout(r, 80));
      const res = await cdp.evaluate(`
        (() => {
          const ed = document.getElementById('lexical-editor');
          const sel = window.getSelection();
          return {
            defaultPrevented: Boolean(window.__lastTabEvent && window.__lastTabEvent.defaultPrevented),
            activeIsEditor: document.activeElement === ed || ed.contains(document.activeElement),
            editorText: (ed.textContent || '').trim(),
            selCollapsed: Boolean(sel && sel.isCollapsed),
            selInsideEditor: Boolean(sel && sel.anchorNode && (sel.anchorNode === ed || ed.contains(sel.anchorNode)))
          };
        })();
      `);
      assert.equal(res.defaultPrevented, true, `next-prompt [${sc}]: Tab 应被拦截`);
      assert.equal(res.activeIsEditor, true, `next-prompt [${sc}]: 焦点应进入编辑器`);
      assert.equal(res.editorText, suggestionText, `next-prompt [${sc}]: 文本应原子填入`);
      assert.equal(res.selCollapsed, true, `next-prompt [${sc}]: 填入后选区必须折叠`);
      assert.equal(res.selInsideEditor, true, `next-prompt [${sc}]: 填入后光标必须在编辑器内`);
    }

    // 场景 A-5（next-prompt 引擎）：焦点在 [role="dialog"] 或其他 <input> 时绝不误拦截 Tab
    const npNonIntercept = await cdp.evaluate(`
      (() => {
        const comp = document.getElementById('main-composer');
        const ed = document.getElementById('lexical-editor');
        ed.innerHTML = '<p><br></p>';
        window.__agNextPromptTestApi.showSuggestion(comp, ${JSON.stringify(suggestionText)});

        // 其他输入框
        const otherInput = document.getElementById('search-other-input');
        otherInput.focus();
        const evInput = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
        otherInput.dispatchEvent(evInput);
        const inputBlocked = evInput.defaultPrevented;

        // 模态弹窗内按钮
        window.__agNextPromptTestApi.showSuggestion(comp, ${JSON.stringify(suggestionText)});
        const dlg = document.getElementById('test-dialog');
        dlg.hidden = false;
        const dlgBtn = document.getElementById('dialog-btn-1');
        dlgBtn.focus();
        const evDlg = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
        dlgBtn.dispatchEvent(evDlg);
        const dialogBlocked = evDlg.defaultPrevented;
        dlg.hidden = true;
        window.__agNextPromptTestApi.dismiss();
        window.__agNextPromptTestApi.dispose();
        return { inputBlocked, dialogBlocked };
      })();
    `);
    assert.equal(npNonIntercept.inputBlocked, false, 'next-prompt: 焦点在其他 <input> 时绝不得拦截 Tab');
    assert.equal(npNonIntercept.dialogBlocked, false, 'next-prompt: 焦点在 [role="dialog"] 时绝不得拦截 Tab');

    // =========================================================================
    // Part 2: Bug A — typing-predictor + typing-prediction-fx 路径（4 场景 + 不误拦截）
    // =========================================================================
    await cdp.evaluate(`
      (() => {
        const fx = window.AGTypingPredictionFx.createTypingPredictionFxController({
          document,
          window,
          initialConfig: { enabled: false, predictEnabled: true }
        });
        fx.mount();
        const predictor = window.AGTypingPredictor.createTypingPredictorController({
          document,
          window,
          enabled: true,
          debounceMs: 40,
          getFxController: () => fx,
          getRouteId: () => 'conv-e2e-tab-001',
          getRecentTurns: () => [
            { role: 'user', text: '帮我确认 PixPin 配置' },
            { role: 'assistant', text: '已完成修改，重启后确认路径。' }
          ],
          requestPrediction: async () => ({
            ok: true,
            suggestion: ${JSON.stringify(suggestionText)},
            model: 'MODEL_GEMINI_FLASH'
          })
        });
        predictor.mount();
        window.__tpFx = fx;
        window.__tpCtrl = predictor;
        return true;
      })();
    `);

    const tpScenarios = ['body', 'chat-message', 'toolbar-button', 'external-selection'];
    const tpResults = {};
    for (const sc of tpScenarios) {
      const ghostVisibleBeforeTab = await cdp.evaluate(`
        (async () => {
          const ed = document.getElementById('lexical-editor');
          ed.innerHTML = '<p><br></p>';
          ed.focus();
          const res = await window.__tpCtrl.requestImmediateForTest(ed, 'followup', 'e2e-' + ${JSON.stringify(sc)});
          if (!res || !res.ok) throw new Error('followup prediction failed: ' + JSON.stringify(res));
          window.__lastTabEvent = null;
          if (${JSON.stringify(sc)} === 'body') {
            ed.blur();
          } else if (${JSON.stringify(sc)} === 'chat-message') {
            document.getElementById('msg-assistant-1').focus();
          } else if (${JSON.stringify(sc)} === 'toolbar-button') {
            document.getElementById('composer-model-btn').focus();
          } else if (${JSON.stringify(sc)} === 'external-selection') {
            document.getElementById('msg-assistant-1').focus();
            const txtNode = document.getElementById('msg-assistant-text').firstChild;
            const r = document.createRange();
            r.setStart(txtNode, 0);
            r.setEnd(txtNode, 14);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(r);
          }
          await new Promise(r => setTimeout(r, 40));
          const overlay = document.querySelector('[data-ag-typing-fx="ghost-overlay"]');
          return {
            activeSuggestion: window.__tpCtrl.getActiveSuggestion(ed),
            overlayVisible: Boolean(overlay && !overlay.hidden)
          };
        })();
      `);
      assert.equal(ghostVisibleBeforeTab.activeSuggestion, suggestionText, `typing-predictor [${sc}]: 切换外部焦点/选区后空框追问建议不得被误清除`);
      assert.equal(ghostVisibleBeforeTab.overlayVisible, true, `typing-predictor [${sc}]: 空框追问幽灵层必须保持可见`);

      await cdp.pressTabRealKey();
      await new Promise(r => setTimeout(r, 80));

      const res = await cdp.evaluate(`
        (() => {
          const ed = document.getElementById('lexical-editor');
          const sel = window.getSelection();
          return {
            defaultPrevented: Boolean(window.__lastTabEvent && window.__lastTabEvent.defaultPrevented),
            activeIsEditor: document.activeElement === ed || ed.contains(document.activeElement),
            editorText: (ed.textContent || '').trim(),
            selCollapsed: Boolean(sel && sel.isCollapsed),
            selInsideEditor: Boolean(sel && sel.anchorNode && (sel.anchorNode === ed || ed.contains(sel.anchorNode)))
          };
        })();
      `);
      tpResults[sc] = res;
      assert.equal(res.defaultPrevented, true, `typing-predictor [${sc}]: Tab 必须被 preventDefault 拦截`);
      assert.equal(res.activeIsEditor, true, `typing-predictor [${sc}]: 焦点必须落入编辑器`);
      assert.equal(res.editorText, suggestionText, `typing-predictor [${sc}]: 必须原子填入完整文本`);
      assert.equal(res.selCollapsed, true, `typing-predictor [${sc}]: 填入后 Selection 必须折叠`);
      assert.equal(res.selInsideEditor, true, `typing-predictor [${sc}]: 填入后光标必须在编辑器内`);
    }

    const tpNonIntercept = await cdp.evaluate(`
      (async () => {
        const ed = document.getElementById('lexical-editor');
        ed.innerHTML = '<p><br></p>';
        ed.focus();
        await window.__tpCtrl.requestImmediateForTest(ed, 'followup', 'e2e-other-input');
        const otherInput = document.getElementById('search-other-input');
        otherInput.focus();
        const evInput = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
        otherInput.dispatchEvent(evInput);
        const inputBlocked = evInput.defaultPrevented;

        ed.innerHTML = '<p><br></p>';
        ed.focus();
        await window.__tpCtrl.requestImmediateForTest(ed, 'followup', 'e2e-dialog');
        const dlg = document.getElementById('test-dialog');
        dlg.hidden = false;
        const dlgBtn = document.getElementById('dialog-btn-1');
        dlgBtn.focus();
        const evDlg = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
        dlgBtn.dispatchEvent(evDlg);
        const dialogBlocked = evDlg.defaultPrevented;
        dlg.hidden = true;
        window.__tpCtrl.dispose();
        window.__tpFx.dispose();
        return { inputBlocked, dialogBlocked };
      })();
    `);
    assert.equal(tpNonIntercept.inputBlocked, false, 'typing-predictor: 焦点在其他 <input> 时绝不得拦截 Tab');
    assert.equal(tpNonIntercept.dialogBlocked, false, 'typing-predictor: 焦点在 [role="dialog"] 时绝不得拦截 Tab');

    // =========================================================================
    // Part 3: Bug B — 双圆环官方原生「上下文使用统计」浮窗交互与视口钳制
    // =========================================================================
    const richModel = buildRichContextModel();
    await cdp.evaluate(`
      (() => {
        window.__ctxModel = ${JSON.stringify(richModel)};
        window.__sharedExpandedSet = new Set();

        // 模拟真实 Radix Popper 双圆环浮窗开关逻辑
        const portal = document.getElementById('popover-portal');
        const topBtn = document.getElementById('topbar-indicator');
        const botBtn = document.getElementById('bottom-indicator');

        function buildPopoverDom(which) {
          const isTop = which === 'top';
          const wrapper = document.createElement('div');
          wrapper.setAttribute('data-radix-popper-content-wrapper', '');
          wrapper.id = isTop ? 'topbar-popper-wrapper' : 'bottom-popper-wrapper';
          // 模拟 Radix Popper 初始 transform：
          // 顶栏圆环 (top=14, left=1280, height=28 -> bottom=42) 下方 8px => y=50, x=1092
          // 输入框圆环 (top=816, left=980) 上方默认初始高度约 420px => y=388, x=760
          wrapper.style.transform = isTop ? 'translate3d(1092px, 50px, 0px)' : 'translate3d(760px, 388px, 0px)';

          const card = document.createElement('div');
          card.className = 'native-popover-card';
          card.id = isTop ? 'topbar-popper-content' : 'bottom-popper-content';
          card.setAttribute('data-side', isTop ? 'bottom' : 'top');
          card.setAttribute('data-state', 'open');

          const panel = document.createElement('div');
          panel.setAttribute('data-testid', 'context-usage-panel');
          panel.innerHTML = '<div class="native-panel-header" id="native-panel-title">上下文使用统计</div><div class="native-legacy-stub">原生粗粒度条</div>';

          const quotaSec = document.createElement('div');
          quotaSec.className = 'native-quota-section';
          quotaSec.innerHTML = \`
            <div class="native-quota-block">
              <div class="native-quota-row">
                <span class="native-quota-title">Gemini 配额</span>
                <span class="native-quota-val">74% 可用 · 3 小时后重置</span>
              </div>
              <div class="native-quota-track"><div class="native-quota-fill" style="width:74%;background:#38bdf8;"></div></div>
            </div>
            <div class="native-quota-block">
              <div class="native-quota-row">
                <span class="native-quota-title">Claude 与 GPT 配额</span>
                <span class="native-quota-val">88% 可用 · 4 小时后重置</span>
              </div>
              <div class="native-quota-track"><div class="native-quota-fill" style="width:88%;background:#34c38f;"></div></div>
            </div>
          \`;

          card.appendChild(panel);
          card.appendChild(quotaSec);
          wrapper.appendChild(card);
          return { wrapper, card, panel };
        }

        function closeAllPopovers() {
          portal.innerHTML = '';
          topBtn.setAttribute('aria-expanded', 'false');
          topBtn.setAttribute('data-state', 'closed');
          botBtn.setAttribute('aria-expanded', 'false');
          botBtn.setAttribute('data-state', 'closed');
        }

        function togglePopover(which) {
          const btn = which === 'top' ? topBtn : botBtn;
          const wasOpen = btn.getAttribute('aria-expanded') === 'true';
          closeAllPopovers();
          if (wasOpen) return;
          btn.setAttribute('aria-expanded', 'true');
          btn.setAttribute('data-state', 'open');
          const { wrapper } = buildPopoverDom(which);
          portal.appendChild(wrapper);
        }

        topBtn.addEventListener('click', () => togglePopover('top'));
        botBtn.addEventListener('click', () => togglePopover('bottom'));
        window.__closeAllPopovers = closeAllPopovers;

        window.__rpBridge = window.__AGRightPaneSession.createNativeContextPopoverBridge({
          document,
          enabled: true,
          lang: 'zh-CN',
          getDisplayMode: () => 'compact',
          getTheme: () => 'dark',
          onOpenRightPane: () => { window.__openedRightPaneCount = (window.__openedRightPaneCount || 0) + 1; },
          onRenderCompactIntoPopover: (panelEl, renderOpts = {}) => {
            window.__AGCompactRightPane.renderCompactContextIntoNativePopover(panelEl, window.__ctxModel, {
              document,
              expandedSet: window.__sharedExpandedSet,
              triggerEl: renderOpts?.triggerEl || null
            });
          }
        });
        return true;
      })();
    `);

    // ---- 3A. 打开右上角顶栏浮窗，测试 3 轮多行展开 + +9 展开全部/收起 + 逐行点击折叠收回（零死锁）----
    await cdp.evaluate(`document.getElementById('topbar-indicator').click();`);
    await new Promise(r => setTimeout(r, 150));

    let topbarCyclesPassed = 0;
    const targetKeys = ['conversation', 'systemPrompt', 'systemTools', 'mcpTools'];

    for (let cycle = 1; cycle <= 3; cycle++) {
      // 依次点击展开 4 个分类行
      const expandCheck = await cdp.evaluate(`
        (async () => {
          const panel = document.querySelector('[data-testid="context-usage-panel"]');
          const keys = ${JSON.stringify(targetKeys)};
          for (const k of keys) {
            const row = panel.querySelector('[data-cp-row-key="' + k + '"]');
            row.click();
          }
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
          const detailsPresent = keys.every(k => {
            const row = panel.querySelector('[data-cp-row-key="' + k + '"]');
            const det = panel.querySelector('[data-testid="ag-popover-detail-' + k + '"]');
            return Boolean(det) && row.getAttribute('aria-expanded') === 'true';
          });
          // 验证内置工具 17 项默认显示 8 项 + "+9 项" 按钮，点击后展开 17 项再收起回 8 项，且不误折叠父行
          const toolsDetBefore = panel.querySelector('[data-testid="ag-popover-detail-systemTools"]');
          const subCountInitial = toolsDetBefore.querySelectorAll('.ag-cp-subrow').length;
          const moreBtn = panel.querySelector('[data-testid="ag-popover-more-systemTools"]');
          const moreTextBefore = moreBtn ? moreBtn.textContent.trim() : '';
          moreBtn.click();
          await new Promise(r => requestAnimationFrame(r));
          const toolsDetAll = panel.querySelector('[data-testid="ag-popover-detail-systemTools"]');
          const subCountExpandedAll = toolsDetAll.querySelectorAll('.ag-cp-subrow').length;
          const collapseMoreBtn = panel.querySelector('[data-testid="ag-popover-more-systemTools"]');
          const moreTextExpanded = collapseMoreBtn ? collapseMoreBtn.textContent.trim() : '';
          collapseMoreBtn.click();
          await new Promise(r => requestAnimationFrame(r));
          const subCountAfterLess = panel.querySelector('[data-testid="ag-popover-detail-systemTools"]').querySelectorAll('.ag-cp-subrow').length;

          const card = document.getElementById('topbar-popper-content');
          const titleEl = document.getElementById('native-panel-title');
          const cardRect = card.getBoundingClientRect();
          const titleRect = titleEl.getBoundingClientRect();
          return {
            detailsPresent,
            subCountInitial,
            moreTextBefore,
            subCountExpandedAll,
            moreTextExpanded,
            subCountAfterLess,
            cardRect: { top: Math.round(cardRect.top), bottom: Math.round(cardRect.bottom), left: Math.round(cardRect.left), right: Math.round(cardRect.right) },
            titleTop: Math.round(titleRect.top)
          };
        })();
      `);

      assert.equal(expandCheck.detailsPresent, true, `顶栏浮窗第 ${cycle} 轮：4 个分类行应全部展开`);
      assert.equal(expandCheck.subCountInitial, 8, `内置工具默认应先渲染前 8 项，实测 ${expandCheck.subCountInitial}`);
      assert.match(expandCheck.moreTextBefore, /\+9/, `应显示 +9 展开更多按钮，实测 ${expandCheck.moreTextBefore}`);
      assert.equal(expandCheck.subCountExpandedAll, 17, `点击 +9 后应展示全部 17 项，实测 ${expandCheck.subCountExpandedAll}`);
      assert.equal(expandCheck.subCountAfterLess, 8, `再次点击收起应恢复 8 项，实测 ${expandCheck.subCountAfterLess}`);
      assert.ok(expandCheck.cardRect.top >= 12, `顶栏浮窗展开后不得顶出屏幕外: top=${expandCheck.cardRect.top}`);
      assert.ok(expandCheck.cardRect.bottom <= 900 - 12, `顶栏浮窗展开后不得超出视口底界: bottom=${expandCheck.cardRect.bottom}`);
      assert.ok(expandCheck.titleTop >= expandCheck.cardRect.top, '顶栏浮窗标题不得被切头');

      if (cycle === 1 && exportDir) {
        await cdp.screenshotViewport(path.join(exportDir, '03-topbar-popover-expanded-in-bounds.png'));
      }

      // 逐行点击折叠收回（从最早展开的 conversation 开始，验证彻底消灭 pinnedKey === row.key 死锁）
      const collapseCheck = await cdp.evaluate(`
        (async () => {
          const panel = document.querySelector('[data-testid="context-usage-panel"]');
          const keys = ${JSON.stringify(targetKeys)};
          const stepResults = [];
          for (const k of keys) {
            const row = panel.querySelector('[data-cp-row-key="' + k + '"]');
            row.click();
            await new Promise(r => requestAnimationFrame(r));
            const detStillThere = Boolean(panel.querySelector('[data-testid="ag-popover-detail-' + k + '"]'));
            const ariaExpanded = row.getAttribute('aria-expanded');
            stepResults.push({ key: k, detStillThere, ariaExpanded });
          }
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
          return {
            stepResults,
            remainingDetailsCount: panel.querySelectorAll('.ag-cp-detail').length
          };
        })();
      `);

      for (const sr of collapseCheck.stepResults) {
        assert.equal(sr.detStillThere, false, `顶栏浮窗第 ${cycle} 轮：点按已展开行 ${sr.key} 必须立即移除 .ag-cp-detail`);
        assert.equal(sr.ariaExpanded, 'false', `顶栏浮窗第 ${cycle} 轮：点按已展开行 ${sr.key} 后 aria-expanded 必须为 false`);
      }
      assert.equal(collapseCheck.remainingDetailsCount, 0, `顶栏浮窗第 ${cycle} 轮：全部折叠后不得残留任何 .ag-cp-detail`);
      topbarCyclesPassed += 1;

      if (cycle === 1 && exportDir) {
        await cdp.screenshotViewport(path.join(exportDir, '04-topbar-popover-collapsed-cleanly.png'));
      }
    }

    // 刻意在右上角留下 2 个展开项再关闭，验证底部新开浮窗不会继承右上角展开残留！
    await cdp.evaluate(`
      (() => {
        const panel = document.querySelector('[data-testid="context-usage-panel"]');
        panel.querySelector('[data-cp-row-key="conversation"]').click();
        panel.querySelector('[data-cp-row-key="systemTools"]').click();
        document.getElementById('topbar-indicator').click(); // 关闭右上角浮窗
      })();
    `);
    await new Promise(r => setTimeout(r, 120));

    // ---- 3B. 点击输入框右下角小圆环 (top=816, left=980) 打开底部小浮窗 ----
    await cdp.evaluate(`document.getElementById('bottom-indicator').click();`);
    await new Promise(r => setTimeout(r, 180));

    const bottomInitial = await cdp.evaluate(`
      (() => {
        const panel = document.querySelector('[data-testid="context-usage-panel"]');
        const card = document.getElementById('bottom-popper-content');
        const titleEl = document.getElementById('native-panel-title');
        const cardRect = card.getBoundingClientRect();
        const titleRect = titleEl.getBoundingClientRect();
        return {
          initialDetailCount: panel.querySelectorAll('.ag-cp-detail').length,
          cardRect: { top: Math.round(cardRect.top), bottom: Math.round(cardRect.bottom), left: Math.round(cardRect.left), right: Math.round(cardRect.right), height: Math.round(cardRect.height) },
          titleTop: Math.round(titleRect.top)
        };
      })();
    `);
    assert.equal(bottomInitial.initialDetailCount, 0, '底部新开浮窗必须以干净全折叠态启动，不得残留右上角展开项');
    assert.ok(bottomInitial.cardRect.top >= 12, `底部浮窗初始 top 必须 >= 12，实测 ${bottomInitial.cardRect.top}`);
    assert.ok(bottomInitial.cardRect.bottom <= 816 - 4, `底部浮窗初始底边必须稳贴输入框圆环上方 (<= 812)，实测 ${bottomInitial.cardRect.bottom}`);
    assert.ok(bottomInitial.cardRect.bottom >= 816 - 30, `底部浮窗初始底边不得悬在半空飞到顶栏，实测 ${bottomInitial.cardRect.bottom}`);
    assert.ok(bottomInitial.titleTop >= bottomInitial.cardRect.top, '底部浮窗初始标题不得被切头');

    // 在底部小浮窗依次展开含 140 字符超长摘要与长路径的 对话、系统提示词、内置工具
    const bottomExpanded = await cdp.evaluate(`
      (async () => {
        const panel = document.querySelector('[data-testid="context-usage-panel"]');
        for (const k of ['conversation', 'systemPrompt', 'systemTools']) {
          panel.querySelector('[data-cp-row-key="' + k + '"]').click();
        }
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        await new Promise(r => setTimeout(r, 120));

        const card = document.getElementById('bottom-popper-content');
        const titleEl = document.getElementById('native-panel-title');
        const cardRect = card.getBoundingClientRect();
        const titleRect = titleEl.getBoundingClientRect();
        const subrows = Array.from(panel.querySelectorAll('.ag-cp-subrow'));
        const labels = Array.from(panel.querySelectorAll('.ag-cp-subrow-label'));

        let maxRightDiff = -9999;
        let allOverflowHidden = true;
        let allEllipsis = true;
        for (const sr of subrows) {
          const r = sr.getBoundingClientRect();
          maxRightDiff = Math.max(maxRightDiff, r.right - cardRect.right);
        }
        for (const lb of labels) {
          const r = lb.getBoundingClientRect();
          const cs = getComputedStyle(lb);
          maxRightDiff = Math.max(maxRightDiff, r.right - cardRect.right);
          if (cs.overflow !== 'hidden' && cs.overflowX !== 'hidden') allOverflowHidden = false;
          if (cs.textOverflow !== 'ellipsis') allEllipsis = false;
        }
        return {
          detailCount: panel.querySelectorAll('.ag-cp-detail').length,
          subrowCount: subrows.length,
          maxRightDiff: Number(maxRightDiff.toFixed(2)),
          allOverflowHidden,
          allEllipsis,
          cardRect: { top: Math.round(cardRect.top), bottom: Math.round(cardRect.bottom), left: Math.round(cardRect.left), right: Math.round(cardRect.right), height: Math.round(cardRect.height) },
          titleTop: Math.round(titleRect.top)
        };
      })();
    `);

    assert.equal(bottomExpanded.detailCount, 3, '底部小浮窗应展开 3 个分类明细');
    assert.ok(bottomExpanded.subrowCount >= 14, `应渲染至少 14 条子行，实测 ${bottomExpanded.subrowCount}`);
    assert.ok(bottomExpanded.maxRightDiff <= 1, `子行或文本标签溢出浮窗右边界: maxRightDiff=${bottomExpanded.maxRightDiff}px`);
    assert.equal(bottomExpanded.allOverflowHidden, true, '所有 .ag-cp-subrow-label 必须设置 overflow: hidden');
    assert.equal(bottomExpanded.allEllipsis, true, '所有 .ag-cp-subrow-label 必须设置 text-overflow: ellipsis');
    assert.ok(bottomExpanded.cardRect.top >= 12, `底部浮窗展开多项后不得顶出屏幕外: top=${bottomExpanded.cardRect.top}`);
    assert.ok(bottomExpanded.cardRect.bottom <= 816 - 4, `底部浮窗展开多项后底边必须稳贴圆环上方 (<= 812): bottom=${bottomExpanded.cardRect.bottom}`);
    assert.ok(bottomExpanded.cardRect.bottom >= 816 - 30, `底部浮窗展开后不得飞到顶栏: bottom=${bottomExpanded.cardRect.bottom}`);
    assert.ok(bottomExpanded.titleTop >= bottomExpanded.cardRect.top, '底部浮窗展开后标题「上下文使用统计」必须完整可见零切头');

    if (exportDir) {
      await cdp.screenshotViewport(path.join(exportDir, '05-composer-bottom-popover-expanded-no-fly-no-overflow.png'));
    }

    // 在底部小浮窗依次点按折叠全部 3 项，验证 100% 收回并稳贴输入框圆环正上方
    const bottomCollapsed = await cdp.evaluate(`
      (async () => {
        const panel = document.querySelector('[data-testid="context-usage-panel"]');
        for (const k of ['conversation', 'systemPrompt', 'systemTools']) {
          panel.querySelector('[data-cp-row-key="' + k + '"]').click();
        }
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        await new Promise(r => setTimeout(r, 120));

        const card = document.getElementById('bottom-popper-content');
        const titleEl = document.getElementById('native-panel-title');
        const cardRect = card.getBoundingClientRect();
        const titleRect = titleEl.getBoundingClientRect();
        return {
          remainingDetails: panel.querySelectorAll('.ag-cp-detail').length,
          allAriaFalse: ['conversation', 'systemPrompt', 'systemTools'].every(k => panel.querySelector('[data-cp-row-key="' + k + '"]').getAttribute('aria-expanded') === 'false'),
          cardRect: { top: Math.round(cardRect.top), bottom: Math.round(cardRect.bottom), left: Math.round(cardRect.left), right: Math.round(cardRect.right), height: Math.round(cardRect.height) },
          titleTop: Math.round(titleRect.top)
        };
      })();
    `);

    assert.equal(bottomCollapsed.remainingDetails, 0, '底部浮窗折叠后不得残留 .ag-cp-detail');
    assert.equal(bottomCollapsed.allAriaFalse, true, '底部浮窗折叠后全部 aria-expanded 必须为 false');
    assert.ok(bottomCollapsed.cardRect.top >= 12, `底部浮窗折叠后 top 必须 >= 12，实测 ${bottomCollapsed.cardRect.top}`);
    assert.ok(bottomCollapsed.cardRect.bottom <= 816 - 4, `底部浮窗折叠后底边必须 <= 812，实测 ${bottomCollapsed.cardRect.bottom}`);
    assert.ok(bottomCollapsed.cardRect.bottom >= 816 - 30, `底部浮窗折叠后必须稳贴输入框圆环上方，实测 bottom=${bottomCollapsed.cardRect.bottom}`);
    assert.ok(bottomCollapsed.cardRect.height < bottomExpanded.cardRect.height - 60, `折叠后高度应显著恢复紧凑 (${bottomCollapsed.cardRect.height} vs ${bottomExpanded.cardRect.height})`);
    assert.ok(bottomCollapsed.titleTop >= bottomCollapsed.cardRect.top, '底部浮窗折叠后标题不得被切头');

    if (exportDir) {
      await cdp.screenshotViewport(path.join(exportDir, '06-composer-bottom-popover-collapsed-anchored.png'));
    }

    assert.equal(cdp.exceptions.length, 0, `页面不得出现未捕获 JS 异常: ${cdp.exceptions.join('; ')}`);

    if (metricsOutPath) {
      const metricsPayload = {
        tabCapsuleMarginRightPx: capsuleMetrics.marginRightPx,
        tabAcceptedFromBody: Boolean(npBodyRes.defaultPrevented && tpResults.body?.defaultPrevented),
        placeholderHiddenAfterTabAccept: Boolean(npBodyRes.placeholderHidden),
        placeholderRestoredAfterClear: Boolean(phRestoredAfterClear),
        tabAcceptedFromToolbarBtn: Boolean(tpResults['toolbar-button']?.defaultPrevented),
        selectionCollapsedAfterAccept: Boolean(
          npBodyRes.selCollapsed
          && tpResults.body?.selCollapsed
          && tpResults['toolbar-button']?.selCollapsed
          && tpResults['external-selection']?.selCollapsed
        ),
        topbarPopoverExpandCollapseCyclesPassed: topbarCyclesPassed,
        bottomPopoverExpandedRect: {
          top: bottomExpanded.cardRect.top,
          bottom: bottomExpanded.cardRect.bottom,
          left: bottomExpanded.cardRect.left,
          right: bottomExpanded.cardRect.right
        },
        bottomPopoverCollapsedRect: {
          top: bottomCollapsed.cardRect.top,
          bottom: bottomCollapsed.cardRect.bottom,
          left: bottomCollapsed.cardRect.left,
          right: bottomCollapsed.cardRect.right
        },
        maxSubrowRightMinusCardRightPx: bottomExpanded.maxRightDiff
      };
      fs.mkdirSync(path.dirname(metricsOutPath), { recursive: true });
      fs.writeFileSync(metricsOutPath, JSON.stringify(metricsPayload, null, 2), 'utf8');
    }
  } finally {
    if (browser) {
      try { await browser.close(); } catch { }
    }
    try { await new Promise(r => server.close(() => r())); } catch { }
    await removeDirWithRetry(tmpDir);
  }
});
