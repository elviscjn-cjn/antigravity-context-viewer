'use strict';
/**
 * PR #454 / Issue #449 — Host-Synchronized Atomic Commit, True Single-Flight RPC Serialization,
 * Anti-Inversion Rapid-Reversal Guard, Zero-Muddy-Wash Clicks, Context Summary Light Contrast,
 * Focus-Visible Ring Guard & Blink Containment E2E Suite
 *
 * Tests real production modules (lib/local-api.js, src/renderer/colors.js,
 * src/renderer/main.js runMenuThemeSceneTransition + session-tabs CSS,
 * src/renderer/theme-tri-switch.js, src/renderer/sidebar-status.js,
 * src/renderer/full-session-panel.js, src/renderer/insights-and-views.js,
 * src/renderer/styles.css) in real headless Chromium.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { CdpClient, findBrowserExecutable, waitForPageReady } = require('./host-settings-browser-fixture');
const localApi = require('../lib/local-api');

const ROOT = path.join(__dirname, '..');

test('Single-Flight Latest-Wins: lib/local-api writeHostThemeMode coalesces 10x concurrent calls to <=2 RPCs (1 when final == first), serializes slow 450ms RPCs & normalizes origin lanes with maxConcurrent === 1', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-sf-local-api-'));
  const cfgPath = path.join(tmpDir, 'config.json');
  fs.writeFileSync(cfgPath, JSON.stringify({ userSettings: { themeMode: 'THEME_MODE_DARK' } }), 'utf8');

  try {
    localApi.resetHostThemeCacheForTest();
    let active = 0;
    let maxConcurrent = 0;
    let rpcDelay = 45;
    const rpcLog = [];
    const mockRpc = async (_method, body) => {
      active += 1;
      if (active > maxConcurrent) maxConcurrent = active;
      const modeVal = body?.userConfig?.userSettings?.themeMode;
      rpcLog.push(modeVal);
      await new Promise((r) => setTimeout(r, rpcDelay));
      fs.writeFileSync(cfgPath, JSON.stringify({ userSettings: { themeMode: modeVal } }), 'utf8');
      active -= 1;
      return { ok: true };
    };

    // Burst A: 10 concurrent alternating writes ending on DARK (differs from first write LIGHT) -> strictly 2 RPCs
    const burstA = ['light', 'dark', 'light', 'dark', 'light', 'dark', 'light', 'dark', 'light', 'dark'];
    const resA = await Promise.all(burstA.map((m) => localApi.writeHostThemeMode(m, { configPath: cfgPath, _callRpc: mockRpc })));
    assert.equal(maxConcurrent, 1, `maxConcurrent must be 1, got ${maxConcurrent}`);
    assert.equal(rpcLog.length, 2, `10x burst ending on opposite mode must emit strictly 2 RPCs, got ${JSON.stringify(rpcLog)}`);
    assert.deepEqual(rpcLog, ['THEME_MODE_LIGHT', 'THEME_MODE_DARK']);
    assert.equal(resA[resA.length - 1].ok, true);
    assert.equal(resA[resA.length - 1].mode, 'dark');

    // Burst B: 10 concurrent alternating writes ending on LIGHT (matches first write LIGHT) -> strictly 1 RPC (0 extra)
    rpcLog.length = 0;
    maxConcurrent = 0;
    const burstB = ['light', 'dark', 'light', 'dark', 'light', 'dark', 'light', 'dark', 'dark', 'light'];
    const resB = await Promise.all(burstB.map((m) => localApi.writeHostThemeMode(m, { configPath: cfgPath, _callRpc: mockRpc })));
    assert.equal(maxConcurrent, 1, `maxConcurrent must be 1 on Burst B, got ${maxConcurrent}`);
    assert.equal(rpcLog.length, 1, `10x burst ending on same mode as first write must emit strictly 1 RPC, got ${JSON.stringify(rpcLog)}`);
    assert.deepEqual(rpcLog, ['THEME_MODE_LIGHT']);
    assert.equal(resB[resB.length - 1].ok, true);
    assert.equal(resB[resB.length - 1].mode, 'light');

    // Burst C: In-flight throw must NOT deadlock or leak lane.pending
    let afterRpc = false;
    const throwOpts = {
      origin: 'http://127.0.0.1:41999',
      get configPath() {
        if (afterRpc) throw new Error('simulated_post_rpc_throw');
        return cfgPath;
      },
      _callRpc: async () => {
        await new Promise((r) => setTimeout(r, 25));
        afterRpc = true;
        return { ok: true };
      }
    };
    const pThrow = localApi.writeHostThemeMode('light', throwOpts).catch((err) => ({ caught: err.message }));
    await new Promise((r) => setTimeout(r, 5));
    const pNext = localApi.writeHostThemeMode('dark', { origin: 'http://127.0.0.1:41999', configPath: cfgPath, _callRpc: mockRpc });
    const nextResult = await Promise.race([pNext, new Promise((r) => setTimeout(() => r('DEADLOCK'), 500))]);
    const throwResult = await pThrow;
    assert.equal(throwResult.caught, 'simulated_post_rpc_throw', 'First caller must still receive its thrown error');
    assert.notEqual(nextResult, 'DEADLOCK', 'Pending queued write must never deadlock when in-flight throws');
    assert.equal(nextResult.ok, true, 'Pending queued write must execute and succeed after in-flight throw');
    assert.equal(nextResult.mode, 'dark');

    // Burst D: Slow 450ms RPC + normalized trailing-slash origin share ONE single-flight lane (maxConcurrent === 1)
    rpcLog.length = 0;
    maxConcurrent = 0;
    rpcDelay = 450;
    const pSlow1 = localApi.writeHostThemeMode('light', { origin: 'http://127.0.0.1:42001', configPath: cfgPath, _callRpc: mockRpc });
    await new Promise((r) => setTimeout(r, 40));
    const pSlow2 = localApi.writeHostThemeMode('dark', { origin: 'http://127.0.0.1:42001/', configPath: cfgPath, _callRpc: mockRpc });
    const pSlow3 = localApi.writeHostThemeMode('dark', { origin: 'http://127.0.0.1:42001', configPath: cfgPath, _callRpc: mockRpc });
    const [s1, s2, s3] = await Promise.all([pSlow1, pSlow2, pSlow3]);
    assert.equal(maxConcurrent, 1, `Slow 450ms RPCs across slash-variant origins must stay serialized (maxConcurrent=${maxConcurrent})`);
    assert.deepEqual(rpcLog, ['THEME_MODE_LIGHT', 'THEME_MODE_DARK']);
    assert.equal(s1.ok, true);
    assert.equal(s2.ok, true);
    assert.equal(s3.ok, true);
    assert.equal(s2.mode, 'dark');
    assert.equal(s3.mode, 'dark');
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { }
  }
});

test('Real Chromium E2E: Host-Synchronized Atomic Commit (0 plugin-ahead tear, 0 muddy wash, <=35ms flip delta), Anti-Inversion Rapid Reversal, Slow 550ms Single-Flight, 10x Spam Stability, Context Summary Light Contrast & Blink Containment', { timeout: 150000 }, async (t) => {
  const browser = findBrowserExecutable().path;
  if (!browser) {
    t.skip('No local Chromium/Edge executable available');
    return;
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-theme-e2e-'));
  t.after(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { } });

  const templateSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'template.html'), 'utf8');
  const stylesSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'styles.css'), 'utf8');
  const colorsSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'colors.js'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'main.js'), 'utf8');
  const triSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'theme-tri-switch.js'), 'utf8');
  const sidebarStatusSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'sidebar-status.js'), 'utf8');
  const statusPillSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'status-pill.js'), 'utf8');
  const hstripSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'hstrip-nav.js'), 'utf8');
  const insightsSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'insights-and-views.js'), 'utf8');
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8').replace('/* @INSERT_PANEL_LOCALES */ {}', '{}');
  const coreSrc = fs.readFileSync(path.join(ROOT, 'lib', 'meter-core.js'), 'utf8');
  const fspSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'), 'utf8');

  const fspHtml = templateSrc
    .slice(templateSrc.indexOf('<div id="fsp-root"'), templateSrc.lastIndexOf('</div>', templateSrc.indexOf('<div id="pane-ctx-settings"')));

  // Extract REAL runMenuThemeSceneTransition + helpers verbatim from src/renderer/main.js
  const sceneStart = mainSrc.indexOf('  let menuBarThemeSwitch = null;');
  const sceneEnd = mainSrc.indexOf('  function findHostMenuBarRow()', sceneStart);
  assert.ok(sceneStart > 0 && sceneEnd > sceneStart, 'Must extract real runMenuThemeSceneTransition block from main.js');
  const realSceneBlock = mainSrc.slice(sceneStart, sceneEnd);

  // Extract REAL session-tabs CSS verbatim from src/renderer/main.js
  const tabsCssStart = mainSrc.indexOf('[data-om-session-tabs="true"] {');
  const tabsCssEnd = mainSrc.indexOf('.om-st-tab-ico {', tabsCssStart);
  assert.ok(tabsCssStart > 0 && tabsCssEnd > tabsCssStart, 'Must extract real session-tabs CSS from main.js');
  const realSessionTabsCss = mainSrc.slice(tabsCssStart, tabsCssEnd);

  const nowMs = Date.now(), baseTs = nowMs - 3600000;
  const calls = Array.from({ length: 120 }, (_, k) => ({
    callId: `req-${k + 1}`, stepIndex: (k + 1) * 2, turnIndex: Math.floor(k / 10) + 1,
    timestamp: baseTs + k * 400, model: k % 2 ? 'claude-sonnet-4-6' : 'gemini-2.5-pro',
    inputTokens: 6000 + (k % 5) * 500, cacheCreationInputTokens: 2000, cacheReadTokens: 16000,
    outputTokens: 900, thinkingTokens: 450, contextWindowTokens: 32000 + (k % 15) * 1200,
    ttftSec: 0.45, streamingSec: 1.4, durationSec: 2.1, streamingTps: 65, status: 'completed', agentRole: 'main'
  }));
  const turns = Array.from({ length: 12 }, (_, ti) => ({
    turnIndex: ti + 1, stepIndex: (ti + 1) * 20, userSummary: `Turn ${ti + 1}`, calls: calls.slice(ti * 10, (ti + 1) * 10)
  }));
  const payload = {
    timeline: {
      cascadeId: 'fast-switch-e2e', sessionTitle: 'Fast Switch E2E', turns,
      contextFromDb: { source: 'host_db', usedTokens: 96000, maxTokens: 512000, groups: [{ key: 'dialogue', label: 'Dialogue', tokens: 96000 }] }
    },
    ipcLatencyMs: 2.0,
    latest: { cascadeId: 'fast-switch-e2e', tokens: 96000, maxTokens: 512000, model: 'claude-sonnet-4-6', isStreaming: false }
  };

  const server = http.createServer((req, res) => {
    const map = {
      '/core.js': coreSrc,
      '/i18n.js': i18nSrc,
      '/fsp.js': fspSrc,
      '/tri.js': triSrc,
      '/hstrip.js': hstripSrc,
      '/status-pill.js': statusPillSrc,
      '/sidebar-status.js': sidebarStatusSrc,
      '/insights.js': insightsSrc
    };
    if (map[req.url]) {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(map[req.url]);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html>
<html data-theme="dark">
<head>
<meta charset="utf-8" />
<style id="host-theme-sheet">:root{--background:#181818;--foreground:#ececef;--sidebar:#1b1b1d;--card:#222225;--border:rgba(255,255,255,0.12);--primary:#7849d1;}html,body{margin:0;padding:0;background:var(--background);color:var(--foreground);font:13px/1.4 system-ui,sans-serif;}#topbar-slot{display:flex;align-items:center;height:36px;padding:0 12px;background:var(--sidebar);}#layout{display:flex;height:824px;width:1280px;}#sidebar{width:260px;flex:none;background:var(--sidebar);padding:8px;box-sizing:border-box;overflow:auto;}#main-col{flex:1;position:relative;display:flex;flex-direction:column;min-width:0;}#host-wrap{flex:1;overflow:auto;position:relative;padding-top:40px;box-sizing:border-box;}</style>
<style id="session-tabs-css">${realSessionTabsCss}</style>
</head>
<body data-fixture="ready">
  <div id="topbar-slot"></div>
  <div id="layout">
    <aside id="sidebar" data-testid="conversation-list-sidebar">
      <div id="conv-list">
        <div data-testid="conversation-row-sidebar" data-session-id="c-1"><span>会话 1</span></div>
        <div data-testid="conversation-row-sidebar" data-session-id="c-2"><span>会话 2</span></div>
        <div data-testid="conversation-row-sidebar" data-session-id="c-3"><span>会话 3</span></div>
        <div data-testid="conversation-row-sidebar" data-session-id="c-4"><span>会话 4</span></div>
      </div>
    </aside>
    <div id="main-col">
      <div id="session-tabs-host" data-om-session-tabs="true" data-theme="dark">
        <div class="om-st-tablist" role="tablist">
          <button type="button" class="om-st-tab" aria-selected="false">对话</button>
          <button type="button" class="om-st-tab" aria-selected="false">上下文解剖</button>
          <button type="button" class="om-st-tab" data-om-tab="studio" aria-selected="true">完整工作台</button>
        </div>
      </div>
      <div id="host-wrap"></div>
    </div>
  </div>
  <script src="/core.js"></script>
  <script src="/i18n.js"></script>
  <script src="/hstrip.js"></script>
  <script src="/status-pill.js"></script>
  <script src="/sidebar-status.js"></script>
  <script src="/fsp.js"></script>
  <script src="/tri.js"></script>
  <script src="/insights.js"></script>
</body>
</html>`);
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  t.after(() => { server.close(); server.closeAllConnections(); });
  const origin = `http://127.0.0.1:${server.address().port}`;

  const proc = spawn(browser, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--window-size=1280,860', `${origin}/`
  ], { stdio: 'ignore', windowsHide: true });
  let cdp;
  const closed = new Promise((resolve) => proc.once('close', resolve));
  t.after(async () => {
    if (cdp) { try { await Promise.race([closed, cdp.send('Browser.close').catch(() => {})]); } catch { } cdp.close(); }
    if (proc.pid && proc.exitCode === null && proc.signalCode === null) proc.kill();
    proc.unref();
  });

  const deadline = Date.now() + 15000;
  while (!cdp && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 75));
    try {
      const port = Number(fs.readFileSync(path.join(dir, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
      if (!port) continue;
      const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1500) })).json();
      const tab = tabs.find((e) => e.type === 'page' && e.url === `${origin}/`);
      if (tab) cdp = new CdpClient(tab.webSocketDebuggerUrl);
    } catch { }
  }
  assert.ok(cdp, 'Chromium DevTools target must attach');
  await cdp.connect();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await waitForPageReady(
    cdp,
    'document.body?.dataset.fixture === "ready" && Boolean(window.__AGFullSessionPanel) && Boolean(window.AGThemeTriSwitch) && Boolean(window.AGSidebarStatus) && Boolean(window.AGInsightsAndViews)',
    25000
  );

  // Bootstrap real production runtime inside the Chromium page
  const boot = await cdp.evaluate(`(async () => {
    const OrigMO = window.MutationObserver;
    let liveMoCount = 0;
    window.MutationObserver = function InstrumentedMutationObserver(cb) {
      const inst = new OrigMO(cb);
      let connected = false;
      const origObserve = inst.observe.bind(inst);
      const origDisconnect = inst.disconnect.bind(inst);
      inst.observe = (...args) => {
        if (!connected) { connected = true; liveMoCount += 1; }
        return origObserve(...args);
      };
      inst.disconnect = () => {
        if (connected) { connected = false; liveMoCount = Math.max(0, liveMoCount - 1); }
        return origDisconnect();
      };
      return inst;
    };
    window.__getLiveMoCount = () => liveMoCount;

    const hostWrap = document.getElementById('host-wrap');
    const host = document.createElement('div');
    host.id = 'ag-e2e-host';
    host.setAttribute('data-theme', 'dark');
    host.style.cssText = 'display:block;width:100%;min-height:100%;';
    hostWrap.appendChild(host);
    const shadow = host.attachShadow({ mode: 'open' });
    const styleEl = document.createElement('style');
    styleEl.textContent = ${JSON.stringify(stylesSrc + '\n:host{display:block!important;width:100%!important;height:auto!important;margin:0!important;}#fsp-root{width:100%;}')};
    shadow.appendChild(styleEl);
    const panelEl = document.createElement('div');
    panelEl.id = 'panel';
    panelEl.innerHTML = ${JSON.stringify(fspHtml)};
    shadow.appendChild(panelEl);

    const state = { disposed: false };
    const activeDisposers = new Set();
    const el = (id) => shadow.getElementById(id);
    const panelOpen = true;
    const sessionTabsHostEl = document.getElementById('session-tabs-host');
    const syncHostChatCanvasBg = () => '';
    const syncHostTypographyCssVars = () => {};
    const syncSessionStatusPill = () => {};

    window.AGStatusPill?.ensureStatusPillStyles?.(document);
    const sbMem = new Map();
    const sbStorage = {
      getItem: (k) => sbMem.get(k) ?? null,
      setItem: (k, v) => sbMem.set(k, String(v)),
      removeItem: (k) => sbMem.delete(k)
    };
    const nowTs = Date.now();
    sbStorage.setItem(window.AGStatusPill.STATUS_STORAGE_KEY, JSON.stringify({
      'c-1': { status: 'in_review', updatedAt: nowTs },
      'c-2': { status: 'in_review', updatedAt: nowTs },
      'c-3': { status: 'blocked', updatedAt: nowTs },
      'c-4': { status: 'blocked', updatedAt: nowTs }
    }));
    const sidebarStatusCtrl = window.AGSidebarStatus.createSidebarStatusController({
      document,
      window,
      lang: 'zh-CN',
      theme: 'dark',
      storage: sbStorage,
      enabled: true,
      showFilterBar: true
    });
    sidebarStatusCtrl.start();
    sidebarStatusCtrl.syncAll();

    const fullSessionPanelCtrl = window.__AGFullSessionPanel.createFullSessionPanelController({
      getShadowRoot: () => shadow,
      getHostEl: () => host,
      getPanelEl: () => hostWrap,
      t: (k, v) => t(k, v),
      getLang: () => 'zh-CN',
      isLightTheme: () => host.getAttribute('data-theme') === 'light',
      isRtl: () => false,
      onTriggerRescan: () => {},
      onPersistLayout: () => {}
    });
    fullSessionPanelCtrl.mount();
    fullSessionPanelCtrl.loadPreset('all');
    fullSessionPanelCtrl.updateData(${JSON.stringify(payload)});
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

    const HOST_PRESETS = {
      dark: {
        mode: 'dark', bg: '#181818', fg: '#ececef', sidebar: '#1b1b1d', card: '#222225', border: 'rgba(255,255,255,0.12)', primary: '#7849d1',
        seeds: { background: '#181818', foreground: '#ececef', card: '#222225', sidebar: '#1b1b1d', border: 'rgba(255,255,255,0.12)', primary: '#7849d1' }
      },
      light: {
        mode: 'light', bg: '#f7f7f8', fg: '#18181b', sidebar: '#f4f4f5', card: '#ffffff', border: 'rgba(15,23,42,0.12)', primary: '#3274f6',
        seeds: { background: '#f7f7f8', foreground: '#18181b', card: '#ffffff', sidebar: '#f4f4f5', border: 'rgba(15,23,42,0.12)', primary: '#3274f6' }
      }
    };

    window.__sim = {
      rpcDelayMs: 45,
      domFlipDelayMs: 10,
      flipMode: 'attr+sheet', // 'attr+sheet' | 'head-only' | 'never'
      hangRpc: false,
      stockEmptySeeds: false,
      rpcCalls: [],
      hostFlipLog: [],
      lastHostFlipAt: 0,
      activeRpc: 0,
      maxConcurrentRpc: 0
    };

    const applyHostDomTheme = (targetMode, modeKind = 'attr+sheet') => {
      const p = HOST_PRESETS[targetMode] || HOST_PRESETS.dark;
      const sheet = document.getElementById('host-theme-sheet');
      sheet.textContent = ':root{--background:' + p.bg + ';--foreground:' + p.fg + ';--sidebar:' + p.sidebar + ';--card:' + p.card + ';--border:' + p.border + ';--primary:' + p.primary + ';}html,body{margin:0;padding:0;background:var(--background);color:var(--foreground);font:13px/1.4 system-ui,sans-serif;}#topbar-slot{display:flex;align-items:center;height:36px;padding:0 12px;background:var(--sidebar);}#layout{display:flex;height:824px;width:1280px;}#sidebar{width:260px;flex:none;background:var(--sidebar);padding:8px;box-sizing:border-box;overflow:auto;}#main-col{flex:1;position:relative;display:flex;flex-direction:column;min-width:0;}#host-wrap{flex:1;overflow:auto;position:relative;padding-top:40px;box-sizing:border-box;}';
      if (modeKind === 'head-only') {
        document.documentElement.removeAttribute('data-theme');
        document.body.removeAttribute('data-theme');
      } else {
        document.documentElement.setAttribute('data-theme', p.mode);
      }
      const flipAt = performance.now();
      window.__sim.lastHostFlipAt = flipAt;
      window.__sim.hostFlipLog.push({ mode: p.mode, at: flipAt });
    };

    const emptySeedBag = () => ({
      preset: null, background: null, foreground: null, foregroundOverride: null,
      primary: null, primaryForegroundOverride: null, card: null, sidebar: null, border: null, cardBorder: null
    });

    window.contextMeterAPI = {
      hostTheme: async (req) => {
        if (req.action === 'set') {
          window.__sim.rpcCalls.push({ mode: req.mode, at: performance.now() });
          window.__sim.activeRpc += 1;
          if (window.__sim.activeRpc > window.__sim.maxConcurrentRpc) window.__sim.maxConcurrentRpc = window.__sim.activeRpc;
          if (window.__sim.hangRpc) {
            return await new Promise(() => {}); // intentionally never resolves!
          }
          await new Promise((r) => setTimeout(r, window.__sim.rpcDelayMs));
          window.__sim.activeRpc = Math.max(0, window.__sim.activeRpc - 1);
          if (window.__sim.flipMode !== 'never') {
            const fm = window.__sim.flipMode;
            const autoTarget = window.matchMedia?.('(prefers-color-scheme: light)')?.matches ? 'light' : 'dark';
            const target = req.mode === 'auto' ? autoTarget : req.mode;
            if (window.__sim.domFlipDelayMs <= 0) {
              applyHostDomTheme(target, fm);
            } else {
              setTimeout(() => applyHostDomTheme(target, fm), window.__sim.domFlipDelayMs);
            }
          }
          return window.__sim.stockEmptySeeds
            ? { ok: true, mode: req.mode, seedsLight: emptySeedBag(), seedsDark: emptySeedBag(), accentLight: null, accentDark: null }
            : {
              ok: true,
              mode: req.mode,
              seedsLight: HOST_PRESETS.light.seeds,
              seedsDark: HOST_PRESETS.dark.seeds,
              accentLight: HOST_PRESETS.light.primary,
              accentDark: HOST_PRESETS.dark.primary
            };
        }
        return window.__sim.stockEmptySeeds
          ? { ok: true, mode: document.documentElement.getAttribute('data-theme') || 'dark', seedsLight: emptySeedBag(), seedsDark: emptySeedBag(), accentLight: null, accentDark: null }
          : {
            ok: true,
            mode: document.documentElement.getAttribute('data-theme') || 'dark',
            seedsLight: HOST_PRESETS.light.seeds,
            seedsDark: HOST_PRESETS.dark.seeds,
            accentLight: HOST_PRESETS.light.primary,
            accentDark: HOST_PRESETS.dark.primary
          };
      }
    };

    window.__AGHostThemeConfig = {
      seedsDark: HOST_PRESETS.dark.seeds,
      seedsLight: HOST_PRESETS.light.seeds,
      accentDark: HOST_PRESETS.dark.primary,
      accentLight: HOST_PRESETS.light.primary
    };

    ${colorsSrc}
    ${realSceneBlock}

    menuBarThemeSwitch = AGThemeTriSwitch.mount({
      document,
      window,
      labels: { group: 'Theme', dark: 'Dark', auto: 'System', light: 'Light' },
      getMode: () => currentThemeMode,
      getEffective: () => resolveTheme(),
      getTargetTokens: (eff) => getCachedTargetThemeTokensForSwitch(eff),
      onSelect: (mode) => {
        window.__lastSelectT0 = performance.now();
        return runMenuThemeSceneTransition(mode);
      },
      onDragProgress: (p, mode) => previewMenuThemeWash(p, mode),
      onDragCancel: () => cancelMenuThemeWashPreview()
    });
    document.getElementById('topbar-slot').appendChild(menuBarThemeSwitch.host);
    currentThemeMode = 'dark';
    applyTheme();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

    const parseColorRgb = (cssStr) => {
      const s = String(cssStr || '').trim();
      const srgbM = s.match(/^color\\(\\s*srgb\\s+([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)(?:\\s*\\/\\s*([\\d.]+%?))?\\s*\\)$/i);
      if (srgbM) {
        return [Number(srgbM[1]) * 255, Number(srgbM[2]) * 255, Number(srgbM[3]) * 255];
      }
      const rgb = window.AGThemeTriSwitch?.parseColor?.(s);
      return (rgb && rgb.length >= 3) ? [Number(rgb[0]), Number(rgb[1]), Number(rgb[2])] : null;
    };
    const parseRgbLum = (cssStr) => {
      const rgb = parseColorRgb(cssStr);
      if (!rgb) return -1;
      const ch = (v) => { const c = Number(v) / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
      return 0.2126 * ch(rgb[0]) + 0.7152 * ch(rgb[1]) + 0.0722 * ch(rgb[2]);
    };
    const contrastRatioCss = (fgCss, bgCss) => {
      const l1 = parseRgbLum(fgCss);
      const l2 = parseRgbLum(bgCss);
      if (l1 < 0 || l2 < 0) return -1;
      const hi = Math.max(l1, l2);
      const lo = Math.min(l1, l2);
      return (hi + 0.05) / (lo + 0.05);
    };

    window.__e2e = {
      host, shadow, hostWrap, sessionTabsHostEl, sidebarStatusCtrl, fullSessionPanelCtrl, menuBarThemeSwitch,
      parseRgbLum,
      contrastRatioCss,
      getSwitchCoords: () => {
        const track = menuBarThemeSwitch.host.shadowRoot.querySelector('.track');
        const r = track.getBoundingClientRect();
        return {
          cy: r.top + r.height / 2,
          darkX: r.left + r.width * 0.16,
          autoX: r.left + r.width * 0.50,
          lightX: r.left + r.width * 0.84
        };
      },
      snapshotUi: () => {
        const cards = Array.from(shadow.querySelectorAll('.fsp-card'));
        const fspRoot = shadow.getElementById('fsp-root');
        const tabList = sessionTabsHostEl.querySelector('.om-st-tablist');
        const filterWrap = sidebarStatusCtrl.getFilterBarEl();
        const attChip = filterWrap ? filterWrap.querySelector('.ag-sb-filter-chip.is-attention') : null;
        const track = menuBarThemeSwitch.host.shadowRoot.querySelector('.track');
        const trackBoxShadow = track ? getComputedStyle(track).boxShadow : '';
        return {
          hostTheme: host.getAttribute('data-theme'),
          hostAccent: host.style.getPropertyValue('--ag-host-accent').trim().toLowerCase(),
          fspRootLight: fspRoot?.classList.contains('th-light') || false,
          fspRootDark: fspRoot?.classList.contains('th-dark') || false,
          allCardsLight: cards.length >= 10 && cards.every((c) => c.classList.contains('th-light') && !c.classList.contains('th-dark')),
          allCardsDark: cards.length >= 10 && cards.every((c) => c.classList.contains('th-dark') && !c.classList.contains('th-light')),
          cardCount: cards.length,
          fspRefreshCalls: fullSessionPanelCtrl.getThemePerfStats().refreshThemeOnlyCalls,
          sessionTabsTheme: sessionTabsHostEl.getAttribute('data-theme'),
          sessionTabsVarBg: sessionTabsHostEl.style.getPropertyValue('--om-st-bg'),
          sessionTabsComputedBg: tabList ? getComputedStyle(tabList).backgroundColor : '',
          sessionTabsComputedLum: tabList ? parseRgbLum(getComputedStyle(tabList).backgroundColor) : -1,
          sidebarFilterTheme: filterWrap ? filterWrap.getAttribute('data-theme') : null,
          attentionText: attChip ? attChip.textContent.trim() : '',
          attentionColor: attChip ? getComputedStyle(attChip).color : '',
          sliderMode: menuBarThemeSwitch.host.getAttribute('data-mode'),
          sliderEff: menuBarThemeSwitch.host.getAttribute('data-effective'),
          sliderSyncing: menuBarThemeSwitch.host.getAttribute('data-syncing') === 'true',
          sliderAriaBusy: menuBarThemeSwitch.host.shadowRoot?.querySelector('.track')?.getAttribute('aria-busy') === 'true',
          fspThemeSyncing: fspRoot?.getAttribute('data-theme-syncing') === 'true',
          sliderTrackVar: menuBarThemeSwitch.host.style.getPropertyValue('--track-bg'),
          sliderState: menuBarThemeSwitch.getState(),
          trackBoxShadow,
          hasFocusRing: /0px 0px 0px [1-9]\\d*(?:\\.\\d+)?px/.test(trackBoxShadow),
          hasWash: Boolean(document.querySelector('[data-ag-theme-wash]')),
          isTransitioningAttr: document.documentElement.hasAttribute('data-ag-theme-transitioning'),
          isThemeTransitionActive: Boolean(isThemeTransitionActive),
          atomicHoldActive: Boolean(atomicHostSyncHold),
          inFlightHostThemeWriteCount,
          activeHostFlipObserverCount,
          liveMoCount: window.__getLiveMoCount(),
          rpcStats: getHostThemeRpcStats(),
          hostDocTheme: document.documentElement.getAttribute('data-theme'),
          hostBodyLum: parseRgbLum(getComputedStyle(document.body).backgroundColor)
        };
      },
      waitUntil: async (predFn, timeoutMs = 2000) => {
        const t0 = performance.now();
        while (performance.now() - t0 < timeoutMs) {
          if (predFn()) return performance.now() - t0;
          await new Promise((r) => setTimeout(r, 4));
        }
        return -1;
      },
      resetSim: () => {
        window.__sim.rpcCalls.length = 0;
        window.__sim.hostFlipLog.length = 0;
        window.__sim.lastHostFlipAt = 0;
        window.__sim.activeRpc = 0;
        window.__sim.maxConcurrentRpc = 0;
        window.__sim.hangRpc = false;
        resetHostThemeRpcQueueForTest();
      },
      triggerMode: (m) => menuBarThemeSwitch.choose(m),
      applyHostDomTheme,
      setPresetColors: (mode, bgHex) => {
        if (HOST_PRESETS[mode]) {
          HOST_PRESETS[mode].bg = bgHex;
          HOST_PRESETS[mode].seeds.background = bgHex;
          window.__AGHostThemeConfig = {
            seedsDark: HOST_PRESETS.dark.seeds,
            seedsLight: HOST_PRESETS.light.seeds,
            accentDark: HOST_PRESETS.dark.primary,
            accentLight: HOST_PRESETS.light.primary
          };
          applyHostThemeConfigSnapshot({
            ok: true,
            seedsDark: HOST_PRESETS.dark.seeds,
            seedsLight: HOST_PRESETS.light.seeds,
            accentDark: HOST_PRESETS.dark.primary,
            accentLight: HOST_PRESETS.light.primary
          });
        }
      },
      runMenuThemeSceneTransition,
      setPluginThemeMode,
      enqueueSingleFlightHostThemeWrite,
      applyTheme,
      applyHostThemeConfigSnapshot,
      cancelOptimisticFspThemeRaf,
      getOptimisticFspThemeRaf: () => optimisticFspThemeRaf,
      setThemeModeLocal: (m) => { currentThemeMode = m; },
      clearHostConfigSeedsForStockTest: () => {
        const empty = emptySeedBag();
        window.__AGHostThemeConfig = { seedsDark: empty, seedsLight: empty, accentDark: null, accentLight: null };
        applyHostThemeConfigSnapshot({ ok: true, seedsDark: empty, seedsLight: empty, accentDark: null, accentLight: null });
      },
      restorePresetHostConfig: () => {
        window.__AGHostThemeConfig = {
          seedsDark: HOST_PRESETS.dark.seeds,
          seedsLight: HOST_PRESETS.light.seeds,
          accentDark: HOST_PRESETS.dark.primary,
          accentLight: HOST_PRESETS.light.primary
        };
        applyHostThemeConfigSnapshot({
          ok: true,
          seedsDark: HOST_PRESETS.dark.seeds,
          seedsLight: HOST_PRESETS.light.seeds,
          accentDark: HOST_PRESETS.dark.primary,
          accentLight: HOST_PRESETS.light.primary
        });
      },
      setDarkInstant: () => {
        cancelActiveHostFlip();
        clearThemeTransitionWatchdog();
        resetHostThemeRpcQueueForTest();
        applyHostDomTheme('dark', 'attr+sheet');
        currentThemeMode = 'dark';
        applyTheme();
        menuBarThemeSwitch.sync('dark', 'dark');
        menuBarThemeSwitch.refreshPalette(true, 'dark');
      }
    };
    return window.__e2e.snapshotUi();
  })()`);

  assert.equal(boot.cardCount >= 10, true, `Expected >=10 FSP cards mounted, got ${boot.cardCount}`);
  assert.equal(boot.hostTheme, 'dark');
  assert.equal(boot.sidebarFilterTheme, 'dark');
  assert.equal(boot.attentionText.includes('4'), true, `Sidebar status filter bar must show 4 attention items, got "${boot.attentionText}"`);

  const coords = await cdp.evaluate('window.__e2e.getSwitchCoords()');
  const mouseClick = async (x, y) => {
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  };

  // === 1. Zero Plugin-Ahead Tear + Host-Synchronized Atomic Commit (rpc=60ms, domFlip=80ms -> host flips ~140ms) + 0 Muddy Wash + 0 Focus Ring ===
  await cdp.evaluate(`(() => {
    window.__e2e.resetSim();
    window.__sim.rpcDelayMs = 60;
    window.__sim.domFlipDelayMs = 80; // host flips at ~140ms
    window.__sim.flipMode = 'attr+sheet';
    window.__stage1 = {
      beforeRefreshCalls: window.__e2e.fullSessionPanelCtrl.getThemePerfStats().refreshThemeOnlyCalls,
      paletteEvents: 0,
      innerHtmlSets: 0,
      preFlipSnap: null,
      commitAt: -1,
      commitSnap: null,
      settleElapsedMs: -1,
      settleSnap: null
    };
    window.__stage1OnPalette = () => {
      window.__stage1.paletteEvents += 1;
      window.__stage1.paletteAt = performance.now();
      // Measure exact post-commit completion on the same turn microtask (0 Windows setTimeout 15.6ms jitter)
      queueMicrotask(() => {
        if (window.__stage1.commitAt >= 0) return;
        const tPreSnap = performance.now();
        const s = window.__e2e.snapshotUi();
        const tPostSnap = performance.now();
        const delta = s.fspRefreshCalls - window.__stage1.beforeRefreshCalls;
        if (s.hostTheme === 'light'
          && s.fspRootLight
          && s.allCardsLight
          && s.sessionTabsTheme === 'light'
          && s.sessionTabsComputedLum > 0.7
          && s.sidebarFilterTheme === 'light'
          && s.hostAccent === '#3274f6'
          && delta >= 1) {
          window.__stage1.commitAt = tPreSnap;
          window.__stage1.snapCostMs = tPostSnap - tPreSnap;
          window.__stage1.commitSnap = s;
        }
      });
    };
    window.addEventListener('ag-host-theme-palette-change', window.__stage1OnPalette);
    const track = window.__e2e.menuBarThemeSwitch.host.shadowRoot.querySelector('.track');
    track.addEventListener('pointerup', () => {
      const t0 = performance.now();
      window.__stage1.t0 = t0;
      setTimeout(() => {
        window.__stage1.preFlipSnap = window.__e2e.snapshotUi();
      }, 40);
      const pollSettle = () => {
        const s2 = window.__e2e.snapshotUi();
        if (window.__stage1.commitAt >= 0
          && !s2.hasWash
          && !s2.isThemeTransitionActive
          && !s2.isTransitioningAttr
          && !s2.sliderState.animating
          && !s2.sliderState.thumbAnimating) {
          window.__stage1.settleElapsedMs = performance.now() - t0;
          window.__stage1.settleSnap = s2;
          return;
        }
        if (performance.now() - t0 < 1500) setTimeout(pollSettle, 8);
      };
      setTimeout(pollSettle, 150);
    }, { once: true });
  })()`);
  await mouseClick(coords.lightX, coords.cy);
  const atomicRes = await cdp.evaluate(`(async () => {
    await window.__e2e.waitUntil(() => window.__stage1.settleElapsedMs >= 0, 1800);
    await new Promise((r) => setTimeout(r, 120));
    window.removeEventListener('ag-host-theme-palette-change', window.__stage1OnPalette);
    const finalSnap = window.__e2e.snapshotUi();
    return {
      preFlipSnap: window.__stage1.preFlipSnap,
      hostFlipAt: window.__sim.lastHostFlipAt,
      paletteAt: window.__stage1.paletteAt || -1,
      commitAt: window.__stage1.commitAt,
      paletteDeltaMs: (window.__stage1.paletteAt > 0 && window.__sim.lastHostFlipAt > 0)
        ? (window.__stage1.paletteAt - window.__sim.lastHostFlipAt) : 9999,
      snapCostMs: window.__stage1.snapCostMs || -1,
      commitDeltaAfterHostFlipMs: (window.__stage1.commitAt > 0 && window.__sim.lastHostFlipAt > 0)
        ? (window.__stage1.commitAt - window.__sim.lastHostFlipAt) : 9999,
      totalToCommitMs: window.__stage1.commitAt > 0 ? (window.__stage1.commitAt - window.__stage1.t0) : 9999,
      settleElapsedMs: window.__stage1.settleElapsedMs,
      commitSnap: window.__stage1.commitSnap,
      settleSnap: window.__stage1.settleSnap,
      finalFspRefreshDelta: finalSnap.fspRefreshCalls - window.__stage1.beforeRefreshCalls,
      paletteEvents: window.__stage1.paletteEvents
    };
  })()`);

  console.log('[E2E-ATOMIC-SYNC]', JSON.stringify({
    preFlipPlugin: atomicRes.preFlipSnap?.hostTheme,
    preFlipHost: atomicRes.preFlipSnap?.hostDocTheme,
    preFlipWash: atomicRes.preFlipSnap?.hasWash,
    preFlipSlider: atomicRes.preFlipSnap?.sliderMode,
    commitDeltaAfterHostFlipMs: Number(atomicRes.commitDeltaAfterHostFlipMs.toFixed(1)),
    paletteDeltaMs: Number(atomicRes.paletteDeltaMs.toFixed(1)),
    snapCostMs: Number(atomicRes.snapCostMs.toFixed(1)),
    totalToCommitMs: Number(atomicRes.totalToCommitMs.toFixed(1)),
    settleElapsedMs: Number(atomicRes.settleElapsedMs.toFixed(1)),
    fspRefreshDelta: atomicRes.finalFspRefreshDelta,
    paletteEvents: atomicRes.paletteEvents,
    attentionColorAtCommit: atomicRes.commitSnap?.attentionColor
  }));
  assert.ok(atomicRes.preFlipSnap, 'Must capture t=40ms pre-host-flip snapshot');
  assert.equal(atomicRes.preFlipSnap.hostDocTheme, 'dark', 'Host DOM must still be dark at t=40ms (before 140ms flip)');
  assert.equal(atomicRes.preFlipSnap.hostTheme, 'dark', 'ZERO plugin-ahead tearing: plugin host must stay dark before host flips');
  assert.equal(atomicRes.preFlipSnap.allCardsDark, true, 'ZERO plugin-ahead tearing: all 12 FSP cards must stay dark before host flips');
  assert.equal(atomicRes.preFlipSnap.sessionTabsTheme, 'dark', 'ZERO plugin-ahead tearing: floating session tabs must stay dark before host flips');
  assert.equal(atomicRes.preFlipSnap.sidebarFilterTheme, 'dark', 'ZERO plugin-ahead tearing: sidebar status filter bar must stay dark before host flips');
  assert.equal(atomicRes.preFlipSnap.hasWash, false, 'ZERO muddy grey wash overlay during click switch');
  assert.equal(atomicRes.preFlipSnap.sliderMode, 'light', 'Topbar slider must already respond at t=0ms');
  assert.equal(atomicRes.preFlipSnap.sliderSyncing, true, 'Topbar slider must immediately show data-syncing="true" feedback during host sync hold');
  assert.equal(atomicRes.preFlipSnap.sliderAriaBusy, true, 'Topbar slider track must expose aria-busy="true" while syncing');
  assert.equal(atomicRes.preFlipSnap.fspThemeSyncing, true, 'Full Workbench must immediately show subtle top sync feedback bar while waiting for host flip');
  assert.equal(atomicRes.preFlipSnap.hasFocusRing, false, 'Mouse click must NOT show focus ring');
  assert.ok(
    atomicRes.commitDeltaAfterHostFlipMs >= -2 && atomicRes.commitDeltaAfterHostFlipMs <= 35,
    `Atomic commit must flip ALL plugin surfaces + visible canvases within <=35ms of host flip (got ${atomicRes.commitDeltaAfterHostFlipMs.toFixed(1)}ms)`
  );
  assert.ok(atomicRes.settleElapsedMs >= 0 && atomicRes.settleElapsedMs <= 300, `End-to-end atomic switch settle must be <=300ms (got ${atomicRes.settleElapsedMs.toFixed(1)}ms)`);
  assert.equal(atomicRes.commitSnap.hostAccent, '#3274f6', 'Atomic commit must immediately set Light accent #3274f6');
  assert.equal(atomicRes.commitSnap.sliderSyncing, false, 'Topbar slider syncing feedback must clear immediately on atomic commit');
  assert.equal(atomicRes.commitSnap.fspThemeSyncing, false, 'Full Workbench syncing hairline must clear immediately on atomic commit');
  assert.equal(atomicRes.commitSnap.attentionColor, 'rgb(185, 28, 28)', 'Attention chip text must flip atomically to light-mode #b91c1c');
  assert.equal(atomicRes.settleSnap.hasWash, false);
  assert.equal(atomicRes.settleSnap.hasFocusRing, false);
  assert.equal(atomicRes.finalFspRefreshDelta, 1, `Strictly 1 FSP redraw per switch (got ${atomicRes.finalFspRefreshDelta})`);
  assert.equal(atomicRes.paletteEvents, 1, `Strictly 1 palette event per switch (got ${atomicRes.paletteEvents})`);

  // === 2. Keyboard navigation MUST preserve :focus-visible ring ===
  await cdp.evaluate('window.__e2e.menuBarThemeSwitch.focusOption("light");');
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
  await new Promise((r) => setTimeout(r, 180));
  const kbFocusRes = await cdp.evaluate('window.__e2e.snapshotUi()');
  assert.equal(kbFocusRes.hasFocusRing, true, `Keyboard ArrowLeft navigation MUST show accessible :focus-visible ring (boxShadow=${kbFocusRes.trackBoxShadow})`);
  await cdp.evaluate('document.activeElement?.blur?.(); window.__e2e.menuBarThemeSwitch.host.shadowRoot.activeElement?.blur?.();');
  await new Promise((r) => setTimeout(r, 260));

  // === 3. <head> <style>-only flip wakes atomic commit immediately (<=300ms) & worst-case (never flips) settles <=480ms ===
  const headAndWorstRes = await cdp.evaluate(`(async () => {
    window.__e2e.setDarkInstant();
    await new Promise((r) => setTimeout(r, 160));
    window.__e2e.resetSim();
    window.__sim.rpcDelayMs = 40;
    window.__sim.domFlipDelayMs = 15;
    window.__sim.flipMode = 'head-only';
    const tHead0 = performance.now();
    window.__e2e.triggerMode('light');
    const headWait = await window.__e2e.waitUntil(() => {
      const s = window.__e2e.snapshotUi();
      return s.hostTheme === 'light' && !s.hasWash && !s.isThemeTransitionActive && !s.sliderState.animating;
    }, 1200);
    const headSettleMs = performance.now() - tHead0;

    // Worst-case: host NEVER flips DOM -> bounded fallback (320ms) commits plugin state cleanly <=480ms
    window.__e2e.setDarkInstant();
    await new Promise((r) => setTimeout(r, 160));
    window.__e2e.resetSim();
    window.__sim.rpcDelayMs = 40;
    window.__sim.flipMode = 'never';
    const tWorst0 = performance.now();
    window.__e2e.triggerMode('light');
    const worstWait = await window.__e2e.waitUntil(() => {
      const s = window.__e2e.snapshotUi();
      return s.hostTheme === 'light' && !s.hasWash && !s.isThemeTransitionActive && !s.sliderState.animating;
    }, 1500);
    const worstSettleMs = performance.now() - tWorst0;
    const worstSnap = window.__e2e.snapshotUi();
    return { headWait, headSettleMs, worstWait, worstSettleMs, worstAccent: worstSnap.hostAccent, worstCardsLight: worstSnap.allCardsLight };
  })()`);
  console.log('[E2E-HEAD-AND-WORST]', JSON.stringify({
    headSettleMs: Number(headAndWorstRes.headSettleMs.toFixed(1)),
    worstSettleMs: Number(headAndWorstRes.worstSettleMs.toFixed(1)),
    worstAccent: headAndWorstRes.worstAccent
  }));
  assert.ok(headAndWorstRes.headWait >= 0 && headAndWorstRes.headSettleMs <= 300, `<head> <style>-only flip must wake atomic commit and settle <=300ms (got ${headAndWorstRes.headSettleMs.toFixed(1)}ms)`);
  assert.ok(headAndWorstRes.worstWait >= 0 && headAndWorstRes.worstSettleMs <= 480, `Worst-case (host never flips) must commit desired plugin state & settle <=480ms (got ${headAndWorstRes.worstSettleMs.toFixed(1)}ms)`);
  assert.equal(headAndWorstRes.worstAccent, '#3274f6', 'Fallback commit must still resolve Light target accent #3274f6');
  assert.equal(headAndWorstRes.worstCardsLight, true, 'Fallback commit must flip all 12 FSP cards to Light');

  // === 4. Anti-Inversion Rapid Reversal (reproducing recording 02.85s / 27.85s bug) ===
  // Click Light (rpc=200ms), then 80ms later click back to Dark -> RPC #1 finishes at 200ms & briefly flips host DOM to Light ->
  // Plugin MUST NEVER flip to stale Light; single-flight queue sends RPC #2 (Dark) sequentially -> both settle cleanly on Dark!
  const antiInvRes = await cdp.evaluate(`(async () => {
    window.__e2e.setDarkInstant();
    await new Promise((r) => setTimeout(r, 160));
    window.__e2e.resetSim();
    window.__sim.rpcDelayMs = 200;
    window.__sim.domFlipDelayMs = 0;
    window.__sim.flipMode = 'attr+sheet';
    const moBefore = window.__getLiveMoCount();

    const samples = [];
    let sampling = true;
    const sampleLoop = (async () => {
      while (sampling) {
        const s = window.__e2e.snapshotUi();
        samples.push({
          hostDoc: s.hostDocTheme,
          pluginHost: s.hostTheme,
          allCardsDark: s.allCardsDark,
          tabs: s.sessionTabsTheme,
          sidebar: s.sidebarFilterTheme,
          hasWash: s.hasWash
        });
        await new Promise((r) => setTimeout(r, 8));
      }
    })();

    window.__e2e.triggerMode('light');
    await new Promise((r) => setTimeout(r, 80));
    window.__e2e.triggerMode('dark');

    const settleWait = await window.__e2e.waitUntil(() => {
      const s = window.__e2e.snapshotUi();
      return window.__sim.rpcCalls.length >= 2
        && s.inFlightHostThemeWriteCount === 0
        && !s.isThemeTransitionActive
        && s.hostDocTheme === 'dark'
        && s.hostTheme === 'dark'
        && s.activeHostFlipObserverCount === 0;
    }, 2000);
    await new Promise((r) => setTimeout(r, 80));
    sampling = false;
    await sampleLoop;

    const finalSnap = window.__e2e.snapshotUi();
    return {
      settleWait,
      hostSawTransientLight: window.__sim.hostFlipLog.some((e) => e.mode === 'light'),
      stalePluginLightSamples: samples.filter((s) => s.pluginHost !== 'dark' || !s.allCardsDark || s.tabs !== 'dark' || s.sidebar !== 'dark'),
      washSamples: samples.filter((s) => s.hasWash),
      rpcCalls: window.__sim.rpcCalls.map((c) => c.mode),
      maxConcurrentRpc: window.__sim.maxConcurrentRpc,
      moDelta: finalSnap.liveMoCount - moBefore,
      activeHostFlipObserverCount: finalSnap.activeHostFlipObserverCount,
      finalHostTheme: finalSnap.hostTheme,
      finalDocTheme: finalSnap.hostDocTheme,
      finalCardsDark: finalSnap.allCardsDark
    };
  })()`);
  console.log('[E2E-ANTI-INVERSION]', JSON.stringify({
    hostSawTransientLight: antiInvRes.hostSawTransientLight,
    stalePluginLightCount: antiInvRes.stalePluginLightSamples.length,
    rpcCalls: antiInvRes.rpcCalls,
    maxConcurrentRpc: antiInvRes.maxConcurrentRpc,
    moDelta: antiInvRes.moDelta,
    final: `${antiInvRes.finalHostTheme}/${antiInvRes.finalDocTheme}`
  }));
  assert.ok(antiInvRes.settleWait >= 0, 'Anti-inversion rapid reversal must settle cleanly');
  assert.equal(antiInvRes.hostSawTransientLight, true, 'Test must genuinely reproduce RPC #1 transiently flipping host DOM to light');
  assert.equal(antiInvRes.stalePluginLightSamples.length, 0, `Plugin MUST NEVER flip to stale Light when late RPC #1 lands (bad samples: ${JSON.stringify(antiInvRes.stalePluginLightSamples.slice(0, 5))})`);
  assert.equal(antiInvRes.washSamples.length, 0, 'Rapid reversal must produce 0 muddy wash overlays');
  assert.deepEqual(antiInvRes.rpcCalls, ['light', 'dark'], `Single-flight queue must serialize strictly ['light', 'dark'], got ${JSON.stringify(antiInvRes.rpcCalls)}`);
  assert.equal(antiInvRes.maxConcurrentRpc, 1, `maxConcurrentRpc must be strictly 1, got ${antiInvRes.maxConcurrentRpc}`);
  assert.equal(antiInvRes.moDelta, 0, `0 leaked MutationObservers allowed, got delta=${antiInvRes.moDelta}`);
  assert.equal(antiInvRes.activeHostFlipObserverCount, 0);
  assert.equal(antiInvRes.finalHostTheme, 'dark');
  assert.equal(antiInvRes.finalDocTheme, 'dark');
  assert.equal(antiInvRes.finalCardsDark, true);

  // === 5. Decoupled UI Fallback (<=480ms) vs True Single-Flight RPC Lock (Slow 550ms RPC = maxConcurrent 1, NO premature double-RPC storm) + Hung RPC Recovery ===
  const watchdogRes = await cdp.evaluate(`(async () => {
    // 5A. Slow legitimate 550ms desktop RPC: UI commits & unblocks <=480ms WITHOUT releasing RPC flight lock or double-firing at 380ms
    window.__e2e.setDarkInstant();
    await new Promise((r) => setTimeout(r, 160));
    window.__e2e.resetSim();
    window.__sim.rpcDelayMs = 550;
    window.__sim.domFlipDelayMs = 0;
    window.__sim.flipMode = 'attr+sheet';
    const tSlow0 = performance.now();
    const slowP = window.__e2e.runMenuThemeSceneTransition('light');
    const uiReleaseWait = await window.__e2e.waitUntil(() => {
      const s = window.__e2e.snapshotUi();
      return s.hostTheme === 'light' && !s.isThemeTransitionActive && !s.isTransitioningAttr;
    }, 1000);
    const uiReleaseMs = performance.now() - tSlow0;
    await slowP;
    const slowPromiseMs = performance.now() - tSlow0;
    // Wait until t>=420ms (past old 380ms watchdog!) and verify NO premature 2nd RPC was launched
    const remainTo420 = Math.max(0, 420 - (performance.now() - tSlow0));
    if (remainTo420 > 0) await new Promise((r) => setTimeout(r, remainTo420));
    const rpcsAt420 = window.__sim.rpcCalls.map((c) => c.mode);
    const maxConcAt420 = window.__sim.maxConcurrentRpc;
    const inFlightAt420 = window.__e2e.snapshotUi().inFlightHostThemeWriteCount;
    // User clicks back to Dark while 550ms RPC #1 is STILL in-flight -> queued strictly sequentially (maxConcurrent===1)!
    window.__sim.rpcDelayMs = 20;
    window.__e2e.triggerMode('dark');
    await new Promise((r) => setTimeout(r, 30));
    const maxConcWhileQueued = window.__sim.maxConcurrentRpc;
    const rpcsWhileQueued = window.__sim.rpcCalls.map((c) => c.mode);
    const slowReconcileWait = await window.__e2e.waitUntil(() => {
      const s = window.__e2e.snapshotUi();
      return window.__sim.rpcCalls.length >= 2 && s.inFlightHostThemeWriteCount === 0 && s.hostDocTheme === 'dark' && s.hostTheme === 'dark';
    }, 1500);
    const afterSlowReconcile = window.__e2e.snapshotUi();
    const slow550 = {
      uiReleaseWait,
      uiReleaseMs,
      slowPromiseMs,
      rpcsAt420,
      maxConcAt420,
      inFlightAt420,
      maxConcWhileQueued,
      rpcsWhileQueued,
      slowReconcileWait,
      finalRpcs: window.__sim.rpcCalls.map((c) => c.mode),
      finalMaxConcurrent: window.__sim.maxConcurrentRpc,
      finalHostTheme: afterSlowReconcile.hostTheme,
      finalDocTheme: afterSlowReconcile.hostDocTheme
    };

    // 5B. Truly hung/never-resolving RPC: UI commits & Promise resolves <=480ms; hard timeout later unblocks recovery
    window.__AG_HOST_THEME_RPC_HARD_TIMEOUT_MS = 650;
    try {
      window.__e2e.setDarkInstant();
      await new Promise((r) => setTimeout(r, 160));
      window.__e2e.resetSim();
      window.__sim.hangRpc = true;
      window.__sim.flipMode = 'never';
      const tHung0 = performance.now();
      await window.__e2e.runMenuThemeSceneTransition('light');
      const hungPromiseMs = performance.now() - tHung0;
      const snapAfterHung = window.__e2e.snapshotUi();

      window.__sim.hangRpc = false;
      window.__sim.rpcDelayMs = 20;
      window.__sim.flipMode = 'attr+sheet';
      window.__e2e.triggerMode('dark');
      const recoveryWait = await window.__e2e.waitUntil(() => {
        const s = window.__e2e.snapshotUi();
        return s.hostTheme === 'dark' && s.hostDocTheme === 'dark' && !s.isThemeTransitionActive && s.inFlightHostThemeWriteCount === 0;
      }, 1800);
      const afterRecovery = window.__e2e.snapshotUi();
      return {
        slow550,
        hung: {
          hungPromiseMs,
          hostThemeAfterHung: snapAfterHung.hostTheme,
          isTransitionActiveAfterHung: snapAfterHung.isThemeTransitionActive,
          hasWashAfterHung: snapAfterHung.hasWash,
          recoveryWait,
          recoveredDocTheme: afterRecovery.hostDocTheme
        }
      };
    } finally {
      delete window.__AG_HOST_THEME_RPC_HARD_TIMEOUT_MS;
    }
  })()`);
  console.log('[E2E-DECOUPLED-LOCK-AND-HUNG]', JSON.stringify({
    slowUiMs: Number(watchdogRes.slow550.uiReleaseMs.toFixed(1)),
    slowPromiseMs: Number(watchdogRes.slow550.slowPromiseMs.toFixed(1)),
    slowRpcsAt420: watchdogRes.slow550.rpcsAt420,
    slowFinalRpcs: watchdogRes.slow550.finalRpcs,
    slowMaxConc: watchdogRes.slow550.finalMaxConcurrent,
    hungPromiseMs: Number(watchdogRes.hung.hungPromiseMs.toFixed(1)),
    hungRecovered: watchdogRes.hung.recoveryWait >= 0 && watchdogRes.hung.recoveredDocTheme === 'dark'
  }));
  assert.ok(watchdogRes.slow550.uiReleaseWait >= 0 && watchdogRes.slow550.uiReleaseMs <= 480, `UI must unblock <=480ms during slow 550ms RPC (got ${watchdogRes.slow550.uiReleaseMs.toFixed(1)}ms)`);
  assert.ok(watchdogRes.slow550.slowPromiseMs <= 480, `runMenuThemeSceneTransition() promise must resolve <=480ms even on 550ms RPC (got ${watchdogRes.slow550.slowPromiseMs.toFixed(1)}ms)`);
  assert.deepEqual(watchdogRes.slow550.rpcsAt420, ['light'], `Slow 550ms RPC must NOT trigger premature 2nd RPC at 420ms (got ${JSON.stringify(watchdogRes.slow550.rpcsAt420)})`);
  assert.equal(watchdogRes.slow550.inFlightAt420, 1, 'True single-flight RPC lock must stay held at 420ms while 550ms RPC is still in-flight');
  assert.equal(watchdogRes.slow550.maxConcWhileQueued, 1, 'Clicking Dark while 550ms RPC is in-flight must NOT launch a concurrent 2nd RPC');
  assert.deepEqual(watchdogRes.slow550.rpcsWhileQueued, ['light'], 'Queued Dark RPC must wait for 550ms Light RPC to finish');
  assert.ok(watchdogRes.slow550.slowReconcileWait >= 0, 'Queued Dark RPC must execute & reconcile after 550ms RPC completes');
  assert.deepEqual(watchdogRes.slow550.finalRpcs, ['light', 'dark']);
  assert.equal(watchdogRes.slow550.finalMaxConcurrent, 1, 'Strict maxConcurrentRpc === 1 throughout slow 550ms RPC + reversal');
  assert.equal(watchdogRes.slow550.finalHostTheme, 'dark');
  assert.equal(watchdogRes.slow550.finalDocTheme, 'dark');

  assert.ok(watchdogRes.hung.hungPromiseMs <= 480, `Hung RPC runMenuThemeSceneTransition() must settle <=480ms (got ${watchdogRes.hung.hungPromiseMs.toFixed(1)}ms)`);
  assert.equal(watchdogRes.hung.hostThemeAfterHung, 'light', 'Hung RPC fallback must commit desired Light theme');
  assert.equal(watchdogRes.hung.isTransitionActiveAfterHung, false);
  assert.equal(watchdogRes.hung.hasWashAfterHung, false);
  assert.ok(watchdogRes.hung.recoveryWait >= 0, 'Healthy switch must recover after dead-socket hard timeout');
  assert.equal(watchdogRes.hung.recoveredDocTheme, 'dark');

  // === 6. 10x rapid spam-clicks (slow 110ms opposite, slow 110ms same, fast 10ms opposite) ===
  const spamRes = await cdp.evaluate(`(async () => {
    const runBurst = async (rpcDelayMs, sequence) => {
      window.__e2e.setDarkInstant();
      await new Promise((r) => setTimeout(r, 170)); // outside 140ms burst window
      window.__e2e.resetSim();
      window.__sim.rpcDelayMs = rpcDelayMs;
      window.__sim.domFlipDelayMs = 10;
      window.__sim.flipMode = 'attr+sheet';
      const moBefore = window.__getLiveMoCount();
      for (let i = 0; i < sequence.length; i++) {
        window.__e2e.triggerMode(sequence[i]);
        if (i < sequence.length - 1) await new Promise((r) => setTimeout(r, 25));
      }
      const expectedFinal = sequence[sequence.length - 1];
      const settleWait = await window.__e2e.waitUntil(() => {
        const s = window.__e2e.snapshotUi();
        return !s.hasWash
          && !s.isThemeTransitionActive
          && s.inFlightHostThemeWriteCount === 0
          && s.activeHostFlipObserverCount === 0
          && !s.sliderState.animating
          && !s.sliderState.thumbAnimating
          && s.hostTheme === expectedFinal
          && s.hostDocTheme === expectedFinal;
      }, 2800);
      await new Promise((r) => setTimeout(r, 160));
      const snap = window.__e2e.snapshotUi();
      return {
        rpcDelayMs,
        expectedFinal,
        settleWait,
        rpcCalls: window.__sim.rpcCalls.map((c) => c.mode),
        maxConcurrentRpc: window.__sim.maxConcurrentRpc,
        moDelta: snap.liveMoCount - moBefore,
        activeHostFlipObserverCount: snap.activeHostFlipObserverCount,
        hostTheme: snap.hostTheme,
        allCardsMatch: expectedFinal === 'light' ? snap.allCardsLight : snap.allCardsDark,
        sessionTabsTheme: snap.sessionTabsTheme,
        sidebarFilterTheme: snap.sidebarFilterTheme,
        sliderMode: snap.sliderMode,
        sliderEff: snap.sliderEff,
        hostDocTheme: snap.hostDocTheme,
        hasWash: snap.hasWash,
        isThemeTransitionActive: snap.isThemeTransitionActive,
        inFlightHostThemeWriteCount: snap.inFlightHostThemeWriteCount
      };
    };

    const slowOpposite = await runBurst(110, ['light', 'dark', 'light', 'dark', 'light', 'dark', 'light', 'dark', 'light', 'dark']);
    const slowSame = await runBurst(110, ['light', 'dark', 'light', 'dark', 'light', 'dark', 'light', 'dark', 'dark', 'light']);
    const fastOpposite = await runBurst(10, ['light', 'dark', 'light', 'dark', 'light', 'dark', 'light', 'dark', 'light', 'dark']);
    return { slowOpposite, slowSame, fastOpposite };
  })()`);

  console.log('[E2E-10X-SPAM]', JSON.stringify({
    slowOpposite: { rpcs: spamRes.slowOpposite.rpcCalls, maxConc: spamRes.slowOpposite.maxConcurrentRpc, moDelta: spamRes.slowOpposite.moDelta, final: spamRes.slowOpposite.hostTheme },
    slowSame: { rpcs: spamRes.slowSame.rpcCalls, maxConc: spamRes.slowSame.maxConcurrentRpc, moDelta: spamRes.slowSame.moDelta, final: spamRes.slowSame.hostTheme },
    fastOpposite: { rpcs: spamRes.fastOpposite.rpcCalls, maxConc: spamRes.fastOpposite.maxConcurrentRpc, moDelta: spamRes.fastOpposite.moDelta, final: spamRes.fastOpposite.hostTheme }
  }));

  for (const [label, r] of Object.entries(spamRes)) {
    assert.ok(r.settleWait >= 0, `${label}: must settle without deadlock`);
    assert.equal(r.maxConcurrentRpc, 1, `${label}: strict Single-Flight maxConcurrentRpc must be 1, got ${r.maxConcurrentRpc}`);
    assert.ok(r.rpcCalls.length <= 2, `${label}: 10x rapid clicks must emit <=2 host RPCs, got ${JSON.stringify(r.rpcCalls)}`);
    assert.equal(r.activeHostFlipObserverCount, 0, `${label}: activeHostFlipObserverCount must return to 0`);
    assert.equal(r.moDelta, 0, `${label}: 0 leaked MutationObservers allowed, got delta=${r.moDelta}`);
    assert.equal(r.hasWash, false, `${label}: wash must be removed`);
    assert.equal(r.isThemeTransitionActive, false, `${label}: isThemeTransitionActive must be false`);
    assert.equal(r.inFlightHostThemeWriteCount, 0, `${label}: inFlightHostThemeWriteCount must be 0`);
    assert.equal(r.hostTheme, r.expectedFinal, `${label}: plugin host theme must match last click ${r.expectedFinal}`);
    assert.equal(r.allCardsMatch, true, `${label}: all 12 FSP cards must match last click ${r.expectedFinal}`);
    assert.equal(r.sessionTabsTheme, r.expectedFinal, `${label}: session tabs must match last click`);
    assert.equal(r.sidebarFilterTheme, r.expectedFinal, `${label}: sidebar status bar must match last click`);
    assert.equal(r.sliderMode, r.expectedFinal, `${label}: slider mode must match last click`);
    assert.equal(r.hostDocTheme, r.expectedFinal, `${label}: host DOM must match last click`);
  }
  assert.equal(spamRes.slowSame.rpcCalls.length, 1, `10x burst ending on same mode as first write must emit strictly 1 RPC (0 extra), got ${JSON.stringify(spamRes.slowSame.rpcCalls)}`);

  // === 7. Blink Recalculate Style isolation on Full Workbench .fsp-card + 0px layout shift on scroll ===
  const containRes = await cdp.evaluate(`(async () => {
    const cards = Array.from(window.__e2e.shadow.querySelectorAll('.fsp-card'));
    const beforeGeom = cards.map((c) => {
      const cs = getComputedStyle(c);
      return {
        id: c.id,
        contain: cs.contain,
        contentVisibility: cs.contentVisibility,
        containIntrinsicSize: c.style.containIntrinsicSize || cs.containIntrinsicSize,
        top: parseFloat(c.style.top) || 0,
        height: parseFloat(c.style.height) || 0
      };
    });
    window.__e2e.hostWrap.scrollTop = window.__e2e.hostWrap.scrollHeight;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const afterGeom = cards.map((c) => {
      const cv = c.querySelector('canvas');
      return {
        id: c.id,
        top: parseFloat(c.style.top) || 0,
        height: parseFloat(c.style.height) || 0,
        hasCanvas: Boolean(cv),
        canvasW: cv ? cv.width : -1,
        canvasH: cv ? cv.height : -1
      };
    });
    let maxTopShift = 0;
    let maxHeightShift = 0;
    for (let i = 0; i < beforeGeom.length; i++) {
      maxTopShift = Math.max(maxTopShift, Math.abs(afterGeom[i].top - beforeGeom[i].top));
      maxHeightShift = Math.max(maxHeightShift, Math.abs(afterGeom[i].height - beforeGeom[i].height));
    }
    return { beforeGeom, afterGeom, maxTopShift, maxHeightShift };
  })()`);
  assert.ok(containRes.beforeGeom.length >= 10);
  for (const card of containRes.beforeGeom) {
    assert.ok(
      card.contain === 'content'
      || card.contain === 'strict'
      || (card.contain.includes('layout') && card.contain.includes('style') && card.contain.includes('paint')),
      `${card.id} must have contain: layout style paint (serialized as "content"), got "${card.contain}"`
    );
    assert.equal(card.contentVisibility, 'auto', `${card.id} must have content-visibility: auto, got "${card.contentVisibility}"`);
    assert.match(String(card.containIntrinsicSize), /\d+px/, `${card.id} must declare explicit contain-intrinsic-size, got "${card.containIntrinsicSize}"`);
  }
  assert.equal(containRes.maxTopShift, 0, `Scrolling offscreen cards must produce 0px top layout shift, got ${containRes.maxTopShift}`);
  assert.equal(containRes.maxHeightShift, 0, `Scrolling offscreen cards must produce 0px height layout shift, got ${containRes.maxHeightShift}`);
  const zeroCanvases = containRes.afterGeom.filter((c) => c.hasCanvas && (c.canvasW <= 0 || c.canvasH <= 0));
  assert.equal(zeroCanvases.length, 0, `All scrolled-in cards must have live non-zero canvases, found zero-sized: ${JSON.stringify(zeroCanvases)}`);

  // === 8. Dark -> Auto (OS Light): Host-Synchronized Atomic Commit + 0 bounce-back + tinted #fdf6e3 preservation ===
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  const autoAndTintRes = await cdp.evaluate(`(async () => {
    window.__e2e.setPresetColors('light', '#fdf6e3');
    window.__e2e.setDarkInstant();
    await new Promise((r) => setTimeout(r, 170));
    window.__e2e.resetSim();
    window.__sim.rpcDelayMs = 20;
    window.__sim.domFlipDelayMs = 85; // host DOM flips at ~105ms
    window.__sim.flipMode = 'attr+sheet';
    window.__e2e.triggerMode('auto');
    await new Promise((r) => setTimeout(r, 40));
    const preFlipAuto = window.__e2e.snapshotUi();
    await window.__e2e.waitUntil(() => window.__e2e.snapshotUi().hostDocTheme === 'light', 1000);
    const postSamples = [];
    for (let i = 0; i < 15; i++) {
      const s = window.__e2e.snapshotUi();
      postSamples.push({ hostTheme: s.hostTheme, tabsTheme: s.sessionTabsTheme, sidebarTheme: s.sidebarFilterTheme });
      await new Promise((r) => setTimeout(r, 10));
    }
    await new Promise((r) => setTimeout(r, 150));
    const settledSnap = window.__e2e.snapshotUi();
    window.__e2e.setPresetColors('light', '#f7f7f8');
    return { preFlipAuto, postSamples, settledTabsVarBg: settledSnap.sessionTabsVarBg, settledHostTheme: settledSnap.hostTheme, settledDocTheme: settledSnap.hostDocTheme };
  })()`);
  await cdp.send('Emulation.setEmulatedMedia', { features: [] });
  assert.equal(autoAndTintRes.preFlipAuto.hostDocTheme, 'dark', 'Auto test: host still dark at t=40ms');
  assert.equal(autoAndTintRes.preFlipAuto.hostTheme, 'dark', 'Auto test: plugin holds dark before host flips (0 tearing)');
  const autoPostBounce = autoAndTintRes.postSamples.filter((s) => s.hostTheme !== 'light' || s.tabsTheme !== 'light' || s.sidebarTheme !== 'light');
  assert.equal(autoPostBounce.length, 0, `Dark->Auto (OS Light) must flip atomically on host flip & never bounce back (bad samples: ${JSON.stringify(autoPostBounce)})`);
  assert.ok(autoAndTintRes.settledTabsVarBg.includes('#fdf6e3'), `Settled sessionTabs --om-st-bg must preserve tinted host #fdf6e3 (got "${autoAndTintRes.settledTabsVarBg}")`);

  // === 9. Hardening: External host change, +160ms normal 2nd-click 0ms delay, caller response isolation, drag preview cancel, warm Stock atomic commit & inline --primary ===
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  const hardeningRes = await cdp.evaluate(`(async () => {
    window.__e2e.hostWrap.scrollTop = 0;

    // 9A. External native switch to dark after plugin wrote 'auto' must NOT be skipped
    window.__e2e.setDarkInstant();
    await new Promise((r) => setTimeout(r, 170));
    window.__e2e.resetSim();
    window.__sim.rpcDelayMs = 15;
    window.__sim.domFlipDelayMs = 10;
    window.__sim.flipMode = 'attr+sheet';
    await window.__e2e.setPluginThemeMode('auto', { syncHost: true, hostFollowSystem: true, source: 'menubar' });
    await new Promise((r) => setTimeout(r, 30));
    window.__e2e.applyHostDomTheme('dark', 'attr+sheet');
    window.__sim.rpcCalls.length = 0;
    await window.__e2e.setPluginThemeMode('auto', { syncHost: true, hostFollowSystem: true, source: 'menubar' });
    await new Promise((r) => setTimeout(r, 160));
    const extAutoRpcs = window.__sim.rpcCalls.map((c) => c.mode);

    // 9B. Normal 2nd click at +165ms (>140ms burst window) dispatches immediately (<35ms)
    await new Promise((r) => setTimeout(r, 170));
    window.__e2e.resetSim();
    window.__sim.rpcDelayMs = 15;
    await window.__e2e.enqueueSingleFlightHostThemeWrite('light');
    await new Promise((r) => setTimeout(r, 165));
    const t2 = performance.now();
    await window.__e2e.enqueueSingleFlightHostThemeWrite('dark');
    const secondClickStartDelayMs = window.__sim.rpcCalls[1] ? (window.__sim.rpcCalls[1].at - t2) : 9999;

    // 9C. Caller response isolation on active-mode coalescing
    await new Promise((r) => setTimeout(r, 170));
    window.__e2e.resetSim();
    window.__sim.rpcDelayMs = 160;
    const p1 = window.__e2e.enqueueSingleFlightHostThemeWrite('light');
    const p2 = window.__e2e.enqueueSingleFlightHostThemeWrite('dark');
    const p3 = window.__e2e.enqueueSingleFlightHostThemeWrite('light');
    await new Promise((r) => setTimeout(r, 145)); // still in-flight, outside burst window when #1 finishes
    const p4 = window.__e2e.enqueueSingleFlightHostThemeWrite('dark');
    const [r1, r2, r3, r4] = await Promise.all([p1, p2, p3, p4]);

    // 9D. Drag preview shows wash; Escape cancels with 0 spurious RPCs & removes wash cleanly
    window.__e2e.setDarkInstant();
    await new Promise((r) => setTimeout(r, 170));
    window.__e2e.resetSim();
    window.__sim.rpcDelayMs = 15;
    const track = window.__e2e.menuBarThemeSwitch.host.shadowRoot.querySelector('.track');
    const tr = track.getBoundingClientRect();
    track.dispatchEvent(new PointerEvent('pointerdown', { clientX: tr.left + tr.width * 0.16, clientY: tr.top + tr.height / 2, button: 0, pointerType: 'mouse', pointerId: 1, bubbles: true }));
    track.dispatchEvent(new PointerEvent('pointermove', { clientX: tr.left + tr.width * 0.40, clientY: tr.top + tr.height / 2, button: 0, pointerType: 'mouse', pointerId: 1, bubbles: true }));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const washDuringDrag = Boolean(document.querySelector('[data-ag-theme-wash]'));
    track.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await new Promise((r) => setTimeout(r, 280));
    const dragCancelRpcs = window.__sim.rpcCalls.map((c) => c.mode);
    const washAfterCancel = Boolean(document.querySelector('[data-ag-theme-wash]'));

    // 9E. Warm Stock theme (empty all-null seed bags) atomic commit: 0 tear, #3274f6 accent, 0 dark border leak, 1 draw & 1 event
    window.__sim.stockEmptySeeds = true;
    window.__e2e.clearHostConfigSeedsForStockTest();
    window.__sim.rpcDelayMs = 20;
    window.__sim.domFlipDelayMs = 5;
    await window.__e2e.runMenuThemeSceneTransition('light');
    await new Promise((r) => setTimeout(r, 200));
    await window.__e2e.runMenuThemeSceneTransition('dark');
    await new Promise((r) => setTimeout(r, 200));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    window.__e2e.resetSim();
    window.__sim.rpcDelayMs = 100;
    window.__sim.domFlipDelayMs = 40;
    const beforeStock = window.__e2e.fullSessionPanelCtrl.getThemePerfStats().refreshThemeOnlyCalls;
    let stockEvents = 0;
    const onStock = () => { stockEvents += 1; };
    window.addEventListener('ag-host-theme-palette-change', onStock);
    let preStockTheme = '';
    try {
      window.__e2e.triggerMode('light');
      await new Promise((r) => setTimeout(r, 40));
      preStockTheme = window.__e2e.snapshotUi().hostTheme;
      await window.__e2e.waitUntil(() => {
        const s = window.__e2e.snapshotUi();
        return s.hostTheme === 'light' && s.hostDocTheme === 'light' && !s.isThemeTransitionActive && s.inFlightHostThemeWriteCount === 0;
      }, 1500);
      await new Promise((r) => setTimeout(r, 180));
    } finally {
      window.removeEventListener('ag-host-theme-palette-change', onStock);
      window.__sim.stockEmptySeeds = false;
      window.__e2e.restorePresetHostConfig();
    }
    const stockRes = {
      preStockTheme,
      finalAccent: window.__e2e.host.style.getPropertyValue('--ag-host-accent').trim().toLowerCase(),
      finalBorder: window.__e2e.host.style.getPropertyValue('--ag-host-border').trim().toLowerCase(),
      finalFspDelta: window.__e2e.fullSessionPanelCtrl.getThemePerfStats().refreshThemeOnlyCalls - beforeStock,
      events: stockEvents
    };

    // 9F. Non-transition inline --primary override + cancelOptimisticFspThemeRaf never passes rAF handle to clearTimeout
    window.__e2e.setDarkInstant();
    await new Promise((r) => setTimeout(r, 60));
    window.__e2e.resetSim();
    window.__e2e.setThemeModeLocal('light');
    document.documentElement.style.setProperty('--primary', '#0ea5e9');
    window.__e2e.applyTheme({ deferHeavy: false });
    const inlineMismatchAccent = window.__e2e.host.style.getPropertyValue('--ag-host-accent').trim().toLowerCase();
    document.documentElement.style.removeProperty('--primary');

    window.__e2e.setDarkInstant();
    await new Promise((r) => requestAnimationFrame(r));
    let clearTimeoutSawRafId = false;
    const origCT = window.clearTimeout;
    window.clearTimeout = function(id) {
      if (id != null && id === window.__e2e.getOptimisticFspThemeRaf()) clearTimeoutSawRafId = true;
      return origCT.call(window, id);
    };
    window.__e2e.setThemeModeLocal('light');
    window.__e2e.applyTheme({ deferHeavy: true });
    const scheduledRaf = window.__e2e.getOptimisticFspThemeRaf() != null;
    window.__e2e.cancelOptimisticFspThemeRaf();
    window.clearTimeout = origCT;

    return {
      extAutoRpcs,
      secondClickStartDelayMs,
      callerRes: { r1, r2, r3, r4 },
      dragCancel: { washDuringDrag, dragCancelRpcs, washAfterCancel },
      stockRes,
      inlineMismatchAccent,
      rafCancelCheck: { scheduledRaf, clearTimeoutSawRafId }
    };
  })()`);
  await cdp.send('Emulation.setEmulatedMedia', { features: [] });
  console.log('[E2E-HARDENING]', JSON.stringify({
    extAutoRpcs: hardeningRes.extAutoRpcs,
    secondClickStartDelayMs: Number(hardeningRes.secondClickStartDelayMs.toFixed(1)),
    r3Mode: hardeningRes.callerRes.r3?.mode,
    dragCancel: hardeningRes.dragCancel,
    stockRes: hardeningRes.stockRes
  }));
  assert.deepEqual(hardeningRes.extAutoRpcs, ['auto'], `External host change must invalidate burst cache and send 'auto' RPC (got ${JSON.stringify(hardeningRes.extAutoRpcs)})`);
  assert.ok(hardeningRes.secondClickStartDelayMs < 35, `Normal 2nd click at +165ms must dispatch immediately without burst delay (got ${hardeningRes.secondClickStartDelayMs.toFixed(1)}ms)`);
  assert.equal(hardeningRes.callerRes.r3?.mode, 'light', `Coalesced active-mode caller r3 must receive 'light' response, got ${JSON.stringify(hardeningRes.callerRes.r3)}`);
  assert.equal(hardeningRes.callerRes.r4?.mode, 'dark');
  assert.equal(hardeningRes.dragCancel.washDuringDrag, true, 'Drag preview must still show soft-hole wash');
  assert.deepEqual(hardeningRes.dragCancel.dragCancelRpcs, [], `Drag cancel via Escape must emit 0 spurious host RPCs (got ${JSON.stringify(hardeningRes.dragCancel.dragCancelRpcs)})`);
  assert.equal(hardeningRes.dragCancel.washAfterCancel, false, 'Drag cancel must cleanly remove wash');
  assert.equal(hardeningRes.stockRes.preStockTheme, 'dark', 'Warm Stock theme must hold dark before host flips');
  assert.equal(hardeningRes.stockRes.finalAccent, '#3274f6', 'Warm Stock theme atomic commit must resolve Light accent #3274f6');
  assert.equal(hardeningRes.stockRes.finalFspDelta, 1, `Warm Stock theme total FSP redraws must be strictly 1, got ${hardeningRes.stockRes.finalFspDelta}`);
  assert.equal(hardeningRes.stockRes.events, 1, `Warm Stock theme total palette events must be strictly 1, got ${hardeningRes.stockRes.events}`);
  assert.equal(hardeningRes.inlineMismatchAccent, '#0ea5e9', `Non-transition polarity mismatch must honor live inline --primary #0ea5e9, got ${hardeningRes.inlineMismatchAccent}`);
  assert.equal(hardeningRes.rafCancelCheck.scheduledRaf, true);
  assert.equal(hardeningRes.rafCancelCheck.clearTimeoutSawRafId, false);

  // === 10. Context Summary (insights-and-views.js) Light-Mode Button Contrast Regression (WCAG AA!) ===
  // Even with dark charcoal residual raw host vars (--secondary/#1e1e22, --background/#141416, --card/#1b1b1f, etc.)
  // AND Stock Light (no --ag-panel-* overrides), EVERY Context Summary header button (.ag-ci-btn), active pill
  // (.ag-ci-seg-btn[aria-pressed="true"]), and active tab (.ag-ci-top-tab[aria-selected="true"]) must render with
  // Light background luminance > 0.7 and WCAG AA contrast ratio >= 4.5:1 (NEVER dark charcoal with dark text!).
  const insightsContrastRes = await cdp.evaluate(`(async () => {
    const iv = window.AGInsightsAndViews;
    // Inject real production SIDEBAR_INSIGHTS_HOST_CSS
    let st = document.getElementById(iv.SIDEBAR_INSIGHTS_STYLE_ID);
    if (!st) {
      st = document.createElement('style');
      st.id = iv.SIDEBAR_INSIGHTS_STYLE_ID;
      document.head.appendChild(st);
    }
    st.textContent = iv.SIDEBAR_INSIGHTS_HOST_CSS;

    // Switch to clean Stock Light theme tokens first
    window.__e2e.applyHostDomTheme('light', 'attr+sheet');
    window.__e2e.setThemeModeLocal('light');
    window.__e2e.applyTheme({ deferHeavy: false });

    // Poison :root raw host vars with dark charcoal residual values AND remove --ag-panel-* (Stock Light worst-case!)
    const rootStyle = document.documentElement.style;
    const poisonedRaw = {
      '--secondary': '#1e1e22',
      '--background': '#141416',
      '--card': '#1b1b1f',
      '--muted': '#242428',
      '--input': '#1c1c20',
      '--border': '#2e2e34',
      '--foreground': '#18181b',
      '--muted-foreground': '#27272a'
    };
    for (const [k, v] of Object.entries(poisonedRaw)) rootStyle.setProperty(k, v);
    for (const k of ['--ag-panel-card', '--ag-panel-surface', '--ag-panel-elevated', '--ag-panel-inset']) {
      rootStyle.removeProperty(k);
    }

    const page = document.createElement('div');
    page.id = iv.INSIGHTS_FULLPAGE_ID;
    page.setAttribute('data-ag-page-theme', 'light');
    page.innerHTML = ''
      + '<div class="ag-ci-shell">'
      + '  <header class="ag-ci-header">'
      + '    <div class="ag-ci-head-actions">'
      + '      <div class="ag-ci-seg" role="group">'
      + '        <button type="button" class="ag-ci-seg-btn" aria-pressed="true" data-test="seg-active">7天</button>'
      + '        <button type="button" class="ag-ci-seg-btn" aria-pressed="false">30天</button>'
      + '      </div>'
      + '      <button type="button" class="ag-ci-btn ag-ci-date-chip" data-test="btn-bare">2026-12-15 → 2026-12-22</button>'
      + '      <div class="ag-ci-head-buttons">'
      + '        <button type="button" class="ag-ci-btn ag-ci-btn-quiet" data-test="btn-profile">个人用量主页</button>'
      + '        <button type="button" class="ag-ci-btn ag-ci-btn-quiet" data-test="btn-refresh">刷新数据</button>'
      + '        <button type="button" class="ag-ci-btn ag-ci-btn-quiet" data-test="btn-settings">插件设置</button>'
      + '        <button type="button" class="ag-ci-btn ag-ci-btn-quiet" data-test="btn-back">返回对话</button>'
      + '      </div>'
      + '    </div>'
      + '  </header>'
      + '  <div class="ag-ci-top-tabs" role="tablist">'
      + '    <button type="button" class="ag-ci-top-tab" role="tab" aria-selected="true" data-test="tab-overview">用量总览</button>'
      + '    <button type="button" class="ag-ci-top-tab" role="tab" aria-selected="false">模型横向比较</button>'
      + '  </div>'
      + '</div>';
    document.body.appendChild(page);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

    const measure = (sel) => {
      const node = page.querySelector(sel);
      const cs = getComputedStyle(node);
      const bg = cs.backgroundColor;
      const fg = cs.color;
      return {
        sel,
        bg,
        fg,
        bgLum: window.__e2e.parseRgbLum(bg),
        contrast: window.__e2e.contrastRatioCss(fg, bg),
        transitionDuration: cs.transitionDuration
      };
    };

    const items = [
      measure('[data-test="seg-active"]'),
      measure('[data-test="btn-bare"]'),
      measure('[data-test="btn-profile"]'),
      measure('[data-test="btn-refresh"]'),
      measure('[data-test="btn-settings"]'),
      measure('[data-test="btn-back"]'),
      measure('[data-test="tab-overview"]')
    ];

    // Verify html.ag-theme-switching disables CSS transitions on Context Summary controls during atomic flip frame
    document.documentElement.classList.add('ag-theme-switching');
    const switchingDurBtn = getComputedStyle(page.querySelector('[data-test="btn-profile"]')).transitionDuration;
    const switchingDurSeg = getComputedStyle(page.querySelector('[data-test="seg-active"]')).transitionDuration;
    document.documentElement.classList.remove('ag-theme-switching');

    page.remove();
    for (const k of Object.keys(poisonedRaw)) rootStyle.removeProperty(k);
    return { items, switchingDurBtn, switchingDurSeg };
  })()`);
  console.log('[E2E-CONTEXT-SUMMARY-LIGHT]', JSON.stringify(insightsContrastRes.items.map((x) => ({
    sel: x.sel,
    bg: x.bg,
    fg: x.fg,
    bgLum: Number(x.bgLum.toFixed(3)),
    contrast: Number(x.contrast.toFixed(2))
  }))));
  for (const item of insightsContrastRes.items) {
    assert.ok(
      item.bgLum > 0.7,
      `Context Summary ${item.sel} in Light mode MUST have light background luminance > 0.7 (got lum=${item.bgLum.toFixed(3)}, bg=${item.bg})`
    );
    assert.ok(
      item.contrast >= 4.5,
      `Context Summary ${item.sel} in Light mode MUST meet WCAG AA contrast >= 4.5:1 (got ${item.contrast.toFixed(2)}:1, fg=${item.fg}, bg=${item.bg})`
    );
  }
  assert.equal(insightsContrastRes.switchingDurBtn, '0s', 'html.ag-theme-switching must kill CSS transitions on .ag-ci-btn');
  assert.equal(insightsContrastRes.switchingDurSeg, '0s', 'html.ag-theme-switching must kill CSS transitions on .ag-ci-seg-btn');
});
