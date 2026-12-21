'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const ROOT = path.resolve(__dirname, '..');
const pkg = require('../package.json');
const packMod = require('../scripts/package-release');
const {
  NATIVE_PLUGIN_MARKER_FILE,
  HOST_RELOAD_TRIGGER_FILES,
  cleanupPluginTempResidue,
  syncSinglePluginFile,
  extractRendererBundleVersion,
  inspectNativePluginIntegrity,
  inspectNativeMigrationStatus,
  installNativePlugin
} = require('../lib/native-plugin-installer');
const {
  checkUpdateAsync,
  applyUpdateAsync
} = require('../lib/meter-collector');
const {
  createLiveRequestHandler
} = require('../lib/live-host');

function makeTmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function normalizeRel(baseDir, targetPath) {
  return path.relative(baseDir, targetPath).replace(/\\/g, '/');
}

function buildOfficialReleaseFetcher({ version, pluginZip, checksumTxt, downloadedUrls = [] }) {
  const baseUrl = `https://github.com/elviscjn-cjn/antigravity-context-viewer/releases/download/v${version}`;
  const checksumUrl = `${baseUrl}/checksums.txt`;
  const pluginZipUrl = `${baseUrl}/${pluginZip.name}`;
  const pluginZipBuf = fs.readFileSync(pluginZip.path);
  const releasesPayload = [
    {
      tag_name: `v${version}`,
      name: `v${version}`,
      prerelease: false,
      draft: false,
      published_at: '2026-12-21T00:00:00Z',
      html_url: `https://github.com/elviscjn-cjn/antigravity-context-viewer/releases/tag/v${version}`,
      body: `Release v${version} notes`,
      assets: [
        { name: 'checksums.txt', browser_download_url: checksumUrl },
        { name: pluginZip.name, browser_download_url: pluginZipUrl }
      ]
    }
  ];

  return async (url, opts = {}) => {
    downloadedUrls.push(String(url));
    if (url === checksumUrl && opts.streamTo) {
      opts.streamTo.end(Buffer.from(checksumTxt, 'utf8'));
      return;
    }
    if (url === pluginZipUrl && opts.streamTo) {
      opts.streamTo.end(pluginZipBuf);
      return;
    }
    if (String(url).includes('/releases')) {
      return JSON.stringify(releasesPayload);
    }
    throw new Error(`Unexpected URL: ${url}`);
  };
}

test('场景 1: 两阶段原子提交确保业务模块 100% 先于宿主触发器落盘、触发器先全量 staging+fsync 且 plugin.json 压轴', async () => {
  const tmpBase = makeTmpDir('ag-issue435-s1-');
  const homeDir = path.join(tmpBase, 'home');
  const stateDir = path.join(tmpBase, 'state');
  const pluginDir = path.join(homeDir, '.gemini', 'config', 'plugins', 'context-viewer');
  fs.mkdirSync(stateDir, { recursive: true });

  try {
    // 先预装一版，再修改目标目录中关键业务文件与触发器文件，确保升级时所有文件都会真实重写
    await installNativePlugin({
      sourceDir: ROOT,
      pluginDir,
      homeDir,
      stateDir,
      version: '1.0.91',
      skipLegacyFolderMigration: true,
      configureLauncher: false,
      disableLegacyAutostart: false,
      allowNonIsolatedInTest: true
    });

    const dirtyTargets = [
      'meter-renderer.js',
      'meter-accounts.js',
      'meter-next-prompt.js',
      'modules-config.js',
      ...HOST_RELOAD_TRIGGER_FILES
    ];
    for (const rel of dirtyTargets) {
      const full = path.join(pluginDir, rel);
      fs.writeFileSync(full, `/* old-v1.0.91 ${rel} */\n`, 'utf8');
    }

    const commitOrder = [];
    const stagedOrder = [];
    const fsyncedFiles = new Set();
    const openFdMap = new Map();
    let phase2CommitStarted = false;
    let triggerStagingAfterCommit = false;

    const trackedFsOps = {
      copyFileSync(src, dest) {
        const relDest = normalizeRel(pluginDir, dest);
        if (/\.ag-plug-.+\.tmp$/i.test(path.basename(dest))) {
          stagedOrder.push({ relDest, dir: normalizeRel(pluginDir, path.dirname(dest)) });
          if (phase2CommitStarted) triggerStagingAfterCommit = true;
        }
        return fs.copyFileSync(src, dest);
      },
      writeFileSync(dest, data, enc) {
        const relDest = normalizeRel(pluginDir, dest);
        if (/\.ag-plug-.+\.tmp$/i.test(path.basename(dest))) {
          stagedOrder.push({ relDest, dir: normalizeRel(pluginDir, path.dirname(dest)) });
          if (phase2CommitStarted) triggerStagingAfterCommit = true;
        }
        return fs.writeFileSync(dest, data, enc);
      },
      openSync(filePath, flags) {
        const fd = fs.openSync(filePath, flags);
        openFdMap.set(fd, filePath);
        return fd;
      },
      fsyncSync(fd) {
        const filePath = openFdMap.get(fd);
        if (filePath) fsyncedFiles.add(path.resolve(filePath));
        return fs.fsyncSync(fd);
      },
      closeSync(fd) {
        openFdMap.delete(fd);
        return fs.closeSync(fd);
      },
      renameSync(from, to) {
        const relTo = normalizeRel(pluginDir, to);
        if (HOST_RELOAD_TRIGGER_FILES.includes(relTo)) {
          phase2CommitStarted = true;
        }
        if (fsyncedFiles.has(path.resolve(from))) {
          commitOrder.push({ rel: relTo, fsynced: true });
        } else {
          commitOrder.push({ rel: relTo, fsynced: false });
        }
        return fs.renameSync(from, to);
      },
      unlinkSync: fs.unlinkSync,
      existsSync: fs.existsSync
    };

    const res = await installNativePlugin({
      sourceDir: ROOT,
      pluginDir,
      homeDir,
      stateDir,
      version: pkg.version,
      skipLegacyFolderMigration: true,
      configureLauncher: false,
      disableLegacyAutostart: false,
      allowNonIsolatedInTest: true,
      _fsOps: trackedFsOps
    });

    assert.equal(res.ok, true);
    assert.equal(triggerStagingAfterCommit, false, '进入阶段 2 触发器提交循环后不应再有新的 staging 写入');

    const committedRels = commitOrder.map(x => x.rel);
    const payloadFiles = ['meter-renderer.js', 'meter-accounts.js', 'meter-next-prompt.js', 'modules-config.js'];
    for (const rel of payloadFiles) {
      assert.ok(committedRels.includes(rel), `业务文件 ${rel} 应被原子提交`);
    }
    for (const rel of HOST_RELOAD_TRIGGER_FILES) {
      assert.ok(committedRels.includes(rel), `触发器文件 ${rel} 应被原子提交`);
    }

    const lastPayloadIdx = Math.max(...payloadFiles.map(rel => committedRels.indexOf(rel)));
    const triggerIndices = HOST_RELOAD_TRIGGER_FILES.map(rel => committedRels.indexOf(rel));
    const firstTriggerIdx = Math.min(...triggerIndices);
    assert.ok(
      lastPayloadIdx < firstTriggerIdx,
      `全部业务文件必须先于触发器落盘: lastPayloadIdx=${lastPayloadIdx}, firstTriggerIdx=${firstTriggerIdx}`
    );

    // 验证阶段 2 触发器严格按 HOST_RELOAD_TRIGGER_FILES 顺序提交，且 plugin.json 为触发器最后一项
    for (let i = 1; i < triggerIndices.length; i++) {
      assert.ok(
        triggerIndices[i - 1] < triggerIndices[i],
        `触发器顺序应严格递增: ${HOST_RELOAD_TRIGGER_FILES[i - 1]}(${triggerIndices[i - 1]}) < ${HOST_RELOAD_TRIGGER_FILES[i]}(${triggerIndices[i]})`
      );
    }
    assert.equal(
      HOST_RELOAD_TRIGGER_FILES[HOST_RELOAD_TRIGGER_FILES.length - 1],
      'plugin.json',
      'plugin.json 必须是 HOST_RELOAD_TRIGGER_FILES 最后一项'
    );
    assert.equal(
      Math.max(...triggerIndices),
      committedRels.indexOf('plugin.json'),
      'plugin.json 必须是所有触发器中最后一个落盘的文件'
    );

    // 所有经 staging 写入的文件都必须完成 fsync
    for (const item of commitOrder) {
      assert.equal(item.fsynced, true, `${item.rel} 落盘前必须先对 staging 临时文件执行 fsyncSync`);
    }

    // 验证 marker 记录了 rendererVersion 和 fileDigests，且完整性校验通过
    const marker = JSON.parse(fs.readFileSync(path.join(pluginDir, NATIVE_PLUGIN_MARKER_FILE), 'utf8'));
    assert.equal(marker.version, pkg.version);
    assert.equal(marker.rendererVersion, pkg.version);
    assert.ok(marker.fileDigests && marker.fileDigests['meter-renderer.js']?.sha256, 'marker 须记录关键文件摘要');
    assert.ok(marker.fileDigests['plugin.json']?.sha256, 'marker 须记录 plugin.json 摘要');

    const integrity = inspectNativePluginIntegrity(pluginDir);
    assert.equal(integrity.healthy, true, `完整安装后应健康: ${JSON.stringify(integrity)}`);
    assert.equal(integrity.repairNeeded, false);
    assert.deepEqual(integrity.tempResidues, []);
    assert.equal(stagedOrder.length > 0, true);
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
});

test('场景 2: 模拟半途强杀后的残缺混用目录自检、同版本识别修复更新及一键覆盖自愈闭环', async () => {
  const tmpBase = makeTmpDir('ag-issue435-s2-');
  const homeDir = path.join(tmpBase, 'home');
  const stateDir = path.join(tmpBase, 'state');
  const distDir = path.join(tmpBase, 'dist');
  const pluginDir = path.join(homeDir, '.gemini', 'config', 'plugins', 'context-viewer');
  fs.mkdirSync(stateDir, { recursive: true });

  try {
    // 1. 先完整安装当前版本，再制造 @TimeseekerKK 真实故障现场
    await installNativePlugin({
      sourceDir: ROOT,
      pluginDir,
      homeDir,
      stateDir,
      version: pkg.version,
      skipLegacyFolderMigration: true,
      configureLauncher: false,
      disableLegacyAutostart: false,
      allowNonIsolatedInTest: true
    });

    // 残留 24KB 全零孤儿临时文件
    const orphanTmp = path.join(pluginDir, '.ag-plug-32392-a5fcfd01.tmp');
    fs.writeFileSync(orphanTmp, Buffer.alloc(24 * 1024, 0));

    // meter-renderer.js 滞留在旧版 1.0.91
    fs.writeFileSync(
      path.join(pluginDir, 'meter-renderer.js'),
      `(function () {\n  const METER_VERSION = '1.0.91';\n  const METER_DISPLAY_VERSION = '1.0.91';\n})();\n`,
      'utf8'
    );

    // 部分业务模块缺失或哈希不符（滞留旧版）
    fs.unlinkSync(path.join(pluginDir, 'meter-next-prompt.js'));
    fs.writeFileSync(path.join(pluginDir, 'meter-accounts.js'), "'use strict'; /* stale v1.0.70 */\n", 'utf8');

    // 2. 完整性自检与迁移状态必须精准检出故障
    const integrityBefore = inspectNativePluginIntegrity(pluginDir);
    assert.equal(integrityBefore.healthy, false);
    assert.equal(integrityBefore.repairNeeded, true);
    assert.equal(integrityBefore.pluginVersion, pkg.version);
    assert.equal(integrityBefore.packageVersion, pkg.version);
    assert.equal(integrityBefore.rendererVersion, '1.0.91');
    assert.ok(integrityBefore.tempResidues.includes('.ag-plug-32392-a5fcfd01.tmp'));
    assert.ok(integrityBefore.missingFiles.includes('meter-next-prompt.js'));
    assert.ok(integrityBefore.mismatchedFiles.includes('meter-renderer.js'));
    assert.ok(integrityBefore.mismatchedFiles.includes('meter-accounts.js'));
    assert.ok(integrityBefore.reasons.some(r => r.startsWith('renderer_version_mismatch:')));
    assert.ok(integrityBefore.reasons.some(r => r.startsWith('temp_residue_files:')));

    const migStatus = inspectNativeMigrationStatus({ pluginDir, homeDir, stateDir });
    assert.equal(migStatus.pluginInstalled, true);
    assert.equal(migStatus.pluginIntegrity.healthy, false);
    assert.equal(migStatus.pluginIntegrity.repairNeeded, true);

    // 3. 打包当前版本官方 _plugin.zip，模拟远端最新同为 pkg.version
    const pluginZip = packMod.packagePluginBundle(pkg.version, { distDir });
    const checksumTxt = `${pluginZip.sha256}  ${pluginZip.name}\n`;
    const downloadedUrls = [];
    const fetcher = buildOfficialReleaseFetcher({
      version: pkg.version,
      pluginZip,
      checksumTxt,
      downloadedUrls
    });

    // 远端最新同为 pkg.version，checkUpdateAsync 仍必须返回 hasUpdate: true & repairRequired: true
    const checkRes = await checkUpdateAsync({
      nativePlugin: true,
      currentVersion: pkg.version,
      pluginDir,
      homeDir,
      stateDir,
      _requestGithubUrl: fetcher
    });
    assert.equal(checkRes.ok, true);
    assert.equal(checkRes.hasUpdate, true, `残缺混用目录在同版本远端下也必须允许触发修复更新: ${JSON.stringify(checkRes)}`);
    assert.equal(checkRes.repairRequired, true);
    assert.equal(checkRes.latestVersion, pkg.version);
    assert.ok(Array.isArray(checkRes.integrityIssues) && checkRes.integrityIssues.length > 0);

    // 4. 执行同版本 applyUpdateAsync 完成自愈覆盖
    const applyRes = await applyUpdateAsync({
      nativePlugin: true,
      version: pkg.version,
      currentVersion: pkg.version,
      pluginDir,
      homeDir,
      stateDir,
      allowNonIsolatedInTest: true,
      _requestGithubUrl: fetcher
    });
    assert.equal(applyRes.ok, true, `同版本修复更新应成功: ${JSON.stringify(applyRes)}`);
    assert.equal(applyRes.nativePluginUpdated, true);
    assert.equal(applyRes.repaired, true);
    assert.ok(downloadedUrls.some(u => u.endsWith(pluginZip.name)), '应下载官方 _plugin.zip');

    // 5. 校验全部故障已消除且完整性恢复 healthy: true
    assert.equal(fs.existsSync(orphanTmp), false, '残留的 .ag-plug-*.tmp 必须被清空');
    assert.equal(fs.existsSync(path.join(pluginDir, 'meter-next-prompt.js')), true, '缺失模块必须恢复');
    assert.equal(extractRendererBundleVersion(path.join(pluginDir, 'meter-renderer.js')), pkg.version);

    const integrityAfter = inspectNativePluginIntegrity(pluginDir);
    assert.equal(integrityAfter.healthy, true, `修复后完整性应恢复健康: ${JSON.stringify(integrityAfter)}`);
    assert.equal(integrityAfter.repairNeeded, false);
    assert.deepEqual(integrityAfter.missingFiles, []);
    assert.deepEqual(integrityAfter.mismatchedFiles, []);
    assert.deepEqual(integrityAfter.tempResidues, []);
    assert.equal(integrityAfter.rendererVersion, pkg.version);

    // 6. 恢复健康后再次检查更新，面对同版本应正常显示已是最新（hasUpdate: false）
    const checkAfter = await checkUpdateAsync({
      nativePlugin: true,
      currentVersion: pkg.version,
      pluginDir,
      homeDir,
      stateDir,
      force: true,
      _requestGithubUrl: fetcher
    });
    assert.equal(checkAfter.ok, true);
    assert.equal(checkAfter.hasUpdate, false);
    assert.equal(checkAfter.repairRequired, undefined);
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
});

test('场景 3: Windows NTFS 进程文件锁 Rename-Aside 免死与退避文件跨轮自动清理', async () => {
  const tmpBase = makeTmpDir('ag-issue435-s3-');
  const srcDir = path.join(tmpBase, 'src');
  const homeDir = path.join(tmpBase, 'home');
  const stateDir = path.join(tmpBase, 'state');
  const pluginDir = path.join(homeDir, '.gemini', 'config', 'plugins', 'context-viewer');
  fs.mkdirSync(srcDir, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });

  try {
    // 3a. 单文件 syncSinglePluginFile 级验证：直接覆盖目标抛 EBUSY，但允许改名为 .ag-old-*.bak
    const srcFile = path.join(srcDir, 'locked-helper.exe');
    const destDir = path.join(tmpBase, 'dest-single');
    const destFile = path.join(destDir, 'locked-helper.exe');
    fs.mkdirSync(destDir, { recursive: true });
    fs.writeFileSync(destFile, Buffer.from('OLD-BINARY-V1'));
    fs.writeFileSync(srcFile, Buffer.from('NEW-BINARY-V2-UPDATED'));

    let targetLocked = true;
    const lockedBackups = new Set();
    const ntfsLockFsOps = {
      copyFileSync(from, to) {
        if (path.resolve(to) === path.resolve(destFile) && targetLocked) {
          const e = new Error('EBUSY: direct overwrite blocked on locked exe');
          e.code = 'EBUSY';
          throw e;
        }
        return fs.copyFileSync(from, to);
      },
      renameSync(from, to) {
        // 目标路径被运行锁定，不能直接被 rename 覆盖
        if (path.resolve(to) === path.resolve(destFile) && targetLocked) {
          const e = new Error('EPERM: operation not permitted, rename over locked file');
          e.code = 'EPERM';
          throw e;
        }
        // NTFS 允许将正在运行的锁定文件同目录改名退避为 .ag-old-*.bak
        if (path.resolve(from) === path.resolve(destFile) && /^\.ag-old-.+\.bak$/i.test(path.basename(to))) {
          fs.renameSync(from, to);
          targetLocked = false;
          lockedBackups.add(path.resolve(to));
          return;
        }
        return fs.renameSync(from, to);
      },
      unlinkSync(p) {
        if (lockedBackups.has(path.resolve(p))) {
          const e = new Error('EBUSY: backup still mapped by running process');
          e.code = 'EBUSY';
          throw e;
        }
        return fs.unlinkSync(p);
      },
      existsSync: fs.existsSync
    };

    const syncRes = syncSinglePluginFile(srcFile, destFile, { fsOps: ntfsLockFsOps, platform: 'win32' });
    assert.equal(syncRes.written, true);
    assert.equal(syncRes.method, 'rename_aside');
    assert.ok(syncRes.backupAsideFile && /^\.ag-old-.+\.bak$/i.test(path.basename(syncRes.backupAsideFile)));
    assert.equal(fs.readFileSync(destFile, 'utf8'), 'NEW-BINARY-V2-UPDATED', '新文件必须已原子就位');
    assert.equal(fs.existsSync(syncRes.backupAsideFile), true, '旧进程仍持锁时 .bak 静默保留不报错');

    // 仍锁定状态调用 cleanupPluginTempResidue 不报错且计入 lockedBackups
    const cleanWhileLocked = cleanupPluginTempResidue(destDir, { fsOps: ntfsLockFsOps });
    assert.equal(cleanWhileLocked.lockedBackups, 1);
    assert.equal(fs.existsSync(syncRes.backupAsideFile), true);

    // 模拟旧进程退出解锁后，cleanupPluginTempResidue 自动清理 .ag-old-*.bak
    lockedBackups.clear();
    const cleanAfterUnlock = cleanupPluginTempResidue(destDir);
    assert.equal(cleanAfterUnlock.backupRemoved, 1);
    assert.equal(fs.existsSync(syncRes.backupAsideFile), false);

    // 3b. 完整 installNativePlugin 级验证：更新时 meter-accounts.js 被锁 -> 经 rename-aside 完成更新，下次安装自动清掉已解锁 .bak
    await installNativePlugin({
      sourceDir: ROOT,
      pluginDir,
      homeDir,
      stateDir,
      version: '1.0.91',
      skipLegacyFolderMigration: true,
      configureLauncher: false,
      disableLegacyAutostart: false,
      allowNonIsolatedInTest: true
    });

    const lockedModulePath = path.join(pluginDir, 'meter-accounts.js');
    fs.writeFileSync(lockedModulePath, "'use strict'; /* locked old version */\n", 'utf8');

    let moduleLocked = true;
    const moduleLockedBackups = new Set();
    const installLockFsOps = {
      copyFileSync(from, to) {
        if (path.resolve(to) === path.resolve(lockedModulePath) && moduleLocked) {
          const e = new Error('EBUSY: locked');
          e.code = 'EBUSY';
          throw e;
        }
        return fs.copyFileSync(from, to);
      },
      renameSync(from, to) {
        if (path.resolve(to) === path.resolve(lockedModulePath) && moduleLocked) {
          const e = new Error('EBUSY: locked target');
          e.code = 'EBUSY';
          throw e;
        }
        if (path.resolve(from) === path.resolve(lockedModulePath) && /^\.ag-old-.+\.bak$/i.test(path.basename(to))) {
          fs.renameSync(from, to);
          moduleLocked = false;
          moduleLockedBackups.add(path.resolve(to));
          return;
        }
        return fs.renameSync(from, to);
      },
      unlinkSync(p) {
        if (moduleLockedBackups.has(path.resolve(p))) {
          const e = new Error('EBUSY: bak still locked');
          e.code = 'EBUSY';
          throw e;
        }
        return fs.unlinkSync(p);
      },
      existsSync: fs.existsSync
    };

    const inst1 = await installNativePlugin({
      sourceDir: ROOT,
      pluginDir,
      homeDir,
      stateDir,
      version: pkg.version,
      skipLegacyFolderMigration: true,
      configureLauncher: false,
      disableLegacyAutostart: false,
      allowNonIsolatedInTest: true,
      _fsOps: installLockFsOps
    });
    assert.equal(inst1.ok, true);
    assert.equal(moduleLockedBackups.size, 1, '被锁定的目标文件应通过 rename-aside 退避');
    const bakFile = Array.from(moduleLockedBackups)[0];
    assert.equal(fs.existsSync(bakFile), true);
    assert.equal(inspectNativePluginIntegrity(pluginDir).healthy, true, '已退避的 .bak 不应导致新安装目录误报损坏');

    // 下次安装（无锁）自动清理历史 .ag-old-*.bak
    const inst2 = await installNativePlugin({
      sourceDir: ROOT,
      pluginDir,
      homeDir,
      stateDir,
      version: pkg.version,
      skipLegacyFolderMigration: true,
      configureLauncher: false,
      disableLegacyAutostart: false,
      allowNonIsolatedInTest: true
    });
    assert.equal(inst2.ok, true);
    assert.equal(fs.existsSync(bakFile), false, '下次安装必须自动清理已解锁的 .ag-old-*.bak');
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
});

test('场景 4: extractRendererBundleVersion 兼容真实产物、极简桩不误伤、全零文件检出与正常待重启不误报修复', async () => {
  // 真实 24MB 产物极速提取版本号
  assert.equal(extractRendererBundleVersion(path.join(ROOT, 'lib', 'meter-renderer.js')), pkg.version);

  const tmpBase = makeTmpDir('ag-issue435-s4-');
  const homeDir = path.join(tmpBase, 'home');
  const stateDir = path.join(tmpBase, 'state');
  const pluginDir = path.join(homeDir, '.gemini', 'config', 'plugins', 'context-viewer');
  fs.mkdirSync(stateDir, { recursive: true });

  try {
    await installNativePlugin({
      sourceDir: ROOT,
      pluginDir,
      homeDir,
      stateDir,
      version: pkg.version,
      skipLegacyFolderMigration: true,
      configureLauncher: false,
      disableLegacyAutostart: false,
      allowNonIsolatedInTest: true
    });

    // 4a. 将 meter-renderer.js 替换为极简无版本号桩，并移除 marker 的 fileDigests / rendererVersion -> 不误伤极简单测
    const rendererPath = path.join(pluginDir, 'meter-renderer.js');
    fs.writeFileSync(rendererPath, '// minimal mock renderer stub without version constant\n', 'utf8');
    const markerPath = path.join(pluginDir, NATIVE_PLUGIN_MARKER_FILE);
    const minimalMarker = {
      managedBy: 'antigravity-context-viewer',
      edition: 'native-plugin',
      pluginName: 'context-viewer',
      version: pkg.version
    };
    fs.writeFileSync(markerPath, JSON.stringify(minimalMarker, null, 2), 'utf8');
    const stubIntegrity = inspectNativePluginIntegrity(pluginDir);
    assert.equal(stubIntegrity.rendererVersion, null);
    assert.equal(stubIntegrity.healthy, true, `极简桩文件不应误报损坏: ${JSON.stringify(stubIntegrity)}`);

    // 4b. 全零字节损坏的 meter-renderer.js 必须检出 renderer_zero_bytes
    fs.writeFileSync(rendererPath, Buffer.alloc(1024, 0));
    const zeroIntegrity = inspectNativePluginIntegrity(pluginDir);
    assert.equal(zeroIntegrity.healthy, false);
    assert.equal(zeroIntegrity.repairNeeded, true);
    assert.ok(zeroIntegrity.reasons.includes('renderer_zero_bytes'));

    // 4c. 正常已升级磁盘待重启场景（磁盘完整健康为 pkg.version，内存 runtimeVersion 与 rendererVersion 为旧版 1.0.91）不应误判 repairRequired
    await installNativePlugin({
      sourceDir: ROOT,
      pluginDir,
      homeDir,
      stateDir,
      version: pkg.version,
      skipLegacyFolderMigration: true,
      configureLauncher: false,
      disableLegacyAutostart: false,
      allowNonIsolatedInTest: true
    });
    const pendingRestartRes = await checkUpdateAsync({
      nativePlugin: true,
      currentVersion: '1.0.91',
      rendererVersion: '1.0.91',
      pluginDir,
      homeDir,
      stateDir,
      force: true,
      _requestGithubUrl: async () => JSON.stringify([{
        tag_name: `v${pkg.version}`,
        name: `v${pkg.version}`,
        draft: false,
        prerelease: false,
        html_url: `https://github.com/elviscjn-cjn/antigravity-context-viewer/releases/tag/v${pkg.version}`,
        assets: []
      }])
    });
    assert.equal(pendingRestartRes.ok, true);
    assert.equal(pendingRestartRes.hasUpdate, false, '磁盘已健康升级待重启时不应误报 repairRequired');
    assert.equal(pendingRestartRes.repairRequired, undefined);
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
});

test('场景 5: live-host /native-migration-status 与 /check-update 透传原生插件完整性与前后端版本不匹配检测', async () => {
  const tmpBase = makeTmpDir('ag-issue435-s5-');
  const homeDir = path.join(tmpBase, 'home');
  const stateDir = path.join(tmpBase, 'state');
  const pluginDir = path.join(homeDir, '.gemini', 'config', 'plugins', 'context-viewer');
  fs.mkdirSync(stateDir, { recursive: true });

  const prevPluginDirEnv = process.env.AG_METER_PLUGIN_DIR;
  process.env.AG_METER_PLUGIN_DIR = pluginDir;

  let srv = null;
  try {
    await installNativePlugin({
      sourceDir: ROOT,
      pluginDir,
      homeDir,
      stateDir,
      version: pkg.version,
      skipLegacyFolderMigration: true,
      configureLauncher: false,
      disableLegacyAutostart: false,
      allowNonIsolatedInTest: true
    });
    // 破坏 meter-renderer.js 为旧版并留一个 .tmp
    fs.writeFileSync(
      path.join(pluginDir, 'meter-renderer.js'),
      `(function () {\n  const METER_VERSION = '1.0.91';\n})();\n`,
      'utf8'
    );
    fs.writeFileSync(path.join(pluginDir, '.ag-plug-9999-deadbeef.tmp'), Buffer.alloc(128, 0));

    const origin = 'http://127.0.0.1:49999';
    const secret = 'issue435-live-secret';
    const handler = createLiveRequestHandler({
      secret,
      nativeSidecarMode: true,
      getAllowedOrigins: () => new Set([origin]),
      getNativeBridgeState: () => ({ pluginRoot: pluginDir, mountMode: 'dual' })
    });
    srv = http.createServer(handler);
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    const port = srv.address().port;

    const postJson = (route, body) => new Promise((resolve, reject) => {
      const payload = JSON.stringify(body || {});
      const req = http.request({
        hostname: '127.0.0.1',
        port,
        path: route,
        method: 'POST',
        headers: {
          Origin: origin,
          'Content-Type': 'application/json',
          'X-AG-Context-Token': secret,
          'Content-Length': Buffer.byteLength(payload)
        }
      }, (res) => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(Buffer.concat(chunks).toString('utf8')) }));
      });
      req.on('error', reject);
      req.end(payload);
    });

    const migRes = await postJson('/native-migration-status', {});
    assert.equal(migRes.status, 200);
    assert.equal(migRes.json.pluginInstalled, true);
    assert.equal(migRes.json.pluginIntegrity.healthy, false);
    assert.equal(migRes.json.pluginIntegrity.repairNeeded, true);
    assert.equal(migRes.json.pluginIntegrity.rendererVersion, '1.0.91');
    assert.ok(migRes.json.pluginIntegrity.tempResidues.includes('.ag-plug-9999-deadbeef.tmp'));

    // 同时验证 checkUpdateAsync 接受 backendMismatch 与 rendererVersion 显式信号
    const mismatchCheck = await checkUpdateAsync({
      nativePlugin: true,
      currentVersion: pkg.version,
      rendererVersion: '1.0.91',
      backendMismatch: true,
      pluginDir,
      homeDir,
      stateDir,
      _requestGithubUrl: async () => JSON.stringify([{
        tag_name: `v${pkg.version}`,
        name: `v${pkg.version}`,
        draft: false,
        prerelease: false,
        html_url: `https://github.com/elviscjn-cjn/antigravity-context-viewer/releases/tag/v${pkg.version}`,
        assets: []
      }])
    });
    assert.equal(mismatchCheck.ok, true);
    assert.equal(mismatchCheck.hasUpdate, true);
    assert.equal(mismatchCheck.repairRequired, true);
    assert.ok(mismatchCheck.integrityIssues.includes('backend_mismatch_reported'));
    assert.ok(mismatchCheck.integrityIssues.some(x => x.startsWith('runtime_renderer_mismatch:')));
  } finally {
    if (srv) {
      await new Promise(r => {
        srv.close(() => r());
        srv.closeAllConnections?.();
      });
    }
    if (prevPluginDirEnv === undefined) delete process.env.AG_METER_PLUGIN_DIR;
    else process.env.AG_METER_PLUGIN_DIR = prevPluginDirEnv;
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
});
