'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = fs.promises;
const os = require('node:os');
const path = require('node:path');

process.env.AG_METER_TEST_MODE = '1';

const storageStats = require('../lib/meter-session-storage-stats.js');

function sha256Hex(bufOrStr) {
  return crypto.createHash('sha256').update(bufOrStr).digest('hex');
}

async function createIsolatedTempRoot(t, prefix = 'acv-w21-pro1-storage-') {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), prefix));
  t.after(async () => {
    await fsp.rm(dir, { recursive: true, force: true });
  });
  return dir;
}

async function writeAgedFile(absPath, sizeOrContent, mtimeMs, fillByte = null) {
  await fsp.mkdir(path.dirname(absPath), { recursive: true });
  let buf;
  if (typeof sizeOrContent === 'number') {
    buf = fillByte !== null ? Buffer.alloc(sizeOrContent, fillByte) : crypto.randomBytes(sizeOrContent);
  } else if (Buffer.isBuffer(sizeOrContent)) {
    buf = sizeOrContent;
  } else {
    buf = Buffer.from(String(sizeOrContent), 'utf8');
  }
  await fsp.writeFile(absPath, buf);
  if (Number.isFinite(mtimeMs)) {
    const dt = new Date(mtimeMs);
    await fsp.utimes(absPath, dt, dt);
  }
  return { size: buf.length, sha256: sha256Hex(buf) };
}

async function appendPreservingParentMtime(filePath, extraBytes, fillChar = 'A') {
  const parentDir = path.dirname(filePath);
  const parentBefore = await fsp.stat(parentDir);
  await fsp.appendFile(filePath, Buffer.alloc(extraBytes, fillChar));
  await fsp.utimes(parentDir, parentBefore.atime, parentBefore.mtime);
}

test('R21-01A: 跨桌面与CLI目录同会话合并保留次目录清理候选并支持精确软删与原路还原', async (t) => {
  const tmpRoot = await createIsolatedTempRoot(t, 'r21-01a-');
  const desktopDir = path.join(tmpRoot, 'antigravity');
  const cliDir = path.join(tmpRoot, 'antigravity-cli');
  const stateDir = path.join(tmpRoot, 'state');
  const nowMs = Date.UTC(2026, 11, 25, 8, 0, 0);
  const expiredMtime = nowMs - 8 * 24 * 60 * 60 * 1000;

  const cid = 'conv-dual-dir-primary-meta-only';
  const desktopSessionDir = path.join(desktopDir, 'brain', cid);
  const cliSessionDir = path.join(cliDir, 'brain', cid);

  const metaPath = path.join(desktopSessionDir, 'metadata.json');
  const trPath = path.join(desktopSessionDir, '.system_generated', 'logs', 'transcript.jsonl');
  const metaInfo = await writeAgedFile(metaPath, JSON.stringify({ title: '跨端联合会话' }), expiredMtime);
  const trInfo = await writeAgedFile(trPath, '{"turn":1,"text":"keep-me"}\n', expiredMtime);

  const cliStepPath = path.join(cliSessionDir, '.system_generated', 'steps', '101', 'output.txt');
  const cliTaskPath = path.join(cliSessionDir, '.system_generated', 'tasks', 'bg-build.log');
  const cliScratchPath = path.join(cliSessionDir, 'scratch', 'plan.tmp');

  const cliStepInfo = await writeAgedFile(cliStepPath, 128 * 1024, expiredMtime, 0x11);
  const cliTaskInfo = await writeAgedFile(cliTaskPath, 48 * 1024, expiredMtime, 0x22);
  const cliScratchInfo = await writeAgedFile(cliScratchPath, 12 * 1024, expiredMtime, 0x33);

  const expectedReclaim = cliStepInfo.size + cliTaskInfo.size + cliScratchInfo.size;
  const expectedTotal = metaInfo.size + trInfo.size + expectedReclaim;

  const scanner = storageStats.createSessionStorageScanner({
    appDataDirs: [desktopDir, cliDir],
    stateDir,
    persistThrottleMs: 0
  });

  const allScan = await scanner.scanAllSessionsStorage({ nowMs, minAgeDays: 3 });
  assert.equal(allScan.ok, true);
  assert.equal(allScan.sessions.length, 1);

  const mergedSess = allScan.sessionById[cid];
  assert.ok(mergedSess);
  assert.equal(mergedSess.title, '跨端联合会话');
  assert.equal(mergedSess.totalBytes, expectedTotal);
  assert.equal(mergedSess.reclaimableBytes, expectedReclaim);
  assert.equal(mergedSess.reclaimableFileCount, 3);
  assert.equal(mergedSess.reclaimCandidates.length, 3);
  assert.equal(allScan.totals.reclaimableBytes, expectedReclaim);
  for (const cand of mergedSess.reclaimCandidates) {
    assert.equal(path.resolve(cand.sessionDir), path.resolve(cliSessionDir));
    assert.equal(path.resolve(cand.appDataDir), path.resolve(cliDir));
  }

  const singleScan = await scanner.scanSessionStorage(cid, { nowMs, minAgeDays: 3 });
  assert.equal(singleScan.ok, true);
  assert.equal(singleScan.session.totalBytes, expectedTotal);
  assert.equal(singleScan.session.reclaimableBytes, expectedReclaim);
  assert.equal(singleScan.session.reclaimCandidates.length, 3);

  const reclaimRes = await scanner.reclaimSessionTempStorage({
    confirmed: true,
    nowMs,
    minAgeDays: 3,
    conversationIds: [cid]
  });

  assert.equal(reclaimRes.ok, true);
  assert.ok(reclaimRes.txId && storageStats.isValidTxId(reclaimRes.txId));
  assert.equal(reclaimRes.deletedFileCount, 3);
  assert.equal(reclaimRes.reclaimedBytes, expectedReclaim);
  assert.equal(fs.existsSync(cliStepPath), false);
  assert.equal(fs.existsSync(cliTaskPath), false);
  assert.equal(fs.existsSync(cliScratchPath), false);
  assert.equal(sha256Hex(await fsp.readFile(metaPath)), metaInfo.sha256);
  assert.equal(sha256Hex(await fsp.readFile(trPath)), trInfo.sha256);

  const manifest = JSON.parse(await fsp.readFile(reclaimRes.vaultManifestPath, 'utf8'));
  assert.equal(manifest.entries.length, 3);
  for (const entry of manifest.entries) {
    assert.equal(path.resolve(entry.sessionDir), path.resolve(cliSessionDir));
    assert.equal(path.resolve(entry.appDataDir), path.resolve(cliDir));
  }

  const afterClean = await scanner.scanAllSessionsStorage({ nowMs, minAgeDays: 3 });
  assert.equal(afterClean.sessionById[cid].reclaimableBytes, 0);
  assert.equal(afterClean.sessionById[cid].totalBytes, metaInfo.size + trInfo.size);

  const restoreRes = await scanner.restoreReclaimedStorage(reclaimRes.txId);
  assert.equal(restoreRes.ok, true);
  assert.equal(restoreRes.restoredFileCount, 3);
  assert.equal(restoreRes.restoredBytes, expectedReclaim);

  assert.equal(sha256Hex(await fsp.readFile(cliStepPath)), cliStepInfo.sha256);
  assert.equal(sha256Hex(await fsp.readFile(cliTaskPath)), cliTaskInfo.sha256);
  assert.equal(sha256Hex(await fsp.readFile(cliScratchPath)), cliScratchInfo.sha256);
  assert.equal(fs.existsSync(path.join(desktopSessionDir, '.system_generated', 'steps', '101', 'output.txt')), false);

  const afterRestore = await scanner.scanSessionStorage(cid, { nowMs, minAgeDays: 3 });
  assert.equal(afterRestore.session.totalBytes, expectedTotal);
  assert.equal(afterRestore.session.reclaimableBytes, expectedReclaim);
});

test('R21-01B: 双目录同名相对路径候选各自独立绑定源目录、自动去重重复目录并100%跨目录无损还原', async (t) => {
  const tmpRoot = await createIsolatedTempRoot(t, 'r21-01b-');
  const desktopDir = path.join(tmpRoot, 'antigravity');
  const cliDir = path.join(tmpRoot, 'antigravity-cli');
  const stateDir = path.join(tmpRoot, 'state');
  const nowMs = Date.UTC(2026, 11, 25, 9, 0, 0);
  const expiredMtime = nowMs - 9 * 24 * 60 * 60 * 1000;

  const cid = 'conv-dual-same-relpath';
  const deskSameRel = path.join(desktopDir, 'brain', cid, '.system_generated', 'steps', '7', 'output.txt');
  const cliSameRel = path.join(cliDir, 'brain', cid, '.system_generated', 'steps', '7', 'output.txt');
  const deskScratch = path.join(desktopDir, 'brain', cid, 'scratch', 'desk-only.tmp');
  const cliTmp = path.join(cliDir, 'brain', cid, '.system_generated', 'tmp', 'cli-stream.bin');

  const deskSameInfo = await writeAgedFile(deskSameRel, 32 * 1024, expiredMtime, 0x41);
  const cliSameInfo = await writeAgedFile(cliSameRel, 64 * 1024, expiredMtime, 0x42);
  const deskScratchInfo = await writeAgedFile(deskScratch, 6 * 1024, expiredMtime, 0x43);
  const cliTmpInfo = await writeAgedFile(cliTmp, 24 * 1024, expiredMtime, 0x44);

  const expectedReclaim = deskSameInfo.size + cliSameInfo.size + deskScratchInfo.size + cliTmpInfo.size;

  const appDataDirsInput = process.platform === 'win32'
    ? [desktopDir, cliDir, desktopDir.toUpperCase()]
    : [desktopDir, cliDir, desktopDir];

  const scanner = storageStats.createSessionStorageScanner({
    appDataDirs: appDataDirsInput,
    stateDir,
    persistThrottleMs: 0
  });

  const scanRes = await scanner.scanAllSessionsStorage({ nowMs, minAgeDays: 3 });
  assert.equal(scanRes.ok, true);
  assert.equal(scanRes.sessions.length, 1);

  const sess = scanRes.sessionById[cid];
  assert.equal(sess.reclaimCandidates.length, 4);
  assert.equal(sess.reclaimableFileCount, 4);
  assert.equal(sess.reclaimableBytes, expectedReclaim);
  assert.equal(sess.sourceSessionDirs.length, 2);

  const reclaimRes = await scanner.reclaimSessionTempStorage({
    confirmed: true,
    nowMs,
    minAgeDays: 3,
    conversationIds: [cid]
  });
  assert.equal(reclaimRes.ok, true);
  assert.equal(reclaimRes.deletedFileCount, 4);
  assert.equal(reclaimRes.reclaimedBytes, expectedReclaim);
  assert.equal(fs.existsSync(deskSameRel), false);
  assert.equal(fs.existsSync(cliSameRel), false);
  assert.equal(fs.existsSync(deskScratch), false);
  assert.equal(fs.existsSync(cliTmp), false);

  const manifest = JSON.parse(await fsp.readFile(reclaimRes.vaultManifestPath, 'utf8'));
  const sessionDirsInManifest = new Set(manifest.entries.map((e) => path.resolve(e.sessionDir)));
  assert.equal(sessionDirsInManifest.size, 2);
  assert.ok(sessionDirsInManifest.has(path.resolve(desktopDir, 'brain', cid)));
  assert.ok(sessionDirsInManifest.has(path.resolve(cliDir, 'brain', cid)));

  const restoreRes = await scanner.restoreReclaimedStorage(reclaimRes.txId);
  assert.equal(restoreRes.ok, true);
  assert.equal(restoreRes.restoredFileCount, 4);
  assert.equal(restoreRes.restoredBytes, expectedReclaim);
  assert.equal(restoreRes.restoredSessionDirs.length, 2);

  assert.equal(sha256Hex(await fsp.readFile(deskSameRel)), deskSameInfo.sha256);
  assert.equal(sha256Hex(await fsp.readFile(cliSameRel)), cliSameInfo.sha256);
  assert.equal(sha256Hex(await fsp.readFile(deskScratch)), deskScratchInfo.sha256);
  assert.equal(sha256Hex(await fsp.readFile(cliTmp)), cliTmpInfo.sha256);
  assert.notEqual(deskSameInfo.sha256, cliSameInfo.sha256);
});

test('R21-02A: 目录mtime不变时追加写steps/tasks/tmp/cache/scratch与活跃会话文件实时刷新体积且无改动保持零readdir', async (t) => {
  const tmpRoot = await createIsolatedTempRoot(t, 'r21-02a-');
  const appDataDir = path.join(tmpRoot, 'appdata');
  const stateDir = path.join(tmpRoot, 'state');
  const nowMs = Date.UTC(2026, 11, 25, 10, 0, 0);
  const coldMtime = nowMs - 7 * 24 * 60 * 60 * 1000;
  const recentMtime = nowMs - 2 * 60 * 60 * 1000;

  const coldCid = 'conv-cold-append-logs';
  const siblingColdCid = 'conv-cold-untouched';
  const activeCid = 'conv-active-append';

  const stepFile = path.join(appDataDir, 'brain', coldCid, '.system_generated', 'steps', '22', 'output.txt');
  const taskFile = path.join(appDataDir, 'brain', coldCid, '.system_generated', 'tasks', 'worker.log');
  const tmpFile = path.join(appDataDir, 'brain', coldCid, '.system_generated', 'tmp', 'stream.bin');
  const cacheFile = path.join(appDataDir, 'brain', coldCid, '.system_generated', 'cache', 'blob.dat');
  const scratchFile = path.join(appDataDir, 'brain', coldCid, 'scratch', 'buf.tmp');

  await writeAgedFile(stepFile, 20000, coldMtime, 0x61);
  await writeAgedFile(taskFile, 18000, coldMtime, 0x62);
  await writeAgedFile(tmpFile, 19000, coldMtime, 0x63);
  await writeAgedFile(cacheFile, 21000, coldMtime, 0x64);
  await writeAgedFile(scratchFile, 4000, coldMtime, 0x65);

  await writeAgedFile(path.join(appDataDir, 'brain', siblingColdCid, 'notes.md'), 3000, coldMtime, 0x66);
  await writeAgedFile(path.join(appDataDir, 'brain', siblingColdCid, '.system_generated', 'steps', '1', 'output.txt'), 17000, coldMtime, 0x67);

  const activeNoteFile = path.join(appDataDir, 'brain', activeCid, 'notes.md');
  const activeStepFile = path.join(appDataDir, 'brain', activeCid, '.system_generated', 'steps', '3', 'output.txt');
  await writeAgedFile(activeNoteFile, 2500, recentMtime, 0x68);
  await writeAgedFile(activeStepFile, 16500, recentMtime, 0x69);

  const scanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir,
    persistThrottleMs: 0
  });

  const first = await scanner.scanAllSessionsStorage({ nowMs, persistNow: true });
  assert.equal(first.ok, true);
  assert.equal(first.sessionById[coldCid].totalBytes, 82000);
  assert.equal(first.sessionById[activeCid].totalBytes, 19000);

  const second = await scanner.scanAllSessionsStorage({ nowMs });
  assert.equal(second.metrics.readdirCount, 0);
  assert.equal(second.sessionById[coldCid].fromCache, true);
  assert.equal(second.sessionById[siblingColdCid].fromCache, true);
  assert.equal(second.sessionById[activeCid].fromCache, true);

  await appendPreservingParentMtime(stepFile, 10240, 'S');
  await appendPreservingParentMtime(taskFile, 4096, 'T');
  await appendPreservingParentMtime(tmpFile, 8192, 'M');
  await appendPreservingParentMtime(cacheFile, 2048, 'C');
  await appendPreservingParentMtime(scratchFile, 1024, 'R');
  await appendPreservingParentMtime(activeNoteFile, 5120, 'N');

  const expectedColdDelta = 10240 + 4096 + 8192 + 2048 + 1024;
  const third = await scanner.scanAllSessionsStorage({ nowMs });
  assert.equal(third.sessionById[coldCid].totalBytes, 82000 + expectedColdDelta);
  assert.equal(third.sessionById[coldCid].tempSystemBytes, 82000 + expectedColdDelta);
  assert.equal(third.sessionById[coldCid].fromCache, false);
  assert.equal(third.sessionById[activeCid].totalBytes, 19000 + 5120);
  assert.equal(third.sessionById[activeCid].artifactOtherBytes, 2500 + 5120);
  assert.equal(third.sessionById[siblingColdCid].fromCache, true);

  const fourth = await scanner.scanAllSessionsStorage({ nowMs });
  assert.equal(fourth.metrics.readdirCount, 0);
  assert.equal(fourth.sessionById[coldCid].fromCache, true);
  assert.equal(fourth.sessionById[activeCid].fromCache, true);
  assert.equal(fourth.sessionById[coldCid].totalBytes, 82000 + expectedColdDelta);
  assert.equal(fourth.sessionById[activeCid].totalBytes, 19000 + 5120);
});

test('R21-02B: 清理收尾补齐tasks/tmp/cache空子树裁剪、保留非空父目录与受保护日志并支持完整还原', async (t) => {
  const tmpRoot = await createIsolatedTempRoot(t, 'r21-02b-');
  const appDataDir = path.join(tmpRoot, 'appdata');
  const stateDir = path.join(tmpRoot, 'state');
  const nowMs = Date.UTC(2026, 11, 25, 11, 0, 0);
  const expiredMtime = nowMs - 10 * 24 * 60 * 60 * 1000;
  const recentMtime = nowMs - 1 * 60 * 60 * 1000;

  const cidFull = 'conv-prune-empty-trees';
  const brainFull = path.join(appDataDir, 'brain', cidFull);
  const trFile = path.join(brainFull, '.system_generated', 'logs', 'transcript.jsonl');
  const taskNested = path.join(brainFull, '.system_generated', 'tasks', 'job-a', 'sub', 'worker.log');
  const tmpNested = path.join(brainFull, '.system_generated', 'tmp', 'pipe', 'deep', 'chunk.bin');
  const cacheNested = path.join(brainFull, '.system_generated', 'cache', 'v1', 'shard', 'entry.dat');
  const stepNested = path.join(brainFull, '.system_generated', 'steps', '33', 'sub', 'output.txt');
  const scratchNested = path.join(brainFull, 'scratch', 'nest', 'draft.tmp');

  const trMeta = await writeAgedFile(trFile, '{"turn":1}\n', expiredMtime);
  const taskMeta = await writeAgedFile(taskNested, 24 * 1024, expiredMtime, 0x71);
  const tmpMeta = await writeAgedFile(tmpNested, 24 * 1024, expiredMtime, 0x72);
  const cacheMeta = await writeAgedFile(cacheNested, 24 * 1024, expiredMtime, 0x73);
  const stepMeta = await writeAgedFile(stepNested, 24 * 1024, expiredMtime, 0x74);
  const scratchMeta = await writeAgedFile(scratchNested, 4 * 1024, expiredMtime, 0x75);

  const cidPartial = 'conv-prune-partial-tasks';
  const brainPartial = path.join(appDataDir, 'brain', cidPartial);
  const oldNestedTask = path.join(brainPartial, '.system_generated', 'tasks', 'old-job', 'run.log');
  const keepRecentTask = path.join(brainPartial, '.system_generated', 'tasks', 'keep-recent.log');
  await writeAgedFile(oldNestedTask, 20 * 1024, expiredMtime, 0x76);
  const keepRecentMeta = await writeAgedFile(keepRecentTask, 20 * 1024, recentMtime, 0x77);

  const scanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir,
    persistThrottleMs: 0
  });

  const reclaimRes = await scanner.reclaimSessionTempStorage({
    confirmed: true,
    nowMs,
    minAgeDays: 3,
    conversationIds: [cidFull, cidPartial]
  });

  assert.equal(reclaimRes.ok, true);
  assert.equal(reclaimRes.deletedFileCount, 6);

  assert.equal(fs.existsSync(path.join(brainFull, '.system_generated', 'tasks')), false);
  assert.equal(fs.existsSync(path.join(brainFull, '.system_generated', 'tmp')), false);
  assert.equal(fs.existsSync(path.join(brainFull, '.system_generated', 'cache')), false);
  assert.equal(fs.existsSync(path.join(brainFull, '.system_generated', 'steps', '33')), false);
  assert.equal(fs.existsSync(path.join(brainFull, 'scratch')), false);

  assert.equal(fs.existsSync(path.join(brainFull, '.system_generated')), true);
  assert.equal(fs.existsSync(path.join(brainFull, '.system_generated', 'logs')), true);
  assert.equal(sha256Hex(await fsp.readFile(trFile)), trMeta.sha256);

  assert.equal(fs.existsSync(path.join(brainPartial, '.system_generated', 'tasks', 'old-job')), false);
  assert.equal(fs.existsSync(path.join(brainPartial, '.system_generated', 'tasks')), true);
  assert.equal(sha256Hex(await fsp.readFile(keepRecentTask)), keepRecentMeta.sha256);

  const restoreRes = await scanner.restoreReclaimedStorage(reclaimRes.txId);
  assert.equal(restoreRes.ok, true);
  assert.equal(restoreRes.restoredFileCount, 6);

  assert.equal(sha256Hex(await fsp.readFile(taskNested)), taskMeta.sha256);
  assert.equal(sha256Hex(await fsp.readFile(tmpNested)), tmpMeta.sha256);
  assert.equal(sha256Hex(await fsp.readFile(cacheNested)), cacheMeta.sha256);
  assert.equal(sha256Hex(await fsp.readFile(stepNested)), stepMeta.sha256);
  assert.equal(sha256Hex(await fsp.readFile(scratchNested)), scratchMeta.sha256);
  assert.equal(fs.existsSync(oldNestedTask), true);
});
