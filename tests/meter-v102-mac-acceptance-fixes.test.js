'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const vm = require('node:vm');

process.env.AG_METER_TEST_MODE = '1';

const ROOT_DIR = path.resolve(__dirname, '..');
const { builtinAsar } = require('../lib/asar-engine');
const { install } = require('../lib/install');
const { restore } = require('../lib/restore');
const {
  ALLOWED_ROUTES,
  LIVE_CAPABILITIES,
  createLiveRequestHandler
} = require('../lib/live-host');
const accountsMod = require('../lib/meter-accounts');
const { formatCliInstallTerminalHint } = require('../cli');

const SAMPLE_V238_UTILS = `"use strict";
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

async function createMockAsar(dir, version, utilsSource) {
  const rand = Math.random().toString(36).slice(2, 8);
  const src = path.join(dir, `src-${version}-${rand}`);
  fs.mkdirSync(path.join(src, 'dist'), { recursive: true });
  fs.writeFileSync(path.join(src, 'package.json'), JSON.stringify({ name: 'antigravity', version }), 'utf8');
  fs.writeFileSync(path.join(src, 'dist', 'utils.js'), utilsSource, 'utf8');
  fs.writeFileSync(path.join(src, 'dist', 'preload.js'), '"use strict";\nconst electron_1 = require("electron");\n', 'utf8');
  const out = path.join(dir, `app-${version}-${rand}.asar`);
  await builtinAsar.createPackageWithOptions(src, out, {});
  fs.rmSync(src, { recursive: true, force: true });
  return out;
}

function collectFilesRecursive(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...collectFilesRecursive(full));
    else out.push(full);
  }
  return out;
}

function postJsonHttp(port, routePath, token, payload = {}) {
  return new Promise((resolve, reject) => {
    const raw = JSON.stringify(payload);
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: routePath,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(raw),
        'Origin': 'http://127.0.0.1:49999',
        'X-AG-Context-Token': token
      }
    }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(body); } catch { }
        resolve({ status: res.statusCode, body, json });
      });
    });
    req.on('error', reject);
    req.end(raw);
  });
}

// ============================================================================
// 缺陷 1 [P0]: 全仓零 callLiveHttpRoute + 7 条 live-host 路由三端对齐与真 HTTP 实测
// ============================================================================

test('缺陷1 [P0]: src/renderer 与 meter-renderer.js 零 callLiveHttpRoute，且 7 条 live-host 路由三端对齐', () => {
  const rendererDir = path.join(ROOT_DIR, 'src', 'renderer');
  const jsFiles = collectFilesRecursive(rendererDir).filter((f) => f.endsWith('.js'));
  const hits = [];
  for (const fp of [...jsFiles, path.join(ROOT_DIR, 'lib', 'meter-renderer.js')]) {
    const txt = fs.readFileSync(fp, 'utf8');
    const matches = txt.match(/\bcallLiveHttpRoute\b/g);
    if (matches && matches.length > 0) {
      hits.push(`${path.relative(ROOT_DIR, fp)}:${matches.length}`);
    }
  }
  assert.deepEqual(hits, [], `全仓不得残留未定义桥接函数 callLiveHttpRoute，实际命中: ${hits.join(', ')}`);

  const requiredRoutes = [
    ['/host-theme', 'hostTheme'],
    ['/export-session-meta', 'exportSession'],
    ['/export-session', 'exportSession'],
    ['/reveal-local-file', 'revealLocalFile'],
    ['/host-install-path', 'hostInstallPath'],
    ['/host-guard-status', 'hostGuard'],
    ['/host-guard-action', 'hostGuard']
  ];
  const builtRenderer = fs.readFileSync(path.join(ROOT_DIR, 'lib', 'meter-renderer.js'), 'utf8');

  for (const [route, capKey] of requiredRoutes) {
    assert.ok(ALLOWED_ROUTES.includes(route), `live-host ALLOWED_ROUTES 必须包含 ${route}`);
    assert.equal(LIVE_CAPABILITIES[capKey], true, `live-host LIVE_CAPABILITIES 必须声明 ${capKey}: true`);
    assert.ok(
      builtRenderer.includes(`'${route}': '${capKey}'`),
      `meter-renderer.js hasLiveRouteCapability 必须映射 ${route} -> ${capKey}`
    );
    assert.ok(
      builtRenderer.includes(`postLiveHttpEndpoint('${route}'`),
      `meter-renderer.js 必须通过 postLiveHttpEndpoint 调用 ${route}`
    );
  }
});

test('缺陷1 [P0]: live-host HTTP 桥接 7 条路由实测返回 HTTP 200 并成功响应', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v102-live-routes-'));
  const prevAgDir = process.env.AG_DIR;
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  const agDir = path.join(tmpDir, 'ag-dir');
  const stateDir = path.join(tmpDir, 'state');
  const sessionId = 'v102-export-session-test';
  const transcriptPath = path.join(agDir, 'brain', sessionId, '.system_generated', 'logs', 'transcript.jsonl');
  fs.mkdirSync(path.dirname(transcriptPath), { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(
    transcriptPath,
    [
      JSON.stringify({
        step_index: 1,
        type: 'USER_INPUT',
        created_at: '2026-12-05T10:00:00.000Z',
        content: '<USER_REQUEST>\n你好，测试 live HTTP 导出\n</USER_REQUEST>'
      }),
      JSON.stringify({
        step_index: 2,
        type: 'PLANNER_RESPONSE',
        created_at: '2026-12-05T10:00:02.000Z',
        model: 'gemini-3-pro',
        content: '导出成功！'
      })
    ].join('\n') + '\n',
    'utf8'
  );
  const sampleFile = path.join(tmpDir, 'sample-note.md');
  fs.writeFileSync(sampleFile, '# sample\n', 'utf8');

  process.env.AG_DIR = agDir;
  process.env.AG_METER_STATE_DIR = stateDir;

  // 隔离 /reveal-local-file，避免测试在宿主桌面弹出真实文件管理器窗口
  const revealModPath = require.resolve('../lib/meter-file-reveal');
  const revealMod = require(revealModPath);
  const origRevealFn = revealMod.revealLocalFileInManager;
  const revealedUris = [];
  revealMod.revealLocalFileInManager = (rawUri) => {
    revealedUris.push(rawUri);
    return { ok: true, status: 'file_revealed', method: 'test-stub', targetPath: sampleFile, openedPath: sampleFile };
  };

  const secret = 'test-v102-live-secret-token';
  const server = http.createServer(createLiveRequestHandler({
    api: { origin: 'http://127.0.0.1:49999', call: async () => ({}) },
    secret,
    getAllowedOrigins: () => ['http://127.0.0.1:49999']
  }));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  t.after(async () => {
    revealMod.revealLocalFileInManager = origRevealFn;
    await new Promise((resolve) => server.close(resolve));
    if (prevAgDir === undefined) delete process.env.AG_DIR;
    else process.env.AG_DIR = prevAgDir;
    if (prevStateDir === undefined) delete process.env.AG_METER_STATE_DIR;
    else process.env.AG_METER_STATE_DIR = prevStateDir;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const themeRes = await postJsonHttp(port, '/host-theme', secret, { action: 'get' });
  assert.equal(themeRes.status, 200);
  assert.equal(themeRes.json?.backendSource, 'live-host');

  const metaRes = await postJsonHttp(port, '/export-session-meta', secret, { conversationId: sessionId });
  assert.equal(metaRes.status, 200);
  assert.equal(metaRes.json?.ok, true);
  assert.equal(metaRes.json?.backendSource, 'live-host');

  const exportRes = await postJsonHttp(port, '/export-session', secret, {
    conversationId: sessionId,
    format: 'markdown',
    title: 'v102 live export'
  });
  assert.equal(exportRes.status, 200);
  assert.equal(exportRes.json?.ok, true);
  assert.equal(exportRes.json?.backendSource, 'live-host');
  assert.match(String(exportRes.json?.content || ''), /测试 live HTTP 导出/);

  const revealRes = await postJsonHttp(port, '/reveal-local-file', secret, { uri: sampleFile });
  assert.equal(revealRes.status, 200);
  assert.equal(revealRes.json?.ok, true);
  assert.equal(revealRes.json?.backendSource, 'live-host');
  assert.deepEqual(revealedUris, [sampleFile]);

  const pathRes = await postJsonHttp(port, '/host-install-path', secret, { action: 'get' });
  assert.equal(pathRes.status, 200);
  assert.equal(pathRes.json?.ok, true);
  assert.equal(pathRes.json?.backendSource, 'live-host');

  const guardStatusRes = await postJsonHttp(port, '/host-guard-status', secret, {});
  assert.equal(guardStatusRes.status, 200);
  assert.equal(guardStatusRes.json?.backendSource, 'live-host');

  const guardActionRes = await postJsonHttp(port, '/host-guard-action', secret, { action: 'status' });
  assert.equal(guardActionRes.status, 200);
  assert.equal(guardActionRes.json?.ok, true);
  assert.equal(guardActionRes.json?.backendSource, 'live-host');
});

// ============================================================================
// 缺陷 2 [P0]: #119-B macOS --force-mac-asar 安装与还原期间 .app 内零 .lock / .tmp 污染
// ============================================================================

test('缺陷2 [P0] #119-B: macOS install 与 restore 重签时 .app/Contents/Resources/ 不存在任何 .lock 或临时文件', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v102-mac-119b-'));
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  const stateDir = path.join(tmpDir, 'state');
  process.env.AG_METER_STATE_DIR = stateDir;
  t.after(() => {
    if (prevStateDir === undefined) delete process.env.AG_METER_STATE_DIR;
    else process.env.AG_METER_STATE_DIR = prevStateDir;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const bundleDir = path.join(tmpDir, 'Antigravity.app');
  const resDir = path.join(bundleDir, 'Contents', 'Resources');
  fs.mkdirSync(resDir, { recursive: true });
  fs.writeFileSync(
    path.join(bundleDir, 'Contents', 'Info.plist'),
    `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
  <key>CFBundleExecutable</key><string>Antigravity</string>
  <key>ElectronAsarIntegrity</key>
  <dict><key>Resources/app.asar</key><dict><key>algorithm</key><string>SHA256</string><key>hash</key><string>deadbeef</string></dict></dict>
</dict></plist>`,
    'utf8'
  );
  const macAsarPath = path.join(resDir, 'app.asar');
  const cleanAsar = await createMockAsar(tmpDir, '2.38.0', SAMPLE_V238_UTILS);
  fs.copyFileSync(cleanAsar, macAsarPath);

  // 预先模拟旧版本遗留的死亡 PID 陈旧锁文件，验证重签前会被自动清理
  fs.writeFileSync(macAsarPath + '.lock', '999999', 'utf8');

  const observedSnapshots = [];
  let signedValid = false;
  let sealedFileList = null;

  const mockCodesignExec = (_bin, args) => {
    if (args[0] === '-dv') {
      return 'Signature=adhoc\nTeamIdentifier=not set\nSealed Resources version=2';
    }
    if (args[0] === '--force') {
      const entriesNow = collectFilesRecursive(bundleDir).map((p) => path.relative(bundleDir, p).replace(/\\/g, '/'));
      observedSnapshots.push({ phase: 'codesign_force', entries: entriesNow });
      // 严禁任何 .lock / .tmp 文件进入封签目录
      const dirty = entriesNow.filter((rel) => /\.lock$|\.tmp|app\.asar\.tmp_|restore_tmp_/i.test(rel));
      assert.deepEqual(dirty, [], `codesign 封签瞬间 .app 内不得存在任何锁或临时文件: ${dirty.join(', ')}`);
      sealedFileList = entriesNow.slice();
      signedValid = true;
      return '';
    }
    if (args[0] === '--verify') {
      if (!signedValid) {
        const err = new Error('a sealed resource is missing or invalid');
        err.stderr = 'a sealed resource is missing or invalid';
        throw err;
      }
      const entriesNow = collectFilesRecursive(bundleDir).map((p) => path.relative(bundleDir, p).replace(/\\/g, '/'));
      for (const sealed of (sealedFileList || [])) {
        assert.ok(entriesNow.includes(sealed), `codesign --verify 失败: file missing: ${sealed}`);
      }
      return 'valid on disk';
    }
    return '';
  };

  // 1) install 路径
  const instRes = await install({
    path: macAsarPath,
    stateDir,
    allowIntegrityOverride: true,
    _platform: 'darwin',
    _execFileSync: mockCodesignExec,
    skipGuardRefresh: true,
    skipPluginRegistration: true,
    silent: true
  });
  assert.equal(instRes.macResign?.attempted, true);
  assert.equal(instRes.macResign?.ok, true);
  assert.equal(fs.existsSync(macAsarPath + '.lock'), false, 'install 结束后 .app 内不得存在 app.asar.lock');

  // 模拟 install 结束后外部再运行一次 codesign --verify（锁早已释放，封签列表所有文件必须仍存在！）
  assert.equal(mockCodesignExec('codesign', ['--verify', '--deep', '--strict', '--verbose=1', bundleDir]), 'valid on disk');
  const lockDir = path.join(stateDir, 'locks');
  assert.equal(fs.existsSync(lockDir), true, '锁文件应路由至外部 stateDir/locks 目录');
  assert.deepEqual(fs.readdirSync(lockDir), [], 'install 结束后外部锁文件必须已释放');

  // 2) restore（整包备份还原）路径
  signedValid = false;
  fs.writeFileSync(macAsarPath + '.lock', '999998', 'utf8');
  const resBackup = await restore({
    path: macAsarPath,
    stateDir,
    allowIntegrityOverride: true,
    _platform: 'darwin',
    _execFileSync: mockCodesignExec,
    skipHotDispose: true,
    skipPluginUnregistration: true,
    silent: true
  });
  assert.equal(resBackup.macResign?.attempted, true);
  assert.equal(resBackup.macResign?.ok, true);
  assert.equal(fs.existsSync(macAsarPath + '.lock'), false, 'restore 备份还原后 .app 内不得存在 app.asar.lock');
  assert.equal(mockCodesignExec('codesign', ['--verify', '--deep', '--strict', '--verbose=1', bundleDir]), 'valid on disk');
  assert.deepEqual(fs.readdirSync(lockDir), [], 'restore 结束后外部锁文件必须已释放');

  // 3) restore（--in-place 原位卸载）路径
  signedValid = false;
  await install({
    path: macAsarPath,
    stateDir,
    allowIntegrityOverride: true,
    _platform: 'darwin',
    _execFileSync: mockCodesignExec,
    skipGuardRefresh: true,
    skipPluginRegistration: true,
    silent: true
  });
  signedValid = false;
  const resInPlace = await restore({
    path: macAsarPath,
    stateDir,
    inPlace: true,
    allowIntegrityOverride: true,
    _platform: 'darwin',
    _execFileSync: mockCodesignExec,
    skipHotDispose: true,
    skipPluginUnregistration: true,
    silent: true
  });
  assert.equal(resInPlace.inPlaceCleaned, true);
  assert.equal(resInPlace.macResign?.attempted, true);
  assert.equal(resInPlace.macResign?.ok, true);
  assert.equal(fs.existsSync(macAsarPath + '.lock'), false, 'restore --in-place 后 .app 内不得存在 app.asar.lock');
  assert.equal(mockCodesignExec('codesign', ['--verify', '--deep', '--strict', '--verbose=1', bundleDir]), 'valid on disk');
  assert.ok(observedSnapshots.length >= 3, 'install、restore 备份、restore --in-place 三条路径均完成封签洁净检查');
});

// ============================================================================
// 缺陷 3 [P0]: live-host 同进程下不触发 120s 假回滚、状态不脑裂与 watch --persistent 提示
// ============================================================================

test('缺陷3 [P0]: live-host 同进程待手动重启 >120s 不假回滚，列表不误标目标为当前，宿主重启后同进程即时核验生效', async (t) => {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v102-live-switch-'));
  t.after(() => fs.rmSync(stateDir, { recursive: true, force: true }));

  let appliedEmail = 'a@example.com';
  const applyHistory = [];
  const credStore = {
    getPaths: () => ({
      desktopDbPath: path.join(stateDir, 'none-desktop.vscdb'),
      ideDbPath: path.join(stateDir, 'none-ide.vscdb'),
      googleAccountsPath: path.join(stateDir, 'google_accounts.json'),
      oauthCredsPath: path.join(stateDir, 'oauth_creds.json'),
      jetskiTokenPath: path.join(stateDir, 'jetski-token'),
      cliTokenPath: path.join(stateDir, 'cli-token')
    }),
    readWindowsSystemCredential: () => null,
    readMacKeychainCredential: () => ({ id_token_email: appliedEmail, token: { refresh_token: `ref-${appliedEmail}` } }),
    readLinuxSecretCredential: () => null,
    captureSnapshot: () => ({ email: appliedEmail }),
    applyCredential: ({ email }) => {
      appliedEmail = email;
      applyHistory.push(email);
      return { ok: true, stepResults: { osCred: { ok: true } } };
    },
    restoreSnapshot: (snap) => {
      appliedEmail = snap.email;
      applyHistory.push(`restore:${snap.email}`);
      return { ok: true };
    }
  };

  let fakeNow = 1_700_000_000_000;
  let hostEmail = 'a@example.com';
  let hostPid = 41001;

  const mgr = accountsMod.createAccountsManager({
    stateDir,
    credentialStore: credStore,
    executionMode: 'live-host',
    getHostPid: () => hostPid,
    now: () => fakeNow,
    getHostUserStatus: async () => ({ email: hostEmail }),
    restartLanguageServers: async () => ({ ok: true })
  });

  const exp = new Date(fakeNow + 3600000).toISOString();
  mgr.addAccountWithCredential({ email: 'a@example.com', accessToken: 'tok-a', refreshToken: 'ref-a', expiresAt: exp });
  mgr.addAccountWithCredential({ email: 'b@example.com', accessToken: 'tok-b', refreshToken: 'ref-b', expiresAt: exp });
  await mgr.detectCurrentActiveAccount();

  // 1) 免改盘手动切号（无 watch --persistent 自动重启能力）
  const swRes = await mgr.switchActiveAccount('b@example.com', {
    requiresClientRestart: true,
    allowManualRestartPending: true,
    canAutoRestart: false,
    executionMode: 'live-host',
    skipTokenRefresh: true,
    nowMs: fakeNow
  });
  assert.equal(swRes.ok, true);
  assert.equal(swRes.restartPending, true);
  assert.equal(swRes.manualRestartRequired, true);
  assert.equal(swRes.verifiedEffective, false);
  assert.match(String(swRes.message || ''), /watch\s+--persistent/i, '待手动重启提示必须告知 watch --persistent 可支持自动重启');
  assert.equal(appliedEmail, 'b@example.com', 'Keychain 应已写入目标账号 B 凭据');

  // 校验列表状态不脑裂：A 仍为当前，B 绝不能标为 isActive，而是 pendingRestartTarget
  const ovPending = mgr.getOverviewState();
  assert.equal(ovPending.activeAccountEmail, 'a@example.com');
  assert.equal(ovPending.pendingRestartTargetEmail, 'b@example.com');
  assert.equal(ovPending.pendingManualRestart, true);
  const accA = ovPending.accounts.find((x) => x.email === 'a@example.com');
  const accB = ovPending.accounts.find((x) => x.email === 'b@example.com');
  assert.equal(accA.isActive, true);
  assert.equal(accB.isActive, false, '未重启生效前禁止把目标账号 B 标为当前');
  assert.equal(accB.pendingRestartTarget, true);
  assert.equal(accB.pendingManualRestart, true);

  // 2) 时间推进 180 秒（> 120000ms），live-host 同进程且用户尚未手动重启：绝不能触发假回滚！
  fakeNow += 180_000;
  const detAfter180s = await mgr.detectCurrentActiveAccount();
  assert.equal(detAfter180s.email, 'a@example.com');
  assert.equal(detAfter180s.restartPending, true);
  assert.equal(detAfter180s.manualRestartRequired, true);
  assert.equal(appliedEmail, 'b@example.com', '超过 120s 仍等待手动重启时绝不能把 Keychain 凭据回滚回 A');
  assert.deepEqual(applyHistory, ['b@example.com'], '期间不得发生任何回滚写入');
  const ov180 = mgr.getOverviewState();
  assert.equal(ov180.autoSwitchStatus.lastError, null);
  assert.equal(ov180.autoSwitchStatus.lastResult.restartPending, true);

  // 3) 时间推进到 300 秒，用户手动重启客户端（live-host 自身 process.pid 不变，但宿主 GetUserStatus 回报 b@example.com）
  fakeNow += 120_000;
  hostPid = 42099;
  hostEmail = 'b@example.com';
  const detVerified = await mgr.detectCurrentActiveAccount();
  assert.equal(detVerified.email, 'b@example.com');
  const ovFinal = mgr.getOverviewState();
  assert.equal(ovFinal.activeAccountEmail, 'b@example.com');
  assert.equal(ovFinal.pendingRestartTargetEmail, null);
  assert.equal(ovFinal.autoSwitchStatus.lastResult.verifiedEffective, true);
  assert.equal(ovFinal.autoSwitchStatus.lastResult.restartPending, false);
  assert.equal(ovFinal.autoSwitchStatus.lastResult.manualRestartRequired, false);
  assert.equal(ovFinal.accounts.find((x) => x.email === 'b@example.com').isActive, true);
});

// ============================================================================
// 缺陷 4 [P1]: macOS Desktop 2.38.0 无 User/ 子目录 state.vscdb 探测与诊断
// ============================================================================

test('缺陷4 [P1]: 兼容 macOS Desktop 2.38.0 无 User/ 子目录 state.vscdb 路径探测与不存在时清晰跳过诊断', (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v102-mac-vscdb-'));
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

  // 场景 A: macOS 2.38.0 目录结构：Library/Application Support/Antigravity/globalStorage/state.vscdb（无 User/）
  const macHome238 = path.join(tmpRoot, 'mac-home-238');
  const mac238Db = path.join(macHome238, 'Library', 'Application Support', 'Antigravity', 'globalStorage', 'state.vscdb');
  fs.mkdirSync(path.dirname(mac238Db), { recursive: true });
  fs.writeFileSync(mac238Db, '', 'utf8');

  const store238 = accountsMod.createDefaultSystemCredentialStore({
    platform: 'darwin',
    homeDir: macHome238,
    disableOsKeyring: true
  });
  const paths238 = store238.getPaths();
  assert.equal(paths238.desktopDbPath, mac238Db, '必须探测命中无 User/ 子目录的 macOS 2.38.0 state.vscdb');
  assert.equal(paths238.desktopDbExists, true);
  assert.ok(paths238.desktopDbCandidates.length >= 2);

  // 场景 B: macOS 上 state.vscdb 均不存在时，不阻断 Keychain/CLI 同步并输出清晰诊断日志
  const macHomeEmpty = path.join(tmpRoot, 'mac-home-empty');
  fs.mkdirSync(macHomeEmpty, { recursive: true });
  const storeEmpty = accountsMod.createDefaultSystemCredentialStore({
    platform: 'darwin',
    homeDir: macHomeEmpty,
    disableOsKeyring: true
  });
  const pathsEmpty = storeEmpty.getPaths();
  assert.equal(pathsEmpty.desktopDbExists, false);
  const applyRes = storeEmpty.applyCredential({
    email: 'mac238@example.com',
    name: 'Mac User',
    accessToken: 'acc-tok',
    refreshToken: 'ref-tok',
    expiresAt: new Date(Date.now() + 3600000).toISOString()
  });
  assert.equal(applyRes.ok, true, '缺失 state.vscdb 时不得中断整体凭据同步');
  assert.equal(applyRes.stepResults.desktopDb?.skipped, true);
  assert.equal(applyRes.stepResults.desktopDb?.reason, 'state_db_not_found');
  assert.ok(Array.isArray(applyRes.stepResults.desktopDb?.checkedPaths) && applyRes.stepResults.desktopDb.checkedPaths.length >= 2);
});

// ============================================================================
// 缺陷 5 [P1] + 缺陷 3 前端: manualRestartRequired 弹窗不为绿色假成功，列表不标当前
// ============================================================================

function createMiniDom() {
  class MiniClassList {
    constructor(el) { this._el = el; this._set = new Set(); }
    _syncFromClassName(str) {
      this._set = new Set(String(str || '').split(/\s+/).filter(Boolean));
    }
    _syncToClassName() {
      this._el._className = Array.from(this._set).join(' ');
    }
    add(...cls) { cls.forEach((c) => { if (c) this._set.add(c); }); this._syncToClassName(); }
    remove(...cls) { cls.forEach((c) => this._set.delete(c)); this._syncToClassName(); }
    toggle(c, force) {
      if (force === undefined) {
        if (this._set.has(c)) this._set.delete(c);
        else this._set.add(c);
      } else if (force) this._set.add(c);
      else this._set.delete(c);
      this._syncToClassName();
    }
    contains(c) { return this._set.has(c); }
  }
  class MiniStyle {
    constructor() { this._map = new Map(); this.cssText = ''; }
    setProperty(k, v) { this._map.set(k, String(v)); }
    getPropertyValue(k) { return this._map.get(k) || ''; }
    removeProperty(k) { this._map.delete(k); }
  }
  class MiniEl {
    constructor(tag, doc) {
      this.tagName = String(tag || 'DIV').toUpperCase();
      this.ownerDocument = doc;
      this.children = [];
      this.parentElement = null;
      this.attrs = new Map();
      this.dataset = {};
      this.style = new MiniStyle();
      this.classList = new MiniClassList(this);
      this._className = '';
      this._textContent = '';
      this.hidden = false;
      this.disabled = false;
      this.id = '';
      this.listeners = new Map();
      this.shadowRoot = null;
    }
    get className() { return this._className; }
    set className(v) { this._className = String(v || ''); this.classList._syncFromClassName(this._className); }
    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this.children.map((c) => c.textContent).join('');
    }
    set textContent(v) { this._textContent = String(v ?? ''); this.children = []; }
    get innerHTML() { return this._textContent; }
    set innerHTML(v) { this._textContent = String(v ?? ''); this.children = []; }
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.body || cur === this.ownerDocument.documentElement || cur === this.ownerDocument.head) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    get nextSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return idx >= 0 && idx + 1 < this.parentElement.children.length ? this.parentElement.children[idx + 1] : null;
    }
    get firstChild() { return this.children[0] || null; }
    setAttribute(k, v) {
      const s = String(v);
      this.attrs.set(k, s);
      if (k === 'id') this.id = s;
      if (k === 'class') this.className = s;
    }
    getAttribute(k) {
      if (k === 'id') return this.id || null;
      if (k === 'class') return this.className || null;
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }
    hasAttribute(k) { return this.attrs.has(k) || (k === 'id' && Boolean(this.id)); }
    removeAttribute(k) { this.attrs.delete(k); }
    appendChild(child) {
      if (!child) return child;
      if (child.parentElement) child.remove();
      child.parentElement = this;
      this.children.push(child);
      return child;
    }
    insertBefore(child, ref) {
      if (!child) return child;
      if (child.parentElement) child.remove();
      child.parentElement = this;
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx >= 0) this.children.splice(idx, 0, child);
      else this.children.push(child);
      return child;
    }
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx >= 0) {
        this.children.splice(idx, 1);
        child.parentElement = null;
      }
      return child;
    }
    remove() {
      if (this.parentElement) this.parentElement.removeChild(this);
    }
    replaceChildren(...nodes) {
      for (const c of this.children.slice()) c.parentElement = null;
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    contains(other) {
      let cur = other;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    }
    attachShadow() {
      this.shadowRoot = new MiniEl('SHADOW', this.ownerDocument);
      this.shadowRoot.host = this;
      return this.shadowRoot;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
    matches(sel) {
      const parts = String(sel || '').split(',').map((s) => s.trim()).filter(Boolean);
      return parts.some((p) => {
        if (p.startsWith('#')) return this.id === p.slice(1);
        if (p.startsWith('.')) return this.classList.contains(p.slice(1));
        const attrEq = p.match(/^\[([^=\]]+)="([^"]*)"\]$/);
        if (attrEq) return this.getAttribute(attrEq[1]) === attrEq[2];
        const attrOnly = p.match(/^\[([^\]]+)\]$/);
        if (attrOnly) return this.hasAttribute(attrOnly[1]);
        return this.tagName === p.toUpperCase();
      });
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const ch of node.children) {
          if (ch.matches(sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    getElementById(id) { return this.querySelector(`#${id}`); }
    getBoundingClientRect() { return { left: 0, top: 0, width: 220, height: 34, right: 220, bottom: 34 }; }
  }
  const doc = {
    createElement(tag) { return new MiniEl(tag, doc); },
    createElementNS(_ns, tag) { return new MiniEl(tag, doc); },
    listeners: new Map(),
    addEventListener(t, fn) { if (!this.listeners.has(t)) this.listeners.set(t, new Set()); this.listeners.get(t).add(fn); },
    removeEventListener(t, fn) { this.listeners.get(t)?.delete(fn); },
    querySelectorAll(sel) { return this.documentElement.querySelectorAll(sel); },
    querySelector(sel) { return this.documentElement.querySelector(sel); },
    getElementById(id) { return this.documentElement.getElementById(id); }
  };
  doc.documentElement = new MiniEl('HTML', doc);
  doc.head = new MiniEl('HEAD', doc);
  doc.body = new MiniEl('BODY', doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  const win = {
    document: doc,
    addEventListener() { },
    removeEventListener() { },
    setTimeout,
    clearTimeout,
    getComputedStyle: () => ({
      fontSize: '13px',
      fontWeight: '400',
      lineHeight: '20px',
      color: 'rgb(220, 220, 220)',
      backgroundColor: 'rgba(0, 0, 0, 0)',
      paddingLeft: '10px',
      paddingRight: '10px',
      borderRadius: '8px',
      height: '32px'
    })
  };
  return { doc, win };
}

test('缺陷5 [P1] + 缺陷3前端: manualRestartRequired 切号弹窗绝不显示绿色已核实标题，且账号列表将未生效目标标为待重启而非当前', () => {
  const { doc } = createMiniDom();
  const mainSrc = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'main.js'), 'utf8');
  const i18nSrc = fs.readFileSync(path.join(ROOT_DIR, 'src', 'renderer', 'i18n.js'), 'utf8');

  // 1) 从 i18n.js 校验三语文案
  const i18nCtx = { Object };
  vm.runInNewContext(`${i18nSrc}\nthis._PANEL_I18N = PANEL_I18N;`, i18nCtx);
  const dict = i18nCtx._PANEL_I18N;
  assert.equal(dict['accountsPage.switchOverlayPendingRestart']['zh-CN'], '凭据已写入，待重启生效');
  assert.equal(dict['accountsPage.switchOverlayPendingRestart']['zh-TW'], '憑據已寫入，待重啟生效');
  assert.equal(dict['accountsPage.switchOverlayPendingRestart'].en, 'Credentials written · Restart required');
  assert.notEqual(
    dict['accountsPage.switchOverlayPendingRestart']['zh-CN'],
    dict['accountsPage.switchOverlayDone']['zh-CN']
  );

  // 2) 直接提取并运行 createAccountSwitchOverlayController，断言 phase: 'manual' 不得呈现绿色 is-done 与 ✓
  const ctrlStart = mainSrc.indexOf('  function createAccountSwitchOverlayController() {');
  const ctrlEnd = mainSrc.indexOf('\n  accountSwitchOverlayCtrl = createAccountSwitchOverlayController();', ctrlStart);
  assert.ok(ctrlStart > 0 && ctrlEnd > ctrlStart);
  const ctrlSnippet = mainSrc.slice(ctrlStart, ctrlEnd);
  const ovSandbox = {
    document: doc,
    setTimeout,
    clearTimeout,
    syncHostSettingsThemeAttrs: () => { },
    t: (k) => dict[k]?.['zh-CN'] || k
  };
  vm.runInNewContext(`${ctrlSnippet}\nthis.ctrl = createAccountSwitchOverlayController();`, ovSandbox);
  const ctrl = ovSandbox.ctrl;

  ctrl.show({
    phase: 'manual',
    email: 'b@example.com',
    fromEmail: 'a@example.com',
    title: ovSandbox.t('accountsPage.switchOverlayPendingRestart'),
    detail: '已写入目标账号凭据，请手动完全退出并重启 Antigravity 客户端后生效（改用 node cli.js watch --persistent 启动可支持自动重启）',
    canCancel: true,
    onCancel: () => ctrl.hide()
  });
  const shadow = ctrl.getShadowRoot();
  const card = shadow.getElementById('ag-account-switch-overlay-card');
  const icon = card.querySelector('.ag-sw-icon');
  const titleEl = card.querySelector('.ag-sw-title');
  assert.equal(card.classList.contains('is-done'), false, 'manualRestartRequired 弹窗绝不能带绿色 .is-done 类');
  assert.equal(card.classList.contains('is-pending'), true, 'manualRestartRequired 弹窗应带中性/待办 .is-pending 类');
  assert.notEqual(icon.textContent, '✓', 'manualRestartRequired 弹窗图标绝不能为绿色勾号 ✓');
  assert.equal(titleEl.textContent, '凭据已写入，待重启生效');
  assert.notEqual(titleEl.textContent, '账号切换已核实生效');

  // 核实只有在 phase: 'done'（真正重启并核验通过）时才展示绿色 ✓ 标题
  ctrl.show({
    phase: 'done',
    email: 'b@example.com',
    title: ovSandbox.t('accountsPage.switchOverlayDone'),
    detail: 'b@example.com'
  });
  assert.equal(card.classList.contains('is-done'), true);
  assert.equal(card.classList.contains('is-pending'), false);
  assert.equal(icon.textContent, '✓');
  assert.equal(titleEl.textContent, '账号切换已核实生效');

  // 同时校验 triggerSmoothAccountSwitch 源码对 phase: 'manual' 使用 switchOverlayPendingRestart 而非 switchOverlayDone
  const manualBlockStart = mainSrc.indexOf("phase: 'manual',");
  assert.ok(manualBlockStart > 0);
  const manualBlock = mainSrc.slice(manualBlockStart, manualBlockStart + 420);
  assert.match(manualBlock, /title:\s*t\('accountsPage\.switchOverlayPendingRestart'\)/);
  assert.doesNotMatch(manualBlock, /switchOverlayDone/);

  // 3) 校验原生设置账号页 renderHostAccountsPage：未生效目标 B 不标「当前」，显示「待重启生效」；原账号 A 仍为「当前」
  const uiApi = require('../src/renderer/context-settings-ui');
  assert.ok(uiApi && typeof uiApi.renderHostAccountsPage === 'function');

  const root = doc.createElement('div');
  const acRoot = doc.createElement('div');
  acRoot.id = 'ag-ac-root';
  const rowsBox = doc.createElement('div');
  rowsBox.id = 'ag-ac-rows';
  acRoot.appendChild(rowsBox);
  root.appendChild(acRoot);

  uiApi.renderHostAccountsPage(root, {
    accounts: [
      { accountId: 'a', email: 'a@example.com', name: 'A', isActive: true, pendingRestartTarget: false, hasRefreshToken: true },
      { accountId: 'b', email: 'b@example.com', name: 'B', isActive: false, pendingRestartTarget: true, pendingManualRestart: true, hasRefreshToken: true }
    ],
    activeAccount: { accountId: 'a', email: 'a@example.com', name: 'A', isActive: true },
    labels: { currentTag: '当前', pendingRestartTag: '待重启生效' }
  });

  const rowA = rowsBox.querySelector('[data-account-email="a@example.com"]');
  const rowB = rowsBox.querySelector('[data-account-email="b@example.com"]');
  assert.ok(rowA && rowB);
  assert.equal(rowA.classList.contains('is-active'), true);
  assert.equal(rowB.classList.contains('is-active'), false, '待重启目标 B 列表行不得标为 .is-active');
  assert.equal(rowB.classList.contains('is-pending-restart'), true);
  assert.ok(rowB.querySelector('[data-ac-pending-restart="true"]'), '待重启目标 B 必须展示「待重启生效」标签');
  assert.equal(rowB.querySelector('[data-ac-pending-restart="true"]').textContent, '待重启生效');
  assert.equal(rowB.querySelector('.ag-ac-mini-tag.is-active'), null, '待重启目标 B 不得显示「当前」标签');
});

// ============================================================================
// 缺陷 6 [P2]: 侧边栏 #ag-sidebar-insights-btn 全局唯一去重 & macOS install-cli 文案
// ============================================================================

test('缺陷6 [P2]: #ag-sidebar-insights-btn 在多次挂载、宿主重挂载与孤儿重复节点场景下数量恒为 1', () => {
  const insightsMod = require('../src/renderer/insights-and-views');
  const { doc, win } = createMiniDom();

  const sidebar = doc.createElement('aside');
  const navList = doc.createElement('div');
  const newChat = doc.createElement('button');
  newChat.setAttribute('data-testid', 'new-conversation-button');
  newChat.textContent = '新建会话';
  const pluginsBtn = doc.createElement('button');
  pluginsBtn.setAttribute('data-testid', 'plugins-button');
  pluginsBtn.textContent = '自定义扩展';
  navList.appendChild(newChat);
  navList.appendChild(pluginsBtn);
  sidebar.appendChild(navList);
  doc.body.appendChild(sidebar);

  const ctrl1 = insightsMod.createSidebarInsightsHostController({
    document: doc,
    window: win,
    lang: 'zh-CN'
  });

  assert.equal(ctrl1.syncMount('zh-CN'), true);
  assert.equal(doc.querySelectorAll('#ag-sidebar-insights-btn').length, 1);

  // 模拟宿主重渲染/插件页切换时残留一个重复孤儿按钮（并排两个 #ag-sidebar-insights-btn）
  const dupBtn = doc.createElement('button');
  dupBtn.id = 'ag-sidebar-insights-btn';
  dupBtn.setAttribute('data-ag-sidebar-insights', 'true');
  dupBtn.textContent = '上下文汇总';
  navList.appendChild(dupBtn);
  assert.equal(doc.querySelectorAll('#ag-sidebar-insights-btn').length, 2, '前提：先构造出 2 个重复按钮');

  // 再次 syncMount 必须打破 fast-path 并立即去重至 1 个
  assert.equal(ctrl1.syncMount('zh-CN'), true);
  assert.equal(doc.querySelectorAll('#ag-sidebar-insights-btn').length, 1, 'syncMount 后必须严格去重为 1 个');
  assert.equal(doc.querySelectorAll('[data-ag-sidebar-insights="true"]').length, 1);

  // 模拟热重载 / 第二个控制器实例重复挂载：依然全局唯一为 1 个
  const ctrl2 = insightsMod.createSidebarInsightsHostController({
    document: doc,
    window: win,
    lang: 'en'
  });
  assert.equal(ctrl2.syncMount('en'), true);
  assert.equal(doc.querySelectorAll('#ag-sidebar-insights-btn').length, 1, '多控制器重挂载后数量仍恒为 1');
  assert.equal(doc.querySelectorAll('[data-ag-sidebar-insights="true"]').length, 1);

  ctrl1.destroy();
  ctrl2.destroy();
  assert.equal(doc.querySelectorAll('#ag-sidebar-insights-btn').length, 0, 'destroy 后彻底清理无残留');
});

test('缺陷6 [P2]: install-cli 终端生效提示按 platform 区分，darwin 与 linux 不含 CMD / PowerShell', () => {
  const darwinHint = formatCliInstallTerminalHint('darwin');
  assert.doesNotMatch(darwinHint, /CMD|PowerShell/i, 'macOS 提示不得出现 CMD 或 PowerShell');
  assert.match(darwinHint, /zsh|bash|终端/i);

  const linuxHint = formatCliInstallTerminalHint('linux');
  assert.doesNotMatch(linuxHint, /CMD|PowerShell/i, 'Linux 提示不得出现 CMD 或 PowerShell');
  assert.match(linuxHint, /bash|zsh|终端/i);

  const winHint = formatCliInstallTerminalHint('win32');
  assert.match(winHint, /CMD.*PowerShell/i);
});

test('收尾补充 [macOS]: buildManualCdpRestartGuidance、watch --persistent 无 CDP 提醒与 LaunchAgent node/PATH 兜底', async () => {
  const { buildManualCdpRestartGuidance, runWatchDaemon } = require('../cli');
  const { buildLaunchAgentPlist, findStandaloneNodePath } = require('../lib/autostart');

  // 1. macOS 无 CDP 提示必须给出免改盘 watch --persistent 或 --force-mac-asar，不再误导仅运行 install
  const macGuide = buildManualCdpRestartGuidance(null, { platform: 'darwin', port: 58321 });
  const joined = macGuide.lines.join('\n');
  assert.match(joined, /open -a Antigravity --args --remote-debugging-port=58321/);
  assert.match(joined, /watch --persistent --live-only --relaunch/);
  assert.match(joined, /--force-mac-asar/);

  // 2. watch --persistent 遇到从 Dock 打开的无 CDP 客户端时，单次运行周期精确提示 1 次，退出重开后可再次提示
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v102-watch-persistent-cdp-'));
  try {
    let tick = 0;
    const states = [
      { running: true, cdpEnabled: false, pageFound: false },
      { running: true, cdpEnabled: false, pageFound: false },
      { running: false, cdpEnabled: false, pageFound: false },
      { running: true, cdpEnabled: false, pageFound: false }
    ];
    const res = await runWatchDaemon({
      persistent: true,
      liveOnly: true,
      silent: true,
      platform: 'darwin',
      stateDir: tmpDir,
      maxCycles: 4,
      pollIntervalMs: 5,
      allowControlledRestart: false,
      handleSignals: false,
      _discoverWindow: async () => states[Math.min(tick++, states.length - 1)]
    });
    assert.equal(res.cdpPromptCount, 2, '每次从无到有检测到无 CDP 客户端时应提醒 1 次且连续轮询不刷屏');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 3. macOS LaunchAgent 透传 options 并在 ~/.local/bin 存在 node22（而 node 断链）时正确兜底，PATH 含 ~/.local/bin
  const found = findStandaloneNodePath({
    platform: 'darwin',
    homeDir: '/Users/tester',
    env: { PATH: '/usr/bin:/bin' },
    _existsSync: (p) => p === '/Users/tester/.local/bin/node22'
  });
  assert.equal(found, '/Users/tester/.local/bin/node22');

  const plist = buildLaunchAgentPlist({
    platform: 'darwin',
    homeDir: '/Users/tester',
    scriptPath: '/Users/tester/pkg/cli.js',
    persistent: true,
    liveOnly: true,
    _isElectron: true,
    _execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
    env: { PATH: '/usr/bin:/bin' },
    _existsSync: (p) => p === '/Users/tester/.local/bin/node22'
  });
  assert.match(plist, /<string>\/Users\/tester\/\.local\/bin\/node22<\/string>/);
  assert.match(plist, /\/Users\/tester\/\.local\/bin/);
});

test('移植回归 [macOS M2]: 免 TUN 启动器 .app、live 代理放行、Dock 启动器与 launchd EIO 重试', async () => {
  const {
    parseCliArgs,
    resolveSavedProxyLaunchSpec,
    runMacDockLauncher
  } = require('../cli');
  const {
    enableAutostart,
    installMacDockLauncher,
    getMacDockLauncherStatus,
    removeMacDockLauncher
  } = require('../lib/autostart');
  const { createStandaloneNoTunLauncher } = require('../lib/meter-proxy');

  // 1. CLI 参数解析覆盖 launcher:* 与 --force-relaunch / --add-to-dock / --keep-dock / --no-relaunch / --no-tun
  const parsedInstall = parseCliArgs(['launcher:install', '--add-to-dock', '--port', '58321']);
  assert.equal(parsedInstall.cmd, 'launcher:install');
  const parsedRun = parseCliArgs(['launcher:run', '--force-relaunch', '--no-tun', '--no-relaunch']);
  assert.equal(parsedRun.cmd, 'launcher:run');

  // 2. macOS 免 TUN 启动器同时生成带 --remote-debugging-port 的 .sh 与 .app（含 ~/.local/bin/node22 兜底）
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-v102-m2-port-'));
  try {
    const fakeExe = path.join(tmpRoot, 'Antigravity');
    fs.writeFileSync(fakeExe, '#!/bin/sh\n', 'utf8');
    const noTunRes = createStandaloneNoTunLauncher({
      platform: 'darwin',
      exePath: fakeExe,
      proxyUrl: 'http://127.0.0.1:7897',
      noProxy: 'localhost',
      outDir: path.join(tmpRoot, 'notun-out'),
      appDir: path.join(tmpRoot, 'apps'),
      cdpPort: 58329,
      _execFileSync: () => ''
    });
    assert.equal(noTunRes.ok, true);
    const shBody = fs.readFileSync(noTunRes.launcherPath, 'utf8');
    assert.match(shBody, /--remote-debugging-port='58329'/);
    assert.ok(noTunRes.shortcutPath.endsWith('Antigravity (No-TUN).app'));
    const appExec = fs.readFileSync(path.join(noTunRes.shortcutPath, 'Contents', 'MacOS', 'launch-antigravity-no-tun'), 'utf8');
    assert.match(appExec, /launcher:run --port 58329 --no-tun --no-relaunch/);
    assert.match(appExec, /\.local\/bin\/node22/);

    // 3. resolveSavedProxyLaunchSpec 正确读取已保存的 proxy 配置并构造启动参数
    const stateDir = path.join(tmpRoot, 'state');
    fs.mkdirSync(stateDir, { recursive: true });
    fs.writeFileSync(path.join(stateDir, 'modules.json'), JSON.stringify({
      modules: { proxy: { enabled: true, proxyUrl: 'http://127.0.0.1:7897', bypassList: 'localhost,127.0.0.1' } }
    }), 'utf8');
    const proxySpec = resolveSavedProxyLaunchSpec({ stateDir });
    assert.equal(proxySpec.enabled, true);
    assert.ok(proxySpec.spec.args.some((a) => a.includes('--proxy-server=http://127.0.0.1:7897')));
    assert.equal(proxySpec.spec.env.NODE_USE_ENV_PROXY, '1');

    // 4. Dock 启动器安装 / 状态 / 移除与 runMacDockLauncher --no-tun 拦截保护
    const dockCalls = [];
    const dockExec = (file, args) => {
      dockCalls.push([file, ...args]);
      if (args.includes('check')) return JSON.stringify({ ok: true, present: dockCalls.some((c) => c.includes('add')) && !dockCalls.some((c) => c.includes('remove')), changed: false });
      if (args.includes('add')) return JSON.stringify({ ok: true, present: true, changed: true });
      if (args.includes('remove')) return JSON.stringify({ ok: true, present: false, changed: true });
      return '';
    };
    const installed = installMacDockLauncher({
      platform: 'darwin',
      homeDir: tmpRoot,
      outDir: path.join(tmpRoot, 'dock-apps'),
      scriptPath: path.join(ROOT_DIR, 'cli.js'),
      nodePath: '/Users/tester/.local/bin/node22',
      addToDock: true,
      exec: dockExec
    });
    assert.equal(installed.ok, true);
    assert.equal(installed.inDock, true);
    assert.equal(fs.existsSync(installed.execPath), true);
    assert.match(fs.readFileSync(installed.execPath, 'utf8'), /launcher:run/);
    assert.equal(getMacDockLauncherStatus({ platform: 'darwin', homeDir: tmpRoot, outDir: path.join(tmpRoot, 'dock-apps'), exec: dockExec }).installed, true);
    const removed = removeMacDockLauncher({ platform: 'darwin', homeDir: tmpRoot, outDir: path.join(tmpRoot, 'dock-apps'), exec: dockExec });
    assert.equal(removed.ok, true);
    assert.equal(removed.removed, true);

    const noTunBlocked = await runMacDockLauncher(null, { port: 58321 }, {
      platform: 'darwin',
      stateDir,
      ensureWatcher: false,
      noTun: true,
      relaunch: false,
      _isHostRunningWithProxy: () => false,
      _queryLiveWindow: async () => ({ running: true, pageFound: true, cdpPort: 58321, active: true })
    });
    assert.equal(noTunBlocked.ok, false);
    assert.equal(noTunBlocked.reason, 'host_missing_notun_args');

    // 5. autostart launchd bootout 等待卸载 + Bootstrap failed: 5 (EIO) 自动重试至成功
    const autostartHome = path.join(tmpRoot, 'autostart-home');
    let printCalls = 0;
    let bootstrapCalls = 0;
    const launchctlExec = (file, args) => {
      if (file === 'launchctl' && args[0] === 'print') {
        printCalls++;
        return printCalls === 1 ? 'state = running\npid = 12345\n' : '';
      }
      if (file === 'launchctl' && args[0] === 'bootstrap') {
        bootstrapCalls++;
        if (bootstrapCalls <= 2) {
          throw new Error('Bootstrap failed: 5: Input/output error');
        }
        return '';
      }
      return '';
    };
    const autoRes = await enableAutostart({
      platform: 'darwin',
      homeDir: autostartHome,
      scriptPath: path.join(ROOT_DIR, 'cli.js'),
      nodePath: '/opt/homebrew/bin/node',
      exec: launchctlExec,
      _pollIntervalMs: 1,
      _bootstrapRetryMs: 1,
      _bootoutWaitTimeoutMs: 500
    });
    assert.equal(autoRes.ok, true);
    assert.equal(autoRes.warning, null, 'EIO 瞬态错误应在等待卸载并重试后恢复成功');
    assert.equal(bootstrapCalls, 3);

    // 6. renderer 构建产物同步包含免 TUN live 放行逻辑且不含 callLiveHttpRoute
    const rendererBundle = fs.readFileSync(path.join(ROOT_DIR, 'lib', 'meter-renderer.js'), 'utf8');
    assert.match(rendererBundle, /isProxyLiveReady/);
    assert.match(rendererBundle, /lastProxyActionFeedback/);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
