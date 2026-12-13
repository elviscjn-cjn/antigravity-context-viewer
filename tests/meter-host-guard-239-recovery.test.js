'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const { builtinAsar } = require('../lib/asar-engine');
const { loadModulesConfig, saveModulesConfig } = require('../lib/modules-config');
const { install } = require('../lib/install');
const { restore } = require('../lib/restore');
const { inspectHostRecoveryState } = require('../lib/host-recovery');
const hostGuard = require('../lib/host-guard');
const cli = require('../cli');

function sha256(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

async function createHostAsarFixture(dir, version = '2.38.0', options = {}) {
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-239-guard-src-'));
  try {
    fs.mkdirSync(path.join(src, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(src, 'package.json'), JSON.stringify({ name: 'antigravity', version }), 'utf8');
    const utilsContent = options.incompatible
      ? `'use strict';\nfunction setupNodeWrapper(env) { return env; }\nfunction createWindow(url) { customUnknownLoader(url); }\n`
      : [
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

function makeExecStub(responses = {}) {
  const calls = [];
  const exec = (cmd, args) => {
    calls.push([cmd, ...args]);
    const joined = `${cmd} ${args.join(' ')}`;
    for (const [k, v] of Object.entries(responses)) {
      if (joined.includes(k)) {
        if (v instanceof Error) throw v;
        return typeof v === 'function' ? v(cmd, args) : v;
      }
    }
    return '';
  };
  return { exec, calls };
}

test('2.1 回归 1: Windows/Linux 标准版新安装默认开启自动恢复; macOS 与插件版默认关闭', () => {
  assert.equal(typeof hostGuard.resolveHostGuardPreference, 'function', 'host-guard 必须导出 resolveHostGuardPreference');

  const winFresh = hostGuard.resolveHostGuardPreference(null, { platform: 'win32', isNativePlugin: false });
  assert.equal(winFresh.effectiveEnabled, true, 'Windows 标准版新安装应默认开启');
  assert.equal(winFresh.legacyPromptNeeded, false);

  const linuxFresh = hostGuard.resolveHostGuardPreference(null, { platform: 'linux', isNativePlugin: false });
  assert.equal(linuxFresh.effectiveEnabled, true, 'Linux 标准版新安装应默认开启');

  const macFresh = hostGuard.resolveHostGuardPreference(null, { platform: 'darwin', isNativePlugin: false });
  assert.equal(macFresh.effectiveEnabled, false, 'macOS 应保持默认关闭');

  const pluginFresh = hostGuard.resolveHostGuardPreference(null, { platform: 'win32', isNativePlugin: true });
  assert.equal(pluginFresh.effectiveEnabled, false, '插件版应保持默认关闭');
});

test('2.1 回归 2: 卸载只停进程和移除自启，不改用户选择；重新安装按原选择自动恢复', async (t) => {
  assert.equal(typeof hostGuard.stopHostGuardForUninstall, 'function', 'host-guard 必须导出 stopHostGuardForUninstall');

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-239-reinstall-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const stateDir = path.join(root, 'state');
  const hostDir = path.join(root, 'Antigravity', 'resources');
  const activeAsar = await createHostAsarFixture(hostDir, '2.38.0');
  const { exec } = makeExecStub({ 'reg query': new Error('not found') });

  // 1. 启用守护
  const enabled = await hostGuard.enableHostGuard({
    stateDir,
    asarPath: activeAsar,
    platform: 'win32',
    exec,
    nodePath: 'C:\\Program Files\\nodejs\\node.exe',
    _spawnDaemon: () => 50101
  });
  assert.equal(enabled.ok, true);
  assert.equal(loadModulesConfig({ stateDir }).modules.hostGuard.preference, 'enabled');

  // 2. 卸载停止守护（不得改写用户选择为 disabled）
  const stopped = await hostGuard.stopHostGuardForUninstall({
    stateDir,
    asarPath: activeAsar,
    platform: 'win32',
    exec
  });
  assert.equal(stopped.ok, true);
  const cfgAfterUninstall = loadModulesConfig({ stateDir });
  assert.equal(cfgAfterUninstall.modules.hostGuard.preference, 'enabled', '卸载不得改写用户的自动恢复选择');
  assert.equal(cfgAfterUninstall.modules.hostGuard.enabled, true, '用户选择应保持开启，仅运行态停用');

  // 3. 重新安装后应按原选择自动恢复启用守护
  let respawned = 0;
  const refreshed = await hostGuard.refreshActiveTargetGuardAfterInstall({
    stateDir,
    asarPath: activeAsar,
    platform: 'win32',
    exec,
    nodePath: 'C:\\Program Files\\nodejs\\node.exe',
    _spawnDaemon: () => { respawned++; return 50102; }
  });
  assert.equal(refreshed.ok, true);
  assert.equal(refreshed.mode, 'host_guard_enabled');
  assert.equal(respawned, 1, '重装后必须按用户原选择自动重新拉起守护');
});

test('2.1 回归 3: 用户主动关闭后，后续安装与升级必须尊重关闭选择', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-239-user-off-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const stateDir = path.join(root, 'state');
  const hostDir = path.join(root, 'Antigravity', 'resources');
  const activeAsar = await createHostAsarFixture(hostDir, '2.38.0');
  const { exec } = makeExecStub({ 'reg query': new Error('not found') });

  await hostGuard.disableHostGuard({
    stateDir,
    asarPath: activeAsar,
    platform: 'win32',
    exec
  });
  const cfg = loadModulesConfig({ stateDir });
  assert.equal(cfg.modules.hostGuard.enabled, false);
  assert.equal(cfg.modules.hostGuard.preference, 'disabled');
  assert.equal(cfg.modules.hostGuard.disabledBy, 'user');

  let spawned = 0;
  const refreshed = await hostGuard.refreshActiveTargetGuardAfterInstall({
    stateDir,
    asarPath: activeAsar,
    platform: 'win32',
    exec,
    _spawnDaemon: () => { spawned++; return 50201; }
  });
  assert.equal(spawned, 0, '用户主动关闭后升级或重装不得擅自开启守护');
  assert.equal(refreshed.mode, 'none');
  const ov = hostGuard.getHostGuardOverview({ stateDir, asarPath: activeAsar, platform: 'win32', exec });
  assert.equal(ov.enabled, false);
  assert.equal(ov.legacyDisabledPromptNeeded, false, '用户明确关闭后不应弹旧配置提示');
});

test('2.1 回归 4: 旧版本留下的不明 enabled: false 不直接改写，只提示一次后收敛', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-239-legacy-off-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const stateDir = path.join(root, 'state');
  const hostDir = path.join(root, 'Antigravity', 'resources');
  const activeAsar = await createHostAsarFixture(hostDir, '2.38.0');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(path.join(stateDir, 'modules.json'), JSON.stringify({
    schemaVersion: '0.8.8',
    modules: {
      meter: { enabled: true },
      chinese: { enabled: false, language: 'en' },
      proxy: { enabled: false },
      hostGuard: { enabled: false, mode: 'auto', targetPath: activeAsar, cdpPort: null, lastUpdated: '2026-12-06T08:45:04.000Z' }
    }
  }, null, 2), 'utf8');

  const { exec } = makeExecStub({ 'reg query': new Error('not found') });
  const ov1 = hostGuard.getHostGuardOverview({ stateDir, asarPath: activeAsar, platform: 'win32', exec });
  assert.equal(ov1.enabled, false, '不明旧关闭不得直接改写为开启');
  assert.equal(ov1.legacyDisabledPromptNeeded, true, '应对旧版不明关闭展示一次性选择提示');

  // 升级刷新也不得擅自强开
  let spawned = 0;
  await hostGuard.refreshActiveTargetGuardAfterInstall({
    stateDir,
    asarPath: activeAsar,
    platform: 'win32',
    exec,
    _spawnDaemon: () => { spawned++; return 50301; }
  });
  assert.equal(spawned, 0);

  // 用户在一次性提示中选择“保持关闭”后不再提示
  await hostGuard.disableHostGuard({ stateDir, asarPath: activeAsar, platform: 'win32', exec });
  const ov2 = hostGuard.getHostGuardOverview({ stateDir, asarPath: activeAsar, platform: 'win32', exec });
  assert.equal(ov2.enabled, false);
  assert.equal(ov2.legacyDisabledPromptNeeded, false, '用户确认保持关闭后不得再提示');
});

test('2.1 回归 5: 安装程序运行中不写入 app.asar；客户端运行中不强关并发送系统通知；不兼容时不写入并通知', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-239-safety-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const stateDir = path.join(root, 'state');
  const hostDir = path.join(root, 'Antigravity', 'resources');
  const activeAsar = await createHostAsarFixture(hostDir, '2.38.0');
  await install({ path: activeAsar, stateDir, noHotInject: true, pureMeterOnly: true, skipGuardRefresh: true });

  // 覆写为 2.39.0 原版
  await createHostAsarFixture(hostDir, '2.39.0');
  const orig239Sha = sha256(activeAsar);

  // 场景 A: 安装程序运行中 -> 绝不写入
  const tracker = hostGuard.createGuardTracker();
  let recoverCalls = 0;
  const tickInstaller = await hostGuard.evaluateGuardTick({
    stateDir,
    customPath: activeAsar,
    platform: 'win32',
    debounceStableChecks: 1,
    tracker,
    _isInstallerRunning: async () => true,
    _isHostRunning: async () => false,
    _recoverHost: async () => { recoverCalls++; return { ok: true, action: 'recovered' }; }
  });
  assert.equal(tickInstaller.action, 'wait_installer_exit');
  assert.equal(recoverCalls, 0);
  assert.equal(sha256(activeAsar), orig239Sha);

  // 场景 B: 安装程序已退出，用户自开的新客户端已运行（无 --updated）-> 绝不关闭，发系统通知，等待退出后恢复
  const notifications = [];
  let closeCalls = 0;
  const daemonRes = await cli.runWatchDaemon({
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
      pids: [6001],
      mainPids: [6001],
      hasUpdatedFlag: false,
      newestMainAgeMs: 1200,
      execPath: path.join(root, 'Antigravity', 'Antigravity.exe')
    }),
    _closePids: async () => { closeCalls++; },
    _sendNotification: (n) => { notifications.push(n); return { ok: true }; }
  });
  assert.equal(daemonRes.ok, true);
  assert.equal(closeCalls, 0, '用户自开客户端绝不能关闭');
  assert.equal(sha256(activeAsar), orig239Sha, '客户端运行中不抢写 app.asar');
  assert.ok(notifications.length >= 1, '来不及恢复时必须发送系统通知告知用户重启后生效');

  // 场景 C: 新版本锚点不兼容 -> 不写入、保留原版、发系统通知等待插件更新
  await createHostAsarFixture(hostDir, '2.99.0', { incompatible: true });
  const badSha = sha256(activeAsar);
  const incompatNotes = [];
  const incompatTracker = hostGuard.createGuardTracker();
  // 需要两次稳定检查（含内容哈希稳定）
  await hostGuard.evaluateGuardTick({
    stateDir,
    customPath: activeAsar,
    platform: 'win32',
    debounceStableChecks: 2,
    tracker: incompatTracker,
    _isInstallerRunning: async () => false,
    _isHostRunning: async () => false,
    _sendNotification: (n) => { incompatNotes.push(n); return { ok: true }; }
  });
  const tickIncompat = await hostGuard.evaluateGuardTick({
    stateDir,
    customPath: activeAsar,
    platform: 'win32',
    debounceStableChecks: 2,
    tracker: incompatTracker,
    _isInstallerRunning: async () => false,
    _isHostRunning: async () => false,
    _sendNotification: (n) => { incompatNotes.push(n); return { ok: true }; }
  });
  assert.equal(tickIncompat.action, 'blocked');
  assert.equal(sha256(activeAsar), badSha, '不兼容版本必须原封不动保留原版 app.asar');
  assert.ok(incompatNotes.some(n => n.kind === 'incompatible'), '不兼容时必须通知用户等待插件更新');
});

test('2.1 回归 6: 卸载还原后守护进程绝不抢写装回；守护启动失败不被吞掉', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-239-uninstall-race-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const stateDir = path.join(root, 'state');
  const hostDir = path.join(root, 'Antigravity', 'resources');
  const activeAsar = await createHostAsarFixture(hostDir, '2.38.0');
  const origSha = sha256(activeAsar);

  await install({ path: activeAsar, stateDir, noHotInject: true, pureMeterOnly: true, skipGuardRefresh: true });
  await restore({ path: activeAsar, stateDir });
  assert.equal(sha256(activeAsar), origSha);

  const tick = await hostGuard.evaluateGuardTick({
    stateDir,
    customPath: activeAsar,
    platform: 'win32',
    debounceStableChecks: 1,
    _isInstallerRunning: async () => false,
    _isHostRunning: async () => false
  });
  assert.equal(tick.action, 'noop_not_installed');
  assert.equal(sha256(activeAsar), origSha, '还原后守护进程绝不可装回插件');

  // 安装时若守护启动失败，错误必须显式暴露在 manifest.guardSync 中，不被空 catch 吞掉
  const { exec } = makeExecStub({ 'reg query': new Error('not found') });
  const installManifest = await install({
    path: activeAsar,
    stateDir,
    noHotInject: true,
    pureMeterOnly: true,
    allowRealDaemonRestartInTest: true,
    _platform: 'win32',
    exec,
    nodePath: 'C:\\Program Files\\nodejs\\node.exe',
    _spawnDaemon: () => { throw new Error('simulated_daemon_launch_error'); }
  });
  assert.ok(installManifest.guardSync, 'manifest 必须包含 guardSync');
  assert.equal(installManifest.guardSync.refresh?.ok, false, '守护启动失败必须如实上报 ok=false');
  assert.match(String(installManifest.guardSync.refresh?.error || installManifest.guardSync.refresh?.detail?.error || ''), /simulated_daemon_launch_error/);
});
