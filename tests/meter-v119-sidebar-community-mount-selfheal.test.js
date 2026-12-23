'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');

function execFileAsync(file, args, options) {
  return new Promise((resolve, reject) => {
    execFile(file, args, options, (err, stdout, stderr) => {
      if (err) {
        err.stdout = stdout;
        err.stderr = stderr;
        reject(err);
        return;
      }
      resolve(stdout);
    });
  });
}

function findBrowserExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ];
  return candidates.find((p) => p && fs.existsSync(p)) || null;
}

function buildI18nBundleScript() {
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8');
  const localesDir = path.join(ROOT, 'src', 'renderer', 'locales');
  const bundles = {};
  for (const lf of fs.readdirSync(localesDir).filter((f) => f.endsWith('.json')).sort()) {
    bundles[lf.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(localesDir, lf), 'utf8'));
  }
  return i18nSrc.replace('/* @INSERT_PANEL_LOCALES */ {}', () => JSON.stringify(bundles))
    + '\nwindow.__TEST_I18N__ = { tForLang, t, PANEL_I18N };\n';
}

test('1. 静态契约：main.js、community-lounge.js 与 insights-and-views.js 均具备 O(1) 侧栏自愈与冷启动/整栏替换引导观察器', () => {
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'main.js'), 'utf8');
  const communitySrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'community-lounge.js'), 'utf8');
  const insightsSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'insights-and-views.js'), 'utf8');
  const bundleSrc = fs.readFileSync(path.join(ROOT, 'lib', 'meter-renderer.js'), 'utf8');

  assert.match(mainSrc, /function ensureSidebarCustomNavEntriesMounted\s*\(/, 'main.js 必须定义 ensureSidebarCustomNavEntriesMounted');
  assert.match(bundleSrc, /function ensureSidebarCustomNavEntriesMounted\s*\(/, 'lib/meter-renderer.js 必须已重新构建并包含 ensureSidebarCustomNavEntriesMounted');

  const flushIdx = mainSrc.indexOf('function flushHostDomMutationCheck()');
  const flushEndIdx = mainSrc.indexOf('function scheduleHostDomMutationFlush(', flushIdx);
  assert.ok(flushIdx > 0 && flushEndIdx > flushIdx, '应能定位 flushHostDomMutationCheck 函数体');
  const flushBody = mainSrc.slice(flushIdx, flushEndIdx);
  const fastBranchEnd = flushBody.indexOf('return;\n    }');
  assert.ok(fastBranchEnd > 0, '应能定位 !layoutSigChanged 快速分支');
  const fastBranch = flushBody.slice(0, fastBranchEnd);
  const regularBranch = flushBody.slice(fastBranchEnd);
  assert.match(fastBranch, /ensureSidebarCustomNavEntriesMounted\s*\(/, '!layoutSigChanged 快速分支必须调用 ensureSidebarCustomNavEntriesMounted()');
  assert.match(regularBranch, /ensureSidebarCustomNavEntriesMounted\s*\(/, '常规主分支（含 compact 模式）必须调用 ensureSidebarCustomNavEntriesMounted()');

  const presetIdx = mainSrc.indexOf('function applyActiveModePresets(');
  const presetEndIdx = mainSrc.indexOf('function setDisplayModePreset(', presetIdx);
  const presetBody = mainSrc.slice(presetIdx, presetEndIdx);
  assert.match(presetBody, /syncCommunityLounge\s*\(\s*currentPanelLanguage\s*\)/, 'applyActiveModePresets 必须调用 syncCommunityLounge(currentPanelLanguage)');
  assert.match(presetBody, /syncInsightsAndOrchestratorViews\s*\(/, 'applyActiveModePresets 在 insightsHostCtrl 未创建时必须通过 syncInsightsAndOrchestratorViews 兜底');

  assert.match(communitySrc, /bodyAnchorObserver/, 'community-lounge.js 必须维护冷启动/整栏替换引导观察器 bodyAnchorObserver');
  assert.match(communitySrc, /if\s*\(\s*!anchor\s*\|\|\s*!anchor\.parent\s*\)\s*\{\s*ensureObservers\s*\(\s*\)/, 'community-lounge.js 在 anchor == null 返回前必须调用 ensureObservers()');
  assert.match(communitySrc, /bodyAnchorObserver\?\.disconnect\?\.\(\)/, 'community-lounge.js destroy() 必须断开 bodyAnchorObserver');
  assert.match(communitySrc, /tid\s*===\s*'left-sidebar'[\s\S]{0,60}\\bbg-sidebar\\b/, 'community-lounge.js resolveSidebarContainer 必须优先识别外层 .bg-sidebar / left-sidebar');

  assert.match(insightsSrc, /sidebarBootOrDetachObserver/, 'insights-and-views.js 必须维护冷启动/整栏替换引导观察器 sidebarBootOrDetachObserver');
  assert.match(insightsSrc, /sidebarHostMutationObserver\.observe\s*\(\s*target\s*,\s*\{\s*childList:\s*true\s*,\s*subtree:\s*true/, 'insights-and-views.js sidebarHostMutationObserver 必须开启 subtree: true');
  assert.match(insightsSrc, /disconnectSidebarBootOrDetachObserver\s*\(\s*\)/, 'insights-and-views.js destroy() 必须断开 sidebarBootOrDetachObserver');
  assert.match(mainSrc, /let rendererSidebarModulesReady = false;/, 'main.js 必须在顶层初始化 rendererSidebarModulesReady 防止热重载早于模块加载误建旧控制器');
  assert.doesNotMatch(mainSrc, /^\s*var\s+(insightsHostCtrl|communityLoungeCtrl)\s*=\s*null;/m, 'main.js 不得在后段使用 var = null 覆写已创建的侧栏控制器导致孤儿泄漏');
  assert.match(communitySrc, /__agCommunityLoungeActiveCtrl/, 'community-lounge.js 必须内置文档级单例代际锁防止双实例互殴');
  assert.match(insightsSrc, /__agSidebarInsightsActiveCtrl/, 'insights-and-views.js 必须内置文档级单例代际锁防止双实例互殴');
});

test('2. 真浏览器四场景自愈 E2E：Ctrl+R 延迟水合、plugin-nav-items 二次 reconcile、整棵 .bg-sidebar 替换与高频对话流零风暴', async (t) => {
  const browser = findBrowserExecutable();
  if (!browser) {
    t.skip('未检测到本机 Chromium/Edge 可执行文件');
    return;
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v119-sidebar-heal-'));
  try {
    const htmlFile = path.join(tmp, 'harness.html');
    const i18nFile = path.join(tmp, 'i18n-bundle.js');
    fs.writeFileSync(i18nFile, buildI18nBundleScript(), 'utf8');
    const insightsPath = path.join(ROOT, 'src', 'renderer', 'insights-and-views.js');
    const communityPath = path.join(ROOT, 'src', 'renderer', 'community-lounge.js');

    fs.writeFileSync(htmlFile, `<!doctype html>
<html lang="zh-CN" data-theme="dark">
<head>
  <meta charset="utf-8" />
  <style>
    html, body { margin: 0; padding: 0; width: 1280px; height: 820px; background: #14161a; color: #e5e7eb; display: flex; }
    .bg-sidebar { width: 256px; flex: 0 0 256px; display: flex; flex-direction: column; padding: 8px; box-sizing: border-box; }
    [data-testid="sidebar-navigation-items"] { display: flex; flex-direction: column; gap: 4px; }
    .nav-row { display: flex; align-items: center; }
    .nav-row > button { width: 100%; height: 32px; display: flex; align-items: center; gap: 8px; padding: 0 10px; font-size: 13px; border: 0; background: transparent; color: inherit; cursor: pointer; }
    main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    [data-testid="conversation-view"] { flex: 1; padding: 12px; }
  </style>
  <script src="${pathToFileURL(i18nFile).href}"></script>
  <script src="${pathToFileURL(insightsPath).href}"></script>
  <script src="${pathToFileURL(communityPath).href}"></script>
</head>
<body>
  <script>
    (async () => {
      const assert = (cond, msg) => {
        if (!cond) throw new Error('ASSERT FAILED: ' + msg);
      };
      const waitFrames = (n = 2) => new Promise((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          clearTimeout(fallback);
          resolve();
        };
        const fallback = setTimeout(finish, Math.max(80, n * 35));
        let left = n;
        const step = () => {
          left -= 1;
          if (left <= 0) finish();
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });
      const waitMs = (ms) => new Promise((r) => setTimeout(r, ms));

      function createSidebarDom(rebuiltTag) {
        const sidebar = document.createElement('div');
        sidebar.className = 'bg-sidebar';
        if (rebuiltTag) sidebar.setAttribute('data-rebuilt', rebuiltTag);
        const navItems = document.createElement('div');
        navItems.setAttribute('data-testid', 'sidebar-navigation-items');

        const mkRow = (testId, text) => {
          const row = document.createElement('div');
          row.className = 'nav-row';
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.setAttribute('data-testid', testId);
          btn.className = 'flex items-center gap-2 px-2 py-1 rounded';
          const span = document.createElement('span');
          span.textContent = text;
          btn.appendChild(span);
          row.appendChild(btn);
          return row;
        };

        navItems.appendChild(mkRow('new-conversation-button', 'New Conversation'));
        navItems.appendChild(mkRow('automations-button', 'Automations'));
        navItems.appendChild(mkRow('plugins-button', 'Customizations'));
        sidebar.appendChild(navItems);
        return { sidebar, navItems };
      }

      // 确保冷启动时 document.body 中没有任何宿主侧栏节点
      assert(!document.querySelector('[data-testid="plugins-button"]'), '初始不应存在宿主侧栏');

      const insightsCtrl = window.AGInsightsAndViews.createSidebarInsightsHostController({
        document,
        window,
        lang: 'zh-CN',
        getInsightsData: () => ({ summary: {}, dailyMap: {}, sessions: [] })
      });
      const communityCtrl = window.AGCommunityLounge.createCommunityLoungeController({
        document,
        window,
        lang: 'zh-CN',
        version: '1.1.9',
        t: (k, vars, l) => window.__TEST_I18N__.tForLang(l || 'zh-CN', k, vars)
      });

      // === 场景 A：Ctrl+R 冷启动 React 延迟水合 ===
      const bootInsightsRes = insightsCtrl.syncMount('zh-CN');
      const bootCommunityRes = communityCtrl.syncMount('zh-CN');
      assert(bootInsightsRes === false, '场景A：首帧空 DOM 时 insightsCtrl.syncMount 应返回 false');
      assert(bootCommunityRes === false, '场景A：首帧空 DOM 时 communityCtrl.syncMount 应返回 false');

      await waitMs(100);
      const { sidebar: sidebar1, navItems: navItems1 } = createSidebarDom('1');
      const mainEl = document.createElement('main');
      const convView = document.createElement('div');
      convView.setAttribute('data-testid', 'conversation-view');
      mainEl.appendChild(convView);
      document.body.appendChild(sidebar1);
      document.body.appendChild(mainEl);

      // 不手动再调任何 syncMount，仅等待单帧/两帧 rAF
      await waitFrames(3);

      const insightsBtnA = document.getElementById('ag-sidebar-insights-btn');
      const communityBtnA = document.getElementById('ag-sidebar-community-btn');
      assert(insightsBtnA && insightsBtnA.isConnected, '场景A：#ag-sidebar-insights-btn 必须在水合后自动挂载');
      assert(communityBtnA && communityBtnA.isConnected, '场景A：#ag-sidebar-community-btn 必须在水合后自动挂载');
      assert(sidebar1.contains(insightsBtnA) && sidebar1.contains(communityBtnA), '场景A：两个按钮均应位于 .bg-sidebar 内');

      const rowsA = Array.from(navItems1.children);
      const idxPluginsA = rowsA.findIndex((r) => r.querySelector('[data-testid="plugins-button"]'));
      const idxInsightsA = rowsA.findIndex((r) => r.contains(insightsBtnA));
      const idxCommunityA = rowsA.findIndex((r) => r.contains(communityBtnA));
      assert(idxPluginsA >= 0 && idxInsightsA === idxPluginsA + 1 && idxCommunityA === idxInsightsA + 1,
        '场景A：顺序必须严格为 plugins-button -> 上下文汇总 -> 社区讨论，实际=' + JSON.stringify({ idxPluginsA, idxInsightsA, idxCommunityA }));

      // === 场景 B：原生插件 plugin-nav-items 二次 reconcile 抹除子节点 ===
      const commRowToWipe = communityBtnA.closest('[data-ag-sidebar-community-row="true"]') || communityBtnA;
      commRowToWipe.remove();
      const pluginNavItems = document.createElement('div');
      pluginNavItems.id = 'sidebar-plugin-nav-items';
      const canvaBtn = document.createElement('button');
      canvaBtn.textContent = 'Canva';
      pluginNavItems.appendChild(canvaBtn);
      navItems1.appendChild(pluginNavItems);

      await waitFrames(3);

      const communityBtnB = document.getElementById('ag-sidebar-community-btn');
      const insightsBtnB = document.getElementById('ag-sidebar-insights-btn');
      assert(communityBtnB && communityBtnB.isConnected, '场景B：被抹除后 #ag-sidebar-community-btn 必须单帧自愈重挂');
      assert(document.querySelectorAll('#ag-sidebar-community-btn').length === 1, '场景B：社区讨论按钮必须全局唯一');
      const rowsB = Array.from(navItems1.children);
      const idxInsightsB = rowsB.findIndex((r) => r.contains(insightsBtnB));
      const idxCommunityB = rowsB.findIndex((r) => r.contains(communityBtnB));
      const idxPluginNavB = rowsB.findIndex((r) => r === pluginNavItems);
      assert(idxInsightsB >= 0 && idxCommunityB === idxInsightsB + 1 && idxPluginNavB === idxCommunityB + 1,
        '场景B：自愈后社区讨论必须回到上下文汇总正下方、#sidebar-plugin-nav-items 上方，实际=' + JSON.stringify({ idxInsightsB, idxCommunityB, idxPluginNavB }));

      // 额外验证 insights 在外层 .bg-sidebar 绑定下也能感知内层 sidebar-navigation-items 子节点被抹除（subtree: true）
      const insightsRowToWipe = insightsBtnB.closest('[data-ag-sidebar-insights-row="true"]') || insightsBtnB;
      insightsRowToWipe.remove();
      await waitFrames(3);
      const insightsBtnB2 = document.getElementById('ag-sidebar-insights-btn');
      assert(insightsBtnB2 && insightsBtnB2.isConnected, '场景B补充：内层抹除 #ag-sidebar-insights-btn 后必须因 subtree:true 单帧自愈重挂');
      assert(document.querySelectorAll('#ag-sidebar-insights-btn').length === 1, '场景B补充：上下文汇总按钮必须全局唯一');

      // === 场景 C：左栏折叠再展开，整棵 .bg-sidebar 卸载并替换为全新 DOM 节点 ===
      sidebar1.remove();
      assert(!document.getElementById('ag-sidebar-insights-btn'), '场景C：卸载旧侧栏后旧 insights 按钮应离线');
      assert(!document.getElementById('ag-sidebar-community-btn'), '场景C：卸载旧侧栏后旧 community 按钮应离线');
      await waitMs(50);

      const { sidebar: sidebar2, navItems: navItems2 } = createSidebarDom('2');
      document.body.insertBefore(sidebar2, mainEl);
      await waitFrames(3);

      const insightsBtnC = document.getElementById('ag-sidebar-insights-btn');
      const communityBtnC = document.getElementById('ag-sidebar-community-btn');
      assert(insightsBtnC && insightsBtnC.isConnected && sidebar2.contains(insightsBtnC),
        '场景C：整棵替换后 #ag-sidebar-insights-btn 必须自动重挂进新 .bg-sidebar');
      assert(communityBtnC && communityBtnC.isConnected && sidebar2.contains(communityBtnC),
        '场景C：整棵替换后 #ag-sidebar-community-btn 必须自动重挂进新 .bg-sidebar');
      assert(document.querySelectorAll('#ag-sidebar-insights-btn').length === 1, '场景C：insights 按钮不可有重复残留');
      assert(document.querySelectorAll('#ag-sidebar-community-btn').length === 1, '场景C：community 按钮不可有重复残留');
      const rowsC = Array.from(navItems2.children);
      const idxPluginsC = rowsC.findIndex((r) => r.querySelector('[data-testid="plugins-button"]'));
      const idxInsightsC = rowsC.findIndex((r) => r.contains(insightsBtnC));
      const idxCommunityC = rowsC.findIndex((r) => r.contains(communityBtnC));
      assert(idxPluginsC >= 0 && idxInsightsC === idxPluginsC + 1 && idxCommunityC === idxInsightsC + 1,
        '场景C：新侧栏内顺序仍须为 plugins-button -> 上下文汇总 -> 社区讨论');

      // === 场景 D：完整模式 & 精简模式下，高频对话流 200 次 mutation 零风暴校验 ===
      // D-1：双按钮在位态
      const countInsBefore1 = insightsCtrl.getState().syncMountCount;
      const countComBefore1 = communityCtrl.getState().syncMountCount;
      const insRef1 = insightsBtnC;
      const comRef1 = communityBtnC;
      for (let i = 0; i < 200; i += 1) {
        const chunk = document.createElement('p');
        chunk.textContent = 'streaming token chunk #' + i;
        convView.appendChild(chunk);
        if (i % 10 === 9) await Promise.resolve();
      }
      await waitFrames(3);
      assert(insightsCtrl.getState().syncMountCount === countInsBefore1,
        '场景D-1：双按钮在位时 200 次流式更新 insights syncMount 重入次数必须为 0，实际增量=' + (insightsCtrl.getState().syncMountCount - countInsBefore1));
      assert(communityCtrl.getState().syncMountCount === countComBefore1,
        '场景D-1：双按钮在位时 200 次流式更新 community syncMount 重入次数必须为 0，实际增量=' + (communityCtrl.getState().syncMountCount - countComBefore1));
      assert(document.getElementById('ag-sidebar-insights-btn') === insRef1, '场景D-1：insights 按钮节点不可被重建');
      assert(document.getElementById('ag-sidebar-community-btn') === comRef1, '场景D-1：community 按钮节点不可被重建');

      // D-2：精简模式侧栏态（隐藏 insights 侧栏入口，仅保留社区讨论按钮）
      insightsCtrl.setSidebarNavEntryHidden(true);
      await waitFrames(2);
      assert(!document.getElementById('ag-sidebar-insights-btn'), '场景D-2：精简模式隐藏 profileHome 入口后 insights 侧栏按钮应隐藏');
      const comRefCompact = document.getElementById('ag-sidebar-community-btn');
      assert(comRefCompact && comRefCompact.isConnected, '场景D-2：精简模式下社区讨论按钮必须保持在位');

      const countInsBefore2 = insightsCtrl.getState().syncMountCount;
      const countComBefore2 = communityCtrl.getState().syncMountCount;
      for (let i = 0; i < 200; i += 1) {
        const msg = document.createElement('div');
        msg.textContent = 'compact streaming delta #' + i;
        convView.appendChild(msg);
        if (i % 10 === 9) await Promise.resolve();
      }
      await waitFrames(3);
      assert(insightsCtrl.getState().syncMountCount === countInsBefore2,
        '场景D-2：精简模式下 200 次流式更新 insights syncMount 重入次数必须为 0，实际增量=' + (insightsCtrl.getState().syncMountCount - countInsBefore2));
      assert(communityCtrl.getState().syncMountCount === countComBefore2,
        '场景D-2：精简模式下 200 次流式更新 community syncMount 重入次数必须为 0，实际增量=' + (communityCtrl.getState().syncMountCount - countComBefore2));
      assert(document.getElementById('ag-sidebar-community-btn') === comRefCompact, '场景D-2：精简模式社区讨论按钮引用必须恒等');

      // 清理 destroy() 后不应再响应侧栏替换
      insightsCtrl.destroy();
      communityCtrl.destroy();
      sidebar2.remove();
      await waitMs(20);
      const { sidebar: sidebar3 } = createSidebarDom('3');
      document.body.insertBefore(sidebar3, mainEl);
      await waitFrames(3);
      assert(!document.getElementById('ag-sidebar-insights-btn'), 'destroy 后不应再挂载 insights 按钮');
      assert(!document.getElementById('ag-sidebar-community-btn'), 'destroy 后不应再挂载 community 按钮');

      document.body.textContent = 'PASS';
    })().catch((err) => {
      document.body.textContent = 'ERR:' + (err && err.stack ? err.stack : String(err));
    });
  </script>
</body>
</html>`, 'utf8');

    const dom = await execFileAsync(browser, [
      '--headless=new',
      '--no-first-run',
      '--disable-gpu',
      '--no-proxy-server',
      '--window-size=1280,820',
      '--user-data-dir=' + path.join(tmp, 'prof'),
      '--virtual-time-budget=15000',
      '--dump-dom',
      pathToFileURL(htmlFile).href
    ], { encoding: 'utf8', timeout: 45000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 });

    const bodyMatch = dom.match(/<body[^>]*>([\s\S]*?)<\/body>/);
    const body = bodyMatch ? bodyMatch[1].trim() : dom.slice(-400);
    assert.equal(body, 'PASS', `四场景侧栏自愈 E2E 失败: ${body}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('3. 真浏览器集成验证：完整 lib/meter-renderer.js 在精简模式 Ctrl+R 冷启动延迟水合与整栏重绘后立即自愈挂载社区讨论按钮', async (t) => {
  const browser = findBrowserExecutable();
  if (!browser) {
    t.skip('未检测到本机 Chromium/Edge 可执行文件');
    return;
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v119-compact-bundle-'));
  const corePath = path.join(ROOT, 'lib', 'meter-core.js');
  const bundlePath = path.join(ROOT, 'lib', 'meter-renderer.js');
  const coreCode = fs.readFileSync(corePath, 'utf8');
  const bundleCode = fs.readFileSync(bundlePath, 'utf8');

  const htmlText = `<!doctype html>
<html lang="zh-CN" data-theme="dark">
<head>
  <meta charset="utf-8" />
  <style>
    html, body { margin: 0; padding: 0; width: 1280px; height: 820px; background: #14161a; color: #e5e7eb; display: flex; }
    .bg-sidebar { width: 256px; flex: 0 0 256px; display: flex; flex-direction: column; padding: 8px; box-sizing: border-box; }
    [data-testid="sidebar-navigation-items"] { display: flex; flex-direction: column; gap: 4px; }
    .nav-row { display: flex; align-items: center; }
    .nav-row > button { width: 100%; height: 32px; display: flex; align-items: center; gap: 8px; padding: 0 10px; font-size: 13px; border: 0; background: transparent; color: inherit; }
    main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    [data-testid="conversation-view"] { flex: 1; padding: 12px; }
  </style>
  <script>
    window.__BOOT_ERRORS__ = [];
    window.addEventListener('error', (e) => {
      window.__BOOT_ERRORS__.push(String(e?.message || e));
    });
    try {
      localStorage.setItem('ag_display_mode', 'compact');
      localStorage.setItem('ag_panel_lang', 'zh-CN');
    } catch {}
    window.contextMeterAPI = {
      getSettings: async () => ({ displayMode: 'compact', panelLang: 'zh-CN' }),
      saveSettings: async () => ({ ok: true }),
      getQuotaStatus: async () => ({ ok: false, skipped: true }),
      getTokenHistory: async () => ({ ok: true, summary: {}, dailyMap: {} })
    };
  </script>
</head>
<body>
  <script src="/meter-core.js"></script>
  <script src="/meter-renderer.js"></script>
  <script>
    (async () => {
      const assert = (cond, msg) => {
        if (!cond) throw new Error('ASSERT FAILED: ' + msg);
      };
      const waitMs = (ms) => new Promise((r) => setTimeout(r, ms));
      const waitUntil = async (pred, timeoutMs = 3000) => {
        const start = Date.now();
        while (Date.now() - start < timeoutMs) {
          if (pred()) return true;
          await waitMs(25);
        }
        return false;
      };

      function buildSidebar(tag) {
        const sidebar = document.createElement('div');
        sidebar.className = 'bg-sidebar';
        sidebar.setAttribute('data-tag', tag);
        const navItems = document.createElement('div');
        navItems.setAttribute('data-testid', 'sidebar-navigation-items');
        for (const [tid, txt] of [
          ['new-conversation-button', 'New Conversation'],
          ['automations-button', 'Automations'],
          ['plugins-button', 'Customizations']
        ]) {
          const row = document.createElement('div');
          row.className = 'nav-row';
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.setAttribute('data-testid', tid);
          btn.textContent = txt;
          row.appendChild(btn);
          navItems.appendChild(row);
        }
        sidebar.appendChild(navItems);
        return { sidebar, navItems };
      }

      // 首帧无侧栏：等待 120ms 后模拟 Antigravity 2.43.0 React 水合
      assert(!document.getElementById('ag-sidebar-community-btn'), '冷启动空 DOM 时不应提前存在社区讨论按钮');
      await waitMs(120);

      const { sidebar: sb1, navItems: nav1 } = buildSidebar('first');
      const mainEl = document.createElement('main');
      const convView = document.createElement('div');
      convView.setAttribute('data-testid', 'conversation-view');
      mainEl.appendChild(convView);
      document.body.appendChild(sb1);
      document.body.appendChild(mainEl);

      const mounted1 = await waitUntil(() => {
        const b = document.getElementById('ag-sidebar-community-btn');
        return Boolean(b && b.isConnected && sb1.contains(b));
      }, 2000);
      assert(mounted1, '精简模式冷启动延迟水合后，#ag-sidebar-community-btn 必须自动挂入 .bg-sidebar; diag=' + JSON.stringify({
        ver: window.__AGContextMeter?.version,
        errs: window.__BOOT_ERRORS__,
        suspended: window.__AGContextMeter?.isPluginSuspendedForTest?.(),
        hasCL: Boolean(window.AGCommunityLounge),
        hasIV: Boolean(window.AGInsightsAndViews),
        mode: document.getElementById('ag-context-meter')?.getAttribute('data-display-mode'),
        btn: Boolean(document.getElementById('ag-sidebar-community-btn')),
        insBtn: Boolean(document.getElementById('ag-sidebar-insights-btn'))
      }));

      // 模拟原生插件 sidebar-plugin-nav-items 二次 reconcile 抹除社区讨论按钮
      const oldBtn1 = document.getElementById('ag-sidebar-community-btn');
      (oldBtn1.closest('[data-ag-sidebar-community-row="true"]') || oldBtn1).remove();
      const pluginItems = document.createElement('div');
      pluginItems.id = 'sidebar-plugin-nav-items';
      pluginItems.innerHTML = '<button type="button">AGY-Context</button>';
      nav1.appendChild(pluginItems);

      const healed1 = await waitUntil(() => {
        const b = document.getElementById('ag-sidebar-community-btn');
        return Boolean(b && b.isConnected && sb1.contains(b));
      }, 2000);
      assert(healed1, '精简模式下被原生插件重绘抹除后，#ag-sidebar-community-btn 必须自动自愈重挂');

      // 模拟整棵 .bg-sidebar 卸载并替换为全新节点
      sb1.remove();
      await waitMs(60);
      const { sidebar: sb2 } = buildSidebar('second');
      document.body.insertBefore(sb2, mainEl);

      const healed2 = await waitUntil(() => {
        const b = document.getElementById('ag-sidebar-community-btn');
        return Boolean(b && b.isConnected && sb2.contains(b));
      }, 2000);
      assert(healed2, '精简模式下整棵 .bg-sidebar 替换后，#ag-sidebar-community-btn 必须自动自愈重挂进新侧栏');

      // 高频 200 次对话流 mutation 期间，按钮保持同一节点引用不被重挂
      const stableBtnRef = document.getElementById('ag-sidebar-community-btn');
      for (let i = 0; i < 200; i += 1) {
        const p = document.createElement('p');
        p.textContent = 'compact bundle stream #' + i;
        convView.appendChild(p);
        if (i % 20 === 19) await Promise.resolve();
      }
      await waitMs(120);
      assert(document.getElementById('ag-sidebar-community-btn') === stableBtnRef,
        '精简模式高频 200 次对话流更新期间，#ag-sidebar-community-btn 节点引用必须稳定不重建');
      assert(document.querySelectorAll('#ag-sidebar-community-btn').length === 1,
        '精简模式全局只能存在 1 个 #ag-sidebar-community-btn');

      try { window.__AGContextMeter?.dispose?.(); } catch {}
      document.body.textContent = 'PASS';
    })().catch((err) => {
      document.body.textContent = 'ERR:' + (err && err.stack ? err.stack : String(err));
    });
  </script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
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
    res.end(htmlText);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  try {
    const dom = await execFileAsync(browser, [
      '--headless=new',
      '--no-first-run',
      '--disable-gpu',
      '--no-proxy-server',
      '--window-size=1280,820',
      '--user-data-dir=' + path.join(tmp, 'prof'),
      '--virtual-time-budget=20000',
      '--dump-dom',
      `http://127.0.0.1:${port}/`
    ], { encoding: 'utf8', timeout: 45000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 });

    const bodyMatch = dom.match(/<body[^>]*>([\s\S]*?)<\/body>/);
    const body = bodyMatch ? bodyMatch[1].trim() : dom.slice(-400);
    assert.equal(body, 'PASS', `完整 bundle 精简模式自愈集成测试失败: ${body}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('4. 跨隔离世界双实例并发挂载零乒乓互删验证：兼容未重启旧 1.1.7 Preload 无损收编 + 双新版跨世界自动停机', async (t) => {
  const browser = findBrowserExecutable();
  if (!browser) {
    t.skip('未检测到本机 Chromium/Edge 可执行文件');
    return;
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1110-cross-world-'));
  const corePath = path.join(ROOT, 'lib', 'meter-core.js');
  const bundlePath = path.join(ROOT, 'lib', 'meter-renderer.js');
  const coreCode = fs.readFileSync(corePath, 'utf8');
  const bundleCode = fs.readFileSync(bundlePath, 'utf8');

  const htmlText = `<!doctype html>
<html lang="zh-CN" data-theme="dark">
<head>
  <meta charset="utf-8" />
  <style>
    html, body { margin: 0; padding: 0; width: 1280px; height: 820px; background: #14161a; color: #e5e7eb; display: flex; }
    .bg-sidebar { width: 256px; flex: 0 0 256px; display: flex; flex-direction: column; padding: 8px; box-sizing: border-box; }
    [data-testid="sidebar-navigation-items"] { display: flex; flex-direction: column; gap: 4px; }
    .nav-row { display: flex; align-items: center; }
    .nav-row > button { width: 100%; height: 32px; display: flex; align-items: center; gap: 8px; padding: 0 10px; font-size: 13px; border: 0; background: transparent; color: inherit; cursor: pointer; }
    main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    [data-testid="conversation-view"] { flex: 1; padding: 12px; }
  </style>
  <script>
    window.__BOOT_ERRORS__ = [];
    window.addEventListener('error', (e) => {
      window.__BOOT_ERRORS__.push(String(e?.message || e));
    });
    try {
      localStorage.setItem('ag_display_mode', 'full');
      localStorage.setItem('ag_panel_lang', 'zh-CN');
    } catch {}
    window.contextMeterAPI = {
      getSettings: async () => ({ displayMode: 'full', panelLang: 'zh-CN' }),
      saveSettings: async () => ({ ok: true }),
      getQuotaStatus: async () => ({ ok: false, skipped: true }),
      getTokenHistory: async () => ({ ok: true, summary: {}, dailyMap: {} })
    };
  </script>
</head>
<body>
  <script>
    (async () => {
      const assert = (cond, msg) => {
        if (!cond) throw new Error('ASSERT FAILED: ' + msg);
      };
      const waitMs = (ms) => new Promise((r) => setTimeout(r, ms));
      const waitUntil = async (pred, timeoutMs = 3000) => {
        const start = Date.now();
        while (Date.now() - start < timeoutMs) {
          if (pred()) return true;
          await waitMs(20);
        }
        return false;
      };

      // 1) 构建标准侧栏 DOM
      const sidebar = document.createElement('div');
      sidebar.className = 'bg-sidebar';
      const navItems = document.createElement('div');
      navItems.setAttribute('data-testid', 'sidebar-navigation-items');
      for (const [tid, txt] of [
        ['new-conversation-button', 'New Conversation'],
        ['automations-button', 'Automations'],
        ['plugins-button', 'Customizations']
      ]) {
        const row = document.createElement('div');
        row.className = 'nav-row';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.setAttribute('data-testid', tid);
        btn.className = 'flex items-center gap-2 px-2 py-1 rounded';
        btn.textContent = txt;
        row.appendChild(btn);
        navItems.appendChild(row);
      }
      sidebar.appendChild(navItems);
      const mainEl = document.createElement('main');
      const convView = document.createElement('div');
      convView.setAttribute('data-testid', 'conversation-view');
      mainEl.appendChild(convView);
      document.body.appendChild(sidebar);
      document.body.appendChild(mainEl);

      // 2) 模拟世界 A：未带 supersede 监听的旧 1.1.7 Preload 隔离世界实例（挂载在独立 scopeA 对象上，共享同一 document）
      const scopeA = {
        version: '1.1.7',
        legacyInsightsClicks: 0,
        legacyCommunityClicks: 0,
        legacyHealCount: 0,
        insightsBtn: null,
        insightsRow: null,
        communityBtn: null,
        communityRow: null,
        observer: null
      };
      const mountLegacyWorldA = () => {
        // 旧 1.1.7 宿主容器（不带 data-meter-version 属性）
        const oldHost = document.createElement('div');
        oldHost.id = 'ag-context-meter';
        document.body.appendChild(oldHost);

        const insRow = document.createElement('div');
        insRow.className = 'nav-row';
        insRow.setAttribute('data-ag-sidebar-insights-row', 'true');
        const insBtn = document.createElement('button');
        insBtn.id = 'ag-sidebar-insights-btn';
        insBtn.type = 'button';
        insBtn.setAttribute('data-ag-sidebar-insights', 'true');
        insBtn.innerHTML = '<span class="truncate ag-sidebar-insights-label">上下文汇总</span>';
        insBtn.addEventListener('click', () => { scopeA.legacyInsightsClicks += 1; });
        insRow.appendChild(insBtn);
        navItems.appendChild(insRow);

        const commRow = document.createElement('div');
        commRow.className = 'nav-row';
        commRow.setAttribute('data-ag-sidebar-community-row', 'true');
        const commBtn = document.createElement('button');
        commBtn.id = 'ag-sidebar-community-btn';
        commBtn.type = 'button';
        commBtn.setAttribute('data-ag-sidebar-community', 'true');
        commBtn.innerHTML = '<span class="truncate ag-sidebar-community-label">社区讨论</span>';
        commBtn.addEventListener('click', () => { scopeA.legacyCommunityClicks += 1; });
        commRow.appendChild(commBtn);
        navItems.appendChild(commRow);

        scopeA.insightsBtn = insBtn;
        scopeA.insightsRow = insRow;
        scopeA.communityBtn = commBtn;
        scopeA.communityRow = commRow;

        // 模拟旧 1.1.7 的 MutationObserver：只要自己的按钮被拔掉，立刻暴力 dedupe 并重建（若新版胆敢 remove 就会触发 60fps 乒乓互删）
        scopeA.observer = new MutationObserver(() => {
          if (!scopeA.insightsBtn.isConnected) {
            scopeA.legacyHealCount += 1;
            document.querySelectorAll('#ag-sidebar-insights-btn').forEach((n) => n.remove());
            navItems.appendChild(scopeA.insightsRow);
          }
          if (!scopeA.communityBtn.isConnected) {
            scopeA.legacyHealCount += 1;
            document.querySelectorAll('#ag-sidebar-community-btn').forEach((n) => n.remove());
            navItems.appendChild(scopeA.communityRow);
          }
        });
        scopeA.observer.observe(sidebar, { childList: true, subtree: true });
      };
      mountLegacyWorldA();

      // 3) 挂载 Element.prototype.remove / Node.prototype.removeChild 探针计数
      const removeCounts = { insights: 0, community: 0 };
      const countRemovedTarget = (node) => {
        if (!node || typeof node !== 'object') return;
        const id = node.id || '';
        if (id === 'ag-sidebar-insights-btn' || (typeof node.querySelector === 'function' && node.querySelector('#ag-sidebar-insights-btn'))) {
          removeCounts.insights += 1;
        }
        if (id === 'ag-sidebar-community-btn' || (typeof node.querySelector === 'function' && node.querySelector('#ag-sidebar-community-btn'))) {
          removeCounts.community += 1;
        }
      };
      const origRemove = Element.prototype.remove;
      const origRemoveChild = Node.prototype.removeChild;
      Element.prototype.remove = function patchedRemove() {
        countRemovedTarget(this);
        return origRemove.call(this);
      };
      Node.prototype.removeChild = function patchedRemoveChild(child) {
        countRemovedTarget(child);
        return origRemoveChild.call(this, child);
      };

      // 4) 注入完整 lib/meter-renderer.js（世界 B，Main World）
      const [coreSrc, bundleSrc] = await Promise.all([
        fetch('/meter-core.js').then((r) => r.text()),
        fetch('/meter-renderer.js').then((r) => r.text())
      ]);
      (0, eval)(coreSrc);
      (0, eval)(bundleSrc);

      const bootedB = await waitUntil(() => Boolean(
        window.__AGContextMeter
        && document.getElementById('ag-context-meter')?.getAttribute('data-meter-version')
        && document.getElementById('ag-sidebar-insights-btn')?.getAttribute('data-ag-si-owner')
        && document.getElementById('ag-sidebar-community-btn')?.getAttribute('data-ag-cl-owner')
      ), 3000);
      assert(bootedB, '世界 B 启动并完成双按钮无损收编失败; diag=' + JSON.stringify({
        ver: window.__AGContextMeter?.version,
        domVer: document.getElementById('ag-context-meter')?.getAttribute('data-meter-version'),
        siOwner: document.getElementById('ag-sidebar-insights-btn')?.getAttribute('data-ag-si-owner'),
        clOwner: document.getElementById('ag-sidebar-community-btn')?.getAttribute('data-ag-cl-owner'),
        errs: window.__BOOT_ERRORS__
      }));

      // 5) 静置观察 600ms，分多次采样断言零删除、全程 isConnected === true、引用恒等
      for (let i = 0; i < 6; i += 1) {
        await waitMs(100);
        const curIns = document.getElementById('ag-sidebar-insights-btn');
        const curCom = document.getElementById('ag-sidebar-community-btn');
        assert(curIns && curIns.isConnected === true, '600ms 采样 #' + i + '：#ag-sidebar-insights-btn 必须全程在位');
        assert(curCom && curCom.isConnected === true, '600ms 采样 #' + i + '：#ag-sidebar-community-btn 必须全程在位');
        assert(curIns === scopeA.insightsBtn, '600ms 采样 #' + i + '：#ag-sidebar-insights-btn 必须无损复用原节点引用');
        assert(curCom === scopeA.communityBtn, '600ms 采样 #' + i + '：#ag-sidebar-community-btn 必须无损复用原节点引用');
        assert(document.querySelectorAll('#ag-sidebar-insights-btn').length === 1, 'insights 按钮必须全局唯一');
        assert(document.querySelectorAll('#ag-sidebar-community-btn').length === 1, 'community 按钮必须全局唯一');
      }
      assert(removeCounts.insights === 0, '600ms 内 #ag-sidebar-insights-btn 被删除次数必须严格为 0，实际=' + removeCounts.insights);
      assert(removeCounts.community === 0, '600ms 内 #ag-sidebar-community-btn 被删除次数必须严格为 0，实际=' + removeCounts.community);
      assert(scopeA.legacyHealCount === 0, '旧 1.1.7 隔离世界 MutationObserver 必须全程休眠，实际触发次数=' + scopeA.legacyHealCount);

      // 6) 点击已被收编的按钮：验证旧 1.1.7 回调被 stopImmediatePropagation 阻断，由最新世界 B 接管打开
      scopeA.communityBtn.click();
      await waitMs(60);
      assert(scopeA.legacyCommunityClicks === 0, '点击收编后的社区按钮不得触发旧 1.1.7 监听器，实际=' + scopeA.legacyCommunityClicks);
      assert(Boolean(document.getElementById('ag-community-lounge-page')), '点击收编后的社区按钮必须打开最新社区讨论页');

      scopeA.insightsBtn.click();
      await waitMs(60);
      assert(scopeA.legacyInsightsClicks === 0, '点击收编后的上下文汇总按钮不得触发旧 1.1.7 监听器，实际=' + scopeA.legacyInsightsClicks);
      assert(Boolean(document.getElementById('ag-context-insights-page')), '点击收编后的上下文汇总按钮必须打开最新上下文汇总页');

      // 清理第一阶段现场，进入第二阶段：两个新版 1.1.10 跨世界实例先后挂载，验证 cross-world-supersede 自毁停机
      scopeA.observer.disconnect();
      window.__AGContextMeter.dispose();
      assert(window.__AGContextMeter.isDisposedForTest() === true, '第一阶段世界 B dispose 后 isDisposedForTest 应为 true');
      document.querySelectorAll('#ag-sidebar-insights-btn, #ag-sidebar-community-btn, [data-ag-sidebar-insights-row], [data-ag-sidebar-community-row]').forEach((n) => origRemove.call(n));
      removeCounts.insights = 0;
      removeCounts.community = 0;

      const createIsolatedWorldProxy = (worldTag) => {
        const ownStore = Object.create(null);
        const isolatedKeys = new Set([
          '__AGContextMeter',
          '__AGContextMeterCore',
          '__AGContextMeterDisposers',
          '__AGContextMeterActiveHost',
          '__AGContextMeterPluginGate',
          '__AGContextMeterSettings',
          '__AGContextMeterHostTransport',
          '__AGContextMeterLive',
          '__AGContextMeterOfficialPluginState',
          'AGInsightsAndViews',
          'AGCommunityLounge',
          'AGPluginToggleGate',
          '__agContextMeterViews',
          '__AGRightPaneSession',
          '__AG_WORLD_TAG__'
        ]);
        ownStore.__AG_WORLD_TAG__ = worldTag;
        const proxy = new Proxy(window, {
          get(target, prop, receiver) {
            if (prop === 'window' || prop === 'self' || prop === 'globalThis') return proxy;
            if (isolatedKeys.has(prop) || Object.prototype.hasOwnProperty.call(ownStore, prop)) {
              return ownStore[prop];
            }
            const v = Reflect.get(target, prop, target);
            return typeof v === 'function' ? v.bind(target) : v;
          },
          set(target, prop, value) {
            if (isolatedKeys.has(prop) || String(prop).startsWith('__AG') || String(prop).startsWith('AG')) {
              ownStore[prop] = value;
              return true;
            }
            target[prop] = value;
            return true;
          },
          has(target, prop) {
            if (isolatedKeys.has(prop) || Object.prototype.hasOwnProperty.call(ownStore, prop)) {
              return prop in ownStore;
            }
            return prop in target;
          },
          deleteProperty(target, prop) {
            if (isolatedKeys.has(prop) || Object.prototype.hasOwnProperty.call(ownStore, prop)) {
              delete ownStore[prop];
              return true;
            }
            return delete target[prop];
          }
        });
        return { proxy, ownStore };
      };

      const evalInIsolatedWorld = (worldProxy, code) => {
        const fn = new Function('globalThis', 'window', 'self', code);
        return fn.call(worldProxy, worldProxy, worldProxy, worldProxy);
      };

      const world1 = createIsolatedWorldProxy('isolated-preload-v1110');
      const world2 = createIsolatedWorldProxy('main-sidecar-v1110');

      evalInIsolatedWorld(world1.proxy, coreSrc);
      evalInIsolatedWorld(world1.proxy, bundleSrc);
      const epoch1 = document.documentElement.getAttribute('data-ag-meter-instance');
      assert(Boolean(epoch1), '新版隔离世界 1 必须写入 data-ag-meter-instance');
      assert(world1.ownStore.__AGContextMeter?.isDisposedForTest?.() === false, '新版隔离世界 1 启动后应处于存活态');

      // 紧接着在完全独立的 world2（看不到 world1.__AGContextMeter）启动第二份新版 1.1.10
      evalInIsolatedWorld(world2.proxy, coreSrc);
      evalInIsolatedWorld(world2.proxy, bundleSrc);
      const epoch2 = document.documentElement.getAttribute('data-ag-meter-instance');
      assert(Boolean(epoch2) && epoch2 !== epoch1, '新版世界 2 必须写入新的 data-ag-meter-instance');
      assert(world1.ownStore.__AGContextMeter?.isDisposedForTest?.() === true, '收到 ag-context-meter:cross-world-supersede 后，新版世界 1 必须立即自动 isDisposed === true 彻底停机');
      assert(world2.ownStore.__AGContextMeter?.isDisposedForTest?.() === false, '新版世界 2 必须保持唯一存活态');

      // 归零计数后再观察 300ms，确认新版世界 2 独占双按钮、零乒乓互删
      const mountedWorld2 = await waitUntil(() => Boolean(
        document.getElementById('ag-sidebar-insights-btn')?.isConnected
        && document.getElementById('ag-sidebar-community-btn')?.isConnected
      ), 2000);
      assert(mountedWorld2, '新版世界 2 接管后双按钮必须在位');
      removeCounts.insights = 0;
      removeCounts.community = 0;
      await waitMs(300);
      assert(removeCounts.insights === 0 && removeCounts.community === 0,
        '新版双世界交接后 300ms 内零互删，实际=' + JSON.stringify(removeCounts));
      assert(document.getElementById('ag-sidebar-insights-btn')?.isConnected === true, '交接后 insights 按钮保持在位');
      assert(document.getElementById('ag-sidebar-community-btn')?.isConnected === true, '交接后 community 按钮保持在位');

      world2.ownStore.__AGContextMeter?.dispose?.();
      Element.prototype.remove = origRemove;
      Node.prototype.removeChild = origRemoveChild;
      document.body.textContent = 'PASS';
    })().catch((err) => {
      document.body.textContent = 'ERR:' + (err && err.stack ? err.stack : String(err));
    });
  </script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    if (req.url === '/meter-core.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(coreCode);
      return;
    }
    if (req.url && req.url.startsWith('/meter-renderer.js')) {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(bundleCode);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(htmlText);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  try {
    const dom = await execFileAsync(browser, [
      '--headless=new',
      '--no-first-run',
      '--disable-gpu',
      '--no-proxy-server',
      '--window-size=1280,820',
      '--user-data-dir=' + path.join(tmp, 'prof'),
      '--virtual-time-budget=25000',
      '--dump-dom',
      `http://127.0.0.1:${port}/`
    ], { encoding: 'utf8', timeout: 45000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 });

    const bodyMatch = dom.match(/<body[^>]*>([\s\S]*?)<\/body>/);
    const body = bodyMatch ? bodyMatch[1].trim() : dom.slice(-400);
    assert.equal(body, 'PASS', `跨隔离世界双实例并发挂载零乒乓互删 E2E 失败: ${body}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('5. live-host 跨世界版本识别：inspectPageInjectionState 与 evaluatePageNeedsReinject 正确识别同版本 Electron Preload 避免重复注入', async () => {
  const vm = require('node:vm');
  const { inspectPageInjectionState, evaluatePageNeedsReinject } = require('../lib/live-host');

  const runProbeWithDom = (domEnv, expectedVer, expectedPort) => {
    const page = {
      id: 'page-preload-1',
      type: 'page',
      url: 'http://127.0.0.1:41000/c/preload',
      webSocketDebuggerUrl: 'ws://127.0.0.1:59001/devtools/page/page-preload-1'
    };
    let capturedExpr = '';
    const cdpClientFactory = async () => ({
      async evaluateValue(expr) {
        capturedExpr = expr;
        const sandbox = {
          window: domEnv.window || {},
          document: domEnv.document
        };
        return vm.runInNewContext(expr, sandbox);
      },
      close() {}
    });
    return {
      runInspect: async () => inspectPageInjectionState(await cdpClientFactory(), expectedVer, expectedPort),
      runEvaluate: async () => evaluatePageNeedsReinject(page, {
        expectedVer,
        expectedPort,
        cdpClientFactory,
        probeOwnerHealthFn: async () => false
      }),
      getCapturedExpr: () => capturedExpr
    };
  };

  const makeMockDoc = ({ hostVer = '', docVer = '', docSuspended = false, hasHost = true }) => ({
    documentElement: {
      getAttribute(k) {
        if (k === 'data-ag-meter-version') return docVer || null;
        if (k === 'data-ag-plugin-suspended') return docSuspended ? 'true' : null;
        return null;
      }
    },
    getElementById(id) {
      if (id !== 'ag-context-meter' || !hasHost) return null;
      return {
        getAttribute(k) {
          if (k === 'data-meter-version') return hostVer || null;
          return null;
        }
      };
    }
  });

  // 场景 1：Main World 无 __AGContextMeter，但共享 DOM 存在同版本 Preload #ag-context-meter[data-meter-version="1.1.10"]
  const sameVer = runProbeWithDom({ window: {}, document: makeMockDoc({ hostVer: '1.1.10' }) }, '1.1.10', 48888);
  const stSame = await sameVer.runInspect();
  assert.equal(stSame.mounted, true);
  assert.equal(stSame.ownerKind, 'preload');
  assert.equal(stSame.version, '1.1.10');
  const verdictSame = await sameVer.runEvaluate();
  assert.equal(verdictSame.status, 'owned_by_preload');
  assert.equal(verdictSame.needsInject, false);
  assert.equal(verdictSame.ownedByAnother, true);

  // 场景 2：Preload 处于插件挂起态（#ag-context-meter 已移除，但 html[data-ag-plugin-suspended="true"] 与 html[data-ag-meter-version="1.1.10"] 存在）
  const suspSame = runProbeWithDom({ window: {}, document: makeMockDoc({ hasHost: false, docVer: '1.1.10', docSuspended: true }) }, '1.1.10', 48888);
  const verdictSusp = await suspSame.runEvaluate();
  assert.equal(verdictSusp.status, 'owned_by_preload');
  assert.equal(verdictSusp.needsInject, false);

  // 场景 3：Preload 为旧版本（1.1.9），Sidecar 为新版本（1.1.10）-> 允许热升级接管
  const olderPreload = runProbeWithDom({ window: {}, document: makeMockDoc({ hostVer: '1.1.9' }) }, '1.1.10', 48888);
  const verdictUpgrade = await olderPreload.runEvaluate();
  assert.equal(verdictUpgrade.status, 'upgrade_older_owner');
  assert.equal(verdictUpgrade.needsInject, true);

  // 场景 4：Preload 为更新版本（1.1.11），Sidecar 为旧版本（1.1.10）-> 不得降级覆盖
  const newerPreload = runProbeWithDom({ window: {}, document: makeMockDoc({ hostVer: '1.1.11' }) }, '1.1.10', 48888);
  const verdictNewer = await newerPreload.runEvaluate();
  assert.equal(verdictNewer.status, 'owned_by_newer');
  assert.equal(verdictNewer.needsInject, false);

  // 场景 5：未带版本属性的旧 1.1.7 Preload -> 识别为 missing，允许热升级接管
  const legacyNoVer = runProbeWithDom({ window: {}, document: makeMockDoc({ hostVer: '', docVer: '' }) }, '1.1.10', 48888);
  const verdictLegacy = await legacyNoVer.runEvaluate();
  assert.equal(verdictLegacy.status, 'missing');
  assert.equal(verdictLegacy.needsInject, true);
});

test('6. 真浏览器热重载回归：连续三次注入完整 lib/meter-renderer.js 后零双实例 60Hz 互殴与零孤儿控制器泄漏', async (t) => {
  const browser = findBrowserExecutable();
  if (!browser) {
    t.skip('未检测到本机 Chromium/Edge 可执行文件');
    return;
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v119-hotreload-single-'));
  const coreCode = fs.readFileSync(path.join(ROOT, 'lib', 'meter-core.js'), 'utf8');
  const bundleCode = fs.readFileSync(path.join(ROOT, 'lib', 'meter-renderer.js'), 'utf8');

  const htmlText = `<!doctype html>
<html lang="zh-CN" data-theme="dark">
<head>
  <meta charset="utf-8" />
  <style>
    html, body { margin: 0; padding: 0; width: 1280px; height: 820px; background: #14161a; color: #e5e7eb; display: flex; }
    .bg-sidebar { width: 256px; flex: 0 0 256px; display: flex; flex-direction: column; padding: 8px; box-sizing: border-box; }
    [data-testid="sidebar-navigation-items"] { display: flex; flex-direction: column; gap: 4px; }
    .nav-row { display: flex; align-items: center; }
    .nav-row > button { width: 100%; height: 32px; display: flex; align-items: center; gap: 8px; padding: 0 10px; font-size: 13px; border: 0; background: transparent; color: inherit; }
    main { flex: 1; min-width: 0; }
  </style>
  <script>
    try {
      localStorage.setItem('ag_display_mode', 'full');
      localStorage.setItem('ag_panel_lang', 'zh-CN');
    } catch {}
    window.contextMeterAPI = {
      getSettings: async () => ({ displayMode: 'full', panelLang: 'zh-CN' }),
      saveSettings: async () => ({ ok: true }),
      getQuotaStatus: async () => ({ ok: false, skipped: true }),
      getTokenHistory: async () => ({ ok: true, summary: {}, dailyMap: {} })
    };
  </script>
</head>
<body>
  <div class="bg-sidebar">
    <div data-testid="sidebar-navigation-items">
      <div class="nav-row"><button type="button" data-testid="new-conversation-button">New Conversation</button></div>
      <div class="nav-row"><button type="button" data-testid="automations-button">Automations</button></div>
      <div class="nav-row"><button type="button" data-testid="plugins-button">Customizations</button></div>
    </div>
  </div>
  <main><div data-testid="conversation-view"></div></main>
  <script src="/meter-core.js"></script>
  <script src="/meter-renderer.js"></script>
  <script>
    (async () => {
      const assert = (cond, msg) => {
        if (!cond) throw new Error('ASSERT FAILED: ' + msg);
      };
      const waitMs = (ms) => new Promise((r) => setTimeout(r, ms));
      const loadScript = (src) => new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = src;
        s.onload = () => resolve();
        s.onerror = (e) => reject(e);
        document.head.appendChild(s);
      });

      await waitMs(120);
      assert(document.getElementById('ag-sidebar-insights-btn')?.isConnected, '首轮注入后 #ag-sidebar-insights-btn 应在位');
      assert(document.getElementById('ag-sidebar-community-btn')?.isConnected, '首轮注入后 #ag-sidebar-community-btn 应在位');

      // 模拟 CDP cli.js live 热重载：连续覆盖注入第二遍与第三遍完整 meter-renderer.js
      await loadScript('/meter-renderer.js?reload=2');
      await waitMs(80);
      await loadScript('/meter-renderer.js?reload=3');
      await waitMs(100);

      // 静默观测 600ms：严禁出现任何双实例互删按钮风暴
      let removeCount = 0;
      const origRemove = Element.prototype.remove;
      Element.prototype.remove = function(...args) {
        if (
          this
          && (
            this.id === 'ag-sidebar-community-btn'
            || this.id === 'ag-sidebar-insights-btn'
            || this.getAttribute?.('data-ag-sidebar-community-row') === 'true'
            || this.getAttribute?.('data-ag-sidebar-insights-row') === 'true'
          )
        ) {
          removeCount += 1;
        }
        return origRemove.apply(this, args);
      };
      const insRef = document.getElementById('ag-sidebar-insights-btn');
      const comRef = document.getElementById('ag-sidebar-community-btn');
      await waitMs(600);
      Element.prototype.remove = origRemove;

      assert(removeCount === 0, '连续热重载后 600ms 静默期按钮移除次数必须严格为 0，实际=' + removeCount);
      assert(document.getElementById('ag-sidebar-insights-btn') === insRef && insRef?.isConnected, '热重载后 insights 按钮必须稳定唯一');
      assert(document.getElementById('ag-sidebar-community-btn') === comRef && comRef?.isConnected, '热重载后 community 按钮必须稳定唯一');
      assert(document.querySelectorAll('#ag-sidebar-insights-btn').length === 1, '热重载后 insights 按钮全局唯一');
      assert(document.querySelectorAll('#ag-sidebar-community-btn').length === 1, '热重载后 community 按钮全局唯一');

      try { window.__AGContextMeter?.dispose?.(); } catch {}
      document.body.textContent = 'PASS';
    })().catch((err) => {
      document.body.textContent = 'ERR:' + (err && err.stack ? err.stack : String(err));
    });
  </script>
</body>
</html>`;

  const server = http.createServer((req, res) => {
    if (req.url === '/meter-core.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(coreCode);
      return;
    }
    if (req.url && req.url.startsWith('/meter-renderer.js')) {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(bundleCode);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(htmlText);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  try {
    const dom = await execFileAsync(browser, [
      '--headless=new',
      '--no-first-run',
      '--disable-gpu',
      '--no-proxy-server',
      '--window-size=1280,820',
      '--user-data-dir=' + path.join(tmp, 'prof'),
      '--virtual-time-budget=20000',
      '--dump-dom',
      `http://127.0.0.1:${port}/`
    ], { encoding: 'utf8', timeout: 45000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 });

    const bodyMatch = dom.match(/<body[^>]*>([\s\S]*?)<\/body>/);
    const body = bodyMatch ? bodyMatch[1].trim() : dom.slice(-400);
    assert.equal(body, 'PASS', `连续热重载零互殴集成测试失败: ${body}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('7. 真浏览器向后兼容回归：旧版 app.asar(v1.1.7) 健康主节点无损收编 + 错位冗余僵尸原位静默隔离双重护盾 0Hz 永久休眠', async (t) => {
  const browser = findBrowserExecutable();
  if (!browser) {
    t.skip('未检测到本机 Chromium/Edge 可执行文件');
    return;
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v1110-legacy-dual-shield-'));
  try {
    const htmlFile = path.join(tmp, 'legacy-zombie.html');
    const i18nFile = path.join(tmp, 'i18n-bundle.js');
    fs.writeFileSync(i18nFile, buildI18nBundleScript(), 'utf8');
    const communityPath = path.join(ROOT, 'src', 'renderer', 'community-lounge.js');

    fs.writeFileSync(htmlFile, `<!doctype html>
<html lang="zh-CN" data-theme="dark">
<head>
  <meta charset="utf-8" />
  <style>
    html, body { margin: 0; padding: 0; width: 1280px; height: 820px; background: #14161a; color: #e5e7eb; display: flex; }
    .bg-sidebar { width: 256px; flex: 0 0 256px; display: flex; flex-direction: column; padding: 8px; }
    [data-testid="sidebar-navigation-items"] { display: flex; flex-direction: column; gap: 4px; position: relative; }
    .nav-row { display: flex; align-items: center; }
    .nav-row > button { width: 100%; height: 32px; display: flex; align-items: center; gap: 8px; }
  </style>
  <script src="${pathToFileURL(i18nFile).href}"></script>
  <script src="${pathToFileURL(communityPath).href}"></script>
</head>
<body>
  <div class="bg-sidebar">
    <div data-testid="sidebar-navigation-items">
      <div class="nav-row"><button type="button" data-testid="new-conversation-button">New Conversation</button></div>
      <div class="nav-row"><button type="button" data-testid="automations-button">Automations</button></div>
      <div class="nav-row"><button type="button" data-testid="plugins-button">Customizations</button></div>
    </div>
  </div>
  <script>
    (async () => {
      const assert = (cond, msg) => { if (!cond) throw new Error('ASSERT FAILED: ' + msg); };
      const waitMs = (ms) => new Promise((r) => setTimeout(r, ms));
      const sidebar = document.querySelector('.bg-sidebar');
      const navItems = document.querySelector('[data-testid="sidebar-navigation-items"]');

      // 场景 1：模拟旧版 v1.1.7 遗留在 navItems 内的健康在位主按钮（无 data-ag-cl-managed）
      let legacyRow = document.createElement('div');
      legacyRow.className = 'nav-row';
      legacyRow.setAttribute('data-ag-sidebar-community-row', 'true');
      let legacyBtn = document.createElement('button');
      legacyBtn.id = 'ag-sidebar-community-btn';
      legacyBtn.setAttribute('data-ag-sidebar-community', 'true');
      legacyBtn.innerHTML = '<span class="truncate ag-sidebar-community-label">Legacy v1.1.7 Community</span>';
      legacyRow.appendChild(legacyBtn);
      navItems.appendChild(legacyRow);

      // 场景 2：同时模拟一枚错位在侧栏外层的多余旧版 v1.1.7 僵尸按钮
      let strayRow = document.createElement('div');
      strayRow.className = 'nav-row';
      strayRow.setAttribute('data-ag-sidebar-community-row', 'true');
      let strayBtn = document.createElement('button');
      strayBtn.setAttribute('data-ag-sidebar-community', 'true');
      strayBtn.textContent = 'Stray Legacy Community';
      strayRow.appendChild(strayBtn);
      sidebar.appendChild(strayRow);

      let legacyZombieRemounts = 0;
      const legacyObserver = new MutationObserver(() => {
        if (legacyBtn && legacyBtn.isConnected !== false && sidebar.contains(legacyBtn) && strayBtn && strayBtn.isConnected !== false && sidebar.contains(strayBtn)) return;
        legacyZombieRemounts += 1;
        document.querySelectorAll('#ag-sidebar-community-btn').forEach((n) => n.remove());
        navItems.appendChild(legacyRow);
      });
      legacyObserver.observe(sidebar, { childList: true, subtree: true });

      // 挂载新版 v1.1.10 控制器
      const ctrl = window.AGCommunityLounge.createCommunityLoungeController({
        document,
        window,
        lang: 'zh-CN',
        version: '1.1.10',
        t: (k, vars, l) => window.__TEST_I18N__.tForLang(l || 'zh-CN', k, vars)
      });
      ctrl.syncMount('zh-CN');

      await waitMs(400);

      assert(legacyZombieRemounts === 0, '旧版 v1.1.7 遗留僵尸观察器必须永久休眠（0 次唤醒），实际=' + legacyZombieRemounts);
      const liveBtns = document.querySelectorAll('#ag-sidebar-community-btn');
      assert(liveBtns.length === 1, '页面全局必须仅有 1 个有效 #ag-sidebar-community-btn，实际=' + liveBtns.length);
      assert(liveBtns[0] === legacyBtn, '同容器健康在位主节点应被无损收编复用');
      assert(liveBtns[0].getAttribute('data-ag-cl-managed') === 'v119', '收编后的唯一有效按钮必须打上新版托管标识');
      assert(liveBtns[0].getBoundingClientRect().height > 0, '收编后的主按钮必须正常可见');
      assert(strayBtn.getAttribute('data-ag-cl-retired') === '1' && strayBtn.isConnected === true, '错位冗余旧版僵尸应被原位静默隔离保持 isConnected=true 避免唤醒僵尸');
      assert(strayRow.getBoundingClientRect().height === 0, '隔离后的错位旧版节点必须 0px 占位不影响布局');

      legacyObserver.disconnect();
      ctrl.destroy();
      document.body.textContent = 'PASS';
    })().catch((err) => {
      document.body.textContent = 'ERR:' + (err && err.stack ? err.stack : String(err));
    });
  </script>
</body>
</html>`, 'utf8');

    const dom = await execFileAsync(browser, [
      '--headless=new',
      '--no-first-run',
      '--disable-gpu',
      '--no-proxy-server',
      '--window-size=1280,820',
      '--user-data-dir=' + path.join(tmp, 'prof'),
      '--virtual-time-budget=15000',
      '--dump-dom',
      pathToFileURL(htmlFile).href
    ], { encoding: 'utf8', timeout: 45000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 });

    const bodyMatch = dom.match(/<body[^>]*>([\s\S]*?)<\/body>/);
    const body = bodyMatch ? bodyMatch[1].trim() : dom.slice(-400);
    assert.equal(body, 'PASS', `旧版在位收编+错位僵尸原位隔离双重护盾回归测试失败: ${body}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
