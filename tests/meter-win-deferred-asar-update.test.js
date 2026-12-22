'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const { EventEmitter } = require('node:events');

const { install } = require('../lib/install');
const { loadAsarEngine } = require('../lib/asar-engine');
const {
  checkUpdateAsync,
  applyUpdateAsync,
  isAsarLockedByRunningHostError,
  getPendingAsarUpdateDir,
  stagePendingAsarUpdate,
  readValidPendingAsarUpdate,
  clearPendingAsarUpdate,
  spawnPendingAsarUpdateApplier,
  OFFICIAL_REPO
} = require('../lib/meter-collector');
const core = require('../lib/meter-core');
const meterMain = require('../lib/meter-main');

const asar = loadAsarEngine();

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function makeTempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { }
  });
  return dir;
}

async function createMockHostAsar(baseDir, hostVersion = '2.42.0') {
  const srcDir = path.join(baseDir, `mock-host-src-${hostVersion}`);
  fs.mkdirSync(path.join(srcDir, 'dist'), { recursive: true });
  fs.writeFileSync(path.join(srcDir, 'package.json'), JSON.stringify({ name: 'antigravity', version: hostVersion, main: 'dist/main.js' }, null, 2));
  fs.writeFileSync(path.join(srcDir, 'dist', 'utils.js'), [
    '"use strict";',
    'function setupNodeWrapper(env) {',
    '}',
    'function createWindow(url, storageManager, options) {',
    '    void win.loadURL(url);',
    '}'
  ].join('\n'));
  fs.writeFileSync(path.join(srcDir, 'dist', 'preload.js'), '// mock preload\nconst electron_1 = require("electron");\n', 'utf8');
  const outAsar = path.join(baseDir, `host-${hostVersion}.asar`);
  await asar.createPackage(srcDir, outAsar);
  return outAsar;
}

test('W-DEFER-1: install.js 在 renameSync 写前命中 EPERM/EBUSY 锁定时不得误触发「快照回滚失败」且目标文件字节 100% 完好', async (t) => {
  const tmpDir = makeTempDir(t, 'ag-wdefer-lock-');
  const stateDir = path.join(tmpDir, 'state');
  fs.mkdirSync(stateDir, { recursive: true });
  const targetAsar = path.join(tmpDir, 'app.asar');
  const srcAsar = await createMockHostAsar(tmpDir, '2.42.0');
  fs.copyFileSync(srcAsar, targetAsar);
  const origSha = sha256(fs.readFileSync(targetAsar));

  let renameCalls = 0;
  let rollbackRenameAttempts = 0;
  const lockedRawFs = new Proxy(fs, {
    get(target, prop) {
      const val = target[prop];
      if (prop === 'renameSync') {
        return function (fromPath, toPath) {
          renameCalls += 1;
          if (String(fromPath).includes('.ag-install-rollback-')) {
            rollbackRenameAttempts += 1;
          }
          if (path.resolve(String(toPath)) === path.resolve(targetAsar)) {
            const err = new Error(`EPERM: operation not permitted, rename '${fromPath}' -> '${toPath}'`);
            err.code = 'EPERM';
            throw err;
          }
          return target.renameSync(fromPath, toPath);
        };
      }
      return typeof val === 'function' ? val.bind(target) : val;
    }
  });

  const errorLogs = [];
  const origErr = console.error;
  console.error = (...args) => errorLogs.push(args.map(String).join(' '));
  const prevStateDir = process.env.AG_METER_STATE_DIR;
  process.env.AG_METER_STATE_DIR = stateDir;
  try {
    await assert.rejects(
      () => install({ path: targetAsar, noHotInject: true, _rawFs: lockedRawFs }),
      (err) => {
        assert.equal(err.code, 'EPERM');
        assert.equal(err.asarLocked, true);
        assert.match(err.message, /文件正被运行中的 Antigravity 锁定/);
        return true;
      }
    );
  } finally {
    console.error = origErr;
    if (prevStateDir === undefined) delete process.env.AG_METER_STATE_DIR;
    else process.env.AG_METER_STATE_DIR = prevStateDir;
  }

  assert.equal(renameCalls, 1, '仅应尝试一次目标写入 renameSync');
  assert.equal(rollbackRenameAttempts, 0, '未改写目标 ASAR 时绝不得触发快照回滚 renameSync');
  assert.equal(errorLogs.some(l => l.includes('快照回滚失败')), false, `不应打印误导性快照回滚失败日志: ${errorLogs.join(' | ')}`);
  assert.equal(sha256(fs.readFileSync(targetAsar)), origSha, '目标 ASAR 必须保持原样逐字节不变');
});

test('W-DEFER-2: isAsarLockedByRunningHostError 准确识别锁错并拒绝误判普通失败', () => {
  assert.equal(isAsarLockedByRunningHostError('执行失败: 无法写入目标文件 (C:\\app.asar)：文件正被运行中的 Antigravity 锁定。'), true);
  assert.equal(isAsarLockedByRunningHostError("快照回滚失败: EPERM: operation not permitted, rename 'x.tmp' -> 'C:\\resources\\app.asar'"), true);
  assert.equal(isAsarLockedByRunningHostError('EBUSY: resource busy or locked, rename app.asar'), true);
  assert.equal(isAsarLockedByRunningHostError('ERROR_SHARING_VIOLATION'), true);
  assert.equal(isAsarLockedByRunningHostError('SHA-256 校验失败'), false);
  assert.equal(isAsarLockedByRunningHostError('HTTP 404 Not Found'), false);
  assert.equal(isAsarLockedByRunningHostError(''), false);
});

test('W-DEFER-3: applyUpdateAsync 在 Windows 遇锁时持久化暂存、checkUpdateAsync 复显待重启状态，且升级后自动清理陈旧暂存', async (t) => {
  const tmpDir = makeTempDir(t, 'ag-wdefer-stage-');
  const stateDir = path.join(tmpDir, 'state');
  fs.mkdirSync(stateDir, { recursive: true });
  const targetAsar = path.join(tmpDir, 'resources', 'app.asar');
  fs.mkdirSync(path.dirname(targetAsar), { recursive: true });
  fs.writeFileSync(targetAsar, Buffer.from('mock-asar-v1095'));

  const manifestPath = path.join(stateDir, 'installation.json');
  fs.writeFileSync(manifestPath, JSON.stringify({
    installed: targetAsar,
    meterVersion: '1.0.95',
    version: '2.42.0'
  }, null, 2));

  const pkgName = 'antigravity-context-viewer_1.0.97_windows_amd64.zip';
  const pkgBuf = Buffer.from('mock-v1097-windows-zip-bytes');
  const pkgSha = sha256(pkgBuf);
  const releaseObj = {
    tag_name: 'v1.0.97',
    html_url: `https://github.com/${OFFICIAL_REPO}/releases/tag/v1.0.97`,
    body: 'v1.0.97 notes',
    assets: [
      {
        name: 'checksums.txt',
        browser_download_url: `https://github.com/${OFFICIAL_REPO}/releases/download/v1.0.97/checksums.txt`
      },
      {
        name: pkgName,
        browser_download_url: `https://github.com/${OFFICIAL_REPO}/releases/download/v1.0.97/${pkgName}`
      }
    ]
  };

  const writeToStream = (stream, payload) => new Promise((resolve, reject) => {
    stream.once('finish', () => resolve({ ok: true, statusCode: 200 }));
    stream.once('error', reject);
    stream.end(payload);
  });

  const mockFetcher = async (url, opts = {}) => {
    if (url.endsWith('/releases')) return JSON.stringify([releaseObj]);
    if (url.endsWith('checksums.txt')) {
      const content = `${pkgSha}  ${pkgName}\n`;
      if (opts.streamTo) return writeToStream(opts.streamTo, content);
      return content;
    }
    if (url.endsWith(pkgName)) {
      if (opts.streamTo) return writeToStream(opts.streamTo, pkgBuf);
      return pkgBuf;
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const mockExtract = async (_zipPath, extractDir) => {
    fs.mkdirSync(extractDir, { recursive: true });
    fs.writeFileSync(path.join(extractDir, 'package.json'), JSON.stringify({ name: 'antigravity-context-viewer', version: '1.0.97' }));
    fs.writeFileSync(path.join(extractDir, 'cli.js'), 'console.log("mock-v1097-cli");\n');
    return { status: 0 };
  };

  // 模拟官方 v1.0.97 未修版 install.js 在运行中客户端撞上 Windows EPERM 锁
  const mockLockedSpawn = () => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    setImmediate(() => {
      child.stderr.emit('data', Buffer.from(
        `快照回滚失败: EPERM: operation not permitted, rename '${targetAsar}.tmp' -> '${targetAsar}'\n` +
        `执行失败: 无法写入目标文件 (${targetAsar})：文件正被运行中的 Antigravity 锁定。请先完全退出 Antigravity 客户端后再运行！\n`
      ));
      child.emit('close', 1, null);
    });
    return child;
  };

  const applyRes = await applyUpdateAsync({
    version: '1.0.97',
    currentVersion: '1.0.95',
    diskOnly: true,
    platform: 'win32',
    arch: 'x64',
    stateDir,
    targetPath: targetAsar,
    _requestGithubUrl: mockFetcher,
    _extractZip: mockExtract,
    _spawn: mockLockedSpawn
  });

  assert.equal(applyRes.ok, true, `预期锁文件时自动转入暂存待重启成功，实际: ${JSON.stringify(applyRes)}`);
  assert.equal(applyRes.deferredOnExit, true);
  assert.equal(applyRes.stagedForRestart, true);
  assert.equal(applyRes.restartRequired, true);
  assert.equal(applyRes.diskInstalled, false);
  assert.equal(applyRes.targetVersion, '1.0.97');

  // 确认持久化暂存文件在 applyUpdateAsync 清理临时目录后仍完整留在 stateDir
  const pending = readValidPendingAsarUpdate({ stateDir, currentVersion: '1.0.95' });
  assert.ok(pending, 'stateDir 中应存在合法有效的 pending-update.json');
  assert.equal(pending.targetVersion, '1.0.97');
  assert.equal(fs.existsSync(pending.cliPath), true);
  assert.equal(fs.existsSync(path.join(getPendingAsarUpdateDir({ stateDir }), 'apply-pending-asar-update.js')), true);

  // checkUpdateAsync 应直接识别为 deferredPendingRestart 且不再要求重复下载
  const checkRes = await checkUpdateAsync({
    force: true,
    currentVersion: '1.0.95',
    stateDir,
    _requestGithubUrl: mockFetcher
  });
  assert.equal(checkRes.ok, true);
  assert.equal(checkRes.hasUpdate, false);
  assert.equal(checkRes.diskPendingRestart, true);
  assert.equal(checkRes.deferredPendingRestart, true);
  assert.equal(checkRes.installedVersion, '1.0.97');

  // 防路径穿越校验：篡改 cliPath 指向 pendingDir 之外时必须拒绝
  const origManifestContent = fs.readFileSync(pending.manifestPath, 'utf8');
  fs.writeFileSync(pending.manifestPath, JSON.stringify({ ...pending, cliPath: path.join(tmpDir, 'evil.js') }, null, 2));
  assert.equal(readValidPendingAsarUpdate({ stateDir, currentVersion: '1.0.95' }), null, '越界 cliPath 必须被安全拒绝');
  fs.writeFileSync(pending.manifestPath, origManifestContent, 'utf8');

  // 当运行版本追平 >= 1.0.97 时，应自动清理过时暂存目录
  const staleCheck = readValidPendingAsarUpdate({ stateDir, currentVersion: '1.0.97' });
  assert.equal(staleCheck, null);
  assert.equal(fs.existsSync(pending.manifestPath), false, '陈旧 pending-update.json 应自动清理');
  assert.equal(fs.existsSync(pending.extractRoot), false, '陈旧 stage-* 目录应自动清理');
});

test('W-DEFER-4: computeStrictUpdateState 将 deferredOnExit 正确归入 pending_restart 而非 downloaded', () => {
  const afterApply = core.computeStrictUpdateState({
    hasBridge: true,
    rendererVersion: '1.0.95',
    backendVersion: '1.0.95',
    applyResult: {
      ok: true,
      diskInstalled: false,
      deferredOnExit: true,
      stagedForRestart: true,
      restartRequired: true,
      downloaded: true,
      liveInjected: false,
      version: '1.0.97',
      targetVersion: '1.0.97'
    }
  });
  assert.equal(afterApply.stage, 'pending_restart');
  assert.equal(afterApply.deferredOnExit, true);
  assert.equal(afterApply.downloaded, true);

  const afterCheck = core.computeStrictUpdateState({
    hasBridge: true,
    rendererVersion: '1.0.95',
    backendVersion: '1.0.95',
    checkResult: {
      ok: true,
      hasUpdate: false,
      diskPendingRestart: true,
      deferredPendingRestart: true,
      stagedForRestart: true,
      installedVersion: '1.0.97',
      latestVersion: '1.0.97'
    }
  });
  assert.equal(afterCheck.stage, 'pending_restart');
  assert.equal(afterCheck.deferredOnExit, true);
});

test('W-DEFER-5: meter-main handleRestartHost（立即重启）与 dispatchDeferredAsarUpdateOnWillQuit（稍后退出）双模式严格分流', async (t) => {
  const tmpDir = makeTempDir(t, 'ag-wdefer-main-');
  const stateDir = path.join(tmpDir, 'state');
  const extractSrc = path.join(tmpDir, 'src-pkg');
  const targetAsar = path.join(tmpDir, 'app.asar');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(extractSrc, { recursive: true });
  fs.writeFileSync(targetAsar, 'asar');
  fs.writeFileSync(path.join(extractSrc, 'cli.js'), 'process.exit(0);\n');
  fs.writeFileSync(path.join(extractSrc, 'package.json'), JSON.stringify({ version: '9.9.9' }));

  stagePendingAsarUpdate({
    extractRoot: extractSrc,
    targetVersion: '9.9.9',
    currentVersion: '1.0.95',
    targetAsarPath: targetAsar,
    packageSha256: 'a'.repeat(64),
    options: { stateDir, hostExecPath: process.execPath }
  });

  const localEvent = { senderFrame: { url: 'http://127.0.0.1:41234/' } };
  const spawnCalls = [];
  const fakeSpawn = (bin, args, opts) => {
    spawnCalls.push({ bin, args, opts });
    return { pid: 42424, unref() {} };
  };

  let relaunchCalls = 0;
  let quitCalls = 0;
  const fakeApp = {
    relaunch() { relaunchCalls += 1; },
    quit() { quitCalls += 1; }
  };

  // 1. 立即重启：必须跳过 Electron app.relaunch()，改由脱离进程树的落盘器携带 --relaunch=1 接管重开，再优雅 quit
  const resNow = await meterMain.handleRestartHost(localEvent, {
    appOverride: fakeApp,
    stateDir,
    currentVersion: '1.0.95',
    args: ['--remote-debugging-port=9222'],
    delayMs: 0,
    _spawn: fakeSpawn
  });
  assert.equal(resNow.ok, true);
  assert.equal(resNow.deferredUpdateApplying, true);
  assert.equal(resNow.targetVersion, '9.9.9');
  assert.equal(relaunchCalls, 0, '存在待落盘更新时绝不得调用原生 app.relaunch() 抢先拉起旧版');
  assert.equal(quitCalls, 1, '必须调用 app.quit() 释放 app.asar 句柄');
  assert.equal(spawnCalls.length, 1);
  assert.equal(spawnCalls[0].opts.detached, true);
  assert.equal(spawnCalls[0].opts.windowsHide, true);
  assert.ok(spawnCalls[0].args.includes('--relaunch=1'));

  // 2. 稍后自己退出（will-quit）：必须携带 --relaunch=0，静默替换后绝不擅自重开软件
  const willQuitCalls = [];
  const resLater = meterMain.dispatchDeferredAsarUpdateOnWillQuit({
    stateDir,
    currentVersion: '1.0.95',
    _spawn: (bin, args, opts) => {
      willQuitCalls.push({ bin, args, opts });
      return { pid: 52525, unref() {} };
    }
  });
  assert.equal(resLater.ok, true);
  assert.equal(resLater.relaunch, false);
  assert.equal(willQuitCalls.length, 1);
  assert.ok(willQuitCalls[0].args.includes('--relaunch=0'));

  // 3. 清理暂存后普通重启应恢复走原生 app.relaunch() + app.quit()
  clearPendingAsarUpdate({ stateDir });
  const resPlain = await meterMain.handleRestartHost(localEvent, {
    appOverride: fakeApp,
    stateDir,
    currentVersion: '1.0.95',
    args: ['--plain'],
    delayMs: 0
  });
  assert.equal(resPlain.ok, true);
  assert.equal(relaunchCalls, 1);
  assert.equal(quitCalls, 2);
});

test('W-DEFER-6: 真端到端实测 — 真实子进程退出 + 瞬时锁重试 + 原子替换 app.asar + 双模式 relaunch 验真', async (t) => {
  const tmpDir = makeTempDir(t, 'ag-wdefer-e2e-');
  const stateDir = path.join(tmpDir, 'state');
  const extractSrc = path.join(tmpDir, 'staged-v1097');
  const targetAsar = path.join(tmpDir, 'resources', 'app.asar');
  const relaunchMarker = path.join(tmpDir, 'relaunched.json');
  const relaunchScript = path.join(tmpDir, 'fake-host-relaunch.js');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(extractSrc, { recursive: true });
  fs.mkdirSync(path.dirname(targetAsar), { recursive: true });

  // 模拟假宿主重开入口：记录参数与环境变量（验证 ELECTRON_RUN_AS_NODE 与合成 AG_METER_STATE_DIR 未污染重开宿主）
  fs.writeFileSync(relaunchScript, [
    'const fs = require("fs");',
    `fs.writeFileSync(${JSON.stringify(relaunchMarker)}, JSON.stringify({`,
    '  argv: process.argv.slice(2),',
    '  electronRunAsNode: process.env.ELECTRON_RUN_AS_NODE || null,',
    '  proxyBypassed: process.env.AG_METER_PROXY_BYPASSED || null,',
    '  stateDirEnv: process.env.AG_METER_STATE_DIR || null',
    '}));'
  ].join('\n'));

  // 模拟新版 v1.0.97 cli.js：第 1 次故意模拟残留 GPU 子进程瞬时锁返回 EPERM，第 2 次成功原子覆写 app.asar
  const attemptFile = path.join(tmpDir, 'install-attempts.txt');
  fs.writeFileSync(path.join(extractSrc, 'package.json'), JSON.stringify({ version: '1.0.97' }));
  fs.writeFileSync(path.join(extractSrc, 'cli.js'), [
    'const fs = require("fs");',
    `const attemptFile = ${JSON.stringify(attemptFile)};`,
    'const count = fs.existsSync(attemptFile) ? (parseInt(fs.readFileSync(attemptFile, "utf8"), 10) || 0) : 0;',
    'fs.writeFileSync(attemptFile, String(count + 1));',
    'const pathIdx = process.argv.indexOf("--path");',
    'const target = pathIdx >= 0 ? process.argv[pathIdx + 1] : "";',
    'if (count === 0) {',
    '  console.error("执行失败: 无法写入目标文件 (" + target + ")：文件正被运行中的 Antigravity 锁定。");',
    '  process.exit(1);',
    '}',
    'fs.writeFileSync(target, "PATCHED-TO-V1.0.97");',
    'console.log("Installed v1.0.97 ok");'
  ].join('\n'));

  // Case A: --relaunch=1（模拟用户点击「立即重启」）
  fs.writeFileSync(targetAsar, 'OLD-V1.0.95');
  const stagedA = stagePendingAsarUpdate({
    extractRoot: extractSrc,
    targetVersion: '1.0.97',
    currentVersion: '1.0.95',
    targetAsarPath: targetAsar,
    packageSha256: 'b'.repeat(64),
    options: { stateDir, standaloneNodePath: process.execPath, hostExecPath: process.execPath }
  });

  // 拉起一个 350ms 后自然退出的真实假宿主子进程
  const fakeHostA = spawn(process.execPath, ['-e', 'setTimeout(() => process.exit(0), 350)'], {
    stdio: 'ignore',
    windowsHide: true
  });

  const spawnA = spawnPendingAsarUpdateApplier({
    stateDir,
    currentVersion: '1.0.95',
    relaunch: true,
    hostPid: fakeHostA.pid,
    hostExecPath: process.execPath,
    relaunchArgs: [relaunchScript, '--flag-from-host'],
    maxWaitMs: 10000,
    settleMs: 100,
    retryDelayMs: 120,
    maxInstallRetries: 5
  });
  assert.equal(spawnA.ok, true);

  // 等待端到端完成（最长 10s）
  const deadlineA = Date.now() + 10000;
  while (Date.now() < deadlineA) {
    if (fs.existsSync(relaunchMarker) && fs.readFileSync(targetAsar, 'utf8') === 'PATCHED-TO-V1.0.97') break;
    await new Promise(r => setTimeout(r, 100));
  }
  assert.equal(fs.readFileSync(targetAsar, 'utf8'), 'PATCHED-TO-V1.0.97', '退出后应经过瞬时锁重试成功原子替换 app.asar');
  assert.equal(fs.readFileSync(attemptFile, 'utf8'), '2', '应精确经历 1 次瞬时锁重试后在第 2 次成功');
  assert.equal(fs.existsSync(stagedA.manifestPath), false, '落盘成功后应自动清理 pending-update.json');
  assert.equal(fs.existsSync(stagedA.stageDir), false, '落盘成功后应自动清理 stage-* 目录');
  assert.equal(fs.existsSync(relaunchMarker), true, 'relaunch=1 必须在安装成功后自动拉起宿主');
  const relaunchInfo = JSON.parse(fs.readFileSync(relaunchMarker, 'utf8'));
  assert.deepEqual(relaunchInfo.argv, ['--flag-from-host']);
  assert.equal(relaunchInfo.electronRunAsNode, null, '重开宿主必须剥离 ELECTRON_RUN_AS_NODE');
  assert.equal(relaunchInfo.stateDirEnv, process.env.AG_METER_STATE_DIR || null, '不得向重开宿主注入多余的 AG_METER_STATE_DIR');

  // Case B: --relaunch=0（模拟用户选「稍后自己重启」并手动关闭客户端）
  fs.unlinkSync(relaunchMarker);
  fs.writeFileSync(attemptFile, '1'); // 下一次直接第 1 次成功
  fs.writeFileSync(targetAsar, 'OLD-V1.0.95-LATER');
  const stagedB = stagePendingAsarUpdate({
    extractRoot: extractSrc,
    targetVersion: '1.0.97',
    currentVersion: '1.0.95',
    targetAsarPath: targetAsar,
    packageSha256: 'c'.repeat(64),
    options: { stateDir, standaloneNodePath: process.execPath, hostExecPath: process.execPath }
  });
  const fakeHostB = spawn(process.execPath, ['-e', 'setTimeout(() => process.exit(0), 250)'], {
    stdio: 'ignore',
    windowsHide: true
  });
  const spawnB = spawnPendingAsarUpdateApplier({
    stateDir,
    currentVersion: '1.0.95',
    relaunch: false,
    hostPid: fakeHostB.pid,
    hostExecPath: process.execPath,
    relaunchArgs: [relaunchScript, '--must-not-run'],
    maxWaitMs: 10000,
    settleMs: 100,
    retryDelayMs: 100,
    maxInstallRetries: 5
  });
  assert.equal(spawnB.ok, true);
  const deadlineB = Date.now() + 10000;
  while (Date.now() < deadlineB) {
    if (fs.readFileSync(targetAsar, 'utf8') === 'PATCHED-TO-V1.0.97' && !fs.existsSync(stagedB.manifestPath)) break;
    await new Promise(r => setTimeout(r, 100));
  }
  await new Promise(r => setTimeout(r, 300));
  assert.equal(fs.readFileSync(targetAsar, 'utf8'), 'PATCHED-TO-V1.0.97', '稍后退出模式必须在宿主关闭后静默完成替换');
  assert.equal(fs.existsSync(relaunchMarker), false, 'relaunch=0 静默退出替换后绝不得私自重开客户端');
});

test('W-DEFER-7 (Windows 内核真锁实测): 真实持有无 FILE_SHARE_DELETE 的 Win32 句柄直至子进程释放后，applier 成功完成 renameSync 替换', { skip: process.platform !== 'win32' }, async (t) => {
  const tmpDir = makeTempDir(t, 'ag-wdefer-winlock-');
  const stateDir = path.join(tmpDir, 'state');
  const extractSrc = path.join(tmpDir, 'staged-real-lock');
  const targetAsar = path.join(tmpDir, 'resources', 'app.asar');
  fs.mkdirSync(stateDir, { recursive: true });
  fs.mkdirSync(extractSrc, { recursive: true });
  fs.mkdirSync(path.dirname(targetAsar), { recursive: true });
  fs.writeFileSync(targetAsar, 'LOCKED-BY-WIN32-ELECTRON-SIM');

  // 真实执行 renameSync 的新版安装器桩
  fs.writeFileSync(path.join(extractSrc, 'package.json'), JSON.stringify({ version: '1.0.97' }));
  fs.writeFileSync(path.join(extractSrc, 'cli.js'), [
    'const fs = require("fs");',
    'const path = require("path");',
    'const idx = process.argv.indexOf("--path");',
    'const target = process.argv[idx + 1];',
    'const tmp = target + ".ag-install-realtest.tmp";',
    'fs.writeFileSync(tmp, "ATOMIC-RENAMED-V1.0.97");',
    'try {',
    '  fs.renameSync(tmp, target);',
    '  console.log("ATOMIC_OK");',
    '} catch (err) {',
    '  try { fs.unlinkSync(tmp); } catch {}',
    '  console.error("执行失败: 无法写入目标文件 (" + target + ")：" + err.code + " 文件正被运行中的 Antigravity 锁定。");',
    '  process.exit(1);',
    '}'
  ].join('\n'));

  const staged = stagePendingAsarUpdate({
    extractRoot: extractSrc,
    targetVersion: '1.0.97',
    currentVersion: '1.0.95',
    targetAsarPath: targetAsar,
    packageSha256: 'd'.repeat(64),
    options: { stateDir, standaloneNodePath: process.execPath }
  });

  // 启动 PowerShell 子进程：使用 .NET FileStream FileShare.ReadWrite（底层正是 FILE_SHARE_READ | FILE_SHARE_WRITE，无 FILE_SHARE_DELETE！）真实锁定 targetAsar 1200ms 后退出
  const lockerPs = path.join(tmpDir, 'win-lock-holder.ps1');
  const readyFile = path.join(tmpDir, 'lock-ready.txt');
  fs.writeFileSync(lockerPs, [
    `$fs = [System.IO.File]::Open(${JSON.stringify(targetAsar)}, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)`,
    `Set-Content -Path ${JSON.stringify(readyFile)} -Value "LOCKED"`,
    'Start-Sleep -Milliseconds 1200',
    '$fs.Close()',
    '$fs.Dispose()'
  ].join('\r\n'), 'utf8');

  const locker = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', lockerPs], {
    stdio: 'ignore',
    windowsHide: true
  });

  const readyDeadline = Date.now() + 8000;
  while (Date.now() < readyDeadline && !fs.existsSync(readyFile)) {
    await new Promise(r => setTimeout(r, 60));
  }
  assert.equal(fs.existsSync(readyFile), true, 'Win32 FileShare.ReadWrite 锁进程应成功持锁');

  // 确认持锁期间直接 renameSync 确实报 EPERM/EBUSY（100% 复现真机故障！）
  const probeTmp = `${targetAsar}.probe.tmp`;
  fs.writeFileSync(probeTmp, 'probe');
  let lockedErrCode = null;
  try {
    fs.renameSync(probeTmp, targetAsar);
  } catch (e) {
    lockedErrCode = e.code;
  } finally {
    try { if (fs.existsSync(probeTmp)) fs.unlinkSync(probeTmp); } catch { }
  }
  assert.ok(['EPERM', 'EBUSY', 'EACCES'].includes(lockedErrCode), `持锁期间 renameSync 应抛出 EPERM/EBUSY，实际=${lockedErrCode}`);

  // 拉起退出落盘器等待该真实持锁进程退出并原子替换
  const spawnRes = spawnPendingAsarUpdateApplier({
    stateDir,
    currentVersion: '1.0.95',
    relaunch: false,
    hostPid: locker.pid,
    maxWaitMs: 12000,
    settleMs: 150,
    retryDelayMs: 150,
    maxInstallRetries: 10
  });
  assert.equal(spawnRes.ok, true);

  const doneDeadline = Date.now() + 12000;
  while (Date.now() < doneDeadline) {
    if (fs.readFileSync(targetAsar, 'utf8') === 'ATOMIC-RENAMED-V1.0.97' && !fs.existsSync(staged.manifestPath)) break;
    await new Promise(r => setTimeout(r, 100));
  }
  assert.equal(fs.readFileSync(targetAsar, 'utf8'), 'ATOMIC-RENAMED-V1.0.97', '锁释放后真实 renameSync 必须原子完成替换');
  assert.equal(fs.existsSync(staged.manifestPath), false);
});

test('W-DEFER-8: install.js 写后校验失败（targetModified === true）时仍正常触发快照原子回滚', async (t) => {
  const tmpDir = makeTempDir(t, 'ag-wdefer-rollback-ok-');
  const stateDir = path.join(tmpDir, 'state');
  fs.mkdirSync(stateDir, { recursive: true });
  const targetAsar = path.join(tmpDir, 'app.asar');
  const srcAsar = await createMockHostAsar(tmpDir, '2.42.0');
  fs.copyFileSync(srcAsar, targetAsar);
  const origSha = sha256(fs.readFileSync(targetAsar));

  let rollbackRenameAttempts = 0;
  const corruptAfterRenameFs = new Proxy(fs, {
    get(target, prop) {
      const val = target[prop];
      if (prop === 'renameSync') {
        return function (fromPath, toPath) {
          if (String(fromPath).includes('.ag-install-rollback-')) {
            rollbackRenameAttempts += 1;
            return target.renameSync(fromPath, toPath);
          }
          target.renameSync(fromPath, toPath);
          if (path.resolve(String(toPath)) === path.resolve(targetAsar) && String(fromPath).includes('.ag-install-')) {
            target.writeFileSync(toPath, Buffer.from('CORRUPTED-AFTER-WRITE'));
          }
        };
      }
      return typeof val === 'function' ? val.bind(target) : val;
    }
  });

  const prevStateDir = process.env.AG_METER_STATE_DIR;
  process.env.AG_METER_STATE_DIR = stateDir;
  try {
    await assert.rejects(
      () => install({ path: targetAsar, noHotInject: true, _rawFs: corruptAfterRenameFs }),
      /Installed checksum mismatch/
    );
  } finally {
    if (prevStateDir === undefined) delete process.env.AG_METER_STATE_DIR;
    else process.env.AG_METER_STATE_DIR = prevStateDir;
  }
  assert.equal(rollbackRenameAttempts, 1, '已改写目标后发生校验失败必须执行一次原子快照回滚');
  assert.equal(sha256(fs.readFileSync(targetAsar)), origSha, '回滚后目标 ASAR 必须逐字节恢复为改写前原貌');
});
