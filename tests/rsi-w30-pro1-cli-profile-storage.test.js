'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = fs.promises;
const os = require('node:os');
const path = require('node:path');

process.env.AG_METER_TEST_MODE = '1';

const cliMonitor = require('../lib/meter-cli-monitor.js');
const cliLauncher = require('../lib/meter-cli-launcher.js');
const cliCompanion = require('../lib/meter-cli-companion.js');
const storageStats = require('../lib/meter-session-storage-stats.js');

function createTempDirSync(t, prefix = 'acv-w30-pro1-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  });
  return dir;
}

function writeTranscriptFile(rootDir, sessionId, records, extra = {}) {
  const logDir = path.join(rootDir, 'brain', sessionId, '.system_generated', 'logs');
  fs.mkdirSync(logDir, { recursive: true });
  const tPath = path.join(logDir, 'transcript.jsonl');
  const lines = records.map((r) => JSON.stringify(r)).join('\n') + '\n';
  fs.writeFileSync(tPath, lines, 'utf8');
  if (extra.mtimeMs) {
    const dt = new Date(extra.mtimeMs);
    fs.utimesSync(tPath, dt, dt);
  }
  return tPath;
}

test('R30-01.1: scanCliSessions 与 getSessionDetail 枚举 antigravity-cli profiles 子目录与 JETSKI_APP_DATA_DIR 且严守沙盒边界', (t) => {
  cliMonitor.clearCliMonitorScanCacheForTest();
  const root = createTempDirSync(t, 'acv-w30-cli-prof-');
  const agDir = path.join(root, '.gemini', 'antigravity');
  const agCliDir = path.join(root, '.gemini', 'antigravity-cli');
  const profA = path.join(agCliDir, 'profiles', 'acct_alpha_example_com');
  const profB = path.join(agCliDir, 'profiles', 'acct_beta_example_com');
  const outsideJetski = path.join(root, 'outside-jetski-dir');
  const insideJetski = path.join(root, 'inside-home-jetski');
  fs.mkdirSync(agDir, { recursive: true });
  fs.mkdirSync(profA, { recursive: true });
  fs.mkdirSync(profB, { recursive: true });
  fs.mkdirSync(outsideJetski, { recursive: true });
  fs.mkdirSync(insideJetski, { recursive: true });

  fs.writeFileSync(path.join(profA, 'settings.json'), JSON.stringify({ contextWindow: '512K' }), 'utf8');

  const nowMs = Date.now();
  const isoNow = new Date(nowMs - 5000).toISOString();
  writeTranscriptFile(agCliDir, 'sess-root-001', [
    { type: 'USER_INPUT', role: 'user', content: 'root session', created_at: isoNow },
    { model: 'gemini-4-carbon-high', usage: { input_tokens: 1000, output_tokens: 200 }, created_at: isoNow }
  ]);
  writeTranscriptFile(profA, 'sess-profa-002', [
    { type: 'USER_INPUT', role: 'user', content: 'profile alpha session', created_at: isoNow },
    { model: 'gemini-4-carbon-high', usage: { input_tokens: 2000, cache_read: 4000, cache_creation: 500, output_tokens: 300 }, created_at: isoNow }
  ]);
  writeTranscriptFile(profB, 'sess-profb-003', [
    { type: 'USER_INPUT', role: 'user', content: 'profile beta session', created_at: isoNow },
    { model: 'gemini-4-neon-high', usage: { input_tokens: 1500, cached_tokens: 2500, output_tokens: 400 }, created_at: isoNow }
  ]);
  writeTranscriptFile(outsideJetski, 'sess-outside-999', [
    { type: 'USER_INPUT', role: 'user', content: 'outside jetski session', created_at: isoNow },
    { model: 'gemini-4-carbon-high', usage: { input_tokens: 900, output_tokens: 100 }, created_at: isoNow }
  ]);
  writeTranscriptFile(insideJetski, 'sess-inside-888', [
    { type: 'USER_INPUT', role: 'user', content: 'inside jetski session', created_at: isoNow },
    { model: 'gemini-4-carbon-high', usage: { input_tokens: 800, output_tokens: 100 }, created_at: isoNow }
  ]);

  const scanIsolated = cliMonitor.scanCliSessions({
    agCliDir,
    agDir,
    nowMs,
    env: { JETSKI_APP_DATA_DIR: outsideJetski }
  });
  assert.equal(scanIsolated.ok, true);
  const isolatedIds = scanIsolated.sessions.map((s) => s.sessionId).sort();
  assert.deepEqual(isolatedIds, ['sess-profa-002', 'sess-profb-003', 'sess-root-001']);
  assert.equal(isolatedIds.includes('sess-outside-999'), false);

  const profASess = scanIsolated.sessions.find((s) => s.sessionId === 'sess-profa-002');
  assert.equal(profASess.sessionCacheTokens, 4000);
  assert.equal(profASess.sessionCacheCreationTokens, 500);
  assert.equal(profASess.sessionTotalTokens, 6800);
  assert.equal(profASess.contextLimitTokens, 512000);

  const detailProfA = cliMonitor.getSessionDetail({
    sessionId: 'sess-profa-002',
    source: 'cli',
    agCliDir,
    agDir,
    nowMs,
    env: { JETSKI_APP_DATA_DIR: outsideJetski }
  });
  assert.equal(detailProfA.ok, true);
  assert.equal(detailProfA.sessionId, 'sess-profa-002');
  assert.equal(detailProfA.contextLimitTokens, 512000);
  assert.equal(detailProfA.sessionCacheTokens, 4000);
  assert.equal(detailProfA.sessionCacheCreationTokens, 500);

  const detailOutsideBlocked = cliMonitor.getSessionDetail({
    sessionId: 'sess-outside-999',
    source: 'cli',
    agCliDir,
    agDir,
    nowMs,
    env: { JETSKI_APP_DATA_DIR: outsideJetski }
  });
  assert.equal(detailOutsideBlocked.ok, false);
  assert.equal(detailOutsideBlocked.code, 'SESSION_NOT_FOUND');

  const scanHomeWithInsideJetski = cliMonitor.scanCliSessions({
    homeDir: root,
    agDir,
    nowMs,
    env: { JETSKI_APP_DATA_DIR: insideJetski }
  });
  const homeIds = scanHomeWithInsideJetski.sessions.map((s) => s.sessionId).sort();
  assert.ok(homeIds.includes('sess-inside-888'));
  assert.ok(homeIds.includes('sess-profa-002'));
  assert.ok(homeIds.includes('sess-profb-003'));

  const detailInsideJetski = cliMonitor.getSessionDetail({
    sessionId: 'sess-inside-888',
    source: 'cli',
    homeDir: root,
    agDir,
    nowMs,
    env: { JETSKI_APP_DATA_DIR: insideJetski }
  });
  assert.equal(detailInsideJetski.ok, true);
  assert.equal(detailInsideJetski.sessionId, 'sess-inside-888');

  const defaultResolved = cliMonitor.resolveCliAppDataDirs({
    env: {
      AG_CLI_DIR: agCliDir,
      JETSKI_APP_DATA_DIR: outsideJetski
    }
  });
  assert.ok(defaultResolved.cliDirs.includes(path.resolve(outsideJetski)));
  assert.ok(defaultResolved.cliDirs.includes(path.resolve(profA)));
  assert.ok(defaultResolved.cliDirs.includes(path.resolve(profB)));
});

test('R30-01.2: resolveCliAccountProfile 消除 a.b@c.com 与 a_b@c.com 碰撞、兼容既有归属目录并防止路径穿越', async (t) => {
  const root = createTempDirSync(t, 'acv-w30-collision-');
  const stateDir = path.join(root, 'state');
  const profilesDir = path.join(root, '.gemini', 'antigravity-cli', 'profiles');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(profilesDir, { recursive: true });

  const storeFile = path.join(stateDir, 'accounts_v1.json');
  fs.writeFileSync(storeFile, JSON.stringify({
    version: 1,
    accounts: {
      'a.b@c.com': {
        email: 'a.b@c.com',
        credential: { accessToken: 'tok_dot_111', refreshToken: 'ref_dot_111' }
      },
      'a_b@c.com': {
        email: 'a_b@c.com',
        credential: { accessToken: 'tok_under_222', refreshToken: 'ref_under_222' }
      }
    }
  }), 'utf8');

  const [resDot, resUnder] = await Promise.all([
    cliLauncher.resolveCliAccountProfile('a.b@c.com', {
      stateDir,
      homeDir: root,
      cliProfilesDir: profilesDir
    }),
    cliLauncher.resolveCliAccountProfile('a_b@c.com', {
      stateDir,
      homeDir: root,
      cliProfilesDir: profilesDir
    })
  ]);

  assert.equal(resDot.ok, true);
  assert.equal(resUnder.ok, true);
  assert.notEqual(path.resolve(resDot.isolatedDir), path.resolve(resUnder.isolatedDir));
  assert.equal(cliLauncher.isDirectChildProfileDirSafe(profilesDir, resDot.isolatedDir), true);
  assert.equal(cliLauncher.isDirectChildProfileDirSafe(profilesDir, resUnder.isolatedDir), true);

  const tokDot = JSON.parse(fs.readFileSync(resDot.tokenFile, 'utf8'));
  const tokUnder = JSON.parse(fs.readFileSync(resUnder.tokenFile, 'utf8'));
  assert.equal(tokDot.id_token_email, 'a.b@c.com');
  assert.equal(tokDot.token.access_token, 'tok_dot_111');
  assert.equal(tokUnder.id_token_email, 'a_b@c.com');
  assert.equal(tokUnder.token.access_token, 'tok_under_222');

  const resDotAgain = await cliLauncher.resolveCliAccountProfile('a.b@c.com', {
    stateDir,
    homeDir: root,
    cliProfilesDir: profilesDir
  });
  assert.equal(path.resolve(resDotAgain.isolatedDir), path.resolve(resDot.isolatedDir));

  const legacyRoot = createTempDirSync(t, 'acv-w30-legacy-compat-');
  const legacyStateDir = path.join(legacyRoot, 'state');
  const legacyProfilesDir = path.join(legacyRoot, '.gemini', 'antigravity-cli', 'profiles');
  const legacyExistingDir = path.join(legacyProfilesDir, 'a_b_c_com');
  fs.mkdirSync(legacyStateDir, { recursive: true });
  fs.mkdirSync(legacyExistingDir, { recursive: true });
  fs.writeFileSync(path.join(legacyExistingDir, 'antigravity-oauth-token'), JSON.stringify({
    token: { access_token: 'old_tok_dot', refresh_token: 'old_ref_dot' },
    id_token_email: 'a.b@c.com'
  }), 'utf8');
  fs.writeFileSync(path.join(legacyStateDir, 'accounts_v1.json'), JSON.stringify({
    version: 1,
    accounts: {
      'a.b@c.com': {
        email: 'a.b@c.com',
        credential: { accessToken: 'new_tok_dot', refreshToken: 'new_ref_dot' }
      },
      'a_b@c.com': {
        email: 'a_b@c.com',
        credential: { accessToken: 'new_tok_under', refreshToken: 'new_ref_under' }
      }
    }
  }), 'utf8');

  const compatDot = await cliLauncher.resolveCliAccountProfile('a.b@c.com', {
    stateDir: legacyStateDir,
    homeDir: legacyRoot,
    cliProfilesDir: legacyProfilesDir
  });
  const compatUnder = await cliLauncher.resolveCliAccountProfile('a_b@c.com', {
    stateDir: legacyStateDir,
    homeDir: legacyRoot,
    cliProfilesDir: legacyProfilesDir
  });

  assert.equal(compatDot.ok, true);
  assert.equal(path.resolve(compatDot.isolatedDir), path.resolve(legacyExistingDir));
  assert.equal(compatUnder.ok, true);
  assert.notEqual(path.resolve(compatUnder.isolatedDir), path.resolve(legacyExistingDir));
  assert.equal(cliLauncher.isDirectChildProfileDirSafe(legacyProfilesDir, compatUnder.isolatedDir), true);
  assert.equal(JSON.parse(fs.readFileSync(path.join(legacyExistingDir, 'antigravity-oauth-token'), 'utf8')).id_token_email, 'a.b@c.com');

  const traversalInputs = [
    '../../escape@c.com',
    '..\\..\\win-escape@c.com',
    'a/b\\c@example.com',
    '../..',
    'con',
    'nul',
    'user+tag@example.com'
  ];
  for (const evilEmail of traversalInputs) {
    const safeRes = cliLauncher.resolveSafeCliProfileDir(evilEmail, { profilesBaseDir: profilesDir });
    assert.equal(safeRes.ok, true);
    assert.equal(cliLauncher.isDirectChildProfileDirSafe(profilesDir, safeRes.isolatedDir), true);
    assert.equal(safeRes.usedLegacy, false);
  }
  const emptyRes = cliLauncher.resolveSafeCliProfileDir('   ', { profilesBaseDir: profilesDir });
  assert.equal(emptyRes.ok, false);
  assert.equal(emptyRes.code, 'INVALID_PROFILE_PATH');
});

test('R30-01.3: parseTranscriptTailSummary 补齐 cache_read / cache_creation / cached_tokens 兜底求和并保留 sessionUsage', (t) => {
  cliMonitor.clearCliMonitorScanCacheForTest();
  const root = createTempDirSync(t, 'acv-w30-tail-cache-');
  const tPath = path.join(root, 'transcript.jsonl');

  const lines = [
    JSON.stringify({
      type: 'USER_INPUT',
      role: 'user',
      created_at: '2026-12-25T10:00:00.000Z'
    }),
    JSON.stringify({
      model: 'claude-sonnet-5-5',
      created_at: '2026-12-25T10:00:05.000Z',
      usage: {
        prompt_tokens: 100,
        cache_read: 300,
        cache_creation: {
          ephemeral_5m_input_tokens: 120,
          ephemeral_1h_input_tokens: 80
        },
        completion_tokens: 50
      }
    }),
    JSON.stringify({
      model: 'gemini-4-carbon-high',
      created_at: '2026-12-25T10:00:15.000Z',
      usage: {
        input_tokens: 200,
        cached_tokens: 500,
        cache_creation: 60,
        output_tokens: 40
      }
    }),
    JSON.stringify({
      model: 'gemini-4-neon-high',
      created_at: '2026-12-25T10:00:25.000Z',
      cache_read: 700,
      cache_creation: 40,
      output_tokens: 30
    })
  ];
  fs.writeFileSync(tPath, lines.join('\n') + '\n', 'utf8');

  const summary = cliMonitor.parseTranscriptTailSummary(tPath, { full: true });
  assert.equal(summary.userTurns, 1);
  assert.equal(summary.stepsCount, 4);
  assert.deepEqual(summary.lastUsage, {
    inputTokens: 0,
    cacheCreationTokens: 40,
    cacheTokens: 700,
    outputTokens: 30,
    totalTokens: 770
  });
  assert.deepEqual(summary.sessionUsage, {
    inputTokens: 300,
    cacheCreationTokens: 300,
    cacheTokens: 1500,
    outputTokens: 120,
    totalTokens: 2220
  });
  assert.equal(summary.lastModelStep.cacheTokens, 700);
  assert.equal(summary.lastModelStep.cacheCreationTokens, 40);
});

test('R30-01.4: meter-cli-companion writeProcessRegistryAtomic 临时注册表写入显式使用 mode 0o600', (t) => {
  const root = createTempDirSync(t, 'acv-w30-companion-mode-');
  const regPath = path.join(root, '.cli-process-sessions.json');
  const writeOptsList = [];
  const chmodList = [];
  const spyFs = {
    ...fs,
    writeFileSync: (p, data, opts) => {
      writeOptsList.push({ p, opts });
      return fs.writeFileSync(p, data, opts);
    },
    chmodSync: (p, mode) => {
      chmodList.push({ p, mode });
    }
  };

  const res = cliCompanion.writeProcessRegistryAtomic(
    regPath,
    {
      [String(process.pid)]: {
        pid: process.pid,
        sessionId: 'sess-companion-600',
        cwd: root,
        updatedAt: Date.now()
      }
    },
    {
      skipPrune: true,
      forceWrite: true,
      _fs: spyFs,
      _platform: 'linux'
    }
  );

  assert.equal(res.written, true);
  assert.equal(writeOptsList.length, 1);
  assert.equal(writeOptsList[0].opts.mode, 0o600);
  assert.equal(writeOptsList[0].opts.encoding, 'utf8');
  assert.ok(chmodList.some((c) => path.resolve(c.p) === path.resolve(regPath) && c.mode === 0o600));
  const saved = JSON.parse(fs.readFileSync(regPath, 'utf8'));
  assert.equal(saved[String(process.pid)].sessionId, 'sess-companion-600');
  const leftovers = fs.readdirSync(root).filter((f) => f.endsWith('.tmp'));
  assert.equal(leftovers.length, 0);
});

test('R30-02.1: resolveAppDataDirs 默认纳入 JETSKI_APP_DATA_DIR 与已存在的 antigravity-cli profiles 子目录', (t) => {
  const root = createTempDirSync(t, 'acv-w30-storage-dirs-');
  const cliDir = path.join(root, '.gemini', 'antigravity-cli');
  const prof1 = path.join(cliDir, 'profiles', 'user_one_example_com');
  const prof2 = path.join(cliDir, 'profiles', 'user_two_example_com');
  const jetskiDir = path.join(root, 'custom-jetski');
  fs.mkdirSync(prof1, { recursive: true });
  fs.mkdirSync(prof2, { recursive: true });
  fs.mkdirSync(jetskiDir, { recursive: true });
  fs.writeFileSync(path.join(cliDir, 'profiles', 'not-a-dir.txt'), 'ignore', 'utf8');

  const resolved = storageStats.resolveAppDataDirs({
    homeDir: root,
    env: {
      JETSKI_APP_DATA_DIR: jetskiDir
    }
  });

  const normSet = new Set(resolved.map((d) => (process.platform === 'win32' ? path.resolve(d).toLowerCase() : path.resolve(d))));
  assert.equal(normSet.has(process.platform === 'win32' ? path.resolve(jetskiDir).toLowerCase() : path.resolve(jetskiDir)), true);
  assert.equal(normSet.has(process.platform === 'win32' ? path.resolve(prof1).toLowerCase() : path.resolve(prof1)), true);
  assert.equal(normSet.has(process.platform === 'win32' ? path.resolve(prof2).toLowerCase() : path.resolve(prof2)), true);
  assert.equal(normSet.has(process.platform === 'win32' ? path.resolve(cliDir).toLowerCase() : path.resolve(cliDir)), true);
  assert.equal(resolved.some((d) => d.endsWith('not-a-dir.txt')), false);

  const explicitOnly = storageStats.resolveAppDataDirs({
    appDataDir: prof1,
    homeDir: root,
    env: { JETSKI_APP_DATA_DIR: jetskiDir }
  });
  assert.deepEqual(explicitOnly, [path.resolve(prof1)]);
});

test('R30-02.2: conversations 下 .db / .db-wal / .db-shm 受保护并准确计入 transcriptBytes 且清理绝不误删', async (t) => {
  const root = createTempDirSync(t, 'acv-w30-sqlite-protect-');
  const appDataDir = path.join(root, 'app');
  const stateDir = path.join(root, 'state');
  const cidMixed = 'sess_sqlite_mixed_01';
  const cidDbOnly = 'sess_sqlite_only_02';
  const oldMs = Date.now() - 10 * 24 * 60 * 60 * 1000;

  assert.equal(storageStats.isProtectedTranscriptFile('conversations/abc.db'), true);
  assert.equal(storageStats.isProtectedTranscriptFile('conversations/abc.db-wal'), true);
  assert.equal(storageStats.isProtectedTranscriptFile('conversations/abc.db-shm'), true);
  assert.equal(storageStats.isAllowedReclaimRelPath('conversations/abc.db'), false);
  assert.equal(storageStats.isAllowedReclaimRelPath('conversations/abc.db-wal'), false);
  assert.equal(storageStats.isAllowedReclaimRelPath('conversations/abc.db-shm'), false);
  assert.equal(storageStats.isAllowedReclaimRelPath('scratch/abc.db'), false);
  assert.equal(storageStats.isAllowedReclaimRelPath('.system_generated/steps/abc.db-wal'), false);

  const writeAged = async (fp, size) => {
    await fsp.mkdir(path.dirname(fp), { recursive: true });
    const buf = Buffer.alloc(size, 0x41);
    await fsp.writeFile(fp, buf);
    const dt = new Date(oldMs);
    await fsp.utimes(fp, dt, dt);
    return buf.length;
  };

  const mixedTranscriptBytes = await writeAged(path.join(appDataDir, 'brain', cidMixed, '.system_generated', 'logs', 'transcript.jsonl'), 1200);
  const mixedDbBytes = await writeAged(path.join(appDataDir, 'conversations', `${cidMixed}.db`), 4096);
  const mixedWalBytes = await writeAged(path.join(appDataDir, 'conversations', `${cidMixed}.db-wal`), 2048);
  const mixedShmBytes = await writeAged(path.join(appDataDir, 'conversations', `${cidMixed}.db-shm`), 512);
  const mixedScratchBytes = await writeAged(path.join(appDataDir, 'brain', cidMixed, 'scratch', 'stale.tmp'), 3000);

  const onlyDbBytes = await writeAged(path.join(appDataDir, 'conversations', `${cidDbOnly}.db`), 8192);
  const onlyWalBytes = await writeAged(path.join(appDataDir, 'conversations', `${cidDbOnly}.db-wal`), 1024);
  const onlyShmBytes = await writeAged(path.join(appDataDir, 'conversations', `${cidDbOnly}.db-shm`), 256);

  const scanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir,
    persistThrottleMs: 0
  });

  const scan1 = await scanner.scanAllSessionsStorage({ nowMs: Date.now() });
  assert.equal(scan1.ok, true);
  assert.equal(scan1.sessions.length, 2);

  const sMixed = scan1.sessionById[cidMixed];
  assert.ok(sMixed);
  const expectedMixedTranscript = mixedTranscriptBytes + mixedDbBytes + mixedWalBytes + mixedShmBytes;
  assert.equal(sMixed.transcriptBytes, expectedMixedTranscript);
  assert.equal(sMixed.protectedBytes, expectedMixedTranscript);
  assert.equal(sMixed.reclaimableBytes, mixedScratchBytes);
  assert.equal(sMixed.convDbPaths.length, 3);

  const sOnly = scan1.sessionById[cidDbOnly];
  assert.ok(sOnly);
  const expectedOnlyTranscript = onlyDbBytes + onlyWalBytes + onlyShmBytes;
  assert.equal(sOnly.transcriptBytes, expectedOnlyTranscript);
  assert.equal(sOnly.protectedBytes, expectedOnlyTranscript);
  assert.equal(sOnly.totalBytes, expectedOnlyTranscript);
  assert.equal(sOnly.reclaimableBytes, 0);
  assert.equal(sOnly.fileCount, 3);

  const scan2 = await scanner.scanAllSessionsStorage({ nowMs: Date.now() });
  assert.equal(scan2.metrics.readdirCount, 0);
  assert.equal(scan2.sessionById[cidMixed].transcriptBytes, expectedMixedTranscript);
  assert.equal(scan2.sessionById[cidDbOnly].transcriptBytes, expectedOnlyTranscript);

  const updatedWalBytes = await writeAged(path.join(appDataDir, 'conversations', `${cidMixed}.db-wal`), 3584);
  const scan3 = await scanner.scanSessionStorage(cidMixed, { nowMs: Date.now() });
  assert.equal(scan3.ok, true);
  assert.equal(scan3.session.transcriptBytes, mixedTranscriptBytes + mixedDbBytes + updatedWalBytes + mixedShmBytes);

  const reclaimRes = await scanner.reclaimSessionTempStorage({
    confirmed: true,
    conversationIds: [cidMixed, cidDbOnly],
    targetRelPaths: [
      'scratch/stale.tmp',
      `conversations/${cidMixed}.db`,
      `conversations/${cidMixed}.db-wal`,
      `conversations/${cidMixed}.db-shm`
    ],
    nowMs: Date.now()
  });
  assert.equal(reclaimRes.ok, true);
  assert.equal(reclaimRes.deletedFileCount, 1);
  assert.equal(reclaimRes.reclaimedBytes, mixedScratchBytes);
  assert.equal(reclaimRes.blockedProtectedCount, 3);

  assert.equal(fs.existsSync(path.join(appDataDir, 'conversations', `${cidMixed}.db`)), true);
  assert.equal(fs.existsSync(path.join(appDataDir, 'conversations', `${cidMixed}.db-wal`)), true);
  assert.equal(fs.existsSync(path.join(appDataDir, 'conversations', `${cidMixed}.db-shm`)), true);
  assert.equal(fs.existsSync(path.join(appDataDir, 'conversations', `${cidDbOnly}.db`)), true);
  assert.equal(fs.existsSync(path.join(appDataDir, 'conversations', `${cidDbOnly}.db-wal`)), true);
  assert.equal(fs.existsSync(path.join(appDataDir, 'conversations', `${cidDbOnly}.db-shm`)), true);
});

test('R30-02.3: atomicWriteJsonAsync 针对 Windows EPERM/EBUSY/EACCES 执行异步指数退避重试并在失败时清理临时文件', async (t) => {
  const root = createTempDirSync(t, 'acv-w30-atomic-retry-');
  const targetFile = path.join(root, 'cache.json');

  const transientCodes = ['EPERM', 'EBUSY', 'EACCES'];
  let renameAttempts = 0;
  const recordedDelays = [];
  const transientFsp = {
    mkdir: (...args) => fsp.mkdir(...args),
    writeFile: (...args) => fsp.writeFile(...args),
    unlink: (...args) => fsp.unlink(...args),
    rename: async (src, dst) => {
      renameAttempts += 1;
      if (renameAttempts <= transientCodes.length) {
        const err = new Error(`mock transient ${transientCodes[renameAttempts - 1]}`);
        err.code = transientCodes[renameAttempts - 1];
        throw err;
      }
      return fsp.rename(src, dst);
    }
  };

  await storageStats.atomicWriteJsonAsync(
    transientFsp,
    targetFile,
    { ok: true, count: 42 },
    {
      baseDelayMs: 10,
      maxRetries: 5,
      _sleep: async (ms) => {
        recordedDelays.push(ms);
      }
    }
  );

  assert.equal(renameAttempts, 4);
  assert.deepEqual(recordedDelays, [10, 20, 40]);
  assert.deepEqual(JSON.parse(fs.readFileSync(targetFile, 'utf8')), { ok: true, count: 42 });
  assert.equal(fs.readdirSync(root).filter((f) => f.endsWith('.tmp')).length, 0);

  const failFile = path.join(root, 'fail.json');
  let exhaustedAttempts = 0;
  const exhaustedDelays = [];
  const alwaysPermFsp = {
    mkdir: (...args) => fsp.mkdir(...args),
    writeFile: (...args) => fsp.writeFile(...args),
    unlink: (...args) => fsp.unlink(...args),
    rename: async () => {
      exhaustedAttempts += 1;
      const err = new Error('persistent EPERM');
      err.code = 'EPERM';
      throw err;
    }
  };

  await assert.rejects(
    () => storageStats.atomicWriteJsonAsync(alwaysPermFsp, failFile, { x: 1 }, {
      baseDelayMs: 5,
      maxRetries: 3,
      _sleep: async (ms) => {
        exhaustedDelays.push(ms);
      }
    }),
    (err) => err && err.code === 'EPERM'
  );
  assert.equal(exhaustedAttempts, 4);
  assert.deepEqual(exhaustedDelays, [5, 10, 20]);
  assert.equal(fs.readdirSync(root).filter((f) => f.endsWith('.tmp')).length, 0);

  let nonTransientAttempts = 0;
  const exdevFsp = {
    mkdir: (...args) => fsp.mkdir(...args),
    writeFile: (...args) => fsp.writeFile(...args),
    unlink: (...args) => fsp.unlink(...args),
    rename: async () => {
      nonTransientAttempts += 1;
      const err = new Error('cross-device link');
      err.code = 'EXDEV';
      throw err;
    }
  };

  await assert.rejects(
    () => storageStats.atomicWriteJsonAsync(exdevFsp, failFile, { x: 2 }, {
      baseDelayMs: 5,
      maxRetries: 3,
      _sleep: async () => {
        throw new Error('should not sleep on non-transient error');
      }
    }),
    (err) => err && err.code === 'EXDEV'
  );
  assert.equal(nonTransientAttempts, 1);
  assert.equal(fs.readdirSync(root).filter((f) => f.endsWith('.tmp')).length, 0);
});
