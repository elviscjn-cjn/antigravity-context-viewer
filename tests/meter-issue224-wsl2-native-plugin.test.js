'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const asarEngine = require(path.join(ROOT, 'lib', 'asar-engine.js'));
const wslUtils = require(path.join(ROOT, 'lib', 'wsl-bridge-utils.js'));

function makeSandboxDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createVirtualPosixFs(sandboxRoot, trackedReads = null) {
  const mapToReal = (p) => {
    const norm = String(p || '').replace(/\\/g, '/');
    if (trackedReads) trackedReads.push(norm);
    if (norm.startsWith('/')) {
      const rel = norm.replace(/^\/+/, '');
      return path.join(sandboxRoot, ...rel.split('/').filter(Boolean));
    }
    return p;
  };
  return {
    existsSync: (p) => fs.existsSync(mapToReal(p)),
    statSync: (p) => fs.statSync(mapToReal(p)),
    readdirSync: (p, opts) => fs.readdirSync(mapToReal(p), opts),
    readFileSync: (p, enc) => fs.readFileSync(mapToReal(p), enc),
    mkdirSync: (p, opts) => fs.mkdirSync(mapToReal(p), opts),
    realPath: mapToReal
  };
}

const WSL2_ENV = {
  WSL_DISTRO_NAME: 'Ubuntu-24.04',
  WSL_INTEROP: '/run/WSL/224_interop'
};
const WSL2_PROC_VERSION = 'Linux version 6.6.36.3-microsoft-standard-WSL2 (root@build)';

test('Issue #224: WSL2 下 getStateDir 自动桥接到 Windows 侧 AntigravityContextMeter（含虚拟根与真实沙箱双路径）', () => {
  const sandbox = makeSandboxDir('ag-issue224-state-');
  wslUtils.clearWslPathCaches();
  try {
    // 构造虚拟 /mnt/c/Users/Alice/... 与 /home/alice/.gemini/config/plugins/context-viewer
    const winStateReal = path.join(sandbox, 'mnt', 'c', 'Users', 'Alice', 'AppData', 'Local', 'AntigravityContextMeter');
    const winAppDataReal = path.join(sandbox, 'mnt', 'c', 'Users', 'Alice', 'AppData', 'Roaming', 'Antigravity');
    const wslPluginReal = path.join(sandbox, 'home', 'alice', '.gemini', 'config', 'plugins', 'context-viewer');
    fs.mkdirSync(winStateReal, { recursive: true });
    fs.mkdirSync(winAppDataReal, { recursive: true });
    fs.mkdirSync(wslPluginReal, { recursive: true });
    fs.writeFileSync(path.join(winStateReal, 'accounts_v1.json'), JSON.stringify({ accounts: [{ email: 'alice@example.com' }] }), 'utf8');

    // 1. 虚拟 POSIX FS：零配置自动桥接到 /mnt/c/Users/Alice/AppData/Local/AntigravityContextMeter
    const vfs = createVirtualPosixFs(sandbox);
    const bridgedVirtual = asarEngine.getStateDir({
      enableWslBridge: true,
      platform: 'linux',
      env: { ...WSL2_ENV },
      procVersion: WSL2_PROC_VERSION,
      homeDir: '/home/alice',
      mountPrefix: '/mnt',
      fs: vfs
    });
    assert.equal(bridgedVirtual, '/mnt/c/Users/Alice/AppData/Local/AntigravityContextMeter');
    assert.equal(vfs.existsSync(`${bridgedVirtual}/accounts_v1.json`), true);

    // 2. 真实 os.tmpdir() winUsersRoot 路径（不传虚拟 fs）同样自动桥接
    const bridgedReal = asarEngine.getStateDir({
      enableWslBridge: true,
      platform: 'linux',
      env: { ...WSL2_ENV },
      procVersion: WSL2_PROC_VERSION,
      homeDir: path.join(sandbox, 'home', 'alice'),
      winUsersRoot: path.join(sandbox, 'mnt', 'c', 'Users'),
      noCache: true
    });
    assert.equal(path.resolve(bridgedReal), path.resolve(winStateReal));

    // 3. 通过 AG_METER_WIN_USERPROFILE 明确指定自定义盘 /mnt/d/Users/Bob（即使状态目录尚未创建）也能自动桥接并创建目录
    const bobProfileReal = path.join(sandbox, 'mnt', 'd', 'Users', 'Bob');
    fs.mkdirSync(bobProfileReal, { recursive: true });
    const bridgedBob = asarEngine.getStateDir({
      enableWslBridge: true,
      platform: 'linux',
      env: { ...WSL2_ENV, AG_METER_WIN_USERPROFILE: 'D:\\Users\\Bob' },
      procVersion: WSL2_PROC_VERSION,
      homeDir: '/home/bob',
      mountPrefix: '/mnt',
      fs: vfs
    });
    assert.equal(bridgedBob, '/mnt/d/Users/Bob/AppData/Local/AntigravityContextMeter');
    assert.equal(fs.existsSync(path.join(bobProfileReal, 'AppData', 'Local', 'AntigravityContextMeter')), true);
  } finally {
    wslUtils.clearWslPathCaches();
    fs.rmSync(sandbox, { recursive: true, force: true });
  }
});

test('Issue #224: WSL2 下 probeWindowsHostPathsFromWsl 自动发现自定义盘（/mnt/d/Users/*）', () => {
  const sandbox = makeSandboxDir('ag-issue224-custom-drive-');
  wslUtils.clearWslPathCaches();
  try {
    // /mnt/c/Users 仅有系统保留目录，真实用户数据位于 /mnt/d/Users/Carol
    fs.mkdirSync(path.join(sandbox, 'mnt', 'c', 'Users', 'Public'), { recursive: true });
    fs.mkdirSync(path.join(sandbox, 'mnt', 'd', 'Users', 'Carol', 'AppData', 'Local', 'AntigravityContextMeter'), { recursive: true });
    fs.mkdirSync(path.join(sandbox, 'mnt', 'd', 'Users', 'Carol', 'AppData', 'Roaming', 'Antigravity'), { recursive: true });
    fs.mkdirSync(path.join(sandbox, 'home', 'carol'), { recursive: true });

    const vfs = createVirtualPosixFs(sandbox);
    const probe = wslUtils.probeWindowsHostPathsFromWsl({
      platform: 'linux',
      env: { ...WSL2_ENV },
      procVersion: WSL2_PROC_VERSION,
      homeDir: '/home/carol',
      mountPrefix: '/mnt',
      fs: vfs
    });
    assert.equal(probe.discoverySource, 'mnt_users_scored');
    assert.equal(probe.winUserProfileWsl, '/mnt/d/Users/Carol');
    assert.equal(probe.winUserProfileWin, 'D:\\Users\\Carol');
    assert.equal(probe.winStateDir, '/mnt/d/Users/Carol/AppData/Local/AntigravityContextMeter');
    assert.equal(probe.exists.winStateDir, true);
    assert.equal(probe.exists.winHostAppData, true);

    const stateDir = asarEngine.getStateDir({
      enableWslBridge: true,
      platform: 'linux',
      env: { ...WSL2_ENV },
      procVersion: WSL2_PROC_VERSION,
      homeDir: '/home/carol',
      mountPrefix: '/mnt',
      fs: vfs
    });
    assert.equal(stateDir, '/mnt/d/Users/Carol/AppData/Local/AntigravityContextMeter');
  } finally {
    wslUtils.clearWslPathCaches();
    fs.rmSync(sandbox, { recursive: true, force: true });
  }
});

test('Issue #224: WSL2 下 getAppDataDir 在 Linux ~/.config/Antigravity 缺失时回退到 Windows Roaming 目录', () => {
  const sandbox = makeSandboxDir('ag-issue224-appdata-');
  wslUtils.clearWslPathCaches();
  try {
    fs.mkdirSync(path.join(sandbox, 'mnt', 'c', 'Users', 'Alice', 'AppData', 'Roaming', 'Antigravity', 'User', 'globalStorage'), { recursive: true });
    fs.mkdirSync(path.join(sandbox, 'home', 'alice'), { recursive: true });

    const vfs = createVirtualPosixFs(sandbox);

    // 1. Linux ~/.config/Antigravity 缺失时自动回退到 /mnt/c/Users/Alice/AppData/Roaming
    const bridgedRoaming = asarEngine.getAppDataDir({
      enableWslBridge: true,
      platform: 'linux',
      env: { ...WSL2_ENV },
      procVersion: WSL2_PROC_VERSION,
      homeDir: '/home/alice',
      mountPrefix: '/mnt',
      fs: vfs
    });
    assert.equal(bridgedRoaming, '/mnt/c/Users/Alice/AppData/Roaming');
    assert.equal(vfs.existsSync(`${bridgedRoaming}/Antigravity/User/globalStorage`), true);

    // 2. 显式 XDG_CONFIG_HOME 优先，不触发 Windows 回退
    const explicitXdg = asarEngine.getAppDataDir({
      enableWslBridge: true,
      platform: 'linux',
      env: { ...WSL2_ENV, XDG_CONFIG_HOME: '/home/alice/.custom-config' },
      procVersion: WSL2_PROC_VERSION,
      homeDir: '/home/alice',
      mountPrefix: '/mnt',
      fs: vfs
    });
    assert.equal(explicitXdg, '/home/alice/.custom-config');

    // 3. 若 Linux 本地 ~/.config/Antigravity 已存在，优先使用本地 Linux 配置目录
    fs.mkdirSync(path.join(sandbox, 'home', 'alice', '.config', 'Antigravity'), { recursive: true });
    const localConfig = asarEngine.getAppDataDir({
      enableWslBridge: true,
      platform: 'linux',
      env: { ...WSL2_ENV },
      procVersion: WSL2_PROC_VERSION,
      homeDir: '/home/alice',
      mountPrefix: '/mnt',
      fs: vfs
    });
    assert.equal(localConfig.replace(/\\/g, '/'), '/home/alice/.config');
  } finally {
    wslUtils.clearWslPathCaches();
    fs.rmSync(sandbox, { recursive: true, force: true });
  }
});

test('Issue #224: WSL2 下 resolveAsarTarget 在 Linux 路径均未命中时自动发现 Windows 侧 app.asar', () => {
  const sandbox = makeSandboxDir('ag-issue224-asar-');
  wslUtils.clearWslPathCaches();
  try {
    const userAsarReal = path.join(sandbox, 'mnt', 'c', 'Users', 'Alice', 'AppData', 'Local', 'Programs', 'antigravity', 'resources', 'app.asar');
    const pfAsarReal = path.join(sandbox, 'mnt', 'c', 'Program Files', 'Antigravity', 'resources', 'app.asar');
    fs.mkdirSync(path.dirname(userAsarReal), { recursive: true });
    fs.mkdirSync(path.dirname(pfAsarReal), { recursive: true });
    fs.mkdirSync(path.join(sandbox, 'home', 'alice'), { recursive: true });
    fs.writeFileSync(userAsarReal, 'fake-user-asar', 'utf8');
    fs.writeFileSync(pfAsarReal, 'fake-pf-asar', 'utf8');

    const vfs = createVirtualPosixFs(sandbox);
    const resUser = asarEngine.resolveAsarTarget(null, {
      enableWslBridge: true,
      useRecordedManifest: false,
      useElectronSelf: false,
      disableSystemProbe: true,
      platform: 'linux',
      env: { ...WSL2_ENV },
      procVersion: WSL2_PROC_VERSION,
      homeDir: '/home/alice',
      mountPrefix: '/mnt',
      fs: vfs
    });
    assert.equal(resUser.ok, true);
    assert.equal(resUser.source, 'wsl_windows_host');
    assert.equal(resUser.asarPath, '/mnt/c/Users/Alice/AppData/Local/Programs/antigravity/resources/app.asar');

    // 移除用户目录安装后应继续命中 Program Files/Antigravity/resources/app.asar
    fs.unlinkSync(userAsarReal);
    const resPf = asarEngine.resolveAsarTarget(null, {
      enableWslBridge: true,
      useRecordedManifest: false,
      useElectronSelf: false,
      disableSystemProbe: true,
      platform: 'linux',
      env: { ...WSL2_ENV },
      procVersion: WSL2_PROC_VERSION,
      homeDir: '/home/alice',
      mountPrefix: '/mnt',
      fs: vfs
    });
    assert.equal(resPf.ok, true);
    assert.equal(resPf.source, 'wsl_windows_host');
    assert.equal(resPf.asarPath, '/mnt/c/Program Files/Antigravity/resources/app.asar');
  } finally {
    wslUtils.clearWslPathCaches();
    fs.rmSync(sandbox, { recursive: true, force: true });
  }
});

test('Issue #224: 纯 Linux 桌面与显式 AG_METER_STATE_DIR / XDG_STATE_HOME 严格保持原路径不变', () => {
  const sandbox = makeSandboxDir('ag-issue224-linux-pure-');
  wslUtils.clearWslPathCaches();
  try {
    fs.mkdirSync(path.join(sandbox, 'mnt', 'c', 'Users', 'Alice', 'AppData', 'Local', 'AntigravityContextMeter'), { recursive: true });
    fs.mkdirSync(path.join(sandbox, 'mnt', 'c', 'Users', 'Alice', 'AppData', 'Roaming', 'Antigravity'), { recursive: true });
    fs.mkdirSync(path.join(sandbox, 'home', 'linuxuser'), { recursive: true });

    const vfs = createVirtualPosixFs(sandbox);

    // 1. 纯 Linux 桌面（非 WSL）即使开启 enableWslBridge 也不桥接 /mnt/c
    const pureLinuxState = asarEngine.getStateDir({
      enableWslBridge: true,
      platform: 'linux',
      env: {},
      procVersion: 'Linux version 6.8.0-45-generic (buildd@lcy02-amd64)',
      homeDir: '/home/linuxuser',
      mountPrefix: '/mnt',
      fs: vfs
    });
    assert.equal(pureLinuxState, '/home/linuxuser/.local/state/AntigravityContextMeter');

    const pureLinuxAppData = asarEngine.getAppDataDir({
      enableWslBridge: true,
      platform: 'linux',
      env: {},
      procVersion: 'Linux version 6.8.0-45-generic (buildd@lcy02-amd64)',
      homeDir: '/home/linuxuser',
      mountPrefix: '/mnt',
      fs: vfs
    });
    assert.equal(pureLinuxAppData.replace(/\\/g, '/'), '/home/linuxuser/.config');

    // 2. WSL2 下显式设置 AG_METER_STATE_DIR 保持原显式路径
    const explicitEnvState = asarEngine.getStateDir({
      enableWslBridge: true,
      platform: 'linux',
      env: { ...WSL2_ENV, AG_METER_STATE_DIR: '/home/linuxuser/my-state' },
      procVersion: WSL2_PROC_VERSION,
      homeDir: '/home/linuxuser',
      mountPrefix: '/mnt',
      fs: vfs
    });
    assert.equal(explicitEnvState, '/home/linuxuser/my-state');

    // 3. WSL2 下显式设置 XDG_STATE_HOME 保持 XDG 路径不自动桥接 Windows
    const explicitXdgState = asarEngine.getStateDir({
      enableWslBridge: true,
      platform: 'linux',
      env: { ...WSL2_ENV, XDG_STATE_HOME: '/home/linuxuser/.xdg-state' },
      procVersion: WSL2_PROC_VERSION,
      homeDir: '/home/linuxuser',
      mountPrefix: '/mnt',
      fs: vfs
    });
    assert.equal(explicitXdgState, '/home/linuxuser/.xdg-state/AntigravityContextMeter');
  } finally {
    wslUtils.clearWslPathCaches();
    fs.rmSync(sandbox, { recursive: true, force: true });
  }
});

test('Issue #224: 测试隔离安全门禁在 NODE_ENV=test / NODE_TEST_CONTEXT 下阻止穿透到真实宿主机路径', () => {
  const sandbox = makeSandboxDir('ag-issue224-isolation-');
  wslUtils.clearWslPathCaches();
  try {
    fs.mkdirSync(path.join(sandbox, 'mnt', 'c', 'Users', 'Alice', 'AppData', 'Local', 'AntigravityContextMeter'), { recursive: true });
    fs.mkdirSync(path.join(sandbox, 'mnt', 'c', 'Users', 'Alice', 'AppData', 'Roaming', 'Antigravity'), { recursive: true });
    fs.mkdirSync(path.join(sandbox, 'home', 'alice'), { recursive: true });

    // 1. 当前处于 node:test (NODE_TEST_CONTEXT 非空)，未显式传 enableWslBridge: true 时不访问 /mnt/c 与 /proc/version
    const touchedPaths = [];
    const vfs = createVirtualPosixFs(sandbox, touchedPaths);
    const stateInTest = asarEngine.getStateDir({
      platform: 'linux',
      env: { ...WSL2_ENV },
      homeDir: '/home/alice',
      mountPrefix: '/mnt',
      fs: vfs
    });
    assert.equal(stateInTest, '/home/alice/.local/state/AntigravityContextMeter');

    const appDataInTest = asarEngine.getAppDataDir({
      platform: 'linux',
      env: { ...WSL2_ENV },
      homeDir: '/home/alice',
      mountPrefix: '/mnt',
      fs: vfs
    });
    assert.equal(appDataInTest.replace(/\\/g, '/'), '/home/alice/.config');

    assert.equal(
      touchedPaths.some((p) => p.includes('/mnt/') || p === '/proc/version'),
      false,
      `测试隔离门禁下不得探测 /mnt 或 /proc/version，实际触达: ${JSON.stringify(touchedPaths)}`
    );

    // 2. 独立子进程在 NODE_ENV=test（清除 NODE_TEST_CONTEXT）下无参调用 getStateDir() 仍保持隔离
    const subHome = path.join(sandbox, 'isolated-home');
    fs.mkdirSync(subHome, { recursive: true });
    const subOut = execFileSync(process.execPath, ['-e', `
      const { getStateDir } = require('./lib/asar-engine');
      process.stdout.write(JSON.stringify({ stateDir: getStateDir() }));
    `], {
      cwd: ROOT,
      env: {
        ...process.env,
        NODE_ENV: 'test',
        NODE_TEST_CONTEXT: '',
        AG_METER_TEST_MODE: '',
        AG_METER_STATE_DIR: path.join(sandbox, 'isolated-state'),
        WSL_DISTRO_NAME: 'Ubuntu-24.04',
        WSL_INTEROP: '/run/WSL/999_interop'
      },
      encoding: 'utf8'
    });
    const parsed = JSON.parse(subOut);
    assert.equal(path.resolve(parsed.stateDir), path.resolve(path.join(sandbox, 'isolated-state')));
    assert.ok(!parsed.stateDir.replace(/\\/g, '/').includes('/mnt/c/Users/'));
  } finally {
    wslUtils.clearWslPathCaches();
    fs.rmSync(sandbox, { recursive: true, force: true });
  }
});

test('Issue #224: buildWslSyncDiagnosticSummary 在 wsl_windows_host_auto 自动桥接生效且插件已安装时返回 stateDirBridged=true 且 ready=true', () => {
  const sandbox = makeSandboxDir('ag-issue224-diag-');
  wslUtils.clearWslPathCaches();
  try {
    const fakeUsers = path.join(sandbox, 'mnt', 'c', 'Users');
    const winStateDir = path.join(fakeUsers, 'SecretWinOwner', 'AppData', 'Local', 'AntigravityContextMeter');
    const winAppData = path.join(fakeUsers, 'SecretWinOwner', 'AppData', 'Roaming', 'Antigravity');
    const fakeHome = path.join(sandbox, 'home', 'dev');
    const wslPlugin = path.join(fakeHome, '.gemini', 'config', 'plugins', 'context-viewer');
    fs.mkdirSync(winStateDir, { recursive: true });
    fs.mkdirSync(winAppData, { recursive: true });
    fs.mkdirSync(wslPlugin, { recursive: true });

    const baseOpts = {
      platform: 'linux',
      env: { ...WSL2_ENV },
      procVersion: WSL2_PROC_VERSION,
      homeDir: fakeHome,
      winUsersRoot: fakeUsers,
      noCache: true
    };

    // 1. 无需手写 AG_METER_STATE_DIR，自动桥接生效 + WSL 插件已安装 -> stateDirBridged=true, ready=true
    const diagAuto = wslUtils.buildWslSyncDiagnosticSummary(null, baseOpts);
    assert.equal(diagAuto.isWsl, true);
    assert.equal(diagAuto.hasWinStateDir, true);
    assert.equal(diagAuto.hasWslPlugin, true);
    assert.equal(diagAuto.stateDirBridged, true);
    assert.equal(diagAuto.stateDirBridgeSource, 'wsl_windows_host_auto');
    assert.equal(diagAuto.ready, true);
    assert.ok(!JSON.stringify(diagAuto).includes('SecretWinOwner'), '诊断摘要不得暴露 Windows 用户名');

    const planAuto = wslUtils.buildWslPluginSyncPlan(null, baseOpts);
    assert.equal(planAuto.action, 'synced');
    assert.equal(planAuto.ready, true);
    assert.deepEqual(planAuto.steps, []);

    // 2. 若用户显式设置了 XDG_STATE_HOME 或将 AG_METER_STATE_DIR 指向隔离路径，则不算桥接至 Windows
    const diagXdg = wslUtils.buildWslSyncDiagnosticSummary(null, {
      ...baseOpts,
      env: { ...WSL2_ENV, XDG_STATE_HOME: path.join(sandbox, 'xdg-state') }
    });
    assert.equal(diagXdg.stateDirBridged, false);
    assert.equal(diagXdg.stateDirBridgeSource, 'none');
    assert.equal(diagXdg.ready, false);

    const diagOther = wslUtils.buildWslSyncDiagnosticSummary(null, {
      ...baseOpts,
      env: { ...WSL2_ENV, AG_METER_STATE_DIR: path.join(sandbox, 'other-state') }
    });
    assert.equal(diagOther.stateDirBridged, false);
    assert.equal(diagOther.ready, false);
  } finally {
    wslUtils.clearWslPathCaches();
    fs.rmSync(sandbox, { recursive: true, force: true });
  }
});

test('Issue #224: install-plugin.sh 与中英文 README 包含 WSL2 远程模式提示与指引', () => {
  const shRaw = fs.readFileSync(path.join(ROOT, 'scripts', 'installers', 'install-plugin.sh'));
  assert.equal(shRaw.includes(13), false, 'install-plugin.sh 必须保持 LF 换行符');
  const shText = shRaw.toString('utf8');
  assert.ok(shText.includes('WSL_DISTRO_NAME') && shText.includes('/proc/version'));
  assert.ok(shText.includes('AG_METER_WIN_USERPROFILE') && shText.includes('AG_METER_STATE_DIR'));
  assert.ok(shText.includes('已检测到 WSL2 环境'));

  const readmeZh = fs.readFileSync(path.join(ROOT, 'docs', 'readme', 'README.zh-CN.md'), 'utf8');
  assert.ok(readmeZh.includes('WSL2 远程模式') && readmeZh.includes('install-plugin.sh'));
  assert.ok(readmeZh.includes('AG_METER_WIN_USERPROFILE') && readmeZh.includes('AG_METER_STATE_DIR'));

  const readmeRootEn = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  assert.ok(readmeRootEn.includes('WSL2 Remote Mode') && readmeRootEn.includes('install-plugin.sh'));
  assert.ok(readmeRootEn.includes('AG_METER_WIN_USERPROFILE') && readmeRootEn.includes('AG_METER_STATE_DIR'));

  const readmeEn = fs.readFileSync(path.join(ROOT, 'docs', 'readme', 'README.en.md'), 'utf8');
  assert.ok(readmeEn.includes('WSL2 Remote Mode') && readmeEn.includes('install-plugin.sh'));
  assert.ok(readmeEn.includes('AG_METER_WIN_USERPROFILE') && readmeEn.includes('AG_METER_STATE_DIR'));
});
