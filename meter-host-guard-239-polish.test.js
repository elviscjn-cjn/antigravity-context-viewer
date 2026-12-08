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

test('修复3-Windows AppUserModelId 登记与卸载清理，且测试模式不碰真实注册表', async (t) => {
  assert.equal(typeof hostGuard.ensureWindowsNotificationAppId, 'function', '必须导出 ensureWindowsNotificationAppId');
  assert.equal(typeof hostGuard.removeWindowsNotificationAppId, 'function', '必须导出 removeWindowsNotificationAppId');

  const regCalls = [];
  const execStub = (cmd, args) => {
    regCalls.push([cmd, ...args]);
    return 'The operation completed successfully.';
  };

  const regRes = hostGuard.ensureWindowsNotificationAppId({
    platform: 'win32',
    bypassTestShortCircuit: true,
    _execFileSync: execStub
  });
  assert.equal(regRes.ok, true);
  assert.ok(
    regCalls.some(c => c[0].toLowerCase().includes('reg') && c.join(' ').includes('HKCU\\Software\\Classes\\AppUserModelId\\AntigravityContextViewer') && c.join(' ').includes('Antigravity Context Viewer')),
    '必须在 HKCU AppUserModelId 下登记 AntigravityContextViewer 与 DisplayName=Antigravity Context Viewer'
  );

  const rmRes = hostGuard.removeWindowsNotificationAppId({
    platform: 'win32',
    bypassTestShortCircuit: true,
    _execFileSync: execStub
  });
  assert.equal(rmRes.ok, true);
  assert.ok(
    regCalls.some(c => c[0].toLowerCase().includes('reg') && c.includes('delete') && c.join(' ').includes('HKCU\\Software\\Classes\\AppUserModelId\\AntigravityContextViewer')),
    '卸载清理时必须删除 HKCU AppUserModelId 登记项'
  );
});

test('修复3-系统通知等待退出码与输出校验，失败写日志且不记为已通知', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-polish-notif-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const stateDir = path.join(root, 'state');

  // 场景 A: PowerShell 失败 -> ok=false，必须写入 host-guard.log
  const failRes = hostGuard.sendSystemNotification({
    kind: 'recovered',
    version: '2.39.0'
  }, {
    platform: 'win32',
    stateDir,
    lang: 'ja',
    bypassTestShortCircuit: true,
    _execFileSync: (cmd) => {
      if (String(cmd).toLowerCase().includes('reg')) return 'OK';
      const err = new Error('ToastNotificationManager failed');
      err.status = 1;
      err.stderr = 'Access denied';
      throw err;
    }
  });
  assert.equal(failRes.ok, false, 'PowerShell 失败时绝不能返回 ok=true');
  const logText = fs.readFileSync(hostGuard.getGuardLogPath(stateDir), 'utf8');
  assert.match(logText, /notification_failed/, '通知失败必须写入 host-guard.log');

  // 场景 B: evaluateGuardTick 中通知发送失败时绝不能把失败记入 lastNotification
  const hostDir = path.join(root, 'Antigravity', 'resources');
  const activeAsar = await createHostAsarFixture(hostDir, '2.38.0');
  await install({ path: activeAsar, stateDir, noHotInject: true, pureMeterOnly: true, skipGuardRefresh: true });
  await createHostAsarFixture(hostDir, '2.39.0');
  const targetKey = computeAsarTargetKey(activeAsar);
  const tick = await hostGuard.evaluateGuardTick({
    stateDir,
    customPath: activeAsar,
    platform: 'win32',
    debounceStableChecks: 1,
    tracker: hostGuard.createGuardTracker(),
    _isInstallerRunning: async () => false,
    _isHostRunning: async () => true,
    _sendNotification: () => ({ ok: false, error: 'toast_failed' })
  });
  assert.equal(tick.action, 'defer_until_host_exit');
  const persisted = hostGuard.readTargetGuardState(stateDir, targetKey);
  assert.equal(persisted.lastNotification || null, null, '通知失败时绝不可写入 lastNotification');

  // 场景 C: PowerShell 成功返回 TOAST_SENT_OK 且使用 -EncodedCommand UTF-16LE 传递多语种文本
  let capturedPsArgs = null;
  const okRes = hostGuard.sendSystemNotification({
    kind: 'recovered',
    version: '2.39.0'
  }, {
    platform: 'win32',
    stateDir,
    lang: 'ar',
    bypassTestShortCircuit: true,
    _execFileSync: (cmd, args) => {
      if (String(cmd).toLowerCase().includes('reg')) return 'OK';
      capturedPsArgs = args;
      return 'TOAST_SENT_OK\r\n';
    }
  });
  assert.equal(okRes.ok, true);
  assert.ok(Array.isArray(capturedPsArgs) && capturedPsArgs.includes('-EncodedCommand'), '必须用 -EncodedCommand 避免 Windows 代码页乱码');
  const encIdx = capturedPsArgs.indexOf('-EncodedCommand');
  const decodedPs = Buffer.from(capturedPsArgs[encIdx + 1], 'base64').toString('utf16le');
  assert.ok(decodedPs.includes('AntigravityContextViewer') && decodedPs.includes('2.39.0'));
});

test('修复3-全部20种语言通知文案完整、优先级回退正确且消灭硬编码中文通知', async (t) => {
  assert.equal(typeof hostGuard.formatGuardNotification, 'function', '必须导出 formatGuardNotification');
  assert.equal(typeof hostGuard.resolveNotificationLanguage, 'function', '必须导出 resolveNotificationLanguage');

  const all20 = [
    'zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'pt-BR', 'it',
    'ru', 'uk', 'ar', 'hi', 'id', 'vi', 'th', 'tr', 'nl', 'pl'
  ];
  const kinds = ['restart_required', 'ready_restart_required', 'recovered', 'incompatible', 'locked_retry'];
  for (const lang of all20) {
    for (const kind of kinds) {
      const msg = hostGuard.formatGuardNotification(kind, { version: '2.39.0' }, { lang });
      assert.ok(msg && typeof msg.title === 'string' && msg.title.trim().length > 0, `${lang}/${kind} title 不能为空`);
      assert.ok(typeof msg.body === 'string' && msg.body.trim().length > 0, `${lang}/${kind} body 不能为空`);
      assert.ok(msg.body.includes('2.39.0'), `${lang}/${kind} body 应包含版本号 2.39.0`);
      if (lang !== 'zh-CN' && lang !== 'zh-TW' && lang !== 'ja') {
        assert.ok(!/[\u4e00-\u9fff]/.test(msg.title + msg.body), `${lang}/${kind} 不得混入中文字符`);
      }
    }
  }

  // 语言解析优先级：面板语言 -> 跟随客户端语言 -> 系统语言
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-polish-lang-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const stateDir = path.join(root, 'state');
  const settingsPath = path.join(root, 'custom_plan_v1.json');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(settingsPath, JSON.stringify({ uiPreferences: { panelLanguage: 'ko' } }), 'utf8');
  assert.equal(hostGuard.resolveNotificationLanguage({ stateDir, settingsPath, systemLocale: 'en-US' }), 'ko', '有面板语言时优先使用面板语言');

  // 面板跟随客户端时读客户端语言
  fs.writeFileSync(settingsPath, JSON.stringify({ uiPreferences: { panelLanguage: 'follow' } }), 'utf8');
  fs.writeFileSync(path.join(stateDir, 'modules.json'), JSON.stringify({
    modules: { chinese: { enabled: true, language: 'zh-CN' } }
  }), 'utf8');
  assert.equal(hostGuard.resolveNotificationLanguage({ stateDir, settingsPath, systemLocale: 'ja-JP' }), 'zh-CN', '跟随客户端时应读取客户端语言');

  // 读不到客户端语言时回退系统语言
  fs.rmSync(path.join(stateDir, 'modules.json'), { force: true });
  assert.equal(hostGuard.resolveNotificationLanguage({ stateDir, settingsPath, systemLocale: 'ja-JP' }), 'ja', '无客户端语言时应回退系统语言');

  // 检查 cli.js 与 host-guard.js 不再存在硬编码中文通知
  const cliSrc = fs.readFileSync(path.join(__dirname, 'cli.js'), 'utf8');
  assert.ok(!cliSrc.includes("title: '插件已自动恢复就绪'"), 'cli.js 不得再硬编码中文通知');
  assert.ok(!cliSrc.includes("title: '插件已准备好自动恢复'"), 'cli.js 不得再硬编码中文通知');
});


