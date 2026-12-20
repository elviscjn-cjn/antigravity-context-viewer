'use strict';

/**
 * Issue #373 回归测试：
 * 验证原生插件 Sidecar 切号及自动切号后，经 relaunchDesktopHost 拉起脱离重启脚本时：
 * 1. win32 / darwin / linux 三个平台的成功返回对象均包含 supported: true（以及 ok: true / relaunching: true）；
 * 2. dispatchAccountsAction('switch') 与自动切号链路调用 relaunchDesktopHost 后绝不误触发 restoreSnapshot 回滚凭据；
 * 3. 真正不支持自动重启或启动脚本失败的环境（supported: false / ok: false / test_mode_isolated）仍保留安全回滚。
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { relaunchDesktopHost } = require('../lib/launcher-config');
const accountsMod = require('../lib/meter-accounts');

function makeTempDir(prefix = 'acm-issue373-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeMockCredStore(initialEmail = 'old@example.com') {
  let activePayload = {
    email: initialEmail,
    accessToken: 'tok-old-valid',
    refreshToken: 'ref-old-valid',
    expiresAt: new Date(Date.now() + 3600 * 1000).toISOString()
  };
  let restoreCount = 0;
  let applyCount = 0;
  return {
    getPaths: () => ({ desktopDbPath: '', ideDbPath: '', googleAccountsPath: '', oauthCredsPath: '' }),
    readWindowsSystemCredential: () => null,
    readMacKeychainCredential: () => null,
    captureSnapshot: () => ({ ...activePayload }),
    applyCredential: (cred) => {
      applyCount++;
      activePayload = { ...cred };
      return { ok: true };
    },
    restoreSnapshot: (snap) => {
      restoreCount++;
      activePayload = { ...snap };
      return { ok: true };
    },
    getApplied: () => activePayload,
    getApplyCount: () => applyCount,
    getRestoreCount: () => restoreCount
  };
}

function createMockSpawn() {
  const calls = [];
  const spawnFn = (command, args, opts) => {
    calls.push({ command, args, opts });
    return {
      pid: 42000 + calls.length,
      unrefCalled: false,
      unref() { this.unrefCalled = true; },
      on() {}
    };
  };
  return { spawnFn, calls };
}

test('Issue #373: relaunchDesktopHost 在 win32 / darwin / linux 三个平台成功返回对象均包含 supported: true', (t) => {
  const tmpDir = makeTempDir('acm-373-platforms-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const cases = [
    {
      platform: 'win32',
      execPath: 'C:\\Program Files\\Antigravity\\Antigravity.exe',
      extra: { _nodePath: '' }
    },
    {
      platform: 'darwin',
      execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
      extra: {}
    },
    {
      platform: 'linux',
      execPath: '/usr/bin/antigravity',
      extra: {}
    }
  ];

  for (const c of cases) {
    const { spawnFn, calls } = createMockSpawn();
    const stateDir = path.join(tmpDir, `state-${c.platform}`);
    const homeDir = path.join(tmpDir, `home-${c.platform}`);
    fs.mkdirSync(stateDir, { recursive: true });
    fs.mkdirSync(homeDir, { recursive: true });

    const res = relaunchDesktopHost({
      platform: c.platform,
      stateDir,
      homeDir,
      appDataDir: homeDir,
      execPath: c.execPath,
      cdpEnabled: true,
      proxySpec: { enabled: false },
      _existsSync: () => true,
      _spawn: spawnFn,
      ...c.extra
    });

    assert.equal(res.ok, true, `${c.platform}: relaunchDesktopHost 应返回 ok: true`);
    assert.equal(res.supported, true, `${c.platform}: relaunchDesktopHost 成功返回必须包含 supported: true`);
    assert.equal(res.relaunching, true, `${c.platform}: relaunchDesktopHost 应返回 relaunching: true`);
    assert.equal(res.platform, c.platform, `${c.platform}: 应回传目标平台`);
    assert.equal(calls.length, 1, `${c.platform}: 应实际拉起 1 次脱离重启子进程`);
  }
});

test('Issue #373: dispatchAccountsAction Sidecar 手动切号调用 relaunchDesktopHost 后绝不回滚目标凭据（三平台全覆盖）', async (t) => {
  const tmpDir = makeTempDir('acm-373-dispatch-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  for (const platform of ['win32', 'darwin', 'linux']) {
    const stateDir = path.join(tmpDir, `state-${platform}`);
    const homeDir = path.join(tmpDir, `home-${platform}`);
    fs.mkdirSync(stateDir, { recursive: true });
    fs.mkdirSync(homeDir, { recursive: true });

    const credStore = makeMockCredStore('old@example.com');
    const { spawnFn, calls } = createMockSpawn();
    const mgr = accountsMod.createAccountsManager({
      stateDir,
      credentialStore: credStore,
      getHostUserStatus: async () => ({ email: 'old@example.com' }),
      restartLanguageServers: async () => ({ ok: true })
    });

    const futureIso = new Date(Date.now() + 2 * 3600 * 1000).toISOString();
    mgr.addAccountWithCredential({
      email: 'old@example.com',
      accessToken: 'tok-old-valid',
      refreshToken: 'ref-old-valid',
      expiresAt: futureIso
    });
    mgr.addAccountWithCredential({
      email: 'target@example.com',
      accessToken: 'tok-target-valid',
      refreshToken: 'ref-target-valid',
      expiresAt: futureIso
    });
    await mgr.detectCurrentActiveAccount();

    const execPath = platform === 'win32'
      ? 'C:\\Program Files\\Antigravity\\Antigravity.exe'
      : (platform === 'darwin' ? '/Applications/Antigravity.app/Contents/MacOS/Antigravity' : '/usr/bin/antigravity');

    const out = await accountsMod.dispatchAccountsAction(
      mgr,
      { action: 'switch', email: 'target@example.com' },
      {
        requiresClientRestart: true,
        canAutoRestart: true,
        allowManualRestartPending: true,
        executionMode: 'native-sidecar',
        restartClient: () => relaunchDesktopHost({
          platform,
          stateDir,
          homeDir,
          appDataDir: homeDir,
          execPath,
          cdpEnabled: true,
          proxySpec: { enabled: false },
          _existsSync: () => true,
          _spawn: spawnFn,
          ...(platform === 'win32' ? { _nodePath: '' } : {})
        })
      }
    );

    assert.equal(out.ok, true, `${platform}: Sidecar 切号应返回 ok: true，实得: ${JSON.stringify(out)}`);
    assert.equal(out.restartPending, true, `${platform}: 应进入 restartPending 等待客户端重启生效`);
    assert.notEqual(out.rolledBack, true, `${platform}: 严禁误触发回滚`);
    assert.equal(calls.length, 1, `${platform}: 应触发 1 次重启脚本拉起`);
    assert.equal(credStore.getApplyCount(), 1, `${platform}: 应写入目标凭据 1 次`);
    assert.equal(credStore.getRestoreCount(), 0, `${platform}: 成功拉起重启脚本后 restoreSnapshot 调用次数必须为 0`);
    assert.equal(credStore.getApplied().email, 'target@example.com', `${platform}: 磁盘/凭据库必须保持目标账号凭据`);
    assert.equal(credStore.getApplied().accessToken, 'tok-target-valid', `${platform}: 目标账号 accessToken 不得被覆盖回旧值`);
    assert.equal(out.overview?.autoSwitchStatus?.lastResult?.restartPending, true, `${platform}: overview 应记录待重启态`);
    assert.equal(out.overview?.autoSwitchStatus?.lastResult?.toEmail, 'target@example.com', `${platform}: overview 应记录目标邮箱`);
  }
});

test('Issue #373: 自动切号链路经 relaunchDesktopHost 重启时不回滚，且兼容 ok+relaunching 契约', async (t) => {
  const tmpDir = makeTempDir('acm-373-autoswitch-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const stateDir = path.join(tmpDir, 'state');
  const homeDir = path.join(tmpDir, 'home');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(homeDir, { recursive: true });

  const credStore = makeMockCredStore('old@example.com');
  const { spawnFn } = createMockSpawn();
  const mgr = accountsMod.createAccountsManager({
    stateDir,
    credentialStore: credStore,
    getHostUserStatus: async () => ({ email: 'old@example.com' }),
    restartLanguageServers: async () => ({ ok: true })
  });
  const futureIso = new Date(Date.now() + 2 * 3600 * 1000).toISOString();
  mgr.addAccountWithCredential({
    email: 'old@example.com',
    accessToken: 'tok-old-valid',
    refreshToken: 'ref-old-valid',
    expiresAt: futureIso
  });
  mgr.addAccountWithCredential({
    email: 'auto@example.com',
    accessToken: 'tok-auto-valid',
    refreshToken: 'ref-auto-valid',
    expiresAt: futureIso
  });
  await mgr.detectCurrentActiveAccount();

  const res = await mgr.switchActiveAccount('auto@example.com', {
    trigger: 'auto_switch',
    requiresClientRestart: true,
    skipTokenRefresh: true,
    restartClient: () => relaunchDesktopHost({
      platform: 'win32',
      stateDir,
      homeDir,
      appDataDir: homeDir,
      execPath: 'C:\\Program Files\\Antigravity\\Antigravity.exe',
      cdpEnabled: true,
      proxySpec: { enabled: false },
      _existsSync: () => true,
      _spawn: spawnFn,
      _nodePath: ''
    })
  });

  assert.equal(res.ok, true, '自动切号经 relaunchDesktopHost 重启必须成功');
  assert.equal(res.restartPending, true, '自动切号应进入 restartPending');
  assert.equal(credStore.getRestoreCount(), 0, '自动切号成功拉起重启脚本后不得回滚凭据');
  assert.equal(credStore.getApplied().email, 'auto@example.com', '凭据存储必须保留自动切号目标账号');

  // 兜底兼容：即便调用方仅返回 { ok: true, relaunching: true }（未显式写 supported: false），也不应误回滚
  const credStore2 = makeMockCredStore('old@example.com');
  const stateDir2 = path.join(tmpDir, 'state-compat');
  fs.mkdirSync(stateDir2, { recursive: true });
  const mgr2 = accountsMod.createAccountsManager({
    stateDir: stateDir2,
    credentialStore: credStore2,
    getHostUserStatus: async () => ({ email: 'old@example.com' }),
    restartLanguageServers: async () => ({ ok: true })
  });
  mgr2.addAccountWithCredential({ email: 'old@example.com', accessToken: 'tok-old', refreshToken: 'ref-old', expiresAt: futureIso });
  mgr2.addAccountWithCredential({ email: 'compat@example.com', accessToken: 'tok-compat', refreshToken: 'ref-compat', expiresAt: futureIso });
  await mgr2.detectCurrentActiveAccount();
  const res2 = await mgr2.switchActiveAccount('compat@example.com', {
    skipTokenRefresh: true,
    restartClient: async () => ({ ok: true, relaunching: true })
  });
  assert.equal(res2.ok, true, '返回 { ok: true, relaunching: true } 时应视为成功拉起重启');
  assert.equal(credStore2.getRestoreCount(), 0, '返回 { ok: true, relaunching: true } 时不得回滚凭据');
  assert.equal(credStore2.getApplied().email, 'compat@example.com');
});

test('Issue #373: 真正不支持自动重启或重启失败时，仍必须保留安全回滚并恢复原凭据', async (t) => {
  const tmpDir = makeTempDir('acm-373-rollback-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const futureIso = new Date(Date.now() + 2 * 3600 * 1000).toISOString();

  const failCases = [
    {
      name: 'explicit_unsupported',
      restartReturn: { ok: true, supported: false, error: '当前运行环境不支持自动重启' }
    },
    {
      name: 'explicit_unsupported_even_with_relaunching',
      restartReturn: { ok: true, supported: false, relaunching: true, error: '显式声明不支持' }
    },
    {
      name: 'relaunch_failed_ok_false',
      restartReturn: { ok: false, supported: true, error: '拉起脱离重启进程失败' }
    },
    {
      name: 'test_mode_isolated_blocked',
      restartReturn: { ok: false, blocked: true, reason: 'test_mode_isolated' }
    },
    {
      name: 'empty_object_contract_violation',
      restartReturn: {}
    }
  ];

  for (const fc of failCases) {
    const stateDir = path.join(tmpDir, `state-${fc.name}`);
    fs.mkdirSync(stateDir, { recursive: true });
    const credStore = makeMockCredStore('old@example.com');
    const mgr = accountsMod.createAccountsManager({
      stateDir,
      credentialStore: credStore,
      getHostUserStatus: async () => ({ email: 'old@example.com' }),
      restartLanguageServers: async () => ({ ok: true })
    });
    mgr.addAccountWithCredential({
      email: 'old@example.com',
      accessToken: 'tok-old-valid',
      refreshToken: 'ref-old-valid',
      expiresAt: futureIso
    });
    mgr.addAccountWithCredential({
      email: 'target@example.com',
      accessToken: 'tok-target-valid',
      refreshToken: 'ref-target-valid',
      expiresAt: futureIso
    });
    await mgr.detectCurrentActiveAccount();

    const out = await accountsMod.dispatchAccountsAction(
      mgr,
      { action: 'switch', email: 'target@example.com' },
      {
        requiresClientRestart: true,
        canAutoRestart: true,
        restartClient: async () => fc.restartReturn
      }
    );

    assert.equal(out.ok, false, `${fc.name}: 不支持/失败场景必须返回 ok: false`);
    assert.equal(out.rolledBack, true, `${fc.name}: 不支持/失败场景必须触发安全回滚`);
    assert.equal(credStore.getRestoreCount(), 1, `${fc.name}: 必须调用 1 次 restoreSnapshot`);
    assert.equal(credStore.getApplied().email, 'old@example.com', `${fc.name}: 原账号凭据必须已恢复`);
    assert.equal(credStore.getApplied().accessToken, 'tok-old-valid', `${fc.name}: 原账号 accessToken 必须已恢复`);
  }
});
