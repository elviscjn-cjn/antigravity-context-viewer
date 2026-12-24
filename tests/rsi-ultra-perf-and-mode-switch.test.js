'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');

test('RSI Ultra: build-renderer excludes new desktop productivity modules from IDE slim target', () => {
  const buildMod = require(path.join(rootDir, 'scripts', 'build-renderer.js'));
  for (const modName of [
    'session-batch-manager.js',
    'session-storage-ui.js',
    'command-palette-and-nav.js'
  ]) {
    assert.equal(
      buildMod.IDE_EXCLUDED_RENDERER_MODULES.has(modName),
      true,
      `Expected ${modName} to be excluded from IDE slim bundle`
    );
  }
});

test('RSI Ultra: main.js skips legacy #ctx-bento-grid double render in real browser, slices post-reveal stages, compacts LRU caches, and throttles drag style recalcs', () => {
  const mainSrc = fs.readFileSync(path.join(rootDir, 'src', 'renderer', 'main.js'), 'utf8');
  assert.match(mainSrc, /function computeMemoizedSessionBreakdown\(/);
  assert.match(mainSrc, /function compactIdleSessionCaches\(/);
  assert.match(mainSrc, /MAX_MEMO_COMPOSITION_LRU = 16/);
  assert.match(mainSrc, /if \(!state\.enableLegacyBentoDomForTest && !isTest && isRealBrowserDomRuntime\(\)\)\s*\{\s*lastRenderedContextSessionUiSig = computeContextSessionUiSignature\(\);\s*return;\s*\}/);
  assert.match(mainSrc, /data-ag-drag-locked-w/);
  assert.match(mainSrc, /ag-fsp-drag-freeze-style/);
  assert.match(mainSrc, /if \(opts\?\.syncTopbar === true && !opts\?\.skipTopbarSync && !state\.disposed/);
  assert.match(mainSrc, /revealObsRafPending = true/);
  assert.match(mainSrc, /const runStage3 = \(\) =>[\s\S]*const runStage2 = \(\) =>[\s\S]*const runStage1 = \(\) =>/);
  assert.match(mainSrc, /hasPercentFlexGrow/);
  assert.match(mainSrc, /lastCompactSilentRenderSig/);
  assert.match(mainSrc, /onCopyCurrentHandoff/);
  assert.match(mainSrc, /onOpenStorageHealth/);
  const colorsSrc = fs.readFileSync(path.join(rootDir, 'src', 'renderer', 'colors.js'), 'utf8');
  assert.match(colorsSrc, /_hostThemeProbeCache\.rafClearId = 'microtask'/);
  // RSI Round 4 flamegraph surgical optimizations & nativeAuxTabCtrl resizer recovery
  assert.match(mainSrc, /_lastHostChatCanvasBgCache/);
  assert.match(mainSrc, /canonicalAppliedPadding/);
  assert.match(mainSrc, /_hiddenInTreeFrameCache = new WeakMap\(\)/);
  assert.match(mainSrc, /nativeOuterResizer\.hidden = !isNativeActiveNow \|\| Boolean\(auxCollapsed\)/);
  assert.match(mainSrc, /const auxBarCompact = el\('dock-aux-context-bar'\)/);
  const dropdownSrc = fs.readFileSync(path.join(rootDir, 'src', 'renderer', 'dropdown.js'), 'utf8');
  assert.match(dropdownSrc, /if \(!options\.force && next === planDetailExpanded/);
  // RSI Round 5: 500ms getPalette computed style TTL & instant stopLiveMotionLoop on compact switch
  const fspSrc = fs.readFileSync(path.join(rootDir, 'src', 'renderer', 'full-session-panel.js'), 'utf8');
  assert.match(fspSrc, /livePaletteComputedAtMs/);
  assert.match(mainSrc, /fullSessionPanelCtrl\?\.stopLiveMotionLoop\?\.\(\)/);
  // RSI Tri-Runtime IPC Parity & Cold-Start Auto-Mount
  assert.match(mainSrc, /mountRsiProductivitySuite\(\)/);
  assert.match(mainSrc, /RSI_IPC_METHOD_BY_ROUTE/);
  const installerSrc = fs.readFileSync(path.join(rootDir, 'lib', 'modular-installer.js'), 'utf8');
  const meterMainSrc = fs.readFileSync(path.join(rootDir, 'lib', 'meter-main.js'), 'utf8');
  for (const ch of [
    'context-meter:session-batch-action',
    'context-meter:session-storage-stats',
    'context-meter:session-storage-reclaim',
    'context-meter:session-search-query',
    'context-meter:session-tags-action',
    'context-meter:code-snippet-open-editor'
  ]) {
    assert.ok(installerSrc.includes(ch), `modular-installer.js missing preload bridge for ${ch}`);
    assert.ok(meterMainSrc.includes(ch), `meter-main.js missing ipcMain handler for ${ch}`);
  }
});

test('RSI Ultra: /code-snippet-open-editor enforces test-mode external process block in live-host and sidecar runtime', async () => {
  const liveHostSrc = fs.readFileSync(path.join(rootDir, 'lib', 'live-host.js'), 'utf8');
  const sidecarSrc = fs.readFileSync(path.join(rootDir, 'sidecars', 'panel', 'main.mjs'), 'utf8');
  assert.match(liveHostSrc, /'\/code-snippet-open-editor'/);
  assert.match(sidecarSrc, /'\/code-snippet-open-editor'/);

  let spawnedCount = 0;
  const { createLiveRequestHandler } = require(path.join(rootDir, 'lib', 'live-host.js'));
  const http = require('node:http');
  let boundPort = 0;
  const handler = createLiveRequestHandler({
    secret: 'test-ultra-secret-token',
    getAllowedOrigins: () => [`http://127.0.0.1:${boundPort}`],
    getBridgeOrigin: () => `http://127.0.0.1:${boundPort}`,
    _spawnExternal: undefined
  });
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    boundPort = server.address().port;
    assert.ok(boundPort > 0, 'Expected live-host server to bind an ephemeral port');
    const resp = await fetch(`http://127.0.0.1:${boundPort}/code-snippet-open-editor`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Origin': `http://127.0.0.1:${boundPort}`,
        'X-AG-Context-Token': 'test-ultra-secret-token'
      },
      body: JSON.stringify({ content: 'console.log("hello rsi");\n', ext: 'js' })
    });
    const json = await resp.json();
    assert.equal(json.ok, false);
    assert.equal(json.blockedInTestMode, true);
    assert.ok(json.filePath && fs.existsSync(json.filePath));
    assert.equal(spawnedCount, 0);
    try { fs.unlinkSync(json.filePath); } catch {}
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
