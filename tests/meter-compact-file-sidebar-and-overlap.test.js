'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const CORE_CODE = fs.readFileSync(path.join(ROOT_DIR, 'lib', 'meter-core.js'), 'utf8');
const RENDERER_CODE = fs.readFileSync(path.join(ROOT_DIR, 'lib', 'meter-renderer.js'), 'utf8');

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
  async connect() { await this.readyPromise; }
  async send(method, params = {}) {
    const id = ++this.seq;
    const p = new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
    this.ws.send(JSON.stringify({ id, method, params }));
    return p;
  }
  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (res?.exceptionDetails) {
      throw new Error(`Page eval error: ${res.exceptionDetails.exception?.description || JSON.stringify(res.exceptionDetails)}`);
    }
    return res?.result?.value;
  }
  close() { try { this.ws.close(); } catch { } }
}

async function launchHeadlessChrome(url, userDataDir, viewport = { width: 1280, height: 800 }) {
  const exe = findBrowserExecutable();
  assert.ok(exe, '需要本机 Chrome 或 Edge 执行真实浏览器回归测试');
  const port = 22000 + Math.floor(Math.random() * 7000);
  const env = { ...process.env, TEMP: userDataDir, TMP: userDataDir, TMPDIR: userDataDir };
  const proc = spawn(exe, [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-extensions',
    `--window-size=${viewport.width},${viewport.height}`,
    url
  ], { stdio: 'ignore', env });

  const deadline = Date.now() + 15000;
  let wsUrl = null;
  while (Date.now() < deadline) {
    try {
      const resp = await fetch(`http://127.0.0.1:${port}/json/list`);
      const pages = await resp.json();
      const target = pages.find(p => p.type === 'page' && p.webSocketDebuggerUrl);
      if (target) {
        wsUrl = target.webSocketDebuggerUrl;
        break;
      }
    } catch { }
    await new Promise(r => setTimeout(r, 120));
  }
  assert.ok(wsUrl, '无法连接无头浏览器 CDP 调试端口');

  const cdp = new CdpClient(wsUrl);
  await cdp.connect();
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: viewport.width,
    height: viewport.height,
    deviceScaleFactor: 1,
    mobile: false
  });
  await new Promise(r => setTimeout(r, 150));

  return {
    cdp,
    async close() {
      cdp.close();
      try { proc.kill('SIGKILL'); } catch { }
      await new Promise(r => setTimeout(r, 150));
    }
  };
}

function buildHostV243Html(cid) {
  return `<!doctype html>
<html lang="zh-CN" data-theme="light">
<head>
<meta charset="utf-8" />
<title>Host v2.43 Compact Left+Right File Sidebar Regression</title>
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #fff; color: #18181b; font-family: system-ui, sans-serif; }
  .h-screen.w-screen { position: relative; width: 100vw; height: 100vh; display: flex; overflow: hidden; }
  [data-testid="sidebar-split"] { display: flex; width: 100%; height: 100%; min-width: 0; }
  #left-sidebar { width: 240px; flex: 0 0 240px; height: 100%; background: #f4f4f5; border-right: 1px solid #e4e4e7; overflow: hidden; }
  #left-sidebar.is-collapsed { width: 0px; flex: 0 0 0px; border-right: 0; }
  .agy-sheet { position: relative; flex: 1 1 0px; min-width: 0; height: 100%; display: flex; overflow: hidden; }
  [data-testid="aux-pane-split"] { position: relative; display: flex; width: 100%; height: 100%; min-width: 0; }
  #chat-slot { position: relative; flex: 1 1 0px; min-width: 0; height: 100%; display: flex; flex-direction: column; overflow: hidden; }
  .chat-titlebar {
    height: 44px; flex: 0 0 44px; display: flex; align-items: center; justify-content: space-between;
    padding: 0 12px; border-bottom: 1px solid #e4e4e7; background: #fff; min-width: 0;
  }
  .chat-titlebar.has-native-right-clearance { padding-right: 210px; }
  .chat-breadcrumb { min-width: 0; flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
  [data-testid="pane-titlebar-toolbar"] { display: inline-flex; align-items: center; gap: 6px; flex: 0 0 auto; }
  .tb-btn { height: 30px; min-width: 30px; padding: 0 8px; border-radius: 6px; border: 1px solid #e4e4e7; background: #f4f4f5; font-size: 12px; cursor: pointer; white-space: nowrap; }
  [data-testid="conversation-view"] { flex: 1 1 auto; padding: 16px; overflow: auto; }
  .chat-file-link { color: #2563eb; text-decoration: underline; cursor: pointer; }
  [data-split-sash="true"] { width: 1px; flex: 0 0 1px; background: #e4e4e7; }
  #right-slot { position: relative; height: 100%; flex-shrink: 0; overflow: hidden; }
  #right-inner-sized { position: absolute; top: 0; left: 0; width: 100%; height: 100%; }
  #right-open-wrap { width: 100%; height: 100%; display: flex; flex-direction: column; background: #fafafa; }
  #right-open-wrap[data-side-panel-open="false"] { visibility: hidden; }
  [data-side-panel-focus-scope="true"] { display: flex; flex-direction: column; width: 100%; height: 100%; }
  [data-side-panel-strip="true"] { height: 44px; flex: 0 0 44px; display: flex; align-items: center; gap: 6px; padding: 0 210px 0 10px; border-bottom: 1px solid #e4e4e7; }
  [data-side-panel-body="true"] { flex: 1 1 auto; padding: 16px; overflow: auto; }
  .top-right-cluster {
    position: absolute; top: 0; right: 0; height: 44px; z-index: 50;
    display: flex; align-items: center; gap: 4px; padding: 0 8px;
  }
  [data-testid="custom-window-controls"] { display: inline-flex; align-items: center; gap: 2px; }
</style>
</head>
<body>
  <div class="h-screen w-screen" id="app-root">
    <div data-testid="sidebar-split" id="sidebar-split">
      <aside id="left-sidebar" data-testid="left-sidebar" role="navigation">
        <button type="button" id="btn-toggle-left" data-testid="toggle-left-sidebar">切换侧边栏</button>
        <div style="padding: 12px;">会话列表</div>
      </aside>
      <div class="agy-sheet" id="agy-sheet">
        <div data-testid="aux-pane-split" id="aux-pane-split" data-split-root="true" data-split-three-layer-slide="true">
          <div id="chat-slot" data-split-fill-edge="true">
            <div id="chat-titlebar" class="chat-titlebar @container/titlebar has-native-right-clearance">
              <div class="chat-breadcrumb">Demo / Sample session</div>
              <div data-testid="pane-titlebar-toolbar" id="pane-toolbar">
                <button type="button" class="tb-btn" data-testid="app-update-button" id="btn-update">Restart to Update →</button>
                <button type="button" class="tb-btn" id="btn-more" aria-label="更多操作">⋮</button>
                <button type="button" class="tb-btn" data-testid="toggle-overview-panel" id="btn-overview" aria-label="切换概览面板">≡</button>
              </div>
            </div>
            <div data-testid="conversation-view" id="conv-view" data-cascade-id="${cid}">
              <a href="file:///workspace/sample.md" class="chat-file-link" id="chat-file-link">sample.md</a>
            </div>
          </div>
          <div data-split-sash="true" id="aux-sash"></div>
          <div id="right-slot" style="width: 0px;">
            <div id="right-inner-sized" data-split-sized=":r1:">
              <div id="right-open-wrap" data-side-panel-open="false">
                <div data-side-panel-focus-scope="true" id="right-focus-scope">
                  <div data-side-panel-strip="true" id="right-strip" role="tablist"></div>
                  <div data-side-panel-body="true" id="right-body"></div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="top-right-cluster absolute right-0 top-0 z-50 flex items-center" id="top-right-cluster">
      <button type="button" class="tb-btn" data-testid="toggle-maximize-pane" id="btn-max-pane" aria-label="Maximize Pane" hidden>[ ]</button>
      <button type="button" class="tb-btn" data-testid="toggle-aux-sidebar" id="btn-toggle-aux" aria-expanded="false" aria-label="切换侧面板">◫</button>
      <div data-testid="custom-window-controls" id="custom-win-ctrl">
        <button type="button" class="tb-btn" aria-label="最小化">—</button>
        <button type="button" class="tb-btn" aria-label="Restore">❐</button>
        <button type="button" class="tb-btn" aria-label="关闭">×</button>
      </div>
    </div>
  </div>

  <script>
    (function initHostStub() {
      window.electronNative = { customWindowControls: true, getZoomLevel: () => 1 };
      window.history.replaceState({}, '', '/c/${cid}');
      localStorage.setItem('ag_display_mode', 'compact');
      localStorage.setItem('ag_dock_position', 'aux');
      localStorage.setItem('ag_aux_coexist_mode', 'native-tab');

      const leftEl = document.getElementById('left-sidebar');
      const titlebarEl = document.getElementById('chat-titlebar');
      const rightSlot = document.getElementById('right-slot');
      const rightOpenWrap = document.getElementById('right-open-wrap');
      const rightStrip = document.getElementById('right-strip');
      const rightBody = document.getElementById('right-body');
      const btnMax = document.getElementById('btn-max-pane');
      const btnAux = document.getElementById('btn-toggle-aux');
      const fileLink = document.getElementById('chat-file-link');

      window.__hostMetrics = { auxToggleClicks: 0 };

      function setLeftOpen(open) {
        leftEl.classList.toggle('is-collapsed', !open);
        leftEl.style.width = open ? '240px' : '0px';
      }

      // Simulated host layout: updates rightSlot.style.width + data-side-panel-open,
      // removes chat titlebar right clearance when right side panel is open, and shows Maximize Pane button.
      function setRightOpen(open, mode = 'file') {
        rightSlot.style.width = open ? '480px' : '0px';
        rightOpenWrap.setAttribute('data-side-panel-open', open ? 'true' : 'false');
        btnAux.setAttribute('aria-expanded', open ? 'true' : 'false');
        btnMax.hidden = !open;
        titlebarEl.classList.toggle('has-native-right-clearance', !open);
        if (open && mode === 'file') {
          rightStrip.innerHTML = '<button type="button" class="agy-aux-tab" data-tab-id="file-sample" role="tab" aria-selected="true">sample.md</button>';
          rightBody.innerHTML = '<article class="native-markdown-preview" data-testid="file-preview-content"><h1>sample.md</h1><p>Native file preview content without webview or xterm.</p></article>';
        } else if (open && mode === 'empty') {
          rightStrip.innerHTML = '';
          rightBody.innerHTML = '';
        } else {
          rightStrip.innerHTML = '';
          rightBody.innerHTML = '';
        }
      }

      btnAux.addEventListener('click', () => {
        window.__hostMetrics.auxToggleClicks += 1;
        const isOpen = rightOpenWrap.getAttribute('data-side-panel-open') === 'true';
        setRightOpen(!isOpen, isOpen ? 'none' : 'file');
      });

      fileLink.addEventListener('click', (ev) => {
        ev.preventDefault();
        setRightOpen(true, 'file');
      });

      window.__hostStub = { setLeftOpen, setRightOpen };

      window.contextMeterAPI = {
        getRuntimeInfo: async () => ({ ok: true, backendVersion: '1.1.20', backendSource: 'electron-ipc' }),
        getSettings: async () => ({
          ok: true,
          displayMode: 'compact',
          dockPosition: 'aux',
          panelDockMode: 'aux',
          auxCoexistMode: 'native-tab',
          compactModeToggleGuideSeen: true,
          dualModeShowcaseV1017Seen: true,
          uiPreferences: {
            panelLanguage: 'zh-CN',
            themeMode: 'light',
            displayMode: 'compact',
            dockPosition: 'aux',
            panelDockMode: 'aux',
            auxCoexistMode: 'native-tab',
            compactModeToggleGuideSeen: true,
            dualModeShowcaseV1017Seen: true
          }
        }),
        saveSettings: async () => ({ ok: true }),
        scan: async () => ({
          ok: true,
          data: { found: true, cascadeId: '${cid}', title: 'Sample session', model: 'gemini-4', contextUsed: 12000, contextLimit: 512000, inputTokens: 12000, outputTokens: 1000, cacheReadTokens: 8000, turns: 2, steps: 4 }
        }),
        getSessionTimeline: async () => ({ ok: true, data: { cascadeId: '${cid}', revision: 1, turns: [], contextFromDb: { groups: [] } } }),
        getQuota: async () => ({ ok: true, data: { windows: [] } }),
        getUnlockStatus: async () => ({ ok: true, supported: false }),
        getPricingConfig: async () => ({ ok: true, pricing: {} }),
        getUsageAnalytics: async () => ({ ok: true, totals: {}, daily: [] }),
        onUpdate: () => () => {}
      };
    })();
  </script>
  <script src="/meter-core.js"></script>
  <script src="/meter-renderer.js"></script>
</body>
</html>`;
}

test('v1.1.20 精简模式：左栏展开时点击聊天文件可正常弹出右侧文件预览、双栏共存且顶栏按钮零重叠', async (t) => {
  const browserExe = findBrowserExecutable();
  if (!browserExe) {
    t.skip('No local Chrome/Edge found');
    return;
  }

  const runDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cm-compact-file-'));
  const userDataDir = path.join(runDir, 'profile');
  fs.mkdirSync(userDataDir, { recursive: true });

  const cid = '11111111-2222-4333-8444-555555555555';
  const server = http.createServer((req, res) => {
    if (req.url === '/' || req.url.startsWith('/c/')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(buildHostV243Html(cid));
    } else if (req.url === '/meter-core.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(CORE_CODE);
    } else if (req.url === '/meter-renderer.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(RENDERER_CODE);
    } else {
      res.writeHead(404);
      res.end('not found');
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  let browser = null;

  t.after(async () => {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(() => resolve()));
    try { fs.rmSync(runDir, { recursive: true, force: true }); } catch { }
  });

  browser = await launchHeadlessChrome(`${baseUrl}/c/${cid}`, userDataDir, { width: 1280, height: 800 });
  const cdp = browser.cdp;

  const deadline = Date.now() + 10000;
  let ready = false;
  while (Date.now() < deadline) {
    ready = await cdp.evaluate(`Boolean(window.__AGContextMeter && document.getElementById('ag-context-meter')?.shadowRoot)`);
    if (ready) break;
    await new Promise(r => setTimeout(r, 120));
  }
  assert.equal(ready, true, '渲染器应在真实 Chromium 中启动');

  // 场景 A：左侧栏展开 -> 点击聊天中的本地文件链接 -> 右侧文件预览必须正常弹出，且顶栏按钮零重叠
  const sceneA = await cdp.evaluate(`
    (async () => {
      const api = window.__AGContextMeter;
      api.setDisplayMode('compact', { persist: false });
      window.__hostStub.setLeftOpen(true);
      window.__hostStub.setRightOpen(false);
      window.__hostMetrics.auxToggleClicks = 0;
      api.flushHostDomMutationCheckForTest();
      await new Promise(r => setTimeout(r, 120));

      // 点击聊天中的文件链接
      document.getElementById('chat-file-link').click();
      api.flushHostDomMutationCheckForTest();
      await new Promise(r => setTimeout(r, 180));

      const leftRect = document.getElementById('left-sidebar').getBoundingClientRect();
      const rightRect = document.getElementById('right-slot').getBoundingClientRect();
      const previewRect = document.querySelector('[data-testid="file-preview-content"]')?.getBoundingClientRect() || null;
      const toolbarRect = document.getElementById('pane-toolbar').getBoundingClientRect();
      const clusterRect = document.getElementById('top-right-cluster').getBoundingClientRect();
      return {
        leftW: Math.round(leftRect.width),
        rightW: Math.round(rightRect.width),
        rightInlineW: document.getElementById('right-slot').style.width,
        openAttr: document.getElementById('right-open-wrap').getAttribute('data-side-panel-open'),
        previewW: previewRect ? Math.round(previewRect.width) : 0,
        toolbarRight: Math.round(toolbarRect.right),
        clusterLeft: Math.round(clusterRect.left),
        auxToggleClicks: window.__hostMetrics.auxToggleClicks
      };
    })();
  `);

  assert.ok(sceneA.leftW >= 220, `左侧栏应保持展开，实测 ${sceneA.leftW}px`);
  assert.equal(sceneA.openAttr, 'true', '右侧文件预览应处于打开态');
  assert.ok(sceneA.rightW >= 420, `点击聊天文件后右侧栏不得被精简清理压成 0px，实测 ${sceneA.rightW}px (inline=${sceneA.rightInlineW})`);
  assert.ok(sceneA.previewW >= 320, `文件预览正文应真实可见，实测 ${sceneA.previewW}px`);
  assert.equal(sceneA.auxToggleClicks, 0, '不得误把文件预览当成空壳点击关闭');
  assert.ok(sceneA.toolbarRight <= sceneA.clusterLeft, `聊天顶栏按钮(R=${sceneA.toolbarRight})不得与右上角按钮簇(L=${sceneA.clusterLeft})重叠`);

  // 场景 B：关闭态右栏残留拖拽后的 flex-basis: 388px -> 精简清理归零不留死区 -> 再次开左栏+点聊天文件 -> 右栏必须恢复弹出！
  const sceneB = await cdp.evaluate(`
    (async () => {
      const api = window.__AGContextMeter;
      const rightSlot = document.getElementById('right-slot');
      window.__hostStub.setRightOpen(false);
      // 模拟宿主关闭右栏后残留的 flex-basis: 388px（RSI R6-5）
      rightSlot.style.flexBasis = '388px';
      rightSlot.style.maxWidth = '388px';
      api.flushHostDomMutationCheckForTest();
      await new Promise(r => setTimeout(r, 120));
      const closedRightW = Math.round(rightSlot.getBoundingClientRect().width);
      const closedFlexBasis = rightSlot.style.flexBasis;

      // 现在左栏保持开启，再次点击聊天中的文件链接（宿主仅写 width: 480px + data-side-panel-open="true"）
      window.__hostStub.setLeftOpen(true);
      document.getElementById('chat-file-link').click();
      api.flushHostDomMutationCheckForTest();
      await new Promise(r => setTimeout(r, 180));

      const reopenedRightW = Math.round(rightSlot.getBoundingClientRect().width);
      const toolbarRight = Math.round(document.getElementById('pane-toolbar').getBoundingClientRect().right);
      const clusterLeft = Math.round(document.getElementById('top-right-cluster').getBoundingClientRect().left);
      return {
        closedRightW,
        closedFlexBasis,
        reopenedRightW,
        reopenedFlexBasis: rightSlot.style.flexBasis,
        reopenedMaxWidth: rightSlot.style.maxWidth,
        toolbarRight,
        clusterLeft
      };
    })();
  `);

  assert.ok(sceneB.closedRightW <= 2, `关闭态残留 flex-basis 应被归零释放主区，实测 ${sceneB.closedRightW}px`);
  assert.equal(sceneB.closedFlexBasis, '0px', '关闭态应归零残留 flex-basis');
  assert.ok(sceneB.reopenedRightW >= 420, `残留清理后再点文件打开右栏不得卡死 0px，实测 ${sceneB.reopenedRightW}px (flexBasis=${sceneB.reopenedFlexBasis}, maxWidth=${sceneB.reopenedMaxWidth})`);
  assert.ok(sceneB.toolbarRight <= sceneB.clusterLeft, `重开后顶栏按钮(R=${sceneB.toolbarRight})不得与右上角按钮簇(L=${sceneB.clusterLeft})重叠`);

  // 场景 C：反向顺序（先开右栏，再开关左栏）与反复切换 -> 双栏稳定共存、无残留黑洞
  const sceneC = await cdp.evaluate(`
    (async () => {
      const api = window.__AGContextMeter;
      window.__hostStub.setLeftOpen(false);
      window.__hostStub.setRightOpen(false);
      api.flushHostDomMutationCheckForTest();
      await new Promise(r => setTimeout(r, 80));

      // 先点文件打开右栏，再打开左栏
      document.getElementById('chat-file-link').click();
      api.flushHostDomMutationCheckForTest();
      await new Promise(r => setTimeout(r, 80));
      window.__hostStub.setLeftOpen(true);
      api.flushHostDomMutationCheckForTest();
      await new Promise(r => setTimeout(r, 120));

      const leftW = Math.round(document.getElementById('left-sidebar').getBoundingClientRect().width);
      const rightW = Math.round(document.getElementById('right-slot').getBoundingClientRect().width);
      const toolbarRight = Math.round(document.getElementById('pane-toolbar').getBoundingClientRect().right);
      const clusterLeft = Math.round(document.getElementById('top-right-cluster').getBoundingClientRect().left);

      // 收回右栏
      window.__hostStub.setRightOpen(false);
      api.flushHostDomMutationCheckForTest();
      await new Promise(r => setTimeout(r, 100));
      const closedRightW = Math.round(document.getElementById('right-slot').getBoundingClientRect().width);
      return { leftW, rightW, toolbarRight, clusterLeft, closedRightW };
    })();
  `);

  assert.ok(sceneC.leftW >= 220 && sceneC.rightW >= 420, `先开右栏再开左栏必须双栏共存，实测 L=${sceneC.leftW}px R=${sceneC.rightW}px`);
  assert.ok(sceneC.toolbarRight <= sceneC.clusterLeft, `双栏共存时顶栏按钮不得重叠: R=${sceneC.toolbarRight} vs L=${sceneC.clusterLeft}`);
  assert.ok(sceneC.closedRightW <= 2, `收回右栏后不得留空白死区，实测 ${sceneC.closedRightW}px`);

  // 场景 D：customWindowControls=true (rawWco=0) 下顶栏与外部右上按钮簇发生真实碰撞时的补齐、幂等与释放
  const sceneD = await cdp.evaluate(`
    (async () => {
      const api = window.__AGContextMeter;
      const tb = document.getElementById('chat-titlebar');
      window.__hostStub.setRightOpen(false);
      api.flushHostDomMutationCheckForTest();

      // D1: 宿主原生已留够 210px 留白（无碰撞） -> titlebarWcoPad 必须为 0
      tb.classList.add('has-native-right-clearance');
      api.syncWindowControlsOverlayForTest();
      const padWhenNativeOk = api.getWcoMetricsForTest().titlebarWcoPad;

      // D2: 宿主未留白导致按钮真实碰撞右上按钮簇（customWindowControls=true, rawWco=0） -> 必须精准补齐且重复调用不累积
      tb.classList.remove('has-native-right-clearance');
      api.syncWindowControlsOverlayForTest();
      const padFirst = api.getWcoMetricsForTest().titlebarWcoPad;
      const toolbarRightAfterFix = Math.round(document.getElementById('pane-toolbar').getBoundingClientRect().right);
      const clusterLeftAfterFix = Math.round(document.getElementById('top-right-cluster').getBoundingClientRect().left);
      api.syncWindowControlsOverlayForTest();
      const padSecond = api.getWcoMetricsForTest().titlebarWcoPad;

      // D3: 打开右栏后主对话顶栏不再贴右边缘 -> 补丁清零
      window.__hostStub.setRightOpen(true, 'file');
      api.flushHostDomMutationCheckForTest();
      api.syncWindowControlsOverlayForTest();
      const padWhenRightOpen = api.getWcoMetricsForTest().titlebarWcoPad;

      return { padWhenNativeOk, padFirst, padSecond, toolbarRightAfterFix, clusterLeftAfterFix, padWhenRightOpen };
    })();
  `);

  assert.equal(sceneD.padWhenNativeOk, 0, '宿主原生已留足空间时不应多加 padding');
  assert.ok(sceneD.padFirst > 0, `customWindowControls=true 发生碰撞时应补齐缺口，实测 ${sceneD.padFirst}`);
  assert.equal(sceneD.padSecond, sceneD.padFirst, `重复调用 syncWindowControlsOverlay 不得累积 padding (${sceneD.padFirst} vs ${sceneD.padSecond})`);
  assert.ok(sceneD.toolbarRightAfterFix <= sceneD.clusterLeftAfterFix, `补齐后顶栏按钮(R=${sceneD.toolbarRightAfterFix})应完全避开右上按钮簇(L=${sceneD.clusterLeftAfterFix})`);
  assert.equal(sceneD.padWhenRightOpen, 0, '右侧栏展开使主顶栏远离右缘后应清零补丁');

  // 场景 E：真正 0 页签 0 内容的纯黑空壳辅助栏在精简模式下仍可自动收起
  const sceneE = await cdp.evaluate(`
    (async () => {
      const api = window.__AGContextMeter;
      window.__hostMetrics.auxToggleClicks = 0;
      window.__hostStub.setRightOpen(true, 'empty');
      api.flushHostDomMutationCheckForTest();
      await new Promise(r => setTimeout(r, 120));
      return {
        auxToggleClicks: window.__hostMetrics.auxToggleClicks,
        openAttr: document.getElementById('right-open-wrap').getAttribute('data-side-panel-open'),
        rightW: Math.round(document.getElementById('right-slot').getBoundingClientRect().width)
      };
    })();
  `);

  assert.equal(sceneE.auxToggleClicks, 1, '纯空壳辅助栏仍应自动收起');
  assert.equal(sceneE.openAttr, 'false', '纯空壳辅助栏收起后应为关闭态');
  assert.ok(sceneE.rightW <= 2, `纯空壳辅助栏收起后宽度应为 0px，实测 ${sceneE.rightW}px`);

  assert.equal(cdp.exceptions.length, 0, `页面不应出现未捕获异常: ${cdp.exceptions.join('; ')}`);
});
