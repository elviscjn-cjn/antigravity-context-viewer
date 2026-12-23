'use strict';

/**
 * Issue #491 端到端回归测试（真 Chromium）：
 * 1. 当左侧栏独立页样式表 (#ag-sidebar-insights-host-style) 已注入且处于正常会话时，
 *    点击四视角导航浮条的「完整工作台」(data-om-tab="studio") 后：
 *    - html[data-om-fullpage-active] 必须保持 "false"；
 *    - 宿主顶部会话名称栏 ([class*="@container/titlebar"]) 与工具区保持 visibility: visible 且可点击；
 *    - 四视角导航浮条 (#ag-om-session-tabs-root / #ag-om-session-tabs) 保持可见且位于工作台上方；
 *    - 完整工作台面板 (#ag-context-meter[data-dock="page"] / #panel) 正常显示，80% 悬浮圆球保持隐藏；
 * 2. 点击四视角浮条的「对话」(data-om-tab="chat") 可正常退出完整工作台返回对话（无软锁）；
 * 3. 在完整工作台打开状态下，点击左侧栏「上下文汇总」(#ag-sidebar-insights-btn) 进入真正独立页时：
 *    - html[data-om-fullpage-active] 变为 "true"；
 *    - Shadow DOM 内部规则同步彻底隐退 #ag-context-meter 与 #panel（display: none / visibility: hidden / 高度 0），
 *      不再因 Shadow DOM !important 反转规则盖住独立页 (#ag-context-insights-page)；
 *    - 宿主顶部会话标题栏与四视角浮条按独立页隔离规范正确隐藏；
 * 4. 关闭独立页回到会话后，顶栏与四视角浮条完整恢复。
 */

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
    try { if (fs.existsSync(p)) return p; } catch { }
  }
  return null;
}

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.id = 0;
    this.pending = new Map();
  }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 20000);
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(t); resolve(v); },
        reject: (e) => { clearTimeout(t); reject(e); }
      });
    });
  }
  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (res?.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description || 'eval failed');
    return res?.result?.value;
  }
  close() { try { this.ws?.close(); } catch { } }
}

test('Issue #491：完整工作台保留会话顶栏与四视角浮条，且切入真正独立页时彻底隐退不遮挡', { timeout: 60000 }, async (t) => {
  const browserExe = findBrowserExecutable();
  if (!browserExe) {
    t.skip('No local Chromium/Chrome/Edge executable found');
    return;
  }

  const coreCode = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-core.js'), 'utf8');
  const bundleCode = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-renderer.js'), 'utf8');
  const html = `<!doctype html>
<html class="dark" data-theme="dark" data-ag-cs-home="studio">
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 0; width: 1280px; height: 800px; overflow: hidden; background: #1e1f24; color: #ececef; font-family: sans-serif; }
  .agy-shell { display: flex; width: 1280px; height: 800px; }
  aside { width: 220px; height: 100%; background: #18191e; border-right: 1px solid #2b2d34; padding: 12px; box-sizing: border-box; display: flex; flex-direction: column; gap: 6px; }
  .nav-group { display: flex; flex-direction: column; gap: 4px; }
  .nav-btn { height: 30px; text-align: left; background: transparent; color: #d4d4dc; border: 0; border-radius: 6px; padding: 0 8px; cursor: pointer; }
  .main-col { flex: 1; display: flex; flex-direction: column; position: relative; min-width: 0; }
  .titlebar { height: 42px; display: flex; align-items: center; justify-content: space-between; padding: 0 16px; border-bottom: 1px solid #2b2d34; box-sizing: border-box; background: #22242a; }
  [data-testid="conversation-view"] { flex: 1; position: relative; overflow: auto; }
  #conv-messages { padding: 16px; }
</style>
</head>
<body>
  <div class="agy-shell">
    <aside data-testid="left-sidebar">
      <nav role="navigation" class="nav-group">
        <button data-testid="new-conversation-button" class="nav-btn" id="btn-new-conv">新建会话</button>
        <button data-testid="plugins-button" class="nav-btn" id="btn-plugins">自定义扩展</button>
      </nav>
      <div class="left-nav-item active" data-session-id="sess-491" id="nav-sess-491">测试会话 491</div>
    </aside>
    <div class="main-col" id="main-col">
      <div class="titlebar @container/titlebar" data-testid="conversation-header" id="conv-header">
        <span data-testid="breadcrumb-segment">antigravity-context-viewer / 测试会话 491</span>
        <div data-testid="pane-titlebar-toolbar"><button type="button" id="btn-open-ide">打开 IDE</button></div>
      </div>
      <div data-testid="conversation-view" data-focused="true" data-cascade-id="sess-491" id="conv-view">
        <div id="conv-messages" data-testid="autoscroll-viewport">会话消息正文</div>
      </div>
    </div>
  </div>
  <script>
    window.__APP_CONFIG__ = { csrfToken: 'issue491-test' };
    window.__AGContextMeterSettings = {
      sessionFourViewsEnabled: true,
      uiPreferences: { displayMode: 'full', panelDockMode: 'popover', sessionFourViewsEnabled: true }
    };
    window.contextMeterAPI = {
      getRuntimeInfo: async () => ({ ok: true, backendVersion: '1.1.3', backendSource: 'electron-ipc' }),
      getSettings: async () => window.__AGContextMeterSettings,
      saveSettings: async () => ({ ok: true }),
      scan: async () => ({ ok: true, data: { found: true, route: 'sess-491', usedTokens: 24000, contextLimit: 200000 } }),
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

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cm-491-'));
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
  ], { stdio: ['ignore', 'ignore', 'pipe'], env: chromeEnv, windowsHide: true });

  let cdp = null;
  t.after(async () => {
    try { cdp?.close(); } catch { }
    try { proc.kill(); } catch { }
    try { srv.close(); } catch { }
    await new Promise((r) => setTimeout(r, 150));
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  });

  const wsEndpoint = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('DevToolsActivePort timeout')), 10000);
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
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/` });

  // 等待独立页隔离样式表 (#ag-sidebar-insights-host-style)、左侧栏入口按钮和四视角浮条全部挂载就绪
  const ready = await cdp.evaluate(`new Promise((resolve) => {
    const start = Date.now();
    const poll = () => {
      if (window.__AGContextMeter) {
        try { window.__AGContextMeter.setDisplayMode?.('full', { persist: false }); } catch {}
        try { window.__AGContextMeter.setSessionFourViewsEnabled?.(true, { persist: false }); } catch {}
      }
      const tabs = document.getElementById('ag-om-session-tabs');
      const styleEl = document.getElementById('ag-sidebar-insights-host-style');
      const sidebarBtn = document.getElementById('ag-sidebar-insights-btn');
      if (tabs && tabs.getBoundingClientRect().width > 100 && styleEl && sidebarBtn) {
        return resolve({ ok: true });
      }
      if (Date.now() - start > 10000) {
        return resolve({
          ok: false,
          hasTabs: Boolean(tabs),
          hasStyle: Boolean(styleEl),
          hasSidebarBtn: Boolean(sidebarBtn)
        });
      }
      setTimeout(poll, 100);
    };
    poll();
  })`);
  assert.equal(ready.ok, true, `前置挂载未就绪: ${JSON.stringify(ready)}`);

  const snap = async () => cdp.evaluate(`(() => {
    const tb = document.querySelector('[class*="@container/titlebar"]');
    const tbToolbar = document.querySelector('[data-testid="pane-titlebar-toolbar"]');
    const tabsRoot = document.getElementById('ag-om-session-tabs-root');
    const tabs = document.getElementById('ag-om-session-tabs');
    const host = document.getElementById('ag-context-meter');
    const panel = host?.shadowRoot?.getElementById('panel');
    const radialHost = document.getElementById('ag-context-meter-radial-host');
    const orb = radialHost?.shadowRoot?.getElementById('ctx-radial-orb')
      || host?.shadowRoot?.getElementById('ctx-radial-orb');
    const insPage = document.getElementById('ag-context-insights-page');
    return {
      fullpageAttr: document.documentElement.getAttribute('data-om-fullpage-active'),
      tbVis: tb ? getComputedStyle(tb).visibility : null,
      tbPE: tb ? getComputedStyle(tb).pointerEvents : null,
      tbRect: tb ? tb.getBoundingClientRect().toJSON() : null,
      tbToolbarVis: tbToolbar ? getComputedStyle(tbToolbar).visibility : null,
      tabsRootDisp: tabsRoot ? getComputedStyle(tabsRoot).display : null,
      tabsRootVis: tabsRoot ? getComputedStyle(tabsRoot).visibility : null,
      tabsDisp: tabs ? getComputedStyle(tabs).display : null,
      tabsVis: tabs ? getComputedStyle(tabs).visibility : null,
      tabsRect: tabs ? tabs.getBoundingClientRect().toJSON() : null,
      hostDock: host?.getAttribute('data-dock'),
      hostStudio: host?.getAttribute('data-session-studio-active'),
      hostDisp: host ? getComputedStyle(host).display : null,
      hostVis: host ? getComputedStyle(host).visibility : null,
      hostRect: host ? host.getBoundingClientRect().toJSON() : null,
      panelHidden: panel ? Boolean(panel.hidden) : null,
      panelDisp: panel ? getComputedStyle(panel).display : null,
      panelVis: panel ? getComputedStyle(panel).visibility : null,
      panelRect: panel ? panel.getBoundingClientRect().toJSON() : null,
      orbHidden: orb ? Boolean(orb.hidden) : null,
      insPageVisible: Boolean(insPage && !insPage.hidden && getComputedStyle(insPage).display !== 'none')
    };
  })()`);

  // 1. 点击四视角「完整工作台」
  await cdp.evaluate(`document.querySelector('#ag-om-session-tabs .om-st-tab[data-om-tab="studio"]').click()`);
  await new Promise((r) => setTimeout(r, 450));
  const inStudio = await snap();

  assert.equal(inStudio.hostDock, 'page', '进入完整工作台后宿主应处于 page 停靠态');
  assert.equal(inStudio.hostStudio, 'true', '进入完整工作台后应标记 data-session-studio-active=true');
  assert.equal(inStudio.fullpageAttr, 'false', '进入完整工作台时 html[data-om-fullpage-active] 必须保持 false');
  assert.equal(inStudio.tbVis, 'visible', '顶部会话名称栏必须保持 visibility: visible');
  assert.notEqual(inStudio.tbPE, 'none', '顶部会话名称栏不得被禁用点击');
  assert.equal(inStudio.tbToolbarVis, 'visible', '顶部标题栏工具区必须保持 visibility: visible');
  assert.notEqual(inStudio.tabsRootDisp, 'none', '四视角浮条根容器不得被 display: none 隐藏');
  assert.equal(inStudio.tabsRootVis, 'visible', '四视角浮条根容器必须保持 visibility: visible');
  assert.equal(inStudio.tabsVis, 'visible', '四视角浮条自身必须保持 visibility: visible');
  assert.ok(inStudio.tabsRect && inStudio.tabsRect.width > 120 && inStudio.tabsRect.height >= 28, '四视角浮条必须具有真实可见尺寸');
  assert.ok(inStudio.hostRect && inStudio.hostRect.top >= inStudio.tabsRect.bottom - 2, '完整工作台应位于四视角浮条下方，不遮盖浮条');
  assert.equal(inStudio.hostDisp, 'flex');
  assert.equal(inStudio.hostVis, 'visible');
  assert.equal(inStudio.panelHidden, false);
  assert.equal(inStudio.panelVis, 'visible');
  assert.ok(inStudio.panelRect && inStudio.panelRect.height > 200, '完整工作台面板必须可见');
  assert.equal(inStudio.orbHidden, true, '完整工作台打开时 80% 悬浮圆球仍须保持隐藏');

  // 2. 点击四视角浮条「对话」切回，确认不再软锁
  await cdp.evaluate(`document.querySelector('#ag-om-session-tabs .om-st-tab[data-om-tab="chat"]').click()`);
  await new Promise((r) => setTimeout(r, 350));
  const backChat = await snap();
  assert.notEqual(backChat.hostStudio, 'true', '点击四视角「对话」后应正常退出完整工作台');
  assert.equal(backChat.tbVis, 'visible');
  assert.equal(backChat.tabsVis, 'visible');

  // 3. 再次进入完整工作台，然后点击左侧栏「上下文汇总」切入真正独立页：
  //    验证完整工作台被 Shadow DOM 规则彻底隐退，不再盖住独立页
  await cdp.evaluate(`document.querySelector('#ag-om-session-tabs .om-st-tab[data-om-tab="studio"]').click()`);
  await new Promise((r) => setTimeout(r, 350));
  await cdp.evaluate(`document.getElementById('ag-sidebar-insights-btn').click()`);
  await new Promise((r) => setTimeout(r, 450));
  const inStandalone = await snap();

  assert.equal(inStandalone.fullpageAttr, 'true', '切入真正独立页后 html[data-om-fullpage-active] 必须为 true');
  assert.equal(inStandalone.insPageVisible, true, '独立页 #ag-context-insights-page 必须可见');
  assert.equal(inStandalone.hostDisp, 'none', '真正独立页激活时 Shadow DOM 内部必须彻底隐藏 #ag-context-meter');
  assert.equal(inStandalone.hostVis, 'hidden', '真正独立页激活时 #ag-context-meter 必须为 visibility: hidden');
  assert.equal(inStandalone.panelDisp, 'none', '真正独立页激活时工作台 #panel 不得穿透显示盖住独立页');
  assert.equal(inStandalone.hostRect.height, 0, '真正独立页激活时 #ag-context-meter 渲染高度必须为 0');
  assert.equal(inStandalone.tbVis, 'hidden', '真正独立页激活时旧会话标题栏仍应按规范隐藏');
  assert.equal(inStandalone.tabsRootDisp, 'none', '真正独立页激活时四视角浮条仍应按规范隐藏');
});
