'use strict';
/**
 * 工单 [PRO-3189] 专项回归测试：
 * 1. 切换完整模式 100% 强制切入右侧边栏（零浮窗覆盖对话），覆盖初始 panelDockMode='top'/dockPosition='top'、
 *    有 toggle-aux-sidebar 与无 toggle-aux-sidebar 两种宿主布局，且收起空的 overview-panel 避免双右栏叠排；
 * 2. 设置侧栏原生分组标题外层 14px 纯白包装 + 内层 11.5px 暗灰 span 时，#ag-cm-host-settings-group-header
 *    精准采样内层字号与暗灰色；同时验证无内层小字号时的 11.5px + 暗灰护栏；
 * 3. 宿主字体族 --ag-host-font-family 正确同步注入主面板 ShadowDOM 宿主与精简面板根容器，FSP/主面板/精简面板均继承宿主字体；
 * 4. 客户端汉化运行时将设置侧栏分组标题 "System" 译为「系统」，同时保留外观主题选项 "System" -> 「跟随系统」。
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { CdpClient, findBrowserExecutable, waitForPageReady, CURRENT_PKG_VERSION } = require('./host-settings-browser-fixture');

const ROOT = path.resolve(__dirname, '..');
const CORE_CODE = fs.readFileSync(path.join(ROOT, 'lib', 'meter-core.js'), 'utf8');
const RENDERER_CODE = fs.readFileSync(path.join(ROOT, 'lib', 'meter-renderer.js'), 'utf8');
const I18N_RUNTIME_CODE = fs.readFileSync(path.join(ROOT, 'i18n', 'i18n-runtime.js'), 'utf8');
const SRC_I18N_RUNTIME_CODE = fs.readFileSync(path.join(ROOT, 'src', 'i18n', 'i18n-runtime.js'), 'utf8');
const I18N_DICT = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', 'zh-CN.json'), 'utf8'));

function parseRgb(str) {
  const m = String(str || '').match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (!m) return null;
  return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) };
}

async function launchPage(t, html, opts = {}) {
  const browser = findBrowserExecutable().path;
  if (!browser) {
    t.skip('No local Chromium/Chrome/Edge executable available');
    return null;
  }
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-pro3189-typo-'));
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

  const port = server.address().port;
  const cid = opts.cid || '31893189-1111-4189-8189-318900000001';
  const baseUrl = `http://127.0.0.1:${port}`;
  const targetUrl = opts.rawRoot ? `${baseUrl}/` : `${baseUrl}/c/${cid}`;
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
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: winW, height: winH, deviceScaleFactor: 1, mobile: false });
  await waitForPageReady(cdp, opts.readyExpr || 'Boolean(window.__AGContextMeter && document.getElementById("ag-context-meter")?.shadowRoot)', 12000);
  return { cdp, evaluate: (expr) => cdp.evaluate(expr) };
}

function buildMockApiScript(cid, extraSettings = {}) {
  const settingsJson = JSON.stringify({
    ok: true,
    displayMode: 'compact',
    dockPosition: 'top',
    panelDockMode: 'top',
    themeMode: 'dark',
    uiPreferences: {
      panelLanguage: 'zh-CN',
      displayMode: 'compact',
      dockPosition: 'top',
      panelDockMode: 'top',
      compactModeToggleGuideSeen: true,
      dualModeShowcaseV1017Seen: true,
      ...(extraSettings.uiPreferences || {})
    },
    ...extraSettings
  });
  return `
    (function () {
      const nowMs = Date.now();
      window.__APP_CONFIG__ = { csrfToken: 'test-pro3189-typo' };
      window.__savedPayloads = [];
      const initSettings = ${settingsJson};
      window.__AGContextMeterSettings = initSettings;
      window.__AGContextMeterBootBackend = { backendVersion: '${CURRENT_PKG_VERSION}', backendSource: 'electron-ipc', pid: 55109 };
      try {
        localStorage.setItem('ag_dock_position', initSettings.dockPosition || 'top');
        localStorage.setItem('ag_panel_dock_mode', initSettings.panelDockMode || 'top');
        localStorage.setItem('ag_display_mode', initSettings.displayMode || 'compact');
      } catch {}
      window.contextMeterAPI = {
        getRuntimeInfo: async () => ({ ok: true, backendVersion: '${CURRENT_PKG_VERSION}', backendSource: 'electron-ipc', hostSupportsRestart: true }),
        getSettings: async () => JSON.parse(JSON.stringify(initSettings)),
        saveSettings: async (payload) => {
          window.__savedPayloads.push(JSON.parse(JSON.stringify(payload || {})));
          return { ok: true };
        },
        scan: async () => ({
          ok: true,
          data: {
            found: true,
            cascadeId: '${cid}',
            title: 'PRO-3189 完整模式与字体对齐回归',
            model: 'gemini-4-neon-high',
            contextUsed: 84000,
            contextLimit: 512000,
            inputTokens: 84000,
            outputTokens: 3200,
            cacheReadTokens: 48000,
            turns: 3,
            steps: 9
          }
        }),
        getLatestContext: async () => ({
          ok: true,
          data: {
            cascadeId: '${cid}',
            title: 'PRO-3189 完整模式与字体对齐回归',
            model: 'gemini-4-neon-high',
            actual: 84000,
            budget: 512000,
            percent: 16.4,
            inputTokens: 84000,
            outputTokens: 3200,
            cacheReadTokens: 48000,
            ts: nowMs - 1000
          }
        }),
        getSessionTimeline: async () => ({
          ok: true,
          data: {
            cascadeId: '${cid}',
            revision: 1,
            calls: [
              { callId: 'c1', n: 1, stepIndex: 1, model: 'gemini-4-neon-high', ts: nowMs - 10000, inputTokens: 42000, outputTokens: 1200, cacheReadTokens: 20000, durationMs: 1100, ttftMs: 240 },
              { callId: 'c2', n: 2, stepIndex: 2, model: 'gemini-4-neon-high', ts: nowMs - 1000, inputTokens: 84000, outputTokens: 2000, cacheReadTokens: 48000, durationMs: 1300, ttftMs: 260 }
            ],
            turns: [
              { turnKey: 't1', turnIndex: 1, stepIndex: 1, timestampMs: nowMs - 10000, model: 'gemini-4-neon-high', inputTokens: 42000, outputTokens: 1200, cacheReadTokens: 20000, contextLimit: 512000 },
              { turnKey: 't2', turnIndex: 2, stepIndex: 2, timestampMs: nowMs - 1000, model: 'gemini-4-neon-high', inputTokens: 84000, outputTokens: 2000, cacheReadTokens: 48000, contextLimit: 512000 }
            ],
            contextFromDb: { groups: [] }
          }
        }),
        getTokenHistory: async () => ({ ok: true, data: { totalTokens: 87200, entries: [], summary: {} } }),
        getQuota: async () => ({
          ok: true,
          data: {
            accountEmail: 'align@example.com',
            windows: [
              { windowKey: '5h', label: '5h', remainingPct: 86, resetAtMs: nowMs + 3600000 },
              { windowKey: '7d', label: '7d', remainingPct: 92, resetAtMs: nowMs + 86400000 }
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

test('1A. 初始 panelDockMode/dockPosition="top" + 无 toggle-aux-sidebar：点击 #ag-overview-mode-toggle-btn 强制切入挤压右侧边栏，收起 overview-panel，绝不浮窗覆盖对话', { timeout: 60000 }, async (t) => {
  const cid = '31890101-3189-4189-8189-318900000101';
  const html = `<!doctype html>
<html lang="zh-CN" data-theme="dark" class="dark">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing:border-box; }
  html, body { margin:0; padding:0; width:100%; height:100%; overflow:hidden; background:#18181b; color:#ececef; font-family:system-ui,sans-serif; }
  #app-shell { display:flex; flex-direction:column; width:100vw; height:100vh; }
  #chat-titlebar { display:flex; align-items:center; justify-content:space-between; height:40px; padding:0 12px; border-bottom:1px solid rgba(255,255,255,0.1); flex:0 0 40px; }
  #workspace-row { display:flex; flex-direction:row; flex:1 1 auto; min-height:0; width:100%; overflow:hidden; }
  #chat-pane { flex:1 1 auto; min-width:260px; padding:16px; }
  #overview-pane { display:flex; flex-direction:column; flex:0 0 340px; width:340px; height:100%; border-left:1px solid rgba(255,255,255,0.12); overflow-y:auto; }
</style>
</head>
<body>
  <div id="app-shell">
    <header id="chat-titlebar" data-testid="conversation-header">
      <span>PRO-3189 顶栏历史偏好切完整</span>
      <div class="shrink-0" style="display:flex;align-items:center;gap:6px;">
        <button id="btn-native-overview" type="button" data-testid="toggle-overview-panel" aria-label="切换概览面板" aria-pressed="true">⊞</button>
      </div>
    </header>
    <div id="workspace-row" data-testid="workspace-row">
      <main id="chat-pane" data-testid="conversation-view" data-cascade-id="${cid}">主对话文字正文，绝不允许被浮窗遮挡</main>
      <aside id="overview-pane" data-testid="overview-panel">
        <div id="overview-scroll" class="overflow-y-auto" style="flex:1;overflow-y:auto;">
          <div>任务</div>
        </div>
      </aside>
    </div>
  </div>
  <script>
    window.__overviewToggleClicks = 0;
    document.getElementById('btn-native-overview').addEventListener('click', () => {
      window.__overviewToggleClicks += 1;
      const ov = document.getElementById('overview-pane');
      const nextHidden = !ov.hidden;
      ov.hidden = nextHidden;
      ov.style.display = nextHidden ? 'none' : 'flex';
      document.getElementById('btn-native-overview').setAttribute('aria-pressed', nextHidden ? 'false' : 'true');
    });
    ${buildMockApiScript(cid, {
      displayMode: 'compact',
      dockPosition: 'top',
      panelDockMode: 'top'
    })}
  </script>
  <script src="/meter-core.js"></script>
  <script src="/meter-renderer.js"></script>
</body>
</html>`;

  const page = await launchPage(t, html, { cid });
  if (!page) return;

  const res = await page.evaluate(`(async () => {
    const api = window.__AGContextMeter;
    api.syncOverviewModeToggleForTest();
    await new Promise((r) => setTimeout(r, 120));
    const btn = document.getElementById('ag-overview-mode-toggle-btn');
    if (!btn) throw new Error('未找到 #ag-overview-mode-toggle-btn');
    const chatBefore = document.getElementById('chat-pane').getBoundingClientRect().toJSON();
    btn.click();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await new Promise((r) => setTimeout(r, 120));

    const host = document.getElementById('ag-context-meter');
    const sr = host.shadowRoot;
    const panel = sr.getElementById('panel');
    const pinnedDock = document.getElementById('ag-ws-pinned-aux-dock');
    const ov = document.getElementById('overview-pane');
    const chatAfter = document.getElementById('chat-pane').getBoundingClientRect().toJSON();
    const panelRect = panel.getBoundingClientRect().toJSON();
    const panelCs = getComputedStyle(panel);
    const hostCs = getComputedStyle(host);
    const persistedAux = window.__savedPayloads.some((p) => (
      (p.panelDockMode === 'aux' || p.uiPreferences?.panelDockMode === 'aux')
      && (p.dockPosition === 'aux' || p.uiPreferences?.dockPosition === 'aux')
    ));
    return {
      displayMode: api.getDisplayMode(),
      hostDock: host.getAttribute('data-dock'),
      hostPanelDockMode: host.getAttribute('data-panel-dock-mode'),
      hostPosition: hostCs.position,
      panelPosition: panelCs.position,
      panelHidden: Boolean(panel.hidden),
      panelDockedAttr: panel.getAttribute('data-panel-docked'),
      pinnedDockExists: Boolean(pinnedDock),
      pinnedDockMode: pinnedDock?.getAttribute('data-ag-ws-pinned-mode') || null,
      pinnedDockPosition: pinnedDock ? getComputedStyle(pinnedDock).position : null,
      hostInsidePinnedDock: Boolean(pinnedDock && pinnedDock.contains(host)),
      overviewHidden: Boolean(ov.hidden || getComputedStyle(ov).display === 'none'),
      overviewToggleClicks: window.__overviewToggleClicks,
      chatBeforeW: Math.round(chatBefore.width),
      chatAfterRight: Math.round(chatAfter.right),
      panelLeft: Math.round(panelRect.left),
      panelWidth: Math.round(panelRect.width),
      panelOverlapsChat: panelRect.left < chatAfter.right - 2,
      persistedAux,
      lsPanelDockMode: localStorage.getItem('ag_panel_dock_mode'),
      lsDockPos: localStorage.getItem('ag_dock_position')
    };
  })()`);

  assert.equal(res.displayMode, 'full');
  assert.equal(res.hostDock, 'aux', '点击切换完整模式后 host data-dock 必须无条件强制为 aux');
  assert.equal(res.hostPanelDockMode, 'aux', '点击切换完整模式后 data-panel-dock-mode 必须强制为 aux');
  assert.equal(res.panelHidden, false, '完整面板必须打开可见');
  assert.equal(res.panelDockedAttr, 'true', '#panel 必须处于侧栏停靠态而非浮窗');
  assert.notEqual(res.hostPosition, 'fixed', '右侧挤压槽下 host 不得为 position: fixed');
  assert.notEqual(res.panelPosition, 'fixed', '#panel 不得以 position: fixed 浮窗覆盖对话');
  assert.equal(res.pinnedDockExists, true, '无原生 aux 按钮时必须挂载右侧挤压槽 pinnedAuxFallbackDock');
  assert.equal(res.pinnedDockMode, 'flex-sibling', '挤压槽必须作为 flex-sibling 挤压对话列');
  assert.equal(res.pinnedDockPosition, 'relative', '挤压槽必须为 relative 布局流而非 fixed 浮窗');
  assert.equal(res.hostInsidePinnedDock, true, '完整面板必须挂载在右侧挤压槽内部');
  assert.equal(res.overviewHidden, true, '切入完整模式落入挤压右栏前必须收起空的 overview-panel');
  assert.equal(res.overviewToggleClicks, 1, '应点击一次原生 overview 按钮将其收起');
  assert.ok(res.panelWidth >= 280, `右侧完整面板宽度应正常展开，实测 ${res.panelWidth}`);
  assert.equal(res.panelOverlapsChat, false, `完整面板左缘 (${res.panelLeft}) 绝不得覆盖主对话右缘 (${res.chatAfterRight})`);
  assert.equal(res.persistedAux, true, '必须将 panelDockMode="aux" 与 dockPosition="aux" 异步持久化');
  assert.equal(res.lsPanelDockMode, 'aux');
  assert.equal(res.lsDockPos, 'aux');
});

test('1B. 初始 panelDockMode="top" + 存在 toggle-aux-sidebar 与打开的 overview-panel：点击切完整先收起 overview-panel 并直接挂进原生 aux 右栏', { timeout: 60000 }, async (t) => {
  const cid = '31890102-3189-4189-8189-318900000102';
  const html = `<!doctype html>
<html lang="zh-CN" data-theme="dark" class="dark">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing:border-box; }
  html, body { margin:0; padding:0; width:100%; height:100%; overflow:hidden; background:#18181b; color:#ececef; font-family:system-ui,sans-serif; }
  #app-shell { display:flex; flex-direction:column; width:100vw; height:100vh; }
  #chat-titlebar { display:flex; align-items:center; justify-content:space-between; height:40px; padding:0 12px; border-bottom:1px solid rgba(255,255,255,0.1); flex:0 0 40px; }
  #workspace-row { display:flex; flex-direction:row; flex:1 1 auto; min-height:0; width:100%; overflow:hidden; }
  #chat-pane { flex:1 1 auto; min-width:260px; padding:16px; }
  #overview-pane { display:flex; flex-direction:column; flex:0 0 320px; width:320px; height:100%; border-left:1px solid rgba(255,255,255,0.12); overflow-y:auto; }
  #native-aux-panel { display:flex; flex:0 0 460px; width:460px; height:100%; border-left:1px solid rgba(255,255,255,0.12); }
  [data-side-panel-focus-scope="true"] { display:flex; flex-direction:column; width:100%; height:100%; min-width:0; }
  [data-side-panel-strip="true"] { display:flex; align-items:center; gap:6px; height:34px; flex:0 0 34px; padding:0 8px; border-bottom:1px solid rgba(255,255,255,0.1); }
  [data-side-panel-body="true"] { position:relative; flex:1 1 auto; min-height:0; display:flex; flex-direction:column; overflow:hidden; }
</style>
</head>
<body>
  <div id="app-shell">
    <header id="chat-titlebar" data-testid="conversation-header">
      <span>PRO-3189 原生 aux + overview 协同切换</span>
      <div class="shrink-0" style="display:flex;align-items:center;gap:6px;">
        <button id="btn-toggle-aux" type="button" data-testid="toggle-aux-sidebar" aria-expanded="false">◧</button>
        <button id="btn-native-overview" type="button" data-testid="toggle-overview-panel" aria-label="切换概览面板" aria-pressed="true">⊞</button>
      </div>
    </header>
    <div id="workspace-row" data-testid="workspace-row">
      <main id="chat-pane" data-testid="conversation-view" data-cascade-id="${cid}">主对话区</main>
      <aside id="overview-pane" data-testid="overview-panel">
        <div class="overflow-y-auto" style="flex:1;overflow-y:auto;"><div>任务</div></div>
      </aside>
    </div>
  </div>
  <script>
    window.__events = [];
    document.getElementById('btn-native-overview').addEventListener('click', () => {
      window.__events.push('close-overview');
      const ov = document.getElementById('overview-pane');
      ov.hidden = true;
      ov.style.display = 'none';
      document.getElementById('btn-native-overview').setAttribute('aria-pressed', 'false');
    });
    document.getElementById('btn-toggle-aux').addEventListener('click', () => {
      window.__events.push('open-aux');
      document.getElementById('btn-toggle-aux').setAttribute('aria-expanded', 'true');
      requestAnimationFrame(() => {
        if (document.getElementById('native-aux-panel')) return;
        const aside = document.createElement('aside');
        aside.id = 'native-aux-panel';
        aside.setAttribute('data-side-panel-open', 'true');
        aside.innerHTML = '<div data-side-panel-focus-scope="true"><div data-side-panel-strip="true" data-active-tab-id="browser-1"><button class="agy-aux-tab" type="button" data-tab-id="browser-1">Browser</button></div><div data-side-panel-body="true"><div>Browser</div></div></div>';
        document.getElementById('workspace-row').appendChild(aside);
      });
    });
    ${buildMockApiScript(cid, {
      displayMode: 'compact',
      dockPosition: 'top',
      panelDockMode: 'top'
    })}
  </script>
  <script src="/meter-core.js"></script>
  <script src="/meter-renderer.js"></script>
</body>
</html>`;

  const page = await launchPage(t, html, { cid });
  if (!page) return;

  const res = await page.evaluate(`(async () => {
    const api = window.__AGContextMeter;
    api.syncOverviewModeToggleForTest();
    await new Promise((r) => setTimeout(r, 100));
    document.getElementById('ag-overview-mode-toggle-btn').click();
    for (let i = 0; i < 4; i++) await new Promise((r) => requestAnimationFrame(r));
    await new Promise((r) => setTimeout(r, 100));
    const host = document.getElementById('ag-context-meter');
    const panel = host.shadowRoot.getElementById('panel');
    const nativeAux = document.getElementById('native-aux-panel');
    const ov = document.getElementById('overview-pane');
    const chatRect = document.getElementById('chat-pane').getBoundingClientRect().toJSON();
    const panelRect = panel.getBoundingClientRect().toJSON();
    return {
      events: window.__events,
      overviewHidden: Boolean(ov.hidden || getComputedStyle(ov).display === 'none'),
      mountedInNativeAux: Boolean(nativeAux && nativeAux.contains(host)),
      hostDock: host.getAttribute('data-dock'),
      panelHidden: Boolean(panel.hidden),
      panelOverlapsChat: panelRect.left < chatRect.right - 2
    };
  })()`);

  assert.deepEqual(res.events, ['close-overview', 'open-aux'], '存在 toggle-aux-sidebar 时必须先收起 overview-panel 再展开原生 aux 右栏');
  assert.equal(res.overviewHidden, true, 'overview-panel 必须已收起避免双右栏叠排');
  assert.equal(res.mountedInNativeAux, true, '完整面板必须挂载进原生 aux 右侧边栏');
  assert.equal(res.hostDock, 'aux');
  assert.equal(res.panelHidden, false);
  assert.equal(res.panelOverlapsChat, false, '完整面板绝不得覆盖主对话区域');
});

test('2. 设置侧栏外层 14px 纯白包装 + 内层 11.5px 暗灰 span：#ag-cm-host-settings-group-header 精准采样内层字号与暗灰颜色，并校验无内层小字号护栏', { timeout: 60000 }, async (t) => {
  const html = `<!DOCTYPE html>
<html lang="zh-CN" data-theme="dark" class="dark">
<head>
<meta charset="utf-8" />
<style>
  :root {
    --background: #141416;
    --foreground: #ececef;
    --secondary: #18181b;
    --secondary-foreground: #a1a1aa;
    --muted-foreground: rgb(150, 150, 158);
    --sidebar-secondary: #27272c;
    --border: #2a2a30;
    --primary: #3b82f6;
  }
  * { box-sizing: border-box; }
  html, body { margin:0; padding:0; width:100vw; height:100vh; overflow:hidden; background:#0d0d0f; color:#ffffff; font-family:"Inter Native Mock", "Segoe UI", sans-serif; font-size:14px; }
  .settings-modal-container {
    position:relative; width:1040px; height:720px; margin:24px auto;
    background:var(--background); border:1px solid var(--border); border-radius:14px;
    display:flex; overflow:hidden;
  }
  .relative.flex.w-full.h-full { position:relative; display:flex; width:100%; height:100%; min-height:0; }
  [data-testid="settings-sidebar"] {
    width:244px; flex:0 0 244px; background:var(--secondary); border-right:1px solid var(--border);
    padding:12px 0 16px; overflow-y:auto; display:flex; flex-direction:column; gap:8px;
  }
  .settings-nav-section { display:flex; flex-direction:column; gap:2px; margin-top:4px; }
  .outer-header-wrap { padding:6px 14px 4px 18px; margin-top:8px; margin-bottom:2px; font-size:14px; color:#ffffff; }
  .nav-row { margin:0 8px; position:relative; }
  .host-nav-btn {
    width:100%; height:32px; display:flex; align-items:center; gap:8px;
    padding:0 10px; border:0; border-radius:8px; background:transparent;
    color:var(--secondary-foreground); font-size:13.5px; font-weight:400; line-height:18px;
    cursor:pointer; text-align:left; font-family:inherit;
  }
  .host-nav-btn.bg-sidebar-secondary { background:var(--sidebar-secondary); color:var(--foreground); }
  .host-right-pane { position:relative; flex:1 1 0%; min-width:0; height:100%; overflow:hidden; display:flex; flex-direction:column; }
</style>
</head>
<body>
  <div id="host-settings-dialog" class="settings-modal-container" role="dialog" aria-label="Settings">
    <div class="relative flex w-full h-full">
      <aside data-testid="settings-sidebar">
        <div class="sidebar-sections" id="host-sidebar-sections">
          <div class="settings-nav-section" data-section="preferences">
            <div class="outer-header-wrap" style="font-size:14px;color:#fff"><span style="font-size:11.5px;font-weight:500;color:rgb(150,150,158)">首选项</span></div>
            <div class="nav-row"><button id="settings-nav-item-General" data-testid="settings-nav-item-General" type="button" role="tab" aria-selected="true" class="host-nav-btn bg-sidebar-secondary"><span>通用</span></button></div>
          </div>
          <div class="settings-nav-section" data-section="agent">
            <div class="outer-header-wrap" style="font-size:14px;color:#fff"><span style="font-size:11.5px;font-weight:500;color:rgb(150,150,158)">智能体</span></div>
            <div class="nav-row"><button id="settings-nav-item-Browser" data-testid="settings-nav-item-Browser" type="button" role="tab" aria-selected="false" class="host-nav-btn"><span>浏览器</span></button></div>
          </div>
          <div class="settings-nav-section" data-section="system">
            <div id="native-sys-hdr" class="outer-header-wrap" style="font-size:14px;color:#fff"><span id="native-sys-hdr-inner" style="font-size:11.5px;font-weight:500;color:rgb(150,150,158)">系统</span></div>
            <div class="nav-row"><button id="settings-nav-item-Environment" data-testid="settings-nav-item-Environment" type="button" role="tab" aria-selected="false" class="host-nav-btn"><span>环境</span></button></div>
          </div>
          <div class="settings-nav-section" data-section="projects">
            <div class="outer-header-wrap" style="font-size:14px;color:#fff"><span style="font-size:11.5px;font-weight:500;color:rgb(150,150,158)">项目列表</span></div>
            <div class="nav-row"><button id="settings-nav-item-ProjectDemo" data-testid="settings-nav-item-ProjectDemo" type="button" role="tab" aria-selected="false" class="host-nav-btn"><span>DemoProject</span></button></div>
          </div>
        </div>
      </aside>
      <section id="host-right-pane" class="host-right-pane" data-settings-content-pane="true">
        <div id="native-general-body"><h2>通用设置</h2></div>
      </section>
    </div>
  </div>
  <script>${buildMockApiScript('31890201-3189-4189-8189-318900000201', { displayMode: 'full', dockPosition: 'aux', panelDockMode: 'aux' })}</script>
  <script src="/meter-core.js"></script>
  <script src="/meter-renderer.js"></script>
</body>
</html>`;

  const page = await launchPage(t, html, {
    rawRoot: true,
    readyExpr: `Boolean(document.getElementById('ag-cm-host-settings-group-header') && document.getElementById('ag-cm-host-settings-nav') && document.getElementById('ag-cm-host-settings-accounts-nav') && document.getElementById('ag-cm-host-settings-models-nav') && document.getElementById('ag-cm-host-settings-usage-billing-nav'))`
  });
  if (!page) return;

  const audit = await page.evaluate(`(() => {
    const hdr = document.getElementById('ag-cm-host-settings-group-header');
    const sysOuter = document.getElementById('native-sys-hdr');
    const sysInner = document.getElementById('native-sys-hdr-inner');
    const hdrCs = getComputedStyle(hdr);
    const outerCs = getComputedStyle(sysOuter);
    const innerCs = getComputedStyle(sysInner);
    const navIds = ['ag-cm-host-settings-nav', 'ag-cm-host-settings-accounts-nav', 'ag-cm-host-settings-models-nav', 'ag-cm-host-settings-usage-billing-nav'];
    const navBtnSizes = navIds.map((id) => getComputedStyle(document.getElementById(id)).fontSize);
    return {
      text: hdr.textContent.trim(),
      hdrFontSize: hdrCs.fontSize,
      hdrFontWeight: hdrCs.fontWeight,
      hdrColor: hdrCs.color,
      hdrPaddingLeft: hdrCs.paddingLeft,
      outerFontSize: outerCs.fontSize,
      outerColor: outerCs.color,
      outerPaddingLeft: outerCs.paddingLeft,
      innerFontSize: innerCs.fontSize,
      innerColor: innerCs.color,
      navBtnSizes
    };
  })()`);

  assert.equal(audit.text, 'Context Viewer');
  assert.equal(audit.outerFontSize, '14px', '夹具外层 div 必须为 14px');
  assert.equal(audit.outerColor, 'rgb(255, 255, 255)', '夹具外层 div 必须为亮白');
  assert.equal(audit.hdrFontSize, '11.5px', '分组标题必须精准采样内层 11.5px，绝不变 14px 大字');
  assert.equal(audit.hdrColor, 'rgb(150, 150, 158)', '分组标题必须精准采样内层暗灰 rgb(150, 150, 158)，绝不变亮白');
  assert.equal(audit.hdrPaddingLeft, audit.outerPaddingLeft, '盒模型左侧 padding 仍从外层容器采样对齐');
  for (const sz of audit.navBtnSizes) {
    assert.equal(sz, '13.5px', '4 个插件菜单按钮字号必须对齐原生菜单按钮 13.5px 且不污染分组标题');
  }

  // 额外验证字号与亮白护栏：若原生分组标题本身无内层 span、直接为 14px 亮白，护栏必须强制回退为 11.5px 暗灰
  const guardrailAudit = await page.evaluate(`(async () => {
    const sysOuter = document.getElementById('native-sys-hdr');
    sysOuter.innerHTML = '系统';
    sysOuter.style.fontSize = '14px';
    sysOuter.style.color = '#ffffff';
    window.__AGContextMeter.syncHostSettingsForTest?.();
    // 若未暴露专用同步函数，触发侧栏微小属性变更让 host-settings 重新同步
    sysOuter.setAttribute('data-recheck', '1');
    await new Promise((r) => setTimeout(r, 180));
    const hdr = document.getElementById('ag-cm-host-settings-group-header');
    const cs = getComputedStyle(hdr);
    return { fontSize: cs.fontSize, fontWeight: cs.fontWeight, color: cs.color };
  })()`);
  assert.equal(guardrailAudit.fontSize, '11.5px', '无内层小字号时字号护栏必须强制回退 11.5px');
  assert.equal(guardrailAudit.fontWeight, '500', '字号护栏回退字重必须为 500');
  const guardRgb = parseRgb(guardrailAudit.color);
  assert.ok(guardRgb && Math.max(guardRgb.r, guardRgb.g, guardRgb.b) <= 220, `深色模式亮白护栏必须收敛为暗灰而非纯白，实测 ${guardrailAudit.color}`);
});

test('3. 宿主字体族 --ag-host-font-family 正确同步注入主面板 ShadowDOM 与精简面板根容器，并开启抗锯齿平滑', { timeout: 60000 }, async (t) => {
  const cid = '31890301-3189-4189-8189-318900000301';
  const customHostFont = '"CustomHostNativeFont", "Segoe UI", sans-serif';
  const html = `<!doctype html>
<html lang="zh-CN" data-theme="dark" class="dark">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing:border-box; }
  html, body {
    margin:0; padding:0; width:100%; height:100%; overflow:hidden;
    background:#18181b; color:#ececef;
    font-family: ${customHostFont};
  }
  #workspace-row { display:flex; width:100vw; height:100vh; }
  #chat-pane { flex:1; }
  #overview-pane { display:flex; flex-direction:column; flex:0 0 340px; width:340px; height:100%; overflow-y:auto; }
</style>
</head>
<body>
  <div id="workspace-row">
    <main id="chat-pane" data-testid="conversation-view" data-cascade-id="${cid}">主对话区</main>
    <aside id="overview-pane" data-testid="overview-panel">
      <div class="overflow-y-auto" style="flex:1;overflow-y:auto;"><div>任务</div></div>
    </aside>
  </div>
  <script>${buildMockApiScript(cid, { displayMode: 'compact', dockPosition: 'aux', panelDockMode: 'aux' })}</script>
  <script src="/meter-core.js"></script>
  <script src="/meter-renderer.js"></script>
</body>
</html>`;

  const page = await launchPage(t, html, { cid });
  if (!page) return;

  const fontAudit = await page.evaluate(`(async () => {
    const api = window.__AGContextMeter;
    api.setDisplayMode('compact', { persist: false });
    await new Promise((r) => setTimeout(r, 180));
    const host = document.getElementById('ag-context-meter');
    const sr = host.shadowRoot;
    const compactRoot = document.getElementById('ag-compact-right-pane-root');
    const bodyFont = getComputedStyle(document.body).fontFamily;
    const hostVar = host.style.getPropertyValue('--ag-host-font-family').trim();
    const rootVar = document.documentElement.style.getPropertyValue('--ag-host-font-family').trim();
    const compactVar = compactRoot ? compactRoot.style.getPropertyValue('--ag-host-font-family').trim() : '';
    const compactComputedFont = compactRoot ? getComputedStyle(compactRoot).fontFamily : '';
    const hostComputedFont = getComputedStyle(host).fontFamily;
    const hostSmoothing = getComputedStyle(host).webkitFontSmoothing;
    const compactSmoothing = compactRoot ? getComputedStyle(compactRoot).webkitFontSmoothing : '';

    // 切到完整态验证 FSP 卡片同样继承 --ag-host-font-family
    api.switchToFullModeAndRevealForTest();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await new Promise((r) => setTimeout(r, 120));
    const fspRoot = sr.getElementById('fsp-root');
    const fspComputedFont = fspRoot ? getComputedStyle(fspRoot).fontFamily : '';

    // 动态变更宿主 body 字体并触发主题同步，验证实时跟随更新
    document.body.style.fontFamily = '"UpdatedNativeFont", Arial, sans-serif';
    api.setTheme('light');
    await new Promise((r) => setTimeout(r, 80));
    const updatedHostVar = host.style.getPropertyValue('--ag-host-font-family').trim();

    return {
      bodyFont,
      hostVar,
      rootVar,
      compactVar,
      compactComputedFont,
      hostComputedFont,
      hostSmoothing,
      compactSmoothing,
      fspComputedFont,
      updatedHostVar
    };
  })()`);

  assert.match(fontAudit.bodyFont, /CustomHostNativeFont/);
  assert.match(fontAudit.hostVar, /CustomHostNativeFont/, '#ag-context-meter 宿主元素必须写入 --ag-host-font-family');
  assert.match(fontAudit.rootVar, /CustomHostNativeFont/, 'documentElement 必须写入 --ag-host-font-family');
  assert.match(fontAudit.compactVar, /CustomHostNativeFont/, '精简面板根容器 #ag-compact-right-pane-root 必须写入 --ag-host-font-family');
  assert.match(fontAudit.hostComputedFont, /CustomHostNativeFont/, '主面板 ShadowDOM 宿主计算字体必须优先继承宿主字体');
  assert.match(fontAudit.compactComputedFont, /CustomHostNativeFont/, '精简面板计算字体必须优先继承宿主字体');
  assert.match(fontAudit.fspComputedFont, /CustomHostNativeFont/, 'FSP 完整面板卡片计算字体必须优先继承宿主字体');
  assert.equal(fontAudit.hostSmoothing, 'antialiased', '主面板 ShadowDOM 宿主必须启用 -webkit-font-smoothing: antialiased');
  assert.equal(fontAudit.compactSmoothing, 'antialiased', '精简面板根容器必须启用 -webkit-font-smoothing: antialiased');
  assert.match(fontAudit.updatedHostVar, /UpdatedNativeFont/, '主题同步时必须重新同步更新宿主字体族');
});

test('4. 客户端汉化运行时：设置侧栏分组标题 "System" 译为「系统」，主题选择器选项 "System" 仍译为「跟随系统」', () => {
  assert.equal(I18N_RUNTIME_CODE, SRC_I18N_RUNTIME_CODE, 'i18n/i18n-runtime.js 与 src/i18n/i18n-runtime.js 必须保持严格一致');

  class MiniNode {
    constructor(nodeType, tagOrVal) {
      this.nodeType = nodeType;
      if (nodeType === 3) {
        this.nodeValue = String(tagOrVal || '');
      } else {
        this.tagName = String(tagOrVal || 'DIV').toUpperCase();
        this.attrs = new Map();
        this.childNodes = [];
        this.style = {};
      }
      this.parentElement = null;
      this.parentNode = null;
    }
    get children() { return (this.childNodes || []).filter((c) => c.nodeType === 1); }
    get childElementCount() { return this.children.length; }
    get firstChild() { return this.childNodes?.[0] || null; }
    get nextSibling() {
      const p = this.parentNode;
      if (!p || !p.childNodes) return null;
      const i = p.childNodes.indexOf(this);
      return i >= 0 ? (p.childNodes[i + 1] || null) : null;
    }
    get previousSibling() {
      const p = this.parentNode;
      if (!p || !p.childNodes) return null;
      const i = p.childNodes.indexOf(this);
      return i > 0 ? p.childNodes[i - 1] : null;
    }
    get textContent() {
      if (this.nodeType === 3) return this.nodeValue;
      return this.childNodes.map((c) => c.textContent).join('');
    }
    get className() { return this.attrs?.get('class') || ''; }
    get id() { return this.attrs?.get('id') || ''; }
    setAttribute(k, v) { this.attrs.set(String(k), String(v)); }
    getAttribute(k) { return this.attrs.has(String(k)) ? this.attrs.get(String(k)) : null; }
    hasAttribute(k) { return this.attrs.has(String(k)); }
    appendChild(ch) {
      ch.parentNode = this;
      ch.parentElement = this.nodeType === 1 ? this : null;
      this.childNodes.push(ch);
      return ch;
    }
    closest(sel) {
      const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
      let cur = this;
      while (cur && cur.nodeType === 1) {
        for (const p of parts) {
          const attrM = p.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
          if (attrM) {
            const v = cur.getAttribute(attrM[1]);
            if (attrM[2] !== undefined ? v === attrM[2] : v !== null) return cur;
          }
        }
        cur = cur.parentElement;
      }
      return null;
    }
  }

  const htmlEl = new MiniNode(1, 'html');
  const bodyEl = new MiniNode(1, 'body');
  htmlEl.appendChild(bodyEl);

  const sidebar = new MiniNode(1, 'aside');
  sidebar.setAttribute('data-testid', 'settings-sidebar');
  const sysHeaderDiv = new MiniNode(1, 'div');
  const sysHeaderSpan = new MiniNode(1, 'span');
  const sysHeaderTxt = new MiniNode(3, 'System');
  sysHeaderSpan.appendChild(sysHeaderTxt);
  sysHeaderDiv.appendChild(sysHeaderSpan);
  sidebar.appendChild(sysHeaderDiv);

  const themePicker = new MiniNode(1, 'div');
  themePicker.setAttribute('role', 'radiogroup');
  const optLight = new MiniNode(1, 'button');
  optLight.appendChild(new MiniNode(3, 'Light'));
  const optDark = new MiniNode(1, 'button');
  optDark.appendChild(new MiniNode(3, 'Dark'));
  const optSystem = new MiniNode(1, 'button');
  optSystem.appendChild(new MiniNode(3, 'System'));
  themePicker.appendChild(optLight);
  themePicker.appendChild(optDark);
  themePicker.appendChild(optSystem);

  bodyEl.appendChild(sidebar);
  bodyEl.appendChild(themePicker);

  const fakeDoc = {
    readyState: 'complete',
    documentElement: htmlEl,
    body: bodyEl,
    addEventListener() {}
  };
  const sandbox = {
    console,
    Date,
    RegExp,
    Map,
    Set,
    WeakMap,
    Object,
    Array,
    String,
    Number,
    Boolean,
    setTimeout,
    clearTimeout,
    document: fakeDoc,
    __AGY_I18N_DATA__: I18N_DICT,
    __AGY_I18N_CONFIG__: { enabled: true, language: 'zh-CN', brandTitle: 'english' }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(I18N_RUNTIME_CODE, sandbox, { filename: 'i18n-runtime.js' });

  assert.equal(sysHeaderSpan.textContent, '系统', '设置弹窗左侧导航栏分组标题 "System" 必须译为「系统」');
  assert.equal(optSystem.textContent, '跟随系统', '外观主题选择器中的 "System" 必须保留译为「跟随系统」');
  assert.equal(optLight.textContent, '浅色');
  assert.equal(optDark.textContent, '深色');
});
