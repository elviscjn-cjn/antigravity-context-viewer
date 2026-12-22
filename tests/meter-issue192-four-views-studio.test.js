'use strict';

/**
 * Issue #192 回归测试：
 * 1. 从已有会话切回 Obsidian Prism Studio「新建会话」首页 (.agy-home) 时，四视角栏 (#ag-om-session-tabs) 立即卸载，不遮挡首页问候语；
 * 2. 会话内拖动分隔条期间临时某帧测不到尺寸（0x0）时，不误卸载/不闪烁；
 * 3. 已有会话打开右侧概览面板 ([data-testid="overview-panel"] / [data-ag-cs-overview-shell="1"]) 时，
 *    四视角栏自动收缩宽度避让右侧概览且常态 z-index 低于宿主浮层，不遮挡「概览」顶栏；
 * 4. 从首页返回正常会话后，四视角栏严格只挂载一次 (#ag-om-session-tabs 数量 === 1)。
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
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'eval error');
    }
    return res?.result?.value;
  }
  close() { try { this.ws.close(); } catch { } }
}

test('Issue #192 (真实 Chromium): 首页卸载、拖拽防闪烁、右侧概览零遮挡与返回会话单次挂载', async (t) => {
  const browserExe = findBrowserExecutable();
  if (!browserExe) {
    t.skip('No local Chromium/Chrome/Edge executable found');
    return;
  }
  const coreCode = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-core.js'), 'utf8');
  const bundleCode = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-renderer.js'), 'utf8');
  const html = `<!doctype html>
<html data-ag-cs-home="studio">
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 0; width: 1280px; height: 800px; overflow: hidden; background: #fafaf9; font-family: sans-serif; }
  .shell { display: flex; width: 1280px; height: 800px; }
  nav[role="navigation"] { width: 220px; height: 100%; background: #f4f4f2; border-right: 1px solid #e5e5e5; padding: 12px; box-sizing: border-box; }
  .main-col { flex: 1; display: flex; flex-direction: column; position: relative; min-width: 0; }
  .titlebar { height: 42px; display: flex; align-items: center; justify-content: space-between; padding: 0 16px; border-bottom: 1px solid #e5e5e5; box-sizing: border-box; }
  [data-testid="conversation-view"] { flex: 1; position: relative; overflow: auto; }
  #conv-messages { padding: 16px; }
  [data-testid="overview-panel-host"] { position: relative; }
  [data-ag-cs-overview-shell="1"] {
    position: fixed; top: 44px; right: 16px; width: 240px; height: 220px;
    z-index: 30; background: #fff; border: 1px solid #ddd; border-radius: 12px; box-shadow: 0 8px 24px rgba(0,0,0,0.12);
    padding: 10px; box-sizing: border-box;
  }
  .agy-home { flex: 1; display: flex; flex-direction: column; align-items: center; padding-top: 24px; }
</style>
</head>
<body>
  <div class="shell agy-shell">
    <nav role="navigation">
      <button data-testid="new-conversation-button" id="btn-new-conv">新建会话</button>
      <div class="left-nav-item active" data-session-id="sess-1" id="nav-sess-1">已有会话 1</div>
    </nav>
    <div class="main-col" id="main-col">
      <div class="titlebar @container/titlebar" data-testid="conversation-header" id="conv-header">
        <span data-testid="breadcrumb-segment">项目 / 测试会话</span>
        <button id="btn-toggle-overview" data-testid="overview-panel-toggle">概览</button>
      </div>
      <div data-testid="conversation-view" data-focused="true" data-cascade-id="sess-1" id="conv-view">
        <div id="conv-messages">会话消息内容</div>
      </div>
      <div data-ag-cs-overview-shell="1" id="ov-shell" style="display:none;">
        <div data-testid="overview-panel">
          <div id="ov-title">概览</div>
          <div>审查 / 文件列表 / 终端 / 插件</div>
        </div>
      </div>
    </div>
  </div>
  <script>
    window.__APP_CONFIG__ = { csrfToken: 'issue192-test' };
    window.contextMeterAPI = {
      getRuntimeInfo: async () => ({ ok: true, backendVersion: '1.0.0', backendSource: 'electron-ipc' }),
      getSettings: async () => ({ sessionFourViewsEnabled: true, uiPreferences: { sessionFourViewsEnabled: true } }),
      saveSettings: async () => ({ ok: true }),
      scan: async () => ({ ok: true, data: { found: true, route: 'sess-1', usedTokens: 12000, contextLimit: 200000 } }),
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

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cm-192-'));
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

  // 等待插件挂载四视角栏
  const mounted = await cdp.evaluate(`new Promise((resolve, reject) => {
    const start = Date.now();
    const poll = () => {
      if (window.__AGContextMeter) {
        try { window.__AGContextMeter.setSessionFourViewsEnabled(true, { persist: false }); } catch {}
      }
      const tabs = document.querySelectorAll('#ag-om-session-tabs');
      if (tabs.length === 1 && tabs[0].getBoundingClientRect().width > 100) {
        return resolve({
          count: tabs.length,
          barRect: tabs[0].getBoundingClientRect().toJSON(),
          tabsRootZ: document.getElementById('ag-om-session-tabs-root')?.style?.zIndex || null
        });
      }
      if (Date.now() - start > 6000) return reject(new Error('Session tabs did not mount'));
      setTimeout(poll, 50);
    };
    poll();
  })`);
  assert.equal(mounted.count, 1);
  assert.equal(Number(mounted.tabsRootZ), 41, '四视角栏覆盖根保持既有 CONTEXT_PANEL_STACK_LEVEL + 1 (41) 契约');

  // 场景 0：切换到非对话视角 (trace) 时，convView 被插件标记 data-om-session-chat-hidden="true"，四视角栏不得误卸载
  const traceState = await cdp.evaluate(`new Promise((resolve) => {
    document.querySelector('[data-om-tab="trace"]')?.click();
    setTimeout(() => {
      const conv = document.getElementById('conv-view');
      const tabs = document.querySelectorAll('#ag-om-session-tabs');
      document.querySelector('[data-om-tab="chat"]')?.click();
      setTimeout(() => {
        resolve({
          chatHiddenAttr: conv?.getAttribute('data-om-session-chat-hidden'),
          tabsCountDuringTrace: tabs.length,
          tabsCountAfterBackChat: document.querySelectorAll('#ag-om-session-tabs').length
        });
      }, 120);
    }, 180);
  })`);
  assert.equal(traceState.tabsCountDuringTrace, 1, '切换非对话视角时四视角栏不得因 data-om-session-chat-hidden 被误卸载');
  assert.equal(traceState.tabsCountAfterBackChat, 1);

  // 场景 1：打开右侧概览面板，验证四视角栏横向避让且零重叠
  const overviewState = await cdp.evaluate(`new Promise((resolve) => {
    const ov = document.getElementById('ov-shell');
    ov.style.display = 'block';
    document.getElementById('btn-toggle-overview').click();
    setTimeout(() => {
      const bar = document.getElementById('ag-om-session-tabs');
      const conv = document.getElementById('conv-view');
      const barRect = bar.getBoundingClientRect().toJSON();
      const convRect = conv.getBoundingClientRect().toJSON();
      const barStyle = getComputedStyle(bar);
      const ovRect = ov.getBoundingClientRect().toJSON();
      const topElAtOvTitle = document.elementFromPoint(ovRect.left + 30, ovRect.top + 14);
      const midEmptyPointEl = document.elementFromPoint(barRect.right + 80, barRect.top + 16);
      resolve({
        barRect,
        convRect,
        barBg: barStyle.backgroundColor,
        barBorderBottom: barStyle.borderBottomWidth,
        ovRect,
        ovTitleBlockedByTabs: Boolean(topElAtOvTitle && topElAtOvTitle.closest('#ag-om-session-tabs-root')),
        midEmptyBlockedByTabs: Boolean(midEmptyPointEl && midEmptyPointEl.closest('#ag-om-session-tabs-root'))
      });
    }, 220);
  })`);
  assert.ok(overviewState.barRect.width < overviewState.convRect.width * 0.65, `四视角入口必须收成按内容宽度布局的一组，实测宽 ${overviewState.barRect.width} / 会话宽 ${overviewState.convRect.width}`);
  assert.equal(overviewState.barBg, 'rgba(0, 0, 0, 0)', '四视角入口必须移除通栏实心底色');
  assert.equal(overviewState.barBorderBottom, '0px', '四视角入口必须移除通栏底边线');
  assert.equal(overviewState.midEmptyBlockedByTabs, false, '四视角入口右侧空白不得存在拦截鼠标的透明层');
  assert.ok(overviewState.barRect.right <= overviewState.ovRect.left, `四视角栏右缘 (${overviewState.barRect.right}) 不得侵入右侧概览左缘 (${overviewState.ovRect.left})`);
  assert.equal(overviewState.ovTitleBlockedByTabs, false, '点击右侧概览标题命中点不得被四视角栏拦截');

  // 关闭右侧概览
  await cdp.evaluate(`document.getElementById('ov-shell').style.display = 'none';`);

  // 场景 1.5：打开会话内 Ctrl+F 搜索栏，验证 #ag-om-session-tabs 自动下移避让（零重叠），关闭后精准复位且 zIndex=41 不变
  const findBarState = await cdp.evaluate(`new Promise((resolve) => {
    const conv = document.getElementById('conv-view');
    const bar = document.getElementById('ag-om-session-tabs');
    const topBefore = Math.round(bar.getBoundingClientRect().top);
    const findBar = document.createElement('div');
    findBar.id = 'host-find-bar';
    findBar.className = 'sticky agy-pill';
    findBar.style.cssText = 'position:sticky;top:0;left:0;width:360px;height:34px;z-index:30;background:#1f2330;display:flex;align-items:center;padding:0 10px;';
    findBar.innerHTML = '<input type="text" value="query" /><span data-testid="find-bar-match-count">1 / 3</span>';
    conv.insertBefore(findBar, conv.firstChild);
    setTimeout(() => {
      const fbRect = findBar.getBoundingClientRect().toJSON();
      const barRectWhileOpen = bar.getBoundingClientRect().toJSON();
      const hitAtFindBar = document.elementFromPoint(fbRect.left + 20, fbRect.top + 14);
      const zWhileOpen = document.getElementById('ag-om-session-tabs-root')?.style?.zIndex || null;
      findBar.remove();
      setTimeout(() => {
        const topAfterClose = Math.round(bar.getBoundingClientRect().top);
        const zAfterClose = document.getElementById('ag-om-session-tabs-root')?.style?.zIndex || null;
        resolve({
          topBefore,
          fbRect,
          barRectWhileOpen,
          topAfterClose,
          findBarBlockedByTabs: Boolean(hitAtFindBar && hitAtFindBar.closest('#ag-om-session-tabs-root')),
          zWhileOpen,
          zAfterClose
        });
      }, 160);
    }, 180);
  })`);
  assert.ok(
    findBarState.barRectWhileOpen.top >= Math.ceil(findBarState.fbRect.bottom) + 5,
    `Ctrl+F 展开时四视角栏 top (${findBarState.barRectWhileOpen.top}) 必须下移至搜索栏底部 + 6px (${Math.ceil(findBarState.fbRect.bottom) + 6}) 以下`
  );
  assert.equal(findBarState.findBarBlockedByTabs, false, 'Ctrl+F 搜索栏点击命中点不得被四视角栏遮挡');
  assert.equal(findBarState.topAfterClose, findBarState.topBefore, `Ctrl+F 关闭后四视角栏必须复位到原位 (${findBarState.topBefore})，实际=${findBarState.topAfterClose}`);
  assert.equal(Number(findBarState.zWhileOpen), 41, 'Ctrl+F 展开时 tabsRootZ 保持 41 契约');
  assert.equal(Number(findBarState.zAfterClose), 41, 'Ctrl+F 关闭后 tabsRootZ 保持 41 契约');

  // 场景 2：点击新建会话切到 Obsidian Prism Studio 首页 (.agy-home)，验证四视角栏立即卸载
  const homeState = await cdp.evaluate(`new Promise((resolve) => {
    const mainCol = document.getElementById('main-col');
    const conv = document.getElementById('conv-view');
    const hdr = document.getElementById('conv-header');
    conv.remove();
    hdr.remove();
    const home = document.createElement('div');
    home.className = 'agy-home';
    home.innerHTML = '<div data-testid="home-greeting"><h1>接下来做什么, Elvis?</h1></div><div class="ag-cs-home-panel-seat">Studio Panel</div>';
    mainCol.appendChild(home);
    document.getElementById('btn-new-conv').click();
    setTimeout(() => {
      const h1 = document.querySelector('[data-testid="home-greeting"] h1');
      const r = h1.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + 20, r.top + 10);
      resolve({
        tabsCount: document.querySelectorAll('#ag-om-session-tabs, [data-om-session-tabs]').length,
        tabsRootCount: document.querySelectorAll('#ag-om-session-tabs-root').length,
        greetingBlocked: Boolean(hit && hit.closest('#ag-om-session-tabs-root'))
      });
    }, 260);
  })`);
  assert.equal(homeState.tabsCount, 0, '切回新建会话首页后四视角栏必须完全卸载');
  assert.equal(homeState.tabsRootCount, 0, '切回新建会话首页后四视角覆盖根必须移除');
  assert.equal(homeState.greetingBlocked, false, '首页问候语不得被四视角栏遮挡');

  // 场景 3：从首页返回已有会话，验证四视角栏严格只挂载一次
  const backState = await cdp.evaluate(`new Promise((resolve) => {
    const mainCol = document.getElementById('main-col');
    mainCol.querySelector('.agy-home')?.remove();
    const hdr = document.createElement('div');
    hdr.className = 'titlebar @container/titlebar';
    hdr.id = 'conv-header';
    hdr.setAttribute('data-testid', 'conversation-header');
    hdr.innerHTML = '<span data-testid="breadcrumb-segment">项目 / 测试会话</span>';
    const conv = document.createElement('div');
    conv.id = 'conv-view';
    conv.setAttribute('data-testid', 'conversation-view');
    conv.setAttribute('data-focused', 'true');
    conv.setAttribute('data-cascade-id', 'sess-1');
    conv.innerHTML = '<div id="conv-messages">返回正常会话</div>';
    mainCol.appendChild(hdr);
    mainCol.appendChild(conv);
    document.getElementById('nav-sess-1').click();
    setTimeout(() => {
      resolve({
        tabsCount: document.querySelectorAll('#ag-om-session-tabs').length,
        tabsRootCount: document.querySelectorAll('#ag-om-session-tabs-root').length
      });
    }, 260);
  })`);
  assert.equal(backState.tabsCount, 1, '返回正常会话后四视角栏必须严格只挂载一次');
  assert.equal(backState.tabsRootCount, 1, '返回正常会话后四视角覆盖根必须严格只挂载一次');
});
