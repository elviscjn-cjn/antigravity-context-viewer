'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = fs.promises;
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const zlib = require('node:zlib');

process.env.AG_METER_TEST_MODE = '1';

const gzipAsync = promisify(zlib.gzip);

const {
  DEFAULT_CHECKPOINT_TOKENS,
  normalizeUnlockStaticCacheKey,
  synthesizeAnalysisStatus,
  applyUnlock,
  applyUnlockAsync,
  restoreUnlock,
  restoreUnlockAsync,
  readExternalContextConfig
} = require('../lib/meter-context-unlock.js');

const storageStats = require('../lib/meter-session-storage-stats.js');

function sha256Hex(bufOrStr) {
  return crypto.createHash('sha256').update(bufOrStr).digest('hex');
}

function createTempDirSync(t, prefix = 'acv-w28-pro2-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  });
  return dir;
}

async function createTempDirAsync(t, prefix = 'acv-w28-pro2-vault-') {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), prefix));
  t.after(async () => {
    await fsp.rm(dir, { recursive: true, force: true });
  });
  return dir;
}

function createMockPeBinary(options = {}) {
  const variant = options.variant === '128k' ? '128k' : '256k';
  const withDefaultSite = options.withDefaultSite === true;
  const peTimeDateStamp = options.peTimeDateStamp ?? 0x67102802;
  const peSizeOfImage = options.peSizeOfImage ?? 0x10000;

  const buf = Buffer.alloc(1024 * 64, 0);
  buf[0] = 0x4d;
  buf[1] = 0x5a;
  buf.writeUInt32LE(0x80, 0x3c);

  const pe = 0x80;
  buf.write('PE\0\0', pe, 'ascii');
  buf.writeUInt16LE(0x8664, pe + 4);
  buf.writeUInt16LE(1, pe + 6);
  buf.writeUInt32LE(peTimeDateStamp >>> 0, pe + 8);
  buf.writeUInt16LE(0xf0, pe + 20);

  const opt = pe + 24;
  buf.writeBigUInt64LE(0x140000000n, opt + 24);
  buf.writeUInt32LE(peSizeOfImage >>> 0, opt + 56);

  const sect = opt + 0xf0;
  buf.write('.text\0\0\0', sect, 'ascii');
  buf.writeUInt32LE(0x1000, sect + 8);
  buf.writeUInt32LE(0x1000, sect + 12);
  buf.writeUInt32LE(0xe000, sect + 16);
  buf.writeUInt32LE(0x200, sect + 20);

  const textOff = 0x200;
  const clampOrig = variant === '128k'
    ? Buffer.from('81f900f40100ba00f401000f42d1', 'hex')
    : Buffer.from('81fa00e80300be00e803000f42f2', 'hex');
  const defOrig = Buffer.from('c7400c00e80300', 'hex');

  const fn3aOff = textOff + 0x100;
  buf.set(clampOrig, fn3aOff + 0x20);
  if (withDefaultSite) {
    buf.set(defOrig, fn3aOff + 0x60);
  }

  const fn3bOff = textOff + 0x300;
  const callDisp = 0x500 - (0x300 + 0x10 + 5);
  buf[fn3bOff + 0x10] = 0xe8;
  buf.writeInt32LE(callDisp, fn3bOff + 0x11);
  buf[fn3bOff + 0x15] = 0x84;
  buf[fn3bOff + 0x16] = 0xc0;
  buf[fn3bOff + 0x17] = 0x75;
  buf[fn3bOff + 0x18] = 0x08;

  const pclnBase = 0x1000;
  buf.set(Buffer.from([0xf1, 0xff, 0xff, 0xff, 0x00, 0x00]), pclnBase);
  buf[pclnBase + 6] = 1;
  buf[pclnBase + 7] = 8;
  buf.writeBigUInt64LE(1005n, pclnBase + 8);
  buf.writeBigUInt64LE(0x80n, pclnBase + 32);
  buf.writeBigUInt64LE(0x400n, pclnBase + 64);

  const fnstart = pclnBase + 0x80;
  const name1 = 'cortex/utils.GetCheckpointConfig\0';
  const name2 = 'cortex/config.applyFeatureProviderCheckpointOverrideConfig\0';
  const name3 = 'cortex/config.selectCheckpointExperimentKey\0';

  const off1 = 0;
  buf.write(name1, fnstart + off1, 'ascii');
  const off2 = off1 + name1.length;
  buf.write(name2, fnstart + off2, 'ascii');
  const off3 = off2 + name2.length;
  buf.write(name3, fnstart + off3, 'ascii');

  const pclnArray = pclnBase + 0x400;
  const recBase = pclnBase + 0x800;

  buf.writeUInt32LE(0x100, pclnArray + 0);
  buf.writeUInt32LE(0x800 - 0x400, pclnArray + 4);
  buf.writeUInt32LE(0x300, pclnArray + 8);
  buf.writeInt32LE(0, recBase + 0);
  buf.writeInt32LE(off1, recBase + 4);

  buf.writeUInt32LE(0x300, pclnArray + 8);
  buf.writeUInt32LE(0x820 - 0x400, pclnArray + 12);
  buf.writeUInt32LE(0x500, pclnArray + 16);
  buf.writeInt32LE(0, recBase + 0x20);
  buf.writeInt32LE(off2, recBase + 0x24);

  buf.writeUInt32LE(0x500, pclnArray + 16);
  buf.writeUInt32LE(0x840 - 0x400, pclnArray + 20);
  buf.writeUInt32LE(0x700, pclnArray + 24);
  buf.writeInt32LE(0, recBase + 0x40);
  buf.writeInt32LE(off3, recBase + 0x44);

  return buf;
}

function buildCanonicalManifestHash(manifest) {
  const core = {
    version: Number(manifest.version) || 1,
    txId: String(manifest.txId || ''),
    createdAt: Number(manifest.createdAt) || 0,
    totalReclaimedBytes: Number(manifest.totalReclaimedBytes) || 0,
    fileCount: Number(manifest.fileCount) || 0,
    policy: manifest.policy || null,
    entries: Array.isArray(manifest.entries) ? manifest.entries : []
  };
  return sha256Hex(Buffer.from(JSON.stringify(core), 'utf8'));
}

async function writeAgedFile(absPath, content, mtimeMs) {
  await fsp.mkdir(path.dirname(absPath), { recursive: true });
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(String(content), 'utf8');
  await fsp.writeFile(absPath, buf);
  if (Number.isFinite(mtimeMs)) {
    const dt = new Date(mtimeMs);
    await fsp.utimes(absPath, dt, dt);
  }
  return { size: buf.length, sha256: sha256Hex(buf) };
}

test('R28-03A: applyUnlock 与 applyUnlockAsync 幂等提前返回时自动自愈漂移的外部 JSON/JSONC 配置', async (t) => {
  if (process.platform !== 'win32' && process.platform !== 'darwin') {
    t.skip('仅在 win32/darwin 写入平台验证二进制补丁流程');
    return;
  }

  const tmpDir = createTempDirSync(t, 'r28-03a-');
  const binPath = path.join(tmpDir, 'language_server_windows_x64.exe');
  const backupDir = path.join(tmpDir, 'backup');
  const homeDir = path.join(tmpDir, 'home');
  const stateDir = path.join(tmpDir, 'state');

  fs.writeFileSync(binPath, createMockPeBinary({ variant: '256k', withDefaultSite: true }));

  const cfgPath = path.join(homeDir, '.gemini', 'config', 'config.json');
  const cliSettingsPath = path.join(homeDir, '.gemini', 'antigravity-cli', 'settings.json');
  const modeFilePath = path.join(stateDir, 'context-mode.json');
  fs.mkdirSync(path.dirname(cliSettingsPath), { recursive: true });
  fs.writeFileSync(cliSettingsPath, '{\n  "theme": "dark",\n  "contextWindow": "256K",\n}\n', 'utf8');

  const commonOpts = {
    targetPath: binPath,
    backupDir,
    homeDir,
    stateDir,
    syncConfigFiles: true,
    skipProcessCheck: true,
    useMainThread: true
  };

  const firstFixed = applyUnlock({ ...commonOpts, mode: 'fixed', limitTokens: 512000 });
  assert.equal(firstFixed.ok, true);
  assert.equal(JSON.parse(fs.readFileSync(cfgPath, 'utf8')).contextWindow, '512K');
  assert.equal(JSON.parse(fs.readFileSync(cliSettingsPath, 'utf8')).contextWindow, '512K');

  fs.writeFileSync(cfgPath, '{\n  "customKey": 1,\n  "contextWindow": "256K",\n}\n', 'utf8');
  fs.writeFileSync(cliSettingsPath, '{\n  "theme": "dark",\n  "contextWindow": "128K",\n}\n', 'utf8');
  fs.writeFileSync(modeFilePath, JSON.stringify({ mode: '256k', effectiveMode: 'default', limitTokens: null }), 'utf8');

  const syncIdemFixed = applyUnlock({ ...commonOpts, mode: 'fixed', limitTokens: 512000 });
  assert.equal(syncIdemFixed.ok, true);
  assert.equal(syncIdemFixed.alreadyMatched, true);
  assert.ok(Array.isArray(syncIdemFixed.syncedConfigs) && syncIdemFixed.syncedConfigs.length >= 3);
  assert.equal(JSON.parse(fs.readFileSync(cfgPath, 'utf8')).contextWindow, '512K');
  assert.equal(JSON.parse(fs.readFileSync(cfgPath, 'utf8')).customKey, 1);
  assert.equal(JSON.parse(fs.readFileSync(cliSettingsPath, 'utf8')).contextWindow, '512K');
  assert.equal(JSON.parse(fs.readFileSync(modeFilePath, 'utf8')).effectiveMode, 'fixed');
  assert.equal(JSON.parse(fs.readFileSync(modeFilePath, 'utf8')).limitTokens, 512000);

  fs.writeFileSync(cfgPath, '{\n  "contextWindow": "999K",\n}\n', 'utf8');
  fs.writeFileSync(modeFilePath, JSON.stringify({ mode: '256k', effectiveMode: 'default' }), 'utf8');

  const asyncIdemFixed = await applyUnlockAsync({ ...commonOpts, mode: 'fixed', limitTokens: 512000 });
  assert.equal(asyncIdemFixed.ok, true);
  assert.equal(asyncIdemFixed.alreadyMatched, true);
  assert.ok(Array.isArray(asyncIdemFixed.syncedConfigs) && asyncIdemFixed.syncedConfigs.length >= 3);
  assert.equal(JSON.parse(fs.readFileSync(cfgPath, 'utf8')).contextWindow, '512K');
  assert.equal(JSON.parse(fs.readFileSync(modeFilePath, 'utf8')).limitTokens, 512000);

  const switchDyn = await applyUnlockAsync({ ...commonOpts, mode: 'dynamic' });
  assert.equal(switchDyn.ok, true);
  fs.writeFileSync(cfgPath, '{\n  "contextWindow": "512K",\n}\n', 'utf8');
  fs.writeFileSync(modeFilePath, JSON.stringify({ mode: '512k', effectiveMode: 'fixed', limitTokens: 512000 }), 'utf8');

  const asyncIdemDyn = await applyUnlockAsync({ ...commonOpts, mode: 'dynamic' });
  assert.equal(asyncIdemDyn.ok, true);
  assert.equal(asyncIdemDyn.alreadyMatched, true);
  assert.equal(JSON.parse(fs.readFileSync(cfgPath, 'utf8')).contextWindow, undefined);
  assert.equal(JSON.parse(fs.readFileSync(modeFilePath, 'utf8')).effectiveMode, 'dynamic');

  const restored = restoreUnlock(commonOpts);
  assert.equal(restored.ok, true);
  fs.writeFileSync(cfgPath, '{\n  "contextWindow": "512K",\n}\n', 'utf8');
  fs.writeFileSync(modeFilePath, JSON.stringify({ mode: '512k', effectiveMode: 'fixed', limitTokens: 512000 }), 'utf8');

  const repeatRestoreSync = restoreUnlock(commonOpts);
  assert.equal(repeatRestoreSync.ok, true);
  assert.equal(repeatRestoreSync.alreadyRestored, true);
  assert.ok(Array.isArray(repeatRestoreSync.syncedConfigs) && repeatRestoreSync.syncedConfigs.length >= 3);
  assert.equal(JSON.parse(fs.readFileSync(cfgPath, 'utf8')).contextWindow, undefined);
  assert.equal(readExternalContextConfig({ homeDir, stateDir }).contextModeBridge.effectiveMode, 'default');

  fs.writeFileSync(cfgPath, '{\n  "contextWindow": "512K",\n}\n', 'utf8');
  const repeatRestoreAsync = await restoreUnlockAsync(commonOpts);
  assert.equal(repeatRestoreAsync.ok, true);
  assert.equal(repeatRestoreAsync.alreadyRestored, true);
  assert.ok(Array.isArray(repeatRestoreAsync.syncedConfigs) && repeatRestoreAsync.syncedConfigs.length >= 3);
  assert.equal(JSON.parse(fs.readFileSync(cfgPath, 'utf8')).contextWindow, undefined);
});

test('R28-03B: 128K 变体宿主同步与异步 default 幂等返回优先读取 gate3a.origLimit 且自动自愈外部配置', async (t) => {
  if (process.platform !== 'win32' && process.platform !== 'darwin') {
    t.skip('仅在 win32/darwin 写入平台验证二进制补丁流程');
    return;
  }

  const tmpDir = createTempDirSync(t, 'r28-03b-');
  const bin128Path = path.join(tmpDir, 'agy.exe');
  const bin256Path = path.join(tmpDir, 'language_server_windows_x64.exe');
  const backupDir128 = path.join(tmpDir, 'bak128');
  const backupDir256 = path.join(tmpDir, 'bak256');
  const homeDir = path.join(tmpDir, 'home');
  const stateDir = path.join(tmpDir, 'state');

  fs.writeFileSync(bin128Path, createMockPeBinary({ variant: '128k', withDefaultSite: false }));
  fs.writeFileSync(bin256Path, createMockPeBinary({ variant: '256k', withDefaultSite: true }));

  const cfgPath = path.join(homeDir, '.gemini', 'config', 'config.json');
  fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
  fs.writeFileSync(cfgPath, JSON.stringify({ contextWindow: '512K' }), 'utf8');

  const syncRes128 = applyUnlock({
    targetPath: bin128Path,
    backupDir: backupDir128,
    homeDir,
    stateDir,
    syncConfigFiles: true,
    skipProcessCheck: true,
    mode: 'default'
  });
  assert.equal(syncRes128.ok, true);
  assert.equal(syncRes128.alreadyMatched, true);
  assert.equal(syncRes128.alreadyRestored, true);
  assert.equal(syncRes128.configuredLimitTokens, 128000);
  assert.equal(JSON.parse(fs.readFileSync(cfgPath, 'utf8')).contextWindow, undefined);

  fs.writeFileSync(cfgPath, JSON.stringify({ contextWindow: '512K' }), 'utf8');

  const asyncRes128 = await applyUnlockAsync({
    targetPath: bin128Path,
    backupDir: backupDir128,
    homeDir,
    stateDir,
    syncConfigFiles: true,
    skipProcessCheck: true,
    useMainThread: true,
    mode: 'default'
  });
  assert.equal(asyncRes128.ok, true);
  assert.equal(asyncRes128.alreadyMatched, true);
  assert.equal(asyncRes128.alreadyRestored, true);
  assert.equal(asyncRes128.configuredLimitTokens, 128000);
  assert.equal(JSON.parse(fs.readFileSync(cfgPath, 'utf8')).contextWindow, undefined);

  const asyncRes256 = await applyUnlockAsync({
    targetPath: bin256Path,
    backupDir: backupDir256,
    homeDir,
    stateDir,
    syncConfigFiles: true,
    skipProcessCheck: true,
    useMainThread: true,
    mode: 'default'
  });
  assert.equal(asyncRes256.ok, true);
  assert.equal(asyncRes256.alreadyMatched, true);
  assert.equal(asyncRes256.configuredLimitTokens, DEFAULT_CHECKPOINT_TOKENS);
});

test('R28-03C: synthesizeAnalysisStatus 路径缓存键仅在 win32/darwin 转小写，Linux 保持大小写敏感', () => {
  const basePatchTime = Date.UTC(2026, 11, 20, 10, 0, 0);
  const procStartAfter = basePatchTime + 60 * 1000;
  const sha = 'a'.repeat(64);
  const targetUpper = path.resolve(path.join(os.tmpdir(), 'AntigravityDir', 'LanguageServer'));
  const targetLower = path.resolve(path.join(os.tmpdir(), 'antigravitydir', 'languageserver'));

  assert.notEqual(
    normalizeUnlockStaticCacheKey(targetUpper, 'linux'),
    normalizeUnlockStaticCacheKey(targetLower, 'linux')
  );
  assert.equal(
    normalizeUnlockStaticCacheKey(targetUpper, 'win32'),
    normalizeUnlockStaticCacheKey(targetLower, 'win32')
  );
  assert.equal(
    normalizeUnlockStaticCacheKey(targetUpper, 'darwin'),
    normalizeUnlockStaticCacheKey(targetLower, 'darwin')
  );

  const sharedInput = {
    gate3a: { status: 'patched', mode: 'fixed', limit: 512000 },
    gate3b: { status: 'patched' },
    proc: { isRunning: true, locked: false, pid: 4321, path: targetLower, startTimeMs: procStartAfter },
    manifest: { targetPath: targetLower, patchedSha256: sha, patchedAt: new Date(basePatchTime).toISOString() },
    stats: { mtimeMs: basePatchTime },
    target: targetUpper,
    currentSha256: sha,
    observedBudget: 0
  };

  const linuxMismatch = synthesizeAnalysisStatus({ ...sharedInput, platform: 'linux' });
  assert.equal(linuxMismatch.restartDetected, null);
  assert.equal(linuxMismatch.overallStatus, 'patched_runtime_unconfirmed');

  const linuxExact = synthesizeAnalysisStatus({
    ...sharedInput,
    proc: { ...sharedInput.proc, path: targetUpper },
    manifest: { ...sharedInput.manifest, targetPath: targetUpper },
    platform: 'linux'
  });
  assert.equal(linuxExact.restartDetected, true);
  assert.equal(linuxExact.overallStatus, 'patched_loaded');

  const winMatch = synthesizeAnalysisStatus({ ...sharedInput, platform: 'win32' });
  assert.equal(winMatch.restartDetected, true);
  assert.equal(winMatch.overallStatus, 'patched_loaded');

  const darwinMatch = synthesizeAnalysisStatus({ ...sharedInput, platform: 'darwin' });
  assert.equal(darwinMatch.restartDetected, true);
  assert.equal(darwinMatch.overallStatus, 'patched_loaded');
});

test('R28-04A: restoreReclaimedStorage 仅允许 committed/partial 还原，拒绝 staging 残留并防止覆盖新文件，listReclaimTransactions 同步过滤与标记', async (t) => {
  const tmpRoot = await createTempDirAsync(t, 'r28-04a-');
  const appDataDir = path.join(tmpRoot, 'appdata');
  const stateDir = path.join(tmpRoot, 'state');
  const nowMs = Date.UTC(2026, 11, 25, 12, 0, 0);
  const expiredMtime = nowMs - 10 * 24 * 60 * 60 * 1000;

  const cid = 'conv-staging-guard-01';
  const sessionDir = path.join(appDataDir, 'brain', cid);
  const liveFilePath = path.join(sessionDir, 'scratch', 'active-work.log');
  const staleContent = 'old-staging-snapshot-content';
  const newerContent = 'user-updated-newer-content-must-not-be-overwritten';

  await writeAgedFile(liveFilePath, newerContent, nowMs);

  const scanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir,
    persistThrottleMs: 0
  });
  const vaultRoot = storageStats.resolveVaultRootDir({ stateDir }, appDataDir);

  const createSyntheticTx = async (txId, state, payloadStr, createdAt) => {
    const txDir = path.join(vaultRoot, txId);
    const blobsDir = path.join(txDir, 'blobs');
    await fsp.mkdir(blobsDir, { recursive: true });
    const rawBuf = Buffer.from(payloadStr, 'utf8');
    const compressed = await gzipAsync(rawBuf);
    const blobFile = 'blob_00001.gz';
    await fsp.writeFile(path.join(blobsDir, blobFile), compressed);

    const entry = {
      index: 1,
      conversationId: cid,
      appDataDir,
      sessionDir,
      relPath: 'scratch/active-work.log',
      originalPath: liveFilePath,
      blobFile,
      size: rawBuf.length,
      mtimeMs: expiredMtime,
      tempKind: 'scratch',
      sha256: sha256Hex(rawBuf)
    };
    const manifestBase = {
      version: 1,
      txId,
      createdAt,
      restoredAt: null,
      totalReclaimedBytes: rawBuf.length,
      fileCount: 1,
      policy: storageStats.normalizeReclaimPolicy({ nowMs }),
      entries: [entry]
    };
    if (state !== undefined) {
      manifestBase.state = state;
    }
    const manifest = {
      ...manifestBase,
      manifestHash: buildCanonicalManifestHash(manifestBase)
    };
    await fsp.writeFile(path.join(txDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  };

  const stagingTxId = 'tx_1735000001000_aaaa1111';
  const invalidStateTxId = 'tx_1735000002000_bbbb2222';
  const missingStateTxId = 'tx_1735000003000_cccc3333';
  const partialTxId = 'tx_1735000004000_dddd4444';

  await createSyntheticTx(stagingTxId, 'staging', staleContent, nowMs - 4000);
  await createSyntheticTx(invalidStateTxId, 'aborted', staleContent, nowMs - 3000);
  await createSyntheticTx(missingStateTxId, undefined, staleContent, nowMs - 2000);
  await createSyntheticTx(partialTxId, 'partial', 'partial-restorable-payload', nowMs - 1000);

  const stagingRestore = await scanner.restoreReclaimedStorage(stagingTxId);
  assert.equal(stagingRestore.ok, false);
  assert.equal(stagingRestore.errorCode, 'TX_STATE_STAGING_NOT_RESTORABLE');
  assert.equal(stagingRestore.state, 'staging');
  assert.equal(await fsp.readFile(liveFilePath, 'utf8'), newerContent);

  const invalidRestore = await scanner.restoreReclaimedStorage(invalidStateTxId);
  assert.equal(invalidRestore.ok, false);
  assert.equal(invalidRestore.errorCode, 'TX_STATE_NOT_RESTORABLE');
  assert.equal(await fsp.readFile(liveFilePath, 'utf8'), newerContent);

  const missingRestore = await scanner.restoreReclaimedStorage(missingStateTxId);
  assert.equal(missingRestore.ok, false);
  assert.equal(missingRestore.errorCode, 'TX_STATE_NOT_RESTORABLE');
  assert.equal(await fsp.readFile(liveFilePath, 'utf8'), newerContent);

  const defaultList = await scanner.listReclaimTransactions();
  assert.deepEqual(defaultList.map((item) => item.txId), [partialTxId]);
  assert.equal(defaultList[0].state, 'partial');
  assert.equal(defaultList[0].restorable, true);
  assert.equal(defaultList[0].uncommittedResidual, false);

  const fullList = await scanner.listReclaimTransactions({ includeStaging: true });
  const byId = new Map(fullList.map((item) => [item.txId, item]));
  assert.equal(byId.get(stagingTxId).state, 'staging');
  assert.equal(byId.get(stagingTxId).restorable, false);
  assert.equal(byId.get(stagingTxId).uncommittedResidual, true);
  assert.equal(byId.get(missingStateTxId).state, 'unknown');
  assert.equal(byId.get(missingStateTxId).restorable, false);

  await fsp.unlink(liveFilePath);
  const partialRestore = await scanner.restoreReclaimedStorage(partialTxId);
  assert.equal(partialRestore.ok, true);
  assert.equal(partialRestore.restoredFileCount, 1);
  assert.equal(await fsp.readFile(liveFilePath, 'utf8'), 'partial-restorable-payload');
});

test('R28-04B: gunzipAsync 启用 maxOutputLength 防护阻断异常膨胀压缩块与超上限声明，同时兼容空文件还原', async (t) => {
  const tmpRoot = await createTempDirAsync(t, 'r28-04b-');
  const appDataDir = path.join(tmpRoot, 'appdata');
  const stateDir = path.join(tmpRoot, 'state');
  const nowMs = Date.UTC(2026, 11, 25, 13, 0, 0);
  const expiredMtime = nowMs - 10 * 24 * 60 * 60 * 1000;

  const cid = 'conv-gunzip-bomb-guard';
  const sessionDir = path.join(appDataDir, 'brain', cid);
  const targetFile = path.join(sessionDir, 'scratch', 'small.log');
  await writeAgedFile(targetFile, 'small-legit-payload-64-bytes-padded-0123456789012345678901234567', expiredMtime);

  const scanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir,
    persistThrottleMs: 0
  });

  const reclaimRes = await scanner.reclaimSessionTempStorage({
    confirmed: true,
    nowMs,
    conversationIds: [cid]
  });
  assert.equal(reclaimRes.ok, true);
  assert.equal(reclaimRes.deletedFileCount, 1);
  assert.equal(fs.existsSync(targetFile), false);

  const vaultRoot = storageStats.resolveVaultRootDir({ stateDir }, appDataDir);
  const blobPath = path.join(vaultRoot, reclaimRes.txId, 'blobs', 'blob_00001.gz');
  const bombPlainBuf = Buffer.alloc(8 * 1024 * 1024, 0);
  const bombCompressed = await gzipAsync(bombPlainBuf);
  assert.ok(bombCompressed.length < 32 * 1024);
  await fsp.writeFile(blobPath, bombCompressed);

  const bombRestore = await scanner.restoreReclaimedStorage(reclaimRes.txId);
  assert.equal(bombRestore.ok, false);
  assert.equal(bombRestore.errorCode, 'BLOB_DECOMPRESS_LIMIT_EXCEEDED');
  assert.equal(fs.existsSync(targetFile), false);

  const txIdOversize = 'tx_1735000005000_eeee5555';
  const txOversizeDir = path.join(vaultRoot, txIdOversize);
  await fsp.mkdir(path.join(txOversizeDir, 'blobs'), { recursive: true });
  const legitBuf = Buffer.alloc(2048, 0x41);
  await fsp.writeFile(path.join(txOversizeDir, 'blobs', 'blob_00001.gz'), await gzipAsync(legitBuf));
  const oversizeManifestBase = {
    version: 1,
    txId: txIdOversize,
    state: 'committed',
    createdAt: nowMs - 500,
    restoredAt: null,
    totalReclaimedBytes: legitBuf.length,
    fileCount: 1,
    policy: storageStats.normalizeReclaimPolicy({ nowMs }),
    entries: [{
      index: 1,
      conversationId: cid,
      appDataDir,
      sessionDir,
      relPath: 'scratch/oversize.log',
      originalPath: path.join(sessionDir, 'scratch', 'oversize.log'),
      blobFile: 'blob_00001.gz',
      size: legitBuf.length,
      mtimeMs: expiredMtime,
      tempKind: 'scratch',
      sha256: sha256Hex(legitBuf)
    }]
  };
  await fsp.writeFile(
    path.join(txOversizeDir, 'manifest.json'),
    JSON.stringify({ ...oversizeManifestBase, manifestHash: buildCanonicalManifestHash(oversizeManifestBase) }, null, 2),
    'utf8'
  );

  const capBlocked = await scanner.restoreReclaimedStorage(txIdOversize, { maxRestoreBlobBytes: 1024 });
  assert.equal(capBlocked.ok, false);
  assert.equal(capBlocked.errorCode, 'BLOB_DECOMPRESS_LIMIT_EXCEEDED');

  const txIdEmpty = 'tx_1735000006000_ffff6666';
  const txEmptyDir = path.join(vaultRoot, txIdEmpty);
  await fsp.mkdir(path.join(txEmptyDir, 'blobs'), { recursive: true });
  const emptyBuf = Buffer.alloc(0);
  await fsp.writeFile(path.join(txEmptyDir, 'blobs', 'blob_00001.gz'), await gzipAsync(emptyBuf));
  const emptyTarget = path.join(sessionDir, 'scratch', 'empty.log');
  const emptyManifestBase = {
    version: 1,
    txId: txIdEmpty,
    state: 'committed',
    createdAt: nowMs - 100,
    restoredAt: null,
    totalReclaimedBytes: 0,
    fileCount: 1,
    policy: storageStats.normalizeReclaimPolicy({ nowMs }),
    entries: [{
      index: 1,
      conversationId: cid,
      appDataDir,
      sessionDir,
      relPath: 'scratch/empty.log',
      originalPath: emptyTarget,
      blobFile: 'blob_00001.gz',
      size: 0,
      mtimeMs: expiredMtime,
      tempKind: 'scratch',
      sha256: sha256Hex(emptyBuf)
    }]
  };
  await fsp.writeFile(
    path.join(txEmptyDir, 'manifest.json'),
    JSON.stringify({ ...emptyManifestBase, manifestHash: buildCanonicalManifestHash(emptyManifestBase) }, null, 2),
    'utf8'
  );

  const emptyRestore = await scanner.restoreReclaimedStorage(txIdEmpty);
  assert.equal(emptyRestore.ok, true);
  assert.equal(emptyRestore.restoredFileCount, 1);
  assert.equal(emptyRestore.restoredBytes, 0);
  assert.equal((await fsp.readFile(emptyTarget)).length, 0);
});
