'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const { IDE_EXCLUDED_RENDERER_MODULES } = require('../scripts/build-renderer.js');
const AGCommunityLounge = require('../src/renderer/community-lounge.js');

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

test('1. 模块静态契约、IDE 排除、0 毛玻璃/0 Emoji、XSS 清洗与 ETag 304/离线降级', async () => {
  assert.equal(IDE_EXCLUDED_RENDERER_MODULES.has('community-lounge.js'), true, 'IDE 构建必须排除 community-lounge.js');

  const src = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'community-lounge.js'), 'utf8');
  assert.equal(/backdrop-filter\s*:/i.test(src), false, '不得使用 backdrop-filter 毛玻璃');
  assert.equal(/\p{Extended_Pictographic}/u.test(src), false, '源码中不得出现彩色 Emoji');
  assert.match(src, /-webkit-app-region:\s*no-drag/, '浮层与页面必须声明 no-drag');
  assert.match(src, /min-width:\s*32px;[\s\S]*?min-height:\s*32px;/, '关闭按钮热区必须 >= 32x32');

  const built = fs.readFileSync(path.join(ROOT, 'lib', 'meter-renderer.js'), 'utf8');
  assert.ok(built.includes('ag-sidebar-community-btn'), 'meter-renderer.js 必须包含侧栏按钮 ID');
  assert.ok(built.includes('ag-community-lounge-page'), 'meter-renderer.js 必须包含独立页 ID');
  assert.ok(built.includes('ag-community-floating-card'), 'meter-renderer.js 必须包含悬浮卡 ID');

  // XSS 清洗与频道分类
  const cleaned = AGCommunityLounge.sanitizePlainText('<script>alert(1)</script><img src=x onerror=alert(1)> Hello <b>world</b> javascript:void(0)');
  assert.equal(cleaned.includes('<script'), false);
  assert.equal(cleaned.includes('onerror'), false);
  assert.equal(cleaned.includes('javascript:'), false);
  assert.ok(cleaned.includes('Hello'));
  assert.equal(AGCommunityLounge.classifyChannel('Hit 429 quota retry on 5H pool'), 'quota');
  assert.equal(AGCommunityLounge.classifyChannel('scroll jump freeze bug'), 'pain');

  // ETag 304 / 200 / 403 静默降级验证
  const storageMap = new Map();
  const fakeStorage = {
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => storageMap.set(k, String(v))
  };
  const calls = [];
  let mode = '200';
  const ctrl = AGCommunityLounge.createCommunityLoungeController({
    document: null,
    window: null,
    storage: fakeStorage,
    fetch: async (url, init) => {
      calls.push({ url, headers: init?.headers || {} });
      if (mode === '200') {
        return {
          ok: true,
          status: 200,
          headers: { get: (h) => (h.toLowerCase() === 'etag' ? 'W/"etag-161-v1"' : null) },
          json: async () => [
            {
              id: 9001,
              user: { login: 'tester_real' },
              body: '<b>Nice</b> 429 trace tool in v1.1.2!',
              created_at: new Date().toISOString(),
              reactions: { '+1': 3 },
              html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/161#issuecomment-9001'
            }
          ]
        };
      }
      if (mode === '304') {
        return { ok: false, status: 304, headers: { get: () => 'W/"etag-161-v1"' } };
      }
      return { ok: false, status: 403, headers: { get: () => null } };
    }
  });

  const r1 = await ctrl.syncGithub161();
  assert.equal(r1.ok, true);
  assert.equal(r1.status, 200);
  assert.equal(r1.added, 1);

  mode = '304';
  const r2 = await ctrl.syncGithub161();
  assert.equal(r2.ok, true);
  assert.equal(r2.status, 304);
  assert.equal(calls[1].headers['If-None-Match'], 'W/"etag-161-v1"', '第二次同步必须携带缓存 ETag');

  mode = '403';
  const r3 = await ctrl.syncGithub161();
  assert.equal(r3.ok, false);
  assert.equal(r3.status, 403, '403 限流必须静默降级不抛错');

  // 敏感信息拦截
  const blocked = ctrl.postMessage({ body: 'Token ghp_1234567890abcdef123456 leaked', channel: 'pain' });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'sensitive');
  ctrl.destroy();
});

test('2. 真实 Chromium E2E：左侧栏同级左对齐、互斥切换、纯 X Logo 图标按钮、剥离拖拽缩放折叠 36px 脉冲条、双端同步与深浅双主题高对比', (t) => {
  const browser = findBrowserExecutable();
  if (!browser) {
    t.skip('未找到可用 Chromium/Edge 浏览器');
    return;
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-community-lounge-e2e-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const i18nBundleFile = path.join(tmp, 'i18n-bundle.js');
  fs.writeFileSync(i18nBundleFile, buildI18nBundleScript(), 'utf8');

  const htmlFile = path.join(tmp, 'community-lounge-e2e.html');
  const i18nUrl = pathToFileURL(i18nBundleFile).href;
  const insightsUrl = pathToFileURL(path.join(ROOT, 'src', 'renderer', 'insights-and-views.js')).href;
  const loungeUrl = pathToFileURL(path.join(ROOT, 'src', 'renderer', 'community-lounge.js')).href;

  fs.writeFileSync(htmlFile, `<!doctype html>
<html lang="zh-CN" data-theme="dark">
<head>
<meta charset="utf-8" />
<style>
  html, body {
    margin: 0;
    padding: 0;
    width: 1280px;
    height: 820px;
    overflow: hidden;
    font-family: "Segoe UI", system-ui, sans-serif;
    background: #14161c;
    color: #f4f4f5;
    --background: #14161c;
    --foreground: #f4f4f5;
    --secondary-foreground: #a1a1aa;
    --sidebar-secondary: rgba(255, 255, 255, 0.09);
    --sidebar-muted: rgba(255, 255, 255, 0.055);
  }
  html[data-theme="light"], body[data-theme="light"] {
    background: #f9fafb;
    color: #18181b;
    --background: #f9fafb;
    --foreground: #18181b;
    --secondary-foreground: #3f3f46;
    --sidebar-secondary: rgba(10, 10, 12, 0.08);
    --sidebar-muted: rgba(10, 10, 12, 0.045);
  }
  .agy-shell {
    display: flex;
    flex-direction: column;
    width: 100vw;
    height: 100vh;
  }
  .titlebar {
    height: 36px;
    flex-shrink: 0;
    border-bottom: 1px solid rgba(128,128,128,0.18);
  }
  .workspace-row {
    display: flex;
    flex: 1 1 auto;
    min-height: 0;
  }
  aside#host-left-sidebar {
    width: 315px;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    border-right: 1px solid rgba(128,128,128,0.18);
    padding: 8px;
    box-sizing: border-box;
  }
  #nav-items {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .nav-row { width: 100%; }
  .new-chat-capsule {
    display: flex;
    align-items: center;
    justify-content: center;
    text-align: center;
    gap: 6px;
    width: 100%;
    height: 34px;
    padding: 6px 24px;
    border: 1px solid rgba(128,128,128,0.3);
    border-radius: 999px;
    background: transparent;
    color: var(--foreground);
    font-size: 13px;
    font-weight: 600;
    box-sizing: border-box;
  }
  .native-nav-item {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    text-align: left;
    gap: 8px;
    width: 100%;
    height: 33px;
    padding: 6px 10px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--secondary-foreground);
    font-size: 13px;
    font-weight: 400;
    line-height: 20px;
    box-sizing: border-box;
  }
  .native-nav-item.is-active {
    background: var(--sidebar-secondary);
    color: var(--foreground);
  }
  .agy-sheet {
    flex: 1 1 auto;
    min-width: 0;
    padding: 16px;
    position: relative;
  }
</style>
</head>
<body data-theme="dark">
  <div class="agy-shell">
    <div class="titlebar shrink-0" data-testid="title-menu-bar">Antigravity</div>
    <div class="workspace-row">
      <aside id="host-left-sidebar" data-testid="left-sidebar">
        <div id="nav-items" data-testid="sidebar-navigation-items">
          <div class="nav-row">
            <button type="button" data-testid="new-conversation-button" class="new-chat-capsule justify-center text-center">
              <svg width="16" height="16"></svg><span>+ 新建会话</span>
            </button>
          </div>
          <div class="nav-row">
            <button type="button" data-testid="automations-button" class="native-nav-item">
              <svg width="16" height="16"></svg><span class="truncate">自动化</span>
            </button>
          </div>
          <div class="nav-row">
            <button type="button" data-testid="plugins-button" class="native-nav-item">
              <svg width="16" height="16"></svg><span class="truncate">插件</span>
            </button>
          </div>
        </div>
        <div data-sidebar-section-drop-id="sec-1">
          <button type="button" data-session-id="sess-demo-1" class="native-nav-item">示例会话 1</button>
        </div>
      </aside>
      <main class="agy-sheet" data-testid="conversation-view">
        <textarea id="host-chat-input" placeholder="跟 AI 对话..."></textarea>
      </main>
    </div>
  </div>
  <script src="${i18nUrl}"></script>
  <script src="${insightsUrl}"></script>
  <script src="${loungeUrl}"></script>
  <script>
    (async () => {
      const assert = (ok, msg) => { if (!ok) throw new Error(msg); };
      const parseRgb = (str) => {
        const m = String(str || '').match(/rgba?\\(\\s*([\\d.]+)[,\\s]+([\\d.]+)[,\\s]+([\\d.]+)/i);
        return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
      };
      const relLum = ([r, g, b]) => {
        const f = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      const contrast = (c1, c2) => {
        const l1 = relLum(c1), l2 = relLum(c2);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      };
      const hasColorEmoji = (root) => /\\p{Extended_Pictographic}/u.test(root ? (root.textContent || '') : '');

      const openedUrls = [];
      let currentLang = 'zh-CN';
      const insightsCtrl = AGInsightsAndViews.createSidebarInsightsHostController({
        document,
        window,
        lang: currentLang,
        getInsightsData: () => ({ summary: {}, dailyMap: {}, sessions: [] })
      });
      insightsCtrl.syncMount(currentLang);

      const loungeCtrl = AGCommunityLounge.createCommunityLoungeController({
        document,
        window,
        lang: currentLang,
        version: '1.1.2',
        t: (k, vars, l) => window.__TEST_I18N__.tForLang(l || currentLang, k, vars),
        onOpenExternal: (u) => openedUrls.push(u),
        onBeforeOpenFullPage: () => {
          insightsCtrl.closeContextDetails?.({ viaNativeNav: true });
          insightsCtrl.closeProfileHome?.({ viaNativeNav: true });
        }
      });
      loungeCtrl.syncMount(currentLang);

      // 1. 左侧栏同级挂载与像素级左对齐校验
      const insightsBtn = document.getElementById('ag-sidebar-insights-btn');
      const insightsRow = insightsBtn?.closest('[data-ag-sidebar-insights-row="true"]');
      const commBtn = document.getElementById('ag-sidebar-community-btn');
      const commRow = commBtn?.closest('[data-ag-sidebar-community-row="true"]');
      const autoBtn = document.querySelector('[data-testid="automations-button"]');
      assert(insightsBtn && insightsRow, '上下文汇总按钮与行包装必须存在');
      assert(commBtn && commRow, '社区讨论按钮与行包装必须存在');
      assert(commRow.parentElement === insightsRow.parentElement, '社区讨论必须与上下文汇总同父容器同级');
      assert(insightsRow.nextElementSibling === commRow, '社区讨论必须紧贴上下文汇总正下方');

      const commCs = getComputedStyle(commBtn);
      const autoCs = getComputedStyle(autoBtn);
      assert(commCs.display === 'flex', '按钮 display 必须为 flex');
      assert((commCs.justifyContent === 'flex-start' || commCs.justifyContent === 'flow-start') && commCs.justifyContent === autoCs.justifyContent, '按钮必须左对齐 flex-start/flow-start 并与原生按钮一致, got ' + commCs.justifyContent);
      assert(commCs.textAlign === 'left', 'textAlign 必须 left');
      assert(commCs.transitionDuration === '0s', '主题切换必须无过渡延迟 0s, got ' + commCs.transitionDuration);
      assert(Number(commCs.fontWeight) <= 500, '字重不得继承胶囊 600');

      const commIcon = commBtn.querySelector('.ag-sidebar-community-icon');
      const commLbl = commBtn.querySelector('.ag-sidebar-community-label');
      const autoSvg = autoBtn.querySelector('svg');
      assert(commIcon && commLbl, '必须包含线性 SVG 图标与文本节点');
      assert(commLbl.textContent === '社区讨论', '简中文案应为 社区讨论, got ' + commLbl.textContent);
      const iconGap = commLbl.getBoundingClientRect().left - commIcon.getBoundingClientRect().right;
      assert(iconGap >= 6 && iconGap <= 14, '图文间距应在 [6,14]px, got ' + iconGap);
      assert(Math.abs(commIcon.getBoundingClientRect().left - autoSvg.getBoundingClientRect().left) <= 1.5, '图标左边缘必须与原生导航齐平');

      // 切语言即时生效
      currentLang = 'en';
      loungeCtrl.syncMount('en');
      assert(commLbl.textContent === 'Community', '英文文案应为 Community, got ' + commLbl.textContent);
      currentLang = 'zh-TW';
      loungeCtrl.syncMount('zh-TW');
      assert(commLbl.textContent === '社群討論', '繁中文案应为 社群討論');
      currentLang = 'zh-CN';
      loungeCtrl.syncMount('zh-CN');

      // 2. 与「上下文汇总」双向互斥切换及自动收起
      insightsBtn.click();
      const insightsPage = document.getElementById('ag-context-insights-page');
      assert(insightsPage && !insightsPage.hidden, '点击上下文汇总应打开上下文页');

      commBtn.click();
      const loungePage = document.getElementById('ag-community-lounge-page');
      assert(loungePage && !loungePage.hidden, '点击社区讨论应打开独立全屏页');
      assert(insightsPage.hidden === true, '打开社区讨论必须互斥收起上下文汇总页');
      assert(commBtn.getAttribute('data-active') === 'true', '社区讨论侧栏按钮必须高亮');
      assert(insightsBtn.getAttribute('data-active') === 'false', '上下文汇总侧栏按钮必须取消高亮');

      const sbRect = document.getElementById('host-left-sidebar').getBoundingClientRect();
      const pgRect = loungePage.getBoundingClientRect();
      assert(pgRect.left >= sbRect.right - 2, '全屏独立页不得遮挡左侧边栏');
      assert(pgRect.width >= 800 && pgRect.height >= 600, '全屏独立页必须占满主工作区');

      // 点击上下文汇总互斥收起社区讨论
      insightsBtn.click();
      assert(loungePage.hidden === true, '切回上下文汇总时社区讨论页必须自动收起');
      assert(insightsPage.hidden === false, '上下文汇总页应打开');

      // 重新打开社区讨论并测返回会话按钮 + 点击原生导航项自动收起
      commBtn.click();
      assert(!loungePage.hidden, '应重新打开社区讨论页');
      loungePage.querySelector('[data-action="back-to-chat"]').click();
      assert(loungePage.hidden === true, '点击返回会话必须收起社区讨论页');

      commBtn.click();
      document.querySelector('[data-session-id="sess-demo-1"]').click();
      assert(loungePage.hidden === true, '点击左侧会话项必须自动收起社区讨论页');

      // 3. 再次打开全屏页，验收纯 X Logo 单图标按钮、认证浮层方向、+1 持久化、需求单与双端发帖
      commBtn.click();
      assert(!loungePage.hidden);

      // 认证徽标浮层向下弹出校验
      const vPill = loungePage.querySelector('.ag-cl-verified-pill');
      const vTip = loungePage.querySelector('.ag-cl-verified-tip');
      assert(vPill && vTip, '认证徽标与说明浮层必须存在');
      assert(vTip.getBoundingClientRect().top >= vPill.getBoundingClientRect().bottom - 1, '说明浮层必须向下弹出不遮挡顶栏');

      // 严格验收全部 X 联系按钮：纯 X SVG 图标、26x24px、无多余文字、深色下非刺眼白底
      const xBtns = Array.from(loungePage.querySelectorAll('[data-ag-x-contact="true"]'));
      assert(xBtns.length >= 10, '痛点卡与讨论项应渲染纯 X 图标按钮, count=' + xBtns.length);
      for (const xb of xBtns) {
        assert(xb.textContent.trim() === '', 'X 按钮禁止携带任何文字，实得: ' + JSON.stringify(xb.textContent));
        assert(xb.querySelectorAll('svg').length === 1, 'X 按钮必须仅含 1 枚 SVG 矢量图标');
        assert(String(xb.getAttribute('aria-label') || '').includes('@nan_elvis'), 'aria-label 必须提示 @nan_elvis');
        const r = xb.getBoundingClientRect();
        if (r.width > 0) {
          assert(Math.abs(r.width - 26) <= 1.5 && Math.abs(r.height - 24) <= 1.5, 'X 按钮尺寸必须为 26x24px, got ' + r.width + 'x' + r.height);
          const bgRgb = parseRgb(getComputedStyle(xb).backgroundColor);
          assert(bgRgb && relLum(bgRgb) < 0.25, '暗色模式下 X 按钮不得为刺眼白底');
        }
      }
      xBtns[0].click();
      assert(openedUrls[0] === 'https://x.com/nan_elvis', '点击 X 图标必须打开安全外链 https://x.com/nan_elvis');

      // +1 共鸣与转需求单
      const firstVoteBtn = loungePage.querySelector('[data-pain-vote]');
      const beforeVoteTxt = firstVoteBtn.textContent;
      firstVoteBtn.click();
      const afterVoteBtn = loungePage.querySelector('[data-pain-vote="' + firstVoteBtn.getAttribute('data-pain-vote') + '"]');
      assert(afterVoteBtn.getAttribute('aria-pressed') === 'true', '+1 后 aria-pressed 应为 true');
      assert(afterVoteBtn.textContent !== beforeVoteTxt, '+1 后票数应实时递增');

      loungePage.querySelector('[data-pain-ticket]').click();
      const ticketBox = loungePage.querySelector('.ag-cl-ticket-box');
      assert(ticketBox && !ticketBox.hidden, '点击转插件需求单应展开预览框');

      // 打字发言同步飞入上方双轨弹幕与下方实时讨论流
      const testPost1 = 'E2E 验证双轨弹幕与讨论流同步上屏 #1129';
      const inputEl = loungePage.querySelector('.ag-cl-input');
      inputEl.value = testPost1;
      inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      loungePage.querySelector('.ag-cl-composer').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

      const bubblesTxt = Array.from(loungePage.querySelectorAll('.ag-cl-b-bubble')).map((b) => b.textContent).join(' | ');
      const firstRowTxt = loungePage.querySelector('.ag-cl-msg-row')?.textContent || '';
      assert(bubblesTxt.includes(testPost1), '新发言必须立即飞入上方双轨弹幕');
      assert(firstRowTxt.includes(testPost1), '新发言必须立即出现在下方讨论流顶部');

      // 4. 一键剥离为可拖拽、可缩放、可折叠为 36px 脉冲条的常驻悬浮卡片
      loungePage.querySelector('[data-action="detach-floating-card"]').click();
      const card = document.getElementById('ag-community-floating-card');
      assert(loungePage.hidden === true, '剥离悬浮卡后独立页必须自动收起回到会话');
      assert(card && !card.hidden, '悬浮卡片必须可见');
      assert(card.textContent.includes(testPost1), '悬浮卡必须与独立页共享同一条刚发布的发言');

      // 关闭按钮热区 >= 32x32
      const closeBtnRect = card.querySelector('[data-action="close-floating-card"]').getBoundingClientRect();
      assert(closeBtnRect.width >= 32 && closeBtnRect.height >= 32, '关闭按钮热区必须 >= 32x32, got ' + closeBtnRect.width + 'x' + closeBtnRect.height);

      // 拖拽移动悬浮卡
      const dragHandle = card.querySelector('[data-ag-fc-drag-handle="true"]');
      const beforeDrag = card.getBoundingClientRect();
      dragHandle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: beforeDrag.left + 40, clientY: beforeDrag.top + 12 }));
      window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: beforeDrag.left - 40, clientY: beforeDrag.top - 30 }));
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: beforeDrag.left - 40, clientY: beforeDrag.top - 30 }));
      const afterDrag = card.getBoundingClientRect();
      assert(Math.abs(afterDrag.left - beforeDrag.left) >= 20 || Math.abs(afterDrag.top - beforeDrag.top) >= 20, '拖拽标题栏必须移动悬浮卡位置');

      // 右下角缩放悬浮卡
      const resizeHandle = card.querySelector('[data-action="resize-floating-card"]');
      const beforeResize = card.getBoundingClientRect();
      resizeHandle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: beforeResize.right - 4, clientY: beforeResize.bottom - 4 }));
      window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: beforeResize.right + 44, clientY: beforeResize.bottom + 32 }));
      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: beforeResize.right + 44, clientY: beforeResize.bottom + 32 }));
      const afterResize = card.getBoundingClientRect();
      assert(afterResize.width > beforeResize.width + 10, '拖动右下角手柄必须扩大悬浮卡宽度');

      // 点击外部聊天输入框打字时悬浮卡常驻不关闭
      const hostChatInput = document.getElementById('host-chat-input');
      hostChatInput.click();
      hostChatInput.focus();
      hostChatInput.value = '正在与 AI 对话，悬浮卡需常驻';
      hostChatInput.dispatchEvent(new Event('input', { bubbles: true }));
      assert(card.hidden === false, '点击外部聊天输入框打字时悬浮卡必须常驻不自动关闭');

      // 在悬浮卡内打字发言，再切回独立页校验双端同步
      const testPost2 = '悬浮卡内发言同步回独立页 #1129';
      const cardInput = card.querySelector('.ag-cl-input');
      cardInput.value = testPost2;
      cardInput.dispatchEvent(new Event('input', { bubbles: true }));
      card.querySelector('.ag-cl-composer').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      assert(card.querySelector('.ag-cl-msg-row').textContent.includes(testPost2), '悬浮卡发帖应立刻出现在讨论流顶部');

      // 折叠为方案 A 36px 极薄单轨实时滚动脉冲条
      card.querySelector('[data-action="toggle-floating-collapse"]').click();
      assert(card.getAttribute('data-collapsed') === 'true', '点击折叠按钮后 data-collapsed 必须为 true');
      const pulseRect = card.getBoundingClientRect();
      assert(Math.abs(pulseRect.height - 36) <= 1.5, '折叠为方案 A 脉冲条时高度必须为 36px, got ' + pulseRect.height);
      assert(Boolean(card.querySelector('[data-ag-pulse-strip="true"]')), '折叠态必须显示单轨实时滚动脉冲条');

      // 一键回到独立页并校验悬浮卡发帖已双端同步
      card.querySelector('[data-action="return-full-page"]').click();
      assert(card.hidden === true, '回到独立页后悬浮卡必须收起');
      assert(loungePage.hidden === false, '独立页必须重新展开');
      assert(loungePage.querySelector('.ag-cl-msg-row').textContent.includes(testPost2), '悬浮卡发言必须同步至独立页讨论流顶部');
      assert(Array.from(loungePage.querySelectorAll('.ag-cl-b-bubble')).some((b) => b.textContent.includes(testPost2)), '悬浮卡发言必须同步至独立页双轨弹幕');

      // 5. 0 彩色 Emoji、0 backdrop-filter 与深浅双主题高对比度检查
      assert(!hasColorEmoji(commBtn), '左侧栏按钮禁止出现彩色 Emoji');
      assert(!hasColorEmoji(loungePage), '全屏独立页禁止出现彩色 Emoji');
      assert(!hasColorEmoji(card), '悬浮卡禁止出现彩色 Emoji');
      assert(getComputedStyle(loungePage).backdropFilter === 'none', '全屏独立页禁止使用 backdrop-filter');
      assert(getComputedStyle(card).backdropFilter === 'none', '悬浮卡禁止使用 backdrop-filter');

      const darkBg = parseRgb(getComputedStyle(loungePage).backgroundColor);
      const darkFg = parseRgb(getComputedStyle(loungePage.querySelector('.ag-cl-page-title')).color);
      assert(darkBg && darkFg && contrast(darkBg, darkFg) >= 7, '暗色主题主标题对比度必须充足, got ' + (darkBg && darkFg ? contrast(darkBg, darkFg) : 'null'));

      // 切换浅色主题并校验瞬时同步与高对比度
      document.documentElement.setAttribute('data-theme', 'light');
      document.body.setAttribute('data-theme', 'light');
      loungeCtrl.syncTheme();
      assert(loungePage.getAttribute('data-ag-theme') === 'light', '独立页必须实时同步浅色主题');
      const lightBg = parseRgb(getComputedStyle(loungePage).backgroundColor);
      const lightFg = parseRgb(getComputedStyle(loungePage.querySelector('.ag-cl-page-title')).color);
      assert(lightBg && lightFg && relLum(lightBg) > 0.7 && contrast(lightBg, lightFg) >= 7, '浅色主题必须为纯净浅底高对比度, got ' + (lightBg && lightFg ? contrast(lightBg, lightFg) : 'null'));
      const lightXBtn = loungePage.querySelector('[data-ag-x-contact="true"]');
      const lightXBg = parseRgb(getComputedStyle(lightXBtn).backgroundColor);
      const lightXFg = parseRgb(getComputedStyle(lightXBtn).color);
      assert(lightXBg && lightXFg && contrast(lightXBg, lightXFg) >= 4.5, '浅色模式下纯 X 图标按钮对比度必须 >= 4.5');

      loungeCtrl.destroy();
      insightsCtrl.destroy();
      document.body.textContent = 'PASS';
    })().catch((err) => {
      document.body.textContent = 'ERR:' + (err && err.stack ? err.stack : String(err));
    });
  </script>
</body>
</html>`, 'utf8');

  const dom = execFileSync(browser, [
    '--headless=new',
    '--no-first-run',
    '--disable-gpu',
    '--no-proxy-server',
    '--window-size=1280,820',
    '--user-data-dir=' + path.join(tmp, 'prof'),
    '--virtual-time-budget=3000',
    '--dump-dom',
    pathToFileURL(htmlFile).href
  ], { encoding: 'utf8', timeout: 30000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });

  const bodyMatch = dom.match(/<body[^>]*>([\s\S]*?)<\/body>/);
  const body = bodyMatch ? bodyMatch[1].trim() : dom.slice(-300);
  assert.equal(body, 'PASS', `Chromium E2E 失败: ${body}`);
});
