'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { execFile } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const AGCommunityLounge = require('../src/renderer/community-lounge.js');
const {
  COMMUNITY_REPO_OWNER,
  COMMUNITY_REPO_FULL,
  COMMUNITY_HUB_THREADS_CACHE_FILENAME,
  clearCommunityLoungeFeedCache,
  clearCommunitySubmitCapabilityCache,
  computeSafeSinceIso,
  submitCommunityIssue,
  submitCommunityPr,
  fetchCommunityLoungeFeed
} = require('../lib/meter-community-submit.js');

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

/**
 * 模拟 GitHub 列表读写分离索引延迟的 Mock REST 服务：
 * - POST /issues 与 POST /pulls 立即成功返回 201 及新编号；
 * - GET /issues?since=... 或未显式解除延迟前，故意返回空数组 [] 或不含新编号的旧列表，精准复现线上 1~8 秒索引延迟。
 */
function createStaleIndexMockGithubServer() {
  const baseTs = Date.UTC(2026, 11, 22, 10, 0, 0);
  const baseThreads = [
    {
      number: 161,
      state: 'open',
      title: 'Community General Lounge #161',
      body: 'Pinned community hub.',
      user: { login: COMMUNITY_REPO_OWNER, avatar_url: 'https://avatars.githubusercontent.com/u/1?v=4' },
      author_association: 'OWNER',
      labels: [{ name: 'discussion', color: '5f8de8' }],
      comments: 2,
      reactions: { '+1': 5, total_count: 5 },
      created_at: new Date(baseTs - 86400_000).toISOString(),
      updated_at: new Date(baseTs).toISOString(),
      html_url: `https://github.com/${COMMUNITY_REPO_FULL}/issues/161`
    },
    {
      number: 495,
      state: 'open',
      title: '[Bug] Existing open issue #495',
      body: 'Existing issue body.',
      user: { login: 'alice_tester', avatar_url: 'https://avatars.githubusercontent.com/u/495?v=4' },
      author_association: 'NONE',
      labels: [{ name: 'bug', color: 'd73a4a' }],
      comments: 1,
      reactions: { '+1': 1, total_count: 1 },
      created_at: new Date(baseTs - 3600_000).toISOString(),
      updated_at: new Date(baseTs + 120_000).toISOString(),
      html_url: `https://github.com/${COMMUNITY_REPO_FULL}/issues/495`
    }
  ];

  let nextNum = 500;
  const requests = [];
  const state = {
    forceEmptyIncremental: true,
    hideCreatedFromFullIndex: true
  };

  const server = http.createServer((req, res) => {
    const parsed = new URL(req.url || '/', 'http://127.0.0.1');
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      let bodyJson = null;
      if (rawBody.trim()) {
        try { bodyJson = JSON.parse(rawBody); } catch { bodyJson = null; }
      }
      const params = Object.fromEntries(parsed.searchParams.entries());
      requests.push({ method: req.method, path: parsed.pathname, params, body: bodyJson });

      const prefix = `/repos/${COMMUNITY_REPO_FULL}`;

      if (req.method === 'GET' && parsed.pathname === `${prefix}/issues`) {
        if (params.since && state.forceEmptyIncremental) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify([]));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(baseThreads));
        return;
      }

      if (req.method === 'GET' && parsed.pathname === `${prefix}/pulls`) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify([]));
        return;
      }

      if (req.method === 'GET' && parsed.pathname === `${prefix}/issues/comments`) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify([]));
        return;
      }

      if (req.method === 'POST' && parsed.pathname === `${prefix}/issues`) {
        const num = ++nextNum;
        const nowIso = new Date(baseTs + 300_000 + num * 1000).toISOString();
        const created = {
          number: num,
          state: 'open',
          title: String(bodyJson?.title || `Issue #${num}`),
          body: String(bodyJson?.body || ''),
          user: { login: 'real_creator', avatar_url: 'https://avatars.githubusercontent.com/u/5001?v=4' },
          author_association: 'CONTRIBUTOR',
          labels: [],
          comments: 0,
          reactions: { total_count: 0 },
          created_at: nowIso,
          updated_at: nowIso,
          html_url: `https://github.com/${COMMUNITY_REPO_FULL}/issues/${num}`
        };
        if (!state.hideCreatedFromFullIndex) {
          baseThreads.unshift(created);
        }
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(created));
        return;
      }

      if (req.method === 'POST' && parsed.pathname === `${prefix}/pulls`) {
        const num = ++nextNum;
        const nowIso = new Date(baseTs + 400_000 + num * 1000).toISOString();
        const headStr = String(bodyJson?.head || 'real_creator:feat/fix');
        const baseStr = String(bodyJson?.base || 'main');
        const createdPr = {
          number: num,
          state: 'open',
          draft: false,
          merged: false,
          merged_at: null,
          title: String(bodyJson?.title || `PR #${num}`),
          body: String(bodyJson?.body || ''),
          user: { login: 'real_creator', avatar_url: 'https://avatars.githubusercontent.com/u/5001?v=4' },
          author_association: 'CONTRIBUTOR',
          labels: [],
          comments: 0,
          reactions: { total_count: 0 },
          created_at: nowIso,
          updated_at: nowIso,
          head: { label: headStr, ref: headStr.split(':')[1] || headStr },
          base: { ref: baseStr },
          additions: 18,
          deletions: 2,
          changed_files: 1,
          html_url: `https://github.com/${COMMUNITY_REPO_FULL}/pull/${num}`
        };
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(createdPr));
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Not Found' }));
    });
  });

  return { server, requests, state, baseTs };
}

test('场景 3：后端写穿内存/磁盘快照 + 60s since 回退窗口（REST API 与 gh-cli 双通道全覆盖）', async (t) => {
  clearCommunityLoungeFeedCache();
  clearCommunitySubmitCapabilityCache();

  const mock = createStaleIndexMockGithubServer();
  await new Promise((resolve) => mock.server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => mock.server.close(resolve)));

  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-v116-write-through-'));
  t.after(() => fs.rmSync(stateDir, { recursive: true, force: true }));

  const apiBaseUrl = `http://127.0.0.1:${mock.server.address().port}`;
  const token = 'gho_writeThroughVerifyToken123456';
  const baseOpts = {
    apiBaseUrl,
    stateDir,
    useProxy: false,
    disableOAuthFileStore: true,
    skipGhAuthLookup: true,
    ghAvailable: false,
    ghRunner: async () => ({ ok: false, code: 1, stdout: '', stderr: 'no gh' })
  };

  // 3.1 验证 computeSafeSinceIso 精确回退 60 秒（60_000 ms）
  const sampleMaxMs = Date.UTC(2026, 11, 23, 12, 0, 0);
  const sinceIso = computeSafeSinceIso(new Map([[495, { updatedMs: sampleMaxMs }]]), sampleMaxMs);
  assert.equal(Date.parse(sinceIso), sampleMaxMs - 60_000, 'computeSafeSinceIso 必须固定回退 60 秒防止时钟偏移与传播延迟漏单');

  // 3.2 先建立全量快照基线（落盘到 stateDir）
  const warmRes = await fetchCommunityLoungeFeed({ mode: 'index', force: true }, { ...baseOpts, nowMs: 1_000_000 });
  assert.equal(warmRes.ok, true);
  assert.equal(warmRes.threads.length, 2);

  // 3.3 通过 REST API 创建 Issue，紧接着强刷 index（远端 ?since= 返回空数组 []）
  const issueRes = await submitCommunityIssue(
    {
      category: 'bug',
      title: 'REST API 写穿验证议题',
      body: '验证提交成功后立刻同步不丢失。',
      includeEnv: true,
      runtimeMeta: { version: '1.1.6', runtimeMode: 'desktop', platform: 'win32' },
      githubToken: token
    },
    { ...baseOpts, nowMs: 1_001_000 }
  );
  assert.equal(issueRes.ok, true);
  assert.equal(issueRes.channel, 'github-api');
  assert.equal(issueRes.author, 'real_creator');
  assert.ok(issueRes.body.includes('验证提交成功后立刻同步不丢失。'), '返回必须包含完整 finalBody');
  assert.ok(issueRes.body.includes('v1.1.6 | desktop | Windows'), '返回 finalBody 必须包含脱敏环境签名');
  assert.ok(issueRes.thread && issueRes.thread.number === issueRes.number, '返回必须包含归一化 thread 对象');
  assert.equal(issueRes.thread.author, 'real_creator');

  const feedAfterIssue = await fetchCommunityLoungeFeed({ mode: 'index', force: true }, { ...baseOpts, nowMs: 1_002_000 });
  assert.equal(feedAfterIssue.ok, true);
  assert.equal(feedAfterIssue.syncMode, 'incremental');
  assert.ok(
    feedAfterIssue.threads.some((item) => item.number === issueRes.number && item.body.includes('验证提交成功后立刻同步不丢失。')),
    '远端 incremental ?since= 返回 [] 时，后端必须凭借写穿快照 100% 返回刚创建的 Issue'
  );

  // 3.4 通过 REST API 创建 PR，紧接着强刷 index（远端 ?since= 返回空数组 []）
  const prRes = await submitCommunityPr(
    {
      head: 'real_creator:fix/v116-race',
      base: 'main',
      title: 'fix(community): prevent created thread flicker',
      body: 'Write through created PR into snapshot.',
      appendChecklist: true,
      githubToken: token
    },
    { ...baseOpts, nowMs: 1_003_000 }
  );
  assert.equal(prRes.ok, true);
  assert.equal(prRes.channel, 'github-api');
  assert.equal(prRes.author, 'real_creator');
  assert.ok(prRes.body.includes('- [x]'), 'PR 返回 finalBody 必须含验收任务清单');
  assert.equal(prRes.thread.kind, 'pr');
  assert.equal(prRes.thread.headLabel, 'real_creator:fix/v116-race');
  assert.equal(prRes.thread.baseRef, 'main');

  const feedAfterPr = await fetchCommunityLoungeFeed({ mode: 'index', force: true }, { ...baseOpts, nowMs: 1_004_000 });
  assert.equal(feedAfterPr.ok, true);
  assert.ok(
    feedAfterPr.threads.some((item) => item.number === prRes.number && item.kind === 'pr' && item.headLabel === 'real_creator:fix/v116-race'),
    '远端 incremental ?since= 返回 [] 时，后端必须凭借写穿快照 100% 返回刚创建的 PR'
  );

  // 3.5 验证磁盘持久化快照同步写入，即使清空内存缓存模拟重启也能立即读回新创建的 Issue 与 PR
  const diskFile = path.join(stateDir, COMMUNITY_HUB_THREADS_CACHE_FILENAME);
  assert.equal(fs.existsSync(diskFile), true, '磁盘快照文件必须已更新');
  const diskData = JSON.parse(fs.readFileSync(diskFile, 'utf8'));
  assert.ok(diskData.threads.some((item) => item.number === issueRes.number), '磁盘快照必须持久化刚创建的 Issue');
  assert.ok(diskData.threads.some((item) => item.number === prRes.number && item.kind === 'pr'), '磁盘快照必须持久化刚创建的 PR');

  clearCommunityLoungeFeedCache();
  const feedAfterRestart = await fetchCommunityLoungeFeed({ mode: 'index', force: true }, { ...baseOpts, nowMs: 1_005_000 });
  assert.ok(feedAfterRestart.threads.some((item) => item.number === issueRes.number), '清内存后从磁盘加载基线仍必须保留刚创建的 Issue');
  assert.ok(feedAfterRestart.threads.some((item) => item.number === prRes.number), '清内存后从磁盘加载基线仍必须保留刚创建的 PR');

  // 3.6 通过 gh-cli 通道创建 Issue 与 PR，同样验证写穿快照与返回归一化 thread/author/body
  const ghOpts = {
    ...baseOpts,
    ghAvailable: true,
    ghRunner: async (args) => {
      if (args[0] === 'api' && args[1] === 'user') {
        return { ok: true, code: 0, stdout: `${COMMUNITY_REPO_OWNER}\n`, stderr: '' };
      }
      if (args[0] === 'issue' && args[1] === 'create') {
        return { ok: true, code: 0, stdout: `https://github.com/${COMMUNITY_REPO_FULL}/issues/611\n`, stderr: '' };
      }
      if (args[0] === 'pr' && args[1] === 'create') {
        return { ok: true, code: 0, stdout: `https://github.com/${COMMUNITY_REPO_FULL}/pull/612\n`, stderr: '' };
      }
      return { ok: false, code: 1, stdout: '', stderr: 'unexpected' };
    }
  };

  const ghIssueRes = await submitCommunityIssue(
    { category: 'discussion', title: 'GH CLI 写穿新帖', body: '', includeEnv: false, minimalTitleOnly: true },
    { ...ghOpts, nowMs: 1_006_000 }
  );
  assert.equal(ghIssueRes.ok, true);
  assert.equal(ghIssueRes.channel, 'gh-cli');
  assert.equal(ghIssueRes.author, COMMUNITY_REPO_OWNER);
  assert.equal(ghIssueRes.thread.authorAssociation, 'OWNER');
  assert.equal(ghIssueRes.thread.number, 611);

  const ghPrRes = await submitCommunityPr(
    { head: 'elviscjn-cjn:feat/gh-cli-pr', base: 'main', title: 'feat: gh cli write-through pr', body: 'Created via gh CLI.' },
    { ...ghOpts, nowMs: 1_007_000 }
  );
  assert.equal(ghPrRes.ok, true);
  assert.equal(ghPrRes.channel, 'gh-cli');
  assert.equal(ghPrRes.author, COMMUNITY_REPO_OWNER);
  assert.equal(ghPrRes.thread.kind, 'pr');
  assert.equal(ghPrRes.thread.number, 612);
  assert.equal(ghPrRes.thread.headLabel, 'elviscjn-cjn:feat/gh-cli-pr');

  const feedAfterGh = await fetchCommunityLoungeFeed({ mode: 'index', force: true }, { ...baseOpts, nowMs: 1_008_000 });
  assert.ok(feedAfterGh.threads.some((item) => item.number === 611), 'gh-cli 创建的 Issue 必须写穿快照立即可见');
  assert.ok(feedAfterGh.threads.some((item) => item.number === 612 && item.kind === 'pr'), 'gh-cli 创建的 PR 必须写穿快照立即可见');

  // 3.7 即使显式 fullReload: true 且远端全量列表仍未索引，3 分钟保活池也要确保不丢单
  const fullReloadFeed = await fetchCommunityLoungeFeed({ mode: 'index', force: true, fullReload: true }, { ...baseOpts, nowMs: 1_009_000 });
  assert.equal(fullReloadFeed.syncMode, 'full');
  assert.ok(fullReloadFeed.threads.some((item) => item.number === 611), 'fullReload 命中延迟列表时保活池必须兜住刚创建的 Issue');
  assert.ok(fullReloadFeed.threads.some((item) => item.number === 612), 'fullReload 命中延迟列表时保活池必须兜住刚创建的 PR');
});

test('场景 1 & 2（真 Chromium E2E）：创建 Issue（极速直创 + 完整表单）与 PR 命中远端索引延迟不闪现消失、不踢回 #161、自动放行筛选并自动聚焦回复框直接开聊', async (t) => {
  const browser = findBrowserExecutable();
  if (!browser) {
    t.skip('未找到可用 Chromium/Edge 浏览器');
    return;
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-v116-create-pin-e2e-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const i18nBundleFile = path.join(tmp, 'i18n-bundle.js');
  fs.writeFileSync(i18nBundleFile, buildI18nBundleScript(), 'utf8');

  const htmlFile = path.join(tmp, 'create-optimistic-pin.html');
  fs.writeFileSync(htmlFile, `<!doctype html>
<html lang="zh-CN" data-theme="dark">
<head>
<meta charset="utf-8" />
<style>
  html, body {
    margin: 0; padding: 0; width: 1280px; height: 820px; overflow: hidden;
    font-family: "Segoe UI", system-ui, sans-serif;
    background: #14161c; color: #f4f4f5;
  }
  .agy-shell { display: flex; flex-direction: column; width: 100vw; height: 100vh; }
  .titlebar { height: 36px; flex-shrink: 0; }
  .workspace-row { display: flex; flex: 1 1 auto; min-height: 0; }
  aside#host-left-sidebar { width: 300px; flex-shrink: 0; }
  .agy-sheet { flex: 1 1 auto; min-width: 0; }
</style>
</head>
<body data-theme="dark">
  <div class="agy-shell">
    <div class="titlebar" data-testid="title-menu-bar"></div>
    <div class="workspace-row">
      <aside id="host-left-sidebar" data-testid="left-sidebar">
        <div id="nav-items" data-testid="sidebar-navigation-items">
          <div><button type="button" data-testid="automations-button">自动化</button></div>
          <div><button type="button" data-testid="plugins-button">插件</button></div>
        </div>
      </aside>
      <main class="agy-sheet" data-testid="conversation-view"></main>
    </div>
  </div>
  <script src="${pathToFileURL(i18nBundleFile).href}"></script>
  <script src="${pathToFileURL(path.join(ROOT, 'src', 'renderer', 'community-lounge.js')).href}"></script>
  <script>
    (async () => {
      const assert = (ok, msg) => { if (!ok) throw new Error(msg); };
      const waitUntil = async (fn, ms = 8000) => {
        const end = Date.now() + ms;
        while (Date.now() < end) {
          if (fn()) return;
          await new Promise((r) => setTimeout(r, 15));
        }
        throw new Error('waitUntil timeout');
      };

      const nowMs = Date.now();
      // 模拟 GitHub 列表索引存在 5 秒以上读写分离延迟：staleRemoteThreads 永远不含刚刚创建的 #701/#702/#703
      const staleRemoteThreads = [
        {
          number: 161, kind: 'issue', state: 'open', rawState: 'open', isPinned: true,
          title: 'Pinned General Hub #161',
          body: 'Welcome to #161.',
          author: 'elviscjn-cjn', authorAssociation: 'OWNER', labels: [],
          commentsCount: 1, reactions: { '+1': 3 }, reactionsCount: 3,
          createdMs: nowMs - 86400_000, updatedMs: nowMs - 30_000,
          htmlUrl: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/161'
        },
        {
          number: 495, kind: 'issue', state: 'open', rawState: 'open', isPinned: false,
          title: '[Bug] Existing issue #495',
          body: 'Existing issue body.',
          author: 'alice', authorAssociation: 'NONE', labels: [],
          commentsCount: 0, reactions: { '+1': 0 }, reactionsCount: 0,
          createdMs: nowMs - 7200_000, updatedMs: nowMs - 60_000,
          htmlUrl: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/495'
        },
        {
          number: 496, kind: 'pr', state: 'closed', rawState: 'closed', merged: true, isPinned: false,
          title: 'fix: merged pr #496',
          body: 'Merged PR.',
          author: 'leon', authorAssociation: 'CONTRIBUTOR', labels: [],
          commentsCount: 0, reactions: { '+1': 2 }, reactionsCount: 2,
          createdMs: nowMs - 3600_000, updatedMs: nowMs - 120_000,
          htmlUrl: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/496',
          headLabel: 'leon:fix/495', baseRef: 'main'
        }
      ];

      let nextNum = 700;
      const createdRecords = new Map();
      const commentsByNum = new Map([[161, [{
        id: 'gh-16101', commentId: 16101, threadNumber: 161, floor: 1,
        author: 'elviscjn-cjn', createdMs: nowMs - 30_000, body: 'Hello #161',
        htmlUrl: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/161#issuecomment-16101',
        reactions: { '+1': 0 }, reactionsCount: 0
      }]]]);
      const transportCalls = [];

      window.__AGContextMeterHostTransport = {
        capabilities: { communitySubmit: true, openExternal: true },
        invoke: async (route, body = {}) => {
          transportCalls.push({ route, body });

          if (route === '/community-lounge-feed') {
            if (body.mode === 'index') {
              // 故意返回落后列表（不含刚创建的 #701/#702/#703）以复现用户原发闪现消失 Bug！
              return {
                ok: true,
                mode: 'index',
                syncedAt: Date.now(),
                authReady: true,
                authLogin: 'elviscjn-cjn',
                openIssuesCount: 2,
                openPrsCount: 0,
                threads: staleRemoteThreads.map((x) => ({ ...x })),
                recentComments: []
              };
            }
            if (body.mode === 'thread') {
              const num = Number(body.number);
              const th = createdRecords.get(num) || staleRemoteThreads.find((x) => x.number === num) || staleRemoteThreads[0];
              const cmts = commentsByNum.get(num) || [];
              return {
                ok: true,
                mode: 'thread',
                number: num,
                syncedAt: Date.now(),
                authReady: true,
                authLogin: 'elviscjn-cjn',
                totalComments: cmts.length,
                thread: { ...th, commentsCount: cmts.length },
                comments: cmts.slice()
              };
            }
          }

          if (route === '/community-submit-issue') {
            const num = ++nextNum;
            const finalTitle = body.category === 'bug' ? ('[Bug] ' + body.title) : body.title;
            const finalBody = body.body
              ? (body.body + (body.includeEnv ? '\\n\\n_Environment: v1.1.6 | desktop | Windows_' : ''))
              : '';
            const now = Date.now();
            const thread = {
              number: num,
              kind: 'issue',
              state: 'open',
              rawState: 'open',
              title: finalTitle,
              body: finalBody,
              author: 'elviscjn-cjn',
              authorAssociation: 'OWNER',
              labels: [],
              commentsCount: 0,
              reactionsCount: 0,
              createdMs: now,
              updatedMs: now,
              htmlUrl: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/' + num,
              isPinned: false
            };
            createdRecords.set(num, thread);
            commentsByNum.set(num, []);
            return {
              ok: true,
              number: num,
              issueNumber: num,
              url: thread.htmlUrl,
              issueUrl: thread.htmlUrl,
              title: finalTitle,
              finalTitle,
              author: 'elviscjn-cjn',
              body: finalBody,
              thread
            };
          }

          if (route === '/community-submit-pr') {
            const num = ++nextNum;
            const finalBody = String(body.body || '') + '\\n\\n- [x] Verified tests';
            const now = Date.now();
            const thread = {
              number: num,
              kind: 'pr',
              state: 'open',
              rawState: 'open',
              draft: false,
              merged: false,
              title: body.title,
              body: finalBody,
              author: 'elviscjn-cjn',
              authorAssociation: 'OWNER',
              labels: [],
              commentsCount: 0,
              reactionsCount: 0,
              createdMs: now,
              updatedMs: now,
              headLabel: body.head,
              baseRef: body.base || 'main',
              htmlUrl: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/' + num,
              isPinned: false
            };
            createdRecords.set(num, thread);
            commentsByNum.set(num, []);
            return {
              ok: true,
              number: num,
              prNumber: num,
              url: thread.htmlUrl,
              prUrl: thread.htmlUrl,
              title: body.title,
              finalTitle: body.title,
              author: 'elviscjn-cjn',
              body: finalBody,
              thread
            };
          }

          if (route === '/community-lounge-comment') {
            const num = Number(body.number || 161);
            const list = commentsByNum.get(num) || [];
            const cid = 980000 + transportCalls.length;
            const c = {
              id: 'gh-' + cid,
              commentId: cid,
              threadNumber: num,
              floor: list.length + 1,
              author: 'elviscjn-cjn',
              authorAssociation: 'OWNER',
              createdMs: Date.now(),
              body: body.body,
              htmlUrl: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/' + num + '#issuecomment-' + cid,
              reactions: { '+1': 0 },
              reactionsCount: 0
            };
            list.push(c);
            commentsByNum.set(num, list);
            return { ok: true, number: num, comment: c };
          }

          return { ok: true };
        }
      };

      const ctrl = AGCommunityLounge.createCommunityLoungeController({
        document,
        window,
        lang: 'zh-CN',
        version: '1.1.6',
        postCreateSyncDelayMs: 120,
        t: (k, vars, l) => window.__TEST_I18N__.tForLang(l || 'zh-CN', k, vars)
      });
      ctrl.syncMount('zh-CN');
      ctrl.openFullPage();

      const page = document.getElementById('ag-community-lounge-page');
      await waitUntil(() => page.querySelectorAll('.ag-cl-thread-card').length === 3);

      // === 场景 1A：左栏极速仅标题直创 Issue（即使当时处于 PR 筛选且带不匹配搜索词 + 远端随后返回落后索引） ===
      page.querySelector('[data-filter-tab="prs"]').click();
      const searchInput = page.querySelector('[data-action="search-threads"]');
      searchInput.value = 'no-such-thread-xyz';
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));
      assert(page.querySelectorAll('.ag-cl-thread-card').length === 0, '筛选前无匹配卡片');

      const quickInput = page.querySelector('[data-action="quick-new-topic-input"]');
      quickInput.value = '极速开帖后绝不消失直进开聊';
      quickInput.dispatchEvent(new Event('input', { bubbles: true }));
      quickInput.focus();
      page.querySelector('[data-ag-quick-topic-bar="true"]').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

      await waitUntil(() => ctrl.getState().activeThreadNumber === 701);
      await new Promise((r) => setTimeout(r, 20));

      assert(ctrl.getState().filterTab === 'all', '创建 Issue 后必须从 prs 自动切回 all');
      assert(searchInput.value === '', '创建 Issue 后搜索框 DOM value 必须清空');
      assert(ctrl.getState().rightMode === 'thread', '创建 Issue 后右侧必须直进 thread 对话视图');
      assert(page.querySelector('.ag-cl-thread-card[data-thread-number="701"].is-selected'), '左侧必须显示并高亮选中 #701');
      const replyBox701 = page.querySelector('textarea[data-composer-thread="701"]');
      assert(replyBox701 && document.activeElement === replyBox701, '创建 Issue 后右侧回复输入框必须自动获得焦点');

      // 紧接着手动强制触发落后远端索引同步（模拟 GitHub 5 秒索引延迟返回不含 #701 的旧列表）
      await ctrl.syncHubIndex({ force: true });
      // 等待 2.5s(测试缩短为 120ms) 后台定时同步触发一次落后远端索引
      await new Promise((r) => setTimeout(r, 180));

      assert(ctrl.getState().activeThreadNumber === 701, '落后远端索引返回后绝不可踢回 #161，必须锁定在 #701');
      assert(ctrl.getState().openIssuesCount === 3, '合并保活池后 openIssuesCount 必须精确为 3');
      assert(Boolean(page.querySelector('.ag-cl-thread-card[data-thread-number="701"].is-selected')), '落后远端索引返回后左侧 #701 必须始终存在且保持选中');

      // 直接在已自动聚焦的回复输入框发送第一条跟帖评论！
      replyBox701.value = '直接在新帖 #701 对话框发送第一条消息！';
      replyBox701.dispatchEvent(new Event('input', { bubbles: true }));
      replyBox701.closest('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await waitUntil(() => page.textContent.includes('直接在新帖 #701 对话框发送第一条消息！'));

      // 发完首条评论后再撞一次落后远端同步：新帖与评论数必须全部保活不回退
      await ctrl.syncHubIndex({ force: true });
      assert(ctrl.getState().activeThreadNumber === 701, '发评论后再次同步仍锁定 #701');
      const card701CommentCount = page.querySelector('.ag-cl-thread-card[data-thread-number="701"] .ag-cl-comment-count');
      assert(card701CommentCount && card701CommentCount.textContent.trim() === '1', '发首条评论后落后同步不可把评论数闪回 0');

      // === 场景 1B：右侧完整表单创建 Issue（带正文与环境签名） ===
      page.querySelector('[data-action="open-new-issue-drawer"]').click();
      await waitUntil(() => page.querySelector('[data-field="issue-title"]'));
      const titleField = page.querySelector('[data-field="issue-title"]');
      const bodyField = page.querySelector('[data-field="issue-body"]');
      titleField.value = '完整表单创建不闪退验证';
      titleField.dispatchEvent(new Event('input', { bubbles: true }));
      bodyField.value = '正文应当立即出现在主楼 OP Card 里。';
      bodyField.dispatchEvent(new Event('input', { bubbles: true }));
      page.querySelector('[data-action="submit-new-issue"]').click();

      await waitUntil(() => ctrl.getState().activeThreadNumber === 702);
      await new Promise((r) => setTimeout(r, 20));
      assert(page.textContent.includes('正文应当立即出现在主楼 OP Card 里。'), '后端返回的 finalBody 必须立即展示在主楼');
      assert(page.textContent.includes('v1.1.6 | desktop | Windows'), '后端返回的脱敏环境签名必须立即可见');
      const replyBox702 = page.querySelector('textarea[data-composer-thread="702"]');
      assert(replyBox702 && document.activeElement === replyBox702, '完整表单创建 Issue 后必须自动聚焦 #702 回复输入框');
      await ctrl.syncHubIndex({ force: true });
      assert(ctrl.getState().activeThreadNumber === 702 && Boolean(page.querySelector('[data-thread-number="702"].is-selected')), '#702 命中落后远端索引绝不消失');

      // === 场景 2：在 issues / closed 筛选 Tab 下提交 PR -> 自动放行筛选、左侧保活、右侧直进 PR 对话框并聚焦回复框 ===
      page.querySelector('[data-filter-tab="closed"]').click();
      searchInput.value = 'filter-out-pr';
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));

      page.querySelector('[data-action="open-new-pr-drawer"]').click();
      await waitUntil(() => page.querySelector('[data-field="pr-head"]'));
      const headInput = page.querySelector('[data-field="pr-head"]');
      const prTitleInput = page.querySelector('[data-field="pr-title"]');
      const prBodyInput = page.querySelector('[data-field="pr-body"]');
      headInput.value = 'elviscjn-cjn:fix/community-pin';
      headInput.dispatchEvent(new Event('input', { bubbles: true }));
      prTitleInput.value = 'fix(community): keep created PR pinned in dialog';
      prTitleInput.dispatchEvent(new Event('input', { bubbles: true }));
      prBodyInput.value = 'Ensure newly created PR stays visible and focused.';
      prBodyInput.dispatchEvent(new Event('input', { bubbles: true }));
      page.querySelector('[data-action="submit-new-pr"]').click();

      await waitUntil(() => ctrl.getState().activeThreadNumber === 703);
      await new Promise((r) => setTimeout(r, 20));
      assert(ctrl.getState().filterTab === 'all', '在 closed 筛选 Tab 下创建 PR 必须自动切回 all');
      assert(searchInput.value === '', '创建 PR 后搜索框 DOM value 必须清空');
      assert(ctrl.getState().rightMode === 'thread', '创建 PR 后必须直接切回 thread 对话视图');
      assert(page.querySelector('.ag-cl-thread-card[data-thread-number="703"].is-selected'), '左侧必须展示并高亮选中新 PR #703');
      const replyBox703 = page.querySelector('textarea[data-composer-thread="703"]');
      assert(replyBox703 && document.activeElement === replyBox703, '创建 PR 后必须自动聚焦 #703 回复输入框');

      // 连续触发落后远端索引同步
      await ctrl.syncHubIndex({ force: true });
      await new Promise((r) => setTimeout(r, 180));
      assert(ctrl.getState().activeThreadNumber === 703, '落后远端索引返回后 PR #703 绝不被踢回 #161');
      assert(ctrl.getState().openPrsCount === 1, '合并保活池后 openPrsCount 必须精确为 1');
      assert(Boolean(page.querySelector('.ag-cl-thread-card[data-thread-number="703"].is-selected')), '落后远端索引返回后左侧 PR #703 必须始终存在');
      assert(Boolean(page.querySelector('.ag-cl-thread-card[data-thread-number="701"]')), '先前创建的 Issue #701 在 3 分钟内也必须继续保留');
      assert(Boolean(page.querySelector('.ag-cl-thread-card[data-thread-number="702"]')), '先前创建的 Issue #702 在 3 分钟内也必须继续保留');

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
    '--host-resolver-rules=MAP avatars.githubusercontent.com 127.0.0.1, MAP github.com 127.0.0.1',
    '--window-size=1280,820',
    '--user-data-dir=' + path.join(tmp, 'prof'),
    '--virtual-time-budget=20000',
    '--dump-dom',
    pathToFileURL(htmlFile).href
  ], { encoding: 'utf8', timeout: 45000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 });

  const bodyMatch = dom.match(/<body[^>]*>([\s\S]*?)<\/body>/);
  const body = bodyMatch ? bodyMatch[1].trim() : dom.slice(-400);
  assert.equal(body, 'PASS', `创建 Issue/PR 保活聚焦 E2E 失败: ${body}`);
});
