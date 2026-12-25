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
const configSync = require('../lib/meter-config-sync.js');
const starBadgeMod = require('../lib/meter-star-badge.js');

function sha256Hex(bufOrStr) {
  return crypto.createHash('sha256').update(bufOrStr).digest('hex');
}

async function createTempRootAsync(t, prefix = 'acv-w26-pro6-') {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), prefix));
  t.after(async () => {
    await fsp.rm(dir, { recursive: true, force: true });
  });
  return dir;
}

function createTempRootSync(t, prefix = 'acv-w26-pro6-cfg-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { }
  });
  return dir;
}

function writeJsonSync(filePath, obj) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(obj, null, 2) + '\n', 'utf8');
}

function readJsonSync(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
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

async function appendPreservingParentMtime(filePath, extraBytes, fillChar = 'X') {
  const parentDir = path.dirname(filePath);
  const parentBefore = await fsp.stat(parentDir);
  await fsp.appendFile(filePath, Buffer.alloc(extraBytes, fillChar));
  await fsp.utimes(parentDir, parentBefore.atime, parentBefore.mtime);
}

test('R26-12A: NTFS 父目录 mtimeMs 不变时冷会话顶层文件即时刷新、普通子目录短复核周期刷新且无改动零 readdir', async (t) => {
  const tmpRoot = await createTempRootAsync(t, 'r26-12a-');
  const appDataDir = path.join(tmpRoot, 'appdata');
  const stateDir = path.join(tmpRoot, 'state');
  const nowMs = Date.UTC(2026, 11, 25, 12, 0, 0);
  const coldMtime = nowMs - 8 * 24 * 60 * 60 * 1000;

  const cid = 'conv-ntfs-cold-growth';
  const topNote = path.join(appDataDir, 'brain', cid, 'notes.md');
  const artifactDoc = path.join(appDataDir, 'brain', cid, 'artifacts', 'report.md');
  const mediaPic = path.join(appDataDir, 'brain', cid, '.user_uploaded', 'diagram.png');

  await writeAgedFile(topNote, 2000, coldMtime, 0x31);
  await writeAgedFile(artifactDoc, 4000, coldMtime, 0x32);
  await writeAgedFile(mediaPic, 8000, coldMtime, 0x33);

  const scanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir,
    persistThrottleMs: 0,
    dirRevalidateMs: 15000
  });

  const first = await scanner.scanAllSessionsStorage({ nowMs, persistNow: true });
  assert.equal(first.ok, true);
  assert.equal(first.sessionById[cid].totalBytes, 14000);
  assert.equal(first.sessionById[cid].artifactOtherBytes, 6000);
  assert.equal(first.sessionById[cid].mediaBytes, 8000);

  const second = await scanner.scanAllSessionsStorage({ nowMs });
  assert.equal(second.metrics.readdirCount, 0);
  assert.equal(second.sessionById[cid].fromCache, true);

  await appendPreservingParentMtime(topNote, 1500, 'T');
  const afterTopAppend = await scanner.scanAllSessionsStorage({ nowMs });
  assert.equal(afterTopAppend.sessionById[cid].totalBytes, 15500);
  assert.equal(afterTopAppend.sessionById[cid].artifactOtherBytes, 7500);
  assert.equal(afterTopAppend.sessionById[cid].fromCache, false);

  const afterTopStable = await scanner.scanAllSessionsStorage({ nowMs });
  assert.equal(afterTopStable.metrics.readdirCount, 0);
  assert.equal(afterTopStable.sessionById[cid].fromCache, true);
  assert.equal(afterTopStable.sessionById[cid].totalBytes, 15500);

  await appendPreservingParentMtime(artifactDoc, 2500, 'A');
  await appendPreservingParentMtime(mediaPic, 3500, 'M');

  const afterRevalidateWindow = await scanner.scanAllSessionsStorage({ nowMs: nowMs + 16000 });
  assert.equal(afterRevalidateWindow.sessionById[cid].totalBytes, 21500);
  assert.equal(afterRevalidateWindow.sessionById[cid].artifactOtherBytes, 10000);
  assert.equal(afterRevalidateWindow.sessionById[cid].mediaBytes, 11500);
  assert.equal(afterRevalidateWindow.sessionById[cid].fromCache, false);

  const stableAgain = await scanner.scanAllSessionsStorage({ nowMs: nowMs + 16000 });
  assert.equal(stableAgain.metrics.readdirCount, 0);
  assert.equal(stableAgain.sessionById[cid].fromCache, true);
  assert.equal(stableAgain.sessionById[cid].totalBytes, 21500);
});

test('R26-12B: reclaimSessionTempStorage 与 restoreReclaimedStorage 跨实例共享同一 vault 互斥锁防并发撕裂', async (t) => {
  const tmpRoot = await createTempRootAsync(t, 'r26-12b-');
  const appDataDir = path.join(tmpRoot, 'appdata');
  const stateDir = path.join(tmpRoot, 'state');
  const otherStateDir = path.join(tmpRoot, 'state-other');
  const nowMs = Date.UTC(2026, 11, 25, 13, 0, 0);
  const expiredMtime = nowMs - 10 * 24 * 60 * 60 * 1000;

  const cid1 = 'conv-vault-mutex-1';
  const cid2 = 'conv-vault-mutex-2';
  const file1 = path.join(appDataDir, 'brain', cid1, 'scratch', 'first.log');
  const file2 = path.join(appDataDir, 'brain', cid2, 'scratch', 'second.log');
  const meta1 = await writeAgedFile(file1, 'first-payload-bytes', expiredMtime);
  await writeAgedFile(file2, 'second-payload-bytes', expiredMtime);

  const baseScanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir,
    persistThrottleMs: 0
  });
  const seedReclaim = await baseScanner.reclaimSessionTempStorage({
    confirmed: true,
    nowMs,
    conversationIds: [cid1]
  });
  assert.equal(seedReclaim.ok, true);
  assert.equal(fs.existsSync(file1), false);

  let releaseReclaimGate = null;
  let signalReclaimEntered = null;
  const reclaimEntered = new Promise((resolve) => { signalReclaimEntered = resolve; });
  const reclaimGate = new Promise((resolve) => { releaseReclaimGate = resolve; });

  const slowReclaimFs = {
    existsSync: fs.existsSync,
    promises: {
      ...fs.promises,
      readFile: async (p, ...rest) => {
        if (path.resolve(String(p)) === path.resolve(file2)) {
          signalReclaimEntered();
          await reclaimGate;
        }
        return fs.promises.readFile(p, ...rest);
      }
    }
  };

  const scannerA = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir,
    fs: slowReclaimFs,
    persistThrottleMs: 0
  });
  const scannerB = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir,
    persistThrottleMs: 0
  });

  const reclaimPromise = scannerA.reclaimSessionTempStorage({
    confirmed: true,
    nowMs,
    conversationIds: [cid2]
  });
  await reclaimEntered;

  const blockedRestore = await scannerB.restoreReclaimedStorage(seedReclaim.txId);
  assert.equal(blockedRestore.ok, false);
  assert.equal(blockedRestore.errorCode, 'VAULT_OPERATION_IN_PROGRESS');
  assert.equal(blockedRestore.activeOperation, 'reclaim');
  assert.equal(fs.existsSync(file1), false);

  const isolatedVaultScanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir: otherStateDir,
    persistThrottleMs: 0
  });
  const otherVaultRes = await isolatedVaultScanner.reclaimSessionTempStorage({
    confirmed: true,
    nowMs,
    conversationIds: ['conv-nonexistent-isolated']
  });
  assert.equal(otherVaultRes.ok, true);

  releaseReclaimGate();
  const reclaimDone = await reclaimPromise;
  assert.equal(reclaimDone.ok, true);
  assert.equal(fs.existsSync(file2), false);

  let releaseRestoreGate = null;
  let signalRestoreEntered = null;
  const restoreEntered = new Promise((resolve) => { signalRestoreEntered = resolve; });
  const restoreGate = new Promise((resolve) => { releaseRestoreGate = resolve; });

  const slowRestoreFs = {
    existsSync: fs.existsSync,
    promises: {
      ...fs.promises,
      readFile: async (p, ...rest) => {
        if (String(p).endsWith('.gz')) {
          signalRestoreEntered();
          await restoreGate;
        }
        return fs.promises.readFile(p, ...rest);
      }
    }
  };

  const scannerC = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir,
    fs: slowRestoreFs,
    persistThrottleMs: 0
  });

  const file3 = path.join(appDataDir, 'brain', 'conv-vault-mutex-3', 'scratch', 'third.log');
  await writeAgedFile(file3, 'third-payload-bytes', expiredMtime);

  const restorePromise = scannerC.restoreReclaimedStorage(seedReclaim.txId);
  await restoreEntered;

  const blockedReclaim = await scannerB.reclaimSessionTempStorage({
    confirmed: true,
    nowMs,
    conversationIds: ['conv-vault-mutex-3']
  });
  assert.equal(blockedReclaim.ok, false);
  assert.equal(blockedReclaim.errorCode, 'VAULT_OPERATION_IN_PROGRESS');
  assert.equal(blockedReclaim.activeOperation, 'restore');
  assert.equal(fs.existsSync(file3), true);

  releaseRestoreGate();
  const restoreDone = await restorePromise;
  assert.equal(restoreDone.ok, true);
  assert.equal(sha256Hex(await fsp.readFile(file1)), meta1.sha256);

  const followUpReclaim = await scannerB.reclaimSessionTempStorage({
    confirmed: true,
    nowMs,
    conversationIds: ['conv-vault-mutex-3']
  });
  assert.equal(followUpReclaim.ok, true);
  assert.equal(fs.existsSync(file3), false);
});

test('R26-12C: Vault 文件级锁阻断跨进程活跃操作并自动清理过期或死进程陈旧锁', async (t) => {
  const tmpRoot = await createTempRootAsync(t, 'r26-12c-');
  const appDataDir = path.join(tmpRoot, 'appdata');
  const stateDir = path.join(tmpRoot, 'state');
  const nowMs = Date.UTC(2026, 11, 25, 14, 0, 0);
  const expiredMtime = nowMs - 10 * 24 * 60 * 60 * 1000;

  const cid = 'conv-file-lock-01';
  const scratchFile = path.join(appDataDir, 'brain', cid, 'scratch', 'item.tmp');
  await writeAgedFile(scratchFile, 'file-lock-payload', expiredMtime);

  const scanner = storageStats.createSessionStorageScanner({
    appDataDir,
    stateDir,
    persistThrottleMs: 0
  });
  const vaultRoot = storageStats.resolveVaultRootDir({ stateDir }, appDataDir);
  const lockFilePath = storageStats.resolveVaultLockFilePath(vaultRoot);
  await fsp.mkdir(path.dirname(lockFilePath), { recursive: true });

  await fsp.writeFile(lockFilePath, JSON.stringify({
    version: 1,
    pid: process.pid,
    op: 'restore',
    txId: 'tx_1735000000000_abcdef01',
    nonce: 'external-live-nonce',
    createdAtMs: Date.now()
  }), 'utf8');

  const blockedByFileLock = await scanner.reclaimSessionTempStorage({
    confirmed: true,
    nowMs,
    conversationIds: [cid]
  });
  assert.equal(blockedByFileLock.ok, false);
  assert.equal(blockedByFileLock.errorCode, 'VAULT_OPERATION_IN_PROGRESS');
  assert.equal(blockedByFileLock.activeOperation, 'restore');
  assert.equal(fs.existsSync(lockFilePath), true);
  assert.equal(fs.existsSync(scratchFile), true);

  await fsp.writeFile(lockFilePath, JSON.stringify({
    version: 1,
    pid: 99999999,
    op: 'reclaim',
    txId: null,
    nonce: 'dead-process-nonce',
    createdAtMs: Date.now() - 120000
  }), 'utf8');

  const recoveredReclaim = await scanner.reclaimSessionTempStorage({
    confirmed: true,
    nowMs,
    conversationIds: [cid],
    vaultLockStaleMs: 1000
  });
  assert.equal(recoveredReclaim.ok, true);
  assert.equal(recoveredReclaim.deletedFileCount, 1);
  assert.equal(fs.existsSync(scratchFile), false);
  assert.equal(fs.existsSync(lockFilePath), false);
});

test('R26-12D: atomicWriteJsonFile 与 atomicWriteTextFile 对 EPERM/EBUSY/EACCES 自动短暂退避重试并在耗尽后清理临时文件', (t) => {
  const tmpDir = createTempRootSync(t, 'r26-12d-');
  const jsonTarget = path.join(tmpDir, 'settings.json');
  const textTarget = path.join(tmpDir, 'backup.txt');

  const codes = ['EPERM', 'EBUSY', 'EACCES'];
  let jsonAttempts = 0;
  const transientJsonFs = {
    ...fs,
    renameSync(src, dst) {
      jsonAttempts += 1;
      if (jsonAttempts <= codes.length) {
        const err = new Error(`simulated ${codes[jsonAttempts - 1]}`);
        err.code = codes[jsonAttempts - 1];
        throw err;
      }
      return fs.renameSync(src, dst);
    }
  };

  const jsonRes = configSync.atomicWriteJsonFile(jsonTarget, { ok: true, seq: 1 }, {
    fs: transientJsonFs,
    renameRetryDelaysMs: [1, 1, 1]
  });
  assert.equal(jsonRes.ok, true);
  assert.equal(jsonAttempts, 4);
  assert.deepEqual(readJsonSync(jsonTarget), { ok: true, seq: 1 });
  assert.equal(fs.readdirSync(tmpDir).filter((n) => n.endsWith('.tmp')).length, 0);

  let textAttempts = 0;
  const transientTextFs = {
    ...fs,
    renameSync(src, dst) {
      textAttempts += 1;
      if (textAttempts <= 2) {
        const err = new Error('simulated EBUSY');
        err.code = 'EBUSY';
        throw err;
      }
      return fs.renameSync(src, dst);
    }
  };

  const textRes = configSync.atomicWriteTextFile(textTarget, 'hello-retry', {
    fs: transientTextFs,
    renameRetryDelaysMs: [1, 1]
  });
  assert.equal(textRes.ok, true);
  assert.equal(textAttempts, 3);
  assert.equal(fs.readFileSync(textTarget, 'utf8'), 'hello-retry');

  const alwaysFailFs = {
    ...fs,
    renameSync() {
      const err = new Error('persistent EPERM');
      err.code = 'EPERM';
      throw err;
    }
  };
  const failRes = configSync.atomicWriteJsonFile(jsonTarget, { ok: false }, {
    fs: alwaysFailFs,
    renameRetryDelaysMs: [1, 1]
  });
  assert.equal(failRes.ok, false);
  assert.equal(failRes.code, 'EPERM');
  assert.deepEqual(readJsonSync(jsonTarget), { ok: true, seq: 1 });
  assert.equal(fs.readdirSync(tmpDir).filter((n) => n.endsWith('.tmp')).length, 0);
});

test('R26-12E: 多文件配置包导入写盘中途抛错自动调用 restoreConfigSnapshot 原子回滚，零半新半旧撕裂态', (t) => {
  const stateDir = createTempRootSync(t, 'r26-12e-');
  const settingsPath = path.join(stateDir, 'custom_plan_v1.json');
  const modulesPath = path.join(stateDir, 'modules.json');
  const customPricingPath = path.join(stateDir, 'custom_pricing.json');
  const sessionTagsPath = path.join(stateDir, 'session_user_tags_v1.json');
  const accountsPath = path.join(stateDir, 'accounts_v1.json');

  const oldSettings = {
    version: '1.0.0',
    uiPreferences: { themeMode: 'dark', panelLanguage: 'zh-CN', marker: 'old-settings' }
  };
  const oldModules = {
    schemaVersion: 2,
    modules: { meter: { enabled: true }, proxy: { enabled: false } }
  };
  const oldPricing = {
    'model-old': { inputPerMillion: 1.0, outputPerMillion: 2.0 }
  };
  const oldAccounts = {
    version: 1,
    activeAccountEmail: 'old@example.com',
    accounts: [{ email: 'old@example.com', tier: 'pro' }]
  };

  writeJsonSync(settingsPath, oldSettings);
  writeJsonSync(modulesPath, oldModules);
  writeJsonSync(customPricingPath, oldPricing);
  writeJsonSync(accountsPath, oldAccounts);
  assert.equal(fs.existsSync(sessionTagsPath), false);

  const incomingBundle = {
    schema: configSync.CONFIG_BACKUP_SCHEMA,
    exportedAt: '2026-12-25T10:00:00.000Z',
    appVersion: '1.1.53',
    platform: process.platform,
    includesCredentials: true,
    encrypted: false,
    sections: ['settings', 'modulesConfig', 'userMetadata', 'credentials'],
    data: {
      settings: {
        version: '1.0.0',
        uiPreferences: { themeMode: 'light', panelLanguage: 'en-US', marker: 'new-settings' }
      },
      modulesConfig: {
        schemaVersion: 2,
        modules: { meter: { enabled: true }, proxy: { enabled: true, url: 'http://127.0.0.1:7890' } }
      },
      userMetadata: {
        sessionTags: { version: 1, tagsBySession: { 'conv-new': ['tag-a'] } },
        customPricing: { 'model-new': { inputPerMillion: 0.5, outputPerMillion: 1.5 } }
      },
      credentials: {
        accounts: {
          version: 1,
          activeAccountEmail: 'new@example.com',
          accounts: [{ email: 'new@example.com', tier: 'ultra' }]
        }
      }
    }
  };

  const accountsTargetNorm = path.resolve(accountsPath).toLowerCase();
  let accountsRenameAttempts = 0;
  const failOnAccountsFs = {
    ...fs,
    renameSync(src, dst) {
      if (path.resolve(String(dst)).toLowerCase() === accountsTargetNorm) {
        accountsRenameAttempts += 1;
        const err = new Error('EPERM locked accounts file');
        err.code = 'EPERM';
        throw err;
      }
      return fs.renameSync(src, dst);
    }
  };

  const importRes = configSync.importConfigBundle(incomingBundle, {
    stateDir,
    settingsPath,
    modulesPath,
    accountsPath,
    includeCredentials: true,
    fs: failOnAccountsFs,
    renameRetryDelaysMs: [1, 1]
  });

  assert.equal(importRes.ok, false);
  assert.equal(importRes.code, 'ERR_IMPORT_WRITE_FAILED');
  assert.ok(importRes.snapshotId);
  assert.equal(importRes.rolledBack, true);
  assert.equal(accountsRenameAttempts, 3);

  assert.deepEqual(readJsonSync(settingsPath), oldSettings);
  assert.deepEqual(readJsonSync(modulesPath), oldModules);
  assert.deepEqual(readJsonSync(customPricingPath), oldPricing);
  assert.deepEqual(readJsonSync(accountsPath), oldAccounts);
  assert.equal(fs.existsSync(sessionTagsPath), false);
});

test('R26-12F: 跨设备导入配置包保留本机通过 verifyStarBadgeWithSeal 校验的有效支持者徽章，同机有效印章允许恢复', (t) => {
  const stateDir = createTempRootSync(t, 'r26-12f-');
  const settingsPath = path.join(stateDir, 'custom_plan_v1.json');
  const localMachineOpts = {
    stateDir,
    settingsPath,
    hostname: 'WORKSTATION-LOCAL-A',
    osUsername: 'alice'
  };
  const localFp = starBadgeMod.computeMachineFingerprint(localMachineOpts);
  const remoteFp = starBadgeMod.computeMachineFingerprint({
    hostname: 'LAPTOP-REMOTE-B',
    osUsername: 'bob'
  });
  assert.notEqual(localFp, remoteFp);

  const localStarBadge = {
    username: 'LocalSupporter',
    claimed: true,
    badgeNumber: 128,
    tier: 'founder',
    starredAt: '2026-11-12T08:00:00.000Z',
    claimedAt: '2026-11-12T08:05:00.000Z',
    founderThemeActive: true,
    hideCornerProgress: false,
    cachedStars: 4200,
    cachedAt: 1798000000000,
    machineFingerprint: localFp
  };

  const sealWrite = starBadgeMod.writeMachineSeal(localStarBadge, localMachineOpts);
  assert.equal(sealWrite.ok, true);
  const initialVerify = starBadgeMod.verifyStarBadgeWithSeal(localStarBadge, localMachineOpts);
  assert.equal(initialVerify.sealValid, true);
  assert.equal(initialVerify.badge.claimed, true);

  writeJsonSync(settingsPath, {
    version: '1.1.0',
    uiPreferences: {
      themeMode: 'dark',
      panelLanguage: 'zh-CN',
      starBadge: localStarBadge
    }
  });

  const crossDeviceWithCredsBundle = {
    schema: configSync.CONFIG_BACKUP_SCHEMA,
    exportedAt: '2026-12-25T11:00:00.000Z',
    appVersion: '1.1.53',
    platform: process.platform,
    includesCredentials: true,
    encrypted: false,
    sections: ['settings'],
    data: {
      settings: {
        version: '1.1.0',
        uiPreferences: {
          themeMode: 'light',
          panelLanguage: 'ja-JP',
          starBadge: {
            username: 'RemoteDeviceUser',
            claimed: true,
            badgeNumber: 999,
            tier: 'founder',
            starredAt: '2026-12-01T00:00:00.000Z',
            claimedAt: '2026-12-01T00:01:00.000Z',
            founderThemeActive: false,
            machineFingerprint: remoteFp
          }
        }
      }
    }
  };

  const crossRes = configSync.importConfigBundle(crossDeviceWithCredsBundle, {
    ...localMachineOpts,
    includeCredentials: true
  });
  assert.equal(crossRes.ok, true);
  const afterCross = readJsonSync(settingsPath);
  assert.equal(afterCross.uiPreferences.themeMode, 'light');
  assert.equal(afterCross.uiPreferences.panelLanguage, 'ja-JP');
  assert.deepEqual(afterCross.uiPreferences.starBadge, localStarBadge);
  const afterCrossVerify = starBadgeMod.verifyStarBadgeWithSeal(afterCross.uiPreferences.starBadge, localMachineOpts);
  assert.equal(afterCrossVerify.sealValid, true);
  assert.equal(afterCrossVerify.badge.claimed, true);
  assert.equal(afterCrossVerify.badge.username, 'LocalSupporter');

  const spoofedFpBundle = {
    schema: configSync.CONFIG_BACKUP_SCHEMA,
    exportedAt: '2026-12-25T11:10:00.000Z',
    appVersion: '1.1.53',
    platform: process.platform,
    includesCredentials: true,
    encrypted: false,
    sections: ['settings'],
    data: {
      settings: {
        version: '1.1.0',
        uiPreferences: {
          themeMode: 'dark',
          starBadge: {
            username: 'ForgedIdentity',
            claimed: true,
            badgeNumber: 777,
            tier: 'founder',
            machineFingerprint: localFp
          }
        }
      }
    }
  };

  const spoofRes = configSync.importConfigBundle(spoofedFpBundle, {
    ...localMachineOpts,
    includeCredentials: true
  });
  assert.equal(spoofRes.ok, true);
  const afterSpoof = readJsonSync(settingsPath);
  assert.deepEqual(afterSpoof.uiPreferences.starBadge, localStarBadge);

  const missingBadgeBundle = {
    schema: configSync.CONFIG_BACKUP_SCHEMA,
    exportedAt: '2026-12-25T11:15:00.000Z',
    appVersion: '1.1.53',
    platform: process.platform,
    includesCredentials: true,
    encrypted: false,
    sections: ['settings'],
    data: {
      settings: {
        version: '1.1.0',
        uiPreferences: {
          themeMode: 'light'
        }
      }
    }
  };

  const missingRes = configSync.importConfigBundle(missingBadgeBundle, {
    ...localMachineOpts,
    includeCredentials: true
  });
  assert.equal(missingRes.ok, true);
  assert.deepEqual(readJsonSync(settingsPath).uiPreferences.starBadge, localStarBadge);

  const exportedNoCreds = configSync.exportConfigBundle({
    ...localMachineOpts,
    includeCredentials: false
  });
  assert.equal(exportedNoCreds.ok, true);
  assert.equal(exportedNoCreds.bundle.data.settings.uiPreferences.starBadge.machineFingerprint, undefined);

  const sameMachineUpdatedBadge = {
    ...localStarBadge,
    founderThemeActive: false,
    hideCornerProgress: true
  };
  const sameMachineBundle = {
    schema: configSync.CONFIG_BACKUP_SCHEMA,
    exportedAt: '2026-12-25T11:20:00.000Z',
    appVersion: '1.1.53',
    platform: process.platform,
    includesCredentials: true,
    encrypted: false,
    sections: ['settings'],
    data: {
      settings: {
        version: '1.1.0',
        uiPreferences: {
          themeMode: 'dark',
          starBadge: sameMachineUpdatedBadge
        }
      }
    }
  };

  const sameMachineRes = configSync.importConfigBundle(sameMachineBundle, {
    ...localMachineOpts,
    includeCredentials: true
  });
  assert.equal(sameMachineRes.ok, true);
  const afterSameMachine = readJsonSync(settingsPath);
  assert.deepEqual(afterSameMachine.uiPreferences.starBadge, sameMachineUpdatedBadge);
});
