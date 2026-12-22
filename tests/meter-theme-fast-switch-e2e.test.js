'use strict';
/**
 * PR #454 / Issue #449 — Sub-0.3s Theme Switch, Single-Flight Latest-Wins RPC,
 * Zero-Lag Floating Bars, Focus-Visible Ring Guard & Blink Containment E2E Suite
 *
 * Tests real production modules (lib/local-api.js, src/renderer/colors.js,
 * src/renderer/main.js runMenuThemeSceneTransition + session-tabs CSS,
 * src/renderer/theme-tri-switch.js, src/renderer/sidebar-status.js,
 * src/renderer/full-session-panel.js, src/renderer/styles.css) in real headless Chromium.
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

test('Single-Flight Latest-Wins: lib/local-api writeHostThemeMode coalesces 10x concurrent calls to <=2 RPCs (1 when final == first) with maxConcurrent === 1', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-sf-local-api-'));
  const cfgPath = path.join(tmpDir, 'config.json');
  fs.writeFileSync(cfgPath, JSON.stringify({ userSettings: { themeMode: 'THEME_MODE_DARK' } }), 'utf8');

  try {
    localApi.resetHostThemeCacheForTest();
    let active = 0;
    let maxConcurrent = 0;
    const rpcLog = [];
    const mockRpc = async (_method, body) => {
      active += 1;
      if (active > maxConcurrent) maxConcurrent = active;
      const modeVal = body?.userConfig?.userSettings?.themeMode;
      rpcLog.push(modeVal);
      await new Promise((r) => setTimeout(r, 45));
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
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { }
  }
});

test('Real Chromium E2E: optimistic UI <=60ms, settle <=300ms (worst-case <=500ms), zero-lag floating bars, zero mouse focus ring, 10x spam-click stability, hung-RPC watchdog & Blink containment', { timeout: 120000 }, async (t) => {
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
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8').replace('/* @INSERT_PANEL_LOCALES */ {}', '{}');
  const coreSrc = fs.readFileSync(path.join(ROOT, 'lib', 'meter-core.js'), 'utf8');
  const fspSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'), 'utf8');

  const fspHtml = templateSrc
    .slice(templateSrc.indexOf('<div id="fsp-root"'), templateSrc.indexOf('<!-- 设置与系统配置'))
    .replace(/<\/div>\s*$/, '');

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
      '/sidebar-status.js': sidebarStatusSrc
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
    'document.body?.dataset.fixture === "ready" && Boolean(window.__AGFullSessionPanel) && Boolean(window.AGThemeTriSwitch) && Boolean(window.AGSidebarStatus)',
    25000
  );

  // Bootstrap real production runtime inside the Chromium page
  const boot = await cdp.evaluate(`(async () => {
    // Instrument MutationObserver to detect ANY leaked observers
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

    // Seed sidebar statuses so "待我处理 4" renders visibly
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

    const applyHostDomTheme = (targetMode, modeKind = 'attr+sheet') => {
      const p = HOST_PRESETS[targetMode] || HOST_PRESETS.dark;
      const sheet = document.getElementById('host-theme-sheet');
      sheet.textContent = ':root{--background:' + p.bg + ';--foreground:' + p.fg + ';--sidebar:' + p.sidebar + ';--card:' + p.card + ';--border:' + p.border + ';--primary:' + p.primary + ';}html,body{margin:0;padding:0;background:var(--background);color:var(--foreground);font:13px/1.4 system-ui,sans-serif;}#topbar-slot{display:flex;align-items:center;height:36px;padding:0 12px;background:var(--sidebar);}#layout{display:flex;height:824px;width:1280px;}#sidebar{width:260px;flex:none;background:var(--sidebar);padding:8px;box-sizing:border-box;overflow:auto;}#main-col{flex:1;position:relative;display:flex;flex-direction:column;min-width:0;}#host-wrap{flex:1;overflow:auto;position:relative;padding-top:40px;box-sizing:border-box;}';
      if (modeKind === 'head-only') {
        // Simulate host that ONLY updates <head> <style> without mutating html/body data-theme/class!
        document.documentElement.removeAttribute('data-theme');
        document.body.removeAttribute('data-theme');
      } else {
        document.documentElement.setAttribute('data-theme', p.mode);
      }
    };

    window.__sim = {
      rpcDelayMs: 45,
      domFlipDelayMs: 10,
      flipMode: 'attr+sheet', // 'attr+sheet' | 'head-only' | 'never'
      hangRpc: false,
      stockEmptySeeds: false,
      rpcCalls: [],
      activeRpc: 0,
      maxConcurrentRpc: 0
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
            setTimeout(() => applyHostDomTheme(target, fm), window.__sim.domFlipDelayMs);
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

    // Pre-seed L1/L2 cache with both dark & light presets (normal warm app state)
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

    const parseRgbLum = (cssStr) => {
      const rgb = window.AGThemeTriSwitch?.parseColor?.(String(cssStr || ''));
      if (!rgb || rgb.length < 3) return -1;
      const ch = (v) => { const c = Number(v) / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
      return 0.2126 * ch(rgb[0]) + 0.7152 * ch(rgb[1]) + 0.0722 * ch(rgb[2]);
    };

    window.__e2e = {
      host, shadow, hostWrap, sessionTabsHostEl, sidebarStatusCtrl, fullSessionPanelCtrl, menuBarThemeSwitch,
      parseRgbLum,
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
          fspRootLight: fspRoot?.classList.contains('th-light') || false,
          fspRootDark: fspRoot?.classList.contains('th-dark') || false,
          allCardsLight: cards.length >= 10 && cards.every((c) => c.classList.contains('th-light') && !c.classList.contains('th-dark')),
          allCardsDark: cards.length >= 10 && cards.every((c) => c.classList.contains('th-dark') && !c.classList.contains('th-light')),
          cardCount: cards.length,
          sessionTabsTheme: sessionTabsHostEl.getAttribute('data-theme'),
          sessionTabsVarBg: sessionTabsHostEl.style.getPropertyValue('--om-st-bg'),
          sessionTabsComputedBg: tabList ? getComputedStyle(tabList).backgroundColor : '',
          sessionTabsComputedLum: tabList ? parseRgbLum(getComputedStyle(tabList).backgroundColor) : -1,
          sidebarFilterTheme: filterWrap ? filterWrap.getAttribute('data-theme') : null,
          attentionText: attChip ? attChip.textContent.trim() : '',
          attentionColor: attChip ? getComputedStyle(attChip).color : '',
          sliderMode: menuBarThemeSwitch.host.getAttribute('data-mode'),
          sliderEff: menuBarThemeSwitch.host.getAttribute('data-effective'),
          sliderTrackVar: menuBarThemeSwitch.host.style.getPropertyValue('--track-bg'),
          sliderState: menuBarThemeSwitch.getState(),
          trackBoxShadow,
          hasFocusRing: /0px 0px 0px [1-9]\\d*(?:\\.\\d+)?px/.test(trackBoxShadow),
          hasWash: Boolean(document.querySelector('[data-ag-theme-wash]')),
          isTransitioningAttr: document.documentElement.hasAttribute('data-ag-theme-transitioning'),
          isThemeTransitionActive: Boolean(isThemeTransitionActive),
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
          await new Promise((r) => setTimeout(r, 8));
        }
        return -1;
      },
      resetSim: () => {
        window.__sim.rpcCalls.length = 0;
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

  // === 1. Optimistic visible plugin UI flip <=60ms (BEFORE Electron host flips at 85ms) + Zero mouse focus ring + Settle <=300ms ===
  await cdp.evaluate(`(() => {
    window.__e2e.resetSim();
    window.__sim.rpcDelayMs = 65;
    window.__sim.domFlipDelayMs = 20; // host flips at ~85ms
    window.__sim.flipMode = 'attr+sheet';
    window.__lastSelectT0 = 0;
    window.__flipResult = null;
    window.__settleResult = null;
    const origRun = window.__e2e.menuBarThemeSwitch.host.shadowRoot.querySelector('.track');
    origRun.addEventListener('pointerup', () => {
      const t0 = performance.now();
      const pollFlip = () => {
        const s = window.__e2e.snapshotUi();
        if (s.hostTheme === 'light'
          && s.fspRootLight
          && s.allCardsLight
          && s.sessionTabsTheme === 'light'
          && s.sessionTabsComputedLum > 0.7
          && s.sidebarFilterTheme === 'light'
          && s.sliderMode === 'light'
          && s.sliderEff === 'light') {
          window.__flipResult = { flipElapsedMs: performance.now() - t0, snapAtFlip: s };
          const pollSettle = () => {
            const s2 = window.__e2e.snapshotUi();
            if (!s2.hasWash && !s2.isThemeTransitionActive && !s2.isTransitioningAttr && !s2.sliderState.animating && !s2.sliderState.thumbAnimating) {
              window.__settleResult = { settleElapsedMs: performance.now() - t0, snapAtSettle: s2 };
              return;
            }
            if (performance.now() - t0 < 1500) setTimeout(pollSettle, 8);
          };
          pollSettle();
          return;
        }
        if (performance.now() - t0 < 1000) setTimeout(pollFlip, 4);
      };
      queueMicrotask(pollFlip);
    }, { once: true });
  })()`);
  await mouseClick(coords.lightX, coords.cy);
  const optRes = await cdp.evaluate(`(async () => {
    await window.__e2e.waitUntil(() => Boolean(window.__settleResult), 1600);
    return {
      tFlip: window.__flipResult ? window.__flipResult.flipElapsedMs : -1,
      flipElapsedMs: window.__flipResult ? window.__flipResult.flipElapsedMs : 9999,
      snapAtFlip: window.__flipResult ? window.__flipResult.snapAtFlip : window.__e2e.snapshotUi(),
      tSettle: window.__settleResult ? window.__settleResult.settleElapsedMs : -1,
      settleElapsedMs: window.__settleResult ? window.__settleResult.settleElapsedMs : 9999,
      snapAtSettle: window.__settleResult ? window.__settleResult.snapAtSettle : window.__e2e.snapshotUi()
    };
  })()`);

  console.log('[E2E-OPTIMISTIC]', JSON.stringify({
    flipElapsedMs: Number(optRes.flipElapsedMs.toFixed(1)),
    settleElapsedMs: Number(optRes.settleElapsedMs.toFixed(1)),
    hostDocAtFlip: optRes.snapAtFlip.hostDocTheme,
    sessionTabsLumAtFlip: Number(optRes.snapAtFlip.sessionTabsComputedLum.toFixed(3)),
    attentionColorAtFlip: optRes.snapAtFlip.attentionColor,
    hasFocusRingOnMouseClick: optRes.snapAtFlip.hasFocusRing,
    hasFocusRingAtSettle: optRes.snapAtSettle.hasFocusRing
  }));
  assert.ok(optRes.tFlip >= 0 && optRes.flipElapsedMs <= 60, `Visible plugin UI flip must complete <=60ms (got ${optRes.flipElapsedMs.toFixed(1)}ms)`);
  assert.equal(optRes.snapAtFlip.hostDocTheme, 'dark', 'Optimistic flip must happen BEFORE Electron host flips DOM');
  assert.equal(optRes.snapAtFlip.allCardsLight, true, 'All 12 FSP cards must flip light optimistically at t<=60ms');
  assert.equal(optRes.snapAtFlip.sessionTabsTheme, 'light');
  assert.ok(optRes.snapAtFlip.sessionTabsComputedLum > 0.7, `Session tabs bg must already be light at flip (lum=${optRes.snapAtFlip.sessionTabsComputedLum})`);
  assert.equal(optRes.snapAtFlip.sidebarFilterTheme, 'light', 'Sidebar status filter bar must flip light at t<=60ms');
  assert.equal(optRes.snapAtFlip.attentionColor, 'rgb(185, 28, 28)', 'Attention chip text must flip immediately to light-mode #b91c1c');
  assert.equal(optRes.snapAtFlip.hasFocusRing, false, 'Mouse click on topbar slider must NOT show purple/magenta focus ring');
  assert.equal(optRes.snapAtSettle.hasFocusRing, false, 'Mouse click must leave 0 focus ring after settle');
  assert.ok(optRes.tSettle >= 0 && optRes.settleElapsedMs <= 300, `End-to-end theme switch settle with 85ms host flip must be <=300ms (got ${optRes.settleElapsedMs.toFixed(1)}ms)`);

  // === 2. Keyboard navigation MUST preserve :focus-visible ring ===
  await cdp.evaluate('window.__e2e.menuBarThemeSwitch.focusOption("light");');
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 });
  await new Promise((r) => setTimeout(r, 180));
  const kbFocusRes = await cdp.evaluate('window.__e2e.snapshotUi()');
  assert.equal(kbFocusRes.hasFocusRing, true, `Keyboard ArrowLeft navigation MUST show accessible :focus-visible ring (boxShadow=${kbFocusRes.trackBoxShadow})`);
  // Blur before subsequent tests
  await cdp.evaluate('document.activeElement?.blur?.(); window.__e2e.menuBarThemeSwitch.host.shadowRoot.activeElement?.blur?.();');
  await new Promise((r) => setTimeout(r, 260));

  // === 3. <head> <style>-only flip wakes waitHostFlip immediately (<=300ms) & worst-case (never flips) settles <=500ms ===
  const headAndWorstRes = await cdp.evaluate(`(async () => {
    window.__e2e.setDarkInstant();
    await new Promise((r) => setTimeout(r, 40));
    window.__e2e.resetSim();
    window.__sim.rpcDelayMs = 40;
    window.__sim.domFlipDelayMs = 15;
    window.__sim.flipMode = 'head-only';
    const tHead0 = performance.now();
    window.__e2e.triggerMode('light');
    const headWait = await window.__e2e.waitUntil(() => {
      const s = window.__e2e.snapshotUi();
      return !s.hasWash && !s.isThemeTransitionActive && !s.sliderState.animating;
    }, 1200);
    const headSettleMs = performance.now() - tHead0;

    // Worst-case: host NEVER flips DOM -> bounded timeout (300ms) + fade (130ms) <= 500ms
    window.__e2e.setDarkInstant();
    await new Promise((r) => setTimeout(r, 40));
    window.__e2e.resetSim();
    window.__sim.rpcDelayMs = 40;
    window.__sim.flipMode = 'never';
    const tWorst0 = performance.now();
    window.__e2e.triggerMode('light');
    const worstWait = await window.__e2e.waitUntil(() => {
      const s = window.__e2e.snapshotUi();
      return !s.hasWash && !s.isThemeTransitionActive && !s.sliderState.animating;
    }, 1500);
    const worstSettleMs = performance.now() - tWorst0;
    return { headWait, headSettleMs, worstWait, worstSettleMs };
  })()`);
  console.log('[E2E-HEAD-AND-WORST]', JSON.stringify({
    headSettleMs: Number(headAndWorstRes.headSettleMs.toFixed(1)),
    worstSettleMs: Number(headAndWorstRes.worstSettleMs.toFixed(1))
  }));
  assert.ok(headAndWorstRes.headWait >= 0 && headAndWorstRes.headSettleMs <= 300, `<head> <style>-only flip must wake waitHostFlip and settle <=300ms (got ${headAndWorstRes.headSettleMs.toFixed(1)}ms)`);
  assert.ok(headAndWorstRes.worstWait >= 0 && headAndWorstRes.worstSettleMs <= 500, `Worst-case (host never flips) must settle <=500ms (got ${headAndWorstRes.worstSettleMs.toFixed(1)}ms)`);

  // === 4. 10x rapid spam-clicks within 300ms (slow 110ms RPC AND fast 10ms RPC) -> 0 deadlocks, 0 leaked observers, <=2 RPCs, final UI consistent ===
  const spamRes = await cdp.evaluate(`(async () => {
    const runBurst = async (rpcDelayMs, sequence) => {
      window.__e2e.setDarkInstant();
      await new Promise((r) => setTimeout(r, 150)); // outside burst window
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
      }, 2500);
      await new Promise((r) => setTimeout(r, 150));
      const snap = window.__e2e.snapshotUi();
      return {
        rpcDelayMs,
        expectedFinal: sequence[sequence.length - 1],
        settleWait,
        rpcCalls: window.__sim.rpcCalls.map((c) => c.mode),
        maxConcurrentRpc: window.__sim.maxConcurrentRpc,
        moDelta: snap.liveMoCount - moBefore,
        activeHostFlipObserverCount: snap.activeHostFlipObserverCount,
        hostTheme: snap.hostTheme,
        allCardsMatch: sequence[sequence.length - 1] === 'light' ? snap.allCardsLight : snap.allCardsDark,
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

  // === 5. Hung/never-resolving host RPC watchdog (<=500ms) & subsequent healthy recovery ===
  const watchdogRes = await cdp.evaluate(`(async () => {
    window.__e2e.setDarkInstant();
    await new Promise((r) => setTimeout(r, 150));
    window.__e2e.resetSim();
    window.__sim.hangRpc = true;
    window.__sim.flipMode = 'never';
    const t0 = performance.now();
    window.__e2e.triggerMode('light');
    const releasedWait = await window.__e2e.waitUntil(() => {
      const s = window.__e2e.snapshotUi();
      return !s.hasWash && !s.isThemeTransitionActive && s.inFlightHostThemeWriteCount === 0;
    }, 1200);
    const releasedMs = performance.now() - t0;
    const afterHung = window.__e2e.snapshotUi();

    // Now verify subsequent healthy click works without being wedged by the hung RPC
    window.__sim.hangRpc = false;
    window.__sim.rpcDelayMs = 20;
    window.__sim.flipMode = 'attr+sheet';
    window.__e2e.triggerMode('dark');
    const recoveryWait = await window.__e2e.waitUntil(() => {
      const s = window.__e2e.snapshotUi();
      return s.hostTheme === 'dark' && s.hostDocTheme === 'dark' && !s.isThemeTransitionActive && s.inFlightHostThemeWriteCount === 0;
    }, 1200);
    const afterRecovery = window.__e2e.snapshotUi();
    return { releasedWait, releasedMs, afterHung, recoveryWait, afterRecovery };
  })()`);
  console.log('[E2E-WATCHDOG]', JSON.stringify({
    releasedMs: Number(watchdogRes.releasedMs.toFixed(1)),
    watchdogReleases: watchdogRes.afterHung.rpcStats?.watchdogReleases,
    recovered: watchdogRes.recoveryWait >= 0 && watchdogRes.afterRecovery.hostDocTheme === 'dark'
  }));
  assert.ok(watchdogRes.releasedWait >= 0 && watchdogRes.releasedMs <= 500, `Hung RPC watchdog must unblock UI within <=500ms (got ${watchdogRes.releasedMs.toFixed(1)}ms)`);
  assert.equal(watchdogRes.afterHung.rpcStats?.watchdogReleases, 1, `Watchdog release counter must be strictly 1 (no double increment), got ${watchdogRes.afterHung.rpcStats?.watchdogReleases}`);
  assert.ok(watchdogRes.recoveryWait >= 0, 'Subsequent healthy switch must succeed after hung RPC watchdog release');
  assert.equal(watchdogRes.afterRecovery.hostDocTheme, 'dark');

  // === 6. Blink Recalculate Style isolation on Full Workbench .fsp-card + 0px layout shift on scroll ===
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
    // Scroll down to bottom offscreen cards and verify 0px layout shift & live rendered canvases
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

  // === 7. Dark -> Auto (OS Light) zero bounce-back flicker + tinted host sessionTabs --om-st-bg preservation ===
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  const autoAndTintRes = await cdp.evaluate(`(async () => {
    window.__e2e.setPresetColors('light', '#fdf6e3');
    window.__e2e.setDarkInstant();
    await new Promise((r) => setTimeout(r, 120));
    window.__e2e.resetSim();
    window.__sim.rpcDelayMs = 20;
    window.__sim.domFlipDelayMs = 85; // RPC finishes at 20ms, host DOM flips at ~105ms
    window.__sim.flipMode = 'attr+sheet';
    const samples = [];
    window.__e2e.triggerMode('auto');
    // Immediate post-microtask sample
    await Promise.resolve();
    for (let i = 0; i < 20; i++) {
      const s = window.__e2e.snapshotUi();
      samples.push({ hostTheme: s.hostTheme, sliderEff: s.sliderEff, tabsTheme: s.sessionTabsTheme, sidebarTheme: s.sidebarFilterTheme });
      await new Promise((r) => setTimeout(r, 8));
    }
    await new Promise((r) => setTimeout(r, 200));
    const settledSnap = window.__e2e.snapshotUi();
    // Restore default light preset for subsequent stages
    window.__e2e.setPresetColors('light', '#f7f7f8');
    return { samples, settledTabsVarBg: settledSnap.sessionTabsVarBg, settledHostTheme: settledSnap.hostTheme, settledDocTheme: settledSnap.hostDocTheme };
  })()`);
  await cdp.send('Emulation.setEmulatedMedia', { features: [] });
  const autoBounceBacks = autoAndTintRes.samples.filter((s) => s.hostTheme !== 'light' || s.sliderEff !== 'light' || s.tabsTheme !== 'light' || s.sidebarTheme !== 'light');
  assert.equal(autoBounceBacks.length, 0, `Dark->Auto (OS Light) must NEVER bounce back to dark before host DOM flips (bad samples: ${JSON.stringify(autoBounceBacks)})`);
  assert.ok(autoAndTintRes.settledTabsVarBg.includes('#fdf6e3'), `Settled sessionTabs --om-st-bg must preserve tinted host #fdf6e3 (got "${autoAndTintRes.settledTabsVarBg}")`);

  // === 8. External host change invalidation, 120ms normal 2nd-click 0ms delay, caller response isolation, hung Promise <=500ms & drag-cancel 0 RPC ===
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  const hardeningRes = await cdp.evaluate(`(async () => {
    // 8A. External native switch to dark after plugin wrote 'auto' must NOT be skipped
    window.__e2e.setDarkInstant();
    await new Promise((r) => setTimeout(r, 120));
    window.__e2e.resetSim();
    window.__sim.rpcDelayMs = 15;
    window.__sim.domFlipDelayMs = 10;
    window.__sim.flipMode = 'attr+sheet';
    await window.__e2e.setPluginThemeMode('auto', { syncHost: true, hostFollowSystem: true, source: 'menubar' });
    await new Promise((r) => setTimeout(r, 30));
    window.__e2e.applyHostDomTheme('dark', 'attr+sheet');
    window.__sim.rpcCalls.length = 0;
    await window.__e2e.setPluginThemeMode('auto', { syncHost: true, hostFollowSystem: true, source: 'menubar' });
    await new Promise((r) => setTimeout(r, 100));
    const extAutoRpcs = window.__sim.rpcCalls.map((c) => c.mode);

    // 8B. Normal 2nd click at +120ms must NOT wait for burst coalescer (starts immediately)
    await new Promise((r) => setTimeout(r, 120));
    window.__e2e.resetSim();
    window.__sim.rpcDelayMs = 15;
    await window.__e2e.enqueueSingleFlightHostThemeWrite('light');
    await new Promise((r) => setTimeout(r, 120));
    const t2 = performance.now();
    await window.__e2e.enqueueSingleFlightHostThemeWrite('dark');
    const secondClickStartDelayMs = window.__sim.rpcCalls[1] ? (window.__sim.rpcCalls[1].at - t2) : 9999;

    // 8C. Caller response isolation on light(inFlight) -> dark(queued) -> light(hits active) -> dark(queued after burst)
    await new Promise((r) => setTimeout(r, 120));
    window.__e2e.resetSim();
    window.__sim.rpcDelayMs = 120;
    const p1 = window.__e2e.enqueueSingleFlightHostThemeWrite('light');
    const p2 = window.__e2e.enqueueSingleFlightHostThemeWrite('dark');
    const p3 = window.__e2e.enqueueSingleFlightHostThemeWrite('light');
    await new Promise((r) => setTimeout(r, 100)); // still in-flight, outside burst window when #1 completes
    const p4 = window.__e2e.enqueueSingleFlightHostThemeWrite('dark');
    const [r1, r2, r3, r4] = await Promise.all([p1, p2, p3, p4]);

    // 8D. Hung RPC: runMenuThemeSceneTransition() returned Promise itself must resolve <=500ms (no extra trailing 420ms wait)
    window.__e2e.setDarkInstant();
    await new Promise((r) => setTimeout(r, 120));
    window.__e2e.resetSim();
    window.__sim.hangRpc = true;
    window.__sim.flipMode = 'never';
    const tHung0 = performance.now();
    await window.__e2e.runMenuThemeSceneTransition('light');
    const hungPromiseMs = performance.now() - tHung0;
    window.__sim.hangRpc = false;
    window.__sim.flipMode = 'attr+sheet';

    // 8E. Drag preview cancelled by Escape -> 0 spurious host RPCs & wash removed cleanly
    window.__e2e.setDarkInstant();
    await new Promise((r) => setTimeout(r, 120));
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

    // 8F. Slow legitimate RPC (540ms > 380ms watchdog) completing AFTER a newer user click ('dark' at 420ms)
    // must automatically reconcile so host DOM never stays split on stale 'light' while plugin is 'dark'
    window.__e2e.setDarkInstant();
    await new Promise((r) => setTimeout(r, 120));
    window.__e2e.resetSim();
    window.__sim.rpcDelayMs = 540;
    window.__sim.domFlipDelayMs = 0;
    window.__sim.flipMode = 'attr+sheet';
    const slowLightP = window.__e2e.runMenuThemeSceneTransition('light');
    await new Promise((r) => setTimeout(r, 420)); // past 380ms watchdog
    const watchdogCountOnSlow = window.__e2e.snapshotUi().rpcStats?.watchdogReleases || 0;
    window.__sim.rpcDelayMs = 20;
    await window.__e2e.runMenuThemeSceneTransition('dark');
    await slowLightP;
    await new Promise((r) => setTimeout(r, 320)); // past 540ms late completion + 20ms reconcile
    const afterSlowReconcile = window.__e2e.snapshotUi();

    return {
      extAutoRpcs,
      secondClickStartDelayMs,
      callerRes: { r1, r2, r3, r4 },
      hungPromiseMs,
      dragCancel: { washDuringDrag, dragCancelRpcs, washAfterCancel },
      slowReconcile: {
        watchdogCountOnSlow,
        watchdogCountFinal: afterSlowReconcile.rpcStats?.watchdogReleases,
        hostTheme: afterSlowReconcile.hostTheme,
        hostDocTheme: afterSlowReconcile.hostDocTheme,
        rpcs: window.__sim.rpcCalls.map((c) => c.mode)
      }
    };
  })()`);
  await cdp.send('Emulation.setEmulatedMedia', { features: [] });
  console.log('[E2E-HARDENING]', JSON.stringify({
    extAutoRpcs: hardeningRes.extAutoRpcs,
    secondClickStartDelayMs: Number(hardeningRes.secondClickStartDelayMs.toFixed(1)),
    r3Mode: hardeningRes.callerRes.r3?.mode,
    hungPromiseMs: Number(hardeningRes.hungPromiseMs.toFixed(1)),
    dragCancel: hardeningRes.dragCancel,
    slowReconcile: hardeningRes.slowReconcile
  }));
  assert.deepEqual(hardeningRes.extAutoRpcs, ['auto'], `External host change must invalidate burst cache and send 'auto' RPC (got ${JSON.stringify(hardeningRes.extAutoRpcs)})`);
  assert.ok(hardeningRes.secondClickStartDelayMs < 35, `Normal 2nd click at +120ms must dispatch immediately without burst delay (got ${hardeningRes.secondClickStartDelayMs.toFixed(1)}ms)`);
  assert.equal(hardeningRes.callerRes.r3?.mode, 'light', `Coalesced active-mode caller r3 must receive 'light' response, not subsequent 'dark' (got ${JSON.stringify(hardeningRes.callerRes.r3)})`);
  assert.equal(hardeningRes.callerRes.r4?.mode, 'dark');
  assert.ok(hardeningRes.hungPromiseMs <= 500, `runMenuThemeSceneTransition() promise on hung RPC must settle <=500ms (got ${hardeningRes.hungPromiseMs.toFixed(1)}ms)`);
  assert.equal(hardeningRes.dragCancel.washDuringDrag, true, 'Drag preview must show wash');
  assert.deepEqual(hardeningRes.dragCancel.dragCancelRpcs, [], `Drag cancel via Escape must emit 0 spurious host RPCs (got ${JSON.stringify(hardeningRes.dragCancel.dragCancelRpcs)})`);
  assert.equal(hardeningRes.dragCancel.washAfterCancel, false, 'Drag cancel must cleanly remove wash');
  assert.equal(hardeningRes.slowReconcile.watchdogCountOnSlow, 1, `Slow RPC watchdog must increment strictly once (got ${hardeningRes.slowReconcile.watchdogCountOnSlow})`);
  assert.equal(hardeningRes.slowReconcile.hostTheme, 'dark', 'Plugin must remain on latest dark mode');
  assert.equal(hardeningRes.slowReconcile.hostDocTheme, 'dark', `Late slow RPC must reconcile host DOM back to dark (got ${JSON.stringify(hardeningRes.slowReconcile)})`);

  // === 9. Slow 300ms desktop RPC (rpcDelayMs=300, domFlipDelayMs=20): t<=60ms optimistic accent + FSP canvas repaint, 0 duplicate redraws & 1 event after settle ===
  const slowRpcRes = await cdp.evaluate(`(async () => {
    window.__e2e.hostWrap.scrollTop = 0;
    window.__e2e.setDarkInstant();
    await new Promise((r) => setTimeout(r, 150));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    window.__e2e.resetSim();
    window.__sim.rpcDelayMs = 300;
    window.__sim.domFlipDelayMs = 20;
    window.__sim.flipMode = 'attr+sheet';

    const accentBefore = window.__e2e.host.style.getPropertyValue('--ag-host-accent').trim().toLowerCase();
    const beforeRefreshCalls = window.__e2e.fullSessionPanelCtrl.getThemePerfStats().refreshThemeOnlyCalls;
    let paletteEvents = 0;
    const onPalette = () => { paletteEvents += 1; };
    window.addEventListener('ag-host-theme-palette-change', onPalette);

    try {
      const t0 = performance.now();
      window.__e2e.triggerMode('light');
      // runMenuThemeSceneTransition invokes applyMenuThemeMode via Promise.resolve().then(...)
      await Promise.resolve();
      await Promise.resolve();
      const accentAtT0 = window.__e2e.host.style.getPropertyValue('--ag-host-accent').trim().toLowerCase();
      const t0ElapsedMs = performance.now() - t0;

      let earlyReadyMs = -1;
      let earlySnap = null;
      const pollEarlyStart = performance.now();
      while (performance.now() - pollEarlyStart < 200) {
        const curAccent = window.__e2e.host.style.getPropertyValue('--ag-host-accent').trim().toLowerCase();
        const curDelta = window.__e2e.fullSessionPanelCtrl.getThemePerfStats().refreshThemeOnlyCalls - beforeRefreshCalls;
        if (curAccent === '#3274f6' && curDelta >= 1) {
          earlyReadyMs = performance.now() - t0;
          const s = window.__e2e.snapshotUi();
          earlySnap = {
            hostAccent: curAccent,
            fspRefreshDelta: curDelta,
            hostTheme: s.hostTheme,
            hostDocTheme: s.hostDocTheme,
            allCardsLight: s.allCardsLight,
            inFlightHostThemeWriteCount: s.inFlightHostThemeWriteCount,
            paletteEvents
          };
          break;
        }
        await new Promise((r) => setTimeout(r, 4));
      }

      const settleWait = await window.__e2e.waitUntil(() => {
        const s = window.__e2e.snapshotUi();
        return s.hostTheme === 'light'
          && s.hostDocTheme === 'light'
          && !s.hasWash
          && !s.isThemeTransitionActive
          && s.inFlightHostThemeWriteCount === 0
          && !s.sliderState.animating
          && !s.sliderState.thumbAnimating;
      }, 1500);
      const totalSettleMs = performance.now() - t0;
      await new Promise((r) => setTimeout(r, 180));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const finalSnap = window.__e2e.snapshotUi();
      const finalFspRefreshDelta = window.__e2e.fullSessionPanelCtrl.getThemePerfStats().refreshThemeOnlyCalls - beforeRefreshCalls;
      return {
        accentBefore,
        accentAtT0,
        t0ElapsedMs,
        earlyReadyMs,
        earlySnap,
        settleWait,
        totalSettleMs,
        finalHostAccent: window.__e2e.host.style.getPropertyValue('--ag-host-accent').trim().toLowerCase(),
        finalHostTheme: finalSnap.hostTheme,
        finalDocTheme: finalSnap.hostDocTheme,
        finalAllCardsLight: finalSnap.allCardsLight,
        finalFspRefreshDelta,
        paletteEvents
      };
    } finally {
      window.removeEventListener('ag-host-theme-palette-change', onPalette);
    }
  })()`);
  console.log('[E2E-SLOW-RPC-300MS]', JSON.stringify({
    accentBefore: slowRpcRes.accentBefore,
    accentAtT0: slowRpcRes.accentAtT0,
    t0ElapsedMs: Number(slowRpcRes.t0ElapsedMs.toFixed(1)),
    earlyReadyMs: Number(slowRpcRes.earlyReadyMs.toFixed(1)),
    earlySnap: slowRpcRes.earlySnap,
    totalSettleMs: Number(slowRpcRes.totalSettleMs.toFixed(1)),
    finalHostAccent: slowRpcRes.finalHostAccent,
    finalFspRefreshDelta: slowRpcRes.finalFspRefreshDelta,
    paletteEvents: slowRpcRes.paletteEvents
  }));
  assert.equal(slowRpcRes.accentBefore, '#7849d1', `Slow-RPC test must start from Dark accent #7849d1, got ${slowRpcRes.accentBefore}`);
  assert.equal(slowRpcRes.accentAtT0, '#3274f6', `t=0ms optimistic flip must immediately set --ag-host-accent to Light #3274f6 (not stale Dark #7849d1), got ${slowRpcRes.accentAtT0}`);
  assert.ok(slowRpcRes.earlyReadyMs >= 0 && slowRpcRes.earlyReadyMs <= 60, `Slow 300ms RPC must repaint accent & visible FSP canvases within <=60ms (got ${slowRpcRes.earlyReadyMs.toFixed(1)}ms, earlySnap=${JSON.stringify(slowRpcRes.earlySnap)})`);
  assert.ok(slowRpcRes.earlySnap, 'Must capture early repaint snapshot before 300ms RPC completes');
  assert.equal(slowRpcRes.earlySnap.hostAccent, '#3274f6', `Early --ag-host-accent must already be Light #3274f6, got ${slowRpcRes.earlySnap.hostAccent}`);
  assert.equal(slowRpcRes.earlySnap.hostDocTheme, 'dark', 'Early FSP canvas repaint must happen BEFORE 300ms RPC / host DOM flip completes');
  assert.equal(slowRpcRes.earlySnap.inFlightHostThemeWriteCount, 1, 'Early FSP canvas repaint must happen WHILE 300ms RPC is still in-flight');
  assert.equal(slowRpcRes.earlySnap.fspRefreshDelta, 1, `Visible FSP canvases must increment refreshThemeOnlyCalls by 1 within <=60ms, got ${slowRpcRes.earlySnap.fspRefreshDelta}`);
  assert.ok(slowRpcRes.settleWait >= 0, 'Slow 300ms RPC transition must settle cleanly');
  assert.equal(slowRpcRes.finalHostAccent, '#3274f6', `Final --ag-host-accent must remain Light #3274f6 after settle, got ${slowRpcRes.finalHostAccent}`);
  assert.equal(slowRpcRes.finalDocTheme, 'light', 'Host DOM must settle to light after 300ms RPC + 20ms flip');
  assert.equal(slowRpcRes.finalAllCardsLight, true, 'All FSP cards must settle to light');
  assert.equal(slowRpcRes.finalFspRefreshDelta, 1, `Total FSP refreshThemeOnlyCalls delta after 300ms RPC settle must be strictly 1 (0 duplicate redraws), got ${slowRpcRes.finalFspRefreshDelta}`);
  assert.equal(slowRpcRes.paletteEvents, 1, `Total ag-host-theme-palette-change events after 300ms RPC settle must be strictly 1, got ${slowRpcRes.paletteEvents}`);

  // === 10. Round 2 Adversarial Regressions:
  //   10A: Optimistic Light -> Sync Dark commit (ag-host-theme-palette-change before notifyFspThemeOnly) -> Slow 300ms Light RPC must NEVER desync lastFspRefreshedPaletteSig
  //   10B: Warm Stock theme (empty all-null local-api seed bags) under 300ms RPC + 80ms DOM flip -> 0 stale accent, 0 dark border leak, <=60ms FSP repaint, 1 draw & 1 event
  //   10C: Non-transition permanent polarity mismatch respects live inline --primary override + cancelOptimisticFspThemeRaf never calls clearTimeout on a rAF ID + <10ms Dark->Light->Dark reversal cancels stale Light rAF ===
  const round2EdgeRes = await cdp.evaluate(`(async () => {
    // --- 10A: Desync guard after Stage 9's optimistic Light followed by sync Dark commit ---
    window.__e2e.setDarkInstant();
    await new Promise((r) => setTimeout(r, 120));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    window.__e2e.resetSim();
    window.__sim.stockEmptySeeds = false;
    window.__sim.rpcDelayMs = 300;
    window.__sim.domFlipDelayMs = 20;
    window.__sim.flipMode = 'attr+sheet';
    const before10A = window.__e2e.fullSessionPanelCtrl.getThemePerfStats().refreshThemeOnlyCalls;
    let events10A = 0;
    const on10A = () => { events10A += 1; };
    window.addEventListener('ag-host-theme-palette-change', on10A);
    let earlyMs10A = -1;
    let earlyDoc10A = '';
    try {
      const t0 = performance.now();
      window.__e2e.triggerMode('light');
      const poll0 = performance.now();
      while (performance.now() - poll0 < 150) {
        const d = window.__e2e.fullSessionPanelCtrl.getThemePerfStats().refreshThemeOnlyCalls - before10A;
        if (d >= 1) {
          earlyMs10A = performance.now() - t0;
          earlyDoc10A = document.documentElement.getAttribute('data-theme') || '';
          break;
        }
        await new Promise((r) => setTimeout(r, 4));
      }
      await window.__e2e.waitUntil(() => {
        const s = window.__e2e.snapshotUi();
        return s.hostTheme === 'light' && s.hostDocTheme === 'light' && !s.isThemeTransitionActive && s.inFlightHostThemeWriteCount === 0;
      }, 1500);
      await new Promise((r) => setTimeout(r, 180));
    } finally {
      window.removeEventListener('ag-host-theme-palette-change', on10A);
    }
    const res10A = {
      earlyMs: earlyMs10A,
      earlyDocTheme: earlyDoc10A,
      finalFspDelta: window.__e2e.fullSessionPanelCtrl.getThemePerfStats().refreshThemeOnlyCalls - before10A,
      events: events10A
    };

    // --- 10B: Warm Stock theme (empty all-null seed bags) + 300ms RPC + 80ms DOM flip ---
    window.__sim.stockEmptySeeds = true;
    window.__e2e.clearHostConfigSeedsForStockTest();
    window.__sim.rpcDelayMs = 20;
    window.__sim.domFlipDelayMs = 5;
    await window.__e2e.runMenuThemeSceneTransition('light');
    await new Promise((r) => setTimeout(r, 220));
    await window.__e2e.runMenuThemeSceneTransition('dark');
    await new Promise((r) => setTimeout(r, 220));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    window.__e2e.resetSim();
    window.__sim.rpcDelayMs = 300;
    window.__sim.domFlipDelayMs = 80;
    const before10B = window.__e2e.fullSessionPanelCtrl.getThemePerfStats().refreshThemeOnlyCalls;
    let events10B = 0;
    const on10B = () => { events10B += 1; };
    window.addEventListener('ag-host-theme-palette-change', on10B);
    let accentT0_10B = '';
    let borderT0_10B = '';
    let earlyMs10B = -1;
    let earlyDoc10B = '';
    try {
      const t0 = performance.now();
      window.__e2e.triggerMode('light');
      await Promise.resolve();
      await Promise.resolve();
      accentT0_10B = window.__e2e.host.style.getPropertyValue('--ag-host-accent').trim().toLowerCase();
      borderT0_10B = window.__e2e.host.style.getPropertyValue('--ag-host-border').trim().toLowerCase();
      const poll0 = performance.now();
      while (performance.now() - poll0 < 150) {
        const d = window.__e2e.fullSessionPanelCtrl.getThemePerfStats().refreshThemeOnlyCalls - before10B;
        if (d >= 1) {
          earlyMs10B = performance.now() - t0;
          earlyDoc10B = document.documentElement.getAttribute('data-theme') || '';
          break;
        }
        await new Promise((r) => setTimeout(r, 4));
      }
      await window.__e2e.waitUntil(() => {
        const s = window.__e2e.snapshotUi();
        return s.hostTheme === 'light' && s.hostDocTheme === 'light' && !s.isThemeTransitionActive && s.inFlightHostThemeWriteCount === 0;
      }, 1500);
      await new Promise((r) => setTimeout(r, 220));
    } finally {
      window.removeEventListener('ag-host-theme-palette-change', on10B);
      window.__sim.stockEmptySeeds = false;
      window.__e2e.restorePresetHostConfig();
    }
    const res10B = {
      accentAtT0: accentT0_10B,
      borderAtT0: borderT0_10B,
      finalBorder: window.__e2e.host.style.getPropertyValue('--ag-host-border').trim().toLowerCase(),
      finalAccent: window.__e2e.host.style.getPropertyValue('--ag-host-accent').trim().toLowerCase(),
      earlyMs: earlyMs10B,
      earlyDocTheme: earlyDoc10B,
      finalFspDelta: window.__e2e.fullSessionPanelCtrl.getThemePerfStats().refreshThemeOnlyCalls - before10B,
      events: events10B
    };

    // --- 10C-1: Non-transition polarity mismatch must respect live inline --primary override ---
    window.__e2e.setDarkInstant();
    await new Promise((r) => setTimeout(r, 60));
    window.__e2e.resetSim();
    window.__e2e.setThemeModeLocal('light');
    document.documentElement.style.setProperty('--primary', '#0ea5e9');
    window.__e2e.applyTheme({ deferHeavy: false });
    const inlineMismatchAccent = window.__e2e.host.style.getPropertyValue('--ag-host-accent').trim().toLowerCase();
    document.documentElement.style.removeProperty('--primary');

    // --- 10C-2: cancelOptimisticFspThemeRaf must NEVER pass a rAF handle to clearTimeout ---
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

    // --- 10C-3: Rapid Dark -> Light -> Dark reversal BEFORE first rAF cancels stale Light rAF (0 Light canvas paints!) ---
    window.__e2e.setDarkInstant();
    await new Promise((r) => setTimeout(r, 120));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    window.__e2e.resetSim();
    window.__sim.rpcDelayMs = 300;
    window.__sim.domFlipDelayMs = 20;
    const beforeRev = window.__e2e.fullSessionPanelCtrl.getThemePerfStats().refreshThemeOnlyCalls;
    window.__e2e.triggerMode('light');
    await Promise.resolve();
    await Promise.resolve();
    const hadPendingLightRaf = window.__e2e.getOptimisticFspThemeRaf() != null;
    window.__e2e.triggerMode('dark');
    await new Promise((r) => setTimeout(r, 50));
    const revEarlySnap = window.__e2e.snapshotUi();
    const revEarlyDelta = window.__e2e.fullSessionPanelCtrl.getThemePerfStats().refreshThemeOnlyCalls - beforeRev;
    const revEarlySig = window.__e2e.fullSessionPanelCtrl.getLastThemeRefreshSig();
    await window.__e2e.waitUntil(() => {
      const s = window.__e2e.snapshotUi();
      return s.hostTheme === 'dark' && s.hostDocTheme === 'dark' && !s.isThemeTransitionActive && s.inFlightHostThemeWriteCount === 0;
    }, 1500);
    await new Promise((r) => setTimeout(r, 180));
    const revFinalSnap = window.__e2e.snapshotUi();
    const revFinalSig = window.__e2e.fullSessionPanelCtrl.getLastThemeRefreshSig();

    return {
      res10A,
      res10B,
      inlineMismatchAccent,
      rafCancelCheck: { scheduledRaf, clearTimeoutSawRafId },
      rapidReverse: {
        hadPendingLightRaf,
        earlyTheme: revEarlySnap.hostTheme,
        earlyDelta: revEarlyDelta,
        earlySigIsDark: String(revEarlySig).startsWith('D|'),
        finalTheme: revFinalSnap.hostTheme,
        finalDocTheme: revFinalSnap.hostDocTheme,
        finalAccent: window.__e2e.host.style.getPropertyValue('--ag-host-accent').trim().toLowerCase(),
        finalSigIsDark: String(revFinalSig).startsWith('D|')
      }
    };
  })()`);
  console.log('[E2E-ROUND2-HARDENING]', JSON.stringify(round2EdgeRes));
  assert.ok(round2EdgeRes.res10A.earlyMs >= 0 && round2EdgeRes.res10A.earlyMs <= 60, `10A post-sync-dark slow Light RPC must still fire optimistic FSP repaint <=60ms (no lastFspRefreshedPaletteSig desync), got ${JSON.stringify(round2EdgeRes.res10A)}`);
  assert.equal(round2EdgeRes.res10A.earlyDocTheme, 'dark', '10A early repaint must occur before 300ms host DOM flip');
  assert.equal(round2EdgeRes.res10A.finalFspDelta, 1, `10A total FSP redraws must be strictly 1, got ${round2EdgeRes.res10A.finalFspDelta}`);
  assert.equal(round2EdgeRes.res10A.events, 1, `10A total palette events must be strictly 1, got ${round2EdgeRes.res10A.events}`);

  assert.equal(round2EdgeRes.res10B.accentAtT0, '#3274f6', `10B warm Stock theme t=0ms accent must be #3274f6 (not stale Dark #7849d1), got ${round2EdgeRes.res10B.accentAtT0}`);
  assert.equal(round2EdgeRes.res10B.borderAtT0, round2EdgeRes.res10B.finalBorder, `10B warm Stock theme t=0ms border must match final Light border (0 dark border leak), got t0=${round2EdgeRes.res10B.borderAtT0} final=${round2EdgeRes.res10B.finalBorder}`);
  assert.ok(round2EdgeRes.res10B.earlyMs >= 0 && round2EdgeRes.res10B.earlyMs <= 60, `10B warm Stock theme slow 300ms RPC + 80ms DOM flip must repaint FSP <=60ms, got ${JSON.stringify(round2EdgeRes.res10B)}`);
  assert.equal(round2EdgeRes.res10B.earlyDocTheme, 'dark', '10B early repaint must happen before host DOM flips');
  assert.equal(round2EdgeRes.res10B.finalFspDelta, 1, `10B warm Stock theme total FSP redraws must be strictly 1, got ${round2EdgeRes.res10B.finalFspDelta}`);
  assert.equal(round2EdgeRes.res10B.events, 1, `10B warm Stock theme total palette events must be strictly 1, got ${round2EdgeRes.res10B.events}`);

  assert.equal(round2EdgeRes.inlineMismatchAccent, '#0ea5e9', `10C-1 non-transition polarity mismatch must honor live inline --primary #0ea5e9, got ${round2EdgeRes.inlineMismatchAccent}`);
  assert.equal(round2EdgeRes.rafCancelCheck.scheduledRaf, true, '10C-2 optimisticFspThemeRaf must be scheduled');
  assert.equal(round2EdgeRes.rafCancelCheck.clearTimeoutSawRafId, false, '10C-2 cancelOptimisticFspThemeRaf must never pass a rAF handle to clearTimeout');
  assert.equal(round2EdgeRes.rapidReverse.hadPendingLightRaf, true, '10C-3 Light switch must schedule pending optimisticFspThemeRaf before Dark reversal');
  assert.equal(round2EdgeRes.rapidReverse.earlyDelta, 0, `10C-3 pre-rAF Dark->Light->Dark reversal must cancel stale Light rAF with 0 Light redraws, got ${round2EdgeRes.rapidReverse.earlyDelta}`);
  assert.equal(round2EdgeRes.rapidReverse.earlyTheme, 'dark', '10C-3 pre-rAF Dark->Light->Dark reversal must stay Dark');
  assert.equal(round2EdgeRes.rapidReverse.earlySigIsDark, true, '10C-3 cancelled Light rAF must never flip FSP canvas to Light');
  assert.equal(round2EdgeRes.rapidReverse.finalTheme, 'dark');
  assert.equal(round2EdgeRes.rapidReverse.finalDocTheme, 'dark');
  assert.equal(round2EdgeRes.rapidReverse.finalAccent, '#7849d1');
  assert.equal(round2EdgeRes.rapidReverse.finalSigIsDark, true);
});
