'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const collector = require(path.join(ROOT_DIR, 'lib', 'meter-collector'));
const asarEngine = require(path.join(ROOT_DIR, 'lib', 'asar-engine'));
const contextSettingsUi = require(path.join(ROOT_DIR, 'src/renderer/context-settings-ui'));
const planRedesign = require(path.join(ROOT_DIR, 'src/renderer/plan-page-redesign'));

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
  async send(method, params = {}) {
    await this.readyPromise;
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evalJson(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression: `(async () => { ${expression} })()`,
      awaitPromise: true,
      returnByValue: true
    });
    if (res?.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'Runtime error');
    }
    return res?.result?.value;
  }
  close() {
    try { this.ws.close(); } catch { }
  }
}

async function launchBrowserHarness(t, html) {
  const exe = findBrowserExecutable();
  if (!exe) {
    t.skip('No local Chromium/Edge executable found');
    return null;
  }
  const server = http.createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    if (urlPath === '/meter-core.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(fs.readFileSync(path.join(ROOT_DIR, 'lib', 'meter-core.js'), 'utf8'));
      return;
    }
    if (urlPath === '/meter-renderer.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(fs.readFileSync(path.join(ROOT_DIR, 'lib', 'meter-renderer.js'), 'utf8'));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1018-cdp-'));
  const proc = spawn(exe, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--window-size=1440,900',
    `http://127.0.0.1:${port}/`
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  const wsUrl = await new Promise((resolve, reject) => {
    let stderrBuf = '';
    const timer = setTimeout(() => reject(new Error(`Browser CDP timeout: ${stderrBuf}`)), 15000);
    proc.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8');
      const m = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Browser exited early (${code}): ${stderrBuf}`));
    });
  });

  const cdpUrl = new URL(wsUrl);
  const targets = await new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${cdpUrl.port}/json/list`, (res) => {
      let body = '';
      res.on('data', (d) => body += d);
      res.on('end', () => {
        try { resolve(JSON.parse(body)); } catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
  const pageTarget = targets.find((x) => x.type === 'page' && x.webSocketDebuggerUrl);
  assert.ok(pageTarget, 'Expected an active Chromium page target');
  const client = new CdpClient(pageTarget.webSocketDebuggerUrl);
  await client.send('Page.enable');
  await client.send('Runtime.enable');

  const cleanup = async () => {
    client.close();
    try { proc.kill('SIGKILL'); } catch { }
    await new Promise((r) => setTimeout(r, 150));
    try { server.close(); } catch { }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
  };
  return { client, cleanup };
}

test('断言 1: conversation-details.js 已移除且点击顶栏三点完全保留宿主原生行为', async (t) => {
  assert.equal(fs.existsSync(path.join(ROOT_DIR, 'src/renderer/conversation-details.js')), false);
  const rendererSrc = fs.readFileSync(path.join(ROOT_DIR, 'lib', 'meter-renderer.js'), 'utf8');
  assert.equal(rendererSrc.includes('mountConversationDetails'), false);
  assert.equal(rendererSrc.includes('ag-ws-conversation-details-style'), false);

  const html = `<!doctype html><html><body data-theme="dark">
    <div data-testid="conversation-view">
      <button id="host-more-btn" data-testid="titlebar-more-actions" type="button">...</button>
    </div>
    <script>
      window.__nativeMoreClicks = 0;
      document.getElementById('host-more-btn').addEventListener('click', () => {
        window.__nativeMoreClicks += 1;
      });
      window.contextMeterAPI = {
        getSettings: async () => ({ ok: true }),
        getRuntimeInfo: async () => ({ ok: true, backendVersion: '1.0.18' }),
        scan: async () => ({ ok: true, session: { id: 's1' }, latest: null }),
        getAccountsOverview: async () => ({ ok: true, accounts: [], accountUsageByScope: {} })
      };
    </script>
    <script src="/meter-core.js"></script>
    <script src="/meter-renderer.js"></script>
  </body></html>`;
  const harness = await launchBrowserHarness(t, html);
  if (!harness) return;
  try {
    await new Promise((r) => setTimeout(r, 500));
    const res = await harness.client.evalJson(`
      const btn = document.querySelector('[data-testid="titlebar-more-actions"]');
      btn.click();
      await new Promise(r => setTimeout(r, 100));
      return {
        nativeClicks: window.__nativeMoreClicks,
        drawerCount: document.querySelectorAll('.ag-ws-drawer, .ag-ws-fallback').length
      };
    `);
    assert.equal(res.nativeClicks, 1);
    assert.equal(res.drawerCount, 0);
  } finally {
    await harness.cleanup();
  }
});

test('断言 2 (真 Chromium): Full(标签页) <-> Compact <-> Full(并排) <-> Compact 切换零黑屏、零快切条残留', { timeout: 45000 }, async (t) => {
  const html = `<!doctype html><html><head><style>
    html, body { margin: 0; padding: 0; width: 1440px; height: 900px; background: #141417; color: #ececef; display: flex; }
    #main-col { flex: 1; position: relative; min-width: 0; }
    #overview-panel { width: 320px; height: 900px; background: #1a1a1f; border-left: 1px solid #333; display: none; }
    #overview-panel.is-open { display: block; }
    #aux-panel { width: 640px; height: 900px; display: flex; flex-direction: column; border-left: 1px solid #333; background: #16161b; }
    #aux-panel[hidden] { display: none !important; }
    #aux-strip { height: 36px; display: flex; align-items: center; gap: 6px; padding: 0 8px; border-bottom: 1px solid #2c2c34; }
    #aux-body { flex: 1; position: relative; min-height: 0; display: flex; }
    #host-empty-newtab { flex: 1; background: #18181f; }
  </style></head><body data-theme="dark">
    <div id="main-col">
      <button id="btn-toggle-overview" data-testid="toggle-overview-panel" aria-pressed="false" type="button">Overview</button>
      <button id="btn-toggle-aux" data-testid="toggle-side-panel" aria-pressed="true" type="button">SidePanel</button>
    </div>
    <aside id="overview-panel" data-testid="overview-panel"></aside>
    <section id="aux-panel" data-side-panel-open="true" data-side-panel-focus-scope="true">
      <div id="aux-strip" data-side-panel-strip="true" role="tablist">
        <button type="button" data-testid="side-panel-new-tab-button">+</button>
      </div>
      <div id="aux-body" data-side-panel-body="true">
        <div id="host-empty-newtab" data-testid="side-panel-new-tab-view">New Tab</div>
      </div>
    </section>
    <script>
      window.__auxCloseClicks = 0;
      const ovPanel = document.getElementById('overview-panel');
      const ovBtn = document.getElementById('btn-toggle-overview');
      ovBtn.addEventListener('click', () => {
        const next = !ovPanel.classList.contains('is-open');
        ovPanel.classList.toggle('is-open', next);
        ovBtn.setAttribute('aria-pressed', next ? 'true' : 'false');
      });
      const auxPanel = document.getElementById('aux-panel');
      const auxBtn = document.getElementById('btn-toggle-aux');
      auxBtn.addEventListener('click', () => {
        const nextHidden = !auxPanel.hidden;
        auxPanel.hidden = nextHidden;
        auxPanel.setAttribute('data-side-panel-open', nextHidden ? 'false' : 'true');
        auxBtn.setAttribute('aria-pressed', nextHidden ? 'false' : 'true');
        if (nextHidden) window.__auxCloseClicks += 1;
      });
      localStorage.setItem('ag_display_mode', 'full');
      localStorage.setItem('ag_panel_dock_mode', 'aux');
      window.contextMeterAPI = {
        getSettings: async () => ({ ok: true, displayMode: 'full', panelDockMode: 'aux' }),
        saveSettings: async () => ({ ok: true }),
        getRuntimeInfo: async () => ({ ok: true, backendVersion: '${require('../package.json').version}' }),
        scan: async () => ({ ok: true, session: { id: 's-mode-test' }, latest: { actual: 12000, budget: 200000 } }),
        getAccountsOverview: async () => ({ ok: true, accounts: [], accountUsageByScope: {} })
      };
    </script>
    <script src="/meter-core.js"></script>
    <script src="/meter-renderer.js"></script>
  </body></html>`;
  const harness = await launchBrowserHarness(t, html);
  if (!harness) return;
  try {
    for (let i = 0; i < 50; i++) {
      const ready = await harness.client.evalJson('Boolean(document.getElementById("ag-context-meter") && (window.__AGContextMeterDebug || window.__AGContextMeter))');
      if (ready) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    await new Promise((r) => setTimeout(r, 200));
    const check = await harness.client.evalJson(`
      const api = window.__AGContextMeterDebug || window.__AGContextMeter;
      const qsCheck = () => document.querySelectorAll('#ag-aux-quick-switch-bar, .ag-aux-qs-bar').length;
      const occludedCheck = () => document.querySelectorAll('[data-ag-aux-native-occluded="true"]').length;
      const hostNode = document.getElementById('ag-context-meter');
      // 模拟完整模式停靠辅助栏 -> 切回精简模式
      if (api && typeof api.setDisplayMode === 'function') {
        api.setDisplayMode('compact', { persist: false });
      }
      await new Promise(r => setTimeout(r, 220));
      const compactShell = () => {
        const rect = hostNode.getBoundingClientRect();
        return {
          hidden: hostNode.hidden,
          carrier: hostNode.getAttribute('data-compact-hover-carrier'),
          onBody: hostNode.parentElement === document.body,
          width: rect.width,
          height: rect.height,
          pointerEvents: getComputedStyle(hostNode).pointerEvents
        };
      };
      const afterCompact1 = {
        shell: compactShell(),
        qsBars: qsCheck(),
        occluded: occludedCheck(),
        shadowQsBars: hostNode?.shadowRoot ? hostNode.shadowRoot.querySelectorAll('#ag-aux-quick-switch-bar, .ag-aux-qs-bar').length : 0,
        auxHidden: document.getElementById('aux-panel').hidden,
        auxCloseClicks: window.__auxCloseClicks
      };
      // 切回完整模式 -> 校验 #fsp-root 恢复可见 -> 再切回精简模式
      let afterFull = null;
      if (api && typeof api.setDisplayMode === 'function') {
        api.setDisplayMode('full', { persist: false });
        if (typeof api.showPanel === 'function') api.showPanel('context');
        await new Promise(r => setTimeout(r, 150));
        const fspRoot = hostNode?.shadowRoot?.getElementById('fsp-root') || null;
        const panelEl = hostNode?.shadowRoot?.getElementById('panel') || null;
        afterFull = {
          carrier: hostNode.hasAttribute('data-compact-hover-carrier'),
          hostHidden: Boolean(hostNode && hostNode.hidden),
          fspRootExists: Boolean(fspRoot),
          fspRootHidden: Boolean(fspRoot && fspRoot.hidden),
          panelHidden: Boolean(panelEl && panelEl.hidden)
        };
        api.setDisplayMode('compact', { persist: false });
      }
      await new Promise(r => setTimeout(r, 220));
      const afterCompact2 = {
        shell: compactShell(),
        qsBars: qsCheck(),
        occluded: occludedCheck(),
        shadowQsBars: hostNode?.shadowRoot ? hostNode.shadowRoot.querySelectorAll('#ag-aux-quick-switch-bar, .ag-aux-qs-bar').length : 0
      };
      return { afterCompact1, afterFull, afterCompact2 };
    `);
    // v1.0.64 keeps the host mounted for hover cards. It must not take
    // space or intercept clicks when switching back from either full layout.
    const compact = { hidden: false, carrier: 'true', onBody: true, width: 0, height: 0, pointerEvents: 'none' };
    assert.deepEqual(check.afterCompact1.shell, compact);
    assert.equal(check.afterCompact1.qsBars, 0);
    assert.equal(check.afterCompact1.shadowQsBars, 0);
    assert.equal(check.afterCompact1.occluded, 0);
    assert.ok(check.afterFull, '切回完整模式后应返回可见性检查结果');
    assert.equal(check.afterFull.hostHidden, false, '切回完整模式后宿主容器应可见');
    assert.equal(check.afterFull.fspRootExists, true, '切回完整模式后 #fsp-root 应存在');
    assert.equal(check.afterFull.fspRootHidden, false, '切回完整模式后 #fsp-root 必须恢复可见（不能残留 hidden=true）');
    assert.equal(check.afterFull.carrier, false);
    assert.deepEqual(check.afterCompact2.shell, compact);
    assert.equal(check.afterCompact2.qsBars, 0);
    assert.equal(check.afterCompact2.shadowQsBars, 0);
    assert.equal(check.afterCompact2.occluded, 0);
  } finally {
    await harness.cleanup();
  }
});

test('断言 3: 全新默认配置开启高频生产力功能并默认关闭渲染特效与预测类', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1018-defaults-'));
  try {
    const s = collector.getPluginSettings({ stateDir: tmpDir });
    assert.equal(s.ok, true);
    assert.equal(s.sidebarAccountWidgetEnabled, true);
    assert.equal(s.profileHomeEnabled, true);
    assert.equal(s.codeCollapseEnabled, true);
    assert.equal(s.sidebarQuickPinEnabled, true);
    assert.equal(s.fileLinkContextMenuEnabled, true);
    assert.equal(s.sidebarContextMenuMode, 'enhanced');
    assert.equal(s.showComposerQuotaSummary, true);
    assert.equal(s.showTurnFooterStats, true);

    assert.equal(s.composerGlow.enabled, false);
    assert.equal(s.dynamicBg.dynamicBgEnabled, false);
    assert.equal(s.typingPredictionFx.enabled, false);
    assert.equal(s.typingPredictionFx.predictEnabled, false);
    assert.equal(s.radialOrbEnabled, false);
    assert.equal(s.nextPromptEnabled, false);
    assert.equal(s.sessionFourViewsEnabled, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

function settingsFixture(bootstrap = '') {
  return `<!doctype html><html><head><style>
    html, body { margin: 0; padding: 0; width: 1280px; height: 820px; background: #141417; color: #ececef; font-family: system-ui, sans-serif; }
    #settings-modal { position: fixed; inset: 40px 80px; display: flex; flex-direction: column; border-radius: 14px; background: #18181b; border: 1px solid #303038; overflow: hidden; }
    #settings-split { display: flex; flex: 1; min-height: 0; }
    #settings-sidebar { width: 220px; border-right: 1px solid #2b2b33; padding: 14px 8px; display: flex; flex-direction: column; gap: 4px; }
    #settings-nav-list { display: flex; flex-direction: column; gap: 4px; }
    #settings-right { flex: 1; min-width: 0; min-height: 0; position: relative; display: flex; flex-direction: column; }
    #native-close { position: absolute; top: 14px; right: 14px; width: 28px; height: 28px; z-index: 20; }
    .native-nav-btn { text-align: left; padding: 8px 10px; border-radius: 8px; border: 0; background: transparent; color: #ddd; cursor: pointer; }
  </style></head><body data-theme="dark">
    <div id="settings-modal" role="dialog" aria-modal="true" aria-label="Settings">
      <div id="settings-split">
        <aside id="settings-sidebar">
          <div id="settings-nav-list" role="tablist">
            <button id="settings-nav-item-general" class="native-nav-btn" role="tab" aria-selected="true" type="button">General</button>
            <button id="settings-nav-item-browser" class="native-nav-btn" role="tab" aria-selected="false" type="button">Browser</button>
          </div>
        </aside>
        <div id="settings-right">
          <button id="native-close" aria-label="Close" type="button">×</button>
          <div id="native-general-content">General Settings</div>
        </div>
      </div>
    </div>
    <script>
      window.contextMeterAPI = {
        getSettings: async () => ({ ok: true, panelLanguage: 'zh-CN', ...window.__AGContextMeterSettings }),
        saveSettings: async () => ({ ok: true }),
        getRuntimeInfo: async () => ({ ok: true, backendVersion: '1.0.18' }),
        scan: async () => ({ ok: true, session: { id: 's-set' }, latest: null }),
        getAccountsOverview: async () => ({
          ok: true,
          accounts: [
            {
              accountId: 'acc-a',
              accountScopeKey: 'demo_a@example.com',
              email: 'maya.pro@example.com',
              capabilities: ['Gemini 4 Neon', 'Claude 5.5', 'Gemini 4 Hydrogen'],
              name: 'Demo A',
              isActive: true,
              tierCode: 'PRO',
              tierName: 'Google AI Pro',
              quotaSnapshot: {
                pools: ['shared_gemini_main', 'shared_3p_pool'].map(poolKey => ({
                  poolKey,
                  buckets: ['5h', 'weekly'].map(windowKey => ({
                    windowKey, remainingFraction: 0.85, resetAtMs: Date.now() + 7200000
                  }))
                }))
              }
            }
          ],
          accountUsageByScope: {
            'demo_a@example.com': { totalApiCostUsd: 42.5, rolling7dApiCostUsd: 18.2, todayApiCostUsd: 3.1, poolWindows: {} }
          }
        })
      };
      ${bootstrap}
    </script>
    <script src="/meter-core.js"></script>
    <script src="/meter-renderer.js"></script>
  </body></html>`;
}

test('断言 4 (真 Chromium): Settings 含账单的 4 个插件导航、唯一外层单滚动条、零裁切且模型页无冗余下拉与病句标点', { timeout: 45000 }, async (t) => {
  const harness = await launchBrowserHarness(t, settingsFixture());
  if (!harness) return;
  try {
    await waitForSettingsPage(harness.client);
    const report = await harness.client.evalJson(`
      const navBtns = Array.from(document.querySelectorAll('#settings-nav-list button[id^="ag-cm-host-settings"]'));
      const navIds = navBtns.map(b => b.id);

      const inspectScrollLayers = (pageId) => {
        const page = document.getElementById(pageId);
        if (!page) return null;
        const sr = page.shadowRoot;
        const pageOverflowY = getComputedStyle(page).overflowY;
        const hostStyle = sr ? getComputedStyle(page) : null;
        const innerPage = sr ? sr.querySelector('.ag-ns-page') : page.querySelector('.ag-ns-page');
        const innerOverflowY = innerPage ? getComputedStyle(innerPage).overflowY : null;
        let extraScrollContainers = 0;
        if (sr) {
          for (const node of Array.from(sr.querySelectorAll('*'))) {
            if (node.classList?.contains('ag-ns-dd-menu')) continue;
            const st = getComputedStyle(node);
            if ((st.overflowY === 'auto' || st.overflowY === 'scroll') && node.scrollHeight > node.clientHeight + 2) {
              extraScrollContainers += 1;
            }
          }
        }
        return { pageOverflowY, innerOverflowY, extraScrollContainers, visible: !page.hidden };
      };

      // 1. 打开 Context Viewer 主设置页
      document.getElementById('ag-cm-host-settings-nav')?.click();
      await new Promise(r => setTimeout(r, 250));
      const settingsCheck = inspectScrollLayers('ag-cm-host-settings-page');
      const settingsSr = document.getElementById('ag-cm-host-settings-page')?.shadowRoot;
      const flatTabCount = settingsSr ? settingsSr.querySelectorAll('[data-ag-ns-flat-trigger]').length : 0;
      const hubHidden = settingsSr ? Boolean(settingsSr.getElementById('ag-ns-hub')?.hidden) : false;

      const host = document.getElementById('ag-cm-host-settings-page');
      const tabs = settingsSr.getElementById('ag-ns-flat-tabs');
      const safeTop = host.getBoundingClientRect().top;
      host.scrollTop = host.scrollHeight;
      await new Promise(r => requestAnimationFrame(r));
      const stickyTop = tabs.getBoundingClientRect().top - safeTop;
      const activeTab = () => settingsSr.querySelector('[data-ag-ns-flat-trigger][aria-selected="true"]');
      const step = key => activeTab().dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key }));
      step('ArrowRight');
      const keyboardTab = activeTab().dataset.agNsFlatTrigger;
      const movedFocus = settingsSr.activeElement === activeTab();
      settingsSr.getElementById('ag-ns-root').dir = 'rtl';
      step('ArrowLeft');
      const rtlTab = activeTab().dataset.agNsFlatTrigger;
      const focusStops = tabs.querySelectorAll('[tabindex="0"]').length;
      const opaque = getComputedStyle(host).backgroundColor;
      host.setAttribute('data-theme', 'light');
      host.setAttribute('data-panel-tone', 'light');
      const lightSurface = getComputedStyle(host).backgroundColor;

      // 2. 打开 账号与额度 页
      document.getElementById('ag-cm-host-settings-accounts-nav')?.click();
      await new Promise(r => setTimeout(r, 250));
      const accountsCheck = inspectScrollLayers('ag-cm-host-accounts-page');
      const accPage = document.getElementById('ag-cm-host-accounts-page');
      const accSr = accPage?.shadowRoot;
      const viewToggle = accSr?.querySelector('[data-ac-view="cards"]');
      const accRect = accPage?.getBoundingClientRect();
      const toggleRect = viewToggle?.getBoundingClientRect();
      const toggleNotClipped = Boolean(accRect && toggleRect && toggleRect.width > 0 && toggleRect.right <= accRect.right + 1);

      const poolTitles = Array.from(accSr.querySelectorAll('.ag-ac-pool-name'), el => el.textContent);
      const avatar = accSr.querySelector('.ag-ac-item .ag-ac-avatar-ring')?.getBoundingClientRect();
      const roundAvatar = avatar?.width > 0 && Math.abs(avatar.width - avatar.height) < 1;
      const noPoolClipping = [760, 590, 360].every(width => {
        accPage.style.maxWidth = width + 'px';
        return [...accSr.querySelectorAll('.ag-ac-pool-name, .ag-ac-id-email-text')].every(el => {
          const a = el.getBoundingClientRect();
          const owner = el.closest('.ag-ac-pool-capsule, .ag-ac-id-cell').getBoundingClientRect();
          return a.width > 0 && el.scrollWidth <= el.clientWidth + 1 && a.right <= owner.right + 1 && a.left >= owner.left - 1;
        });
      });

      // 3. 打开 模型设置 页
      document.getElementById('ag-cm-host-settings-models-nav')?.click();
      await new Promise(r => setTimeout(r, 250));
      const modelsCheck = inspectScrollLayers('ag-cm-host-models-page');
      const mdSr = document.getElementById('ag-cm-host-models-page')?.shadowRoot;
      const deadToolbarCount = mdSr ? mdSr.querySelectorAll('#ctx-models-toolbar, #ctx-model-dropdown-wrap').length : 0;
      const formulaText = mdSr?.getElementById('ctx-cap-formula')?.textContent || '';
      const customInp = mdSr?.getElementById('ctx-custom-limit-input');
      const customInpRect = customInp?.getBoundingClientRect();
      const customInpVisible = Boolean(customInpRect && customInpRect.width > 0 && customInpRect.height > 0);

      return {
        stickyTop, keyboardTab, movedFocus, rtlTab, focusStops, opaque, lightSurface,
        poolTitles, noPoolClipping, roundAvatar,
        navIds,
        settingsCheck,
        flatTabCount,
        hubHidden,
        accountsCheck,
        toggleNotClipped,
        modelsCheck,
        deadToolbarCount,
        hasBadPunctuation: formulaText.includes('。；'),
        customInpVisible
      };
    `);

    assert.deepEqual(report.navIds, [
      'ag-cm-host-settings-nav',
      'ag-cm-host-settings-accounts-nav',
      'ag-cm-host-settings-models-nav',
      'ag-cm-host-settings-usage-billing-nav'
    ], '宿主左侧栏应包含设置、账号、模型和用量账单四个一级入口');
    assert.ok(report.stickyTop >= 12 && report.stickyTop <= 20, '长页滚动后分类栏应停靠在安全区');
    assert.equal(report.keyboardTab, 'sidebar');
    assert.equal(report.movedFocus, true);
    assert.equal(report.rtlTab, 'visual');
    assert.equal(report.focusStops, 1);
    assert.equal(report.opaque, 'rgb(24, 24, 24)');
    assert.equal(report.lightSurface, 'rgb(255, 255, 255)');
    assert.deepEqual(report.poolTitles, ['Gemini 5H', 'Claude / GPT 5H', 'Gemini 7D', 'Claude / GPT 7D']);
    assert.equal(report.noPoolClipping, true);
    assert.equal(report.roundAvatar, true);
    assert.equal(report.flatTabCount, 5);
    assert.equal(report.hubHidden, true);
    assert.equal(report.settingsCheck.pageOverflowY, 'auto');
    assert.equal(report.settingsCheck.innerOverflowY, 'visible');
    assert.equal(report.settingsCheck.extraScrollContainers, 0);
    assert.equal(report.accountsCheck.pageOverflowY, 'auto');
    assert.equal(report.accountsCheck.innerOverflowY, 'visible');
    assert.equal(report.accountsCheck.extraScrollContainers, 0);
    assert.equal(report.toggleNotClipped, true);
    assert.equal(report.modelsCheck.pageOverflowY, 'auto');
    assert.equal(report.modelsCheck.innerOverflowY, 'visible');
    assert.equal(report.modelsCheck.extraScrollContainers, 0);
    assert.equal(report.deadToolbarCount, 0);
    assert.equal(report.hasBadPunctuation, false);
    assert.equal(report.customInpVisible, true);
  } finally {
    await harness.cleanup();
  }
});

function contrastRatio(fg, bg) {
  const luminance = rgb => rgb.match(/[\d.]+/g).slice(0, 3)
    .map(x => Number(x) / 255)
    .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  const [dark, light] = [luminance(fg), luminance(bg)].sort((a, b) => a - b);
  return (light + 0.05) / (dark + 0.05);
}

async function waitForSettingsPage(client) {
  for (let i = 0; i < 150; ++i) {
    try {
      if (await client.evalJson('return Boolean(document.getElementById("ag-cm-host-settings-nav") && (window.__AGContextMeterDebug || window.__AGContextMeter))')) return;
    } catch (err) {
      if (!/context was destroyed|Cannot find context/i.test(err.message)) throw err;
    }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.fail('Renderer did not mount its settings page');
}

test('#350: open settings follow same-mode presets and CSS without a focus change', { timeout: 30000 }, async (t) => {
  const html = settingsFixture(`
    window.themeReply = { ok: true, seedsDark: { background: '#2e3440', foreground: '#d8dee9' } };
    window.__AGHostThemeConfig = window.themeReply;
    window.contextMeterAPI.hostTheme = async () => window.themeReply;
  `);
  const harness = await launchBrowserHarness(t, html);
  if (!harness) return;
  try {
    await waitForSettingsPage(harness.client);
    const samples = await harness.client.evalJson(`
      const waitFor = async condition => {
        for (let i = 0; i < 100 && !condition(); ++i) await new Promise(r => setTimeout(r, 30));
      };
      document.getElementById('ag-cm-host-settings-nav').click();
      const page = document.getElementById('ag-cm-host-settings-page');
      const inner = page.shadowRoot.querySelector('.ag-ns-page');
      const sample = () => [getComputedStyle(page).backgroundColor, getComputedStyle(inner).color];
      const initial = sample();
      document.getElementById('ag-cm-host-settings-usage-billing-nav').click();
      const billing = () => {
        const content = document.getElementById('ag-cm-host-usage-billing-page')?.shadowRoot?.querySelector('.ub');
        return content && [getComputedStyle(content).backgroundColor, getComputedStyle(content).color];
      };
      await waitFor(() => billing()?.[0] === initial[0]);
      const billingInitial = billing();
      window.themeReply = { ok: true, seedsDark: { background: '#002b36', foreground: '#eee8d5' } };
      const style = document.createElement('style');
      style.textContent = ':root { --background:#002b36; }';
      document.head.appendChild(style);
      await waitFor(() => sample()[0] === 'rgb(0, 43, 54)');
      await waitFor(() => billing()?.[0] === 'rgb(0, 43, 54)');
      const billingChanged = billing();
      document.getElementById('ag-cm-host-settings-nav').click();
      const changed = sample();
      window.themeReply = { ok: true, seedsDark: { background: '#181818', backgroundSource: 'app_storage' } };
      window.dispatchEvent(new CustomEvent('ag-host-theme-config-updated', { detail: window.themeReply }));
      document.documentElement.style.setProperty('--background', '#202e44');
      await waitFor(() => sample()[0] === 'rgb(32, 46, 68)');
      return { initial, changed, billingInitial, billingChanged, css: sample() };
    `);
    assert.deepEqual(samples.initial, ['rgb(46, 52, 64)', 'rgb(216, 222, 233)']);
    assert.deepEqual(samples.changed, ['rgb(0, 43, 54)', 'rgb(238, 232, 213)']);
    assert.deepEqual(samples.billingInitial, samples.initial);
    assert.deepEqual(samples.billingChanged, samples.changed);
    assert.equal(samples.css[0], 'rgb(32, 46, 68)');
  } finally {
    await harness.cleanup();
  }
});

for (const [theme, panelBg, expected, restored] of [
  ['dark', '#ffffff', ['rgb(255, 255, 255)', 'rgb(24, 24, 27)'], ['rgb(46, 52, 64)', 'rgb(216, 222, 233)']],
  ['light', '#101010', ['rgb(16, 16, 16)', 'rgb(236, 236, 239)'], ['rgb(245, 245, 245)', 'rgb(56, 58, 66)']]
]) {
  test('#350: settings contrast and clearing a manual surface in ' + theme, { timeout: 30000 }, async (t) => {
    const html = settingsFixture(`
      document.documentElement.dataset.theme = document.body.dataset.theme = '${theme}';
      for (const key of ['--background', '--card', '--secondary', '--muted']) {
        document.documentElement.style.setProperty(key, '${theme}' === 'light' ? '#f5f5f5' : '#2e3440');
      }
      window.__AGHostThemeConfig = {
        ok: true,
        seedsDark: { background: '#2e3440', foreground: '#d8dee9', card: '#3b4252' },
        seedsLight: { background: '#f5f5f5', foreground: '#383a42', card: '#f1f1f1' }
      };
      window.__AGContextMeterSettings = { ok: true, uiPreferences: { customColors: { panelBg: '${panelBg}' } } };
      window.contextMeterAPI.hostTheme = async () => window.__AGHostThemeConfig;
    `);
    const harness = await launchBrowserHarness(t, html);
    if (!harness) return;
    try {
      await waitForSettingsPage(harness.client);
      const samples = await harness.client.evalJson(`
        const api = () => window.__AGContextMeterDebug || window.__AGContextMeter;
        const nav = () => document.getElementById('ag-cm-host-settings-nav');
        const waitFor = async condition => {
          for (let i = 0; i < 150 && !condition(); i++) await new Promise(r => setTimeout(r, 30));
        };
        nav().click();
        const page = document.getElementById('ag-cm-host-settings-page');
        const sample = () => [
          getComputedStyle(page).backgroundColor,
          getComputedStyle(page.shadowRoot.querySelector('.ag-ns-page')).color
        ];
        await waitFor(() => sample()[0] === '${expected[0]}');
        const manual = sample();
        const meter = document.getElementById('ag-context-meter');
        const tip = meter.shadowRoot.getElementById('context-tooltip');
        const tooltip = [getComputedStyle(tip.querySelector('.ctx-tip-pct')).color, getComputedStyle(tip).backgroundColor];
        const controls = ['.ag-ns-btn:not(.is-primary)', '.ag-ns-dd-trigger'].map(selector => {
          const css = getComputedStyle(page.shadowRoot.querySelector(selector));
          return [css.color, css.backgroundColor];
        });
        document.getElementById('ag-cm-host-settings-usage-billing-nav').click();
        const billing = () => {
          const el = document.getElementById('ag-cm-host-usage-billing-page')?.shadowRoot?.querySelector('.ub');
          const cs = el && getComputedStyle(el);
          return cs && [cs.backgroundColor, cs.color, cs.colorScheme];
        };
        await waitFor(() => !!billing());
        const beforeClear = billing();
        api().setCustomColor('panelBg', '#777777');
        await waitFor(() => billing()?.[0] === 'rgb(119, 119, 119)');
        const middle = billing();
        const menu = document.getElementById('ag-cm-host-usage-billing-page').shadowRoot.querySelector('.ub');
        const menuColor = getComputedStyle(menu).getPropertyValue('--menu').trim();
        api().setCustomColor('panelBg', '');
        await waitFor(() => billing()?.[0] === '${restored[0]}');
        const afterClear = billing();
        nav().click();
        await waitFor(() => sample()[0] === '${restored[0]}');
        return { manual, controls, tooltip, cleared: sample(), beforeClear, middle, menuColor, afterClear };
      `);
      assert.deepEqual(samples.manual, expected);
      assert.ok(contrastRatio(...samples.tooltip) >= 4.5, samples.tooltip.join(' on '));
      for (const [fg, bg] of samples.controls) {
        assert.ok(contrastRatio(fg, bg) >= 4.5, fg + ' on ' + bg);
      }
      assert.deepEqual(samples.beforeClear, [...expected, theme === 'dark' ? 'light' : 'dark']);
      assert.deepEqual(samples.middle, ['rgb(119, 119, 119)', 'rgb(0, 0, 0)', 'light']);
      assert.match(samples.menuColor, /^#fff(?:fff)?$/i);
      assert.deepEqual(samples.afterClear, [...restored, theme]);
      assert.deepEqual(samples.cleared, restored);
    } finally {
      await harness.cleanup();
    }
  });
}

test('断言 5: 多账号配额严禁跨号/手选档位篡改、支持本周期账本与API价值倒推、PRO徽章无1x前缀', () => {
  const nowMs = Date.now();
  const resetWeeklyMs = nowMs + 5 * 86400000;
  const accounts = [
    {
      accountScopeKey: 'acct_a_20x',
      email: 'a@example.com',
      tierCode: 'ULTRA',
      tierName: 'Google AI Ultra 20x',
      multiplier: 20,
      quotaSnapshot: {
        pools: [{
          poolKey: 'shared_gemini_main',
          buckets: [{
            windowKey: 'weekly',
            remainingFraction: 0.5,
            resetAtMs: resetWeeklyMs,
            tokenEstimate: { estTotalTokens: 653600000, estRemainingTokens: 326800000, estSource: 'calibrated', sampleCount: 4 }
          }]
        }]
      }
    },
    {
      accountScopeKey: 'acct_b_5x',
      email: 'b@example.com',
      tierCode: 'ULTRA',
      tierName: 'Google AI Ultra 5x',
      multiplier: 5,
      quotaSnapshot: {
        pools: [{
          poolKey: 'shared_gemini_main',
          buckets: [{
            windowKey: 'weekly',
            remainingFraction: 1.0,
            resetAtMs: resetWeeklyMs
          }]
        }]
      }
    },
    {
      accountScopeKey: 'acct_c_ledger',
      email: 'c@example.com',
      tierCode: 'PRO',
      tierName: 'Google AI Pro',
      quotaSnapshot: {
        pools: [{
          poolKey: 'shared_gemini_main',
          buckets: [{
            windowKey: 'weekly',
            remainingFraction: 0.9,
            resetAtMs: resetWeeklyMs
          }]
        }]
      }
    }
  ];

  // 后端基于账本真实调用聚合 API 价值与当前配额周期账本消耗
  const usageSummary = collector.computeAccountApiUsageSummary(accounts, {
    nowMs,
    calls: [
      {
        accountScopeKey: 'acct_a_20x',
        model: 'gemini-3.8-flash',
        inputTokens: 180000000,
        outputTokens: 20000000,
        totalTokens: 200000000,
        costUsd: 80.0,
        timestampMs: nowMs - 7200 * 1000
      },
      {
        accountScopeKey: 'acct_c_ledger',
        model: 'gemini-3.8-flash',
        inputTokens: 40000000,
        outputTokens: 5000000,
        totalTokens: 45000000,
        costUsd: 12.5,
        timestampMs: nowMs - 3600 * 1000
      }
    ]
  });

  assert.equal(usageSummary['acct_c_ledger'].totalApiCostUsd, 12.5);
  assert.equal(usageSummary['acct_c_ledger'].rolling7dApiCostUsd, 12.5);
  assert.equal(usageSummary['acct_c_ledger'].poolWindows['shared_gemini_main::weekly'].windowLedgerTokens, 45000000);
  assert.equal(usageSummary['acct_c_ledger'].poolWindows['shared_gemini_main::weekly'].windowCostUsd, 12.5);

  const calIndex = contextSettingsUi.buildAccountsTokenCalibrationIndex(accounts, {
    nowMs,
    accountUsageByScope: usageSummary
  });
  assert.equal(calIndex.byTier, undefined, '必须彻底移除跨账号 byTier 借用索引');

  // 账号 A 实测桶在显式 remUsd=null 时必须按本号实测单价算出正的剩余 API 价值（严防 Number(null)===0 退化为 $0.00）
  const estA = contextSettingsUi.resolveAccountBarTokenEstimate(
    accounts[0],
    { barKey: 'gemini:7d', hasVal: true, pct: 50, isIncomplete: false, assumedReset: false },
    accounts[0].quotaSnapshot.pools[0].buckets[0],
    accounts[0].quotaSnapshot.pools[0],
    calIndex,
    'zh-CN'
  );
  assert.equal(estA.estTotalTokens, 653600000);
  assert.equal(estA.estRemainingTokens, 326800000);
  assert.ok(estA.estRemainingApiUsd > 100 && estA.estTotalApiUsd > 200, `账号 A 剩余/满池 API 价值应大于 $100/$200 (实际: ${estA.estRemainingApiUsd}/${estA.estTotalApiUsd})`);
  assert.equal(estA.text.includes('$0.00'), false, `账号 A 剩余 API 价值文案严禁误显 $0.00 (实际: ${estA.text})`);

  // 账号 B（5x Ultra，无本机样本）必须严格返回 uncalibrated，绝不能借用账号 A 的 653.6M
  const estB = contextSettingsUi.resolveAccountBarTokenEstimate(
    accounts[1],
    { barKey: 'gemini:7d', hasVal: true, pct: 100, isIncomplete: false, assumedReset: false },
    accounts[1].quotaSnapshot.pools[0].buckets[0],
    accounts[1].quotaSnapshot.pools[0],
    calIndex,
    'zh-CN'
  );
  assert.equal(estB.source, 'uncalibrated');
  assert.equal(estB.isTierRef, false);
  assert.equal(estB.estRemainingTokens, null);
  assert.equal(estB.estTotalTokens, null);
  assert.equal(estB.text, '待本机消耗后倒推');

  // 账号 C 本周期消耗 45M Token / $12.50 且配额剩 90%（下降 10%）-> 满池 450M / $125, 剩余 405M / $112.5
  const estCBefore = contextSettingsUi.resolveAccountBarTokenEstimate(
    accounts[2],
    { barKey: 'gemini:7d', hasVal: true, pct: 90, isIncomplete: false, assumedReset: false },
    accounts[2].quotaSnapshot.pools[0].buckets[0],
    accounts[2].quotaSnapshot.pools[0],
    calIndex,
    'zh-CN'
  );
  assert.equal(estCBefore.source, 'window_ledger');
  assert.equal(estCBefore.estTotalTokens, 450000000);
  assert.equal(estCBefore.estRemainingTokens, 405000000);
  assert.equal(estCBefore.estTotalApiUsd, 125);
  assert.equal(estCBefore.estRemainingApiUsd, 112.5);

  // 手动切换套餐 override（free -> pro -> ultra_5x -> ultra_20x）前后，剩余与满池 Token 严格 100% 不变
  for (const ov of ['free', 'pro', 'ultra_5x', 'ultra_20x']) {
    const mutatedAcc = { ...accounts[2], planTierOverride: ov, tierCode: ov.toUpperCase() };
    const estAfter = contextSettingsUi.resolveAccountBarTokenEstimate(
      mutatedAcc,
      { barKey: 'gemini:7d', hasVal: true, pct: 90, isIncomplete: false, assumedReset: false },
      accounts[2].quotaSnapshot.pools[0].buckets[0],
      accounts[2].quotaSnapshot.pools[0],
      calIndex,
      'zh-CN'
    );
    assert.equal(estAfter.estRemainingTokens, estCBefore.estRemainingTokens);
    assert.equal(estAfter.estTotalTokens, estCBefore.estTotalTokens);
  }

  // PRO 徽章严禁带 1x 前缀
  const proVisual = planRedesign.resolveAccountVisualTierMeta({ tierCode: 'PRO', tierName: 'Google AI Pro' }, null, null);
  assert.equal(proVisual.badgeLabel, 'PRO');
  assert.equal(proVisual.badgeLabel.includes('1x'), false);
});

test('断言 6: Windows 归一化小写 targetKey 与旧版大小写敏感原版备份文件回退兼容', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1018-targetkey-'));
  try {
    const winMixedPath = 'C:\\Users\\Alice\\AppData\\Local\\Programs\\Antigravity\\resources\\app.asar';
    const winLowerPath = 'c:\\users\\alice\\appdata\\local\\programs\\antigravity\\resources\\app.asar';
    const normKey = asarEngine.computeAsarTargetKey(winMixedPath, 'win32');
    const normKeyLower = asarEngine.computeAsarTargetKey(winLowerPath, 'win32');
    const legacyKey = asarEngine.computeLegacyCaseSensitiveAsarTargetKey(winMixedPath);

    assert.equal(normKey, normKeyLower);
    assert.notEqual(normKey, legacyKey);

    const legacyBackupFile = path.join(tmpDir, `app-2.39.0-${legacyKey}-base.asar`);
    fs.writeFileSync(legacyBackupFile, 'clean-legacy-backup', 'utf8');

    const resolved = asarEngine.resolveExistingBaseBackupPath(tmpDir, '2.39.0', winMixedPath, fs, 'win32');
    assert.equal(resolved.usedLegacyFallback, true);
    assert.equal(resolved.backupPath, legacyBackupFile);
    assert.equal(resolved.targetKey, normKey);
    assert.equal(resolved.legacyTargetKey, legacyKey);

    // 当规范新路径存在时优先命中新路径
    const primaryFile = path.join(tmpDir, `app-2.39.0-${normKey}-base.asar`);
    fs.writeFileSync(primaryFile, 'clean-new-backup', 'utf8');
    const resolvedPrimary = asarEngine.resolveExistingBaseBackupPath(tmpDir, '2.39.0', winMixedPath, fs, 'win32');
    assert.equal(resolvedPrimary.usedLegacyFallback, false);
    assert.equal(resolvedPrimary.backupPath, primaryFile);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

for (const [hostTheme, other, expected] of [
  ['dark', 'light', 'rgb(255, 255, 255)'], ['light', 'dark', 'rgb(24, 24, 24)']
]) {
  test('#350: neutral ' + other + ' settings stay readable over a ' + hostTheme + ' host', { timeout: 30000 }, async t => {
    const html = settingsFixture(`
      document.documentElement.dataset.theme = document.body.dataset.theme = '${hostTheme}';
      for (const key of ['--background', '--card', '--secondary', '--input', '--muted']) {
        document.documentElement.style.setProperty(key, '${hostTheme}' === 'dark' ? '#181818' : '#ffffff');
      }
      document.documentElement.style.setProperty('--border', '${hostTheme}' === 'dark' ? '#ffffff24' : '#0000001f');
      window.__AGHostThemeConfig = { ok: true, seedsDark: {}, seedsLight: {} };
      window.contextMeterAPI.hostTheme = async () => window.__AGHostThemeConfig;
    `);
    const harness = await launchBrowserHarness(t, html);
    if (!harness) return;
    try {
      await waitForSettingsPage(harness.client);
      const sample = await harness.client.evalJson(`
        const api = window.__AGContextMeterDebug || window.__AGContextMeter;
        document.getElementById('ag-cm-host-settings-nav').click();
        api.setThemeModeForTest('${other}');
        const page = document.getElementById('ag-cm-host-settings-page');
        for (let i = 0; i < 80 && page.getAttribute('data-theme') !== '${other}'; i++) {
          await new Promise(resolve => setTimeout(resolve, 25));
        }
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const css = selector => getComputedStyle(page.shadowRoot.querySelector(selector));
        return {
          mode: page.getAttribute('data-theme'), surface: getComputedStyle(page).backgroundColor,
          text: css('.ag-ns-page').color, button: css('.ag-ns-btn:not(.is-primary)').backgroundColor,
          border: getComputedStyle(page).getPropertyValue('--ag-host-border').trim(),
          input: css('.ag-ns-dd-trigger').backgroundColor
        };
      `);
      assert.match(sample.border, /^#[a-f0-9]{6}$/i);
      assert.notEqual(sample.border, other === 'light' ? '#ffffff' : '#181818');
      assert.equal(sample.mode, other);
      assert.equal(sample.surface, expected);
      for (const [fg, bg] of [[sample.text, sample.surface], [sample.text, sample.button], [sample.text, sample.input]]) {
        assert.ok(contrastRatio(fg, bg) >= 4.5, fg + ' on ' + bg);
      }
    } finally {
      await harness.cleanup();
    }
  });
}
