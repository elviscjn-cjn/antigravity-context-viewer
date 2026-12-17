'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const { bindLiquidGlassPillTabs } = require('../src/renderer/context-settings-ui.js');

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
      const hasDispMap = Boolean(filterEl && filterEl.querySelector('feDisplacementMap'));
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
        lensBackdrop: csLens.backdropFilter || csLens.webkitBackdropFilter || '',
        lensRimVar: lens.style.getPropertyValue('--ag-glisse-lens-rim'),
        hasRimEl: Boolean(rim),
        filterId: fid,
        filterInSameRoot: Boolean(filterEl),
        hasDispMap,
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
    assert.match(darkOptics.trackBackdrop, /blur\(5px\)/i, `轨道必须使用轻盈 5px 清澈玻璃模糊, 实际=${darkOptics.trackBackdrop}`);
    assert.ok(darkOptics.trackRimVar.startsWith('url("data:image/png;base64,'), '轨道必须挂载 alongRimMap 边缘高光贴图');
    assert.ok(darkOptics.lensRimVar.startsWith('url("data:image/png;base64,'), '透镜必须挂载 rimMap 45° 物理法线高光环');
    assert.equal(darkOptics.hasRimEl, true, '透镜内部必须存在 .ag-glisse-rim 节点');
    assert.equal(darkOptics.filterInSameRoot, true, 'SVG <filter> 必须挂载在与 .ag-glisse-lens 相同的 ShadowRoot 内');
    assert.equal(darkOptics.hasDispMap, true, 'SVG <filter> 必须包含 Snell 位移 <feDisplacementMap>');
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

    const lightThumbColor = parseRgb(lightOptics.thumbBg);
    const lightLensColor = parseRgb(lightOptics.lensBg);
    assert.match(lightOptics.trackBackdrop, /blur\(5px\)/i, `浅色轨道必须使用 5px 清澈冰晶模糊, 实际=${lightOptics.trackBackdrop}`);
    assert.ok(lightThumbColor && lightThumbColor.a <= 0.65, `浅色底层胶囊 alpha 必须 <= 0.65（严禁死白不透明）, 实际=${lightThumbColor?.a}`);
    assert.ok(lightLensColor && lightLensColor.a <= 0.10, `浅色透镜本体 alpha 必须 <= 0.10, 实际=${lightLensColor?.a}`);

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
