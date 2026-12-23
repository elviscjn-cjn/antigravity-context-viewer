'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const SWITCH_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'theme-tri-switch.js'), 'utf8');
const MAIN_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'main.js'), 'utf8');

function loadThemeTriSwitchModule() {
  const win = {};
  const fn = new Function('window', 'module', 'exports', `${SWITCH_SRC}\n;`);
  fn(win, {}, {});
  return win.AGThemeTriSwitch;
}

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
    '/usr/bin/chromium'
  ].filter(Boolean);
  for (const p of candidates) {
    try { if (fs.existsSync(p)) return p; } catch { }
  }
  return null;
}

async function waitForJson(url, timeoutMs = 12000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch { }
    await new Promise((r) => setTimeout(r, 80));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.seq = 0;
    this.pending = new Map();
    this.readyPromise = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve(), { once: true });
      this.ws.addEventListener('error', (err) => reject(err), { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(String(ev.data || ''));
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve, reject } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
          else resolve(msg.result);
        }
      } catch { }
    });
  }

  async connect() { await this.readyPromise; }

  async send(method, params = {}) {
    const id = ++this.seq;
    const p = new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); });
    this.ws.send(JSON.stringify({ id, method, params }));
    return p;
  }

  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (res?.exceptionDetails) {
      const desc = res.exceptionDetails.exception?.description || res.exceptionDetails.text || JSON.stringify(res.exceptionDetails);
      throw new Error(`Page eval error: ${desc}`);
    }
    return res?.result?.value;
  }

  close() { try { this.ws.close(); } catch { } }
}

test('1. 紧凑三态切换胶囊导出几何常量与三档 0.0px 同心对称关系', () => {
  const mod = loadThemeTriSwitchModule();
  assert.equal(mod.TRACK_W, 296, 'TRACK_W 必须收窄为 296');
  assert.equal(mod.TRACK_H, 112, 'TRACK_H 必须为 112');
  assert.equal(mod.THUMB_W, 88, 'THUMB_W 必须为 88');
  assert.equal(mod.THUMB_H, 96, 'THUMB_H 必须为 96');
  assert.equal(mod.TRAVEL_PX, mod.TRACK_W - 16 - mod.THUMB_W, 'TRAVEL_PX 必须等于 TRACK_W - 16 - THUMB_W');
  assert.equal(mod.TRAVEL_PX, 192, 'TRAVEL_PX 必须为 192');
  assert.equal(mod.CANVAS_CSS, 68, 'CANVAS_CSS 必须为 68');
  assert.equal(mod.ZOOM, 0.19, 'ZOOM 必须为 0.19');
  assert.equal(Math.round(mod.TRACK_W * mod.ZOOM), 56, '外部宽度必须为 56px');
  assert.equal(Math.round(mod.TRACK_H * mod.ZOOM), 21, '外部高度必须为 21px');

  // 三档中心与 .stop-hints 三等分格中心严格 0.0px 重合
  const pad = 8;
  const stopHintPad = 4;
  const cellW = (mod.TRACK_W - stopHintPad * 2) / 3;
  const thumbCenters = [
    pad + mod.THUMB_W / 2,
    pad + mod.TRAVEL_PX * 0.5 + mod.THUMB_W / 2,
    pad + mod.TRAVEL_PX + mod.THUMB_W / 2
  ];
  const hintCenters = [
    stopHintPad + cellW * 0.5,
    stopHintPad + cellW * 1.5,
    stopHintPad + cellW * 2.5
  ];
  assert.deepEqual(thumbCenters, [52, 148, 244], '三档滑块中心应为 52 / 148 / 244');
  assert.deepEqual(hintCenters, thumbCenters, '三档提示图标格中心应与滑块中心 0.0px 同心重合');
  assert.equal(pad + mod.TRAVEL_PX + mod.THUMB_W, mod.TRACK_W - pad, '右档右缘应与轨道右侧对称留白 8px');
  assert.equal(pad + mod.THUMB_H + pad, mod.TRACK_H, '上下留白各 8px 应严格等于 TRACK_H');

  // 样式像素与圆角契约校验
  assert.match(SWITCH_SRC, /:host\s*\{[^}]*margin-left:\s*2px;/);
  assert.match(SWITCH_SRC, /\.stop-hints\s*\{[^}]*padding:\s*0 4px;/);
  assert.match(SWITCH_SRC, /\.stop-hint svg\s*\{\s*width:\s*38px;\s*height:\s*38px;/);
  assert.match(SWITCH_SRC, /\.anchor\s*\{[^}]*top:\s*8px;\s*left:\s*8px;/);
  assert.match(SWITCH_SRC, /\.bloom\s*\{[^}]*inset:\s*-8px;\s*border-radius:\s*34px;/);
  assert.match(SWITCH_SRC, /\.halo\s*\{[^}]*border-radius:\s*29px;/);
  assert.match(SWITCH_SRC, /\.crisp\s*\{[^}]*border-radius:\s*27\.5px;/);
  assert.match(SWITCH_SRC, /\.body\s*\{[^}]*border-radius:\s*26px;/);
  assert.match(SWITCH_SRC, /\.reflect\s*\{[^}]*border-radius:\s*26px;/);

  // main.js 顶栏挂载收敛为 0px 外边距（直接复用宿主 flex gap-1）
  const mountFnIdx = MAIN_SRC.indexOf('function ensureMenuBarThemeSwitch()');
  assert.ok(mountFnIdx > 0, '必须存在 ensureMenuBarThemeSwitch');
  const mountFnSlice = MAIN_SRC.slice(mountFnIdx, mountFnIdx + 2400);
  assert.match(mountFnSlice, /menuBarThemeSwitch\.host\.style\.marginLeft\s*=\s*'0px';/);
});

test('2. 粒子点阵在 CANVAS_CSS=68 内渲染无裁切且三档节点完整', () => {
  const mod = loadThemeTriSwitchModule();
  const drawn = [];
  const ctx = {
    canvas: { style: {} },
    clearRect() {},
    save() {},
    restore() {},
    beginPath() {},
    roundRect(x, y, w, h) { drawn.push({ x, y, w, h }); },
    rect(x, y, w, h) { drawn.push({ x, y, w, h }); },
    fill() {}
  };
  for (const p of [0, 0.5, 1]) {
    drawn.length = 0;
    mod.renderParticles(ctx, p, 1000, [255, 255, 255]);
    assert.ok(drawn.length >= 20, `p=${p} 应渲染足够点阵像素`);
    for (const d of drawn) {
      assert.ok(d.x >= 0 && d.y >= 0 && d.x + d.w <= mod.CANVAS_CSS + 0.5 && d.y + d.h <= mod.CANVAS_CSS + 0.5,
        `p=${p} 点阵越界 (${d.x.toFixed(1)}, ${d.y.toFixed(1)}, ${d.w.toFixed(1)}, ${d.h.toFixed(1)}) > ${mod.CANVAS_CSS}`);
    }
  }
});

test('3. 模拟 256px 左侧栏与 search right=182px 顶栏挂载实测 left=186px / right=242px < 256px 且三档点击拖拽正常', async (t) => {
  const browserPath = findBrowserExecutable();
  if (!browserPath) {
    t.skip('未检测到本机 Chrome/Edge，跳过真实 Chromium 几何验收');
    return;
  }

  const html = `<!DOCTYPE html>
<html lang="zh-CN" data-theme="dark">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #181818; color: #f4f4f5; }
  #shell { position: relative; width: 640px; height: 200px; }
  #sidebar { position: absolute; left: 0; top: 0; width: 256px; height: 100%; background: #1b1b1d; border-right: 1px solid rgba(255,255,255,0.08); }
  #topbar-left {
    position: absolute; left: 0; top: 0; height: 34px; padding-left: 90px;
    display: flex; align-items: center; gap: 4px;
  }
  .host-btn { width: 28px; height: 28px; padding: 0; border: 0; border-radius: 6px; background: rgba(255,255,255,0.08); flex-shrink: 0; }
</style>
</head>
<body>
  <div id="shell">
    <aside id="sidebar" class="bg-sidebar"></aside>
    <div id="topbar-left">
      <button class="host-btn" id="btn-back"></button>
      <button class="host-btn" id="btn-fwd"></button>
      <button class="host-btn" id="btn-search"></button>
    </div>
  </div>
  <script src="/theme-tri-switch.js"></script>
  <script>
  (function () {
    window.__mode = 'dark';
    window.__events = [];
    const row = document.getElementById('topbar-left');
    const sw = window.AGThemeTriSwitch.mount({
      document,
      window,
      labels: { group: 'Theme', light: 'Light', auto: 'System', dark: 'Dark' },
      getMode: () => window.__mode,
      getEffective: () => (window.__mode === 'light' ? 'light' : 'dark'),
      onSelect: (m) => { window.__mode = m; window.__events.push(m); },
      onDragProgress: () => {},
      onDragCancel: () => {}
    });
    sw.host.style.webkitAppRegion = 'no-drag';
    sw.host.style.appRegion = 'no-drag';
    sw.host.style.pointerEvents = 'auto';
    sw.host.style.flexShrink = '0';
    sw.host.style.marginLeft = '0px';
    row.appendChild(sw.host);
    window.__sw = sw;
    window.__ready = true;
  })();
  </script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    if (String(req.url || '/') === '/theme-tri-switch.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(SWITCH_SRC);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const debugPort = 34000 + Math.floor(Math.random() * 8000);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-tri-compact-'));
  const proc = spawn(browserPath, [
    '--headless=new', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--hide-scrollbars', '--force-device-scale-factor=1',
    `--remote-debugging-port=${debugPort}`, `--user-data-dir=${userDataDir}`,
    '--window-size=640,200', `http://127.0.0.1:${port}/`
  ], { stdio: 'ignore', windowsHide: true });

  try {
    const targets = await waitForJson(`http://127.0.0.1:${debugPort}/json/list`, 12000);
    const pageTarget = targets.find((x) => x.type === 'page' && x.webSocketDebuggerUrl);
    assert.ok(pageTarget);
    const cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      if (await cdp.evaluate('Boolean(window.__ready)').catch(() => false)) break;
      await new Promise((r) => setTimeout(r, 60));
    }

    const metrics = await cdp.evaluate(`(() => {
      const searchRect = document.getElementById('btn-search').getBoundingClientRect();
      const sidebarRect = document.getElementById('sidebar').getBoundingClientRect();
      const hostRect = document.getElementById('ag-theme-tri-switch-host').getBoundingClientRect();
      const trackRect = window.__sw.host.shadowRoot.querySelector('.track').getBoundingClientRect();
      const canvas = window.__sw.host.shadowRoot.querySelector('canvas');
      const ctx = canvas.getContext('2d');
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let nonTransparentPixels = 0;
      for (let i = 3; i < data.length; i += 4) if (data[i] > 20) nonTransparentPixels++;
      return {
        searchRight: searchRect.right,
        sidebarRight: sidebarRect.right,
        host: { left: hostRect.left, right: hostRect.right, width: hostRect.width, height: hostRect.height },
        track: { left: trackRect.left, top: trackRect.top, width: trackRect.width, height: trackRect.height },
        nonTransparentPixels
      };
    })()`);

    assert.equal(Math.round(metrics.searchRight), 182, `搜索按钮右缘应为 182px，实测 ${metrics.searchRight}`);
    assert.equal(Math.round(metrics.sidebarRight), 256, `侧栏右边界应为 256px，实测 ${metrics.sidebarRight}`);
    assert.equal(Math.round(metrics.host.left), 186, `开关左缘应为 186px，实测 ${metrics.host.left}`);
    assert.equal(Math.round(metrics.host.width), 56, `开关宽度应为 56px，实测 ${metrics.host.width}`);
    assert.equal(Math.round(metrics.host.height), 21, `开关高度应为 21px，实测 ${metrics.host.height}`);
    assert.equal(Math.round(metrics.host.right), 242, `开关右缘应为 242px，实测 ${metrics.host.right}`);
    assert.ok(metrics.host.right < metrics.sidebarRight, `开关右缘(${metrics.host.right})必须小于侧栏边界(${metrics.sidebarRight})`);
    assert.ok(metrics.nonTransparentPixels > 100, `粒子点阵画布必须有可见渲染像素，实测 ${metrics.nonTransparentPixels}`);

    // 三档直点与拖拽验证
    const cy = metrics.track.top + metrics.track.height / 2;
    const xDark = metrics.track.left + metrics.track.width * 0.16;
    const xAuto = metrics.track.left + metrics.track.width * 0.5;
    const xLight = metrics.track.left + metrics.track.width * 0.84;

    const clickAt = async (x) => {
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y: cy, button: 'left', clickCount: 1 });
      await new Promise((r) => setTimeout(r, 25));
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y: cy, button: 'left', clickCount: 1 });
      await new Promise((r) => setTimeout(r, 90));
    };

    await clickAt(xLight);
    assert.equal(await cdp.evaluate('window.__mode'), 'light', '点击右档应切换为 light');
    await clickAt(xAuto);
    assert.equal(await cdp.evaluate('window.__mode'), 'auto', '点击中档应切换为 auto');
    await clickAt(xDark);
    assert.equal(await cdp.evaluate('window.__mode'), 'dark', '点击左档应切换为 dark');

    // 拖拽从 dark -> light
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: xDark, y: cy, button: 'left', clickCount: 1 });
    for (let i = 1; i <= 6; i++) {
      const xi = xDark + ((xLight - xDark) * i) / 6;
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: xi, y: cy, buttons: 1 });
      await new Promise((r) => setTimeout(r, 15));
    }
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: xLight, y: cy, button: 'left', clickCount: 1 });
    await new Promise((r) => setTimeout(r, 90));
    assert.equal(await cdp.evaluate('window.__mode'), 'light', '拖拽到右侧应切换为 light');

    cdp.close();
  } finally {
    try { proc.kill(); } catch { }
    try { server.close(); } catch { }
    await new Promise((r) => setTimeout(r, 250));
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
});
