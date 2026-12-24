'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { buildRenderer } = require('../scripts/build-renderer');

const ROOT = path.resolve(__dirname, '..');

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

function parseCssColorAlpha(cssColor) {
  const raw = String(cssColor || '').trim();
  if (!raw || raw === 'transparent') return 0;
  const rgbaMatch = raw.match(/^rgba\(\s*[0-9.]+\s*,\s*[0-9.]+\s*,\s*[0-9.]+\s*,\s*([0-9.]+)\s*\)$/i);
  if (rgbaMatch) return Number(rgbaMatch[1]);
  const rgbSlashMatch = raw.match(/^rgba?\(\s*[0-9.]+\s+[0-9.]+\s+[0-9.]+\s*\/\s*([0-9.%]+)\s*\)$/i);
  if (rgbSlashMatch) {
    const v = rgbSlashMatch[1];
    return v.endsWith('%') ? Number(v.slice(0, -1)) / 100 : Number(v);
  }
  if (/^rgb\(\s*[0-9.]+\s*,\s*[0-9.]+\s*,\s*[0-9.]+\s*\)$/i.test(raw)) return 1;
  const srgbSlash = raw.match(/^color\([^/]+\/\s*([0-9.%]+)\s*\)$/i);
  if (srgbSlash) {
    const v = srgbSlash[1];
    return v.endsWith('%') ? Number(v.slice(0, -1)) / 100 : Number(v);
  }
  if (/^color\(/i.test(raw)) return 1;
  return NaN;
}

class MiniCdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.seq = 0;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('CDP WebSocket connect timeout')), 10000);
      timer.unref?.();
      this.ws.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
      this.ws.addEventListener('error', (err) => { clearTimeout(timer); reject(err); }, { once: true });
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
  send(method, params = {}, timeoutMs = 15000) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP timeout: ${method}`));
        }
      }, timeoutMs);
      timer.unref?.();
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); }
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true
    });
    if (res?.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Eval error');
    }
    return res?.result?.value;
  }
  async moveMouse(x, y) {
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: Math.round(x),
      y: Math.round(y),
      button: 'none'
    });
  }
  async clickAt(x, y) {
    const rx = Math.round(x);
    const ry = Math.round(y);
    await this.moveMouse(rx, ry);
    await this.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: rx,
      y: ry,
      button: 'left',
      clickCount: 1
    });
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: rx,
      y: ry,
      button: 'left',
      clickCount: 1
    });
  }
  close() { try { this.ws.close(); } catch { } }
}

test('四视图顶部胶囊栏 (真实 Chromium 900px 会话列): 紧凑贴合零空槽、零幽灵滚动条、点击/切换全程 scrollLeft === 0、alpha >= 0.95 实心遮挡与外挂节点过滤', { timeout: 60000 }, async (t) => {
  const browserExe = findBrowserExecutable();
  if (!browserExe) {
    t.skip('No local Chromium/Chrome/Edge executable found');
    return;
  }

  const coreCode = fs.readFileSync(path.join(ROOT, 'lib', 'meter-core.js'), 'utf8');
  let tmpBuildDir = null;
  let bundleCode = '';
  const envOut = process.env.AG_RENDERER_OUT ? path.resolve(process.env.AG_RENDERER_OUT) : '';
  if (envOut && fs.existsSync(envOut)) {
    bundleCode = fs.readFileSync(envOut, 'utf8');
  } else {
    tmpBuildDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cm-pillbar-build-'));
    const builtPath = path.join(tmpBuildDir, 'meter-renderer.test.js');
    buildRenderer({ targetFile: builtPath });
    bundleCode = fs.readFileSync(builtPath, 'utf8');
  }
  const cid = '900f0001-900f-4900-8900-900f00000001';

  const html = `<!doctype html>
<html lang="zh-CN" class="dark overlay-scrollbars" data-theme="dark">
<head>
<meta charset="utf-8">
<style>
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; width: 1280px; height: 800px; overflow: hidden;
    background: #141417; color: #ececef; font-family: system-ui, -apple-system, sans-serif;
  }
  /* 模拟宿主全局 [role="tablist"] / [role="tab"] 拉伸规则，验证胶囊条具备完整免疫护栏 */
  [role="tablist"] { width: 100%; }
  [role="tab"] { flex: 1 1 0%; }
  .shell { display: flex; width: 1280px; height: 800px; }
  nav[role="navigation"] {
    width: 240px; flex: 0 0 240px; height: 100%;
    background: #18181c; border-right: 1px solid rgba(255,255,255,0.08); padding: 12px;
  }
  .main-col {
    width: 900px; flex: 0 0 900px; height: 100%;
    display: flex; flex-direction: column; position: relative; min-width: 0;
  }
  .right-spacer { flex: 1 1 auto; background: #18181c; border-left: 1px solid rgba(255,255,255,0.08); }
  .titlebar {
    height: 42px; flex: 0 0 42px; display: flex; align-items: center; justify-content: space-between;
    padding: 0 16px; border-bottom: 1px solid rgba(255,255,255,0.08);
  }
  [data-testid="conversation-view"] { flex: 1 1 auto; position: relative; overflow-y: auto; overflow-x: hidden; }
  #conv-messages { padding: 16px 24px 900px; }
  #underlying-chat-heading {
    margin: 0 0 12px; font-size: 22px; font-weight: 700; color: #ffffff;
  }
  #host-back-to-top {
    position: sticky; top: 6px; float: right; margin-right: 12px;
    width: 30px; height: 30px; border-radius: 999px;
    background: rgba(24, 24, 28, 0.65); border: 1px solid rgba(255,255,255,0.08);
    color: #ececef; display: inline-flex; align-items: center; justify-content: center;
  }
</style>
</head>
<body>
  <div class="shell agy-shell">
    <nav role="navigation">
      <div class="left-nav-item active" data-session-id="${cid}" id="nav-sess-main">Antigravity Skills 目录</div>
    </nav>
    <div class="main-col" id="main-col">
      <div class="titlebar @container/titlebar" data-testid="conversation-header" id="conv-header">
        <span data-testid="breadcrumb-segment">工作区 / Antigravity Skills 目录</span>
      </div>
      <div data-testid="conversation-view" data-focused="true" data-cascade-id="${cid}" id="conv-view">
        <button type="button" id="host-back-to-top" data-testid="scroll-to-top" aria-label="回到顶部">↑</button>
        <div id="conv-messages">
          <h1 id="underlying-chat-heading">Antigravity Skills 目录</h1>
          <p>用于验证胶囊条下方滚动经过的高对比聊天大标题被 100% 实心遮挡零重影。</p>
        </div>
      </div>
    </div>
    <div class="right-spacer"></div>
  </div>
  <script>
    window.__APP_CONFIG__ = { csrfToken: 'pillbar-test-token' };
    window.contextMeterAPI = {
      getRuntimeInfo: async () => ({ ok: true, backendVersion: '1.1.0', backendSource: 'electron-ipc' }),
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
          title: 'Antigravity Skills 目录',
          model: 'gemini-4-neon-high',
          usedTokens: 28400,
          contextUsed: 28400,
          contextLimit: 200000,
          turns: 4,
          steps: 12,
          requests: [
            { callId: 'r1', stepIndex: 1, turnIndex: 1, status: 'completed', model: 'gemini-4-neon-high', inputTokens: 12000, outputTokens: 800, contextTokens: 12800, durationSec: 1.8, ttftSec: 0.4, timestamp: Date.now() - 30000 },
            { callId: 'r2', stepIndex: 2, turnIndex: 2, status: 'completed', model: 'gemini-4-neon-high', inputTokens: 15000, outputTokens: 600, contextTokens: 28400, durationSec: 2.1, ttftSec: 0.5, timestamp: Date.now() - 10000 }
          ]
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

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cm-pillbar-'));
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
    if (tmpBuildDir) {
      try { fs.rmSync(tmpBuildDir, { recursive: true, force: true }); } catch { }
    }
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
  cdp = new MiniCdp(pageTarget.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send('Page.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await cdp.send('Page.navigate', { url: `http://127.0.0.1:${port}/` });

  const initialGeom = await cdp.evaluate(`new Promise((resolve, reject) => {
    const start = Date.now();
    const poll = () => {
      if (window.__AGContextMeter) {
        try { window.__AGContextMeter.setSessionFourViewsEnabled(true, { persist: false }); } catch {}
      }
      const tablist = document.querySelector('#ag-om-session-tabs .om-st-tablist');
      if (tablist && tablist.getBoundingClientRect().width > 120) {
        const conv = document.getElementById('conv-view');
        const bar = document.getElementById('ag-om-session-tabs');
        const moreBtn = tablist.querySelector('.om-st-more-btn');
        const hasLegacyMoreWrap = Boolean(bar.querySelector('.om-st-more-wrap'));
        const backTopBtn = document.getElementById('host-back-to-top');
        const ownedTabs = Array.from(tablist.querySelectorAll('.om-st-tab[data-om-tab]'));
        const firstTab = ownedTabs[0];
        const lastTab = ownedTabs[ownedTabs.length - 1];
        const cs = getComputedStyle(tablist);
        const moreCs = moreBtn ? getComputedStyle(moreBtn) : null;
        const backTopCs = getComputedStyle(backTopBtn);
        const tlRect = tablist.getBoundingClientRect().toJSON();
        const lastRect = lastTab.getBoundingClientRect().toJSON();
        const firstRect = firstTab.getBoundingClientRect().toJSON();
        const moreBtnRect = moreBtn ? moreBtn.getBoundingClientRect().toJSON() : null;
        return resolve({
          convWidth: Math.round(conv.getBoundingClientRect().width),
          barRect: bar.getBoundingClientRect().toJSON(),
          tlRect,
          firstRect,
          lastRect,
          moreBtnRect,
          moreBtnInTablist: Boolean(moreBtn && moreBtn.parentElement === tablist),
          hasLegacyMoreWrap,
          rightGapAfterMoreBtn: moreBtnRect ? (tlRect.right - moreBtnRect.right) : -1,
          clientWidth: tablist.clientWidth,
          scrollWidth: tablist.scrollWidth,
          offsetWidth: tablist.offsetWidth,
          clientHeight: tablist.clientHeight,
          offsetHeight: tablist.offsetHeight,
          scrollLeft: tablist.scrollLeft,
          overflowX: cs.overflowX,
          scrollbarWidth: cs.scrollbarWidth,
          overflowAttr: tablist.getAttribute('data-om-overflow'),
          hasScrollbarNoneClass: tablist.classList.contains('scrollbar-none'),
          hasNativeScrollbarAttr: tablist.hasAttribute('data-native-scrollbar'),
          tablistBg: cs.backgroundColor,
          moreBtnBg: moreCs ? moreCs.backgroundColor : '',
          backTopBg: backTopCs.backgroundColor,
          ownedKeys: ownedTabs.map((b) => b.getAttribute('data-om-view'))
        });
      }
      if (Date.now() - start > 8000) return reject(new Error('Four-views pill bar mount timeout'));
      setTimeout(poll, 50);
    };
    poll();
  })`);

  assert.equal(initialGeom.convWidth, 900, '主对话列宽度应为 900px');
  assert.deepEqual(initialGeom.ownedKeys, ['chat', 'trace', 'studio', 'collab']);
  assert.equal(initialGeom.moreBtnInTablist, true, '更多按钮必须直接内嵌在 .om-st-tablist 胶囊内部');
  assert.equal(initialGeom.hasLegacyMoreWrap, false, '不得残留独立的外部 .om-st-more-wrap 容器');
  assert.ok(
    initialGeom.tlRect.width < 520,
    `900px 宽屏下 .om-st-tablist 必须按按钮内容紧凑贴合，禁止被拉伸成宽空槽 (实测=${initialGeom.tlRect.width}px)`
  );
  assert.ok(
    initialGeom.rightGapAfterMoreBtn >= 2 && initialGeom.rightGapAfterMoreBtn <= 10,
    `胶囊右缘应紧贴内嵌更多按钮右内边距 (2~10px)，不得残留右侧空槽 (实测=${initialGeom.rightGapAfterMoreBtn}px)`
  );
  assert.ok(
    initialGeom.moreBtnRect && initialGeom.moreBtnRect.left >= initialGeom.tlRect.left && initialGeom.moreBtnRect.right <= initialGeom.tlRect.right,
    '内嵌更多按钮必须完全位于一体化胶囊背板边界之内'
  );
  assert.ok(
    initialGeom.scrollWidth <= initialGeom.clientWidth + 1,
    `900px 宽屏下 scrollWidth (${initialGeom.scrollWidth}) 必须 <= clientWidth (${initialGeom.clientWidth}) + 1`
  );
  assert.equal(initialGeom.scrollLeft, 0, '初始挂载 scrollLeft 必须为 0');
  assert.equal(initialGeom.overflowX, 'hidden', '宽屏按钮全可见时 overflow-x 必须保持 hidden');
  assert.equal(initialGeom.overflowAttr, 'false', '宽屏按钮全可见时 data-om-overflow 必须为 false');
  assert.equal(initialGeom.scrollbarWidth, 'none', 'scrollbar-width 必须为 none');
  assert.equal(initialGeom.hasScrollbarNoneClass, true, '必须携带 scrollbar-none 类以豁免宿主 DEc 浮压滚动条');
  assert.equal(initialGeom.hasNativeScrollbarAttr, false, '严禁挂载 data-native-scrollbar 触发 4px 底槽滚动条');
  assert.ok(
    initialGeom.offsetHeight - initialGeom.clientHeight <= 2,
    `除上下 1px 边框外严禁占用底部横向滚动条轨道高度 (offsetHeight=${initialGeom.offsetHeight}, clientHeight=${initialGeom.clientHeight})`
  );

  const darkTablistAlpha = parseCssColorAlpha(initialGeom.tablistBg);
  const darkBackTopAlpha = parseCssColorAlpha(initialGeom.backTopBg);
  assert.ok(darkTablistAlpha >= 0.95, `深色模式一体化胶囊背板不透明度必须 >= 0.95，实测 ${initialGeom.tablistBg} (alpha=${darkTablistAlpha})`);
  assert.ok(darkBackTopAlpha >= 0.95, `深色模式会话回顶圆钮背景不透明度必须 >= 0.95，实测 ${initialGeom.backTopBg} (alpha=${darkBackTopAlpha})`);

  const occlusionAndLightCheck = await cdp.evaluate(`(async () => {
    const conv = document.getElementById('conv-view');
    const heading = document.getElementById('underlying-chat-heading');
    const tablist = document.querySelector('#ag-om-session-tabs .om-st-tablist');
    const moreBtn = document.querySelector('#ag-om-session-tabs .om-st-more-btn');
    const backTopBtn = document.getElementById('host-back-to-top');
    // 滚动会话使底层大标题正好滚到胶囊条正下方重合坐标
    const tlRect = tablist.getBoundingClientRect();
    const hRect0 = heading.getBoundingClientRect();
    conv.scrollTop = Math.max(0, conv.scrollTop + (hRect0.top - tlRect.top));
    await new Promise((r) => setTimeout(r, 40));
    const midX = Math.round(tlRect.left + tlRect.width * 0.45);
    const midY = Math.round(tlRect.top + tlRect.height * 0.5);
    const topHit = document.elementFromPoint(midX, midY);
    const occludedByPillBar = Boolean(topHit && topHit.closest('.om-st-tablist'));

    // 切换浅色模式测量背景 alpha
    const bar = document.getElementById('ag-om-session-tabs');
    document.documentElement.classList.remove('dark');
    document.documentElement.classList.add('light');
    document.documentElement.setAttribute('data-theme', 'light');
    bar.setAttribute('data-theme', 'light');
    bar.setAttribute('data-panel-tone', 'light');
    await new Promise((r) => setTimeout(r, 40));
    const lightTablistBg = getComputedStyle(tablist).backgroundColor;
    const lightMoreBg = getComputedStyle(moreBtn).backgroundColor;
    const lightBackTopBg = getComputedStyle(backTopBtn).backgroundColor;

    // 还原深色模式
    document.documentElement.classList.remove('light');
    document.documentElement.classList.add('dark');
    document.documentElement.setAttribute('data-theme', 'dark');
    bar.setAttribute('data-theme', 'dark');
    bar.setAttribute('data-panel-tone', 'dark');
    conv.scrollTop = 0;
    await new Promise((r) => setTimeout(r, 40));
    return { occludedByPillBar, lightTablistBg, lightMoreBg, lightBackTopBg };
  })()`);

  assert.equal(occlusionAndLightCheck.occludedByPillBar, true, '底层聊天标题滚动经过胶囊正下方时必须由胶囊条完整遮挡');
  const lightTablistAlpha = parseCssColorAlpha(occlusionAndLightCheck.lightTablistBg);
  const lightBackTopAlpha = parseCssColorAlpha(occlusionAndLightCheck.lightBackTopBg);
  assert.ok(lightTablistAlpha >= 0.95, `浅色模式一体化胶囊背板不透明度必须 >= 0.95，实测 ${occlusionAndLightCheck.lightTablistBg} (alpha=${lightTablistAlpha})`);
  assert.ok(lightBackTopAlpha >= 0.95, `浅色模式会话回顶圆钮背景不透明度必须 >= 0.95，实测 ${occlusionAndLightCheck.lightBackTopBg} (alpha=${lightBackTopAlpha})`);

  const tabCenters = await cdp.evaluate(`(() => {
    const tablist = document.querySelector('#ag-om-session-tabs .om-st-tablist');
    const tlRect = tablist.getBoundingClientRect();
    const tabs = Array.from(tablist.querySelectorAll('.om-st-tab[data-om-tab]')).map((b) => {
      const r = b.getBoundingClientRect();
      return { key: b.getAttribute('data-om-tab'), x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    return {
      tabs,
      rightPaddingPt: { x: tlRect.right - 2, y: tlRect.top + tlRect.height / 2 },
      bottomRightGutterPt: { x: tlRect.right - 8, y: tlRect.bottom - 2 },
      outsidePt: { x: tlRect.left + 20, y: tlRect.bottom + 40 }
    };
  })()`);

  for (const pt of tabCenters.tabs) {
    await cdp.moveMouse(pt.x, pt.y);
    const hoverSnap = await cdp.evaluate(`(() => {
      const tl = document.querySelector('#ag-om-session-tabs .om-st-tablist');
      const hp = tl.querySelector('.ag-seg-hover-pill');
      return {
        hoverActive: hp?.getAttribute('data-hover-active'),
        scrollLeft: tl.scrollLeft,
        scrollWidth: tl.scrollWidth,
        clientWidth: tl.clientWidth
      };
    })()`);
    assert.equal(hoverSnap.hoverActive, 'true', `悬停标签 ${pt.key} 时 hoverPill 必须激活`);
    assert.equal(hoverSnap.scrollLeft, 0, `悬停标签 ${pt.key} 时 scrollLeft 必须为 0`);
    assert.ok(hoverSnap.scrollWidth <= hoverSnap.clientWidth + 1, `悬停标签 ${pt.key} 时不得撑大 scrollWidth (${hoverSnap.scrollWidth} vs ${hoverSnap.clientWidth})`);
  }

  await cdp.moveMouse(tabCenters.outsidePt.x, tabCenters.outsidePt.y);
  const afterLeaveSnap = await cdp.evaluate(`(() => {
    const tl = document.querySelector('#ag-om-session-tabs .om-st-tablist');
    const hp = tl.querySelector('.ag-seg-hover-pill');
    return {
      hoverActive: hp?.getAttribute('data-hover-active'),
      hoverWidth: hp?.style?.width,
      hoverTransform: hp?.style?.transform,
      hoverOffsetW: hp?.offsetWidth || 0,
      scrollLeft: tl.scrollLeft,
      scrollWidth: tl.scrollWidth,
      clientWidth: tl.clientWidth
    };
  })()`);
  assert.equal(afterLeaveSnap.hoverActive, 'false', '指针离开胶囊条后 data-hover-active 必须重置为 false');
  assert.equal(afterLeaveSnap.hoverWidth, '0px', '指针离开胶囊条后 hoverPill width 必须归零为 0px');
  assert.equal(afterLeaveSnap.hoverOffsetW, 0, '指针离开胶囊条后 hoverPill 实际渲染宽度必须为 0');
  assert.match(afterLeaveSnap.hoverTransform || '', /^translate3d\(0(?:px)?,\s*0(?:px)?,\s*0(?:px)?\)$/, 'hoverPill transform 必须收回原点');
  assert.equal(afterLeaveSnap.scrollLeft, 0);
  assert.ok(afterLeaveSnap.scrollWidth <= afterLeaveSnap.clientWidth + 1);

  await cdp.clickAt(tabCenters.rightPaddingPt.x, tabCenters.rightPaddingPt.y);
  await cdp.clickAt(tabCenters.bottomRightGutterPt.x, tabCenters.bottomRightGutterPt.y);
  const afterBlankClick = await cdp.evaluate(`(() => {
    const tl = document.querySelector('#ag-om-session-tabs .om-st-tablist');
    const chatBtn = tl.querySelector('.om-st-tab[data-om-tab="chat"]');
    const tlRect = tl.getBoundingClientRect();
    const chatRect = chatBtn.getBoundingClientRect();
    return {
      scrollLeft: tl.scrollLeft,
      activeTab: window.__AGContextMeter?.getSessionFourViewsState?.()?.activeTab,
      chatFullyVisible: chatRect.left >= tlRect.left && chatRect.right <= tlRect.right
    };
  })()`);
  assert.equal(afterBlankClick.scrollLeft, 0, '点击胶囊右侧空白内边距或底边后 scrollLeft 必须严格为 0');
  assert.equal(afterBlankClick.activeTab, 'chat', '点击胶囊内边距空白处不得误切视图');
  assert.equal(afterBlankClick.chatFullyVisible, true, '点击胶囊右侧空白后「对话」标签必须 100% 完整可见');

  const switchSequence = ['chat', 'trace', 'studio', 'chat'];
  for (const stepKey of switchSequence) {
    const pt = await cdp.evaluate(`(() => {
      const btn = document.querySelector('#ag-om-session-tabs .om-st-tab[data-om-tab="${stepKey}"]');
      const r = btn.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await cdp.clickAt(pt.x, pt.y);

    for (const waitMs of [0, 60, 220]) {
      if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
      const stepState = await cdp.evaluate(`(() => {
        const tl = document.querySelector('#ag-om-session-tabs .om-st-tablist');
        const chatBtn = tl.querySelector('.om-st-tab[data-om-tab="chat"]');
        const activeBtn = tl.querySelector('.om-st-tab[aria-selected="true"]');
        const tlRect = tl.getBoundingClientRect();
        const chatRect = chatBtn.getBoundingClientRect();
        return {
          scrollLeft: tl.scrollLeft,
          scrollWidth: tl.scrollWidth,
          clientWidth: tl.clientWidth,
          selectedKey: activeBtn?.getAttribute('data-om-tab') || null,
          stateActiveTab: window.__AGContextMeter?.getSessionFourViewsState?.()?.activeTab || null,
          chatFullyVisible: chatRect.left >= tlRect.left && chatRect.right <= tlRect.right && chatRect.width >= 30
        };
      })()`);
      assert.equal(stepState.selectedKey, stepKey, `切换到 ${stepKey} (wait=${waitMs}ms) 时选中标签必须精确匹配`);
      assert.equal(stepState.stateActiveTab, stepKey, `切换到 ${stepKey} (wait=${waitMs}ms) 时控制器状态必须精确匹配`);
      assert.equal(stepState.scrollLeft, 0, `切换到 ${stepKey} (wait=${waitMs}ms) 时 scrollLeft 必须严格保持 0`);
      assert.ok(
        stepState.scrollWidth <= stepState.clientWidth + 1,
        `切换到 ${stepKey} (wait=${waitMs}ms) 时 scrollWidth (${stepState.scrollWidth}) 必须 <= clientWidth (${stepState.clientWidth}) + 1`
      );
      assert.equal(stepState.chatFullyVisible, true, `切换到 ${stepKey} (wait=${waitMs}ms) 时最左侧「对话」按钮必须完整可见不滚飞`);
    }
  }

  const foreignAndNarrowRes = await cdp.evaluate(`(async () => {
    const tl = document.querySelector('#ag-om-session-tabs .om-st-tablist');
    const hp = tl.querySelector('.ag-seg-hover-pill');
    const ap = tl.querySelector('.ag-seg-active-pill');
    const activeTransformBefore = ap.style.transform;

    // 模拟第三方翻译扩展向 .om-st-tablist 末尾注入无关按钮
    const extBtn = document.createElement('button');
    extBtn.type = 'button';
    extBtn.className = 'third-party-translate-icon';
    extBtn.setAttribute('role', 'tab');
    extBtn.setAttribute('aria-selected', 'true');
    extBtn.textContent = '译';
    tl.appendChild(extBtn);

    extBtn.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    extBtn.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    const hoverOnForeign = hp.getAttribute('data-hover-active');
    extBtn.click();
    await new Promise((r) => setTimeout(r, 30));
    const activeIndexAfterForeignClick = ap.getAttribute('data-active-index');
    const activeTransformAfterForeignClick = ap.style.transform;
    const scrollLeftWithForeign = tl.scrollLeft;
    extBtn.remove();

    // 收缩主对话列至 260px (<360px 极窄分栏) 验证无轨道滚轮平滑横滑
    const mainCol = document.getElementById('main-col');
    mainCol.style.width = '260px';
    mainCol.style.flex = '0 0 260px';
    window.dispatchEvent(new Event('resize'));
    await new Promise((r) => setTimeout(r, 120));
    const narrowOverflowAttr = tl.getAttribute('data-om-overflow');
    const narrowScrollbarW = getComputedStyle(tl).scrollbarWidth;
    tl.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true }));
    const narrowScrollLeftAfterWheel = tl.scrollLeft;

    // 恢复 900px 宽屏后必须立即收回 overflow-x: hidden 且 scrollLeft 严格归零
    mainCol.style.width = '900px';
    mainCol.style.flex = '0 0 900px';
    window.dispatchEvent(new Event('resize'));
    await new Promise((r) => setTimeout(r, 120));
    const wideOverflowAttr = tl.getAttribute('data-om-overflow');
    const wideOverflowX = getComputedStyle(tl).overflowX;
    const wideScrollLeftReset = tl.scrollLeft;

    return {
      hoverOnForeign,
      activeIndexAfterForeignClick,
      activeTransformSame: activeTransformAfterForeignClick === activeTransformBefore,
      scrollLeftWithForeign,
      narrowOverflowAttr,
      narrowScrollbarW,
      narrowScrollLeftAfterWheel,
      wideOverflowAttr,
      wideOverflowX,
      wideScrollLeftReset
    };
  })()`);

  assert.equal(foreignAndNarrowRes.hoverOnForeign, 'false', '第三方外挂注入节点不得触发磁吸 hoverPill 追随');
  assert.equal(foreignAndNarrowRes.activeIndexAfterForeignClick, '0', '点击第三方外挂注入节点不得污染 activePill 索引');
  assert.equal(foreignAndNarrowRes.activeTransformSame, true, '第三方外挂节点不得改变 activePill 位移');
  assert.equal(foreignAndNarrowRes.scrollLeftWithForeign, 0, '第三方外挂节点注入下宽屏 scrollLeft 仍须为 0');
  assert.equal(foreignAndNarrowRes.narrowOverflowAttr, 'true', '260px 极窄分栏放不下时应切换为 data-om-overflow="true"');
  assert.equal(foreignAndNarrowRes.narrowScrollbarW, 'none', '260px 极窄分栏下仍必须隐藏滚动条轨道');
  assert.ok(foreignAndNarrowRes.narrowScrollLeftAfterWheel > 0, '260px 极窄分栏下滚轮应可平滑横向滚动');
  assert.equal(foreignAndNarrowRes.wideOverflowAttr, 'false', '恢复 900px 宽屏后 data-om-overflow 必须回到 false');
  assert.equal(foreignAndNarrowRes.wideOverflowX, 'hidden', '恢复 900px 宽屏后 overflow-x 必须回到 hidden');
  assert.equal(foreignAndNarrowRes.wideScrollLeftReset, 0, '恢复 900px 宽屏后 scrollLeft 必须立即归零');
});
