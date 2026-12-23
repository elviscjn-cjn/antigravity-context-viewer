'use strict';
/**
 * 工单 [PRO-1129] 专项回归测试（真 Headless Chromium 端到端实测）：
 * 1. 宿主强蓝色污染（button[aria-pressed="true"], button[data-active="true"] 等 !important 蓝底）下，
 *    #ag-overview-mode-toggle-btn 在 compact/full、dark/light 及 normal/:hover/:active/:focus/:focus-visible 全状态
 *    100% 零蓝色偏移（|B - R| <= 4），无 aria-pressed/data-active/data-state 属性，仅在双态图标间切换；
 * 2. 完整侧边栏 (560px) -> 精简概览栏 -> 完整侧边栏往返 6 次切换（含同帧 React 批处理吞掉第一次 ovToggle 点击的苛刻场景）：
 *    - full -> compact：右侧 aux 侧边栏 100% 关闭（width === 0），主对话区填满原空白零黑洞，
 *      [data-testid="overview-panel"] 100% 自动展开，#ag-compact-right-pane-root 100% 挂载在概览面板内可见；
 *    - compact -> full：overview-panel 自动收起，aux 右侧边栏直接展开挂载完整面板，零浮窗覆盖对话；
 * 3. 无 toggle-aux-sidebar 仅剩 aux 头部关闭按钮或残留空壳时，切精简仍 100% 零留白且严禁误关 overview-panel。
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { CdpClient, findBrowserExecutable, waitForPageReady, CURRENT_PKG_VERSION } = require('./host-settings-browser-fixture');

const ROOT = path.resolve(__dirname, '..');
const CORE_CODE = fs.readFileSync(path.join(ROOT, 'lib', 'meter-core.js'), 'utf8');
const RENDERER_CODE = fs.readFileSync(path.join(ROOT, 'lib', 'meter-renderer.js'), 'utf8');

function parseRgb(str) {
  const m = String(str || '').match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (!m) return null;
  return {
    r: Number(m[1]),
    g: Number(m[2]),
    b: Number(m[3]),
    a: m[4] === undefined ? 1 : Number(m[4])
  };
}

function assertZeroBlueBias(colorStr, label) {
  const rgb = parseRgb(colorStr);
  assert.ok(rgb, `${label} 必须解析出有效 rgb 颜色，实测=${colorStr}`);
  if (rgb.a === 0) return;
  assert.ok(
    Math.abs(rgb.b - rgb.r) <= 4 && Math.abs(rgb.g - rgb.r) <= 4,
    `${label} 必须 100% 零蓝色偏移（|B - R| <= 4），实测 ${colorStr}`
  );
}

async function launchBrowserPage(t, html, opts = {}) {
  const browser = findBrowserExecutable().path;
  if (!browser) {
    t.skip('No local Chromium/Chrome/Edge executable available');
    return null;
  }
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-pro1129-compact-void-'));
  t.after(() => { try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { } });

  const server = http.createServer((req, res) => {
    if (req.url === '/meter-core.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(CORE_CODE);
      return;
    }
    if (req.url === '/meter-renderer.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(RENDERER_CODE);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => {
    server.close();
    server.closeAllConnections?.();
  });

  const cid = opts.cid || '11290001-1129-4129-8129-112900000001';
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const targetUrl = `${baseUrl}/c/${cid}`;
  const winW = opts.width || 1360;
  const winH = opts.height || 860;

  const chromeEnv = { ...process.env };
  if (process.platform === 'win32' && process.env.HOMEDRIVE && process.env.HOMEPATH) {
    const sysHome = `${process.env.HOMEDRIVE}${process.env.HOMEPATH}`;
    chromeEnv.USERPROFILE = sysHome;
    chromeEnv.HOME = sysHome;
  }

  const proc = spawn(browser, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-extensions',
    '--disable-sync',
    '--remote-debugging-port=0',
    `--user-data-dir=${tmpDir}`,
    `--window-size=${winW},${winH}`,
    targetUrl
  ], { stdio: 'ignore', windowsHide: true, env: chromeEnv });

  let cdp = null;
  const closed = new Promise((resolve) => proc.once('close', resolve));
  t.after(async () => {
    if (cdp) {
      try { await Promise.race([closed, cdp.send('Browser.close').catch(() => {})]); } catch { }
      cdp.close();
    }
    if (proc.pid && proc.exitCode === null && proc.signalCode === null) proc.kill();
    proc.unref();
  });

  const deadline = Date.now() + 15000;
  while (!cdp && Date.now() < deadline) {
    await delay(75);
    try {
      const dbgPort = Number(fs.readFileSync(path.join(tmpDir, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
      if (!dbgPort) continue;
      const tabs = await (await fetch(`http://127.0.0.1:${dbgPort}/json/list`, { signal: AbortSignal.timeout(1500) })).json();
      const tab = tabs.find((entry) => entry.type === 'page' && String(entry.url || '').startsWith(baseUrl));
      if (tab) cdp = new CdpClient(tab.webSocketDebuggerUrl);
    } catch { }
  }
  if (!cdp) throw new Error('Chromium did not expose DevToolsActivePort in time');
  await cdp.connect();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: winW, height: winH, deviceScaleFactor: 1, mobile: false });
  await waitForPageReady(cdp, 'Boolean(window.__AGContextMeter && document.getElementById("ag-context-meter")?.shadowRoot)', 12000);
  return { cdp, evaluate: (expr) => cdp.evaluate(expr) };
}

function buildMockApi(cid, initSettings = {}) {
  const settingsJson = JSON.stringify({
    ok: true,
    displayMode: 'full',
    dockPosition: 'aux',
    panelDockMode: 'aux',
    themeMode: 'dark',
    uiPreferences: {
      panelLanguage: 'zh-CN',
      displayMode: 'full',
      dockPosition: 'aux',
      panelDockMode: 'aux',
      compactModeToggleGuideSeen: true,
      dualModeShowcaseV1017Seen: true,
      ...(initSettings.uiPreferences || {})
    },
    ...initSettings
  });
  return `
    (function () {
      const nowMs = Date.now();
      const cfg = ${settingsJson};
      window.__APP_CONFIG__ = { csrfToken: 'test-pro1129-token' };
      window.__AGContextMeterSettings = cfg;
      window.__AGContextMeterBootBackend = { backendVersion: '${CURRENT_PKG_VERSION}', backendSource: 'electron-ipc', pid: 11290 };
      try {
        localStorage.setItem('ag_display_mode', cfg.displayMode || 'full');
        localStorage.setItem('ag_dock_position', cfg.dockPosition || 'aux');
        localStorage.setItem('ag_panel_dock_mode', cfg.panelDockMode || 'aux');
      } catch {}
      window.contextMeterAPI = {
        getRuntimeInfo: async () => ({ ok: true, backendVersion: '${CURRENT_PKG_VERSION}', backendSource: 'electron-ipc', hostSupportsRestart: true }),
        getSettings: async () => JSON.parse(JSON.stringify(cfg)),
        saveSettings: async () => ({ ok: true }),
        scan: async () => ({
          ok: true,
          data: {
            found: true,
            cascadeId: '${cid}',
            title: 'PRO-1129 完整切精简零留白测试',
            model: 'gemini-4-neon-high',
            contextUsed: 72000,
            contextLimit: 256000,
            inputTokens: 72000,
            outputTokens: 3200,
            cacheReadTokens: 45000,
            turns: 4,
            steps: 10
          }
        }),
        getLatestContext: async () => ({
          ok: true,
          data: {
            cascadeId: '${cid}',
            title: 'PRO-1129 完整切精简零留白测试',
            model: 'gemini-4-neon-high',
            actual: 72000,
            budget: 256000,
            percent: 28.1,
            inputTokens: 72000,
            outputTokens: 3200,
            cacheReadTokens: 45000,
            ts: nowMs - 1000
          }
        }),
        getSessionTimeline: async () => ({
          ok: true,
          data: {
            cascadeId: '${cid}',
            revision: 2,
            calls: [
              { callId: 'c1', n: 1, stepIndex: 1, model: 'gemini-4-neon-high', ts: nowMs - 10000, inputTokens: 36000, outputTokens: 1200, cacheReadTokens: 20000, durationMs: 1100, ttftMs: 220 },
              { callId: 'c2', n: 2, stepIndex: 2, model: 'gemini-4-neon-high', ts: nowMs - 1000, inputTokens: 72000, outputTokens: 2000, cacheReadTokens: 45000, durationMs: 1350, ttftMs: 250 }
            ],
            turns: [
              { turnKey: 't1', turnIndex: 1, stepIndex: 1, timestampMs: nowMs - 10000, model: 'gemini-4-neon-high', inputTokens: 36000, outputTokens: 1200, cacheReadTokens: 20000, contextLimit: 256000 },
              { turnKey: 't2', turnIndex: 2, stepIndex: 2, timestampMs: nowMs - 1000, model: 'gemini-4-neon-high', inputTokens: 72000, outputTokens: 2000, cacheReadTokens: 45000, contextLimit: 256000 }
            ],
            contextFromDb: { groups: [] }
          }
        }),
        getTokenHistory: async () => ({ ok: true, data: { totalTokens: 75200, entries: [], summary: {} } }),
        getQuota: async () => ({
          ok: true,
          data: {
            accountEmail: 'zero-blue@example.com',
            windows: [
              { windowKey: '5h', label: '5h', remainingPct: 88, resetAtMs: nowMs + 3600000 },
              { windowKey: '7d', label: '7d', remainingPct: 94, resetAtMs: nowMs + 86400000 }
            ]
          }
        }),
        getAccountsOverview: async () => ({ ok: true, accounts: [], autoSwitch: { enabled: false }, autoSwitchStatus: { state: 'disabled' } }),
        customModels: async () => ({ ok: true, enabled: true, providers: [], brandMeta: [] }),
        getUnlockStatus: async () => ({ ok: true, supported: false }),
        getPricingConfig: async () => ({ ok: true, pricing: {} }),
        getUsageAnalytics: async () => ({ ok: true, totals: {}, daily: [] }),
        onUpdate: () => () => {}
      };
    })();
  `;
}

test('1. 模拟宿主强蓝色污染环境：#ag-overview-mode-toggle-btn 在 compact/full 与 :hover/:active/:focus 下 100% 零蓝色偏移且无 aria-pressed/data-active', { timeout: 60000 }, async (t) => {
  const cid = '11290001-1129-4129-8129-112900000101';
  const html = `<!doctype html>
<html lang="zh-CN" data-theme="dark">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #18181b; color: #f4f4f6; font-family: system-ui, sans-serif; overflow: hidden; }
  header { display: flex; align-items: center; justify-content: space-between; height: 40px; padding: 0 12px; border-bottom: 1px solid rgba(255,255,255,0.1); }
  #workspace-row { display: flex; width: 100%; height: calc(100% - 40px); }
  #chat-pane { flex: 1 1 auto; padding: 16px; }
  /* 模拟宿主 Antigravity 客户端对顶栏按钮施加的强蓝色全局样式污染 */
  button[aria-pressed="true"],
  button[data-active="true"],
  button[data-state="on"] {
    background-color: rgb(37, 99, 235) !important;
    color: rgb(96, 165, 250) !important;
    border: 1px solid rgb(59, 130, 246) !important;
    box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.45) !important;
  }
  header button:hover,
  header button:active,
  header button:focus,
  header button:focus-visible {
    background-color: rgba(37, 99, 235, 0.35);
    color: rgb(96, 165, 250);
    outline: 2px solid rgb(59, 130, 246);
    box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.5);
  }
</style>
</head>
<body>
  <header data-testid="conversation-header">
    <span>强蓝底污染免疫测试</span>
    <div id="topbar-actions" class="shrink-0" style="display:flex;align-items:center;gap:4px;">
      <button id="btn-native-overview" type="button" data-testid="toggle-overview-panel" aria-label="切换概览面板" aria-pressed="false">⊞</button>
    </div>
  </header>
  <div id="workspace-row">
    <main id="chat-pane" data-testid="conversation-view" data-cascade-id="${cid}">主对话区</main>
  </div>
  <script>${buildMockApi(cid, { displayMode: 'full', dockPosition: 'aux', panelDockMode: 'aux' })}</script>
  <script src="/meter-core.js"></script>
  <script src="/meter-renderer.js"></script>
</body>
</html>`;

  const page = await launchBrowserPage(t, html, { cid });
  if (!page) return;

  await page.evaluate(`(async () => {
    const api = window.__AGContextMeter;
    api.syncOverviewModeToggleForTest();
    await new Promise((r) => setTimeout(r, 80));
  })()`);

  const resolveBtnNodeId = async () => {
    const docRoot = await page.cdp.send('DOM.getDocument', { depth: -1 });
    const btnNode = await page.cdp.send('DOM.querySelector', {
      nodeId: docRoot.root.nodeId,
      selector: '#ag-overview-mode-toggle-btn'
    });
    assert.ok(btnNode.nodeId > 0, '#ag-overview-mode-toggle-btn 必须已挂载');
    return btnNode.nodeId;
  };
  await resolveBtnNodeId();

  const pseudoStates = [
    { name: 'normal', forced: [] },
    { name: 'hover', forced: ['hover'] },
    { name: 'active', forced: ['active'] },
    { name: 'focus', forced: ['focus'] },
    { name: 'focus-visible', forced: ['focus', 'focus-visible'] }
  ];

  const snapshots = [];
  for (const theme of ['dark', 'light']) {
    for (const mode of ['compact', 'full']) {
      // 模拟宿主或旧逻辑尝试注入 aria-pressed/data-active/data-state 后同步清理
      await page.evaluate(`(() => {
        const api = window.__AGContextMeter;
        const btn = document.getElementById('ag-overview-mode-toggle-btn');
        btn.setAttribute('aria-pressed', 'true');
        btn.setAttribute('data-active', 'true');
        btn.setAttribute('data-state', 'on');
        document.documentElement.setAttribute('data-theme', '${theme}');
        api.setTheme('${theme}');
        api.setDisplayMode('${mode}', { persist: false });
        api.syncOverviewModeToggleForTest();
        btn.setAttribute('data-theme', '${theme}');
      })()`);

      const currentBtnNodeId = await resolveBtnNodeId();
      for (const ps of pseudoStates) {
        await page.cdp.send('CSS.forcePseudoState', {
          nodeId: currentBtnNodeId,
          forcedPseudoClasses: ps.forced
        });
        await delay(170);
        const snap = await page.evaluate(`(() => {
          const btn = document.getElementById('ag-overview-mode-toggle-btn');
          const cs = getComputedStyle(btn);
          const svg = btn.querySelector('svg');
          const svgCs = svg ? getComputedStyle(svg) : null;
          return {
            ariaPressed: btn.getAttribute('aria-pressed'),
            dataActive: btn.getAttribute('data-active'),
            dataState: btn.getAttribute('data-state'),
            dataModeIcon: btn.getAttribute('data-mode-icon'),
            bg: cs.backgroundColor,
            color: cs.color,
            borderRadius: cs.borderRadius,
            transform: cs.transform,
            svgColor: svgCs ? svgCs.color : '',
            borderTopWidth: cs.borderTopWidth,
            boxShadow: cs.boxShadow,
            outlineStyle: cs.outlineStyle,
            rectCount: svg ? svg.querySelectorAll('rect').length : 0,
            pathCount: svg ? svg.querySelectorAll('path').length : 0
          };
        })()`);
        snapshots.push({ key: `${theme}+${mode}+${ps.name}`, mode, pseudo: ps.name, ...snap });
      }
      await page.cdp.send('CSS.forcePseudoState', { nodeId: currentBtnNodeId, forcedPseudoClasses: [] });
    }
  }

  for (const row of snapshots) {
    assert.equal(row.ariaPressed, null, `${row.key} 严禁存在 aria-pressed 属性`);
    assert.equal(row.dataActive, null, `${row.key} 严禁存在 data-active 属性`);
    assert.equal(row.dataState, null, `${row.key} 严禁存在 data-state 属性`);
    assert.equal(row.dataModeIcon, row.mode, `${row.key} data-mode-icon 必须匹配 ${row.mode}`);
    assertZeroBlueBias(row.bg, `${row.key} backgroundColor`);
    assertZeroBlueBias(row.color, `${row.key} color`);
    assertZeroBlueBias(row.svgColor, `${row.key} svg color`);
    assert.equal(row.borderTopWidth, '0px', `${row.key} 不得有边框`);
    assert.equal(row.boxShadow, 'none', `${row.key} 不得有阴影/光圈`);
    assert.equal(row.outlineStyle, 'none', `${row.key} 不得有蓝框 outline`);
    assert.equal(row.borderRadius, '9999px', `${row.key} 必须为正圆 9999px`);
    const bgRgb = parseRgb(row.bg);
    if (row.pseudo === 'hover' || row.pseudo === 'active') {
      assert.ok(bgRgb && bgRgb.a > 0, `${row.key} 悬浮/按压态必须具备中性正圆底圈，实测 ${row.bg}`);
    } else {
      assert.ok(bgRgb && bgRgb.a === 0, `${row.key} 常态/焦点态背景必须 100% 透明，实测 ${row.bg}`);
    }
    if (row.pseudo === 'active') {
      assert.match(String(row.transform || ''), /matrix\(0\.88,\s*0,\s*0,\s*0\.88,\s*0,\s*0\)/, `${row.key} 按压态必须具备 scale(0.88) 物理下沉，实测 ${row.transform}`);
    }
    if (row.mode === 'compact') {
      assert.equal(row.rectCount, 1, `${row.key} 精简态图标应为 1 个外框 rect`);
      assert.ok(row.pathCount >= 2, `${row.key} 精简态图标应含右侧栏分割线与纹理 path`);
    } else {
      assert.equal(row.rectCount, 4, `${row.key} 完整态图标应为 2x2 共 4 个卡片 rect`);
      assert.equal(row.pathCount, 0, `${row.key} 完整态图标不含额外 path`);
    }
  }

  // 点击只在两套图标间切换并立刻 blur
  const clickCheck = await page.evaluate(`(() => {
    const btn = document.getElementById('ag-overview-mode-toggle-btn');
    const before = btn.getAttribute('data-mode-icon');
    btn.focus();
    btn.click();
    const after1 = btn.getAttribute('data-mode-icon');
    const stillFocused1 = document.activeElement === btn;
    btn.click();
    const after2 = btn.getAttribute('data-mode-icon');
    return { before, after1, after2, stillFocused1 };
  })()`);
  assert.notEqual(clickCheck.before, clickCheck.after1, '点击必须切换图标');
  assert.equal(clickCheck.before, clickCheck.after2, '再点一次必须切回原图标');
  assert.equal(clickCheck.stillFocused1, false, '点击后必须立刻 blur 释放焦点');
});

test('2. 真 Chromium 完整侧边栏(560px) -> 精简概览栏 -> 完整侧边栏往返 6 次零留白测试（含同帧吞点击复原与双按钮触发）', { timeout: 60000 }, async (t) => {
  const cid = '11290002-1129-4129-8129-112900000202';
  const html = `<!doctype html>
<html lang="zh-CN" data-theme="dark">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #18181b; color: #ececef; font-family: system-ui, sans-serif; }
  #app-shell { display: flex; flex-direction: column; width: 100vw; height: 100vh; }
  #chat-titlebar { display: flex; align-items: center; justify-content: space-between; height: 40px; padding: 0 12px; border-bottom: 1px solid rgba(255,255,255,0.1); flex: 0 0 40px; }
  #workspace-row { display: flex; flex-direction: row; flex: 1 1 auto; min-height: 0; width: 100%; overflow: hidden; }
  #chat-pane { flex: 1 1 auto; min-width: 240px; padding: 16px; }
  #overview-pane { display: none; flex-direction: column; flex: 0 0 320px; width: 320px; height: 100%; border-left: 1px solid rgba(255,255,255,0.12); overflow-y: auto; }
  #overview-pane.is-open { display: flex; }
  #native-aux-panel { display: flex; flex: 0 0 560px; width: 560px; height: 100%; border-left: 1px solid rgba(255,255,255,0.12); background: #141417; }
  #native-aux-panel[data-side-panel-open="false"] { display: none; width: 0; flex: 0 0 0; }
  [data-side-panel-focus-scope="true"] { display: flex; flex-direction: column; width: 100%; height: 100%; min-width: 0; }
  [data-side-panel-strip="true"] { display: flex; align-items: center; gap: 6px; height: 34px; flex: 0 0 34px; padding: 0 8px; border-bottom: 1px solid rgba(255,255,255,0.1); }
  [data-side-panel-body="true"] { position: relative; flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
</style>
</head>
<body>
  <div id="app-shell">
    <header id="chat-titlebar" data-testid="conversation-header">
      <span>PRO-1129 6 轮往返零留白测试</span>
      <div class="shrink-0" style="display:flex;align-items:center;gap:6px;">
        <button id="btn-toggle-aux" type="button" data-testid="toggle-aux-sidebar" aria-expanded="true" aria-label="Toggle Side Panel">◧</button>
        <button id="btn-native-overview" type="button" data-testid="toggle-overview-panel" aria-label="切换概览面板" aria-pressed="false">⊞</button>
      </div>
    </header>
    <div id="workspace-row" data-testid="workspace-row">
      <main id="chat-pane" data-testid="conversation-view" data-cascade-id="${cid}">主对话面板内容区</main>
      <aside id="overview-pane" data-testid="overview-panel" hidden>
        <div id="overview-scroll" class="overflow-y-auto" style="flex:1;overflow-y:auto;">
          <div style="padding:10px;">任务概览</div>
        </div>
      </aside>
      <aside id="native-aux-panel" data-side-panel-open="true" style="width:560px;flex:0 0 560px;">
        <div data-side-panel-focus-scope="true">
          <div data-side-panel-strip="true" data-active-tab-id="browser-1">
            <button class="agy-aux-tab" type="button" data-tab-id="browser-1">New Tab</button>
            <button type="button" data-testid="side-panel-new-tab-button">+</button>
          </div>
          <div data-side-panel-body="true">
            <div id="empty-tab-placeholder">Empty native tab</div>
          </div>
        </div>
      </aside>
    </div>
  </div>
  <script>
    window.__hostStats = {
      auxCloseClicks: 0,
      auxOpenClicks: 0,
      ovSwallowedClicks: 0,
      ovAcceptedClicks: 0,
      lastAuxToggleTick: -1,
      tickSeq: 0
    };
    const auxBtn = document.getElementById('btn-toggle-aux');
    const ovBtn = document.getElementById('btn-native-overview');
    const auxPane = document.getElementById('native-aux-panel');
    const ovPane = document.getElementById('overview-pane');

    auxBtn.addEventListener('click', () => {
      window.__hostStats.tickSeq += 1;
      const myTick = window.__hostStats.tickSeq;
      window.__hostStats.lastAuxToggleTick = myTick;
      const currentlyOpen = auxPane.getAttribute('data-side-panel-open') === 'true';
      if (currentlyOpen) {
        window.__hostStats.auxCloseClicks += 1;
        auxBtn.setAttribute('aria-expanded', 'false');
        auxPane.setAttribute('data-side-panel-open', 'false');
        auxPane.hidden = true;
      } else {
        window.__hostStats.auxOpenClicks += 1;
        auxBtn.setAttribute('aria-expanded', 'true');
        requestAnimationFrame(() => {
          auxPane.hidden = false;
          auxPane.setAttribute('data-side-panel-open', 'true');
          auxPane.style.width = '560px';
          auxPane.style.flex = '0 0 560px';
        });
      }
      // 下一宏任务清除同帧标记
      Promise.resolve().then(() => {
        if (window.__hostStats.lastAuxToggleTick === myTick) {
          window.__hostStats.lastAuxToggleTick = -1;
        }
      });
    });

    ovBtn.addEventListener('click', () => {
      const ovOpenNow = !ovPane.hidden && ovPane.classList.contains('is-open');
      // 模拟真实宿主 React 批处理苛刻场景：刚在同一帧关闭 aux 时，同帧发来的打开 ovToggle 点击会被宿主吞掉！
      if (!ovOpenNow && window.__hostStats.lastAuxToggleTick === window.__hostStats.tickSeq && window.__hostStats.lastAuxToggleTick > 0) {
        window.__hostStats.ovSwallowedClicks += 1;
        return;
      }
      window.__hostStats.ovAcceptedClicks += 1;
      if (ovOpenNow) {
        ovBtn.setAttribute('aria-pressed', 'false');
        ovPane.classList.remove('is-open');
        ovPane.hidden = true;
      } else {
        ovBtn.setAttribute('aria-pressed', 'true');
        // 模拟宿主 React 异步 35ms 挂载概览面板
        setTimeout(() => {
          if (ovBtn.getAttribute('aria-pressed') !== 'true') return;
          ovPane.hidden = false;
          ovPane.classList.add('is-open');
        }, 35);
      }
    });

    ${buildMockApi(cid, { displayMode: 'full', dockPosition: 'aux', panelDockMode: 'aux' })}
  </script>
  <script src="/meter-core.js"></script>
  <script src="/meter-renderer.js"></script>
</body>
</html>`;

  const page = await launchBrowserPage(t, html, { cid, width: 1360, height: 860 });
  if (!page) return;

  const report = await page.evaluate(`(async () => {
    const api = window.__AGContextMeter;
    const host = document.getElementById('ag-context-meter');
    const sr = host.shadowRoot;
    const auxPane = document.getElementById('native-aux-panel');
    const ovPane = document.getElementById('overview-pane');
    const chatPane = document.getElementById('chat-pane');
    const wsRow = document.getElementById('workspace-row');

    // 预热进入完整态挂载在 560px 宽的原生 aux 右侧栏中
    api.setDockPosition('aux', { persist: false });
    api.switchToFullModeAndRevealForTest();
    api.syncOverviewModeToggleForTest();
    await new Promise((r) => setTimeout(r, 120));

    const initAuxWidth = Math.round(auxPane.getBoundingClientRect().width);
    const initChatWidth = Math.round(chatPane.getBoundingClientRect().width);
    const rounds = [];

    for (let i = 1; i <= 6; i++) {
      // 奇数轮点右上角 #ag-overview-mode-toggle-btn，偶数轮点完整面板单排顶栏右侧 #btn-panel-switch-compact
      const topToggle = document.getElementById('ag-overview-mode-toggle-btn');
      const panelCompactBtn = sr.getElementById('btn-panel-switch-compact');
      const triggerToCompact = (i % 2 === 0 && panelCompactBtn) ? panelCompactBtn : topToggle;
      if (!triggerToCompact) throw new Error('Round ' + i + ' missing compact trigger');
      triggerToCompact.click();

      const measureCompactVisibleHeight = (node) => {
        if (!node) return 0;
        const directH = Math.round(node.getBoundingClientRect().height || 0);
        if (directH > 0) return directH;
        let childH = 0;
        for (const ch of Array.from(node.children || [])) {
          childH += Math.round(ch.getBoundingClientRect?.().height || 0);
        }
        return childH;
      };

      // 等待 rAF 补点 + 宿主 35ms 异步挂载 + 精简卡片挂入
      const waitCompactDeadline = Date.now() + 900;
      while (Date.now() < waitCompactDeadline) {
        const auxW = auxPane.getBoundingClientRect().width;
        const ovW = ovPane.getBoundingClientRect().width;
        const cpRoot = document.getElementById('ag-compact-right-pane-root');
        if (auxW === 0 && ovW > 200 && cpRoot && ovPane.contains(cpRoot) && measureCompactVisibleHeight(cpRoot) > 40) {
          break;
        }
        await new Promise((r) => setTimeout(r, 25));
      }

      const auxRectC = auxPane.getBoundingClientRect();
      const ovRectC = ovPane.getBoundingClientRect();
      const chatRectC = chatPane.getBoundingClientRect();
      const wsRectC = wsRow.getBoundingClientRect();
      const cpRoot = document.getElementById('ag-compact-right-pane-root');
      const cpHeight = measureCompactVisibleHeight(cpRoot);
      const compactRootInOverviewAtCompact = Boolean(cpRoot && ovPane.contains(cpRoot));
      const auxOpenAttrAtCompact = auxPane.getAttribute('data-side-panel-open');
      const cpDiag = {
        displayModeNow: api.getDisplayMode(),
        cpRootExists: Boolean(cpRoot),
        cpRootParentId: cpRoot?.parentElement?.id || null,
        ovInnerLen: ovPane.innerHTML.length,
        ovHidden: ovPane.hidden,
        ovClass: ovPane.className,
        hostStats: { ...window.__hostStats }
      };

      // 再点击右上角图标切回完整模式
      const topToggleBack = document.getElementById('ag-overview-mode-toggle-btn');
      if (!topToggleBack) throw new Error('Round ' + i + ' missing top toggle to full');
      topToggleBack.click();

      const waitFullDeadline = Date.now() + 900;
      while (Date.now() < waitFullDeadline) {
        const auxW = auxPane.getBoundingClientRect().width;
        const ovW = ovPane.getBoundingClientRect().width;
        const panelEl = sr.getElementById('panel');
        if (auxW >= 300 && ovW === 0 && auxPane.contains(host) && panelEl && !panelEl.hidden) {
          break;
        }
        await new Promise((r) => setTimeout(r, 25));
      }

      const auxRectF = auxPane.getBoundingClientRect();
      const ovRectF = ovPane.getBoundingClientRect();
      const chatRectF = chatPane.getBoundingClientRect();
      const panelEl = sr.getElementById('panel');
      const panelRectF = panelEl.getBoundingClientRect();
      const panelCsF = getComputedStyle(panelEl);
      const hostCsF = getComputedStyle(host);

      rounds.push({
        round: i,
        compactTrigger: triggerToCompact.id,
        compact: {
          displayMode: 'compact',
          auxWidth: Math.round(auxRectC.width),
          auxOpenAttr: auxOpenAttrAtCompact,
          ovWidth: Math.round(ovRectC.width),
          chatWidth: Math.round(chatRectC.width),
          rightGapPx: Math.round(Math.abs(wsRectC.right - ovRectC.right) + Math.abs(ovRectC.left - chatRectC.right)),
          compactRootInOverview: compactRootInOverviewAtCompact,
          compactRootHeight: cpHeight,
          cpDiag
        },
        full: {
          displayMode: api.getDisplayMode(),
          ovWidth: Math.round(ovRectF.width),
          auxWidth: Math.round(auxRectF.width),
          mountedInAux: Boolean(auxPane.contains(host)),
          panelHidden: Boolean(panelEl.hidden),
          panelPosition: panelCsF.position,
          hostPosition: hostCsF.position,
          panelOverlapsChat: panelRectF.left < chatRectF.right - 2
        }
      });
    }

    return {
      initAuxWidth,
      initChatWidth,
      hostStats: window.__hostStats,
      rounds
    };
  })()`);

  assert.equal(report.initAuxWidth, 560, '完整态初始右侧 aux 侧边栏宽度应为 560px');
  assert.ok(report.hostStats.ovSwallowedClicks >= 1, '测试必须真实触发同帧吞点击场景以验证 rAF 自动补点恢复');

  for (const r of report.rounds) {
    // 校验每次 full -> compact
    assert.equal(r.compact.auxWidth, 0, `第 ${r.round} 轮 (${r.compactTrigger}) 切精简后 aux 宽度必须严格为 0px，实测 ${r.compact.auxWidth}px`);
    assert.ok(r.compact.ovWidth >= 300, `第 ${r.round} 轮切精简后 overview-panel 必须自动展开可见，实测宽 ${r.compact.ovWidth}px`);
    assert.ok(r.compact.chatWidth > report.initChatWidth + 150, `第 ${r.round} 轮切精简后主对话区必须显著扩展填满原 560px aux 区域，初始=${report.initChatWidth}px 实测=${r.compact.chatWidth}px`);
    assert.ok(r.compact.rightGapPx <= 2, `第 ${r.round} 轮切精简后窗口右侧不得存在任何空白黑洞，实测缝隙=${r.compact.rightGapPx}px`);
    assert.equal(r.compact.compactRootInOverview, true, `第 ${r.round} 轮切精简后 #ag-compact-right-pane-root 必须挂载在 overview-panel 内部, diag=${JSON.stringify(r.compact.cpDiag)}`);
    assert.ok(r.compact.compactRootHeight > 40, `第 ${r.round} 轮切精简后精简卡片必须实际渲染可见，实测高 ${r.compact.compactRootHeight}px`);

    // 校验每次 compact -> full
    assert.equal(r.full.displayMode, 'full');
    assert.equal(r.full.ovWidth, 0, `第 ${r.round} 轮切回完整态后 overview-panel 必须自动收起`);
    assert.ok(r.full.auxWidth >= 300, `第 ${r.round} 轮切回完整态后 aux 侧边栏必须展开`);
    assert.equal(r.full.mountedInAux, true, `第 ${r.round} 轮切回完整态后完整面板必须挂载在 aux 右侧边栏内`);
    assert.equal(r.full.panelHidden, false, `第 ${r.round} 轮切回完整态后完整面板必须可见`);
    assert.notEqual(r.full.panelPosition, 'fixed', `第 ${r.round} 轮切回完整态后严禁以 fixed 浮窗覆盖对话`);
    assert.notEqual(r.full.hostPosition, 'fixed', `第 ${r.round} 轮切回完整态后宿主容器严禁为 fixed 浮窗`);
    assert.equal(r.full.panelOverlapsChat, false, `第 ${r.round} 轮切回完整态后完整面板不得覆盖主对话区`);
  }
});

test('3. 无 toggle-aux-sidebar 仅剩 aux 头部关闭按钮或死黑空壳时：切精简 100% 零留白且绝不误关已打开的 overview-panel', { timeout: 60000 }, async (t) => {
  const cid = '11290003-1129-4129-8129-112900000303';
  const html = `<!doctype html>
<html lang="zh-CN" data-theme="dark">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #18181b; color: #ececef; font-family: system-ui, sans-serif; }
  #app-shell { display: flex; flex-direction: column; width: 100vw; height: 100vh; }
  #chat-titlebar { display: flex; align-items: center; justify-content: space-between; height: 40px; padding: 0 12px; border-bottom: 1px solid rgba(255,255,255,0.1); flex: 0 0 40px; }
  #workspace-row { display: flex; flex-direction: row; flex: 1 1 auto; min-height: 0; width: 100%; overflow: hidden; }
  #chat-pane { flex: 1 1 auto; min-width: 240px; padding: 16px; }
  #overview-pane { display: flex; flex-direction: column; flex: 0 0 320px; width: 320px; height: 100%; border-left: 1px solid rgba(255,255,255,0.12); overflow-y: auto; }
  #stubborn-empty-aux { display: flex; flex: 0 0 520px; width: 520px; height: 100%; border-left: 1px solid rgba(255,255,255,0.12); background: #0e0e11; }
  [data-side-panel-focus-scope="true"] { display: flex; flex-direction: column; width: 100%; height: 100%; min-width: 0; }
  [data-side-panel-body="true"] { flex: 1 1 auto; display: flex; flex-direction: column; }
</style>
</head>
<body>
  <div id="app-shell">
    <header id="chat-titlebar" data-testid="conversation-header">
      <span>无 toggle-aux-sidebar 顽固空壳兜底 + overview 保护</span>
      <div class="shrink-0" style="display:flex;align-items:center;gap:6px;">
        <button id="btn-native-overview" type="button" data-testid="toggle-overview-panel" aria-label="切换概览面板" aria-pressed="true">⊞</button>
      </div>
    </header>
    <div id="workspace-row" data-testid="workspace-row">
      <main id="chat-pane" data-testid="conversation-view" data-cascade-id="${cid}">主对话区</main>
      <aside id="overview-pane" data-testid="overview-panel">
        <div class="overflow-y-auto" style="flex:1;overflow-y:auto;"><div>已展开的概览面板</div></div>
      </aside>
      <aside id="stubborn-empty-aux" data-side-panel-open="true" data-ag-aux-sized="true" style="width:520px;min-width:520px;max-width:520px;flex:0 0 520px;">
        <div data-side-panel-focus-scope="true">
          <div data-side-panel-header="true" style="display:flex;justify-content:flex-end;height:32px;padding:4px;">
            <button id="aux-header-close-btn" type="button" aria-label="Close Side Panel">×</button>
          </div>
          <div data-side-panel-body="true"></div>
        </div>
      </aside>
    </div>
  </div>
  <script>
    window.__auxHeaderCloseClicks = 0;
    window.__ovToggleClicks = 0;
    // 故意模拟顽固空壳：点击头部关闭按钮后宿主没把外层空容器卸载/隐藏（仅清空内容），验证插件兜底收起至 0px
    document.getElementById('aux-header-close-btn').addEventListener('click', () => {
      window.__auxHeaderCloseClicks += 1;
    });
    document.getElementById('btn-native-overview').addEventListener('click', () => {
      window.__ovToggleClicks += 1;
      const ov = document.getElementById('overview-pane');
      ov.hidden = !ov.hidden;
      ov.style.display = ov.hidden ? 'none' : 'flex';
    });
    ${buildMockApi(cid, { displayMode: 'full', dockPosition: 'aux', panelDockMode: 'aux' })}
  </script>
  <script src="/meter-core.js"></script>
  <script src="/meter-renderer.js"></script>
</body>
</html>`;

  const page = await launchBrowserPage(t, html, { cid, width: 1360, height: 860 });
  if (!page) return;

  const res = await page.evaluate(`(async () => {
    const api = window.__AGContextMeter;
    api.setDockPosition('aux', { persist: false });
    api.syncOverviewModeToggleForTest();
    await new Promise((r) => setTimeout(r, 80));

    // 点击切精简：应点击 aux 头部原生关闭按钮，并将顽固空壳收起至 0px，同时严禁误关已打开的 overview-panel！
    document.getElementById('ag-overview-mode-toggle-btn').click();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await new Promise((r) => setTimeout(r, 120));

    const auxEl = document.getElementById('stubborn-empty-aux');
    const ovEl = document.getElementById('overview-pane');
    const chatEl = document.getElementById('chat-pane');
    const wsRow = document.getElementById('workspace-row');
    const cpRoot = document.getElementById('ag-compact-right-pane-root');

    const auxRect = auxEl.getBoundingClientRect();
    const ovRect = ovEl.getBoundingClientRect();
    const chatRect = chatEl.getBoundingClientRect();
    const wsRect = wsRow.getBoundingClientRect();

    return {
      auxHeaderCloseClicks: window.__auxHeaderCloseClicks,
      ovToggleClicks: window.__ovToggleClicks,
      auxWidth: Math.round(auxRect.width),
      auxHasResidualAgAuxAttr: Array.from(auxEl.attributes).some((a) => a.name.startsWith('data-ag-aux-')),
      ovWidth: Math.round(ovRect.width),
      ovHidden: Boolean(ovEl.hidden),
      chatRightGapToOv: Math.round(Math.abs(ovRect.left - chatRect.right)),
      ovRightGapToWs: Math.round(Math.abs(wsRect.right - ovRect.right)),
      compactRootMountedInOv: Boolean(cpRoot && ovEl.contains(cpRoot) && cpRoot.getBoundingClientRect().height > 40)
    };
  })()`);

  assert.equal(res.auxHeaderCloseClicks, 1, '无 toggle-aux-sidebar 时必须点击 aux 头部自身的原生关闭按钮');
  assert.equal(res.ovToggleClicks, 0, 'overview-panel 本身已展开时严禁误点将其关闭');
  assert.equal(res.auxWidth, 0, `顽固空壳辅助栏切精简后必须彻底收起至 0px，实测 ${res.auxWidth}px`);
  assert.equal(res.auxHasResidualAgAuxAttr, false, '必须彻底清除所有 data-ag-aux-* 残留属性');
  assert.equal(res.ovHidden, false, 'overview-panel 必须保持打开');
  assert.ok(res.ovWidth >= 300, `overview-panel 必须保持展开可见，实测宽 ${res.ovWidth}px`);
  assert.ok(res.chatRightGapToOv <= 2 && res.ovRightGapToWs <= 2, '主对话区与概览面板之间及窗口右缘不得有任何留白');
  assert.equal(res.compactRootMountedInOv, true, '精简面板卡片必须稳稳挂载在概览面板内部可见');
});
