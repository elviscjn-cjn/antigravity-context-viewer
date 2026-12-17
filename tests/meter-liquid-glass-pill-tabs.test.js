'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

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
    return 'D:\\Downloads\\设置导航栏药丸型液态玻璃滑动重设计';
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

async function capturePng(cdp, outPath, clip) {
  if (!outPath) return;
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const params = { format: 'png', fromSurface: true };
  if (clip) params.clip = { ...clip, scale: 1 };
  const shot = await cdp.send('Page.captureScreenshot', params);
  fs.writeFileSync(outPath, Buffer.from(shot.data, 'base64'));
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

const PKG_VERSION = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).version || '1.0.42';

function createFixtureHtml() {
  return `<!DOCTYPE html>
<html lang="zh-CN" data-theme="dark">
<head>
<meta charset="utf-8" />
<title>Liquid Glass Pill Tabs E2E Fixture</title>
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
    --accent: #7748cf;
    --primary: #7748cf;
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
  /* Narrow responsive mode for 440px verification */
  body.narrow-mode .host-topbar { display: none; }
  body.narrow-mode .host-backdrop { padding: 0; }
  body.narrow-mode .settings-modal-container {
    width: 100vw;
    max-width: 100vw;
    height: 100vh;
    max-height: 100vh;
    border-radius: 0;
    border: none;
    box-shadow: none;
  }
  body.narrow-mode [data-testid="settings-sidebar"] { display: none; }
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
        autoCheckUpdate: true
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

test('Liquid Glass 药丸型导航栏与分段胶囊真无头 Chromium 端到端验收（几何/点按弹簧/指针拖拽折射/空闲零rAF/深浅对比度/窄屏与4张2x截图）', { timeout: 60000 }, async (t) => {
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
  const runTmpDir = fs.mkdtempSync(path.join(tmpRoot, 'ag-glass-pill-e2e-'));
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
      const pill = tabs && tabs.querySelector('.ag-ns-glass-pill');
      return Boolean(tabs && pill && pill.classList.contains('is-ready') && pill.getBoundingClientRect().width > 40);
    })()`);

    // Allow initial frame layout to settle
    await new Promise((r) => setTimeout(r, 150));

    const exportDir = resolveScreenshotExportDir();

    // =========================================================================
    // 1. 几何药丸验证 + 暗色主题静置态截图 (01)
    // =========================================================================
    const geom = await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-cm-host-settings-page').shadowRoot;
      const tabs = sr.getElementById('ag-ns-flat-tabs');
      const pill = tabs.querySelector('.ag-ns-glass-pill');
      const activeBtn = tabs.querySelector('.ag-ns-flat-tab.is-active');
      const csTabs = getComputedStyle(tabs);
      const csPill = getComputedStyle(pill);
      const csBtn = getComputedStyle(activeBtn);
      const pr = pill.getBoundingClientRect();
      const br = activeBtn.getBoundingClientRect();
      return {
        trackRadius: parseFloat(csTabs.borderRadius),
        pillRadius: parseFloat(csPill.borderRadius),
        trackBackdrop: csTabs.backdropFilter || csTabs.webkitBackdropFilter || '',
        btnBg: csBtn.backgroundColor,
        btnBorderWidth: csBtn.borderTopWidth,
        btnBoxShadow: csBtn.boxShadow,
        btnColor: csBtn.color,
        alignDiff: Math.max(Math.abs(pr.left - br.left), Math.abs(pr.right - br.right), Math.abs(pr.top - br.top), Math.abs(pr.bottom - br.bottom))
      };
    })()`);

    assert.ok(geom.trackRadius >= 900, `外层轨道 #ag-ns-flat-tabs borderRadius 必须 >= 900px, 实际=${geom.trackRadius}`);
    assert.ok(geom.pillRadius >= 900, `内层药丸 .ag-ns-glass-pill borderRadius 必须 >= 900px, 实际=${geom.pillRadius}`);
    assert.match(geom.trackBackdrop, /blur\(/i, `外层轨道应具备 Liquid Glass backdrop-filter blur, 实际=${geom.trackBackdrop}`);
    assert.equal(geom.btnBg, 'rgba(0, 0, 0, 0)', '激活态按钮本身必须透明，不得涂紫色底色');
    assert.equal(geom.btnBorderWidth, '0px', '激活态按钮本身不得有紫色边框');
    assert.equal(geom.btnBoxShadow, 'none', '激活态按钮本身不得有 inset 0 -2px 紫底线');
    assert.ok(geom.alignDiff <= 1.5, `静置态首帧药丸与激活按钮误差必须 <= 1.5px, 实际=${geom.alignDiff}`);

    // 深色主题对比度验证（活跃文字 vs 混合后的玻璃药丸底色）
    const darkBg = { r: 20, g: 20, b: 22, a: 1 };
    const darkTrack = compositeOver({ r: 255, g: 255, b: 255, a: 0.05 }, darkBg);
    const darkPillAvg = compositeOver({ r: 255, g: 255, b: 255, a: 0.1325 }, darkTrack);
    const darkActiveFg = parseRgb(geom.btnColor);
    const darkContrast = contrastRatio(darkActiveFg, darkPillAvg);
    assert.ok(darkContrast >= 4.5, `深色主题选中文字对比度必须 >= 4.5:1, 实际=${darkContrast.toFixed(2)}`);

    if (exportDir) {
      await capturePng(cdp, path.join(exportDir, '01-dark-glass-pill-tabs-resting.png'));
    }

    // =========================================================================
    // 2. 点按弹簧滑动验证：第 1 个标签 -> 第 4 个标签（中途帧 + 最终对齐 + 0 空闲 rAF + 静止无 transform）
    // =========================================================================
    const clickSpringRes = await cdp.evaluate(`(async () => {
      const sr = document.getElementById('ag-cm-host-settings-page').shadowRoot;
      const tabs = sr.getElementById('ag-ns-flat-tabs');
      const pill = tabs.querySelector('.ag-ns-glass-pill');
      const tab1 = sr.getElementById('ag-ns-flat-tab-panel');
      const tab4 = sr.getElementById('ag-ns-flat-tab-kernel');
      const startX = tab1.getBoundingClientRect().left;
      const endX = tab4.getBoundingClientRect().left;

      tab4.click();

      // 采样滑行中途帧（遍历接下来的 rAF 帧捕捉途经状态）
      const samples = [];
      let sawMidFlight = false;
      let sawLensActive = false;
      let sawLabelRefract = false;
      const t0 = performance.now();
      await new Promise((resolve) => {
        function probe() {
          const px = pill.getBoundingClientRect().left;
          const lensOn = pill.classList.contains('is-lens-active');
          const mid = px > startX + 12 && px < endX - 12;
          const anyRefract = Array.from(tabs.querySelectorAll('.ag-ns-flat-tab')).some((b) => b.style.transform && b.style.transform.includes('scale('));
          if (mid) sawMidFlight = true;
          if (lensOn) sawLensActive = true;
          if (anyRefract) sawLabelRefract = true;
          samples.push({ dt: Math.round(performance.now() - t0), px: Math.round(px), lensOn, anyRefract });
          if (performance.now() - t0 < 520 && (tabs._agGlassPillCtrl?.isAnimating?.() || performance.now() - t0 < 180)) {
            requestAnimationFrame(probe);
          } else {
            resolve();
          }
        }
        requestAnimationFrame(probe);
      });

      // 再等 120ms 确认彻底停稳
      await new Promise((r) => setTimeout(r, 120));

      // 监听 220ms 内所有药丸控制器 rAF 是否为 0 空转
      const allCtrls = [
        tabs._agGlassPillCtrl,
        ...Array.from(sr.querySelectorAll('.ag-ns-seg')).map((el) => el._agGlassPillCtrl)
      ].filter(Boolean);
      const framesBefore = allCtrls.reduce((sum, c) => sum + (c.getFrameCount?.() || 0), 0);
      let glassRafCalls = 0;
      const origRaf = window.requestAnimationFrame;
      window.requestAnimationFrame = function (cb) {
        if (cb && String(cb).includes('stepLoop') || (new Error().stack || '').includes('bindLiquidGlassPillTabs')) {
          glassRafCalls += 1;
        }
        return origRaf.apply(this, arguments);
      };
      await new Promise((r) => setTimeout(r, 220));
      window.requestAnimationFrame = origRaf;
      const framesAfter = allCtrls.reduce((sum, c) => sum + (c.getFrameCount?.() || 0), 0);
      const idleRafCalls = (framesAfter - framesBefore) + glassRafCalls;

      const pr = pill.getBoundingClientRect();
      const br = tab4.getBoundingClientRect();
      const alignErr = Math.max(
        Math.abs(pr.left - br.left),
        Math.abs(pr.right - br.right),
        Math.abs(pr.top - br.top),
        Math.abs(pr.bottom - br.bottom)
      );
      const residualTransforms = Array.from(tabs.querySelectorAll('.ag-ns-flat-tab')).map((b) => b.style.transform || '');
      return {
        sawMidFlight,
        sawLensActive,
        sawLabelRefract,
        alignErr,
        stillAnimating: Boolean(tabs._agGlassPillCtrl?.isAnimating?.()),
        lensAfterSettle: pill.classList.contains('is-lens-active'),
        idleRafCalls,
        residualTransforms,
        tab4Selected: tab4.getAttribute('aria-selected')
      };
    })()`);

    assert.equal(clickSpringRes.sawMidFlight, true, '点按跨多格切页必须观测到药丸滑行中途帧');
    assert.equal(clickSpringRes.sawLensActive, true, '点按滑行中途必须激活液态透镜态 is-lens-active');
    assert.equal(clickSpringRes.sawLabelRefract, true, '滑行途经标签必须触发透镜折射缩放');
    assert.ok(clickSpringRes.alignErr <= 1.5, `收敛后药丸与第 4 标签误差必须 <= 1.5px, 实际=${clickSpringRes.alignErr}`);
    assert.equal(clickSpringRes.stillAnimating, false, '收敛后控制器必须停止动画循环');
    assert.equal(clickSpringRes.lensAfterSettle, false, '收敛后必须移除 is-lens-active');
    assert.equal(clickSpringRes.idleRafCalls, 0, `收敛后空闲 220ms 内 rAF 必须为 0 帧, 实际=${clickSpringRes.idleRafCalls}`);
    assert.deepEqual(clickSpringRes.residualTransforms, ['', '', '', '', ''], '静止后所有 Tab 按钮不得有残留内联 transform');
    assert.equal(clickSpringRes.tab4Selected, 'true');

    // =========================================================================
    // 3. 真实指针按住拖拽（Pointer Drag / Scrub）验证：
    //    第 4 标签「压缩与内核」 -> 拖过第 3 标签「视觉与预测」 -> 松手在第 2 标签「侧栏与对话」
    //    并额外拍一张向右拖拽途经中间标签的实时液态透镜动态帧截图 (02)
    // =========================================================================
    const tabCoords = await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-cm-host-settings-page').shadowRoot;
      const ids = ['panel', 'sidebar', 'visual', 'kernel', 'about'];
      const map = {};
      for (const id of ids) {
        const r = sr.getElementById('ag-ns-flat-tab-' + id).getBoundingClientRect();
        map[id] = { cx: r.left + r.width / 2, cy: r.top + r.height / 2, left: r.left, width: r.width };
      }
      return map;
    })()`);

    // 3a. 拖拽从 Tab 4 (kernel) -> Tab 3 (visual) -> Tab 2 (sidebar)
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved', x: Math.round(tabCoords.kernel.cx), y: Math.round(tabCoords.kernel.cy), button: 'none'
    });
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mousePressed', x: Math.round(tabCoords.kernel.cx), y: Math.round(tabCoords.kernel.cy), button: 'left', buttons: 1, clickCount: 1
    });

    const dragStepsToVisual = 8;
    for (let s = 1; s <= dragStepsToVisual; s++) {
      const t = s / dragStepsToVisual;
      const x = tabCoords.kernel.cx + (tabCoords.visual.cx - tabCoords.kernel.cx) * t;
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved', x: Math.round(x), y: Math.round(tabCoords.kernel.cy), button: 'left', buttons: 1
      });
      await new Promise((r) => setTimeout(r, 16));
    }

    // 拖拽途径 Tab 3 时实时检查透镜态、位置跟随与文字折射
    const midDragCheck = await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-cm-host-settings-page').shadowRoot;
      const tabs = sr.getElementById('ag-ns-flat-tabs');
      const pill = tabs.querySelector('.ag-ns-glass-pill');
      const tab3 = sr.getElementById('ag-ns-flat-tab-visual');
      return {
        draggingAttr: tabs.getAttribute('data-glass-dragging'),
        lensActive: pill.classList.contains('is-lens-active'),
        pillLeft: pill.getBoundingClientRect().left,
        tab3Transform: tab3.style.transform || '',
        tab3Overlap: tab3.dataset.glassLensOverlap || ''
      };
    })()`);

    assert.equal(midDragCheck.draggingAttr, 'true', '拖拽期间轨道必须具备 data-glass-dragging="true"');
    assert.equal(midDragCheck.lensActive, true, '拖拽期间药丸必须处于透镜激活态 is-lens-active');
    assert.match(midDragCheck.tab3Transform, /scale\(1\.0[1-9]/, `拖拽途经第 3 标签必须可见透镜放大折射, 实际=${midDragCheck.tab3Transform}`);

    // 继续向左拖到 Tab 2 (sidebar) 并松手
    const dragStepsToSidebar = 8;
    for (let s = 1; s <= dragStepsToSidebar; s++) {
      const t = s / dragStepsToSidebar;
      const x = tabCoords.visual.cx + (tabCoords.sidebar.cx - tabCoords.visual.cx) * t;
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved', x: Math.round(x), y: Math.round(tabCoords.sidebar.cy), button: 'left', buttons: 1
      });
      await new Promise((r) => setTimeout(r, 16));
    }
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased', x: Math.round(tabCoords.sidebar.cx), y: Math.round(tabCoords.sidebar.cy), button: 'left', buttons: 0, clickCount: 1
    });

    await new Promise((r) => setTimeout(r, 450));

    const afterDrag = await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-cm-host-settings-page').shadowRoot;
      const tabs = sr.getElementById('ag-ns-flat-tabs');
      const pill = tabs.querySelector('.ag-ns-glass-pill');
      const sidebarTab = sr.getElementById('ag-ns-flat-tab-sidebar');
      const sidebarGroup = sr.querySelector('[data-ag-ns-flat-tab="sidebar"]');
      const panelGroup = sr.querySelector('[data-ag-ns-flat-tab="panel"]');
      const pr = pill.getBoundingClientRect();
      const br = sidebarTab.getBoundingClientRect();
      return {
        sidebarSelected: sidebarTab.getAttribute('aria-selected'),
        sidebarGroupHidden: sidebarGroup ? sidebarGroup.hidden : true,
        panelGroupHidden: panelGroup ? panelGroup.hidden : false,
        draggingAttr: tabs.getAttribute('data-glass-dragging'),
        alignErr: Math.max(Math.abs(pr.left - br.left), Math.abs(pr.right - br.right), Math.abs(pr.top - br.top), Math.abs(pr.bottom - br.bottom))
      };
    })()`);

    assert.equal(afterDrag.sidebarSelected, 'true', '拖拽松手后必须选中第 2 标签「侧栏与对话」');
    assert.equal(afterDrag.sidebarGroupHidden, false, '下方设置分组必须同步切换到 sidebar 卡片');
    assert.equal(afterDrag.panelGroupHidden, true, '原 panel 卡片必须隐藏');
    assert.equal(afterDrag.draggingAttr, null, '松手后必须移除 data-glass-dragging');
    assert.ok(afterDrag.alignErr <= 1.5, `拖拽松手收敛后药丸对齐误差 <= 1.5px, 实际=${afterDrag.alignErr}`);

    // 3b. 拍摄截图 02：从第 1 标签向右拖拽滑过第 2~3 标签之间的实时液态透镜动态帧！
    await cdp.evaluate(`document.getElementById('ag-cm-host-settings-page').shadowRoot.getElementById('ag-ns-flat-tab-panel').click()`);
    await new Promise((r) => setTimeout(r, 420));

    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved', x: Math.round(tabCoords.panel.cx), y: Math.round(tabCoords.panel.cy), button: 'none'
    });
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mousePressed', x: Math.round(tabCoords.panel.cx), y: Math.round(tabCoords.panel.cy), button: 'left', buttons: 1, clickCount: 1
    });
    // 拖拽到第 2 标签与第 3 标签交界偏右，展现透镜横跨两个标签时的光学折射与高光！
    const targetMotionX = tabCoords.sidebar.cx + (tabCoords.visual.cx - tabCoords.sidebar.cx) * 0.62;
    for (let s = 1; s <= 10; s++) {
      const t = s / 10;
      const x = tabCoords.panel.cx + (targetMotionX - tabCoords.panel.cx) * t;
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved', x: Math.round(x), y: Math.round(tabCoords.panel.cy), button: 'left', buttons: 1
      });
      await new Promise((r) => setTimeout(r, 14));
    }
    if (exportDir) {
      await capturePng(cdp, path.join(exportDir, '02-dark-glass-pill-dragging-lens-in-motion.png'));
    }
    // 松手并回到面板与顶栏
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased', x: Math.round(targetMotionX), y: Math.round(tabCoords.panel.cy), button: 'left', buttons: 0, clickCount: 1
    });
    await new Promise((r) => setTimeout(r, 380));
    await cdp.evaluate(`document.getElementById('ag-cm-host-settings-page').shadowRoot.getElementById('ag-ns-flat-tab-panel').click()`);
    await new Promise((r) => setTimeout(r, 420));

    // =========================================================================
    // 4. 分段子控件 .ag-ns-seg 拖拽与点按验证（topbarUsageStyle & preset-tabs）
    // =========================================================================
    const segCoords = await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-cm-host-settings-page').shadowRoot;
      const seg = sr.querySelector('[data-ag-ns-seg="topbarUsageStyle"]');
      seg.scrollIntoView({ block: 'center' });
      const b1 = sr.getElementById('ag-ns-btn-topbar-usage-capsule').getBoundingClientRect();
      const b2 = sr.getElementById('ag-ns-btn-topbar-usage-classic').getBoundingClientRect();
      const b3 = sr.getElementById('ag-ns-btn-topbar-usage-off').getBoundingClientRect();
      return {
        b1: { cx: b1.left + b1.width / 2, cy: b1.top + b1.height / 2 },
        b2: { cx: b2.left + b2.width / 2, cy: b2.top + b2.height / 2 },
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
      const t = s / 10;
      const x = segCoords.b1.cx + (segCoords.b3.cx - segCoords.b1.cx) * t;
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved', x: Math.round(x), y: Math.round(segCoords.b1.cy), button: 'left', buttons: 1
      });
      await new Promise((r) => setTimeout(r, 14));
    }
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased', x: Math.round(segCoords.b3.cx), y: Math.round(segCoords.b3.cy), button: 'left', buttons: 0, clickCount: 1
    });
    await new Promise((r) => setTimeout(r, 420));

    const segDragRes = await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-cm-host-settings-page').shadowRoot;
      const seg = sr.querySelector('[data-ag-ns-seg="topbarUsageStyle"]');
      const ind = seg.querySelector('.ag-ns-seg-indicator');
      const offBtn = sr.getElementById('ag-ns-btn-topbar-usage-off');
      const ir = ind.getBoundingClientRect();
      const br = offBtn.getBoundingClientRect();
      const savedHit = (window.__glassSavedPayloads || []).some((p) => p && (p.topbarUsageStyle === 'off' || p.uiPreferences?.topbarUsageStyle === 'off'));
      return {
        offChecked: offBtn.getAttribute('aria-checked'),
        savedHit,
        indRadius: parseFloat(getComputedStyle(ind).borderRadius),
        alignErr: Math.max(Math.abs(ir.left - br.left), Math.abs(ir.right - br.right), Math.abs(ir.top - br.top), Math.abs(ir.bottom - br.bottom))
      };
    })()`);

    assert.equal(segDragRes.offChecked, 'true', '拖拽分段胶囊 .ag-ns-seg 必须切换选中到「隐藏」');
    assert.equal(segDragRes.savedHit, true, '拖拽分段胶囊必须触发真实设置变更回调');
    assert.ok(segDragRes.indRadius >= 900, '分段胶囊滑块必须为圆润药丸 borderRadius >= 900px');
    assert.ok(segDragRes.alignErr <= 1.5, `分段胶囊滑块对齐误差 <= 1.5px, 实际=${segDragRes.alignErr}`);

    // 切回五槽位胶囊，保持清爽视觉
    await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-cm-host-settings-page').shadowRoot;
      sr.getElementById('ag-ns-btn-topbar-usage-capsule').click();
      document.getElementById('ag-cm-host-settings-page').scrollTop = 0;
    })()`);
    await new Promise((r) => setTimeout(r, 400));

    // =========================================================================
    // 5. 浅色主题视觉对比度验证 + 截图 (03)
    // =========================================================================
    await cdp.evaluate(`(() => {
      document.documentElement.classList.add('light-theme', 'light');
      document.documentElement.setAttribute('data-theme', 'light');
      const pg = document.getElementById('ag-cm-host-settings-page');
      pg.setAttribute('data-theme', 'light');
      pg.setAttribute('data-panel-tone', 'light');
      pg.scrollTop = 0;
    })()`);
    await waitFor(cdp, `(() => {
      const pg = document.getElementById('ag-cm-host-settings-page');
      const sr = pg && pg.shadowRoot;
      const activeBtn = sr && sr.querySelector('#ag-ns-flat-tabs .ag-ns-flat-tab.is-active');
      if (!activeBtn) return false;
      const c = getComputedStyle(activeBtn).color;
      return c === 'rgb(15, 23, 42)';
    })()`);
    await new Promise((r) => setTimeout(r, 180));

    const lightCheck = await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-cm-host-settings-page').shadowRoot;
      const tabs = sr.getElementById('ag-ns-flat-tabs');
      const activeBtn = tabs.querySelector('.ag-ns-flat-tab.is-active');
      const pill = tabs.querySelector('.ag-ns-glass-pill');
      return {
        btnColor: getComputedStyle(activeBtn).color,
        pillRadius: parseFloat(getComputedStyle(pill).borderRadius),
        trackRadius: parseFloat(getComputedStyle(tabs).borderRadius)
      };
    })()`);

    const lightBg = { r: 248, g: 249, b: 251, a: 1 };
    const lightTrack = compositeOver({ r: 15, g: 23, b: 42, a: 0.055 }, lightBg);
    const lightPillAvg = compositeOver({ r: 255, g: 255, b: 255, a: 0.92 }, lightTrack);
    const lightActiveFg = parseRgb(lightCheck.btnColor);
    const lightContrast = contrastRatio(lightActiveFg, lightPillAvg);
    assert.ok(lightContrast >= 4.5, `浅色主题选中文字对比度必须 >= 4.5:1, 实际=${lightContrast.toFixed(2)}`);

    if (exportDir) {
      await capturePng(cdp, path.join(exportDir, '03-light-glass-pill-tabs-resting.png'));
    }

    // =========================================================================
    // 6. 窄视口（440px）响应式药丸自适应验证 + 截图 (04)
    // =========================================================================
    await cdp.evaluate(`(() => {
      document.documentElement.classList.remove('light-theme', 'light');
      document.documentElement.setAttribute('data-theme', 'dark');
      const pg = document.getElementById('ag-cm-host-settings-page');
      pg.setAttribute('data-theme', 'dark');
      pg.setAttribute('data-panel-tone', 'dark');
      document.body.classList.add('narrow-mode');
      pg.scrollTop = 0;
    })()`);
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 440,
      height: 820,
      deviceScaleFactor: 2,
      mobile: false
    });
    await new Promise((r) => setTimeout(r, 380));

    const narrowRes = await cdp.evaluate(`(() => {
      const sr = document.getElementById('ag-cm-host-settings-page').shadowRoot;
      const root = sr.getElementById('ag-ns-root');
      const tabs = sr.getElementById('ag-ns-flat-tabs');
      const pill = tabs.querySelector('.ag-ns-glass-pill');
      const activeBtn = tabs.querySelector('.ag-ns-flat-tab.is-active');
      const tr = tabs.getBoundingClientRect();
      const rr = root.getBoundingClientRect();
      const pr = pill.getBoundingClientRect();
      const br = activeBtn.getBoundingClientRect();
      const btns = Array.from(tabs.querySelectorAll('.ag-ns-flat-tab'));
      const singleRow = btns.every((b) => Math.abs(b.getBoundingClientRect().top - br.top) <= 2);
      return {
        tabsWidth: Math.round(tr.width),
        rootWidth: Math.round(rr.width),
        overflowX: tabs.scrollWidth - tabs.clientWidth,
        rightOverflow: tr.right - rr.right,
        trackRadius: parseFloat(getComputedStyle(tabs).borderRadius),
        singleRow,
        alignErr: Math.max(Math.abs(pr.left - br.left), Math.abs(pr.right - br.right), Math.abs(pr.top - br.top), Math.abs(pr.bottom - br.bottom))
      };
    })()`);

    assert.ok(narrowRes.overflowX <= 1, `窄视口 (440px) 导航轨道不得水平溢出, overflowX=${narrowRes.overflowX}`);
    assert.ok(narrowRes.rightOverflow <= 1, `窄视口 (440px) 导航轨道不得超出容器右边界, rightOverflow=${narrowRes.rightOverflow}`);
    assert.ok(narrowRes.trackRadius >= 900, `窄视口 (440px) 仍应保持紧凑单行完整药丸造型, borderRadius=${narrowRes.trackRadius}`);
    assert.equal(narrowRes.singleRow, true, '窄视口 (440px) 下 5 个紧凑标签应保持单行胶囊排版');
    assert.ok(narrowRes.alignErr <= 1.5, `窄视口缩放后药丸自动重新对齐误差 <= 1.5px, 实际=${narrowRes.alignErr}`);

    if (exportDir) {
      await capturePng(cdp, path.join(exportDir, '04-narrow-responsive-glass-pill-tabs.png'));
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
