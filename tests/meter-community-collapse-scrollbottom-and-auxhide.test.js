'use strict';
/**
 * 专项回归单测（v1.1.15）：
 * 1. 讨论区「一键到最底部」居中悬浮胶囊（.ag-cl-jump-bottom-pill）+ streamHead 辅助按钮 + 悬浮卡复用 + 超长楼层瞬达；
 * 2. 左侧「话题频道与 PR 广场」收起 / 展开全宽聊天模式（.ag-cl-collapse-left-btn / .ag-cl-expand-left-btn / localStorage 持久化）；
 * 3. 所有左栏独立单一页面彻底隐藏右上角原生会话侧边栏按钮 [data-testid="toggle-aux-sidebar"]，保留 [data-testid="custom-window-controls"]，
 *    退出独立页后立即 100% 恢复原状；
 * 4. 21 国多语言文案、纯线条 SVG 零 Emoji 与 :hover / :active 物理按压缩放反馈契约。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { execFile } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const COMMUNITY_JS_PATH = path.join(ROOT, 'src', 'renderer', 'community-lounge.js');
const INSIGHTS_JS_PATH = path.join(ROOT, 'src', 'renderer', 'insights-and-views.js');
const LOCALES_DIR = path.join(ROOT, 'src', 'renderer', 'locales');

const insightsMod = require(INSIGHTS_JS_PATH);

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
  const bundles = {};
  for (const lf of fs.readdirSync(LOCALES_DIR).filter((f) => f.endsWith('.json')).sort()) {
    bundles[lf.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, lf), 'utf8'));
  }
  return i18nSrc.replace('/* @INSERT_PANEL_LOCALES */ {}', () => JSON.stringify(bundles))
    + '\nwindow.__TEST_I18N__ = { tForLang, t, PANEL_I18N };\n';
}

function createLongThreadMockServer() {
  const now = Date.now();
  const repoPath = '/repos/elviscjn-cjn/antigravity-context-viewer';
  const comments = [];
  for (let i = 1; i <= 48; i += 1) {
    comments.push({
      id: 950000 + i,
      threadNumber: 161,
      user: { login: `dev_floor_${i}`, avatar_url: `https://avatars.githubusercontent.com/u/${2000 + i}?v=4` },
      author_association: i === 1 ? 'OWNER' : 'NONE',
      created_at: new Date(now - (60 - i) * 60_000).toISOString(),
      body: `Floor #${i} detailed discussion message to create a tall scrollable thread container.\nLine 2 of floor #${i} with extra vertical spacing for smooth jump-to-bottom testing.\nLine 3 of floor #${i} verifying zero reflow visibility threshold.`,
      html_url: `https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/161#issuecomment-${950000 + i}`,
      issue_url: `https://api.github.com${repoPath}/issues/161`,
      reactions: { total_count: i % 5 }
    });
  }
  const issues = [
    {
      number: 161,
      state: 'open',
      title: 'Community General Lounge & Feedback Hub',
      body: 'Pinned general discussion hall for testing jump-to-bottom and collapsible topic pane.',
      user: { login: 'elviscjn-cjn', avatar_url: 'https://avatars.githubusercontent.com/u/1001?v=4' },
      author_association: 'OWNER',
      labels: [{ name: 'discussion', color: '5f8de8' }],
      comments: comments.length,
      reactions: { total_count: 16 },
      created_at: new Date(now - 10 * 86400_000).toISOString(),
      updated_at: new Date(now - 60_000).toISOString(),
      html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/161'
    },
    {
      number: 512,
      state: 'open',
      title: '[Feature] Full-width chat mode & quick jump to bottom',
      body: 'Short thread with zero comments to test empty/short scroll state.',
      user: { login: 'ux_tester', avatar_url: 'https://avatars.githubusercontent.com/u/1512?v=4' },
      author_association: 'NONE',
      labels: [{ name: 'ux', color: '34d399' }],
      comments: 0,
      reactions: { total_count: 4 },
      created_at: new Date(now - 2 * 86400_000).toISOString(),
      updated_at: new Date(now - 120_000).toISOString(),
      html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/512'
    }
  ];

  const server = http.createServer((req, res) => {
    const parsed = new URL(req.url || '/', 'http://127.0.0.1');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Accept, If-None-Match, Authorization, Content-Type, X-GitHub-Api-Version');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method === 'GET' && parsed.pathname === `${repoPath}/issues`) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(issues));
      return;
    }
    if (req.method === 'GET' && parsed.pathname === `${repoPath}/pulls`) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([]));
      return;
    }
    if (req.method === 'GET' && parsed.pathname === `${repoPath}/issues/comments`) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(comments.slice(-10).reverse()));
      return;
    }
    if (req.method === 'GET' && parsed.pathname === `${repoPath}/issues/161`) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(issues[0]));
      return;
    }
    if (req.method === 'GET' && parsed.pathname === `${repoPath}/issues/161/comments`) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(comments));
      return;
    }
    if (req.method === 'GET' && parsed.pathname === `${repoPath}/issues/512`) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(issues[1]));
      return;
    }
    if (req.method === 'GET' && parsed.pathname === `${repoPath}/issues/512/comments`) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([]));
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'Not Found' }));
  });

  return { server, issues, comments };
}

test('1. 静态契约：纯线条 SVG、零 Emoji、物理按压 scale、21 国多语言与 aux-sidebar 隔离规则', () => {
  const communitySrc = fs.readFileSync(COMMUNITY_JS_PATH, 'utf8');
  const insightsCss = insightsMod.SIDEBAR_INSIGHTS_HOST_CSS;

  // 零彩色 Emoji
  assert.equal(/\p{Extended_Pictographic}/u.test(communitySrc), false, 'community-lounge.js 严禁包含彩色 Emoji');

  // 纯线条 SVG 与按压态缩放
  assert.match(communitySrc, /arrowToBottom:\s*\['M8 2\.5v8\.2'/, '必须包含向下直达底部纯线条 SVG');
  assert.match(communitySrc, /sidebarCollapse:/, '必须包含左侧栏收起纯线条 SVG');
  assert.match(communitySrc, /sidebarExpand:/, '必须包含左侧栏展开纯线条 SVG');
  assert.match(communitySrc, /\.ag-cl-jump-bottom-pill[\s\S]*?transform:\s*translate3d\(-50%,\s*0,\s*0\)\s*scale\(0\.91\)/, '回到底部胶囊必须包含 :active scale(0.91) 按压反馈');
  assert.match(communitySrc, /\.ag-cl-stream-jump-bottom-btn:active[\s\S]*?transform:\s*scale\(0\.92\)/, '楼层头部回到底部按钮必须包含 :active scale(0.92) 按压反馈');
  assert.match(communitySrc, /\.ag-cl-collapse-left-btn:active[\s\S]*?transform:\s*scale\(0\.89\)/, '收起话题列表按钮必须包含 :active scale(0.89) 按压反馈');
  assert.match(communitySrc, /\.ag-cl-expand-left-btn:active[\s\S]*?transform:\s*scale\(0\.92\)/, '展开话题列表按钮必须包含 :active scale(0.92) 按压反馈');
  assert.match(communitySrc, /\.ag-cl-hub-grid\.is-left-collapsed\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)\s*!important;/, '收起态必须单列全宽');
  assert.match(communitySrc, /\.ag-cl-hub-grid\.is-left-collapsed\s*>\s*\.ag-cl-hub-left\s*\{[\s\S]*?display:\s*none\s*!important;/, '收起态必须隐藏左栏');

  // 独立单页彻底隐藏右上角会话侧边栏按钮，绝不隐藏 custom-window-controls
  for (const cssText of [insightsCss, communitySrc]) {
    assert.match(cssText, /html\[data-om-fullpage-active="true"\]\s*\[data-testid="toggle-aux-sidebar"\]/);
    assert.match(cssText, /html\[data-om-fullpage-active="true"\]\s*\[data-testid="toggle-overview-panel"\]/);
    assert.match(cssText, /html\[data-om-fullpage-active="true"\]\s*\[data-testid="open-editor-empty"\]/);
    assert.match(cssText, /html\[data-om-fullpage-active="true"\]\s*\[data-testid="titlebar-more-actions"\]/);
    assert.equal(/html\[data-om-fullpage-active="true"\]\s*\[data-testid="custom-window-controls"\]/.test(cssText), false, '绝不可隐藏 custom-window-controls');
  }

  // 21 国多语言完整对齐（18 个 locales JSON + i18n.js 基础 3 语）
  const requiredKeys = [
    'communityLounge.jumpToBottom',
    'communityLounge.jumpToBottomTitle',
    'communityLounge.collapseTopicList',
    'communityLounge.expandTopicList',
    'communityLounge.topicsShort'
  ];
  const i18nSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'i18n.js'), 'utf8');
  for (const k of requiredKeys) {
    assert.ok(i18nSrc.includes(`"${k}"`), `i18n.js 缺少键 ${k}`);
  }
  const localeFiles = fs.readdirSync(LOCALES_DIR).filter((f) => f.endsWith('.json')).sort();
  assert.equal(localeFiles.length, 18, '应存在 18 个扩展语言 JSON 文件（加基础 3 语共 21 语）');
  for (const lf of localeFiles) {
    const json = JSON.parse(fs.readFileSync(path.join(LOCALES_DIR, lf), 'utf8'));
    for (const k of requiredKeys) {
      assert.ok(typeof json[k] === 'string' && json[k].trim().length > 0, `${lf} 缺少有效文案键 ${k}`);
    }
  }
});

test('2. 真实 Chromium E2E：一键回到底部胶囊显隐与滚动、收起/展开左栏撑满聊天区、独立页隐藏与恢复 toggle-aux-sidebar', async (t) => {
  const browser = findBrowserExecutable();
  if (!browser) {
    t.skip('未找到可用 Chromium/Edge 浏览器');
    return;
  }

  const mock = createLongThreadMockServer();
  await new Promise((resolve) => mock.server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => mock.server.close(resolve)));
  const { port } = mock.server.address();
  const mockApiBase = `http://127.0.0.1:${port}`;

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-v1115-ux-e2e-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const i18nBundleFile = path.join(tmp, 'i18n-bundle.js');
  fs.writeFileSync(i18nBundleFile, buildI18nBundleScript(), 'utf8');

  const htmlFile = path.join(tmp, 'v1115-ux-e2e.html');
  const i18nUrl = pathToFileURL(i18nBundleFile).href;
  const insightsUrl = pathToFileURL(INSIGHTS_JS_PATH).href;
  const loungeUrl = pathToFileURL(COMMUNITY_JS_PATH).href;

  fs.writeFileSync(htmlFile, `<!doctype html>
<html lang="zh-CN" data-theme="dark">
<head>
<meta charset="utf-8" />
<style>
  html, body {
    margin: 0; padding: 0; width: 1400px; height: 860px; overflow: hidden;
    font-family: "Segoe UI", system-ui, sans-serif;
    background: #14161c; color: #f4f4f5;
  }
  .agy-shell { display: flex; flex-direction: column; width: 100vw; height: 100vh; position: relative; }
  .titlebar {
    height: 36px; flex-shrink: 0; display: flex; align-items: center; justify-content: space-between;
    padding: 0 0 0 12px; background: #18181b; border-bottom: 1px solid rgba(255,255,255,0.08);
  }
  .titlebar-right { display: flex; align-items: center; height: 36px; }
  .aux-toggle-btn {
    width: 34px; height: 30px; display: inline-flex; align-items: center; justify-content: center;
    background: transparent; color: #e4e4e7; border: 0; cursor: pointer;
  }
  .win-ctrls {
    width: 131px; height: 36px; display: inline-flex; align-items: center; justify-content: flex-end; gap: 4px;
  }
  .win-ctrl-btn { width: 40px; height: 36px; display: inline-flex; align-items: center; justify-content: center; }
  .workspace-row { display: flex; flex: 1 1 auto; min-height: 0; }
  aside#host-left-sidebar {
    width: 260px; flex-shrink: 0; display: flex; flex-direction: column;
    border-right: 1px solid rgba(255,255,255,0.09); padding: 8px; box-sizing: border-box;
  }
  #nav-items { display: flex; flex-direction: column; gap: 2px; }
  .native-nav-item { display: flex; align-items: center; gap: 8px; width: 100%; height: 32px; padding: 6px 10px; border: 0; background: transparent; color: #a1a1aa; }
  .agy-sheet { flex: 1 1 auto; min-width: 0; }
</style>
</head>
<body data-theme="dark">
  <div class="agy-shell">
    <div class="titlebar shrink-0" data-testid="title-menu-bar">
      <div style="display:flex;align-items:center;gap:6px;">
        <button type="button" data-testid="app-menu-button">A</button>
        <button type="button" data-testid="sidebar-toggle">S</button>
        <div id="ag-theme-tri-switch-host" style="width:76px;height:24px;"></div>
      </div>
      <div data-testid="pane-titlebar-toolbar" class="@container/titlebar">Session Titlebar</div>
      <div class="titlebar-right">
        <button type="button" class="aux-toggle-btn" data-testid="open-editor-empty" aria-label="Open Editor">E</button>
        <button type="button" class="aux-toggle-btn" data-testid="toggle-overview-panel" aria-label="Toggle Overview">O</button>
        <button type="button" class="aux-toggle-btn" data-testid="titlebar-more-actions" aria-label="More">M</button>
        <button type="button" class="aux-toggle-btn" data-testid="toggle-aux-sidebar" aria-label="Toggle Side Panel">Aux</button>
        <div class="win-ctrls" data-testid="custom-window-controls">
          <button type="button" class="win-ctrl-btn" data-testid="window-control-minimize">-</button>
          <button type="button" class="win-ctrl-btn" data-testid="window-control-maximize">+</button>
          <button type="button" class="win-ctrl-btn" data-testid="window-control-close">x</button>
        </div>
      </div>
    </div>
    <div class="workspace-row">
      <aside id="host-left-sidebar" data-testid="left-sidebar">
        <div id="nav-items" data-testid="sidebar-navigation-items">
          <div><button type="button" data-testid="new-conversation-button" class="native-nav-item">+ New</button></div>
          <div><button type="button" data-testid="automations-button" class="native-nav-item">Automations</button></div>
          <div><button type="button" data-testid="plugins-button" class="native-nav-item">Plugins</button></div>
        </div>
      </aside>
      <main class="agy-sheet" data-testid="conversation-view"></main>
    </div>
  </div>
  <script src="${i18nUrl}"></script>
  <script src="${insightsUrl}"></script>
  <script src="${loungeUrl}"></script>
  <script>
    (async () => {
      const assert = (ok, msg) => { if (!ok) throw new Error(msg); };
      const waitFrames = async (n = 3) => {
        for (let i = 0; i < n; i += 1) {
          await new Promise((r) => {
            let done = false;
            const finish = () => { if (!done) { done = true; r(); } };
            requestAnimationFrame(finish);
            setTimeout(finish, 50);
          });
        }
      };
      const waitUntil = async (fn, timeoutMs = 8000) => {
        const end = Date.now() + timeoutMs;
        while (Date.now() < end) {
          if (fn()) return;
          await new Promise((r) => setTimeout(r, 20));
        }
        throw new Error('waitUntil timeout');
      };

      const auxBtn = document.querySelector('[data-testid="toggle-aux-sidebar"]');
      const overviewBtn = document.querySelector('[data-testid="toggle-overview-panel"]');
      const editorBtn = document.querySelector('[data-testid="open-editor-empty"]');
      const moreBtn = document.querySelector('[data-testid="titlebar-more-actions"]');
      const winCtrls = document.querySelector('[data-testid="custom-window-controls"]');
      const minBtn = document.querySelector('[data-testid="window-control-minimize"]');

      // 0. 初始会话态：toggle-aux-sidebar 必须可见
      assert(getComputedStyle(auxBtn).display !== 'none', '初始会话态 toggle-aux-sidebar 应可见');

      const ctrl = window.AGCommunityLounge.createCommunityLoungeController({
        document,
        window,
        lang: 'zh-CN',
        apiBaseUrl: ${JSON.stringify(mockApiBase)},
        t: (k, v, l) => window.__TEST_I18N__.tForLang(l || 'zh-CN', k, v)
      });
      ctrl.syncMount();
      ctrl.openFullPage();
      await waitUntil(() => ctrl.getState().threadsCount === 2 && document.querySelectorAll('.ag-cl-msg-row').length >= 40);
      await waitFrames(4);

      // 1. 验证独立单页激活时右上角 toggle-aux-sidebar 等彻底隐藏，且 custom-window-controls 保持可见
      assert(document.documentElement.getAttribute('data-om-fullpage-active') === 'true', 'data-om-fullpage-active 必须为 true');
      assert(getComputedStyle(auxBtn).display === 'none', '独立页激活时 toggle-aux-sidebar 必须 display: none');
      assert(getComputedStyle(auxBtn).visibility === 'hidden', '独立页激活时 toggle-aux-sidebar 必须 visibility: hidden');
      assert(getComputedStyle(overviewBtn).display === 'none', '独立页激活时 toggle-overview-panel 必须 display: none');
      assert(getComputedStyle(editorBtn).display === 'none', '独立页激活时 open-editor-empty 必须 display: none');
      assert(getComputedStyle(moreBtn).display === 'none', '独立页激活时 titlebar-more-actions 必须 display: none');
      assert(getComputedStyle(winCtrls).display !== 'none', 'custom-window-controls 必须保持可见');
      assert(getComputedStyle(minBtn).display !== 'none', '最小化按钮必须保持可见');

      // 校验顶栏遮罩右边界干净衔接 custom-window-controls 左侧（131px）
      const maskRes = window.AGInsightsAndViews.syncStandaloneTitlebarMask(document, window, {
        active: true,
        sidebarContainer: document.getElementById('host-left-sidebar')
      });
      assert(maskRes.visible === true, '顶栏遮罩应可见');
      assert(Math.abs(maskRes.right - 131) <= 2, '顶栏遮罩右边界应精确避让 custom-window-controls (131px), 实际=' + maskRes.right);

      // 2. 验证「一键回到底部」居中悬浮胶囊显隐与点击瞬达
      const detailScroll = document.querySelector('[data-ag-detail-scroll="true"]');
      const jumpPill = document.querySelector('[data-testid="ag-cl-jump-bottom-btn"]');
      const streamJumpBtn = document.querySelector('[data-testid="ag-cl-stream-jump-bottom"]');
      assert(detailScroll && jumpPill && streamJumpBtn, '必须挂载 detailScroll、底部居中胶囊与楼层头部辅助按钮');
      assert(detailScroll.scrollHeight - detailScroll.clientHeight > 1000, '测试讨论串高度应远大于视口以便验证滚动');
      assert(jumpPill.textContent.includes('回到底部'), 'zh-CN 底部胶囊文案应为 回到底部');

      // 位于顶部 -> 胶囊可见
      detailScroll.scrollTop = 0;
      detailScroll.dispatchEvent(new Event('scroll'));
      await waitFrames(2);
      assert(jumpPill.classList.contains('is-visible'), '未到底部(>64px)时回到底部胶囊必须显示 is-visible');
      assert(jumpPill.getAttribute('aria-hidden') === 'false', '可见时 aria-hidden 应为 false');

      // 记录 smooth scrollTo 调用并在 headless virtual-time 环境下即时完成目标位置落位以验证 scroll 事件联动隐藏
      const scrollToCalls = [];
      const origDetailScrollTo = detailScroll.scrollTo.bind(detailScroll);
      detailScroll.scrollTo = (arg) => {
        scrollToCalls.push(arg);
        const topVal = (arg && typeof arg === 'object') ? arg.top : arg;
        origDetailScrollTo(arg);
        if (Number.isFinite(Number(topVal))) {
          detailScroll.scrollTop = Number(topVal);
          detailScroll.dispatchEvent(new Event('scroll'));
        }
      };

      // 点击底部居中胶囊 -> 调用 smooth 滚至最底部并自动淡出隐藏
      jumpPill.click();
      await waitUntil(() => (detailScroll.scrollHeight - detailScroll.scrollTop - detailScroll.clientHeight) <= 64, 5000);
      assert(scrollToCalls.length >= 1 && scrollToCalls[0]?.behavior === 'smooth', '点击胶囊必须触发 smooth 平滑滚动');
      await waitFrames(2);
      assert(!jumpPill.classList.contains('is-visible'), '滚至底部 <=64px 后胶囊必须自动隐藏');
      assert(jumpPill.getAttribute('aria-hidden') === 'true', '隐藏时 aria-hidden 应为 true');

      // 滚回顶部后，测试 streamHead 辅助按钮也能回到底部
      detailScroll.scrollTop = 0;
      detailScroll.dispatchEvent(new Event('scroll'));
      await waitFrames(2);
      assert(jumpPill.classList.contains('is-visible'), '再次回到顶部后胶囊应重新显示');
      streamJumpBtn.click();
      await waitUntil(() => (detailScroll.scrollHeight - detailScroll.scrollTop - detailScroll.clientHeight) <= 64, 5000);
      assert(scrollToCalls.length >= 2 && scrollToCalls[1]?.behavior === 'smooth', '点击 streamHead 按钮也必须触发 smooth 平滑滚动');
      await waitFrames(2);
      assert(!jumpPill.classList.contains('is-visible'), '点击 streamHead 到底部按钮后胶囊应自动隐藏');

      // 3. 验证收起 / 展开左侧「话题频道与 PR 广场」全宽聊天模式
      const hubGrid = document.querySelector('.ag-cl-hub-grid');
      const hubLeft = document.querySelector('.ag-cl-hub-left');
      const hubRight = document.querySelector('.ag-cl-hub-right');
      const collapseBtn = document.querySelector('[data-testid="ag-cl-collapse-left-btn"]');
      assert(hubGrid && hubLeft && hubRight && collapseBtn, '必须存在双栏容器与收起按钮');

      const widthBefore = hubRight.getBoundingClientRect().width;
      const gridWidth = hubGrid.getBoundingClientRect().width;
      assert(widthBefore < gridWidth - 300, '默认双栏态右栏宽度应明显小于整格宽度');

      collapseBtn.click();
      await waitFrames(3);
      assert(hubGrid.classList.contains('is-left-collapsed'), '点击收起按钮后 hubGrid 必须添加 is-left-collapsed');
      assert(getComputedStyle(hubLeft).display === 'none', '收起后左栏必须 display: none');
      const widthAfter = hubRight.getBoundingClientRect().width;
      assert(Math.abs(widthAfter - gridWidth) <= 2, '收起后右栏必须 100% 撑满整个页面宽度, before=' + widthBefore + ', after=' + widthAfter + ', grid=' + gridWidth);
      assert(localStorage.getItem('ag_cl_left_collapsed_v1') === 'true', '收起偏好必须持久化至 ag_cl_left_collapsed_v1');

      const expandBtn = document.querySelector('[data-testid="ag-cl-expand-left-btn"]');
      assert(expandBtn && !expandBtn.hidden && getComputedStyle(expandBtn).display !== 'none', '收起态必须显示展开话题广场按钮');
      assert(expandBtn.textContent.includes('话题广场'), '展开按钮文案应包含 话题广场');

      // 切语言到 ja 验证 21 国动态切换
      ctrl.setLang('ja');
      await waitFrames(2);
      assert(jumpPill.textContent.includes('最下部へ移動'), '切换日语后胶囊文案应切换为 最下部へ移動');
      assert(document.querySelector('[data-testid="ag-cl-expand-left-btn"]').textContent.includes('トピック広場'), '切换日语后展开按钮应切换为 トピック広場');
      ctrl.setLang('zh-CN');
      await waitFrames(2);

      // 再次点击展开按钮 -> 立即恢复左右双栏
      document.querySelector('[data-testid="ag-cl-expand-left-btn"]').click();
      await waitFrames(3);
      assert(!hubGrid.classList.contains('is-left-collapsed'), '点击展开按钮后必须移除 is-left-collapsed');
      assert(getComputedStyle(hubLeft).display !== 'none', '展开后左栏必须重新可见');
      assert(localStorage.getItem('ag_cl_left_collapsed_v1') === 'false', '展开偏好必须更新至 localStorage');
      assert(document.querySelector('[data-testid="ag-cl-expand-left-btn"]').hidden === true, '展开回双栏后展开按钮应自动隐藏');

      // 4. 验证悬浮小卡模式复用一键回到底部
      ctrl.detachToFloatingCard({ collapsed: false });
      await waitFrames(4);
      const fcStream = document.querySelector('#ag-community-floating-card .ag-cl-stream');
      const fcJumpPill = document.querySelector('[data-testid="ag-cl-fc-jump-bottom-btn"]');
      assert(fcStream && fcJumpPill, '悬浮小卡模式必须复用回到底部胶囊');
      if (fcStream.scrollHeight - fcStream.clientHeight > 70) {
        const origFcScrollTo = fcStream.scrollTo.bind(fcStream);
        fcStream.scrollTo = (arg) => {
          const topVal = (arg && typeof arg === 'object') ? arg.top : arg;
          origFcScrollTo(arg);
          if (Number.isFinite(Number(topVal))) {
            fcStream.scrollTop = Number(topVal);
            fcStream.dispatchEvent(new Event('scroll'));
          }
        };
        fcStream.scrollTop = 0;
        fcStream.dispatchEvent(new Event('scroll'));
        await waitFrames(2);
        assert(fcJumpPill.classList.contains('is-visible'), '悬浮卡未到底部时胶囊应显示');
        fcJumpPill.click();
        await waitUntil(() => (fcStream.scrollHeight - fcStream.scrollTop - fcStream.clientHeight) <= 64, 5000);
        await waitFrames(2);
        assert(!fcJumpPill.classList.contains('is-visible'), '悬浮卡滚至底部后胶囊应隐藏');
      }
      ctrl.closeFloatingCard();

      // 5. 退出独立页后，toggle-aux-sidebar 立即 100% 恢复可见
      ctrl.closeFullPage({ viaNativeNav: true });
      await waitFrames(2);
      assert(document.documentElement.getAttribute('data-om-fullpage-active') === 'false', '退出独立页后 data-om-fullpage-active 应为 false');
      assert(getComputedStyle(auxBtn).display !== 'none', '退出独立页后 toggle-aux-sidebar 必须立即恢复可见');
      assert(getComputedStyle(auxBtn).visibility === 'visible', '退出独立页后 toggle-aux-sidebar visibility 必须恢复 visible');

      document.body.setAttribute('data-e2e-result', JSON.stringify({
        ok: true,
        widthBefore: Math.round(widthBefore),
        widthAfter: Math.round(widthAfter),
        gridWidth: Math.round(gridWidth),
        maskRight: maskRes.right
      }));
    })().catch((err) => {
      document.body.setAttribute('data-e2e-error', String(err && err.stack ? err.stack : err));
    });
  </script>
</body>
</html>`, 'utf8');

  const userDataDir = path.join(tmp, 'profile');
  const htmlUrl = pathToFileURL(htmlFile).href;
  const stdout = await execFileAsync(
    browser,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--no-proxy-server',
      '--host-resolver-rules=MAP avatars.githubusercontent.com 127.0.0.1, MAP github.com 127.0.0.1',
      '--window-size=1400,860',
      `--user-data-dir=${userDataDir}`,
      '--virtual-time-budget=20000',
      '--dump-dom',
      htmlUrl
    ],
    { encoding: 'utf8', timeout: 45000, windowsHide: true, maxBuffer: 20 * 1024 * 1024 }
  );

  const errMatch = stdout.match(/data-e2e-error="([^"]*)"/);
  if (errMatch) {
    assert.fail(`Chromium E2E 失败: ${errMatch[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')}`);
  }
  const okMatch = stdout.match(/data-e2e-result="([^"]*)"/);
  assert.ok(okMatch, '未捕获到 E2E 成功标记 data-e2e-result');
  const parsed = JSON.parse(okMatch[1].replace(/&quot;/g, '"'));
  assert.equal(parsed.ok, true);
  assert.ok(parsed.widthAfter > parsed.widthBefore + 300, `收起左栏后右栏宽度应明显增加: ${parsed.widthBefore} -> ${parsed.widthAfter}`);
});
