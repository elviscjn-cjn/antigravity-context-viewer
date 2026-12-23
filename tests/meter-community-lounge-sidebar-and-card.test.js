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
 * 本地全仓库 GitHub Issues & PRs Mock REST 服务：
 * 覆盖 #161(置顶讨论)、#463(Open Issue)、#471(Closed Issue)、#454(Open PR)、#478(Draft PR)、#473(Merged PR)、
 * 跨帖最新评论流、单帖主楼与多页评论、新建 Issue、新建 PR 及任意 Issue/PR 直发跟帖评论。
 */
function createMockGithubHubServer() {
  const now = Date.now();
  const repoPath = '/repos/elviscjn-cjn/antigravity-context-viewer';

  const issues = [
    {
      number: 161,
      state: 'open',
      title: 'Community General Lounge & Feedback Hub',
      body: 'Welcome to the pinned general discussion hall for Antigravity Context Viewer.\nFeel free to share observations or open a dedicated Issue topic directly in the plugin.',
      user: { login: 'elviscjn-cjn', avatar_url: 'https://avatars.githubusercontent.com/u/1001?v=4' },
      author_association: 'OWNER',
      labels: [{ name: 'discussion', color: '5f8de8' }],
      comments: 2,
      reactions: { total_count: 14 },
      created_at: new Date(now - 20 * 86400_000).toISOString(),
      updated_at: new Date(now - 90 * 60_000).toISOString(),
      html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/161'
    },
    {
      number: 463,
      state: 'open',
      title: '[Feature] Support reading anchor lock on long agent sessions',
      body: 'Long thread line 1: When switching tabs after 20 tool calls, scroll position jumps back.\nLine 2: Please add a reading anchor lock.\nLine 3: Additional reproduction context and viewport measurements.\nLine 4: Tested across Windows 11 and macOS.\nLine 5: Expected viewport stays locked on user scroll position.\nLine 6: Extra details to verify long OP body auto-collapse toggle behavior in UI.',
      user: { login: 'real_dev_463', avatar_url: 'https://avatars.githubusercontent.com/u/1463?v=4' },
      author_association: 'NONE',
      labels: [{ name: 'enhancement', color: '34d399' }, { name: 'ux', color: 'f59e0b' }],
      comments: 2,
      reactions: { total_count: 9 },
      created_at: new Date(now - 3 * 86400_000).toISOString(),
      updated_at: new Date(now - 12 * 60_000).toISOString(),
      html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/463'
    },
    {
      number: 471,
      state: 'closed',
      title: '[Bug] Instant sidebar theme switch without transition lag',
      body: 'Fixed sidebar theme lag by removing delayed CSS transition on nav items.',
      user: { login: 'theme_hunter', avatar_url: 'https://avatars.githubusercontent.com/u/1471?v=4' },
      author_association: 'CONTRIBUTOR',
      labels: [{ name: 'bug', color: 'f43f5e' }],
      comments: 1,
      reactions: { total_count: 5 },
      created_at: new Date(now - 4 * 86400_000).toISOString(),
      updated_at: new Date(now - 45 * 60_000).toISOString(),
      html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/471'
    },
    {
      number: 454,
      state: 'open',
      title: 'feat(quota): expose 5H retry breakdown tooltip',
      body: 'Adds per-retry breakdown inside 5H quota tooltip without polling overhead.',
      user: { login: 'quota_contrib', avatar_url: 'https://avatars.githubusercontent.com/u/1454?v=4' },
      author_association: 'CONTRIBUTOR',
      labels: [{ name: 'quota', color: 'f59e0b' }],
      comments: 1,
      reactions: { total_count: 6 },
      created_at: new Date(now - 2 * 86400_000).toISOString(),
      updated_at: new Date(now - 18 * 60_000).toISOString(),
      html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/454',
      pull_request: { url: `http://mock${repoPath}/pulls/454` }
    },
    {
      number: 478,
      state: 'open',
      draft: true,
      title: 'wip(export): streaming markdown transcript exporter',
      body: 'Work in progress streaming exporter for ultra-long sessions.',
      user: { login: 'draft_author', avatar_url: 'https://avatars.githubusercontent.com/u/1478?v=4' },
      author_association: 'NONE',
      labels: [{ name: 'wip', color: '8a92a6' }],
      comments: 0,
      reactions: { total_count: 2 },
      created_at: new Date(now - 1 * 86400_000).toISOString(),
      updated_at: new Date(now - 25 * 60_000).toISOString(),
      html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/478',
      pull_request: { url: `http://mock${repoPath}/pulls/478` }
    },
    {
      number: 473,
      state: 'closed',
      title: 'perf(floating-card): 500Hz GPU translate3d drag compositor',
      body: 'Switches floating card drag to rAF + translate3d with zero layout reflow.',
      user: { login: 'elviscjn-cjn', avatar_url: 'https://avatars.githubusercontent.com/u/1001?v=4' },
      author_association: 'OWNER',
      labels: [{ name: 'performance', color: '9d86e8' }],
      comments: 2,
      reactions: { total_count: 11 },
      created_at: new Date(now - 2 * 86400_000).toISOString(),
      updated_at: new Date(now - 6 * 60_000).toISOString(),
      html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/473',
      pull_request: { url: `http://mock${repoPath}/pulls/473`, merged_at: new Date(now - 6 * 60_000).toISOString() }
    }
  ];

  const pullsMap = new Map([
    [454, {
      number: 454,
      state: 'open',
      draft: false,
      merged: false,
      merged_at: null,
      head: { label: 'quota_contrib:feat/5h-tooltip', ref: 'feat/5h-tooltip' },
      base: { ref: 'main' },
      additions: 142,
      deletions: 19,
      changed_files: 4
    }],
    [478, {
      number: 478,
      state: 'open',
      draft: true,
      merged: false,
      merged_at: null,
      head: { label: 'draft_author:wip/stream-export', ref: 'wip/stream-export' },
      base: { ref: 'main' },
      additions: 63,
      deletions: 5,
      changed_files: 2
    }],
    [473, {
      number: 473,
      state: 'closed',
      draft: false,
      merged: true,
      merged_at: new Date(now - 6 * 60_000).toISOString(),
      head: { label: 'elviscjn-cjn:perf/gpu-drag', ref: 'perf/gpu-drag' },
      base: { ref: 'main' },
      additions: 84,
      deletions: 12,
      changed_files: 3
    }]
  ]);

  let nextCommentId = 910100;
  let nextThreadNumber = 480;
  let versionSeq = 1;

  const commentsByThread = new Map([
    [161, [
      {
        id: 910001,
        threadNumber: 161,
        user: { login: 'elviscjn-cjn', avatar_url: 'https://avatars.githubusercontent.com/u/1001?v=4' },
        author_association: 'OWNER',
        created_at: new Date(now - 120 * 60_000).toISOString(),
        body: 'Welcome! Open any new Issue to start a dedicated channel directly inside Antigravity.',
        html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/161#issuecomment-910001',
        issue_url: `https://api.github.com${repoPath}/issues/161`,
        reactions: { total_count: 8 }
      },
      {
        id: 910002,
        threadNumber: 161,
        user: { login: 'real_dev_112', avatar_url: 'https://avatars.githubusercontent.com/u/1112?v=4' },
        author_association: 'NONE',
        created_at: new Date(now - 35 * 60_000).toISOString(),
        body: 'General lounge #161 ping verified in real time.',
        html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/161#issuecomment-910002',
        issue_url: `https://api.github.com${repoPath}/issues/161`,
        reactions: { total_count: 3 }
      }
    ]],
    [463, [
      {
        id: 910011,
        threadNumber: 463,
        user: { login: 'scroll_tester', avatar_url: 'https://avatars.githubusercontent.com/u/1464?v=4' },
        author_association: 'NONE',
        created_at: new Date(now - 24 * 60_000).toISOString(),
        body: 'Reproduced #463 on 240Hz display, anchor lock would help a lot.',
        html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/463#issuecomment-910011',
        issue_url: `https://api.github.com${repoPath}/issues/463`,
        reactions: { total_count: 4 }
      },
      {
        id: 910012,
        threadNumber: 463,
        user: { login: 'elviscjn-cjn', avatar_url: 'https://avatars.githubusercontent.com/u/1001?v=4' },
        author_association: 'OWNER',
        created_at: new Date(now - 10 * 60_000).toISOString(),
        body: 'Tracking #463 for the next wave.',
        html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/463#issuecomment-910012',
        issue_url: `https://api.github.com${repoPath}/issues/463`,
        reactions: { total_count: 6 }
      }
    ]],
    [471, [
      {
        id: 910021,
        threadNumber: 471,
        user: { login: 'theme_hunter', avatar_url: 'https://avatars.githubusercontent.com/u/1471?v=4' },
        author_association: 'CONTRIBUTOR',
        created_at: new Date(now - 45 * 60_000).toISOString(),
        body: 'Confirmed instant light/dark transition in latest build.',
        html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/471#issuecomment-910021',
        issue_url: `https://api.github.com${repoPath}/issues/471`,
        reactions: { total_count: 2 }
      }
    ]],
    [454, [
      {
        id: 910031,
        threadNumber: 454,
        user: { login: 'elviscjn-cjn', avatar_url: 'https://avatars.githubusercontent.com/u/1001?v=4' },
        author_association: 'OWNER',
        created_at: new Date(now - 18 * 60_000).toISOString(),
        body: 'Nice breakdown in PR #454, let us verify compact mode alignment.',
        html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/454#issuecomment-910031',
        issue_url: `https://api.github.com${repoPath}/issues/454`,
        reactions: { total_count: 3 }
      }
    ]],
    [473, [
      {
        id: 910041,
        threadNumber: 473,
        user: { login: 'perf_reviewer', avatar_url: 'https://avatars.githubusercontent.com/u/1473?v=4' },
        author_association: 'CONTRIBUTOR',
        created_at: new Date(now - 8 * 60_000).toISOString(),
        body: 'Zero reflow verified on 500Hz monitor in PR #473!',
        html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/473#issuecomment-910041',
        issue_url: `https://api.github.com${repoPath}/issues/473`,
        reactions: { total_count: 5 }
      },
      {
        id: 910042,
        threadNumber: 473,
        user: { login: 'elviscjn-cjn', avatar_url: 'https://avatars.githubusercontent.com/u/1001?v=4' },
        author_association: 'OWNER',
        created_at: new Date(now - 5 * 60_000).toISOString(),
        body: 'Merged PR #473 to main.',
        html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/473#issuecomment-910042',
        issue_url: `https://api.github.com${repoPath}/issues/473`,
        reactions: { total_count: 7 }
      }
    ]]
  ]);

  const requests = [];

  const getAllRecentComments = () => {
    const all = [];
    for (const arr of commentsByThread.values()) all.push(...arr);
    return all.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  };

  const server = http.createServer((req, res) => {
    const parsed = new URL(req.url || '/', 'http://127.0.0.1');
    const rec = {
      method: req.method,
      path: parsed.pathname,
      search: parsed.search,
      ifNoneMatch: req.headers['if-none-match'] || ''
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

    if (req.method === 'GET' && parsed.pathname === `${repoPath}/issues`) {
      const etag = `W/"issues-index-v${versionSeq}-${issues.length}"`;
      if (rec.ifNoneMatch && rec.ifNoneMatch === etag) {
        res.writeHead(304, { ETag: etag });
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json', ETag: etag });
      res.end(JSON.stringify(issues));
      return;
    }

    if (req.method === 'GET' && parsed.pathname === `${repoPath}/pulls`) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(Array.from(pullsMap.values())));
      return;
    }

    if (req.method === 'GET' && parsed.pathname === `${repoPath}/issues/comments`) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(getAllRecentComments().slice(0, 25)));
      return;
    }

    const issueMatch = parsed.pathname.match(new RegExp(`^${repoPath}/issues/(\\d+)$`));
    if (req.method === 'GET' && issueMatch) {
      const num = Number(issueMatch[1]);
      const found = issues.find((x) => x.number === num);
      if (!found) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'Not Found' }));
        return;
      }
      const etag = `W/"issue-${num}-v${versionSeq}-${found.comments}"`;
      if (rec.ifNoneMatch && rec.ifNoneMatch === etag) {
        res.writeHead(304, { ETag: etag });
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json', ETag: etag });
      res.end(JSON.stringify(found));
      return;
    }

    const pullMatch = parsed.pathname.match(new RegExp(`^${repoPath}/pulls/(\\d+)$`));
    if (req.method === 'GET' && pullMatch) {
      const num = Number(pullMatch[1]);
      const pr = pullsMap.get(num);
      if (!pr) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'Not Found' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(pr));
      return;
    }

    const commentsMatch = parsed.pathname.match(new RegExp(`^${repoPath}/issues/(\\d+)/comments$`));
    if (req.method === 'GET' && commentsMatch) {
      const num = Number(commentsMatch[1]);
      const list = commentsByThread.get(num) || [];
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(list));
      return;
    }

    if (req.method === 'POST' && commentsMatch) {
      const num = Number(commentsMatch[1]);
      let rawBody = '';
      req.on('data', (c) => { rawBody += c; });
      req.on('end', () => {
        let bodyObj = {};
        try { bodyObj = JSON.parse(rawBody || '{}'); } catch { }
        const cid = ++nextCommentId;
        const found = issues.find((x) => x.number === num);
        const isPr = Boolean(found?.pull_request);
        const created = {
          id: cid,
          threadNumber: num,
          user: { login: 'verified_poster', avatar_url: 'https://avatars.githubusercontent.com/u/9999?v=4' },
          author_association: 'CONTRIBUTOR',
          created_at: new Date().toISOString(),
          body: String(bodyObj.body || ''),
          html_url: `https://github.com/elviscjn-cjn/antigravity-context-viewer/${isPr ? 'pull' : 'issues'}/${num}#issuecomment-${cid}`,
          issue_url: `https://api.github.com${repoPath}/issues/${num}`,
          reactions: { total_count: 0 }
        };
        if (!commentsByThread.has(num)) commentsByThread.set(num, []);
        commentsByThread.get(num).push(created);
        if (found) {
          found.comments = commentsByThread.get(num).length;
          found.updated_at = created.created_at;
        }
        versionSeq += 1;
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(created));
      });
      return;
    }

    if (req.method === 'POST' && parsed.pathname === `${repoPath}/issues`) {
      let rawBody = '';
      req.on('data', (c) => { rawBody += c; });
      req.on('end', () => {
        let bodyObj = {};
        try { bodyObj = JSON.parse(rawBody || '{}'); } catch { }
        const num = nextThreadNumber++;
        const nowIso = new Date().toISOString();
        const created = {
          number: num,
          state: 'open',
          title: String(bodyObj.title || `New Topic #${num}`),
          body: String(bodyObj.body || ''),
          user: { login: 'verified_poster', avatar_url: 'https://avatars.githubusercontent.com/u/9999?v=4' },
          author_association: 'CONTRIBUTOR',
          labels: [],
          comments: 0,
          reactions: { total_count: 0 },
          created_at: nowIso,
          updated_at: nowIso,
          html_url: `https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/${num}`
        };
        issues.unshift(created);
        commentsByThread.set(num, []);
        versionSeq += 1;
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(created));
      });
      return;
    }

    if (req.method === 'POST' && parsed.pathname === `${repoPath}/pulls`) {
      let rawBody = '';
      req.on('data', (c) => { rawBody += c; });
      req.on('end', () => {
        let bodyObj = {};
        try { bodyObj = JSON.parse(rawBody || '{}'); } catch { }
        const num = nextThreadNumber++;
        const nowIso = new Date().toISOString();
        const headStr = String(bodyObj.head || 'verified_poster:feat/demo');
        const baseStr = String(bodyObj.base || 'main');
        const createdIssueEntry = {
          number: num,
          state: 'open',
          draft: false,
          title: String(bodyObj.title || `New PR #${num}`),
          body: String(bodyObj.body || ''),
          user: { login: 'verified_poster', avatar_url: 'https://avatars.githubusercontent.com/u/9999?v=4' },
          author_association: 'CONTRIBUTOR',
          labels: [],
          comments: 0,
          reactions: { total_count: 0 },
          created_at: nowIso,
          updated_at: nowIso,
          html_url: `https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/${num}`,
          pull_request: { url: `http://mock${repoPath}/pulls/${num}` }
        };
        const prMeta = {
          number: num,
          state: 'open',
          draft: false,
          merged: false,
          merged_at: null,
          head: { label: headStr, ref: headStr.split(':')[1] || headStr },
          base: { ref: baseStr },
          additions: 24,
          deletions: 3,
          changed_files: 2,
          html_url: createdIssueEntry.html_url,
          title: createdIssueEntry.title
        };
        issues.unshift(createdIssueEntry);
        pullsMap.set(num, prMeta);
        commentsByThread.set(num, []);
        versionSeq += 1;
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(prMeta));
      });
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'Not Found' }));
  });

  return { server, requests, issues, pullsMap, commentsByThread };
}

test('1. 静态与全链路契约：0 处 100% 绿标、0 假种子、0 原生 <select>、0 毛玻璃、0 彩色 Emoji、GPU 拖拽、XSS 清洗与数据归一化', async () => {
  assert.equal(IDE_EXCLUDED_RENDERER_MODULES.has('community-lounge.js'), true, 'IDE 构建必须排除 community-lounge.js');

  const src = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'community-lounge.js'), 'utf8');
  assert.equal(/backdrop-filter\s*:/i.test(src), false, '不得使用 backdrop-filter 毛玻璃');
  assert.equal(/\p{Extended_Pictographic}/u.test(src), false, '源码中不得出现彩色 Emoji');
  assert.equal(/100%\s*Antigravity/i.test(src), false, '不得残留 100% Antigravity 绿标文案');
  assert.equal(/天然入口/.test(src), false, '不得残留 天然入口 文案');
  assert.equal(/ag-cl-verified-pill/.test(src), false, '不得残留认证绿标样式或节点');
  assert.equal(/\b(?:SEED_MSG_DEFS|SEED_PAIN_DEFS|lin_dev|feizaodemon|mocca_rs|yinshengphy|you_local)\b/.test(src), false, '不得残留假种子用户或 you_local');
  assert.equal(/createElement\(['"]select['"]\)|<select\b/i.test(src), false, '不得使用原生 <select> 下拉框');
  assert.equal(/type\s*=\s*['"]checkbox['"]|<input[^>]*checkbox/i.test(src), false, '不得使用原生 <input type="checkbox"> 勾选框');
  assert.equal(/mask-image\s*:/i.test(src), false, '不得使用耗费合成性能的 mask-image');
  assert.match(src, /--cl-bg-page:\s*var\(--ag-host-bg/, '页面大背景必须对齐宿主 --ag-host-bg');
  assert.match(src, /--cl-bg-card:\s*var\(--ag-host-card/, '卡片表面必须对齐宿主 --ag-host-card');
  assert.match(src, /ag-cl-checkbox/, '必须提供深碳自绘勾选框');
  assert.match(src, /ag-cl-ch-popover/, '必须包含自绘深碳菜单');
  assert.match(src, /translate3d\(/, '悬浮卡拖拽必须使用 translate3d GPU 合成');
  assert.match(src, /animation-play-state:\s*paused\s*!important/, '拖拽期间必须暂停弹幕动画');
  assert.match(src, /-webkit-app-region:\s*no-drag/, '浮层与页面必须声明 no-drag');
  assert.match(src, /min-width:\s*32px;[\s\S]*?min-height:\s*32px;/, '关闭按钮热区必须 >= 32x32');
  assert.equal(/verifiedBadge|verifiedTip/.test(src), false, '不得引用旧绿标键');

  const built = fs.readFileSync(path.join(ROOT, 'lib', 'meter-renderer.js'), 'utf8');
  assert.ok(built.includes('ag-sidebar-community-btn'), 'meter-renderer.js 必须包含侧栏按钮 ID');
  assert.ok(built.includes('ag-community-lounge-page'), 'meter-renderer.js 必须包含独立页 ID');
  assert.ok(built.includes('ag-community-floating-card'), 'meter-renderer.js 必须包含悬浮卡 ID');
  assert.equal(/ag-cl-verified-pill/.test(built), false, '构建产物中不得残留认证绿标节点或样式');

  // 路由与 IPC 全链路注册断言
  assert.equal(HOST_TRANSPORT_ROUTE_CAPABILITY_MAP['/community-lounge-feed'], 'communitySubmit');
  assert.equal(HOST_TRANSPORT_ROUTE_CAPABILITY_MAP['/community-lounge-comment'], 'communitySubmit');
  assert.equal(HOST_TRANSPORT_ROUTE_CAPABILITY_MAP['/community-submit-issue'], 'communitySubmit');
  assert.equal(HOST_TRANSPORT_ROUTE_CAPABILITY_MAP['/community-submit-pr'], 'communitySubmit');
  assert.equal(HOST_TRANSPORT_READONLY_ROUTES.has('/community-lounge-feed'), true);
  assert.equal(HOST_TRANSPORT_READONLY_ROUTES.has('/community-lounge-comment'), false);

  const liveHostSrc = fs.readFileSync(path.join(ROOT, 'lib', 'live-host.js'), 'utf8');
  assert.ok(liveHostSrc.includes("'/community-lounge-feed'"));
  assert.ok(liveHostSrc.includes("'/community-lounge-comment'"));
  assert.ok(liveHostSrc.includes("'/community-submit-issue'"));
  assert.ok(liveHostSrc.includes("'/community-submit-pr'"));

  // XSS 清洗与 Thread/Comment 归一化验证
  const cleaned = AGCommunityLounge.sanitizePlainText('<script>alert(1)</script><img src=x onerror=alert(1)> Hello <b>world</b> javascript:void(0)');
  assert.equal(cleaned.includes('<script'), false);
  assert.equal(cleaned.includes('onerror'), false);
  assert.equal(cleaned.includes('javascript:'), false);
  assert.ok(cleaned.includes('Hello'));

  const cleanedBody = AGCommunityLounge.sanitizeThreadBody('Line A\n<script>evil()</script>\nLine B');
  assert.equal(cleanedBody.includes('<script'), false);
  assert.ok(cleanedBody.includes('Line A') && cleanedBody.includes('Line B'));

  const cleanedMd = AGCommunityLounge.sanitizeMarkdownSource('<script>evil()</script><img src="https://example.com/a.gif" width="320" alt="demo" onerror="alert(1)">\n![g](https://example.com/b.png)');
  assert.equal(cleanedMd.includes('<script'), false);
  assert.equal(cleanedMd.includes('onerror'), false);
  assert.ok(cleanedMd.includes('<img src="https://example.com/a.gif" alt="demo" width="320">'));
  assert.ok(cleanedMd.includes('![g](https://example.com/b.png)'));

  const prNorm = AGCommunityLounge.normalizeThreadItem(
    {
      number: 473,
      state: 'closed',
      title: 'perf: gpu drag',
      user: { login: 'elviscjn-cjn' },
      pull_request: { merged_at: '2026-12-20T00:00:00Z' },
      html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/473'
    },
    { head: { label: 'elvis:perf' }, base: { ref: 'main' }, additions: 84, deletions: 12, changed_files: 3, merged: true }
  );
  assert.equal(prNorm.kind, 'pr');
  assert.equal(prNorm.state, 'merged');
  assert.equal(prNorm.merged, true);
  assert.equal(prNorm.headLabel, 'elvis:perf');
  assert.equal(prNorm.additions, 84);
  assert.equal(prNorm.changedFiles, 3);

  const commentNorm = AGCommunityLounge.normalizeRealComment({
    id: 910041,
    user: { login: 'reviewer' },
    body: 'LGTM!',
    html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/473#issuecomment-910041'
  });
  assert.equal(commentNorm.threadNumber, 473);
});

test('2. 纯前端无后端双保险 REST API 兜底：全仓库 Issues + PRs 同步、ETag 304、单帖详情与敏感词拦截', async (t) => {
  const mock = createMockGithubHubServer();
  await new Promise((resolve) => mock.server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => mock.server.close(resolve)));
  const { port } = mock.server.address();
  const apiBaseUrl = `http://127.0.0.1:${port}`;

  const storageMap = new Map();
  const fakeStorage = {
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => storageMap.set(k, String(v))
  };

  const ctrl = AGCommunityLounge.createCommunityLoungeController({
    document: null,
    window: null,
    storage: fakeStorage,
    apiBaseUrl
  });

  // 2.1 拉取全仓库 Issues + PRs 索引
  const r1 = await ctrl.syncHubIndex({ force: true });
  assert.equal(r1.ok, true);
  assert.equal(r1.threadsCount, 6, '应同步全部 6 条真实 Issues 与 PRs');
  assert.equal(r1.openIssuesCount, 2, '开放 Issue 数为 2 (#161, #463)');
  assert.equal(r1.openPrsCount, 2, '开放 PR 数为 2 (#454, #478)');

  // 2.2 二次同步命中 ETag 304
  const r2 = await ctrl.syncHubIndex({ force: false });
  assert.equal(r2.ok, true);
  assert.equal(r2.status, 304, '二次索引同步必须命中 ETag 304');

  // 2.3 拉取单个 PR (#473) 完整详情与 diff 统计
  const prDetail = await ctrl.loadThread(473, { force: true });
  assert.equal(prDetail.ok, true);
  assert.equal(prDetail.thread.kind, 'pr');
  assert.equal(prDetail.thread.state, 'merged');
  assert.equal(prDetail.thread.additions, 84);
  assert.equal(prDetail.thread.deletions, 12);
  assert.equal(prDetail.thread.changedFiles, 3);
  assert.equal(prDetail.comments.length, 2);

  // 2.4 拉取单个 Issue (#463) 完整主楼与楼层评论
  const issueDetail = await ctrl.loadThread(463, { force: true });
  assert.equal(issueDetail.ok, true);
  assert.equal(issueDetail.thread.kind, 'issue');
  assert.equal(issueDetail.thread.state, 'open');
  assert.equal(issueDetail.comments.length, 2);

  // 2.5 敏感凭证本地拦截（评论、新建 Issue、新建 PR 均拦截）
  const b1 = await ctrl.postMessage({ number: 463, body: 'leak ghp_1234567890abcdef123456' });
  assert.equal(b1.ok, false);
  assert.equal(b1.reason, 'sensitive');

  const b2 = await ctrl.submitNewIssue({ category: 'bug', title: 'my bug', body: 'path C:\\Users\\alice\\secret.txt' });
  assert.equal(b2.ok, false);
  assert.equal(b2.reason, 'sensitive');

  const b3 = await ctrl.submitNewPr({ head: 'bad-branch-no-colon', base: 'main', title: 'test pr', body: 'test body' });
  assert.equal(b3.ok, false);
  assert.equal(b3.reason, 'invalid_head');

  ctrl.destroy();
});

test('3. 真实 Chromium E2E：全仓库 Issues+PRs 同步渲染、切换任意帖、内联开新话题/提 PR、双向回帖、免密授权、自绘菜单、500Hz GPU 拖拽与深浅高对比度', async (t) => {
  const browser = findBrowserExecutable();
  if (!browser) {
    t.skip('未找到可用 Chromium/Edge 浏览器');
    return;
  }

  const mock = createMockGithubHubServer();
  await new Promise((resolve) => mock.server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => mock.server.close(resolve)));
  const { port } = mock.server.address();
  const mockApiBase = `http://127.0.0.1:${port}`;

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-community-hub-e2e-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const i18nBundleFile = path.join(tmp, 'i18n-bundle.js');
  fs.writeFileSync(i18nBundleFile, buildI18nBundleScript(), 'utf8');

  const htmlFile = path.join(tmp, 'community-hub-e2e.html');
  const i18nUrl = pathToFileURL(i18nBundleFile).href;
  const insightsUrl = pathToFileURL(path.join(ROOT, 'src', 'renderer', 'insights-and-views.js')).href;
  const loungeUrl = pathToFileURL(path.join(ROOT, 'src', 'renderer', 'community-lounge.js')).href;

  fs.writeFileSync(htmlFile, `<!doctype html>
<html lang="zh-CN" data-theme="dark">
<head>
<meta charset="utf-8" />
<style>
  html, body {
    margin: 0; padding: 0; width: 1280px; height: 820px; overflow: hidden;
    font-family: "Segoe UI", system-ui, sans-serif;
    background: #14161c; color: #f4f4f5;
    --background: #14161c; --foreground: #f4f4f5; --secondary-foreground: #a1a1aa;
    --sidebar-secondary: rgba(255, 255, 255, 0.09); --sidebar-muted: rgba(255, 255, 255, 0.055);
  }
  html[data-theme="light"], body[data-theme="light"] {
    background: #f9fafb; color: #18181b;
    --background: #f9fafb; --foreground: #18181b; --secondary-foreground: #3f3f46;
    --sidebar-secondary: rgba(10, 10, 12, 0.08); --sidebar-muted: rgba(10, 10, 12, 0.045);
  }
  .agy-shell { display: flex; flex-direction: column; width: 100vw; height: 100vh; }
  .titlebar { height: 36px; flex-shrink: 0; display: flex; align-items: center; justify-content: space-between; padding: 0 12px; border-bottom: 1px solid rgba(128,128,128,0.18); }
  .workspace-row { display: flex; flex: 1 1 auto; min-height: 0; padding-bottom: 28px; box-sizing: border-box; }
  aside#host-left-sidebar { width: 315px; flex-shrink: 0; display: flex; flex-direction: column; border-right: 1px solid rgba(128,128,128,0.18); padding: 8px; box-sizing: border-box; }
  #nav-items { display: flex; flex-direction: column; gap: 2px; }
  .nav-row { width: 100%; }
  .new-chat-capsule { display: flex; align-items: center; justify-content: center; gap: 6px; width: 100%; height: 34px; padding: 6px 24px; border: 1px solid rgba(128,128,128,0.3); border-radius: 999px; background: transparent; color: var(--foreground); font-size: 13px; font-weight: 600; box-sizing: border-box; }
  .native-nav-item { display: flex; align-items: center; justify-content: flex-start; gap: 8px; width: 100%; height: 33px; padding: 6px 10px; border: 0; border-radius: 6px; background: transparent; color: var(--secondary-foreground); font-size: 13px; line-height: 20px; box-sizing: border-box; }
  .agy-sheet { flex: 1 1 auto; min-width: 0; padding: 16px; position: relative; }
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
          <div class="nav-row"><button type="button" data-testid="new-conversation-button" class="new-chat-capsule justify-center text-center"><svg width="16" height="16"></svg><span>+ 新建会话</span></button></div>
          <div class="nav-row"><button type="button" data-testid="automations-button" class="native-nav-item"><svg width="16" height="16"></svg><span class="truncate">自动化</span></button></div>
          <div class="nav-row"><button type="button" data-testid="plugins-button" class="native-nav-item"><svg width="16" height="16"></svg><span class="truncate">插件</span></button></div>
        </div>
        <div data-sidebar-section-drop-id="sec-1"><button type="button" data-session-id="sess-demo-1" class="native-nav-item">示例会话 1</button></div>
      </aside>
      <main class="agy-sheet" data-testid="conversation-view"><textarea id="host-chat-input" placeholder="跟 AI 对话..."></textarea></main>
    </div>
  </div>
  <script src="${i18nUrl}"></script>
  <script src="${insightsUrl}"></script>
  <script src="${loungeUrl}"></script>
  <script>
    (async () => {
      const MOCK_API_BASE = ${JSON.stringify(mockApiBase)};
      const REPO = '/repos/elviscjn-cjn/antigravity-context-viewer';
      const assert = (ok, msg) => { if (!ok) throw new Error(msg); };
      const waitFrames = async (n = 2) => {
        for (let i = 0; i < n; i += 1) {
          await new Promise((r) => {
            let done = false;
            const finish = () => { if (!done) { done = true; r(); } };
            requestAnimationFrame(finish);
            setTimeout(finish, 50);
          });
        }
      };
      const waitUntil = async (fn, timeoutMs = 10000) => {
        const end = Date.now() + timeoutMs;
        while (Date.now() < end) {
          if (fn()) return;
          await new Promise((r) => setTimeout(r, 10));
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

      const transportCalls = [];
      let simulateAuthRequired = false;

      // 模拟完整前后端契约（与 Hub-Backend 100% 对齐）
      window.__AGContextMeterHostTransport = {
        backendSource: 'native-sidecar',
        capabilities: { communitySubmit: true, openExternal: true },
        invoke: async (route, body = {}) => {
          transportCalls.push({ route, body });
          if (route === '/open-external') return { ok: true, url: body.url };

          if (route === '/community-lounge-feed') {
            if (body.mode === 'thread' && body.number) {
              const num = Number(body.number);
              const issueData = await (await fetch(MOCK_API_BASE + REPO + '/issues/' + num)).json();
              let prMeta = null;
              if (issueData.pull_request) {
                const prResp = await fetch(MOCK_API_BASE + REPO + '/pulls/' + num);
                if (prResp.ok) prMeta = await prResp.json();
              }
              const comments = await (await fetch(MOCK_API_BASE + REPO + '/issues/' + num + '/comments')).json();
              const isMerged = Boolean(prMeta?.merged || prMeta?.merged_at || issueData.pull_request?.merged_at);
              const isDraft = Boolean(prMeta?.draft || issueData.draft);
              return {
                ok: true,
                mode: 'thread',
                number: num,
                syncedAt: Date.now(),
                authReady: !simulateAuthRequired,
                authLogin: simulateAuthRequired ? '' : 'verified_poster',
                totalComments: comments.length,
                thread: {
                  number: issueData.number,
                  kind: issueData.pull_request ? 'pr' : 'issue',
                  state: isMerged ? 'merged' : (isDraft ? 'draft' : (issueData.state === 'closed' ? 'closed' : 'open')),
                  rawState: issueData.state === 'closed' ? 'closed' : 'open',
                  draft: isDraft,
                  merged: isMerged,
                  title: issueData.title,
                  body: issueData.body,
                  author: issueData.user.login,
                  avatarUrl: issueData.user.avatar_url,
                  authorAssociation: issueData.author_association,
                  labels: issueData.labels || [],
                  commentsCount: comments.length,
                  reactionsCount: issueData.reactions?.total_count || 0,
                  createdAt: issueData.created_at,
                  createdMs: Date.parse(issueData.created_at),
                  updatedAt: issueData.updated_at,
                  updatedMs: Date.parse(issueData.updated_at),
                  htmlUrl: issueData.html_url,
                  headLabel: prMeta?.head?.label || '',
                  baseRef: prMeta?.base?.ref || '',
                  additions: prMeta?.additions ?? null,
                  deletions: prMeta?.deletions ?? null,
                  changedFiles: prMeta?.changed_files ?? null,
                  isPinned: num === 161
                },
                comments: comments.map((c, idx) => ({
                  id: 'gh-' + c.id,
                  commentId: c.id,
                  threadNumber: num,
                  floor: idx + 1,
                  author: c.user.login,
                  avatarUrl: c.user.avatar_url,
                  authorAssociation: c.author_association,
                  createdAt: c.created_at,
                  createdMs: Date.parse(c.created_at),
                  body: c.body,
                  htmlUrl: c.html_url,
                  reactionsCount: c.reactions?.total_count || 0
                }))
              };
            }

            // mode === 'index'
            const issuesData = await (await fetch(MOCK_API_BASE + REPO + '/issues?state=all')).json();
            const pullsData = await (await fetch(MOCK_API_BASE + REPO + '/pulls?state=all')).json();
            const recentData = await (await fetch(MOCK_API_BASE + REPO + '/issues/comments')).json();
            const prByNum = new Map(pullsData.map((p) => [p.number, p]));
            const threads = issuesData.map((item) => {
              const prMeta = prByNum.get(item.number) || null;
              const isMerged = Boolean(prMeta?.merged || prMeta?.merged_at || item.pull_request?.merged_at);
              const isDraft = Boolean(prMeta?.draft || item.draft);
              return {
                number: item.number,
                kind: item.pull_request ? 'pr' : 'issue',
                state: isMerged ? 'merged' : (isDraft ? 'draft' : (item.state === 'closed' ? 'closed' : 'open')),
                rawState: item.state === 'closed' ? 'closed' : 'open',
                draft: isDraft,
                merged: isMerged,
                title: item.title,
                body: item.body,
                bodyPreview: String(item.body || '').slice(0, 180),
                author: item.user.login,
                avatarUrl: item.user.avatar_url,
                authorAssociation: item.author_association,
                labels: item.labels || [],
                commentsCount: item.comments || 0,
                reactionsCount: item.reactions?.total_count || 0,
                createdAt: item.created_at,
                createdMs: Date.parse(item.created_at),
                updatedAt: item.updated_at,
                updatedMs: Date.parse(item.updated_at),
                htmlUrl: item.html_url,
                headLabel: prMeta?.head?.label || '',
                baseRef: prMeta?.base?.ref || '',
                isPinned: item.number === 161
              };
            });
            const recentComments = recentData.map((c) => ({
              id: 'gh-' + c.id,
              commentId: c.id,
              threadNumber: c.threadNumber,
              author: c.user.login,
              avatarUrl: c.user.avatar_url,
              authorAssociation: c.author_association,
              createdAt: c.created_at,
              createdMs: Date.parse(c.created_at),
              body: c.body,
              htmlUrl: c.html_url,
              reactionsCount: c.reactions?.total_count || 0
            }));
            return {
              ok: true,
              mode: 'index',
              repo: 'elviscjn-cjn/antigravity-context-viewer',
              syncedAt: Date.now(),
              fromCache: false,
              authReady: !simulateAuthRequired,
              authLogin: simulateAuthRequired ? '' : 'verified_poster',
              openIssuesCount: threads.filter((t) => t.kind === 'issue' && t.rawState === 'open').length,
              openPrsCount: threads.filter((t) => t.kind === 'pr' && t.rawState === 'open').length,
              threads,
              recentComments,
              comments: recentComments
            };
          }

          if (route === '/community-lounge-comment') {
            if (simulateAuthRequired) return { ok: false, reason: 'auth_required', message: 'Login required' };
            const num = Number(body.number || 161);
            const resp = await fetch(MOCK_API_BASE + REPO + '/issues/' + num + '/comments', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ body: body.body })
            });
            const c = await resp.json();
            return {
              ok: resp.ok,
              number: num,
              comment: {
                id: 'gh-' + c.id,
                commentId: c.id,
                threadNumber: num,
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

          if (route === '/community-submit-issue') {
            if (simulateAuthRequired) return { ok: false, reason: 'auth_required', fallbackWeb: true };
            const resp = await fetch(MOCK_API_BASE + REPO + '/issues', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(body)
            });
            const created = await resp.json();
            return { ok: resp.ok, number: created.number, url: created.html_url, title: created.title, author: created.user.login };
          }

          if (route === '/community-submit-pr') {
            if (simulateAuthRequired) return { ok: false, reason: 'auth_required', fallbackWeb: true };
            const resp = await fetch(MOCK_API_BASE + REPO + '/pulls', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(body)
            });
            const created = await resp.json();
            return { ok: resp.ok, number: created.number, url: created.html_url, title: created.title, author: 'verified_poster' };
          }

          if (route === '/community-auth-start') {
            return { ok: true, status: 'pending', sessionId: 'sess-e2e-1', userCode: 'ABCD-1234', verificationUri: 'https://github.com/login/device', intervalSec: 0.1 };
          }
          if (route === '/community-auth-poll') {
            simulateAuthRequired = false;
            return { ok: true, status: 'authorized', login: 'verified_poster' };
          }

          return { ok: false };
        }
      };

      const currentLang = 'zh-CN';
      const insightsCtrl = AGInsightsAndViews.createSidebarInsightsHostController({
        document, window, lang: currentLang,
        getInsightsData: () => ({ summary: {}, dailyMap: {}, sessions: [] })
      });
      insightsCtrl.syncMount(currentLang);

      const loungeCtrl = AGCommunityLounge.createCommunityLoungeController({
        document, window, lang: currentLang, version: '1.1.3',
        t: (k, vars, l) => window.__TEST_I18N__.tForLang(l || currentLang, k, vars),
        onBeforeOpenFullPage: () => {
          insightsCtrl.closeContextDetails?.({ viaNativeNav: true });
          insightsCtrl.closeProfileHome?.({ viaNativeNav: true });
        }
      });
      loungeCtrl.syncMount(currentLang);

      // 1. 左侧栏按钮同级对齐 + 打开全屏页
      const commBtn = document.getElementById('ag-sidebar-community-btn');
      const autoBtn = document.querySelector('[data-testid="automations-button"]');
      assert(commBtn && Math.abs(commBtn.querySelector('.ag-sidebar-community-icon').getBoundingClientRect().left - autoBtn.querySelector('svg').getBoundingClientRect().left) <= 1.5, '左侧栏图标必须齐平');

      commBtn.click();
      const page = document.getElementById('ag-community-lounge-page');
      assert(page && !page.hidden, '独立页必须打开');
      assert(Math.abs(page.getBoundingClientRect().bottom - window.innerHeight) <= 1.5, '独立页底部必须直抵视口底沿');
      assert(getComputedStyle(document.querySelector('[data-testid="pane-titlebar-toolbar"]')).visibility === 'hidden', '旧会话顶栏必须隐藏');

      // 2. 等待全仓库 Issues + PRs 同步渲染完毕
      await waitUntil(() =>
        page.querySelector('[data-thread-number="161"]')
        && page.querySelector('[data-thread-number="463"]')
        && page.querySelector('[data-thread-number="454"]')
        && page.querySelector('[data-thread-number="478"]')
        && page.querySelector('[data-thread-number="473"]')
      );

      // 断言置顶 #161 排在第一位，同时存在 Issue(Open/Closed) 与 PR(Open/Draft/Merged)
      const cards = Array.from(page.querySelectorAll('.ag-cl-thread-card'));
      assert(cards[0].getAttribute('data-thread-number') === '161', '#161 置顶综合讨论大厅必须排在左侧列表第一位');
      assert(page.querySelector('[data-thread-number="463"][data-thread-kind="issue"][data-thread-state="open"]'), '必须渲染 Open Issue #463');
      assert(page.querySelector('[data-thread-number="471"][data-thread-kind="issue"][data-thread-state="closed"]'), '必须渲染 Closed Issue #471');
      assert(page.querySelector('[data-thread-number="454"][data-thread-kind="pr"][data-thread-state="open"]'), '必须渲染 Open PR #454');
      assert(page.querySelector('[data-thread-number="478"][data-thread-kind="pr"][data-thread-state="draft"]'), '必须渲染 Draft PR #478');
      assert(page.querySelector('[data-thread-number="473"][data-thread-kind="pr"][data-thread-state="merged"]'), '必须渲染 Merged PR #473');

      // 断言零 100% 绿标、零原生 <select>、零假种子、零 Emoji
      const fullTxt = page.textContent || '';
      assert(!fullTxt.includes('100% Antigravity') && !fullTxt.includes('天然入口'), '绝不得出现 100% 绿标');
      assert(!page.querySelector('.ag-cl-verified-pill'), '认证绿标节点不得存在');
      assert(document.querySelectorAll('select').length === 0, '严禁出现任何原生 <select>');
      assert(!hasColorEmoji(page), '严禁出现任何彩色 Emoji');

      const syncPill = page.querySelector('[data-action="open-repo-issues-status"]');
      assert(syncPill && syncPill.textContent.includes('2') && syncPill.textContent.includes('PR'), '顶栏状态必须显示真实开放话题数与 PR 数');

      // 3. 筛选分段 + 即时搜索框过滤（不丢焦点）
      page.querySelector('[data-filter-tab="prs"]').click();
      assert(page.querySelectorAll('.ag-cl-thread-card').length === 3, '切到 PRs 分段应只显示 3 个 PR');
      page.querySelector('[data-filter-tab="all"]').click();

      const searchEl = page.querySelector('[data-action="search-threads"]');
      searchEl.focus();
      searchEl.value = '#473';
      searchEl.dispatchEvent(new Event('input', { bubbles: true }));
      assert(document.activeElement === searchEl, '搜索输入时不得丢失焦点');
      assert(page.querySelectorAll('.ag-cl-thread-card').length === 1 && page.querySelector('[data-thread-number="473"]'), '搜索 #473 应精准命中 PR #473');
      searchEl.value = '';
      searchEl.dispatchEvent(new Event('input', { bubbles: true }));

      // 4. 点击切换不同 Issue (#463) 与 Merged PR (#473)，加载各自完整主楼与楼层评论
      page.querySelector('[data-thread-number="463"]').click();
      await waitUntil(() => page.querySelector('[data-active-thread-number="463"]') && page.textContent.includes('Reproduced #463'));
      // 验证超长主楼自动折叠与展开按钮
      const toggleOpBtn = page.querySelector('[data-action="toggle-op-expand"]');
      assert(toggleOpBtn, '超长主楼 #463 应提供展开全文按钮');
      toggleOpBtn.click();
      assert(!page.querySelector('.ag-cl-op-body').classList.contains('is-collapsed'), '点击展开全文后应取消折叠');

      // 切换到 PR #473，验证 PR 分支胶囊与 diff 统计 (+84 -12 · 3 files)
      page.querySelector('[data-thread-number="473"]').click();
      await waitUntil(() => page.querySelector('[data-active-thread-number="473"]') && page.textContent.includes('+84') && page.textContent.includes('-12') && page.textContent.includes('3 files'));
      assert(page.textContent.includes('elviscjn-cjn:perf/gpu-drag -> main'), 'PR #473 必须展示分支胶囊');
      assert(page.textContent.includes('Zero reflow verified on 500Hz monitor'), 'PR #473 必须展示楼层评论');

      // 5. 在 PR #454 下直接双向回帖 + 在 Issue #463 下直接双向回帖
      page.querySelector('[data-thread-number="454"]').click();
      await waitUntil(() => page.querySelector('[data-active-thread-number="454"]'));
      const prReplyTxt = 'E2E 真实跟进 PR #454 LGTM!';
      const prInput = page.querySelector('.ag-cl-composer .ag-cl-input');
      prInput.value = prReplyTxt;
      prInput.dispatchEvent(new Event('input', { bubbles: true }));
      page.querySelector('.ag-cl-composer').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await waitUntil(() => page.textContent.includes(prReplyTxt));
      assert(transportCalls.some((c) => c.route === '/community-lounge-comment' && c.body.number === 454 && c.body.body === prReplyTxt), '必须向 PR #454 发送真实回帖');

      // 点击弹幕切回 #463 并直接回帖
      const bubble463 = page.querySelector('[data-bubble-thread="463"]');
      assert(bubble463, '双轨弹幕必须包含 #463 最新跟帖');
      bubble463.click();
      await waitUntil(() => page.querySelector('[data-active-thread-number="463"]'));
      const issueReplyTxt = 'E2E 直接在 Issue #463 下双向跟帖验证';
      const issueInput = page.querySelector('.ag-cl-composer .ag-cl-input');
      issueInput.value = issueReplyTxt;
      issueInput.dispatchEvent(new Event('input', { bubbles: true }));
      page.querySelector('.ag-cl-composer').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await waitUntil(() => page.textContent.includes(issueReplyTxt));
      assert(transportCalls.some((c) => c.route === '/community-lounge-comment' && c.body.number === 463 && c.body.body === issueReplyTxt), '必须向 Issue #463 发送真实回帖');

      // 6. 插件内内联「+ 开新话题 (新建 Issue)」：使用自绘深碳菜单选分类，创建后立即出现在左侧列表并自动切入该话题
      page.querySelector('[data-action="open-new-issue-drawer"]').click();
      assert(page.querySelector('[data-ag-new-issue-form="true"]'), '应展开内联新建 Issue 抽屉');
      assert(document.querySelectorAll('select').length === 0, '新建 Issue 抽屉严禁使用原生 <select>');
      const catTrigger = page.querySelector('[data-action="toggle-issue-category-picker"]');
      catTrigger.click();
      const catPopover = page.querySelector('.ag-cl-ch-popover');
      assert(catPopover && !catPopover.hidden, '自绘话题分类下拉菜单必须展开');
      catPopover.querySelector('[data-pick-option="feature"]').click();
      assert(page.querySelector('[data-action="toggle-issue-category-picker"]').getAttribute('data-selected-value') === 'feature', '自绘分类必须切换为 feature');

      const newIssueTitle = '插件内直开全新独立频道话题验证';
      const newIssueBody = '这是直接从社区广场内联新建的真实 Issue 话题正文内容。';
      const titleField = page.querySelector('[data-field="issue-title"]');
      const bodyField = page.querySelector('[data-field="issue-body"]');
      titleField.value = newIssueTitle;
      titleField.dispatchEvent(new Event('input', { bubbles: true }));
      bodyField.value = newIssueBody;
      bodyField.dispatchEvent(new Event('input', { bubbles: true }));
      page.querySelector('[data-action="submit-new-issue"]').click();

      await waitUntil(() => page.querySelector('[data-active-thread-number="480"]') && page.querySelector('[data-thread-number="480"]'));
      const cardsAfterIssue = Array.from(page.querySelectorAll('.ag-cl-thread-card'));
      assert(cardsAfterIssue[0].getAttribute('data-thread-number') === '161', '#161 依然保持置顶第一位');
      assert(cardsAfterIssue[1].getAttribute('data-thread-number') === '480', '新建话题 #480 必须立即排在置顶之下第一位，实得: ' + cardsAfterIssue.map((c) => c.getAttribute('data-thread-number')).join(','));
      assert(page.querySelector('.ag-cl-op-title').textContent.includes(newIssueTitle), '创建后必须自动切入新话题 #480 详情串');

      // 7. 插件内内联「+ 提交 PR」：提交后新 PR (#481) 同步进列表并自动切入该 PR
      page.querySelector('[data-action="open-new-pr-drawer"]').click();
      assert(page.querySelector('[data-ag-new-pr-form="true"]'), '应展开内联提交 PR 抽屉');
      const prHeadEl = page.querySelector('[data-field="pr-head"]');
      const prTitleEl = page.querySelector('[data-field="pr-title"]');
      const prBodyEl = page.querySelector('[data-field="pr-body"]');
      prHeadEl.value = 'verified_poster:feat/hub-sync';
      prHeadEl.dispatchEvent(new Event('input', { bubbles: true }));
      prTitleEl.value = 'feat(hub): inline PR creation verification';
      prTitleEl.dispatchEvent(new Event('input', { bubbles: true }));
      prBodyEl.value = 'Verified two-way PR creation directly inside Community Hub.';
      prBodyEl.dispatchEvent(new Event('input', { bubbles: true }));
      page.querySelector('[data-action="submit-new-pr"]').click();

      await waitUntil(() => page.querySelector('[data-active-thread-number="481"][data-active-thread-number]') && page.querySelector('[data-thread-number="481"][data-thread-kind="pr"]'));

      // 8. 未授权态发帖触发免密授权条并保留草稿 -> 一键授权后自动发出
      simulateAuthRequired = true;
      const autoReplyTxt = '免密授权后自动发出的回帖验证';
      const unauthInput = page.querySelector('.ag-cl-composer .ag-cl-input');
      unauthInput.value = autoReplyTxt;
      unauthInput.dispatchEvent(new Event('input', { bubbles: true }));
      page.querySelector('.ag-cl-composer').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await waitUntil(() => Boolean(page.querySelector('[data-ag-auth-bar="true"]')));
      assert(page.querySelector('.ag-cl-composer .ag-cl-input').value === autoReplyTxt, '未授权时必须保留用户输入草稿');
      assert(!page.textContent.includes('you_local'), '绝不得伪造 you_local');
      page.querySelector('[data-action="start-github-auth"]').click();
      await waitUntil(() => page.textContent.includes(autoReplyTxt) && !page.querySelector('[data-ag-auth-bar="true"]'));

      // 9. 点击纯 X 图标按钮 -> 走 /open-external 跳转 https://x.com/nan_elvis
      const xBtn = page.querySelector('[data-ag-x-contact="true"]');
      assert(xBtn, '必须存在纯 X 图标按钮');
      xBtn.click();
      assert(transportCalls.some((c) => c.route === '/open-external' && c.body?.url === 'https://x.com/nan_elvis'), '点击 X 按钮必须触发 /open-external');

      // 10. 剥离悬浮卡 + 自绘深碳上拉话题选择器 + 500Hz GPU translate3d 拖拽 + 36px 折叠脉冲条 + 双主题高对比度
      page.querySelector('[data-action="detach-floating-card"]').click();
      const card = document.getElementById('ag-community-floating-card');
      assert(page.hidden === true && card && !card.hidden, '剥离后必须展开悬浮卡并收起独立页');
      assert(card.querySelectorAll('select').length === 0, '悬浮卡内同样不得存在原生 <select>');

      // 使用悬浮卡底部自绘深碳上拉菜单切换到 #463 并直接在悬浮卡中回帖
      const fcPickerBtn = card.querySelector('[data-action="toggle-floating-thread-picker"]');
      assert(fcPickerBtn, '悬浮卡底部必须存在自绘深碳上拉话题选择器');
      fcPickerBtn.click();
      const fcPopover = card.querySelector('.ag-cl-ch-popover');
      assert(fcPopover && !fcPopover.hidden, '悬浮卡自绘上拉菜单必须展开');
      fcPopover.querySelector('[data-pick-option="463"]').click();
      await waitUntil(() => (card.querySelector('.ag-cl-fc-op-mini-title')?.textContent || '').includes('#463'));

      const fcReplyTxt = '悬浮卡直发回帖 #463 E2E 验证';
      const fcInput = card.querySelector('.ag-cl-composer .ag-cl-input');
      fcInput.value = fcReplyTxt;
      fcInput.dispatchEvent(new Event('input', { bubbles: true }));
      card.querySelector('.ag-cl-composer').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await waitUntil(() => card.textContent.includes(fcReplyTxt));

      // 500Hz GPU translate3d 拖拽验证
      const dragHandle = card.querySelector('[data-ag-fc-drag-handle="true"]');
      const origLeft = card.style.left;
      const origTop = card.style.top;
      const beforeRect = card.getBoundingClientRect();
      dragHandle.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: beforeRect.left + 40, clientY: beforeRect.top + 12 }));
      window.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: beforeRect.left - 36, clientY: beforeRect.top - 28 }));
      await waitFrames(3);

      assert(card.classList.contains('is-dragging'), '拖拽期间悬浮卡必须挂载 .is-dragging');
      assert(card.style.left === origLeft && card.style.top === origTop, '拖拽期间严禁修改 style.left/top');
      assert(/^translate3d\\(-?\\d+px,\\s*-?\\d+px,\\s*0px\\)$/.test(card.style.transform), '拖拽期间必须走 transform: translate3d GPU 合成，实得: ' + card.style.transform);
      const trackEl = card.querySelector('.ag-cl-marquee-track');
      if (trackEl) assert(getComputedStyle(trackEl).animationPlayState === 'paused', '拖拽期间弹幕动画必须暂停');
      assert(getComputedStyle(card.querySelector('.ag-cl-fc-body')).pointerEvents === 'none', '拖拽期间内容区 pointer-events 必须为 none');

      window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: beforeRect.left - 36, clientY: beforeRect.top - 28 }));
      assert(!card.classList.contains('is-dragging') && card.style.transform === '', '松手后必须清理拖拽态与 transform');
      assert(card.style.left !== origLeft || card.style.top !== origTop, '松手后必须一次性更新 left/top');

      // 折叠为 36px 单轨脉冲条
      card.querySelector('[data-action="toggle-floating-collapse"]').click();
      assert(Math.abs(card.getBoundingClientRect().height - 36) <= 1.5, '折叠态必须为 36px 脉冲条');

      // 回到全屏 + 0 Emoji + 0 毛玻璃 + 深浅双主题对比度
      card.querySelector('[data-action="return-full-page"]').click();
      assert(!hasColorEmoji(commBtn) && !hasColorEmoji(page) && !hasColorEmoji(card), '全流程严禁出现彩色 Emoji');
      assert(getComputedStyle(page).backdropFilter === 'none' && getComputedStyle(card).backdropFilter === 'none', '严禁毛玻璃');

      const darkBg = parseRgb(getComputedStyle(page).backgroundColor);
      const darkFg = parseRgb(getComputedStyle(page.querySelector('.ag-cl-page-title')).color);
      assert(darkBg && darkFg && contrast(darkBg, darkFg) >= 7, '暗色主题主标题对比度必须 >= 7');

      document.documentElement.setAttribute('data-theme', 'light');
      document.body.setAttribute('data-theme', 'light');
      loungeCtrl.syncTheme();
      const lightBg = parseRgb(getComputedStyle(page).backgroundColor);
      const lightFg = parseRgb(getComputedStyle(page.querySelector('.ag-cl-page-title')).color);
      assert(lightBg && lightFg && relLum(lightBg) > 0.7 && contrast(lightBg, lightFg) >= 7, '浅色主题主标题对比度必须 >= 7');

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
    '--virtual-time-budget=20000',
    '--dump-dom',
    pathToFileURL(htmlFile).href
  ], { encoding: 'utf8', timeout: 45000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 });

  const bodyMatch = dom.match(/<body[^>]*>([\s\S]*?)<\/body>/);
  const body = bodyMatch ? bodyMatch[1].trim() : dom.slice(-400);
  assert.equal(body, 'PASS', `Chromium E2E 失败: ${body}`);
});

test('4. 旗舰 8 项全量验收（多页 >120 条全量同步 + 仅标题开 Issue + 宿主主题色板对齐 + 滑块零重建 + 滚底不回跳 + 0 原生 checkbox + 社区标语 + 弹幕无极调速直发 + GFM 图片/GIF 灯箱与编辑器）', async (t) => {
  const browser = findBrowserExecutable();
  if (!browser) {
    t.skip('未找到可用 Chromium/Edge 浏览器');
    return;
  }

  // 最小有效 1x1 GIF 字节，用于真实加载测试避免外网依赖
  const TINY_GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
  const now = Date.now();
  const repoPath = '/repos/elviscjn-cjn/antigravity-context-viewer';

  // 构造 135 条真实 Issues & PRs（跨 2 页）
  const bulkIssues = [
    {
      number: 161,
      state: 'open',
      title: 'Community General Lounge #161',
      body: 'Pinned hall with image:\n![banner](https://github.com/user-attachments/assets/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee)',
      user: { login: 'elviscjn-cjn', avatar_url: 'https://avatars.githubusercontent.com/u/1001?v=4' },
      author_association: 'OWNER',
      labels: [{ name: 'discussion', color: '5f8de8' }],
      comments: 24,
      reactions: { '+1': 5, heart: 3, total_count: 8 },
      created_at: new Date(now - 30 * 86400_000).toISOString(),
      updated_at: new Date(now - 60_000).toISOString(),
      html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/161'
    }
  ];
  for (let n = 1; n <= 134; n += 1) {
    const num = 500 - n;
    const isPr = n % 3 === 0;
    bulkIssues.push({
      number: num,
      state: n % 4 === 0 ? 'closed' : 'open',
      title: isPr ? `feat(bulk-${n}): pull request #${num}` : `[Feedback] Bulk discussion topic #${num}`,
      body: `Detailed body for #${num}`,
      user: { login: `dev_${n}`, avatar_url: `https://avatars.githubusercontent.com/u/${2000 + n}?v=4` },
      author_association: 'NONE',
      labels: [{ name: isPr ? 'pr' : 'discussion', color: '34d399' }],
      comments: n === 1 ? 2 : 0,
      reactions: { '+1': 1, total_count: 1 },
      created_at: new Date(now - (n + 1) * 3600_000).toISOString(),
      updated_at: new Date(now - n * 60_000).toISOString(),
      html_url: `https://github.com/elviscjn-cjn/antigravity-context-viewer/${isPr ? 'pull' : 'issues'}/${num}`,
      ...(isPr ? { pull_request: { url: `http://mock${repoPath}/pulls/${num}` } } : {})
    });
  }

  const server = http.createServer((req, res) => {
    const parsed = new URL(req.url || '/', 'http://127.0.0.1');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Accept, If-None-Match, Authorization, Content-Type');
    res.setHeader('Access-Control-Expose-Headers', 'ETag, Link');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

    if (parsed.pathname === '/assets/demo.gif' || parsed.pathname === '/assets/shot.png') {
      res.writeHead(200, { 'Content-Type': 'image/gif' });
      res.end(TINY_GIF);
      return;
    }
    if (parsed.pathname === `${repoPath}/issues`) {
      const pageNum = Math.max(1, Number(parsed.searchParams.get('page') || 1));
      const perPage = Math.max(1, Number(parsed.searchParams.get('per_page') || 100));
      const start = (pageNum - 1) * perPage;
      const slice = bulkIssues.slice(start, start + perPage);
      const totalPages = Math.ceil(bulkIssues.length / perPage);
      const headers = { 'Content-Type': 'application/json' };
      if (totalPages > 1) {
        headers.Link = `<http://127.0.0.1${repoPath}/issues?page=${totalPages}>; rel="last"`;
      }
      res.writeHead(200, headers);
      res.end(JSON.stringify(slice));
      return;
    }
    if (parsed.pathname === `${repoPath}/pulls`) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([]));
      return;
    }
    if (parsed.pathname === `${repoPath}/issues/comments`) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([]));
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'Not Found' }));
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const { port } = server.address();
  const mockApiBase = `http://127.0.0.1:${port}`;

  // 4A. 纯 Node 验证前端兜底多页拉齐 135 条全量 Issues & PRs + 仅标题（空正文）创建 Issue
  const storageMap = new Map();
  const fakeStorage = {
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => storageMap.set(k, String(v))
  };
  let capturedMinimalIssuePayload = null;
  const nodeCtrl = AGCommunityLounge.createCommunityLoungeController({
    document: null,
    window: null,
    storage: fakeStorage,
    apiBaseUrl: mockApiBase,
    createLoungeIssue: async (payload) => {
      capturedMinimalIssuePayload = payload;
      return { ok: true, number: 601, url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/601', title: payload.title, author: 'elvis' };
    }
  });
  const bulkSync = await nodeCtrl.syncHubIndex({ force: true });
  assert.equal(bulkSync.ok, true);
  assert.equal(bulkSync.threadsCount, 135, '纯前端分页兜底必须完整拉齐全部 135 条 Issues & PRs');

  const minRes = await nodeCtrl.submitNewIssue({
    category: 'discussion',
    title: '只输标题秒发',
    body: '',
    includeEnv: false,
    minimalTitleOnly: true
  });
  assert.equal(minRes.ok, true, '仅输入标题（空正文）必须允许直接创建 Issue');
  assert.equal(minRes.number, 601);
  assert.equal(capturedMinimalIssuePayload.minimalTitleOnly, true);
  assert.equal(capturedMinimalIssuePayload.body, '');
  nodeCtrl.destroy();

  // 4B. 真实 Chromium E2E 全量覆盖 8 项旗舰验收点
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-community-flagship-e2e-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const i18nBundleFile = path.join(tmp, 'i18n-bundle.js');
  fs.writeFileSync(i18nBundleFile, buildI18nBundleScript(), 'utf8');
  const htmlFile = path.join(tmp, 'community-flagship-e2e.html');

  fs.writeFileSync(htmlFile, `<!doctype html>
<html lang="zh-CN" data-theme="dark">
<head>
<meta charset="utf-8" />
<style>
  html, body {
    margin: 0; padding: 0; width: 1280px; height: 820px; overflow: hidden;
    font-family: "Segoe UI", system-ui, sans-serif;
    background: #181818; color: #f4f4f5;
  }
  .agy-shell { display: flex; flex-direction: column; width: 100vw; height: 100vh; }
  .titlebar { height: 34px; flex-shrink: 0; }
  .workspace-row { display: flex; flex: 1 1 auto; min-height: 0; }
  aside#host-left-sidebar { width: 280px; flex-shrink: 0; padding: 8px; }
  .agy-sheet { flex: 1 1 auto; min-width: 0; position: relative; }
</style>
</head>
<body data-theme="dark">
  <div id="ag-context-meter" data-theme="dark" style="--ag-host-bg:#201e1c;--ag-host-card:#282522;--ag-host-surface:#2f2b27;--ag-host-surface-inset:#181614;--ag-host-fg:#f4f4f5;--ag-host-fg-secondary:#d4d4d8;--ag-host-fg-muted:#a1a1aa;--ag-host-border:rgba(255,255,255,0.09);"></div>
  <div class="agy-shell">
    <div class="titlebar shrink-0" data-testid="title-menu-bar"></div>
    <div class="workspace-row">
      <aside id="host-left-sidebar" data-testid="left-sidebar">
        <div id="nav-items">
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
      const MOCK_BASE = ${JSON.stringify(mockApiBase)};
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
      const threads = [
        {
          number: 161, kind: 'issue', state: 'open', rawState: 'open', isPinned: true,
          title: 'General Lounge #161',
          body: 'Pinned hall',
          author: 'elviscjn-cjn', authorAssociation: 'OWNER', labels: [],
          commentsCount: 24, reactions: { '+1': 4, heart: 2 }, reactionsCount: 6,
          createdMs: nowMs - 86400_000, updatedMs: nowMs - 10_000,
          htmlUrl: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/161'
        }
      ];
      for (let i = 1; i <= 134; i += 1) {
        const num = 500 - i;
        const isPr = i % 3 === 0;
        threads.push({
          number: num, kind: isPr ? 'pr' : 'issue', state: i % 4 === 0 ? 'closed' : 'open',
          rawState: i % 4 === 0 ? 'closed' : 'open', isPinned: false,
          title: (isPr ? 'PR ' : 'Issue ') + '#' + num + ' bulk item',
          body: 'Body for #' + num, author: 'user_' + i, authorAssociation: 'NONE', labels: [],
          commentsCount: 1, reactions: { '+1': 1 }, reactionsCount: 1,
          createdMs: nowMs - (i + 2) * 3600_000, updatedMs: nowMs - i * 60_000,
          htmlUrl: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/' + (isPr ? 'pull' : 'issues') + '/' + num
        });
      }

      const comments161 = [];
      for (let k = 1; k <= 24; k += 1) {
        const richBody = k === 24
          ? [
              'GFM showcase with **bold** and @elviscjn-cjn and #499',
              '',
              '![demo gif](' + MOCK_BASE + '/assets/demo.gif)',
              '',
              '<img src="' + MOCK_BASE + '/assets/shot.png" width="320" alt="shot">',
              '',
              'https://github.com/user-attachments/assets/11111111-2222-3333-4444-555555555555',
              '',
              '> Quoted context line from previous floor',
              '',
              '\`\`\`js',
              'const ok = true;',
              '\`\`\`',
              '',
              '- [x] Custom dark checkbox task',
              '',
              '| ColA | ColB |',
              '| --- | --- |',
              '| V1 | V2 |'
            ].join('\\n')
          : ('Long scroll filler comment floor #' + k + ' line A\\nLine B extra height for realistic scroll testing in thread #161.');
        comments161.push({
          id: 'gh-' + (920000 + k),
          commentId: 920000 + k,
          threadNumber: 161,
          floor: k,
          author: k === 24 ? 'gfm_tester' : ('member_' + k),
          authorAssociation: 'NONE',
          createdMs: nowMs - (30 - k) * 60_000,
          body: richBody,
          htmlUrl: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/161#issuecomment-' + (920000 + k),
          reactions: { '+1': k === 24 ? 2 : 0, rocket: k === 24 ? 1 : 0 },
          reactionsCount: k === 24 ? 3 : 0
        });
      }

      const calls = [];
      let nextNewIssueNum = 600;

      window.__AGContextMeterHostTransport = {
        capabilities: { communitySubmit: true, openExternal: true },
        invoke: async (route, body = {}) => {
          calls.push({ route, body });
          if (route === '/community-lounge-feed') {
            if (body.mode === 'thread') {
              const num = Number(body.number);
              const th = threads.find((x) => x.number === num) || threads[0];
              return {
                ok: true, mode: 'thread', number: num, syncedAt: Date.now(), authReady: true, authLogin: 'elvis',
                totalComments: num === 161 ? comments161.length : 1,
                thread: th,
                comments: num === 161 ? comments161 : [{
                  id: 'gh-99' + num, commentId: 99000 + num, threadNumber: num, floor: 1,
                  author: 'tester', createdMs: nowMs - 5000, body: 'Hello from #' + num,
                  htmlUrl: th.htmlUrl + '#issuecomment-1', reactions: { '+1': 0 }, reactionsCount: 0
                }]
              };
            }
            return {
              ok: true, mode: 'index', syncedAt: Date.now(), authReady: true, authLogin: 'elvis',
              openIssuesCount: threads.filter((x) => x.kind === 'issue' && x.rawState === 'open').length,
              openPrsCount: threads.filter((x) => x.kind === 'pr' && x.rawState === 'open').length,
              threads,
              recentComments: comments161.slice(-10)
            };
          }
          if (route === '/community-lounge-comment') {
            if (body.action === 'react') {
              return { ok: true, action: 'react', content: body.content };
            }
            const cid = 950000 + calls.length;
            const c = {
              id: 'gh-' + cid, commentId: cid, threadNumber: Number(body.number || 161),
              author: 'elvis', createdMs: Date.now(), body: body.body,
              htmlUrl: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/161#issuecomment-' + cid,
              reactions: { '+1': 0 }, reactionsCount: 0
            };
            if (Number(body.number || 161) === 161) comments161.push({ ...c, floor: comments161.length + 1 });
            return { ok: true, number: Number(body.number || 161), comment: c };
          }
          if (route === '/community-submit-issue') {
            const num = ++nextNewIssueNum;
            const item = {
              number: num, kind: 'issue', state: 'open', rawState: 'open', isPinned: false,
              title: body.title, body: body.body || '', author: 'elvis', authorAssociation: 'OWNER',
              labels: [], commentsCount: 0, reactions: { '+1': 0 }, reactionsCount: 0,
              createdMs: Date.now(), updatedMs: Date.now(),
              htmlUrl: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/' + num
            };
            threads.splice(1, 0, item);
            return { ok: true, number: num, url: item.htmlUrl, title: item.title, author: 'elvis' };
          }
          return { ok: true };
        }
      };

      const ctrl = AGCommunityLounge.createCommunityLoungeController({
        document, window, lang: 'zh-CN', version: '1.1.3',
        t: (k, vars, l) => window.__TEST_I18N__.tForLang(l || 'zh-CN', k, vars)
      });
      ctrl.syncMount('zh-CN');
      ctrl.openFullPage();
      const page = document.getElementById('ag-community-lounge-page');
      await waitUntil(() => page.querySelectorAll('.ag-cl-thread-card').length === 80 && page.querySelector('[data-msg-id="gh-920024"]'));

      // 验收 1：主题色对齐宿主 --ag-host-bg / --ag-host-card 并毫秒响应主题切换
      assert(getComputedStyle(page).backgroundColor === 'rgb(32, 30, 28)', '页面大背景必须精确对齐宿主 --ag-host-bg #201e1c，实得: ' + getComputedStyle(page).backgroundColor);
      document.getElementById('ag-context-meter').style.setProperty('--ag-host-bg', '#181818');
      window.dispatchEvent(new CustomEvent('ag-host-theme-palette-change'));
      assert(getComputedStyle(page).backgroundColor === 'rgb(24, 24, 24)', '宿主主题变更后必须同步更新为 #181818，实得: ' + getComputedStyle(page).backgroundColor);

      // 验收 5：顶部社区定位导语横幅默认展示、可收起与重展开
      const banner = page.querySelector('[data-ag-community-banner="true"]');
      assert(banner && !banner.hidden, '顶部社区导语横幅必须默认可见');
      assert(banner.textContent.includes('直接互相交流所有 AI 的使用心得 (不只是 Antigravity)'), '导语内容必须准确传达社区定位');
      page.querySelector('[data-action="dismiss-banner"]').click();
      assert(banner.hidden === true, '点击关闭按钮必须临时收起横幅');
      page.querySelector('[data-action="toggle-banner"]').click();
      assert(banner.hidden === false, '点击顶栏问号必须重新展开横幅');

      // 验收 2：筛选滑块 DOM 持久化，切换标签绝不销毁重建
      const segBefore = page.querySelector('.ag-cl-channel-bar .ag-cl-seg');
      const thumbBefore = segBefore.querySelector('.ag-cl-seg-thumb');
      assert(segBefore && thumbBefore, '必须存在筛选滑块');
      const allCountTxt = segBefore.querySelector('[data-filter-tab="all"] .ag-cl-seg-count').textContent;
      assert(allCountTxt === '135', '全部计数徽章必须统计 100% 全量 135 条，实得: ' + allCountTxt);
      segBefore.querySelector('[data-filter-tab="prs"]').click();
      segBefore.querySelector('[data-filter-tab="issues"]').click();
      segBefore.querySelector('[data-filter-tab="all"]').click();
      assert(page.querySelector('.ag-cl-channel-bar .ag-cl-seg') === segBefore, '点击筛选标签时 .ag-cl-seg 必须是同一个 DOM 实例');
      assert(page.querySelector('.ag-cl-channel-bar .ag-cl-seg-thumb') === thumbBefore, '滑块 thumb 必须保持同一实例零抽搐');
      const activeSegBtn = segBefore.querySelector('.ag-cl-seg-btn.is-active');
      assert(getComputedStyle(activeSegBtn).backgroundColor === 'rgba(0, 0, 0, 0)', '筛选按钮自身不得画背景色，视觉层唯一由滑块承载');

      // 验收 3：跟帖流滚到底部后，后台轮询与点击 Reaction 均绝不回跳到 0
      const detailScroll = page.querySelector('.ag-cl-detail-scroll');
      assert(detailScroll && detailScroll.scrollHeight > detailScroll.clientHeight + 250, '测试楼层总高度必须足够滚动');
      detailScroll.scrollTop = 320;
      assert(detailScroll.scrollTop > 200, '滚动前 scrollTop 必须 > 200');
      await ctrl.syncHubIndex({ force: true });
      await ctrl.loadThread(161, { force: true });
      assert(page.querySelector('.ag-cl-detail-scroll') === detailScroll, '后台同步后滚动容器必须保持同一 DOM 实例');
      assert(detailScroll.scrollTop >= 300, '后台同步后 scrollTop 绝不可回跳到 0，实得: ' + detailScroll.scrollTop);

      // 点击最后一层 Reaction (+1)，确认双向同步、计数 +1 且 scrollTop 纹丝不动
      const reactBtn = page.querySelector('[data-msg-id="gh-920024"] [data-react-content="+1"]');
      assert(reactBtn && reactBtn.querySelector('.ag-cl-react-count').textContent === '2', '第 24 层初始 +1 反应数应为 2');
      reactBtn.click();
      await waitUntil(() => calls.some((c) => c.route === '/community-lounge-comment' && c.body.action === 'react' && c.body.content === '+1'));
      assert(reactBtn.querySelector('.ag-cl-react-count').textContent === '3', '点击 Reaction 后计数必须乐观 +1');
      assert(detailScroll.scrollTop >= 300, '点击 Reaction 后 scrollTop 绝不可回跳到 0，实得: ' + detailScroll.scrollTop);

      // 验收 8：GFM 图片/GIF/附件/代码块/引用块/自绘任务清单/表格 + 灯箱放大与 Esc 关闭 + Quote 引用 + Write/Preview + 贴图工具条
      const floor24 = page.querySelector('[data-msg-id="gh-920024"]');
      const mediaImgs = Array.from(floor24.querySelectorAll('img.ag-cl-md-media'));
      assert(mediaImgs.length === 3, '第 24 层必须真实渲染出 3 张图片/GIF/GitHub 附件，实得: ' + mediaImgs.length);
      assert(mediaImgs.some((im) => im.src.includes('demo.gif')), '必须真实渲染 GIF 动图');
      assert(mediaImgs.some((im) => im.src.includes('github.com/user-attachments/assets/11111111')), '必须真实渲染 GitHub 附件裸链接图片');
      assert(Boolean(floor24.querySelector('pre code')), '必须渲染围栏代码块');
      assert(Boolean(floor24.querySelector('blockquote.ag-cl-md-quote')), '必须渲染引用块');
      assert(Boolean(floor24.querySelector('table.ag-cl-md-table')), '必须渲染 GFM 表格');
      assert(Boolean(floor24.querySelector('.ag-cl-md-task-box.is-checked')), '必须渲染自绘深碳任务清单框');
      assert(document.querySelectorAll('input[type="checkbox"]').length === 0, '全页绝不得出现任何原生 checkbox');

      // 点击 GIF 图片打开高清灯箱，按 Esc 仅关闭灯箱不关闭社区页
      mediaImgs[0].click();
      const lightbox = page.querySelector('[data-ag-lightbox="true"]');
      assert(lightbox && !lightbox.hidden && lightbox.querySelector('img').src.includes('demo.gif'), '点击图片/GIF 必须弹出高清灯箱');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      assert(lightbox.hidden === true && !page.hidden, '按 Esc 必须仅关闭灯箱并停留在社区页');

      // Quote 引用回复 + 贴图工具条 + Write/Preview 实时预览
      floor24.querySelector('[data-action="quote-reply"]').click();
      const editorTa = page.querySelector('.ag-cl-composer .ag-cl-input');
      assert(editorTa.value.startsWith('> @gfm_tester:'), '点击引用回复必须自动填充 Quote 引用前缀');
      page.querySelector('[data-action="toggle-insert-media"]').click();
      const urlBox = page.querySelector('[data-field="insert-media-url"]');
      urlBox.value = MOCK_BASE + '/assets/demo.gif';
      page.querySelector('[data-action="apply-insert-media"]').click();
      assert(editorTa.value.includes('demo.gif'), '贴图工具条必须向编辑器插入 Markdown 图片语法');
      page.querySelector('[data-composer-mode="preview"]').click();
      const previewEl = page.querySelector('[data-ag-composer-preview="true"]');
      assert(!previewEl.hidden && previewEl.querySelector('img.ag-cl-md-media'), '切换 Preview 必须实时预览出图片/GIF');
      page.querySelector('[data-composer-mode="write"]').click();

      // 验收 7：去 mask-image + 弹幕调速 0.5x~2.0x + 上弹幕引导 + 直接发弹幕
      const laneEl = page.querySelector('.ag-cl-b-lane');
      assert(laneEl && getComputedStyle(laneEl).maskImage === 'none' && getComputedStyle(laneEl).webkitMaskImage === 'none', '弹幕轨道必须彻底去除 mask-image');
      assert(page.querySelector('[data-ag-danmaku-guide="true"]').textContent.includes('如何上弹幕'), '弹幕舞台必须展示上弹幕引导说明');
      page.querySelector('[data-ticker-speed="2"]').click();
      assert(page.querySelector('[data-ticker-speed="2"]').classList.contains('is-active'), '2.0x 速度胶囊必须高亮');
      assert(page.querySelector('.ag-cl-marquee-track').getAttribute('data-ticker-rate') === '2', '弹幕轨道速率必须同步为 2.0x');
      page.querySelector('[data-ticker-speed="0.5"]').click();
      assert(page.querySelector('.ag-cl-marquee-track').getAttribute('data-ticker-rate') === '0.5', '弹幕轨道速率必须同步为 0.5x');

      const dmInput = page.querySelector('[data-action="danmaku-input"]');
      dmInput.value = '直发一条测试弹幕上屏！';
      dmInput.dispatchEvent(new Event('input', { bubbles: true }));
      page.querySelector('[data-ag-danmaku-bar="true"]').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await waitUntil(() => page.querySelector('[data-danmaku-shot="true"]') && calls.some((c) => c.route === '/community-lounge-comment' && c.body.number === 161 && typeof c.body.body === 'string' && c.body.body.includes('直发一条测试弹幕')));

      // 验收 6：左栏渐进加载全量 135 条 + 极速仅标题 1 秒创建 Issue
      page.querySelector('[data-action="load-more-threads"]').click();
      assert(page.querySelectorAll('.ag-cl-thread-card').length === 135, '点击加载更多后必须完整展示全部 135 条 Issues & PRs');
      const quickInput = page.querySelector('[data-action="quick-new-topic-input"]');
      quickInput.value = '极速单标题直开新话题测试';
      quickInput.dispatchEvent(new Event('input', { bubbles: true }));
      page.querySelector('[data-ag-quick-topic-bar="true"]').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await waitUntil(() => page.querySelector('[data-active-thread-number="601"]') && page.querySelector('[data-thread-number="601"]'));
      assert(calls.some((c) => c.route === '/community-submit-issue' && c.body.title === '极速单标题直开新话题测试' && c.body.body === '' && c.body.minimalTitleOnly === true), '极速开帖必须仅凭标题零正文直接创建 Issue');

      // 验收 4：完整抽屉零原生 checkbox，自绘深碳勾选框可交互切换
      page.querySelector('[data-action="open-new-issue-drawer"]').click();
      const customCb = page.querySelector('button[role="checkbox"].ag-cl-checkbox');
      assert(customCb && customCb.getAttribute('aria-checked') === 'true', '新建话题抽屉必须使用自绘深碳勾选框');
      customCb.click();
      assert(customCb.getAttribute('aria-checked') === 'false', '点击自绘勾选框必须切换 aria-checked');
      assert(document.querySelectorAll('input[type="checkbox"]').length === 0, '新建话题抽屉不得存在原生 checkbox');
      page.querySelector('[data-action="open-new-pr-drawer"]').click();
      assert(document.querySelectorAll('input[type="checkbox"]').length === 0, '提交 PR 抽屉不得存在原生 checkbox');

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
  assert.equal(body, 'PASS', `旗舰 8 项 Chromium E2E 失败: ${body}`);
});
