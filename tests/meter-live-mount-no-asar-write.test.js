'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

process.env.AG_METER_TEST_MODE = '1';

const { builtinAsar, computeAsarTargetKey } = require('../lib/asar-engine');
const { inspectHostRecoveryState } = require('../lib/host-recovery');
const hostGuard = require('../lib/host-guard');
const cli = require('../cli');
const liveHost = require('../lib/live-host');
const { PROJECT_VERSION } = require('../lib/modules-config');

function sha256File(p) {
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}

async function createCleanHostFixture(rootDir, hostVersion = '2.38.0') {
  const appDir = path.join(rootDir, 'antigravity-clean');
  const resDir = path.join(appDir, 'resources');
  const srcDir = path.join(rootDir, 'asar-src');
  fs.mkdirSync(path.join(srcDir, 'dist'), { recursive: true });
  fs.mkdirSync(resDir, { recursive: true });

  fs.writeFileSync(
    path.join(srcDir, 'package.json'),
    JSON.stringify({ name: 'antigravity', version: hostVersion, main: 'dist/main.js' }, null, 2),
    'utf8'
  );
  // 最小合法 dist/utils.js 骨架（通过 verifyCleanStructure 检查）
  fs.writeFileSync(
    path.join(srcDir, 'dist', 'utils.js'),
    [
      '"use strict";',
      'const electron_1 = require("electron");',
      'function createWindow() {',
      '  const win = new electron_1.BrowserWindow({ webPreferences: { preload: __dirname + "/preload.js" } });',
      '  win.loadURL("https://127.0.0.1:12345");',
      '  return win;',
      '}',
      'module.exports = { createWindow };'
    ].join('\n'),
    'utf8'
  );
  fs.writeFileSync(path.join(srcDir, 'dist', 'preload.js'), '"use strict";\n', 'utf8');
  fs.writeFileSync(path.join(srcDir, 'dist', 'main.js'), '"use strict";\nrequire("../utils");\n', 'utf8');

  const asarPath = path.join(resDir, 'app.asar');
  await builtinAsar.createPackage(srcDir, asarPath);
  return { appDir, resDir, asarPath };
}

function spyAsarWriteAttempts(targetAsarPath) {
  const normTarget = path.resolve(targetAsarPath).toLowerCase();
  const targetDir = path.dirname(normTarget);
  const attempts = [];

  const isTargetPath = (p) => {
    if (!p || typeof p !== 'string') return false;
    const resolved = path.resolve(p).toLowerCase();
    return resolved === normTarget || (resolved.startsWith(targetDir + path.sep) && resolved.includes('app.asar'));
  };

  const orig = {
    openSync: fs.openSync,
    writeFileSync: fs.writeFileSync,
    copyFileSync: fs.copyFileSync,
    renameSync: fs.renameSync,
    unlinkSync: fs.unlinkSync,
    createWriteStream: fs.createWriteStream
  };

  fs.openSync = function (p, flags, ...rest) {
    const f = typeof flags === 'string' ? flags : String(flags ?? 'r');
    const isWriteFlag = /[wa+]/.test(f) || (typeof flags === 'number' && (flags & (fs.constants.O_WRONLY | fs.constants.O_RDWR | fs.constants.O_CREAT | fs.constants.O_TRUNC)) !== 0);
    if (isWriteFlag && isTargetPath(p)) {
      attempts.push({ op: 'openSync', path: String(p), flags: f });
    }
    return orig.openSync.call(fs, p, flags, ...rest);
  };
  fs.writeFileSync = function (p, ...rest) {
    if (isTargetPath(p)) attempts.push({ op: 'writeFileSync', path: String(p) });
    return orig.writeFileSync.call(fs, p, ...rest);
  };
  fs.copyFileSync = function (src, dest, ...rest) {
    if (isTargetPath(dest)) attempts.push({ op: 'copyFileSync', src: String(src), dest: String(dest) });
    return orig.copyFileSync.call(fs, src, dest, ...rest);
  };
  fs.renameSync = function (oldP, newP) {
    if (isTargetPath(oldP) || isTargetPath(newP)) attempts.push({ op: 'renameSync', oldP: String(oldP), newP: String(newP) });
    return orig.renameSync.call(fs, oldP, newP);
  };
  fs.unlinkSync = function (p) {
    if (isTargetPath(p)) attempts.push({ op: 'unlinkSync', path: String(p) });
    return orig.unlinkSync.call(fs, p);
  };
  fs.createWriteStream = function (p, ...rest) {
    if (isTargetPath(p)) attempts.push({ op: 'createWriteStream', path: String(p) });
    return orig.createWriteStream.call(fs, p, ...rest);
  };

  return {
    attempts,
    restore() {
      fs.openSync = orig.openSync;
      fs.writeFileSync = orig.writeFileSync;
      fs.copyFileSync = orig.copyFileSync;
      fs.renameSync = orig.renameSync;
      fs.unlinkSync = orig.unlinkSync;
      fs.createWriteStream = orig.createWriteStream;
    }
  };
}

test('免改盘防回归 1: 即使存在历史改盘安装记录(overwritten_by_host_update)，live / watch / proxy:launch / liveOnly 均 0 次尝试写入 app.asar', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-live-no-asar-'));
  t.after(() => { try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {} });

  const { asarPath } = await createCleanHostFixture(tmpDir, '2.38.0');
  const stateDir = path.join(tmpDir, 'state');
  fs.mkdirSync(stateDir, { recursive: true });

  // 制造历史安装记录，使 inspectHostRecoveryState 将纯净 app.asar 判定为 overwritten_by_host_update
  const targetKey = computeAsarTargetKey(asarPath);
  const shaBefore = sha256File(asarPath);
  fs.writeFileSync(
    path.join(stateDir, 'installation.json'),
    JSON.stringify({
      installed: asarPath,
      version: '2.37.0',
      meterVersion: PROJECT_VERSION,
      installedAt: new Date(Date.now() - 60000).toISOString(),
      targets: {
        [targetKey]: {
          targetKey,
          installed: asarPath,
          version: '2.37.0',
          meterVersion: PROJECT_VERSION,
          installedAt: new Date(Date.now() - 60000).toISOString()
        }
      }
    }, null, 2),
    'utf8'
  );

  const preInspect = inspectHostRecoveryState({ asarPath, stateDir });
  assert.equal(preInspect.state, 'overwritten_by_host_update', '夹具必须先命中 overwritten_by_host_update 异常恢复条件');

  const spy = spyAsarWriteAttempts(asarPath);
  t.after(() => spy.restore());

  // 1. tryAutoRecoverBeforeLaunch 对所有免改盘标签与 liveOnly 直接跳过
  for (const label of ['live', 'watch', 'proxy:launch']) {
    const r = await cli.tryAutoRecoverBeforeLaunch(asarPath, { stateDir }, label);
    assert.equal(r.skipped, true, `${label} 必须跳过写盘恢复`);
    assert.equal(r.reason, 'live_mode_no_asar_write');
  }
  const rLiveOnly = await cli.tryAutoRecoverBeforeLaunch(asarPath, { stateDir, liveOnly: true }, 'custom');
  assert.equal(rLiveOnly.skipped, true);
  assert.equal(rLiveOnly.reason, 'live_mode_no_asar_write');

  // 2. cmdLive 即使不传 stub 绕过也不会触发写盘
  let liveInjected = 0;
  const liveRes = await cli.cmdLive(asarPath, { port: 9444, strictPort: true, stateDir }, {
    stateDir,
    silent: true,
    _queryLiveWindow: async () => ({ running: true, cdpEnabled: true, cdpPort: 9444, pageFound: true, origin: 'https://127.0.0.1:50001', origins: ['https://127.0.0.1:50001'] }),
    _ensureBridge: async () => ({
      needed: true,
      ready: true,
      reused: false,
      backendSource: 'live-host',
      backendVersion: PROJECT_VERSION,
      liveInfo: { pid: process.pid, port: 41234, token: 'tok-1', origin: 'https://127.0.0.1:50001', origins: ['https://127.0.0.1:50001'], version: PROJECT_VERSION }
    }),
    _hotInject: async () => {
      liveInjected++;
      return { ok: true, windowCount: 1, injectedCount: 1, backendSource: 'live-host', backendVersion: PROJECT_VERSION };
    }
  });
  assert.equal(liveRes.ok, true);
  assert.equal(liveInjected, 1);

  // 3. persistent + liveOnly 下的 host-guard 巡检（即使 overwritten_by_host_update）也不得写盘
  const guardTick = await hostGuard.evaluateGuardTick({
    stateDir,
    customPath: asarPath,
    platform: 'win32',
    liveOnly: true,
    debounceStableChecks: 1,
    _isHostRunning: async () => false
  });
  assert.equal(guardTick.action, 'live_only_protected');

  assert.deepEqual(spy.attempts, [], '免改盘及 liveOnly 异常恢复路径必须 0 次尝试写入 app.asar');
  assert.equal(sha256File(asarPath), shaBefore, 'app.asar SHA-256 必须与基线严格一致');
});

test('免改盘异常恢复闭环 2: 首次挂载 -> DOM 丢失 -> live-host 断连换端口 -> 客户端重启恢复 -> 构建更新重注，全程 0 写入 app.asar', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-watch-recover-'));
  t.after(() => { try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {} });

  const { asarPath } = await createCleanHostFixture(tmpDir, '2.38.0');
  const stateDir = path.join(tmpDir, 'state');
  fs.mkdirSync(stateDir, { recursive: true });
  const shaBefore = sha256File(asarPath);
  const spy = spyAsarWriteAttempts(asarPath);
  t.after(() => spy.restore());

  let currentBridgePort = 43001;
  let bridgeEpoch = 0;
  let injectEvents = [];
  let cycleIdx = 0;

  // 模拟 6 个典型周期：
  // 1: 首次启动未挂载 -> 挂载(port 43001)
  // 2: 页面异常 DOM 丢失 (active=true, domMounted=false) -> 立即恢复重注
  // 3: live-host 被杀换端口 (live-session.json 换为 43002 但页面仍指向 43001) -> 立即重连重注
  // 4: 客户端重启中短暂掉线 (running=false, pageFound=false) -> persistent 模式保持运行不退出
  // 5: 客户端重启回来新窗口未挂载 -> 自动重新挂载恢复
  // 6: 同版本号新构建 (rendererBuildId 变化) -> 自动刷新重注最新构建
  const snapshots = [
    () => ({ running: true, cdpEnabled: true, cdpPort: 9444, pageFound: true, origin: 'https://127.0.0.1:51001', origins: ['https://127.0.0.1:51001'], active: false, domMounted: false }),
    () => ({ running: true, cdpEnabled: true, cdpPort: 9444, pageFound: true, origin: 'https://127.0.0.1:51001', origins: ['https://127.0.0.1:51001'], active: true, domMounted: false, version: PROJECT_VERSION, rendererBuildId: 'build-v1', liveBridgeAttached: { version: PROJECT_VERSION, port: 43001 } }),
    () => {
      // 模拟 live-host 断连后已切到 43002，但页面还粘着旧的 43001
      currentBridgePort = 43002;
      fs.writeFileSync(path.join(stateDir, '.live-session.json'), JSON.stringify({
        pid: process.pid,
        port: 43002,
        token: 'tok-43002',
        origin: 'https://127.0.0.1:51001',
        origins: ['https://127.0.0.1:51001'],
        version: PROJECT_VERSION,
        watchPid: process.pid,
        capabilities: ['restartHost']
      }));
      return { running: true, cdpEnabled: true, cdpPort: 9444, pageFound: true, origin: 'https://127.0.0.1:51001', origins: ['https://127.0.0.1:51001'], active: true, domMounted: true, version: PROJECT_VERSION, rendererBuildId: 'build-v1', liveBridgeAttached: { version: PROJECT_VERSION, port: 43001 } };
    },
    () => ({ running: false, cdpEnabled: false, pageFound: false, origins: [] }),
    () => ({ running: true, cdpEnabled: true, cdpPort: 9444, pageFound: true, origin: 'https://127.0.0.1:51002', origins: ['https://127.0.0.1:51002'], active: false, domMounted: false }),
    () => ({ running: true, cdpEnabled: true, cdpPort: 9444, pageFound: true, origin: 'https://127.0.0.1:51002', origins: ['https://127.0.0.1:51002'], active: true, domMounted: true, version: PROJECT_VERSION, rendererBuildId: 'old-stale-build', liveBridgeAttached: { version: PROJECT_VERSION, port: currentBridgePort } })
  ];

  const watchRes = await cli.runWatchDaemon({
    stateDir,
    customPath: asarPath,
    port: 9444,
    strictPort: true,
    persistent: true,
    liveOnly: true,
    silent: true,
    allowControlledRestart: false,
    expectedBuildId: 'build-v1',
    pollIntervalMs: 10,
    startupPollMs: 10,
    maxCycles: 6,
    debounceStableChecks: 1,
    _isHostRunning: async () => cycleIdx !== 4,
    _discoverWindow: async () => {
      const fn = snapshots[Math.min(cycleIdx, snapshots.length - 1)];
      cycleIdx++;
      return fn();
    },
    _ensureBridge: async (liveSnap) => {
      bridgeEpoch++;
      const info = {
        pid: process.pid,
        port: currentBridgePort,
        token: `tok-${bridgeEpoch}`,
        origin: liveSnap.origin,
        origins: liveSnap.origins,
        version: PROJECT_VERSION,
        watchPid: process.pid,
        capabilities: ['restartHost']
      };
      fs.writeFileSync(path.join(stateDir, '.live-session.json'), JSON.stringify(info));
      return { needed: true, ready: true, reused: false, backendSource: 'live-host', backendVersion: PROJECT_VERSION, liveInfo: info };
    },
    _hotInject: async (opts) => {
      injectEvents.push({ cycle: cycleIdx, port: opts.liveInfo?.port || null, strictPort: opts.strictPort });
      return { ok: true, windowCount: 1, injectedCount: 1, backendSource: 'live-host', backendVersion: PROJECT_VERSION };
    },
    _stopLiveBridge: async () => ({ stopped: true, pid: null })
  });

  assert.equal(watchRes.ok, true);
  assert.equal(watchRes.exitReason, 'max_cycles');
  assert.equal(injectEvents.length, 5, '周期 1/2/3/5/6 均应自动触发挂载或恢复重注，周期 4 掉线等待');
  assert.equal(injectEvents[2].port, 43002, 'live-host 换端口后应使用新端口重新注入');
  assert.equal(injectEvents.every(e => e.strictPort === true), true, '每次重注均应保持 strictPort=true');
  assert.deepEqual(spy.attempts, [], '整个异常恢复与重启循环必须 0 次尝试写入 app.asar');
  assert.equal(sha256File(asarPath), shaBefore, 'app.asar SHA-256 必须始终一致');
});

test('免改盘严格端口隔离 3: strictPort 下不误用共享 daemon_hub 且 reinjectMissingCdpPagesIfNeeded 透传 strictPort', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-strict-port-'));
  t.after(() => { try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {} });

  // 模拟一个未监听的隔离端口 + 共享 daemon_hub 存在另一个运行中的客户端
  const unusedPort = 59444;
  const snap = await cli.queryLiveWindow({
    port: unusedPort,
    strictPort: true,
    appDataDir: tmpDir,
    _discoverDaemonHubOrigins: () => [{ origin: 'https://127.0.0.1:60000' }]
  });
  assert.equal(snap.running, false, 'strictPort 模式下不得用共享 daemon_hub 误报其他客户端');

  // 验证 live-host.js 的 reinjectMissingCdpPagesIfNeeded 透传 strictPort: true
  let capturedHotInjectOpts = null;
  const res = await liveHost.reinjectMissingCdpPagesIfNeeded(
    { port: 9444, pages: [{ id: 'p1', url: 'https://127.0.0.1:50001', webSocketDebuggerUrl: 'ws://127.0.0.1:9444/devtools/page/p1' }] },
    { version: PROJECT_VERSION, port: 44444 },
    {
      stateDir: tmpDir,
      strictPort: true,
      _ignoreWatchLock: true,
      _createCdpClient: async () => ({
        evaluateValue: async () => false,
        close: () => {}
      }),
      _hotInject: async (opts) => {
        capturedHotInjectOpts = opts;
        return { ok: true, injectedCount: 1 };
      }
    }
  );
  assert.equal(res.reinjected, true);
  assert.equal(capturedHotInjectOpts?.port, 9444);
  assert.equal(capturedHotInjectOpts?.strictPort, true);
});

test('免改盘常驻锁识别与清理 4: live-host 识别 targets/<key>/guard.lock 且 stopWatchDaemon 清理残留目标锁', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-guard-lock-'));
  t.after(() => { try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {} });

  const stateDir = path.join(tmpDir, 'state');
  const targetDir = path.join(stateDir, 'targets', 'deadbeef');
  fs.mkdirSync(targetDir, { recursive: true });
  const lockFile = path.join(targetDir, 'guard.lock');

  // 使用父进程 PID（若有效）模拟活跃外部常驻守护进程
  const aliveExternalPid = process.ppid && process.ppid !== process.pid ? process.ppid : null;
  if (aliveExternalPid) {
    fs.writeFileSync(lockFile, JSON.stringify({ pid: aliveExternalPid, mode: 'persistent' }));
    assert.equal(liveHost.isExternalWatchDaemonRunning(stateDir), true, 'live-host 必须识别 targets/<key>/guard.lock 中的存活守护进程');
  }

  // 写入无效/已退出 PID 锁，验证 stopWatchDaemon 会一并清理 guard.lock
  fs.writeFileSync(lockFile, JSON.stringify({ pid: 9999999, mode: 'persistent' }));
  assert.equal(liveHost.isExternalWatchDaemonRunning(stateDir), false);
  const stopRes = await cli.stopWatchDaemon({ stateDir });
  assert.equal(stopRes.ok, true);
  assert.equal(fs.existsSync(lockFile), false, 'stopWatchDaemon 必须清理目标目录的 guard.lock');
});
