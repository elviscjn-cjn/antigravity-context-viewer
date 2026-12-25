'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT_DIR = path.resolve(__dirname, '..');
const githubHttp = require('../lib/meter-github-http');
const communitySubmit = require('../lib/meter-community-submit');
const starBadge = require('../lib/meter-star-badge');

test('meter-github-http exports shared helpers with zero dependency on callers', () => {
  assert.ok(githubHttp.GITHUB_ALLOWED_REDIRECT_HOSTS instanceof Set);
  assert.equal(githubHttp.GITHUB_ALLOWED_REDIRECT_HOSTS.has('api.github.com'), true);
  assert.equal(githubHttp.GITHUB_ALLOWED_REDIRECT_HOSTS.has('github.com'), true);
  assert.equal(typeof githubHttp.isLoopbackHostName, 'function');
  assert.equal(typeof githubHttp.readRespHeaderCaseInsensitive, 'function');
  assert.equal(typeof githubHttp.parseGithubRateLimitHeaders, 'function');
  assert.equal(typeof githubHttp.classifyGithubErrorCategory, 'function');
  assert.equal(typeof githubHttp.isAllowedGithubRedirectTarget, 'function');
  assert.equal(typeof githubHttp.shouldKeepAuthHeaderOnRedirect, 'function');
  assert.equal(typeof githubHttp.stripSensitiveHeadersForRedirect, 'function');
  assert.equal(typeof githubHttp.parseCanonicalRepoRedirect, 'function');

  const src = fs.readFileSync(path.join(ROOT_DIR, 'lib', 'meter-github-http.js'), 'utf8');
  assert.equal(src.includes('meter-community-submit'), false);
  assert.equal(src.includes('meter-star-badge'), false);
});

test('callers reuse shared parseGithubRateLimitHeaders and have no local duplicate helper definitions', () => {
  assert.equal(communitySubmit.parseGithubRateLimitHeaders, githubHttp.parseGithubRateLimitHeaders);
  assert.equal(starBadge.parseGithubRateLimitHeaders, githubHttp.parseGithubRateLimitHeaders);

  const communitySrc = fs.readFileSync(path.join(ROOT_DIR, 'lib', 'meter-community-submit.js'), 'utf8');
  const starSrc = fs.readFileSync(path.join(ROOT_DIR, 'lib', 'meter-star-badge.js'), 'utf8');

  for (const fnName of [
    'isLoopbackHostName',
    'isLoopbackHost',
    'readRespHeaderCaseInsensitive',
    'readHeaderValueCaseInsensitive',
    'parseGithubRateLimitHeaders',
    'isAllowedGithubRedirectTarget',
    'isAllowedStarRedirectTarget',
    'shouldKeepAuthHeaderOnRedirect',
    'stripSensitiveHeadersForRedirect'
  ]) {
    const defRe = new RegExp(`function\\s+${fnName}\\s*\\(`);
    assert.equal(defRe.test(communitySrc), false, `meter-community-submit.js should not define ${fnName}`);
    assert.equal(defRe.test(starSrc), false, `meter-star-badge.js should not define ${fnName}`);
  }
});

test('isLoopbackHostName, readRespHeaderCaseInsensitive, and parseGithubRateLimitHeaders', () => {
  assert.equal(githubHttp.isLoopbackHostName('127.0.0.1'), true);
  assert.equal(githubHttp.isLoopbackHostName('LOCALHOST'), true);
  assert.equal(githubHttp.isLoopbackHostName('[::1]'), true);
  assert.equal(githubHttp.isLoopbackHostName('api.github.com'), false);

  assert.equal(githubHttp.readRespHeaderCaseInsensitive({ 'X-RateLimit-Remaining': '42' }, 'x-ratelimit-remaining'), '42');
  assert.equal(githubHttp.readRespHeaderCaseInsensitive({ 'Set-Cookie': ['a=1', 'b=2'] }, 'set-cookie'), 'a=1, b=2');
  const mapLike = { get: (k) => (k === 'etag' ? '"abc"' : null) };
  assert.equal(githubHttp.readRespHeaderCaseInsensitive(mapLike, 'ETag'), '"abc"');
  assert.equal(githubHttp.readRespHeaderCaseInsensitive(null, 'etag'), '');

  const nowMs = Date.parse('2026-12-24T00:00:00Z');
  const rl1 = githubHttp.parseGithubRateLimitHeaders({
    'X-RateLimit-Limit': '60',
    'X-RateLimit-Remaining': '0',
    'X-RateLimit-Reset': '1800000000'
  }, nowMs);
  assert.deepEqual(rl1, {
    limit: 60,
    remaining: 0,
    resetEpochSec: 1800000000,
    resetAtIso: new Date(1800000000 * 1000).toISOString(),
    retryAfterSec: null
  });

  const rl2 = githubHttp.parseGithubRateLimitHeaders({
    'Retry-After': 'Thu, 24 Dec 2026 00:01:30 GMT'
  }, nowMs);
  assert.equal(rl2.retryAfterSec, 90);
  assert.equal(rl2.resetEpochSec, Math.ceil(nowMs / 1000) + 90);
});

test('redirect allowlisting, auth retention, and sensitive header stripping', () => {
  const apiUrl = new URL('https://api.github.com/repos/a/b');
  const webUrl = new URL('https://github.com/a/b');
  const httpWebUrl = new URL('http://github.com/a/b');
  const evilUrl = new URL('https://evil.example.com/a/b');
  const localHttps = new URL('https://127.0.0.1:8443/repos/a/b');
  const localHttp = new URL('http://localhost:8080/repos/a/b');

  assert.equal(githubHttp.isAllowedGithubRedirectTarget(apiUrl, webUrl), true);
  assert.equal(githubHttp.isAllowedGithubRedirectTarget(apiUrl, httpWebUrl), false);
  assert.equal(githubHttp.isAllowedGithubRedirectTarget(apiUrl, evilUrl), false);
  assert.equal(githubHttp.isAllowedGithubRedirectTarget(localHttps, localHttp), true);

  assert.equal(githubHttp.shouldKeepAuthHeaderOnRedirect(apiUrl, webUrl), true);
  assert.equal(githubHttp.shouldKeepAuthHeaderOnRedirect(apiUrl, evilUrl), false);
  assert.equal(githubHttp.shouldKeepAuthHeaderOnRedirect(localHttp, new URL('http://localhost:8080/other')), true);
  assert.equal(githubHttp.shouldKeepAuthHeaderOnRedirect(localHttp, new URL('http://127.0.0.1:8080/other')), false);

  const stripped = githubHttp.stripSensitiveHeadersForRedirect({
    Authorization: 'Bearer secret',
    Cookie: 'sid=123',
    'Proxy-Authorization': 'Basic abc',
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Antigravity-Context-Viewer'
  });
  assert.deepEqual(stripped, {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Antigravity-Context-Viewer'
  });
});

test('parseCanonicalRepoRedirect handles repository ID and renamed repo paths', () => {
  const orig = new URL('https://api.github.com/repos/elviscjn-cjn/antigravity-context-viewer/issues');
  const byId = new URL('https://api.github.com/repositories/1079825753/issues');
  const renamed = new URL('https://api.github.com/repos/elvisc06/antigravity-context-viewer/issues');
  const unrelatedOrig = new URL('https://api.github.com/repos/other/repo/issues');
  const similarOrig = new URL('https://api.github.com/repos/elviscjn-cjn/antigravity-context-viewer-copy/issues');
  assert.equal(
    githubHttp.parseCanonicalRepoRedirect(similarOrig, byId, 'elviscjn-cjn', 'antigravity-context-viewer'),
    null
  );
  assert.equal(
    githubHttp.parseCanonicalRepoRedirect(new URL('https://api.github.com/repos/Elvisc06/Antigravity-Context-Viewer'), byId, 'elvisc06', 'antigravity-context-viewer')?.repoId,
    1079825753
  );

  assert.deepEqual(
    githubHttp.parseCanonicalRepoRedirect(orig, byId, 'elviscjn-cjn', 'antigravity-context-viewer'),
    {
      kind: 'repo_id',
      origin: 'https://api.github.com',
      prefix: '/repositories/1079825753',
      repoId: 1079825753
    }
  );
  assert.deepEqual(
    githubHttp.parseCanonicalRepoRedirect(orig, renamed, 'elviscjn-cjn', 'antigravity-context-viewer'),
    {
      kind: 'renamed',
      origin: 'https://api.github.com',
      prefix: '/repos/elvisc06/antigravity-context-viewer',
      owner: 'elvisc06',
      repo: 'antigravity-context-viewer',
      fullName: 'elvisc06/antigravity-context-viewer'
    }
  );
  assert.equal(
    githubHttp.parseCanonicalRepoRedirect(unrelatedOrig, byId, 'elviscjn-cjn', 'antigravity-context-viewer'),
    null
  );
});

test('meter-community-submit classifyGithubErrorCategory preserves exact branches', () => {
  const classify = communitySubmit.classifyGithubErrorCategory;

  assert.equal(classify(null), 'network_offline');
  assert.equal(classify({ ok: true, status: 200 }), null);
  assert.equal(classify({ ok: false, status: 304 }), null);
  assert.equal(classify({ ok: false, status: 401 }), 'auth_expired');
  assert.equal(classify({ ok: false, status: 429 }), 'rate_limited');
  assert.equal(classify({ ok: false, status: 502 }), 'network_offline');

  // hasAuthToken gate on 403 auth errors
  const reqAuthRes = { ok: false, status: 403, headers: {}, data: { message: 'Resource requires authentication' } };
  assert.equal(classify(reqAuthRes, false), null);
  assert.equal(classify(reqAuthRes, true), 'auth_expired');

  const badCredsRes = { ok: false, status: 403, headers: {}, data: { message: 'Bad credentials' } };
  assert.equal(classify(badCredsRes, false), null);
  assert.equal(classify(badCredsRes, true), 'auth_expired');

  // api rate limit matches; quota exceeded does not match in community-submit
  assert.equal(
    classify({ ok: false, status: 403, headers: {}, data: { message: 'API rate limit exceeded' } }, false),
    'rate_limited'
  );
  assert.equal(
    classify({ ok: false, status: 403, headers: {}, data: { message: 'Quota exceeded for request' } }, false),
    null
  );
});

test('meter-star-badge classifyGithubErrorCategory preserves exact branches', () => {
  const classify = starBadge.classifyGithubErrorCategory;

  assert.equal(classify(null), 'network_offline');
  assert.equal(classify({ ok: true, status: 200 }), null);
  assert.equal(classify({ ok: false, status: 304 }), null);
  assert.equal(classify({ ok: false, status: 401 }), 'auth_expired');
  assert.equal(classify({ ok: false, status: 429 }), 'rate_limited');
  assert.equal(classify({ ok: false, status: 503 }), 'network_offline');

  // Unconditional 403 auth-error matching without requires authentication
  assert.equal(
    classify({ ok: false, status: 403, headers: {}, data: { message: 'Bad credentials' } }),
    'auth_expired'
  );
  assert.equal(
    classify({ ok: false, status: 403, headers: {}, data: { message: 'Token expired' } }),
    'auth_expired'
  );
  assert.equal(
    classify({ ok: false, status: 403, headers: {}, data: { message: 'Resource requires authentication' } }),
    null
  );

  // quota exceeded matches in star-badge
  assert.equal(
    classify({ ok: false, status: 403, headers: {}, data: { message: 'Quota exceeded for request' } }),
    'rate_limited'
  );
});

test('scripts/build-vscode.js includes meter-github-http.js in VSCODE_RUNTIME_FILES', () => {
  const buildVscodeSrc = fs.readFileSync(path.join(ROOT_DIR, 'scripts', 'build-vscode.js'), 'utf8');
  const match = buildVscodeSrc.match(/const VSCODE_RUNTIME_FILES = \[([\s\S]*?)\];/);
  assert.ok(match, 'VSCODE_RUNTIME_FILES list should exist in scripts/build-vscode.js');
  const files = [...match[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.equal(files.includes('meter-github-http.js'), true);
});
