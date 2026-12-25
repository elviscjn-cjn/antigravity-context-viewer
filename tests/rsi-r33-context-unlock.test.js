'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.AG_METER_TEST_MODE = '1';

const unlock = require('../lib/meter-context-unlock');

function sha256Hex(bufOrPath) {
  const buf = Buffer.isBuffer(bufOrPath) ? bufOrPath : fs.readFileSync(bufOrPath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function createTempDir(t, prefix = 'rsi-r33-unlock-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  });
  return dir;
}

function saveProcessEnv(keys) {
  const saved = new Map();
  for (const key of keys) {
    const has = process.env[key] !== undefined;
    saved.set(key, has ? String(process.env[key]) : undefined);
  }
  return () => {
    for (const [key, val] of saved.entries()) {
      if (val === undefined) delete process.env[key];
      else process.env[key] = val;
    }
  };
}

function createMockPe64GoBinary(options = {}) {
  const isPatched = options.isPatched === true;
  const peTimeDateStamp = options.peTimeDateStamp ?? 0x67330001;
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
  buf.writeUInt16LE(0x020b, opt);
  buf.writeBigUInt64LE(0x140000000n, opt + 24);
  buf.writeUInt32LE(peSizeOfImage >>> 0, opt + 56);

  const sect = opt + 0xf0;
  buf.write('.text\0\0\0', sect, 'ascii');
  buf.writeUInt32LE(0x1000, sect + 8);
  buf.writeUInt32LE(0x1000, sect + 12);
  buf.writeUInt32LE(0xe000, sect + 16);
  buf.writeUInt32LE(0x200, sect + 20);

  const textOff = 0x200;
  const clampOrig = Buffer.from('81fa00e80300be00e803000f42f2', 'hex');
  const clampPatch = Buffer.concat([Buffer.from('89d6', 'hex'), Buffer.alloc(12, 0x90)]);
  const defOrig = Buffer.from('c7400c00e80300', 'hex');

  const fn3aOff = textOff + 0x100;
  buf.set(isPatched ? clampPatch : clampOrig, fn3aOff + 0x20);
  buf.set(defOrig, fn3aOff + 0x60);

  const fn3bOff = textOff + 0x300;
  const callDisp = 0x500 - (0x300 + 0x10 + 5);
  buf[fn3bOff + 0x10] = 0xe8;
  buf.writeInt32LE(callDisp, fn3bOff + 0x11);
  buf[fn3bOff + 0x15] = 0x84;
  buf.writeUInt8(0xc0, fn3bOff + 0x16);
  if (isPatched) {
    buf.fill(0x90, fn3bOff + 0x17, fn3bOff + 0x19);
  } else {
    buf[fn3bOff + 0x17] = 0x75;
    buf[fn3bOff + 0x18] = 0x08;
  }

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
  buf.write(name1, fnstart, 'ascii');
  buf.write(name2, fnstart + name1.length, 'ascii');
  buf.write(name3, fnstart + name1.length + name2.length, 'ascii');

  const pclnArray = pclnBase + 0x400;
  const recBase = pclnBase + 0x800;

  buf.writeUInt32LE(0x100, pclnArray + 0);
  buf.writeUInt32LE(0x800 - 0x400, pclnArray + 4);
  buf.writeUInt32LE(0x300, pclnArray + 8);
  buf.writeInt32LE(0, recBase + 0);
  buf.writeInt32LE(0, recBase + 4);

  buf.writeUInt32LE(0x300, pclnArray + 8);
  buf.writeUInt32LE(0x820 - 0x400, pclnArray + 12);
  buf.writeUInt32LE(0x500, pclnArray + 16);
  buf.writeInt32LE(0, recBase + 0x20);
  buf.writeInt32LE(name1.length, recBase + 0x24);

  buf.writeUInt32LE(0x500, pclnArray + 16);
  buf.writeUInt32LE(0x840 - 0x400, pclnArray + 20);
  buf.writeUInt32LE(0x700, pclnArray + 24);
  buf.writeInt32LE(0, recBase + 0x40);
  buf.writeInt32LE(name1.length + name2.length, recBase + 0x44);

  return buf;
}

function flipPathCaseVariant(filePath) {
  const parsed = path.parse(path.resolve(filePath));
  const flipSegment = (seg) => seg.split('').map((ch) => {
    const upper = ch.toUpperCase();
    const lower = ch.toLowerCase();
    if (upper === lower) return ch;
    return ch === upper ? lower : upper;
  }).join('');
  return path.join(parsed.dir, flipSegment(parsed.base));
}

test('R33-03A: captureEnvSnapshot 与 applyWorkerEnvSnapshot 完整同步隔离变量、删除缺失旧键并在完成后精确还原', () => {
  const requiredKeys = [
    'LOCALAPPDATA',
    'APPDATA',
    'HOME',
    'USERPROFILE',
    'XDG_STATE_HOME',
    'XDG_CONFIG_HOME',
    'AG_METER_TEST_MODE',
    'AG_METER_STATE_DIR',
    'AG_OFFICIAL_CONFIG_PATH',
    'JETSKI_APP_DATA_DIR',
    'AG_UNLOCK_DIR'
  ];
  for (const key of requiredKeys) {
    assert.equal(unlock.UNLOCK_MANAGED_ENV_KEYS.includes(key), true, `UNLOCK_MANAGED_ENV_KEYS missing ${key}`);
  }

  const mockMainEnv = {
    LOCALAPPDATA: '/sandbox/local',
    APPDATA: '/sandbox/roaming',
    HOME: '/sandbox/home',
    USERPROFILE: '/sandbox/home',
    AG_METER_TEST_MODE: '1',
    AG_METER_STATE_DIR: '/sandbox/state-a',
    AG_OFFICIAL_CONFIG_PATH: '/sandbox/official.json',
    JETSKI_APP_DATA_DIR: '/sandbox/jetski',
    XDG_CONFIG_HOME: '/sandbox/xdg-config'
  };
  const snapA = unlock.captureEnvSnapshot(mockMainEnv);
  assert.equal(snapA.AG_METER_STATE_DIR, '/sandbox/state-a');
  assert.equal(snapA.AG_OFFICIAL_CONFIG_PATH, '/sandbox/official.json');
  assert.equal(snapA.JETSKI_APP_DATA_DIR, '/sandbox/jetski');
  assert.equal(snapA.XDG_CONFIG_HOME, '/sandbox/xdg-config');
  assert.equal(snapA.XDG_STATE_HOME, null);
  assert.equal(snapA.AG_UNLOCK_DIR, null);

  delete mockMainEnv.AG_METER_STATE_DIR;
  delete mockMainEnv.AG_OFFICIAL_CONFIG_PATH;
  delete mockMainEnv.JETSKI_APP_DATA_DIR;
  delete mockMainEnv.XDG_CONFIG_HOME;
  const snapAfterDelete = unlock.captureEnvSnapshot(mockMainEnv);
  assert.equal(snapAfterDelete.AG_METER_STATE_DIR, null);
  assert.equal(snapAfterDelete.AG_OFFICIAL_CONFIG_PATH, null);
  assert.equal(snapAfterDelete.JETSKI_APP_DATA_DIR, null);
  assert.equal(snapAfterDelete.XDG_CONFIG_HOME, null);

  const workerEnv = {
    LOCALAPPDATA: '/host/global-local',
    APPDATA: '/host/global-roaming',
    HOME: '/host/global-home',
    AG_METER_STATE_DIR: '/stale/worker-boot-state',
    AG_OFFICIAL_CONFIG_PATH: '/stale/official-config.json',
    JETSKI_APP_DATA_DIR: '/stale/jetski-dir',
    XDG_CONFIG_HOME: '/stale/xdg-config',
    UNRELATED_HOST_VAR: 'keep-me'
  };
  const workerEnvBefore = { ...workerEnv };

  const restoreTask1 = unlock.applyWorkerEnvSnapshot(snapA, workerEnv);
  assert.equal(workerEnv.AG_METER_STATE_DIR, '/sandbox/state-a');
  assert.equal(workerEnv.AG_OFFICIAL_CONFIG_PATH, '/sandbox/official.json');
  assert.equal(workerEnv.JETSKI_APP_DATA_DIR, '/sandbox/jetski');
  assert.equal(workerEnv.XDG_CONFIG_HOME, '/sandbox/xdg-config');
  assert.equal('XDG_STATE_HOME' in workerEnv, false);
  assert.equal(workerEnv.UNRELATED_HOST_VAR, 'keep-me');
  workerEnv.AG_UNLOCK_DIR = '/mutated-inside-task';
  restoreTask1();
  assert.deepEqual(workerEnv, workerEnvBefore);

  const restoreTask2 = unlock.applyWorkerEnvSnapshot(snapAfterDelete, workerEnv);
  assert.equal('AG_METER_STATE_DIR' in workerEnv, false);
  assert.equal('AG_OFFICIAL_CONFIG_PATH' in workerEnv, false);
  assert.equal('JETSKI_APP_DATA_DIR' in workerEnv, false);
  assert.equal('XDG_CONFIG_HOME' in workerEnv, false);
  assert.equal(workerEnv.LOCALAPPDATA, '/sandbox/local');
  assert.equal(workerEnv.UNRELATED_HOST_VAR, 'keep-me');
  restoreTask2();
  assert.deepEqual(workerEnv, workerEnvBefore);
});

test('R33-03B: 常驻复用 unlockWorkerInstance 跨状态目录切换与 delete process.env[k] 调用 applyUnlockAsync / restoreUnlockAsync 零逃逸', async (t) => {
  if (process.platform !== 'win32' && process.platform !== 'darwin') {
    t.skip('仅在 win32/darwin 写入支持平台验证异步二进制解锁 Worker 隔离');
    return;
  }

  const root = createTempDir(t, 'rsi-r33-worker-env-');
  const restoreEnv = saveProcessEnv(unlock.UNLOCK_MANAGED_ENV_KEYS);
  t.after(() => {
    unlock.invalidateUnlockCache();
    restoreEnv();
  });

  const stateDirA = path.join(root, 'state-a');
  const stateDirB = path.join(root, 'state-b');
  const fallbackBaseC = path.join(root, 'fallback-c');
  const homeA = path.join(root, 'home-a');
  const homeB = path.join(root, 'home-b');
  const homeC = path.join(root, 'home-c');

  for (const dir of [stateDirA, stateDirB, fallbackBaseC, homeA, homeB, homeC]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const origBufA = createMockPe64GoBinary({ peTimeDateStamp: 0x67330101 });
  const origBufB = createMockPe64GoBinary({ peTimeDateStamp: 0x67330202 });
  const origBufC = createMockPe64GoBinary({ peTimeDateStamp: 0x67330303 });
  const binA = path.join(root, 'bin-a', 'language_server.exe');
  const binB = path.join(root, 'bin-b', 'language_server.exe');
  const binC = path.join(root, 'bin-c', 'language_server.exe');
  for (const [p, b] of [[binA, origBufA], [binB, origBufB], [binC, origBufC]]) {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, b);
  }
  const origShaA = sha256Hex(origBufA);
  const origShaB = sha256Hex(origBufB);
  const origShaC = sha256Hex(origBufC);

  delete process.env.AG_UNLOCK_DIR;
  process.env.AG_METER_TEST_MODE = '1';
  process.env.AG_METER_STATE_DIR = stateDirA;
  process.env.AG_OFFICIAL_CONFIG_PATH = path.join(stateDirA, 'official-a.json');
  process.env.JETSKI_APP_DATA_DIR = path.join(stateDirA, 'jetski-a');
  process.env.XDG_CONFIG_HOME = path.join(stateDirA, 'xdg-cfg-a');
  process.env.HOME = homeA;
  process.env.USERPROFILE = homeA;

  const applyA = await unlock.applyUnlockAsync({
    targetPath: binA,
    mode: 'fixed',
    limitTokens: 512000,
    skipProcessCheck: true
  });
  assert.equal(applyA.ok, true, applyA.error);
  const expectedBackupDirA = path.join(stateDirA, 'backups', 'context-unlock');
  assert.equal(path.dirname(applyA.backupPath), expectedBackupDirA);
  assert.equal(fs.existsSync(path.join(expectedBackupDirA, 'manifest.json')), true);

  process.env.AG_METER_STATE_DIR = stateDirB;
  process.env.AG_OFFICIAL_CONFIG_PATH = path.join(stateDirB, 'official-b.json');
  process.env.JETSKI_APP_DATA_DIR = path.join(stateDirB, 'jetski-b');
  process.env.XDG_CONFIG_HOME = path.join(stateDirB, 'xdg-cfg-b');
  process.env.HOME = homeB;
  process.env.USERPROFILE = homeB;

  const applyB = await unlock.applyUnlockAsync({
    targetPath: binB,
    mode: 'fixed',
    limitTokens: 524288,
    skipProcessCheck: true
  });
  assert.equal(applyB.ok, true, applyB.error);
  const expectedBackupDirB = path.join(stateDirB, 'backups', 'context-unlock');
  assert.equal(path.dirname(applyB.backupPath), expectedBackupDirB);
  const manifestA = JSON.parse(fs.readFileSync(path.join(expectedBackupDirA, 'manifest.json'), 'utf8'));
  const manifestB = JSON.parse(fs.readFileSync(path.join(expectedBackupDirB, 'manifest.json'), 'utf8'));
  assert.equal(path.resolve(manifestA.targetPath), path.resolve(binA));
  assert.equal(path.resolve(manifestB.targetPath), path.resolve(binB));

  delete process.env.AG_METER_STATE_DIR;
  delete process.env.AG_OFFICIAL_CONFIG_PATH;
  delete process.env.JETSKI_APP_DATA_DIR;
  delete process.env.XDG_CONFIG_HOME;
  delete process.env.AG_UNLOCK_DIR;
  process.env.LOCALAPPDATA = fallbackBaseC;
  process.env.APPDATA = path.join(fallbackBaseC, 'Roaming');
  process.env.XDG_STATE_HOME = fallbackBaseC;
  process.env.HOME = homeC;
  process.env.USERPROFILE = homeC;

  const expectedStateDirC = process.platform === 'darwin'
    ? path.join(homeC, 'Library', 'Application Support', 'AntigravityContextMeter')
    : path.join(fallbackBaseC, 'AntigravityContextMeter');
  const expectedBackupDirC = path.join(expectedStateDirC, 'backups', 'context-unlock');

  const applyC = await unlock.applyUnlockAsync({
    targetPath: binC,
    mode: 'dynamic',
    skipProcessCheck: true
  });
  assert.equal(applyC.ok, true, applyC.error);
  assert.equal(path.dirname(applyC.backupPath), expectedBackupDirC);
  const manifestAfterCInA = JSON.parse(fs.readFileSync(path.join(expectedBackupDirA, 'manifest.json'), 'utf8'));
  const manifestAfterCInB = JSON.parse(fs.readFileSync(path.join(expectedBackupDirB, 'manifest.json'), 'utf8'));
  const manifestC = JSON.parse(fs.readFileSync(path.join(expectedBackupDirC, 'manifest.json'), 'utf8'));
  assert.equal(path.resolve(manifestAfterCInA.targetPath), path.resolve(binA));
  assert.equal(path.resolve(manifestAfterCInB.targetPath), path.resolve(binB));
  assert.equal(path.resolve(manifestC.targetPath), path.resolve(binC));

  const restoreC = await unlock.restoreUnlockAsync({
    targetPath: binC,
    skipProcessCheck: true
  });
  assert.equal(restoreC.ok, true, restoreC.error);
  assert.equal(sha256Hex(binC), origShaC);

  process.env.AG_METER_STATE_DIR = stateDirA;
  const restoreA = await unlock.restoreUnlockAsync({
    targetPath: binA,
    skipProcessCheck: true
  });
  assert.equal(restoreA.ok, true, restoreA.error);
  assert.equal(sha256Hex(binA), origShaA);

  process.env.AG_METER_STATE_DIR = stateDirB;
  const restoreB = await unlock.restoreUnlockAsync({
    targetPath: binB,
    skipProcessCheck: true
  });
  assert.equal(restoreB.ok, true, restoreB.error);
  assert.equal(sha256Hex(binB), origShaB);
});

test('R33-04A: normalizeUnlockFileShaCacheKey、normalizeProcCacheKey 与 normalizeUnlockStaticCacheKey 跨平台大小写策略统一', () => {
  const sampleUpper = path.resolve(os.tmpdir(), 'AntigravityApp', 'Contents', 'Resources', 'Bin', 'Language_Server');
  const sampleLower = path.resolve(os.tmpdir(), 'antigravityapp', 'contents', 'resources', 'bin', 'language_server');

  for (const plat of ['win32', 'darwin']) {
    assert.equal(
      unlock.normalizeUnlockStaticCacheKey(sampleUpper, plat),
      unlock.normalizeUnlockStaticCacheKey(sampleLower, plat)
    );
    assert.equal(
      unlock.normalizeUnlockFileShaCacheKey(sampleUpper, plat),
      unlock.normalizeUnlockFileShaCacheKey(sampleLower, plat)
    );
    assert.equal(
      unlock.normalizeProcCacheKey(sampleUpper, plat),
      unlock.normalizeProcCacheKey(sampleLower, plat)
    );
  }

  assert.notEqual(
    unlock.normalizeUnlockStaticCacheKey(sampleUpper, 'linux'),
    unlock.normalizeUnlockStaticCacheKey(sampleLower, 'linux')
  );
  assert.notEqual(
    unlock.normalizeUnlockFileShaCacheKey(sampleUpper, 'linux'),
    unlock.normalizeUnlockFileShaCacheKey(sampleLower, 'linux')
  );
  assert.notEqual(
    unlock.normalizeProcCacheKey(sampleUpper, 'linux'),
    unlock.normalizeProcCacheKey(sampleLower, 'linux')
  );

  assert.equal(unlock.normalizeProcCacheKey(null, 'darwin'), '__default_language_server__');
  assert.equal(unlock.normalizeProcCacheKey('', 'linux'), '__default_language_server__');
});

test('R33-04B: macOS (darwin) 与 win32 大小写变体路径调用 invalidateUnlockCache 彻底清净 static、fileSha 与 proc 三大缓存，Linux 保持精确区分', async (t) => {
  const root = createTempDir(t, 'rsi-r33-cache-case-');
  t.after(() => unlock.invalidateUnlockCache());

  const binPath = path.join(root, 'LanguageServer_Mac_Target');
  fs.writeFileSync(binPath, createMockPe64GoBinary({ isPatched: false }));
  const variantPath = flipPathCaseVariant(binPath);
  assert.notEqual(binPath, variantPath);

  unlock.invalidateUnlockCache();
  await unlock.analyzeBinaryAsync(binPath, {
    platform: 'darwin',
    skipSha256: true,
    skipProcessCheck: true,
    useMainThread: true
  });
  await unlock.analyzeBinaryAsync(binPath, {
    platform: 'darwin',
    skipSha256: false,
    useMainThread: true,
    _nowFn: () => 50000,
    _listMacProcessesAsync: async () => [{ pid: 8801, path: binPath, startTimeMs: 49000 }]
  });

  const darwinFilled = unlock.getUnlockCacheStats();
  assert.equal(darwinFilled.staticEntries, 1);
  assert.equal(darwinFilled.fileShaEntries, 1);
  assert.equal(darwinFilled.procEntries, 1);

  unlock.invalidateUnlockCache(variantPath, 'darwin');
  const darwinCleared = unlock.getUnlockCacheStats();
  assert.equal(darwinCleared.staticEntries, 0);
  assert.equal(darwinCleared.fileShaEntries, 0);
  assert.equal(darwinCleared.procEntries, 0);

  await unlock.sha256FileAsync(binPath, null, fs, 'linux');
  unlock.analyzeBinary(binPath, {
    platform: 'linux',
    skipProcessCheck: true
  });
  await unlock.getRunningLanguageServerInfoAsync(binPath, true, {
    platform: 'linux',
    _nowFn: () => 60000,
    _execFile: (_cmd, _args, _opts, cb) => cb(null, '')
  });

  const linuxFilled = unlock.getUnlockCacheStats();
  assert.equal(linuxFilled.staticEntries, 1);
  assert.equal(linuxFilled.fileShaEntries, 1);
  assert.equal(linuxFilled.procEntries, 1);

  unlock.invalidateUnlockCache(variantPath, 'linux');
  const linuxAfterMismatch = unlock.getUnlockCacheStats();
  assert.equal(linuxAfterMismatch.staticEntries, 1);
  assert.equal(linuxAfterMismatch.fileShaEntries, 1);
  assert.equal(linuxAfterMismatch.procEntries, 1);

  unlock.invalidateUnlockCache(binPath, 'linux');
  const linuxCleared = unlock.getUnlockCacheStats();
  assert.equal(linuxCleared.staticEntries, 0);
  assert.equal(linuxCleared.fileShaEntries, 0);
  assert.equal(linuxCleared.procEntries, 0);
});

test('R33-04C: analyzeBinaryAsync 完整透传 options 与 platform 至进程探测、状态合成与常驻 Worker 分支', async (t) => {
  const root = createTempDir(t, 'rsi-r33-analyze-passthrough-');
  t.after(() => unlock.invalidateUnlockCache());

  const backupDir = path.join(root, 'backups');
  const targetOrigCase = path.join(root, 'AntigravityServer_Darwin');
  const patchedBuf = createMockPe64GoBinary({ isPatched: true, peTimeDateStamp: 0x67330999 });
  fs.writeFileSync(targetOrigCase, patchedBuf);
  const patchedSha = sha256Hex(patchedBuf);
  const container = unlock.findTextSection(patchedBuf);
  const patchTimeMs = Date.UTC(2026, 11, 25, 8, 0, 0);
  const fileMtimeDate = new Date(patchTimeMs + 20000);
  fs.utimesSync(targetOrigCase, fileMtimeDate, fileMtimeDate);
  const variantPath = flipPathCaseVariant(targetOrigCase);

  unlock.saveManifest({
    targetPath: variantPath,
    arch: container.arch,
    buildId: container.buildId,
    peTimeDateStamp: container.peTimeDateStamp,
    peSizeOfImage: container.peSizeOfImage,
    origSha256: '0'.repeat(64),
    patchedSha256: patchedSha,
    patchedAt: new Date(patchTimeMs).toISOString(),
    configuredMode: 'dynamic',
    configuredLimitTokens: null
  }, backupDir);

  unlock.invalidateUnlockCache();
  let macListCalls = 0;
  const darwinRes = await unlock.analyzeBinaryAsync(targetOrigCase, {
    platform: 'darwin',
    backupDir,
    currentBudget: 983040,
    _nowFn: () => patchTimeMs + 30000,
    _listMacProcessesAsync: async () => {
      macListCalls += 1;
      return [{ pid: 9527, path: variantPath, startTimeMs: patchTimeMs + 10000 }];
    }
  });

  assert.equal(macListCalls, 1);
  assert.equal(darwinRes.status, 'patched_loaded');
  assert.equal(darwinRes.runtimeEvidence.processPid, 9527);
  assert.equal(darwinRes.runtimeEvidence.restartDetected, true);
  assert.equal(darwinRes.runtimeEvidence.observedBudget, 983040);
  assert.equal(typeof darwinRes.macosSignatureWarning, 'string');

  const darwinCachedHit = await unlock.analyzeBinaryAsync(variantPath, {
    platform: 'darwin',
    backupDir,
    currentBudget: 983040,
    _nowFn: () => patchTimeMs + 30500,
    _listMacProcessesAsync: async () => {
      macListCalls += 1;
      return [];
    }
  });
  assert.equal(macListCalls, 1);
  assert.equal(darwinCachedHit.runtimeEvidence.processPid, 9527);

  unlock.invalidateUnlockCache(variantPath, 'darwin');
  assert.equal(unlock.getUnlockCacheStats().procEntries, 0);
  assert.equal(unlock.getUnlockCacheStats().staticEntries, 0);

  if (process.platform === 'win32' || process.platform === 'darwin') {
    let linuxExecCalls = 0;
    const linuxRes = await unlock.analyzeBinaryAsync(targetOrigCase, {
      platform: 'linux',
      backupDir,
      _nowFn: () => patchTimeMs + 15000,
      _execFile: (cmd, _args, _opts, cb) => {
        linuxExecCalls += 1;
        if (cmd === 'pgrep') cb(null, '4242\n');
        else if (cmd === 'ps') cb(null, '5\n');
        else cb(null, '');
      }
    });
    assert.ok(linuxExecCalls >= 1);
    assert.equal(linuxRes.runtimeEvidence.processPid, 4242);
    assert.equal(linuxRes.runtimeEvidence.restartDetected, false);
    assert.equal(linuxRes.status, 'patched_pending_restart');
    assert.equal(linuxRes.macosSignatureWarning, undefined);
    unlock.invalidateUnlockCache(targetOrigCase, 'linux');

    unlock.saveManifest({
      targetPath: targetOrigCase,
      arch: container.arch,
      buildId: container.buildId,
      peTimeDateStamp: container.peTimeDateStamp,
      peSizeOfImage: container.peSizeOfImage,
      origSha256: '0'.repeat(64),
      patchedSha256: patchedSha,
      patchedAt: new Date(patchTimeMs).toISOString(),
      configuredMode: 'dynamic',
      configuredLimitTokens: null
    }, backupDir);

    const linuxExactRes = await unlock.analyzeBinaryAsync(targetOrigCase, {
      platform: 'linux',
      backupDir,
      _nowFn: () => patchTimeMs + 15000,
      _execFile: (cmd, _args, _opts, cb) => {
        if (cmd === 'pgrep') cb(null, '4242\n');
        else if (cmd === 'ps') cb(null, '5\n');
        else cb(null, '');
      }
    });
    assert.equal(linuxExactRes.runtimeEvidence.restartDetected, true);
    assert.equal(linuxExactRes.status, 'patched_loaded');
    unlock.invalidateUnlockCache(targetOrigCase, 'linux');
  }

  unlock.invalidateUnlockCache();
  const workerAnalyzeRes = await unlock.analyzeBinaryAsync(targetOrigCase, {
    platform: 'darwin',
    backupDir,
    skipProcessCheck: true,
    observedBudget: 900000
  });
  assert.equal(workerAnalyzeRes.runtimeEvidence.observedBudget, 900000);
  assert.equal(typeof workerAnalyzeRes.macosSignatureWarning, 'string');
  assert.equal(unlock.getUnlockCacheStats().staticEntries, 1);
  unlock.invalidateUnlockCache(variantPath, 'darwin');
  assert.equal(unlock.getUnlockCacheStats().staticEntries, 0);
});
