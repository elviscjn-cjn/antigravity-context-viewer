'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const http = require('node:http');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const localApi = require(path.join(ROOT, 'lib', 'local-api.js'));
const { CdpClient, findBrowserExecutable, waitForPageReady } = require('./host-settings-browser-fixture');

test('Phase 1 (L3 Disk Cache): 10x readHostThemeConfig incurs 0 warm disk reads, writeHostThemeMode skips plugin scans, and file edits/additions invalidate immediately', async () => {
  localApi.resetHostThemeCacheForTest();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-theme-l3-cache-'));
  try {
    const pluginsDir = path.join(dir, 'plugins');
    for (let p = 0; p < 6; p++) {
      const tdir = path.join(pluginsDir, `ext-pack-${p}`, 'themes');
      fs.mkdirSync(tdir, { recursive: true });
      for (let j = 0; j < 4; j++) {
        fs.writeFileSync(path.join(tdir, `theme-${p}-${j}.json`), JSON.stringify({
          name: `Ext Theme ${p}-${j}`,
          mode: j % 2 === 0 ? 'dark' : 'light',
          seeds: {
            background: j % 2 === 0 ? '#1f2430' : '#f7f3e6',
            foreground: j % 2 === 0 ? '#e6edf3' : '#2d2a2e',
            primary: '#5ccfe6'
          }
        }));
      }
    }
    const cfgPath = path.join(dir, 'config.json');
    fs.writeFileSync(cfgPath, JSON.stringify({
      userSettings: {
        themeMode: 'THEME_MODE_DARK',
        customThemeSeedsDark: { preset: 'Ext Theme 5-2' },
        customThemeSeedsLight: { preset: 'Ext Theme 5-3' }
      }
    }));

    const origReadFile = fs.readFileSync;
    const origReaddir = fs.readdirSync;
    let readCalls = 0;
    let readdirCalls = 0;
    const trackStart = () => {
      readCalls = 0;
      readdirCalls = 0;
      fs.readFileSync = function (...args) {
        if (String(args[0]).startsWith(dir)) readCalls += 1;
        return origReadFile.apply(this, args);
      };
      fs.readdirSync = function (...args) {
        if (String(args[0]).startsWith(dir)) readdirCalls += 1;
        return origReaddir.apply(this, args);
      };
    };
    const trackStop = () => {
      fs.readFileSync = origReadFile;
      fs.readdirSync = origReaddir;
    };

    try {
      // 1. Cold read #1 scans config + plugins; warm reads #2..#10 must perform 0 readFileSync and 0 readdirSync
      trackStart();
      const first = localApi.readHostThemeConfig({ configPath: cfgPath, pluginsDir });
      const coldReads = readCalls;
      const coldDirs = readdirCalls;
      assert.equal(first.ok, true);
      assert.equal(first.seedsDark.background, '#1f2430');
      assert.equal(first.seedsLight.background, '#f7f3e6');
      assert.ok(coldReads >= 1, 'initial cold read must read config + theme files');

      readCalls = 0;
      readdirCalls = 0;
      for (let i = 0; i < 9; i++) {
        const res = localApi.readHostThemeConfig({ configPath: cfgPath, pluginsDir });
        assert.equal(res.seedsDark.background, '#1f2430');
        assert.equal(res.seedsLight.background, '#f7f3e6');
      }
      assert.equal(readCalls, 0, `calls 2..10 with unchanged files must perform 0 readFileSync, got ${readCalls}`);
      assert.equal(readdirCalls, 0, `calls 2..10 with unchanged files must perform 0 readdirSync, got ${readdirCalls}`);
      const statsAfter10 = localApi.getHostThemeCacheStats();
      assert.equal(statsAfter10.configHits, 9, `expected 9 configHits out of 10 calls, got ${statsAfter10.configHits}`);
      assert.ok(coldDirs >= 1);

      // 2. writeHostThemeMode must NOT scan pluginsDir before or after RPC (<=1 readFileSync for config.json verify, 0 readdirSync)
      readCalls = 0;
      readdirCalls = 0;
      const writeRes = await localApi.writeHostThemeMode('light', {
        configPath: cfgPath,
        pluginsDir,
        _callRpc: async () => {
          const cur = JSON.parse(origReadFile(cfgPath, 'utf8'));
          cur.userSettings.themeMode = 'THEME_MODE_LIGHT';
          fs.writeFileSync(cfgPath, JSON.stringify(cur));
          return {};
        }
      });
      assert.equal(writeRes.ok, true);
      assert.equal(writeRes.mode, 'light');
      assert.equal(writeRes.previousMode, 'dark');
      assert.equal(writeRes.verifiedOnDisk, true);
      assert.equal(writeRes.seedsDark.background, '#1f2430');
      assert.equal(writeRes.seedsLight.background, '#f7f3e6');
      assert.ok(readCalls <= 1, `writeHostThemeMode must perform <=1 readFileSync (config.json verify only), got ${readCalls}`);
      assert.equal(readdirCalls, 0, `writeHostThemeMode must perform 0 plugin readdirSync, got ${readdirCalls}`);

      // 3. In-place edit of external theme JSON (same byte length!) must immediately invalidate cache
      const targetThemeFile = path.join(pluginsDir, 'ext-pack-5', 'themes', 'theme-5-2.json');
      const editedContent = origReadFile(targetThemeFile, 'utf8').replace('#1f2430', '#2b1e38');
      fs.writeFileSync(targetThemeFile, editedContent);
      // Ensure filesystem timestamp differs even on coarse-granularity FS
      const curStat = fs.statSync(targetThemeFile);
      fs.utimesSync(targetThemeFile, new Date(curStat.atimeMs + 2000), new Date(curStat.mtimeMs + 2000));
      const afterEdit = localApi.readHostThemeConfig({ configPath: cfgPath, pluginsDir });
      assert.equal(afterEdit.seedsDark.background, '#2b1e38', 'edited external theme file must invalidate cache immediately');

      // 4. Adding a new higher-priority external theme file must invalidate directory cache immediately
      const newThemeFile = path.join(pluginsDir, 'ext-pack-0', 'themes', 'aaa-override.json');
      fs.writeFileSync(newThemeFile, JSON.stringify({
        name: 'Ext Theme 5-2',
        mode: 'dark',
        seeds: { background: '#14262e', foreground: '#dceef5', primary: '#38bdf8' }
      }));
      const afterAdd = localApi.readHostThemeConfig({ configPath: cfgPath, pluginsDir });
      assert.equal(afterAdd.seedsDark.background, '#14262e', 'newly added external theme file must invalidate directory cache immediately');

      // 5. Deleting an entire themes/ dir must evict dir cache entry cleanly without returning stale seeds
      fs.rmSync(path.join(pluginsDir, 'ext-pack-0', 'themes'), { recursive: true, force: true });
      const afterDeleteDir = localApi.readHostThemeConfig({ configPath: cfgPath, pluginsDir });
      assert.equal(afterDeleteDir.seedsDark.background, '#2b1e38', 'deleting overriding themes/ dir must fall back to remaining plugin theme immediately');

      // 6. Missing pluginsDir created later (without modifying config.json!) must invalidate immediately
      const lateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-theme-l3-late-'));
      try {
        const latePluginsDir = path.join(lateDir, 'plugins');
        const lateCfgPath = path.join(lateDir, 'config.json');
        fs.writeFileSync(lateCfgPath, JSON.stringify({
          userSettings: { themeMode: 'THEME_MODE_DARK', customThemeSeedsDark: { preset: 'Late Installed Theme' } }
        }));
        const beforeInstall1 = localApi.readHostThemeConfig({ configPath: lateCfgPath, pluginsDir: latePluginsDir });
        assert.equal(beforeInstall1.seedsDark.background, null);
        const hitsBefore = localApi.getHostThemeCacheStats().configHits;
        const beforeInstall2 = localApi.readHostThemeConfig({ configPath: lateCfgPath, pluginsDir: latePluginsDir });
        assert.equal(beforeInstall2.seedsDark.background, null);
        assert.equal(localApi.getHostThemeCacheStats().configHits, hitsBefore + 1, 'repeated reads while pluginsDir is missing must still hit L3 cache');

        const lateThemesDir = path.join(latePluginsDir, 'late-pack', 'themes');
        fs.mkdirSync(lateThemesDir, { recursive: true });
        fs.writeFileSync(path.join(lateThemesDir, 'late.json'), JSON.stringify({
          name: 'Late Installed Theme', mode: 'dark', seeds: { background: '#1c2432', foreground: '#dce5f4' }
        }));
        const afterInstall = localApi.readHostThemeConfig({ configPath: lateCfgPath, pluginsDir: latePluginsDir });
        assert.equal(afterInstall.seedsDark.background, '#1c2432', 'newly created pluginsDir must invalidate missing-dir sentinel immediately');
      } finally {
        try { fs.rmSync(lateDir, { recursive: true, force: true }); } catch { }
      }
    } finally {
      trackStop();
    }
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { }
  }
});

test('Phase 2 (L1/L2 Token Cache + SWR + Event Coalescing): built-in pre-warm, external cold->warm 100% hit, cross-restart L2 hit, and stale-entry SWR self-healing', async () => {
  const colorsSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'colors.js'), 'utf8');
  const storageMap = new Map();
  const makeSandbox = () => {
    const rootStyle = new Map();
    const hostStyle = new Map();
    const attrs = new Map();
    const docAttrs = new Map();
    const idleQueue = [];
    const timerQueue = [];
    let dispatchedEvents = 0;

    const makeStyle = (m) => ({
      setProperty: (k, v) => m.set(k, String(v)),
      removeProperty: (k) => m.delete(k),
      getPropertyValue: (k) => m.get(k) || ''
    });
    const makeNode = (m, a) => ({
      style: makeStyle(m),
      classList: { contains: () => false, add: () => {}, remove: () => {}, toggle: () => {} },
      setAttribute: (k, v) => a.set(k, String(v)),
      getAttribute: (k) => a.get(k) ?? null,
      removeAttribute: (k) => a.delete(k)
    });

    const hostEl = makeNode(hostStyle, attrs);
    const docEl = makeNode(rootStyle, docAttrs);
    const bodyEl = { ...makeNode(new Map(), new Map()), appendChild: () => {} };

    const sb = vm.createContext({
      console, Math, Number, String, Boolean, Array, Object, JSON, Map, Set, WeakMap, RegExp, Date, Promise,
      parseInt, parseFloat, isNaN, isFinite,
      setTimeout: (fn) => { timerQueue.push(fn); return timerQueue.length; },
      clearTimeout: () => {},
      requestIdleCallback: (fn) => { idleQueue.push(fn); return idleQueue.length; },
      state: { disposed: false },
      host: hostEl,
      el: () => null,
      t: (k) => k,
      heatPreset: 'blue',
      customColors: {},
      applyHeatmapPalette: () => {},
      syncSwatchAndResetButtons: () => {},
      refreshActiveChartViews: () => {},
      document: {
        documentElement: docEl,
        body: bodyEl,
        head: null,
        createElement: () => ({ style: {}, setAttribute: () => {} }),
        getElementById: () => null,
        querySelector: () => null,
        querySelectorAll: () => [],
        addEventListener: () => {},
        removeEventListener: () => {}
      },
      window: {
        getComputedStyle: () => ({
          getPropertyValue: (k) => rootStyle.get(k) || '',
          backgroundColor: rootStyle.get('--background') || '',
          color: rootStyle.get('--foreground') || ''
        }),
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: (ev) => {
          if (ev?.type === 'ag-host-theme-palette-change') dispatchedEvents += 1;
        }
      },
      getComputedStyle: () => ({
        getPropertyValue: (k) => rootStyle.get(k) || '',
        backgroundColor: rootStyle.get('--background') || '',
        color: rootStyle.get('--foreground') || ''
      }),
      CustomEvent: class CustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
      localStorage: {
        getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
        setItem: (k, v) => storageMap.set(k, String(v)),
        removeItem: (k) => storageMap.delete(k)
      }
    });
    vm.runInContext(colorsSrc, sb);
    return {
      sb, rootStyle, hostStyle, docEl,
      flushTimers: () => { while (timerQueue.length) timerQueue.shift()(); },
      flushIdle: () => { while (idleQueue.length) idleQueue.shift()(); },
      getDispatchedEvents: () => dispatchedEvents,
      resetDispatchedEvents: () => { dispatchedEvents = 0; }
    };
  };

  // Session 1: Built-in warm cache + cold->warm external theme caching
  const s1 = makeSandbox();
  s1.sb.warmBuiltinThemeTokenCache();
  let solveCount = 0;
  vm.runInContext('const __origSolve = solveContrastColor; solveContrastColor = function(...a){ globalThis.__solveCalls = (globalThis.__solveCalls || 0) + 1; return __origSolve.apply(this, a); };', s1.sb);
  const resetSolves = (ctx) => { ctx.sb.__solveCalls = 0; };
  const getSolves = (ctx) => ctx.sb.__solveCalls || 0;

  // All built-in presets (including stock empty-fg Dark/Light) hit L1 immediately with 0 solveContrastColor calls
  resetSolves(s1);
  for (const [isL, bg, fg, card] of [
    [false, '#181818', '', ''],
    [true, '#ffffff', '', ''],
    [true, '#fbf1c7', '#654735', '#f2e5bc'],
    [false, '#282828', '#d4be98', '#32302f'],
    [false, '#2e3440', '#d8dee9', '#3b4252'],
    [true, '#eff1f5', '#4c4f69', '#e6e9ef'],
    [false, '#1a1b26', '#c0caf5', '#24283b']
  ]) {
    if (bg) s1.rootStyle.set('--background', bg); else s1.rootStyle.delete('--background');
    if (fg) s1.rootStyle.set('--foreground', fg); else s1.rootStyle.delete('--foreground');
    if (card) s1.rootStyle.set('--card', card); else s1.rootStyle.delete('--card');
    s1.sb.resolveHostThemeSurfaceTokens(isL);
  }
  assert.equal(getSolves(s1), 0, 'pre-warmed built-in themes must perform 0 solveContrastColor calls');

  // Unseen external theme: cold once (dark + light) -> warm 10x alternating (0 solves, 100% L1 hits)
  const extDark = { isL: false, bg: '#1b242c', fg: '#d4e4f2', card: '#222e38', primary: '#38bdf8' };
  const extLight = { isL: true, bg: '#eef5fa', fg: '#23384a', card: '#e2edf5', primary: '#0284c7' };

  resetSolves(s1);
  s1.rootStyle.set('--background', extDark.bg);
  s1.rootStyle.set('--foreground', extDark.fg);
  s1.rootStyle.set('--card', extDark.card);
  s1.rootStyle.set('--primary', extDark.primary);
  const coldDarkTok = s1.sb.resolveHostThemeSurfaceTokens(false);
  assert.ok(getSolves(s1) > 0, 'first cold external dark theme must run contrast solver');

  resetSolves(s1);
  s1.rootStyle.set('--background', extLight.bg);
  s1.rootStyle.set('--foreground', extLight.fg);
  s1.rootStyle.set('--card', extLight.card);
  s1.rootStyle.set('--primary', extLight.primary);
  const coldLightTok = s1.sb.resolveHostThemeSurfaceTokens(true);
  assert.ok(getSolves(s1) > 0, 'first cold external light theme must run contrast solver');
  s1.flushTimers(); // flush L2 localStorage persistence
  assert.ok(storageMap.has('ag_theme_token_cache_v1'), 'external theme tokens must persist to L2 localStorage');

  // Warm 10x alternating toggles on external theme
  resetSolves(s1);
  const beforeWarmL1 = s1.sb.getThemeTokenCacheStats().l1Hits;
  for (let i = 0; i < 10; i++) {
    const cur = i % 2 === 0 ? extDark : extLight;
    s1.rootStyle.set('--background', cur.bg);
    s1.rootStyle.set('--foreground', cur.fg);
    s1.rootStyle.set('--card', cur.card);
    s1.rootStyle.set('--primary', cur.primary);
    const tok = s1.sb.resolveHostThemeSurfaceTokens(cur.isL);
    assert.equal(tok.fg, cur.isL ? coldLightTok.fg : coldDarkTok.fg);
  }
  assert.equal(getSolves(s1), 0, '10x warm external theme switches must perform 0 solveContrastColor calls');
  assert.equal(s1.sb.getThemeTokenCacheStats().l1Hits - beforeWarmL1, 10, '10x warm external theme switches must achieve 100% L1 hit rate');

  // Session 2: Simulate cold restart (fresh sandbox, empty L1 memory, preserved L2 localStorage)
  const s2 = makeSandbox();
  vm.runInContext('const __origSolve = solveContrastColor; solveContrastColor = function(...a){ globalThis.__solveCalls = (globalThis.__solveCalls || 0) + 1; return __origSolve.apply(this, a); };', s2.sb);
  resetSolves(s2);
  const beforeRestoreL2 = s2.sb.getThemeTokenCacheStats().l2Hits;
  s2.rootStyle.set('--background', extDark.bg);
  s2.rootStyle.set('--foreground', extDark.fg);
  s2.rootStyle.set('--card', extDark.card);
  const restoredDarkTok = s2.sb.resolveHostThemeSurfaceTokens(false);
  assert.equal(restoredDarkTok.fg, coldDarkTok.fg, 'cold-start L2 hit must return exact previously cached external tokens');
  assert.equal(getSolves(s2), 0, 'cold-start L2 hit must perform 0 synchronous solveContrastColor calls');
  assert.equal(s2.sb.getThemeTokenCacheStats().l2Hits - beforeRestoreL2, 1, 'cold-start external theme restore must record exactly 1 L2 hit');

  // Session 3: Corrupt an L2 entry to simulate stale cached token and verify SWR self-healing on idle
  const parsedL2 = JSON.parse(storageMap.get('ag_theme_token_cache_v1'));
  const targetPair = parsedL2.surfaces.find(([k]) => k.includes(extDark.bg));
  assert.ok(targetPair, 'expected extDark entry in L2 storage');
  targetPair[1].fg = '#123456'; // poison cached foreground
  storageMap.set('ag_theme_token_cache_v1', JSON.stringify(parsedL2));

  const s3 = makeSandbox();
  s3.docEl.setAttribute('data-theme', 'dark');
  s3.rootStyle.set('--background', extDark.bg);
  s3.rootStyle.set('--foreground', extDark.fg);
  s3.rootStyle.set('--card', extDark.card);
  const staleFirst = s3.sb.resolveHostThemeSurfaceTokens(false);
  assert.equal(staleFirst.fg, '#123456', 'SWR serves cached entry immediately on first frame');
  s3.resetDispatchedEvents();
  s3.flushIdle(); // run background idle SWR validation
  const s3Stats = s3.sb.getThemeTokenCacheStats();
  assert.ok(s3Stats.swrChecks >= 1, 'idle SWR validation must execute');
  assert.ok(s3Stats.swrRefreshes >= 1, 'SWR must detect stale mismatch and refresh entry');
  assert.equal(s3.getDispatchedEvents(), 1, 'SWR refresh on matching active polarity must dispatch 1 coalesced event');
  const healed = s3.sb.resolveHostThemeSurfaceTokens(false);
  assert.equal(healed.fg, coldDarkTok.fg, 'SWR must self-heal stale cached tokens to exact fresh WCAG AA color');

  // Single-pass event coalescing: same already-committed theme dispatches 0; switching to light dispatches 1; duplicate dispatches 0
  s3.resetDispatchedEvents();
  vm.runInContext("currentThemeMode = 'dark'; applyTheme();", s3.sb);
  assert.equal(s3.getDispatchedEvents(), 0, 'applyTheme matching already-committed SWR palette must dispatch 0 redundant events');
  s3.docEl.setAttribute('data-theme', 'light');
  s3.rootStyle.set('--background', extLight.bg);
  s3.rootStyle.set('--foreground', extLight.fg);
  s3.rootStyle.set('--card', extLight.card);
  vm.runInContext("currentThemeMode = 'light'; applyTheme();", s3.sb);
  const firstEvents = s3.getDispatchedEvents();
  assert.equal(firstEvents, 1, `single applyTheme to new theme must dispatch exactly 1 event, got ${firstEvents}`);
  s3.resetDispatchedEvents();
  vm.runInContext("applyTheme();", s3.sb);
  assert.equal(s3.getDispatchedEvents(), 0, 'duplicate-signature applyTheme must dispatch 0 redundant events');

  // Session 4: SWR polarity guard — L2 hit in Light mode queues SWR, user switches to Dark before SWR runs;
  // SWR must heal L2 cache silently WITHOUT overwriting active Dark CSS variables!
  const parsedL2Pol = JSON.parse(storageMap.get('ag_theme_token_cache_v1'));
  const lightPair = parsedL2Pol.surfaces.find(([k]) => k.includes(extLight.bg));
  assert.ok(lightPair, 'expected extLight entry in L2 storage');
  lightPair[1].fg = '#abcdef';
  storageMap.set('ag_theme_token_cache_v1', JSON.stringify(parsedL2Pol));

  const s4 = makeSandbox();
  s4.docEl.setAttribute('data-theme', 'light');
  s4.rootStyle.set('--background', extLight.bg);
  s4.rootStyle.set('--foreground', extLight.fg);
  s4.rootStyle.set('--card', extLight.card);
  vm.runInContext("currentThemeMode = 'light'; applyTheme();", s4.sb);
  // Immediately flip to Dark mode before idle SWR callback fires
  s4.docEl.setAttribute('data-theme', 'dark');
  s4.rootStyle.set('--background', extDark.bg);
  s4.rootStyle.set('--foreground', extDark.fg);
  s4.rootStyle.set('--card', extDark.card);
  vm.runInContext("currentThemeMode = 'dark'; applyTheme();", s4.sb);
  const darkBgBeforeSwr = s4.hostStyle.get('--ag-host-bg');
  const darkFgBeforeSwr = s4.hostStyle.get('--ag-host-fg');
  s4.flushIdle();
  assert.equal(s4.hostStyle.get('--ag-host-bg'), darkBgBeforeSwr, 'late light-mode SWR must never overwrite active dark --ag-host-bg');
  assert.equal(s4.hostStyle.get('--ag-host-fg'), darkFgBeforeSwr, 'late light-mode SWR must never overwrite active dark --ag-host-fg');
  // Yet switching back to light now reads the healed WCAG AA foreground
  s4.rootStyle.set('--background', extLight.bg);
  s4.rootStyle.set('--foreground', extLight.fg);
  s4.rootStyle.set('--card', extLight.card);
  const healedLightAfter = s4.sb.resolveHostThemeSurfaceTokens(true);
  assert.equal(healedLightAfter.fg, coldLightTok.fg, 'SWR must still heal L1/L2 cache entry for background polarity');

  // Border consistency across applyTheme({ deferHeavy: true }) -> flushDeferredThemeHeavyWork()
  const s5 = makeSandbox();
  s5.rootStyle.set('--background', '#1f2335');
  s5.rootStyle.set('--foreground', '#c0caf5');
  s5.rootStyle.set('--card', '#24283b');
  // Put --border ONLY in computed style (simulating stylesheet theme, NOT inline)
  const origGetCs = s5.sb.window.getComputedStyle;
  s5.sb.window.getComputedStyle = () => ({
    ...origGetCs(),
    getPropertyValue: (k) => (k === '--border' ? '#414868' : (s5.rootStyle.get(k) || ''))
  });
  s5.sb.getComputedStyle = s5.sb.window.getComputedStyle;
  vm.runInContext("currentThemeMode = 'dark'; applyTheme({ deferHeavy: true });", s5.sb);
  const borderOnClick = s5.hostStyle.get('--ag-host-border');
  vm.runInContext("flushDeferredThemeHeavyWork();", s5.sb);
  const borderAfterFlush = s5.hostStyle.get('--ag-host-border');
  assert.equal(borderOnClick, '#414868', 'deferHeavy click frame must read stylesheet --border immediately with zero flicker');
  assert.equal(borderAfterFlush, borderOnClick, 'flushDeferredThemeHeavyWork must keep identical border token');
  assert.equal(solveCount, 0);

  // Session 6: Boot window.__AGHostThemeConfig sync + in-flight stale get() invalidation + partial seeds merge + !canAnimate & themeOrb single-event
  let resolveStaleGet = null;
  const staleGetPromise = new Promise((r) => { resolveStaleGet = r; });
  const s6 = makeSandbox();
  s6.sb.window.contextMeterAPI = {
    hostTheme: async (req) => {
      if (req.action === 'get') return staleGetPromise;
      return {
        ok: true, mode: req.mode,
        seedsDark: { background: '#282828', foreground: '#d4be98', card: '#32302f', primary: '#d79921' },
        seedsLight: { background: '#fbf1c7', foreground: '#654735', card: '#f2e5bc', primary: '#af3a03' }
      };
    }
  };
  s6.sb.applyHostThemeConfigSnapshot({
    ok: true,
    seedsDark: { background: '#181818', foreground: '#ececef', card: '#222225' },
    seedsLight: { background: '#ffffff', foreground: '#18181b', card: '#f4f4f5' }
  });
  vm.runInContext("currentThemeMode = 'dark'; applyTheme();", s6.sb);
  s6.resetDispatchedEvents();
  const staleGetTask = s6.sb.refreshHostAccentFromConfigBridge();
  await s6.sb.setPluginThemeMode('light', { source: 'menubar', deferHeavy: true, syncHost: true });
  s6.sb.flushDeferredThemeHeavyWork();
  assert.equal(s6.getDispatchedEvents(), 1, 'menubar switch must dispatch strictly 1 event');
  assert.equal(s6.hostStyle.get('--ag-host-bg'), '#fbf1c7', 'writeRes seeds must update window.__AGHostThemeConfig and not be clobbered back to boot seeds');
  resolveStaleGet({
    ok: true, mode: 'dark',
    seedsDark: { background: '#181818', foreground: '#ececef', card: '#222225' },
    seedsLight: { background: '#ffffff', foreground: '#18181b', card: '#f4f4f5' }
  });
  await staleGetTask;
  assert.equal(s6.getDispatchedEvents(), 1, 'stale in-flight get() returning after theme switch must dispatch 0 extra events');
  assert.equal(s6.hostStyle.get('--ag-host-bg'), '#fbf1c7', 'stale in-flight get() must never clobber freshly committed seeds');

  // Partial seedsLight snapshot must preserve existing dark seeds (both in cache and window.__AGHostThemeConfig)
  s6.sb.applyHostThemeConfigSnapshot({
    ok: true,
    seedsLight: { background: '#fdf6e3', foreground: '#657b83', card: '#eee8d5' }
  });
  assert.equal(vm.runInContext('cachedHostThemeSeeds.dark?.background', s6.sb), '#282828', 'partial seedsLight must preserve cached dark seeds');
  assert.equal(vm.runInContext('window.__AGHostThemeConfig?.seedsDark?.background', s6.sb), '#282828', 'partial seedsLight must preserve window.__AGHostThemeConfig.seedsDark');

  // !canAnimate menubar switch (deferHeavy=false) & non-fastSet themeOrb path must both adopt writeRes seeds and fire strictly 1 event
  for (const srcTag of ['menubar', 'themeOrb']) {
    const sMode = makeSandbox();
    sMode.sb.window.contextMeterAPI = {
      hostTheme: async (req) => {
        if (req.action === 'get') return { ok: true, mode: 'dark' };
        return {
          ok: true, mode: req.mode,
          seedsDark: { background: '#282828', foreground: '#d4be98', card: '#32302f', primary: '#d79921' },
          seedsLight: { background: '#fbf1c7', foreground: '#654735', card: '#f2e5bc', primary: '#af3a03' }
        };
      }
    };
    vm.runInContext("currentThemeMode = 'dark'; applyTheme();", sMode.sb);
    sMode.resetDispatchedEvents();
    await sMode.sb.setPluginThemeMode('light', { persist: true, syncHost: true, source: srcTag });
    assert.equal(sMode.getDispatchedEvents(), 1, `deferHeavy=false ${srcTag} switch must fire strictly 1 palette event`);
    assert.equal(sMode.hostStyle.get('--ag-host-bg'), '#fbf1c7', `${srcTag} switch must commit returned Gruvbox Light seeds`);
  }

  // FSP getPalette() fast cache must reuse within same tick yet observe stylesheet updates across ticks & docEl inline updates immediately
  const fspSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'), 'utf8');
  const parseStart = fspSrc.indexOf('const parseCssColorToRgbTriplet =');
  const parseEnd = fspSrc.indexOf('const resolveCatColor =', parseStart);
  assert.ok(parseStart > 0 && parseEnd > parseStart, 'FSP getPalette section must exist');
  let sheetCardBg = '#222225';
  let csCallCount = 0;
  class FakeFspEl {
    constructor() {
      this._m = new Map();
      this.style = { getPropertyValue: (k) => this._m.get(k) || '', setProperty: (k, v) => this._m.set(k, String(v)) };
    }
  }
  const fRoot = new FakeFspEl();
  const fHost = new FakeFspEl();
  const fDoc = new FakeFspEl();
  const fspCtx = vm.createContext({
    window: {
      Element: FakeFspEl,
      getComputedStyle: () => {
        csCallCount += 1;
        return { getPropertyValue: (k) => (k === '--ag-host-card' ? (fDoc.style.getPropertyValue(k) || sheetCardBg) : (k === '--ag-host-fg' ? '#ececef' : '')) };
      }
    },
    document: { documentElement: fDoc },
    deps: { getHostEl: () => fHost },
    qs: (s) => (s === '#fsp-root' ? fRoot : null),
    isLightTheme: () => false,
    st: { themePaletteRev: 0 },
    PALETTE_LIGHT: { cardBg: '#fcfcfd', text: '#0f172a', sub: '#64748b', tipText: '#0f172a', tipSub: '#64748b' },
    PALETTE_DARK: { cardBg: '#151517', text: '#ffffff', sub: '#94a3b8', tipText: '#ffffff', tipSub: '#94a3b8' },
    Math, Number, String, Boolean, Array, Object, RegExp, Promise, parseFloat, parseInt, isFinite
  });
  vm.runInContext(fspSrc.slice(parseStart, parseEnd) + '\nthis.getPalette = getPalette;', fspCtx);
  assert.equal(fspCtx.getPalette().cardBg, '#222225');
  const csCountAfter1 = csCallCount;
  for (let i = 0; i < 8; i++) fspCtx.getPalette();
  assert.equal(csCallCount, csCountAfter1, 'same-tick repeated getPalette must reuse memo with 0 extra getComputedStyle');
  await Promise.resolve();
  sheetCardBg = '#073642';
  assert.equal(fspCtx.getPalette().cardBg, '#073642', 'next-tick stylesheet change must invalidate getPalette cache');
  fDoc.style.setProperty('--ag-host-card', '#1e293b');
  assert.equal(fspCtx.getPalette().cardBg, '#1e293b', 'documentElement inline change must invalidate getPalette immediately');
});

test('Phase 3 & 4 (Real Chromium Full Workbench 12 Cards / 2,191 Requests Benchmark): <=16ms click block, <=50ms visible settle, 1 event/click, 0 DOM rebuilds, 100% warm external cache hit & offscreen lazy paint', { timeout: 90000 }, async (t) => {
  const browser = findBrowserExecutable().path;
  if (!browser) { t.skip('No local Chromium browser executable'); return; }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-theme-fsp-bench-'));
  t.after(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { } });

  const templateSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'template.html'), 'utf8');
  const stylesSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'styles.css'), 'utf8');
  const colorsSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'colors.js'), 'utf8');
  const triSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'theme-tri-switch.js'), 'utf8');
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8').replace('/* @INSERT_PANEL_LOCALES */ {}', '{}');
  const coreSrc = fs.readFileSync(path.join(ROOT, 'lib', 'meter-core.js'), 'utf8');
  const fspSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'), 'utf8');
  const fspHtml = templateSrc
    .slice(templateSrc.indexOf('<div id="fsp-root"'), templateSrc.lastIndexOf('</div>', templateSrc.indexOf('<div id="pane-ctx-settings"')));

  // Build synthetic 2,191-request ledger across 88 turns, 32 files, 28 commands, 24 events
  const nowMs = Date.now();
  const baseTs = nowMs - 3600000;
  const calls = Array.from({ length: 2191 }, (_, k) => {
    const i = k + 1;
    return {
      callId: `req-${i}`,
      stepIndex: i * 2,
      turnIndex: Math.ceil(i / 25),
      timestamp: baseTs + i * 1600,
      model: i % 3 === 0 ? 'gemini-2.5-pro' : 'claude-sonnet-4-6',
      inputTokens: 4000 + (i % 7) * 900,
      cacheCreationInputTokens: i % 19 === 0 ? 12000 : 0,
      cacheReadTokens: 20000 + (i % 60) * 1800,
      outputTokens: 500 + (i % 9) * 210,
      thinkingTokens: 200 + (i % 5) * 140,
      contextWindowTokens: 30000 + (i % 120) * 1600,
      ttftSec: 0.4 + (i % 8) * 0.35,
      streamingSec: 1.5 + (i % 6) * 0.9,
      durationSec: 2.5 + (i % 7) * 1.1,
      streamingTps: 45 + (i % 10) * 7,
      status: i % 47 === 0 ? 'failed' : 'completed',
      agentRole: i % 5 === 0 ? 'subagent' : 'main',
      subagentRole: i % 5 === 0 ? ['explorer', 'architect', 'reviewer', 'tester'][i % 4] : null
    };
  });
  const turns = Array.from({ length: 88 }, (_, ti) => ({
    turnIndex: ti + 1,
    stepIndex: (ti + 1) * 50,
    userSummary: `Turn ${ti + 1}`,
    calls: calls.slice(ti * 25, (ti + 1) * 25)
  }));
  const payload = {
    timeline: {
      cascadeId: 'bench-2191',
      sessionTitle: '2191 Request Theme Switch Perf Bench',
      turns,
      contextFromDb: {
        source: 'host_db',
        usedTokens: 142000,
        maxTokens: 512000,
        groups: [
          { key: 'system', label: 'System', tokens: 16000 },
          { key: 'tools', label: 'Tools', tokens: 24000 },
          { key: 'rules', label: 'Rules', tokens: 12000 },
          { key: 'skills', label: 'Skills', tokens: 9000 },
          { key: 'dialogue', label: 'Dialogue', tokens: 38000 },
          { key: 'toolResults', label: 'ToolResults', tokens: 29000 },
          { key: 'files', label: 'Files', tokens: 14000 }
        ]
      },
      contextChangeEvents: Array.from({ length: 24 }, (_, k) => ({
        stepIndex: (k + 1) * 150,
        type: k % 3 === 0 ? 'compaction' : (k % 3 === 1 ? 'cache_break' : 'injection'),
        summary: `Event ${k}`,
        deltaTokens: 12000,
        tokensSaved: 24000
      })),
      fileActivities: Array.from({ length: 32 }, (_, k) => ({
        path: `src/mod${k % 6}/file${k}.js`,
        basename: `file${k}.js`,
        primaryKind: k % 2 ? 'write' : 'read',
        readCount: 3 + (k % 5),
        writeCount: k % 3,
        totalCount: 4 + (k % 6),
        addedLines: k * 11,
        removedLines: k * 3,
        lastStepIndex: k * 100
      })),
      commandExecutions: Array.from({ length: 28 }, (_, k) => ({
        id: `cmd-${k}`,
        stepIndex: k * 140,
        program: 'node',
        command: `node test-${k}.js`,
        exitCode: k % 9 === 0 ? 1 : 0,
        status: k % 9 === 0 ? 'failed' : 'completed',
        durationSec: 1.2 + (k % 5),
        timestamp: baseTs + k * 90000
      }))
    },
    ipcLatencyMs: 2.1,
    latest: { cascadeId: 'bench-2191', tokens: 142000, maxTokens: 512000, model: 'claude-sonnet-4-6', isStreaming: false }
  };

  const server = http.createServer((req, res) => {
    const map = { '/core.js': coreSrc, '/i18n.js': i18nSrc, '/tri.js': triSrc, '/fsp.js': fspSrc };
    if (map[req.url]) {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(map[req.url]);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html data-theme="dark"><head><style>html,body{margin:0;padding:0;background:#181818;color:#f4f4f5;overflow:hidden}#host-wrap{width:1280px;height:860px;overflow:auto}</style></head><body data-fixture="ready"><div id="host-wrap"></div><script src="/core.js"></script><script src="/i18n.js"></script><script src="/tri.js"></script><script src="/fsp.js"></script></body></html>');
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  t.after(() => { server.close(); server.closeAllConnections(); });
  const origin = `http://127.0.0.1:${server.address().port}`;

  const proc = spawn(browser, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--disable-extensions', '--disable-sync',
    '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--window-size=1280,860', `${origin}/`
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
    await new Promise(r => setTimeout(r, 75));
    try {
      const port = Number(fs.readFileSync(path.join(dir, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
      if (!port) continue;
      const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1500) })).json();
      const tab = tabs.find(e => e.type === 'page' && e.url === `${origin}/`);
      if (tab) cdp = new CdpClient(tab.webSocketDebuggerUrl);
    } catch { }
  }
  assert.ok(cdp, 'Chromium DevTools target must attach');
  await cdp.connect();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await waitForPageReady(cdp, 'document.body?.dataset.fixture === "ready" && Boolean(window.__AGFullSessionPanel)', 25000);

  const bench = await cdp.evaluate(`(async () => {
    const longTasks = [];
    try {
      const po = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) longTasks.push(+e.duration.toFixed(2));
      });
      po.observe({ entryTypes: ['longtask'] });
    } catch { }

    const hostWrap = document.getElementById('host-wrap');
    const host = document.createElement('div');
    host.id = 'ag-test-host';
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
    const el = (id) => shadow.getElementById(id);
    const panelOpen = true;
    const syncHostChatCanvasBg = (isLight) => isLight ? '#faf4e5' : '#1e222b';
    const syncHostTypographyCssVars = () => {};
    let fullSessionPanelCtrl = window.__AGFullSessionPanel.createFullSessionPanelController({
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
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

    const cards = Array.from(shadow.querySelectorAll('.fsp-card'));
    const visibleCardsCount = cards.filter(c => {
      const r = c.getBoundingClientRect();
      return r.height > 0 && r.bottom >= 0 && r.top <= 860;
    }).length;

    window.contextMeterAPI = {
      hostTheme: async (p) => {
        await new Promise(r => setTimeout(r, 4));
        return { ok: true, mode: p.mode || currentThemeMode };
      }
    };
    ${colorsSrc}
    currentThemeMode = 'dark';
    warmBuiltinThemeTokenCache();

    let paletteEvents = 0;
    window.addEventListener('ag-host-theme-palette-change', () => { paletteEvents += 1; });
    let refreshI18nCalls = 0;
    const origRefresh = fullSessionPanelCtrl.refreshI18nAndTheme;
    fullSessionPanelCtrl.refreshI18nAndTheme = function(...a) { refreshI18nCalls += 1; return origRefresh.apply(this, a); };
    let innerHtmlSets = 0;
    const origInnerDesc = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
    Object.defineProperty(Element.prototype, 'innerHTML', {
      get: origInnerDesc.get,
      set(v) { innerHtmlSets += 1; return origInnerDesc.set.call(this, v); }
    });
    let solveCalls = 0;
    const origSolve = solveContrastColor;
    solveContrastColor = function(...a) { solveCalls += 1; return origSolve.apply(this, a); };

    // 10x Built-in Dark<->Light + 2x External Cold (Light & Dark) + 10x External Warm (Light<->Dark)
    const sequence = [];
    for (let i = 0; i < 10; i++) {
      sequence.push(i % 2 === 0
        ? { group: 'builtin', mode: 'light', bg: '#fbf1c7', fg: '#654735', card: '#f2e5bc', primary: '#af3a03' }
        : { group: 'builtin', mode: 'dark',  bg: '#282828', fg: '#d4be98', card: '#32302f', primary: '#d79921' });
    }
    sequence.push({ group: 'ext-cold', mode: 'light', bg: '#ecf6f2', fg: '#203b32', card: '#dfeee8', primary: '#0f766e' });
    sequence.push({ group: 'ext-cold', mode: 'dark',  bg: '#192421', fg: '#d4ece4', card: '#22312c', primary: '#2dd4bf' });
    for (let i = 0; i < 10; i++) {
      sequence.push(i % 2 === 0
        ? { group: 'ext-warm', mode: 'light', bg: '#ecf6f2', fg: '#203b32', card: '#dfeee8', primary: '#0f766e' }
        : { group: 'ext-warm', mode: 'dark',  bg: '#192421', fg: '#d4ece4', card: '#22312c', primary: '#2dd4bf' });
    }

    const runs = [];
    longTasks.length = 0;
    for (const step of sequence) {
      document.documentElement.style.setProperty('--background', step.bg);
      document.documentElement.style.setProperty('--foreground', step.fg);
      document.documentElement.style.setProperty('--card', step.card);
      document.documentElement.style.setProperty('--primary', step.primary);
      document.documentElement.setAttribute('data-theme', step.mode);
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

      paletteEvents = 0;
      innerHtmlSets = 0;
      refreshI18nCalls = 0;
      solveCalls = 0;

      const t0 = performance.now();
      isThemeTransitionActive = true;
      const p = setPluginThemeMode(step.mode, { deferHeavy: true, source: 'menubar', syncHost: true });
      const clickMs = performance.now() - t0;
      await p;
      isThemeTransitionActive = false;

      const tFlush0 = performance.now();
      flushDeferredThemeHeavyWork();
      await new Promise(r => requestAnimationFrame(r));
      const visibleSettleMs = performance.now() - tFlush0;
      await new Promise(r => requestAnimationFrame(r));

      runs.push({
        group: step.group,
        mode: step.mode,
        clickMs: +clickMs.toFixed(2),
        visibleSettleMs: +visibleSettleMs.toFixed(2),
        events: paletteEvents,
        domRebuilds: innerHtmlSets,
        refreshI18nCalls,
        solveCalls
      });
    }

    // Duplicate-sig no-op check: re-running applyTheme without theme changes must dispatch 0 events and 0 DOM rebuilds
    paletteEvents = 0;
    innerHtmlSets = 0;
    refreshI18nCalls = 0;
    applyTheme();
    const dupNoOp = { events: paletteEvents, domRebuilds: innerHtmlSets, refreshI18nCalls };

    // Scroll down and wait for deferred slices/IO to verify all 12 cards end up cleanly synced to final dark theme
    hostWrap.scrollTop = hostWrap.scrollHeight;
    await new Promise(r => setTimeout(r, 120));
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const allCardsHaveFinalDarkClass = cards.every(c => c.classList.contains('th-dark') && !c.classList.contains('th-light'));
    const fspPerf = fullSessionPanelCtrl.getThemePerfStats();
    const cacheStats = getThemeTokenCacheStats();

    return {
      totalCards: cards.length,
      visibleCardsCount,
      runs,
      dupNoOp,
      longTaskCount: longTasks.length,
      allCardsHaveFinalDarkClass,
      fspPerf,
      cacheStats
    };
  })()`);

  assert.equal(bench.totalCards, 12, `expected all 12 Full Workbench cards mounted, got ${bench.totalCards}`);
  assert.ok(bench.visibleCardsCount >= 3 && bench.visibleCardsCount <= 6, `expected 3-6 cards in viewport, got ${bench.visibleCardsCount}`);

  const clickMsArr = bench.runs.map(r => r.clickMs);
  const visSettleArr = bench.runs.map(r => r.visibleSettleMs);
  const maxClickMs = Math.max(...clickMsArr);
  const avgClickMs = +(clickMsArr.reduce((a, b) => a + b, 0) / clickMsArr.length).toFixed(2);
  const maxVisSettleMs = Math.max(...visSettleArr);
  const avgVisSettleMs = +(visSettleArr.reduce((a, b) => a + b, 0) / visSettleArr.length).toFixed(2);

  const extColdRuns = bench.runs.filter(r => r.group === 'ext-cold');
  const extWarmRuns = bench.runs.filter(r => r.group === 'ext-warm');

  assert.ok(bench.runs.every(r => r.events === 1), `every switch must dispatch strictly 1 palette event: ${JSON.stringify(bench.runs.map(r => r.events))}`);
  assert.equal(bench.dupNoOp.events, 0, 'duplicate-signature applyTheme must dispatch 0 events');
  assert.ok(bench.runs.every(r => r.refreshI18nCalls === 0), `pure theme switches must invoke refreshI18nAndTheme 0 times: ${JSON.stringify(bench.runs.map(r => r.refreshI18nCalls))}`);
  assert.ok(bench.runs.every(r => r.domRebuilds === 0), `pure theme switches must trigger 0 DOM innerHTML rebuilds: ${JSON.stringify(bench.runs.map(r => r.domRebuilds))}`);
  assert.ok(maxClickMs <= 16, `max click main-thread blocking must be <= 16ms, got ${maxClickMs}ms (${JSON.stringify(clickMsArr)})`);
  assert.ok(maxVisSettleMs <= 50, `max visible viewport canvas settle must be <= 50ms, got ${maxVisSettleMs}ms (${JSON.stringify(visSettleArr)})`);
  assert.ok(extColdRuns.every(r => r.solveCalls > 0), 'cold external themes must solve contrast on first visit');
  assert.ok(extWarmRuns.every(r => r.solveCalls === 0), `warm external theme switches must perform 0 solveContrastColor calls (100% cache hit): ${JSON.stringify(extWarmRuns.map(r => r.solveCalls))}`);
  assert.equal(bench.allCardsHaveFinalDarkClass, true, 'all 12 cards (including offscreen) must settle to final theme class');
  assert.equal(bench.fspPerf.refreshI18nCalls, 0, 'FSP must never fall back to refreshI18nAndTheme during pure theme switches');
  assert.equal(bench.fspPerf.dirtyOffscreenCount, 0, 'all offscreen deferred cards must complete repainting after scroll/slices');

  console.log('[THEME PERF BENCH FULL 12-CARD 2191-REQ]', JSON.stringify({
    totalCards: bench.totalCards,
    visibleCardsCount: bench.visibleCardsCount,
    maxClickMs,
    avgClickMs,
    maxVisSettleMs,
    avgVisSettleMs,
    eventsPerClick: 1,
    dupNoOpEvents: bench.dupNoOp.events,
    domRebuildsPerClick: 0,
    refreshI18nPerClick: 0,
    extColdSolves: extColdRuns.map(r => r.solveCalls),
    extWarmSolves: extWarmRuns.map(r => r.solveCalls),
    longTaskCount: bench.longTaskCount,
    fspPerf: bench.fspPerf,
    cacheStats: bench.cacheStats
  }));
});

test('Phase 4 (Adversarial Real Chromium Audit): 12-card pixel parity (Card 05 bars, Card 11 agmulti labels, Pack C contrast, Card 08 0-rebuild), non-default sub-views, rapid spam-clicks & cross-tone custom panelBg', { timeout: 90000 }, async (t) => {
  const browser = findBrowserExecutable().path;
  if (!browser) { t.skip('No local Chromium browser executable'); return; }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-theme-fsp-audit-'));
  t.after(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { } });

  const templateSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'template.html'), 'utf8');
  const stylesSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'styles.css'), 'utf8');
  const colorsSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'colors.js'), 'utf8');
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8').replace('/* @INSERT_PANEL_LOCALES */ {}', '{}');
  const coreSrc = fs.readFileSync(path.join(ROOT, 'lib', 'meter-core.js'), 'utf8');
  const fspSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'), 'utf8');
  const fspHtml = templateSrc
    .slice(templateSrc.indexOf('<div id="fsp-root"'), templateSrc.lastIndexOf('</div>', templateSrc.indexOf('<div id="pane-ctx-settings"')));

  const nowMs = Date.now(), baseTs = nowMs - 3600000;
  const calls = Array.from({ length: 300 }, (_, k) => {
    const i = k + 1;
    return {
      callId: `req-${i}`, stepIndex: i * 2, turnIndex: Math.ceil(i / 10),
      timestamp: baseTs + i * 250, model: i % 2 ? 'claude-sonnet-4-6' : 'gemini-2.5-pro',
      inputTokens: 6000 + (i % 7) * 900, cacheCreationInputTokens: 3000, cacheReadTokens: 20000 + (i % 20) * 1000,
      outputTokens: 1200 + (i % 5) * 300, thinkingTokens: 900 + (i % 4) * 200,
      contextWindowTokens: 40000 + (i % 40) * 1600, ttftSec: 0.6, streamingSec: 1.8, durationSec: 2.9, streamingTps: 60,
      status: i % 19 === 0 ? 'failed' : 'completed',
      agentRole: i % 3 === 0 ? 'subagent' : 'main',
      subagentRole: i % 3 === 0 ? ['explorer', 'architect', 'reviewer'][i % 3] : null
    };
  });
  const turns = Array.from({ length: 30 }, (_, ti) => ({
    turnIndex: ti + 1, stepIndex: (ti + 1) * 20, userSummary: `Turn ${ti + 1}`, calls: calls.slice(ti * 10, (ti + 1) * 10)
  }));
  const payload = {
    timeline: {
      cascadeId: 'audit-12', sessionTitle: 'Audit 12 Cards', turns,
      contextFromDb: {
        source: 'host_db', usedTokens: 120000, maxTokens: 512000,
        groups: [
          { key: 'system', label: 'System', tokens: 16000 },
          { key: 'tools', label: 'Tools', tokens: 24000 },
          { key: 'dialogue', label: 'Dialogue', tokens: 50000 },
          { key: 'files', label: 'Files', tokens: 30000 }
        ]
      },
      contextChangeEvents: Array.from({ length: 8 }, (_, k) => ({
        stepIndex: (k + 1) * 40, type: k % 2 ? 'compaction' : 'cache_break',
        summary: 'Ev ' + k, deltaTokens: 12000, tokensSaved: 24000
      })),
      fileActivities: Array.from({ length: 12 }, (_, k) => ({
        path: `src/m${k % 3}/f${k}.js`, basename: `f${k}.js`, primaryKind: k % 2 ? 'write' : 'read',
        readCount: 4, writeCount: 3, totalCount: 7, addedLines: 40, removedLines: 10, lastStepIndex: k * 40
      })),
      commandExecutions: Array.from({ length: 10 }, (_, k) => ({
        id: `cmd-${k}`, stepIndex: k * 50, program: 'node', command: `node test-${k}.js`,
        exitCode: k % 4 === 0 ? 1 : 0, status: k % 4 === 0 ? 'failed' : 'completed',
        durationSec: 1.5 + k * 0.2, timestamp: baseTs + k * 50000
      }))
    },
    ipcLatencyMs: 2.1,
    latest: { cascadeId: 'audit-12', tokens: 120000, maxTokens: 512000, model: 'claude-sonnet-4-6', isStreaming: false }
  };

  const server = http.createServer((req, res) => {
    const map = { '/core.js': coreSrc, '/i18n.js': i18nSrc, '/fsp.js': fspSrc };
    if (map[req.url]) {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(map[req.url]);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html data-theme="dark"><head><style>html,body{margin:0;padding:0;background:#181818;color:#f4f4f5}#host-wrap{width:1280px;height:860px;overflow:auto}</style></head><body data-fixture="ready"><div id="host-wrap"></div><script src="/core.js"></script><script src="/i18n.js"></script><script src="/fsp.js"></script></body></html>');
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  t.after(() => { server.close(); server.closeAllConnections(); });
  const origin = `http://127.0.0.1:${server.address().port}`;

  const proc = spawn(browser, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--window-size=1280,860', `${origin}/`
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
    await new Promise(r => setTimeout(r, 75));
    try {
      const port = Number(fs.readFileSync(path.join(dir, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
      if (!port) continue;
      const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1500) })).json();
      const tab = tabs.find(e => e.type === 'page' && e.url === `${origin}/`);
      if (tab) cdp = new CdpClient(tab.webSocketDebuggerUrl);
    } catch { }
  }
  assert.ok(cdp, 'Chromium DevTools target must attach');
  await cdp.connect();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await waitForPageReady(cdp, 'document.body?.dataset.fixture === "ready" && Boolean(window.__AGFullSessionPanel)', 25000);

  const audit = await cdp.evaluate(`(async () => {
    const hostWrap = document.getElementById('host-wrap');
    const host = document.createElement('div');
    host.id = 'ag-audit-host';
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
    const el = (id) => shadow.getElementById(id);
    const panelOpen = true;
    const isLightWorkspaceThemeNow = () => {
      const pt = host.getAttribute('data-panel-tone');
      if (pt === 'light' || pt === 'dark') return pt === 'light';
      return host.getAttribute('data-theme') === 'light';
    };
    let fullSessionPanelCtrl = window.__AGFullSessionPanel.createFullSessionPanelController({
      getShadowRoot: () => shadow, getHostEl: () => host, getPanelEl: () => hostWrap,
      t: (k, v) => t(k, v), getLang: () => 'zh-CN',
      isLightTheme: isLightWorkspaceThemeNow, isRtl: () => false,
      onTriggerRescan: () => {}, onPersistLayout: () => {}
    });
    fullSessionPanelCtrl.mount();
    fullSessionPanelCtrl.loadPreset('all');
    fullSessionPanelCtrl.updateData(${JSON.stringify(payload)});
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

    ${colorsSrc}

    let innerHtmlSets = 0;
    const origDesc = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
    Object.defineProperty(Element.prototype, 'innerHTML', {
      get: origDesc.get,
      set(v) { innerHtmlSets += 1; return origDesc.set.call(this, v); }
    });

    function snapCanvases(cardEl) {
      return Array.from(cardEl.querySelectorAll('canvas')).map((cv, idx) => {
        const key = (cv.getAttribute('data-fsp-v') || cv.className || 'cv') + '#' + idx;
        if (!cv.width || !cv.height) return { key, empty: true };
        const data = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
        let bright = 0, dark = 0, colored = 0, opaque = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 40) continue;
          opaque++;
          const r = data[i], g = data[i + 1], b = data[i + 2];
          if (Math.max(r, g, b) - Math.min(r, g, b) >= 25) colored++;
          const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          if (lum >= 180) bright++;
          if (lum <= 90) dark++;
        }
        return { key, w: cv.width, h: cv.height, opaque, colored, bright, dark, copy: new Uint8ClampedArray(data) };
      });
    }
    function diffPct(a, b) {
      if (!a || !b || a.empty || b.empty || a.w !== b.w || a.h !== b.h) return -1;
      let diff = 0, total = a.copy.length / 4;
      for (let i = 0; i < a.copy.length; i += 4) {
        if (Math.abs(a.copy[i] - b.copy[i]) > 8 || Math.abs(a.copy[i + 1] - b.copy[i + 1]) > 8 || Math.abs(a.copy[i + 2] - b.copy[i + 2]) > 8 || Math.abs(a.copy[i + 3] - b.copy[i + 3]) > 12) diff++;
      }
      return +(diff / Math.max(1, total) * 100).toFixed(2);
    }

    // 1. Pixel parity audit across ALL 12 cards (Dark -> Light via refreshThemeOnly vs refreshI18nAndTheme)
    const cardIds = Array.from(shadow.querySelectorAll('.fsp-card')).map(c => c.getAttribute('data-fsp-id'));
    const parityResults = [];
    for (const cid of cardIds) {
      fullSessionPanelCtrl.setFullscreen(cid);
      currentThemeMode = 'dark';
      applyTheme();
      fullSessionPanelCtrl.refreshI18nAndTheme();
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const cardEl = shadow.querySelector('#fsp-card-' + cid);

      innerHtmlSets = 0;
      currentThemeMode = 'light';
      applyTheme();
      const rebuilds = innerHtmlSets;
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const afterFast = snapCanvases(cardEl);

      fullSessionPanelCtrl.refreshI18nAndTheme();
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const afterFull = snapCanvases(cardEl);

      const canvases = afterFast.map((a, idx) => ({
        key: a.key,
        diffPct: diffPct(a, afterFull[idx]),
        fastDark: a.dark,
        fullDark: afterFull[idx]?.dark,
        fastBright: a.bright,
        fullBright: afterFull[idx]?.bright
      }));
      parityResults.push({ cid, rebuilds, canvases });
    }

    // 2. Non-default sub-views live theme flip (Card 07 flame/sankey/radial, Card 09 matrix/treemap, Card 10 gantt/stream/butterfly, Card 12 digest)
    const subViewChecks = [];
    const subTargets = [
      ['context-inspector', 'button[data-viz="flame"]'],
      ['context-inspector', 'button[data-viz="sankey"]'],
      ['context-inspector', 'button[data-viz="radial"]'],
      ['file-radar', 'button[data-vsw="matrix"]'],
      ['file-radar', 'button[data-vsw="treemap"]'],
      ['command-audit', 'button[data-vz="gantt"]'],
      ['command-audit', 'button[data-vz="stream"]'],
      ['command-audit', 'button[data-vz="butterfly"]'],
      ['tech-drawer', 'button[data-viz="digest"]']
    ];
    for (const [cid, sel] of subTargets) {
      fullSessionPanelCtrl.setFullscreen(cid);
      await new Promise(r => requestAnimationFrame(r));
      const cardEl = shadow.querySelector('#fsp-card-' + cid);
      const btn = cardEl?.querySelector(sel);
      if (btn) btn.click();
      await new Promise(r => requestAnimationFrame(r));
      innerHtmlSets = 0;
      currentThemeMode = currentThemeMode === 'light' ? 'dark' : 'light';
      applyTheme();
      const rebuilds = innerHtmlSets;
      await new Promise(r => requestAnimationFrame(r));
      subViewChecks.push({ cid, sel, clicked: Boolean(btn), rebuilds, themeClassOk: cardEl.classList.contains(currentThemeMode === 'light' ? 'th-light' : 'th-dark') });
    }

    // 3. Rapid spam-clicks (8 flips while scrolled mid-page) -> .ag-theme-switching never stuck & final theme matches
    fullSessionPanelCtrl.setFullscreen(null);
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    hostWrap.scrollTop = Math.round(hostWrap.scrollHeight * 0.45);
    innerHtmlSets = 0;
    for (let i = 0; i < 8; i++) {
      currentThemeMode = i % 2 === 0 ? 'light' : 'dark';
      applyTheme();
      await new Promise(r => setTimeout(r, 12));
    }
    const spamRebuilds = innerHtmlSets;
    await new Promise(r => setTimeout(r, 180));
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const switchingClassStuck = document.documentElement.classList.contains('ag-theme-switching') || host.classList.contains('ag-theme-switching');
    const allCardsFinalDark = Array.from(shadow.querySelectorAll('.fsp-card')).every(c => c.classList.contains('th-dark') && !c.classList.contains('th-light'));

    // 4. Cross-tone customColors.panelBg: dark custom panelBg on light host -> #fsp-root must be th-dark
    currentThemeMode = 'light';
    applyTheme();
    customColors.panelBg = '#1a1d24';
    applyCustomColors();
    await new Promise(r => requestAnimationFrame(r));
    const crossDarkOnLight = {
      hostTheme: host.getAttribute('data-theme'),
      panelTone: host.getAttribute('data-panel-tone'),
      fspHasDark: shadow.getElementById('fsp-root').classList.contains('th-dark'),
      fspHasLight: shadow.getElementById('fsp-root').classList.contains('th-light')
    };
    delete customColors.panelBg;
    applyCustomColors();

    return { parityResults, subViewChecks, spamRebuilds, switchingClassStuck, allCardsFinalDark, crossDarkOnLight };
  })()`);

  for (const item of audit.parityResults) {
    assert.equal(item.rebuilds, 0, `Card ${item.cid} must perform 0 innerHTML rebuilds on theme flip, got ${item.rebuilds}`);
    for (const cv of item.canvases) {
      if (cv.key === 'hb#0' || cv.key === 'kp0#1') continue; // animated live pulse / heartbeat phase
      assert.ok(cv.diffPct >= 0 && cv.diffPct <= 1.5, `Card ${item.cid} canvas ${cv.key} fast redrawTheme diverged from full render by ${cv.diffPct}% (${JSON.stringify(cv)})`);
    }
  }
  const c11 = audit.parityResults.find(r => r.cid === 'agent-collab');
  const c11Multi = c11?.canvases.find(c => c.key === 'agmulti#0');
  assert.ok(c11Multi && c11Multi.fastDark > 50 && c11Multi.fastBright === 0, `Card 11 agmulti must render dark labels on light theme, got ${JSON.stringify(c11Multi)}`);

  for (const sv of audit.subViewChecks) {
    assert.equal(sv.rebuilds, 0, `Sub-view ${sv.cid} (${sv.sel}) must perform 0 DOM rebuilds on theme flip`);
    assert.equal(sv.themeClassOk, true, `Sub-view ${sv.cid} (${sv.sel}) must update theme class`);
  }
  assert.equal(audit.spamRebuilds, 0, 'rapid spam-clicking must perform 0 DOM rebuilds');
  assert.equal(audit.switchingClassStuck, false, '.ag-theme-switching must never remain stuck after rapid spam-clicks');
  assert.equal(audit.allCardsFinalDark, true, 'all 12 cards must settle to final theme after mid-scroll rapid spam-clicks');
  assert.equal(audit.crossDarkOnLight.hostTheme, 'light');
  assert.equal(audit.crossDarkOnLight.panelTone, 'dark');
  assert.equal(audit.crossDarkOnLight.fspHasDark, true, 'cross-tone dark custom panelBg on light host must keep #fsp-root in th-dark');
  assert.equal(audit.crossDarkOnLight.fspHasLight, false);
});

test('Phase 5 (Real Topbar Slider Async Pipeline): deferHeavy -> async writeHostThemeMode -> headStyleObserver 120ms -> flushDeferredThemeHeavyWork 180ms fires strictly 1 palette event, 0 duplicate redraws, 0 DOM rebuilds & 0 stuck .ag-theme-switching', { timeout: 90000 }, async (t) => {
  const browser = findBrowserExecutable().path;
  if (!browser) { t.skip('No local Chromium browser executable'); return; }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-theme-topbar-async-'));
  t.after(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { } });

  const templateSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'template.html'), 'utf8');
  const stylesSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'styles.css'), 'utf8');
  const colorsSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'colors.js'), 'utf8');
  const triSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'theme-tri-switch.js'), 'utf8');
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8').replace('/* @INSERT_PANEL_LOCALES */ {}', '{}');
  const coreSrc = fs.readFileSync(path.join(ROOT, 'lib', 'meter-core.js'), 'utf8');
  const fspSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'), 'utf8');
  const fspHtml = templateSrc
    .slice(templateSrc.indexOf('<div id="fsp-root"'), templateSrc.lastIndexOf('</div>', templateSrc.indexOf('<div id="pane-ctx-settings"')));

  const nowMs = Date.now(), baseTs = nowMs - 3600000;
  const calls = Array.from({ length: 180 }, (_, k) => ({
    callId: `req-${k + 1}`, stepIndex: (k + 1) * 2, turnIndex: Math.floor(k / 10) + 1,
    timestamp: baseTs + k * 400, model: k % 2 ? 'claude-sonnet-4-6' : 'gemini-2.5-pro',
    inputTokens: 7000 + (k % 5) * 600, cacheCreationInputTokens: 2500, cacheReadTokens: 18000,
    outputTokens: 1100, thinkingTokens: 600, contextWindowTokens: 38000 + (k % 20) * 1200,
    ttftSec: 0.5, streamingSec: 1.5, durationSec: 2.3, streamingTps: 62, status: 'completed', agentRole: 'main'
  }));
  const turns = Array.from({ length: 18 }, (_, ti) => ({
    turnIndex: ti + 1, stepIndex: (ti + 1) * 20, userSummary: `Turn ${ti + 1}`, calls: calls.slice(ti * 10, (ti + 1) * 10)
  }));
  const payload = {
    timeline: {
      cascadeId: 'topbar-async-12', sessionTitle: 'Topbar Async Pipeline', turns,
      contextFromDb: { source: 'host_db', usedTokens: 96000, maxTokens: 512000, groups: [{ key: 'dialogue', label: 'Dialogue', tokens: 96000 }] }
    },
    ipcLatencyMs: 2.0,
    latest: { cascadeId: 'topbar-async-12', tokens: 96000, maxTokens: 512000, model: 'claude-sonnet-4-6', isStreaming: false }
  };

  const server = http.createServer((req, res) => {
    const map = { '/core.js': coreSrc, '/i18n.js': i18nSrc, '/fsp.js': fspSrc, '/tri.js': triSrc };
    if (map[req.url]) {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(map[req.url]);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html data-theme="dark"><head><style id="host-theme-sheet">:root{--background:#181818;--foreground:#ececef;--card:#222225;--border:#3a3a40;--primary:#3b82f6;}html,body{margin:0;padding:0;background:var(--background);color:var(--foreground)}#host-wrap{width:1280px;height:860px;overflow:auto}</style></head><body data-fixture="ready"><div id="topbar-slot"></div><div id="host-wrap"></div><script src="/core.js"></script><script src="/i18n.js"></script><script src="/fsp.js"></script><script src="/tri.js"></script></body></html>');
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  t.after(() => { server.close(); server.closeAllConnections(); });
  const origin = `http://127.0.0.1:${server.address().port}`;

  const proc = spawn(browser, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--window-size=1280,860', `${origin}/`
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
    await new Promise(r => setTimeout(r, 75));
    try {
      const port = Number(fs.readFileSync(path.join(dir, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
      if (!port) continue;
      const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1500) })).json();
      const tab = tabs.find(e => e.type === 'page' && e.url === `${origin}/`);
      if (tab) cdp = new CdpClient(tab.webSocketDebuggerUrl);
    } catch { }
  }
  assert.ok(cdp, 'Chromium DevTools target must attach');
  await cdp.connect();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await waitForPageReady(cdp, 'document.body?.dataset.fixture === "ready" && Boolean(window.__AGFullSessionPanel) && Boolean(window.AGThemeTriSwitch)', 25000);

  const result = await cdp.evaluate(`(async () => {
    const hostWrap = document.getElementById('host-wrap');
    const host = document.createElement('div');
    host.id = 'ag-topbar-async-host';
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
    const el = (id) => shadow.getElementById(id);
    const panelOpen = true;
    const syncHostChatCanvasBg = () => {};
    const syncHostTypographyCssVars = () => {};
    let themeTransitionTargetMode = null;

    let fullSessionPanelCtrl = window.__AGFullSessionPanel.createFullSessionPanelController({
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
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

    const PRESETS = {
      light: {
        mode: 'light', bg: '#fbf1c7', fg: '#654735', card: '#f2e5bc', border: '#d5c4a1', primary: '#af3a03',
        seeds: { background: '#fbf1c7', foreground: '#654735', card: '#f2e5bc', border: '#d5c4a1', primary: '#af3a03' }
      },
      dark: {
        mode: 'dark', bg: '#282828', fg: '#d4be98', card: '#32302f', border: '#504945', primary: '#d79921',
        seeds: { background: '#282828', foreground: '#d4be98', card: '#32302f', border: '#504945', primary: '#d79921' }
      },
      solarizedDark: {
        mode: 'dark', bg: '#002b36', fg: '#93a1a1', card: '#073642', border: '#586e75', primary: '#268bd2'
      }
    };
    const applyHostHeadThemeSheet = (p) => {
      const sheet = document.getElementById('host-theme-sheet');
      sheet.textContent = ':root{--background:' + p.bg + ';--foreground:' + p.fg + ';--card:' + p.card + ';--border:' + p.border + ';--primary:' + p.primary + ';}html,body{margin:0;padding:0;background:var(--background);color:var(--foreground)}#host-wrap{width:1280px;height:860px;overflow:auto}';
      document.documentElement.setAttribute('data-theme', p.mode);
    };

    let activeBridgeMode = 'dark';
    let bridgeWriteDelayMs = 15;
    window.contextMeterAPI = {
      hostTheme: async (req) => {
        await new Promise(r => setTimeout(r, req.action === 'set' ? bridgeWriteDelayMs : 15));
        if (req.action === 'set') {
          activeBridgeMode = req.mode;
          const p = PRESETS[req.mode] || PRESETS.dark;
          // Host asynchronously mutates <head> style & root attributes shortly after IPC write
          setTimeout(() => applyHostHeadThemeSheet(p), 5);
          return {
            ok: true,
            mode: req.mode,
            themeFilesSig: 'async-sig-' + req.mode,
            seedsLight: PRESETS.light.seeds,
            seedsDark: PRESETS.dark.seeds,
            accentLight: PRESETS.light.primary,
            accentDark: PRESETS.dark.primary
          };
        }
        return { ok: true, mode: activeBridgeMode };
      }
    };

    let menuBarThemeSwitch = null;

    ${colorsSrc}
    menuBarThemeSwitch = window.AGThemeTriSwitch.mount({
      document, window,
      getMode: () => currentThemeMode,
      getEffective: () => resolveTheme(),
      onSelect: () => {}
    });
    document.getElementById('topbar-slot').appendChild(menuBarThemeSwitch.host);
    currentThemeMode = 'dark';
    applyTheme();
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

    let paletteEvents = 0;
    window.addEventListener('ag-host-theme-palette-change', () => { paletteEvents += 1; });
    let innerHtmlSets = 0;
    const origInnerDesc = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
    Object.defineProperty(Element.prototype, 'innerHTML', {
      get: origInnerDesc.get,
      set(v) { innerHtmlSets += 1; return origInnerDesc.set.call(this, v); }
    });

    const cards = Array.from(shadow.querySelectorAll('.fsp-card'));
    const runTopbarFlow = async (targetMode, transitionReleaseMs) => {
      paletteEvents = 0;
      innerHtmlSets = 0;
      const beforePerf = fullSessionPanelCtrl.getThemePerfStats();

      themeTransitionTargetMode = targetMode;
      isThemeTransitionActive = true;
      menuBarThemeSwitch.sync(targetMode, targetMode);
      const syncPromise = setPluginThemeMode(targetMode, { deferHeavy: true, source: 'menubar', syncHost: true });
      setTimeout(() => {
        themeTransitionTargetMode = null;
        isThemeTransitionActive = false;
      }, transitionReleaseMs);

      await syncPromise;
      // Do NOT manually call flushDeferredThemeHeavyWork(): let real headStyleObserver (120ms),
      // startup initCfgTid (160ms) and flushDeferredThemeHeavyWork (180ms) run naturally end-to-end.
      await new Promise(r => setTimeout(r, 420));
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

      const afterPerf = fullSessionPanelCtrl.getThemePerfStats();
      const expectedCls = targetMode === 'light' ? 'th-light' : 'th-dark';
      const oppositeCls = targetMode === 'light' ? 'th-dark' : 'th-light';
      return {
        targetMode,
        transitionReleaseMs,
        paletteEvents,
        fspRefreshDelta: afterPerf.refreshThemeOnlyCalls - beforePerf.refreshThemeOnlyCalls,
        fspI18nDelta: afterPerf.refreshI18nCalls - beforePerf.refreshI18nCalls,
        innerHtmlSets,
        switchingClassStuck: document.documentElement.classList.contains('ag-theme-switching') || host.classList.contains('ag-theme-switching'),
        allCardsSynced: cards.every(c => c.classList.contains(expectedCls) && !c.classList.contains(oppositeCls)),
        sliderMode: menuBarThemeSwitch.host.getAttribute('data-mode'),
        sliderEff: menuBarThemeSwitch.host.getAttribute('data-effective'),
        hostBg: host.style.getPropertyValue('--ag-host-bg')
      };
    };

    // Flow 1: transition releases at 40ms (BEFORE 120ms headStyleObserver & 180ms auto-flush)
    const flow1 = await runTopbarFlow('light', 40);
    // Flow 2: transition releases at 140ms (ACROSS 120ms headStyleObserver, BEFORE 180ms auto-flush)
    const flow2 = await runTopbarFlow('dark', 140);
    // Flow 4: slow writeHostThemeMode (220ms) + long transition (240ms > 180ms initial timer) WITHOUT manual flush -> self-renewing timer commits strictly 1 event
    bridgeWriteDelayMs = 220;
    const flow4 = await runTopbarFlow('light', 240);
    bridgeWriteDelayMs = 15;
    // Return to dark before Flow 3 post-settle dark preset test
    const flowReset = await runTopbarFlow('dark', 40);

    // Flow 3: independent post-settle host preset change in <head> (no active slider switch) must still be picked up by headStyleObserver once
    paletteEvents = 0;
    innerHtmlSets = 0;
    const beforePresetPerf = fullSessionPanelCtrl.getThemePerfStats();
    suppressHostThemeObserverUntil = 0;
    cachedHostThemeSeeds = { dark: null, light: null };
    try { if (window.__AGHostThemeConfig) { window.__AGHostThemeConfig.seedsDark = null; window.__AGHostThemeConfig.seedsLight = null; } } catch { }
    applyHostHeadThemeSheet(PRESETS.solarizedDark);
    await new Promise(r => setTimeout(r, 260));
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const afterPresetPerf = fullSessionPanelCtrl.getThemePerfStats();
    const flow3 = {
      paletteEvents,
      fspRefreshDelta: afterPresetPerf.refreshThemeOnlyCalls - beforePresetPerf.refreshThemeOnlyCalls,
      innerHtmlSets,
      hostBg: host.style.getPropertyValue('--ag-host-bg')
    };

    menuBarThemeSwitch.destroy?.();
    return { flow1, flow2, flow4, flowReset, flow3 };
  })()`);

  for (const flow of [result.flow1, result.flow2, result.flow4, result.flowReset]) {
    assert.equal(flow.paletteEvents, 1, `Topbar async flow (${flow.targetMode}, release=${flow.transitionReleaseMs}ms) must dispatch strictly 1 palette event, got ${JSON.stringify(flow)}`);
    assert.equal(flow.fspRefreshDelta, 1, `Topbar async flow (${flow.targetMode}) must trigger strictly 1 FSP refreshThemeOnly (0 duplicate redraws), got ${JSON.stringify(flow)}`);
    assert.equal(flow.fspI18nDelta, 0, `Topbar async flow (${flow.targetMode}) must trigger 0 refreshI18nAndTheme calls`);
    assert.equal(flow.innerHtmlSets, 0, `Topbar async flow (${flow.targetMode}) must trigger 0 DOM innerHTML rebuilds`);
    assert.equal(flow.switchingClassStuck, false, `Topbar async flow (${flow.targetMode}) must leave 0 stuck .ag-theme-switching class`);
    assert.equal(flow.allCardsSynced, true, `Topbar async flow (${flow.targetMode}) must sync all 12 cards to ${flow.targetMode}`);
    assert.equal(flow.sliderMode, flow.targetMode, `Topbar slider data-mode must match ${flow.targetMode}`);
    assert.equal(flow.sliderEff, flow.targetMode, `Topbar slider data-effective must match ${flow.targetMode}`);
  }
  assert.equal(result.flow1.hostBg, '#fbf1c7', 'Flow 1 must commit Gruvbox Light background');
  assert.equal(result.flow2.hostBg, '#282828', 'Flow 2 must commit Gruvbox Dark background');
  assert.equal(result.flow4.hostBg, '#fbf1c7', 'Flow 4 (slow write + >180ms transition) must commit Gruvbox Light background');
  assert.equal(result.flow3.paletteEvents, 1, `Post-settle independent <head> preset mutation must still dispatch 1 palette event, got ${JSON.stringify(result.flow3)}`);
  assert.equal(result.flow3.fspRefreshDelta, 1, 'Post-settle independent <head> preset mutation must redraw FSP once');
  assert.equal(result.flow3.innerHtmlSets, 0, 'Post-settle independent <head> preset mutation must trigger 0 DOM rebuilds');
  assert.equal(result.flow3.hostBg, '#002b36', 'Post-settle independent <head> preset mutation must commit Solarized Dark background');
});

test('Phase 6 (Wide 1280px Full Workbench Viewport Lazy Mount + Zero-Reflow redrawTheme + Scroll Hydration)', { timeout: 90000 }, async (t) => {
  const browser = findBrowserExecutable().path;
  if (!browser) { t.skip('No local Chromium browser executable'); return; }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-theme-wide-lazy-'));
  t.after(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { } });

  const templateSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'template.html'), 'utf8');
  const stylesSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'styles.css'), 'utf8');
  const colorsSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'colors.js'), 'utf8');
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8').replace('/* @INSERT_PANEL_LOCALES */ {}', '{}');
  const coreSrc = fs.readFileSync(path.join(ROOT, 'lib', 'meter-core.js'), 'utf8');
  const fspSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'full-session-panel.js'), 'utf8');
  const fspHtml = templateSrc
    .slice(templateSrc.indexOf('<div id="fsp-root"'), templateSrc.lastIndexOf('</div>', templateSrc.indexOf('<div id="pane-ctx-settings"')));

  const nowMs = Date.now(), baseTs = nowMs - 1800000;
  const calls = Array.from({ length: 180 }, (_, k) => ({
    callId: `wreq-${k + 1}`, stepIndex: (k + 1) * 2, turnIndex: Math.ceil((k + 1) / 10),
    timestamp: baseTs + k * 2000, model: k % 2 ? 'claude-sonnet-4-6' : 'gemini-2.5-pro',
    inputTokens: 5000 + (k % 5) * 800, cacheReadTokens: 24000, outputTokens: 900, thinkingTokens: 300,
    contextWindowTokens: 38000 + k * 400, ttftSec: 0.5, streamingSec: 1.4, durationSec: 2.2, streamingTps: 62,
    status: 'completed', agentRole: k % 4 === 0 ? 'subagent' : 'main',
    subagentRole: k % 4 === 0 ? ['explorer', 'architect'][k % 2] : null
  }));
  const payload = {
    timeline: {
      cascadeId: 'wide-lazy-12', sessionTitle: 'Wide 1280px Lazy Bench',
      turns: Array.from({ length: 18 }, (_, ti) => ({ turnIndex: ti + 1, stepIndex: (ti + 1) * 20, userSummary: `T${ti + 1}`, calls: calls.slice(ti * 10, (ti + 1) * 10) })),
      contextFromDb: { source: 'host_db', usedTokens: 110000, maxTokens: 512000, groups: [{ key: 'system', label: 'System', tokens: 16000 }, { key: 'dialogue', label: 'Dialogue', tokens: 94000 }] },
      contextChangeEvents: [{ stepIndex: 40, type: 'compaction', summary: 'C1', deltaTokens: 12000, tokensSaved: 20000 }],
      fileActivities: Array.from({ length: 8 }, (_, k) => ({ path: `src/f${k}.js`, basename: `f${k}.js`, primaryKind: 'write', readCount: 2, writeCount: 2, totalCount: 4, addedLines: 20, removedLines: 5, lastStepIndex: k * 20 })),
      commandExecutions: Array.from({ length: 8 }, (_, k) => ({ id: `cmd-${k}`, stepIndex: k * 20, program: 'node', command: `node t${k}.js`, exitCode: 0, status: 'completed', durationSec: 1.2, timestamp: baseTs + k * 5000 }))
    },
    ipcLatencyMs: 2.0,
    latest: { cascadeId: 'wide-lazy-12', tokens: 110000, maxTokens: 512000, model: 'claude-sonnet-4-6', isStreaming: false }
  };

  const server = http.createServer((req, res) => {
    const map = { '/core.js': coreSrc, '/i18n.js': i18nSrc, '/fsp.js': fspSrc };
    if (map[req.url]) {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(map[req.url]);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html data-theme="dark"><head><style>html,body{margin:0;padding:0;background:#181818;color:#f4f4f5;overflow:hidden}#host-wrap{width:1280px;height:780px;overflow:auto}</style></head><body data-fixture="ready"><div id="host-wrap"></div><script src="/core.js"></script><script src="/i18n.js"></script><script src="/fsp.js"></script></body></html>');
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  t.after(() => { server.close(); server.closeAllConnections(); });
  const origin = `http://127.0.0.1:${server.address().port}`;

  const proc = spawn(browser, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--disable-extensions', '--disable-sync',
    '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--window-size=1280,780', `${origin}/`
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
    await new Promise(r => setTimeout(r, 75));
    try {
      const port = Number(fs.readFileSync(path.join(dir, 'DevToolsActivePort'), 'utf8').split('\n')[0]);
      if (!port) continue;
      const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1500) })).json();
      const tab = tabs.find(e => e.type === 'page' && e.url === `${origin}/`);
      if (tab) cdp = new CdpClient(tab.webSocketDebuggerUrl);
    } catch { }
  }
  assert.ok(cdp, 'Chromium DevTools target must attach');
  await cdp.connect();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await waitForPageReady(cdp, 'document.body?.dataset.fixture === "ready" && Boolean(window.__AGFullSessionPanel)', 25000);

  const res = await cdp.evaluate(`(async () => {
    const hostWrap = document.getElementById('host-wrap');
    const host = document.createElement('div');
    host.id = 'ag-wide-host';
    host.setAttribute('data-theme', 'dark');
    host.style.cssText = 'display:block;width:100%;min-height:100%;';
    hostWrap.appendChild(host);
    const shadow = host.attachShadow({ mode: 'open' });
    const styleEl = document.createElement('style');
    styleEl.textContent = ${JSON.stringify(stylesSrc + '\n:host{display:block!important;width:100%!important;height:auto!important;margin:0!important;}#panel{width:100%!important;max-width:none!important;min-width:0!important;}#fsp-root{width:100%;}')};
    shadow.appendChild(styleEl);
    const panelEl = document.createElement('div');
    panelEl.id = 'panel';
    panelEl.innerHTML = ${JSON.stringify(fspHtml)};
    shadow.appendChild(panelEl);

    const state = { disposed: false };
    const el = (id) => shadow.getElementById(id);
    const panelOpen = true;
    let fullSessionPanelCtrl = window.__AGFullSessionPanel.createFullSessionPanelController({
      getShadowRoot: () => shadow, getHostEl: () => host, getPanelEl: () => hostWrap,
      t: (k, v) => t(k, v), getLang: () => 'zh-CN',
      isLightTheme: () => host.getAttribute('data-theme') === 'light',
      isRtl: () => false, onTriggerRescan: () => {}, onPersistLayout: () => {}
    });
    fullSessionPanelCtrl.mount();
    fullSessionPanelCtrl.updateData(${JSON.stringify(payload)});
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

    const initialPerf = fullSessionPanelCtrl.getThemePerfStats();
    const initialTier = fullSessionPanelCtrl.getState().tier;
    const initialPendingIds = Array.from(shadow.querySelectorAll('.fsp-card[data-fsp-lazy="pending"]')).map(c => c.getAttribute('data-fsp-id'));

    ${colorsSrc}
    currentThemeMode = 'dark';
    warmBuiltinThemeTokenCache();

    // Instrument Element.prototype.getBoundingClientRect + innerHTML during pure theme flips
    let gbrCalls = 0;
    const origGbr = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function(...a) { gbrCalls += 1; return origGbr.apply(this, a); };
    let innerHtmlSets = 0;
    const origInnerDesc = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
    Object.defineProperty(Element.prototype, 'innerHTML', {
      get: origInnerDesc.get,
      set(v) { innerHtmlSets += 1; return origInnerDesc.set.call(this, v); }
    });

    const flipMs = [];
    for (let i = 0; i < 6; i++) {
      const target = i % 2 === 0 ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', target);
      currentThemeMode = target;
      const t0 = performance.now();
      applyTheme({ deferHeavy: false, atomicCommit: true, effectiveOverride: target });
      flipMs.push(+(performance.now() - t0).toFixed(2));
      await new Promise(r => requestAnimationFrame(r));
    }
    const gbrDuring6Flips = gbrCalls;
    const rebuildsDuring6Flips = innerHtmlSets;
    Element.prototype.getBoundingClientRect = origGbr;
    Object.defineProperty(Element.prototype, 'innerHTML', origInnerDesc);

    const cardsAllFinalDark = Array.from(shadow.querySelectorAll('.fsp-card')).every(c => c.classList.contains('th-dark') && !c.classList.contains('th-light'));

    // Verify syncing indicator uses ::before at top of #fsp-root with zero horizontal overflow at scrollTop=0
    const fspRootEl = el('fsp-root');
    fspRootEl.setAttribute('data-theme-syncing', 'true');
    await new Promise(r => requestAnimationFrame(r));
    const syncingBeforeContent = getComputedStyle(fspRootEl, '::before').content;
    const syncingBeforePosition = getComputedStyle(fspRootEl, '::before').position;
    const syncingOverflowX = hostWrap.scrollWidth > hostWrap.clientWidth;
    fspRootEl.removeAttribute('data-theme-syncing');

    // Scroll to bottom -> lazy offscreen cards must hydrate into full ProtoCards automatically
    hostWrap.scrollTop = hostWrap.scrollHeight;
    hostWrap.dispatchEvent(new Event('scroll'));
    await new Promise(r => setTimeout(r, 120));
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const afterScrollPerf = fullSessionPanelCtrl.getThemePerfStats();
    const remainingPending = shadow.querySelectorAll('.fsp-card[data-fsp-lazy="pending"]').length;
    const bottomCardProto = Boolean(shadow.querySelector('#fsp-card-command-audit[data-fsp-proto="1"]'));

    // Scroll back to top and execute 6 more flips WITH ALL 12 CARDS HYDRATED (including idle slices) -> still strictly 0 forced GBR reflows
    hostWrap.scrollTop = 0;
    hostWrap.dispatchEvent(new Event('scroll'));
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    let hydratedGbrCalls = 0;
    Element.prototype.getBoundingClientRect = function(...a) { hydratedGbrCalls += 1; return origGbr.apply(this, a); };
    const hydratedFlipMs = [];
    for (let i = 0; i < 6; i++) {
      const target = i % 2 === 0 ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', target);
      currentThemeMode = target;
      const t0 = performance.now();
      applyTheme({ deferHeavy: false, atomicCommit: true, effectiveOverride: target });
      hydratedFlipMs.push(+(performance.now() - t0).toFixed(2));
      await new Promise(r => setTimeout(r, 140));
    }
    Element.prototype.getBoundingClientRect = origGbr;

    return {
      initialTier,
      initialPerf,
      initialPendingIds,
      flipMs,
      gbrDuring6Flips,
      rebuildsDuring6Flips,
      cardsAllFinalDark,
      syncingBeforeContent,
      syncingBeforePosition,
      syncingOverflowX,
      afterScrollPerf,
      remainingPending,
      bottomCardProto,
      hydratedGbrCalls,
      hydratedFlipMs
    };
  })()`);

  console.log('[PHASE6-WIDE-LAZY-ZERO-REFLOW]', JSON.stringify({
    tier: res.initialTier,
    initialPendingIds: res.initialPendingIds,
    flipMs: res.flipMs,
    gbrDuring6Flips: res.gbrDuring6Flips,
    rebuildsDuring6Flips: res.rebuildsDuring6Flips,
    syncingBeforePosition: res.syncingBeforePosition,
    syncingOverflowX: res.syncingOverflowX,
    lazyDeferredMounts: res.afterScrollPerf.lazyDeferredMounts,
    lazyHydratedMounts: res.afterScrollPerf.lazyHydratedMounts,
    remainingPending: res.remainingPending,
    bottomCardProto: res.bottomCardProto,
    hydratedGbrCalls: res.hydratedGbrCalls,
    hydratedFlipMs: res.hydratedFlipMs
  }));

  assert.equal(res.initialTier, 'L', `Wide 1280px workbench must layout in L tier, got ${res.initialTier}`);
  assert.ok(res.initialPendingIds.length >= 3, `Wide 1280px workbench must lazy-defer >=3 offscreen cards on initial mount, got ${JSON.stringify(res.initialPendingIds)}`);
  assert.equal(res.rebuildsDuring6Flips, 0, `6 pure theme flips must cause 0 innerHTML rebuilds, got ${res.rebuildsDuring6Flips}`);
  assert.equal(res.gbrDuring6Flips, 0, `6 pure theme flips across 1280px Full Workbench must incur strictly 0 forced getBoundingClientRect reflows (got ${res.gbrDuring6Flips})`);
  const avgFlipMs = +(res.flipMs.reduce((a, b) => a + b, 0) / res.flipMs.length).toFixed(2);
  assert.ok(Math.max(...res.flipMs) <= 80 && avgFlipMs <= 55, `Each atomic Full Workbench theme flip must stay fast (max<=80ms, avg<=55ms; got max=${Math.max(...res.flipMs)}ms, avg=${avgFlipMs}ms, all=${JSON.stringify(res.flipMs)})`);
  assert.equal(res.cardsAllFinalDark, true, 'All 12 cards (including lazy shells) must stay polarity-synced');
  assert.equal(res.syncingBeforePosition, 'sticky', '#fsp-root[data-theme-syncing="true"]::before must be sticky at top');
  assert.notEqual(res.syncingBeforeContent, 'none', '#fsp-root[data-theme-syncing="true"]::before must render active sweep bar');
  assert.equal(res.syncingOverflowX, false, '#fsp-root[data-theme-syncing="true"]::before must NOT cause horizontal scroll overflow');
  assert.ok(res.afterScrollPerf.lazyHydratedMounts >= res.initialPendingIds.length, `Scrolling to bottom must hydrate all lazy cards (${JSON.stringify(res.afterScrollPerf)})`);
  assert.equal(res.remainingPending, 0, 'Zero lazy placeholder shells may remain after scrolling to bottom');
  assert.equal(res.bottomCardProto, true, 'Bottom offscreen card (command-audit) must mount full ProtoCard upon scroll hydration');
  assert.equal(res.hydratedGbrCalls, 0, `6 theme flips AFTER all 12 cards hydrate (incl. idle slices) must incur strictly 0 GBR reflows (got ${res.hydratedGbrCalls})`);
});
