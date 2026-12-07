'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const zlib = require('zlib');
const vm = require('vm');
const { pathToFileURL } = require('url');

const ROOT = __dirname;
const pkg = require('./package.json');
const {
  ensureDebugFlagInArgs,
  stripManagedProxyArgs,
  buildDesktopLaunchArgs,
  buildDesktopLaunchEnv,
  ensureWindowsProxyLauncherFiles,
  patchWindowsCommandString,
  patchWindowsRunRegistryMap,
  patchLinuxDesktopEntry,
  configureDesktopLaunchEntries,
  relaunchDesktopHost
} = require('./launcher-config');
const {
  isValidUpstreamCloudCodeUrl,
  normalizeContextOverrides,
  rewriteFetchAvailableModelsPayload,
  createCloudCodeContextProxy
} = require('./cloudcode-proxy');
const {
  resolveNativePluginDir,
  inspectNativeMigrationStatus,
  installNativePlugin,
  uninstallNativePlugin
} = require('./native-plugin-installer');
const {
  createCdpBridgeManager,
  createLiveRequestHandler
} = require('./live-host');
const { resolveOriginCsrfToken } = require('./local-api');
const { getPluginSettings, savePluginSettings } = require('./meter-collector');
const { generateMainWorldDecoratorScript } = require('./modular-installer');

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('launcher-config: CDP 参数幂等补齐与剥离、多平台启动器(含 macOS .app 版本同步与 Linux 自定义路径还原)与脱离 Job Object 重启', () => {
  const added = ensureDebugFlagInArgs('--foo=1', { enabled: true });
  assert.equal(added.changed, true);
  assert.equal(added.args, '--foo=1 --remote-debugging-port=0');

  const customKeep = ensureDebugFlagInArgs('--remote-debugging-port=9333 --foo', { enabled: false });
  assert.equal(customKeep.changed, false);
  assert.equal(customKeep.args, '--remote-debugging-port=9333 --foo');

  const stripped = ensureDebugFlagInArgs('--foo --remote-debugging-port=0 --bar', { enabled: false });
  assert.equal(stripped.changed, true);
  assert.equal(stripped.args, '--foo --bar');

  const noProxyArgs = stripManagedProxyArgs('--remote-debugging-port=0 --proxy-server=http://127.0.0.1:7897 --proxy-bypass-list=localhost;127.0.0.1');
  assert.equal(noProxyArgs, '--remote-debugging-port=0');

  // HKCU\Run 严格叶文件名校验
  const regPatch = patchWindowsRunRegistryMap({
    Antigravity: '"C:\\Users\\demo\\AppData\\Local\\Programs\\Antigravity\\Antigravity.exe" --hidden',
    OtherApp: '"C:\\Tools\\Antigravity.exe.bak\\helper.exe" --run'
  }, { cdpEnabled: true });
  assert.equal(regPatch.updates.length, 1);
  assert.equal(regPatch.updates[0].name, 'Antigravity');
  assert.ok(regPatch.updates[0].value.includes('--remote-debugging-port=0'));

  const cmdOff = patchWindowsCommandString(regPatch.updates[0].value, { cdpEnabled: false });
  assert.equal(cmdOff.changed, true);
  assert.equal(cmdOff.value, '"C:\\Users\\demo\\AppData\\Local\\Programs\\Antigravity\\Antigravity.exe" --hidden');

  const proxySpec = {
    enabled: true,
    proxyUrl: 'http://127.0.0.1:7897',
    redactedProxyUrl: 'http://127.0.0.1:7897',
    chromiumBypass: 'localhost;127.0.0.1;::1',
    envNoProxy: 'localhost,127.0.0.1,::1'
  };
  const launchArgs = buildDesktopLaunchArgs({ cdpEnabled: true, proxySpec });
  assert.ok(launchArgs.includes('--remote-debugging-port=0'));
  assert.ok(launchArgs.includes('--proxy-server=http://127.0.0.1:7897'));
  const launchEnv = buildDesktopLaunchEnv({}, proxySpec);
  assert.equal(launchEnv.HTTPS_PROXY, 'http://127.0.0.1:7897');
  assert.equal(launchEnv.AG_METER_NO_TUN_LAUNCH, '1');

  const tmp = makeTmpDir('ag-launcher-test-');
  try {
    // Windows 包装器与快捷方式独立记录文件
    const winFiles = ensureWindowsProxyLauncherFiles({
      stateDir: tmp,
      execPath: 'D:\\Mock\\Antigravity.exe',
      cdpEnabled: true,
      proxySpec
    });
    assert.ok(fs.existsSync(winFiles.configPath));
    assert.ok(fs.existsSync(winFiles.recordsPath));
    assert.ok(fs.existsSync(winFiles.runnerPath));
    assert.ok(fs.existsSync(winFiles.vbsPath));
    assert.ok(fs.readFileSync(winFiles.runnerPath, 'utf8').includes('shortcut-records.json'));

    // macOS 独立启动器 .app（Info.plist 版本与 package.json 一致，不拉起外置 watch）
    const macDir = path.join(tmp, 'mac-apps');
    const macOn = configureDesktopLaunchEntries({
      platform: 'darwin',
      homeDir: tmp,
      stateDir: tmp,
      macLauncherDir: macDir,
      cdpEnabled: true,
      proxySpec,
      allowInTest: true
    });
    assert.equal(macOn.ok, true);
    const macPlist = fs.readFileSync(path.join(macOn.appPath, 'Contents', 'Info.plist'), 'utf8');
    assert.ok(macPlist.includes(`<string>${pkg.version}</string>`));
    const macLaunchScript = fs.readFileSync(path.join(macOn.appPath, 'Contents', 'MacOS', 'launch'), 'utf8');
    assert.ok(macLaunchScript.includes('--remote-debugging-port=0'));
    assert.ok(macLaunchScript.includes('HTTPS_PROXY'));
    assert.ok(!macLaunchScript.includes('launcher:run'));
    assert.ok(!macLaunchScript.includes('watch'));

    const macOff = configureDesktopLaunchEntries({
      platform: 'darwin',
      homeDir: tmp,
      stateDir: tmp,
      macLauncherDir: macDir,
      cdpEnabled: false,
      proxySpec: { enabled: false },
      allowInTest: true
    });
    assert.equal(macOff.ok, true);
    assert.equal(fs.existsSync(macOn.appPath), false);

    // Linux 自定义 .desktop 路径开启代理再关闭时还原原始路径与自定义参数
    const linuxAppDir = path.join(tmp, '.local', 'share', 'applications');
    fs.mkdirSync(linuxAppDir, { recursive: true });
    const desktopFile = path.join(linuxAppDir, 'antigravity.desktop');
    const customDesktopRaw = '[Desktop Entry]\nName=Antigravity\nExec=/opt/Antigravity/antigravity --ozone-platform=wayland %U\n';
    fs.writeFileSync(desktopFile, customDesktopRaw, 'utf8');
    const linOn = configureDesktopLaunchEntries({
      platform: 'linux',
      homeDir: tmp,
      stateDir: tmp,
      cdpEnabled: true,
      proxySpec,
      allowInTest: true
    });
    assert.equal(linOn.ok, true);
    assert.ok(fs.readFileSync(desktopFile, 'utf8').includes('antigravity-context-meter-launch.sh'));
    const linOff = configureDesktopLaunchEntries({
      platform: 'linux',
      homeDir: tmp,
      stateDir: tmp,
      cdpEnabled: false,
      proxySpec: { enabled: false },
      allowInTest: true
    });
    assert.equal(linOff.ok, true);
    const restoredDesktop = fs.readFileSync(desktopFile, 'utf8');
    assert.ok(restoredDesktop.includes('Exec=/opt/Antigravity/antigravity --ozone-platform=wayland %U'));

    // 纯函数校验未命中目标 Exec= 时 matchedTarget 为 false
    const unrelatedDesktop = patchLinuxDesktopEntry('[Desktop Entry]\nName=Note\nComment=About Antigravity\nExec=/usr/bin/notepad %U\n', { cdpEnabled: true });
    assert.equal(unrelatedDesktop.matchedTarget, false);
    assert.equal(unrelatedDesktop.changed, false);

    // 跨平台 relaunchDesktopHost 验证：Windows 经 WMI 脱离 Job Object、macOS 直启二进制、Linux 轮询退出
    const spawnCalls = [];
    const mockSpawn = (cmd, args) => {
      spawnCalls.push({ cmd, args });
      return { unref() {} };
    };
    const rWin = relaunchDesktopHost({ platform: 'win32', stateDir: tmp, homeDir: tmp, cdpEnabled: true, proxySpec, _spawn: mockSpawn });
    assert.equal(rWin.ok, true);
    assert.equal(rWin.detachedViaWmi, true);
    assert.ok(spawnCalls[0].args.join(' ').includes('Win32_Process'));
    const workerPs = fs.readFileSync(path.join(tmp, 'launchers', 'relaunch-worker.ps1'), 'utf8');
    assert.ok(workerPs.includes('$_.ExecutablePath -ieq $exe'));

    const rMac = relaunchDesktopHost({ platform: 'darwin', stateDir: tmp, homeDir: tmp, cdpEnabled: true, proxySpec, _spawn: mockSpawn });
    assert.equal(rMac.ok, true);
    assert.ok(spawnCalls[1].args[1].includes('nohup'));
    assert.ok(!spawnCalls[1].args[1].includes('open -a'));

    const rLin = relaunchDesktopHost({ platform: 'linux', stateDir: tmp, homeDir: tmp, cdpEnabled: true, proxySpec, _spawn: mockSpawn });
    assert.equal(rLin.ok, true);
    assert.ok(spawnCalls[2].args[1].includes('pgrep -f'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('launcher-config: 测试模式下即使传入临时 stateDir 也隔离 Windows 真实快捷方式与注册表', () => {
  const prev = process.env.AG_METER_TEST_MODE;
  process.env.AG_METER_TEST_MODE = '1';
  const tmp = makeTmpDir('ag-win-iso-');
  try {
    const res = configureDesktopLaunchEntries({
      platform: 'win32',
      homeDir: tmp,
      stateDir: tmp,
      cdpEnabled: true
    });
    assert.equal(res.skipped, true);
    assert.equal(res.reason, 'test_mode_isolated');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    if (prev === undefined) delete process.env.AG_METER_TEST_MODE;
    else process.env.AG_METER_TEST_MODE = prev;
  }
});

test('cloudcode-proxy: 真实 HTTP 代理转发改写 gzip/chunked 响应、保留 POST 请求体、支持 * 通配符并回滚失败同步', async () => {
  assert.equal(isValidUpstreamCloudCodeUrl('https://daily-cloudcode-pa.googleapis.com'), true);
  assert.equal(isValidUpstreamCloudCodeUrl('http://127.0.0.1:8080'), false);
  assert.equal(isValidUpstreamCloudCodeUrl('ftp://example.com'), false);

  const norm = normalizeContextOverrides({ '*': 512000, 'model:claude': 400000, badLow: 100, badHigh: 99999999 });
  assert.deepEqual(norm, { '*': 512000, 'model:claude': 400000 });

  // 仅设置通配符 * 且上游 experimentFlags 为空对象时，也会写入 CASCADE_USE_EXPERIMENT_CHECKPOINTER 并同步 maxTokens
  const starOnlyBody = JSON.stringify({
    models: {
      'claude-sonnet-4-6': { model: 'MODEL_CLAUDE_SONNET_4_6', experimentConfig: { maxTokens: 200000, checkpointThresholdTokens: 200000 } }
    },
    experimentFlags: {}
  });
  const starRewritten = rewriteFetchAvailableModelsPayload(starOnlyBody, { '*': 512000 });
  assert.equal(starRewritten.modified, true);
  const starObj = JSON.parse(starRewritten.text);
  assert.equal(starObj.models['claude-sonnet-4-6'].experimentConfig.maxTokens, 512000);
  assert.equal(starObj.models['claude-sonnet-4-6'].experimentConfig.checkpointThresholdTokens, 512000);
  assert.equal(JSON.parse(starObj.experimentFlags.CASCADE_USE_EXPERIMENT_CHECKPOINTER).maxTokens, 512000);

  const sampleBody = JSON.stringify({
    models: {
      'claude-sonnet-4-6': { model: 'MODEL_CLAUDE_SONNET_4_6', experimentConfig: { checkpointThresholdTokens: 200000 } }
    },
    experimentFlags: {
      'CASCADE_USE_EXPERIMENT_CHECKPOINTER/claude-sonnet-4-6': JSON.stringify({ maxTokens: 200000, checkpointThreshold: 200000 })
    }
  });
  const rewritten = rewriteFetchAvailableModelsPayload(sampleBody, { 'model:claude': 420000 });
  assert.equal(rewritten.modified, true);
  const rewrittenObj = JSON.parse(rewritten.text);
  assert.equal(rewrittenObj.models['claude-sonnet-4-6'].experimentConfig.checkpointThresholdTokens, 420000);
  assert.equal(JSON.parse(rewrittenObj.experimentFlags['CASCADE_USE_EXPERIMENT_CHECKPOINTER/claude-sonnet-4-6']).maxTokens, 420000);

  let lastUpstreamPostBody = '';
  const mockUpstream = http.createServer((req, res) => {
    const reqChunks = [];
    req.on('data', c => reqChunks.push(c));
    req.on('end', () => {
      if (req.url === '/v1internal:fetchAvailableModels') {
        lastUpstreamPostBody = Buffer.concat(reqChunks).toString('utf8');
        const gz = zlib.gzipSync(Buffer.from(sampleBody, 'utf8'));
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Content-Encoding': 'gzip',
          'Transfer-Encoding': 'chunked'
        });
        res.end(gz);
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('passthrough-ok');
    });
  });
  await new Promise((r) => mockUpstream.listen(0, '127.0.0.1', r));
  const upstreamPort = mockUpstream.address().port;

  const setCalls = [];
  let shouldFailSync = false;
  const prevTestMode = process.env.AG_METER_TEST_MODE;
  process.env.AG_METER_TEST_MODE = '1';
  const proxy = createCloudCodeContextProxy({
    upstreamUrl: `http://127.0.0.1:${upstreamPort}`,
    allowLoopbackUpstreamForTest: true,
    setCloudCodeUrlFn: async (url) => {
      if (shouldFailSync) throw new Error('ls_unavailable');
      setCalls.push(url);
      return { ok: true };
    }
  });

  const httpReq = (port, rawPath, method = 'GET', bodyText = null) => new Promise((resolve, reject) => {
    const headers = bodyText !== null
      ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(bodyText) }
      : {};
    const req = http.request({ hostname: '127.0.0.1', port, path: rawPath, method, headers }, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    if (bodyText !== null) req.end(bodyText);
    else req.end();
  });

  try {
    // 同步 LS 失败时应回滚并关闭本地监听端口
    shouldFailSync = true;
    const failRes = await proxy.applyConfig({ enabled: true, overrides: { '*': 512000 }, syncLs: true });
    assert.equal(failRes.ok, false);
    assert.equal(proxy.getStatus().running, false);
    shouldFailSync = false;

    const onRes = await proxy.applyConfig({ enabled: true, overrides: { '*': 512000 }, syncLs: true });
    assert.equal(onRes.ok, true);
    assert.equal(onRes.running, true);
    assert.equal(setCalls.length, 1);

    // 1. 真实 POST 带请求体转发 + gzip 重编码 + 清除 Transfer-Encoding
    const postPayload = JSON.stringify({ clientVersion: '2.38.0' });
    const intercepted = await httpReq(onRes.port, '/v1internal:fetchAvailableModels', 'POST', postPayload);
    assert.equal(intercepted.status, 200);
    assert.equal(lastUpstreamPostBody, postPayload);
    assert.equal(intercepted.headers['transfer-encoding'], undefined);
    assert.ok(Number(intercepted.headers['content-length']) > 0);
    const unzipped = JSON.parse(zlib.gunzipSync(intercepted.body).toString('utf8'));
    assert.equal(unzipped.models['claude-sonnet-4-6'].experimentConfig.checkpointThresholdTokens, 512000);
    assert.equal(proxy.getStatus().rewriteCount, 1);

    // 2. 非目标路径原样透传
    const pass = await httpReq(onRes.port, '/v1internal:streamGenerate', 'GET');
    assert.equal(pass.status, 200);
    assert.equal(pass.body.toString('utf8'), 'passthrough-ok');

    // 3. 拦截跨源 SSRF
    const ssrf1 = await httpReq(onRes.port, '//169.254.169.254/latest/meta-data/', 'GET');
    assert.equal(ssrf1.status, 400);
    const ssrf2 = await httpReq(onRes.port, 'http://169.254.169.254/latest', 'GET');
    assert.equal(ssrf2.status, 400);

    await proxy.applyConfig({ enabled: false, syncLs: true });
    assert.equal(proxy.getStatus().running, false);
    assert.equal(setCalls.length, 2);
    assert.equal(setCalls[1], `http://127.0.0.1:${upstreamPort}`);
  } finally {
    if (prevTestMode === undefined) delete process.env.AG_METER_TEST_MODE;
    else process.env.AG_METER_TEST_MODE = prevTestMode;
    await proxy.stop({ restoreUpstream: false });
    await new Promise((r) => mockUpstream.close(() => r()));
  }
});

test('meter-collector: nativeMountMode 与 CloudCode 上下文配置持久落盘并可读回', () => {
  const tmp = makeTmpDir('ag-settings-native-');
  try {
    const saved = savePluginSettings({
      nativeMountMode: 'sidecar-only',
      cloudCodeContextProxyEnabled: true,
      cloudCodeContextOverrides: { '*': 512000, 'model:claude': 420000, invalid: 100 }
    }, { stateDir: tmp });
    assert.equal(saved.ok, true);

    const loaded = getPluginSettings({ stateDir: tmp });
    assert.equal(loaded.nativeMountMode, 'sidecar-only');
    assert.equal(loaded.cloudCodeContextProxyEnabled, true);
    assert.deepEqual(loaded.cloudCodeContextOverrides, { '*': 512000, 'model:claude': 420000 });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('native-plugin-installer: 隔离目录安装、异步停止旧 watch 守护、状态检查与干净卸载', async () => {
  const cliMod = require('./cli');
  assert.equal(typeof cliMod.stopWatchDaemon, 'function');

  const tmp = makeTmpDir('ag-native-inst-');
  const fakeHome = path.join(tmp, 'home');
  const fakeState = path.join(tmp, 'state');
  fs.mkdirSync(fakeHome, { recursive: true });
  fs.mkdirSync(fakeState, { recursive: true });
  const targetPluginDir = resolveNativePluginDir({ homeDir: fakeHome });
  let stopCalledWith = null;

  try {
    const inst = await installNativePlugin({
      sourceDir: ROOT,
      homeDir: fakeHome,
      stateDir: fakeState,
      configureLauncher: false,
      disableLegacyAutostart: true,
      allowNonIsolatedInTest: false,
      _stopWatchDaemon: async (opts) => {
        stopCalledWith = opts;
        return { ok: true, stopped: true };
      }
    });
    assert.equal(inst.ok, true);
    assert.equal(inst.legacyWatchStopped, true);
    assert.equal(stopCalledWith?.stateDir, fakeState);
    assert.equal(inst.pluginDir, targetPluginDir);
    assert.ok(fs.existsSync(path.join(targetPluginDir, 'plugin.json')));
    assert.ok(fs.existsSync(path.join(targetPluginDir, 'mcp_config.json')));
    assert.ok(fs.existsSync(path.join(targetPluginDir, 'meter-main.js')));
    assert.ok(fs.existsSync(path.join(targetPluginDir, 'sidecars', 'panel', 'sidecar.json')));
    assert.ok(fs.existsSync(path.join(targetPluginDir, 'sidecars', 'panel', 'main.mjs')));

    const st = inspectNativeMigrationStatus({ homeDir: fakeHome, stateDir: fakeState });
    assert.equal(st.pluginInstalled, true);
    assert.ok(st.installedVersion);

    const un = await uninstallNativePlugin({
      sourceDir: ROOT,
      homeDir: fakeHome,
      stateDir: fakeState,
      cleanLauncher: false
    });
    assert.equal(un.ok, true);
    assert.equal(un.removed, true);
    assert.equal(fs.existsSync(targetPluginDir), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('modular-installer: 主世界装饰器记录原始函数，卸载还原后可重新挂载', () => {
  const prevFn = (c) => c;
  const sandbox = {
    globalThis: { __JETSKI_LS_CLIENT_DECORATOR__: prevFn },
    WeakSet,
    Proxy,
    Reflect
  };
  sandbox.window = sandbox.globalThis;
  vm.runInNewContext(generateMainWorldDecoratorScript(), sandbox);

  assert.equal(sandbox.globalThis.__agMeterClientDecoratorBootstrapped, true);
  assert.notEqual(sandbox.globalThis.__JETSKI_LS_CLIENT_DECORATOR__, prevFn);
  assert.equal(sandbox.globalThis.__JETSKI_LS_CLIENT_DECORATOR__.__agMeterOrigDecorator, prevFn);

  // 模拟 restore.js 卸载还原逻辑
  sandbox.globalThis.__JETSKI_LS_CLIENT_DECORATOR__ = sandbox.globalThis.__JETSKI_LS_CLIENT_DECORATOR__.__agMeterOrigDecorator;
  delete sandbox.globalThis.__agMeterClientDecoratorBootstrapped;
  assert.equal(sandbox.globalThis.__JETSKI_LS_CLIENT_DECORATOR__, prevFn);

  // 切回主窗口挂载时可重新注入装饰器
  vm.runInNewContext(generateMainWorldDecoratorScript(), sandbox);
  assert.equal(sandbox.globalThis.__agMeterClientDecoratorBootstrapped, true);
  assert.equal(sandbox.globalThis.__JETSKI_LS_CLIENT_DECORATOR__.__agMeterOrigDecorator, prevFn);
});

test('mcp-entry.mjs: MCP 握手返回空工具列表与 Sidecar 租约探测', async () => {
  const mod = await import(pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'mcp-entry.mjs')).href);
  const initResp = mod.handleMcpJsonRpcMessage({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-11-25' }
  });
  assert.equal(initResp.result.protocolVersion, '2025-11-25');

  const toolsResp = mod.handleMcpJsonRpcMessage({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/list'
  });
  assert.deepEqual(toolsResp.result.tools, []);

  const tmp = makeTmpDir('ag-mcp-lease-');
  try {
    const leaseFile = path.join(tmp, '.sidecar-lease.json');
    fs.writeFileSync(leaseFile, JSON.stringify({
      role: 'sidecar',
      pid: 999999,
      updatedAtMs: Date.now()
    }), 'utf8');
    assert.equal(mod.isSidecarLeaseActive({ leasePath: leaseFile, isAliveFn: () => true }), true);
    assert.equal(mod.isSidecarLeaseActive({ leasePath: leaseFile, isAliveFn: () => false }), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('sidecars/panel/main.mjs: 独立模式防跨站与防 GET CSRF、Header 鉴权、白名单与模式切换', async () => {
  const prevTestMode = process.env.AG_METER_TEST_MODE;
  process.env.AG_METER_TEST_MODE = '1';
  const mod = await import(pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'main.mjs')).href);
  let rt = null;
  try {
    rt = await mod.bootNativeSidecarRuntime({
      forceStandalone: true,
      standalonePort: 0,
      skipAutoLauncherSync: true
    });
    assert.ok(rt.webPort > 0);
    assert.ok(rt.embeddedPort > 0);
    assert.ok(rt.standaloneToken && rt.standaloneToken.length >= 24);

    const fetchLocal = (reqPath, { method = 'GET', body = null, headers = {} } = {}) => new Promise((resolve, reject) => {
      const payload = body !== null ? JSON.stringify(body) : null;
      const req = http.request({
        hostname: '127.0.0.1',
        port: rt.webPort,
        path: reqPath,
        method,
        headers: {
          ...(payload !== null ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
          ...headers
        }
      }, (res) => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString('utf8') }));
      });
      req.on('error', reject);
      if (payload !== null) req.end(payload);
      else req.end();
    });

    // 1. 静态页面（带 X-Frame-Options: DENY）与 logo.png 可访问
    const htmlRes = await fetchLocal('/');
    assert.equal(htmlRes.status, 200);
    assert.equal(htmlRes.headers['x-frame-options'], 'DENY');
    assert.ok(htmlRes.text.includes('ag-sidecar-root'));
    const logoRes = await fetchLocal('/assets/logo.png');
    assert.equal(logoRes.status, 200);

    // 2. /preload.js 拦截跨站请求与外站 Referer
    const crossPreload = await fetchLocal('/preload.js', { headers: { 'Sec-Fetch-Site': 'cross-site' } });
    assert.equal(crossPreload.status, 403);
    const evilRefPreload = await fetchLocal('/preload.js', { headers: { 'Referer': 'https://evil.example/p.html' } });
    assert.equal(evilRefPreload.status, 403);

    // 3. 拦截无 token、URL Query token 及 GET 写操作 CSRF
    const noTok = await fetchLocal('/api/health');
    assert.equal(noTok.status, 401);
    const queryTok = await fetchLocal(`/api/health?token=${encodeURIComponent(rt.standaloneToken)}`);
    assert.equal(queryTok.status, 401);
    const getWriteAttempt = await fetchLocal('/api/mount-mode?mode=sidecar-only', {
      method: 'GET',
      headers: { 'x-sidecar-token': rt.standaloneToken }
    });
    assert.equal(getWriteAttempt.status, 405);
    assert.equal(rt.getNativeBridgeState().mountMode, 'dual');

    const evilOrigin = await fetchLocal('/api/health', {
      headers: { 'x-sidecar-token': rt.standaloneToken, 'Origin': 'https://evil.example' }
    });
    assert.equal(evilOrigin.status, 403);

    const authHeaders = { 'x-sidecar-token': rt.standaloneToken };

    // 4. Header 鉴权后 /api/health 与 POST /api/snapshot 正常响应
    const healthRes = await fetchLocal('/api/health', { headers: authHeaders });
    assert.equal(healthRes.status, 200);
    const health = JSON.parse(healthRes.text);
    assert.equal(health.ok, true);
    assert.equal(health.edition, 'native-plugin');

    const snapRes = await fetchLocal('/api/snapshot', { method: 'POST', body: {}, headers: authHeaders });
    assert.equal(snapRes.status, 200);
    const snap = JSON.parse(snapRes.text);
    assert.equal(snap.ok, true);
    assert.ok(snap.nativeBridgeState);

    // 5. /api/invoke 拦截非白名单路由
    const blockedInvoke = await fetchLocal('/api/invoke', {
      method: 'POST',
      body: { route: '/open-external', body: { url: 'https://example.com' } },
      headers: authHeaders
    });
    assert.equal(JSON.parse(blockedInvoke.text).ok, false);

    // 6. POST 挂载模式切换 dual -> sidecar-only -> dual
    const switchOff = await fetchLocal('/api/mount-mode', { method: 'POST', body: { mode: 'sidecar-only' }, headers: authHeaders });
    assert.equal(JSON.parse(switchOff.text).mountMode, 'sidecar-only');
    assert.equal(rt.getNativeBridgeState().mountMode, 'sidecar-only');

    const switchOn = await fetchLocal('/api/mount-mode', { method: 'POST', body: { mode: 'dual' }, headers: authHeaders });
    assert.equal(JSON.parse(switchOn.text).mountMode, 'dual');
  } finally {
    if (rt) await rt.shutdown({ disposeWindows: false });
    if (prevTestMode === undefined) delete process.env.AG_METER_TEST_MODE;
    else process.env.AG_METER_TEST_MODE = prevTestMode;
  }
});

test('local-api: resolveOriginCsrfToken 优先识别 Sidecar ANTIGRAVITY_LS_ADDRESS + ANTIGRAVITY_CSRF_TOKEN', () => {
  const tok = resolveOriginCsrfToken('http://127.0.0.1:41234', {
    env: {
      ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:41234',
      ANTIGRAVITY_CSRF_TOKEN: 'sidecar-csrf-tok-xyz'
    }
  });
  assert.equal(tok, 'sidecar-csrf-tok-xyz');
});

test('live-host: createCdpBridgeManager.getCdpSessionFetch 代理 Remote SSH 同源 /scan /turn-state，支持 AbortSignal 且拦截跨源', async () => {
  const remoteOrigin = 'http://127.0.0.1:59999';
  const sessionId = '11111111-2222-3333-4444-555555555555';
  const evalCalls = [];

  const mockCdpClient = {
    async call() { return {}; },
    onEvent() { return () => {}; },
    onClose() { return () => {}; },
    async evaluateValue(expr) {
      evalCalls.push(expr);
      if (!expr.includes('fetch(parsed.pathname') && expr.includes('__APP_CONFIG__')) return 'mock-remote-csrf';
      if (expr.includes('GetAllCascadeTrajectories')) {
        return {
          status: 200,
          ok: true,
          headers: { 'content-type': 'application/json' },
          text: JSON.stringify({
            trajectorySummaries: {
              [sessionId]: {
                summary: 'Remote SSH Session',
                stepCount: 2,
                status: 'CASCADE_RUN_STATUS_IDLE',
                lastModifiedTime: new Date().toISOString()
              }
            }
          })
        };
      }
      if (expr.includes('GetCascadeTrajectoryGeneratorMetadata')) {
        return {
          status: 200,
          ok: true,
          headers: { 'content-type': 'application/json' },
          text: JSON.stringify({
            generatorMetadata: [{
              stepIndices: [1],
              chatModel: {
                model: 'MODEL_CLAUDE_SONNET_4_6',
                usage: { inputTokens: 12000, outputTokens: 800, cacheReadInputTokens: 6000 },
                completionConfig: { maxTokens: 200000 }
              }
            }]
          })
        };
      }
      if (expr.includes('GetCascadeTrajectory')) {
        return {
          status: 200,
          ok: true,
          headers: { 'content-type': 'application/json' },
          text: JSON.stringify({
            trajectory: {
              cascadeId: sessionId,
              steps: [
                { type: 'CORTEX_STEP_TYPE_USER_INPUT', userInput: { items: [{ text: 'hello ssh' }] } },
                { type: 'CORTEX_STEP_TYPE_PLANNER_RESPONSE', plannerResponse: { response: 'hi from remote' } }
              ]
            }
          })
        };
      }
      if (expr.includes(JSON.stringify(remoteOrigin + '/'))) {
        return {
          status: 200,
          ok: true,
          headers: { 'content-type': 'text/html' },
          text: '<html><script>window.__APP_CONFIG__={"csrfToken":"mock-remote-csrf"};</script></html>'
        };
      }
      return { status: 200, ok: true, headers: { 'content-type': 'application/json' }, text: '{}' };
    },
    close() {}
  };

  const mgr = createCdpBridgeManager({
    secret: 'test-secret-ssh',
    createCdpClientFn: async () => mockCdpClient
  });
  await mgr.syncPages([{
    id: 'remote-page-1',
    url: `${remoteOrigin}/chat/${sessionId}`,
    title: 'Antigravity - my-remote-host (SSH: prod)',
    webSocketDebuggerUrl: 'ws://127.0.0.1:9999/devtools/page/remote-page-1'
  }]);

  assert.equal(mgr.hasBridgeForOrigin(remoteOrigin), true);
  const cdpFetch = mgr.getCdpSessionFetch(remoteOrigin);
  assert.equal(typeof cdpFetch, 'function');

  // 1. 拦截跨源 URL
  await assert.rejects(
    () => cdpFetch('http://127.0.0.1:12345/exa.language_server_pb.LanguageServerService/GetAllCascadeTrajectories', { method: 'POST' }),
    /仅允许访问当前窗口同源地址/
  );

  // 2. 支持 AbortSignal
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(
    () => cdpFetch(`${remoteOrigin}/exa.language_server_pb.LanguageServerService/GetAllCascadeTrajectories`, { method: 'POST', signal: ac.signal }),
    (err) => err && err.name === 'AbortError'
  );

  // 3. 挂载到 live-host 处理真实 /scan 与 /turn-state 请求
  const handler = createLiveRequestHandler({
    secret: 'test-secret-ssh',
    getAllowedOrigins: () => new Set([remoteOrigin]),
    getCdpSessionFetch: (o) => mgr.getCdpSessionFetch(o),
    getCdpCsrfTokenResolver: (o) => mgr.getCdpCsrfTokenResolver(o),
    hasCdpBridgeForOrigin: (o) => mgr.hasBridgeForOrigin(o)
  });

  const srv = http.createServer(handler);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;

  const postRoute = (route, body) => new Promise((resolve, reject) => {
    const raw = JSON.stringify(body);
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: route,
      method: 'POST',
      headers: {
        Origin: remoteOrigin,
        'Content-Type': 'application/json',
        'X-AG-Context-Token': 'test-secret-ssh',
        'Content-Length': Buffer.byteLength(raw)
      }
    }, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(Buffer.concat(chunks).toString('utf8')) }));
    });
    req.on('error', reject);
    req.end(raw);
  });

  try {
    const scanRes = await postRoute('/scan', { id: sessionId, origin: remoteOrigin, force: true });
    assert.equal(scanRes.status, 200);
    assert.equal(scanRes.json.ok, true);
    assert.ok(evalCalls.some(c => c.includes('GetCascadeTrajectoryGeneratorMetadata')));

    const turnRes = await postRoute('/turn-state', { id: sessionId, origin: remoteOrigin, force: true });
    assert.equal(turnRes.status, 200);
    assert.equal(turnRes.json.ok, true);
  } finally {
    await new Promise((r) => {
      srv.close(() => r());
      srv.closeAllConnections?.();
    });
    mgr.closeAll();
  }
});

test('renderer: 顶栏胶囊在真实锚点逻辑下隔离更新按钮并在四种布局下稳定锚定，汉化保护列表覆盖更新按钮', () => {
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'main.js'), 'utf8');
  const startIdx = mainSrc.indexOf('function isUsableNativeHeaderActionButton(');
  const endIdx = mainSrc.indexOf('function prioritizeFocusedHeaderList(', startIdx);
  assert.ok(startIdx > 0 && endIdx > startIdx, '应在 src/renderer/main.js 中定位真实顶栏锚点函数');
  const extractedFnSrc = mainSrc.slice(startIdx, endIdx);

  const dynBgSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'dynamic-bg.js'), 'utf8');
  assert.ok(dynBgSrc.includes('[data-testid="app-update-button"], [data-testid="manual-update-button"]'));

  const i18nSrc = fs.readFileSync(path.join(ROOT, 'i18n', 'i18n-runtime.js'), 'utf8');
  assert.ok(i18nSrc.includes("'app-update-button'"));
  assert.ok(i18nSrc.includes("'manual-update-button'"));
  assert.ok(i18nSrc.includes('[data-testid="app-update-button"], [data-testid="manual-update-button"]'));

  const makeEl = (tag, attrs = {}, children = []) => {
    const el = {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      id: attrs.id || '',
      hidden: Boolean(attrs.hidden),
      children,
      _attrs: attrs,
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; },
      closest(sel) {
        if (sel.includes('ag-') && String(this.id || '').startsWith('ag-')) return this;
        return null;
      },
      getBoundingClientRect() { return { width: attrs.hidden ? 0 : 28, height: attrs.hidden ? 0 : 28, left: 600, right: 628, top: 8, bottom: 36 }; },
      querySelectorAll(sel) {
        const res = [];
        const walk = (n) => {
          for (const c of (n.children || [])) {
            if (sel === '[data-testid="pane-titlebar-toolbar"]') {
              if (c.getAttribute('data-testid') === 'pane-titlebar-toolbar') res.push(c);
            } else if (sel.includes('button')) {
              if (c.tagName === 'BUTTON' || String(c.getAttribute('role') || '').toLowerCase() === 'button') res.push(c);
            }
            walk(c);
          }
        };
        walk(this);
        return res;
      }
    };
    return el;
  };

  // 通过 vm 执行真实提取出的生产函数
  const ctx = {
    isNodeInsideAuxOrSystemControls: () => false,
    isPluginOwnedNode: (n) => Boolean(n && String(n.id || '').startsWith('ag-')),
    getComputedStyle: (n) => ({ display: n.hidden ? 'none' : 'flex', visibility: n.hidden ? 'hidden' : 'visible' })
  };
  vm.runInNewContext(`${extractedFnSrc}\nglobalThis.__fn = { isUsableNativeHeaderActionButton, findFallbackHeaderActionButton };`, ctx);
  const { isUsableNativeHeaderActionButton, findFallbackHeaderActionButton } = ctx.__fn;

  // 场景 1: 插件节点 + 仅含 app-update-button 容器 + 真实按钮组 -> 命中真实按钮组
  const pluginDiv = makeEl('div', { id: 'ag-session-status-pill-host' }, [makeEl('button', { id: 'ag-pill-btn' })]);
  const updateOnlyDiv = makeEl('div', { id: 'update-slot' }, [makeEl('div', { role: 'button', 'data-testid': 'app-update-button' })]);
  const realGroupDiv = makeEl('div', { id: 'real-toolbar-group' }, [
    makeEl('div', { role: 'button', 'data-testid': 'app-update-button' }),
    makeEl('button', { 'aria-label': 'More' })
  ]);
  const header1 = makeEl('header', {}, [makeEl('div', { 'data-testid': 'pane-titlebar-toolbar' }, [pluginDiv, updateOnlyDiv, realGroupDiv])]);
  assert.equal(findFallbackHeaderActionButton(header1)?.id, 'real-toolbar-group');

  // 场景 2: manual-update-button 同样被排除
  assert.equal(isUsableNativeHeaderActionButton(makeEl('button', { 'data-testid': 'manual-update-button' })), false);
  assert.equal(isUsableNativeHeaderActionButton(makeEl('button', { 'data-testid': 'app-update-button' })), false);

  // 场景 3: 隐藏容器跳过，命中可见按钮组
  const hiddenGroup = makeEl('div', { id: 'hidden-group', hidden: true }, [makeEl('button', { 'aria-label': 'Hidden' })]);
  const visibleGroup = makeEl('div', { id: 'visible-group' }, [makeEl('button', { 'aria-label': 'Settings' })]);
  const header3 = makeEl('header', {}, [makeEl('div', { 'data-testid': 'pane-titlebar-toolbar' }, [hiddenGroup, visibleGroup])]);
  assert.equal(findFallbackHeaderActionButton(header3)?.id, 'visible-group');

  // 场景 4: 顶栏仅存在更新按钮时，返回 null 不抢占更新按钮槽位
  const header4 = makeEl('header', {}, [
    makeEl('div', { 'data-testid': 'pane-titlebar-toolbar' }, [
      makeEl('div', { id: 'only-update' }, [makeEl('div', { role: 'button', 'data-testid': 'app-update-button' })])
    ])
  ]);
  assert.equal(findFallbackHeaderActionButton(header4), null);
});

test('cli.js: 插件子命令与全部新参数均通过 CLI 白名单解析', () => {
  const { execFileSync } = require('child_process');
  const tmp = makeTmpDir('ag-cli-plugin-');
  const targetPluginDir = path.join(tmp, 'plugins', 'context-meter');
  try {
    const out = execFileSync(process.execPath, [
      path.join(ROOT, 'cli.js'),
      'install-plugin',
      '--no-launcher',
      '--sidecar-only',
      '--plugin-dir',
      targetPluginDir
    ], { encoding: 'utf8', env: { ...process.env, AG_METER_TEST_MODE: '1' } });
    assert.ok(out.includes('AGY-Context 插件安装完成'));
    assert.ok(fs.existsSync(path.join(targetPluginDir, 'sidecars', 'panel', 'sidecar.json')));

    const stOut = execFileSync(process.execPath, [
      path.join(ROOT, 'cli.js'),
      'plugin-status',
      '--plugin-dir',
      targetPluginDir
    ], { encoding: 'utf8', env: { ...process.env, AG_METER_TEST_MODE: '1' } });
    assert.ok(stOut.includes('AGY-Context 插件状态'));
    assert.ok(stOut.includes('已安装'));

    const unOut = execFileSync(process.execPath, [
      path.join(ROOT, 'cli.js'),
      'uninstall-plugin',
      '--keep-launcher',
      '--plugin-dir',
      targetPluginDir
    ], { encoding: 'utf8', env: { ...process.env, AG_METER_TEST_MODE: '1' } });
    assert.ok(unOut.includes('AGY-Context 插件卸载完成'));
    assert.equal(fs.existsSync(targetPluginDir), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
