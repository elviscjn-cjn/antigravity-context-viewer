'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const hostGuard = require('../lib/host-guard');
const modulesConfig = require('../lib/modules-config');
const { computeAsarTargetKey } = require('../lib/asar-engine');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `acv-w7-pro1-${prefix}-`));
}

function runNodeChild(code, envExtra = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['-e', code], {
      env: { ...process.env, AG_METER_TEST_MODE: '1', ...envExtra },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d.toString('utf8'); });
    child.stderr.on('data', (d) => { stderr += d.toString('utf8'); });
    child.on('error', reject);
    child.on('close', (exitCode) => resolve({ exitCode, stdout, stderr }));
  });
}

function createTransientRenameFsProxy(failCount, errCode = 'EPERM') {
  let renameAttempts = 0;
  const writtenTmpPaths = [];
  const unlinkedPaths = [];
  const proxy = {
    mkdirSync: (...args) => fs.mkdirSync(...args),
    existsSync: (...args) => fs.existsSync(...args),
    statSync: (...args) => fs.statSync(...args),
    lstatSync: (...args) => fs.lstatSync(...args),
    readFileSync: (...args) => fs.readFileSync(...args),
    writeFileSync: (filePath, ...rest) => {
      if (String(filePath).endsWith('.tmp')) {
        writtenTmpPaths.push(String(filePath));
      }
      return fs.writeFileSync(filePath, ...rest);
    },
    renameSync: (src, dst) => {
      renameAttempts += 1;
      if (renameAttempts <= failCount) {
        const err = new Error(`simulated ${errCode}`);
        err.code = errCode;
        throw err;
      }
      return fs.renameSync(src, dst);
    },
    unlinkSync: (p) => {
      unlinkedPaths.push(String(p));
      return fs.unlinkSync(p);
    }
  };
  return {
    fs: proxy,
    getRenameAttempts: () => renameAttempts,
    writtenTmpPaths,
    unlinkedPaths
  };
}

test('R7-01-1: writeTargetGuardLock 基于 wx + instanceToken 排他抢占与多进程并发防双守护竞态', async (t) => {
  const root = makeTempDir('guard-wx');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const stateDir = path.join(root, 'state');
  const targetKey = 'target-wx-race';
  const paths = hostGuard.getTargetGuardPaths(stateDir, targetKey);

  const first = hostGuard.writeTargetGuardLock(stateDir, targetKey, {
    pid: process.pid,
    instanceToken: 'inst-alpha',
    mode: 'persistent'
  });
  assert.equal(first.acquired, true);
  assert.equal(first.alreadyRunning, false);
  assert.equal(first.instanceToken, 'inst-alpha');

  const secondConflict = hostGuard.writeTargetGuardLock(stateDir, targetKey, {
    pid: process.pid,
    instanceToken: 'inst-beta',
    mode: 'persistent'
  });
  assert.equal(secondConflict.acquired, false);
  assert.equal(secondConflict.alreadyRunning, true);
  assert.equal(secondConflict.pid, process.pid);
  assert.equal(secondConflict.instanceToken, 'inst-alpha');

  const diskAfterConflict = hostGuard.readTargetGuardLock(stateDir, targetKey);
  assert.equal(diskAfterConflict.instanceToken, 'inst-alpha');

  assert.equal(hostGuard.releaseTargetGuardLock(stateDir, targetKey, process.pid, 'wrong-token'), false);
  assert.equal(fs.existsSync(paths.lockPath), true);

  const refreshed = hostGuard.writeTargetGuardLock(stateDir, targetKey, {
    pid: process.pid,
    instanceToken: 'inst-alpha',
    buildId: 'build-v2'
  });
  assert.equal(refreshed.acquired, true);
  assert.equal(refreshed.refreshed, true);
  assert.equal(hostGuard.readTargetGuardLock(stateDir, targetKey).buildId, 'build-v2');

  let spawnCount = 0;
  const skipSpawn = hostGuard.spawnPersistentGuardDaemon({
    stateDir,
    targetKey,
    skipRuntimeSync: true,
    _spawnDaemon: () => {
      spawnCount += 1;
      return 43210;
    }
  });
  assert.equal(skipSpawn.ok, true);
  assert.equal(skipSpawn.alreadyRunning, true);
  assert.equal(skipSpawn.pid, process.pid);
  assert.equal(spawnCount, 0);

  const yieldTick = await hostGuard.evaluateGuardTick({
    stateDir,
    platform: 'win32',
    instanceToken: 'inst-beta',
    _resolveTarget: () => ({ ok: true, targetKey, asarPath: path.join(root, 'app.asar'), source: 'custom' })
  });
  assert.equal(yieldTick.ok, true);
  assert.equal(yieldTick.action, 'yield_to_active_guard');
  assert.equal(yieldTick.status, 'duplicate_guard_exited');

  assert.equal(hostGuard.releaseTargetGuardLock(stateDir, targetKey, process.pid, 'inst-alpha'), true);
  assert.equal(fs.existsSync(paths.lockPath), false);

  const raceKey = 'target-multi-proc';
  const hostGuardModulePath = path.resolve(__dirname, '..', 'lib', 'host-guard.js');
  const workerScript = `
    const hg = require(${JSON.stringify(hostGuardModulePath)});
    const stateDir = process.env.TEST_STATE_DIR;
    const targetKey = process.env.TEST_TARGET_KEY;
    const res = hg.writeTargetGuardLock(stateDir, targetKey, { pid: process.pid, mode: 'persistent' });
    process.stdout.write(JSON.stringify({
      selfPid: process.pid,
      acquired: Boolean(res.acquired),
      alreadyRunning: Boolean(res.alreadyRunning),
      holderPid: res.pid || null,
      instanceToken: res.instanceToken || null
    }));
    if (res.acquired) {
      setTimeout(() => {
        hg.releaseTargetGuardLock(stateDir, targetKey, process.pid, res.instanceToken);
        process.exit(0);
      }, 450);
    } else {
      process.exit(0);
    }
  `;

  const results = await Promise.all(
    Array.from({ length: 6 }, () => runNodeChild(workerScript, {
      TEST_STATE_DIR: stateDir,
      TEST_TARGET_KEY: raceKey
    }))
  );

  for (const r of results) {
    assert.equal(r.exitCode, 0, `子进程退出异常: ${r.stderr}`);
  }
  const parsed = results.map((r) => JSON.parse(r.stdout));
  const winners = parsed.filter((p) => p.acquired);
  const losers = parsed.filter((p) => !p.acquired);
  assert.equal(winners.length, 1);
  assert.equal(losers.length, 5);
  for (const loser of losers) {
    assert.equal(loser.alreadyRunning, true);
    if (loser.holderPid !== null) {
      assert.equal(loser.holderPid, winners[0].selfPid);
    }
  }
});

test('R7-01-2: writeTargetGuardLock 自动清理已退出进程死锁与超宽限期 0 字节残损锁', (t) => {
  const root = makeTempDir('guard-stale');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const stateDir = path.join(root, 'state');
  const targetKey = 'target-stale-lock';
  const paths = hostGuard.getTargetGuardPaths(stateDir, targetKey);
  fs.mkdirSync(paths.targetDir, { recursive: true });

  fs.writeFileSync(paths.lockPath, '', 'utf8');
  const freshAttempt = hostGuard.writeTargetGuardLock(stateDir, targetKey, {
    pid: process.pid,
    instanceToken: 'inst-fresh'
  }, { emptyGraceMs: 5000 });
  assert.equal(freshAttempt.acquired, false);

  const oldSec = (Date.now() - 4000) / 1000;
  fs.utimesSync(paths.lockPath, oldSec, oldSec);
  const reclaimedEmpty = hostGuard.writeTargetGuardLock(stateDir, targetKey, {
    pid: process.pid,
    instanceToken: 'inst-after-empty'
  }, { emptyGraceMs: 1500 });
  assert.equal(reclaimedEmpty.acquired, true);
  assert.equal(reclaimedEmpty.instanceToken, 'inst-after-empty');

  fs.writeFileSync(paths.lockPath, JSON.stringify({ pid: 999999, instanceToken: 'dead-tok' }), 'utf8');
  const reclaimedDead = hostGuard.writeTargetGuardLock(stateDir, targetKey, {
    pid: process.pid,
    instanceToken: 'inst-after-dead'
  }, { _isPidAlive: () => false });
  assert.equal(reclaimedDead.acquired, true);
  assert.equal(reclaimedDead.instanceToken, 'inst-after-dead');
});

test('R7-01-3: checkHostInstallerRunning 精准识别 Windows 静默更新进程并在更新期禁止写盘', async (t) => {
  const root = makeTempDir('win-updater');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const updaterImages = [
    'inno_updater.exe',
    'INNO_UPDATER.EXE',
    'AntigravityUserSetup-x64-2.40.0.exe',
    'antigravityusersetup.exe',
    'AntigravitySetup-x64-2.40.0.exe',
    'antigravitysetup.exe'
  ];

  for (const image of updaterImages) {
    assert.equal(hostGuard.isWindowsHostInstallerImageName(image), true, image);
    const res = await hostGuard.checkHostInstallerRunning('D:\\Antigravity\\resources\\app.asar', {
      platform: 'win32',
      bypassTestShortCircuit: true,
      _execFileSync: () => `"explorer.exe","100","Console","1","12,000 K"\r\n"${image}","2048","Console","1","28,000 K"\r\n`
    });
    assert.equal(res.running, true, image);
    assert.equal(res.uncertain, false, image);
    assert.equal(res.reason, 'installer_running', image);
  }

  for (const normalImage of ['Antigravity.exe', 'explorer.exe', 'node.exe', 'Code.exe']) {
    assert.equal(hostGuard.isWindowsHostInstallerImageName(normalImage), false, normalImage);
  }

  const stateDir = path.join(root, 'state');
  const fakeAsar = path.join(root, 'app.asar');
  fs.writeFileSync(fakeAsar, 'original-asar-content', 'utf8');
  const beforeSha = crypto.createHash('sha256').update(fs.readFileSync(fakeAsar)).digest('hex');

  let recoverCalled = false;
  const tick = await hostGuard.evaluateGuardTick({
    stateDir,
    customPath: fakeAsar,
    platform: 'win32',
    debounceStableChecks: 1,
    _resolveTarget: () => ({ ok: true, asarPath: fakeAsar, targetKey: computeAsarTargetKey(fakeAsar), source: 'custom' }),
    _isInstallerRunning: async () => hostGuard.checkHostInstallerRunning(fakeAsar, {
      platform: 'win32',
      bypassTestShortCircuit: true,
      _execFileSync: () => '"inno_updater.exe","3333","Console","1","15,000 K"\r\n'
    }),
    _isHostRunning: async () => false,
    _recoverHost: async () => {
      recoverCalled = true;
      return { ok: true };
    }
  });

  assert.equal(tick.ok, true);
  assert.equal(tick.action, 'wait_installer_exit');
  assert.equal(tick.status, 'waiting_host_update_stable');
  assert.equal(recoverCalled, false);
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(fakeAsar)).digest('hex'), beforeSha);
});

test('R7-01-4: writeTargetGuardState 共享索引并发互斥保护、ensureWindowsSilentLauncher 与日志截断随机临时文件原子替换', async (t) => {
  const root = makeTempDir('atomic-ops');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const stateDir = path.join(root, 'state');
  const hostGuardModulePath = path.resolve(__dirname, '..', 'lib', 'host-guard.js');

  const vbsProxy = createTransientRenameFsProxy(2, 'EBUSY');
  const vbsOut = hostGuard.ensureWindowsSilentLauncher({
    stateDir,
    nodePath: 'C:\\Program Files\\nodejs\\node.exe',
    cliPath: path.join(stateDir, 'live-runtime', 'cli.js'),
    _fs: vbsProxy.fs
  });
  assert.equal(fs.existsSync(vbsOut.vbsPath), true);
  assert.equal(vbsProxy.getRenameAttempts(), 3);
  assert.equal(vbsProxy.writtenTmpPaths.length, 1);
  assert.match(path.basename(vbsProxy.writtenTmpPaths[0]), /^\.host-guard-launcher\.vbs\.\d+\.\d+\.[0-9a-f]{12}\.tmp$/);
  assert.equal(fs.readdirSync(stateDir).filter((f) => f.endsWith('.tmp')).length, 0);

  const originalVbs = fs.readFileSync(vbsOut.vbsPath, 'utf8');
  const failingVbsProxy = createTransientRenameFsProxy(99, 'EPERM');
  assert.throws(() => hostGuard.ensureWindowsSilentLauncher({
    stateDir,
    nodePath: 'C:\\Other\\node.exe',
    cliPath: path.join(stateDir, 'live-runtime', 'cli.js'),
    _fs: failingVbsProxy.fs
  }));
  assert.equal(fs.readFileSync(vbsOut.vbsPath, 'utf8'), originalVbs);
  assert.equal(fs.readdirSync(stateDir).filter((f) => f.endsWith('.tmp')).length, 0);

  const logPath = hostGuard.getGuardLogPath(stateDir);
  const seedLines = Array.from({ length: 260 }, (_, idx) => JSON.stringify({ seq: idx, event: 'seed', msg: 'x'.repeat(32) }));
  fs.writeFileSync(logPath, seedLines.join('\n') + '\n', 'utf8');
  const logProxy = createTransientRenameFsProxy(2, 'EPERM');
  const writtenLogPath = hostGuard.appendGuardDiagnosticLog(
    stateDir,
    { event: 'after_atomic_truncate', status: 'healthy' },
    { maxLogBytes: 1024, _fs: logProxy.fs }
  );
  assert.equal(writtenLogPath, logPath);
  assert.equal(logProxy.getRenameAttempts(), 3);
  assert.equal(logProxy.writtenTmpPaths.length, 1);
  assert.match(path.basename(logProxy.writtenTmpPaths[0]), /^\.host-guard\.log\.\d+\.\d+\.[0-9a-f]{12}\.tmp$/);
  const truncatedLines = fs.readFileSync(logPath, 'utf8').trim().split(/\r?\n/).map((line) => JSON.parse(line));
  assert.equal(truncatedLines.length, 201);
  assert.equal(truncatedLines[0].seq, 60);
  assert.equal(truncatedLines[200].event, 'after_atomic_truncate');
  assert.equal(fs.readdirSync(stateDir).filter((f) => f.endsWith('.tmp')).length, 0);

  const indexStateDir = path.join(root, 'multi-index-state');
  const writerCode = `
    const hg = require(${JSON.stringify(hostGuardModulePath)});
    const stateDir = process.env.TEST_STATE_DIR;
    const key = process.env.TEST_TARGET_KEY;
    for (let i = 0; i < 4; i++) {
      hg.writeTargetGuardState(stateDir, key, {
        targetPath: '/fake/' + key + '/app.asar',
        status: 'healthy',
        hostVersion: '2.40.' + i,
        daemonPid: process.pid
      });
    }
    process.stdout.write('ok');
  `;

  const keys = Array.from({ length: 8 }, (_, idx) => `target-concurrent-${idx}`);
  const writerRuns = await Promise.all(
    keys.map((key) => runNodeChild(writerCode, {
      TEST_STATE_DIR: indexStateDir,
      TEST_TARGET_KEY: key
    }))
  );
  for (const run of writerRuns) {
    assert.equal(run.exitCode, 0, run.stderr);
    assert.equal(run.stdout, 'ok');
  }

  const indexPath = hostGuard.getGuardIndexPath(indexStateDir);
  const indexObj = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
  for (const key of keys) {
    assert.ok(indexObj.targets[key], `共享索引缺失目标 ${key}`);
    assert.equal(indexObj.targets[key].hostVersion, '2.40.3');
    const targetState = hostGuard.readTargetGuardState(indexStateDir, key);
    assert.equal(targetState.hostVersion, '2.40.3');
  }
  assert.equal(fs.readdirSync(indexStateDir).filter((f) => f.endsWith('.tmp') || f.endsWith('.lock')).length, 0);
});

test('R7-02-1: acquireFileLock 回收超宽限期 0 字节与残损锁，并在等待循环中按需动态回收', (t) => {
  const root = makeTempDir('lock-empty');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const targetA = path.join(root, 'target-a.json');
  const lockA = modulesConfig.resolveFileLockPath(targetA);
  fs.writeFileSync(lockA, '', 'utf8');

  for (const badGrace of [null, '', '   ', false, true, -10]) {
    assert.throws(
      () => modulesConfig.acquireFileLock(targetA, 20, { emptyGraceMs: badGrace, pollMs: 10 }),
      /获取目标文件互斥锁超时/
    );
    assert.equal(fs.existsSync(lockA), true);
  }

  const oldSec = (Date.now() - 2500) / 1000;
  fs.utimesSync(lockA, oldSec, oldSec);
  const gotA = modulesConfig.acquireFileLock(targetA, 0, { emptyGraceMs: 1500 });
  assert.equal(fs.readFileSync(lockA, 'utf8'), String(process.pid));
  gotA.release();
  assert.equal(fs.existsSync(lockA), false);

  const targetCorrupt = path.join(root, 'target-corrupt.json');
  const lockCorrupt = modulesConfig.resolveFileLockPath(targetCorrupt);
  fs.writeFileSync(lockCorrupt, 'corrupt-half-written-pid', 'utf8');
  fs.utimesSync(lockCorrupt, oldSec, oldSec);
  const gotCorrupt = modulesConfig.acquireFileLock(targetCorrupt, 0, { emptyGraceMs: 1500 });
  assert.equal(fs.readFileSync(lockCorrupt, 'utf8'), String(process.pid));
  gotCorrupt.release();

  const targetWait = path.join(root, 'target-wait-grace.json');
  const lockWait = modulesConfig.resolveFileLockPath(targetWait);
  fs.writeFileSync(lockWait, '', 'utf8');
  const gotAfterWait = modulesConfig.acquireFileLock(targetWait, 800, {
    emptyGraceMs: 120,
    pollMs: 20
  });
  assert.equal(fs.readFileSync(lockWait, 'utf8'), String(process.pid));
  gotAfterWait.release();
});

test('R7-02-2: acquireFileLock 对 Windows PID 复用抛 EPERM 的超龄孤儿锁按 maxStaleMs 安全回收', (t) => {
  const root = makeTempDir('lock-eperm');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const target = path.join(root, 'target-eperm.json');
  const lockPath = modulesConfig.resolveFileLockPath(target);
  fs.writeFileSync(lockPath, '44444', 'utf8');

  const epermKill = () => {
    const err = new Error('operation not permitted');
    err.code = 'EPERM';
    throw err;
  };

  assert.equal(modulesConfig.DEFAULT_MAX_STALE_LOCK_MS, 300000);
  assert.equal(modulesConfig.DEFAULT_EMPTY_LOCK_GRACE_MS, 1500);

  assert.throws(
    () => modulesConfig.acquireFileLock(target, 25, {
      maxStaleMs: 5000,
      pollMs: 10,
      _kill: epermKill
    }),
    /获取目标文件互斥锁超时/
  );
  assert.equal(fs.readFileSync(lockPath, 'utf8'), '44444');

  const staleSec = (Date.now() - 6000) / 1000;
  fs.utimesSync(lockPath, staleSec, staleSec);
  const reclaimed = modulesConfig.acquireFileLock(target, 0, {
    maxStaleMs: 5000,
    _kill: epermKill
  });
  assert.equal(fs.readFileSync(lockPath, 'utf8'), String(process.pid));
  reclaimed.release();
  assert.equal(fs.existsSync(lockPath), false);

  fs.writeFileSync(lockPath, '55555', 'utf8');
  const baseNow = Date.now();
  let killCalls = 0;
  const reclaimedInLoop = modulesConfig.acquireFileLock(target, 600, {
    maxStaleMs: 1000,
    pollMs: 15,
    _kill: () => {
      killCalls += 1;
      const err = new Error('operation not permitted');
      err.code = 'EPERM';
      throw err;
    },
    _now: () => (killCalls >= 2 ? baseNow + 2000 : baseNow)
  });
  assert.equal(killCalls >= 2, true);
  assert.equal(fs.readFileSync(lockPath, 'utf8'), String(process.pid));
  reclaimedInLoop.release();
});

test('R7-02-3: writeLaunchProxyStatus 使用同目录随机后缀临时文件与瞬态重命名重试原子写', (t) => {
  const root = makeTempDir('proxy-status');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const stateDir = path.join(root, 'state');
  const statusPath = modulesConfig.getLaunchProxyStatusPath({ stateDir });

  const retryProxy = createTransientRenameFsProxy(2, 'EBUSY');
  const writeRes = modulesConfig.writeLaunchProxyStatus({
    bypassed: true,
    reason: 'proxy_port_unreachable',
    proxyUrl: 'http://user:secret@127.0.0.1:7897',
    entry: 'test-entry'
  }, {
    stateDir,
    fs: retryProxy.fs,
    renameRetryDelaysMs: [5, 5, 5]
  });

  assert.equal(writeRes.ok, true);
  assert.equal(retryProxy.getRenameAttempts(), 3);
  assert.equal(retryProxy.writtenTmpPaths.length, 1);
  assert.match(path.basename(retryProxy.writtenTmpPaths[0]), /^\.launch-proxy-status\.json\.\d+\.\d+\.[0-9a-f]{12}\.tmp$/);
  const persisted = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
  assert.equal(persisted.bypassed, true);
  assert.equal(persisted.reason, 'proxy_port_unreachable');
  assert.equal(persisted.proxyUrlRedacted, 'http://127.0.0.1:7897');
  assert.equal(fs.readdirSync(stateDir).filter((f) => f.endsWith('.tmp')).length, 0);

  const failProxy = createTransientRenameFsProxy(99, 'EPERM');
  const failRes = modulesConfig.writeLaunchProxyStatus({
    bypassed: false,
    reason: null,
    proxyUrl: 'http://127.0.0.1:7897'
  }, {
    stateDir,
    fs: failProxy.fs,
    renameRetryDelaysMs: [5, 5]
  });
  assert.equal(failRes.ok, false);
  assert.equal(fs.readdirSync(stateDir).filter((f) => f.endsWith('.tmp')).length, 0);
  const intact = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
  assert.equal(intact.bypassed, true);
});
