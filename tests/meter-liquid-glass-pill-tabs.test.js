'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');
const { spawn } = require('node:child_process');

const {
  buildNativeSettingsPageCss,
  bindLiquidGlassPillTabs,
  initContextSettingsUI
} = require('../src/renderer/context-settings-ui.js');

function findBrowserExecutable() {
  const candidates = [
    process.env.AG_CM_TEST_BROWSER,
    process.env.AG_TEST_BROWSER_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ].filter(Boolean);
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch { }
  }
  return null;
}

function resolveTmpRoot() {
  if (process.platform === 'win32' && fs.existsSync('D:\\AntigravityContextViewer')) {
    const base = 'D:\\AntigravityContextViewer\\.tmp-test';
    fs.mkdirSync(base, { recursive: true });
    return base;
  }
  return os.tmpdir();
}

function resolveScreenshotExportDir() {
  if (process.env.AG_GLASS_TABS_SCREENSHOT_DIR) {
    return process.env.AG_GLASS_TABS_SCREENSHOT_DIR;
  }
  if (process.platform === 'win32' && fs.existsSync('D:\\Downloads')) {
    return 'D:\\Downloads\\Glisse原版高通透液态玻璃滑动重构';
  }
  return null;
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.seq = 0;
    this.pending = new Map();
    this.exceptions = [];
    this.readyPromise = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve(), { once: true });
      this.ws.addEventListener('error', (err) => reject(err), { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(String(ev.data || ''));
        if (msg.method === 'Runtime.exceptionThrown') {
          const det = msg.params?.exceptionDetails || {};
          this.exceptions.push(det.exception?.description || det.text || JSON.stringify(det));
        }
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve, reject } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
          else resolve(msg.result);
        }
      } catch { }
    });
  }

  async connect() {
    await this.readyPromise;
  }

  async send(method, params = {}) {
    const id = ++this.seq;
    const p = new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
    this.ws.send(JSON.stringify({ id, method, params }));
    return p;
  }

  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true
    });
    if (res?.exceptionDetails) {
      throw new Error(`Page eval error: ${JSON.stringify(res.exceptionDetails)}`);
    }
    return res?.result?.value;
  }

  close() {
    try { this.ws.close(); } catch { }
  }
}

async function waitFor(cdp, expr, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const ok = await cdp.evaluate(expr);
      if (ok) return true;
    } catch { }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Timed out waiting for: ${expr} | exceptions=${JSON.stringify(cdp.exceptions)}`);
}

async function capturePngBuffer(cdp, clip) {
  const params = { format: 'png', fromSurface: true };
  if (clip) params.clip = { ...clip, scale: clip.scale || 1 };
  const shot = await cdp.send('Page.captureScreenshot', params);
  return Buffer.from(shot.data, 'base64');
}

async function capturePng(cdp, outPath, clip) {
  if (!outPath) return null;
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const buf = await capturePngBuffer(cdp, clip);
  fs.writeFileSync(outPath, buf);
  return buf;
}

function parseRgb(str) {
  const m = String(str || '').match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (!m) return null;
  return {
    r: Number(m[1]),
    g: Number(m[2]),
    b: Number(m[3]),
    a: m[4] !== undefined ? Number(m[4]) : 1
  };
}

function compositeOver(fg, bg) {
  const a = fg.a;
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
    a: 1
  };
}

function relLuminance(c) {
  const ch = [c.r, c.g, c.b].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

function contrastRatio(c1, c2) {
  const l1 = relLuminance(c1);
  const l2 = relLuminance(c2);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

const PKG_VERSION = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).version || '1.0.43';

function createFixtureHtml() {
  return `<!DOCTYPE html>
<html lang="zh-CN" data-theme="dark">
<head>
<meta charset="utf-8" />
<title>Glisse Authentic Liquid Glass E2E Fixture</title>
<style>
  :root {
    --background: #141416;
    --foreground: #f4f4f6;
    --card: #1c1c20;
    --secondary: #1e1e22;
    --secondary-foreground: #e5e5ea;
    --muted: #1b1b1f;
    --muted-foreground: #9898a2;
    --border: #2c2c32;
    --input: #17171a;
    --accent: #3274f6;
    --primary: #3274f6;
    --ag-hs-surface: #141416;
  }
  html.light-theme {
    --background: #f8f9fb;
    --foreground: #141418;
    --card: #ffffff;
    --secondary: #f1f3f6;
    --secondary-foreground: #26262e;
    --muted: #eef0f4;
    --muted-foreground: #666974;
    --border: #e3e6ec;
    --input: #ffffff;
    --accent: #3274f6;
    --primary: #3274f6;
    --ag-hs-surface: #f8f9fb;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    background: #0b0b0e;
    color: var(--foreground);
    font-family: "SF Pro Rounded", "Segoe UI Variable Text", "Microsoft YaHei UI", -apple-system, BlinkMacSystemFont, sans-serif;
    overflow: hidden;
  }
  html.light-theme body {
    background: #e9edf3;
  }
  .host-workbench {
    width: 100vw;
    height: 100vh;
    display: flex;
    flex-direction: column;
  }
  .host-topbar {
    height: 38px;
    background: #16161a;
    border-bottom: 1px solid var(--border);
    display: flex;
    align-items: center;
    padding: 0 16px;
    font-size: 13px;
    font-weight: 600;
    letter-spacing: -0.01em;
  }
  html.light-theme .host-topbar {
    background: #f3f5f8;
  }
  .host-backdrop {
    flex: 1;
    min-height: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    background: radial-gradient(ellipse 75% 65% at 50% 15%, rgba(120, 145, 255, 0.08), transparent 65%), rgba(0, 0, 0, 0.45);
  }
  html.light-theme .host-backdrop {
    background: radial-gradient(ellipse 75% 65% at 50% 15%, rgba(80, 130, 255, 0.09), transparent 65%), rgba(15, 23, 42, 0.08);
  }
  .settings-modal-container {
    position: relative;
    width: 1120px;
    max-width: 96vw;
    height: 760px;
    max-height: calc(100vh - 76px);
    background: var(--background);
    border: 1px solid var(--border);
    border-radius: 16px;
    overflow: hidden;
    display: flex;
    box-shadow: 0 28px 72px rgba(0, 0, 0, 0.52);
  }
  html.light-theme .settings-modal-container {
    box-shadow: 0 24px 64px rgba(15, 23, 42, 0.14);
  }
  .relative.flex.w-full.h-full {
    position: relative;
    display: flex;
    width: 100%;
    height: 100%;
    min-height: 0;
  }
  [data-testid="settings-sidebar"] {
    width: 224px;
    flex: 0 0 224px;
    background: var(--secondary);
    border-right: 1px solid var(--border);
    padding: 18px 12px;
    overflow-y: auto;
  }
  .sidebar-group {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-bottom: 16px;
  }
  .sidebar-group button {
    height: 32px;
    padding: 0 10px;
    border-radius: 8px;
    border: none;
    background: transparent;
    color: var(--foreground);
    font-size: 13px;
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    text-align: left;
  }
  .sidebar-group button[aria-selected="true"] {
    background: rgba(128, 128, 148, 0.16);
    font-weight: 600;
  }
  .host-right-pane {
    position: relative;
    flex: 1 1 0%;
    min-width: 0;
    overflow-y: hidden;
    height: 100%;
  }
  .native-pane-body {
    height: 100%;
    overflow-y: auto;
    padding: 28px 32px;
  }
</style>
</head>
<body>
<div class="host-workbench">
  <header class="host-topbar" data-testid="title-menu-bar">
    <span>Antigravity</span>
  </header>
  <main class="host-backdrop">
    <div id="host-settings-dialog" class="settings-modal-container" role="dialog" aria-label="Settings">
      <div class="relative flex w-full h-full">
        <aside data-testid="settings-sidebar">
          <div class="sidebar-group" data-group="main">
            <button id="settings-nav-item-General" type="button" role="tab" aria-selected="true">General</button>
            <button id="settings-nav-item-Models" type="button" role="tab" aria-selected="false">Models</button>
            <button id="settings-nav-item-Browser" type="button" role="tab" aria-selected="false">Browser</button>
          </div>
          <div class="sidebar-group" data-group="account">
            <button id="settings-nav-item-Account" type="button" role="tab" aria-selected="false">Account</button>
          </div>
        </aside>
        <section id="host-right-pane" class="host-right-pane" data-settings-content-pane="true">
          <div id="native-general-body" class="native-pane-body">
            <h2>General Settings</h2>
            <p>Native General Panel Content</p>
          </div>
        </section>
      </div>
    </div>
  </main>
</div>
<script>
  (function () {
    var store = {
      ok: true,
      uiPreferences: {
        panelLanguage: 'zh-CN',
        themeMode: 'auto',
        topbarUsageStyle: 'capsule',
        displayMode: 'full',
        panelDockMode: 'popover',
        auxCoexistMode: 'tab',
        autoQuotaRefreshEnabled: true,
        autoCheckUpdate: true,
        directBackupAccountQuotaQueryEnabled: false,
        nextPromptEnabled: false
      }
    };
    window.__glassSavedPayloads = [];
    window.contextMeterAPI = {
      getSettings: async function () { return JSON.parse(JSON.stringify(store)); },
      saveSettings: async function (payload) {
        window.__glassSavedPayloads.push(JSON.parse(JSON.stringify(payload || {})));
        if (payload && typeof payload === 'object') {
          if (payload.uiPreferences) Object.assign(store.uiPreferences, payload.uiPreferences);
          Object.keys(payload).forEach(function (k) {
            if (k !== 'uiPreferences') {
              store[k] = payload[k];
              store.uiPreferences[k] = payload[k];
            }
          });
        }
        return { ok: true, uiPreferences: store.uiPreferences };
      },
      getQuota: async function () {
        return { ok: true, data: { ok: true, collectorVersion: '${PKG_VERSION}', snapshot: { syncState: 'fresh', pools: [] } } };
      },
      getTokenHistory: async function () {
        return { ok: true, data: { totalTokens: 0, entries: [], summary: {} } };
      },
      getAccountsOverview: async function () {
        return { ok: true, accounts: [], autoSwitch: { enabled: false }, autoSwitchStatus: { state: 'disabled' } };
      },
      modulesAction: async function () {
        return {
          ok: true,
          data: { modules: { chinese: { enabled: false, language: 'en', brandTitle: 'english' }, proxy: { enabled: false, proxyUrl: 'http://127.0.0.1:7897' } } },
          disk: { chineseReady: true, proxyReady: true },
          runtime: { chineseActive: false }
        };
      },
      enhanceAction: async function () {
        return { ok: true, data: { supported: true, summary: { promptTier: 0, chineseTitleEnabled: false, syncState: 'runtime_confirmed' } } };
      },
      rehydrateAction: async function () {
        return { ok: true, data: { supported: true, status: 'enabled', hookRegistered: true, hookEnabled: true, pythonReady: true, pythonVersion: '3.12.2' } };
      },
      getRuntimeInfo: async function () {
        return { ok: true, backendVersion: '${PKG_VERSION}', backendSource: 'electron-ipc', hostSupportsRestart: true };
      },
      checkUpdate: async function () {
        return { ok: true, hasUpdate: false, currentVersion: '${PKG_VERSION}', installedVersion: '${PKG_VERSION}' };
      }
    };
  })();
</script>
<script src="/meter-core.js"></script>
<script src="/meter-renderer.js"></script>
</body>
</html>`;
}

// =========================================================================
// 单元测试：0kzh/glisse 精确闭式解析弹簧 60Hz vs 500Hz 帧率无关收敛精度验证
// =========================================================================
test('Glisse 闭式解析阻尼弹簧在 60Hz 与 500Hz 下 180ms 物理位移精度完全一致', () => {
  const { advanceSpring, REST, DRAG } = bindLiquidGlassPillTabs;
  assert.equal(typeof advanceSpring, 'function', '必须导出闭式解析弹簧步进函数 advanceSpring');
  assert.deepEqual(REST, [1024, 58.9, 676, 47.8], 'REST 弹簧常数必须严格对齐 0kzh/glisse segments.tsx');
  assert.deepEqual(DRAG, [2500, 94, 576, 44.2], 'DRAG 弹簧常数必须严格对齐 0kzh/glisse segments.tsx');

  const cases = [
    { name: 'REST-slide', stiffness: REST[0], damping: REST[1], target: 420 },
    { name: 'REST-lift', stiffness: REST[2], damping: REST[3], target: 1 },
    { name: 'DRAG-slide', stiffness: DRAG[0], damping: DRAG[1], target: 420 },
    { name: 'DRAG-lift', stiffness: DRAG[2], damping: DRAG[3], target: 1 },
    { name: 'critical', stiffness: 900, damping: 60, target: 300 },
    { name: 'overdamped', stiffness: 400, damping: 50, target: 300 }
  ];

  const totalSec = 0.18; // 180ms
  for (const c of cases) {
    // 60Hz (dt = 16.6667ms，10 步 + 残余步长凑齐精确 180ms)
    const s60 = { value: 0, target: c.target, velocity: 0, stiffness: c.stiffness, damping: c.damping };
    const dt60 = 1 / 60;
    let t60 = 0;
    while (t60 + dt60 <= totalSec + 1e-12) {
      advanceSpring(s60, dt60);
      t60 += dt60;
    }
    if (totalSec - t60 > 1e-12) {
      advanceSpring(s60, totalSec - t60);
    }

    // 500Hz (dt = 2ms，严格 90 步 = 180ms)
    const s500 = { value: 0, target: c.target, velocity: 0, stiffness: c.stiffness, damping: c.damping };
    for (let i = 0; i < 90; i++) {
      advanceSpring(s500, 0.002);
    }

    // 单步闭式直算 180ms 理论精确解
    const sExact = { value: 0, target: c.target, velocity: 0, stiffness: c.stiffness, damping: c.damping };
    advanceSpring(sExact, totalSec);

    const errVal = Math.abs(s60.value - s500.value);
    const errVel = Math.abs(s60.velocity - s500.velocity);
    const errExact = Math.abs(s500.value - sExact.value);
    assert.ok(errVal < 1e-6, `${c.name} 60Hz vs 500Hz 位移误差必须 < 1e-6, 实际=${errVal}`);
    assert.ok(errVel < 1e-5, `${c.name} 60Hz vs 500Hz 速度误差必须 < 1e-5, 实际=${errVel}`);
    assert.ok(errExact < 1e-6, `${c.name} 500Hz vs 理论单步闭式解误差必须 < 1e-6, 实际=${errExact}`);
  }
});

// =========================================================================
// 真无头 Chromium 端到端验收 + 5 张高清实机验证截图
// =========================================================================
test('Glisse 原版高通透液态玻璃重构 + 500Hz 闭式弹簧 + 真 SVG 光学折射 + 浅色实心弹窗真浏览器验收', { timeout: 90000 }, async (t) => {
  const browserPath = findBrowserExecutable();
  if (!browserPath) {
    t.skip('未检测到本机 Chrome/Edge/Chromium，跳过真浏览器 Liquid Glass E2E 测试');
    return;
  }

  const corePath = path.join(__dirname, '..', 'lib', 'meter-core.js');
  const rendererPath = path.join(__dirname, '..', 'lib', 'meter-renderer.js');
  const htmlContent = createFixtureHtml();

  const server = http.createServer((req, res) => {
    if (req.url === '/meter-core.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(fs.readFileSync(corePath));
      return;
    }
    if (req.url === '/meter-renderer.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(fs.readFileSync(rendererPath));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(htmlContent);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  const tmpRoot = resolveTmpRoot();
  const runTmpDir = fs.mkdtempSync(path.join(tmpRoot, 'ag-glisse-e2e-'));
  const userDataDir = path.join(runTmpDir, 'profile');
  const chromeTmpDir = path.join(runTmpDir, 'tmp');
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.mkdirSync(chromeTmpDir, { recursive: true });

  const childEnv = { ...process.env, TEMP: chromeTmpDir, TMP: chromeTmpDir };
  delete childEnv.HTTP_PROXY;
  delete childEnv.HTTPS_PROXY;
  delete childEnv.ALL_PROXY;
  delete childEnv.http_proxy;
  delete childEnv.https_proxy;
  delete childEnv.all_proxy;

  const chromeProc = spawn(browserPath, [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--no-proxy-server',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1440,900',
    `http://127.0.0.1:${port}/`
  ], { stdio: ['ignore', 'pipe', 'pipe'], env: childEnv });

  let cdp = null;
  try {
    const wsUrl = await new Promise((resolve, reject) => {
      let buf = '';
      const tm = setTimeout(() => reject(new Error(`Chrome CDP startup timeout: ${buf}`)), 12000);
      const onData = (chunk) => {
        buf += chunk.toString('utf8');
        const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) {
          clearTimeout(tm);
          resolve(m[1]);
        }
      };
      chromeProc.stderr.on('data', onData);
      chromeProc.stdout.on('data', onData);
    });

    const pagesRes = await fetch(wsUrl.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '/json/list'));
    const pages = await pagesRes.json();
    const targetPage = pages.find((p) => p.type === 'page' && p.webSocketDebuggerUrl) || pages[0];
    assert.ok(targetPage?.webSocketDebuggerUrl, '必须获取到 CDP page WebSocket 地址');

    cdp = new CdpClient(targetPage.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 2,
      mobile: false
    });

    await waitFor(cdp, `Boolean(document.getElementById('ag-cm-host-settings-nav') && document.getElementById('ag-cm-host-settings-page'))`);
    await cdp.evaluate(`document.getElementById('ag-cm-host-settings-nav').click()`);
    await waitFor(cdp, `(() => {
      const pg = document.getElementById('ag-cm-host-settings-page');
      const sr = pg && pg.shadowRoot;
      const tabs = sr && sr.getElementById('ag-ns-flat-tabs');
      const pill = tabs && tabs.querySelector('.ag-glisse-thumb');
      const lens = tabs && tabs.querySelector('.ag-glisse-lens');
      return Boolean(tabs && pill && lens && pill.classList.contains('is-ready') && pill.getBoundingClientRect().width > 40);
    })()`);
    await new Promise((r) => setTimeout(r, 180));

    const exportDir = resolveScreenshotExportDir();

    // =========================================================================
    // 1. 深色主题光学结构 + 高通透透明度 + 同 Root SVG 滤镜 + 滚动透底截图 (01)
    // =========================================================================
    const darkOptics = await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-cm-host-settings-page').shadowRoot;
      const tabs = sr.getElementById('ag-ns-flat-tabs');
      const thumb = tabs.querySelector('.ag-glisse-thumb');
      const lens = tabs.querySelector('.ag-glisse-lens');
      const rim = lens.querySelector('.ag-glisse-rim');
      const activeBtn = tabs.querySelector('.ag-ns-flat-tab.is-active');
      const csTabs = getComputedStyle(tabs);
      const csThumb = getComputedStyle(thumb);
      const csLens = getComputedStyle(lens);
      const csBtn = getComputedStyle(activeBtn);
      const fid = lens.getAttribute('data-glisse-filter-id') || '';
      const filterEl = fid ? sr.getElementById(fid) : null;
      const filterInBodyEl = fid ? document.body.querySelector('#' + fid) : null;
      const dispMaps = filterEl ? Array.from(filterEl.querySelectorAll('feDisplacementMap')) : [];
      const hasDispMap = dispMaps.length > 0;
      const hasSurfaceFlood = Boolean(filterEl && filterEl.querySelector('feFlood[result="surface"][flood-opacity="1"]'));
      const hasFlatComposite = Boolean(filterEl && filterEl.querySelector('feComposite[in="SourceGraphic"][in2="surface"][operator="over"][result="flat"]'));
      const allDispUseFlat = hasDispMap && dispMaps.every((n) => n.getAttribute('in') === 'flat');
      const pr = thumb.getBoundingClientRect();
      const br = activeBtn.getBoundingClientRect();
      return {
        trackRadius: parseFloat(csTabs.borderRadius),
        thumbRadius: parseFloat(csThumb.borderRadius),
        trackBg: csTabs.backgroundColor,
        trackBackdrop: csTabs.backdropFilter || csTabs.webkitBackdropFilter || '',
        trackRimVar: tabs.style.getPropertyValue('--ag-glisse-track-rim'),
        thumbBg: csThumb.backgroundColor,
        lensBg: csLens.backgroundColor,
        lensVisibility: csLens.visibility,
        lensBackdrop: csLens.backdropFilter || csLens.webkitBackdropFilter || '',
        lensRimVar: lens.style.getPropertyValue('--ag-glisse-lens-rim'),
        hasRimEl: Boolean(rim),
        filterId: fid,
        filterInSameRoot: Boolean(filterEl),
        filterInBody: Boolean(filterInBodyEl),
        hasDispMap,
        hasSurfaceFlood,
        hasFlatComposite,
        allDispUseFlat,
        lensZIndex: Number(csLens.zIndex),
        tabZIndex: Number(csBtn.zIndex),
        thumbZIndex: Number(csThumb.zIndex),
        btnBg: csBtn.backgroundColor,
        btnColor: csBtn.color,
        alignDiff: Math.max(Math.abs(pr.left - br.left), Math.abs(pr.right - br.right), Math.abs(pr.top - br.top), Math.abs(pr.bottom - br.bottom))
      };
    })()`);

    const darkThumbColor = parseRgb(darkOptics.thumbBg);
    const darkLensColor = parseRgb(darkOptics.lensBg);
    assert.ok(darkOptics.trackRadius >= 900, `轨道必须保持药丸造型, 实际=${darkOptics.trackRadius}`);
    assert.ok(darkOptics.thumbRadius >= 900, `底层胶囊必须保持药丸造型, 实际=${darkOptics.thumbRadius}`);
    assert.match(darkOptics.trackBackdrop, /saturate\(/i, `深色轨道必须保留非 none 的 backdrop-filter 以维持 Backdrop Root, 实际=${darkOptics.trackBackdrop}`);
    assert.ok(darkOptics.trackRimVar.startsWith('url("data:image/png;base64,'), '轨道必须挂载 alongRimMap 边缘高光贴图');
    assert.ok(darkOptics.lensRimVar.startsWith('url("data:image/png;base64,'), '透镜必须挂载 rimMap 45° 物理法线高光环');
    assert.equal(darkOptics.hasRimEl, true, '透镜内部必须存在 .ag-glisse-rim 节点');
    assert.match(darkOptics.filterId, /^ag-glisse-mag-/, `深色放大镜滤镜 ID 必须使用新前缀 ag-glisse-mag-, 实际=${darkOptics.filterId}`);
    assert.equal(darkOptics.filterInSameRoot, true, 'SVG <filter> 必须挂载在与 .ag-glisse-lens 相同的 ShadowRoot 内');
    assert.equal(darkOptics.filterInBody, true, 'SVG <filter> 必须同时双挂载在 document.body，防止跨作用域解析失效');
    assert.equal(darkOptics.hasDispMap, true, 'SVG <filter> 必须包含超椭圆放大位移 <feDisplacementMap>');
    assert.equal(darkOptics.hasSurfaceFlood, true, 'P1/P2：SVG <filter> 必须包含不透明底色 feFlood[result="surface"]');
    assert.equal(darkOptics.hasFlatComposite, true, 'P1/P2：SVG <filter> 必须先把 SourceGraphic 压平到 surface 生成 flat');
    assert.equal(darkOptics.allDispUseFlat, true, 'P1/P2：全部 feDisplacementMap 必须以压平后的 flat 为输入');
    assert.equal(darkOptics.lensVisibility, 'hidden', '静止态透镜必须 visibility:hidden 零开销保证文字 100% 锐利');
    assert.match(darkOptics.lensBackdrop, new RegExp(`url\\(["']?#${darkOptics.filterId}["']?\\)`), `透镜 backdrop-filter 必须引用同 Root 滤镜, 实际=${darkOptics.lensBackdrop}`);
    assert.ok(darkOptics.lensZIndex > darkOptics.tabZIndex && darkOptics.tabZIndex > darkOptics.thumbZIndex, '层级必须满足 thumb(1) < tab文字(2) < lens凸透镜(4)');
    assert.ok(darkThumbColor && darkThumbColor.a <= 0.20, `深色底层胶囊 alpha 必须 <= 0.20, 实际=${darkThumbColor?.a}`);
    assert.ok(darkLensColor && darkLensColor.a <= 0.10, `深色透镜本体 alpha 必须 <= 0.10, 实际=${darkLensColor?.a}`);
    assert.ok(darkOptics.alignDiff <= 1.5, `首帧对齐误差必须 <= 1.5px, 实际=${darkOptics.alignDiff}`);

    // 深色页面精确滚动，让彩色徽章与渐变色带正好穿过吸顶导航栏正后方，导出截图 01
    const scroll01 = await cdp.evaluate(`(() => {
      const pg = document.getElementById('ag-cm-host-settings-page');
      const sr = pg.shadowRoot;
      const firstGroup = sr.querySelector('[data-ag-ns-flat-tab="panel"]');
      if (firstGroup && !sr.getElementById('ag-glisse-demo-vivid-strip')) {
        const strip = document.createElement('div');
        strip.id = 'ag-glisse-demo-vivid-strip';
        strip.style.cssText = 'display:grid;grid-template-columns:repeat(3,1fr);align-items:center;gap:12px;margin:0 0 14px;padding:18px 18px;min-height:76px;border-radius:14px;background:linear-gradient(125deg, #2563eb 0%, #7c3aed 34%, #10b981 68%, #f59e0b 100%);border:1px solid rgba(255,255,255,0.28);color:#fff;';
        strip.innerHTML =
          '<div style="display:flex;align-items:center;gap:8px;"><span style="padding:4px 10px;border-radius:999px;background:rgba(0,0,0,0.38);color:#fff;font-size:12px;font-weight:700;">LIVE 500Hz</span><span style="font-size:13px;font-weight:700;">高通透透底校验条</span></div>' +
          '<div style="display:flex;align-items:center;justify-content:center;gap:8px;"><span style="padding:4px 10px;border-radius:999px;background:#10b981;color:#fff;font-size:12px;font-weight:700;">QUOTA 92%</span><span style="padding:4px 10px;border-radius:999px;background:#f59e0b;color:#111;font-size:12px;font-weight:700;">PRO</span></div>' +
          '<div style="display:flex;align-items:center;justify-content:flex-end;gap:8px;"><span style="padding:4px 10px;border-radius:999px;background:#ec4899;color:#fff;font-size:12px;font-weight:700;">REFRACT</span></div>';
        firstGroup.insertBefore(strip, firstGroup.firstChild);
      }
      const tabs = sr.getElementById('ag-ns-flat-tabs');
      const strip = sr.getElementById('ag-glisse-demo-vivid-strip');
      // 查找实际可滚动容器（pg 或内部 page 容器）
      const candidates = [pg, sr.getElementById('ag-ns-root'), pg.parentElement].filter(Boolean);
      const scroller = candidates.find((el) => el.scrollHeight > el.clientHeight + 20) || pg;
      scroller.scrollTop = 0;
      const scRect = scroller.getBoundingClientRect();
      const srRect = strip.getBoundingClientRect();
      // tabs 为 position:sticky; top:14px，吸顶后其顶部停在 scRect.top + 14
      const stickyTabsTop = scRect.top + 14;
      const desiredOffset = (srRect.top - stickyTabsTop) + 8;
      scroller.scrollTop = Math.max(0, Math.round(desiredOffset));
      const trAfter = tabs.getBoundingClientRect();
      const srAfter = strip.getBoundingClientRect();
      return {
        scrollerId: scroller.id || scroller.className,
        scrollTop: scroller.scrollTop,
        tabsTop: Math.round(trAfter.top),
        tabsBottom: Math.round(trAfter.bottom),
        stripTop: Math.round(srAfter.top),
        stripBottom: Math.round(srAfter.bottom),
        overlaps: srAfter.top < trAfter.bottom && srAfter.bottom > trAfter.top
      };
    })()`);
    assert.equal(scroll01.overlaps, true, `彩色透底校验条必须真正滚入吸顶轨道正后方, 实际=${JSON.stringify(scroll01)}`);
    await new Promise((r) => setTimeout(r, 180));
    if (exportDir) {
      await capturePng(cdp, path.join(exportDir, '01-dark-glisse-sticky-translucent-over-content.png'));
    }

    // 恢复滚回顶部做后续交互验收
    await cdp.evaluate(`(() => {
      const pg = document.getElementById('ag-cm-host-settings-page');
      const sr = pg.shadowRoot;
      [pg, sr.getElementById('ag-ns-root'), pg.parentElement].forEach((el) => { if (el) el.scrollTop = 0; });
    })()`);
    await new Promise((r) => setTimeout(r, 120));

    // =========================================================================
    // 2. 点按弹簧滑动：零 style.width/height 变更 + 单帧 JS < 0.5ms + 0 空闲 rAF
    // =========================================================================
    const clickSpringRes = await cdp.evaluate(`(async () => {
      const sr = document.getElementById('ag-cm-host-settings-page').shadowRoot;
      const tabs = sr.getElementById('ag-ns-flat-tabs');
      const thumb = tabs.querySelector('.ag-glisse-thumb');
      const lens = tabs.querySelector('.ag-glisse-lens');
      const tab1 = sr.getElementById('ag-ns-flat-tab-panel');
      const tab4 = sr.getElementById('ag-ns-flat-tab-kernel');
      const startX = tab1.getBoundingClientRect().left;
      const endX = tab4.getBoundingClientRect().left;

      const initThumbW = thumb.style.width;
      const initLensW = lens.style.width;
      let widthMutations = 0;
      let btnFilterWrites = 0;

      const mo = new MutationObserver((records) => {
        for (const r of records) {
          if (r.target === thumb && thumb.style.width !== initThumbW) widthMutations++;
          if (r.target === lens && lens.style.width !== initLensW) widthMutations++;
          if (r.target.classList?.contains('ag-ns-flat-tab') && r.target.style.filter) btnFilterWrites++;
        }
      });
      mo.observe(tabs, { attributes: true, subtree: true, attributeFilter: ['style'] });

      const frameCosts = [];
      let sawMidFlight = false;
      let sawLensVisible = false;
      tab4.click();

      const t0 = performance.now();
      await new Promise((resolve) => {
        function probe() {
          const st = tabs._agGlassPillCtrl.getState();
          const px = thumb.getBoundingClientRect().left;
          if (px > startX + 12 && px < endX - 12) sawMidFlight = true;
          if (parseFloat(getComputedStyle(lens).opacity) > 0.25) sawLensVisible = true;
          if (st.lastFrameJsMs > 0) frameCosts.push(st.lastFrameJsMs);
          if (performance.now() - t0 < 560 && (tabs._agGlassPillCtrl.isAnimating() || performance.now() - t0 < 180)) {
            requestAnimationFrame(probe);
          } else {
            resolve();
          }
        }
        requestAnimationFrame(probe);
      });
      mo.disconnect();

      await new Promise((r) => setTimeout(r, 120));

      const allCtrls = [
        tabs._agGlassPillCtrl,
        ...Array.from(sr.querySelectorAll('.ag-ns-seg')).map((el) => el._agGlassPillCtrl)
      ].filter(Boolean);
      const framesBefore = allCtrls.reduce((sum, c) => sum + (c.getFrameCount?.() || 0), 0);
      await new Promise((r) => setTimeout(r, 220));
      const framesAfter = allCtrls.reduce((sum, c) => sum + (c.getFrameCount?.() || 0), 0);

      const pr = thumb.getBoundingClientRect();
      const br = tab4.getBoundingClientRect();
      frameCosts.sort((a, b) => a - b);
      const medianFrameMs = frameCosts.length ? frameCosts[Math.floor(frameCosts.length / 2)] : 0;

      return {
        sawMidFlight,
        sawLensVisible,
        widthMutations,
        btnFilterWrites,
        medianFrameMs,
        maxFrameMs: tabs._agGlassPillCtrl.getState().maxFrameJsMs,
        idleRafFrames: framesAfter - framesBefore,
        stillAnimating: tabs._agGlassPillCtrl.isAnimating(),
        lensOpacityAfterSettle: parseFloat(getComputedStyle(lens).opacity),
        alignErr: Math.max(Math.abs(pr.left - br.left), Math.abs(pr.right - br.right), Math.abs(pr.top - br.top), Math.abs(pr.bottom - br.bottom)),
        tab4Selected: tab4.getAttribute('aria-selected')
      };
    })()`);

    assert.equal(clickSpringRes.sawMidFlight, true, '点按跨多格切页必须观测到闭式弹簧滑行中途帧');
    assert.equal(clickSpringRes.sawLensVisible, true, '飞越途经中间标签时顶层水滴凸透镜必须浮起可见');
    assert.equal(clickSpringRes.widthMutations, 0, `动画帧期间严禁写 style.width 触发回流, 实际变更=${clickSpringRes.widthMutations}`);
    assert.equal(clickSpringRes.btnFilterWrites, 0, `严禁给按钮写 inline style.filter, 实际写入=${clickSpringRes.btnFilterWrites}`);
    assert.ok(clickSpringRes.medianFrameMs < 0.5, `单帧 JS 执行耗时中位数必须 < 0.5ms, 实际=${clickSpringRes.medianFrameMs.toFixed(4)}ms`);
    assert.equal(clickSpringRes.idleRafFrames, 0, `静止后 220ms 内必须为 0 空闲 rAF, 实际=${clickSpringRes.idleRafFrames}`);
    assert.equal(clickSpringRes.stillAnimating, false, '收敛后必须彻底停帧');
    assert.ok(clickSpringRes.lensOpacityAfterSettle <= 0.01, '静止落位后顶层透镜必须隐去');
    assert.ok(clickSpringRes.alignErr <= 1.5, `收敛对齐误差必须 <= 1.5px, 实际=${clickSpringRes.alignErr}`);
    assert.equal(clickSpringRes.tab4Selected, 'true');

    // =========================================================================
    // 3. 拖拽零 DOM 分组切换 + Press-to-Lift + 真光学 SVG 折射像素验证 + 截图 (02)
    // =========================================================================
    const tabCoords = await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-cm-host-settings-page').shadowRoot;
      const ids = ['panel', 'sidebar', 'visual', 'kernel', 'about'];
      const map = {};
      for (const id of ids) {
        const r = sr.getElementById('ag-ns-flat-tab-' + id).getBoundingClientRect();
        map[id] = { cx: r.left + r.width / 2, cy: r.top + r.height / 2, left: r.left, top: r.top, width: r.width, height: r.height };
      }
      const tabsRect = sr.getElementById('ag-ns-flat-tabs').getBoundingClientRect();
      return { tabs: map, bar: { x: tabsRect.left, y: tabsRect.top, width: tabsRect.width, height: tabsRect.height } };
    })()`);

    // 挂载分组 hidden 监听器和 width 变更监听器
    await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-cm-host-settings-page').shadowRoot;
      const tabs = sr.getElementById('ag-ns-flat-tabs');
      const thumb = tabs.querySelector('.ag-glisse-thumb');
      const lens = tabs.querySelector('.ag-glisse-lens');
      window.__dragAudit = { hiddenChanges: 0, widthChanges: 0, events: [], lastThumbW: thumb.style.width, lastLensW: lens.style.width, inDragMove: false };
      const groups = sr.querySelectorAll('[data-ag-ns-flat-tab]');
      window.__dragGroupMo = new MutationObserver((recs) => {
        for (const r of recs) {
          const curHidden = r.target.hidden;
          const prevHidden = r.oldValue !== null;
          if (curHidden !== prevHidden) {
            window.__dragAudit.hiddenChanges += 1;
            window.__dragAudit.events.push({ tab: r.target.getAttribute('data-ag-ns-flat-tab'), prevHidden, curHidden, ts: Math.round(performance.now()) });
          }
        }
      });
      groups.forEach((g) => window.__dragGroupMo.observe(g, { attributes: true, attributeOldValue: true, attributeFilter: ['hidden'] }));
      window.__dragStyleMo = new MutationObserver((recs) => {
        for (const r of recs) {
          if (r.target === thumb && thumb.style.width !== window.__dragAudit.lastThumbW) {
            if (window.__dragAudit.inDragMove) window.__dragAudit.widthChanges += 1;
            window.__dragAudit.lastThumbW = thumb.style.width;
          }
          if (r.target === lens && lens.style.width !== window.__dragAudit.lastLensW) {
            if (window.__dragAudit.inDragMove) window.__dragAudit.widthChanges += 1;
            window.__dragAudit.lastLensW = lens.style.width;
          }
        }
      });
      window.__dragStyleMo.observe(thumb, { attributes: true, attributeFilter: ['style'] });
      window.__dragStyleMo.observe(lens, { attributes: true, attributeFilter: ['style'] });
    })()`);

    // 3a. 按下 Tab 4 (kernel) 立即校验 Press-to-Lift（未拖动 4px 透镜已浮起，且不切换分组）
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved', x: Math.round(tabCoords.tabs.kernel.cx), y: Math.round(tabCoords.tabs.kernel.cy), button: 'none'
    });
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mousePressed', x: Math.round(tabCoords.tabs.kernel.cx), y: Math.round(tabCoords.tabs.kernel.cy), button: 'left', buttons: 1, clickCount: 1
    });
    await waitFor(cdp, `(() => {
      const sr = document.getElementById('ag-cm-host-settings-page')?.shadowRoot;
      const tabs = sr && sr.getElementById('ag-ns-flat-tabs');
      return Boolean(tabs && tabs._agGlassPillCtrl && tabs._agGlassPillCtrl.getState().lift > 0.5);
    })()`, 1500);

    const pressLiftCheck = await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-cm-host-settings-page').shadowRoot;
      const tabs = sr.getElementById('ag-ns-flat-tabs');
      const lens = tabs.querySelector('.ag-glisse-lens');
      return {
        liftedAttr: tabs.getAttribute('data-glisse-lifted'),
        lensOpacity: parseFloat(getComputedStyle(lens).opacity),
        liftVal: tabs._agGlassPillCtrl.getState().lift,
        hiddenChangesOnDown: window.__dragAudit.hiddenChanges
      };
    })()`);
    assert.equal(pressLiftCheck.liftedAttr, 'true', '按下瞬间必须立即激活 data-glisse-lifted');
    assert.ok(pressLiftCheck.liftVal > 0.5 && pressLiftCheck.lensOpacity > 0.6, `Press-to-Lift 按下瞬间透镜必须立刻浮起, lift=${pressLiftCheck.liftVal}, opacity=${pressLiftCheck.lensOpacity}`);
    assert.equal(pressLiftCheck.hiddenChangesOnDown, 0, '按下瞬间不得触碰下方分组 DOM');

    // 3b. 连续拖过 Tab 3 (visual) 到 Tab 2 (sidebar) 途中：严格 0 次下方分组 hidden 变更！
    await cdp.evaluate(`window.__dragAudit.inDragMove = true;`);
    const dragWaypoints = [
      tabCoords.tabs.visual.cx + 12,
      tabCoords.tabs.visual.cx - 10,
      (tabCoords.tabs.visual.cx + tabCoords.tabs.sidebar.cx) * 0.5,
      tabCoords.tabs.sidebar.cx
    ];
    let prevX = tabCoords.tabs.kernel.cx;
    for (const targetX of dragWaypoints) {
      for (let s = 1; s <= 5; s++) {
        const x = prevX + (targetX - prevX) * (s / 5);
        await cdp.send('Input.dispatchMouseEvent', {
          type: 'mouseMoved', x: Math.round(x), y: Math.round(tabCoords.tabs.kernel.cy), button: 'left', buttons: 1
        });
        await new Promise((r) => setTimeout(r, 12));
      }
      prevX = targetX;
    }

    const duringDragCheck = await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-cm-host-settings-page').shadowRoot;
      const tabs = sr.getElementById('ag-ns-flat-tabs');
      const sidebarTab = sr.getElementById('ag-ns-flat-tab-sidebar');
      const kernelGroup = sr.querySelector('[data-ag-ns-flat-tab="kernel"]');
      const sidebarGroup = sr.querySelector('[data-ag-ns-flat-tab="sidebar"]');
      return {
        draggingAttr: tabs.getAttribute('data-glass-dragging'),
        sidebarHovered: sidebarTab.getAttribute('data-glisse-hover'),
        hiddenChangesDuringDrag: window.__dragAudit.hiddenChanges,
        hiddenEvents: window.__dragAudit.events,
        widthChangesDuringDrag: window.__dragAudit.widthChanges,
        kernelStillVisible: kernelGroup ? !kernelGroup.hidden : false,
        sidebarStillHidden: sidebarGroup ? sidebarGroup.hidden : false
      };
    })()`);

    assert.equal(duringDragCheck.draggingAttr, 'true', '拖拽中必须标记 data-glass-dragging="true"');
    assert.equal(duringDragCheck.sidebarHovered, 'true', '拖拽途经按钮必须亮起视觉聚焦态 data-glisse-hover="true"');
    assert.equal(duringDragCheck.hiddenChangesDuringDrag, 0, `拖拽途经多格期间下方分组 hidden 变更必须严格为 0（防重排掉帧）, 实际=${duringDragCheck.hiddenChangesDuringDrag}, events=${JSON.stringify(duringDragCheck.hiddenEvents)}`);
    assert.equal(duringDragCheck.widthChangesDuringDrag, 0, `拖拽期间严禁写 style.width, 实际=${duringDragCheck.widthChangesDuringDrag}`);
    assert.equal(duringDragCheck.kernelStillVisible, true, '拖拽未松手前原页面卡片必须保持静止不变');
    assert.equal(duringDragCheck.sidebarStillHidden, true, '拖拽未松手前目标页面卡片必须尚未展开');

    // 3c. 松手 pointerup：此时才触发一次视图切换！
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased', x: Math.round(tabCoords.tabs.sidebar.cx), y: Math.round(tabCoords.tabs.sidebar.cy), button: 'left', buttons: 0, clickCount: 1
    });
    await new Promise((r) => setTimeout(r, 420));

    const afterReleaseCheck = await cdp.evaluate(`(() => {
      window.__dragGroupMo?.disconnect();
      window.__dragStyleMo?.disconnect();
      const sr = document.getElementById('ag-cm-host-settings-page').shadowRoot;
      const tabs = sr.getElementById('ag-ns-flat-tabs');
      const thumb = tabs.querySelector('.ag-glisse-thumb');
      const sidebarTab = sr.getElementById('ag-ns-flat-tab-sidebar');
      const sidebarGroup = sr.querySelector('[data-ag-ns-flat-tab="sidebar"]');
      const kernelGroup = sr.querySelector('[data-ag-ns-flat-tab="kernel"]');
      const pr = thumb.getBoundingClientRect();
      const br = sidebarTab.getBoundingClientRect();
      return {
        hiddenChangesAfterRelease: window.__dragAudit.hiddenChanges,
        sidebarSelected: sidebarTab.getAttribute('aria-selected'),
        sidebarVisible: sidebarGroup ? !sidebarGroup.hidden : false,
        kernelHidden: kernelGroup ? kernelGroup.hidden : false,
        alignErr: Math.max(Math.abs(pr.left - br.left), Math.abs(pr.right - br.right), Math.abs(pr.top - br.top), Math.abs(pr.bottom - br.bottom))
      };
    })()`);

    assert.ok(afterReleaseCheck.hiddenChangesAfterRelease >= 1, '松手后必须触发目标设置分组切换');
    assert.equal(afterReleaseCheck.sidebarSelected, 'true', '松手后必须选中第 2 标签「侧栏与对话」');
    assert.equal(afterReleaseCheck.sidebarVisible, true, '松手后必须显示 sidebar 分组');
    assert.equal(afterReleaseCheck.kernelHidden, true, '松手后必须隐藏原 kernel 分组');
    assert.ok(afterReleaseCheck.alignErr <= 1.5, `松手落槽对齐误差 <= 1.5px, 实际=${afterReleaseCheck.alignErr}`);

    // 3d. 导出深色高清特写截图 (02) + 实测像素验证 Shadow DOM SVG <feDisplacementMap> 真折射生效！
    await cdp.evaluate(`(() => {
      const pg = document.getElementById('ag-cm-host-settings-page');
      const sr = pg.shadowRoot;
      sr.getElementById('ag-ns-flat-tab-panel').click();
      const tabs = sr.getElementById('ag-ns-flat-tabs');
      const strip = sr.getElementById('ag-glisse-demo-vivid-strip');
      const scroller = [pg, sr.getElementById('ag-ns-root'), pg.parentElement].find((el) => el && el.scrollHeight > el.clientHeight + 20) || pg;
      scroller.scrollTop = 0;
      if (tabs && strip) {
        const stickyTabsTop = scroller.getBoundingClientRect().top + 14;
        scroller.scrollTop = Math.max(0, Math.round((strip.getBoundingClientRect().top - stickyTabsTop) + 8));
      }
    })()`);
    await new Promise((r) => setTimeout(r, 380));

    const barNow = await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-cm-host-settings-page').shadowRoot;
      const tabs = sr.getElementById('ag-ns-flat-tabs');
      const b1 = sr.getElementById('ag-ns-flat-tab-panel').getBoundingClientRect();
      const b2 = sr.getElementById('ag-ns-flat-tab-sidebar').getBoundingClientRect();
      const b3 = sr.getElementById('ag-ns-flat-tab-visual').getBoundingClientRect();
      const tr = tabs.getBoundingClientRect();
      return {
        p1: { cx: b1.left + b1.width / 2, cy: b1.top + b1.height / 2 },
        pMid: { cx: b2.right + 2, cy: b2.top + b2.height / 2 },
        clip: { x: Math.max(0, Math.round(tr.left - 24)), y: Math.max(0, Math.round(tr.top - 26)), width: Math.round(tr.width + 48), height: Math.round(tr.height + 72) }
      };
    })()`);

    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved', x: Math.round(barNow.p1.cx), y: Math.round(barNow.p1.cy), button: 'none'
    });
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mousePressed', x: Math.round(barNow.p1.cx), y: Math.round(barNow.p1.cy), button: 'left', buttons: 1, clickCount: 1
    });
    for (let s = 1; s <= 10; s++) {
      const x = barNow.p1.cx + (barNow.pMid.cx - barNow.p1.cx) * (s / 10);
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved', x: Math.round(x), y: Math.round(barNow.p1.cy), button: 'left', buttons: 1
      });
      await new Promise((r) => setTimeout(r, 14));
    }
    await new Promise((r) => setTimeout(r, 100));

    // 拍带 SVG 折射滤镜的高清特写截图 (02)
    const bufWithSvgFilter = await capturePng(cdp, exportDir ? path.join(exportDir, '02-dark-glisse-lifted-waterdrop-lens-refracting-text.png') : null, barNow.clip);
    const lensClip = await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-cm-host-settings-page').shadowRoot;
      const lr = sr.querySelector('#ag-ns-flat-tabs .ag-glisse-lens').getBoundingClientRect();
      return { x: Math.round(lr.left), y: Math.round(lr.top), width: Math.round(lr.width), height: Math.round(lr.height) };
    })()`);
    const lensShotOn = await capturePngBuffer(cdp, lensClip);
    await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-cm-host-settings-page').shadowRoot;
      const lens = sr.querySelector('#ag-ns-flat-tabs .ag-glisse-lens');
      window.__savedLensFilter = lens.style.getPropertyValue('--ag-glisse-lens-filter');
      lens.style.setProperty('--ag-glisse-lens-filter', 'brightness(1.04) saturate(1.55)');
    })()`);
    await new Promise((r) => setTimeout(r, 40));
    const lensShotOff = await capturePngBuffer(cdp, lensClip);
    await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-cm-host-settings-page').shadowRoot;
      const lens = sr.querySelector('#ag-ns-flat-tabs .ag-glisse-lens');
      if (window.__savedLensFilter) lens.style.setProperty('--ag-glisse-lens-filter', window.__savedLensFilter);
    })()`);

    assert.equal(Buffer.compare(lensShotOn, lensShotOff) !== 0, true, 'Shadow DOM 下 SVG <feDisplacementMap> 必须产生真实像素级光学折射差异（而非无效滤镜）');

    // 松手并回到面板顶部
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased', x: Math.round(barNow.pMid.cx), y: Math.round(barNow.pMid.cy), button: 'left', buttons: 0, clickCount: 1
    });
    await new Promise((r) => setTimeout(r, 380));
    await cdp.evaluate(`(() => {
      const pg = document.getElementById('ag-cm-host-settings-page');
      pg.shadowRoot.getElementById('ag-ns-flat-tab-panel').click();
    })()`);
    await new Promise((r) => setTimeout(r, 350));

    // =========================================================================
    // 4. 分段胶囊 .ag-ns-seg 拖拽零重排 + 高通透验证
    // =========================================================================
    const segCoords = await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-cm-host-settings-page').shadowRoot;
      const seg = sr.querySelector('[data-ag-ns-seg="topbarUsageStyle"]');
      seg.scrollIntoView({ block: 'center' });
      const b1 = sr.getElementById('ag-ns-btn-topbar-usage-capsule').getBoundingClientRect();
      const b3 = sr.getElementById('ag-ns-btn-topbar-usage-off').getBoundingClientRect();
      return {
        b1: { cx: b1.left + b1.width / 2, cy: b1.top + b1.height / 2 },
        b3: { cx: b3.left + b3.width / 2, cy: b3.top + b3.height / 2 }
      };
    })()`);

    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved', x: Math.round(segCoords.b1.cx), y: Math.round(segCoords.b1.cy), button: 'none'
    });
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mousePressed', x: Math.round(segCoords.b1.cx), y: Math.round(segCoords.b1.cy), button: 'left', buttons: 1, clickCount: 1
    });
    for (let s = 1; s <= 10; s++) {
      const x = segCoords.b1.cx + (segCoords.b3.cx - segCoords.b1.cx) * (s / 10);
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved', x: Math.round(x), y: Math.round(segCoords.b1.cy), button: 'left', buttons: 1
      });
      await new Promise((r) => setTimeout(r, 12));
    }
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased', x: Math.round(segCoords.b3.cx), y: Math.round(segCoords.b3.cy), button: 'left', buttons: 0, clickCount: 1
    });
    await new Promise((r) => setTimeout(r, 400));

    const segRes = await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-cm-host-settings-page').shadowRoot;
      const seg = sr.querySelector('[data-ag-ns-seg="topbarUsageStyle"]');
      const ind = seg.querySelector('.ag-ns-seg-indicator');
      const lens = seg.querySelector('.ag-glisse-lens');
      const offBtn = sr.getElementById('ag-ns-btn-topbar-usage-off');
      const ir = ind.getBoundingClientRect();
      const br = offBtn.getBoundingClientRect();
      return {
        offChecked: offBtn.getAttribute('aria-checked'),
        savedHit: (window.__glassSavedPayloads || []).some((p) => p && (p.topbarUsageStyle === 'off' || p.uiPreferences?.topbarUsageStyle === 'off')),
        hasLens: Boolean(lens && lens.getAttribute('data-glisse-filter-id')),
        alignErr: Math.max(Math.abs(ir.left - br.left), Math.abs(ir.right - br.right), Math.abs(ir.top - br.top), Math.abs(ir.bottom - br.bottom))
      };
    })()`);
    assert.equal(segRes.offChecked, 'true', '分段胶囊拖拽松手后必须切到「隐藏」');
    assert.equal(segRes.savedHit, true, '分段胶囊拖拽松手后必须触发真实设置保存');
    assert.equal(segRes.hasLens, true, '分段胶囊必须具备同 Root 光学折射透镜');
    assert.ok(segRes.alignErr <= 1.5, `分段胶囊对齐误差 <= 1.5px, 实际=${segRes.alignErr}`);

    // 切回五槽位胶囊
    await cdp.evaluate(`document.getElementById('ag-cm-host-settings-page').shadowRoot.getElementById('ag-ns-btn-topbar-usage-capsule').click()`);
    await new Promise((r) => setTimeout(r, 340));

    // =========================================================================
    // 5. 浅色主题高通透冰晶玻璃 + 滚动透底截图 (03) + 浅色水滴折射特写截图 (04)
    // =========================================================================
    const scroll03 = await cdp.evaluate(`(() => {
      document.documentElement.classList.add('light-theme', 'light');
      document.documentElement.setAttribute('data-theme', 'light');
      const pg = document.getElementById('ag-cm-host-settings-page');
      const sr = pg.shadowRoot;
      pg.setAttribute('data-theme', 'light');
      pg.setAttribute('data-panel-tone', 'light');
      const tabs = sr.getElementById('ag-ns-flat-tabs');
      const strip = sr.getElementById('ag-glisse-demo-vivid-strip');
      const scroller = [pg, sr.getElementById('ag-ns-root'), pg.parentElement].find((el) => el && el.scrollHeight > el.clientHeight + 20) || pg;
      scroller.scrollTop = 0;
      if (tabs && strip) {
        const stickyTabsTop = scroller.getBoundingClientRect().top + 14;
        scroller.scrollTop = Math.max(0, Math.round((strip.getBoundingClientRect().top - stickyTabsTop) + 8));
      }
      const trAfter = tabs.getBoundingClientRect();
      const srAfter = strip.getBoundingClientRect();
      return {
        scrollTop: scroller.scrollTop,
        overlaps: srAfter.top < trAfter.bottom && srAfter.bottom > trAfter.top
      };
    })()`);
    assert.equal(scroll03.overlaps, true, `浅色主题彩色透底校验条必须滚入吸顶轨道正后方, 实际=${JSON.stringify(scroll03)}`);
    await waitFor(cdp, `(() => {
      const sr = document.getElementById('ag-cm-host-settings-page')?.shadowRoot;
      const btn = sr && sr.querySelector('#ag-ns-flat-tabs .ag-ns-flat-tab.is-active');
      return Boolean(btn && getComputedStyle(btn).color === 'rgb(15, 23, 42)');
    })()`);
    await new Promise((r) => setTimeout(r, 180));

    const lightOptics = await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-cm-host-settings-page').shadowRoot;
      const tabs = sr.getElementById('ag-ns-flat-tabs');
      const thumb = tabs.querySelector('.ag-glisse-thumb');
      const lens = tabs.querySelector('.ag-glisse-lens');
      const activeBtn = tabs.querySelector('.ag-ns-flat-tab.is-active');
      const csTabs = getComputedStyle(tabs);
      const csThumb = getComputedStyle(thumb);
      const csLens = getComputedStyle(lens);
      return {
        trackBg: csTabs.backgroundColor,
        trackBackdrop: csTabs.backdropFilter || csTabs.webkitBackdropFilter || '',
        thumbBg: csThumb.backgroundColor,
        thumbBackdrop: csThumb.backdropFilter || csThumb.webkitBackdropFilter || '',
        lensBg: csLens.backgroundColor,
        btnColor: getComputedStyle(activeBtn).color
      };
    })()`);

    const lightTrackColor = parseRgb(lightOptics.trackBg);
    const lightThumbColor = parseRgb(lightOptics.thumbBg);
    const lightLensColor = parseRgb(lightOptics.lensBg);
    assert.match(lightOptics.trackBackdrop, /saturate\(/i, `浅色轨道必须保留非 none 的恒等 backdrop-filter 以维持 Backdrop Root（零模糊零变灰）, 实际=${lightOptics.trackBackdrop}`);
    assert.doesNotMatch(lightOptics.trackBackdrop, /blur\(/i, `浅色轨道不得使用 blur() 避免白底发灰, 实际=${lightOptics.trackBackdrop}`);
    assert.ok(lightTrackColor && lightTrackColor.a === 0, `浅色底槽必须完全透明透出纯白底色, 实际=${lightOptics.trackBg}`);
    assert.ok(lightThumbColor && lightThumbColor.a === 0, `浅色底层胶囊必须完全透明只留玻璃边缘, 实际=${lightOptics.thumbBg}`);
    assert.ok(lightLensColor && lightLensColor.a === 0, `浅色透镜本体必须完全透明, 实际=${lightOptics.lensBg}`);

    if (exportDir) {
      await capturePng(cdp, path.join(exportDir, '03-light-glisse-sticky-translucent-and-lens.png'));
    }

    // 浅色水滴透镜拖拽滑过标签文字交界特写截图 (04)
    const lightBarNow = await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-cm-host-settings-page').shadowRoot;
      const tabs = sr.getElementById('ag-ns-flat-tabs');
      const b1 = sr.getElementById('ag-ns-flat-tab-panel').getBoundingClientRect();
      const b2 = sr.getElementById('ag-ns-flat-tab-sidebar').getBoundingClientRect();
      const tr = tabs.getBoundingClientRect();
      return {
        p1: { cx: b1.left + b1.width / 2, cy: b1.top + b1.height / 2 },
        pMid: { cx: b2.right + 2, cy: b2.top + b2.height / 2 },
        clip: { x: Math.max(0, Math.round(tr.left - 24)), y: Math.max(0, Math.round(tr.top - 26)), width: Math.round(tr.width + 48), height: Math.round(tr.height + 72) }
      };
    })()`);

    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved', x: Math.round(lightBarNow.p1.cx), y: Math.round(lightBarNow.p1.cy), button: 'none'
    });
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mousePressed', x: Math.round(lightBarNow.p1.cx), y: Math.round(lightBarNow.p1.cy), button: 'left', buttons: 1, clickCount: 1
    });
    for (let s = 1; s <= 10; s++) {
      const x = lightBarNow.p1.cx + (lightBarNow.pMid.cx - lightBarNow.p1.cx) * (s / 10);
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved', x: Math.round(x), y: Math.round(lightBarNow.p1.cy), button: 'left', buttons: 1
      });
      await new Promise((r) => setTimeout(r, 14));
    }
    await new Promise((r) => setTimeout(r, 100));
    if (exportDir) {
      await capturePng(cdp, path.join(exportDir, '04-light-glisse-lifted-waterdrop-lens-closeup.png'), lightBarNow.clip);
    }
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased', x: Math.round(lightBarNow.pMid.cx), y: Math.round(lightBarNow.pMid.cy), button: 'left', buttons: 0, clickCount: 1
    });
    await new Promise((r) => setTimeout(r, 360));

    // =========================================================================
    // 6. Issue #313-1 浅色主题风险二次确认弹窗（.ag-ac-modal-card）实心纯白底修复验证 + 截图 (05)
    // =========================================================================
    await cdp.evaluate(`(() => {
      const pg = document.getElementById('ag-cm-host-settings-page');
      const sr = pg.shadowRoot;
      sr.getElementById('ag-ns-flat-tab-visual').click();
      pg.scrollTop = 0;
    })()`);
    await new Promise((r) => setTimeout(r, 260));

    await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-cm-host-settings-page').shadowRoot;
      const sw = sr.getElementById('ag-ns-sw-nextPromptEnabled');
      if (sw) sw.click();
    })()`);

    await waitFor(cdp, `(() => {
      const sr = document.getElementById('ag-cm-host-settings-page')?.shadowRoot;
      const modal = sr && sr.getElementById('ag-ns-direct-query-confirm');
      return Boolean(modal && !modal.hidden);
    })()`);
    await new Promise((r) => setTimeout(r, 180));

    const modalAudit = await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-cm-host-settings-page').shadowRoot;
      const modal = sr.getElementById('ag-ns-direct-query-confirm');
      const card = modal.querySelector('.ag-ac-modal-card');
      const title = modal.querySelector('.ag-ac-modal-title');
      const body = modal.querySelector('.ag-ac-modal-body');
      const badge = modal.querySelector('.ag-ac-modal-badge-risk');
      const csCard = getComputedStyle(card);
      const csTitle = getComputedStyle(title);
      const csBody = getComputedStyle(body);
      const csBadge = getComputedStyle(badge);
      return {
        hidden: modal.hidden,
        cardBg: csCard.backgroundColor,
        cardBorder: csCard.borderColor,
        titleColor: csTitle.color,
        bodyColor: csBody.color,
        badgeColor: csBadge.color,
        badgeBg: csBadge.backgroundColor
      };
    })()`);

    assert.equal(modalAudit.hidden, false, '点击下一句预测开关应弹出风险二次确认弹窗');
    const cardBgRgb = parseRgb(modalAudit.cardBg);
    assert.deepEqual(cardBgRgb, { r: 255, g: 255, b: 255, a: 1 }, `浅色确认弹窗 .ag-ac-modal-card 背景必须为纯白实心 rgb(255, 255, 255) (alpha=1), 实际=${modalAudit.cardBg}`);

    const bodyFgRgb = parseRgb(modalAudit.bodyColor);
    const titleFgRgb = parseRgb(modalAudit.titleColor);
    const bodyContrast = contrastRatio(bodyFgRgb, cardBgRgb);
    const titleContrast = contrastRatio(titleFgRgb, cardBgRgb);
    assert.ok(bodyContrast >= 10, `浅色确认弹窗正文对比度必须 >= 10:1, 实际=${bodyContrast.toFixed(2)}:1`);
    assert.ok(titleContrast >= 14, `浅色确认弹窗标题对比度必须 >= 14:1, 实际=${titleContrast.toFixed(2)}:1`);

    if (exportDir) {
      await capturePng(cdp, path.join(exportDir, '05-light-modal-solid-white-fixed-issue313.png'));
    }

    assert.deepEqual(cdp.exceptions, [], `测试全程不得抛出未捕获页面异常: ${JSON.stringify(cdp.exceptions)}`);
  } finally {
    if (cdp) cdp.close();
    try { chromeProc.kill(); } catch { }
    await new Promise((r) => setTimeout(r, 150));
    try { server.close(); } catch { }
    try { fs.rmSync(runTmpDir, { recursive: true, force: true }); } catch { }
  }
});

// =========================================================================
// 回归单元测试 1：buildGlisseMagnifierMap 超椭圆球冠凸透镜位移场数学性质验证
// =========================================================================
test('buildGlisseMagnifierMap 超椭圆球冠放大位移场：中心放大 R<128、无 0/255 截断、C1 边界连续与解析精度', () => {
  const buildMagnifierMap = bindLiquidGlassPillTabs.buildMagnifierMap;
  assert.equal(typeof buildMagnifierMap, 'function', 'bindLiquidGlassPillTabs.buildMagnifierMap 必须导出');

  const captures = [];
  const fakeDoc = {
    createElement(tag) {
      assert.equal(tag, 'canvas');
      let imgData = null;
      return {
        width: 0,
        height: 0,
        getContext() {
          return {
            createImageData(w, h) {
              return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
            },
            putImageData(img) {
              imgData = img;
            }
          };
        },
        toDataURL() {
          captures.push({ cols: imgData.width, rows: imgData.height, rgba: new Uint8ClampedArray(imgData.data) });
          return `data:image/png;base64,FAKE_${captures.length}`;
        }
      };
    }
  };

  // (A) 完整深色配方：中心球冠 1.24x + 边缘 Snell 挤压
  const w = 140;
  const h = 34;
  const r = 17;
  const fullCfg = { zoom: 1.24, squeeze: 1.6, bezel: 11, superellipse: 2.6, density: 2 };
  const mapFull = buildMagnifierMap(fakeDoc, w, h, r, fullCfg);
  assert.ok(mapFull && mapFull.url.startsWith('data:image/png;base64,'), '必须生成合法位移图对象');
  const capFull = captures[captures.length - 1];
  const { cols, rows, rgba } = capFull;
  const pxAt = (col, row) => {
    const o = (row * cols + col) * 4;
    return { r: rgba[o], g: rgba[o + 1], b: rgba[o + 2], a: rgba[o + 3] };
  };

  // 1. 中心像素接近零位移（对称四像素均值精确为 128）
  const cColL = Math.floor(cols / 2) - 1;
  const cColR = Math.floor(cols / 2);
  const cRowT = Math.floor(rows / 2) - 1;
  const cRowB = Math.floor(rows / 2);
  const centerAvgR = (pxAt(cColL, cRowT).r + pxAt(cColR, cRowT).r + pxAt(cColL, cRowB).r + pxAt(cColR, cRowB).r) / 4;
  const centerAvgG = (pxAt(cColL, cRowT).g + pxAt(cColR, cRowT).g + pxAt(cColL, cRowB).g + pxAt(cColR, cRowB).g) / 4;
  assert.ok(Math.abs(centerAvgR - 128) <= 0.5, `中心像素 R 均值必须为 128, 实际=${centerAvgR}`);
  assert.ok(Math.abs(centerAvgG - 128) <= 0.5, `中心像素 G 均值必须为 128, 实际=${centerAvgG}`);

  // 2. x = +halfW/2, y = 0 处必须向中心采样（R < 128 代表 dx < 0 = 放大）；对称左侧 R > 128
  const qRightCol = Math.floor(cols * 0.75);
  const qLeftCol = Math.floor(cols * 0.25);
  const midRow = Math.floor(rows * 0.5);
  assert.ok(pxAt(qRightCol, midRow).r < 128, `x=+halfW/2 处 R 必须 < 128（向中心放大采样）, 实际=${pxAt(qRightCol, midRow).r}`);
  assert.ok(pxAt(qLeftCol, midRow).r > 128, `x=-halfW/2 处 R 必须 > 128（对称向中心放大采样）, 实际=${pxAt(qLeftCol, midRow).r}`);

  // 3. 胶囊外角像素严格零位移（R=G=128）
  const cornerPx = pxAt(0, 0);
  assert.equal(cornerPx.r, 128, '胶囊外角像素 R 必须为 128');
  assert.equal(cornerPx.g, 128, '胶囊外角像素 G 必须为 128');

  // 4. 全图无 0 / 255 截断（S 留有 4% 余量）
  for (let i = 0; i < cols * rows; i++) {
    const rv = rgba[i * 4];
    const gv = rgba[i * 4 + 1];
    assert.ok(rv > 0 && rv < 255, `R 通道不得出现 0/255 截断, idx=${i}, rv=${rv}`);
    assert.ok(gv > 0 && gv < 255, `G 通道不得出现 0/255 截断, idx=${i}, gv=${gv}`);
  }

  // 5. C1 边界连续性：沿中线向右逼近右端边界（col = cols-1），相邻像素位移跳变温和且边界内侧像素收敛到零位移附近
  const nearEdgePx = pxAt(cols - 1, midRow);
  const nearEdgeDx = mapFull.scale * (nearEdgePx.r / 255 - 0.5);
  assert.ok(Math.abs(nearEdgeDx) < 0.35, `贴近外缘像素位移必须连续趋近于 0（无环状断层）, 实际=${nearEdgeDx.toFixed(4)}px`);

  // (B) 纯球冠公式精度验证（squeeze=0）：反推位移与解析式 -x*alpha*(1-rho^2)^2 误差 < 0.1px
  const pureCfg = { zoom: 1.24, squeeze: 0, bezel: 11, superellipse: 2.6, density: 2 };
  const mapPure = buildMagnifierMap(fakeDoc, w, h, r, pureCfg);
  const capPure = captures[captures.length - 1];
  const sampleCol = Math.floor(capPure.cols * 0.75);
  const sampleRow = Math.floor(capPure.rows * 0.5);
  const sx = ((sampleCol + 0.5) / capPure.cols) * w - w * 0.5;
  const sy = ((sampleRow + 0.5) / capPure.rows) * h - h * 0.5;
  const u = Math.abs(sx) / (w * 0.5);
  const v = Math.abs(sy) / (h * 0.5);
  const rho = Math.pow(Math.pow(u, 2.6) + Math.pow(v, 2.6), 1 / 2.6);
  const expectedDx = -sx * (1 - 1 / 1.24) * Math.pow(1 - rho * rho, 2);
  const encodedR = capPure.rgba[(sampleRow * capPure.cols + sampleCol) * 4];
  const decodedDx = mapPure.scale * (encodedR / 255 - 0.5);
  assert.ok(Math.abs(decodedDx - expectedDx) < 0.1, `反推位移与解析式误差必须 < 0.1px, expected=${expectedDx.toFixed(4)}, decoded=${decodedDx.toFixed(4)}`);
});

// =========================================================================
// 轻量指针/窗口事件测试夹具（覆盖 D1/D2/D3/D4/D10）
// =========================================================================
function createFakeTrackEnv(options = {}) {
  const winListeners = [];
  const timers = [];
  let timerSeq = 0;
  let nowClock = 1000;

  const makeStyle = () => ({
    _props: new Map(),
    setProperty(k, v) { this._props.set(k, String(v)); this[k] = String(v); },
    getPropertyValue(k) { return this._props.get(k) || this[k] || ''; }
  });

  const makeClassList = () => {
    const s = new Set();
    return {
      add: (...a) => a.forEach((n) => s.add(n)),
      remove: (...a) => a.forEach((n) => s.delete(n)),
      contains: (n) => s.has(n)
    };
  };

  const makeNode = (tag, rect, parent = null) => {
    const listeners = [];
    const attrs = new Map();
    const children = [];
    const node = {
      tagName: tag,
      parentElement: parent,
      children,
      firstChild: null,
      className: '',
      classList: makeClassList(),
      style: makeStyle(),
      isConnected: true,
      hidden: false,
      disabled: false,
      clientLeft: 0,
      clientTop: 0,
      offsetWidth: rect.width,
      offsetHeight: rect.height,
      offsetLeft: rect.left,
      offsetTop: rect.top,
      capturedIds: [],
      releasedIds: [],
      clickCalls: 0,
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); },
      getBoundingClientRect() { return { ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height }; },
      appendChild(ch) {
        ch.parentElement = node;
        children.push(ch);
        if (!node.firstChild) node.firstChild = ch;
        return ch;
      },
      insertBefore(ch, ref) {
        ch.parentElement = node;
        const idx = children.indexOf(ref);
        if (idx >= 0) children.splice(idx, 0, ch);
        else children.unshift(ch);
        node.firstChild = children[0] || null;
        return ch;
      },
      contains(target) {
        let cur = target;
        while (cur) {
          if (cur === node) return true;
          cur = cur.parentElement;
        }
        return false;
      },
      closest(sel) {
        let cur = node;
        while (cur) {
          if (sel && sel.includes('ag-ns-flat-tab') && cur.classList.contains('ag-ns-flat-tab')) return cur;
          if (sel && sel.includes('ag-ns-seg-btn') && cur.classList.contains('ag-ns-seg-btn')) return cur;
          cur = cur.parentElement;
        }
        return null;
      },
      addEventListener(type, fn, capture = false) {
        listeners.push({ type, fn, capture: Boolean(capture) });
      },
      removeEventListener(type, fn, capture = false) {
        const cap = Boolean(capture);
        for (let i = listeners.length - 1; i >= 0; i--) {
          if (listeners[i].type === type && listeners[i].fn === fn && listeners[i].capture === cap) {
            listeners.splice(i, 1);
          }
        }
      },
      _listeners: listeners,
      setPointerCapture(id) { node.capturedIds.push(id); },
      releasePointerCapture(id) { node.releasedIds.push(id); },
      hasPointerCapture(id) { return node.capturedIds.includes(id) && !node.releasedIds.includes(id); },
      click() {
        node.clickCalls += 1;
        dispatchBubbleEvent(node, { type: 'click', isTrusted: false, detail: 0 });
      }
    };
    return node;
  };

  const dispatchBubbleEvent = (target, init) => {
    const chain = [];
    let cur = target;
    while (cur) {
      chain.push(cur);
      cur = cur.parentElement;
    }
    const ev = {
      type: init.type,
      target,
      isTrusted: init.isTrusted !== undefined ? init.isTrusted : true,
      detail: init.detail !== undefined ? init.detail : 1,
      button: init.button !== undefined ? init.button : 0,
      pointerId: init.pointerId !== undefined ? init.pointerId : 1,
      clientX: init.clientX || 0,
      clientY: init.clientY || 0,
      defaultPrevented: false,
      propagationStopped: false,
      immediateStopped: false,
      composedPath: () => chain.slice(),
      preventDefault() { ev.defaultPrevented = true; },
      stopPropagation() { ev.propagationStopped = true; },
      stopImmediatePropagation() { ev.propagationStopped = true; ev.immediateStopped = true; }
    };
    // 1. window 捕获阶段
    for (const item of winListeners.slice()) {
      if (item.type === ev.type && item.capture) {
        item.fn(ev);
        if (ev.immediateStopped) return ev;
      }
    }
    if (ev.propagationStopped) return ev;
    // 2. 节点捕获阶段（自顶向下）
    for (let i = chain.length - 1; i >= 0; i--) {
      for (const item of chain[i]._listeners.slice()) {
        if (item.type === ev.type && item.capture) {
          item.fn(ev);
          if (ev.immediateStopped) return ev;
        }
      }
      if (ev.propagationStopped) return ev;
    }
    // 3. 节点冒泡阶段（自底向上）
    for (let i = 0; i < chain.length; i++) {
      for (const item of chain[i]._listeners.slice()) {
        if (item.type === ev.type && !item.capture) {
          item.fn(ev);
          if (ev.immediateStopped) return ev;
        }
      }
      if (ev.propagationStopped) return ev;
    }
    return ev;
  };

  const win = {
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: false, addEventListener() { }, removeEventListener() { } }),
    requestAnimationFrame: null,
    cancelAnimationFrame() { },
    setTimeout(fn, delay) {
      const id = ++timerSeq;
      timers.push({ id, fn, runAt: nowClock + (delay || 0), cleared: false });
      return id;
    },
    clearTimeout(id) {
      const t = timers.find((x) => x.id === id);
      if (t) t.cleared = true;
    },
    addEventListener(type, fn, capture = false) {
      winListeners.push({ type, fn, capture: Boolean(capture) });
    },
    removeEventListener(type, fn, capture = false) {
      const cap = Boolean(capture);
      for (let i = winListeners.length - 1; i >= 0; i--) {
        if (winListeners[i].type === type && winListeners[i].fn === fn && winListeners[i].capture === cap) {
          winListeners.splice(i, 1);
        }
      }
    }
  };

  const doc = {
    defaultView: win,
    body: makeNode('BODY', { left: 0, top: 0, width: 1440, height: 920 }),
    createElement(tag) { return makeNode(String(tag).toUpperCase(), { left: 0, top: 0, width: 0, height: 0 }); }
  };

  const parentEl = makeNode('DIV', { left: 450, top: 100, width: 740, height: 80 }, doc.body);
  doc.body.appendChild(parentEl);
  const trackEl = makeNode('DIV', { left: 457, top: 107, width: 720, height: 42 }, parentEl);
  trackEl.ownerDocument = doc;
  parentEl.appendChild(trackEl);

  const itemClass = options.seg ? 'ag-ns-seg-btn' : 'ag-ns-flat-tab';
  const btn0 = makeNode('BUTTON', { left: 461, top: 111, width: 140, height: 34 }, trackEl);
  btn0.classList.add(itemClass, 'is-active');
  btn0.setAttribute('aria-selected', 'true');
  const btn1 = makeNode('BUTTON', { left: 603, top: 111, width: 140, height: 34 }, trackEl);
  btn1.classList.add(itemClass);
  btn1.setAttribute('aria-selected', 'false');
  trackEl.appendChild(btn0);
  trackEl.appendChild(btn1);

  trackEl.querySelectorAll = (sel) => {
    if (sel && (sel.includes('ag-ns-flat-tab') || sel.includes('ag-ns-seg-btn'))) return [btn0, btn1];
    return [];
  };
  trackEl.querySelector = (sel) => {
    if (sel && sel.includes('ag-glisse-lens')) return trackEl.children.find((c) => c.className.includes('ag-glisse-lens')) || null;
    if (sel && sel.includes('ag-ns-glass-pill')) return trackEl.children.find((c) => c.className.includes('ag-ns-glass-pill')) || null;
    if (sel && sel.includes('ag-ns-seg-indicator')) return trackEl.children.find((c) => c.className.includes('ag-ns-seg-indicator')) || null;
    return null;
  };

  const backdropEl = makeNode('DIV', { left: 0, top: 0, width: 1440, height: 920 }, doc.body);
  const closeBtnEl = makeNode('BUTTON', { left: 1187, top: 109, width: 28, height: 28 }, doc.body);
  doc.body.appendChild(backdropEl);
  doc.body.appendChild(closeBtnEl);

  const flushTimers = () => {
    for (const t of timers.slice()) {
      if (!t.cleared && t.runAt <= nowClock) {
        t.cleared = true;
        t.fn();
      }
    }
  };

  return {
    win, doc, parentEl, trackEl, btn0, btn1, backdropEl, closeBtnEl, winListeners,
    dispatchBubbleEvent, flushTimers,
    advanceClock(ms) { nowClock += ms; },
    getNow: () => nowClock
  };
}

// =========================================================================
// 回归单元测试 2：commitSelection 不向 trackEl 外泄漏合成 click + D1 捕获策略 + setOptions
// =========================================================================
test('commitSelection（D1/D4）：有 onSelect 不派发 btn.click，无 onSelect 合成 click 不漏出 trackEl，且 setOptions 正确合并', () => {
  // Case A：flat tabs 模式（先绑定无 onSelect，再通过 setOptions 合并 onSelect）
  const envA = createFakeTrackEnv({ seg: false });
  const origPerfNow = performance.now.bind(performance);
  performance.now = envA.getNow;
  try {
    let parentClicks = 0;
    envA.parentEl.addEventListener('click', () => { parentClicks += 1; }, false);
    const selected = [];
    const ctrl1 = bindLiquidGlassPillTabs(envA.trackEl, {
      itemSelector: '.ag-ns-flat-tab',
      pillClass: 'ag-ns-glass-pill',
      readyTrackClass: 'has-glass-pill'
    });
    const ctrl2 = bindLiquidGlassPillTabs(envA.trackEl, {
      itemSelector: '.ag-ns-flat-tab',
      pillClass: 'ag-ns-glass-pill',
      readyTrackClass: 'has-glass-pill',
      containClicks: true,
      onSelect: (btn, meta) => selected.push({ btn, meta })
    });
    assert.equal(ctrl1, ctrl2, '重复绑定应返回同一实例并合并 setOptions');

    // pointerdown 在 btn1 上按下，必须立即建立 setPointerCapture
    envA.dispatchBubbleEvent(envA.btn1, { type: 'pointerdown', pointerId: 7, clientX: 650, clientY: 128 });
    assert.deepEqual(envA.trackEl.capturedIds, [7], 'D1：pointerdown 必须立即对 trackEl 调用 setPointerCapture');

    // pointerup 释放：不得手动调用 releasePointerCapture，且同步阶段尚未触发 onSelect（setTimeout 0 延后）
    envA.dispatchBubbleEvent(envA.trackEl, { type: 'pointerup', pointerId: 7, clientX: 650, clientY: 128 });
    assert.deepEqual(envA.trackEl.releasedIds, [], 'D1：pointerup 期间严禁手动 releasePointerCapture');
    assert.equal(envA.btn1.clickCalls, 0, 'D4：传入 onSelect 时绝不得调用合成 btn.click()');
    assert.equal(selected.length, 0, 'D4：默认 deferSelect 下 onSelect 应延后到当前点击周期之后');
    envA.flushTimers();
    assert.equal(selected.length, 1, 'D4：setTimeout 0 触发后必须执行 onSelect');
    assert.equal(selected[0].btn, envA.btn1);
    assert.equal(selected[0].meta.source, 'tap');
    assert.equal(parentClicks, 0, 'D4：不得向 trackEl 之外冒泡任何 click');
    ctrl1.destroy();
  } finally {
    performance.now = origPerfNow;
  }

  // Case B：seg 控件模式（无 onSelect，走合成 btn.click 但被 containClick 严格收口在 trackEl 内）
  const envB = createFakeTrackEnv({ seg: true });
  performance.now = envB.getNow;
  try {
    let trackClicks = 0;
    let parentClicks = 0;
    envB.trackEl.addEventListener('click', () => { trackClicks += 1; }, false);
    envB.parentEl.addEventListener('click', () => { parentClicks += 1; }, false);
    const ctrl = bindLiquidGlassPillTabs(envB.trackEl, {
      itemSelector: '.ag-ns-seg-btn',
      pillClass: 'ag-ns-seg-indicator',
      readyTrackClass: 'has-slider'
    });
    envB.dispatchBubbleEvent(envB.btn1, { type: 'pointerdown', pointerId: 9, clientX: 650, clientY: 128 });
    envB.dispatchBubbleEvent(envB.trackEl, { type: 'pointerup', pointerId: 9, clientX: 650, clientY: 128 });
    assert.equal(envB.btn1.clickCalls, 1, '无 onSelect 的 seg 控件应同步调用 btn.click()');
    assert.equal(trackClicks, 1, 'trackEl 自身的冒泡监听应正常收到合成 click');
    assert.equal(parentClicks, 0, 'D4：合成 click 必须被 containClick 截断在 trackEl 内，严禁冒泡到父节点');
    ctrl.destroy();
  } finally {
    performance.now = origPerfNow;
  }
});

// =========================================================================
// 回归单元测试 3：window 捕获吸收器 + 320ms 幽灵点击护栏（D2/D3/D10）
// =========================================================================
test('onWindowStrayCapture 与 onWindowPointerDownCapture（D2/D3/D10）：吞掉越界释放与 320ms 幽灵区点击，不误伤正常点击与键盘', () => {
  const env = createFakeTrackEnv({ seg: false });
  const origPerfNow = performance.now.bind(performance);
  performance.now = env.getNow;
  try {
    let backdropClicks = 0;
    let closeDowns = 0;
    let closeClicks = 0;
    let btnKeyboardClicks = 0;
    env.backdropEl.addEventListener('click', () => { backdropClicks += 1; }, false);
    env.closeBtnEl.addEventListener('pointerdown', () => { closeDowns += 1; }, false);
    env.closeBtnEl.addEventListener('click', () => { closeClicks += 1; }, false);
    env.btn1.addEventListener('click', () => { btnKeyboardClicks += 1; }, false);

    const ctrl = bindLiquidGlassPillTabs(env.trackEl, {
      itemSelector: '.ag-ns-flat-tab',
      pillClass: 'ag-ns-glass-pill',
      readyTrackClass: 'has-glass-pill',
      containClicks: true,
      ghostGuard: true,
      onSelect: () => { }
    });

    // 1. D2：在 btn1 按下，甩出弹窗在 backdrop 上释放并产生逃逸 mouseup/click
    env.dispatchBubbleEvent(env.btn1, { type: 'pointerdown', pointerId: 3, clientX: 650, clientY: 128 });
    env.dispatchBubbleEvent(env.trackEl, { type: 'pointerup', pointerId: 3, clientX: 650, clientY: 128 });
    const strayUp = env.dispatchBubbleEvent(env.backdropEl, { type: 'mouseup', isTrusted: true, clientX: 650, clientY: 60 });
    const strayClick = env.dispatchBubbleEvent(env.backdropEl, { type: 'click', isTrusted: true, detail: 1, clientX: 650, clientY: 60 });
    assert.equal(strayUp.immediateStopped, true, 'D2：逃出 trackEl 的 mouseup 必须在 window 捕获阶段被吞掉');
    assert.equal(strayClick.immediateStopped, true, 'D2：本手势原生 click 必须在 window 捕获阶段被吞掉');
    assert.equal(backdropClicks, 0, 'D2：宿主 backdrop 绝不能收到逃逸 click');

    // 2. D10：抑制窗口内键盘 Enter/Space 触发的 click（detail===0）绝不能被误吞
    env.advanceClock(30);
    const kbClick = env.dispatchBubbleEvent(env.btn1, { type: 'click', isTrusted: true, detail: 0 });
    assert.equal(kbClick.immediateStopped, false, 'D10：键盘触发的 detail===0 click 必须放行');
    assert.equal(btnKeyboardClicks, 1, 'D10：键盘 click 监听必须正常触发');

    // 3. D3：切页后 120ms（< 320ms 护栏期）落在原标签条右扩 Close 热区（x=1195 ∈ [447, 1209], y=123）的误点必须被吞掉
    env.advanceClock(90); // 距切页 120ms
    const ghostDown = env.dispatchBubbleEvent(env.closeBtnEl, { type: 'pointerdown', isTrusted: true, button: 0, clientX: 1195, clientY: 123 });
    const ghostUp = env.dispatchBubbleEvent(env.closeBtnEl, { type: 'mouseup', isTrusted: true, clientX: 1195, clientY: 123 });
    const ghostClick = env.dispatchBubbleEvent(env.closeBtnEl, { type: 'click', isTrusted: true, detail: 1, clientX: 1195, clientY: 123 });
    assert.equal(ghostDown.immediateStopped, true, 'D3：320ms 护栏期内落在 Close 幽灵区的 pointerdown 必须被吞掉');
    assert.equal(ghostUp.immediateStopped, true, 'D3：被护栏吞掉手势的后续 mouseup 必须一并吞掉');
    assert.equal(ghostClick.immediateStopped, true, 'D3：被护栏吞掉手势的后续 click 必须一并吞掉');
    assert.equal(closeDowns, 0, 'D3：Close 按钮在护栏期内不得收到 pointerdown');
    assert.equal(closeClicks, 0, 'D3：Close 按钮在护栏期内不得收到 click');

    // 4. 护栏期外（> 320ms + eatStray 清理后）正常点击 Close 按钮必须放行，绝不误伤
    env.advanceClock(400);
    const realDown = env.dispatchBubbleEvent(env.closeBtnEl, { type: 'pointerdown', isTrusted: true, button: 0, clientX: 1195, clientY: 123 });
    const realClick = env.dispatchBubbleEvent(env.closeBtnEl, { type: 'click', isTrusted: true, detail: 1, clientX: 1195, clientY: 123 });
    assert.equal(realDown.immediateStopped, false, '护栏过期后的正常 Close pointerdown 必须放行');
    assert.equal(realClick.immediateStopped, false, '护栏过期后的正常 Close click 必须放行');
    assert.equal(closeDowns, 1);
    assert.equal(closeClicks, 1);

    // 5. destroy() 必须对称移除所有 window 捕获监听
    ctrl.destroy();
    assert.equal(env.winListeners.length, 0, 'destroy() 后 window 监听器必须全部清零');
  } finally {
    performance.now = origPerfNow;
  }

  // 6. §5.4：普通无 ghostGuard 的 seg 控件切换后，紧挨右侧 18px 处按钮点击绝不能被吞
  const segEnv = createFakeTrackEnv({ seg: true });
  performance.now = segEnv.getNow;
  try {
    let neighborDowns = 0;
    let neighborClicks = 0;
    segEnv.closeBtnEl.addEventListener('pointerdown', () => { neighborDowns += 1; }, false);
    segEnv.closeBtnEl.addEventListener('click', () => { neighborClicks += 1; }, false);
    const segCtrl = bindLiquidGlassPillTabs(segEnv.trackEl, {
      itemSelector: '.ag-ns-seg-btn',
      pillClass: 'ag-ns-seg-indicator',
      readyTrackClass: 'has-slider'
    });
    segEnv.dispatchBubbleEvent(segEnv.btn1, { type: 'pointerdown', pointerId: 11, clientX: 650, clientY: 128 });
    segEnv.dispatchBubbleEvent(segEnv.trackEl, { type: 'pointerup', pointerId: 11, clientX: 650, clientY: 128 });
    // 100ms 后点击紧邻右侧 18px 处（x=1195 ∈ [447, 1209]）的“恢复默认”类按钮
    segEnv.advanceClock(100);
    const nDown = segEnv.dispatchBubbleEvent(segEnv.closeBtnEl, { type: 'pointerdown', isTrusted: true, button: 0, clientX: 1195, clientY: 123 });
    const nClick = segEnv.dispatchBubbleEvent(segEnv.closeBtnEl, { type: 'click', isTrusted: true, detail: 1, clientX: 1195, clientY: 123 });
    assert.equal(nDown.immediateStopped, false, '§5.4：未开启 ghostGuard 的 seg 控件绝不能吞掉右侧 32px 邻近按钮 pointerdown');
    assert.equal(nClick.immediateStopped, false, '§5.4：未开启 ghostGuard 的 seg 控件绝不能吞掉右侧邻近按钮 click');
    assert.equal(neighborDowns, 1);
    assert.equal(neighborClicks, 1);
    segCtrl.destroy();
  } finally {
    performance.now = origPerfNow;
  }
});

// =========================================================================
// 回归单元测试 4 & 5：host-settings.js 快路径、吸顶 scrollTop 稳定（D6/D7）与 syncModalMount 180ms 滞回（D8）
// =========================================================================
function createHostSettingsHarness() {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'host-settings.js'), 'utf8');
  let nowTs = 50000;
  const rafQueue = [];
  let rafSeq = 0;

  class MiniClassList {
    constructor() { this._s = new Set(); }
    add(...a) { a.forEach((x) => x && this._s.add(x)); }
    remove(...a) { a.forEach((x) => this._s.delete(x)); }
    contains(x) { return this._s.has(x); }
    toggle(x, f) {
      if (f === undefined) { if (this._s.has(x)) { this._s.delete(x); return false; } this._s.add(x); return true; }
      if (f) this._s.add(x); else this._s.delete(x);
      return Boolean(f);
    }
  }

  class MiniEl {
    constructor(tag, id = '') {
      this.tagName = String(tag || 'DIV').toUpperCase();
      this.nodeType = 1;
      this.id = id;
      this.parentElement = null;
      this.children = [];
      this.attrs = new Map();
      this.dataset = {};
      this.classList = new MiniClassList();
      this.style = {
        _props: new Map(),
        setProperty(k, v) { this._props.set(k, String(v)); this[k] = String(v); },
        getPropertyValue(k) { return this._props.get(k) || this[k] || ''; },
        removeProperty(k) { this._props.delete(k); delete this[k]; }
      };
      this.hidden = false;
      this.isConnected = true;
      this.scrollTop = 0;
      this.scrollHeight = 1200;
      this.clientHeight = 736;
      this.offsetTop = 0;
      this.offsetHeight = 0;
      this.textContent = '';
      this.innerHTML = '';
      this._rect = { left: 0, top: 0, width: 800, height: 736, right: 800, bottom: 736 };
      this._listeners = [];
    }
    setAttribute(k, v) {
      this.attrs.set(k, String(v));
      if (k === 'id') this.id = String(v);
      if (k === 'hidden') this.hidden = true;
    }
    getAttribute(k) {
      if (k === 'id' && this.id) return this.id;
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }
    removeAttribute(k) {
      this.attrs.delete(k);
      if (k === 'hidden') this.hidden = false;
    }
    appendChild(ch) {
      if (ch.parentElement && ch.parentElement !== this) {
        const idx = ch.parentElement.children.indexOf(ch);
        if (idx >= 0) ch.parentElement.children.splice(idx, 1);
      }
      ch.parentElement = this;
      this.children.push(ch);
      return ch;
    }
    insertBefore(ch, ref) {
      ch.parentElement = this;
      const idx = this.children.indexOf(ref);
      if (idx >= 0) this.children.splice(idx, 0, ch);
      else this.children.push(ch);
      return ch;
    }
    remove() {
      if (this.parentElement) {
        const idx = this.parentElement.children.indexOf(this);
        if (idx >= 0) this.parentElement.children.splice(idx, 1);
        this.parentElement = null;
      }
      this.isConnected = false;
    }
    contains(target) {
      let cur = target;
      while (cur) { if (cur === this) return true; cur = cur.parentElement; }
      return false;
    }
    getBoundingClientRect() { return { ...this._rect }; }
    addEventListener(t, fn) { this._listeners.push({ t, fn }); }
    removeEventListener(t, fn) { this._listeners = this._listeners.filter((x) => !(x.t === t && x.fn === fn)); }
    closest(sel) {
      const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
      let cur = this;
      while (cur) {
        for (const p of parts) {
          if (p.startsWith('#') && cur.id === p.slice(1)) return cur;
          if (p === 'svg[data-ag-glisse-svg-defs="1"]' && cur.tagName === 'SVG' && cur.getAttribute('data-ag-glisse-svg-defs') === '1') return cur;
        }
        cur = cur.parentElement;
      }
      return null;
    }
    getElementById(id) {
      if (this.id === id) return this;
      for (const c of this.children) {
        const hit = c.getElementById(id);
        if (hit) return hit;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        if (matchesSimple(n, sel)) out.push(n);
        for (const c of n.children) walk(c);
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }

  function matchesSimple(el, sel) {
    const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
    return parts.some((p) => {
      if (p.startsWith('#')) return el.id === p.slice(1);
      if (p === '[role="dialog"]' || p === '.settings-modal-container') {
        return el.getAttribute('role') === 'dialog' || el.classList.contains('settings-modal-container');
      }
      if (p === '[data-testid="settings-sidebar"]') return el.getAttribute('data-testid') === 'settings-sidebar';
      if (p === 'button[id^="settings-nav-item-"]' || p === 'button[data-testid^="settings-nav-item-"]') {
        return el.tagName === 'BUTTON' && (String(el.id).startsWith('settings-nav-item-') || String(el.getAttribute('data-testid') || '').startsWith('settings-nav-item-'));
      }
      if (p === 'button' || p === '[role="tab"]') return el.tagName === 'BUTTON' || el.getAttribute('role') === 'tab';
      if (p === '[data-settings-content-pane="true"]') return el.getAttribute('data-settings-content-pane') === 'true';
      if (p === '[data-ag-theme-tri-switch]') return el.getAttribute('data-ag-theme-tri-switch') !== null;
      return false;
    });
  }

  const body = new MiniEl('BODY');
  const head = new MiniEl('HEAD');
  const docEl = new MiniEl('HTML');
  docEl.appendChild(head);
  docEl.appendChild(body);

  // 搭建宿主设置弹窗 DOM
  const modal = new MiniEl('DIV', 'host-settings-dialog');
  modal.setAttribute('role', 'dialog');
  modal.classList.add('settings-modal-container');
  modal._rect = { left: 208, top: 92, width: 1024, height: 736, right: 1232, bottom: 828 };
  const splitRow = new MiniEl('DIV');
  splitRow._rect = { left: 208, top: 92, width: 1024, height: 736, right: 1232, bottom: 828 };
  const sidebar = new MiniEl('ASIDE');
  sidebar.setAttribute('data-testid', 'settings-sidebar');
  sidebar._rect = { left: 208, top: 92, width: 224, height: 736, right: 432, bottom: 828 };
  const navGroup = new MiniEl('DIV');
  const navGeneral = new MiniEl('BUTTON', 'settings-nav-item-General');
  navGeneral.textContent = 'General';
  navGeneral._rect = { left: 220, top: 110, width: 200, height: 32, right: 420, bottom: 142 };
  const navBrowser = new MiniEl('BUTTON', 'settings-nav-item-Browser');
  navBrowser.textContent = 'Browser';
  navBrowser._rect = { left: 220, top: 148, width: 200, height: 32, right: 420, bottom: 180 };
  navGroup.appendChild(navGeneral);
  navGroup.appendChild(navBrowser);
  sidebar.appendChild(navGroup);

  const contentPane = new MiniEl('SECTION', 'host-right-pane');
  contentPane.setAttribute('data-settings-content-pane', 'true');
  contentPane._rect = { left: 432, top: 92, width: 800, height: 736, right: 1232, bottom: 828 };
  const nativeBody = new MiniEl('DIV', 'native-general-body');
  contentPane.appendChild(nativeBody);
  splitRow.appendChild(sidebar);
  splitRow.appendChild(contentPane);
  modal.appendChild(splitRow);
  body.appendChild(modal);

  let hideTargetsFromQuery = false;
  const fakeDocument = {
    body,
    head,
    documentElement: docEl,
    activeElement: null,
    createElement: (tag) => new MiniEl(tag),
    getElementById: (id) => docEl.getElementById(id),
    querySelectorAll: (sel) => {
      if (hideTargetsFromQuery && (sel.includes('dialog') || sel.includes('settings-modal') || sel.includes('settings-sidebar') || sel.includes('settings-nav-item'))) {
        return [];
      }
      return docEl.querySelectorAll(sel);
    },
    querySelector: (sel) => fakeDocument.querySelectorAll(sel)[0] || null
  };

  let renderUiCalls = 0;
  let setViewCalls = [];
  const nsRoot = new MiniEl('DIV', 'ag-ns-root');
  const nsHeader = new MiniEl('DIV', 'ag-ns-header-hub');
  nsHeader.offsetTop = 28;
  nsHeader.offsetHeight = 52;
  nsHeader._rect = { left: 457, top: 0, width: 700, height: 0, right: 1157, bottom: 0 }; // 无真实布局高度，走 offsetTop 回退
  const nsFlatTabs = new MiniEl('DIV', 'ag-ns-flat-tabs');
  nsRoot.appendChild(nsHeader);
  nsRoot.appendChild(nsFlatTabs);

  const FakeDate = function (...a) { return new Date(...a); };
  FakeDate.now = () => nowTs;
  FakeDate.UTC = Date.UTC;
  FakeDate.parse = Date.parse;

  const winListeners = [];
  const parseCaptureFlag = (opts) => (typeof opts === 'object' && opts !== null ? Boolean(opts.capture) : Boolean(opts));
  const fakeWindow = {
    innerWidth: 1440,
    innerHeight: 920,
    addEventListener(type, fn, capture = false) {
      winListeners.push({ type, fn, capture: parseCaptureFlag(capture) });
    },
    removeEventListener(type, fn, capture = false) {
      const cap = parseCaptureFlag(capture);
      for (let i = winListeners.length - 1; i >= 0; i--) {
        if (winListeners[i].type === type && winListeners[i].fn === fn && winListeners[i].capture === cap) {
          winListeners.splice(i, 1);
        }
      }
    }
  };

  const dispatchWindowCapture = (ev) => {
    for (const item of winListeners.slice()) {
      if (item.type === ev.type && item.capture) {
        item.fn(ev);
        if (ev.immediateStopped) return ev;
      }
    }
    return ev;
  };

  const ctx = {
    document: fakeDocument,
    window: fakeWindow,
    performance: { now: () => nowTs },
    Date: FakeDate,
    console,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: (fn) => {
      const id = ++rafSeq;
      rafQueue.push({ id, fn, cancelled: false });
      return id;
    },
    cancelAnimationFrame: (id) => {
      const item = rafQueue.find((r) => r.id === id);
      if (item) item.cancelled = true;
    },
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1', overflowY: 'auto', fontFamily: '' }),
    getContextSettingsMarkup: () => '<div id="ag-ns-root"></div>',
    getContextSettingsStyles: () => '',
    initContextSettingsUI: () => { },
    renderContextSettingsUI: () => { renderUiCalls += 1; },
    setContextSettingsView: (_root, viewOpts) => { setViewCalls.push(viewOpts); }
  };

  vm.runInNewContext(`${src}\nthis.__createHostSettingsController = createHostSettingsController;`, ctx);

  let deactivatedCount = 0;
  const ctrl = ctx.__createHostSettingsController({
    getSnapshot: () => ({ lang: 'zh-CN' }),
    getNativeSettingsSnapshot: () => ({ ok: true }),
    onHostPageDeactivated: () => { deactivatedCount += 1; }
  });

  // 注入预置的 nsRoot / nsHeader 到创建的 pageEl 中
  ctrl.syncModalMount();
  ctrl.activateHostPage({ page: 'settings', subpage: 'kernel' });
  const pageEl = ctrl.getPageHost();
  pageEl.appendChild(nsRoot);
  // 重新验证呈现并重置计数器
  renderUiCalls = 0;
  setViewCalls = [];

  const flushRaf = () => {
    const batch = rafQueue.splice(0, rafQueue.length);
    for (const item of batch) {
      if (!item.cancelled) item.fn(nowTs);
    }
  };

  // 构建全新宿主弹窗节点用于模拟主题翻转导致 React 重挂 Dialog
  const replaceModal = () => {
    modal.remove();
    const modal2 = new MiniEl('DIV', 'host-settings-dialog-v2');
    modal2.setAttribute('role', 'dialog');
    modal2.classList.add('settings-modal-container');
    modal2._rect = { left: 208, top: 92, width: 1024, height: 736, right: 1232, bottom: 828 };
    const split2 = new MiniEl('DIV');
    split2._rect = { left: 208, top: 92, width: 1024, height: 736, right: 1232, bottom: 828 };
    const side2 = new MiniEl('ASIDE');
    side2.setAttribute('data-testid', 'settings-sidebar');
    side2._rect = { left: 208, top: 92, width: 224, height: 736, right: 432, bottom: 828 };
    const grp2 = new MiniEl('DIV');
    const gen2 = new MiniEl('BUTTON', 'settings-nav-item-General');
    gen2.textContent = 'General';
    gen2._rect = { left: 220, top: 110, width: 200, height: 32, right: 420, bottom: 142 };
    const brw2 = new MiniEl('BUTTON', 'settings-nav-item-Browser');
    brw2.textContent = 'Browser';
    brw2._rect = { left: 220, top: 148, width: 200, height: 32, right: 420, bottom: 180 };
    grp2.appendChild(gen2);
    grp2.appendChild(brw2);
    side2.appendChild(grp2);
    const pane2 = new MiniEl('SECTION', 'host-right-pane-v2');
    pane2.setAttribute('data-settings-content-pane', 'true');
    pane2._rect = { left: 432, top: 92, width: 800, height: 736, right: 1232, bottom: 828 };
    pane2.appendChild(new MiniEl('DIV', 'native-general-body-v2'));
    split2.appendChild(side2);
    split2.appendChild(pane2);
    modal2.appendChild(split2);
    body.appendChild(modal2);
    return { modal2, pane2, gen2 };
  };

  return {
    ctrl, body, modal, contentPane, navGeneral, pageEl, nsRoot, nsHeader, MiniEl,
    winListeners, dispatchWindowCapture, replaceModal,
    setHideTargets(v) { hideTargetsFromQuery = v; },
    advanceTime(ms) { nowTs += ms; },
    getRenderUiCalls: () => renderUiCalls,
    getSetViewCalls: () => setViewCalls,
    getDeactivatedCount: () => deactivatedCount,
    flushRaf
  };
}

test('navigateToSettingsCategory 快路径与吸顶 scrollTop 稳定（D6/D7）', () => {
  const h = createHostSettingsHarness();
  try {
    // 模拟用户已在长页滚到 400px（header.offsetTop=28, offsetHeight=52 → naturalTabsTop=98, stickyThreshold=84）
    h.pageEl.scrollTop = 400;
    // 同时模拟外层 contentPane 也有纵向滚动
    h.contentPane.scrollHeight = 1100;
    h.contentPane.clientHeight = 736;
    h.contentPane.scrollTop = 260;

    // 连续快速切页 3 次
    assert.equal(h.ctrl.navigateToSettingsCategory('about'), true);
    assert.equal(h.ctrl.navigateToSettingsCategory('visual'), true);
    assert.equal(h.ctrl.navigateToSettingsCategory('panel'), true);

    // D7 快路径：同步阶段不重跑 renderContextSettingsUI（未触发 activateHostPage 的 5 连刷），仅通过 setContextSettingsView 切视图
    assert.equal(h.getSetViewCalls().length, 3, 'D7：快路径应直接调用 setContextSettingsView 切换 3 次子页');
    assert.equal(h.getRenderUiCalls(), 0, 'D7：同步切页期间不得触发整页重渲染，应合并到单次 rAF');

    // D6：吸顶 scrollTop 精确停留在 min(curScroll, stickyThreshold=84)，不再粗暴归 0
    assert.equal(h.pageEl.scrollTop, 84, `D6：pageEl.scrollTop 必须稳定保持在吸顶临界值 84, 实际=${h.pageEl.scrollTop}`);
    assert.equal(h.contentPane.scrollTop, 84, `D6：外层滚动容器 activeContentPane.scrollTop 也必须保持在吸顶临界值 84, 实际=${h.contentPane.scrollTop}`);

    // 单次 rAF 合并渲染：3 次快速切页仅执行 1 次 renderPage
    h.flushRaf();
    assert.equal(h.getRenderUiCalls(), 1, `D7：3 次连续切页在 rAF 中必须合并为 1 次 renderPage, 实际=${h.getRenderUiCalls()}`);
  } finally {
    h.ctrl.dispose();
  }
});

test('syncModalMount 180ms 滞回不闪断撤页（D8）', () => {
  const h = createHostSettingsHarness();
  try {
    assert.equal(h.ctrl.isHostPageSelected(), true, '初始状态插件设置页必须处于激活态');

    // 模拟宿主 React 瞬间重排导致 findHostSettingsTargets 查不到节点，但 activeModal 仍连接且可见
    h.setHideTargets(true);

    // t = 0ms 首次失败：进入 180ms 滞回期，不得撤页
    assert.equal(h.ctrl.syncModalMount(), false);
    assert.equal(h.ctrl.isHostPageSelected(), true, 'D8：首次瞬时识别失败不得撤下插件页');
    assert.equal(h.getDeactivatedCount(), 0, 'D8：滞回期内不得调用 deactivateHostPage');

    // t = 120ms (< 180ms) 再次失败：仍在滞回期内，不撤页
    h.advanceTime(120);
    assert.equal(h.ctrl.syncModalMount(), false);
    assert.equal(h.ctrl.isHostPageSelected(), true, 'D8：120ms 内识别失败仍不得撤下插件页');
    assert.equal(h.getDeactivatedCount(), 0);

    // 若 150ms 时宿主重排完成目标恢复：重置滞回计时，全程无闪断
    h.advanceTime(30);
    h.setHideTargets(false);
    assert.equal(h.ctrl.syncModalMount(), true, 'D8：目标恢复后 syncModalMount 应返回 true 并重置滞回');
    assert.equal(h.ctrl.isHostPageSelected(), true);
    assert.equal(h.getDeactivatedCount(), 0);

    // 真实关窗场景：超过 180ms 仍持续找不到目标且弹窗断开连接 → 立即正常撤页清理
    h.setHideTargets(true);
    h.ctrl.syncModalMount();
    h.advanceTime(200);
    h.modal.isConnected = false;
    assert.equal(h.ctrl.syncModalMount(), false);
    assert.equal(h.ctrl.isHostPageSelected(), false, 'D8：超过 180ms 且弹窗真正关闭时必须正常撤页');
    assert.equal(h.getDeactivatedCount(), 1, 'D8：真实关窗时必须调用一次 deactivateHostPage');
  } finally {
    h.ctrl.dispose();
  }
});

// =========================================================================
// 回归单元测试 6：§5.1-§5.5 光学配方、跨 ShadowRoot 底色解析、alpha 压平与 LRU=16 回收
// =========================================================================
test('§5.1/§5.2/§5.5：光学配方参数、ShadowRoot 穿透底色解析、surface alpha 压平滤镜与 LRU=16 DOM 回收', () => {
  const {
    LENS_PROFILE,
    FILTER_CACHE_MAX,
    resolveSurfaceColor,
    ensureMagnifierFilter
  } = bindLiquidGlassPillTabs;

  // §5.2 / R2-1 / R4 §2.3 光学配方断言
  assert.equal(LENS_PROFILE.dark.zoom, 1.32, '深色放大倍率必须保持 1.32');
  assert.equal(LENS_PROFILE.dark.dispersion, 0.05, 'R2-1：色散仅作用于边缘后，深色色散恢复至 0.05');
  assert.equal(LENS_PROFILE.dark.filterTail, 'saturate(1.10)', 'R4 §2.3：深色滤镜尾部必须改为纯透 saturate(1.10)');
  assert.equal(LENS_PROFILE.dark.trackShine, 0.2, 'R4 §2.3：深色轨道边缘高光必须降为 0.20');
  assert.equal(LENS_PROFILE.light.zoom, 1.28, '浅色放大倍率必须保持 1.28');
  assert.equal(LENS_PROFILE.light.dispersion, 0.035, 'R2-1：色散仅作用于边缘后，浅色色散恢复至 0.035');
  assert.equal(FILTER_CACHE_MAX, 16, 'LRU 缓存上限必须为 16');

  // §5.1 resolveGlisseSurfaceColor：沿祖先链穿透透明元素与 ShadowRoot 宿主命中外层不透明底色
  const stylesByNode = new Map();
  const fakeView = {
    getComputedStyle(el) {
      return { backgroundColor: stylesByNode.get(el) || 'rgba(0, 0, 0, 0)' };
    }
  };
  const docEl = { parentElement: null, getRootNode: () => fakeDocSurf };
  const dialogEl = { parentElement: docEl, getRootNode: () => fakeDocSurf };
  const shadowHost = { parentElement: dialogEl, getRootNode: () => fakeDocSurf };
  const shadowRoot = { nodeType: 11, host: shadowHost };
  const pageContainer = { parentElement: null, getRootNode: () => shadowRoot };
  const fakeDocSurf = { defaultView: fakeView, documentElement: docEl };
  const trackInShadow = { parentElement: pageContainer, ownerDocument: fakeDocSurf, getRootNode: () => shadowRoot };

  stylesByNode.set(pageContainer, 'rgba(0, 0, 0, 0)');
  stylesByNode.set(shadowHost, 'rgba(24, 24, 24, 0.50)'); // 半透明，应继续向上找
  stylesByNode.set(dialogEl, 'rgb(20, 22, 26)');          // 不透明，应精准命中
  assert.equal(resolveSurfaceColor(trackInShadow, false), 'rgb(20, 22, 26)', '必须穿透 ShadowRoot 与半透明层命中首个不透明祖先底色');

  // 全部透明时正确回退主题默认底色
  stylesByNode.set(dialogEl, 'rgba(0, 0, 0, 0)');
  assert.equal(resolveSurfaceColor(trackInShadow, false), 'rgb(24, 24, 24)');
  assert.equal(resolveSurfaceColor(trackInShadow, true), 'rgb(255, 255, 255)');

  // §5.1 + §5.5：构造轻量 SVG DOM 验证 surface alpha 压平节点与 LRU=16 回收 + pinned 保护
  const makeSvgEl = (tag) => {
    const attrs = new Map();
    const children = [];
    const el = {
      tagName: tag,
      parentNode: null,
      children,
      style: {},
      isConnected: true,
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      appendChild(ch) { ch.parentNode = el; children.push(ch); return ch; },
      removeChild(ch) {
        const idx = children.indexOf(ch);
        if (idx >= 0) children.splice(idx, 1);
        ch.parentNode = null;
        return ch;
      },
      querySelector(sel) {
        const walk = (n) => {
          for (const c of n.children) {
            if (sel === 'svg[data-ag-glisse-svg-defs="1"]' && c.tagName === 'svg' && c.getAttribute('data-ag-glisse-svg-defs') === '1') return c;
            if (sel === 'defs' && c.tagName === 'defs') return c;
            if (sel.startsWith('#') && c.getAttribute('id') === sel.slice(1)) return c;
            const hit = walk(c);
            if (hit) return hit;
          }
          return null;
        };
        return walk(el);
      }
    };
    return el;
  };

  let pngSeq = 0;
  const fakeBody = makeSvgEl('body');
  const fakeDoc = {
    body: fakeBody,
    documentElement: fakeBody,
    createElementNS: (_ns, tag) => makeSvgEl(tag),
    createElement(tag) {
      if (tag === 'canvas') {
        return {
          width: 0,
          height: 0,
          getContext() {
            return {
              createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
              putImageData() { }
            };
          },
          toDataURL: () => `data:image/png;base64,LRU_${++pngSeq}`
        };
      }
      return makeSvgEl(tag);
    }
  };
  const fakeTrack = { ownerDocument: fakeDoc, getRootNode: () => fakeDoc };

  // 生成 22 个不同宽度的放大镜滤镜（超过 LRU 上限 16）
  const createdIds = [];
  for (let i = 0; i < 22; i++) {
    const id = ensureMagnifierFilter(fakeTrack, fakeDoc, 120 + i * 2, 34, 17, {
      zoom: 1.32, squeeze: 1.6, dispersion: 0.05, bezel: 11, superellipse: 2.6, density: 1, surface: 'rgb(24, 24, 24)'
    });
    assert.ok(id && id.startsWith('ag-glisse-mag-'));
    createdIds.push(id);
  }

  const defsEl = fakeBody.querySelector('defs');
  assert.ok(defsEl, '必须挂载 defs 仓库');
  assert.ok(defsEl.children.length <= FILTER_CACHE_MAX, `§5.5：超出上限后 DOM 中 <filter> 节点必须被 LRU 回收至 <= ${FILTER_CACHE_MAX}, 实际=${defsEl.children.length}`);
  assert.equal(defsEl.querySelector('#' + createdIds[0]), null, '§5.5：最早未 pin 的旧滤镜节点必须已从 DOM 回收');
  const latestFilter = defsEl.querySelector('#' + createdIds[createdIds.length - 1]);
  assert.ok(latestFilter, '§5.5：最新创建的滤镜节点必须保留在 DOM 中');

  // 验证最新滤镜内部包含 §5.1 的 surface feFlood + flat feComposite 与 R2-1 边缘加权色散三通道结构
  const surfaceFlood = latestFilter.children.find((c) => c.tagName === 'feFlood' && c.getAttribute('result') === 'surface');
  const flatComp = latestFilter.children.find((c) => c.tagName === 'feComposite' && c.getAttribute('result') === 'flat');
  const mapRImg = latestFilter.children.find((c) => c.tagName === 'feImage' && c.getAttribute('result') === 'map-r-raw');
  const mapBImg = latestFilter.children.find((c) => c.tagName === 'feImage' && c.getAttribute('result') === 'map-b-raw');
  const dispNodes = latestFilter.children.filter((c) => c.tagName === 'feDisplacementMap');
  assert.ok(surfaceFlood && surfaceFlood.getAttribute('flood-color') === 'rgb(24, 24, 24)' && surfaceFlood.getAttribute('flood-opacity') === '1', '§5.1：必须包含 flood-opacity=1 的 surface feFlood');
  assert.ok(flatComp && flatComp.getAttribute('in') === 'SourceGraphic' && flatComp.getAttribute('in2') === 'surface' && flatComp.getAttribute('operator') === 'over', '§5.1：必须先用 feComposite(over) 压平 SourceGraphic');
  assert.ok(mapRImg, 'R2-1：必须存在 R 通道独立位移图 feImage[result="map-r-raw"]');
  assert.ok(mapBImg, 'R2-1：必须存在 B 通道独立位移图 feImage[result="map-b-raw"]');
  assert.equal(dispNodes.length, 3, '三通道色散必须生成 3 个 feDisplacementMap');
  assert.ok(dispNodes.every((n) => n.getAttribute('in') === 'flat'), '§5.1：全部 feDisplacementMap 必须读取压平后的 flat');
  assert.deepEqual(
    dispNodes.map((n) => n.getAttribute('in2')),
    ['map-r', 'map', 'map-b'],
    'R2-1：三通道 feDisplacementMap 的 in2 必须依次为 map-r、map、map-b'
  );
  const dispScales = dispNodes.map((n) => n.getAttribute('scale'));
  assert.equal(dispScales[0], dispScales[1], 'R2-1：R/G 通道必须共享同一公共 scale');
  assert.equal(dispScales[1], dispScales[2], 'R2-1：G/B 通道必须共享同一公共 scale');
});

// =========================================================================
// 回归单元测试 7：R2-1 边缘加权色散位移图逐字节同位性与边缘色散分离验证
// =========================================================================
test('R2-1 buildGlisseMagnifierMap 边缘加权色散：中心区三通道逐字节相等、边缘 2px 斜面带 R/B 分离、dispersion=0 复用单图', () => {
  const buildMagnifierMap = bindLiquidGlassPillTabs.buildMagnifierMap;
  const capturedByUrl = new Map();
  let seq = 0;
  const fakeDoc = {
    createElement(tag) {
      assert.equal(tag, 'canvas');
      let imgData = null;
      return {
        width: 0,
        height: 0,
        getContext() {
          return {
            createImageData(w, h) {
              return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
            },
            putImageData(img) {
              imgData = img;
            }
          };
        },
        toDataURL() {
          const url = `data:image/png;base64,R2DISP_${++seq}`;
          capturedByUrl.set(url, { cols: imgData.width, rows: imgData.height, rgba: new Uint8ClampedArray(imgData.data) });
          return url;
        }
      };
    }
  };

  // (1) dispersion = 0.05（深色配方）
  const w = 144;
  const h = 34;
  const r = 17;
  const mapDisp = buildMagnifierMap(fakeDoc, w, h, r, {
    zoom: 1.32, squeeze: 1.6, dispersion: 0.05, bezel: 11, superellipse: 2.6, density: 2
  });
  assert.ok(mapDisp && mapDisp.url && mapDisp.urlR && mapDisp.urlB);
  assert.notEqual(mapDisp.urlR, mapDisp.url, 'dispersion=0.05 时必须生成独立 R 通道位移图');
  assert.notEqual(mapDisp.urlB, mapDisp.url, 'dispersion=0.05 时必须生成独立 B 通道位移图');

  const imgG = capturedByUrl.get(mapDisp.url);
  const imgR = capturedByUrl.get(mapDisp.urlR);
  const imgB = capturedByUrl.get(mapDisp.urlB);
  assert.ok(imgG && imgR && imgB);
  const { cols, rows } = imgG;
  const pxOf = (img, col, row) => {
    const o = (row * cols + col) * 4;
    return { r: img.rgba[o], g: img.rgba[o + 1] };
  };

  // 中心像素及 x = ±halfW / 3 处（depth >= bezel=11，wEdge=0）：三张图 R/G 逐字节相等
  const midRow = Math.floor(rows * 0.5);
  const centerCols = [
    Math.floor(cols * 0.5),
    Math.floor(cols * (0.5 - 1 / 6)), // x = -halfW / 3
    Math.floor(cols * (0.5 + 1 / 6))  // x = +halfW / 3
  ];
  for (const col of centerCols) {
    const gPx = pxOf(imgG, col, midRow);
    const rPx = pxOf(imgR, col, midRow);
    const bPx = pxOf(imgB, col, midRow);
    assert.equal(rPx.r, gPx.r, `中心区 col=${col} R 图与 G 图 R 通道必须逐字节相等`);
    assert.equal(bPx.r, gPx.r, `中心区 col=${col} B 图与 G 图 R 通道必须逐字节相等`);
    assert.equal(rPx.g, gPx.g, `中心区 col=${col} R 图与 G 图 G 通道必须逐字节相等`);
    assert.equal(bPx.g, gPx.g, `中心区 col=${col} B 图与 G 图 G 通道必须逐字节相等`);
  }

  // 离右边缘 2px 的斜面带像素（depth ≈ 2 < bezel=11）：R 图与 B 图的 R 通道值必须不相等
  const edgeCol = cols - Math.round(2 * 2) - 1; // density=2 → 距右缘约 2.25px
  const rEdge = pxOf(imgR, edgeCol, midRow);
  const bEdge = pxOf(imgB, edgeCol, midRow);
  assert.notEqual(rEdge.r, bEdge.r, `距边缘 2px 斜面带 col=${edgeCol} 处 R 图与 B 图必须产生真实色散分离, R=${rEdge.r}, B=${bEdge.r}`);

  // (2) dispersion = 0 时 urlR === url && urlB === url
  const mapZero = buildMagnifierMap(fakeDoc, w, h, r, {
    zoom: 1.32, squeeze: 1.6, dispersion: 0, bezel: 11, superellipse: 2.6, density: 2
  });
  assert.equal(mapZero.urlR, mapZero.url, 'dispersion=0 时 urlR 必须复用 url');
  assert.equal(mapZero.urlB, mapZero.url, 'dispersion=0 时 urlB 必须复用 url');
});

// =========================================================================
// 回归单元测试 8（R4 A1 + A2）：seg 控件延后提交不冒泡 + theme-orb 阻止冒泡延后翻转
// =========================================================================
test('R4 A1/A2：seg 控件 pointerup 后 onChange 延后调用且 click 不冒泡出 group；theme-orb 阻止冒泡并延后触发', async () => {
  const env = createFakeTrackEnv({ seg: true });
  const origPerfNow = performance.now.bind(performance);
  performance.now = env.getNow;
  try {
    env.trackEl.setAttribute('data-ag-ns-seg', 'themeMode');
    env.btn0.setAttribute('data-val', 'dark');
    env.btn1.setAttribute('data-val', 'light');

    // 挂载 #ag-ns-theme-orb
    const orbBtn = {
      tagName: 'BUTTON',
      parentElement: env.parentEl,
      _listeners: [],
      getAttribute: (k) => (k === 'data-ag-ns-action' ? 'toggleThemeOrb' : null),
      addEventListener(type, fn, cap = false) { this._listeners.push({ type, fn, capture: Boolean(cap) }); },
      querySelector: () => null
    };
    env.parentEl.dataset = {};
    env.parentEl.id = 'ag-ns-root';
    env.parentEl.querySelectorAll = (sel) => {
      if (sel === '[data-ag-ns-seg]') return [env.trackEl];
      if (sel === '[data-ag-ns-action]') return [orbBtn];
      return [];
    };
    env.parentEl.querySelector = () => null;
    const fakeRoot = {
      getElementById: (id) => (id === 'ag-ns-root' ? env.parentEl : null)
    };

    const changes = [];
    const actions = [];
    let parentClicks = 0;
    env.parentEl.addEventListener('click', () => { parentClicks += 1; }, false);

    initContextSettingsUI(fakeRoot, {
      onChange: (key, val) => changes.push({ key, val }),
      onAction: (name, payload) => actions.push({ name, payload })
    });

    // A1：pointerdown -> pointerup 切换 themeMode 到 light
    env.dispatchBubbleEvent(env.btn1, { type: 'pointerdown', pointerId: 21, clientX: 650, clientY: 128 });
    env.dispatchBubbleEvent(env.trackEl, { type: 'pointerup', pointerId: 21, clientX: 650, clientY: 128 });
    // 紧随的原生 click 亦被吞掉/收口
    env.dispatchBubbleEvent(env.btn1, { type: 'click', isTrusted: true, detail: 1, clientX: 650, clientY: 128 });
    assert.equal(changes.length, 0, 'A1：pointerup 同步栈内不得直接触发 onChange 翻转主题');
    assert.equal(parentClicks, 0, 'A1：seg 控件 click 绝不得冒泡到父节点');
    env.flushTimers();
    assert.deepEqual(changes, [{ key: 'themeMode', val: 'light' }], 'A1：推进计时器 0ms 后必须准确调用 1 次 onChange');

    // 合成 click（键盘 Enter/Space，detail===0）在 group 上仍被 containClicks 截断不冒泡，同时照常触发 onChange
    env.dispatchBubbleEvent(env.btn0, { type: 'click', isTrusted: true, detail: 0 });
    assert.equal(parentClicks, 0, 'A1：键盘/合成 click 也必须由 containClicks 阻断在 group 内');
    assert.equal(changes.length, 2, 'A1：键盘 detail===0 click 必须正常触发 onChange');
    assert.equal(changes[1].val, 'dark');

    // A2：#ag-ns-theme-orb 点击立即 stopPropagation 且 onAction 延后 setTimeout 0 执行
    const orbEv = env.dispatchBubbleEvent(orbBtn, { type: 'click', isTrusted: true, detail: 1 });
    assert.equal(orbEv.propagationStopped, true, 'A2：toggleThemeOrb 点击必须立即 stopPropagation');
    assert.equal(parentClicks, 0, 'A2：toggleThemeOrb 点击不得冒泡到父容器');
    assert.equal(actions.length, 0, 'A2：toggleThemeOrb 的 onAction 不得在点击同步栈内触发');
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(actions.length, 1, 'A2：toggleThemeOrb 的 onAction 必须在 setTimeout 0 后触发 1 次');
    assert.equal(actions[0].name, 'toggleThemeOrb');

    env.trackEl._agGlassPillCtrl?.destroy?.();
  } finally {
    performance.now = origPerfNow;
  }
});

// =========================================================================
// 回归单元测试 9（R4 B）：左上角顶栏三态开关遮罩穿透转发
// =========================================================================
test('R4 B onTriPassThroughCapture：开关矩形内命中遮罩时拦截并转发给内部 .track，遮罩空白处不受影响', () => {
  const h = createHostSettingsHarness();
  try {
    // 构造左上角三态开关（位于 (190, 12) ~ (272, 38)，在弹窗 (208, 92) 之外）
    const swHost = new h.MiniEl('DIV', 'ag-theme-tri-switch-host');
    swHost.setAttribute('data-ag-theme-tri-switch', 'true');
    swHost._rect = { left: 190, top: 12, width: 82, height: 26, right: 272, bottom: 38 };
    const forwarded = [];
    const innerTrack = {
      className: 'track',
      dispatchEvent(ev) { forwarded.push({ type: ev.type, clientX: ev.clientX, clientY: ev.clientY, pointerId: ev.pointerId }); return true; }
    };
    swHost.shadowRoot = {
      contains: (n) => n === innerTrack,
      elementsFromPoint: () => [], // 模拟被顶层遮罩覆盖时 elementsFromPoint 未返回内部节点，测试兜底直达 .track
      querySelector: (sel) => (sel.includes('.track') ? innerTrack : null),
      firstElementChild: innerTrack
    };
    h.body.appendChild(swHost);

    h.ctrl.start();

    const makeEvt = (type, clientX, clientY, pathNodes = []) => {
      const ev = {
        type,
        isTrusted: true,
        button: 0,
        buttons: type === 'pointerup' || type === 'mouseup' || type === 'click' ? 0 : 1,
        pointerId: 5,
        clientX,
        clientY,
        detail: type === 'click' ? 1 : 0,
        defaultPrevented: false,
        immediateStopped: false,
        composedPath: () => pathNodes,
        preventDefault() { ev.defaultPrevented = true; },
        stopImmediatePropagation() { ev.immediateStopped = true; }
      };
      return ev;
    };

    const backdropNode = new h.MiniEl('DIV', 'settings-modal-backdrop');

    // 1. 点击开关中心 (231, 25)，composedPath 仅含遮罩（不含 swHost）
    const eDown = h.dispatchWindowCapture(makeEvt('pointerdown', 231, 25, [backdropNode]));
    const eMove = h.dispatchWindowCapture(makeEvt('pointermove', 255, 25, [backdropNode]));
    const eUp = h.dispatchWindowCapture(makeEvt('pointerup', 255, 25, [backdropNode]));
    const eClick = h.dispatchWindowCapture(makeEvt('click', 255, 25, [backdropNode]));

    assert.equal(eDown.immediateStopped, true, 'B：开关矩形内的 pointerdown 必须被拦截阻断遮罩');
    assert.equal(eMove.immediateStopped, true, 'B：手势进行中的 pointermove 必须被拦截转发');
    assert.equal(eUp.immediateStopped, true, 'B：手势结束的 pointerup 必须被拦截转发');
    assert.equal(eClick.immediateStopped, true, 'B：手势随后的遮罩 click 必须被吞掉防止关窗');
    assert.deepEqual(
      forwarded.map((x) => x.type),
      ['pointerdown', 'pointermove', 'pointerup'],
      'B：pointerdown/pointermove/pointerup 必须 1:1 转发给开关内部 .track，且 TRI_FORWARD_CLICK=false 不重复转发 click'
    );
    assert.equal(forwarded[0].clientX, 231);
    assert.equal(forwarded[2].clientX, 255);

    // 1b. R5 §5：开关手势结束 100ms 后（仍处于 500ms triEatUntil 窗口内），点击弹窗内 (700, 400) 必须完全放行
    h.dispatchWindowCapture(makeEvt('pointerdown', 231, 25, [backdropNode]));
    h.dispatchWindowCapture(makeEvt('pointerup', 231, 25, [backdropNode]));
    h.advanceTime(100);
    const inModalDown = h.dispatchWindowCapture(makeEvt('mousedown', 700, 400, [h.pageEl, h.modal]));
    const inModalClick = h.dispatchWindowCapture(makeEvt('click', 700, 400, [h.pageEl, h.modal]));
    assert.equal(inModalDown.immediateStopped, false, 'R5 §5：triEatUntil 窗口内弹窗内容区 (700, 400) 的 mousedown 绝不能被吞');
    assert.equal(inModalClick.immediateStopped, false, 'R5 §5：triEatUntil 窗口内弹窗内容区 (700, 400) 的 click 绝不能被吞');

    // 2. 超过 500ms 吞噬窗口后点击遮罩空白处 (100, 500)，必须完全放行让弹窗正常关闭
    h.advanceTime(600);
    const blankDown = h.dispatchWindowCapture(makeEvt('pointerdown', 100, 500, [backdropNode]));
    const blankClick = h.dispatchWindowCapture(makeEvt('click', 100, 500, [backdropNode]));
    assert.equal(blankDown.immediateStopped, false, 'B：遮罩空白处 (100, 500) 的 pointerdown 绝不能被拦截');
    assert.equal(blankClick.immediateStopped, false, 'B：遮罩空白处 (100, 500) 的 click 绝不能被拦截');
  } finally {
    h.ctrl.dispose();
  }
  assert.equal(h.winListeners.filter((l) => l.capture).length, 0, 'B：dispose() 后必须完全解绑全部 window 穿透捕获监听');
});

// =========================================================================
// 回归单元测试 10（R4 C）：noteThemeFlip 1.5s 护栏与弹窗节点替换自动恢复
// =========================================================================
test('R4 C noteThemeFlip：1.5s 内识别失败不撤页，弹窗节点替换后自动恢复原子页与滚动位置，主动切原生页作废快照', () => {
  const h = createHostSettingsHarness();
  try {
    h.pageEl.scrollTop = 84;
    assert.equal(h.ctrl.isHostPageSelected(), true);
    assert.equal(h.ctrl.getSettingsNavigationStateForTest().subpage, 'kernel');

    // 触发主题翻转护栏（快照 settings / kernel / scrollTop=84）
    h.ctrl.noteThemeFlip(1500);

    // 1. 翻转期间 800ms 内宿主卸载旧弹窗重渲染：syncModalMount 绝不撤页
    h.advanceTime(800);
    h.modal.isConnected = false;
    h.setHideTargets(true);
    assert.equal(h.ctrl.syncModalMount(), false);
    assert.equal(h.getDeactivatedCount(), 0, 'C：1.5s 护栏期内识别失败绝不能调用 deactivateHostPage');
    assert.equal(h.ctrl.isHostPageSelected(), true);

    // 2. 1000ms 时宿主挂载新弹窗节点 modal2：syncModalMount 换节点并自动恢复到原 settings/kernel/scrollTop=84
    h.advanceTime(200);
    h.replaceModal();
    h.setHideTargets(false);
    assert.equal(h.ctrl.syncModalMount(), true);
    assert.equal(h.ctrl.isHostPageSelected(), true, 'C：弹窗节点替换后必须自动恢复插件设置页激活态');
    assert.equal(h.ctrl.getSettingsNavigationStateForTest().subpage, 'kernel', 'C：自动恢复后必须回到原子页 kernel');
    assert.equal(h.pageEl.scrollTop, 84, 'C：自动恢复后必须还原原 scrollTop=84');

    // 3. 若用户主动点原生导航离开插件页，快照作废，不被拉回
    h.ctrl.noteThemeFlip(1500);
    h.ctrl.deactivateHostPage({ clickedNativeBtn: h.navGeneral });
    h.advanceTime(100);
    assert.equal(h.ctrl.syncModalMount(), true);
    assert.equal(h.ctrl.isHostPageSelected(), false, 'C：用户主动切原生页后快照必须作废，不被拉回插件页');

    // 4. R5 §6：无参 deactivateHostPage()（如搜索结果按 Enter / host-native 跳转）也必须默认作废快照，绝不被拉回插件页
    h.ctrl.activateHostPage({ page: 'settings', subpage: 'kernel' });
    assert.equal(h.ctrl.isHostPageSelected(), true);
    h.ctrl.noteThemeFlip(1500);
    h.ctrl.deactivateHostPage();
    h.advanceTime(100);
    assert.equal(h.ctrl.syncModalMount(), true);
    assert.equal(h.ctrl.isHostPageSelected(), false, 'R5 §6：无参 deactivateHostPage() 必须默认清空 themeFlipResume，syncModalMount 不得拉回插件页');
  } finally {
    h.ctrl.dispose();
  }
});

// =========================================================================
// 回归单元测试 11：彻底清除竖条纹栅格 + 深浅模式纯黑/纯白纯透明玻璃防回退
// =========================================================================
test('Liquid Glass 防回退：严禁竖条纹栅格，深浅模式底槽/按钮/透镜全透明，浅色光学参数对齐纯透标准', () => {
  const css = buildNativeSettingsPageCss();
  assert.equal(typeof css, 'string');
  assert.ok(css.length > 0, 'buildNativeSettingsPageCss 必须返回非空样式文本');

  // 1. 严禁任何竖条纹栅格变量或 repeating-linear-gradient 死灰复燃
  assert.equal(
    css.includes('--ag-ns-glass-track-texture'),
    false,
    '设置页 CSS 中严禁再出现 --ag-ns-glass-track-texture 变量'
  );
  assert.equal(
    css.includes('repeating-linear-gradient'),
    false,
    '设置页 CSS 中严禁再出现 repeating-linear-gradient 竖条纹栅格'
  );

  // 2. 深色与浅色块中的 track/pill/lens 背景全部为 rgba(255, 255, 255, 0)
  for (const prop of ['--ag-ns-glass-track-bg', '--ag-ns-glass-pill-bg', '--ag-ns-glass-lens-bg']) {
    const matches = Array.from(css.matchAll(new RegExp(`${prop}\\s*:\\s*([^;]+);`, 'g'))).map((m) => m[1].trim());
    assert.equal(matches.length, 2, `${prop} 必须在深色与浅色主题块中各定义 1 次, 实际=${JSON.stringify(matches)}`);
    for (const val of matches) {
      assert.equal(val, 'rgba(255, 255, 255, 0)', `${prop} 必须为纯透明 rgba(255, 255, 255, 0), 实际=${val}`);
    }
  }

  // 3. 浅色透镜光学配方对齐纯透标准（不额外增亮、轨道边缘高光降为 0.20）
  const { LENS_PROFILE } = bindLiquidGlassPillTabs;
  assert.equal(LENS_PROFILE.light.filterTail, 'saturate(1.10)', '浅色透镜 filterTail 必须为 saturate(1.10)');
  assert.equal(LENS_PROFILE.light.trackShine, 0.2, '浅色轨道 trackShine 必须为 0.2');
});
