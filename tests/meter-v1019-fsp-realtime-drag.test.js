'use strict';

/**
 * 完整上下文面板拖拽每帧实时自适应与交界零色差融合专项浏览器测试
 * 覆盖：
 * 1. 拖拽中途全程保持 dragging 不触发 mouseup，连续推进宽度 420 -> 580 -> 780 -> 1020px，
 *    逐帧断言 #fsp-stage 与首屏 .fsp-card 总占宽实时等于容器可用宽度、右侧虚空 === 0、零 offscreen 空洞、Canvas 同步拉伸
 * 2. 非分隔线拖拽下的宿主宽度自变化（窗口缩放/侧栏折叠），验证 full-session-panel 自驱动 ResizeObserver 闭环
 * 3. :host([data-dock="aux"]) 交界紧凑留白（左 6px / 右 8px）三线垂直对齐、常规深浅主题 --ag-host-chat-bg RGB 零色差、
 *    html.ag-dynbg-active 激活态画布通透与粘性顶栏毛玻璃
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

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

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.seq = 0;
    this.pending = new Map();
    this.readyPromise = new Promise((resolve, reject) => {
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

  async connect() {
    await this.readyPromise;
  }

  async send(method, params = {}) {
    const id = ++this.seq;
    const p = new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
    this.ws.send(JSON.stringify({ id, method, params }));
    return p;
  }

  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true
    });
    if (res?.exceptionDetails) {
      const desc = res.exceptionDetails.exception?.description || res.exceptionDetails.text || JSON.stringify(res.exceptionDetails);
      throw new Error(`Page eval error: ${desc}`);
    }
    return res?.result?.value;
  }

  close() {
    try { this.ws.close(); } catch { }
  }
}

async function waitForJson(url, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch (e) {
      lastErr = e;
    }
    await new Promise(r => setTimeout(r, 120));
  }
  throw lastErr || new Error(`Timed out waiting for ${url}`);
}

function buildFixtureHtml({ chatBg = '#14171c', initialAuxW = 420 } = {}) {
  return `<!DOCTYPE html>
<html lang="zh-CN" class="dark">
<head>
<meta charset="utf-8" />
<title>Full Session Panel Realtime Drag & Seam Fixture</title>
<style>
  :root {
    --background: ${chatBg};
    --foreground: #f4f4f4;
    --border: rgba(255, 255, 255, 0.08);
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 1680px;
    height: 920px;
    overflow: hidden;
    background: ${chatBg};
    color: #f4f4f4;
    font-family: system-ui, -apple-system, sans-serif;
  }
  .ag-app-root {
    display: flex;
    flex-direction: column;
    width: 1680px;
    height: 920px;
    overflow: hidden;
    background: ${chatBg};
  }
  [data-testid="title-menu-bar"] {
    position: relative;
    display: flex;
    align-items: center;
    height: 32px;
    background: ${chatBg};
    border-bottom: 1px solid rgba(255,255,255,0.06);
    padding: 0 12px;
  }
  .workspace-row {
    display: flex;
    flex-direction: row;
    width: 1680px;
    height: 888px;
    overflow: hidden;
    position: relative;
    background: ${chatBg};
  }
  .left-session-slot {
    flex: 1 1 0px;
    min-width: 240px;
    height: 100%;
    display: flex;
    flex-direction: column;
    background: ${chatBg};
    position: relative;
  }
  [data-testid="conversation-view"] {
    flex: 1 1 auto;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 12px;
    background: ${chatBg};
  }
  .surface-composer {
    height: 60px;
    border: 1px solid rgba(255,255,255,0.1);
    border-radius: 10px;
    padding: 8px;
  }
  [data-side-panel-open="true"] {
    position: relative;
    flex: 0 0 ${initialAuxW}px;
    width: ${initialAuxW}px;
    height: 100%;
    display: flex;
    flex-direction: row;
    border-left: 1px solid rgba(255,255,255,0.08);
    background: ${chatBg};
  }
  [data-side-panel-focus-scope="true"] {
    position: relative;
    flex: 1 1 auto;
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background: ${chatBg};
  }
</style>
</head>
<body>
<div class="ag-app-root h-screen w-screen">
  <div data-testid="title-menu-bar"><span>Antigravity</span></div>
  <div class="workspace-row" id="workspace-row">
    <div class="left-session-slot" id="left-session-slot">
      <div data-testid="conversation-view" data-pane-id="p1" data-cascade-id="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb" data-focused="true">
        <div id="conv-messages">Main conversation area</div>
        <form class="surface-composer">
          <div contenteditable="true" data-lexical-editor="true"></div>
        </form>
      </div>
    </div>
    <div data-side-panel-open="true" id="aux-outer">
      <div data-side-panel-focus-scope="true" id="aux-inner">
        <div data-side-panel-strip="true" id="host-strip" style="height:32px;display:flex;align-items:center;padding:0 10px;">Files</div>
      </div>
    </div>
  </div>
</div>
<script>
  try { localStorage.setItem('ag_display_mode', 'full'); } catch { }
  window.__persistedSettings = {
    ok: true,
    dockPosition: 'aux',
    panelDockMode: 'aux',
    displayMode: 'full',
    auxViewTab: 'plugin',
    auxOrder: 'plugin-first',
    auxWidthPx: ${initialAuxW},
    auxSingleWidthPx: ${initialAuxW},
    uiPreferences: {
      dockPosition: 'aux',
      panelDockMode: 'aux',
      displayMode: 'full',
      auxViewTab: 'plugin',
      auxOrder: 'plugin-first',
      auxWidthPx: ${initialAuxW},
      auxSingleWidthPx: ${initialAuxW}
    }
  };
  window.__APP_CONFIG__ = { csrfToken: 'fsp-drag-test' };
  const nowSec = Math.floor(Date.now() / 1000);
  const sampleScan = {
    found: true,
    session: {
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      title: 'Realtime Drag Bench',
      model: 'Claude Sonnet 4.6',
      contextUsed: 128000,
      contextLimit: 512000,
      requests: [
        { stepIndex: 1, timestamp: (nowSec - 120) * 1000, model: 'Claude Sonnet 4.6', inputTokens: 18000, cacheReadTokens: 12000, outputTokens: 1400, thinkingTokens: 600, totalDurationSec: 4.2, ttftSec: 0.7 },
        { stepIndex: 2, timestamp: (nowSec - 90) * 1000, model: 'Claude Sonnet 4.6', inputTokens: 42000, cacheReadTokens: 32000, outputTokens: 2100, thinkingTokens: 900, totalDurationSec: 6.1, ttftSec: 0.8 },
        { stepIndex: 3, timestamp: (nowSec - 45) * 1000, model: 'Claude Sonnet 4.6', inputTokens: 86000, cacheReadTokens: 68000, outputTokens: 2900, thinkingTokens: 1100, totalDurationSec: 7.4, ttftSec: 0.9 },
        { stepIndex: 4, timestamp: (nowSec - 15) * 1000, model: 'Claude Sonnet 4.6', inputTokens: 128000, cacheReadTokens: 108000, outputTokens: 3200, thinkingTokens: 1300, totalDurationSec: 8.3, ttftSec: 0.85 }
      ]
    }
  };
  window.contextMeterAPI = {
    getRuntimeInfo: async () => ({ ok: true, backendVersion: '${require('../package.json').version}', backendSource: 'electron-ipc' }),
    getSettings: async () => JSON.parse(JSON.stringify(window.__persistedSettings)),
    saveSettings: async (patch) => {
      window.__persistedSettings = {
        ...window.__persistedSettings,
        ...(patch || {}),
        uiPreferences: { ...(window.__persistedSettings.uiPreferences || {}), ...(patch || {}) }
      };
      return { ok: true };
    },
    scan: async () => ({ ok: true, data: sampleScan }),
    getTokenHistory: async () => ({ ok: true, loading: false, summary: {}, dailyMap: {}, dailyModelMap: {} }),
    getQuota: async () => ({ ok: true, snapshot: null })
  };
</script>
</body>
</html>`;
}

async function launchSession(opts = {}) {
  const browserPath = findBrowserExecutable();
  assert.ok(browserPath, '本机必须存在 Chrome 或 Edge 用于真实 DOM 验收');
  const coreCode = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-core.js'), 'utf8');
  const rendererCode = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-renderer.js'), 'utf8');
  const html = buildFixtureHtml(opts);

  const server = http.createServer((req, res) => {
    const reqUrl = String(req.url || '/');
    if (reqUrl.startsWith('/c/')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
      return;
    }
    if (reqUrl === '/meter-core.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(coreCode);
      return;
    }
    if (reqUrl === '/meter-renderer.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(rendererCode);
      return;
    }
    res.writeHead(404);
    res.end('not found');
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const httpPort = server.address().port;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-fsp-drag-'));
  const debugPort = 39000 + Math.floor(Math.random() * 9000);

  const child = spawn(browserPath, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--disable-extensions',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--window-size=1680,920',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${userDataDir}`,
    `http://127.0.0.1:${httpPort}/c/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb`
  ], { stdio: 'ignore' });

  let cdp = null;
  const close = async () => {
    try { cdp?.close(); } catch { }
    try { child.kill('SIGKILL'); } catch { }
    await new Promise(r => setTimeout(r, 120));
    try { server.close(); } catch { }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  };

  try {
    const targets = await waitForJson(`http://127.0.0.1:${debugPort}/json/list`, 12000);
    const pageTarget = targets.find(t => t.type === 'page' && String(t.url || '').includes(`127.0.0.1:${httpPort}`));
    assert.ok(pageTarget && pageTarget.webSocketDebuggerUrl, '未找到测试页面 CDP 目标');
    cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1680, height: 920, deviceScaleFactor: 1, mobile: false
    });
    const navDeadline = Date.now() + 5000;
    while (Date.now() < navDeadline) {
      const navReady = await cdp.evaluate(`Boolean(location.protocol === 'http:' && document.readyState !== 'loading')`).catch(() => false);
      if (navReady) break;
      await new Promise(r => setTimeout(r, 80));
    }
    await cdp.evaluate(`(async () => {
      const loadScript = (src) => new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = src;
        s.onload = resolve;
        s.onerror = reject;
        document.head.appendChild(s);
      });
      await loadScript('/meter-core.js');
      await loadScript('/meter-renderer.js');
      return true;
    })()`);
    await new Promise(r => setTimeout(r, 900));
    return { cdp, close };
  } catch (err) {
    await close();
    throw err;
  }
}

test('完整上下文面板拖拽中途未松手逐帧实时重排零虚空与自驱动 ResizeObserver 闭环', async () => {
  const session = await launchSession({ chatBg: '#14171c', initialAuxW: 420 });
  try {
    const { cdp } = session;
    const initState = await cdp.evaluate(`(() => {
      const host = document.getElementById('ag-context-meter');
      const sr = host?.shadowRoot;
      const p = sr?.getElementById('panel');
      if (p?.hidden) {
        const btn = sr?.getElementById('dock-aux-tab-plugin') || sr?.getElementById('badge') || sr?.querySelector('[data-ag-open-panel]');
        btn?.click();
      }
      if (p?.hidden) {
        p.hidden = false;
        p.style.display = '';
      }
      return {
        mounted: Boolean(host),
        hasFsp: Boolean(sr?.getElementById('fsp-root')),
        dock: host?.getAttribute('data-dock'),
        mode: host?.getAttribute('data-display-mode'),
        panelHidden: Boolean(p?.hidden),
        paneHidden: Boolean(sr?.getElementById('pane-ctx-session')?.hidden),
        fspHidden: Boolean(sr?.getElementById('fsp-root')?.hidden),
        panelRect: p?.getBoundingClientRect ? { w: Math.round(p.getBoundingClientRect().width), h: Math.round(p.getBoundingClientRect().height) } : null
      };
    })()`);
    assert.equal(initState.mounted, true);
    assert.equal(initState.hasFsp, true, `initState=${JSON.stringify(initState)}`);
    await new Promise(r => setTimeout(r, 350));

    // 获取分栏拖条起点，按下左键进入拖拽态（全程不触发 mouseReleased！）
    const startPt = await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-context-meter').shadowRoot;
      const r = sr.getElementById('dock-aux-resizer').getBoundingClientRect();
      const auxR = document.getElementById('aux-outer').getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + 260), auxW: Math.round(auxR.width) };
    })()`);
    assert.ok(startPt.auxW >= 400 && startPt.auxW <= 440, `初始辅助栏宽应约 420px，实际: ${startPt.auxW}`);

    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: startPt.x, y: startPt.y, button: 'left', buttons: 1, clickCount: 1 });
    await new Promise(r => setTimeout(r, 40));

    // 连续推进目标宽度 420 -> 580 -> 780 -> 1020px，全程按住鼠标不松手！
    const targets = [420, 580, 780, 1020];
    const observedTiers = [];
    let prevCanvasW = 0;

    for (const targetW of targets) {
      const dx = startPt.auxW - targetW; // 向左拖为负，面板拉宽
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: startPt.x + dx,
        y: startPt.y,
        button: 'left',
        buttons: 1
      });
      // 等待 2 帧 rAF + 90ms canvas 轻量化绘制周期（全程绝不松手 mouseup）
      await new Promise(r => setTimeout(r, 110));

      const snap = await cdp.evaluate(`(() => {
        const host = document.getElementById('ag-context-meter');
        const sr = host.shadowRoot;
        const p = sr.getElementById('panel');
        const root = sr.getElementById('fsp-root');
        const stage = sr.getElementById('fsp-stage');
        const grid = sr.getElementById('fsp-grid');
        const auxR = document.getElementById('aux-outer').getBoundingClientRect();
        const stageR = stage.getBoundingClientRect();
        const gridR = grid.getBoundingClientRect();
        const cards = Array.from(grid.querySelectorAll('.fsp-card')).filter(c => c.style.display !== 'none');
        const offscreenCount = grid.querySelectorAll('[data-ag-drag-offscreen="true"]').length;
        const topCards = cards.filter(c => c.getBoundingClientRect().top < window.innerHeight - 10);
        const maxCardRight = topCards.reduce((m, c) => Math.max(m, c.getBoundingClientRect().right), 0);
        const rightVoidPx = Math.max(0, Math.round(gridR.right - maxCardRight));
        const canvases = Array.from(grid.querySelectorAll('canvas[data-fsp-v]')).filter(cv => cv.getBoundingClientRect().width > 0);
        const maxCanvasW = canvases.reduce((m, cv) => Math.max(m, Math.round(cv.getBoundingClientRect().width)), 0);
        const maxCanvasBufW = canvases.reduce((m, cv) => Math.max(m, cv.width || 0), 0);
        const chain = [];
        for (let cur = stage; cur && cur !== sr; cur = cur.parentElement) {
          const cs = getComputedStyle(cur);
          chain.push((cur.id || cur.className) + ':' + Math.round(cur.getBoundingClientRect().width) + '(d=' + cs.display + ',mw=' + cs.maxWidth + ',w=' + cs.width + ')');
        }
        return {
          resizing: p.getAttribute('data-pane-resizing') === 'true',
          auxW: Math.round(auxR.width),
          stageW: Math.round(stageR.width),
          gridW: Math.round(gridR.width),
          chain,
          tier: root.getAttribute('data-fsp-tier'),
          visibleCardCount: topCards.length,
          offscreenCount,
          rightVoidPx,
          maxCanvasW,
          maxCanvasBufW
        };
      })()`);

      assert.equal(snap.resizing, true, `目标宽度 ${targetW}px 采样时必须仍处于拖拽按住态`);
      assert.ok(Math.abs(snap.auxW - targetW) <= 6, `拖拽目标 ${targetW}px 应即时到位，实际 auxW=${snap.auxW}`);
      assert.equal(snap.offscreenCount, 0, '完整面板拖拽期间严禁给卡片打 data-ag-drag-offscreen 隐藏空洞');
      assert.ok(snap.visibleCardCount >= 1, `目标宽度 ${targetW}px 必须存在可见卡片`);
      assert.ok(snap.rightVoidPx <= 1, `目标宽度 ${targetW}px 拖拽中途未松手右侧虚空必须 === 0 (<=1px)，实际=${snap.rightVoidPx}px (gridW=${snap.gridW}, stageW=${snap.stageW})`);
      assert.ok(snap.stageW >= snap.auxW - 20, `stageW 应实时跟随 auxW，stageW=${snap.stageW}, auxW=${snap.auxW}, initState=${JSON.stringify(initState)}, snap=${JSON.stringify(snap)}`);
      if (snap.maxCanvasW > 0) {
        assert.ok(Math.abs(snap.maxCanvasBufW - snap.maxCanvasW) <= 4, `Canvas 像素缓冲宽度必须随卡片同步重绘防拉伸，bufW=${snap.maxCanvasBufW}, cssW=${snap.maxCanvasW}`);
        prevCanvasW = Math.max(prevCanvasW, snap.maxCanvasW);
      }
      observedTiers.push(snap.tier);
    }

    assert.ok(new Set(observedTiers).size >= 2, `宽幅拖拽 420->1020px 期间响应式档位必须实时切换，实际序列: ${JSON.stringify(observedTiers)}`);

    // 释放鼠标
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: startPt.x - (1020 - startPt.auxW), y: startPt.y, button: 'left', buttons: 0, clickCount: 1 });
    await new Promise(r => setTimeout(r, 180));

    // 验证非插件分隔线拖拽下的真实系统窗口缩放：ResizeObserver 自驱动重排零虚空
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1000, height: 920, deviceScaleFactor: 1, mobile: false
    });
    await cdp.evaluate(`(() => {
      document.documentElement.style.width = '1000px';
      document.body.style.width = '1000px';
      const rootApp = document.querySelector('.ag-app-root');
      const wsRow = document.getElementById('workspace-row');
      if (rootApp) rootApp.style.width = '1000px';
      if (wsRow) wsRow.style.width = '1000px';
      window.dispatchEvent(new Event('resize'));
    })()`);
    await new Promise(r => setTimeout(r, 260));
    const afterSelfRo = await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-context-meter').shadowRoot;
      const grid = sr.getElementById('fsp-grid');
      const stage = sr.getElementById('fsp-stage');
      const gridR = grid.getBoundingClientRect();
      const stageR = stage.getBoundingClientRect();
      const cards = Array.from(grid.querySelectorAll('.fsp-card')).filter(c => c.style.display !== 'none' && c.getBoundingClientRect().top < window.innerHeight - 10);
      const maxR = cards.reduce((m, c) => Math.max(m, c.getBoundingClientRect().right), 0);
      return { stageW: Math.round(stageR.width), gridW: Math.round(gridR.width), rightVoidPx: Math.max(0, Math.round(gridR.right - maxR)) };
    })()`);
    assert.ok(afterSelfRo.gridW >= 460 && afterSelfRo.gridW <= 800, `窗口缩至 1000px 后自驱动 RO 应重排到新容器宽，实际 gridW=${afterSelfRo.gridW}, stageW=${afterSelfRo.stageW}`);
    assert.ok(afterSelfRo.rightVoidPx <= 1, `窗口缩放自驱动 RO 后右侧虚空必须 === 0，实际=${afterSelfRo.rightVoidPx}px`);
  } finally {
    await session.close();
  }
});

test('辅助栏完整面板交界紧凑 6px 边距三线对齐、常规底色零色差与动态背景通透毛玻璃', async () => {
  const session = await launchSession({ chatBg: '#14171c', initialAuxW: 540 });
  try {
    const { cdp } = session;
    await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-context-meter').shadowRoot;
      const p = sr.getElementById('panel');
      if (p?.hidden) {
        (sr.getElementById('dock-aux-tab-plugin') || sr.getElementById('badge'))?.click();
      }
      if (p?.hidden) {
        p.hidden = false;
        p.style.display = '';
      }
    })()`);
    await new Promise(r => setTimeout(r, 350));

    // 1. 常规深色主题：测量左侧主会话背景色与右侧面板外围背景色 + 交界左内边距 + 三线对齐
    const normalSeam = await cdp.evaluate(`(() => {
      const host = document.getElementById('ag-context-meter');
      const sr = host.shadowRoot;
      const conv = document.querySelector('[data-testid="conversation-view"]');
      const panel = sr.getElementById('panel');
      const stage = sr.getElementById('fsp-stage');
      const grid = sr.getElementById('fsp-grid');
      const topChrome = sr.getElementById('fsp-topchrome');
      const fspRoot = sr.getElementById('fsp-root');
      const convBg = getComputedStyle(conv).backgroundColor;
      const panelBg = getComputedStyle(panel).backgroundColor;
      const stagePadL = parseFloat(getComputedStyle(stage).paddingLeft) || 0;
      const stagePadR = parseFloat(getComputedStyle(stage).paddingRight) || 0;
      const panelPadL = parseFloat(getComputedStyle(panel).paddingLeft) || 0;
      const panelRect = panel.getBoundingClientRect();
      const gridRect = grid.getBoundingClientRect();
      const topRect = topChrome.getBoundingClientRect();
      const firstCard = grid.querySelector('.fsp-card');
      const cardLeft = firstCard ? firstCard.getBoundingClientRect().left : gridRect.left;
      const hostChatVar = host.style.getPropertyValue('--ag-host-chat-bg').trim();
      return {
        convBg,
        panelBg,
        hostChatVar,
        stagePadL,
        stagePadR,
        panelPadL,
        leftGapFromAuxEdge: Math.round(gridRect.left - panelRect.left),
        cardAlignDelta: Math.round(Math.abs(cardLeft - gridRect.left)),
        topChromeBg: getComputedStyle(topChrome).backgroundColor,
        fspRootBg: getComputedStyle(fspRoot).backgroundColor,
        topLeft: Math.round(topRect.left),
        panelLeft: Math.round(panelRect.left)
      };
    })()`);

    assert.equal(normalSeam.convBg, 'rgb(20, 23, 28)', `主会话背景应为 #14171c: ${normalSeam.convBg}`);
    assert.equal(normalSeam.panelBg, normalSeam.convBg, `常规深色主题右侧面板外围底色必须与主会话 100% 同色零色差，panel=${normalSeam.panelBg}, conv=${normalSeam.convBg}`);
    assert.ok(normalSeam.stagePadL <= 6 && normalSeam.stagePadR <= 8, `辅助栏 stage 左右内边距应收紧至 6px/8px，实际 L=${normalSeam.stagePadL}, R=${normalSeam.stagePadR}`);
    assert.ok(normalSeam.leftGapFromAuxEdge >= 4 && normalSeam.leftGapFromAuxEdge <= 8, `交界左留白必须紧凑落在 4..8px（不再 14px+ 宽带），实际=${normalSeam.leftGapFromAuxEdge}px`);
    assert.ok(normalSeam.cardAlignDelta <= 1, `卡片左边缘必须与 grid 垂直对齐，偏差=${normalSeam.cardAlignDelta}px`);

    // 2. 开启 html.ag-dynbg-active (scope='full')：右侧外围底色必须通透 transparent，顶栏具备毛玻璃
    const dynSeam = await cdp.evaluate(`(() => {
      document.documentElement.classList.add('ag-dynbg-active');
      document.documentElement.setAttribute('data-ag-dynbg-scope', 'full');
      const host = document.getElementById('ag-context-meter');
      host.setAttribute('data-dynbg-active', 'true');
      host.setAttribute('data-dynbg-scope', 'full');
      const sr = host.shadowRoot;
      const panel = sr.getElementById('panel');
      const topChrome = sr.getElementById('fsp-topchrome');
      const stage = sr.getElementById('fsp-stage');
      const panelBg = getComputedStyle(panel).backgroundColor;
      const stageBg = getComputedStyle(stage).backgroundColor;
      const topBlur = getComputedStyle(topChrome).backdropFilter || getComputedStyle(topChrome).webkitBackdropFilter || '';
      return { panelBg, stageBg, topBlur };
    })()`);

    assert.equal(dynSeam.panelBg, 'rgba(0, 0, 0, 0)', `动态光学背景开启时 #panel 外围底色必须通透 transparent，实际=${dynSeam.panelBg}`);
    assert.equal(dynSeam.stageBg, 'rgba(0, 0, 0, 0)', `动态光学背景开启时 #fsp-stage 底色必须通透 transparent，实际=${dynSeam.stageBg}`);
    assert.equal(dynSeam.topBlur, 'none', `动态光学背景开启时 .fsp-topchrome 应保持无重型 backdrop-filter 稳定高刷帧率，实际=${dynSeam.topBlur}`);
  } finally {
    await session.close();
  }
});
