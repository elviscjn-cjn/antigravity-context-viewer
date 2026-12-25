'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');
const zlib = require('node:zlib');

const gzipAsync = promisify(zlib.gzip);
const gunzipAsync = promisify(zlib.gunzip);

const CACHE_SCHEMA_VERSION = 1;
const CACHE_FILENAME = 'session_storage_stats_cache_v1.json';
const VAULT_DIRNAME = 'storage_reclaim_vault';

const VALID_CONVERSATION_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;
const VALID_TX_ID_RE = /^tx_[0-9]{10,16}_[a-f0-9]{6,24}$/;
const TRANSCRIPT_FILENAME_RE = /^transcript(?:[_.-][a-zA-Z0-9_-]+)?\.jsonl$/i;
const PROTECTED_SQLITE_SUFFIXES = Object.freeze(['.db', '.db-wal', '.db-shm']);
const TRANSIENT_RENAME_ERROR_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const DEFAULT_RENAME_MAX_RETRIES = 5;
const DEFAULT_RENAME_BASE_DELAY_MS = 15;

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_MIN_AGE_DAYS = 3;
const DEFAULT_MIN_STEP_LOG_BYTES = 16 * 1024;
const DEFAULT_MIN_TASK_LOG_BYTES = 16 * 1024;
const DEFAULT_MIN_SCRATCH_BYTES = 1;
const DEFAULT_YIELD_EVERY_OPS = 32;
const DEFAULT_CACHE_PERSIST_THROTTLE_MS = 1200;
const DEFAULT_DIR_REVALIDATE_MS = 30 * 1000;
const VAULT_LOCK_SUFFIX = '.op.lock';
const DEFAULT_VAULT_LOCK_STALE_MS = 60 * 1000;

const MB_UNIT = 1024 * 1024;
const RESTORABLE_MANIFEST_STATES = new Set(['committed', 'partial']);
const DEFAULT_MAX_RESTORE_BLOB_BYTES = 256 * MB_UNIT;
const DEFAULT_HUGE_SESSION_THRESHOLD_BYTES = 50 * MB_UNIT;
const DEFAULT_HEAVY_MEDIA_RATIO_THRESHOLD = 0.60;
const DEFAULT_HEAVY_MEDIA_MIN_BYTES = 10 * MB_UNIT;
const DEFAULT_MODERATE_TOTAL_BYTES = 150 * MB_UNIT;
const DEFAULT_BLOATED_TOTAL_BYTES = 500 * MB_UNIT;
const DEFAULT_MODERATE_RECLAIM_BYTES = 15 * MB_UNIT;
const DEFAULT_BLOATED_RECLAIM_BYTES = 80 * MB_UNIT;

const MEDIA_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.ico', '.avif', '.heic', '.heif', '.tif', '.tiff',
  '.mp4', '.webm', '.mov', '.avi', '.mkv', '.m4v', '.ogv',
  '.mp3', '.wav', '.m4a', '.aac', '.ogg', '.opus', '.flac', '.weba'
]);

const STORAGE_CATEGORIES = Object.freeze([
  'transcriptBytes',
  'mediaBytes',
  'tempSystemBytes',
  'artifactOtherBytes'
]);

const activeVaultOperations = new Map();

function isVaultLockPidAlive(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (err) {
    return Boolean(err && err.code === 'EPERM');
  }
}

function parseVaultLockPayload(raw) {
  const text = String(raw || '').trim();
  if (!text) {
    return { pid: null, op: '', txId: null, nonce: null, createdAtMs: 0 };
  }
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const pid = Number(parsed.pid);
      const createdAtMs = Number(parsed.createdAtMs);
      return {
        pid: Number.isInteger(pid) && pid > 0 ? pid : null,
        op: typeof parsed.op === 'string' ? parsed.op : '',
        txId: typeof parsed.txId === 'string' && parsed.txId ? parsed.txId : null,
        nonce: typeof parsed.nonce === 'string' && parsed.nonce ? parsed.nonce : null,
        createdAtMs: Number.isFinite(createdAtMs) && createdAtMs > 0 ? createdAtMs : 0
      };
    }
  } catch { }
  return { pid: null, op: '', txId: null, nonce: null, createdAtMs: 0 };
}

function isDirectoryDueForRevalidation(prevDirNode, policy, options = {}) {
  const revalidateMs = Number.isFinite(Number(options?.dirRevalidateMs))
    ? Math.max(0, Number(options.dirRevalidateMs))
    : DEFAULT_DIR_REVALIDATE_MS;
  if (revalidateMs === 0) return true;
  const verifiedAtMs = Number(prevDirNode?.verifiedAtMs);
  if (!Number.isFinite(verifiedAtMs) || verifiedAtMs <= 0) return true;
  const nowMs = Number(policy?.nowMs);
  if (!Number.isFinite(nowMs) || nowMs <= 0) return true;
  return nowMs < verifiedAtMs || (nowMs - verifiedAtMs) >= revalidateMs;
}

function resolveVaultLockFilePath(vaultRoot) {
  const resolved = path.resolve(String(vaultRoot || '')).replace(/[\\/]+$/, '');
  return `${resolved}${VAULT_LOCK_SUFFIX}`;
}

async function acquireVaultOperationLock(fsp, vaultRoot, opInfo = {}, options = {}) {
  const vaultLockKey = normalizeFsPathForCompare(vaultRoot);
  const op = opInfo.op === 'restore' ? 'restore' : 'reclaim';
  const txId = typeof opInfo.txId === 'string' && opInfo.txId ? opInfo.txId : null;
  const createVaultDir = options.createVaultDir !== false;
  const staleMs = Number.isFinite(Number(options.vaultLockStaleMs))
    ? Math.max(100, Number(options.vaultLockStaleMs))
    : DEFAULT_VAULT_LOCK_STALE_MS;

  const existingMem = activeVaultOperations.get(vaultLockKey);
  if (existingMem) {
    return {
      acquired: false,
      source: 'memory',
      holderOp: existingMem.op,
      holderTxId: existingMem.txId,
      holderPid: process.pid
    };
  }

  const nonce = crypto.randomBytes(8).toString('hex');
  activeVaultOperations.set(vaultLockKey, {
    op,
    txId,
    nonce,
    startedAt: Date.now()
  });

  let acquiredLockFilePath = null;
  const release = async () => {
    try {
      if (acquiredLockFilePath && typeof fsp.unlink === 'function') {
        let shouldUnlink = true;
        if (typeof fsp.readFile === 'function') {
          try {
            const curRaw = await fsp.readFile(acquiredLockFilePath, 'utf8');
            const cur = parseVaultLockPayload(curRaw);
            if (cur.nonce && cur.nonce !== nonce) {
              shouldUnlink = false;
            }
          } catch (err) {
            if (err && err.code === 'ENOENT') shouldUnlink = false;
          }
        }
        if (shouldUnlink) {
          await fsp.unlink(acquiredLockFilePath).catch(() => { });
        }
      }
    } finally {
      if (activeVaultOperations.get(vaultLockKey)?.nonce === nonce) {
        activeVaultOperations.delete(vaultLockKey);
      }
    }
  };

  try {
    const candidateLockPath = resolveVaultLockFilePath(vaultRoot);
    const lockParentDir = path.dirname(candidateLockPath);
    const parentStat = await safeLstat(fsp, lockParentDir);
    if (parentStat && parentStat.isSymbolicLink()) {
      return { acquired: true, release };
    }
    const parentReady = Boolean(parentStat && parentStat.isDirectory());
    if (!parentReady) {
      if (!createVaultDir) {
        return { acquired: true, release };
      }
      await fsp.mkdir(lockParentDir, { recursive: true });
    }

    if (typeof fsp.open !== 'function' || typeof fsp.unlink !== 'function') {
      return { acquired: true, release };
    }

    const lockPayload = JSON.stringify({
      version: 1,
      pid: process.pid,
      op,
      txId,
      nonce,
      createdAtMs: Date.now()
    });

    for (let attempt = 0; attempt < 2; attempt += 1) {
      let fh = null;
      try {
        fh = await fsp.open(candidateLockPath, 'wx');
        await fh.writeFile(lockPayload, 'utf8');
        await fh.close();
        fh = null;
        acquiredLockFilePath = candidateLockPath;
        return { acquired: true, release };
      } catch (err) {
        if (fh) {
          await fh.close().catch(() => { });
        }
        if (!err || err.code !== 'EEXIST') {
          if (!createVaultDir && err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
            return { acquired: true, release };
          }
          throw err;
        }

        const lockStat = await safeLstat(fsp, candidateLockPath);
        if (!lockStat) {
          continue;
        }
        let rawLock = '';
        try {
          rawLock = await fsp.readFile(candidateLockPath, 'utf8');
        } catch { }
        const holder = parseVaultLockPayload(rawLock);
        const refCreatedAt = holder.createdAtMs || Number(lockStat.mtimeMs) || 0;
        const lockAgeMs = Math.max(0, Date.now() - refCreatedAt);
        const ownerDead = holder.pid !== null && holder.pid !== process.pid && !isVaultLockPidAlive(holder.pid);
        const expired = lockAgeMs >= staleMs;
        const corruptStale = holder.pid === null && lockAgeMs >= 200;

        if (attempt === 0 && (ownerDead || expired || corruptStale)) {
          await fsp.unlink(candidateLockPath).catch(() => { });
          continue;
        }

        if (activeVaultOperations.get(vaultLockKey)?.nonce === nonce) {
          activeVaultOperations.delete(vaultLockKey);
        }
        return {
          acquired: false,
          source: 'file',
          holderOp: holder.op || 'unknown',
          holderTxId: holder.txId || null,
          holderPid: holder.pid
        };
      }
    }

    if (activeVaultOperations.get(vaultLockKey)?.nonce === nonce) {
      activeVaultOperations.delete(vaultLockKey);
    }
    return {
      acquired: false,
      source: 'file',
      holderOp: 'unknown',
      holderTxId: null,
      holderPid: null
    };
  } catch (err) {
    await release();
    throw err;
  }
}

function isValidConversationId(id) {
  return typeof id === 'string' && VALID_CONVERSATION_ID_RE.test(id.trim());
}

function isValidTxId(txId) {
  return typeof txId === 'string' && VALID_TX_ID_RE.test(txId.trim());
}

function toPosixRelPath(relPath) {
  return String(relPath || '')
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '');
}

function isSubPathSafe(parentDir, targetPath) {
  if (!parentDir || !targetPath) return false;
  const resolvedParent = path.resolve(parentDir);
  const resolvedTarget = path.resolve(targetPath);
  const rel = path.relative(resolvedParent, resolvedTarget);
  if (!rel || rel === '') return false;
  if (rel.startsWith('..') || path.isAbsolute(rel)) return false;
  return true;
}

function yieldEventLoop() {
  return new Promise((resolve) => setImmediate(resolve));
}

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function resolveMaxRestoreBlobBytes(options = {}) {
  const raw = Number(options?.maxRestoreBlobBytes);
  if (Number.isFinite(raw) && raw >= 1) {
    return Math.floor(raw);
  }
  return DEFAULT_MAX_RESTORE_BLOB_BYTES;
}

function resolveGunzipMaxOutputLength(expectedSize, options = {}) {
  const hardMax = resolveMaxRestoreBlobBytes(options);
  const sizeNum = Number(expectedSize);
  if (!Number.isSafeInteger(sizeNum) || sizeNum < 0) {
    return null;
  }
  if (sizeNum > hardMax) {
    return { ok: false, hardMax, declaredSize: sizeNum };
  }
  return { ok: true, maxOutputLength: Math.max(1, sizeNum), hardMax, declaredSize: sizeNum };
}

function buildCanonicalManifestCore(m) {
  return {
    version: Number(m.version) || 1,
    txId: String(m.txId || ''),
    createdAt: Number(m.createdAt) || 0,
    totalReclaimedBytes: Number(m.totalReclaimedBytes) || 0,
    fileCount: Number(m.fileCount) || 0,
    policy: m.policy || null,
    entries: Array.isArray(m.entries) ? m.entries : []
  };
}

function buildSignedManifestPayload(manifestBase) {
  const manifestHash = sha256Buffer(
    Buffer.from(JSON.stringify(buildCanonicalManifestCore(manifestBase)), 'utf8')
  );
  return { ...manifestBase, manifestHash };
}

function isProtectedSqliteConversationFilename(filename) {
  const lower = String(filename || '').toLowerCase();
  if (!lower) return false;
  for (const suffix of PROTECTED_SQLITE_SUFFIXES) {
    if (lower.endsWith(suffix) && lower.length > suffix.length) {
      return true;
    }
  }
  return false;
}

function extractConversationIdFromConvFilename(filename) {
  const raw = String(filename || '');
  const lower = raw.toLowerCase();
  if (lower.endsWith('.pb')) {
    const cid = raw.slice(0, -3);
    return isValidConversationId(cid) ? cid : '';
  }
  for (const suffix of PROTECTED_SQLITE_SUFFIXES) {
    if (lower.endsWith(suffix)) {
      const cid = raw.slice(0, -suffix.length);
      return isValidConversationId(cid) ? cid : '';
    }
  }
  return '';
}

function areConvDbFilesEqual(prevList, nextList) {
  const a = Array.isArray(prevList) ? prevList : [];
  const b = Array.isArray(nextList) ? nextList : [];
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (
      String(a[i]?.name || '') !== String(b[i]?.name || '')
      || Number(a[i]?.size) !== Number(b[i]?.size)
      || Number(a[i]?.mtimeMs) !== Number(b[i]?.mtimeMs)
    ) {
      return false;
    }
  }
  return true;
}

function discoverExistingProfileSubdirsSync(cliBaseDir, fsImpl = fs) {
  const out = [];
  if (!cliBaseDir || typeof cliBaseDir !== 'string') return out;
  const profilesRoot = path.join(path.resolve(cliBaseDir), 'profiles');
  try {
    const rootStat = fsImpl.lstatSync(profilesRoot);
    if (!rootStat || rootStat.isSymbolicLink() || !rootStat.isDirectory()) return out;
    const entries = fsImpl.readdirSync(profilesRoot, { withFileTypes: true });
    const names = [];
    for (const entry of entries) {
      if (!entry || !entry.name || entry.name === '.' || entry.name === '..') continue;
      if (typeof entry.isSymbolicLink === 'function' && entry.isSymbolicLink()) continue;
      names.push(entry.name);
    }
    names.sort((a, b) => a.localeCompare(b));
    for (const name of names) {
      const subDir = path.join(profilesRoot, name);
      try {
        const st = fsImpl.lstatSync(subDir);
        if (st && !st.isSymbolicLink() && st.isDirectory()) {
          out.push(subDir);
        }
      } catch { }
    }
  } catch { }
  return out;
}

function resolveAppDataDirs(options = {}) {
  const dirs = [];
  const seenNorm = new Set();
  const pushUnique = (p) => {
    if (!p || typeof p !== 'string' || !p.trim()) return;
    const resolved = path.resolve(p.trim());
    const norm = normalizeFsPathForCompare(resolved);
    if (!seenNorm.has(norm)) {
      seenNorm.add(norm);
      dirs.push(resolved);
    }
  };
  if (options.appDataDir) {
    pushUnique(options.appDataDir);
    if (Array.isArray(options.extraDirs)) {
      for (const d of options.extraDirs) pushUnique(d);
    }
    return dirs;
  }
  if (Array.isArray(options.appDataDirs) && options.appDataDirs.length > 0) {
    for (const d of options.appDataDirs) pushUnique(d);
    return dirs;
  }
  const envObj = options.env || process.env;
  const fsImpl = options.fs || fs;
  if (envObj.AG_DIR) pushUnique(envObj.AG_DIR);
  if (envObj.ANTIGRAVITY_APP_DATA_DIR) pushUnique(envObj.ANTIGRAVITY_APP_DATA_DIR);
  if (envObj.AG_CLI_DIR) pushUnique(envObj.AG_CLI_DIR);
  if (envObj.JETSKI_APP_DATA_DIR) pushUnique(envObj.JETSKI_APP_DATA_DIR);
  const home = options.homeDir ? path.resolve(String(options.homeDir)) : os.homedir();
  const defaultDesktopDir = path.join(home, '.gemini', 'antigravity');
  const defaultCliDir = path.join(home, '.gemini', 'antigravity-cli');
  pushUnique(defaultDesktopDir);
  pushUnique(defaultCliDir);
  const profileParentRoots = [defaultCliDir];
  if (envObj.AG_CLI_DIR && typeof envObj.AG_CLI_DIR === 'string' && envObj.AG_CLI_DIR.trim()) {
    profileParentRoots.push(path.resolve(envObj.AG_CLI_DIR.trim()));
  }
  for (const parentRoot of profileParentRoots) {
    const profileSubs = discoverExistingProfileSubdirsSync(parentRoot, fsImpl);
    for (const sub of profileSubs) {
      pushUnique(sub);
    }
  }
  return dirs;
}

function resolveStateRoot(options = {}, primaryAppDataDir = '') {
  if (options.stateDir && typeof options.stateDir === 'string') {
    return path.resolve(options.stateDir);
  }
  const baseDir = primaryAppDataDir || resolveAppDataDirs(options)[0] || path.join(os.tmpdir(), 'ag-session-storage-fallback');
  return path.join(path.resolve(baseDir), '.ag_storage_state');
}

function resolveCacheFilePath(options = {}, primaryAppDataDir = '') {
  if (options.cachePath && typeof options.cachePath === 'string') {
    return path.resolve(options.cachePath);
  }
  return path.join(resolveStateRoot(options, primaryAppDataDir), CACHE_FILENAME);
}

function resolveVaultRootDir(options = {}, primaryAppDataDir = '') {
  if (options.vaultDir && typeof options.vaultDir === 'string') {
    return path.resolve(options.vaultDir);
  }
  return path.join(resolveStateRoot(options, primaryAppDataDir), VAULT_DIRNAME);
}

function normalizeReclaimPolicy(options = {}) {
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  let minAgeMs;
  if (options.minAgeMs !== undefined && Number.isFinite(Number(options.minAgeMs))) {
    minAgeMs = Math.max(0, Number(options.minAgeMs));
  } else {
    const rawDays = options.minAgeDays !== undefined
      ? Number(options.minAgeDays)
      : (options.olderThanDays !== undefined ? Number(options.olderThanDays) : DEFAULT_MIN_AGE_DAYS);
    const days = Number.isFinite(rawDays) ? Math.max(0, rawDays) : DEFAULT_MIN_AGE_DAYS;
    minAgeMs = Math.round(days * DAY_MS);
  }

  const baseLogMin = options.minLogBytes !== undefined && Number.isFinite(Number(options.minLogBytes))
    ? Math.max(0, Number(options.minLogBytes))
    : null;

  const minStepLogBytes = options.minStepLogBytes !== undefined && Number.isFinite(Number(options.minStepLogBytes))
    ? Math.max(0, Number(options.minStepLogBytes))
    : (baseLogMin !== null ? baseLogMin : DEFAULT_MIN_STEP_LOG_BYTES);

  const minTaskLogBytes = options.minTaskLogBytes !== undefined && Number.isFinite(Number(options.minTaskLogBytes))
    ? Math.max(0, Number(options.minTaskLogBytes))
    : (baseLogMin !== null ? baseLogMin : DEFAULT_MIN_TASK_LOG_BYTES);

  const minScratchBytes = options.minScratchBytes !== undefined && Number.isFinite(Number(options.minScratchBytes))
    ? Math.max(0, Number(options.minScratchBytes))
    : DEFAULT_MIN_SCRATCH_BYTES;

  return {
    nowMs,
    minAgeMs,
    minAgeDays: Number((minAgeMs / DAY_MS).toFixed(4)),
    minStepLogBytes,
    minTaskLogBytes,
    minScratchBytes
  };
}

function isProtectedTranscriptFile(relPath, options = {}) {
  if (options && (options.isExternalPb === true || options.isExternalConvDb === true)) return true;
  const posix = toPosixRelPath(relPath);
  if (!posix) return false;
  const base = path.posix.basename(posix);
  const ext = path.posix.extname(base).toLowerCase();
  if (TRANSCRIPT_FILENAME_RE.test(base)) return true;
  if (/^transcript/i.test(base) && ext === '.jsonl') return true;
  if (ext === '.pb') return true;
  if (isProtectedSqliteConversationFilename(base)) return true;
  return false;
}

function classifyTempSystemSubkind(relPath) {
  const posix = toPosixRelPath(relPath);
  if (!posix) return '';
  if (isProtectedTranscriptFile(posix)) return '';

  const base = path.posix.basename(posix);
  const ext = path.posix.extname(base).toLowerCase();

  if (posix.startsWith('scratch/')) {
    return 'scratch';
  }
  if (posix.startsWith('.system_generated/steps/')) {
    return 'step_output';
  }
  if (posix.startsWith('.system_generated/tasks/')) {
    return ext === '.log' || ext === '.txt' || ext === '.out' ? 'task_log' : 'system_temp';
  }
  if (posix.startsWith('.system_generated/tmp/') || posix.startsWith('.system_generated/cache/')) {
    return 'system_temp';
  }
  if (posix.startsWith('.system_generated/logs/')) {
    if (ext !== '.jsonl' && (ext === '.log' || ext === '.tmp')) {
      return 'task_log';
    }
    return '';
  }
  return '';
}

function classifySessionFile(relPath, options = {}) {
  if (isProtectedTranscriptFile(relPath, options)) {
    return {
      category: 'transcriptBytes',
      protected: true,
      tempKind: ''
    };
  }

  const posix = toPosixRelPath(relPath);
  const tempKind = classifyTempSystemSubkind(posix);
  if (tempKind) {
    return {
      category: 'tempSystemBytes',
      protected: false,
      tempKind
    };
  }

  const ext = path.posix.extname(posix).toLowerCase();
  if (posix.startsWith('.user_uploaded/') || MEDIA_EXTENSIONS.has(ext)) {
    return {
      category: 'mediaBytes',
      protected: false,
      tempKind: ''
    };
  }

  return {
    category: 'artifactOtherBytes',
    protected: false,
    tempKind: ''
  };
}

function isTempCandidateReclaimable(fileEntry, policy) {
  if (!fileEntry || fileEntry.category !== 'tempSystemBytes') return false;
  if (fileEntry.protected) return false;
  if (isProtectedTranscriptFile(fileEntry.relPath)) return false;

  const size = Number(fileEntry.size) || 0;
  if (size <= 0) return false;

  const mtimeMs = Number(fileEntry.mtimeMs) || 0;
  const ageMs = Math.max(0, policy.nowMs - mtimeMs);
  if (ageMs < policy.minAgeMs) return false;

  if (fileEntry.tempKind === 'step_output') {
    return size >= policy.minStepLogBytes;
  }
  if (fileEntry.tempKind === 'task_log') {
    return size >= policy.minTaskLogBytes;
  }
  if (fileEntry.tempKind === 'scratch') {
    return size >= policy.minScratchBytes;
  }
  if (fileEntry.tempKind === 'system_temp') {
    return size >= policy.minStepLogBytes;
  }
  return false;
}

function isAllowedReclaimRelPath(relPath) {
  const posix = toPosixRelPath(relPath);
  if (!posix || posix.includes('..')) return false;
  if (isProtectedTranscriptFile(posix)) return false;
  const base = path.posix.basename(posix);
  const ext = path.posix.extname(base).toLowerCase();
  if (ext === '.jsonl' || ext === '.pb' || isProtectedSqliteConversationFilename(base)) return false;
  if (posix.startsWith('.user_uploaded/')) return false;

  const tempKind = classifyTempSystemSubkind(posix);
  return tempKind === 'step_output'
    || tempKind === 'task_log'
    || tempKind === 'scratch'
    || tempKind === 'system_temp';
}

function normalizeFsPathForCompare(targetPath) {
  const resolved = path.resolve(targetPath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

async function safeLstat(fsp, targetPath) {
  try {
    return await fsp.lstat(targetPath);
  } catch (err) {
    if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) return null;
    throw err;
  }
}

async function verifyPathChainNoSymlink(fsp, rootDir, targetPath, opts = {}) {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(targetPath);
  const rootStat = await safeLstat(fsp, resolvedRoot);
  if (rootStat) {
    if (rootStat.isSymbolicLink()) {
      return { ok: false, errorCode: 'SYMLINK_PATH_BLOCKED', failedPath: resolvedRoot };
    }
    if (!rootStat.isDirectory()) {
      return { ok: false, errorCode: 'INVALID_PARENT_DIR', failedPath: resolvedRoot };
    }
  } else if (opts.requireRootExist) {
    return { ok: false, errorCode: 'ROOT_DIR_MISSING', failedPath: resolvedRoot };
  }

  const rel = path.relative(resolvedRoot, resolvedTarget);
  if (!rel || rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) {
    return { ok: false, errorCode: 'PATH_OUTSIDE_ROOT', failedPath: resolvedTarget };
  }

  const segments = rel.split(path.sep).filter(Boolean);
  let cur = resolvedRoot;
  for (let i = 0; i < segments.length; i += 1) {
    cur = path.join(cur, segments[i]);
    const st = await safeLstat(fsp, cur);
    if (!st) continue;
    if (st.isSymbolicLink()) {
      return { ok: false, errorCode: 'SYMLINK_PATH_BLOCKED', failedPath: cur };
    }
    const isLast = i === segments.length - 1;
    if (!isLast) {
      if (!st.isDirectory()) {
        return { ok: false, errorCode: 'INVALID_PARENT_DIR', failedPath: cur };
      }
    } else if (opts.expectFile === true && !st.isFile()) {
      return { ok: false, errorCode: 'TARGET_NOT_FILE', failedPath: cur };
    } else if (opts.expectDir === true && !st.isDirectory()) {
      return { ok: false, errorCode: 'TARGET_NOT_DIR', failedPath: cur };
    }
  }

  return { ok: true };
}

function sleepAsync(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function renameWithRetryAsync(fsp, srcPath, destPath, options = {}) {
  const maxRetries = Number.isInteger(options.maxRetries) && options.maxRetries >= 0
    ? options.maxRetries
    : DEFAULT_RENAME_MAX_RETRIES;
  const baseDelayMs = Number.isFinite(Number(options.baseDelayMs)) && Number(options.baseDelayMs) >= 0
    ? Number(options.baseDelayMs)
    : DEFAULT_RENAME_BASE_DELAY_MS;
  const sleepFn = typeof options._sleep === 'function' ? options._sleep : sleepAsync;

  let lastErr = null;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      await fsp.rename(srcPath, destPath);
      return attempt + 1;
    } catch (err) {
      lastErr = err;
      const code = err && typeof err.code === 'string' ? err.code : '';
      if (!TRANSIENT_RENAME_ERROR_CODES.has(code) || attempt >= maxRetries) {
        throw lastErr;
      }
      const delayMs = baseDelayMs * (2 ** attempt);
      if (delayMs > 0) {
        await sleepFn(delayMs);
      }
    }
  }
  throw lastErr;
}

async function atomicWriteJsonAsync(fsp, filePath, payload, options = {}) {
  const dir = path.dirname(filePath);
  await fsp.mkdir(dir, { recursive: true });
  const rand = crypto.randomBytes(4).toString('hex');
  const tmpPath = path.join(dir, `.${path.basename(filePath)}.${process.pid}.${Date.now()}.${rand}.tmp`);
  const raw = JSON.stringify(payload, null, 2);
  await fsp.writeFile(tmpPath, raw, 'utf8');
  try {
    await renameWithRetryAsync(fsp, tmpPath, filePath, options);
  } catch (err) {
    try { await fsp.unlink(tmpPath); } catch { }
    throw err;
  }
}

async function readJsonIfExistsAsync(fsp, filePath) {
  try {
    const raw = await fsp.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    if (err && (err.code === 'ENOENT' || err.name === 'SyntaxError')) return null;
    return null;
  }
}

function createEmptyCategoryBreakdown() {
  return {
    totalBytes: 0,
    transcriptBytes: 0,
    mediaBytes: 0,
    tempSystemBytes: 0,
    artifactOtherBytes: 0,
    reclaimableBytes: 0,
    reclaimableFileCount: 0,
    fileCount: 0
  };
}

function formatHealthBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < MB_UNIT) {
    const kb = n / 1024;
    return `${kb < 100 ? kb.toFixed(1).replace(/\.0$/, '') : Math.round(kb)} KB`;
  }
  const gbUnit = 1024 * MB_UNIT;
  if (n < gbUnit) {
    return `${(n / MB_UNIT).toFixed(1)} MB`;
  }
  return `${(n / gbUnit).toFixed(2)} GB`;
}

function formatStorageHealthMarkdown(report, options = {}) {
  if (!report || typeof report !== 'object') return '';
  const lang = String(options.lang || 'zh-CN').trim().toLowerCase();
  const isZh = lang.startsWith('zh');
  const totals = report.totals || {};
  const reclaim = report.reclaimSummary || {};
  const topList = Array.isArray(report.topSessions) ? report.topSessions : [];
  const heavyList = Array.isArray(report.heavyMediaSessions) ? report.heavyMediaSessions : [];
  const recs = Array.isArray(report.recommendations) ? report.recommendations : [];

  const gradeLabelMap = isZh
    ? { healthy: '清爽健康 (healthy)', moderate: '轻度膨胀 (moderate)', bloated: '空间膨胀 (bloated)' }
    : { healthy: 'Healthy', moderate: 'Moderate', bloated: 'Bloated' };
  const gradeText = gradeLabelMap[report.grade] || String(report.grade || 'healthy');

  const lines = [];
  if (isZh) {
    lines.push('# 会话存储与空间膨胀体检摘要');
    lines.push('');
    lines.push(`- 健康分级: ${gradeText} (得分 ${report.score}/100)`);
    lines.push(`- 本地会话总数: ${totals.sessionCount || 0} 个 (${totals.fileCount || 0} 个文件)`);
    lines.push(`- 磁盘总占用: ${formatHealthBytes(totals.totalBytes)}`);
    lines.push(`- 可无损回收临时日志: ${formatHealthBytes(reclaim.reclaimableBytes)} (${reclaim.reclaimableSessionCount || 0} 个会话, ${reclaim.reclaimableFileCount || 0} 个过期临时文件)`);
    lines.push(`- 巨型会话 (>= ${formatHealthBytes(report.thresholds?.hugeSessionThresholdBytes || DEFAULT_HUGE_SESSION_THRESHOLD_BYTES)}): ${report.hugeSessionCount || 0} 个 (合计 ${formatHealthBytes(report.hugeSessionsTotalBytes)})`);
    lines.push(`- 重度附件会话 (附件 >= 60% 且 >= 10.0 MB): ${report.heavyMediaSessionCount || 0} 个 (附件合计 ${formatHealthBytes(report.heavyMediaTotalBytes)})`);
    if (topList.length > 0) {
      lines.push('');
      lines.push('## Top 3 空间占用会话');
      for (const item of topList) {
        const label = item.title && item.title !== item.conversationId
          ? `${item.title} (${item.conversationId})`
          : item.conversationId;
        lines.push(`- #${item.rank} ${label}: ${formatHealthBytes(item.totalBytes)} (占比 ${item.shareOfTotalPct}%, 附件 ${formatHealthBytes(item.mediaBytes)}, 可回收 ${formatHealthBytes(item.reclaimableBytes)})`);
      }
    }
    if (heavyList.length > 0) {
      lines.push('');
      lines.push('## 重度媒体附件会话');
      for (const item of heavyList.slice(0, 5)) {
        const label = item.title && item.title !== item.conversationId
          ? `${item.title} (${item.conversationId})`
          : item.conversationId;
        lines.push(`- ${label}: 附件 ${formatHealthBytes(item.mediaBytes)} / 总计 ${formatHealthBytes(item.totalBytes)} (${item.mediaSharePct}%)`);
      }
    }
    if (recs.length > 0) {
      lines.push('');
      lines.push('## 建议治理动作');
      for (const rec of recs) {
        lines.push(`- ${rec.titleZh}: ${rec.detailZh}`);
      }
    }
  } else {
    lines.push('# Session Storage & Bloat Health Summary');
    lines.push('');
    lines.push(`- Health Grade: ${gradeText} (Score ${report.score}/100)`);
    lines.push(`- Total Sessions: ${totals.sessionCount || 0} (${totals.fileCount || 0} files)`);
    lines.push(`- Total Disk Usage: ${formatHealthBytes(totals.totalBytes)}`);
    lines.push(`- Safely Reclaimable Temp Space: ${formatHealthBytes(reclaim.reclaimableBytes)} (${reclaim.reclaimableSessionCount || 0} sessions, ${reclaim.reclaimableFileCount || 0} files)`);
    lines.push(`- Huge Sessions (>= ${formatHealthBytes(report.thresholds?.hugeSessionThresholdBytes || DEFAULT_HUGE_SESSION_THRESHOLD_BYTES)}): ${report.hugeSessionCount || 0} (${formatHealthBytes(report.hugeSessionsTotalBytes)})`);
    lines.push(`- Media-Heavy Sessions (>= 60% & >= 10.0 MB): ${report.heavyMediaSessionCount || 0} (${formatHealthBytes(report.heavyMediaTotalBytes)})`);
    if (topList.length > 0) {
      lines.push('');
      lines.push('## Top 3 Largest Sessions');
      for (const item of topList) {
        const label = item.title && item.title !== item.conversationId
          ? `${item.title} (${item.conversationId})`
          : item.conversationId;
        lines.push(`- #${item.rank} ${label}: ${formatHealthBytes(item.totalBytes)} (${item.shareOfTotalPct}%, Media ${formatHealthBytes(item.mediaBytes)}, Reclaimable ${formatHealthBytes(item.reclaimableBytes)})`);
      }
    }
    if (heavyList.length > 0) {
      lines.push('');
      lines.push('## Media-Heavy Sessions');
      for (const item of heavyList.slice(0, 5)) {
        const label = item.title && item.title !== item.conversationId
          ? `${item.title} (${item.conversationId})`
          : item.conversationId;
        lines.push(`- ${label}: Media ${formatHealthBytes(item.mediaBytes)} / Total ${formatHealthBytes(item.totalBytes)} (${item.mediaSharePct}%)`);
      }
    }
    if (recs.length > 0) {
      lines.push('');
      lines.push('## Recommended Actions');
      for (const rec of recs) {
        lines.push(`- ${rec.titleEn}: ${rec.detailEn}`);
      }
    }
  }
  return lines.join('\n');
}

function buildStorageHealthReport(scanSummary = {}, options = {}) {
  const rawSessions = Array.isArray(scanSummary)
    ? scanSummary
    : (Array.isArray(scanSummary?.sessions) ? scanSummary.sessions : []);

  const hugeSessionThresholdBytes = Number.isFinite(Number(options.hugeSessionThresholdBytes)) && Number(options.hugeSessionThresholdBytes) > 0
    ? Number(options.hugeSessionThresholdBytes)
    : DEFAULT_HUGE_SESSION_THRESHOLD_BYTES;
  const heavyMediaRatioThreshold = Number.isFinite(Number(options.heavyMediaRatioThreshold)) && Number(options.heavyMediaRatioThreshold) > 0
    ? Number(options.heavyMediaRatioThreshold)
    : DEFAULT_HEAVY_MEDIA_RATIO_THRESHOLD;
  const heavyMediaMinBytes = Number.isFinite(Number(options.heavyMediaMinBytes)) && Number(options.heavyMediaMinBytes) >= 0
    ? Number(options.heavyMediaMinBytes)
    : DEFAULT_HEAVY_MEDIA_MIN_BYTES;
  const moderateTotalBytes = Number.isFinite(Number(options.moderateTotalBytes)) && Number(options.moderateTotalBytes) > 0
    ? Number(options.moderateTotalBytes)
    : DEFAULT_MODERATE_TOTAL_BYTES;
  const bloatedTotalBytes = Number.isFinite(Number(options.bloatedTotalBytes)) && Number(options.bloatedTotalBytes) > 0
    ? Number(options.bloatedTotalBytes)
    : DEFAULT_BLOATED_TOTAL_BYTES;
  const moderateReclaimBytes = Number.isFinite(Number(options.moderateReclaimBytes)) && Number(options.moderateReclaimBytes) > 0
    ? Number(options.moderateReclaimBytes)
    : DEFAULT_MODERATE_RECLAIM_BYTES;
  const bloatedReclaimBytes = Number.isFinite(Number(options.bloatedReclaimBytes)) && Number(options.bloatedReclaimBytes) > 0
    ? Number(options.bloatedReclaimBytes)
    : DEFAULT_BLOATED_RECLAIM_BYTES;

  const computedTotals = createEmptyCategoryBreakdown();
  const normalizedSessions = [];

  for (const s of rawSessions) {
    if (!s || typeof s !== 'object') continue;
    const cid = String(s.conversationId || '').trim();
    if (!cid) continue;
    const transcriptBytes = Math.max(0, Number(s.transcriptBytes) || 0);
    const mediaBytes = Math.max(0, Number(s.mediaBytes) || 0);
    const tempSystemBytes = Math.max(0, Number(s.tempSystemBytes) || 0);
    const artifactOtherBytes = Math.max(0, Number(s.artifactOtherBytes) || 0);
    const totalBytes = Math.max(
      0,
      Number.isFinite(Number(s.totalBytes))
        ? Number(s.totalBytes)
        : (transcriptBytes + mediaBytes + tempSystemBytes + artifactOtherBytes)
    );
    const reclaimableBytes = Math.max(0, Number(s.reclaimableBytes) || 0);
    const reclaimableFileCount = Math.max(0, Number(s.reclaimableFileCount) || 0);
    const fileCount = Math.max(0, Number(s.fileCount) || 0);
    const title = String(s.title || '').trim();

    computedTotals.totalBytes += totalBytes;
    computedTotals.transcriptBytes += transcriptBytes;
    computedTotals.mediaBytes += mediaBytes;
    computedTotals.tempSystemBytes += tempSystemBytes;
    computedTotals.artifactOtherBytes += artifactOtherBytes;
    computedTotals.reclaimableBytes += reclaimableBytes;
    computedTotals.reclaimableFileCount += reclaimableFileCount;
    computedTotals.fileCount += fileCount;

    normalizedSessions.push({
      conversationId: cid,
      title: title || cid,
      totalBytes,
      transcriptBytes,
      mediaBytes,
      tempSystemBytes,
      artifactOtherBytes,
      reclaimableBytes,
      reclaimableFileCount,
      fileCount,
      updatedAtMs: Number(s.updatedAtMs) || 0
    });
  }

  const incomingTotals = (!Array.isArray(scanSummary) && scanSummary?.totals && typeof scanSummary.totals === 'object')
    ? scanSummary.totals
    : null;
  const totals = {
    totalBytes: incomingTotals && Number.isFinite(Number(incomingTotals.totalBytes)) ? Math.max(0, Number(incomingTotals.totalBytes)) : computedTotals.totalBytes,
    transcriptBytes: incomingTotals && Number.isFinite(Number(incomingTotals.transcriptBytes)) ? Math.max(0, Number(incomingTotals.transcriptBytes)) : computedTotals.transcriptBytes,
    mediaBytes: incomingTotals && Number.isFinite(Number(incomingTotals.mediaBytes)) ? Math.max(0, Number(incomingTotals.mediaBytes)) : computedTotals.mediaBytes,
    tempSystemBytes: incomingTotals && Number.isFinite(Number(incomingTotals.tempSystemBytes)) ? Math.max(0, Number(incomingTotals.tempSystemBytes)) : computedTotals.tempSystemBytes,
    artifactOtherBytes: incomingTotals && Number.isFinite(Number(incomingTotals.artifactOtherBytes)) ? Math.max(0, Number(incomingTotals.artifactOtherBytes)) : computedTotals.artifactOtherBytes,
    reclaimableBytes: incomingTotals && Number.isFinite(Number(incomingTotals.reclaimableBytes)) ? Math.max(0, Number(incomingTotals.reclaimableBytes)) : computedTotals.reclaimableBytes,
    reclaimableFileCount: incomingTotals && Number.isFinite(Number(incomingTotals.reclaimableFileCount)) ? Math.max(0, Number(incomingTotals.reclaimableFileCount)) : computedTotals.reclaimableFileCount,
    fileCount: incomingTotals && Number.isFinite(Number(incomingTotals.fileCount)) ? Math.max(0, Number(incomingTotals.fileCount)) : computedTotals.fileCount,
    sessionCount: normalizedSessions.length
  };

  const sortedByTotal = normalizedSessions
    .slice()
    .sort((a, b) => (b.totalBytes - a.totalBytes) || (b.updatedAtMs - a.updatedAtMs) || a.conversationId.localeCompare(b.conversationId));

  const toSharePct = (part, whole) => (whole > 0 ? Number(((part / whole) * 100).toFixed(1)) : 0);

  const topSessions = sortedByTotal
    .filter((s) => s.totalBytes > 0)
    .slice(0, 3)
    .map((s, idx) => ({
      rank: idx + 1,
      conversationId: s.conversationId,
      title: s.title,
      totalBytes: s.totalBytes,
      mediaBytes: s.mediaBytes,
      tempSystemBytes: s.tempSystemBytes,
      reclaimableBytes: s.reclaimableBytes,
      transcriptBytes: s.transcriptBytes,
      artifactOtherBytes: s.artifactOtherBytes,
      shareOfTotalPct: toSharePct(s.totalBytes, totals.totalBytes),
      isHuge: s.totalBytes >= hugeSessionThresholdBytes
    }));

  const hugeSessions = sortedByTotal
    .filter((s) => s.totalBytes >= hugeSessionThresholdBytes)
    .map((s, idx) => ({
      rank: idx + 1,
      conversationId: s.conversationId,
      title: s.title,
      totalBytes: s.totalBytes,
      mediaBytes: s.mediaBytes,
      tempSystemBytes: s.tempSystemBytes,
      reclaimableBytes: s.reclaimableBytes,
      shareOfTotalPct: toSharePct(s.totalBytes, totals.totalBytes)
    }));
  const topHugeSessions = hugeSessions.slice(0, 3);
  const hugeSessionsTotalBytes = hugeSessions.reduce((acc, s) => acc + s.totalBytes, 0);
  const hugeSessionIds = hugeSessions.map((s) => s.conversationId);

  const heavyMediaSessions = normalizedSessions
    .filter((s) => s.totalBytes > 0 && s.mediaBytes >= heavyMediaMinBytes && (s.mediaBytes / s.totalBytes) >= heavyMediaRatioThreshold)
    .sort((a, b) => (b.mediaBytes - a.mediaBytes) || (b.totalBytes - a.totalBytes) || a.conversationId.localeCompare(b.conversationId))
    .map((s) => {
      const ratio = s.mediaBytes / s.totalBytes;
      return {
        conversationId: s.conversationId,
        title: s.title,
        totalBytes: s.totalBytes,
        mediaBytes: s.mediaBytes,
        mediaRatio: Number(ratio.toFixed(4)),
        mediaSharePct: Number((ratio * 100).toFixed(1))
      };
    });
  const heavyMediaTotalBytes = heavyMediaSessions.reduce((acc, s) => acc + s.mediaBytes, 0);
  const heavyMediaSessionIds = heavyMediaSessions.map((s) => s.conversationId);

  const reclaimableSessions = normalizedSessions.filter((s) => s.reclaimableBytes > 0);
  const reclaimableSessionIds = reclaimableSessions.map((s) => s.conversationId);
  const reclaimSummary = {
    reclaimableBytes: totals.reclaimableBytes,
    reclaimableFileCount: totals.reclaimableFileCount,
    reclaimableSessionCount: reclaimableSessions.length,
    reclaimableSessionIds,
    tempSystemBytes: totals.tempSystemBytes,
    reclaimShareOfTotalPct: toSharePct(totals.reclaimableBytes, totals.totalBytes)
  };

  const maxSingleSessionBytes = sortedByTotal[0]?.totalBytes || 0;
  let grade = 'healthy';
  if (
    totals.totalBytes >= bloatedTotalBytes
    || totals.reclaimableBytes >= bloatedReclaimBytes
    || hugeSessions.length >= 3
    || maxSingleSessionBytes >= hugeSessionThresholdBytes * 4
    || (hugeSessions.length >= 1 && totals.reclaimableBytes >= moderateReclaimBytes && totals.totalBytes >= moderateTotalBytes)
  ) {
    grade = 'bloated';
  } else if (
    totals.totalBytes >= moderateTotalBytes
    || totals.reclaimableBytes >= moderateReclaimBytes
    || hugeSessions.length >= 1
    || heavyMediaSessions.length >= 1
  ) {
    grade = 'moderate';
  }

  let penalty = 0;
  if (totals.totalBytes > 0) {
    penalty += Math.min(30, Math.round((totals.totalBytes / bloatedTotalBytes) * 28));
  }
  if (totals.reclaimableBytes > 0) {
    penalty += Math.min(28, Math.round((totals.reclaimableBytes / bloatedReclaimBytes) * 26));
  }
  penalty += Math.min(24, hugeSessions.length * 8);
  penalty += Math.min(18, heavyMediaSessions.length * 6);
  let score = Math.max(10, Math.min(100, 100 - penalty));
  if (grade === 'healthy' && score < 82) score = 85;
  if (grade === 'moderate' && (score >= 85 || score < 50)) score = Math.max(55, Math.min(82, score));
  if (grade === 'bloated' && score >= 55) score = Math.min(52, score);

  const recommendations = [];
  if (reclaimSummary.reclaimableBytes > 0) {
    recommendations.push({
      id: 'rec-reclaim-temp-logs',
      actionType: 'reclaim_temp_logs',
      severity: reclaimSummary.reclaimableBytes >= moderateReclaimBytes ? 'high' : 'medium',
      count: reclaimSummary.reclaimableSessionCount,
      targetBytes: reclaimSummary.reclaimableBytes,
      sessionIds: reclaimableSessionIds,
      titleZh: '一键勾选并安全回收过期临时日志',
      titleEn: 'Select & safely reclaim expired temp logs',
      detailZh: `共有 ${reclaimSummary.reclaimableSessionCount} 个会话包含 ${formatHealthBytes(reclaimSummary.reclaimableBytes)} 过期步骤输出与草稿，可无损释放并保留全部核心对话与产物`,
      detailEn: `${reclaimSummary.reclaimableSessionCount} sessions hold ${formatHealthBytes(reclaimSummary.reclaimableBytes)} of expired temp logs and scratch files that can be safely reclaimed`
    });
  }
  if (hugeSessions.length > 0) {
    recommendations.push({
      id: 'rec-filter-huge-sessions',
      actionType: 'filter_huge_sessions',
      severity: hugeSessions.length >= 2 ? 'high' : 'medium',
      count: hugeSessions.length,
      targetBytes: hugeSessionsTotalBytes,
      sessionIds: hugeSessionIds,
      titleZh: `筛选巨型会话 (>= ${formatHealthBytes(hugeSessionThresholdBytes)})`,
      titleEn: `Filter huge sessions (>= ${formatHealthBytes(hugeSessionThresholdBytes)})`,
      detailZh: `识别出 ${hugeSessions.length} 个超 50MB 巨型会话（合计 ${formatHealthBytes(hugeSessionsTotalBytes)}），建议一键筛选优先治理空间大户`,
      detailEn: `Detected ${hugeSessions.length} huge sessions totaling ${formatHealthBytes(hugeSessionsTotalBytes)}; filter to inspect top disk consumers`
    });
  }
  if (heavyMediaSessions.length > 0) {
    recommendations.push({
      id: 'rec-inspect-heavy-media',
      actionType: 'inspect_heavy_media',
      severity: 'medium',
      count: heavyMediaSessions.length,
      targetBytes: heavyMediaTotalBytes,
      sessionIds: heavyMediaSessionIds,
      titleZh: '检视重度媒体附件会话',
      titleEn: 'Inspect media-heavy sessions',
      detailZh: `${heavyMediaSessions.length} 个会话的媒体附件占比 >= 60% 且超过 10MB（附件合计 ${formatHealthBytes(heavyMediaTotalBytes)}），所有媒体均处于保护状态`,
      detailEn: `${heavyMediaSessions.length} sessions have >= 60% media share (>= 10MB, totaling ${formatHealthBytes(heavyMediaTotalBytes)}); attachments remain protected`
    });
  }
  recommendations.push({
    id: 'rec-export-markdown-report',
    actionType: 'export_markdown_report',
    severity: 'info',
    count: totals.sessionCount,
    targetBytes: totals.totalBytes,
    sessionIds: [],
    titleZh: '导出 Markdown 空间体检摘要',
    titleEn: 'Export Markdown storage health summary',
    detailZh: '复制结构化空间分布与 Top 会话体检摘要，便于归档或排查空间增长趋势',
    detailEn: 'Copy a structured Markdown health summary of category breakdown and top sessions'
  });

  const reportCore = {
    grade,
    score,
    thresholds: {
      hugeSessionThresholdBytes,
      heavyMediaRatioThreshold,
      heavyMediaMinBytes,
      moderateTotalBytes,
      bloatedTotalBytes,
      moderateReclaimBytes,
      bloatedReclaimBytes
    },
    totals,
    topSessions,
    hugeSessions,
    topHugeSessions,
    hugeSessionCount: hugeSessions.length,
    hugeSessionsTotalBytes,
    hugeSessionIds,
    heavyMediaSessions,
    heavyMediaSessionCount: heavyMediaSessions.length,
    heavyMediaTotalBytes,
    heavyMediaSessionIds,
    reclaimSummary,
    recommendations
  };

  return {
    ...reportCore,
    markdownSummary: formatStorageHealthMarkdown(reportCore, { lang: options.lang || 'zh-CN' })
  };
}

function isAppendProneRelDir(relDir) {
  const posix = toPosixRelPath(relDir);
  if (!posix || posix === '.') return false;
  if (
    posix === '.system_generated'
    || posix.startsWith('.system_generated/')
    || posix === 'steps'
    || posix.startsWith('steps/')
    || posix === 'tasks'
    || posix.startsWith('tasks/')
    || posix === 'tmp'
    || posix.startsWith('tmp/')
    || posix === 'cache'
    || posix.startsWith('cache/')
    || posix === 'scratch'
    || posix.startsWith('scratch/')
  ) {
    return true;
  }
  const segments = posix.split('/');
  return segments.some((seg) => (
    seg === 'steps'
    || seg === 'tasks'
    || seg === 'tmp'
    || seg === 'cache'
    || seg === '.system_generated'
  ));
}

function isPrunableTempSubdir(relDir) {
  const posix = toPosixRelPath(relDir);
  if (!posix || posix === '.' || posix === '.system_generated') return false;
  if (posix === 'scratch' || posix.startsWith('scratch/')) return true;
  if (posix.startsWith('.system_generated/steps/')) return true;
  if (posix === '.system_generated/tasks' || posix.startsWith('.system_generated/tasks/')) return true;
  if (posix === '.system_generated/tmp' || posix.startsWith('.system_generated/tmp/')) return true;
  if (posix === '.system_generated/cache' || posix.startsWith('.system_generated/cache/')) return true;
  return false;
}

function computeDirFilesFingerprint(files) {
  if (!Array.isArray(files) || files.length === 0) return '';
  return files
    .map((f) => `${String(f.name || '')}:${Number(f.size) || 0}:${Number(f.mtimeMs) || 0}`)
    .sort()
    .join('|');
}

function getSnapshotLatestMtimeMs(snap) {
  if (!snap || typeof snap !== 'object') return 0;
  let latest = Number(snap.pbMeta?.mtimeMs) || 0;
  if (Array.isArray(snap.convDbFiles)) {
    for (const dbItem of snap.convDbFiles) {
      if (Number(dbItem?.mtimeMs) > latest) latest = Number(dbItem.mtimeMs);
    }
  }
  if (snap.dirs && typeof snap.dirs === 'object') {
    for (const dirNode of Object.values(snap.dirs)) {
      if (!dirNode || typeof dirNode !== 'object') continue;
      if (Number(dirNode.mtimeMs) > latest) latest = Number(dirNode.mtimeMs);
      if (Array.isArray(dirNode.files)) {
        for (const f of dirNode.files) {
          if (Number(f?.mtimeMs) > latest) latest = Number(f.mtimeMs);
        }
      }
    }
  }
  return latest;
}

function buildCandidateDedupKey(sessionDir, relPath) {
  return `${normalizeFsPathForCompare(sessionDir)}::${toPosixRelPath(relPath)}`;
}

function isSessionActiveForFingerprintCheck(cid, prevSnap, pbMeta, dirtyRelDirs, policy, options = {}, convDbFiles = []) {
  if (options && typeof options.activeConversationId === 'string' && options.activeConversationId.trim() === cid) {
    return true;
  }
  if (options && options.activeConversationIds) {
    if (options.activeConversationIds instanceof Set) {
      if (options.activeConversationIds.has(cid)) return true;
    } else if (Array.isArray(options.activeConversationIds)) {
      if (options.activeConversationIds.some((id) => String(id || '').trim() === cid)) return true;
    }
  }
  if (dirtyRelDirs && dirtyRelDirs.size > 0) return true;
  if (
    prevSnap
    && prevSnap.pbMeta
    && (
      Boolean(prevSnap.pbMeta.exists) !== Boolean(pbMeta.exists)
      || Number(prevSnap.pbMeta.size) !== Number(pbMeta.size)
      || Number(prevSnap.pbMeta.mtimeMs) !== Number(pbMeta.mtimeMs)
    )
  ) {
    return true;
  }
  if (prevSnap && !areConvDbFilesEqual(prevSnap.convDbFiles, convDbFiles)) {
    return true;
  }
  const activeWindowMs = Number.isFinite(Number(options?.activeSessionWindowMs))
    ? Math.max(0, Number(options.activeSessionWindowMs))
    : DAY_MS;
  if (activeWindowMs <= 0) return false;
  const latestMtimeMs = getSnapshotLatestMtimeMs(prevSnap);
  return latestMtimeMs > 0 && Math.max(0, policy.nowMs - latestMtimeMs) <= activeWindowMs;
}

function mergeSessionStats(existing, incoming) {
  if (!existing) return incoming;
  if (!incoming) return existing;

  const existingCandidates = Array.isArray(existing.reclaimCandidates) ? existing.reclaimCandidates : [];
  const incomingCandidates = Array.isArray(incoming.reclaimCandidates) ? incoming.reclaimCandidates : [];
  const mergedCandidates = [];
  const seenCandidateKeys = new Set();

  const pushCandidate = (rawCand, fallbackAppDir, fallbackSessDir) => {
    if (!rawCand || typeof rawCand !== 'object') return;
    const posixRel = toPosixRelPath(rawCand.relPath);
    if (!posixRel) return;
    const rawSessDir = rawCand.sessionDir || fallbackSessDir;
    if (!rawSessDir) return;
    const candSessionDir = path.resolve(rawSessDir);
    const candAppDataDir = path.resolve(
      rawCand.appDataDir || fallbackAppDir || path.dirname(path.dirname(candSessionDir))
    );
    const key = buildCandidateDedupKey(candSessionDir, posixRel);
    if (seenCandidateKeys.has(key)) return;
    seenCandidateKeys.add(key);
    mergedCandidates.push({
      ...rawCand,
      appDataDir: candAppDataDir,
      sessionDir: candSessionDir,
      relPath: posixRel
    });
  };

  for (const c of existingCandidates) {
    pushCandidate(c, existing.appDataDir, existing.sessionDir);
  }
  for (const c of incomingCandidates) {
    pushCandidate(c, incoming.appDataDir, incoming.sessionDir);
  }

  const prevFromCache = Boolean(existing.fromCache);
  const nextFromCache = Boolean(incoming.fromCache);

  existing.totalBytes += incoming.totalBytes;
  existing.transcriptBytes += incoming.transcriptBytes;
  existing.mediaBytes += incoming.mediaBytes;
  existing.tempSystemBytes += incoming.tempSystemBytes;
  existing.artifactOtherBytes += incoming.artifactOtherBytes;
  existing.fileCount += incoming.fileCount;
  existing.protectedBytes += incoming.protectedBytes;
  existing.updatedAtMs = Math.max(existing.updatedAtMs, incoming.updatedAtMs);
  existing.fromCache = prevFromCache && nextFromCache;
  existing.partialCacheHit = Boolean(
    existing.partialCacheHit || incoming.partialCacheHit || (prevFromCache !== nextFromCache)
  );
  existing.reclaimCandidates = mergedCandidates;
  existing.reclaimableFileCount = mergedCandidates.length;
  existing.reclaimableBytes = mergedCandidates.reduce((sum, c) => sum + (Number(c.size) || 0), 0);

  if (!existing.title && incoming.title) {
    existing.title = incoming.title;
  }
  if (!existing.pbPath && incoming.pbPath) {
    existing.pbPath = incoming.pbPath;
  }

  const existingConvDbPaths = Array.isArray(existing.convDbPaths) ? existing.convDbPaths.slice() : [];
  const incomingConvDbPaths = Array.isArray(incoming.convDbPaths) ? incoming.convDbPaths : [];
  const seenConvDbNorms = new Set(existingConvDbPaths.map((d) => normalizeFsPathForCompare(d)));
  for (const dp of incomingConvDbPaths) {
    if (!dp) continue;
    const norm = normalizeFsPathForCompare(dp);
    if (!seenConvDbNorms.has(norm)) {
      seenConvDbNorms.add(norm);
      existingConvDbPaths.push(dp);
    }
  }
  existing.convDbPaths = existingConvDbPaths;

  const existingSessionDirs = Array.isArray(existing.sourceSessionDirs)
    ? existing.sourceSessionDirs.slice()
    : (existing.sessionDir ? [existing.sessionDir] : []);
  const incomingSessionDirs = Array.isArray(incoming.sourceSessionDirs)
    ? incoming.sourceSessionDirs
    : (incoming.sessionDir ? [incoming.sessionDir] : []);
  const seenSessionDirNorms = new Set(existingSessionDirs.map((d) => normalizeFsPathForCompare(d)));
  for (const sd of incomingSessionDirs) {
    if (!sd) continue;
    const norm = normalizeFsPathForCompare(sd);
    if (!seenSessionDirNorms.has(norm)) {
      seenSessionDirNorms.add(norm);
      existingSessionDirs.push(sd);
    }
  }
  existing.sourceSessionDirs = existingSessionDirs;

  const existingAppDirs = Array.isArray(existing.sourceAppDataDirs)
    ? existing.sourceAppDataDirs.slice()
    : (existing.appDataDir ? [existing.appDataDir] : []);
  const incomingAppDirs = Array.isArray(incoming.sourceAppDataDirs)
    ? incoming.sourceAppDataDirs
    : (incoming.appDataDir ? [incoming.appDataDir] : []);
  const seenAppDirNorms = new Set(existingAppDirs.map((d) => normalizeFsPathForCompare(d)));
  for (const ad of incomingAppDirs) {
    if (!ad) continue;
    const norm = normalizeFsPathForCompare(ad);
    if (!seenAppDirNorms.has(norm)) {
      seenAppDirNorms.add(norm);
      existingAppDirs.push(ad);
    }
  }
  existing.sourceAppDataDirs = existingAppDirs;

  return existing;
}

function aggregateSessionFromSnapshot(conversationId, appDataDir, sessionBrainDir, pbPath, snapshot, policy, metaFlags = {}) {
  const acc = createEmptyCategoryBreakdown();
  let latestMtimeMs = 0;

  if (snapshot.pbMeta && snapshot.pbMeta.exists && snapshot.pbMeta.size > 0) {
    const sz = Number(snapshot.pbMeta.size) || 0;
    acc.transcriptBytes += sz;
    acc.totalBytes += sz;
    acc.fileCount += 1;
    if (snapshot.pbMeta.mtimeMs > latestMtimeMs) {
      latestMtimeMs = snapshot.pbMeta.mtimeMs;
    }
  }

  const convDbPaths = [];
  if (Array.isArray(snapshot.convDbFiles)) {
    for (const dbItem of snapshot.convDbFiles) {
      if (!dbItem || typeof dbItem !== 'object') continue;
      const sz = Math.max(0, Number(dbItem.size) || 0);
      acc.transcriptBytes += sz;
      acc.totalBytes += sz;
      acc.fileCount += 1;
      if (Number(dbItem.mtimeMs) > latestMtimeMs) {
        latestMtimeMs = Number(dbItem.mtimeMs);
      }
      if (dbItem.name) {
        convDbPaths.push(path.join(appDataDir, 'conversations', dbItem.name));
      }
    }
  }

  const reclaimCandidates = [];
  const dirs = snapshot.dirs && typeof snapshot.dirs === 'object' ? snapshot.dirs : {};
  for (const relDir of Object.keys(dirs)) {
    const dirNode = dirs[relDir];
    if (!dirNode || !Array.isArray(dirNode.files)) continue;
    if (Number(dirNode.mtimeMs) > latestMtimeMs) {
      latestMtimeMs = Number(dirNode.mtimeMs);
    }
    for (const f of dirNode.files) {
      const sz = Number(f.size) || 0;
      const cat = STORAGE_CATEGORIES.includes(f.category) ? f.category : 'artifactOtherBytes';
      acc[cat] += sz;
      acc.totalBytes += sz;
      acc.fileCount += 1;
      if (Number(f.mtimeMs) > latestMtimeMs) {
        latestMtimeMs = Number(f.mtimeMs);
      }
      if (cat === 'tempSystemBytes') {
        const relFile = toPosixRelPath(relDir === '.' ? f.name : `${relDir}/${f.name}`);
        const candidate = {
          appDataDir,
          sessionDir: sessionBrainDir,
          relPath: relFile,
          size: sz,
          mtimeMs: Number(f.mtimeMs) || 0,
          category: 'tempSystemBytes',
          protected: false,
          tempKind: f.tempKind || classifyTempSystemSubkind(relFile)
        };
        if (isTempCandidateReclaimable(candidate, policy)) {
          acc.reclaimableBytes += sz;
          acc.reclaimableFileCount += 1;
          reclaimCandidates.push(candidate);
        }
      }
    }
  }

  return {
    conversationId,
    title: typeof snapshot.title === 'string' && snapshot.title ? snapshot.title : '',
    appDataDir,
    sessionDir: sessionBrainDir,
    sourceAppDataDirs: [appDataDir],
    sourceSessionDirs: [sessionBrainDir],
    pbPath: snapshot.pbMeta?.exists ? pbPath : null,
    convDbPaths,
    totalBytes: acc.totalBytes,
    transcriptBytes: acc.transcriptBytes,
    mediaBytes: acc.mediaBytes,
    tempSystemBytes: acc.tempSystemBytes,
    artifactOtherBytes: acc.artifactOtherBytes,
    reclaimableBytes: acc.reclaimableBytes,
    reclaimableFileCount: acc.reclaimableFileCount,
    fileCount: acc.fileCount,
    protectedBytes: acc.transcriptBytes,
    updatedAtMs: latestMtimeMs,
    fromCache: Boolean(metaFlags.fromCache),
    partialCacheHit: Boolean(metaFlags.partialCacheHit),
    reclaimCandidates
  };
}

function createSessionStorageScanner(baseOptions = {}) {
  const fsImpl = baseOptions.fs || fs;
  const fsp = fsImpl.promises;
  const persistThrottleMs = Number.isFinite(Number(baseOptions.persistThrottleMs))
    ? Math.max(0, Number(baseOptions.persistThrottleMs))
    : DEFAULT_CACHE_PERSIST_THROTTLE_MS;
  const yieldEveryOps = Number.isFinite(Number(baseOptions.yieldEveryOps))
    ? Math.max(4, Number(baseOptions.yieldEveryOps))
    : DEFAULT_YIELD_EVERY_OPS;

  let loadedCachePath = '';
  let loadedCacheMtimeMs = -1;
  let loadedCacheSize = -1;
  let cacheLoaded = false;
  let cacheDirty = false;
  let lastPersistAtMs = 0;
  let pendingPersistTimer = null;
  let activePersistPromise = null;

  const sessionCacheMap = new Map();

  async function extractSessionTitleFastAsync(sessionBrainDir) {
    if (!sessionBrainDir) return '';
    try {
      for (const metaName of ['conversation_meta.json', 'metadata.json', 'session_meta.json']) {
        const metaPath = path.join(sessionBrainDir, metaName);
        if (fsImpl.existsSync(metaPath)) {
          const raw = await fsp.readFile(metaPath, 'utf8');
          const obj = JSON.parse(raw);
          const cand = String(obj?.title || obj?.summary || obj?.name || '').trim();
          if (cand) return cand.slice(0, 80);
        }
      }
      for (const relLog of ['.system_generated/logs/transcript.jsonl', 'transcript.jsonl']) {
        const logPath = path.join(sessionBrainDir, relLog);
        if (!fsImpl.existsSync(logPath)) continue;
        const fh = await fsp.open(logPath, 'r');
        try {
          const buf = Buffer.alloc(8192);
          const { bytesRead } = await fh.read(buf, 0, 8192, 0);
          if (bytesRead <= 0) continue;
          const headStr = buf.subarray(0, bytesRead).toString('utf8');
          const lines = headStr.split(/\r?\n/);
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith('{')) continue;
            try {
              const entry = JSON.parse(trimmed);
              const rawTxt = String(entry?.title || entry?.summary || entry?.content || entry?.text || entry?.message?.content || '').trim();
              const clean = rawTxt
                .replace(/<USER_REQUEST>|<\/USER_REQUEST>|<CONTEXT_SUMMARY>[\s\S]*/gi, ' ')
                .replace(/\s+/g, ' ')
                .trim();
              if (clean && clean.length >= 2) return clean.slice(0, 64);
            } catch { }
          }
        } finally {
          await fh.close().catch(() => {});
        }
      }
    } catch { }
    return '';
  }

  function buildSessionCacheKey(appDataDir, conversationId) {
    const normDir = process.platform === 'win32'
      ? path.resolve(appDataDir).toLowerCase()
      : path.resolve(appDataDir);
    return `${normDir}::${conversationId}`;
  }

  async function ensureCacheLoaded(options = {}) {
    if (activePersistPromise) {
      await activePersistPromise.catch(() => {});
    }
    const dirs = resolveAppDataDirs({ ...baseOptions, ...options });
    const targetCachePath = resolveCacheFilePath({ ...baseOptions, ...options }, dirs[0] || '');
    const diskStat = await safeLstat(fsp, targetCachePath);
    const hasValidDiskFile = Boolean(diskStat && diskStat.isFile() && !diskStat.isSymbolicLink());
    const diskMtimeMs = hasValidDiskFile ? Number(diskStat.mtimeMs) : -1;
    const diskSize = hasValidDiskFile ? Number(diskStat.size) : -1;

    if (
      cacheLoaded
      && loadedCachePath === targetCachePath
      && diskMtimeMs === loadedCacheMtimeMs
      && diskSize === loadedCacheSize
    ) {
      return targetCachePath;
    }

    loadedCachePath = targetCachePath;
    loadedCacheMtimeMs = diskMtimeMs;
    loadedCacheSize = diskSize;
    cacheLoaded = true;
    cacheDirty = false;
    sessionCacheMap.clear();

    if (hasValidDiskFile) {
      const diskData = await readJsonIfExistsAsync(fsp, targetCachePath);
      if (diskData && diskData.version === CACHE_SCHEMA_VERSION && diskData.sessions && typeof diskData.sessions === 'object') {
        for (const [k, v] of Object.entries(diskData.sessions)) {
          if (v && typeof v === 'object' && v.conversationId) {
            sessionCacheMap.set(k, v);
          }
        }
      }
    }
    return targetCachePath;
  }

  function serializeCachePayload() {
    const sessions = {};
    for (const [k, v] of sessionCacheMap.entries()) {
      sessions[k] = v;
    }
    return {
      version: CACHE_SCHEMA_VERSION,
      savedAt: Date.now(),
      sessions
    };
  }

  async function flushCache(options = {}) {
    if (pendingPersistTimer) {
      clearTimeout(pendingPersistTimer);
      pendingPersistTimer = null;
    }
    if (!cacheDirty && !options.force) {
      if (activePersistPromise) await activePersistPromise;
      return { persisted: false, cachePath: loadedCachePath };
    }
    const dirs = resolveAppDataDirs({ ...baseOptions, ...options });
    const targetPath = loadedCachePath || resolveCacheFilePath({ ...baseOptions, ...options }, dirs[0] || '');
    loadedCachePath = targetPath;
    cacheDirty = false;
    lastPersistAtMs = Date.now();

    const payload = serializeCachePayload();
    const run = atomicWriteJsonAsync(fsp, targetPath, payload).finally(() => {
      if (activePersistPromise === run) activePersistPromise = null;
    });
    activePersistPromise = run;
    await run;
    const afterStat = await safeLstat(fsp, targetPath);
    if (afterStat && afterStat.isFile() && !afterStat.isSymbolicLink()) {
      loadedCacheMtimeMs = Number(afterStat.mtimeMs);
      loadedCacheSize = Number(afterStat.size);
      cacheLoaded = true;
    }
    return { persisted: true, cachePath: targetPath };
  }

  function scheduleCachePersist(options = {}) {
    cacheDirty = true;
    if (options.persistNow === true || persistThrottleMs === 0) {
      return flushCache(options);
    }
    const elapsed = Date.now() - lastPersistAtMs;
    if (elapsed >= persistThrottleMs && !pendingPersistTimer) {
      return flushCache(options);
    }
    if (!pendingPersistTimer) {
      const wait = Math.max(20, persistThrottleMs - Math.max(0, elapsed));
      pendingPersistTimer = setTimeout(() => {
        pendingPersistTimer = null;
        flushCache(options).catch(() => {});
      }, wait);
      if (pendingPersistTimer && typeof pendingPersistTimer.unref === 'function') {
        pendingPersistTimer.unref();
      }
    }
    return Promise.resolve({ persisted: false, scheduled: true, cachePath: loadedCachePath });
  }

  function invalidateSessionCache(conversationId = null, appDataDir = null) {
    if (!conversationId) {
      if (sessionCacheMap.size > 0) {
        sessionCacheMap.clear();
        cacheDirty = true;
      }
      return;
    }
    const cid = String(conversationId).trim();
    if (appDataDir) {
      const key = buildSessionCacheKey(appDataDir, cid);
      if (sessionCacheMap.delete(key)) cacheDirty = true;
      return;
    }
    for (const [k, v] of Array.from(sessionCacheMap.entries())) {
      if (v && v.conversationId === cid) {
        sessionCacheMap.delete(k);
        cacheDirty = true;
      }
    }
  }

  async function scanSingleSessionInternal(conversationId, appDataDir, options = {}, metrics = null) {
    const cid = String(conversationId || '').trim();
    if (!isValidConversationId(cid)) {
      throw new Error(`无效的会话 ID: ${cid}`);
    }
    const resolvedAppDir = path.resolve(appDataDir);
    const sessionBrainDir = path.join(resolvedAppDir, 'brain', cid);
    const pbPath = path.join(resolvedAppDir, 'conversations', `${cid}.pb`);
    const policy = options._normalizedPolicy || normalizeReclaimPolicy({ ...baseOptions, ...options });
    const forceRefresh = Boolean(options.forceRefresh);

    const cacheKey = buildSessionCacheKey(resolvedAppDir, cid);
    const prevSnap = !forceRefresh ? sessionCacheMap.get(cacheKey) : null;

    let opCounter = 0;
    const bumpOp = async (kind) => {
      if (metrics) {
        if (kind === 'readdir') metrics.readdirCount += 1;
        else if (kind === 'stat') metrics.statCount += 1;
      }
      opCounter += 1;
      if (opCounter % yieldEveryOps === 0) {
        await yieldEventLoop();
      }
    };

    await bumpOp('stat');
    const pbStat = await safeLstat(fsp, pbPath);
    const pbMeta = (pbStat && pbStat.isFile() && !pbStat.isSymbolicLink())
      ? { exists: true, size: pbStat.size, mtimeMs: pbStat.mtimeMs }
      : { exists: false, size: 0, mtimeMs: 0 };

    const convDbFiles = [];
    for (const suffix of PROTECTED_SQLITE_SUFFIXES) {
      const dbFilePath = path.join(resolvedAppDir, 'conversations', `${cid}${suffix}`);
      await bumpOp('stat');
      const dbStat = await safeLstat(fsp, dbFilePath);
      if (dbStat && dbStat.isFile() && !dbStat.isSymbolicLink()) {
        convDbFiles.push({
          name: `${cid}${suffix}`,
          size: dbStat.size,
          mtimeMs: dbStat.mtimeMs
        });
      }
    }
    const hasConvDb = convDbFiles.length > 0;

    await bumpOp('stat');
    const brainRootStat = await safeLstat(fsp, sessionBrainDir);
    const brainExists = Boolean(brainRootStat && brainRootStat.isDirectory() && !brainRootStat.isSymbolicLink());

    if (!brainExists && !pbMeta.exists && !hasConvDb) {
      if (sessionCacheMap.delete(cacheKey)) {
        cacheDirty = true;
      }
      return null;
    }

    const nextDirs = {};
    let hadAnyReaddir = false;
    let reusedDirCount = 0;

    if (brainExists) {
      const hotRelCandidates = [
        '.system_generated/logs/transcript.jsonl',
        '.system_generated/logs/transcript_full.jsonl',
        'transcript.jsonl'
      ];
      const currentHotFiles = {};
      for (const hotRel of hotRelCandidates) {
        const hotAbs = path.join(sessionBrainDir, ...hotRel.split('/'));
        await bumpOp('stat');
        const hotSt = await safeLstat(fsp, hotAbs);
        if (hotSt && hotSt.isFile() && !hotSt.isSymbolicLink()) {
          currentHotFiles[hotRel] = { size: hotSt.size, mtimeMs: hotSt.mtimeMs };
        }
      }

      const dirtyRelDirs = new Set();
      if (prevSnap && prevSnap.hotFiles) {
        const allHotKeys = new Set([
          ...Object.keys(prevSnap.hotFiles),
          ...Object.keys(currentHotFiles)
        ]);
        for (const hk of allHotKeys) {
          const p = prevSnap.hotFiles[hk];
          const c = currentHotFiles[hk];
          if (!p || !c || p.size !== c.size || p.mtimeMs !== c.mtimeMs) {
            const parentRel = path.posix.dirname(hk);
            dirtyRelDirs.add(parentRel === '' ? '.' : parentRel);
          }
        }
      }

      const isActiveSession = isSessionActiveForFingerprintCheck(
        cid,
        prevSnap,
        pbMeta,
        dirtyRelDirs,
        policy,
        options,
        convDbFiles
      );

      const queue = [{ relDir: '.', absDir: sessionBrainDir, knownStat: brainRootStat }];
      while (queue.length > 0) {
        const item = queue.shift();
        const { relDir, absDir } = item;
        let dirStat = item.knownStat;
        if (!dirStat) {
          await bumpOp('stat');
          dirStat = await safeLstat(fsp, absDir);
        }
        if (!dirStat || !dirStat.isDirectory() || dirStat.isSymbolicLink()) {
          continue;
        }

        const prevDirNode = prevSnap && prevSnap.dirs ? prevSnap.dirs[relDir] : null;
        if (
          prevDirNode &&
          Number(prevDirNode.mtimeMs) === Number(dirStat.mtimeMs) &&
          !dirtyRelDirs.has(relDir) &&
          Array.isArray(prevDirNode.childDirs) &&
          Array.isArray(prevDirNode.files)
        ) {
          let filesFingerprintMatched = true;
          const isTopLevelDir = relDir === '.';
          const dirRevalidateDue = isDirectoryDueForRevalidation(prevDirNode, policy, { ...baseOptions, ...options });
          const shouldVerifyFiles = isActiveSession || isAppendProneRelDir(relDir) || isTopLevelDir || dirRevalidateDue;
          if (shouldVerifyFiles && prevDirNode.files.length > 0) {
            for (const cachedFile of prevDirNode.files) {
              const fileAbs = path.join(absDir, cachedFile.name);
              await bumpOp('stat');
              const fileSt = await safeLstat(fsp, fileAbs);
              if (
                !fileSt
                || !fileSt.isFile()
                || fileSt.isSymbolicLink()
                || Number(fileSt.size) !== Number(cachedFile.size)
                || Number(fileSt.mtimeMs) !== Number(cachedFile.mtimeMs)
              ) {
                filesFingerprintMatched = false;
                break;
              }
            }
          }
          if (filesFingerprintMatched) {
            reusedDirCount += 1;
            const reusedDirNode = (shouldVerifyFiles && Number(prevDirNode.verifiedAtMs) !== Number(policy.nowMs))
              ? { ...prevDirNode, verifiedAtMs: policy.nowMs }
              : prevDirNode;
            if (reusedDirNode !== prevDirNode && prevSnap && prevSnap.dirs) {
              prevSnap.dirs[relDir] = reusedDirNode;
            }
            nextDirs[relDir] = reusedDirNode;
            for (const childName of reusedDirNode.childDirs) {
              const childRel = relDir === '.' ? childName : `${relDir}/${childName}`;
              const childAbs = path.join(absDir, childName);
              queue.push({ relDir: childRel, absDir: childAbs, knownStat: null });
            }
            continue;
          }
        }

        hadAnyReaddir = true;
        await bumpOp('readdir');
        let entries = [];
        try {
          entries = await fsp.readdir(absDir, { withFileTypes: true });
        } catch (err) {
          if (err && (err.code === 'ENOENT' || err.code === 'EACCES' || err.code === 'EPERM')) {
            continue;
          }
          throw err;
        }

        const childDirs = [];
        const files = [];

        for (const dirent of entries) {
          const name = dirent.name;
          if (!name || name === '.' || name === '..') continue;
          if (typeof dirent.isSymbolicLink === 'function' && dirent.isSymbolicLink()) {
            continue;
          }
          const childAbs = path.join(absDir, name);
          const childRel = relDir === '.' ? name : `${relDir}/${name}`;

          await bumpOp('stat');
          const st = await safeLstat(fsp, childAbs);
          if (!st || st.isSymbolicLink()) continue;

          if (st.isDirectory()) {
            childDirs.push(name);
            queue.push({ relDir: childRel, absDir: childAbs, knownStat: st });
          } else if (st.isFile()) {
            const cls = classifySessionFile(childRel);
            files.push({
              name,
              size: st.size,
              mtimeMs: st.mtimeMs,
              category: cls.category,
              tempKind: cls.tempKind
            });
          }
        }

        nextDirs[relDir] = {
          mtimeMs: dirStat.mtimeMs,
          verifiedAtMs: policy.nowMs,
          childDirs,
          files,
          fileFingerprint: computeDirFilesFingerprint(files)
        };
      }

      const prevDirCount = prevSnap && prevSnap.dirs ? Object.keys(prevSnap.dirs).length : 0;
      const nextDirCount = Object.keys(nextDirs).length;
      const pbUnchanged = Boolean(
        prevSnap &&
        prevSnap.pbMeta &&
        Boolean(prevSnap.pbMeta.exists) === Boolean(pbMeta.exists) &&
        Number(prevSnap.pbMeta.size) === Number(pbMeta.size) &&
        Number(prevSnap.pbMeta.mtimeMs) === Number(pbMeta.mtimeMs)
      );
      const convDbUnchanged = Boolean(
        prevSnap &&
        areConvDbFilesEqual(prevSnap.convDbFiles, convDbFiles)
      );

      const fullCacheHit = Boolean(prevSnap && !hadAnyReaddir && pbUnchanged && convDbUnchanged && prevDirCount === nextDirCount);
      const partialCacheHit = Boolean(prevSnap && !fullCacheHit && reusedDirCount > 0);

      let sessionTitle = typeof prevSnap?.title === 'string' && prevSnap.title ? prevSnap.title : '';
      if (!sessionTitle) {
        sessionTitle = await extractSessionTitleFastAsync(sessionBrainDir);
      }

      const nextSnapshot = {
        conversationId: cid,
        title: sessionTitle,
        appDataDir: resolvedAppDir,
        pbMeta,
        convDbFiles,
        hotFiles: currentHotFiles,
        dirs: nextDirs,
        updatedAt: Date.now()
      };

      if (!fullCacheHit || (sessionTitle && !prevSnap?.title)) {
        sessionCacheMap.set(cacheKey, nextSnapshot);
        cacheDirty = true;
      }

      if (metrics) {
        metrics.totalSessions += 1;
        if (fullCacheHit) metrics.cacheHitSessions += 1;
        else if (partialCacheHit) metrics.partialCacheSessions += 1;
        else metrics.scannedSessions += 1;
      }

      return aggregateSessionFromSnapshot(
        cid,
        resolvedAppDir,
        sessionBrainDir,
        pbPath,
        nextSnapshot,
        policy,
        { fromCache: fullCacheHit, partialCacheHit }
      );
    }

    const pbOnlyUnchanged = Boolean(
      prevSnap &&
      (!prevSnap.dirs || Object.keys(prevSnap.dirs).length === 0) &&
      prevSnap.pbMeta &&
      prevSnap.pbMeta.exists === pbMeta.exists &&
      Number(prevSnap.pbMeta.size) === Number(pbMeta.size) &&
      Number(prevSnap.pbMeta.mtimeMs) === Number(pbMeta.mtimeMs) &&
      areConvDbFilesEqual(prevSnap.convDbFiles, convDbFiles)
    );
    const nextSnapshot = {
      conversationId: cid,
      appDataDir: resolvedAppDir,
      pbMeta,
      convDbFiles,
      hotFiles: {},
      dirs: {},
      updatedAt: Date.now()
    };
    if (!pbOnlyUnchanged) {
      sessionCacheMap.set(cacheKey, nextSnapshot);
      cacheDirty = true;
    }
    if (metrics) {
      metrics.totalSessions += 1;
      if (pbOnlyUnchanged) metrics.cacheHitSessions += 1;
      else metrics.scannedSessions += 1;
    }
    return aggregateSessionFromSnapshot(
      cid,
      resolvedAppDir,
      sessionBrainDir,
      pbPath,
      nextSnapshot,
      policy,
      { fromCache: pbOnlyUnchanged, partialCacheHit: false }
    );
  }

  async function scanSessionStorage(conversationId, options = {}) {
    const startMs = Date.now();
    await ensureCacheLoaded(options);
    const dirs = resolveAppDataDirs({ ...baseOptions, ...options });
    const policy = normalizeReclaimPolicy({ ...baseOptions, ...options });
    const metrics = {
      totalSessions: 0,
      cacheHitSessions: 0,
      partialCacheSessions: 0,
      scannedSessions: 0,
      readdirCount: 0,
      statCount: 0,
      elapsedMs: 0
    };

    let result = null;
    for (const appDir of dirs) {
      const stats = await scanSingleSessionInternal(
        conversationId,
        appDir,
        { ...options, _normalizedPolicy: policy },
        metrics
      );
      if (stats) {
        result = result ? mergeSessionStats(result, stats) : stats;
      }
    }

    if (cacheDirty) {
      await scheduleCachePersist(options);
    }
    metrics.elapsedMs = Math.max(0, Date.now() - startMs);

    if (!result) {
      return {
        ok: false,
        errorCode: 'SESSION_NOT_FOUND',
        conversationId: String(conversationId || '').trim(),
        session: null,
        metrics
      };
    }

    return {
      ok: true,
      conversationId: result.conversationId,
      session: result,
      policy,
      metrics
    };
  }

  async function scanAllSessionsStorage(options = {}) {
    const startMs = Date.now();
    await ensureCacheLoaded(options);
    const dirs = resolveAppDataDirs({ ...baseOptions, ...options });
    const policy = normalizeReclaimPolicy({ ...baseOptions, ...options });
    const metrics = {
      totalSessions: 0,
      cacheHitSessions: 0,
      partialCacheSessions: 0,
      scannedSessions: 0,
      readdirCount: 0,
      statCount: 0,
      elapsedMs: 0
    };

    const discoveredPairs = [];
    const seenKeys = new Set();

    const filterIds = Array.isArray(options.conversationIds) && options.conversationIds.length > 0
      ? options.conversationIds.map((x) => String(x || '').trim()).filter(isValidConversationId)
      : null;

    for (const appDir of dirs) {
      const resolvedApp = path.resolve(appDir);
      if (filterIds) {
        for (const cid of filterIds) {
          const key = buildSessionCacheKey(resolvedApp, cid);
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            discoveredPairs.push({ appDataDir: resolvedApp, conversationId: cid });
          }
        }
        continue;
      }

      const brainRoot = path.join(resolvedApp, 'brain');
      const convRoot = path.join(resolvedApp, 'conversations');

      const brainRootStat = await safeLstat(fsp, brainRoot);
      const brainMetaKey = `__root_brain__::${process.platform === 'win32' ? resolvedApp.toLowerCase() : resolvedApp}`;
      if (brainRootStat && brainRootStat.isDirectory() && !brainRootStat.isSymbolicLink()) {
        const cachedRoot = !options.forceRefresh ? sessionCacheMap.get(brainMetaKey) : null;
        if (cachedRoot && Number(cachedRoot.mtimeMs) === Number(brainRootStat.mtimeMs) && Array.isArray(cachedRoot.ids)) {
          for (const cid of cachedRoot.ids) {
            const key = buildSessionCacheKey(resolvedApp, cid);
            if (!seenKeys.has(key)) {
              seenKeys.add(key);
              discoveredPairs.push({ appDataDir: resolvedApp, conversationId: cid });
            }
          }
        } else {
          metrics.readdirCount += 1;
          const entries = await fsp.readdir(brainRoot, { withFileTypes: true }).catch(() => []);
          const ids = [];
          for (const d of entries) {
            if (!d || (typeof d.isSymbolicLink === 'function' && d.isSymbolicLink())) continue;
            if (d.isDirectory() && isValidConversationId(d.name)) {
              ids.push(d.name);
              const key = buildSessionCacheKey(resolvedApp, d.name);
              if (!seenKeys.has(key)) {
                seenKeys.add(key);
                discoveredPairs.push({ appDataDir: resolvedApp, conversationId: d.name });
              }
            }
          }
          sessionCacheMap.set(brainMetaKey, {
            conversationId: '__root_brain__',
            mtimeMs: brainRootStat.mtimeMs,
            ids
          });
          cacheDirty = true;
        }
      } else if (sessionCacheMap.delete(brainMetaKey)) {
        cacheDirty = true;
      }

      const convRootStat = await safeLstat(fsp, convRoot);
      const convMetaKey = `__root_conv__::${process.platform === 'win32' ? resolvedApp.toLowerCase() : resolvedApp}`;
      if (convRootStat && convRootStat.isDirectory() && !convRootStat.isSymbolicLink()) {
        const cachedConv = !options.forceRefresh ? sessionCacheMap.get(convMetaKey) : null;
        if (cachedConv && Number(cachedConv.mtimeMs) === Number(convRootStat.mtimeMs) && Array.isArray(cachedConv.ids)) {
          for (const cid of cachedConv.ids) {
            const key = buildSessionCacheKey(resolvedApp, cid);
            if (!seenKeys.has(key)) {
              seenKeys.add(key);
              discoveredPairs.push({ appDataDir: resolvedApp, conversationId: cid });
            }
          }
        } else {
          metrics.readdirCount += 1;
          const entries = await fsp.readdir(convRoot, { withFileTypes: true }).catch(() => []);
          const ids = [];
          const seenConvIds = new Set();
          for (const d of entries) {
            if (!d || (typeof d.isSymbolicLink === 'function' && d.isSymbolicLink())) continue;
            if (d.isFile()) {
              const cid = extractConversationIdFromConvFilename(d.name);
              if (cid && !seenConvIds.has(cid)) {
                seenConvIds.add(cid);
                ids.push(cid);
                const key = buildSessionCacheKey(resolvedApp, cid);
                if (!seenKeys.has(key)) {
                  seenKeys.add(key);
                  discoveredPairs.push({ appDataDir: resolvedApp, conversationId: cid });
                }
              }
            }
          }
          sessionCacheMap.set(convMetaKey, {
            conversationId: '__root_conv__',
            mtimeMs: convRootStat.mtimeMs,
            ids
          });
          cacheDirty = true;
        }
      } else if (sessionCacheMap.delete(convMetaKey)) {
        cacheDirty = true;
      }
    }

    const sessions = [];
    const sessionById = {};
    const totals = createEmptyCategoryBreakdown();
    const liveSessionCacheKeys = new Set();

    for (let i = 0; i < discoveredPairs.length; i += 1) {
      const pair = discoveredPairs[i];
      const item = await scanSingleSessionInternal(
        pair.conversationId,
        pair.appDataDir,
        { ...options, _normalizedPolicy: policy },
        metrics
      );
      if (item) {
        liveSessionCacheKeys.add(buildSessionCacheKey(pair.appDataDir, pair.conversationId));
        if (sessionById[item.conversationId]) {
          mergeSessionStats(sessionById[item.conversationId], item);
        } else {
          sessionById[item.conversationId] = item;
          sessions.push(item);
        }
      }

      if ((i + 1) % 8 === 0) {
        await yieldEventLoop();
      }
    }

    for (const sess of sessions) {
      totals.totalBytes += sess.totalBytes;
      totals.transcriptBytes += sess.transcriptBytes;
      totals.mediaBytes += sess.mediaBytes;
      totals.tempSystemBytes += sess.tempSystemBytes;
      totals.artifactOtherBytes += sess.artifactOtherBytes;
      totals.reclaimableBytes += sess.reclaimableBytes;
      totals.reclaimableFileCount += sess.reclaimableFileCount;
      totals.fileCount += sess.fileCount;
    }

    if (!filterIds) {
      const scannedAppDirPrefixes = dirs.map((d) => `${normalizeFsPathForCompare(d)}::`);
      for (const cacheKey of Array.from(sessionCacheMap.keys())) {
        if (cacheKey.startsWith('__root_brain__::') || cacheKey.startsWith('__root_conv__::')) {
          continue;
        }
        const belongsToScannedApp = scannedAppDirPrefixes.some((prefix) => cacheKey.startsWith(prefix));
        if (belongsToScannedApp && !liveSessionCacheKeys.has(cacheKey)) {
          if (sessionCacheMap.delete(cacheKey)) {
            cacheDirty = true;
          }
        }
      }
    }

    sessions.sort((a, b) => (b.totalBytes - a.totalBytes) || (b.updatedAtMs - a.updatedAtMs) || a.conversationId.localeCompare(b.conversationId));

    if (cacheDirty) {
      await scheduleCachePersist(options);
    }

    metrics.elapsedMs = Math.max(0, Date.now() - startMs);
    const totalsPayload = {
      ...totals,
      protectedBytes: totals.transcriptBytes,
      sessionCount: sessions.length
    };
    const healthReport = buildStorageHealthReport(
      { totals: totalsPayload, sessions, policy },
      options
    );
    return {
      ok: true,
      totals: totalsPayload,
      sessions,
      sessionById,
      policy,
      healthReport,
      cachePath: loadedCachePath,
      metrics
    };
  }

  async function pruneEmptyTempSubdirs(sessionBrainDir, deletedRelPaths) {
    const candidateDirs = new Set();
    for (const rel of deletedRelPaths) {
      const posix = toPosixRelPath(rel);
      let dir = path.posix.dirname(posix);
      while (dir && dir !== '.' && isPrunableTempSubdir(dir)) {
        candidateDirs.add(dir);
        dir = path.posix.dirname(dir);
      }
    }
    const sorted = Array.from(candidateDirs).sort((a, b) => {
      const depthDiff = b.split('/').length - a.split('/').length;
      return depthDiff !== 0 ? depthDiff : b.length - a.length;
    });
    for (const relDir of sorted) {
      const absDir = path.join(sessionBrainDir, ...relDir.split('/'));
      if (!isSubPathSafe(sessionBrainDir, absDir)) continue;
      try {
        const dirStat = await safeLstat(fsp, absDir);
        if (!dirStat || dirStat.isSymbolicLink() || !dirStat.isDirectory()) continue;
        const items = await fsp.readdir(absDir);
        if (items.length === 0) {
          await fsp.rmdir(absDir);
        }
      } catch { }
    }
  }

  // A staging manifest cannot be restored. While still holding the reclaim lock,
  // roll back only entries this operation actually unlinked, never a new file
  // that appeared under the same name after deletion.
  async function rollbackUnpublishedReclaim(entries, blobsDir, options) {
    const failures = [];
    for (const entry of entries) {
      try {
        const target = entry.originalPath;
        const root = path.resolve(entry.appDataDir, 'brain');
        const blob = path.join(blobsDir, entry.blobFile);
        const check = { requireRootExist: true, expectFile: true };
        const limit = resolveGunzipMaxOutputLength(entry.size, options);
        if (!limit?.ok || !(await verifyPathChainNoSymlink(fsp, blobsDir, blob, check)).ok) {
          throw new Error('Unsafe reclaim backup');
        }
        const buf = await gunzipAsync(await fsp.readFile(blob), { maxOutputLength: limit.maxOutputLength });
        if (buf.length !== entry.size || sha256Buffer(buf) !== entry.sha256) {
          throw new Error('Reclaim backup checksum mismatch');
        }
        if (!(await verifyPathChainNoSymlink(fsp, root, target, check)).ok) {
          throw new Error('Unsafe reclaim target');
        }
        const tmp = path.join(path.dirname(target), '.rollback-' + crypto.randomBytes(12).toString('hex'));
        const handle = await fsp.open(tmp, 'wx', 0o600);
        try {
          try {
            await handle.writeFile(buf);
            const mtime = new Date(entry.mtimeMs);
            await handle.utimes(mtime, mtime);
          } finally {
            await handle.close();
          }
          if (!(await verifyPathChainNoSymlink(fsp, root, target, check)).ok) {
            throw new Error('Unsafe reclaim target');
          }
          try {
            await fsp.link(tmp, target);
          } catch (err) {
            if (!['ENOSYS', 'ENOTSUP', 'EOPNOTSUPP', 'EPERM'].includes(err.code)) throw err;
            // Some removable volumes do not support hard links.
            await fsp.copyFile(tmp, target, fs.constants.COPYFILE_EXCL);
          }
        } finally {
          await fsp.unlink(tmp).catch(() => {});
        }
      } catch (err) {
        failures.push(err);
      }
    }
    return failures;
  }

  async function reclaimSessionTempStorage(options = {}) {
    if (!options || options.confirmed !== true) {
      return {
        ok: false,
        errorCode: 'CONFIRMATION_REQUIRED',
        error: '执行存储清理必须显式确认 (confirmed === true)',
        txId: null,
        reclaimedBytes: 0,
        deletedFileCount: 0,
        blockedProtectedCount: 0,
        affectedSessions: []
      };
    }

    const dirs = resolveAppDataDirs({ ...baseOptions, ...options });
    const primaryAppDir = dirs[0] || '';
    const vaultRoot = resolveVaultRootDir({ ...baseOptions, ...options }, primaryAppDir);
    const policy = normalizeReclaimPolicy({ ...baseOptions, ...options });

    let blockedProtectedCount = 0;
    if (Array.isArray(options.categories)) {
      for (const reqCat of options.categories) {
        if (reqCat !== 'tempSystemBytes') {
          blockedProtectedCount += 1;
        }
      }
    }
    if (Array.isArray(options.targetRelPaths)) {
      for (const rp of options.targetRelPaths) {
        if (!isAllowedReclaimRelPath(rp)) {
          blockedProtectedCount += 1;
        }
      }
    }

    const targetIds = Array.isArray(options.conversationIds) && options.conversationIds.length > 0
      ? options.conversationIds.map((x) => String(x || '').trim()).filter(isValidConversationId)
      : null;

    if (Array.isArray(options.conversationIds) && options.conversationIds.length > 0 && (!targetIds || targetIds.length === 0)) {
      return {
        ok: false,
        errorCode: 'INVALID_CONVERSATION_IDS',
        error: '未提供有效的目标会话 ID',
        txId: null,
        reclaimedBytes: 0,
        deletedFileCount: 0,
        blockedProtectedCount,
        affectedSessions: []
      };
    }

    const vaultLock = await acquireVaultOperationLock(
      fsp,
      vaultRoot,
      { op: 'reclaim', txId: null },
      { ...baseOptions, ...options, createVaultDir: true }
    );
    if (!vaultLock.acquired) {
      const isRestoreBusy = vaultLock.holderOp === 'restore';
      return {
        ok: false,
        errorCode: isRestoreBusy ? 'VAULT_OPERATION_IN_PROGRESS' : 'RECLAIM_IN_PROGRESS',
        error: isRestoreBusy
          ? '当前回收站正在执行还原操作，请稍候重试清理'
          : '当前已有存储清理任务正在执行，请稍候重试',
        activeOperation: vaultLock.holderOp || 'reclaim',
        txId: null,
        reclaimedBytes: 0,
        deletedFileCount: 0,
        blockedProtectedCount,
        affectedSessions: []
      };
    }

    try {
      const scanRes = await scanAllSessionsStorage({
        ...options,
        conversationIds: targetIds || undefined
      });

      const optionalRelFilter = Array.isArray(options.targetRelPaths) && options.targetRelPaths.length > 0
        ? new Set(options.targetRelPaths.map(toPosixRelPath).filter(isAllowedReclaimRelPath))
        : null;

      const txId = `tx_${Date.now()}_${crypto.randomBytes(5).toString('hex')}`;
      const txDir = path.join(vaultRoot, txId);
      const blobsDir = path.join(txDir, 'blobs');
      const manifestPath = path.join(txDir, 'manifest.json');

      const stagedEntries = [];
      let stagedBytes = 0;
      let blobIndex = 0;
      let stagingDirCreated = false;
      const managedBrainRoots = dirs.map((d) => path.resolve(d, 'brain'));
      const seenStagedCandidateKeys = new Set();

      try {
        for (const sess of scanRes.sessions) {
          const candidates = Array.isArray(sess.reclaimCandidates) ? sess.reclaimCandidates : [];
          if (candidates.length === 0) continue;

          const groupsBySessionDir = new Map();
          for (const cand of candidates) {
            if (!cand || typeof cand !== 'object') continue;
            const rawCandSessionDir = cand.sessionDir || sess.sessionDir;
            if (!rawCandSessionDir) continue;
            const resolvedCandSessionDir = path.resolve(rawCandSessionDir);
            const resolvedCandAppDataDir = path.resolve(
              cand.appDataDir || sess.appDataDir || path.dirname(path.dirname(resolvedCandSessionDir))
            );
            const groupKey = normalizeFsPathForCompare(resolvedCandSessionDir);
            if (!groupsBySessionDir.has(groupKey)) {
              groupsBySessionDir.set(groupKey, {
                appDataDir: resolvedCandAppDataDir,
                sessionDir: resolvedCandSessionDir,
                candidates: []
              });
            }
            groupsBySessionDir.get(groupKey).candidates.push(cand);
          }

          for (const group of groupsBySessionDir.values()) {
            const matchedBrainRoot = managedBrainRoots.find((brainRoot) => {
              const expectedSessionDir = path.resolve(brainRoot, sess.conversationId);
              return isSubPathSafe(brainRoot, group.sessionDir)
                && normalizeFsPathForCompare(group.sessionDir) === normalizeFsPathForCompare(expectedSessionDir);
            });
            if (!matchedBrainRoot) {
              blockedProtectedCount += group.candidates.length;
              continue;
            }
            const groupAppDataDir = path.dirname(matchedBrainRoot);

            for (const cand of group.candidates) {
              const posixRel = toPosixRelPath(cand.relPath);
              if (optionalRelFilter && !optionalRelFilter.has(posixRel)) {
                continue;
              }

              const dedupKey = buildCandidateDedupKey(group.sessionDir, posixRel);
              if (seenStagedCandidateKeys.has(dedupKey)) {
                continue;
              }

              if (!isAllowedReclaimRelPath(posixRel) || isProtectedTranscriptFile(posixRel)) {
                blockedProtectedCount += 1;
                continue;
              }

              const absFilePath = path.join(group.sessionDir, ...posixRel.split('/'));
              if (!isSubPathSafe(group.sessionDir, absFilePath)) {
                blockedProtectedCount += 1;
                continue;
              }

              const preBackupChain = await verifyPathChainNoSymlink(fsp, matchedBrainRoot, absFilePath, {
                requireRootExist: true,
                expectFile: true
              });
              if (!preBackupChain.ok) {
                if (preBackupChain.errorCode === 'SYMLINK_PATH_BLOCKED' || preBackupChain.errorCode === 'PATH_OUTSIDE_ROOT') {
                  blockedProtectedCount += 1;
                }
                continue;
              }

              const liveStat = await safeLstat(fsp, absFilePath);
              if (!liveStat || !liveStat.isFile() || liveStat.isSymbolicLink()) {
                continue;
              }
              const liveCheck = {
                relPath: posixRel,
                size: liveStat.size,
                mtimeMs: liveStat.mtimeMs,
                category: 'tempSystemBytes',
                protected: false,
                tempKind: cand.tempKind || classifyTempSystemSubkind(posixRel)
              };
              if (!isTempCandidateReclaimable(liveCheck, policy)) {
                continue;
              }

              let rawBuf;
              try {
                rawBuf = await fsp.readFile(absFilePath);
              } catch (readErr) {
                if (readErr && readErr.code === 'ENOENT') {
                  continue;
                }
                throw readErr;
              }
              const expectedHash = sha256Buffer(rawBuf);
              const expectedSize = rawBuf.length;

              await fsp.mkdir(blobsDir, { recursive: true });
              stagingDirCreated = true;
              blobIndex += 1;
              const blobFileName = `blob_${String(blobIndex).padStart(5, '0')}.gz`;
              const blobAbsPath = path.join(blobsDir, blobFileName);
              const compressed = await gzipAsync(rawBuf);
              await fsp.writeFile(blobAbsPath, compressed);

              const verifyLimit = resolveGunzipMaxOutputLength(expectedSize, { ...baseOptions, ...options });
              if (!verifyLimit || !verifyLimit.ok) {
                throw new Error(`保险箱备份文件体积超出安全解压上限 (${posixRel})，已中止删除以保护原文件`);
              }
              const verifyCompressed = await fsp.readFile(blobAbsPath);
              const verifyUncompressed = await gunzipAsync(verifyCompressed, {
                maxOutputLength: verifyLimit.maxOutputLength
              });
              const verifyHash = sha256Buffer(verifyUncompressed);
              if (verifyUncompressed.length !== expectedSize || verifyHash !== expectedHash) {
                throw new Error(`保险箱备份哈希校验不一致 (${posixRel})，已中止删除以保护原文件`);
              }

              seenStagedCandidateKeys.add(dedupKey);
              stagedBytes += expectedSize;
              stagedEntries.push({
                index: blobIndex,
                conversationId: sess.conversationId,
                appDataDir: groupAppDataDir,
                sessionDir: group.sessionDir,
                relPath: posixRel,
                originalPath: absFilePath,
                blobFile: blobFileName,
                size: expectedSize,
                mtimeMs: liveStat.mtimeMs,
                tempKind: liveCheck.tempKind,
                sha256: expectedHash
              });

              if (blobIndex % 16 === 0) {
                await yieldEventLoop();
              }
            }
          }
        }
      } catch (stagingErr) {
        if (stagingDirCreated) {
          await fsp.rm(txDir, { recursive: true, force: true }).catch(() => { });
        }
        throw stagingErr;
      }

      if (stagedEntries.length === 0) {
        return {
          ok: true,
          txId: null,
          vaultManifestPath: null,
          reclaimedBytes: 0,
          deletedFileCount: 0,
          blockedProtectedCount,
          affectedSessions: [],
          policy
        };
      }

      const createdAt = Date.now();
      const stagingManifestPayload = buildSignedManifestPayload({
        version: 1,
        txId,
        state: 'staging',
        createdAt,
        restoredAt: null,
        totalReclaimedBytes: stagedBytes,
        fileCount: stagedEntries.length,
        policy,
        entries: stagedEntries
      });
      try {
        await atomicWriteJsonAsync(fsp, manifestPath, stagingManifestPayload);
      } catch (manifestErr) {
        await fsp.rm(txDir, { recursive: true, force: true }).catch(() => { });
        throw manifestErr;
      }

      const committedEntries = [];
      const unusedEntries = [];
      const affectedSessionSet = new Set();
      const deletedBySessionDir = new Map();
      let reclaimedBytes = 0;
      let unlinkFailureError = null;

      for (let i = 0; i < stagedEntries.length; i += 1) {
        const entry = stagedEntries[i];
        const brainRoot = path.resolve(entry.appDataDir, 'brain');
        const chainCheck = await verifyPathChainNoSymlink(fsp, brainRoot, entry.originalPath, {
          requireRootExist: true,
          expectFile: true
        });
        if (!chainCheck.ok) {
          if (chainCheck.errorCode === 'SYMLINK_PATH_BLOCKED' || chainCheck.errorCode === 'PATH_OUTSIDE_ROOT') {
            blockedProtectedCount += 1;
          }
          unusedEntries.push(entry);
          continue;
        }

        const preUnlinkStat = await safeLstat(fsp, entry.originalPath);
        if (!preUnlinkStat) {
          unusedEntries.push(entry);
          continue;
        }
        if (preUnlinkStat.isSymbolicLink() || !preUnlinkStat.isFile()) {
          blockedProtectedCount += 1;
          unusedEntries.push(entry);
          continue;
        }

        try {
          await fsp.unlink(entry.originalPath);
        } catch (unlinkErr) {
          if (unlinkErr && unlinkErr.code === 'ENOENT') {
            unusedEntries.push(entry);
            continue;
          }
          unlinkFailureError = unlinkErr;
          for (let j = i; j < stagedEntries.length; j += 1) {
            unusedEntries.push(stagedEntries[j]);
          }
          break;
        }

        committedEntries.push(entry);
        reclaimedBytes += entry.size;
        affectedSessionSet.add(entry.conversationId);
        const sessionDirKey = normalizeFsPathForCompare(entry.sessionDir);
        if (!deletedBySessionDir.has(sessionDirKey)) {
          deletedBySessionDir.set(sessionDirKey, {
            sessionDir: entry.sessionDir,
            relPaths: []
          });
        }
        deletedBySessionDir.get(sessionDirKey).relPaths.push(entry.relPath);

        if ((i + 1) % 16 === 0) {
          await yieldEventLoop();
        }
      }

      if (unlinkFailureError) {
        if (committedEntries.length === 0) {
          await fsp.rm(txDir, { recursive: true, force: true }).catch(() => { });
          throw unlinkFailureError;
        }
        try {
          const partialManifestPayload = buildSignedManifestPayload({
            version: 1,
            txId,
            state: 'partial',
            createdAt,
            committedAt: Date.now(),
            restoredAt: null,
            totalReclaimedBytes: reclaimedBytes,
            fileCount: committedEntries.length,
            policy,
            entries: committedEntries
          });
          await atomicWriteJsonAsync(fsp, manifestPath, partialManifestPayload);
          for (const unused of unusedEntries) {
            await fsp.unlink(path.join(blobsDir, unused.blobFile)).catch(() => { });
          }
        } catch (manifestErr) {
          unlinkFailureError.manifestError = manifestErr;
          unlinkFailureError.rollbackErrors = await rollbackUnpublishedReclaim(
            committedEntries, blobsDir, { ...baseOptions, ...options }
          );
        }
        for (const group of deletedBySessionDir.values()) {
          await pruneEmptyTempSubdirs(group.sessionDir, group.relPaths).catch(() => { });
        }
        for (const cid of affectedSessionSet) {
          invalidateSessionCache(cid);
        }
        await flushCache({ ...options, force: true }).catch(() => { });
        throw unlinkFailureError;
      }

      if (committedEntries.length === 0) {
        await fsp.rm(txDir, { recursive: true, force: true }).catch(() => { });
        return {
          ok: true,
          txId: null,
          vaultManifestPath: null,
          reclaimedBytes: 0,
          deletedFileCount: 0,
          blockedProtectedCount,
          affectedSessions: [],
          policy
        };
      }

      const committedManifestPayload = buildSignedManifestPayload({
        version: 1,
        txId,
        state: 'committed',
        createdAt,
        committedAt: Date.now(),
        restoredAt: null,
        totalReclaimedBytes: reclaimedBytes,
        fileCount: committedEntries.length,
        policy,
        entries: committedEntries
      });
      try {
        await atomicWriteJsonAsync(fsp, manifestPath, committedManifestPayload);
      } catch (manifestErr) {
        manifestErr.rollbackErrors = await rollbackUnpublishedReclaim(
          committedEntries, blobsDir, { ...baseOptions, ...options }
        );
        for (const cid of affectedSessionSet) invalidateSessionCache(cid);
        throw manifestErr;
      }

      for (const group of deletedBySessionDir.values()) {
        await pruneEmptyTempSubdirs(group.sessionDir, group.relPaths);
      }

      for (const unused of unusedEntries) {
        await fsp.unlink(path.join(blobsDir, unused.blobFile)).catch(() => { });
      }

      for (const cid of affectedSessionSet) {
        invalidateSessionCache(cid);
      }
      await flushCache({ ...options, force: true });

      return {
        ok: true,
        txId,
        vaultManifestPath: manifestPath,
        reclaimedBytes,
        deletedFileCount: committedEntries.length,
        blockedProtectedCount,
        affectedSessions: Array.from(affectedSessionSet),
        policy
      };
    } finally {
      await vaultLock.release();
    }
  }

  async function restoreReclaimedStorage(txId, options = {}) {
    const cleanTxId = String(txId || '').trim();
    if (!isValidTxId(cleanTxId)) {
      return {
        ok: false,
        errorCode: 'INVALID_TX_ID',
        error: `无效的还原事务 ID: ${cleanTxId}`,
        txId: cleanTxId,
        restoredBytes: 0,
        restoredFileCount: 0
      };
    }

    const dirs = resolveAppDataDirs({ ...baseOptions, ...options });
    const managedBrainRoots = dirs.map((d) => path.resolve(d, 'brain'));
    const vaultRoot = resolveVaultRootDir({ ...baseOptions, ...options }, dirs[0] || '');

    const vaultLock = await acquireVaultOperationLock(
      fsp,
      vaultRoot,
      { op: 'restore', txId: cleanTxId },
      { ...baseOptions, ...options, createVaultDir: false }
    );
    if (!vaultLock.acquired) {
      const isReclaimBusy = vaultLock.holderOp === 'reclaim';
      return {
        ok: false,
        errorCode: isReclaimBusy ? 'VAULT_OPERATION_IN_PROGRESS' : 'TX_RESTORE_IN_PROGRESS',
        error: isReclaimBusy
          ? '当前回收站正在执行清理操作，请稍候重试还原'
          : `事务 ${cleanTxId} 正在还原中`,
        activeOperation: vaultLock.holderOp || 'restore',
        txId: cleanTxId,
        restoredBytes: 0,
        restoredFileCount: 0
      };
    }

    try {
      const txDir = path.join(vaultRoot, cleanTxId);
      if (!isSubPathSafe(vaultRoot, txDir)) {
        return {
          ok: false,
          errorCode: 'VAULT_PATH_UNSAFE',
          error: '保险箱事务路径越界拦截',
          txId: cleanTxId,
          restoredBytes: 0,
          restoredFileCount: 0
        };
      }

      const txChainCheck = await verifyPathChainNoSymlink(fsp, vaultRoot, txDir, {
        requireRootExist: true,
        expectDir: true
      });
      if (!txChainCheck.ok) {
        return {
          ok: false,
          errorCode: txChainCheck.errorCode === 'SYMLINK_PATH_BLOCKED' ? 'SYMLINK_PATH_BLOCKED' : 'VAULT_PATH_UNSAFE',
          error: '保险箱事务目录安全校验未通过',
          txId: cleanTxId,
          restoredBytes: 0,
          restoredFileCount: 0
        };
      }

      const manifestPath = path.join(txDir, 'manifest.json');
      const manifestStat = await safeLstat(fsp, manifestPath);
      if (manifestStat && (manifestStat.isSymbolicLink() || !manifestStat.isFile())) {
        return {
          ok: false,
          errorCode: manifestStat.isSymbolicLink() ? 'SYMLINK_PATH_BLOCKED' : 'VAULT_PATH_UNSAFE',
          error: '保险箱清单路径安全校验未通过',
          txId: cleanTxId,
          restoredBytes: 0,
          restoredFileCount: 0
        };
      }

      const manifest = await readJsonIfExistsAsync(fsp, manifestPath);
      if (!manifest || manifest.txId !== cleanTxId || !Array.isArray(manifest.entries)) {
        return {
          ok: false,
          errorCode: 'TX_NOT_FOUND',
          error: `未找到事务 ${cleanTxId} 的备份清单`,
          txId: cleanTxId,
          restoredBytes: 0,
          restoredFileCount: 0
        };
      }

      if (typeof manifest.manifestHash !== 'string' || !manifest.manifestHash.trim()) {
        return {
          ok: false,
          errorCode: 'MANIFEST_HASH_MISMATCH',
          error: '保险箱备份清单缺少完整性校验哈希',
          txId: cleanTxId,
          restoredBytes: 0,
          restoredFileCount: 0
        };
      }

      const expectedManifestHash = sha256Buffer(Buffer.from(JSON.stringify(buildCanonicalManifestCore(manifest)), 'utf8'));
      if (expectedManifestHash !== manifest.manifestHash) {
        return {
          ok: false,
          errorCode: 'MANIFEST_HASH_MISMATCH',
          error: '保险箱备份清单完整性校验未通过',
          txId: cleanTxId,
          restoredBytes: 0,
          restoredFileCount: 0
        };
      }

      const manifestState = typeof manifest.state === 'string' ? manifest.state.trim() : '';
      if (!RESTORABLE_MANIFEST_STATES.has(manifestState)) {
        const isStaging = manifestState === 'staging';
        return {
          ok: false,
          errorCode: isStaging ? 'TX_STATE_STAGING_NOT_RESTORABLE' : 'TX_STATE_NOT_RESTORABLE',
          error: isStaging
            ? `事务 ${cleanTxId} 处于未提交的 staging 崩溃残留状态，原文件未被删除，已拒绝还原以防覆盖最新文件`
            : `事务 ${cleanTxId} 状态 (${manifestState || 'unknown'}) 不允许执行还原`,
          txId: cleanTxId,
          state: manifestState || 'unknown',
          restoredBytes: 0,
          restoredFileCount: 0
        };
      }

      const prevRestoredAt = Number(manifest.restoredAt);
      if (Number.isFinite(prevRestoredAt) && prevRestoredAt > 0) {
        return {
          ok: false,
          alreadyRestored: true,
          errorCode: 'TX_ALREADY_RESTORED',
          error: `事务 ${cleanTxId} 已完成还原，跳过重复还原`,
          txId: cleanTxId,
          restoredAt: prevRestoredAt,
          restoredBytes: 0,
          restoredFileCount: 0
        };
      }

      const blobsDir = path.join(txDir, 'blobs');
      const blobsDirCheck = await verifyPathChainNoSymlink(fsp, txDir, blobsDir, {
        requireRootExist: true,
        expectDir: true
      });
      if (!blobsDirCheck.ok) {
        return {
          ok: false,
          errorCode: blobsDirCheck.errorCode === 'SYMLINK_PATH_BLOCKED' ? 'SYMLINK_PATH_BLOCKED' : 'VAULT_PATH_UNSAFE',
          error: '保险箱数据块目录安全校验未通过',
          txId: cleanTxId,
          restoredBytes: 0,
          restoredFileCount: 0
        };
      }

      const validatedEntries = [];
      const seenRestoreKeys = new Set();
      for (let i = 0; i < manifest.entries.length; i += 1) {
        const entry = manifest.entries[i];
        if (!entry || typeof entry !== 'object') {
          return {
            ok: false,
            errorCode: 'INVALID_MANIFEST_ENTRY',
            error: `无效的还原清单项 #${i}`,
            txId: cleanTxId,
            restoredBytes: 0,
            restoredFileCount: 0
          };
        }

        const entryCid = String(entry.conversationId || '').trim();
        if (!isValidConversationId(entryCid)) {
          return {
            ok: false,
            errorCode: 'INVALID_CONVERSATION_ID',
            error: `还原清单包含非法会话 ID (${entryCid})`,
            txId: cleanTxId,
            restoredBytes: 0,
            restoredFileCount: 0
          };
        }

        if (typeof entry.sessionDir !== 'string' || !entry.sessionDir.trim()) {
          return {
            ok: false,
            errorCode: 'SESSION_DIR_OUTSIDE_MANAGED_BRAIN',
            error: `还原会话目录缺失 (${entryCid})`,
            txId: cleanTxId,
            restoredBytes: 0,
            restoredFileCount: 0
          };
        }

        const resolvedSessionDir = path.resolve(entry.sessionDir);
        const matchedBrainRoot = managedBrainRoots.find((brainRoot) => {
          const expectedSessionDir = path.resolve(brainRoot, entryCid);
          return isSubPathSafe(brainRoot, resolvedSessionDir)
            && normalizeFsPathForCompare(resolvedSessionDir) === normalizeFsPathForCompare(expectedSessionDir);
        });
        if (!matchedBrainRoot) {
          return {
            ok: false,
            errorCode: 'SESSION_DIR_OUTSIDE_MANAGED_BRAIN',
            error: `还原会话目录不在当前受管 brain 根目录下 (${entryCid})`,
            txId: cleanTxId,
            restoredBytes: 0,
            restoredFileCount: 0
          };
        }

        const posixRel = toPosixRelPath(entry.relPath);
        if (!isAllowedReclaimRelPath(posixRel) || isProtectedTranscriptFile(posixRel)) {
          return {
            ok: false,
            errorCode: 'RESTORE_PATH_NOT_ALLOWED',
            error: `还原目标路径不被允许 (${posixRel})`,
            txId: cleanTxId,
            restoredBytes: 0,
            restoredFileCount: 0
          };
        }

        const targetAbs = path.join(resolvedSessionDir, ...posixRel.split('/'));
        if (!isSubPathSafe(resolvedSessionDir, targetAbs)) {
          return {
            ok: false,
            errorCode: 'RESTORE_PATH_UNSAFE',
            error: `还原目标路径越界 (${posixRel})`,
            txId: cleanTxId,
            restoredBytes: 0,
            restoredFileCount: 0
          };
        }

        const rawBlobFile = String(entry.blobFile || '').trim();
        const blobFileName = path.basename(rawBlobFile);
        if (!blobFileName || blobFileName !== rawBlobFile) {
          return {
            ok: false,
            errorCode: 'VAULT_PATH_UNSAFE',
            error: `备份块文件名非法 (${rawBlobFile})`,
            txId: cleanTxId,
            restoredBytes: 0,
            restoredFileCount: 0
          };
        }
        const blobAbs = path.join(blobsDir, blobFileName);
        if (!isSubPathSafe(blobsDir, blobAbs)) {
          return {
            ok: false,
            errorCode: 'VAULT_PATH_UNSAFE',
            error: `备份块路径越界 (${rawBlobFile})`,
            txId: cleanTxId,
            restoredBytes: 0,
            restoredFileCount: 0
          };
        }
        const blobStat = await safeLstat(fsp, blobAbs);
        if (!blobStat || blobStat.isSymbolicLink() || !blobStat.isFile()) {
          return {
            ok: false,
            errorCode: blobStat && blobStat.isSymbolicLink() ? 'SYMLINK_PATH_BLOCKED' : 'VAULT_BLOB_MISSING',
            error: `备份块安全校验未通过 (${rawBlobFile})`,
            txId: cleanTxId,
            restoredBytes: 0,
            restoredFileCount: 0
          };
        }

        const chainCheck = await verifyPathChainNoSymlink(fsp, matchedBrainRoot, targetAbs, {
          expectFile: true
        });
        if (!chainCheck.ok) {
          return {
            ok: false,
            errorCode: chainCheck.errorCode,
            error: `还原路径安全链校验未通过 (${posixRel})`,
            txId: cleanTxId,
            restoredBytes: 0,
            restoredFileCount: 0
          };
        }

        const outputLimitInfo = resolveGunzipMaxOutputLength(entry.size, { ...baseOptions, ...options });
        if (!outputLimitInfo) {
          return {
            ok: false,
            errorCode: 'INVALID_MANIFEST_ENTRY',
            error: `还原清单项文件体积非法 (${posixRel})`,
            txId: cleanTxId,
            restoredBytes: 0,
            restoredFileCount: 0
          };
        }
        if (!outputLimitInfo.ok) {
          return {
            ok: false,
            errorCode: 'BLOB_DECOMPRESS_LIMIT_EXCEEDED',
            error: `备份块声明体积 (${outputLimitInfo.declaredSize}) 超过安全解压上限 (${outputLimitInfo.hardMax}) (${posixRel})`,
            txId: cleanTxId,
            restoredBytes: 0,
            restoredFileCount: 0
          };
        }

        const restoreKey = buildCandidateDedupKey(resolvedSessionDir, posixRel);
        if (seenRestoreKeys.has(restoreKey)) {
          continue;
        }
        seenRestoreKeys.add(restoreKey);

        validatedEntries.push({
          entry,
          entryCid,
          matchedBrainRoot,
          resolvedSessionDir,
          posixRel,
          targetAbs,
          blobAbs,
          maxOutputLength: outputLimitInfo.maxOutputLength
        });
      }

      const restoreGroupsBySessionDir = new Map();
      for (const item of validatedEntries) {
        const groupKey = normalizeFsPathForCompare(item.resolvedSessionDir);
        if (!restoreGroupsBySessionDir.has(groupKey)) {
          restoreGroupsBySessionDir.set(groupKey, []);
        }
        restoreGroupsBySessionDir.get(groupKey).push(item);
      }

      let restoredBytes = 0;
      let restoredFileCount = 0;
      const restoredSessionSet = new Set();
      const restoredSessionDirMap = new Map();
      let restoreOpIndex = 0;

      for (const groupItems of restoreGroupsBySessionDir.values()) {
        for (const item of groupItems) {
          const { entry, entryCid, matchedBrainRoot, resolvedSessionDir, posixRel, targetAbs, blobAbs, maxOutputLength } = item;

          const compressedBuf = await fsp.readFile(blobAbs);
          let restoredBuf;
          try {
            restoredBuf = await gunzipAsync(compressedBuf, { maxOutputLength });
          } catch (decompressErr) {
            if (decompressErr && decompressErr.code === 'ERR_BUFFER_TOO_LARGE') {
              return {
                ok: false,
                errorCode: 'BLOB_DECOMPRESS_LIMIT_EXCEEDED',
                error: `备份块解压输出超过声明上限 (${maxOutputLength} bytes)，已中止还原 (${posixRel})`,
                txId: cleanTxId,
                restoredBytes,
                restoredFileCount
              };
            }
            throw decompressErr;
          }
          const actualHash = sha256Buffer(restoredBuf);

          if (restoredBuf.length !== Number(entry.size) || actualHash !== entry.sha256) {
            throw new Error(`备份块哈希校验失败 (${posixRel}): expected=${entry.sha256}, actual=${actualHash}`);
          }

          const parentDir = path.dirname(targetAbs);
          const preMkdirCheck = await verifyPathChainNoSymlink(fsp, matchedBrainRoot, targetAbs, {
            expectFile: true
          });
          if (!preMkdirCheck.ok) {
            return {
              ok: false,
              errorCode: preMkdirCheck.errorCode,
              error: `还原目标父目录安全校验失败 (${posixRel})`,
              txId: cleanTxId,
              restoredBytes,
              restoredFileCount
            };
          }

          await fsp.mkdir(parentDir, { recursive: true });

          const postMkdirCheck = await verifyPathChainNoSymlink(fsp, matchedBrainRoot, targetAbs, {
            expectFile: true
          });
          if (!postMkdirCheck.ok) {
            return {
              ok: false,
              errorCode: postMkdirCheck.errorCode,
              error: `还原落盘前路径安全复核失败 (${posixRel})`,
              txId: cleanTxId,
              restoredBytes,
              restoredFileCount
            };
          }

          const tmpRestorePath = path.join(parentDir, `.restore_${process.pid}_${Date.now()}_${restoreOpIndex}.tmp`);
          await fsp.writeFile(tmpRestorePath, restoredBuf);
          try {
            const preRenameTargetStat = await safeLstat(fsp, targetAbs);
            if (preRenameTargetStat && (preRenameTargetStat.isSymbolicLink() || !preRenameTargetStat.isFile())) {
              try { await fsp.unlink(tmpRestorePath); } catch { }
              return {
                ok: false,
                errorCode: preRenameTargetStat.isSymbolicLink() ? 'SYMLINK_PATH_BLOCKED' : 'TARGET_NOT_FILE',
                error: `还原目标文件异常拦截 (${posixRel})`,
                txId: cleanTxId,
                restoredBytes,
                restoredFileCount
              };
            }
            await fsp.rename(tmpRestorePath, targetAbs);
          } catch (err) {
            try { await fsp.unlink(tmpRestorePath); } catch { }
            throw err;
          }

          if (Number.isFinite(Number(entry.mtimeMs)) && Number(entry.mtimeMs) > 0) {
            const mtimeDate = new Date(Number(entry.mtimeMs));
            try {
              await fsp.utimes(targetAbs, mtimeDate, mtimeDate);
            } catch { }
          }

          const diskVerifyBuf = await fsp.readFile(targetAbs);
          if (diskVerifyBuf.length !== Number(entry.size) || sha256Buffer(diskVerifyBuf) !== entry.sha256) {
            throw new Error(`还原落盘二次校验失败 (${posixRel})`);
          }

          restoredBytes += restoredBuf.length;
          restoredFileCount += 1;
          restoreOpIndex += 1;
          restoredSessionSet.add(entryCid);
          restoredSessionDirMap.set(normalizeFsPathForCompare(resolvedSessionDir), resolvedSessionDir);

          if (restoreOpIndex % 16 === 0) {
            await yieldEventLoop();
          }
        }
      }

      const restoredAt = Date.now();
      const updatedManifest = {
        ...manifest,
        restoredAt
      };
      await atomicWriteJsonAsync(fsp, manifestPath, updatedManifest);

      for (const cid of restoredSessionSet) {
        invalidateSessionCache(cid);
      }
      await flushCache({ ...options, force: true });

      return {
        ok: true,
        txId: cleanTxId,
        restoredAt,
        restoredBytes,
        restoredFileCount,
        restoredSessions: Array.from(restoredSessionSet),
        restoredSessionDirs: Array.from(restoredSessionDirMap.values())
      };
    } finally {
      await vaultLock.release();
    }
  }

  async function listReclaimTransactions(options = {}) {
    const dirs = resolveAppDataDirs({ ...baseOptions, ...options });
    const vaultRoot = resolveVaultRootDir({ ...baseOptions, ...options }, dirs[0] || '');
    const rootStat = await safeLstat(fsp, vaultRoot);
    if (!rootStat || !rootStat.isDirectory()) return [];

    const includeStaging = options.includeStaging === true;
    const entries = await fsp.readdir(vaultRoot, { withFileTypes: true }).catch(() => []);
    const out = [];
    for (const d of entries) {
      if (!d || !d.isDirectory() || !isValidTxId(d.name)) continue;
      const mf = await readJsonIfExistsAsync(fsp, path.join(vaultRoot, d.name, 'manifest.json'));
      if (mf && mf.txId === d.name) {
        const txState = typeof mf.state === 'string' && mf.state.trim() ? mf.state.trim() : 'unknown';
        const isStagingResidual = txState === 'staging';
        const isRestorableState = RESTORABLE_MANIFEST_STATES.has(txState);
        if (!isRestorableState && !includeStaging) {
          continue;
        }
        const restoredAt = mf.restoredAt || null;
        out.push({
          txId: mf.txId,
          state: txState,
          restorable: isRestorableState && !(Number.isFinite(Number(restoredAt)) && Number(restoredAt) > 0),
          uncommittedResidual: isStagingResidual,
          createdAt: mf.createdAt,
          restoredAt,
          totalReclaimedBytes: mf.totalReclaimedBytes || 0,
          fileCount: mf.fileCount || 0
        });
      }
    }
    out.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return out;
  }

  return {
    scanSessionStorage,
    scanAllSessionsStorage,
    reclaimSessionTempStorage,
    restoreReclaimedStorage,
    listReclaimTransactions,
    buildStorageHealthReport,
    formatStorageHealthMarkdown,
    flushCache,
    invalidateSessionCache,
    getCacheSize: () => sessionCacheMap.size
  };
}

const defaultScanner = createSessionStorageScanner();

module.exports = {
  CACHE_SCHEMA_VERSION,
  CACHE_FILENAME,
  VAULT_DIRNAME,
  VAULT_LOCK_SUFFIX,
  DEFAULT_VAULT_LOCK_STALE_MS,
  DEFAULT_DIR_REVALIDATE_MS,
  DEFAULT_MAX_RESTORE_BLOB_BYTES,
  STORAGE_CATEGORIES,
  PROTECTED_SQLITE_SUFFIXES,
  MEDIA_EXTENSIONS,
  DEFAULT_MIN_AGE_DAYS,
  DEFAULT_MIN_STEP_LOG_BYTES,
  DEFAULT_MIN_TASK_LOG_BYTES,
  DEFAULT_MIN_SCRATCH_BYTES,
  DEFAULT_HUGE_SESSION_THRESHOLD_BYTES,
  DEFAULT_HEAVY_MEDIA_RATIO_THRESHOLD,
  DEFAULT_HEAVY_MEDIA_MIN_BYTES,
  DEFAULT_MODERATE_TOTAL_BYTES,
  DEFAULT_BLOATED_TOTAL_BYTES,
  DEFAULT_MODERATE_RECLAIM_BYTES,
  DEFAULT_BLOATED_RECLAIM_BYTES,
  isValidConversationId,
  isValidTxId,
  normalizeReclaimPolicy,
  isProtectedTranscriptFile,
  classifyTempSystemSubkind,
  classifySessionFile,
  isTempCandidateReclaimable,
  isAllowedReclaimRelPath,
  resolveAppDataDirs,
  resolveCacheFilePath,
  resolveVaultRootDir,
  resolveVaultLockFilePath,
  atomicWriteJsonAsync,
  formatHealthBytes,
  formatStorageHealthMarkdown,
  buildStorageHealthReport,
  createSessionStorageScanner,
  scanSessionStorage: (conversationId, options) => defaultScanner.scanSessionStorage(conversationId, options),
  scanAllSessionsStorage: (options) => defaultScanner.scanAllSessionsStorage(options),
  reclaimSessionTempStorage: (options) => defaultScanner.reclaimSessionTempStorage(options),
  restoreReclaimedStorage: (txId, options) => defaultScanner.restoreReclaimedStorage(txId, options),
  listReclaimTransactions: (options) => defaultScanner.listReclaimTransactions(options),
  flushStorageStatsCache: (options) => defaultScanner.flushCache(options),
  invalidateStorageStatsCache: (cid, appDataDir) => defaultScanner.invalidateSessionCache(cid, appDataDir)
};
