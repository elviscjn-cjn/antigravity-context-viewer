'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DEFAULT_MAX_CORRUPT_BACKUPS = 3;
const quarantinedCorruptByPath = new Map();

function normalizeStorageKey(filePath) {
  const resolved = path.resolve(filePath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function tryFsyncFileSync(fsImpl, filePath) {
  if (
    typeof fsImpl.openSync !== 'function' ||
    typeof fsImpl.fsyncSync !== 'function' ||
    typeof fsImpl.closeSync !== 'function'
  ) {
    return;
  }
  let fd;
  try {
    fd = fsImpl.openSync(filePath, 'r+');
    fsImpl.fsyncSync(fd);
  } catch {
    // 部分虚拟文件系统或测试桩不支持 fsync，忽略刷盘异常
  } finally {
    if (fd !== undefined) {
      try {
        fsImpl.closeSync(fd);
      } catch {}
    }
  }
}

function safeCopyFileAtomicSync(srcPath, dstPath, options = {}) {
  const fsImpl = options.fs || fs;
  const resolvedSrc = path.resolve(srcPath);
  const resolvedDst = path.resolve(dstPath);
  const dir = path.dirname(resolvedDst);
  const baseName = path.basename(resolvedDst);
  const rand = crypto.randomBytes(4).toString('hex');
  const tmpPath = path.join(dir, `.${baseName}.${process.pid}.${Date.now()}.${rand}.tmp`);

  try {
    fsImpl.copyFileSync(resolvedSrc, tmpPath);
    tryFsyncFileSync(fsImpl, tmpPath);
    fsImpl.renameSync(tmpPath, resolvedDst);
    return { ok: true, path: resolvedDst };
  } catch (err) {
    try {
      if (fsImpl.existsSync(tmpPath)) {
        fsImpl.unlinkSync(tmpPath);
      }
    } catch {}
    return { ok: false, error: err?.message || '原子备份复制失败', path: resolvedDst };
  }
}

function listCorruptBackupsSync(fsImpl, resolvedTarget) {
  if (typeof fsImpl.readdirSync !== 'function') return [];
  const dir = path.dirname(resolvedTarget);
  const basePrefix = path.basename(resolvedTarget).replace(/\.json$/i, '') + '.corrupt.';
  try {
    return fsImpl
      .readdirSync(dir)
      .filter((name) => name.startsWith(basePrefix) && name.endsWith('.json'))
      .sort()
      .map((name) => path.join(dir, name));
  } catch {
    return [];
  }
}

function hashFileContent(content) {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

function quarantineCorruptFileSync(fsImpl, resolvedTarget, content, fileStat, options = {}) {
  const maxBackups =
    Number.isInteger(options.maxCorruptBackups) && options.maxCorruptBackups >= 0
      ? options.maxCorruptBackups
      : DEFAULT_MAX_CORRUPT_BACKUPS;
  if (maxBackups === 0) return null;

  const contentHash = hashFileContent(content);
  const cacheKey = normalizeStorageKey(resolvedTarget);
  if (!options.fs) {
    const cached = quarantinedCorruptByPath.get(cacheKey);
    if (
      cached &&
      cached.contentHash === contentHash &&
      cached.quarantinePath &&
      fsImpl.existsSync(cached.quarantinePath)
    ) {
      return cached.quarantinePath;
    }
  }

  const existingBackups = listCorruptBackupsSync(fsImpl, resolvedTarget);
  if (existingBackups.length > 0) {
    const latestPath = existingBackups[existingBackups.length - 1];
    try {
      const latestStat = typeof fsImpl.statSync === 'function' ? fsImpl.statSync(latestPath) : null;
      if (!fileStat || !latestStat || latestStat.size === fileStat.size) {
        const latestContent = fsImpl.readFileSync(latestPath, 'utf8');
        if (hashFileContent(latestContent) === contentHash) {
          if (!options.fs) {
            quarantinedCorruptByPath.set(cacheKey, {
              contentHash,
              quarantinePath: latestPath
            });
          }
          return latestPath;
        }
      }
    } catch {}
  }

  let quarantinePath = null;
  try {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const baseNoExt = resolvedTarget.replace(/\.json$/i, '');
    quarantinePath = `${baseNoExt}.corrupt.${stamp}.json`;
    if (fsImpl.existsSync(quarantinePath)) {
      const suffix = crypto.randomBytes(2).toString('hex');
      quarantinePath = `${baseNoExt}.corrupt.${stamp}-${suffix}.json`;
    }
    fsImpl.copyFileSync(resolvedTarget, quarantinePath);
    if (!options.fs) {
      quarantinedCorruptByPath.set(cacheKey, {
        contentHash,
        quarantinePath
      });
    }
  } catch {
    return null;
  }

  try {
    const updatedBackups = listCorruptBackupsSync(fsImpl, resolvedTarget);
    if (updatedBackups.length > maxBackups && typeof fsImpl.unlinkSync === 'function') {
      const toRemove = updatedBackups.slice(0, updatedBackups.length - maxBackups);
      for (const oldPath of toRemove) {
        try {
          fsImpl.unlinkSync(oldPath);
        } catch {}
      }
    }
  } catch {}

  return quarantinePath;
}

function tryRecoverFromBackupSync(fsImpl, options, parseErrMessage, quarantinePath) {
  if (options.backupPath && fsImpl.existsSync(options.backupPath)) {
    try {
      const bakContent = fsImpl.readFileSync(options.backupPath, 'utf8');
      if (/[^\s\0]/.test(bakContent)) {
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
            error: parseErrMessage || '原始文件损坏，已从备份恢复'
          };
        }
      }
    } catch {}
  }
  return null;
}

/**
 * 安全保存 JSON 文件（原子重命名替换与完整性校验）
 *
 * 核心设计准则：
 * 1. 同目录唯一临时文件写入，确保在同一文件系统分区下进行原子替换
 * 2. 写入临时文件后执行替换前校验（JSON 解析与自定义业务校验）
 * 3. 使用 renameSync 进行替换；替换失败时保留原文件，严禁退回直接覆盖或先删除后重命名
 * 4. 临时文件清理异常不得覆盖原始 rename 错误
 * 5. 替换后进行读回校验，区分替换前失败与替换后校验失败
 * 6. 不承诺跨多文件全局事务原子性，明确单文件安全替换边界
 */
function safeWriteJsonSync(targetPath, data, options = {}) {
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

  // 目标路径如果已存在且为目录，直接拒绝以防破坏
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

  // 序列化
  let serialized;
  try {
    const indent = options.indent !== undefined ? options.indent : 2;
    serialized = JSON.stringify(data, null, indent) + '\n';
  } catch (err) {
    return { ok: false, phase: 'serialize', error: err?.message || 'JSON 序列化失败', path: resolved };
  }

  // 同目录唯一临时文件
  const baseName = path.basename(resolved);
  const rand = crypto.randomBytes(4).toString('hex');
  const tmpName = `.${baseName}.${process.pid}.${Date.now()}.${rand}.tmp`;
  const tmpPath = path.join(dir, tmpName);

  // 1. 写入临时文件
  try {
    fsImpl.writeFileSync(tmpPath, serialized, 'utf8');
    tryFsyncFileSync(fsImpl, tmpPath);
  } catch (err) {
    try { if (fsImpl.existsSync(tmpPath)) fsImpl.unlinkSync(tmpPath); } catch {}
    return { ok: false, phase: 'write_temp', ...(err?.code ? { code: err.code } : {}), error: err?.message || '写入临时文件失败', path: resolved };
  }

  // 2. 替换前校验（pre-verify）
  try {
    const tmpContent = fsImpl.readFileSync(tmpPath, 'utf8');
    const parsed = JSON.parse(tmpContent);
    if (typeof options.validate === 'function') {
      const valid = options.validate(parsed);
      if (!valid) {
        throw new Error('临时文件内容未通过业务校验规则');
      }
    }
  } catch (err) {
    try { if (fsImpl.existsSync(tmpPath)) fsImpl.unlinkSync(tmpPath); } catch {}
    return { ok: false, phase: 'pre_verify', ...(err?.code ? { code: err.code } : {}), error: err?.message || '临时文件校验失败', path: resolved };
  }

  // 3. 重命名替换目标文件（renameSync）
  try {
    fsImpl.renameSync(tmpPath, resolved);
  } catch (renameErr) {
    // 替换失败时保留原文件。禁止退回覆盖目标文件，也禁止先删除目标文件再重命名
    // 尝试清理临时文件，但临时文件清理的异常绝不能覆盖原始 rename 错误
    try {
      if (fsImpl.existsSync(tmpPath)) {
        fsImpl.unlinkSync(tmpPath);
      }
    } catch {
      // 故意忽略清理错误，保持 renameErr 为主错误
    }
    return { ok: false, phase: 'rename', ...(renameErr?.code ? { code: renameErr.code } : {}), error: renameErr?.message || '重命名替换目标文件失败', path: resolved };
  }

  // 4. 替换后校验（post-verify）
  try {
    const finalContent = fsImpl.readFileSync(resolved, 'utf8');
    const finalParsed = JSON.parse(finalContent);
    if (typeof options.validate === 'function') {
      const valid = options.validate(finalParsed);
      if (!valid) {
        throw new Error('目标文件写后校验未通过业务规则');
      }
    }
  } catch (postErr) {
    // 此时目标已被替换，明确报告 post_verify 阶段失败，不虚报回滚成功
    return { ok: false, phase: 'post_verify', ...(postErr?.code ? { code: postErr.code } : {}), error: postErr?.message || '替换后读回校验失败', path: resolved };
  }

  return {
    ok: true,
    path: resolved,
    bytesWritten: Buffer.byteLength(serialized, 'utf8')
  };
}

/**
 * 安全读取 JSON 文件（防空覆盖与损坏隔离备份）
 */
function safeReadJsonSync(targetPath, fallbackValue = null, options = {}) {
  const fsImpl = options.fs || fs;
  if (!targetPath) {
    return {
      ok: false,
      data: fallbackValue,
      exists: false,
      corrupted: false,
      error: '未指定目标路径'
    };
  }

  const resolved = path.resolve(targetPath);
  let fileStat = null;
  if (typeof fsImpl.statSync === 'function') {
    try {
      fileStat = fsImpl.statSync(resolved);
      if (fileStat && typeof fileStat.isDirectory === 'function' && fileStat.isDirectory()) {
        return {
          ok: false,
          data: fallbackValue,
          exists: true,
          corrupted: false,
          code: 'EISDIR',
          error: '目标路径是一个目录，无法作为文件读取'
        };
      }
    } catch (statErr) {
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
    return { ok: true, data: fallbackValue, exists: false, corrupted: false };
  }

  let content = '';
  try {
    content = fsImpl.readFileSync(resolved, 'utf8');
  } catch (err) {
    return {
      ok: false,
      data: fallbackValue,
      exists: true,
      corrupted: false,
      code: err?.code,
      error: err?.message || '读取文件失败'
    };
  }

  if (!/[^\s\0]/.test(content)) {
    // 空文件或断电产生的全零字节文件属于内容损坏，不复制为 .corrupt，优先尝试从完好备份恢复
    const emptyErr =
      content.length > 0 && content.includes('\0') ? '文件内容全为零字节' : '文件内容为空';
    const recovered = tryRecoverFromBackupSync(fsImpl, options, emptyErr, null);
    if (recovered) return recovered;
    return { ok: false, data: fallbackValue, exists: true, corrupted: true, error: emptyErr };
  }

  try {
    const parsed = JSON.parse(content);
    if (typeof options.validate === 'function') {
      const valid = options.validate(parsed);
      if (!valid) {
        throw new Error('数据结构未通过业务校验');
      }
    }
    return { ok: true, data: parsed, exists: true, corrupted: false };
  } catch (parseErr) {
    // 文件内容损坏：按内容哈希去重并限制 .corrupt 副本数量上限
    let quarantinePath = null;
    if (options.quarantineCorrupt !== false) {
      quarantinePath = quarantineCorruptFileSync(fsImpl, resolved, content, fileStat, options);
    }

    const recovered = tryRecoverFromBackupSync(
      fsImpl,
      options,
      parseErr?.message || '原始文件损坏，已从备份恢复',
      quarantinePath
    );
    if (recovered) return recovered;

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

function tryReclaimStaleFileLock(lockFile, options = {}) {
  const staleMs = Number.isFinite(Number(options.staleMs)) && Number(options.staleMs) > 0
    ? Number(options.staleMs)
    : DEFAULT_FILE_LOCK_STALE_MS;
  const emptyGraceMs = Number.isFinite(Number(options.emptyGraceMs)) && Number(options.emptyGraceMs) >= 0
    ? Number(options.emptyGraceMs)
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
  return {
    timeoutMs: Number.isFinite(Number(opts.timeoutMs)) && Number(opts.timeoutMs) > 0
      ? Number(opts.timeoutMs)
      : DEFAULT_FILE_LOCK_TIMEOUT_MS,
    staleMs: Number.isFinite(Number(opts.staleMs)) && Number(opts.staleMs) > 0
      ? Number(opts.staleMs)
      : DEFAULT_FILE_LOCK_STALE_MS,
    emptyGraceMs: Number.isFinite(Number(opts.emptyGraceMs)) && Number(opts.emptyGraceMs) >= 0
      ? Number(opts.emptyGraceMs)
      : DEFAULT_EMPTY_LOCK_GRACE_MS,
    pollMs: Number.isFinite(Number(opts.pollMs)) && Number(opts.pollMs) > 0
      ? Number(opts.pollMs)
      : DEFAULT_FILE_LOCK_POLL_MS
  };
}

/**
 * 跨进程文件互斥锁（异步非阻塞版本，使用事件循环定时器退避，绝不阻塞主进程）
 */
async function acquireFileLockAsync(targetPath, timeoutOrOptions = DEFAULT_FILE_LOCK_TIMEOUT_MS) {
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
      await new Promise(resolve => setTimeout(resolve, opts.pollMs));
    }
  }
}

async function withFileLockAsync(targetPath, fn, timeoutOrOptions = DEFAULT_FILE_LOCK_TIMEOUT_MS) {
  const lock = await acquireFileLockAsync(targetPath, timeoutOrOptions);
  try {
    return await fn();
  } finally {
    lock.release();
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

module.exports = {
  safeWriteJsonSync,
  safeReadJsonSync,
  safeCopyFileAtomicSync,
  withFileLockSync,
  acquireSyncFileLock,
  withFileLockAsync,
  acquireFileLockAsync,
  parseLockFileMetadata
};
