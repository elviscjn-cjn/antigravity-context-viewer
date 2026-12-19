'use strict';

/**
 * v1.0.63 宿主原生融合 UI 专项验收测试：
 * 1. 设置页左侧导航独立分类 `Context Viewer`（#ag-cm-host-settings-group-header）：
 *    - 新版多分组侧栏（首选项 / 智能体 / 跟随系统 / 项目列表）：不混在智能体下，位于 跟随系统(环境) 下方、项目列表 上方；
 *    - 1:1 克隆宿主分类小标题 className / fontSize / fontWeight / color / padding / marginTop；
 *    - 4 项插件导航（Context Viewer / 账号与额度 / 模型提供方 / 使用情况和计费）按序排在该分类下；
 *    - 支持搜索时隐藏恢复 + 扁平分组标题 + 旧版无标题降级 + dispose() 完整移除。
 * 2. 模型下拉菜单底部「模型提供方」3 项根治：
 *    - 去掉右侧「配置 / Configure」文字，只保留与上方「查看用量明细」行 1:1 对齐的细右箭头；
 *    - 字体/颜色/间距/圆角/行高/图标/右箭头与上方原生行严格对齐；
 *    - 即使 Preload 抢先挂载了无回调的 window.__CV_MODEL_ICONS_HANDLE__，点击「模型提供方」或派发 cv:open-external-models-settings 仍能关闭模型弹层并精准打开宿主设置「模型提供方」页，且 dispose() 干净卸载监听。
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const { findBrowserExecutable, CdpClient, waitForPageReady, CURRENT_PKG_VERSION } = require('./host-settings-browser-fixture');
const modelIcons = require('../lib/model-icons.js');

const ROOT = path.resolve(__dirname, '..');
const CORE_PATH = path.join(ROOT, 'lib', 'meter-core.js');
const RENDERER_PATH = path.join(ROOT, 'lib', 'meter-renderer.js');

async function launchBrowserPage(html, { width = 1280, height = 840, deviceScaleFactor = 1 } = {}) {
  const browserProbe = findBrowserExecutable();
  if (!browserProbe.path) return null;

  const coreSource = fs.readFileSync(CORE_PATH, 'utf8');
  const rendererSource = fs.readFileSync(RENDERER_PATH, 'utf8');

  const server = http.createServer((req, res) => {
    if (req.url === '/meter-core.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(coreSource);
      return;
    }
    if (req.url === '/meter-renderer.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(rendererSource);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agcm-v1063-nav-picker-'));
  const chromeProc = spawn(browserProbe.path, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    `--window-size=${width},${height}`,
    `http://127.0.0.1:${port}/`
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  let cdp = null;
  try {
    const wsUrl = await new Promise((resolve, reject) => {
      let buf = '';
      const tm = setTimeout(() => reject(new Error(`Chrome CDP startup timeout: ${buf}`)), 12000);
      const onData = (chunk) => {
        buf += chunk.toString('utf8');
        const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) { clearTimeout(tm); resolve(m[1]); }
      };
      chromeProc.stderr.on('data', onData);
      chromeProc.stdout.on('data', onData);
    });

    const listPort = new URL(wsUrl).port;
    let targetWs = null;
    for (let i = 0; i < 40; i++) {
      const resp = await fetch(`http://127.0.0.1:${listPort}/json/list`);
      const pages = await resp.json();
      const hit = pages.find((p) => p.type === 'page' && String(p.url || '').startsWith(`http://127.0.0.1:${port}`));
      if (hit?.webSocketDebuggerUrl) { targetWs = hit.webSocketDebuggerUrl; break; }
      await new Promise((r) => setTimeout(r, 80));
    }
    assert.ok(targetWs, '必须获取到 CDP page WebSocket 地址');

    cdp = new CdpClient(targetWs);
    await cdp.connect();
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: false });

    return {
      cdp,
      async close() {
        try { cdp?.close(); } catch { }
        try { chromeProc.kill(); } catch { }
        try { server.close(); } catch { }
        await new Promise((r) => setTimeout(r, 150));
        try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
      }
    };
  } catch (err) {
    try { cdp?.close(); } catch { }
    try { chromeProc.kill(); } catch { }
    try { server.close(); } catch { }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { }
    throw err;
  }
}

function buildGroupedSettingsHtml({ layout = 'multi-section' } = {}) {
  const sidebarInner = layout === 'multi-section'
    ? `
      <div class="sidebar-sections" id="host-sidebar-sections">
        <div class="settings-nav-section" data-section="preferences">
          <div class="host-group-heading text-xs font-medium text-muted-foreground" data-testid="group-header-preferences">首选项</div>
          <div class="nav-row relative group/nav-item mx-2"><button id="settings-nav-item-General" data-testid="settings-nav-item-General" type="button" role="tab" aria-selected="true" class="host-nav-btn bg-sidebar-secondary"><span>通用</span></button></div>
          <div class="nav-row relative group/nav-item mx-2"><button id="settings-nav-item-Account" data-testid="settings-nav-item-Account" type="button" role="tab" aria-selected="false" class="host-nav-btn"><span>账户</span></button></div>
        </div>
        <div class="settings-nav-section" data-section="agent">
          <div class="host-group-heading text-xs font-medium text-muted-foreground" data-testid="group-header-agent">智能体</div>
          <div class="nav-row relative group/nav-item mx-2"><button id="settings-nav-item-Models" data-testid="settings-nav-item-Models" type="button" role="tab" aria-selected="false" class="host-nav-btn"><span>模型</span></button></div>
          <div class="nav-row relative group/nav-item mx-2"><button id="settings-nav-item-Browser" data-testid="settings-nav-item-Browser" type="button" role="tab" aria-selected="false" class="host-nav-btn"><span>浏览器</span></button></div>
        </div>
        <div class="settings-nav-section" data-section="system">
          <div class="host-group-heading text-xs font-medium text-muted-foreground" data-testid="group-header-system">跟随系统</div>
          <div class="nav-row relative group/nav-item mx-2"><button id="settings-nav-item-Environment" data-testid="settings-nav-item-Environment" type="button" role="tab" aria-selected="false" class="host-nav-btn"><span>环境</span></button></div>
        </div>
        <div class="settings-nav-section" data-section="projects">
          <div class="host-group-heading text-xs font-medium text-muted-foreground" data-testid="group-header-projects">项目列表</div>
          <div class="nav-row relative group/nav-item mx-2"><button id="settings-nav-item-ProjectDemo" data-testid="settings-nav-item-ProjectDemo" type="button" role="tab" aria-selected="false" class="host-nav-btn"><span>AntigravityContextViewer</span></button></div>
        </div>
      </div>`
    : `
      <div class="sidebar-flat-list" id="host-sidebar-flat">
        <div class="host-group-heading text-xs font-medium text-muted-foreground" data-testid="group-header-preferences">Preferences</div>
        <div class="nav-row relative group/nav-item mx-2"><button id="settings-nav-item-General" data-testid="settings-nav-item-General" type="button" role="tab" aria-selected="true" class="host-nav-btn bg-sidebar-secondary"><span>General</span></button></div>
        <div class="host-group-heading text-xs font-medium text-muted-foreground" data-testid="group-header-agent">Agent</div>
        <div class="nav-row relative group/nav-item mx-2"><button id="settings-nav-item-Browser" data-testid="settings-nav-item-Browser" type="button" role="tab" aria-selected="false" class="host-nav-btn"><span>Browser</span></button></div>
        <div class="host-group-heading text-xs font-medium text-muted-foreground" data-testid="group-header-system">System</div>
        <div class="nav-row relative group/nav-item mx-2"><button id="settings-nav-item-Environment" data-testid="settings-nav-item-Environment" type="button" role="tab" aria-selected="false" class="host-nav-btn"><span>Environment</span></button></div>
        <div class="host-group-heading text-xs font-medium text-muted-foreground" data-testid="group-header-projects">Projects</div>
        <div class="nav-row relative group/nav-item mx-2"><button id="settings-nav-item-ProjectDemo" data-testid="settings-nav-item-ProjectDemo" type="button" role="tab" aria-selected="false" class="host-nav-btn"><span>Workspace A</span></button></div>
      </div>`;

  return `<!DOCTYPE html>
<html lang="zh-CN" data-theme="dark" class="dark">
<head>
<meta charset="utf-8" />
<title>Antigravity 2.42 Grouped Settings Sidebar Fixture</title>
<style>
  :root {
    --background: #141416;
    --foreground: #ececef;
    --card: #1c1c20;
    --secondary: #18181b;
    --secondary-foreground: #a1a1aa;
    --muted: #202024;
    --muted-foreground: #8e8e98;
    --sidebar-secondary: #27272c;
    --sidebar-muted: rgba(255, 255, 255, 0.06);
    --border: #2a2a30;
    --primary: #3b82f6;
    --accent: #3b82f6;
  }
  * { box-sizing: border-box; }
  html, body { margin:0; padding:0; width:100vw; height:100vh; overflow:hidden; background:#0d0d0f; color:var(--foreground); font-family:"Segoe UI Variable","Segoe UI","Microsoft YaHei UI",system-ui,sans-serif; }
  .settings-modal-container {
    position:relative; width:1040px; height:720px; margin:36px auto;
    background:var(--background); border:1px solid var(--border); border-radius:14px;
    display:flex; overflow:hidden; box-shadow:0 24px 64px rgba(0,0,0,0.55);
  }
  .relative.flex.w-full.h-full { position:relative; display:flex; width:100%; height:100%; min-height:0; }
  [data-testid="settings-sidebar"] {
    width:244px; flex:0 0 244px; background:var(--secondary); border-right:1px solid var(--border);
    padding:12px 0 16px; overflow-y:auto; display:flex; flex-direction:column; gap:8px;
  }
  .sidebar-search-box { padding:0 10px 4px; }
  .sidebar-search-box input {
    width:100%; height:30px; padding:0 10px; border-radius:7px; border:1px solid var(--border);
    background:#121215; color:var(--foreground); font-size:12.5px; outline:none;
  }
  .settings-nav-section { display:flex; flex-direction:column; gap:2px; margin-top:4px; }
  .settings-nav-section:first-child { margin-top:0; }
  .host-group-heading {
    font-size:11.5px; font-weight:500; line-height:16px; letter-spacing:0.01em;
    color:#8e8e98; padding:6px 14px 4px 18px; margin-top:8px; margin-bottom:2px;
  }
  .settings-nav-section:first-child .host-group-heading { margin-top:0; }
  .nav-row { margin:0 8px; position:relative; }
  .host-nav-btn {
    width:100%; height:32px; display:flex; align-items:center; gap:8px;
    padding:0 10px; border:0; border-radius:8px; background:transparent;
    color:var(--secondary-foreground); font-size:13px; font-weight:400; line-height:18px;
    cursor:pointer; text-align:left; font-family:inherit;
  }
  .host-nav-btn.bg-sidebar-secondary { background:var(--sidebar-secondary); color:var(--foreground); }
  .host-right-pane { position:relative; flex:1 1 0%; min-width:0; height:100%; overflow:hidden; display:flex; flex-direction:column; }
  .native-pane { padding:26px 32px; }
</style>
</head>
<body>
  <div id="host-settings-dialog" class="settings-modal-container" role="dialog" aria-label="Settings">
    <div class="relative flex w-full h-full">
      <aside data-testid="settings-sidebar">
        <div class="sidebar-search-box">
          <input data-testid="settings-search-input" data-settings-search="true" type="search" placeholder="搜索设置..." />
          <ul data-testid="settings-search-results" role="listbox" style="display:none"></ul>
        </div>
        ${sidebarInner}
      </aside>
      <section id="host-right-pane" class="host-right-pane" data-settings-content-pane="true">
        <div id="native-general-body" class="native-pane"><h2>通用设置</h2><p>宿主原生设置面板</p></div>
      </section>
    </div>
  </div>
  <script>
    window.__AGContextMeterBootBackend = { backendVersion: '${CURRENT_PKG_VERSION}', backendSource: 'electron-ipc', pid: 55100 };
    window.contextMeterAPI = {
      getRuntimeInfo: async () => ({ ok: true, backendVersion: '${CURRENT_PKG_VERSION}', backendSource: 'electron-ipc', pid: 55100 }),
      getSettings: async () => ({ ok: true, uiPreferences: { panelLanguage: 'zh-CN', themeMode: 'dark' } }),
      saveSettings: async () => ({ ok: true }),
      scan: async () => ({ ok: true, data: { session: null } }),
      getQuota: async () => ({ ok: true, collectorVersion: '${CURRENT_PKG_VERSION}', data: { ok: true, snapshot: { pools: [] } } }),
      getTokenHistory: async () => ({ ok: true, data: { totalTokens: 0, entries: [], summary: {} } }),
      getAccountsOverview: async () => ({ ok: true, accounts: [], autoSwitch: { enabled: false }, autoSwitchStatus: { state: 'disabled' } }),
      customModels: async () => ({ ok: true, enabled: true, providers: [], brandMeta: [] })
    };
  </script>
  <script src="/meter-core.js"></script>
  <script src="/meter-renderer.js"></script>
</body>
</html>`;
}

test('v1.0.63 设置侧栏独立分类 Context Viewer：多分组精准定位、1:1 克隆分类标题样式、四项排序、搜索互斥与卸载清理', { timeout: 60000 }, async (t) => {
  const session = await launchBrowserPage(buildGroupedSettingsHtml({ layout: 'multi-section' }));
  if (!session) {
    t.skip('未检测到本机 Chrome/Edge，跳过浏览器验收测试');
    return;
  }
  const { cdp } = session;
  try {
    await waitForPageReady(
      cdp,
      `Boolean(document.getElementById('ag-cm-host-settings-group-header') && document.getElementById('ag-cm-host-settings-nav') && document.getElementById('ag-cm-host-settings-accounts-nav') && document.getElementById('ag-cm-host-settings-models-nav') && document.getElementById('ag-cm-host-settings-usage-billing-nav'))`,
      12000
    );

    const audit = await cdp.evaluate(`(() => {
      const sections = document.getElementById('host-sidebar-sections');
      const agentSec = sections.querySelector('[data-section="agent"]');
      const systemSec = sections.querySelector('[data-section="system"]');
      const projectsSec = sections.querySelector('[data-section="projects"]');
      const pluginSec = sections.querySelector('[data-ag-hs-group-section="true"]');
      const hdr = document.getElementById('ag-cm-host-settings-group-header');
      const sysHdr = document.querySelector('[data-testid="group-header-system"]');
      const envBtn = document.getElementById('settings-nav-item-Environment');
      const projHdr = document.querySelector('[data-testid="group-header-projects"]');

      const navIds = ['ag-cm-host-settings-nav', 'ag-cm-host-settings-accounts-nav', 'ag-cm-host-settings-models-nav', 'ag-cm-host-settings-usage-billing-nav'];
      const navEls = navIds.map(id => document.getElementById(id));
      const orderedInPluginSec = pluginSec ? Array.from(pluginSec.querySelectorAll('button')).map(b => b.id) : [];

      const hdrCs = getComputedStyle(hdr);
      const sysCs = getComputedStyle(sysHdr);

      const envRect = envBtn.getBoundingClientRect();
      const hdrRect = hdr.getBoundingClientRect();
      const projRect = projHdr.getBoundingClientRect();
      const billingRect = navEls[3].getBoundingClientRect();

      return {
        pluginSecExists: Boolean(pluginSec),
        afterSystemSec: systemSec.nextElementSibling === pluginSec,
        beforeProjectsSec: pluginSec.nextElementSibling === projectsSec,
        agentContainsPluginNav: navEls.some(n => agentSec.contains(n)),
        systemContainsPluginNav: navEls.some(n => systemSec.contains(n)),
        headerText: hdr.textContent.trim(),
        headerClassIncludesNative: hdr.className.includes('host-group-heading'),
        orderedInPluginSec,
        styleMatch: {
          fontSize: hdrCs.fontSize === sysCs.fontSize,
          fontWeight: hdrCs.fontWeight === sysCs.fontWeight,
          color: hdrCs.color === sysCs.color,
          paddingLeft: hdrCs.paddingLeft === sysCs.paddingLeft,
          paddingTop: hdrCs.paddingTop === sysCs.paddingTop,
          marginTop: hdrCs.marginTop === sysCs.marginTop,
          actual: { fontSize: hdrCs.fontSize, fontWeight: hdrCs.fontWeight, color: hdrCs.color, paddingLeft: hdrCs.paddingLeft, marginTop: hdrCs.marginTop },
          expected: { fontSize: sysCs.fontSize, fontWeight: sysCs.fontWeight, color: sysCs.color, paddingLeft: sysCs.paddingLeft, marginTop: sysCs.marginTop }
        },
        geometryOk: hdrRect.top > envRect.bottom - 2 && billingRect.bottom < projRect.top + 2,
        headerCount: document.querySelectorAll('#ag-cm-host-settings-group-header').length
      };
    })()`);

    assert.equal(audit.pluginSecExists, true, '必须为插件创建独立分组容器');
    assert.equal(audit.afterSystemSec, true, 'Context Viewer 分组必须位于 跟随系统 分组正下方');
    assert.equal(audit.beforeProjectsSec, true, 'Context Viewer 分组必须位于 项目列表 分组正上方');
    assert.equal(audit.agentContainsPluginNav, false, '插件导航项不得混入 智能体 分组');
    assert.equal(audit.systemContainsPluginNav, false, '插件导航项不得混入 跟随系统 分组');
    assert.equal(audit.headerText, 'Context Viewer', '分类小标题文案应为 Context Viewer');
    assert.equal(audit.headerClassIncludesNative, true, '分类小标题应克隆宿主分类小标题 className');
    assert.deepEqual(audit.orderedInPluginSec, [
      'ag-cm-host-settings-nav',
      'ag-cm-host-settings-accounts-nav',
      'ag-cm-host-settings-models-nav',
      'ag-cm-host-settings-usage-billing-nav'
    ], '4 项插件导航必须按正确顺序排在独立 Context Viewer 分类下');
    assert.equal(audit.styleMatch.fontSize, true, `fontSize 必须 1:1 匹配: ${JSON.stringify(audit.styleMatch)}`);
    assert.equal(audit.styleMatch.fontWeight, true, `fontWeight 必须 1:1 匹配: ${JSON.stringify(audit.styleMatch)}`);
    assert.equal(audit.styleMatch.color, true, `color 必须 1:1 匹配: ${JSON.stringify(audit.styleMatch)}`);
    assert.equal(audit.styleMatch.paddingLeft, true, `paddingLeft 必须 1:1 匹配: ${JSON.stringify(audit.styleMatch)}`);
    assert.equal(audit.styleMatch.paddingTop, true, `paddingTop 必须 1:1 匹配: ${JSON.stringify(audit.styleMatch)}`);
    assert.equal(audit.styleMatch.marginTop, true, `marginTop 必须 1:1 匹配: ${JSON.stringify(audit.styleMatch)}`);
    assert.equal(audit.geometryOk, true, '像素纵坐标应严格满足 环境 < Context Viewer 标题 < 4 项导航 < 项目列表');
    assert.equal(audit.headerCount, 1, '全文档仅允许存在 1 个分类小标题');

    // 验证搜索时分类小标题与 4 项导航一并隐藏，清空后恢复且不重复
    const searchCheck = await cdp.evaluate(`(async () => {
      const input = document.querySelector('[data-testid="settings-search-input"]');
      const hdr = document.getElementById('ag-cm-host-settings-group-header');
      input.value = '颜色';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 180));
      const hiddenDuringSearch = getComputedStyle(hdr).display === 'none';
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 180));
      const visibleAfterClear = getComputedStyle(hdr).display !== 'none';
      const headerCountAfter = document.querySelectorAll('#ag-cm-host-settings-group-header').length;
      return { hiddenDuringSearch, visibleAfterClear, headerCountAfter };
    })()`);
    assert.equal(searchCheck.hiddenDuringSearch, true, '搜索激活时分类小标题必须隐藏');
    assert.equal(searchCheck.visibleAfterClear, true, '清空搜索后分类小标题必须恢复可见');
    assert.equal(searchCheck.headerCountAfter, 1, '搜索恢复后不得重复生成分类小标题');

    // 验证四项导航均可点击切换，且 dispose() 干净移除小标题和分组
    const clickAndDispose = await cdp.evaluate(`(async () => {
      document.getElementById('ag-cm-host-settings-models-nav').click();
      await new Promise(r => setTimeout(r, 100));
      const modelsActive = document.getElementById('ag-cm-host-settings-models-nav').getAttribute('data-active') === 'true'
        && !document.getElementById('ag-cm-host-models-page').hidden;
      window.__AGContextMeter.dispose();
      return {
        modelsActive,
        headerLeftover: document.querySelectorAll('#ag-cm-host-settings-group-header').length,
        sectionLeftover: document.querySelectorAll('[data-ag-hs-group-section="true"]').length,
        navLeftover: document.querySelectorAll('#ag-cm-host-settings-nav, #ag-cm-host-settings-accounts-nav, #ag-cm-host-settings-models-nav, #ag-cm-host-settings-usage-billing-nav').length
      };
    })()`);
    assert.equal(clickAndDispose.modelsActive, true, '点击独立分类下的「模型提供方」应正常打开对应页面');
    assert.equal(clickAndDispose.headerLeftover, 0, 'dispose() 后必须彻底移除分类小标题');
    assert.equal(clickAndDispose.sectionLeftover, 0, 'dispose() 后必须彻底移除插件分组容器');
    assert.equal(clickAndDispose.navLeftover, 0, 'dispose() 后必须彻底移除全部插件导航项');
  } finally {
    await session.close();
  }
});

test('v1.0.63 设置侧栏扁平分组标题布局：仍精准插在 Projects 标题上方并 1:1 克隆标题样式', { timeout: 60000 }, async (t) => {
  const session = await launchBrowserPage(buildGroupedSettingsHtml({ layout: 'flat-headed' }));
  if (!session) {
    t.skip('未检测到本机 Chrome/Edge，跳过浏览器验收测试');
    return;
  }
  const { cdp } = session;
  try {
    await waitForPageReady(
      cdp,
      `Boolean(document.getElementById('ag-cm-host-settings-group-header') && document.getElementById('ag-cm-host-settings-models-nav'))`,
      12000
    );

    const flatAudit = await cdp.evaluate(`(() => {
      const flat = document.getElementById('host-sidebar-flat');
      const kids = Array.from(flat.children);
      const envRow = document.getElementById('settings-nav-item-Environment').parentElement;
      const projHdr = document.querySelector('[data-testid="group-header-projects"]');
      const hdr = document.getElementById('ag-cm-host-settings-group-header');
      const navRow = document.getElementById('ag-cm-host-settings-nav').parentElement;
      const modelsRow = document.getElementById('ag-cm-host-settings-models-nav').parentElement;
      const sysHdr = document.querySelector('[data-testid="group-header-system"]');
      return {
        envIdx: kids.indexOf(envRow),
        hdrIdx: kids.indexOf(hdr),
        navIdx: kids.indexOf(navRow),
        modelsIdx: kids.indexOf(modelsRow),
        projIdx: kids.indexOf(projHdr),
        sameFontSize: getComputedStyle(hdr).fontSize === getComputedStyle(sysHdr).fontSize,
        sameColor: getComputedStyle(hdr).color === getComputedStyle(sysHdr).color
      };
    })()`);

    assert.ok(flatAudit.envIdx < flatAudit.hdrIdx && flatAudit.hdrIdx < flatAudit.navIdx && flatAudit.navIdx < flatAudit.modelsIdx && flatAudit.modelsIdx < flatAudit.projIdx,
      `扁平分组顺序应满足 Environment < Context Viewer 标题 < 导航项 < Projects: ${JSON.stringify(flatAudit)}`);
    assert.equal(flatAudit.sameFontSize, true);
    assert.equal(flatAudit.sameColor, true);
  } finally {
    await session.close();
  }
});

test('v1.0.63 模型下拉菜单底部「模型提供方」3 项根治：去配置字、1:1 对齐上方查看用量明细行与箭头、Preload 抢先挂载仍可点击跳转设置页', { timeout: 60000 }, async (t) => {
  const spriteJson = JSON.stringify(modelIcons.MODEL_ICON_SPRITE);
  const installFnSrc = modelIcons.installModelIcons.toString();

  const html = `<!DOCTYPE html>
<html lang="zh-CN" data-theme="dark" class="dark">
<head>
<meta charset="utf-8" />
<title>Model Picker Native Alignment & Click Navigation Fixture</title>
<style>
  :root {
    --background: #141416;
    --foreground: #ececef;
    --card: #1c1c20;
    --secondary: #18181b;
    --secondary-foreground: #a1a1aa;
    --muted: #202024;
    --muted-foreground: #8e8e98;
    --sidebar-secondary: #27272c;
    --border: rgba(255, 255, 255, 0.09);
    --primary: #3b82f6;
  }
  * { box-sizing: border-box; }
  html, body {
    margin:0; padding:0; width:100vw; height:100vh; overflow:hidden;
    background:#101114; color:var(--foreground);
    font-family:"Google Sans","Segoe UI Variable","Segoe UI","Microsoft YaHei UI",sans-serif;
  }
  .topbar { height:40px; display:flex; align-items:center; justify-content:space-between; padding:0 16px; border-bottom:1px solid var(--border); }
  .picker-wrap { margin:28px auto; width:336px; background:#1b1c20; border:1px solid rgba(255,255,255,0.10); border-radius:12px; padding:6px; box-shadow:0 18px 44px rgba(0,0,0,0.45); }
  [data-testid="model-selector-list"] { display:flex; flex-direction:column; gap:2px; }
  [data-testid="model-selector-effort-group-row"],
  [data-testid="model-selector-item"] {
    display:flex; align-items:center; justify-content:space-between; gap:8px;
    padding:7px 10px; min-height:34px; border-radius:8px;
    font-size:13px; font-weight:400; letter-spacing:0.005em; color:#e4e4e7; cursor:pointer;
  }
  [data-testid="model-selector-plan-footer"] {
    margin-top:4px; padding:4px 0 0; border-top:1px solid rgba(255,255,255,0.08);
  }
  .plan-footer-btn {
    width:100%; display:flex; align-items:center; justify-content:space-between; gap:8px;
    padding:7px 10px; min-height:34px; border:0; border-radius:8px; background:transparent;
    color:#d4d4d8; font-family:inherit; font-size:13px; font-weight:400; letter-spacing:0.005em;
    cursor:pointer; text-align:left;
  }
  .plan-footer-left { display:inline-flex; align-items:center; gap:8px; }
  .plan-footer-icon { width:15px; height:15px; color:#a1a1aa; opacity:0.82; flex:none; }
  .plan-footer-chevron { width:14px; height:14px; color:#a1a1aa; opacity:0.65; flex:none; }
  .settings-modal-container {
    position:fixed; inset:40px auto auto 50%; transform:translateX(-50%);
    width:960px; height:640px; background:var(--background); border:1px solid var(--border);
    border-radius:14px; display:flex; overflow:hidden; z-index:4000;
  }
  .settings-modal-container[hidden] { display:none !important; }
  .relative.flex.w-full.h-full { position:relative; display:flex; width:100%; height:100%; }
  [data-testid="settings-sidebar"] { width:220px; flex:0 0 220px; background:#18181b; border-right:1px solid var(--border); padding:12px 0; }
  .settings-nav-section { display:flex; flex-direction:column; gap:2px; margin-bottom:8px; }
  .host-group-heading { font-size:11px; font-weight:500; color:#8e8e98; padding:6px 14px 4px; }
  .nav-row { margin:0 8px; }
  .host-nav-btn { width:100%; height:32px; display:flex; align-items:center; gap:8px; padding:0 10px; border:0; border-radius:7px; background:transparent; color:#a1a1aa; font-size:13px; cursor:pointer; }
  .host-right-pane { flex:1; position:relative; overflow:hidden; }
</style>
</head>
<body>
  <header class="topbar">
    <span>Antigravity</span>
    <button type="button" id="native-open-settings-btn" data-testid="open-settings-button" aria-label="设置">设置</button>
  </header>

  <div style="display:flex;flex-direction:column;align-items:center;margin-top:16px">
    <button type="button" data-testid="model-selector-trigger" aria-expanded="true" data-model-label="DeepSeek V4.1 (High)">
      <span data-testid="model-selector-trigger-label">DeepSeek V4.1 (High)</span>
    </button>
    <div class="picker-wrap" id="model-popover">
      <div data-testid="model-selector-list" role="menu">
        <div data-testid="model-selector-effort-group-row" data-model-base="DeepSeek V4.1" role="menuitem">
          <span data-testid="model-selector-effort-group">DeepSeek V4.1</span>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" style="color:#a1a1aa;opacity:0.65"><path d="M6 3.5L10.5 8 6 12.5"/></svg>
        </div>
        <div data-testid="model-selector-item" data-model-label="Gemini 3.1 Pro" role="menuitem">
          <span data-testid="model-selector-row-label-text">Gemini 3.1 Pro</span>
        </div>
      </div>
      <div data-testid="model-selector-plan-footer">
        <button type="button" class="plan-footer-btn" id="native-view-usage-btn">
          <span class="plan-footer-left">
            <svg class="plan-footer-icon" xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
            <span>查看用量明细</span>
          </span>
          <svg class="plan-footer-chevron" xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.5L10.5 8 6 12.5"/></svg>
        </button>
      </div>
    </div>
  </div>

  <div id="host-settings-dialog" class="settings-modal-container" role="dialog" aria-label="Settings" hidden>
    <div class="relative flex w-full h-full">
      <aside data-testid="settings-sidebar">
        <div class="settings-nav-section">
          <div class="host-group-heading">首选项</div>
          <div class="nav-row"><button id="settings-nav-item-General" data-testid="settings-nav-item-General" type="button" role="tab" aria-selected="true" class="host-nav-btn"><span>通用</span></button></div>
        </div>
        <div class="settings-nav-section">
          <div class="host-group-heading">智能体</div>
          <div class="nav-row"><button id="settings-nav-item-Browser" data-testid="settings-nav-item-Browser" type="button" role="tab" aria-selected="false" class="host-nav-btn"><span>浏览器</span></button></div>
        </div>
        <div class="settings-nav-section">
          <div class="host-group-heading">跟随系统</div>
          <div class="nav-row"><button id="settings-nav-item-Environment" data-testid="settings-nav-item-Environment" type="button" role="tab" aria-selected="false" class="host-nav-btn"><span>环境</span></button></div>
        </div>
        <div class="settings-nav-section">
          <div class="host-group-heading">项目列表</div>
          <div class="nav-row"><button id="settings-nav-item-Project1" data-testid="settings-nav-item-Project1" type="button" role="tab" aria-selected="false" class="host-nav-btn"><span>DemoProject</span></button></div>
        </div>
      </aside>
      <section id="host-right-pane" class="host-right-pane" data-settings-content-pane="true">
        <div id="native-general-body" style="padding:24px"><h2>通用</h2></div>
      </section>
    </div>
  </div>

  <script>
    window.__POPOVER_CLOSED_COUNT = 0;
    window.__NATIVE_SETTINGS_OPEN_CLICKS = 0;
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const pop = document.getElementById('model-popover');
        if (pop && !pop.hidden) {
          pop.hidden = true;
          document.querySelector('[data-testid="model-selector-trigger"]').setAttribute('aria-expanded', 'false');
          window.__POPOVER_CLOSED_COUNT += 1;
        }
      }
    });
    document.getElementById('native-open-settings-btn').addEventListener('click', () => {
      window.__NATIVE_SETTINGS_OPEN_CLICKS += 1;
      document.getElementById('host-settings-dialog').hidden = false;
    });

    window.__AGContextMeterBootBackend = { backendVersion: '${CURRENT_PKG_VERSION}', backendSource: 'electron-ipc', pid: 55200 };
    window.contextMeterAPI = {
      getRuntimeInfo: async () => ({ ok: true, backendVersion: '${CURRENT_PKG_VERSION}', backendSource: 'electron-ipc', pid: 55200 }),
      getSettings: async () => ({ ok: true, uiPreferences: { panelLanguage: 'zh-CN', themeMode: 'dark' } }),
      saveSettings: async () => ({ ok: true }),
      scan: async () => ({ ok: true, data: { session: null } }),
      getQuota: async () => ({ ok: true, collectorVersion: '${CURRENT_PKG_VERSION}', data: { ok: true, snapshot: { pools: [] } } }),
      getTokenHistory: async () => ({ ok: true, data: { totalTokens: 0, entries: [], summary: {} } }),
      getAccountsOverview: async () => ({ ok: true, accounts: [], autoSwitch: { enabled: false }, autoSwitchStatus: { state: 'disabled' } }),
      customModels: async () => ({
        ok: true, enabled: true, providers: [],
        brandMeta: [{ label: 'DeepSeek V4.1', id: 'deepseek-v4.1', brand: 'deepseek', grouped: true }]
      })
    };

    // 模拟 Preload 抢先挂载 installModelIcons（不传 onOpenSettings，且预先占位 window.__CV_MODEL_ICONS_HANDLE__）
    const __preloadInstall = ${installFnSrc};
    window.__CV_MODEL_ICONS_HANDLE__ = __preloadInstall(${spriteJson}, () => [{ label: 'DeepSeek V4.1', id: 'deepseek-v4.1', brand: 'deepseek', grouped: true }]);
  </script>
  <script src="/meter-core.js"></script>
  <script src="/meter-renderer.js"></script>
</body>
</html>`;

  const session = await launchBrowserPage(html);
  if (!session) {
    t.skip('未检测到本机 Chrome/Edge，跳过浏览器验收测试');
    return;
  }
  const { cdp } = session;
  try {
    await waitForPageReady(
      cdp,
      `Boolean(window.__AGContextMeter && document.querySelector('[data-testid="cv-open-external-models-btn"]'))`,
      12000
    );
    await new Promise((r) => setTimeout(r, 150));

    // 1. 审计去掉「配置」二字 + 1:1 样式与箭头几何对齐
    const alignAudit = await cdp.evaluate(`(() => {
      const planFooter = document.querySelector('[data-testid="model-selector-plan-footer"]');
      const nativeBtn = document.getElementById('native-view-usage-btn');
      const nativeIcon = nativeBtn.querySelector('.plan-footer-icon');
      const nativeChev = nativeBtn.querySelector('.plan-footer-chevron');

      const extFooter = document.querySelector('[data-cv-external-models-footer="true"]');
      const extBtn = document.querySelector('[data-testid="cv-open-external-models-btn"]');
      const extRobot = extBtn.querySelector('.cv-picker-ext-robot-icon');
      const extRight = extBtn.querySelector('.cv-picker-ext-footer-right');
      const extChev = extBtn.querySelector('.cv-picker-ext-chevron');

      const nCs = getComputedStyle(nativeBtn);
      const eCs = getComputedStyle(extBtn);
      const nChevCs = getComputedStyle(nativeChev);
      const eChevCs = getComputedStyle(extChev);

      const nRect = nativeBtn.getBoundingClientRect();
      const eRect = extBtn.getBoundingClientRect();
      const nIconRect = nativeIcon.getBoundingClientRect();
      const eRobotRect = extRobot.getBoundingClientRect();
      const nChevRect = nativeChev.getBoundingClientRect();
      const eChevRect = extChev.getBoundingClientRect();

      return {
        isAfterPlanFooter: planFooter.nextElementSibling === extFooter,
        btnText: extBtn.textContent.trim(),
        rightText: extRight ? extRight.textContent.trim() : null,
        hasRobot: Boolean(extRobot),
        hasChevron: Boolean(extChev),
        styleMatch: {
          fontFamily: eCs.fontFamily === nCs.fontFamily,
          fontSize: eCs.fontSize === nCs.fontSize,
          fontWeight: eCs.fontWeight === nCs.fontWeight,
          letterSpacing: eCs.letterSpacing === nCs.letterSpacing,
          color: eCs.color === nCs.color,
          paddingLeft: eCs.paddingLeft === nCs.paddingLeft,
          paddingRight: eCs.paddingRight === nCs.paddingRight,
          borderRadius: eCs.borderRadius === nCs.borderRadius
        },
        chevronMatch: {
          widthDiff: Math.abs(eChevRect.width - nChevRect.width),
          heightDiff: Math.abs(eChevRect.height - nChevRect.height),
          leftDiff: Math.abs(eChevRect.left - nChevRect.left),
          strokeWidth: extChev.getAttribute('stroke-width') === nativeChev.getAttribute('stroke-width'),
          color: eChevCs.color === nChevCs.color,
          opacityDiff: Math.abs(parseFloat(eChevCs.opacity) - parseFloat(nChevCs.opacity))
        },
        rowGeometry: {
          leftDiff: Math.abs(eRect.left - nRect.left),
          rightDiff: Math.abs(eRect.right - nRect.right),
          heightDiff: Math.abs(eRect.height - nRect.height),
          robotLeftDiff: Math.abs(eRobotRect.left - nIconRect.left),
          robotWidthDiff: Math.abs(eRobotRect.width - nIconRect.width),
          belowPlanFooter: eRect.top >= nRect.bottom - 1
        }
      };
    })()`);

    assert.equal(alignAudit.isAfterPlanFooter, true, '「模型提供方」行应位于「查看用量明细」行正下方');
    assert.equal(alignAudit.btnText, '模型提供方', '应仅显示「模型提供方」，彻底去掉「配置」二字');
    assert.equal(alignAudit.rightText, '', '右侧箭头容器不得残留任何文字');
    assert.equal(alignAudit.hasRobot, true, '左侧应渲染简笔画小机器人图标');
    assert.equal(alignAudit.hasChevron, true, '右侧应渲染原生细右箭头图标');
    assert.deepEqual(alignAudit.styleMatch, {
      fontFamily: true,
      fontSize: true,
      fontWeight: true,
      letterSpacing: true,
      color: true,
      paddingLeft: true,
      paddingRight: true,
      borderRadius: true
    }, `排版/颜色/间距必须与上方官方行 1:1 对齐: ${JSON.stringify(alignAudit.styleMatch)}`);
    assert.ok(alignAudit.chevronMatch.widthDiff <= 0.5 && alignAudit.chevronMatch.heightDiff <= 0.5, `右箭头尺寸应一致: ${JSON.stringify(alignAudit.chevronMatch)}`);
    assert.ok(alignAudit.chevronMatch.leftDiff <= 1.5, `右箭头水平位置应垂直严格对齐: ${JSON.stringify(alignAudit.chevronMatch)}`);
    assert.equal(alignAudit.chevronMatch.strokeWidth, true, '右箭头线宽应与上方官方箭头一致');
    assert.equal(alignAudit.chevronMatch.color, true, '右箭头颜色应与上方官方箭头一致');
    assert.ok(alignAudit.chevronMatch.opacityDiff <= 0.05, '右箭头透明度应与上方官方箭头一致');
    assert.ok(alignAudit.rowGeometry.leftDiff <= 1 && alignAudit.rowGeometry.rightDiff <= 1 && alignAudit.rowGeometry.heightDiff <= 2,
      `整行左右边界与行高必须与上方官方行严格对齐: ${JSON.stringify(alignAudit.rowGeometry)}`);
    assert.ok(alignAudit.rowGeometry.robotLeftDiff <= 1 && alignAudit.rowGeometry.robotWidthDiff <= 1,
      `左侧机器人图标尺寸与左边距应对齐: ${JSON.stringify(alignAudit.rowGeometry)}`);
    assert.equal(alignAudit.rowGeometry.belowPlanFooter, true);

    // 2. 真实点击「模型提供方」：关闭模型弹层 + 自动打开设置弹窗并精准切到「模型提供方」页
    await cdp.evaluate(`document.querySelector('[data-testid="cv-open-external-models-btn"]').click()`);
    await waitForPageReady(
      cdp,
      `Boolean(!document.getElementById('host-settings-dialog').hidden && document.getElementById('ag-cm-host-settings-models-nav')?.getAttribute('data-active') === 'true' && !document.getElementById('ag-cm-host-models-page')?.hidden)`,
      5000
    );

    const afterClick = await cdp.evaluate(`(() => ({
      popoverClosed: Boolean(document.getElementById('model-popover').hidden),
      popoverClosedCount: window.__POPOVER_CLOSED_COUNT,
      settingsOpened: !document.getElementById('host-settings-dialog').hidden,
      modelsNavActive: document.getElementById('ag-cm-host-settings-models-nav')?.getAttribute('data-active'),
      modelsPageVisible: !document.getElementById('ag-cm-host-models-page')?.hidden
    }))()`);
    assert.equal(afterClick.popoverClosed, true, '点击「模型提供方」必须先关闭打开态的模型下拉弹层');
    assert.ok(afterClick.popoverClosedCount >= 1);
    assert.equal(afterClick.settingsOpened, true, '点击后必须自动打开宿主设置弹窗');
    assert.equal(afterClick.modelsNavActive, 'true', '设置弹窗左侧必须选中「模型提供方」');
    assert.equal(afterClick.modelsPageVisible, true, '右侧必须呈现「模型提供方」配置页');

    // 3. 切回「通用」后，直接派发 window CustomEvent('cv:open-external-models-settings')（模拟 Preload 事件直发）
    await cdp.evaluate(`document.getElementById('settings-nav-item-General').click()`);
    await new Promise((r) => setTimeout(r, 180));
    await cdp.evaluate(`window.dispatchEvent(new CustomEvent('cv:open-external-models-settings'))`);
    await waitForPageReady(
      cdp,
      `document.getElementById('ag-cm-host-settings-models-nav')?.getAttribute('data-active') === 'true' && !document.getElementById('ag-cm-host-models-page')?.hidden`,
      4000
    );

    // 4. dispose() 后卸载事件监听，不再响应外部事件
    const afterDispose = await cdp.evaluate(`(async () => {
      document.getElementById('settings-nav-item-General').click();
      await new Promise(r => setTimeout(r, 100));
      window.__AGContextMeter.dispose();
      document.getElementById('host-settings-dialog').hidden = true;
      const before = window.__NATIVE_SETTINGS_OPEN_CLICKS;
      window.dispatchEvent(new CustomEvent('cv:open-external-models-settings'));
      await new Promise(r => setTimeout(r, 150));
      return {
        clicksDelta: window.__NATIVE_SETTINGS_OPEN_CLICKS - before,
        dialogStillHidden: Boolean(document.getElementById('host-settings-dialog').hidden)
      };
    })()`);
    assert.equal(afterDispose.clicksDelta, 0, 'dispose() 卸载后不得再响应 cv:open-external-models-settings');
    assert.equal(afterDispose.dialogStillHidden, true);
  } finally {
    await session.close();
  }
});
