'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const {
  COMMUNITY_REPO_FULL,
  COMMUNITY_LOUNGE_ISSUE_NUMBER,
  clearCommunityLoungeFeedCache,
  clearCommunitySubmitCapabilityCache,
  fetchCommunityLoungeFeed,
  submitCommunityLoungeComment,
  submitCommunityIssue,
  submitCommunityPr
} = require('../lib/meter-community-submit.js');

/**
 * 构建支持全仓库 Issues + PRs 列表、单帖详情、多页评论、跨帖评论与发帖写入的本地 Mock GitHub REST 服务。
 */
function createMockGithubHubServer() {
  const baseTs = Date.UTC(2026, 11, 20, 8, 0, 0);

  const issue463Comments = [];
  for (let i = 1; i <= 112; i += 1) {
    issue463Comments.push({
      id: 463000 + i,
      user: {
        login: i === 112 ? 'elviscjn-cjn' : `thread_dev_${i}`,
        avatar_url: `https://avatars.githubusercontent.com/u/${4630 + i}?v=4`
      },
      author_association: i === 112 ? 'OWNER' : 'CONTRIBUTOR',
      created_at: new Date(baseTs + i * 60_000).toISOString(),
      body: `Thread #463 real comment floor #${i}`,
      html_url: `https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/463#issuecomment-${463000 + i}`,
      issue_url: 'https://api.github.com/repos/elviscjn-cjn/antigravity-context-viewer/issues/463',
      reactions: { total_count: i === 112 ? 5 : (i % 3) }
    });
  }

  const pr473Comments = [
    {
      id: 473001,
      user: { login: 'reviewer_a', avatar_url: 'https://avatars.githubusercontent.com/u/7001?v=4' },
      author_association: 'COLLABORATOR',
      created_at: new Date(baseTs + 10 * 60_000).toISOString(),
      body: 'Checked diff on PR #473, looks clean.',
      html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/473#issuecomment-473001',
      issue_url: 'https://api.github.com/repos/elviscjn-cjn/antigravity-context-viewer/issues/473',
      reactions: { '+1': 2, rocket: 1 }
    },
    {
      id: 473002,
      user: { login: 'elviscjn-cjn', avatar_url: 'https://avatars.githubusercontent.com/u/7002?v=4' },
      author_association: 'OWNER',
      created_at: new Date(baseTs + 20 * 60_000).toISOString(),
      body: 'Merged into main, thanks!',
      html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/473#issuecomment-473002',
      issue_url: 'https://api.github.com/repos/elviscjn-cjn/antigravity-context-viewer/issues/473',
      reactions: { total_count: 4 }
    }
  ];

  const issue161Comments = [
    {
      id: 161001,
      user: { login: 'guest_161', avatar_url: 'https://avatars.githubusercontent.com/u/1611?v=4' },
      author_association: 'NONE',
      created_at: new Date(baseTs + 5 * 60_000).toISOString(),
      body: 'Hello from pinned lobby #161!',
      html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/161#issuecomment-161001',
      issue_url: 'https://api.github.com/repos/elviscjn-cjn/antigravity-context-viewer/issues/161',
      reactions: { total_count: 1 }
    }
  ];

  const commentsByNumber = new Map([
    [161, issue161Comments],
    [463, issue463Comments],
    [473, pr473Comments]
  ]);

  const issuesMap = new Map([
    [161, {
      number: 161,
      state: 'open',
      title: 'Community Guestbook & General Hub',
      body: 'Welcome to the pinned lobby.\nLine two of #161 body.',
      user: { login: 'elviscjn-cjn', avatar_url: 'https://avatars.githubusercontent.com/u/1?v=4' },
      author_association: 'OWNER',
      labels: [{ name: 'community', color: '0e8a16' }],
      comments: issue161Comments.length,
      reactions: { total_count: 18 },
      created_at: new Date(baseTs - 86400_000).toISOString(),
      updated_at: new Date(baseTs + 5 * 60_000).toISOString(),
      html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/161'
    }],
    [463, {
      number: 463,
      state: 'open',
      title: '[Feature] Native two-way GitHub Issues & PRs hub',
      body: 'Let users browse all Issues and PRs inside the viewer.\nSupports real-time reply.',
      user: { login: 'alice_dev', avatar_url: 'https://avatars.githubusercontent.com/u/463?v=4' },
      author_association: 'CONTRIBUTOR',
      labels: [{ name: 'enhancement', color: '#a2eeef' }, 'ui'],
      comments: issue463Comments.length,
      reactions: { '+1': 4, heart: 2, hooray: 1, rocket: 3 },
      created_at: new Date(baseTs - 3600_000).toISOString(),
      updated_at: new Date(baseTs + 200 * 60_000).toISOString(),
      html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/463'
    }],
    [471, {
      number: 471,
      state: 'closed',
      title: '[Bug] Left sidebar rescue icon alignment gap',
      body: 'Fixed the 2px gap on Windows.',
      user: { login: 'bob_qa', avatar_url: 'https://avatars.githubusercontent.com/u/471?v=4' },
      author_association: 'NONE',
      labels: [{ name: 'bug', color: 'd73a4a' }],
      comments: 3,
      reactions: { total_count: 2 },
      created_at: new Date(baseTs - 7200_000).toISOString(),
      updated_at: new Date(baseTs + 90 * 60_000).toISOString(),
      html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/471'
    }],
    [454, {
      number: 454,
      state: 'open',
      title: 'feat(quota): refine 5H pacing tooltip',
      body: 'Open PR ready for review.',
      user: { login: 'carol_pr', avatar_url: 'https://avatars.githubusercontent.com/u/454?v=4' },
      author_association: 'CONTRIBUTOR',
      labels: [{ name: 'pr', color: '5319e7' }],
      comments: 2,
      reactions: { total_count: 1 },
      created_at: new Date(baseTs - 5400_000).toISOString(),
      updated_at: new Date(baseTs + 180 * 60_000).toISOString(),
      html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/454',
      pull_request: { url: 'https://api.github.com/repos/elviscjn-cjn/antigravity-context-viewer/pulls/454' }
    }],
    [475, {
      number: 475,
      state: 'open',
      draft: true,
      title: 'WIP: experimental WebGPU canvas mode',
      body: 'Draft PR exploring WebGPU rendering.',
      user: { login: 'dave_wip', avatar_url: 'https://avatars.githubusercontent.com/u/475?v=4' },
      author_association: 'FIRST_TIME_CONTRIBUTOR',
      labels: [],
      comments: 0,
      reactions: { total_count: 0 },
      created_at: new Date(baseTs - 1800_000).toISOString(),
      updated_at: new Date(baseTs + 150 * 60_000).toISOString(),
      html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/475',
      pull_request: { url: 'https://api.github.com/repos/elviscjn-cjn/antigravity-context-viewer/pulls/475' }
    }],
    [473, {
      number: 473,
      state: 'closed',
      title: 'feat(hub): add full two-way GitHub hub backend',
      body: 'Adds mode:index, mode:thread and per-thread commenting.',
      user: { login: 'elviscjn-cjn', avatar_url: 'https://avatars.githubusercontent.com/u/1?v=4' },
      author_association: 'OWNER',
      labels: [{ name: 'backend', color: '1d76db' }],
      comments: pr473Comments.length,
      reactions: { total_count: 9 },
      created_at: new Date(baseTs - 2400_000).toISOString(),
      updated_at: new Date(baseTs + 190 * 60_000).toISOString(),
      html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/473',
      pull_request: { url: 'https://api.github.com/repos/elviscjn-cjn/antigravity-context-viewer/pulls/473' }
    }]
  ]);

  const pullsMap = new Map([
    [454, {
      number: 454,
      state: 'open',
      draft: false,
      merged: false,
      merged_at: null,
      head: { label: 'carol_pr:feat/quota-tooltip', ref: 'feat/quota-tooltip' },
      base: { ref: 'main' },
      additions: 42,
      deletions: 7,
      changed_files: 2,
      mergeable_state: 'clean'
    }],
    [475, {
      number: 475,
      state: 'open',
      draft: true,
      merged: false,
      merged_at: null,
      head: { label: 'dave_wip:exp/webgpu', ref: 'exp/webgpu' },
      base: { ref: 'main' },
      additions: 120,
      deletions: 0,
      changed_files: 4,
      mergeable_state: 'draft'
    }],
    [473, {
      number: 473,
      state: 'closed',
      draft: false,
      merged: true,
      merged_at: new Date(baseTs + 185 * 60_000).toISOString(),
      head: { label: 'elviscjn-cjn:feat/gh-hub-backend', ref: 'feat/gh-hub-backend' },
      base: { ref: 'main' },
      additions: 318,
      deletions: 44,
      changed_files: 5,
      mergeable_state: 'clean'
    }]
  ]);

  const recentRepoComments = [
    pr473Comments[1],
    issue463Comments[issue463Comments.length - 1],
    {
      id: 454001,
      user: { login: 'carol_pr', avatar_url: 'https://avatars.githubusercontent.com/u/454?v=4' },
      author_association: 'CONTRIBUTOR',
      created_at: new Date(baseTs + 181 * 60_000).toISOString(),
      body: 'Pushed tooltip screenshot on PR #454.',
      html_url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/454#issuecomment-454001',
      reactions: { total_count: 1 }
    },
    issue161Comments[0]
  ];

  const state = {
    failPullsList: false,
    omit161InIndexList: true,
    nextCommentSeq: 800000,
    nextIssueSeq: 500,
    versionSeq: 1
  };
  const requests = [];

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
      const rec = {
        method: req.method,
        path: parsed.pathname,
        search: parsed.search,
        params: Object.fromEntries(parsed.searchParams.entries()),
        ifNoneMatch: req.headers['if-none-match'] || '',
        authorization: req.headers.authorization || '',
        body: bodyJson
      };
      requests.push(rec);

      const prefix = `/repos/${COMMUNITY_REPO_FULL}`;

      // 1) GET /issues (index list)
      if (req.method === 'GET' && parsed.pathname === `${prefix}/issues`) {
        const filterState = parsed.searchParams.get('state') || 'all';
        const list = Array.from(issuesMap.values())
          .filter((item) => !(state.omit161InIndexList && item.number === 161))
          .filter((item) => filterState === 'all' || item.state === filterState)
          .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(list));
        return;
      }

      // 2) GET /pulls (PR metadata enrichment)
      if (req.method === 'GET' && parsed.pathname === `${prefix}/pulls`) {
        if (state.failPullsList) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Internal Server Error' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(Array.from(pullsMap.values())));
        return;
      }

      // 3) GET /issues/comments (cross-thread recent comments)
      if (req.method === 'GET' && parsed.pathname === `${prefix}/issues/comments`) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(recentRepoComments));
        return;
      }

      // 4) GET /issues/:number
      const issueMatch = req.method === 'GET' && new RegExp(`^${prefix}/issues/(\\d+)$`).exec(parsed.pathname);
      if (issueMatch) {
        const num = Number(issueMatch[1]);
        const item = issuesMap.get(num);
        if (!item) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Not Found' }));
          return;
        }
        const etag = `W/"issue-${num}-v${state.versionSeq}-${item.comments}"`;
        if (rec.ifNoneMatch && rec.ifNoneMatch === etag) {
          res.writeHead(304, { ETag: etag });
          res.end();
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json', ETag: etag });
        res.end(JSON.stringify(item));
        return;
      }

      // 5) GET /pulls/:number
      const prMatch = req.method === 'GET' && new RegExp(`^${prefix}/pulls/(\\d+)$`).exec(parsed.pathname);
      if (prMatch) {
        const num = Number(prMatch[1]);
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

      // 6) GET /issues/:number/comments
      const commentsGetMatch = req.method === 'GET' && new RegExp(`^${prefix}/issues/(\\d+)/comments$`).exec(parsed.pathname);
      if (commentsGetMatch) {
        const num = Number(commentsGetMatch[1]);
        const list = commentsByNumber.get(num) || [];
        const perPage = Math.max(1, Number(parsed.searchParams.get('per_page')) || 50);
        const page = Math.max(1, Number(parsed.searchParams.get('page')) || 1);
        const start = (page - 1) * perPage;
        const slice = list.slice(start, start + perPage);
        const etag = `W/"comments-${num}-p${page}-v${state.versionSeq}-${list.length}"`;
        if (rec.ifNoneMatch && rec.ifNoneMatch === etag) {
          res.writeHead(304, { ETag: etag });
          res.end();
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json', ETag: etag });
        res.end(JSON.stringify(slice));
        return;
      }

      // 7) POST /issues/:number/comments
      const commentsPostMatch = req.method === 'POST' && new RegExp(`^${prefix}/issues/(\\d+)/comments$`).exec(parsed.pathname);
      if (commentsPostMatch) {
        if (!rec.authorization.startsWith('Bearer ')) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Requires authentication' }));
          return;
        }
        const num = Number(commentsPostMatch[1]);
        const item = issuesMap.get(num);
        if (!item) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Not Found' }));
          return;
        }
        const commentId = ++state.nextCommentSeq;
        const isPr = Boolean(item.pull_request);
        const created = {
          id: commentId,
          user: { login: 'verified_elvis', avatar_url: 'https://avatars.githubusercontent.com/u/999?v=4' },
          author_association: 'OWNER',
          created_at: new Date(baseTs + 300 * 60_000 + commentId).toISOString(),
          body: String(bodyJson?.body || ''),
          html_url: `https://github.com/${COMMUNITY_REPO_FULL}/${isPr ? 'pull' : 'issues'}/${num}#issuecomment-${commentId}`,
          issue_url: `https://api.github.com/repos/${COMMUNITY_REPO_FULL}/issues/${num}`,
          reactions: { total_count: 0 }
        };
        if (!commentsByNumber.has(num)) commentsByNumber.set(num, []);
        commentsByNumber.get(num).push(created);
        item.comments = commentsByNumber.get(num).length;
        item.updated_at = created.created_at;
        recentRepoComments.unshift(created);
        state.versionSeq += 1;
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(created));
        return;
      }

      // 8) POST /issues (create new issue)
      if (req.method === 'POST' && parsed.pathname === `${prefix}/issues`) {
        if (!rec.authorization.startsWith('Bearer ')) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Requires authentication' }));
          return;
        }
        const num = ++state.nextIssueSeq;
        const created = {
          number: num,
          state: 'open',
          title: String(bodyJson?.title || ''),
          body: String(bodyJson?.body || ''),
          user: { login: 'verified_elvis', avatar_url: 'https://avatars.githubusercontent.com/u/999?v=4' },
          author_association: 'OWNER',
          labels: [],
          comments: 0,
          reactions: { total_count: 0 },
          created_at: new Date(baseTs + 400 * 60_000).toISOString(),
          updated_at: new Date(baseTs + 400 * 60_000).toISOString(),
          html_url: `https://github.com/${COMMUNITY_REPO_FULL}/issues/${num}`
        };
        issuesMap.set(num, created);
        state.versionSeq += 1;
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(created));
        return;
      }

      // 9) POST /pulls (create new PR)
      if (req.method === 'POST' && parsed.pathname === `${prefix}/pulls`) {
        if (!rec.authorization.startsWith('Bearer ')) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Requires authentication' }));
          return;
        }
        const num = ++state.nextIssueSeq;
        const createdPr = {
          number: num,
          state: 'open',
          draft: false,
          merged: false,
          merged_at: null,
          title: String(bodyJson?.title || ''),
          body: String(bodyJson?.body || ''),
          head: { label: String(bodyJson?.head || ''), ref: String(bodyJson?.head || '').split(':')[1] || '' },
          base: { ref: String(bodyJson?.base || 'main') },
          html_url: `https://github.com/${COMMUNITY_REPO_FULL}/pull/${num}`
        };
        pullsMap.set(num, createdPr);
        issuesMap.set(num, {
          number: num,
          state: 'open',
          title: createdPr.title,
          body: createdPr.body,
          user: { login: 'verified_elvis', avatar_url: 'https://avatars.githubusercontent.com/u/999?v=4' },
          author_association: 'OWNER',
          labels: [],
          comments: 0,
          reactions: { total_count: 0 },
          created_at: new Date(baseTs + 410 * 60_000).toISOString(),
          updated_at: new Date(baseTs + 410 * 60_000).toISOString(),
          html_url: createdPr.html_url,
          pull_request: { url: `https://api.github.com/repos/${COMMUNITY_REPO_FULL}/pulls/${num}` }
        });
        state.versionSeq += 1;
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(createdPr));
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Not Found' }));
    });
  });

  return { server, requests, state, issuesMap, pullsMap, commentsByNumber };
}

test('1. mode:index 并行同步全仓库 Issues + PRs（open/closed/draft/merged）、自动补拉置顶 #161、解析跨帖最新评论及 20s 缓存策略', async (t) => {
  clearCommunityLoungeFeedCache();
  clearCommunitySubmitCapabilityCache();

  const mock = createMockGithubHubServer();
  await new Promise((resolve) => mock.server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => mock.server.close(resolve)));

  const apiBaseUrl = `http://127.0.0.1:${mock.server.address().port}`;
  const baseOpts = {
    apiBaseUrl,
    useProxy: false,
    disableOAuthFileStore: true,
    skipGhAuthLookup: true,
    ghAvailable: false,
    ghRunner: async () => ({ ok: false, code: 1, stdout: '', stderr: 'no gh' })
  };

  // 默认未传 mode 与 number 时自动走 mode: 'index'
  const res1 = await fetchCommunityLoungeFeed({}, { ...baseOpts, nowMs: 1_000_000 });
  assert.equal(res1.ok, true);
  assert.equal(res1.mode, 'index');
  assert.equal(res1.repo, COMMUNITY_REPO_FULL);
  assert.equal(res1.fromCache, false);
  assert.equal(res1.syncedAt, 1_000_000);
  assert.equal(res1.openIssuesCount, 2, '开放中的 Issue 应为 #161 与 #463 共 2 个');
  assert.equal(res1.openPrsCount, 2, '开放中的 PR 应为 #454 与 #475 共 2 个');
  assert.equal(res1.threads.length, 6, '5 条列表 + 补拉置顶的 #161 共 6 条');

  // #161 必须自动补拉并排在首位且 isPinned: true
  assert.equal(res1.threads[0].number, COMMUNITY_LOUNGE_ISSUE_NUMBER);
  assert.equal(res1.threads[0].isPinned, true);
  assert.equal(res1.threads[0].kind, 'issue');
  assert.equal(res1.threads[0].state, 'open');

  // 逐条核验 open Issue、closed Issue、open PR、draft PR、merged PR 归一化字段
  const byNum = new Map(res1.threads.map((item) => [item.number, item]));

  const t463 = byNum.get(463);
  assert.equal(t463.kind, 'issue');
  assert.equal(t463.state, 'open');
  assert.equal(t463.rawState, 'open');
  assert.equal(t463.draft, false);
  assert.equal(t463.merged, false);
  assert.equal(t463.isPinned, false);
  assert.equal(t463.author, 'alice_dev');
  assert.equal(t463.commentsCount, 112);
  assert.equal(t463.reactionsCount, 10, '应累加 +1/heart/hooray/rocket 反应数');
  assert.deepEqual(t463.labels, [
    { name: 'enhancement', color: 'a2eeef' },
    { name: 'ui', color: '5f8de8' }
  ]);
  assert.ok(!t463.bodyPreview.includes('\n'), 'bodyPreview 必须折叠换行为单行');

  const t471 = byNum.get(471);
  assert.equal(t471.kind, 'issue');
  assert.equal(t471.state, 'closed');
  assert.equal(t471.rawState, 'closed');

  const t454 = byNum.get(454);
  assert.equal(t454.kind, 'pr');
  assert.equal(t454.state, 'open');
  assert.equal(t454.draft, false);
  assert.equal(t454.merged, false);
  assert.equal(t454.headLabel, 'carol_pr:feat/quota-tooltip');
  assert.equal(t454.baseRef, 'main');

  const t475 = byNum.get(475);
  assert.equal(t475.kind, 'pr');
  assert.equal(t475.state, 'draft');
  assert.equal(t475.rawState, 'open');
  assert.equal(t475.draft, true);
  assert.equal(t475.merged, false);
  assert.equal(t475.headLabel, 'dave_wip:exp/webgpu');

  const t473 = byNum.get(473);
  assert.equal(t473.kind, 'pr');
  assert.equal(t473.state, 'merged');
  assert.equal(t473.rawState, 'closed');
  assert.equal(t473.draft, false);
  assert.equal(t473.merged, true);
  assert.ok(t473.mergedAt, 'merged PR 应携带 mergedAt');
  assert.equal(t473.headLabel, 'elviscjn-cjn:feat/gh-hub-backend');
  assert.equal(t473.baseRef, 'main');

  // 跨帖最新评论流 recentComments 必须精准提取 threadNumber 且与向后兼容字段 comments 一致
  assert.equal(res1.recentComments.length, 4);
  assert.deepEqual(res1.comments, res1.recentComments);
  assert.equal(res1.recentComments.find((c) => c.commentId === 473002).threadNumber, 473);
  assert.equal(res1.recentComments.find((c) => c.commentId === 463112).threadNumber, 463);
  assert.equal(res1.recentComments.find((c) => c.commentId === 454001).threadNumber, 454);
  assert.equal(res1.recentComments.find((c) => c.commentId === 161001).threadNumber, 161);

  // 20 秒缓存命中测试：18 秒内直接命中缓存，不增加 HTTP 请求
  const reqCountAfterFirst = mock.requests.length;
  const resCached = await fetchCommunityLoungeFeed({ mode: 'index' }, { ...baseOpts, nowMs: 1_018_000 });
  assert.equal(resCached.ok, true);
  assert.equal(resCached.fromCache, true);
  assert.equal(mock.requests.length, reqCountAfterFirst);

  // force: true 穿透缓存，同时测试 perPage 边界夹紧 [10, 50]
  const resForced = await fetchCommunityLoungeFeed({ mode: 'index', perPage: 99, force: true }, { ...baseOpts, nowMs: 1_018_500 });
  assert.equal(resForced.ok, true);
  assert.equal(resForced.fromCache, false);
  const lastIssuesReq = [...mock.requests].reverse().find((r) => r.path.endsWith('/issues'));
  assert.equal(lastIssuesReq.params.per_page, '50', 'perPage 超出 50 时必须夹紧到 50');

  // /pulls 失败时优雅回退，不阻塞主列表
  mock.state.failPullsList = true;
  const resDegraded = await fetchCommunityLoungeFeed({ mode: 'index', state: 'open', perPage: 5, force: true }, { ...baseOpts, nowMs: 1_050_000 });
  assert.equal(resDegraded.ok, true);
  assert.ok(resDegraded.threads.some((item) => item.number === 463));
  assert.ok(resDegraded.threads.some((item) => item.number === 475 && item.state === 'draft'));
  const clampedIssuesReq = [...mock.requests].reverse().find((r) => r.path.endsWith('/issues'));
  assert.equal(clampedIssuesReq.params.per_page, '10', 'perPage 小于 10 时必须夹紧到 10');
  assert.equal(clampedIssuesReq.params.state, 'open');
  mock.state.failPullsList = false;
});

test('2. mode:thread 精准获取指定 Issue 多页最新 60 条评论与 PR 详情（additions/deletions/changedFiles/headLabel）及非法编号校验', async (t) => {
  clearCommunityLoungeFeedCache();
  clearCommunitySubmitCapabilityCache();

  const mock = createMockGithubHubServer();
  await new Promise((resolve) => mock.server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => mock.server.close(resolve)));

  const apiBaseUrl = `http://127.0.0.1:${mock.server.address().port}`;
  const baseOpts = {
    apiBaseUrl,
    useProxy: false,
    disableOAuthFileStore: true,
    skipGhAuthLookup: true,
    ghAvailable: false,
    ghRunner: async () => ({ ok: false, code: 1, stdout: '', stderr: 'no gh' })
  };

  // 2.1 不传 mode 仅传 number: 463 自动进入 mode: 'thread'，拉取第 3 页 + 第 2 页并截取最新 60 条按时间升序返回
  const issueThread = await fetchCommunityLoungeFeed({ number: 463 }, { ...baseOpts, nowMs: 2_000_000 });
  assert.equal(issueThread.ok, true);
  assert.equal(issueThread.mode, 'thread');
  assert.equal(issueThread.number, 463);
  assert.equal(issueThread.totalComments, 112);
  assert.equal(issueThread.thread.number, 463);
  assert.equal(issueThread.thread.kind, 'issue');
  assert.equal(issueThread.thread.title, '[Feature] Native two-way GitHub Issues & PRs hub');
  assert.equal(issueThread.comments.length, 60, '合并最后一页与倒数第二页后应返回最新 60 条');
  assert.equal(issueThread.comments[0].commentId, 463053, '按升序截取最新 60 条时首条应为第 53 楼');
  assert.equal(issueThread.comments[59].commentId, 463112, '末条应为最新第 112 楼');
  assert.equal(issueThread.comments[59].threadNumber, 463);
  assert.equal(issueThread.comments[59].author, 'elviscjn-cjn');
  assert.equal(issueThread.comments[59].authorAssociation, 'OWNER');
  assert.ok(issueThread.comments[59].htmlUrl.includes('/issues/463#issuecomment-463112'));

  const fetchedPages = mock.requests
    .filter((r) => r.path.endsWith('/issues/463/comments'))
    .map((r) => r.params.page);
  assert.deepEqual(fetchedPages, ['3', '2'], '必须按 lastPage=3 与 lastPage-1=2 拉取最新多页评论');

  // ETag 304 复用验证（15 秒后携带 If-None-Match 命中 304）
  const issue304 = await fetchCommunityLoungeFeed({ mode: 'thread', number: 463 }, { ...baseOpts, nowMs: 2_020_000 });
  assert.equal(issue304.ok, true);
  assert.equal(issue304.fromCache, true);
  assert.equal(issue304.notModified, true);

  // 2.2 拉取指定 PR #473，验证并行请求 /pulls/473 并合并 additions/deletions/changedFiles/headLabel/mergeableState
  const prThread = await fetchCommunityLoungeFeed({ mode: 'thread', number: 473 }, { ...baseOpts, nowMs: 2_000_000 });
  assert.equal(prThread.ok, true);
  assert.equal(prThread.mode, 'thread');
  assert.equal(prThread.number, 473);
  assert.equal(prThread.totalComments, 2);
  assert.equal(prThread.thread.kind, 'pr');
  assert.equal(prThread.thread.state, 'merged');
  assert.equal(prThread.thread.merged, true);
  assert.equal(prThread.thread.draft, false);
  assert.equal(prThread.thread.additions, 318);
  assert.equal(prThread.thread.deletions, 44);
  assert.equal(prThread.thread.changedFiles, 5);
  assert.equal(prThread.thread.changed_files, 5);
  assert.equal(prThread.thread.headLabel, 'elviscjn-cjn:feat/gh-hub-backend');
  assert.equal(prThread.thread.baseRef, 'main');
  assert.equal(prThread.thread.mergeableState, 'clean');
  assert.equal(prThread.thread.mergeable_state, 'clean');
  assert.equal(prThread.comments.length, 2);
  assert.equal(prThread.comments[0].threadNumber, 473);
  assert.equal(prThread.comments[1].threadNumber, 473);
  assert.ok(prThread.comments[1].htmlUrl.includes('/pull/473#issuecomment-473002'));

  // 2.3 非法 number 校验（0、负数、小数、超大数、非数字）
  for (const badNum of [0, -1, 1.5, 1_000_000, 'abc']) {
    const badRes = await fetchCommunityLoungeFeed({ mode: 'thread', number: badNum }, baseOpts);
    assert.equal(badRes.ok, false, `非法编号 ${String(badNum)} 应被拒绝`);
    assert.equal(badRes.reason, 'invalid_number');
  }
});

test('3. submitCommunityLoungeComment 支持任意指定 Issue/PR 直发回帖并清缓存；新建 Issue/PR 同样清缓存并对齐返回字段', async (t) => {
  clearCommunityLoungeFeedCache();
  clearCommunitySubmitCapabilityCache();

  const mock = createMockGithubHubServer();
  await new Promise((resolve) => mock.server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => mock.server.close(resolve)));

  const apiBaseUrl = `http://127.0.0.1:${mock.server.address().port}`;
  const token = 'gho_hubBackendVerifyToken123456';
  const baseOpts = {
    apiBaseUrl,
    useProxy: false,
    disableOAuthFileStore: true,
    skipGhAuthLookup: true,
    ghAvailable: false,
    ghRunner: async () => ({ ok: false, code: 1, stdout: '', stderr: 'no gh' })
  };

  // 先预热 index 和 #473 thread 缓存
  const warmIndex = await fetchCommunityLoungeFeed({ mode: 'index' }, { ...baseOpts, nowMs: 3_000_000 });
  const warmPr = await fetchCommunityLoungeFeed({ mode: 'thread', number: 473 }, { ...baseOpts, nowMs: 3_000_000 });
  assert.equal(warmIndex.fromCache, false);
  assert.equal(warmPr.fromCache, false);

  // 对指定 PR #473 直接发帖评论 'LGTM!'
  const replyRes = await submitCommunityLoungeComment(
    { number: 473, body: 'LGTM!', githubToken: token },
    baseOpts
  );
  assert.equal(replyRes.ok, true);
  assert.equal(replyRes.number, 473);
  assert.equal(replyRes.channel, 'github-api');
  assert.equal(replyRes.comment.threadNumber, 473);
  assert.equal(replyRes.comment.body, 'LGTM!');
  assert.equal(replyRes.comment.author, 'verified_elvis');
  assert.ok(replyRes.comment.htmlUrl.includes('/pull/473#issuecomment-'));

  // 验证发帖接口命中了固定仓库下的 /issues/473/comments
  const postReq = mock.requests.find((r) => r.method === 'POST' && r.path.endsWith('/issues/473/comments'));
  assert.ok(postReq, '必须向固定仓库 /issues/473/comments 发送 POST 请求');
  assert.equal(postReq.body.body, 'LGTM!');

  // 发帖成功后必须清空全部读缓存，同一时间戳再次拉取应穿透缓存并立即拿到最新评论
  const refreshedPr = await fetchCommunityLoungeFeed({ mode: 'thread', number: 473 }, { ...baseOpts, nowMs: 3_001_000 });
  assert.equal(refreshedPr.fromCache, false, '发帖后 thread 缓存必须已被清空');
  assert.equal(refreshedPr.totalComments, 3);
  assert.equal(refreshedPr.comments[refreshedPr.comments.length - 1].body, 'LGTM!');

  const refreshedIndex = await fetchCommunityLoungeFeed({ mode: 'index' }, { ...baseOpts, nowMs: 3_001_000 });
  assert.equal(refreshedIndex.fromCache, false, '发帖后 index 缓存必须已被清空');
  assert.equal(refreshedIndex.recentComments[0].body, 'LGTM!');
  assert.equal(refreshedIndex.recentComments[0].threadNumber, 473);

  // 未传 number 时默认回退 #161
  const default161Res = await submitCommunityLoungeComment(
    { body: 'Default fallback to #161 works!', githubToken: token },
    baseOpts
  );
  assert.equal(default161Res.ok, true);
  assert.equal(default161Res.number, 161);
  assert.equal(default161Res.comment.threadNumber, 161);

  // 非法 number 被拒绝
  const invalidNumComment = await submitCommunityLoungeComment(
    { number: -9, body: 'Should fail', githubToken: token },
    baseOpts
  );
  assert.equal(invalidNumComment.ok, false);
  assert.equal(invalidNumComment.reason, 'invalid_number');

  // gh-cli 通道向任意指定 #463 发帖并清空缓存
  const ghCalls = [];
  await fetchCommunityLoungeFeed({ mode: 'index' }, { ...baseOpts, nowMs: 3_005_000 });
  const ghCommentRes = await submitCommunityLoungeComment(
    { number: 463, body: 'Posted via gh CLI to #463' },
    {
      ...baseOpts,
      ghAvailable: true,
      ghRunner: async (args) => {
        if (args[0] === 'api' && args[1] === 'user') {
          return { ok: true, stdout: 'gh-cli-user\n', stderr: '', code: 0 };
        }
        ghCalls.push(args.slice());
        return {
          ok: true,
          code: 0,
          stderr: '',
          stdout: JSON.stringify({
            id: 999463,
            user: { login: 'gh-cli-user', avatar_url: 'https://avatars.githubusercontent.com/u/888?v=4' },
            author_association: 'CONTRIBUTOR',
            created_at: new Date().toISOString(),
            body: 'Posted via gh CLI to #463',
            html_url: `https://github.com/${COMMUNITY_REPO_FULL}/issues/463#issuecomment-999463`
          })
        };
      }
    }
  );
  assert.equal(ghCommentRes.ok, true);
  assert.equal(ghCommentRes.number, 463);
  assert.equal(ghCommentRes.channel, 'gh-cli');
  assert.equal(ghCommentRes.comment.threadNumber, 463);
  assert.deepEqual(ghCalls[0], [
    'api',
    `repos/${COMMUNITY_REPO_FULL}/issues/463/comments`,
    '-f',
    'body=Posted via gh CLI to #463'
  ]);
  const indexAfterGh = await fetchCommunityLoungeFeed({ mode: 'index' }, { ...baseOpts, nowMs: 3_006_000 });
  assert.equal(indexAfterGh.fromCache, false, 'gh-cli 发帖后也必须清空读缓存');

  // submitCommunityIssue 创建新 Issue 后自动清缓存并返回兼容字段 number/url/title
  const createdIssue = await submitCommunityIssue(
    {
      category: 'discussion',
      title: 'New discussion topic from plugin',
      body: 'Starting a fresh topic directly from Community Hub.',
      githubToken: token
    },
    baseOpts
  );
  assert.equal(createdIssue.ok, true);
  assert.equal(createdIssue.number, createdIssue.issueNumber);
  assert.equal(createdIssue.url, createdIssue.issueUrl);
  assert.equal(createdIssue.title, createdIssue.finalTitle);
  assert.ok(createdIssue.title.startsWith('[Discussion] '));

  const indexAfterNewIssue = await fetchCommunityLoungeFeed({ mode: 'index' }, { ...baseOpts, nowMs: 3_006_500 });
  assert.equal(indexAfterNewIssue.fromCache, false, '新建 Issue 成功后必须清空读缓存');
  assert.ok(indexAfterNewIssue.threads.some((item) => item.number === createdIssue.number));

  // submitCommunityPr 创建新 PR 后自动清缓存并返回兼容字段 number/url/title
  const createdPr = await submitCommunityPr(
    {
      title: 'feat(hub): new pr from plugin',
      head: 'verified_elvis:feat/new-pr',
      base: 'main',
      body: 'Opening PR directly from Community Hub.',
      appendChecklist: true,
      githubToken: token
    },
    baseOpts
  );
  assert.equal(createdPr.ok, true);
  assert.equal(createdPr.number, createdPr.prNumber);
  assert.equal(createdPr.url, createdPr.prUrl);
  assert.equal(createdPr.title, createdPr.finalTitle);

  const indexAfterNewPr = await fetchCommunityLoungeFeed({ mode: 'index' }, { ...baseOpts, nowMs: 3_006_800 });
  assert.equal(indexAfterNewPr.fromCache, false, '新建 PR 成功后必须清空读缓存');
  assert.ok(indexAfterNewPr.threads.some((item) => item.number === createdPr.number && item.kind === 'pr'));
});

test('4. 静态桥接契约核验：main.js 补齐 createLoungeIssue/createLoungePr，live-host 与 meter-main 透传 mode/state/number', () => {
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'main.js'), 'utf8');
  const syncIdx = mainSrc.indexOf('function syncCommunityLounge(');
  assert.ok(syncIdx > 0, 'src/renderer/main.js 必须包含 syncCommunityLounge');
  const syncSlice = mainSrc.slice(syncIdx, syncIdx + 2800);
  assert.ok(syncSlice.includes('createLoungeIssue:'), 'syncCommunityLounge 必须透传 createLoungeIssue');
  assert.ok(syncSlice.includes("liveRoute: '/community-submit-issue'"), 'createLoungeIssue 必须映射到 /community-submit-issue');
  assert.ok(syncSlice.includes('submitCommunityIssue'), 'createLoungeIssue 必须优先桥接 IPC submitCommunityIssue');
  assert.ok(syncSlice.includes('createLoungePr:'), 'syncCommunityLounge 必须透传 createLoungePr');
  assert.ok(syncSlice.includes("liveRoute: '/community-submit-pr'"), 'createLoungePr 必须映射到 /community-submit-pr');
  assert.ok(syncSlice.includes('submitCommunityPr'), 'createLoungePr 必须优先桥接 IPC submitCommunityPr');

  const liveHostSrc = fs.readFileSync(path.join(ROOT, 'lib', 'live-host.js'), 'utf8');
  const liveFeedIdx = liveHostSrc.indexOf("if (routePath === '/community-lounge-feed')");
  assert.ok(liveFeedIdx > 0);
  const liveFeedSlice = liveHostSrc.slice(liveFeedIdx, liveFeedIdx + 900);
  assert.ok(liveFeedSlice.includes('mode:'), 'live-host /community-lounge-feed 必须透传 mode');
  assert.ok(liveFeedSlice.includes('state:'), 'live-host /community-lounge-feed 必须透传 state');
  assert.ok(liveFeedSlice.includes('number:'), 'live-host /community-lounge-feed 必须透传 number');

  const liveCommentIdx = liveHostSrc.indexOf("if (routePath === '/community-lounge-comment')");
  assert.ok(liveCommentIdx > 0);
  const liveCommentSlice = liveHostSrc.slice(liveCommentIdx, liveCommentIdx + 600);
  assert.ok(liveCommentSlice.includes('number:'), 'live-host /community-lounge-comment 必须透传 number');

  const meterMainSrc = fs.readFileSync(path.join(ROOT, 'lib', 'meter-main.js'), 'utf8');
  const ipcFeedIdx = meterMainSrc.indexOf("ipcMain.handle('context-meter:community-lounge-feed'");
  assert.ok(ipcFeedIdx > 0);
  const ipcFeedSlice = meterMainSrc.slice(ipcFeedIdx, ipcFeedIdx + 700);
  assert.ok(ipcFeedSlice.includes('mode:'), 'meter-main community-lounge-feed IPC 必须透传 mode');
  assert.ok(ipcFeedSlice.includes('state:'), 'meter-main community-lounge-feed IPC 必须透传 state');
  assert.ok(ipcFeedSlice.includes('number:'), 'meter-main community-lounge-feed IPC 必须透传 number');

  const ipcCommentIdx = meterMainSrc.indexOf("ipcMain.handle('context-meter:community-lounge-comment'");
  assert.ok(ipcCommentIdx > 0);
  const ipcCommentSlice = meterMainSrc.slice(ipcCommentIdx, ipcCommentIdx + 600);
  assert.ok(ipcCommentSlice.includes('number:'), 'meter-main community-lounge-comment IPC 必须透传 number');
});

test('5. live-host HTTP 端到端路由透传验证：/community-lounge-feed (index/thread) 与 /community-lounge-comment (指定 PR #473)', async (t) => {
  clearCommunityLoungeFeedCache();
  clearCommunitySubmitCapabilityCache();

  const mock = createMockGithubHubServer();
  await new Promise((resolve) => mock.server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => mock.server.close(resolve)));
  const apiBaseUrl = `http://127.0.0.1:${mock.server.address().port}`;

  const liveHost = require('../lib/live-host.js');
  const secret = 'test-gh-hub-live-secret';
  const origin = 'http://127.0.0.1:42998';
  const handler = liveHost.createLiveRequestHandler({
    secret,
    api: { origin, origins: [origin] },
    rootDir: ROOT
  });
  const srv = http.createServer(handler);
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => srv.close(resolve)));
  const port = srv.address().port;

  const postJson = (reqPath, body) => new Promise((resolve, reject) => {
    const raw = JSON.stringify(body || {});
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: reqPath,
      method: 'POST',
      headers: {
        Origin: origin,
        'X-AG-Context-Token': secret,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(raw)
      }
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve({ status: res.statusCode, json: text ? JSON.parse(text) : null });
      });
    });
    req.on('error', reject);
    req.write(raw);
    req.end();
  });

  // 1) POST /community-lounge-feed mode: index
  const idxRes = await postJson('/community-lounge-feed', {
    mode: 'index',
    state: 'all',
    perPage: 30,
    force: true,
    apiBaseUrl
  });
  assert.equal(idxRes.status, 200);
  assert.equal(idxRes.json.ok, true);
  assert.equal(idxRes.json.mode, 'index');
  assert.ok(idxRes.json.threads.some((item) => item.number === 473 && item.kind === 'pr' && item.state === 'merged'));
  assert.ok(idxRes.json.threads[0].number === 161 && idxRes.json.threads[0].isPinned === true);

  // 2) POST /community-lounge-feed mode: thread + number: 473
  const thRes = await postJson('/community-lounge-feed', {
    mode: 'thread',
    number: 473,
    force: true,
    apiBaseUrl
  });
  assert.equal(thRes.status, 200);
  assert.equal(thRes.json.ok, true);
  assert.equal(thRes.json.mode, 'thread');
  assert.equal(thRes.json.number, 473);
  assert.equal(thRes.json.thread.additions, 318);
  assert.equal(thRes.json.thread.changedFiles, 5);

  // 3) POST /community-lounge-comment number: 473
  const cmtRes = await postJson('/community-lounge-comment', {
    number: 473,
    body: 'LGTM via live-host!',
    githubToken: 'gho_liveHostToken1234567890',
    apiBaseUrl
  });
  assert.equal(cmtRes.status, 200);
  assert.equal(cmtRes.json.ok, true);
  assert.equal(cmtRes.json.number, 473);
  assert.equal(cmtRes.json.comment.threadNumber, 473);
  assert.equal(cmtRes.json.comment.body, 'LGTM via live-host!');
});

