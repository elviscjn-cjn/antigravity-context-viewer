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
