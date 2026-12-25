'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { spawn, execFileSync } = require('node:child_process');

const { builtinAsar, computeAsarTargetKey } = require('../lib/asar-engine');
const { install } = require('../lib/install');
const { loadModulesConfig, saveModulesConfig } = require('../lib/modules-config');
const hostGuard = require('../lib/host-guard');
const nativeInstaller = require('../lib/native-plugin-installer');
const batchEngine = require('../lib/meter-session-batch');

const SAMPLE_HOST_UTILS = `"use strict";
exports.loadHubWindowUrl = loadHubWindowUrl;
async function loadHubWindowUrl(win, targetUrl, options) {
    await win.loadURL(targetUrl);
}
function setupNodeWrapper(env) {
    return env;
}
function createWindow(url, storageManager, options) {
    const windowOptions = {
        titleBarStyle: 'hidden',
    };
    const skipBootstrapMint = Boolean(options?.partition || options?.navigationPolicy);
    void loadHubWindowUrl(win, url, { skipBootstrapMint });
    return win;
}
`;

function makeTempSandbox(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `acv-r34-${prefix}-`));
  t.after(() => {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch { }
  });
  return dir;
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function isPidAlive(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (err) {
    return Boolean(err && err.code === 'EPERM');
  }
}

function spawnDummyGuardChild(t) {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000);'], {
    stdio: 'ignore',
    windowsHide: true
  });
  t.after(() => {
    if (child && child.pid && isPidAlive(child.pid)) {
      try {
        process.kill(child.pid, 'SIGKILL');
      } catch { }
    }
  });
  return child;
}

async function createHostAsarFixture(dir, version = '2.43.1') {
  fs.mkdirSync(dir, { recursive: true });
  const src = path.join(dir, `src-${version}-${crypto.randomBytes(4).toString('hex')}`);
  fs.mkdirSync(path.join(src, 'dist'), { recursive: true });
  fs.writeFileSync(path.join(src, 'package.json'), JSON.stringify({ name: 'antigravity', version }), 'utf8');
  fs.writeFileSync(path.join(src, 'dist', 'utils.js'), SAMPLE_HOST_UTILS, 'utf8');
  fs.writeFileSync(path.join(src, 'dist', 'preload.js'), '"use strict";\nconst electron_1 = require("electron");\n', 'utf8');
  const out = path.join(dir, 'app.asar');
  await builtinAsar.createPackage(src, out);
  fs.rmSync(src, { recursive: true, force: true });
  return out;
}

function seedSessionFixture(appDataDir, spec) {
  const {
    sessionId,
    title,
    projectDir,
    mentionedFile = 'lib/meter-session-batch.js',
    assistantReply = '已完成多源隔离会话校验与事务闭环验证。'
  } = spec;

  const sessionDir = path.join(appDataDir, 'brain', sessionId);
  const logsDir = path.join(sessionDir, '.system_generated', 'logs');
  const scratchEmptyDir = path.join(sessionDir, 'scratch', 'empty-slot');
  fs.mkdirSync(logsDir, { recursive: true });
  fs.mkdirSync(scratchEmptyDir, { recursive: true });

  const lines = [
    JSON.stringify({
      type: 'USER_INPUT',
      step_index: 0,
      created_at: '2026-12-25T08:00:00.000Z',
      content: `<USER_REQUEST>\n${title}，请重点检查 \`${mentionedFile}\`\n</USER_REQUEST>`
    }),
    JSON.stringify({
      type: 'PLANNER_RESPONSE',
      step_index: 1,
      created_at: '2026-12-25T08:00:06.000Z',
      model: 'Gemini Carbon (High)',
      thinking: '核对跨目录会话定位与原子回滚完整性',
      content: `${assistantReply}\n\n已核验 \`${mentionedFile}\`。`
    })
  ];
  const transcriptPath = path.join(logsDir, 'transcript.jsonl');
  fs.writeFileSync(transcriptPath, `${lines.join('\n')}\n`, 'utf8');

  const notePath = path.join(sessionDir, 'summary.md');
  fs.writeFileSync(notePath, `# ${title}\n\nSession: ${sessionId}\n`, 'utf8');

  const binding = batchEngine.normalizeProjectBinding(projectDir);
  const wsMetaPath = path.join(sessionDir, 'workspace.json');
  fs.writeFileSync(
    wsMetaPath,
    JSON.stringify({
      schemaVersion: 1,
      sessionId,
      projectUri: binding.projectUri,
      workspaceUri: binding.projectUri,
      workspaceRoot: binding.workspaceRoot,
      projectName: binding.projectName
    }, null, 2) + '\n',
    'utf8'
  );

  const initialManifest = batchEngine.scanDirectoryManifestSync(sessionDir);
  return {
    sessionId,
    appDataDir,
    sessionDir,
    transcriptPath,
    wsMetaPath,
    binding,
    initialManifest
  };
}

test('R34-02A: host-guard 导出 stopHostGuardDaemon 委托至 stopHostGuardForUninstall 并兼容 customPath 与 asarPath', async (t) => {
  assert.equal(typeof hostGuard.stopHostGuardDaemon, 'function');

  const root = makeTempSandbox(t, 'guard-stop-compat');
  const stateDir = path.join(root, 'state');
  const hostDir = path.join(root, 'host-client', 'resources');
  const asarPath = await createHostAsarFixture(hostDir, '2.43.1');
  const targetKey = computeAsarTargetKey(asarPath);

  const cfg = loadModulesConfig({ stateDir });
  cfg.modules.hostGuard = {
    enabled: true,
    preference: 'enabled',
    disabledBy: null,
    legacyPromptHandled: true,
    mode: 'auto',
    targetPath: null,
    registerAutostart: false
  };
  saveModulesConfig(cfg, { stateDir });

  const dummyA = spawnDummyGuardChild(t);
  assert.ok(dummyA.pid && isPidAlive(dummyA.pid));
  hostGuard.writeTargetGuardLock(stateDir, targetKey, {
    pid: dummyA.pid,
    targetPath: asarPath,
    mode: 'auto'
  });
  hostGuard.writeTargetGuardState(stateDir, targetKey, {
    targetPath: asarPath,
    status: 'healthy',
    daemonPid: dummyA.pid
  });

  const resByCustomPath = await hostGuard.stopHostGuardDaemon({
    stateDir,
    customPath: asarPath,
    silent: true
  });
  assert.equal(resByCustomPath.ok, true);
  assert.equal(resByCustomPath.action, 'stopped_for_uninstall');
  assert.equal(resByCustomPath.preservePreference, true);
  assert.ok(resByCustomPath.stoppedPids.includes(dummyA.pid));
  assert.equal(isPidAlive(dummyA.pid), false);
  assert.equal(hostGuard.readTargetGuardLock(stateDir, targetKey), null);

  const stateAfterCustom = hostGuard.readTargetGuardState(stateDir, targetKey);
  assert.equal(stateAfterCustom.status, 'disabled');
  assert.equal(stateAfterCustom.daemonPid, null);
  assert.equal(loadModulesConfig({ stateDir }).modules.hostGuard.preference, 'enabled');

  const dummyB = spawnDummyGuardChild(t);
  const targetPaths = hostGuard.getTargetGuardPaths(stateDir, targetKey);
  hostGuard.writeTargetGuardLock(stateDir, targetKey, {
    pid: dummyB.pid,
    targetPath: asarPath,
    mode: 'auto'
  });
  assert.equal(fs.existsSync(targetPaths.lockPath), true);

  const execCalls = [];
  const resByAsarPath = await hostGuard.stopHostGuardDaemon({
    stateDir,
    asarPath,
    platform: 'win32',
    exec: (cmd, args) => {
      execCalls.push([cmd, ...(args || [])]);
      return '';
    }
  });
  assert.equal(resByAsarPath.ok, true);
  assert.equal(resByAsarPath.action, 'stopped_for_uninstall');
  assert.ok(resByAsarPath.stoppedPids.includes(dummyB.pid));
  assert.equal(isPidAlive(dummyB.pid), false);
  assert.equal(fs.existsSync(targetPaths.lockPath), false);
  assert.ok(execCalls.length > 0);
});

test('R34-02B: restoreLegacyPatchedAsar 显式 await 停止守护进程后再执行纯净备份还原', async (t) => {
  const root = makeTempSandbox(t, 'restore-await-guard');
  const stateDir = path.join(root, 'state');
  const homeDir = path.join(root, 'home');
  const hostDir = path.join(root, 'Antigravity', 'resources');
  fs.mkdirSync(homeDir, { recursive: true });

  const asarPath = await createHostAsarFixture(hostDir, '2.43.1');
  const cleanSha = sha256File(asarPath);
  const targetKey = computeAsarTargetKey(asarPath);

  await install({ path: asarPath, stateDir, noHotInject: true, pureMeterOnly: true });
  assert.notEqual(sha256File(asarPath), cleanSha);

  const migBefore = nativeInstaller.inspectNativeMigrationStatus({
    stateDir,
    homeDir,
    platform: 'win32'
  });
  assert.equal(migBefore.asarPath, path.resolve(asarPath));
  assert.equal(migBefore.legacyAsarPatched, true);

  const dummyGuard = spawnDummyGuardChild(t);
  hostGuard.writeTargetGuardLock(stateDir, targetKey, {
    pid: dummyGuard.pid,
    targetPath: asarPath,
    mode: 'auto'
  });

  const events = [];
  const origStopDaemon = hostGuard.stopHostGuardDaemon;
  let guardStopCompleted = false;
  hostGuard.stopHostGuardDaemon = async (opts) => {
    events.push({ step: 'stop_guard_enter', stateDir: opts.stateDir, customPath: opts.customPath, asarPath: opts.asarPath });
    await new Promise((r) => setTimeout(r, 80));
    const out = await origStopDaemon(opts);
    guardStopCompleted = true;
    events.push({ step: 'stop_guard_done', stoppedPids: out.stoppedPids });
    return out;
  };
  t.after(() => {
    hostGuard.stopHostGuardDaemon = origStopDaemon;
  });

  const proxyFs = Object.create(fs);
  proxyFs.renameSync = (src, dest) => {
    if (path.resolve(String(dest)) === path.resolve(asarPath)) {
      events.push({
        step: 'restore_rename_asar',
        guardStopCompleted,
        daemonStillAlive: isPidAlive(dummyGuard.pid)
      });
    }
    return fs.renameSync(src, dest);
  };

  const restoreRes = await nativeInstaller.restoreLegacyPatchedAsar({
    stateDir,
    homeDir,
    platform: 'win32',
    _rawFs: proxyFs
  });

  assert.equal(restoreRes.ok, true);
  assert.equal(restoreRes.restored, true);
  assert.equal(restoreRes.asarPath, path.resolve(asarPath));
  assert.equal(sha256File(asarPath), cleanSha);
  assert.equal(isPidAlive(dummyGuard.pid), false);
  assert.equal(hostGuard.readTargetGuardLock(stateDir, targetKey), null);

  const renameEvent = events.find((e) => e.step === 'restore_rename_asar');
  assert.ok(renameEvent);
  assert.equal(renameEvent.guardStopCompleted, true);
  assert.equal(renameEvent.daemonStillAlive, false);
  assert.deepEqual(
    events.map((e) => e.step),
    ['stop_guard_enter', 'stop_guard_done', 'restore_rename_asar']
  );
});

test('R34-02C: inspectNativeMigrationStatus 调 findAsarPath 与 uninstallNativePlugin 调 tryHotDispose 完整透传 stateDir / homeDir / platform', async (t) => {
  const root = makeTempSandbox(t, 'passthrough-inspect-uninstall');
  const stateDir = path.join(root, 'isolated-state');
  const homeDir = path.join(root, 'isolated-home');
  const macAppResources = path.join(homeDir, 'Applications', 'Antigravity.app', 'Contents', 'Resources');
  fs.mkdirSync(stateDir, { recursive: true });

  const macAsar = await createHostAsarFixture(macAppResources, '2.43.1');
  await install({ path: macAsar, stateDir, noHotInject: true, pureMeterOnly: true });

  const emptyManifestStateDir = path.join(root, 'empty-state');
  fs.mkdirSync(emptyManifestStateDir, { recursive: true });

  const macMigration = nativeInstaller.inspectNativeMigrationStatus({
    stateDir: emptyManifestStateDir,
    homeDir,
    platform: 'darwin',
    useElectronSelf: false
  });
  assert.equal(macMigration.stateDir, emptyManifestStateDir);
  assert.equal(macMigration.asarPath, path.resolve(macAsar));
  assert.equal(macMigration.legacyAsarPatched, true);

  let capturedFindArgs = null;
  nativeInstaller.inspectNativeMigrationStatus({
    stateDir,
    homeDir,
    platform: 'linux',
    _findAsarPath: (custom, opts) => {
      capturedFindArgs = { custom, opts };
      return null;
    }
  });
  assert.ok(capturedFindArgs);
  assert.equal(capturedFindArgs.custom, null);
  assert.equal(capturedFindArgs.opts.stateDir, stateDir);
  assert.equal(capturedFindArgs.opts.homeDir, homeDir);
  assert.equal(capturedFindArgs.opts.platform, 'linux');

  const pluginDir = path.join(homeDir, '.gemini', 'config', 'plugins', 'context-viewer');
  fs.mkdirSync(path.join(pluginDir, 'sidecars', 'panel'), { recursive: true });
  fs.writeFileSync(path.join(pluginDir, 'plugin.json'), JSON.stringify({ name: 'context-viewer', version: '1.1.64' }), 'utf8');
  fs.writeFileSync(path.join(pluginDir, 'sidecars', 'panel', 'sidecar.json'), JSON.stringify({ name: 'panel' }), 'utf8');
  fs.writeFileSync(
    path.join(pluginDir, nativeInstaller.NATIVE_PLUGIN_MARKER_FILE),
    JSON.stringify({ managedBy: 'antigravity-context-viewer', edition: 'native-plugin', version: '1.1.64' }),
    'utf8'
  );

  const idStorePath = path.join(stateDir, '.new-doc-script-ids.json');
  fs.writeFileSync(idStorePath, JSON.stringify({ 'page-target-1': ['persisted-script-99'] }, null, 2), 'utf8');

  let boundPort = 0;
  const cdpServer = http.createServer((req, res) => {
    if (req.url && req.url.startsWith('/json/list')) {
      const pageUrl = ['http:', '', `127.0.0.1:${boundPort}`, 'workbench.html'].join('/');
      const wsUrl = ['ws:', '', `127.0.0.1:${boundPort}`, 'devtools', 'page', 'page-target-1'].join('/');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([
        {
          id: 'page-target-1',
          type: 'page',
          title: 'Antigravity Workbench',
          url: pageUrl,
          webSocketDebuggerUrl: wsUrl
        }
      ]));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><script>window.__APP_CONFIG__ = {};</script>');
  });

  await new Promise((resolve) => cdpServer.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    try { cdpServer.close(); } catch { }
  });
  boundPort = cdpServer.address().port;

  const macHostAppDataDir = path.join(homeDir, 'Library', 'Application Support', 'Antigravity');
  fs.mkdirSync(macHostAppDataDir, { recursive: true });
  fs.writeFileSync(path.join(macHostAppDataDir, 'DevToolsActivePort'), `${boundPort}\n/devtools/browser/mock\n`, 'utf8');

  const removedScriptIds = [];
  let disposedEvaluated = false;
  const uninstallRes = await nativeInstaller.uninstallNativePlugin({
    pluginDir,
    stateDir,
    homeDir,
    platform: 'darwin',
    env: {},
    cleanLauncher: false,
    _createCdpClient: async () => ({
      async evaluate(expr) {
        if (expr.includes('__AGContextMeter?.dispose')) {
          disposedEvaluated = true;
          return { result: { value: true } };
        }
        if (expr.includes('__agMeterNewDocScriptIds')) {
          return { result: { value: ['runtime-script-100'] } };
        }
        return { result: { value: true } };
      },
      async call(method, params) {
        if (method === 'Page.removeScriptToEvaluateOnNewDocument' && params?.identifier) {
          removedScriptIds.push(params.identifier);
        }
        return {};
      },
      close() {}
    })
  });

  assert.equal(uninstallRes.ok, true);
  assert.equal(uninstallRes.removed, true);
  assert.equal(uninstallRes.disposedWindows, true);
  assert.equal(disposedEvaluated, true);
  assert.deepEqual(removedScriptIds.sort(), ['persisted-script-99', 'runtime-script-100']);
  assert.equal(fs.existsSync(idStorePath), false);
  assert.equal(fs.existsSync(pluginDir), false);
});

test('R34-05A: resolveBatchAppDataDirs 与 resolveDefaultSessionStatusStoreDir 多源目录安全发现、软链拦截与 JETSKI_APP_DATA_DIR 兼容', (t) => {
  const root = makeTempSandbox(t, 'batch-discovery-safety');
  const stateDir = path.join(root, 'state');
  const homeDir = path.join(root, 'home');
  const desktopDir = path.join(homeDir, '.gemini', 'antigravity');
  const cliDir = path.join(homeDir, '.gemini', 'antigravity-cli');
  const profileAlphaDir = path.join(cliDir, 'profiles', 'account-alpha');
  const profileBetaDir = path.join(cliDir, 'profiles', 'account-beta');
  const jetskiDir = path.join(root, 'jetski-isolated-profile');

  const wslUncRoot = path.join(root, 'wsl-unc');
  const wslUbuntuAgDir = path.join(wslUncRoot, 'Ubuntu-24.04', 'home', 'devuser', '.gemini', 'antigravity');
  const wslUbuntuCliDir = path.join(wslUncRoot, 'Ubuntu-24.04', 'home', 'devuser', '.gemini', 'antigravity-cli');
  const wslUbuntuCliProfile = path.join(wslUbuntuCliDir, 'profiles', 'wsl-work');
  const dockerIgnoredDir = path.join(wslUncRoot, 'docker-desktop', 'home', 'ignored', '.gemini', 'antigravity');

  const winUsersRoot = path.join(root, 'mnt', 'c', 'Users');
  const bridgedWinUserHome = path.join(winUsersRoot, 'Elvis');
  const bridgedWinAgDir = path.join(bridgedWinUserHome, '.gemini', 'antigravity');
  const bridgedWinCliDir = path.join(bridgedWinUserHome, '.gemini', 'antigravity-cli');
  const bridgedWinCliProfile = path.join(bridgedWinCliDir, 'profiles', 'win-bridge-acc');

  for (const d of [
    stateDir,
    desktopDir,
    profileAlphaDir,
    profileBetaDir,
    jetskiDir,
    wslUbuntuAgDir,
    wslUbuntuCliProfile,
    dockerIgnoredDir,
    bridgedWinAgDir,
    bridgedWinCliProfile,
    path.join(bridgedWinUserHome, 'AppData', 'Local', 'AntigravityContextMeter')
  ]) {
    fs.mkdirSync(d, { recursive: true });
  }
  fs.writeFileSync(path.join(cliDir, 'profiles', 'not-a-dir.txt'), 'plain-file', 'utf8');

  const symlinkTargetOutside = path.join(root, 'symlink-outside-target');
  fs.mkdirSync(symlinkTargetOutside, { recursive: true });
  let createdProfileSymlink = false;
  const symlinkProfilePath = path.join(cliDir, 'profiles', 'escaped-link');
  try {
    fs.symlinkSync(symlinkTargetOutside, symlinkProfilePath, process.platform === 'win32' ? 'junction' : 'dir');
    createdProfileSymlink = fs.lstatSync(symlinkProfilePath).isSymbolicLink();
  } catch {
    createdProfileSymlink = false;
  }

  const winDiscovered = batchEngine.resolveBatchAppDataDirs({
    platform: 'win32',
    homeDir,
    wslUncRoots: [wslUncRoot],
    env: {
      AG_METER_TEST_MODE: '1',
      JETSKI_APP_DATA_DIR: jetskiDir,
      USERPROFILE: homeDir,
      HOME: homeDir
    }
  });

  const normList = (arr) => arr.map((p) => path.resolve(p));
  const winResolved = normList(winDiscovered);
  assert.ok(winResolved.includes(path.resolve(jetskiDir)));
  assert.ok(winResolved.includes(path.resolve(desktopDir)));
  assert.ok(winResolved.includes(path.resolve(cliDir)));
  assert.ok(winResolved.includes(path.resolve(profileAlphaDir)));
  assert.ok(winResolved.includes(path.resolve(profileBetaDir)));
  assert.ok(winResolved.includes(path.resolve(wslUbuntuAgDir)));
  assert.ok(winResolved.includes(path.resolve(wslUbuntuCliDir)));
  assert.ok(winResolved.includes(path.resolve(wslUbuntuCliProfile)));
  assert.equal(winResolved.includes(path.resolve(dockerIgnoredDir)), false);
  if (createdProfileSymlink) {
    assert.equal(winResolved.includes(path.resolve(symlinkProfilePath)), false);
  }

  const linuxWslDiscovered = batchEngine.resolveBatchAppDataDirs({
    platform: 'linux',
    homeDir,
    includeWsl: true,
    procVersion: 'Linux version 5.15.153.1-microsoft-standard-WSL2',
    winUsersRoot,
    env: {
      AG_METER_TEST_MODE: '1',
      WSL_DISTRO_NAME: 'Ubuntu-24.04',
      JETSKI_APP_DATA_DIR: jetskiDir,
      HOME: homeDir
    }
  });
  const linuxResolved = normList(linuxWslDiscovered);
  assert.ok(linuxResolved.includes(path.resolve(jetskiDir)));
  assert.ok(linuxResolved.includes(path.resolve(profileAlphaDir)));
  assert.ok(linuxResolved.includes(path.resolve(bridgedWinAgDir)));
  assert.ok(linuxResolved.includes(path.resolve(bridgedWinCliDir)));
  assert.ok(linuxResolved.includes(path.resolve(bridgedWinCliProfile)));

  const lockedOnlyDir = path.join(root, 'locked-single-appdata');
  fs.mkdirSync(lockedOnlyDir, { recursive: true });
  const lockedDirs = batchEngine.resolveBatchAppDataDirs({
    appDataDir: lockedOnlyDir,
    homeDir,
    wslUncRoots: [wslUncRoot],
    env: { JETSKI_APP_DATA_DIR: jetskiDir },
    enforceSandbox: true
  });
  assert.deepEqual(lockedDirs, [path.resolve(lockedOnlyDir)]);

  const driveRoot = path.parse(root).root;
  const outsideSandboxDir = path.join(driveRoot, 'ForbiddenOutsideSandboxR34', 'ag-data');
  assert.throws(
    () => batchEngine.resolveBatchAppDataDirs({
      homeDir,
      env: { JETSKI_APP_DATA_DIR: outsideSandboxDir }
    }),
    (err) => err && err.code === 'SANDBOX_VIOLATION'
  );
  assert.throws(
    () => batchEngine.resolveBatchAppDataDirs({
      homeDir,
      wslHomes: [outsideSandboxDir]
    }),
    (err) => err && err.code === 'SANDBOX_VIOLATION'
  );
  assert.throws(
    () => batchEngine.resolveBatchAppDataDirs({
      platform: 'linux',
      homeDir,
      includeWsl: true,
      wslBridgeProbe: () => ({
        runtime: { isWsl: true },
        appDataDirs: [outsideSandboxDir]
      })
    }),
    (err) => err && err.code === 'SANDBOX_VIOLATION'
  );
  assert.throws(
    () => batchEngine.resolveBatchAppDataDirs({
      homeDir,
      env: { JETSKI_APP_DATA_DIR: driveRoot }
    }),
    (err) => err && err.code === 'UNSAFE_ROOT_DIRECTORY'
  );

  const customAg = path.join(root, 'custom-ag');
  const fakeHome = path.join(root, 'status-home');
  assert.equal(
    batchEngine.resolveDefaultSessionStatusStoreDir({ AG_DIR: customAg, JETSKI_APP_DATA_DIR: jetskiDir }, () => fakeHome),
    customAg
  );
  assert.equal(
    batchEngine.resolveDefaultSessionStatusStoreDir({ JETSKI_APP_DATA_DIR: jetskiDir }, () => fakeHome),
    jetskiDir
  );
  assert.equal(
    batchEngine.resolveDefaultSessionStatusStoreDir({ AG_DIR: '   ', JETSKI_APP_DATA_DIR: `  ${jetskiDir}  ` }, () => fakeHome),
    jetskiDir
  );
  assert.equal(
    batchEngine.resolveSessionStatusStorePath({
      stateDir,
      env: { JETSKI_APP_DATA_DIR: jetskiDir },
      syncStatusStore: true
    }),
    path.join(path.resolve(jetskiDir), batchEngine.SESSION_STATUS_STORE_FILENAME)
  );

  const repoRoot = path.resolve(__dirname, '..');
  const nonTestEnv = { ...process.env, JETSKI_APP_DATA_DIR: jetskiDir };
  delete nonTestEnv.AG_DIR;
  delete nonTestEnv.AG_METER_TEST_MODE;
  delete nonTestEnv.NODE_TEST_CONTEXT;
  const subOut = execFileSync(
    process.execPath,
    ['-e', 'const b = require("./lib/meter-session-batch"); console.log(JSON.stringify({ path: b.resolveSessionStatusStorePath({}) }));'],
    { cwd: repoRoot, env: nonTestEnv, encoding: 'utf8', windowsHide: true }
  );
  assert.equal(
    JSON.parse(subOut).path,
    path.join(path.resolve(jetskiDir), batchEngine.SESSION_STATUS_STORE_FILENAME)
  );
});

test('R34-05B: 多账号 CLI Profile、JETSKI_APP_DATA_DIR 与受控 WSL2 会话的批量导出、交接简报、迁移与备份删除+撤销全链路贯通', async (t) => {
  const root = makeTempSandbox(t, 'batch-multisource-e2e');
  const stateDir = path.join(root, 'plugin-state');
  const homeDir = path.join(root, 'user-home');
  const desktopDir = path.join(homeDir, '.gemini', 'antigravity');
  const cliProfileDir = path.join(homeDir, '.gemini', 'antigravity-cli', 'profiles', 'profile-team-a');
  const jetskiDir = path.join(root, 'jetski-cli-isolated');
  const wslUncRoot = path.join(root, 'wsl-unc');
  const wslProfileDir = path.join(wslUncRoot, 'Ubuntu-24.04', 'home', 'wslcoder', '.gemini', 'antigravity-cli', 'profiles', 'wsl-acc-1');
  const exportDir = path.join(root, 'batch-exports');
  const projectOriginDir = path.join(root, 'workspaces', 'origin-service');
  const projectTargetDir = path.join(root, 'workspaces', 'migrated-platform');

  for (const d of [stateDir, desktopDir, cliProfileDir, jetskiDir, wslProfileDir, exportDir, projectOriginDir, projectTargetDir]) {
    fs.mkdirSync(d, { recursive: true });
  }

  const sCliProfile = seedSessionFixture(cliProfileDir, {
    sessionId: 'c1111111-1111-4111-8111-111111111111',
    title: '多账号 CLI Profile 鉴权状态同步',
    projectDir: projectOriginDir,
    mentionedFile: 'lib/native-plugin-installer.js'
  });
  const sJetski = seedSessionFixture(jetskiDir, {
    sessionId: 'c2222222-2222-4222-8222-222222222222',
    title: 'JETSKI 独立沙箱会话配额核算',
    projectDir: projectOriginDir,
    mentionedFile: 'lib/host-guard.js'
  });
  const sWslBridge = seedSessionFixture(wslProfileDir, {
    sessionId: 'c3333333-3333-4333-8333-333333333333',
    title: 'WSL2 跨发行版会话目录桥接归集',
    projectDir: projectOriginDir,
    mentionedFile: 'lib/meter-session-batch.js'
  });

  const allIds = [sCliProfile.sessionId, sJetski.sessionId, sWslBridge.sessionId];
  const multiSourceOpts = {
    platform: 'win32',
    stateDir,
    homeDir,
    wslUncRoots: [wslUncRoot],
    syncStatusStore: true,
    env: {
      AG_METER_TEST_MODE: '1',
      JETSKI_APP_DATA_DIR: jetskiDir,
      USERPROFILE: homeDir,
      HOME: homeDir
    }
  };

  const statusRes = await batchEngine.dispatchSessionBatchAction({
    action: 'set_status',
    sessionIds: allIds,
    status: 'in_review'
  }, multiSourceOpts);
  assert.equal(statusRes.ok, true);
  assert.equal(
    statusRes.statusStorePath,
    path.join(path.resolve(jetskiDir), batchEngine.SESSION_STATUS_STORE_FILENAME)
  );
  const diskStatusStore = JSON.parse(fs.readFileSync(statusRes.statusStorePath, 'utf8'));
  for (const sid of allIds) {
    assert.equal(diskStatusStore.entries[sid].status, 'in_review');
  }

  const asyncPreview = await batchEngine.previewBatchImpactAsync({
    action: 'delete',
    sessionIds: allIds
  }, multiSourceOpts);
  assert.equal(asyncPreview.ok, true);
  assert.equal(asyncPreview.existingDiskSessions, 3);
  assert.equal(asyncPreview.sessions.every((item) => item.existsOnDisk === true && item.fileCount === 3), true);

  for (const fmt of ['md', 'html', 'json']) {
    const subExportDir = path.join(exportDir, fmt);
    const expRes = await batchEngine.dispatchSessionBatchAction({
      action: 'export',
      format: fmt,
      sessionIds: allIds,
      outputDir: subExportDir,
      bundle: true
    }, multiSourceOpts);
    assert.equal(expRes.ok, true);
    assert.equal(expRes.exportedCount, 3);
    assert.equal(expRes.files.length, 3);
    assert.ok(expRes.bundlePath && fs.existsSync(expRes.bundlePath));
    const bundleText = fs.readFileSync(expRes.bundlePath, 'utf8');
    assert.ok(bundleText.includes('多账号 CLI Profile 鉴权状态同步'));
    assert.ok(bundleText.includes('JETSKI 独立沙箱会话配额核算'));
    assert.ok(bundleText.includes('WSL2 跨发行版会话目录桥接归集'));
  }

  const handoffRes = await batchEngine.dispatchSessionBatchAction({
    action: 'handoff_brief',
    sessionIds: allIds
  }, multiSourceOpts);
  assert.equal(handoffRes.ok, true);
  assert.equal(handoffRes.sessionCount, 3);
  assert.ok(handoffRes.markdown.includes(sCliProfile.sessionId));
  assert.ok(handoffRes.markdown.includes(sJetski.sessionId));
  assert.ok(handoffRes.markdown.includes(sWslBridge.sessionId));
  assert.ok(handoffRes.allMentionedFiles.includes('lib/native-plugin-installer.js'));
  assert.ok(handoffRes.allMentionedFiles.includes('lib/host-guard.js'));
  assert.ok(handoffRes.allMentionedFiles.includes('lib/meter-session-batch.js'));

  const migratePreview = await batchEngine.dispatchSessionBatchAction({
    action: 'preview_impact',
    targetAction: 'migrate_project',
    sessionIds: allIds,
    targetProject: projectTargetDir
  }, multiSourceOpts);
  assert.equal(migratePreview.ok, true);

  const migrateToken = batchEngine.issueBatchConfirmToken({
    action: 'migrate_project',
    sessionIds: allIds,
    targetProject: projectTargetDir
  });
  const migrateRes = await batchEngine.dispatchSessionBatchAction({
    action: 'migrate_project',
    sessionIds: allIds,
    targetProject: projectTargetDir,
    confirmed: true,
    confirmToken: migrateToken
  }, multiSourceOpts);
  assert.equal(migrateRes.ok, true);
  assert.equal(migrateRes.count, 3);

  const expectedTargetBinding = batchEngine.normalizeProjectBinding(projectTargetDir);
  for (const fixture of [sCliProfile, sJetski, sWslBridge]) {
    const wsAfterMigrate = JSON.parse(fs.readFileSync(fixture.wsMetaPath, 'utf8'));
    assert.equal(wsAfterMigrate.projectUri, expectedTargetBinding.projectUri);
    assert.equal(wsAfterMigrate.previousProjectUri, fixture.binding.projectUri);
  }

  const undoMigrateRes = await batchEngine.dispatchSessionBatchAction({
    action: 'undo',
    txId: migrateRes.txId
  }, multiSourceOpts);
  assert.equal(undoMigrateRes.ok, true);
  assert.equal(undoMigrateRes.count, 3);
  for (const fixture of [sCliProfile, sJetski, sWslBridge]) {
    batchEngine.verifyDirectoryMatchesManifestSync(fixture.sessionDir, fixture.initialManifest);
  }

  const deleteToken = batchEngine.issueBatchConfirmToken({
    action: 'delete',
    sessionIds: allIds
  });
  const deleteRes = await batchEngine.dispatchSessionBatchAction({
    action: 'delete',
    sessionIds: allIds,
    confirmed: true,
    confirmToken: deleteToken
  }, multiSourceOpts);
  assert.equal(deleteRes.ok, true);
  assert.equal(deleteRes.count, 3);
  for (const fixture of [sCliProfile, sJetski, sWslBridge]) {
    assert.equal(fs.existsSync(fixture.sessionDir), false);
  }

  const backupCheck = batchEngine.verifyBackupIntegrity(deleteRes.txId, multiSourceOpts);
  assert.equal(backupCheck.ok, true);
  assert.equal(backupCheck.verifiedFileCount, 9);

  const undoDeleteRes = await batchEngine.dispatchSessionBatchAction({
    action: 'undo',
    txId: deleteRes.txId
  }, multiSourceOpts);
  assert.equal(undoDeleteRes.ok, true);
  assert.equal(undoDeleteRes.count, 3);
  assert.equal(undoDeleteRes.verifiedFileCount, 9);
  for (const fixture of [sCliProfile, sJetski, sWslBridge]) {
    assert.equal(fs.existsSync(fixture.sessionDir), true);
    batchEngine.verifyDirectoryMatchesManifestSync(fixture.sessionDir, fixture.initialManifest);
  }
});
