'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
  loadAsarEngine,
  builtinAsar,
  getRawFs,
  getStateDir,
  isIsolatedTestPath,
  resolveAsarTarget,
  computeAsarTargetKey,
  computeLegacyCaseSensitiveAsarTargetKey,
  resolveExistingBaseBackupPath,
  normalizeTargetPathForCompare,
  getAsarWriteEpoch
} = require('./asar-engine');
const { inspectMacAsarIntegrity } = require('./macos-binary-utils');
const { cleanUtilsSource, verifyCleanStructure, diagnoseCleanStructure, TAGS } = require('./modular-installer');
const {
  PROJECT_VERSION,
  loadModulesConfig,
  inspectDiskModules,
  invalidateDiskModulesCache,
  acquireFileLock
} = require('./modules-config');
const { compareVersions } = require('./meter-core');
const { safeWriteJsonSync } = require('./meter-storage');

const asar = loadAsarEngine();

const FILE_DIGEST_CACHE_MAX = 16;
const HOST_RECOVERY_CACHE_MAX = 32;
const DEFAULT_STALE_TEMP_MAX_AGE_MS = 10 * 60 * 1000;
const fileDigestCache = new Map();
const hostRecoveryMetaCache = new Map();
const externalAsarSeenStamps = new Map();
const fileDigestCacheStats = {
  hits: 0,
  misses: 0,
  computations: 0,
  metadataReuses: 0,
  evictions: 0,
  invalidations: 0
};
const hostRecoveryCacheStats = {
  hits: 0,
  misses: 0,
  bypasses: 0,
  invalidations: 0,
  evictions: 0
};

function cloneRecoveryMetaValue(val) {
  if (val === null || val === undefined || typeof val !== 'object') return val;
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(val);
    } catch {}
  }
  return JSON.parse(JSON.stringify(val));
}

function readRecoveryStatStamp(resolvedPath, rawFs = getRawFs(), includeWriteEpoch = false) {
  if (!resolvedPath || typeof rawFs?.statSync !== 'function') return null;
  try {
    const st = rawFs.statSync(resolvedPath);
    if (!st || !Number.isFinite(Number(st.size))) return null;
    return {
      size: Number(st.size),
      mtimeMs: Number(st.mtimeMs) || 0,
      ino: Number.isFinite(st.ino) ? st.ino : 0,
      ctimeMs: Number.isFinite(st.ctimeMs) ? st.ctimeMs : 0,
      writeEpoch: includeWriteEpoch ? getAsarWriteEpoch(resolvedPath) : 0,
      isDirectory: typeof st.isDirectory === 'function' ? st.isDirectory() : false
    };
  } catch {
    return null;
  }
}

function storeHostRecoveryMetaEntry(cacheKey, stamp, payload) {
  if (!cacheKey || !stamp) return;
  if (hostRecoveryMetaCache.has(cacheKey)) {
    hostRecoveryMetaCache.delete(cacheKey);
  } else if (hostRecoveryMetaCache.size >= HOST_RECOVERY_CACHE_MAX) {
    const oldest = hostRecoveryMetaCache.keys().next().value;
    if (oldest !== undefined) {
      hostRecoveryMetaCache.delete(oldest);
      hostRecoveryCacheStats.evictions += 1;
    }
  }
  hostRecoveryMetaCache.set(cacheKey, {
    size: stamp.size,
    mtimeMs: stamp.mtimeMs,
    ino: stamp.ino,
    ctimeMs: stamp.ctimeMs,
    writeEpoch: stamp.writeEpoch,
    payload
  });
}

function lookupHostRecoveryMetaEntry(cacheKey, stamp, bypassCache = false) {
  if (!cacheKey || !stamp) {
    hostRecoveryCacheStats.misses += 1;
    return { hit: false, invalidated: false, entry: null };
  }
  if (bypassCache === true) {
    hostRecoveryCacheStats.bypasses += 1;
    return { hit: false, invalidated: false, bypassed: true, entry: null };
  }
  const cached = hostRecoveryMetaCache.get(cacheKey);
  if (!cached) {
    hostRecoveryCacheStats.misses += 1;
    return { hit: false, invalidated: false, entry: null };
  }
  if (
    cached.size === stamp.size
    && cached.mtimeMs === stamp.mtimeMs
    && cached.ino === stamp.ino
    && cached.ctimeMs === stamp.ctimeMs
    && cached.writeEpoch === stamp.writeEpoch
  ) {
    hostRecoveryMetaCache.delete(cacheKey);
    hostRecoveryMetaCache.set(cacheKey, cached);
    hostRecoveryCacheStats.hits += 1;
    return { hit: true, invalidated: false, entry: cached };
  }
  hostRecoveryMetaCache.delete(cacheKey);
  hostRecoveryCacheStats.invalidations += 1;
  hostRecoveryCacheStats.misses += 1;
  return { hit: false, invalidated: true, entry: null };
}

function invalidateHostRecoveryCache(filePath = null) {
  if (filePath && typeof filePath === 'string') {
    const norm = normalizeTargetPathForCompare(path.resolve(filePath));
    let removed = 0;
    for (const prefix of ['asar:', 'json:', 'pkg:']) {
      if (hostRecoveryMetaCache.delete(`${prefix}${norm}`)) {
        removed += 1;
      }
    }
    if (removed > 0) {
      hostRecoveryCacheStats.invalidations += removed;
      return true;
    }
    return false;
  }
  const count = hostRecoveryMetaCache.size;
  if (count > 0) {
    hostRecoveryMetaCache.clear();
    hostRecoveryCacheStats.invalidations += count;
  }
  return count > 0;
}

function getHostRecoveryCacheStats() {
  return {
    size: hostRecoveryMetaCache.size,
    maxEntries: HOST_RECOVERY_CACHE_MAX,
    hits: hostRecoveryCacheStats.hits,
    misses: hostRecoveryCacheStats.misses,
    bypasses: hostRecoveryCacheStats.bypasses,
    invalidations: hostRecoveryCacheStats.invalidations,
    evictions: hostRecoveryCacheStats.evictions
  };
}

function clearHostRecoveryCacheForTest() {
  hostRecoveryMetaCache.clear();
  externalAsarSeenStamps.clear();
  invalidateDiskModulesCache();
  hostRecoveryCacheStats.hits = 0;
  hostRecoveryCacheStats.misses = 0;
  hostRecoveryCacheStats.bypasses = 0;
  hostRecoveryCacheStats.invalidations = 0;
  hostRecoveryCacheStats.evictions = 0;
  return getHostRecoveryCacheStats();
}

function readJsonMetadataCached(jsonPath, options = {}) {
  if (!jsonPath || typeof jsonPath !== 'string') return null;
  const jsonFs = options.rawFs || fs;
  const resolved = path.resolve(jsonPath);
  if (typeof jsonFs.existsSync === 'function' && !jsonFs.existsSync(resolved)) {
    return null;
  }
  const norm = normalizeTargetPathForCompare(resolved);
  const cacheKey = `json:${norm}`;
  const stamp = readRecoveryStatStamp(resolved, jsonFs, false);
  const lookup = lookupHostRecoveryMetaEntry(cacheKey, stamp, options.bypassCache === true);
  if (lookup.hit && lookup.entry) {
    return cloneRecoveryMetaValue(lookup.entry.payload);
  }
  try {
    const parsed = JSON.parse(jsonFs.readFileSync(resolved, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return null;
    if (stamp) {
      storeHostRecoveryMetaEntry(cacheKey, stamp, cloneRecoveryMetaValue(parsed));
    }
    return parsed;
  } catch {
    return null;
  }
}

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function isHexSha256(value) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value.trim());
}

function invalidateFileDigestCache(filePath = null) {
  if (filePath && typeof filePath === 'string') {
    const key = normalizeTargetPathForCompare(filePath);
    if (key && fileDigestCache.delete(key)) {
      fileDigestCacheStats.invalidations += 1;
      return true;
    }
    return false;
  }
  const count = fileDigestCache.size;
  if (count > 0) {
    fileDigestCache.clear();
    fileDigestCacheStats.invalidations += count;
  }
  return count > 0;
}

function getFileDigestCacheStats() {
  return {
    size: fileDigestCache.size,
    maxEntries: FILE_DIGEST_CACHE_MAX,
    hits: fileDigestCacheStats.hits,
    misses: fileDigestCacheStats.misses,
    computations: fileDigestCacheStats.computations,
    metadataReuses: fileDigestCacheStats.metadataReuses,
    evictions: fileDigestCacheStats.evictions,
    invalidations: fileDigestCacheStats.invalidations
  };
}

function resetFileDigestCacheStats(options = {}) {
  if (options.keepEntries !== true) {
    fileDigestCache.clear();
  }
  fileDigestCacheStats.hits = 0;
  fileDigestCacheStats.misses = 0;
  fileDigestCacheStats.computations = 0;
  fileDigestCacheStats.metadataReuses = 0;
  fileDigestCacheStats.evictions = 0;
  fileDigestCacheStats.invalidations = 0;
  return getFileDigestCacheStats();
}

function storeFileDigestEntry(cacheKey, entry) {
  if (!cacheKey) return;
  if (fileDigestCache.has(cacheKey)) {
    fileDigestCache.delete(cacheKey);
  } else if (fileDigestCache.size >= FILE_DIGEST_CACHE_MAX) {
    const oldest = fileDigestCache.keys().next().value;
    if (oldest !== undefined) {
      fileDigestCache.delete(oldest);
      fileDigestCacheStats.evictions += 1;
    }
  }
  fileDigestCache.set(cacheKey, entry);
}

function sha256File(filePath, rawFs = getRawFs(), options = {}) {
  if (!filePath || typeof filePath !== 'string' || typeof rawFs?.statSync !== 'function') {
    fileDigestCacheStats.misses += 1;
    fileDigestCacheStats.computations += 1;
    return sha256Buffer(rawFs.readFileSync(filePath));
  }
  const resolvedPath = path.resolve(filePath);
  const cacheKey = normalizeTargetPathForCompare(resolvedPath);
  let st = null;
  try {
    st = rawFs.statSync(resolvedPath);
  } catch {
    st = null;
  }
  if (!st || !Number.isFinite(Number(st.size))) {
    fileDigestCacheStats.misses += 1;
    fileDigestCacheStats.computations += 1;
    return sha256Buffer(rawFs.readFileSync(resolvedPath));
  }

  const size = Number(st.size);
  const mtimeMs = Number(st.mtimeMs) || 0;
  const ino = Number.isFinite(st.ino) ? st.ino : 0;
  const ctimeMs = Number.isFinite(st.ctimeMs) ? st.ctimeMs : 0;
  const writeEpoch = getAsarWriteEpoch(resolvedPath);

  if (options.bypassCache !== true) {
    const cached = fileDigestCache.get(cacheKey);
    if (cached) {
      if (
        cached.size === size
        && cached.mtimeMs === mtimeMs
        && cached.ino === ino
        && cached.ctimeMs === ctimeMs
        && cached.writeEpoch === writeEpoch
      ) {
        fileDigestCache.delete(cacheKey);
        fileDigestCache.set(cacheKey, cached);
        fileDigestCacheStats.hits += 1;
        return cached.sha256;
      }
      fileDigestCache.delete(cacheKey);
      fileDigestCacheStats.invalidations += 1;
    }

    const meta = options.verifiedMeta;
    if (
      meta
      && typeof meta === 'object'
      && isHexSha256(meta.sha256)
      && Number(meta.size) === size
      && Number.isFinite(Number(meta.mtimeMs))
      && Number(meta.mtimeMs) === mtimeMs
      && (meta.writeEpoch === undefined || Number(meta.writeEpoch) === writeEpoch)
    ) {
      const reusedSha = meta.sha256.trim().toLowerCase();
      storeFileDigestEntry(cacheKey, {
        sha256: reusedSha,
        size,
        mtimeMs,
        ino,
        ctimeMs,
        writeEpoch
      });
      fileDigestCacheStats.hits += 1;
      fileDigestCacheStats.metadataReuses += 1;
      return reusedSha;
    }
  }

  fileDigestCacheStats.misses += 1;
  fileDigestCacheStats.computations += 1;
  const sha256 = sha256Buffer(rawFs.readFileSync(resolvedPath));
  storeFileDigestEntry(cacheKey, {
    sha256,
    size,
    mtimeMs,
    ino,
    ctimeMs,
    writeEpoch
  });
  return sha256;
}

function clearAsarCaches(archivePath, rawFs = getRawFs()) {
  if (!asar || asar === builtinAsar) return;
  try {
    if (archivePath) {
      const key = normalizeTargetPathForCompare(archivePath);
      const st = rawFs.statSync(path.resolve(archivePath));
      const stamp = `${st.size}:${Number(st.mtimeMs) || 0}:${Number.isFinite(st.ino) ? st.ino : 0}:${getAsarWriteEpoch(archivePath)}`;
      if (externalAsarSeenStamps.get(key) === stamp) {
        return;
      }
      externalAsarSeenStamps.delete(key);
      if (externalAsarSeenStamps.size >= 16) {
        const oldest = externalAsarSeenStamps.keys().next().value;
        if (oldest !== undefined) externalAsarSeenStamps.delete(oldest);
      }
      externalAsarSeenStamps.set(key, stamp);
    }
    if (typeof asar.uncache === 'function' && archivePath) {
      asar.uncache(archivePath);
    } else if (typeof asar.uncacheAll === 'function') {
      asar.uncacheAll();
    }
  } catch {}
}

function extractArchiveFile(archivePath, relPath, rawFs = getRawFs()) {
  if (rawFs && rawFs !== getRawFs()) {
    return builtinAsar.extractFile(archivePath, relPath, { _rawFs: rawFs });
  }
  clearAsarCaches(archivePath, rawFs);
  try {
    if (asar === builtinAsar) {
      return builtinAsar.extractFile(archivePath, relPath, { _rawFs: rawFs });
    }
    return asar.extractFile(archivePath, relPath);
  } catch {
    return builtinAsar.extractFile(archivePath, relPath, { _rawFs: rawFs });
  }
}

function collectProtectedBackupPathsFromManifest(stateDir, options = {}) {
  const protectedSet = new Set();
  const addPath = (p) => {
    if (typeof p === 'string' && p.trim()) {
      protectedSet.add(normalizeTargetPathForCompare(p.trim()));
    }
  };
  const addBackupMap = (mapObj) => {
    if (!mapObj || typeof mapObj !== 'object') return;
    for (const item of Object.values(mapObj)) {
      if (item && typeof item === 'object' && item.backup) {
        addPath(item.backup);
      }
    }
  };
  if (!stateDir) return protectedSet;
  const manifestPath = path.join(stateDir, 'installation.json');
  const m = readJsonMetadataCached(manifestPath, {
    rawFs: options.rawFs || fs,
    bypassCache: options.bypassCache === true
  });
  if (m && typeof m === 'object') {
    addPath(m.backup);
    addPath(m.installed);
    addBackupMap(m.backupsByVersion);
    if (m.targets && typeof m.targets === 'object') {
      for (const t of Object.values(m.targets)) {
        if (!t || typeof t !== 'object') continue;
        addPath(t.backup);
        addPath(t.installed);
        addBackupMap(t.backupsByVersion);
      }
    }
  }
  return protectedSet;
}

function isStaleTempCandidateName(fileName, inTargetResourcesDir = false) {
  const name = String(fileName || '');
  if (!name || !/\.(?:tmp|partial)$/i.test(name)) return false;
  if (inTargetResourcesDir) {
    return /^(?:app\.asar\.|\.ag-(?:restore|patch|asar)|.*asar.*\.(?:tmp|partial)$)/i.test(name);
  }
  return true;
}

function cleanupStaleRecoveryTempFiles(options = {}) {
  const rawFs = options._rawFs || getRawFs();
  const stateDir = options.stateDir ? path.resolve(String(options.stateDir)) : null;
  const asarPath = options.asarPath ? path.resolve(String(options.asarPath)) : null;
  const maxAgeMs = Number.isFinite(Number(options.maxAgeMs))
    ? Math.max(0, Number(options.maxAgeMs))
    : DEFAULT_STALE_TEMP_MAX_AGE_MS;
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const protectedPaths = collectProtectedBackupPathsFromManifest(stateDir);
  if (asarPath) {
    protectedPaths.add(normalizeTargetPathForCompare(asarPath));
  }

  const scanDirs = [];
  const seenDirs = new Set();
  const pushDir = (dirPath, inTargetResourcesDir = false) => {
    if (!dirPath || typeof dirPath !== 'string') return;
    const norm = normalizeTargetPathForCompare(dirPath);
    if (!norm || seenDirs.has(norm)) return;
    seenDirs.add(norm);
    scanDirs.push({ dirPath: path.resolve(dirPath), inTargetResourcesDir });
  };

  if (stateDir) {
    pushDir(stateDir, false);
    pushDir(path.join(stateDir, 'backups'), false);
    pushDir(path.join(stateDir, 'runtime'), false);
    const targetsDir = path.join(stateDir, 'targets');
    pushDir(targetsDir, false);
    try {
      if (rawFs.existsSync(targetsDir)) {
        for (const sub of rawFs.readdirSync(targetsDir)) {
          const subFull = path.join(targetsDir, String(sub));
          try {
            if (rawFs.statSync(subFull).isDirectory()) pushDir(subFull, false);
          } catch {}
        }
      }
    } catch {}
  }

  if (asarPath && options.includeTargetDir !== false) {
    pushDir(path.dirname(asarPath), true);
  }

  const removed = [];
  const skippedActive = [];
  for (const { dirPath, inTargetResourcesDir } of scanDirs) {
    let entries = [];
    try {
      if (!rawFs.existsSync(dirPath)) continue;
      entries = rawFs.readdirSync(dirPath);
    } catch {
      continue;
    }
    for (const rawName of entries) {
      const name = String(rawName || '');
      if (!isStaleTempCandidateName(name, inTargetResourcesDir)) continue;
      const fullPath = path.join(dirPath, name);
      const normFull = normalizeTargetPathForCompare(fullPath);
      if (protectedPaths.has(normFull)) continue;
      let st = null;
      try {
        st = typeof rawFs.lstatSync === 'function' ? rawFs.lstatSync(fullPath) : rawFs.statSync(fullPath);
      } catch {
        continue;
      }
      if (!st || typeof st.isFile !== 'function' || !st.isFile()) continue;
      const ageMs = nowMs - (Number(st.mtimeMs) || 0);
      if (ageMs < maxAgeMs) {
        skippedActive.push(fullPath);
        continue;
      }
      if (maxAgeMs > 0 && name.includes(`.${process.pid}.`)) {
        skippedActive.push(fullPath);
        continue;
      }
      try {
        rawFs.unlinkSync(fullPath);
        invalidateFileDigestCache(fullPath);
        invalidateHostRecoveryCache(fullPath);
        removed.push(fullPath);
      } catch {}
    }
  }

  return {
    ok: true,
    removed,
    skippedActive,
    protectedCount: protectedPaths.size
  };
}

function atomicCopyFileSync(srcPath, destPath, rawFs = getRawFs()) {
  const destDir = path.dirname(destPath);
  fs.mkdirSync(destDir, { recursive: true });
  const tmpPath = `${destPath}.${process.pid}.${Date.now()}.partial`;
  try {
    rawFs.copyFileSync(srcPath, tmpPath);
    const srcSize = rawFs.statSync(srcPath).size;
    const tmpSize = rawFs.statSync(tmpPath).size;
    if (srcSize !== tmpSize) {
      throw new Error(`Incomplete backup copy: expected ${srcSize} bytes, got ${tmpSize}`);
    }
    rawFs.renameSync(tmpPath, destPath);
    invalidateFileDigestCache(destPath);
    invalidateHostRecoveryCache(destPath);
  } catch (err) {
    try {
      if (rawFs.existsSync(tmpPath)) rawFs.unlinkSync(tmpPath);
    } catch {}
    throw err;
  }
}

function readFreshManifestSnapshot(manifestPath, jsonFs = fs) {
  try {
    if (!jsonFs.existsSync(manifestPath)) return null;
    const parsed = JSON.parse(jsonFs.readFileSync(manifestPath, 'utf8'));
    return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : null;
  } catch {
    return null;
  }
}

function mergeTargetManifestFields(existingTarget, patchTarget) {
  const base = (existingTarget && typeof existingTarget === 'object' && !Array.isArray(existingTarget))
    ? { ...existingTarget }
    : {};
  const incoming = (patchTarget && typeof patchTarget === 'object' && !Array.isArray(patchTarget))
    ? patchTarget
    : {};
  const mergedBackups = {
    ...((base.backupsByVersion && typeof base.backupsByVersion === 'object') ? base.backupsByVersion : {}),
    ...((incoming.backupsByVersion && typeof incoming.backupsByVersion === 'object') ? incoming.backupsByVersion : {})
  };
  const merged = { ...base, ...incoming };
  if (Object.keys(mergedBackups).length > 0 || base.backupsByVersion || incoming.backupsByVersion) {
    merged.backupsByVersion = mergedBackups;
  }
  return merged;
}

function updateInstallationManifestLocked(manifestPath, buildUpdatedManifest, options = {}) {
  const resolvedManifestPath = path.resolve(String(manifestPath));
  const jsonFs = options.jsonFs || fs;
  const lockTimeoutMs = Number.isFinite(Number(options.manifestLockTimeoutMs))
    ? Math.max(0, Number(options.manifestLockTimeoutMs))
    : 5000;
  fs.mkdirSync(path.dirname(resolvedManifestPath), { recursive: true });
  const lock = acquireFileLock(resolvedManifestPath, lockTimeoutMs, {
    emptyGraceMs: 1500,
    maxStaleMs: 30000
  });
  try {
    const latest = readFreshManifestSnapshot(resolvedManifestPath, jsonFs);
    const updated = buildUpdatedManifest(latest);
    if (!updated || typeof updated !== 'object') {
      return latest;
    }
    const writeRes = safeWriteJsonSync(resolvedManifestPath, updated, jsonFs !== fs ? { fs: jsonFs } : {});
    if (!writeRes || writeRes.ok !== true) {
      throw new Error(writeRes?.error || '写入 installation.json 失败');
    }
    invalidateHostRecoveryCache(resolvedManifestPath);
    return updated;
  } finally {
    lock.release();
  }
}

function findVerifiedBackupDigestHint(manifest, hostVersion, targetKey, candidateBackupPath) {
  if (!manifest || typeof manifest !== 'object' || !hostVersion || !candidateBackupPath) return null;
  const candidateCmp = normalizeTargetPathForCompare(candidateBackupPath);
  const scopedEntry = (targetKey && manifest.targets && manifest.targets[targetKey]?.backupsByVersion)
    ? manifest.targets[targetKey].backupsByVersion[hostVersion]
    : null;
  const topEntry = manifest.backupsByVersion ? manifest.backupsByVersion[hostVersion] : null;
  for (const entry of [scopedEntry, topEntry]) {
    if (
      entry
      && typeof entry === 'object'
      && entry.backup
      && normalizeTargetPathForCompare(entry.backup) === candidateCmp
      && isHexSha256(entry.sha256)
      && Number.isFinite(Number(entry.size))
      && Number.isFinite(Number(entry.mtimeMs))
    ) {
      return {
        sha256: entry.sha256,
        size: Number(entry.size),
        mtimeMs: Number(entry.mtimeMs)
      };
    }
  }
  return null;
}

function findVerifiedTargetAsarDigestHint(stateDir, targetKey, asarPath, manifest, options = {}) {
  if (!asarPath) return null;
  const targetCmp = normalizeTargetPathForCompare(asarPath);
  if (stateDir && targetKey) {
    try {
      const safeKey = String(targetKey).replace(/[^a-zA-Z0-9_-]/g, '_') || 'default';
      const guardStatePath = path.join(stateDir, 'targets', safeKey, 'guard-state.json');
      const gs = readJsonMetadataCached(guardStatePath, {
        rawFs: options.jsonFs || fs,
        bypassCache: options.bypassCache === true
      });
      if (
        gs
        && (gs.status === 'healthy' || gs.status === 'host_closed_by_user')
        && gs.targetPath
        && normalizeTargetPathForCompare(gs.targetPath) === targetCmp
        && isHexSha256(gs.asarSha256)
        && Number.isFinite(Number(gs.asarSize))
        && Number.isFinite(Number(gs.asarMtimeMs))
      ) {
        return {
          sha256: gs.asarSha256,
          size: Number(gs.asarSize),
          mtimeMs: Number(gs.asarMtimeMs)
        };
      }
    } catch {}
  }
  if (manifest && typeof manifest === 'object') {
    for (const mapObj of [manifest.backupsByVersion]) {
      if (!mapObj || typeof mapObj !== 'object') continue;
      for (const item of Object.values(mapObj)) {
        if (
          item
          && item.backup
          && normalizeTargetPathForCompare(item.backup) === targetCmp
          && isHexSha256(item.sha256)
          && Number.isFinite(Number(item.size))
          && Number.isFinite(Number(item.mtimeMs))
        ) {
          return {
            sha256: item.sha256,
            size: Number(item.size),
            mtimeMs: Number(item.mtimeMs)
          };
        }
      }
    }
  }
  return null;
}

function resolveRecoveryTarget(options = {}) {
  const stateDir = options.stateDir ? path.resolve(String(options.stateDir)) : getStateDir();
  const explicitAsar = options.asarPath || options.path || null;
  const resolved = resolveAsarTarget(explicitAsar, {
    stateDir,
    platform: options._platform || options.platform || process.platform,
    homeDir: options.homeDir,
    localAppData: options.localAppData,
    programFiles: options.programFiles,
    extraCandidates: options.extraCandidates,
    useRecordedManifest: options.useRecordedManifest !== false,
    useElectronSelf: options.useElectronSelf !== false,
    env: options.env
  });
  const asarPath = resolved.ok && resolved.asarPath
    ? resolved.asarPath
    : (explicitAsar ? path.resolve(String(explicitAsar)) : null);
  return {
    stateDir,
    asarPath,
    targetSource: resolved.source || 'not_found',
    targetKey: asarPath ? computeAsarTargetKey(asarPath) : resolved.targetKey,
    recordedTargetMissing: Boolean(resolved.recordedTargetMissing),
    recordedTargetPath: resolved.recordedTargetPath || null,
    findError: resolved.error || null
  };
}

function loadManifestForTarget(stateDir, asarPath, options = {}) {
  const manifestPath = path.join(stateDir, 'installation.json');
  const legacyPath = path.join(__dirname, 'installation.json');
  const resolvedAsar = asarPath ? path.resolve(asarPath) : null;
  const targetCmp = resolvedAsar ? normalizeTargetPathForCompare(resolvedAsar) : null;
  const targetKey = resolvedAsar ? computeAsarTargetKey(resolvedAsar) : null;
  const legacyTargetKey = resolvedAsar ? computeLegacyCaseSensitiveAsarTargetKey(resolvedAsar) : null;
  const jsonFs = options.jsonFs || fs;
  for (const candidate of [manifestPath, legacyPath]) {
    if (!jsonFs.existsSync(candidate)) continue;
    const parsed = readJsonMetadataCached(candidate, {
      rawFs: jsonFs,
      bypassCache: options.bypassCache === true
    });
    if (!parsed || typeof parsed !== 'object') continue;
    if (parsed.targets && typeof parsed.targets === 'object') {
      const matchedScoped = (targetKey && parsed.targets[targetKey])
        || (legacyTargetKey && legacyTargetKey !== targetKey && parsed.targets[legacyTargetKey])
        || null;
      if (matchedScoped) {
        if (!targetCmp || !matchedScoped.installed || normalizeTargetPathForCompare(matchedScoped.installed) === targetCmp) {
          return { manifestPath: candidate, manifest: { ...parsed, ...matchedScoped, backupsByVersion: matchedScoped.backupsByVersion || parsed.backupsByVersion || {} }, scopedTarget: true };
        }
      }
    }
    const matchTarget = !targetCmp || !parsed.installed || normalizeTargetPathForCompare(parsed.installed) === targetCmp;
    if (matchTarget) {
      return { manifestPath: candidate, manifest: parsed, scopedTarget: false };
    }
  }
  return { manifestPath, manifest: null, scopedTarget: false };
}

function isManifestExplicitlyUninstalled(manifest) {
  if (!manifest || typeof manifest !== 'object') return false;
  if (manifest.uninstalled === true) return true;
  const restoredTs = manifest.restoredAt ? Date.parse(manifest.restoredAt) : NaN;
  const installedTs = manifest.installedAt ? Date.parse(manifest.installedAt) : NaN;
  if (Number.isFinite(restoredTs) && (!Number.isFinite(installedTs) || restoredTs >= installedTs)) {
    return true;
  }
  return false;
}

function checkHasPriorInstallHistory(stateDir, manifestInfo, disk, targetKey = null, legacyTargetKey = null) {
  if (disk && (disk.meter || disk.chinese || disk.proxy)) return true;
  if (manifestInfo && manifestInfo.manifest) {
    if (isManifestExplicitlyUninstalled(manifestInfo.manifest)) return false;
    return true;
  }
  const backupDir = path.join(stateDir, 'backups');
  if (fs.existsSync(backupDir)) {
    try {
      const entries = fs.readdirSync(backupDir);
      if (targetKey) {
        if (entries.some(name => name.endsWith(`-${targetKey}-base.asar`) && name.startsWith('app-'))) {
          return true;
        }
        if (legacyTargetKey && legacyTargetKey !== targetKey && entries.some(name => name.endsWith(`-${legacyTargetKey}-base.asar`) && name.startsWith('app-'))) {
          return true;
        }
        return false;
      }
      if (entries.some(name => name.endsWith('.asar') && name.startsWith('app-'))) {
        return true;
      }
    } catch {}
  }
  return false;
}

function finalizePreflightWithMacCheck(asarPath, corePreflight, options = {}) {
  const preflight = {
    ...cloneRecoveryMetaValue(corePreflight),
    macAsarIntegrity: null
  };
  if (!preflight.ok || preflight.blocked) {
    return preflight;
  }
  const macCheck = inspectMacAsarIntegrity(asarPath, {
    _platform: options._platform,
    _existsSync: options._existsSync,
    _readFileSync: options._readFileSync,
    _execFileSync: options._execFileSync
  });
  if (macCheck.isMacAppBundle) {
    preflight.macAsarIntegrity = macCheck;
    const effectivePlatform = options._platform || process.platform;
    const enforceMac = effectivePlatform === 'darwin' || options.enforceMacIntegrityCheck === true;
    const allowOverride = Boolean(options.allowIntegrityOverride || options.forceMacAsar);
    if (enforceMac && (macCheck.patchRisk === 'blocked_integrity' || macCheck.patchRisk === 'blocked_signature') && !allowOverride) {
      preflight.ok = false;
      preflight.blocked = true;
      preflight.reason = macCheck.patchRisk === 'blocked_integrity' ? 'macos_asar_integrity_blocked' : 'macos_bundle_signature_blocked';
      preflight.guidance = `${macCheck.reason}。已阻止写入。`;
      return preflight;
    }
  }
  return preflight;
}

function probeHostArchiveCoreCached(asarPath, options = {}) {
  const rawFs = options._rawFs || options.rawFs || getRawFs();
  const bypassCache = options.bypassCache === true || options.forceRehash === true;
  const resolvedAsar = path.resolve(String(asarPath || ''));
  const normAsar = normalizeTargetPathForCompare(resolvedAsar);
  const cacheKey = `asar:${normAsar}`;
  const stamp = readRecoveryStatStamp(resolvedAsar, rawFs, true);
  const lookup = lookupHostRecoveryMetaEntry(cacheKey, stamp, bypassCache);
  if (lookup.hit && lookup.entry && lookup.entry.payload?.corePreflight) {
    return {
      hit: true,
      entry: lookup.entry,
      corePreflight: cloneRecoveryMetaValue(lookup.entry.payload.corePreflight),
      hasUtilsOnlyTrace: Boolean(lookup.entry.payload.hasUtilsOnlyTrace)
    };
  }

  invalidateDiskModulesCache(resolvedAsar);

  const corePreflight = {
    ok: true,
    blocked: false,
    reason: null,
    guidance: null,
    hostVersion: null,
    structureValid: false,
    hasPluginTraceInUtils: false,
    macAsarIntegrity: null
  };

  let utilsRaw = '';
  let preloadRaw = '';
  try {
    const pkgRaw = JSON.parse(extractArchiveFile(resolvedAsar, 'package.json', rawFs).toString('utf8'));
    corePreflight.hostVersion = pkgRaw && typeof pkgRaw.version === 'string' ? pkgRaw.version : null;
    utilsRaw = extractArchiveFile(resolvedAsar, 'dist/utils.js', rawFs).toString('utf8');
    try {
      preloadRaw = extractArchiveFile(resolvedAsar, 'dist/preload.js', rawFs).toString('utf8');
    } catch {
      preloadRaw = '';
    }
  } catch (e) {
    corePreflight.ok = false;
    corePreflight.blocked = true;
    corePreflight.reason = 'host_asar_corrupted_or_unreadable';
    corePreflight.guidance = `无法读取宿主 ASAR 核心结构 (${e?.message || '未知解析错误'})，已阻止写入，建议重新运行官方安装修复程序。`;
    return {
      hit: false,
      entry: null,
      corruptedError: e,
      corePreflight,
      hasUtilsOnlyTrace: false
    };
  }

  const hasUtilsOnlyTrace = Boolean(
    utilsRaw.includes('installContextMeter')
    || utilsRaw.includes(TAGS.METER_UTILS_START)
    || utilsRaw.includes(TAGS.PROXY_START)
  );
  const hasTrace = Boolean(hasUtilsOnlyTrace || preloadRaw.includes(TAGS.CHINESE_START));
  corePreflight.hasPluginTraceInUtils = hasTrace;

  const cleanCandidate = hasTrace ? cleanUtilsSource(utilsRaw) : utilsRaw;
  const cleanDiag = diagnoseCleanStructure(cleanCandidate);
  corePreflight.structureValid = Boolean(cleanDiag.ok);
  corePreflight.structureStage = cleanDiag.stage;
  if (!corePreflight.structureValid) {
    corePreflight.ok = false;
    corePreflight.blocked = true;
    corePreflight.reason = 'host_structure_unsupported';
    corePreflight.guidance = `宿主 dist/utils.js 入口结构不兼容当前补丁锚点 (${cleanDiag.stage}: ${cleanDiag.reason})，已写前拦截并禁止强写；请等待适配更新或改用免改盘 live/watch 模式。`;
  }

  if (stamp) {
    storeHostRecoveryMetaEntry(cacheKey, stamp, {
      corePreflight: cloneRecoveryMetaValue(corePreflight),
      hasUtilsOnlyTrace,
      diskModules: null,
      diskRendererBuildId: undefined,
      diskEmbeddedVersion: undefined
    });
  }

  return {
    hit: false,
    entry: hostRecoveryMetaCache.get(cacheKey) || null,
    corePreflight,
    hasUtilsOnlyTrace
  };
}

function readHostVersionCached(targetPath, options = {}) {
  if (!targetPath || typeof targetPath !== 'string') return null;
  const rawFs = options._rawFs || options.rawFs || getRawFs();
  const bypassCache = options.bypassCache === true;
  const resolved = path.resolve(targetPath);
  const initialStamp = readRecoveryStatStamp(resolved, rawFs, false);
  const isDirectPkg = path.basename(resolved).toLowerCase() === 'package.json';
  if (isDirectPkg || initialStamp?.isDirectory) {
    const pkgFile = isDirectPkg ? resolved : path.join(resolved, 'package.json');
    const pkgStamp = isDirectPkg ? initialStamp : readRecoveryStatStamp(pkgFile, rawFs, false);
    const cacheKey = `pkg:${normalizeTargetPathForCompare(pkgFile)}`;
    const lookup = lookupHostRecoveryMetaEntry(cacheKey, pkgStamp, bypassCache);
    if (lookup.hit && lookup.entry) {
      return lookup.entry.payload?.version ?? null;
    }
    try {
      const parsed = JSON.parse(rawFs.readFileSync(pkgFile, 'utf8'));
      const version = parsed && typeof parsed.version === 'string' ? parsed.version : null;
      if (pkgStamp) {
        storeHostRecoveryMetaEntry(cacheKey, pkgStamp, { version });
      }
      return version;
    } catch {
      return null;
    }
  }
  const probe = probeHostArchiveCoreCached(resolved, { ...options, _rawFs: rawFs, bypassCache });
  return probe.corePreflight?.hostVersion || null;
}

function runPreflightChecks(asarPath, options = {}) {
  const probe = probeHostArchiveCoreCached(asarPath, options);
  return finalizePreflightWithMacCheck(asarPath, probe.corePreflight, options);
}

function backupHostAsarByVersion(options = {}) {
  const rawFs = options._rawFs || getRawFs();
  const { stateDir, asarPath, findError } = resolveRecoveryTarget(options);
  if (!asarPath || !rawFs.existsSync(asarPath)) {
    return { ok: false, reason: 'host_missing', error: findError || '未找到宿主 app.asar', backupPath: null };
  }
  const probe = probeHostArchiveCoreCached(asarPath, {
    _rawFs: rawFs,
    bypassCache: options.bypassCache === true
  });
  if (probe.corruptedError || probe.corePreflight.reason === 'host_asar_corrupted_or_unreadable') {
    const errMsg = probe.corruptedError?.message || String(probe.corruptedError || '无法读取宿主 app.asar');
    return { ok: false, reason: 'host_asar_corrupted_or_unreadable', error: errMsg, backupPath: null };
  }
  const hostVersion = options.hostVersion || probe.corePreflight.hostVersion || 'unknown';
  if (probe.hasUtilsOnlyTrace) {
    return { ok: false, reason: 'target_already_patched', error: '当前 app.asar 已包含补丁痕迹，不覆盖纯净原版备份', backupPath: null };
  }

  const backupDir = path.join(stateDir, 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  cleanupStaleRecoveryTempFiles({
    stateDir,
    asarPath,
    _rawFs: rawFs,
    maxAgeMs: options.staleTempMaxAgeMs
  });
  const resolvedBackup = resolveExistingBaseBackupPath(backupDir, hostVersion, asarPath, rawFs);
  const targetKey = resolvedBackup.targetKey;
  const backupPath = resolvedBackup.primaryPath;
  const manifestPath = path.join(stateDir, 'installation.json');
  const existingManifest = readJsonMetadataCached(manifestPath, {
    rawFs: options._jsonFs || fs,
    bypassCache: options.bypassCache === true
  });

  const currentSha = isHexSha256(options.knownAsarSha256)
    ? options.knownAsarSha256.trim().toLowerCase()
    : sha256File(asarPath, rawFs);

  let reused = false;
  let reusedFromVerifiedMeta = false;
  if (rawFs.existsSync(resolvedBackup.backupPath)) {
    try {
      const verifiedHint = findVerifiedBackupDigestHint(existingManifest, hostVersion, targetKey, resolvedBackup.backupPath);
      const beforeMetaReuses = fileDigestCacheStats.metadataReuses;
      const existingBackupSha = sha256File(resolvedBackup.backupPath, rawFs, { verifiedMeta: verifiedHint });
      reusedFromVerifiedMeta = fileDigestCacheStats.metadataReuses > beforeMetaReuses;
      if (existingBackupSha === currentSha) {
        if (resolvedBackup.usedLegacyFallback && resolvedBackup.backupPath !== backupPath) {
          atomicCopyFileSync(resolvedBackup.backupPath, backupPath, rawFs);
        }
        reused = true;
      } else {
        atomicCopyFileSync(asarPath, backupPath, rawFs);
      }
    } catch {
      atomicCopyFileSync(asarPath, backupPath, rawFs);
    }
  } else {
    atomicCopyFileSync(asarPath, backupPath, rawFs);
  }

  let backupSize = null;
  let backupMtimeMs = null;
  try {
    const bStat = rawFs.statSync(backupPath);
    backupSize = bStat.size;
    backupMtimeMs = bStat.mtimeMs;
    storeFileDigestEntry(normalizeTargetPathForCompare(backupPath), {
      sha256: currentSha,
      size: Number(bStat.size),
      mtimeMs: Number(bStat.mtimeMs) || 0,
      ino: Number.isFinite(bStat.ino) ? bStat.ino : 0,
      ctimeMs: Number.isFinite(bStat.ctimeMs) ? bStat.ctimeMs : 0,
      writeEpoch: getAsarWriteEpoch(backupPath)
    });
  } catch {}

  try {
    updateInstallationManifestLocked(manifestPath, (latest) => {
      const manifest = (latest && typeof latest === 'object')
        ? { ...latest }
        : { installed: path.resolve(asarPath) };
      const nowIso = new Date().toISOString();
      const entry = {
        backup: backupPath,
        sha256: currentSha,
        ...(Number.isFinite(backupSize) ? { size: backupSize } : {}),
        ...(Number.isFinite(backupMtimeMs) ? { mtimeMs: backupMtimeMs } : {}),
        recordedAt: nowIso
      };
      const isSameTopTarget = !manifest.installed || normalizeTargetPathForCompare(manifest.installed) === normalizeTargetPathForCompare(asarPath);
      if (isSameTopTarget) {
        manifest.backupsByVersion = {
          ...((manifest.backupsByVersion && typeof manifest.backupsByVersion === 'object') ? manifest.backupsByVersion : {}),
          [hostVersion]: entry
        };
      }
      const targets = (manifest.targets && typeof manifest.targets === 'object') ? { ...manifest.targets } : {};
      targets[targetKey] = mergeTargetManifestFields(targets[targetKey], {
        targetKey,
        installed: path.resolve(asarPath),
        backupsByVersion: { [hostVersion]: entry },
        updatedAt: nowIso
      });
      manifest.targets = targets;
      return manifest;
    }, {
      jsonFs: options._jsonFs || fs,
      manifestLockTimeoutMs: options.manifestLockTimeoutMs
    });
  } catch {}

  return {
    ok: true,
    hostVersion,
    backupPath,
    sha256: currentSha,
    reused,
    reusedFromVerifiedMeta
  };
}

function readLiveRuntimeVersion(stateDir, options = {}) {
  const explicit = typeof options.liveRuntimeVersion === 'string' ? options.liveRuntimeVersion.trim() : '';
  if (explicit) return explicit;
  const resolvedStateDir = stateDir ? path.resolve(String(stateDir)) : getStateDir();
  const runtimeDir = path.join(resolvedStateDir, 'live-runtime');
  const jsonFs = options._jsonFs || fs;
  const candidates = [];
  for (const rel of ['.runtime-manifest.json', 'package.json']) {
    const filePath = path.join(runtimeDir, rel);
    const parsed = readJsonMetadataCached(filePath, {
      rawFs: jsonFs,
      bypassCache: options.bypassCache === true
    });
    const ver = parsed && typeof parsed.version === 'string' ? parsed.version.trim() : '';
    if (ver) candidates.push(ver);
  }
  let best = candidates[0] || null;
  for (let i = 1; i < candidates.length; i += 1) {
    if (!best || compareVersions(candidates[i], best) > 0) {
      best = candidates[i];
    }
  }
  if (!best) return PROJECT_VERSION;
  return compareVersions(best, PROJECT_VERSION) >= 0 ? best : PROJECT_VERSION;
}

function extractEmbeddedDiskPluginVersion(asarPath, rawFs = getRawFs()) {
  if (!asarPath) return null;
  try {
    const raw = extractArchiveFile(asarPath, 'dist/modules-config.js', rawFs).toString('utf8');
    const match = raw.match(/const\s+FALLBACK_PROJECT_VERSION\s*=\s*['"]([^'"]+)['"]/);
    if (match && match[1] && match[1].trim()) {
      return match[1].trim();
    }
  } catch {}
  return null;
}

function probeFileWritableUnlocked(filePath, options = {}) {
  if (typeof options._probeFileWritable === 'function') {
    const res = options._probeFileWritable(filePath);
    if (typeof res === 'boolean') {
      return { unlocked: res, locked: !res, reason: res ? null : 'host_asar_locked' };
    }
    if (res && typeof res === 'object') {
      const unlocked = Boolean(res.unlocked);
      return {
        unlocked,
        locked: res.locked !== undefined ? Boolean(res.locked) : !unlocked,
        reason: res.reason || (unlocked ? null : 'host_asar_locked'),
        ...(res.error ? { error: res.error } : {})
      };
    }
  }
  const rawFs = options._rawFs || options.rawFs || getRawFs();
  if (!filePath || typeof rawFs?.openSync !== 'function') {
    return { unlocked: false, locked: false, reason: 'probe_unavailable' };
  }
  let fd = null;
  try {
    fd = rawFs.openSync(filePath, 'r+');
    return { unlocked: true, locked: false, reason: null };
  } catch (err) {
    const locked = isFileLockError(err);
    return {
      unlocked: false,
      locked,
      reason: locked ? (err?.code || 'EBUSY') : (err?.code || 'probe_failed'),
      error: err?.message || String(err)
    };
  } finally {
    if (fd !== null) {
      try { rawFs.closeSync(fd); } catch {}
    }
  }
}

function inspectHostRecoveryState(options = {}) {
  const rawFs = options._rawFs || getRawFs();
  const bypassCache = options.bypassCache === true || options.forceRehash === true;
  const resolvedInfo = resolveRecoveryTarget(options);
  const { stateDir, asarPath, targetSource, targetKey, recordedTargetMissing, recordedTargetPath, findError } = resolvedInfo;
  if (!asarPath || !rawFs.existsSync(asarPath)) {
    return {
      ok: false,
      state: 'host_missing',
      needsRecovery: false,
      stateDir,
      asarPath: asarPath || null,
      targetSource: targetSource || 'not_found',
      targetKey: targetKey || null,
      recordedTargetMissing: Boolean(recordedTargetMissing),
      recordedTargetPath: recordedTargetPath || null,
      error: findError || '未检测到 Antigravity app.asar'
    };
  }

  const probe = probeHostArchiveCoreCached(asarPath, { ...options, _rawFs: rawFs, bypassCache });
  const cfg = loadModulesConfig({ stateDir });
  let disk = null;
  if (probe.entry && probe.entry.payload?.diskModules && !bypassCache) {
    disk = cloneRecoveryMetaValue(probe.entry.payload.diskModules);
  } else {
    disk = inspectDiskModules(asarPath, bypassCache ? { forceRefresh: true } : {});
    if (probe.entry && probe.entry.payload) {
      probe.entry.payload.diskModules = cloneRecoveryMetaValue(disk);
    }
  }
  const manifestInfo = loadManifestForTarget(stateDir, asarPath, {
    jsonFs: options._jsonFs || fs,
    bypassCache
  });
  const preflight = finalizePreflightWithMacCheck(asarPath, probe.corePreflight, options);
  const hostVersion = preflight.hostVersion || null;
  const legacyTargetKey = asarPath ? computeLegacyCaseSensitiveAsarTargetKey(asarPath) : null;
  const hasPriorHistory = checkHasPriorInstallHistory(stateDir, manifestInfo, disk, targetKey, legacyTargetKey);
  const savedModules = {
    meter: cfg.modules?.meter?.enabled !== false,
    chinese: cfg.modules?.chinese?.enabled === true,
    proxy: cfg.modules?.proxy?.enabled === true
  };
  const savedEnhanceIntent = {
    promptTier: cfg.modules?.enhance?.promptTier ?? null,
    chineseTitle: cfg.modules?.enhance?.chineseTitle ?? null
  };

  let asarSize = null;
  let asarMtimeMs = null;
  let asarSha256 = null;
  let diskRendererBuildId = null;
  let diskEmbeddedVersion = null;
  try {
    const st = rawFs.statSync(asarPath);
    asarSize = st.size;
    asarMtimeMs = st.mtimeMs;
    if (options.includeAsarSha256 !== false) {
      const verifiedHint = bypassCache
        ? null
        : findVerifiedTargetAsarDigestHint(stateDir, targetKey, asarPath, manifestInfo?.manifest, {
          jsonFs: options._jsonFs || fs,
          bypassCache
        });
      asarSha256 = sha256File(asarPath, rawFs, {
        bypassCache,
        verifiedMeta: verifiedHint
      });
    }
  } catch {}
  if (disk.meter) {
    if (probe.entry && probe.entry.payload?.diskRendererBuildId !== undefined && !bypassCache) {
      diskRendererBuildId = probe.entry.payload.diskRendererBuildId;
    } else {
      try {
        const rBuf = extractArchiveFile(asarPath, 'dist/meter-renderer.js', rawFs);
        diskRendererBuildId = sha256Buffer(rBuf).slice(0, 16);
      } catch {
        diskRendererBuildId = null;
      }
      if (probe.entry && probe.entry.payload) {
        probe.entry.payload.diskRendererBuildId = diskRendererBuildId;
      }
    }
    if (probe.entry && probe.entry.payload?.diskEmbeddedVersion !== undefined && !bypassCache) {
      diskEmbeddedVersion = probe.entry.payload.diskEmbeddedVersion;
    } else {
      diskEmbeddedVersion = extractEmbeddedDiskPluginVersion(asarPath, rawFs);
      if (probe.entry && probe.entry.payload) {
        probe.entry.payload.diskEmbeddedVersion = diskEmbeddedVersion;
      }
    }
  }

  const manifestPluginVersion = manifestInfo.manifest?.meterVersion
    ? String(manifestInfo.manifest.meterVersion).trim()
    : null;
  const resolvedDiskVersion = (diskEmbeddedVersion && manifestPluginVersion)
    ? (compareVersions(diskEmbeddedVersion, manifestPluginVersion) <= 0 ? diskEmbeddedVersion : manifestPluginVersion)
    : (diskEmbeddedVersion || manifestPluginVersion || null);
  const liveRuntimeVersion = readLiveRuntimeVersion(stateDir, {
    liveRuntimeVersion: options.liveRuntimeVersion,
    _jsonFs: options._jsonFs || fs,
    bypassCache
  });
  const diskPatchOutdated = Boolean(
    disk.meter
    && disk.meterReady
    && resolvedDiskVersion
    && liveRuntimeVersion
    && compareVersions(liveRuntimeVersion, resolvedDiskVersion) > 0
  );

  let state = 'healthy';
  let reason = 'ok';
  const hasAnyPluginTrace = Boolean(disk.meter || disk.chinese || disk.proxy || preflight.hasPluginTraceInUtils);

  if (!preflight.structureValid && preflight.reason === 'host_asar_corrupted_or_unreadable') {
    state = 'partial_or_corrupted';
    reason = preflight.reason;
  } else if (!hasAnyPluginTrace) {
    if (hasPriorHistory) {
      state = 'overwritten_by_host_update';
      reason = manifestInfo.manifest?.version && hostVersion && manifestInfo.manifest.version === hostVersion
        ? 'host_repaired_same_version_without_plugin'
        : 'host_updated_without_plugin';
    } else {
      state = 'not_installed';
      reason = isManifestExplicitlyUninstalled(manifestInfo?.manifest) ? 'uninstalled_by_user' : 'no_prior_installation';
    }
  } else if (
    !disk.meterReady
    || (savedModules.chinese && !disk.chineseReady)
    || (savedModules.proxy && !disk.proxyReady)
  ) {
    state = 'partial_or_corrupted';
    reason = disk.meterReason || disk.chineseReason || disk.proxyReason || 'incomplete_disk_modules';
  } else if (
    manifestInfo.manifest?.version
    && hostVersion
    && manifestInfo.manifest.version !== hostVersion
  ) {
    state = 'stale_host_version';
    reason = `manifest_version_mismatch (${manifestInfo.manifest.version} -> ${hostVersion})`;
  }

  const needsRecovery = state === 'overwritten_by_host_update'
    || state === 'partial_or_corrupted'
    || state === 'stale_host_version';

  return {
    ok: preflight.ok && !needsRecovery,
    state,
    needsRecovery,
    reason,
    stateDir,
    asarPath: path.resolve(asarPath),
    targetSource: targetSource || 'default_candidates',
    targetKey: targetKey || computeAsarTargetKey(asarPath),
    recordedTargetMissing: Boolean(recordedTargetMissing),
    recordedTargetPath: recordedTargetPath || null,
    asarSize,
    asarMtimeMs,
    asarSha256,
    diskRendererBuildId,
    hostVersion,
    manifestVersion: manifestInfo.manifest?.version || null,
    pluginVersion: resolvedDiskVersion || manifestPluginVersion || null,
    diskVersion: resolvedDiskVersion,
    embeddedPluginVersion: diskEmbeddedVersion,
    liveRuntimeVersion,
    diskPatchOutdated,
    expectedPluginVersion: PROJECT_VERSION,
    disk,
    savedModules,
    savedEnhanceIntent,
    backupsByVersion: manifestInfo.manifest?.backupsByVersion || {},
    preflight
  };
}

function isFileLockError(err) {
  const code = String(err?.code || '').toUpperCase();
  const msg = String(err?.message || '');
  return code === 'EBUSY' || code === 'EPERM' || code === 'EACCES'
    || /EBUSY|resource busy|being used by another process|permission denied/i.test(msg);
}

async function reapplySavedEnhanceIfDrifted(options = {}) {
  const stateDir = options.stateDir ? path.resolve(String(options.stateDir)) : null;
  const result = { attempted: false, skipped: true, reason: 'no_saved_enhance_intent' };
  if (options.recoverEnhance === false) {
    return { ...result, reason: 'disabled' };
  }
  if (!Array.isArray(options.enhanceTargets) && stateDir && isIsolatedTestPath(stateDir)) {
    return { ...result, reason: 'isolated_test_path' };
  }
  try {
    const {
      getEnhanceStatusAsync,
      applyEnhancePatchAsync,
      normalizeChineseTitleMode,
      normalizePromptTier
    } = require('./meter-enhance');
    const enhanceOpts = {
      ...(stateDir ? { stateDir } : {}),
      ...(options.backupDir ? { backupDir: options.backupDir } : {}),
      ...(options.enhanceBackupDir ? { enhanceBackupDir: options.enhanceBackupDir } : {}),
      ...(Array.isArray(options.enhanceTargets) ? { targets: options.enhanceTargets } : {}),
      ...(options._platform ? { platform: options._platform } : {}),
      ...(options._arch ? { arch: options._arch } : {})
    };
    const st = await getEnhanceStatusAsync({ ...enhanceOpts, skipProcessCheck: true });
    if (st?.supported === false) {
      return { ...result, reason: st.reason || 'enhance_unsupported_on_platform' };
    }
    const cfg = loadModulesConfig(stateDir ? { stateDir } : {});
    const wantTitle = normalizeChineseTitleMode(cfg?.modules?.enhance?.chineseTitle);
    const wantTier = normalizePromptTier(cfg?.modules?.enhance?.promptTier);
    const binaries = (st?.binaries || []).filter((b) => b.exists && !b.error);
    const titleDrift = wantTitle === true && binaries.some((b) => b.chineseTitleMode !== 'zh');
    const tierDrift = typeof wantTier === 'number' && wantTier > 0 && binaries.some((b) => b.promptTier !== wantTier);
    if (!titleDrift && !tierDrift) {
      return { ...result, reason: (wantTitle === true || wantTier > 0) ? 'in_sync' : 'no_saved_enhance_intent' };
    }
    const applied = await applyEnhancePatchAsync(
      {
        ...(tierDrift ? { promptTier: wantTier } : {}),
        ...(titleDrift ? { chineseTitle: true } : {})
      },
      enhanceOpts
    );
    return {
      attempted: true,
      skipped: false,
      reapplied: Boolean(applied?.ok),
      ok: Boolean(applied?.ok),
      titleDrift,
      tierDrift,
      result: applied
    };
  } catch (err) {
    return { attempted: true, skipped: false, ok: false, error: err?.message || String(err) };
  }
}

async function recoverHostInstallation(options = {}) {
  if (options.isNativePlugin === true) {
    return {
      ok: false,
      unsupportedInNativePlugin: true,
      action: 'managed_by_official_plugin',
      changed: false,
      reason: 'managed_by_official_plugin',
      error: '官方原生插件模式由宿主插件系统托管，无需对 app.asar 执行补丁恢复'
    };
  }
  const inspected = inspectHostRecoveryState(options);
  if (options.checkOnly === true) {
    return {
      ok: inspected.preflight ? inspected.preflight.ok : false,
      action: 'check_only',
      changed: false,
      inspected
    };
  }

  if (inspected.stateDir) {
    cleanupStaleRecoveryTempFiles({
      stateDir: inspected.stateDir,
      asarPath: inspected.asarPath,
      maxAgeMs: options.staleTempMaxAgeMs
    });
  }

  if (inspected.state === 'host_missing') {
    return {
      ok: false,
      action: 'skipped',
      changed: false,
      reason: 'host_missing',
      error: inspected.error || '未检测到 Antigravity app.asar',
      inspected
    };
  }

  if (inspected.state === 'not_installed' && options.forceInstall !== true) {
    return {
      ok: false,
      action: 'skipped',
      changed: false,
      reason: 'not_installed',
      inspected
    };
  }

  const shouldUpgradeDiskPatch = Boolean(
    options.upgradeDiskPatch === true
    && inspected.state === 'healthy'
    && inspected.diskPatchOutdated === true
  );
  if (inspected.state === 'healthy' && options.force !== true && !shouldUpgradeDiskPatch) {
    const enhanceRecovery = await reapplySavedEnhanceIfDrifted({ ...options, stateDir: inspected.stateDir });
    return {
      ok: true,
      action: 'noop',
      changed: Boolean(enhanceRecovery.reapplied),
      reason: 'already_healthy',
      enhanceRecovery,
      inspected
    };
  }

  if (inspected.preflight?.blocked) {
    return {
      ok: false,
      action: 'blocked',
      changed: false,
      reason: inspected.preflight.reason,
      guidance: inspected.preflight.guidance,
      inspected
    };
  }

  let versionBackup = null;
  if (inspected.state === 'overwritten_by_host_update' || !inspected.preflight?.hasPluginTraceInUtils) {
    versionBackup = backupHostAsarByVersion({
      ...options,
      stateDir: inspected.stateDir,
      asarPath: inspected.asarPath,
      hostVersion: inspected.hostVersion,
      knownAsarSha256: inspected.asarSha256 || undefined
    });
  }

  const { install } = require('./install');
  const noHotInject = options.noHotInject !== undefined
    ? Boolean(options.noHotInject)
    : isIsolatedTestPath(inspected.stateDir);

  let manifest = null;
  try {
    manifest = await install({
      path: inspected.asarPath,
      stateDir: inspected.stateDir,
      force: true,
      allowIntegrityOverride: Boolean(options.allowIntegrityOverride || options.forceMacAsar),
      enforceMacIntegrityCheck: options.enforceMacIntegrityCheck,
      noHotInject,
      skipGuardRefresh: Boolean(options.skipGuardRefresh),
      hotInjectOptions: options.hotInjectOptions || {},
      _platform: options._platform,
      _existsSync: options._existsSync,
      _readFileSync: options._readFileSync,
      _execFileSync: options._execFileSync
    });
  } catch (err) {
    if (isFileLockError(err)) {
      return {
        ok: false,
        action: 'locked',
        changed: false,
        reason: 'host_asar_locked',
        error: `宿主 app.asar 正在被占用锁定，请先关闭 Antigravity 客户端后重试恢复（或改用 node cli.js live）。详情: ${err.message}`,
        inspected
      };
    }
    throw err;
  }

  let enhanceRecovery = { attempted: false, skipped: true, reason: 'no_saved_enhance_intent' };
  const intent = inspected.savedEnhanceIntent || {};
  const hasEnhanceIntent = Boolean(intent.promptTier || intent.chineseTitle);
  const canRecoverEnhance = options.recoverEnhance !== false
    && hasEnhanceIntent
    && (Array.isArray(options.enhanceTargets) || !isIsolatedTestPath(inspected.stateDir));

  if (canRecoverEnhance) {
    enhanceRecovery = { attempted: true, skipped: false };
    try {
      const { getEnhanceStatusAsync, applyEnhancePatchAsync } = require('./meter-enhance');
      const enhanceOpts = {
        ...(inspected.stateDir ? { stateDir: inspected.stateDir } : {}),
        ...(options.backupDir ? { backupDir: options.backupDir } : {}),
        ...(options.enhanceBackupDir ? { enhanceBackupDir: options.enhanceBackupDir } : {}),
        ...(Array.isArray(options.enhanceTargets) ? { targets: options.enhanceTargets } : {}),
        ...(options._platform ? { platform: options._platform } : {}),
        ...(options._arch ? { arch: options._arch } : {})
      };
      const st = await getEnhanceStatusAsync({ ...enhanceOpts, skipProcessCheck: true });
      if (st?.supported !== false) {
        const applied = await applyEnhancePatchAsync(
          {
            ...(intent.promptTier ? { promptTier: intent.promptTier } : {}),
            ...(intent.chineseTitle ? { chineseTitle: intent.chineseTitle } : {})
          },
          enhanceOpts
        );
        enhanceRecovery.ok = Boolean(applied?.ok);
        enhanceRecovery.result = applied;
      } else {
        enhanceRecovery.skipped = true;
        enhanceRecovery.reason = st?.reason || 'enhance_unsupported_on_platform';
      }
    } catch (enhErr) {
      enhanceRecovery.ok = false;
      enhanceRecovery.error = enhErr?.message || String(enhErr);
    }
  }

  invalidateDiskModulesCache();
  invalidateHostRecoveryCache(inspected.asarPath);
  const diskAfter = inspectDiskModules(inspected.asarPath);
  const manifestPath = path.join(inspected.stateDir, 'installation.json');
  let latestManifest = manifest;
  try {
    const updated = updateInstallationManifestLocked(manifestPath, (latest) => {
      if (!latest || typeof latest !== 'object') return null;
      const nowIso = new Date().toISOString();
      const tk = inspected.targetKey || computeAsarTargetKey(inspected.asarPath);
      const next = {
        ...latest,
        lastRecoveredAt: nowIso,
        lastRecoveryFromState: inspected.state
      };
      if (latest.targets && typeof latest.targets === 'object' && latest.targets[tk]) {
        next.targets = {
          ...latest.targets,
          [tk]: mergeTargetManifestFields(latest.targets[tk], {
            lastRecoveredAt: nowIso,
            lastRecoveryFromState: inspected.state,
            updatedAt: nowIso
          })
        };
      }
      return next;
    }, {
      jsonFs: options._jsonFs || fs,
      manifestLockTimeoutMs: options.manifestLockTimeoutMs
    });
    if (updated && typeof updated === 'object') {
      latestManifest = updated;
    }
  } catch {}

  return {
    ok: true,
    action: 'recovered',
    changed: true,
    previousState: shouldUpgradeDiskPatch ? 'disk_patch_outdated' : inspected.state,
    hostVersion: inspected.hostVersion,
    previousDiskVersion: inspected.diskVersion || inspected.pluginVersion || null,
    upgradedDiskVersion: latestManifest?.meterVersion || manifest?.meterVersion || PROJECT_VERSION,
    recoveredModules: inspected.savedModules,
    versionBackupPath: versionBackup?.backupPath || manifest?.backup || null,
    backupsByVersion: latestManifest?.backupsByVersion || manifest?.backupsByVersion || {},
    diskAfter,
    manifest: latestManifest,
    enhanceRecovery,
    inspectedBefore: inspected
  };
}

module.exports = {
  HOST_RECOVERY_CACHE_MAX,
  sha256File,
  invalidateFileDigestCache,
  getFileDigestCacheStats,
  resetFileDigestCacheStats,
  readHostVersionCached,
  invalidateHostRecoveryCache,
  getHostRecoveryCacheStats,
  clearHostRecoveryCacheForTest,
  cleanupStaleRecoveryTempFiles,
  inspectHostRecoveryState,
  readLiveRuntimeVersion,
  extractEmbeddedDiskPluginVersion,
  probeFileWritableUnlocked,
  isFileLockError,
  backupHostAsarByVersion,
  recoverHostInstallation,
  reapplySavedEnhanceIfDrifted,
  runPreflightChecks
};
