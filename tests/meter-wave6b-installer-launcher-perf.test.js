'use strict';

process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const { builtinAsar } = require('../lib/asar-engine');
const { getHostCoreBuildId: modulesGetHostCoreBuildId } = require('../lib/modules-config');
const {
  normalizeCacheFilePath,
  createBoundedFileHashCache,
  cleanupStaleTempFiles,
  validateSyntax,
  generateMainWorldDecoratorScript
} = require('../lib/modular-installer');
const {
  getRendererBuildId,
  getHostCoreBuildId,
  getWatchBundleBuildId,
  clearBuildIdCaches,
  getFileHashCacheStats
} = require('../lib/install');
const { atomicReplaceAsarFromVerifiedBackup } = require('../lib/restore');
const {
  configureDesktopLaunchEntries,
  relaunchDesktopHost,
  resolveWindowsRunnerRuntime,
  clearLauncherRuntimeCache
} = require('../lib/launcher-config');
const {
  parseVersionTuple,
  probeRuntimeCommandVersion,
  detectNodeRuntimeVersion,
  detectPythonRuntimeVersion,
  inspectSystemRuntimes,
  clearRuntimeProbeCache,
  getRuntimeProbeCacheStats
} = require('../lib/runtime-check');

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function makeTempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('W6-B-1: createBoundedFileHashCache 按规范化路径 + (mtimeMs, size) 复用缓存，支持 LRU 淘汰、修改即时失效与 bypassCache 强制读盘', (t) => {
  const tmpDir = makeTempDir(t, 'ag-w6b-hash-cache-');
  const cache = createBoundedFileHashCache({ maxEntries: 2 });

  const f1 = path.join(tmpDir, 'alpha.bin');
  const f2 = path.join(tmpDir, 'beta.bin');
  const f3 = path.join(tmpDir, 'gamma.bin');
  fs.writeFileSync(f1, 'alpha-v1', 'utf8');
  fs.writeFileSync(f2, 'beta-v1', 'utf8');
  fs.writeFileSync(f3, 'gamma-v1', 'utf8');

  let readCalls = 0;
  const countingFs = new Proxy(fs, {
    get(target, prop) {
      const val = target[prop];
      if (prop === 'readFileSync') {
        return function (...args) {
          readCalls += 1;
          return target.readFileSync(...args);
        };
      }
      return typeof val === 'function' ? val.bind(target) : val;
    }
  });

  // 1. 首次读取 miss，随后用非规范化路径（含 .. 片段）查询应命中同一缓存键
  const h1a = cache.computeSha256(f1, { rawFs: countingFs });
  assert.equal(h1a, sha256Buffer(Buffer.from('alpha-v1', 'utf8')));
  assert.equal(readCalls, 1);

  const redundantPath = path.join(tmpDir, '.', 'sub', '..', 'alpha.bin');
  const h1b = cache.computeSha256(redundantPath, { rawFs: countingFs });
  assert.equal(h1b, h1a);
  assert.equal(readCalls, 1, '规范化后指向同一未变更文件应直接命中缓存');

  if (process.platform === 'win32') {
    assert.equal(normalizeCacheFilePath(f1.toUpperCase(), 'win32'), normalizeCacheFilePath(f1.toLowerCase(), 'win32'));
    const h1c = cache.computeSha256(f1.toUpperCase(), { rawFs: countingFs });
    assert.equal(h1c, h1a);
    assert.equal(readCalls, 1, 'Windows 路径大小写差异应复用同一缓存项');
  }

  // 2. 相同长度覆写但 mtimeMs 改变时，必须立即失效重算
  fs.writeFileSync(f1, 'alpha-v2', 'utf8');
  const stNow = fs.statSync(f1);
  const bumpedSec = Math.floor(stNow.mtimeMs / 1000) + 5;
  fs.utimesSync(f1, bumpedSec, bumpedSec);
  const h1v2 = cache.computeSha256(f1, { rawFs: countingFs });
  assert.equal(h1v2, sha256Buffer(Buffer.from('alpha-v2', 'utf8')));
  assert.notEqual(h1v2, h1a);
  assert.equal(readCalls, 2, 'mtimeMs 变更后必须立即重算');

  // 3. bypassCache: true 必须强制读盘，不得跳过真实磁盘完整性校验
  const hBypass = cache.computeSha256(f1, { rawFs: countingFs, bypassCache: true });
  assert.equal(hBypass, h1v2);
  assert.equal(readCalls, 3, 'bypassCache: true 必须强制执行真实读盘');

  // 4. LRU 容量上限淘汰验证 (maxEntries = 2)
  cache.computeSha256(f2, { rawFs: countingFs }); // store: [f1, f2]
  cache.computeSha256(f1, { rawFs: countingFs }); // 刷新 f1 -> store: [f2, f1]
  cache.computeSha256(f3, { rawFs: countingFs }); // 淘汰 f2 -> store: [f1, f3]
  assert.equal(cache.size(), 2, '缓存条目数不得超过 maxEntries 上限');
  assert.equal(cache.getStats().evictions, 1, '应记录一次 LRU 淘汰');

  const readsBeforeCheck = readCalls;
  cache.computeSha256(f1, { rawFs: countingFs });
  assert.equal(readCalls, readsBeforeCheck, '热点键 f1 应仍在缓存中');
  cache.computeSha256(f2, { rawFs: countingFs });
  assert.equal(readCalls, readsBeforeCheck + 1, '被淘汰的 f2 再次查询应重新读盘');
});

test('W6-B-2: getRendererBuildId / getHostCoreBuildId / getWatchBundleBuildId 未变复用缓存且改写后即时失效重算', (t) => {
  const fakeRepo = makeTempDir(t, 'ag-w6b-buildid-');
  const libDir = path.join(fakeRepo, 'lib');
  fs.mkdirSync(libDir, { recursive: true });

  const rendererFile = path.join(libDir, 'meter-renderer.js');
  const coreFile = path.join(libDir, 'meter-task-quota.js');
  const pkgFile = path.join(fakeRepo, 'package.json');
  fs.writeFileSync(rendererFile, '/* renderer v1 */\nconsole.log("r1");\n', 'utf8');
  fs.writeFileSync(coreFile, 'module.exports = { v: 1 };\n', 'utf8');
  fs.writeFileSync(pkgFile, JSON.stringify({ name: 'antigravity-context-viewer', version: '1.0.77' }), 'utf8');

  clearBuildIdCaches({ resetStats: true });
  t.after(() => clearBuildIdCaches({ resetStats: true }));

  // getRendererBuildId 缓存命中与改写失效
  const r1 = getRendererBuildId(rendererFile);
  assert.equal(typeof r1, 'string');
  assert.equal(r1.length, 12);
  const statsAfterMiss = getFileHashCacheStats();
  assert.equal(statsAfterMiss.misses, 1);

  const r2 = getRendererBuildId(path.join(libDir, '.', 'meter-renderer.js'));
  assert.equal(r2, r1);
  const statsAfterHit = getFileHashCacheStats();
  assert.equal(statsAfterHit.hits, 1, '相同文件二次调用 getRendererBuildId 应命中缓存');
  assert.equal(statsAfterHit.misses, 1);

  fs.writeFileSync(rendererFile, '/* renderer v2 updated */\nconsole.log("r2");\n', 'utf8');
  const stR = fs.statSync(rendererFile);
  fs.utimesSync(rendererFile, (stR.mtimeMs / 1000) + 3, (stR.mtimeMs / 1000) + 3);
  const r3 = getRendererBuildId(rendererFile);
  assert.notEqual(r3, r1, '渲染文件改写后 getRendererBuildId 必须即时重算');
  assert.equal(getFileHashCacheStats().misses, 2);

  // getHostCoreBuildId 与 modules-config 结果完全一致，且改写后即时失效
  const h1 = getHostCoreBuildId(fakeRepo);
  assert.equal(h1, modulesGetHostCoreBuildId(fakeRepo));
  assert.equal(getHostCoreBuildId(path.join(fakeRepo, '.')), h1);

  // getWatchBundleBuildId 缓存命中与改写失效
  const w1 = getWatchBundleBuildId(fakeRepo);
  const w2 = getWatchBundleBuildId(path.join(fakeRepo, '.'));
  assert.equal(w2, w1);

  fs.writeFileSync(coreFile, 'module.exports = { v: 2, changed: true };\n', 'utf8');
  const stC = fs.statSync(coreFile);
  fs.utimesSync(coreFile, (stC.mtimeMs / 1000) + 3, (stC.mtimeMs / 1000) + 3);

  const h2 = getHostCoreBuildId(fakeRepo);
  const w3 = getWatchBundleBuildId(fakeRepo);
  assert.notEqual(h2, h1, '核心文件变更后 getHostCoreBuildId 必须即时更新');
  assert.equal(h2, modulesGetHostCoreBuildId(fakeRepo), '更新后仍应与 modules-config 保持一致');
  assert.notEqual(w3, w1, '核心文件变更后 getWatchBundleBuildId 必须即时更新');

  // validateSyntax 与 generateMainWorldDecoratorScript 复用验证
  assert.equal(validateSyntax('const x = 1 + 2;', 'ok.js'), true);
  assert.equal(validateSyntax('const x = 1 + 2;', 'ok.js'), true);
  assert.equal(validateSyntax('const x = (;', 'bad.js'), false);
  const dec1 = generateMainWorldDecoratorScript();
  const dec2 = generateMainWorldDecoratorScript();
  assert.equal(dec1, dec2);
  assert.ok(dec1.includes('__JETSKI_LS_CLIENT_DECORATOR__'));
});

test('W6-B-3: 还原流程清理过期 .tmp 残留、严格校验写盘真实完整性，并在写后校验失败时按快照原子回滚', async (t) => {
  const tmpDir = makeTempDir(t, 'ag-w6b-restore-');
  const targetDir = path.join(tmpDir, 'resources');
  const backupDir = path.join(tmpDir, 'backups');
  fs.mkdirSync(targetDir, { recursive: true });
  fs.mkdirSync(backupDir, { recursive: true });

  const targetAsar = path.join(targetDir, 'app.asar');
  const backupAsar = path.join(backupDir, 'app-base.asar');
  const snapshotAsar = path.join(backupDir, 'app-pre-snapshot.asar');

  // 创建有效内容文件
  const origContent = Buffer.from('CLEAN-OFFICIAL-ASAR-PAYLOAD-V1');
  const currentPatchedContent = Buffer.from('PATCHED-CURRENT-ASAR-PAYLOAD-V1');
  fs.writeFileSync(backupAsar, origContent);
  fs.writeFileSync(targetAsar, currentPatchedContent);
  fs.writeFileSync(snapshotAsar, currentPatchedContent);
  const expectedBackupSha = sha256Buffer(origContent);
  const originalTargetSha = sha256Buffer(currentPatchedContent);

  // 1. 制造一个过期 .tmp 残留和一个近期活跃 .tmp
  const staleTmp = path.join(targetDir, 'app.asar.ag-restore-old-123.tmp');
  const freshTmp = path.join(targetDir, 'app.asar.ag-restore-fresh-456.tmp');
  const unrelatedTmp = path.join(targetDir, 'other-tool.tmp');
  fs.writeFileSync(staleTmp, 'stale');
  fs.writeFileSync(freshTmp, 'fresh');
  fs.writeFileSync(unrelatedTmp, 'other');
  const oldTimeSec = (Date.now() - 30 * 60 * 1000) / 1000;
  fs.utimesSync(staleTmp, oldTimeSec, oldTimeSec);

  const cleanRes = cleanupStaleTempFiles(targetDir, {
    prefixes: ['app.asar.ag-restore-'],
    suffix: '.tmp',
    maxAgeMs: 10 * 60 * 1000
  });
  assert.equal(cleanRes.removed, 1);
  assert.equal(fs.existsSync(staleTmp), false, '过期 .tmp 残留必须被清理');
  assert.equal(fs.existsSync(freshTmp), true, '近期活跃 .tmp 不得误删');
  assert.equal(fs.existsSync(unrelatedTmp), true, '无关前缀 .tmp 不得误删');

  // 重新放入一个过期 .tmp，由 atomicReplaceAsarFromVerifiedBackup 自动清理
  const staleTmp2 = path.join(targetDir, 'app.asar.ag-restore-stale-789.tmp');
  fs.writeFileSync(staleTmp2, 'stale2');
  fs.utimesSync(staleTmp2, oldTimeSec, oldTimeSec);

  // 2. 模拟 renameSync 后磁盘内容意外损坏 -> 写后强制读盘校验必须发现不匹配并按快照原子回滚
  const corruptOnRenameFs = new Proxy(fs, {
    get(target, prop) {
      const val = target[prop];
      if (prop === 'renameSync') {
        return function (fromPath, toPath) {
          target.renameSync(fromPath, toPath);
          if (
            path.resolve(String(toPath)) === path.resolve(targetAsar) &&
            String(fromPath).includes('.ag-restore-') &&
            !String(fromPath).includes('.ag-restore-rollback-')
          ) {
            target.writeFileSync(toPath, Buffer.from('CORRUPTED-AFTER-RENAME'));
          }
        };
      }
      return typeof val === 'function' ? val.bind(target) : val;
    }
  });

  assert.throws(
    () => atomicReplaceAsarFromVerifiedBackup(backupAsar, targetAsar, expectedBackupSha, corruptOnRenameFs, {
      rollbackSnapshotPath: snapshotAsar
    }),
    (err) => {
      assert.equal(err.restoreCode, 'restore_checksum_mismatch');
      assert.equal(err.rolledBack, true, '写后校验失败且提供快照时必须完成原子回滚');
      return true;
    }
  );
  assert.equal(fs.existsSync(staleTmp2), false, '还原前置步骤应顺手清理过期 .tmp 残留');
  assert.equal(
    sha256Buffer(fs.readFileSync(targetAsar)),
    originalTargetSha,
    '回滚后目标文件必须恢复为改写前的完整内容'
  );

  // 3. 正常还原路径：校验通过后应与原版备份逐字节一致，且不遗留本次 .tmp
  const restoredSha = atomicReplaceAsarFromVerifiedBackup(backupAsar, targetAsar, expectedBackupSha, fs);
  assert.equal(restoredSha, expectedBackupSha);
  assert.equal(sha256Buffer(fs.readFileSync(targetAsar)), expectedBackupSha);
  const activeLeftovers = fs.readdirSync(targetDir).filter(f => f.includes('.ag-restore-') && f !== path.basename(freshTmp));
  assert.deepEqual(activeLeftovers, [], '正常还原后不得残留本次临时文件');

  // 确认 builtinAsar 仍可正常工作（无副作用影响）
  assert.equal(typeof builtinAsar.createPackageWithOptions, 'function');
});

test('W6-B-4: launcher-config Windows PowerShell 快捷方式修补与跨平台 relaunch 100% 携带 windowsHide: true、超时保护与运行时探测缓存', (t) => {
  const tmpDir = makeTempDir(t, 'ag-w6b-launcher-');
  clearLauncherRuntimeCache();
  t.after(() => clearLauncherRuntimeCache());

  // 1. 验证 Windows PowerShell .lnk 快捷方式修补显式携带 -WindowStyle Hidden、windowsHide: true 与钳制后的超时
  const spawnSyncCalls = [];
  const okRes = configureDesktopLaunchEntries({
    platform: 'win32',
    stateDir: tmpDir,
    homeDir: tmpDir,
    execPath: 'D:\\MockApp\\Antigravity.exe',
    cdpEnabled: true,
    proxySpec: { enabled: false },
    timeoutMs: 9000,
    _existsSync: () => true,
    _spawnSync: (cmd, args, opts) => {
      spawnSyncCalls.push({ cmd, args, opts });
      return {
        status: 0,
        stdout: JSON.stringify({ ok: true, updated: [], configured: ['mock.lnk'], readOnly: [], proxyWrapped: [] }),
        stderr: ''
      };
    }
  });
  assert.equal(okRes.ok, true);
  assert.equal(spawnSyncCalls.length, 1);
  assert.equal(spawnSyncCalls[0].opts.windowsHide, true, 'PowerShell .lnk 修补必须显式设置 windowsHide: true');
  assert.equal(spawnSyncCalls[0].opts.timeout, 9000, 'PowerShell .lnk 修补必须携带合理超时时间');
  const wsIdx = spawnSyncCalls[0].args.indexOf('-WindowStyle');
  assert.ok(wsIdx >= 0 && spawnSyncCalls[0].args[wsIdx + 1] === 'Hidden', 'PowerShell 参数必须包含 -WindowStyle Hidden');

  // 2. 验证 PowerShell 超时 (ETIMEDOUT) 返回结构化超时错误，不挂死
  const timeoutRes = configureDesktopLaunchEntries({
    platform: 'win32',
    stateDir: tmpDir,
    homeDir: tmpDir,
    execPath: 'D:\\MockApp\\Antigravity.exe',
    cdpEnabled: true,
    proxySpec: { enabled: false },
    timeoutMs: 2500,
    _existsSync: () => true,
    _spawnSync: () => ({
      status: null,
      stdout: '',
      stderr: '',
      error: Object.assign(new Error('spawnSync powershell.exe ETIMEDOUT'), { code: 'ETIMEDOUT' })
    })
  });
  assert.equal(timeoutRes.ok, false);
  assert.equal(timeoutRes.timedOut, true);
  assert.equal(timeoutRes.errorCode, 'powershell_timeout');

  // 3. 验证 macOS / Linux relaunchDesktopHost 显式设置 windowsHide: true 且正确传递 env 对象
  const relaunchCalls = [];
  const captureSpawn = (cmd, args, opts) => {
    relaunchCalls.push({ cmd, args, opts });
    return { unref() {} };
  };
  const rMac = relaunchDesktopHost({
    platform: 'darwin',
    stateDir: tmpDir,
    homeDir: tmpDir,
    appDataDir: tmpDir,
    execPath: '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
    cdpEnabled: true,
    proxySpec: { enabled: false },
    _existsSync: () => true,
    _spawn: captureSpawn
  });
  const rLin = relaunchDesktopHost({
    platform: 'linux',
    stateDir: tmpDir,
    homeDir: tmpDir,
    appDataDir: tmpDir,
    execPath: '/opt/Antigravity/antigravity',
    cdpEnabled: true,
    proxySpec: { enabled: false },
    _existsSync: () => true,
    _spawn: captureSpawn
  });
  assert.equal(rMac.ok, true);
  assert.equal(rLin.ok, true);
  assert.equal(relaunchCalls.length, 2);
  for (const call of relaunchCalls) {
    assert.equal(call.opts.windowsHide, true, `${call.cmd} 必须显式设置 windowsHide: true`);
    assert.equal(typeof call.opts.env, 'object');
    assert.equal(call.opts.env.cleared, undefined, 'env 应为纯环境变量对象而非 stripManagedProxyEnv 包装结构');
    assert.equal(call.opts.env.ELECTRON_RUN_AS_NODE, undefined);
  }

  // 4. 验证 resolveWindowsRunnerRuntime 对独立 Node 探测做进程级缓存复用
  let findNodeCalls = 0;
  const fakeNodeExe = path.join(tmpDir, 'node.exe');
  fs.writeFileSync(fakeNodeExe, 'node-stub', 'utf8');
  const finder = () => {
    findNodeCalls += 1;
    return fakeNodeExe;
  };
  const rt1 = resolveWindowsRunnerRuntime('D:\\MockApp\\Antigravity.exe', {
    _isElectron: true,
    _findStandaloneNode: finder,
    _existsSync: (p) => fs.existsSync(p)
  });
  const rt2 = resolveWindowsRunnerRuntime('D:\\MockApp\\Antigravity.exe', {
    _isElectron: true,
    _findStandaloneNode: finder,
    _existsSync: (p) => fs.existsSync(p)
  });
  assert.equal(rt1.runtimeExe, fakeNodeExe);
  assert.equal(rt2.runtimeExe, fakeNodeExe);
  assert.equal(findNodeCalls, 1, '同一进程生命周期内重复解析独立 Node 运行时应命中缓存');

  clearLauncherRuntimeCache();
  resolveWindowsRunnerRuntime('D:\\MockApp\\Antigravity.exe', {
    _isElectron: true,
    _findStandaloneNode: finder,
    _existsSync: (p) => fs.existsSync(p)
  });
  assert.equal(findNodeCalls, 2, '清理缓存后应重新探测');
});

test('W6-B-5: runtime-check 运行时版本探测 100% windowsHide: true、超时保护与进程级缓存命中', (t) => {
  clearRuntimeProbeCache({ resetStats: true });
  t.after(() => clearRuntimeProbeCache({ resetStats: true }));

  assert.deepEqual(parseVersionTuple('v22.14.0'), { major: 22, minor: 14, patch: 0 });
  assert.deepEqual(parseVersionTuple('Python 3.12.7'), { major: 3, minor: 12, patch: 7 });

  // 1. 独立 Node 环境下 detectNodeRuntimeVersion 直接复用 process.version，不拉起外部子进程
  let unexpectedSpawn = 0;
  const nodeSelf = detectNodeRuntimeVersion({
    _isElectron: false,
    _spawnSync: () => {
      unexpectedSpawn += 1;
      return { status: 0, stdout: 'v22.14.0\n', stderr: '' };
    }
  });
  assert.equal(nodeSelf.ok, true);
  assert.equal(nodeSelf.source, 'process');
  assert.equal(unexpectedSpawn, 0, '非 Electron 独立 Node 进程无需额外拉起子进程');

  // 2. 子进程探测显式携带 windowsHide: true 与 timeout，二次调用直接命中缓存
  const probeCalls = [];
  const mockSpawnSync = (cmd, args, opts) => {
    probeCalls.push({ cmd, args, opts });
    if (cmd.includes('python') || cmd === 'py') {
      return { status: 0, stdout: 'Python 3.12.7\n', stderr: '' };
    }
    return { status: 0, stdout: 'v22.14.0\n', stderr: '' };
  };

  const p1 = probeRuntimeCommandVersion('node-custom', ['-v'], {
    timeoutMs: 2000,
    _spawnSync: mockSpawnSync
  });
  const p2 = probeRuntimeCommandVersion('node-custom', ['-v'], {
    timeoutMs: 2000,
    _spawnSync: mockSpawnSync
  });
  assert.equal(p1.ok, true);
  assert.equal(p1.version, '22.14.0');
  assert.equal(p1.cached, false);
  assert.equal(p2.ok, true);
  assert.equal(p2.cached, true);
  assert.equal(probeCalls.length, 1, '相同运行时探测在进程生命周期内应命中缓存');
  assert.equal(probeCalls[0].opts.windowsHide, true, 'runtime-check 子进程必须显式携带 windowsHide: true');
  assert.equal(probeCalls[0].opts.timeout, 2000, 'runtime-check 子进程必须携带超时保护');

  // 3. 超时 (ETIMEDOUT) 返回 timedOut: true 且不粘滞缓存，后续恢复可立即成功
  let flakyCount = 0;
  const flakySpawn = (cmd, args, opts) => {
    flakyCount += 1;
    assert.equal(opts.windowsHide, true);
    assert.ok(opts.timeout >= 300 && opts.timeout <= 15000);
    if (flakyCount === 1) {
      return { status: null, stdout: '', stderr: '', error: Object.assign(new Error('ETIMEDOUT'), { code: 'ETIMEDOUT' }) };
    }
    return { status: 0, stdout: 'Python 3.11.9\n', stderr: '' };
  };
  const t1 = probeRuntimeCommandVersion('python-flaky', ['--version'], { timeoutMs: 500, _spawnSync: flakySpawn });
  assert.equal(t1.ok, false);
  assert.equal(t1.timedOut, true);
  const t2 = probeRuntimeCommandVersion('python-flaky', ['--version'], { timeoutMs: 500, _spawnSync: flakySpawn });
  assert.equal(t2.ok, true);
  assert.equal(t2.version, '3.11.9');
  assert.equal(flakyCount, 2, '超时瞬态失败不应被粘滞缓存');

  // 4. detectPythonRuntimeVersion 与 inspectSystemRuntimes 完整缓存复用
  const sysCalls = [];
  const sysMock = (cmd, args, opts) => {
    sysCalls.push({ cmd, args, opts });
    assert.equal(opts.windowsHide, true, '系统运行时探测必须显式设置 windowsHide: true');
    assert.ok(opts.timeout >= 300, '系统运行时探测必须设置合理超时');
    if (cmd.includes('python') || cmd === 'py') {
      return { status: 0, stdout: 'Python 3.12.4\n', stderr: '' };
    }
    return { status: 0, stdout: 'v22.14.0\n', stderr: '' };
  };
  const s1 = inspectSystemRuntimes({ platform: 'win32', _isElectron: true, _spawnSync: sysMock });
  const s2 = inspectSystemRuntimes({ platform: 'win32', _isElectron: true, _spawnSync: sysMock });
  assert.equal(s1.node.ok, true);
  assert.equal(s1.node.supported, true);
  assert.equal(s1.python.ok, true);
  assert.equal(s1.python.version, '3.12.4');
  assert.equal(s2.node.cached, true);
  assert.equal(s2.python.cached, true);
  assert.equal(sysCalls.length, 2, 'inspectSystemRuntimes 二次调用应全部命中缓存，不重复拉起 Node/Python 子进程');
  assert.ok(getRuntimeProbeCacheStats().hits >= 3);
});
