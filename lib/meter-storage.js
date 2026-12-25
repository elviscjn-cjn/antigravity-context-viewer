'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { StringDecoder } = require('string_decoder');

const TRANSIENT_RENAME_ERROR_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const MAX_SQLITE_WRITE_EPOCH_ENTRIES = 64;
const sqliteWriteEpochByPath = new Map();
let globalSqliteWriteEpochSeq = 0;

function normalizeSqliteEpochKey(targetPath) {
  if (!targetPath || typeof targetPath !== 'string') return '';
  const resolved = path.resolve(targetPath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function bumpSqliteWriteEpoch(targetPath) {
  const key = normalizeSqliteEpochKey(targetPath);
  if (!key) return 0;
  globalSqliteWriteEpochSeq += 1;
  if (sqliteWriteEpochByPath.has(key)) sqliteWriteEpochByPath.delete(key);
  sqliteWriteEpochByPath.set(key, globalSqliteWriteEpochSeq);
  while (sqliteWriteEpochByPath.size > MAX_SQLITE_WRITE_EPOCH_ENTRIES) {
    const oldest = sqliteWriteEpochByPath.keys().next().value;
    if (oldest === undefined) break;
    sqliteWriteEpochByPath.delete(oldest);
  }
  return globalSqliteWriteEpochSeq;
}

function getSqliteWriteEpoch(ledgerPathOrSqlitePath) {
  if (!ledgerPathOrSqlitePath || typeof ledgerPathOrSqlitePath !== 'string') return 0;
  const resolved = path.resolve(ledgerPathOrSqlitePath);
  const target = resolved.endsWith('.sqlite') ? resolved : getPricingLedgerSqlitePath(resolved);
  const key = normalizeSqliteEpochKey(target);
  return sqliteWriteEpochByPath.get(key) || 0;
}
const DEFAULT_RENAME_RETRY_DELAYS_MS = [12, 28, 60];
const DEFAULT_REAL_FS_RENAME_RETRY_DELAYS_MS = [15, 35, 80, 160, 300, 500];
const LARGE_JSON_LIGHT_VERIFY_BYTES = 256 * 1024;
const MAX_SKIP_UNCHANGED_JSON_BYTES = 2 * 1024 * 1024;
const MAX_JSON_READ_CACHE_ENTRIES = 128;
const MAX_JSON_READ_CACHE_FILE_BYTES = 8 * 1024 * 1024;
const SAFE_WRITE_JSON_TMP_PATTERN = /^\.(.+)\.(\d+)\.(\d+)\.([0-9a-f]{8})\.tmp$/;
const DEFAULT_STALE_JSON_TMP_MAX_AGE_MS = 15 * 60 * 1000;
const DEFAULT_STALE_JSON_TMP_FORCE_AGE_MS = 60 * 60 * 1000;
const DEFAULT_STALE_TMP_EPERM_HARD_MAX_AGE_MS = 6 * 60 * 60 * 1000;
const origStorageFsReadFileSync = fs.readFileSync;
const origStorageFsStatSync = fs.statSync;
const origStorageFsPromisesReadFile = fs.promises.readFile;
const origStorageFsPromisesStat = fs.promises.stat;
const jsonReadCacheByPath = new Map();
const jsonReadCacheStats = {
  hits: 0,
  misses: 0,
  invalidations: 0
};

function normalizeJsonCacheKey(targetPath) {
  if (!targetPath || typeof targetPath !== 'string') return '';
  const resolved = path.resolve(targetPath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function canUseStorageJsonCache(fsImpl, options = {}) {
  if (options && options.cache === false) return false;
  return fsImpl === fs
    && fs.readFileSync === origStorageFsReadFileSync
    && fs.statSync === origStorageFsStatSync;
}

function cloneJsonCacheData(val) {
  if (val === null || typeof val !== 'object') return val;
  if (typeof structuredClone === 'function') {
    return structuredClone(val);
  }
  return JSON.parse(JSON.stringify(val));
}

function setBoundedJsonReadCache(key, entry) {
  if (!key) return;
  if (jsonReadCacheByPath.has(key)) jsonReadCacheByPath.delete(key);
  jsonReadCacheByPath.set(key, entry);
  while (jsonReadCacheByPath.size > MAX_JSON_READ_CACHE_ENTRIES) {
    const oldest = jsonReadCacheByPath.keys().next().value;
    if (oldest === undefined) break;
    jsonReadCacheByPath.delete(oldest);
  }
}

function invalidateJsonReadCache(targetPath = null) {
  if (!targetPath) {
    if (jsonReadCacheByPath.size > 0) {
      jsonReadCacheStats.invalidations += jsonReadCacheByPath.size;
      jsonReadCacheByPath.clear();
    }
    return;
  }
  const key = normalizeJsonCacheKey(targetPath);
  if (key && jsonReadCacheByPath.delete(key)) {
    jsonReadCacheStats.invalidations += 1;
  }
}

function getJsonReadCacheStats() {
  return {
    ...jsonReadCacheStats,
    entries: jsonReadCacheByPath.size
  };
}

function resetJsonReadCacheForTest() {
  jsonReadCacheByPath.clear();
  jsonReadCacheStats.hits = 0;
  jsonReadCacheStats.misses = 0;
  jsonReadCacheStats.invalidations = 0;
}

function isTransientFileLockError(err) {
  const code = String(err?.code || '').toUpperCase();
  return TRANSIENT_RENAME_ERROR_CODES.has(code)
    || (code === '' && /\b(EPERM|EBUSY|EACCES)\b/i.test(String(err?.message || '')));
}

function unlinkTempWithDeferredRetry(fsImpl, tmpPath, delayMs = 1500) {
  if (!tmpPath || !fsImpl) return;
  try {
    if (typeof fsImpl.existsSync === 'function' ? fsImpl.existsSync(tmpPath) : true) {
      if (typeof fsImpl.unlinkSync === 'function') {
        fsImpl.unlinkSync(tmpPath);
      }
    }
  } catch (err) {
    if (fsImpl === fs && isTransientFileLockError(err)) {
      try {
        const waitMs = Math.max(100, Number(delayMs) || 1500);
        const timer = setTimeout(() => {
          try {
            if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
          } catch { }
        }, waitMs);
        if (timer && typeof timer.unref === 'function') timer.unref();
      } catch { }
    }
  }
}

function verifyLargeJsonBoundarySync(fsImpl, filePath, expectedBytes, expectedFirstChar, expectedLastChar) {
  const fd = fsImpl.openSync(filePath, 'r');
  try {
    const st = fsImpl.fstatSync(fd);
    if (!st.isFile() || st.size !== expectedBytes || st.size < 2) {
      throw new Error(`大型 JSON 文件大小校验失败 (expected=${expectedBytes}, actual=${st.size})`);
    }
    const headLen = Math.min(64, st.size);
    const headBuf = Buffer.allocUnsafe(headLen);
    const headRead = fsImpl.readSync(fd, headBuf, 0, headLen, 0);
    const headTrimmed = headBuf.subarray(0, headRead).toString('utf8').trimStart();
    if (!headTrimmed || (expectedFirstChar && headTrimmed.charAt(0) !== expectedFirstChar)) {
      throw new Error('大型 JSON 文件头部边界校验失败');
    }
    const tailLen = Math.min(64, st.size);
    const tailBuf = Buffer.allocUnsafe(tailLen);
    const tailRead = fsImpl.readSync(fd, tailBuf, 0, tailLen, st.size - tailLen);
    const tailTrimmed = tailBuf.subarray(0, tailRead).toString('utf8').trimEnd();
    if (!tailTrimmed || (expectedLastChar && tailTrimmed.charAt(tailTrimmed.length - 1) !== expectedLastChar)) {
      throw new Error('大型 JSON 文件尾部边界校验失败');
    }
  } finally {
    try { fsImpl.closeSync(fd); } catch { }
  }
}

function renameFileWithTransientRetrySync(fsImpl, srcPath, destPath, options = {}) {
  const retryDelays = Array.isArray(options.renameRetryDelaysMs)
    ? options.renameRetryDelaysMs
    : (fsImpl === fs ? DEFAULT_REAL_FS_RENAME_RETRY_DELAYS_MS : DEFAULT_RENAME_RETRY_DELAYS_MS);
  const maxRetries = Number.isInteger(options.renameMaxRetries)
    ? Math.max(0, options.renameMaxRetries)
    : retryDelays.length;
  let lastErr = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      fsImpl.renameSync(srcPath, destPath);
      invalidateJsonReadCache(destPath);
      return { ok: true, attempts: attempt + 1 };
    } catch (err) {
      lastErr = err;
      const isTransient = isTransientFileLockError(err);
      if (!isTransient || attempt >= maxRetries) {
        throw lastErr;
      }
      const delayMs = Number(retryDelays[Math.min(attempt, retryDelays.length - 1)]) || 15;
      if (delayMs > 0) sleepSyncMs(delayMs);
    }
  }
  throw lastErr;
}

function safeWriteJsonSync(targetPath, data, options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const fsImpl = opts.fs || fs;
  if (!targetPath || typeof targetPath !== 'string') {
    return { ok: false, phase: 'argument', error: '目标文件路径无效', path: targetPath };
  }

  const resolved = path.resolve(targetPath);
  const dir = path.dirname(resolved);

  try {
    fsImpl.mkdirSync(dir, { recursive: true });
  } catch (err) {
    return { ok: false, phase: 'mkdir', ...(err?.code ? { code: err.code } : {}), error: err?.message || '创建父目录失败', path: resolved };
  }

  let existingTargetStat = null;
  try {
    if (fsImpl.existsSync(resolved)) {
      const st = fsImpl.statSync(resolved);
      if (st.isDirectory()) {
        return { ok: false, phase: 'validate_target', code: 'EISDIR', error: '目标路径是一个目录，无法写入文件', path: resolved };
      }
      existingTargetStat = st;
    }
  } catch (err) {
    return { ok: false, phase: 'stat', ...(err?.code ? { code: err.code } : {}), error: err?.message || '检查目标路径失败', path: resolved };
  }

  let serialized;
  try {
    const indent = opts.indent !== undefined ? opts.indent : 2;
    serialized = JSON.stringify(data, null, indent) + '\n';
  } catch (err) {
    return { ok: false, phase: 'serialize', error: err?.message || 'JSON 序列化失败', path: resolved };
  }

  const expectedBytes = Buffer.byteLength(serialized, 'utf8');
  const skipIfUnchanged = opts.skipIfUnchanged === true;
  const expectedBuf = (skipIfUnchanged && expectedBytes <= MAX_SKIP_UNCHANGED_JSON_BYTES)
    ? Buffer.from(serialized, 'utf8')
    : null;

  if (
    skipIfUnchanged
    && expectedBuf
    && existingTargetStat
    && typeof existingTargetStat.isFile === 'function'
    && existingTargetStat.isFile()
    && existingTargetStat.size === expectedBytes
  ) {
    let isRegularTarget = true;
    if (typeof fsImpl.lstatSync === 'function') {
      try {
        const lst = fsImpl.lstatSync(resolved);
        if (!lst || (typeof lst.isSymbolicLink === 'function' && lst.isSymbolicLink()) || (typeof lst.isFile === 'function' && !lst.isFile())) {
          isRegularTarget = false;
        }
      } catch {
        isRegularTarget = false;
      }
    }
    if (isRegularTarget) {
      const canCache = canUseStorageJsonCache(fsImpl, opts);
      const cacheKey = canCache ? normalizeJsonCacheKey(resolved) : '';
      let sameBytes = false;
      let cacheChecked = false;
      let matchedFromCache = false;

      if (canCache && cacheKey) {
        const cached = jsonReadCacheByPath.get(cacheKey);
        const sameIno = existingTargetStat.ino == null || cached?.ino == null || cached.ino === existingTargetStat.ino;
        const sameCtime = existingTargetStat.ctimeMs == null || cached?.ctimeMs == null || cached.ctimeMs === existingTargetStat.ctimeMs;
        if (
          cached
          && Buffer.isBuffer(cached.rawBuffer)
          && cached.size === existingTargetStat.size
          && cached.mtimeMs === existingTargetStat.mtimeMs
          && sameCtime
          && sameIno
        ) {
          cacheChecked = true;
          sameBytes = cached.rawBuffer.length === expectedBuf.length && cached.rawBuffer.equals(expectedBuf);
          matchedFromCache = sameBytes;
        }
      }

      if (!cacheChecked) {
        try {
          const diskRaw = fsImpl.readFileSync(resolved);
          const diskBuf = Buffer.isBuffer(diskRaw)
            ? diskRaw
            : Buffer.from(String(diskRaw), 'utf8');
          sameBytes = diskBuf.length === expectedBuf.length && diskBuf.equals(expectedBuf);
        } catch {
          sameBytes = false;
        }
      }

      if (sameBytes) {
        let parsedForCheck;
        if (typeof opts.validate === 'function' || !matchedFromCache) {
          try {
            parsedForCheck = JSON.parse(serialized);
            if (typeof opts.validate === 'function') {
              const valid = opts.validate(parsedForCheck);
              if (!valid) {
                throw new Error('临时文件内容未通过业务校验规则');
              }
            }
          } catch (err) {
            return {
              ok: false,
              phase: 'pre_verify',
              ...(err?.code ? { code: err.code } : {}),
              error: err?.message || '临时文件校验失败',
              path: resolved
            };
          }
        }
        if (!matchedFromCache && canCache && cacheKey && parsedForCheck !== undefined) {
          setBoundedJsonReadCache(cacheKey, {
            size: existingTargetStat.size,
            mtimeMs: existingTargetStat.mtimeMs,
            ctimeMs: existingTargetStat.ctimeMs ?? null,
            ino: existingTargetStat.ino ?? null,
            data: cloneJsonCacheData(parsedForCheck),
            hasData: true,
            rawBuffer: expectedBuf
          });
        }
        return {
          ok: true,
          path: resolved,
          bytes: expectedBytes,
          skippedUnchanged: true
        };
      }
    }
  }

  const useLightVerify = fsImpl === fs
    && typeof opts.validate !== 'function'
    && expectedBytes >= LARGE_JSON_LIGHT_VERIFY_BYTES;
  let expectedFirstChar = '';
  let expectedLastChar = '';
  if (useLightVerify) {
    const trimmedHead = serialized.slice(0, 64).trimStart();
    const trimmedTail = serialized.slice(-64).trimEnd();
    expectedFirstChar = trimmedHead ? trimmedHead.charAt(0) : '';
    expectedLastChar = trimmedTail ? trimmedTail.charAt(trimmedTail.length - 1) : '';
  }
  const baseName = path.basename(resolved);
  const rand = crypto.randomBytes(4).toString('hex');
  const tmpName = `.${baseName}.${process.pid}.${Date.now()}.${rand}.tmp`;
  const tmpPath = path.join(dir, tmpName);

  try {
    fsImpl.writeFileSync(tmpPath, serialized, 'utf8');
  } catch (err) {
    unlinkTempWithDeferredRetry(fsImpl, tmpPath);
    return { ok: false, phase: 'write_temp', ...(err?.code ? { code: err.code } : {}), error: err?.message || '写入临时文件失败', path: resolved };
  }

  try {
    if (useLightVerify) {
      verifyLargeJsonBoundarySync(fsImpl, tmpPath, expectedBytes, expectedFirstChar, expectedLastChar);
    } else {
      const tmpContent = fsImpl.readFileSync(tmpPath, 'utf8');
      const parsed = JSON.parse(tmpContent);
      if (typeof opts.validate === 'function') {
        const valid = opts.validate(parsed);
        if (!valid) {
          throw new Error('临时文件内容未通过业务校验规则');
        }
      }
    }
  } catch (err) {
    unlinkTempWithDeferredRetry(fsImpl, tmpPath);
    return { ok: false, phase: 'pre_verify', ...(err?.code ? { code: err.code } : {}), error: err?.message || '临时文件校验失败', path: resolved };
  }

  try {
    renameFileWithTransientRetrySync(fsImpl, tmpPath, resolved, opts);
  } catch (renameErr) {

    unlinkTempWithDeferredRetry(fsImpl, tmpPath);
    return { ok: false, phase: 'rename', ...(renameErr?.code ? { code: renameErr.code } : {}), error: renameErr?.message || '重命名替换目标文件失败', path: resolved };
  }

  let postVerifiedParsed;
  try {
    if (useLightVerify) {
      verifyLargeJsonBoundarySync(fsImpl, resolved, expectedBytes, expectedFirstChar, expectedLastChar);
    } else {
      const finalContent = fsImpl.readFileSync(resolved, 'utf8');
      const finalParsed = JSON.parse(finalContent);
      if (typeof opts.validate === 'function') {
        const valid = opts.validate(finalParsed);
        if (!valid) {
          throw new Error('目标文件写后校验未通过业务规则');
        }
      }
      postVerifiedParsed = finalParsed;
    }
  } catch (postErr) {
    return { ok: false, phase: 'post_verify', ...(postErr?.code ? { code: postErr.code } : {}), error: postErr?.message || '替换后读回校验失败', path: resolved };
  }

  if (skipIfUnchanged && expectedBuf && canUseStorageJsonCache(fsImpl, opts)) {
    try {
      const postSt = fsImpl.statSync(resolved);
      if (postSt && typeof postSt.isFile === 'function' && postSt.isFile() && postSt.size === expectedBytes) {
        const postCacheKey = normalizeJsonCacheKey(resolved);
        if (postCacheKey) {
          setBoundedJsonReadCache(postCacheKey, {
            size: postSt.size,
            mtimeMs: postSt.mtimeMs,
            ctimeMs: postSt.ctimeMs ?? null,
            ino: postSt.ino ?? null,
            data: postVerifiedParsed !== undefined ? cloneJsonCacheData(postVerifiedParsed) : undefined,
            hasData: postVerifiedParsed !== undefined,
            rawBuffer: expectedBuf
          });
        }
      }
    } catch { }
  }

  return {
    ok: true,
    path: resolved,
    bytesWritten: expectedBytes
  };
}

function safeWriteJsonIfChangedSync(targetPath, data, options = {}) {
  const opts = (options && typeof options === 'object')
    ? { ...options, skipIfUnchanged: true }
    : { skipIfUnchanged: true };
  return safeWriteJsonSync(targetPath, data, opts);
}

function resolveAsyncFsImpl(customFs) {
  if (!customFs || customFs === fs || customFs === fs.promises) {
    return { fsp: fs.promises, isRealFs: true };
  }
  if (customFs.promises && typeof customFs.promises === 'object') {
    return { fsp: customFs.promises, isRealFs: customFs.promises === fs.promises };
  }
  return { fsp: customFs, isRealFs: false };
}

function canUseStorageJsonCacheAsync(fsp, isRealFs, options = {}) {
  if (options && options.cache === false) return false;
  return isRealFs
    && fsp === fs.promises
    && fs.promises.readFile === origStorageFsPromisesReadFile
    && fs.promises.stat === origStorageFsPromisesStat;
}

async function unlinkTempWithDeferredRetryAsync(fsp, tmpPath, delayMs = 1500, isRealFs = (fsp === fs.promises)) {
  if (!tmpPath || !fsp || typeof fsp.unlink !== 'function') return;
  try {
    await fsp.unlink(tmpPath);
  } catch (err) {
    if (err && err.code === 'ENOENT') return;
    if (isRealFs && isTransientFileLockError(err)) {
      try {
        const waitMs = Math.max(100, Number(delayMs) || 1500);
        const timer = setTimeout(() => {
          fs.promises.unlink(tmpPath).catch(() => {});
        }, waitMs);
        if (timer && typeof timer.unref === 'function') timer.unref();
      } catch { }
    }
  }
}

async function verifyLargeJsonBoundaryAsync(fsp, filePath, expectedBytes, expectedFirstChar, expectedLastChar) {
  const fh = await fsp.open(filePath, 'r');
  try {
    const st = await fh.stat();
    if (!st.isFile() || st.size !== expectedBytes || st.size < 2) {
      throw new Error(`大型 JSON 文件大小校验失败 (expected=${expectedBytes}, actual=${st.size})`);
    }
    const headLen = Math.min(64, st.size);
    const headBuf = Buffer.allocUnsafe(headLen);
    const headRes = await fh.read(headBuf, 0, headLen, 0);
    const headTrimmed = headBuf.subarray(0, headRes.bytesRead).toString('utf8').trimStart();
    if (!headTrimmed || (expectedFirstChar && headTrimmed.charAt(0) !== expectedFirstChar)) {
      throw new Error('大型 JSON 文件头部边界校验失败');
    }
    const tailLen = Math.min(64, st.size);
    const tailBuf = Buffer.allocUnsafe(tailLen);
    const tailRes = await fh.read(tailBuf, 0, tailLen, st.size - tailLen);
    const tailTrimmed = tailBuf.subarray(0, tailRes.bytesRead).toString('utf8').trimEnd();
    if (!tailTrimmed || (expectedLastChar && tailTrimmed.charAt(tailTrimmed.length - 1) !== expectedLastChar)) {
      throw new Error('大型 JSON 文件尾部边界校验失败');
    }
  } finally {
    try { await fh.close(); } catch { }
  }
}

async function renameFileWithTransientRetryAsync(fsp, srcPath, destPath, options = {}, isRealFs = (fsp === fs.promises)) {
  const retryDelays = Array.isArray(options.renameRetryDelaysMs)
    ? options.renameRetryDelaysMs
    : (isRealFs ? DEFAULT_REAL_FS_RENAME_RETRY_DELAYS_MS : DEFAULT_RENAME_RETRY_DELAYS_MS);
  const maxRetries = Number.isInteger(options.renameMaxRetries)
    ? Math.max(0, options.renameMaxRetries)
    : retryDelays.length;
  let lastErr = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      await fsp.rename(srcPath, destPath);
      invalidateJsonReadCache(destPath);
      return { ok: true, attempts: attempt + 1 };
    } catch (err) {
      lastErr = err;
      const isTransient = isTransientFileLockError(err);
      if (!isTransient || attempt >= maxRetries) {
        throw lastErr;
      }
      const delayMs = Number(retryDelays[Math.min(attempt, retryDelays.length - 1)]) || 15;
      if (delayMs > 0) {
        await new Promise(resolve => setTimeout(resolve, delayMs));
      }
    }
  }
  throw lastErr;
}

async function safeWriteJsonAsync(targetPath, data, options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const { fsp, isRealFs } = resolveAsyncFsImpl(opts.fs);
  if (!targetPath || typeof targetPath !== 'string') {
    return { ok: false, phase: 'argument', error: '目标文件路径无效', path: targetPath };
  }

  const resolved = path.resolve(targetPath);
  const dir = path.dirname(resolved);

  try {
    await fsp.mkdir(dir, { recursive: true });
  } catch (err) {
    return { ok: false, phase: 'mkdir', ...(err?.code ? { code: err.code } : {}), error: err?.message || '创建父目录失败', path: resolved };
  }

  let existingTargetStat = null;
  try {
    const st = await fsp.stat(resolved);
    if (st && typeof st.isDirectory === 'function' && st.isDirectory()) {
      return { ok: false, phase: 'validate_target', code: 'EISDIR', error: '目标路径是一个目录，无法写入文件', path: resolved };
    }
    existingTargetStat = st;
  } catch (err) {
    if (!(err && err.code === 'ENOENT')) {
      return { ok: false, phase: 'stat', ...(err?.code ? { code: err.code } : {}), error: err?.message || '检查目标路径失败', path: resolved };
    }
  }

  let serialized;
  try {
    const indent = opts.indent !== undefined ? opts.indent : 2;
    serialized = JSON.stringify(data, null, indent) + '\n';
  } catch (err) {
    return { ok: false, phase: 'serialize', error: err?.message || 'JSON 序列化失败', path: resolved };
  }

  const expectedBytes = Buffer.byteLength(serialized, 'utf8');
  const skipIfUnchanged = opts.skipIfUnchanged === true;
  const expectedBuf = (skipIfUnchanged && expectedBytes <= MAX_SKIP_UNCHANGED_JSON_BYTES)
    ? Buffer.from(serialized, 'utf8')
    : null;

  if (
    skipIfUnchanged
    && expectedBuf
    && existingTargetStat
    && typeof existingTargetStat.isFile === 'function'
    && existingTargetStat.isFile()
    && existingTargetStat.size === expectedBytes
  ) {
    let isRegularTarget = true;
    if (typeof fsp.lstat === 'function') {
      try {
        const lst = await fsp.lstat(resolved);
        if (!lst || (typeof lst.isSymbolicLink === 'function' && lst.isSymbolicLink()) || (typeof lst.isFile === 'function' && !lst.isFile())) {
          isRegularTarget = false;
        }
      } catch {
        isRegularTarget = false;
      }
    }
    if (isRegularTarget) {
      const canCache = canUseStorageJsonCacheAsync(fsp, isRealFs, opts);
      const cacheKey = canCache ? normalizeJsonCacheKey(resolved) : '';
      let sameBytes = false;
      let cacheChecked = false;
      let matchedFromCache = false;

      if (canCache && cacheKey) {
        const cached = jsonReadCacheByPath.get(cacheKey);
        const sameIno = existingTargetStat.ino == null || cached?.ino == null || cached.ino === existingTargetStat.ino;
        const sameCtime = existingTargetStat.ctimeMs == null || cached?.ctimeMs == null || cached.ctimeMs === existingTargetStat.ctimeMs;
        if (
          cached
          && Buffer.isBuffer(cached.rawBuffer)
          && cached.size === existingTargetStat.size
          && cached.mtimeMs === existingTargetStat.mtimeMs
          && sameCtime
          && sameIno
        ) {
          cacheChecked = true;
          sameBytes = cached.rawBuffer.length === expectedBuf.length && cached.rawBuffer.equals(expectedBuf);
          matchedFromCache = sameBytes;
        }
      }

      if (!cacheChecked) {
        try {
          const diskRaw = await fsp.readFile(resolved);
          const diskBuf = Buffer.isBuffer(diskRaw)
            ? diskRaw
            : Buffer.from(String(diskRaw), 'utf8');
          sameBytes = diskBuf.length === expectedBuf.length && diskBuf.equals(expectedBuf);
        } catch {
          sameBytes = false;
        }
      }

      if (sameBytes) {
        let parsedForCheck;
        if (typeof opts.validate === 'function' || !matchedFromCache) {
          try {
            parsedForCheck = JSON.parse(serialized);
            if (typeof opts.validate === 'function') {
              const valid = await opts.validate(parsedForCheck);
              if (!valid) {
                throw new Error('临时文件内容未通过业务校验规则');
              }
            }
          } catch (err) {
            return {
              ok: false,
              phase: 'pre_verify',
              ...(err?.code ? { code: err.code } : {}),
              error: err?.message || '临时文件校验失败',
              path: resolved
            };
          }
        }
        if (!matchedFromCache && canCache && cacheKey && parsedForCheck !== undefined) {
          setBoundedJsonReadCache(cacheKey, {
            size: existingTargetStat.size,
            mtimeMs: existingTargetStat.mtimeMs,
            ctimeMs: existingTargetStat.ctimeMs ?? null,
            ino: existingTargetStat.ino ?? null,
            data: cloneJsonCacheData(parsedForCheck),
            hasData: true,
            rawBuffer: expectedBuf
          });
        }
        return {
          ok: true,
          path: resolved,
          bytes: expectedBytes,
          skippedUnchanged: true
        };
      }
    }
  }

  const useLightVerify = isRealFs
    && typeof opts.validate !== 'function'
    && expectedBytes >= LARGE_JSON_LIGHT_VERIFY_BYTES;
  let expectedFirstChar = '';
  let expectedLastChar = '';
  if (useLightVerify) {
    const trimmedHead = serialized.slice(0, 64).trimStart();
    const trimmedTail = serialized.slice(-64).trimEnd();
    expectedFirstChar = trimmedHead ? trimmedHead.charAt(0) : '';
    expectedLastChar = trimmedTail ? trimmedTail.charAt(trimmedTail.length - 1) : '';
  }
  const baseName = path.basename(resolved);
  const rand = crypto.randomBytes(4).toString('hex');
  const tmpName = `.${baseName}.${process.pid}.${Date.now()}.${rand}.tmp`;
  const tmpPath = path.join(dir, tmpName);

  try {
    await fsp.writeFile(tmpPath, serialized, 'utf8');
  } catch (err) {
    await unlinkTempWithDeferredRetryAsync(fsp, tmpPath, 1500, isRealFs);
    return { ok: false, phase: 'write_temp', ...(err?.code ? { code: err.code } : {}), error: err?.message || '写入临时文件失败', path: resolved };
  }

  try {
    if (useLightVerify) {
      await verifyLargeJsonBoundaryAsync(fsp, tmpPath, expectedBytes, expectedFirstChar, expectedLastChar);
    } else {
      const tmpContent = await fsp.readFile(tmpPath, 'utf8');
      const parsed = JSON.parse(tmpContent);
      if (typeof opts.validate === 'function') {
        const valid = await opts.validate(parsed);
        if (!valid) {
          throw new Error('临时文件内容未通过业务校验规则');
        }
      }
    }
  } catch (err) {
    await unlinkTempWithDeferredRetryAsync(fsp, tmpPath, 1500, isRealFs);
    return { ok: false, phase: 'pre_verify', ...(err?.code ? { code: err.code } : {}), error: err?.message || '临时文件校验失败', path: resolved };
  }

  try {
    await renameFileWithTransientRetryAsync(fsp, tmpPath, resolved, opts, isRealFs);
  } catch (renameErr) {
    await unlinkTempWithDeferredRetryAsync(fsp, tmpPath, 1500, isRealFs);
    return { ok: false, phase: 'rename', ...(renameErr?.code ? { code: renameErr.code } : {}), error: renameErr?.message || '重命名替换目标文件失败', path: resolved };
  }

  let postVerifiedParsed;
  try {
    if (useLightVerify) {
      await verifyLargeJsonBoundaryAsync(fsp, resolved, expectedBytes, expectedFirstChar, expectedLastChar);
    } else {
      const finalContent = await fsp.readFile(resolved, 'utf8');
      const finalParsed = JSON.parse(finalContent);
      if (typeof opts.validate === 'function') {
        const valid = await opts.validate(finalParsed);
        if (!valid) {
          throw new Error('目标文件写后校验未通过业务规则');
        }
      }
      postVerifiedParsed = finalParsed;
    }
  } catch (postErr) {
    return { ok: false, phase: 'post_verify', ...(postErr?.code ? { code: postErr.code } : {}), error: postErr?.message || '替换后读回校验失败', path: resolved };
  }

  if (skipIfUnchanged && expectedBuf && canUseStorageJsonCacheAsync(fsp, isRealFs, opts)) {
    try {
      const postSt = await fsp.stat(resolved);
      if (postSt && typeof postSt.isFile === 'function' && postSt.isFile() && postSt.size === expectedBytes) {
        const postCacheKey = normalizeJsonCacheKey(resolved);
        if (postCacheKey) {
          setBoundedJsonReadCache(postCacheKey, {
            size: postSt.size,
            mtimeMs: postSt.mtimeMs,
            ctimeMs: postSt.ctimeMs ?? null,
            ino: postSt.ino ?? null,
            data: postVerifiedParsed !== undefined ? cloneJsonCacheData(postVerifiedParsed) : undefined,
            hasData: postVerifiedParsed !== undefined,
            rawBuffer: expectedBuf
          });
        }
      }
    } catch { }
  }

  return {
    ok: true,
    path: resolved,
    bytesWritten: expectedBytes
  };
}

function safeWriteJsonIfChangedAsync(targetPath, data, options = {}) {
  const opts = (options && typeof options === 'object')
    ? { ...options, skipIfUnchanged: true }
    : { skipIfUnchanged: true };
  return safeWriteJsonAsync(targetPath, data, opts);
}

const CORRUPT_KEEP_COUNT = 3;
const CORRUPT_KEEP_TOTAL_BYTES = 64 * 1024 * 1024;

function quarantineCorruptCopy(fsImpl, resolved, content, options = {}) {
  const keepCount = Number.isInteger(options.corruptKeepCount) ? options.corruptKeepCount : CORRUPT_KEEP_COUNT;
  const keepBytes = Number.isFinite(options.corruptKeepBytes) ? options.corruptKeepBytes : CORRUPT_KEEP_TOTAL_BYTES;
  const dir = path.dirname(resolved);
  const base = path.basename(resolved).replace(/\.json$/i, '');
  const prefix = `${base}.corrupt.`;
  const size = Buffer.byteLength(content, 'utf8');
  const entries = [];
  for (const name of fsImpl.readdirSync(dir)) {
    if (!name.startsWith(prefix) || !name.endsWith('.json')) continue;
    const full = path.join(dir, name);
    try {
      const st = fsImpl.statSync(full);
      if (st.isFile()) entries.push({ full, size: st.size, mtimeMs: st.mtimeMs });
    } catch {}
  }
  for (const e of entries) {
    if (e.size !== size) continue;
    try {
      if (fsImpl.readFileSync(e.full, 'utf8') === content) return e.full;
    } catch {}
  }
  if (size > keepBytes) return null;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const target = path.join(dir, `${prefix}${stamp}.json`);
  fsImpl.copyFileSync(resolved, target);
  entries.push({ full: target, size, mtimeMs: Date.now() + 1 });
  entries.sort((a, b) => b.mtimeMs - a.mtimeMs);
  let total = 0;
  entries.forEach((e, i) => {
    total += e.size;
    if (e.full === target) return;
    if (i >= keepCount || total > keepBytes) {
      try { fsImpl.unlinkSync(e.full); } catch {}
    }
  });
  return target;
}

function safeReadJsonSync(targetPath, fallbackValue = null, options = {}) {
  const fsImpl = options.fs || fs;
  if (!targetPath) {
    return { ok: false, data: fallbackValue, exists: false, corrupted: false, error: '未指定目标路径' };
  }

  const resolved = path.resolve(targetPath);
  const canCache = canUseStorageJsonCache(fsImpl, options);
  const cacheKey = canCache ? normalizeJsonCacheKey(resolved) : '';
  let st = null;
  if (typeof fsImpl.statSync === 'function') {
    try {
      st = fsImpl.statSync(resolved);
      if (st && typeof st.isDirectory === 'function' && st.isDirectory()) {
        if (cacheKey) invalidateJsonReadCache(resolved);
        return { ok: false, data: fallbackValue, exists: true, corrupted: false, code: 'EISDIR', error: '目标路径是一个目录，无法作为文件读取' };
      }
    } catch (statErr) {
      if (cacheKey) invalidateJsonReadCache(resolved);
      if (statErr && statErr.code === 'ENOENT') {
        return { ok: true, data: fallbackValue, exists: false, corrupted: false };
      }
      return {
        ok: false,
        data: fallbackValue,
        exists: true,
        corrupted: false,
        code: statErr?.code,
        error: statErr?.message || '检查目标文件状态失败'
      };
    }
  } else if (!fsImpl.existsSync(resolved)) {
    if (cacheKey) invalidateJsonReadCache(resolved);
    return { ok: true, data: fallbackValue, exists: false, corrupted: false };
  }

  if (canCache && cacheKey && st && st.size > 0 && st.size <= MAX_JSON_READ_CACHE_FILE_BYTES) {
    const cached = jsonReadCacheByPath.get(cacheKey);
    const sameIno = st.ino == null || cached?.ino == null || cached.ino === st.ino;
    const sameCtime = st.ctimeMs == null || cached?.ctimeMs == null || cached.ctimeMs === st.ctimeMs;
    if (cached && cached.hasData !== false && cached.size === st.size && cached.mtimeMs === st.mtimeMs && sameCtime && sameIno) {
      let validHit = true;
      if (typeof options.validate === 'function') {
        try {
          validHit = Boolean(options.validate(cached.data));
        } catch {
          validHit = false;
        }
      }
      if (validHit) {
        jsonReadCacheStats.hits += 1;
        setBoundedJsonReadCache(cacheKey, cached);
        const outData = options.clone === false ? cached.data : cloneJsonCacheData(cached.data);
        return { ok: true, data: outData, exists: true, corrupted: false, fromCache: true };
      }
    }
  }
  if (canCache) {
    jsonReadCacheStats.misses += 1;
  }

  let content = '';
  try {
    content = fsImpl.readFileSync(resolved, 'utf8');
  } catch (err) {
    if (cacheKey) invalidateJsonReadCache(resolved);
    return { ok: false, data: fallbackValue, exists: true, corrupted: false, code: err?.code, error: err?.message || '读取文件失败' };
  }

  if (!content.trim()) {
    if (cacheKey) invalidateJsonReadCache(resolved);
    return { ok: false, data: fallbackValue, exists: true, corrupted: true, error: '文件内容为空' };
  }

  try {
    const parsed = JSON.parse(content);
    if (typeof options.validate === 'function') {
      const valid = options.validate(parsed);
      if (!valid) {
        throw new Error('数据结构未通过业务校验');
      }
    }
    if (canCache && cacheKey && st && st.size > 0 && st.size <= MAX_JSON_READ_CACHE_FILE_BYTES) {
      let rawBuffer = null;
      if (st.size <= MAX_SKIP_UNCHANGED_JSON_BYTES) {
        const candidateBuf = Buffer.from(content, 'utf8');
        if (candidateBuf.length === st.size) {
          rawBuffer = candidateBuf;
        }
      }
      setBoundedJsonReadCache(cacheKey, {
        size: st.size,
        mtimeMs: st.mtimeMs,
        ctimeMs: st.ctimeMs ?? null,
        ino: st.ino ?? null,
        data: options.clone === false ? parsed : cloneJsonCacheData(parsed),
        hasData: true,
        ...(rawBuffer ? { rawBuffer } : {})
      });
    }
    return { ok: true, data: parsed, exists: true, corrupted: false };
  } catch (parseErr) {
    if (cacheKey) invalidateJsonReadCache(resolved);
    let quarantinePath = null;
    if (options.quarantineCorrupt !== false) {
      try {
        quarantinePath = quarantineCorruptCopy(fsImpl, resolved, content, options);
      } catch {}
    }

    if (options.backupPath && fsImpl.existsSync(options.backupPath)) {
      try {
        const bakContent = fsImpl.readFileSync(options.backupPath, 'utf8');
        const bakParsed = JSON.parse(bakContent);
        if (!options.validate || options.validate(bakParsed)) {
          return {
            ok: true,
            data: bakParsed,
            exists: true,
            corrupted: true,
            recoveredFromBackup: true,
            backupPath: options.backupPath,
            quarantinePath,
            error: parseErr?.message || '原始文件损坏，已从备份恢复'
          };
        }
      } catch {}
    }

    return {
      ok: false,
      data: fallbackValue,
      exists: true,
      corrupted: true,
      quarantinePath,
      error: parseErr?.message || 'JSON 解析失败'
    };
  }
}

const LOCK_SLEEP_BUF = typeof SharedArrayBuffer === 'function'
  ? new Int32Array(new SharedArrayBuffer(4))
  : null;

const DEFAULT_FILE_LOCK_TIMEOUT_MS = 15000;
const DEFAULT_FILE_LOCK_STALE_MS = 30000;
const DEFAULT_EMPTY_LOCK_GRACE_MS = 50;
const DEFAULT_FILE_LOCK_POLL_MS = 15;

function sleepSyncMs(ms) {
  if (LOCK_SLEEP_BUF) {
    try {
      Atomics.wait(LOCK_SLEEP_BUF, 0, 0, ms);
    } catch {}
  }
}

function isLockPidAlive(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (err) {
    return err && err.code === 'EPERM';
  }
}

function parseLockFileMetadata(raw) {
  const text = String(raw || '').trim();
  if (!text) {
    return { validOwner: false, emptyOrCorrupt: true, pid: null, createdAtMs: null, nonce: null };
  }
  if (text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text);
      const pid = Number(parsed?.pid);
      const createdAtMs = Number(parsed?.createdAtMs);
      const nonce = typeof parsed?.nonce === 'string' && parsed.nonce ? parsed.nonce : null;
      if (Number.isInteger(pid) && pid > 0) {
        return {
          validOwner: true,
          emptyOrCorrupt: false,
          pid,
          createdAtMs: Number.isFinite(createdAtMs) && createdAtMs > 0 ? createdAtMs : null,
          nonce
        };
      }
    } catch { }
    return { validOwner: false, emptyOrCorrupt: true, pid: null, createdAtMs: null, nonce: null };
  }
  const parts = text.split(':');
  const pid = parseInt(parts[0], 10);
  const ts = parts[1] ? Number(parts[1]) : NaN;
  if (Number.isInteger(pid) && pid > 0) {
    return {
      validOwner: true,
      emptyOrCorrupt: false,
      pid,
      createdAtMs: Number.isFinite(ts) && ts > 0 ? ts : null,
      nonce: null
    };
  }
  return { validOwner: false, emptyOrCorrupt: true, pid: null, createdAtMs: null, nonce: null };
}

function parseStorageFiniteNum(raw) {
  if (raw === null || raw === undefined || typeof raw === 'boolean') return null;
  if (typeof raw === 'string' && !raw.trim()) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function normalizeStoragePosMs(raw) {
  const n = parseStorageFiniteNum(raw);
  if (n === null || n <= 0) return null;
  return (n > 1e9 && n < 1e11) ? Math.round(n * 1000) : n;
}

function tryReclaimStaleFileLock(lockFile, options = {}) {
  const rawStale = parseStorageFiniteNum(options.staleMs);
  const staleMs = (rawStale !== null && rawStale > 0)
    ? rawStale
    : DEFAULT_FILE_LOCK_STALE_MS;
  const rawEmptyGrace = parseStorageFiniteNum(options.emptyGraceMs);
  const emptyGraceMs = (rawEmptyGrace !== null && rawEmptyGrace >= 0)
    ? rawEmptyGrace
    : DEFAULT_EMPTY_LOCK_GRACE_MS;
  const nowMs = Date.now();

  let st;
  try {
    st = fs.statSync(lockFile);
  } catch (err) {
    return Boolean(err && err.code === 'ENOENT');
  }

  let raw = '';
  try {
    raw = fs.readFileSync(lockFile, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') return true;
    if (nowMs - (Number(st.mtimeMs) || 0) >= emptyGraceMs) {
      try { fs.unlinkSync(lockFile); return true; } catch { }
    }
    return false;
  }

  const meta = parseLockFileMetadata(raw);
  const lockAgeMs = Math.max(0, nowMs - (meta.createdAtMs || Number(st.mtimeMs) || 0));

  if (meta.emptyOrCorrupt) {
    if (Math.max(0, nowMs - (Number(st.mtimeMs) || 0)) >= emptyGraceMs) {
      try { fs.unlinkSync(lockFile); return true; } catch { }
    }
    return false;
  }

  if (!isLockPidAlive(meta.pid) || lockAgeMs >= staleMs) {
    try { fs.unlinkSync(lockFile); return true; } catch { }
  }
  return false;
}

function tryAcquireFileLockOnce(lockFile) {
  const nonce = crypto.randomBytes(6).toString('hex');
  const payload = JSON.stringify({
    pid: process.pid,
    createdAtMs: Date.now(),
    nonce
  });
  const fd = fs.openSync(lockFile, 'wx');
  try {
    fs.writeSync(fd, payload, 0, 'utf8');
  } catch (writeErr) {
    try { fs.closeSync(fd); } catch {}
    try { fs.unlinkSync(lockFile); } catch {}
    throw writeErr;
  }
  fs.closeSync(fd);
  return {
    lockFile,
    pid: process.pid,
    nonce,
    release: () => {
      try {
        if (!fs.existsSync(lockFile)) return;
        const cur = parseLockFileMetadata(fs.readFileSync(lockFile, 'utf8'));
        if (cur.nonce && cur.nonce !== nonce) return;
        if (!cur.nonce && cur.pid && cur.pid !== process.pid) return;
        fs.unlinkSync(lockFile);
      } catch {}
    }
  };
}

function normalizeLockOptions(timeoutOrOptions = DEFAULT_FILE_LOCK_TIMEOUT_MS) {
  if (typeof timeoutOrOptions === 'number') {
    return {
      timeoutMs: timeoutOrOptions,
      staleMs: DEFAULT_FILE_LOCK_STALE_MS,
      emptyGraceMs: DEFAULT_EMPTY_LOCK_GRACE_MS,
      pollMs: DEFAULT_FILE_LOCK_POLL_MS
    };
  }
  const opts = timeoutOrOptions && typeof timeoutOrOptions === 'object' ? timeoutOrOptions : {};
  const rawTimeout = parseStorageFiniteNum(opts.timeoutMs);
  const rawStale = parseStorageFiniteNum(opts.staleMs);
  const rawEmptyGrace = parseStorageFiniteNum(opts.emptyGraceMs);
  const rawPoll = parseStorageFiniteNum(opts.pollMs);
  return {
    timeoutMs: (rawTimeout !== null && rawTimeout > 0)
      ? rawTimeout
      : DEFAULT_FILE_LOCK_TIMEOUT_MS,
    staleMs: (rawStale !== null && rawStale > 0)
      ? rawStale
      : DEFAULT_FILE_LOCK_STALE_MS,
    emptyGraceMs: (rawEmptyGrace !== null && rawEmptyGrace >= 0)
      ? rawEmptyGrace
      : DEFAULT_EMPTY_LOCK_GRACE_MS,
    pollMs: (rawPoll !== null && rawPoll > 0)
      ? Math.max(5, rawPoll)
      : DEFAULT_FILE_LOCK_POLL_MS
  };
}

async function tryReclaimStaleFileLockAsync(lockFile, options = {}) {
  const rawStale = parseStorageFiniteNum(options.staleMs);
  const staleMs = (rawStale !== null && rawStale > 0)
    ? rawStale
    : DEFAULT_FILE_LOCK_STALE_MS;
  const rawEmptyGrace = parseStorageFiniteNum(options.emptyGraceMs);
  const emptyGraceMs = (rawEmptyGrace !== null && rawEmptyGrace >= 0)
    ? rawEmptyGrace
    : DEFAULT_EMPTY_LOCK_GRACE_MS;
  const nowMs = Date.now();

  let st;
  try {
    st = await fs.promises.stat(lockFile);
  } catch (err) {
    return Boolean(err && err.code === 'ENOENT');
  }

  let raw = '';
  try {
    raw = await fs.promises.readFile(lockFile, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') return true;
    if (nowMs - (Number(st.mtimeMs) || 0) >= emptyGraceMs) {
      try { await fs.promises.unlink(lockFile); return true; } catch { }
    }
    return false;
  }

  const meta = parseLockFileMetadata(raw);
  const lockAgeMs = Math.max(0, nowMs - (meta.createdAtMs || Number(st.mtimeMs) || 0));

  if (meta.emptyOrCorrupt) {
    if (Math.max(0, nowMs - (Number(st.mtimeMs) || 0)) >= emptyGraceMs) {
      try { await fs.promises.unlink(lockFile); return true; } catch { }
    }
    return false;
  }

  if (!isLockPidAlive(meta.pid) || lockAgeMs >= staleMs) {
    try { await fs.promises.unlink(lockFile); return true; } catch { }
  }
  return false;
}

async function tryAcquireFileLockOnceAsync(lockFile) {
  const nonce = crypto.randomBytes(6).toString('hex');
  const payload = JSON.stringify({
    pid: process.pid,
    createdAtMs: Date.now(),
    nonce
  });
  const fh = await fs.promises.open(lockFile, 'wx');
  try {
    const buf = Buffer.from(payload, 'utf8');
    await fh.write(buf, 0, buf.length, 0);
  } catch (writeErr) {
    try { await fh.close(); } catch {}
    try { await fs.promises.unlink(lockFile); } catch {}
    throw writeErr;
  }
  await fh.close();
  return {
    lockFile,
    pid: process.pid,
    nonce,
    release: () => {
      try {
        if (!fs.existsSync(lockFile)) return;
        const cur = parseLockFileMetadata(fs.readFileSync(lockFile, 'utf8'));
        if (cur.nonce && cur.nonce !== nonce) return;
        if (!cur.nonce && cur.pid && cur.pid !== process.pid) return;
        fs.unlinkSync(lockFile);
      } catch {}
    },
    releaseAsync: async () => {
      try {
        let raw;
        try {
          raw = await fs.promises.readFile(lockFile, 'utf8');
        } catch (err) {
          if (err && err.code === 'ENOENT') return;
          throw err;
        }
        const cur = parseLockFileMetadata(raw);
        if (cur.nonce && cur.nonce !== nonce) return;
        if (!cur.nonce && cur.pid && cur.pid !== process.pid) return;
        await fs.promises.unlink(lockFile);
      } catch {}
    }
  };
}

async function acquireFileLockAsync(targetPath, timeoutOrOptions = DEFAULT_FILE_LOCK_TIMEOUT_MS) {
  const opts = normalizeLockOptions(timeoutOrOptions);
  const resolved = path.resolve(targetPath);
  const lockFile = `${resolved}.lock`;
  try { await fs.promises.mkdir(path.dirname(lockFile), { recursive: true }); } catch {}
  const start = Date.now();
  while (true) {
    try {
      return await tryAcquireFileLockOnceAsync(lockFile);
    } catch {
      if (Date.now() - start >= opts.timeoutMs) {
        throw new Error(`获取文件写锁超时 (${lockFile})`);
      }
      const reclaimed = await tryReclaimStaleFileLockAsync(lockFile, opts);
      if (reclaimed) continue;
      await new Promise(resolve => setTimeout(resolve, opts.pollMs));
    }
  }
}

async function withFileLockAsync(targetPath, fn, timeoutOrOptions = DEFAULT_FILE_LOCK_TIMEOUT_MS) {
  const lock = await acquireFileLockAsync(targetPath, timeoutOrOptions);
  try {
    return await fn();
  } finally {
    if (typeof lock.releaseAsync === 'function') {
      await lock.releaseAsync();
    } else {
      lock.release();
    }
  }
}

function acquireSyncFileLock(targetPath, timeoutOrOptions = DEFAULT_FILE_LOCK_TIMEOUT_MS) {
  const opts = normalizeLockOptions(timeoutOrOptions);
  const resolved = path.resolve(targetPath);
  const lockFile = `${resolved}.lock`;
  try { fs.mkdirSync(path.dirname(lockFile), { recursive: true }); } catch {}
  const start = Date.now();
  while (true) {
    try {
      return tryAcquireFileLockOnce(lockFile);
    } catch {
      if (Date.now() - start >= opts.timeoutMs) {
        throw new Error(`获取文件写锁超时 (${lockFile})`);
      }
      const reclaimed = tryReclaimStaleFileLock(lockFile, opts);
      if (reclaimed) continue;
      sleepSyncMs(opts.pollMs);
    }
  }
}

function withFileLockSync(targetPath, fn, timeoutOrOptions = DEFAULT_FILE_LOCK_TIMEOUT_MS) {
  const lock = acquireSyncFileLock(targetPath, timeoutOrOptions);
  try {
    return fn();
  } finally {
    lock.release();
  }
}

const LARGE_JSON_STREAM_CHUNK_BYTES = 1024 * 1024;
const MAX_SINGLE_LEDGER_VALUE_CHARS = 16 * 1024 * 1024;
const MAX_LEDGER_TIMESTAMP_MS = 8640000000000000 - 1;
const MAX_LEDGER_SAFE_NONNEG_INT = Number.MAX_SAFE_INTEGER;
const MAX_LEDGER_STEP_INDEX = 2147483647;
const LEDGER_TIMESTAMP_FIELDS = ['timestamp', 'timestampMs', 'tsMs', 'recordedAtMs'];
const LEDGER_NONNEG_INT_FIELDS = [
  'inputTokens', 'input_tokens', 'outputTokens', 'output_tokens',
  'cacheTokens', 'cacheReadTokens', 'cache_read_tokens',
  'cacheCreationInputTokens', 'cache_creation_input_tokens', 'cache_creation_tokens',
  'cacheWriteTokens', 'cacheWriteInputTokens', 'cacheCreationTokens',
  'thinkingTokens', 'thinking_output_tokens', 'totalTokens'
];

function isNonEmptyPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return false;
  return Object.keys(value).length > 0;
}

function clampLedgerTimestampMs(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 0;
  const asMs = n < 1e11 ? n * 1000 : n;
  if (!Number.isFinite(asMs) || asMs <= 0) return 0;
  if (asMs > MAX_LEDGER_TIMESTAMP_MS) return MAX_LEDGER_TIMESTAMP_MS;
  return Math.trunc(asMs);
}

function clampLedgerNonNegSafeInt(raw, maxVal = MAX_LEDGER_SAFE_NONNEG_INT) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 0;
  if (n > maxVal) return maxVal;
  return Math.trunc(n);
}

function sanitizeStreamedLedgerCallEntry(entry) {
  if (!isNonEmptyPlainObject(entry)) return null;
  for (const field of LEDGER_TIMESTAMP_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(entry, field)) continue;
    const val = entry[field];
    if (typeof val === 'number') {
      if (!Number.isFinite(val) || val < 0) {
        entry[field] = 0;
      } else if (val > MAX_LEDGER_TIMESTAMP_MS) {
        entry[field] = MAX_LEDGER_TIMESTAMP_MS;
      } else if (!Number.isInteger(val)) {
        entry[field] = Math.trunc(val);
      }
    }
  }
  if (Object.prototype.hasOwnProperty.call(entry, 'stepIndex') && typeof entry.stepIndex === 'number') {
    if (!Number.isFinite(entry.stepIndex) || entry.stepIndex < 0) {
      entry.stepIndex = 0;
    } else if (entry.stepIndex > MAX_LEDGER_STEP_INDEX) {
      entry.stepIndex = MAX_LEDGER_STEP_INDEX;
    } else if (!Number.isInteger(entry.stepIndex)) {
      entry.stepIndex = Math.trunc(entry.stepIndex);
    }
  }
  for (const field of LEDGER_NONNEG_INT_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(entry, field)) continue;
    const val = entry[field];
    if (typeof val === 'number') {
      if (!Number.isFinite(val) || val < 0) {
        entry[field] = 0;
      } else if (val > MAX_LEDGER_SAFE_NONNEG_INT) {
        entry[field] = MAX_LEDGER_SAFE_NONNEG_INT;
      } else if (!Number.isInteger(val)) {
        entry[field] = Math.trunc(val);
      }
    }
  }
  return entry;
}

function streamLedgerCallsSync(targetPath, onCall, options = {}) {
  const fsImpl = options.fs || fs;
  const resolved = path.resolve(targetPath);
  const fd = fsImpl.openSync(resolved, 'r');
  const readChunkBuf = Buffer.allocUnsafe(LARGE_JSON_STREAM_CHUNK_BYTES);
  let buf = Buffer.alloc(0);
  let bufFileStart = 0;
  let pos = 0;
  let eof = false;

  const compactBuf = (force = false) => {
    if (pos > 0 && (force || pos >= 262144 || pos >= buf.length)) {
      buf = pos >= buf.length ? Buffer.alloc(0) : Buffer.from(buf.subarray(pos));
      bufFileStart += pos;
      pos = 0;
    }
  };

  const refill = () => {
    if (eof) return false;
    compactBuf(false);
    const bytesRead = fsImpl.readSync(fd, readChunkBuf, 0, readChunkBuf.length, null);
    if (bytesRead <= 0) {
      eof = true;
      return pos < buf.length;
    }
    const nextChunk = Buffer.from(readChunkBuf.subarray(0, bytesRead));
    buf = buf.length === 0 ? nextChunk : Buffer.concat([buf, nextChunk]);
    return true;
  };

  const ensure = (minBytes = 1) => {
    while (buf.length - pos < minBytes && !eof) {
      if (!refill()) break;
    }
    return buf.length - pos >= minBytes;
  };

  const skipBomIfPresent = () => {
    if (bufFileStart === 0 && pos === 0 && ensure(3)) {
      if (buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF) {
        pos = 3;
      }
    }
  };

  const skipWs = () => {
    skipBomIfPresent();
    while (true) {
      while (pos < buf.length) {
        const c = buf[pos];
        if (c === 32 || c === 10 || c === 13 || c === 9) {
          pos++;
        } else {
          return;
        }
      }
      if (!refill()) return;
    }
  };

  const peekByte = () => {
    skipWs();
    if (!ensure(1)) return -1;
    return buf[pos];
  };

  const expectByte = (expectedCode) => {
    skipWs();
    if (!ensure(1) || buf[pos] !== expectedCode) {
      const got = pos < buf.length ? String.fromCharCode(buf[pos]) : 'EOF';
      throw new SyntaxError(`Unexpected token in streaming JSON (expected '${String.fromCharCode(expectedCode)}', got '${got}')`);
    }
    pos++;
  };

  const readJsonStringLiteral = () => {
    skipWs();
    if (!ensure(1) || buf[pos] !== 34) {
      const got = pos < buf.length ? String.fromCharCode(buf[pos]) : 'EOF';
      throw new SyntaxError(`Expected JSON string opening quote, got '${got}'`);
    }
    let start = pos;
    let i = pos + 1;
    let escaped = false;
    while (true) {
      while (i < buf.length) {
        const ch = buf[i];
        if (escaped) {
          escaped = false;
        } else if (ch === 92) {
          escaped = true;
        } else if (ch === 34) {
          const rawStr = buf.subarray(start, i + 1).toString('utf8');
          pos = i + 1;
          return JSON.parse(rawStr);
        }
        i++;
      }
      if (buf.length - start > MAX_SINGLE_LEDGER_VALUE_CHARS) {
        throw new SyntaxError('JSON string literal exceeds streaming safety limit');
      }
      if (start > 0) {
        buf = Buffer.from(buf.subarray(start));
        bufFileStart += start;
        i -= start;
        pos = 0;
        start = 0;
      }
      const prevLen = buf.length;
      if (!refill() && buf.length === prevLen) {
        throw new SyntaxError('Unterminated JSON string in streaming ledger');
      }
    }
  };

  const readJsonValueWithRange = () => {
    skipWs();
    if (!ensure(1)) {
      throw new SyntaxError('Unexpected EOF while reading JSON value');
    }
    const first = buf[pos];
    if (first === 34) {
      let start = pos;
      const byteStart = bufFileStart + start;
      let i = pos + 1;
      let escaped = false;
      while (true) {
        while (i < buf.length) {
          const ch = buf[i];
          if (escaped) escaped = false;
          else if (ch === 92) escaped = true;
          else if (ch === 34) {
            const raw = buf.subarray(start, i + 1).toString('utf8');
            const byteEnd = bufFileStart + i + 1;
            pos = i + 1;
            return { raw, byteStart, byteEnd };
          }
          i++;
        }
        if (buf.length - start > MAX_SINGLE_LEDGER_VALUE_CHARS) {
          throw new SyntaxError('JSON string value exceeds streaming safety limit');
        }
        if (start > 0) {
          buf = Buffer.from(buf.subarray(start));
          bufFileStart += start;
          i -= start;
          pos = 0;
          start = 0;
        }
        if (!refill()) throw new SyntaxError('Unterminated JSON string value');
      }
    }
    if (first === 123 || first === 91) {
      let start = pos;
      const byteStart = bufFileStart + start;
      let i = pos + 1;
      let depth = 1;
      let inStr = false;
      let escaped = false;
      while (true) {
        while (i < buf.length) {
          const ch = buf[i];
          if (inStr) {
            if (escaped) escaped = false;
            else if (ch === 92) escaped = true;
            else if (ch === 34) inStr = false;
          } else if (ch === 34) {
            inStr = true;
          } else if (ch === 123 || ch === 91) {
            depth++;
          } else if (ch === 125 || ch === 93) {
            depth--;
            if (depth === 0) {
              const raw = buf.subarray(start, i + 1).toString('utf8');
              const byteEnd = bufFileStart + i + 1;
              pos = i + 1;
              return { raw, byteStart, byteEnd };
            }
          }
          i++;
        }
        if (buf.length - start > MAX_SINGLE_LEDGER_VALUE_CHARS) {
          throw new SyntaxError('JSON object/array entry exceeds streaming safety limit');
        }
        if (start > 0) {
          buf = Buffer.from(buf.subarray(start));
          bufFileStart += start;
          i -= start;
          pos = 0;
          start = 0;
        }
        if (!refill()) throw new SyntaxError('Unterminated JSON object/array in streaming ledger');
      }
    }
    let start = pos;
    const byteStart = bufFileStart + start;
    let i = pos;
    while (true) {
      while (i < buf.length) {
        const c = buf[i];
        if (c === 44 || c === 125 || c === 93 || c === 32 || c === 10 || c === 13 || c === 9) {
          const raw = buf.subarray(start, i).toString('utf8');
          const byteEnd = bufFileStart + i;
          pos = i;
          return { raw, byteStart, byteEnd };
        }
        i++;
      }
      if (buf.length - start > 1024) {
        throw new SyntaxError('Invalid JSON primitive literal in streaming ledger');
      }
      if (start > 0) {
        buf = Buffer.from(buf.subarray(start));
        bufFileStart += start;
        i -= start;
        pos = 0;
        start = 0;
      }
      if (!refill()) {
        const raw = buf.subarray(start).toString('utf8');
        const byteEnd = bufFileStart + buf.length;
        pos = buf.length;
        return { raw, byteStart, byteEnd };
      }
    }
  };

  try {
    const meta = { totalCalls: 0, skippedCorruptCalls: 0, hasCalls: false };
    expectByte(123);
    let firstTop = true;
    while (true) {
      const ch = peekByte();
      if (ch === 125) {
        pos++;
        break;
      }
      if (!firstTop) {
        expectByte(44);
      }
      firstTop = false;
      const topKey = readJsonStringLiteral();
      expectByte(58);
      if (topKey === 'calls' && peekByte() === 123) {
        meta.hasCalls = true;
        expectByte(123);
        let firstCall = true;
        while (true) {
          const cCh = peekByte();
          if (cCh === 125) {
            pos++;
            break;
          }
          if (!firstCall) {
            expectByte(44);
          }
          firstCall = false;
          const callKey = readJsonStringLiteral();
          expectByte(58);
          const { raw, byteStart, byteEnd } = readJsonValueWithRange();
          let parsedEntry = null;
          try {
            parsedEntry = JSON.parse(raw);
          } catch {
            meta.skippedCorruptCalls += 1;
            compactBuf(false);
            continue;
          }
          const sanitizedEntry = sanitizeStreamedLedgerCallEntry(parsedEntry);
          if (!sanitizedEntry) {
            meta.skippedCorruptCalls += 1;
            compactBuf(false);
            continue;
          }
          meta.totalCalls += 1;
          if (typeof onCall === 'function') {
            onCall(callKey, sanitizedEntry, byteStart, byteEnd);
          }
          compactBuf(false);
        }
      } else {
        const { raw } = readJsonValueWithRange();
        const parsedTop = JSON.parse(raw);
        if (topKey !== '__proto__' && topKey !== 'constructor' && topKey !== 'prototype') {
          meta[topKey] = parsedTop;
        }
      }
      compactBuf(false);
    }
    skipWs();
    if (ensure(1)) {
      throw new SyntaxError(`Unexpected trailing character '${String.fromCharCode(buf[pos])}' after root JSON object`);
    }
    meta.fileSize = bufFileStart + buf.length;
    return meta;
  } finally {
    try { fsImpl.closeSync(fd); } catch { }
  }
}

function readLedgerCallSlicesSync(targetPath, byteRanges = [], options = {}) {
  if (!Array.isArray(byteRanges) || byteRanges.length === 0) return [];
  const fsImpl = options.fs || fs;
  const resolved = path.resolve(targetPath);
  const validRanges = [];
  for (const r of byteRanges) {
    if (!Array.isArray(r) || r.length < 2) continue;
    const s = Number(r[0]);
    const e = Number(r[1]);
    if (Number.isInteger(s) && Number.isInteger(e) && s >= 0 && e > s && (e - s) <= MAX_SINGLE_LEDGER_VALUE_CHARS) {
      validRanges.push([s, e]);
    }
  }
  if (validRanges.length === 0) return [];
  validRanges.sort((a, b) => a[0] - b[0]);

  const mergeGap = Number.isInteger(options.mergeGapBytes) ? Math.max(0, options.mergeGapBytes) : 32768;
  const maxBatchBytes = Number.isInteger(options.maxBatchBytes) ? Math.max(65536, options.maxBatchBytes) : 512 * 1024;
  const batches = [];
  for (const range of validRanges) {
    const prev = batches[batches.length - 1];
    if (prev && (range[0] - prev.end) <= mergeGap && (range[1] - prev.start) <= maxBatchBytes) {
      prev.end = Math.max(prev.end, range[1]);
      prev.ranges.push(range);
    } else {
      batches.push({ start: range[0], end: range[1], ranges: [range] });
    }
  }

  const out = [];
  const fd = fsImpl.openSync(resolved, 'r');
  try {
    for (const batch of batches) {
      const len = batch.end - batch.start;
      const chunk = Buffer.allocUnsafe(len);
      let filled = 0;
      while (filled < len) {
        const n = fsImpl.readSync(fd, chunk, filled, len - filled, batch.start + filled);
        if (n <= 0) break;
        filled += n;
      }
      if (filled <= 0) continue;
      for (const [s, e] of batch.ranges) {
        const relStart = s - batch.start;
        const relEnd = e - batch.start;
        if (relStart < 0 || relEnd > filled) continue;
        try {
          const parsed = JSON.parse(chunk.subarray(relStart, relEnd).toString('utf8'));
          const sanitized = sanitizeStreamedLedgerCallEntry(parsed);
          if (sanitized) out.push(sanitized);
        } catch { }
      }
    }
  } finally {
    try { fsImpl.closeSync(fd); } catch { }
  }
  return out;
}

function computeFileHeadTailFingerprintSync(targetPath, options = {}) {
  const fsImpl = options.fs || fs;
  const resolved = path.resolve(targetPath);
  const st = fsImpl.statSync(resolved);
  if (!st || !st.isFile()) return null;
  const sampleBytes = 32768;
  const fd = fsImpl.openSync(resolved, 'r');
  try {
    const headLen = Math.min(st.size, sampleBytes);
    const headBuf = Buffer.allocUnsafe(headLen);
    let headRead = 0;
    while (headRead < headLen) {
      const n = fsImpl.readSync(fd, headBuf, headRead, headLen - headRead, headRead);
      if (n <= 0) break;
      headRead += n;
    }
    const headHash = crypto.createHash('sha256').update(headBuf.subarray(0, headRead)).digest('hex').slice(0, 16);
    let tailHash = headHash;
    if (st.size > sampleBytes) {
      const tailLen = Math.min(st.size, sampleBytes);
      const tailPos = Math.max(0, st.size - tailLen);
      const tailBuf = Buffer.allocUnsafe(tailLen);
      let tailRead = 0;
      while (tailRead < tailLen) {
        const n = fsImpl.readSync(fd, tailBuf, tailRead, tailLen - tailRead, tailPos + tailRead);
        if (n <= 0) break;
        tailRead += n;
      }
      tailHash = crypto.createHash('sha256').update(tailBuf.subarray(0, tailRead)).digest('hex').slice(0, 16);
    }
    return {
      size: st.size,
      mtimeMs: Math.trunc(st.mtimeMs),
      headHash,
      tailHash
    };
  } finally {
    try { fsImpl.closeSync(fd); } catch { }
  }
}

function cleanupStaleLedgerTempFiles(targetDir, options = {}) {
  const fsImpl = options.fs || fs;
  const rawMinAge = parseStorageFiniteNum(options.minAgeMs);
  const minAgeMs = (rawMinAge !== null && rawMinAge >= 0) ? rawMinAge : 60000;
  const rawNow = parseStorageFiniteNum(options.nowMs);
  const nowMs = (rawNow !== null && rawNow > 0) ? rawNow : Date.now();
  const rawEpermMaxAge = parseStorageFiniteNum(
    options.epermMaxAgeMs !== undefined ? options.epermMaxAgeMs : options.hardMaxAgeMs
  );
  const epermMaxAgeMs = (rawEpermMaxAge !== null && rawEpermMaxAge >= 0)
    ? rawEpermMaxAge
    : DEFAULT_STALE_TMP_EPERM_HARD_MAX_AGE_MS;
  const result = { ok: true, skippedReason: null, removed: [], kept: [], totalFreedBytes: 0 };
  if (!targetDir || typeof targetDir !== 'string') {
    return { ...result, ok: false, skippedReason: 'invalid_dir' };
  }
  const dir = path.resolve(targetDir);
  const resolvedLedger = path.resolve(dir, 'pricing_ledger_v1.json');
  const lockCandidates = [
    `${resolvedLedger}.lock`,
    path.join(dir, `.${path.basename(resolvedLedger)}.lock`)
  ];
  let ledgerSt = null;
  try {
    if (!fsImpl.existsSync(resolvedLedger)) {
      return { ...result, skippedReason: 'ledger_missing' };
    }
    ledgerSt = fsImpl.statSync(resolvedLedger);
    if (!ledgerSt.isFile() || ledgerSt.size <= 0) {
      return { ...result, skippedReason: 'ledger_invalid' };
    }
  } catch {
    return { ...result, skippedReason: 'ledger_stat_failed' };
  }

  for (const lockPath of lockCandidates) {
    try {
      if (fsImpl.existsSync(lockPath)) {
        const lockSt = fsImpl.statSync(lockPath);
        const lockAge = nowMs - (lockSt.mtimeMs || 0);
        let lockActive = lockAge < 60000;
        try {
          const meta = parseLockFileMetadata(fsImpl.readFileSync(lockPath, 'utf8'));
          if (meta && Number.isInteger(meta.pid) && meta.pid > 0) {
            const lockPidState = resolveTempPidState(meta.pid, options);
            if (lockPidState === 'alive') {
              lockActive = true;
            } else if (lockPidState === 'eperm') {
              lockActive = lockAge < 60000;
            } else {
              lockActive = lockAge < 15000;
            }
          }
        } catch { }
        if (lockActive) {
          return { ...result, skippedReason: 'lock_active' };
        }
      }
    } catch { }
  }

  const tmpPattern = /^\.pricing_ledger_v1\.json\.(\d+)\.\d+\.[0-9a-f]+\.tmp$/i;
  let names = [];
  try {
    names = fsImpl.readdirSync(dir);
  } catch {
    return { ...result, ok: false, skippedReason: 'readdir_failed' };
  }

  for (const name of names) {
    const m = tmpPattern.exec(name);
    if (!m) continue;
    const fullPath = path.join(dir, name);
    try {
      const lst = typeof fsImpl.lstatSync === 'function' ? fsImpl.lstatSync(fullPath) : fsImpl.statSync(fullPath);
      if (!lst.isFile() || (typeof lst.isSymbolicLink === 'function' && lst.isSymbolicLink())) {
        result.kept.push({ name, reason: 'not_regular_file' });
        continue;
      }
      if (!(lst.mtimeMs < ledgerSt.mtimeMs)) {
        result.kept.push({ name, reason: 'not_older_than_ledger', size: lst.size });
        continue;
      }
      const ageMs = nowMs - (lst.mtimeMs || 0);
      if (ageMs < minAgeMs) {
        result.kept.push({ name, reason: 'too_recent', size: lst.size });
        continue;
      }
      const tmpPid = Number(m[1]);
      if (Number.isInteger(tmpPid) && tmpPid === process.pid) {
        result.kept.push({ name, reason: 'current_process_pid', size: lst.size });
        continue;
      }
      const pidState = resolveTempPidState(tmpPid, options);
      if (pidState === 'alive') {
        result.kept.push({ name, reason: 'process_alive', pid: tmpPid, size: lst.size });
        continue;
      }
      if (pidState === 'eperm' && ageMs < epermMaxAgeMs) {
        result.kept.push({ name, reason: 'process_eperm_within_cap', pid: tmpPid, size: lst.size });
        continue;
      }
      fsImpl.unlinkSync(fullPath);
      result.removed.push({
        name,
        path: fullPath,
        size: lst.size,
        mtimeMs: Math.trunc(lst.mtimeMs),
        ...(pidState === 'eperm' ? { reason: 'eperm_hard_age_cap' } : {})
      });
      result.totalFreedBytes += lst.size;
    } catch (err) {
      result.kept.push({ name, reason: err?.code || 'unlink_failed' });
    }
  }
  return result;
}

function probeProcessAliveState(pid, killFn = process.kill) {
  const num = Number(pid);
  if (!Number.isInteger(num) || num <= 0) return 'dead';
  if (num === process.pid) return 'alive';
  try {
    killFn(num, 0);
    return 'alive';
  } catch (err) {
    if (err && err.code === 'ESRCH') return 'dead';
    if (err && err.code === 'EPERM') return 'eperm';
    return 'alive';
  }
}

function resolveTempPidState(pid, options = {}) {
  if (typeof options.isProcessAlive === 'function') {
    try {
      const status = options.isProcessAlive(pid);
      if (status === 'eperm' || status === 'alive' || status === 'dead') return status;
      return status ? 'alive' : 'dead';
    } catch (err) {
      if (err && err.code === 'EPERM') return 'eperm';
      if (err && err.code === 'ESRCH') return 'dead';
      return 'alive';
    }
  }
  const killFn = typeof options.processKill === 'function' ? options.processKill : process.kill;
  return probeProcessAliveState(pid, killFn);
}

function isProcessAliveSafe(pid) {
  return probeProcessAliveState(pid) !== 'dead';
}

function cleanupStalePluginDataTempFiles(agDir, options = {}) {
  const fsImpl = options.fs || fs;
  const rawMinAge = parseStorageFiniteNum(options.minAgeMs);
  const minAgeMs = (rawMinAge !== null && rawMinAge >= 0) ? rawMinAge : 60000;
  const rawEpermMaxAge = parseStorageFiniteNum(
    options.epermMaxAgeMs !== undefined ? options.epermMaxAgeMs : options.hardMaxAgeMs
  );
  const epermMaxAgeMs = (rawEpermMaxAge !== null && rawEpermMaxAge >= 0)
    ? rawEpermMaxAge
    : DEFAULT_STALE_TMP_EPERM_HARD_MAX_AGE_MS;
  const nowMs = Number.isFinite(options.nowMs) ? options.nowMs : Date.now();
  const result = { ok: true, agDir: agDir ? path.resolve(agDir) : '', removed: [], kept: [], totalFreedBytes: 0 };
  if (!agDir || typeof agDir !== 'string') {
    return { ...result, ok: false, skippedReason: 'invalid_dir' };
  }

  const resolvedAgDir = path.resolve(agDir);
  result.agDir = resolvedAgDir;
  const rootTmpPattern = /^\.?(?:pricing_ledger_v1|transcript_scan_cache_v1|token_history_snapshot_cache_v1|db_speed_meta_cache_v1|token_usage_archive_v\d+|custom_plan_v1|session_status_v1)\.json\.(\d+)(?:\.[0-9a-f.]+)?\.tmp$/i;
  const partTmpPattern = /^\.?(?:acct_[0-9a-f]{16}|unattributed)\.json\.(\d+)(?:\.[0-9a-f.]+)?\.tmp$/i;

  const scanTargets = [
    { dir: resolvedAgDir, pattern: rootTmpPattern, scope: 'root' },
    { dir: path.join(resolvedAgDir, 'account_ledgers'), pattern: partTmpPattern, scope: 'account_ledgers' }
  ];

  for (const target of scanTargets) {
    let names = [];
    try {
      if (!fsImpl.existsSync(target.dir)) continue;
      names = fsImpl.readdirSync(target.dir);
    } catch {
      continue;
    }
    for (const name of names) {
      const m = target.pattern.exec(name);
      if (!m) continue;
      const fullPath = path.join(target.dir, name);
      try {
        const lst = typeof fsImpl.lstatSync === 'function' ? fsImpl.lstatSync(fullPath) : fsImpl.statSync(fullPath);
        if (!lst.isFile() || (typeof lst.isSymbolicLink === 'function' && lst.isSymbolicLink())) {
          result.kept.push({ scope: target.scope, name, reason: 'not_regular_file' });
          continue;
        }
        const ageMs = nowMs - (lst.mtimeMs || 0);
        if (ageMs < minAgeMs) {
          result.kept.push({ scope: target.scope, name, reason: 'too_recent', size: lst.size });
          continue;
        }
        const tmpPid = Number(m[1]);
        const pidState = resolveTempPidState(tmpPid, options);
        if (pidState === 'alive') {
          result.kept.push({ scope: target.scope, name, reason: 'process_alive', pid: tmpPid, size: lst.size });
          continue;
        }
        if (pidState === 'eperm' && ageMs < epermMaxAgeMs) {
          result.kept.push({ scope: target.scope, name, reason: 'process_eperm_within_cap', pid: tmpPid, size: lst.size });
          continue;
        }
        fsImpl.unlinkSync(fullPath);
        result.removed.push({
          scope: target.scope,
          name,
          path: fullPath,
          pid: tmpPid,
          size: lst.size,
          mtimeMs: Math.trunc(lst.mtimeMs || 0),
          ...(pidState === 'eperm' ? { reason: 'eperm_hard_age_cap' } : {})
        });
        result.totalFreedBytes += lst.size;
      } catch (err) {
        result.kept.push({ scope: target.scope, name, reason: err?.code || 'unlink_failed' });
      }
    }
  }
  return result;
}

function pruneStaleJsonTempFilesSync(dirPath, options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const fsImpl = opts.fs || fs;
  const rawMaxAge = parseStorageFiniteNum(opts.maxAgeMs);
  const maxAgeMs = (rawMaxAge !== null && rawMaxAge >= 0) ? rawMaxAge : DEFAULT_STALE_JSON_TMP_MAX_AGE_MS;
  const rawForceAge = parseStorageFiniteNum(opts.forceAgeMs);
  const forceAgeMs = (rawForceAge !== null && rawForceAge >= 0) ? rawForceAge : DEFAULT_STALE_JSON_TMP_FORCE_AGE_MS;
  const rawNow = parseStorageFiniteNum(opts.nowMs);
  const nowMs = (rawNow !== null && rawNow > 0) ? rawNow : Date.now();
  const isAliveFn = typeof opts.isProcessAlive === 'function' ? opts.isProcessAlive : isProcessAliveSafe;

  const summary = { scanned: 0, removed: 0, skipped: 0 };
  if (!dirPath || typeof dirPath !== 'string') {
    return summary;
  }

  const resolvedDir = path.resolve(dirPath);
  let names;
  try {
    names = fsImpl.readdirSync(resolvedDir);
  } catch {
    return summary;
  }
  if (!Array.isArray(names) || names.length === 0) {
    return summary;
  }

  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    if (typeof name !== 'string') continue;
    const match = SAFE_WRITE_JSON_TMP_PATTERN.exec(name);
    if (!match) continue;

    const baseName = match[1];
    const tmpPid = Number(match[2]);
    const tmpTs = Number(match[3]);
    if (
      !baseName
      || baseName === '.'
      || baseName === '..'
      || !baseName.trim()
      || !Number.isInteger(tmpPid)
      || tmpPid <= 0
      || !Number.isFinite(tmpTs)
      || tmpTs <= 0
    ) {
      continue;
    }

    summary.scanned += 1;
    const fullPath = path.join(resolvedDir, name);
    try {
      const lst = typeof fsImpl.lstatSync === 'function'
        ? fsImpl.lstatSync(fullPath)
        : fsImpl.statSync(fullPath);
      if (
        !lst
        || typeof lst.isFile !== 'function'
        || !lst.isFile()
        || (typeof lst.isSymbolicLink === 'function' && lst.isSymbolicLink())
      ) {
        summary.skipped += 1;
        continue;
      }

      const ageMs = nowMs - (Number(lst.mtimeMs) || 0);
      if (!Number.isFinite(ageMs) || ageMs < maxAgeMs) {
        summary.skipped += 1;
        continue;
      }

      const forceExpired = ageMs >= forceAgeMs;
      if (!forceExpired && isAliveFn(tmpPid)) {
        summary.skipped += 1;
        continue;
      }

      fsImpl.unlinkSync(fullPath);
      summary.removed += 1;
    } catch {
      summary.skipped += 1;
    }
  }

  return summary;
}

function readLedgerJsonStreamingSync(targetPath, options = {}) {
  const plainCalls = {};
  const meta = streamLedgerCallsSync(targetPath, (callKey, parsedEntry) => {
    if (callKey !== '__proto__' && callKey !== 'constructor' && callKey !== 'prototype') {
      plainCalls[callKey] = parsedEntry;
    }
  }, options);
  const result = {};
  for (const [k, v] of Object.entries(meta)) {
    if (k === 'totalCalls' || k === 'skippedCorruptCalls' || k === 'hasCalls' || k === 'fileSize') continue;
    result[k] = v;
  }
  if (meta.hasCalls) {
    result.calls = plainCalls;
  }
  return result;
}

function writeMapJsonStreamingSync(targetPath, headerFields = {}, mapKey = 'calls', mapObj = {}, options = {}) {
  const fsImpl = options.fs || fs;
  if (!targetPath || typeof targetPath !== 'string') {
    return { ok: false, phase: 'argument', error: '目标文件路径无效', path: targetPath };
  }
  const resolved = path.resolve(targetPath);
  const dir = path.dirname(resolved);
  try {
    fsImpl.mkdirSync(dir, { recursive: true });
  } catch (err) {
    return { ok: false, phase: 'mkdir', ...(err?.code ? { code: err.code } : {}), error: err?.message || '创建父目录失败', path: resolved };
  }
  try {
    if (fsImpl.existsSync(resolved)) {
      const st = fsImpl.statSync(resolved);
      if (st.isDirectory()) {
        return { ok: false, phase: 'validate_target', code: 'EISDIR', error: '目标路径是一个目录，无法写入文件', path: resolved };
      }
    }
  } catch (err) {
    return { ok: false, phase: 'stat', ...(err?.code ? { code: err.code } : {}), error: err?.message || '检查目标路径失败', path: resolved };
  }

  const baseName = path.basename(resolved);
  const rand = crypto.randomBytes(4).toString('hex');
  const tmpPath = path.join(dir, `.${baseName}.${process.pid}.${Date.now()}.${rand}.tmp`);

  let fd = null;
  let bytesWritten = 0;
  const writeChunk = (str) => {
    const b = Buffer.from(str, 'utf8');
    fsImpl.writeSync(fd, b, 0, b.length);
    bytesWritten += b.length;
  };

  try {
    fd = fsImpl.openSync(tmpPath, 'w');
    const headParts = [];
    for (const k of Object.keys(headerFields || {})) {
      const v = headerFields[k];
      if (v === undefined) continue;
      headParts.push(`${JSON.stringify(k)}:${JSON.stringify(v)}`);
    }
    const prefix = headParts.length
      ? `{${headParts.join(',')},${JSON.stringify(mapKey)}:{\n`
      : `{${JSON.stringify(mapKey)}:{\n`;
    writeChunk(prefix);

    const BATCH_SIZE = 256;
    const batch = [];
    let firstEntry = true;
    const srcMap = mapObj && typeof mapObj === 'object' ? mapObj : {};
    for (const k in srcMap) {
      if (!Object.prototype.hasOwnProperty.call(srcMap, k)) continue;
      const val = srcMap[k];
      if (val === undefined) continue;
      const serializedVal = JSON.stringify(val);
      if (serializedVal === undefined) continue;
      batch.push(`${firstEntry ? '' : ',\n'}${JSON.stringify(k)}:${serializedVal}`);
      firstEntry = false;
      if (batch.length >= BATCH_SIZE) {
        writeChunk(batch.join(''));
        batch.length = 0;
      }
    }
    if (batch.length) {
      writeChunk(batch.join(''));
      batch.length = 0;
    }
    writeChunk('\n}}\n');
    const tmpStat = fsImpl.fstatSync(fd);
    fsImpl.closeSync(fd);
    fd = null;
    if (tmpStat.size !== bytesWritten) {
      throw new Error(`临时文件字节数不匹配 (expected=${bytesWritten}, actual=${tmpStat.size})`);
    }
  } catch (err) {
    if (fd !== null) {
      try { fsImpl.closeSync(fd); } catch { }
      fd = null;
    }
    unlinkTempWithDeferredRetry(fsImpl, tmpPath);
    return { ok: false, phase: 'write_temp', ...(err?.code ? { code: err.code } : {}), error: err?.message || '流式写入临时文件失败', path: resolved };
  }

  try {
    const vfd = fsImpl.openSync(tmpPath, 'r');
    try {
      const st = fsImpl.fstatSync(vfd);
      if (st.size !== bytesWritten || st.size < 6) {
        throw new Error('临时文件大小校验失败');
      }
      const headLen = Math.min(256, st.size);
      const headBuf = Buffer.allocUnsafe(headLen);
      fsImpl.readSync(vfd, headBuf, 0, headLen, 0);
      const headStr = headBuf.toString('utf8');
      if (!headStr.startsWith('{') || !headStr.includes(JSON.stringify(mapKey))) {
        throw new Error('临时文件头部结构校验失败');
      }
      const tailLen = Math.min(16, st.size);
      const tailBuf = Buffer.allocUnsafe(tailLen);
      fsImpl.readSync(vfd, tailBuf, 0, tailLen, st.size - tailLen);
      if (!tailBuf.toString('utf8').trimEnd().endsWith('}}')) {
        throw new Error('临时文件尾部结构校验失败');
      }
    } finally {
      try { fsImpl.closeSync(vfd); } catch { }
    }
  } catch (err) {
    unlinkTempWithDeferredRetry(fsImpl, tmpPath);
    return { ok: false, phase: 'pre_verify', ...(err?.code ? { code: err.code } : {}), error: err?.message || '流式临时文件校验失败', path: resolved };
  }

  try {
    renameFileWithTransientRetrySync(fsImpl, tmpPath, resolved, options);
  } catch (renameErr) {
    unlinkTempWithDeferredRetry(fsImpl, tmpPath);
    return { ok: false, phase: 'rename', ...(renameErr?.code ? { code: renameErr.code } : {}), error: renameErr?.message || '重命名替换目标文件失败', path: resolved };
  }

  try {
    const finalStat = fsImpl.statSync(resolved);
    if (!finalStat.isFile() || finalStat.size !== bytesWritten) {
      throw new Error(`替换后文件大小不匹配 (expected=${bytesWritten}, actual=${finalStat.size})`);
    }
  } catch (postErr) {
    return { ok: false, phase: 'post_verify', ...(postErr?.code ? { code: postErr.code } : {}), error: postErr?.message || '替换后校验失败', path: resolved };
  }

  return { ok: true, path: resolved, bytesWritten };
}

const PERSONAL_RULE_HEADER = '---\ntrigger: always_on\ndescription: Personal reply preferences from Antigravity settings\n---\n';

function personalInstructions(request, home = require('os').homedir()) {
  const file = path.join(home, '.gemini', 'config', 'rules', 'context-viewer-reply-preferences.md');
  function read() {
    try {
      const stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.size > 24000) throw new Error('conflict');
      const raw = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
      if (!raw.startsWith(PERSONAL_RULE_HEADER)) throw new Error('conflict');
      return { text: raw.slice(PERSONAL_RULE_HEADER.length), exists: true };
    } catch (error) {
      if (error.code === 'ENOENT') return { text: '', exists: false };
      throw error;
    }
  }
  try {
    if (request?.action === 'read') return { ok: true, text: read().text };
    if (request?.action !== 'save' || typeof request.text !== 'string' || typeof request.previous !== 'string') {
      return { ok: false, code: 'invalid' };
    }
    const text = request.text.trim() ? request.text.replace(/\r\n/g, '\n') : '';
    const raw = PERSONAL_RULE_HEADER + text;
    if (Buffer.byteLength(raw, 'utf8') > 24000) return { ok: false, code: 'size' };
    return withFileLockSync(file, () => {
      const current = read();
      if (current.text !== request.previous) {
        if (current.text === text) return { ok: true, text };
        return { ok: false, code: 'conflict' };
      }
      if (!text && current.exists) fs.unlinkSync(file);
      if (text && text !== current.text) {
        const temp = file + '.' + crypto.randomUUID() + '.tmp';
        try {
          fs.writeFileSync(temp, raw, { flag: 'wx', mode: 0o600 });
          renameFileWithTransientRetrySync(fs, temp, file);
        } finally {
          fs.rmSync(temp, { force: true });
        }
      }
      return { ok: true, text };
    });
  } catch (error) {
    return { ok: false, code: error.message === 'conflict' ? 'conflict' : 'io' };
  }
}

async function getConnectorNames(home = require('os').homedir()) {
  const file = path.join(home, '.gemini', 'config', 'mcp_config.json');
  try {
    const raw = await fs.promises.readFile(file, 'utf8');
    const trimmed = raw.replace(/^\uFEFF/, '').trim();
    if (!trimmed) return { ok: true, connectors: [] };
    const data = JSON.parse(trimmed);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false };
    const servers = data.mcpServers !== undefined ? data.mcpServers : {};
    if (servers === null || typeof servers !== 'object' || Array.isArray(servers)) return { ok: false };
    return { ok: true, connectors: Object.keys(servers) };
  } catch (error) {
    return error.code === 'ENOENT' ? { ok: true, connectors: [] } : { ok: false };
  }
}

const PROJECT_MEMORY_HEADER = '---\ntrigger: always_on\ndescription: AGY project memory\n---\n<!-- agy-project-memory:v1 ';
const AGENT_NOTE_MAX_BYTES = 32 * 1024;
const AGENT_NOTE_PREFIX = 'agent-file/';
const AGENT_MEMORY_GUIDE = [
  'Project auto memory is enabled. Use file tools to read relevant Markdown notes in the project memory directory when starting work.',
  'As you work, save durable corrections, verified project facts, team preferences and the reasons behind decisions there, without waiting to be asked. Skip temporary tasks, credentials and information already saved.',
  'Write in the conversation language. Use one YYYY-MM-DD-topic.md per learning, with a descriptive heading, what was learned, why it matters and when to apply it. Update an existing topic when appropriate.',
  'Before accessing notes, confirm the active agy-project-memory.md rule still exists in this project. If it is gone, stop reading and writing memory. Respect a request to pause or forget. Never edit project instructions or this managed rule to store a note.'
].join('\n');

function isAgentNoteName(name) {
  return typeof name === 'string'
    && name.length > 0
    && name.length <= 180
    && !name.startsWith('.')
    && !name.includes('..')
    && !name.includes('/')
    && !name.includes('\\')
    && path.basename(name) === name
    && /^[\p{L}\p{N} _.-]+\.md$/iu.test(name);
}

function readAgentMemoryNote(folder, name) {
  if (!isAgentNoteName(name)) return null;
  const resolvedFolder = path.resolve(folder);
  const file = path.resolve(resolvedFolder, name);
  if (!file.startsWith(resolvedFolder + path.sep)) return null;
  const entry = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!entry?.isFile() || entry.isSymbolicLink() || entry.nlink !== 1 || entry.size > AGENT_NOTE_MAX_BYTES) return null;
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
  try {
    const stat = fs.fstatSync(fd);
    if (stat.dev !== entry.dev || stat.ino !== entry.ino || !stat.isFile() || stat.nlink !== 1 || stat.size > AGENT_NOTE_MAX_BYTES) return null;
    const text = fs.readFileSync(fd, 'utf8');
    const title = text.match(/^#\s+(.+?)\s*$/m)?.[1] || name.slice(0, -3);
    const day = /^(\d{4}-\d{2}-\d{2})(?:[-_ ]|$)/.exec(name.slice(0, -3))?.[1];
    return { id: AGENT_NOTE_PREFIX + name, source: 'agent', title, text, path: file, day, at: stat.birthtimeMs || stat.mtimeMs, updatedAt: stat.mtimeMs };
  } finally { fs.closeSync(fd); }
}
const PROJECT_MEMORY_SENSITIVE_PATTERN = /(?:api.?key|password|secret|bearer\s|token\s*[:=]|private_key\s*[:=]|authorization\s*[:=]\s*(?:basic|bearer)\b|-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|密码|密钥|私钥|https?:\/\/\S+\?|\b(?:sk-(?:ant-)?[a-z0-9_-]{16,}|gh[po]_[a-z0-9]{20,}|github_pat_[a-z0-9_]{20,}|AIza[0-9A-Za-z_-]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[a-z0-9-]{10,})\b)/i;

function isSensitiveProjectMemoryText(text) {
  return typeof text === 'string' && PROJECT_MEMORY_SENSITIVE_PATTERN.test(text);
}

function computeProjectMemoryNoteId(text) {
  return crypto.createHash('sha256').update(String(text).normalize('NFC')).digest('hex').slice(0, 24);
}

function projectMemoryCandidates(input) {
  const preference=/^(?:请(?:帮我)?记住|记住|以后|今后|在这个项目|这个项目(?:里|中|默认)|本项目|项目约定|我的偏好|remember\b|for this project\b|in this project\b|we (?:always|prefer|decided)\b|i prefer\b|always use\b)/i;
  const listHeader=/^(?:(?:请(?:帮我)?)?记住|(?:以下(?:是|为))?.*(?:长期约定|项目约定|长期偏好)|(?:please )?remember\b|(?:long.term|project) (?:conventions|preferences|rules)\b).*[:：]$/i;
  const temporary=/(?:不要记住|不要保存|仅限本轮|只(?:在|限)本次|仅供本次|本轮临时|do not (?:remember|save)|this (?:turn|demo) only)/i;
  const result=[];
  let inCode=false, inList=false;
  for (const raw of input.split(/\r?\n/)) {
    const line=raw.trim();
    if (/^(?:~~~|\x60\x60\x60)/.test(line)) {inCode=!inCode;inList=false;continue;}
    if (inCode || !line) continue;
    const item=/^(?:[-*+]|\d{1,3}[.)、])\s*(\S.*)$/.exec(line);
    if (!item) {
      inList=listHeader.test(line) && !temporary.test(line) && !isSensitiveProjectMemoryText(line);
      if(inList)continue;
    }
    const value=(item?item[1]:line).replace(/([。！？.!?])\s*(?:只(?:需)?回复|请(?:只|简单)回复|不要调用工具|just (?:reply|respond)|reply only).*$/iu,'$1').trim();
    if ((item && inList || preference.test(value)) && value.length>=5 && value.length<=420 && !isSensitiveProjectMemoryText(value) && !temporary.test(value))result.push(value);
  }
  return result;
}
function normalizeProjectMemoryNoteText(raw) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s*[\r\n]+\s*/g, ' ').trim();
}

function manageProjectMemory(root, request) {
  const legacyPrompt = '\n# Project memory\nUse these preferences from earlier local chats only when relevant to the current project. Current user instructions take precedence.\n\n';
  const oldPrompt = legacyPrompt.trimEnd() + '\nThis file is generated by Antigravity Context Viewer. The app saves notes from user messages. Do not edit this file or create another memory file.\n\n';
  const rulePrompt = legacyPrompt.trimEnd() + '\n' + AGENT_MEMORY_GUIDE + '\nProject memory directory (relative to this workspace): .agents/project-memory/\n\n';
  try {
    if (!root || !path.isAbsolute(root)) return { ok: false, code: 'no-project' };
    const workspace = fs.realpathSync(root);
    if (workspace === path.parse(workspace).root || /^[\\/]{2}/.test(workspace)) return { ok:false, code:'no-project' };
    const dir = path.join(workspace, '.agents');
    const rules = path.join(dir, 'rules');
    const active = path.join(rules, 'agy-project-memory.md');
    const parked = path.join(dir, 'agy-project-memory.paused');
    const agentFolder = path.join(dir, 'project-memory');
    const checked = (file, directory) => {
      const stat = fs.lstatSync(file, { throwIfNoEntry: false });
      if (stat && (stat.isSymbolicLink() || !(directory ? stat.isDirectory() : stat.isFile()) || (!directory && stat.nlink !== 1))) {
        throw Error('conflict');
      }
      return Boolean(stat);
    };
    checked(dir, true);
    checked(rules, true);
    function load() {
      const enabled = checked(active, false);
      const paused = checked(parked, false);
      if (enabled && paused) throw Error('conflict');
      const file = enabled ? active : parked;
      if (!enabled && !paused) return { enabled, data: { since: 0, notes: [], removed: [] }, tail: '' };
      if (fs.statSync(file).size > 192 * 1024) throw Error('conflict');
      const raw = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
      if (!raw.startsWith(PROJECT_MEMORY_HEADER)) throw Error('conflict');
      const end = raw.indexOf(' -->\n', PROJECT_MEMORY_HEADER.length);
      if (end < 0) throw Error('conflict');
      const data = JSON.parse(raw.slice(PROJECT_MEMORY_HEADER.length, end));
      if (!data || typeof data !== 'object' || !Array.isArray(data.notes) || !Array.isArray(data.removed)) throw Error('conflict');
      let tail = '';
      if (data.format === 2 || data.format === 3) {
        const body = raw.slice(end + ' -->\n'.length);
        const prefix = [rulePrompt, oldPrompt, legacyPrompt].find(candidate => body.startsWith(candidate));
        if (!prefix) throw Error('conflict');
        let offset = prefix.length;
        data.notes = data.notes.map(note => {
          if (!note || typeof note.id !== 'string' || !note.id || !Number.isInteger(note.size) || note.size < 1 || note.size > 600 || body.slice(offset, offset + 2) !== '- ') throw Error('conflict');
          const start = offset + 2;
          offset = start + note.size + 1;
          if (offset > body.length || body[offset - 1] !== '\n') throw Error('conflict');
          const text = body.slice(start, offset - 1);
          if (text.includes('\n')) throw Error('conflict');
          const prevIds = Array.isArray(note.prevIds) ? note.prevIds.filter(x => typeof x === 'string' && x) : [];
          return prevIds.length ? { id: note.id, at: note.at, text, prevIds } : { id: note.id, at: note.at, text };
        });
        if (offset !== body.length) {
          const remaining = body.slice(offset);
          if (request.action === 'capture') {
            const turns = Array.isArray(request.turns) ? request.turns : [];
            const allowed = new Set(turns.flatMap(t =>
              t && t.at >= data.since && typeof t.text === 'string' ? projectMemoryCandidates(t.text) : []));
            const lines = remaining.trim().split(/\r?\n/).map(line => line.trim()).filter(Boolean);
            const items = lines.filter(line => !/^#{1,6}\s/.test(line));
            if (!items.length || !items.every(line => /^[-*]\s+/.test(line) && allowed.has(line.replace(/^[-*]\s+/, '')))) throw Error('conflict');
          } else {
            tail = remaining;
          }
        }
      }
      return { enabled, data, tail };
    }
    function result(state) {
      const notes = state.enabled
        ? state.data.notes.map(note => ({ id: note.id, at: note.at, text: note.text, source: 'chat', path: active }))
        : [];
      if (state.enabled && checked(agentFolder, true)) {
        for (const name of fs.readdirSync(agentFolder)) {
          const note = readAgentMemoryNote(agentFolder, name);
          if (note) notes.push(note);
        }
      }
      return { ok: true, project: path.basename(workspace), workspacePath:workspace, enabled: state.enabled, notes };
    }
    function write(file, data, tail = '') {
      checked(dir, true);
      checked(rules, true);
      checked(file, false);
      const index = {
        format: 3,
        since: data.since,
        removed: data.removed,
        notes: data.notes.map(n => ({
          id: n.id,
          at: n.at,
          size: n.text.length,
          ...(Array.isArray(n.prevIds) && n.prevIds.length ? { prevIds: n.prevIds } : {})
        }))
      };
      const meta = JSON.stringify(index).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e');
      const unmanagedTail = typeof tail === 'string' && tail.length > 0 ? tail : '';
      const content = PROJECT_MEMORY_HEADER + meta + ' -->\n' + rulePrompt + data.notes.map(n => '- ' + n.text + '\n').join('') + unmanagedTail;
      const temp = path.join(dir, '.agy-memory-' + crypto.randomUUID() + '.tmp');
      try {
        fs.writeFileSync(temp, content, { flag: 'wx', mode: 0o600 });
        renameFileWithTransientRetrySync(fs, temp, file);
      } finally { fs.rmSync(temp, { force: true }); }
    }
    const hasActiveFile = checked(active, false);
    const hasParkedFile = checked(parked, false);
    if (!hasActiveFile && !hasParkedFile) {
      if (request.action === 'read' || (request.action === 'toggle' && request.enabled === false)) {
        return { ok: true, project: path.basename(workspace), workspacePath: workspace, enabled: false, notes: [] };
      }
      if (request.action === 'capture') return { ok: true };
      if (!(request.action === 'toggle' && request.enabled === true)) return { ok: false, code: 'invalid' };
    }
    if (request.action === 'read') {
      const state = load();
      if (!state.enabled || state.data.format === 3) return result(state);
    }
    if (request.action === 'capture' && !hasActiveFile) return { ok: true };
    return withFileLockSync(path.join(dir, 'agy-project-memory'), () => {
      const state = load();
      const { data } = state;
      if (state.enabled && data.format !== 3) {
        checked(agentFolder, true);
        fs.mkdirSync(agentFolder, { recursive:true });
        write(active, data, state.tail);
      }
      if (request.action === 'read') return result(state);
      if (request.action === 'toggle' && typeof request.enabled === 'boolean') {
        if (state.enabled !== request.enabled) {
          if (request.enabled) {
            fs.mkdirSync(rules, { recursive: true });
            checked(agentFolder, true);
            fs.mkdirSync(agentFolder, { recursive:true });
            data.since = Date.now();
            write(parked, data, state.tail);
            renameFileWithTransientRetrySync(fs, parked, active);
          } else renameFileWithTransientRetrySync(fs, active, parked);
          state.enabled = request.enabled;
        }
      } else if (request.action === 'capture') {
        if (!state.enabled) return { ok: true };
        let changed = false;
        for (const turn of request.turns) {
          if (!(turn.at >= data.since) || typeof turn.text !== 'string') continue;
          for (const rawCandidate of projectMemoryCandidates(turn.text)) {
            const text = normalizeProjectMemoryNoteText(rawCandidate);
            if (!text || text.length > 600 || isSensitiveProjectMemoryText(text)) continue;
            const id = computeProjectMemoryNoteId(text);
            if (data.removed.includes(id) || data.notes.some(n => n.id === id) || data.notes.length >= 30) continue;
            data.notes.push({ id, text, at: turn.at });
            changed = true;
          }
        }
        if (changed) write(active, data, state.tail);
        if (request.quiet) return {ok:true};
      } else if (state.enabled && request.action === 'add') {
        const text = normalizeProjectMemoryNoteText(request.text);
        if (!text || text.length > 600 || isSensitiveProjectMemoryText(text)) return { ok: false, code: 'invalid' };
        const id = computeProjectMemoryNoteId(text);
        if (!data.notes.some(n => n.id === id)) {
          if (data.notes.length >= 30) return { ok: false, code: 'invalid' };
          data.removed = data.removed.filter(removedId => removedId !== id);
          const at = Number.isFinite(Number(request.at)) && Number(request.at) > 0
            ? Math.trunc(Number(request.at))
            : Date.now();
          data.notes.push({ id, text, at });
          write(active, data, state.tail);
        }
      } else if (state.enabled && ['edit', 'delete'].includes(request.action)) {
        if (typeof request.id === 'string' && request.id.startsWith(AGENT_NOTE_PREFIX)) {
          if (!checked(agentFolder, true)) return {ok:false, code:'conflict'};
          const note = readAgentMemoryNote(agentFolder, request.id.slice(AGENT_NOTE_PREFIX.length));
          if (!note || note.text !== request.previous) return {ok:false, code:'conflict'};
          if (request.action === 'delete') fs.unlinkSync(note.path);
          else {
            if (typeof request.text !== 'string' || !request.text.trim() || Buffer.byteLength(request.text) > AGENT_NOTE_MAX_BYTES || isSensitiveProjectMemoryText(request.text)) return {ok:false, code:'invalid'};
            const temp = path.join(agentFolder, '.' + crypto.randomUUID() + '.tmp');
            try {
              fs.writeFileSync(temp, request.text, {flag:'wx', mode:0o600});
              renameFileWithTransientRetrySync(fs, temp, note.path);
            } finally { fs.rmSync(temp,{force:true}); }
          }
          return result(state);
        }
        let index = data.notes.findIndex(n => n.id === request.id);
        if (index < 0 && typeof request.id === 'string' && request.id) {
          const aliasMatches = [];
          for (let i = 0; i < data.notes.length; i++) {
            const item = data.notes[i];
            if (Array.isArray(item.prevIds) && item.prevIds.includes(request.id) && item.text === request.previous) {
              aliasMatches.push(i);
            }
          }
          if (aliasMatches.length === 1) index = aliasMatches[0];
        }
        if (index < 0 || data.notes[index].text !== request.previous) return { ok: false, code: 'conflict' };
        if (request.action === 'delete') {
          const target = data.notes[index];
          const idsToRemove = [target.id, ...(Array.isArray(target.prevIds) ? target.prevIds : [])];
          if (typeof request.id === 'string' && request.id && !idsToRemove.includes(request.id)) {
            idsToRemove.push(request.id);
          }
          const nextRemoved = data.removed.slice();
          for (const rid of idsToRemove) {
            if (rid && !nextRemoved.includes(rid)) nextRemoved.push(rid);
          }
          data.removed = nextRemoved.slice(-512);
          data.notes.splice(index, 1);
        } else {
          const normalizedText = normalizeProjectMemoryNoteText(request.text);
          if (!normalizedText || normalizedText.length > 600 || isSensitiveProjectMemoryText(normalizedText)) return { ok: false, code: 'invalid' };
          const oldNote = data.notes[index];
          const oldId = oldNote.id;
          const nextId = computeProjectMemoryNoteId(normalizedText);
          if (data.notes.some((n, i) => i !== index && n.id === nextId)) return { ok: false, code: 'conflict' };
          if (nextId !== oldId) {
            const prevSet = new Set(Array.isArray(oldNote.prevIds) ? oldNote.prevIds : []);
            prevSet.add(oldId);
            prevSet.delete(nextId);
            oldNote.prevIds = Array.from(prevSet).slice(-8);
            if (!data.removed.includes(oldId)) {
              data.removed = [...data.removed.slice(-511), oldId];
            }
          }
          data.removed = data.removed.filter(removedId => removedId !== nextId);
          oldNote.id = nextId;
          oldNote.text = normalizedText;
        }
        write(active, data, state.tail);
      } else return { ok: false, code: 'invalid' };
      return result(state);
    });
  } catch (error) { return { ok: false, code: error.message === 'conflict' ? 'conflict' : 'io' }; }
}

let cachedStorageNodeDatabaseSync;
function getStorageDatabaseSync() {
  if (cachedStorageNodeDatabaseSync !== undefined) return cachedStorageNodeDatabaseSync;
  try {
    const sqlite = require('node:sqlite');
    cachedStorageNodeDatabaseSync = sqlite && typeof sqlite.DatabaseSync === 'function' ? sqlite.DatabaseSync : null;
  } catch {
    cachedStorageNodeDatabaseSync = null;
  }
  return cachedStorageNodeDatabaseSync;
}

function getPricingLedgerSqlitePath(targetPath) {
  if (!targetPath || typeof targetPath !== 'string') return '';
  return path.resolve(targetPath).replace(/\.json$/i, '') + '.sqlite';
}

function getPricingLedgerColdArchivePath(targetPath) {
  if (!targetPath || typeof targetPath !== 'string') return '';
  return path.resolve(targetPath).replace(/\.json$/i, '') + '.cold-archive.sqlite';
}

const DEFAULT_SQLITE_BUSY_TIMEOUT_MS = 5000;
const DEFAULT_SQLITE_BUSY_MAX_ATTEMPTS = 5;

function isSqliteBusyError(err) {
  if (!err) return false;
  const errcodeNum = Number(err.errcode);
  const baseErrcode = Number.isInteger(errcodeNum) && errcodeNum > 0 ? (errcodeNum & 0xff) : 0;
  if (baseErrcode === 5 || baseErrcode === 6) return true;
  const code = String(err.code || err.errcode || '').toUpperCase();
  const errstr = String(err.errstr || '').toLowerCase();
  const msg = String(err.message || '').toLowerCase();
  return code === 'SQLITE_BUSY'
    || code === 'SQLITE_LOCKED'
    || code.startsWith('SQLITE_BUSY_')
    || code.startsWith('SQLITE_LOCKED_')
    || errstr.includes('database is locked')
    || errstr.includes('database table is locked')
    || errstr.includes('database schema is locked')
    || msg.includes('database is locked')
    || msg.includes('database table is locked')
    || msg.includes('database schema is locked')
    || msg.includes('sqlite_busy')
    || msg.includes('sqlite_locked');
}

function runWithSqliteBusyRetry(fn, maxAttempts = DEFAULT_SQLITE_BUSY_MAX_ATTEMPTS, baseDelayMs = 20) {
  const attemptsLimit = Number.isInteger(maxAttempts) && maxAttempts >= 1 ? maxAttempts : DEFAULT_SQLITE_BUSY_MAX_ATTEMPTS;
  const delayBase = Number.isFinite(baseDelayMs) && baseDelayMs >= 0 ? baseDelayMs : 20;
  let attempt = 0;
  while (true) {
    attempt += 1;
    try {
      return fn();
    } catch (err) {
      if (!isSqliteBusyError(err) || attempt >= attemptsLimit) throw err;
      const waitMs = Math.min(200, delayBase * Math.pow(2, attempt - 1));
      if (waitMs > 0) sleepSyncMs(waitMs);
    }
  }
}

const SQLITE_CALL_OPTION_KEYS = [
  'DatabaseSync',
  'db',
  'stateDir',
  'agDir',
  'ledgerJsonPath',
  'sqlitePath',
  'busyRetries',
  'maxBusyAttempts',
  'busyTimeoutMs',
  'busyRetryBaseDelayMs',
  'busyRetryDelayMs',
  'readOnly'
];

function resolveSqliteCallOptions(primaryOptions, fallbackContainer = null) {
  const hasPrimary = Boolean(primaryOptions && typeof primaryOptions === 'object');
  const hasFallback = Boolean(fallbackContainer && typeof fallbackContainer === 'object');
  if (!hasPrimary && !hasFallback) return {};
  if (hasPrimary && !hasFallback) return primaryOptions;
  const merged = hasPrimary ? { ...primaryOptions } : {};
  for (let i = 0; i < SQLITE_CALL_OPTION_KEYS.length; i++) {
    const key = SQLITE_CALL_OPTION_KEYS[i];
    if (merged[key] === undefined && Object.prototype.hasOwnProperty.call(fallbackContainer, key)) {
      merged[key] = fallbackContainer[key];
    }
  }
  return merged;
}

function extractInjectedSqliteDbHandle(options) {
  if (!options || typeof options !== 'object') return null;
  const candidate = options.db;
  if (
    candidate
    && typeof candidate === 'object'
    && typeof candidate.prepare === 'function'
    && typeof candidate.exec === 'function'
  ) {
    return candidate;
  }
  return null;
}

function resolveLedgerJsonPathWithOptions(ledgerJsonPath, options) {
  const opts = options && typeof options === 'object' ? options : null;
  const stateDir = opts && typeof opts.stateDir === 'string' && opts.stateDir.trim()
    ? path.resolve(opts.stateDir.trim())
    : '';
  const agDir = opts && typeof opts.agDir === 'string' && opts.agDir.trim()
    ? path.resolve(opts.agDir.trim())
    : '';
  const baseDir = stateDir || agDir;

  if (typeof ledgerJsonPath === 'string' && ledgerJsonPath.trim()) {
    const trimmed = ledgerJsonPath.trim();
    if (!path.isAbsolute(trimmed) && baseDir) {
      return path.resolve(baseDir, trimmed);
    }
    return path.resolve(trimmed);
  }
  if (opts && typeof opts.ledgerJsonPath === 'string' && opts.ledgerJsonPath.trim()) {
    const trimmed = opts.ledgerJsonPath.trim();
    if (!path.isAbsolute(trimmed) && baseDir) {
      return path.resolve(baseDir, trimmed);
    }
    return path.resolve(trimmed);
  }
  if (baseDir) {
    return path.resolve(baseDir, 'pricing_ledger_v1.json');
  }
  return '';
}

function resolveSqliteTargetPathWithOptions(ledgerJsonPath, options) {
  const resolvedJsonPath = resolveLedgerJsonPathWithOptions(ledgerJsonPath, options);
  if (resolvedJsonPath) {
    return {
      resolvedJsonPath,
      sqlitePath: getPricingLedgerSqlitePath(resolvedJsonPath)
    };
  }
  const opts = options && typeof options === 'object' ? options : null;
  if (opts && typeof opts.sqlitePath === 'string' && opts.sqlitePath.trim()) {
    return {
      resolvedJsonPath: '',
      sqlitePath: path.resolve(opts.sqlitePath.trim())
    };
  }
  return {
    resolvedJsonPath: '',
    sqlitePath: ''
  };
}

function resolveSqliteDatabaseSync(options) {
  if (options && typeof options === 'object') {
    if (options.DatabaseSync === null || options.DatabaseSync === false) {
      return null;
    }
    if (typeof options.DatabaseSync === 'function') {
      return options.DatabaseSync;
    }
    if (options.db === null || options.db === false) {
      return null;
    }
    if (typeof options.db === 'function') {
      return options.db;
    }
    const injectedDb = extractInjectedSqliteDbHandle(options);
    if (injectedDb) {
      return function InjectedDatabaseSyncAdapter() {
        return injectedDb;
      };
    }
  }
  return getStorageDatabaseSync();
}

function resolveSqliteBusyTimeoutMs(options) {
  const parsed = options && typeof options === 'object' ? parseStorageFiniteNum(options.busyTimeoutMs) : null;
  return parsed !== null && parsed >= 0 ? Math.trunc(parsed) : DEFAULT_SQLITE_BUSY_TIMEOUT_MS;
}

function resolveSqliteBusyMaxAttempts(options) {
  if (options && typeof options === 'object') {
    const parsedMax = parseStorageFiniteNum(options.maxBusyAttempts);
    if (parsedMax !== null && parsedMax >= 1) {
      return Math.trunc(parsedMax);
    }
    const parsedRetries = parseStorageFiniteNum(options.busyRetries);
    if (parsedRetries !== null && parsedRetries >= 0) {
      return Math.trunc(parsedRetries) + 1;
    }
  }
  return DEFAULT_SQLITE_BUSY_MAX_ATTEMPTS;
}

function resolveSqliteBusyBaseDelayMs(options) {
  if (options && typeof options === 'object') {
    const rawDelay = options.busyRetryBaseDelayMs !== undefined
      ? options.busyRetryBaseDelayMs
      : options.busyRetryDelayMs;
    const parsed = parseStorageFiniteNum(rawDelay);
    if (parsed !== null && parsed >= 0) {
      return parsed;
    }
  }
  return 20;
}

function withSqliteBusyRetrySync(fn, options = {}) {
  return runWithSqliteBusyRetry(
    fn,
    resolveSqliteBusyMaxAttempts(options),
    resolveSqliteBusyBaseDelayMs(options)
  );
}

function execSqliteReadOnlyPragmas(db, busyTimeoutMs) {
  db.exec(`PRAGMA busy_timeout = ${busyTimeoutMs};`);
  db.exec('PRAGMA query_only = ON;');
}

function closeSqliteIteratorSafe(iter) {
  if (iter && typeof iter.return === 'function') {
    try { iter.return(); } catch { }
  }
}

function finishSqliteReadTransactionSafe(db, inTransaction, shouldCommit) {
  if (!inTransaction || !db) return;
  try {
    db.exec(shouldCommit ? 'COMMIT' : 'ROLLBACK');
  } catch {
    if (shouldCommit) {
      try { db.exec('ROLLBACK'); } catch { }
    }
  }
}

function extractSqliteCallRowColumns(callKey, callObj) {
  const c = (callObj && typeof callObj === 'object' && !Array.isArray(callObj)) ? callObj : {};
  const responseId = typeof c.responseId === 'string' && c.responseId.trim() ? c.responseId.trim() : null;
  const cascadeIdLower = typeof c.cascadeId === 'string' && c.cascadeId.trim() ? c.cascadeId.trim().toLowerCase() : null;
  const rawStep = c.stepIndex;
  const stepNum = (rawStep !== null && rawStep !== undefined && typeof rawStep !== 'boolean' && rawStep !== '')
    ? Number(rawStep)
    : NaN;
  const stepIndex = Number.isFinite(stepNum) && stepNum >= 0
    ? clampLedgerNonNegSafeInt(stepNum, MAX_LEDGER_STEP_INDEX)
    : null;
  const rawSource = typeof c.source === 'string' ? c.source.trim().toLowerCase() : '';
  const source = rawSource === 'cli' ? 'cli' : 'desktop';
  const accountScopeKey = typeof c.accountScopeKey === 'string' && c.accountScopeKey.trim() ? c.accountScopeKey.trim() : null;
  const date = typeof c.date === 'string' && c.date.trim() ? c.date.trim() : '';
  let ts = 0;
  for (const cand of [c.timestamp, c.timestampMs, c.tsMs, c.recordedAtMs]) {
    if (cand === null || cand === undefined || typeof cand === 'boolean' || cand === '') continue;
    const clamped = clampLedgerTimestampMs(cand);
    if (clamped > 0) {
      ts = clamped;
      break;
    }
  }
  if (!Number.isFinite(ts) || ts <= 0) {
    const parsed = c.created_at ? Date.parse(c.created_at) : (c.createdAt ? Date.parse(c.createdAt) : (date ? Date.parse(date) : 0));
    ts = clampLedgerTimestampMs(parsed);
  }
  const modelExactId = typeof c.modelExactId === 'string' && c.modelExactId.trim()
    ? c.modelExactId.trim()
    : (typeof c.model === 'string' && c.model.trim() ? c.model.trim() : null);
  return [
    callKey,
    responseId,
    cascadeIdLower,
    stepIndex,
    source,
    accountScopeKey,
    date,
    ts,
    modelExactId,
    JSON.stringify(c)
  ];
}

function initLedgerSqliteSchema(db) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA temp_store = MEMORY;
    CREATE TABLE IF NOT EXISTS ledger_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS calls (
      call_key TEXT PRIMARY KEY,
      response_id TEXT,
      cascade_id_lower TEXT,
      step_index INTEGER,
      source TEXT,
      account_scope_key TEXT,
      date TEXT,
      timestamp INTEGER,
      model_exact_id TEXT,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_calls_cascade ON calls(cascade_id_lower);
    CREATE INDEX IF NOT EXISTS idx_calls_cascade_step ON calls(cascade_id_lower, step_index);
    CREATE INDEX IF NOT EXISTS idx_calls_response ON calls(response_id);
    CREATE INDEX IF NOT EXISTS idx_calls_date ON calls(date);
    CREATE INDEX IF NOT EXISTS idx_calls_account ON calls(account_scope_key);
    CREATE INDEX IF NOT EXISTS idx_calls_source ON calls(source);
    CREATE INDEX IF NOT EXISTS idx_calls_ts ON calls(timestamp);
    CREATE INDEX IF NOT EXISTS idx_calls_account_ts ON calls(account_scope_key, timestamp);

    CREATE TABLE IF NOT EXISTS quota_boundary_snapshots (
      snapshot_id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_scope_key TEXT NOT NULL,
      pool_key TEXT NOT NULL,
      window_key TEXT NOT NULL,
      day_ymd TEXT NOT NULL,
      slot_idx INTEGER NOT NULL,
      trigger_kind TEXT NOT NULL,
      sampled_at_ms INTEGER NOT NULL,
      remaining_fraction REAL NOT NULL,
      precision_decimals INTEGER NOT NULL DEFAULT 0,
      reset_at_ms INTEGER,
      source TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_qbs_acct_pool_win_ts
      ON quota_boundary_snapshots(account_scope_key, pool_key, window_key, sampled_at_ms);
    CREATE INDEX IF NOT EXISTS idx_qbs_day
      ON quota_boundary_snapshots(account_scope_key, day_ymd, slot_idx);

    CREATE TABLE IF NOT EXISTS quota_slot_ledger (
      account_scope_key TEXT NOT NULL,
      pool_key TEXT NOT NULL,
      window_key TEXT NOT NULL,
      day_ymd TEXT NOT NULL,
      slot_idx INTEGER NOT NULL,
      consumed_pp REAL NOT NULL DEFAULT 0,
      sample_count INTEGER NOT NULL DEFAULT 0,
      start_fraction REAL,
      end_fraction REAL,
      min_precision_decimals INTEGER NOT NULL DEFAULT 0,
      estimated INTEGER NOT NULL DEFAULT 0,
      reset_crossed INTEGER NOT NULL DEFAULT 0,
      first_ts_ms INTEGER,
      last_ts_ms INTEGER,
      updated_at_ms INTEGER NOT NULL,
      PRIMARY KEY (account_scope_key, pool_key, window_key, day_ymd, slot_idx)
    );
    CREATE INDEX IF NOT EXISTS idx_qsl_acct_win_day
      ON quota_slot_ledger(account_scope_key, window_key, day_ymd);

    CREATE TABLE IF NOT EXISTS quota_ledger_cursors (
      account_scope_key TEXT NOT NULL,
      pool_key TEXT NOT NULL,
      window_key TEXT NOT NULL,
      last_ts_ms INTEGER NOT NULL,
      last_fraction REAL NOT NULL,
      last_reset_at_ms INTEGER,
      last_precision_decimals INTEGER NOT NULL DEFAULT 0,
      cycle_min_fraction REAL,
      cycle_min_ts_ms INTEGER,
      cycle_min_precision_decimals INTEGER,
      PRIMARY KEY (account_scope_key, pool_key, window_key)
    );
  `);
  const cursorCols = new Set(
    db.prepare('PRAGMA table_info(quota_ledger_cursors)').all().map(r => r && r.name).filter(Boolean)
  );
  const addCursorColIfMissing = (name, typeSql) => {
    if (cursorCols.has(name)) return;
    try {
      db.exec(`ALTER TABLE quota_ledger_cursors ADD COLUMN ${name} ${typeSql};`);
    } catch (err) {
      if (!/duplicate column/i.test(String(err && err.message || ''))) throw err;
    }
  };
  addCursorColIfMissing('cycle_min_fraction', 'REAL');
  addCursorColIfMissing('cycle_min_ts_ms', 'INTEGER');
  addCursorColIfMissing('cycle_min_precision_decimals', 'INTEGER');
}

function withPricingDatabaseSync(ledgerJsonPath, readOnly, action, options = undefined) {
  let rawPath = ledgerJsonPath;
  let isReadOnly = Boolean(readOnly);
  let callback = action;
  let opts;
  if (rawPath && typeof rawPath === 'object') {
    if (typeof readOnly === 'function') {
      opts = resolveSqliteCallOptions(action, rawPath);
      isReadOnly = Boolean(opts.readOnly);
      callback = readOnly;
    } else {
      opts = resolveSqliteCallOptions(options, rawPath);
    }
    rawPath = '';
  } else if (readOnly && typeof readOnly === 'object' && typeof action === 'function') {
    opts = resolveSqliteCallOptions(options, readOnly);
    isReadOnly = Boolean(opts.readOnly);
  } else {
    opts = resolveSqliteCallOptions(options);
  }

  const injectedDb = extractInjectedSqliteDbHandle(opts);
  const DatabaseSync = resolveSqliteDatabaseSync(opts);
  if (!injectedDb && !DatabaseSync) return { ok: false, reason: 'sqlite_unavailable' };
  const { resolvedJsonPath, sqlitePath } = resolveSqliteTargetPathWithOptions(rawPath, opts);
  if (!injectedDb) {
    if (!sqlitePath) return { ok: false, reason: 'no_ledger' };
    if (!isReadOnly) {
      if (resolvedJsonPath) {
        const ready = ensureSqliteLedgerMigratedSync(resolvedJsonPath, { ...opts, force: true, readOnly: false });
        if (!ready.ok) return { ok: false, reason: ready.reason || 'migration_failed' };
      } else {
        const dir = path.dirname(sqlitePath);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      }
    } else if (!fs.existsSync(sqlitePath)) {
      return { ok: false, reason: 'no_ledger' };
    }
  }
  const busyTimeoutMs = resolveSqliteBusyTimeoutMs(opts);
  return withSqliteBusyRetrySync(() => {
    const ownsDb = !injectedDb;
    const db = injectedDb || new DatabaseSync(sqlitePath, { readOnly: isReadOnly });
    try {
      if (!isReadOnly) initLedgerSqliteSchema(db);
      db.exec(`PRAGMA busy_timeout = ${busyTimeoutMs};`);
      db.exec(isReadOnly ? 'BEGIN' : 'BEGIN IMMEDIATE');
      try {
        const result = callback(db);
        db.exec('COMMIT');
        if (!isReadOnly && sqlitePath) bumpSqliteWriteEpoch(sqlitePath);
        return result;
      } catch (err) {
        try { db.exec('ROLLBACK'); } catch { }
        throw err;
      }
    } finally {
      if (ownsDb) {
        try { db.close(); } catch { }
      }
    }
  }, opts);
}

function readLedgerSqliteMetaMap(db) {
  const meta = Object.create(null);
  try {
    const rows = db.prepare('SELECT key, value FROM ledger_meta').all();
    for (let i = 0; i < rows.length; i++) {
      meta[rows[i].key] = rows[i].value;
    }
  } catch (err) {
    if (isSqliteBusyError(err)) throw err;
  }
  return meta;
}

function isEmptyLedgerField(val) {
  return val === undefined || val === null || val === '';
}

const CACHE_READ_TOKEN_ALIAS_KEYS = [
  'cacheTokens',
  'cacheReadTokens',
  'cacheReadInputTokens',
  'cachedTokens',
  'cache_read_tokens',
  'cache_read_input_tokens',
  'cached'
];

const CACHE_READ_TOKEN_ALIAS_KEY_SET = new Set(CACHE_READ_TOKEN_ALIAS_KEYS);

const CACHE_WRITE_TOKEN_ALIAS_KEYS = [
  'cacheCreationInputTokens',
  'cacheWriteTokens',
  'cacheCreationTokens',
  'cacheCreation',
  'cacheWrite',
  'cacheWriteInputTokens',
  'cache_creation_input_tokens',
  'cache_creation_tokens',
  'cache_write_tokens',
  'cache_write_input_tokens',
  'cache_creation',
  'cache_write'
];

const CACHE_WRITE_TOKEN_ALIAS_KEY_SET = new Set(CACHE_WRITE_TOKEN_ALIAS_KEYS);

const EXTERNAL_JSON_NUMERIC_USAGE_KEYS = new Set([
  'inputTokens',
  'outputTokens',
  'totalTokens',
  ...CACHE_READ_TOKEN_ALIAS_KEYS,
  ...CACHE_WRITE_TOKEN_ALIAS_KEYS,
  'cacheWriteOneHourTokens',
  'thinkingTokens',
  'reasoningTokens',
  'promptTokens',
  'completionTokens',
  'contextTokens',
  'billableInputTokens',
  'billedTokens',
  'costUSD',
  'inputCostUSD',
  'outputCostUSD',
  'cacheReadCostUSD',
  'cacheWriteCostUSD',
  'totalCostUSD',
  'estimatedCostUSD',
  'apiValueUSD'
]);

const EXTERNAL_JSON_FINAL_UPGRADE_KEYS = new Set([
  'status',
  'outcomeStatus',
  'isPriced',
  'date',
  'dateSource',
  'dateIsProvisional',
  'provisional',
  'durationSec',
  'streamingSec',
  'ttftSec',
  'tps',
  'streamingTps',
  'timestamp',
  'updatedAt',
  'updated_at',
  'sourceUpdatedAt',
  'sourceRevision'
]);

const EXTERNAL_JSON_TIMESTAMP_KEYS = new Set([
  'timestamp',
  'updatedAt',
  'updated_at',
  'sourceUpdatedAt',
  'sourceRevision'
]);

function parseCallRecordTimeMs(val) {
  if (val === undefined || val === null || val === '') return null;
  if (typeof val === 'number') {
    if (!Number.isFinite(val) || val <= 0) return null;
    return val < 1e11 ? Math.round(val * 1000) : Math.round(val);
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const num = Number(trimmed);
    if (Number.isFinite(num) && num > 0) {
      return num < 1e11 ? Math.round(num * 1000) : Math.round(num);
    }
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

function extractCallRecordTimestampMs(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const updatedMs = parseCallRecordTimeMs(obj.updatedAt)
    ?? parseCallRecordTimeMs(obj.updated_at)
    ?? parseCallRecordTimeMs(obj.sourceUpdatedAt);
  if (updatedMs !== null) return updatedMs;
  return parseCallRecordTimeMs(obj.timestamp) ?? parseCallRecordTimeMs(obj.created_at);
}

function extractCallRecordRevision(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const raw = obj.sourceRevision;
  if (raw === undefined || raw === null || raw === '') return null;
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

function getCallCompletenessRank(obj) {
  if (!obj || typeof obj !== 'object') return 0;
  const rawStatus = typeof obj.status === 'string' ? obj.status.trim().toLowerCase() : '';
  if (rawStatus === 'final') {
    if (obj.provisional === true) return 1;
    if (obj.dateIsProvisional === true || obj.dateSource === 'provisional') return 2;
    return 3;
  }
  if (rawStatus) return 1;
  if (obj.provisional === true) return 1;
  return 0;
}

function extractTokenAliasInfo(obj, aliasKeys) {
  const keys = [];
  let maxVal = null;
  let firstVal = null;
  let hasDivergence = false;
  if (!obj || typeof obj !== 'object' || !Array.isArray(aliasKeys)) {
    return { keys, value: null, hasDivergence: false };
  }
  for (let i = 0; i < aliasKeys.length; i++) {
    const key = aliasKeys[i];
    if (!Object.prototype.hasOwnProperty.call(obj, key)) continue;
    const raw = obj[key];
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) continue;
    keys.push(key);
    if (firstVal === null) {
      firstVal = raw;
    } else if (raw !== firstVal) {
      hasDivergence = true;
    }
    if (maxVal === null || raw > maxVal) {
      maxVal = raw;
    }
  }
  return { keys, value: maxVal, hasDivergence };
}

function extractCacheReadAliasInfo(obj) {
  return extractTokenAliasInfo(obj, CACHE_READ_TOKEN_ALIAS_KEYS);
}

function extractCacheWriteAliasInfo(obj) {
  return extractTokenAliasInfo(obj, CACHE_WRITE_TOKEN_ALIAS_KEYS);
}

function reconcileTokenAliasFamily(merged, existingInfo, incomingInfo, flags) {
  let changed = false;
  let usageUpgraded = false;
  const {
    existingIsFinal,
    isFinalStatusUpgrade,
    isCompletenessUpgrade,
    isSameOrHigherCompleteness,
    incomingIsNewer
  } = flags;

  if (incomingInfo.value === null) {
    if (existingInfo.hasDivergence) {
      for (const aliasKey of existingInfo.keys) {
        if (merged[aliasKey] !== existingInfo.value) {
          merged[aliasKey] = existingInfo.value;
          changed = true;
        }
      }
    }
    return { changed, usageUpgraded };
  }

  if (existingInfo.value === null) {
    for (const aliasKey of incomingInfo.keys) {
      if (merged[aliasKey] !== incomingInfo.value) {
        merged[aliasKey] = incomingInfo.value;
        changed = true;
      }
    }
    if (incomingInfo.value > 0) usageUpgraded = true;
    return { changed, usageUpgraded };
  }

  const zeroToPositive = existingInfo.value === 0 && incomingInfo.value > 0;
  const finalUpgrade = isFinalStatusUpgrade && incomingInfo.value >= 0 && incomingInfo.value !== existingInfo.value;
  const monotonicIncrease = (isCompletenessUpgrade || isSameOrHigherCompleteness || incomingIsNewer)
    && incomingInfo.value > existingInfo.value;
  const shouldAdoptIncoming = zeroToPositive || finalUpgrade || monotonicIncrease;
  const reconciledValue = shouldAdoptIncoming ? incomingInfo.value : existingInfo.value;
  if (shouldAdoptIncoming) {
    usageUpgraded = true;
  }
  for (const aliasKey of existingInfo.keys) {
    if (merged[aliasKey] !== reconciledValue) {
      merged[aliasKey] = reconciledValue;
      changed = true;
    }
  }
  const isFinalZeroRegression = existingIsFinal && !isFinalStatusUpgrade && incomingInfo.value === 0 && existingInfo.value > 0;
  if (
    shouldAdoptIncoming
    || isFinalStatusUpgrade
    || isCompletenessUpgrade
    || incomingInfo.value >= existingInfo.value
    || (isSameOrHigherCompleteness && !isFinalZeroRegression)
  ) {
    for (const aliasKey of incomingInfo.keys) {
      if (merged[aliasKey] !== reconciledValue) {
        merged[aliasKey] = reconciledValue;
        changed = true;
      }
    }
  }
  return { changed, usageUpgraded };
}

function mergeExternalJsonCallRecord(existingObj, incomingObj) {
  if (!incomingObj || typeof incomingObj !== 'object') {
    return { merged: existingObj, changed: false };
  }
  if (!existingObj || typeof existingObj !== 'object') {
    return { merged: incomingObj, changed: true };
  }

  const existingStatus = typeof existingObj.status === 'string' ? existingObj.status.trim().toLowerCase() : '';
  const incomingStatus = typeof incomingObj.status === 'string' ? incomingObj.status.trim().toLowerCase() : '';
  const existingIsFinal = existingStatus === 'final' && existingObj.provisional !== true;
  const incomingIsFinal = incomingStatus === 'final' && incomingObj.provisional !== true;
  const incomingIsStaleStatus = existingIsFinal && Boolean(incomingStatus) && !incomingIsFinal;
  if (incomingIsStaleStatus) {
    return { merged: existingObj, changed: false };
  }

  const existingRank = getCallCompletenessRank(existingObj);
  const incomingRank = getCallCompletenessRank(incomingObj);
  const isCompletenessUpgrade = incomingRank > existingRank;
  const isSameOrHigherCompleteness = incomingRank >= existingRank;
  const isFinalStatusUpgrade = !existingIsFinal && incomingIsFinal;

  const existingTs = extractCallRecordTimestampMs(existingObj);
  const incomingTs = extractCallRecordTimestampMs(incomingObj);
  const existingRev = extractCallRecordRevision(existingObj);
  const incomingRev = extractCallRecordRevision(incomingObj);
  const incomingIsNewer = (
    (incomingTs !== null && existingTs !== null && incomingTs > existingTs)
    || (incomingRev !== null && existingRev !== null && incomingRev > existingRev)
    || (incomingTs !== null && existingTs === null)
  );

  const merged = { ...existingObj };
  let changed = false;
  let usageUpgraded = false;
  const existingUnattributed = !merged.accountScopeKey || merged.accountAttributionConfidence === 'unattributed';
  const incomingAttributed = Boolean(
    typeof incomingObj.accountScopeKey === 'string'
    && incomingObj.accountScopeKey.trim()
    && incomingObj.accountAttributionConfidence
    && incomingObj.accountAttributionConfidence !== 'unattributed'
  );
  for (const key of Object.keys(incomingObj)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    const incVal = incomingObj[key];
    if (
      (CACHE_READ_TOKEN_ALIAS_KEY_SET.has(key) || CACHE_WRITE_TOKEN_ALIAS_KEY_SET.has(key))
      && !(incVal && typeof incVal === 'object')
    ) {
      continue;
    }
    if (isEmptyLedgerField(incVal)) continue;
    const curVal = merged[key];
    if (isEmptyLedgerField(curVal)) {
      merged[key] = incVal;
      changed = true;
    } else if (typeof incVal === 'number' && Number.isFinite(incVal) && incVal > 0 && curVal === 0) {
      merged[key] = incVal;
      changed = true;
      if (EXTERNAL_JSON_NUMERIC_USAGE_KEYS.has(key)) usageUpgraded = true;
    } else if (
      EXTERNAL_JSON_NUMERIC_USAGE_KEYS.has(key)
      && typeof incVal === 'number'
      && Number.isFinite(incVal)
      && typeof curVal === 'number'
      && Number.isFinite(curVal)
    ) {
      if ((isFinalStatusUpgrade && incVal >= 0 && curVal !== incVal) || ((isCompletenessUpgrade || incomingIsNewer) && incVal > curVal)) {
        merged[key] = incVal;
        changed = true;
        usageUpgraded = true;
      }
    } else if (isCompletenessUpgrade && EXTERNAL_JSON_FINAL_UPGRADE_KEYS.has(key)) {
      if (curVal !== incVal) {
        merged[key] = incVal;
        changed = true;
      }
    } else if (existingUnattributed && incomingAttributed && (key === 'accountAttributionConfidence' || key === 'attributionRepairVersion')) {
      if (curVal !== incVal) {
        merged[key] = incVal;
        changed = true;
      }
    }
  }

  if (
    isFinalStatusUpgrade
    && merged.provisional === true
    && !Object.prototype.hasOwnProperty.call(incomingObj, 'provisional')
  ) {
    delete merged.provisional;
    changed = true;
  }

  const reconcileFlags = {
    existingIsFinal,
    isFinalStatusUpgrade,
    isCompletenessUpgrade,
    isSameOrHigherCompleteness,
    incomingIsNewer
  };

  const cacheReadResult = reconcileTokenAliasFamily(
    merged,
    extractCacheReadAliasInfo(existingObj),
    extractCacheReadAliasInfo(incomingObj),
    reconcileFlags
  );
  if (cacheReadResult.changed) changed = true;
  if (cacheReadResult.usageUpgraded) usageUpgraded = true;

  const cacheWriteResult = reconcileTokenAliasFamily(
    merged,
    extractCacheWriteAliasInfo(existingObj),
    extractCacheWriteAliasInfo(incomingObj),
    reconcileFlags
  );
  if (cacheWriteResult.changed) changed = true;
  if (cacheWriteResult.usageUpgraded) usageUpgraded = true;

  if (incomingIsNewer && usageUpgraded && !isCompletenessUpgrade) {
    for (const tsKey of EXTERNAL_JSON_TIMESTAMP_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(incomingObj, tsKey)) continue;
      const incVal = incomingObj[tsKey];
      if (!isEmptyLedgerField(incVal) && merged[tsKey] !== incVal) {
        merged[tsKey] = incVal;
        changed = true;
      }
    }
  }
  if (existingUnattributed && incomingAttributed && Object.prototype.hasOwnProperty.call(merged, 'unattributedReason')) {
    delete merged.unattributedReason;
    changed = true;
  }
  return { merged, changed };
}

function syncExternalJsonIntoSqliteDb(db, resolvedJson, jsonSt) {
  const selectStmt = db.prepare('SELECT payload FROM calls WHERE call_key = ?');
  const upsertStmt = db.prepare(
    'INSERT OR REPLACE INTO calls (call_key, response_id, cascade_id_lower, step_index, source, account_scope_key, date, timestamp, model_exact_id, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const upsertMeta = db.prepare('INSERT OR REPLACE INTO ledger_meta (key, value) VALUES (?, ?)');
  let mergedCalls = 0;
  db.exec('BEGIN IMMEDIATE');
  try {
    const latestMeta = readLedgerSqliteMetaMap(db);
    const sizeStr = String(jsonSt.size);
    const mtimeStr = String(Math.trunc(jsonSt.mtimeMs));
    if (latestMeta.migrated_from_json_size === sizeStr && latestMeta.migrated_from_json_mtime_ms === mtimeStr) {
      db.exec('COMMIT');
      return { synced: false, mergedCalls: 0 };
    }
    if (jsonSt.size > 0) {
      streamLedgerCallsSync(resolvedJson, (callKey, parsedEntry) => {
        if (!callKey || callKey === '__proto__' || callKey === 'constructor' || callKey === 'prototype') return;
        if (!parsedEntry || typeof parsedEntry !== 'object') return;
        const row = selectStmt.get(callKey);
        if (!row) {
          upsertStmt.run(...extractSqliteCallRowColumns(callKey, parsedEntry));
          mergedCalls += 1;
          return;
        }
        let existingObj = null;
        try { existingObj = JSON.parse(row.payload); } catch { }
        const { merged, changed } = mergeExternalJsonCallRecord(existingObj, parsedEntry);
        if (changed) {
          upsertStmt.run(...extractSqliteCallRowColumns(callKey, merged));
          mergedCalls += 1;
        }
      });
    }
    upsertMeta.run('migrated_from_json_size', sizeStr);
    upsertMeta.run('migrated_from_json_mtime_ms', mtimeStr);
    db.exec('COMMIT');
    return { synced: true, mergedCalls };
  } catch (txErr) {
    try { db.exec('ROLLBACK'); } catch { }
    throw txErr;
  }
}

function parseStorageFiniteNum(val) {
  if (val === null || val === undefined || typeof val === 'boolean') return null;
  if (typeof val === 'string' && !val.trim()) return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function parseStoragePositiveMs(val) {
  const n = parseStorageFiniteNum(val);
  if (n === null || n <= 0) return null;
  return n < 1e11 ? Math.round(n * 1000) : Math.round(n);
}

function ensureSqliteLedgerMigratedSync(ledgerJsonPath, options = {}) {
  const DatabaseSync = resolveSqliteDatabaseSync(options);
  if (!DatabaseSync || options.fs) {
    return { ok: false, available: false, reason: 'sqlite_unavailable' };
  }
  const resolvedJson = path.resolve(ledgerJsonPath);
  const sqlitePath = getPricingLedgerSqlitePath(resolvedJson);
  const parsedMinBytes = parseStorageFiniteNum(options.minBytes);
  const minBytes = parsedMinBytes !== null && parsedMinBytes >= 0 ? parsedMinBytes : (2 * 1024 * 1024);
  const busyTimeoutMs = resolveSqliteBusyTimeoutMs(options);
  const maxBusyAttempts = resolveSqliteBusyMaxAttempts(options);
  const busyRetryBaseDelayMs = resolveSqliteBusyBaseDelayMs(options);

  let jsonSt = null;
  try {
    if (fs.existsSync(resolvedJson)) {
      const st = fs.statSync(resolvedJson);
      if (st.isFile()) jsonSt = st;
    }
  } catch { }

  if (fs.existsSync(sqlitePath)) {
    let needsExternalJsonSync = false;
    let precheckResult = null;
    try {
      precheckResult = runWithSqliteBusyRetry(() => {
        let db = null;
        let inTx = false;
        let completed = false;
        try {
          db = new DatabaseSync(sqlitePath, { readOnly: true });
          execSqliteReadOnlyPragmas(db, busyTimeoutMs);
          db.exec('BEGIN DEFERRED');
          inTx = true;
          const meta = readLedgerSqliteMetaMap(db);
          completed = true;
          if (meta.schema_version === '1') {
            if (
              !options.readOnly
              && jsonSt
              && (
                String(jsonSt.size) !== meta.migrated_from_json_size
                || String(Math.trunc(jsonSt.mtimeMs)) !== meta.migrated_from_json_mtime_ms
              )
            ) {
              return { ready: true, needsExternalJsonSync: true };
            }
            return { ready: true, needsExternalJsonSync: false };
          }
          return { ready: false, needsExternalJsonSync: false };
        } finally {
          finishSqliteReadTransactionSafe(db, inTx, completed);
          if (db) { try { db.close(); } catch { } }
        }
      }, maxBusyAttempts, busyRetryBaseDelayMs);
    } catch (precheckErr) {
      if (isSqliteBusyError(precheckErr)) {
        return {
          ok: false,
          available: true,
          sqlitePath,
          reason: 'sqlite_busy',
          error: precheckErr?.message || 'sqlite_busy'
        };
      }
    }

    if (precheckResult && precheckResult.ready) {
      if (!precheckResult.needsExternalJsonSync) {
        return { ok: true, available: true, sqlitePath, migrated: false, alreadyReady: true };
      }
      needsExternalJsonSync = true;
    }

    if (needsExternalJsonSync && jsonSt) {
      try {
        return runWithSqliteBusyRetry(() => {
          const rwDb = new DatabaseSync(sqlitePath);
          try {
            initLedgerSqliteSchema(rwDb);
            const syncRes = syncExternalJsonIntoSqliteDb(rwDb, resolvedJson, jsonSt);
            if (syncRes.synced) bumpSqliteWriteEpoch(sqlitePath);
            return {
              ok: true,
              available: true,
              sqlitePath,
              migrated: false,
              alreadyReady: true,
              syncedExternalJson: syncRes.synced,
              mergedCalls: syncRes.mergedCalls
            };
          } finally {
            try { rwDb.close(); } catch { }
          }
        }, maxBusyAttempts, busyRetryBaseDelayMs);
      } catch {
        return { ok: true, available: true, sqlitePath, migrated: false, alreadyReady: true };
      }
    }
  }

  if (options.readOnly) {
    return { ok: false, available: true, sqlitePath, reason: 'not_migrated_readonly' };
  }

  if (!options.force && (!jsonSt || jsonSt.size < minBytes)) {
    return { ok: false, available: true, sqlitePath, reason: 'below_threshold' };
  }

  const dir = path.dirname(sqlitePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  try {
    return runWithSqliteBusyRetry(() => {
      const db = new DatabaseSync(sqlitePath);
      try {
        initLedgerSqliteSchema(db);
        const existingMeta = readLedgerSqliteMetaMap(db);
        if (existingMeta.schema_version === '1') {
          if (
            jsonSt
            && (
              String(jsonSt.size) !== existingMeta.migrated_from_json_size
              || String(Math.trunc(jsonSt.mtimeMs)) !== existingMeta.migrated_from_json_mtime_ms
            )
          ) {
            const syncRes = syncExternalJsonIntoSqliteDb(db, resolvedJson, jsonSt);
            if (syncRes.synced) bumpSqliteWriteEpoch(sqlitePath);
            return {
              ok: true,
              available: true,
              sqlitePath,
              migrated: false,
              alreadyReady: true,
              syncedExternalJson: syncRes.synced,
              mergedCalls: syncRes.mergedCalls
            };
          }
          return { ok: true, available: true, sqlitePath, migrated: false, alreadyReady: true };
        }
        const insertStmt = db.prepare(
          'INSERT OR REPLACE INTO calls (call_key, response_id, cascade_id_lower, step_index, source, account_scope_key, date, timestamp, model_exact_id, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        const upsertMeta = db.prepare('INSERT OR REPLACE INTO ledger_meta (key, value) VALUES (?, ?)');
        let totalCalls = 0;
        let headerVersion = '1.0.0';
        let headerUpdatedAt = '';
        db.exec('BEGIN IMMEDIATE');
        try {
          if (jsonSt && jsonSt.size > 0) {
            const meta = streamLedgerCallsSync(resolvedJson, (callKey, parsedEntry) => {
              if (callKey === '__proto__' || callKey === 'constructor' || callKey === 'prototype') return;
              const cols = extractSqliteCallRowColumns(callKey, parsedEntry);
              insertStmt.run(...cols);
              totalCalls += 1;
            });
            if (typeof meta.version === 'string' && meta.version) headerVersion = meta.version;
            if (typeof meta.updatedAt === 'string') headerUpdatedAt = meta.updatedAt;
          }
          upsertMeta.run('schema_version', '1');
          upsertMeta.run('version', headerVersion);
          upsertMeta.run('updatedAt', headerUpdatedAt);
          if (jsonSt) {
            upsertMeta.run('migrated_from_json_size', String(jsonSt.size));
            upsertMeta.run('migrated_from_json_mtime_ms', String(Math.trunc(jsonSt.mtimeMs)));
          }
          upsertMeta.run('migrated_at', new Date().toISOString());
          db.exec('COMMIT');
        } catch (txErr) {
          try { db.exec('ROLLBACK'); } catch { }
          throw txErr;
        }
        bumpSqliteWriteEpoch(sqlitePath);
        return { ok: true, available: true, sqlitePath, migrated: true, totalCalls };
      } finally {
        try { db.close(); } catch { }
      }
    }, maxBusyAttempts, busyRetryBaseDelayMs);
  } catch (err) {
    return {
      ok: false,
      available: true,
      sqlitePath,
      ...(isSqliteBusyError(err) ? { reason: 'sqlite_busy' } : {}),
      error: err?.message || 'sqlite_migrate_failed'
    };
  }
}

function readSqliteLedgerFileAllSync(sqlitePath, options = {}) {
  const injectedDb = extractInjectedSqliteDbHandle(options);
  const DatabaseSync = resolveSqliteDatabaseSync(options);
  if ((!injectedDb && !DatabaseSync) || (!injectedDb && (!sqlitePath || !fs.existsSync(sqlitePath)))) return null;
  const busyTimeoutMs = resolveSqliteBusyTimeoutMs(options);
  try {
    return withSqliteBusyRetrySync(() => {
      let db = null;
      const ownsDb = !injectedDb;
      let inTx = false;
      let completed = false;
      let iter = null;
      try {
        db = injectedDb || new DatabaseSync(sqlitePath, { readOnly: true });
        if (ownsDb) {
          execSqliteReadOnlyPragmas(db, busyTimeoutMs);
        } else {
          db.exec(`PRAGMA busy_timeout = ${busyTimeoutMs};`);
        }
        db.exec('BEGIN DEFERRED');
        inTx = true;
        const meta = readLedgerSqliteMetaMap(db);
        if (meta.schema_version !== '1') {
          completed = true;
          if (typeof options.onError === 'function') {
            try { options.onError(new Error('sqlite_schema_version_mismatch')); } catch { }
          }
          return null;
        }
        const calls = {};
        const stmt = db.prepare('SELECT call_key, payload FROM calls');
        if (typeof stmt.iterate === 'function') {
          iter = stmt.iterate();
          for (let step = iter.next(); !step.done; step = iter.next()) {
            const row = step.value;
            const k = row && row.call_key;
            if (!k || k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
            try {
              calls[k] = JSON.parse(row.payload);
            } catch { }
          }
          iter = null;
        } else {
          const rows = stmt.all();
          for (let i = 0; i < rows.length; i++) {
            const row = rows[i];
            const k = row && row.call_key;
            if (!k || k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
            try {
              calls[k] = JSON.parse(row.payload);
            } catch { }
          }
        }
        completed = true;
        return {
          version: meta.version || '1.0.0',
          updatedAt: meta.updatedAt || '',
          calls
        };
      } finally {
        closeSqliteIteratorSafe(iter);
        finishSqliteReadTransactionSafe(db, inTx, completed);
        if (ownsDb && db) { try { db.close(); } catch { } }
      }
    }, options);
  } catch (err) {
    if (typeof options.onError === 'function') {
      try { options.onError(err); } catch { }
    }
    return null;
  }
}

function streamSqliteLedgerFileRowsSync(dbPath, sql, params, onParsedRow, options = {}) {
  const DatabaseSync = resolveSqliteDatabaseSync(options);
  const busyTimeoutMs = resolveSqliteBusyTimeoutMs(options);
  const maxBusyAttempts = resolveSqliteBusyMaxAttempts(options);
  const busyRetryBaseDelayMs = resolveSqliteBusyBaseDelayMs(options);
  const boundParams = Array.isArray(params) ? params : [];
  const emittedKeys = new Set();
  let userCallbackError = null;

  try {
    const result = runWithSqliteBusyRetry(() => {
      let db = null;
      let inTx = false;
      let completed = false;
      let iter = null;
      try {
        db = new DatabaseSync(dbPath, { readOnly: true });
        execSqliteReadOnlyPragmas(db, busyTimeoutMs);
        db.exec('BEGIN DEFERRED');
        inTx = true;
        const meta = readLedgerSqliteMetaMap(db);
        if (meta.schema_version !== '1') {
          completed = true;
          return { ok: false, meta: null };
        }
        const stmt = db.prepare(sql);
        iter = boundParams.length > 0 ? stmt.iterate(...boundParams) : stmt.iterate();
        let step = iter.next();
        while (!step.done) {
          const row = step.value;
          const k = row && row.call_key;
          if (k && k !== '__proto__' && k !== 'constructor' && k !== 'prototype' && !emittedKeys.has(k)) {
            let parsed = null;
            try {
              parsed = JSON.parse(row.payload);
            } catch { }
            if (parsed && typeof parsed === 'object') {
              try {
                onParsedRow(parsed, k);
              } catch (cbErr) {
                userCallbackError = cbErr;
                throw new Error('sqlite_stream_callback_aborted');
              }
              emittedKeys.add(k);
            }
          }
          step = iter.next();
        }
        iter = null;
        completed = true;
        return { ok: true, meta };
      } finally {
        closeSqliteIteratorSafe(iter);
        finishSqliteReadTransactionSafe(db, inTx, completed);
        if (db) { try { db.close(); } catch { } }
      }
    }, maxBusyAttempts, busyRetryBaseDelayMs);
    return result;
  } catch (err) {
    if (userCallbackError) throw userCallbackError;
    throw err;
  }
}

function probeSqliteColdArchiveSync(coldPath) {
  if (!coldPath) return { exists: false, readableFile: false, error: null };
  try {
    const st = fs.statSync(coldPath);
    if (!st || typeof st.isFile !== 'function' || !st.isFile()) {
      const errMsg = st && typeof st.isDirectory === 'function' && st.isDirectory()
        ? 'EISDIR: cold archive path is a directory'
        : 'EINVAL: cold archive path is not a regular file';
      return { exists: true, readableFile: false, error: errMsg };
    }
    return { exists: true, readableFile: true, error: null };
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return { exists: false, readableFile: false, error: null };
    }
    return {
      exists: true,
      readableFile: false,
      error: String(err?.message || err?.code || err || 'sqlite_cold_archive_stat_failed')
    };
  }
}

function forEachSqliteLedgerCallSync(ledgerJsonPath, onCall, options = {}) {
  const DatabaseSync = resolveSqliteDatabaseSync(options);
  if (!DatabaseSync || typeof onCall !== 'function') {
    return { ok: false, hotOk: false, coldOk: false, hasColdArchive: false, coldArchiveFailed: false, coldError: null, scanned: 0 };
  }
  const hotPath = options.includeHot !== false ? getPricingLedgerSqlitePath(ledgerJsonPath) : '';
  const coldPath = options.includeColdArchive !== false ? getPricingLedgerColdArchivePath(ledgerJsonPath) : '';
  const hasHot = Boolean(hotPath && fs.existsSync(hotPath));
  const coldProbe = coldPath ? probeSqliteColdArchiveSync(coldPath) : { exists: false, readableFile: false, error: null };
  const hasCold = Boolean(coldProbe.exists);
  if (!hasHot && !hasCold) {
    return { ok: false, hotOk: false, coldOk: false, hasColdArchive: false, coldArchiveFailed: false, coldError: null, scanned: 0 };
  }

  const seenKeys = hasHot && hasCold && coldProbe.readableFile ? new Set() : null;
  let scanned = 0;
  let hotOk = false;
  let coldOk = false;
  let coldError = coldProbe.error || null;

  const streamOneFile = (dbPath, isHot) => {
    try {
      const res = streamSqliteLedgerFileRowsSync(
        dbPath,
        'SELECT call_key, payload FROM calls',
        [],
        (parsed, k) => {
          if (seenKeys) {
            if (isHot) {
              seenKeys.add(k);
            } else if (seenKeys.has(k)) {
              return;
            }
          }
          onCall(parsed, k, isHot ? 'hot' : 'cold');
          scanned += 1;
        },
        options
      );
      if (!res || !res.ok) {
        if (!isHot) coldError = String(res?.error || 'sqlite_schema_version_mismatch');
        return false;
      }
      return true;
    } catch (err) {
      if (!isHot) {
        coldError = String(err?.message || err?.code || err || 'sqlite_cold_archive_read_failed');
      }
      return false;
    }
  };

  if (hasHot) hotOk = streamOneFile(hotPath, true);
  if (options.requireHot && !hotOk) {
    return { ok: false, hotOk: false, coldOk: false, hasColdArchive: hasCold, coldArchiveFailed: false, coldError: null, scanned };
  }
  if (hasCold && coldProbe.readableFile) coldOk = streamOneFile(coldPath, false);
  const coldArchiveFailed = Boolean(hasCold && !coldOk);
  const finalColdError = coldArchiveFailed ? (coldError || 'sqlite_cold_archive_read_failed') : null;
  const ok = (hotOk || coldOk) && !(options.requireColdArchive && coldArchiveFailed);
  return {
    ok,
    hotOk,
    coldOk,
    hasColdArchive: hasCold,
    coldArchiveFailed,
    coldError: finalColdError,
    scanned
  };
}

function forEachSqliteLedgerHotCallsSync(ledgerJsonPath, optionsOrCb, maybeOnCall) {
  const options = typeof optionsOrCb === 'function' ? {} : (optionsOrCb && typeof optionsOrCb === 'object' ? optionsOrCb : {});
  const onCall = typeof optionsOrCb === 'function' ? optionsOrCb : maybeOnCall;
  const DatabaseSync = resolveSqliteDatabaseSync(options);
  if (!DatabaseSync || typeof onCall !== 'function') return { ok: false, scanned: 0 };
  const hotPath = getPricingLedgerSqlitePath(ledgerJsonPath);
  if (!hotPath || !fs.existsSync(hotPath)) return { ok: false, scanned: 0 };

  let scanned = 0;
  try {
    const sql = options.unpricedOnly
      ? "SELECT call_key, payload FROM calls WHERE COALESCE(json_extract(payload, '$.isPriced'), 0) != 1"
      : 'SELECT call_key, payload FROM calls';
    const res = streamSqliteLedgerFileRowsSync(
      hotPath,
      sql,
      [],
      (parsed, k) => {
        scanned += 1;
        onCall(parsed, k);
      },
      options
    );
    if (!res || !res.ok || !res.meta) return { ok: false, scanned };
    return {
      ok: true,
      scanned,
      version: res.meta.version || '1.0.0',
      updatedAt: res.meta.updatedAt || '',
      sqlitePath: hotPath
    };
  } catch (err) {
    return { ok: false, scanned, error: err?.message || 'sqlite_hot_stream_failed' };
  }
}

function forEachSqliteLedgerCallsInWindowSync(ledgerJsonPath, query = {}, onCall) {
  const DatabaseSync = resolveSqliteDatabaseSync(query);
  if (!DatabaseSync || typeof onCall !== 'function') {
    return { ok: false, hotOk: false, coldOk: false, hasColdArchive: false, coldArchiveFailed: false, coldError: null, scanned: 0 };
  }
  const hotPath = query.includeHot !== false ? getPricingLedgerSqlitePath(ledgerJsonPath) : '';
  const coldPath = query.includeColdArchive !== false ? getPricingLedgerColdArchivePath(ledgerJsonPath) : '';
  const hasHot = Boolean(hotPath && fs.existsSync(hotPath));
  const coldProbe = coldPath ? probeSqliteColdArchiveSync(coldPath) : { exists: false, readableFile: false, error: null };
  const hasCold = Boolean(coldProbe.exists);
  if (!hasHot && !hasCold) {
    return { ok: false, hotOk: false, coldOk: false, hasColdArchive: false, coldArchiveFailed: false, coldError: null, scanned: 0 };
  }

  const scopeKey = query.accountScopeKey ? String(query.accountScopeKey).trim() : '';
  const parsedStartMs = normalizeStoragePosMs(query.startMs);
  const parsedEndMs = normalizeStoragePosMs(query.endMs);
  const hasStart = parsedStartMs !== null;
  const hasEnd = parsedEndMs !== null;
  const startMs = hasStart ? Math.floor(parsedStartMs) : 0;
  const endMs = hasEnd ? Math.ceil(parsedEndMs) : Number.MAX_SAFE_INTEGER;
  const seenKeys = hasHot && hasCold && coldProbe.readableFile ? new Set() : null;
  let scanned = 0;
  let hotOk = false;
  let coldOk = false;
  let coldError = coldProbe.error || null;

  const streamWindowFromFile = (dbPath, isHot) => {
    try {
      const scopeCandidates = scopeKey
        ? Array.from(new Set([scopeKey, scopeKey.toLowerCase(), scopeKey.toUpperCase()]))
        : [];
      const scopeClause = scopeCandidates.length === 1
        ? 'account_scope_key = ?'
        : (scopeCandidates.length > 1
          ? `account_scope_key IN (${scopeCandidates.map(() => '?').join(',')})`
          : '');
      let sql = '';
      let params = [];
      if (scopeCandidates.length > 0 && (hasStart || hasEnd)) {
        if (startMs > 0) {
          sql = `SELECT call_key, payload FROM calls WHERE ${scopeClause} AND timestamp >= ? AND timestamp <= ?`
            + ` UNION ALL SELECT call_key, payload FROM calls WHERE ${scopeClause} AND timestamp <= 0`
            + ` UNION ALL SELECT call_key, payload FROM calls WHERE ${scopeClause} AND timestamp IS NULL`;
          params = [...scopeCandidates, startMs, endMs, ...scopeCandidates, ...scopeCandidates];
        } else {
          sql = `SELECT call_key, payload FROM calls WHERE ${scopeClause} AND timestamp <= ?`
            + ` UNION ALL SELECT call_key, payload FROM calls WHERE ${scopeClause} AND timestamp IS NULL`;
          params = [...scopeCandidates, endMs, ...scopeCandidates];
        }
      } else if (scopeCandidates.length > 0) {
        sql = `SELECT call_key, payload FROM calls WHERE ${scopeClause}`;
        params = [...scopeCandidates];
      } else if (hasStart || hasEnd) {
        if (startMs > 0) {
          sql = 'SELECT call_key, payload FROM calls WHERE timestamp >= ? AND timestamp <= ?'
            + ' UNION ALL SELECT call_key, payload FROM calls WHERE timestamp <= 0'
            + ' UNION ALL SELECT call_key, payload FROM calls WHERE timestamp IS NULL';
          params = [startMs, endMs];
        } else {
          sql = 'SELECT call_key, payload FROM calls WHERE timestamp <= ?'
            + ' UNION ALL SELECT call_key, payload FROM calls WHERE timestamp IS NULL';
          params = [endMs];
        }
      } else {
        sql = 'SELECT call_key, payload FROM calls';
        params = [];
      }

      const res = streamSqliteLedgerFileRowsSync(
        dbPath,
        sql,
        params,
        (parsed, k) => {
          if (seenKeys) {
            if (isHot) seenKeys.add(k);
            else if (seenKeys.has(k)) return;
          }
          scanned += 1;
          onCall(parsed, k, isHot ? 'hot' : 'cold');
        },
        query
      );
      if (!res || !res.ok) {
        if (!isHot) coldError = String(res?.error || 'sqlite_schema_version_mismatch');
        return false;
      }
      return true;
    } catch (err) {
      if (!isHot) {
        coldError = String(err?.message || err?.code || err || 'sqlite_cold_archive_read_failed');
      }
      return false;
    }
  };

  if (hasHot) hotOk = streamWindowFromFile(hotPath, true);
  if (query.requireHot && !hotOk) {
    return { ok: false, hotOk: false, coldOk: false, hasColdArchive: hasCold, coldArchiveFailed: false, coldError: null, scanned };
  }
  if (hasCold && coldProbe.readableFile) coldOk = streamWindowFromFile(coldPath, false);
  const coldArchiveFailed = Boolean(hasCold && !coldOk);
  const finalColdError = coldArchiveFailed ? (coldError || 'sqlite_cold_archive_read_failed') : null;
  const ok = (hotOk || coldOk) && !(query.requireColdArchive && coldArchiveFailed);

  return {
    ok,
    hotOk,
    coldOk,
    hasColdArchive: hasCold,
    coldArchiveFailed,
    coldError: finalColdError,
    scanned
  };
}

function forEachSqliteLedgerCallsBySourceSync(ledgerJsonPath, sourceValue, onCall, options = {}) {
  const DatabaseSync = resolveSqliteDatabaseSync(options);
  const cleanSource = String(sourceValue || '').trim().toLowerCase();
  if (!DatabaseSync || !cleanSource || typeof onCall !== 'function') return { ok: false, hotOk: false, coldOk: false, scanned: 0 };
  const hotPath = options.includeHot !== false ? getPricingLedgerSqlitePath(ledgerJsonPath) : '';
  const coldPath = options.includeColdArchive === true ? getPricingLedgerColdArchivePath(ledgerJsonPath) : '';
  const hasHot = Boolean(hotPath && fs.existsSync(hotPath));
  const hasCold = Boolean(coldPath && fs.existsSync(coldPath));
  if (!hasHot && !hasCold) return { ok: false, hotOk: false, coldOk: false, scanned: 0 };

  const seenKeys = hasHot && hasCold ? new Set() : null;
  let scanned = 0;
  let hotOk = false;
  let coldOk = false;

  const streamBySource = (dbPath, isHot) => {
    try {
      const sourceCandidates = Array.from(new Set([
        cleanSource,
        cleanSource.toUpperCase(),
        cleanSource.charAt(0).toUpperCase() + cleanSource.slice(1)
      ]));
      const srcPlaceholders = sourceCandidates.map(() => '?').join(',');
      const sql = `SELECT call_key, payload FROM calls WHERE source IN (${srcPlaceholders})`;
      const res = streamSqliteLedgerFileRowsSync(
        dbPath,
        sql,
        sourceCandidates,
        (parsed, k) => {
          if (seenKeys) {
            if (isHot) seenKeys.add(k);
            else if (seenKeys.has(k)) return;
          }
          scanned += 1;
          onCall(parsed, k, isHot ? 'hot' : 'cold');
        },
        options
      );
      return Boolean(res && res.ok);
    } catch {
      return false;
    }
  };

  if (hasHot) hotOk = streamBySource(hotPath, true);
  if (options.requireHot && !hotOk) {
    return { ok: false, hotOk: false, coldOk: false, scanned };
  }
  if (hasCold) coldOk = streamBySource(coldPath, false);
  return { ok: hotOk || coldOk, hotOk, coldOk, scanned };
}

function readSqliteLedgerAllSync(ledgerJsonPath, options = {}) {
  const { sqlitePath } = resolveSqliteTargetPathWithOptions(ledgerJsonPath, options);
  return readSqliteLedgerFileAllSync(sqlitePath, options);
}

function readSqliteColdArchiveAllSync(ledgerJsonPath, options = {}) {
  return readSqliteLedgerFileAllSync(getPricingLedgerColdArchivePath(ledgerJsonPath), options);
}

function lookupSqliteLedgerCallsSync(ledgerJsonPath, query = {}) {
  const DatabaseSync = resolveSqliteDatabaseSync(query);
  const sqlitePath = getPricingLedgerSqlitePath(ledgerJsonPath);
  if (!DatabaseSync || !sqlitePath || !fs.existsSync(sqlitePath)) return null;
  const busyTimeoutMs = resolveSqliteBusyTimeoutMs(query);
  const maxBusyAttempts = resolveSqliteBusyMaxAttempts(query);
  const busyRetryBaseDelayMs = resolveSqliteBusyBaseDelayMs(query);
  try {
    return runWithSqliteBusyRetry(() => {
      let db = null;
      let inTx = false;
      let completed = false;
      try {
        db = new DatabaseSync(sqlitePath, { readOnly: true });
        execSqliteReadOnlyPragmas(db, busyTimeoutMs);
        db.exec('BEGIN DEFERRED');
        inTx = true;
        const meta = readLedgerSqliteMetaMap(db);
        if (meta.schema_version !== '1') {
          completed = true;
          return null;
        }
        const matched = {};
        const addRow = (row) => {
          if (!row || !row.call_key) return;
          const k = row.call_key;
          if (k === '__proto__' || k === 'constructor' || k === 'prototype') return;
          if (Object.prototype.hasOwnProperty.call(matched, k)) return;
          try {
            matched[k] = JSON.parse(row.payload);
          } catch { }
        };
        const keys = Array.isArray(query.keys) ? Array.from(new Set(query.keys.filter(Boolean))) : [];
        const responseIds = Array.isArray(query.responseIds) ? Array.from(new Set(query.responseIds.filter(Boolean))) : [];
        const cascadeStepPairs = Array.isArray(query.cascadeStepPairs) ? query.cascadeStepPairs : [];

        for (let i = 0; i < keys.length; i += 200) {
          const slice = keys.slice(i, i + 200);
          const placeholders = slice.map(() => '?').join(',');
          const rows = db.prepare(`SELECT call_key, payload FROM calls WHERE call_key IN (${placeholders})`).all(...slice);
          for (let j = 0; j < rows.length; j++) addRow(rows[j]);
        }
        for (let i = 0; i < responseIds.length; i += 200) {
          const slice = responseIds.slice(i, i + 200);
          const placeholders = slice.map(() => '?').join(',');
          const rows = db.prepare(`SELECT call_key, payload FROM calls WHERE response_id IN (${placeholders})`).all(...slice);
          for (let j = 0; j < rows.length; j++) addRow(rows[j]);
        }
        if (cascadeStepPairs.length > 0) {
          const stepStmt = db.prepare('SELECT call_key, payload FROM calls WHERE cascade_id_lower = ? AND step_index = ?');
          const seenPair = new Set();
          for (let i = 0; i < cascadeStepPairs.length; i++) {
            const pair = cascadeStepPairs[i];
            if (!pair || !pair.cascadeIdLower || !Number.isInteger(pair.stepIndex)) continue;
            const pk = `${pair.cascadeIdLower}#${pair.stepIndex}`;
            if (seenPair.has(pk)) continue;
            seenPair.add(pk);
            const rows = stepStmt.all(pair.cascadeIdLower, pair.stepIndex);
            for (let j = 0; j < rows.length; j++) addRow(rows[j]);
          }
        }
        const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM calls').get();
        completed = true;
        return {
          ok: true,
          version: meta.version || '1.0.0',
          updatedAt: meta.updatedAt || '',
          totalCalls: Number(countRow?.cnt || 0),
          calls: matched
        };
      } finally {
        finishSqliteReadTransactionSafe(db, inTx, completed);
        if (db) { try { db.close(); } catch { } }
      }
    }, maxBusyAttempts, busyRetryBaseDelayMs);
  } catch {
    return null;
  }
}

function upsertSqliteLedgerCallsSync(ledgerJsonPath, changes = {}, options = undefined) {
  let rawPath = ledgerJsonPath;
  let payload = changes && typeof changes === 'object' ? changes : {};
  let opts;
  if (rawPath && typeof rawPath === 'object') {
    if (Array.isArray(rawPath.upserts) || Array.isArray(rawPath.deletes)) {
      payload = rawPath;
      opts = resolveSqliteCallOptions(changes, payload);
    } else {
      opts = resolveSqliteCallOptions(options, rawPath);
    }
    rawPath = '';
  } else {
    opts = resolveSqliteCallOptions(options, payload);
  }

  const injectedDb = extractInjectedSqliteDbHandle(opts);
  const DatabaseSync = resolveSqliteDatabaseSync(opts);
  const { sqlitePath } = resolveSqliteTargetPathWithOptions(rawPath, opts);
  if ((!injectedDb && !DatabaseSync) || (!injectedDb && !sqlitePath)) {
    return { ok: false, error: 'sqlite_unavailable' };
  }
  if (!injectedDb) {
    const dir = path.dirname(sqlitePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }
  const busyTimeoutMs = resolveSqliteBusyTimeoutMs(opts);
  try {
    return withSqliteBusyRetrySync(() => {
      const ownsDb = !injectedDb;
      const db = injectedDb || new DatabaseSync(sqlitePath);
      try {
        initLedgerSqliteSchema(db);
        db.exec(`PRAGMA busy_timeout = ${busyTimeoutMs};`);
        const upserts = Array.isArray(payload.upserts) ? payload.upserts : [];
        const deletes = Array.isArray(payload.deletes) ? payload.deletes : [];
        const insertStmt = db.prepare(
          'INSERT OR REPLACE INTO calls (call_key, response_id, cascade_id_lower, step_index, source, account_scope_key, date, timestamp, model_exact_id, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        const deleteStmt = db.prepare('DELETE FROM calls WHERE call_key = ?');
        const metaStmt = db.prepare('INSERT OR REPLACE INTO ledger_meta (key, value) VALUES (?, ?)');
        db.exec('BEGIN IMMEDIATE');
        try {
          for (let i = 0; i < deletes.length; i++) {
            if (deletes[i]) deleteStmt.run(deletes[i]);
          }
          for (let i = 0; i < upserts.length; i++) {
            const item = upserts[i];
            if (!item || !item.key || !item.value) continue;
            insertStmt.run(...extractSqliteCallRowColumns(item.key, item.value));
          }
          metaStmt.run('schema_version', '1');
          if (payload.version) metaStmt.run('version', String(payload.version));
          if (payload.updatedAt) metaStmt.run('updatedAt', String(payload.updatedAt));
          db.exec('COMMIT');
        } catch (txErr) {
          try { db.exec('ROLLBACK'); } catch { }
          throw txErr;
        }
        if (sqlitePath) bumpSqliteWriteEpoch(sqlitePath);
        return { ok: true, sqlitePath, upserted: upserts.length, deleted: deletes.length };
      } finally {
        if (ownsDb) {
          try { db.close(); } catch { }
        }
      }
    }, opts);
  } catch (err) {
    return { ok: false, sqlitePath, error: err?.message || 'sqlite_upsert_failed', code: err?.code };
  }
}

function writeSqliteLedgerAllSync(ledgerJsonPath, ledger = {}, options = undefined) {
  let rawPath = ledgerJsonPath;
  let payload = ledger && typeof ledger === 'object' ? ledger : {};
  let opts;
  if (rawPath && typeof rawPath === 'object') {
    if (rawPath.calls && typeof rawPath.calls === 'object') {
      payload = rawPath;
      opts = resolveSqliteCallOptions(ledger, payload);
    } else {
      opts = resolveSqliteCallOptions(options, rawPath);
    }
    rawPath = '';
  } else {
    opts = resolveSqliteCallOptions(options, payload);
  }

  const injectedDb = extractInjectedSqliteDbHandle(opts);
  const DatabaseSync = resolveSqliteDatabaseSync(opts);
  const { resolvedJsonPath: resolvedJson, sqlitePath } = resolveSqliteTargetPathWithOptions(rawPath, opts);
  if ((!injectedDb && !DatabaseSync) || (!injectedDb && !sqlitePath)) {
    return { ok: false, error: 'sqlite_unavailable' };
  }
  if (!injectedDb) {
    const dir = path.dirname(sqlitePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }
  const busyTimeoutMs = resolveSqliteBusyTimeoutMs(opts);
  try {
    return withSqliteBusyRetrySync(() => {
      const ownsDb = !injectedDb;
      const db = injectedDb || new DatabaseSync(sqlitePath);
      try {
        initLedgerSqliteSchema(db);
        db.exec(`PRAGMA busy_timeout = ${busyTimeoutMs};`);
        const callsObj = (payload.calls && typeof payload.calls === 'object') ? payload.calls : {};
        const insertStmt = db.prepare(
          'INSERT OR REPLACE INTO calls (call_key, response_id, cascade_id_lower, step_index, source, account_scope_key, date, timestamp, model_exact_id, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        const metaStmt = db.prepare('INSERT OR REPLACE INTO ledger_meta (key, value) VALUES (?, ?)');
        const deleteMetaStmt = db.prepare('DELETE FROM ledger_meta WHERE key = ?');
        let written = 0;
        db.exec('BEGIN IMMEDIATE');
        try {
          db.exec('DELETE FROM calls');
          for (const k in callsObj) {
            if (!Object.prototype.hasOwnProperty.call(callsObj, k)) continue;
            if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
            const val = callsObj[k];
            if (!val || typeof val !== 'object') continue;
            insertStmt.run(...extractSqliteCallRowColumns(k, val));
            written += 1;
          }
          metaStmt.run('schema_version', '1');
          metaStmt.run('version', String(payload.version || '1.0.0'));
          metaStmt.run('updatedAt', String(payload.updatedAt || new Date().toISOString()));
          let jsonSt = null;
          if (!injectedDb && resolvedJson && resolvedJson !== sqlitePath) {
            try {
              if (fs.existsSync(resolvedJson)) {
                const st = fs.statSync(resolvedJson);
                if (st.isFile()) jsonSt = st;
              }
            } catch { }
          }
          if (jsonSt) {
            metaStmt.run('migrated_from_json_size', String(jsonSt.size));
            metaStmt.run('migrated_from_json_mtime_ms', String(Math.trunc(jsonSt.mtimeMs)));
          } else {
            deleteMetaStmt.run('migrated_from_json_size');
            deleteMetaStmt.run('migrated_from_json_mtime_ms');
          }
          db.exec('COMMIT');
        } catch (txErr) {
          try { db.exec('ROLLBACK'); } catch { }
          throw txErr;
        }
        if (sqlitePath) bumpSqliteWriteEpoch(sqlitePath);
        return { ok: true, sqlitePath, written };
      } finally {
        if (ownsDb) {
          try { db.close(); } catch { }
        }
      }
    }, opts);
  } catch (err) {
    return { ok: false, sqlitePath, error: err?.message || 'sqlite_write_all_failed', code: err?.code };
  }
}

function querySqliteFileByCascadeIdsSync(sqlitePath, cascadeIds = [], options = {}) {
  const DatabaseSync = resolveSqliteDatabaseSync(options);
  if (!DatabaseSync || !sqlitePath || !fs.existsSync(sqlitePath)) return null;
  const ids = Array.from(new Set(
    (Array.isArray(cascadeIds) ? cascadeIds : [cascadeIds])
      .map(v => String(v || '').trim().toLowerCase())
      .filter(Boolean)
  ));
  if (ids.length === 0) return [];
  const busyTimeoutMs = resolveSqliteBusyTimeoutMs(options);
  const maxBusyAttempts = resolveSqliteBusyMaxAttempts(options);
  const busyRetryBaseDelayMs = resolveSqliteBusyBaseDelayMs(options);
  try {
    return runWithSqliteBusyRetry(() => {
      let db = null;
      let inTx = false;
      let completed = false;
      let activeIter = null;
      try {
        db = new DatabaseSync(sqlitePath, { readOnly: true });
        execSqliteReadOnlyPragmas(db, busyTimeoutMs);
        db.exec('BEGIN DEFERRED');
        inTx = true;
        const meta = readLedgerSqliteMetaMap(db);
        if (meta.schema_version !== '1') {
          completed = true;
          return null;
        }
        const out = [];
        for (let i = 0; i < ids.length; i += 200) {
          const slice = ids.slice(i, i + 200);
          const placeholders = slice.map(() => '?').join(',');
          const stmt = db.prepare(`SELECT payload FROM calls WHERE cascade_id_lower IN (${placeholders})`);
          if (typeof stmt.iterate === 'function') {
            activeIter = stmt.iterate(...slice);
            for (let step = activeIter.next(); !step.done; step = activeIter.next()) {
              const row = step.value;
              try {
                const parsed = JSON.parse(row.payload);
                if (parsed && typeof parsed === 'object') out.push(parsed);
              } catch { }
            }
            activeIter = null;
          } else {
            const rows = stmt.all(...slice);
            for (let j = 0; j < rows.length; j++) {
              try {
                const parsed = JSON.parse(rows[j].payload);
                if (parsed && typeof parsed === 'object') out.push(parsed);
              } catch { }
            }
          }
        }
        completed = true;
        return out;
      } finally {
        closeSqliteIteratorSafe(activeIter);
        finishSqliteReadTransactionSafe(db, inTx, completed);
        if (db) { try { db.close(); } catch { } }
      }
    }, maxBusyAttempts, busyRetryBaseDelayMs);
  } catch {
    return null;
  }
}

function querySqliteLedgerByCascadeIdsSync(ledgerJsonPath, cascadeIds = [], options = {}) {
  return querySqliteFileByCascadeIdsSync(getPricingLedgerSqlitePath(ledgerJsonPath), cascadeIds, options);
}

function querySqliteColdArchiveByCascadeIdsSync(ledgerJsonPath, cascadeIds = [], options = {}) {
  return querySqliteFileByCascadeIdsSync(getPricingLedgerColdArchivePath(ledgerJsonPath), cascadeIds, options);
}

function exportSqliteLedgerToJsonSync(ledgerJsonPath, outPath = null, options = {}) {
  const DatabaseSync = resolveSqliteDatabaseSync(options);
  const sqlitePath = getPricingLedgerSqlitePath(ledgerJsonPath);
  if (!DatabaseSync || !sqlitePath || !fs.existsSync(sqlitePath)) {
    return { ok: false, error: 'sqlite_ledger_not_found' };
  }
  const includeColdArchive = options && options.includeColdArchive === true;
  const coldPath = includeColdArchive ? getPricingLedgerColdArchivePath(ledgerJsonPath) : '';
  const hasCold = Boolean(includeColdArchive && coldPath && fs.existsSync(coldPath));
  const target = path.resolve(outPath || ledgerJsonPath);
  const dir = path.dirname(target);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const busyTimeoutMs = resolveSqliteBusyTimeoutMs(options);
  const maxBusyAttempts = resolveSqliteBusyMaxAttempts(options);
  const busyRetryBaseDelayMs = resolveSqliteBusyBaseDelayMs(options);
  try {
    return runWithSqliteBusyRetry(() => {
      const tmpPath = `${target}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
      let db = null;
      let coldDb = null;
      let inHotTx = false;
      let hotCompleted = false;
      let inColdTx = false;
      let coldCompleted = false;
      let activeIter = null;
      let fd = null;
      try {
        db = new DatabaseSync(sqlitePath, { readOnly: true });
        execSqliteReadOnlyPragmas(db, busyTimeoutMs);
        db.exec('BEGIN DEFERRED');
        inHotTx = true;
        const meta = readLedgerSqliteMetaMap(db);
        if (meta.schema_version !== '1') {
          hotCompleted = true;
          return { ok: false, error: 'sqlite_ledger_invalid_schema' };
        }
        fd = fs.openSync(tmpPath, 'w');
        const FLUSH_BYTES = 64 * 1024;
        let buf = `{"version":${JSON.stringify(meta.version || '1.0.0')},"updatedAt":${JSON.stringify(meta.updatedAt || '')},"calls":{`;
        const flushIfNeeded = (force = false) => {
          if ((force && buf.length > 0) || buf.length >= FLUSH_BYTES) {
            fs.writeSync(fd, buf, null, 'utf8');
            buf = '';
          }
        };
        let written = 0;
        let hotWritten = 0;
        let coldWritten = 0;
        const seenKeys = hasCold ? new Set() : null;
        const writeRowsFromDb = (conn, isHot) => {
          const stmt = conn.prepare('SELECT call_key, payload FROM calls');
          const processRow = (row) => {
            const k = row && row.call_key;
            if (!k || k === '__proto__' || k === 'constructor' || k === 'prototype') return;
            if (seenKeys) {
              if (isHot) seenKeys.add(k);
              else if (seenKeys.has(k)) return;
            }
            if (typeof row.payload !== 'string' || !row.payload) return;
            try {
              const parsed = JSON.parse(row.payload);
              if (!parsed || typeof parsed !== 'object') return;
            } catch {
              return;
            }
            if (written > 0) buf += ',';
            buf += `${JSON.stringify(k)}:${row.payload}`;
            written += 1;
            if (isHot) hotWritten += 1;
            else coldWritten += 1;
            flushIfNeeded(false);
          };
          try {
            if (typeof stmt.iterate === 'function') {
              activeIter = stmt.iterate();
              for (let step = activeIter.next(); !step.done; step = activeIter.next()) {
                processRow(step.value);
              }
              activeIter = null;
            } else {
              const rows = stmt.all();
              for (let i = 0; i < rows.length; i++) {
                processRow(rows[i]);
              }
            }
          } finally {
            closeSqliteIteratorSafe(activeIter);
            activeIter = null;
          }
        };
        writeRowsFromDb(db, true);
        hotCompleted = true;
        let coldArchiveSkipped = false;
        if (hasCold) {
          try {
            coldDb = new DatabaseSync(coldPath, { readOnly: true });
            execSqliteReadOnlyPragmas(coldDb, busyTimeoutMs);
            coldDb.exec('BEGIN DEFERRED');
            inColdTx = true;
            const coldMeta = readLedgerSqliteMetaMap(coldDb);
            if (coldMeta.schema_version === '1') {
              writeRowsFromDb(coldDb, false);
            } else {
              coldArchiveSkipped = true;
            }
            coldCompleted = true;
          } catch (coldErr) {
            if (isSqliteBusyError(coldErr)) throw coldErr;
            coldArchiveSkipped = true;
          }
        }
        buf += '}}';
        flushIfNeeded(true);
        fs.closeSync(fd);
        fd = null;
        renameFileWithTransientRetrySync(fs, tmpPath, target);
        return { ok: true, path: target, written, hotWritten, coldWritten, ...(coldArchiveSkipped ? { coldArchiveSkipped: true } : {}) };
      } catch (err) {
        if (fd !== null) { try { fs.closeSync(fd); } catch { } }
        try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch { }
        throw err;
      } finally {
        closeSqliteIteratorSafe(activeIter);
        activeIter = null;
        finishSqliteReadTransactionSafe(coldDb, inColdTx, coldCompleted);
        finishSqliteReadTransactionSafe(db, inHotTx, hotCompleted);
        if (coldDb) { try { coldDb.close(); } catch { } }
        if (db) { try { db.close(); } catch { } }
      }
    }, maxBusyAttempts, busyRetryBaseDelayMs);
  } catch (err) {
    return { ok: false, error: err?.message || 'sqlite_export_failed', code: err?.code };
  }
}

function archiveOldSqliteLedgerCallsSync(ledgerJsonPath, options = {}) {
  const DatabaseSync = resolveSqliteDatabaseSync(options);
  const sqlitePath = getPricingLedgerSqlitePath(ledgerJsonPath);
  if (!DatabaseSync || !sqlitePath || !fs.existsSync(sqlitePath)) {
    return { ok: false, error: 'sqlite_ledger_not_found' };
  }
  const parsedRetention = parseStorageFiniteNum(options.retentionDays);
  const retentionDays = parsedRetention !== null ? Math.max(1, Math.trunc(parsedRetention)) : 30;
  const nowMs = parseStoragePositiveMs(options.nowMs) ?? Date.now();
  const cutoffMs = nowMs - retentionDays * 86400000;
  const parsedTzOffset = parseStorageFiniteNum(options.tzOffsetMinutes);
  let cutoffDate;
  if (parsedTzOffset !== null) {
    const shifted = new Date(cutoffMs + parsedTzOffset * 60000);
    cutoffDate = `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}-${String(shifted.getUTCDate()).padStart(2, '0')}`;
  } else {
    const cutoffDt = new Date(cutoffMs);
    cutoffDate = `${cutoffDt.getFullYear()}-${String(cutoffDt.getMonth() + 1).padStart(2, '0')}-${String(cutoffDt.getDate()).padStart(2, '0')}`;
  }
  const includeArchivedCalls = options.includeArchivedCalls !== false;
  const coldPath = getPricingLedgerColdArchivePath(ledgerJsonPath);
  const busyTimeoutMs = resolveSqliteBusyTimeoutMs(options);
  const maxBusyAttempts = resolveSqliteBusyMaxAttempts(options);
  const busyRetryBaseDelayMs = resolveSqliteBusyBaseDelayMs(options);

  try {
    return runWithSqliteBusyRetry(() => {
      let hotDb = null;
      let coldDb = null;
      let activeIter = null;
      try {
        hotDb = new DatabaseSync(sqlitePath);
        coldDb = new DatabaseSync(coldPath);
        initLedgerSqliteSchema(hotDb);
        initLedgerSqliteSchema(coldDb);
        hotDb.exec(`PRAGMA busy_timeout = ${busyTimeoutMs};`);
        coldDb.exec(`PRAGMA busy_timeout = ${busyTimeoutMs};`);
        const selectOldStmt = hotDb.prepare(
          "SELECT call_key, response_id, cascade_id_lower, step_index, source, account_scope_key, date, timestamp, model_exact_id, payload FROM calls WHERE timestamp > 0 AND timestamp < ? "
          + "UNION ALL SELECT call_key, response_id, cascade_id_lower, step_index, source, account_scope_key, date, timestamp, model_exact_id, payload FROM calls WHERE timestamp <= 0 AND date != '' AND date < ? "
          + "UNION ALL SELECT call_key, response_id, cascade_id_lower, step_index, source, account_scope_key, date, timestamp, model_exact_id, payload FROM calls WHERE timestamp IS NULL AND date != '' AND date < ?"
        );
        const oldRows = [];
        try {
          if (typeof selectOldStmt.iterate === 'function') {
            activeIter = selectOldStmt.iterate(cutoffMs, cutoffDate, cutoffDate);
            for (let step = activeIter.next(); !step.done; step = activeIter.next()) {
              oldRows.push(step.value);
            }
            activeIter = null;
          } else {
            const rows = selectOldStmt.all(cutoffMs, cutoffDate, cutoffDate);
            for (let i = 0; i < rows.length; i++) {
              oldRows.push(rows[i]);
            }
          }
        } finally {
          closeSqliteIteratorSafe(activeIter);
          activeIter = null;
        }

        if (oldRows.length === 0) {
          const rem = hotDb.prepare('SELECT COUNT(*) AS cnt FROM calls').get();
          return { ok: true, archivedCount: 0, remainingCount: Number(rem?.cnt || 0), coldArchivePath: coldPath, cutoffDate, archivedCalls: [] };
        }

        const insertCold = coldDb.prepare(
          'INSERT OR REPLACE INTO calls (call_key, response_id, cascade_id_lower, step_index, source, account_scope_key, date, timestamp, model_exact_id, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        const coldMeta = coldDb.prepare('INSERT OR REPLACE INTO ledger_meta (key, value) VALUES (?, ?)');
        coldDb.exec('BEGIN IMMEDIATE');
        try {
          for (let i = 0; i < oldRows.length; i++) {
            const r = oldRows[i];
            insertCold.run(r.call_key, r.response_id, r.cascade_id_lower, r.step_index, r.source, r.account_scope_key, r.date, r.timestamp, r.model_exact_id, r.payload);
          }
          coldMeta.run('schema_version', '1');
          coldMeta.run('updatedAt', new Date(nowMs).toISOString());
          coldDb.exec('COMMIT');
        } catch (coldErr) {
          try { coldDb.exec('ROLLBACK'); } catch { }
          throw coldErr;
        }
        try { coldDb.exec('PRAGMA wal_checkpoint(TRUNCATE);'); } catch { }

        const delHot = hotDb.prepare('DELETE FROM calls WHERE call_key = ?');
        const hotMeta = hotDb.prepare('INSERT OR REPLACE INTO ledger_meta (key, value) VALUES (?, ?)');
        hotDb.exec('BEGIN IMMEDIATE');
        try {
          for (let i = 0; i < oldRows.length; i++) {
            delHot.run(oldRows[i].call_key);
          }
          hotMeta.run('last_cold_archive_at', new Date(nowMs).toISOString());
          hotMeta.run('last_cold_archive_cutoff', cutoffDate);
          hotDb.exec('COMMIT');
        } catch (hotErr) {
          try { hotDb.exec('ROLLBACK'); } catch { }
          throw hotErr;
        }
        try { hotDb.exec('PRAGMA wal_checkpoint(TRUNCATE);'); } catch { }

        const rem = hotDb.prepare('SELECT COUNT(*) AS cnt FROM calls').get();
        const archivedCalls = [];
        if (includeArchivedCalls) {
          for (let i = 0; i < oldRows.length; i++) {
            try {
              archivedCalls.push(JSON.parse(oldRows[i].payload));
            } catch { }
          }
        }
        bumpSqliteWriteEpoch(sqlitePath);
        bumpSqliteWriteEpoch(coldPath);
        return {
          ok: true,
          archivedCount: oldRows.length,
          remainingCount: Number(rem?.cnt || 0),
          coldArchivePath: coldPath,
          cutoffDate,
          archivedCalls
        };
      } finally {
        closeSqliteIteratorSafe(activeIter);
        activeIter = null;
        if (coldDb) { try { coldDb.close(); } catch { } }
        if (hotDb) { try { hotDb.close(); } catch { } }
      }
    }, maxBusyAttempts, busyRetryBaseDelayMs);
  } catch (err) {
    return { ok: false, error: err?.message || 'cold_archive_failed', coldArchivePath: coldPath };
  }
}

module.exports = {
  getConnectorNames,
  manageProjectMemory,
  AGENT_MEMORY_GUIDE,
  personalInstructions,
  safeWriteJsonSync,
  safeWriteJsonIfChangedSync,
  safeWriteJsonAsync,
  safeWriteJsonIfChangedAsync,
  renameFileWithTransientRetrySync,
  renameFileWithTransientRetryAsync,
  unlinkTempWithDeferredRetry,
  unlinkTempWithDeferredRetryAsync,
  safeReadJsonSync,
  invalidateJsonReadCache,
  getJsonReadCacheStats,
  resetJsonReadCacheForTest,
  readLedgerJsonStreamingSync,
  extractSqliteCallRowColumns,
  streamLedgerCallsSync,
  readLedgerCallSlicesSync,
  computeFileHeadTailFingerprintSync,
  cleanupStaleLedgerTempFiles,
  cleanupStalePluginDataTempFiles,
  pruneStaleJsonTempFilesSync,
  probeProcessAliveState,
  isProcessAliveSafe,
  DEFAULT_STALE_TMP_EPERM_HARD_MAX_AGE_MS,
  writeMapJsonStreamingSync,
  resolveSqliteDatabaseSync,
  withSqliteBusyRetrySync,
  withPricingDatabaseSync,
  getPricingLedgerSqlitePath,
  getPricingLedgerColdArchivePath,
  getSqliteWriteEpoch,
  CACHE_READ_TOKEN_ALIAS_KEYS,
  CACHE_WRITE_TOKEN_ALIAS_KEYS,
  EXTERNAL_JSON_NUMERIC_USAGE_KEYS,
  mergeExternalJsonCallRecord,
  ensureSqliteLedgerMigratedSync,
  readSqliteLedgerAllSync,
  readSqliteColdArchiveAllSync,
  forEachSqliteLedgerCallSync,
  forEachSqliteLedgerHotCallsSync,
  forEachSqliteLedgerCallsInWindowSync,
  forEachSqliteLedgerCallsBySourceSync,
  lookupSqliteLedgerCallsSync,
  upsertSqliteLedgerCallsSync,
  writeSqliteLedgerAllSync,
  querySqliteLedgerByCascadeIdsSync,
  querySqliteColdArchiveByCascadeIdsSync,
  exportSqliteLedgerToJsonSync,
  archiveOldSqliteLedgerCallsSync,
  withFileLockSync,
  acquireSyncFileLock,
  withFileLockAsync,
  acquireFileLockAsync,
  parseLockFileMetadata
};
