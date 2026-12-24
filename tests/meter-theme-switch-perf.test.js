'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { CdpClient, findBrowserExecutable, waitForPageReady } = require('./host-settings-browser-fixture');

async function openLocalBrowser(t) {
  const browser = findBrowserExecutable().path;
  if (!browser) { t.skip('No local Chromium browser'); return null; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-r4-perf-'));
  t.after(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { } });
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html><body data-fixture="ready"></body></html>');
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  t.after(() => { server.close(); server.closeAllConnections(); });
  const origin = 'http://127.0.0.1:' + server.address().port;
  const proc = spawn(browser, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
    '--disable-extensions', '--disable-sync', '--remote-debugging-port=0', '--user-data-dir=' + dir,
    '--window-size=1120,820', origin + '/'
  ], { stdio: 'ignore', windowsHide: true });
  let cdp;
  const closed = new Promise(resolve => proc.once('close', resolve));
  t.after(async () => {
    if (cdp) { try { await Promise.race([closed, cdp.send('Browser.close').catch(() => {})]); } catch { } cdp.close(); }
    if (proc.pid && proc.exitCode === null && proc.signalCode === null) proc.kill();
    proc.unref();
  });
  const deadline = Date.now() + 15000;
  while (!cdp && Date.now() < deadline) {
    await delay(75);
    try {
      const port = Number(fs.readFileSync(path.join(dir, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
      if (!port) continue;
      const tabs = await (await fetch('http://127.0.0.1:' + port + '/json/list', { signal: AbortSignal.timeout(1500) })).json();
      const tab = tabs.find(entry => entry.type === 'page' && entry.url === origin + '/');
      if (tab) cdp = new CdpClient(tab.webSocketDebuggerUrl);
    } catch { }
  }
  if (!cdp) throw new Error('Chromium did not load local fixture');
  await cdp.connect();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await waitForPageReady(cdp, 'document.body?.dataset.fixture === "ready" && document.readyState === "complete"', 8000);
  return { evaluate: expr => cdp.evaluate(expr) };
}

test('Wave R4: pure-JS OKLab/OKLCH/sRGB/HSL/var() color parsing achieves 0 DOM probes and waitHostFlip has 0 setInterval polling', () => {
  const triSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'theme-tri-switch.js'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');

  // Contract: waitHostFlip MUST NOT use 20ms setInterval polling
  const wfStart = mainSrc.indexOf('const waitHostFlip = () =>');
  const wfEnd = mainSrc.indexOf('themeTransitionTargetMode = mode;', wfStart);
  assert.ok(wfStart > 0 && wfEnd > wfStart, 'waitHostFlip block must exist');
  assert.equal(/setInterval\s*\(/.test(mainSrc.slice(wfStart, wfEnd)), false, 'waitHostFlip must not use setInterval polling');

  const ctx = vm.createContext({ window: {}, Math, Number, String, Boolean, Array, Object, Map, Set, RegExp, parseFloat, parseInt, isFinite, isNaN });
  vm.runInContext(triSrc, ctx);
  const mod = ctx.window.AGThemeTriSwitch;
  mod.resetPerfStats();

  // Verify pure-JS parseColor across modern CSS Color 4 formats
  assert.deepEqual([...mod.parseColor('#f9f5d7')], [249, 245, 215, 1]);
  assert.deepEqual([...mod.parseColor('rgb(46, 52, 64)')], [46, 52, 64, 1]);
  assert.deepEqual([...mod.parseColor('hsl(220 16% 22%)')], [47, 53, 65, 1]);
  assert.deepEqual([...mod.parseColor('color(srgb 0.18 0.2 0.25)')], [46, 51, 64, 1]);
  const okLabWhite = mod.parseColor('oklab(1 0 0)');
  assert.ok(okLabWhite && okLabWhite[0] >= 253 && okLabWhite[1] >= 253 && okLabWhite[2] >= 253, 'oklab white parse failed');
  const okLchAccent = mod.parseColor('oklch(0.62 0.18 255)');
  assert.ok(okLchAccent && okLchAccent[2] > okLchAccent[0], 'oklch blue accent parse failed');

  // Verify readHostTokens with OKLCH / OKLab / var() incurs 0 DOM probes even if createElement is poisoned
  let probeCreated = 0;
  const fakeDoc = {
    documentElement: { getAttribute: () => 'dark', classList: { contains: () => false }, style: {} },
    body: { getAttribute: () => 'dark', classList: { contains: () => false }, style: {}, appendChild: () => { probeCreated += 1; } },
    createElement: () => { probeCreated += 1; return { style: {}, setAttribute: () => {} }; }
  };
  const cssVars = {
    '--sidebar': 'oklch(0.24 0.02 255)',
    '--background': 'oklab(0.22 -0.005 -0.015)',
    '--foreground': 'color(srgb 0.92 0.93 0.95)',
    '--border': 'rgba(255, 255, 255, 0.14)',
    '--primary': 'var(--accent)',
    '--accent': 'oklch(0.65 0.19 255)'
  };
  const fakeWin = {
    getComputedStyle: () => ({
      backgroundColor: 'rgba(0, 0, 0, 0)',
      color: 'rgb(235, 238, 244)',
      getPropertyValue: (k) => cssVars[k] || ''
    })
  };
  for (let i = 0; i < 10; i++) {
    const tokens = mod.readHostTokens({ ownerDocument: fakeDoc, parentElement: null }, { document: fakeDoc, window: fakeWin, mode: 'dark' });
    assert.ok(tokens && tokens.surface && tokens.accent);
  }
  // Verify chained var(--a)->var(--b)->hex and dynamic color-mix(... var(--foreground)) never pollute cache across theme switches (0 DOM probes)
  let dynFg = 'rgb(240, 240, 240)';
  const dynVars = { '--border': 'color-mix(in srgb, var(--foreground) 15%, transparent)', '--primary': 'var(--brand)', '--brand': '#e11d48' };
  const dynWin = {
    getComputedStyle: () => ({
      backgroundColor: 'rgba(0, 0, 0, 0)',
      color: dynFg,
      getPropertyValue: (k) => k === '--foreground' ? dynFg : (dynVars[k] || '')
    })
  };
  const dTok = mod.readHostTokens({ ownerDocument: fakeDoc, parentElement: null }, { document: fakeDoc, window: dynWin, mode: 'dark' });
  assert.deepEqual([...dTok.border.slice(0, 3)], [240, 240, 240]);
  assert.deepEqual([...dTok.accent.slice(0, 3)], [225, 29, 72]);
  dynFg = 'rgb(20, 20, 20)';
  const lTok = mod.readHostTokens({ ownerDocument: fakeDoc, parentElement: null }, { document: fakeDoc, window: dynWin, mode: 'light' });
  assert.deepEqual([...lTok.border.slice(0, 3)], [20, 20, 20], 'color-mix(... var(--foreground)) must NOT return stale dark border after switching to light');
  assert.equal(probeCreated, 0, 'modern CSS color parsing must create 0 DOM probes');
  assert.equal(mod.getPerfStats().domProbeCount, 0, 'domProbeCount must remain 0');
});

test('Wave R4: hidden panels incur 0 redraws on theme switch & syncHostThemeSurfaceCssVars + overlay resolve incur 0 DOM probes', () => {
  const colorsSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'colors.js'), 'utf8');
  const rootStyle = new Map([
    ['--background', '#f9f5d7'],
    ['--foreground', '#3c3836'],
    ['--sidebar', 'oklch(0.95 0.03 95)'],
    ['--secondary-foreground', 'var(--foreground)']
  ]);
  const hostStyle = new Map();
  let setPropCount = 0;
  let chartRedraws = 0;
  let fspRedraws = 0;
  let settingsRedraws = 0;
  let quotaRedraws = 0;
  const makeStyle = (m) => ({
    setProperty: (k, v) => { setPropCount += 1; m.set(k, String(v)); },
    removeProperty: (k) => m.delete(k),
    getPropertyValue: (k) => m.get(k) || ''
  });
  const makeEl = (m) => {
    const attrs = new Map();
    return {
      style: makeStyle(m),
      classList: { contains: () => false, add: () => {}, remove: () => {} },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      removeAttribute: (k) => attrs.delete(k)
    };
  };
  const hiddenPanelEl = { isConnected: true, hidden: true, style: { display: 'none' }, getAttribute: () => null, classList: { contains: () => false } };
  const visibleFspInnerEl = { isConnected: true, hidden: false, style: { display: '' }, getAttribute: () => null, classList: { contains: () => false } };
  let fspFactoryCalls = 0;
  let realFspRedraws = 0;
  let overlayProbeOut = '#1e1e1e';
  const sb = vm.createContext({
    console, Math, Number, String, Boolean, Array, Object, JSON, Map, Set, WeakMap, RegExp, Date, Promise,
    parseInt, parseFloat, isNaN, isFinite,
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout: () => {},
    state: { disposed: false },
    host: makeEl(hostStyle),
    hostSettingsModalOpen: false,
    lastComputedQuotaView: { ok: true },
    // Production contract: #panel and #panel-quota are hidden while inner #fsp-root is non-hidden; fullSessionPanelCtrl has NO isOpen() method
    fullSessionPanelCtrl: null,
    el: (id) => (id === 'panel' || id === 'panel-quota') ? hiddenPanelEl : (id === 'fsp-root' ? visibleFspInnerEl : null),
    t: (k) => k,
    heatPreset: 'blue',
    customColors: {},
    applyHeatmapPalette: () => {},
    syncSwatchAndResetButtons: () => { chartRedraws += 1; },
    refreshActiveChartViews: () => { chartRedraws += 1; },
    renderQuotaBoard: () => { quotaRedraws += 1; },
    syncHostSettingsUi: () => { settingsRedraws += 1; },
    getFullSessionPanelCtrl: () => { fspFactoryCalls += 1; return { refreshI18nAndTheme: () => { fspRedraws += 1; } }; },
    document: {
      documentElement: makeEl(rootStyle),
      body: { ...makeEl(new Map()), appendChild: () => {} },
      head: null,
      createElement: () => ({ style: {}, setAttribute: () => {} }),
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      removeEventListener: () => {}
    },
    window: {
      getComputedStyle: (node) => ({
        getPropertyValue: (k) => rootStyle.get(k) || '',
        backgroundColor: node === sb.document?.documentElement ? (rootStyle.get('--background') || '') : overlayProbeOut,
        color: rootStyle.get('--foreground') || ''
      }),
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => {}
    },
    getComputedStyle: () => ({
      getPropertyValue: (k) => rootStyle.get(k) || '',
      backgroundColor: rootStyle.get('--background') || '',
      color: rootStyle.get('--foreground') || ''
    }),
    CustomEvent: class CustomEvent { constructor(n) { this.type = n; } },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} }
  });
  vm.runInContext(colorsSrc, sb);

  setPropCount = 0;
  chartRedraws = 0;
  fspRedraws = 0;
  settingsRedraws = 0;
  quotaRedraws = 0;
  vm.runInContext("currentThemeMode = 'light'; applyTheme({ deferHeavy: true }); flushDeferredThemeHeavyWork();", sb);
  const overlay = sb.resolveNativeTitlebarOverlayColors();
  assert.match(overlay.bg, /^#[0-9a-f]{6}$/);
  assert.match(overlay.fg, /^#[0-9a-f]{6}$/);
  assert.equal(vm.runInContext('_overlayDomProbeCount', sb), 0, 'overlay color resolution must perform 0 DOM probes');
  assert.equal(fspFactoryCalls, 0, 'background theme switch must NEVER lazily instantiate unopened FSP controller');
  assert.equal(chartRedraws, 0, 'hidden main panel must perform 0 chart/swatch redraws on theme switch');
  assert.equal(fspRedraws, 0, 'closed FSP must perform 0 redraws on theme switch');
  assert.equal(settingsRedraws, 0, 'closed settings modal must perform 0 redraws on theme switch');
  assert.equal(quotaRedraws, 0, 'hidden #panel-quota must perform 0 redraws on theme switch');
  assert.equal(vm.runInContext('deferredPanelThemeDirty', sb), true, 'hidden main panel must be marked dirty for on-open redraw');
  assert.equal(vm.runInContext('deferredQuotaThemeDirty', sb), true, 'hidden #panel-quota must be marked dirty for on-open redraw');
  assert.equal(vm.runInContext('deferredSettingsThemeDirty', sb), true, 'closed settings modal must be marked dirty for on-open redraw');
  assert.ok(setPropCount < 80, `single theme switch style.setProperty count must be < 80, got ${setPropCount}`);

  // When fullSessionPanelCtrl IS already constructed (without isOpen/getRootElement, matching production) but #panel is hidden:
  // still 0 redraws and deferredFspThemeDirty must be set to true!
  sb.fullSessionPanelCtrl = { refreshI18nAndTheme: () => { realFspRedraws += 1; } };
  vm.runInContext("currentThemeMode = 'dark'; applyTheme({ deferHeavy: true }); flushDeferredThemeHeavyWork();", sb);
  assert.equal(realFspRedraws, 0, 'real production FSP ctrl (no isOpen method) must perform 0 redraws when #panel is hidden');
  assert.equal(vm.runInContext('deferredFspThemeDirty', sb), true, 'hidden FSP must be marked dirty for on-open refresh');

  // Dynamic color-mix(... var(--background)) in resolveCssColorToHex must NEVER pollute _overlayCssColorCache across themes
  rootStyle.set('--background', '#1e1e1e');
  overlayProbeOut = '#1e1e1e';
  assert.equal(sb.resolveCssColorToHex('color-mix(in srgb, var(--background) 80%, black)', 'backgroundColor'), '#1e1e1e');
  rootStyle.set('--background', '#f9f5d7');
  overlayProbeOut = '#f9f5d7';
  assert.equal(sb.resolveCssColorToHex('color-mix(in srgb, var(--background) 80%, black)', 'backgroundColor'), '#f9f5d7');
});

test('Wave R4: real Chromium perf benchmark (5x Dark<->Light & 5x WarmLight<->Dark): 0 DOM probes, <80 setProperty/switch, <=2 surfaceSync/switch, max main-thread task <16ms or >=70% faster than legacy storm', { timeout: 60000 }, async (t) => {
  const page = await openLocalBrowser(t);
  if (!page) return;
  const { evaluate } = page;

  await evaluate(fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'theme-tri-switch.js'), 'utf8'));

  // Extract real colors.js helpers + measure real style.setProperty & main-thread switch cost across 18 mounted Shadow DOM hosts
  const colorsSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'colors.js'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'main.js'), 'utf8');
  const syncAttrsStart = mainSrc.indexOf('const LEGACY_CHILD_COPY_VARS =');
  const syncAttrsEnd = mainSrc.indexOf('const elPortalRoots = new Set();', syncAttrsStart);
  assert.ok(syncAttrsStart > 0 && syncAttrsEnd > syncAttrsStart);
  const realSyncAttrsSnippet = mainSrc.slice(syncAttrsStart, syncAttrsEnd);

  const bench = await evaluate(`(async () => {
    const childHosts = [];
    for (let i = 0; i < 18; i++) {
      const h = document.createElement('div');
      h.id = 'child-host-' + i;
      const sr = h.attachShadow({ mode: 'open' });
      sr.innerHTML = '<style>div{color:var(--ag-host-fg);background:var(--ag-host-bg);}</style><div>Child ' + i + '</div>';
      document.body.appendChild(h);
      childHosts.push(h);
    }
    const sw = AGThemeTriSwitch.mount({
      document, window,
      getMode: () => window.__curMode || 'dark',
      getEffective: () => window.__curEff || 'dark',
      onSelect: () => {}
    });
    document.body.appendChild(sw.host);

    // 1. Measure legacy baseline: 18 hosts x 44 setProperty + 4 DOM probe sync-recalcs per switch
    const legacyVars = Array.from({ length: 44 }, (_, i) => '--ag-legacy-' + i);
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;width:0;height:0;opacity:0;pointer-events:none;';
    document.body.appendChild(probe);
    const legacyTimes = [];
    for (let r = 0; r < 5; r++) {
      const t0 = performance.now();
      for (const expr of ['oklch(0.95 0.03 95)', 'oklab(0.24 -0.01 -0.02)', 'color(srgb 0.2 0.3 0.5)', 'hsl(210 40% 30%)']) {
        probe.style.color = '';
        probe.style.color = expr;
        void getComputedStyle(probe).color;
      }
      for (const h of childHosts) {
        h.setAttribute('data-theme', r % 2 ? 'light' : 'dark');
        for (const v of legacyVars) h.style.setProperty(v, r % 2 ? '#f9f5d7' : '#2e3440');
      }
      void document.body.offsetHeight;
      legacyTimes.push(performance.now() - t0);
    }
    probe.remove();

    // 2. Instrument real CSSStyleDeclaration.prototype.setProperty for optimized path
    const origSetProp = CSSStyleDeclaration.prototype.setProperty;
    let writesThisSwitch = 0;
    let counting = false;
    CSSStyleDeclaration.prototype.setProperty = function(prop, val, prio) {
      if (counting) writesThisSwitch += 1;
      return origSetProp.call(this, prop, val, prio);
    };

    const setAttrIfChanged = (el, k, v) => { if (el.getAttribute(k) !== v) el.setAttribute(k, v); };
    const removeAttrIfPresent = (el, k) => { if (el.hasAttribute(k)) el.removeAttribute(k); };
    const setStylePropIfChanged = (el, k, v) => {
      if (v) { if (el.style.getPropertyValue(k) !== v) el.style.setProperty(k, v); }
      else if (el.style.getPropertyValue(k)) el.style.removeProperty(k);
    };

    // Mount real colors.js surface engine in isolated closure
    const host = document.createElement('div');
    document.body.appendChild(host);
    const rootEl = document.documentElement;
    const state = { disposed: false };
    const el = () => null;
    const t = k => k;
    const syncHostChatCanvasBg = () => {};
    const syncHostTypographyCssVars = () => {};
    const radialHost = childHosts[0];
    const modalTopHost = childHosts[1];
    const classicTopbarHostEl = childHosts[2];
    const mainCapsuleHostEl = childHosts[3];
    const sessionTabsHostEl = childHosts[4];
    const sessionViewsStageEl = childHosts[5];
    const compactFullOverlayCloseBar = childHosts[6];
    const hostSettingsCtrl = {
      getPageHost: () => childHosts[7],
      getCompactPageHost: () => childHosts[8],
      getAccountsPageHost: () => childHosts[9],
      getModelsPageHost: () => childHosts[10],
      getComposerGlowPageHost: () => childHosts[11]
    };
    const compactRightPaneCtrl = { getHostElement: () => childHosts[12] };
    const sidebarAccountCtrl = { getHostElement: () => childHosts[13] };
    const accountSwitchOverlayCtrl = { getHostElement: () => childHosts[14] };
    const contextMenuHubCtrl = { getMenuHost: () => childHosts[15], getHtmlGuardHost: () => childHosts[16] };
    const composerDraftsCtrl = { getBannerHost: () => childHosts[17] };
    const auxFileTabsCtrl = { getBodyHost: () => null };
    const menuBarThemeSwitch = sw;

    // Evaluate real colors.js + real syncHostSettingsThemeAttrs
    ${colorsSrc}
    ${realSyncAttrsSnippet}

    let surfaceSyncCalls = 0;
    const origSyncSurface = syncHostThemeSurfaceCssVars;
    syncHostThemeSurfaceCssVars = function(...args) {
      if (counting) surfaceSyncCalls += 1;
      return origSyncSurface.apply(this, args);
    };

    AGThemeTriSwitch.resetPerfStats();
    _overlayDomProbeCount = 0;

    const sequence = [
      // 5x Dark <-> Light
      { mode: 'light', bg: '#ffffff', fg: '#18181b', accent: 'oklch(0.55 0.21 260)' },
      { mode: 'dark',  bg: '#181818', fg: '#f4f4f5', accent: 'oklch(0.65 0.19 255)' },
      { mode: 'light', bg: '#ffffff', fg: '#18181b', accent: 'oklch(0.55 0.21 260)' },
      { mode: 'dark',  bg: '#181818', fg: '#f4f4f5', accent: 'oklch(0.65 0.19 255)' },
      { mode: 'light', bg: '#ffffff', fg: '#18181b', accent: 'oklch(0.55 0.21 260)' },
      // 5x WarmLight <-> Dark
      { mode: 'dark',  bg: '#2e3440', fg: '#d8dee9', accent: '#88c0d0' },
      { mode: 'light', bg: '#f9f5d7', fg: '#3c3836', accent: '#af3a03' },
      { mode: 'dark',  bg: '#2e3440', fg: '#d8dee9', accent: '#88c0d0' },
      { mode: 'light', bg: '#f9f5d7', fg: '#3c3836', accent: '#af3a03' },
      { mode: 'dark',  bg: '#181818', fg: '#f4f4f5', accent: '#3b82f6' }
    ];

    const optTimes = [];
    const writesPerSwitch = [];
    const surfaceCallsPerSwitch = [];

    for (const step of sequence) {
      // Simulate host applying new CSS vars before plugin switch settles
      origSetProp.call(rootEl.style, '--background', step.bg);
      origSetProp.call(rootEl.style, '--foreground', step.fg);
      origSetProp.call(rootEl.style, '--primary', step.accent);
      rootEl.setAttribute('data-theme', step.mode);
      window.__curMode = step.mode;
      window.__curEff = step.mode;
      currentThemeMode = step.mode;

      writesThisSwitch = 0;
      surfaceSyncCalls = 0;
      counting = true;
      const t0 = performance.now();
      applyTheme({ deferHeavy: true });
      sw.sync(step.mode, step.mode);
      sw.refreshPalette(true, step.mode);
      const tClick = performance.now() - t0;
      const t1 = performance.now();
      flushDeferredThemeHeavyWork();
      const tFlush = performance.now() - t1;
      counting = false;

      optTimes.push(Math.max(tClick, tFlush));
      writesPerSwitch.push(writesThisSwitch);
      surfaceCallsPerSwitch.push(surfaceSyncCalls);
      await new Promise(r => requestAnimationFrame(r));
    }

    // Verify Shadow DOM children inherited the final dark theme natively via :root (even without inline copies!)
    const inheritedBg = getComputedStyle(childHosts[10].shadowRoot.firstElementChild.nextElementSibling).backgroundColor;
    const triStats = AGThemeTriSwitch.getPerfStats();
    const overlayProbes = _overlayDomProbeCount;
    CSSStyleDeclaration.prototype.setProperty = origSetProp;
    sw.destroy?.();

    return {
      legacyAvgMs: legacyTimes.reduce((a, b) => a + b, 0) / legacyTimes.length,
      optMaxTaskMs: Math.max(...optTimes),
      optAvgTaskMs: optTimes.reduce((a, b) => a + b, 0) / optTimes.length,
      maxWritesPerSwitch: Math.max(...writesPerSwitch),
      avgWritesPerSwitch: writesPerSwitch.reduce((a, b) => a + b, 0) / writesPerSwitch.length,
      maxSurfaceSyncPerSwitch: Math.max(...surfaceCallsPerSwitch),
      triDomProbes: triStats.domProbeCount,
      overlayDomProbes: overlayProbes,
      inheritedBg
    };
  })()`);

  assert.equal(bench.triDomProbes, 0, `theme-tri-switch DOM probes must be 0, got ${bench.triDomProbes}`);
  assert.equal(bench.overlayDomProbes, 0, `overlay DOM probes must be 0, got ${bench.overlayDomProbes}`);
  assert.ok(bench.maxSurfaceSyncPerSwitch <= 2, `syncHostThemeSurfaceCssVars calls/switch must be <= 2, got ${bench.maxSurfaceSyncPerSwitch}`);
  assert.ok(bench.maxWritesPerSwitch < 80, `style.setProperty writes/switch must be < 80, got ${bench.maxWritesPerSwitch}`);
  const speedup = bench.legacyAvgMs > 0 ? (1 - bench.optAvgTaskMs / bench.legacyAvgMs) : 1;
  assert.ok(
    bench.optMaxTaskMs < 16 || speedup >= 0.7,
    `max main-thread task must be <16ms or >=70% faster (optMax=${bench.optMaxTaskMs.toFixed(2)}ms, optAvg=${bench.optAvgTaskMs.toFixed(2)}ms, legacyAvg=${bench.legacyAvgMs.toFixed(2)}ms)`
  );
  // Final step was Default Dark (#181818 = rgb(24, 24, 24)) -> verify Shadow DOM child inherited live :root var
  assert.equal(bench.inheritedBg, 'rgb(24, 24, 24)', `Shadow DOM child failed to inherit :root --ag-host-bg: ${bench.inheritedBg}`);
  console.log('[R4 PERF BENCH]', JSON.stringify(bench));
});
