'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { StringDecoder } = require('string_decoder');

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
    // 替换失败时保留原文件。阻止退回覆盖目标文件，也阻止先删除目标文件再重命名
    // 尝试清理临时文件，但临时文件清理的异常不能覆盖原始 rename 错误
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
  if (typeof fsImpl.statSync === 'function') {
    try {
      const st = fsImpl.statSync(resolved);
      if (st && typeof st.isDirectory === 'function' && st.isDirectory()) {
        return { ok: false, data: fallbackValue, exists: true, corrupted: false, code: 'EISDIR', error: '目标路径是一个目录，无法作为文件读取' };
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
    return { ok: false, data: fallbackValue, exists: true, corrupted: false, code: err?.code, error: err?.message || '读取文件失败' };
  }

  if (!content.trim()) {
    // 空文件属于内容损坏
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
    return { ok: true, data: parsed, exists: true, corrupted: false };
  } catch (parseErr) {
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
 * 跨进程文件互斥锁（异步非阻塞版本，使用事件循环定时器退避，不阻塞主进程）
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

const LARGE_JSON_STREAM_CHUNK_BYTES = 1024 * 1024;
const MAX_SINGLE_LEDGER_VALUE_CHARS = 16 * 1024 * 1024;

/**
 * 流式分块读取大型账本 JSON（如 pricing_ledger_v1.json）：
 * 以 1 MiB 滑动缓冲顺序解析顶层元数据与 `calls` 中的每条独立记录，
 * 避免对百 MB 文件一次性调用 readFileSync('utf8') 在 V8 large_object_space 分配巨型连续字符串。
 */
function readLedgerJsonStreamingSync(targetPath, options = {}) {
  const fsImpl = options.fs || fs;
  const resolved = path.resolve(targetPath);
  const fd = fsImpl.openSync(resolved, 'r');
  const rawBuf = Buffer.allocUnsafe(LARGE_JSON_STREAM_CHUNK_BYTES);
  const decoder = new StringDecoder('utf8');
  let buf = '';
  let pos = 0;
  let eof = false;

  const compactBuf = () => {
    if (pos > 0 && (pos >= 262144 || pos >= buf.length)) {
      buf = buf.slice(pos);
      pos = 0;
    }
  };

  const refill = () => {
    if (eof) return false;
    compactBuf();
    const bytesRead = fsImpl.readSync(fd, rawBuf, 0, rawBuf.length, null);
    if (bytesRead <= 0) {
      const tail = decoder.end();
      if (tail) buf += tail;
      eof = true;
      return pos < buf.length;
    }
    buf += decoder.write(rawBuf.subarray(0, bytesRead));
    return true;
  };

  const ensure = (minChars = 1) => {
    while (buf.length - pos < minChars && !eof) {
      if (!refill()) break;
    }
    return buf.length - pos >= minChars;
  };

  const skipWs = () => {
    while (true) {
      while (pos < buf.length) {
        const c = buf.charCodeAt(pos);
        if (c === 32 || c === 10 || c === 13 || c === 9 || c === 0xFEFF) {
          pos++;
        } else {
          return;
        }
      }
      if (!refill()) return;
    }
  };

  const peekChar = () => {
    skipWs();
    if (!ensure(1)) return '';
    return buf[pos];
  };

  const expectChar = (expected) => {
    skipWs();
    if (!ensure(1) || buf[pos] !== expected) {
      throw new SyntaxError(`Unexpected token in streaming JSON (expected '${expected}', got '${pos < buf.length ? buf[pos] : 'EOF'}')`);
    }
    pos++;
  };

  const readJsonStringLiteral = () => {
    skipWs();
    if (!ensure(1) || buf[pos] !== '"') {
      throw new SyntaxError(`Expected JSON string opening quote, got '${pos < buf.length ? buf[pos] : 'EOF'}'`);
    }
    let start = pos;
    let i = pos + 1;
    let escaped = false;
    while (true) {
      while (i < buf.length) {
        const ch = buf.charCodeAt(i);
        if (escaped) {
          escaped = false;
        } else if (ch === 92) { // '\\'
          escaped = true;
        } else if (ch === 34) { // '"'
          const rawStr = buf.slice(start, i + 1);
          pos = i + 1;
          return JSON.parse(rawStr);
        }
        i++;
      }
      if (buf.length - start > MAX_SINGLE_LEDGER_VALUE_CHARS) {
        throw new SyntaxError('JSON string literal exceeds streaming safety limit');
      }
      const prevLen = buf.length;
      if (start > 0) {
        buf = buf.slice(start);
        i -= start;
        pos = 0;
        start = 0;
      }
      if (!refill() && buf.length === prevLen) {
        throw new SyntaxError('Unterminated JSON string in streaming ledger');
      }
    }
  };

  const readJsonValueRaw = () => {
    skipWs();
    if (!ensure(1)) {
      throw new SyntaxError('Unexpected EOF while reading JSON value');
    }
    const first = buf[pos];
    if (first === '"') {
      // 保留原始 JSON 字符串切片以便直接 JSON.parse
      let start = pos;
      let i = pos + 1;
      let escaped = false;
      while (true) {
        while (i < buf.length) {
          const ch = buf.charCodeAt(i);
          if (escaped) escaped = false;
          else if (ch === 92) escaped = true;
          else if (ch === 34) {
            const raw = buf.slice(start, i + 1);
            pos = i + 1;
            return raw;
          }
          i++;
        }
        if (buf.length - start > MAX_SINGLE_LEDGER_VALUE_CHARS) {
          throw new SyntaxError('JSON string value exceeds streaming safety limit');
        }
        if (start > 0) {
          buf = buf.slice(start);
          i -= start;
          pos = 0;
          start = 0;
        }
        if (!refill()) throw new SyntaxError('Unterminated JSON string value');
      }
    }
    if (first === '{' || first === '[') {
      let start = pos;
      let i = pos + 1;
      let depth = 1;
      let inStr = false;
      let escaped = false;
      while (true) {
        while (i < buf.length) {
          const ch = buf.charCodeAt(i);
          if (inStr) {
            if (escaped) escaped = false;
            else if (ch === 92) escaped = true;
            else if (ch === 34) inStr = false;
          } else if (ch === 34) {
            inStr = true;
          } else if (ch === 123 || ch === 91) { // '{' or '['
            depth++;
          } else if (ch === 125 || ch === 93) { // '}' or ']'
            depth--;
            if (depth === 0) {
              const raw = buf.slice(start, i + 1);
              pos = i + 1;
              return raw;
            }
          }
          i++;
        }
        if (buf.length - start > MAX_SINGLE_LEDGER_VALUE_CHARS) {
          throw new SyntaxError('JSON object/array entry exceeds streaming safety limit');
        }
        if (start > 0) {
          buf = buf.slice(start);
          i -= start;
          pos = 0;
          start = 0;
        }
        if (!refill()) throw new SyntaxError('Unterminated JSON object/array in streaming ledger');
      }
    }
    // 原始字面量（数字 / true / false / null）
    let start = pos;
    let i = pos;
    while (true) {
      while (i < buf.length) {
        const c = buf.charCodeAt(i);
        if (c === 44 || c === 125 || c === 93 || c === 32 || c === 10 || c === 13 || c === 9) {
          const raw = buf.slice(start, i);
          pos = i;
          return raw;
        }
        i++;
      }
      if (buf.length - start > 1024) {
        throw new SyntaxError('Invalid JSON primitive literal in streaming ledger');
      }
      if (start > 0) {
        buf = buf.slice(start);
        i -= start;
        pos = 0;
        start = 0;
      }
      if (!refill()) {
        const raw = buf.slice(start);
        pos = buf.length;
        return raw;
      }
    }
  };

  try {
    const result = {};
    expectChar('{');
    let firstTop = true;
    while (true) {
      const ch = peekChar();
      if (ch === '}') {
        pos++;
        break;
      }
      if (!firstTop) {
        expectChar(',');
      }
      firstTop = false;
      const topKey = readJsonStringLiteral();
      expectChar(':');
      if (topKey === 'calls' && peekChar() === '{') {
        expectChar('{');
        const calls = Object.create(null);
        const plainCalls = {};
        let firstCall = true;
        while (true) {
          const cCh = peekChar();
          if (cCh === '}') {
            pos++;
            break;
          }
          if (!firstCall) {
            expectChar(',');
          }
          firstCall = false;
          const callKey = readJsonStringLiteral();
          expectChar(':');
          const entryRaw = readJsonValueRaw();
          const parsedEntry = JSON.parse(entryRaw);
          if (callKey !== '__proto__' && callKey !== 'constructor' && callKey !== 'prototype') {
            plainCalls[callKey] = parsedEntry;
          } else {
            calls[callKey] = parsedEntry;
          }
          compactBuf();
        }
        result.calls = plainCalls;
      } else {
        const valRaw = readJsonValueRaw();
        result[topKey] = JSON.parse(valRaw);
      }
      compactBuf();
    }
    skipWs();
    if (ensure(1)) {
      throw new SyntaxError(`Unexpected trailing character '${buf[pos]}' after root JSON object`);
    }
    return result;
  } finally {
    try { fsImpl.closeSync(fd); } catch { }
  }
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
    try { if (fsImpl.existsSync(tmpPath)) fsImpl.unlinkSync(tmpPath); } catch { }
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
    try { if (fsImpl.existsSync(tmpPath)) fsImpl.unlinkSync(tmpPath); } catch { }
    return { ok: false, phase: 'pre_verify', ...(err?.code ? { code: err.code } : {}), error: err?.message || '流式临时文件校验失败', path: resolved };
  }

  // 原子重命名替换
  try {
    fsImpl.renameSync(tmpPath, resolved);
  } catch (renameErr) {
    try { if (fsImpl.existsSync(tmpPath)) fsImpl.unlinkSync(tmpPath); } catch { }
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
          fs.renameSync(temp, file);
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
    const data = JSON.parse(await fs.promises.readFile(file, 'utf8'));
    const servers = data && data.mcpServers !== undefined ? data.mcpServers : {};
    if (servers === null || typeof servers !== 'object' || Array.isArray(servers)) return { ok: false };
    return { ok: true, connectors: Object.keys(servers) };
  } catch (error) {
    return error.code === 'ENOENT' ? { ok: true, connectors: [] } : { ok: false };
  }
}

module.exports = {
  getConnectorNames,
  personalInstructions,
  safeWriteJsonSync,
  safeReadJsonSync,
  readLedgerJsonStreamingSync,
  writeMapJsonStreamingSync,
  withFileLockSync,
  acquireSyncFileLock,
  withFileLockAsync,
  acquireFileLockAsync,
  parseLockFileMetadata
};
