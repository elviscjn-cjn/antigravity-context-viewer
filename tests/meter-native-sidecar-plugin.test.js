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

const ROOT = path.resolve(__dirname, '..');
const pkg = require('../package.json');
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
} = require('../lib/launcher-config');
const {
  DEFAULT_CONTEXT_OVERRIDE_SPEC,
  isValidUpstreamCloudCodeUrl,
  parseContextOverrideSpec,
  resolveModelContextLimit,
  normalizeContextOverrides,
  rewriteFetchAvailableModelsPayload,
  createCloudCodeContextProxy
} = require('../lib/cloudcode-proxy');
const {
  resolveNativePluginDir,
  inspectNativeMigrationStatus,
  installNativePlugin,
  uninstallNativePlugin
} = require('../lib/native-plugin-installer');
const {
  createCdpBridgeManager,
  createLiveRequestHandler
} = require('../lib/live-host');
const { resolveOriginCsrfToken } = require('../lib/local-api');
const { getPluginSettings, savePluginSettings } = require('../lib/meter-collector');
const { generateMainWorldDecoratorScript } = require('../lib/modular-installer');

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

    // 跨平台 relaunchDesktopHost 验证：Windows 经 WMI 脱离 Job Object、macOS 优先经 open -a 保留 Launch Services/Keychain 并支持 nohup 回退、Linux 轮询退出
    const spawnCalls = [];
    const mockSpawn = (cmd, args) => {
      spawnCalls.push({ cmd, args });
      return { unref() {} };
    };
    const rWin = relaunchDesktopHost({ platform: 'win32', stateDir: tmp, homeDir: tmp, cdpEnabled: true, proxySpec, _spawn: mockSpawn });
    assert.equal(rWin.ok, true);
    assert.equal(rWin.detachedViaWmi, true);
    const dispatchPs = fs.readFileSync(path.join(tmp, 'launchers', 'relaunch-dispatch.ps1'), 'utf8');
    assert.ok(dispatchPs.includes('FindWindowSW'), 'relaunch-dispatch.ps1 should prefer desktop explorer.exe ShellExecute');
    assert.ok(dispatchPs.includes('Win32_Process'), 'relaunch-dispatch.ps1 should retain WMI Win32_Process fallback');
    const workerPs = fs.readFileSync(path.join(tmp, 'launchers', 'relaunch-worker.ps1'), 'utf8');
    assert.ok(workerPs.includes('$_.ExecutablePath -ieq $exe'));

    // macOS 解析到 .app Bundle 时优先经 open -a 启动并经 --env 透传代理，同时保留 nohup "$TARGET_BIN" 回退
    const rMac = relaunchDesktopHost({
      platform: 'darwin',
      stateDir: tmp,
      homeDir: tmp,
      execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
      cdpEnabled: true,
      proxySpec,
      _existsSync: () => true,
      _spawn: mockSpawn
    });
    assert.equal(rMac.ok, true);
    const macAppCmd = spawnCalls[1].args[1];
    assert.ok(macAppCmd.includes('open -a'), 'macOS .app relaunch 必须优先使用 open -a 以保留 Keychain 登录态');
    assert.ok(macAppCmd.includes("--env 'HTTP_PROXY="), 'macOS 开启免 TUN 代理时必须经 open --env 透传 HTTP_PROXY');
    assert.ok(macAppCmd.includes('nohup "$TARGET_BIN"'), 'macOS relaunch 必须保留 nohup "$TARGET_BIN" 回退分支');

    // macOS 传入非 .app 裸可执行路径时不走 open -a，直接走 nohup 回退
    const rMacBare = relaunchDesktopHost({
      platform: 'darwin',
      stateDir: tmp,
      homeDir: tmp,
      execPath: '/usr/local/bin/antigravity',
      cdpEnabled: true,
      proxySpec,
      _existsSync: () => true,
      _spawn: mockSpawn
    });
    assert.equal(rMacBare.ok, true);
    const macBareCmd = spawnCalls[2].args[1];
    assert.ok(!macBareCmd.includes('open -a'), 'macOS 非 .app 裸路径不应使用 open -a');
    assert.ok(macBareCmd.includes('nohup "$TARGET_BIN"'), 'macOS 非 .app 裸路径应直接使用 nohup "$TARGET_BIN"');

    const rLin = relaunchDesktopHost({ platform: 'linux', stateDir: tmp, homeDir: tmp, cdpEnabled: true, proxySpec, _spawn: mockSpawn });
    assert.equal(rLin.ok, true);
    const linCmd = spawnCalls[3].args[1];
    assert.ok(linCmd.includes('/proc/[0-9]*'));
    assert.ok(!linCmd.includes('pkill -TERM -f'));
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

  // 通配符 * 按真实 FetchAvailableModelsResponse 契约改写 models[*].modelExperiments.experiments，并受模型物理可用输入上界保护
  const starOnlyBody = JSON.stringify({
    models: {
      'gemini-4-carbon': {
        model: 'MODEL_PLACEHOLDER_M420',
        displayName: 'Gemini 4 Carbon (High)',
        maxTokens: 1048576,
        maxOutputTokens: 65536
      },
      'claude-sonnet-4-6': {
        model: 'MODEL_CLAUDE_SONNET_4_6',
        maxTokens: 200000,
        maxOutputTokens: 64000,
        ignoreExperimentNames: ['CASCADE_USE_EXPERIMENT_CHECKPOINTER', 'OTHER_EXP']
      }
    }
  });
  const starRewritten = rewriteFetchAvailableModelsPayload(starOnlyBody, { '*': 512000 });
  assert.equal(starRewritten.modified, true);
  const starObj = JSON.parse(starRewritten.text);
  assert.deepEqual(
    JSON.parse(starObj.models['gemini-4-carbon'].modelExperiments.experiments.CASCADE_USE_EXPERIMENT_CHECKPOINTER.stringValue),
    { max_token_limit: '512000' }
  );
  // 200K 窗口模型 (maxOutputTokens=64000) 可用输入上界为 136000，通配符 512000 自动收敛至 136000 并移除屏蔽列表中的 checkpointer 项
  assert.deepEqual(
    JSON.parse(starObj.models['claude-sonnet-4-6'].modelExperiments.experiments.CASCADE_USE_EXPERIMENT_CHECKPOINTER.stringValue),
    { max_token_limit: '136000' }
  );
  assert.deepEqual(starObj.models['claude-sonnet-4-6'].ignoreExperimentNames, ['OTHER_EXP']);

  const sampleBody = JSON.stringify({
    models: {
      'claude-sonnet-4-6-1m': {
        model: 'MODEL_PLACEHOLDER_M400',
        beyondModelInfo: { modelId: 'claude-sonnet-4-6' },
        maxTokens: 1000000,
        maxOutputTokens: 64000,
        modelExperimentIds: ['exp-claude-1m'],
        modelExperiments: {
          experiments: {
            'CASCADE_USE_EXPERIMENT_CHECKPOINTER': {
              stringValue: JSON.stringify({
                strategy: 'CHECKPOINT_STRATEGY_SAME_MODEL',
                max_token_limit: '256000',
                token_threshold: '50000'
              })
            }
          }
        }
      }
    },
    sharedModelExperiments: {
      'exp-claude-1m': {
        experiments: {
          'checkpoint-variant': { stringValue: 'claude-1m_840k' },
          'CASCADE_USE_EXPERIMENT_CHECKPOINTER/claude-1m_840k': {
            stringValue: JSON.stringify({
              strategy: 'CHECKPOINT_STRATEGY_SAME_MODEL',
              max_token_limit: '840000',
              token_threshold: '50000'
            })
          }
        }
      }
    }
  });
  const rewritten = rewriteFetchAvailableModelsPayload(sampleBody, { 'model:claude': 420000 });
  assert.equal(rewritten.modified, true);
  const rewrittenObj = JSON.parse(rewritten.text);
  const claudeExps = rewrittenObj.models['claude-sonnet-4-6-1m'].modelExperiments.experiments;
  const baseCkpt = JSON.parse(claudeExps.CASCADE_USE_EXPERIMENT_CHECKPOINTER.stringValue);
  assert.equal(baseCkpt.max_token_limit, '420000');
  assert.equal(baseCkpt.token_threshold, '50000');
  assert.equal(baseCkpt.strategy, 'CHECKPOINT_STRATEGY_SAME_MODEL');
  const variantCkpt = JSON.parse(claudeExps['CASCADE_USE_EXPERIMENT_CHECKPOINTER/claude-1m_840k'].stringValue);
  assert.equal(variantCkpt.max_token_limit, '420000');
  assert.equal(variantCkpt.token_threshold, '50000');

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
    const interceptedExps = unzipped.models['claude-sonnet-4-6-1m'].modelExperiments.experiments;
    assert.equal(JSON.parse(interceptedExps.CASCADE_USE_EXPERIMENT_CHECKPOINTER.stringValue).max_token_limit, '512000');
    assert.equal(JSON.parse(interceptedExps['CASCADE_USE_EXPERIMENT_CHECKPOINTER/claude-1m_840k'].stringValue).max_token_limit, '512000');
    assert.equal(proxy.getStatus().rewriteCount, 1);

    // 1b. 真实 Language Server RPC 契约断言：SetCloudCodeURL 请求体字段名必须为 url，且随后调用 GetMendelFlags 刷新实验缓存
    const rpcLog = [];
    const rpcProxy = createCloudCodeContextProxy({
      upstreamUrl: `http://127.0.0.1:${upstreamPort}`,
      allowLoopbackUpstreamForTest: true
    });
    const mockLsApi = {
      rpc: async (method, payload) => {
        rpcLog.push({ method, payload });
        if (method === 'SetCloudCodeURL') {
          assert.equal(typeof payload?.url, 'string', 'SetCloudCodeURLRequest 必须传 url 字段');
          assert.equal(Object.prototype.hasOwnProperty.call(payload, 'cloudCodeUrl'), false, '不得传未知字段 cloudCodeUrl');
          assert.ok(payload.url.startsWith('http://127.0.0.1:'), 'url 必须包含合法协议头');
        }
        return {};
      }
    };
    const rpcOn = await rpcProxy.applyConfig({
      enabled: true,
      overrides: { '*': 512000 },
      syncLs: true,
      skipProbe: true,
      rpcOptions: { api: mockLsApi }
    });
    assert.equal(rpcOn.ok, true);
    assert.deepEqual(rpcLog.map(x => x.method), ['SetCloudCodeURL', 'GetMendelFlags']);
    assert.equal(rpcLog[0].payload.url, `http://127.0.0.1:${rpcOn.port}`);
    await rpcProxy.applyConfig({
      enabled: false,
      syncLs: true,
      rpcOptions: { api: mockLsApi }
    });
    assert.deepEqual(rpcLog.map(x => x.method), ['SetCloudCodeURL', 'GetMendelFlags', 'SetCloudCodeURL', 'GetMendelFlags']);
    assert.equal(rpcLog[2].payload.url, `http://127.0.0.1:${upstreamPort}`);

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

test('meter-collector: nativeMountMode 与 CloudCode 上下文配置持久落盘并可读回（含 dynamic / 百分比 / K/M 简写）', () => {
  assert.equal(DEFAULT_CONTEXT_OVERRIDE_SPEC, 'dynamic');
  assert.deepEqual(parseContextOverrideSpec('dynamic'), { kind: 'dynamic', canonical: 'dynamic' });
  assert.deepEqual(parseContextOverrideSpec('AUTO'), { kind: 'dynamic', canonical: 'dynamic' });
  assert.deepEqual(parseContextOverrideSpec('95%'), { kind: 'percent', percent: 95, canonical: '95%' });
  assert.deepEqual(parseContextOverrideSpec('87.5%'), { kind: 'percent', percent: 87.5, canonical: '87.5%' });
  assert.deepEqual(parseContextOverrideSpec('512K'), { kind: 'fixed', tokens: 512000, canonical: 512000 });
  assert.deepEqual(parseContextOverrideSpec('0.8M'), { kind: 'fixed', tokens: 800000, canonical: 800000 });
  assert.equal(parseContextOverrideSpec('5%'), null);
  assert.equal(parseContextOverrideSpec('105%'), null);
  assert.equal(parseContextOverrideSpec('unknown'), null);

  // 单模型动态与比例求值：比例基于可用输入预算 C_dyn = maxTokens - max(maxOutputTokens, 40000)
  const gemini1M = { maxTokens: 1048576, maxOutputTokens: 65536 }; // C_dyn = 983040
  const claude200K = { maxTokens: 200000, maxOutputTokens: 64000 }; // C_dyn = 136000
  const noMetaModel = { model: 'MODEL_UNKNOWN' };
  assert.equal(resolveModelContextLimit('dynamic', gemini1M), 983040);
  assert.equal(resolveModelContextLimit('100%', gemini1M), 983040);
  assert.equal(resolveModelContextLimit('95%', gemini1M), 933888);
  assert.equal(resolveModelContextLimit('dynamic', claude200K), 136000);
  assert.equal(resolveModelContextLimit('95%', claude200K), 129200);
  assert.equal(resolveModelContextLimit('dynamic', noMetaModel), null, '缺失 maxTokens 元数据时跳过不猜测');
  assert.equal(resolveModelContextLimit('95%', noMetaModel), null, '缺失 maxTokens 元数据时比例策略跳过不猜测');

  const multiModelPayload = JSON.stringify({
    models: {
      'gemini-1m': { model: 'MODEL_PLACEHOLDER_M420', ...gemini1M },
      'claude-200k': { model: 'MODEL_CLAUDE_SONNET_4_6', ...claude200K },
      'mystery-no-meta': noMetaModel
    }
  });
  const dynRewritten = rewriteFetchAvailableModelsPayload(multiModelPayload, { '*': DEFAULT_CONTEXT_OVERRIDE_SPEC });
  assert.equal(dynRewritten.modified, true);
  const dynData = JSON.parse(dynRewritten.text);
  assert.equal(
    JSON.parse(dynData.models['gemini-1m'].modelExperiments.experiments.CASCADE_USE_EXPERIMENT_CHECKPOINTER.stringValue).max_token_limit,
    '983040'
  );
  assert.equal(
    JSON.parse(dynData.models['claude-200k'].modelExperiments.experiments.CASCADE_USE_EXPERIMENT_CHECKPOINTER.stringValue).max_token_limit,
    '136000'
  );
  assert.equal(dynData.models['mystery-no-meta'].modelExperiments, undefined);

  const pctRewritten = rewriteFetchAvailableModelsPayload(multiModelPayload, { '*': '95%' });
  assert.equal(pctRewritten.modified, true);
  const pctData = JSON.parse(pctRewritten.text);
  assert.equal(
    JSON.parse(pctData.models['gemini-1m'].modelExperiments.experiments.CASCADE_USE_EXPERIMENT_CHECKPOINTER.stringValue).max_token_limit,
    '933888'
  );
  assert.equal(
    JSON.parse(pctData.models['claude-200k'].modelExperiments.experiments.CASCADE_USE_EXPERIMENT_CHECKPOINTER.stringValue).max_token_limit,
    '129200'
  );
  assert.equal(pctData.models['mystery-no-meta'].modelExperiments, undefined);

  const tmp = makeTmpDir('ag-settings-native-');
  try {
    const saved = savePluginSettings({
      nativeMountMode: 'sidecar-only',
      cloudCodeContextProxyEnabled: true,
      cloudCodeContextOverrides: {
        '*': '95%',
        'model:gemini': 'dynamic',
        'model:claude': '512K',
        invalidLow: 100,
        invalidPct: '120%'
      }
    }, { stateDir: tmp });
    assert.equal(saved.ok, true);

    const loaded = getPluginSettings({ stateDir: tmp });
    assert.equal(loaded.nativeMountMode, 'sidecar-only');
    assert.equal(loaded.cloudCodeContextProxyEnabled, true);
    assert.deepEqual(loaded.cloudCodeContextOverrides, {
      '*': '95%',
      'model:gemini': 'dynamic',
      'model:claude': 512000
    });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('native-plugin-installer: 隔离目录安装、异步停止旧 watch 守护、状态检查与干净卸载', async () => {
  const cliMod = require('../cli');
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

    // 5. /api/invoke 拦截非白名单路由（禁止使用已加入白名单的 /open-external）
    for (const disallowedRoute of ['/not-allowed-route', '/internal-debug-exec']) {
      const blockedInvoke = await fetchLocal('/api/invoke', {
        method: 'POST',
        body: { route: disallowedRoute, body: { url: 'https://example.com' } },
        headers: authHeaders
      });
      const blockedJson = JSON.parse(blockedInvoke.text);
      assert.equal(blockedJson.ok, false, `非白名单路由 ${disallowedRoute} 必须返回 ok: false`);
      assert.match(
        String(blockedJson.error || ''),
        /not in the Sidecar panel allowlist|not allowed|allowlist/i,
        `非白名单路由 ${disallowedRoute} 应返回 allowlist 拦截错误`
      );
    }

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

  // 3. 挂载到 live-host 处理真实 /scan 与 /turn-state 请求（隔离状态目录，防止写入真实 accounts_v1.json）
  const sshTmpState = makeTmpDir('ag-ssh-live-state-');
  const prevSshStateDir = process.env.AG_METER_STATE_DIR;
  process.env.AG_METER_STATE_DIR = sshTmpState;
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
    if (prevSshStateDir === undefined) delete process.env.AG_METER_STATE_DIR; else process.env.AG_METER_STATE_DIR = prevSshStateDir;
    fs.rmSync(sshTmpState, { recursive: true, force: true });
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
  const isolatedStateDir = path.join(tmp, 'state');
  fs.mkdirSync(isolatedStateDir, { recursive: true });
  const cliEnv = {
    ...process.env,
    AG_METER_TEST_MODE: '1',
    AG_METER_STATE_DIR: isolatedStateDir
  };
  try {
    const out = execFileSync(process.execPath, [
      path.join(ROOT, 'cli.js'),
      'install-plugin',
      '--no-launcher',
      '--sidecar-only',
      '--state-dir',
      isolatedStateDir,
      '--plugin-dir',
      targetPluginDir
    ], { encoding: 'utf8', env: cliEnv });
    assert.ok(out.includes('AGY-Context 插件安装完成'));
    assert.ok(fs.existsSync(path.join(targetPluginDir, 'sidecars', 'panel', 'sidecar.json')));

    const stOut = execFileSync(process.execPath, [
      path.join(ROOT, 'cli.js'),
      'plugin-status',
      '--state-dir',
      isolatedStateDir,
      '--plugin-dir',
      targetPluginDir
    ], { encoding: 'utf8', env: cliEnv });
    assert.ok(stOut.includes('AGY-Context 插件状态'));
    assert.ok(stOut.includes('已安装'));

    const unOut = execFileSync(process.execPath, [
      path.join(ROOT, 'cli.js'),
      'uninstall-plugin',
      '--keep-launcher',
      '--state-dir',
      isolatedStateDir,
      '--plugin-dir',
      targetPluginDir
    ], { encoding: 'utf8', env: cliEnv });
    assert.ok(unOut.includes('AGY-Context 插件卸载完成'));
    assert.equal(fs.existsSync(targetPluginDir), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('relaunchDesktopHost: clears Node child env vars and avoids self-matching or cross-install kills across platforms', () => {
  const { buildDesktopLaunchEnv } = require('../lib/launcher-config');
  const dirtyEnv = {
    PATH: '/usr/bin',
    ELECTRON_RUN_AS_NODE: '1',
    NODE_OPTIONS: '--import=file:///tmp/sidecar.mjs',
    NODE_CHANNEL_FD: '3',
    NODE_CHANNEL_SERIALIZATION_MODE: 'json',
    NODE_UNIQUE_ID: '42',
    USER_KEEP: 'ok'
  };
  const cleanEnv = buildDesktopLaunchEnv(dirtyEnv, { enabled: false });
  assert.equal(cleanEnv.ELECTRON_RUN_AS_NODE, undefined);
  assert.equal(cleanEnv.NODE_OPTIONS, undefined);
  assert.equal(cleanEnv.NODE_CHANNEL_FD, undefined);
  assert.equal(cleanEnv.NODE_CHANNEL_SERIALIZATION_MODE, undefined);
  assert.equal(cleanEnv.NODE_UNIQUE_ID, undefined);
  assert.equal(cleanEnv.USER_KEEP, 'ok');

  const tmp = makeTmpDir('ag-relaunch-env-');
  const prevElectron = process.env.ELECTRON_RUN_AS_NODE;
  const prevNodeOpts = process.env.NODE_OPTIONS;
  process.env.ELECTRON_RUN_AS_NODE = '1';
  process.env.NODE_OPTIONS = '--import=file:///tmp/sidecar.mjs';
  try {
    const calls = [];
    const mockSpawn = (cmd, args, opts) => {
      calls.push({ cmd, args, env: opts?.env || {} });
      return { unref() {} };
    };

    // Windows
    relaunchDesktopHost({
      platform: 'win32',
      stateDir: tmp,
      homeDir: tmp,
      execPath: 'D:\\Custom\\Antigravity.exe',
      cdpEnabled: true,
      proxySpec: { enabled: false },
      _existsSync: () => true,
      _spawn: mockSpawn
    });
    assert.equal(calls[0].env.ELECTRON_RUN_AS_NODE, undefined);
    assert.equal(calls[0].env.NODE_OPTIONS, undefined);
    const job = JSON.parse(fs.readFileSync(path.join(tmp, 'launchers', 'relaunch-job.json'), 'utf8'));
    assert.ok(job.unsetEnv.includes('ELECTRON_RUN_AS_NODE'));
    assert.ok(job.unsetEnv.includes('NODE_OPTIONS'));

    // macOS
    relaunchDesktopHost({
      platform: 'darwin',
      stateDir: tmp,
      homeDir: tmp,
      execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
      cdpEnabled: true,
      proxySpec: { enabled: false },
      _existsSync: () => true,
      _spawn: mockSpawn
    });
    const macCall = calls[1];
    assert.equal(macCall.env.ELECTRON_RUN_AS_NODE, undefined);
    assert.equal(macCall.env.NODE_OPTIONS, undefined);
    const macCmd = macCall.args[1];
    assert.ok(!macCmd.includes('pgrep -f'), 'macOS relaunch must not use pgrep -f');
    assert.ok(macCmd.includes('ps -axo pid=,comm='), 'macOS relaunch should match exact comm path');
    assert.ok(macCmd.includes('pid != self'), 'macOS relaunch must exclude own shell pid');
    assert.ok(macCmd.includes('POSIX file "/Applications/Antigravity.app"'), 'macOS quit must target exact app bundle');
    assert.ok(macCmd.includes('unset ELECTRON_RUN_AS_NODE'));

    // Linux
    relaunchDesktopHost({
      platform: 'linux',
      stateDir: tmp,
      homeDir: tmp,
      execPath: '/opt/Antigravity/antigravity',
      cdpEnabled: true,
      proxySpec: { enabled: false },
      _existsSync: () => true,
      _spawn: mockSpawn
    });
    const linCall = calls[2];
    assert.equal(linCall.env.ELECTRON_RUN_AS_NODE, undefined);
    assert.equal(linCall.env.NODE_OPTIONS, undefined);
    const linCmd = linCall.args[1];
    assert.ok(!linCmd.includes('pkill -TERM -f'), 'Linux relaunch must not use pkill -TERM -f');
    assert.ok(!linCmd.includes('pkill -TERM -x'), 'Linux relaunch must not kill unrelated installs by process name');
    assert.ok(linCmd.includes('/proc/[0-9]*') && linCmd.includes('readlink -f'), 'Linux relaunch should match exact executable via /proc');
    assert.ok(linCmd.includes('[ "$pid" = "$$" ] && continue'), 'Linux relaunch must skip own shell pid');
    assert.ok(linCmd.includes('unset ELECTRON_RUN_AS_NODE'));
  } finally {
    if (prevElectron !== undefined) process.env.ELECTRON_RUN_AS_NODE = prevElectron; else delete process.env.ELECTRON_RUN_AS_NODE;
    if (prevNodeOpts !== undefined) process.env.NODE_OPTIONS = prevNodeOpts; else delete process.env.NODE_OPTIONS;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('sidecar-ui: hidden banners and toast collapse completely without occupying layout space', () => {
  const css = fs.readFileSync(path.join(ROOT, 'sidecars', 'panel', 'sidecar-ui.css'), 'utf8');
  const html = fs.readFileSync(path.join(ROOT, 'sidecars', 'panel', 'sidecar-ui.html'), 'utf8');
  assert.match(css, /\[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/);
  assert.match(html, /id="ag-sc-banner"[^>]*\bhidden\b/);
  assert.match(html, /id="ag-sc-migration-banner"[^>]*\bhidden\b/);
  assert.match(html, /id="ag-sc-toast"[^>]*\bhidden\b/);
});

test('cloudcode-proxy: pre-enable probe, cert/refused/timeout/502/401 handling, single-timeout/abort grace, and auto-fallback restore', async () => {
  const https = require('https');
  const crypto = require('crypto');
  const net = require('net');

  // Minimal self-signed X.509 certificate generator using built-in crypto (zero external deps)
  function createSelfSignedCertPair() {
    const derLen = (n) => {
      if (n < 0x80) return Buffer.from([n]);
      const bytes = [];
      let v = n;
      while (v > 0) { bytes.unshift(v & 0xff); v >>= 8; }
      return Buffer.from([0x80 | bytes.length, ...bytes]);
    };
    const derTag = (tag, body) => Buffer.concat([Buffer.from([tag]), derLen(body.length), body]);
    const derSeq = (...parts) => derTag(0x30, Buffer.concat(parts));
    const derSet = (...parts) => derTag(0x31, Buffer.concat(parts));
    const derInt = (buf) => {
      let b = Buffer.isBuffer(buf) ? buf : Buffer.from([buf]);
      while (b.length > 1 && b[0] === 0 && (b[1] & 0x80) === 0) b = b.subarray(1);
      if (b[0] & 0x80) b = Buffer.concat([Buffer.from([0]), b]);
      return derTag(0x02, b);
    };
    const derBitStr = (buf) => derTag(0x03, Buffer.concat([Buffer.from([0]), buf]));
    const derOid = (nums) => {
      const out = [nums[0] * 40 + nums[1]];
      for (let i = 2; i < nums.length; i++) {
        let v = nums[i];
        const enc = [v & 0x7f];
        v >>= 7;
        while (v > 0) { enc.unshift((v & 0x7f) | 0x80); v >>= 7; }
        out.push(...enc);
      }
      return derTag(0x06, Buffer.from(out));
    };
    const derNull = () => Buffer.from([0x05, 0x00]);
    const derUtf8 = (s) => derTag(0x0c, Buffer.from(s, 'utf8'));
    const derUtc = (d) => {
      const p = (n) => String(n).padStart(2, '0');
      const s = `${String(d.getUTCFullYear()).slice(-2)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
      return derTag(0x17, Buffer.from(s, 'ascii'));
    };

    const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const spki = publicKey.export({ type: 'spki', format: 'der' });
    const algSha256Rsa = derSeq(derOid([1, 2, 840, 113549, 1, 1, 11]), derNull());
    const name = derSeq(derSet(derSeq(derOid([2, 5, 4, 3]), derUtf8('127.0.0.1'))));
    const now = new Date(Date.now() - 60000);
    const later = new Date(Date.now() + 86400000 * 30);
    const tbs = derSeq(
      derTag(0xa0, derInt(2)),
      derInt(crypto.randomBytes(8)),
      algSha256Rsa,
      name,
      derSeq(derUtc(now), derUtc(later)),
      name,
      spki
    );
    const sig = crypto.sign('sha256', tbs, privateKey);
    const certDer = derSeq(tbs, algSha256Rsa, derBitStr(sig));
    const b64 = certDer.toString('base64').match(/.{1,64}/g).join('\n');
    return {
      key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
      cert: `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n`
    };
  }

  const reqJson = (port, reqPath, { method = 'POST', body = '{}', headers = {}, abortAfterMs = 0 } = {}) => new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: reqPath,
      method,
      agent: false,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), ...headers }
    }, (res) => {
      let data = '';
      res.on('data', c => { data += c.toString('utf8'); });
      res.on('end', () => resolve({ status: res.statusCode, body: data }));
    });
    req.on('error', (err) => {
      if (abortAfterMs > 0) resolve({ aborted: true, error: err.message });
      else reject(err);
    });
    if (abortAfterMs > 0) {
      setTimeout(() => { try { req.destroy(); } catch { } }, abortAfterMs);
    }
    req.end(body);
  });

  const prevTestMode = process.env.AG_METER_TEST_MODE;
  process.env.AG_METER_TEST_MODE = '1';

  // 1) Self-signed HTTPS upstream -> pre-enable probe must reject with cert_untrusted and never touch LS URL
  const { key, cert } = createSelfSignedCertPair();
  const selfSignedSrv = https.createServer({ key, cert }, (_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ models: {} }));
  });
  await new Promise(r => selfSignedSrv.listen(0, '127.0.0.1', r));
  const selfSignedPort = selfSignedSrv.address().port;

  // 2) Closed port -> pre-enable probe rejects with connect_failed
  const tmpClosed = net.createServer();
  await new Promise(r => tmpClosed.listen(0, '127.0.0.1', r));
  const closedPort = tmpClosed.address().port;
  await new Promise(r => tmpClosed.close(r));

  // 3) Configurable HTTP mock upstream (normal / 401 / slow-timeout / 502)
  let mockMode = 'ok';
  const pendingTimers = new Set();
  const pendingSockets = new Set();
  const mockUpstream = http.createServer((req, res) => {
    if (res.socket) pendingSockets.add(res.socket);
    req.resume();
    if (mockMode === '401') {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'unauthorized' }));
      return;
    }
    if (mockMode === '502') {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'bad_gateway' }));
      return;
    }
    if (mockMode === 'timeout') {
      const t = setTimeout(() => {
        pendingTimers.delete(t);
        try { res.writeHead(200); res.end('{}'); } catch { }
      }, 3000);
      t.unref();
      pendingTimers.add(t);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      models: { m1: { maxTokens: 1048576, maxOutputTokens: 65536 } }
    }));
  });
  await new Promise(r => mockUpstream.listen(0, '127.0.0.1', r));
  const mockPort = mockUpstream.address().port;

  let proxyA = null;
  let proxyB = null;
  let proxyC = null;
  try {
    // A: self-signed cert blocked before enable
    const callsA = [];
    proxyA = createCloudCodeContextProxy({
      upstreamUrl: `https://127.0.0.1:${selfSignedPort}`,
      allowLoopbackUpstreamForTest: true,
      probeTimeoutMs: 1500,
      setCloudCodeUrlFn: async (u) => { callsA.push(u); return { ok: true }; }
    });
    const resCert = await proxyA.applyConfig({ enabled: true, overrides: { '*': 512000 }, syncLs: true });
    assert.equal(resCert.ok, false);
    assert.equal(resCert.errorCode, 'cert_untrusted');
    assert.equal(callsA.length, 0, 'failed cert probe must not overwrite LS CloudCode URL');
    assert.equal(proxyA.getStatus().enabled, false);
    assert.equal(proxyA.getStatus().running, false);

    // B: connection refused blocked before enable
    const callsB = [];
    proxyB = createCloudCodeContextProxy({
      upstreamUrl: `http://127.0.0.1:${closedPort}`,
      allowLoopbackUpstreamForTest: true,
      probeTimeoutMs: 1500,
      setCloudCodeUrlFn: async (u) => { callsB.push(u); return { ok: true }; }
    });
    const resRefused = await proxyB.applyConfig({ enabled: true, overrides: { '*': 512000 }, syncLs: true });
    assert.equal(resRefused.ok, false);
    assert.equal(resRefused.errorCode, 'connect_failed');
    assert.equal(callsB.length, 0);

    // C: pre-enable probe passes on 401/200, runtime handles normal, 401 passthrough, abort grace, single-timeout grace, then 502 auto-fallback
    const callsC = [];
    const autoDisabledEvents = [];
    const mockUpstreamUrl = `http://127.0.0.1:${mockPort}`;
    proxyC = createCloudCodeContextProxy({
      upstreamUrl: mockUpstreamUrl,
      allowLoopbackUpstreamForTest: true,
      probeTimeoutMs: 1500,
      requestTimeoutMs: 250,
      setCloudCodeUrlFn: async (u) => { callsC.push(u); return { ok: true }; },
      onAutoDisable: (info) => { autoDisabledEvents.push(info); }
    });

    // Probe rejects when upstream is 502 before enable
    mockMode = '502';
    const resPre502 = await proxyC.applyConfig({ enabled: true, overrides: { '*': 512000 }, syncLs: true });
    assert.equal(resPre502.ok, false);
    assert.equal(resPre502.errorCode, 'upstream_http_error');
    assert.equal(resPre502.httpStatus, 502);
    assert.equal(callsC.length, 0);

    // Probe accepts 401 (upstream reachable, auth required) and enables proxy
    mockMode = '401';
    const resEnable = await proxyC.applyConfig({ enabled: true, overrides: { '*': 512000 }, syncLs: true });
    assert.equal(resEnable.ok, true);
    assert.equal(callsC.length, 1);
    assert.match(callsC[0], /^http:\/\/127\.0\.0\.1:\d+$/);
    const localPort = resEnable.port;

    // Runtime 401 passes through intact without disabling proxy or leaking auth header
    const r401 = await reqJson(localPort, '/v1internal:fetchAvailableModels', {
      headers: { Authorization: 'Bearer secret-token-xyz' }
    });
    assert.equal(r401.status, 401);
    assert.equal(proxyC.getStatus().enabled, true);
    assert.equal(autoDisabledEvents.length, 0);

    // Runtime normal 200 rewrites context limit
    mockMode = 'ok';
    const rOk = await reqJson(localPort, '/v1internal:fetchAvailableModels');
    assert.equal(rOk.status, 200);
    assert.equal(
      JSON.parse(JSON.parse(rOk.body).models.m1.modelExperiments.experiments.CASCADE_USE_EXPERIMENT_CHECKPOINTER.stringValue).max_token_limit,
      '512000'
    );

    // Client-aborted request does NOT disable proxy
    mockMode = 'timeout';
    await reqJson(localPort, '/v1internal:fetchAvailableModels', { abortAfterMs: 40 });
    await new Promise(r => setTimeout(r, 60));
    assert.equal(proxyC.getStatus().enabled, true);

    // Single ordinary timeout does NOT disable proxy
    const rTimeout1 = await reqJson(localPort, '/v1internal:fetchAvailableModels');
    assert.equal(rTimeout1.status, 504);
    await new Promise(r => setTimeout(r, 60));
    assert.equal(proxyC.getStatus().enabled, true, 'single ordinary timeout must not disable proxy');
    assert.equal(proxyC.getStatus().lastErrorCode, 'timeout');
    assert.equal(autoDisabledEvents.length, 0);

    // One 200 resets transient failure count, so a single 502/503 does NOT disable proxy
    mockMode = 'ok';
    const rReset = await reqJson(localPort, '/v1internal:fetchAvailableModels');
    assert.equal(rReset.status, 200);
    assert.equal(proxyC.getStatus().lastErrorCode, null);

    mockMode = '502';
    const r502First = await reqJson(localPort, '/v1internal:fetchAvailableModels', {
      headers: { Authorization: 'Bearer secret-token-xyz' }
    });
    assert.equal(r502First.status, 502);
    await new Promise(r => setTimeout(r, 60));
    assert.equal(proxyC.getStatus().enabled, true, 'single 502 must not disable proxy');
    assert.equal(autoDisabledEvents.length, 0);

    // Intermediate success clears consecutive failure counter
    mockMode = 'ok';
    const rReset2 = await reqJson(localPort, '/v1internal:fetchAvailableModels');
    assert.equal(rReset2.status, 200);

    mockMode = '502';
    const r502Again1 = await reqJson(localPort, '/v1internal:fetchAvailableModels');
    assert.equal(r502Again1.status, 502);
    await new Promise(r => setTimeout(r, 40));
    assert.equal(proxyC.getStatus().enabled, true, 'first 502 after success must not disable proxy');

    // Second consecutive 5xx within 60s triggers auto-fallback: restores original upstreamUrl, stops proxy, fires onAutoDisable, never leaks token
    const r502Second = await reqJson(localPort, '/v1internal:fetchAvailableModels', {
      headers: { Authorization: 'Bearer secret-token-xyz' }
    });
    assert.equal(r502Second.status, 502);
    await new Promise(r => setTimeout(r, 120));
    const stAfter = proxyC.getStatus();
    assert.equal(stAfter.enabled, false);
    assert.equal(stAfter.running, false);
    assert.equal(stAfter.autoDisabled, true);
    assert.equal(stAfter.lastErrorCode, 'upstream_http_error');
    assert.equal(stAfter.lastErrorHttpStatus, 502);
    assert.equal(callsC[callsC.length - 1], mockUpstreamUrl, 'auto-fallback must restore original upstreamUrl');
    assert.equal(autoDisabledEvents.length, 1);
    assert.ok(!JSON.stringify(stAfter).includes('secret-token-xyz'), 'status must never leak bearer tokens');
  } finally {
    for (const t of pendingTimers) clearTimeout(t);
    for (const s of pendingSockets) { try { s.destroy(); } catch { } }
    if (proxyA) await proxyA.stop({ restoreUpstream: false });
    if (proxyB) await proxyB.stop({ restoreUpstream: false });
    if (proxyC) await proxyC.stop({ restoreUpstream: false });
    try { selfSignedSrv.closeAllConnections?.(); } catch { }
    try { mockUpstream.closeAllConnections?.(); } catch { }
    await Promise.all([
      new Promise(r => selfSignedSrv.close(r)),
      new Promise(r => mockUpstream.close(r))
    ]);
    if (prevTestMode !== undefined) process.env.AG_METER_TEST_MODE = prevTestMode; else delete process.env.AG_METER_TEST_MODE;
  }
});

test('cloudcode-proxy: failed re-save restores upstream, fallback restore retries & keeps passthrough on persistent failure, runtime cert/connect rules, and boot restore preserves saved switch', async () => {
  const https = require('https');
  const crypto = require('crypto');
  const net = require('net');
  const { createLiveRequestHandler } = require('../lib/live-host');

  const reqJson = (port, reqPath, { method = 'POST', body = '{}' } = {}) => new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: reqPath,
      method,
      agent: false,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }
    }, (res) => {
      let data = '';
      res.on('data', c => { data += c.toString('utf8'); });
      res.on('end', () => resolve({ status: res.statusCode, body: data }));
    });
    req.on('error', reject);
    req.end(body);
  });

  const prevTestMode = process.env.AG_METER_TEST_MODE;
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  const prevAgDir = process.env.AG_DIR;
  process.env.AG_METER_TEST_MODE = '1';
  const tmpState = makeTmpDir('ag-cc-supp2-');
  process.env.AG_METER_STATE_DIR = tmpState;
  process.env.AG_DIR = tmpState;

  let mode = 'ok';
  const upstream = http.createServer((req, res) => {
    req.resume();
    if (mode === '503') {
      res.writeHead(503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'service_unavailable' }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ models: { m1: { experimentConfig: { maxTokens: 200000, checkpointThresholdTokens: 180000 } } } }));
  });
  await new Promise(r => upstream.listen(0, '127.0.0.1', r));
  const upPort = upstream.address().port;
  const upUrl = `http://127.0.0.1:${upPort}`;

  const closedTmp = net.createServer();
  await new Promise(r => closedTmp.listen(0, '127.0.0.1', r));
  const closedPort = closedTmp.address().port;
  await new Promise(r => closedTmp.close(r));

  let proxy1 = null;
  let proxy2 = null;
  let proxy3 = null;
  let proxy4 = null;
  let proxy5 = null;
  let sidecarRt = null;
  try {
    // 1. Active proxy re-save fails with 503 -> must restore client to original upstream and stop local proxy
    const calls1 = [];
    proxy1 = createCloudCodeContextProxy({
      upstreamUrl: upUrl,
      allowLoopbackUpstreamForTest: true,
      probeTimeoutMs: 1500,
      restoreRetryAttempts: 2,
      restoreRetryDelayMs: 10,
      setCloudCodeUrlFn: async (u) => { calls1.push(u); return { ok: true }; }
    });
    const rOn = await proxy1.applyConfig({ enabled: true, overrides: { '*': 512000 }, syncLs: true });
    assert.equal(rOn.ok, true);
    assert.equal(calls1.length, 1);
    assert.match(calls1[0], /^http:\/\/127\.0\.0\.1:\d+$/);

    mode = '503';
    const rResaveFail = await proxy1.applyConfig({ enabled: true, overrides: { '*': 640000 }, syncLs: true });
    assert.equal(rResaveFail.ok, false);
    assert.equal(rResaveFail.errorCode, 'upstream_http_error');
    assert.equal(rResaveFail.httpStatus, 503);
    assert.equal(proxy1.getStatus().enabled, false);
    assert.equal(proxy1.getStatus().running, false, 'local proxy must stop once upstream URL is restored');
    assert.equal(calls1[calls1.length - 1], upUrl, 'failed re-save on active proxy must restore client URL to upstream');

    // 2. triggerAutoFallback retries restore when first attempt fails, then stops proxy on retry success
    mode = 'ok';
    let restoreAttempts2 = 0;
    const calls2 = [];
    proxy2 = createCloudCodeContextProxy({
      upstreamUrl: upUrl,
      allowLoopbackUpstreamForTest: true,
      probeTimeoutMs: 1500,
      restoreRetryAttempts: 3,
      restoreRetryDelayMs: 15,
      setCloudCodeUrlFn: async (u) => {
        if (u === upUrl) {
          restoreAttempts2 += 1;
          if (restoreAttempts2 === 1) throw new Error('transient_ls_busy');
        }
        calls2.push(u);
        return { ok: true };
      }
    });
    const on2 = await proxy2.applyConfig({ enabled: true, overrides: { '*': 512000 }, syncLs: true });
    assert.equal(on2.ok, true);
    mode = '503';
    await reqJson(on2.port, '/v1internal:fetchAvailableModels');
    await reqJson(on2.port, '/v1internal:fetchAvailableModels');
    await new Promise(r => setTimeout(r, 150));
    assert.equal(restoreAttempts2, 2, 'fallback must retry SetCloudCodeURL after transient failure');
    assert.equal(calls2[calls2.length - 1], upUrl);
    assert.equal(proxy2.getStatus().running, false);
    assert.equal(proxy2.getStatus().restoreFailed, false);

    // 3. triggerAutoFallback keeps local proxy alive in passthrough mode if all restore retries fail
    mode = 'ok';
    let restoreAttempts3 = 0;
    const calls3 = [];
    proxy3 = createCloudCodeContextProxy({
      upstreamUrl: upUrl,
      allowLoopbackUpstreamForTest: true,
      probeTimeoutMs: 1500,
      restoreRetryAttempts: 2,
      restoreRetryDelayMs: 15,
      setCloudCodeUrlFn: async (u) => {
        if (u === upUrl) {
          restoreAttempts3 += 1;
          throw new Error('ls_disconnected');
        }
        calls3.push(u);
        return { ok: true };
      }
    });
    const on3 = await proxy3.applyConfig({ enabled: true, overrides: { '*': 512000 }, syncLs: true });
    assert.equal(on3.ok, true);
    mode = '503';
    await reqJson(on3.port, '/v1internal:fetchAvailableModels');
    await reqJson(on3.port, '/v1internal:fetchAvailableModels');
    await new Promise(r => setTimeout(r, 150));
    const st3 = proxy3.getStatus();
    assert.equal(restoreAttempts3, 2);
    assert.equal(calls3[calls3.length - 1], on3.localUrl, 'client still points at local proxy because restore failed');
    assert.equal(st3.enabled, false, 'rewriting is disabled');
    assert.equal(st3.running, true, 'local proxy must stay alive to keep forwarding');
    assert.equal(st3.restoreFailed, true);
    assert.match(st3.lastRestoreError || '', /ls_disconnected/);
    // Verify requests still pass through without rewriting once upstream recovers
    mode = 'ok';
    const pass3 = await reqJson(on3.port, '/v1internal:fetchAvailableModels');
    assert.equal(pass3.status, 200);
    assert.equal(JSON.parse(pass3.body).models.m1.experimentConfig.maxTokens, 200000, 'passthrough must not rewrite');
    await proxy3.stop({ restoreUpstream: false });

    // 4. Runtime connect_failed requires 2 consecutive failures within 60s; never overwrites saved switch via live-host
    savePluginSettings({ cloudCodeContextProxyEnabled: true, cloudCodeContextOverrides: { '*': 512000 } }, { stateDir: tmpState });
    const calls4 = [];
    proxy4 = createCloudCodeContextProxy({
      upstreamUrl: `http://127.0.0.1:${closedPort}`,
      allowLoopbackUpstreamForTest: true,
      probeTimeoutMs: 1000,
      restoreRetryAttempts: 1,
      restoreRetryDelayMs: 10,
      setCloudCodeUrlFn: async (u) => { calls4.push(u); return { ok: true }; }
    });
    const on4 = await proxy4.applyConfig({ enabled: true, overrides: { '*': 512000 }, syncLs: true, skipProbe: true });
    assert.equal(on4.ok, true);
    const cf1 = await reqJson(on4.port, '/v1internal:fetchAvailableModels');
    assert.equal(cf1.status, 502);
    await new Promise(r => setTimeout(r, 60));
    assert.equal(proxy4.getStatus().enabled, true, 'single connect_failed must not disable proxy');
    const cf2 = await reqJson(on4.port, '/v1internal:fetchAvailableModels');
    assert.equal(cf2.status, 502);
    await new Promise(r => setTimeout(r, 120));
    assert.equal(proxy4.getStatus().enabled, false);
    assert.equal(proxy4.getStatus().autoDisabled, true);
    assert.equal(calls4[calls4.length - 1], `http://127.0.0.1:${closedPort}`);
    assert.equal(getPluginSettings({ stateDir: tmpState }).cloudCodeContextProxyEnabled, true, 'runtime auto-disable must NOT turn off saved switch');

    // 4b. Runtime cert_untrusted disables IMMEDIATELY on first failure (does not wait for 2nd failure)
    const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const spki = publicKey.export({ type: 'spki', format: 'der' });
    const derLen = (n) => n < 0x80 ? Buffer.from([n]) : (() => { const b = []; let v = n; while (v > 0) { b.unshift(v & 0xff); v >>= 8; } return Buffer.from([0x80 | b.length, ...b]); })();
    const derTag = (tag, body) => Buffer.concat([Buffer.from([tag]), derLen(body.length), body]);
    const derSeq = (...p) => derTag(0x30, Buffer.concat(p));
    const derSet = (...p) => derTag(0x31, Buffer.concat(p));
    const derInt = (buf) => { let b = Buffer.isBuffer(buf) ? buf : Buffer.from([buf]); while (b.length > 1 && b[0] === 0 && (b[1] & 0x80) === 0) b = b.subarray(1); if (b[0] & 0x80) b = Buffer.concat([Buffer.from([0]), b]); return derTag(0x02, b); };
    const derOid = (nums) => { const out = [nums[0] * 40 + nums[1]]; for (let i = 2; i < nums.length; i++) { let v = nums[i]; const e = [v & 0x7f]; v >>= 7; while (v > 0) { e.unshift((v & 0x7f) | 0x80); v >>= 7; } out.push(...e); } return derTag(0x06, Buffer.from(out)); };
    const derUtc = (d) => { const p = (n) => String(n).padStart(2, '0'); return derTag(0x17, Buffer.from(`${String(d.getUTCFullYear()).slice(-2)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`, 'ascii')); };
    const alg = derSeq(derOid([1, 2, 840, 113549, 1, 1, 11]), Buffer.from([0x05, 0x00]));
    const cn = derSeq(derSet(derSeq(derOid([2, 5, 4, 3]), derTag(0x0c, Buffer.from('127.0.0.1', 'utf8')))));
    const tbs = derSeq(derTag(0xa0, derInt(2)), derInt(crypto.randomBytes(8)), alg, cn, derSeq(derUtc(new Date(Date.now() - 60000)), derUtc(new Date(Date.now() + 86400000))), cn, spki);
    const certDer = derSeq(tbs, alg, derTag(0x03, Buffer.concat([Buffer.from([0]), crypto.sign('sha256', tbs, privateKey)])));
    const certPem = `-----BEGIN CERTIFICATE-----\n${certDer.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`;
    const badCertSrv = https.createServer({ key: privateKey.export({ type: 'pkcs8', format: 'pem' }), cert: certPem }, (_req, res) => {
      res.writeHead(200); res.end('{}');
    });
    await new Promise(r => badCertSrv.listen(0, '127.0.0.1', r));
    const badCertUrl = `https://127.0.0.1:${badCertSrv.address().port}`;
    const callsCert = [];
    const proxyCert = createCloudCodeContextProxy({
      upstreamUrl: badCertUrl,
      allowLoopbackUpstreamForTest: true,
      restoreRetryAttempts: 1,
      restoreRetryDelayMs: 10,
      setCloudCodeUrlFn: async (u) => { callsCert.push(u); return { ok: true }; }
    });
    try {
      const onCert = await proxyCert.applyConfig({ enabled: true, overrides: { '*': 512000 }, syncLs: true, skipProbe: true });
      assert.equal(onCert.ok, true);
      const rCertOnce = await reqJson(onCert.port, '/v1internal:fetchAvailableModels');
      assert.equal(rCertOnce.status, 502);
      await new Promise(r => setTimeout(r, 120));
      assert.equal(proxyCert.getStatus().enabled, false, 'cert_untrusted must auto-disable immediately on 1st failure');
      assert.equal(proxyCert.getStatus().autoDisabled, true);
      assert.equal(proxyCert.getStatus().lastErrorCode, 'cert_untrusted');
      assert.equal(callsCert[callsCert.length - 1], badCertUrl);
    } finally {
      await proxyCert.stop({ restoreUpstream: false });
      try { badCertSrv.closeAllConnections?.(); } catch { }
      await new Promise(r => badCertSrv.close(r));
    }

    // 5. Sidecar boot restore: non-blocking, finite background retries on connect_failed, never turns off saved switch, never touches client URL
    savePluginSettings({ cloudCodeContextProxyEnabled: true, cloudCodeContextOverrides: { '*': 512000 } }, { stateDir: tmpState });
    const calls5 = [];
    let probeCount5 = 0;
    proxy5 = createCloudCodeContextProxy({
      upstreamUrl: `http://127.0.0.1:${closedPort}`,
      allowLoopbackUpstreamForTest: true,
      probeTimeoutMs: 600,
      setCloudCodeUrlFn: async (u) => { calls5.push(u); return { ok: true }; }
    });
    const origApply = proxy5.applyConfig;
    const bootTask = proxy5.startBootRestore({
      overrides: { '*': 512000 },
      syncLs: true,
      retryDelaysMs: [20, 30]
    });
    const bootRes = await bootTask.promise;
    assert.equal(bootRes.ok, false);
    assert.equal(calls5.length, 0, 'failed boot restore must never alter client CloudCode URL');
    assert.equal(proxy5.getStatus().bootRetryAttempt, 3, 'initial attempt + 2 finite retries = 3 total attempts');
    assert.equal(proxy5.getStatus().bootRetryPending, false);
    assert.equal(proxy5.getStatus().autoDisabled, true);
    assert.equal(getPluginSettings({ stateDir: tmpState }).cloudCodeContextProxyEnabled, true, 'failed boot restore must keep saved switch enabled');

    // Boot via bootNativeSidecarRuntime must not block startup and must preserve saved switch
    const mod = await import(pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'main.mjs')).href);
    const t0 = Date.now();
    sidecarRt = await mod.bootNativeSidecarRuntime({
      forceStandalone: true,
      standalonePort: 0,
      skipAutoLauncherSync: true,
      enableBootRestoreForTest: true,
      cloudCodeBootRetryDelaysMs: [25, 25],
      cloudCodeProxy: proxy5
    });
    const bootElapsed = Date.now() - t0;
    assert.ok(bootElapsed < 1500, `sidecar boot should not block on background retries (took ${bootElapsed}ms)`);
    await sidecarRt.bootRestorePromise;
    assert.equal(getPluginSettings({ stateDir: tmpState }).cloudCodeContextProxyEnabled, true, 'sidecar boot failure must keep saved switch enabled');

    // Explicit user save failing or user disabling MUST update saved switch
    const saveFail = await sidecarRt.dispatchPanelApi('/api/invoke', {
      route: '/cloudcode-context-save',
      body: { enabled: true, overrides: { '*': 512000 } }
    });
    assert.equal(saveFail.ok, false);
    assert.equal(saveFail.savedEnabled, false);
    assert.equal(getPluginSettings({ stateDir: tmpState }).cloudCodeContextProxyEnabled, false, 'explicit user save failure must update saved switch to false');

    // 6. Verify 20-language keys exist for paused / user-off / retrying / restore-failed states
    const scI18n = JSON.parse(fs.readFileSync(path.join(ROOT, 'sidecars', 'panel', 'sidecar-i18n.json'), 'utf8'));
    const requiredKeys = [
      'sidecar.ctxProxyPaused',
      'sidecar.ctxProxyUserOff',
      'sidecar.ctxProxyTempPaused',
      'sidecar.ctxProxyBootRetrying',
      'sidecar.ctxProxyRestoreFailed'
    ];
    assert.equal(Object.keys(scI18n).length, 21);
    for (const [lang, dict] of Object.entries(scI18n)) {
      for (const k of requiredKeys) {
        assert.ok(typeof dict[k] === 'string' && dict[k].trim().length > 0, `sidecar-i18n missing ${k} in ${lang}`);
      }
      assert.notEqual(dict['sidecar.ctxProxyUserOff'], dict['sidecar.ctxProxyTempPaused'], `${lang} must distinguish user off vs temp paused`);
    }
    void origApply;
    void probeCount5;
    void createLiveRequestHandler;
    void https;
    void crypto;
  } finally {
    if (sidecarRt) await sidecarRt.shutdown({ disposeWindows: false });
    if (proxy1) await proxy1.stop({ restoreUpstream: false });
    if (proxy2) await proxy2.stop({ restoreUpstream: false });
    if (proxy3) await proxy3.stop({ restoreUpstream: false });
    if (proxy4) await proxy4.stop({ restoreUpstream: false });
    if (proxy5) await proxy5.stop({ restoreUpstream: false });
    try { upstream.closeAllConnections?.(); } catch { }
    await new Promise(r => upstream.close(r));
    if (prevTestMode === undefined) delete process.env.AG_METER_TEST_MODE; else process.env.AG_METER_TEST_MODE = prevTestMode;
    if (prevStateDir === undefined) delete process.env.AG_METER_STATE_DIR; else process.env.AG_METER_STATE_DIR = prevStateDir;
    if (prevAgDir === undefined) delete process.env.AG_DIR; else process.env.AG_DIR = prevAgDir;
    fs.rmSync(tmpState, { recursive: true, force: true });
  }
});

test('cloudcode-proxy: 启动恢复等待与 RPC 飞行期间取消（用户关闭、保存新上限含旧检测成败、退出）', async () => {
  let reqIndex = 0;
  let mode = 'delay_ok';
  const upstream = http.createServer((req, res) => {
    const idx = ++reqIndex;
    const finish = (status) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ models: { 'm-1': { maxTokens: 100000 } } }));
    };
    if (mode === 'delay_ok') {
      setTimeout(() => finish(200), 600);
    } else if (mode === 'first_slow_ok_rest_fast_ok') {
      if (idx === 1) setTimeout(() => finish(200), 600);
      else finish(200);
    } else if (mode === 'first_slow_500_rest_fast_ok') {
      if (idx === 1) setTimeout(() => finish(500), 600);
      else finish(200);
    } else {
      finish(200);
    }
  });
  await new Promise(r => upstream.listen(0, '127.0.0.1', r));
  const upstreamUrl = `http://127.0.0.1:${upstream.address().port}`;
  const proxies = [];
  try {
    // 1A: 等待上游期间用户关闭
    reqIndex = 0;
    mode = 'delay_ok';
    const calls1A = [];
    const p1A = createCloudCodeContextProxy({
      upstreamUrl,
      allowLoopbackUpstreamForTest: true,
      probeTimeoutMs: 2500,
      setCloudCodeUrlFn: async (u) => { calls1A.push(u); return { ok: true }; }
    });
    proxies.push(p1A);
    const t1A = p1A.startBootRestore({ overrides: { '*': 512000 }, syncLs: true, retryDelaysMs: [20, 20] });
    await new Promise(r => setTimeout(r, 80));
    const userOffRes = await p1A.applyConfig({ enabled: false, syncLs: true });
    assert.equal(userOffRes.enabled, false);
    const boot1A = await t1A.promise;
    assert.equal(boot1A.cancelled, true, '1A: 启动恢复被用户关闭后应返回 cancelled');
    assert.equal(p1A.getStatus().enabled, false, '1A: 最终 enabled 必须保持 false');
    assert.equal(p1A.getStatus().running, false, '1A: 本地代理不得保持运行');
    assert.equal(calls1A[calls1A.length - 1], upstreamUrl, '1A: 最后一次 SetCloudCodeURL 必须是原上游地址');
    assert.equal(calls1A.some(u => u.startsWith('http://127.0.0.1:') && u !== upstreamUrl), false, '1A: 已取消的启动恢复不得调用 SetCloudCodeURL 指向本地代理');

    // 1B: 等待上游期间用户保存新上限，且旧检测随后成功
    reqIndex = 0;
    mode = 'first_slow_ok_rest_fast_ok';
    const calls1B = [];
    const p1B = createCloudCodeContextProxy({
      upstreamUrl,
      allowLoopbackUpstreamForTest: true,
      probeTimeoutMs: 2500,
      setCloudCodeUrlFn: async (u) => { calls1B.push(u); return { ok: true }; }
    });
    proxies.push(p1B);
    const t1B = p1B.startBootRestore({ overrides: { '*': 512000 }, syncLs: true, retryDelaysMs: [20, 20] });
    await new Promise(r => setTimeout(r, 80));
    const save1B = await p1B.applyConfig({ enabled: true, overrides: { '*': 777000 }, syncLs: true });
    assert.equal(save1B.ok, true);
    const boot1B = await t1B.promise;
    assert.equal(boot1B.cancelled, true, '1B: 启动恢复被新保存覆盖后应返回 cancelled');
    assert.equal(p1B.getStatus().enabled, true, '1B: 最终 enabled 必须保持 true');
    assert.equal(p1B.getStatus().overrides['*'], 777000, '1B: 旧启动恢复不得覆写用户新上限');
    assert.equal(calls1B.length, 1, '1B: 旧启动恢复不得补发 SetCloudCodeURL');
    assert.equal(calls1B[calls1B.length - 1], p1B.getStatus().localUrl, '1B: 最后地址必须为当前本地代理地址');

    // 1C: 等待上游期间用户保存新上限，且旧检测随后失败 (HTTP 500)
    reqIndex = 0;
    mode = 'first_slow_500_rest_fast_ok';
    const calls1C = [];
    const p1C = createCloudCodeContextProxy({
      upstreamUrl,
      allowLoopbackUpstreamForTest: true,
      probeTimeoutMs: 2500,
      setCloudCodeUrlFn: async (u) => { calls1C.push(u); return { ok: true }; }
    });
    proxies.push(p1C);
    const t1C = p1C.startBootRestore({ overrides: { '*': 512000 }, syncLs: true, retryDelaysMs: [20, 20] });
    await new Promise(r => setTimeout(r, 80));
    const save1C = await p1C.applyConfig({ enabled: true, overrides: { '*': 888000 }, syncLs: true });
    assert.equal(save1C.ok, true);
    const boot1C = await t1C.promise;
    assert.equal(boot1C.cancelled, true, '1C: 旧检测失败返回后发现已取消应返回 cancelled');
    assert.equal(p1C.getStatus().enabled, true, '1C: 旧检测失败不得关闭用户新保存的代理');
    assert.equal(p1C.getStatus().autoDisabled, false, '1C: 旧检测失败不得污染 autoDisabled');
    assert.equal(p1C.getStatus().lastError, null, '1C: 旧检测失败不得污染 lastError');
    assert.equal(p1C.getStatus().overrides['*'], 888000, '1C: 新上限必须保留');
    assert.equal(calls1C[calls1C.length - 1], p1C.getStatus().localUrl, '1C: 最后地址必须保持当前本地代理');

    // 1D: 等待上游期间退出 (stop)
    reqIndex = 0;
    mode = 'delay_ok';
    const calls1D = [];
    const p1D = createCloudCodeContextProxy({
      upstreamUrl,
      allowLoopbackUpstreamForTest: true,
      probeTimeoutMs: 2500,
      setCloudCodeUrlFn: async (u) => { calls1D.push(u); return { ok: true }; }
    });
    proxies.push(p1D);
    const t1D = p1D.startBootRestore({ overrides: { '*': 512000 }, syncLs: true, retryDelaysMs: [20, 20] });
    await new Promise(r => setTimeout(r, 80));
    await p1D.stop({ restoreUpstream: true });
    const boot1D = await t1D.promise;
    assert.equal(boot1D.cancelled, true, '1D: 退出后启动恢复应返回 cancelled');
    assert.equal(p1D.getStatus().enabled, false, '1D: 退出后 enabled 必须保持 false');
    assert.equal(p1D.getStatus().running, false, '1D: 退出后本地代理不得再起');
    assert.equal(calls1D.some(u => u !== upstreamUrl), false, '1D: 退出后不得指向本地代理');

    // 1E: SetCloudCodeURL 已经发出并在飞行中，期间用户点击关闭
    reqIndex = 0;
    mode = 'fast_ok';
    const calls1E = [];
    let releaseBootRpc = null;
    let bootRpcSent = null;
    const bootRpcSentPromise = new Promise(r => { bootRpcSent = r; });
    const p1E = createCloudCodeContextProxy({
      upstreamUrl,
      allowLoopbackUpstreamForTest: true,
      probeTimeoutMs: 2500,
      setCloudCodeUrlFn: async (u) => {
        calls1E.push(u);
        if (calls1E.length === 1 && u !== upstreamUrl) {
          bootRpcSent();
          await new Promise(r => { releaseBootRpc = r; });
        }
        return { ok: true };
      }
    });
    proxies.push(p1E);
    const t1E = p1E.startBootRestore({ overrides: { '*': 512000 }, syncLs: true, retryDelaysMs: [20, 20] });
    await bootRpcSentPromise;
    const off1E = await p1E.applyConfig({ enabled: false, syncLs: true });
    assert.equal(off1E.enabled, false);
    releaseBootRpc();
    const boot1E = await t1E.promise;
    assert.equal(boot1E.cancelled, true, '1E: RPC 返回后发现已取消应返回 cancelled');
    assert.equal(p1E.getStatus().enabled, false, '1E: 最终 enabled 必须保持 false');
    assert.equal(p1E.getStatus().running, false, '1E: 本地代理必须已关闭');
    assert.equal(calls1E[calls1E.length - 1], upstreamUrl, '1E: 最后一次 SetCloudCodeURL 必须收敛为用户最后操作的原上游地址');
  } finally {
    for (const p of proxies) {
      await p.stop({ restoreUpstream: false });
    }
    try { upstream.closeAllConnections?.(); } catch { }
    await new Promise(r => upstream.close(r));
  }
});

test('cloudcode-proxy: 启动恢复首次 SetCloudCodeURL 失败后应真正重试至成功，持续失败最多 3 次', async () => {
  const upstream = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ models: { 'm-1': { maxTokens: 100000 } } }));
  });
  await new Promise(r => upstream.listen(0, '127.0.0.1', r));
  const upstreamUrl = `http://127.0.0.1:${upstream.address().port}`;
  let pSuccess = null;
  let pAlwaysFail = null;
  try {
    // 2A: 首次 SetCloudCodeURL 失败，第 2 次成功
    const callsA = [];
    pSuccess = createCloudCodeContextProxy({
      upstreamUrl,
      allowLoopbackUpstreamForTest: true,
      probeTimeoutMs: 1500,
      setCloudCodeUrlFn: async (u) => {
        callsA.push(u);
        if (callsA.length === 1) throw new Error('Language Server RPC not ready yet');
        return { ok: true };
      }
    });
    const resA = await pSuccess.startBootRestore({
      overrides: { '*': 512000 },
      syncLs: true,
      retryDelaysMs: [20, 20]
    }).promise;
    assert.equal(resA.ok, true, '2A: 第 2 次尝试应当成功');
    assert.notEqual(resA.cancelled, true, '2A: 启动恢复内部失败清理不得取消自身重试');
    assert.equal(callsA.length, 2, '2A: 应实际调用 SetCloudCodeURL 2 次');
    assert.equal(pSuccess.getStatus().enabled, true);
    assert.equal(pSuccess.getStatus().running, true);
    assert.equal(pSuccess.getStatus().bootRetryAttempt, 2);
    assert.equal(pSuccess.getStatus().autoDisabled, false);
    assert.equal(callsA[callsA.length - 1], pSuccess.getStatus().localUrl);

    // 2B: SetCloudCodeURL 持续失败，最多尝试 3 次
    const callsB = [];
    pAlwaysFail = createCloudCodeContextProxy({
      upstreamUrl,
      allowLoopbackUpstreamForTest: true,
      probeTimeoutMs: 1500,
      setCloudCodeUrlFn: async (u) => {
        callsB.push(u);
        throw new Error('Language Server RPC permanently unavailable');
      }
    });
    const resB = await pAlwaysFail.startBootRestore({
      overrides: { '*': 512000 },
      syncLs: true,
      retryDelaysMs: [15, 15]
    }).promise;
    assert.equal(resB.ok, false, '2B: 持续失败应返回 ok=false');
    assert.notEqual(resB.cancelled, true, '2B: 持续失败不得被误标为 cancelled');
    assert.equal(callsB.length, 3, '2B: 最多重试至共 3 次');
    assert.equal(pAlwaysFail.getStatus().bootRetryAttempt, 3);
    assert.equal(pAlwaysFail.getStatus().bootRetryPending, false);
    assert.equal(pAlwaysFail.getStatus().enabled, false);
    assert.equal(pAlwaysFail.getStatus().running, false);
    assert.equal(pAlwaysFail.getStatus().autoDisabled, true);
  } finally {
    if (pSuccess) await pSuccess.stop({ restoreUpstream: false });
    if (pAlwaysFail) await pAlwaysFail.stop({ restoreUpstream: false });
    try { upstream.closeAllConnections?.(); } catch { }
    await new Promise(r => upstream.close(r));
  }
});

test('network settings page: refreshCloudCodeContextStatus uses callBackendWithPriority instead of non-existent liveHostPost', () => {
  const mainSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'main.js'), 'utf8');
  const fnStart = mainSrc.indexOf('async function refreshCloudCodeContextStatus()');
  assert.ok(fnStart >= 0, 'refreshCloudCodeContextStatus must exist in main.js');
  const fnSlice = mainSrc.slice(fnStart, fnStart + 800);
  assert.ok(!/\bliveHostPost\b/.test(fnSlice), 'refreshCloudCodeContextStatus must not call non-existent liveHostPost');
  assert.ok(fnSlice.includes('callBackendWithPriority'), 'refreshCloudCodeContextStatus must call callBackendWithPriority');
  assert.ok(fnSlice.includes("'/cloudcode-context-status'"), 'refreshCloudCodeContextStatus must query /cloudcode-context-status');
});

test('sidecar host liveness: exits only after consecutive misses on ANTIGRAVITY_LS_ADDRESS, survives transient/sleep, preserves standalone and foreign lease', async () => {
  const mod = await import(pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'main.mjs')).href);
  assert.equal(typeof mod.parseHostLsEndpoint, 'function', 'parseHostLsEndpoint must be exported');
  assert.equal(typeof mod.createHostLivenessWatcher, 'function', 'createHostLivenessWatcher must be exported');
  assert.equal(typeof mod.removeOwnSidecarLease, 'function', 'removeOwnSidecarLease must be exported');

  // 1. 解析 ANTIGRAVITY_LS_ADDRESS（兼容裸 host:port、http/https 与 IPv6，忽略 test.invalid）
  assert.deepEqual(mod.parseHostLsEndpoint('127.0.0.1:58251'), { host: '127.0.0.1', port: 58251 });
  assert.deepEqual(mod.parseHostLsEndpoint('https://127.0.0.1:61937/'), { host: '127.0.0.1', port: 61937 });
  assert.deepEqual(mod.parseHostLsEndpoint('[::1]:54321'), { host: '::1', port: 54321 });
  assert.equal(mod.parseHostLsEndpoint('test.invalid'), null);
  assert.equal(mod.parseHostLsEndpoint(''), null);

  // 2. 无 ANTIGRAVITY_LS_ADDRESS 的独立运行不启动自动退出
  let standaloneGone = 0;
  const standaloneWatcher = mod.createHostLivenessWatcher({
    lsAddress: '',
    onHostGone: () => { standaloneGone += 1; }
  });
  assert.equal(standaloneWatcher.active, false);
  assert.equal(standaloneGone, 0);

  // 3. 单次失败、睡眠唤醒时间跳变均不得误退出；连续达阈值才触发退出
  const results = [
    false, // 第 1 次失败
    true,  // 恢复 -> 清零
    false, // 失败 1
    false, // 失败 2
    false, // 睡眠唤醒后时间跳变 -> 重置后再记 1 次
    false, // 2
    false, // 3
    false  // 4 -> 触发退出
  ];
  let idx = 0;
  let fakeNow = 100000;
  let goneCount = 0;
  const watcher = mod.createHostLivenessWatcher({
    lsAddress: '127.0.0.1:58251',
    intervalMs: 4000,
    maxMisses: 4,
    now: () => fakeNow,
    probe: async () => results[idx++] ?? false,
    onHostGone: () => { goneCount += 1; }
  });
  try {
    assert.equal(watcher.active, true);
    await watcher.checkOnce(); // miss 1
    fakeNow += 4000;
    await watcher.checkOnce(); // ok -> reset
    fakeNow += 4000;
    await watcher.checkOnce(); // miss 1
    fakeNow += 4000;
    await watcher.checkOnce(); // miss 2
    assert.equal(goneCount, 0, '2 次短暂失败不得误退出');

    // 模拟电脑睡眠 5 分钟后唤醒：时钟大幅跳跃后不叠加休眠前的失败次数
    fakeNow += 300000;
    await watcher.checkOnce(); // sleep jump -> reset then miss 1
    fakeNow += 4000;
    await watcher.checkOnce(); // miss 2
    fakeNow += 4000;
    await watcher.checkOnce(); // miss 3
    assert.equal(goneCount, 0, '休眠恢复后未达连续阈值不得误退出');

    fakeNow += 4000;
    await watcher.checkOnce(); // miss 4 -> gone!
    assert.equal(goneCount, 1, '连续 4 次确认客户端已不在后应触发退出');
  } finally {
    watcher.stop();
  }

  // 4. 退出时只删自己写的 .sidecar-lease.json，不删其他进程或同 PID 不同 instanceId 写的租约
  const tmpState = makeTmpDir('ag-lease-owner-');
  try {
    const leasePath = path.join(tmpState, '.sidecar-lease.json');
    fs.writeFileSync(leasePath, JSON.stringify({ pid: process.pid + 99999, instanceId: 'other-inst' }), 'utf8');
    mod.removeOwnSidecarLease(leasePath, { pid: process.pid, instanceId: 'my-inst' });
    assert.equal(fs.existsSync(leasePath), true, '不得删除其他进程写的租约文件');

    fs.writeFileSync(leasePath, JSON.stringify({ pid: process.pid, instanceId: 'other-inst' }), 'utf8');
    mod.removeOwnSidecarLease(leasePath, { pid: process.pid, instanceId: 'my-inst' });
    assert.equal(fs.existsSync(leasePath), true, '不得删除不同实例 ID 写的租约文件');

    fs.writeFileSync(leasePath, JSON.stringify({ pid: process.pid, instanceId: 'my-inst' }), 'utf8');
    mod.removeOwnSidecarLease(leasePath, { pid: process.pid, instanceId: 'my-inst' });
    assert.equal(fs.existsSync(leasePath), false, '应当删除自己写的租约文件');
  } finally {
    fs.rmSync(tmpState, { recursive: true, force: true });
  }

  // 5. 端到端真实 TCP 探活：宿主服务存活时不退出，宿主关闭后连续多次探测失败自动 shutdown
  const net = require('net');
  const fakeLs = net.createServer((s) => s.end());
  await new Promise((r) => fakeLs.listen(0, '127.0.0.1', r));
  const fakeLsPort = fakeLs.address().port;
  let goneResolve;
  const gonePromise = new Promise((r) => { goneResolve = r; });
  let rt = null;
  try {
    rt = await mod.bootNativeSidecarRuntime({
      testMode: true,
      forceStandalone: true,
      standalonePort: 0,
      lsAddress: `127.0.0.1:${fakeLsPort}`,
      enableHostLivenessForTest: true,
      hostLivenessIntervalMs: 50,
      hostLivenessMaxMisses: 3,
      hostLivenessProbeTimeoutMs: 200,
      onHostGone: (info) => goneResolve(info)
    });
    // 宿主存活 220ms 期间不得退出
    const early = await Promise.race([
      gonePromise.then(() => 'gone'),
      new Promise((r) => setTimeout(() => r('alive'), 220))
    ]);
    assert.equal(early, 'alive', '宿主存活期间不得误退出');
    // 关闭宿主 TCP 监听，应在 2 秒内自动触发 onHostGone 并完成 shutdown
    await new Promise((r) => fakeLs.close(r));
    const goneInfo = await Promise.race([
      gonePromise,
      new Promise((_, rej) => setTimeout(() => rej(new Error('host liveness did not trigger shutdown in time')), 2500))
    ]);
    assert.equal(goneInfo.endpoint.port, fakeLsPort);
    assert.ok(goneInfo.misses >= 3);
  } finally {
    try { fakeLs.close(); } catch { }
    if (rt) await rt.shutdown({ disposeWindows: false });
  }
});

test('multi-sidecar reinjection coordination: single owner across 5+ cycles, failover once, multi-client isolation, and version upgrade without downgrade', async () => {
  const { reinjectMissingCdpPagesIfNeeded, filterOwnedCdpPages } = require('../lib/live-host');
  assert.equal(typeof filterOwnedCdpPages, 'function', 'filterOwnedCdpPages must be exported from live-host');

  const tmpState = makeTmpDir('ag-multi-sidecar-');
  try {
    // 创建可控的真实健康端点模拟器（模拟各后台进程的 live-host 服务）
    const ownerAlive = new Map();
    const probeOwnerHealth = async ({ port }) => Boolean(ownerAlive.get(Number(port)));

    // 模拟窗口 DOM 状态（按 webSocketDebuggerUrl 跟踪注入记录）
    const makeWindowWorld = (pages) => {
      const domByWs = new Map();
      const injectLog = [];
      for (const p of pages) {
        domByWs.set(p.webSocketDebuggerUrl, { mounted: false, version: '', port: 0, pid: 0, token: '', injectCount: 0 });
      }
      const createClient = async (wsUrl) => ({
        async evaluateValue(expr) {
          const st = domByWs.get(wsUrl);
          if (!st) return { mounted: false };
          // 兼容旧布尔探测与新对象探测
          if (expr.includes('return {') || expr.includes('mounted:')) {
            return st.mounted
              ? { mounted: true, version: st.version, port: st.port, pid: st.pid, token: st.token }
              : { mounted: false };
          }
          return Boolean(st.mounted && expr.includes(String(st.port)) && expr.includes(JSON.stringify(st.version)));
        },
        close() {}
      });
      const hotInject = async (opts) => {
        const targets = Array.isArray(opts.targetPages) && opts.targetPages.length > 0
          ? opts.targetPages
          : pages;
        for (const tp of targets) {
          const st = domByWs.get(tp.webSocketDebuggerUrl);
          if (!st) continue;
          st.mounted = true;
          st.version = String(opts.liveInfo?.version || '');
          st.port = Number(opts.liveInfo?.port || 0);
          st.pid = Number(opts.liveInfo?.pid || 0);
          st.token = String(opts.liveInfo?.token || '');
          st.injectCount += 1;
          injectLog.push({ pageId: tp.id, port: st.port, version: st.version });
        }
        return { ok: true, injectedCount: targets.length, failedCount: 0 };
      };
      return { domByWs, injectLog, createClient, hotInject };
    };

    // 场景 1: 两个同版本后台进程和一个窗口，运行 6 个检查周期（含首轮并发），总注入次数必须严格为 1
    {
      const page1 = { id: 'p1', url: 'https://127.0.0.1:50001/c/a', webSocketDebuggerUrl: 'ws://127.0.0.1:9222/page/1' };
      const cdpSnap = { cdpPortAlive: true, port: 9222, pages: [page1], origins: ['https://127.0.0.1:50001'] };
      const world = makeWindowWorld([page1]);
      ownerAlive.set(41001, true);
      ownerAlive.set(41002, true);
      const liveA = { port: 41001, pid: 1001, token: 'tokA', version: '1.0.15' };
      const liveB = { port: 41002, pid: 1002, token: 'tokB', version: '1.0.15' };
      const mapA = new Map();
      const mapB = new Map();
      const commonOpts = {
        stateDir: tmpState,
        _ignoreWatchLock: true,
        reverifyIntervalMs: 0,
        ownedLsAddress: '127.0.0.1:50001',
        _createCdpClient: world.createClient,
        _hotInject: world.hotInject,
        _probeOwnerHealth: probeOwnerHealth
      };

      // 第 1 周期两进程并发检查
      await Promise.all([
        reinjectMissingCdpPagesIfNeeded(cdpSnap, liveA, { ...commonOpts, verifiedPageMap: mapA }),
        reinjectMissingCdpPagesIfNeeded(cdpSnap, liveB, { ...commonOpts, verifiedPageMap: mapB })
      ]);
      // 再运行 5 个完整检查周期（总计 6 个周期）
      for (let cycle = 0; cycle < 5; cycle += 1) {
        await reinjectMissingCdpPagesIfNeeded(cdpSnap, liveA, { ...commonOpts, verifiedPageMap: mapA });
        await reinjectMissingCdpPagesIfNeeded(cdpSnap, liveB, { ...commonOpts, verifiedPageMap: mapB });
      }
      assert.equal(world.injectLog.length, 1, '场景 1: 双后台进程运行 6 个检查周期，总注入次数只能是 1');

      // 场景 2: 负责进程失效后，另一个只接手注入 1 次
      const initialOwnerPort = world.domByWs.get(page1.webSocketDebuggerUrl).port;
      const standbyLive = initialOwnerPort === 41001 ? liveB : liveA;
      const standbyMap = initialOwnerPort === 41001 ? mapB : mapA;
      ownerAlive.set(initialOwnerPort, false);

      for (let cycle = 0; cycle < 3; cycle += 1) {
        await reinjectMissingCdpPagesIfNeeded(cdpSnap, standbyLive, { ...commonOpts, verifiedPageMap: standbyMap });
      }
      assert.equal(world.injectLog.length, 2, '场景 2: 负责进程失效后，备胎应仅接手注入 1 次');
      assert.equal(world.domByWs.get(page1.webSocketDebuggerUrl).port, standbyLive.port);
    }

    // 场景 3: 两个客户端各有一个后台进程，各自只注入自己的窗口，互不影响
    {
      const pageClient1 = { id: 'c1', url: 'https://127.0.0.1:51001/c/1', webSocketDebuggerUrl: 'ws://127.0.0.1:9301/page/1' };
      const pageClient2 = { id: 'c2', url: 'https://127.0.0.1:51002/c/2', webSocketDebuggerUrl: 'ws://127.0.0.1:9302/page/2' };
      const mixedSnap = {
        cdpPortAlive: true,
        port: 9301,
        pages: [pageClient1, pageClient2],
        origins: ['https://127.0.0.1:51001', 'https://127.0.0.1:51002']
      };
      const world = makeWindowWorld([pageClient1, pageClient2]);
      ownerAlive.set(42001, true);
      ownerAlive.set(42002, true);
      const live1 = { port: 42001, pid: 2001, token: 't1', version: '1.0.15' };
      const live2 = { port: 42002, pid: 2002, token: 't2', version: '1.0.15' };
      const m1 = new Map();
      const m2 = new Map();

      for (let cycle = 0; cycle < 3; cycle += 1) {
        await reinjectMissingCdpPagesIfNeeded(mixedSnap, live1, {
          stateDir: tmpState,
          _ignoreWatchLock: true,
          reverifyIntervalMs: 0,
          ownedLsAddress: '127.0.0.1:51001',
          verifiedPageMap: m1,
          _createCdpClient: world.createClient,
          _hotInject: world.hotInject,
          _probeOwnerHealth: probeOwnerHealth
        });
        await reinjectMissingCdpPagesIfNeeded(mixedSnap, live2, {
          stateDir: tmpState,
          _ignoreWatchLock: true,
          reverifyIntervalMs: 0,
          ownedLsAddress: '127.0.0.1:51002',
          verifiedPageMap: m2,
          _createCdpClient: world.createClient,
          _hotInject: world.hotInject,
          _probeOwnerHealth: probeOwnerHealth
        });
      }
      assert.equal(world.domByWs.get(pageClient1.webSocketDebuggerUrl).port, 42001, '场景 3: 客户端 1 只能绑定后台 1');
      assert.equal(world.domByWs.get(pageClient1.webSocketDebuggerUrl).injectCount, 1);
      assert.equal(world.domByWs.get(pageClient2.webSocketDebuggerUrl).port, 42002, '场景 3: 客户端 2 只能绑定后台 2');
      assert.equal(world.domByWs.get(pageClient2.webSocketDebuggerUrl).injectCount, 1);
    }

    // 场景 4: 旧版本已注入，新版本启动后替换 1 次，且旧版本不得再反向降级覆盖新版本
    {
      const page4 = { id: 'p4', url: 'https://127.0.0.1:52001/c/4', webSocketDebuggerUrl: 'ws://127.0.0.1:9401/page/4' };
      const cdpSnap = { cdpPortAlive: true, port: 9401, pages: [page4], origins: ['https://127.0.0.1:52001'] };
      const world = makeWindowWorld([page4]);
      // 初始为旧版本 1.0.14 已存活注入
      world.domByWs.set(page4.webSocketDebuggerUrl, { mounted: true, version: '1.0.14', port: 43014, pid: 3014, token: 'tok14', injectCount: 1 });
      ownerAlive.set(43014, true);
      ownerAlive.set(43015, true);
      const liveOld = { port: 43014, pid: 3014, token: 'tok14', version: '1.0.14' };
      const liveNew = { port: 43015, pid: 3015, token: 'tok15', version: '1.0.15' };
      const mOld = new Map();
      const mNew = new Map();
      const baseOpts = {
        stateDir: tmpState,
        _ignoreWatchLock: true,
        reverifyIntervalMs: 0,
        ownedLsAddress: '127.0.0.1:52001',
        _createCdpClient: world.createClient,
        _hotInject: world.hotInject,
        _probeOwnerHealth: probeOwnerHealth
      };

      for (let cycle = 0; cycle < 3; cycle += 1) {
        await reinjectMissingCdpPagesIfNeeded(cdpSnap, liveNew, { ...baseOpts, verifiedPageMap: mNew });
        await reinjectMissingCdpPagesIfNeeded(cdpSnap, liveOld, { ...baseOpts, verifiedPageMap: mOld });
      }
      assert.equal(world.injectLog.length, 1, '场景 4: 新版本应替换旧版本 1 次，旧版本不得反向覆盖');
      assert.equal(world.domByWs.get(page4.webSocketDebuggerUrl).version, '1.0.15');
      assert.equal(world.domByWs.get(page4.webSocketDebuggerUrl).port, 43015);
    }

    // 场景 5: 真实 live-host /runtime-info 健康探活（存活返回 true，关闭后返回 false）
    {
      const { startEmbeddedLiveHost, probeLiveHostOwnerHealth } = require('../lib/live-host');
      const origin = 'https://127.0.0.1:53001';
      const host = await startEmbeddedLiveHost({
        initialOrigins: [origin],
        api: { origin, origins: [origin] }
      });
      try {
        assert.equal(await probeLiveHostOwnerHealth({ port: host.port, token: host.token, origin }), true);
        assert.equal(await probeLiveHostOwnerHealth({ port: host.port, token: 'wrong-token', origin }), false);
      } finally {
        await host.stop();
      }
      assert.equal(await probeLiveHostOwnerHealth({ port: host.port, token: host.token, origin }), false);
    }

    // 场景 6: 真实客户端 LS 端口与主窗口 Web 端口不同时，通过 /json/list 中的 sidecar webPort iframe 精准绑定所属客户端并隔离另一客户端
    {
      const pageA = { id: 'winA', type: 'page', url: 'https://127.0.0.1:59061/', webSocketDebuggerUrl: 'ws://127.0.0.1:59059/devtools/page/winA' };
      const iframeA = { id: 'ifA', type: 'iframe', url: 'plugin://context-viewer--panel-58210/?token=abc', webSocketDebuggerUrl: 'ws://127.0.0.1:59059/devtools/page/ifA' };
      const pageB = { id: 'winB', type: 'page', url: 'https://127.0.0.1:60061/', webSocketDebuggerUrl: 'ws://127.0.0.1:60059/devtools/page/winB' };
      const iframeB = { id: 'ifB', type: 'iframe', url: 'plugin://context-viewer--panel-59999/?token=xyz', webSocketDebuggerUrl: 'ws://127.0.0.1:60059/devtools/page/ifB' };

      const ownedA = filterOwnedCdpPages([pageA, pageB], {
        ownedLsAddress: '127.0.0.1:58212',
        ownedWebPort: 58210,
        allTargets: [pageA, iframeA, pageB, iframeB]
      });
      assert.deepEqual(ownedA.map(p => p.id), ['winA'], 'LS 端口(58212)与页面端口(59061)不同时，应凭 webPort 58210 精准匹配窗口 A 并排除窗口 B');

      const ownedB = filterOwnedCdpPages([pageA, pageB], {
        ownedLsAddress: '127.0.0.1:59212',
        ownedWebPort: 59999,
        allTargets: [pageA, iframeA, pageB, iframeB]
      });
      assert.deepEqual(ownedB.map(p => p.id), ['winB'], '客户端 B 应凭 webPort 59999 精准匹配窗口 B 并排除窗口 A');
    }
  } finally {
    fs.rmSync(tmpState, { recursive: true, force: true });
  }
});

test('sidecar onHostGone: arms force-exit timer before shutdown so a hung shutdown still exits on time, runs shutdown once, and does not dispose other clients', async () => {
  const mod = await import(pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'main.mjs')).href);
  assert.equal(typeof mod.createGracefulExitController, 'function', 'createGracefulExitController must be exported');

  // 1. 源码核验：直接执行入口必须通过 delegateShutdownToOnHostGone 先启强制退出计时再执行 shutdown
  const mainMjsSrc = fs.readFileSync(path.join(ROOT, 'sidecars', 'panel', 'main.mjs'), 'utf8');
  assert.ok(mainMjsSrc.includes('delegateShutdownToOnHostGone: true'), 'direct execution must arm force-exit timer before awaiting shutdown');

  // 2. 模拟一个永远不结束的 shutdown 步骤 (cloudCodeProxy.stop 永不 resolve)
  const net = require('net');
  const fakeLs = net.createServer((s) => s.end());
  await new Promise((r) => fakeLs.listen(0, '127.0.0.1', r));
  const fakeLsPort = fakeLs.address().port;

  let shutdownStopCalls = 0;
  let releaseHungStop = null;
  let exitCalls = [];
  let exitResolve;
  const exitPromise = new Promise((r) => { exitResolve = r; });

  const hangingProxy = {
    getStatus: () => ({ enabled: false, running: false }),
    cancelBootRestore: () => {},
    stop: () => {
      shutdownStopCalls += 1;
      return new Promise((resolve) => { releaseHungStop = resolve; }); // 直到测试清理阶段才释放
    }
  };

  let rt = null;
  let exitCtrl = null;
  let fallbackShutdown = null;
  try {
    exitCtrl = mod.createGracefulExitController({
      forceExitMs: 120,
      exit: (code) => {
        exitCalls.push(code);
        exitResolve(code);
      },
      onShutdown: async ({ disposeWindows }) => {
        const fn = rt?.shutdown || fallbackShutdown;
        if (typeof fn === 'function') await fn({ disposeWindows });
      }
    });

    rt = await mod.bootNativeSidecarRuntime({
      testMode: true,
      forceStandalone: true,
      standalonePort: 0,
      lsAddress: `127.0.0.1:${fakeLsPort}`,
      cloudCodeProxy: hangingProxy,
      enableHostLivenessForTest: true,
      hostLivenessIntervalMs: 30,
      hostLivenessMaxMisses: 2,
      hostLivenessProbeTimeoutMs: 150,
      delegateShutdownToOnHostGone: true,
      onHostGone: ({ shutdown }) => {
        fallbackShutdown = shutdown;
        void exitCtrl.triggerExit(false);
        // 并发二次触发不得重复执行 shutdown
        void exitCtrl.triggerExit(true);
      }
    });

    await new Promise((r) => fakeLs.close(r));
    const startedAt = Date.now();
    const exitCode = await Promise.race([
      exitPromise,
      new Promise((_, rej) => setTimeout(() => rej(new Error('hung shutdown blocked force exit')), 2000))
    ]);
    const elapsed = Date.now() - startedAt;
    assert.equal(exitCode, 0, '强制退出码必须为 0');
    assert.ok(elapsed < 1500, `卡死的 shutdown 应按时强制退出，实际耗时 ${elapsed}ms`);
    assert.equal(exitCalls.length, 1, 'exit 只应触发一次');
    assert.equal(shutdownStopCalls, 1, 'shutdown 只能执行一次');
    assert.equal(exitCtrl.getState().lastDisposeWindows, false, '所属客户端离开时不得清理其他客户端窗口');
  } finally {
    try { fakeLs.close(); } catch { }
    try { releaseHungStop?.(); } catch { }
    try { if (rt) await rt.shutdown({ disposeWindows: false }); } catch { }
  }

  // 3. 真实 Node 子进程端到端验证：挂起的 shutdown 仍使进程在限定时间内退出
  const { spawn } = require('child_process');
  const fakeLs2 = net.createServer((s) => s.end());
  await new Promise((r) => fakeLs2.listen(0, '127.0.0.1', r));
  const fakeLsPort2 = fakeLs2.address().port;
  const mainUrl = pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'main.mjs')).href;
  const childScript = `
    import { bootNativeSidecarRuntime, createGracefulExitController } from ${JSON.stringify(mainUrl)};
    let rt = null;
    let fallbackShutdown = null;
    const exitCtrl = createGracefulExitController({
      forceExitMs: 150,
      onShutdown: async ({ disposeWindows }) => {
        const fn = rt?.shutdown || fallbackShutdown;
        if (typeof fn === 'function') await fn({ disposeWindows });
      }
    });
    rt = await bootNativeSidecarRuntime({
      testMode: true,
      forceStandalone: true,
      standalonePort: 0,
      lsAddress: ${JSON.stringify(`127.0.0.1:${fakeLsPort2}`)},
      cloudCodeProxy: {
        getStatus: () => ({ enabled: false, running: false }),
        cancelBootRestore: () => {},
        stop: () => new Promise(() => {})
      },
      enableHostLivenessForTest: true,
      hostLivenessIntervalMs: 30,
      hostLivenessMaxMisses: 2,
      hostLivenessProbeTimeoutMs: 150,
      delegateShutdownToOnHostGone: true,
      onHostGone: ({ shutdown }) => {
        fallbackShutdown = shutdown;
        void exitCtrl.triggerExit(false);
      }
    });
    process.stdout.write('READY\\n');
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', childScript], {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  });
  try {
    await new Promise((resolveReady, rejectReady) => {
      let buf = '';
      const t = setTimeout(() => rejectReady(new Error('child did not become READY')), 5000);
      child.stdout.on('data', (d) => {
        buf += d.toString('utf8');
        if (buf.includes('READY')) {
          clearTimeout(t);
          resolveReady();
        }
      });
      child.once('exit', (code) => {
        clearTimeout(t);
        rejectReady(new Error(`child exited prematurely with code ${code}`));
      });
    });

    await new Promise((r) => fakeLs2.close(r));
    const exitCode = await Promise.race([
      new Promise((resolveExit) => child.once('exit', (code) => resolveExit(code))),
      new Promise((_, rej) => setTimeout(() => rej(new Error('child process hung and did not force-exit')), 2500))
    ]);
    assert.equal(exitCode, 0, '真实子进程在 shutdown 卡死时必须按时以退出码 0 退出');
  } finally {
    try { fakeLs2.close(); } catch { }
    try { if (child.exitCode === null) child.kill('SIGKILL'); } catch { }
  }
});

test('filterOwnedCdpPages and reinject: falls back after 20s without any own-plugin panel page, stays 0 when foreign panel exists, injects once across 5 cycles, and restores exact matching when own panel appears', async () => {
  const { reinjectMissingCdpPagesIfNeeded, filterOwnedCdpPages } = require('../lib/live-host');
  const mainMjsSrc = fs.readFileSync(path.join(ROOT, 'sidecars', 'panel', 'main.mjs'), 'utf8');
  assert.ok(mainMjsSrc.includes('panelFallbackState'), 'main.mjs must track panelFallbackState across poll cycles');

  const tmpState = makeTmpDir('ag-panel-fallback-');
  try {
    const ownerAlive = new Map([[44001, true]]);
    const probeOwnerHealth = async ({ port }) => Boolean(ownerAlive.get(Number(port)));

    const makeWorld = (pages) => {
      const domByWs = new Map();
      const injectLog = [];
      for (const p of pages) {
        domByWs.set(p.webSocketDebuggerUrl, { mounted: false, version: '', port: 0, pid: 0, token: '', injectCount: 0 });
      }
      const createClient = async (wsUrl) => ({
        async evaluateValue() {
          const st = domByWs.get(wsUrl);
          if (!st || !st.mounted) return { mounted: false };
          return { mounted: true, version: st.version, port: st.port, pid: st.pid, token: st.token };
        },
        close() {}
      });
      const hotInject = async (opts) => {
        const targets = Array.isArray(opts.targetPages) && opts.targetPages.length > 0 ? opts.targetPages : pages;
        for (const tp of targets) {
          const st = domByWs.get(tp.webSocketDebuggerUrl);
          if (!st) continue;
          st.mounted = true;
          st.version = String(opts.liveInfo?.version || '');
          st.port = Number(opts.liveInfo?.port || 0);
          st.pid = Number(opts.liveInfo?.pid || 0);
          st.token = String(opts.liveInfo?.token || '');
          st.injectCount += 1;
          injectLog.push({ pageId: tp.id, port: st.port, version: st.version });
        }
        return { ok: true, injectedCount: targets.length, failedCount: 0 };
      };
      return { domByWs, injectLog, createClient, hotInject };
    };

    // 场景 1: 无任何插件面板页且 LS 端口 != 页面端口 -> 20s 前为 0 次，20s 后注入 1 次，再运行 5 个周期仍为 1 次，之后出现自己面板页恢复精准匹配且不重复注入
    {
      const pageA = { id: 'winA', type: 'page', url: 'https://127.0.0.1:59061/', webSocketDebuggerUrl: 'ws://127.0.0.1:59059/devtools/page/winA' };
      const pageB = { id: 'winB', type: 'page', url: 'https://127.0.0.1:60061/', webSocketDebuggerUrl: 'ws://127.0.0.1:60059/devtools/page/winB' };
      const world = makeWorld([pageA, pageB]);
      const liveInfo = { port: 44001, pid: 4001, token: 'tok1', version: '1.0.15' };
      const verifiedPageMap = new Map();
      const panelFallbackState = { firstMissingPanelAt: null };
      let fakeNow = 100000;

      const snapNoPanel = {
        cdpPortAlive: true,
        port: 59059,
        pages: [pageA],
        allTargets: [pageA],
        origins: ['https://127.0.0.1:59061']
      };
      const callOnce = (snap) => reinjectMissingCdpPagesIfNeeded(snap, liveInfo, {
        stateDir: tmpState,
        _ignoreWatchLock: true,
        reverifyIntervalMs: 0,
        ownedLsAddress: '127.0.0.1:58212',
        ownedWebPort: 58210,
        allTargets: snap.allTargets,
        verifiedPageMap,
        panelFallbackState,
        panelFallbackAfterMs: 20000,
        now: () => fakeNow,
        _createCdpClient: world.createClient,
        _hotInject: world.hotInject,
        _probeOwnerHealth: probeOwnerHealth
      });

      // t = 0s, 10s, 19.999s -> 均未满 20s，注入 0 次
      await callOnce(snapNoPanel);
      fakeNow += 10000;
      await callOnce(snapNoPanel);
      fakeNow += 9999;
      await callOnce(snapNoPanel);
      assert.equal(world.injectLog.length, 0, '20 秒前无面板页时必须为 0 次注入');

      // t = 20s -> 达到 20s 阈值，退回原做法注入 1 次
      fakeNow += 1;
      await callOnce(snapNoPanel);
      assert.equal(world.injectLog.length, 1, '连续 20 秒无面板页后必须退回并注入 1 次');

      // 再运行 5 个周期 -> 仍为 1 次
      for (let i = 0; i < 5; i += 1) {
        fakeNow += 2500;
        await callOnce(snapNoPanel);
      }
      assert.equal(world.injectLog.length, 1, '退回注入后再运行 5 个周期仍必须为 1 次');

      // 之后出现自己的面板页（同时存在另一客户端窗口与面板页）-> 恢复精准判断，只保留 winA，不注入 winB，也不重复注入 winA
      const ownIframe = { id: 'ifA', type: 'iframe', url: 'plugin://context-viewer--panel-58210/?token=a', webSocketDebuggerUrl: 'ws://127.0.0.1:59059/devtools/page/ifA' };
      const foreignIframe = { id: 'ifB', type: 'iframe', url: 'plugin://context-viewer--panel-59999/?token=b', webSocketDebuggerUrl: 'ws://127.0.0.1:60059/devtools/page/ifB' };
      const snapWithOwnPanel = {
        cdpPortAlive: true,
        port: 59059,
        pages: [pageA, pageB],
        allTargets: [pageA, ownIframe, pageB, foreignIframe],
        origins: ['https://127.0.0.1:59061', 'https://127.0.0.1:60061']
      };
      fakeNow += 2500;
      const filteredAfterOwn = filterOwnedCdpPages(snapWithOwnPanel.pages, {
        ownedLsAddress: '127.0.0.1:58212',
        ownedWebPort: 58210,
        allTargets: snapWithOwnPanel.allTargets,
        cdpPort: 59059,
        panelFallbackState,
        panelFallbackAfterMs: 20000,
        now: () => fakeNow
      });
      assert.deepEqual(filteredAfterOwn.map(p => p.id), ['winA'], '出现自己的面板页后必须恢复精准归属判断');
      assert.equal(panelFallbackState.firstMissingPanelAt, null, '出现面板页后应清零缺失计时');
      await callOnce(snapWithOwnPanel);
      assert.equal(world.injectLog.length, 1, '恢复精准判断后不得重复注入 winA，也不得注入 winB');
      assert.equal(world.domByWs.get(pageB.webSocketDebuggerUrl).injectCount, 0);
    }

    // 场景 2: 存在属于其他端口的本插件面板页 -> 超过 30 秒仍始终为 0 次
    {
      const pageForeign = { id: 'winF', type: 'page', url: 'https://127.0.0.1:61061/', webSocketDebuggerUrl: 'ws://127.0.0.1:61059/devtools/page/winF' };
      const iframeForeign = { id: 'ifF', type: 'iframe', url: 'plugin://context-viewer--panel-59999/?token=f', webSocketDebuggerUrl: 'ws://127.0.0.1:61059/devtools/page/ifF' };
      const world = makeWorld([pageForeign]);
      const liveInfo = { port: 44001, pid: 4001, token: 'tok2', version: '1.0.15' };
      const verifiedPageMap = new Map();
      const panelFallbackState = { firstMissingPanelAt: null };
      let fakeNow = 200000;
      const snapForeign = {
        cdpPortAlive: true,
        port: 61059,
        pages: [pageForeign],
        allTargets: [pageForeign, iframeForeign],
        origins: ['https://127.0.0.1:61061']
      };

      for (let i = 0; i < 12; i += 1) {
        await reinjectMissingCdpPagesIfNeeded(snapForeign, liveInfo, {
          stateDir: tmpState,
          _ignoreWatchLock: true,
          reverifyIntervalMs: 0,
          ownedLsAddress: '127.0.0.1:58212',
          ownedWebPort: 58210,
          allTargets: snapForeign.allTargets,
          verifiedPageMap,
          panelFallbackState,
          panelFallbackAfterMs: 20000,
          now: () => fakeNow,
          _createCdpClient: world.createClient,
          _hotInject: world.hotInject,
          _probeOwnerHealth: probeOwnerHealth
        });
        fakeNow += 3000;
      }
      assert.equal(world.injectLog.length, 0, '只要看到其他端口的本插件面板页，始终不得注入');
    }

    // 场景 3: 中途看到其他端口面板页会重置连续 20 秒计时
    {
      const pageX = { id: 'winX', type: 'page', url: 'https://127.0.0.1:62061/', webSocketDebuggerUrl: 'ws://127.0.0.1:62059/devtools/page/winX' };
      const iframeForeign = { id: 'ifOther', type: 'iframe', url: 'plugin://context-viewer--panel-59999/', webSocketDebuggerUrl: 'ws://127.0.0.1:62059/devtools/page/ifOther' };
      const state = { firstMissingPanelAt: null };
      let fakeNow = 300000;
      const runFilter = (allTargets) => filterOwnedCdpPages([pageX], {
        ownedLsAddress: '127.0.0.1:58212',
        ownedWebPort: 58210,
        allTargets,
        cdpPort: 62059,
        panelFallbackState: state,
        panelFallbackAfterMs: 20000,
        now: () => fakeNow
      });
      assert.deepEqual(runFilter([pageX]), []);
      fakeNow += 15000;
      assert.deepEqual(runFilter([pageX]), []);
      fakeNow += 1000;
      // 看到其他客户端面板页 -> 清零计时
      assert.deepEqual(runFilter([pageX, iframeForeign]), []);
      assert.equal(state.firstMissingPanelAt, null);
      // 消失后仅 10 秒 -> 仍未满连续 20 秒，不得退回
      fakeNow += 1000;
      assert.deepEqual(runFilter([pageX]), []);
      fakeNow += 10000;
      assert.deepEqual(runFilter([pageX]), []);
      // 再过 10 秒（满连续 20 秒）-> 退回返回 [pageX]
      fakeNow += 10000;
      assert.deepEqual(runFilter([pageX]).map(p => p.id), ['winX']);
    }
  } finally {
    fs.rmSync(tmpState, { recursive: true, force: true });
  }
});

test('relaunchDesktopHost (win32): avoids PowerShell 5.1 duplicate JSON keys and detached PowerShell no-op, and prefers current Antigravity binary', () => {
  const { spawnSync } = require('child_process');
  const { resolveDesktopExecutable } = require('../lib/launcher-config');
  const tmp = makeTmpDir('ag-win-relaunch-fix-');
  try {
    const calls = [];
    const mockSpawn = (cmd, args, opts) => {
      calls.push({ cmd, args, opts });
      return { unref() {} };
    };
    const proxySpec = {
      enabled: true,
      proxyUrl: 'http://127.0.0.1:7897',
      chromiumBypass: 'localhost;127.0.0.1;<local>',
      envNoProxy: 'localhost,127.0.0.1,<local>'
    };
    const res = relaunchDesktopHost({
      platform: 'win32',
      stateDir: tmp,
      homeDir: tmp,
      execPath: 'D:\\Custom\\Antigravity.exe',
      cdpEnabled: true,
      proxySpec,
      _existsSync: () => true,
      _spawn: mockSpawn
    });
    assert.equal(res.ok, true);
    assert.equal(res.detachedViaWmi, true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].opts.detached, false, 'Windows relaunch dispatcher powershell.exe must not use detached:true');
    assert.equal(calls[0].opts.windowsHide, true);
    const dispatchPsFix = fs.readFileSync(path.join(tmp, 'launchers', 'relaunch-dispatch.ps1'), 'utf8');
    assert.ok(dispatchPsFix.includes('Win32_Process'));

    const jobPath = path.join(tmp, 'launchers', 'relaunch-job.json');
    const job = JSON.parse(fs.readFileSync(jobPath, 'utf8'));
    const envKeys = Object.keys(job.env || {});
    const lowerKeys = envKeys.map(k => k.toLowerCase());
    assert.equal(new Set(lowerKeys).size, envKeys.length, 'relaunch-job.json env keys must be case-insensitively unique for PowerShell 5.1 ConvertFrom-Json');
    assert.equal(job.env.HTTP_PROXY, 'http://127.0.0.1:7897');
    assert.equal(job.env.HTTPS_PROXY, 'http://127.0.0.1:7897');
    assert.equal(job.env.ALL_PROXY, 'http://127.0.0.1:7897');
    assert.equal(job.env.NO_PROXY, 'localhost,127.0.0.1,<local>');

    const workerPs = fs.readFileSync(path.join(tmp, 'launchers', 'relaunch-worker.ps1'), 'utf8');
    assert.ok(workerPs.includes('AddSeconds(3)'), 'relaunch-worker.ps1 should wait for force-stopped processes to exit before relaunching');

    if (process.platform === 'win32') {
      const psExe = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      const psRes = spawnSync(psExe, [
        '-NoProfile', '-NonInteractive', '-Command',
        `$ErrorActionPreference='Stop'; $j = Get-Content -LiteralPath '${jobPath.replace(/'/g, "''")}' -Raw -Encoding UTF8 | ConvertFrom-Json; Write-Output $j.execPath`
      ], { encoding: 'utf8', windowsHide: true });
      assert.equal(psRes.status, 0, `PowerShell 5.1 ConvertFrom-Json failed: ${psRes.stderr}`);
      assert.equal(psRes.stdout.trim(), 'D:\\Custom\\Antigravity.exe');
    }

    // Current running Antigravity binary should take precedence over default install paths
    const customDir = path.join(tmp, 'custom-install');
    fs.mkdirSync(path.join(customDir, 'resources'), { recursive: true });
    const customExe = path.join(customDir, 'Antigravity.exe');
    fs.writeFileSync(customExe, 'exe', 'utf8');
    fs.writeFileSync(path.join(customDir, 'resources', 'app.asar'), 'asar', 'utf8');
    const resolved = resolveDesktopExecutable({
      platform: 'win32',
      homeDir: tmp,
      _processExecPath: customExe,
      _existsSync: (p) => fs.existsSync(p)
    });
    assert.equal(resolved.toLowerCase(), path.win32.resolve(customExe).toLowerCase());
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('sidecar panel i18n and UI: all 20 locales include next-step action in noDebugBanner and sidecar-ui supports host fetch bridge', () => {
  const dicts = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'sidecars', 'panel', 'sidecar-i18n.json'), 'utf8'));
  const langs = Object.keys(dicts);
  assert.equal(langs.length, 21);
  for (const lang of langs) {
    const bundle = dicts[lang];
    const banner = String(bundle['sidecar.noDebugBanner'] || '');
    const relaunchLabel = String(bundle['sidecar.relaunch'] || '');
    const syncLabel = String(bundle['sidecar.syncShortcut'] || '');
    assert.ok(relaunchLabel.length > 0, `${lang} missing sidecar.relaunch`);
    assert.ok(syncLabel.length > 0, `${lang} missing sidecar.syncShortcut`);
    assert.ok(banner.includes(relaunchLabel), `${lang} sidecar.noDebugBanner must mention next-step button "${relaunchLabel}", got: ${banner}`);
    assert.ok(banner.includes(syncLabel), `${lang} sidecar.noDebugBanner must mention fallback button "${syncLabel}", got: ${banner}`);
  }
  const uiJs = fs.readFileSync(path.join(__dirname, '..', 'sidecars', 'panel', 'sidecar-ui.js'), 'utf8');
  assert.ok(uiJs.includes('__ANTIGRAVITY_SIDECAR_SEARCH__'), 'sidecar-ui.js should support host injected search string');
  assert.ok(uiJs.includes('window.sidecar.fetch'), 'sidecar-ui.js should prefer window.sidecar.fetch when available');
});

test('relaunchDesktopHost (win32): prefers explorer.exe ShellExecute + standalone node worker with WMI and startup ack fallback', () => {
  const { spawnSync } = require('child_process');
  const tmp = makeTmpDir('ag-win-relaunch-node-');
  try {
    const callsNode = [];
    const resNode = relaunchDesktopHost({
      platform: 'win32',
      stateDir: tmp,
      homeDir: tmp,
      execPath: 'D:\\Custom\\Antigravity.exe',
      cdpEnabled: true,
      proxySpec: { enabled: false },
      _nodePath: 'C:\\Program Files\\nodejs\\node.exe',
      _existsSync: () => true,
      _spawn: (cmd, args, opts) => {
        callsNode.push({ cmd, args, opts });
        return { unref() {} };
      }
    });
    assert.equal(resNode.ok, true);
    assert.equal(resNode.detachedViaExplorer, true);
    assert.equal(resNode.detachedViaWmi, true);
    assert.equal(resNode.workerRuntime, 'node');
    assert.equal(callsNode.length, 1);
    assert.ok(callsNode[0].args.join(' ').includes('relaunch-dispatch.ps1'));
    const dispatchNode = fs.readFileSync(path.join(tmp, 'launchers', 'relaunch-dispatch.ps1'), 'utf8');
    assert.ok(dispatchNode.includes('FindWindowSW'), 'dispatcher should try desktop explorer.exe ShellExecute first');
    assert.ok(dispatchNode.includes('Win32_Process'), 'dispatcher should keep WMI Win32_Process.Create as fallback');
    assert.ok(dispatchNode.includes('relaunch-worker.js'), 'dispatcher should run relaunch-worker.js via node.exe');
    assert.ok(dispatchNode.includes('C:\\Program Files\\nodejs\\node.exe'), 'dispatcher should target standalone node.exe');
    assert.ok(dispatchNode.includes('relaunch-ack.json'), 'dispatcher should verify startup ack file');
    assert.ok(dispatchNode.includes('Wait-WorkerAck'), 'dispatcher should poll startup ack before skipping fallback');

    const workerJsPath = path.join(tmp, 'launchers', 'relaunch-worker.js');
    const jobJsonPath = path.join(tmp, 'launchers', 'relaunch-job.json');
    assert.ok(fs.existsSync(workerJsPath), 'relaunch-worker.js should be written');
    const workerJsSrc = fs.readFileSync(workerJsPath, 'utf8');
    assert.ok(!workerJsSrc.includes('powershell.exe'), 'relaunch-worker.js should not invoke powershell.exe');
    const syntaxCheck = spawnSync(process.execPath, ['--check', workerJsPath], { encoding: 'utf8', windowsHide: true });
    assert.equal(syntaxCheck.status, 0, `relaunch-worker.js syntax error: ${syntaxCheck.stderr}`);

    const job = JSON.parse(fs.readFileSync(jobJsonPath, 'utf8'));
    assert.equal(job.ackPath, path.join(tmp, 'launchers', 'relaunch-ack.json'));

    // Fallback when no standalone node.exe is available: uses relaunch-worker.ps1 + ack verification
    const callsPs = [];
    const resPs = relaunchDesktopHost({
      platform: 'win32',
      stateDir: tmp,
      homeDir: tmp,
      execPath: 'D:\\Custom\\Antigravity.exe',
      cdpEnabled: true,
      proxySpec: { enabled: false },
      _nodePath: '',
      _existsSync: () => true,
      _spawn: (cmd, args, opts) => {
        callsPs.push({ cmd, args, opts });
        return { unref() {} };
      }
    });
    assert.equal(resPs.ok, true);
    assert.equal(resPs.workerRuntime, 'powershell');
    const dispatchPs = fs.readFileSync(path.join(tmp, 'launchers', 'relaunch-dispatch.ps1'), 'utf8');
    assert.ok(dispatchPs.includes('relaunch-worker.ps1'), 'fallback without standalone node should target relaunch-worker.ps1');
    assert.ok(dispatchPs.includes('relaunch-ack.json'), 'PowerShell fallback path should also verify ack file');

    // End-to-end execution of relaunch-worker.js on Windows against a harmless non-running dummy target:
    // verifies ack write, DevToolsActivePort removal, and cleanup of job & ack files.
    if (process.platform === 'win32') {
      const dummyPortFile = path.join(tmp, 'DevToolsActivePort');
      fs.writeFileSync(dummyPortFile, '12345\n/devtools/browser/test\n', 'utf8');
      const e2eJobPath = path.join(tmp, 'launchers', 'relaunch-job-e2e.json');
      const e2eAckPath = path.join(tmp, 'launchers', 'relaunch-ack-e2e.json');
      fs.writeFileSync(e2eJobPath, JSON.stringify({
        execPath: path.join(tmp, 'nonexistent-dummy-antigravity.exe'),
        portFile: dummyPortFile,
        ackPath: e2eAckPath,
        baseArgs: ['--remote-debugging-port=0'],
        proxyArgs: [],
        proxyEnabled: false,
        proxyUrl: '',
        unsetEnv: ['ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS'],
        managedProxyKeys: []
      }, null, 2), 'utf8');
      const runRes = spawnSync(process.execPath, [workerJsPath, e2eJobPath], {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 10000
      });
      assert.equal(runRes.status, 0, `relaunch-worker.js failed: ${runRes.stderr}`);
      assert.equal(fs.existsSync(dummyPortFile), false, 'relaunch-worker.js should remove stale DevToolsActivePort');
      assert.equal(fs.existsSync(e2eJobPath), false, 'relaunch-worker.js should remove job file after completion');
      assert.equal(fs.existsSync(e2eAckPath), false, 'relaunch-worker.js should clean up ack file after completion');
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('sidecar-ui compact redesign: zero purple isolation, full i18n coverage, toggle switch & provider tabs switching with lossless multi-provider save', async () => {
  const css = fs.readFileSync(path.join(ROOT, 'sidecars', 'panel', 'sidecar-ui.css'), 'utf8');
  const html = fs.readFileSync(path.join(ROOT, 'sidecars', 'panel', 'sidecar-ui.html'), 'utf8');
  const js = fs.readFileSync(path.join(ROOT, 'sidecars', 'panel', 'sidecar-ui.js'), 'utf8');
  const i18nDicts = JSON.parse(fs.readFileSync(path.join(ROOT, 'sidecars', 'panel', 'sidecar-i18n.json'), 'utf8'));

  // 1. 严格无紫与排印微交互规范校验
  assert.doesNotMatch(css, /var\(--primary\b/i, 'sidecar-ui.css 严禁绑定宿主刺眼电光紫 var(--primary)');
  assert.doesNotMatch(css, /#(?:7c3aed|8b5cf6|a855f7|9333ea|7c5cff|6d28d9)|\b(?:purple|violet)\b/i, 'sidecar-ui.css 严禁出现任何紫色色值');
  assert.doesNotMatch(css, /font-weight:\s*(?:700|bold)\b/i, 'sidecar-ui.css 字重须克制（禁止 700 粗黑字）');
  assert.match(css, /font-variant-numeric:\s*tabular-nums/, '数字须开启 tabular-nums 等宽对齐');
  assert.match(css, /agScSpin360/, '顶栏刷新按钮须包含 360deg 旋转动画');
  assert.match(css, /input\.cv-toggle-switch[\s\S]*?appearance:\s*none/, '#cv-model-enabled 须用 appearance:none 绘制胶囊拨动开关');

  // 2. 21 语种完整汉化与零漏键校验
  const zh = i18nDicts['zh-CN'];
  assert.equal(zh['sidecar.cm.title'], '模型提供方');
  assert.equal(zh['sidecar.cm.enable'], '启用外部模型');
  assert.equal(zh['sidecar.cm.saveConfig'], '保存配置');
  assert.equal(zh['sidecar.cm.autoDetect'], '自动检测模型');
  assert.equal(zh['sidecar.cm.restorePreset'], '恢复官方预设');
  assert.equal(zh['sidecar.cm.addCustomProvider'], '添加自定义提供方');
  assert.equal(zh['sidecar.cm.recentUsage'], '最近调用与缓存');
  assert.ok(html.includes('id="cv-model-enabled"'), '必须 100% 保留 #cv-model-enabled checkbox DOM ID');
  assert.ok(html.includes('id="cv-provider-tabs"'), '必须包含服务商横向分段胶囊切换栏 #cv-provider-tabs');
  assert.ok(js.includes('querySelectorAll(\'[data-destination]\')'), '必须保留遍历 [data-destination] 保存契约');

  // 3. 隔离无头 Chromium 真实渲染交互校验：中文 100% 生效无英文残留 + Provider Tabs 切换 + 保存完整回传全部提供方
  const verifyMod = await import(pathToFileURL(path.join(ROOT, 'scripts', 'verify-rework-v3.mjs')).href);
  const browserPath = verifyMod.findBrowserExecutable();
  if (!browserPath) return;

  const { presets } = require('../lib/provider-catalog');
  let lastSavedPayload = null;
  const mockSnap = {
    ok: true,
    version: pkg.version,
    panelLanguage: 'zh-CN',
    isRtl: false,
    i18n: zh,
    nativeBridgeState: { mountMode: 'dual', cdpConnected: true, injectedWindowCount: 1 },
    scan: {
      latest: { used: 142800, budget: 512000, percent: 27.9, model: 'Gemini 4 Neon (High)' },
      session: { total: { user: 18400, assistant: 46200, tools: 54100, mcp: 11300, system: 12800 } }
    },
    quota: {
      snapshot: {
        planTierName: 'Google AI Ultra',
        pools: [
          { title: 'Gemini Pro / Ultra', remainingPercent: 86, resetText: '3h 42m' },
          { title: 'Claude & Open Weight', remainingPercent: 64, resetText: '4h 15m' }
        ]
      }
    },
    accounts: {
      activeAccountEmail: 'elvis@antigravity.dev',
      accounts: [
        { email: 'elvis@antigravity.dev', planLabel: 'Ultra' },
        { email: 'backup01@gmail.com', planLabel: 'Pro' }
      ]
    },
    modules: { data: { modules: { proxy: { enabled: true, proxyUrl: 'http://127.0.0.1:7897' } } } },
    cloudCodeContext: {
      enabled: true,
      running: true,
      savedEnabled: true,
      port: 52190,
      rewriteCount: 6,
      savedOverrides: { '*': 'dynamic' },
      languageServerConnected: true,
      customModels: [
        { name: 'GPT-5.4', enabled: true, catalogReady: true, rolesReady: true, usage: { promptTokenCount: 24500, candidatesTokenCount: 3100, cachedContentTokenCount: 18200 } }
      ]
    }
  };
  const mockCustomModels = {
    ok: true,
    presets,
    prices: {},
    config: {
      enabled: true,
      providers: [
        {
          id: 'official_openai',
          preset: 'openai',
          name: 'OpenAI',
          protocol: 'responses',
          baseUrl: 'https://api.openai.com/v1',
          enabled: true,
          models: [{ id: 'gpt-5.4', label: 'GPT-5.4', slot: 1610, context: 272000, output: 32768, enabled: true, tools: true, vision: true, roles: ['orchestrator', 'executor'] }]
        },
        {
          id: 'official_deepseek',
          preset: 'deepseek',
          name: 'DeepSeek',
          protocol: 'chat',
          baseUrl: 'https://api.deepseek.com',
          deepseek: true,
          enabled: true,
          models: [{ id: 'deepseek-chat', label: 'DeepSeek V4', slot: 1611, context: 128000, output: 16384, enabled: true, tools: true }]
        }
      ]
    }
  };

  const srv = http.createServer(async (req, res) => {
    if (req.method === 'GET' && (req.url === '/' || req.url.startsWith('/?'))) {
      // 模拟宿主注入刺眼紫色 --primary: #7c3aed 验证免疫能力
      const injectedHtml = html
        .replace('__AG_SIDECAR_VIEW_MODE__', 'full')
        .replace('</head>', '<style>:root { --primary: #7c3aed !important; }</style></head>');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(injectedHtml);
      return;
    }
    if (req.method === 'GET' && req.url === '/preload.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript' });
      res.end('window.__ANTIGRAVITY_SIDECAR_CONFIG__ = { token: "t-test" };');
      return;
    }
    if (req.method === 'GET' && req.url === '/sidecar-ui.css') {
      res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
      res.end(css);
      return;
    }
    if (req.method === 'GET' && req.url === '/sidecar-ui.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(js);
      return;
    }
    if (req.method === 'POST' && req.url === '/api/snapshot') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(mockSnap));
      return;
    }
    if (req.method === 'POST' && req.url === '/api/custom-models') {
      let raw = '';
      for await (const c of req) raw += c;
      const body = JSON.parse(raw || '{}');
      if (body.save) {
        lastSavedPayload = body.save;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ...mockCustomModels, modelsEnabled: body.save.enabled, connected: true }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(mockCustomModels));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  const { spawn } = require('child_process');
  const tmpProfile = makeTmpDir('ag-sc-ui-test-');
  const dbgPort = 32000 + Math.floor(Math.random() * 10000);
  const proc = spawn(browserPath, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    `--remote-debugging-port=${dbgPort}`, `--user-data-dir=${tmpProfile}`,
    '--window-size=1100,780', `http://127.0.0.1:${port}/`
  ], { stdio: 'ignore', windowsHide: true });

  let cdp = null;
  try {
    let targets = null;
    for (let i = 0; i < 40; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${dbgPort}/json/list`);
        if (r.ok) {
          const arr = await r.json();
          if (arr.some((x) => x.type === 'page' && x.webSocketDebuggerUrl)) { targets = arr; break; }
        }
      } catch { }
      await new Promise((r) => setTimeout(r, 120));
    }
    assert.ok(targets, '应连上无头浏览器 CDP');
    const pageTarget = targets.find((x) => x.type === 'page' && x.webSocketDebuggerUrl);
    cdp = new verifyMod.CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await new Promise((r) => setTimeout(r, 550));

    const uiReport = await cdp.evaluate(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const saveBtn = document.getElementById('cv-save-btn');
      const relaunchBtn = document.getElementById('ag-sc-relaunch-btn');
      const relaunchBg = getComputedStyle(relaunchBtn).backgroundColor;
      const saveBg = getComputedStyle(saveBtn).backgroundColor;
      const tabBtns = Array.from(document.querySelectorAll('#cv-provider-tabs .cv-tab-pill'));
      const tabLabels = tabBtns.map((b) => b.textContent.trim());
      const hasBrandSvgs = tabBtns.every((b) => Boolean(b.querySelector('svg.cv-logo use')));

      // 点击切换到 DeepSeek Tab
      const dsTab = tabBtns.find((b) => b.dataset.tabTarget === 'deepseek');
      dsTab.click();
      await wait(60);
      const activePaneKey = document.querySelector('#cv-providers > .cv-tab-pane.is-tab-active')?.dataset.tabKey;
      const allButtonTexts = Array.from(document.querySelectorAll('#cv-provider-card button')).map((b) => b.textContent.trim());

      // 在 DeepSeek Tab 激活时点击「保存配置」，确认非当前激活的 OpenAI 配置也一并完整提交
      saveBtn.click();
      await wait(150);

      return {
        relaunchBg,
        saveBg,
        tabLabels,
        hasBrandSvgs,
        activePaneKey,
        allButtonTexts,
        saveBtnTextAfter: saveBtn.textContent.trim(),
        remainingKpi: document.getElementById('ag-sc-ctx-rem')?.textContent?.trim()
      };
    })()`);

    assert.notEqual(uiReport.relaunchBg, 'rgb(124, 58, 237)', '即使宿主注入紫色 --primary，主按钮也绝不能变成电光紫');
    assert.equal(uiReport.hasBrandSvgs, true, '所有 Provider Tab 胶囊必须带有品牌 SVG 图标');
    assert.equal(uiReport.activePaneKey, 'deepseek', '点击 DeepSeek 胶囊应丝滑切换至 deepseek 配置面板');
    assert.equal(uiReport.allButtonTexts.includes('Save Settings'), false, '严禁残留英文 Save Settings 按钮');
    assert.equal(uiReport.allButtonTexts.includes('Auto Detect'), false, '严禁残留英文 Auto Detect 按钮');
    assert.ok(uiReport.remainingKpi && uiReport.remainingKpi !== '--', '上下文卡片底部应渲染实时剩余预算胶囊');
    assert.ok(lastSavedPayload && Array.isArray(lastSavedPayload.providers), '点击保存配置应正常提交 /api/custom-models save 载荷');
    assert.equal(lastSavedPayload.providers.length, 2, '切换 Tab 不得丢失其他隐藏 Tab 中已配置的提供方');
  } finally {
    try { cdp?.close(); } catch { }
    try {
      if (process.platform === 'win32' && proc.pid) {
        require('child_process').spawnSync('taskkill.exe', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      } else {
        proc.kill('SIGKILL');
      }
    } catch { }
    try { srv.closeAllConnections?.(); await new Promise((r) => srv.close(r)); } catch { }
    for (let i = 0; i < 6; i++) {
      try { fs.rmSync(tmpProfile, { recursive: true, force: true }); break; } catch { await new Promise((r) => setTimeout(r, 150)); }
    }
  }
});

test('live-host & sidecar /open-external: 拦截非法路由与危险协议，且测试态绝不真实唤起外部浏览器进程', async (t) => {
  const childProcess = require('child_process');
  const liveHostMod = require('../lib/live-host');
  const origSpawn = childProcess.spawn;
  const prevTestMode = process.env.AG_METER_TEST_MODE;
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  const tmpState = makeTmpDir('ag-open-external-guard-');
  const spawnCalls = [];

  let restored = false;
  const restoreEnvAndSpawn = () => {
    if (restored) return;
    restored = true;
    childProcess.spawn = origSpawn;
    if (prevTestMode === undefined) delete process.env.AG_METER_TEST_MODE;
    else process.env.AG_METER_TEST_MODE = prevTestMode;
    if (prevStateDir === undefined) delete process.env.AG_METER_STATE_DIR;
    else process.env.AG_METER_STATE_DIR = prevStateDir;
    try { fs.rmSync(tmpState, { recursive: true, force: true }); } catch { }
  };
  t.after(restoreEnvAndSpawn);

  // 临时拦截 child_process.spawn，确保任何情况下都不会真实启动 rundll32/open/xdg-open/powershell 弹窗
  childProcess.spawn = function patchedSpawn(command, args, options) {
    const cmdStr = String(command || '').trim();
    const isExternalBrowserCmd = /(?:rundll32|xdg-open|powershell)/i.test(cmdStr)
      || /(?:^|[\\/])open$/i.test(cmdStr);
    if (isExternalBrowserCmd) {
      spawnCalls.push({
        cmd: cmdStr,
        args: Array.isArray(args) ? [...args] : [],
        options,
        intercepted: true
      });
      return {
        pid: 0,
        on() { return this; },
        once() { return this; },
        off() { return this; },
        unref() {},
        kill() {}
      };
    }
    return origSpawn.apply(this, arguments);
  };

  process.env.AG_METER_TEST_MODE = '1';
  process.env.AG_METER_STATE_DIR = tmpState;

  const testOrigin = 'http://127.0.0.1:59998';
  const testSecret = 'test-secret-open-external';
  const liveHandler = createLiveRequestHandler({
    secret: testSecret,
    getAllowedOrigins: () => new Set([testOrigin])
  });
  const liveSrv = http.createServer(liveHandler);
  await new Promise((r) => liveSrv.listen(0, '127.0.0.1', r));
  const livePort = liveSrv.address().port;

  const postLive = (route, body) => new Promise((resolve, reject) => {
    const raw = JSON.stringify(body || {});
    const req = http.request({
      hostname: '127.0.0.1',
      port: livePort,
      path: route,
      method: 'POST',
      headers: {
        Origin: testOrigin,
        'Content-Type': 'application/json',
        'X-AG-Context-Token': testSecret,
        'Content-Length': Buffer.byteLength(raw)
      }
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve({ status: res.statusCode, text, json: JSON.parse(text || '{}') });
      });
    });
    req.on('error', reject);
    req.end(raw);
  });

  const sidecarMod = await import(pathToFileURL(path.join(ROOT, 'sidecars', 'panel', 'main.mjs')).href);
  let rt = null;
  try {
    rt = await sidecarMod.bootNativeSidecarRuntime({
      forceStandalone: true,
      standalonePort: 0,
      skipAutoLauncherSync: true,
      stateDir: tmpState
    });
    const fetchSidecar = (reqPath, { method = 'POST', body = null, headers = {} } = {}) => new Promise((resolve, reject) => {
      const payload = body !== null ? JSON.stringify(body) : null;
      const req = http.request({
        hostname: '127.0.0.1',
        port: rt.webPort,
        path: reqPath,
        method,
        headers: {
          ...(payload !== null ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
          'x-sidecar-token': rt.standaloneToken,
          ...headers
        }
      }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({ status: res.statusCode, text, json: JSON.parse(text || '{}') });
        });
      });
      req.on('error', reject);
      if (payload !== null) req.end(payload);
      else req.end();
    });

    // 1. /api/invoke 传入未知路由必须被 allowlist 拦截，且零 spawn 调用
    for (const disallowedRoute of ['/not-allowed-route', '/internal-debug-exec']) {
      const blocked = await fetchSidecar('/api/invoke', {
        body: { route: disallowedRoute, body: { url: 'https://example.com' } }
      });
      assert.equal(blocked.json.ok, false, `未知路由 ${disallowedRoute} 必须返回 ok: false`);
      assert.match(String(blocked.json.error || ''), /not in the Sidecar panel allowlist|not allowed|allowlist/i);
    }
    assert.equal(spawnCalls.length, 0, '非白名单路由被拦截时严禁触发任何外部进程 spawn');

    // 2. live-host 拦截非白名单路由以及非 http/https 协议的 /open-external 请求，且零 spawn 调用
    const liveUnknownRoute = await postLive('/not-allowed-route', { url: 'https://example.com' });
    assert.equal(liveUnknownRoute.status, 403, 'live-host 对非白名单路由必须返回 403');
    assert.notEqual(liveUnknownRoute.json.ok, true);

    const dangerousUrls = [
      'javascript:alert(1)',
      'file:///C:/Windows/win.ini',
      'file:///etc/passwd'
    ];
    for (const badUrl of dangerousUrls) {
      const liveBad = await postLive('/open-external', { url: badUrl });
      assert.equal(liveBad.json.ok, false, `live-host 必须拦截危险协议 URL: ${badUrl}`);
      const sidecarBad = await fetchSidecar('/api/invoke', {
        body: { route: '/open-external', body: { url: badUrl } }
      });
      assert.equal(sidecarBad.json.ok, false, `Sidecar /api/invoke 必须拦截危险协议 URL: ${badUrl}`);
    }
    assert.equal(spawnCalls.length, 0, '非法协议 /open-external 请求严禁触发任何外部进程 spawn');

    // 3. 测试态下以合法 https URL 调用 /open-external（直调 live-host 与经由 Sidecar /api/invoke）
    const assertOpenExternalGuarded = (resJson, label) => {
      const hasBackendTestGuard = typeof liveHostMod.isExternalOpenBlockedInTestMode === 'function'
        || resJson.blockedInTestMode === true
        || resJson.testModeIntercepted === true;
      if (hasBackendTestGuard) {
        if (typeof liveHostMod.isExternalOpenBlockedInTestMode === 'function') {
          assert.equal(liveHostMod.isExternalOpenBlockedInTestMode(), true, `${label}: 测试态拦截判定函数应返回 true`);
          assert.equal(resJson.blockedInTestMode, true, `${label}: 响应必须返回 blockedInTestMode: true`);
        } else {
          assert.equal(
            resJson.blockedInTestMode === true || resJson.testModeIntercepted === true,
            true,
            `${label}: 响应必须包含测试态拦截标记`
          );
        }
        assert.equal(resJson.ok, false, `${label}: 测试态拦截时 ok 必须为 false`);
        assert.equal(spawnCalls.length, 0, `${label}: 合入测试态拦截守卫后 spawnCalls.length 必须严格为 0`);
      } else {
        // Pro-1 单分支尚未合入 Pro-2 后端测试态守卫时，由 spawn 桩兜底截断，确保 0 真实外部进程弹窗
        assert.ok(spawnCalls.length > 0, `${label}: 未合入后端守卫前应由 spawn 拦截桩截获外部打开调用`);
        assert.equal(spawnCalls.every((call) => call.intercepted === true), true, `${label}: 所有捕获的 spawn 调用必须被拦截而不真执行`);
      }
    };

    spawnCalls.length = 0;
    const liveExt = await postLive('/open-external', { url: 'https://example.com' });
    assertOpenExternalGuarded(liveExt.json, 'live-host /open-external');

    spawnCalls.length = 0;
    const sidecarExt = await fetchSidecar('/api/invoke', {
      body: { route: '/open-external', body: { url: 'https://example.com' } }
    });
    assertOpenExternalGuarded(sidecarExt.json, 'sidecar /api/invoke /open-external');
  } finally {
    if (rt) await rt.shutdown({ disposeWindows: false });
    try { liveHandler.dispose?.(); } catch { }
    try {
      liveSrv.closeAllConnections?.();
      await new Promise((r) => liveSrv.close(r));
    } catch { }
    restoreEnvAndSpawn();
  }
});
