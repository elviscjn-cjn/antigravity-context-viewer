'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const storage = require('../lib/meter-storage');
const storageStats = require('../lib/meter-session-storage-stats');

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

async function createTempRoot(t, prefix) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), `acv-w15-pro1-${prefix}-`));
  t.after(async () => {
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => { });
  });
  return dir;
}

async function writeAgedFile(filePath, contentOrSize, mtimeMs, fillByte = 0x61) {
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  const buf = typeof contentOrSize === 'number'
    ? Buffer.alloc(contentOrSize, fillByte)
    : Buffer.from(contentOrSize, 'utf8');
  await fsp.writeFile(filePath, buf);
  const dt = new Date(mtimeMs);
  await fsp.utimes(filePath, dt, dt);
  return { size: buf.length, sha256: sha256Hex(buf), buf };
}

test('R15-01A: manageProjectMemory 统一归一化 CRLF 后读写与增改删均不误报 conflict', async (t) => {
  const root = await createTempRoot(t, 'proj-mem-crlf');
  const ruleFile = path.join(root, '.agents', 'rules', 'agy-project-memory.md');

  const enabled = storage.manageProjectMemory(root, { action: 'toggle', enabled: true });
  assert.equal(enabled.ok, true);
  assert.equal(enabled.enabled, true);

  const captured = storage.manageProjectMemory(root, {
    action: 'capture',
    turns: [{ at: Date.now() + 10, text: '记住：默认使用中文技术文档。' }]
  });
  assert.equal(captured.ok, true);
  assert.equal(captured.notes.length, 1);

  const convertToCrlf = () => {
    const lfText = fs.readFileSync(ruleFile, 'utf8').replace(/\r\n/g, '\n');
    fs.writeFileSync(ruleFile, lfText.replace(/\n/g, '\r\n'), 'utf8');
    assert.ok(fs.readFileSync(ruleFile, 'utf8').includes('\r\n'));
  };

  convertToCrlf();
  const readAfterCrlf = storage.manageProjectMemory(root, { action: 'read' });
  assert.equal(readAfterCrlf.ok, true);
  assert.equal(readAfterCrlf.notes.length, 1);
  assert.equal(readAfterCrlf.notes[0].text, '记住：默认使用中文技术文档。');

  convertToCrlf();
  const addedAfterCrlf = storage.manageProjectMemory(root, {
    action: 'add',
    text: '构建前统一执行核心存储回归测试。'
  });
  assert.equal(addedAfterCrlf.ok, true);
  assert.equal(addedAfterCrlf.notes.length, 2);

  convertToCrlf();
  const firstNote = addedAfterCrlf.notes[0];
  const editedAfterCrlf = storage.manageProjectMemory(root, {
    action: 'edit',
    id: firstNote.id,
    previous: firstNote.text,
    text: '默认使用简体中文技术文档。'
  });
  assert.equal(editedAfterCrlf.ok, true);
  assert.equal(editedAfterCrlf.notes[0].text, '默认使用简体中文技术文档。');

  convertToCrlf();
  const secondNote = editedAfterCrlf.notes[1];
  const deletedAfterCrlf = storage.manageProjectMemory(root, {
    action: 'delete',
    id: secondNote.id,
    previous: secondNote.text
  });
  assert.equal(deletedAfterCrlf.ok, true);
  assert.equal(deletedAfterCrlf.notes.length, 1);
  assert.equal(deletedAfterCrlf.notes[0].text, '默认使用简体中文技术文档。');
});

test('R15-01B: manageProjectMemory add 与 edit 折叠多行换行为单行空白并拒绝纯空白条目', async (t) => {
  const root = await createTempRoot(t, 'proj-mem-multiline');
  const ruleFile = path.join(root, '.agents', 'rules', 'agy-project-memory.md');

  storage.manageProjectMemory(root, { action: 'toggle', enabled: true });

  for (const blankText of ['', '   ', '\n\r\n\t  \n']) {
    const blankAdd = storage.manageProjectMemory(root, { action: 'add', text: blankText });
    assert.equal(blankAdd.ok, false);
    assert.equal(blankAdd.code, 'invalid');
  }

  const added = storage.manageProjectMemory(root, {
    action: 'add',
    text: '  第一行约定\r\n\r\n  第二行补充\n\t第三行收尾  '
  });
  assert.equal(added.ok, true);
  assert.equal(added.notes.length, 1);
  assert.equal(added.notes[0].text, '第一行约定 第二行补充 第三行收尾');

  const rawAfterAdd = fs.readFileSync(ruleFile, 'utf8');
  assert.ok(rawAfterAdd.includes('- 第一行约定 第二行补充 第三行收尾\n'));

  const note = added.notes[0];
  for (const blankText of ['', '   ', '\r\n  \t \n']) {
    const blankEdit = storage.manageProjectMemory(root, {
      action: 'edit',
      id: note.id,
      previous: note.text,
      text: blankText
    });
    assert.equal(blankEdit.ok, false);
    assert.equal(blankEdit.code, 'invalid');
  }

  const edited = storage.manageProjectMemory(root, {
    action: 'edit',
    id: note.id,
    previous: note.text,
    text: '修改后第一行\n第二行\r\n第三行'
  });
  assert.equal(edited.ok, true);
  assert.equal(edited.notes[0].text, '修改后第一行 第二行 第三行');

  const rawAfterEdit = fs.readFileSync(ruleFile, 'utf8');
  assert.ok(rawAfterEdit.includes('- 修改后第一行 第二行 第三行\n'));

  fs.writeFileSync(ruleFile, rawAfterEdit.replace(/\n/g, '\r\n'), 'utf8');
  const reread = storage.manageProjectMemory(root, { action: 'read' });
  assert.equal(reread.ok, true);
  assert.equal(reread.notes.length, 1);
  assert.equal(reread.notes[0].text, '修改后第一行 第二行 第三行');
});

test('R15-01C: cleanupStaleLedgerTempFiles 识别真实 resolved.lock 写锁并在 EPERM 超 6 小时硬上限后清理孤儿文件', async (t) => {
  const root = await createTempRoot(t, 'ledger-lock-eperm');
  const ledgerPath = path.join(root, 'pricing_ledger_v1.json');
  const realLockPath = `${path.resolve(ledgerPath)}.lock`;
  const nowMs = Date.UTC(2026, 11, 25, 12, 0, 0);

  fs.writeFileSync(ledgerPath, JSON.stringify({ version: '1.0.0', calls: {} }), 'utf8');
  const ledgerMtimeSec = (nowMs - 60 * 1000) / 1000;
  fs.utimesSync(ledgerPath, ledgerMtimeSec, ledgerMtimeSec);

  const recentEpermTmp = path.join(root, '.pricing_ledger_v1.json.4444.1795000000000.aaaa1111.tmp');
  const expiredEpermTmp = path.join(root, '.pricing_ledger_v1.json.4448.1795000000001.bbbb2222.tmp');
  const deadTmp = path.join(root, '.pricing_ledger_v1.json.4452.1795000000002.cccc3333.tmp');
  fs.writeFileSync(recentEpermTmp, 'eperm-under-6h', 'utf8');
  fs.writeFileSync(expiredEpermTmp, 'eperm-over-6h-orphan', 'utf8');
  fs.writeFileSync(deadTmp, 'dead-pid-orphan', 'utf8');

  const setMtime = (p, ageMs) => {
    const sec = (nowMs - ageMs) / 1000;
    fs.utimesSync(p, sec, sec);
  };
  setMtime(recentEpermTmp, 2 * 60 * 60 * 1000);
  setMtime(expiredEpermTmp, 7 * 60 * 60 * 1000);
  setMtime(deadTmp, 2 * 60 * 60 * 1000);

  const mockKill = (pid) => {
    if (pid === 4444 || pid === 4448) {
      const err = new Error('operation not permitted');
      err.code = 'EPERM';
      throw err;
    }
    if (pid === 4452) {
      const err = new Error('no such process');
      err.code = 'ESRCH';
      throw err;
    }
    return true;
  };

  let insideLockResult = null;
  storage.withFileLockSync(ledgerPath, () => {
    assert.equal(fs.existsSync(realLockPath), true);
    insideLockResult = storage.cleanupStaleLedgerTempFiles(root, {
      nowMs,
      processKill: mockKill
    });
  });

  assert.equal(insideLockResult.ok, true);
  assert.equal(insideLockResult.skippedReason, 'lock_active');
  assert.equal(insideLockResult.removed.length, 0);
  assert.equal(fs.existsSync(expiredEpermTmp), true);
  assert.equal(fs.existsSync(deadTmp), true);

  const unlockedRes = storage.cleanupStaleLedgerTempFiles(root, {
    nowMs,
    processKill: mockKill
  });
  assert.equal(unlockedRes.ok, true);
  assert.equal(unlockedRes.skippedReason, null);
  assert.equal(fs.existsSync(recentEpermTmp), true);
  assert.equal(fs.existsSync(expiredEpermTmp), false);
  assert.equal(fs.existsSync(deadTmp), false);
  assert.equal(unlockedRes.removed.length, 2);
  assert.ok(unlockedRes.kept.some((item) => item.name === path.basename(recentEpermTmp) && item.reason === 'process_eperm_within_cap'));

  const pluginRoot = await createTempRoot(t, 'plugin-tmp-eperm');
  const pluginRecentEperm = path.join(pluginRoot, '.token_history_snapshot_cache_v1.json.4444.1795000000010.dddd1111.tmp');
  const pluginExpiredEperm = path.join(pluginRoot, '.token_history_snapshot_cache_v1.json.4448.1795000000011.eeee2222.tmp');
  fs.writeFileSync(pluginRecentEperm, 'plugin-eperm-under-6h', 'utf8');
  fs.writeFileSync(pluginExpiredEperm, 'plugin-eperm-over-6h', 'utf8');
  setMtime(pluginRecentEperm, 3 * 60 * 60 * 1000);
  setMtime(pluginExpiredEperm, 6 * 60 * 60 * 1000 + 60 * 1000);

  const pluginRes = storage.cleanupStalePluginDataTempFiles(pluginRoot, {
    nowMs,
    processKill: mockKill
  });
  assert.equal(pluginRes.ok, true);
  assert.equal(fs.existsSync(pluginRecentEperm), true);
  assert.equal(fs.existsSync(pluginExpiredEperm), false);
  assert.equal(pluginRes.removed.length, 1);
  assert.equal(pluginRes.removed[0].reason, 'eperm_hard_age_cap');
});

test('R15-02A: reclaimSessionTempStorage 单飞互斥锁拦截并发争删并对 unlink ENOENT 幂等容错', async (t) => {
  const tmpRoot = await createTempRoot(t, 'reclaim-mutex-enoent');
  const appDataDir = path.join(tmpRoot, 'appdata');
  const stateDir = path.join(tmpRoot, 'state');
  const nowMs = Date.UTC(2026, 11, 25, 10, 0, 0);
  const expiredMtime = nowMs - 10 * 24 * 60 * 60 * 1000;

  const cid = 'conv-mutex-01';
  const fileA = path.join(appDataDir, 'brain', cid, 'scratch', 'a.log');
  const fileB = path.join(appDataDir, 'brain', cid, 'scratch', 'b.log');
  await writeAgedFile(fileA, 'payload-a-mutex', expiredMtime);
  await writeAgedFile(fileB, 'payload-b-mutex', expiredMtime);

  const delayedFs = {
    existsSync: fs.existsSync,
    promises: {
      ...fs.promises,
      readFile: async (p, ...rest) => {
        if (path.resolve(String(p)) === path.resolve(fileA)) {
          await new Promise((r) => setTimeout(r, 35));
        }
        return fs.promises.readFile(p, ...rest);
      }
    }
  };

  const scanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir,
    fs: delayedFs,
    persistThrottleMs: 0
  });

  const [res1, res2] = await Promise.all([
    scanner.reclaimSessionTempStorage({ confirmed: true, nowMs, conversationIds: [cid] }),
    scanner.reclaimSessionTempStorage({ confirmed: true, nowMs, conversationIds: [cid] })
  ]);

  const succeeded = [res1, res2].filter((r) => r.ok === true);
  const rejected = [res1, res2].filter((r) => r.ok === false);
  assert.equal(succeeded.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].errorCode, 'RECLAIM_IN_PROGRESS');
  assert.equal(succeeded[0].deletedFileCount, 2);

  const cid2 = 'conv-enoent-02';
  const enoentFile = path.join(appDataDir, 'brain', cid2, 'scratch', 'gone.log');
  const keptFile = path.join(appDataDir, 'brain', cid2, 'scratch', 'real.log');
  await writeAgedFile(enoentFile, 'disappears-before-unlink', expiredMtime);
  const keptMeta = await writeAgedFile(keptFile, 'still-present-file', expiredMtime);

  const enoentNorm = path.resolve(enoentFile).toLowerCase();
  const enoentFs = {
    existsSync: fs.existsSync,
    promises: {
      ...fs.promises,
      unlink: async (p) => {
        if (path.resolve(String(p)).toLowerCase() === enoentNorm) {
          const err = new Error('ENOENT: already gone');
          err.code = 'ENOENT';
          throw err;
        }
        return fs.promises.unlink(p);
      }
    }
  };

  const enoentScanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir,
    fs: enoentFs,
    persistThrottleMs: 0
  });

  const enoentRes = await enoentScanner.reclaimSessionTempStorage({
    confirmed: true,
    nowMs,
    conversationIds: [cid2]
  });
  assert.equal(enoentRes.ok, true);
  assert.equal(enoentRes.deletedFileCount, 1);
  assert.equal(enoentRes.reclaimedBytes, keptMeta.size);
  assert.equal(fs.existsSync(keptFile), false);

  const manifest = JSON.parse(await fsp.readFile(enoentRes.vaultManifestPath, 'utf8'));
  assert.equal(manifest.state, 'committed');
  assert.equal(manifest.entries.length, 1);
  assert.equal(manifest.entries[0].relPath, 'scratch/real.log');
  const blobs = await fsp.readdir(path.join(path.dirname(enoentRes.vaultManifestPath), 'blobs'));
  assert.equal(blobs.length, 1);

  const restoreEnoentRes = await enoentScanner.restoreReclaimedStorage(enoentRes.txId);
  assert.equal(restoreEnoentRes.ok, true);
  assert.equal(sha256Hex(await fsp.readFile(keptFile)), keptMeta.sha256);
});

test('R15-02B: 两阶段保险箱落盘先写 staging manifest，中途磁盘权限中断后仍可完整列举并无损还原且拦截软链接', async (t) => {
  const tmpRoot = await createTempRoot(t, 'reclaim-two-phase');
  const appDataDir = path.join(tmpRoot, 'appdata');
  const stateDir = path.join(tmpRoot, 'state');
  const nowMs = Date.UTC(2026, 11, 25, 11, 0, 0);
  const expiredMtime = nowMs - 10 * 24 * 60 * 60 * 1000;

  const cid = 'conv-two-phase-01';
  const file1 = path.join(appDataDir, 'brain', cid, 'scratch', '01-first.log');
  const file2 = path.join(appDataDir, 'brain', cid, 'scratch', '02-second.log');
  const file3 = path.join(appDataDir, 'brain', cid, 'scratch', '03-third.log');
  const meta1 = await writeAgedFile(file1, 'first-file-content-for-restore', expiredMtime);
  const meta2 = await writeAgedFile(file2, 'second-file-fails-with-eacces', expiredMtime);
  const meta3 = await writeAgedFile(file3, 'third-file-untouched', expiredMtime);

  const file1Norm = path.resolve(file1).toLowerCase();
  const file2Norm = path.resolve(file2).toLowerCase();
  const vaultRoot = storageStats.resolveVaultRootDir({ stateDir }, appDataDir);
  let stagingManifestExistedBeforeFirstUnlink = false;

  const partialFailFs = {
    existsSync: fs.existsSync,
    promises: {
      ...fs.promises,
      unlink: async (p) => {
        const norm = path.resolve(String(p)).toLowerCase();
        if (norm === file1Norm) {
          const txDirs = await fs.promises.readdir(vaultRoot);
          assert.equal(txDirs.length, 1);
          const mfPath = path.join(vaultRoot, txDirs[0], 'manifest.json');
          const mfRaw = JSON.parse(await fs.promises.readFile(mfPath, 'utf8'));
          if (mfRaw.state === 'staging' && mfRaw.entries.length === 3 && mfRaw.manifestHash) {
            stagingManifestExistedBeforeFirstUnlink = true;
          }
        }
        if (norm === file2Norm) {
          const err = new Error('EACCES: permission denied');
          err.code = 'EACCES';
          throw err;
        }
        return fs.promises.unlink(p);
      }
    }
  };

  const scanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir,
    fs: partialFailFs,
    persistThrottleMs: 0
  });

  await assert.rejects(
    () => scanner.reclaimSessionTempStorage({ confirmed: true, nowMs, conversationIds: [cid] }),
    (err) => err && err.code === 'EACCES'
  );

  assert.equal(stagingManifestExistedBeforeFirstUnlink, true);
  assert.equal(fs.existsSync(file1), false);
  assert.equal(fs.existsSync(file2), true);
  assert.equal(fs.existsSync(file3), true);

  const txList = await scanner.listReclaimTransactions();
  assert.equal(txList.length, 1);
  assert.equal(txList[0].state, 'partial');
  assert.equal(txList[0].fileCount, 1);
  assert.equal(txList[0].totalReclaimedBytes, meta1.size);

  const txBlobs = await fsp.readdir(path.join(vaultRoot, txList[0].txId, 'blobs'));
  assert.equal(txBlobs.length, 1);

  const restoreRes = await scanner.restoreReclaimedStorage(txList[0].txId);
  assert.equal(restoreRes.ok, true);
  assert.equal(restoreRes.restoredFileCount, 1);
  assert.equal(sha256Hex(await fsp.readFile(file1)), meta1.sha256);
  assert.equal(sha256Hex(await fsp.readFile(file2)), meta2.sha256);
  assert.equal(sha256Hex(await fsp.readFile(file3)), meta3.sha256);

  const cidCrash = 'conv-two-phase-crash-02';
  const crashFile1 = path.join(appDataDir, 'brain', cidCrash, 'scratch', '01-deleted.log');
  const crashFile2 = path.join(appDataDir, 'brain', cidCrash, 'scratch', '02-eio.log');
  const crashMeta1 = await writeAgedFile(crashFile1, 'crash-deleted-must-recover', expiredMtime);
  const crashMeta2 = await writeAgedFile(crashFile2, 'crash-eio-remains', expiredMtime);

  const crashFile2Norm = path.resolve(crashFile2).toLowerCase();
  let manifestRenameCount = 0;
  const hardCrashFs = {
    existsSync: fs.existsSync,
    promises: {
      ...fs.promises,
      unlink: async (p) => {
        if (path.resolve(String(p)).toLowerCase() === crashFile2Norm) {
          const err = new Error('EIO: disk error');
          err.code = 'EIO';
          throw err;
        }
        return fs.promises.unlink(p);
      },
      rename: async (src, dst) => {
        if (path.basename(String(dst)) === 'manifest.json') {
          manifestRenameCount += 1;
          if (manifestRenameCount > 1) {
            const err = new Error('ENOSPC: no space left');
            err.code = 'ENOSPC';
            throw err;
          }
        }
        return fs.promises.rename(src, dst);
      }
    }
  };

  const stateDirCrash = path.join(tmpRoot, 'state-crash');
  const crashScanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir: stateDirCrash,
    fs: hardCrashFs,
    persistThrottleMs: 0
  });

  await assert.rejects(
    () => crashScanner.reclaimSessionTempStorage({ confirmed: true, nowMs, conversationIds: [cidCrash] }),
    (err) => err?.code === 'EIO' && err.manifestError?.code === 'ENOSPC' && err.rollbackErrors.length === 0
  );
  assert.equal(sha256Hex(await fsp.readFile(crashFile1)), crashMeta1.sha256);

  const cleanCrashScanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir: stateDirCrash,
    persistThrottleMs: 0
  });
  assert.deepEqual(await cleanCrashScanner.listReclaimTransactions(), []);
  const crashTxs = await cleanCrashScanner.listReclaimTransactions({ includeStaging: true });
  assert.equal(crashTxs.length, 1);
  assert.equal(crashTxs[0].state, 'staging');
  const crashRestore = await cleanCrashScanner.restoreReclaimedStorage(crashTxs[0].txId);
  assert.equal(crashRestore.ok, false);
  assert.equal(crashRestore.errorCode, 'TX_STATE_STAGING_NOT_RESTORABLE');
  assert.equal(sha256Hex(await fsp.readFile(crashFile1)), crashMeta1.sha256);
  assert.equal(sha256Hex(await fsp.readFile(crashFile2)), crashMeta2.sha256);

  // A final write can fail even when every unlink succeeded. Preserve a newer
  // replacement, and independently roll back the other deleted file.
  const commitId = 'conv-commit-failure-04';
  const first = path.join(appDataDir, 'brain', commitId, 'scratch', '01.log');
  const second = path.join(appDataDir, 'brain', commitId, 'scratch', '02.log');
  await writeAgedFile(first, 'old first', expiredMtime);
  await writeAgedFile(second, 'old second', expiredMtime);
  let writes = 0;
  const commitScanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir: path.join(tmpRoot, 'state-commit'),
    fs: {
      existsSync: fs.existsSync,
      promises: {
        ...fsp,
        async link() {
          throw Object.assign(new Error('hard links unsupported'), { code: 'ENOTSUP' });
        },
        async rename(src, dst) {
          if (path.basename(dst) === 'manifest.json' && ++writes === 2) {
            await fsp.writeFile(first, 'new first', { flag: 'wx' });
            throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
          }
          return fsp.rename(src, dst);
        }
      }
    }
  });
  await assert.rejects(
    commitScanner.reclaimSessionTempStorage({ confirmed: true, nowMs, conversationIds: [commitId] }),
    (err) => err.code === 'ENOSPC' && err.rollbackErrors.length === 1 && err.rollbackErrors[0].code === 'EEXIST'
  );
  assert.equal(await fsp.readFile(first, 'utf8'), 'new first');
  assert.equal(await fsp.readFile(second, 'utf8'), 'old second');
  assert.deepEqual((await fsp.readdir(path.dirname(first))).sort(), ['01.log', '02.log']);

  const cidSymlink = 'conv-toctou-symlink-03';
  const outsideDir = path.join(tmpRoot, 'outside-sensitive');
  const outsideTarget = path.join(outsideDir, 'victim.log');
  const outsideMeta = await writeAgedFile(outsideTarget, 'sensitive-external-data', expiredMtime);
  const scratchDir = path.join(appDataDir, 'brain', cidSymlink, 'scratch');
  const scratchVictim = path.join(scratchDir, 'victim.log');
  await writeAgedFile(scratchVictim, 'local-scratch-before-swap', expiredMtime);

  let swappedToSymlink = false;
  const toctouFs = {
    existsSync: fs.existsSync,
    promises: {
      ...fs.promises,
      rename: async (src, dst) => {
        const ret = await fs.promises.rename(src, dst);
        if (!swappedToSymlink && path.basename(String(dst)) === 'manifest.json') {
          swappedToSymlink = true;
          await fs.promises.rm(scratchDir, { recursive: true, force: true });
          await fs.promises.symlink(outsideDir, scratchDir, process.platform === 'win32' ? 'junction' : 'dir');
        }
        return ret;
      }
    }
  };

  const stateDirSymlink = path.join(tmpRoot, 'state-symlink');
  const symlinkScanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir: stateDirSymlink,
    fs: toctouFs,
    persistThrottleMs: 0
  });

  const symlinkRes = await symlinkScanner.reclaimSessionTempStorage({
    confirmed: true,
    nowMs,
    conversationIds: [cidSymlink]
  });
  assert.equal(symlinkRes.ok, true);
  assert.equal(symlinkRes.deletedFileCount, 0);
  assert.equal(symlinkRes.txId, null);
  assert.ok(symlinkRes.blockedProtectedCount >= 1);
  assert.equal(fs.existsSync(outsideTarget), true);
  assert.equal(sha256Hex(await fsp.readFile(outsideTarget)), outsideMeta.sha256);
});
