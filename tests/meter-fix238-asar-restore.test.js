'use strict';
process.noAsar = true;
process.env.AG_METER_TEST_MODE = '1';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const asarEngine = require('../lib/asar-engine');
const { builtinAsar, computeAsarTargetKey } = asarEngine;
const { restore } = require('../lib/restore');
const {
  inspectNativeMigrationStatus,
  restoreLegacyPatchedAsar,
  runPendingAsarRestoreWorker
} = require('../lib/native-plugin-installer');
const { TAGS } = require('../lib/modular-installer');

function sha256File(p) {
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}

async function createSampleAsar(destAsar, { version = '2.39.0', patched = false } = {}) {
  const srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-fix238-src-'));
  try {
    fs.mkdirSync(path.join(srcDir, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(srcDir, 'package.json'), JSON.stringify({ name: 'antigravity', version }), 'utf8');
    const utilsCode = patched
      ? `'use strict';\n${TAGS.METER_UTILS_START}\nfunction installContextMeter(){}\n${TAGS.METER_UTILS_END}\nmodule.exports = {};\n`
      : `'use strict';\nmodule.exports = { clean: true };\n`;
    fs.writeFileSync(path.join(srcDir, 'dist', 'utils.js'), utilsCode, 'utf8');
    fs.writeFileSync(path.join(srcDir, 'dist', 'preload.js'), `'use strict';\n`, 'utf8');
    await builtinAsar.createPackageWithOptions(srcDir, destAsar, {});
  } finally {
    fs.rmSync(srcDir, { recursive: true, force: true });
  }
}

async function createFixture(t, { hostVersion = '2.39.0', backupMode = 'valid' } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-fix238-fix-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const stateDir = path.join(root, 'state');
  const resDir = path.join(root, 'app', 'resources');
  const backupDir = path.join(stateDir, 'backups');
  fs.mkdirSync(resDir, { recursive: true });
  fs.mkdirSync(backupDir, { recursive: true });

  const targetAsar = path.join(resDir, 'app.asar');
  const origTmp = path.join(root, 'orig.asar');
  await createSampleAsar(origTmp, { version: hostVersion, patched: false });
  const origSha = sha256File(origTmp);

  await createSampleAsar(targetAsar, { version: hostVersion, patched: true });
  const patchedSha = sha256File(targetAsar);

  const targetKey = computeAsarTargetKey(targetAsar);
  const backupPath = path.join(backupDir, `app-${hostVersion}-${targetKey}-base.asar`);

  if (backupMode === 'valid') {
    fs.copyFileSync(origTmp, backupPath);
  } else if (backupMode === 'corrupt') {
    const buf = Buffer.from(fs.readFileSync(origTmp));
    buf[buf.length - 1] ^= 0xff;
    fs.writeFileSync(backupPath, buf);
  } else if (backupMode === 'wrong_version') {
    await createSampleAsar(backupPath, { version: '2.38.0', patched: false });
  }

  const expectedBackupSha = backupMode === 'wrong_version'
    ? sha256File(backupPath)
    : origSha;

  const manifest = {
    version: hostVersion,
    installed: targetAsar,
    backup: backupMode === 'missing' ? path.join(backupDir, 'missing.asar') : backupPath,
    originalSha256: expectedBackupSha,
    patchedSha256: patchedSha,
    backupsByVersion: backupMode === 'missing'
      ? {}
      : {
          [hostVersion]: {
            backup: backupPath,
            sha256: expectedBackupSha
          }
        },
    targets: {
      [targetKey]: {
        targetKey,
        installed: targetAsar,
        version: hostVersion,
        backup: backupMode === 'missing' ? path.join(backupDir, 'missing.asar') : backupPath,
        originalSha256: expectedBackupSha,
        patchedSha256: patchedSha,
        backupsByVersion: backupMode === 'missing'
          ? {}
          : {
              [hostVersion]: {
                backup: backupPath,
                sha256: expectedBackupSha
              }
            }
      }
    }
  };
  fs.writeFileSync(path.join(stateDir, 'installation.json'), JSON.stringify(manifest, null, 2), 'utf8');
  return { root, stateDir, targetAsar, backupPath, origSha, patchedSha, targetKey };
}

test('asar-engine 导出 getRawFs 并在 Electron 劫持普通 fs 时 restoreLegacyPatchedAsar 仍可无损还原原版 SHA256', async (t) => {
  assert.equal(typeof asarEngine.getRawFs, 'function', 'asar-engine 必须导出 getRawFs');
  const fx = await createFixture(t, { backupMode: 'valid' });

  // 模拟 Electron 宿主接管普通 fs 对 .asar 路径抛出 ENOENT,  not found in ...app.asar
  const makeElectronHijackedFs = (realFs) => new Proxy(realFs, {
    get(target, prop) {
      const val = target[prop];
      if (typeof val !== 'function') return val;
      if (['readFileSync', 'copyFileSync', 'renameSync', 'statSync', 'openSync', 'unlinkSync'].includes(String(prop))) {
        return function (...args) {
          for (const a of args) {
            if (typeof a === 'string' && /\.asar$/i.test(a)) {
              const err = new Error(`ENOENT,  not found in ${a}`);
              err.code = 'ENOENT';
              throw err;
            }
          }
          return val.apply(target, args);
        };
      }
      return val.bind(target);
    }
  });

  // 验证注入 rawFs 通道可绕过被劫持的普通 fs 并精确还原原版 SHA256
  const res = await restoreLegacyPatchedAsar({
    customPath: fx.targetAsar,
    stateDir: fx.stateDir,
    homeDir: fx.root,
    allowNonIsolatedInTest: true,
    _rawFs: fs,
    _fs: makeElectronHijackedFs(fs)
  });

  assert.equal(res.ok, true, `期望恢复成功，实际: ${JSON.stringify(res)}`);
  assert.equal(res.restored, true);
  assert.equal(sha256File(fx.targetAsar), fx.origSha, '恢复后的 app.asar SHA256 必须与原版逐字节一致');
  assert.equal(res.restoredSha256, fx.origSha);
});

test('缺少原版备份、备份哈希不符或版本不匹配时拒绝改写原文件并返回结构化错误码', async (t) => {
  const cases = [
    { backupMode: 'missing', expectedCode: 'backup_missing' },
    { backupMode: 'corrupt', expectedCode: 'backup_checksum_mismatch' },
    { backupMode: 'wrong_version', expectedCode: 'backup_version_mismatch' }
  ];
  for (const c of cases) {
    const fx = await createFixture(t, { backupMode: c.backupMode });
    const res = await restoreLegacyPatchedAsar({
      customPath: fx.targetAsar,
      stateDir: fx.stateDir,
      homeDir: fx.root,
      allowNonIsolatedInTest: true
    });
    assert.equal(res.ok, false, `${c.backupMode} 不应返回 ok=true`);
    assert.equal(res.restored, false, `${c.backupMode} 不应标记 restored=true`);
    assert.equal(res.code, c.expectedCode, `${c.backupMode} 应返回错误码 ${c.expectedCode}，实际 ${res.code}`);
    assert.equal(sha256File(fx.targetAsar), fx.patchedSha, `${c.backupMode} 绝不能修改原 app.asar 文件`);
  }
});

test('运行中 app.asar 被占用 (EPERM) 时绝不写一半，并可安排退出后原子完成且校验 SHA256', async (t) => {
  const fx = await createFixture(t, { backupMode: 'valid' });
  let locked = true;
  let scheduledPayload = null;

  const lockingRawFs = new Proxy(fs, {
    get(target, prop) {
      const val = target[prop];
      if (typeof val !== 'function') return val;
      if (prop === 'renameSync') {
        return function (fromPath, toPath) {
          if (locked && path.resolve(String(toPath)) === path.resolve(fx.targetAsar)) {
            const err = new Error(`EPERM: operation not permitted, rename '${fromPath}' -> '${toPath}'`);
            err.code = 'EPERM';
            throw err;
          }
          return target.renameSync(fromPath, toPath);
        };
      }
      return val.bind(target);
    }
  });

  const res = await restoreLegacyPatchedAsar({
    customPath: fx.targetAsar,
    stateDir: fx.stateDir,
    homeDir: fx.root,
    allowNonIsolatedInTest: true,
    _rawFs: lockingRawFs,
    _spawnDeferredRestore: (payload) => {
      scheduledPayload = payload;
      return { ok: true, pid: 99999 };
    }
  });

  assert.equal(res.ok, true, `锁定场景安排退出后恢复应返回 ok=true，实际: ${JSON.stringify(res)}`);
  assert.equal(res.restored, false);
  assert.equal(res.scheduledAfterExit, true, '必须标记 scheduledAfterExit=true');
  assert.equal(res.code, 'scheduled_after_exit');
  assert.equal(sha256File(fx.targetAsar), fx.patchedSha, '锁定期间原 app.asar 绝不能被写一半');
  // 确认没有遗留临时 .tmp 文件
  const leftovers = fs.readdirSync(path.dirname(fx.targetAsar)).filter(f => f.includes('.ag-restore-'));
  assert.equal(leftovers.length, 0, '锁定失败后必须清理同目录临时文件');
  assert.ok(scheduledPayload && scheduledPayload.expectedSha256 === fx.origSha);

  // 模拟客户端退出释放锁，退出后 worker 完成原子替换与校验
  assert.equal(typeof runPendingAsarRestoreWorker, 'function', '必须导出 runPendingAsarRestoreWorker');
  locked = false;
  const workerRes = await runPendingAsarRestoreWorker({
    ...scheduledPayload,
    maxWaitMs: 2000,
    pollIntervalMs: 50,
    _rawFs: lockingRawFs
  });
  assert.equal(workerRes.ok, true);
  assert.equal(workerRes.restored, true);
  assert.equal(sha256File(fx.targetAsar), fx.origSha, '退出后 worker 恢复后的 app.asar 必须与原版 SHA256 完全一致');
});

test('插件后台全部读写 .asar 模块均走 getRawFs，且 20 种语言横幅与提示文案完整清晰', () => {
  const repo = path.resolve(__dirname, '..');
  for (const rel of ['restore.js', 'native-plugin-installer.js', 'live-host.js', 'install.js', 'host-recovery.js', 'host-guard.js']) {
    const src = fs.readFileSync(path.join(repo, 'lib', rel), 'utf8');
    assert.ok(src.includes('getRawFs'), `${rel} 必须引入并使用 getRawFs 处理 .asar 文件`);
  }

  const i18n = JSON.parse(fs.readFileSync(path.join(repo, 'sidecars', 'panel', 'sidecar-i18n.json'), 'utf8'));
  const langs = Object.keys(i18n);
  assert.equal(langs.length, 21, 'sidecar-i18n.json 必须包含 21 种语言');
  const requiredKeys = [
    'sidecar.legacyAsarBanner',
    'sidecar.restoreAsar',
    'sidecar.restoreAsarSuccess',
    'sidecar.restoreAsarScheduled',
    'sidecar.restoreAsarScheduledBanner',
    'sidecar.restoreAsarNeedExit',
    'sidecar.restoreAsarNoBackup',
    'sidecar.restoreAsarBackupCorrupt',
    'sidecar.restoreAsarVersionMismatch'
  ];
  for (const lang of langs) {
    for (const k of requiredKeys) {
      assert.equal(typeof i18n[lang][k], 'string', `${lang} 缺少键 ${k}`);
      assert.ok(i18n[lang][k].trim().length > 0, `${lang} 键 ${k} 不能为空`);
    }
  }
  const zhBanner = i18n['zh-CN']['sidecar.legacyAsarBanner'];
  assert.ok(zhBanner.includes('标准版') && zhBanner.includes('重启'), `简体中文横幅应通俗说明以前装过标准版并提示是否需要重启，当前: ${zhBanner}`);
});

test('退出后恢复子进程节点路径解析为有效字符串，且源头 locales 与 build-renderer 同步生成 sidecar-i18n.json', () => {
  const npi = require('../lib/native-plugin-installer');
  assert.equal(typeof npi.resolveDeferredRestoreNodeBin, 'function', '必须导出 resolveDeferredRestoreNodeBin');
  const nodeBin = npi.resolveDeferredRestoreNodeBin({ platform: process.platform });
  assert.equal(typeof nodeBin, 'string', `nodeBin 必须是字符串，实际: ${typeof nodeBin}`);
  assert.ok(nodeBin.trim().length > 0, 'nodeBin 不能为空');

  const localesDir = path.join(__dirname, '..', 'src', 'renderer', 'locales');
  const files = fs.readdirSync(localesDir).filter(f => f.endsWith('.json'));
  assert.equal(files.length, 18);
  for (const lf of files) {
    const dict = JSON.parse(fs.readFileSync(path.join(localesDir, lf), 'utf8'));
    assert.equal(typeof dict['sidecar.restoreAsarScheduledBanner'], 'string', `${lf} 缺少 sidecar.restoreAsarScheduledBanner`);
    assert.equal(typeof dict['sidecar.restoreAsarNoBackup'], 'string', `${lf} 缺少 sidecar.restoreAsarNoBackup`);
  }

  // Windows 下必须走脱离 Electron Job Object 的 WMI Win32_Process.Create 拉起，否则宿主退出会连坐杀掉恢复子进程
  const npiSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'native-plugin-installer.js'), 'utf8');
  assert.ok(npiSrc.includes('Win32_Process') && npiSrc.includes('spawnDeferredWin32Detached'), 'Windows 退出后恢复子进程必须通过 Win32_Process 脱离宿主 Job Object');
});
