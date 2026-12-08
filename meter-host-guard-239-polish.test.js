'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { builtinAsar, computeAsarTargetKey } = require('./asar-engine');
const { install } = require('./install');
const hostGuard = require('./host-guard');

async function createHostAsarFixture(dir, version = '2.38.0') {
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-polish-src-'));
  try {
    fs.mkdirSync(path.join(src, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(src, 'package.json'), JSON.stringify({ name: 'antigravity', version }), 'utf8');
    const utilsContent = [
      '"use strict";',
      'exports.loadHubWindowUrl = loadHubWindowUrl;',
      'async function loadHubWindowUrl(win, targetUrl, options) {',
      '  await win.loadURL(targetUrl);',
      '}',
      'function setupNodeWrapper(env) {',
      '  return env;',
      '}',
      'function createWindow(url, storageManager, options) {',
      '  const windowOptions = { titleBarStyle: "hidden" };',
      '  const skipBootstrapMint = Boolean(options?.partition || options?.navigationPolicy);',
      '  void loadHubWindowUrl(win, url, { skipBootstrapMint });',
      '  return win;',
      '}'
    ].join('\n');
    fs.writeFileSync(path.join(src, 'dist', 'utils.js'), utilsContent, 'utf8');
    fs.writeFileSync(path.join(src, 'dist', 'preload.js'), 'const { contextBridge } = require("electron");\n', 'utf8');
    fs.mkdirSync(dir, { recursive: true });
    const out = path.join(dir, 'app.asar');
    await builtinAsar.createPackage(src, out);
    return out;
  } finally {
    fs.rmSync(src, { recursive: true, force: true });
  }
}

test('修复1-空闲零消耗: 文件未变且状态正常时仅做stat，不查安装器、不读文件、不查进程、不覆写guard-state', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-polish-idle-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const stateDir = path.join(root, 'state');
  const hostDir = path.join(root, 'Antigravity', 'resources');
  const activeAsar = await createHostAsarFixture(hostDir, '2.39.0');
  await install({ path: activeAsar, stateDir, noHotInject: true, pureMeterOnly: true });

  const tracker = hostGuard.createGuardTracker();
  let installerChecks = 0;
  let hostRunningChecks = 0;
  let inspectCalls = 0;

  const baseCtx = {
    stateDir,
    customPath: activeAsar,
    platform: 'win32',
    debounceStableChecks: 1,
    tracker,
    _isInstallerRunning: async () => { installerChecks++; return false; },
    _isHostRunning: async () => { hostRunningChecks++; return true; },
    _inspectRecovery: (opts) => {
      inspectCalls++;
      return require('./host-recovery').inspectHostRecoveryState(opts);
    }
  };

  // 第 1 次 tick 建立健康基线
  const first = await hostGuard.evaluateGuardTick(baseCtx);
  assert.equal(first.ok, true);
  assert.equal(first.action, 'healthy');

  const targetKey = computeAsarTargetKey(activeAsar);
  const statePath = hostGuard.getTargetGuardPaths(stateDir, targetKey).statePath;
  const stateBefore = fs.readFileSync(statePath, 'utf8');
  const mtimeBefore = fs.statSync(statePath).mtimeMs;

  const baseInstaller = installerChecks;
  const baseHost = hostRunningChecks;
  const baseInspect = inspectCalls;

  // 接下来连续 10 次空闲 tick：文件未变
  await new Promise(r => setTimeout(r, 30));
  for (let i = 0; i < 10; i++) {
    const res = await hostGuard.evaluateGuardTick(baseCtx);
    assert.equal(res.ok, true);
    assert.equal(res.action, 'healthy');
    assert.equal(res.idleFastPath, true, '空闲轮询必须命中零消耗快路径');
  }

  assert.equal(installerChecks, baseInstaller, '空闲轮询不得重复启动安装器检查');
  assert.equal(hostRunningChecks, baseHost, '空闲轮询不得重复探测宿主进程');
  assert.equal(inspectCalls, baseInspect, '空闲轮询不得重读 app.asar 或重算 SHA256');
  assert.equal(fs.readFileSync(statePath, 'utf8'), stateBefore, '空闲轮询不得无故改写 guard-state.json');
  assert.equal(fs.statSync(statePath).mtimeMs, mtimeBefore, '空闲轮询不得刷新 guard-state.json 的 mtime');
});

test('修复1-变化触发与写盘前二次安装器检查: 写前发现安装器运行必须中止写盘', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-polish-prewrite-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const stateDir = path.join(root, 'state');
  const hostDir = path.join(root, 'Antigravity', 'resources');
  const activeAsar = await createHostAsarFixture(hostDir, '2.38.0');
  await install({ path: activeAsar, stateDir, noHotInject: true, pureMeterOnly: true });

  const tracker = hostGuard.createGuardTracker();
  await hostGuard.evaluateGuardTick({
    stateDir,
    customPath: activeAsar,
    platform: 'win32',
    debounceStableChecks: 1,
    tracker,
    _isInstallerRunning: async () => false,
    _isHostRunning: async () => false
  });

  // 覆盖为 2.39.0 原版文件并修改 mtime 打破空闲快路径
  await createHostAsarFixture(hostDir, '2.39.0');
  const fut = new Date(Date.now() + 3000);
  fs.utimesSync(activeAsar, fut, fut);

  let installerCallSeq = 0;
  let recoverCalled = false;
  const tick = await hostGuard.evaluateGuardTick({
    stateDir,
    customPath: activeAsar,
    platform: 'win32',
    debounceStableChecks: 1,
    tracker,
    // 第一次入口检查返回 false，写盘前第二次检查返回 true
    _isInstallerRunning: async () => {
      installerCallSeq++;
      return installerCallSeq >= 2;
    },
    _isHostRunning: async () => false,
    _recoverHost: async () => {
      recoverCalled = true;
      return { ok: true, action: 'recovered' };
    }
  });

  assert.equal(installerCallSeq >= 2, true, '写盘前必须再次检查安装程序是否在运行');
  assert.equal(recoverCalled, false, '写盘前发现安装程序运行必须中止写盘');
  assert.equal(tick.action, 'wait_installer_exit');
  assert.equal(tick.status, 'waiting_host_update_stable');
});

test('修复1-安装器检查失败/超时 fail-safe: 命令失败或超时不得当成未运行', async () => {
  assert.equal(typeof hostGuard.checkHostInstallerRunning, 'function', 'host-guard 必须导出 checkHostInstallerRunning');

  const resWinErr = await hostGuard.checkHostInstallerRunning('D:\\fake\\resources\\app.asar', {
    platform: 'win32',
    bypassTestShortCircuit: true,
    _execFileSync: () => {
      const err = new Error('ETIMEDOUT');
      err.code = 'ETIMEDOUT';
      throw err;
    }
  });
  assert.equal(resWinErr.running, true, 'Windows 检查安装程序失败/超时时必须按运行中处理');
  assert.equal(resWinErr.uncertain, true, '必须标记 uncertain=true');

  const resBool = await hostGuard.isHostInstallerRunning('D:\\fake\\resources\\app.asar', {
    platform: 'win32',
    bypassTestShortCircuit: true,
    _execFileSync: () => { throw new Error('spawn EACCES'); }
  });
  assert.equal(resBool, true, 'isHostInstallerRunning 异常时必须返回 true');

  const resClean = await hostGuard.checkHostInstallerRunning('D:\\fake\\resources\\app.asar', {
    platform: 'win32',
    bypassTestShortCircuit: true,
    _execFileSync: () => '"explorer.exe","1234","Console","1","10,000 K"\r\n'
  });
  assert.equal(resClean.running, false);
  assert.equal(resClean.uncertain, false);
});

test('修复2-官方更新--updated窗口6条件全满足时仅用优雅关闭单次自动重启，并落盘防守护重启二次触发', async (t) => {
  const cli = require('./cli');
  const { inspectHostRecoveryState } = require('./host-recovery');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-polish-autocycle-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const stateDir = path.join(root, 'state');
  const hostDir = path.join(root, 'Antigravity', 'resources');
  const activeAsar = await createHostAsarFixture(hostDir, '2.38.0');
  await install({ path: activeAsar, stateDir, noHotInject: true, pureMeterOnly: true, skipGuardRefresh: true });

  await createHostAsarFixture(hostDir, '2.39.0');
  let hostRunning = true;
  const closeModes = [];
  const relaunched = [];
  const notifications = [];

  const res = await cli.runWatchDaemon({
    stateDir,
    customPath: activeAsar,
    persistent: true,
    platform: 'win32',
    silent: true,
    handleSignals: false,
    pollIntervalMs: 5,
    maxCycles: 2,
    debounceStableChecks: 1,
    _isInstallerRunning: async () => false,
    _isHostRunning: async () => hostRunning,
    _discoverWindow: async () => ({ running: false, pageFound: false }),
    _inspectWindowsTarget: async () => ({
      ok: true,
      running: hostRunning,
      pids: hostRunning ? [7001] : [],
      mainPids: hostRunning ? [7001] : [],
      hasUpdatedFlag: true,
      newestMainAgeMs: 4000,
      newestMainCreationMs: Date.now() - 4000,
      execPath: path.join(root, 'Antigravity', 'Antigravity.exe')
    }),
    _closePids: async (_pids, mode) => {
      closeModes.push(mode);
      if (mode === 'graceful') hostRunning = false;
    },
    _relaunchHost: (execPath) => {
      relaunched.push(execPath);
      hostRunning = true;
      return { ok: true, pid: 7002 };
    },
    _sendNotification: (n) => { notifications.push(n); return { ok: true }; }
  });

  assert.equal(res.ok, true);
  assert.deepEqual(closeModes, ['graceful'], '只允许正常关闭窗口（graceful），绝不允许强杀');
  assert.equal(relaunched.length, 1, '补丁写完后应自动重新打开客户端一次');
  assert.equal(inspectHostRecoveryState({ asarPath: activeAsar, stateDir }).state, 'healthy');

  // 检查磁盘已持久化该版本自动重启记录
  const targetKey = computeAsarTargetKey(activeAsar);
  const persisted = hostGuard.readTargetGuardState(stateDir, targetKey);
  assert.ok(Array.isArray(persisted?.autoRestartedVersions) && persisted.autoRestartedVersions.includes('2.39.0'),
    'guard-state.json 必须持久化记录已自动重启过的版本号');

  // 模拟守护进程重启后再次面对同版本 2.39.0 覆盖：绝不能再次自动重启
  await createHostAsarFixture(hostDir, '2.39.0');
  const fut = new Date(Date.now() + 4000);
  fs.utimesSync(activeAsar, fut, fut);
  let secondCloseCalls = 0;
  let secondRelaunchCalls = 0;
  const secondNotifs = [];
  await cli.runWatchDaemon({
    stateDir,
    customPath: activeAsar,
    persistent: true,
    platform: 'win32',
    silent: true,
    handleSignals: false,
    pollIntervalMs: 5,
    maxCycles: 2,
    debounceStableChecks: 1,
    _isInstallerRunning: async () => false,
    _isHostRunning: async () => true,
    _discoverWindow: async () => ({ running: false, pageFound: false }),
    _inspectWindowsTarget: async () => ({
      ok: true,
      running: true,
      pids: [7010],
      mainPids: [7010],
      hasUpdatedFlag: true,
      newestMainAgeMs: 2000,
      newestMainCreationMs: Date.now() - 2000,
      execPath: path.join(root, 'Antigravity', 'Antigravity.exe')
    }),
    _closePids: async () => { secondCloseCalls++; },
    _relaunchHost: () => { secondRelaunchCalls++; return { ok: true, pid: 7011 }; },
    _sendNotification: (n) => { secondNotifs.push(n); return { ok: true }; }
  });
  assert.equal(secondCloseCalls, 0, '同版本已自动重启过，守护重启后绝不能再次关闭窗口');
  assert.equal(secondRelaunchCalls, 0);
  assert.ok(secondNotifs.some(n => n.kind === 'restart_required'), '跳过二次自动重启时必须改发系统通知');
});

test('修复2-优雅关闭超时绝不强杀进程，立即放弃并改发系统通知', async (t) => {
  const cli = require('./cli');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-polish-closetimeout-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const stateDir = path.join(root, 'state');
  const hostDir = path.join(root, 'Antigravity', 'resources');
  const activeAsar = await createHostAsarFixture(hostDir, '2.38.0');
  await install({ path: activeAsar, stateDir, noHotInject: true, pureMeterOnly: true, skipGuardRefresh: true });
  await createHostAsarFixture(hostDir, '2.39.0');

  const closeModes = [];
  const notifications = [];
  let relaunched = 0;

  await cli.runWatchDaemon({
    stateDir,
    customPath: activeAsar,
    persistent: true,
    platform: 'win32',
    silent: true,
    handleSignals: false,
    pollIntervalMs: 5,
    maxCycles: 2,
    debounceStableChecks: 1,
    freshUpdateCloseTimeoutMs: 200,
    _isInstallerRunning: async () => false,
    _isHostRunning: async () => true,
    _discoverWindow: async () => ({ running: false, pageFound: false }),
    _inspectWindowsTarget: async () => ({
      ok: true,
      running: true,
      pids: [7101],
      mainPids: [7101],
      hasUpdatedFlag: true,
      newestMainAgeMs: 3000,
      newestMainCreationMs: Date.now() - 3000,
      execPath: path.join(root, 'Antigravity', 'Antigravity.exe')
    }),
    // 模拟弹确认框未退出：优雅关闭后进程仍在运行
    _closePids: async (_pids, mode) => { closeModes.push(mode); },
    _relaunchHost: () => { relaunched++; return { ok: true }; },
    _sendNotification: (n) => { notifications.push(n); return { ok: true }; }
  });

  assert.deepEqual(closeModes, ['graceful'], '窗口不退出时绝不允许升级为 force 强杀');
  assert.equal(relaunched, 0, '窗口未退出时不得重启');
  assert.ok(notifications.some(n => n.kind === 'restart_required'), '优雅关闭超时后必须放弃并改发系统通知');
});

test('修复2-非--updated、超过45秒、或无法判定启动时间的窗口一律不关闭，只发系统通知', async (t) => {
  const cli = require('./cli');
  const cases = [
    { name: '用户自开窗口(无--updated)', hasUpdatedFlag: false, newestMainAgeMs: 2000 },
    { name: '启动超过45秒', hasUpdatedFlag: true, newestMainAgeMs: 46000 },
    { name: '无法判定启动时间(null)', hasUpdatedFlag: true, newestMainAgeMs: null }
  ];

  for (const tc of cases) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-polish-noguess-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const stateDir = path.join(root, 'state');
    const hostDir = path.join(root, 'Antigravity', 'resources');
    const activeAsar = await createHostAsarFixture(hostDir, '2.38.0');
    await install({ path: activeAsar, stateDir, noHotInject: true, pureMeterOnly: true, skipGuardRefresh: true });
    await createHostAsarFixture(hostDir, '2.39.0');

    let closeCalls = 0;
    const notifications = [];
    await cli.runWatchDaemon({
      stateDir,
      customPath: activeAsar,
      persistent: true,
      platform: 'win32',
      silent: true,
      handleSignals: false,
      pollIntervalMs: 5,
      maxCycles: 2,
      debounceStableChecks: 1,
      _isInstallerRunning: async () => false,
      _isHostRunning: async () => true,
      _discoverWindow: async () => ({ running: false, pageFound: false }),
      _inspectWindowsTarget: async () => ({
        ok: true,
        running: true,
        pids: [7201],
        mainPids: [7201],
        hasUpdatedFlag: tc.hasUpdatedFlag,
        newestMainAgeMs: tc.newestMainAgeMs,
        newestMainCreationMs: tc.newestMainAgeMs == null ? null : (Date.now() - tc.newestMainAgeMs),
        execPath: path.join(root, 'Antigravity', 'Antigravity.exe')
      }),
      _closePids: async () => { closeCalls++; },
      _sendNotification: (n) => { notifications.push(n); return { ok: true }; }
    });
    assert.equal(closeCalls, 0, `${tc.name}: 绝不可自动关闭窗口`);
    assert.ok(notifications.some(n => n.kind === 'restart_required'), `${tc.name}: 必须发送系统通知`);
  }
});

test('修复2-竞态保护: 用户秒退重开导致写盘锁冲突时，不损坏原文件且发送明确提示通知', async (t) => {
  const crypto = require('crypto');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-polish-lockrace-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const stateDir = path.join(root, 'state');
  const hostDir = path.join(root, 'Antigravity', 'resources');
  const activeAsar = await createHostAsarFixture(hostDir, '2.38.0');
  await install({ path: activeAsar, stateDir, noHotInject: true, pureMeterOnly: true, skipGuardRefresh: true });
  await createHostAsarFixture(hostDir, '2.39.0');
  const origSha = crypto.createHash('sha256').update(fs.readFileSync(activeAsar)).digest('hex');

  const notifications = [];
  const tick = await hostGuard.evaluateGuardTick({
    stateDir,
    customPath: activeAsar,
    platform: 'win32',
    debounceStableChecks: 1,
    tracker: hostGuard.createGuardTracker(),
    _isInstallerRunning: async () => false,
    _isHostRunning: async () => false,
    _recoverHost: async () => ({ ok: false, action: 'locked', reason: 'EBUSY: resource busy or locked' }),
    _sendNotification: (n) => { notifications.push(n); return { ok: true }; }
  });

  assert.equal(tick.action, 'locked_deferred');
  assert.equal(tick.status, 'waiting_host_exit_for_recovery');
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(activeAsar)).digest('hex'), origSha, '锁冲突时绝不可损坏原 app.asar');
  assert.ok(notifications.some(n => n.kind === 'locked_retry'), '秒退重开撞上写盘锁时不能静默丢插件，必须发明确系统通知');
});

