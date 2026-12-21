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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-r3-theme-'));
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

function loadColorsSandbox() {
  const colorsSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'colors.js'), 'utf8');
  const hostStyle = new Map();
  const rootStyle = new Map();
  const hostAttrs = new Map();
  const rootAttrs = new Map();
  const makeStyle = (map) => ({
    setProperty: (k, v) => map.set(k, String(v)),
    removeProperty: (k) => map.delete(k),
    getPropertyValue: (k) => map.get(k) || '',
    colorScheme: ''
  });
  const makeEl = (styleMap, attrMap) => ({
    style: makeStyle(styleMap),
    classList: {
      _set: new Set(),
      add(c) { this._set.add(c); },
      remove(c) { this._set.delete(c); },
      contains(c) { return this._set.has(c); }
    },
    setAttribute: (k, v) => attrMap.set(k, String(v)),
    getAttribute: (k) => attrMap.has(k) ? attrMap.get(k) : null,
    removeAttribute: (k) => attrMap.delete(k),
    hasAttribute: (k) => attrMap.has(k)
  });
  const host = makeEl(hostStyle, hostAttrs);
  const documentElement = makeEl(rootStyle, rootAttrs);
  const body = makeEl(new Map(), new Map());
  let bridgeResp = { ok: true, seedsDark: {}, seedsLight: {} };
  const fanoutCalls = [];

  const sb = vm.createContext({
    console,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    Map,
    Set,
    WeakMap,
    RegExp,
    Date,
    Promise,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    setTimeout: (fn) => { sb.__pendingTimers.push(fn); return sb.__pendingTimers.length; },
    clearTimeout: () => {},
    __pendingTimers: [],
    state: { disposed: false },
    host,
    currentThemeMode: 'auto',
    heatPreset: 'blue',
    customColors: {},
    el: () => null,
    t: (k) => k,
    applyHeatmapPalette: () => {},
    syncSwatchAndResetButtons: () => {},
    refreshActiveChartViews: () => {},
    syncQuotaBoardSurfaceTheme: () => { fanoutCalls.push('quotaBoard'); },
    syncClassicTopbarHostAppearance: () => { fanoutCalls.push('classicTopbar'); },
    syncHostChatCanvasBg: (isLight) => { fanoutCalls.push('chatBg:' + (isLight ? 'light' : 'dark')); },
    syncHostSettingsThemeAttrs: () => { fanoutCalls.push('settingsAttrs'); },
    auxFileTabsCtrl: { syncTheme: (th) => fanoutCalls.push('auxFileTabs:' + th) },
    mediaLightboxCtrl: { setTheme: (th) => fanoutCalls.push('mediaLightbox:' + th) },
    sidebarStatusCtrl: { setTheme: (th) => fanoutCalls.push('sidebarStatus:' + th) },
    contextMenuHubCtrl: { setTheme: (th) => fanoutCalls.push('contextMenuHub:' + th) },
    composerDraftsCtrl: { setTheme: (th) => fanoutCalls.push('composerDrafts:' + th) },
    sessionExportCtrl: { setTheme: (th) => fanoutCalls.push('sessionExport:' + th), syncAccent: () => {} },
    sessionStatusPillCtrl: { host: { isConnected: true }, sync: (p) => fanoutCalls.push('statusPill:' + p.theme) },
    sessionViewHandles: {
      context: { setTheme: (th) => fanoutCalls.push('svContext:' + th) },
      stream: { setTheme: (th) => fanoutCalls.push('svStream:' + th) }
    },
    radialHost: makeEl(new Map(), new Map()),
    mainCapsuleHostEl: makeEl(new Map(), new Map()),
    classicTopbarHostEl: makeEl(new Map(), new Map()),
    sessionTabsHostEl: makeEl(new Map(), new Map()),
    document: {
      documentElement,
      body,
      head: null,
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: () => {},
      removeEventListener: () => {}
    },
    window: {
      getComputedStyle: (node) => ({
        getPropertyValue: (k) => node === documentElement ? (rootStyle.get(k) || '') : (node?.style?.getPropertyValue?.(k) || ''),
        backgroundColor: node === documentElement ? (rootStyle.get('--background') || '') : '',
        color: node === documentElement ? (rootStyle.get('--foreground') || '') : ''
      }),
      contextMeterAPI: { hostTheme: async () => bridgeResp },
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => {}
    },
    CustomEvent: class CustomEvent { constructor(name, init) { this.type = name; this.detail = init?.detail; } },
    localStorage: { _m: new Map(), getItem(k) { return this._m.get(k) ?? null; }, setItem(k, v) { this._m.set(k, String(v)); }, removeItem(k) { this._m.delete(k); } }
  });
  vm.runInContext(colorsSrc, sb);
  return {
    sb, host, hostStyle, rootStyle, hostAttrs, rootAttrs, fanoutCalls,
    setBridgeResp: (r) => { bridgeResp = r; }
  };
}

test('Wave R3: 16-theme Chroma-Aware surface stratification (Gruvbox Warm Brown, Solarized, Everforest, Nord, Catppuccin + 4 synthetic pastel holdouts)', async () => {
  const { sb, rootStyle, setBridgeResp } = loadColorsSandbox();

  const themes16 = [
    // 12 training/official/popular themes
    { id: 'default-light', light: true, bg: '#ffffff', fg: '#18181b', accent: '#2563eb', expectNeutralWhite: true },
    { id: 'default-dark', light: false, bg: '#181818', fg: '#f4f4f5', accent: '#3b82f6' },
    { id: 'nord-dark', light: false, bg: '#2e3440', card: '#3b4252', fg: '#d8dee9', accent: '#88c0d0' },
    { id: 'nord-light', light: true, bg: '#eceff4', card: '#e5e9f0', fg: '#2e3440', accent: '#5e81ac', expectChannel: 'b>r' },
    { id: 'catppuccin-mocha', light: false, bg: '#1e1e2e', card: '#313244', fg: '#cdd6f4', accent: '#cba6f7' },
    { id: 'catppuccin-latte', light: true, bg: '#eff1f5', card: '#e6e9ef', fg: '#4c4f69', accent: '#1e66f5', expectChannel: 'b>r' },
    { id: 'gruvbox-material-light', light: true, bg: '#f9f5d7', card: '#ffffff', fg: '#3c3836', accent: '#af3a03', expectWarmRB: 12 },
    { id: 'gruvbox-material-dark', light: false, bg: '#282828', card: '#3c3836', fg: '#ebdbb2', accent: '#fabd2f' },
    { id: 'solarized-light', light: true, bg: '#faf4e5', fg: '#586e75', accent: '#268bd2', expectWarmRB: 12 },
    { id: 'solarized-dark', light: false, bg: '#002b36', card: '#073642', fg: '#93a1a1', accent: '#2aa198' },
    { id: 'everforest-light', light: true, bg: '#f8f0dc', fg: '#5c6a72', accent: '#8da101', expectWarmRB: 12 },
    { id: 'dracula-dark', light: false, bg: '#282a36', card: '#44475a', fg: '#f8f8f2', accent: '#bd93f9' },
    // 4 synthetic holdout light pastel themes (zero theme-name hardcoding validation)
    { id: 'holdout-sakura-pink', light: true, bg: '#fdf0f4', fg: '#4a2535', accent: '#db2777', expectChannel: 'r>g' },
    { id: 'holdout-mint-green', light: true, bg: '#ecf7f1', fg: '#1e3a2f', accent: '#059669', expectChannel: 'g>r' },
    { id: 'holdout-mist-blue', light: true, bg: '#eaf2fa', fg: '#1e334a', accent: '#2563eb', expectChannel: 'b>r' },
    { id: 'holdout-warm-apricot', light: true, bg: '#fbf0df', fg: '#4a3219', accent: '#d97706', expectWarmRB: 12 }
  ];

  for (const th of themes16) {
    rootStyle.set('--background', th.bg);
    rootStyle.set('--foreground', th.fg);
    rootStyle.set('--primary', th.accent);
    setBridgeResp({
      ok: true,
      mode: th.light ? 'light' : 'dark',
      accentLight: th.light ? th.accent : null,
      accentDark: th.light ? null : th.accent,
      seedsLight: th.light ? { background: th.bg, card: th.card || null, foreground: th.fg, primary: th.accent } : {},
      seedsDark: th.light ? {} : { background: th.bg, card: th.card || null, foreground: th.fg, primary: th.accent }
    });
    await sb.refreshHostAccentFromConfigBridge();
    const tokens = sb.resolveHostThemeSurfaceTokens(th.light);
    const surfaces = [tokens.bg, tokens.card, tokens.surface, tokens.inset, tokens.elevated, tokens.popoverBg, tokens.rowBg];

    // WCAG contrast gates across ALL 7 surfaces
    for (const s of surfaces) {
      assert.match(s, /^#[0-9a-f]{6}$/, `${th.id} surface ${s} must be hex`);
      assert.ok(sb.computeContrastRatio(tokens.fg, s) >= 4.5, `${th.id} fg ${tokens.fg} on ${s} < 4.5:1`);
      assert.ok(sb.computeContrastRatio(tokens.secondary, s) >= 4.5, `${th.id} secondary on ${s} < 4.5:1`);
      assert.ok(sb.computeContrastRatio(tokens.muted, s) >= 4.5, `${th.id} muted on ${s} < 4.5:1`);
    }
    for (const s of [tokens.bg, tokens.card, tokens.surface, tokens.elevated, tokens.popoverBg, tokens.rowBg]) {
      assert.ok(sb.computeContrastRatio(tokens.controlBorder, s) >= 3.0, `${th.id} controlBorder on ${s} < 3.0:1`);
    }

    if (th.expectNeutralWhite) {
      assert.equal(tokens.popoverBg, '#ffffff', 'neutral white stock light keeps #ffffff popover');
      assert.equal(tokens.elevated, '#ffffff', 'neutral white stock light keeps #ffffff elevated');
    }
    if (th.expectWarmRB) {
      for (const [label, hex] of [['card', tokens.card], ['inset', tokens.inset], ['elevated', tokens.elevated], ['popoverBg', tokens.popoverBg], ['rowBg', tokens.rowBg]]) {
        const rgb = sb.hexToRgb(hex);
        assert.notEqual(hex, '#ffffff', `${th.id} ${label} must NOT bleach to stark white`);
        assert.ok((rgb.r - rgb.b) >= th.expectWarmRB, `${th.id} ${label} (${hex}) must preserve warm tint R-B>=${th.expectWarmRB}, got ${rgb.r - rgb.b}`);
      }
    }
    if (th.expectChannel) {
      for (const [label, hex] of [['card', tokens.card], ['elevated', tokens.elevated], ['popoverBg', tokens.popoverBg], ['rowBg', tokens.rowBg]]) {
        const rgb = sb.hexToRgb(hex);
        assert.notEqual(hex, '#ffffff', `${th.id} ${label} must NOT bleach to stark white`);
        if (th.expectChannel === 'r>g') assert.ok(rgb.r > rgb.g, `${th.id} ${label} (${hex}) must keep pink r>g`);
        if (th.expectChannel === 'g>r') assert.ok(rgb.g > rgb.r, `${th.id} ${label} (${hex}) must keep mint g>r`);
        if (th.expectChannel === 'b>r') assert.ok(rgb.b > rgb.r, `${th.id} ${label} (${hex}) must keep cool b>r`);
      }
    }
  }
});

test('Wave R3: applyTheme ordering + pendingThemeFanout guarantees full fanout after deferHeavy even when surfaceSync.changed === false', () => {
  const { sb, rootStyle, fanoutCalls } = loadColorsSandbox();
  rootStyle.set('--background', '#f9f5d7');
  rootStyle.set('--foreground', '#3c3836');

  // Switch to light with deferHeavy (simulating active topbar slider transition)
  vm.runInContext("currentThemeMode = 'light'", sb);
  fanoutCalls.length = 0;
  sb.applyTheme({ deferHeavy: true });
  // Lightweight chrome attrs (orb, capsule, session tabs) updated immediately!
  assert.equal(sb.radialHost.getAttribute('data-theme'), 'light');
  assert.equal(sb.mainCapsuleHostEl.getAttribute('data-theme'), 'light');
  assert.equal(sb.sessionTabsHostEl.getAttribute('data-theme'), 'light');
  // Now flush deferred heavy work — surfaceSync.changed is FALSE because tokens were already written in applyTheme!
  // pendingThemeFanout MUST still force full fanout to every controller.
  fanoutCalls.length = 0;
  sb.flushDeferredThemeHeavyWork();
  for (const expected of [
    'sidebarStatus:light', 'contextMenuHub:light', 'sessionExport:light', 'statusPill:light'
  ]) {
    assert.ok(fanoutCalls.includes(expected), `deferred flush missed ${expected}; got ${fanoutCalls.join(', ')}`);
  }

  // Now switch back to dark with deferHeavy and verify light panel-tone is cleared immediately and all controllers fanout to dark
  rootStyle.set('--background', '#2e3440');
  rootStyle.set('--foreground', '#d8dee9');
  vm.runInContext("currentThemeMode = 'dark'", sb);
  sb.applyTheme({ deferHeavy: true });
  assert.equal(sb.radialHost.getAttribute('data-theme'), 'dark');
  assert.equal(sb.radialHost.getAttribute('data-panel-tone'), null, 'radialHost must clear stale data-panel-tone="light"');
  assert.equal(sb.mainCapsuleHostEl.getAttribute('data-theme'), 'dark');
  assert.equal(sb.mainCapsuleHostEl.getAttribute('data-panel-tone'), null, 'mainCapsuleHostEl must clear stale data-panel-tone="light"');
  assert.equal(sb.sessionTabsHostEl.getAttribute('data-theme'), 'dark');

  fanoutCalls.length = 0;
  sb.flushDeferredThemeHeavyWork();
  for (const expected of [
    'sidebarStatus:dark', 'contextMenuHub:dark', 'sessionExport:dark', 'statusPill:dark'
  ]) {
    assert.ok(fanoutCalls.includes(expected), `dark deferred flush missed ${expected}; got ${fanoutCalls.join(', ')}`);
  }
});

test('Wave R3: real Chromium 3x round-trip Gruvbox Warm Light <-> Nord/Default Dark verifying zero stale theme bleed & WCAG >=4.5:1 across all UI surfaces', { timeout: 60000 }, async (t) => {
  const page = await openLocalBrowser(t);
  if (!page) return;
  const { evaluate } = page;

  // Load real modules present in this branch directly into Chromium page
  const filesToLoad = [
    'src/renderer/hstrip-nav.js',
    'src/renderer/status-pill.js',
    'src/renderer/sidebar-status.js',
    'src/renderer/context-menu-hub.js',
    'src/renderer/morph-indicator-toolbar.js'
  ];
  for (const rel of filesToLoad) {
    await evaluate(fs.readFileSync(path.join(__dirname, '..', rel), 'utf8'));
  }

  // Extract styles for radial-orb from styles.css so Chromium tests real CSS selectors
  const stylesCss = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'styles.css'), 'utf8');
  const orbIdx = stylesCss.indexOf('.ctx-radial-orb {');
  const orbCssSlice = stylesCss.slice(orbIdx, orbIdx + 2200);

  // Compute real chroma-aware tokens using colors.js for Gruvbox Warm Light, Nord Dark, Default Dark
  const { sb, rootStyle, setBridgeResp } = loadColorsSandbox();
  const buildVarsFor = async (cfg) => {
    rootStyle.set('--background', cfg.bg);
    rootStyle.set('--foreground', cfg.fg);
    rootStyle.set('--primary', cfg.accent);
    setBridgeResp({
      ok: true,
      mode: cfg.light ? 'light' : 'dark',
      accentLight: cfg.light ? cfg.accent : null,
      accentDark: cfg.light ? null : cfg.accent,
      seedsLight: cfg.light ? { background: cfg.bg, card: cfg.card || null, foreground: cfg.fg, primary: cfg.accent } : {},
      seedsDark: cfg.light ? {} : { background: cfg.bg, card: cfg.card || null, foreground: cfg.fg, primary: cfg.accent }
    });
    await sb.refreshHostAccentFromConfigBridge();
    vm.runInContext("currentThemeMode = '" + (cfg.light ? 'light' : 'dark') + "'", sb);
    sb.syncHostThemeSurfaceCssVars(cfg.light);
    sb.syncHostAccentCssVar({ force: true });
    return Object.fromEntries(rootStyle.entries());
  };

  const palettes = {
    gruvboxLight: await buildVarsFor({ light: true, bg: '#f9f5d7', card: '#ffffff', fg: '#3c3836', accent: '#af3a03' }),
    nordDark: await buildVarsFor({ light: false, bg: '#2e3440', card: '#3b4252', fg: '#d8dee9', accent: '#88c0d0' }),
    defaultDark: await buildVarsFor({ light: false, bg: '#181818', fg: '#f4f4f5', accent: '#3b82f6' })
  };

  const results = await evaluate(`(async () => {
    const palettes = ${JSON.stringify(palettes)};
    const orbCss = ${JSON.stringify(orbCssSlice)};

    const parseRgb = (str) => {
      const m = String(str || '').match(/rgba?\\(\\s*(\\d+(?:\\.\\d+)?)\\s*,\\s*(\\d+(?:\\.\\d+)?)\\s*,\\s*(\\d+(?:\\.\\d+)?)(?:\\s*,\\s*(\\d+(?:\\.\\d+)?))?\\s*\\)/i);
      if (!m) return null;
      return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] == null ? 1 : Number(m[4]) };
    };
    const composite = (fg, bg) => {
      if (!fg) return bg;
      const a = fg.a ?? 1;
      if (a >= 0.999 || !bg) return { r: fg.r, g: fg.g, b: fg.b, a: 1 };
      return {
        r: Math.round(fg.r * a + bg.r * (1 - a)),
        g: Math.round(fg.g * a + bg.g * (1 - a)),
        b: Math.round(fg.b * a + bg.b * (1 - a)),
        a: 1
      };
    };
    const relLum = (c) => {
      const ch = [c.r, c.g, c.b].map(v => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
    };
    const contrast = (c1, c2) => {
      const l1 = relLum(c1), l2 = relLum(c2);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };

    document.body.innerHTML = \`
      <style>
        body { margin: 0; background: var(--ag-host-bg, #181818); color: var(--ag-host-fg, #f4f4f5); }
        #ag-om-session-tabs {
          padding: 6px 10px;
          background: var(--ag-custom-panel-bg, var(--ag-host-chat-bg, var(--ag-host-theme-bg, var(--ag-host-bg, #151518))));
          color: var(--ag-host-fg, #ececef);
        }
      </style>
      <aside id="left-sidebar">
        <div data-testid="sidebar-navigation-items">
          <button type="button" data-testid="plugins-button" style="background:transparent;border:0;color:var(--ag-host-fg);">Plugins</button>
        </div>
        <div data-testid="conversation-list-sidebar">
          <div id="conv-list">
            <div data-testid="conversation-row-sidebar" data-session-id="s1"><span>Session 1</span></div>
            <div data-testid="conversation-row-sidebar" data-session-id="s2"><span>Session 2</span></div>
          </div>
        </div>
      </aside>
      <div id="ag-om-session-tabs-host" data-theme="dark">
        <div id="ag-om-session-tabs">对话 | 上下文 | 流式</div>
      </div>
      <div id="main-capsule-host" data-theme="dark"></div>
      <div id="radial-host" data-theme="dark"></div>
      <main data-testid="conversation-view">
        <div data-testid="agent-response">
          <p id="gal-p"><a href="file:///D:/pix/demo.svg">demo.svg</a></p>
        </div>
      </main>
      <div data-side-panel-open="true">
        <div data-side-panel-focus-scope="true">
          <div data-side-panel-strip="true" style="width:420px;height:36px;">
            <div class="tabs-scroll"><div class="agy-aux-tab"><button type="button" data-tab-id="nat">Native</button></div></div>
          </div>
          <div data-side-panel-body="true" style="position:relative;width:420px;height:260px;"><div id="nat-body">Native</div></div>
        </div>
      </div>
    \`;

    // Mount radial orb shadow host with real styles.css rules
    const radialHost = document.getElementById('radial-host');
    const radialSr = radialHost.attachShadow({ mode: 'open' });
    radialSr.innerHTML = '<style>' + orbCss + '</style><button class="ctx-radial-orb" id="orb"><span>97%</span></button>';

    // Mount morph capsule shadow host with real morph-indicator-toolbar styles & DOM
    const capsuleHost = document.getElementById('main-capsule-host');
    const capsuleSr = capsuleHost.attachShadow({ mode: 'open' });
    const mtbStyle = document.createElement('style');
    mtbStyle.textContent = AGMorphIndicatorToolbar.MTB_PROD_CSS;
    capsuleSr.appendChild(mtbStyle);
    const mtbRoot = AGMorphIndicatorToolbar.buildMorphToolbarDom(document, 'zh-CN');
    capsuleSr.appendChild(mtbRoot);
    const mtbCtrl = { destroy: () => { try { mtbRoot.remove(); } catch { } } };

    let curTheme = 'dark';
    // Mount real sidebar-status with draft + in_progress chips via storage contract
    AGStatusPill.ensureStatusPillStyles?.(document);
    const sbMem = new Map();
    const sbStorage = {
      getItem: (k) => sbMem.get(k) ?? null,
      setItem: (k, v) => sbMem.set(k, String(v)),
      removeItem: (k) => sbMem.delete(k)
    };
    sbStorage.setItem(AGStatusPill.STATUS_STORAGE_KEY, JSON.stringify({
      s1: { status: 'draft', updatedAt: Date.now() },
      s2: { status: 'in_progress', updatedAt: Date.now() }
    }));
    const sbStatus = AGSidebarStatus.createSidebarStatusController({
      document, window, lang: 'zh-CN', theme: 'dark',
      storage: sbStorage,
      enabled: true, showFilterBar: true
    });
    sbStatus.start();

    const applyPalette = (name, isLight) => {
      curTheme = isLight ? 'light' : 'dark';
      const vars = palettes[name];
      document.documentElement.setAttribute('data-theme', curTheme);
      for (const [k, v] of Object.entries(vars)) {
        if (v) document.documentElement.style.setProperty(k, v);
        else document.documentElement.style.removeProperty(k);
      }
      // Enforce tone-matched chat bg (never bleed warm-light into dark)
      document.documentElement.style.setProperty('--ag-host-chat-bg', vars['--ag-host-bg']);
      for (const h of [radialHost, capsuleHost, document.getElementById('ag-om-session-tabs-host')]) {
        h.setAttribute('data-theme', curTheme);
        if (isLight) h.setAttribute('data-panel-tone', 'light');
        else h.removeAttribute('data-panel-tone');
      }
      sbStatus.setTheme(curTheme);
    };

    const sampleAll = (phase) => {
      const pageBg = parseRgb(getComputedStyle(document.body).backgroundColor) || { r: 24, g: 24, b: 24, a: 1 };
      const sampleEl = (el, fallbackBg = pageBg) => {
        if (!el) return null;
        const cs = getComputedStyle(el);
        const bg = composite(parseRgb(cs.backgroundColor), fallbackBg);
        const fg = composite(parseRgb(cs.color), bg);
        return { bg, fg, lum: relLum(bg), rb: bg.r - bg.b, cr: contrast(fg, bg) };
      };
      const orbEl = radialSr.querySelector('.ctx-radial-orb');
      const capShell = capsuleSr.querySelector('.ag-v2-mtb-shell') || capsuleSr.querySelector('.ag-v2-mtb-root');
      const capText = capsuleSr.querySelector('#ag-v2-mtb-quota-text, .ag-v2-mtb-quota-label, .ag-v2-mtb-root');
      const sessionTabs = document.getElementById('ag-om-session-tabs');
      const draftChip = document.querySelector('[data-testid="ag-sb-filter-chip-draft"]');
      const capBgSample = sampleEl(capShell, pageBg);
      const capFgRgb = capText ? parseRgb(getComputedStyle(capText).color) : null;
      return {
        phase,
        sessionTabs: sampleEl(sessionTabs, pageBg),
        radialOrb: sampleEl(orbEl, pageBg),
        capsuleQuota: capBgSample && capFgRgb ? { ...capBgSample, cr: contrast(capFgRgb, capBgSample.bg) } : capBgSample,
        sidebarChipDraft: sampleEl(draftChip, pageBg)
      };
    };

    const rounds = [];
    for (let r = 1; r <= 3; r++) {
      applyPalette('gruvboxLight', true);
      await new Promise(res => setTimeout(res, 240));
      rounds.push(sampleAll('r' + r + '-gruvbox-light'));

      applyPalette(r % 2 === 1 ? 'nordDark' : 'defaultDark', false);
      await new Promise(res => setTimeout(res, 240));
      rounds.push(sampleAll('r' + r + '-dark'));
    }

    sbStatus.dispose();
    mtbCtrl.destroy?.();
    return rounds;
  })()`);

  assert.equal(results.length, 6);
  for (const snap of results) {
    const isLight = snap.phase.includes('light');
    if (isLight) {
      // Warm Gruvbox Light: zero white bleaching (R-B >= 12) and bright warm surfaces (lum > 0.65)
      for (const key of ['sessionTabs', 'radialOrb', 'capsuleQuota']) {
        const s = snap[key];
        assert.ok(s, `${snap.phase} missing ${key}`);
        assert.ok(s.lum > 0.65, `${snap.phase} ${key} stuck in dark! lum=${s.lum.toFixed(3)}`);
        assert.ok(s.rb >= 12, `${snap.phase} ${key} bleached to white! R-B=${s.rb} rgb(${s.bg.r},${s.bg.g},${s.bg.b})`);
        assert.ok(s.cr >= 4.5, `${snap.phase} ${key} contrast < 4.5:1: ${s.cr.toFixed(2)}`);
      }
      assert.ok(snap.sidebarChipDraft && snap.sidebarChipDraft.lum > 0.65, `${snap.phase} sidebar draft chip stuck in dark! lum=${snap.sidebarChipDraft?.lum}`);
      assert.ok(snap.sidebarChipDraft.rb >= 12, `${snap.phase} sidebar draft chip not warm-tinted! R-B=${snap.sidebarChipDraft.rb}`);
      assert.ok(snap.sidebarChipDraft.cr >= 4.5, `${snap.phase} sidebar draft chip contrast < 4.5:1: ${snap.sidebarChipDraft.cr}`);
    } else {
      // Dark round-trip: 100% synced back to dark (lum < 0.25, zero warm-light bleed) & WCAG >= 4.5:1
      for (const key of ['sessionTabs', 'radialOrb', 'capsuleQuota', 'sidebarChipDraft']) {
        const s = snap[key];
        assert.ok(s, `${snap.phase} missing ${key}`);
        assert.ok(s.lum < 0.25, `${snap.phase} ${key} has stale light bleed! lum=${s.lum.toFixed(3)} rgb(${s.bg.r},${s.bg.g},${s.bg.b})`);
        assert.ok(s.cr >= 4.5, `${snap.phase} ${key} dark contrast < 4.5:1 (invisible text!): ${s.cr.toFixed(2)}`);
      }
    }
  }
});
