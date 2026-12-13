'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  LABEL,
  resolveAutostartTarget,
  resolveNodePath,
  buildWatchArgs,
  buildLaunchAgentPlist,
  needsLaunchAgentPlistUpgrade,
  upgradeLegacyLaunchAgentPlist,
  buildWindowsRunCommand,
  readLaunchAgentProgramArguments,
  getAutostartStatus,
  enableAutostart,
  disableAutostart
} = require('../lib/autostart');

function makeExecStub(responses = {}) {
  const calls = [];
  const exec = (file, args) => {
    calls.push([file, ...args]);
    const key = `${file} ${args[0] || ''}`.trim();
    if (responses[key] !== undefined) {
      if (responses[key] instanceof Error) throw responses[key];
      return responses[key];
    }
    return '';
  };
  return { exec, calls };
}

test('autostart 1: 目标路径按平台解析，Linux 标记为 unsupported', () => {
  const mac = resolveAutostartTarget({ platform: 'darwin', homeDir: '/tmp/home' });
  assert.equal(mac.kind, 'launchagent');
  assert.equal(mac.file, path.join('/tmp/home', 'Library', 'LaunchAgents', `${LABEL}.plist`));

  const win = resolveAutostartTarget({ platform: 'win32', homeDir: '/tmp/home' });
  assert.equal(win.kind, 'run-key');

  const linux = resolveAutostartTarget({ platform: 'linux', homeDir: '/tmp/home' });
  assert.equal(linux.kind, 'unsupported');
});

test('autostart 2: watch 参数只在显式指定端口时携带 --port', () => {
  const base = buildWatchArgs({ scriptPath: '/opt/app/cli.js' });
  assert.deepEqual(base, ['/opt/app/cli.js', 'watch']);
  const withPort = buildWatchArgs({ scriptPath: '/opt/app/cli.js', port: 58322 });
  assert.deepEqual(withPort, ['/opt/app/cli.js', 'watch', '--port', '58322']);
});

test('autostart 2b: node 路径优先取稳定符号路径，显式传入时原样返回', () => {
  assert.equal(resolveNodePath('/custom/node'), '/custom/node');
  const auto = resolveNodePath();
  assert.equal(typeof auto, 'string');
  assert.ok(auto.endsWith('node') || auto.endsWith('node.exe'));
});

test('autostart 3: LaunchAgent plist 结构正确并转义特殊字符', () => {
  const plist = buildLaunchAgentPlist({
    nodePath: '/opt/node & co/bin/node',
    scriptPath: '/Users/a<b>/cli.js',
    port: 58322,
    homeDir: '/tmp/home',
    logPath: '/tmp/home/Library/Logs/ag.log'
  });
  assert.match(plist, /<key>Label<\/key>\s*<string>com\.elviscjn\.antigravity-context-meter<\/string>/);
  assert.match(plist, /<key>RunAtLoad<\/key>\s*<true\/>/);
  assert.match(plist, /<key>KeepAlive<\/key>\s*<false\/>/);
  assert.match(plist, /<string>\/opt\/node &amp; co\/bin\/node<\/string>/);
  assert.match(plist, /<string>\/Users\/a&lt;b&gt;\/cli\.js<\/string>/);
  assert.match(plist, /<string>--port<\/string>\s*<string>58322<\/string>/);
  assert.match(plist, /<string>\/tmp\/home\/Library\/Logs\/ag\.log<\/string>/);

  const args = readLaunchAgentProgramArguments(plist);
  assert.deepEqual(args.slice(1, 3), ['/Users/a<b>/cli.js', 'watch']);
});

test('autostart 4: darwin 启用/幂等/停用全流程只写临时目录', async () => {
  const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-autostart-'));
  const { exec, calls } = makeExecStub();
  const opts = { platform: 'darwin', homeDir, exec, scriptPath: path.join(homeDir, 'cli.js'), nodePath: '/opt/homebrew/bin/node', port: 58322 };

  try {
    const befores = getAutostartStatus({ platform: 'darwin', homeDir });
    assert.equal(befores.enabled, false);

    const enabled = await enableAutostart(opts);
    assert.equal(enabled.ok, true);
    assert.equal(enabled.action, 'enabled');
    assert.equal(fs.existsSync(enabled.file), true);
    assert.ok(calls.some((c) => c[0] === 'launchctl' && c[1] === 'bootstrap'));
    assert.ok(calls.some((c) => c[0] === 'launchctl' && c[1] === 'bootout'));

    const afterEnable = getAutostartStatus({ platform: 'darwin', homeDir });
    assert.equal(afterEnable.enabled, true);
    assert.match(afterEnable.command, /cli\.js watch --port 58322$/);

    const before = fs.readFileSync(enabled.file, 'utf8');
    const again = await enableAutostart(opts);
    assert.equal(again.action, 'already_enabled');
    assert.equal(fs.readFileSync(enabled.file, 'utf8'), before);

    const disabled = await disableAutostart(opts);
    assert.equal(disabled.action, 'disabled');
    assert.equal(fs.existsSync(enabled.file), false);
    assert.equal(getAutostartStatus({ platform: 'darwin', homeDir }).enabled, false);

    const noop = await disableAutostart(opts);
    assert.equal(noop.action, 'already_disabled');
  } finally {
    fs.rmSync(homeDir, { recursive: true, force: true });
  }
});

test('autostart 5: linux 平台明确返回 unsupported，不产生任何写入', async () => {
  const { exec, calls } = makeExecStub();
  const res = await enableAutostart({ platform: 'linux', homeDir: '/tmp/nope', exec });
  assert.equal(res.ok, false);
  assert.equal(res.action, 'unsupported');
  assert.equal(calls.length, 0);
});

test('autostart 6: Windows Run 键写入带引号的命令并支持状态读取与移除', async () => {
  const cmd = buildWindowsRunCommand({ nodePath: 'C:\\Program Files\\nodejs\\node.exe', scriptPath: 'C:\\tools\\cli.js', port: 58322 });
  assert.equal(cmd, '"C:\\Program Files\\nodejs\\node.exe" C:\\tools\\cli.js watch --port 58322');

  const { exec, calls } = makeExecStub({
    'reg query': 'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Run\r\n    AntigravityContextMeter    REG_SZ    C:\\node.exe cli.js watch\r\n'
  });
  const status = getAutostartStatus({ platform: 'win32', homeDir: 'C:\\Users\\a', exec });
  assert.equal(status.enabled, true);
  assert.equal(status.command, 'C:\\node.exe cli.js watch');

  const enabled = await enableAutostart({ platform: 'win32', homeDir: 'C:\\Users\\a', exec, nodePath: 'C:\\node.exe', scriptPath: 'C:\\tools\\cli.js' });
  assert.equal(enabled.ok, true);
  assert.equal(enabled.action, 'already_enabled');

  await disableAutostart({ platform: 'win32', homeDir: 'C:\\Users\\a', exec });
  assert.ok(calls.some((c) => c[0] === 'reg' && c[1] === 'delete'));
});

test('autostart 7: Windows 未写入时启用会调用 reg add 携带 /f', async () => {
  const { exec, calls } = makeExecStub({ 'reg query': new Error('not found') });
  const res = await enableAutostart({ platform: 'win32', homeDir: 'C:\\Users\\a', exec, nodePath: 'C:\\node.exe', scriptPath: 'C:\\tools\\cli.js', port: 58322 });
  assert.equal(res.ok, true);
  assert.equal(res.action, 'enabled');
  const addCall = calls.find((c) => c[0] === 'reg' && c[1] === 'add');
  assert.ok(addCall);
  assert.ok(addCall.includes('/f'));
  assert.ok(addCall.includes('C:\\node.exe C:\\tools\\cli.js watch --port 58322'));
});

test('autostart 8: Node 查找优先当前运行 Node(排除 Electron)，其次 PATH，最后固定路径，且严格校验可执行与 >= 22.4', () => {
  const { findStandaloneNodePath, resolveNodePath } = require('../lib/autostart');

  // 1) 当前运行的是 nvm Node v24.14.0，即使 /usr/local/bin/node 和 /opt/homebrew/bin/node 都存在也优先当前 Node
  const nvmNode = '/Users/dev/.nvm/versions/node/v24.14.0/bin/node';
  const pickedCurrent = resolveNodePath(null, {
    platform: 'darwin',
    homeDir: '/Users/dev',
    _isElectron: false,
    _execPath: nvmNode,
    env: { PATH: '/Users/dev/.volta/bin:/usr/local/bin:/usr/bin' },
    _existsSync: (p) => [nvmNode, '/Users/dev/.volta/bin/node', '/opt/homebrew/bin/node', '/usr/local/bin/node'].includes(p),
    _probeNodeVersion: (p) => (p === nvmNode ? 'v24.14.0\n' : 'v17.9.0\n')
  });
  assert.equal(pickedCurrent, nvmNode);

  // 2) 在 Electron 进程内跳过 execPath，按 PATH -> 固定路径顺序过滤损坏或 <22.4 的候选
  const brokenBrew = '/usr/local/bin/node';
  const oldNode18 = '/Users/dev/.old/bin/node';
  const goodVolta = '/Users/dev/.volta/bin/node';
  const pickedFromPath = findStandaloneNodePath({
    platform: 'darwin',
    homeDir: '/Users/dev',
    _isElectron: true,
    _execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
    env: { PATH: '/Users/dev/.old/bin:/Users/dev/.volta/bin:/usr/local/bin' },
    _existsSync: (p) => [oldNode18, goodVolta, brokenBrew, '/opt/homebrew/bin/node'].includes(p),
    _execFileSync: (bin, args) => {
      assert.deepEqual(args, ['-v']);
      if (bin === oldNode18) return 'v18.20.4\n';
      if (bin === brokenBrew) throw new Error('dyld: Library not loaded');
      if (bin === goodVolta) return 'v22.4.0\n';
      if (bin === '/opt/homebrew/bin/node') return 'v22.11.0\n';
      throw new Error('ENOENT');
    }
  });
  assert.equal(pickedFromPath, goodVolta);

  // 3) PATH 中无有效 Node（损坏或低于 22.4）时，才回退到固定路径中的可用版本
  const pickedFixed = findStandaloneNodePath({
    platform: 'darwin',
    homeDir: '/Users/dev',
    _isElectron: true,
    _execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
    env: { PATH: '/Users/dev/.broken/bin:/usr/bin' },
    _existsSync: (p) => ['/Users/dev/.broken/bin/node', '/usr/local/bin/node', '/opt/homebrew/bin/node'].includes(p),
    _execFileSync: (bin) => {
      if (bin === '/Users/dev/.broken/bin/node') throw new Error('dyld error');
      if (bin === '/opt/homebrew/bin/node') return 'v22.3.9\n';
      if (bin === '/usr/local/bin/node') return 'v22.14.0\n';
      throw new Error('ENOENT');
    }
  });
  assert.equal(pickedFixed, '/usr/local/bin/node');

  // 4) 所有候选均低于 22.4 或无法运行时返回 null
  const noneValid = findStandaloneNodePath({
    platform: 'darwin',
    homeDir: '/Users/dev',
    _isElectron: true,
    _execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
    env: { PATH: '/usr/local/bin' },
    _existsSync: (p) => p === '/usr/local/bin/node',
    _execFileSync: () => 'v22.3.0\n'
  });
  assert.equal(noneValid, null);
});

test('autostart 9: macOS 启动器重装仅清理插件旧入口保留用户文件，不使用 codesign --deep', () => {
  const { installMacDockLauncher } = require('../lib/autostart');
  const { installNativeMacLauncherApp } = require('../lib/launcher-config');
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-mac-clean-sign-'));
  try {
    const appDir = path.join(tmpHome, 'Applications');
    const appPath = path.join(appDir, 'Antigravity (Context Viewer).app');
    const macosDir = path.join(appPath, 'Contents', 'MacOS');
    const codeSigDir = path.join(appPath, 'Contents', '_CodeSignature');
    fs.mkdirSync(macosDir, { recursive: true });
    fs.mkdirSync(codeSigDir, { recursive: true });

    // 先由 install-plugin 写入旧入口 launch 与旧签名，再放一个用户自定义文件
    const legacyEntry = path.join(macosDir, 'launch');
    const userFile = path.join(macosDir, 'my-user-note.txt');
    fs.writeFileSync(legacyEntry, '#!/bin/sh\necho legacy\n', 'utf8');
    fs.writeFileSync(userFile, 'keep me', 'utf8');
    fs.writeFileSync(path.join(codeSigDir, 'CodeResources'), '<plist/>', 'utf8');

    const signCalls = [];
    const execStub = (file, args) => {
      signCalls.push([file, ...args]);
      if (file === 'codesign') {
        assert.equal(fs.existsSync(legacyEntry), false, '签名前必须已清理插件旧入口 launch');
        assert.equal(fs.existsSync(userFile), true, '绝不能删除用户文件');
        assert.equal(args.includes('--deep'), false, '单入口壳包签名不需要 --deep');
      }
      return '';
    };

    const res = installMacDockLauncher({
      platform: 'darwin',
      homeDir: tmpHome,
      outDir: appDir,
      nodePath: '/Users/dev/.nvm/versions/node/v24.14.0/bin/node',
      scriptPath: path.join(tmpHome, 'cli.js'),
      exec: execStub
    });
    assert.equal(res.ok, true);
    assert.equal(res.signed, true);
    assert.deepEqual(res.cleanedEntries, ['launch']);
    assert.equal(fs.existsSync(legacyEntry), false);
    assert.equal(fs.existsSync(path.join(macosDir, 'launch-antigravity-meter')), true);
    assert.equal(fs.existsSync(userFile), true);
    assert.ok(signCalls.some((c) => c[0] === 'codesign' && c.includes('--force') && c.includes('--sign')));

    // 反向场景：再运行 installNativeMacLauncherApp，应清理 launch-antigravity-meter 并保留用户文件
    const nativeSignCalls = [];
    const nativeRes = installNativeMacLauncherApp({
      platform: 'darwin',
      homeDir: tmpHome,
      stateDir: path.join(tmpHome, 'state'),
      macLauncherDir: appDir,
      cdpEnabled: true,
      proxySpec: { enabled: false },
      allowInTest: true,
      _execFileSync: (file, args) => {
        nativeSignCalls.push([file, ...args]);
        return '';
      }
    });
    assert.equal(nativeRes.ok, true);
    assert.equal(fs.existsSync(path.join(macosDir, 'launch-antigravity-meter')), false);
    assert.equal(fs.existsSync(path.join(macosDir, 'launch')), true);
    assert.equal(fs.existsSync(userFile), true);
    assert.ok(nativeSignCalls.some((c) => c[0] === 'codesign' && !c.includes('--deep')));
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('autostart 10: 支持 --no-launch/--relaunch/--chinese 与可选 KeepAlive，且简体中文启用时自动带上 --chinese', async () => {
  const { saveModulesConfig } = require('../lib/modules-config');
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-autostart-i230-'));
  const stateDir = path.join(tmpHome, 'state');
  try {
    // 默认 KeepAlive 为 false，不破坏原有行为
    const defaultPlist = buildLaunchAgentPlist({
      nodePath: '/Users/dev/.nvm/versions/node/v24.14.0/bin/node',
      scriptPath: '/opt/app/cli.js',
      homeDir: tmpHome
    });
    assert.match(defaultPlist, /<key>KeepAlive<\/key>\s*<false\/>/);
    assert.match(defaultPlist, /\/Users\/dev\/\.nvm\/versions\/node\/v24\.14\.0\/bin/);

    // 显式透传 --live-only --no-launch --relaunch --chinese 与 keepAlive
    const singleIconPlist = buildLaunchAgentPlist({
      nodePath: '/Users/dev/.nvm/versions/node/v24.14.0/bin/node',
      scriptPath: '/opt/app/cli.js',
      homeDir: tmpHome,
      liveOnly: true,
      noLaunch: true,
      relaunch: true,
      chinese: true,
      keepAlive: true
    });
    assert.match(singleIconPlist, /<key>KeepAlive<\/key>\s*<true\/>/);
    assert.match(singleIconPlist, /<key>ThrottleInterval<\/key>\s*<integer>10<\/integer>/);
    const args = readLaunchAgentProgramArguments(singleIconPlist);
    assert.ok(args.includes('--live-only'));
    assert.ok(args.includes('--no-launch'));
    assert.ok(args.includes('--relaunch'));
    assert.ok(args.includes('--chinese'));

    // 持久化开启简体中文后，enableAutostart 不显式传 chinese 也自动附带 --chinese
    saveModulesConfig({
      modules: {
        chinese: { enabled: true, language: 'zh-CN', brandTitle: 'english' }
      }
    }, { stateDir });

    const { exec } = makeExecStub();
    const res = await enableAutostart({
      platform: 'darwin',
      homeDir: tmpHome,
      stateDir,
      exec,
      nodePath: '/Users/dev/.nvm/versions/node/v24.14.0/bin/node',
      scriptPath: path.join(tmpHome, 'cli.js'),
      liveOnly: true,
      noLaunch: true,
      relaunch: true,
      keepAlive: true
    });
    assert.equal(res.ok, true);
    assert.match(res.command, /--no-launch/);
    assert.match(res.command, /--relaunch/);
    assert.match(res.command, /--chinese/);

    // 若显式传入 chinese: false (--no-chinese)，则覆盖自动检测不带 --chinese
    const resOff = await enableAutostart({
      platform: 'darwin',
      homeDir: tmpHome,
      stateDir,
      exec,
      force: true,
      chinese: false,
      nodePath: '/Users/dev/.nvm/versions/node/v24.14.0/bin/node',
      scriptPath: path.join(tmpHome, 'cli.js')
    });
    assert.equal(resOff.ok, true);
    assert.doesNotMatch(resOff.command, /--chinese/);
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('autostart 11: macOS Homebrew Cellar Node 优先解析同前缀稳定入口（Apple 芯片、Intel、node@22、损坏与指向不同 Node 场景）', () => {
  const { findStandaloneNodePath, resolveNodePath } = require('../lib/autostart');

  // 1) Apple Silicon: /opt/homebrew/Cellar/node/24.1.0/bin/node -> /opt/homebrew/bin/node
  const armCellar = '/opt/homebrew/Cellar/node/24.1.0/bin/node';
  const armPicked = resolveNodePath(null, {
    platform: 'darwin',
    homeDir: '/Users/dev',
    _isElectron: false,
    _execPath: armCellar,
    env: { PATH: '/opt/homebrew/bin:/usr/bin' },
    _existsSync: (p) => [armCellar, '/opt/homebrew/bin/node'].includes(p),
    _realpathSync: (p) => (p === '/opt/homebrew/bin/node' ? armCellar : p),
    _probeNodeVersion: () => 'v24.1.0\n'
  });
  assert.equal(armPicked, '/opt/homebrew/bin/node');

  // 2) Intel Mac: /usr/local/Cellar/node/24.1.0/bin/node -> /usr/local/bin/node
  const intelCellar = '/usr/local/Cellar/node/24.1.0/bin/node';
  const intelPicked = findStandaloneNodePath({
    platform: 'darwin',
    homeDir: '/Users/dev',
    _isElectron: false,
    _execPath: intelCellar,
    env: { PATH: '/usr/local/bin:/usr/bin' },
    _existsSync: (p) => [intelCellar, '/usr/local/bin/node'].includes(p),
    _realpathSync: (p) => (p === '/usr/local/bin/node' ? intelCellar : p),
    _probeNodeVersion: () => 'v24.1.0\n'
  });
  assert.equal(intelPicked, '/usr/local/bin/node');

  // 3) Keg-only node@22: /opt/homebrew/Cellar/node@22/22.14.0/bin/node -> /opt/homebrew/opt/node@22/bin/node
  const node22Cellar = '/opt/homebrew/Cellar/node@22/22.14.0/bin/node';
  const node22Stable = '/opt/homebrew/opt/node@22/bin/node';
  const node22Picked = resolveNodePath(null, {
    platform: 'darwin',
    homeDir: '/Users/dev',
    _isElectron: false,
    _execPath: node22Cellar,
    env: { PATH: '/opt/homebrew/opt/node@22/bin:/opt/homebrew/bin:/usr/bin' },
    _existsSync: (p) => [node22Cellar, node22Stable, '/opt/homebrew/bin/node'].includes(p),
    _realpathSync: (p) => {
      if (p === node22Stable) return node22Cellar;
      if (p === '/opt/homebrew/bin/node') return '/opt/homebrew/Cellar/node/24.1.0/bin/node';
      return p;
    },
    _probeNodeVersion: (p) => (p === '/opt/homebrew/bin/node' ? 'v24.1.0\n' : 'v22.14.0\n')
  });
  assert.equal(node22Picked, node22Stable);

  // 4) 固定入口损坏（dyld 失败或不可运行）：回退使用当前 Cellar 路径
  const brokenStablePicked = resolveNodePath(null, {
    platform: 'darwin',
    homeDir: '/Users/dev',
    _isElectron: false,
    _execPath: armCellar,
    env: { PATH: '/opt/homebrew/bin:/usr/bin' },
    _existsSync: (p) => [armCellar, '/opt/homebrew/bin/node'].includes(p),
    _realpathSync: (p) => (p === '/opt/homebrew/bin/node' ? armCellar : p),
    _execFileSync: (bin) => {
      if (bin === '/opt/homebrew/bin/node') throw new Error('dyld: Library not loaded');
      if (bin === armCellar) return 'v24.1.0\n';
      throw new Error('ENOENT');
    }
  });
  assert.equal(brokenStablePicked, armCellar);

  // 5) 固定入口指向另一个 Node（即使版本也 >= 22.4）：不得改用不同 Node，回退当前路径
  const otherNodePicked = resolveNodePath(null, {
    platform: 'darwin',
    homeDir: '/Users/dev',
    _isElectron: false,
    _execPath: armCellar,
    env: { PATH: '/opt/homebrew/bin:/usr/bin' },
    _existsSync: (p) => [armCellar, '/opt/homebrew/bin/node', '/opt/homebrew/opt/node/bin/node'].includes(p),
    _realpathSync: (p) => {
      if (p === '/opt/homebrew/bin/node' || p === '/opt/homebrew/opt/node/bin/node') {
        return '/opt/homebrew/Cellar/node/22.15.0/bin/node';
      }
      return p;
    },
    _probeNodeVersion: (p) => (p === armCellar ? 'v24.1.0\n' : 'v22.15.0\n')
  });
  assert.equal(otherNodePicked, armCellar);

  // 6) 非 Homebrew 路径（nvm）仍保持优先当前运行 Node，不回归到无条件优先 Homebrew
  const nvmNode = '/Users/dev/.nvm/versions/node/v24.14.0/bin/node';
  const nvmPicked = resolveNodePath(null, {
    platform: 'darwin',
    homeDir: '/Users/dev',
    _isElectron: false,
    _execPath: nvmNode,
    env: { PATH: '/opt/homebrew/bin:/usr/local/bin:/usr/bin' },
    _existsSync: (p) => [nvmNode, '/opt/homebrew/bin/node'].includes(p),
    _realpathSync: (p) => p,
    _probeNodeVersion: () => 'v24.14.0\n'
  });
  assert.equal(nvmPicked, nvmNode);
});

test('autostart 12: macOS LaunchAgent 在 KeepAlive 模式下保持 ProcessType=Interactive 且启用 AbandonProcessGroup，并自动无损升级旧版 Background plist (#246)', async () => {
  // 1) 无论 keepAlive/persistent 为 true 还是 false，plist 均不得降级为 Background，且必须声明 AbandonProcessGroup=true
  for (const modeOpts of [
    { keepAlive: false, persistent: false },
    { keepAlive: true, liveOnly: true, noLaunch: true, relaunch: true, chinese: true },
    { persistent: true, liveOnly: true, noLaunch: true, silent: true }
  ]) {
    const plist = buildLaunchAgentPlist({
      nodePath: '/Users/dev/.nvm/versions/node/v24.14.0/bin/node',
      scriptPath: '/opt/app/cli.js',
      homeDir: '/tmp/home',
      ...modeOpts
    });
    assert.match(plist, /<key>ProcessType<\/key>\s*<string>Interactive<\/string>/);
    assert.doesNotMatch(plist, /<key>ProcessType<\/key>\s*<string>Background<\/string>/);
    assert.match(plist, /<key>AbandonProcessGroup<\/key>\s*<true\/>/);
    assert.equal(needsLaunchAgentPlistUpgrade(plist), false);
  }

  // 2) 旧版含 ProcessType=Background 且缺 AbandonProcessGroup 的 plist，不带 --force 重跑 enableAutostart 时自动原地无损升级
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-autostart-i246-'));
  try {
    const target = resolveAutostartTarget({ platform: 'darwin', homeDir: tmpHome });
    fs.mkdirSync(target.dir, { recursive: true });
    const legacyPlist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>/Users/dev/.local/node-v22/bin/node</string>
    <string>/opt/custom/cli.js</string>
    <string>watch</string>
    <string>--no-launch</string>
    <string>--relaunch</string>
    <string>--live-only</string>
    <string>--chinese</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>/Users/dev/.local/node-v22/bin:/usr/bin:/bin</string>
    <key>HOME</key>
    <string>${tmpHome}</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>10</integer>
  <key>ProcessType</key>
  <string>Background</string>
  <key>StandardOutPath</key>
  <string>${tmpHome}/Library/Logs/antigravity-context-meter.log</string>
  <key>StandardErrorPath</key>
  <string>${tmpHome}/Library/Logs/antigravity-context-meter.log</string>
</dict>
</plist>
`;
    fs.writeFileSync(target.file, legacyPlist, 'utf8');
    assert.equal(needsLaunchAgentPlistUpgrade(legacyPlist), true);

    const { exec, calls } = makeExecStub();
    const upgraded = await enableAutostart({
      platform: 'darwin',
      homeDir: tmpHome,
      exec,
      nodePath: '/opt/other/node',
      scriptPath: '/opt/other/cli.js'
    });
    assert.equal(upgraded.ok, true);
    assert.equal(upgraded.action, 'updated');
    assert.ok(calls.some((c) => c[0] === 'launchctl' && c[1] === 'bootout'));
    assert.ok(calls.some((c) => c[0] === 'launchctl' && c[1] === 'bootstrap'));

    const diskPlist = fs.readFileSync(target.file, 'utf8');
    assert.match(diskPlist, /<key>ProcessType<\/key>\s*<string>Interactive<\/string>/);
    assert.doesNotMatch(diskPlist, /<key>ProcessType<\/key>\s*<string>Background<\/string>/);
    assert.match(diskPlist, /<key>AbandonProcessGroup<\/key>\s*<true\/>/);
    assert.match(diskPlist, /<key>KeepAlive<\/key>\s*<true\/>/);
    // 原有 ProgramArguments 完整保留，不被默认无参调用覆盖
    assert.deepEqual(readLaunchAgentProgramArguments(diskPlist), [
      '/Users/dev/.local/node-v22/bin/node',
      '/opt/custom/cli.js',
      'watch',
      '--no-launch',
      '--relaunch',
      '--live-only',
      '--chinese'
    ]);
    assert.equal(needsLaunchAgentPlistUpgrade(diskPlist), false);

    // 3) 升级后再次调用（无 --force）恢复幂等返回 already_enabled
    const callsBefore = calls.length;
    const second = await enableAutostart({
      platform: 'darwin',
      homeDir: tmpHome,
      exec,
      nodePath: '/opt/other/node',
      scriptPath: '/opt/other/cli.js'
    });
    assert.equal(second.ok, true);
    assert.equal(second.action, 'already_enabled');
    assert.equal(calls.length, callsBefore);

    // 4) 纯缺少 ProcessType 与 AbandonProcessGroup 的极简旧 plist 也能正确插到顶层 dict 末尾（不破坏内层 EnvironmentVariables dict）
    const minimalLegacy = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>HOME</key>
    <string>/tmp/home</string>
  </dict>
</dict>
</plist>`;
    const fixedMinimal = upgradeLegacyLaunchAgentPlist(minimalLegacy);
    assert.equal(needsLaunchAgentPlistUpgrade(fixedMinimal), false);
    assert.match(fixedMinimal, /<key>HOME<\/key>\s*<string>\/tmp\/home<\/string>\s*<\/dict>\s*<key>ProcessType<\/key>\s*<string>Interactive<\/string>\s*<key>AbandonProcessGroup<\/key>\s*<true\/>\s*<\/dict>\s*<\/plist>/);
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});
