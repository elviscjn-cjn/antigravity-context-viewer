'use strict';
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const starBadge = require('../lib/meter-star-badge');

test('normalizeGithubUsernameInput strips @ prefix and GitHub profile URLs cleanly', () => {
  assert.equal(starBadge.normalizeGithubUsernameInput('@yfy2333'), 'yfy2333');
  assert.equal(starBadge.normalizeGithubUsernameInput('https://github.com/yfy2333'), 'yfy2333');
  assert.equal(starBadge.normalizeGithubUsernameInput('https://github.com/yfy2333/?tab=stars'), 'yfy2333');
  assert.equal(starBadge.normalizeGithubUsernameInput('github.com/yfy2333/'), 'yfy2333');
  assert.equal(starBadge.normalizeGithubUsernameInput('  <yfy2333>  '), 'yfy2333');
});

test('verifyStarBadgeAsync accepts @username and profile URLs and matches elvisc06 renamed repo', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-star-resil-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const res = await starBadge.verifyStarBadgeAsync(
    { username: 'https://github.com/yfy2333' },
    {
      stateDir: tmp,
      skipGhDetect: true,
      fetchImpl: async (url) => {
        if (url.includes('/users/yfy2333/starred')) {
          return {
            status: 200,
            headers: {},
            data: [{ starred_at: '2026-12-24T11:32:18Z', repo: { id: 1079825753, full_name: 'elvisc06/antigravity-context-viewer' } }]
          };
        }
        return {
          status: 200,
          headers: {},
          data: { id: 1079825753, full_name: 'elvisc06/antigravity-context-viewer', stargazers_count: 3736 }
        };
      }
    }
  );
  assert.equal(res.ok, true);
  assert.equal(res.starBadge.username, 'yfy2333');
  assert.equal(res.starBadge.claimed, true);
});

test('verifyStarBadgeAsync retries anonymously on expired 401 token and falls back to read-only gh CLI on 403 rate limit', async (t) => {
  const tmp1 = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-star-401-'));
  const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-star-403-'));
  t.after(() => {
    fs.rmSync(tmp1, { recursive: true, force: true });
    fs.rmSync(tmp2, { recursive: true, force: true });
  });

  const authHeadersSeen = [];
  const res401 = await starBadge.verifyStarBadgeAsync(
    { username: '@yfy2333' },
    {
      stateDir: tmp1,
      githubToken: 'ghp_expired_token_123',
      skipGhDetect: true,
      fetchImpl: async (url, init) => {
        authHeadersSeen.push(Boolean(init?.headers?.Authorization));
        if (init?.headers?.Authorization) {
          return { status: 401, headers: {}, data: { message: 'Bad credentials' } };
        }
        if (url.includes('/users/yfy2333/starred')) {
          return {
            status: 200,
            headers: {},
            data: [{ starred_at: '2026-12-24T11:32:18Z', repo: { full_name: 'elvisc06/antigravity-context-viewer' } }]
          };
        }
        return { status: 200, headers: {}, data: { stargazers_count: 3736 } };
      }
    }
  );
  assert.equal(res401.ok, true);
  assert.equal(authHeadersSeen[0], true);
  assert.equal(authHeadersSeen[1], false);

  const res403Fallback = await starBadge.verifyStarBadgeAsync(
    { username: 'yfy2333' },
    {
      stateDir: tmp2,
      allowGhVerifyFallback: true,
      fetchImpl: async () => ({
        status: 403,
        headers: { 'x-ratelimit-remaining': '0' },
        data: { message: 'API rate limit exceeded' }
      }),
      ghRunner: async (args) => {
        const joined = args.join(' ');
        if (joined.includes('users/yfy2333/starred')) {
          return {
            ok: true,
            code: 0,
            stdout: JSON.stringify([{ starred_at: '2026-12-24T11:32:18Z', repo: { full_name: 'elvisc06/antigravity-context-viewer' } }]),
            stderr: ''
          };
        }
        return { ok: false, code: 1, stdout: '', stderr: 'not mocked' };
      }
    }
  );
  assert.equal(res403Fallback.ok, true);
  assert.equal(res403Fallback.starBadge.username, 'yfy2333');
});

test('oneClick mode succeeds via elvisc06 fallback when legacy PUT hits 307 rename failure', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-star-oneclick-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const calls = [];
  const res = await starBadge.verifyStarBadgeAsync(
    { oneClick: true },
    {
      stateDir: tmp,
      fetchImpl: async () => ({ status: 200, headers: {}, data: { stargazers_count: 3736 } }),
      ghRunner: async (args) => {
        const cmd = args.join(' ');
        calls.push(cmd);
        if (cmd === '--version') return { ok: true, code: 0, stdout: 'gh version 2.60.0', stderr: '' };
        if (cmd === 'api user --jq .login') return { ok: true, code: 0, stdout: 'yfy2333\n', stderr: '' };
        if (cmd === 'api -X PUT /user/starred/elviscjn-cjn/antigravity-context-viewer') {
          return { ok: false, code: 1, stdout: '', stderr: 'HTTP 307Moved' };
        }
        if (cmd === 'api user/starred/elvisc06/antigravity-context-viewer') {
          return { ok: true, code: 0, stdout: '', stderr: '' };
        }
        return { ok: false, code: 1, stdout: '', stderr: '' };
      }
    }
  );
  assert.equal(res.ok, true);
  assert.equal(res.starBadge.username, 'yfy2333');
  assert.ok(calls.includes('api user/starred/elvisc06/antigravity-context-viewer'));
});
