'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const ROOT = path.resolve(__dirname, '..');
const hostGuard = require(path.join(ROOT, 'lib', 'host-guard.js'));
const communitySubmit = require(path.join(ROOT, 'lib', 'meter-community-submit.js'));
const { builtinAsar } = require(path.join(ROOT, 'lib', 'asar-engine.js'));
const { install } = require(path.join(ROOT, 'lib', 'install.js'));
const { loadModulesConfig, saveModulesConfig } = require(path.join(ROOT, 'lib', 'modules-config.js'));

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

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function listenServer(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve(server.address());
    });
  });
}

function closeServer(server) {
  return new Promise((resolve) => {
    try { server.close(() => resolve()); } catch { resolve(); }
  });
}

function makeWinRegistryStub(initialCmd = null) {
  let stored = initialCmd;
  const calls = [];
  const exec = (cmd, args) => {
    calls.push([cmd, ...args]);
    const sub = args[0];
    if (sub === 'query') {
      if (!stored) {
        const err = new Error('ERROR: The system was unable to find the specified registry key or value.');
        err.status = 1;
        throw err;
      }
      return `    AntigravityContextMeter    REG_SZ    ${stored}\r\n`;
    }
    if (sub === 'add') {
      const idx = args.indexOf('/d');
      stored = idx >= 0 ? args[idx + 1] : '';
      return 'The operation completed successfully.\r\n';
    }
    if (sub === 'delete') {
      stored = null;
      return 'The operation completed successfully.\r\n';
    }
    return '';
  };
  return {
    exec,
    calls,
    getStored: () => stored,
    isRegistered: () => Boolean(stored)
  };
}

async function createHostAsarFixture(asarPath, hostVersion = '2.43.1') {
  const stageDir = makeTempDir('acv-w30-asar-stage-');
  try {
    fs.mkdirSync(path.join(stageDir, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(stageDir, 'package.json'), JSON.stringify({
      name: 'antigravity',
      version: hostVersion
    }), 'utf8');
    fs.writeFileSync(path.join(stageDir, 'dist', 'utils.js'), SAMPLE_HOST_UTILS, 'utf8');
    fs.writeFileSync(path.join(stageDir, 'dist', 'preload.js'), '"use strict";\nconst electron_1 = require("electron");\n', 'utf8');
    fs.mkdirSync(path.dirname(asarPath), { recursive: true });
    await builtinAsar.createPackage(stageDir, asarPath);
    return asarPath;
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

function createNativePluginFixture(homeDir) {
  const pluginDir = path.join(homeDir, '.gemini', 'config', 'plugins', 'context-viewer');
  const configPath = path.join(homeDir, '.gemini', 'config', 'config.json');
  fs.mkdirSync(path.join(pluginDir, 'sidecars', 'panel'), { recursive: true });
  fs.writeFileSync(path.join(pluginDir, '.context-meter-native-plugin.json'), JSON.stringify({
    managedBy: 'antigravity-context-viewer',
    edition: 'native-plugin',
    pluginName: 'context-viewer'
  }), 'utf8');
  fs.writeFileSync(path.join(pluginDir, 'sidecars', 'panel', 'main.mjs'), 'export {};\n', 'utf8');
  fs.writeFileSync(configPath, JSON.stringify({
    plugins: { 'context-viewer': { enabled: true } }
  }), 'utf8');
  return { pluginDir, configPath };
}

function makeFakeIssue(num, extra = {}) {
  return {
    number: num,
    title: extra.title || `Issue #${num}`,
    body: extra.body || 'body',
    state: extra.state || 'open',
    html_url: `https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/${num}`,
    comments: extra.comments ?? 0,
    created_at: extra.created_at || '2026-04-01T00:00:00Z',
    updated_at: extra.updated_at || '2026-04-01T00:00:00Z',
    user: { login: extra.author || 'tester' },
    labels: extra.labels || []
  };
}

function makeFakeComment(id, issueNum, bodyText = 'hello') {
  return {
    id,
    body: bodyText,
    html_url: `https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/${issueNum}#issuecomment-${id}`,
    issue_url: `https://api.github.com/repos/elviscjn-cjn/antigravity-context-viewer/issues/${issueNum}`,
    created_at: '2026-04-01T01:00:00Z',
    updated_at: '2026-04-01T01:00:00Z',
    user: { login: 'commenter' }
  };
}

function makeTransientRenameFs(failSequence) {
  const remaining = failSequence.slice();
  const calls = [];
  return {
    calls,
    fsImpl: {
      mkdirSync: (...args) => fs.mkdirSync(...args),
      existsSync: (...args) => fs.existsSync(...args),
      readFileSync: (...args) => fs.readFileSync(...args),
      writeFileSync: (...args) => fs.writeFileSync(...args),
      chmodSync: (...args) => fs.chmodSync(...args),
      unlinkSync: (...args) => fs.unlinkSync(...args),
      renameSync: (src, dest) => {
        calls.push({ src, dest });
        if (remaining.length > 0) {
          const code = remaining.shift();
          const err = new Error(`${code}: transient lock on rename`);
          err.code = code;
          throw err;
        }
        return fs.renameSync(src, dest);
      }
    }
  };
}

test('R30-05 (1): 双模共存下 enableHostGuard、refreshHostGuardAfterUpgrade、refreshActiveTargetGuardAfterInstall 与启动自愈全部放行并支持热重启', async (t) => {
  const root = makeTempDir('acv-w30-dual-coexist-');
  const stateDir = path.join(root, 'state');
  const homeDir = path.join(root, 'home');
  const asarPath = path.join(root, 'Antigravity', 'resources', 'app.asar');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(homeDir, { recursive: true });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const { pluginDir, configPath } = createNativePluginFixture(homeDir);
  await createHostAsarFixture(asarPath, '2.43.1');
  await install({
    path: asarPath,
    stateDir,
    noHotInject: true,
    pureMeterOnly: true,
    skipGuardRefresh: true
  });

  const regStub = makeWinRegistryStub(null);
  const spawnLog = [];
  const fakeSpawn = (nodePathArg, args) => {
    const pid = 42000 + spawnLog.length;
    spawnLog.push({ pid, nodePath: nodePathArg, args: args.slice() });
    return pid;
  };

  const enabledRes = await hostGuard.enableHostGuard({
    stateDir,
    homeDir,
    platform: 'win32',
    asarPath,
    pluginDir,
    configPath,
    nodePath: process.execPath,
    skipRuntimeSync: true,
    exec: regStub.exec,
    _execFileSync: () => '',
    _spawnDaemon: fakeSpawn
  });
  assert.equal(enabledRes.ok, true);
  assert.equal(enabledRes.action, 'enabled');
  assert.equal(enabledRes.unsupportedInNativePlugin, undefined);
  assert.equal(enabledRes.overview.nativePluginMode, true);
  assert.equal(enabledRes.overview.dualCoexistGuarded, true);
  assert.equal(enabledRes.overview.enabled, true);
  assert.equal(regStub.isRegistered(), true);
  assert.equal(spawnLog.length, 1);
  assert.equal(enabledRes.daemon.pid, 42000);

  const targetKey = enabledRes.overview.targetKey;
  const lockHold = hostGuard.writeTargetGuardLock(stateDir, targetKey, {
    pid: process.pid,
    targetPath: asarPath,
    mode: 'persistent'
  });
  assert.equal(lockHold.acquired, true);
  t.after(() => {
    try { lockHold.release(); } catch {}
  });

  const upgradeRes = await hostGuard.refreshHostGuardAfterUpgrade({
    stateDir,
    homeDir,
    platform: 'win32',
    asarPath,
    pluginDir,
    configPath,
    nodePath: process.execPath,
    skipRuntimeSync: true,
    exec: regStub.exec,
    _execFileSync: () => '',
    _spawnDaemon: fakeSpawn
  });
  assert.equal(upgradeRes.ok, true);
  assert.equal(upgradeRes.action, 'enabled');
  assert.equal(upgradeRes.unsupportedInNativePlugin, undefined);
  assert.equal(spawnLog.length, 2);
  assert.equal(upgradeRes.daemon.pid, 42001);

  const installRefreshRes = await hostGuard.refreshActiveTargetGuardAfterInstall({
    stateDir,
    homeDir,
    platform: 'win32',
    asarPath,
    hostVersion: '2.43.1',
    isNativePlugin: true,
    pluginDir,
    configPath,
    nodePath: process.execPath,
    skipRuntimeSync: true,
    exec: regStub.exec,
    _spawnDaemon: fakeSpawn
  });
  assert.equal(installRefreshRes.ok, true);
  assert.equal(installRefreshRes.mode, 'host_guard_enabled');
  assert.equal(installRefreshRes.refreshed, true);
  assert.equal(spawnLog.length, 3);
  assert.equal(installRefreshRes.detail.daemon.pid, 42002);

  try { lockHold.release(); } catch {}
  const vbsPath = path.join(stateDir, hostGuard.WINDOWS_SILENT_LAUNCHER_NAME);
  if (fs.existsSync(vbsPath)) fs.unlinkSync(vbsPath);

  const selfHealRes = await hostGuard.ensureHostGuardSelfHealOnStartup({
    stateDir,
    homeDir,
    platform: 'win32',
    asarPath,
    pluginDir,
    configPath,
    nodePath: process.execPath,
    skipRuntimeSync: true,
    exec: regStub.exec,
    _execFileSync: () => '',
    _spawnDaemon: fakeSpawn
  });
  assert.equal(selfHealRes.ok, true);
  assert.equal(selfHealRes.action, 'healed');
  assert.ok(selfHealRes.reasons.includes('vbs_missing'));
  assert.equal(fs.existsSync(vbsPath), true);
  assert.equal(spawnLog.length, 4);
  assert.equal(selfHealRes.result.daemon.pid, 42003);
});

test('R30-05 (2): 无已打补丁桌面 ASAR 的纯原生插件接管态与 macOS 下四个守护入口继续保持跳过且零副作用', async (t) => {
  const root = makeTempDir('acv-w30-pure-native-');
  const pureStateDir = path.join(root, 'pure-state');
  const homeDir = path.join(root, 'home');
  const cleanAsarPath = path.join(root, 'CleanHost', 'resources', 'app.asar');
  fs.mkdirSync(pureStateDir, { recursive: true });
  fs.mkdirSync(homeDir, { recursive: true });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const { pluginDir, configPath } = createNativePluginFixture(homeDir);
  await createHostAsarFixture(cleanAsarPath, '2.43.1');

  const cfg = loadModulesConfig({ stateDir: pureStateDir, platform: 'win32' });
  cfg.modules.hostGuard = {
    enabled: true,
    preference: 'enabled',
    disabledBy: null,
    legacyPromptHandled: true
  };
  saveModulesConfig(cfg, { stateDir: pureStateDir });

  const regStub = makeWinRegistryStub(null);
  let spawnCount = 0;
  const fakeSpawn = () => {
    spawnCount += 1;
    return { ok: true, pid: 55001 };
  };

  const enableBlocked = await hostGuard.enableHostGuard({
    stateDir: pureStateDir,
    homeDir,
    platform: 'win32',
    asarPath: cleanAsarPath,
    pluginDir,
    configPath,
    skipRuntimeSync: true,
    exec: regStub.exec,
    _spawnDaemon: fakeSpawn
  });
  assert.equal(enableBlocked.ok, false);
  assert.equal(enableBlocked.unsupportedInNativePlugin, true);
  assert.equal(enableBlocked.action, 'managed_by_official_plugin');

  const upgradeSkipped = await hostGuard.refreshHostGuardAfterUpgrade({
    stateDir: pureStateDir,
    homeDir,
    platform: 'win32',
    asarPath: cleanAsarPath,
    pluginDir,
    configPath,
    skipRuntimeSync: true,
    exec: regStub.exec,
    _spawnDaemon: fakeSpawn
  });
  assert.equal(upgradeSkipped.ok, true);
  assert.equal(upgradeSkipped.action, 'skipped_not_enabled');
  assert.equal(upgradeSkipped.reason, 'managed_by_official_plugin');

  const installSkipped = await hostGuard.refreshActiveTargetGuardAfterInstall({
    stateDir: pureStateDir,
    homeDir,
    platform: 'win32',
    asarPath: cleanAsarPath,
    pluginDir,
    configPath,
    skipRuntimeSync: true,
    exec: regStub.exec,
    _spawnDaemon: fakeSpawn
  });
  assert.equal(installSkipped.ok, true);
  assert.equal(installSkipped.refreshed, false);
  assert.equal(installSkipped.reason, 'managed_by_official_plugin');

  const selfHealSkipped = await hostGuard.ensureHostGuardSelfHealOnStartup({
    stateDir: pureStateDir,
    homeDir,
    platform: 'win32',
    asarPath: cleanAsarPath,
    pluginDir,
    configPath,
    skipRuntimeSync: true,
    exec: regStub.exec,
    _spawnDaemon: fakeSpawn
  });
  assert.equal(selfHealSkipped.ok, true);
  assert.equal(selfHealSkipped.action, 'skipped_native_plugin_managed');
  assert.equal(selfHealSkipped.nativePluginMode, true);

  const macBlocked = await hostGuard.enableHostGuard({
    stateDir: pureStateDir,
    homeDir,
    platform: 'darwin',
    asarPath: cleanAsarPath,
    isNativePlugin: true,
    skipRuntimeSync: true,
    exec: regStub.exec,
    _spawnDaemon: fakeSpawn
  });
  assert.equal(macBlocked.ok, false);
  assert.equal(macBlocked.unsupportedInNativePlugin, true);

  assert.equal(spawnCount, 0);
  assert.equal(regStub.isRegistered(), false);
  assert.equal(fs.existsSync(path.join(pureStateDir, hostGuard.WINDOWS_SILENT_LAUNCHER_NAME)), false);
});

test('R30-05 (3): quoteWinPathArg 正确双写尾部反斜杠与内嵌引号前反斜杠，VBS 启动器解析不吞闭合引号', (t) => {
  assert.equal(hostGuard.quoteWinPathArg('C:\\dir\\'), '"C:\\dir\\\\"');
  assert.equal(hostGuard.quoteWinPathArg('C:\\dir\\\\'), '"C:\\dir\\\\\\\\"');
  assert.equal(hostGuard.quoteWinPathArg('C:\\Program Files\\Antigravity\\'), '"C:\\Program Files\\Antigravity\\\\"');
  assert.equal(hostGuard.quoteWinPathArg('  "C:\\dir\\"  '), '"C:\\dir\\\\"');
  assert.equal(hostGuard.quoteWinPathArg('C:\\a\\"b\\'), '"C:\\a\\\\\\"b\\\\"');
  assert.equal(hostGuard.quoteWinPathArg('C:\\Users\\demo\\app.asar'), '"C:\\Users\\demo\\app.asar"');

  const root = makeTempDir('acv-w30-winpath-');
  const stateDir = path.join(root, 'state');
  fs.mkdirSync(stateDir, { recursive: true });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const launcher = hostGuard.ensureWindowsSilentLauncher({
    stateDir,
    nodePath: 'C:\\Tools\\Node Dir\\',
    cliPath: path.join(stateDir, 'cli.js'),
    targetPath: path.join(root, 'Antigravity', 'resources', 'app.asar')
  });
  assert.ok(launcher.cmdLine.startsWith('"C:\\Tools\\Node Dir\\\\" '));

  const inspected = hostGuard.inspectWindowsSilentLauncher({
    stateDir,
    _existsSync: (p) => p === 'C:\\Tools\\Node Dir\\' || p === path.join(stateDir, 'cli.js')
  });
  assert.equal(inspected.exists, true);
  assert.equal(inspected.nodePath, 'C:\\Tools\\Node Dir\\');
  assert.equal(inspected.cliPath, path.join(stateDir, 'cli.js'));
  assert.equal(inspected.hasProperQuotes, true);
});

test('R30-06 (1): 社区广场与单帖 401 降级匿名重试成功后写回 anon 快照并清理失效 tok_* 内存缓存，20 秒窗口内不吞掉登录过期提示', async (t) => {
  communitySubmit.clearCommunityLoungeFeedCache();
  t.after(() => communitySubmit.clearCommunityLoungeFeedCache());

  const tmpDir = makeTempDir('acv-w30-401-cache-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const oauthStorePath = path.join(tmpDir, 'community-oauth.json');
  const hubThreadsCachePath = path.join(tmpDir, 'community-hub-cache.json');

  const token = 'gho_w30_revoke_token_123456';
  let revoked = false;
  let issuesHits = 0;

  const server = http.createServer((req, res) => {
    const parsed = new URL(req.url || '/', 'http://127.0.0.1');
    const auth = req.headers.authorization || '';
    if (revoked && auth === `Bearer ${token}`) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Bad credentials' }));
      return;
    }
    if (parsed.pathname.endsWith('/issues/310/comments')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([makeFakeComment(9001, 310, 'thread reply')]));
      return;
    }
    if (parsed.pathname.endsWith('/issues/310')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(makeFakeIssue(310, { title: 'Thread 310', comments: 1 })));
      return;
    }
    if (parsed.pathname.endsWith('/issues/comments')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([makeFakeComment(9001, 310, 'recent comment')]));
      return;
    }
    if (parsed.pathname.endsWith('/pulls')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([]));
      return;
    }
    if (parsed.pathname.endsWith('/issues')) {
      issuesHits += 1;
      const since = parsed.searchParams.get('since') || '';
      res.writeHead(200, {
        'Content-Type': 'application/json',
        ETag: auth ? '"etag-auth-1"' : '"etag-anon-1"'
      });
      if (since) {
        res.end(JSON.stringify([
          makeFakeIssue(311, { title: 'Fresh Thread 311', updated_at: '2026-04-02T01:00:00Z' })
        ]));
      } else {
        res.end(JSON.stringify([
          makeFakeIssue(communitySubmit.COMMUNITY_LOUNGE_ISSUE_NUMBER, { title: 'Lounge' }),
          makeFakeIssue(310, { title: 'Thread 310', comments: 1, updated_at: '2026-04-01T10:00:00Z' })
        ]));
      }
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'Not Found' }));
  });

  const addr = await listenServer(server);
  t.after(() => closeServer(server));

  const baseOpts = {
    apiBaseUrl: `http://127.0.0.1:${addr.port}`,
    oauthStorePath,
    hubThreadsCachePath,
    skipGhAuthLookup: true
  };
  const t0 = 1_760_000_000_000;

  communitySubmit.writeSavedOAuthRecord({
    accessToken: token,
    login: 'alice-valid',
    scope: 'public_repo'
  }, { oauthStorePath });

  const warmAll = await communitySubmit.fetchCommunityLoungeFeed(
    { mode: 'index', state: 'all' },
    { ...baseOpts, nowMs: t0 }
  );
  assert.equal(warmAll.ok, true);
  assert.equal(warmAll.authReady, true);
  assert.equal(warmAll.authLogin, 'alice-valid');

  const warmOpen = await communitySubmit.fetchCommunityLoungeFeed(
    { mode: 'index', state: 'open' },
    { ...baseOpts, nowMs: t0 + 1000 }
  );
  assert.equal(warmOpen.ok, true);
  assert.equal(warmOpen.authReady, true);

  revoked = true;
  const degradedRes = await communitySubmit.fetchCommunityLoungeFeed(
    { mode: 'index', state: 'all', force: true },
    { ...baseOpts, nowMs: t0 + 5000 }
  );
  assert.equal(degradedRes.ok, true);
  assert.equal(degradedRes.authExpired, true);
  assert.equal(degradedRes.degradedToAnonymous, true);
  assert.equal(degradedRes.authReady, false);
  assert.equal(degradedRes.authLogin, '');
  assert.ok(degradedRes.threads.some((item) => item.number === 311));

  const anonDiskSnap = communitySubmit.readHubThreadsDiskSnapshot(hubThreadsCachePath, 'anon');
  assert.ok(anonDiskSnap, '401 降级匿名重试成功后必须按 anon 指纹槽写回磁盘快照');
  assert.equal(anonDiskSnap.authCacheFingerprint, 'anon');
  assert.ok(anonDiskSnap.threadsMap.has(311));

  const withinWindowAll = await communitySubmit.fetchCommunityLoungeFeed(
    { mode: 'index', state: 'all' },
    { ...baseOpts, nowMs: t0 + 7000 }
  );
  assert.equal(withinWindowAll.ok, true);
  assert.equal(withinWindowAll.fromCache, false);
  assert.equal(withinWindowAll.authExpired, true);
  assert.equal(withinWindowAll.degradedToAnonymous, true);
  assert.equal(withinWindowAll.authReady, false);
  assert.equal(withinWindowAll.authLogin, '');

  const withinWindowOpen = await communitySubmit.fetchCommunityLoungeFeed(
    { mode: 'index', state: 'open' },
    { ...baseOpts, nowMs: t0 + 8000 }
  );
  assert.equal(withinWindowOpen.ok, true);
  assert.equal(withinWindowOpen.fromCache, false);
  assert.equal(withinWindowOpen.authExpired, true);
  assert.equal(withinWindowOpen.authReady, false);

  communitySubmit.clearSavedOAuthRecord({ oauthStorePath });
  const anonNext = await communitySubmit.fetchCommunityLoungeFeed(
    { mode: 'index', state: 'all', force: true },
    { ...baseOpts, nowMs: t0 + 10_000 }
  );
  assert.equal(anonNext.ok, true);
  assert.equal(anonNext.syncMode, 'incremental');
  assert.equal(anonNext.authExpired, undefined);
  assert.ok(anonNext.threads.some((item) => item.number === 311));
  assert.ok(issuesHits >= 4);

  revoked = false;
  communitySubmit.writeSavedOAuthRecord({
    accessToken: token,
    login: 'alice-valid',
    scope: 'public_repo'
  }, { oauthStorePath });
  const warmThread = await communitySubmit.fetchCommunityLoungeFeed(
    { mode: 'thread', number: 310 },
    { ...baseOpts, nowMs: t0 + 12_000 }
  );
  assert.equal(warmThread.ok, true);
  assert.equal(warmThread.authReady, true);

  revoked = true;
  const degradedThread = await communitySubmit.fetchCommunityLoungeFeed(
    { mode: 'thread', number: 310, force: true },
    { ...baseOpts, nowMs: t0 + 13_000 }
  );
  assert.equal(degradedThread.ok, true);
  assert.equal(degradedThread.authExpired, true);
  assert.equal(degradedThread.authReady, false);

  const threadWithinWindow = await communitySubmit.fetchCommunityLoungeFeed(
    { mode: 'thread', number: 310 },
    { ...baseOpts, nowMs: t0 + 14_000 }
  );
  assert.equal(threadWithinWindow.ok, true);
  assert.equal(threadWithinWindow.fromCache, false);
  assert.equal(threadWithinWindow.authExpired, true);
  assert.equal(threadWithinWindow.authReady, false);
});

test('R30-06 (2): 增量翻页并发拉取出现任一额外分页失败时严禁前推 lastFullSyncIso 游标，下次同步完整补拉不漏帖', async (t) => {
  communitySubmit.clearCommunityLoungeFeedCache();
  t.after(() => communitySubmit.clearCommunityLoungeFeedCache());

  const tmpDir = makeTempDir('acv-w30-inc-cursor-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const hubThreadsCachePath = path.join(tmpDir, 'community-hub-cache.json');

  let failPage2Once = true;
  let seenSinceParams = [];
  let seenIfNoneMatchOnInc = [];
  let modeStage = 'full';

  const page1IncIssues = Array.from({ length: 10 }, (_, idx) => makeFakeIssue(400 + idx, {
    title: `Inc Page1 #${400 + idx}`,
    updated_at: `2026-04-05T12:0${idx}:00Z`
  }));
  const page2IncIssues = [
    makeFakeIssue(420, { title: 'Inc Page2 #420', updated_at: '2026-04-03T08:00:00Z' }),
    makeFakeIssue(421, { title: 'Inc Page2 #421', updated_at: '2026-04-03T07:00:00Z' })
  ];

  const server = http.createServer((req, res) => {
    const parsed = new URL(req.url || '/', 'http://127.0.0.1');
    if (parsed.pathname.endsWith('/issues/comments')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([]));
      return;
    }
    if (parsed.pathname.endsWith('/pulls')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([]));
      return;
    }
    if (parsed.pathname.endsWith('/issues')) {
      const page = Number(parsed.searchParams.get('page') || '1');
      const since = parsed.searchParams.get('since') || '';
      if (modeStage === 'full') {
        res.writeHead(200, { 'Content-Type': 'application/json', ETag: '"etag-full-1"' });
        res.end(JSON.stringify([
          makeFakeIssue(communitySubmit.COMMUNITY_LOUNGE_ISSUE_NUMBER, {
            title: 'Lounge',
            updated_at: '2026-04-01T00:00:00Z'
          }),
          makeFakeIssue(300, {
            title: 'Baseline #300',
            updated_at: '2026-04-02T00:00:00Z'
          })
        ]));
        return;
      }

      if (page === 1) {
        seenSinceParams.push(since);
        seenIfNoneMatchOnInc.push(req.headers['if-none-match'] || '');
        if (req.headers['if-none-match'] === '"etag-inc-p1"') {
          res.writeHead(304, { ETag: '"etag-inc-p1"' });
          res.end();
          return;
        }
        const baseUrl = `http://127.0.0.1:${addr.port}/repos/elviscjn-cjn/antigravity-context-viewer/issues`;
        res.writeHead(200, {
          'Content-Type': 'application/json',
          ETag: '"etag-inc-p1"',
          Link: `<${baseUrl}?page=2>; rel="next", <${baseUrl}?page=2>; rel="last"`
        });
        res.end(JSON.stringify(page1IncIssues));
        return;
      }

      if (page === 2) {
        if (failPage2Once) {
          failPage2Once = false;
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Internal Server Error' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(page2IncIssues));
        return;
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([]));
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'Not Found' }));
  });

  const addr = await listenServer(server);
  t.after(() => closeServer(server));

  const baseOpts = {
    apiBaseUrl: `http://127.0.0.1:${addr.port}`,
    hubThreadsCachePath,
    perPage: 10,
    skipGhAuthLookup: true,
    disableOAuthFileStore: true
  };
  const t0 = 1_760_100_000_000;

  const fullRes = await communitySubmit.fetchCommunityLoungeFeed(
    { mode: 'index' },
    { ...baseOpts, nowMs: t0 }
  );
  assert.equal(fullRes.ok, true);
  assert.equal(fullRes.syncMode, 'full');
  const baselineCursor = fullRes.lastFullSyncIso;
  assert.equal(baselineCursor, '2026-04-01T23:59:00.000Z');

  modeStage = 'incremental';
  const partialIncRes = await communitySubmit.fetchCommunityLoungeFeed(
    { mode: 'index', force: true },
    { ...baseOpts, nowMs: t0 + 30_000 }
  );
  assert.equal(partialIncRes.ok, true);
  assert.equal(partialIncRes.syncMode, 'incremental');
  assert.equal(partialIncRes.partialIncrementalSync, true);
  assert.equal(partialIncRes.lastFullSyncIso, baselineCursor);
  assert.equal(partialIncRes.threads.some((item) => item.number === 400), true);
  assert.equal(partialIncRes.threads.some((item) => item.number === 420), false);

  const snapAfterPartial = communitySubmit.readHubThreadsDiskSnapshot(hubThreadsCachePath, 'anon');
  assert.ok(snapAfterPartial);
  assert.equal(snapAfterPartial.lastFullSyncIso, baselineCursor);
  assert.equal(snapAfterPartial.issuesEtag, '');

  const recoveredIncRes = await communitySubmit.fetchCommunityLoungeFeed(
    { mode: 'index' },
    { ...baseOpts, nowMs: t0 + 35_000 }
  );
  assert.equal(recoveredIncRes.ok, true);
  assert.equal(recoveredIncRes.syncMode, 'incremental');
  assert.equal(recoveredIncRes.partialIncrementalSync, undefined);
  assert.equal(seenSinceParams.length, 2);
  assert.equal(seenSinceParams[1], baselineCursor);
  assert.equal(seenIfNoneMatchOnInc[1], '');
  assert.equal(recoveredIncRes.threads.some((item) => item.number === 420), true);
  assert.equal(recoveredIncRes.threads.some((item) => item.number === 421), true);
  assert.equal(recoveredIncRes.lastFullSyncIso, '2026-04-05T12:08:00.000Z');
});

test('R30-06 (3): OAuth 凭据与广场磁盘快照 renameSync 遭遇 EPERM/EBUSY/EACCES 瞬态锁冲突时退避重试成功，硬错误安全清理临时文件', (t) => {
  const tmpDir = makeTempDir('acv-w30-rename-retry-');
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const oauthStorePath = path.join(tmpDir, 'oauth.json');
  const oauthMock = makeTransientRenameFs(['EPERM', 'EBUSY', 'EACCES']);
  const oauthRes = communitySubmit.writeSavedOAuthRecord({
    accessToken: 'gho_w30_retry_token_999999',
    login: 'retry-user',
    scope: 'public_repo'
  }, {
    oauthStorePath,
    _fs: oauthMock.fsImpl,
    renameRetryDelaysMs: [1, 1, 1]
  });
  assert.equal(oauthRes.ok, true);
  assert.equal(oauthMock.calls.length, 4);
  const readBackOAuth = communitySubmit.readSavedOAuthRecord({ oauthStorePath });
  assert.equal(readBackOAuth?.token, 'gho_w30_retry_token_999999');
  assert.equal(readBackOAuth?.login, 'retry-user');

  const cachePath = path.join(tmpDir, 'hub-cache.json');
  const snapMock = makeTransientRenameFs(['EBUSY', 'EPERM', 'EACCES']);
  const normThread = communitySubmit.normalizeLoungeThreadRecord(makeFakeIssue(501, { title: 'Snapshot #501' }), null);
  const okSnap = communitySubmit.writeHubThreadsDiskSnapshot(cachePath, {
    version: 1,
    repo: communitySubmit.COMMUNITY_REPO_FULL,
    authCacheFingerprint: 'anon',
    lastFullSyncIso: '2026-04-01T00:00:00.000Z',
    lastSyncedAt: 1_760_200_000_000,
    issuesEtag: '"etag-501"',
    issuesEtagUrl: '',
    pullsEtag: '',
    pullsEtagUrl: '',
    recentCommentsEtag: '',
    recentComments: [],
    threadsMap: new Map([[501, normThread]]),
    prMetaMap: new Map()
  }, {
    _fs: snapMock.fsImpl,
    renameRetryDelaysMs: [1, 1, 1]
  });
  assert.equal(okSnap, true);
  assert.equal(snapMock.calls.length, 4);
  const readBackSnap = communitySubmit.readHubThreadsDiskSnapshot(cachePath, 'anon');
  assert.ok(readBackSnap);
  assert.equal(readBackSnap.threadsMap.has(501), true);

  const fatalMock = makeTransientRenameFs(['ENOSPC']);
  const fatalRes = communitySubmit.writeSavedOAuthRecord({
    accessToken: 'gho_w30_fatal_token_888888',
    login: 'fatal-user',
    scope: 'public_repo'
  }, {
    oauthStorePath: path.join(tmpDir, 'oauth-fatal.json'),
    _fs: fatalMock.fsImpl,
    renameRetryDelaysMs: [1, 1]
  });
  assert.equal(fatalRes.ok, false);
  assert.equal(fatalMock.calls.length, 1);
  const leftoverTmps = fs.readdirSync(tmpDir).filter((name) => name.endsWith('.tmp'));
  assert.deepEqual(leftoverTmps, []);
});
