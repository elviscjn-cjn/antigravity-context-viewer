'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { EventEmitter } = require('node:events');

const {
  createDefaultSystemCredentialStore,
  createAccountsManager,
  openExternalUrlWithOsFallback,
  inferOAuthSlot
} = require('../lib/meter-accounts');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createFakeWinSlottedCredStore({ homeDir, appDataDir }) {
  const winSlots = new Map();
  const baseStore = createDefaultSystemCredentialStore({
    platform: 'win32',
    homeDir,
    appDataDir,
    isolateEnvAppData: true,
    disableOsKeyring: false
  });
  baseStore.readWindowsSystemCredential = (account = 'antigravity') => {
    const val = winSlots.get(account);
    return val ? JSON.parse(JSON.stringify(val)) : null;
  };
  baseStore.writeWindowsSystemCredential = (payloadObj, account = 'antigravity') => {
    const parsed = typeof payloadObj === 'string' ? JSON.parse(payloadObj) : JSON.parse(JSON.stringify(payloadObj));
    winSlots.set(account, parsed);
    return { ok: true, account };
  };
  baseStore.deleteWindowsSystemCredential = (account = 'antigravity-unified') => {
    winSlots.delete(account);
    return { ok: true, account };
  };
  return { store: baseStore, winSlots };
}

test('Windows URL 打开器首选 rundll32.exe 且 100% 保留 OAuth 多参数 & 零截断，失败时降级 PowerShell env 传参', () => {
  const oauthUrl = 'https://accounts.google.com/o/oauth2/auth?client_id=1071006060591-demo.apps.googleusercontent.com&redirect_uri=http%3A%2F%2F127.0.0.1%3A51121&response_type=code&scope=email+profile&access_type=offline&prompt=select_account+consent&state=abc123def456';

  const calls = [];
  const fakeSpawn = (cmd, args, opts) => {
    calls.push({ cmd, args, opts });
    const em = new EventEmitter();
    em.unref = () => {};
    return em;
  };

  const ok = openExternalUrlWithOsFallback(oauthUrl, {
    platform: 'win32',
    electronShell: null,
    spawn: fakeSpawn
  });
  assert.equal(ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, 'rundll32.exe');
  assert.notEqual(calls[0].cmd.toLowerCase(), 'cmd');
  assert.deepEqual(calls[0].args, ['url.dll,FileProtocolHandler', oauthUrl]);
  assert.ok(calls[0].args[1].includes('&response_type=code&'));
  assert.ok(calls[0].args[1].includes('&access_type=offline&'));
  assert.ok(calls[0].args[1].includes('&state=abc123def456'));

  // rundll32 异常时自动回退 PowerShell 环境变量传参，同样零截断
  const fallbackCalls = [];
  const failingRundllSpawn = (cmd, args, opts) => {
    fallbackCalls.push({ cmd, args, opts });
    if (cmd === 'rundll32.exe') {
      throw new Error('ENOENT rundll32');
    }
    const em = new EventEmitter();
    em.unref = () => {};
    return em;
  };
  const okFb = openExternalUrlWithOsFallback(oauthUrl, {
    platform: 'win32',
    electronShell: null,
    spawn: failingRundllSpawn
  });
  assert.equal(okFb, true);
  assert.equal(fallbackCalls.length, 2);
  assert.equal(fallbackCalls[1].cmd, 'powershell.exe');
  assert.equal(fallbackCalls[1].opts.env.AG_OPEN_URL, oauthUrl);
  assert.ok(fallbackCalls[1].args.includes('Start-Process -FilePath $env:AG_OPEN_URL'));

  // 非法协议与控制字符注入一律拒绝
  assert.equal(openExternalUrlWithOsFallback('javascript:alert(1)', { platform: 'win32', electronShell: null, spawn: fakeSpawn }), false);
  assert.equal(openExternalUrlWithOsFallback('https://accounts.google.com/o/oauth2/auth\r\n&calc.exe', { platform: 'win32', electronShell: null, spawn: fakeSpawn }), false);
});

test('startOAuthLogin 透传给 openExternal 的 URL 完整包含 response_type=code 等全部多重 & 参数', async () => {
  const tmpDir = makeTempDir('ag-v1019-oauth-');
  try {
    const mgr = createAccountsManager({
      stateDir: tmpDir,
      oauthClientId: '1071006060591-testclient.apps.googleusercontent.com',
      oauthClientSecret: 'test-secret-value',
      directBackupAccountQuotaQueryEnabled: true,
      fetch: async (urlStr) => {
        if (String(urlStr).includes('oauth2.googleapis.com/token')) {
          return {
            ok: true,
            status: 200,
            text: async () => JSON.stringify({
              access_token: 'acc_tok_oauth_ok',
              refresh_token: 'ref_tok_oauth_ok',
              expires_in: 3600,
              id_token: ''
            })
          };
        }
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ email: 'oauth-user@example.com', name: 'OAuth User' })
        };
      }
    });

    let openedUrl = '';
    const res = await mgr.startOAuthLogin({
      timeoutMs: 8000,
      openExternal: (urlStr) => {
        openedUrl = urlStr;
        const parsed = new URL(urlStr);
        const redirectUri = parsed.searchParams.get('redirect_uri');
        const state = parsed.searchParams.get('state');
        setTimeout(() => {
          http.get(`${redirectUri}?code=fake_auth_code&state=${encodeURIComponent(state)}`).on('error', () => {});
        }, 30);
      }
    });

    assert.equal(res.ok, true);
    const parsedOpen = new URL(openedUrl);
    assert.equal(parsedOpen.searchParams.get('client_id'), '1071006060591-testclient.apps.googleusercontent.com');
    assert.equal(parsedOpen.searchParams.get('response_type'), 'code');
    assert.equal(parsedOpen.searchParams.get('access_type'), 'offline');
    assert.ok(parsedOpen.searchParams.get('redirect_uri').startsWith('http://127.0.0.1:'));
    assert.ok(parsedOpen.searchParams.get('state'));
    assert.equal(res.account.email, 'oauth-user@example.com');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Antigravity 2.40.0 双槽位 slottedTokenStorage: Unified 激活态切 Classic 清理 flag 并可 100% 原子回滚，且支持 Unified 导入与双向切回', async () => {
  const tmpDir = makeTempDir('ag-v1019-dual-slot-');
  const homeDir = path.join(tmpDir, 'home');
  const appDataDir = path.join(tmpDir, 'appdata');
  const stateDir = path.join(tmpDir, 'state');
  fs.mkdirSync(path.join(homeDir, '.gemini'), { recursive: true });
  fs.mkdirSync(path.join(appDataDir, 'Antigravity'), { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  try {
    // 准备 2.40.0 Standalone Hub 初始态：存在 app_storage.json、-unified-session flag 和 antigravity-unified 槽位中的账号 A（无 state.vscdb）
    const appStoragePath = path.join(appDataDir, 'Antigravity', 'app_storage.json');
    const initialAppStorage = {
      'agy.onboarding.lastLoginUsername': 'alpha@example.com',
      'agy.theme': 'dark',
      'unrelated.flag': 42
    };
    fs.writeFileSync(appStoragePath, JSON.stringify(initialAppStorage, null, 2), 'utf8');

    const unifiedFlagPath = path.join(homeDir, '.gemini', 'antigravity-unified-session');
    fs.writeFileSync(unifiedFlagPath, '', 'utf8');

    const { store: credStore, winSlots } = createFakeWinSlottedCredStore({ homeDir, appDataDir });
    const initialWriterId = 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8S9t0U1v';
    const unifiedCredA = {
      token: {
        access_token: 'acc_unified_a',
        token_type: 'Bearer',
        refresh_token: 'ref_unified_a',
        expiry: new Date(Date.now() + 3600000).toISOString()
      },
      auth_method: 'consumer',
      unified: true,
      id_token_email: 'alpha@example.com',
      writer_id: initialWriterId
    };
    winSlots.set('antigravity-unified', unifiedCredA);

    let activeHostEmail = 'alpha@example.com';
    let currentHostPid = 41001;
    let fakeNowMs = 1797100000000;

    const mgr = createAccountsManager({
      stateDir,
      credentialStore: credStore,
      now: () => fakeNowMs,
      getHostProcessPid: () => currentHostPid,
      getHostUserStatus: async () => ({ email: activeHostEmail, name: activeHostEmail.split('@')[0] })
    });

    // 1. 导入当前 2.40.0 Unified 账号 A，应自动识别为 unified 槽位
    const impA = await mgr.importFromCurrentClient();
    assert.equal(impA.ok, true);
    assert.equal(impA.account.email, 'alpha@example.com');
    assert.equal(impA.account.oauthSlot, 'unified');
    assert.equal(impA.account.oauthClientKey, 'antigravity_enterprise');
    assert.equal(inferOAuthSlot({ oauthClientKey: impA.account.oauthClientKey }), 'unified');

    // 2. 通过快照 + 切换 Classic 账号 B，再验证原子回滚能 100% 恢复 Unified 槽位、flag 与 app_storage.json
    const snapBefore = credStore.captureSnapshot();
    assert.equal(snapBefore.unifiedSessionActive, true);
    assert.equal(snapBefore.winCredUnified.id_token_email, 'alpha@example.com');
    assert.equal(snapBefore.winCred, null);

    const applyClassicB = credStore.applyCredential({
      email: 'beta@example.com',
      name: 'Beta',
      accessToken: 'acc_classic_b',
      refreshToken: 'ref_classic_b',
      expiresAt: new Date(Date.now() + 3600000).toISOString(),
      oauthSlot: 'classic',
      oauthClientKey: 'antigravity_default'
    });
    assert.equal(applyClassicB.ok, true);
    assert.equal(applyClassicB.targetSlot, 'classic');
    assert.equal(applyClassicB.stepResults.desktopDb.reason, 'hub_keyring_only');
    assert.equal(fs.existsSync(unifiedFlagPath), false, '切换到 Classic 后必须移除 -unified-session 标志文件');
    assert.equal(winSlots.has('antigravity-unified'), false, '切换到 Classic 后必须清理 antigravity-unified 槽位');
    assert.equal(winSlots.get('antigravity')?.id_token_email, 'beta@example.com');
    assert.equal(Object.prototype.hasOwnProperty.call(winSlots.get('antigravity'), 'unified'), false, 'Classic 槽位不应附加 unified 字段');
    assert.equal(Object.prototype.hasOwnProperty.call(winSlots.get('antigravity'), 'writer_id'), false, 'Classic 槽位不应附加 writer_id 字段');
    const syncedAppStorage = JSON.parse(fs.readFileSync(appStoragePath, 'utf8'));
    assert.equal(syncedAppStorage['agy.onboarding.lastLoginUsername'], 'beta@example.com');
    assert.equal(syncedAppStorage['agy.theme'], 'dark');
    assert.equal(syncedAppStorage['unrelated.flag'], 42);

    // 原子回滚恢复
    const rbRes = credStore.restoreSnapshot(snapBefore);
    assert.equal(rbRes.ok, true);
    assert.equal(fs.existsSync(unifiedFlagPath), true, '回滚必须恢复 -unified-session 标志文件');
    assert.equal(winSlots.has('antigravity'), false, '回滚必须清除新写入的 classic 槽位');
    assert.equal(winSlots.get('antigravity-unified')?.id_token_email, 'alpha@example.com');
    assert.equal(JSON.parse(fs.readFileSync(appStoragePath, 'utf8'))['agy.onboarding.lastLoginUsername'], 'alpha@example.com');

    // 3. 在账号库加入 Classic 账号 B，执行完整 A(Unified) -> B(Classic) -> A(Unified) 切号全链路
    const impB = mgr.importFromCockpitBackupJson({
      schema: 'cockpit-tools.data-transfer',
      accounts: {
        platforms: {
          antigravity: {
            exported_data: [{
              email: 'beta@example.com',
              name: 'Beta',
              access_token: 'acc_classic_b',
              refresh_token: 'ref_classic_b',
              expiry: new Date(Date.now() + 3600000).toISOString(),
              oauth_client_key: 'antigravity_default'
            }]
          }
        }
      }
    });
    assert.equal(impB.ok, true);

    const swToB = await mgr.switchActiveAccount('beta@example.com', {
      skipTokenRefresh: true,
      requiresClientRestart: true,
      allowManualRestartPending: true,
      hostPid: currentHostPid,
      nowMs: fakeNowMs
    });
    assert.equal(swToB.ok, true);
    assert.equal(swToB.restartPending, true);
    assert.equal(fs.existsSync(unifiedFlagPath), false);
    assert.equal(winSlots.get('antigravity')?.id_token_email, 'beta@example.com');
    assert.equal(Object.prototype.hasOwnProperty.call(winSlots.get('antigravity'), 'unified'), false, 'Classic 槽位不应附加 unified 字段');
    assert.equal(Object.prototype.hasOwnProperty.call(winSlots.get('antigravity'), 'writer_id'), false, 'Classic 槽位不应附加 writer_id 字段');

    // 模拟 2.40.0 客户端重启并切换至 B（新 PID + GetUserStatus 返回 beta）
    currentHostPid = 41002;
    activeHostEmail = 'beta@example.com';
    fakeNowMs += 5000;
    const detB = await mgr.detectCurrentActiveAccount();
    assert.equal(detB.email, 'beta@example.com');
    const ovB = mgr.getOverviewState({ nowMs: fakeNowMs });
    assert.equal(ovB.activeAccountEmail, 'beta@example.com');
    assert.equal(ovB.accounts.some(a => a.pendingRestartTarget), false);

    // 再切回 Unified 账号 A
    const swToA = await mgr.switchActiveAccount('alpha@example.com', {
      skipTokenRefresh: true,
      requiresClientRestart: true,
      allowManualRestartPending: true,
      hostPid: currentHostPid,
      nowMs: fakeNowMs
    });
    assert.equal(swToA.ok, true);
    assert.equal(fs.existsSync(unifiedFlagPath), true, '切回 Unified 账号后必须置位 -unified-session 标志文件');
    const writtenUnifiedA = winSlots.get('antigravity-unified');
    assert.equal(writtenUnifiedA?.id_token_email, 'alpha@example.com');
    assert.equal(writtenUnifiedA?.unified, true, '切回 Unified 账号必须写入 unified: true');
    assert.match(String(writtenUnifiedA?.writer_id || ''), /^[A-Za-z0-9_-]{43}$/, '切回 Unified 账号必须写入 43 字符 base64url writer_id');
    assert.equal(writtenUnifiedA?.writer_id, initialWriterId, '从原生 Unified 凭据导入的合法 writer_id 应在切回时保留');
    assert.equal(winSlots.has('antigravity'), false);

    // 4. 模拟客户端已更换全新 hostPid 重启完毕，但仍回报 beta（非目标 alpha），验证 getOverviewState 与 detectCurrentActiveAccount 自动收敛清除待重启，不再永久卡死
    currentHostPid = 41003;
    activeHostEmail = 'beta@example.com';
    fakeNowMs += 25000;
    const ovStale = mgr.getOverviewState({ nowMs: fakeNowMs });
    assert.equal(ovStale.accounts.some(a => a.pendingRestartTarget), false, '新 hostPid 重启后仍为旧账号时 getOverviewState 必须收敛清除待重启标记');
    assert.equal(ovStale.autoSwitchStatus.lastResult.restartPending, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Windows 非系统盘安装路径自动纳入 resolveAntigravityRoots 白名单，确保重启语言服务精确命中', () => {
  const enhanceMod = require('../lib/meter-enhance');
  assert.equal(typeof enhanceMod._resolveAntigravityRootsForTest, 'function');
  const customExe = path.join('D:\\CustomApps\\Antigravity', 'resources', 'bin', 'language_server.exe');
  const roots = enhanceMod._resolveAntigravityRootsForTest({
    hostDir: 'D:\\CustomApps\\Antigravity',
    targets: [{ id: 'desktop', label: 'Desktop', path: customExe }]
  });
  const normDir = path.resolve(path.dirname(customExe)).toLowerCase();
  assert.equal(
    roots.some((r) => r === normDir || normDir.startsWith(r + path.sep)),
    true,
    `自定义非系统盘目录应落入重启白名单: ${JSON.stringify(roots)}`
  );
});
