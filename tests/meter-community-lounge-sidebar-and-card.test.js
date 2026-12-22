'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { execFile } = require('node:child_process');
const { pathToFileURL } = require('node:url');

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

const ROOT = path.resolve(__dirname, '..');
const { IDE_EXCLUDED_RENDERER_MODULES } = require('../scripts/build-renderer.js');
const AGCommunityLounge = require('../src/renderer/community-lounge.js');
const {
  HOST_TRANSPORT_ROUTE_CAPABILITY_MAP,
  HOST_TRANSPORT_READONLY_ROUTES
} = require('../src/renderer/host-transport.js');
const {
  clearCommunityLoungeFeedCache,
  clearCommunitySubmitCapabilityCache,
  fetchCommunityLoungeFeed,
  submitCommunityLoungeComment
} = require('../lib/meter-community-submit.js');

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

function createMockGithub161Server() {
  const baseTs = Date.now() - 200 * 60_000;
  const allComments = [];
  for (let i = 1; i <= 112; i += 1) {
    const isLatest = i === 112;
    const isOwner = i === 111;
    const isPain = i === 110 || i === 108;
    const isQuota = i === 109;
    const login = isOwner ? 'elviscjn-cjn' : (isLatest ? 'real_dev_112' : `gh_user_${i}`);
    const body = isLatest
      ? '**[插件与Skills]** Latest real floor #112 verified on issue 161!'
      : (isOwner
        ? '**[客户端痛点]** Owner pinned note on #161 scroll & quota fixes'
        : (isPain
          ? `**[客户端痛点]** Real pain report #${i}: scroll jump freeze in long thread`
          : (isQuota
            ? `**[模型与额度]** Real quota report #${i}: 429 retry tracking on 5H pool`
            : `Real community comment #${i} discussing Antigravity workflow`)));
    allComments.push({
      id: 900000 + i,
      user: {
        login,
        avatar_url: `https://avatars.githubusercontent.com/u/${1000 + i}?v=4`
      },
      author_association: isOwner ? 'OWNER' : 'NONE',
      created_at: new Date(baseTs + i * 60_000).toISOString(),
      body,
      html_url: `https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/161#issuecomment-${900000 + i}`,
      reactions: {
        total_count: isPain ? 9 : (isQuota ? 7 : (isOwner ? 12 : (i % 3)))
      }
    });
  }

  let versionSeq = 1;
  const requests = [];
  const server = http.createServer((req, res) => {
    const parsed = new URL(req.url || '/', 'http://127.0.0.1');
    const rec = {
      method: req.method,
      path: parsed.pathname,
      search: parsed.search,
      page: parsed.searchParams.get('page'),
      perPage: parsed.searchParams.get('per_page'),
      ifNoneMatch: req.headers['if-none-match'] || '',
      authorization: req.headers.authorization || ''
    };
    requests.push(rec);

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Accept, If-None-Match, Authorization, Content-Type, X-GitHub-Api-Version');
    res.setHeader('Access-Control-Expose-Headers', 'ETag');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method === 'GET' && parsed.pathname === '/repos/elviscjn-cjn/antigravity-context-viewer/issues/161') {
      const etag = `W/"issue-161-v${versionSeq}-${allComments.length}"`;
      if (rec.ifNoneMatch && rec.ifNoneMatch === etag) {
        res.writeHead(304, { ETag: etag });
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json', ETag: etag });
      res.end(JSON.stringify({
        number: 161,
        comments: allComments.length,
        html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/161'
      }));
      return;
    }

    if (req.method === 'GET' && parsed.pathname === '/repos/elviscjn-cjn/antigravity-context-viewer/issues/161/comments') {
      const perPage = Math.max(1, Number(parsed.searchParams.get('per_page')) || 30);
      const page = Math.max(1, Number(parsed.searchParams.get('page')) || 1);
      const start = (page - 1) * perPage;
      const slice = allComments.slice(start, start + perPage);
      const etag = `W/"comments-161-p${page}-v${versionSeq}-${allComments.length}"`;
      if (rec.ifNoneMatch && rec.ifNoneMatch === etag) {
        res.writeHead(304, { ETag: etag });
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json', ETag: etag });
      res.end(JSON.stringify(slice));
      return;
    }

    if (req.method === 'POST' && parsed.pathname === '/repos/elviscjn-cjn/antigravity-context-viewer/issues/161/comments') {
      let rawBody = '';
      req.on('data', (c) => { rawBody += c; });
      req.on('end', () => {
        if (!rec.authorization || !rec.authorization.startsWith('Bearer ')) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Requires authentication' }));
          return;
        }
        let parsedBody = {};
        try { parsedBody = JSON.parse(rawBody || '{}'); } catch { }
        const nextIdx = allComments.length + 1;
        const newId = 900000 + nextIdx;
        const created = {
          id: newId,
          user: {
            login: 'verified_poster',
            avatar_url: 'https://avatars.githubusercontent.com/u/9999?v=4'
          },
          author_association: 'CONTRIBUTOR',
          created_at: new Date().toISOString(),
          body: String(parsedBody.body || ''),
          html_url: `https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/161#issuecomment-${newId}`,
          reactions: { total_count: 0 }
        };
        allComments.push(created);
        versionSeq += 1;
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(created));
      });
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'Not Found' }));
  });

  return { server, requests, allComments };
}

test('1. 静态与路由契约：0 处 100% 绿标、0 假种子数据、0 原生 <select>、0 毛玻璃/0 Emoji、路由全链路注册与 XSS 清洗', async () => {
  assert.equal(IDE_EXCLUDED_RENDERER_MODULES.has('community-lounge.js'), true, 'IDE 构建必须排除 community-lounge.js');

  const src = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'community-lounge.js'), 'utf8');
  assert.equal(/backdrop-filter\s*:/i.test(src), false, '不得使用 backdrop-filter 毛玻璃');
  assert.equal(/\p{Extended_Pictographic}/u.test(src), false, '源码中不得出现彩色 Emoji');
  assert.equal(/100%\s*Antigravity/i.test(src), false, '不得残留 100% Antigravity 绿标文案');
  assert.equal(/天然入口/.test(src), false, '不得残留 天然入口 文案');
  assert.equal(/ag-cl-verified-pill/.test(src), false, '不得残留认证绿标样式或节点');
  assert.equal(/\b(?:SEED_MSG_DEFS|SEED_PAIN_DEFS|lin_dev|feizaodemon|mocca_rs|yinshengphy|you_local)\b/.test(src), false, '不得残留任何编造假种子用户或 you_local 假发帖');
  assert.equal(/createElement\(['"]select['"]\)|<select\b/i.test(src), false, '不得使用原生 <select> 下拉框');
  assert.match(src, /ag-cl-ch-popover/, '必须包含自绘深碳上拉频道选择器');
  assert.match(src, /translate3d\(/, '悬浮卡拖拽必须使用 translate3d GPU 合成');
  assert.match(src, /animation-play-state:\s*paused\s*!important/, '拖拽期间必须暂停弹幕动画');
  assert.match(src, /-webkit-app-region:\s*no-drag/, '浮层与页面必须声明 no-drag');
  assert.match(src, /min-width:\s*32px;[\s\S]*?min-height:\s*32px;/, '关闭按钮热区必须 >= 32x32');

  const built = fs.readFileSync(path.join(ROOT, 'lib', 'meter-renderer.js'), 'utf8');
  assert.ok(built.includes('ag-sidebar-community-btn'), 'meter-renderer.js 必须包含侧栏按钮 ID');
  assert.ok(built.includes('ag-community-lounge-page'), 'meter-renderer.js 必须包含独立页 ID');
  assert.ok(built.includes('ag-community-floating-card'), 'meter-renderer.js 必须包含悬浮卡 ID');
  assert.equal(/ag-cl-verified-pill/.test(built), false, '构建产物中不得残留认证绿标节点或样式');
  assert.equal(/verifiedBadge|verifiedTip/.test(src), false, 'community-lounge.js 源码中不得引用旧绿标键');

  // 路由与 IPC 全链路注册断言
  assert.equal(HOST_TRANSPORT_ROUTE_CAPABILITY_MAP['/community-lounge-feed'], 'communitySubmit');
  assert.equal(HOST_TRANSPORT_ROUTE_CAPABILITY_MAP['/community-lounge-comment'], 'communitySubmit');
  assert.equal(HOST_TRANSPORT_READONLY_ROUTES.has('/community-lounge-feed'), true);
  assert.equal(HOST_TRANSPORT_READONLY_ROUTES.has('/community-lounge-comment'), false);

  const liveHostSrc = fs.readFileSync(path.join(ROOT, 'lib', 'live-host.js'), 'utf8');
  assert.ok(liveHostSrc.includes("'/community-lounge-feed'"), 'live-host.js 必须注册 /community-lounge-feed');
  assert.ok(liveHostSrc.includes("'/community-lounge-comment'"), 'live-host.js 必须注册 /community-lounge-comment');

  const meterMainSrc = fs.readFileSync(path.join(ROOT, 'lib', 'meter-main.js'), 'utf8');
  assert.ok(meterMainSrc.includes("'context-meter:community-lounge-feed'"), 'meter-main.js 必须注册 community-lounge-feed IPC');
  assert.ok(meterMainSrc.includes("'context-meter:community-lounge-comment'"), 'meter-main.js 必须注册 community-lounge-comment IPC');

  const installerSrc = fs.readFileSync(path.join(ROOT, 'lib', 'modular-installer.js'), 'utf8');
  assert.ok(installerSrc.includes('getCommunityLoungeFeed'), 'modular-installer.js 必须暴露 getCommunityLoungeFeed');
  assert.ok(installerSrc.includes('postCommunityLoungeComment'), 'modular-installer.js 必须暴露 postCommunityLoungeComment');

  const sidecarSrc = fs.readFileSync(path.join(ROOT, 'sidecars', 'panel', 'main.mjs'), 'utf8');
  assert.ok(sidecarSrc.includes("'/community-lounge-feed'"), 'sidecar main.mjs 必须注册 /community-lounge-feed');
  assert.ok(sidecarSrc.includes("'/community-lounge-comment'"), 'sidecar main.mjs 必须注册 /community-lounge-comment');

  // XSS 清洗与前缀解析断言
  const cleaned = AGCommunityLounge.sanitizePlainText('<script>alert(1)</script><img src=x onerror=alert(1)> Hello <b>world</b> javascript:void(0)');
  assert.equal(cleaned.includes('<script'), false);
  assert.equal(cleaned.includes('onerror'), false);
  assert.equal(cleaned.includes('javascript:'), false);
  assert.ok(cleaned.includes('Hello'));

  const parsedTag = AGCommunityLounge.parseChannelAndCleanBody('**[客户端痛点]** 长对话切换滚动回跳');
  assert.equal(parsedTag.channel, 'pain');
  assert.equal(parsedTag.body, '长对话切换滚动回跳');
  assert.equal(AGCommunityLounge.classifyChannel('Hit 429 quota retry on 5H pool'), 'quota');
});

test('2. 后端 #161 实时多页最新楼层拉取、15s 缓存/穿透、ETag 304 与真实发帖/敏感词拦截（本地 Mock HTTP Server）', async (t) => {
  clearCommunityLoungeFeedCache();
  clearCommunitySubmitCapabilityCache();

  const mock = createMockGithub161Server();
  await new Promise((resolve) => mock.server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => mock.server.close(resolve)));

  const { port } = mock.server.address();
  const apiBaseUrl = `http://127.0.0.1:${port}`;
  const baseOpts = {
    apiBaseUrl,
    useProxy: false,
    disableOAuthFileStore: true,
    skipGhAuthLookup: true,
    ghAvailable: false,
    ghRunner: async () => ({ ok: false, code: 1, stdout: '', stderr: 'no gh' })
  };

  // 2.1 拉取 112 楼 Issue：必须先查 /issues/161，再算 lastPage=3 拉第 3 页 (12 条) 并拼上第 2 页 (50 条)，按时间倒序取最新 60 条
  const r1 = await fetchCommunityLoungeFeed({}, { ...baseOpts, nowMs: 100000 });
  assert.equal(r1.ok, true);
  assert.equal(r1.issueNumber, 161);
  assert.equal(r1.totalComments, 112);
  assert.equal(r1.fromCache, false);
  assert.equal(r1.comments.length, 60, '合并第 3 页与第 2 页后应返回最新 60 条');
  assert.equal(r1.comments[0].commentId, 900112, '第 1 条必须是最新第 112 楼');
  assert.equal(r1.comments[0].author, 'real_dev_112');
  assert.equal(r1.comments[0].floor, 112);
  assert.equal(r1.comments[1].author, 'elviscjn-cjn');
  assert.equal(r1.comments[1].authorAssociation, 'OWNER');

  const pageCalls = mock.requests.filter((r) => r.path.endsWith('/comments')).map((r) => r.page);
  assert.deepEqual(pageCalls, ['3', '2'], '必须按最后一页(3) + 倒数第二页(2)拉取，绝不拉第 1 页');

  // 2.2 15 秒内重复请求命中内存短缓存（不新增 HTTP 请求）
  const reqCountAfterR1 = mock.requests.length;
  const r2 = await fetchCommunityLoungeFeed({}, { ...baseOpts, nowMs: 105000 });
  assert.equal(r2.ok, true);
  assert.equal(r2.fromCache, true);
  assert.equal(mock.requests.length, reqCountAfterR1, '15 秒短缓存命中不应发起网络请求');

  // 2.3 超过 15 秒后携带 If-None-Match 命中 304 复用
  const r3 = await fetchCommunityLoungeFeed({}, { ...baseOpts, nowMs: 120000 });
  assert.equal(r3.ok, true);
  assert.equal(r3.fromCache, true);
  assert.equal(r3.notModified, true);
  const lastIssueReq = mock.requests[mock.requests.length - 1];
  assert.ok(lastIssueReq.ifNoneMatch.includes('issue-161'), '过期后必须携带 ETag If-None-Match');

  // 2.4 force: true 穿透缓存立即拉最新
  const reqCountBeforeForce = mock.requests.length;
  const r4 = await fetchCommunityLoungeFeed({ force: true }, { ...baseOpts, nowMs: 121000 });
  assert.equal(r4.ok, true);
  assert.equal(r4.fromCache, false);
  assert.ok(mock.requests.length > reqCountBeforeForce);

  // 2.5 敏感路径与超长校验
  const blocked = await submitCommunityLoungeComment({ body: 'leak ghp_1234567890abcdef123456' }, baseOpts);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'sensitive');

  const tooLong = await submitCommunityLoungeComment({ body: 'a'.repeat(801) }, baseOpts);
  assert.equal(tooLong.ok, false);
  assert.equal(tooLong.reason, 'body_too_long');

  // 2.6 未登录且无 token 时返回 auth_required
  const unauth = await submitCommunityLoungeComment({ body: '**[客户端痛点]** 未登录测试' }, baseOpts);
  assert.equal(unauth.ok, false);
  assert.equal(unauth.reason, 'auth_required');

  // 2.7 鉴权真实发帖成功，且自动清空 15 秒读缓存，下次立刻拉到第 113 楼
  const posted = await submitCommunityLoungeComment(
    { body: '**[客户端痛点]** 真实直发第 113 楼验证', githubToken: 'gho_testtoken1234567890' },
    baseOpts
  );
  assert.equal(posted.ok, true);
  assert.equal(posted.comment.commentId, 900113);
  assert.equal(posted.comment.author, 'verified_poster');
  assert.equal(posted.comment.reactionsCount, 0);
  assert.ok(posted.comment.htmlUrl.includes('#issuecomment-900113'));

  const r5 = await fetchCommunityLoungeFeed({}, { ...baseOpts, nowMs: 121500 });
  assert.equal(r5.ok, true);
  assert.equal(r5.fromCache, false, '发帖成功后必须清空 15 秒缓存');
  assert.equal(r5.totalComments, 113);
  assert.equal(r5.comments[0].commentId, 900113, '立刻拉到刚刚真实发出的第 113 楼');

  // 2.8 前端无 HostTransport 时自动回退前端 fetch 多页拉取最后一页 + 倒数第二页与 ETag 304 复用
  const storageMap = new Map();
  const fakeStorage = {
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => storageMap.set(k, String(v))
  };
  const fallbackCtrl = AGCommunityLounge.createCommunityLoungeController({
    document: null,
    window: null,
    storage: fakeStorage,
    apiBaseUrl
  });
  const fb1 = await fallbackCtrl.syncGithub161({ force: true });
  assert.equal(fb1.ok, true);
  assert.equal(fb1.totalComments, 113);
  assert.equal(fb1.count, 60);
  const fb2 = await fallbackCtrl.syncGithub161({ force: false });
  assert.equal(fb2.ok, true);
  assert.equal(fb2.status, 304, '前端回退模式二次同步必须命中 ETag 304');
  const blockedLocal = await fallbackCtrl.postMessage({ body: 'Token ghp_1234567890abcdef123456', channel: 'pain' });
  assert.equal(blockedLocal.ok, false);
  assert.equal(blockedLocal.reason, 'sensitive');
  fallbackCtrl.destroy();
});

test('3. 真实 Chromium E2E：真实 #161 拉取/发帖、0 绿标/0 假数据/0 <select>、自绘深碳频道上拉、X 外链走 /open-external、500Hz GPU translate3d 拖拽与深浅双主题', async (t) => {
  const browser = findBrowserExecutable();
  if (!browser) {
    t.skip('未找到可用 Chromium/Edge 浏览器');
    return;
  }

  const mock = createMockGithub161Server();
  await new Promise((resolve) => mock.server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => mock.server.close(resolve)));
  const { port } = mock.server.address();
  const mockApiBase = `http://127.0.0.1:${port}`;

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
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 12px;
    border-bottom: 1px solid rgba(128,128,128,0.18);
  }
  .workspace-row {
    display: flex;
    flex: 1 1 auto;
    min-height: 0;
    padding-bottom: 28px;
    box-sizing: border-box;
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
    <div class="titlebar shrink-0" data-testid="title-menu-bar">
      <span>Antigravity</span>
      <div data-testid="pane-titlebar-toolbar" class="@container/titlebar">旧会话残余顶栏</div>
    </div>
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
      const MOCK_API_BASE = ${JSON.stringify(mockApiBase)};
      const assert = (ok, msg) => { if (!ok) throw new Error(msg); };
      const waitFrames = (n = 2) => new Promise((r) => {
        let left = n;
        const step = () => { if (--left <= 0) r(); else requestAnimationFrame(step); };
        requestAnimationFrame(step);
      });
      const waitUntil = async (fn, timeoutMs = 4000) => {
        const end = Date.now() + timeoutMs;
        while (Date.now() < end) {
          if (fn()) return;
          await new Promise((r) => setTimeout(r, 25));
        }
        throw new Error('waitUntil timeout');
      };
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

      // 注入原生宿主传输层，模拟 /open-external、/community-lounge-feed（转发本地 Mock Server）与 /community-lounge-comment
      const transportCalls = [];
      let simulateAuthRequired = false;
      window.__AGContextMeterHostTransport = {
        backendSource: 'native-sidecar',
        capabilities: { communitySubmit: true, openExternal: true },
        invoke: async (route, body = {}) => {
          transportCalls.push({ route, body });
          if (route === '/open-external') {
            return { ok: true, url: body.url };
          }
          if (route === '/community-lounge-feed') {
            const issueResp = await fetch(MOCK_API_BASE + '/repos/elviscjn-cjn/antigravity-context-viewer/issues/161');
            const issueData = await issueResp.json();
            const total = Number(issueData.comments) || 0;
            const perPage = 50;
            const lastPage = Math.max(1, Math.ceil(total / perPage));
            const pLastResp = await fetch(MOCK_API_BASE + '/repos/elviscjn-cjn/antigravity-context-viewer/issues/161/comments?per_page=' + perPage + '&page=' + lastPage);
            const pLast = await pLastResp.json();
            const merged = pLast.map((c, idx) => ({
              id: 'gh-' + c.id,
              commentId: c.id,
              floor: (lastPage - 1) * perPage + idx + 1,
              author: c.user.login,
              avatarUrl: c.user.avatar_url,
              authorAssociation: c.author_association,
              createdAt: c.created_at,
              createdMs: Date.parse(c.created_at),
              body: c.body,
              htmlUrl: c.html_url,
              reactionsCount: c.reactions.total_count
            }));
            if (lastPage > 1 && pLast.length < perPage) {
              const prevPage = lastPage - 1;
              const pPrevResp = await fetch(MOCK_API_BASE + '/repos/elviscjn-cjn/antigravity-context-viewer/issues/161/comments?per_page=' + perPage + '&page=' + prevPage);
              const pPrev = await pPrevResp.json();
              pPrev.forEach((c, idx) => {
                merged.push({
                  id: 'gh-' + c.id,
                  commentId: c.id,
                  floor: (prevPage - 1) * perPage + idx + 1,
                  author: c.user.login,
                  avatarUrl: c.user.avatar_url,
                  authorAssociation: c.author_association,
                  createdAt: c.created_at,
                  createdMs: Date.parse(c.created_at),
                  body: c.body,
                  htmlUrl: c.html_url,
                  reactionsCount: c.reactions.total_count
                });
              });
            }
            merged.sort((a, b) => b.createdMs - a.createdMs);
            return {
              ok: true,
              issueNumber: 161,
              issueUrl: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/161',
              totalComments: total,
              syncedAt: Date.now(),
              fromCache: false,
              authReady: !simulateAuthRequired,
              authLogin: simulateAuthRequired ? '' : 'verified_poster',
              comments: merged.slice(0, 60)
            };
          }
          if (route === '/community-lounge-comment') {
            if (simulateAuthRequired) {
              return { ok: false, reason: 'auth_required', message: 'GitHub login required' };
            }
            const resp = await fetch(MOCK_API_BASE + '/repos/elviscjn-cjn/antigravity-context-viewer/issues/161/comments', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer gho_e2e_test_token_1234' },
              body: JSON.stringify({ body: body.body })
            });
            const c = await resp.json();
            return {
              ok: resp.ok,
              comment: {
                id: 'gh-' + c.id,
                commentId: c.id,
                author: c.user.login,
                avatarUrl: c.user.avatar_url,
                authorAssociation: c.author_association,
                createdAt: c.created_at,
                createdMs: Date.parse(c.created_at),
                body: c.body,
                htmlUrl: c.html_url,
                reactionsCount: 0
              }
            };
          }
          return { ok: false };
        }
      };

      let currentLang = 'zh-CN';
      const insightsCtrl = AGInsightsAndViews.createSidebarInsightsHostController({
        document,
        window,
        lang: currentLang,
        getInsightsData: () => ({ summary: {}, dailyMap: {}, sessions: [] })
      });
      insightsCtrl.syncMount(currentLang);

      // 注意：故意不传 onOpenExternal，强制验收通过 __AGContextMeterHostTransport /open-external 跳转！
      const loungeCtrl = AGCommunityLounge.createCommunityLoungeController({
        document,
        window,
        lang: currentLang,
        version: '1.1.3',
        t: (k, vars, l) => window.__TEST_I18N__.tForLang(l || currentLang, k, vars),
        onBeforeOpenFullPage: () => {
          insightsCtrl.closeContextDetails?.({ viaNativeNav: true });
          insightsCtrl.closeProfileHome?.({ viaNativeNav: true });
        }
      });
      loungeCtrl.syncMount(currentLang);

      // 1. 左侧栏同级挂载与左对齐校验
      const insightsBtn = document.getElementById('ag-sidebar-insights-btn');
      const commBtn = document.getElementById('ag-sidebar-community-btn');
      const autoBtn = document.querySelector('[data-testid="automations-button"]');
      assert(insightsBtn && commBtn, '侧栏按钮必须存在');
      const commIcon = commBtn.querySelector('.ag-sidebar-community-icon');
      const autoSvg = autoBtn.querySelector('svg');
      assert(Math.abs(commIcon.getBoundingClientRect().left - autoSvg.getBoundingClientRect().left) <= 1.5, '图标左边缘必须齐平');

      // 2. 打开社区讨论独立页，等待真实 #161 最后一页评论自动同步上屏
      commBtn.click();
      const loungePage = document.getElementById('ag-community-lounge-page');
      assert(loungePage && !loungePage.hidden, '独立页必须打开');

      // 底部铺满视口（绝不留 28px 缝隙）+ 顶栏旧会话工具条被隐藏
      const pgRect = loungePage.getBoundingClientRect();
      assert(Math.abs(pgRect.bottom - window.innerHeight) <= 1.5, '独立页底部必须延伸至视口底沿无 28px 缝隙, got bottom=' + pgRect.bottom + ' vh=' + window.innerHeight);
      assert(document.documentElement.getAttribute('data-ag-community-fullpage') === 'true', '打开独立页时必须标记 data-ag-community-fullpage=true');
      const oldToolbar = document.querySelector('[data-testid="pane-titlebar-toolbar"]');
      assert(getComputedStyle(oldToolbar).visibility === 'hidden', '独立页打开时必须隐藏旧会话顶栏工具条');

      await waitUntil(() => loungePage.textContent.includes('real_dev_112') && loungePage.textContent.includes('#L112'));

      // 3. 硬性拔除验收：0 处 100% 绿标、0 处假种子、0 个原生 <select>
      const fullTxt = loungePage.textContent || '';
      assert(!fullTxt.includes('100% Antigravity'), '绝不得出现 100% Antigravity');
      assert(!fullTxt.includes('天然入口'), '绝不得出现 天然入口');
      assert(!fullTxt.includes('lin_dev') && !fullTxt.includes('feizaodemon') && !fullTxt.includes('you_local'), '绝不得出现假种子用户或 you_local');
      assert(document.querySelectorAll('select').length === 0, '全页不得存在任何原生 <select>');
      assert(!loungePage.querySelector('.ag-cl-verified-pill'), '认证绿标 DOM 必须已物理删除');

      // 顶栏连通状态指示器验证
      const syncPill = loungePage.querySelector('[data-action="open-issue-161-status"]');
      assert(syncPill && syncPill.textContent.includes('#161') && syncPill.textContent.includes('112'), '顶栏必须展示真实连通状态与总楼层数 112, got ' + syncPill?.textContent);
      assert(loungePage.querySelectorAll('img.ag-cl-avatar-img[loading="lazy"]').length > 0, '真实评论必须渲染带 loading=lazy 的 GitHub 头像');
      assert(loungePage.querySelector('.ag-cl-badge.is-owner'), 'elviscjn-cjn 评论必须显示作者标签');

      // 4. 自绘深碳上拉频道选择器交互 + Esc 关闭菜单但不关闭独立页
      const chTrigger = loungePage.querySelector('.ag-cl-ch-trigger');
      const chPopover = loungePage.querySelector('.ag-cl-ch-popover');
      assert(chTrigger && chPopover && chPopover.hidden === true, '自绘频道上拉选择器必须默认收起');
      chTrigger.click();
      assert(chPopover.hidden === false, '点击触发器必须向上展开自绘菜单');
      assert(chPopover.getBoundingClientRect().bottom <= chTrigger.getBoundingClientRect().top + 2, '自绘菜单必须向上弹出在触发器上方');
      chPopover.querySelector('[data-pick-channel="quota"]').click();
      assert(loungeCtrl.getState().composerChannel === 'quota', '点选 quota 后发帖频道必须切换为 quota');

      // 再次展开并按 Esc：只收起菜单不关闭独立页
      loungePage.querySelector('.ag-cl-ch-trigger').click();
      assert(loungePage.querySelector('.ag-cl-ch-popover').hidden === false);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      assert(loungePage.querySelector('.ag-cl-ch-popover').hidden === true, '按 Esc 必须收起自绘菜单');
      assert(loungePage.hidden === false, '仅收起菜单时不得关闭整个独立页');

      // 5. 真实发帖直发 #161 并立即上屏至列表顶部与双轨弹幕
      const postText = 'E2E 真实直发验证第113楼 #161';
      const inputEl = loungePage.querySelector('.ag-cl-input');
      inputEl.value = postText;
      inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      loungePage.querySelector('.ag-cl-composer').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

      await waitUntil(() => (loungePage.querySelector('.ag-cl-msg-row')?.textContent || '').includes(postText));
      const postReq = transportCalls.find((c) => c.route === '/community-lounge-comment');
      assert(postReq && postReq.body.body.startsWith('**[') && postReq.body.body.includes(postText), '发帖必须自动格式化 **[频道名]** 并走 /community-lounge-comment');
      assert(loungePage.querySelector('.ag-cl-msg-row').textContent.includes('verified_poster'), '发帖上屏必须显示真实 GitHub 账号名 verified_poster');
      assert(Array.from(loungePage.querySelectorAll('.ag-cl-b-bubble')).some((b) => b.textContent.includes(postText)), '真实新帖必须立即飞入双轨弹幕');

      // 6. 点击纯 X 图标按钮 & 楼层链接 -> 必须触发 /open-external
      const xBtns = Array.from(loungePage.querySelectorAll('[data-ag-x-contact="true"]'));
      assert(xBtns.length >= 4, '应渲染纯 X 图标按钮');
      xBtns[0].click();
      assert(transportCalls.some((c) => c.route === '/open-external' && c.body?.url === 'https://x.com/nan_elvis'), '点击 X 按钮必须触发 /open-external 打开 https://x.com/nan_elvis');

      const floorLink = loungePage.querySelector('[data-action="open-floor-url"]');
      floorLink.click();
      assert(transportCalls.some((c) => c.route === '/open-external' && String(c.body?.url || '').includes('#issuecomment-')), '点击楼层时间链接必须直达 #issuecomment- 原楼层');

      // 7. 未授权态发帖不得伪造 you_local，必须显示免密连接引导条并保留草稿
      simulateAuthRequired = true;
      const draftUnauth = '未登录草稿保留测试';
      const inputEl2 = loungePage.querySelector('.ag-cl-input');
      inputEl2.value = draftUnauth;
      inputEl2.dispatchEvent(new Event('input', { bubbles: true }));
      loungePage.querySelector('.ag-cl-composer').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await waitUntil(() => Boolean(loungePage.querySelector('[data-ag-auth-bar="true"]')));
      assert(loungePage.querySelector('.ag-cl-input').value === draftUnauth, '未授权时必须保留用户输入草稿');
      assert(!loungePage.textContent.includes('you_local'), '绝不得以 you_local 假发帖');
      simulateAuthRequired = false;

      // 8. 剥离悬浮卡 + 500Hz GPU 合成层拖拽（仅改 transform: translate3d，松手后才落盘 left/top）+ 拖拽期暂停弹幕
      loungePage.querySelector('[data-action="detach-floating-card"]').click();
      const card = document.getElementById('ag-community-floating-card');
      assert(loungePage.hidden === true && card && !card.hidden, '剥离后应打开悬浮卡并收起独立页');
      assert(card.querySelectorAll('select').length === 0, '悬浮卡内同样不得出现原生 <select>');

      const dragHandle = card.querySelector('[data-ag-fc-drag-handle="true"]');
      const origLeftStyle = card.style.left;
      const origTopStyle = card.style.top;
      const beforeRect = card.getBoundingClientRect();

      dragHandle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: beforeRect.left + 40, clientY: beforeRect.top + 12 }));
      window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: beforeRect.left - 36, clientY: beforeRect.top - 28 }));
      await waitFrames(3);

      assert(card.classList.contains('is-dragging'), '拖拽期间悬浮卡必须挂载 .is-dragging 类名');
      assert(card.style.left === origLeftStyle && card.style.top === origTopStyle, '拖拽期间严禁修改 style.left/top，实得 left=' + card.style.left + ' orig=' + origLeftStyle);
      assert(/^translate3d\\(-?\\d+px,\\s*-?\\d+px,\\s*0px\\)$/.test(card.style.transform), '拖拽期间必须通过 transform: translate3d(...) 驱动 GPU 合成，实得: ' + card.style.transform);
      const trackEl = card.querySelector('.ag-cl-marquee-track');
      if (trackEl) {
        assert(getComputedStyle(trackEl).animationPlayState === 'paused', '拖拽期间弹幕轨道必须暂停');
      }
      assert(getComputedStyle(card.querySelector('.ag-cl-fc-body')).pointerEvents === 'none', '拖拽期间内容区 pointer-events 必须为 none');

      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: beforeRect.left - 36, clientY: beforeRect.top - 28 }));
      assert(!card.classList.contains('is-dragging'), '松手后必须移除 .is-dragging');
      assert(card.style.transform === '', '松手后必须清空 transform，实得: ' + card.style.transform);
      assert(card.style.left !== origLeftStyle || card.style.top !== origTopStyle, '松手后必须一次性更新 left/top');

      // 折叠 36px 单轨脉冲条 + 0 Emoji + 0 backdrop-filter + 深浅双主题高对比度
      card.querySelector('[data-action="toggle-floating-collapse"]').click();
      assert(Math.abs(card.getBoundingClientRect().height - 36) <= 1.5, '折叠态必须为 36px 脉冲条');

      card.querySelector('[data-action="return-full-page"]').click();
      assert(!hasColorEmoji(commBtn) && !hasColorEmoji(loungePage) && !hasColorEmoji(card), '严禁出现彩色 Emoji');
      assert(getComputedStyle(loungePage).backdropFilter === 'none' && getComputedStyle(card).backdropFilter === 'none', '严禁毛玻璃');

      const darkBg = parseRgb(getComputedStyle(loungePage).backgroundColor);
      const darkFg = parseRgb(getComputedStyle(loungePage.querySelector('.ag-cl-page-title')).color);
      assert(darkBg && darkFg && contrast(darkBg, darkFg) >= 7, '暗色主题主标题对比度必须充足');

      document.documentElement.setAttribute('data-theme', 'light');
      document.body.setAttribute('data-theme', 'light');
      loungeCtrl.syncTheme();
      const lightBg = parseRgb(getComputedStyle(loungePage).backgroundColor);
      const lightFg = parseRgb(getComputedStyle(loungePage.querySelector('.ag-cl-page-title')).color);
      assert(lightBg && lightFg && relLum(lightBg) > 0.7 && contrast(lightBg, lightFg) >= 7, '浅色主题主标题高对比度');

      loungeCtrl.destroy();
      insightsCtrl.destroy();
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
    '--host-resolver-rules=MAP avatars.githubusercontent.com 127.0.0.1',
    '--window-size=1280,820',
    '--user-data-dir=' + path.join(tmp, 'prof'),
    '--virtual-time-budget=6000',
    '--dump-dom',
    pathToFileURL(htmlFile).href
  ], { encoding: 'utf8', timeout: 35000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 });

  const bodyMatch = dom.match(/<body[^>]*>([\s\S]*?)<\/body>/);
  const body = bodyMatch ? bodyMatch[1].trim() : dom.slice(-300);
  assert.equal(body, 'PASS', `Chromium E2E 失败: ${body}`);
});
