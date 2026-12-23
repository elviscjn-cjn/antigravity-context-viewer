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

/**
 * 判断指定错误是否属于 Windows 瞬态文件锁错误（杀软扫描、搜索索引器或瞬时读锁）。
 */
function isTransientFileLockError(err) {
  const code = String(err?.code || '').toUpperCase();
  return TRANSIENT_RENAME_ERROR_CODES.has(code)
    || (code === '' && /\b(EPERM|EBUSY|EACCES)\b/i.test(String(err?.message || '')));
}

/**
 * 清理失败的临时文件；遇到真实文件系统瞬态锁（EPERM/EBUSY/EACCES）时挂入非阻塞延迟补删定时器，防止孤儿 .tmp 永久残留。
 */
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

/**
 * 面向 >= 256KB 且无自定义 validate 的大型快照/缓存 JSON 文件的 O(1) 边界校验：
 * 仅核对字节长度与首尾各最多 64 字节起止结构合法性，消除写盘时的三重全量读写放大。
 */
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

/**
 * 带 Windows 瞬态锁退避重试的原子重命名。
 * 仅在遇到 EPERM / EBUSY / EACCES（杀软扫描或同机多窗口瞬时读锁）时做短同步重试；
 * 彻底失败时原样抛出最后一次错误，不退回覆盖写也不先删除目标文件。
 */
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

/**
 * 安全保存 JSON 文件（原子重命名替换与完整性校验）
 *
 * 核心设计准则：
 * 1. 同目录唯一临时文件写入，确保在同一文件系统分区下进行原子替换
 * 2. 写入临时文件后执行替换前校验（JSON 解析与自定义业务校验）
 * 3. 使用 renameSync 进行替换；替换失败时保留原文件，不要退回直接覆盖或先删除后重命名
 * 4. 临时文件清理异常不得覆盖原始 rename 错误
 * 5. 替换后进行读回校验，区分替换前失败与替换后校验失败
 * 6. 不承诺跨多文件全局事务原子性，明确单文件安全替换边界
 */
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

  // 目标路径如果已存在且为目录，直接拒绝以防破坏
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

  // 序列化
  let serialized;
  try {
    const indent = opts.indent !== undefined ? opts.indent : 2;
    serialized = JSON.stringify(data, null, indent) + '\n';
  } catch (err) {
    return { ok: false, phase: 'serialize', error: err?.message || 'JSON 序列化失败', path: resolved };
  }

  // 同目录唯一临时文件
  const expectedBytes = Buffer.byteLength(serialized, 'utf8');
  const skipIfUnchanged = opts.skipIfUnchanged === true;
  const expectedBuf = (skipIfUnchanged && expectedBytes <= MAX_SKIP_UNCHANGED_JSON_BYTES)
    ? Buffer.from(serialized, 'utf8')
    : null;

  // 相同序列化字节免重写快速路径（仅在显式启用 skipIfUnchanged 且 <= 2 MiB 时启用）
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

  // 1. 写入临时文件
  try {
    fsImpl.writeFileSync(tmpPath, serialized, 'utf8');
  } catch (err) {
    unlinkTempWithDeferredRetry(fsImpl, tmpPath);
    return { ok: false, phase: 'write_temp', ...(err?.code ? { code: err.code } : {}), error: err?.message || '写入临时文件失败', path: resolved };
  }

  // 2. 替换前校验（pre-verify）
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

  // 3. 重命名替换目标文件（renameSync，支持 Windows 瞬态锁短退避重试）
  try {
    renameFileWithTransientRetrySync(fsImpl, tmpPath, resolved, opts);
  } catch (renameErr) {
    // 替换失败时保留原文件。阻止退回覆盖目标文件，也阻止先删除目标文件再重命名
    // 尝试清理临时文件（若被杀软短暂占用则挂入延迟补删），清理异常不覆盖原始 rename 错误
    unlinkTempWithDeferredRetry(fsImpl, tmpPath);
    return { ok: false, phase: 'rename', ...(renameErr?.code ? { code: renameErr.code } : {}), error: renameErr?.message || '重命名替换目标文件失败', path: resolved };
  }

  // 4. 替换后校验（post-verify）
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
    // 此时目标已被替换，明确报告 post_verify 阶段失败，不虚报回滚成功
    return { ok: false, phase: 'post_verify', ...(postErr?.code ? { code: postErr.code } : {}), error: postErr?.message || '替换后读回校验失败', path: resolved };
  }

  // 仅在启用 skipIfUnchanged 时回填读取与原始字节缓存，加速后续同内容免重写判定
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

/**
 * 便捷封装：当序列化字节与磁盘现有文件完全一致时跳过磁盘临时文件写入与原子重命名。
 */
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

/**
 * 异步清理失败的临时文件；遇到真实文件系统瞬态锁（EPERM/EBUSY/EACCES）时挂入非阻塞延迟补删定时器，防止孤儿 .tmp 永久残留。
 */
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

/**
 * 面向 >= 256KB 且无自定义 validate 的大型快照/缓存 JSON 文件的异步 O(1) 边界校验。
 */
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

/**
 * 带 Windows 瞬态锁异步指数退避重试的原子重命名（绝不调用 Atomics.wait，不阻塞主事件循环）。
 */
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

/**
 * 异步非阻塞安全保存 JSON 文件（与 safeWriteJsonSync 保持 100% 一致的原子替换、校验与错误语义，绝不阻塞事件循环）
 */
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

  // 目标路径如果已存在且为目录，直接拒绝以防破坏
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

  // 序列化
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

  // 相同序列化字节免重写快速路径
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

  // 1. 写入临时文件
  try {
    await fsp.writeFile(tmpPath, serialized, 'utf8');
  } catch (err) {
    await unlinkTempWithDeferredRetryAsync(fsp, tmpPath, 1500, isRealFs);
    return { ok: false, phase: 'write_temp', ...(err?.code ? { code: err.code } : {}), error: err?.message || '写入临时文件失败', path: resolved };
  }

  // 2. 替换前校验（pre-verify）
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

  // 3. 异步原子重命名替换目标文件（Windows 瞬态锁异步 setTimeout 退避重试）
  try {
    await renameFileWithTransientRetryAsync(fsp, tmpPath, resolved, opts, isRealFs);
  } catch (renameErr) {
    await unlinkTempWithDeferredRetryAsync(fsp, tmpPath, 1500, isRealFs);
    return { ok: false, phase: 'rename', ...(renameErr?.code ? { code: renameErr.code } : {}), error: renameErr?.message || '重命名替换目标文件失败', path: resolved };
  }

  // 4. 替换后校验（post-verify）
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

/**
 * 异步便捷封装：当序列化字节与磁盘现有文件完全一致时跳过磁盘临时文件写入与原子重命名。
 */
function safeWriteJsonIfChangedAsync(targetPath, data, options = {}) {
  const opts = (options && typeof options === 'object')
    ? { ...options, skipIfUnchanged: true }
    : { skipIfUnchanged: true };
  return safeWriteJsonAsync(targetPath, data, opts);
}

const CORRUPT_KEEP_COUNT = 3;
const CORRUPT_KEEP_TOTAL_BYTES = 64 * 1024 * 1024;

/**
 * 有界损坏隔离：同内容只保留一份，按份数和总体积滚动清理。
 * 返回已有或新建的隔离副本路径；超出体积上限的单文件不再复制。
 */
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
  // 同体积再比对内容，已有相同副本则复用，不重复写盘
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

/**
 * 安全读取 JSON 文件（防空覆盖与损坏隔离备份）
 */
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
    // 空文件属于内容损坏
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
    // 文件内容损坏
    let quarantinePath = null;
    if (options.quarantineCorrupt !== false) {
      try {
        quarantinePath = quarantineCorruptCopy(fsImpl, resolved, content, options);
      } catch {}
    }

    // 尝试从备用文件恢复（如果有明确备份路径）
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

/**
 * 跨进程文件互斥锁（异步非阻塞版本，全程使用 fs.promises 与事件循环定时器退避，不阻塞主进程）
 */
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

/**
 * 跨进程文件互斥锁（同步版本，供 Worker 线程或同步兼容调用使用；同样支持空锁与过期锁回收）
 */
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

/**
 * 流式分块读取大型账本 JSON（如 pricing_ledger_v1.json）：
 * 以 1 MiB 滑动缓冲顺序解析顶层元数据与 `calls` 中的每条独立记录，
 * 避免对百 MB 文件一次性调用 readFileSync('utf8') 在 V8 large_object_space 分配巨型连续字符串。
 */
/**
 * 以 UTF-8 字节流方式逐条遍历大型账本 JSON 中的 calls 映射，不把整份账本常驻内存。
 * 回调签名：onCall(callKey, parsedCall, byteStart, byteEnd)
 */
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
    if (first === 34) { // '"'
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
    if (first === 123 || first === 91) { // '{' or '['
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
    const meta = { totalCalls: 0, hasCalls: false };
    expectByte(123); // '{'
    let firstTop = true;
    while (true) {
      const ch = peekByte();
      if (ch === 125) { // '}'
        pos++;
        break;
      }
      if (!firstTop) {
        expectByte(44); // ','
      }
      firstTop = false;
      const topKey = readJsonStringLiteral();
      expectByte(58); // ':'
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
          const parsedEntry = JSON.parse(raw);
          meta.totalCalls += 1;
          if (typeof onCall === 'function') {
            onCall(callKey, parsedEntry, byteStart, byteEnd);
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

/**
 * 按字节区间从大型账本文件中按需读取指定记录切片，自动合并相邻区间减少系统调用。
 */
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
          if (parsed && typeof parsed === 'object') out.push(parsed);
        } catch { }
      }
    }
  } finally {
    try { fsImpl.closeSync(fd); } catch { }
  }
  return out;
}

/**
 * 计算文件快速指纹（size + mtimeMs + 头尾各 32KB SHA256），耗时低于 1ms，用于校验侧边索引。
 */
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

/**
 * 安全清理账本目录下确认无进程占用且比正式账本旧的遗留 .pricing_ledger_v1.json.*.tmp 临时文件。
 */
function cleanupStaleLedgerTempFiles(targetDir, options = {}) {
  const fsImpl = options.fs || fs;
  const rawMinAge = parseStorageFiniteNum(options.minAgeMs);
  const minAgeMs = (rawMinAge !== null && rawMinAge >= 0) ? rawMinAge : 60000;
  const result = { ok: true, skippedReason: null, removed: [], kept: [], totalFreedBytes: 0 };
  if (!targetDir || typeof targetDir !== 'string') {
    return { ...result, ok: false, skippedReason: 'invalid_dir' };
  }
  const dir = path.resolve(targetDir);
  const ledgerPath = path.join(dir, 'pricing_ledger_v1.json');
  const lockPath = path.join(dir, '.pricing_ledger_v1.json.lock');
  let ledgerSt = null;
  try {
    if (!fsImpl.existsSync(ledgerPath)) {
      return { ...result, skippedReason: 'ledger_missing' };
    }
    ledgerSt = fsImpl.statSync(ledgerPath);
    if (!ledgerSt.isFile() || ledgerSt.size <= 0) {
      return { ...result, skippedReason: 'ledger_invalid' };
    }
  } catch {
    return { ...result, skippedReason: 'ledger_stat_failed' };
  }

  // 若存在活跃写锁则跳过清理，避免干扰正在进行的原子写盘
  try {
    if (fsImpl.existsSync(lockPath)) {
      const lockSt = fsImpl.statSync(lockPath);
      const lockAge = Date.now() - (lockSt.mtimeMs || 0);
      let lockActive = lockAge < 60000;
      try {
        const meta = parseLockFileMetadata(fsImpl.readFileSync(lockPath, 'utf8'));
        if (meta && Number.isInteger(meta.pid) && meta.pid > 0) {
          try {
            process.kill(meta.pid, 0);
            lockActive = true;
          } catch {
            lockActive = lockAge < 15000;
          }
        }
      } catch { }
      if (lockActive) {
        return { ...result, skippedReason: 'lock_active' };
      }
    }
  } catch { }

  const tmpPattern = /^\.pricing_ledger_v1\.json\.(\d+)\.\d+\.[0-9a-f]+\.tmp$/i;
  let names = [];
  try {
    names = fsImpl.readdirSync(dir);
  } catch {
    return { ...result, ok: false, skippedReason: 'readdir_failed' };
  }

  const nowMs = Date.now();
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
      // 仅清理严格早于正式账本且超过安全缓冲期的文件
      if (!(lst.mtimeMs < ledgerSt.mtimeMs)) {
        result.kept.push({ name, reason: 'not_older_than_ledger', size: lst.size });
        continue;
      }
      if ((nowMs - lst.mtimeMs) < minAgeMs) {
        result.kept.push({ name, reason: 'too_recent', size: lst.size });
        continue;
      }
      const tmpPid = Number(m[1]);
      if (Number.isInteger(tmpPid) && tmpPid === process.pid) {
        result.kept.push({ name, reason: 'current_process_pid', size: lst.size });
        continue;
      }
      // 检测目标文件未被其他进程独占打开（Windows 占用的文件 unlink 会报错并安全跳过）
      fsImpl.unlinkSync(fullPath);
      result.removed.push({ name, path: fullPath, size: lst.size, mtimeMs: Math.trunc(lst.mtimeMs) });
      result.totalFreedBytes += lst.size;
    } catch (err) {
      result.kept.push({ name, reason: err?.code || 'unlink_failed' });
    }
  }
  return result;
}

/**
 * 安全探测指定 PID 对应进程是否仍存活。
 * 当前进程返回 true；process.kill(pid, 0) 抛出 ESRCH 时确认已退出返回 false；
 * 成功或抛出 EPERM 等权限错误时一律保守视为存活。
 */
function isProcessAliveSafe(pid) {
  const num = Number(pid);
  if (!Number.isInteger(num) || num <= 0) return false;
  if (num === process.pid) return true;
  try {
    process.kill(num, 0);
    return true;
  } catch (err) {
    if (err && err.code === 'ESRCH') return false;
    return true;
  }
}

/**
 * 全目录安全清扫插件自身遗留的死进程孤儿 .tmp 文件（覆盖 agDir 根目录缓存/账本 .tmp 与 account_ledgers/ 分片 .tmp）。
 * 严格保护：非普通文件/符号链接、未超过安全缓冲期（默认 60s）的文件、所属 PID 仍存活的临时文件以及所有正式 .json/.sqlite 文件。
 */
function cleanupStalePluginDataTempFiles(agDir, options = {}) {
  const fsImpl = options.fs || fs;
  const rawMinAge = parseStorageFiniteNum(options.minAgeMs);
  const minAgeMs = (rawMinAge !== null && rawMinAge >= 0) ? rawMinAge : 60000;
  const nowMs = Number.isFinite(options.nowMs) ? options.nowMs : Date.now();
  const isAliveFn = typeof options.isProcessAlive === 'function' ? options.isProcessAlive : isProcessAliveSafe;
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
        if ((nowMs - (lst.mtimeMs || 0)) < minAgeMs) {
          result.kept.push({ scope: target.scope, name, reason: 'too_recent', size: lst.size });
          continue;
        }
        const tmpPid = Number(m[1]);
        if (isAliveFn(tmpPid)) {
          result.kept.push({ scope: target.scope, name, reason: 'process_alive', pid: tmpPid, size: lst.size });
          continue;
        }
        fsImpl.unlinkSync(fullPath);
        result.removed.push({
          scope: target.scope,
          name,
          path: fullPath,
          pid: tmpPid,
          size: lst.size,
          mtimeMs: Math.trunc(lst.mtimeMs || 0)
        });
        result.totalFreedBytes += lst.size;
      } catch (err) {
        result.kept.push({ scope: target.scope, name, reason: err?.code || 'unlink_failed' });
      }
    }
  }
  return result;
}

/**
 * 安全清扫指定目录下由 safeWriteJsonSync 产生的超龄孤儿临时文件：
 * 仅严格匹配 .<baseName>.<pid>.<timestamp>.<hex8>.tmp 格式的普通文件，
 * 当文件年龄 nowMs - stat.mtimeMs >= maxAgeMs（默认 15 分钟）且对应 pid 已退出（或年龄 >= 60 分钟）时执行安全 unlinkSync，
 * 忽略瞬态错误并返回 { scanned, removed, skipped }，绝不触碰非匹配文件、符号链接或任何子目录。
 */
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
    if (k === 'totalCalls' || k === 'hasCalls' || k === 'fileSize') continue;
    result[k] = v;
  }
  if (meta.hasCalls) {
    result.calls = plainCalls;
  }
  return result;
}

/**
 * 流式分块原子写入大型 Map JSON 文件（如 pricing_ledger_v1.json / account_ledgers/*.json）：
 * 每批仅序列化 256 条记录写入临时文件，完全避免对百 MB 对象执行单次 JSON.stringify
 * 以及重复两次全量 readFileSync + JSON.parse 造成的 V8 OOM 与写锁超时。
 */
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

  // 轻量替换前校验：核对首尾结构边界与文件大小（避免再次将百 MB 全量读入 V8 堆）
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

  // 原子重命名替换（支持 Windows 瞬态锁短退避重试）
  try {
    renameFileWithTransientRetrySync(fsImpl, tmpPath, resolved, options);
  } catch (renameErr) {
    unlinkTempWithDeferredRetry(fsImpl, tmpPath);
    return { ok: false, phase: 'rename', ...(renameErr?.code ? { code: renameErr.code } : {}), error: renameErr?.message || '重命名替换目标文件失败', path: resolved };
  }

  // 轻量替换后校验：确认目标文件存在且字节数与落盘字节数一致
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

// One plugin-owned global rule. Never rewrite a user's other rule files.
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

// Expose display names only; never send server commands, arguments or environment.
async function getConnectorNames(home = require('os').homedir()) {
  const file = path.join(home, '.gemini', 'config', 'mcp_config.json');
  try {
    const raw = await fs.promises.readFile(file, 'utf8');
    // 剥离 UTF-8 BOM 后若无内容，视作尚未配置连接器而非文件损坏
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

// Opt-in workspace rules are consumed by the native Antigravity prompt loader.
// Exactly one of the active rule and its parked copy owns the notes at a time.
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
// A list heading grants scope only to its following Markdown items.
function projectMemoryCandidates(input) {
  const preference=/^(?:请(?:帮我)?记住|记住|以后|今后|在这个项目|这个项目(?:里|中|默认)|本项目|项目约定|我的偏好|remember\b|for this project\b|in this project\b|we (?:always|prefer|decided)\b|i prefer\b|always use\b)/i;
  const listHeader=/^(?:(?:请(?:帮我)?)?记住|(?:以下(?:是|为))?.*(?:长期约定|项目约定|长期偏好)|(?:please )?remember\b|(?:long.term|project) (?:conventions|preferences|rules)\b).*[:：]$/i;
  const temporary=/(?:不要记住|不要保存|仅限本轮|只(?:在|限)本次|仅供本次|本轮临时|do not (?:remember|save)|this (?:turn|demo) only)/i;
  const sensitive=/(?:api.?key|password|secret|bearer |token\s*[:=]|密码|密钥|私钥|https?:\/\/\S+\?)/i;
  const result=[];
  let inCode=false, inList=false;
  for (const raw of input.split(/\r?\n/)) {
    const line=raw.trim();
    if (/^(?:~~~|\x60\x60\x60)/.test(line)) {inCode=!inCode;inList=false;continue;}
    if (inCode || !line) continue;
    const item=/^(?:[-*+]|\d{1,3}[.)、])\s*(\S.*)$/.exec(line);
    if (!item) {
      inList=listHeader.test(line) && !temporary.test(line) && !sensitive.test(line);
      if(inList)continue;
    }
    const value=(item?item[1]:line).replace(/([。！？.!?])\s*(?:只(?:需)?回复|请(?:只|简单)回复|不要调用工具|just (?:reply|respond)|reply only).*$/iu,'$1').trim();
    if ((item && inList || preference.test(value)) && value.length>=5 && value.length<=420 && !sensitive.test(value) && !temporary.test(value))result.push(value);
  }
  return result;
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
      if (!enabled && !paused) return { enabled, data: { since: 0, notes: [], removed: [] } };
      if (fs.statSync(file).size > 192 * 1024) throw Error('conflict');
      const raw = fs.readFileSync(file, 'utf8');
      if (!raw.startsWith(PROJECT_MEMORY_HEADER)) throw Error('conflict');
      const end = raw.indexOf(' -->\n', PROJECT_MEMORY_HEADER.length);
      if (end < 0) throw Error('conflict');
      const data = JSON.parse(raw.slice(PROJECT_MEMORY_HEADER.length, end));
      if (!Array.isArray(data.notes) || !Array.isArray(data.removed)) throw Error('conflict');
      if (data.format === 2 || data.format === 3) {
        const body = raw.slice(end + ' -->\n'.length);
        const prefix = [rulePrompt, oldPrompt, legacyPrompt].find(candidate => body.startsWith(candidate));
        if (!prefix) throw Error('conflict');
        let offset = prefix.length;
        data.notes = data.notes.map(note => {
          if (!Number.isInteger(note.size) || note.size < 1 || note.size > 600 || body.slice(offset, offset + 2) !== '- ') throw Error('conflict');
          const start = offset + 2;
          offset = start + note.size + 1;
          if (body[offset - 1] !== '\n') throw Error('conflict');
          return { id:note.id, at:note.at, text:body.slice(start, offset - 1) };
        });
        if (offset !== body.length) {
          // Older prompts invited the agent to append the same bullet list before collection.
          // Reconcile only an exact echo of this user's preferences; preserve unrelated edits.
          const allowed = new Set((request.action === 'capture' ? request.turns : []).flatMap(t =>
            t.at >= data.since && typeof t.text === 'string' ? projectMemoryCandidates(t.text) : []));
          const lines = body.slice(offset).trim().split(/\r?\n/).map(line => line.trim()).filter(Boolean);
          const items = lines.filter(line => !/^#{1,6}\s/.test(line));
          if (!items.length || !items.every(line => /^[-*]\s+/.test(line) && allowed.has(line.replace(/^[-*]\s+/,'')))) throw Error('conflict');
        }
      }
      return { enabled, data };
    }
    function result(state) {
      const notes = state.enabled ? state.data.notes.map(note => ({...note, source:'chat', path:active})) : [];
      if (state.enabled && checked(agentFolder, true)) {
        for (const name of fs.readdirSync(agentFolder)) {
          const note = readAgentMemoryNote(agentFolder, name);
          if (note) notes.push(note);
        }
      }
      return { ok: true, project: path.basename(workspace), workspacePath:workspace, enabled: state.enabled, notes };
    }
    function write(file, data) {
      checked(dir, true);
      checked(rules, true);
      checked(file, false);
      const index = { format: 3, since: data.since, removed: data.removed, notes: data.notes.map(n => ({id:n.id, at:n.at, size:n.text.length})) };
      const meta = JSON.stringify(index).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e');
      const content = PROJECT_MEMORY_HEADER + meta + ' -->\n' + rulePrompt + data.notes.map(n => '- ' + n.text + '\n').join('');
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
        write(active, data);
      }
      if (request.action === 'read') return result(state);
      if (request.action === 'toggle' && typeof request.enabled === 'boolean') {
        if (state.enabled !== request.enabled) {
          if (request.enabled) {
            fs.mkdirSync(rules, { recursive: true });
            checked(agentFolder, true);
            fs.mkdirSync(agentFolder, { recursive:true });
            data.since = Date.now();
            write(parked, data);
            renameFileWithTransientRetrySync(fs, parked, active);
          } else renameFileWithTransientRetrySync(fs, active, parked);
          state.enabled = request.enabled;
        }
      } else if (request.action === 'capture') {
        if (!state.enabled) return { ok: true };
        let changed = false;
        for (const turn of request.turns) {
          if (!(turn.at >= data.since) || typeof turn.text !== 'string') continue;
          for (const text of projectMemoryCandidates(turn.text)) {
            const id = crypto.createHash('sha256').update(text.normalize('NFC')).digest('hex').slice(0, 24);
            if (data.removed.includes(id) || data.notes.some(n => n.id === id) || data.notes.length >= 30) continue;
            data.notes.push({ id, text, at: turn.at });
            changed = true;
          }
        }
        if (changed) write(active, data);
        if (request.quiet) return {ok:true};
      } else if (state.enabled && ['edit', 'delete'].includes(request.action)) {
        if (typeof request.id === 'string' && request.id.startsWith(AGENT_NOTE_PREFIX)) {
          if (!checked(agentFolder, true)) return {ok:false, code:'conflict'};
          const note = readAgentMemoryNote(agentFolder, request.id.slice(AGENT_NOTE_PREFIX.length));
          if (!note || note.text !== request.previous) return {ok:false, code:'conflict'};
          if (request.action === 'delete') fs.unlinkSync(note.path);
          else {
            if (typeof request.text !== 'string' || !request.text.trim() || Buffer.byteLength(request.text) > AGENT_NOTE_MAX_BYTES) return {ok:false, code:'invalid'};
            const temp = path.join(agentFolder, '.' + crypto.randomUUID() + '.tmp');
            try {
              fs.writeFileSync(temp, request.text, {flag:'wx', mode:0o600});
              renameFileWithTransientRetrySync(fs, temp, note.path);
            } finally { fs.rmSync(temp,{force:true}); }
          }
          return result(state);
        }
        const index = data.notes.findIndex(n => n.id === request.id);
        if (index < 0 || data.notes[index].text !== request.previous) return { ok: false, code: 'conflict' };
        if (request.action === 'delete') {
          data.removed = [...data.removed.slice(-511), request.id];
          data.notes.splice(index, 1);
        } else {
          if (typeof request.text !== 'string' || !request.text.trim() || request.text.length > 600) return { ok: false, code: 'invalid' };
          data.notes[index].text = request.text.trim();
        }
        write(active, data);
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

function isSqliteBusyError(err) {
  if (!err) return false;
  const code = String(err.code || err.errcode || '').toUpperCase();
  const msg = String(err.message || '').toLowerCase();
  return code === 'SQLITE_BUSY'
    || code === 'SQLITE_LOCKED'
    || msg.includes('database is locked')
    || msg.includes('database table is locked')
    || msg.includes('sqlite_busy');
}

function runWithSqliteBusyRetry(fn, maxAttempts = 5) {
  let attempt = 0;
  while (true) {
    attempt += 1;
    try {
      return fn();
    } catch (err) {
      if (!isSqliteBusyError(err) || attempt >= maxAttempts) throw err;
      sleepSyncMs(Math.min(200, 20 * Math.pow(2, attempt - 1)));
    }
  }
}

function extractSqliteCallRowColumns(callKey, callObj) {
  const c = (callObj && typeof callObj === 'object') ? callObj : {};
  const responseId = typeof c.responseId === 'string' && c.responseId.trim() ? c.responseId.trim() : null;
  const cascadeIdLower = typeof c.cascadeId === 'string' && c.cascadeId.trim() ? c.cascadeId.trim().toLowerCase() : null;
  const rawStep = c.stepIndex;
  const stepNum = (rawStep !== null && rawStep !== undefined && typeof rawStep !== 'boolean' && rawStep !== '')
    ? Number(rawStep)
    : NaN;
  const stepIndex = Number.isInteger(stepNum) && stepNum >= 0 ? stepNum : null;
  const rawSource = typeof c.source === 'string' ? c.source.trim().toLowerCase() : '';
  const source = rawSource === 'cli' ? 'cli' : 'desktop';
  const accountScopeKey = typeof c.accountScopeKey === 'string' && c.accountScopeKey.trim() ? c.accountScopeKey.trim() : null;
  const date = typeof c.date === 'string' && c.date.trim() ? c.date.trim() : '';
  let ts = 0;
  for (const cand of [c.timestamp, c.timestampMs, c.tsMs, c.recordedAtMs]) {
    if (cand === null || cand === undefined || typeof cand === 'boolean' || cand === '') continue;
    const n = Number(cand);
    if (Number.isFinite(n) && n > 0) {
      ts = n < 1e11 ? n * 1000 : n;
      break;
    }
  }
  if (!Number.isFinite(ts) || ts <= 0) {
    const parsed = c.created_at ? Date.parse(c.created_at) : (c.createdAt ? Date.parse(c.createdAt) : (date ? Date.parse(date) : 0));
    ts = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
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
    Math.trunc(ts),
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

// The pricing ledger can already be at schema version 1 on upgrade. Run the
// idempotent DDL on writer opens even when JSON migration is already complete.
// A read-only query must never bootstrap or change a user's pricing storage.
function withPricingDatabaseSync(ledgerJsonPath, readOnly, action) {
  const DatabaseSync = getStorageDatabaseSync();
  if (!DatabaseSync) return { ok: false, reason: 'sqlite_unavailable' };
  const sqlitePath = getPricingLedgerSqlitePath(ledgerJsonPath);
  if (!readOnly) {
    const ready = ensureSqliteLedgerMigratedSync(ledgerJsonPath, { force: true });
    if (!ready.ok) return { ok: false, reason: ready.reason || 'migration_failed' };
  } else if (!fs.existsSync(sqlitePath)) {
    return { ok: false, reason: 'no_ledger' };
  }
  return runWithSqliteBusyRetry(() => {
    const db = new DatabaseSync(sqlitePath, { readOnly });
    try {
      db.exec('PRAGMA busy_timeout = 5000;');
      if (!readOnly) initLedgerSqliteSchema(db);
      db.exec(readOnly ? 'BEGIN' : 'BEGIN IMMEDIATE');
      try {
        const result = action(db);
        db.exec('COMMIT');
        if (!readOnly) bumpSqliteWriteEpoch(sqlitePath);
        return result;
      } catch (err) {
        try { db.exec('ROLLBACK'); } catch { }
        throw err;
      }
    } finally { db.close(); }
  });
}

function readLedgerSqliteMetaMap(db) {
  const meta = Object.create(null);
  try {
    const rows = db.prepare('SELECT key, value FROM ledger_meta').all();
    for (let i = 0; i < rows.length; i++) {
      meta[rows[i].key] = rows[i].value;
    }
  } catch { }
  return meta;
}

function isEmptyLedgerField(val) {
  return val === undefined || val === null || val === '';
}

function mergeExternalJsonCallRecord(existingObj, incomingObj) {
  if (!incomingObj || typeof incomingObj !== 'object') {
    return { merged: existingObj, changed: false };
  }
  if (!existingObj || typeof existingObj !== 'object') {
    return { merged: incomingObj, changed: true };
  }
  const merged = { ...existingObj };
  let changed = false;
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
    if (isEmptyLedgerField(incVal)) continue;
    const curVal = merged[key];
    if (isEmptyLedgerField(curVal)) {
      merged[key] = incVal;
      changed = true;
    } else if (typeof incVal === 'number' && Number.isFinite(incVal) && incVal > 0 && curVal === 0) {
      merged[key] = incVal;
      changed = true;
    } else if (existingUnattributed && incomingAttributed && (key === 'accountAttributionConfidence' || key === 'attributionRepairVersion')) {
      if (curVal !== incVal) {
        merged[key] = incVal;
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
  const DatabaseSync = getStorageDatabaseSync();
  if (!DatabaseSync || options.fs) {
    return { ok: false, available: false, reason: 'sqlite_unavailable' };
  }
  const resolvedJson = path.resolve(ledgerJsonPath);
  const sqlitePath = getPricingLedgerSqlitePath(resolvedJson);
  const parsedMinBytes = parseStorageFiniteNum(options.minBytes);
  const minBytes = parsedMinBytes !== null && parsedMinBytes >= 0 ? parsedMinBytes : (2 * 1024 * 1024);

  let jsonSt = null;
  try {
    if (fs.existsSync(resolvedJson)) {
      const st = fs.statSync(resolvedJson);
      if (st.isFile()) jsonSt = st;
    }
  } catch { }

  if (fs.existsSync(sqlitePath)) {
    let needsExternalJsonSync = false;
    try {
      const db = new DatabaseSync(sqlitePath, { readOnly: true });
      try {
        db.exec('PRAGMA busy_timeout = 5000;');
        const meta = readLedgerSqliteMetaMap(db);
        if (meta.schema_version === '1') {
          if (
            !options.readOnly
            && jsonSt
            && (
              String(jsonSt.size) !== meta.migrated_from_json_size
              || String(Math.trunc(jsonSt.mtimeMs)) !== meta.migrated_from_json_mtime_ms
            )
          ) {
            needsExternalJsonSync = true;
          } else {
            return { ok: true, available: true, sqlitePath, migrated: false, alreadyReady: true };
          }
        }
      } finally {
        try { db.close(); } catch { }
      }
    } catch { }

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
        });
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
    });
  } catch (err) {
    return { ok: false, available: true, sqlitePath, error: err?.message || 'sqlite_migrate_failed' };
  }
}

function readSqliteLedgerFileAllSync(sqlitePath) {
  const DatabaseSync = getStorageDatabaseSync();
  if (!DatabaseSync || !sqlitePath || !fs.existsSync(sqlitePath)) return null;
  let db = null;
  try {
    db = new DatabaseSync(sqlitePath, { readOnly: true });
    db.exec('PRAGMA busy_timeout = 5000;');
    const meta = readLedgerSqliteMetaMap(db);
    if (meta.schema_version !== '1') return null;
    const calls = {};
    const stmt = db.prepare('SELECT call_key, payload FROM calls');
    for (const row of stmt.iterate()) {
      const k = row.call_key;
      if (!k || k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      try {
        calls[k] = JSON.parse(row.payload);
      } catch { }
    }
    return {
      version: meta.version || '1.0.0',
      updatedAt: meta.updatedAt || '',
      calls
    };
  } catch {
    return null;
  } finally {
    if (db) { try { db.close(); } catch { } }
  }
}

/**
 * 流式迭代 SQLite 账本（支持热库 + 冷归档合并去重，热库优先），
 * 避免对数万条历史调用先构造巨型 JS 字典再拷贝，直接 O(1) 堆内存完成账号/周期聚合。
 */
function forEachSqliteLedgerCallSync(ledgerJsonPath, onCall, options = {}) {
  const DatabaseSync = getStorageDatabaseSync();
  if (!DatabaseSync || typeof onCall !== 'function') return { ok: false, scanned: 0 };
  const hotPath = options.includeHot !== false ? getPricingLedgerSqlitePath(ledgerJsonPath) : '';
  const coldPath = options.includeColdArchive !== false ? getPricingLedgerColdArchivePath(ledgerJsonPath) : '';
  const hasHot = Boolean(hotPath && fs.existsSync(hotPath));
  const hasCold = Boolean(coldPath && fs.existsSync(coldPath));
  if (!hasHot && !hasCold) return { ok: false, scanned: 0 };

  const seenKeys = hasHot && hasCold ? new Set() : null;
  let scanned = 0;
  let hotOk = false;
  let coldOk = false;

  const streamOneFile = (dbPath, isHot) => {
    let db = null;
    try {
      const opened = runWithSqliteBusyRetry(() => {
        const conn = new DatabaseSync(dbPath, { readOnly: true });
        try {
          conn.exec('PRAGMA busy_timeout = 5000;');
          const meta = readLedgerSqliteMetaMap(conn);
          if (meta.schema_version !== '1') {
            try { conn.close(); } catch { }
            return null;
          }
          const stmt = conn.prepare('SELECT call_key, payload FROM calls');
          return { conn, stmt };
        } catch (err) {
          try { conn.close(); } catch { }
          throw err;
        }
      });
      if (!opened) return false;
      db = opened.conn;
      for (const row of opened.stmt.iterate()) {
        const k = row.call_key;
        if (!k || k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
        if (seenKeys) {
          if (isHot) {
            seenKeys.add(k);
          } else if (seenKeys.has(k)) {
            continue;
          }
        }
        try {
          const parsed = JSON.parse(row.payload);
          if (parsed && typeof parsed === 'object') {
            onCall(parsed, k, isHot ? 'hot' : 'cold');
            scanned += 1;
          }
        } catch { }
      }
      return true;
    } catch {
      return false;
    } finally {
      if (db) { try { db.close(); } catch { } }
    }
  };

  if (hasHot) hotOk = streamOneFile(hotPath, true);
  // 若调用方要求必须命中热库（如热+冷一体化路径），热库缺失或损坏时立即中止，避免提前回调冷归档造成外层回退 JSON 时重复计数
  if (options.requireHot && !hotOk) {
    return { ok: false, hotOk: false, coldOk: false, scanned };
  }
  if (hasCold) coldOk = streamOneFile(coldPath, false);
  return { ok: hotOk || coldOk, hotOk, coldOk, scanned };
}

/**
 * 流式迭代 SQLite 热账本，支持 SQL 层下推未计价过滤（COALESCE(json_extract(payload, '$.isPriced'), 0) != 1），
 * 让重定价与归属修复以 O(1) 堆内存完成扫描，不再触发全表反序列化。
 */
function forEachSqliteLedgerHotCallsSync(ledgerJsonPath, optionsOrCb, maybeOnCall) {
  const options = typeof optionsOrCb === 'function' ? {} : (optionsOrCb && typeof optionsOrCb === 'object' ? optionsOrCb : {});
  const onCall = typeof optionsOrCb === 'function' ? optionsOrCb : maybeOnCall;
  const DatabaseSync = getStorageDatabaseSync();
  if (!DatabaseSync || typeof onCall !== 'function') return { ok: false, scanned: 0 };
  const hotPath = getPricingLedgerSqlitePath(ledgerJsonPath);
  if (!hotPath || !fs.existsSync(hotPath)) return { ok: false, scanned: 0 };

  let db = null;
  let scanned = 0;
  try {
    const sql = options.unpricedOnly
      ? "SELECT call_key, payload FROM calls WHERE COALESCE(json_extract(payload, '$.isPriced'), 0) != 1"
      : 'SELECT call_key, payload FROM calls';
    const opened = runWithSqliteBusyRetry(() => {
      const conn = new DatabaseSync(hotPath, { readOnly: true });
      try {
        conn.exec('PRAGMA busy_timeout = 5000;');
        const meta = readLedgerSqliteMetaMap(conn);
        if (meta.schema_version !== '1') {
          try { conn.close(); } catch { }
          return null;
        }
        const stmt = conn.prepare(sql);
        return { conn, meta, stmt };
      } catch (err) {
        try { conn.close(); } catch { }
        throw err;
      }
    });
    if (!opened) return { ok: false, scanned: 0 };
    db = opened.conn;
    const { meta, stmt } = opened;
    for (const row of stmt.iterate()) {
      const k = row.call_key;
      if (!k || k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      let parsed = null;
      try {
        parsed = JSON.parse(row.payload);
      } catch { }
      if (!parsed || typeof parsed !== 'object') continue;
      scanned += 1;
      onCall(parsed, k);
    }
    return {
      ok: true,
      scanned,
      version: meta.version || '1.0.0',
      updatedAt: meta.updatedAt || '',
      sqlitePath: hotPath
    };
  } catch (err) {
    return { ok: false, scanned, error: err?.message || 'sqlite_hot_stream_failed' };
  } finally {
    if (db) { try { db.close(); } catch { } }
  }
}

/**
 * 按账号与毫秒时间窗 SQL 下推流式迭代 SQLite 账本（自动融合热库 + 冷归档，热库优先去重）。
 * 兼容旧版未填充 timestamp 列的遗留行（OR timestamp IS NULL），确保零漏单且大账本窗口查询 O(K) 耗时与 O(1) 堆内存。
 */
function forEachSqliteLedgerCallsInWindowSync(ledgerJsonPath, query = {}, onCall) {
  const DatabaseSync = getStorageDatabaseSync();
  if (!DatabaseSync || typeof onCall !== 'function') return { ok: false, scanned: 0 };
  const hotPath = query.includeHot !== false ? getPricingLedgerSqlitePath(ledgerJsonPath) : '';
  const coldPath = query.includeColdArchive !== false ? getPricingLedgerColdArchivePath(ledgerJsonPath) : '';
  const hasHot = Boolean(hotPath && fs.existsSync(hotPath));
  const hasCold = Boolean(coldPath && fs.existsSync(coldPath));
  if (!hasHot && !hasCold) return { ok: false, scanned: 0 };

  const scopeKey = query.accountScopeKey ? String(query.accountScopeKey).trim() : '';
  const parsedStartMs = normalizeStoragePosMs(query.startMs);
  const parsedEndMs = normalizeStoragePosMs(query.endMs);
  const hasStart = parsedStartMs !== null;
  const hasEnd = parsedEndMs !== null;
  const startMs = hasStart ? Math.floor(parsedStartMs) : 0;
  const endMs = hasEnd ? Math.ceil(parsedEndMs) : Number.MAX_SAFE_INTEGER;
  const seenKeys = hasHot && hasCold ? new Set() : null;
  let scanned = 0;
  let hotOk = false;
  let coldOk = false;

  const streamWindowFromFile = (dbPath, isHot) => {
    let db = null;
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
        // 拆成互斥 UNION ALL 段落，让 SQLite 完整命中 idx_calls_account_ts (account_scope_key, timestamp) 双列 B-Tree 范围裁剪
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

      const opened = runWithSqliteBusyRetry(() => {
        const conn = new DatabaseSync(dbPath, { readOnly: true });
        try {
          conn.exec('PRAGMA busy_timeout = 5000;');
          const meta = readLedgerSqliteMetaMap(conn);
          if (meta.schema_version !== '1') {
            try { conn.close(); } catch { }
            return null;
          }
          const stmt = conn.prepare(sql);
          return { conn, stmt };
        } catch (err) {
          try { conn.close(); } catch { }
          throw err;
        }
      });
      if (!opened) return false;
      db = opened.conn;
      const iter = params.length > 0 ? opened.stmt.iterate(...params) : opened.stmt.iterate();
      for (const row of iter) {
        const k = row.call_key;
        if (!k || k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
        if (seenKeys) {
          if (isHot) seenKeys.add(k);
          else if (seenKeys.has(k)) continue;
        }
        let parsed = null;
        try {
          parsed = JSON.parse(row.payload);
        } catch { }
        if (!parsed || typeof parsed !== 'object') continue;
        scanned += 1;
        onCall(parsed, k, isHot ? 'hot' : 'cold');
      }
      return true;
    } catch {
      return false;
    } finally {
      if (db) { try { db.close(); } catch { } }
    }
  };

  if (hasHot) hotOk = streamWindowFromFile(hotPath, true);
  if (query.requireHot && !hotOk) {
    return { ok: false, hotOk: false, coldOk: false, scanned };
  }
  if (hasCold) coldOk = streamWindowFromFile(coldPath, false);

  return {
    ok: hotOk || coldOk,
    hotOk,
    coldOk,
    scanned
  };
}

/**
 * 按来源（如 'cli' / 'desktop'）SQL 下推流式迭代 SQLite 账本，
 * 避免 CLI 监控轮询把数万条桌面调用全量反序列化到堆内存。
 */
function forEachSqliteLedgerCallsBySourceSync(ledgerJsonPath, sourceValue, onCall, options = {}) {
  const DatabaseSync = getStorageDatabaseSync();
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
    let db = null;
    try {
      const sourceCandidates = Array.from(new Set([
        cleanSource,
        cleanSource.toUpperCase(),
        cleanSource.charAt(0).toUpperCase() + cleanSource.slice(1)
      ]));
      // 使用 IN 列表替代 LOWER(source) = ?，使 SQLite 走 idx_calls_source 索引下推避免数万行全表扫描
      const srcPlaceholders = sourceCandidates.map(() => '?').join(',');
      const sql = `SELECT call_key, payload FROM calls WHERE source IN (${srcPlaceholders})`;
      const opened = runWithSqliteBusyRetry(() => {
        const conn = new DatabaseSync(dbPath, { readOnly: true });
        try {
          conn.exec('PRAGMA busy_timeout = 5000;');
          const meta = readLedgerSqliteMetaMap(conn);
          if (meta.schema_version !== '1') {
            try { conn.close(); } catch { }
            return null;
          }
          const stmt = conn.prepare(sql);
          return { conn, stmt };
        } catch (err) {
          try { conn.close(); } catch { }
          throw err;
        }
      });
      if (!opened) return false;
      db = opened.conn;
      for (const row of opened.stmt.iterate(...sourceCandidates)) {
        const k = row.call_key;
        if (!k || k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
        if (seenKeys) {
          if (isHot) seenKeys.add(k);
          else if (seenKeys.has(k)) continue;
        }
        let parsed = null;
        try {
          parsed = JSON.parse(row.payload);
        } catch { }
        if (!parsed || typeof parsed !== 'object') continue;
        scanned += 1;
        onCall(parsed, k, isHot ? 'hot' : 'cold');
      }
      return true;
    } catch {
      return false;
    } finally {
      if (db) { try { db.close(); } catch { } }
    }
  };

  if (hasHot) hotOk = streamBySource(hotPath, true);
  if (options.requireHot && !hotOk) {
    return { ok: false, hotOk: false, coldOk: false, scanned };
  }
  if (hasCold) coldOk = streamBySource(coldPath, false);
  return { ok: hotOk || coldOk, hotOk, coldOk, scanned };
}

function readSqliteLedgerAllSync(ledgerJsonPath) {
  return readSqliteLedgerFileAllSync(getPricingLedgerSqlitePath(ledgerJsonPath));
}

function readSqliteColdArchiveAllSync(ledgerJsonPath) {
  return readSqliteLedgerFileAllSync(getPricingLedgerColdArchivePath(ledgerJsonPath));
}

function lookupSqliteLedgerCallsSync(ledgerJsonPath, query = {}) {
  const DatabaseSync = getStorageDatabaseSync();
  const sqlitePath = getPricingLedgerSqlitePath(ledgerJsonPath);
  if (!DatabaseSync || !sqlitePath || !fs.existsSync(sqlitePath)) return null;
  try {
    return runWithSqliteBusyRetry(() => {
      let db = null;
      try {
        db = new DatabaseSync(sqlitePath, { readOnly: true });
        db.exec('PRAGMA busy_timeout = 5000;');
        const meta = readLedgerSqliteMetaMap(db);
        if (meta.schema_version !== '1') return null;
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
        return {
          ok: true,
          version: meta.version || '1.0.0',
          updatedAt: meta.updatedAt || '',
          totalCalls: Number(countRow?.cnt || 0),
          calls: matched
        };
      } finally {
        if (db) { try { db.close(); } catch { } }
      }
    });
  } catch {
    return null;
  }
}

function upsertSqliteLedgerCallsSync(ledgerJsonPath, changes = {}) {
  const DatabaseSync = getStorageDatabaseSync();
  const sqlitePath = getPricingLedgerSqlitePath(ledgerJsonPath);
  if (!DatabaseSync || !sqlitePath) return { ok: false, error: 'sqlite_unavailable' };
  const dir = path.dirname(sqlitePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  try {
    return runWithSqliteBusyRetry(() => {
      const db = new DatabaseSync(sqlitePath);
      try {
        initLedgerSqliteSchema(db);
        const upserts = Array.isArray(changes.upserts) ? changes.upserts : [];
        const deletes = Array.isArray(changes.deletes) ? changes.deletes : [];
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
          if (changes.version) metaStmt.run('version', String(changes.version));
          if (changes.updatedAt) metaStmt.run('updatedAt', String(changes.updatedAt));
          db.exec('COMMIT');
        } catch (txErr) {
          try { db.exec('ROLLBACK'); } catch { }
          throw txErr;
        }
        bumpSqliteWriteEpoch(sqlitePath);
        return { ok: true, sqlitePath, upserted: upserts.length, deleted: deletes.length };
      } finally {
        try { db.close(); } catch { }
      }
    });
  } catch (err) {
    return { ok: false, sqlitePath, error: err?.message || 'sqlite_upsert_failed', code: err?.code };
  }
}

function writeSqliteLedgerAllSync(ledgerJsonPath, ledger = {}) {
  const DatabaseSync = getStorageDatabaseSync();
  const sqlitePath = getPricingLedgerSqlitePath(ledgerJsonPath);
  if (!DatabaseSync || !sqlitePath) return { ok: false, error: 'sqlite_unavailable' };
  const dir = path.dirname(sqlitePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  try {
    return runWithSqliteBusyRetry(() => {
      const db = new DatabaseSync(sqlitePath);
      try {
        initLedgerSqliteSchema(db);
        const callsObj = (ledger.calls && typeof ledger.calls === 'object') ? ledger.calls : {};
        const insertStmt = db.prepare(
          'INSERT OR REPLACE INTO calls (call_key, response_id, cascade_id_lower, step_index, source, account_scope_key, date, timestamp, model_exact_id, payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        const metaStmt = db.prepare('INSERT OR REPLACE INTO ledger_meta (key, value) VALUES (?, ?)');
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
          metaStmt.run('version', String(ledger.version || '1.0.0'));
          metaStmt.run('updatedAt', String(ledger.updatedAt || new Date().toISOString()));
          db.exec('COMMIT');
        } catch (txErr) {
          try { db.exec('ROLLBACK'); } catch { }
          throw txErr;
        }
        bumpSqliteWriteEpoch(sqlitePath);
        return { ok: true, sqlitePath, written };
      } finally {
        try { db.close(); } catch { }
      }
    });
  } catch (err) {
    return { ok: false, sqlitePath, error: err?.message || 'sqlite_write_all_failed', code: err?.code };
  }
}

function querySqliteFileByCascadeIdsSync(sqlitePath, cascadeIds = []) {
  const DatabaseSync = getStorageDatabaseSync();
  if (!DatabaseSync || !sqlitePath || !fs.existsSync(sqlitePath)) return null;
  const ids = Array.from(new Set(
    (Array.isArray(cascadeIds) ? cascadeIds : [cascadeIds])
      .map(v => String(v || '').trim().toLowerCase())
      .filter(Boolean)
  ));
  if (ids.length === 0) return [];
  try {
    return runWithSqliteBusyRetry(() => {
      let db = null;
      try {
        db = new DatabaseSync(sqlitePath, { readOnly: true });
        db.exec('PRAGMA busy_timeout = 5000;');
        const meta = readLedgerSqliteMetaMap(db);
        if (meta.schema_version !== '1') return null;
        const out = [];
        for (let i = 0; i < ids.length; i += 200) {
          const slice = ids.slice(i, i + 200);
          const placeholders = slice.map(() => '?').join(',');
          const stmt = db.prepare(`SELECT payload FROM calls WHERE cascade_id_lower IN (${placeholders})`);
          const iter = typeof stmt.iterate === 'function' ? stmt.iterate(...slice) : stmt.all(...slice);
          for (const row of iter) {
            try {
              const parsed = JSON.parse(row.payload);
              if (parsed && typeof parsed === 'object') out.push(parsed);
            } catch { }
          }
        }
        return out;
      } finally {
        if (db) { try { db.close(); } catch { } }
      }
    });
  } catch {
    return null;
  }
}

function querySqliteLedgerByCascadeIdsSync(ledgerJsonPath, cascadeIds = []) {
  return querySqliteFileByCascadeIdsSync(getPricingLedgerSqlitePath(ledgerJsonPath), cascadeIds);
}

function querySqliteColdArchiveByCascadeIdsSync(ledgerJsonPath, cascadeIds = []) {
  return querySqliteFileByCascadeIdsSync(getPricingLedgerColdArchivePath(ledgerJsonPath), cascadeIds);
}

/**
 * O(1) 堆内存流式导出 SQLite 热账本（可选含冷归档）到 JSON 文件，
 * 避免先全量反序列化数万条调用造成内存峰值，并通过 SQLITE_BUSY 重试抵御并发热写锁竞争。
 */
function exportSqliteLedgerToJsonSync(ledgerJsonPath, outPath = null, options = {}) {
  const DatabaseSync = getStorageDatabaseSync();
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
  try {
    return runWithSqliteBusyRetry(() => {
      const tmpPath = `${target}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
      let db = null;
      let coldDb = null;
      let fd = null;
      try {
        db = new DatabaseSync(sqlitePath, { readOnly: true });
        db.exec('PRAGMA busy_timeout = 5000;');
        const meta = readLedgerSqliteMetaMap(db);
        if (meta.schema_version !== '1') {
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
          for (const row of stmt.iterate()) {
            const k = row.call_key;
            if (!k || k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
            if (seenKeys) {
              if (isHot) seenKeys.add(k);
              else if (seenKeys.has(k)) continue;
            }
            if (typeof row.payload !== 'string' || !row.payload) continue;
            // 轻校验单条 JSON 合法性后直接写回原始紧凑串，零全表驻留堆内存
            try {
              const parsed = JSON.parse(row.payload);
              if (!parsed || typeof parsed !== 'object') continue;
            } catch {
              continue;
            }
            if (written > 0) buf += ',';
            buf += `${JSON.stringify(k)}:${row.payload}`;
            written += 1;
            if (isHot) hotWritten += 1;
            else coldWritten += 1;
            flushIfNeeded(false);
          }
        };
        writeRowsFromDb(db, true);
        let coldArchiveSkipped = false;
        if (hasCold) {
          try {
            coldDb = new DatabaseSync(coldPath, { readOnly: true });
            coldDb.exec('PRAGMA busy_timeout = 5000;');
            const coldMeta = readLedgerSqliteMetaMap(coldDb);
            if (coldMeta.schema_version === '1') {
              writeRowsFromDb(coldDb, false);
            } else {
              coldArchiveSkipped = true;
            }
          } catch (coldErr) {
            if (isSqliteBusyError(coldErr)) throw coldErr;
            // 冷归档损坏时安全降级跳过冷库，确保热账本完整导出不被连带摧毁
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
        if (coldDb) { try { coldDb.close(); } catch { } }
        if (db) { try { db.close(); } catch { } }
      }
    });
  } catch (err) {
    return { ok: false, error: err?.message || 'sqlite_export_failed', code: err?.code };
  }
}

/**
 * 冷归档：将超过 retentionDays 天的历史账本明细迁出至独立的 .cold-archive.sqlite，
 * 并返回迁出记录供调用方无损写入汇总归档，保持热账本长期轻量化。
 */
function archiveOldSqliteLedgerCallsSync(ledgerJsonPath, options = {}) {
  const DatabaseSync = getStorageDatabaseSync();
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

  try {
    return runWithSqliteBusyRetry(() => {
      let hotDb = null;
      let coldDb = null;
      try {
        hotDb = new DatabaseSync(sqlitePath);
        coldDb = new DatabaseSync(coldPath);
        initLedgerSqliteSchema(hotDb);
        initLedgerSqliteSchema(coldDb);
        const oldRows = hotDb.prepare(
          "SELECT call_key, response_id, cascade_id_lower, step_index, source, account_scope_key, date, timestamp, model_exact_id, payload FROM calls WHERE timestamp > 0 AND timestamp < ? "
          + "UNION ALL SELECT call_key, response_id, cascade_id_lower, step_index, source, account_scope_key, date, timestamp, model_exact_id, payload FROM calls WHERE timestamp <= 0 AND date != '' AND date < ? "
          + "UNION ALL SELECT call_key, response_id, cascade_id_lower, step_index, source, account_scope_key, date, timestamp, model_exact_id, payload FROM calls WHERE timestamp IS NULL AND date != '' AND date < ?"
        ).all(cutoffMs, cutoffDate, cutoffDate);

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
        if (coldDb) { try { coldDb.close(); } catch { } }
        if (hotDb) { try { hotDb.close(); } catch { } }
      }
    });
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
  isProcessAliveSafe,
  writeMapJsonStreamingSync,
  withPricingDatabaseSync,
  getPricingLedgerSqlitePath,
  getPricingLedgerColdArchivePath,
  getSqliteWriteEpoch,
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
