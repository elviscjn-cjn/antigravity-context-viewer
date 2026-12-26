'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { getStateDir, getAppDataDir, isIsolatedTestPath, builtinAsar, collectUnpackedPaths, loadAsarEngine, getRawFs, computeAsarTargetKey, normalizeTargetPathForCompare } = require('./asar-engine');
const { discoverAntigravityCdp, createCdpClient } = require('./local-api');
const { inspectMacAsarIntegrity, resignMacAppBundleIfNeeded, logMacBundleResignResult } = require('./macos-binary-utils');
const { acquireFileLock, cleanupStaleBundleLockFile } = require('./modules-config');
const {
  TAGS,
  computeFileSha256Cached,
  invalidateFileSha256Cache,
  cleanupStaleTempFiles,
  pruneSnapshotsDir,
  validateSyntax,
  cleanUtilsSource,
  cleanPreloadSource,
  cleanLanguageServerSource,
  diagnoseCleanStructure,
  verifyCleanStructure
} = require('./modular-installer');

const asar = loadAsarEngine();
const defaultRawFs = getRawFs();

function canUseSharedHashCache(rawFsObj) {
  return !rawFsObj || rawFsObj === defaultRawFs || rawFsObj === fs;
}

const sha = (file, rawFs = defaultRawFs) => {
  const effectiveFs = rawFs || defaultRawFs;
  if (canUseSharedHashCache(effectiveFs)) {
    return computeFileSha256Cached(file, { rawFs: effectiveFs });
  }
  return crypto.createHash('sha256').update(effectiveFs.readFileSync(file)).digest('hex');
};

const shaUncached = (file, rawFs = defaultRawFs) => {
  const effectiveFs = rawFs || defaultRawFs;
  return computeFileSha256Cached(file, {
    rawFs: effectiveFs,
    bypassCache: true,
    useCache: canUseSharedHashCache(effectiveFs)
  });
};

function rollbackFileFromSnapshot(snapshotPath, targetFile, rawFs = defaultRawFs, stamp = String(Date.now())) {
  if (!snapshotPath || !rawFs.existsSync(snapshotPath)) return false;
  const rollbackTmp = path.join(path.dirname(targetFile), `${path.basename(targetFile)}.ag-restore-rollback-${stamp}.tmp`);
  try {
    rawFs.copyFileSync(snapshotPath, rollbackTmp);
    if (typeof rawFs.renameSync === 'function') {
      try {
        rawFs.renameSync(rollbackTmp, targetFile);
      } catch (renameErr) {
        if (renameErr && renameErr.code === 'EXDEV') {
          rawFs.copyFileSync(rollbackTmp, targetFile);
        } else {
          throw renameErr;
        }
      }
    } else {
      rawFs.copyFileSync(rollbackTmp, targetFile);
    }
    invalidateFileSha256Cache(targetFile);
    clearAsarCache(targetFile);
    return true;
  } finally {
    try {
      if (rawFs.existsSync(rollbackTmp)) rawFs.unlinkSync(rollbackTmp);
    } catch {}
  }
}

function sleepSyncMs(ms) {
  if (!(ms > 0)) return;
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {}
}

function renameAsarWithTransientRetrySync(srcPath, destPath, rawFs = defaultRawFs) {
  const delays = (process.platform === 'win32' && canUseSharedHashCache(rawFs))
    ? [25, 50, 80, 120, 160, 220, 280, 350]
    : [];
  for (let attempt = 0; ; attempt++) {
    try {
      rawFs.renameSync(srcPath, destPath);
      return;
    } catch (err) {
      const transient = err && (err.code === 'EBUSY' || err.code === 'EPERM' || err.code === 'EACCES');
      if (!transient || attempt >= delays.length) {
        throw err;
      }
      sleepSyncMs(delays[attempt]);
    }
  }
}

function createRestoreError(message, extra = {}) {
  const err = new Error(message);
  Object.assign(err, extra);
  return err;
}

function atomicReplaceAsarFromVerifiedBackup(backupPath, targetFile, expectedSha, rawFs = getRawFs(), options = {}) {
  if (!backupPath || !rawFs.existsSync(backupPath)) {
    throw createRestoreError('未找到可用的官方原版备份文件，已保护当前文件未做改动。', { restoreCode: 'backup_missing' });
  }
  const actualBackupSha = options.verifyBackupUncached === true
    ? shaUncached(backupPath, rawFs)
    : sha(backupPath, rawFs);
  if (!expectedSha || actualBackupSha !== expectedSha) {
    throw createRestoreError('原版备份文件 SHA256 校验不通过，已中止还原并保留原文件未改动。', { restoreCode: 'backup_checksum_mismatch' });
  }
  const targetDir = path.dirname(targetFile);
  const targetBase = path.basename(targetFile);
  cleanupStaleTempFiles(targetDir, {
    prefixes: [`${targetBase}.ag-restore-`, `${targetBase}.ag-restore-rollback-`, `${targetBase}.ag-restore-inplace-`],
    suffix: '.tmp',
    maxAgeMs: options.staleTmpMaxAgeMs,
    nowMs: options.nowMs,
    rawFs
  });

  const stamp = Date.now() + '-' + Math.random().toString(36).slice(2, 8);
  const tmpFile = path.join(targetDir, `${targetBase}.ag-restore-${stamp}.tmp`);
  try {
    rawFs.copyFileSync(backupPath, tmpFile);
    if (shaUncached(tmpFile, rawFs) !== expectedSha) {
      throw createRestoreError('临时还原文件 SHA256 校验失败，已中止覆盖并保留原文件。', { restoreCode: 'backup_checksum_mismatch' });
    }
    try {
      renameAsarWithTransientRetrySync(tmpFile, targetFile, rawFs);
      invalidateFileSha256Cache(targetFile);
      clearAsarCache(targetFile);
    } catch (err) {
      if (err && (err.code === 'EBUSY' || err.code === 'EPERM' || err.code === 'EACCES')) {
        throw createRestoreError(
          `无法还原目标文件 (${targetFile})：文件正被运行中的 Antigravity 锁定。请先完全退出 Antigravity 客户端后再运行！`,
          { code: err.code, asarLocked: true, restoreCode: 'file_in_use', backupPath, expectedSha256: expectedSha }
        );
      }
      throw err;
    }
    if (shaUncached(targetFile, rawFs) !== expectedSha) {
      let rolledBack = false;
      invalidateFileSha256Cache(targetFile);
      if (options.rollbackSnapshotPath && rawFs.existsSync(options.rollbackSnapshotPath)) {
        try {
          rolledBack = rollbackFileFromSnapshot(options.rollbackSnapshotPath, targetFile, rawFs, stamp);
        } catch {
          rolledBack = false;
        }
      }
      throw createRestoreError('Restored file checksum mismatch', {
        restoreCode: 'restore_checksum_mismatch',
        rolledBack
      });
    }
    return expectedSha;
  } finally {
    try {
      if (rawFs.existsSync(tmpFile)) rawFs.unlinkSync(tmpFile);
    } catch {}
  }
}

function clearAsarCache(archivePath) {
  try {
    if (asar && typeof asar.uncacheAll === 'function') asar.uncacheAll();
    if (asar && typeof asar.uncache === 'function' && archivePath) asar.uncache(archivePath);
  } catch {}
}

function writeFileAtomic(filePath, content, encoding) {
  const resolvedPath = path.resolve(String(filePath));
  const dir = path.dirname(resolvedPath);
  const base = path.basename(resolvedPath);
  fs.mkdirSync(dir, { recursive: true });
  const suffix = `${process.pid}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  const tmpPath = path.join(dir, `${base}.${suffix}.tmp`);
  let fd = null;
  let committed = false;
  try {
    const buf = Buffer.isBuffer(content) ? content : Buffer.from(String(content), encoding || 'utf8');
    fd = fs.openSync(tmpPath, 'w');
    let written = 0;
    while (written < buf.length) {
      const n = fs.writeSync(fd, buf, written, buf.length - written);
      if (!Number.isFinite(n) || n <= 0) {
        throw new Error(`Short write while updating ${resolvedPath}`);
      }
      written += n;
    }
    try { fs.fsyncSync(fd); } catch {}
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmpPath, resolvedPath);
    committed = true;
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch {}
    }
    if (!committed) {
      try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
    }
  }
}

function extractAllAsar(archivePath, destDir, options = {}) {
  clearAsarCache(archivePath);
  const opts = options && typeof options === 'object' ? options : {};
  if (opts.fallbackAsarPath || opts.allowMissingUnpacked !== undefined || opts._rawFs) {
    builtinAsar.extractAll(archivePath, destDir, opts);
    return;
  }
  try {
    asar.extractAll(archivePath, destDir);
  } catch {
    builtinAsar.extractAll(archivePath, destDir, opts);
  }
}

function extractAsarFile(archivePath, relPath, options = {}) {
  clearAsarCache(archivePath);
  const opts = options && typeof options === 'object' ? options : {};
  if (opts.fallbackAsarPath || opts.allowMissingUnpacked !== undefined || opts._rawFs) {
    return builtinAsar.extractFile(archivePath, relPath, opts);
  }
  try {
    return builtinAsar.extractFile(archivePath, relPath, opts);
  } catch {
    return asar.extractFile(archivePath, relPath);
  }
}

async function tryHotDispose(options = {}) {
  try {
    const appData = getAppDataDir(options);

    if ((process.env.AG_METER_TEST_MODE === '1' || process.env.NODE_ENV === 'test') && !options.port && !options.appDataDir && !(Array.isArray(options.targetPages) && options.targetPages.length > 0)) {
      if (!isIsolatedTestPath(appData)) return false;
    }

    let targets;
    if (Array.isArray(options.targetPages) && options.targetPages.length > 0) {
      targets = options.targetPages;
    } else {
      const cdp = await discoverAntigravityCdp(options);
      targets = Array.isArray(cdp.pages) ? cdp.pages : [];
    }
    const stateRoot = getStateDir(options);
    const idStoreFile = path.join(stateRoot, '.new-doc-script-ids.json');
    let persistedIdMap = {};
    try {
      if (fs.existsSync(idStoreFile)) {
        const parsed = JSON.parse(fs.readFileSync(idStoreFile, 'utf8'));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) persistedIdMap = parsed;
      }
    } catch { }
    let idMapDirty = false;
    const createCdpClientFn = typeof options._createCdpClient === 'function' ? options._createCdpClient : createCdpClient;
    for (const target of targets) {
      let cdpClient = null;
      try {
        cdpClient = await createCdpClientFn(target.webSocketDebuggerUrl, { timeoutMs: 3000 });
        try {
          const idRes = await cdpClient.evaluate('Array.isArray(window.__agMeterNewDocScriptIds) ? window.__agMeterNewDocScriptIds : []', { timeoutMs: 1500 });
          const pageIds = Array.isArray(idRes?.result?.value) ? idRes.result.value : [];
          const targetKey = String(target?.id || target?.webSocketDebuggerUrl || 'default');
          const storedIds = Array.isArray(persistedIdMap[targetKey]) ? persistedIdMap[targetKey] : [];
          const ids = Array.from(new Set([...pageIds, ...storedIds].map(v => String(v || '')).filter(Boolean)));
          if (ids.length > 0 && typeof cdpClient.call === 'function') {
            await cdpClient.call('Page.enable', {}, 1500).catch(() => {});
            for (const id of ids) {
              await cdpClient.call('Page.removeScriptToEvaluateOnNewDocument', { identifier: id }, 1500).catch(() => {});
            }
          }
          if (Object.prototype.hasOwnProperty.call(persistedIdMap, targetKey)) {
            delete persistedIdMap[targetKey];
            idMapDirty = true;
          }
        } catch { }
        await cdpClient.evaluate(`(() => {
          try { window.__AGContextMeter?.dispose?.(); } catch {}
          try {
            if (window.__JETSKI_LS_CLIENT_DECORATOR__ && window.__JETSKI_LS_CLIENT_DECORATOR__.__agMeterOrigDecorator !== undefined) {
              window.__JETSKI_LS_CLIENT_DECORATOR__ = window.__JETSKI_LS_CLIENT_DECORATOR__.__agMeterOrigDecorator;
            }
          } catch {}
          try { delete window.__agMeterClientDecoratorBootstrapped; } catch {}
          try { delete window.__agMeterNewDocScriptIds; } catch {}
          try { delete window.__AGContextMeterLive; } catch {}
          try { delete window.__AGContextMeterHostTransport; } catch {}
          try { delete window.__agMeterCdpBridgeId; } catch {}
        })()`, { timeoutMs: 3000 });
        await new Promise(r => setTimeout(r, 100));
      } catch {} finally {
        if (cdpClient) { try { cdpClient.close(); } catch {} }
      }
    }
    if (idMapDirty) {
      try {
        if (Object.keys(persistedIdMap).length === 0) {
          if (fs.existsSync(idStoreFile)) fs.unlinkSync(idStoreFile);
        } else {
          writeFileAtomic(idStoreFile, JSON.stringify(persistedIdMap, null, 2), 'utf8');
        }
      } catch { }
    }
    return targets.length > 0;
  } catch {
    return false;
  }
}

const PLUGIN_MANAGED_MARKER_FILE = '.managed-by-context-meter';

function normalizePluginDirCompare(dirPath, platform = process.platform) {
  const resolved = path.resolve(String(dirPath || ''));
  return platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function unregisterAntigravityPlugin(options = {}) {
  const defaultSourceRoot = (!fs.existsSync(path.join(__dirname, 'cli.js')) && fs.existsSync(path.join(__dirname, '..', 'cli.js')))
    ? path.resolve(__dirname, '..')
    : __dirname;
  const platform = options.platform || process.platform;
  const sourceDir = path.resolve(String(options.sourceDir || defaultSourceRoot));
  const homeDir = options.homeDir || os.homedir();
  const explicitDir = options.pluginDir || process.env.AG_METER_PLUGIN_DIR;
  const candidates = explicitDir
    ? [path.resolve(String(explicitDir))]
    : [
      path.join(homeDir, '.gemini', 'config', 'plugins', 'context-viewer'),
      path.join(homeDir, '.gemini', 'config', 'plugins', 'context-meter')
    ];

  const removedDirs = [];
  let lastProtected = null;
  for (const pluginDir of candidates) {
    if (!fs.existsSync(pluginDir)) continue;
    if (normalizePluginDirCompare(sourceDir, platform) === normalizePluginDirCompare(pluginDir, platform)) {
      lastProtected = { unregistered: false, protected: true, reason: 'same_dir_protected', pluginDir };
      continue;
    }
    if (fs.existsSync(path.join(pluginDir, '.git')) || fs.existsSync(path.join(pluginDir, 'package.json'))) {
      lastProtected = { unregistered: false, protected: true, reason: 'repo_protected', pluginDir };
      continue;
    }
    const markerPath = path.join(pluginDir, PLUGIN_MANAGED_MARKER_FILE);
    if (!fs.existsSync(markerPath)) {
      lastProtected = { unregistered: false, protected: true, reason: 'unmanaged_protected', pluginDir };
      continue;
    }
    fs.rmSync(pluginDir, { recursive: true, force: true });
    removedDirs.push(pluginDir);
  }
  if (removedDirs.length > 0) {
    return { unregistered: true, removed: true, pluginDir: removedDirs[0], removedDirs };
  }
  if (lastProtected) return lastProtected;
  return { unregistered: false, skipped: true, reason: 'not_found', pluginDir: candidates[0] };
}

function readProcessArgvFlagValue(flagName, argv = process.argv) {
  let found = null;
  for (let i = 0; i < argv.length; i++) {
    const token = String(argv[i] ?? '');
    if (token === flagName) {
      if (i + 1 < argv.length && !String(argv[i + 1] ?? '').startsWith('-')) {
        found = argv[i + 1];
        i++;
      }
    } else if (token.startsWith(flagName + '=')) {
      const val = token.slice(flagName.length + 1);
      if (val && !val.startsWith('-')) found = val;
    }
  }
  return found;
}

async function restore(options) {
  const opts = (options !== undefined && options !== null && typeof options === 'object') ? options : {};
  options = opts;
  const allowProcessArgv = opts.allowProcessArgv === true || opts.readProcessArgv === true;
  const argvList = Array.isArray(opts.argv) ? opts.argv : process.argv;
  const runPluginUnregistration = () => {
    if (opts.skipPluginUnregistration === true) {
      return { unregistered: false, skipped: true, reason: 'skipped_by_option' };
    }
    try {
      const defaultSourceRoot = (!fs.existsSync(path.join(__dirname, 'cli.js')) && fs.existsSync(path.join(__dirname, '..', 'cli.js')))
        ? path.resolve(__dirname, '..')
        : __dirname;
      return unregisterAntigravityPlugin({
        sourceDir: defaultSourceRoot,
        pluginDir: opts.pluginDir,
        homeDir: opts.homeDir,
        platform: opts._platform || opts.platform
      });
    } catch (err) {
      return { unregistered: false, error: err?.message || String(err) };
    }
  };
  const customPath = opts.path || (allowProcessArgv ? readProcessArgvFlagValue('--path', argvList) : null);
  const previous = Boolean(opts.previous || (allowProcessArgv && argvList.includes('--previous')));
  const force = Boolean(opts.force || (allowProcessArgv && argvList.includes('--force')));
  const inPlaceExplicit = Boolean(opts.inPlace || (allowProcessArgv && argvList.includes('--in-place')));

  const rawFs = options._rawFs || getRawFs();
  const requireVerifiedBackup = options.requireVerifiedBackup === true;
  const effectiveStateDir = options.stateDir ? path.resolve(String(options.stateDir)) : getStateDir();
  const stateManifest = path.join(effectiveStateDir, 'installation.json');
  const localManifest = path.join(__dirname, 'installation.json');
  const hasManifest = fs.existsSync(stateManifest) || fs.existsSync(localManifest);
  const manifestPath = fs.existsSync(stateManifest) ? stateManifest : localManifest;
  if (!hasManifest && (!customPath || previous || force)) {
    if (requireVerifiedBackup) {
      throw createRestoreError('未找到安装清单与官方原版备份记录，已保护原文件未做改动。', { restoreCode: 'backup_missing' });
    }
    throw new Error('installation.json not found; nothing to restore.');
  }

  const info = hasManifest
    ? JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
    : { installed: path.resolve(customPath) };
  const targetFile = customPath ? path.resolve(customPath) : (info.installed ? path.resolve(info.installed) : null);
  if (!targetFile || !rawFs.existsSync(targetFile)) {
    throw new Error(`Target file not found: ${targetFile || info.installed}`);
  }

  const targetKey = computeAsarTargetKey(targetFile);
  const targetCmp = normalizeTargetPathForCompare(targetFile);
  const isTopTarget = Boolean(info.installed && normalizeTargetPathForCompare(info.installed) === targetCmp);
  const scopedTarget = (
    info.targets &&
    typeof info.targets === 'object' &&
    info.targets[targetKey] &&
    typeof info.targets[targetKey] === 'object' &&
    (!info.targets[targetKey].installed || normalizeTargetPathForCompare(info.targets[targetKey].installed) === targetCmp)
  ) ? info.targets[targetKey] : null;
  const isSameTarget = Boolean(isTopTarget || scopedTarget);
  if (hasManifest && customPath && !isSameTarget && !inPlaceExplicit) {
    throw new Error(`指定的卸载目标 (${targetFile}) 与安装记录中的目标 (${info.installed}) 不一致，拒绝跨目标还原。`);
  }
  const targetMeta = scopedTarget
    ? { ...info, ...scopedTarget, backupsByVersion: scopedTarget.backupsByVersion || info.backupsByVersion || {} }
    : info;
  const markManifestUninstalled = (extra = {}, { throwOnError = false } = {}) => {
    if (!hasManifest) return;
    try {
      const nowIso = new Date().toISOString();
      if (isTopTarget || !customPath) {
        info.restoredAt = nowIso;
        info.uninstalled = true;
        Object.assign(info, extra);
      }
      if (info.targets && typeof info.targets === 'object' && info.targets[targetKey]) {
        info.targets[targetKey] = {
          ...info.targets[targetKey],
          restoredAt: nowIso,
          uninstalled: true,
          updatedAt: nowIso,
          ...extra
        };
      }
      writeFileAtomic(manifestPath, JSON.stringify(info, null, 2), 'utf8');
    } catch (err) {
      if (throwOnError) throw err;
    }
  };

  const fileLock = acquireFileLock(targetFile, 6000, { stateDir: effectiveStateDir });

  try {
    const currentInstalledSha = sha(targetFile, rawFs);

    let targetHostVer = null;
    let currentUtilsRaw = null;
    let currentPreloadRaw = null;
    let targetParseError = null;
    let targetValid = false;
    try {
      clearAsarCache(targetFile);
      const pkgRaw = JSON.parse(extractAsarFile(targetFile, 'package.json').toString('utf8'));
      targetHostVer = pkgRaw && typeof pkgRaw.version === 'string' ? pkgRaw.version : null;
      currentUtilsRaw = extractAsarFile(targetFile, 'dist/utils.js').toString('utf8');
      try {
        currentPreloadRaw = extractAsarFile(targetFile, 'dist/preload.js').toString('utf8');
      } catch {
        currentPreloadRaw = '';
      }
      targetValid = Boolean(currentUtilsRaw && currentUtilsRaw.trim());
    } catch (e) {
      targetParseError = e?.message || '无效的 ASAR 结构或缺少 dist/utils.js';
      targetValid = false;
    }

    const hasMeterTraces = Boolean(
      targetValid && currentUtilsRaw && (
        currentUtilsRaw.includes('installContextMeter') ||
        currentUtilsRaw.includes(TAGS.METER_UTILS_START) ||
        currentUtilsRaw.includes(TAGS.PROXY_START)
      )
    );

    const backupCandidates = [];
    if (previous) {
      backupCandidates.push({ path: targetMeta.previousInstalledBackup, expected: targetMeta.previousInstalledSha256 });
    } else {
      if (targetMeta.backupsByVersion && targetHostVer && targetMeta.backupsByVersion[targetHostVer]) {
        const verBkp = targetMeta.backupsByVersion[targetHostVer];
        backupCandidates.push({ path: verBkp.backup, expected: verBkp.sha256 || verBkp.originalSha256 });
      }
      if (targetMeta.backup) {
        backupCandidates.push({ path: targetMeta.backup, expected: targetMeta.originalSha256 });
      }
      if (targetMeta.previousInstalledBackup) {
        backupCandidates.push({ path: targetMeta.previousInstalledBackup, expected: targetMeta.previousInstalledSha256 });
      }
    }

    let anyBackupFileExists = false;
    let validBackup = null;
    let validExpectedSha = null;
    let backupHostVer = null;
    let backupParseError = null;
    for (const c of backupCandidates) {
      if (c.path && rawFs.existsSync(c.path)) {
        anyBackupFileExists = true;
        if (c.expected && sha(c.path, rawFs) === c.expected) {
          let version;
          try {
            version = JSON.parse(extractAsarFile(c.path, 'package.json').toString('utf8')).version;
          } catch (error) {
            backupParseError = error;
            continue;
          }
          const matchesTarget = version && version === targetHostVer;
          if (!validBackup || matchesTarget) {
            validBackup = c.path;
            validExpectedSha = c.expected;
            backupHostVer = version;
          }
          if (matchesTarget) break;
        }
      }
    }

    if (!validBackup && backupParseError && (previous || requireVerifiedBackup || !hasMeterTraces)) {
      throw createRestoreError(`解析备份 ASAR 版本失败: ${backupParseError.message}`, { restoreCode: 'backup_checksum_mismatch' });
    }
    const versionMatches = Boolean(!backupHostVer || !targetHostVer || backupHostVer === targetHostVer);

    if (requireVerifiedBackup) {
      if (!validBackup) {
        if (anyBackupFileExists) {
          throw createRestoreError('原版备份文件 SHA256 校验不通过，已中止还原并保留原文件未改动。', { restoreCode: 'backup_checksum_mismatch' });
        }
        throw createRestoreError('未找到可用的官方原版备份文件，已保护当前文件未做改动。', { restoreCode: 'backup_missing' });
      }
      if (!versionMatches) {
        throw createRestoreError(
          `备份宿主版本 (v${backupHostVer}) 与当前 Antigravity 版本 (v${targetHostVer}) 不一致，已中止覆盖以保护原文件。`,
          { restoreCode: 'backup_version_mismatch', backupHostVer, targetHostVer }
        );
      }
    }

    if (previous) {
      if (!validBackup) {
        throw new Error('Backup checksum mismatch; refusing restore');
      }
      if (!versionMatches) {
        throw new Error(`目标文件 (${targetFile}) 校验失败：备份宿主版本 (v${backupHostVer}) 与当前目标宿主版本 (v${targetHostVer}) 不匹配，文件内容已被宿主升级、第三方补丁或其他操作改变，拒绝覆盖还原以保护宿主文件。`);
      }
    }

    const macIntegrity = inspectMacAsarIntegrity(targetFile, {
      _platform: options._platform,
      _existsSync: options._existsSync,
      _readFileSync: options._readFileSync,
      _execFileSync: options._execFileSync
    });
    const effectivePlatform = options._platform || process.platform;
    const allowMacOverride = Boolean(opts.allowIntegrityOverride || (allowProcessArgv && argvList.includes('--force-mac-asar')));
    const finalizeMacBundleResign = () => {
      cleanupStaleBundleLockFile(targetFile);
      const macResign = resignMacAppBundleIfNeeded(targetFile, macIntegrity, {
        _platform: options._platform,
        _existsSync: options._existsSync,
        _execFileSync: options._execFileSync,
        skipMacResign: options.skipMacResign,
        codesignBin: options.codesignBin
      });
      if (macResign.attempted) {
        logMacBundleResignResult(macResign, { silent: options.silent });
      }
      return macResign;
    };
    const removeStaleResHelper = () => {
      try {
        const resHelper = path.join(path.dirname(targetFile), 'bin', 'cli-window-helper.exe');
        if (fs.existsSync(resHelper)) fs.unlinkSync(resHelper);
      } catch {}
    };
    const hotDisposeOptions = {
      stateDir: effectiveStateDir,
      ...(opts.homeDir ? { homeDir: opts.homeDir } : {}),
      ...(opts.pluginDir ? { pluginDir: opts.pluginDir } : {}),
      ...(opts.appDataDir ? { appDataDir: opts.appDataDir } : {}),
      ...(opts.port !== undefined ? { port: opts.port } : {}),
      ...(opts.hotDisposeOptions && typeof opts.hotDisposeOptions === 'object' ? opts.hotDisposeOptions : {})
    };
    const runHotDispose = () => (
      typeof opts._tryHotDispose === 'function'
        ? opts._tryHotDispose(hotDisposeOptions)
        : tryHotDispose(hotDisposeOptions)
    );

    if (validBackup && versionMatches && currentInstalledSha === validExpectedSha) {
      if (!(macIntegrity.isMacAppBundle && effectivePlatform === 'darwin' && (macIntegrity.patchRisk === 'blocked_integrity' || macIntegrity.patchRisk === 'blocked_signature'))) {
        removeStaleResHelper();
      }
      await runHotDispose();
      markManifestUninstalled({ inPlaceCleaned: false });
      const pluginUnregistration = runPluginUnregistration();
      return { restored: targetFile, fromBackup: validBackup, alreadyRestored: true, restoredSha256: validExpectedSha, pluginUnregistration };
    }

    const allowDirectBackupRestore = Boolean(
      !inPlaceExplicit &&
      validBackup &&
      versionMatches &&
      !force &&
      (currentInstalledSha === targetMeta.patchedSha256 || (requireVerifiedBackup && hasMeterTraces))
    );
    if (allowDirectBackupRestore) {
      const prevManifestRaw = hasManifest && fs.existsSync(manifestPath) ? fs.readFileSync(manifestPath) : null;
      markManifestUninstalled({ inPlaceCleaned: false, restoring: true });
      try {
        atomicReplaceAsarFromVerifiedBackup(validBackup, targetFile, validExpectedSha, rawFs);
      } catch (err) {
        if (prevManifestRaw) {
          try { writeFileAtomic(manifestPath, prevManifestRaw); } catch {}
        }
        if (err && err.asarLocked) {
          err.manifestPath = hasManifest ? manifestPath : null;
          err.targetKey = targetKey;
          err.isTopTarget = isTopTarget;
        }
        throw err;
      }
      removeStaleResHelper();
      const macResign = finalizeMacBundleResign();
      await runHotDispose();
      markManifestUninstalled({ inPlaceCleaned: false, restoring: false, ...(macResign.attempted ? { macResign } : {}) });
      const pluginUnregistration = runPluginUnregistration();
      return { restored: targetFile, fromBackup: validBackup, restoredSha256: validExpectedSha, pluginUnregistration, ...(macResign.attempted ? { macResign } : {}) };
    }

    if (!validBackup && anyBackupFileExists && !inPlaceExplicit) {
      throw new Error('Backup checksum mismatch; refusing restore（检测到备份文件已损坏或哈希不符，若确认需安全剥离当前插件挂载且保留宿主改动，请追加 --in-place 执行原位卸载）');
    }

    const canTryInPlace = Boolean(
      !previous &&
      !force &&
      (inPlaceExplicit || !validBackup || !versionMatches || (validBackup && versionMatches && currentInstalledSha !== targetMeta.patchedSha256))
    );

    if (canTryInPlace) {
      if (
        macIntegrity.isMacAppBundle &&
        (effectivePlatform === 'darwin' || options.enforceMacIntegrityCheck === true) &&
        (macIntegrity.patchRisk === 'blocked_integrity' || macIntegrity.patchRisk === 'blocked_signature') &&
        !allowMacOverride
      ) {
        throw new Error(
          `[macOS 完整性保护] ${macIntegrity.reason}。\n` +
          '原位重打包 app.asar 会产生未封签摘要并导致客户端启动崩溃，已中止写入。\n' +
          '恢复建议：重新安装对应的官方 Antigravity.app 以恢复代码签名后，改用免改盘 `node cli.js watch`。'
        );
      }
      if (!targetValid) {
        throw new Error(`无法卸载目标文件 (${targetFile})：不支持或损坏的文件结构 (${targetParseError || '缺少 dist/utils.js'})，已完整保留原文件现场。`);
      }
      if (!hasMeterTraces) {
        if (validBackup && !versionMatches) {
          throw new Error(
            `目标文件 (${targetFile}) 校验失败：备份宿主版本 (v${backupHostVer}) 与当前目标宿主版本 (v${targetHostVer}) 不匹配，文件内容已被宿主升级、第三方补丁或其他操作改变，拒绝覆盖还原以保护宿主文件。`
          );
        }
        if (validBackup && currentInstalledSha !== targetMeta.patchedSha256 && targetMeta.originalSha256 && currentInstalledSha !== targetMeta.originalSha256) {
          throw new Error(
            `目标文件 (${targetFile}) 校验失败：文件内容已被宿主升级、第三方补丁或其他操作改变，拒绝覆盖还原以保护宿主文件。若需强制还原旧备份，请显式传入 --force 参数。`
          );
        }
        if (!anyBackupFileExists && !validBackup) {
          throw new Error(`无法卸载目标文件 (${targetFile})：原版备份缺失且目标未检测到本插件挂载痕迹，无法安全还原，已保留原文件。`);
        }
        if (currentInstalledSha === targetMeta.originalSha256) {
          await runHotDispose();
          markManifestUninstalled({ inPlaceCleaned: false });
          const pluginUnregistration = runPluginUnregistration();
          return { restored: targetFile, fromBackup: null, alreadyClean: true, pluginUnregistration };
        }
      } else {
        const potentialCleanUtils = cleanUtilsSource(currentUtilsRaw);
        const potentialCleanPreload = currentPreloadRaw ? cleanPreloadSource(currentPreloadRaw) : '';
        const utilsDiag = diagnoseCleanStructure(potentialCleanUtils);
        const utilsSyntaxOk = validateSyntax(potentialCleanUtils, 'clean-restore-utils.js');
        const preloadSyntaxOk = !potentialCleanPreload || validateSyntax(potentialCleanPreload, 'clean-restore-preload.js');

        if (!utilsDiag.ok || !utilsSyntaxOk || !preloadSyntaxOk) {
          throw new Error(`无法对目标文件 (${targetFile}) 执行原位卸载：剥离插件后的宿主核心结构 (${utilsDiag.stage}) 或语法校验未通过，已完整保留原文件现场。`);
        }

        const stamp = Date.now() + '-' + Math.random().toString(36).slice(2, 8);
        const staging = path.join(os.tmpdir(), `ag-restore-staging-${stamp}`);
        const packed = path.join(os.tmpdir(), `ag-restore-packed-${stamp}.asar`);
        try {
          fs.mkdirSync(staging, { recursive: true });
          clearAsarCache(targetFile);
          extractAllAsar(targetFile, staging, {
            fallbackAsarPath: options.fallbackAsarPath || targetFile,
            ...(options.allowMissingUnpacked === true ? { allowMissingUnpacked: true } : {}),
            ...(options._rawFs ? { _rawFs: rawFs } : {})
          });

          fs.writeFileSync(path.join(staging, 'dist', 'utils.js'), potentialCleanUtils, 'utf8');
          if (currentPreloadRaw && fs.existsSync(path.join(staging, 'dist', 'preload.js'))) {
            fs.writeFileSync(path.join(staging, 'dist', 'preload.js'), potentialCleanPreload, 'utf8');
          }
          const stagingLsPath = path.join(staging, 'dist', 'languageServer.js');
          if (fs.existsSync(stagingLsPath)) {
            try {
              const rawLs = fs.readFileSync(stagingLsPath, 'utf8');
              const cleanedLs = cleanLanguageServerSource(rawLs);
              if (cleanedLs !== rawLs && validateSyntax(cleanedLs, 'clean-restore-languageServer.js')) {
                fs.writeFileSync(stagingLsPath, cleanedLs, 'utf8');
              }
            } catch { }
          }

          const additions = [
            'asar-engine.js',
            'modules-config.js',
            'launch-proxy-probe.js',
            'modular-installer.js',
            'host-recovery.js',
            'host-guard.js',
            'autostart.js',
            'install.js',
            'restore.js',
            'live-i18n.js',
            'meter-main.js',
            'meter-core.js',
            'meter-renderer.js',
            'meter-collector.js',
            'meter-storage.js',
            'meter-proxy.js',
            'cloudcode-proxy.js',
            'custom-generation.js',
            'model-pricing.js',
            'provider-catalog.js',
            'custom-models.js',
            'model-icons.js',
            'role-picker.js',
            'swarm-native-bridge.js',
            'meter-cli-launcher.js',
            'meter-cli-monitor.js',
            'meter-cli-adapter.js',
            'meter-cli-companion.js',
            'meter-cli-ui.js',
            'meter-context-unlock.js',
            'meter-enhance.js',
            'meter-rehydrate.js',
            'native-bin.js',
            'meter-autoguard.js',
            'meter-accounts.js',
            'meter-webhook.js',
            'meter-mcp.js',
            'meter-config-sync.js',
            'meter-task-quota.js',
            'meter-quota-ledger.js',
            'meter-next-prompt.js',
            'meter-quota-autostart.js',
            'meter-step-translator.js',
            'meter-github-http.js',
            'meter-star-badge.js',
            'meter-community-submit.js',
            'meter-metrics-spec.js',
            'meter-session-batch.js',
            'meter-session-bookmarks.js',
            'meter-sidebar-decorations.js',
            'meter-session-storage-stats.js',
            'meter-session-search-index.js',
            'meter-session-export.js',
            'meter-ledger-export.js',
            'meter-file-reveal.js',
            'meter-workspace-fs.js',
            'meter-media-preview.js',
            'macos-binary-utils.js',
            'wsl-bridge-utils.js',
            'local-api.js',
            'attachment_scan.py',
            'meter-manifest.json'
          ];
          const distRoot = path.resolve(staging, 'dist');
          const protectedHostAssetsDir = path.resolve(distRoot, 'assets');
          const normalizeCompare = (p) => {
            const resolved = path.resolve(p);
            return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
          };
          const cmpDistRoot = normalizeCompare(distRoot);
          const cmpProtectedAssets = normalizeCompare(protectedHostAssetsDir);
          const isInsideDistRoot = (candidatePath) => normalizeCompare(candidatePath).startsWith(cmpDistRoot + path.sep);
          const isProtectedHostAssetsPath = (candidatePath) => {
            const cmpCand = normalizeCompare(candidatePath);
            return cmpCand === cmpProtectedAssets || cmpCand.startsWith(cmpProtectedAssets + path.sep);
          };
          const removableFiles = new Set(additions.map(f => path.join(distRoot, f)));
          const manifestAddedList = Array.isArray(targetMeta.added)
            ? targetMeta.added
            : (Array.isArray(info.added) ? info.added : []);
          for (const relEntry of manifestAddedList) {
            if (typeof relEntry !== 'string' || !relEntry.trim()) continue;
            const normRel = relEntry.replace(/\\/g, '/').replace(/^\/+/, '');
            if (!normRel.startsWith('dist/')) continue;
            const candidate = path.resolve(staging, normRel);
            if (isInsideDistRoot(candidate) && !isProtectedHostAssetsPath(candidate)) {
              removableFiles.add(candidate);
            }
          }
          for (const p of removableFiles) {
            if (isProtectedHostAssetsPath(p)) continue;
            try { if (fs.existsSync(p)) fs.unlinkSync(p); } catch {}
          }
          for (const ownedDir of ['context-meter', 'i18n', 'rehydrate', 'autoguard']) {
            try { fs.rmSync(path.join(distRoot, ownedDir), { recursive: true, force: true }); } catch {}
          }

          const snapshotDir = path.join(effectiveStateDir, 'backups', 'snapshots');
          fs.mkdirSync(snapshotDir, { recursive: true });
          const snapshotFile = path.join(snapshotDir, `app-${targetHostVer || 'unknown'}-prerestore-${stamp}-${currentInstalledSha.slice(0, 8)}.asar`);
          rawFs.copyFileSync(targetFile, snapshotFile);

          const unpackedPaths = collectUnpackedPaths(asar, targetFile);
          if (unpackedPaths.size > 0) {
            await builtinAsar.createPackageWithOptions(staging, packed, { unpackedPaths });
          } else {
            await builtinAsar.createPackageWithOptions(staging, packed, {});
          }

          const targetDir = path.dirname(targetFile);
          const targetBase = path.basename(targetFile);
          cleanupStaleTempFiles(targetDir, {
            prefixes: [`${targetBase}.ag-restore-`, `${targetBase}.ag-restore-rollback-`, `${targetBase}.ag-restore-inplace-`],
            suffix: '.tmp',
            rawFs
          });
          const packedSha = shaUncached(packed, rawFs);
          const tempReplacement = path.join(targetDir, `${targetBase}.ag-restore-inplace-${stamp}.tmp`);
          rawFs.copyFileSync(packed, tempReplacement);
          if (shaUncached(tempReplacement, rawFs) !== packedSha) {
            try { if (rawFs.existsSync(tempReplacement)) rawFs.unlinkSync(tempReplacement); } catch {}
            throw createRestoreError('原位卸载临时文件 SHA256 校验失败，已中止覆盖并保留原文件。', { restoreCode: 'inplace_tmp_checksum_mismatch' });
          }

          let restoreCommitted = false;
          const prevInPlaceManifestRaw = hasManifest && fs.existsSync(manifestPath) ? fs.readFileSync(manifestPath) : null;
          markManifestUninstalled({ inPlaceCleaned: true, restoring: true });
          try {
            try {
              if (typeof rawFs.renameSync === 'function') {
                try {
                  renameAsarWithTransientRetrySync(tempReplacement, targetFile, rawFs);
                } catch (renameErr) {
                  if (renameErr && renameErr.code === 'EXDEV') {
                    rawFs.copyFileSync(tempReplacement, targetFile);
                  } else {
                    throw renameErr;
                  }
                }
              } else {
                rawFs.copyFileSync(tempReplacement, targetFile);
              }
              invalidateFileSha256Cache(targetFile);
              clearAsarCache(targetFile);
            } catch (err) {
              if (err && (err.code === 'EBUSY' || err.code === 'EPERM' || err.code === 'EACCES')) {
                throw createRestoreError(`无法还原目标文件 (${targetFile})：文件正被运行中的 Antigravity 锁定。请先完全退出 Antigravity 客户端后再运行！`, { code: err.code, asarLocked: true, restoreCode: 'file_in_use' });
              }
              throw err;
            } finally {
              try { if (rawFs.existsSync(tempReplacement)) rawFs.unlinkSync(tempReplacement); } catch {}
            }

            if (shaUncached(targetFile, rawFs) !== packedSha) {
              throw createRestoreError('原位卸载写回后 SHA256 校验失败，中止并回滚。', { restoreCode: 'restore_checksum_mismatch' });
            }

            const postRestoreUtils = extractAsarFile(targetFile, 'dist/utils.js').toString('utf8');
            if (postRestoreUtils.includes('installContextMeter') || !verifyCleanStructure(postRestoreUtils)) {
              throw new Error('原位解构写回后校验失败：文件结构不合规或仍残留插件标记，中止并回滚。');
            }

            console.log('已原位移除插件挂载，并保留宿主原有修改与构建内容。');
            removeStaleResHelper();
            const macResign = finalizeMacBundleResign();
            const hotDisposed = await runHotDispose();
            markManifestUninstalled({ inPlaceCleaned: true, ...(macResign.attempted ? { macResign } : {}) }, { throwOnError: true });
            restoreCommitted = true;
            try {
              pruneSnapshotsDir(snapshotDir, { maxKeep: options.maxSnapshots, keepPath: snapshotFile, rawFs });
            } catch { }
            const pluginUnregistration = runPluginUnregistration();
            return { restored: targetFile, inPlaceCleaned: true, hotDisposed, pluginUnregistration, ...(macResign.attempted ? { macResign } : {}) };
          } catch (err) {
            if (!restoreCommitted && rawFs.existsSync(snapshotFile)) {
              try {
                if (prevInPlaceManifestRaw) {
                  try { writeFileAtomic(manifestPath, prevInPlaceManifestRaw); } catch {}
                }
                if (!err?.asarLocked) {
                  rollbackFileFromSnapshot(snapshotFile, targetFile, rawFs, stamp);
                  console.error(`原位卸载过程异常中断，已自动从改写前快照还原目标文件: ${targetFile}`);
                }
              } catch (rollbackErr) {
                console.error(`卸载快照回滚失败: ${rollbackErr.message}`);
              }
            }
            throw err;
          }
        } finally {
          try { fs.rmSync(staging, { recursive: true, force: true }); } catch {}
          try { rawFs.rmSync(packed, { force: true }); } catch {}
          try { fs.rmSync(packed + '.unpacked', { recursive: true, force: true }); } catch {}
        }
      }
    }

    if (!validBackup) {
      throw new Error('Backup checksum mismatch; refusing restore');
    }
    if (!force && !versionMatches) {
      throw new Error(`目标文件 (${targetFile}) 校验失败：备份宿主版本 (v${backupHostVer}) 与当前目标宿主版本 (v${targetHostVer}) 不匹配，文件内容已被宿主升级、第三方补丁或其他操作改变，拒绝覆盖还原以保护宿主文件。`);
    }
    if (!force && !hasMeterTraces) {
      throw new Error(
        `目标文件 (${targetFile}) 校验失败：文件内容已被宿主升级、第三方补丁或其他操作改变（当前哈希: ${currentInstalledSha.slice(0, 12)}...，预期补丁哈希: ${targetMeta.patchedSha256 ? targetMeta.patchedSha256.slice(0, 12) : 'null'}...），且无法证明原位解构安全，拒绝覆盖还原以保护宿主文件。\n` +
        `若确认需要强制以原版备份覆盖还原，请使用 --force 参数执行卸载。`
      );
    }

    atomicReplaceAsarFromVerifiedBackup(validBackup, targetFile, validExpectedSha, rawFs);

    const macResign = finalizeMacBundleResign();
    const hotDisposed = await runHotDispose();
    markManifestUninstalled({ inPlaceCleaned: false, ...(macResign.attempted ? { macResign } : {}) });
    const pluginUnregistration = runPluginUnregistration();
    return { restored: targetFile, fromBackup: validBackup, restoredSha256: validExpectedSha, inPlaceCleaned: false, hotDisposed, pluginUnregistration, ...(macResign.attempted ? { macResign } : {}) };
  } finally {
    fileLock.release();
  }
}

if (require.main === module) {
  restore({ allowProcessArgv: true })
    .then(() => console.log('Restored the exact pre-meter archive. Fully restart Antigravity for the change to take effect.'))
    .catch(error => {
      console.error(error.message);
      process.exitCode = 1;
    });
}

module.exports = { restore, tryHotDispose, unregisterAntigravityPlugin, atomicReplaceAsarFromVerifiedBackup, writeFileAtomic, readProcessArgvFlagValue };
