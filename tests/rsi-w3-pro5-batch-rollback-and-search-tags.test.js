'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const batchEngine = require('../lib/meter-session-batch');
const searchLib = require('../lib/meter-session-search-index');

const {
  USER_TAGS_FILENAME,
  MANIFEST_FILENAME,
  normalizeProjectBinding,
  scanDirectoryManifestSync,
  issueBatchConfirmToken,
  verifyBackupIntegrity,
  batchSetPinned,
  batchUpdateTags,
  batchMigrateSessionsProject,
  batchDeleteSessionsWithBackup,
  undoBatchTransaction,
  getSessionBatchState
} = batchEngine;

const {
  createSessionSearchIndex,
  createSessionSearchDispatcher,
  createTagStore
} = searchLib;

function createSandbox(t, prefix = 'acv-rsi-w3-pro5-') {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const stateDir = path.join(rootDir, 'state');
  const appDataDir = path.join(rootDir, 'appdata');
  const project1Dir = path.join(rootDir, 'workspaces', 'proj-one');
  const project2Dir = path.join(rootDir, 'workspaces', 'proj-two');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(path.join(appDataDir, 'brain'), { recursive: true });
  fs.mkdirSync(project1Dir, { recursive: true });
  fs.mkdirSync(project2Dir, { recursive: true });
  t.after(() => {
    try { fs.rmSync(rootDir, { recursive: true, force: true }); } catch { }
  });
  return {
    rootDir,
    stateDir,
    appDataDir,
    project1Dir,
    project2Dir,
    opts: { stateDir, appDataDir, enforceSandbox: true }
  };
}

function writeTranscript(appDataDir, cascadeId, steps, options = {}) {
  const dir = path.join(appDataDir, 'brain', cascadeId, '.system_generated', 'logs');
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, 'transcript.jsonl');
  const lines = steps.map((s) => (typeof s === 'string' ? s : JSON.stringify(s)));
  const content = lines.join('\n') + (options.noTrailingNewline ? '' : '\n');
  fs.writeFileSync(filePath, content, 'utf8');
  return filePath;
}

function seedSession(sandbox, sessionId, title, projectDir) {
  const sessionDir = path.join(sandbox.appDataDir, 'brain', sessionId);
  const logsDir = path.join(sessionDir, '.system_generated', 'logs');
  fs.mkdirSync(logsDir, { recursive: true });
  const transcriptPath = path.join(logsDir, 'transcript.jsonl');
  fs.writeFileSync(transcriptPath, [
    JSON.stringify({ type: 'USER_INPUT', step_index: 0, created_at: '2026-12-24T08:00:00.000Z', content: title }),
    JSON.stringify({ type: 'PLANNER_RESPONSE', step_index: 1, created_at: '2026-12-24T08:00:05.000Z', content: `reply:${title}` })
  ].join('\n') + '\n', 'utf8');
  const artifactPath = path.join(sessionDir, 'artifact.md');
  fs.writeFileSync(artifactPath, `# ${title}\n${crypto.createHash('sha256').update(sessionId).digest('hex')}\n`, 'utf8');
  const binding = normalizeProjectBinding(projectDir);
  const wsMetaPath = path.join(sessionDir, 'workspace.json');
  fs.writeFileSync(wsMetaPath, JSON.stringify({
    schemaVersion: 1,
    sessionId,
    projectUri: binding.projectUri,
    workspaceUri: binding.projectUri,
    workspaceRoot: binding.workspaceRoot,
    projectName: binding.projectName
  }, null, 2) + '\n', 'utf8');
  return {
    sessionId,
    sessionDir,
    transcriptPath,
    artifactPath,
    wsMetaPath,
    initialManifest: scanDirectoryManifestSync(sessionDir)
  };
}

test('R3-03: batch 与 search-index 共享 session_user_tags_v1.json 双向兼容 Schema、锁合并及热重载', async (t) => {
  const sandbox = createSandbox(t, 'acv-r303-tags-');
  const sA = 'a1111111-1111-4111-8111-111111111111';
  const sB = 'b2222222-2222-4222-8222-222222222222';
  const sC = 'c3333333-3333-4333-8333-333333333333';
  const tagsFilePath = path.join(sandbox.stateDir, USER_TAGS_FILENAME);

  writeTranscript(sandbox.appDataDir, sA, [
    { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-24T08:00:00.000Z', content: 'session alpha content' }
  ]);
  writeTranscript(sandbox.appDataDir, sB, [
    { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-24T08:01:00.000Z', content: 'session beta content' }
  ]);

  const searchIndex = createSessionSearchIndex({
    appDataDirs: [sandbox.appDataDir],
    stateDir: sandbox.stateDir
  });
  await searchIndex.indexAll();

  assert.deepEqual(searchIndex.listTags(sA), []);

  const batchAdd = batchUpdateTags({
    sessionIds: [sA],
    mode: 'add',
    tags: ['#Release', '#BatchOnly']
  }, sandbox.opts);
  assert.equal(batchAdd.ok, true);

  const afterBatchDisk = JSON.parse(fs.readFileSync(tagsFilePath, 'utf8'));
  assert.deepEqual(afterBatchDisk.sessions[sA], ['release', 'batchonly']);
  assert.deepEqual(afterBatchDisk.tagsBySession[sA], ['release', 'batchonly']);
  assert.deepEqual(afterBatchDisk.tagIndex.release, [sA]);

  assert.deepEqual(searchIndex.listTags(sA), ['release', 'batchonly']);
  const searchByBatchTag = searchIndex.searchSessions({ tags: ['batchonly'] });
  assert.deepEqual(searchByBatchTag.results.map((r) => r.cascadeId), [sA]);

  const addSearchRes = searchIndex.addTag(sB, '#SearchSide');
  assert.equal(addSearchRes.ok, true);
  searchIndex.addTag(sA, '#FromSearch');

  const afterSearchDisk = JSON.parse(fs.readFileSync(tagsFilePath, 'utf8'));
  assert.deepEqual(afterSearchDisk.sessions[sA], ['release', 'batchonly', 'fromsearch']);
  assert.deepEqual(afterSearchDisk.tagsBySession[sA], ['release', 'batchonly', 'fromsearch']);
  assert.deepEqual(afterSearchDisk.sessions[sB], ['searchside']);
  assert.deepEqual(afterSearchDisk.tagsBySession[sB], ['searchside']);
  assert.deepEqual(afterSearchDisk.tagIndex.searchside, [sB]);

  const batchStateAfterSearch = getSessionBatchState(sandbox.opts);
  assert.deepEqual(batchStateAfterSearch.userTags[sA], ['release', 'batchonly', 'fromsearch']);
  assert.deepEqual(batchStateAfterSearch.userTags[sB], ['searchside']);

  const batchRemove = batchUpdateTags({
    sessionIds: [sA],
    mode: 'remove',
    tags: ['#batchonly']
  }, sandbox.opts);
  assert.equal(batchRemove.ok, true);
  assert.deepEqual(searchIndex.listTags(sA), ['release', 'fromsearch']);
  assert.deepEqual(searchIndex.listTags(sB), ['searchside']);

  fs.writeFileSync(tagsFilePath, JSON.stringify({
    schemaVersion: 1,
    updatedAt: '2026-12-24T09:00:00.000Z',
    sessions: {
      [sA]: ['legacy-from-sessions'],
      [sC]: ['only-in-sessions']
    },
    tagsBySession: {
      [sA]: ['legacy-from-search', 'legacy-from-sessions'],
      [sB]: ['only-in-tagsBySession']
    }
  }, null, 2) + '\n', 'utf8');
  const bumped = new Date(Date.now() + 8000);
  fs.utimesSync(tagsFilePath, bumped, bumped);

  assert.deepEqual(
    searchIndex.listTags(sA).slice().sort(),
    ['legacy-from-search', 'legacy-from-sessions']
  );
  assert.deepEqual(searchIndex.listTags(sB), ['only-in-tagsbysession']);
  assert.deepEqual(searchIndex.listTags(sC), ['only-in-sessions']);

  const mergedBatchState = getSessionBatchState(sandbox.opts);
  assert.deepEqual(
    mergedBatchState.userTags[sA].map((x) => x.toLowerCase()).sort(),
    ['legacy-from-search', 'legacy-from-sessions']
  );
  assert.deepEqual(mergedBatchState.userTags[sB], ['only-in-tagsBySession']);
  assert.deepEqual(mergedBatchState.userTags[sC], ['only-in-sessions']);

  const store2 = createTagStore({ stateDir: sandbox.stateDir });
  store2.addTag(sC, 'unified-tag');
  const finalDisk = JSON.parse(fs.readFileSync(tagsFilePath, 'utf8'));
  assert.deepEqual(finalDisk.sessions[sC], ['only-in-sessions', 'unified-tag']);
  assert.deepEqual(finalDisk.tagsBySession[sC], ['only-in-sessions', 'unified-tag']);
  assert.deepEqual(finalDisk.sessions[sB], ['only-in-tagsbysession']);
  assert.deepEqual(finalDisk.tagsBySession[sB], ['only-in-tagsbysession']);
});

test('R3-04: 分支回退重写体积变大且落在多字节 UTF-8 半腰时降级全量重建，杜绝幽灵词条与乱码', async (t) => {
  const sandbox = createSandbox(t, 'acv-r304-anchor-');
  const cid = 'branch-rewrite-utf8';
  const transcriptPath = writeTranscript(sandbox.appDataDir, cid, [
    { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-24T01:00:00.000Z', content: '旧分支提问 GHOST_TOKEN_ALPHA 原文内容' },
    { type: 'PLANNER_RESPONSE', step_index: 1, created_at: '2026-12-24T01:01:00.000Z', content: '旧分支回答 GHOST_TOKEN_BETA 即将回退' }
  ]);

  const index = createSessionSearchIndex({
    appDataDirs: [sandbox.appDataDir],
    stateDir: sandbox.stateDir
  });

  const first = await index.indexAll();
  assert.equal(first.full, 1);
  assert.equal(index.searchSessions({ keyword: 'GHOST_TOKEN_ALPHA' }).total, 1);

  const oldSize = fs.statSync(transcriptPath).size;
  const utf8Prefix = '新分支重写内容汉字填充'.repeat(40);
  const rewrittenLine0 = JSON.stringify({
    type: 'USER_INPUT',
    step_index: 0,
    created_at: '2026-12-24T02:00:00.000Z',
    content: `${utf8Prefix} FRESH_BRANCH_KEY_ONE`
  });
  const rewrittenLine1 = JSON.stringify({
    type: 'PLANNER_RESPONSE',
    step_index: 1,
    created_at: '2026-12-24T02:01:00.000Z',
    content: '完全重写后的干净响应 FRESH_BRANCH_KEY_TWO 麒麟芯片完整中文'
  });
  const rewrittenBuf = Buffer.from(`${rewrittenLine0}\n${rewrittenLine1}\n`, 'utf8');
  assert.ok(rewrittenBuf.length > oldSize);
  assert.notEqual(rewrittenBuf[oldSize - 1], 0x0A);

  fs.writeFileSync(transcriptPath, rewrittenBuf);
  const future = new Date(Date.now() + 5000);
  fs.utimesSync(transcriptPath, future, future);

  const second = await index.indexAll();
  assert.equal(second.full, 1);
  assert.equal(second.append, 0);
  assert.equal(second.sessions[0].mode, 'full');
  assert.equal(index.getSession(cid).lastIndexMode, 'full');

  assert.equal(index.searchSessions({ keyword: 'GHOST_TOKEN_ALPHA' }).total, 0);
  assert.equal(index.searchSessions({ keyword: 'GHOST_TOKEN_BETA' }).total, 0);
  assert.equal(index.searchSessions({ keyword: 'FRESH_BRANCH_KEY_ONE' }).total, 1);
  assert.equal(index.searchSessions({ keyword: 'FRESH_BRANCH_KEY_TWO' }).total, 1);
  assert.equal(index.searchSessions({ keyword: '麒麟芯片完整中文' }).total, 1);

  const msgs = index.getSessionMessages(cid);
  assert.equal(msgs.length, 2);
  assert.equal(msgs.some((m) => m.text.includes('\uFFFD')), false);

  fs.appendFileSync(
    transcriptPath,
    JSON.stringify({
      type: 'USER_INPUT',
      step_index: 2,
      created_at: '2026-12-24T02:05:00.000Z',
      content: '正常追加新行 VALID_APPEND_TOKEN'
    }) + '\n',
    'utf8'
  );
  const future2 = new Date(Date.now() + 10000);
  fs.utimesSync(transcriptPath, future2, future2);

  const third = await index.indexAll();
  assert.equal(third.append, 1);
  assert.equal(third.sessions[0].mode, 'append');
  assert.equal(index.searchSessions({ keyword: 'VALID_APPEND_TOKEN' }).total, 1);

  const cidNoNl = 'no-trailing-nl-session';
  const noNlPath = writeTranscript(sandbox.appDataDir, cidNoNl, [
    { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-24T03:00:00.000Z', content: 'NO_NL_FIRST' }
  ], { noTrailingNewline: true });
  await index.indexAll();
  fs.appendFileSync(
    noNlPath,
    '\n' + JSON.stringify({ type: 'PLANNER_RESPONSE', step_index: 1, created_at: '2026-12-24T03:01:00.000Z', content: 'NO_NL_SECOND' }) + '\n',
    'utf8'
  );
  const future3 = new Date(Date.now() + 15000);
  fs.utimesSync(noNlPath, future3, future3);
  const fourth = await index.indexAll();
  const noNlSummary = fourth.sessions.find((s) => s.cascadeId === cidNoNl);
  assert.equal(noNlSummary.mode, 'full');
  assert.equal(index.searchSessions({ keyword: 'NO_NL_SECOND' }).total, 1);
});

test('R3-04: indexAll 与 dispatcher.ensureIndexed 在非 force 扫描在途时并发 force: true 不吞强刷并自动串联补跑', async (t) => {
  const sandbox = createSandbox(t, 'acv-r304-force-');
  const cid = 'concurrent-force-session';
  const transcriptPath = writeTranscript(sandbox.appDataDir, cid, [
    { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-24T04:00:00.000Z', content: 'INITIAL_CONTENT_V1' }
  ]);

  let gateResolve = null;
  let blockFirstOpen = false;
  let openGateHitResolve = null;
  const openGateHit = new Promise((resolve) => { openGateHitResolve = resolve; });

  const controlledFsp = {
    stat: (...args) => fs.promises.stat(...args),
    open: async (...args) => {
      if (blockFirstOpen) {
        blockFirstOpen = false;
        openGateHitResolve();
        await new Promise((resolve) => { gateResolve = resolve; });
      }
      return fs.promises.open(...args);
    }
  };

  const index = createSessionSearchIndex({
    appDataDirs: [sandbox.appDataDir],
    stateDir: sandbox.stateDir,
    fsp: controlledFsp
  });

  await index.indexAll();
  assert.equal(index.searchSessions({ keyword: 'INITIAL_CONTENT_V1' }).total, 1);

  fs.appendFileSync(
    transcriptPath,
    JSON.stringify({ type: 'PLANNER_RESPONSE', step_index: 1, created_at: '2026-12-24T04:01:00.000Z', content: 'APPENDED_V2' }) + '\n',
    'utf8'
  );
  const ts2 = new Date(Date.now() + 4000);
  fs.utimesSync(transcriptPath, ts2, ts2);

  blockFirstOpen = true;
  const nonForcePromise = index.indexAll({ force: false });
  await openGateHit;

  writeTranscript(sandbox.appDataDir, cid, [
    { type: 'USER_INPUT', step_index: 0, created_at: '2026-12-24T04:02:00.000Z', content: 'FORCED_REBUILD_V3' }
  ]);
  const ts3 = new Date(Date.now() + 9000);
  fs.utimesSync(transcriptPath, ts3, ts3);

  const forcedPromise = index.indexAll({ force: true });
  assert.notEqual(forcedPromise, nonForcePromise);

  gateResolve();
  const [resNonForce, resForced] = await Promise.all([nonForcePromise, forcedPromise]);
  assert.equal(resForced.full, 1);
  assert.equal(resForced.reused, 0);
  assert.ok(resNonForce.totalJobs === 1);
  assert.equal(index.searchSessions({ keyword: 'FORCED_REBUILD_V3' }).total, 1);
  assert.equal(index.searchSessions({ keyword: 'INITIAL_CONTENT_V1' }).total, 0);

  const indexCalls = [];
  let releaseFirstDispatch = null;
  let firstDispatchStartedResolve = null;
  const firstDispatchStarted = new Promise((resolve) => { firstDispatchStartedResolve = resolve; });

  const stubIndex = {
    tagStore: createTagStore({ stateDir: sandbox.stateDir }),
    getStats: () => ({ sessionCount: indexCalls.length }),
    async indexAll(opts = {}) {
      indexCalls.push(Boolean(opts.force));
      if (indexCalls.length === 1) {
        firstDispatchStartedResolve();
        await new Promise((resolve) => { releaseFirstDispatch = resolve; });
      }
      return { indexedAt: Date.now(), totalJobs: 1, full: opts.force ? 1 : 0, append: 0, reused: 0, skipped: 0, sessions: [] };
    },
    searchSessions: () => ({ ok: true, total: 0, results: [], query: {} })
  };

  const dispatcher = createSessionSearchDispatcher({
    index: stubIndex,
    refreshIntervalMs: 0
  });

  const pNormal = dispatcher.searchSessions({ keyword: 'x' });
  await firstDispatchStarted;
  const pForce = dispatcher.searchSessions({ keyword: 'x', reindex: true });
  releaseFirstDispatch();
  await Promise.all([pNormal, pForce]);

  assert.deepEqual(indexCalls, [false, true]);
});

test('R3-05: normalizeProjectBinding 控制字符过滤与恢复清单路径穿越护栏', (t) => {
  const sandbox = createSandbox(t, 'acv-r305-guard-');

  const dirtyBinding = normalizeProjectBinding(
    `${sandbox.project1Dir}\r\n\0\t`,
    'My\nEvil\0Project\rName'
  );
  assert.equal(/[\x00-\x1f\x7f]/.test(dirtyBinding.projectUri), false);
  assert.equal(/[\x00-\x1f\x7f]/.test(dirtyBinding.workspaceRoot), false);
  assert.equal(/[\x00-\x1f\x7f]/.test(dirtyBinding.projectName), false);
  assert.equal(dirtyBinding.projectName, 'MyEvilProjectName');

  const encodedDirty = normalizeProjectBinding('file:///D:/work/demo%00%0a%0dname');
  assert.equal(/[\x00-\x1f\x7f]/.test(encodedDirty.projectName), false);
  assert.equal(/[\x00-\x1f\x7f]/.test(encodedDirty.workspaceRoot), false);

  const s1 = seedSession(sandbox, 'e1000001-1111-4111-8111-111111111111', '安全护栏测试 1', sandbox.project1Dir);
  const s2 = seedSession(sandbox, 'e2000002-2222-4222-8222-222222222222', '安全护栏测试 2', sandbox.project1Dir);

  const victimDir = path.join(sandbox.rootDir, 'outside-victim');
  fs.mkdirSync(victimDir, { recursive: true });
  const victimFile = path.join(victimDir, 'precious.txt');
  fs.writeFileSync(victimFile, 'DO_NOT_DELETE', 'utf8');

  const delToken = issueBatchConfirmToken({ action: 'delete', sessionIds: [s1.sessionId] });
  const delRes = batchDeleteSessionsWithBackup({
    sessionIds: [s1.sessionId],
    confirmed: true,
    confirmToken: delToken
  }, sandbox.opts);
  assert.equal(delRes.ok, true);

  const manifestPath = path.join(delRes.backupDir, MANIFEST_FILENAME);
  const origManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  const writeManifest = (mutator) => {
    const copy = JSON.parse(JSON.stringify(origManifest));
    mutator(copy);
    fs.writeFileSync(manifestPath, JSON.stringify(copy, null, 2) + '\n', 'utf8');
  };

  writeManifest((m) => {
    m.sessions[0].originalDir = path.join(sandbox.appDataDir, 'brain', '..', '..', 'outside-victim');
    m.sessions[0].existedOnDisk = false;
  });
  const checkEscapeOriginal = verifyBackupIntegrity(delRes.txId, sandbox.opts);
  assert.equal(checkEscapeOriginal.ok, false);
  assert.equal(checkEscapeOriginal.code, 'PATH_ESCAPE_BLOCKED');
  const undoEscapeOriginal = undoBatchTransaction(delRes.txId, sandbox.opts);
  assert.equal(undoEscapeOriginal.ok, false);
  assert.equal(undoEscapeOriginal.code, 'PATH_ESCAPE_BLOCKED');
  assert.equal(fs.existsSync(victimFile), true);

  writeManifest((m) => {
    m.sessions[0].originalDir = s2.sessionDir;
  });
  const undoWrongSession = undoBatchTransaction(delRes.txId, sandbox.opts);
  assert.equal(undoWrongSession.ok, false);
  assert.equal(undoWrongSession.code, 'PATH_ESCAPE_BLOCKED');

  writeManifest((m) => {
    m.sessions[0].backupSubdir = '../../outside-victim';
  });
  const checkEscapeBackup = verifyBackupIntegrity(delRes.txId, sandbox.opts);
  assert.equal(checkEscapeBackup.ok, false);
  assert.equal(checkEscapeBackup.code, 'PATH_ESCAPE_BLOCKED');

  writeManifest((m) => {
    m.sessions[0].sessionId = '../escape-id';
  });
  const checkInvalidSid = verifyBackupIntegrity(delRes.txId, sandbox.opts);
  assert.equal(checkInvalidSid.ok, false);
  assert.equal(checkInvalidSid.code, 'INVALID_SESSION_ID');

  fs.writeFileSync(manifestPath, JSON.stringify(origManifest, null, 2) + '\n', 'utf8');
  const cleanUndo = undoBatchTransaction(delRes.txId, sandbox.opts);
  assert.equal(cleanUndo.ok, true);
  assert.equal(fs.existsSync(s1.sessionDir), true);
});

test('R3-05: 批量迁移中途失败仅回滚已触碰的前 k 项且单项回滚异常不中断其余项恢复', (t) => {
  const sandbox = createSandbox(t, 'acv-r305-rollback-');
  const s1 = seedSession(sandbox, 'f1000001-1111-4111-8111-111111111111', '精准回滚 1', sandbox.project1Dir);
  const s2 = seedSession(sandbox, 'f2000002-2222-4222-8222-222222222222', '精准回滚 2', sandbox.project1Dir);
  const s3 = seedSession(sandbox, 'f3000003-3333-4333-8333-333333333333', '精准回滚 3', sandbox.project1Dir);
  const s4 = seedSession(sandbox, 'f4000004-4444-4444-8444-444444444444', '精准回滚 4', sandbox.project1Dir);

  const ids = [s1.sessionId, s2.sessionId, s3.sessionId, s4.sessionId];
  const token = issueBatchConfirmToken({
    action: 'migrate_project',
    sessionIds: ids,
    targetProject: sandbox.project2Dir
  });

  const renamedTargets = [];
  const spyFs = Object.create(fs);
  spyFs.renameSync = (src, dest) => {
    renamedTargets.push(path.resolve(dest));
    return fs.renameSync(src, dest);
  };

  const s3MetaStatBefore = fs.statSync(s3.wsMetaPath);
  const s4MetaStatBefore = fs.statSync(s4.wsMetaPath);

  const midFailRes = batchMigrateSessionsProject({
    sessionIds: ids,
    targetProject: sandbox.project2Dir,
    confirmed: true,
    confirmToken: token
  }, {
    ...sandbox.opts,
    fs: spyFs,
    faultHook(ctx) {
      if (ctx.phase === 'after_migrate_session_write' && ctx.index === 1) {
        fs.appendFileSync(path.join(ctx.sessionDir, 'artifact.md'), 'BROKEN', 'utf8');
      }
    }
  });

  assert.equal(midFailRes.ok, false);
  assert.equal(midFailRes.code, 'SHA256_INTEGRITY_MISMATCH');
  assert.equal(midFailRes.rolledBack, true);
  assert.deepEqual(midFailRes.touchedSessionIds, [s1.sessionId, s2.sessionId]);
  assert.deepEqual(midFailRes.rolledBackSessionIds, [s1.sessionId, s2.sessionId]);

  assert.equal(renamedTargets.some((p) => p.includes(s3.sessionId)), false);
  assert.equal(renamedTargets.some((p) => p.includes(s4.sessionId)), false);
  assert.equal(fs.statSync(s3.wsMetaPath).mtimeMs, s3MetaStatBefore.mtimeMs);
  assert.equal(fs.statSync(s4.wsMetaPath).mtimeMs, s4MetaStatBefore.mtimeMs);

  for (const seeded of [s1, s2, s3, s4]) {
    const scan = scanDirectoryManifestSync(seeded.sessionDir);
    assert.deepEqual(
      scan.files.map((f) => ({ relPath: f.relPath, size: f.size, sha256: f.sha256 })),
      seeded.initialManifest.files.map((f) => ({ relPath: f.relPath, size: f.size, sha256: f.sha256 }))
    );
  }

  const partialRollbackAttempts = [];
  const partialRes = batchMigrateSessionsProject({
    sessionIds: ids,
    targetProject: sandbox.project2Dir,
    confirmed: true,
    confirmToken: token
  }, {
    ...sandbox.opts,
    faultHook(ctx) {
      if (ctx.phase === 'after_migrate_session_write' && ctx.index === 2) {
        const err = new Error('Simulated disk error at session 3');
        err.code = 'EIO';
        throw err;
      }
      if (ctx.phase === 'before_rollback_session') {
        partialRollbackAttempts.push(ctx.sessionId);
        if (ctx.sessionId === s1.sessionId) {
          const rbErr = new Error('Simulated EACCES during s1 rollback');
          rbErr.code = 'EACCES';
          throw rbErr;
        }
      }
    }
  });

  assert.equal(partialRes.ok, false);
  assert.equal(partialRes.code, 'EIO');
  assert.equal(partialRes.rolledBack, false);
  assert.deepEqual(partialRes.touchedSessionIds, [s1.sessionId, s2.sessionId, s3.sessionId]);
  assert.deepEqual(partialRollbackAttempts, [s1.sessionId, s2.sessionId, s3.sessionId]);
  assert.deepEqual(partialRes.rolledBackSessionIds, [s2.sessionId, s3.sessionId]);
  assert.equal(partialRes.rollbackErrors.length, 1);
  assert.equal(partialRes.rollbackErrors[0].sessionId, s1.sessionId);

  for (const seeded of [s2, s3, s4]) {
    const scan = scanDirectoryManifestSync(seeded.sessionDir);
    assert.deepEqual(
      scan.files.map((f) => ({ relPath: f.relPath, size: f.size, sha256: f.sha256 })),
      seeded.initialManifest.files.map((f) => ({ relPath: f.relPath, size: f.size, sha256: f.sha256 }))
    );
  }
});

test('R3-05: 批量删除中途 EBUSY 失败时自动从校验备份回滚已删会话并保持元数据不变', (t) => {
  const sandbox = createSandbox(t, 'acv-r305-del-rollback-');
  const s1 = seedSession(sandbox, 'd1000001-1111-4111-8111-111111111111', '批量删除回滚 1', sandbox.project1Dir);
  const s2 = seedSession(sandbox, 'd2000002-2222-4222-8222-222222222222', '批量删除回滚 2', sandbox.project1Dir);

  batchUpdateTags({ sessionIds: [s1.sessionId], mode: 'add', tags: ['#keep-s1'] }, sandbox.opts);
  batchUpdateTags({ sessionIds: [s2.sessionId], mode: 'add', tags: ['#keep-s2'] }, sandbox.opts);
  const stateBefore = getSessionBatchState(sandbox.opts);

  const ids = [s1.sessionId, s2.sessionId];
  const token = issueBatchConfirmToken({ action: 'delete', sessionIds: ids });

  const busyFs = Object.create(fs);
  busyFs.rmSync = (target, opts) => {
    if (path.resolve(target) === path.resolve(s2.sessionDir)) {
      const err = new Error(`EBUSY: resource busy or locked, rmdir '${target}'`);
      err.code = 'EBUSY';
      throw err;
    }
    return fs.rmSync(target, opts);
  };

  const res = batchDeleteSessionsWithBackup({
    sessionIds: ids,
    confirmed: true,
    confirmToken: token
  }, {
    ...sandbox.opts,
    fs: busyFs
  });

  assert.equal(res.ok, false);
  assert.equal(res.code, 'EBUSY');
  assert.equal(res.rolledBack, true);
  assert.deepEqual(res.rolledBackSessionIds, [s1.sessionId]);
  assert.deepEqual(res.deletedIds, []);
  assert.ok(res.txId);
  assert.equal(fs.existsSync(res.backupDir), true, '失败回滚后不得删除已校验备份目录');

  assert.equal(fs.existsSync(s1.sessionDir), true);
  assert.equal(fs.existsSync(s2.sessionDir), true);
  for (const seeded of [s1, s2]) {
    const scan = scanDirectoryManifestSync(seeded.sessionDir);
    assert.deepEqual(
      scan.files.map((f) => ({ relPath: f.relPath, size: f.size, sha256: f.sha256 })),
      seeded.initialManifest.files.map((f) => ({ relPath: f.relPath, size: f.size, sha256: f.sha256 }))
    );
  }

  const stateAfter = getSessionBatchState(sandbox.opts);
  assert.deepEqual(stateAfter.userTags[s1.sessionId], stateBefore.userTags[s1.sessionId]);
  assert.deepEqual(stateAfter.userTags[s2.sessionId], stateBefore.userTags[s2.sessionId]);
  assert.equal(stateAfter.transactions.some((tx) => tx.txId === res.txId), false);
});

test('R3-05: 批量删除中途失败且自动回滚也失败时持久化部分事务，支持 undoBatchTransaction 恢复已删会话', (t) => {
  const sandbox = createSandbox(t, 'acv-r305-del-partial-tx-');
  const s1 = seedSession(sandbox, 'd3000003-3333-4333-8333-333333333333', '部分事务恢复 1', sandbox.project1Dir);
  const s2 = seedSession(sandbox, 'd4000004-4444-4444-8444-444444444444', '部分事务恢复 2', sandbox.project1Dir);

  batchUpdateTags({ sessionIds: [s1.sessionId], mode: 'add', tags: ['#recover-s1'] }, sandbox.opts);
  batchUpdateTags({ sessionIds: [s2.sessionId], mode: 'add', tags: ['#intact-s2'] }, sandbox.opts);

  const ids = [s1.sessionId, s2.sessionId];
  const token = issueBatchConfirmToken({ action: 'delete', sessionIds: ids });

  const doubleFailFs = Object.create(fs);
  doubleFailFs.rmSync = (target, opts) => {
    if (path.resolve(target) === path.resolve(s2.sessionDir)) {
      const err = new Error(`EBUSY: resource busy or locked, rmdir '${target}'`);
      err.code = 'EBUSY';
      throw err;
    }
    return fs.rmSync(target, opts);
  };

  const res = batchDeleteSessionsWithBackup({
    sessionIds: ids,
    confirmed: true,
    confirmToken: token
  }, {
    ...sandbox.opts,
    fs: doubleFailFs,
    faultHook(ctx) {
      if (ctx.phase === 'before_rollback_session' && ctx.sessionId === s1.sessionId) {
        const rbErr = new Error('Simulated EACCES during s1 rollback');
        rbErr.code = 'EACCES';
        throw rbErr;
      }
    }
  });

  assert.equal(res.ok, false);
  assert.equal(res.code, 'EBUSY');
  assert.equal(res.rolledBack, false);
  assert.equal(res.partialTransactionPersisted, true);
  assert.deepEqual(res.stillDeletedIds, [s1.sessionId]);
  assert.equal(res.rollbackErrors.length, 1);
  assert.equal(res.rollbackErrors[0].sessionId, s1.sessionId);
  assert.ok(res.txId);
  assert.equal(fs.existsSync(res.backupDir), true);
  assert.equal(fs.existsSync(s1.sessionDir), false);
  assert.equal(fs.existsSync(s2.sessionDir), true);

  const stateAfterFail = getSessionBatchState(sandbox.opts);
  const partialTx = stateAfterFail.transactions.find((tx) => tx.txId === res.txId);
  assert.ok(partialTx, 'batchMeta.transactions 必须包含可撤销的部分事务记录');
  assert.deepEqual(partialTx.sessionIds, [s1.sessionId]);
  assert.equal(partialTx.undoneAt, null);
  assert.equal(stateAfterFail.userTags[s1.sessionId], undefined);
  assert.deepEqual(stateAfterFail.userTags[s2.sessionId], ['intact-s2']);

  const undoRes = undoBatchTransaction(res.txId, sandbox.opts);
  assert.equal(undoRes.ok, true);
  assert.equal(fs.existsSync(s1.sessionDir), true);
  assert.equal(fs.existsSync(s2.sessionDir), true);

  const restoredScan = scanDirectoryManifestSync(s1.sessionDir);
  assert.deepEqual(
    restoredScan.files.map((f) => ({ relPath: f.relPath, size: f.size, sha256: f.sha256 })),
    s1.initialManifest.files.map((f) => ({ relPath: f.relPath, size: f.size, sha256: f.sha256 }))
  );

  const stateAfterUndo = getSessionBatchState(sandbox.opts);
  assert.deepEqual(stateAfterUndo.userTags[s1.sessionId], ['recover-s1']);
  assert.deepEqual(stateAfterUndo.userTags[s2.sessionId], ['intact-s2']);
});

test('R3-05: 批量删除中途在会话2已部分删除 artifact.md 后抛出 EBUSY 时必须校验并恢复在途会话', (t) => {
  const sandbox = createSandbox(t, 'acv-r305-del-partial-rm-');
  const s1 = seedSession(sandbox, 'd5000005-5555-4555-8555-555555555555', '在途部分删除回滚 1', sandbox.project1Dir);
  const s2 = seedSession(sandbox, 'd6000006-6666-4666-8666-666666666666', '在途部分删除回滚 2', sandbox.project1Dir);

  batchUpdateTags({ sessionIds: [s1.sessionId], mode: 'add', tags: ['#keep-partial-s1'] }, sandbox.opts);
  batchUpdateTags({ sessionIds: [s2.sessionId], mode: 'add', tags: ['#keep-partial-s2'] }, sandbox.opts);
  const stateBefore = getSessionBatchState(sandbox.opts);

  const ids = [s1.sessionId, s2.sessionId];
  const token = issueBatchConfirmToken({ action: 'delete', sessionIds: ids });

  const partialRmFs = Object.create(fs);
  partialRmFs.rmSync = (target, opts) => {
    if (path.resolve(target) === path.resolve(s2.sessionDir)) {
      const artifactPath = path.join(s2.sessionDir, 'artifact.md');
      if (fs.existsSync(artifactPath)) {
        fs.unlinkSync(artifactPath);
      }
      const err = new Error(`EBUSY: resource busy or locked, rmdir '${target}'`);
      err.code = 'EBUSY';
      throw err;
    }
    return fs.rmSync(target, opts);
  };

  const res = batchDeleteSessionsWithBackup({
    sessionIds: ids,
    confirmed: true,
    confirmToken: token
  }, {
    ...sandbox.opts,
    fs: partialRmFs
  });

  assert.equal(res.ok, false);
  assert.equal(res.code, 'EBUSY');
  assert.equal(res.rolledBack, true);
  assert.deepEqual(res.rolledBackSessionIds, [s1.sessionId, s2.sessionId]);
  assert.deepEqual(res.deletedIds, []);
  assert.equal(fs.existsSync(path.join(s2.sessionDir, 'artifact.md')), true, '会话 2 被部分删除的 artifact.md 必须已恢复');

  for (const seeded of [s1, s2]) {
    const scan = scanDirectoryManifestSync(seeded.sessionDir);
    assert.deepEqual(
      scan.files.map((f) => ({ relPath: f.relPath, size: f.size, sha256: f.sha256 })),
      seeded.initialManifest.files.map((f) => ({ relPath: f.relPath, size: f.size, sha256: f.sha256 }))
    );
  }

  const stateAfter = getSessionBatchState(sandbox.opts);
  assert.deepEqual(stateAfter.userTags[s1.sessionId], stateBefore.userTags[s1.sessionId]);
  assert.deepEqual(stateAfter.userTags[s2.sessionId], stateBefore.userTags[s2.sessionId]);
  assert.equal(stateAfter.transactions.some((tx) => tx.txId === res.txId), false);
});

test('R3-05: 部分回滚失败后执行 undoBatchTransaction 仅恢复受损会话，不覆盖未受影响会话新增文件与元数据', (t) => {
  const sandbox = createSandbox(t, 'acv-r305-del-scoped-undo-');
  const s1 = seedSession(sandbox, 'd7000007-7777-4777-8777-777777777777', '定向撤销 1', sandbox.project1Dir);
  const s2 = seedSession(sandbox, 'd8000008-8888-4888-8888-888888888888', '定向撤销 2', sandbox.project1Dir);

  batchUpdateTags({ sessionIds: [s1.sessionId], mode: 'add', tags: ['#orig-s1'] }, sandbox.opts);
  batchUpdateTags({ sessionIds: [s2.sessionId], mode: 'add', tags: ['#orig-s2'] }, sandbox.opts);

  const ids = [s1.sessionId, s2.sessionId];
  const token = issueBatchConfirmToken({ action: 'delete', sessionIds: ids });

  const failFs = Object.create(fs);
  failFs.rmSync = (target, opts) => {
    if (path.resolve(target) === path.resolve(s2.sessionDir)) {
      const err = new Error(`EBUSY: resource busy or locked, rmdir '${target}'`);
      err.code = 'EBUSY';
      throw err;
    }
    return fs.rmSync(target, opts);
  };

  const res = batchDeleteSessionsWithBackup({
    sessionIds: ids,
    confirmed: true,
    confirmToken: token
  }, {
    ...sandbox.opts,
    fs: failFs,
    faultHook(ctx) {
      if (ctx.phase === 'before_rollback_session' && ctx.sessionId === s1.sessionId) {
        const rbErr = new Error('Simulated EACCES during s1 rollback');
        rbErr.code = 'EACCES';
        throw rbErr;
      }
    }
  });

  assert.equal(res.ok, false);
  assert.equal(res.rolledBack, false);
  assert.equal(res.partialTransactionPersisted, true);
  assert.deepEqual(res.stillDeletedIds, [s1.sessionId]);

  const addedFilePath = path.join(s2.sessionDir, 'added-after-error.md');
  fs.writeFileSync(addedFilePath, '# Created after partial delete error\n', 'utf8');
  batchUpdateTags({ sessionIds: [s2.sessionId], mode: 'add', tags: ['#post-error-s2'] }, sandbox.opts);
  batchSetPinned({ sessionIds: [s2.sessionId], pinned: true }, sandbox.opts);

  const undoRes = undoBatchTransaction(res.txId, sandbox.opts);
  assert.equal(undoRes.ok, true);
  assert.deepEqual(undoRes.restoredIds, [s1.sessionId]);
  assert.equal(undoRes.count, 1);

  const s1RestoredScan = scanDirectoryManifestSync(s1.sessionDir);
  assert.deepEqual(
    s1RestoredScan.files.map((f) => ({ relPath: f.relPath, size: f.size, sha256: f.sha256 })),
    s1.initialManifest.files.map((f) => ({ relPath: f.relPath, size: f.size, sha256: f.sha256 }))
  );

  assert.equal(fs.existsSync(addedFilePath), true, '未受影响会话新增的 added-after-error.md 不得被撤销删除');
  assert.equal(fs.readFileSync(addedFilePath, 'utf8'), '# Created after partial delete error\n');

  const stateAfterUndo = getSessionBatchState(sandbox.opts);
  assert.deepEqual(stateAfterUndo.userTags[s1.sessionId], ['orig-s1']);
  assert.deepEqual(stateAfterUndo.userTags[s2.sessionId], ['orig-s2', 'post-error-s2']);
  assert.equal(stateAfterUndo.sessions[s2.sessionId]?.pinned, true);
});

test('R3-05: 在途会话部分删除且自动回滚失败时持久化部分事务并仅恢复受损的在途会话', (t) => {
  const sandbox = createSandbox(t, 'acv-r305-del-partial-inprog-undo-');
  const s1 = seedSession(sandbox, 'd9000009-9999-4999-8999-999999999999', '在途回滚失败 1', sandbox.project1Dir);
  const s2 = seedSession(sandbox, 'da00000a-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '在途回滚失败 2', sandbox.project1Dir);

  batchUpdateTags({ sessionIds: [s1.sessionId], mode: 'add', tags: ['#s1-tag'] }, sandbox.opts);
  batchUpdateTags({ sessionIds: [s2.sessionId], mode: 'add', tags: ['#s2-tag'] }, sandbox.opts);

  const ids = [s1.sessionId, s2.sessionId];
  const token = issueBatchConfirmToken({ action: 'delete', sessionIds: ids });

  const partialRmFs = Object.create(fs);
  partialRmFs.rmSync = (target, opts) => {
    if (path.resolve(target) === path.resolve(s2.sessionDir)) {
      const artifactPath = path.join(s2.sessionDir, 'artifact.md');
      if (fs.existsSync(artifactPath)) {
        fs.unlinkSync(artifactPath);
      }
      const err = new Error(`EBUSY: resource busy or locked, rmdir '${target}'`);
      err.code = 'EBUSY';
      throw err;
    }
    return fs.rmSync(target, opts);
  };

  const res = batchDeleteSessionsWithBackup({
    sessionIds: ids,
    confirmed: true,
    confirmToken: token
  }, {
    ...sandbox.opts,
    fs: partialRmFs,
    faultHook(ctx) {
      if (ctx.phase === 'before_rollback_session' && ctx.sessionId === s2.sessionId) {
        const rbErr = new Error('Simulated EBUSY during s2 rollback');
        rbErr.code = 'EBUSY';
        throw rbErr;
      }
    }
  });

  assert.equal(res.ok, false);
  assert.equal(res.rolledBack, false);
  assert.equal(res.partialTransactionPersisted, true);
  assert.deepEqual(res.rolledBackSessionIds, [s1.sessionId]);
  assert.deepEqual(res.stillDeletedIds, [s2.sessionId]);
  assert.equal(fs.existsSync(path.join(s2.sessionDir, 'artifact.md')), false);

  const s1NewFile = path.join(s1.sessionDir, 'added-after-error.md');
  fs.writeFileSync(s1NewFile, '# Added to already-rolled-back s1\n', 'utf8');
  batchUpdateTags({ sessionIds: [s1.sessionId], mode: 'add', tags: ['#s1-after'] }, sandbox.opts);

  const undoRes = undoBatchTransaction(res.txId, sandbox.opts);
  assert.equal(undoRes.ok, true);
  assert.deepEqual(undoRes.restoredIds, [s2.sessionId]);

  const s2RestoredScan = scanDirectoryManifestSync(s2.sessionDir);
  assert.deepEqual(
    s2RestoredScan.files.map((f) => ({ relPath: f.relPath, size: f.size, sha256: f.sha256 })),
    s2.initialManifest.files.map((f) => ({ relPath: f.relPath, size: f.size, sha256: f.sha256 }))
  );
  assert.equal(fs.existsSync(s1NewFile), true, '已成功自动回滚的会话 1 新增文件不得被撤销覆盖');

  const stateAfterUndo = getSessionBatchState(sandbox.opts);
  assert.deepEqual(stateAfterUndo.userTags[s1.sessionId], ['s1-tag', 's1-after']);
  assert.deepEqual(stateAfterUndo.userTags[s2.sessionId], ['s2-tag']);
});
