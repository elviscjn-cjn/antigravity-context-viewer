'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { EventEmitter } = require('node:events');

const ROOT = path.resolve(__dirname, '..');
const starBadgeBackend = require('../lib/meter-star-badge.js');
const starBadgeUi = require('../src/renderer/star-founder-badge.js');
const quickPortalUi = require('../src/renderer/quick-issue-pr-portal.js');
const communitySubmit = require('../lib/meter-community-submit.js');
const sessionExport = require('../lib/meter-session-export.js');

function createTempDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  return {
    dir,
    cleanup() {
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch { }
    }
  };
}

function startLocalServer(handler) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(handler);
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((r) => server.close(() => r()))
      });
    });
  });
}

function createMockTransport(routeHandler) {
  const calls = [];
  const transportMod = {
    request(reqOpts, cb) {
      calls.push(reqOpts);
      const req = new EventEmitter();
      req.setTimeout = () => req;
      req.destroy = () => { };
      req.end = () => {
        process.nextTick(() => {
          const out = routeHandler(reqOpts) || { status: 404, headers: {}, body: '{}' };
          const res = new EventEmitter();
          res.statusCode = out.status;
          res.headers = out.headers || { 'content-type': 'application/json' };
          res.resume = () => { };
          cb(res);
          const payload = typeof out.body === 'string' ? out.body : JSON.stringify(out.body);
          if (payload) res.emit('data', Buffer.from(payload, 'utf8'));
          res.emit('end');
        });
      };
      return req;
    }
  };
  return { transportMod, calls };
}

test('R26-08-1: verifyStarBadgeAsync blocks claimed write when writeMachineSeal fails and prevents seal mismatch wipe', async () => {
  const tmp = createTempDir('acv-w26-seal-fail-');
  const nowMs = Date.parse('2026-12-25T03:00:00Z');
  const recentIso = new Date(nowMs - 3 * 60 * 1000).toISOString();
  const blockerFile = path.join(tmp.dir, 'not-a-directory-file');
  fs.writeFileSync(blockerFile, 'occupied', 'utf8');

  const srv = await startLocalServer((req, res) => {
    if (req.url === '/repos/elvisc06/antigravity-context-viewer') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ stargazers_count: 888 }));
      return;
    }
    if (req.url.startsWith('/users/seal-tester/starred')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([
        { starred_at: recentIso, repo: { full_name: 'elvisc06/antigravity-context-viewer' } }
      ]));
      return;
    }
    res.writeHead(404);
    res.end('{}');
  });

  try {
    let storedBadge = { ...starBadgeBackend.STAR_BADGE_DEFAULTS };
    let writeCount = 0;

    const failByPath = await starBadgeBackend.verifyStarBadgeAsync(
      { username: 'seal-tester', activateTheme: true },
      {
        apiBaseUrl: srv.baseUrl,
        nowMs,
        sealDir: blockerFile,
        hostname: 'TEST-HOST-SEAL',
        osUsername: 'tester',
        readStarBadge: () => storedBadge,
        writeStarBadge: (next) => {
          writeCount += 1;
          storedBadge = next;
        }
      }
    );

    assert.equal(failByPath.ok, false);
    assert.equal(failByPath.reason, 'seal_write_failed');
    assert.equal(writeCount, 0);
    assert.equal(storedBadge.claimed, false);

    const failingFs = {
      ...fs,
      writeFileSync() {
        const err = new Error('permission denied');
        err.code = 'EACCES';
        throw err;
      }
    };
    const failByFs = await starBadgeBackend.verifyStarBadgeAsync(
      { username: 'seal-tester', activateTheme: true },
      {
        apiBaseUrl: srv.baseUrl,
        nowMs,
        stateDir: path.join(tmp.dir, 'state-eacces'),
        fs: failingFs,
        hostname: 'TEST-HOST-SEAL',
        osUsername: 'tester',
        readStarBadge: () => storedBadge,
        writeStarBadge: (next) => {
          writeCount += 1;
          storedBadge = next;
        }
      }
    );

    assert.equal(failByFs.ok, false);
    assert.equal(failByFs.reason, 'seal_write_failed');
    assert.equal(failByFs.error, 'EACCES');
    assert.equal(writeCount, 0);
    assert.equal(storedBadge.claimed, false);

    const goodStateDir = path.join(tmp.dir, 'state-ok');
    const okRes = await starBadgeBackend.verifyStarBadgeAsync(
      { username: 'seal-tester', activateTheme: true },
      {
        apiBaseUrl: srv.baseUrl,
        nowMs,
        stateDir: goodStateDir,
        hostname: 'TEST-HOST-SEAL',
        osUsername: 'tester',
        readStarBadge: () => storedBadge,
        writeStarBadge: (next) => {
          writeCount += 1;
          storedBadge = next;
        }
      }
    );

    assert.equal(okRes.ok, true);
    assert.equal(writeCount, 1);
    assert.equal(storedBadge.claimed, true);
    const verified = starBadgeBackend.verifyStarBadgeWithSeal(storedBadge, {
      stateDir: goodStateDir,
      hostname: 'TEST-HOST-SEAL',
      osUsername: 'tester'
    });
    assert.equal(verified.sealValid, true);
    assert.equal(verified.sealMismatch, false);
    assert.equal(verified.badge.claimed, true);
    assert.equal(verified.badge.username, 'seal-tester');
  } finally {
    await srv.close();
    tmp.cleanup();
  }
});

test('R26-08-2: resolveSealDir preserves stateDir priority, fallback compatibility, and default AntigravityContextMeter consistency', () => {
  const tmp = createTempDir('acv-w26-seal-dir-');
  try {
    const sealDir = path.join(tmp.dir, 'explicit-seal');
    const stateDir = path.join(tmp.dir, 'explicit-state');
    const settingsDir = path.join(tmp.dir, 'settings-box');
    const settingsPath = path.join(settingsDir, 'custom_plan_v1.json');
    const targetDir = path.join(tmp.dir, 'target-box');
    const agDir = path.join(tmp.dir, 'ag-box');

    assert.equal(
      starBadgeBackend.resolveSealDir({ sealDir, stateDir, settingsPath, targetDir, agDir }),
      path.resolve(sealDir)
    );
    assert.equal(
      starBadgeBackend.resolveSealDir({ stateDir, settingsPath, targetDir, agDir }),
      path.resolve(stateDir)
    );
    assert.equal(
      starBadgeBackend.resolveSealDir({ settingsPath, targetDir, agDir }),
      path.resolve(settingsDir)
    );
    assert.equal(
      starBadgeBackend.resolveSealDir({ targetDir, agDir }),
      path.resolve(targetDir)
    );
    assert.equal(
      starBadgeBackend.resolveSealDir({ agDir: path.join(agDir, 'custom_plan_v1.json') }),
      path.resolve(agDir)
    );

    const envStateDir = path.join(tmp.dir, 'env-state');
    assert.equal(
      starBadgeBackend.resolveSealDir({ env: { AG_METER_STATE_DIR: envStateDir }, platform: 'win32' }),
      path.resolve(envStateDir)
    );

    const winLocal = path.join(tmp.dir, 'win-local');
    assert.equal(
      starBadgeBackend.resolveSealDir({ env: { LOCALAPPDATA: winLocal }, platform: 'win32', homeDir: tmp.dir }),
      path.join(winLocal, 'AntigravityContextMeter')
    );

    assert.equal(
      starBadgeBackend.resolveSealDir({ env: {}, platform: 'darwin', homeDir: tmp.dir }),
      path.join(tmp.dir, 'Library', 'Application Support', 'AntigravityContextMeter')
    );

    const linuxXdg = path.join(tmp.dir, 'xdg-state');
    assert.equal(
      starBadgeBackend.resolveSealDir({ env: { XDG_STATE_HOME: linuxXdg }, platform: 'linux', homeDir: tmp.dir }),
      path.join(linuxXdg, 'AntigravityContextMeter')
    );

    const badge = {
      username: 'cross-caller',
      claimed: true,
      badgeNumber: 42,
      tier: 'founder',
      claimedAt: '2026-12-25T00:00:00.000Z',
      machineFingerprint: starBadgeBackend.computeMachineFingerprint({ hostname: 'H1', osUsername: 'U1' })
    };
    const writeRes = starBadgeBackend.writeMachineSeal(badge, {
      stateDir,
      settingsPath,
      hostname: 'H1',
      osUsername: 'U1'
    });
    assert.equal(writeRes.ok, true);
    assert.equal(path.dirname(writeRes.path), path.resolve(stateDir));

    const checkRes = starBadgeBackend.verifyStarBadgeWithSeal(badge, {
      stateDir,
      hostname: 'H1',
      osUsername: 'U1'
    });
    assert.equal(checkRes.sealValid, true);
    assert.equal(checkRes.badge.claimed, true);
  } finally {
    tmp.cleanup();
  }
});

test('R26-08-3: verifyStarBadgeAsync forwards proxySettings, proxyUrl, proxyMod, resolveProxy, and transportMod across all requestJsonGet hops', async () => {
  const tmp = createTempDir('acv-w26-proxy-forward-');
  const nowMs = Date.parse('2026-12-25T04:00:00Z');
  const recentIso = new Date(nowMs - 60 * 1000).toISOString();
  const resolveProxyCalls = [];
  const seenProxyMods = [];
  const customProxySettings = { httpProxy: 'http://127.0.0.1:17890', strict: false };
  const customProxyUrl = 'http://127.0.0.1:17891';
  const customProxyMod = {
    marker: 'custom-proxy-mod',
    isLoopbackHost: () => false,
    matchesNoProxy: () => false
  };

  const { transportMod, calls } = createMockTransport((reqOpts) => {
    const reqPath = String(reqOpts.path || '');
    if (reqPath.startsWith('/users/proxy-user/starred')) {
      return {
        status: 200,
        body: [
          { starred_at: recentIso, repo: { full_name: 'other/repo-1' } }
        ]
      };
    }
    if (reqPath === '/user') {
      return { status: 200, body: { login: 'proxy-user' } };
    }
    if (reqPath === '/user/starred/elvisc06/antigravity-context-viewer') {
      return { status: 404, body: { message: 'Not Found' } };
    }
    if (reqPath === '/user/starred/elviscjn-cjn/antigravity-context-viewer') {
      return { status: 204, body: '' };
    }
    if (reqPath === '/repos/elvisc06/antigravity-context-viewer') {
      return { status: 200, body: { stargazers_count: 1024 } };
    }
    return { status: 404, body: '{}' };
  });

  try {
    starBadgeBackend.clearStarBadgeRequestCaches();
    let stored = { ...starBadgeBackend.STAR_BADGE_DEFAULTS };
    const result = await starBadgeBackend.verifyStarBadgeAsync(
      { username: 'proxy-user' },
      {
        apiBaseUrl: 'http://127.0.0.1:19999',
        githubToken: 'ghp_testtoken1234567890',
        maxPages: 1,
        perPage: 1,
        nowMs,
        stateDir: tmp.dir,
        hostname: 'PROXY-HOST',
        osUsername: 'proxy-tester',
        proxySettings: customProxySettings,
        proxyUrl: customProxyUrl,
        proxyMod: customProxyMod,
        transportMod,
        forceProxyForLoopback: true,
        resolveProxy: (hostname, proxySettings, opts) => {
          resolveProxyCalls.push({
            hostname,
            proxySettings,
            proxyUrl: opts.proxyUrl,
            proxyMod: opts.proxyMod,
            forceProxyForLoopback: opts.forceProxyForLoopback
          });
          seenProxyMods.push(opts.proxyMod);
          return null;
        },
        readStarBadge: () => stored,
        writeStarBadge: (next) => { stored = next; }
      }
    );

    assert.equal(result.ok, true);
    assert.equal(result.badgeNumber, 1024);
    assert.equal(calls.length, 5);
    assert.equal(resolveProxyCalls.length, 5);

    const reqPaths = calls.map((c) => c.path);
    assert.ok(reqPaths.some((p) => p.startsWith('/users/proxy-user/starred')));
    assert.ok(reqPaths.includes('/user'));
    assert.ok(reqPaths.includes('/user/starred/elvisc06/antigravity-context-viewer'));
    assert.ok(reqPaths.includes('/user/starred/elviscjn-cjn/antigravity-context-viewer'));
    assert.ok(reqPaths.includes('/repos/elvisc06/antigravity-context-viewer'));

    for (const entry of resolveProxyCalls) {
      assert.equal(entry.proxySettings, customProxySettings);
      assert.equal(entry.proxyUrl, customProxyUrl);
      assert.equal(entry.proxyMod, customProxyMod);
      assert.equal(entry.forceProxyForLoopback, true);
    }
    assert.ok(seenProxyMods.every((m) => m === customProxyMod));
  } finally {
    starBadgeBackend.clearStarBadgeRequestCaches();
    tmp.cleanup();
  }
});

test('R26-08-4: runGhCommandAsync safely merges meter-proxy env into child process and respects disabled proxy', async () => {
  const mockProxyMod = {
    buildCliProxyEnv(baseEnv) {
      return {
        ...baseEnv,
        HTTP_PROXY: 'http://127.0.0.1:7897',
        http_proxy: 'http://127.0.0.1:7897',
        HTTPS_PROXY: 'http://127.0.0.1:7897',
        https_proxy: 'http://127.0.0.1:7897',
        ALL_PROXY: 'http://127.0.0.1:7897',
        all_proxy: 'http://127.0.0.1:7897',
        NO_PROXY: 'localhost,127.0.0.1',
        no_proxy: 'localhost,127.0.0.1',
        TERM: 'xterm-256color',
        COLORTERM: 'truecolor'
      };
    }
  };

  let runnerCapturedEnv = null;
  const runnerRes = await starBadgeBackend.runGhCommandAsync(['api', 'user', '--jq', '.login'], {
    env: { PATH: '/usr/bin', ELECTRON_RUN_AS_NODE: '1' },
    proxyMod: mockProxyMod,
    ghRunner: async (_args, runOpts) => {
      runnerCapturedEnv = runOpts.env;
      return { ok: true, stdout: 'alice\n', stderr: '', code: 0 };
    }
  });
  assert.equal(runnerRes.ok, true);
  assert.equal(runnerCapturedEnv.HTTPS_PROXY, 'http://127.0.0.1:7897');
  assert.equal(runnerCapturedEnv.HTTP_PROXY, 'http://127.0.0.1:7897');
  assert.equal(runnerCapturedEnv.NO_PROXY, 'localhost,127.0.0.1');
  assert.equal('ELECTRON_RUN_AS_NODE' in runnerCapturedEnv, false);
  assert.equal(runnerCapturedEnv.TERM, undefined);

  let execCapturedEnv = null;
  const execRes = await starBadgeBackend.runGhCommandAsync(['api', 'user'], {
    platform: 'linux',
    ghPath: '/usr/bin/gh',
    env: { PATH: '/usr/bin', ELECTRON_RUN_AS_NODE: '1' },
    proxyUrl: 'http://127.0.0.1:18888',
    execFile: (_bin, _args, execOpts, cb) => {
      execCapturedEnv = execOpts.env;
      cb(null, 'bob\n', '');
    }
  });
  assert.equal(execRes.ok, true);
  assert.equal(execCapturedEnv.HTTPS_PROXY, 'http://127.0.0.1:18888');
  assert.equal(execCapturedEnv.https_proxy, 'http://127.0.0.1:18888');
  assert.equal(execCapturedEnv.HTTP_PROXY, 'http://127.0.0.1:18888');
  assert.equal('ELECTRON_RUN_AS_NODE' in execCapturedEnv, false);

  let disabledCapturedEnv = null;
  await starBadgeBackend.runGhCommandAsync(['api', 'user'], {
    env: { PATH: '/usr/bin' },
    useProxy: false,
    proxyMod: mockProxyMod,
    ghRunner: async (_args, runOpts) => {
      disabledCapturedEnv = runOpts.env;
      return { ok: true, stdout: 'alice\n', stderr: '', code: 0 };
    }
  });
  assert.equal(disabledCapturedEnv.HTTPS_PROXY, undefined);
  assert.equal(disabledCapturedEnv.HTTP_PROXY, undefined);

  const preservedEnv = starBadgeBackend.buildGhCommandEnv({
    env: { HTTPS_PROXY: 'http://127.0.0.1:9001' },
    proxyMod: mockProxyMod
  });
  assert.equal(preservedEnv.HTTPS_PROXY, 'http://127.0.0.1:9001');
  assert.equal(preservedEnv.HTTP_PROXY, 'http://127.0.0.1:7897');
});

test('R26-09-1: display URLs align to elvisc06/antigravity-context-viewer while preserving dual-owner compatibility', () => {
  const expectedRepoUrl = 'https://github.com/elvisc06/antigravity-context-viewer';

  assert.equal(starBadgeUi.STAR_BADGE_REPO_URL, expectedRepoUrl);
  assert.equal(quickPortalUi.REPO_BASE_URL, expectedRepoUrl);
  assert.equal(quickPortalUi.ISSUE_NEW_URL, `${expectedRepoUrl}/issues/new`);
  assert.equal(quickPortalUi.PR_CONTRIBUTING_URL, `${expectedRepoUrl}/blob/main/CONTRIBUTING.md`);
  assert.equal(quickPortalUi.PR_COMPARE_URL, `${expectedRepoUrl}/compare`);
  assert.equal(quickPortalUi.GUESTBOOK_ISSUE_URL, `${expectedRepoUrl}/issues/161`);

  assert.equal(quickPortalUi.isSafeHttpsUrl('https://github.com/elvisc06/antigravity-context-viewer/issues/161'), true);
  assert.equal(quickPortalUi.isSafeHttpsUrl('https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/161'), true);
  assert.equal(quickPortalUi.isSafeHttpsUrl('https://github.com/evil-owner/antigravity-context-viewer/issues/161'), false);

  assert.equal(sessionExport.PROJECT_BRAND_URL, expectedRepoUrl);
  const mdOut = sessionExport.renderTranscriptMarkdown(
    { conversationId: 'conv-brand-check', title: 'Brand Check', turns: [] },
    { pluginVersion: '1.1.54' }
  );
  assert.ok(mdOut.includes(expectedRepoUrl));
  const htmlOut = sessionExport.renderTranscriptHtml(
    { conversationId: 'conv-brand-check', title: 'Brand Check', turns: [] },
    { pluginVersion: '1.1.54' }
  );
  assert.ok(htmlOut.includes(expectedRepoUrl));

  const loungeSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'community-lounge.js'), 'utf8');
  assert.ok(loungeSrc.includes("const REPO_FULL_NAME = 'elvisc06/antigravity-context-viewer';"));
  assert.ok(loungeSrc.includes("const KNOWN_REPO_OWNER_LOGINS = new Set(['elvisc06', 'elviscjn-cjn']);"));
  assert.ok(loungeSrc.includes('github\\.com\\/(?:elviscjn-cjn|elvisc06)\\/antigravity-context-viewer'));
  assert.ok(loungeSrc.includes("statusTooltip: 'Open elvisc06/antigravity-context-viewer Issues on GitHub'"));
  assert.ok(loungeSrc.includes("loadingIndexSub: 'Connecting to elvisc06/antigravity-context-viewer'"));
  assert.ok(loungeSrc.includes("loadingIndexSub: '\\u6b63\\u5728\\u62c9\\u53d6 elvisc06/antigravity-context-viewer \\u6700\\u65b0\\u52a8\\u6001'"));
  assert.ok(loungeSrc.includes("loadingIndexSub: '\\u6b63\\u5728\\u62c9\\u53d6 elvisc06/antigravity-context-viewer \\u6700\\u65b0\\u52d5\\u614b'"));
  assert.ok(loungeSrc.includes("author: 'elvisc06',"));
});

test('R26-09-2: meter-community-submit targets canonical elvisc06 while recognizing both elvisc06 and elviscjn-cjn as OWNER and in extractCreatedUrl', async () => {
  assert.equal(communitySubmit.COMMUNITY_REPO_OWNER, 'elvisc06');
  assert.equal(communitySubmit.COMMUNITY_LEGACY_REPO_OWNER, 'elviscjn-cjn');
  assert.equal(communitySubmit.isKnownCommunityRepoOwner('elvisc06'), true);
  assert.equal(communitySubmit.isKnownCommunityRepoOwner('ELVISC06'), true);
  assert.equal(communitySubmit.isKnownCommunityRepoOwner('elviscjn-cjn'), true);
  assert.equal(communitySubmit.isKnownCommunityRepoOwner('random-contributor'), false);

  const noisyIssueOutput = [
    'See reference https://github.com/other-org/other-repo/issues/12',
    'https://github.com/elvisc06/antigravity-context-viewer/issues/777'
  ].join('\n');
  assert.deepEqual(communitySubmit.extractCreatedUrl(noisyIssueOutput, 'issue'), {
    url: 'https://github.com/elvisc06/antigravity-context-viewer/issues/777',
    number: 777
  });

  const noisyPrOutput = [
    'Fork ref https://github.com/someone/antigravity-context-viewer/pull/5',
    'https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/888'
  ].join('\n');
  assert.deepEqual(communitySubmit.extractCreatedUrl(noisyPrOutput, 'pr'), {
    url: 'https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/888',
    number: 888
  });

  const seenPaths = [];
  let responseAuthor = 'elvisc06';
  const srv = await startLocalServer((req, res) => {
    seenPaths.push(req.url);
    if (req.method === 'POST' && req.url === '/repos/elvisc06/antigravity-context-viewer/issues') {
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        number: 901,
        state: 'open',
        html_url: 'https://github.com/elvisc06/antigravity-context-viewer/issues/901',
        user: { login: responseAuthor }
      }));
      return;
    }
    if (req.method === 'POST' && req.url === '/repos/elvisc06/antigravity-context-viewer/pulls') {
      res.writeHead(201, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        number: 902,
        state: 'open',
        html_url: 'https://github.com/elvisc06/antigravity-context-viewer/pull/902',
        user: { login: responseAuthor }
      }));
      return;
    }
    res.writeHead(404);
    res.end('{}');
  });

  try {
    communitySubmit.clearCommunityLoungeFeedCache();
    communitySubmit.clearCommunitySubmitCapabilityCache();

    responseAuthor = 'elvisc06';
    const apiIssueNewOwner = await communitySubmit.submitCommunityIssue(
      { title: 'Dual owner API issue test', body: 'Verifying elvisc06 owner badge', githubToken: 'ghp_mocktoken1234567890' },
      { apiBaseUrl: srv.baseUrl, useProxy: false }
    );
    assert.equal(apiIssueNewOwner.ok, true);
    assert.equal(apiIssueNewOwner.thread.authorAssociation, 'OWNER');

    responseAuthor = 'elviscjn-cjn';
    const apiPrLegacyOwner = await communitySubmit.submitCommunityPr(
      {
        title: 'Dual owner API PR test',
        head: 'elviscjn-cjn:feat/dual-owner',
        base: 'main',
        body: 'Verifying elviscjn-cjn owner badge',
        githubToken: 'ghp_mocktoken1234567890'
      },
      { apiBaseUrl: srv.baseUrl, useProxy: false }
    );
    assert.equal(apiPrLegacyOwner.ok, true);
    assert.equal(apiPrLegacyOwner.thread.authorAssociation, 'OWNER');

    responseAuthor = 'community-dev';
    const apiIssueNormal = await communitySubmit.submitCommunityIssue(
      { title: 'Regular user API issue test', body: 'Verifying regular user badge', githubToken: 'ghp_mocktoken1234567890' },
      { apiBaseUrl: srv.baseUrl, useProxy: false }
    );
    assert.equal(apiIssueNormal.ok, true);
    assert.equal(apiIssueNormal.thread.authorAssociation, 'NONE');

    assert.ok(seenPaths.includes('/repos/elvisc06/antigravity-context-viewer/issues'));
    assert.ok(seenPaths.includes('/repos/elvisc06/antigravity-context-viewer/pulls'));

    const ghIssueOwner = await communitySubmit.submitCommunityIssue(
      { title: 'Dual owner gh issue test', body: 'Verifying gh-cli elvisc06 owner badge' },
      {
        forceGhDetect: true,
        useProxy: false,
        ghRunner: async (args) => {
          if (args[0] === 'auth') {
            return { ok: true, stdout: 'Logged in to github.com account elvisc06 (keyring)', stderr: '', code: 0 };
          }
          return { ok: true, stdout: 'https://github.com/elvisc06/antigravity-context-viewer/issues/903\n', stderr: '', code: 0 };
        }
      }
    );
    assert.equal(ghIssueOwner.ok, true);
    assert.equal(ghIssueOwner.thread.authorAssociation, 'OWNER');

    const ghPrOwner = await communitySubmit.submitCommunityPr(
      {
        title: 'Dual owner gh PR test',
        head: 'elvisc06:feat/dual-owner-pr',
        base: 'main',
        body: 'Verifying gh-cli elvisc06 PR owner badge'
      },
      {
        forceGhDetect: true,
        useProxy: false,
        ghRunner: async (args) => {
          if (args[0] === 'auth') {
            return { ok: true, stdout: 'Logged in to github.com account elvisc06 (keyring)', stderr: '', code: 0 };
          }
          return { ok: true, stdout: 'https://github.com/elvisc06/antigravity-context-viewer/pull/904\n', stderr: '', code: 0 };
        }
      }
    );
    assert.equal(ghPrOwner.ok, true);
    assert.equal(ghPrOwner.thread.authorAssociation, 'OWNER');
  } finally {
    communitySubmit.clearCommunityLoungeFeedCache();
    communitySubmit.clearCommunitySubmitCapabilityCache();
    await srv.close();
  }
});
