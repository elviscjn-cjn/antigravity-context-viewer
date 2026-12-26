'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const zlib = require('node:zlib');

const storageStats = require('../lib/meter-session-storage-stats');

const gzipAsync = promisify(zlib.gzip);

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function buildCanonicalManifestHash(m) {
  const core = {
    version: Number(m.version) || 1,
    txId: String(m.txId || ''),
    createdAt: Number(m.createdAt) || 0,
    totalReclaimedBytes: Number(m.totalReclaimedBytes) || 0,
    fileCount: Number(m.fileCount) || 0,
    policy: m.policy || null,
    entries: Array.isArray(m.entries) ? m.entries : []
  };
  return sha256Hex(Buffer.from(JSON.stringify(core), 'utf8'));
}

async function createTempRoot(t, prefix) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), `acv-w47-${prefix}-`));
  t.after(async () => {
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => { });
  });
  return dir;
}

async function writeAgedFile(filePath, content, mtimeMs) {
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(String(content), 'utf8');
  await fsp.writeFile(filePath, buf);
  const dt = new Date(mtimeMs);
  await fsp.utimes(filePath, dt, dt);
  return { size: buf.length, sha256: sha256Hex(buf), buf };
}

function scanJsCommentsLexically(source) {
  const len = source.length;
  const lineComments = [];
  const blockComments = [];
  let line = 1;
  let i = 0;
  let prevTokenType = 'punct';
  let prevWord = '';
  const regexAllowedPrevWords = new Set([
    'return', 'throw', 'case', 'in', 'of', 'typeof', 'void', 'delete', 'new', 'yield', 'await', 'else', 'do'
  ]);
  const regexAllowedPrevChars = new Set([
    '(', '[', '{', ',', ';', ':', '?', '=', '!', '&', '|', '^', '~', '+', '-', '*', '%', '<', '>', '\n'
  ]);
  const templateBraceDepthStack = [];

  const isIdentStart = (c) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_' || c === '$';
  const isIdentPart = (c) => isIdentStart(c) || (c >= '0' && c <= '9');
  const isDigit = (c) => c >= '0' && c <= '9';

  while (i < len) {
    const ch = source[i];
    const next = i + 1 < len ? source[i + 1] : '';

    if (ch === '\n') {
      line += 1;
      i += 1;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\f' || ch === '\v') {
      i += 1;
      continue;
    }

    if (ch === '/' && next === '/') {
      const startLine = line;
      let j = i + 2;
      while (j < len && source[j] !== '\n') j += 1;
      lineComments.push({ line: startLine, text: source.slice(i, j) });
      i = j;
      continue;
    }

    if (ch === '/' && next === '*') {
      const startLine = line;
      let j = i + 2;
      while (j < len) {
        if (source[j] === '\n') line += 1;
        if (source[j] === '*' && j + 1 < len && source[j + 1] === '/') {
          j += 2;
          break;
        }
        j += 1;
      }
      blockComments.push({ line: startLine, text: source.slice(i, j) });
      i = j;
      continue;
    }

    if (ch === "'" || ch === '"') {
      const quote = ch;
      i += 1;
      while (i < len) {
        const c = source[i];
        if (c === '\\') {
          if (i + 1 < len && source[i + 1] === '\n') line += 1;
          i += 2;
          continue;
        }
        if (c === '\n') line += 1;
        i += 1;
        if (c === quote) break;
      }
      prevTokenType = 'literal';
      prevWord = '';
      continue;
    }

    if (ch === '`') {
      i += 1;
      while (i < len) {
        const c = source[i];
        if (c === '\\') {
          if (i + 1 < len && source[i + 1] === '\n') line += 1;
          i += 2;
          continue;
        }
        if (c === '\n') {
          line += 1;
          i += 1;
          continue;
        }
        if (c === '$' && i + 1 < len && source[i + 1] === '{') {
          templateBraceDepthStack.push(1);
          i += 2;
          prevTokenType = 'punct';
          prevWord = '{';
          break;
        }
        i += 1;
        if (c === '`') {
          prevTokenType = 'literal';
          prevWord = '';
          break;
        }
      }
      continue;
    }

    if (ch === '{' && templateBraceDepthStack.length > 0) {
      templateBraceDepthStack[templateBraceDepthStack.length - 1] += 1;
      i += 1;
      prevTokenType = 'punct';
      prevWord = '{';
      continue;
    }

    if (ch === '}' && templateBraceDepthStack.length > 0) {
      templateBraceDepthStack[templateBraceDepthStack.length - 1] -= 1;
      if (templateBraceDepthStack[templateBraceDepthStack.length - 1] === 0) {
        templateBraceDepthStack.pop();
        i += 1;
        while (i < len) {
          const c = source[i];
          if (c === '\\') {
            if (i + 1 < len && source[i + 1] === '\n') line += 1;
            i += 2;
            continue;
          }
          if (c === '\n') {
            line += 1;
            i += 1;
            continue;
          }
          if (c === '$' && i + 1 < len && source[i + 1] === '{') {
            templateBraceDepthStack.push(1);
            i += 2;
            prevTokenType = 'punct';
            prevWord = '{';
            break;
          }
          i += 1;
          if (c === '`') {
            prevTokenType = 'literal';
            prevWord = '';
            break;
          }
        }
        continue;
      }
      i += 1;
      prevTokenType = 'punct';
      prevWord = '}';
      continue;
    }

    if (ch === '/') {
      const canBeRegex = (prevTokenType === 'word' && regexAllowedPrevWords.has(prevWord))
        || (prevTokenType === 'punct' && regexAllowedPrevChars.has(prevWord));
      if (canBeRegex) {
        let j = i + 1;
        let inClass = false;
        let closed = false;
        while (j < len && source[j] !== '\n') {
          const rc = source[j];
          if (rc === '\\') {
            j += 2;
            continue;
          }
          if (rc === '[') {
            inClass = true;
            j += 1;
            continue;
          }
          if (rc === ']' && inClass) {
            inClass = false;
            j += 1;
            continue;
          }
          if (rc === '/' && !inClass) {
            j += 1;
            while (j < len && isIdentStart(source[j])) j += 1;
            closed = true;
            break;
          }
          j += 1;
        }
        if (closed) {
          i = j;
          prevTokenType = 'literal';
          prevWord = '';
          continue;
        }
      }
      i += 1;
      prevTokenType = 'punct';
      prevWord = '/';
      continue;
    }

    if (isIdentStart(ch)) {
      let j = i + 1;
      while (j < len && isIdentPart(source[j])) j += 1;
      prevWord = source.slice(i, j);
      prevTokenType = 'word';
      i = j;
      continue;
    }

    if (isDigit(ch)) {
      let j = i + 1;
      while (j < len && (isIdentPart(source[j]) || source[j] === '.')) j += 1;
      prevWord = '';
      prevTokenType = 'literal';
      i = j;
      continue;
    }

    prevTokenType = 'punct';
    prevWord = ch;
    i += 1;
  }

  return { lineComments, blockComments };
}

test('W47-1A: 两阶段 staging 清单中途 EIO 与 partial ENOSPC 失败保留保险箱且重启仅恢复缺失文件并保护已修改文件', async (t) => {
  const root = await createTempRoot(t, 'staging-enospc-recover');
  const appDataDir = path.join(root, 'appdata');
  const stateDir = path.join(root, 'state');
  const nowMs = Date.UTC(2026, 11, 26, 12, 0, 0);
  const expiredMtime = nowMs - 10 * 24 * 60 * 60 * 1000;

  const cid = 'conv-w47-crash-01';
  const file1 = path.join(appDataDir, 'brain', cid, 'scratch', '01-deleted.log');
  const file2 = path.join(appDataDir, 'brain', cid, 'scratch', '02-eio.log');
  const file3 = path.join(appDataDir, 'brain', cid, 'scratch', '03-untouched.log');
  const meta1 = await writeAgedFile(file1, 'deleted-before-crash-payload-01', expiredMtime);
  const meta2 = await writeAgedFile(file2, 'eio-stops-unlink-payload-02', expiredMtime);
  await writeAgedFile(file3, 'untouched-original-payload-03', expiredMtime);

  const file2Norm = path.resolve(file2).toLowerCase();
  let manifestRenameCount = 0;
  const crashFs = {
    existsSync: fs.existsSync,
    promises: {
      ...fs.promises,
      unlink: async (p) => {
        if (path.resolve(String(p)).toLowerCase() === file2Norm) {
          const err = new Error('EIO: simulated disk error');
          err.code = 'EIO';
          throw err;
        }
        return fs.promises.unlink(p);
      },
      rename: async (src, dst) => {
        if (path.basename(String(dst)) === 'manifest.json') {
          manifestRenameCount += 1;
          if (manifestRenameCount > 1) {
            const err = new Error('ENOSPC: disk full on partial manifest');
            err.code = 'ENOSPC';
            throw err;
          }
        }
        return fs.promises.rename(src, dst);
      }
    }
  };

  const failingScanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir,
    fs: crashFs,
    persistThrottleMs: 0
  });

  let caughtErr = null;
  try {
    await failingScanner.reclaimSessionTempStorage({
      confirmed: true,
      nowMs,
      conversationIds: [cid]
    });
  } catch (err) {
    caughtErr = err;
  }

  assert.ok(caughtErr);
  assert.equal(caughtErr.code, 'EIO');
  assert.equal(caughtErr.manifestError?.code, 'ENOSPC');
  assert.equal(fs.existsSync(file1), false);
  assert.equal(fs.existsSync(file2), true);
  assert.equal(fs.existsSync(file3), true);

  const vaultRoot = storageStats.resolveVaultRootDir({ stateDir }, appDataDir);
  const txDirs = (await fsp.readdir(vaultRoot)).filter((n) => n.startsWith('tx_'));
  assert.equal(txDirs.length, 1);
  const preservedManifest = JSON.parse(await fsp.readFile(path.join(vaultRoot, txDirs[0], 'manifest.json'), 'utf8'));
  assert.equal(preservedManifest.state, 'staging');
  assert.equal(preservedManifest.entries.length, 3);
  const preservedBlobs = await fsp.readdir(path.join(vaultRoot, txDirs[0], 'blobs'));
  assert.equal(preservedBlobs.length, 3);

  const userNewContent = 'user-edited-third-file-after-crash-must-stay';
  await fsp.writeFile(file3, userNewContent, 'utf8');

  const restartedScanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir,
    persistThrottleMs: 0
  });

  const listed = await restartedScanner.listReclaimTransactions();
  assert.equal(listed.length, 1);
  assert.equal(listed[0].txId, txDirs[0]);
  assert.equal(listed[0].state, 'staging');
  assert.equal(listed[0].restorable, true);
  assert.equal(listed[0].uncommittedResidual, true);
  assert.equal(listed[0].recoverableMissingFileCount, 1);

  const restoreRes = await restartedScanner.restoreReclaimedStorage(listed[0].txId);
  assert.equal(restoreRes.ok, true);
  assert.equal(restoreRes.restoredFileCount, 1);
  assert.equal(restoreRes.restoredBytes, meta1.size);
  assert.equal(restoreRes.skippedExistingFileCount, 2);
  assert.equal(sha256Hex(await fsp.readFile(file1)), meta1.sha256);
  assert.equal(sha256Hex(await fsp.readFile(file2)), meta2.sha256);
  assert.equal(await fsp.readFile(file3, 'utf8'), userNewContent);
  const restoredStat1 = await fsp.stat(file1);
  assert.ok(Math.abs(restoredStat1.mtimeMs - expiredMtime) < 2000);

  const duplicateRestore = await restartedScanner.restoreReclaimedStorage(listed[0].txId);
  assert.equal(duplicateRestore.ok, false);
  assert.equal(duplicateRestore.errorCode, 'TX_ALREADY_RESTORED');

  const listedAfterRestore = await restartedScanner.listReclaimTransactions();
  assert.equal(listedAfterRestore.length, 0);
  const fullAfterRestore = await restartedScanner.listReclaimTransactions({ includeStaging: true });
  assert.equal(fullAfterRestore.length, 1);
  assert.equal(fullAfterRestore[0].restorable, false);
});

test('W47-1B: 无缺失文件 staging 残留被拒绝、并发 EEXIST 不覆盖新文件、签名篡改拦截及过期清理保留可恢复 staging', async (t) => {
  const root = await createTempRoot(t, 'staging-guards');
  const appDataDir = path.join(root, 'appdata');
  const stateDir = path.join(root, 'state');
  const nowMs = Date.UTC(2026, 11, 26, 13, 0, 0);
  const expiredMtime = nowMs - 10 * 24 * 60 * 60 * 1000;

  const cid = 'conv-w47-guard-02';
  const sessionDir = path.join(appDataDir, 'brain', cid);
  const presentFile = path.join(sessionDir, 'scratch', 'present.log');
  const missingFile = path.join(sessionDir, 'scratch', 'missing.log');
  const raceFile = path.join(sessionDir, 'scratch', 'race.log');
  const presentLiveText = 'newer-file-already-on-disk';
  await writeAgedFile(presentFile, presentLiveText, nowMs);

  const vaultRoot = storageStats.resolveVaultRootDir({ stateDir }, appDataDir);
  const createSyntheticStaging = async (txId, targetFile, relPath, payloadText, createdAt, tamperHash = false) => {
    const txDir = path.join(vaultRoot, txId);
    const blobsDir = path.join(txDir, 'blobs');
    await fsp.mkdir(blobsDir, { recursive: true });
    const rawBuf = Buffer.from(payloadText, 'utf8');
    await fsp.writeFile(path.join(blobsDir, 'blob_00001.gz'), await gzipAsync(rawBuf));
    const manifestBase = {
      version: 1,
      txId,
      state: 'staging',
      createdAt,
      restoredAt: null,
      totalReclaimedBytes: rawBuf.length,
      fileCount: 1,
      policy: storageStats.normalizeReclaimPolicy({ nowMs }),
      entries: [{
        index: 1,
        conversationId: cid,
        appDataDir,
        sessionDir,
        relPath,
        originalPath: targetFile,
        blobFile: 'blob_00001.gz',
        size: rawBuf.length,
        mtimeMs: expiredMtime,
        tempKind: 'scratch',
        sha256: sha256Hex(rawBuf)
      }]
    };
    const manifestHash = tamperHash ? '0'.repeat(64) : buildCanonicalManifestHash(manifestBase);
    await fsp.writeFile(path.join(txDir, 'manifest.json'), JSON.stringify({ ...manifestBase, manifestHash }, null, 2), 'utf8');
  };

  const oldCreatedAt = nowMs - 30 * 60 * 1000;
  const txNoMissing = 'tx_1735100001000_aa11bb22';
  const txTampered = 'tx_1735100002000_cc33dd44';
  const txRecoverable = 'tx_1735100003000_ee55ff66';
  const txRace = 'tx_1735100004000_11223344';

  await createSyntheticStaging(txNoMissing, presentFile, 'scratch/present.log', 'stale-backup-payload', oldCreatedAt, false);
  await createSyntheticStaging(txTampered, missingFile, 'scratch/missing.log', 'tampered-backup-payload', oldCreatedAt, true);
  await createSyntheticStaging(txRecoverable, missingFile, 'scratch/missing.log', 'valid-missing-backup-payload', oldCreatedAt, false);
  await createSyntheticStaging(txRace, raceFile, 'scratch/race.log', 'race-backup-payload', nowMs - 1000, false);

  const scanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir,
    persistThrottleMs: 0
  });

  const defaultList = await scanner.listReclaimTransactions();
  assert.deepEqual(defaultList.map((x) => x.txId), [txRace, txRecoverable]);
  assert.equal(defaultList[0].restorable, true);
  assert.equal(defaultList[1].restorable, true);

  const noMissingRestore = await scanner.restoreReclaimedStorage(txNoMissing);
  assert.equal(noMissingRestore.ok, false);
  assert.equal(noMissingRestore.errorCode, 'TX_STATE_STAGING_NOT_RESTORABLE');
  assert.equal(noMissingRestore.state, 'staging');
  assert.equal(await fsp.readFile(presentFile, 'utf8'), presentLiveText);

  const tamperedRestore = await scanner.restoreReclaimedStorage(txTampered);
  assert.equal(tamperedRestore.ok, false);
  assert.equal(tamperedRestore.errorCode, 'MANIFEST_HASH_MISMATCH');
  assert.equal(fs.existsSync(missingFile), false);

  const pruneRes = await scanner.pruneVaultTransactionsAsync(vaultRoot, {
    nowMs,
    stagingGraceMs: 10 * 60 * 1000,
    maxAgeMs: 7 * 24 * 60 * 60 * 1000
  });
  assert.equal(pruneRes.ok, true);
  assert.equal(fs.existsSync(path.join(vaultRoot, txNoMissing)), false);
  assert.equal(fs.existsSync(path.join(vaultRoot, txTampered)), false);
  assert.equal(fs.existsSync(path.join(vaultRoot, txRecoverable)), true);
  assert.equal(fs.existsSync(path.join(vaultRoot, txRace)), true);

  const raceWinnerContent = 'concurrent-writer-created-this-before-link';
  let injectedRace = false;
  const raceFs = {
    existsSync: fs.existsSync,
    promises: {
      ...fs.promises,
      link: async (src, dst) => {
        if (!injectedRace && path.resolve(String(dst)).toLowerCase() === path.resolve(raceFile).toLowerCase()) {
          injectedRace = true;
          await fs.promises.writeFile(raceFile, raceWinnerContent, 'utf8');
        }
        return fs.promises.link(src, dst);
      }
    }
  };
  const raceScanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir,
    fs: raceFs,
    persistThrottleMs: 0
  });
  const raceRestoreRes = await raceScanner.restoreReclaimedStorage(txRace);
  assert.equal(raceRestoreRes.ok, false);
  assert.equal(raceRestoreRes.errorCode, 'TX_STATE_STAGING_NOT_RESTORABLE');
  assert.equal(await fsp.readFile(raceFile, 'utf8'), raceWinnerContent);
});

test('W47-1C: 备份后 unlink 前的目录 Junction/Symlink 交换、混合部分拦截与文件身份调包拦截', async (t) => {
  const root = await createTempRoot(t, 'toctou-swap-guards');
  const nowMs = Date.UTC(2026, 11, 26, 14, 0, 0);
  const expiredMtime = nowMs - 10 * 24 * 60 * 60 * 1000;
  const linkType = process.platform === 'win32' ? 'junction' : 'dir';

  {
    const appDataDir = path.join(root, 'case-dir-swap', 'appdata');
    const stateDir = path.join(root, 'case-dir-swap', 'state');
    const cid = 'conv-w47-toctou-dir';
    const outsideDir = path.join(root, 'case-dir-swap', 'outside-sensitive');
    const outsideTarget = path.join(outsideDir, 'secret.log');
    const outsideMeta = await writeAgedFile(outsideTarget, 'sensitive-payload-outside', expiredMtime);

    const scratchDir = path.join(appDataDir, 'brain', cid, 'scratch');
    const scratchFile = path.join(scratchDir, 'secret.log');
    await writeAgedFile(scratchFile, 'local-scratch-payload', expiredMtime);

    let swapped = false;
    const swapFs = {
      existsSync: fs.existsSync,
      promises: {
        ...fs.promises,
        rename: async (src, dst) => {
          const ret = await fs.promises.rename(src, dst);
          if (!swapped && path.basename(String(dst)) === 'manifest.json') {
            swapped = true;
            await fs.promises.rm(scratchDir, { recursive: true, force: true });
            await fs.promises.symlink(outsideDir, scratchDir, linkType);
          }
          return ret;
        }
      }
    };

    const scanner = storageStats.createSessionStorageScanner({
      appDataDir,
      stateDir,
      fs: swapFs,
      persistThrottleMs: 0
    });

    const res = await scanner.reclaimSessionTempStorage({
      confirmed: true,
      nowMs,
      conversationIds: [cid]
    });
    assert.equal(res.ok, true);
    assert.equal(res.txId, null);
    assert.equal(res.deletedFileCount, 0);
    assert.ok(res.blockedProtectedCount >= 1);
    assert.equal(fs.existsSync(outsideTarget), true);
    assert.equal(sha256Hex(await fsp.readFile(outsideTarget)), outsideMeta.sha256);

    const vaultRoot = storageStats.resolveVaultRootDir({ stateDir }, appDataDir);
    const remainingTx = (await fsp.readdir(vaultRoot).catch(() => [])).filter((n) => n.startsWith('tx_'));
    assert.equal(remainingTx.length, 0);
  }

  {
    const appDataDir = path.join(root, 'case-mixed-swap', 'appdata');
    const stateDir = path.join(root, 'case-mixed-swap', 'state');
    const cid = 'conv-w47-toctou-mixed';
    const outsideDir = path.join(root, 'case-mixed-swap', 'outside-sensitive');
    const outsideVictim = path.join(outsideDir, 'target.log');
    const outsideMeta = await writeAgedFile(outsideVictim, 'outside-victim-must-remain', expiredMtime);

    const safeFile = path.join(appDataDir, 'brain', cid, 'scratch', 'a-safe.log');
    const swapSubDir = path.join(appDataDir, 'brain', cid, 'scratch', 'nested-swap');
    const swapTarget = path.join(swapSubDir, 'target.log');
    const safeMeta = await writeAgedFile(safeFile, 'safe-file-to-reclaim', expiredMtime);
    await writeAgedFile(swapTarget, 'local-nested-before-swap', expiredMtime);

    let swapped = false;
    const mixedFs = {
      existsSync: fs.existsSync,
      promises: {
        ...fs.promises,
        rename: async (src, dst) => {
          const ret = await fs.promises.rename(src, dst);
          if (!swapped && path.basename(String(dst)) === 'manifest.json') {
            swapped = true;
            await fs.promises.rm(swapSubDir, { recursive: true, force: true });
            await fs.promises.symlink(outsideDir, swapSubDir, linkType);
          }
          return ret;
        }
      }
    };

    const scanner = storageStats.createSessionStorageScanner({
      appDataDir,
      stateDir,
      fs: mixedFs,
      persistThrottleMs: 0
    });

    const res = await scanner.reclaimSessionTempStorage({
      confirmed: true,
      nowMs,
      conversationIds: [cid]
    });
    assert.equal(res.ok, true);
    assert.ok(res.txId);
    assert.equal(res.deletedFileCount, 1);
    assert.equal(res.reclaimedBytes, safeMeta.size);
    assert.ok(res.blockedProtectedCount >= 1);
    assert.equal(fs.existsSync(safeFile), false);
    assert.equal(fs.existsSync(outsideVictim), true);
    assert.equal(sha256Hex(await fsp.readFile(outsideVictim)), outsideMeta.sha256);

    const blobs = await fsp.readdir(path.join(path.dirname(res.vaultManifestPath), 'blobs'));
    assert.equal(blobs.length, 1);
  }

  {
    const appDataDir = path.join(root, 'case-file-replaced', 'appdata');
    const stateDir = path.join(root, 'case-file-replaced', 'state');
    const cid = 'conv-w47-toctou-replace';
    const scratchFile = path.join(appDataDir, 'brain', cid, 'scratch', 'mutated.log');
    await writeAgedFile(scratchFile, 'original-old-log', expiredMtime);
    const replacedText = 'fresh-replacement-file-written-before-unlink';

    let replaced = false;
    const replaceFs = {
      existsSync: fs.existsSync,
      promises: {
        ...fs.promises,
        rename: async (src, dst) => {
          const ret = await fs.promises.rename(src, dst);
          if (!replaced && path.basename(String(dst)) === 'manifest.json') {
            replaced = true;
            await fs.promises.unlink(scratchFile);
            await fs.promises.writeFile(scratchFile, replacedText, 'utf8');
          }
          return ret;
        }
      }
    };

    const scanner = storageStats.createSessionStorageScanner({
      appDataDir,
      stateDir,
      fs: replaceFs,
      persistThrottleMs: 0
    });

    const res = await scanner.reclaimSessionTempStorage({
      confirmed: true,
      nowMs,
      conversationIds: [cid]
    });
    assert.equal(res.ok, true);
    assert.equal(res.txId, null);
    assert.equal(res.deletedFileCount, 0);
    assert.ok(res.blockedProtectedCount >= 1);
    assert.equal(await fsp.readFile(scratchFile, 'utf8'), replacedText);
  }

  {
    const appDataDir = path.join(root, 'case-hardlink-swap', 'appdata');
    const stateDir = path.join(root, 'case-hardlink-swap', 'state');
    const cid = 'conv-w47-toctou-hardlink';
    const outsideFile = path.join(root, 'case-hardlink-swap', 'outside-hardlink-target.log');
    const sameLenPayload = 'hardlink-victim-18';
    const outsideMeta = await writeAgedFile(outsideFile, sameLenPayload, expiredMtime);
    const scratchFile = path.join(appDataDir, 'brain', cid, 'scratch', 'link-target.log');
    await writeAgedFile(scratchFile, 'original-local--18', expiredMtime);

    let hardlinked = false;
    const hardlinkSwapFs = {
      existsSync: fs.existsSync,
      promises: {
        ...fs.promises,
        rename: async (src, dst) => {
          const ret = await fs.promises.rename(src, dst);
          if (!hardlinked && path.basename(String(dst)) === 'manifest.json') {
            hardlinked = true;
            await fs.promises.unlink(scratchFile);
            await fs.promises.link(outsideFile, scratchFile);
          }
          return ret;
        }
      }
    };

    const scanner = storageStats.createSessionStorageScanner({
      appDataDir,
      stateDir,
      fs: hardlinkSwapFs,
      persistThrottleMs: 0
    });

    const res = await scanner.reclaimSessionTempStorage({
      confirmed: true,
      nowMs,
      conversationIds: [cid]
    });
    assert.equal(res.ok, true);
    assert.equal(res.txId, null);
    assert.equal(res.deletedFileCount, 0);
    assert.ok(res.blockedProtectedCount >= 1);
    assert.equal(fs.existsSync(scratchFile), true);
    assert.equal(fs.existsSync(outsideFile), true);
    assert.equal(sha256Hex(await fsp.readFile(outsideFile)), outsideMeta.sha256);
  }
});

test('W47-1D: JS 词法级扫描验证存储统计模块与专项测试文件无普通注释', async () => {
  const targets = [
    path.resolve(__dirname, '../lib/meter-session-storage-stats.js'),
    path.resolve(__dirname, './meter-w47-storage-vault-crash-and-symlink-guard.test.js')
  ];

  for (const filePath of targets) {
    const src = await fsp.readFile(filePath, 'utf8');
    const { lineComments, blockComments } = scanJsCommentsLexically(src);
    assert.deepEqual(lineComments, [], `line comments found in ${path.basename(filePath)}`);
    assert.deepEqual(blockComments, [], `block comments found in ${path.basename(filePath)}`);
  }
});
