'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const meterMain = require('../lib/meter-main');
const {
  createCloudCodeContextProxy,
  parseLoopbackCloudCodeEndpointFromCommandLine,
  detectExternalHostCloudCodeEndpoint
} = require('../lib/cloudcode-proxy');
const { createDefaultSystemCredentialStore } = require('../lib/meter-accounts');

test('1. meter-main maybeStartMainCloudCodeProxyBootRestore 在静态挂载本地反代后仅内存同步 overrides，绝不发 SetCloudCodeURL RPC', async () => {
  const applyCalls = [];
  let bootRestoreCalled = 0;
  const fakeProxy = {
    applyConfig: async (cfg) => {
      applyCalls.push(cfg);
      return { ok: true, enabled: true, overrides: cfg.overrides };
    },
    startBootRestore: () => {
      bootRestoreCalled += 1;
      return { promise: Promise.resolve({ ok: true }), cancel() {} };
    }
  };

  try {
    meterMain.resetMainCloudCodeProxyBootStateForTest();
    meterMain.setMainCustomModelsLsAttachedEndpointForTest('http://127.0.0.1:53954');

    const res = meterMain.maybeStartMainCloudCodeProxyBootRestore({
      forceForTest: true,
      proxyObj: fakeProxy,
      getPluginSettings: () => ({
        cloudCodeContextProxyEnabled: true,
        cloudCodeContextAutoRebind: true,
        cloudCodeContextOverrides: { 'MODEL_PLACEHOLDER_M26': '95%' }
      })
    });
    if (res?.promise) await res.promise;

    assert.equal(res?.ok, true);
    assert.equal(res?.mode, 'memory_sync_only');
    assert.equal(res?.attachedEndpoint, 'http://127.0.0.1:53954');
    assert.equal(bootRestoreCalled, 0, '已通过 --cloud_code_endpoint 静态挂载时绝不可触发 startBootRestore/SetCloudCodeURL');
    assert.equal(applyCalls.length, 1, '应仅调用一次内存态 applyConfig 同步上下文扩容规则');
    assert.equal(applyCalls[0].syncLs, false, '必须传 syncLs: false');
    assert.equal(applyCalls[0].skipProbe, true, '必须传 skipProbe: true 避免冷启动阻塞探测');
    assert.deepEqual(applyCalls[0].overrides, { 'MODEL_PLACEHOLDER_M26': '95%' });
    assert.equal(applyCalls[0].autoRebind, true);

    // 未静态挂载时，仍走正常 startBootRestore(syncLs: true) 流程
    meterMain.resetMainCloudCodeProxyBootStateForTest();
    const resUnattached = meterMain.maybeStartMainCloudCodeProxyBootRestore({
      forceForTest: true,
      proxyObj: fakeProxy,
      getPluginSettings: () => ({
        cloudCodeContextProxyEnabled: true,
        cloudCodeContextAutoRebind: false,
        cloudCodeContextOverrides: {}
      })
    });
    assert.equal(resUnattached?.ok, true);
    assert.equal(resUnattached?.mode, 'boot_restore');
    assert.equal(bootRestoreCalled, 1, '未静态挂载时应正常启动 boot_restore');
  } finally {
    meterMain.resetMainCloudCodeProxyBootStateForTest();
  }
});

test('2. parseLoopbackCloudCodeEndpointFromCommandLine 与 detectExternalHostCloudCodeEndpoint 准确识别宿主静态本地反代', async () => {
  assert.deepEqual(
    parseLoopbackCloudCodeEndpointFromCommandLine('language_server.exe --app_data_dir antigravity --cloud_code_endpoint http://127.0.0.1:53954 --https_port 42100'),
    { url: 'http://127.0.0.1:53954', port: 53954 }
  );
  assert.deepEqual(
    parseLoopbackCloudCodeEndpointFromCommandLine('language_server --cloud_code_endpoint="http://localhost:54012"'),
    { url: 'http://localhost:54012', port: 54012 }
  );
  assert.equal(
    parseLoopbackCloudCodeEndpointFromCommandLine('language_server --cloud_code_endpoint https://daily-cloudcode-pa.googleapis.com'),
    null,
    '远端官方地址不得误判为本地宿主反代'
  );

  // 宿主 LS 已挂载 http://127.0.0.1:53954，而 Sidecar 自身端口为 55734 -> 判定 externalManaged=true
  const detected = await detectExternalHostCloudCodeEndpoint({
    lsAddress: '127.0.0.1:42100',
    selfPort: 55734,
    discoverLiveDaemonHubsFn: () => [{ pid: 9001, httpsPort: 42100, httpPort: 42101 }],
    inspectProcessCommandLinesFn: async () => new Map([
      [9001, '"D:\\Antigravity\\language_server.exe" --app_data_dir antigravity --cloud_code_endpoint http://127.0.0.1:53954']
    ])
  });
  assert.equal(detected.externalManaged, true);
  assert.equal(detected.endpoint, 'http://127.0.0.1:53954');
  assert.equal(detected.port, 53954);
  assert.equal(detected.pid, 9001);

  // 若命令行端口等于自身端口，不误判为外部接管
  const selfSame = await detectExternalHostCloudCodeEndpoint({
    lsAddress: '127.0.0.1:42100',
    selfPort: 53954,
    discoverLiveDaemonHubsFn: () => [{ pid: 9001, httpsPort: 42100, httpPort: 42101 }],
    inspectProcessCommandLinesFn: async () => new Map([
      [9001, 'language_server.exe --cloud_code_endpoint http://127.0.0.1:53954']
    ])
  });
  assert.equal(selfSame.externalManaged, false);

  // 宿主 LS 未挂 --cloud_code_endpoint -> externalManaged=false
  const cleanHost = await detectExternalHostCloudCodeEndpoint({
    lsAddress: '127.0.0.1:42100',
    selfPort: 55734,
    discoverLiveDaemonHubsFn: () => [{ pid: 9002, httpsPort: 42100, httpPort: 42101 }],
    inspectProcessCommandLinesFn: async () => new Map([
      [9002, 'language_server.exe --app_data_dir antigravity --https_port 42100']
    ])
  });
  assert.equal(cleanHost.externalManaged, false);
});

test('3. Sidecar CloudCode 代理在检测到宿主静态反代接管时，startBootRestore 与 ensureLanguageServerBound 均礼让绝不发 SetCloudCodeURL', async () => {
  const setUrlCalls = [];
  const proxy = createCloudCodeContextProxy({
    yieldToHostFixedProxy: true,
    setCloudCodeUrlFn: async (u) => {
      setUrlCalls.push(u);
      return { ok: true };
    },
    detectExternalHostCloudCodeEndpointFn: async () => ({
      externalManaged: true,
      endpoint: 'http://127.0.0.1:53954',
      port: 53954,
      pid: 9001
    })
  });

  try {
    const bootTask = proxy.startBootRestore({
      overrides: { '*': 'dynamic' },
      autoRebind: true,
      syncLs: true,
      rpcOptions: { connectOptions: { useSidecarEnv: true }, yieldToHostFixedProxy: true },
      retryDelaysMs: [10]
    });
    const bootRes = await bootTask.promise;
    assert.equal(bootRes.ok, true);
    assert.equal(bootRes.yieldedToHostProxy, true);
    assert.equal(bootRes.hostManagedEndpoint, 'http://127.0.0.1:53954');
    assert.equal(setUrlCalls.length, 0, '检测到宿主静态反代时 startBootRestore 绝不可调用 SetCloudCodeURL');

    const ensureRes = await proxy.ensureLanguageServerBound({
      connectOptions: { useSidecarEnv: true },
      yieldToHostFixedProxy: true,
      force: true,
      minIntervalMs: 0
    });
    assert.equal(ensureRes.ok, true);
    assert.equal(ensureRes.skipped, true);
    assert.equal(ensureRes.rebound, false);
    assert.equal(ensureRes.yieldedToHostProxy, true);
    assert.equal(setUrlCalls.length, 0, '检测到宿主静态反代时 ensureLanguageServerBound 绝不可抢绑 SetCloudCodeURL');

    const st = proxy.getStatus();
    assert.equal(st.yieldedToHostProxy, true);
    assert.equal(st.hostManagedEndpoint, 'http://127.0.0.1:53954');
  } finally {
    await proxy.stop({ restoreUpstream: false });
  }
});

test('4. meter-accounts setUnifiedSessionFlag(true) 仅在 ~/.gemini/antigravity 已存在时同步双写，不污染纯 CLI 环境，关闭时全部清理', () => {
  const tmpCliHome = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-unified-cli-'));
  const tmpHubHome = fs.mkdtempSync(path.join(os.tmpdir(), 'acv-unified-hub-'));
  try {
    // 4a. 纯 CLI 环境：~/.gemini/antigravity 不存在 -> 只写 ~/.gemini/antigravity-unified-session，绝不创建 antigravity 目录
    const cliStore = createDefaultSystemCredentialStore({
      homeDir: tmpCliHome,
      appDataDir: path.join(tmpCliHome, 'AppData', 'Roaming'),
      disableOsKeyring: true
    });
    const cliSetRes = cliStore.setUnifiedSessionFlag(true);
    assert.equal(cliSetRes.ok, true);
    assert.equal(cliSetRes.active, true);
    const cliPrimary = path.join(tmpCliHome, '.gemini', 'antigravity-unified-session');
    const cliAppDataDir = path.join(tmpCliHome, '.gemini', 'antigravity');
    assert.equal(fs.existsSync(cliPrimary), true, '主 unified 标志必须创建');
    assert.equal(fs.existsSync(cliAppDataDir), false, '纯 CLI 环境绝不得凭空创建 ~/.gemini/antigravity 目录');

    const cliClearRes = cliStore.setUnifiedSessionFlag(false);
    assert.equal(cliClearRes.ok, true);
    assert.equal(fs.existsSync(cliPrimary), false);

    // 4b. 桌面 Hub 环境：~/.gemini/antigravity 已存在 -> 同步双写两处 unified 标志，关闭时同时清理
    const hubAppDataDir = path.join(tmpHubHome, '.gemini', 'antigravity');
    fs.mkdirSync(hubAppDataDir, { recursive: true });
    const hubStore = createDefaultSystemCredentialStore({
      homeDir: tmpHubHome,
      appDataDir: path.join(tmpHubHome, 'AppData', 'Roaming'),
      disableOsKeyring: true
    });
    const hubSetRes = hubStore.setUnifiedSessionFlag(true);
    assert.equal(hubSetRes.ok, true);
    assert.equal(hubSetRes.active, true);
    const hubPrimary = path.join(tmpHubHome, '.gemini', 'antigravity-unified-session');
    const hubSecondary = path.join(hubAppDataDir, 'antigravity-unified-session');
    assert.equal(fs.existsSync(hubPrimary), true, '主 unified 标志必须存在');
    assert.equal(fs.existsSync(hubSecondary), true, '桌面 Hub ~/.gemini/antigravity/antigravity-unified-session 必须同步存在');
    assert.equal(hubStore.isUnifiedSessionActive(), true);

    const hubClearRes = hubStore.setUnifiedSessionFlag(false);
    assert.equal(hubClearRes.ok, true);
    assert.equal(fs.existsSync(hubPrimary), false, '关闭时必须清理主 unified 标志');
    assert.equal(fs.existsSync(hubSecondary), false, '关闭时必须清理桌面 Hub unified 标志');
    assert.equal(hubStore.isUnifiedSessionActive(), false);
  } finally {
    fs.rmSync(tmpCliHome, { recursive: true, force: true });
    fs.rmSync(tmpHubHome, { recursive: true, force: true });
  }
});
