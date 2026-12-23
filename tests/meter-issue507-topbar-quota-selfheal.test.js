'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const CORE_PATH = path.join(ROOT, 'lib', 'meter-core.js');
const BUNDLE_PATH = path.join(ROOT, 'lib', 'meter-renderer.js');

function findBrowserExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ];
  return candidates.find((p) => p && fs.existsSync(p)) || null;
}

class MiniCdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      let msg;
      try { msg = JSON.parse(String(ev.data || '')); } catch { return; }
      if (msg.id && this.pending.has(msg.id)) {
        const entry = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) entry.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else entry.resolve(msg.result);
      }
    });
  }

  async send(method, params = {}) {
    await this.ready;
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, 25000);
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); }
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true
    });
    if (res?.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Runtime.evaluate exception');
    }
    return res?.result?.value;
  }

  close() {
    try { this.ws.close(); } catch { }
  }
}

test('1. Static contract (#507): topbar quota strip self-heal, visibility anchor filter, fullpage restore & anti-storm guard', () => {
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'main.js'), 'utf8');
  const bundleSrc = fs.readFileSync(BUNDLE_PATH, 'utf8');

  assert.match(mainSrc, /function ensureTopbarUsageStripMounted\s*\(/, 'main.js must define ensureTopbarUsageStripMounted');
  assert.match(mainSrc, /function isTopbarAnchorNodeVisible\s*\(/, 'main.js must define isTopbarAnchorNodeVisible');
  assert.match(bundleSrc, /function ensureTopbarUsageStripMounted\s*\(/, 'lib/meter-renderer.js must include ensureTopbarUsageStripMounted');
  assert.match(bundleSrc, /function isTopbarAnchorNodeVisible\s*\(/, 'lib/meter-renderer.js must include isTopbarAnchorNodeVisible');

  const flushIdx = mainSrc.indexOf('function flushHostDomMutationCheck()');
  const flushEndIdx = mainSrc.indexOf('function scheduleHostDomMutationFlush(', flushIdx);
  assert.ok(flushIdx > 0 && flushEndIdx > flushIdx, 'flushHostDomMutationCheck must be located');
  const flushBody = mainSrc.slice(flushIdx, flushEndIdx);
  const fastBranchEnd = flushBody.indexOf('return;\n    }');
  assert.ok(fastBranchEnd > 0, '!layoutSigChanged fast branch must be located');
  const fastBranch = flushBody.slice(0, fastBranchEnd);
  const slowBranch = flushBody.slice(fastBranchEnd);
  assert.match(fastBranch, /ensureTopbarUsageStripMounted\s*\(/, '!layoutSigChanged fast branch must self-heal topbar quota strip');
  assert.match(slowBranch, /ensureTopbarUsageStripMounted\s*\(/, 'slow branch must self-heal topbar quota strip');

  assert.match(mainSrc, /skipTopbarSync:\s*true/, 'classic topbar renderQuotaBoard call must pass skipTopbarSync: true to prevent recursion');
  assert.match(mainSrc, /inSyncAuxQuickSwitchAndMorphToolbar/, 'syncAuxQuickSwitchAndMorphToolbar must have a re-entrancy guard');
  assert.match(mainSrc, /allowAppendFallback:\s*true/, 'pane-titlebar-toolbar container fallback must be supported when native buttons hydrate late');
});

test('2. Real Chromium E2E (#507 built lib/meter-renderer.js): delayed header mount, React toolbar rebuild, hidden-header cache bypass, fullpage toggle, classic mode & async quota update without observer storm', { timeout: 90000 }, async (t) => {
  const browser = findBrowserExecutable();
  if (!browser) {
    t.skip('No local Chrome/Edge executable found');
    return;
  }

  const coreCode = fs.readFileSync(CORE_PATH, 'utf8');
  const bundleCode = fs.readFileSync(BUNDLE_PATH, 'utf8');
  const cid = '50705070-5070-4070-8070-507050705070';

  const html = `<!doctype html>
<html class="dark" data-theme="dark">
<head><meta charset="utf-8"><style>
  html,body{margin:0;padding:0;width:100vw;height:100vh;overflow:hidden;background:#1e1f24;color:#ececef;font-family:sans-serif}
  .agy-shell{display:flex;width:100vw;height:100vh}
  aside{width:220px;height:100%;background:#18191e;border-right:1px solid #2b2d34;padding:12px;box-sizing:border-box}
  .main-col{flex:1;display:flex;flex-direction:column;position:relative;min-width:0}
  .header-slot{width:100%;flex:0 0 auto}
  .titlebar{height:42px;display:flex;align-items:center;justify-content:space-between;padding:0 16px;border-bottom:1px solid #2b2d34;box-sizing:border-box}
  .toolbar{display:inline-flex;align-items:center;gap:6px}
  [data-testid="conversation-view"]{flex:1;position:relative;overflow:auto}
</style></head>
<body>
  <div class="agy-shell">
    <aside data-testid="left-sidebar">
      <nav role="navigation"><button data-testid="new-conversation-button">New</button></nav>
      <div class="left-nav-item active" data-session-id="${cid}">Issue 507 E2E</div>
    </aside>
    <div class="main-col" id="main-col">
      <!-- Deliberately start WITHOUT a conversation header to simulate delayed hydration -->
      <div class="header-slot" id="header-slot-1"></div>
      <div data-testid="conversation-view" data-focused="true" data-cascade-id="${cid}">
        <div data-testid="autoscroll-viewport" style="padding:16px">Messages</div>
      </div>
    </div>
  </div>
  <script>
    history.replaceState(null, '', '/c/${cid}');
    window.__APP_CONFIG__ = { csrfToken: 'test-507' };
    window.__QUOTA_PAYLOAD = { ok: true, snapshot: null };
    window.__AGContextMeterSettings = {
      topbarUsageStyle: 'capsule',
      uiPreferences: { displayMode: 'full', panelDockMode: 'popover', topbarUsageStyle: 'capsule' }
    };
    window.contextMeterAPI = {
      getRuntimeInfo: async () => ({ ok: true, backendVersion: '1.1.12', backendSource: 'live-http' }),
      getSettings: async () => window.__AGContextMeterSettings,
      saveSettings: async () => ({ ok: true }),
      scan: async (id) => ({
        ok: true,
        data: {
          scannedAt: Date.now(),
          conversation: id || '${cid}',
          latest: { actual: 42000, budget: 200000, limit: 200000, model: 'gemini-3.1-pro-high', isStreaming: false },
          session: { id: id || '${cid}', cascadeId: id || '${cid}', title: 'Issue 507 E2E', userMessages: 3, assistantMessages: 3 }
        }
      }),
      getTimeline: async () => ({ ok: true, data: { cascadeId: '${cid}', turns: [], requests: [] } }),
      getSessionTimeline: async () => ({ ok: true, data: { cascadeId: '${cid}', turns: [], requests: [] } }),
      getTokenHistory: async () => ({ ok: true, loading: false, summary: { grandTotalTokens: 125000, todayTokens: 12000 }, dailyMap: {}, dailyModelMap: {} }),
      getQuota: async () => window.__QUOTA_PAYLOAD,
      getHostThemeConfig: async () => ({ ok: true, mode: 'dark', accentDark: '#3274f6', accentLight: '#2563eb' })
    };
  </script>
  <script src="/meter-core.js"></script>
  <script src="/meter-renderer.js"></script>
</body></html>`;

  const srv = http.createServer((req, res) => {
    if (req.url === '/meter-core.js') { res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' }); res.end(coreCode); return; }
    if (req.url === '/meter-renderer.js') { res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' }); res.end(bundleCode); return; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(html);
  });
  await new Promise((resolve, reject) => { srv.once('error', reject); srv.listen(0, '127.0.0.1', resolve); });
  const port = srv.address().port;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-507-topbar-e2e-'));
  const child = spawn(browser, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--disable-background-timer-throttling', '--window-size=1440,860',
    '--remote-debugging-port=0', `--user-data-dir=${userDataDir}`, `http://127.0.0.1:${port}/`
  ], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });

  let wsUrl = '';
  await new Promise((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => reject(new Error('Chromium DevTools endpoint timeout')), 15000);
    child.stderr.on('data', (chunk) => {
      buf += chunk.toString();
      const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) { clearTimeout(timer); wsUrl = m[1]; resolve(); }
    });
  });

  const devPort = new URL(wsUrl).port;
  const list = await (await fetch(`http://127.0.0.1:${devPort}/json/list`)).json();
  const target = list.find((item) => item.type === 'page') || list[0];
  const cdp = new MiniCdpClient(target.webSocketDebuggerUrl);
  await cdp.send('Page.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 860, deviceScaleFactor: 1, mobile: false });
  await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/` });

  t.after(async () => {
    cdp.close();
    try { child.kill('SIGKILL'); } catch { }
    srv.close();
    if (typeof srv.closeAllConnections === 'function') srv.closeAllConnections();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  });

  const out = await cdp.eval(`(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    for (let i = 0; i < 60; i++) {
      if (window.__AGContextMeter) break;
      await wait(100);
    }
    window.__AGContextMeter.setDisplayMode?.('full', { persist: false });
    await wait(250);

    const inspectCapsule = () => {
      const host = document.getElementById('ag-om-main-capsule-host');
      const rect = host?.getBoundingClientRect?.();
      const mtbRoot = host?.shadowRoot?.querySelector?.('[data-ag-mtb-toolbar]') || null;
      const quotaRing = host?.shadowRoot?.querySelector?.('#ag-v2-mtb-slot-ring-primary') || null;
      return {
        exists: Boolean(host),
        connected: Boolean(host?.isConnected),
        hidden: Boolean(host?.hidden),
        display: host ? getComputedStyle(host).display : '',
        mtbHidden: Boolean(mtbRoot?.hidden),
        width: rect ? Math.round(rect.width) : 0,
        height: rect ? Math.round(rect.height) : 0,
        parentId: host?.parentElement?.id || '',
        headerTag: host?.closest?.('[data-header-tag]')?.getAttribute?.('data-header-tag') || '',
        anchorKind: host?.getAttribute?.('data-anchor-kind') || '',
        quotaText: quotaRing?.textContent?.trim() || ''
      };
    };

    const inspectClassic = () => {
      const host = document.getElementById('ag-classic-topbar-strip-host');
      const rect = host?.getBoundingClientRect?.();
      const badgeQuota = host?.shadowRoot?.getElementById?.('badge-quota') || null;
      return {
        exists: Boolean(host),
        connected: Boolean(host?.isConnected),
        hidden: Boolean(host?.hidden),
        display: host ? getComputedStyle(host).display : '',
        width: rect ? Math.round(rect.width) : 0,
        height: rect ? Math.round(rect.height) : 0,
        badgeQuotaExists: Boolean(badgeQuota),
        headerTag: host?.closest?.('[data-header-tag]')?.getAttribute?.('data-header-tag') || ''
      };
    };

    // Scenario A: Delayed hydration with empty pane-titlebar-toolbar (no native buttons yet)
    const slot1 = document.getElementById('header-slot-1');
    const hdr1 = document.createElement('div');
    hdr1.className = 'titlebar @container/titlebar';
    hdr1.setAttribute('data-testid', 'conversation-header');
    hdr1.setAttribute('data-header-tag', 'hdr-1');
    hdr1.innerHTML = '<span data-testid="breadcrumb-segment">repo / delayed</span><div class="toolbar" id="tb-1" data-testid="pane-titlebar-toolbar"></div>';
    slot1.appendChild(hdr1);
    await wait(520);
    const scenA = inspectCapsule();

    // Scenario B: React rebuilds pane-titlebar-toolbar in-place (wiping mounted capsule) while layout signature stays unchanged
    const oldTb = document.getElementById('tb-1');
    oldTb.remove();
    const newTb = document.createElement('div');
    newTb.className = 'toolbar';
    newTb.id = 'tb-2';
    newTb.setAttribute('data-testid', 'pane-titlebar-toolbar');
    const ideBtn = document.createElement('button');
    ideBtn.type = 'button';
    ideBtn.textContent = 'Open IDE';
    newTb.appendChild(ideBtn);
    hdr1.appendChild(newTb);
    await wait(520);
    const scenB = inspectCapsule();

    // Verify anti-storm: no repeated childList thrashing over 450ms idle window
    let stormCount = 0;
    const stormObs = new MutationObserver((list) => { stormCount += list.length; });
    stormObs.observe(newTb, { childList: true });
    await wait(450);
    stormObs.disconnect();

    // Scenario C: Old header ancestor becomes display:none (React keep-alive cache) and new visible header mounts
    slot1.style.display = 'none';
    const slot2 = document.createElement('div');
    slot2.className = 'header-slot';
    slot2.id = 'header-slot-2';
    const hdr2 = document.createElement('div');
    hdr2.className = 'titlebar @container/titlebar';
    hdr2.setAttribute('data-testid', 'conversation-header');
    hdr2.setAttribute('data-header-tag', 'hdr-2');
    hdr2.innerHTML = '<span data-testid="breadcrumb-segment">repo / switched</span><div class="toolbar" id="tb-3" data-testid="pane-titlebar-toolbar"><button type="button">Open IDE</button></div>';
    slot2.appendChild(hdr2);
    slot1.parentElement.insertBefore(slot2, slot1.nextSibling);
    await wait(520);
    const scenC = inspectCapsule();

    // Scenario D: Enter standalone fullpage (data-om-fullpage-active="true"), then exit back to session ("false")
    const fakeFullPage = document.createElement('div');
    fakeFullPage.id = 'ag-profile-home-page';
    document.body.appendChild(fakeFullPage);
    document.documentElement.setAttribute('data-om-fullpage-active', 'true');
    // Trigger flushHostDomMutationCheck via DOM mutation and allow 300ms throttle window to flush
    const enterPoke = document.createElement('span');
    hdr2.appendChild(enterPoke);
    enterPoke.remove();
    await wait(520);
    const scenD_inFullpage = inspectCapsule();
    fakeFullPage.remove();
    document.documentElement.setAttribute('data-om-fullpage-active', 'false');
    // Simulate exiting standalone page via DOM mutation (without manual topbar call)
    const exitPoke = document.createElement('span');
    hdr2.appendChild(exitPoke);
    exitPoke.remove();
    await wait(520);
    const scenD_afterExit = inspectCapsule();

    // Scenario E: Switch to classic topbar style, rebuild toolbar, verify self-heal
    window.__AGContextMeter.setTopbarUsageStyle?.('classic', { persist: false });
    await wait(240);
    const tb3 = document.getElementById('tb-3');
    tb3.remove();
    const tb4 = document.createElement('div');
    tb4.className = 'toolbar';
    tb4.id = 'tb-4';
    tb4.setAttribute('data-testid', 'pane-titlebar-toolbar');
    const ideBtn4 = document.createElement('button');
    ideBtn4.type = 'button';
    ideBtn4.textContent = 'Open IDE';
    tb4.appendChild(ideBtn4);
    hdr2.appendChild(tb4);
    await wait(520);
    const scenE = inspectClassic();

    // Scenario F: Switch back to capsule, simulate async quota snapshot arriving while panel is closed
    window.__AGContextMeter.setTopbarUsageStyle?.('capsule', { persist: false });
    await wait(240);
    const resetAt = new Date(Date.now() + 3 * 3600 * 1000).toISOString();
    window.__QUOTA_PAYLOAD = {
      ok: true,
      fetchedAtMs: Date.now(),
      snapshot: {
        fetchedAtMs: Date.now(),
        pools: [{
          poolKey: 'gemini-pro',
          title: 'Gemini Pro',
          models: ['gemini-3.1-pro-high'],
          buckets: [
            { bucketId: '5h', windowKey: '5h', windowShort: '5h', remainingFraction: 0.78, resetTimeIso: resetAt },
            { bucketId: 'weekly', windowKey: 'weekly', windowShort: '7d', remainingFraction: 0.64, resetTimeIso: resetAt }
          ]
        }]
      }
    };
    await window.__AGContextMeter.refreshQuota?.({ silent: true });
    await wait(260);
    const scenF = inspectCapsule();

    return { scenA, scenB, stormCount, scenC, scenD_inFullpage, scenD_afterExit, scenE, scenF };
  })()`);

  // Scenario A
  assert.equal(out.scenA.connected, true, 'Scenario A: capsule must auto-mount when header hydrates late');
  assert.equal(out.scenA.hidden, false);
  assert.ok(out.scenA.width > 0 && out.scenA.height > 0, `Scenario A: capsule must be visible, got ${out.scenA.width}x${out.scenA.height}`);
  assert.equal(out.scenA.headerTag, 'hdr-1');

  // Scenario B
  assert.equal(out.scenB.connected, true, 'Scenario B: capsule must self-heal after React toolbar replacement');
  assert.equal(out.scenB.hidden, false);
  assert.equal(out.scenB.parentId, 'tb-2');
  assert.ok(out.scenB.width > 0 && out.scenB.height > 0);
  assert.equal(out.stormCount, 0, `Scenario B: idle toolbar must have 0 self-heal storm mutations, got ${out.stormCount}`);

  // Scenario C
  assert.equal(out.scenC.connected, true, 'Scenario C: capsule must migrate off display:none cached header to visible header');
  assert.equal(out.scenC.headerTag, 'hdr-2', `Scenario C: expected hdr-2, got ${out.scenC.headerTag}`);
  assert.equal(out.scenC.hidden, false);
  assert.ok(out.scenC.width > 0 && out.scenC.height > 0);

  // Scenario D
  assert.equal(out.scenD_inFullpage.hidden, true, 'Scenario D: capsule must hide during standalone fullpage');
  assert.equal(out.scenD_afterExit.connected, true, 'Scenario D: capsule must remain mounted after exiting fullpage');
  assert.equal(out.scenD_afterExit.hidden, false, 'Scenario D: capsule host hidden must restore to false after exiting fullpage');
  assert.equal(out.scenD_afterExit.mtbHidden, false, 'Scenario D: inner mtb toolbar hidden must restore to false after exiting fullpage');
  assert.ok(out.scenD_afterExit.width > 0 && out.scenD_afterExit.height > 0);

  // Scenario E
  assert.equal(out.scenE.connected, true, 'Scenario E: classic topbar strip must self-heal after toolbar replacement');
  assert.equal(out.scenE.hidden, false);
  assert.equal(out.scenE.badgeQuotaExists, true);
  assert.ok(out.scenE.width > 0 && out.scenE.height > 0);

  // Scenario F
  assert.equal(out.scenF.connected, true, 'Scenario F: capsule must remain mounted and visible after async quota snapshot update');
  assert.equal(out.scenF.hidden, false);
  assert.ok(out.scenF.width > 0 && out.scenF.height > 0);
});
