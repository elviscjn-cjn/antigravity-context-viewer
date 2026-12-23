'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const {
  COMMUNITY_REPO_FULL,
  COMMUNITY_LOUNGE_ISSUE_NUMBER,
  COMMUNITY_HUB_THREADS_CACHE_FILENAME,
  clearCommunityLoungeFeedCache,
  clearCommunitySubmitCapabilityCache,
  fetchCommunityLoungeFeed,
  submitCommunityLoungeComment,
  submitCommunityIssue,
  submitCommunityPr
} = require('../lib/meter-community-submit.js');

/**
 * 构建支持全仓库多页 Issues + PRs（支持 Link 分页头与 since 增量过滤）、单帖多页全量楼层、
 * 分项 reactions 明细、发帖写入与 Reactions 写入的本地 Mock GitHub REST 服务。
 */
function createMockGithubHubServer(seedOptions = {}) {
  const baseTs = Date.UTC(2026, 11, 20, 8, 0, 0);
  const issue463CommentCount = Number(seedOptions.issue463CommentCount) || 175;
  const extraBulkThreads = Number(seedOptions.extraBulkThreads) || 0;

  const issue463Comments = [];
  for (let i = 1; i <= issue463CommentCount; i += 1) {
    issue463Comments.push({
      id: 463000 + i,
      user: {
        login: i === issue463CommentCount ? 'elviscjn-cjn' : `thread_dev_${i}`,
        avatar_url: `https://avatars.githubusercontent.com/u/${4630 + i}?v=4`
      },
      author_association: i === issue463CommentCount ? 'OWNER' : 'CONTRIBUTOR',
      created_at: new Date(baseTs + i * 60_000).toISOString(),
      body: `Thread #463 real comment floor #${i}`,
      html_url: `https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/463#issuecomment-${463000 + i}`,
      issue_url: 'https://api.github.com/repos/elviscjn-cjn/antigravity-context-viewer/issues/463',
      reactions: i === issue463CommentCount
        ? { '+1': 3, heart: 2, hooray: 1, rocket: 4, eyes: 2, laugh: 1, total_count: 13 }
        : { '+1': i % 3, heart: i % 2, hooray: 0, rocket: 0, eyes: 0, laugh: 0, total_count: (i % 3) + (i % 2) }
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
      reactions: { '+1': 1, total_count: 1 }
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
      reactions: { '+1': 10, heart: 5, rocket: 3, total_count: 18 },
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
      reactions: { '+1': 4, heart: 2, hooray: 1, rocket: 3, eyes: 1, laugh: 2, total_count: 13 },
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
      reactions: { '+1': 2, total_count: 2 },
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
      reactions: { '+1': 1, total_count: 1 },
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
      reactions: { '+1': 6, rocket: 3, total_count: 9 },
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

  // 按需注入大量历史 Issues 与 PRs（用于验证全仓库 >250 条跨多页并发拉取与历史 PR 元数据精确匹配）
  for (let i = 1; i <= extraBulkThreads; i += 1) {
    const num = 1000 + i;
    const isPr = i % 2 === 0;
    const isClosed = i % 3 !== 0;
    const isMerged = isPr && isClosed && (i % 4 === 0);
    const isDraft = isPr && !isClosed && (i % 6 === 0);
    const ts = new Date(baseTs - (i + 50) * 60_000).toISOString();
    const issueRec = {
      number: num,
      state: isClosed ? 'closed' : 'open',
      draft: isDraft,
      title: isPr ? `feat(bulk): historical PR #${num}` : `[Feedback] Historical Issue #${num}`,
      body: `Bulk archive item #${num}`,
      user: { login: `bulk_user_${i}`, avatar_url: `https://avatars.githubusercontent.com/u/${20000 + i}?v=4` },
      author_association: 'NONE',
      labels: [],
      comments: i % 4,
      reactions: { '+1': i % 3, total_count: i % 3 },
      created_at: ts,
      updated_at: ts,
      html_url: `https://github.com/${COMMUNITY_REPO_FULL}/${isPr ? 'pull' : 'issues'}/${num}`,
      ...(isPr ? { pull_request: { url: `https://api.github.com/repos/${COMMUNITY_REPO_FULL}/pulls/${num}` } } : {})
    };
    issuesMap.set(num, issueRec);
    if (isPr) {
      pullsMap.set(num, {
        number: num,
        state: isClosed ? 'closed' : 'open',
        draft: isDraft,
        merged: isMerged,
        merged_at: isMerged ? ts : null,
        head: { label: `bulk_user_${i}:branch-${num}`, ref: `branch-${num}` },
        base: { ref: 'main' },
        additions: 10 + (i % 50),
        deletions: i % 10,
        changed_files: 1 + (i % 5),
        mergeable_state: isDraft ? 'draft' : 'clean'
      });
    }
  }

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
      reactions: { '+1': 1, total_count: 1 }
    },
    issue161Comments[0]
  ];

  const state = {
    failPullsList: false,
    omit161InIndexList: seedOptions.omit161InIndexList !== undefined ? Boolean(seedOptions.omit161InIndexList) : true,
    omitLinkHeader: Boolean(seedOptions.omitLinkHeader),
    nextCommentSeq: 800000,
    nextIssueSeq: 2000,
    nextReactionSeq: 900000,
    versionSeq: 1
  };
  const requests = [];

  const buildLinkHeader = (originBase, pathname, paramsObj, page, totalPages) => {
    if (state.omitLinkHeader || totalPages <= 1) return '';
    const mk = (targetPage, rel) => {
      const usp = new URLSearchParams(paramsObj);
      usp.set('page', String(targetPage));
      return `<${originBase}${pathname}?${usp.toString()}>; rel="${rel}"`;
    };
    const parts = [];
    if (page < totalPages) {
      parts.push(mk(page + 1, 'next'));
      parts.push(mk(totalPages, 'last'));
    }
    if (page > 1) {
      parts.push(mk(1, 'first'));
      parts.push(mk(page - 1, 'prev'));
    }
    return parts.join(', ');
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
      const rec = {
        method: req.method,
        path: parsed.pathname,
        search: parsed.search,
        params: Object.fromEntries(parsed.searchParams.entries()),
        ifNoneMatch: req.headers['if-none-match'] || '',
        authorization: req.headers.authorization || '',
        accept: req.headers.accept || '',
        body: bodyJson
      };
      requests.push(rec);

      const prefix = `/repos/${COMMUNITY_REPO_FULL}`;
      const originBase = `http://127.0.0.1:${server.address().port}`;

      // 1) GET /issues (支持 state、since、per_page、page 与 Link 分页头)
      if (req.method === 'GET' && parsed.pathname === `${prefix}/issues`) {
        const filterState = parsed.searchParams.get('state') || 'all';
        const sinceRaw = parsed.searchParams.get('since') || '';
        const sinceMs = sinceRaw && Number.isFinite(Date.parse(sinceRaw)) ? Date.parse(sinceRaw) : null;
        const perPage = Math.max(1, Number(parsed.searchParams.get('per_page')) || 30);
        const page = Math.max(1, Number(parsed.searchParams.get('page')) || 1);

        const filtered = Array.from(issuesMap.values())
          .filter((item) => !(state.omit161InIndexList && item.number === 161))
          .filter((item) => filterState === 'all' || item.state === filterState)
          .filter((item) => sinceMs === null || Date.parse(item.updated_at) >= sinceMs)
          .sort((a, b) => (Date.parse(b.updated_at) - Date.parse(a.updated_at)) || (b.number - a.number));

        const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
        const start = (page - 1) * perPage;
        const slice = filtered.slice(start, start + perPage);
        const link = buildLinkHeader(originBase, parsed.pathname, rec.params, page, totalPages);
        const headers = { 'Content-Type': 'application/json', ...(link ? { Link: link } : {}) };
        res.writeHead(200, headers);
        res.end(JSON.stringify(slice));
        return;
      }

      // 2) GET /pulls (支持分页与 Link 头)
      if (req.method === 'GET' && parsed.pathname === `${prefix}/pulls`) {
        if (state.failPullsList) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Internal Server Error' }));
          return;
        }
        const perPage = Math.max(1, Number(parsed.searchParams.get('per_page')) || 30);
        const page = Math.max(1, Number(parsed.searchParams.get('page')) || 1);
        const sortedPulls = Array.from(pullsMap.values()).sort((a, b) => {
          const ua = Date.parse(issuesMap.get(a.number)?.updated_at || 0);
          const ub = Date.parse(issuesMap.get(b.number)?.updated_at || 0);
          return (ub - ua) || (b.number - a.number);
        });
        const totalPages = Math.max(1, Math.ceil(sortedPulls.length / perPage));
        const start = (page - 1) * perPage;
        const slice = sortedPulls.slice(start, start + perPage);
        const link = buildLinkHeader(originBase, parsed.pathname, rec.params, page, totalPages);
        const headers = { 'Content-Type': 'application/json', ...(link ? { Link: link } : {}) };
        res.writeHead(200, headers);
        res.end(JSON.stringify(slice));
        return;
      }

      // 3) GET /issues/comments (cross-thread recent comments)
      if (req.method === 'GET' && parsed.pathname === `${prefix}/issues/comments`) {
        const perPage = Math.max(1, Number(parsed.searchParams.get('per_page')) || 35);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(recentRepoComments.slice(0, perPage)));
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
        const etag = `W/"issue-${num}-v${state.versionSeq}-${item.comments}-${item.reactions?.total_count || 0}"`;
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
        const perPage = Math.max(1, Number(parsed.searchParams.get('per_page')) || 100);
        const page = Math.max(1, Number(parsed.searchParams.get('page')) || 1);
        const totalPages = Math.max(1, Math.ceil(list.length / perPage));
        const start = (page - 1) * perPage;
        const slice = list.slice(start, start + perPage);
        const etag = `W/"comments-${num}-p${page}-v${state.versionSeq}-${list.length}"`;
        if (rec.ifNoneMatch && rec.ifNoneMatch === etag) {
          res.writeHead(304, { ETag: etag });
          res.end();
          return;
        }
        const link = buildLinkHeader(originBase, parsed.pathname, rec.params, page, totalPages);
        res.writeHead(200, { 'Content-Type': 'application/json', ETag: etag, ...(link ? { Link: link } : {}) });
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

      // 7b) POST /issues/:number/reactions
      const issueReactMatch = req.method === 'POST' && new RegExp(`^${prefix}/issues/(\\d+)/reactions$`).exec(parsed.pathname);
      if (issueReactMatch) {
        if (!rec.authorization.startsWith('Bearer ')) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Requires authentication' }));
          return;
        }
        const num = Number(issueReactMatch[1]);
        const item = issuesMap.get(num);
        if (!item) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Not Found' }));
          return;
        }
        const content = String(bodyJson?.content || '');
        if (!item.reactions || typeof item.reactions !== 'object') item.reactions = { total_count: 0 };
        item.reactions[content] = Number(item.reactions[content] || 0) + 1;
        item.reactions.total_count = Number(item.reactions.total_count || 0) + 1;
        state.versionSeq += 1;
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: ++state.nextReactionSeq, content }));
        return;
      }

      // 7c) POST /issues/comments/:commentId/reactions
      const commentReactMatch = req.method === 'POST' && new RegExp(`^${prefix}/issues/comments/(\\d+)/reactions$`).exec(parsed.pathname);
      if (commentReactMatch) {
        if (!rec.authorization.startsWith('Bearer ')) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Requires authentication' }));
          return;
        }
        const cid = Number(commentReactMatch[1]);
        let targetComment = null;
        for (const list of commentsByNumber.values()) {
          const hit = list.find((c) => c.id === cid);
          if (hit) {
            targetComment = hit;
            break;
          }
        }
        if (!targetComment) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Not Found' }));
          return;
        }
        const content = String(bodyJson?.content || '');
        if (!targetComment.reactions || typeof targetComment.reactions !== 'object') targetComment.reactions = { total_count: 0 };
        targetComment.reactions[content] = Number(targetComment.reactions[content] || 0) + 1;
        targetComment.reactions.total_count = Number(targetComment.reactions.total_count || 0) + 1;
        state.versionSeq += 1;
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: ++state.nextReactionSeq, content }));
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
          body: String(bodyJson?.body ?? ''),
          user: { login: 'verified_elvis', avatar_url: 'https://avatars.githubusercontent.com/u/999?v=4' },
          author_association: 'OWNER',
          labels: [],
          comments: 0,
          reactions: { total_count: 0 },
          created_at: new Date(baseTs + 400 * 60_000 + num).toISOString(),
          updated_at: new Date(baseTs + 400 * 60_000 + num).toISOString(),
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
          created_at: new Date(baseTs + 410 * 60_000 + num).toISOString(),
          updated_at: new Date(baseTs + 410 * 60_000 + num).toISOString(),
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

  return { server, requests, state, issuesMap, pullsMap, commentsByNumber, baseTs };
}

test('1. mode:index 基础全量归一化（open/closed/draft/merged、补拉置顶 #161、跨帖最新评论、全量统计、20s 缓存与 /pulls 失败降级）', async (t) => {
  clearCommunityLoungeFeedCache();
  clearCommunitySubmitCapabilityCache();

  const mock = createMockGithubHubServer({ issue463CommentCount: 112 });
  await new Promise((resolve) => mock.server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => mock.server.close(resolve)));

  const apiBaseUrl = `http://127.0.0.1:${mock.server.address().port}`;
  const baseOpts = {
    apiBaseUrl,
    useProxy: false,
    disableOAuthFileStore: true,
    disableDiskCache: true,
    skipGhAuthLookup: true,
    ghAvailable: false,
    ghRunner: async () => ({ ok: false, code: 1, stdout: '', stderr: 'no gh' })
  };

  // 默认未传 mode 与 number 时自动走 mode: 'index'，首次为全量同步
  const res1 = await fetchCommunityLoungeFeed({}, { ...baseOpts, nowMs: 1_000_000 });
  assert.equal(res1.ok, true);
  assert.equal(res1.mode, 'index');
  assert.equal(res1.syncMode, 'full');
  assert.equal(res1.repo, COMMUNITY_REPO_FULL);
  assert.equal(res1.fromCache, false);
  assert.equal(res1.syncedAt, 1_000_000);
  assert.equal(res1.totalThreadsCount, 6);
  assert.equal(res1.totalIssuesCount, 3, '全部 Issue 应为 #161/#463/#471 共 3 个');
  assert.equal(res1.totalPrsCount, 3, '全部 PR 应为 #454/#475/#473 共 3 个');
  assert.equal(res1.openIssuesCount, 2, '开放中的 Issue 应为 #161 与 #463 共 2 个');
  assert.equal(res1.openPrsCount, 2, '开放中的 PR 应为 #454 与 #475 共 2 个');
  assert.equal(res1.closedTotalCount, 2, '已关闭/已合并总数应为 #471 与 #473 共 2 个');
  assert.equal(res1.threads.length, 6, '5 条列表 + 补拉置顶的 #161 共 6 条');

  // #161 必须自动补拉并排在首位且 isPinned: true
  assert.equal(res1.threads[0].number, COMMUNITY_LOUNGE_ISSUE_NUMBER);
  assert.equal(res1.threads[0].isPinned, true);
  assert.equal(res1.threads[0].kind, 'issue');
  assert.equal(res1.threads[0].state, 'open');

  // 逐条核验 open Issue、closed Issue、open PR、draft PR、merged PR 与分项 reactions 归一化字段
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
  assert.equal(t463.reactionsCount, 13);
  assert.deepEqual(t463.reactions, {
    plusOne: 4,
    heart: 2,
    hooray: 1,
    rocket: 3,
    eyes: 1,
    laugh: 2,
    total: 13
  });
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

  // force: true 穿透短缓存时，已有全量基线走 since 增量请求且每页按 per_page=100
  const resForced = await fetchCommunityLoungeFeed({ mode: 'index', force: true }, { ...baseOpts, nowMs: 1_018_500 });
  assert.equal(resForced.ok, true);
  assert.equal(resForced.fromCache, false);
  assert.equal(resForced.syncMode, 'incremental');
  const lastIssuesReq = [...mock.requests].reverse().find((r) => r.path.endsWith('/issues'));
  assert.equal(lastIssuesReq.params.per_page, '100');
  assert.ok(lastIssuesReq.params.since, '已有全量基线时 force 刷新必须携带 since 参数做毫秒级增量同步');

  // /pulls 失败时优雅回退，不阻塞主列表；state: 'open' 正确筛选返回开放条目同时保留全量统计
  mock.state.failPullsList = true;
  const resDegraded = await fetchCommunityLoungeFeed(
    { mode: 'index', state: 'open', force: true, fullReload: true },
    { ...baseOpts, nowMs: 1_050_000 }
  );
  assert.equal(resDegraded.ok, true);
  assert.equal(resDegraded.syncMode, 'full');
  assert.equal(resDegraded.threads.every((item) => item.rawState === 'open'), true);
  assert.ok(resDegraded.threads.some((item) => item.number === 463));
  assert.ok(resDegraded.threads.some((item) => item.number === 475 && item.state === 'draft'));
  assert.equal(resDegraded.totalThreadsCount, 6);
  mock.state.failPullsList = false;
});

test('2. mode:index 全仓库 >250 条跨多页并发拉齐（Link 分页头 & 无 Link 头自动探测）+ stateDir 磁盘持久化快照 + since 增量合并与 fullReload 重拉', async (t) => {
  clearCommunityLoungeFeedCache();
  clearCommunitySubmitCapabilityCache();

  // 共 6 条基础 + 275 条历史 = 281 条全仓库 Issues & PRs（跨 3 页 per_page=100）
  const mock = createMockGithubHubServer({
    extraBulkThreads: 275,
    omit161InIndexList: false
  });
  await new Promise((resolve) => mock.server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => mock.server.close(resolve)));

  const tmpStateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-hub-fullsync-state-'));
  t.after(() => fs.rmSync(tmpStateDir, { recursive: true, force: true }));

  const apiBaseUrl = `http://127.0.0.1:${mock.server.address().port}`;
  const baseOpts = {
    apiBaseUrl,
    stateDir: tmpStateDir,
    useProxy: false,
    disableOAuthFileStore: true,
    skipGhAuthLookup: true,
    ghAvailable: false,
    ghRunner: async () => ({ ok: false, code: 1, stdout: '', stderr: 'no gh' })
  };

  // 2.1 首次带 Link rel="last" 全量并发分页拉齐全部 281 条（含历史 PR merged/draft/headLabel 精确填充）
  const fullRes = await fetchCommunityLoungeFeed({ mode: 'index' }, { ...baseOpts, nowMs: 4_000_000 });
  assert.equal(fullRes.ok, true);
  assert.equal(fullRes.syncMode, 'full');
  assert.equal(fullRes.syncedPagesCount, 3, '281 条数据按 per_page=100 必须跨 3 页全部拉齐');
  assert.equal(fullRes.threads.length, 281, '必须 100% 返回全部 281 条 Issues & PRs');
  assert.equal(fullRes.totalThreadsCount, 281);
  assert.equal(fullRes.totalIssuesCount + fullRes.totalPrsCount, 281);
  assert.equal(fullRes.openIssuesCount + fullRes.openPrsCount + fullRes.closedTotalCount, 281);
  assert.equal(fullRes.threads[0].number, 161, '#161 始终置顶');

  // 校验深历史页中的 PR 元数据也通过分页 /pulls 精确补全（例如 #1272 属于第 2 页 PR，且 272%4===0 && 272%3!==0 => merged）
  const deepMergedPr = fullRes.threads.find((x) => x.number === 1272);
  assert.ok(deepMergedPr, '深历史 PR #1272 必须在全量列表中');
  assert.equal(deepMergedPr.kind, 'pr');
  assert.equal(deepMergedPr.merged, true);
  assert.equal(deepMergedPr.state, 'merged');
  assert.equal(deepMergedPr.headLabel, 'bulk_user_272:branch-1272');
  assert.equal(deepMergedPr.baseRef, 'main');

  // 验证已持久化写入隔离 stateDir 下的 community_hub_threads_cache_v1.json
  const diskCacheFile = path.join(tmpStateDir, COMMUNITY_HUB_THREADS_CACHE_FILENAME);
  assert.equal(fs.existsSync(diskCacheFile), true, '全量拉齐后必须持久化写入 community_hub_threads_cache_v1.json');
  const persisted = JSON.parse(fs.readFileSync(diskCacheFile, 'utf8'));
  assert.equal(persisted.threads.length, 281);
  assert.ok(persisted.lastFullSyncIso);

  // 2.2 模拟重启客户端（清空内存缓存），服务端新增 1 条 Issue #2001 并更新 #454，仅发 1 次 since 增量请求即合并到 282 条！
  clearCommunityLoungeFeedCache();
  const reqCountBeforeInc = mock.requests.length;
  const newUpdatedIso = new Date(mock.baseTs + 500 * 60_000).toISOString();
  mock.issuesMap.set(2001, {
    number: 2001,
    state: 'open',
    title: '[Feature] Incremental sync newly created issue',
    body: 'Created after full baseline.',
    user: { login: 'inc_author', avatar_url: 'https://avatars.githubusercontent.com/u/92001?v=4' },
    author_association: 'NONE',
    labels: [],
    comments: 0,
    reactions: { '+1': 1, total_count: 1 },
    created_at: newUpdatedIso,
    updated_at: newUpdatedIso,
    html_url: `https://github.com/${COMMUNITY_REPO_FULL}/issues/2001`
  });

  const incRes = await fetchCommunityLoungeFeed({ mode: 'index', force: true }, { ...baseOpts, nowMs: 4_060_000 });
  assert.equal(incRes.ok, true);
  assert.equal(incRes.fromCache, false);
  assert.equal(incRes.syncMode, 'incremental', '重启后从磁盘快照加载基线，应自动走 since 增量更新');
  assert.equal(incRes.threads.length, 282, '增量合并后应完整保留原有 281 条 + 新增 #2001 共 282 条');
  assert.equal(incRes.totalThreadsCount, 282);
  assert.ok(incRes.threads.some((x) => x.number === 2001 && x.author === 'inc_author'));
  assert.ok(incRes.threads.some((x) => x.number === 1272 && x.merged === true), '原有深历史 PR 元数据必须完整保留');

  const incIssueReqs = mock.requests.slice(reqCountBeforeInc).filter((r) => r.path.endsWith('/issues'));
  assert.equal(incIssueReqs.length, 1, 'since 增量同步仅需请求 1 次 /issues');
  assert.ok(incIssueReqs[0].params.since, '增量请求必须携带 since 参数');

  // 2.3 测试无 Link 响应头 + fullReload: true 时按每批 4 页自动并发探测拉齐全部 282 条
  mock.state.omitLinkHeader = true;
  const reqCountBeforeProbe = mock.requests.length;
  const probeRes = await fetchCommunityLoungeFeed(
    { mode: 'index', fullReload: true },
    { ...baseOpts, nowMs: 4_120_000 }
  );
  assert.equal(probeRes.ok, true);
  assert.equal(probeRes.syncMode, 'full', 'fullReload: true 必须强制重拉全部分页');
  assert.equal(probeRes.threads.length, 282, '无 Link 头时自动每批 4 页探测也必须 100% 拉齐全部 282 条');
  const probeIssueReqs = mock.requests.slice(reqCountBeforeProbe).filter((r) => r.path.endsWith('/issues'));
  assert.ok(probeIssueReqs.every((r) => !r.params.since), 'fullReload: true 不得携带 since 参数');
  assert.ok(probeIssueReqs.some((r) => r.params.page === '2') && probeIssueReqs.some((r) => r.params.page === '3'));
});

test('3. mode:thread 100% 全量跨页拉取 >150 楼评论（一楼不漏）+ 主楼/楼层分项 reactions 明细 + PR 详情 + ETag 304 与非法编号校验', async (t) => {
  clearCommunityLoungeFeedCache();
  clearCommunitySubmitCapabilityCache();

  const mock = createMockGithubHubServer({ issue463CommentCount: 175 });
  await new Promise((resolve) => mock.server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => mock.server.close(resolve)));

  const apiBaseUrl = `http://127.0.0.1:${mock.server.address().port}`;
  const baseOpts = {
    apiBaseUrl,
    useProxy: false,
    disableOAuthFileStore: true,
    disableDiskCache: true,
    skipGhAuthLookup: true,
    ghAvailable: false,
    ghRunner: async () => ({ ok: false, code: 1, stdout: '', stderr: 'no gh' })
  };

  // 3.1 即使调用方传旧参数 limit: 60，也必须按 per_page=100 并发拉齐 #463 全部 175 楼（#L1..#L175 一楼不漏）
  const issueThread = await fetchCommunityLoungeFeed({ number: 463, limit: 60 }, { ...baseOpts, nowMs: 2_000_000 });
  assert.equal(issueThread.ok, true);
  assert.equal(issueThread.mode, 'thread');
  assert.equal(issueThread.number, 463);
  assert.equal(issueThread.totalComments, 175);
  assert.equal(issueThread.thread.number, 463);
  assert.equal(issueThread.thread.kind, 'issue');
  assert.equal(issueThread.thread.title, '[Feature] Native two-way GitHub Issues & PRs hub');
  assert.deepEqual(issueThread.thread.reactions, {
    plusOne: 4,
    heart: 2,
    hooray: 1,
    rocket: 3,
    eyes: 1,
    laugh: 2,
    total: 13
  });

  assert.equal(issueThread.comments.length, 175, '必须 100% 返回全部 175 楼评论，不再截断为 60 条');
  assert.equal(issueThread.comments[0].floor, 1);
  assert.equal(issueThread.comments[0].commentId, 463001, '第 1 楼必须为 #L1');
  assert.equal(issueThread.comments[174].floor, 175);
  assert.equal(issueThread.comments[174].commentId, 463175, '末楼必须为最新 #L175');
  assert.equal(issueThread.comments[174].threadNumber, 463);
  assert.equal(issueThread.comments[174].author, 'elviscjn-cjn');
  assert.equal(issueThread.comments[174].authorAssociation, 'OWNER');
  assert.deepEqual(issueThread.comments[174].reactions, {
    plusOne: 3,
    heart: 2,
    hooray: 1,
    rocket: 4,
    eyes: 2,
    laugh: 1,
    total: 13
  });
  assert.equal(issueThread.comments[174].reactionsCount, 13);
  assert.ok(issueThread.comments[174].htmlUrl.includes('/issues/463#issuecomment-463175'));

  const fetchedPages = mock.requests
    .filter((r) => r.path.endsWith('/issues/463/comments'))
    .map((r) => ({ page: r.params.page, perPage: r.params.per_page }));
  assert.deepEqual(fetchedPages, [
    { page: '1', perPage: '100' },
    { page: '2', perPage: '100' }
  ], '175 楼必须按 per_page=100 并行拉取 page=1..2');

  // ETag 304 复用验证（15 秒后携带 If-None-Match 命中 304）
  const issue304 = await fetchCommunityLoungeFeed({ mode: 'thread', number: 463 }, { ...baseOpts, nowMs: 2_020_000 });
  assert.equal(issue304.ok, true);
  assert.equal(issue304.fromCache, true);
  assert.equal(issue304.notModified, true);
  assert.equal(issue304.comments.length, 175);

  // 3.2 拉取指定 PR #473，验证并行请求 /pulls/473 并合并 additions/deletions/changedFiles/headLabel/mergeableState 及 reactions 明细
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
  assert.deepEqual(prThread.thread.reactions, {
    plusOne: 6,
    heart: 0,
    hooray: 0,
    rocket: 3,
    eyes: 0,
    laugh: 0,
    total: 9
  });
  assert.equal(prThread.comments.length, 2);
  assert.deepEqual(prThread.comments[0].reactions, {
    plusOne: 2,
    heart: 0,
    hooray: 0,
    rocket: 1,
    eyes: 0,
    laugh: 0,
    total: 3
  });
  assert.equal(prThread.comments[0].threadNumber, 473);
  assert.equal(prThread.comments[1].threadNumber, 473);
  assert.ok(prThread.comments[1].htmlUrl.includes('/pull/473#issuecomment-473002'));

  // 3.3 非法 number 校验（0、负数、小数、超大数、非数字）
  for (const badNum of [0, -1, 1.5, 1_000_000, 'abc']) {
    const badRes = await fetchCommunityLoungeFeed({ mode: 'thread', number: badNum }, baseOpts);
    assert.equal(badRes.ok, false, `非法编号 ${String(badNum)} 应被拒绝`);
    assert.equal(badRes.reason, 'invalid_number');
  }
});

test('4. submitCommunityLoungeComment 任意帖回帖清短缓存 + minimalTitleOnly 仅标题空正文直创 Issue + PR 创建', async (t) => {
  clearCommunityLoungeFeedCache();
  clearCommunitySubmitCapabilityCache();

  const mock = createMockGithubHubServer({ issue463CommentCount: 20 });
  await new Promise((resolve) => mock.server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => mock.server.close(resolve)));

  const apiBaseUrl = `http://127.0.0.1:${mock.server.address().port}`;
  const token = 'gho_hubBackendVerifyToken123456';
  const baseOpts = {
    apiBaseUrl,
    useProxy: false,
    disableOAuthFileStore: true,
    disableDiskCache: true,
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

  // 发帖成功后清空短期读缓存并走增量同步立即可见
  const refreshedPr = await fetchCommunityLoungeFeed({ mode: 'thread', number: 473 }, { ...baseOpts, nowMs: 3_001_000 });
  assert.equal(refreshedPr.fromCache, false, '发帖后 thread 短缓存必须已被清空');
  assert.equal(refreshedPr.totalComments, 3);
  assert.equal(refreshedPr.comments[refreshedPr.comments.length - 1].body, 'LGTM!');

  const refreshedIndex = await fetchCommunityLoungeFeed({ mode: 'index' }, { ...baseOpts, nowMs: 3_001_000 });
  assert.equal(refreshedIndex.fromCache, false, '发帖后 index 短缓存必须已被清空');
  assert.equal(refreshedIndex.syncMode, 'incremental', '写操作后仍应保留全量基线走 since 增量更新');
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

  // gh-cli 通道向任意指定 #463 发帖并清空短缓存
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
  assert.equal(indexAfterGh.fromCache, false, 'gh-cli 发帖后也必须清空短缓存');

  // === 极简仅标题开帖测试 (minimalTitleOnly: true + body: '') ===
  // 4.1 仅输入 2 个字符标题 + 空正文 + includeEnv: false -> 以空正文 "" 直接创建 Issue
  const minEmptyIssue = await submitCommunityIssue(
    {
      minimalTitleOnly: true,
      category: 'feedback',
      title: '建议',
      body: '',
      includeEnv: false,
      githubToken: token
    },
    baseOpts
  );
  assert.equal(minEmptyIssue.ok, true, 'minimalTitleOnly: true 仅输入 2 字符标题与空正文必须成功创建');
  const postMinEmpty = [...mock.requests].reverse().find((r) => r.method === 'POST' && r.path.endsWith('/issues'));
  assert.equal(postMinEmpty.body.title, '[Feedback] 建议');
  assert.equal(postMinEmpty.body.body, '', 'includeEnv: false 且空正文时必须以 "" 创建 Issue');

  // 4.2 未传 body 且 includeEnv: true -> 仅附带简短脱敏环境签名（不带多余 --- 分隔线）
  const minEnvIssue = await submitCommunityIssue(
    {
      minimalTitleOnly: true,
      category: 'feature',
      title: '支持导出',
      includeEnv: true,
      runtimeMeta: { version: '1.1.3', runtimeMode: 'asar/full', platform: 'Win32' },
      githubToken: token
    },
    baseOpts
  );
  assert.equal(minEnvIssue.ok, true);
  const postMinEnv = [...mock.requests].reverse().find((r) => r.method === 'POST' && r.path.endsWith('/issues'));
  assert.ok(postMinEnv.body.body.includes('v1.1.3 | asar/full | Windows'));
  assert.equal(postMinEnv.body.body.startsWith('\n'), false, '空正文仅附带环境签名时不应有前导空行或 ---');

  // 4.3 仅 1 字符标题仍然拦截；显式传 requireBody: true 时空正文仍拦截
  const tooShortMin = await submitCommunityIssue({ minimalTitleOnly: true, title: 'a', body: '', githubToken: token }, baseOpts);
  assert.equal(tooShortMin.ok, false);
  assert.equal(tooShortMin.reason, 'invalid_title');

  const explicitRequireBody = await submitCommunityIssue({ title: 'Valid title', body: '', requireBody: true, githubToken: token }, baseOpts);
  assert.equal(explicitRequireBody.ok, false);
  assert.equal(explicitRequireBody.reason, 'invalid_body');

  // 4.4 标准 Issue & PR 创建自动清短缓存并同步入列表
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
  assert.equal(indexAfterNewIssue.fromCache, false, '新建 Issue 成功后必须清空短缓存');
  assert.ok(indexAfterNewIssue.threads.some((item) => item.number === createdIssue.number));
  assert.ok(indexAfterNewIssue.threads.some((item) => item.number === minEmptyIssue.number));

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
  assert.equal(indexAfterNewPr.fromCache, false, '新建 PR 成功后必须清空短缓存');
  assert.ok(indexAfterNewPr.threads.some((item) => item.number === createdPr.number && item.kind === 'pr'));
});

test('5. action:react 真实 GitHub Reaction 同步（主楼 + 评论楼层，支持 Token API 与本机 gh api 双通道、清缓存与参数校验）', async (t) => {
  clearCommunityLoungeFeedCache();
  clearCommunitySubmitCapabilityCache();

  const mock = createMockGithubHubServer({ issue463CommentCount: 5 });
  await new Promise((resolve) => mock.server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => mock.server.close(resolve)));

  const apiBaseUrl = `http://127.0.0.1:${mock.server.address().port}`;
  const token = 'gho_reactVerifyToken987654321';
  const baseOpts = {
    apiBaseUrl,
    useProxy: false,
    disableOAuthFileStore: true,
    disableDiskCache: true,
    skipGhAuthLookup: true,
    ghAvailable: false,
    ghRunner: async () => ({ ok: false, code: 1, stdout: '', stderr: 'no gh' })
  };

  // 先预热 #463 缓存
  const before = await fetchCommunityLoungeFeed({ mode: 'thread', number: 463 }, { ...baseOpts, nowMs: 5_000_000 });
  assert.equal(before.thread.reactions.rocket, 3);
  assert.equal(before.comments[4].reactions.heart, 2);

  // 5.1 Token API 对主楼 #463 发送 rocket reaction
  const reactIssueRes = await submitCommunityLoungeComment(
    { action: 'react', targetType: 'issue', number: 463, content: 'rocket', githubToken: token },
    baseOpts
  );
  assert.equal(reactIssueRes.ok, true);
  assert.equal(reactIssueRes.action, 'react');
  assert.equal(reactIssueRes.targetType, 'issue');
  assert.equal(reactIssueRes.number, 463);
  assert.equal(reactIssueRes.content, 'rocket');
  assert.equal(reactIssueRes.channel, 'github-api');
  const issueReactReq = mock.requests.find((r) => r.method === 'POST' && r.path.endsWith('/issues/463/reactions'));
  assert.ok(issueReactReq, '必须向 /issues/463/reactions 发送 POST');
  assert.equal(issueReactReq.body.content, 'rocket');
  assert.ok(issueReactReq.accept.includes('application/vnd.github+json'));

  // 5.2 Token API 对评论楼层 #463005 发送 heart reaction
  const reactCommentRes = await submitCommunityLoungeComment(
    { action: 'react', targetType: 'comment', number: 463, commentId: 463005, content: 'heart', githubToken: token },
    baseOpts
  );
  assert.equal(reactCommentRes.ok, true);
  assert.equal(reactCommentRes.action, 'react');
  assert.equal(reactCommentRes.targetType, 'comment');
  assert.equal(reactCommentRes.commentId, 463005);
  assert.equal(reactCommentRes.content, 'heart');
  const commentReactReq = mock.requests.find((r) => r.method === 'POST' && r.path.endsWith('/issues/comments/463005/reactions'));
  assert.ok(commentReactReq, '必须向 /issues/comments/463005/reactions 发送 POST');
  assert.equal(commentReactReq.body.content, 'heart');

  // 点赞后该帖缓存必须已失效，同一时间戳重拉立刻拿到最新 reactions 分项计数
  const after = await fetchCommunityLoungeFeed({ mode: 'thread', number: 463 }, { ...baseOpts, nowMs: 5_001_000 });
  assert.equal(after.fromCache, false, '点赞后必须清空该帖缓存');
  assert.equal(after.thread.reactions.rocket, 4, '主楼 rocket 计数应 +1 为 4');
  assert.equal(after.comments[4].reactions.heart, 3, '评论楼层 #463005 heart 计数应 +1 为 3');

  // 5.3 本机 gh api 通道发送主楼 +1 与楼层 eyes reaction
  const ghReactCalls = [];
  const ghReactRes = await submitCommunityLoungeComment(
    { action: 'react', targetType: 'comment', number: 463, commentId: 463005, content: 'eyes' },
    {
      ...baseOpts,
      ghAvailable: true,
      ghRunner: async (args) => {
        if (args[0] === 'api' && args[1] === 'user') {
          return { ok: true, stdout: 'gh-react-user\n', stderr: '', code: 0 };
        }
        ghReactCalls.push(args.slice());
        return { ok: true, code: 0, stderr: '', stdout: JSON.stringify({ id: 7771, content: 'eyes' }) };
      }
    }
  );
  assert.equal(ghReactRes.ok, true);
  assert.equal(ghReactRes.action, 'react');
  assert.equal(ghReactRes.channel, 'gh-cli');
  assert.equal(ghReactRes.content, 'eyes');
  assert.deepEqual(ghReactCalls[0], [
    'api',
    '-X',
    'POST',
    '-H',
    'Accept: application/vnd.github+json',
    `repos/${COMMUNITY_REPO_FULL}/issues/comments/463005/reactions`,
    '-f',
    'content=eyes'
  ]);

  // 5.4 参数安全校验（非法表情、非法 commentId、非法 targetType、未登录）
  const badContent = await submitCommunityLoungeComment(
    { action: 'react', targetType: 'issue', number: 463, content: 'invalid_emoji', githubToken: token },
    baseOpts
  );
  assert.equal(badContent.ok, false);
  assert.equal(badContent.reason, 'invalid_reaction');

  const badCommentId = await submitCommunityLoungeComment(
    { action: 'react', targetType: 'comment', commentId: -5, content: '+1', githubToken: token },
    baseOpts
  );
  assert.equal(badCommentId.ok, false);
  assert.equal(badCommentId.reason, 'invalid_comment_id');

  const unauthReact = await submitCommunityLoungeComment(
    { action: 'react', targetType: 'issue', number: 463, content: '+1' },
    baseOpts
  );
  assert.equal(unauthReact.ok, false);
  assert.equal(unauthReact.reason, 'auth_required');
});

test('6. 静态桥接契约核验：live-host、meter-main 与 sidecar 完整透传 fullReload / minimalTitleOnly / action:react', () => {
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
  const liveFeedSlice = liveHostSrc.slice(liveFeedIdx, liveFeedIdx + 1000);
  assert.ok(liveFeedSlice.includes('mode:'), 'live-host /community-lounge-feed 必须透传 mode');
  assert.ok(liveFeedSlice.includes('state:'), 'live-host /community-lounge-feed 必须透传 state');
  assert.ok(liveFeedSlice.includes('number:'), 'live-host /community-lounge-feed 必须透传 number');
  assert.ok(liveFeedSlice.includes('fullReload:'), 'live-host /community-lounge-feed 必须透传 fullReload');

  const liveCommentIdx = liveHostSrc.indexOf("if (routePath === '/community-lounge-comment')");
  assert.ok(liveCommentIdx > 0);
  const liveCommentSlice = liveHostSrc.slice(liveCommentIdx, liveCommentIdx + 900);
  assert.ok(liveCommentSlice.includes('number:'), 'live-host /community-lounge-comment 必须透传 number');
  assert.ok(liveCommentSlice.includes('action:'), 'live-host /community-lounge-comment 必须透传 action');
  assert.ok(liveCommentSlice.includes('targetType:'), 'live-host /community-lounge-comment 必须透传 targetType');
  assert.ok(liveCommentSlice.includes('commentId:'), 'live-host /community-lounge-comment 必须透传 commentId');
  assert.ok(liveCommentSlice.includes('content:'), 'live-host /community-lounge-comment 必须透传 content');

  const liveIssueIdx = liveHostSrc.indexOf("if (routePath === '/community-submit-issue')");
  assert.ok(liveIssueIdx > 0);
  const liveIssueSlice = liveHostSrc.slice(liveIssueIdx, liveIssueIdx + 900);
  assert.ok(liveIssueSlice.includes('minimalTitleOnly:'), 'live-host /community-submit-issue 必须透传 minimalTitleOnly');

  const meterMainSrc = fs.readFileSync(path.join(ROOT, 'lib', 'meter-main.js'), 'utf8');
  const ipcFeedIdx = meterMainSrc.indexOf("ipcMain.handle('context-meter:community-lounge-feed'");
  assert.ok(ipcFeedIdx > 0);
  const ipcFeedSlice = meterMainSrc.slice(ipcFeedIdx, ipcFeedIdx + 800);
  assert.ok(ipcFeedSlice.includes('mode:'), 'meter-main community-lounge-feed IPC 必须透传 mode');
  assert.ok(ipcFeedSlice.includes('state:'), 'meter-main community-lounge-feed IPC 必须透传 state');
  assert.ok(ipcFeedSlice.includes('number:'), 'meter-main community-lounge-feed IPC 必须透传 number');
  assert.ok(ipcFeedSlice.includes('fullReload:'), 'meter-main community-lounge-feed IPC 必须透传 fullReload');

  const ipcCommentIdx = meterMainSrc.indexOf("ipcMain.handle('context-meter:community-lounge-comment'");
  assert.ok(ipcCommentIdx > 0);
  const ipcCommentSlice = meterMainSrc.slice(ipcCommentIdx, ipcCommentIdx + 900);
  assert.ok(ipcCommentSlice.includes('number:'), 'meter-main community-lounge-comment IPC 必须透传 number');
  assert.ok(ipcCommentSlice.includes('action:'), 'meter-main community-lounge-comment IPC 必须透传 action');
  assert.ok(ipcCommentSlice.includes('commentId:'), 'meter-main community-lounge-comment IPC 必须透传 commentId');
  assert.ok(ipcCommentSlice.includes('content:'), 'meter-main community-lounge-comment IPC 必须透传 content');

  const ipcIssueIdx = meterMainSrc.indexOf("ipcMain.handle('context-meter:community-submit-issue'");
  assert.ok(ipcIssueIdx > 0);
  const ipcIssueSlice = meterMainSrc.slice(ipcIssueIdx, ipcIssueIdx + 800);
  assert.ok(ipcIssueSlice.includes('minimalTitleOnly:'), 'meter-main community-submit-issue IPC 必须透传 minimalTitleOnly');

  const sidecarSrc = fs.readFileSync(path.join(ROOT, 'sidecars', 'panel', 'main.mjs'), 'utf8');
  assert.ok(sidecarSrc.includes('body?.fullReload === true'), 'sidecar /api/invoke 应对 fullReload 穿透读缓存');
});

test('7. live-host HTTP 端到端路由透传验证：全量 index、全量 thread、minimalTitleOnly 开帖与 action:react 点赞', async (t) => {
  clearCommunityLoungeFeedCache();
  clearCommunitySubmitCapabilityCache();

  const mock = createMockGithubHubServer({ issue463CommentCount: 155, extraBulkThreads: 120, omit161InIndexList: false });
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

  // 1) POST /community-lounge-feed mode: index 拉齐全部 126 条 Issues & PRs
  const idxRes = await postJson('/community-lounge-feed', {
    mode: 'index',
    state: 'all',
    force: true,
    apiBaseUrl
  });
  assert.equal(idxRes.status, 200);
  assert.equal(idxRes.json.ok, true);
  assert.equal(idxRes.json.mode, 'index');
  assert.equal(idxRes.json.threads.length, 126);
  assert.equal(idxRes.json.totalThreadsCount, 126);
  assert.ok(idxRes.json.threads.some((item) => item.number === 473 && item.kind === 'pr' && item.state === 'merged'));
  assert.ok(idxRes.json.threads[0].number === 161 && idxRes.json.threads[0].isPinned === true);

  // 2) POST /community-lounge-feed mode: thread + number: 463 拉齐全部 155 楼与分项 reactions
  const thRes = await postJson('/community-lounge-feed', {
    mode: 'thread',
    number: 463,
    force: true,
    apiBaseUrl
  });
  assert.equal(thRes.status, 200);
  assert.equal(thRes.json.ok, true);
  assert.equal(thRes.json.mode, 'thread');
  assert.equal(thRes.json.number, 463);
  assert.equal(thRes.json.comments.length, 155);
  assert.equal(thRes.json.thread.reactions.rocket, 3);

  // 3) POST /community-submit-issue minimalTitleOnly: true 仅标题空正文直创 Issue
  const minIssueRes = await postJson('/community-submit-issue', {
    minimalTitleOnly: true,
    category: 'feedback',
    title: '快捷键',
    body: '',
    includeEnv: false,
    githubToken: 'gho_liveHostToken1234567890',
    apiBaseUrl
  });
  assert.equal(minIssueRes.status, 200);
  assert.equal(minIssueRes.json.ok, true);
  assert.ok(minIssueRes.json.number >= 2001);

  // 4) POST /community-lounge-comment number: 473 普通回帖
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

  // 5) POST /community-lounge-comment action: 'react' 透传主楼 & 评论楼层真实 Reaction
  const reactIssueHttp = await postJson('/community-lounge-comment', {
    action: 'react',
    targetType: 'issue',
    number: 463,
    content: '+1',
    githubToken: 'gho_liveHostToken1234567890',
    apiBaseUrl
  });
  assert.equal(reactIssueHttp.status, 200);
  assert.equal(reactIssueHttp.json.ok, true);
  assert.equal(reactIssueHttp.json.action, 'react');
  assert.equal(reactIssueHttp.json.content, '+1');

  const reactCommentHttp = await postJson('/community-lounge-comment', {
    action: 'react',
    targetType: 'comment',
    number: 463,
    commentId: 463155,
    content: 'hooray',
    githubToken: 'gho_liveHostToken1234567890',
    apiBaseUrl
  });
  assert.equal(reactCommentHttp.status, 200);
  assert.equal(reactCommentHttp.json.ok, true);
  assert.equal(reactCommentHttp.json.action, 'react');
  assert.equal(reactCommentHttp.json.commentId, 463155);
  assert.equal(reactCommentHttp.json.content, 'hooray');
});
