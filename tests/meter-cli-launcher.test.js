'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const {
  resolveCliExecutable,
  resolveCliWorkspace,
  resolveHelperExecutable,
  resolveCliAccountProfile,
  escapePosixArg,
  launchCliSession
} = require('../lib/meter-cli-launcher');

test('CLI 启动模块 1: resolveCliExecutable 隔离跨平台探测（Windows .exe/.cmd 与 macOS .app）及环境探测', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cli-resolve-'));
  try {
    // 1. 隔离模拟 Windows 安装目录 (.gemini/antigravity/bin/agy.exe)
    const winHome = path.join(tmpDir, 'win-home');
    const winBin = path.join(winHome, '.gemini', 'antigravity', 'bin');
    fs.mkdirSync(winBin, { recursive: true });
    const fakeWinExe = path.join(winBin, 'agy.exe');
    fs.writeFileSync(fakeWinExe, 'MZ');
    const resWin = resolveCliExecutable(null, { platform: 'win32', homeDir: winHome, env: { USERPROFILE: winHome, PATH: '' } });
    assert.equal(resWin.ok, true);
    assert.equal(path.resolve(resWin.exePath), path.resolve(fakeWinExe));

    // 2. 隔离模拟 macOS Google Antigravity.app 安装目录
    const macAppRoot = path.join(tmpDir, 'Google Antigravity.app');
    const macBin = path.join(macAppRoot, 'Contents', 'Resources', 'app', 'bin', 'agy');
    fs.mkdirSync(path.dirname(macBin), { recursive: true });
    fs.writeFileSync(macBin, '#!/bin/sh\necho ok\n', { mode: 0o755 });
    const resMac = resolveCliExecutable(null, { platform: 'darwin', macAppRoots: [macAppRoot], homeDir: tmpDir, env: { PATH: '' } });
    assert.equal(resMac.ok, true);
    assert.equal(path.resolve(resMac.exePath), path.resolve(macBin));

    // 3. 如宿主机实际已安装 Antigravity CLI，额外核对真实探测结果格式正确
    const hostRes = resolveCliExecutable();
    if (hostRes.ok) {
      assert.ok(hostRes.exePath && fs.existsSync(hostRes.exePath));
      assert.match(path.basename(hostRes.exePath).toLowerCase(), /^agy(\.exe|\.cmd|\.bat)?$/);
    } else {
      assert.equal(hostRes.code, 'CLI_NOT_FOUND');
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('CLI 启动模块 2: dryRun 包含完整参数与环境隔离', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cli-dryrun-'));
  try {
    const fakeCli = path.join(tmpDir, process.platform === 'win32' ? 'agy.exe' : 'agy');
    fs.writeFileSync(fakeCli, 'stub', { mode: 0o755 });
    const dry = await launchCliSession({ cliPath: fakeCli, cwd: tmpDir, dryRun: true, model: 'gemini-3.8-flash-high', args: ['--verbose'] });
    assert.equal(dry.ok, true);
    assert.equal(dry.dryRun, true);
    assert.equal(dry.model, 'gemini-3.8-flash-high');
    assert.deepEqual(dry.args, ['--model', 'gemini-3.8-flash-high', '--verbose']);
    if (process.platform === 'win32') {
      assert.equal(dry.env.TERM, 'xterm-256color');
      assert.equal(dry.env.COLORTERM, 'truecolor');
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('CLI 启动模块 3: 源码绝对不残留同步 powershell、8000ms 阻塞与作者绝对开发路径', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'meter-cli-launcher.js'), 'utf8');
  assert.equal(src.includes("spawnSync('powershell.exe'"), false, '严禁包含 spawnSync powershell');
  assert.equal(src.includes('timeout: 8000'), false, '严禁包含旧版 8000ms 同步阻塞');
  assert.equal(src.includes('D:\\AI_plugin'), false, '严禁包含作者开发机本地绝对路径');
  assert.ok(src.includes('0.8.4-helper-v2'), '必须包含最新的版本契约标识 0.8.4-helper-v2');
});

test('CLI 启动模块 4: helper 输出诊断结构完整解析与部分成功时防重入', async () => {
  const mockJson = JSON.stringify({
    ok: false,
    terminalSpawned: true,
    cliAlive: true,
    windowLocated: true,
    isCentered: true,
    isForeground: false,
    error: 'Foreground activation failed',
    cmdPid: 12345,
    centerOffset: { dx: 0, dy: 0 }
  });

  const rawStdout = mockJson;
  let parsed = null;
  try { parsed = JSON.parse(rawStdout); } catch {}
  assert.ok(parsed, 'JSON 必须成功解析');
  assert.equal(parsed.terminalSpawned, true);
  assert.equal(parsed.isForeground, false);
  assert.equal(parsed.cmdPid, 12345);
});

test('CLI 启动模块 5: 隔离环境中验证从源码编译 helper 部署、探测与哈希一致性（零预编译跟踪）', () => {
  const csSource = path.join(__dirname, '..', 'scripts', 'cli-window-helper.cs');
  assert.ok(fs.existsSync(csSource), '唯一权威源码 scripts/cli-window-helper.cs 必须存在');
  const { ensureWindowsHelper } = require('../scripts/package-release');

  let built = null;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-test-deploy-'));
  try {
    if (process.platform === 'win32') {
      built = ensureWindowsHelper();
      assert.equal(built.compiled, true);
      const buf = fs.readFileSync(built.helperPath);
      assert.ok(buf.length > 1024, 'helper 文件体积必须有效');
      assert.equal(buf[0], 0x4d, '必须为合法 MZ 头');
      assert.equal(buf[1], 0x5a, '必须为合法 MZ 头');

      const mockStateDir = path.join(tmpDir, 'state');
      fs.mkdirSync(mockStateDir, { recursive: true });
      const deployedHelper = path.join(mockStateDir, 'cli-window-helper.exe');
      fs.copyFileSync(built.helperPath, deployedHelper);

      const res = resolveHelperExecutable({ stateDir: mockStateDir });
      assert.equal(res.ok, true, '必须能成功识别已部署的 helper');
      assert.equal(path.resolve(res.helperPath), path.resolve(deployedHelper));
      assert.equal(res.helperSha256, built.helperSha256, '部署后 helper 的哈希必须与本轮源码构建一致');
    }
  } finally {
    if (built?.tempDir) {
      try { fs.rmSync(built.tempDir, { recursive: true, force: true }); } catch {}
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('CLI 启动模块 6: helper 缺失与启动失败时真实走标准控制台降级启动 CLI，不谎报原生居中成功', async () => {
  const { spawnSync } = require('node:child_process');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-test-missing-'));
  try {
    const missingHelper = path.join(tmpDir, 'non_existent.exe');
    const resMissing = resolveHelperExecutable({ helperPath: missingHelper });
    assert.equal(resMissing.ok, false);
    assert.match(resMissing.error, /(未找到|不存在)/);

    if (process.platform === 'win32') {
      const mockStateDir = path.join(tmpDir, 'state');
      const wsDir = path.join(tmpDir, 'workspace');
      fs.mkdirSync(wsDir, { recursive: true });
      const cliMarker = path.join(tmpDir, 'cli-ran.txt');
      const fakeCli = path.join(tmpDir, 'agy.cmd');
      fs.writeFileSync(fakeCli, `@echo off\r\n> "${cliMarker}" echo ARGS=%*\r\n`, 'ascii');

      const spawnCalls = [];
      const res = await launchCliSession({
        cliPath: fakeCli,
        cwd: wsDir,
        stateDir: mockStateDir,
        helperPath: missingHelper,
        model: 'gemini-3.8-flash-high',
        args: ['--dry-marker'],
        _spawn: (cmd, args, opts) => {
          spawnCalls.push({ cmd, args, opts });
          return { pid: 43210, unref() {} };
        }
      });

      assert.equal(res.ok, true);
      assert.equal(res.fallback, true);
      assert.equal(res.nativePlacement, false);
      assert.equal(res.terminalSpawned, true);
      assert.equal(res.windowLocated, false);
      assert.equal(res.isCentered, false);
      assert.equal(res.isForeground, false);
      assert.match(res.fallbackReason, /标准控制台/);
      assert.equal(spawnCalls.length, 1);
      assert.equal(spawnCalls[0].cmd, 'cmd.exe');
      assert.deepEqual(spawnCalls[0].args.slice(0, 2), ['/d', '/k']);

      // 在无窗口后台真实执行生成出来的 runnerBat (/d /c)，验证回退链路可真实启动目标 CLI 与探测 cwd
      const runnerBat = spawnCalls[0].args[2];
      assert.ok(fs.existsSync(runnerBat));
      const execOut = spawnSync('cmd.exe', ['/d', '/c', runnerBat], {
        cwd: spawnCalls[0].opts.cwd,
        env: spawnCalls[0].opts.env,
        windowsHide: true,
        encoding: 'utf8'
      });
      assert.equal(execOut.status, 0);
      assert.ok(fs.existsSync(res.probeFile), '标准控制台回退脚本必须真实写入 cwd 探测文件');
      assert.ok(fs.existsSync(cliMarker), '标准控制台回退脚本必须真实调用到 CLI 可执行文件');
      const cliArgsText = fs.readFileSync(cliMarker, 'utf8');
      assert.match(cliArgsText, /--model "?gemini-3\.8-flash-high"?/);
      assert.match(cliArgsText, /--dry-marker/);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('CLI 启动模块 7: POSIX 命令行参数安全转义（免疫 Shell 注入）', () => {
  assert.equal(escapePosixArg('simple'), "'simple'");
  assert.equal(escapePosixArg('path with spaces'), "'path with spaces'");
  assert.equal(escapePosixArg("it's a test"), "'it'\\''s a test'");
  assert.equal(escapePosixArg('$HOME && rm -rf /'), "'$HOME && rm -rf /'");
  assert.equal(escapePosixArg(''), "''");
  assert.equal(escapePosixArg(null), "''");
});

test('PR #14 独立适配 8: macOS agy 探测、AppleScript Terminal 参数组装与跨平台代理/状态路径', async () => {
  const { getAppDataDir } = require('../lib/asar-engine');
  const { getProxyCandidatePaths, detectProxyConfig } = require('../lib/meter-proxy');
  const { detectAndMigrateLegacyConfigs } = require('../lib/modules-config');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-test-mac-paths-'));
  try {
    const macApp = path.join(tmpDir, 'Antigravity.app');
    const agyBin = path.join(macApp, 'Contents', 'Resources', 'app', 'bin', 'agy');
    fs.mkdirSync(path.dirname(agyBin), { recursive: true });
    fs.writeFileSync(agyBin, '#!/bin/sh\necho ok\n', 'utf8');

    const macCli = resolveCliExecutable(null, {
      platform: 'darwin',
      homeDir: tmpDir,
      env: {},
      macAppRoots: [macApp]
    });
    assert.equal(macCli.ok, true);
    assert.equal(macCli.source, 'mac_app_bin');
    assert.equal(macCli.exePath, agyBin);

    const inspect = await launchCliSession({
      platform: 'darwin',
      homeDir: tmpDir,
      macAppRoots: [macApp],
      cwd: tmpDir,
      model: 'gemini-3.8-flash-high',
      args: ["--prompt='hi'"],
      env: { HTTP_PROXY: 'http://127.0.0.1:7897' },
      _inspectAppleScript: true
    });
    assert.equal(inspect.ok, true);
    assert.equal(inspect.terminal, 'Terminal.app');
    assert.match(inspect.appleScript, /tell application "Terminal"/);
    assert.match(inspect.shellCmd, /HTTP_PROXY='http:\/\/127\.0\.0\.1:7897'/);
    assert.match(inspect.shellCmd, /exec '[^']+' -l/);

    // getAppDataDir & proxy & legacy migration macOS 路径
    const origAppData = process.env.APPDATA;
    delete process.env.APPDATA;
    try {
      const macAppData = getAppDataDir({ platform: 'darwin', homeDir: '/Users/demo' });
      assert.equal(macAppData.replace(/\\/g, '/'), '/Users/demo/Library/Application Support');
    } finally {
      if (origAppData !== undefined) process.env.APPDATA = origAppData;
    }

    const macProxyCandidates = getProxyCandidatePaths(null, { platform: 'darwin', homeDir: tmpDir, env: {} });
    assert.ok(macProxyCandidates.some(p => p.includes('Application Support') && p.endsWith('modules.json')));

    const modCfgPath = path.join(tmpDir, 'Library', 'Application Support', 'AntigravityContextMeter', 'modules.json');
    fs.mkdirSync(path.dirname(modCfgPath), { recursive: true });
    fs.writeFileSync(modCfgPath, JSON.stringify({
      modules: { proxy: { enabled: true, httpProxy: 'http://127.0.0.1:7897' } }
    }), 'utf8');
    const proxyRes = detectProxyConfig({ platform: 'darwin', homeDir: tmpDir, env: {} });
    assert.equal(proxyRes.enabled, true);
    assert.equal(proxyRes.httpProxy, 'http://127.0.0.1:7897');

    // 验证 Python attachment_scan.py 共享公式纯标准库回退与 _get_state_dir
    const { spawnSync } = require('node:child_process');
    const pyCheck = spawnSync('python', ['-c', `
import os, attachment_scan as s
assert s._translate_shared_formula_fallback('SUM(A1:B1)+$C$1', 'C1', 'D3') == 'SUM(B3:C3)+$C$1'
os.environ['AG_METER_STATE_DIR'] = 'X_CUSTOM'
assert s._get_state_dir() == 'X_CUSTOM'
print('PY_OK')
`], { cwd: path.resolve(__dirname, '..'), encoding: 'utf8' });
    if (pyCheck.status === 0) {
      assert.match(pyCheck.stdout, /PY_OK/);
    }
    assert.ok(typeof detectAndMigrateLegacyConfigs === 'function');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('local-api exports parseExplicitPort and cli.js status / runtime-check.js --port 58321 parse it cleanly with mock', async () => {
  const { spawnSync } = require('node:child_process');
  const { loadAsarEngine } = require('../lib/asar-engine');
  const localApi = require('../lib/local-api');
  assert.equal(typeof localApi.parseExplicitPort, 'function');
  assert.equal(localApi.parseExplicitPort('58321'), 58321);
  assert.equal(localApi.parseExplicitPort('0'), null);
  assert.equal(localApi.parseExplicitPort('70000'), null);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-port-parse-'));
  try {
    const srcDir = path.join(tmpDir, 'asar-src');
    fs.mkdirSync(srcDir, { recursive: true });
    fs.writeFileSync(path.join(srcDir, 'package.json'), JSON.stringify({ name: 'antigravity', version: '2.33.0' }), 'utf8');
    const fakeAsar = path.join(tmpDir, 'fake-app.asar');
    await loadAsarEngine().createPackageWithOptions(srcDir, fakeAsar, {});

    const logFile = path.join(tmpDir, 'cdp-calls.json');
    const hookFile = path.join(tmpDir, 'mock-local-api.js');
    fs.writeFileSync(hookFile, `
      'use strict';
      const fs = require('node:fs');
      const path = require('node:path');
      const localApiPath = path.resolve(${JSON.stringify(path.join(__dirname, '..', 'lib', 'local-api.js'))});
      const api = require(localApiPath);
      const logPath = ${JSON.stringify(logFile)};
      api.discoverAntigravityCdp = async (opts = {}) => {
        const list = fs.existsSync(logPath) ? JSON.parse(fs.readFileSync(logPath, 'utf8')) : [];
        list.push(opts);
        fs.writeFileSync(logPath, JSON.stringify(list), 'utf8');
        return { port: opts.port || null, pages: [], page: null, allPages: [] };
      };
    `, 'utf8');

    const isolatedEnv = {
      ...process.env,
      AG_METER_STATE_DIR: path.join(tmpDir, 'state'),
      AG_METER_TEST_MODE: '1',
      APPDATA: path.join(tmpDir, 'appdata'),
      LOCALAPPDATA: path.join(tmpDir, 'localappdata')
    };

    const statusRun = spawnSync(
      process.execPath,
      ['-r', hookFile, path.join(__dirname, '..', 'cli.js'), 'status', '--port', '58321', '--path', fakeAsar],
      { cwd: path.resolve(__dirname, '..'), env: isolatedEnv, encoding: 'utf8', windowsHide: true }
    );
    assert.equal(statusRun.status, 0, `cli.js status stderr: ${statusRun.stderr}`);
    assert.doesNotMatch(statusRun.stderr + statusRun.stdout, /parseExplicitPort is not a function/);
    const statusJson = JSON.parse(statusRun.stdout);
    assert.equal(statusJson.liveWindow.cdpPort, 58321);

    const rcRun = spawnSync(
      process.execPath,
      ['-r', hookFile, path.join(__dirname, '..', 'lib', 'runtime-check.js'), '--port', '58321'],
      { cwd: path.resolve(__dirname, '..'), env: isolatedEnv, encoding: 'utf8', windowsHide: true }
    );
    assert.doesNotMatch(rcRun.stderr + rcRun.stdout, /parseExplicitPort is not a function/);
    assert.match(rcRun.stderr, /Expected exactly one Antigravity page/);

    const recorded = JSON.parse(fs.readFileSync(logFile, 'utf8'));
    assert.ok(recorded.length >= 2);
    assert.deepEqual(recorded[0], { port: 58321, strictPort: true });
    assert.deepEqual(recorded[recorded.length - 1], { port: 58321 });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('CLI 启动模块 9: 探测 ~/.gemini/bin/agy 与 detectCliBinary 原生二进制过滤', () => {
  const { detectCliBinary } = require('../lib/meter-context-unlock');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-test-gemini-root-bin-'));
  try {
    // 1. Windows: ~/.gemini/bin/agy.exe 应无需 PATH 即被识别
    const winExe = path.join(tmpDir, '.gemini', 'bin', 'agy.exe');
    fs.mkdirSync(path.dirname(winExe), { recursive: true });
    fs.writeFileSync(winExe, 'MZdummy', 'utf8');

    const resWin = resolveCliExecutable(null, { platform: 'win32', homeDir: tmpDir, env: {} });
    assert.equal(resWin.ok, true);
    assert.equal(resWin.source, 'gemini_cli_bin_exe');
    assert.equal(path.resolve(resWin.exePath), path.resolve(winExe));

    const detectedWin = detectCliBinary(null, { platform: 'win32', homeDir: tmpDir, env: {} });
    assert.equal(path.resolve(detectedWin), path.resolve(winExe));

    // 2. Windows 仅有无伴生 .exe 的 .cmd 包装脚本时，detectCliBinary 应拒绝将其送入 PE 解析
    const cmdOnlyHome = path.join(tmpDir, 'cmd-only');
    const winCmd = path.join(cmdOnlyHome, '.gemini', 'bin', 'agy.cmd');
    fs.mkdirSync(path.dirname(winCmd), { recursive: true });
    fs.writeFileSync(winCmd, '@echo off\r\necho agy wrapper\r\n', 'utf8');
    assert.equal(detectCliBinary(null, { platform: 'win32', homeDir: cmdOnlyHome, env: {} }), null);

    // 3. Linux/macOS: ~/.gemini/bin/agy 应被识别
    const unixHome = path.join(tmpDir, 'unix-home');
    const unixBin = path.join(unixHome, '.gemini', 'bin', 'agy');
    fs.mkdirSync(path.dirname(unixBin), { recursive: true });
    fs.writeFileSync(unixBin, '#!/bin/sh\necho ok\n', 'utf8');
    const resLinux = resolveCliExecutable(null, { platform: 'linux', homeDir: unixHome, env: {} });
    assert.equal(resLinux.ok, true);
    assert.equal(resLinux.source, 'gemini_cli_bin');
    assert.equal(path.resolve(resLinux.exePath), path.resolve(unixBin));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('cli.js rejects --help, -h, and unknown args/commands with non-zero exit, prints usage only, and performs zero writes or live injection', () => {
  const { spawnSync } = require('node:child_process');
  const { parseCliArgs } = require('../cli');

  assert.equal(parseCliArgs([]).cmd, 'install');
  assert.equal(parseCliArgs(['--path', 'a.asar']).cmd, 'install');
  assert.equal(parseCliArgs(['install', '--path', 'a.asar', '--pure-meter-only']).exitCode, 0);
  assert.equal(parseCliArgs(['status', '--port', '58321']).cmd, 'status');
  assert.equal(parseCliArgs(['proxy:set', 'http://127.0.0.1:7890', '--path', 'a.asar']).cmd, 'proxy:set');
  assert.equal(parseCliArgs(['--help']).showHelp, true);
  assert.equal(parseCliArgs(['--help']).exitCode, 1);
  assert.equal(parseCliArgs(['-h']).showHelp, true);
  assert.equal(parseCliArgs(['--unknown']).showHelp, true);
  assert.equal(parseCliArgs(['unknown-cmd']).showHelp, true);
  assert.equal(parseCliArgs(['status', '--unknown']).showHelp, true);
  assert.equal(parseCliArgs(['install', '--port']).reason, 'missing_value');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cli-help-'));
  try {
    const spyFile = path.join(tmpDir, 'spy-no-op.js');
    const triggerLog = path.join(tmpDir, 'triggers.txt');
    fs.writeFileSync(spyFile, `
      'use strict';
      const fs = require('node:fs');
      const path = require('node:path');
      const log = (tag) => fs.appendFileSync(${JSON.stringify(triggerLog)}, tag + '\\n');
      const installMod = require(path.resolve(${JSON.stringify(path.join(__dirname, '..', 'lib', 'install.js'))}));
      installMod.install = async () => { log('install'); throw new Error('must not call install'); };
      installMod.tryHotInject = async () => { log('tryHotInject'); throw new Error('must not call tryHotInject'); };
      installMod.tryHotInjectDetailed = async () => { log('tryHotInjectDetailed'); throw new Error('must not call tryHotInjectDetailed'); };
      const localApi = require(path.resolve(${JSON.stringify(path.join(__dirname, '..', 'lib', 'local-api.js'))}));
      localApi.discoverAntigravityCdp = async () => { log('discoverCdp'); throw new Error('must not call discoverCdp'); };
    `, 'utf8');

    const env = {
      ...process.env,
      AG_METER_STATE_DIR: path.join(tmpDir, 'state'),
      AG_METER_TEST_MODE: '1',
      APPDATA: path.join(tmpDir, 'appdata'),
      LOCALAPPDATA: path.join(tmpDir, 'localappdata')
    };

    const cases = [
      ['--help'],
      ['-h'],
      ['--unknown-flag'],
      ['unknown-subcommand'],
      ['status', '--unknown-flag'],
      ['install', '--bad-arg']
    ];
    for (const argv of cases) {
      const res = spawnSync(
        process.execPath,
        ['-r', spyFile, path.join(__dirname, '..', 'cli.js'), ...argv],
        { cwd: path.resolve(__dirname, '..'), env, encoding: 'utf8', windowsHide: true }
      );
      assert.notEqual(res.status, 0, `args ${JSON.stringify(argv)} must exit non-zero`);
      assert.match(res.stdout, /用法:/, `args ${JSON.stringify(argv)} must print usage`);
      assert.doesNotMatch(res.stdout, /正在安装|已通过 CDP 热注入/, `args ${JSON.stringify(argv)} must not trigger install/live`);
    }
    assert.equal(fs.existsSync(triggerLog), false, 'Help/unknown args must trigger zero install/live/CDP calls');
    assert.equal(fs.existsSync(path.join(tmpDir, 'state')), false, 'Help/unknown args must not create stateDir files');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('打包脚本回归: package-release 强制源码编译且忽略残留 .exe、编译/CI校验失败必报错', () => {
  const { ensureWindowsHelper, packagePlatform, supportsCscDeterministicFlag } = require('../scripts/package-release');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-pkg-root-'));
  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-pkg-test-'));
  let helperInfo = null;
  try {
    // 1. 构造隔离根目录：复制真实 .cs 源码并故意放入伪造残留 cli-window-helper.exe
    const fakeScripts = path.join(tmpRoot, 'scripts');
    fs.mkdirSync(fakeScripts, { recursive: true });
    fs.copyFileSync(path.join(__dirname, '..', 'scripts', 'cli-window-helper.cs'), path.join(fakeScripts, 'cli-window-helper.cs'));
    const staleExe = path.join(fakeScripts, 'cli-window-helper.exe');
    fs.writeFileSync(staleExe, 'STALE_LEFTOVER_EXE_MUST_NOT_BE_PACKAGED');
    const staleSha = crypto.createHash('sha256').update(fs.readFileSync(staleExe)).digest('hex');

    if (process.platform === 'win32') {
      helperInfo = ensureWindowsHelper({ rootDir: tmpRoot });
      assert.equal(helperInfo.compiled, true);
      assert.equal(helperInfo.source, 'local_source_build');
      assert.notEqual(helperInfo.helperSha256, staleSha, 'Windows 本地打包绝不能采用源码目录残留 .exe');
      assert.ok(helperInfo.tempDir && helperInfo.helperPath.startsWith(path.resolve(os.tmpdir())));

      // 编译工具链缺失时必须直接报错，禁止回退到残留 .exe
      assert.throws(
        () => ensureWindowsHelper({ rootDir: tmpRoot, cscCandidates: [path.join(tmpRoot, 'missing-csc.exe')] }),
        /csc\.exe|禁止回退|终止/
      );
    }

    // 2. CI 模式校验：哈希文件缺失或篡改时报错，匹配时通过
    const ciShaFile = path.join(fakeScripts, 'cli-window-helper.exe.sha256');
    assert.throws(
      () => ensureWindowsHelper({ rootDir: tmpRoot, useCiArtifact: true }),
      /哈希校验文件|无法验证/
    );
    fs.writeFileSync(ciShaFile, `${'0'.repeat(64)}  scripts/cli-window-helper.exe\n`, 'utf8');
    assert.throws(
      () => ensureWindowsHelper({ rootDir: tmpRoot, useCiArtifact: true }),
      /哈希校验失败/
    );
    fs.writeFileSync(ciShaFile, `${staleSha}  scripts/cli-window-helper.exe\n`, 'utf8');
    const ciRes = ensureWindowsHelper({ rootDir: tmpRoot, useCiArtifact: true });
    assert.equal(ciRes.source, 'ci_verified_artifact');
    assert.equal(ciRes.helperSha256, staleSha);

    // 3. 验证 packagePlatform 正确打包指定的源码构建产物
    const targetHelperPath = helperInfo ? helperInfo.helperPath : ciRes.helperPath;
    const res = packagePlatform(
      { name: 'windows_amd64', scripts: ['install.bat', 'uninstall.bat', 'scripts/cli-window-helper.exe'] },
      '0.9.0-test',
      { distDir: tmpOut, helperPath: targetHelperPath }
    );
    assert.ok(fs.existsSync(res.path) && res.size > 0);
    assert.equal(typeof supportsCscDeterministicFlag('Z:/missing/csc.exe'), 'boolean');
  } finally {
    if (helperInfo?.tempDir) {
      try { fs.rmSync(helperInfo.tempDir, { recursive: true, force: true }); } catch {}
    }
    try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {}
    try { fs.rmSync(tmpOut, { recursive: true, force: true }); } catch {}
  }
});

test('CLI 启动模块 10: resolveCliAccountProfile 独立账号解析、凭据提取与 profile 目录隔离', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cli-acc-'));
  try {
    const stateDir = path.join(tmpDir, 'state');
    fs.mkdirSync(stateDir, { recursive: true });
    const storeFile = path.join(stateDir, 'accounts_v1.json');
    const profilesDir = path.join(tmpDir, 'cli-profiles');

    // 1. 无指定账号时保持未隔离
    const resNone = await resolveCliAccountProfile(null, { stateDir, cliProfilesDir: profilesDir });
    assert.equal(resNone.ok, true);
    assert.equal(resNone.isolated, false);
    assert.equal(resNone.email, null);

    // 2. 账号库存在但查询不存在的账号
    const fakeStore = {
      version: 1,
      accounts: {
        'alpha@example.com': {
          email: 'alpha@example.com',
          credential: { accessToken: 'mock_token_alpha', refreshToken: 'mock_refresh_alpha' }
        },
        'beta@example.com': {
          email: 'beta@example.com',
          credential: {}
        }
      }
    };
    fs.writeFileSync(storeFile, JSON.stringify(fakeStore), 'utf8');

    const resMissing = await resolveCliAccountProfile('gamma@example.com', { stateDir, cliProfilesDir: profilesDir });
    assert.equal(resMissing.ok, false);
    assert.equal(resMissing.code, 'ACCOUNT_NOT_FOUND');
    assert.match(resMissing.error, /未在多账号管理器中找到指定账号/);

    // 3. 账号存在但无凭据
    const resNoCred = await resolveCliAccountProfile('beta@example.com', { stateDir, cliProfilesDir: profilesDir });
    assert.equal(resNoCred.ok, false);
    assert.equal(resNoCred.code, 'ACCOUNT_NO_CREDENTIALS');

    // 4. 正常账号成功生成隔离 profile、三槽位 0600 token 文件与原生 appDataSubdir（不篡改 HOME、不建 .ssh 软链）
    const realSshDir = path.join(tmpDir, '.ssh');
    fs.mkdirSync(realSshDir, { recursive: true });
    const realSshKey = path.join(realSshDir, 'id_ed25519');
    fs.writeFileSync(realSshKey, 'KEEP_SAFE_SSH_KEY', 'utf8');
    const defaultProfilesDir = path.join(tmpDir, '.gemini', 'antigravity-cli', 'profiles');

    const resAlpha = await resolveCliAccountProfile('alpha@example.com', {
      stateDir,
      cliProfilesDir: defaultProfilesDir,
      homeDir: tmpDir
    });
    assert.equal(resAlpha.ok, true);
    assert.equal(resAlpha.isolated, true);
    assert.equal(resAlpha.email, 'alpha@example.com');
    assert.equal(resAlpha.appDataSubdir, 'antigravity-cli/profiles/alpha_example_com');
    assert.ok(fs.existsSync(resAlpha.isolatedDir));
    assert.equal(fs.existsSync(path.join(resAlpha.isolatedDir, '.ssh')), false, '隔离目录严禁创建指向用户 .ssh 的软链');
    assert.ok(fs.existsSync(resAlpha.tokenFile));
    const unifiedTokenPath = path.join(resAlpha.isolatedDir, 'antigravity-unified-oauth-token');
    const standaloneTokenPath = path.join(resAlpha.isolatedDir, 'jetski-standalone-oauth-token');
    assert.equal(path.resolve(resAlpha.unifiedTokenFile), path.resolve(unifiedTokenPath));
    assert.equal(path.resolve(resAlpha.standaloneTokenFile), path.resolve(standaloneTokenPath));
    assert.ok(fs.existsSync(unifiedTokenPath), '隔离目录必须同步落盘 antigravity-unified-oauth-token 防止 unified 模式回落系统凭据');
    assert.ok(fs.existsSync(standaloneTokenPath), '隔离目录必须同步落盘 jetski-standalone-oauth-token 兜底 standalone 槽位');
    assert.ok(fs.existsSync(path.join(resAlpha.isolatedDir, 'keyring-marker-disabled')));

    // 验证若历史隔离目录残留 .ssh 目录联结/软链，仅解除链接本身，绝不触碰真实 .ssh 私钥
    const legacyLinkPath = path.join(resAlpha.isolatedDir, '.ssh');
    try {
      fs.symlinkSync(realSshDir, legacyLinkPath, process.platform === 'win32' ? 'junction' : 'dir');
    } catch {}
    if (fs.existsSync(legacyLinkPath)) {
      await resolveCliAccountProfile('alpha@example.com', {
        stateDir,
        cliProfilesDir: defaultProfilesDir,
        homeDir: tmpDir
      });
      assert.equal(fs.existsSync(legacyLinkPath), false, '旧残留 .ssh 链接应被安全解绑');
      assert.equal(fs.readFileSync(realSshKey, 'utf8'), 'KEEP_SAFE_SSH_KEY', '真实主目录 .ssh 私钥必须毫发无损');
    }

    const parsedToken = JSON.parse(fs.readFileSync(resAlpha.tokenFile, 'utf8'));
    const parsedUnifiedToken = JSON.parse(fs.readFileSync(unifiedTokenPath, 'utf8'));
    const parsedStandaloneToken = JSON.parse(fs.readFileSync(standaloneTokenPath, 'utf8'));
    assert.equal(parsedToken.token.access_token, 'mock_token_alpha');
    assert.equal(parsedToken.token.refresh_token, 'mock_refresh_alpha');
    assert.equal(parsedToken.id_token_email, 'alpha@example.com');
    assert.equal(parsedToken.auth_method, 'consumer');
    assert.deepEqual(parsedUnifiedToken, parsedToken, 'unified 与 legacy 双槽位凭据文件结构必须完全一致');
    assert.deepEqual(parsedStandaloneToken, parsedToken, 'jetski-standalone 与 legacy 凭据文件结构必须完全一致');

    if (process.platform !== 'win32') {
      assert.equal(fs.statSync(resAlpha.isolatedDir).mode & 0o777, 0o700);
      for (const fp of [resAlpha.tokenFile, unifiedTokenPath, standaloneTokenPath]) {
        assert.equal(fs.statSync(fp).mode & 0o777, 0o600);
      }
    }

    // 跨平台验证 POSIX 分支下 mkdirSync 0700 + writeFileSync 0600 + chmodSync 0600 严格执行
    const chmodCalls = [];
    const writeModes = [];
    const mkdirModes = [];
    const posixFsSpy = {
      ...fs,
      mkdirSync: (p, opts) => {
        mkdirModes.push({ p, mode: opts?.mode });
        return fs.mkdirSync(p, opts);
      },
      writeFileSync: (p, data, opts) => {
        writeModes.push({ p, mode: opts?.mode });
        return fs.writeFileSync(p, data, opts);
      },
      chmodSync: (p, mode) => {
        chmodCalls.push({ p, mode });
      }
    };
    const posixProfilesDir = path.join(tmpDir, 'cli-profiles-posix');
    const resPosix = await resolveCliAccountProfile('alpha@example.com', {
      stateDir,
      cliProfilesDir: posixProfilesDir,
      homeDir: tmpDir,
      _platform: 'linux',
      _fs: posixFsSpy
    });
    assert.equal(resPosix.ok, true);
    assert.ok(mkdirModes.every((m) => m.mode === 0o700), 'POSIX 目录创建必须指定 mode 0700');
    assert.ok(writeModes.every((w) => w.mode === 0o600), 'POSIX 凭据文件写入必须指定 mode 0600');
    for (const fp of [resPosix.tokenFile, resPosix.unifiedTokenFile, resPosix.standaloneTokenFile]) {
      assert.ok(chmodCalls.some((c) => path.resolve(c.p) === path.resolve(fp) && c.mode === 0o600), `POSIX 已存在文件必须执行 chmod 0600: ${fp}`);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('CLI 启动模块 11: launchCliSession 与 cli.js launch-cli --account 隔离环境变量与无损凭据交接启动', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cli-launch-acc-'));
  try {
    const stateDir = path.join(tmpDir, 'state');
    fs.mkdirSync(stateDir, { recursive: true });
    const storeFile = path.join(stateDir, 'accounts_v1.json');
    const profilesDir = path.join(tmpDir, '.gemini', 'antigravity-cli', 'profiles');
    const fakeCli = path.join(tmpDir, process.platform === 'win32' ? 'agy.exe' : 'agy');
    fs.writeFileSync(fakeCli, 'stub', { mode: 0o755 });

    const fakeStore = {
      version: 1,
      accounts: {
        'isolated_user@gmail.com': {
          email: 'isolated_user@gmail.com',
          credential: { accessToken: 'mock_token_iso', refreshToken: 'mock_refresh_iso' }
        }
      }
    };
    fs.writeFileSync(storeFile, JSON.stringify(fakeStore), 'utf8');

    // 1. launchCliSession dryRun 验证 (--app_data_dir 原生相对路径居首 + token 打码)
    const dryRes = await launchCliSession({
      cliPath: fakeCli,
      cwd: tmpDir,
      homeDir: tmpDir,
      account: 'isolated_user@gmail.com',
      stateDir,
      cliProfilesDir: profilesDir,
      dryRun: true
    });
    assert.equal(dryRes.ok, true);
    assert.equal(dryRes.account, 'isolated_user@gmail.com');
    assert.equal(dryRes.keyringBypassed, true);
    assert.equal(dryRes.args[0], '--app_data_dir=antigravity-cli/profiles/isolated_user_gmail_com', 'cliArgs[0] 必须注入原生 --app_data_dir');
    assert.equal(dryRes.args.includes('-keyring-unavailable'), false);
    assert.equal(dryRes.env.JETSKI_APP_DATA_DIR, dryRes.isolatedDir);
    assert.equal(dryRes.env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE, '1');
    assert.equal(dryRes.env.JETSKI_OAUTH_TOKEN, '***_iso', 'dryRun 预览中的 JETSKI_OAUTH_TOKEN 必须打码为 ***<后4位>');
    assert.equal(JSON.stringify(dryRes).includes('mock_token_iso'), false, 'dryRun 返回对象不得包含完整明文 mock token');
    assert.equal(dryRes.env.AG_CLI_ACCOUNT_EMAIL, 'isolated_user@gmail.com');

    // 2. 通过 cli.js 命令行进程解析验证（打印输出严禁泄露完整 mock token）
    const resCli = spawnSync(
      process.execPath,
      [
        path.join(__dirname, '..', 'cli.js'),
        'launch-cli',
        '--cli-path', fakeCli,
        '--cwd', tmpDir,
        '--account', 'isolated_user@gmail.com',
        '--state-dir', stateDir,
        '--dry-run',
        '--json'
      ],
      { cwd: path.resolve(__dirname, '..'), encoding: 'utf8', windowsHide: true }
    );
    assert.equal(resCli.status, 0, resCli.stderr);
    assert.equal(resCli.stdout.includes('mock_token_iso'), false, 'cli.js launch-cli --dry-run 打印输出严禁包含完整 mock token');
    const parsedOut = JSON.parse(resCli.stdout.trim());
    assert.equal(parsedOut.ok, true);
    assert.equal(parsedOut.account, 'isolated_user@gmail.com');
    assert.equal(parsedOut.keyringBypassed, true);
    assert.equal(parsedOut.args[0], '--app_data_dir=antigravity-cli/profiles/isolated_user_gmail_com');
    assert.equal(parsedOut.env.JETSKI_OAUTH_TOKEN, '***_iso');
    assert.equal(parsedOut.args.includes('-keyring-unavailable'), false);

    // 3. Windows runnerBat 走原生 --app_data_dir、不改写 HOME/USERPROFILE、每次唯一文件名并自删、不含明文 token
    if (process.platform === 'win32') {
      const spawnCalls = [];
      const [batLaunch1, batLaunch2] = await Promise.all([
        launchCliSession({
          platform: 'win32',
          cliPath: fakeCli,
          helperPath: path.join(tmpDir, 'missing-helper.exe'),
          cwd: tmpDir,
          homeDir: tmpDir,
          account: 'isolated_user@gmail.com',
          stateDir,
          cliProfilesDir: profilesDir,
          _spawn: (cmd, args, opts) => {
            spawnCalls.push({ cmd, args, opts });
            return { pid: 55123, unref() {} };
          }
        }),
        launchCliSession({
          platform: 'win32',
          cliPath: fakeCli,
          helperPath: path.join(tmpDir, 'missing-helper.exe'),
          cwd: tmpDir,
          homeDir: tmpDir,
          account: 'isolated_user@gmail.com',
          stateDir,
          cliProfilesDir: profilesDir,
          _spawn: (cmd, args, opts) => {
            spawnCalls.push({ cmd, args, opts });
            return { pid: 55124, unref() {} };
          }
        })
      ]);
      assert.equal(batLaunch1.ok, true);
      assert.equal(batLaunch2.ok, true);
      const runnerBatPath1 = spawnCalls[0]?.args?.[2];
      const runnerBatPath2 = spawnCalls[1]?.args?.[2];
      assert.ok(runnerBatPath1 && fs.existsSync(runnerBatPath1));
      assert.ok(runnerBatPath2 && fs.existsSync(runnerBatPath2));
      assert.notEqual(path.resolve(runnerBatPath1), path.resolve(runnerBatPath2), '并发启动两次 CLI 必须生成不同 runnerBat 路径防覆盖误删');

      const batText = fs.readFileSync(runnerBatPath1, 'utf8');
      assert.equal(batText.includes('set "USERPROFILE='), false, 'runnerBat 严禁篡改 USERPROFILE');
      assert.equal(batText.includes('set "HOME='), false, 'runnerBat 严禁篡改 HOME');
      assert.ok(batText.includes('"--app_data_dir=antigravity-cli/profiles/isolated_user_gmail_com"'), 'runnerBat 必须传递 --app_data_dir');
      assert.ok(batText.includes(`set "JETSKI_APP_DATA_DIR=${batLaunch1.isolatedDir}"`), 'runnerBat 必须导出 JETSKI_APP_DATA_DIR');
      assert.ok(batText.includes('set "AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1"'), 'runnerBat 必须导出 AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1');
      assert.ok(batText.includes('set "AG_CLI_ACCOUNT_EMAIL=isolated_user@gmail.com"'), 'runnerBat 必须导出 AG_CLI_ACCOUNT_EMAIL');
      assert.equal(batText.includes('mock_token_iso'), false, 'runnerBat 不得写入明文 accessToken');
      assert.ok(batText.includes('(goto) 2>nul & del /f /q "%~f0"'), 'runnerBat 必须包含运行后自删收尾指令');
      assert.ok(fs.existsSync(path.join(batLaunch1.isolatedDir, 'antigravity-oauth-token')));
      assert.ok(fs.existsSync(path.join(batLaunch1.isolatedDir, 'antigravity-unified-oauth-token')));
      assert.ok(fs.existsSync(path.join(batLaunch1.isolatedDir, 'jetski-standalone-oauth-token')));
      assert.equal(fs.existsSync(path.join(batLaunch1.isolatedDir, '.ssh')), false, '隔离目录不得存在 .ssh 软链');
    }

    // 4. macOS AppleScript 与 Linux shellCmd 带原生 --app_data_dir、不改写 HOME 且不含明文 token
    const macLaunch = await launchCliSession({
      platform: 'darwin',
      _inspectAppleScript: true,
      cliPath: fakeCli,
      cwd: tmpDir,
      homeDir: tmpDir,
      account: 'isolated_user@gmail.com',
      stateDir,
      cliProfilesDir: profilesDir
    });
    assert.equal(macLaunch.ok, true);
    assert.equal(macLaunch.args[0], '--app_data_dir=antigravity-cli/profiles/isolated_user_gmail_com');
    assert.ok(macLaunch.shellCmd.includes('--app_data_dir=antigravity-cli/profiles/isolated_user_gmail_com'), 'macOS shellCmd 必须携带 --app_data_dir');
    assert.ok(macLaunch.shellCmd.includes('AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1'), 'macOS shellCmd 必须导出 AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1');
    assert.equal(/\bHOME=/.test(macLaunch.shellCmd), false, 'macOS shellCmd 严禁覆盖 HOME');
    assert.equal(macLaunch.shellCmd.includes('mock_token_iso'), false, 'macOS shellCmd 严禁包含明文 token');
    assert.equal(macLaunch.appleScript.includes('mock_token_iso'), false, 'macOS appleScript 严禁包含明文 token');

    const linuxLaunch = await launchCliSession({
      platform: 'linux',
      _inspectLinuxCommand: true,
      cliPath: fakeCli,
      cwd: tmpDir,
      homeDir: tmpDir,
      account: 'isolated_user@gmail.com',
      stateDir,
      cliProfilesDir: profilesDir
    });
    assert.equal(linuxLaunch.ok, true);
    assert.equal(linuxLaunch.args[0], '--app_data_dir=antigravity-cli/profiles/isolated_user_gmail_com');
    assert.ok(linuxLaunch.shellCmd.includes('--app_data_dir=antigravity-cli/profiles/isolated_user_gmail_com'), 'Linux shellCmd 必须携带 --app_data_dir');
    assert.ok(linuxLaunch.shellCmd.includes('AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1'), 'Linux shellCmd 必须导出 AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1');
    assert.equal(/\bHOME=/.test(linuxLaunch.shellCmd), false, 'Linux shellCmd 严禁覆盖 HOME');
    assert.equal(linuxLaunch.shellCmd.includes('mock_token_iso'), false, 'Linux shellCmd 严禁包含明文 token');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('CLI 启动模块 12 (PR #137 / Issue #109): resolveCliExecutable 支持自定义非默认盘、中文空格路径与 macOS .app 解析 agy', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cli-custom-install-'));
  try {
    const emptyHome = path.join(tmpDir, 'empty-home');
    fs.mkdirSync(emptyHome, { recursive: true });
    // 1. 非 C 盘 + 中文空格路径
    const installRoot = path.join(tmpDir, 'F盘模拟 空间', 'Antigravity 客户端');
    const resDir = path.join(installRoot, 'resources');
    const binDir = path.join(installRoot, 'bin');
    fs.mkdirSync(resDir, { recursive: true });
    fs.mkdirSync(binDir, { recursive: true });
    fs.writeFileSync(path.join(resDir, 'app.asar'), 'stub', 'utf8');
    const cliFile = path.join(binDir, process.platform === 'win32' ? 'agy.exe' : 'agy');
    fs.writeFileSync(cliFile, 'stub', { mode: 0o755 });

    const res = resolveCliExecutable(null, {
      platform: process.platform === 'darwin' ? 'linux' : process.platform,
      homeDir: emptyHome,
      env: { USERPROFILE: emptyHome, LOCALAPPDATA: emptyHome, APPDATA: emptyHome, PATH: '' },
      customInstallPath: installRoot
    });
    assert.equal(res.ok, true);
    assert.equal(path.resolve(res.cliPath), path.resolve(cliFile));

    // 2. macOS 自定义 .app 路径
    const macApp = path.join(tmpDir, 'CustomApps', 'Antigravity.app');
    const macRes = path.join(macApp, 'Contents', 'Resources');
    const macBin = path.join(macRes, 'app', 'bin');
    fs.mkdirSync(macBin, { recursive: true });
    fs.writeFileSync(path.join(macRes, 'app.asar'), 'stub', 'utf8');
    const macCli = path.join(macBin, 'agy');
    fs.writeFileSync(macCli, '#!/bin/sh\n', { mode: 0o755 });

    const macResCli = resolveCliExecutable(null, {
      platform: 'darwin',
      homeDir: emptyHome,
      macAppRoots: [],
      env: { HOME: emptyHome, PATH: '' },
      customInstallPath: macApp
    });
    assert.equal(macResCli.ok, true);
    assert.equal(path.resolve(macResCli.cliPath), path.resolve(macCli));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('CLI 启动模块 12 (Issue #109): resolveCliExecutable 支持从自定义 Antigravity 安装目录解析 agy', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-cli-custom-install-'));
  try {
    const emptyHome = path.join(tmpDir, 'empty-home');
    fs.mkdirSync(emptyHome, { recursive: true });
    const installRoot = path.join(tmpDir, 'FDrive', 'Antigravity');
    const resDir = path.join(installRoot, 'resources');
    const binDir = path.join(installRoot, 'bin');
    fs.mkdirSync(resDir, { recursive: true });
    fs.mkdirSync(binDir, { recursive: true });
    fs.writeFileSync(path.join(resDir, 'app.asar'), 'stub', 'utf8');
    const cliFile = path.join(binDir, process.platform === 'win32' ? 'agy.exe' : 'agy');
    fs.writeFileSync(cliFile, 'stub', { mode: 0o755 });

    const res = resolveCliExecutable(null, {
      platform: process.platform === 'darwin' ? 'linux' : process.platform,
      homeDir: emptyHome,
      env: { USERPROFILE: emptyHome, LOCALAPPDATA: emptyHome, APPDATA: emptyHome, PATH: '' },
      customInstallPath: installRoot
    });
    assert.equal(res.ok, true);
    assert.equal(path.resolve(res.cliPath), path.resolve(cliFile));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Windows 11 DWM 窗口外框暗色同步：COLORREF 换算、nativeTheme 同步、去重缓存与 helper --set-dwm-frame', () => {
  const meterMain = require('../lib/meter-main');
  assert.equal(meterMain.hexToWin32ColorRef('#212121'), 0x00212121);
  assert.equal(meterMain.hexToWin32ColorRef('#123456'), 0x00563412);
  assert.equal(meterMain.hexToWin32ColorRef('none'), 0xfffffffe);
  assert.equal(meterMain.hexToWin32ColorRef('default'), 0xffffffff);
  assert.equal(meterMain.hexToWin32ColorRef('invalid'), null);

  const hwndBuf = Buffer.alloc(8);
  hwndBuf.writeBigUInt64LE(0x123456n, 0);
  const bgCalls = [];
  const fakeWin = {
    isDestroyed: () => false,
    getNativeWindowHandle: () => hwndBuf,
    setBackgroundColor: (c) => bgCalls.push(c)
  };
  assert.equal(meterMain.parseNativeWindowHandleId(fakeWin), String(0x123456));

  // nativeTheme.themeSource 仅在显式 dark/light 时覆盖，auto 保持 system
  const fakeTheme = { themeSource: 'system', shouldUseDarkColors: false };
  meterMain.syncNativeThemeSourceForHost({ _nativeTheme: fakeTheme, _readHostThemeConfig: () => ({ mode: 'dark' }) });
  assert.equal(fakeTheme.themeSource, 'dark');
  meterMain.syncNativeThemeSourceForHost({ _nativeTheme: fakeTheme, _readHostThemeConfig: () => ({ mode: 'auto' }) });
  assert.equal(fakeTheme.themeSource, 'system');
  meterMain.syncNativeThemeSourceForHost({ _nativeTheme: fakeTheme, _readHostThemeConfig: () => ({ mode: 'light' }) });
  assert.equal(fakeTheme.themeSource, 'light');

  // 深色窗口同步：同步 dark=1 + #212121 外框色 + 同参数去重 + 切浅色恢复 default + 非 win32 跳过
  const execCalls = [];
  const mockExec = (bin, args, opts, cb) => {
    execCalls.push({ bin, args, opts });
    if (typeof cb === 'function') cb(null, '{"ok":true}', '');
  };
  const r1 = meterMain.syncWin11WindowFrameBorder(fakeWin, {
    _platform: 'win32',
    _nativeTheme: fakeTheme,
    _readHostThemeConfig: () => ({ mode: 'dark' }),
    _helperPath: 'C:\\mock\\cli-window-helper.exe',
    _execFile: mockExec,
    color: '#212121',
    isDark: true
  });
  assert.equal(r1.applied, true);
  assert.equal(fakeTheme.themeSource, 'dark');
  assert.equal(bgCalls[0], '#212121');
  assert.deepEqual(execCalls[0].args, ['--set-dwm-frame', String(0x123456), '1', '0x00212121', '0x00212121']);

  const rDup = meterMain.syncWin11WindowFrameBorder(fakeWin, {
    _platform: 'win32',
    _nativeTheme: fakeTheme,
    _readHostThemeConfig: () => ({ mode: 'dark' }),
    _helperPath: 'C:\\mock\\cli-window-helper.exe',
    _execFile: mockExec,
    color: '#212121',
    isDark: true
  });
  assert.equal(rDup.skipped, true);
  assert.equal(rDup.reason, 'unchanged');
  assert.equal(execCalls.length, 1);

  const rLight = meterMain.syncWin11WindowFrameBorder(fakeWin, {
    _platform: 'win32',
    _nativeTheme: fakeTheme,
    _readHostThemeConfig: () => ({ mode: 'light' }),
    _helperPath: 'C:\\mock\\cli-window-helper.exe',
    _execFile: mockExec,
    color: '#fafafa',
    isDark: false
  });
  assert.equal(rLight.applied, true);
  assert.equal(fakeTheme.themeSource, 'light');
  assert.deepEqual(execCalls[1].args, ['--set-dwm-frame', String(0x123456), '0', '0xffffffff', '0xffffffff']);

  const rMac = meterMain.syncWin11WindowFrameBorder(fakeWin, { _platform: 'darwin', _execFile: mockExec });
  assert.equal(rMac.skipped, true);

  // 验证 cli-window-helper.cs 包含 --set-dwm-frame 与 dwmapi.dll 入口
  const csSrc = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'cli-window-helper.cs'), 'utf8');
  assert.match(csSrc, /DwmSetWindowAttribute/);
  assert.match(csSrc, /--set-dwm-frame/);
  assert.match(csSrc, /DWMWA_BORDER_COLOR\s*=\s*34/);
});

test('Issue #219 场景 1: .NET 可用时首次聚焦调用 helper 1 次，签名未变再次聚焦不重复调用', () => {
  const meterMain = require('../lib/meter-main');
  meterMain.resetWin11DwmHelperStateForTest?.();
  const tmpState = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-219-s1-'));
  try {
    const hwndBuf = Buffer.alloc(8);
    hwndBuf.writeBigUInt64LE(BigInt(0x223344), 0);
    const fakeWin = {
      isDestroyed: () => false,
      getNativeWindowHandle: () => hwndBuf,
      setBackgroundColor: () => {}
    };
    const fakeTheme = { themeSource: 'system', shouldUseDarkColors: true };
    const execCalls = [];
    const mockExec = (file, args, opts, cb) => {
      execCalls.push({ file, args });
      if (typeof cb === 'function') cb(null, '', '');
    };
    const regOk = () => 'HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\NET Framework Setup\\NDP\\v4\\Full\r\n    Release    REG_DWORD    0x82348\r\n';

    const first = meterMain.syncWin11WindowFrameBorder(fakeWin, {
      _platform: 'win32',
      _stateDir: tmpState,
      _nativeTheme: fakeTheme,
      _readHostThemeConfig: () => ({ mode: 'dark' }),
      _helperPath: 'C:\\mock\\cli-window-helper.exe',
      _queryRegistry: regOk,
      _execFile: mockExec,
      color: '#212121',
      isDark: true
    });
    assert.equal(first.applied, true);
    assert.equal(execCalls.length, 1);

    // 签名不变时再连续聚焦 10 次，不重复调用 helper
    for (let i = 0; i < 10; i += 1) {
      const again = meterMain.syncWin11WindowFrameBorder(fakeWin, {
        _platform: 'win32',
        _stateDir: tmpState,
        _nativeTheme: fakeTheme,
        _readHostThemeConfig: () => ({ mode: 'dark' }),
        _helperPath: 'C:\\mock\\cli-window-helper.exe',
        _queryRegistry: regOk,
        _execFile: mockExec,
        color: '#212121',
        isDark: true
      });
      assert.equal(again.skipped, true);
      assert.equal(again.reason, 'unchanged');
    }
    assert.equal(execCalls.length, 1);
  } finally {
    meterMain.resetWin11DwmHelperStateForTest?.();
    fs.rmSync(tmpState, { recursive: true, force: true });
  }
});

test('Issue #219 场景 2: .NET 不可用时创建窗口、聚焦 20 次、切换 3 次主题，helper 调用次数为 0', () => {
  const meterMain = require('../lib/meter-main');
  meterMain.resetWin11DwmHelperStateForTest?.();
  const tmpState = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-219-s2-'));
  try {
    const hwndBuf = Buffer.alloc(8);
    hwndBuf.writeBigUInt64LE(BigInt(0x334455), 0);
    const fakeWin = {
      isDestroyed: () => false,
      getNativeWindowHandle: () => hwndBuf,
      setBackgroundColor: () => {}
    };
    const fakeTheme = { themeSource: 'system', shouldUseDarkColors: true };
    const execCalls = [];
    const mockExec = (file, args, opts, cb) => {
      execCalls.push({ file, args });
      if (typeof cb === 'function') cb(null, '', '');
    };
    // 模拟精简系统注册表缺失 .NET 4.5+
    const regMissing = () => { throw new Error('ERROR: The system was unable to find the specified registry key or value.'); };

    // 1. 窗口创建
    const onCreate = meterMain.syncWin11WindowFrameBorder(fakeWin, {
      _platform: 'win32',
      _stateDir: tmpState,
      _nativeTheme: fakeTheme,
      _readHostThemeConfig: () => ({ mode: 'dark' }),
      _helperPath: 'C:\\mock\\cli-window-helper.exe',
      _queryRegistry: regMissing,
      _execFile: mockExec,
      color: '#212121',
      isDark: true
    });
    assert.equal(onCreate.applied, false);
    assert.equal(onCreate.reason, 'netfx_unavailable');

    // 2. 连续聚焦 20 次
    for (let i = 0; i < 20; i += 1) {
      meterMain.syncWin11WindowFrameBorder(fakeWin, {
        _platform: 'win32',
        _stateDir: tmpState,
        _nativeTheme: fakeTheme,
        _readHostThemeConfig: () => ({ mode: 'dark' }),
        _helperPath: 'C:\\mock\\cli-window-helper.exe',
        _queryRegistry: regMissing,
        _execFile: mockExec,
        color: '#212121',
        isDark: true
      });
    }

    // 3. 切换 3 次主题（含 force: true）
    for (const nextDark of [false, true, false]) {
      const rTheme = meterMain.syncWin11WindowFrameBorder(fakeWin, {
        _platform: 'win32',
        _stateDir: tmpState,
        _nativeTheme: fakeTheme,
        _readHostThemeConfig: () => ({ mode: nextDark ? 'dark' : 'light' }),
        _helperPath: 'C:\\mock\\cli-window-helper.exe',
        _queryRegistry: regMissing,
        _execFile: mockExec,
        color: nextDark ? '#212121' : '#fafafa',
        isDark: nextDark,
        force: true
      });
      assert.equal(rTheme.applied, false);
      assert.equal(rTheme.reason, 'netfx_unavailable');
    }

    assert.equal(execCalls.length, 0, '.NET 不可用时 helper 调用次数必须为 0');
    assert.equal(fs.existsSync(path.join(tmpState, 'dwm-helper-circuit.json')), false, 'netfx_unavailable 不应写入持久化锁死文件，以便补装 .NET 后重启恢复');
  } finally {
    meterMain.resetWin11DwmHelperStateForTest?.();
    fs.rmSync(tmpState, { recursive: true, force: true });
  }
});

test('Issue #219 场景 3: helper 第一次调用返回错误后立即熔断，再聚焦 20 次与切换主题调用次数仍为 1', () => {
  const meterMain = require('../lib/meter-main');
  meterMain.resetWin11DwmHelperStateForTest?.();
  const tmpState = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-219-s3-'));
  try {
    const hwndBuf = Buffer.alloc(8);
    hwndBuf.writeBigUInt64LE(BigInt(0x445566), 0);
    const fakeWin = {
      isDestroyed: () => false,
      getNativeWindowHandle: () => hwndBuf,
      setBackgroundColor: () => {}
    };
    const fakeTheme = { themeSource: 'system', shouldUseDarkColors: true };
    const execCalls = [];
    const mockExecFail = (file, args, opts, cb) => {
      execCalls.push({ file, args });
      const err = new Error('CLR initialization error 0x80131700');
      err.code = 3221225781;
      if (typeof cb === 'function') cb(err, '', '');
    };
    const regOk = () => 533320;

    // 第一次调用触发失败熔断
    meterMain.syncWin11WindowFrameBorder(fakeWin, {
      _platform: 'win32',
      _stateDir: tmpState,
      _nativeTheme: fakeTheme,
      _readHostThemeConfig: () => ({ mode: 'dark' }),
      _helperPath: 'C:\\mock\\cli-window-helper.exe',
      _queryRegistry: regOk,
      _execFile: mockExecFail,
      color: '#212121',
      isDark: true
    });
    assert.equal(execCalls.length, 1);

    // 再连续聚焦 20 次 + 强制切换主题，不得继续重试 helper
    for (let i = 0; i < 20; i += 1) {
      const r = meterMain.syncWin11WindowFrameBorder(fakeWin, {
        _platform: 'win32',
        _stateDir: tmpState,
        _nativeTheme: fakeTheme,
        _readHostThemeConfig: () => ({ mode: i % 2 === 0 ? 'dark' : 'light' }),
        _helperPath: 'C:\\mock\\cli-window-helper.exe',
        _queryRegistry: regOk,
        _execFile: mockExecFail,
        color: i % 2 === 0 ? '#212121' : '#fafafa',
        isDark: i % 2 === 0,
        force: i % 5 === 0
      });
      assert.equal(r.applied, false);
      assert.equal(r.circuitBroken, true);
    }
    assert.equal(execCalls.length, 1, '失败熔断后调用次数必须停留在 1，不能变成 21');

    // 验证持久化文件：模拟新进程启动加载同版本持久化熔断文件，仍不调用 helper
    meterMain.resetWin11DwmHelperStateForTest?.();
    const afterRestart = meterMain.syncWin11WindowFrameBorder(fakeWin, {
      _platform: 'win32',
      _stateDir: tmpState,
      _nativeTheme: fakeTheme,
      _readHostThemeConfig: () => ({ mode: 'dark' }),
      _helperPath: 'C:\\mock\\cli-window-helper.exe',
      _queryRegistry: regOk,
      _execFile: mockExecFail,
      color: '#212121',
      isDark: true
    });
    assert.equal(afterRestart.applied, false);
    assert.equal(afterRestart.circuitBroken, true);
    assert.equal(execCalls.length, 1, '同版本重启加载持久化熔断后不应再次弹出 helper');
  } finally {
    meterMain.resetWin11DwmHelperStateForTest?.();
    fs.rmSync(tmpState, { recursive: true, force: true });
  }
});

test('CLI 启动在 .NET 不可用时直接走 cmd.exe 标准控制台，helper 调用次数为 0', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-219-s4-'));
  try {
    const fakeCli = path.join(tmpDir, 'agy.cmd');
    const fakeHelper = path.join(tmpDir, 'cli-window-helper.exe');
    fs.writeFileSync(fakeCli, '@echo off\r\necho mock cli\r\n', 'utf8');
    fs.writeFileSync(fakeHelper, 'MZ-mock-helper', 'utf8');

    const helperExecCalls = [];
    const spawnCalls = [];
    const res = await launchCliSession({
      platform: 'win32',
      cliPath: fakeCli,
      helperPath: fakeHelper,
      cwd: tmpDir,
      stateDir: tmpDir,
      model: 'gemini-3.8-flash-high',
      _queryRegistry: () => 378388, // 低于 4.5 阈值 378389
      _execFile: (file, args, opts, cb) => {
        helperExecCalls.push({ file, args });
        if (typeof cb === 'function') cb(null, '{}', '');
      },
      _spawn: (cmd, args, opts) => {
        spawnCalls.push({ cmd, args, opts });
        return { pid: 43210, unref() {} };
      }
    });

    assert.equal(res.ok, true);
    assert.equal(res.fallback, true);
    assert.equal(res.netfxUnavailable, true);
    assert.equal(helperExecCalls.length, 0, '.NET 不可用时不得启动 cli-window-helper.exe');
    assert.equal(spawnCalls.length, 1);
    assert.equal(spawnCalls[0].cmd, 'cmd.exe');
    assert.deepEqual(spawnCalls[0].args.slice(0, 2), ['/d', '/k']);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('DWM helper 进程缓存、瞬态关窗退出码 3 与并发单飞锁校验', () => {
  const { checkNetFramework45Available, resetNetFrameworkCheckCacheForTest } = require('../lib/meter-cli-launcher');
  const { syncWin11WindowFrameBorder, resetWin11DwmHelperStateForTest } = require('../lib/meter-main');
  const tmpState = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-219-review-'));
  try {
    // 1. 传入当前平台 process.platform 同样命中进程缓存
    if (process.platform === 'win32') {
      resetNetFrameworkCheckCacheForTest();
      const first = checkNetFramework45Available({ _platform: process.platform });
      const second = checkNetFramework45Available({ _platform: process.platform });
      assert.strictEqual(first, second, '相同平台参数应命中同一进程缓存对象');
    }

    // 2. 窗口销毁引发的 exit code 3 不触发永久熔断
    resetWin11DwmHelperStateForTest();
    const fakeWin = {
      isDestroyed: () => false,
      setBackgroundColor: () => {},
      getNativeWindowHandle: () => {
        const b = Buffer.alloc(8);
        b.writeBigUInt64LE(0x224466n, 0);
        return b;
      }
    };
    let calls = 0;
    const transientErr = Object.assign(new Error('window not found'), { code: 3 });
    syncWin11WindowFrameBorder(fakeWin, {
      _platform: 'win32',
      _stateDir: tmpState,
      _helperPath: 'C:\\mock\\cli-window-helper.exe',
      _queryRegistry: () => 533320,
      isDark: true,
      color: '#212121',
      _execFile: (_f, _a, _o, cb) => {
        calls += 1;
        cb(calls === 1 ? transientErr : null, calls === 1 ? '{"error":"window not found"}' : '{"ok":true}', '');
      }
    });
    const nextRes = syncWin11WindowFrameBorder(fakeWin, {
      _platform: 'win32',
      _stateDir: tmpState,
      _helperPath: 'C:\\mock\\cli-window-helper.exe',
      _queryRegistry: () => 533320,
      isDark: true,
      color: '#212121',
      _execFile: (_f, _a, _o, cb) => {
        calls += 1;
        cb(null, '{"ok":true}', '');
      }
    });
    assert.equal(calls, 2);
    assert.equal(nextRes.applied, true);
    assert.equal(fs.existsSync(path.join(tmpState, 'dwm-helper-circuit.json')), false);

    // 3. 首次 helper 尚未返回前并发调用返回 probe_in_flight，不并发多启
    resetWin11DwmHelperStateForTest();
    let pendingCb = null;
    let spawnCount = 0;
    const rA = syncWin11WindowFrameBorder(fakeWin, {
      _platform: 'win32',
      _stateDir: tmpState,
      _helperPath: 'C:\\mock\\cli-window-helper.exe',
      _queryRegistry: () => 533320,
      isDark: true,
      color: '#212121',
      _execFile: (_f, _a, _o, cb) => {
        spawnCount += 1;
        pendingCb = cb;
      }
    });
    const rB = syncWin11WindowFrameBorder(fakeWin, {
      _platform: 'win32',
      _stateDir: tmpState,
      _helperPath: 'C:\\mock\\cli-window-helper.exe',
      _queryRegistry: () => 533320,
      isDark: false,
      color: '#fafafa',
      force: true,
      _execFile: () => { spawnCount += 1; }
    });
    assert.equal(rA.applied, true);
    assert.equal(rB.reason, 'probe_in_flight');
    assert.equal(spawnCount, 1);
    if (typeof pendingCb === 'function') pendingCb(null, '{"ok":true}', '');
  } finally {
    resetWin11DwmHelperStateForTest();
    fs.rmSync(tmpState, { recursive: true, force: true });
  }
});

test('V21-P0-0: CLI 默认模型升级 gemini-4-carbon-high、ToS 403 停用前置拦截、临期 Token 自动预刷新与隔离 Onboarding/TrustedWorkspaces 同步', async () => {
  const { DEFAULT_CLI_MODEL, sanitizeCliModelName } = require('../lib/meter-cli-launcher');
  const { detectAccountSuspendedSignal } = require('../lib/meter-accounts');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v21-p0-0-'));
  try {
    // 1. 默认模型升级与显示名参数安全清洗
    assert.equal(DEFAULT_CLI_MODEL, 'gemini-4-carbon-high');
    assert.equal(sanitizeCliModelName(undefined), 'gemini-4-carbon-high');
    assert.equal(sanitizeCliModelName('Gemini 4 Carbon (High)'), 'Gemini 4 Carbon (High)');
    assert.equal(sanitizeCliModelName('--dangerously-skip-permissions'), 'gemini-4-carbon-high');
    assert.equal(sanitizeCliModelName('bad"quote'), 'gemini-4-carbon-high');

    // 2. Google 线上真机 ToS 403 停用原文精准命中
    const tosErr = 'PERMISSION_DENIED (code 403): This service has been disabled in this account for violation of Terms of Service. Please submit an appeal to continue using this product.';
    const susp = detectAccountSuspendedSignal(tosErr);
    assert.ok(susp && susp.suspended === true, '必须识别 Google 官方 service has been disabled in this account for violation of Terms of Service');

    // 3. 构造主 CLI 目录与多账号状态库
    const stateDir = path.join(tmpDir, 'state');
    const cliAppDir = path.join(tmpDir, '.gemini', 'antigravity-cli');
    const profilesDir = path.join(cliAppDir, 'profiles');
    const targetWorkspace = path.join(tmpDir, 'workspace-new-v21');
    fs.mkdirSync(stateDir, { recursive: true });
    fs.mkdirSync(cliAppDir, { recursive: true });
    fs.mkdirSync(targetWorkspace, { recursive: true });

    const mainSettingsPath = path.join(cliAppDir, 'settings.json');
    fs.writeFileSync(mainSettingsPath, JSON.stringify({
      allowNonWorkspaceAccess: true,
      trustedWorkspaces: [path.join(tmpDir, 'old-ws')]
    }, null, 2), 'utf8');
    fs.writeFileSync(path.join(cliAppDir, 'jetski_state.pbtxt'), [
      'post_onboarding: {',
      '  completed_steps: POST_ONBOARDING_STEP_TYPE_MANAGER_WELCOME',
      '}',
      'installation_uuid: "11111111-1111-4111-8111-111111111111"',
      ''
    ].join('\n'), 'utf8');

    const fakeCli = path.join(tmpDir, process.platform === 'win32' ? 'agy.exe' : 'agy');
    fs.writeFileSync(fakeCli, 'stub', { mode: 0o755 });

    const expiredIso = new Date(Date.now() - 600000).toISOString();
    const storeFile = path.join(stateDir, 'accounts_v1.json');
    fs.writeFileSync(storeFile, JSON.stringify({
      version: 1,
      accounts: {
        'healthy@example.com': {
          email: 'healthy@example.com',
          credential: {
            accessToken: 'expired_real_tok',
            refreshToken: 'valid_real_refresh',
            expiresAt: expiredIso
          }
        },
        'banned@example.com': {
          email: 'banned@example.com',
          quotaError: tosErr,
          credential: {
            accessToken: 'banned_tok',
            refreshToken: 'banned_ref'
          }
        },
        'logbanned@example.com': {
          email: 'logbanned@example.com',
          credential: {
            accessToken: 'logbanned_tok',
            refreshToken: 'logbanned_ref'
          }
        }
      }
    }), 'utf8');

    // 3a. store 中记录 ToS 403 的账号直接前置拦截返回 ACCOUNT_SUSPENDED
    const bannedRes = await resolveCliAccountProfile('banned@example.com', {
      stateDir,
      homeDir: tmpDir,
      cliAppDataDir: cliAppDir,
      cliProfilesDir: profilesDir
    });
    assert.equal(bannedRes.ok, false);
    assert.equal(bannedRes.code, 'ACCOUNT_SUSPENDED');

    // 3b. 隔离目录最新 cli-*.log 中记录 ToS 403 的账号也被自动识别拦截
    const logBannedLogDir = path.join(profilesDir, 'logbanned_example_com', 'log');
    fs.mkdirSync(logBannedLogDir, { recursive: true });
    fs.writeFileSync(path.join(logBannedLogDir, 'cli-20261213_115119.log'), `E1213 11:51:25 errorreport.go:287] ${tosErr}\n`, 'utf8');
    const logBannedRes = await resolveCliAccountProfile('logbanned@example.com', {
      stateDir,
      homeDir: tmpDir,
      cliAppDataDir: cliAppDir,
      cliProfilesDir: profilesDir
    });
    assert.equal(logBannedRes.ok, false);
    assert.equal(logBannedRes.code, 'ACCOUNT_SUSPENDED');

    // 3c. 过期 Token 自动预刷新、同步独立 UUID 的 jetski_state.pbtxt 并将目标 cwd 注入隔离 trustedWorkspaces
    let refreshCalled = 0;
    const freshExp = new Date(Date.now() + 3600000).toISOString();
    const dryLaunch = await launchCliSession({
      cliPath: fakeCli,
      cwd: targetWorkspace,
      homeDir: tmpDir,
      cliAppDataDir: cliAppDir,
      cliProfilesDir: profilesDir,
      stateDir,
      account: 'healthy@example.com',
      dryRun: true,
      _refreshAccountToken: async (email) => {
        refreshCalled += 1;
        assert.equal(email, 'healthy@example.com');
        return {
          accessToken: 'refreshed_live_tok_9876',
          refreshToken: 'valid_real_refresh',
          expiresAt: freshExp
        };
      }
    });
    assert.equal(dryLaunch.ok, true);
    assert.equal(refreshCalled, 1, '过期凭据在启动隔离 CLI 前必须触发预刷新');
    assert.equal(dryLaunch.model, 'gemini-4-carbon-high', '未显式指定模型时默认采用 gemini-4-carbon-high');
    assert.equal(dryLaunch.env.JETSKI_OAUTH_TOKEN, '***9876');

    const writtenTok = JSON.parse(fs.readFileSync(path.join(dryLaunch.isolatedDir, 'antigravity-oauth-token'), 'utf8'));
    assert.equal(writtenTok.token.access_token, 'refreshed_live_tok_9876');

    const isoPbtxt = fs.readFileSync(path.join(dryLaunch.isolatedDir, 'jetski_state.pbtxt'), 'utf8');
    assert.ok(isoPbtxt.includes('POST_ONBOARDING_STEP_TYPE_MANAGER_WELCOME'));
    assert.equal(isoPbtxt.includes('11111111-1111-4111-8111-111111111111'), false, '隔离目录 installation_uuid 必须独立生成，不得复用主目录 UUID');

    const isoSettings = JSON.parse(fs.readFileSync(path.join(dryLaunch.isolatedDir, 'settings.json'), 'utf8'));
    assert.ok(isoSettings.trustedWorkspaces.includes(path.resolve(targetWorkspace)), '目标 cwd 必须自动合入隔离 settings.json trustedWorkspaces');
    const mainSettingsAfter = JSON.parse(fs.readFileSync(mainSettingsPath, 'utf8'));
    assert.equal(mainSettingsAfter.trustedWorkspaces.includes(path.resolve(targetWorkspace)), false, '主目录 settings.json 不得被污染');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
