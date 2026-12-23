'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const http = require('node:http');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const FSP_PATH = path.join(ROOT, 'src', 'renderer', 'full-session-panel.js');
const MAIN_PATH = path.join(ROOT, 'src', 'renderer', 'main.js');
const COLORS_PATH = path.join(ROOT, 'src', 'renderer', 'colors.js');
const STYLES_PATH = path.join(ROOT, 'src', 'renderer', 'styles.css');
const TEMPLATE_PATH = path.join(ROOT, 'src', 'renderer', 'template.html');
const CORE_PATH = path.join(ROOT, 'lib', 'meter-core.js');
const I18N_PATH = path.join(ROOT, 'src', 'renderer', 'i18n.js');
const TRI_PATH = path.join(ROOT, 'src', 'renderer', 'theme-tri-switch.js');
const ZH_DICT_PATH = path.join(ROOT, 'src', 'i18n', 'zh-CN.json');

function loadFspModule() {
  const src = fs.readFileSync(FSP_PATH, 'utf8');
  const sandbox = {
    window: {},
    document: {},
    console,
    Math,
    Date,
    Number,
    String,
    Array,
    Object,
    Map,
    Set,
    JSON,
    parseInt,
    parseFloat,
    isFinite,
    isNaN,
    __AG_TR__: (k, zh, tw, en) => zh || en || ''
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(src, sandbox, { filename: 'full-session-panel.js' });
  return sandbox.__AGFullSessionPanel;
}

function findBrowserExecutable() {
  const cands = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  ].filter(Boolean);
  for (const p of cands) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

class MiniCdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = reject;
    });
    this.ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || 'CDP error'));
        else resolve(msg.result);
      }
    };
  }
  async send(method, params = {}) {
    await this.ready;
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true
    });
    if (res.exceptionDetails) {
      throw new Error(`${res.exceptionDetails.text}: ${JSON.stringify(res.exceptionDetails.exception)}`);
    }
    return res.result ? res.result.value : undefined;
  }
  close() {
    try { this.ws.close(); } catch { }
  }
}

function buildHeavy2614Payload() {
  const N = 2614;
  const nowMs = Date.now();
  const baseTs = nowMs - 7200000;
  let ctx = 26000;
  const calls = Array.from({ length: N }, (_, k) => {
    const i = k + 1;
    const compact = i % 380 === 0;
    if (compact) ctx = 42000;
    else ctx = Math.min(242000, ctx + 480 + (k % 7) * 140);
    const cr = Math.round(ctx * (compact ? 0.25 : 0.91));
    const cw = compact ? Math.round(ctx * 0.4) : (k % 45 === 0 ? 12000 : 1200);
    const fresh = Math.max(200, ctx - cr - cw);
    const out = 180 + (k % 9) * 110;
    const think = Math.round(out * 0.45);
    const ttft = +(0.5 + (k % 11) * 0.4 + (k % 97 === 0 ? 5.6 : 0)).toFixed(2);
    const streamSec = +(out / 85).toFixed(2);
    return {
      callId: `req-${i}`,
      stepIndex: i * 2,
      turnIndex: Math.floor(k / 39) + 1,
      timestamp: baseTs + i * 2400,
      model: k % 5 === 0 ? 'claude-sonnet-4-6' : 'gemini-3.1-pro-high',
      inputTokens: fresh + cw,
      cacheCreationInputTokens: cw,
      cacheReadTokens: cr,
      outputTokens: out,
      thinkingTokens: think,
      contextWindowTokens: ctx,
      ttftSec: ttft,
      streamingSec: streamSec,
      durationSec: +(ttft + streamSec + (k % 3 === 0 ? 0.9 : 0)).toFixed(2),
      streamingTps: +(out / Math.max(0.2, streamSec)).toFixed(1),
      status: k % 61 === 0 ? 'failed' : 'completed',
      agentRole: k % 11 === 0 ? 'subagent' : 'main',
      subagentRole: k % 11 === 0 ? ['explorer', 'architect', 'reviewer', 'tester'][k % 4] : null
    };
  });
  const turns = Array.from({ length: 68 }, (_, ti) => ({
    turnIndex: ti + 1,
    stepIndex: (ti + 1) * 78,
    userSummary: `Turn ${ti + 1}`,
    calls: calls.slice(ti * 39, (ti + 1) * 39)
  })).filter((t) => t.calls.length > 0);

  return {
    timeline: {
      cascadeId: 'e2e-workbench-2614r',
      sessionTitle: 'Workbench Perf E2E 2614R',
      turns,
      contextFromDb: {
        source: 'host_db',
        usedTokens: 184200,
        maxTokens: 256000,
        groups: [
          { key: 'system', label: 'System', tokens: 18200 },
          { key: 'tools', label: 'Tools', tokens: 26400 },
          { key: 'rules', label: 'Rules', tokens: 12100 },
          { key: 'skills', label: 'Skills', tokens: 19800 },
          { key: 'dialogue', label: 'Dialogue', tokens: 39200 },
          { key: 'toolResults', label: 'ToolResults', tokens: 34600 },
          { key: 'files', label: 'Files', tokens: 21500 },
          { key: 'thinking', label: 'Thinking', tokens: 12400 }
        ]
      },
      contextChangeEvents: Array.from({ length: 14 }, (_, k) => ({
        stepIndex: (k + 1) * 350,
        type: k % 3 === 0 ? 'compaction' : (k % 3 === 1 ? 'cache_break' : 'injection'),
        summary: `Event ${k + 1}`,
        deltaTokens: k % 3 === 0 ? -145000 : 12000,
        tokensSaved: k % 3 === 0 ? 145000 : 0
      })),
      fileActivities: Array.from({ length: 120 }, (_, k) => ({
        path: `src/mod${k % 8}/file${k}.js`,
        basename: `file${k}.js`,
        primaryKind: k % 4 === 0 ? 'write' : 'read',
        readCount: 2 + (k % 5),
        writeCount: k % 4 === 0 ? 3 : 0,
        totalCount: 3 + (k % 6),
        addedLines: k % 4 === 0 ? 45 + k : 0,
        removedLines: k % 4 === 0 ? 12 + (k % 15) : 0,
        lastStepIndex: (k + 1) * 40
      })),
      commandExecutions: Array.from({ length: 80 }, (_, k) => ({
        id: `cmd-${k + 1}`,
        stepIndex: (k + 1) * 60,
        program: k % 5 === 0 ? 'npm' : 'git',
        command: k % 5 === 0 ? 'npm test' : 'git status --short',
        exitCode: k % 13 === 0 ? 1 : 0,
        status: k % 13 === 0 ? 'failed' : 'completed',
        durationSec: +(0.3 + (k % 9) * 0.7).toFixed(2),
        timestamp: baseTs + k * 75000
      }))
    },
    ipcLatencyMs: 2.0,
    latest: { cascadeId: 'e2e-workbench-2614r', tokens: 184200, maxTokens: 256000, model: 'gemini-3.1-pro-high', isStreaming: false }
  };
}

async function launchFspBrowserFixture(t, viewport = { width: 1440, height: 860 }) {
  const browser = findBrowserExecutable();
  if (!browser) return null;

  const templateSrc = fs.readFileSync(TEMPLATE_PATH, 'utf8');
  const stylesSrc = fs.readFileSync(STYLES_PATH, 'utf8');
  const triSrc = fs.readFileSync(TRI_PATH, 'utf8');
  const zhDict = JSON.parse(fs.readFileSync(ZH_DICT_PATH, 'utf8'));
  const i18nSrc = fs.readFileSync(I18N_PATH, 'utf8')
    .replace('/* @INSERT_PANEL_LOCALES */ {}', JSON.stringify({ 'zh-CN': zhDict }));
  const coreSrc = fs.readFileSync(CORE_PATH, 'utf8');
  const fspSrc = fs.readFileSync(FSP_PATH, 'utf8');
  const fspHtml = templateSrc
    .slice(templateSrc.indexOf('<div id="fsp-root"'), templateSrc.indexOf('<!-- 设置与系统配置'))
    .replace(/<\/div>\s*$/, '');

  const server = http.createServer((req, res) => {
    const map = { '/core.js': coreSrc, '/i18n.js': i18nSrc, '/tri.js': triSrc, '/fsp.js': fspSrc };
    if (map[req.url]) {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(map[req.url]);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html data-theme="dark"><head><style>
      html,body{margin:0;padding:0;background:#111318;color:#f4f4f5;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
      body.th-light{background:#f3f4f7;color:#1c1d22}
      #host-wrap{width:${viewport.width}px;height:${viewport.height}px;overflow:auto;box-sizing:border-box}
    </style></head><body data-fixture="ready"><div id="host-wrap"></div>
    <script>window.__AG_TR__=(k,zh,tw,en)=>zh||en||'';window.__FSP_STYLES=${JSON.stringify(stylesSrc)};window.__FSP_HTML=${JSON.stringify(fspHtml)};</script>
    <script src="/core.js"></script><script src="/i18n.js"></script><script src="/tri.js"></script><script src="/fsp.js"></script></body></html>`);
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-wb-perf-e2e-'));
  const child = spawn(browser, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-timer-throttling',
    `--window-size=${viewport.width},${viewport.height}`,
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    `http://127.0.0.1:${port}/`
  ], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });

  let wsUrl = '';
  await new Promise((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => reject(new Error('Chromium DevTools endpoint timeout')), 15000);
    child.stderr.on('data', (chunk) => {
      buf += chunk.toString();
      const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        wsUrl = m[1];
        resolve();
      }
    });
  });

  const devPort = new URL(wsUrl).port;
  const list = await (await fetch(`http://127.0.0.1:${devPort}/json/list`)).json();
  const target = list.find((item) => item.type === 'page');
  assert.ok(target && target.webSocketDebuggerUrl, 'Expected Chromium page target');
  const cdp = new MiniCdpClient(target.webSocketDebuggerUrl);
  await cdp.send('Page.enable');
  for (let i = 0; i < 60; i++) {
    const ready = await cdp.eval('Boolean(window.__AGFullSessionPanel && window.__AGContextMeterCore)');
    if (ready) break;
    await new Promise((r) => setTimeout(r, 100));
  }

  t.after(async () => {
    cdp.close();
    try { child.kill('SIGKILL'); } catch { }
    server.close();
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  });

  return { cdp };
}

test('1. Overview default min-height invariants: monotonic non-increasing, hysteresis, unclipped thresholds & user drag overrides', () => {
  const fsp = loadFspModule();
  assert.equal(typeof fsp.computeOverviewRequiredMinH, 'function');
  assert.equal(typeof fsp.computeFullPanelLayout, 'function');

  // Monotonic non-increasing across 320..2600px
  let prev = Infinity;
  for (let w = 320; w <= 2600; w += 1) {
    const h = fsp.computeOverviewRequiredMinH(w);
    assert.ok(h <= prev, `minH must be monotonic non-increasing at width=${w}: ${h} > ${prev}`);
    assert.ok(h >= 254, `overview minH at width=${w} must be >= 254px to avoid KPI clipping, got ${h}`);
    prev = h;
  }

  // Wide / medium / narrow bounds avoid tier misfires (<262 on narrow avoids 4-row t-L, <290 on wide avoids t-XL)
  assert.equal(fsp.computeOverviewRequiredMinH(1440), 254);
  assert.equal(fsp.computeOverviewRequiredMinH(1440, { includePstrip: true }), 272);
  assert.equal(fsp.computeOverviewRequiredMinH(960), 258);
  assert.equal(fsp.computeOverviewRequiredMinH(420), 260);
  assert.ok(fsp.computeOverviewRequiredMinH(420) < 262, 'narrow default must stay below 262px to avoid jumping to 4-row t-L');

  // ±16px hysteresis around 1120px
  assert.equal(fsp.computeOverviewRequiredMinH(1130, { prevOvTwoRow: true }), 258);
  assert.equal(fsp.computeOverviewRequiredMinH(1110, { prevOvTwoRow: false }), 254);

  // User drag override (panCardH) in panorama mode is preserved; tiny stale drag values are clamped up to minH
  const panExpanded = fsp.computeFullPanelLayout({
    width: 1400,
    availHeight: 820,
    presetId: 'panorama',
    panCardH: { 'overview-kpi': 320 }
  });
  assert.equal(panExpanded.boxes['overview-kpi'].h, 320, 'panorama user drag height (320px) must be honored');

  const panClamped = fsp.computeFullPanelLayout({
    width: 1400,
    availHeight: 820,
    presetId: 'panorama',
    panCardH: { 'overview-kpi': 140 }
  });
  assert.equal(panClamped.boxes['overview-kpi'].h, 254, 'stale compressed height (140px) must clamp up to unclipped minH (254px)');

  // Grid24 user customH override preserved & empty-data layout safe
  const g24 = fsp.computeFullPanelLayout({
    width: 1200,
    availHeight: 760,
    presetId: 'triad',
    forceGrid: true,
    cardsCfg: [
      { id: 'overview-kpi', vis: true, span24: 24, hWeight: 0.62, customH: 336 },
      { id: 'request-cost', vis: true, span24: 14, hWeight: 2.5 },
      { id: 'trend-pulse', vis: true, span24: 10, hWeight: 2.5 }
    ],
    ledgerCounts: { req: 0, step: 0, ev: 0, src: 0, file: 0, cmd: 0 }
  });
  assert.equal(g24.boxes['overview-kpi'].h, 336, 'grid24 customH override must be honored');
  assert.ok(g24.boxes['trend-pulse'].h >= 290, 'adjacent cards must stay healthy when overview expands');
});

test('2. Architecture regression guards: single atomic theme commit, studio tab pre-geometry sync, cache & safe max loops', () => {
  const mainSrc = fs.readFileSync(MAIN_PATH, 'utf8');
  const fspSrc = fs.readFileSync(FSP_PATH, 'utf8');
  const colorsSrc = fs.readFileSync(COLORS_PATH, 'utf8');

  // Watchdog double-commit guard in runMenuThemeSceneTransition
  assert.match(mainSrc, /let atomicCommitted = false;/, 'runMenuThemeSceneTransition must guard single atomic commit');
  assert.match(mainSrc, /const commitOnce = \(\) => \{/, 'runMenuThemeSceneTransition must route watchdog and normal commit through commitOnce');

  // showPanel('context') recognizes mounted FullSessionPanel cache & defers theme/resume flush until AFTER panel is visible
  assert.match(mainSrc, /const hasPopulatedFsp = Boolean\(/, 'showPanel(context) must define hasPopulatedFsp check');
  assert.match(mainSrc, /fullSessionPanelCtrl\?\.getState\?\.\(\)\?\.mounted/, 'showPanel(context) must recognize mounted FSP controller for fast cache reuse');
  assert.match(mainSrc, /function cancelDeferredContextReopenRender\(\)/, 'main.js must cancel both timeout and rAF reopen flushes');
  assert.match(mainSrc, /render\(\{ skipSessionBody: activeContextTab === 'session' && !isContextSettingsView \}\)/, 'showPanel(context) must pass skipSessionBody to render() so deferredContextPanelRenderDirty does not bypass deferOffscreen/warm reuse');
  assert.match(mainSrc, /const hasScheduledReopenFlush = deferredContextReopenRenderRaf != null \|\| deferredContextReopenRenderTimer != null;/, 'studio tab / compact overlay must not double-render over showPanel scheduled incremental flush');
  assert.match(mainSrc, /fullSessionPanelCtrl\.resumeVisible\(/, 'showPanel(context) warm reuse must call resumeVisible() after panel unhides to flush hidden-period theme/geometry/deferred mounts');

  // switchSessionViewTab('studio') passes deferOffscreen + fromStudioTab
  assert.match(mainSrc, /showPanel\('context', \{ immediate: true, deferOffscreen: true, fromModeSwitch: true, fromStudioTab: true \}\)/, 'studio tab switch must enable progressive deferOffscreen mount');

  // Shared liveData & norm cache + rapid-burst coalescing (140ms human cadence) + resumeVisible in FSP
  assert.match(fspSrc, /__fspNormCache:\s*Object\.create\(null\)/, 'buildProtoLiveData must attach shared __fspNormCache');
  assert.match(fspSrc, /st\.themePerfStats\.pureResizeHits \+= 1/, 'paintCard must route unchanged-data geometry changes to pure resize');
  assert.match(fspSrc, /st\.themePerfStats\.coalescedCanvasDraws \+= 1/, 'refreshThemeOnly must coalesce rapid burst Canvas redraws');
  assert.match(fspSrc, /\(nowThemeTs - st\.lastVisibleThemeDrawAt\) < 140/, 'refreshThemeOnly burst window must cover 140ms human rapid-click cadence');
  assert.match(fspSrc, /function resumeVisible\(opts = \{\}\)/, 'FSP controller must expose resumeVisible() for warm-reopen catch-up');

  // Deduplicated class toggles in colors.js
  assert.match(colorsSrc, /c\.classList\.contains\('th-light'\) !== effLight/, 'syncFspRootToneClassesFast must skip no-op classList toggles');
});

test('3. Real Chromium E2E: unclipped overview-kpi across wide (1440), medium (960) & narrow (460) viewports, empty-to-heavy cache invalidation & drag override', { timeout: 90000 }, async (t) => {
  const fixture = await launchFspBrowserFixture(t, { width: 1440, height: 860 });
  if (!fixture) {
    t.skip('No local Chrome/Edge executable found');
    return;
  }
  const { cdp } = fixture;
  const payload = buildHeavy2614Payload();

  const res = await cdp.eval(`(async () => {
    const hostWrap = document.getElementById('host-wrap');
    const host = document.createElement('div');
    host.id = 'ag-test-host';
    host.setAttribute('data-theme', 'dark');
    host.setAttribute('data-dock', 'page');
    host.style.cssText = 'display:block;width:100%;min-height:100%;';
    hostWrap.appendChild(host);
    const shadow = host.attachShadow({ mode: 'open' });
    const styleEl = document.createElement('style');
    styleEl.textContent = window.__FSP_STYLES + '\\n:host,:host([data-dock="page"]){position:static!important;inset:auto!important;display:block!important;width:100%!important;height:auto!important;margin:0!important;}#panel{width:100%!important;max-width:none!important;height:auto!important;position:static!important;border:none!important;border-radius:0!important;box-shadow:none!important;}#fsp-root{width:100%;}';
    shadow.appendChild(styleEl);
    const panelEl = document.createElement('div');
    panelEl.id = 'panel';
    panelEl.setAttribute('data-dock', 'page');
    panelEl.innerHTML = window.__FSP_HTML;
    shadow.appendChild(panelEl);

    const ctrl = window.__AGFullSessionPanel.createFullSessionPanelController({
      getShadowRoot: () => shadow,
      getHostEl: () => host,
      getPanelEl: () => hostWrap,
      t: (k, v) => (typeof t === 'function' ? t(k, v) : k),
      getLang: () => 'zh-CN',
      isLightTheme: () => host.getAttribute('data-theme') === 'light',
      isRtl: () => false,
      onTriggerRescan: () => {},
      onPersistLayout: () => {}
    });

    // Edge case 1: empty session mount -> transition to 2614R must invalidate shared caches cleanly
    ctrl.updateData({ timeline: { cascadeId: 'empty-0', turns: [] }, latest: {} });
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const emptyText = shadow.querySelector('[data-fsp-id="overview-kpi"]')?.textContent || '';

    ctrl.updateData(${JSON.stringify(payload)});
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

    const measureOverview = () => {
      const ov = shadow.querySelector('[data-fsp-id="overview-kpi"]');
      const ovRect = ov.getBoundingClientRect();
      const ovCard = ov.querySelector('.card');
      const cells = Array.from(ov.querySelectorAll('.cell'));
      let minCellH = Infinity, clippedVals = 0, hiddenSubs = 0, minSparkH = Infinity;
      for (const c of cells) {
        const cr = c.getBoundingClientRect();
        if (cr.height < minCellH) minCellH = cr.height;
        const cv = c.querySelector('.cv');
        if (cv && cv.getBoundingClientRect().bottom > cr.bottom + 0.5) clippedVals++;
        const sub = c.querySelector('.sub');
        if (sub && (getComputedStyle(sub).display === 'none' || sub.getBoundingClientRect().bottom > cr.bottom + 0.5)) hiddenSubs++;
        const ck = c.querySelector('.ck');
        if (ck) { const h = ck.getBoundingClientRect().height; if (h < minSparkH) minSparkH = h; }
      }
      return {
        ovWidth: Math.round(ovRect.width),
        ovHeight: Math.round(ovRect.height),
        ovTier: ovCard ? Array.from(ovCard.classList).find(c => c.startsWith('t-')) : null,
        cellCount: cells.length,
        minCellH: +minCellH.toFixed(1),
        clippedVals,
        hiddenSubs,
        minSparkH: Number.isFinite(minSparkH) ? +minSparkH.toFixed(1) : null,
        scrollOverflow: Math.round(ov.scrollHeight - ov.clientHeight)
      };
    };

    const wide = measureOverview();
    const populatedText = shadow.querySelector('[data-fsp-id="overview-kpi"]')?.textContent || '';

    // Medium viewport (960px)
    await new Promise(r => setTimeout(r, 40));
    hostWrap.style.width = '960px';
    ctrl.layout(false);
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const medium = measureOverview();

    // Narrow viewport (460px)
    await new Promise(r => setTimeout(r, 40));
    hostWrap.style.width = '460px';
    ctrl.layout(false);
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const narrow = measureOverview();

    // User drag override back at wide viewport
    await new Promise(r => setTimeout(r, 40));
    hostWrap.style.width = '1440px';
    ctrl.applySavedLayout({ presetId: 'panorama', panCardH: { 'overview-kpi': 316 } });
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const dragged = measureOverview();

    return {
      emptyChangedToPopulated: emptyText !== populatedText && populatedText.includes('2614'),
      wide,
      medium,
      narrow,
      dragged
    };
  })()`);

  assert.equal(res.emptyChangedToPopulated, true, 'cache must invalidate cleanly when transitioning from empty session to 2614R session');

  assert.equal(res.wide.ovHeight, 254, `wide default overview height must be 254px, got ${res.wide.ovHeight}`);
  assert.equal(res.wide.ovTier, 't-M', `wide default overview tier must be t-M, got ${res.wide.ovTier}`);
  assert.equal(res.wide.clippedVals, 0, `wide overview must have 0 clipped KPI values, got ${res.wide.clippedVals}`);
  assert.equal(res.wide.hiddenSubs, 0, `wide overview must have 0 hidden/clipped sub-metrics, got ${res.wide.hiddenSubs}`);
  assert.ok(res.wide.minSparkH >= 9, `wide sparkline height must be >= 9px, got ${res.wide.minSparkH}`);
  assert.ok(res.wide.scrollOverflow <= 2, `wide overview scroll overflow must be <= 2px, got ${res.wide.scrollOverflow}`);

  assert.ok(res.medium.ovHeight >= 258, `medium default overview height must be >= 258px, got ${res.medium.ovHeight}`);
  assert.equal(res.medium.clippedVals, 0, `medium overview must have 0 clipped KPI values, got ${res.medium.clippedVals}`);
  assert.equal(res.medium.hiddenSubs, 0, `medium overview must have 0 hidden sub-metrics, got ${res.medium.hiddenSubs}`);

  assert.ok(res.narrow.ovHeight >= 260, `narrow default overview height must be >= 260px, got ${res.narrow.ovHeight}`);
  assert.notEqual(res.narrow.ovTier, 't-L', 'narrow default overview must not jump into squeezed 4-row t-L tier');
  assert.equal(res.narrow.clippedVals, 0, `narrow overview must have 0 clipped KPI values, got ${res.narrow.clippedVals}`);

  assert.equal(res.dragged.ovHeight, 316, `user drag height override (316px) must be honored, got ${res.dragged.ovHeight}`);
});

test('4. Real Chromium E2E (2,614 requests): progressive first-frame mount, shared data cache, pure geometry resize & 10x rapid light/dark theme burst coalescing with pixel parity', { timeout: 90000 }, async (t) => {
  const fixture = await launchFspBrowserFixture(t, { width: 1440, height: 860 });
  if (!fixture) {
    t.skip('No local Chrome/Edge executable found');
    return;
  }
  const { cdp } = fixture;
  const payload = buildHeavy2614Payload();

  const res = await cdp.eval(`(async () => {
    const hostWrap = document.getElementById('host-wrap');
    const host = document.createElement('div');
    host.id = 'ag-test-host';
    host.setAttribute('data-theme', 'dark');
    host.setAttribute('data-dock', 'page');
    host.style.cssText = 'display:block;width:100%;min-height:100%;';
    hostWrap.appendChild(host);
    const shadow = host.attachShadow({ mode: 'open' });
    const styleEl = document.createElement('style');
    styleEl.textContent = window.__FSP_STYLES + '\\n:host,:host([data-dock="page"]){position:static!important;inset:auto!important;display:block!important;width:100%!important;height:auto!important;margin:0!important;}#panel{width:100%!important;max-width:none!important;height:auto!important;position:static!important;border:none!important;border-radius:0!important;box-shadow:none!important;}#fsp-root{width:100%;}';
    shadow.appendChild(styleEl);
    const panelEl = document.createElement('div');
    panelEl.id = 'panel';
    panelEl.setAttribute('data-dock', 'page');
    panelEl.innerHTML = window.__FSP_HTML;
    shadow.appendChild(panelEl);

    const ctrl = window.__AGFullSessionPanel.createFullSessionPanelController({
      getShadowRoot: () => shadow,
      getHostEl: () => host,
      getPanelEl: () => hostWrap,
      t: (k, v) => (typeof t === 'function' ? t(k, v) : k),
      getLang: () => 'zh-CN',
      isLightTheme: () => host.getAttribute('data-theme') === 'light',
      isRtl: () => false,
      onTriggerRescan: () => {},
      onPersistLayout: () => {}
    });

    // 1. Progressive first-frame mount via deferOffscreen: true
    const tOpen0 = performance.now();
    ctrl.updateData(${JSON.stringify(payload)}, { deferOffscreen: true });
    const firstFrameMs = +(performance.now() - tOpen0).toFixed(2);
    const firstFrameMounted = shadow.querySelectorAll('.fsp-card[data-fsp-proto="1"]').length;
    await new Promise(r => setTimeout(r, 280));
    const settledMounted = shadow.querySelectorAll('.fsp-card[data-fsp-proto="1"]').length;
    const statsAfterOpen = ctrl.getThemePerfStats();

    // 2. Pure geometry resize (1440px -> 1360px within same panorama tier, unchanged data)
    const buildsBeforeResize = statsAfterOpen.protoLiveDataBuilds;
    await new Promise(r => setTimeout(r, 40));
    hostWrap.style.width = '1360px';
    const tResize0 = performance.now();
    ctrl.layout(false);
    const pureResizeMs = +(performance.now() - tResize0).toFixed(2);
    const statsAfterResize = ctrl.getThemePerfStats();
    const buildsAfterResize = statsAfterResize.protoLiveDataBuilds;
    const ovWidthAfterResize = Math.round(shadow.querySelector('[data-fsp-id="overview-kpi"]').getBoundingClientRect().width);

    // Restore 1440px before theme burst test
    await new Promise(r => setTimeout(r, 40));
    hostWrap.style.width = '1440px';
    ctrl.layout(false);
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

    // Capture a canvas pixel hash in dark theme (Card 02 request pulse + Card 09 file matrix)
    const sampleCanvasSig = () => {
      const ids = ['request-cost', 'token-breakdown', 'file-radar'];
      const out = {};
      for (const id of ids) {
        const cv = shadow.querySelector('[data-fsp-id="' + id + '"] canvas');
        if (!cv || !cv.width || !cv.height) { out[id] = 'empty'; continue; }
        const ctx = cv.getContext('2d');
        const data = ctx.getImageData(0, 0, Math.min(cv.width, 200), Math.min(cv.height, 80)).data;
        let h = 2166136261;
        for (let i = 0; i < data.length; i += 4) {
          h ^= data[i] + (data[i + 1] << 8) + (data[i + 2] << 16) + (data[i + 3] << 24);
          h = Math.imul(h, 16777619) >>> 0;
        }
        out[id] = h.toString(16);
      }
      return out;
    };
    const darkSig = sampleCanvasSig();

    // 3. 10x rapid back-to-back light/dark flips ending on LIGHT (11 flips so final state is light)
    let light = false;
    const flipTimes = [];
    const tBurst0 = performance.now();
    for (let i = 0; i < 11; i++) {
      light = !light;
      host.setAttribute('data-theme', light ? 'light' : 'dark');
      document.body.classList.toggle('th-light', light);
      const tf0 = performance.now();
      ctrl.refreshThemeOnly({ isLight: light });
      flipTimes.push(+(performance.now() - tf0).toFixed(2));
    }
    const burstTotalMs = +(performance.now() - tBurst0).toFixed(2);
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    await new Promise(r => setTimeout(r, 60));

    const rootEl = shadow.getElementById('fsp-root');
    const rootIsLightAfterBurst = rootEl.classList.contains('th-light') && !rootEl.classList.contains('th-dark');
    const visibleCards = Array.from(shadow.querySelectorAll('.fsp-card[data-fsp-proto="1"]'))
      .filter(el => el.style.display !== 'none');
    const allCardsLight = visibleCards.every(el => el.classList.contains('th-light') && !el.classList.contains('th-dark'));
    const lightSig = sampleCanvasSig();
    const statsAfterBurst = ctrl.getThemePerfStats();

    // Flip back to dark and verify canvas restores dark palette
    await new Promise(r => setTimeout(r, 60));
    host.setAttribute('data-theme', 'dark');
    document.body.classList.toggle('th-light', false);
    ctrl.refreshThemeOnly({ isLight: false });
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const rootIsDarkRestored = rootEl.classList.contains('th-dark') && !rootEl.classList.contains('th-light');
    const darkRestoredSig = sampleCanvasSig();

    return {
      firstFrameMs,
      firstFrameMounted,
      settledMounted,
      statsAfterOpen,
      pureResizeMs,
      buildsBeforeResize,
      buildsAfterResize,
      pureResizeHits: statsAfterResize.pureResizeHits,
      ovWidthAfterResize,
      burstTotalMs,
      flipTimes,
      coalescedFlipMaxMs: Math.max(...flipTimes.slice(1)),
      coalescedCanvasDraws: statsAfterBurst.coalescedCanvasDraws,
      rootIsLightAfterBurst,
      rootIsDarkRestored,
      allCardsLight,
      darkSig,
      lightSig,
      darkRestoredSig
    };
  })()`);

  // Progressive first-frame mount assertions
  assert.equal(res.firstFrameMounted, 3, `deferOffscreen first frame must mount only top 3 cards synchronously, got ${res.firstFrameMounted}`);
  assert.ok(res.settledMounted >= 7, `progressive rAF slices must hydrate remaining visible cards, got ${res.settledMounted}`);
  assert.ok(res.statsAfterOpen.progressiveBatchMounts >= 4, `progressiveBatchMounts must be >= 4, got ${res.statsAfterOpen.progressiveBatchMounts}`);
  assert.equal(res.statsAfterOpen.protoLiveDataBuilds, 1, `shared liveData must build exactly once for same ledgerSig, got ${res.statsAfterOpen.protoLiveDataBuilds}`);
  assert.ok(res.statsAfterOpen.protoLiveDataCacheHits >= 6, `shared liveData cache must hit across cards (>=6), got ${res.statsAfterOpen.protoLiveDataCacheHits}`);

  // Pure geometry resize assertions
  assert.ok(res.ovWidthAfterResize < 1365, `overview width must shrink to <= 1360px viewport, got ${res.ovWidthAfterResize}`);
  assert.ok(res.pureResizeHits >= 7, `pure geometry resize must hit direct handle.resize path (>=7 cards), got ${res.pureResizeHits}`);
  assert.equal(res.buildsAfterResize, res.buildsBeforeResize, 'pure geometry resize must trigger 0 buildProtoLiveData rebuilds');

  // Rapid burst theme coalescing & theme parity assertions
  assert.ok(res.coalescedCanvasDraws >= 9, `11x rapid flips must coalesce >= 9 intermediate redraws, got ${res.coalescedCanvasDraws}`);
  assert.ok(res.coalescedFlipMaxMs < 12, `coalesced rapid flip calls must stay < 12ms (0 forced style recalc), got ${res.coalescedFlipMaxMs}ms (${JSON.stringify(res.flipTimes)})`);
  assert.equal(res.rootIsLightAfterBurst, true, 'final winning polarity (light) must be applied to #fsp-root after burst');
  assert.equal(res.rootIsDarkRestored, true, 'polarity must restore to dark on #fsp-root after flipping back');
  assert.equal(res.allCardsLight, true, 'all visible cards must have th-light applied after burst');
  assert.notEqual(res.lightSig['request-cost'], res.darkSig['request-cost'], 'Card 02 canvas pixels must reflect light palette after coalesced burst');
  assert.notEqual(res.lightSig['file-radar'], res.darkSig['file-radar'], 'Card 09 canvas pixels must reflect light palette after coalesced burst');
  assert.equal(res.darkRestoredSig['request-cost'], res.darkSig['request-cost'], 'Card 02 canvas must restore exact dark palette pixels when flipped back');
});

test('5. Real Chromium E2E (adversarial races): hidden-period theme sync, mid-mount hide/resume without 0x0 blank canvases, post-resize card interaction anti-snapback & 60ms human-cadence theme burst', { timeout: 90000 }, async (t) => {
  const fixture = await launchFspBrowserFixture(t, { width: 1440, height: 860 });
  if (!fixture) {
    t.skip('No local Chrome/Edge executable found');
    return;
  }
  const { cdp } = fixture;
  const payload = buildHeavy2614Payload();

  const res = await cdp.eval(`(async () => {
    const hostWrap = document.getElementById('host-wrap');
    const createRig = (idSuffix) => {
      hostWrap.innerHTML = '';
      hostWrap.style.width = '1440px';
      const host = document.createElement('div');
      host.id = 'ag-test-host-' + idSuffix;
      host.setAttribute('data-theme', 'dark');
      host.setAttribute('data-dock', 'page');
      host.style.cssText = 'display:block;width:100%;min-height:100%;';
      hostWrap.appendChild(host);
      const shadow = host.attachShadow({ mode: 'open' });
      const styleEl = document.createElement('style');
      styleEl.textContent = window.__FSP_STYLES + '\\n:host,:host([data-dock="page"]){position:static!important;inset:auto!important;display:block!important;width:100%!important;height:auto!important;margin:0!important;}#panel{width:100%!important;max-width:none!important;height:auto!important;position:static!important;border:none!important;border-radius:0!important;box-shadow:none!important;}#fsp-root{width:100%;}';
      shadow.appendChild(styleEl);
      const panelEl = document.createElement('div');
      panelEl.id = 'panel';
      panelEl.setAttribute('data-dock', 'page');
      panelEl.innerHTML = window.__FSP_HTML;
      shadow.appendChild(panelEl);
      const ctrl = window.__AGFullSessionPanel.createFullSessionPanelController({
        getShadowRoot: () => shadow,
        getHostEl: () => host,
        getPanelEl: () => hostWrap,
        t: (k, v) => (typeof t === 'function' ? t(k, v) : k),
        getLang: () => 'zh-CN',
        isLightTheme: () => host.getAttribute('data-theme') === 'light',
        isRtl: () => false,
        onTriggerRescan: () => {},
        onPersistLayout: () => {}
      });
      return { host, shadow, panelEl, ctrl };
    };

    const sampleSig = (shadow, cardId, canvasSel = 'canvas') => {
      const cv = shadow.querySelector('[data-fsp-id="' + cardId + '"] ' + canvasSel);
      if (!cv || !cv.width || !cv.height) return 'empty';
      const data = cv.getContext('2d').getImageData(0, 0, Math.min(cv.width, 200), Math.min(cv.height, 80)).data;
      let h = 2166136261;
      for (let i = 0; i < data.length; i += 4) {
        h ^= data[i] + (data[i + 1] << 8) + (data[i + 2] << 16) + (data[i + 3] << 24);
        h = Math.imul(h, 16777619) >>> 0;
      }
      return h.toString(16);
    };

    // 5A & 5B & 5C & 5E on Rig 1
    const rig1 = createRig('1');
    rig1.ctrl.updateData(${JSON.stringify(payload)});
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const darkSig02 = sampleSig(rig1.shadow, 'request-cost');

    // 5A: Hide #panel (simulating switching back to Chat), flip theme to LIGHT while hidden, then show #panel & resumeVisible()
    rig1.panelEl.hidden = true;
    rig1.host.setAttribute('data-theme', 'light');
    document.body.classList.toggle('th-light', true);
    const hiddenRefreshRet = rig1.ctrl.refreshThemeOnly({ isLight: true });
    const dirtyWhileHidden = rig1.ctrl.isThemeDirty();
    rig1.panelEl.hidden = false;
    const resumed5A = rig1.ctrl.resumeVisible();
    await new Promise(r => requestAnimationFrame(r));
    const dirtyAfterResume5A = rig1.ctrl.isThemeDirty();
    const rootLightAfter5A = rig1.shadow.getElementById('fsp-root').classList.contains('th-light');
    const lightSig02After5A = sampleSig(rig1.shadow, 'request-cost');

    // 5B: Rapid burst flip -> immediate hide before rAF fires -> reopen & resumeVisible()
    await new Promise(r => setTimeout(r, 170));
    rig1.host.setAttribute('data-theme', 'dark');
    document.body.classList.toggle('th-light', false);
    rig1.ctrl.refreshThemeOnly({ isLight: false });
    // Second flip within <140ms schedules pendingThemeCanvasRaf
    rig1.host.setAttribute('data-theme', 'light');
    document.body.classList.toggle('th-light', true);
    rig1.ctrl.refreshThemeOnly({ isLight: true });
    // Hide immediately before pendingThemeCanvasRaf runs
    rig1.panelEl.hidden = true;
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const dirtyAfterHiddenRaf5B = rig1.ctrl.isThemeDirty();
    rig1.panelEl.hidden = false;
    rig1.ctrl.resumeVisible();
    await new Promise(r => requestAnimationFrame(r));
    const rootLightAfter5B = rig1.shadow.getElementById('fsp-root').classList.contains('th-light');
    const sigAfter5B = sampleSig(rig1.shadow, 'request-cost');

    // 5C: Pure geometry resize (1440 -> 1340 within same tier) followed by interactive click inside Card 02 & Card 03 (internal render() must NOT snap back to stale 1440!)
    await new Promise(r => setTimeout(r, 40));
    const pureHitsBefore5C = rig1.ctrl.getThemePerfStats().pureResizeHits;
    hostWrap.style.width = '1340px';
    rig1.ctrl.layout(false);
    await new Promise(r => requestAnimationFrame(r));
    const pureHitsAfter5C = rig1.ctrl.getThemePerfStats().pureResizeHits;
    const c02HostBeforeClick = Math.round(rig1.shadow.querySelector('[data-fsp-id="request-cost"]').getBoundingClientRect().width);
    const c03HostBeforeClick = Math.round(rig1.shadow.querySelector('[data-fsp-id="trend-pulse"]').getBoundingClientRect().width);
    const c02SigBeforeFilter = sampleSig(rig1.shadow, 'request-cost');
    const c02FilterBtn = rig1.shadow.querySelector('[data-fsp-id="request-cost"] [data-f="err"], [data-fsp-id="request-cost"] [data-f="slow"], [data-fsp-id="request-cost"] button[data-f]:not([data-f="all"])');
    if (c02FilterBtn) c02FilterBtn.click();
    const c03AxisBtn = rig1.shadow.querySelector('[data-fsp-id="trend-pulse"] [data-y], [data-fsp-id="trend-pulse"] button[data-cat]');
    if (c03AxisBtn) c03AxisBtn.click();
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const c02SigAfterFilter = sampleSig(rig1.shadow, 'request-cost');
    const c02CanvasCssWAfterClick = Math.round(rig1.shadow.querySelector('[data-fsp-id="request-cost"] canvas')?.getBoundingClientRect()?.width || 0);
    const c03CanvasCssWAfterClick = Math.round(rig1.shadow.querySelector('[data-fsp-id="trend-pulse"] canvas')?.getBoundingClientRect()?.width || 0);
    const c02CardInnerWAfterClick = Math.round(rig1.shadow.querySelector('[data-fsp-id="request-cost"] .card')?.getBoundingClientRect()?.width || 0);
    const c03CardInnerWAfterClick = Math.round(rig1.shadow.querySelector('[data-fsp-id="trend-pulse"] .card')?.getBoundingClientRect()?.width || 0);
    // Reset Card 02 filter back to all before 5E
    const c02AllBtn = rig1.shadow.querySelector('[data-fsp-id="request-cost"] [data-f="all"]');
    if (c02AllBtn) c02AllBtn.click();
    await new Promise(r => requestAnimationFrame(r));

    // 5E: Human-cadence 60ms rapid theme switching (6 flips) -> must coalesce under 140ms window and settle cleanly
    hostWrap.style.width = '1440px';
    rig1.ctrl.layout(false);
    await new Promise(r => setTimeout(r, 170));
    const coalescedBefore5E = rig1.ctrl.getThemePerfStats().coalescedCanvasDraws;
    let isLightNow = true;
    for (let i = 0; i < 6; i++) {
      isLightNow = !isLightNow;
      rig1.host.setAttribute('data-theme', isLightNow ? 'light' : 'dark');
      document.body.classList.toggle('th-light', isLightNow);
      rig1.ctrl.refreshThemeOnly({ isLight: isLightNow });
      if (i < 5) await new Promise(r => setTimeout(r, 60));
    }
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    await new Promise(r => setTimeout(r, 40));
    const coalescedDelta5E = rig1.ctrl.getThemePerfStats().coalescedCanvasDraws - coalescedBefore5E;
    const rootFinalLight5E = rig1.shadow.getElementById('fsp-root').classList.contains('th-light');

    // Post-burst interactive dimension click on Card 05 (token-breakdown) must invalidate _chartGeomCache cleanly
    const c05SigBefore = sampleSig(rig1.shadow, 'token-breakdown', 'canvas[data-fsp-v="tokbars"]');
    const c05DimBtn = rig1.shadow.querySelector('[data-fsp-id="token-breakdown"] [data-f^="tok:"], [data-fsp-id="token-breakdown"] tr[data-f^="tok:"]');
    if (c05DimBtn) c05DimBtn.click();
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const c05SigAfter = sampleSig(rig1.shadow, 'token-breakdown', 'canvas[data-fsp-v="tokbars"]');

    rig1.ctrl.dispose();

    // 5D: Cold deferOffscreen open -> immediate hide mid-progressive-mount -> resumeVisible must hydrate with non-zero canvases
    const rig2 = createRig('2');
    rig2.ctrl.updateData(${JSON.stringify(payload)}, { deferOffscreen: true });
    const mountedSync5D = rig2.shadow.querySelectorAll('.fsp-card[data-fsp-proto="1"]').length;
    rig2.panelEl.hidden = true;
    await new Promise(r => setTimeout(r, 120));
    const mountedWhileHidden5D = rig2.shadow.querySelectorAll('.fsp-card[data-fsp-proto="1"]').length;
    rig2.panelEl.hidden = false;
    rig2.ctrl.resumeVisible({ deferOffscreen: true });
    await new Promise(r => setTimeout(r, 320));
    const mountedAfterResume5D = rig2.shadow.querySelectorAll('.fsp-card[data-fsp-proto="1"]').length;
    const zeroCanvasCards5D = Array.from(rig2.shadow.querySelectorAll('.fsp-card[data-fsp-proto="1"]'))
      .filter((el) => el.style.display !== 'none')
      .filter((el) => {
        const cvs = Array.from(el.querySelectorAll('canvas'));
        return cvs.length > 0 && cvs.some((cv) => cv.width === 0 || cv.height === 0);
      })
      .map((el) => el.getAttribute('data-fsp-id'));
    rig2.ctrl.dispose();

    return {
      darkSig02,
      hiddenRefreshRet,
      dirtyWhileHidden,
      resumed5A,
      dirtyAfterResume5A,
      rootLightAfter5A,
      lightSig02After5A,
      dirtyAfterHiddenRaf5B,
      rootLightAfter5B,
      sigAfter5B,
      pureHitsDelta5C: pureHitsAfter5C - pureHitsBefore5C,
      c02HostBeforeClick,
      c03HostBeforeClick,
      c02FilterClicked: Boolean(c02FilterBtn),
      c02SigChangedAfterFilter: c02SigBeforeFilter !== c02SigAfterFilter,
      c02CanvasCssWAfterClick,
      c03CanvasCssWAfterClick,
      c02CardInnerWAfterClick,
      c03CardInnerWAfterClick,
      coalescedDelta5E,
      rootFinalLight5E,
      c05DimClicked: Boolean(c05DimBtn),
      c05SigChangedAfterDim: c05SigBefore !== c05SigAfter,
      mountedSync5D,
      mountedWhileHidden5D,
      mountedAfterResume5D,
      zeroCanvasCards5D
    };
  })()`);

  // 5A assertions
  assert.equal(res.hiddenRefreshRet, false, 'refreshThemeOnly while #panel hidden must return false and mark dirty');
  assert.equal(res.dirtyWhileHidden, true, 'isThemeDirty() must be true after hidden-period theme flip');
  assert.equal(res.resumed5A, true, 'resumeVisible() must perform theme catch-up after unhiding #panel');
  assert.equal(res.dirtyAfterResume5A, false, 'isThemeDirty() must clear after resumeVisible()');
  assert.equal(res.rootLightAfter5A, true, '#fsp-root must switch to th-light immediately on resumeVisible()');
  assert.notEqual(res.lightSig02After5A, res.darkSig02, 'Card 02 canvas must repaint to light palette after hidden-period theme flip + resumeVisible()');

  // 5B assertions
  assert.equal(res.dirtyAfterHiddenRaf5B, true, 'pendingThemeCanvasRaf firing while hidden must mark dirtyThemePending=true rather than dropping update');
  assert.equal(res.rootLightAfter5B, true, '#fsp-root must catch up to final light polarity after unhiding');
  assert.equal(res.sigAfter5B, res.lightSig02After5A, 'Card 02 canvas must match light palette after burst-then-hide resume');

  // 5C assertions
  assert.ok(res.pureHitsDelta5C >= 5, `1440->1340 resize must hit pure resize path, got delta=${res.pureHitsDelta5C}`);
  assert.ok(res.c02CanvasCssWAfterClick > 100 && res.c02CardInnerWAfterClick <= res.c02HostBeforeClick + 2, `Card 02 internal render() after pure resize must not snap back to stale 1440px width (host=${res.c02HostBeforeClick}, inner=${res.c02CardInnerWAfterClick}, cv=${res.c02CanvasCssWAfterClick})`);
  assert.ok(res.c03CanvasCssWAfterClick > 100 && res.c03CardInnerWAfterClick <= res.c03HostBeforeClick + 2, `Card 03 internal render() after pure resize must not snap back to stale 1440px width (host=${res.c03HostBeforeClick}, inner=${res.c03CardInnerWAfterClick}, cv=${res.c03CanvasCssWAfterClick})`);

  // 5D assertions
  assert.equal(res.mountedSync5D, 3, `cold deferOffscreen open must mount 3 cards sync, got ${res.mountedSync5D}`);
  assert.equal(res.mountedWhileHidden5D, 3, `hiding #panel must pause progressive rAF mounting instead of mounting into 0x0 hidden DOM, got ${res.mountedWhileHidden5D}`);
  assert.ok(res.mountedAfterResume5D >= 7, `resumeVisible() must hydrate remaining visible cards cleanly, got ${res.mountedAfterResume5D}`);
  assert.deepEqual(res.zeroCanvasCards5D, [], `resumed progressive cards must have 0 zero-sized blank canvases, got ${JSON.stringify(res.zeroCanvasCards5D)}`);

  // 5E assertions (6 flips at 60ms cadence -> 1st sync, next 5 coalesced under 140ms window; 6 flips from light ends on light)
  assert.ok(res.coalescedDelta5E >= 4, `60ms human-cadence rapid theme flips must coalesce >=4 redraws under 140ms burst window, got ${res.coalescedDelta5E}`);
  assert.equal(res.rootFinalLight5E, true, 'final winning polarity must hold after 60ms human-cadence rapid theme burst');
  if (res.c02FilterClicked) {
    assert.equal(res.c02SigChangedAfterFilter, true, 'Card 02 filter click must invalidate _pulseGeomCache and update canvas pixels');
  }
  if (res.c05DimClicked) {
    assert.equal(res.c05SigChangedAfterDim, true, 'Card 05 dimension click after rapid theme burst must invalidate _chartGeomCache and update canvas pixels');
  }
});
