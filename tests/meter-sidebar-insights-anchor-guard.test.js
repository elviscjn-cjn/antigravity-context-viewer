'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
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

test('1. 静态契约：侧边栏上下文汇总锚点排除会话行与自定义侧栏按钮，剥离绝对定位类并强制 position: relative', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'insights-and-views.js'), 'utf8');
  const bundle = fs.readFileSync(path.join(ROOT, 'lib', 'meter-renderer.js'), 'utf8');

  for (const [label, code] of [['src/renderer/insights-and-views.js', src], ['lib/meter-renderer.js', bundle]]) {
    assert.match(code, /#\$\{SIDEBAR_INSIGHTS_BTN_ID\}\s*\{\s*position:\s*relative\s*!important;/, `${label} 必须为侧边栏入口按钮强制 position: relative !important`);
    assert.match(code, /absolute\|fixed\|inset-0\|top-0\|left-0\|right-0\|bottom-0\|justify-center/, `${label} sanitizeSidebarBtnClass 必须剥离定位与居中类`);
    assert.match(code, /const isExcludedNonNavNode\s*=/, `${label} findSidebarInsightsAnchor 必须使用 isExcludedNonNavNode 过滤非导航节点`);
    assert.match(code, /\^\(customizations\?\|自定义扩展\|自定义\|自訂擴展\|自訂\)\$/, `${label} customizationsNode 回退文本匹配必须带起止锚点`);
    assert.match(code, /\^\(projects\?\|项目\|项目列表\|專案\|專案列表\)\$/, `${label} projectsNode 回退文本匹配必须带起止锚点`);
    assert.match(code, /const trappedInConversationRow\s*=/, `${label} syncMount 必须检测按钮是否误陷入会话行`);
    assert.match(code, /const anchorStaleForPlugins\s*=/, `${label} syncMount 必须在 plugins-button 晚到时跳出快速返回`);
  }
});

test('2. 真浏览器 E2E：排除含「自定义/项目」的会话行、剥离 absolute inset-0、并在 plugins-button 晚到及误陷入时自动迁移自愈', async (t) => {
  const browser = findBrowserExecutable();
  if (!browser) {
    t.skip('未检测到本机 Chromium/Edge 可执行文件');
    return;
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-sidebar-insights-guard-'));
  try {
    const htmlFile = path.join(tmp, 'harness.html');
    const i18nFile = path.join(tmp, 'i18n-bundle.js');
    fs.writeFileSync(i18nFile, buildI18nBundleScript(), 'utf8');
    const insightsPath = path.join(ROOT, 'src', 'renderer', 'insights-and-views.js');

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
    [data-testid="conversation-row-sidebar"] { position: relative; height: 36px; display: flex; align-items: center; }
    .absolute { position: absolute; }
    .inset-0 { inset: 0; }
    main { flex: 1; }
  </style>
  <script src="${pathToFileURL(i18nFile).href}"></script>
  <script src="${pathToFileURL(insightsPath).href}"></script>
</head>
<body>
  <script>
    (async () => {
      const assert = (cond, msg) => {
        if (!cond) throw new Error('ASSERT FAILED: ' + msg);
      };

      const sidebar = document.createElement('div');
      sidebar.className = 'bg-sidebar';
      const navItems = document.createElement('div');
      navItems.setAttribute('data-testid', 'sidebar-navigation-items');

      const customizeSidebarBtn = document.createElement('button');
      customizeSidebarBtn.type = 'button';
      customizeSidebarBtn.setAttribute('data-testid', 'customize-sidebar-button');
      customizeSidebarBtn.className = 'absolute inset-0 justify-center px-2';
      customizeSidebarBtn.textContent = '自定义侧边栏';
      sidebar.appendChild(customizeSidebarBtn);

      sidebar.appendChild(navItems);

      const sessionSection = document.createElement('div');
      sessionSection.setAttribute('data-sidebar-section-drop-id', 'pinned');
      const convRow1 = document.createElement('div');
      convRow1.setAttribute('data-testid', 'conversation-row-sidebar');
      convRow1.setAttribute('data-cascade-id', 'cascade-custom-1');
      const convLink1 = document.createElement('a');
      convLink1.setAttribute('href', '/c/cascade-custom-1');
      convLink1.setAttribute('aria-label', '更新自定义设置');
      convLink1.className = 'absolute inset-0 justify-center rounded-md';
      convLink1.textContent = '更新自定义设置';
      convRow1.appendChild(convLink1);
      sessionSection.appendChild(convRow1);

      const convRow2 = document.createElement('div');
      convRow2.setAttribute('data-testid', 'conversation-row-sidebar');
      convRow2.setAttribute('data-session-id', 'session-proj-2');
      const convLink2 = document.createElement('a');
      convLink2.setAttribute('href', '/c/session-proj-2');
      convLink2.className = 'absolute inset-0 rounded-md';
      convLink2.textContent = '前端项目重构计划';
      convRow2.appendChild(convLink2);
      sessionSection.appendChild(convRow2);
      sidebar.appendChild(sessionSection);

      const mainEl = document.createElement('main');
      document.body.appendChild(sidebar);
      document.body.appendChild(mainEl);

      const ctrl = window.AGInsightsAndViews.createSidebarInsightsHostController({
        document,
        window,
        lang: 'zh-CN',
        getInsightsData: () => ({ summary: {}, dailyMap: {}, sessions: [] })
      });

      // 场景 A：只有 customize-sidebar-button 和标题含「自定义/项目」的会话行，无任何正式导航锚点时不得误挂
      const resA = ctrl.syncMount('zh-CN');
      assert(resA === false, '场景A：缺少正式导航锚点时 syncMount 应返回 false');
      assert(!document.getElementById('ag-sidebar-insights-btn'), '场景A：不得误挂到会话行或 customize-sidebar-button');

      // 场景 B：先挂载带 absolute/inset-0/justify-center 类的 automations-button，验证定位类剥离与 position: relative
      const autoRow = document.createElement('div');
      autoRow.className = 'nav-row';
      const autoBtn = document.createElement('button');
      autoBtn.type = 'button';
      autoBtn.setAttribute('data-testid', 'automations-button');
      autoBtn.className = 'flex items-center gap-2 px-2 rounded absolute inset-0 justify-center';
      autoBtn.textContent = '自动化';
      autoRow.appendChild(autoBtn);
      navItems.appendChild(autoRow);

      const resB = ctrl.syncMount('zh-CN');
      assert(resB === true, '场景B：存在 automations-button 时应正常挂载');
      const btnB = document.getElementById('ag-sidebar-insights-btn');
      assert(btnB, '场景B：应创建 #ag-sidebar-insights-btn');
      assert(!/\\b(absolute|fixed|inset-0|top-0|left-0|right-0|bottom-0|justify-center)\\b/.test(btnB.className), '场景B：必须剥离定位类与 justify-center: ' + btnB.className);
      assert(getComputedStyle(btnB).position === 'relative', '场景B：计算样式必须为 position: relative');
      assert(!btnB.closest('[data-testid="conversation-row-sidebar"]'), '场景B：不得位于会话行内');

      // 场景 C：随后正式 plugins-button 在独立导航组中晚到，验证 anchorStaleForPlugins 触发迁移并刷新 className
      const pluginsGroup = document.createElement('div');
      pluginsGroup.setAttribute('data-testid', 'plugins-nav-group');
      const pluginsBtn = document.createElement('button');
      pluginsBtn.type = 'button';
      pluginsBtn.setAttribute('data-testid', 'plugins-button');
      pluginsBtn.className = 'flex items-center gap-2 px-3 rounded-lg nav-plugins-ref';
      pluginsBtn.textContent = '自定义';
      pluginsGroup.appendChild(pluginsBtn);
      navItems.appendChild(pluginsGroup);

      const resC = ctrl.syncMount('zh-CN');
      assert(resC === true, '场景C：plugins-button 晚到后 syncMount 应成功迁移');
      const btnC = document.getElementById('ag-sidebar-insights-btn');
      assert(btnC === btnB, '场景C：应复用原按钮实例');
      assert(navItems.contains(btnC), '场景C：按钮应位于 sidebar-navigation-items 内');
      assert(pluginsGroup.nextSibling && pluginsGroup.nextSibling.contains(btnC), '场景C：按钮应迁移至紧邻 plugins-button 导航行正下方');
      assert(btnC.className.includes('nav-plugins-ref'), '场景C：迁移后应同步刷新 className: ' + btnC.className);

      // 场景 D：人为将按钮拖入会话行，验证 trappedInConversationRow 强制跳出快速返回并自愈
      convRow1.appendChild(btnC);
      assert(Boolean(btnC.closest('[data-testid="conversation-row-sidebar"]')), '场景D前置：按钮应已进入会话行');
      const resD = ctrl.syncMount('zh-CN');
      assert(resD === true, '场景D：syncMount 应完成自愈');
      assert(!btnC.closest('[data-testid="conversation-row-sidebar"]'), '场景D：自愈后按钮不得滞留会话行');
      assert(navItems.contains(btnC) && pluginsGroup.nextSibling && pluginsGroup.nextSibling.contains(btnC), '场景D：自愈后按钮应回到紧邻 plugins-button 导航行正下方');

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
    assert.equal(body, 'PASS', `侧边栏上下文汇总锚点防误挂 E2E 失败: ${body}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
