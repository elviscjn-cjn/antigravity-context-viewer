'use strict';

process.env.AG_METER_TEST_MODE = '1';
process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const { buildRenderer } = require('../scripts/build-renderer');
const { runStrictI18nAudit } = require('../scripts/check-i18n-strict');
const cmdPaletteMod = require('../src/renderer/command-palette-and-nav');

const ROOT = path.resolve(__dirname, '..');

function findBrowserExecutable() {
  const candidates = [
    process.env.AG_CM_TEST_BROWSER,
    process.env.AG_TEST_BROWSER_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ].filter(Boolean);
  return candidates.find((p) => {
    try {
      return fs.existsSync(p);
    } catch {
      return false;
    }
  }) || null;
}

function parseRgba(raw) {
  const m = String(raw || '').match(/rgba?\(\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)(?:\s*[,/]\s*([0-9.]+))?/i);
  if (m) {
    return {
      r: Math.round(Number(m[1])),
      g: Math.round(Number(m[2])),
      b: Math.round(Number(m[3])),
      a: m[4] === undefined ? 1 : Number(m[4])
    };
  }
  return null;
}

function compositeOver(fgStr, backdropRgb) {
  const parsed = parseRgba(fgStr);
  if (!parsed) return backdropRgb;
  const alpha = Math.max(0, Math.min(1, parsed.a));
  if (alpha >= 0.999 || !backdropRgb) {
    return { r: parsed.r, g: parsed.g, b: parsed.b };
  }
  return {
    r: Math.round(parsed.r * alpha + backdropRgb.r * (1 - alpha)),
    g: Math.round(parsed.g * alpha + backdropRgb.g * (1 - alpha)),
    b: Math.round(parsed.b * alpha + backdropRgb.b * (1 - alpha))
  };
}

function relativeLuminance(rgb) {
  const channel = (c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
}

function computeContrastRatio(rgbA, rgbB) {
  const l1 = relativeLuminance(rgbA);
  const l2 = relativeLuminance(rgbB);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

class MiniCdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
  }

  async connect() {
    await new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      ws.addEventListener('open', () => resolve());
      ws.addEventListener('error', (err) => reject(err));
      ws.addEventListener('message', (ev) => {
        try {
          const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8'));
          if (msg && msg.id && this.pending.has(msg.id)) {
            const entry = this.pending.get(msg.id);
            this.pending.delete(msg.id);
            if (msg.error) entry.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
            else entry.resolve(msg.result);
          }
        } catch { }
      });
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true
    });
    if (res && res.exceptionDetails) {
      throw new Error(res.exceptionDetails.text || JSON.stringify(res.exceptionDetails));
    }
    return res && res.result ? res.result.value : undefined;
  }

  close() {
    try {
      this.ws?.close();
    } catch { }
  }
}

test('Issue #562: 桌面端与 IDE 双端临时构建通过、严格 i18n 审计零违规且 CSS 选择器矩阵完整', () => {
  const audit = runStrictI18nAudit({ rootDir: ROOT });
  assert.equal(audit.ok, true, `i18n 严格审计必须零违规，实测=${JSON.stringify(audit)}`);
  assert.equal(audit.totalViolations, 0);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue562-build-'));
  const prevOut = process.env.AG_RENDERER_OUT;
  try {
    const desktopOut = path.join(tmpDir, 'meter-renderer.desktop.js');
    const ideOut = path.join(tmpDir, 'meter-renderer.ide.js');
    process.env.AG_RENDERER_OUT = desktopOut;
    const desktopRes = buildRenderer({ targetFile: desktopOut });
    assert.ok(desktopRes.bytes > 100000);
    process.env.AG_RENDERER_OUT = ideOut;
    const ideRes = buildRenderer({ target: 'ide', targetFile: ideOut });
    assert.ok(ideRes.bytes > 50000);

    const desktopCode = fs.readFileSync(desktopOut, 'utf8');
    assert.ok(desktopCode.includes('data-om-session-tabs-tone'));
    assert.ok(desktopCode.includes('html[data-om-session-tabs-tone="light"][data-om-session-tabs-visible="true"]'));
    assert.ok(desktopCode.includes('html.light:not([data-om-session-tabs-tone="dark"])[data-om-session-tabs-visible="true"]'));
    assert.ok(desktopCode.includes('html[data-theme="light"]:not([data-panel-tone="dark"]):not([data-om-session-tabs-tone="dark"])[data-om-session-tabs-visible="true"]'));
    assert.ok(desktopCode.includes('html[data-panel-tone="light"][data-om-session-tabs-visible="true"]'));
    assert.ok(desktopCode.includes('html[data-agy-theme*="light" i]:not([data-panel-tone="dark"]):not([data-om-session-tabs-tone="dark"])[data-om-session-tabs-visible="true"]'));
    assert.ok(desktopCode.includes('html[style*="color-scheme: light" i]:not(.dark):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-om-session-tabs-tone="dark"])[data-om-session-tabs-visible="true"]'));
    assert.ok(desktopCode.includes('html[data-om-session-tabs-visible="true"] body.light:not([data-panel-tone="dark"])'));
    assert.ok(desktopCode.includes('html[data-om-session-tabs-visible="true"] body[data-theme="light"]:not([data-panel-tone="dark"])'));
    assert.ok(desktopCode.includes('html[data-om-session-tabs-visible="true"] body[data-panel-tone="light"]'));
  } finally {
    if (prevOut === undefined) delete process.env.AG_RENDERER_OUT;
    else process.env.AG_RENDERER_OUT = prevOut;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const cpCss = cmdPaletteMod.buildCommandPaletteAndNavCss();
  assert.ok(cpCss.includes(':root:not(.dark):not(.dark-theme):not([data-theme="dark"]):not([data-panel-tone="dark"])'));
  assert.ok(cpCss.includes('#ag-cmdk-nav-root:not(.dark-theme):not([data-ag-cp-theme="dark"])'));
  assert.ok(cpCss.includes('#ag-cmdk-nav-root[data-ag-cp-theme="light"]'));
  assert.ok(cpCss.includes('[data-panel-tone="light"] #ag-cmdk-nav-root:not(.dark-theme):not([data-ag-cp-theme="dark"])'));
  assert.ok(cpCss.includes('[data-panel-tone="light"] #ag-cmdk-nav-root:not(.dark-theme):not([data-ag-cp-theme="dark"]) .ag-cp-overlay'));
});

test('Issue #562: 真实浏览器实测四象限深浅交叉场景（回到顶部圆钮、线性 SVG 箭头零实心误填、命令面板与遮罩及卸载清理）', async (t) => {
  const browserExe = findBrowserExecutable();
  if (!browserExe) {
    t.skip('No local Chromium/Edge executable available');
    return;
  }

  const tmpBuildDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue562-e2e-build-'));
  const bundleOut = path.join(tmpBuildDir, 'meter-renderer.js');
  const prevOut = process.env.AG_RENDERER_OUT;
  process.env.AG_RENDERER_OUT = bundleOut;
  let bundleCode = '';
  try {
    buildRenderer({ targetFile: bundleOut });
    bundleCode = fs.readFileSync(bundleOut, 'utf8');
  } finally {
    if (prevOut === undefined) delete process.env.AG_RENDERER_OUT;
    else process.env.AG_RENDERER_OUT = prevOut;
  }
  const coreCode = fs.readFileSync(path.join(ROOT, 'lib', 'meter-core.js'), 'utf8');
  const cid = '56256256-5625-4562-8562-562562562562';

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; width: 1280px; height: 800px; overflow: hidden;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  }
  body { background: #131316; color: #ececef; }
  @media (prefers-color-scheme: light) {
    html:not(.dark):not([data-theme="dark"]):not([data-panel-tone="dark"]):not([data-agy-theme*="dark" i]):not([style*="color-scheme: dark" i]) body:not(.dark):not([data-theme="dark"]):not([data-panel-tone="dark"]) {
      background: #f8f9fb; color: #18181b;
    }
  }
  html.light body,
  html[data-theme="light"] body,
  html[data-panel-tone="light"] body,
  html[data-agy-theme*="light" i] body,
  html[style*="color-scheme: light" i] body,
  body.light,
  body[data-theme="light"],
  body[data-panel-tone="light"] {
    background: #f8f9fb; color: #18181b;
  }
  .shell { display: flex; width: 1280px; height: 800px; }
  nav[role="navigation"] { width: 220px; flex: 0 0 220px; }
  .main-col { width: 860px; flex: 0 0 860px; display: flex; flex-direction: column; height: 800px; position: relative; }
  .titlebar { height: 42px; flex: 0 0 42px; display: flex; align-items: center; padding: 0 16px; }
  [data-testid="conversation-view"] { flex: 1 1 auto; position: relative; overflow-y: auto; }
  #conv-messages { padding: 16px 24px 900px; }
  .lucide-outline-svg { fill: none; stroke: currentColor; stroke-width: 2; }
  .host-scroll-circle {
    width: 32px; height: 32px; border-radius: 999px;
    display: inline-flex; align-items: center; justify-content: center;
    background: rgba(244, 244, 247, 0.72);
    color: inherit;
  }
</style>
</head>
<body>
  <div class="shell agy-shell">
    <nav role="navigation">
      <div class="left-nav-item active" data-session-id="${cid}">Issue 562 Session</div>
    </nav>
    <div class="main-col">
      <div class="titlebar" data-testid="conversation-header">
        <span data-testid="breadcrumb-segment">Workspace / Issue 562</span>
      </div>
      <div data-testid="conversation-view" data-focused="true" data-cascade-id="${cid}" id="conv-view">
        <button type="button" id="btn-scroll-top-attr-none" class="host-scroll-circle" data-testid="scroll-to-top" aria-label="回到顶部">
          <svg id="svg-attr-none" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path id="path-attr-none" d="M5 12l7-7 7 7M12 19V5"></path>
          </svg>
        </button>
        <button type="button" id="btn-scroll-top-css-none" class="host-scroll-circle" aria-label="回到顶部">
          <svg id="svg-css-none" class="lucide-outline-svg" width="16" height="16" viewBox="0 0 24 24">
            <path id="path-css-none" d="M5 12l7-7 7 7"></path>
          </svg>
        </button>
        <button type="button" id="btn-scroll-top-hardcoded-stroke" class="host-scroll-circle" data-testid="back-to-top" aria-label="Scroll to top">
          <svg id="svg-hard-stroke" width="16" height="16" viewBox="0 0 24 24" fill="none">
            <path id="path-hard-stroke" stroke="#18181b" stroke-width="2" d="M5 12l7-7 7 7"></path>
          </svg>
        </button>
        <div id="conv-messages">
          <div data-testid="user-message" data-step-index="0">Verify cross-theme scroll button contrast</div>
        </div>
      </div>
    </div>
  </div>
  <script>
    window.__APP_CONFIG__ = { csrfToken: 'issue562-test-token' };
    window.contextMeterAPI = {
      getRuntimeInfo: async () => ({ ok: true, backendVersion: '1.1.64', backendSource: 'electron-ipc' }),
      getSettings: async () => ({
        displayMode: 'full',
        panelDockMode: 'popover',
        sessionFourViewsEnabled: true,
        uiPreferences: { displayMode: 'full', sessionFourViewsEnabled: true }
      }),
      saveSettings: async () => ({ ok: true }),
      scan: async () => ({
        ok: true,
        data: {
          found: true,
          route: '${cid}',
          cascadeId: '${cid}',
          title: 'Issue 562 Session',
          model: 'gemini-4-carbon-high',
          usedTokens: 16000,
          contextUsed: 16000,
          contextLimit: 200000,
          turns: 1,
          steps: 2,
          requests: []
        }
      }),
      getTokenHistory: async () => ({ ok: true, loading: false, summary: {}, dailyMap: {}, dailyModelMap: {} }),
      getQuota: async () => ({ ok: true, snapshot: null })
    };
  </script>
  <script src="/meter-core.js"></script>
  <script src="/meter-renderer.js"></script>
</body>
</html>`;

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
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const port = srv.address().port;

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-issue562-chrome-'));
  const chromeEnv = { ...process.env };
  if (process.platform === 'win32' && process.env.HOMEDRIVE && process.env.HOMEPATH) {
    const sysHome = `${process.env.HOMEDRIVE}${process.env.HOMEPATH}`;
    chromeEnv.USERPROFILE = sysHome;
    chromeEnv.HOME = sysHome;
  }

  const proc = spawn(browserExe, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--window-size=1280,800',
    `http://127.0.0.1:${port}/`
  ], { stdio: ['ignore', 'ignore', 'pipe'], env: chromeEnv });

  let cdp = null;
  t.after(async () => {
    try { cdp?.close(); } catch { }
    try { proc.kill(); } catch { }
    try { srv.close(); } catch { }
    await new Promise((r) => setTimeout(r, 150));
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
    try { fs.rmSync(tmpBuildDir, { recursive: true, force: true }); } catch { }
  });

  const wsEndpoint = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('DevToolsActivePort timeout')), 10000);
    let stderrBuf = '';
    proc.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8');
      const m = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    proc.once('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Browser exited ${code}: ${stderrBuf}`));
    });
  });

  const targets = await (await fetch(wsEndpoint.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '/json/list'))).json();
  const pageTarget = targets.find((x) => x.type === 'page') || targets[0];
  cdp = new MiniCdpClient(pageTarget.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send('Page.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/` });

  await cdp.evaluate(`new Promise((resolve, reject) => {
    const start = Date.now();
    const poll = () => {
      if (window.__AGContextMeter) {
        try { window.__AGContextMeter.setSessionFourViewsEnabled(true, { persist: false }); } catch {}
      }
      const tabs = document.querySelector('[data-om-session-tabs="true"]');
      const cpRoot = document.getElementById('ag-cmdk-nav-root');
      if (tabs && cpRoot && document.documentElement.getAttribute('data-om-session-tabs-visible') === 'true') {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', ctrlKey: true, bubbles: true, cancelable: true }));
        return resolve(true);
      }
      if (Date.now() - start > 8000) return reject(new Error('Mount timeout'));
      setTimeout(poll, 40);
    };
    poll();
  })`);

  async function measureCurrentThemeSnapshot(osScheme, setupScript) {
    await cdp.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value: osScheme }]
    });
    return cdp.evaluate(`(async () => {
      const htmlEl = document.documentElement;
      const bodyEl = document.body;
      htmlEl.className = '';
      bodyEl.className = '';
      for (const attr of ['data-theme', 'data-panel-tone', 'data-agy-theme', 'style']) {
        htmlEl.removeAttribute(attr);
        bodyEl.removeAttribute(attr);
      }
      const cpRoot = document.getElementById('ag-cmdk-nav-root');
      if (cpRoot) {
        cpRoot.classList.remove('dark-theme', 'light-theme');
      }
      ${setupScript}
      await new Promise((r) => setTimeout(r, 35));
      const btnAttr = document.getElementById('btn-scroll-top-attr-none');
      const btnCss = document.getElementById('btn-scroll-top-css-none');
      const btnHard = document.getElementById('btn-scroll-top-hardcoded-stroke');
      const svgAttr = document.getElementById('svg-attr-none');
      const pathAttr = document.getElementById('path-attr-none');
      const svgCss = document.getElementById('svg-css-none');
      const pathCss = document.getElementById('path-css-none');
      const pathHard = document.getElementById('path-hard-stroke');
      const cpPanel = document.querySelector('#ag-cmdk-nav-root .ag-cp-panel');
      const cpInput = document.querySelector('#ag-cmdk-nav-root .ag-cp-input');
      const cpOverlay = document.querySelector('#ag-cmdk-nav-root .ag-cp-overlay');
      const csBtn = getComputedStyle(btnAttr);
      const csBtnCss = getComputedStyle(btnCss);
      const csBtnHard = getComputedStyle(btnHard);
      return {
        tabsTone: htmlEl.getAttribute('data-om-session-tabs-tone'),
        tabsVisible: htmlEl.getAttribute('data-om-session-tabs-visible'),
        bodyBg: getComputedStyle(bodyEl).backgroundColor,
        btnBg: csBtn.backgroundColor,
        btnColor: csBtn.color,
        btnBorderColor: csBtn.borderTopColor,
        btnCssBg: csBtnCss.backgroundColor,
        btnCssColor: csBtnCss.color,
        btnHardBg: csBtnHard.backgroundColor,
        btnHardColor: csBtnHard.color,
        svgAttrFill: getComputedStyle(svgAttr).fill,
        pathAttrFill: getComputedStyle(pathAttr).fill,
        pathAttrStroke: getComputedStyle(pathAttr).stroke,
        svgCssFill: getComputedStyle(svgCss).fill,
        pathCssFill: getComputedStyle(pathCss).fill,
        pathCssStroke: getComputedStyle(pathCss).stroke,
        pathHardFill: getComputedStyle(pathHard).fill,
        pathHardStroke: getComputedStyle(pathHard).stroke,
        cpThemeAttr: cpRoot ? cpRoot.getAttribute('data-ag-cp-theme') : null,
        cpPanelBg: cpPanel ? getComputedStyle(cpPanel).backgroundColor : '',
        cpInputColor: cpInput ? getComputedStyle(cpInput).color : '',
        cpOverlayBg: cpOverlay ? getComputedStyle(cpOverlay).backgroundColor : ''
      };
    })()`);
  }

  function assertDarkOutcome(snap, label) {
    assert.equal(snap.tabsTone, 'dark', `[${label}] data-om-session-tabs-tone 应为 dark`);
    const backdrop = parseRgba(snap.bodyBg) || { r: 19, g: 19, b: 22 };
    const btnBg = compositeOver(snap.btnBg, backdrop);
    const btnFg = parseRgba(snap.btnColor);
    assert.ok(btnBg && btnBg.r <= 35 && btnBg.g <= 35 && btnBg.b <= 40, `[${label}] 回到顶部圆钮应为深色底，实测=${snap.btnBg}`);
    assert.deepEqual({ r: btnFg.r, g: btnFg.g, b: btnFg.b }, { r: 236, g: 236, b: 239 }, `[${label}] 回到顶部圆钮前景应为 #ececef，实测=${snap.btnColor}`);
    const btnRatio = computeContrastRatio(btnFg, btnBg);
    assert.ok(btnRatio >= 12, `[${label}] 深色圆钮前景与背景对比度应 >= 12:1，实测=${btnRatio.toFixed(2)}`);

    assert.equal(snap.svgAttrFill, 'none', `[${label}] fill="none" 线性 SVG 不得被填成实心块`);
    assert.equal(snap.pathAttrFill, 'none', `[${label}] fill="none" 子 path 不得被填成实心块`);
    assert.equal(snap.svgCssFill, 'none', `[${label}] CSS 类名 fill:none 线性 SVG 不得被填成实心块`);
    assert.equal(snap.pathCssFill, 'none', `[${label}] CSS 类名 fill:none 子 path 不得被填成实心块`);
    assert.equal(snap.pathHardFill, 'none', `[${label}] 硬编码 stroke 的线性 path fill 必须保持 none`);
    assert.equal(snap.pathAttrStroke, 'rgb(236, 236, 239)', `[${label}] currentColor 线性箭头 stroke 应为亮白色`);
    assert.equal(snap.pathCssStroke, 'rgb(236, 236, 239)', `[${label}] 外部 CSS 线性箭头 stroke 应为亮白色`);
    assert.equal(snap.pathHardStroke, 'rgb(236, 236, 239)', `[${label}] 硬编码暗色 stroke 线性箭头在深色下应继承亮白 currentColor`);

    const overlayBg = parseRgba(snap.cpOverlayBg);
    assert.ok(overlayBg && overlayBg.r <= 20 && overlayBg.b <= 25, `[${label}] 命令面板遮罩应保持深色，实测=${snap.cpOverlayBg}`);
    const cpBackdrop = compositeOver(snap.cpOverlayBg, backdrop);
    const cpBg = compositeOver(snap.cpPanelBg, cpBackdrop);
    const cpFg = parseRgba(snap.cpInputColor);
    assert.ok(cpBg && cpBg.r <= 40 && cpBg.g <= 45 && cpBg.b <= 52, `[${label}] 命令面板应保持深色底，实测=${snap.cpPanelBg}`);
    const cpRatio = computeContrastRatio(cpFg, cpBg);
    assert.ok(cpRatio >= 12, `[${label}] 深色命令面板文字对比度应 >= 12:1，实测=${cpRatio.toFixed(2)}`);
  }

  function assertLightOutcome(snap, label) {
    assert.equal(snap.tabsTone, 'light', `[${label}] data-om-session-tabs-tone 应为 light`);
    const backdrop = parseRgba(snap.bodyBg) || { r: 248, g: 249, b: 251 };
    const btnBg = compositeOver(snap.btnBg, backdrop);
    const btnFg = parseRgba(snap.btnColor);
    assert.ok(btnBg && btnBg.r >= 235 && btnBg.g >= 235 && btnBg.b >= 240, `[${label}] 回到顶部圆钮应为浅白底而非黑底，实测=${snap.btnBg}`);
    assert.deepEqual({ r: btnFg.r, g: btnFg.g, b: btnFg.b }, { r: 24, g: 24, b: 27 }, `[${label}] 回到顶部圆钮前景应为 #18181b，实测=${snap.btnColor}`);
    const btnRatio = computeContrastRatio(btnFg, btnBg);
    assert.ok(btnRatio >= 12, `[${label}] 浅色圆钮前景与背景对比度应 >= 12:1（杜绝黑底黑箭头），实测=${btnRatio.toFixed(2)}`);

    assert.equal(snap.svgAttrFill, 'none', `[${label}] fill="none" 线性 SVG 不得被填成实心黑块`);
    assert.equal(snap.pathAttrFill, 'none', `[${label}] fill="none" 子 path 不得被填成实心黑块`);
    assert.equal(snap.svgCssFill, 'none', `[${label}] CSS 类名 fill:none 线性 SVG 不得被填成实心黑块`);
    assert.equal(snap.pathCssFill, 'none', `[${label}] CSS 类名 fill:none 子 path 不得被填成实心黑块`);
    assert.equal(snap.pathHardFill, 'none', `[${label}] 硬编码 stroke 的线性 path fill 必须保持 none`);
    assert.equal(snap.pathAttrStroke, 'rgb(24, 24, 27)', `[${label}] currentColor 线性箭头 stroke 应为深色 #18181b`);
    assert.equal(snap.pathCssStroke, 'rgb(24, 24, 27)', `[${label}] 外部 CSS 线性箭头 stroke 应为深色 #18181b`);
    assert.equal(snap.pathHardStroke, 'rgb(24, 24, 27)', `[${label}] 硬编码 stroke 线性箭头在浅色下应为深色 #18181b`);

    const overlayBg = parseRgba(snap.cpOverlayBg);
    assert.ok(overlayBg && overlayBg.r >= 200 && overlayBg.g >= 210, `[${label}] 命令面板遮罩应切换为浅色遮罩，实测=${snap.cpOverlayBg}`);
    const cpBackdrop = compositeOver(snap.cpOverlayBg, backdrop);
    const cpBg = compositeOver(snap.cpPanelBg, cpBackdrop);
    const cpFg = parseRgba(snap.cpInputColor);
    assert.ok(cpBg && cpBg.r >= 235 && cpBg.g >= 238 && cpBg.b >= 242, `[${label}] 命令面板应为浅白底，实测=${snap.cpPanelBg}`);
    const cpRatio = computeContrastRatio(cpFg, cpBg);
    assert.ok(cpRatio >= 12, `[${label}] 浅色命令面板文字对比度应 >= 12:1，实测=${cpRatio.toFixed(2)}`);
  }

  const q1Cases = [
    ['Q1-html.dark+OS-light', `htmlEl.classList.add('dark');`],
    ['Q1-data-theme-dark+OS-light', `htmlEl.setAttribute('data-theme', 'dark');`],
    ['Q1-data-panel-tone-dark+OS-light', `htmlEl.setAttribute('data-panel-tone', 'dark');`],
    ['Q1-agy-theme-dark+OS-light', `htmlEl.setAttribute('data-agy-theme', 'Default (Dark)');`],
    ['Q1-color-scheme-dark+OS-light', `htmlEl.setAttribute('style', 'color-scheme: dark;');`],
    ['Q1-body.dark+OS-light', `bodyEl.classList.add('dark');`]
  ];
  for (const [label, script] of q1Cases) {
    const snap = await measureCurrentThemeSnapshot('light', script);
    assertDarkOutcome(snap, label);
  }

  const q2Cases = [
    ['Q2-html-panel-tone-light+OS-dark', `htmlEl.setAttribute('data-panel-tone', 'light');`],
    ['Q2-color-scheme-light+OS-dark', `htmlEl.setAttribute('style', 'color-scheme: light;');`],
    ['Q2-body.light+OS-dark', `bodyEl.classList.add('light');`],
    ['Q2-body-data-theme-light+OS-dark', `bodyEl.setAttribute('data-theme', 'light');`],
    ['Q2-body-panel-tone-light+OS-dark', `bodyEl.setAttribute('data-panel-tone', 'light');`],
    ['Q2-agy-theme-light+OS-dark', `htmlEl.setAttribute('data-agy-theme', 'Catppuccin (Light / Latte)');`],
    ['Q2-html.light+OS-dark', `htmlEl.classList.add('light');`],
    ['Q2-html-data-theme-light+OS-dark', `htmlEl.setAttribute('data-theme', 'light');`]
  ];
  for (const [label, script] of q2Cases) {
    const snap = await measureCurrentThemeSnapshot('dark', script);
    assertLightOutcome(snap, label);
  }

  const q3PureDarkExplicit = await measureCurrentThemeSnapshot('dark', `htmlEl.classList.add('dark'); htmlEl.setAttribute('data-theme', 'dark');`);
  assertDarkOutcome(q3PureDarkExplicit, 'Q3-pure-dark-explicit');
  const q3PureDarkImplicit = await measureCurrentThemeSnapshot('dark', ``);
  assertDarkOutcome(q3PureDarkImplicit, 'Q3-pure-dark-os-only');

  const q4PureLightExplicit = await measureCurrentThemeSnapshot('light', `htmlEl.classList.add('light'); htmlEl.setAttribute('data-theme', 'light');`);
  assertLightOutcome(q4PureLightExplicit, 'Q4-pure-light-explicit');
  const q4PureLightImplicit = await measureCurrentThemeSnapshot('light', ``);
  assertLightOutcome(q4PureLightImplicit, 'Q4-pure-light-os-only');

  const cleanupSnap = await cdp.evaluate(`(() => {
    window.__AGContextMeter.setSessionFourViewsEnabled(false, { persist: false });
    return {
      hasVisibleAttr: document.documentElement.hasAttribute('data-om-session-tabs-visible'),
      hasToneAttr: document.documentElement.hasAttribute('data-om-session-tabs-tone')
    };
  })()`);
  assert.equal(cleanupSnap.hasVisibleAttr, false, '关闭四视图后应清理 data-om-session-tabs-visible');
  assert.equal(cleanupSnap.hasToneAttr, false, '关闭四视图后应清理 data-om-session-tabs-tone');
});
