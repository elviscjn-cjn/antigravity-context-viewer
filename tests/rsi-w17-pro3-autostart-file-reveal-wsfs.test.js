'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const autostart = require('../lib/meter-quota-autostart');
const wsFs = require('../lib/meter-workspace-fs');
const fileReveal = require('../lib/meter-file-reveal');
const { acquireSyncFileLock } = require('../lib/meter-storage');

const ACCOUNT_A = 'acct_0123456789abcdef';
const ACCOUNT_B = 'acct_fedcba9876543210';
const MAIN_POOL = 'shared_gemini_main';
const HELIUM_POOL = 'shared_gemini_helium';
const THIRD_POOL = 'shared_3p_pool';
const CARBON_POOL = 'shared_gemini_carbon';
const SOURCE = 'host_quota_summary';
const NOW = Date.UTC(2026, 11, 25, 6, 0, 0);

function makeTmpDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('R17-05: normalizeQuotaAutoStartConfig preserves shared_gemini_helium and drives detection, dryRun, trigger, and status summary', async (t) => {
  const normSingle = autostart.normalizeQuotaAutoStartConfig({
    weeklyEnabled: true,
    fiveHourEnabled: true,
    enabledPools: [HELIUM_POOL, HELIUM_POOL, 'unknown_pool', '__proto__']
  });
  assert.deepEqual(normSingle.enabledPools, [HELIUM_POOL]);
  assert.equal(autostart.quotaAutoStartBlock(normSingle), '');

  const normAll = autostart.normalizeQuotaAutoStartConfig({
    weeklyEnabled: true,
    enabledPools: [CARBON_POOL, HELIUM_POOL, MAIN_POOL, THIRD_POOL]
  });
  assert.deepEqual(normAll.enabledPools, [MAIN_POOL, THIRD_POOL, CARBON_POOL, HELIUM_POOL]);

  const fullBucket = { remainingFraction: 1, hasResetTime: false, resetAtMs: null, source: SOURCE };
  const activeBucket = { remainingFraction: 0.9, hasResetTime: true, resetAtMs: NOW + 7 * 86400000, source: SOURCE };
  const snap = {
    source: SOURCE,
    isFresh: true,
    accountScopeKey: ACCOUNT_A,
    fetchedAtMs: NOW,
    clientModelConfigs: [
      { modelId: 'MODEL_PLACEHOLDER_M556', label: 'Gemini Helium (High)' },
      { modelId: 'MODEL_PLACEHOLDER_M558', label: 'Gemini Helium (Low)' },
      { modelId: 'claude-sonnet-5', label: 'Claude Sonnet' }
    ],
    pools: {
      [HELIUM_POOL]: { source: SOURCE, buckets: { weekly: fullBucket, '5h': fullBucket } }
    }
  };

  const detected = autostart.detectUnstartedQuotaTargets(snap, normSingle, NOW);
  assert.deepEqual(detected, [{ poolKey: HELIUM_POOL, windowKey: 'weekly', reason: 'weekly_unstarted' }]);

  const stateDir = makeTmpDir(t, 'rsi-w17-helium-');
  let clock = NOW;
  const triggered = [];
  const ctrl = autostart.createQuotaAutoStartController({
    stateDir,
    loadConfig: () => ({ weeklyEnabled: true, fiveHourEnabled: true, enabledPools: [HELIUM_POOL] }),
    nowFn: () => clock,
    delay: async (ms) => { clock += ms; },
    listRunningConversations: async () => [],
    invokeTrigger: async (item) => { triggered.push(item); return { ok: true }; },
    fetchQuota: async () => ({
      ...snap,
      fetchedAtMs: clock,
      pools: { [HELIUM_POOL]: { source: SOURCE, buckets: { weekly: activeBucket, '5h': fullBucket } } }
    })
  });

  const beforeStatus = ctrl.getStatus(ACCOUNT_A);
  assert.equal(beforeStatus.ok, true);
  assert.deepEqual(beforeStatus.config.enabledPools, [HELIUM_POOL]);
  assert.equal(beforeStatus.summary.enabled, true);
  assert.equal(beforeStatus.summary.blockReason, '');
  assert.equal(beforeStatus.summary.pools[HELIUM_POOL]?.state, 'armed');

  const dry = await ctrl.dryRunCheck(snap);
  assert.equal(dry.ok, true);
  assert.equal(dry.targets.length, 1);
  assert.equal(dry.targets[0].poolKey, HELIUM_POOL);
  assert.equal(dry.targets[0].modelId, 'MODEL_PLACEHOLDER_M558');

  const res = await ctrl.evaluateAndTrigger(snap);
  assert.equal(res.ok, true);
  assert.equal(res.results[0].poolKey, HELIUM_POOL);
  assert.equal(res.results[0].verified, true);
  assert.equal(triggered.length, 1);
  assert.equal(triggered[0].modelId, 'MODEL_PLACEHOLDER_M558');

  const afterStatus = ctrl.getStatus(ACCOUNT_A);
  assert.equal(afterStatus.ok, true);
  assert.equal(afterStatus.summary.pools[HELIUM_POOL]?.state, 'cooldown');
});

test('R17-05: read-only APIs never write or quarantine on disk, while write-path heal uses file lock and atomic rename', async (t) => {
  const partialDir = makeTmpDir(t, 'rsi-w17-ro-partial-');
  const partialFile = path.join(partialDir, autostart.QUOTA_AUTOSTART_STATE_FILE);
  const partialRaw = JSON.stringify({
    schemaVersion: 1,
    blocks: {
      [ACCOUNT_A]: { untilMs: NOW + 3600000, reason: 'http_429' },
      bad_scope: { untilMs: NOW + 1000, reason: 'http_401' }
    },
    windows: {
      [`${ACCOUNT_A}/${MAIN_POOL}/weekly`]: { broken: true }
    },
    orphans: [],
    audit: []
  });
  fs.writeFileSync(partialFile, partialRaw, 'utf8');

  const snap = {
    source: SOURCE,
    isFresh: true,
    accountScopeKey: ACCOUNT_A,
    fetchedAtMs: NOW,
    clientModelConfigs: [{ modelId: 'gemini-3.8-flash-lite', label: 'Gemini Flash Lite' }],
    pools: {
      [MAIN_POOL]: { source: SOURCE, buckets: { weekly: { remainingFraction: 1, hasResetTime: false, resetAtMs: null, source: SOURCE } } }
    }
  };
  const partialCtrl = autostart.createQuotaAutoStartController({
    stateDir: partialDir,
    loadConfig: () => ({ weeklyEnabled: true, enabledPools: [MAIN_POOL] }),
    nowFn: () => NOW
  });

  const st = partialCtrl.getStatus(ACCOUNT_A);
  assert.equal(st.ok, true);
  assert.equal(st.summary.accountBlocked, true);
  assert.equal(partialCtrl.isBlocked(ACCOUNT_A), true);
  const dry = await partialCtrl.dryRunCheck(snap);
  assert.equal(dry.ok, true);
  assert.equal(dry.targets[0].skipped, 'account_blocked');

  assert.equal(fs.readFileSync(partialFile, 'utf8'), partialRaw);
  assert.deepEqual(fs.readdirSync(partialDir), [autostart.QUOTA_AUTOSTART_STATE_FILE]);

  const corruptDir = makeTmpDir(t, 'rsi-w17-ro-corrupt-');
  const corruptFile = path.join(corruptDir, autostart.QUOTA_AUTOSTART_STATE_FILE);
  fs.writeFileSync(corruptFile, '{"truncated": [', 'utf8');
  const corruptCtrl = autostart.createQuotaAutoStartController({
    stateDir: corruptDir,
    loadConfig: () => ({ weeklyEnabled: true, enabledPools: [MAIN_POOL] }),
    nowFn: () => NOW
  });

  assert.equal(corruptCtrl.getStatus(ACCOUNT_A).ok, false);
  assert.equal((await corruptCtrl.dryRunCheck(snap)).ok, false);
  assert.equal(corruptCtrl.isBlocked(ACCOUNT_A), true);
  assert.equal(corruptCtrl.isBlocked('invalid-scope'), false);
  assert.equal(fs.readFileSync(corruptFile, 'utf8'), '{"truncated": [');
  assert.deepEqual(fs.readdirSync(corruptDir), [autostart.QUOTA_AUTOSTART_STATE_FILE]);

  const lockedDir = makeTmpDir(t, 'rsi-w17-lock-heal-');
  const lockedFile = path.join(lockedDir, autostart.QUOTA_AUTOSTART_STATE_FILE);
  fs.writeFileSync(lockedFile, partialRaw, 'utf8');
  const store = autostart.createStateStore(lockedDir);

  const lock = acquireSyncFileLock(lockedFile, { timeoutMs: 250 });
  try {
    assert.throws(() => store.read());
    assert.deepEqual(fs.readdirSync(lockedDir).filter((f) => f.includes('.corrupt.')), []);
  } finally {
    lock.release();
  }

  const healed = store.read();
  assert.equal(healed.blocks[ACCOUNT_A]?.reason, 'http_429');
  assert.equal(Object.keys(healed.blocks).length, 1);
  const filesAfterHeal = fs.readdirSync(lockedDir);
  const backups = filesAfterHeal.filter((f) => f.includes('.corrupt.') && f.endsWith('.json'));
  const leftoverTmps = filesAfterHeal.filter((f) => f.endsWith('.tmp'));
  assert.equal(backups.length, 1);
  assert.equal(leftoverTmps.length, 0);
  assert.equal(fs.readFileSync(path.join(lockedDir, backups[0]), 'utf8'), partialRaw);
});

test('R17-05: clearCooldown prunes expired and recoverable blocks for target scope while keeping active hard halts and other scopes intact', (t) => {
  const dir = makeTmpDir(t, 'rsi-w17-clear-blocks-');
  const stateFile = path.join(dir, autostart.QUOTA_AUTOSTART_STATE_FILE);
  let clock = NOW;

  const ctrl = autostart.createQuotaAutoStartController({
    stateDir: dir,
    loadConfig: () => ({ weeklyEnabled: true, enabledPools: [MAIN_POOL, HELIUM_POOL] }),
    nowFn: () => clock
  });

  fs.writeFileSync(stateFile, JSON.stringify({
    schemaVersion: 1,
    windows: {
      [`${ACCOUNT_A}/${HELIUM_POOL}/weekly`]: { untilMs: clock + 600000, attempts: 1, reason: 'verified' }
    },
    blocks: {
      [ACCOUNT_A]: { untilMs: clock - 1000, reason: 'http_429' },
      [ACCOUNT_B]: { untilMs: clock - 1000, reason: 'http_401' }
    },
    orphans: [],
    audit: []
  }), 'utf8');

  const clearedExpired = ctrl.clearCooldown(ACCOUNT_A);
  assert.equal(clearedExpired.ok, true);
  const disk1 = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  assert.equal(disk1.blocks[ACCOUNT_A], undefined);
  assert.equal(disk1.blocks[ACCOUNT_B]?.reason, 'http_401');
  assert.equal(disk1.windows[`${ACCOUNT_A}/${HELIUM_POOL}/weekly`].untilMs, 0);

  fs.writeFileSync(stateFile, JSON.stringify({
    schemaVersion: 1,
    windows: {},
    blocks: {
      [ACCOUNT_A]: { untilMs: clock + 3600000, reason: 'http_429', recoverable: true },
      [ACCOUNT_B]: { untilMs: clock + 3600000, reason: 'http_403' }
    },
    orphans: [],
    audit: []
  }), 'utf8');

  assert.equal(ctrl.isBlocked(ACCOUNT_A), true);
  const clearedRecoverable = ctrl.clearCooldown(ACCOUNT_A);
  assert.equal(clearedRecoverable.ok, true);
  assert.equal(ctrl.isBlocked(ACCOUNT_A), false);
  const disk2 = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  assert.equal(disk2.blocks[ACCOUNT_A], undefined);
  assert.equal(disk2.blocks[ACCOUNT_B]?.reason, 'http_403');

  ctrl.blockAccount(ACCOUNT_A, 'http_401');
  ctrl.clearCooldown(ACCOUNT_A);
  assert.equal(ctrl.isBlocked(ACCOUNT_A), true);
  const disk3 = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  assert.equal(disk3.blocks[ACCOUNT_A]?.reason, 'http_401');
});

test('R17-06: isSensitiveLocalPath blocks Antigravity, plugin credentials, oauth tokens, state.vscdb, and browser stores across platforms', (t) => {
  const blockedWin = [
    'C:\\Users\\alice\\AppData\\Local\\AntigravityContextMeter\\accounts_v1.json',
    'C:\\Users\\alice\\AppData\\Local\\AntigravityContextMeter\\accounts_v1.json.bak',
    'C:\\Users\\alice\\AppData\\Local\\AntigravityContextMeter\\config_sync_v1.json',
    'C:\\Users\\alice\\.gemini\\antigravity\\custom_plan_v1.json',
    'C:\\Users\\alice\\.gemini\\antigravity-oauth-token',
    'C:\\Users\\alice\\.gemini\\antigravity-unified-oauth-token',
    'C:\\Users\\alice\\.gemini\\jetski-standalone-oauth-token',
    'C:\\Users\\alice\\tmp\\my_oauth_token.json',
    'C:\\Users\\alice\\.gemini\\antigravity-cli\\profiles\\default\\creds.json',
    'C:\\Users\\alice\\AppData\\Roaming\\Antigravity\\User\\globalStorage\\state.vscdb',
    'C:\\Users\\alice\\AppData\\Roaming\\Antigravity\\User\\globalStorage\\state.vscdb.backup',
    'C:\\Users\\alice\\AppData\\Roaming\\Antigravity\\User\\globalStorage\\state.vscdb-wal',
    'C:\\Users\\alice\\AppData\\Local\\Google\\Chrome\\User Data\\Default\\Network\\Cookies',
    'C:\\Users\\alice\\AppData\\Local\\Google\\Chrome\\User Data\\Default\\Login Data',
    'C:\\Users\\alice\\AppData\\Local\\Google\\Chrome\\User Data\\Default\\Login Data For Account',
    'C:\\Users\\alice\\AppData\\Local\\Google\\Chrome\\User Data\\Default\\Web Data',
    'C:\\Users\\alice\\AppData\\Local\\Microsoft\\Edge\\User Data\\Default\\Cookies-journal',
    'C:\\Users\\alice\\AppData\\Roaming\\Mozilla\\Firefox\\Profiles\\abc\\cookies.sqlite',
    'C:\\Users\\alice\\AppData\\Roaming\\Mozilla\\Firefox\\Profiles\\abc\\key4.db',
    'C:\\Users\\alice\\AppData\\Roaming\\Mozilla\\Firefox\\Profiles\\abc\\logins.json'
  ];
  for (const p of blockedWin) {
    assert.equal(wsFs.isSensitiveLocalPath(p, 'win32'), true, `expected win32 sensitive block: ${p}`);
  }

  const blockedPosix = [
    '/Users/alice/.gemini/antigravity/ACCOUNTS_V1.JSON',
    '/Users/alice/.gemini/antigravity/config_sync_v1.json',
    '/Users/alice/.gemini/antigravity/custom_plan_v1.json',
    '/Users/alice/.gemini/Antigravity-OAuth-Token',
    '/Users/alice/.gemini/antigravity-cli/profiles/work/session.json',
    '/Users/alice/Library/Application Support/Antigravity/User/globalStorage/State.VSCDB',
    '/Users/alice/Library/Application Support/Antigravity/User/globalStorage/state.vscdb-shm',
    '/Users/alice/Library/Application Support/Google/Chrome/Default/Cookies',
    '/Users/alice/Library/Application Support/Google/Chrome/Default/Login Data',
    '/Users/alice/Library/Application Support/Google/Chrome/Default/Web Data'
  ];
  for (const p of blockedPosix) {
    assert.equal(wsFs.isSensitiveLocalPath(p, 'darwin'), true, `expected darwin sensitive block: ${p}`);
    assert.equal(wsFs.isSensitiveLocalPath(p, 'linux'), true, `expected linux sensitive block: ${p}`);
  }

  const safePaths = [
    'C:\\work\\repo\\src\\cookies.js',
    'C:\\work\\repo\\src\\web-data.ts',
    'C:\\work\\repo\\docs\\accounts.md',
    '/Users/alice/repo/state.json',
    '/Users/alice/repo/README.md'
  ];
  for (const p of safePaths) {
    const plat = /^[A-Za-z]:/.test(p) ? 'win32' : 'darwin';
    assert.equal(wsFs.isSensitiveLocalPath(p, plat), false, `expected non-sensitive path allowed: ${p}`);
  }

  const base = makeTmpDir(t, 'rsi-w17-cred-shield-');
  const wsRoot = path.join(base, 'ws');
  const outside = path.join(base, 'outside');
  const profilesDir = path.join(outside, 'antigravity-cli', 'profiles', 'work');
  const chromeDir = path.join(outside, 'Chrome', 'Default');
  fs.mkdirSync(wsRoot, { recursive: true });
  fs.mkdirSync(profilesDir, { recursive: true });
  fs.mkdirSync(chromeDir, { recursive: true });

  const realSensitiveFiles = [
    path.join(outside, 'accounts_v1.json'),
    path.join(outside, 'config_sync_v1.json'),
    path.join(outside, 'custom_plan_v1.json'),
    path.join(outside, 'jetski-standalone-oauth-token'),
    path.join(profilesDir, 'profile.json'),
    path.join(outside, 'state.vscdb'),
    path.join(outside, 'state.vscdb-wal'),
    path.join(chromeDir, 'Cookies'),
    path.join(chromeDir, 'Login Data'),
    path.join(chromeDir, 'Web Data')
  ];
  for (const f of realSensitiveFiles) {
    fs.writeFileSync(f, 'PLAINTEXT_OAUTH_REFRESH_TOKEN', 'utf8');
    const r = wsFs.readWorkspaceFile({ path: f, allowLocalReadOnly: true }, { workspaceRoots: [wsRoot], useCollectorRoots: false });
    assert.equal(r.ok, false, `must reject outside read-only for ${f}`);
    assert.equal(r.errorCode, 'sensitive_path_blocked');
  }

  const safeFile = path.join(outside, 'notes.txt');
  fs.writeFileSync(safeFile, 'harmless-text', 'utf8');
  const okSafe = wsFs.readWorkspaceFile({ path: safeFile, allowLocalReadOnly: true }, { workspaceRoots: [wsRoot], useCollectorRoots: false });
  assert.equal(okSafe.ok, true);
  assert.equal(okSafe.content, 'harmless-text');
});

test('R17-06: HTML preview server enforces Origin-Agent-Cluster, loopback checks, and credential blacklist on sibling requests', async (t) => {
  const base = makeTmpDir(t, 'rsi-w17-html-oac-');
  t.after(() => wsFs.closeHtmlPreviewServer());

  assert.equal(wsFs.isLoopbackAddress('127.0.0.1'), true);
  assert.equal(wsFs.isLoopbackAddress('127.42.0.1'), true);
  assert.equal(wsFs.isLoopbackAddress('::1'), true);
  assert.equal(wsFs.isLoopbackAddress('0:0:0:0:0:0:0:1'), true);
  assert.equal(wsFs.isLoopbackAddress('::ffff:127.0.0.1'), true);
  assert.equal(wsFs.isLoopbackAddress('::ffff:127.0.0.2'), true);
  assert.equal(wsFs.isLoopbackAddress('::ffff:7f00:1'), true);
  assert.equal(wsFs.isLoopbackAddress('0.0.0.0'), false);
  assert.equal(wsFs.isLoopbackAddress('::'), false);
  assert.equal(wsFs.isLoopbackAddress('192.168.1.10'), false);
  assert.equal(wsFs.isLoopbackAddress('::ffff:192.168.1.10'), false);
  assert.equal(wsFs.isLoopbackAddress('127.0.0.999'), false);
  assert.equal(wsFs.isLoopbackAddress(''), false);

  assert.equal(wsFs.isAllowedLoopbackHostHeader('127.0.0.1:41234', 41234), true);
  assert.equal(wsFs.isAllowedLoopbackHostHeader('localhost:41234', 41234), true);
  assert.equal(wsFs.isAllowedLoopbackHostHeader('[::1]:41234', 41234), true);
  assert.equal(wsFs.isAllowedLoopbackHostHeader('127.0.0.1:9999', 41234), false);
  assert.equal(wsFs.isAllowedLoopbackHostHeader('127.0.0.1.evil.com:41234', 41234), false);
  assert.equal(wsFs.isAllowedLoopbackHostHeader('localhost.evil.com:41234', 41234), false);
  assert.equal(wsFs.isAllowedLoopbackHostHeader('evil.example', 0), false);
  assert.equal(wsFs.isAllowedLoopbackHostHeader('127.0.0.1:8080', 0), true);
  assert.equal(wsFs.isAllowedLoopbackHostHeader('[::1]:8080', 0), true);
  assert.equal(wsFs.isAllowedLoopbackHostHeader('127.0.0.1:99999', 0), false);

  const pageDir = path.join(base, 'site');
  fs.mkdirSync(pageDir, { recursive: true });
  const htmlPath = path.join(pageDir, 'index.html');
  fs.writeFileSync(htmlPath, '<!doctype html><html><body><h1>Hi</h1></body></html>', 'utf8');
  fs.writeFileSync(path.join(pageDir, 'accounts_v1.json'), '{"token":"secret"}', 'utf8');
  fs.writeFileSync(path.join(pageDir, 'antigravity-oauth-token'), 'raw-oauth-secret', 'utf8');
  fs.writeFileSync(path.join(pageDir, 'Cookies'), 'cookie-secret', 'utf8');

  const ticket = await wsFs.createHtmlPreviewTicket(htmlPath, { allowLocalReadOnly: true, useCollectorRoots: false });
  assert.equal(ticket.ok, true);

  const okResp = await fetch(ticket.url);
  assert.equal(okResp.status, 200);
  assert.equal(okResp.headers.get('origin-agent-cluster'), '?1');

  for (const leakName of ['accounts_v1.json', 'antigravity-oauth-token', 'Cookies']) {
    const leakResp = await fetch(`${ticket.origin}/preview/${ticket.token}/${encodeURIComponent(leakName)}`);
    assert.equal(leakResp.status, 403, `preview server must reject sensitive sibling ${leakName}`);
    assert.equal(leakResp.headers.get('origin-agent-cluster'), '?1');
  }

  const u = new URL(ticket.url);
  const ipv6HostResp = await new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port: Number(u.port),
      path: u.pathname,
      headers: { Host: `[::1]:${u.port}` }
    }, (res) => {
      res.resume();
      resolve({ status: res.statusCode, oac: res.headers['origin-agent-cluster'] });
    });
    req.on('error', reject);
    req.end();
  });
  assert.equal(ipv6HostResp.status, 200);
  assert.equal(ipv6HostResp.oac, '?1');

  const badHostResp = await new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port: Number(u.port),
      path: u.pathname,
      headers: { Host: `127.0.0.1.evil.test:${u.port}` }
    }, (res) => {
      res.resume();
      resolve({ status: res.statusCode, oac: res.headers['origin-agent-cluster'] });
    });
    req.on('error', reject);
    req.end();
  });
  assert.equal(badHostResp.status, 403);
  assert.equal(badHostResp.oac, '?1');
});

test('R17-06: meter-file-reveal uses platform-aware sameLocalPath for expectedRealPath and sets 0o700/0o600 permissions in openCodeSnippetSafe', async (t) => {
  const winFakeFs = {
    lstatSync: () => ({ isSymbolicLink: () => false }),
    realpathSync: () => 'D:\\Work\\Project\\Note.md',
    statSync: () => ({ isDirectory: () => false, isFile: () => true, size: 12 })
  };

  const policyCaseMatch = fileReveal.classifyLocalFileOpenPolicy('d:\\work\\project\\note.md', winFakeFs, {
    platform: 'win32',
    expectedRealPath: 'd:\\Work\\project\\note.md'
  });
  assert.equal(policyCaseMatch.reason, undefined);
  assert.equal(policyCaseMatch.tier, 'normal');

  const policyMismatch = fileReveal.classifyLocalFileOpenPolicy('d:\\work\\project\\note.md', winFakeFs, {
    platform: 'win32',
    expectedRealPath: 'D:\\Work\\Other\\Note.md'
  });
  assert.equal(policyMismatch.reason, 'path_verification_failed');

  const revealed = [];
  const revealCaseOk = fileReveal.revealLocalFileInManager('d:\\work\\project\\note.md', {
    platform: 'win32',
    fs: winFakeFs,
    expectedRealPath: 'd:/work/project/note.md',
    electronShell: { showItemInFolder: (p) => revealed.push(p) }
  });
  assert.equal(revealCaseOk.ok, true);
  assert.equal(revealed.length, 1);

  const revealMismatch = fileReveal.revealLocalFileInManager('d:\\work\\project\\note.md', {
    platform: 'win32',
    fs: winFakeFs,
    expectedRealPath: 'C:\\Work\\Project\\Note.md',
    electronShell: { showItemInFolder: (p) => revealed.push(p) }
  });
  assert.equal(revealMismatch.ok, false);
  assert.equal(revealMismatch.reason, 'path_verification_failed');

  const linuxFakeFs = {
    lstatSync: () => ({ isSymbolicLink: () => false }),
    realpathSync: () => '/home/alice/Note.md',
    statSync: () => ({ isDirectory: () => false, isFile: () => true, size: 12 })
  };
  const linuxCaseMismatch = fileReveal.classifyLocalFileOpenPolicy('/home/alice/Note.md', linuxFakeFs, {
    platform: 'linux',
    expectedRealPath: '/home/alice/note.md'
  });
  assert.equal(linuxCaseMismatch.reason, 'path_verification_failed');

  const tmpRoot = makeTmpDir(t, 'rsi-w17-snippet-perm-');
  const snippetDir = path.join(tmpRoot, 'private-snippets');
  const mkdirCalls = [];
  const writeCalls = [];
  const chmodCalls = [];
  const spyFs = Object.assign(Object.create(fs), {
    mkdirSync(p, opts) {
      mkdirCalls.push({ p, opts });
      return fs.mkdirSync(p, opts);
    },
    writeFileSync(p, data, opts) {
      writeCalls.push({ p, opts });
      return fs.writeFileSync(p, data, opts);
    },
    chmodSync(p, mode) {
      chmodCalls.push({ p, mode });
      return fs.chmodSync(p, mode);
    }
  });

  const spawned = [];
  const snippetRes = await fileReveal.openCodeSnippetSafe(
    { content: 'console.log("ok");', language: 'js' },
    {
      snippetDir,
      fs: spyFs,
      platform: 'win32',
      env: { AG_METER_TEST_MODE: '', NODE_TEST_CONTEXT: '' },
      spawnProcess: (cmd, args) => {
        spawned.push({ cmd, args });
        return { unref() {} };
      }
    }
  );
  assert.equal(snippetRes.ok, true);
  assert.equal(spawned.length, 1);
  assert.equal(mkdirCalls.length, 1);
  assert.equal(mkdirCalls[0].opts?.mode, 0o700);
  assert.equal(writeCalls.length, 1);
  assert.equal(writeCalls[0].opts?.mode, 0o600);
  assert.ok(chmodCalls.some((c) => c.p === snippetDir && c.mode === 0o700));
  assert.ok(chmodCalls.some((c) => c.p === snippetRes.filePath && c.mode === 0o600));

  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(snippetDir).mode & 0o777, 0o700);
    assert.equal(fs.statSync(snippetRes.filePath).mode & 0o777, 0o600);
  }
});
