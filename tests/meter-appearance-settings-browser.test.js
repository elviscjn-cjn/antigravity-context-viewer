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

async function waitFor(cdp, expr, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const ok = await cdp.evaluate(expr);
      if (ok) return true;
    } catch { }
    await new Promise((r) => setTimeout(r, 80));
  }
  throw new Error(`Timed out waiting for: ${expr} | exceptions=${JSON.stringify(cdp.exceptions)}`);
}

async function clickCenter(cdp, elExpr) {
  const pt = await cdp.evaluate(`(() => {
    const el = ${elExpr};
    if (!el) return null;
    el.scrollIntoView({ block: 'center', inline: 'center' });
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), w: Math.round(r.width), h: Math.round(r.height) };
  })()`);
  assert.ok(pt && pt.w > 0 && pt.h > 0, `元素不可见或宽高为 0: ${elExpr}`);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt.x, y: pt.y, button: 'none' });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
  await new Promise((r) => setTimeout(r, 90));
  return pt;
}

async function dragSliderToRatio(cdp, elExpr, ratio) {
  const r = await cdp.evaluate(`(() => {
    const el = ${elExpr};
    if (!el) return null;
    el.scrollIntoView({ block: 'center', inline: 'center' });
    const b = el.getBoundingClientRect();
    return { left: b.left, top: b.top, width: b.width, height: b.height };
  })()`);
  assert.ok(r && r.width > 10, `滑块不可见: ${elExpr}`);
  const startX = Math.round(r.left + r.width * 0.5);
  const targetX = Math.round(r.left + Math.max(4, Math.min(r.width - 4, r.width * ratio)));
  const y = Math.round(r.top + r.height / 2);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: startX, y, button: 'left', clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: targetX, y, button: 'left', buttons: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: targetX, y, button: 'left', clickCount: 1 });
  await new Promise((r) => setTimeout(r, 120));
}

function buildFixtureHtml() {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>Appearance Settings Shadow DOM E2E</title>
<style>
  :root { --background:#141414; --foreground:#f4f4f4; --card:#1d1d1d; --secondary:#222; --border:#2f2f2f; --primary:#3274f6; --accent:#3274f6; }
  * { box-sizing:border-box; }
  html, body { margin:0; padding:0; width:100%; height:100%; background:#0c0c0c; color:#f4f4f4; font-family:Segoe UI, sans-serif; overflow:hidden; }
  .host-workbench { width:100vw; height:100vh; display:flex; flex-direction:column; }
  .host-topbar { height:36px; background:#181818; border-bottom:1px solid #262626; display:flex; align-items:center; padding:0 12px; }
  .host-backdrop { flex:1; min-height:0; display:flex; align-items:center; justify-content:center; padding:16px; }
  .settings-modal-container { width:980px; height:640px; background:var(--background); border:1px solid var(--border); border-radius:12px; overflow:hidden; display:flex; }
  .relative.flex.w-full.h-full { display:flex; width:100%; height:100%; min-height:0; }
  [data-testid="settings-sidebar"] { width:220px; flex:0 0 220px; background:var(--secondary); border-right:1px solid var(--border); padding:16px 10px; }
  .sidebar-group { display:flex; flex-direction:column; gap:4px; }
  .sidebar-group button { height:32px; padding:0 10px; border:none; background:transparent; color:var(--foreground); text-align:left; cursor:pointer; }
  .host-right-pane { position:relative; flex:1 1 0%; min-width:0; overflow-y:hidden; height:100%; }
  .native-pane-body { height:100%; overflow-y:auto; padding:24px; }
</style>
</head>
<body>
<div id="root" aria-hidden="true">
<div class="host-workbench">
  <header class="host-topbar" data-testid="title-menu-bar"><span>Antigravity</span></header>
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
          <div id="native-general-body" class="native-pane-body"><h2>General</h2></div>
        </section>
      </div>
    </div>
  </main>
</div>
</div>
<script>
  (function () {
    window.__savedLog = [];
    var persisted = null;
    try { persisted = JSON.parse(sessionStorage.getItem('__e2e_backend_store') || 'null'); } catch {}
    var store = persisted || {
      ok: true,
      uiPreferences: {
        panelLanguage: 'zh-CN',
        themeMode: 'dark'
      }
    };
    function persistStore() {
      try { sessionStorage.setItem('__e2e_backend_store', JSON.stringify(store)); } catch {}
    }
    window.contextMeterAPI = {
      getSettings: async function () { return JSON.parse(JSON.stringify(store)); },
      saveSettings: async function (payload) {
        window.__savedLog.push(JSON.parse(JSON.stringify(payload || {})));
        if (payload && typeof payload === 'object') {
          if (payload.uiPreferences) Object.assign(store.uiPreferences, payload.uiPreferences);
          Object.keys(payload).forEach(function (k) {
            if (k !== 'uiPreferences') {
              store[k] = payload[k];
              store.uiPreferences[k] = payload[k];
            }
          });
          persistStore();
        }
        return { ok: true, uiPreferences: store.uiPreferences };
      },
      getPluginState: async function () { return { ok: true, pluginName: 'context-meter', enabled: true, explicit: true }; },
      getQuota: async function () { return { ok: true, data: { ok: true, snapshot: { syncState: 'fresh', pools: [] } } }; },
      getRuntimeInfo: async function () { return { ok: true, version: '1.0.1' }; },
      getAccountsOverview: async function () { return { ok: true, accounts: [], autoSwitch: { enabled: false } }; },
      getTokenHistory: async function () { return { ok: true, ledger: { records: [] } }; },
      scan: async function () { return { ok: true, session: null }; },
      getModulesStatus: async function () { return { ok: true, modules: {} }; },
      getHostGuardStatus: async function () { return { ok: true, status: 'disabled' }; },
      getContextUnlockStatus: async function () { return { ok: true }; },
      getEnhanceStatus: async function () { return { ok: true }; },
      getRehydrateStatus: async function () { return { ok: true }; },
      getAutoGuardStatus: async function () { return { ok: true }; },
      getTurnState: async function () { return { ok: true }; }
    };
  })();
</script>
<script src="/meter-core.js"></script>
<script src="/meter-renderer.js"></script>
</body>
</html>`;
}

test('真 Chromium Shadow DOM E2E：外观与语言光束面板、色板改名、动态光学背景开关/抽屉/滑块拖动/持久化及启停门禁全链路验证', { timeout: 45000 }, async (t) => {
  const browserBin = findBrowserExecutable();
  if (!browserBin) {
    t.skip('未检测到本机 Chrome/Edge 可执行文件');
    return;
  }

  const coreJs = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-core.js'), 'utf8');
  const rendererJs = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-renderer.js'), 'utf8');
  const html = buildFixtureHtml();
  const server = http.createServer((req, res) => {
    if (req.url === '/meter-core.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(coreJs);
      return;
    }
    if (req.url === '/meter-renderer.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(rendererJs);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const cdpPort = 19222 + Math.floor(Math.random() * 5000);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-appearance-e2e-'));
  const chromeProc = spawn(browserBin, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${userDataDir}`,
    '--window-size=1280,820',
    `http://127.0.0.1:${port}/`
  ], { stdio: 'ignore' });

  let cdp = null;
  try {
    let targetWs = null;
    const deadline = Date.now() + 12000;
    while (Date.now() < deadline) {
      try {
        const resp = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
        const list = await resp.json();
        const page = list.find((x) => x.type === 'page' && String(x.url || '').startsWith(`http://127.0.0.1:${port}`));
        if (page?.webSocketDebuggerUrl) { targetWs = page.webSocketDebuggerUrl; break; }
      } catch { }
      await new Promise((r) => setTimeout(r, 120));
    }
    assert.ok(targetWs, '必须连上 Chromium CDP');

    cdp = new CdpClient(targetWs);
    await cdp.connect();
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');

    await waitFor(cdp, `Boolean(document.getElementById('ag-cm-host-settings-nav') && document.getElementById('ag-cm-host-settings-page')?.shadowRoot)`);

    // 校验 E 第 12 项启停门禁已注册完整 6 组模块（含 B/C/D/F）
    const gateModules = await cdp.evaluate(`(window.__AGContextMeter?.getPluginGate?.()?.listModules?.() || []).map(m => m.id)`);
    for (const reqId of ['core-host-ui', 'host-settings', 'sidebar-and-topbar-widgets', 'plan-page-redesign', 'insights-and-views', 'visual-fx-and-prediction']) {
      assert.ok(gateModules.includes(reqId), `启停门禁缺少模块: ${reqId} (实际: ${JSON.stringify(gateModules)})`);
    }

    // 1. 真实鼠标点击 Context Viewer 导航项 -> 进入外观与语言子页
    await clickCenter(cdp, `document.getElementById('ag-cm-host-settings-nav')`);
    await waitFor(cdp, `!document.getElementById('ag-cm-host-settings-page').hidden`);
    await clickCenter(cdp, `document.getElementById('ag-cm-host-settings-page').shadowRoot.getElementById('ag-ns-flat-tab-visual')`);
    await waitFor(cdp, `!document.getElementById('ag-cm-host-settings-page').shadowRoot.getElementById('ag-ns-sec-typing-fx').hidden`);

    const srExpr = `document.getElementById('ag-cm-host-settings-page').shadowRoot`;

    // 2. 验证 4 个改名色板文案准确且可真实点击切换
    const palLabels = await cdp.evaluate(`(() => {
      const sr = ${srExpr};
      return {
        google: sr.getElementById('ag-tfx-pal-google')?.textContent?.trim(),
        claude: sr.getElementById('ag-tfx-pal-claude')?.textContent?.trim(),
        gpt: sr.getElementById('ag-tfx-pal-gpt')?.textContent?.trim(),
        deepseek: sr.getElementById('ag-tfx-pal-deepseek')?.textContent?.trim()
      };
    })()`);
    assert.deepEqual(palLabels, { google: 'Google', claude: 'CC', gpt: 'Codex', deepseek: 'Harness' });

    // 1.5 先开启打字预测光效总开关（#161 默认关闭）再测子控件交互
    await clickCenter(cdp, `${srExpr}.getElementById('ag-tfx-sw-enabled')`);
    await waitFor(cdp, `window.__AGContextMeter.typingPredictionFx.getConfig().enabled === true`);

    await clickCenter(cdp, `${srExpr}.getElementById('ag-tfx-pal-deepseek')`);
    const afterPal = await cdp.evaluate(`(() => ({
      active: ${srExpr}.getElementById('ag-tfx-pal-deepseek').classList.contains('is-active'),
      cfg: window.__AGContextMeter.typingPredictionFx.getConfig()
    }))()`);
    assert.equal(afterPal.active, true);
    assert.equal(afterPal.cfg.palette, 'deepseek');

    // 3. 切换打字预测光束触发模式 + 展开高级抽屉 + 真实拖动滑块 + 重置 + 收起
    await clickCenter(cdp, `${srExpr}.getElementById('ag-tfx-trigger-prediction-only')`);
    assert.equal(await cdp.evaluate(`window.__AGContextMeter.typingPredictionFx.getConfig().triggerMode`), 'prediction-only');

    await clickCenter(cdp, `${srExpr}.getElementById('ag-tfx-toggle-advanced')`);
    const tfxAdvOpen = await cdp.evaluate(`(() => {
      const b = ${srExpr}.getElementById('ag-tfx-advanced-body');
      const cs = getComputedStyle(b);
      return { hidden: b.hidden, display: cs.display, height: Math.round(b.getBoundingClientRect().height) };
    })()`);
    assert.equal(tfxAdvOpen.hidden, false);
    assert.notEqual(tfxAdvOpen.display, 'none');
    assert.ok(tfxAdvOpen.height > 80);

    await dragSliderToRatio(cdp, `${srExpr}.getElementById('ag-tfx-sl-beamRange')`, 0.85);
    const draggedBeamRange = await cdp.evaluate(`window.__AGContextMeter.typingPredictionFx.getConfig().beamRange`);
    assert.ok(draggedBeamRange > 320, `真实拖动后 beamRange 应显著增大，实际: ${draggedBeamRange}`);

    await clickCenter(cdp, `${srExpr}.getElementById('ag-tfx-btn-reset')`);
    assert.equal(await cdp.evaluate(`window.__AGContextMeter.typingPredictionFx.getConfig().beamRange`), 250);
    // 重置后会回到默认关闭态，重新开启以便继续验证调色板持久化
    await clickCenter(cdp, `${srExpr}.getElementById('ag-tfx-sw-enabled')`);
    await waitFor(cdp, `window.__AGContextMeter.typingPredictionFx.getConfig().enabled === true`);

    // 重新切回 Harness 供刷新后持久化验收
    await clickCenter(cdp, `${srExpr}.getElementById('ag-tfx-pal-deepseek')`);
    await clickCenter(cdp, `${srExpr}.getElementById('ag-tfx-toggle-advanced')`);
    assert.equal(await cdp.evaluate(`getComputedStyle(${srExpr}.getElementById('ag-tfx-advanced-body')).display`), 'none');

    // 4. 动态光学背景：默认关闭时彩色 Logo 独立保持可用、从属子控件锁死折叠 -> 点击总开关打开解锁 -> 切子开关/分段 -> 展开抽屉拖滑块 -> 重置保留开启
    assert.equal(await cdp.evaluate(`${srExpr}.getElementById('ag-dbg-sw-dynamicBgColorLogo').disabled`), false);
    assert.equal(await cdp.evaluate(`${srExpr}.getElementById('ag-dbg-scope-full').disabled`), true);
    await clickCenter(cdp, `${srExpr}.getElementById('ag-dbg-sw-dynamicBgEnabled')`);
    const dbgAfterEnable = await cdp.evaluate(`(() => ({
      cfg: window.__AGContextMeter.dynamicBg.getConfig(),
      subDisabled: ${srExpr}.getElementById('ag-dbg-scope-full').disabled
    }))()`);
    assert.equal(dbgAfterEnable.cfg.dynamicBgEnabled, true);
    assert.equal(dbgAfterEnable.subDisabled, false);

    await clickCenter(cdp, `${srExpr}.getElementById('ag-dbg-scope-full')`);
    await clickCenter(cdp, `${srExpr}.getElementById('ag-dbg-spread-wide')`);
    assert.equal(await cdp.evaluate(`window.__AGContextMeter.dynamicBg.getConfig().dynamicBgScope`), 'full');
    assert.equal(await cdp.evaluate(`window.__AGContextMeter.dynamicBg.getConfig().dynamicBgSpread`), 'wide');

    await clickCenter(cdp, `${srExpr}.getElementById('ag-dbg-toggle-advanced')`);
    const dbgAdvOpen = await cdp.evaluate(`(() => {
      const b = ${srExpr}.getElementById('ag-dbg-advanced-body');
      return { hidden: b.hidden, display: getComputedStyle(b).display, height: Math.round(b.getBoundingClientRect().height) };
    })()`);
    assert.equal(dbgAdvOpen.hidden, false);
    assert.notEqual(dbgAdvOpen.display, 'none');
    assert.ok(dbgAdvOpen.height > 100);

    await dragSliderToRatio(cdp, `${srExpr}.getElementById('ag-dbg-sl-dynamicBgIntensity')`, 0.9);
    const draggedIntensity = await cdp.evaluate(`window.__AGContextMeter.dynamicBg.getConfig().dynamicBgIntensity`);
    assert.ok(draggedIntensity > 1.3, `真实拖动后 dynamicBgIntensity 应 > 1.3，实际: ${draggedIntensity}`);

    await clickCenter(cdp, `${srExpr}.getElementById('ag-dbg-btn-reset')`);
    const afterDbgReset = await cdp.evaluate(`window.__AGContextMeter.dynamicBg.getConfig()`);
    assert.equal(afterDbgReset.dynamicBgEnabled, true, '恢复默认光学参数必须保持总开关开启');
    assert.equal(afterDbgReset.dynamicBgIntensity, 1.0);

    // 等 250ms 让防抖 saveSettings 落盘并刷新页面验证持久化
    await new Promise((r) => setTimeout(r, 260));
    await cdp.send('Page.reload', {});
    await waitFor(cdp, `Boolean(document.getElementById('ag-cm-host-settings-nav') && document.getElementById('ag-cm-host-settings-page')?.shadowRoot)`);
    await clickCenter(cdp, `document.getElementById('ag-cm-host-settings-nav')`);
    await clickCenter(cdp, `${srExpr}.getElementById('ag-ns-flat-tab-visual')`);
    await waitFor(cdp, `!${srExpr}.getElementById('ag-ns-sec-typing-fx').hidden`);

    const restored = await cdp.evaluate(`(() => ({
      tfx: window.__AGContextMeter.typingPredictionFx.getConfig(),
      dbg: window.__AGContextMeter.dynamicBg.getConfig(),
      palActive: ${srExpr}.getElementById('ag-tfx-pal-deepseek').classList.contains('is-active'),
      dbgSwOn: ${srExpr}.getElementById('ag-dbg-sw-dynamicBgEnabled').getAttribute('aria-checked')
    }))()`);
    assert.equal(restored.tfx.palette, 'deepseek', '刷新页面后色板配置必须保持落盘生效');
    assert.equal(restored.palActive, true);
    assert.equal(restored.dbg.dynamicBgEnabled, true, '刷新页面后动态光学背景总开关必须保持开启');
    assert.equal(restored.dbgSwOn, 'true');
    assert.equal(cdp.exceptions.length, 0, `全程不得出现未捕获异常，实际: ${JSON.stringify(cdp.exceptions)}`);
  } finally {
    if (cdp) cdp.close();
    try { chromeProc.kill(); } catch { }
    server.close();
    await new Promise((r) => setTimeout(r, 150));
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  }
});
