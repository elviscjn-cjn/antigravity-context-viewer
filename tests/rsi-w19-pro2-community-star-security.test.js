'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const communitySubmit = require('../lib/meter-community-submit');
const starBadge = require('../lib/meter-star-badge');

function listenServer(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address()));
  });
}

function closeServer(server) {
  return new Promise((resolve) => server.close(() => resolve()));
}

function makeFakeIssue(num, overrides = {}) {
  return {
    id: 50000 + num,
    number: num,
    title: overrides.title || `Issue #${num}`,
    body: overrides.body || `Body for #${num}`,
    state: overrides.state || 'open',
    comments: overrides.comments ?? 0,
    html_url: `https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/${num}`,
    created_at: overrides.created_at || '2026-12-20T00:00:00Z',
    updated_at: overrides.updated_at || '2026-12-21T00:00:00Z',
    user: { login: overrides.author || 'tester', avatar_url: '' },
    labels: [],
    reactions: {}
  };
}

function makeFakeComment(id, issueNum, bodyText) {
  return {
    id,
    body: bodyText,
    html_url: `https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/${issueNum}#issuecomment-${id}`,
    issue_url: `https://api.github.com/repos/elviscjn-cjn/antigravity-context-viewer/issues/${issueNum}`,
    created_at: '2026-12-21T02:00:00Z',
    updated_at: '2026-12-21T02:00:00Z',
    user: { login: 'commenter', avatar_url: '' },
    reactions: {}
  };
}

function createFakeTunnelSocket() {
  const sock = new EventEmitter();
  sock.destroyed = false;
  sock.destroyCalls = 0;
  sock.destroy = () => {
    sock.destroyCalls += 1;
    sock.destroyed = true;
  };
  return sock;
}

test('R19-03 (1): submitCommunityIssue 与 submitCommunityPr 入口强制拦截本机路径与敏感 Token', async () => {
  const sensitiveSamples = [
    'Error at C:\\Users\\elvis\\secret\\config.json',
    'Crash in C:/Users/elvis/AppData/Local/state.json',
    'Trace from /Users/alice/.ssh/id_rsa',
    'Read /home/bob/.env failed',
    'Token ghp_1234567890abcdef leaked',
    'PAT github_pat_11ABCDEF1234567890xyz',
    'Key sk-proj-1234567890abcdef',
    'Header Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload'
  ];

  let fetchCalls = 0;
  let ghCalls = 0;
  let savedTokenCalls = 0;

  const opts = {
    disableOAuthFileStore: true,
    writeSavedToken: () => { savedTokenCalls += 1; },
    fetchImpl: async () => {
      fetchCalls += 1;
      return { status: 201, headers: {}, data: { number: 999, html_url: 'https://github.com/elvisc06/antigravity-context-viewer/issues/999' } };
    },
    ghRunner: async () => {
      ghCalls += 1;
      return { ok: true, stdout: 'https://github.com/elvisc06/antigravity-context-viewer/issues/999\n', stderr: '', code: 0 };
    }
  };

  for (const sample of sensitiveSamples) {
    const issueTitleBlocked = await communitySubmit.submitCommunityIssue(
      { title: sample, body: 'Safe issue body text', githubToken: 'ghp_validauth1234567890', saveToken: true },
      opts
    );
    assert.equal(issueTitleBlocked.ok, false);
    assert.equal(issueTitleBlocked.fallbackWeb, false);
    assert.equal(issueTitleBlocked.reason, 'sensitive');

    const issueBodyBlocked = await communitySubmit.submitCommunityIssue(
      { title: 'Safe issue title', body: sample, githubToken: 'ghp_validauth1234567890', saveToken: true },
      opts
    );
    assert.equal(issueBodyBlocked.ok, false);
    assert.equal(issueBodyBlocked.fallbackWeb, false);
    assert.equal(issueBodyBlocked.reason, 'sensitive');

    const prTitleBlocked = await communitySubmit.submitCommunityPr(
      { title: sample, head: 'alice:feat/safe', base: 'main', body: 'Safe PR description', githubToken: 'ghp_validauth1234567890', saveToken: true },
      opts
    );
    assert.equal(prTitleBlocked.ok, false);
    assert.equal(prTitleBlocked.fallbackWeb, false);
    assert.equal(prTitleBlocked.reason, 'sensitive');

    const prBodyBlocked = await communitySubmit.submitCommunityPr(
      { title: 'feat: safe pr title', head: 'alice:feat/safe', base: 'main', body: sample, githubToken: 'ghp_validauth1234567890', saveToken: true },
      opts
    );
    assert.equal(prBodyBlocked.ok, false);
    assert.equal(prBodyBlocked.fallbackWeb, false);
    assert.equal(prBodyBlocked.reason, 'sensitive');
  }

  assert.equal(fetchCalls, 0);
  assert.equal(ghCalls, 0);
  assert.equal(savedTokenCalls, 0);
});

test('R19-03 (2): findGhExecutable 在 Windows 优先解析 gh.exe 且绝不把 .cmd/.bat 传给无 shell execFile', async () => {
  const existing = new Set([
    'C:\\shims\\gh.cmd',
    'C:\\shims\\gh.bat',
    'C:\\shims\\gh',
    'D:\\Tools\\gh\\bin\\gh.exe'
  ]);
  const mockFs = {
    existsSync: (p) => existing.has(p),
    statSync: (p) => ({ isFile: () => existing.has(p) })
  };

  const resolved = communitySubmit.findGhExecutable({
    platform: 'win32',
    fs: mockFs,
    env: { PATH: 'C:\\shims;D:\\Tools\\gh\\bin' }
  });
  assert.equal(resolved.found, true);
  assert.equal(resolved.path, 'D:\\Tools\\gh\\bin\\gh.exe');

  const cmdOnlyExisting = new Set(['C:\\only-batch\\gh.cmd', 'C:\\only-batch\\gh.bat']);
  const cmdOnlyFs = {
    existsSync: (p) => cmdOnlyExisting.has(p),
    statSync: (p) => ({ isFile: () => cmdOnlyExisting.has(p) })
  };
  const rejectedBatch = communitySubmit.findGhExecutable({
    platform: 'win32',
    fs: cmdOnlyFs,
    env: { PATH: 'C:\\only-batch' }
  });
  assert.equal(rejectedBatch.found, false);
  assert.equal(rejectedBatch.path, null);

  const siblingExisting = new Set(['C:\\cli\\gh.cmd', 'C:\\cli\\gh.exe']);
  const siblingFs = {
    existsSync: (p) => siblingExisting.has(p),
    statSync: (p) => ({ isFile: () => siblingExisting.has(p) })
  };
  const upgradedSibling = communitySubmit.findGhExecutable({
    platform: 'win32',
    fs: siblingFs,
    ghPath: 'C:\\cli\\gh.cmd',
    env: { PATH: '' }
  });
  assert.equal(upgradedSibling.found, true);
  assert.equal(upgradedSibling.path, 'C:\\cli\\gh.exe');

  const runBatchRes = await communitySubmit.runGhExecAsync(['--version'], {
    platform: 'win32',
    fs: cmdOnlyFs,
    resolvedGhPath: 'C:\\only-batch\\gh.cmd',
    env: { PATH: 'C:\\only-batch' }
  });
  assert.equal(runBatchRes.ok, false);
  assert.equal(runBatchRes.stderr, 'gh_win32_batch_unsupported');
});

test('R19-03 (3): gh api 评论提交对 @ 开头载荷改用 0o600 独占临时 JSON 与 --input 并在 finally 清理', async (t) => {
  communitySubmit.clearCommunityLoungeFeedCache();
  communitySubmit.clearCommunitySubmitCapabilityCache();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-r19-gh-input-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  let capturedArgs = null;
  let capturedJsonDuringExec = null;
  let capturedTmpPath = '';
  let capturedMode = null;

  const res = await communitySubmit.submitCommunityLoungeComment(
    { number: 463, body: '@README.md please inspect this mention' },
    {
      tmpDir,
      disableOAuthFileStore: true,
      disableDiskCache: true,
      ghAvailable: true,
      ghRunner: async (args) => {
        if (args[0] === 'api' && args[1] === 'user') {
          return { ok: true, stdout: 'safe-user\n', stderr: '', code: 0 };
        }
        capturedArgs = args.slice();
        const inputIdx = args.indexOf('--input');
        assert.ok(inputIdx > 0);
        capturedTmpPath = args[inputIdx + 1];
        assert.equal(fs.existsSync(capturedTmpPath), true);
        capturedMode = fs.statSync(capturedTmpPath).mode & 0o777;
        capturedJsonDuringExec = JSON.parse(fs.readFileSync(capturedTmpPath, 'utf8'));
        return {
          ok: true,
          code: 0,
          stderr: '',
          stdout: JSON.stringify(makeFakeComment(77001, 463, '@README.md please inspect this mention'))
        };
      }
    }
  );

  assert.equal(res.ok, true);
  assert.equal(res.channel, 'gh-cli');
  assert.ok(capturedArgs.includes('--input'));
  assert.equal(capturedArgs.some((a) => String(a).startsWith('body=')), false);
  assert.deepEqual(capturedJsonDuringExec, { body: '@README.md please inspect this mention' });
  if (process.platform !== 'win32') {
    assert.equal(capturedMode, 0o600);
  }
  assert.equal(fs.existsSync(capturedTmpPath), false);

  let failedTmpPath = '';
  const failRes = await communitySubmit.submitCommunityLoungeComment(
    { number: 463, body: '@secret-file.txt should still cleanup on throw' },
    {
      tmpDir,
      disableOAuthFileStore: true,
      disableDiskCache: true,
      ghAvailable: true,
      ghRunner: async (args) => {
        if (args[0] === 'api' && args[1] === 'user') {
          return { ok: true, stdout: 'safe-user\n', stderr: '', code: 0 };
        }
        const inputIdx = args.indexOf('--input');
        failedTmpPath = args[inputIdx + 1];
        assert.equal(fs.existsSync(failedTmpPath), true);
        throw new Error('simulated_gh_crash');
      }
    }
  );
  assert.equal(failRes.ok, false);
  assert.ok(failedTmpPath);
  assert.equal(fs.existsSync(failedTmpPath), false);
});

test('R19-03 (4): 内存与磁盘 ETag 快照绑定 authCacheFingerprint，401 降级不覆盖有效登录快照，写后精准失效目标帖缓存', async (t) => {
  communitySubmit.clearCommunityLoungeFeedCache();
  communitySubmit.clearCanonicalRepoApiCache();
  const tmpStateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-r19-etag-auth-'));
  t.after(() => {
    communitySubmit.clearCommunityLoungeFeedCache();
    communitySubmit.clearCanonicalRepoApiCache();
    fs.rmSync(tmpStateDir, { recursive: true, force: true });
  });

  const tokenA = 'ghp_token_alpha_111111111111';
  const fpA = communitySubmit.buildLoungeAuthCacheFingerprint(tokenA);
  let revokeTokenA = false;
  const requests = [];

  const server = http.createServer((req, res) => {
    const parsed = new URL(req.url || '/', 'http://127.0.0.1');
    const auth = req.headers.authorization || '';
    const inm = req.headers['if-none-match'] || '';
    requests.push({ method: req.method, path: parsed.pathname, auth, inm });

    if (revokeTokenA && auth === `Bearer ${tokenA}`) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Bad credentials' }));
      return;
    }

    const isAuthedA = auth === `Bearer ${tokenA}`;
    if (parsed.pathname.endsWith('/issues/100')) {
      res.writeHead(200, { 'Content-Type': 'application/json', ETag: 'W/"issue-100"' });
      res.end(JSON.stringify(makeFakeIssue(100, { title: 'Issue 100', comments: 0 })));
      return;
    }
    if (parsed.pathname.endsWith('/issues/463')) {
      res.writeHead(200, { 'Content-Type': 'application/json', ETag: 'W/"issue-463"' });
      res.end(JSON.stringify(makeFakeIssue(463, { title: 'Issue 463', comments: 0 })));
      return;
    }
    if (parsed.pathname.endsWith('/issues/473')) {
      res.writeHead(200, { 'Content-Type': 'application/json', ETag: 'W/"issue-473"' });
      res.end(JSON.stringify(makeFakeIssue(473, { title: 'Issue 473', comments: 0 })));
      return;
    }
    if (parsed.pathname.endsWith('/issues')) {
      const etag = isAuthedA ? 'W/"issues-auth-a"' : 'W/"issues-anon"';
      if (inm === etag) {
        res.writeHead(304, { ETag: etag });
        res.end();
        return;
      }
      const list = isAuthedA
        ? [makeFakeIssue(161, { title: 'Authed Lounge 161' }), makeFakeIssue(463, { title: 'Authed 463' })]
        : [makeFakeIssue(161, { title: 'Anon Lounge 161' })];
      res.writeHead(200, { 'Content-Type': 'application/json', ETag: etag });
      res.end(JSON.stringify(list));
      return;
    }
    if (parsed.pathname.endsWith('/pulls')) {
      res.writeHead(200, { 'Content-Type': 'application/json', ETag: isAuthedA ? 'W/"pulls-auth-a"' : 'W/"pulls-anon"' });
      res.end(JSON.stringify([]));
      return;
    }
    if (parsed.pathname.endsWith('/issues/comments')) {
      res.writeHead(200, { 'Content-Type': 'application/json', ETag: isAuthedA ? 'W/"recent-auth-a"' : 'W/"recent-anon"' });
      res.end(JSON.stringify([]));
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'Not Found' }));
  });

  const addr = await listenServer(server);
  t.after(() => closeServer(server));

  const baseOpts = {
    apiBaseUrl: `http://127.0.0.1:${addr.port}`,
    stateDir: tmpStateDir,
    useProxy: false,
    skipGhAuthLookup: true,
    disableOAuthFileStore: true
  };
  const cachePath = path.join(tmpStateDir, communitySubmit.COMMUNITY_HUB_THREADS_CACHE_FILENAME);
  const t0 = 1_700_500_000_000;

  const authed1 = await communitySubmit.fetchCommunityLoungeFeed(
    { mode: 'index', githubToken: tokenA },
    { ...baseOpts, nowMs: t0 }
  );
  assert.equal(authed1.ok, true);
  assert.equal(authed1.etag, 'W/"issues-auth-a"');
  assert.equal(authed1.threads.length, 2);

  const diskAuthed = communitySubmit.readHubThreadsDiskSnapshot(cachePath, fpA);
  assert.ok(diskAuthed);
  assert.equal(diskAuthed.authCacheFingerprint, fpA);
  assert.equal(diskAuthed.issuesEtag, 'W/"issues-auth-a"');
  assert.equal(diskAuthed.threadsMap.size, 2);
  assert.equal(communitySubmit.readHubThreadsDiskSnapshot(cachePath, 'anon'), null);

  requests.length = 0;
  const anon1 = await communitySubmit.fetchCommunityLoungeFeed(
    { mode: 'index' },
    { ...baseOpts, nowMs: t0 + 1000 }
  );
  assert.equal(anon1.ok, true);
  assert.equal(anon1.etag, 'W/"issues-anon"');
  assert.equal(anon1.threads.length, 1);
  assert.equal(requests.some((r) => r.inm === 'W/"issues-auth-a"'), false);

  const diskAuthedStillIntact = communitySubmit.readHubThreadsDiskSnapshot(cachePath, fpA);
  assert.ok(diskAuthedStillIntact);
  assert.equal(diskAuthedStillIntact.issuesEtag, 'W/"issues-auth-a"');
  assert.equal(diskAuthedStillIntact.threadsMap.size, 2);

  revokeTokenA = true;
  const degraded = await communitySubmit.fetchCommunityLoungeFeed(
    { mode: 'index', githubToken: tokenA, force: true },
    { ...baseOpts, nowMs: t0 + 30_000 }
  );
  assert.equal(degraded.ok, true);
  assert.equal(degraded.authExpired, true);
  assert.equal(degraded.degradedToAnonymous, true);

  const diskAfter401 = communitySubmit.readHubThreadsDiskSnapshot(cachePath, fpA);
  assert.ok(diskAfter401);
  assert.equal(diskAfter401.issuesEtag, 'W/"issues-auth-a"');
  assert.equal(diskAfter401.threadsMap.size, 2);
  assert.equal(diskAfter401.threadsMap.get(161)?.title, 'Authed Lounge 161');

  const th100 = await communitySubmit.fetchCommunityLoungeFeed({ mode: 'thread', number: 100 }, { ...baseOpts, nowMs: t0 + 40_000 });
  const th463 = await communitySubmit.fetchCommunityLoungeFeed({ mode: 'thread', number: 463 }, { ...baseOpts, nowMs: t0 + 40_000 });
  const th473 = await communitySubmit.fetchCommunityLoungeFeed({ mode: 'thread', number: 473 }, { ...baseOpts, nowMs: t0 + 40_000 });
  assert.equal(th100.fromCache, false);
  assert.equal(th463.fromCache, false);
  assert.equal(th473.fromCache, false);

  requests.length = 0;
  communitySubmit.invalidateLoungeCachesAfterWrite(463);

  const th473Cached = await communitySubmit.fetchCommunityLoungeFeed({ mode: 'thread', number: 473 }, { ...baseOpts, nowMs: t0 + 41_000 });
  const th100Cached = await communitySubmit.fetchCommunityLoungeFeed({ mode: 'thread', number: 100 }, { ...baseOpts, nowMs: t0 + 41_000 });
  assert.equal(th473Cached.fromCache, true);
  assert.equal(th100Cached.fromCache, true);
  assert.equal(requests.length, 0);

  const th463Refreshed = await communitySubmit.fetchCommunityLoungeFeed({ mode: 'thread', number: 463 }, { ...baseOpts, nowMs: t0 + 41_000 });
  assert.equal(th463Refreshed.fromCache, false);

  requests.length = 0;
  communitySubmit.invalidateLoungeCachesAfterWrite(100);
  const th473StillCached = await communitySubmit.fetchCommunityLoungeFeed({ mode: 'thread', number: 473 }, { ...baseOpts, nowMs: t0 + 42_000 });
  assert.equal(th473StillCached.fromCache, true);
  assert.equal(requests.length, 0);
  const th100Refreshed = await communitySubmit.fetchCommunityLoungeFeed({ mode: 'thread', number: 100 }, { ...baseOpts, nowMs: t0 + 42_000 });
  assert.equal(th100Refreshed.fromCache, false);
});

test('R19-04 (1): meter-star-badge 严格代理禁止回退直连且全路径销毁 tunnelSocket（完成/超限/超时/错误）', async () => {
  const starSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-star-badge.js'), 'utf8');
  assert.equal(starSrc.includes("require('./meter-collector')"), false);
  assert.equal(starSrc.includes("require('./meter-proxy')"), true);

  let directTransportCalls = 0;
  const trackingTransport = {
    request(reqOptions, cb) {
      if (!reqOptions.socket) directTransportCalls += 1;
      const req = new EventEmitter();
      req.setTimeout = () => { };
      req.destroy = () => { };
      req.end = () => {
        const res = new EventEmitter();
        res.statusCode = 200;
        res.headers = {};
        setImmediate(() => {
          cb(res);
          res.emit('data', Buffer.from(JSON.stringify({ stargazers_count: 42 })));
          res.emit('end');
        });
      };
      return req;
    }
  };

  const failingStrictProxyMod = {
    isLoopbackHost: () => false,
    matchesNoProxy: () => false,
    parseAndValidateProxyUrl: () => ({ ok: true, protocol: 'http:', hostname: '127.0.0.1', port: 19999, isSocks: false }),
    openHttpConnectTunnel: async () => { throw new Error('ECONNREFUSED_PROXY'); }
  };

  const strictTunnelFail = await starBadge.requestJsonGet('https://api.github.com/repos/elvisc06/antigravity-context-viewer', {
    proxySettings: { enabled: true, httpProxy: 'http://127.0.0.1:19999', strict: true },
    proxyMod: failingStrictProxyMod,
    transportMod: trackingTransport
  });
  assert.equal(strictTunnelFail.ok, false);
  assert.equal(strictTunnelFail.strictProxyBlocked, true);
  assert.equal(directTransportCalls, 0);

  const errTunnelSock = createFakeTunnelSocket();
  const errorTransport = {
    request(reqOptions) {
      if (!reqOptions.socket) directTransportCalls += 1;
      const req = new EventEmitter();
      req.setTimeout = () => { };
      req.destroy = () => { };
      req.end = () => setImmediate(() => req.emit('error', new Error('ECONNRESET_OVER_TUNNEL')));
      return req;
    }
  };
  const strictReqErr = await starBadge.requestJsonGet('https://api.github.com/repos/elvisc06/antigravity-context-viewer', {
    proxySettings: { enabled: true, httpProxy: 'http://127.0.0.1:19999', strict: true },
    proxyMod: {
      ...failingStrictProxyMod,
      openHttpConnectTunnel: async () => errTunnelSock
    },
    transportMod: errorTransport
  });
  assert.equal(strictReqErr.ok, false);
  assert.equal(strictReqErr.strictProxyBlocked, true);
  assert.equal(directTransportCalls, 0);
  assert.equal(errTunnelSock.destroyed, true);

  const okTunnelSock = createFakeTunnelSocket();
  const okRes = await starBadge.requestJsonGet('https://api.github.com/repos/elvisc06/antigravity-context-viewer', {
    proxySettings: { enabled: true, httpProxy: 'http://127.0.0.1:19999', strict: true },
    proxyMod: {
      ...failingStrictProxyMod,
      openHttpConnectTunnel: async () => okTunnelSock
    },
    transportMod: trackingTransport
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.data.stargazers_count, 42);
  assert.equal(okTunnelSock.destroyed, true);

  const oversizeTunnelSock = createFakeTunnelSocket();
  const oversizeTransport = {
    request(reqOptions, cb) {
      const req = new EventEmitter();
      req.setTimeout = () => { };
      req.destroy = () => { };
      req.end = () => {
        const res = new EventEmitter();
        res.statusCode = 200;
        res.headers = {};
        setImmediate(() => {
          cb(res);
          res.emit('data', Buffer.alloc(4 * 1024 * 1024 + 64, 0x61));
        });
      };
      return req;
    }
  };
  const oversizeRes = await starBadge.requestJsonGet('https://api.github.com/repos/elvisc06/antigravity-context-viewer', {
    proxySettings: { enabled: true, httpProxy: 'http://127.0.0.1:19999', strict: true },
    proxyMod: {
      ...failingStrictProxyMod,
      openHttpConnectTunnel: async () => oversizeTunnelSock
    },
    transportMod: oversizeTransport
  });
  assert.equal(oversizeRes.ok, false);
  assert.equal(oversizeRes.error, 'response_too_large');
  assert.equal(oversizeTunnelSock.destroyed, true);

  const timeoutTunnelSock = createFakeTunnelSocket();
  const timeoutTransport = {
    request(reqOptions) {
      if (!reqOptions.socket) directTransportCalls += 1;
      const req = new EventEmitter();
      req.setTimeout = (_ms, onTimeout) => {
        setTimeout(() => onTimeout(), 20);
      };
      req.destroy = () => { };
      req.end = () => { };
      return req;
    }
  };
  const timeoutRes = await starBadge.requestJsonGet('https://api.github.com/repos/elvisc06/antigravity-context-viewer', {
    timeoutMs: 500,
    proxySettings: { enabled: true, httpProxy: 'http://127.0.0.1:19999', strict: true },
    proxyMod: {
      ...failingStrictProxyMod,
      openHttpConnectTunnel: async () => timeoutTunnelSock
    },
    transportMod: timeoutTransport
  });
  assert.equal(timeoutRes.ok, false);
  assert.equal(timeoutRes.error, 'timeout');
  assert.equal(timeoutRes.strictProxyBlocked, true);
  assert.equal(directTransportCalls, 0);
  assert.equal(timeoutTunnelSock.destroyed, true);

  const nonStrictFallback = await starBadge.requestJsonGet('https://api.github.com/repos/elvisc06/antigravity-context-viewer', {
    proxySettings: { enabled: true, httpProxy: 'http://127.0.0.1:19999', strict: false },
    proxyMod: failingStrictProxyMod,
    transportMod: trackingTransport
  });
  assert.equal(nonStrictFallback.ok, true);
  assert.equal(directTransportCalls, 1);
});

test('R19-04 (2): 新旧仓库名双兼容、Win32 gh.exe 优先解析与 writeMachineSeal 随机临时文件 0o600 原子替换', async (t) => {
  starBadge.clearStarBadgeRequestCaches();
  t.after(() => starBadge.clearStarBadgeRequestCaches());

  assert.equal(starBadge.STAR_BADGE_REPO_OWNER, 'elvisc06');
  assert.equal(starBadge.STAR_BADGE_REPO_FULL, 'elvisc06/antigravity-context-viewer');
  assert.equal(starBadge.STAR_BADGE_REPO_URL, 'https://github.com/elvisc06/antigravity-context-viewer');

  const primarySeen = [];
  const primaryRes = await starBadge.fetchRepoStarCountAsync({
    apiBaseUrl: 'https://primary-only.example.test',
    fetchImpl: async (url) => {
      primarySeen.push(url);
      if (url.endsWith('/repos/elvisc06/antigravity-context-viewer')) {
        return { status: 200, headers: {}, data: { stargazers_count: 4100, full_name: 'elvisc06/antigravity-context-viewer' } };
      }
      return { status: 404, headers: {}, data: { message: 'Not Found' } };
    }
  });
  assert.equal(primaryRes.ok, true);
  assert.equal(primaryRes.stars, 4100);
  assert.deepEqual(primarySeen, ['https://primary-only.example.test/repos/elvisc06/antigravity-context-viewer']);

  const fallbackSeen = [];
  const legacyRes = await starBadge.fetchRepoStarCountAsync({
    apiBaseUrl: 'https://legacy-only.example.test',
    fetchImpl: async (url) => {
      fallbackSeen.push(url);
      if (url.endsWith('/repos/elviscjn-cjn/antigravity-context-viewer')) {
        return { status: 200, headers: {}, data: { stargazers_count: 3999, full_name: 'elviscjn-cjn/antigravity-context-viewer' } };
      }
      return { status: 404, headers: {}, data: { message: 'Not Found' } };
    }
  });
  assert.equal(legacyRes.ok, true);
  assert.equal(legacyRes.stars, 3999);
  assert.deepEqual(fallbackSeen, [
    'https://legacy-only.example.test/repos/elvisc06/antigravity-context-viewer',
    'https://legacy-only.example.test/repos/elviscjn-cjn/antigravity-context-viewer'
  ]);

  const ghStarCalls = [];
  const ghStarRes = await starBadge.starRepoViaGhCliAsync({
    ghRunner: async (args) => {
      const cmd = args.join(' ');
      ghStarCalls.push(cmd);
      if (cmd === 'api -X PUT /user/starred/elvisc06/antigravity-context-viewer') {
        return { ok: true, stdout: '', stderr: '', code: 0 };
      }
      return { ok: false, stdout: '', stderr: 'unexpected', code: 1 };
    }
  });
  assert.equal(ghStarRes.ok, true);
  assert.deepEqual(ghStarCalls, ['api -X PUT /user/starred/elvisc06/antigravity-context-viewer']);

  const winFiles = new Set(['C:\\npm\\gh.cmd', 'C:\\npm\\gh.bat', 'D:\\Tools\\gh\\bin\\gh.exe']);
  const winFs = {
    existsSync: (p) => winFiles.has(p),
    statSync: (p) => ({ isFile: () => winFiles.has(p) })
  };
  const winGhPath = starBadge.findGhExecutablePath({
    platform: 'win32',
    fs: winFs,
    env: { PATH: 'C:\\npm;D:\\Tools\\gh\\bin' }
  });
  assert.equal(winGhPath, 'D:\\Tools\\gh\\bin\\gh.exe');

  const tmpSealDir = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-r19-seal-'));
  t.after(() => fs.rmSync(tmpSealDir, { recursive: true, force: true }));

  const write1 = starBadge.writeMachineSeal(
    { username: 'seal-user', claimed: true, badgeNumber: 77, tier: 'founder' },
    { stateDir: tmpSealDir, hostname: 'SEAL-HOST', osUsername: 'tester' }
  );
  const write2 = starBadge.writeMachineSeal(
    { username: 'seal-user', claimed: true, badgeNumber: 78, tier: 'founder' },
    { stateDir: tmpSealDir, hostname: 'SEAL-HOST', osUsername: 'tester' }
  );
  assert.equal(write1.ok, true);
  assert.equal(write2.ok, true);
  const filesInSealDir = fs.readdirSync(tmpSealDir);
  assert.deepEqual(filesInSealDir, [starBadge.CYBER_NAMEPLATE_SEAL_FILENAME]);
  const parsedSeal = starBadge.readMachineSeal({ stateDir: tmpSealDir });
  assert.equal(parsedSeal.badgeNumber, 78);
  if (process.platform !== 'win32') {
    const mode = fs.statSync(write2.path).mode & 0o777;
    assert.equal(mode, 0o600);
  }
});
