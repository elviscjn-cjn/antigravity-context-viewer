'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { CdpClient, findBrowserExecutable } = require('./host-settings-browser-fixture');

const ROOT = path.join(__dirname, '..');

test('Track 2 static contract: main.js enforces composer 1-line min-height floor, preserves compact studio overlay on dock sync, and immediately releases inert on sidebar switch', () => {
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'main.js'), 'utf8');
  assert.match(
    mainSrc,
    /\.surface-composer \[data-lexical-editor="true"\],\.surface-composer-card \[data-lexical-editor="true"\],\[data-testid="agent-input-box"\] \[data-lexical-editor="true"\]\s*\{[^}]*min-height:\s*calc\(1lh \+ var\(--spacing,\s*0\.25rem\) \* 4\)/,
    'main.js must enforce a non-!important 1-line min-height floor on main chat composer Lexical editors without brittle direct-child coupling'
  );
  assert.match(
    mainSrc,
    /> p:only-child:empty::before\{content:"\\\\200B";display:inline-block;\}/,
    'main.js must preserve natural 1-line paragraph height via zero-DOM-impact :empty::before fallback'
  );
  assert.doesNotMatch(
    mainSrc,
    /\.surface-composer \[data-lexical-editor="true"\][^{]*\{[^}]*!important/,
    'composer min-height floor must not use !important so inline multi-line ghost expansion still works'
  );
  assert.match(
    mainSrc,
    /if\s*\(displayMode === 'compact' && compactFullOverlayOpen\)/,
    'ensureHostDocked must guard compact-mode full/studio overlays against falling through into flow/aux docking'
  );
  assert.match(
    mainSrc,
    /const hasManagedAuxLayout = Boolean\(/,
    'syncAuxHostCoexistence must avoid thrashing host layout styles in compact mode when no aux nodes are plugin-managed'
  );
  assert.match(
    mainSrc,
    /const nextSid = String\(navBtn\.getAttribute\?\.\('data-session-id'\) \|\| navBtn\.getAttribute\?\.\('data-cascade-id'\) \|\| ''\)\.trim\(\)/,
    'onDocClick must check data-cascade-id and release studio/inert state even when sidebar row lacks data-session-id'
  );
});

test('Real Chromium E2E: main chat composer never collapses below 1 line height or overlaps footer, while preserving multi-line grow, inline min-height override, and non-composer inline editors', { timeout: 60000 }, async (t) => {
  const browser = findBrowserExecutable().path;
  if (!browser) {
    t.skip('No local Chromium/Edge executable available');
    return;
  }

  const mainSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'main.js'), 'utf8');
  const cssMatch = mainSrc.match(/(\.surface-composer \[data-lexical-editor="true"\],\.surface-composer-card \[data-lexical-editor="true"\],\[data-testid="agent-input-box"\] \[data-lexical-editor="true"\]\{[^}]+\})/);
  const pEmptyMatch = mainSrc.match(/(\.surface-composer \[data-lexical-editor="true"\] > p:only-child:empty::before[^{]+\{[^}]+\})/);
  assert.ok(cssMatch, 'Expected broadened composer min-height CSS rule in src/renderer/main.js');
  assert.ok(pEmptyMatch, 'Expected empty paragraph :before height rule in src/renderer/main.js');
  const guardRuleCss = cssMatch[1] + '\n' + pEmptyMatch[1].replace(/\\\\200B/g, '\\200B');

  const html = `<!doctype html><html><head><style>
    :root { --spacing: 0.25rem; }
    *, *::before, *::after { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, sans-serif; font-size: 14px; }
    .relative { position: relative; }
    .absolute { position: absolute; }
    .flex { display: flex; }
    .flex-col { flex-direction: column; }
    .w-full { width: 100%; }
    .p-px { padding: 1px; }
    .p-1 { padding: calc(var(--spacing) * 1); }
    .p-2 { padding: calc(var(--spacing) * 2); }
    .left-2 { left: calc(var(--spacing) * 2); }
    .right-2 { right: calc(var(--spacing) * 2); }
    .top-2 { top: calc(var(--spacing) * 2); }
    .leading-6 { --tw-leading: calc(var(--spacing) * 6); line-height: calc(var(--spacing) * 6); }
    .max-h-300 { max-height: 300px; }
    .overflow-y-auto { overflow-y: auto; }
    .agy-composer-footer { height: 32px; display: flex; align-items: center; }
    p { margin: 0; }
    ${guardRuleCss}
  </style></head><body>
    <div style="width:720px;padding:16px;">
      <div class="surface-composer relative flex flex-col p-px">
        <div class="surface-composer-card relative flex flex-col p-1">
          <div class="relative w-full">
            <div class="relative w-full">
              <div id="ed-main" contenteditable="true" data-lexical-editor="true"
                   class="max-h-300 overflow-y-auto leading-6 p-2"><p><br data-lexical-managed-linebreak="true"></p></div>
              <p id="ph-main" data-lexical-placeholder="true"
                 class="absolute left-2 right-2 top-2 leading-6">输入任何问题，输入 @ 提及，输入 / 执行操作</p>
            </div>
          </div>
          <div id="ft-main" class="agy-composer-footer">+ Gemini Neon</div>
        </div>
      </div>

      <!-- Nested wrapper without direct-child .surface-composer-card (must STILL stay protected) -->
      <div data-testid="agent-input-box" style="margin-top:24px;">
        <div class="extra-host-wrapper">
          <div id="ed-nested" contenteditable="true" data-lexical-editor="true"
               class="max-h-300 overflow-y-auto leading-6 p-2"><p></p></div>
        </div>
      </div>

      <!-- Compact inline editor outside .surface-composer (must NOT be forced to 40px) -->
      <div class="inline-popover-editor" style="margin-top:24px;">
        <div id="ed-inline" contenteditable="true" data-lexical-editor="true"
             style="padding: 4px 8px; line-height: 18px; min-height: 0;"><p></p></div>
      </div>
    </div>
  </body></html>`;

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-composer-col-'));
  t.after(() => { try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { } });

  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());

  const port = server.address().port;
  const chromeEnv = { ...process.env };
  if (process.platform === 'win32' && process.env.HOMEDRIVE && process.env.HOMEPATH) {
    const sysHome = `${process.env.HOMEDRIVE}${process.env.HOMEPATH}`;
    chromeEnv.USERPROFILE = sysHome;
    chromeEnv.HOME = sysHome;
  }
  const child = spawn(browser, [
    '--headless=new', '--disable-gpu', '--no-sandbox',
    '--remote-debugging-port=0', `--user-data-dir=${userDataDir}`,
    '--window-size=1280,800', 'about:blank'
  ], { stdio: ['ignore', 'ignore', 'pipe'], env: chromeEnv, windowsHide: true });
  t.after(() => { try { child.kill(); } catch { } });

  let wsUrl = '';
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('CDP startup timeout')), 12000);
    child.stderr.on('data', (chunk) => {
      const m = String(chunk).match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) { wsUrl = m[1]; clearTimeout(timer); resolve(); }
    });
  });

  const debugPort = Number(wsUrl.match(/:(\d+)\//)[1]);
  const targets = await new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${debugPort}/json`, (res) => {
      let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve(JSON.parse(d)));
    }).on('error', reject);
  });
  const cdp = new CdpClient(targets.find((x) => x.type === 'page').webSocketDebuggerUrl);
  await cdp.connect();
  t.after(() => cdp.close());
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/` });
  await new Promise((r) => setTimeout(r, 400));

  const r = await cdp.send('Runtime.evaluate', {
    returnByValue: true,
    expression: `(() => {
      const ed = document.getElementById('ed-main');
      const ph = document.getElementById('ph-main');
      const ft = document.getElementById('ft-main');
      const inlineEd = document.getElementById('ed-inline');
      const snap = () => {
        const er = ed.getBoundingClientRect();
        const pr = ph.getBoundingClientRect();
        const fr = ft.getBoundingClientRect();
        return { edH: Math.round(er.height), phBot: Math.round(pr.bottom), ftTop: Math.round(fr.top), overlap: pr.bottom > fr.top };
      };
      const sNormal = snap();
      ed.innerHTML = '<p></p>'; // broken empty paragraph missing <br>
      const sCollapsedDom = snap();
      ed.innerHTML = '<p>line1</p><p>line2</p><p>line3</p>';
      const sMultiline = snap();
      ed.innerHTML = '<p></p>';
      ed.style.minHeight = '96px';
      const sInlineExpanded = snap();
      ed.style.removeProperty('min-height');
      const sAfterRestore = snap();
      const inlineH = Math.round(inlineEd.getBoundingClientRect().height);
      const nestedH = Math.round(document.getElementById('ed-nested').getBoundingClientRect().height);
      const emptyDivCollapsed = (() => {
        ed.innerHTML = '';
        return Math.round(ed.getBoundingClientRect().height);
      })();
      return { sNormal, sCollapsedDom, sMultiline, sInlineExpanded, sAfterRestore, inlineH, nestedH, emptyDivCollapsed };
    })()`
  });
  assert.ok(!r.exceptionDetails, `Unexpected browser exception: ${JSON.stringify(r.exceptionDetails)}`);
  const res = r.result.value;
  assert.equal(res.sNormal.edH, 40, 'Healthy 1-line composer height must remain exactly 40px');
  assert.equal(res.sNormal.overlap, false, 'Healthy composer must not overlap footer');
  assert.equal(res.sCollapsedDom.edH, 40, 'Empty <p></p> missing <br> must NOT collapse below 40px');
  assert.equal(res.sCollapsedDom.overlap, false, 'Placeholder must NOT overlap footer when <br> is missing');
  assert.equal(res.sMultiline.edH, 88, '3-line composer must auto-grow to 88px (3*24 + 16)');
  assert.equal(res.sInlineExpanded.edH, 96, 'Inline min-height from ghost suggestion must override CSS floor cleanly');
  assert.equal(res.sAfterRestore.edH, 40, 'Removing inline min-height must safely fall back to 40px floor');
  assert.equal(res.sAfterRestore.overlap, false, 'No overlap after restoring inline min-height');
  assert.equal(res.inlineH, 8, 'Non-composer compact inline editor must NOT be forced to 40px');
  assert.equal(res.nestedH, 40, 'Nested wrapper composer without direct-child .surface-composer-card must stay 40px');
  assert.equal(res.emptyDivCollapsed, 40, 'Completely empty editor div must still stay >= 40px');
});

test('Real Chromium Full-Bundle E2E: exact 8-step repro sequence (Full -> Compact -> Overview -> Studio -> Side Panel -> Conv Switch without data-session-id -> Return -> Side Panel Collapse) keeps studio overlay intact, releases inert immediately, and prevents composer vertical collapse', { timeout: 60000 }, async (t) => {
  const browser = findBrowserExecutable().path;
  if (!browser) {
    t.skip('No local Chromium/Edge executable available');
    return;
  }

  const coreCode = fs.readFileSync(path.join(ROOT, 'lib', 'meter-core.js'), 'utf8');
  const bundleCode = fs.readFileSync(path.join(ROOT, 'lib', 'meter-renderer.js'), 'utf8');
  const CID1 = '11111111-1111-1111-1111-111111111111';
  const CID2 = '22222222-2222-2222-2222-222222222222';

  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    :root { --spacing: 0.25rem; }
    *, *::before, *::after { box-sizing: border-box; }
    html { margin: 0; padding: 0; width: 1440px; height: 900px; overflow: hidden; }
    body { margin: 0; padding: 0; width: 1440px; height: 900px; overflow: hidden; background: #18181b; color: #f4f4f5; font-family: system-ui, sans-serif; font-size: 14px; }
    .flex { display: flex; }
    .flex-col { flex-direction: column; }
    .flex-1 { flex: 1 1 0%; }
    .relative { position: relative; }
    .absolute { position: absolute; }
    .w-full { width: 100%; }
    .h-full { height: 100%; }
    .min-w-0 { min-width: 0; }
    .min-h-0 { min-height: 0; }
    .shrink-0 { flex-shrink: 0; }
    .p-px { padding: 1px; }
    .p-1 { padding: calc(var(--spacing) * 1); }
    .p-2 { padding: calc(var(--spacing) * 2); }
    .left-2 { left: calc(var(--spacing) * 2); }
    .right-2 { right: calc(var(--spacing) * 2); }
    .top-2 { top: calc(var(--spacing) * 2); }
    .leading-6 { --tw-leading: calc(var(--spacing) * 6); line-height: calc(var(--spacing) * 6); }
    .max-h-300 { max-height: 300px; }
    .overflow-y-auto { overflow-y: auto; }
    p { margin: 0; }
  </style></head><body data-agy-theme="dark" class="dark">
    <div id="app" class="flex w-full h-full">
      <nav data-testid="sidebar" style="width:220px;height:100%;flex-shrink:0;">
        <div id="row-1" data-testid="conversation-row-sidebar" aria-current="page">Conv 1</div>
        <div id="row-2" data-testid="conversation-row-sidebar">Conv 2</div>
      </nav>
      <div class="agy-sheet relative flex-1 flex min-w-0 min-h-0 h-full">
        <div data-testid="aux-pane-split" data-split-root="true" data-split-three-layer-slide="true" class="relative flex w-full h-full">
          <div id="left-slot" class="flex flex-1 min-w-0 h-full">
            <div class="flex-1 flex flex-col min-w-0 h-full">
              <div class="@container/titlebar flex items-center justify-between shrink-0" data-testid="conversation-header" style="height:44px;padding:0 12px;">
                <div id="conv-title" data-testid="breadcrumb-segment">Conv 1</div>
                <div data-testid="pane-titlebar-toolbar" class="flex shrink-0">
                  <button id="btn-overview" data-testid="toggle-overview-panel" data-overview-panel-toggle="">Overview</button>
                  <button id="btn-side" data-testid="toggle-aux-sidebar">Side</button>
                </div>
              </div>
              <div data-testid="overview-panel-host" class="relative flex flex-1 w-full min-h-0 min-w-0">
                <div class="flex-1 min-w-0 h-full">
                  <div id="conv-view" data-testid="conversation-view" data-focused="true" data-cascade-id="${CID1}" class="relative flex flex-col w-full h-full min-h-0">
                    <div id="conv-messages" data-testid="autoscroll-viewport" class="flex-1 min-h-0 overflow-y-auto">
                      <div style="height:1000px">Messages</div>
                    </div>
                    <div class="relative w-full shrink-0 flex flex-col min-h-0" style="padding:0 16px 16px;">
                      <div data-testid="agent-input-box" class="flex flex-col w-full shrink-0">
                        <div id="antigravity.agentSidePanelInputBox" class="surface-composer relative flex flex-col p-px">
                          <div class="surface-composer-card relative flex flex-col p-1">
                            <div class="relative w-full">
                              <div id="ed" contenteditable="true" data-lexical-editor="true"
                                   class="max-h-300 overflow-y-auto leading-6 p-2"><p><br data-lexical-managed-linebreak="true"></p></div>
                              <p id="ph" data-lexical-placeholder="true"
                                 class="absolute left-2 right-2 top-2 leading-6">输入任何问题，输入 @ 提及，输入 / 执行操作</p>
                            </div>
                            <div id="ft" class="agy-composer-footer flex w-full" style="height:32px;align-items:center;">
                              <button data-testid="model-selector-trigger">Gemini Neon</button>
                              <button data-testid="send-button">Send</button>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
                <div id="ov-sibling" data-testid="overview-panel-host-sibling" style="width:320px;flex-shrink:0;display:none;">
                  <div data-testid="overview-panel" class="flex flex-col w-full h-full">
                    <div data-testid="overview-panel-host-header">概览</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div id="side-slot" style="width:0px;display:none;flex-shrink:0;" data-side-panel-open="false">
            <div data-aux-pane-focus-scope="true" style="display:flex;flex-direction:column;width:100%;height:100%;">
              <div data-side-panel-strip="true" style="height:38px;">Strip</div>
              <div data-side-panel-body="true" style="flex:1;">Side Content</div>
            </div>
          </div>
        </div>
      </div>
    </div>
    <script>
      window.__APP_CONFIG__ = { csrfToken: 'track2-test' };
      window.contextMeterAPI = {
        getRuntimeInfo: async () => ({ ok: true, backendVersion: '1.0.97', backendSource: 'electron-ipc' }),
        getSettings: async () => ({
          displayMode: 'full',
          topbarUsageStyle: 'capsule',
          sessionFourViewsEnabled: true,
          showComposerQuotaSummary: true,
          displayModePresets: {
            full: { sessionFourViews: true, composerStatusBar: true, topbarUsage: true },
            compact: { sessionFourViews: true, composerStatusBar: true }
          },
          uiPreferences: {
            displayMode: 'full',
            topbarUsageStyle: 'capsule',
            sessionFourViewsEnabled: true,
            showComposerQuotaSummary: true,
            displayModePresets: {
              full: { sessionFourViews: true, composerStatusBar: true, topbarUsage: true },
              compact: { sessionFourViews: true, composerStatusBar: true }
            }
          }
        }),
        saveSettings: async () => ({ ok: true }),
        scan: async () => ({ ok: true, data: { latest: { actual: 100000, budget: 512000, model: 'Gemini' } } }),
        getSessionTimeline: async () => ({ ok: true, data: {} }),
        getTokenHistory: async () => ({ ok: true, loading: false, summary: {}, dailyMap: {}, dailyModelMap: {} }),
        getQuota: async () => ({ ok: true, snapshot: null })
      };
    </script>
    <script src="/meter-core.js"></script>
    <script src="/meter-renderer.js"></script>
  </body></html>`;

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-col-full-'));
  t.after(() => { try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { } });

  const srv = http.createServer((req, res) => {
    if (req.url === '/meter-core.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(coreCode);
      return;
    }
    if (req.url === '/meter-renderer.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(bundleCode);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  t.after(() => srv.close());

  const port = srv.address().port;
  const chromeEnv = { ...process.env };
  if (process.platform === 'win32' && process.env.HOMEDRIVE && process.env.HOMEPATH) {
    const sysHome = `${process.env.HOMEDRIVE}${process.env.HOMEPATH}`;
    chromeEnv.USERPROFILE = sysHome;
    chromeEnv.HOME = sysHome;
  }
  const proc = spawn(browser, [
    '--headless=new', '--disable-gpu', '--no-sandbox',
    '--remote-debugging-port=0', `--user-data-dir=${userDataDir}`,
    '--window-size=1440,900', 'about:blank'
  ], { stdio: ['ignore', 'ignore', 'pipe'], env: chromeEnv, windowsHide: true });
  t.after(() => { try { proc.kill(); } catch { } });

  let wsEndpoint = '';
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('CDP startup timeout')), 12000);
    let buf = '';
    proc.stderr.on('data', (c) => {
      buf += c.toString('utf8');
      const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) { clearTimeout(timer); wsEndpoint = m[1]; resolve(); }
    });
  });

  const targets = await (await fetch(wsEndpoint.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '/json/list'))).json();
  const cdp = new CdpClient((targets.find((x) => x.type === 'page') || targets[0]).webSocketDebuggerUrl);
  await cdp.connect();
  t.after(() => cdp.close());
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/c/${CID1}` });

  const evalJs = async (expression) => {
    const res = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (res?.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
    return res?.result?.value;
  };

  const result = await evalJs(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const start = Date.now();
    while (!window.__AGContextMeter && Date.now() - start < 5000) await sleep(50);
    if (!window.__AGContextMeter) throw new Error('Renderer did not expose __AGContextMeter');
    window.__AGContextMeter.setSessionFourViewsEnabled(true, { persist: false });
    window.__AGContextMeter.setDisplayModePreset('full', 'sessionFourViews', true, { persist: false });
    window.__AGContextMeter.setDisplayModePreset('compact', 'sessionFourViews', true, { persist: false });
    await sleep(200);

    const ovSib = document.getElementById('ov-sibling');
    const sideSlot = document.getElementById('side-slot');
    const cv = document.getElementById('conv-view');
    const ed = document.getElementById('ed');
    const ph = document.getElementById('ph');
    const ft = document.getElementById('ft');
    const snap = () => {
      const host = document.getElementById('ag-context-meter');
      const hr = host ? host.getBoundingClientRect() : { width: 0, height: 0 };
      const er = ed.getBoundingClientRect();
      const pr = ph.getBoundingClientRect();
      const fr = ft.getBoundingClientRect();
      return {
        edH: Math.round(er.height),
        overlap: pr.bottom > fr.top,
        cvHidden: cv.getAttribute('data-om-session-chat-hidden'),
        cvInert: cv.hasAttribute('inert'),
        hostHidden: host?.hidden ?? true,
        hostHoverCarrier: host?.getAttribute('data-compact-hover-carrier'),
        hostDock: host?.getAttribute('data-dock'),
        hostStudio: host?.getAttribute('data-studio-stage-overlay'),
        hostW: Math.round(hr.width),
        hostH: Math.round(hr.height)
      };
    };

    // Step 1: Switch to compact mode with overview open
    ovSib.style.display = 'flex';
    window.__AGContextMeter.setDisplayMode('compact', { persist: false });
    await sleep(150);

    // Step 2: Toggle overview off, then click Full Workbench (studio)
    ovSib.style.display = 'none';
    await sleep(100);
    window.__AGContextMeter.switchSessionViewTab('studio');
    await sleep(180);
    const sStudio = snap();

    // Step 3: Toggle overview and open Side Panel while in Studio (was blank gray in f_16_08s!)
    ovSib.style.display = 'flex'; await sleep(80);
    ovSib.style.display = 'none'; await sleep(80);
    sideSlot.style.display = 'flex';
    sideSlot.style.width = '480px';
    sideSlot.setAttribute('data-side-panel-open', 'true');
    window.dispatchEvent(new Event('resize'));
    await sleep(250);
    const sSideOpenInStudio = snap();

    // Step 4: Click Conv 2 sidebar row (WITHOUT data-session-id!) -> must release inert/hidden immediately
    document.getElementById('row-2').click();
    const sImmediatelyAfterRowClick = snap();
    history.pushState({}, '', '/c/${CID2}');
    cv.setAttribute('data-cascade-id', '${CID2}');
    sideSlot.style.display = 'none';
    sideSlot.style.width = '0px';
    sideSlot.setAttribute('data-side-panel-open', 'false');
    // Simulate empty paragraph losing <br> on route switch
    ed.innerHTML = '<p></p>';
    await sleep(220);
    const sConv2 = snap();

    // Step 5: Return to Conv 1 with Side Panel open, then collapse Side Panel & show Overview
    document.getElementById('row-1').removeAttribute('aria-current');
    document.getElementById('row-2').setAttribute('aria-current', 'page');
    document.getElementById('row-1').click();
    history.pushState({}, '', '/c/${CID1}');
    cv.setAttribute('data-cascade-id', '${CID1}');
    sideSlot.style.display = 'flex';
    sideSlot.style.width = '480px';
    sideSlot.setAttribute('data-side-panel-open', 'true');
    await sleep(180);
    sideSlot.style.display = 'none';
    sideSlot.style.width = '0px';
    sideSlot.setAttribute('data-side-panel-open', 'false');
    ovSib.style.display = 'flex';
    window.dispatchEvent(new Event('resize'));
    ed.innerHTML = '<p></p>';
    await sleep(220);
    const sAfterSideCollapse = snap();

    return { sStudio, sSideOpenInStudio, sImmediatelyAfterRowClick, sConv2, sAfterSideCollapse };
  })()`);

  assert.equal(result.sStudio.hostDock, 'page', 'Studio tab in compact mode must dock host as page overlay');
  assert.equal(result.sStudio.hostStudio, 'true');
  assert.equal(result.sSideOpenInStudio.hostDock, 'page', 'Opening side panel while in compact studio must NOT rip host out of page dock');
  assert.equal(result.sSideOpenInStudio.hostStudio, 'true', 'Opening side panel while in compact studio must keep studio stage overlay active');
  assert.equal(result.sSideOpenInStudio.hostHidden, false, 'Studio overlay must remain visible (no blank gray middle screen)');
  assert.ok(result.sSideOpenInStudio.hostW > 300 && result.sSideOpenInStudio.hostH > 300, `Studio overlay must retain non-zero stage size, got ${result.sSideOpenInStudio.hostW}x${result.sSideOpenInStudio.hostH}`);

  assert.equal(result.sImmediatelyAfterRowClick.cvInert, false, 'Clicking non-active sidebar row without data-session-id must immediately release inert');
  assert.equal(result.sImmediatelyAfterRowClick.cvHidden, null, 'Clicking non-active sidebar row must immediately release data-om-session-chat-hidden');

  assert.equal(result.sConv2.edH, 40, 'Conv 2 composer must stay 40px after switch even if empty <p> lost <br>');
  assert.equal(result.sConv2.overlap, false, 'Conv 2 placeholder must never overlap footer');
  assert.equal(result.sConv2.hostStudio, null, 'Exiting studio back to compact mode must clear data-studio-stage-overlay');
  assert.equal(result.sConv2.hostW, 0, 'Exiting studio back to compact mode must leave 0px overlay footprint over conversation');
  assert.equal(result.sAfterSideCollapse.edH, 40, 'Conv 1 composer must stay 40px after side-panel collapse');
  assert.equal(result.sAfterSideCollapse.overlap, false, 'Conv 1 placeholder must never overlap footer after side-panel collapse');
  assert.equal(result.sAfterSideCollapse.cvInert, false);
  assert.equal(result.sAfterSideCollapse.cvHidden, null);
});

