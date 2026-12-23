'use strict';

/**
 * v1.0.32 真机级无头 Chromium 全场景逐点点击回归单测
 * 彻底覆盖 5 大 Bug 根治断言：
 * 1. Bug 1: 完整工作台 (studio / page) 顶部严贴四界面条下沿（与 44px 宿主标题栏 0px 重叠，“复制交接词”零削头），底边贴齐会话底（原生对话隐藏零露底），四界面条 0px 跳动
 * 2. Bug 2: studio 真正纳入四界面统一状态机，studio <-> 时间线/请求流谱/上下文解剖/对话 双向秒切零卡死零残留，切回对话原位保留 scrollTop 且不破坏原 popover/aux 偏好
 * 3. Bug 3: computeOverviewRequiredMinH 单调不增 + 600/920/1200 全断点 ±16px 迟滞 + scrollbar-gutter: stable + 精确扣除 #fsp-stage 内边距 + RO 乒乓熔断，三档临界宽度切换预设 0 抽搐、核心三视图 0 多余假滚动条
 * 4. Bug 4: 620px 窄分屏下详情抽屉自适应宽度 + 半透明背板遮罩（点空白/Esc 一键关闭），卡片无文字半截硬裁切
 * 5. Bug 5: 单请求 1R 会话趋势图仅单一 R1 标签、请求明细迷你图含水平导轨与紧凑摘要、顶栏按钮统一 6px 圆角与 22px 高度协调排布
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const CORE_CODE = fs.readFileSync(path.join(ROOT, 'lib', 'meter-core.js'), 'utf8');
const RENDERER_CODE = fs.readFileSync(path.join(ROOT, 'lib', 'meter-renderer.js'), 'utf8');
const fspMod = require(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'));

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

class MiniCdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.seq = 0;
    this.pending = new Map();
    this.exceptions = [];
    this.ready = new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('CDP WebSocket connect timeout')), 10000);
      t.unref?.();
      this.ws.addEventListener('open', () => { clearTimeout(t); resolve(); }, { once: true });
      this.ws.addEventListener('error', (err) => { clearTimeout(t); reject(err); }, { once: true });
      this.ws.addEventListener('close', () => { clearTimeout(t); reject(new Error('CDP WebSocket closed before open')); }, { once: true });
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
    this.ws.addEventListener('close', () => {
      for (const [, p] of this.pending.entries()) {
        try { p.reject(new Error('CDP WebSocket closed')); } catch { }
      }
      this.pending.clear();
    });
  }
  async connect() { await this.ready; }
  send(method, params = {}, timeoutMs = 15000) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP timeout: ${method}`));
        }
      }, timeoutMs);
      timer.unref?.();
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); }
      });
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
  async screenshotTo(filePath) {
    const res = await this.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    assert.ok(res?.data, `截图数据为空: ${filePath}`);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, Buffer.from(res.data, 'base64'));
  }
  close() { try { this.ws.close(); } catch { } }
}

function buildMockSessions() {
  const cid = 'a1032a10-32a1-4032-8a32-a1032a103200';
  const singleCid = 'b1032b10-32b1-4032-8b32-b1032b103201';
  const nowMs = Date.now();
  const makeRichCalls = (count) => {
    const calls = [];
    let ctx = 26400;
    for (let i = 1; i <= count; i++) {
      const fresh = 1400 + ((i * 537) % 3200);
      const cacheRead = Math.max(0, ctx - fresh);
      const out = 380 + ((i * 211) % 980);
      const think = i % 3 === 0 ? Math.round(out * 0.42) : 0;
      const ttft = 0.7 + ((i * 19) % 24) * 0.12;
      const streamSec = 1.4 + ((i * 13) % 15) * 0.25;
      const modelDur = ttft + streamSec;
      const toolDur = i % 2 === 0 ? 0.9 + ((i * 7) % 9) * 0.22 : 0;
      const model = i % 7 === 0 ? 'gemini-4-hydrogen-medium' : 'gemini-4-neon-high';
      const cost = (fresh * 2.5 + cacheRead * 0.25 + out * 12) / 1e6;
      calls.push({
        callId: `req-${i}`,
        stepIndex: i * 2,
        turnIndex: Math.ceil(i / 4),
        status: i === 18 ? 'failed' : 'completed',
        timestamp: nowMs - (count - i + 1) * 18000,
        model,
        modelLabel: model === 'gemini-4-hydrogen-medium' ? 'G4 Hydrogen' : 'Gemini 4 Neon',
        contextWindowTokens: ctx,
        contextTokens: ctx,
        inputTokens: fresh,
        freshInputTokens: fresh,
        cacheReadTokens: cacheRead,
        outputTokens: out,
        thinkingTokens: think,
        totalTokens: ctx + out,
        costUSD: Number(cost.toFixed(4)),
        isPriced: true,
        ttftSec: Number(ttft.toFixed(2)),
        ttftMs: Math.round(ttft * 1000),
        streamingSec: Number(streamSec.toFixed(2)),
        durationSec: Number(modelDur.toFixed(2)),
        modelDurationSec: Number(modelDur.toFixed(2)),
        modelDurationMs: Math.round(modelDur * 1000),
        toolDurationSec: Number(toolDur.toFixed(2)),
        toolDurationMs: Math.round(toolDur * 1000),
        totalDurationSec: Number((modelDur + toolDur).toFixed(2)),
        durationMs: Math.round((modelDur + toolDur) * 1000),
        elapsedMs: Math.round((modelDur + toolDur) * 1000),
        tps: Number((out / Math.max(0.4, streamSec)).toFixed(1)),
        cacheHitPct: Number(((cacheRead / Math.max(1, ctx)) * 100).toFixed(1)),
        toolCalls: i % 2 === 0 ? [{ name: i % 4 === 0 ? 'run_command' : 'read_file', durationSec: Number(toolDur.toFixed(2)), status: 'ok' }] : []
      });
      ctx = Math.min(260000, ctx + fresh + Math.round(out * 0.5));
    }
    return calls;
  };

  const richCalls = makeRichCalls(40);
  const richTurns = [];
  for (let t = 0; t < 10; t++) {
    const slice = richCalls.slice(t * 4, t * 4 + 4);
    richTurns.push({
      turnKey: `turn-${t + 1}`,
      turnIndex: t + 1,
      preview: `任务轮次 ${t + 1}：排查完整工作台布局与四界面切换`,
      calls: slice
    });
  }
  const richGroups = {
    system: { low: 8200, high: 8200 },
    definitions: { low: 14600, high: 14600 },
    rules: { low: 6400, high: 6400 },
    skills: { low: 4200, high: 4200 },
    user: { low: 18400, high: 18400 },
    assistant: { low: 29600, high: 29600 },
    tools: { low: 62500, high: 62500 },
    files: { low: 95800, high: 95800 },
    thinking: { low: 20300, high: 20300 }
  };
  const richScan = {
    found: true,
    cascadeId: cid,
    title: '提取图片复印件并打印 · v1.0.32 回归会话',
    model: 'gemini-4-neon-high',
    modelLabel: 'Gemini 4 Neon',
    contextUsed: richCalls[richCalls.length - 1].contextTokens,
    contextLimit: 1000000,
    groups: richGroups,
    inputTokens: richCalls.reduce((a, c) => a + c.inputTokens, 0),
    freshInputTokens: richCalls.reduce((a, c) => a + c.freshInputTokens, 0),
    cacheReadTokens: richCalls.reduce((a, c) => a + c.cacheReadTokens, 0),
    outputTokens: richCalls.reduce((a, c) => a + c.outputTokens, 0),
    totalCostUSD: Number(richCalls.reduce((a, c) => a + c.costUSD, 0).toFixed(3)),
    turns: 10,
    steps: 80,
    requests: richCalls,
    files: [
      { path: 'src/renderer/main.js', basename: 'main.js', edited: true, writeCount: 4, readCount: 8, addedLines: 148, removedLines: 36, lastStepIndex: 72, testStatus: 'tested_ok' },
      { path: 'src/renderer/full-session-panel.js', basename: 'full-session-panel.js', edited: true, writeCount: 6, readCount: 11, addedLines: 190, removedLines: 48, lastStepIndex: 76, testStatus: 'tested_ok' },
      { path: 'src/renderer/styles.css', basename: 'styles.css', edited: true, writeCount: 3, readCount: 5, addedLines: 82, removedLines: 22, lastStepIndex: 78, testStatus: 'tested_ok' }
    ],
    commands: [
      { command: 'npm run build:renderer', program: 'npm', durationSec: 1.8, status: 'completed', exitCode: 0, stepIndex: 12 },
      { command: 'node --test tests/meter-full-session-panel.test.js', program: 'node', durationSec: 4.2, status: 'completed', exitCode: 0, stepIndex: 28 }
    ]
  };

  const singleCall = {
    callId: 'single-req-1',
    stepIndex: 2,
    turnIndex: 1,
    status: 'completed',
    timestamp: nowMs - 8000,
    model: 'gemini-4-neon-high',
    modelLabel: 'Gemini 4 Neon',
    contextWindowTokens: 32400,
    contextTokens: 32400,
    inputTokens: 4800,
    freshInputTokens: 4800,
    cacheReadTokens: 27600,
    outputTokens: 640,
    thinkingTokens: 180,
    totalTokens: 33040,
    costUSD: 0.0266,
    isPriced: true,
    ttftSec: 1.1,
    ttftMs: 1100,
    streamingSec: 2.3,
    durationSec: 3.4,
    modelDurationSec: 3.4,
    modelDurationMs: 3400,
    toolDurationSec: 0.6,
    toolDurationMs: 600,
    totalDurationSec: 4.0,
    durationMs: 4000,
    elapsedMs: 4000,
    tps: 94.2,
    cacheHitPct: 85.2,
    toolCalls: [{ name: 'read_file', durationSec: 0.6, status: 'ok' }]
  };
  const singleGroups = {
    system: { low: 7800, high: 7800 },
    definitions: { low: 11200, high: 11200 },
    rules: { low: 4600, high: 4600 },
    skills: { low: 2400, high: 2400 },
    user: { low: 1800, high: 1800 },
    assistant: { low: 1400, high: 1400 },
    tools: { low: 1200, high: 1200 },
    files: { low: 1600, high: 1600 },
    thinking: { low: 400, high: 400 }
  };
  const singleScan = {
    found: true,
    cascadeId: singleCid,
    title: '单请求会话 · 1R 验证',
    model: 'gemini-4-neon-high',
    modelLabel: 'Gemini 4 Neon',
    contextUsed: 32400,
    contextLimit: 1000000,
    groups: singleGroups,
    inputTokens: 4800,
    freshInputTokens: 4800,
    cacheReadTokens: 27600,
    outputTokens: 640,
    totalCostUSD: 0.027,
    turns: 1,
    steps: 2,
    requests: [singleCall],
    files: [{ path: 'src/renderer/main.js', basename: 'main.js', edited: false, readCount: 1, lastStepIndex: 2, testStatus: 'read_only' }],
    commands: []
  };
  const singleTurns = [{
    turnKey: 'turn-1',
    turnIndex: 1,
    preview: '单请求会话验证趋势单标签与导轨摘要',
    calls: [singleCall]
  }];

  const richContextFromDb = {
    usedTokens: richCalls[richCalls.length - 1].contextTokens,
    maxTokens: 512000,
    groups: [
      { key: 'system', label: 'System Prompt', tokens: 8200 },
      { key: 'tools', label: 'Tool Definitions', tokens: 14600 },
      { key: 'rules', label: 'Rules & Plugins', tokens: 6400 },
      { key: 'skills', label: 'Skills', tokens: 4200 },
      {
        key: 'chat',
        label: 'Chat Messages',
        tokens: 185000,
        children: [
          { label: 'User & Assistant Dialogue', tokens: 42000 },
          { label: 'read_file & source files', tokens: 78500 },
          { label: 'tool command outputs', tokens: 48200 },
          { label: 'thinking traces', tokens: 16300 }
        ]
      }
    ]
  };
  const singleContextFromDb = {
    usedTokens: 32400,
    maxTokens: 512000,
    groups: [
      { key: 'system', label: 'System Prompt', tokens: 7800 },
      { key: 'tools', label: 'Tool Definitions', tokens: 11200 },
      { key: 'rules', label: 'Rules & Plugins', tokens: 4600 },
      { key: 'skills', label: 'Skills', tokens: 2400 },
      {
        key: 'chat',
        label: 'Chat Messages',
        tokens: 6400,
        children: [
          { label: 'User & Assistant Dialogue', tokens: 3200 },
          { label: 'read_file src/renderer/main.js', tokens: 1600 },
          { label: 'tool outputs', tokens: 1200 },
          { label: 'thinking', tokens: 400 }
        ]
      }
    ]
  };
  return { cid, singleCid, richScan, richTurns, richContextFromDb, singleScan, singleTurns, singleContextFromDb };
}

function buildMockHostHtml(mockData) {
  const cid = mockData.cid;
  const serialized = JSON.stringify(mockData).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="zh-CN" data-theme="dark" class="dark">
<head>
<meta charset="utf-8" />
<title>Antigravity Context Viewer v1.0.32 Geometry & Four-Views Browser Test</title>
<style>
  :root {
    --background: #141519;
    --foreground: #ececef;
    --secondary-foreground: #a1a1aa;
    --muted: rgba(255, 255, 255, 0.08);
    --muted-foreground: #8e8e98;
    --border: rgba(255, 255, 255, 0.11);
    --primary: #3b82f6;
  }
  html[data-theme="light"] {
    --background: #f5f6f8;
    --foreground: #18181b;
    --secondary-foreground: #52525b;
    --muted: rgba(15, 23, 42, 0.06);
    --muted-foreground: #64748b;
    --border: rgba(15, 23, 42, 0.12);
    --primary: #2563eb;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden;
    background: var(--background); color: var(--foreground);
    font-family: "Segoe UI", "Microsoft YaHei UI", -apple-system, sans-serif;
  }
  .host-shell {
    display: flex; width: 100%; height: 100%; overflow: hidden;
  }
  .left-sidebar {
    flex: 0 0 240px; width: 240px; height: 100%;
    border-right: 1px solid var(--border);
    background: color-mix(in srgb, var(--background) 92%, #000 8%);
    display: flex; flex-direction: column; padding: 12px 10px; gap: 6px;
  }
  html[data-theme="light"] .left-sidebar {
    background: #eef0f4;
  }
  .left-nav-brand {
    font-size: 13px; font-weight: 600; padding: 4px 8px 10px; color: var(--foreground);
    border-bottom: 1px solid var(--border); margin-bottom: 4px;
  }
  .left-nav-item {
    font-size: 12px; padding: 7px 9px; border-radius: 7px; color: var(--muted-foreground);
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .left-nav-item.active {
    background: color-mix(in srgb, var(--primary) 16%, transparent);
    color: var(--foreground); font-weight: 600;
  }
  .main-stage {
    flex: 1 1 auto; min-width: 0; height: 100%;
    display: flex; flex-direction: column; position: relative; overflow: hidden;
  }
  /* 44px 固定宿主会话标题栏 */
  [data-testid="conversation-header"] {
    flex: 0 0 44px; height: 44px; width: 100%;
    display: flex; align-items: center; justify-content: space-between;
    padding: 0 14px; gap: 10px;
    border-bottom: 1px solid var(--border);
    background: var(--background);
    position: relative; z-index: 35;
  }
  .conv-header-title {
    font-size: 13px; font-weight: 600; color: var(--foreground);
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .conv-header-right {
    display: inline-flex; align-items: center; gap: 6px; flex: 0 0 auto;
  }
  .host-hdr-btn {
    height: 26px; padding: 0 9px; border-radius: 6px;
    border: 1px solid var(--border); background: var(--muted); color: var(--foreground);
    font-size: 11.5px; cursor: pointer;
  }
  /* 原生会话区 */
  [data-testid="conversation-view"] {
    flex: 1 1 auto; min-height: 0; width: 100%;
    display: flex; flex-direction: column; position: relative; overflow: hidden;
    background: var(--background);
  }
  #conv-messages {
    flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 16px 24px 24px;
    display: flex; flex-direction: column; gap: 14px;
  }
  .chat-msg {
    padding: 12px 14px; border-radius: 10px; border: 1px solid var(--border);
    background: color-mix(in srgb, var(--foreground) 3%, var(--background));
    font-size: 13px; line-height: 1.55;
  }
  .chat-msg strong { display: block; margin-bottom: 4px; font-size: 12px; color: var(--muted-foreground); }
  .surface-composer {
    flex: 0 0 auto; margin: 0 20px 14px; padding: 10px 12px;
    border: 1px solid var(--border); border-radius: 12px;
    background: color-mix(in srgb, var(--foreground) 3%, var(--background));
    font-size: 12.5px; color: var(--muted-foreground);
  }
  /* 右侧辅助栏（用于模拟 620px 窄分屏与 920px/600px 临界断点） */
  #host-right-aux {
    flex: 0 0 0px; width: 0px; height: 100%; overflow: hidden;
    border-left: 1px solid var(--border);
    background: color-mix(in srgb, var(--background) 96%, #000 4%);
    display: none; flex-direction: column;
  }
  #host-right-aux.open {
    display: flex;
  }
  .aux-mock-head {
    height: 44px; flex: 0 0 44px; display: flex; align-items: center; padding: 0 12px;
    border-bottom: 1px solid var(--border); font-size: 12px; font-weight: 600;
  }
  .aux-mock-body {
    flex: 1 1 auto; padding: 14px; font-size: 12px; color: var(--muted-foreground);
  }
</style>
</head>
<body>
<div class="host-shell">
  <div class="left-sidebar" role="navigation" aria-label="Sessions">
    <div class="left-nav-brand">Antigravity</div>
    <div class="left-nav-item active" data-session-id="${cid}">提取图片复印件并打印</div>
    <div class="left-nav-item" data-session-id="other-1">排查上下文窗口趋势波动</div>
    <div class="left-nav-item" data-session-id="other-2">导出 v1.0.32 回归报告</div>
  </div>

  <div class="main-stage" id="main-stage">
    <div data-testid="conversation-header" class="conv-header">
      <div class="conv-header-title">提取图片复印件并打印</div>
      <div class="conv-header-right shrink-0">
        <button type="button" class="host-hdr-btn">⋮</button>
        <button type="button" class="host-hdr-btn">打开 IDE</button>
      </div>
    </div>

    <div data-testid="conversation-view" data-focused="true" data-cascade-id="${cid}">
      <div id="conv-messages" data-testid="autoscroll-viewport"></div>
      <div class="surface-composer" data-testid="composer">Ask anything... (原生对话输入区)</div>
    </div>
  </div>

  <aside id="host-right-aux" data-side-panel-open="false">
    <div class="aux-mock-head">辅助预览 / 终端</div>
    <div class="aux-mock-body">右侧原生辅助栏展开态，用于挤压左侧主会话宽度至 620px / 920px / 600px 临界断点。</div>
  </aside>
</div>

<script>
  window.__APP_CONFIG__ = { csrfToken: 'v1032-browser-test' };
  window.__MOCK_DATA = ${serialized};
  window.__ACTIVE_DATASET = 'rich';

  // 填充充足原生聊天消息以便验证 scrollTop 原位保留
  (function seedChat() {
    const box = document.getElementById('conv-messages');
    let html = '';
    for (let i = 1; i <= 18; i++) {
      html += '<div class="chat-msg"><strong>消息 #' + i + '</strong>原生对话内容段落 ' + i + '：验证进入完整工作台后底层对话完全隐藏零露底，切回对话后滚动位置原位保留。</div>';
    }
    box.innerHTML = html;
  })();

  window.__setAuxSidebarWidth = function(px) {
    const aux = document.getElementById('host-right-aux');
    if (!px || px <= 0) {
      aux.classList.remove('open');
      aux.setAttribute('data-side-panel-open', 'false');
      aux.style.flexBasis = '0px';
      aux.style.width = '0px';
    } else {
      aux.classList.add('open');
      aux.setAttribute('data-side-panel-open', 'true');
      aux.style.flexBasis = px + 'px';
      aux.style.width = px + 'px';
    }
  };

  window.__setDataset = function(mode) {
    window.__ACTIVE_DATASET = mode === 'single' ? 'single' : 'rich';
  };

  window.__setHostTheme = function(theme) {
    const light = theme === 'light';
    document.documentElement.setAttribute('data-theme', light ? 'light' : 'dark');
    document.documentElement.classList.toggle('dark', !light);
    document.documentElement.classList.toggle('light', light);
    document.documentElement.style.colorScheme = light ? 'light' : 'dark';
    window.__persistedSettings.themeMode = light ? 'light' : 'dark';
    window.__persistedSettings.uiPreferences.themeMode = light ? 'light' : 'dark';
  };

  try { window.history.replaceState({}, '', '/c/${cid}'); } catch { }
  try {
    localStorage.setItem('ag_dock_position', 'flow');
    localStorage.setItem('ag_panel_dock_mode', 'popover');
    localStorage.setItem('ag_display_mode', 'full');
    localStorage.setItem('ag_session_four_views_enabled', 'true');
    localStorage.setItem('ag_panel_language', 'zh-CN');
  } catch { }

  window.__persistedSettings = {
    ok: true,
    dockPosition: 'flow',
    panelDockMode: 'popover',
    displayMode: 'full',
    themeMode: 'dark',
    sessionFourViewsEnabled: true,
    uiPreferences: {
      panelLanguage: 'zh-CN',
      themeMode: 'dark',
      dockPosition: 'flow',
      panelDockMode: 'popover',
      displayMode: 'full',
      sessionFourViewsEnabled: true
    }
  };

  window.contextMeterAPI = {
    getRuntimeInfo: async () => ({ ok: true, backendVersion: '1.0.32', backendSource: 'electron-ipc', hostSupportsRestart: true }),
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
      data: JSON.parse(JSON.stringify(window.__ACTIVE_DATASET === 'single' ? window.__MOCK_DATA.singleScan : window.__MOCK_DATA.richScan))
    }),
    getSessionTimeline: async () => ({
      ok: true,
      data: {
        cascadeId: window.__ACTIVE_DATASET === 'single' ? window.__MOCK_DATA.singleCid : window.__MOCK_DATA.cid,
        revision: window.__ACTIVE_DATASET === 'single' ? 99 : 40,
        turns: JSON.parse(JSON.stringify(window.__ACTIVE_DATASET === 'single' ? window.__MOCK_DATA.singleTurns : window.__MOCK_DATA.richTurns)),
        contextFromDb: JSON.parse(JSON.stringify(window.__ACTIVE_DATASET === 'single' ? window.__MOCK_DATA.singleContextFromDb : window.__MOCK_DATA.richContextFromDb)),
        commandExecutions: JSON.parse(JSON.stringify(window.__ACTIVE_DATASET === 'single' ? window.__MOCK_DATA.singleScan.commands : window.__MOCK_DATA.richScan.commands)),
        fileActivities: JSON.parse(JSON.stringify(window.__ACTIVE_DATASET === 'single' ? window.__MOCK_DATA.singleScan.files : window.__MOCK_DATA.richScan.files))
      }
    }),
    getTokenHistory: async () => ({ ok: true, loading: false, summary: { grandTotalTokens: 4820000 }, dailyMap: {}, dailyModelMap: {} }),
    getQuota: async () => ({ ok: true, snapshot: null })
  };
</script>
<script src="/meter-core.js"></script>
<script src="/meter-renderer.js"></script>
</body>
</html>`;
}

async function waitForJson(url, timeoutMs = 12000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch { }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error(`Timeout waiting for ${url}`);
}

test('1. 纯函数防抽搐不变量: computeOverviewRequiredMinH 单调不增与 600/920/1200 全断点 ±16px 迟滞保护', () => {
  assert.equal(typeof fspMod.computeOverviewRequiredMinH, 'function');
  assert.equal(typeof fspMod.resolveGrid24WidthBand, 'function');

  // 单调不增校验（严禁 920px 处从 204 反跳到 220）
  let prev = Infinity;
  for (let w = 320; w <= 1600; w += 1) {
    const h = fspMod.computeOverviewRequiredMinH(w);
    assert.ok(h <= prev, `width=${w} 时 minH=${h} 不得高于 width=${w - 1} 的 ${prev}`);
    prev = h;
  }
  assert.ok(
    fspMod.computeOverviewRequiredMinH(920) <= fspMod.computeOverviewRequiredMinH(919),
    '920px 临界断点处所需最小高度严禁反单调暴涨'
  );

  // 1120px 单双排迟滞保护（默认展示高度已提升以防首开 01 概览卡内容裁切）
  assert.equal(fspMod.computeOverviewRequiredMinH(1130, { prevOvTwoRow: true }), 258, '原双排态在 1120+10px 保持双排');
  assert.equal(fspMod.computeOverviewRequiredMinH(1110, { prevOvTwoRow: false }), 254, '原单排态在 1120-10px 保持单排');

  // 600 / 920 / 1200 断点 ±16px 迟滞保护
  assert.equal(fspMod.resolveGrid24WidthBand(610, 'narrow'), 'narrow', '600px 断点右移 10px 保持 narrow');
  assert.equal(fspMod.resolveGrid24WidthBand(590, 'mid'), 'mid', '600px 断点左移 10px 保持 mid');
  assert.equal(fspMod.resolveGrid24WidthBand(930, 'mid'), 'mid', '920px 断点右移 10px 保持 mid');
  assert.equal(fspMod.resolveGrid24WidthBand(910, 'wide'), 'wide', '920px 断点左移 10px 保持 wide');
  assert.equal(fspMod.resolveGrid24WidthBand(1210, 'wide'), 'wide', '1200px 断点右移 10px 保持 wide');
  assert.equal(fspMod.resolveGrid24WidthBand(1190, 'full'), 'full', '1200px 断点左移 10px 保持 full');
});

test('2. 真实无头 Chromium 全场景逐点点击验收: 四界面 studio 零遮挡零露底双向秒切、三档临界宽度零抽搐、620px 抽屉遮罩零腰斩与 1R 单标签', async (t) => {
  const browserPath = findBrowserExecutable();
  if (!browserPath) {
    t.skip('未检测到本机 Chrome/Edge，跳过真实 Chromium 浏览器验收');
    return;
  }

  const mockData = buildMockSessions();
  const html = buildMockHostHtml(mockData);
  const screenshotDir = process.env.AG_V1032_SCREENSHOT_DIR ? path.resolve(process.env.AG_V1032_SCREENSHOT_DIR) : '';

  const server = http.createServer((req, res) => {
    const reqPath = String(req.url || '/').split('?')[0];
    if (reqPath === '/meter-core.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(CORE_CODE);
      return;
    }
    if (reqPath === '/meter-renderer.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(RENDERER_CODE);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1032-fsp-browser-'));

  const child = spawn(browserPath, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--window-size=1440,900',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    `http://127.0.0.1:${port}/c/${mockData.cid}`
  ], { stdio: ['ignore', 'ignore', 'pipe'] });

  let cdp = null;
  const cleanup = async () => {
    try { await cdp?.send('Browser.close', {}, 2000); } catch { }
    try { cdp?.close(); } catch { }
    try { child.stderr?.destroy?.(); } catch { }
    try { child.kill('SIGKILL'); } catch { }
    try { child.unref?.(); } catch { }
    await new Promise((r) => setTimeout(r, 150));
    try { server.closeAllConnections?.(); server.close(); } catch { }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  };

  try {
    const wsEndpoint = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('DevToolsActivePort timeout')), 12000);
      let buf = '';
      child.stderr.on('data', (c) => {
        buf += c.toString('utf8');
        const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) { clearTimeout(timer); resolve(m[1]); }
      });
      child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`Browser exited ${code}: ${buf}`)); });
    });
    const listUrl = wsEndpoint.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '/json/list');
    const targets = await waitForJson(listUrl, 10000);
    const pageTarget = targets.find((x) => x.type === 'page') || targets[0];
    assert.ok(pageTarget && pageTarget.webSocketDebuggerUrl, '必须找到无头 Chromium 测试页 CDP 目标');

    cdp = new MiniCdp(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: screenshotDir ? 2 : 1,
      mobile: false
    });
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/c/${mockData.cid}` });

    // 等待渲染器、四界面条与首轮数据挂载就绪
    let bootOk = false;
    let lastBootDiag = null;
    const bootDeadline = Date.now() + 14000;
    while (Date.now() < bootDeadline) {
      try {
        const diag = await cdp.eval(`(() => {
          const api = window.__AGContextMeter;
          if (api && typeof api.setSessionFourViewsEnabled === 'function') {
            try { api.setSessionFourViewsEnabled(true, { persist: false }); } catch {}
          }
          const host = document.getElementById('ag-context-meter');
          const tabs = document.querySelector('[data-om-session-tabs="true"]');
          const studioBtn = tabs?.querySelector('.om-st-tab[data-om-tab="studio"]');
          const tabsRect = tabs ? tabs.getBoundingClientRect() : null;
          return {
            readyState: document.readyState,
            hasApi: Boolean(api),
            hasHost: Boolean(host),
            hasShadow: Boolean(host?.shadowRoot),
            hasTabs: Boolean(tabs),
            hasStudioBtn: Boolean(studioBtn),
            tabsW: tabsRect ? Math.round(tabsRect.width) : 0,
            ok: Boolean(document.readyState === 'complete' && host?.shadowRoot && studioBtn && api && tabsRect && tabsRect.width > 80)
          };
        })()`);
        lastBootDiag = diag;
        if (diag?.ok) { bootOk = true; break; }
      } catch (e) { lastBootDiag = { evalErr: String(e?.message || e) }; }
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.equal(bootOk, true, `插件渲染器与四界面条必须成功挂载 (diag=${JSON.stringify(lastBootDiag)}, exceptions=${JSON.stringify(cdp.exceptions)})`);

    // 通过内置测试入口注入 40 条请求会话数据，确保所有卡片、趋势图、请求明细均有高保真真实数据
    await cdp.eval(`(async () => {
      const api = window.__AGContextMeter;
      const d = window.__MOCK_DATA;
      api.setComposerStateForTest({
        route: d.cid,
        scan: {
          found: true,
          conversation: d.cid,
          cascadeId: d.cid,
          groups: d.richScan.groups,
          session: d.richScan,
          requests: d.richScan.requests,
          files: d.richScan.files,
          commands: d.richScan.commands
        },
        sessionCalls: d.richScan.requests,
        sessionTimeline: {
          cascadeId: d.cid,
          revision: 40,
          turns: d.richTurns,
          contextFromDb: d.richContextFromDb,
          commandExecutions: d.richScan.commands,
          fileActivities: d.richScan.files
        },
        allTurns: d.richTurns
      });
      await new Promise(r => setTimeout(r, 240));
    })()`);

    // 先把原生对话滚到 scrollTop = 260，并记录进入 studio 前的四界面条位置与标题栏位置
    const beforeStudio = await cdp.eval(`(() => {
      const msg = document.getElementById('conv-messages');
      msg.scrollTop = 260;
      const hdr = document.querySelector('[data-testid="conversation-header"]').getBoundingClientRect();
      const conv = document.querySelector('[data-testid="conversation-view"]').getBoundingClientRect();
      const bar = document.querySelector('[data-om-session-tabs="true"]').getBoundingClientRect();
      return {
        scrollTop: Math.round(msg.scrollTop),
        hdrTop: Math.round(hdr.top),
        hdrBottom: Math.round(hdr.bottom),
        convTop: Math.round(conv.top),
        convBottom: Math.round(conv.bottom),
        barTop: Math.round(bar.top),
        barBottom: Math.round(bar.bottom)
      };
    })()`);
    assert.equal(beforeStudio.scrollTop, 260, '初始原生对话滚动位置应为 260');
    assert.ok(beforeStudio.barTop >= beforeStudio.hdrBottom - 1, `进入 studio 前四界面条应在宿主标题栏下方: barTop=${beforeStudio.barTop}, hdrBottom=${beforeStudio.hdrBottom}`);

    // ==================== 场景 1: 点击四界面条「完整工作台」====================
    await cdp.eval(`(async () => {
      document.querySelector('.om-st-tab[data-om-tab="studio"]').click();
      await new Promise(r => setTimeout(r, 620));
    })()`);

    const studioGeom = await cdp.eval(`(() => {
      const host = document.getElementById('ag-context-meter');
      const sr = host.shadowRoot;
      const panel = sr.getElementById('panel');
      const hdrRect = document.querySelector('[data-testid="conversation-header"]').getBoundingClientRect();
      const conv = document.querySelector('[data-testid="conversation-view"]');
      const convRect = conv.getBoundingClientRect();
      const barEl = document.querySelector('[data-om-session-tabs="true"]');
      const barRect = barEl.getBoundingClientRect();
      const studioBtn = barEl.querySelector('.om-st-tab[data-om-tab="studio"]');
      const hostRect = host.getBoundingClientRect();
      const handoffBtn = sr.querySelector('[data-fsp-act="copyhandoff"]');
      const handoffRect = handoffBtn ? handoffBtn.getBoundingClientRect() : null;
      const pageActions = sr.getElementById('dock-page-actions');
      const pageBackBtn = sr.getElementById('btn-dock-page-back');
      const verEl = sr.getElementById('v');
      const reqDistBars = sr.querySelectorAll('[data-fsp-id="request-cost"] td.dist .db, [data-fsp-id="request-cost"] td.fsp-v .fsp-bar');
      const firstDistCell = sr.querySelector('[data-fsp-id="request-cost"] td.dist, [data-fsp-id="request-cost"] td.fsp-v');
      const panelCs = getComputedStyle(panel);
      return {
        studioActiveAttr: studioBtn?.getAttribute('data-active'),
        studioAriaSelected: studioBtn?.getAttribute('aria-selected'),
        dockAttr: host.getAttribute('data-dock'),
        panelHidden: panel.hidden,
        scrollbarGutter: panelCs.scrollbarGutter || '',
        versionText: verEl ? String(verEl.textContent || '').trim() : '',
        pageActionsDisplay: pageActions ? getComputedStyle(pageActions).display : 'none',
        pageActionsHeight: pageActions ? Math.round(pageActions.getBoundingClientRect().height) : 0,
        pageBackDisplay: pageBackBtn ? getComputedStyle(pageBackBtn).display : 'none',
        pageBackHeight: pageBackBtn ? Math.round(pageBackBtn.getBoundingClientRect().height) : 0,
        reqDistBarCount: reqDistBars.length,
        reqDistCellW: firstDistCell ? Math.round(firstDistCell.getBoundingClientRect().width) : 0,
        hdrBottom: Math.round(hdrRect.bottom),
        barTop: Math.round(barRect.top),
        barBottom: Math.round(barRect.bottom),
        hostTop: Math.round(hostRect.top),
        hostBottom: Math.round(hostRect.bottom),
        hostLeft: Math.round(hostRect.left),
        hostWidth: Math.round(hostRect.width),
        convLeft: Math.round(convRect.left),
        convWidth: Math.round(convRect.width),
        convBottom: Math.round(convRect.bottom),
        convHiddenAttr: conv.getAttribute('data-om-session-chat-hidden'),
        convInert: conv.hasAttribute('inert'),
        overlapWithHeaderPx: Math.max(0, Math.round(hdrRect.bottom - hostRect.top)),
        handoffTop: handoffRect ? Math.round(handoffRect.top) : -1,
        handoffHeight: handoffRect ? Math.round(handoffRect.height) : 0
      };
    })()`);

    assert.equal(studioGeom.studioActiveAttr, 'true', '完整工作台页签必须高亮 data-active="true"');
    assert.equal(studioGeom.studioAriaSelected, 'true', '完整工作台页签必须 aria-selected="true"');
    assert.equal(studioGeom.panelHidden, false, '完整工作台 #panel 必须可见');
    const pkgVersion = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
    assert.equal(studioGeom.versionText, pkgVersion, `顶栏版本号必须显示为 ${pkgVersion}，实测="${studioGeom.versionText}"`);
    assert.equal(studioGeom.pageActionsDisplay, 'none', '四界面横条可见时 #dock-page-actions 必须彻底隐藏');
    assert.equal(studioGeom.pageActionsHeight, 0, '四界面横条可见时 #dock-page-actions 占位高度必须为 0px');
    assert.equal(studioGeom.pageBackDisplay, 'none', '四界面横条可见时 #btn-dock-page-back 必须彻底隐藏');
    assert.equal(studioGeom.pageBackHeight, 0, '四界面横条可见时 #btn-dock-page-back 占位高度必须为 0px');
    assert.ok(studioGeom.reqDistBarCount >= 5, `宽屏全景请求明细「耗时占比」列必须真实渲染进度条，实测=${studioGeom.reqDistBarCount}`);
    assert.ok(studioGeom.reqDistCellW >= 80 && studioGeom.reqDistCellW <= 165, `「耗时占比」列宽应紧凑无 220px 空白断带，实测=${studioGeom.reqDistCellW}px`);
    assert.ok(Math.abs(studioGeom.barTop - beforeStudio.barTop) <= 1, `点击完整工作台后四界面条位移必须为 0px: before=${beforeStudio.barTop}, after=${studioGeom.barTop}`);
    assert.equal(studioGeom.overlapWithHeaderPx, 0, `完整工作台与 44px 宿主标题栏重叠面积必须为 0px，实测=${studioGeom.overlapWithHeaderPx}px`);
    assert.ok(studioGeom.hostTop >= studioGeom.barBottom - 1, `完整工作台顶边(${studioGeom.hostTop}) 必须 >= 四界面条底边(${studioGeom.barBottom})`);
    assert.ok(Math.abs(studioGeom.hostBottom - studioGeom.convBottom) <= 2, `完整工作台底边(${studioGeom.hostBottom}) 必须贴齐会话底边(${studioGeom.convBottom})`);
    assert.equal(studioGeom.convHiddenAttr, 'true', '底层原生对话必须标记 data-om-session-chat-hidden="true" 零露底');
    assert.equal(studioGeom.convInert, true, '底层原生对话必须标记 inert');
    assert.ok(studioGeom.handoffTop >= studioGeom.barBottom - 1 && studioGeom.handoffHeight >= 20, `第一排“复制交接词”按钮必须 100% 完整可见不被削头: top=${studioGeom.handoffTop}, h=${studioGeom.handoffHeight}, barBottom=${studioGeom.barBottom}`);
    assert.ok(studioGeom.scrollbarGutter.includes('stable'), `#panel 必须设置 scrollbar-gutter: stable，实测="${studioGeom.scrollbarGutter}"`);

    if (screenshotDir) {
      await cdp.screenshotTo(path.join(screenshotDir, '01-宽屏完整工作台-全景预设-顶栏零遮挡四界面条置顶对齐.png'));
    }

    // ==================== 场景 2: 宽屏 + 920px + 600px 三档宽度逐一点击预设 0 抽搐 ====================
    const presets = ['panorama', 'triad', 'debug', 'cost_perf'];

    // 2a. 宽屏核心三视图先测一屏稳定无假滚动条、趋势主图 40 根柱饱满非空、12 格副文案零截断与零重复行并截 02
    const triadWideCheck = await cdp.eval(`(async () => {
      const host = document.getElementById('ag-context-meter');
      const sr = host.shadowRoot;
      const panel = sr.getElementById('panel');
      const api = window.__AGContextMeter;
      const beforeRo = api.getFullSessionPanelStateForTest?.()?.roTriggeredLayoutCount || 0;
      const btn = sr.querySelector('#fsp-pbar button[data-fsp-preset="triad"]');
      btn.click();
      await new Promise(r => setTimeout(r, 620));
      const afterRo = api.getFullSessionPanelStateForTest?.()?.roTriggeredLayoutCount || 0;
      const trendCv = sr.querySelector('canvas[data-fsp-v="trend"]');
      const catPills = Array.from(sr.querySelectorAll('[data-fsp-id="trend-pulse"] .fsp-catpill'));
      const nonZeroCatPills = catPills.filter((p) => {
        const b = p.querySelector('b');
        const txt = String(b?.textContent || '').trim();
        return txt && txt !== '0' && txt !== '0.0K';
      }).length;
      const truncatedKpis = [];
      let ttftDuplicateP95 = false;
      const ovCells = Array.from(sr.querySelectorAll('[data-fsp-id="overview-kpi"] .fsp-k > div'));
      ovCells.forEach((cell, idx) => {
        const lines = Array.from(cell.querySelectorAll('span, em'));
        for (const ln of lines) {
          if (ln.scrollWidth > ln.clientWidth + 1) {
            truncatedKpis.push({ idx, tag: ln.tagName, text: ln.textContent, scrollW: ln.scrollWidth, clientW: ln.clientWidth });
          }
        }
        if (idx === 8) {
          const spans = Array.from(cell.querySelectorAll('span')).map((x) => String(x.textContent || ''));
          const emTxt = String(cell.querySelector('em')?.textContent || '');
          const p95Lines = [...spans, emTxt].filter((t) => /P95/i.test(t));
          if (p95Lines.length > 1) ttftDuplicateP95 = true;
        }
      });
      const try3BtnInTriad = Boolean(sr.querySelector('#fsp-guide [data-fsp-act="try3"]'));
      return {
        roDelta: afterRo - beforeRo,
        scrollH: panel.scrollHeight,
        clientH: panel.clientHeight,
        overflowDelta: panel.scrollHeight - panel.clientHeight,
        activePreset: sr.getElementById('fsp-root').getAttribute('data-fsp-active-preset'),
        trendBarStats: trendCv?._trendBarStats || null,
        catPillCount: catPills.length,
        nonZeroCatPills,
        truncatedKpis,
        ttftDuplicateP95,
        try3BtnInTriad
      };
    })()`);
    assert.equal(triadWideCheck.activePreset, 'triad', '必须成功切到核心三视图预设');
    assert.ok(triadWideCheck.roDelta <= 3, `宽屏切换核心三视图 RO 布局次数必须有界收敛 <= 3，实测=${triadWideCheck.roDelta}`);
    assert.ok(triadWideCheck.overflowDelta <= 2, `核心三视图下严禁出现多余假滚动条: scrollH=${triadWideCheck.scrollH}, clientH=${triadWideCheck.clientH}`);
    assert.ok(triadWideCheck.trendBarStats && triadWideCheck.trendBarStats.totalBars >= 40 && triadWideCheck.trendBarStats.nonZeroBars === triadWideCheck.trendBarStats.totalBars && triadWideCheck.trendBarStats.growComplete, `上下文趋势主图 R1~R40 必须 100% 饱满渲染且动画收敛: ${JSON.stringify(triadWideCheck.trendBarStats)}`);
    assert.ok(triadWideCheck.nonZeroCatPills >= 6, `上下文趋势图例必须显示真实非 0 分类数值，实测 nonZero=${triadWideCheck.nonZeroCatPills}/${triadWideCheck.catPillCount}`);
    assert.equal(triadWideCheck.ttftDuplicateP95, false, '首字延迟 P50 格严禁连续出现重复 P95 行');
    assert.deepEqual(triadWideCheck.truncatedKpis, [], `常规宽屏 12 格 KPI 副文案必须 0 残词截断，实测截断=${JSON.stringify(triadWideCheck.truncatedKpis)}`);
    assert.equal(triadWideCheck.try3BtnInTriad, false, '已在核心三视图预设时，引导条严禁再渲染“试试核心三视图”按钮');

    if (screenshotDir) {
      await cdp.screenshotTo(path.join(screenshotDir, '02-宽屏完整工作台-核心三视图预设-一屏稳定零抽搐.png'));
    }

    // 2b. 三种宽度（1440 全宽主区 1200px、临界 920px 主区、临界 600px 主区）下依次切换 4 个预设，验证全 0 抽搐
    const widthPlans = [
      { name: 'wide-1200', auxW: 0 },
      { name: 'critical-920', auxW: 280 }, // 1440 - 240 - 280 = 920px
      { name: 'critical-600', auxW: 600 }  // 1440 - 240 - 600 = 600px
    ];
    for (const wp of widthPlans) {
      await cdp.eval(`(async () => {
        window.__setAuxSidebarWidth(${wp.auxW});
        window.dispatchEvent(new Event('resize'));
        await new Promise(r => setTimeout(r, 260));
      })()`);
      for (const pid of presets) {
        const res = await cdp.eval(`(async () => {
          const sr = document.getElementById('ag-context-meter').shadowRoot;
          const api = window.__AGContextMeter;
          const beforeRo = api.getFullSessionPanelStateForTest?.()?.roTriggeredLayoutCount || 0;
          const btn = sr.querySelector('#fsp-pbar button[data-fsp-preset="${pid}"]');
          btn.click();
          await new Promise(r => setTimeout(r, 100));
          const midSt = api.getFullSessionPanelStateForTest?.() || {};
          await new Promise(r => setTimeout(r, 360));
          const endSt = api.getFullSessionPanelStateForTest?.() || {};
          return {
            roDelta: (endSt.roTriggeredLayoutCount || 0) - beforeRo,
            roSteadyDelta: (endSt.roTriggeredLayoutCount || 0) - (midSt.roTriggeredLayoutCount || 0),
            seqSteadyDelta: (endSt.layoutSeq || 0) - (midSt.layoutSeq || 0),
            stageW: Math.round(sr.getElementById('fsp-stage').getBoundingClientRect().width)
          };
        })()`);
        assert.ok(res.roDelta <= 3, `[${wp.name} stageW=${res.stageW}] 切换预设 ${pid} 460ms 内 RO 重排次数必须 <= 3（0 抽搐），实测=${res.roDelta}`);
        assert.ok(res.roSteadyDelta === 0, `[${wp.name} stageW=${res.stageW}] 切换预设 ${pid} 静默观察期 360ms 内 RO 重排必须完全静止 (0)，实测=${res.roSteadyDelta}`);
        assert.ok(res.seqSteadyDelta <= 2, `[${wp.name}] 切换预设 ${pid} 静默观察期 360ms 内布局总增量必须 <= 2（完全收敛），实测=${res.seqSteadyDelta}`);
      }
    }

    // ==================== 场景 3: 620px 窄分屏下打开详情抽屉（遮罩层级清晰零腰斩 + 卡片零纵向裁切） ====================
    // 1440 - 240 - 580 = 620px 精确分屏窄态
    const narrowCheck = await cdp.eval(`(async () => {
      window.__setAuxSidebarWidth(580);
      window.dispatchEvent(new Event('resize'));
      await new Promise(r => setTimeout(r, 260));
      const sr = document.getElementById('ag-context-meter').shadowRoot;
      sr.querySelector('#fsp-pbar button[data-fsp-preset="panorama"]').click();
      await new Promise(r => setTimeout(r, 280));

      // 检查会话就绪卡片内部无主数值硬裁切
      const ovCard = sr.querySelector('[data-fsp-id="overview-kpi"]');
      const ovRect = ovCard ? ovCard.getBoundingClientRect() : null;
      let ovClippedCells = 0;
      if (ovCard && ovRect) {
        for (const cell of ovCard.querySelectorAll('.fsp-k > div')) {
          const cr = cell.getBoundingClientRect();
          const bEl = cell.querySelector('b');
          if (bEl && bEl.getBoundingClientRect().bottom > cr.bottom + 1.5) ovClippedCells++;
        }
      }

      // 点击请求明细首行打开详情抽屉
      const reqRow = sr.querySelector('[data-fsp-id="request-cost"] tbody tr[data-fsp-f]');
      reqRow.click();
      await new Promise(r => setTimeout(r, 260));

      const rootEl = sr.getElementById('fsp-root');
      const dr = sr.getElementById('fsp-drawer');
      const bd = sr.getElementById('fsp-drawer-backdrop');
      const rootW = Math.round(rootEl.getBoundingClientRect().width);
      const drRect = dr.getBoundingClientRect();
      const rootRect = rootEl.getBoundingClientRect();
      const drW = Math.round(drRect.width);
      const bdCs = getComputedStyle(bd);
      const backBtn = dr.querySelector('.fsp-dh .fsp-dback');
      return {
        rootW,
        drOn: dr.classList.contains('fsp-on'),
        drFloat: dr.classList.contains('fsp-float'),
        drSheet: dr.classList.contains('fsp-sheet'),
        drW,
        drLeftOffset: Math.round(drRect.left - rootRect.left),
        drRatio: Number((drW / Math.max(1, rootW)).toFixed(3)),
        hasSheetBackBtn: Boolean(backBtn),
        bdOn: bd.classList.contains('fsp-on'),
        bdOpacity: bdCs.opacity,
        bdBackdropFilter: bdCs.backdropFilter || bdCs.webkitBackdropFilter || '',
        bdPointerEvents: bdCs.pointerEvents,
        ovClippedCells
      };
    })()`);

    assert.ok(Math.abs(narrowCheck.rootW - 620) <= 6, `分屏窄态主区宽度应约 620px，实测=${narrowCheck.rootW}`);
    assert.equal(narrowCheck.drOn, true, '点击请求行后详情抽屉必须打开');
    assert.equal(narrowCheck.drSheet, true, 'hostW < 720 窄分屏下详情抽屉必须升级为紧凑全幅 Sheet (fsp-sheet)');
    assert.ok(narrowCheck.drLeftOffset >= 8 && narrowCheck.drLeftOffset <= 14 && narrowCheck.drW >= narrowCheck.rootW - 26, `620px 窄态全幅 Sheet 抽屉必须四周留 10px 精致边距覆盖舞台零左缘切字: leftOffset=${narrowCheck.drLeftOffset}, drW=${narrowCheck.drW}, rootW=${narrowCheck.rootW}`);
    assert.equal(narrowCheck.hasSheetBackBtn, true, '窄屏全幅 Sheet 头部最左侧必须提供醒目 ← 返回按钮');
    assert.equal(narrowCheck.bdOn, true, 'Sheet 抽屉必须同步激活毛玻璃背板遮罩');
    assert.equal(narrowCheck.bdOpacity, '1', '背板遮罩必须可见 opacity=1');
    assert.equal(narrowCheck.bdBackdropFilter, 'none', `背板遮罩已剥离重型 backdrop-filter 以稳帧，实测="${narrowCheck.bdBackdropFilter}"`);
    assert.equal(narrowCheck.bdPointerEvents, 'auto', '背板遮罩必须可点击关闭');
    assert.equal(narrowCheck.ovClippedCells, 0, '会话就绪 KPI 卡片主数值严禁被底边硬裁切');

    if (screenshotDir) {
      await cdp.screenshotTo(path.join(screenshotDir, '03-分屏窄态620px-打开详情抽屉-遮罩层级清晰零腰斩.png'));
    }

    // 验证点击背板遮罩关闭抽屉 + 再次打开按 Esc 只关抽屉不误关工作台 + 780px 中屏浮层 blur(6px) + 620px 下 Token 与费用卡片无硬裁切
    const drawerDismissCheck = await cdp.eval(`(async () => {
      const sr = document.getElementById('ag-context-meter').shadowRoot;
      const dr = sr.getElementById('fsp-drawer');
      const bd = sr.getElementById('fsp-drawer-backdrop');
      const panel = sr.getElementById('panel');
      bd.click();
      await new Promise(r => setTimeout(r, 140));
      const closedByBackdrop = !dr.classList.contains('fsp-on') && !bd.classList.contains('fsp-on');

      // 再点另一条请求行（R39）重开抽屉并验证 ← 返回按钮关闭，再打开后验证 Esc 关闭（保留 R39 在 chain 中用于紧接着的跨会话清空验证）
      const reqRows = sr.querySelectorAll('[data-fsp-id="request-cost"] tbody tr[data-fsp-f]');
      (reqRows[1] || reqRows[0]).click();
      await new Promise(r => setTimeout(r, 180));
      const reopened = dr.classList.contains('fsp-on');
      const backBtn = dr.querySelector('.fsp-dh .fsp-dback');
      backBtn?.click();
      await new Promise(r => setTimeout(r, 140));
      const closedByBackBtn = !dr.classList.contains('fsp-on') && !panel.hidden;

      // 测 780px 中屏浮层抽屉（720 <= hostW < 1080）：fsp-float + blur(6px)
      window.__setAuxSidebarWidth(420); // 1440 - 240 - 420 = 780px
      window.dispatchEvent(new Event('resize'));
      await new Promise(r => setTimeout(r, 240));
      const reqRowsMid = sr.querySelectorAll('[data-fsp-id="request-cost"] tbody tr[data-fsp-f]');
      (reqRowsMid[2] || reqRowsMid[0]).click();
      await new Promise(r => setTimeout(r, 200));
      const midFloatOk = dr.classList.contains('fsp-float') && !dr.classList.contains('fsp-sheet');
      const midBlur = getComputedStyle(bd).backdropFilter || getComputedStyle(bd).webkitBackdropFilter || '';
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 180));
      const closedByEsc = !dr.classList.contains('fsp-on') && !panel.hidden;

      // 切回 620px 窄态切换「成本与耗时」展开 Token 与费用卡片，核验紧凑双标签切换或可滚内部容器
      window.__setAuxSidebarWidth(580);
      window.dispatchEvent(new Event('resize'));
      await new Promise(r => setTimeout(r, 200));
      sr.querySelector('#fsp-pbar button[data-fsp-preset="cost_perf"]').click();
      await new Promise(r => setTimeout(r, 220));
      const tokCard = sr.querySelector('[data-fsp-id="token-breakdown"]');
      const tokBd = tokCard?.querySelector('.tb, .fsp-bd');
      const tokTabsCount = tokCard ? tokCard.querySelectorAll('.fsp-tabs button, .seg button, .chips button').length : 0;
      const tokBdOverflowY = tokBd ? getComputedStyle(tokBd).overflowY : '';
      return { closedByBackdrop, reopened, closedByBackBtn, midFloatOk, midBlur, closedByEsc, tokTabsCount, tokBdOverflowY };
    })()`);
    assert.equal(drawerDismissCheck.closedByBackdrop, true, '点击半透明背板遮罩必须一键关闭详情抽屉');
    assert.equal(drawerDismissCheck.reopened, true, '再次点击请求行必须重新打开详情抽屉');
    assert.equal(drawerDismissCheck.closedByBackBtn, true, '点击窄屏 Sheet 头部 ← 返回按钮必须关闭抽屉且保持工作台打开');
    assert.equal(drawerDismissCheck.midFloatOk, true, '780px 中屏浮层抽屉必须启用 fsp-float');
    assert.equal(drawerDismissCheck.midBlur, 'none', `中屏浮层抽屉背板已剥离重型 backdrop-filter 以稳帧，实测="${drawerDismissCheck.midBlur}"`);
    assert.equal(drawerDismissCheck.closedByEsc, true, '按 Esc 必须优先关闭详情抽屉且保持完整工作台打开');
    assert.ok(drawerDismissCheck.tokTabsCount >= 2 || drawerDismissCheck.tokBdOverflowY === 'auto', `620px 窄态下 Token 与费用卡片必须启用双标签切换或内部滚动保护: tabs=${drawerDismissCheck.tokTabsCount}, overflowY=${drawerDismissCheck.tokBdOverflowY}`);

    // ==================== 场景 4: 跨会话脏筛选自动清空 + 单请求会话 1R 趋势主副图 X 轴对齐 + 顶栏协调性 ====================
    const singleReqCheck = await cdp.eval(`(async () => {
      window.__setAuxSidebarWidth(0);
      window.dispatchEvent(new Event('resize'));
      await new Promise(r => setTimeout(r, 200));
      const sr = document.getElementById('ag-context-meter').shadowRoot;
      const api = window.__AGContextMeter;
      const d = window.__MOCK_DATA;

      // 先在 40R 会话里真实制造脏筛选（点击请求 R39 + 填入搜索词），再切换到全新的 1R 会话 singleCid
      sr.querySelector('#fsp-pbar button[data-fsp-preset="triad"]').click();
      await new Promise(r => setTimeout(r, 240));
      const r39Row = sr.querySelector('[data-fsp-id="request-cost"] tbody tr[data-fsp-f="req:39"]');
      r39Row?.click();
      await new Promise(r => setTimeout(r, 160));
      const preSwitchSt = api.getFullSessionPanelStateForTest?.() || {};
      const preSwitchChainLen = Array.isArray(preSwitchSt.chain) ? preSwitchSt.chain.length : 0;

      // 切换至全新的 1R 单请求会话 singleCid（同步更新宿主 DOM cascadeId 与路由，真实还原会话切换）
      window.__setDataset('single');
      const convEl = document.querySelector('[data-testid="conversation-view"]');
      if (convEl) convEl.setAttribute('data-cascade-id', d.singleCid);
      try { window.history.replaceState({}, '', '/c/' + d.singleCid); } catch { }
      api.setComposerStateForTest({
        route: d.singleCid,
        scan: {
          found: true,
          conversation: d.singleCid,
          cascadeId: d.singleCid,
          groups: d.singleScan.groups,
          session: d.singleScan,
          requests: d.singleScan.requests,
          files: d.singleScan.files,
          commands: d.singleScan.commands
        },
        sessionCalls: d.singleScan.requests,
        sessionTimeline: {
          cascadeId: d.singleCid,
          revision: 99,
          turns: d.singleTurns,
          contextFromDb: d.singleContextFromDb,
          commandExecutions: d.singleScan.commands,
          fileActivities: d.singleScan.files
        },
        allTurns: d.singleTurns
      });
      api.renderSessionBentoSectionsForTest?.();
      await new Promise(r => setTimeout(r, 180));
      if (sr.getElementById('panel')?.hidden) {
        document.querySelector('.om-st-tab[data-om-tab="studio"]')?.click();
        await new Promise(r => setTimeout(r, 220));
      }
      sr.querySelector('#fsp-pbar button[data-fsp-preset="triad"]')?.click();
      await new Promise(r => setTimeout(r, 640));

      const trendCv = sr.querySelector('canvas[data-fsp-v="trend"]');
      const pulseCv = sr.querySelector('canvas[data-fsp-v="reqpulse"]');
      const pbarBtns = Array.from(sr.querySelectorAll('#fsp-pbar button'));
      const fspSt = api.getFullSessionPanelStateForTest?.() || {};
      const ovText = String(sr.querySelector('[data-fsp-id="overview-kpi"]')?.textContent || '');
      const btnStyles = pbarBtns.map((b) => {
        const cs = getComputedStyle(b);
        const r = b.getBoundingClientRect();
        return { radius: cs.borderRadius, h: Math.round(r.height), w: Math.round(r.width) };
      });
      return {
        preSwitchChainLen,
        trendLabels: trendCv?._trendAxisLabels || null,
        singleReqGeom: trendCv?._singleReqGeom || null,
        pulseSummary: pulseCv?._pulseGeom?.singleSummary || null,
        staleChainLen: Array.isArray(fspSt.chain) ? fspSt.chain.length : -1,
        winScopeNull: fspSt.winScope == null,
        drawerOpen: Boolean(fspSt.drawerOpen),
        ovHasZeroLinkedPoison: ovText.includes('已联动 0 请求') || ovText.includes('无费率'),
        btnCount: btnStyles.length,
        btnStyles,
        allRadiusUnified: btnStyles.length > 0 && btnStyles.every((x) => x.radius === '7px' || x.radius === '6px') && new Set(btnStyles.map((x) => x.radius)).size === 1,
        allHeightUnified: btnStyles.length > 0 && btnStyles.every((x) => x.h >= 22 && x.h <= 25) && new Set(btnStyles.map((x) => x.h)).size === 1
      };
    })()`);
    assert.ok(singleReqCheck.preSwitchChainLen >= 1, '切换会话前应先成功挂上 40R 会话的 R39 筛选以真实复现跨会话场景');
    assert.equal(singleReqCheck.staleChainLen, 0, '切入 1R 新会话后必须自动彻底清空前会话 R39 脏筛选');
    assert.equal(singleReqCheck.winScopeNull, true, '切入新会话后 winScope 必须自动清空');
    assert.equal(singleReqCheck.drawerOpen, false, '切入新会话后旧会话详情抽屉必须自动关闭');
    assert.equal(singleReqCheck.ovHasZeroLinkedPoison, false, '1R 会话总览卡严禁被旧筛选毒化成「已联动 0 请求 / 无费率」');
    assert.deepEqual(singleReqCheck.trendLabels, ['R1'], `单请求 1R 趋势图横轴严禁双 R1，必须仅 ['R1']，实测=${JSON.stringify(singleReqCheck.trendLabels)}`);
    assert.ok(
      singleReqCheck.singleReqGeom
      && singleReqCheck.singleReqGeom.mainCenterX === singleReqCheck.singleReqGeom.ttftCenterX
      && singleReqCheck.singleReqGeom.mainCenterX === singleReqCheck.singleReqGeom.outCenterX
      && singleReqCheck.singleReqGeom.mainCenterX === singleReqCheck.singleReqGeom.labelCenterX
      && Math.abs(singleReqCheck.singleReqGeom.dotX - singleReqCheck.singleReqGeom.mainCenterX) <= 0.5,
      `单请求 1R 趋势主图绿点/主柱与下方迷你柱/标签 X 中心必须严格对齐: ${JSON.stringify(singleReqCheck.singleReqGeom)}`
    );
    assert.ok(singleReqCheck.pulseSummary && singleReqCheck.pulseSummary.includes('R1'), `单请求 1R 请求明细迷你图必须渲染导轨数值摘要，实测=${singleReqCheck.pulseSummary}`);
    assert.equal(singleReqCheck.allRadiusUnified, true, `预设顶栏所有按钮必须保持统一 6px/7px 圆角，实测=${JSON.stringify(singleReqCheck.btnStyles)}`);
    assert.equal(singleReqCheck.allHeightUnified, true, `预设顶栏所有按钮必须保持统一 22px~24px 高度，实测=${JSON.stringify(singleReqCheck.btnStyles)}`);

    if (screenshotDir) {
      await cdp.screenshotTo(path.join(screenshotDir, '04-单请求会话1R-趋势与明细优雅空态单标签.png'));
    }

    // ==================== 场景 5: 从完整工作台依次点击 时间线 -> 请求流谱 -> 上下文解剖 -> 对话（零卡死零残留） ====================
    await cdp.eval(`(async () => {
      window.__setDataset('rich');
      const convEl = document.querySelector('[data-testid="conversation-view"]');
      const d = window.__MOCK_DATA;
      if (convEl) convEl.setAttribute('data-cascade-id', d.cid);
      try { window.history.replaceState({}, '', '/c/' + d.cid); } catch { }
      const api = window.__AGContextMeter;
      api.setComposerStateForTest({
        route: d.cid,
        scan: {
          found: true,
          conversation: d.cid,
          cascadeId: d.cid,
          groups: d.richScan.groups,
          session: d.richScan,
          requests: d.richScan.requests,
          files: d.richScan.files,
          commands: d.richScan.commands
        },
        sessionCalls: d.richScan.requests,
        sessionTimeline: {
          cascadeId: d.cid,
          revision: 41,
          turns: d.richTurns,
          contextFromDb: d.richContextFromDb,
          commandExecutions: d.richScan.commands,
          fileActivities: d.richScan.files
        },
        allTurns: d.richTurns
      });
      api.renderSessionBentoSectionsForTest?.();
      await new Promise(r => setTimeout(r, 260));
    })()`);

    // 切到时间线 (trace)
    const traceState = await cdp.eval(`(async () => {
      document.querySelector('.om-st-tab[data-om-tab="trace"]').click();
      await new Promise(r => setTimeout(r, 260));
      const sr = document.getElementById('ag-context-meter').shadowRoot;
      const panel = sr.getElementById('panel');
      const stage = document.querySelector('[data-om-session-views-stage="true"]');
      const tracePane = document.querySelector('[data-om-session-view="trace"]');
      const stageRect = stage.getBoundingClientRect();
      const barRect = document.querySelector('[data-om-session-tabs="true"]').getBoundingClientRect();
      return {
        panelHidden: panel.hidden,
        traceActive: document.querySelector('.om-st-tab[data-om-tab="trace"]').getAttribute('data-active'),
        studioActive: document.querySelector('.om-st-tab[data-om-tab="studio"]').getAttribute('data-active'),
        stageHidden: stage.hidden,
        tracePaneHidden: tracePane.hidden,
        stageTop: Math.round(stageRect.top),
        stageH: Math.round(stageRect.height),
        barBottom: Math.round(barRect.bottom)
      };
    })()`);
    assert.equal(traceState.panelHidden, true, '从完整工作台点击时间线后，完整工作台 #panel 必须立即隐藏退出');
    assert.equal(traceState.traceActive, 'true', '时间线页签必须高亮');
    assert.equal(traceState.studioActive, 'false', '完整工作台页签必须取消高亮');
    assert.equal(traceState.stageHidden, false, '四界面舞台必须显示');
    assert.equal(traceState.tracePaneHidden, false, '时间线容器必须可见');
    assert.ok(traceState.stageTop >= traceState.barBottom - 1 && traceState.stageH > 300, '时间线舞台必须占满四界面条正下方区域');

    if (screenshotDir) {
      await cdp.screenshotTo(path.join(screenshotDir, '05-从完整工作台秒切到时间线视图-零残留零卡死.png'));
    }

    // 依次点击 请求流谱 -> 上下文解剖 -> 再次进入完整工作台 -> 切回对话
    const roundTrip = await cdp.eval(`(async () => {
      const steps = [];
      for (const tab of ['stream', 'context', 'studio', 'chat']) {
        document.querySelector('.om-st-tab[data-om-tab="' + tab + '"]').click();
        await new Promise(r => setTimeout(r, 220));
        const host = document.getElementById('ag-context-meter');
        const panel = host.shadowRoot.getElementById('panel');
        const conv = document.querySelector('[data-testid="conversation-view"]');
        const msg = document.getElementById('conv-messages');
        const stage = document.querySelector('[data-om-session-views-stage="true"]');
        steps.push({
          tab,
          activeAttr: document.querySelector('.om-st-tab[data-om-tab="' + tab + '"]').getAttribute('data-active'),
          panelHidden: panel.hidden,
          stageHidden: stage.hidden,
          convHiddenAttr: conv.getAttribute('data-om-session-chat-hidden'),
          convInert: conv.hasAttribute('inert'),
          scrollTop: Math.round(msg.scrollTop),
          panelDockAttr: host.getAttribute('data-panel-dock-mode')
        });
      }
      return steps;
    })()`);

    assert.equal(roundTrip[0].tab, 'stream');
    assert.equal(roundTrip[0].activeAttr, 'true');
    assert.equal(roundTrip[0].panelHidden, true);
    assert.equal(roundTrip[0].stageHidden, false);

    assert.equal(roundTrip[1].tab, 'context');
    assert.equal(roundTrip[1].activeAttr, 'true');
    assert.equal(roundTrip[1].panelHidden, true);
    assert.equal(roundTrip[1].stageHidden, false);

    assert.equal(roundTrip[2].tab, 'studio');
    assert.equal(roundTrip[2].activeAttr, 'true');
    assert.equal(roundTrip[2].panelHidden, false, '再次切入完整工作台必须秒开可见');

    assert.equal(roundTrip[3].tab, 'chat');
    assert.equal(roundTrip[3].activeAttr, 'true');
    assert.equal(roundTrip[3].panelHidden, true, '切回对话后完整工作台必须关闭');
    assert.equal(roundTrip[3].stageHidden, true, '切回对话后四界面舞台必须隐藏');
    assert.equal(roundTrip[3].convHiddenAttr, null, '切回对话后原生 conversation-view 必须完全恢复可见');
    assert.equal(roundTrip[3].convInert, false, '切回对话后原生 conversation-view 必须移除 inert');
    assert.equal(roundTrip[3].scrollTop, 260, `切回对话后原生聊天 scrollTop 必须原位保留为 260，实测=${roundTrip[3].scrollTop}`);
    assert.equal(roundTrip[3].panelDockAttr, 'popover', '退出完整工作台后必须恢复用户原有 popover 停靠偏好');

    // ==================== 场景 6: 浅色主题完整工作台核心三视图协调性 ====================
    const lightCheck = await cdp.eval(`(async () => {
      window.__setHostTheme('light');
      window.__AGContextMeter.setThemeModeForTest?.('light');
      const host = document.getElementById('ag-context-meter');
      const tabsEl = document.querySelector('[data-om-session-tabs="true"]');
      tabsEl?.setAttribute('data-theme', 'light');
      document.querySelector('.om-st-tab[data-om-tab="studio"]').click();
      await new Promise(r => setTimeout(r, 280));
      const sr = host.shadowRoot;
      sr.querySelector('#fsp-pbar button[data-fsp-preset="triad"]').click();
      await new Promise(r => setTimeout(r, 640));
      const hdrRect = document.querySelector('[data-testid="conversation-header"]').getBoundingClientRect();
      const hostRect = host.getBoundingClientRect();
      const trendCv = sr.querySelector('canvas[data-fsp-v="trend"]');
      return {
        theme: host.getAttribute('data-theme'),
        overlapPx: Math.max(0, Math.round(hdrRect.bottom - hostRect.top)),
        preset: sr.getElementById('fsp-root').getAttribute('data-fsp-active-preset'),
        trendBarStats: trendCv?._trendBarStats || null
      };
    })()`);
    assert.equal(lightCheck.theme, 'light');
    assert.equal(lightCheck.overlapPx, 0, '浅色主题下完整工作台同样必须与标题栏 0px 重叠');
    assert.equal(lightCheck.preset, 'triad');
    assert.ok(lightCheck.trendBarStats && lightCheck.trendBarStats.nonZeroBars === lightCheck.trendBarStats.totalBars && lightCheck.trendBarStats.growComplete, `浅色主题核心三视图趋势图 40 根柱必须全部饱满渲染: ${JSON.stringify(lightCheck.trendBarStats)}`);

    if (screenshotDir) {
      await cdp.screenshotTo(path.join(screenshotDir, '06-浅色主题完整工作台-核心三视图整体协调性.png'));
    }

    assert.equal(cdp.exceptions.length, 0, `页面全程不得出现未捕获 JS 异常: ${JSON.stringify(cdp.exceptions)}`);
    console.log('[v1032-metrics]', JSON.stringify({
      beforeStudio,
      studioGeom,
      triadWideCheck,
      narrowCheck,
      drawerDismissCheck,
      singleReqCheck,
      traceState,
      roundTrip,
      lightCheck
    }));
  } finally {
    await cleanup();
  }
});
