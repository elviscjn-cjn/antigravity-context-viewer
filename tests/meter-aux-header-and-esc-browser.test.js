'use strict';
/**
 * v1.0.17 第5批 真实 Chromium 浏览器多档几何 + Esc 闭环硬断言测试
 * 覆盖：
 * 1. Antigravity 2.39.0 独立标签栏行 ([data-side-panel-strip]) 位于 #dock-aux-context-bar 正上方且 :host pointer-events:none 时，bar.style.paddingRight 严格为 '' 或 '0px'
 * 2. 宽屏多档 (960px / 1080px / 1400px / 2560px)：严格单行、左右与 #fsp-fb 对齐、#close 彻底隐藏、顶栏按钮垂直中心线对齐偏差 <= 1.5px
 * 3. 窄屏多档 (680px / 450px / 380px / 340px)：两行/折行每行全宽、零横向截断、同行零水平重叠、#close 彻底隐藏
 * 4. Esc 闭环 4 项硬断言：逐层关子层、无子层按 Esc 真关原生标签并退出最大化、重开 100% 满血恢复、宿主 Ask anything 输入框焦点按 Esc 不误关
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const CORE_CODE = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-core.js'), 'utf8');
const RENDERER_CODE = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-renderer.js'), 'utf8');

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
    if (res?.exceptionDetails) throw new Error(`Page eval error: ${JSON.stringify(res.exceptionDetails)}`);
    return res?.result?.value;
  }
  close() { try { this.ws.close(); } catch { } }
}

function buildMockHostHtml() {
  const cid = '55555555-5555-4555-8555-555555555555';
  return `<!doctype html>
<html lang="zh-CN" data-theme="dark" class="dark">
<head>
<meta charset="utf-8" />
<title>Antigravity 2.39.0 Aux Header & Esc Test</title>
<style>
  :root {
    --background: #141417;
    --foreground: #ececef;
    --secondary-foreground: #a1a1aa;
    --muted: rgba(255, 255, 255, 0.08);
    --muted-foreground: #8e8e98;
    --border: rgba(255, 255, 255, 0.12);
    --primary: #7c3aed;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden;
    background: var(--background); color: var(--foreground);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  }
  .agy-sheet {
    display: flex; width: 100%; height: 100%; overflow: hidden;
  }
  .chat-pane {
    flex: 1 1 auto; min-width: 220px; display: flex; flex-direction: column;
    border-right: 1px solid var(--border); padding: 12px;
  }
  .surface-composer {
    margin-top: auto; border: 1px solid var(--border); border-radius: 10px; padding: 10px;
    background: rgba(255, 255, 255, 0.03);
  }
  #ask-anything-editor {
    min-height: 40px; outline: none; color: var(--foreground);
  }
  [data-side-panel-open] {
    display: flex; flex: 0 0 auto; width: 1400px; height: 100%; min-width: 0;
  }
  [data-side-panel-open="false"] {
    display: none;
  }
  [data-side-panel-focus-scope="true"] {
    display: flex; flex-direction: column; width: 100%; height: 100%; min-width: 0;
    background: #18181b;
  }
  [data-side-panel-strip="true"] {
    display: flex; align-items: center; justify-content: space-between;
    height: 34px; flex: 0 0 34px; padding: 0 8px;
    border-bottom: 1px solid var(--border); background: #18181b;
  }
  .strip-tabs {
    display: flex; align-items: center; gap: 4px; flex: 1 1 auto; min-width: 0; overflow-x: auto;
  }
  .strip-actions {
    display: flex; align-items: center; gap: 4px; flex: 0 0 auto;
  }
  .strip-btn {
    width: 24px; height: 24px; border: none; border-radius: 6px;
    background: transparent; color: #a1a1aa; cursor: pointer;
    display: inline-flex; align-items: center; justify-content: center;
  }
  .native-tab-item {
    display: inline-flex; align-items: center; gap: 6px; height: 26px; padding: 0 10px;
    border-radius: 7px; font-size: 12px; color: #a1a1aa; cursor: pointer;
  }
  .native-tab-item[data-active="true"] {
    background: rgba(255, 255, 255, 0.09); color: #f4f4f5;
  }
  [data-side-panel-body="true"] {
    position: relative; flex: 1 1 auto; min-height: 0; min-width: 0;
    display: flex; flex-direction: column; overflow: hidden;
  }
  .native-browser-view {
    flex: 1 1 auto; display: flex; align-items: center; justify-content: center;
    color: #9ca3af; font-size: 13px;
  }
</style>
</head>
<body>
  <div class="agy-sheet" data-side-panel-maximized="false">
    <main class="chat-pane" data-testid="conversation-view" data-cascade-id="${cid}">
      <div class="surface-composer">
        <div id="ask-anything-editor" contenteditable="true" data-lexical-editor="true" role="textbox" aria-label="Ask anything"></div>
      </div>
    </main>
    <aside id="host-side-panel" data-side-panel-open="true">
      <div id="host-side-scope" data-side-panel-focus-scope="true">
        <div id="host-side-strip" data-side-panel-strip="true" data-active-tab-id="browser-1">
          <div id="host-tabs-scroll" class="strip-tabs">
            <button id="native-tab-browser" class="native-tab-item agy-aux-tab" type="button" role="tab" data-tab-id="browser-1" data-active="false" aria-selected="false">
              <span>Browser</span>
            </button>
            <button id="host-plus-btn" class="strip-btn" type="button" data-testid="side-panel-new-tab-button" aria-label="New tab" title="New tab">+</button>
          </div>
          <div class="strip-actions">
            <button id="host-maximize-btn" class="strip-btn" type="button" aria-label="Restore side panel" title="Restore">⤢</button>
            <button id="host-close-btn" class="strip-btn" type="button" aria-label="Close side panel" title="Close">×</button>
          </div>
        </div>
        <div id="host-side-body" data-side-panel-body="true">
          <div id="native-browser-content" class="native-browser-view">Native Host Tab Content</div>
        </div>
      </div>
    </aside>
  </div>

  <script>
    window.__hostState = {
      maximized: false,
      sidePanelOpen: true,
      closeClicks: 0,
      restoreMaximizeClicks: 0,
      nativeBrowserClicks: 0,
      hasNativeTab: true
    };
    (function setupMockHost() {
      const sheet = document.querySelector('.agy-sheet');
      const panel = document.getElementById('host-side-panel');
      const maxBtn = document.getElementById('host-maximize-btn');
      const closeBtn = document.getElementById('host-close-btn');
      const browserTab = document.getElementById('native-tab-browser');
      const plusBtn = document.getElementById('host-plus-btn');
      const sideBody = document.getElementById('host-side-body');
      maxBtn.addEventListener('click', () => {
        window.__hostState.restoreMaximizeClicks += 1;
        window.__hostState.maximized = !window.__hostState.maximized;
        sheet.setAttribute('data-side-panel-maximized', window.__hostState.maximized ? 'true' : 'false');
        maxBtn.setAttribute('aria-label', window.__hostState.maximized ? 'Restore side panel' : 'Maximize side panel');
      });
      closeBtn.addEventListener('click', () => {
        window.__hostState.closeClicks += 1;
        window.__hostState.sidePanelOpen = false;
        panel.setAttribute('data-side-panel-open', 'false');
      });
      browserTab.addEventListener('click', () => {
        window.__hostState.nativeBrowserClicks += 1;
        browserTab.setAttribute('data-active', 'true');
        browserTab.setAttribute('aria-selected', 'true');
      });
      plusBtn.addEventListener('click', () => {
        if (!document.querySelector('[data-testid="side-panel-new-tab-view"]')) {
          const ntv = document.createElement('div');
          ntv.setAttribute('data-testid', 'side-panel-new-tab-view');
          const sample = document.createElement('button');
          sample.type = 'button';
          sample.setAttribute('data-testid', 'new-tab-card-browser');
          sample.textContent = 'Browser';
          ntv.appendChild(sample);
          sideBody.appendChild(ntv);
        }
      });
      window.__setHostAuxWidth = (w) => {
        panel.style.width = w + 'px';
      };
      window.__setHostMaximized = (on) => {
        window.__hostState.maximized = Boolean(on);
        sheet.setAttribute('data-side-panel-maximized', on ? 'true' : 'false');
        maxBtn.setAttribute('aria-label', on ? 'Restore side panel' : 'Maximize side panel');
      };
      window.__removeNativeTabs = () => {
        window.__hostState.hasNativeTab = false;
        browserTab.remove();
      };
      window.__reopenSidePanel = () => {
        window.__hostState.sidePanelOpen = true;
        panel.setAttribute('data-side-panel-open', 'true');
      };

      // 预设 URL 为会话路径，避免首页隐藏逻辑干扰
      try { window.history.replaceState({}, '', '/c/${cid}'); } catch { }
      try {
        localStorage.setItem('ag_dock_position', 'aux');
        localStorage.setItem('ag_display_mode', 'full');
        localStorage.setItem('ag_aux_coexist_mode', 'native-tab');
      } catch { }

      const nowMs = Date.now();
      window.__persistedSettings = {
        ok: true,
        dockPosition: 'aux',
        panelDockMode: 'aux',
        displayMode: 'full',
        auxCoexistMode: 'native-tab',
        uiPreferences: {
          panelLanguage: 'zh-CN',
          themeMode: 'dark',
          dockPosition: 'aux',
          panelDockMode: 'aux',
          displayMode: 'full',
          auxCoexistMode: 'native-tab'
        }
      };

      window.contextMeterAPI = {
        getRuntimeInfo: async () => ({ ok: true, backendVersion: '1.0.17', backendSource: 'electron-ipc', hostSupportsRestart: true }),
        getSettings: async () => JSON.parse(JSON.stringify(window.__persistedSettings)),
        saveSettings: async (patch) => {
          if (patch && typeof patch === 'object') {
            Object.assign(window.__persistedSettings, patch);
            if (patch.uiPreferences) Object.assign(window.__persistedSettings.uiPreferences, patch.uiPreferences);
          }
          return { ok: true, uiPreferences: window.__persistedSettings.uiPreferences };
        },
        scan: async () => ({
          ok: true,
          data: {
            found: true,
            cascadeId: '${cid}',
            title: 'Aux Header Geometry & Esc Test Session',
            model: 'gemini-4-neon-high',
            contextUsed: 128400,
            contextLimit: 1000000,
            inputTokens: 128400,
            outputTokens: 6200,
            cacheReadTokens: 110000,
            turns: 4,
            steps: 12
          }
        }),
        getSessionTimeline: async () => ({
          ok: true,
          data: {
            cascadeId: '${cid}',
            revision: 3,
            turns: [
              {
                turnKey: 'turn-1',
                turnIndex: 1,
                preview: '验证完整面板顶栏全宽与 Esc 闭环',
                calls: [
                  {
                    callId: 'c1',
                    stepIndex: 1,
                    status: 'completed',
                    timestamp: nowMs - 120000,
                    modelLabel: 'Gemini 4 Neon',
                    inputTokens: 42000,
                    cacheReadTokens: 35000,
                    outputTokens: 1800,
                    totalTokens: 43800,
                    ttftMs: 1100,
                    tps: 92.4
                  }
                ]
              },
              {
                turnKey: 'turn-2',
                turnIndex: 2,
                preview: '核对多档宽屏单行与窄屏折行对齐',
                calls: [
                  {
                    callId: 'c2',
                    stepIndex: 4,
                    status: 'completed',
                    timestamp: nowMs - 30000,
                    modelLabel: 'Gemini 4 Neon',
                    inputTokens: 86400,
                    cacheReadTokens: 75000,
                    outputTokens: 4400,
                    totalTokens: 90800,
                    ttftMs: 950,
                    tps: 104.2
                  }
                ]
              }
            ]
          }
        }),
        getTokenHistory: async () => ({ ok: true, data: { totalTokens: 134600, entries: [], summary: {} } }),
        getQuota: async () => ({ ok: true, data: { ok: true, snapshot: { pools: [] } } }),
        getAccountsOverview: async () => ({ ok: true, accounts: [] }),
        getModulesStatus: async () => ({ ok: true, data: { modules: {} } })
      };
    })();
  </script>
  <script src="/meter-core.js"></script>
  <script src="/meter-renderer.js"></script>
</body>
</html>`;
}

test('真 Chromium 多档宽度几何与 Esc 闭环硬断言 (v1.0.17 第5批)', { timeout: 45000 }, async (t) => {
  const browserExe = findBrowserExecutable();
  if (!browserExe) {
    t.skip('未检测到 Chrome/Edge 可执行文件');
    return;
  }

  const html = buildMockHostHtml();
  const srv = http.createServer((req, res) => {
    if (req.url === '/meter-core.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(CORE_CODE);
      return;
    }
    if (req.url === '/meter-renderer.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(RENDERER_CODE);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const port = srv.address().port;

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cm-aux-hdr-'));
  const chromeEnv = { ...process.env };
  if (process.platform === 'win32' && process.env.HOMEDRIVE && process.env.HOMEPATH) {
    const sysHome = `${process.env.HOMEDRIVE}${process.env.HOMEPATH}`;
    chromeEnv.USERPROFILE = sysHome;
    chromeEnv.HOME = sysHome;
  }
  const proc = spawn(browserExe, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--no-first-run',
    '--no-default-browser-check',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--window-size=1920,960',
    `http://127.0.0.1:${port}/`
  ], { stdio: ['ignore', 'ignore', 'pipe'], env: chromeEnv });

  let cdp = null;
  t.after(async () => {
    try { cdp?.close(); } catch { }
    try { proc.kill(); } catch { }
    try { srv.close(); } catch { }
    await new Promise((r) => setTimeout(r, 150));
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  });

  const wsEndpoint = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('DevToolsActivePort timeout')), 12000);
    let buf = '';
    proc.stderr.on('data', (c) => {
      buf += c.toString('utf8');
      const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) { clearTimeout(timer); resolve(m[1]); }
    });
    proc.once('exit', (code) => { clearTimeout(timer); reject(new Error(`Browser exited ${code}: ${buf}`)); });
  });

  const targets = await (await fetch(wsEndpoint.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '/json/list'))).json();
  const pageTarget = targets.find((x) => x.type === 'page') || targets[0];
  cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 960, deviceScaleFactor: 1, mobile: false });
  await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/` });

  // 等待插件挂载进 aux 原生标签并激活完整面板
  await cdp.evaluate(`new Promise((resolve, reject) => {
    const start = Date.now();
    const poll = () => {
      const api = window.__AGContextMeter;
      const host = document.getElementById('ag-context-meter');
      const sr = host?.shadowRoot;
      if (api && sr) {
        try { api.setDockPositionForTest?.('aux'); } catch { }
        const panel = sr.getElementById('panel');
        const bar = sr.getElementById('dock-aux-context-bar');
        const fb = sr.getElementById('fsp-fb');
        if (panel && !panel.hidden && bar && fb && bar.getBoundingClientRect().width > 200) {
          return resolve(true);
        }
        // 尝试点击上下文查看器原生标签激活
        const tabBtn = document.querySelector('.ag-aux-native-tab-main');
        if (tabBtn) tabBtn.click();
        else {
          const badge = sr.getElementById('badge-context') || sr.getElementById('ag-topbar-capsule');
          badge?.click?.();
        }
      }
      if (Date.now() - start > 15000) return reject(new Error('Timed out waiting for aux full panel mount'));
      setTimeout(poll, 120);
    };
    poll();
  })`);

  // 辅助：按指定辅助栏宽度重排并采样全部几何指标
  async function measureAtAuxWidth(auxWidth, viewportWidth = Math.max(auxWidth + 320, 1440)) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: viewportWidth,
      height: 920,
      deviceScaleFactor: 1,
      mobile: false
    });
    return cdp.evaluate(`(async () => {
      window.__setHostAuxWidth(${auxWidth});
      window.dispatchEvent(new Event('resize'));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      await new Promise((r) => setTimeout(r, 120));
      const host = document.getElementById('ag-context-meter');
      const sr = host.shadowRoot;
      const bar = sr.getElementById('dock-aux-context-bar');
      bar._requestAuxHeaderFit?.();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      await new Promise((r) => setTimeout(r, 80));

      const barRect = bar.getBoundingClientRect();
      const panel = sr.getElementById('panel');
      const rootEl = sr.getElementById('fsp-root');
      const fb = sr.getElementById('fsp-fb');
      const fbRect = fb ? fb.getBoundingClientRect() : null;
      const qbox = sr.getElementById('fsp-qbox');
      const qboxRect = qbox ? qbox.getBoundingClientRect() : null;
      const fbCnt = fb ? fb.querySelector('.fsp-cnt') : null;
      const fbCntRect = fbCnt ? fbCnt.getBoundingClientRect() : null;
      const ovCard = sr.querySelector('.fsp-card[data-fsp-id="overview-kpi"], .fsp-card[data-id="ov"]');
      const ovRect = ovCard ? ovCard.getBoundingClientRect() : null;
      const qsBar = bar.querySelector('.ag-aux-qs-bar');
      const qsRect = qsBar ? qsBar.getBoundingClientRect() : null;
      const ghBtn = sr.getElementById('btn-github-repo');
      const ghCs = ghBtn ? getComputedStyle(ghBtn) : null;
      const ghVisible = Boolean(ghBtn && ghCs && ghCs.display !== 'none' && ghBtn.getBoundingClientRect().width > 0);
      const ghRect = ghVisible ? ghBtn.getBoundingClientRect() : null;
      const modeBtn = sr.getElementById('btn-panel-switch-compact');
      const modeRect = modeBtn ? modeBtn.getBoundingClientRect() : null;
      const pbar = sr.getElementById('fsp-pbar');
      const pbarStyle = pbar ? getComputedStyle(pbar) : null;
      const pbarRect = pbar ? pbar.getBoundingClientRect() : null;
      const pbtnEls = pbar ? Array.from(pbar.querySelectorAll('.fsp-pbtn')) : [];
      const cbtnEl = pbar ? pbar.querySelector('.fsp-cbtn') : null;
      const gbtnEl = pbar ? pbar.querySelector('[data-fsp-act="toggleguide"]') : null;
      const qsBtns = Array.from(bar.querySelectorAll('.ag-aux-qs-btn'));
      const closeBtn = sr.getElementById('close');
      const closeStyle = closeBtn ? getComputedStyle(closeBtn) : null;

      // 采集第一排顶栏与独立第二排预设栏内全部可见交互按钮，严禁横向滚动裁切或重叠
      const collectBtnBoxes = (container, rowTag) => {
        if (!container) return [];
        return Array.from(container.querySelectorAll('button')).filter((b) => {
          if (b.hidden) return false;
          const cs = getComputedStyle(b);
          if (cs.display === 'none' || cs.visibility === 'hidden') return false;
          const r = b.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        }).map((b) => {
          const r = b.getBoundingClientRect();
          return {
            rowTag,
            id: b.id || b.getAttribute('data-fsp-preset') || b.getAttribute('data-fsp-act') || b.className || b.textContent.trim().slice(0, 16),
            text: (b.textContent || '').trim().slice(0, 24),
            left: r.left,
            right: r.right,
            top: r.top,
            bottom: r.bottom,
            width: r.width,
            height: r.height,
            cy: (r.top + r.bottom) / 2
          };
        });
      };
      const barBtnBoxes = collectBtnBoxes(bar, 'bar');
      const pbarBtnBoxes = collectBtnBoxes(pbar, 'pbar');
      const btnBoxes = barBtnBoxes.concat(pbarBtnBoxes);

      let maxOverflowLeft = pbarRect ? Math.max(0, barRect.left - pbarRect.left) : 0;
      let maxOverflowRight = pbarRect ? Math.max(0, pbarRect.right - barRect.right) : 0;
      let minBtnWidth = Infinity;
      const clippedBtns = [];
      const overlaps = [];
      for (let i = 0; i < btnBoxes.length; i++) {
        const a = btnBoxes[i];
        const boundRect = a.rowTag === 'pbar' && pbarRect ? pbarRect : barRect;
        minBtnWidth = Math.min(minBtnWidth, a.width);
        const ovL = boundRect.left - a.left;
        const ovR = a.right - boundRect.right;
        maxOverflowLeft = Math.max(maxOverflowLeft, ovL);
        maxOverflowRight = Math.max(maxOverflowRight, ovR);
        if (a.width <= 16 || a.left < boundRect.left - 0.5 || a.right > boundRect.right + 1) {
          clippedBtns.push({ id: a.id, text: a.text, width: a.width, left: a.left, right: a.right, barLeft: boundRect.left, barRight: boundRect.right });
        }
        for (let j = i + 1; j < btnBoxes.length; j++) {
          const b = btnBoxes[j];
          const sameRow = a.rowTag === b.rowTag && Math.abs(a.cy - b.cy) < 12;
          if (sameRow && a.left < b.right - 0.5 && a.right > b.left + 0.5) {
            overlaps.push([a.id, b.id]);
          }
        }
      }

      const cys = barBtnBoxes.map((x) => x.cy).sort((a, b) => a - b);
      const medCy = cys.length ? cys[Math.floor(cys.length / 2)] : 0;
      const maxCyDelta = barBtnBoxes.reduce((m, x) => Math.max(m, Math.abs(x.cy - medCy)), 0);

      return {
        auxWidth: ${auxWidth},
        hostPointerEvents: getComputedStyle(host).pointerEvents,
        inlinePaddingRight: bar.style.paddingRight,
        computedPaddingRight: parseFloat(getComputedStyle(bar).paddingRight) || 0,
        panelScrollbarWidth: panel ? Math.max(0, Math.round(panel.offsetWidth - panel.clientWidth)) : 0,
        barWidth: barRect.width,
        barHeight: barRect.height,
        barLeft: barRect.left,
        barRight: barRect.right,
        pbarHeight: pbarRect ? pbarRect.height : 0,
        pbarLeft: pbarRect ? pbarRect.left : null,
        pbarRight: pbarRect ? pbarRect.right : null,
        pbarWrap: bar.getAttribute('data-pbar-wrap'),
        headerWrap: bar.getAttribute('data-header-wrap'),
        pbarFlexWrap: pbarStyle ? pbarStyle.flexWrap : null,
        pbarOverflowX: pbarStyle ? pbarStyle.overflowX : null,
        qsLeft: qsRect ? qsRect.left : null,
        qsHeight: qsRect ? qsRect.height : null,
        pbtnCount: pbtnEls.length,
        pbtnHeight: pbtnEls[0] ? pbtnEls[0].getBoundingClientRect().height : null,
        cbtnHeight: cbtnEl ? cbtnEl.getBoundingClientRect().height : null,
        hasCbtn: Boolean(cbtnEl && cbtnEl.getBoundingClientRect().width > 16),
        hasGbtn: Boolean(gbtnEl && gbtnEl.getBoundingClientRect().width > 16 && (gbtnEl.getAttribute('aria-label') || '').length > 0),
        hasQsBtns: qsBtns.filter((b) => b.getBoundingClientRect().width > 16).length,
        modeBtnHeight: modeRect ? modeRect.height : null,
        fbLeft: fbRect ? fbRect.left : null,
        fbRight: fbRect ? fbRect.right : null,
        qboxLeft: qboxRect ? qboxRect.left : null,
        fbCntRight: fbCntRect ? fbCntRect.right : null,
        ovLeft: ovRect ? ovRect.left : null,
        ovRight: ovRect ? ovRect.right : null,
        ghRight: ghRect ? ghRect.right : (barBtnBoxes.length ? Math.max(...barBtnBoxes.map((b) => b.right)) : null),
        rootClientWidth: rootEl ? rootEl.clientWidth : null,
        closeDisplay: closeStyle ? closeStyle.display : 'none',
        closeOffsetWidth: closeBtn ? closeBtn.offsetWidth : 0,
        btnCount: btnBoxes.length,
        minBtnWidth: Number.isFinite(minBtnWidth) ? minBtnWidth : 0,
        clippedBtns,
        maxCyDelta,
        maxOverflowLeft,
        maxOverflowRight,
        overlaps
      };
    })()`);
  }

  // 1 & 2. 宽屏多档硬断言 (960 / 1080 / 1400 / 2560)：单行 + 严格 22px 等高 + 三线像素垂直对齐
  for (const w of [960, 1080, 1400, 2560]) {
    const m = await measureAtAuxWidth(w, w + 320);
    assert.ok(
      m.inlinePaddingRight === '' || m.inlinePaddingRight === '0px',
      `[${w}px] 宿主按钮在上方独立行时 bar.style.paddingRight 必须为 '' 或 '0px'，实际=${JSON.stringify(m.inlinePaddingRight)}`
    );
    assert.ok(m.barHeight <= 38, `[${w}px] 宽屏顶栏必须严格单行 (<=38px)，实际=${m.barHeight}px`);
    assert.ok(m.pbarHeight > 0 && m.pbarHeight <= 36, `[${w}px] 宽屏独立预设栏必须严格单行 (<=36px)，实际=${m.pbarHeight}px`);
    assert.equal(m.pbarWrap, null, `[${w}px] 宽屏不得设置 data-pbar-wrap`);
    assert.equal(m.headerWrap, null, `[${w}px] 宽屏不得设置 data-header-wrap`);
    assert.equal(m.closeDisplay, 'none', `[${w}px] aux 停靠态 #close 必须 display:none`);
    assert.equal(m.closeOffsetWidth, 0, `[${w}px] aux 停靠态 #close offsetWidth 必须为 0`);

    // 断言 B（严格等高 0px 差，<= 0.5px）
    assert.ok(m.qsHeight !== null && m.pbtnHeight !== null && m.cbtnHeight !== null && m.modeBtnHeight !== null, `[${w}px] 必须完整渲染分段器与右侧按钮`);
    assert.ok(Math.abs(m.qsHeight - m.pbtnHeight) <= 0.5, `[${w}px] .ag-aux-qs-bar(${m.qsHeight}) 与 .fsp-pbtn(${m.pbtnHeight}) 高度差须 <=0.5px`);
    assert.ok(Math.abs(m.qsHeight - m.cbtnHeight) <= 0.5, `[${w}px] .ag-aux-qs-bar(${m.qsHeight}) 与 .fsp-cbtn(${m.cbtnHeight}) 高度差须 <=0.5px`);
    assert.ok(Math.abs(m.qsHeight - m.modeBtnHeight) <= 0.5, `[${w}px] .ag-aux-qs-bar(${m.qsHeight}) 与 .panel-mode-switch-btn(${m.modeBtnHeight}) 高度差须 <=0.5px`);

    // 断言 C（三线垂直对齐：左线 <= 1.5px，右线 <= 2.0px）
    assert.ok(m.qsLeft !== null && m.qboxLeft !== null && m.ovLeft !== null, `[${w}px] 必须存在 .ag-aux-qs-bar、#fsp-qbox 与总览大卡`);
    assert.ok(Math.abs(m.qsLeft - m.qboxLeft) <= 1.5, `[${w}px] 左线对齐：.ag-aux-qs-bar(${m.qsLeft}) vs #fsp-qbox(${m.qboxLeft}) 差须 <=1.5px`);
    assert.ok(Math.abs(m.qsLeft - m.ovLeft) <= 1.5, `[${w}px] 左线对齐：.ag-aux-qs-bar(${m.qsLeft}) vs 总览大卡(${m.ovLeft}) 差须 <=1.5px`);
    assert.ok(Math.abs(m.qboxLeft - m.ovLeft) <= 1.5, `[${w}px] 左线对齐：#fsp-qbox(${m.qboxLeft}) vs 总览大卡(${m.ovLeft}) 差须 <=1.5px`);

    assert.ok(m.ghRight !== null && m.fbCntRight !== null && m.ovRight !== null, `[${w}px] 必须存在 #btn-github-repo、#fsp-fb 右侧统计与总览大卡`);
    assert.ok(Math.abs(m.ghRight - m.fbCntRight) <= 2.0, `[${w}px] 右线对齐：#btn-github-repo(${m.ghRight}) vs #fsp-fb(.fsp-cnt=${m.fbCntRight}) 差须 <=2.0px (sbW=${m.panelScrollbarWidth})`);
    assert.ok(Math.abs(m.ghRight - m.ovRight) <= 2.0, `[${w}px] 右线对齐：#btn-github-repo(${m.ghRight}) vs 总览大卡(${m.ovRight}) 差须 <=2.0px (sbW=${m.panelScrollbarWidth})`);
    assert.ok(Math.abs(m.fbCntRight - m.ovRight) <= 2.0, `[${w}px] 右线对齐：#fsp-fb(.fsp-cnt=${m.fbCntRight}) vs 总览大卡(${m.ovRight}) 差须 <=2.0px`);

    assert.ok(m.maxCyDelta <= 1.5, `[${w}px] 顶栏可见按钮垂直中心 Y 偏差须 <=1.5px，实际=${m.maxCyDelta.toFixed(2)}px`);
    assert.deepEqual(m.clippedBtns, [], `[${w}px] 宽屏顶栏所有按钮不得裁切溢出: ${JSON.stringify(m.clippedBtns)}`);
    assert.deepEqual(m.overlaps, [], `[${w}px] 同行顶栏按钮不得水平重叠`);
  }

  // 3. 窄屏多档硬断言 A (680 / 450 / 380 / 340)：全部按钮零溢出切字、严格等高 + 380px 定制弹窗左右对称且不压盖滚动条
  for (const w of [680, 450, 380, 340]) {
    const m = await measureAtAuxWidth(w, 1280);
    assert.ok(
      m.inlinePaddingRight === '' || m.inlinePaddingRight === '0px',
      `[${w}px] 窄屏无水平覆盖按钮时 bar.style.paddingRight 必须为 '' 或 '0px'，实际=${JSON.stringify(m.inlinePaddingRight)}`
    );
    assert.equal(m.closeDisplay, 'none', `[${w}px] 窄屏 aux 停靠态 #close 仍须隐藏`);
    assert.equal(m.closeOffsetWidth, 0, `[${w}px] 窄屏 aux 停靠态 #close offsetWidth 必须为 0`);
    assert.equal(m.pbarFlexWrap, 'wrap', `[${w}px] 窄屏 #fsp-pbar 必须 flex-wrap: wrap，严禁单行裁剪`);
    assert.equal(m.pbarOverflowX, 'visible', `[${w}px] 窄屏 #fsp-pbar 必须 overflow-x: visible，严禁滚动隐藏`);
    if (w >= 470) {
      assert.ok(m.pbarHeight > 0 && m.pbarHeight <= 36, `[${w}px] >=470px 下独立预设栏必须稳稳单行不掉行 (<=36px)，实际=${m.pbarHeight}px`);
    }
    assert.equal(m.pbtnCount, 4, `[${w}px] 窄屏必须完整呈现全部 4 个预设按钮`);
    assert.equal(m.hasCbtn, true, `[${w}px] 窄屏 [定制] 按钮必须完整可见`);
    assert.equal(m.hasGbtn, true, `[${w}px] 窄屏 [布局说明] 按钮必须完整可见`);
    assert.ok(m.hasQsBtns >= 2, `[${w}px] 窄屏分段切换按钮必须完整可见`);
    assert.ok(m.minBtnWidth > 16, `[${w}px] 所有可见顶栏按钮宽度须 >16px，实际最小=${m.minBtnWidth.toFixed(2)}px`);
    assert.deepEqual(m.clippedBtns, [], `[${w}px] 窄屏顶栏按钮严禁腰斩切字或越出右缘: ${JSON.stringify(m.clippedBtns)}`);
    assert.ok(m.maxOverflowLeft <= 0.5, `[${w}px] 窄屏顶栏按钮不得左侧越界，实际=${m.maxOverflowLeft.toFixed(2)}px`);
    assert.ok(m.maxOverflowRight <= 1.0, `[${w}px] 窄屏顶栏按钮不得右侧越界，实际=${m.maxOverflowRight.toFixed(2)}px`);
    assert.ok(Math.abs(m.qsHeight - m.pbtnHeight) <= 0.5, `[${w}px] 窄屏 .ag-aux-qs-bar 与 .fsp-pbtn 高度差须 <=0.5px`);
    assert.deepEqual(m.overlaps, [], `[${w}px] 窄屏同行顶栏按钮不得水平重叠`);

    if (w === 380) {
      // 在 380px 打开 #fsp-custpop，断言弹窗左右距 #fsp-root 内容区（clientWidth）严格对称（差 <=2px）且不压盖滚动条
      const popGeom = await cdp.evaluate(`(async () => {
        const sr = document.getElementById('ag-context-meter').shadowRoot;
        const cbtn = sr.querySelector('#fsp-pbar .fsp-cbtn');
        cbtn.click();
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        await new Promise((r) => setTimeout(r, 80));
        const root = sr.getElementById('fsp-root');
        const pop = sr.getElementById('fsp-custpop');
        const rr = root.getBoundingClientRect();
        const pr = pop.getBoundingClientRect();
        const contentW = root.clientWidth;
        const leftGap = pr.left - rr.left;
        const rightGap = (rr.left + contentW) - pr.right;
        // 测完关闭弹窗（renderPresetBar 会重建 #fsp-pbar 子节点，须重新查询按钮）
        sr.querySelector('#fsp-pbar .fsp-cbtn')?.click();
        await new Promise((r) => setTimeout(r, 60));
        return {
          open: pr.width > 100 && pr.height > 100,
          contentW,
          popWidth: pr.width,
          leftGap,
          rightGap,
          asymmetry: Math.abs(leftGap - rightGap),
          exceedsClientWidth: pr.right > rr.left + contentW + 0.5
        };
      })()`);
      assert.equal(popGeom.open, true, '[380px] 定制弹窗必须成功展开');
      assert.equal(popGeom.exceedsClientWidth, false, `[380px] 定制弹窗严禁超出 #fsp-root.clientWidth (${popGeom.contentW}) 压盖滚动条: ${JSON.stringify(popGeom)}`);
      assert.ok(popGeom.leftGap >= 6 && popGeom.rightGap >= 6, `[380px] 定制弹窗左右边距须 >=6px: ${JSON.stringify(popGeom)}`);
      assert.ok(popGeom.asymmetry <= 2, `[380px] 定制弹窗左右边距差须 <=2px，实际=${popGeom.asymmetry.toFixed(2)}px (${JSON.stringify(popGeom)})`);
    }
  }

  // 恢复宽屏进行 Esc 闭环 4 项硬断言
  await measureAtAuxWidth(1080, 1440);

  async function sendEscapeKey() {
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 });
    await new Promise((r) => setTimeout(r, 120));
  }

  // 4a. 打开「定制」弹窗，按第 1 下 Esc -> 仅关定制弹窗，#panel 与原生标签页完整保留
  await cdp.evaluate(`(() => {
    const sr = document.getElementById('ag-context-meter').shadowRoot;
    const cbtn = sr.querySelector('#fsp-pbar [data-fsp-act="opencust"], .fsp-cbtn');
    if (!cbtn) throw new Error('未找到定制按钮');
    cbtn.click();
  })()`);
  await new Promise((r) => setTimeout(r, 80));
  const customOpenBeforeEsc = await cdp.evaluate(`(() => {
    const sr = document.getElementById('ag-context-meter').shadowRoot;
    const pop = sr.getElementById('fsp-custpop');
    return Boolean(pop && !pop.hidden && getComputedStyle(pop).display !== 'none');
  })()`);
  assert.equal(customOpenBeforeEsc, true, '点击定制按钮后定制弹窗必须打开');

  await sendEscapeKey();
  const afterCustomEsc = await cdp.evaluate(`(() => {
    const sr = document.getElementById('ag-context-meter').shadowRoot;
    const pop = sr.getElementById('fsp-custpop');
    const tab = document.querySelector('.ag-aux-native-tab-wrap');
    return {
      customHidden: !pop || Boolean(pop.hidden) || getComputedStyle(pop).display === 'none',
      panelHidden: Boolean(sr.getElementById('panel')?.hidden),
      tabVisible: Boolean(tab && !tab.hidden)
    };
  })()`);
  assert.equal(afterCustomEsc.customHidden, true, '第 1 下 Esc 必须关闭定制弹窗');
  assert.equal(afterCustomEsc.panelHidden, false, '关定制弹窗后 #panel 必须完整保留');
  assert.equal(afterCustomEsc.tabVisible, true, '关定制弹窗后原生标签页必须保留');

  // 4b. 主动点击展开「布局说明」，按第 1 下 Esc -> 仅关布局说明，#panel 与原生标签页完整保留
  await cdp.evaluate(`(() => {
    const sr = document.getElementById('ag-context-meter').shadowRoot;
    const hideBtn = sr.querySelector('#fsp-guide [data-fsp-act="hideguide"]');
    if (hideBtn && !sr.getElementById('fsp-guide')?.classList.contains('fsp-hide')) hideBtn.click();
    const gbtn = sr.querySelector('#fsp-pbar [data-fsp-act="toggleguide"]');
    if (!gbtn) throw new Error('未找到布局说明按钮');
    gbtn.click();
  })()`);
  await new Promise((r) => setTimeout(r, 80));
  const guideOpenBeforeEsc = await cdp.evaluate(`(() => {
    const sr = document.getElementById('ag-context-meter').shadowRoot;
    const g = sr.getElementById('fsp-guide');
    return Boolean(g && !g.classList.contains('fsp-hide') && getComputedStyle(g).display !== 'none');
  })()`);
  assert.equal(guideOpenBeforeEsc, true, '主动点击布局说明按钮后必须展开说明');
  await sendEscapeKey();
  const afterGuideEsc = await cdp.evaluate(`(() => {
    const sr = document.getElementById('ag-context-meter').shadowRoot;
    const g = sr.getElementById('fsp-guide');
    return {
      guideHidden: !g || g.classList.contains('fsp-hide') || getComputedStyle(g).display === 'none',
      panelHidden: Boolean(sr.getElementById('panel')?.hidden)
    };
  })()`);
  assert.equal(afterGuideEsc.guideHidden, true, '按 Esc 必须关闭主动展开的布局说明');
  assert.equal(afterGuideEsc.panelHidden, false, '关布局说明后 #panel 必须完整保留');

  // 4c. 焦点在宿主主聊天输入框 Ask anything 内按 Esc -> 绝不误关右侧 Context Viewer 标签页
  await cdp.evaluate(`(() => {
    const ed = document.getElementById('ask-anything-editor');
    ed.focus();
  })()`);
  await sendEscapeKey();
  const afterEditorEsc = await cdp.evaluate(`(() => {
    const sr = document.getElementById('ag-context-meter').shadowRoot;
    const tab = document.querySelector('.ag-aux-native-tab-wrap');
    return {
      activeElId: document.activeElement?.id || '',
      panelHidden: Boolean(sr.getElementById('panel')?.hidden),
      tabVisible: Boolean(tab && !tab.hidden)
    };
  })()`);
  assert.equal(afterEditorEsc.activeElId, 'ask-anything-editor', '焦点应在宿主输入框内');
  assert.equal(afterEditorEsc.panelHidden, false, '宿主输入框内按 Esc 绝不可误关右侧完整面板');
  assert.equal(afterEditorEsc.tabVisible, true, '宿主输入框内按 Esc 绝不可误关 Context Viewer 标签页');

  // 4d. 移出输入框焦点、无内部弹层时按 Esc -> 真关 Context Viewer 原生标签页并恢复宿主原生标签内容可见（绝不留死黑空壳）
  await cdp.evaluate(`(() => {
    document.getElementById('ask-anything-editor').blur();
    document.body.focus();
  })()`);
  await sendEscapeKey();
  const afterCloseEsc = await cdp.evaluate(`(() => {
    const tab = document.querySelector('.ag-aux-native-tab-wrap');
    const strip = document.getElementById('host-side-strip');
    const nativeContent = document.getElementById('native-browser-content');
    const ncStyle = nativeContent ? getComputedStyle(nativeContent) : null;
    return {
      tabHidden: !tab || Boolean(tab.hidden),
      tabActive: tab?.getAttribute('data-active') === 'true',
      stripPluginActive: strip?.getAttribute('data-ag-cm-tab-active') || null,
      nativeOccluded: nativeContent?.getAttribute('data-ag-aux-native-occluded') || null,
      nativeVisibility: ncStyle ? ncStyle.visibility : 'hidden'
    };
  })()`);
  assert.equal(afterCloseEsc.tabHidden, true, '无子层按 Esc 必须彻底关闭 Context Viewer 原生标签页');
  assert.equal(afterCloseEsc.tabActive, false, '关闭后标签页不得保持激活态');
  assert.equal(afterCloseEsc.stripPluginActive, null, '关闭后 strip 上不得残留 data-ag-cm-tab-active');
  assert.equal(afterCloseEsc.nativeOccluded, null, '存在其他原生标签页时必须解除对原生内容的遮挡');
  assert.equal(afterCloseEsc.nativeVisibility, 'visible', '存在其他原生标签页时原生内容必须恢复可见');

  // 4e. 关闭后从 `+` 新建标签页点 Context Viewer 卡片 -> #panel 100% 满血恢复可见，不留空白壳
  await cdp.evaluate(`(async () => {
    document.getElementById('host-plus-btn').click();
    const start = Date.now();
    while (Date.now() - start < 3000) {
      const card = document.querySelector('[data-testid="new-tab-card-context-meter"]');
      if (card) {
        card.click();
        return;
      }
      await new Promise((r) => setTimeout(r, 40));
    }
    throw new Error('点击 + 后未在新建标签页中注入 Context Viewer 卡片');
  })()`);
  await new Promise((r) => setTimeout(r, 150));
  const afterReopen = await cdp.evaluate(`(() => {
    const sr = document.getElementById('ag-context-meter').shadowRoot;
    const panel = sr.getElementById('panel');
    const bar = sr.getElementById('dock-aux-context-bar');
    const tab = document.querySelector('.ag-aux-native-tab-wrap');
    const r = panel.getBoundingClientRect();
    return {
      panelHidden: Boolean(panel.hidden),
      panelDisplay: getComputedStyle(panel).display,
      panelWidth: r.width,
      panelHeight: r.height,
      barWidth: bar.getBoundingClientRect().width,
      tabActive: tab?.getAttribute('data-active') === 'true'
    };
  })()`);
  assert.equal(afterReopen.panelHidden, false, '关闭后重开 #panel 必须 100% 恢复可见');
  assert.notEqual(afterReopen.panelDisplay, 'none', '关闭后重开 #panel 不得保持 display:none');
  assert.ok(afterReopen.panelWidth > 200 && afterReopen.panelHeight > 200, `重开后 #panel 尺寸必须正常，实际=${afterReopen.panelWidth}x${afterReopen.panelHeight}`);
  assert.ok(afterReopen.barWidth > 200, `重开后顶栏宽度必须正常，实际=${afterReopen.barWidth}`);

  // 4f. 无其他原生标签且处于最大化态时按 Esc -> 关闭侧栏并退出宿主最大化
  await cdp.evaluate(`(() => {
    window.__removeNativeTabs();
    window.__setHostMaximized(true);
  })()`);
  await sendEscapeKey();
  const afterSoloMaxEsc = await cdp.evaluate(`(() => ({
    maximized: window.__hostState.maximized,
    sidePanelOpen: window.__hostState.sidePanelOpen,
    restoreClicks: window.__hostState.restoreMaximizeClicks,
    closeClicks: window.__hostState.closeClicks
  }))()`);
  assert.equal(afterSoloMaxEsc.maximized, false, '无其他原生标签且处于最大化时按 Esc 必须退出宿主最大化');
  assert.equal(afterSoloMaxEsc.sidePanelOpen, false, '无其他原生标签时按 Esc 必须收起辅助栏，严禁留死黑空壳');

  assert.deepEqual(cdp.exceptions, [], `测试全程不得抛出未捕获异常: ${JSON.stringify(cdp.exceptions)}`);
});

function buildMock240TriPaneHtml() {
  const cid = '66666666-6666-4666-8666-666666666666';
  return `<!doctype html>
<html lang="zh-CN" data-theme="dark" class="dark">
<head>
<meta charset="utf-8" />
<title>Antigravity 2.40.0 Tri-Pane Split Regression</title>
<style>
  :root {
    --background: #181818;
    --shell-canvas: #212121;
    --foreground: #ececef;
    --secondary-foreground: #a1a1aa;
    --muted: rgba(255, 255, 255, 0.08);
    --muted-foreground: #8e8e98;
    --border: rgba(255, 255, 255, 0.12);
    --primary: #7c3aed;
    --strip-row-height: 46px;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden;
    background: var(--background); color: var(--foreground);
    font-family: "Segoe UI", "Microsoft YaHei UI", sans-serif;
  }
  .agy-sheet {
    position: relative; display: flex; width: 100%; height: 100%; overflow: hidden;
    background: var(--shell-canvas);
  }
  [data-testid="aux-pane-split"] {
    display: flex; flex: 1 1 auto; width: 100%; height: 100%; min-width: 0;
    background: var(--shell-canvas);
  }
  .chat-pane {
    flex: 1 1 auto; min-width: 320px; display: flex; flex-direction: column;
    background: var(--background); border-right: 1px solid var(--border);
  }
  .chat-header {
    height: 46px; flex: 0 0 46px; display: flex; align-items: center; padding: 0 12px;
    border-bottom: 1px solid var(--border);
  }
  .chat-body { flex: 1 1 auto; min-height: 0; }
  [data-side-panel-open] {
    display: flex; flex: 0 0 auto; width: 540px; height: 100%; min-width: 0;
  }
  [data-side-panel-focus-scope="true"] {
    display: flex; flex-direction: column; width: 100%; height: 100%; min-width: 0;
    background: var(--background);
  }
  [data-side-panel-strip="true"] {
    display: flex; align-items: center; justify-content: flex-start; gap: 6px;
    height: 46px; min-height: 46px; flex: 0 0 46px; padding: 4px 188px 0 8px;
    border-bottom: 1px solid var(--border); background: var(--shell-canvas);
  }
  [data-side-panel-body="true"] {
    position: relative; flex: 1 1 auto; min-height: 0; min-width: 0;
    display: flex; flex-direction: column; overflow: hidden; background: var(--background);
  }
  [data-testid="side-panel-new-tab-view"] {
    flex: 1 1 auto; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
    color: #9ca3af; font-size: 13px;
  }
  .top-right-shell {
    position: fixed; top: 0; right: 0; height: 46px; z-index: 90;
    display: flex; align-items: center; gap: 2px; padding: 0 6px;
    background: var(--shell-canvas);
  }
  .aux-btn-wrap, [data-testid="window-controls-reserve"], [data-testid="custom-window-controls"] {
    display: inline-flex; align-items: center; gap: 2px; height: 46px;
    background: var(--shell-canvas);
  }
  .tr-btn {
    width: 32px; height: 32px; border: 0; border-radius: 6px;
    background: var(--shell-canvas); color: #d4d4d8; cursor: pointer;
  }
</style>
</head>
<body>
  <div class="agy-sheet" data-side-panel-maximized="false">
    <div data-testid="aux-pane-split">
      <main class="chat-pane" data-testid="conversation-view" data-cascade-id="${cid}">
        <div class="chat-header" id="main-chat-header">主会话顶栏</div>
        <div class="chat-body"></div>
      </main>
      <aside id="host-side-panel" data-side-panel-open="true">
        <div id="host-side-scope" data-side-panel-focus-scope="true">
          <div id="host-side-strip" data-side-panel-strip="true" data-active-tab-id="newTab__empty">
            <button id="host-plus-btn" type="button" data-testid="side-panel-new-tab-button" aria-label="New tab">+</button>
          </div>
          <div id="host-side-body" data-side-panel-body="true">
            <div data-testid="side-panel-new-tab-view">
              <button type="button" data-testid="new-tab-card-browser">Browser</button>
              <button type="button" data-testid="new-tab-card-terminal">Terminal</button>
            </div>
          </div>
        </div>
      </aside>
    </div>
    <div class="top-right-shell">
      <div class="aux-btn-wrap">
        <button class="tr-btn" type="button" data-testid="toggle-maximize-pane" aria-label="Maximize">⛶</button>
        <button class="tr-btn" type="button" data-testid="toggle-aux-sidebar" aria-label="Toggle">◧</button>
      </div>
      <div data-testid="window-controls-reserve">
        <div data-testid="custom-window-controls">
          <button class="tr-btn" type="button" aria-label="Minimize">—</button>
          <button class="tr-btn" type="button" aria-label="Maximize Window">□</button>
          <button class="tr-btn" type="button" aria-label="Close">×</button>
        </div>
      </div>
    </div>
  </div>
  <script>
    try { window.history.replaceState({}, '', '/c/${cid}'); } catch { }
    try {
      localStorage.setItem('ag_dock_position', 'aux');
      localStorage.setItem('ag_display_mode', 'full');
      localStorage.setItem('ag_aux_coexist_mode', 'tab');
      localStorage.setItem('ag_aux_order', 'plugin-first');
    } catch { }
    const nowMs = Date.now();
    window.__persistedSettings = {
      ok: true,
      dockPosition: 'aux',
      panelDockMode: 'aux',
      displayMode: 'full',
      auxCoexistMode: 'tab',
      auxOrder: 'plugin-first',
      uiPreferences: {
        panelLanguage: 'zh-CN',
        themeMode: 'dark',
        dockPosition: 'aux',
        panelDockMode: 'aux',
        displayMode: 'full',
        auxCoexistMode: 'tab',
        auxOrder: 'plugin-first'
      }
    };
    window.__switchHostBodyToWcvBrowserShell = () => {
      const strip = document.getElementById('host-side-strip');
      const body = document.getElementById('host-side-body');
      strip.setAttribute('data-active-tab-id', 'browser-wcv-1');
      body.innerHTML = '<div data-testid="wcv-browser-host-placeholder" style="flex:1;width:100%;height:100%;"></div>';
    };
    window.contextMeterAPI = {
      getRuntimeInfo: async () => ({ ok: true, backendVersion: '${require('../package.json').version}', backendSource: 'electron-ipc', hostSupportsRestart: true }),
      getSettings: async () => JSON.parse(JSON.stringify(window.__persistedSettings)),
      saveSettings: async (patch) => {
        if (patch && typeof patch === 'object') {
          Object.assign(window.__persistedSettings, patch);
          if (patch.uiPreferences) Object.assign(window.__persistedSettings.uiPreferences, patch.uiPreferences);
        }
        return { ok: true, uiPreferences: window.__persistedSettings.uiPreferences };
      },
      scan: async () => ({
        ok: true,
        data: {
          found: true,
          cascadeId: '${cid}',
          title: '2.40.0 Tri-Pane Split Regression',
          model: 'gemini-4-neon-high',
          contextUsed: 128400,
          contextLimit: 1000000,
          inputTokens: 128400,
          outputTokens: 6200,
          cacheReadTokens: 110000,
          turns: 2,
          steps: 6
        }
      }),
      getSessionTimeline: async () => ({
        ok: true,
        data: {
          cascadeId: '${cid}',
          revision: 1,
          turns: [{
            turnKey: 'turn-1',
            turnIndex: 1,
            preview: '验证 2.40.0 并排三栏与顶栏齐平',
            calls: [{
              callId: 'c1',
              stepIndex: 1,
              status: 'completed',
              timestamp: nowMs - 10000,
              durationMs: 1200,
              ttftMs: 420,
              model: 'gemini-4-neon-high',
              inputTokens: 48000,
              outputTokens: 1200,
              cacheReadTokens: 40000,
              estimatedCostUsd: 0.02
            }]
          }]
        }
      }),
      getUsage: async () => ({ ok: true, data: { totalCalls: 1, totalInput: 48000, totalOutput: 1200, totalCostUsd: 0.02 } }),
      getQuotaStatus: async () => ({ ok: true, pools: [], accounts: [] })
    };
  </script>
  <script src="/meter-core.js"></script>
  <script src="/meter-renderer.js"></script>
</body>
</html>`;
}

test('Antigravity 2.40.0 并排三栏完整功能回归：newTab__empty/WcvBrowser 展开、互换、46px 齐平、右上角零色差与 540px 带重置单行预设栏',
  { timeout: 60000 },
  async (t) => {
    const chromePath = findBrowserExecutable();
    if (!chromePath) {
      t.skip('未检测到本机 Chrome/Edge，跳过真实浏览器测试');
      return;
    }

    const html = buildMock240TriPaneHtml();
    const server = http.createServer((req, res) => {
      if (req.url === '/meter-core.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
        res.end(CORE_CODE);
        return;
      }
      if (req.url === '/meter-renderer.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
        res.end(RENDERER_CODE);
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-240-tripane-'));
    const chromeEnv240 = { ...process.env };
    if (process.platform === 'win32' && process.env.HOMEDRIVE && process.env.HOMEPATH) {
      const sysHome = `${process.env.HOMEDRIVE}${process.env.HOMEPATH}`;
      chromeEnv240.USERPROFILE = sysHome;
      chromeEnv240.HOME = sysHome;
    }

    const child = spawn(chromePath, [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-debugging-port=0',
      '--window-size=1706,960',
      `--user-data-dir=${userDataDir}`,
      `http://127.0.0.1:${port}/`
    ], { stdio: ['ignore', 'pipe', 'pipe'], env: chromeEnv240 });

    let cdp = null;
    t.after(async () => {
      try { cdp?.close(); } catch { }
      try { child.stdout?.destroy?.(); } catch { }
      try { child.stderr?.destroy?.(); } catch { }
      try { child.kill('SIGKILL'); } catch { }
      try { server.closeAllConnections?.(); } catch { }
      await new Promise((r) => server.close(r));
      try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
    });

    const wsUrl = await new Promise((resolve, reject) => {
      let buf = '';
      const timer = setTimeout(() => reject(new Error('等待 Chrome DevTools 端口超时')), 15000);
      const onData = (chunk) => {
        buf += String(chunk);
        const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) {
          clearTimeout(timer);
          resolve(m[1]);
        }
      };
      child.stderr.on('data', onData);
      child.stdout.on('data', onData);
      child.once('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`Chrome 提前退出: ${code}`));
      });
    });

    const dbgPort = new URL(wsUrl).port;
    let pageWs = null;
    for (let i = 0; i < 40; i++) {
      const list = await fetch(`http://127.0.0.1:${dbgPort}/json/list`).then((r) => r.json());
      const page = list.find((item) => item.type === 'page' && item.webSocketDebuggerUrl);
      if (page) {
        pageWs = page.webSocketDebuggerUrl;
        break;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(pageWs, '必须成功连接到 Headless Chromium 页面');

    cdp = new CdpClient(pageWs);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1706, height: 960, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/` });

    const readyDeadline = Date.now() + 15000;
    let ready = false;
    while (Date.now() < readyDeadline) {
      try {
        ready = await cdp.evaluate(`(() => {
          const host = document.getElementById('ag-context-meter');
          const sr = host && host.shadowRoot;
          const bar = sr && sr.getElementById('dock-aux-context-bar');
          const splitBtn = sr && sr.getElementById('ag-aux-qs-mode-split');
          const pbar = sr && sr.getElementById('fsp-pbar');
          return Boolean(host && bar && splitBtn && pbar && pbar.querySelectorAll('.fsp-pbtn').length >= 4);
        })()`);
        if (ready) break;
      } catch (err) {
        if (!/Execution context was destroyed|Cannot find context/i.test(String(err?.message || err))) {
          throw err;
        }
      }
      await new Promise((r) => setTimeout(r, 80));
    }
    assert.equal(ready, true, '2.40.0 Mock 页面内插件必须初始化完成');

    // 1. 常规单栏宽度 540px 下：点击定制并修改状态使预设栏出现 [重置] 按钮，验证 [定制 12/12] 与 [?] 稳居同一行 (<=36px)
    const tab540 = await cdp.evaluate(`(async () => {
      const host = document.getElementById('ag-context-meter');
      const sr = host.shadowRoot;
      const pbar = sr.getElementById('fsp-pbar');
      // 触发预设修改态：打开定制并取消勾选一张卡片，使 [重置] 与修改圆点同时渲染
      const cbtn = pbar.querySelector('[data-fsp-act="opencust"]');
      if (cbtn) cbtn.click();
      await new Promise((r) => setTimeout(r, 80));
      const firstToggle = sr.querySelector('#fsp-custpop button[data-fsp-ctog]');
      if (firstToggle) firstToggle.click();
      await new Promise((r) => setTimeout(r, 80));
      if (cbtn) cbtn.click();
      await new Promise((r) => setTimeout(r, 120));
      const pRect = pbar.getBoundingClientRect();
      const resetBtn = pbar.querySelector('[data-fsp-act="resetpreset"]');
      const customBtn = pbar.querySelector('[data-fsp-act="opencust"]');
      const guideBtn = pbar.querySelector('[data-fsp-act="toggleguide"]');
      const sheetBg = getComputedStyle(document.querySelector('.agy-sheet')).backgroundColor;
      const reserveBg = getComputedStyle(document.querySelector('[data-testid="window-controls-reserve"]')).backgroundColor;
      const maxBtnBg = getComputedStyle(document.querySelector('[data-testid="toggle-maximize-pane"]')).backgroundColor;
      return {
        panelW: Math.round(sr.getElementById('panel').getBoundingClientRect().width),
        pbarHeight: Math.round(pRect.height),
        hasResetBtn: Boolean(resetBtn),
        sameRow: Boolean(resetBtn && customBtn && guideBtn && Math.abs(customBtn.getBoundingClientRect().top - resetBtn.getBoundingClientRect().top) <= 2 && Math.abs(guideBtn.getBoundingClientRect().top - resetBtn.getBoundingClientRect().top) <= 2),
        sheetBg,
        reserveBg,
        maxBtnBg
      };
    })()`);
    assert.equal(tab540.hasResetBtn, true, '修改预设后必须显示 [重置] 按钮');
    assert.ok(tab540.pbarHeight <= 36 && tab540.sameRow, `540px 单栏带 [重置] 按钮时预设栏必须稳居单行不掉行: ${JSON.stringify(tab540)}`);
    assert.equal(tab540.sheetBg, 'rgb(24, 24, 24)', '辅助栏开启时 .agy-sheet 必须统一为主会话底色 rgb(24, 24, 24)');
    assert.equal(tab540.reserveBg, 'rgba(0, 0, 0, 0)', '右上角 window-controls-reserve 常态背景必须完全透明');
    assert.equal(tab540.maxBtnBg, 'rgba(0, 0, 0, 0)', '右上角最大化按钮常态背景必须完全透明');

    // 2. 点击 [◫ 并排]：即使宿主是 2.40.0 newTab__empty + side-panel-new-tab-view（零 webview/iframe），也必须展开真三栏并排！
    const splitPluginFirst = await cdp.evaluate(`(async () => {
      const host = document.getElementById('ag-context-meter');
      const sr = host.shadowRoot;
      sr.getElementById('ag-aux-qs-mode-split').click();
      await new Promise((r) => setTimeout(r, 220));
      const scope = document.getElementById('host-side-scope');
      const strip = document.getElementById('host-side-strip');
      const body = document.getElementById('host-side-body');
      const plusBtn = document.getElementById('host-plus-btn');
      const bar = sr.getElementById('dock-aux-context-bar');
      const swapBtn = sr.getElementById('ag-aux-qs-swap');
      const innerResizer = sr.getElementById('dock-aux-inner-resizer');
      const mainHdr = document.getElementById('main-chat-header');
      return {
        tripaneAttr: host.getAttribute('data-aux-tripane'),
        gridModeAttr: scope.getAttribute('data-ag-aux-grid-mode'),
        splitSingleAttr: scope.getAttribute('data-ag-aux-split-single'),
        topAlignedAttr: bar.getAttribute('data-aux-top-aligned'),
        swapHidden: Boolean(swapBtn.hidden),
        swapDisabled: Boolean(swapBtn.disabled),
        innerResizerHidden: Boolean(innerResizer.hidden),
        stripDisplay: getComputedStyle(strip).display,
        bodyDisplay: getComputedStyle(body).display,
        plusVisible: plusBtn.getBoundingClientRect().width > 0 && plusBtn.getBoundingClientRect().height > 0,
        hostRect: host.getBoundingClientRect().toJSON(),
        stripRect: strip.getBoundingClientRect().toJSON(),
        bodyRect: body.getBoundingClientRect().toJSON(),
        barRect: bar.getBoundingClientRect().toJSON(),
        barHeaderWrap: bar.getAttribute('data-header-wrap'),
        barCompactVer: bar.getAttribute('data-compact-ver'),
        barPadRightComputed: getComputedStyle(bar).paddingRight,
        qsRect: bar.querySelector('.ag-aux-qs-bar')?.getBoundingClientRect().toJSON() || null,
        acRect: bar.querySelector('.panel-header-actions')?.getBoundingClientRect().toJSON() || null,
        mainHdrRect: mainHdr.getBoundingClientRect().toJSON(),
        barInlinePaddingRight: bar.style.paddingRight || ''
      };
    })()`);
    assert.equal(splitPluginFirst.tripaneAttr, 'true', `2.40.0 点击并排必须进入真三栏: ${JSON.stringify(splitPluginFirst)}`);
    assert.equal(splitPluginFirst.gridModeAttr, 'true', '2.40.0 strip+body 并排必须启用 Grid 双行宿主列');
    assert.equal(splitPluginFirst.splitSingleAttr, null, '三栏并排严禁挂 data-ag-aux-split-single 隐藏宿主标签栏');
    assert.equal(splitPluginFirst.topAlignedAttr, 'true', '三栏并排下插件顶栏必须启用 data-aux-top-aligned="true"');
    assert.equal(splitPluginFirst.swapHidden, false, '三栏并排下 [⇄ 互换] 按钮必须可见');
    assert.equal(splitPluginFirst.swapDisabled, false, '三栏并排下 [⇄ 互换] 按钮必须可用');
    assert.equal(splitPluginFirst.innerResizerHidden, false, '三栏并排下内部分隔拖拽线必须可见');
    assert.notEqual(splitPluginFirst.stripDisplay, 'none', '三栏并排下宿主原生标签栏必须可见');
    assert.notEqual(splitPluginFirst.bodyDisplay, 'none', '三栏并排下宿主 side-panel-new-tab-view 启动器主体必须可见');
    assert.equal(splitPluginFirst.plusVisible, true, '宿主列 + 新建标签按钮必须可见可点');
    assert.ok(splitPluginFirst.bodyRect.width >= 300, `宿主列宽度必须 >= 300px，实际=${splitPluginFirst.bodyRect.width}`);
    assert.ok(splitPluginFirst.hostRect.width >= 280, `插件列宽度必须 >= 280px，实际=${splitPluginFirst.hostRect.width}`);
    assert.ok(splitPluginFirst.hostRect.right <= splitPluginFirst.bodyRect.left + 2, 'plugin-first 下插件列必须在中间、宿主列在右侧');
    assert.equal(Math.round(splitPluginFirst.barRect.top), 0, '插件顶栏必须从 y=0 起始');
    assert.equal(Math.round(splitPluginFirst.barRect.height), 46, `插件顶栏高度必须为 46px 与主会话顶栏齐平: ${JSON.stringify({ hostW: splitPluginFirst.hostRect.width, barRect: splitPluginFirst.barRect, wrap: splitPluginFirst.barHeaderWrap, compactVer: splitPluginFirst.barCompactVer, padR: splitPluginFirst.barPadRightComputed, qsW: splitPluginFirst.qsRect?.width, acW: splitPluginFirst.acRect?.width })}`);
    assert.equal(Math.round(splitPluginFirst.stripRect.top), 0, '宿主标签栏必须从 y=0 起始');
    assert.equal(Math.round(splitPluginFirst.stripRect.height), 46, '宿主标签栏高度必须为 46px 与左侧齐平');
    assert.equal(splitPluginFirst.barInlinePaddingRight, '', 'plugin-first 插件列在中间时顶栏不得浪费右上角避让内边距');

    // 3. 点击 [⇄ 互换] 切到 browser-first：左会话 | 中宿主 | 右插件，且插件列靠最右时自动避让右上角 [⛶ ◧] [— □ ×] 零重叠
    const splitBrowserFirst = await cdp.evaluate(`(async () => {
      const host = document.getElementById('ag-context-meter');
      const sr = host.shadowRoot;
      sr.getElementById('ag-aux-qs-swap').click();
      await new Promise((r) => setTimeout(r, 220));
      const body = document.getElementById('host-side-body');
      const bar = sr.getElementById('dock-aux-context-bar');
      const outerLeft = document.querySelector('[data-ag-ws-splitter="outer-left"]');
      const maxBtn = document.querySelector('[data-testid="toggle-maximize-pane"]');
      const maxBtnRect = maxBtn.getBoundingClientRect();
      const visibleBtns = Array.from(bar.querySelectorAll('button')).filter((b) => {
        if (b.hidden) return false;
        const cs = getComputedStyle(b);
        const r = b.getBoundingClientRect();
        return cs.display !== 'none' && r.width > 0 && r.height > 0;
      });
      const topRowOverlap = visibleBtns.some((b) => {
        const r = b.getBoundingClientRect();
        const vOv = Math.min(r.bottom, maxBtnRect.bottom) - Math.max(r.top, maxBtnRect.top);
        return vOv > 2 && r.right > maxBtnRect.left;
      });
      return {
        orderAttr: host.getAttribute('data-aux-order'),
        outerLeftPresent: Boolean(outerLeft),
        hostRect: host.getBoundingClientRect().toJSON(),
        bodyRect: body.getBoundingClientRect().toJSON(),
        barPaddingRightPx: parseFloat(getComputedStyle(bar).paddingRight) || 0,
        topRowOverlap
      };
    })()`);
    assert.equal(splitBrowserFirst.orderAttr, 'browser-first', '点击 [⇄ 互换] 后必须切换到 browser-first');
    assert.equal(splitBrowserFirst.outerLeftPresent, true, 'browser-first 下必须挂载外左分隔线');
    assert.ok(splitBrowserFirst.bodyRect.right <= splitBrowserFirst.hostRect.left + 2, 'browser-first 下宿主列必须在中间、插件列在最右侧');
    assert.ok(splitBrowserFirst.barPaddingRightPx >= 140, `插件列靠最右时顶栏必须自动留出右上角避让 paddingRight，实际=${splitBrowserFirst.barPaddingRightPx}`);
    assert.equal(splitBrowserFirst.topRowOverlap, false, 'browser-first 下插件顶栏按钮严禁与右上角 [⛶ ◧] [— □ ×] 发生任何重叠');

    // 4. 模拟宿主切到 Electron WcvBrowser（DOM 无 webview/iframe 标签的空壳占位），再点 [⇄ 互换] 回到 plugin-first，依然稳稳三栏共存且无多余 paddingRight
    const afterWcvAndSwapBack = await cdp.evaluate(`(async () => {
      window.__switchHostBodyToWcvBrowserShell();
      const host = document.getElementById('ag-context-meter');
      const sr = host.shadowRoot;
      sr.getElementById('ag-aux-qs-swap').click();
      await new Promise((r) => setTimeout(r, 220));
      const body = document.getElementById('host-side-body');
      const bar = sr.getElementById('dock-aux-context-bar');
      return {
        orderAttr: host.getAttribute('data-aux-order'),
        tripaneAttr: host.getAttribute('data-aux-tripane'),
        bodyDisplay: getComputedStyle(body).display,
        bodyWidth: Math.round(body.getBoundingClientRect().width),
        barInlinePaddingRight: bar.style.paddingRight || ''
      };
    })()`);
    assert.equal(afterWcvAndSwapBack.orderAttr, 'plugin-first', '再次点击 [⇄ 互换] 必须切回 plugin-first');
    assert.equal(afterWcvAndSwapBack.tripaneAttr, 'true', 'WcvBrowser 无 webview/iframe 宿主下必须持续保持三栏并排');
    assert.notEqual(afterWcvAndSwapBack.bodyDisplay, 'none', 'WcvBrowser 宿主主体必须保持可见');
    assert.ok(afterWcvAndSwapBack.bodyWidth >= 300, `WcvBrowser 宿主列宽度必须 >= 300px，实际=${afterWcvAndSwapBack.bodyWidth}`);
    assert.equal(afterWcvAndSwapBack.barInlinePaddingRight, '', '切回 plugin-first 后顶栏避让内边距必须即时清零');

    assert.deepEqual(cdp.exceptions, [], `2.40.0 并排三栏回归全程不得抛出异常: ${JSON.stringify(cdp.exceptions)}`);
  }
);
