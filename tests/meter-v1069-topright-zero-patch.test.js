'use strict';

/**
 * v1.0.69 专项回归测试：
 * 彻底根除 Antigravity 2.42.0 客户端右上角窗口控制三键（— ❐ ×）与侧栏切换键（[◫]）
 * 在常规非思考态及全状态（深色/浅色/自定义 Nord 主题/侧栏展开+思考流光态）下的矩形灰色底块色差。
 *
 * 验证内容：
 * 1. 源码与打包产物契约：全状态无门控透明化外层壳、常态内部按钮去底保留悬停/聚焦/激活态、
 *    markHostTopRightControlWrappers 1~3 层标记与卸载彻底还原。
 * 2. 真实无头 Chromium (2x DPR) 注入真实 lib/meter-renderer.js：
 *    - 精简模式常规非思考态（侧栏收起）：两块外层灰底归零，PNG 实拍像素 RGB 差值 === 0；
 *    - 悬停 — 恢复原生微亮底色，悬停 × 恢复 #e81123 (232,17,35) 原生红底白字；
 *    - 保护“打开 IDE ⌄”胶囊、弹窗关闭键、左侧栏与大圆角容器零误伤；
 *    - 支持无 data-testid 仅带 aria-label="Minimize/Maximize/Close" 与中文标签的外层 1~3 层外壳；
 *    - 宿主 React 重挂载顶栏与路由切换自动补标；
 *    - dispose() 卸载后 100% 清理 data-ag-top-ctrl-wrap 与样式节点；
 *    - 浅色常规态、Nord 主题态、侧栏展开+思考流光态全状态实测 RGB 差值 === 0。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const MAIN_SRC = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'main.js'), 'utf8');
const CORE_SRC = fs.readFileSync(path.join(ROOT, 'lib', 'meter-core.js'), 'utf8');
const BUNDLE_SRC = fs.readFileSync(path.join(ROOT, 'lib', 'meter-renderer.js'), 'utf8');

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

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
  });
}

async function waitForJson(url, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch { }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error(`Timeout waiting for ${url}`);
}

class SimpleCdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.seq = 0;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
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
  async connect() { await this.ready; }
  send(method, params = {}) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (res?.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Eval error');
    }
    return res?.result?.value;
  }
  close() { try { this.ws.close(); } catch { } }
}

/**
 * 纯原生 PNG 解码器（支持 8-bit TrueColor / TrueColor+Alpha 与 5 种标准行滤镜），
 * 用于直接读取无头 Chromium 截屏字节并做精确像素 RGB 断言。
 */
function decodePng(buf) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (!buf.subarray(0, 8).equals(sig)) throw new Error('Invalid PNG signature');
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks = [];
  while (offset < buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const data = buf.subarray(offset + 8, offset + 8 + len);
    offset += 12 + len;
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }
  assert.equal(bitDepth, 8, `仅支持 8-bit PNG，实际=${bitDepth}`);
  const bpp = colorType === 6 ? 4 : (colorType === 2 ? 3 : 0);
  assert.ok(bpp === 3 || bpp === 4, `仅支持 RGB/RGBA PNG，实际 colorType=${colorType}`);
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const stride = width * bpp;
  const pixels = Buffer.alloc(height * stride);
  const paeth = (a, b, c) => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    if (pa <= pb && pa <= pc) return a;
    if (pb <= pc) return b;
    return c;
  };
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    const srcOff = y * (stride + 1) + 1;
    const dstOff = y * stride;
    for (let x = 0; x < stride; x++) {
      const cur = raw[srcOff + x];
      const a = x >= bpp ? pixels[dstOff + x - bpp] : 0;
      const b = y > 0 ? pixels[dstOff - stride + x] : 0;
      const c = (x >= bpp && y > 0) ? pixels[dstOff - stride + x - bpp] : 0;
      let val = cur;
      if (f === 1) val = (cur + a) & 0xff;
      else if (f === 2) val = (cur + b) & 0xff;
      else if (f === 3) val = (cur + ((a + b) >> 1)) & 0xff;
      else if (f === 4) val = (cur + paeth(a, b, c)) & 0xff;
      pixels[dstOff + x] = val;
    }
  }
  return {
    width,
    height,
    getRgb(px, py) {
      const x = Math.max(0, Math.min(width - 1, Math.round(px)));
      const y = Math.max(0, Math.min(height - 1, Math.round(py)));
      const idx = y * stride + x * bpp;
      return [pixels[idx], pixels[idx + 1], pixels[idx + 2]];
    }
  };
}

function rgbMaxDiff(a, b) {
  return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
}

test('1. 源码与打包产物契约：全状态零门控外层透明规则 + 常态按钮规则保留悬停/聚焦/激活 + 外层壳标记与卸载清理', () => {
  for (const [label, src] of [['src/renderer/main.js', MAIN_SRC], ['lib/meter-renderer.js', BUNDLE_SRC]]) {
    assert.match(
      src,
      /'\[data-testid="window-controls-reserve"\],\[data-testid="custom-window-controls"\],\.window-controls,\.window-controls-container,\[data-ag-top-ctrl-wrap="true"\],html\.ag-dynbg-active \[data-side-panel-strip\]\{background:transparent !important;background-color:transparent !important;background-image:none !important;border-color:transparent !important;box-shadow:none !important;\}'/,
      `${label} 必须在全状态下无前缀门控透明化右上角窗口三键与侧栏外壳`
    );
    assert.match(
      src,
      /\[data-testid="toggle-aux-sidebar"\]:not\(:hover\):not\(:active\):not\(:focus-visible\):not\(\[aria-pressed="true"\]\):not\(\[data-state="open"\]\)/,
      `${label} 必须仅在常态透明化 toggle-aux-sidebar 并保留悬停/激活/展开反馈`
    );
    assert.match(
      src,
      /\[data-testid="custom-window-controls"\] button:not\(:hover\):not\(:active\):not\(:focus-visible\):not\(\[aria-pressed="true"\]\):not\(\[data-state="open"\]\)/,
      `${label} 必须仅在常态透明化 custom-window-controls 内部按钮并保留原生悬停/关闭红底`
    );
    assert.match(
      src,
      /\[data-ag-top-ctrl-wrap="true"\] > button:not\(:hover\):not\(:active\):not\(:focus-visible\):not\(\[aria-pressed="true"\]\):not\(\[data-state="open"\]\)/,
      `${label} 必须覆盖外层标记壳直属按钮的常态透明`
    );
    assert.match(src, /function markHostTopRightControlWrappers\(/, `${label} 必须定义 markHostTopRightControlWrappers`);
    assert.match(src, /function clearHostTopRightControlWrappers\(/, `${label} 必须定义 clearHostTopRightControlWrappers`);
    assert.match(src, /function scheduleMarkHostTopRightControlWrappers\(/, `${label} 必须定义 scheduleMarkHostTopRightControlWrappers`);
  }
});

function buildFixtureHtml({
  themeClass = 'dark',
  titlebarBg = '#18181a',
  patchBg = '#28292e',
  ideBtnBg = '#232429',
  fg = '#e4e4e7',
  hoverBg = 'rgba(255, 255, 255, 0.11)',
  sidebarBg = '#131315',
  auxOpen = false,
  thinkingDynBg = false,
  ariaOnlyWco = false
} = {}) {
  const htmlAttrs = [
    `class="${themeClass}${thinkingDynBg ? ' ag-dynbg-active ag-dynbg-thinking' : ''}"`,
    auxOpen ? 'data-ag-aux-panel-open="true"' : ''
  ].filter(Boolean).join(' ');

  const wcoMarkup = ariaOnlyWco
    ? `<div id="wco-outer-shell" class="wco-outer-shell">
         <div id="wco-mid-shell" class="wco-mid-shell">
           <button id="btn-min" class="win-btn" type="button" aria-label="Minimize">—</button>
           <button id="btn-max" class="win-btn" type="button" aria-label="Maximize">❐</button>
           <button id="btn-close" class="win-btn win-close-btn" type="button" aria-label="Close">×</button>
         </div>
       </div>`
    : `<div id="wco-outer-shell" class="wco-outer-shell">
         <div id="wco-reserve" data-testid="window-controls-reserve" class="wco-reserve">
           <div id="wco-controls" data-testid="custom-window-controls" class="wco-controls">
             <button id="btn-min" class="win-btn" type="button" aria-label="Minimize">—</button>
             <button id="btn-max" class="win-btn" type="button" aria-label="Maximize">❐</button>
             <button id="btn-close" class="win-btn win-close-btn" type="button" aria-label="Close">×</button>
           </div>
         </div>
       </div>`;

  return `<!doctype html>
<html lang="zh-CN" ${htmlAttrs}>
<head>
<meta charset="utf-8">
<style>
  :root {
    --background: ${titlebarBg};
    --ag-host-chat-bg: ${titlebarBg};
    --foreground: ${fg};
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; width: 1280px; height: 720px;
    background: ${titlebarBg}; color: ${fg};
    font-family: "Segoe UI", "Microsoft YaHei UI", sans-serif;
    overflow: hidden;
  }
  .agy-shell {
    display: flex; width: 1280px; height: 720px;
    background: ${thinkingDynBg ? 'linear-gradient(180deg, #1b2436 0%, #161b28 100%)' : titlebarBg};
    position: relative;
  }
  aside.bg-sidebar {
    width: 240px; height: 720px; background: ${sidebarBg};
    border-right: 1px solid rgba(127,127,127,0.14);
    padding: 12px; flex-shrink: 0;
  }
  .sidebar-btn-wrap {
    width: 120px; height: 32px; background: ${patchBg}; display: flex; align-items: center; padding: 0 8px;
  }
  .agy-sheet {
    flex: 1; display: flex; flex-direction: column; min-width: 0; height: 720px; position: relative;
    background: ${thinkingDynBg ? 'transparent' : titlebarBg};
  }
  .titlebar-row {
    height: 44px; display: flex; align-items: center; justify-content: space-between;
    padding: 0 198px 0 16px;
    background: ${thinkingDynBg ? 'transparent' : titlebarBg};
    border-bottom: 1px solid rgba(127,127,127,0.12);
    position: relative;
  }
  [data-testid="pane-titlebar-toolbar"] {
    display: inline-flex; align-items: center; gap: 6px;
  }
  .more-btn {
    width: 28px; height: 28px; border: 0; border-radius: 6px;
    background: transparent; color: ${fg}; cursor: pointer; font-size: 15px;
  }
  .open-ide-btn {
    height: 28px; padding: 0 10px; border: 1px solid rgba(127,127,127,0.22); border-radius: 7px;
    background: ${ideBtnBg}; color: ${fg}; font-size: 12px; cursor: pointer;
    display: inline-flex; align-items: center; gap: 4px;
  }
  .round-pill-wrap {
    position: fixed; top: 6px; right: 204px; width: 32px; height: 32px; border-radius: 14px;
    background: ${ideBtnBg}; display: flex; align-items: center; justify-content: center;
  }
  /* 还原 2.42.0 右上角两块突出灰底补丁块 */
  .aux-toggle-outer {
    position: fixed; top: 0; right: 144px; width: 46px; height: 44px; z-index: 95;
    display: flex; align-items: center; justify-content: center;
    background: ${patchBg}; border-radius: 0;
  }
  .aux-toggle-inner {
    width: 38px; height: 36px; display: flex; align-items: center; justify-content: center;
    background: ${patchBg}; border-radius: 4px;
  }
  .aux-toggle-btn {
    width: 30px; height: 28px; border: 0; border-radius: 6px;
    background: ${patchBg}; color: ${fg}; cursor: pointer; font-size: 14px;
    display: inline-flex; align-items: center; justify-content: center;
  }
  .aux-toggle-btn:hover { background: ${hoverBg}; }
  .wco-outer-shell {
    position: fixed; top: 0; right: 0; width: 138px; height: 44px; z-index: 95;
    display: flex; align-items: stretch;
    background: ${patchBg}; border-radius: 0;
  }
  .wco-reserve, .wco-controls, .wco-mid-shell {
    display: flex; align-items: stretch; width: 100%; height: 100%;
    background: ${patchBg}; border-radius: 0;
  }
  .win-btn {
    flex: 1; height: 100%; border: 0; border-radius: 0;
    background: ${patchBg}; color: ${fg}; cursor: pointer; font-size: 13px;
    display: inline-flex; align-items: center; justify-content: center;
  }
  .win-btn:hover { background: ${hoverBg}; }
  .win-close-btn:hover { background: #e81123; color: #ffffff; }
  .main-split {
    flex: 1; display: flex; min-height: 0;
  }
  .conv-view {
    flex: 1; padding: 24px 32px; background: ${thinkingDynBg ? 'transparent' : titlebarBg};
  }
  .aux-pane {
    width: 320px; border-left: 1px solid rgba(127,127,127,0.16);
    background: ${thinkingDynBg ? 'transparent' : titlebarBg};
    display: ${auxOpen ? 'flex' : 'none'}; flex-direction: column;
  }
  [data-side-panel-strip] {
    height: 44px; display: flex; align-items: center; padding: 0 12px;
    background: ${thinkingDynBg ? 'rgba(40,41,46,0.9)' : titlebarBg};
  }
  .dialog-sample {
    position: fixed; top: 120px; left: 320px; width: 220px; height: 48px;
    display: flex; align-items: center; justify-content: flex-end; padding: 0 8px;
    background: ${patchBg};
  }
  .dialog-close-wrap {
    width: 32px; height: 32px; background: ${patchBg}; display: flex; align-items: center; justify-content: center;
  }
</style>
</head>
<body>
  <div class="agy-shell">
    <aside class="bg-sidebar" data-testid="sidebar" role="navigation">
      <div class="sidebar-btn-wrap" id="sidebar-wrap">
        <button type="button" aria-label="Close">×</button>
      </div>
    </aside>
    <div class="agy-sheet">
      <div class="@container/titlebar titlebar-row" id="main-titlebar">
        <span style="font-size:13px;font-weight:500;">日常会话标题</span>
        <div data-testid="pane-titlebar-toolbar" id="pane-toolbar">
          <button class="more-btn" type="button" aria-label="More">⋮</button>
          <button class="open-ide-btn" id="btn-open-ide" type="button">打开 IDE ⌄</button>
        </div>
      </div>
      <div class="main-split" data-testid="aux-pane-split">
        <main class="conv-view" data-testid="conversation-view" id="conv-view">
          <div>正文内容区</div>
        </main>
        <div class="aux-pane" data-side-panel-open="${auxOpen ? 'true' : 'false'}" data-side-panel-focus-scope="true">
          <div data-side-panel-strip="true" id="aux-strip">右侧栏标签条</div>
          <div data-side-panel-body="true" style="flex:1;padding:12px;">辅助栏内容</div>
        </div>
      </div>
    </div>
    <div class="round-pill-wrap" id="round-pill-wrap"><span>●</span></div>
    <div id="aux-toggle-outer" class="aux-toggle-outer">
      <div id="aux-toggle-inner" class="aux-toggle-inner">
        <button id="btn-aux-toggle" class="aux-toggle-btn" type="button" data-testid="toggle-aux-sidebar" aria-label="Toggle side panel">◫</button>
      </div>
    </div>
    ${wcoMarkup}
    <div role="dialog" class="dialog-sample">
      <div class="dialog-close-wrap" id="dialog-close-wrap">
        <button type="button" aria-label="Close">×</button>
      </div>
    </div>
  </div>
  <script>
    try {
      localStorage.setItem('ag_display_mode', 'compact');
      localStorage.setItem('ag_dock_position', 'aux');
    } catch { }
    window.electronNative = { customWindowControls: true };
  </script>
</body>
</html>`;
}

async function withHeadlessChrome(fn) {
  const browserBin = findBrowserExecutable();
  if (!browserBin) return null;
  const debugPort = await getFreePort();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1069-topright-'));
  const proc = spawn(browserBin, [
    '--headless=new',
    '--disable-gpu-sandbox',
    '--no-sandbox',
    '--disable-background-timer-throttling',
    '--window-size=1280,720',
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${userDataDir}`,
    'about:blank'
  ], { stdio: 'ignore' });
  let cdp = null;
  try {
    const targets = await waitForJson(`http://127.0.0.1:${debugPort}/json/list`);
    const pageTarget = targets.find((x) => x.type === 'page') || targets[0];
    cdp = new SimpleCdp(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 720,
      deviceScaleFactor: 2,
      mobile: false
    });
    await cdp.send('Page.enable');
    return await fn(cdp);
  } finally {
    try { cdp?.close(); } catch { }
    try { proc.kill(); } catch { }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
}

async function sampleScenePixels(cdp) {
  const rects = await cdp.eval(`(() => {
    const pick = (id) => {
      const n = document.getElementById(id);
      if (!n) return null;
      const r = n.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    };
    return {
      dpr: window.devicePixelRatio || 1,
      titlebar: pick('main-titlebar'),
      auxOuter: pick('aux-toggle-outer'),
      wcoOuter: pick('wco-outer-shell'),
      btnMin: pick('btn-min'),
      btnClose: pick('btn-close')
    };
  })()`);
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
  const png = decodePng(Buffer.from(shot.data, 'base64'));
  const s = rects.dpr;
  // 采样顶栏无文字空白处（titlebar 中偏左空隙）
  const basePt = { x: (rects.titlebar.left + 260) * s, y: (rects.titlebar.top + 8) * s };
  // 采样 [◫] 外层壳左上角内部（避开按钮图标，位于外包灰框区域内）
  const auxPt = { x: (rects.auxOuter.left + 3) * s, y: (rects.auxOuter.top + 8) * s };
  // 采样 — ❐ × 外层壳左上角内部（避开符号，位于按钮与外壳边缘内）
  const wcoPt = { x: (rects.wcoOuter.left + 5) * s, y: (rects.wcoOuter.top + 8) * s };
  return {
    rects,
    baseRgb: png.getRgb(basePt.x, basePt.y),
    auxWrapRgb: png.getRgb(auxPt.x, auxPt.y),
    wcoWrapRgb: png.getRgb(wcoPt.x, wcoPt.y),
    closeCornerRgb: png.getRgb((rects.btnClose.left + 6) * s, (rects.btnClose.top + 8) * s),
    minCornerRgb: png.getRgb((rects.btnMin.left + 6) * s, (rects.btnMin.top + 8) * s)
  };
}

test('2. 真实无头 Chromium (2x DPR): 常规深色非思考态精简模式零灰块、悬停胶囊与关闭红底完好、重挂载自动补标与卸载还原', async (t) => {
  if (!findBrowserExecutable()) {
    t.skip('未检测到 Chrome / Edge 可执行文件');
    return;
  }
  const server = http.createServer((req, res) => {
    if (req.url === '/meter-core.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(CORE_SRC);
      return;
    }
    if (req.url === '/bundle.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(BUNDLE_SRC);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(buildFixtureHtml({ themeClass: 'dark', titlebarBg: '#18181a', patchBg: '#28292e', auxOpen: false, thinkingDynBg: false }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  try {
    await withHeadlessChrome(async (cdp) => {
      await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/` });
      await new Promise((r) => setTimeout(r, 250));

      // 修复前：确认确实存在两块高亮灰底补丁块
      const beforePx = await sampleScenePixels(cdp);
      assert.deepEqual(beforePx.baseRgb, [24, 24, 26], '修复前顶栏基准色应为 #18181a');
      assert.deepEqual(beforePx.auxWrapRgb, [40, 41, 46], '修复前 [◫] 外壳应为突出灰块 #28292e');
      assert.deepEqual(beforePx.wcoWrapRgb, [40, 41, 46], '修复前 — ❐ × 外壳应为突出灰块 #28292e');

      // 注入真实打包后的 lib/meter-core.js + lib/meter-renderer.js
      await cdp.eval(`new Promise((resolve, reject) => {
        const load = (src) => new Promise((ok, fail) => {
          const sc = document.createElement('script');
          sc.src = src;
          sc.onload = ok;
          sc.onerror = () => fail(new Error(src + ' load failed'));
          document.head.appendChild(sc);
        });
        load('/meter-core.js').then(() => load('/bundle.js')).then(() => setTimeout(resolve, 260)).catch(reject);
      })`);

      // 检查属性、样式及防误伤隔离
      const domState = await cdp.eval(`(() => {
        const html = document.documentElement;
        const g = (id) => document.getElementById(id);
        const bg = (id) => getComputedStyle(g(id)).backgroundColor;
        const attr = (id) => g(id)?.getAttribute('data-ag-top-ctrl-wrap');
        return {
          styleInjected: Boolean(document.getElementById('ag-ws-host-workspace-styles')),
          auxOpenAttr: html.getAttribute('data-ag-aux-panel-open'),
          browserOpenAttr: html.getAttribute('data-ag-browser-pane-open'),
          dynBgClass: html.classList.contains('ag-dynbg-active'),
          auxOuterAttr: attr('aux-toggle-outer'),
          auxInnerAttr: attr('aux-toggle-inner'),
          wcoOuterAttr: attr('wco-outer-shell'),
          wcoReserveAttr: attr('wco-reserve'),
          wcoControlsAttr: attr('wco-controls'),
          btnAuxAttr: attr('btn-aux-toggle'),
          btnCloseAttr: attr('btn-close'),
          paneToolbarAttr: attr('pane-toolbar'),
          dialogWrapAttr: attr('dialog-close-wrap'),
          sidebarWrapAttr: attr('sidebar-wrap'),
          roundPillAttr: attr('round-pill-wrap'),
          auxOuterBg: bg('aux-toggle-outer'),
          auxInnerBg: bg('aux-toggle-inner'),
          btnAuxBg: bg('btn-aux-toggle'),
          wcoOuterBg: bg('wco-outer-shell'),
          wcoControlsBg: bg('wco-controls'),
          btnMinBg: bg('btn-min'),
          btnCloseBg: bg('btn-close'),
          openIdeBg: bg('btn-open-ide')
        };
      })()`);

      assert.equal(domState.styleInjected, true, '精简模式常规非思考态也必须自动注入工作区样式');
      assert.equal(domState.auxOpenAttr, null, '验证场景处于右侧辅助栏收起态');
      assert.equal(domState.browserOpenAttr, null, '验证场景处于无浏览器分屏态');
      assert.equal(domState.dynBgClass, false, '验证场景处于常规非思考态');
      assert.equal(domState.auxOuterAttr, 'true', '[◫] 第 2 层外包直角壳必须自动打标');
      assert.equal(domState.auxInnerAttr, 'true', '[◫] 第 1 层外包直角壳必须自动打标');
      assert.equal(domState.wcoOuterAttr, 'true', '— ❐ × 外层无 testid 浮动壳必须自动打标');
      assert.equal(domState.wcoReserveAttr, 'true', 'window-controls-reserve 必须打标');
      assert.equal(domState.wcoControlsAttr, 'true', 'custom-window-controls 必须打标');
      assert.equal(domState.btnAuxAttr, null, '按钮自身严禁被打上外层壳标记');
      assert.equal(domState.btnCloseAttr, null, '关闭按钮自身严禁被打上外层壳标记');
      assert.equal(domState.paneToolbarAttr, null, 'pane-titlebar-toolbar 严禁被误标');
      assert.equal(domState.dialogWrapAttr, null, '弹窗内关闭按钮外壳严禁被误标');
      assert.equal(domState.sidebarWrapAttr, null, '左侧栏内按钮外壳严禁被误标');
      assert.equal(domState.roundPillAttr, null, '大圆角胶囊容器严禁被误剥');
      assert.equal(domState.openIdeBg, 'rgb(35, 36, 41)', '“打开 IDE ⌄”按钮原生底色必须 100% 完好保留');
      assert.equal(domState.auxOuterBg, 'rgba(0, 0, 0, 0)');
      assert.equal(domState.auxInnerBg, 'rgba(0, 0, 0, 0)');
      assert.equal(domState.btnAuxBg, 'rgba(0, 0, 0, 0)');
      assert.equal(domState.wcoOuterBg, 'rgba(0, 0, 0, 0)');
      assert.equal(domState.wcoControlsBg, 'rgba(0, 0, 0, 0)');
      assert.equal(domState.btnMinBg, 'rgba(0, 0, 0, 0)');
      assert.equal(domState.btnCloseBg, 'rgba(0, 0, 0, 0)');

      // 修复后像素级 RGB 断言：差值必须严格为 0
      const afterPx = await sampleScenePixels(cdp);
      assert.equal(rgbMaxDiff(afterPx.baseRgb, afterPx.auxWrapRgb), 0, `常规深色态 [◫] 外壳像素 RGB 差值必须为 0: base=${afterPx.baseRgb} aux=${afterPx.auxWrapRgb}`);
      assert.equal(rgbMaxDiff(afterPx.baseRgb, afterPx.wcoWrapRgb), 0, `常规深色态 — ❐ × 外壳像素 RGB 差值必须为 0: base=${afterPx.baseRgb} wco=${afterPx.wcoWrapRgb}`);

      // 真实鼠标悬停 — 按钮：保留原生微亮悬停底色
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: Math.round(afterPx.rects.btnMin.left + afterPx.rects.btnMin.width / 2),
        y: Math.round(afterPx.rects.btnMin.top + afterPx.rects.btnMin.height / 2)
      });
      await new Promise((r) => setTimeout(r, 80));
      const hoverMinBg = await cdp.eval(`getComputedStyle(document.getElementById('btn-min')).backgroundColor`);
      assert.notEqual(hoverMinBg, 'rgba(0, 0, 0, 0)', `悬停 — 按钮必须保留原生悬停底色，实际=${hoverMinBg}`);

      // 真实鼠标悬停 × 按钮：保留 #e81123 原生红底白字 + 像素级验证
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: Math.round(afterPx.rects.btnClose.left + afterPx.rects.btnClose.width / 2),
        y: Math.round(afterPx.rects.btnClose.top + afterPx.rects.btnClose.height / 2)
      });
      await new Promise((r) => setTimeout(r, 80));
      const hoverCloseStyle = await cdp.eval(`(() => {
        const cs = getComputedStyle(document.getElementById('btn-close'));
        return { bg: cs.backgroundColor, color: cs.color };
      })()`);
      assert.equal(hoverCloseStyle.bg, 'rgb(232, 17, 35)', `悬停 × 按钮必须保留 #e81123 原生红底，实际=${hoverCloseStyle.bg}`);
      assert.equal(hoverCloseStyle.color, 'rgb(255, 255, 255)', `悬停 × 按钮文字必须为白色，实际=${hoverCloseStyle.color}`);
      const hoverClosePx = await sampleScenePixels(cdp);
      assert.deepEqual(hoverClosePx.closeCornerRgb, [232, 17, 35], '悬停 × 按钮实拍像素必须为 #e81123');

      // 移开鼠标后恢复常态透明
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 10, y: 10 });
      await new Promise((r) => setTimeout(r, 60));

      // 模拟宿主 React 顶栏重挂载 + 路由切换 -> 自动重新补标
      await cdp.eval(`(() => {
        const oldWco = document.getElementById('wco-outer-shell');
        const fresh = document.createElement('div');
        fresh.id = 'wco-outer-shell';
        fresh.className = 'wco-outer-shell';
        fresh.innerHTML = '<div id="wco-remount-mid" class="wco-mid-shell"><button class="win-btn" aria-label="最小化">—</button><button class="win-btn" aria-label="最大化">❐</button><button class="win-btn win-close-btn" aria-label="关闭">×</button></div>';
        oldWco.replaceWith(fresh);
        try { window.history.pushState({}, '', '/settings'); } catch { }
      })()`);
      await new Promise((r) => setTimeout(r, 500));
      const remountState = await cdp.eval(`(() => ({
        outerAttr: document.getElementById('wco-outer-shell')?.getAttribute('data-ag-top-ctrl-wrap'),
        midAttr: document.getElementById('wco-remount-mid')?.getAttribute('data-ag-top-ctrl-wrap'),
        outerBg: getComputedStyle(document.getElementById('wco-outer-shell')).backgroundColor
      }))()`);
      assert.equal(remountState.outerAttr, 'true', '宿主 React 重挂载中文三键外层壳后必须自动补标');
      assert.equal(remountState.midAttr, 'true', '宿主 React 重挂载中文三键内层壳后必须自动补标');
      assert.equal(remountState.outerBg, 'rgba(0, 0, 0, 0)', '重挂载后外层壳背景必须重新归零透明');

      // 卸载 dispose() 后必须 100% 清理 data-ag-top-ctrl-wrap 与样式节点
      const disposeDiag = await cdp.eval(`(() => {
        const hasMeter = Boolean(window.__AGContextMeter);
        const hasDispose = typeof window.__AGContextMeter?.dispose === 'function';
        let err = null;
        try { window.__AGContextMeter?.dispose?.(); } catch (e) { err = String(e?.stack || e); }
        return { hasMeter, hasDispose, err };
      })()`);
      await new Promise((r) => setTimeout(r, 80));
      const afterDispose = await cdp.eval(`({
        remainWrapCount: document.querySelectorAll('[data-ag-top-ctrl-wrap]').length,
        remainIds: Array.from(document.querySelectorAll('[data-ag-top-ctrl-wrap]')).map((n) => n.id || n.className),
        remainStyle: Boolean(document.getElementById('ag-ws-host-workspace-styles'))
      })`);
      assert.equal(disposeDiag.hasDispose, true, `window.__AGContextMeter.dispose 必须存在: ${JSON.stringify(disposeDiag)}`);
      assert.equal(disposeDiag.err, null, `dispose() 不得抛出异常: ${disposeDiag.err}`);
      assert.equal(afterDispose.remainWrapCount, 0, `卸载后必须清理全部 data-ag-top-ctrl-wrap 还原纯净 DOM: ${JSON.stringify(afterDispose)}`);
      assert.equal(afterDispose.remainStyle, false, '卸载后必须移除工作区样式表');
    });
  } finally {
    try { server.close(); } catch { }
  }
});

test('3. 真实无头 Chromium (2x DPR): 浅色常规态 / Nord 自定义主题 / 侧栏展开+思考流光态 / 无 data-testid 仅 aria-label 全场景 RGB 差值为 0', async (t) => {
  if (!findBrowserExecutable()) {
    t.skip('未检测到 Chrome / Edge 可执行文件');
    return;
  }
  const cases = [
    {
      name: '常规浅色侧栏收起态',
      opts: { themeClass: 'light', titlebarBg: '#ffffff', patchBg: '#eaebef', ideBtnBg: '#f3f4f6', fg: '#18181b', hoverBg: 'rgba(0,0,0,0.08)', sidebarBg: '#f4f4f5', auxOpen: false, thinkingDynBg: false, ariaOnlyWco: true }
    },
    {
      name: 'Nord 自定义深蓝灰主题态',
      opts: { themeClass: 'dark', titlebarBg: '#2e3440', patchBg: '#3b4252', ideBtnBg: '#3b4252', fg: '#eceff4', hoverBg: 'rgba(236,239,244,0.12)', sidebarBg: '#272c36', auxOpen: false, thinkingDynBg: false, ariaOnlyWco: false }
    },
    {
      name: '右侧辅助栏展开 + 思考流光态',
      opts: { themeClass: 'dark', titlebarBg: '#1b2436', patchBg: '#2d3748', ideBtnBg: '#263147', fg: '#f1f5f9', hoverBg: 'rgba(255,255,255,0.12)', sidebarBg: '#141a26', auxOpen: true, thinkingDynBg: true, ariaOnlyWco: false }
    }
  ];

  let currentHtml = '';
  const server = http.createServer((req, res) => {
    if (req.url === '/meter-core.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(CORE_SRC);
      return;
    }
    if (req.url === '/bundle.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(BUNDLE_SRC);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(currentHtml);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  try {
    await withHeadlessChrome(async (cdp) => {
      for (const c of cases) {
        currentHtml = buildFixtureHtml(c.opts);
        await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/?case=${encodeURIComponent(c.name)}` });
        await new Promise((r) => setTimeout(r, 220));
        await cdp.eval(`new Promise((resolve, reject) => {
          const load = (src) => new Promise((ok, fail) => {
            const sc = document.createElement('script');
            sc.src = src;
            sc.onload = ok;
            sc.onerror = () => fail(new Error(src + ' load failed'));
            document.head.appendChild(sc);
          });
          load('/meter-core.js').then(() => load('/bundle.js')).then(() => setTimeout(resolve, 260)).catch(reject);
        })`);
        const px = await sampleScenePixels(cdp);
        assert.equal(rgbMaxDiff(px.baseRgb, px.auxWrapRgb), 0, `${c.name}: [◫] 外壳像素差值必须为 0 (base=${px.baseRgb}, aux=${px.auxWrapRgb})`);
        assert.equal(rgbMaxDiff(px.baseRgb, px.wcoWrapRgb), 0, `${c.name}: — ❐ × 外壳像素差值必须为 0 (base=${px.baseRgb}, wco=${px.wcoWrapRgb})`);
        const ideBtnLayout = await cdp.eval(`(() => {
          const btn = document.getElementById('btn-open-ide');
          if (!btn) return null;
          const cs = getComputedStyle(btn);
          const r = btn.getBoundingClientRect();
          return { whiteSpace: cs.whiteSpace, flexShrink: cs.flexShrink, height: Math.round(r.height) };
        })()`);
        assert.equal(ideBtnLayout?.whiteSpace, 'nowrap', `${c.name}: 常规态窄顶栏「打开 IDE ⌄」必须具备 white-space: nowrap 防折行保护`);
        assert.equal(ideBtnLayout?.flexShrink, '0', `${c.name}: 常规态窄顶栏「打开 IDE ⌄」必须具备 flex-shrink: 0 防挤压`);
        assert.ok(ideBtnLayout && ideBtnLayout.height <= 34, `${c.name}: 「打开 IDE ⌄」按钮必须保持单行高度 (height=${ideBtnLayout?.height})`);
      }
    });
  } finally {
    try { server.close(); } catch { }
  }
});
