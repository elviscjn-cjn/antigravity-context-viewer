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
    } finally {
      trackStop();
    }
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { }
  }
});

test('Phase 2 (L1/L2 Token Cache + SWR + Event Coalescing): built-in pre-warm, external cold->warm 100% hit, cross-restart L2 hit, and stale-entry SWR self-healing', () => {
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

  // All built-in presets hit L1 immediately with 0 solveContrastColor calls
  resetSolves(s1);
  for (const [isL, bg, fg, card] of [
    [true, '#fbf1c7', '#654735', '#f2e5bc'],
    [false, '#282828', '#d4be98', '#32302f'],
    [false, '#2e3440', '#d8dee9', '#3b4252'],
    [true, '#eff1f5', '#4c4f69', '#e6e9ef'],
    [false, '#1a1b26', '#c0caf5', '#24283b']
  ]) {
    s1.rootStyle.set('--background', bg);
    s1.rootStyle.set('--foreground', fg);
    s1.rootStyle.set('--card', card);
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
  s3.rootStyle.set('--background', extDark.bg);
  s3.rootStyle.set('--foreground', extDark.fg);
  s3.rootStyle.set('--card', extDark.card);
  const staleFirst = s3.sb.resolveHostThemeSurfaceTokens(false);
  assert.equal(staleFirst.fg, '#123456', 'SWR serves cached entry immediately on first frame');
  s3.flushIdle(); // run background idle SWR validation
  const s3Stats = s3.sb.getThemeTokenCacheStats();
  assert.ok(s3Stats.swrChecks >= 1, 'idle SWR validation must execute');
  assert.ok(s3Stats.swrRefreshes >= 1, 'SWR must detect stale mismatch and refresh entry');
  const healed = s3.sb.resolveHostThemeSurfaceTokens(false);
  assert.equal(healed.fg, coldDarkTok.fg, 'SWR must self-heal stale cached tokens to exact fresh WCAG AA color');

  // Single-pass event coalescing: duplicate tokenSig must dispatch 0 redundant events
  s3.resetDispatchedEvents();
  s3.docEl.setAttribute('data-theme', 'dark');
  vm.runInContext("currentThemeMode = 'dark'; applyTheme();", s3.sb);
  const firstEvents = s3.getDispatchedEvents();
  assert.equal(firstEvents, 1, `single applyTheme must dispatch exactly 1 event, got ${firstEvents}`);
  s3.resetDispatchedEvents();
  vm.runInContext("applyTheme();", s3.sb);
  assert.equal(s3.getDispatchedEvents(), 0, 'duplicate-signature applyTheme must dispatch 0 redundant events');
  assert.equal(solveCount, 0);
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
    .slice(templateSrc.indexOf('<div id="fsp-root"'), templateSrc.indexOf('<!-- 设置与系统配置'))
    .replace(/<\/div>\s*$/, '');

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
  await waitForPageReady(cdp, 'document.body?.dataset.fixture === "ready" && Boolean(window.__AGFullSessionPanel)', 10000);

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
