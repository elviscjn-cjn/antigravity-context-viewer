'use strict';

process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const mcp = require('../lib/meter-mcp');
const wsFs = require('../lib/meter-workspace-fs');

function makeTempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('R30-03.1: buildSanitizedAccountSummary parses shared_gemini_helium buckets and flat keys with reset timestamps and noPermission guard', () => {
  const reset5h = '2026-12-25T16:30:00.000Z';
  const reset7d = '2026-12-31T00:00:00.000Z';

  const nested = mcp.buildSanitizedAccountSummary({
    email: 'helium.nested@example.com',
    isActive: true,
    planTier: 'Google AI Pro',
    quota_snapshot: {
      pools: [
        {
          poolKey: 'shared_gemini_main',
          buckets: [
            { windowKey: 'five_hour', remainingFraction: 0.9, resetTimeIso: '2026-12-25T18:00:00.000Z' },
            { windowKey: 'weekly', remainingFraction: 0.8, resetTimeIso: reset7d }
          ]
        },
        {
          poolKey: 'shared_gemini_helium',
          buckets: [
            { windowKey: 'five_hour', remainingFraction: 0, resetTimeIso: reset5h },
            { windowKey: 'weekly', remainingFraction: 0.42, resetTimeIso: reset7d }
          ]
        }
      ]
    }
  }, 0);

  assert.equal(nested.quotas.helium5hPct, 0);
  assert.equal(nested.quotas.helium7dPct, 42);
  assert.equal(nested.quotas.helium5hResetAt, reset5h);
  assert.equal(nested.quotas.helium7dResetAt, reset7d);
  assert.equal(nested.minPoolPct, 0);
  assert.equal(nested.compositeScore, Math.round((90 + 80 + 0 + 42) / 4));

  const flat = mcp.buildSanitizedAccountSummary({
    email: 'helium.flat@example.com',
    planTier: 'Ultra',
    quota: {
      'shared_gemini_helium:5h': { remainingPct: 76, resetAt: reset5h },
      'shared_gemini_helium:weekly': { remainingPct: 64, resetAt: reset7d }
    }
  }, 1);

  assert.equal(flat.quotas.helium5hPct, 76);
  assert.equal(flat.quotas.helium7dPct, 64);
  assert.equal(flat.quotas.helium5hResetAt, reset5h);
  assert.equal(flat.quotas.helium7dResetAt, reset7d);

  const noPerm = mcp.buildSanitizedAccountSummary({
    email: 'helium.noperm@example.com',
    quota_snapshot: {
      pools: [
        {
          poolKey: 'shared_gemini_main',
          buckets: [{ windowKey: '5h', remainingFraction: 0.85 }]
        },
        {
          poolKey: 'shared_gemini_helium',
          noPermission: true,
          buckets: [{ windowKey: '5h', remainingFraction: 0 }]
        }
      ]
    }
  }, 2);

  assert.equal('helium5hPct' in noPerm.quotas, false);
  assert.equal('helium7dPct' in noPerm.quotas, false);
  assert.equal(noPerm.minPoolPct, 85);
});

test('R30-03.2: Helium 0% triggers critical switchAdvisory and never prefers another Helium-exhausted backup over a Helium-healthy backup', async () => {
  const nowMs = Date.parse('2026-12-25T14:00:00.000Z');
  const heliumResetIso = '2026-12-25T15:30:00.000Z';
  const laterResetIso = '2026-12-25T19:00:00.000Z';

  const accountsState = {
    accounts: [
      {
        email: 'active.helium@example.com',
        isActive: true,
        planTier: 'Pro',
        access_token: 'ya29.helium_secret_active_1111111111',
        quota: {
          'shared_gemini_main:5h': { remainingPct: 95, resetAt: laterResetIso },
          'shared_gemini_main:7d': { remainingPct: 95, resetAt: laterResetIso },
          'shared_3p_pool:5h': { remainingPct: 90, resetAt: laterResetIso },
          'shared_3p_pool:7d': { remainingPct: 90, resetAt: laterResetIso },
          'shared_gemini_helium:5h': { remainingPct: 0, resetAt: heliumResetIso },
          'shared_gemini_helium:7d': { remainingPct: 50, resetAt: laterResetIso }
        }
      },
      {
        email: 'backup.depleted@example.com',
        isActive: false,
        planTier: 'Ultra',
        quota: {
          'shared_gemini_main:5h': { remainingPct: 100, resetAt: laterResetIso },
          'shared_gemini_main:7d': { remainingPct: 100, resetAt: laterResetIso },
          'shared_3p_pool:5h': { remainingPct: 100, resetAt: laterResetIso },
          'shared_3p_pool:7d': { remainingPct: 100, resetAt: laterResetIso },
          'shared_gemini_helium:5h': { remainingPct: 0, resetAt: laterResetIso },
          'shared_gemini_helium:7d': { remainingPct: 0, resetAt: laterResetIso }
        }
      },
      {
        email: 'backup.helium7d.zero@example.com',
        isActive: false,
        planTier: 'Ultra',
        quota: {
          'shared_gemini_main:5h': { remainingPct: 95 },
          'shared_gemini_main:7d': { remainingPct: 95 },
          'shared_3p_pool:5h': { remainingPct: 95 },
          'shared_3p_pool:7d': { remainingPct: 95 },
          'shared_gemini_helium:5h': { remainingPct: 80 },
          'shared_gemini_helium:7d': { remainingPct: 0 }
        }
      },
      {
        email: 'backup.healthy@example.com',
        isActive: false,
        planTier: 'Pro',
        quota: {
          'shared_gemini_main:5h': { remainingPct: 55 },
          'shared_gemini_main:7d': { remainingPct: 55 },
          'shared_3p_pool:5h': { remainingPct: 55 },
          'shared_3p_pool:7d': { remainingPct: 55 },
          'shared_gemini_helium:5h': { remainingPct: 82, resetAt: laterResetIso },
          'shared_gemini_helium:7d': { remainingPct: 88, resetAt: laterResetIso }
        }
      }
    ]
  };

  const snap = await mcp.probeAccountsQuotaReadOnly({ accountsState, nowMs });
  assert.deepEqual(snap.lowestActivePool, {
    pool: 'helium5h',
    remainingPct: 0,
    resetAt: heliumResetIso
  });
  assert.equal(snap.switchAdvisory.level, 'critical');
  assert.equal(snap.switchAdvisory.shouldSwitch, true);
  assert.equal(snap.recommendedFallback?.index, 4);
  assert.equal(snap.switchAdvisory.recommendedTargetIndex, 4);
  assert.equal(snap.recommendedFallback?.quotas.helium5hPct, 82);
  assert.equal(snap.recommendedFallback?.quotas.helium7dPct, 88);
  assert.equal(snap.soonestResetAt?.pool, 'helium5h');
  assert.equal(snap.soonestResetAt?.resetAt, heliumResetIso);
  assert.ok(snap.summaryMarkdown.includes('Helium pools:'));
  assert.ok(snap.summaryMarkdown.includes('Hel5H 0%'));
  assert.ok(snap.summaryMarkdown.includes('Hel5H 82%'));
  assert.ok(snap.summaryMarkdown.includes('Hel7D 88%'));

  const html = mcp.renderRemoteAccountsMcpAppHtml(snap);
  assert.ok(html.includes('Helium 5H'));
  assert.ok(html.includes('Helium 7D'));
  assert.ok(html.includes('82%'));
  assert.ok(html.includes('88%'));
  assert.ok(html.includes('CRITICAL'));
  assert.equal(html.includes('active.helium@example.com'), false);
  assert.equal(html.includes('ya29.helium_secret'), false);

  const rpcHtml = await mcp.handleMcpJsonRpcMessage({
    jsonrpc: '2.0',
    id: 71,
    method: 'resources/read',
    params: { uri: mcp.MCP_ACCOUNTS_UI_URI }
  }, { accountsState, nowMs });
  assert.ok(rpcHtml.result.contents[0].text.includes('Helium 5H'));

  const allExhaustedSnap = await mcp.probeAccountsQuotaReadOnly({
    nowMs,
    accountsState: {
      accounts: [
        accountsState.accounts[0],
        accountsState.accounts[1],
        accountsState.accounts[2]
      ]
    }
  });
  assert.equal(allExhaustedSnap.lowestActivePool.pool, 'helium5h');
  assert.equal(allExhaustedSnap.lowestActivePool.remainingPct, 0);
  assert.equal(allExhaustedSnap.switchAdvisory.level, 'critical');
  assert.equal(allExhaustedSnap.switchAdvisory.shouldSwitch, false);
  assert.equal(allExhaustedSnap.recommendedFallback, null);
  assert.equal(allExhaustedSnap.switchAdvisory.recommendedTargetIndex, null);
});

test('R30-03.3: writeRemoteControlInstancesTable retries transient EPERM/EBUSY/EACCES renames with backoff and cleans tmp on failure', (t) => {
  const dir = makeTempDir(t, 'rsi-w30-mcp-rename-');
  const tablePath = path.join(dir, mcp.REMOTE_CONTROL_INSTANCES_FILENAME);

  const transientCodes = ['EPERM', 'EBUSY', 'EACCES'];
  const sleeps = [];
  let renameCalls = 0;
  const okRes = mcp.writeRemoteControlInstancesTable(tablePath, {
    instances: {
      acct1: { accountKey: 'acct1', profileName: 'rc-profile-1', maskedEmail: 'a***@example.com', targetIndex: 1, pid: 12345, startedAt: '2026-12-25T00:00:00.000Z' }
    }
  }, {
    renameSync(src, dst) {
      renameCalls += 1;
      if (renameCalls <= transientCodes.length) {
        const err = new Error(`transient ${transientCodes[renameCalls - 1]}`);
        err.code = transientCodes[renameCalls - 1];
        throw err;
      }
      fs.renameSync(src, dst);
    },
    sleepSync(ms) {
      sleeps.push(ms);
    }
  });

  assert.equal(okRes.ok, true);
  assert.equal(renameCalls, 4);
  assert.equal(sleeps.length, 3);
  const saved = JSON.parse(fs.readFileSync(tablePath, 'utf8'));
  assert.equal(saved.instances.acct1.pid, 12345);
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.endsWith('.tmp')), []);

  const exhaustedSleeps = [];
  let exhaustedCalls = 0;
  const failRes = mcp.writeRemoteControlInstancesTable(tablePath, { instances: {} }, {
    maxRetries: 2,
    retryDelaysMs: [10, 20],
    renameSync() {
      exhaustedCalls += 1;
      const err = new Error('still locked');
      err.code = 'EBUSY';
      throw err;
    },
    sleepSync(ms) {
      exhaustedSleeps.push(ms);
    }
  });
  assert.equal(failRes.ok, false);
  assert.equal(exhaustedCalls, 3);
  assert.deepEqual(exhaustedSleeps, [10, 20]);
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.endsWith('.tmp')), []);

  let nonTransientCalls = 0;
  const nonTransientSleeps = [];
  const noRetryRes = mcp.writeRemoteControlInstancesTable(tablePath, { instances: {} }, {
    renameSync() {
      nonTransientCalls += 1;
      const err = new Error('no space');
      err.code = 'ENOSPC';
      throw err;
    },
    sleepSync(ms) {
      nonTransientSleeps.push(ms);
    }
  });
  assert.equal(noRetryRes.ok, false);
  assert.equal(nonTransientCalls, 1);
  assert.equal(nonTransientSleeps.length, 0);
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.endsWith('.tmp')), []);
});

test('R30-04.1: isSensitiveLocalPath and allowLocalReadOnly strictly block privileged token and local OAuth credential files across platforms and junctions', async (t) => {
  const blockedWin = [
    'C:\\Users\\alice\\AppData\\Local\\AntigravityContextMeter\\.live-session.json',
    'C:\\Users\\alice\\AppData\\Local\\AntigravityContextMeter\\.live-session.json.bak',
    'C:\\Users\\alice\\AppData\\Local\\AntigravityContextMeter\\.cli-ui-server.json',
    'C:\\Users\\alice\\AppData\\Local\\AntigravityContextMeter\\remote-control-instances.json',
    'C:\\Users\\alice\\AppData\\Local\\AntigravityContextMeter\\config-sync-settings.json',
    'C:\\Users\\alice\\.config\\gh\\hosts.yml',
    'C:\\Users\\alice\\AppData\\Roaming\\GitHub CLI\\hosts.yml',
    'C:\\Users\\alice\\custom\\gh\\hosts.yml',
    'C:\\Users\\alice\\.claude.json',
    'C:\\Users\\alice\\.claude\\.credentials.json',
    'C:\\Users\\alice\\.gemini\\credentials.json',
    'C:\\Users\\alice\\.gemini\\oauth_creds.json',
    'C:\\Users\\alice\\.gemini\\oauth_creds.json.tmp',
    'C:\\Users\\alice\\AppData\\Roaming\\gcloud\\application_default_credentials.json'
  ];
  for (const p of blockedWin) {
    assert.equal(wsFs.isSensitiveLocalPath(p, 'win32'), true, `win32 must block ${p}`);
  }

  const blockedPosix = [
    '/Users/alice/.local/share/antigravity/.LIVE-SESSION.JSON',
    '/Users/alice/.local/share/antigravity/.cli-ui-server.json',
    '/Users/alice/.local/share/antigravity/remote-control-instances.json',
    '/Users/alice/.config/gh/hosts.yml',
    '/home/alice/gh/hosts.yaml',
    '/home/alice/.claude.json',
    '/home/alice/.claude/.credentials.json',
    '/home/alice/creds/credentials.json',
    '/home/alice/.gemini/oauth_creds.json',
    '/home/alice/.config/gcloud/application_default_credentials.json'
  ];
  for (const p of blockedPosix) {
    assert.equal(wsFs.isSensitiveLocalPath(p, 'darwin'), true, `darwin must block ${p}`);
    assert.equal(wsFs.isSensitiveLocalPath(p, 'linux'), true, `linux must block ${p}`);
  }

  const base = makeTempDir(t, 'rsi-w30-ws-sec-');
  const wsRoot = path.join(base, 'workspace');
  const outside = path.join(base, 'outside');
  const ghDir = path.join(outside, 'gh');
  const stateDir = path.join(outside, 'state');
  fs.mkdirSync(wsRoot, { recursive: true });
  fs.mkdirSync(ghDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  const sensitiveDiskFiles = [
    path.join(stateDir, '.live-session.json'),
    path.join(stateDir, '.cli-ui-server.json'),
    path.join(stateDir, 'remote-control-instances.json'),
    path.join(ghDir, 'hosts.yml'),
    path.join(outside, '.claude.json'),
    path.join(outside, '.credentials.json'),
    path.join(outside, 'credentials.json'),
    path.join(outside, 'oauth_creds.json'),
    path.join(outside, 'application_default_credentials.json')
  ];
  for (const f of sensitiveDiskFiles) {
    fs.writeFileSync(f, '{"token":"SECRET_SHOULD_NEVER_READ"}', 'utf8');
  }

  const opts = { workspaceRoots: [wsRoot], useCollectorRoots: false };
  for (const f of sensitiveDiskFiles) {
    const directRes = wsFs.readWorkspaceFile({ path: f, allowLocalReadOnly: true }, opts);
    assert.equal(directRes.ok, false, `direct read must block ${f}`);
    assert.equal(directRes.errorCode, 'sensitive_path_blocked');

    const uriRes = wsFs.readWorkspaceFile({ path: pathToFileURL(f).href, allowLocalReadOnly: true }, opts);
    assert.equal(uriRes.ok, false, `file URI read must block ${f}`);
    assert.equal(uriRes.errorCode, 'sensitive_path_blocked');
  }

  const ghJunction = path.join(outside, 'innocent-alias');
  fs.symlinkSync(ghDir, ghJunction, process.platform === 'win32' ? 'junction' : 'dir');
  const viaJunction = wsFs.readWorkspaceFile({
    path: path.join(ghJunction, 'hosts.yml'),
    allowLocalReadOnly: true
  }, opts);
  assert.equal(viaJunction.ok, false);
  assert.equal(viaJunction.errorCode, 'sensitive_path_blocked');

  const safeOutside = path.join(outside, 'public-note.txt');
  fs.writeFileSync(safeOutside, 'safe-read-only-content', 'utf8');
  const safeRes = wsFs.readWorkspaceFile({ path: safeOutside, allowLocalReadOnly: true }, opts);
  assert.equal(safeRes.ok, true);
  assert.equal(safeRes.content, 'safe-read-only-content');
  assert.equal(safeRes.editable, false);
});

test('R30-04.2: writeWorkspaceFile retries transient EPERM/EBUSY/EACCES renames with backoff and cleans tmp file on failure', (t) => {
  const base = makeTempDir(t, 'rsi-w30-ws-write-');
  const wsRoot = path.join(base, 'repo');
  fs.mkdirSync(wsRoot, { recursive: true });
  const targetFile = path.join(wsRoot, 'notes.txt');
  fs.writeFileSync(targetFile, 'initial-v1', 'utf8');
  const initRead = wsFs.readWorkspaceFile({ path: targetFile }, { workspaceRoots: [wsRoot], useCollectorRoots: false });
  assert.equal(initRead.ok, true);

  const transientCodes = ['EPERM', 'EBUSY', 'EACCES'];
  let renameAttempts = 0;
  const retrySleeps = [];
  const flakyFs = Object.assign(Object.create(fs), {
    renameSync(src, dst) {
      renameAttempts += 1;
      if (renameAttempts <= transientCodes.length) {
        const err = new Error(`locked ${transientCodes[renameAttempts - 1]}`);
        err.code = transientCodes[renameAttempts - 1];
        throw err;
      }
      return fs.renameSync(src, dst);
    }
  });

  const okWrite = wsFs.writeWorkspaceFile(
    { path: targetFile, content: 'updated-v2', expectedMtimeMs: initRead.mtimeMs },
    {
      workspaceRoots: [wsRoot],
      useCollectorRoots: false,
      fsImpl: flakyFs,
      sleepSync: (ms) => retrySleeps.push(ms)
    }
  );
  assert.equal(okWrite.ok, true);
  assert.equal(renameAttempts, 4);
  assert.equal(retrySleeps.length, 3);
  assert.equal(fs.readFileSync(targetFile, 'utf8'), 'updated-v2');
  assert.deepEqual(fs.readdirSync(wsRoot).filter((f) => f.endsWith('.tmp')), []);

  let exhaustedAttempts = 0;
  const exhaustedSleeps = [];
  const alwaysBusyFs = Object.assign(Object.create(fs), {
    renameSync() {
      exhaustedAttempts += 1;
      const err = new Error('persistent lock');
      err.code = 'EBUSY';
      throw err;
    }
  });
  const failBusy = wsFs.writeWorkspaceFile(
    { path: targetFile, content: 'should-not-commit', expectedMtimeMs: okWrite.mtimeMs },
    {
      workspaceRoots: [wsRoot],
      useCollectorRoots: false,
      fsImpl: alwaysBusyFs,
      renameMaxRetries: 2,
      renameRetryDelaysMs: [5, 10],
      sleepSync: (ms) => exhaustedSleeps.push(ms)
    }
  );
  assert.equal(failBusy.ok, false);
  assert.equal(failBusy.errorCode, 'file_locked');
  assert.equal(exhaustedAttempts, 3);
  assert.deepEqual(exhaustedSleeps, [5, 10]);
  assert.equal(fs.readFileSync(targetFile, 'utf8'), 'updated-v2');
  assert.deepEqual(fs.readdirSync(wsRoot).filter((f) => f.endsWith('.tmp')), []);

  let nonTransientAttempts = 0;
  const nonTransientSleeps = [];
  const diskFullFs = Object.assign(Object.create(fs), {
    renameSync() {
      nonTransientAttempts += 1;
      const err = new Error('no space left');
      err.code = 'ENOSPC';
      throw err;
    }
  });
  const failDiskFull = wsFs.writeWorkspaceFile(
    { path: targetFile, content: 'no-space-write', expectedMtimeMs: okWrite.mtimeMs },
    {
      workspaceRoots: [wsRoot],
      useCollectorRoots: false,
      fsImpl: diskFullFs,
      sleepSync: (ms) => nonTransientSleeps.push(ms)
    }
  );
  assert.equal(failDiskFull.ok, false);
  assert.equal(failDiskFull.errorCode, 'disk_full');
  assert.equal(nonTransientAttempts, 1);
  assert.equal(nonTransientSleeps.length, 0);
  assert.equal(fs.readFileSync(targetFile, 'utf8'), 'updated-v2');
  assert.deepEqual(fs.readdirSync(wsRoot).filter((f) => f.endsWith('.tmp')), []);
});
