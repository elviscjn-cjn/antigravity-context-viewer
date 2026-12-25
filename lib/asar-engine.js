'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ASAR_HEADER_CACHE_MAX = 8;
const MAX_ASAR_HEADER_JSON_BYTES = 128 * 1024 * 1024;
const asarHeaderCache = new Map();
const asarWriteEpochs = new Map();
const asarHeaderCacheStats = {
  hits: 0,
  misses: 0,
  parses: 0,
  evictions: 0,
  invalidations: 0
};

function getRawFs() {
  if (typeof process !== 'undefined' && process.versions && process.versions.electron) {
    try {
      return require('original-fs');
    } catch {}
  }
  return fs;
}

function getAsarCacheKey(archivePath) {
  if (!archivePath || typeof archivePath !== 'string') return '';
  const resolved = path.resolve(archivePath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function getAsarWriteEpoch(archivePath) {
  const key = getAsarCacheKey(archivePath);
  return key ? (asarWriteEpochs.get(key) || 0) : 0;
}

function bumpAsarWriteEpoch(archivePath) {
  const key = getAsarCacheKey(archivePath);
  if (!key) return 0;
  if (asarHeaderCache.delete(key)) {
    asarHeaderCacheStats.invalidations += 1;
  }
  const next = (asarWriteEpochs.get(key) || 0) + 1;
  asarWriteEpochs.delete(key);
  if (asarWriteEpochs.size >= 64) {
    const oldest = asarWriteEpochs.keys().next().value;
    if (oldest !== undefined) asarWriteEpochs.delete(oldest);
  }
  asarWriteEpochs.set(key, next);
  return next;
}

function invalidateAsarHeaderCache(archivePath = null) {
  if (archivePath && typeof archivePath === 'string') {
    const key = getAsarCacheKey(archivePath);
    if (key && asarHeaderCache.delete(key)) {
      asarHeaderCacheStats.invalidations += 1;
      return true;
    }
    return false;
  }
  const removed = asarHeaderCache.size;
  if (removed > 0) {
    asarHeaderCache.clear();
    asarHeaderCacheStats.invalidations += removed;
  }
  return removed > 0;
}

function getAsarHeaderCacheStats() {
  return {
    size: asarHeaderCache.size,
    maxEntries: ASAR_HEADER_CACHE_MAX,
    hits: asarHeaderCacheStats.hits,
    misses: asarHeaderCacheStats.misses,
    parses: asarHeaderCacheStats.parses,
    evictions: asarHeaderCacheStats.evictions,
    invalidations: asarHeaderCacheStats.invalidations
  };
}

function resetAsarHeaderCacheStats(options = {}) {
  if (options.keepEntries !== true) {
    asarHeaderCache.clear();
  }
  asarHeaderCacheStats.hits = 0;
  asarHeaderCacheStats.misses = 0;
  asarHeaderCacheStats.parses = 0;
  asarHeaderCacheStats.evictions = 0;
  asarHeaderCacheStats.invalidations = 0;
  return getAsarHeaderCacheStats();
}

function cloneHeaderNode(node) {
  if (!node || typeof node !== 'object') return node;
  if (Array.isArray(node)) return node.map(cloneHeaderNode);
  const out = {};
  for (const key of Object.keys(node)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    const val = node[key];
    out[key] = (val && typeof val === 'object') ? cloneHeaderNode(val) : val;
  }
  return out;
}

function assertSafeEntryName(name, contextPath = '') {
  const str = String(name ?? '');
  if (!str || str === '.' || str === '..' || str.includes('\0') || str.includes('/') || str.includes('\\')) {
    throw new Error(`Unsafe ASAR entry name rejected: ${contextPath || str || '<empty>'}`);
  }
}

function normalizeAsarLookupParts(relPath) {
  const raw = String(relPath ?? '');
  if (!raw.trim() || raw.includes('\0')) {
    throw new Error(`Invalid ASAR lookup path: ${relPath}`);
  }
  const rawSegments = raw.replace(/^[\\/]+/, '').split(/[\\/]+/);
  const parts = [];
  for (const seg of rawSegments) {
    if (!seg) continue;
    if (seg === '.' || seg === '..') {
      throw new Error(`Unsafe ASAR path traversal rejected: ${relPath}`);
    }
    parts.push(seg);
  }
  if (parts.length === 0) {
    throw new Error(`Invalid ASAR lookup path: ${relPath}`);
  }
  return parts;
}

function parseValidatedUnpackedSize(node, relPath) {
  if (node.size === undefined || node.size === null) return 0;
  if (typeof node.size !== 'number' || !Number.isSafeInteger(node.size) || node.size < 0) {
    throw new Error(`Invalid ASAR unpacked entry size for ${relPath}: ${String(node.size)}`);
  }
  return node.size;
}

function parseValidatedPackedRange(node, baseOffset, archiveSize, relPath) {
  if (!node || typeof node !== 'object') {
    throw new Error(`Invalid ASAR entry metadata for ${relPath}`);
  }
  if (typeof node.size !== 'number' || !Number.isSafeInteger(node.size) || node.size < 0) {
    throw new Error(`Invalid ASAR entry size for ${relPath}: ${String(node.size)}`);
  }
  let offsetNum;
  if (typeof node.offset === 'string') {
    if (!/^\d+$/.test(node.offset)) {
      throw new Error(`Invalid ASAR entry offset for ${relPath}: ${node.offset}`);
    }
    offsetNum = Number(node.offset);
  } else if (typeof node.offset === 'number') {
    offsetNum = node.offset;
  } else {
    throw new Error(`Missing or invalid ASAR entry offset for ${relPath}`);
  }
  if (!Number.isSafeInteger(offsetNum) || offsetNum < 0) {
    throw new Error(`Unsafe ASAR entry offset for ${relPath}: ${String(node.offset)}`);
  }
  const readPos = baseOffset + offsetNum;
  const endPos = readPos + node.size;
  if (
    !Number.isSafeInteger(readPos)
    || !Number.isSafeInteger(endPos)
    || readPos < baseOffset
    || endPos > archiveSize
  ) {
    throw new Error(`ASAR entry out of bounds for ${relPath}: [${readPos}, ${endPos}) exceeds archive size ${archiveSize}`);
  }
  return { size: node.size, offset: offsetNum, readPos };
}

function readHeader(archivePath, rawFs = getRawFs()) {
  if (!archivePath || typeof archivePath !== 'string') {
    throw new Error('Invalid ASAR archive path');
  }
  const resolvedPath = path.resolve(archivePath);
  const cacheKey = getAsarCacheKey(resolvedPath);
  const st = rawFs.statSync(resolvedPath);
  if (!st || (typeof st.isFile === 'function' && !st.isFile())) {
    throw new Error(`Invalid ASAR archive (not a regular file): ${archivePath}`);
  }
  const archiveSize = Number(st.size);
  if (!Number.isSafeInteger(archiveSize) || archiveSize < 16) {
    throw new Error(`Truncated or invalid ASAR archive: byte length ${archiveSize} is smaller than 16-byte header`);
  }
  const mtimeMs = Number(st.mtimeMs) || 0;
  const ino = Number.isFinite(st.ino) ? st.ino : 0;
  const ctimeMs = Number.isFinite(st.ctimeMs) ? st.ctimeMs : 0;
  const writeEpoch = getAsarWriteEpoch(resolvedPath);

  const cached = cacheKey ? asarHeaderCache.get(cacheKey) : null;
  if (cached) {
    if (
      cached.archiveSize === archiveSize
      && cached.mtimeMs === mtimeMs
      && cached.ino === ino
      && cached.ctimeMs === ctimeMs
      && cached.writeEpoch === writeEpoch
    ) {
      asarHeaderCache.delete(cacheKey);
      asarHeaderCache.set(cacheKey, cached);
      asarHeaderCacheStats.hits += 1;
      return cached;
    }
    asarHeaderCache.delete(cacheKey);
    asarHeaderCacheStats.invalidations += 1;
  }

  asarHeaderCacheStats.misses += 1;
  const fd = rawFs.openSync(resolvedPath, 'r');
  try {
    const pre = Buffer.alloc(16);
    const preRead = rawFs.readSync(fd, pre, 0, 16, 0);
    if (preRead !== 16) {
      throw new Error(`Truncated ASAR archive: expected 16-byte header preamble, got ${preRead}`);
    }
    const sizePicklePayloadLen = pre.readUInt32LE(0);
    const headerTotalSize = pre.readUInt32LE(4);
    const headerBodySize = pre.readUInt32LE(8);
    const jsonSize = pre.readUInt32LE(12);
    if (sizePicklePayloadLen !== 4) {
      throw new Error(`Invalid ASAR pickle preamble: unexpected size payload length ${sizePicklePayloadLen}`);
    }
    if (!Number.isSafeInteger(jsonSize) || jsonSize <= 0 || jsonSize > MAX_ASAR_HEADER_JSON_BYTES) {
      throw new Error(`Invalid ASAR header JSON size: ${jsonSize}`);
    }
    if (headerTotalSize < 8 + jsonSize || headerBodySize < 4 + jsonSize) {
      throw new Error('Corrupted ASAR pickle header: envelope smaller than JSON payload');
    }
    const padding = (4 - (jsonSize % 4)) % 4;
    const computedBaseOffset = 16 + jsonSize + padding;
    const pickleBaseOffset = 8 + headerTotalSize;
    const baseOffset = Math.max(computedBaseOffset, pickleBaseOffset);
    if (
      !Number.isSafeInteger(baseOffset)
      || (16 + jsonSize) > archiveSize
      || baseOffset > archiveSize
    ) {
      throw new Error(`Truncated ASAR archive: header end ${baseOffset} exceeds archive size ${archiveSize}`);
    }
    const jsonBuf = Buffer.alloc(jsonSize);
    const jsonRead = rawFs.readSync(fd, jsonBuf, 0, jsonSize, 16);
    if (jsonRead !== jsonSize) {
      throw new Error(`Truncated ASAR header JSON: expected ${jsonSize} bytes, got ${jsonRead}`);
    }
    let header;
    try {
      header = JSON.parse(jsonBuf.toString('utf8'));
    } catch (err) {
      throw new Error(`Corrupted ASAR header JSON: ${err?.message || String(err)}`);
    }
    asarHeaderCacheStats.parses += 1;
    if (
      !header
      || typeof header !== 'object'
      || Array.isArray(header)
      || !header.files
      || typeof header.files !== 'object'
      || Array.isArray(header.files)
    ) {
      throw new Error('Invalid ASAR header structure: root files map is missing');
    }

    const entry = {
      header,
      baseOffset,
      archiveSize,
      mtimeMs,
      ino,
      ctimeMs,
      writeEpoch,
      fileList: null,
      unpackedList: null
    };
    if (cacheKey) {
      if (asarHeaderCache.size >= ASAR_HEADER_CACHE_MAX) {
        const oldestKey = asarHeaderCache.keys().next().value;
        if (oldestKey !== undefined) {
          asarHeaderCache.delete(oldestKey);
          asarHeaderCacheStats.evictions += 1;
        }
      }
      asarHeaderCache.set(cacheKey, entry);
    }
    return entry;
  } finally {
    rawFs.closeSync(fd);
  }
}

function readAsarHeader(archivePath, options = {}) {
  const rawFs = options._rawFs || getRawFs();
  const entry = readHeader(archivePath, rawFs);
  return {
    header: cloneHeaderNode(entry.header),
    baseOffset: entry.baseOffset,
    archiveSize: entry.archiveSize
  };
}

function getNode(header, relPath) {
  const parts = normalizeAsarLookupParts(relPath);
  let cur = header;
  for (const part of parts) {
    assertSafeEntryName(part, relPath);
    if (!cur || !cur.files || typeof cur.files !== 'object' || !Object.prototype.hasOwnProperty.call(cur.files, part)) {
      throw new Error(`File not found in ASAR: ${relPath}`);
    }
    cur = cur.files[part];
  }
  if (!cur || typeof cur !== 'object') {
    throw new Error(`Invalid ASAR node for: ${relPath}`);
  }
  return cur;
}

const ASAR_INTEGRITY_BLOCK_SIZE = 4 * 1024 * 1024;
const ASAR_STREAM_COPY_CHUNK_SIZE = 256 * 1024;

function createMissingUnpackedError(relPath, unpackedSrc) {
  const err = new Error(`Missing unpacked ASAR entry source for ${relPath}: ${unpackedSrc}`);
  err.code = 'ENOENT';
  err.unpackedPath = unpackedSrc;
  err.asarEntryPath = relPath;
  return err;
}

function writeBufferAllSync(rawFs, fd, buf, length = buf.length) {
  let offset = 0;
  while (offset < length) {
    const written = rawFs.writeSync(fd, buf, offset, length - offset);
    if (!Number.isFinite(written) || written <= 0) {
      throw new Error('Short write while writing ASAR archive');
    }
    offset += written;
  }
}

function computeFileIntegrityStreaming(filePath, scratchBuf, rawFs = getRawFs()) {
  const fd = rawFs.openSync(filePath, 'r');
  try {
    const fileHash = crypto.createHash('sha256');
    const blockHashes = [];
    let currentBlockHash = crypto.createHash('sha256');
    let currentBlockBytes = 0;
    let totalSize = 0;
    while (true) {
      const bytesRead = rawFs.readSync(fd, scratchBuf, 0, scratchBuf.length, null);
      if (bytesRead <= 0) break;
      const chunk = scratchBuf.subarray(0, bytesRead);
      fileHash.update(chunk);
      totalSize += bytesRead;
      let cursor = 0;
      while (cursor < bytesRead) {
        const remainingInBlock = ASAR_INTEGRITY_BLOCK_SIZE - currentBlockBytes;
        const take = Math.min(remainingInBlock, bytesRead - cursor);
        currentBlockHash.update(chunk.subarray(cursor, cursor + take));
        currentBlockBytes += take;
        cursor += take;
        if (currentBlockBytes === ASAR_INTEGRITY_BLOCK_SIZE) {
          blockHashes.push(currentBlockHash.digest('hex'));
          currentBlockHash = crypto.createHash('sha256');
          currentBlockBytes = 0;
        }
      }
    }
    if (currentBlockBytes > 0) {
      blockHashes.push(currentBlockHash.digest('hex'));
    } else if (blockHashes.length === 0) {
      blockHashes.push(crypto.createHash('sha256').update(Buffer.alloc(0)).digest('hex'));
    }
    return {
      size: totalSize,
      integrity: {
        algorithm: 'SHA256',
        hash: fileHash.digest('hex'),
        blockSize: ASAR_INTEGRITY_BLOCK_SIZE,
        blocks: blockHashes
      }
    };
  } finally {
    rawFs.closeSync(fd);
  }
}

function areSameArchivePath(pathA, pathB, rawFs = getRawFs()) {
  if (!pathA || !pathB) return false;
  if (normalizeTargetPathForCompare(pathA) === normalizeTargetPathForCompare(pathB)) return true;
  try {
    if (typeof rawFs.realpathSync === 'function' && rawFs.existsSync(pathA) && rawFs.existsSync(pathB)) {
      return normalizeTargetPathForCompare(rawFs.realpathSync(pathA)) === normalizeTargetPathForCompare(rawFs.realpathSync(pathB));
    }
  } catch {}
  return false;
}

function resolveUnpackedSource(archivePath, relPath, rawFs = getRawFs(), options = {}) {
  const resolvedArchive = path.resolve(archivePath);
  const direct = path.join(resolvedArchive + '.unpacked', relPath);
  if (rawFs.existsSync(direct)) return direct;
  const siblingUnpacked = path.join(path.dirname(resolvedArchive), 'app.asar.unpacked', relPath);
  if (rawFs.existsSync(siblingUnpacked)) return siblingUnpacked;
  const explicitFallback = options?.fallbackAsarPath || null;
  if (explicitFallback) {
    try {
      const resolvedFallback = resolveAsarFromPathOrDir(String(explicitFallback), rawFs) || path.resolve(String(explicitFallback));
      const explicitCandidate = path.join(resolvedFallback + '.unpacked', relPath);
      if (rawFs.existsSync(explicitCandidate)) return explicitCandidate;
    } catch {}
  }
  const customHint = options?.customPath || null;
  if (customHint) {
    try {
      const resolvedCustom = resolveAsarFromPathOrDir(String(customHint), rawFs) || path.resolve(String(customHint));
      if (areSameArchivePath(resolvedArchive, resolvedCustom, rawFs)) {
        const customCandidate = path.join(resolvedCustom + '.unpacked', relPath);
        if (rawFs.existsSync(customCandidate)) return customCandidate;
      }
    } catch {}
  }
  try {
    const mainAsar = findAsarPath(null, options);
    if (areSameArchivePath(resolvedArchive, mainAsar, rawFs)) {
      const candidate = path.join(mainAsar + '.unpacked', relPath);
      if (rawFs.existsSync(candidate)) return candidate;
    }
  } catch {}
  return direct;
}

const DEFAULT_WIN_ASAR_RENAME_RETRY_DELAYS_MS = Object.freeze([25, 50, 80, 120, 160, 220]);

async function renameAsarWithTransientRetry(rawFs, srcPath, destPath, options = {}) {
  const platform = options.platform || process.platform;
  const delays = Array.isArray(options.renameRetryDelaysMs)
    ? options.renameRetryDelaysMs
    : (platform === 'win32' ? DEFAULT_WIN_ASAR_RENAME_RETRY_DELAYS_MS : []);
  for (let attempt = 0; ; attempt++) {
    try {
      rawFs.renameSync(srcPath, destPath);
      return;
    } catch (err) {
      const code = err && err.code;
      const transient = code === 'EPERM' || code === 'EBUSY';
      if (!transient || attempt >= delays.length) {
        throw err;
      }
      const delayMs = Number(delays[attempt]) || 0;
      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }
}

const builtinAsar = {
  uncache(archivePath) {
    return invalidateAsarHeaderCache(archivePath);
  },

  uncacheAll() {
    return invalidateAsarHeaderCache(null);
  },

  getHeaderCacheStats() {
    return getAsarHeaderCacheStats();
  },

  resetHeaderCacheStats(options = {}) {
    return resetAsarHeaderCacheStats(options);
  },

  extractFile(archivePath, relPath, options = {}) {
    const rawFs = options._rawFs || getRawFs();
    const { header, baseOffset, archiveSize } = readHeader(archivePath, rawFs);
    const node = getNode(header, relPath);
    if (node.files && typeof node.files === 'object') {
      throw new Error(`Cannot extract directory entry as file from ASAR: ${relPath}`);
    }
    if (node.unpacked) {
      const fallbackSize = parseValidatedUnpackedSize(node, relPath);
      const unpackedSrc = resolveUnpackedSource(archivePath, normalizeAsarLookupParts(relPath).join(path.sep), rawFs, options);
      if (rawFs.existsSync(unpackedSrc)) {
        return rawFs.readFileSync(unpackedSrc);
      }
      if (options?.allowMissingUnpacked === true) {
        return Buffer.alloc(fallbackSize);
      }
      throw createMissingUnpackedError(relPath, unpackedSrc);
    }
    const { size, readPos } = parseValidatedPackedRange(node, baseOffset, archiveSize, relPath);
    const buf = Buffer.alloc(size);
    if (size === 0) return buf;
    const fd = rawFs.openSync(path.resolve(archivePath), 'r');
    try {
      const bytesRead = rawFs.readSync(fd, buf, 0, size, readPos);
      if (bytesRead !== size) {
        throw new Error(`Truncated ASAR entry payload for ${relPath}: expected ${size} bytes, got ${bytesRead}`);
      }
      return buf;
    } finally {
      rawFs.closeSync(fd);
    }
  },

  statFile(archivePath, relPath, options = {}) {
    const rawFs = options._rawFs || getRawFs();
    const { header, baseOffset, archiveSize } = readHeader(archivePath, rawFs);
    const node = getNode(header, relPath);
    if (!node.files && !node.link) {
      if (node.unpacked) {
        parseValidatedUnpackedSize(node, relPath);
      } else {
        parseValidatedPackedRange(node, baseOffset, archiveSize, relPath);
      }
    }
    return cloneHeaderNode(node);
  },

  listPackage(archivePath, options = {}) {
    const rawFs = options._rawFs || getRawFs();
    const entry = readHeader(archivePath, rawFs);
    if (Array.isArray(entry.fileList)) {
      return entry.fileList.slice();
    }
    const list = [];
    function walk(tree, prefix) {
      for (const [name, info] of Object.entries(tree.files || {})) {
        assertSafeEntryName(name, `${prefix}/${name}`);
        const cur = prefix + '/' + name;
        list.push(cur);
        if (info && info.files && typeof info.files === 'object') walk(info, cur);
      }
    }
    walk(entry.header, '');
    entry.fileList = list;
    return list.slice();
  },

  listUnpackedPaths(archivePath, options = {}) {
    const rawFs = options._rawFs || getRawFs();
    const entry = readHeader(archivePath, rawFs);
    if (Array.isArray(entry.unpackedList)) {
      return entry.unpackedList.slice();
    }
    const unpacked = [];
    function walk(tree, prefix) {
      for (const [name, info] of Object.entries(tree.files || {})) {
        assertSafeEntryName(name, prefix ? `${prefix}/${name}` : name);
        const cur = prefix ? `${prefix}/${name}` : name;
        if (info && info.unpacked) {
          unpacked.push(cur);
        }
        if (info && info.files && typeof info.files === 'object') {
          walk(info, cur);
        }
      }
    }
    walk(entry.header, '');
    entry.unpackedList = unpacked;
    return unpacked.slice();
  },

  extractAll(archivePath, destDir, options = {}) {
    const rawFs = options._rawFs || getRawFs();
    const resolvedDestRoot = path.resolve(destDir);
    const { header, baseOffset, archiveSize } = readHeader(archivePath, rawFs);
    const fd = rawFs.openSync(path.resolve(archivePath), 'r');
    try {
      function assertInsideDest(targetPath, relLabel) {
        const relCheck = path.relative(resolvedDestRoot, path.resolve(targetPath));
        if (!relCheck || relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
          throw new Error(`Unsafe ASAR extract target outside destination directory: ${relLabel}`);
        }
      }
      function walk(tree, currentDir, relDir) {
        rawFs.mkdirSync(currentDir, { recursive: true });
        for (const [name, info] of Object.entries(tree.files || {})) {
          const relPath = relDir ? path.join(relDir, name) : name;
          assertSafeEntryName(name, relPath);
          if (!info || typeof info !== 'object') {
            throw new Error(`Invalid ASAR entry metadata for ${relPath}`);
          }
          const targetPath = path.join(currentDir, name);
          assertInsideDest(targetPath, relPath);
          if (info.files && typeof info.files === 'object') {
            walk(info, targetPath, relPath);
          } else if (info.unpacked) {
            parseValidatedUnpackedSize(info, relPath);
            const unpackedSrc = resolveUnpackedSource(archivePath, relPath, rawFs, options);
            if (rawFs.existsSync(unpackedSrc)) {
              rawFs.mkdirSync(path.dirname(targetPath), { recursive: true });
              rawFs.copyFileSync(unpackedSrc, targetPath);
            } else if (options?.allowMissingUnpacked === true) {
              rawFs.mkdirSync(path.dirname(targetPath), { recursive: true });
              rawFs.writeFileSync(targetPath, Buffer.alloc(0));
            } else {
              throw createMissingUnpackedError(relPath, unpackedSrc);
            }
          } else if (info.link) {
            continue;
          } else {
            const { size, readPos } = parseValidatedPackedRange(info, baseOffset, archiveSize, relPath);
            const buf = Buffer.alloc(size);
            if (size > 0) {
              const bytesRead = rawFs.readSync(fd, buf, 0, size, readPos);
              if (bytesRead !== size) {
                throw new Error(`Truncated ASAR entry payload for ${relPath}: expected ${size} bytes, got ${bytesRead}`);
              }
            }
            rawFs.writeFileSync(targetPath, buf);
          }
        }
      }
      walk(header, resolvedDestRoot, '');
    } finally {
      rawFs.closeSync(fd);
    }
  },

  async createPackage(srcDir, destAsar, options = {}) {
    return this.createPackageWithOptions(srcDir, destAsar, options);
  },

  async createPackageWithOptions(srcDir, destAsar, options = {}) {
    const rawFs = options._rawFs || getRawFs();
    const resolvedSrcDir = path.resolve(srcDir);
    const resolvedDestAsar = path.resolve(destAsar);
    const destDir = path.dirname(resolvedDestAsar);
    const destBase = path.basename(resolvedDestAsar);
    let offset = 0;
    const packedFileEntries = [];
    const scratchBuf = Buffer.allocUnsafe(ASAR_STREAM_COPY_CHUNK_SIZE);
    const unpackedSet = options.unpackedPaths instanceof Set ? options.unpackedPaths : null;
    const unpackMatcher = unpackedSet
      ? (relPosix => unpackedSet.has(relPosix))
      : (typeof options.unpackMatcher === 'function'
        ? options.unpackMatcher
        : (options.unpackDir ? (relPosix => relPosix.includes('chrome-devtools-mcp')) : () => false));

    function build(currentDir, relPosix) {
      const files = {};
      const entries = rawFs.readdirSync(currentDir, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(currentDir, entry.name);
        const childPosix = relPosix ? `${relPosix}/${entry.name}` : entry.name;
        const isUnpacked = unpackMatcher(childPosix);
        if (entry.isDirectory()) {
          const node = { files: build(fullPath, childPosix) };
          if (isUnpacked) node.unpacked = true;
          files[entry.name] = node;
        } else if (entry.isSymbolicLink()) {
          const rawTarget = rawFs.readlinkSync(fullPath);
          const resolvedTarget = path.resolve(path.dirname(fullPath), rawTarget);
          const relFromRoot = path.relative(resolvedSrcDir, resolvedTarget);
          const linkValue = (relFromRoot && !relFromRoot.startsWith('..') && !path.isAbsolute(relFromRoot))
            ? relFromRoot.split(path.sep).join('/')
            : rawTarget;
          const linkNode = { link: linkValue };
          if (isUnpacked) linkNode.unpacked = true;
          files[entry.name] = linkNode;
        } else if (entry.isFile()) {
          const { size, integrity } = computeFileIntegrityStreaming(fullPath, scratchBuf, rawFs);
          if (isUnpacked) {
            const unpackedTarget = path.join(resolvedDestAsar + '.unpacked', childPosix);
            if (normalizeTargetPathForCompare(fullPath) !== normalizeTargetPathForCompare(unpackedTarget)) {
              rawFs.mkdirSync(path.dirname(unpackedTarget), { recursive: true });
              rawFs.copyFileSync(fullPath, unpackedTarget);
            }
            files[entry.name] = { size, unpacked: true, integrity };
          } else {
            files[entry.name] = { size, offset: String(offset), integrity };
            offset += size;
            packedFileEntries.push({ fullPath, size });
          }
        }
      }
      return files;
    }

    const headerObj = { files: build(resolvedSrcDir, '') };
    const jsonBuf = Buffer.from(JSON.stringify(headerObj), 'utf8');
    const jsonSize = jsonBuf.length;
    const padding = (4 - (jsonSize % 4)) % 4;
    const alignedSize = jsonSize + padding;
    const headerBuf = Buffer.alloc(16 + alignedSize);
    headerBuf.writeUInt32LE(4, 0);
    headerBuf.writeUInt32LE(8 + alignedSize, 4);
    headerBuf.writeUInt32LE(4 + alignedSize, 8);
    headerBuf.writeUInt32LE(jsonSize, 12);
    jsonBuf.copy(headerBuf, 16);

    rawFs.mkdirSync(destDir, { recursive: true });
    const tempSuffix = `${process.pid}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
    const tempAsarPath = path.join(destDir, `${destBase}.ag-pack-${tempSuffix}.tmp`);
    let destFd = null;
    let committed = false;
    try {
      destFd = rawFs.openSync(tempAsarPath, 'w');
      writeBufferAllSync(rawFs, destFd, headerBuf, headerBuf.length);
      for (const item of packedFileEntries) {
        if (item.size === 0) continue;
        const srcFd = rawFs.openSync(item.fullPath, 'r');
        let copiedBytes = 0;
        try {
          while (true) {
            const bytesRead = rawFs.readSync(srcFd, scratchBuf, 0, scratchBuf.length, null);
            if (bytesRead <= 0) break;
            writeBufferAllSync(rawFs, destFd, scratchBuf, bytesRead);
            copiedBytes += bytesRead;
          }
        } finally {
          rawFs.closeSync(srcFd);
        }
        if (copiedBytes !== item.size) {
          throw new Error(`ASAR source file changed during packaging (${item.fullPath}): expected ${item.size} bytes, copied ${copiedBytes}`);
        }
      }
      if (typeof rawFs.fsyncSync === 'function') {
        try { rawFs.fsyncSync(destFd); } catch {}
      }
      rawFs.closeSync(destFd);
      destFd = null;
      await renameAsarWithTransientRetry(rawFs, tempAsarPath, resolvedDestAsar, options);
      committed = true;
      bumpAsarWriteEpoch(resolvedDestAsar);
    } finally {
      if (destFd !== null) {
        try { rawFs.closeSync(destFd); } catch {}
      }
      if (!committed) {
        try {
          if (rawFs.existsSync(tempAsarPath)) rawFs.unlinkSync(tempAsarPath);
        } catch {}
      }
    }
  }
};

function loadAsarEngine() {
  const home = os.homedir();
  const candidates = ['@electron/asar', 'asar'];
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    candidates.push(
      path.join(localAppData, 'Programs', 'Antigravity IDE', 'resources', 'app', 'node_modules', 'asar'),
      path.join(localAppData, 'AntigravityChinese', 'source', 'node_modules', '@electron', 'asar')
    );
  }
  for (const p of candidates) {
    try { return require(p); } catch {}
  }
  return builtinAsar;
}

let cachedWslBridgeUtils = undefined;
function loadWslBridgeUtils() {
  if (cachedWslBridgeUtils !== undefined) return cachedWslBridgeUtils;
  try {
    cachedWslBridgeUtils = require('./wsl-bridge-utils');
  } catch {
    cachedWslBridgeUtils = null;
  }
  return cachedWslBridgeUtils;
}

function isTestIsolationActive() {
  return Boolean(
    process.env.AG_METER_TEST_MODE === '1'
    || process.env.NODE_ENV === 'test'
    || process.env.NODE_TEST_CONTEXT
  );
}

function shouldEnableWslBridge(options = {}) {
  if (options && options.enableWslBridge === false) return false;
  if (options && options.enableWslBridge === true) return true;
  if (isTestIsolationActive()) return false;
  return true;
}

function buildWslBridgeOptions(options = {}, env, platform, home) {
  const out = {
    platform,
    env,
    homeDir: home
  };
  if (options && typeof options === 'object') {
    if (typeof options.procVersion === 'string') out.procVersion = options.procVersion;
    if (options.mountPrefix !== undefined) out.mountPrefix = options.mountPrefix;
    if (typeof options.wslConfContent === 'string') out.wslConfContent = options.wslConfContent;
    if (options.systemDrive !== undefined) out.systemDrive = options.systemDrive;
    if (options.winUsersRoot !== undefined) out.winUsersRoot = options.winUsersRoot;
    if (options.fs) out.fs = options.fs;
    if (options.noCache !== undefined) out.noCache = options.noCache;
  }
  return out;
}

function resolveCrossPlatformPath(rawPath, platform) {
  const str = String(rawPath).trim();
  if ((platform === 'linux' || platform === 'darwin') && process.platform === 'win32' && str.startsWith('/')) {
    return path.posix.resolve(str);
  }
  return path.resolve(str);
}

function ensureDirSafe(dirPath, options = {}) {
  if (options && options.fs) {
    if (typeof options.fs.mkdirSync === 'function') {
      options.fs.mkdirSync(dirPath, { recursive: true });
    }
    return;
  }
  fs.mkdirSync(dirPath, { recursive: true });
}

function getAppDataDir(options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const env = opts.env || process.env || {};
  const platform = opts.platform || process.platform;
  if (typeof opts.appDataDir === 'string' && opts.appDataDir.trim()) {
    return resolveCrossPlatformPath(opts.appDataDir, platform);
  }
  const explicitAppData = typeof env.APPDATA === 'string' ? env.APPDATA.trim() : '';
  if (explicitAppData) return explicitAppData;
  const home = opts.homeDir || os.homedir();
  if (platform === 'win32') {
    return path.join(home, 'AppData', 'Roaming');
  }
  if (platform === 'darwin') {
    return path.join(home, 'Library', 'Application Support');
  }
  const xdgConfigHome = typeof env.XDG_CONFIG_HOME === 'string' ? env.XDG_CONFIG_HOME.trim() : '';
  if (xdgConfigHome) {
    return xdgConfigHome;
  }
  const defaultLinuxConfig = path.join(home, '.config');
  if (platform === 'linux' && shouldEnableWslBridge(opts)) {
    const wslUtils = loadWslBridgeUtils();
    if (wslUtils && typeof wslUtils.detectWslRuntime === 'function' && typeof wslUtils.probeWindowsHostPathsFromWsl === 'function') {
      const bridgeOpts = buildWslBridgeOptions(opts, env, platform, home);
      const runtime = wslUtils.detectWslRuntime(bridgeOpts);
      if (runtime && runtime.isWsl) {
        const fsImpl = opts.fs || fs;
        const localAntigravityDir = (process.platform === 'win32' && String(home).startsWith('/'))
          ? path.posix.join(String(home), '.config', 'Antigravity')
          : path.join(defaultLinuxConfig, 'Antigravity');
        let hasLocalHostDir = false;
        try {
          hasLocalHostDir = Boolean(fsImpl.existsSync(localAntigravityDir));
        } catch {}
        if (!hasLocalHostDir) {
          const probe = wslUtils.probeWindowsHostPathsFromWsl(bridgeOpts);
          if (probe && probe.winHostAppDataDir && probe.exists?.winHostAppData) {
            const winHostDirNorm = String(probe.winHostAppDataDir).replace(/\\/g, '/').replace(/\/+$/, '');
            const parentRoamingPosix = path.posix.dirname(winHostDirNorm);
            if (parentRoamingPosix && parentRoamingPosix !== '.' && parentRoamingPosix !== '/') {
              return resolveCrossPlatformPath(parentRoamingPosix, platform);
            }
          }
        }
      }
    }
  }
  return defaultLinuxConfig;
}

function getStateDir(options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const env = opts.env || process.env || {};
  const platform = opts.platform || process.platform;
  const home = opts.homeDir || os.homedir();

  if (typeof opts.stateDir === 'string' && opts.stateDir.trim()) {
    const customDir = resolveCrossPlatformPath(opts.stateDir, platform);
    ensureDirSafe(customDir, opts);
    return customDir;
  }

  const envStateDir = typeof env.AG_METER_STATE_DIR === 'string' ? env.AG_METER_STATE_DIR.trim() : '';
  if (envStateDir) {
    const customDir = resolveCrossPlatformPath(envStateDir, platform);
    ensureDirSafe(customDir, opts);
    return customDir;
  }

  const xdgStateHome = typeof env.XDG_STATE_HOME === 'string' ? env.XDG_STATE_HOME.trim() : '';
  if (platform === 'linux' && !xdgStateHome && shouldEnableWslBridge(opts)) {
    const wslUtils = loadWslBridgeUtils();
    if (wslUtils && typeof wslUtils.resolveWslSharedStateDir === 'function') {
      const bridgeOpts = buildWslBridgeOptions(opts, env, platform, home);
      const shared = wslUtils.resolveWslSharedStateDir(bridgeOpts);
      if (shared && shared.runtime?.isWsl && shared.bridgedToWindows && shared.stateDir) {
        const bridgedDir = resolveCrossPlatformPath(shared.stateDir, platform);
        ensureDirSafe(bridgedDir, opts);
        return bridgedDir;
      }
    }
  }

  let dir;
  if (platform === 'win32') {
    const base = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    dir = path.join(base, 'AntigravityContextMeter');
  } else if (platform === 'darwin') {
    dir = (process.platform === 'win32' && String(home).startsWith('/'))
      ? path.posix.join(String(home), 'Library', 'Application Support', 'AntigravityContextMeter')
      : path.join(home, 'Library', 'Application Support', 'AntigravityContextMeter');
  } else {
    const base = xdgStateHome || (
      (process.platform === 'win32' && String(home).startsWith('/'))
        ? path.posix.join(String(home), '.local', 'state')
        : path.join(home, '.local', 'state')
    );
    dir = (process.platform === 'win32' && String(base).startsWith('/'))
      ? path.posix.join(String(base), 'AntigravityContextMeter')
      : path.join(base, 'AntigravityContextMeter');
  }
  ensureDirSafe(dir, opts);
  return dir;
}

function isIsolatedTestPath(targetPath) {
  if (!targetPath || typeof targetPath !== 'string') return false;
  const resolved = path.resolve(targetPath);
  const candidates = [os.tmpdir()];
  try {
    candidates.push(fs.realpathSync(os.tmpdir()));
  } catch {}
  try {
    if (fs.existsSync(resolved)) {
      const realTarget = fs.realpathSync(resolved);
      for (const tmpBase of candidates) {
        if (tmpBase && realTarget.toLowerCase().startsWith(path.resolve(tmpBase).toLowerCase())) {
          return true;
        }
      }
    }
  } catch {}
  const lower = resolved.toLowerCase().replace(/\\/g, '/');
  for (const tmpBase of candidates) {
    if (tmpBase && lower.startsWith(path.resolve(tmpBase).toLowerCase().replace(/\\/g, '/'))) {
      return true;
    }
  }
  return (
    lower.startsWith('/tmp/') ||
    lower.startsWith('/private/tmp/') ||
    lower.startsWith('/var/folders/') ||
    lower.startsWith('/private/var/folders/')
  );
}

function normalizeTargetPathForCompare(targetPath) {
  if (!targetPath || typeof targetPath !== 'string') return '';
  const resolved = path.resolve(targetPath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function computeLegacyCaseSensitiveAsarTargetKey(asarPath) {
  if (!asarPath || typeof asarPath !== 'string') return 'default';
  return crypto.createHash('sha256').update(path.resolve(asarPath)).digest('hex').slice(0, 8);
}

function resolveExistingBaseBackupPath(backupDir, hostVersion, asarPath, rawFs = getRawFs(), platform = process.platform) {
  const targetKey = computeAsarTargetKey(asarPath, platform);
  const legacyTargetKey = computeLegacyCaseSensitiveAsarTargetKey(asarPath);
  const primaryPath = path.join(backupDir, `app-${hostVersion}-${targetKey}-base.asar`);
  if (rawFs.existsSync(primaryPath)) {
    return {
      backupPath: primaryPath,
      primaryPath,
      targetKey,
      legacyTargetKey: legacyTargetKey !== targetKey ? legacyTargetKey : null,
      usedLegacyFallback: false
    };
  }
  if (legacyTargetKey && legacyTargetKey !== targetKey) {
    const legacyPath = path.join(backupDir, `app-${hostVersion}-${legacyTargetKey}-base.asar`);
    if (rawFs.existsSync(legacyPath)) {
      return {
        backupPath: legacyPath,
        primaryPath,
        targetKey,
        legacyTargetKey,
        usedLegacyFallback: true
      };
    }
  }
  return {
    backupPath: primaryPath,
    primaryPath,
    targetKey,
    legacyTargetKey: legacyTargetKey !== targetKey ? legacyTargetKey : null,
    usedLegacyFallback: false
  };
}

function computeAsarTargetKey(asarPath, platform = process.platform) {
  if (!asarPath || typeof asarPath !== 'string') return 'default';
  const resolved = path.resolve(asarPath);
  const keyInput = platform === 'win32' ? resolved.toLowerCase() : resolved;
  return crypto.createHash('sha256').update(keyInput).digest('hex').slice(0, 8);
}

function normalizeAsarPathCandidate(inputPath, rawFs = getRawFs()) {
  if (!inputPath || typeof inputPath !== 'string') return null;
  const cleaned = inputPath
    .trim()
    .replace(/,\s*-?\d+$/, '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim();
  if (!cleaned) return null;
  const resolved = path.resolve(cleaned);
  try {
    if (!rawFs.existsSync(resolved)) return null;
    const st = rawFs.statSync(resolved);
    if (st.isDirectory()) {
      const dirCandidates = [
        path.join(resolved, 'Contents', 'Resources', 'app.asar'),
        path.join(resolved, 'resources', 'app.asar'),
        path.join(resolved, 'Resources', 'app.asar'),
        path.join(resolved, 'app.asar')
      ];
      for (const p of dirCandidates) {
        if (rawFs.existsSync(p) && !rawFs.statSync(p).isDirectory()) return path.resolve(p);
      }
      return null;
    }
    if (resolved.toLowerCase().endsWith('.asar')) {
      return resolved;
    }
    const exeDir = path.dirname(resolved);
    const exeCandidates = [
      path.join(exeDir, 'resources', 'app.asar'),
      path.join(exeDir, '..', 'Resources', 'app.asar'),
      path.join(exeDir, 'app.asar')
    ];
    for (const p of exeCandidates) {
      if (rawFs.existsSync(p) && !rawFs.statSync(p).isDirectory()) return path.resolve(p);
    }
  } catch {}
  return null;
}

function resolveAsarFromPathOrDir(rawPath, rawFs = getRawFs()) {
  if (!rawPath || typeof rawPath !== 'string' || !rawPath.trim()) return null;
  const strict = normalizeAsarPathCandidate(rawPath, rawFs);
  if (strict) return strict;
  const cleaned = rawPath
    .trim()
    .replace(/,\s*-?\d+$/, '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim();
  if (!cleaned) return null;
  const resolved = path.resolve(cleaned);
  try {
    if (!rawFs.existsSync(resolved)) return null;
    const st = rawFs.statSync(resolved);
    if (st.isDirectory()) return null;
    return resolved;
  } catch {
    return null;
  }
}

function deriveHostResourcesDirFromAsar(asarPath) {
  if (!asarPath || typeof asarPath !== 'string' || !asarPath.trim()) return null;
  const resolved = path.resolve(asarPath.trim());
  const resourcesDir = path.dirname(resolved);
  const installDir = path.basename(resourcesDir).toLowerCase() === 'resources'
    ? path.dirname(resourcesDir)
    : resourcesDir;
  return { asarPath: resolved, resourcesDir, installDir };
}

function inspectCustomAsarPath(rawPath, options = {}) {
  const rawFs = getRawFs();
  const input = typeof rawPath === 'string' ? rawPath.trim() : '';
  if (!input) {
    return { ok: false, asarPath: null, installDir: null, hostVersion: null, error: '路径不能为空' };
  }
  const resolvedAsar = resolveAsarFromPathOrDir(input, rawFs);
  if (!resolvedAsar || !rawFs.existsSync(resolvedAsar)) {
    return {
      ok: false,
      asarPath: null,
      installDir: null,
      hostVersion: null,
      error: `未在指定位置找到可用的 app.asar: ${input}`
    };
  }
  try {
    const st = rawFs.statSync(resolvedAsar);
    if (!st.isFile()) {
      return { ok: false, asarPath: null, installDir: null, hostVersion: null, error: `目标不是有效文件: ${resolvedAsar}` };
    }
  } catch (e) {
    return { ok: false, asarPath: null, installDir: null, hostVersion: null, error: e?.message || '无法读取目标文件' };
  }
  let hostVersion = null;
  try {
    const pkgBuf = builtinAsar.extractFile(resolvedAsar, 'package.json', { customPath: resolvedAsar });
    const pkg = JSON.parse(pkgBuf.toString('utf8'));
    hostVersion = typeof pkg?.version === 'string' ? pkg.version : null;
    builtinAsar.statFile(resolvedAsar, 'dist/utils.js');
  } catch (e) {
    return {
      ok: false,
      asarPath: resolvedAsar,
      installDir: deriveHostResourcesDirFromAsar(resolvedAsar)?.installDir || null,
      hostVersion: null,
      error: `指定路径不是有效的 Antigravity 宿主 app.asar: ${e?.message || '缺少 dist/utils.js'}`
    };
  }
  const derived = deriveHostResourcesDirFromAsar(resolvedAsar);
  return {
    ok: true,
    asarPath: resolvedAsar,
    resourcesDir: derived?.resourcesDir || null,
    installDir: derived?.installDir || null,
    hostVersion,
    error: null
  };
}

function getConfiguredCustomAsarPath(options = {}) {
  const rawFs = getRawFs();
  const stateDir = options.stateDir
    ? path.resolve(String(options.stateDir))
    : (() => { try { return getStateDir(); } catch { return null; } })();
  if (!stateDir) return null;
  try {
    const modPath = path.join(stateDir, 'modules.json');
    if (!rawFs.existsSync(modPath)) return null;
    const modCfg = JSON.parse(rawFs.readFileSync(modPath, 'utf8'));
    const custom = modCfg?.modules?.hostInstall?.customPath;
    if (typeof custom === 'string' && custom.trim()) {
      return path.resolve(custom.trim());
    }
  } catch {}
  return null;
}

function saveConfiguredCustomAsarPath(rawPath, options = {}) {
  const stateDir = options.stateDir ? path.resolve(String(options.stateDir)) : getStateDir();
  if (
    process.env.AG_METER_TEST_MODE === '1' &&
    options.allowNonIsolatedInTest !== true &&
    !isIsolatedTestPath(stateDir)
  ) {
    throw new Error(`测试模式禁止写入非隔离配置目录: ${stateDir}`);
  }
  const { loadModulesConfig, saveModulesConfig } = require('./modules-config');
  const trimmed = typeof rawPath === 'string' ? rawPath.trim() : '';
  if (!trimmed) {
    const cfg = loadModulesConfig({ stateDir, allowLegacyMigration: false });
    cfg.modules.hostInstall = { customPath: null, lastUpdated: new Date().toISOString() };
    saveModulesConfig(cfg, { stateDir });
    return { ok: true, cleared: true, customPath: null, asarPath: null, hostVersion: null };
  }
  const check = inspectCustomAsarPath(trimmed, options);
  if (!check.ok) {
    return check;
  }
  const cfg = loadModulesConfig({ stateDir, allowLegacyMigration: false });
  cfg.modules.hostInstall = {
    customPath: check.asarPath,
    lastUpdated: new Date().toISOString()
  };
  saveModulesConfig(cfg, { stateDir });
  return {
    ok: true,
    cleared: false,
    customPath: check.asarPath,
    asarPath: check.asarPath,
    installDir: check.installDir,
    resourcesDir: check.resourcesDir,
    hostVersion: check.hostVersion
  };
}

function clearConfiguredCustomAsarPath(options = {}) {
  return saveConfiguredCustomAsarPath('', options);
}

function getSavedCustomAsarPath(options = {}) {
  const rawFs = getRawFs();
  try {
    const fromModules = getConfiguredCustomAsarPath(options);
    if (fromModules) {
      const norm = normalizeAsarPathCandidate(fromModules, rawFs);
      if (norm) return norm;
    }
  } catch {}
  try {
    const home = options.homeDir || process.env.USERPROFILE || os.homedir();
    const agDir = options.agDir
      || (process.env.AG_DIR ? path.resolve(process.env.AG_DIR) : path.join(home, '.gemini', 'antigravity'));
    const cfgPath = agDir.endsWith('.json') ? agDir : path.join(agDir, 'custom_plan_v1.json');
    if (!rawFs.existsSync(cfgPath)) return null;
    const raw = JSON.parse(rawFs.readFileSync(cfgPath, 'utf8'));
    const saved = raw?.uiPreferences?.customInstallPath || raw?.customInstallPath || '';
    if (typeof saved !== 'string' || !saved.trim()) return null;
    return normalizeAsarPathCandidate(saved, rawFs);
  } catch {}
  return null;
}

function collectLinuxOptSubpaths(subPathGroups, options = {}) {
  const home = options.homeDir || os.homedir();
  const fsImpl = options.fs || getRawFs();
  const pathMod = options.path || path;
  const groups = Array.isArray(subPathGroups?.[0]) ? subPathGroups : [subPathGroups];
  const results = [];
  const seen = new Set();
  const pushSegments = (baseDir) => {
    for (const segs of groups) {
      if (!Array.isArray(segs) || !segs.length) continue;
      const cand = pathMod.join(baseDir, ...segs);
      if (!seen.has(cand)) {
        seen.add(cand);
        results.push(cand);
      }
    }
  };
  const optDir = pathMod.join(home, '.local', 'opt');
  pushSegments(pathMod.join(optDir, 'antigravity'));
  try {
    if (fsImpl.existsSync(optDir) && typeof fsImpl.readdirSync === 'function') {
      const entries = fsImpl.readdirSync(optDir)
        .filter((name) => /^antigravity(?:[-_].*)?$/i.test(String(name || '')))
        .sort((a, b) => String(b).localeCompare(String(a), undefined, { numeric: true, sensitivity: 'base' }));
      for (const name of entries) {
        pushSegments(pathMod.join(optDir, String(name)));
      }
    }
  } catch {}
  return results;
}

const SYSTEM_ASAR_PROBE_TTL_MS = 60 * 1000;
const SYSTEM_ASAR_PROBE_CACHE_MAX = 32;
const systemAsarProbeCache = new Map();

function buildSystemAsarProbeCacheKey(platform = process.platform, homeDir = null) {
  const effPlatform = String(platform || process.platform).trim();
  const rawHome = (typeof homeDir === 'string' && homeDir.trim()) ? homeDir.trim() : (os.homedir() || '');
  const normHome = effPlatform === 'win32' ? rawHome.toLowerCase() : rawHome;
  return `${effPlatform}::${normHome}`;
}

function clearSystemAsarProbeCache() {
  systemAsarProbeCache.clear();
}

function setBoundedSystemAsarProbeCache(key, entry) {
  if (systemAsarProbeCache.has(key)) systemAsarProbeCache.delete(key);
  systemAsarProbeCache.set(key, entry);
  while (systemAsarProbeCache.size > SYSTEM_ASAR_PROBE_CACHE_MAX) {
    const oldest = systemAsarProbeCache.keys().next().value;
    if (oldest === undefined) break;
    systemAsarProbeCache.delete(oldest);
  }
}

function probeInstalledAsarPaths(options = {}) {
  const rawFs = options.fs || getRawFs();
  const platform = options.platform || process.platform;
  const execFileSyncImpl = typeof options._execFileSync === 'function' ? options._execFileSync : execFileSync;
  if (typeof options._probeSystemPaths === 'function') {
    try {
      const probed = options._probeSystemPaths(platform);
      const list = Array.isArray(probed) ? probed : (probed ? [probed] : []);
      for (const item of list) {
        const norm = normalizeAsarPathCandidate(item, rawFs);
        if (norm) return norm;
      }
    } catch {}
    return null;
  }
  const allowControlledTestProbe = Boolean(
    options._allowProbeInTest === true && typeof options._execFileSync === 'function'
  );
  if (
    !allowControlledTestProbe && (
      options.disableSystemProbe === true ||
      process.env.AG_METER_DISABLE_SYSTEM_PROBE === '1' ||
      process.env.AG_METER_TEST_MODE === '1' ||
      process.env.NODE_ENV === 'test' ||
      process.env.NODE_TEST_CONTEXT
    )
  ) {
    return null;
  }
  const home = options.homeDir || os.homedir();
  const probeCacheKey = buildSystemAsarProbeCacheKey(platform, home);
  const cachedProbe = systemAsarProbeCache.get(probeCacheKey);
  if (cachedProbe && Date.now() - cachedProbe.at < SYSTEM_ASAR_PROBE_TTL_MS && (!cachedProbe.value || rawFs.existsSync(cachedProbe.value))) {
    return cachedProbe.value;
  }
  const candidates = [];
  try {
    if (platform === 'win32') {
      const psScript = [
        "$p = @(Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Path -Unique);",
        "$r = @('HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*') | ForEach-Object { Get-ItemProperty $_ -ErrorAction SilentlyContinue } | Where-Object { $_.DisplayName -like '*Antigravity*' } | ForEach-Object { $_.InstallLocation; $_.DisplayIcon };",
        "@($p + $r) | Where-Object { $_ } | Select-Object -Unique"
      ].join(' ');
      const out = execFileSyncImpl('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
        timeout: 2500,
        encoding: 'utf8',
        windowsHide: true
      });
      for (const line of String(out || '').split(/\r?\n/)) {
        if (line.trim()) candidates.push(line.trim());
      }
    } else if (platform === 'darwin') {
      const out = execFileSyncImpl('ps', ['-axo', 'comm='], { timeout: 2000, encoding: 'utf8', windowsHide: true });
      for (const line of String(out || '').split(/\r?\n/)) {
        if (/antigravity(?:\s+ide)?\.app\/contents\/macos\//i.test(line)) {
          candidates.push(line.trim());
        }
      }
    } else {
      try {
        const psOut = execFileSyncImpl('ps', ['-eo', 'args='], { timeout: 2000, encoding: 'utf8', windowsHide: true });
        for (const line of String(psOut || '').split(/\r?\n/)) {
          const trimmed = line.trim();
          if (!trimmed || (!/antigravity/i.test(trimmed) && !/\/resources\/bin\/language_server\b/i.test(trimmed))) continue;
          const lsMatch = trimmed.match(/^(.*?\/resources\/bin\/language_server)(?:\s|$)/);
          if (lsMatch?.[1]) {
            const derivedAsar = path.resolve(lsMatch[1].trim(), '..', '..', 'app.asar');
            candidates.push(derivedAsar);
          }
          const asarMatch = trimmed.match(/(?:^|\s|--app=)(["']?)((?:\/[^\s"']+|"[^"]+"|'[^']+')\/resources\/app\.asar)\1/);
          if (asarMatch?.[2]) {
            candidates.push(asarMatch[2].replace(/^["']|["']$/g, ''));
          }
          const exeMatch = trimmed.match(/^(?:"([^"]+)"|'([^']+)'|(\S+))/);
          const exeTok = exeMatch ? (exeMatch[1] || exeMatch[2] || exeMatch[3] || '').trim() : '';
          if (exeTok && /antigravity/i.test(exeTok) && exeTok.startsWith('/')) {
            candidates.push(exeTok);
            try { candidates.push(rawFs.realpathSync(exeTok)); } catch {}
          }
        }
      } catch {}
      try {
        const whichOut = execFileSyncImpl('which', ['antigravity'], { timeout: 2000, encoding: 'utf8', windowsHide: true });
        for (const line of String(whichOut || '').split(/\r?\n/)) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          candidates.push(trimmed);
          try { candidates.push(rawFs.realpathSync(trimmed)); } catch {}
        }
      } catch {}
      try {
        const desktopDirs = [
          path.join(home, '.local', 'share', 'applications'),
          '/usr/share/applications',
          '/usr/local/share/applications'
        ];
        for (const dDir of desktopDirs) {
          try {
            if (!rawFs.existsSync(dDir)) continue;
            for (const fname of rawFs.readdirSync(dDir)) {
              if (!/antigravity.*\.desktop$/i.test(String(fname || ''))) continue;
              const content = rawFs.readFileSync(path.join(dDir, String(fname)), 'utf8');
              const execMatch = content.match(/^Exec=(.+)$/m);
              if (!execMatch?.[1]) continue;
              const rawCmd = execMatch[1].trim().replace(/^env(?:\s+[A-Za-z_][A-Za-z0-9_]*=\S+)*\s+/, '');
              const binMatch = rawCmd.match(/^(?:"([^"]+)"|'([^']+)'|(\S+))/);
              const binTok = binMatch ? (binMatch[1] || binMatch[2] || binMatch[3] || '').trim() : '';
              if (binTok && binTok.startsWith('/')) {
                candidates.push(binTok);
                try { candidates.push(rawFs.realpathSync(binTok)); } catch {}
              }
            }
          } catch {}
        }
      } catch {}
    }
  } catch {}
  for (const item of candidates) {
    const norm = normalizeAsarPathCandidate(item, rawFs);
    if (norm) {
      setBoundedSystemAsarProbeCache(probeCacheKey, { at: Date.now(), value: norm });
      return norm;
    }
  }
  setBoundedSystemAsarProbeCache(probeCacheKey, { at: Date.now(), value: null });
  return null;
}

function probeWindowsFallbackAsarCandidates(options = {}) {
  const results = [];
  const seen = new Set();
  const push = (p, source) => {
    if (!p || typeof p !== 'string' || !p.trim()) return;
    const resolved = path.resolve(p.trim());
    const cmp = resolved.toLowerCase();
    if (seen.has(cmp)) return;
    seen.add(cmp);
    results.push({ path: resolved, source });
  };
  if (typeof options._detectRunningHostExe === 'function') {
    try {
      const list = options._detectRunningHostExe() || [];
      for (const exe of Array.isArray(list) ? list : [list]) {
        if (exe) push(exe, 'windows_running_process');
      }
    } catch {}
  }
  if (typeof options._detectShortcutTargets === 'function') {
    try {
      const list = options._detectShortcutTargets() || [];
      for (const sc of Array.isArray(list) ? list : [list]) {
        if (sc) push(sc, 'windows_shortcut');
      }
    } catch {}
  }
  const isTestEnv = Boolean(
    process.env.AG_METER_TEST_MODE === '1'
    || process.env.NODE_TEST_CONTEXT
    || options.disableSystemProbe === true
    || options.homeDir
    || options.localAppData
    || options.programFiles
  );
  if (isTestEnv || (options.platform || process.platform) !== 'win32') {
    return results;
  }
  try {
    const { execFileSync } = require('child_process');
    const psCmd = [
      "$ErrorActionPreference='SilentlyContinue'",
      "$paths = @()",
      "Get-Process -Name 'Antigravity','antigravity' | ForEach-Object { if ($_.Path) { $paths += ('PROC|' + $_.Path) } }",
      "$lnkDirs = @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('StartMenu'), [Environment]::GetFolderPath('CommonStartMenu'))",
      "$ws = New-Object -ComObject WScript.Shell",
      "foreach ($d in $lnkDirs) { if ($d -and (Test-Path $d)) { Get-ChildItem -Path $d -Filter '*Antigravity*.lnk' -Recurse -Depth 3 | ForEach-Object { $t = $ws.CreateShortcut($_.FullName).TargetPath; if ($t) { $paths += ('LNK|' + $t) } } } }",
      "$paths -join \"`n\""
    ].join('; ');
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psCmd], {
      encoding: 'utf8',
      timeout: 2200,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore']
    });
    for (const line of String(out || '').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed.startsWith('PROC|')) push(trimmed.slice(5), 'windows_running_process');
      else if (trimmed.startsWith('LNK|')) push(trimmed.slice(4), 'windows_shortcut');
    }
  } catch {}
  return results;
}

function readRecordedAsarTargets(options = {}) {
  const rawFs = options.fs || getRawFs();
  const stateDir = options.stateDir ? path.resolve(String(options.stateDir)) : null;
  if (!stateDir) return [];
  const manifestPath = path.join(stateDir, 'installation.json');
  const results = [];
  const seen = new Set();
  const pushTarget = (p, meta = {}) => {
    if (!p || typeof p !== 'string' || !p.trim()) return;
    const resolved = path.resolve(p.trim());
    const cmp = normalizeTargetPathForCompare(resolved);
    if (seen.has(cmp)) return;
    seen.add(cmp);
    results.push({ asarPath: resolved, ...meta });
  };
  try {
    const modPath = path.join(stateDir, 'modules.json');
    if (rawFs.existsSync(modPath)) {
      const modCfg = JSON.parse(rawFs.readFileSync(modPath, 'utf8'));
      const customInstallPath = modCfg?.modules?.hostInstall?.customPath;
      if (customInstallPath) {
        pushTarget(customInstallPath, { source: 'configured_custom_path', version: null });
      }
    }
  } catch {}
  try {
    if (rawFs.existsSync(manifestPath)) {
      const parsed = JSON.parse(rawFs.readFileSync(manifestPath, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        if (parsed.installed) {
          pushTarget(parsed.installed, { source: 'recorded_manifest', version: parsed.version || null });
        }
        if (parsed.targets && typeof parsed.targets === 'object') {
          const entries = Object.values(parsed.targets)
            .filter(t => t && typeof t === 'object' && t.installed)
            .sort((a, b) => Date.parse(b.updatedAt || b.installedAt || 0) - Date.parse(a.updatedAt || a.installedAt || 0));
          for (const entry of entries) {
            pushTarget(entry.installed, { source: 'recorded_manifest_target', version: entry.version || null });
          }
        }
      }
    }
  } catch {}
  try {
    const modPath = path.join(stateDir, 'modules.json');
    if (rawFs.existsSync(modPath)) {
      const modCfg = JSON.parse(rawFs.readFileSync(modPath, 'utf8'));
      const guardTarget = modCfg?.modules?.hostGuard?.targetPath;
      if (guardTarget) {
        pushTarget(guardTarget, { source: 'recorded_guard_config', version: null });
      }
    }
  } catch {}
  try {
    const guardStatePath = path.join(stateDir, 'host-guard-state.json');
    if (rawFs.existsSync(guardStatePath)) {
      const guardState = JSON.parse(rawFs.readFileSync(guardStatePath, 'utf8'));
      const guardStateTarget = guardState?.targetPath;
      if (guardStateTarget) {
        pushTarget(guardStateTarget, {
          source: 'recorded_guard_state',
          version: guardState?.hostDiskVersion || guardState?.hostRecordedVersion || null
        });
      }
    }
  } catch {}
  return results;
}

function resolveAsarTarget(customPath = null, options = {}) {
  const rawFs = options.fs || getRawFs();
  const platform = options.platform || process.platform;
  const env = options.env || process.env;
  const candidatesChecked = [];

  const explicitArg = (typeof customPath === 'string' && customPath.trim()) ? customPath.trim() : '';
  if (explicitArg) {
    candidatesChecked.push({ path: path.resolve(explicitArg), source: 'explicit_path' });
    const hit = resolveAsarFromPathOrDir(explicitArg, rawFs);
    if (hit) {
      return {
        ok: true,
        asarPath: hit,
        source: 'explicit_path',
        targetKey: computeAsarTargetKey(hit, platform),
        recordedTargetMissing: false,
        recordedTargetPath: null,
        candidatesChecked,
        error: null
      };
    }
    return {
      ok: false,
      asarPath: null,
      source: 'explicit_path',
      targetKey: computeAsarTargetKey(path.resolve(explicitArg), platform),
      recordedTargetMissing: false,
      recordedTargetPath: null,
      candidatesChecked,
      error: `Could not find app.asar at specified path: ${explicitArg}`
    };
  }

  const envExplicit = env && typeof env.AG_ASAR_PATH === 'string' ? env.AG_ASAR_PATH.trim() : '';
  if (envExplicit) {
    candidatesChecked.push({ path: path.resolve(envExplicit), source: 'env_ag_asar_path' });
    const hit = resolveAsarFromPathOrDir(envExplicit, rawFs);
    if (hit) {
      return {
        ok: true,
        asarPath: hit,
        source: 'env_ag_asar_path',
        targetKey: computeAsarTargetKey(hit, platform),
        recordedTargetMissing: false,
        recordedTargetPath: null,
        candidatesChecked,
        error: null
      };
    }
    return {
      ok: false,
      asarPath: null,
      source: 'env_ag_asar_path',
      targetKey: computeAsarTargetKey(path.resolve(envExplicit), platform),
      recordedTargetMissing: false,
      recordedTargetPath: null,
      candidatesChecked,
      error: `Could not find app.asar at specified path: ${envExplicit}`
    };
  }

  const hasExplicitStateDir = Boolean(typeof options.stateDir === 'string' && options.stateDir.trim());
  const effectiveStateDir = hasExplicitStateDir
    ? path.resolve(String(options.stateDir))
    : (options.useRecordedManifest === false ? null : (() => {
      try { return getStateDir(); } catch { return null; }
    })());

  let recordedTargetMissing = false;
  let recordedTargetPath = null;
  const recordedList = (options.useRecordedManifest !== false && effectiveStateDir)
    ? readRecordedAsarTargets({ stateDir: effectiveStateDir, fs: rawFs })
    : [];

  const configuredEntry = recordedList.find(item => item.source === 'configured_custom_path');
  if (configuredEntry) {
    candidatesChecked.push({ path: configuredEntry.asarPath, source: 'configured_custom_path' });
    const hit = resolveAsarFromPathOrDir(configuredEntry.asarPath, rawFs);
    if (hit) {
      return {
        ok: true,
        asarPath: hit,
        source: 'configured_custom_path',
        targetKey: computeAsarTargetKey(hit, platform),
        recordedTargetMissing: false,
        recordedTargetPath: configuredEntry.asarPath,
        candidatesChecked,
        error: null
      };
    }
    recordedTargetMissing = true;
    recordedTargetPath = configuredEntry.asarPath;
  }

  if (options.useRecordedManifest !== false && (options.agDir || !options.stateDir)) {
    const legacyCustomAsar = getSavedCustomAsarPath({
      stateDir: effectiveStateDir,
      homeDir: options.homeDir,
      agDir: options.agDir
    });
    if (legacyCustomAsar) {
      candidatesChecked.push({ path: legacyCustomAsar, source: 'saved_custom_install_path' });
      return {
        ok: true,
        asarPath: legacyCustomAsar,
        source: 'saved_custom_install_path',
        targetKey: computeAsarTargetKey(legacyCustomAsar, platform),
        recordedTargetMissing: false,
        recordedTargetPath: legacyCustomAsar,
        candidatesChecked,
        error: null
      };
    }
  }

  const manifestRecordedEntries = recordedList.filter(
    item => item.source === 'recorded_manifest' || item.source === 'recorded_manifest_target'
  );
  const checkedManifestBeforeElectronSelf = hasExplicitStateDir && manifestRecordedEntries.length > 0;
  if (checkedManifestBeforeElectronSelf) {
    for (const rec of manifestRecordedEntries) {
      candidatesChecked.push({ path: rec.asarPath, source: rec.source });
      const hit = resolveAsarFromPathOrDir(rec.asarPath, rawFs);
      if (hit) {
        return {
          ok: true,
          asarPath: hit,
          source: rec.source,
          targetKey: computeAsarTargetKey(hit, platform),
          recordedTargetMissing: false,
          recordedTargetPath: rec.asarPath,
          candidatesChecked,
          error: null
        };
      }
      if (!recordedTargetMissing) {
        recordedTargetMissing = true;
        recordedTargetPath = rec.asarPath;
      }
    }
  }

  const hasElectronSelfContext = Boolean(
    options.useElectronSelf !== false
    && (
      (process.versions && process.versions.electron)
      || (typeof options.resourcesPath === 'string' && options.resourcesPath.trim())
    )
  );
  if (hasElectronSelfContext) {
    const hostCandidates = [];
    const seenHost = new Set();
    const pushHostCand = (cand) => {
      if (!cand || typeof cand !== 'string' || !cand.trim()) return;
      const abs = path.resolve(cand.trim());
      const cmp = normalizeTargetPathForCompare(abs);
      if (seenHost.has(cmp)) return;
      seenHost.add(cmp);
      hostCandidates.push(abs);
    };
    const resDir = (typeof options.resourcesPath === 'string' && options.resourcesPath.trim())
      ? options.resourcesPath.trim()
      : (typeof process.resourcesPath === 'string' && process.resourcesPath.trim() ? process.resourcesPath.trim() : '');
    if (resDir) {
      pushHostCand(path.join(resDir, 'app.asar'));
    }
    const selfDir = typeof options.selfDir === 'string' && options.selfDir.trim() ? options.selfDir.trim() : __dirname;
    if (selfDir) {
      const asarMatch = selfDir.match(/^(.+?[\\/][^\\/]+\.asar)(?:[\\/]|$)/i);
      if (asarMatch?.[1]) {
        pushHostCand(asarMatch[1]);
      }
    }
    if (process.versions && process.versions.electron && process.execPath) {
      const execDir = path.dirname(process.execPath);
      pushHostCand(path.join(execDir, 'resources', 'app.asar'));
      pushHostCand(path.join(execDir, '..', 'Resources', 'app.asar'));
    }
    for (const hostAsar of hostCandidates) {
      candidatesChecked.push({ path: hostAsar, source: 'electron_host_self' });
      if (rawFs.existsSync(hostAsar)) {
        return {
          ok: true,
          asarPath: hostAsar,
          source: 'electron_host_self',
          targetKey: computeAsarTargetKey(hostAsar, platform),
          recordedTargetMissing,
          recordedTargetPath,
          candidatesChecked,
          error: null
        };
      }
    }
  }

  if (recordedList.length > 0) {
    for (const rec of recordedList) {
      if (rec.source === 'configured_custom_path') continue;
      if (
        checkedManifestBeforeElectronSelf
        && (rec.source === 'recorded_manifest' || rec.source === 'recorded_manifest_target')
      ) {
        continue;
      }
      candidatesChecked.push({ path: rec.asarPath, source: rec.source });
      const hit = resolveAsarFromPathOrDir(rec.asarPath, rawFs);
      if (hit) {
        return {
          ok: true,
          asarPath: hit,
          source: rec.source,
          targetKey: computeAsarTargetKey(hit, platform),
          recordedTargetMissing: false,
          recordedTargetPath: rec.asarPath,
          candidatesChecked,
          error: null
        };
      }
      if (!recordedTargetMissing) {
        recordedTargetMissing = true;
        recordedTargetPath = rec.asarPath;
      }
    }
  }

  const extraCandidates = Array.isArray(options.extraCandidates) ? options.extraCandidates : [];
  for (const extra of extraCandidates) {
    if (!extra) continue;
    candidatesChecked.push({ path: path.resolve(String(extra)), source: 'extra_candidate' });
    const hit = resolveAsarFromPathOrDir(String(extra), rawFs);
    if (hit) {
      return {
        ok: true,
        asarPath: hit,
        source: recordedTargetMissing ? 'migrated_candidate' : 'extra_candidate',
        targetKey: computeAsarTargetKey(hit, platform),
        recordedTargetMissing,
        recordedTargetPath,
        candidatesChecked,
        error: null
      };
    }
  }

  if (platform === 'win32') {
    const winFallbacks = probeWindowsFallbackAsarCandidates({ ...options, platform });
    for (const fb of winFallbacks) {
      candidatesChecked.push({ path: fb.path, source: fb.source });
      const hit = resolveAsarFromPathOrDir(fb.path, rawFs);
      if (hit) {
        return {
          ok: true,
          asarPath: hit,
          source: fb.source,
          targetKey: computeAsarTargetKey(hit, platform),
          recordedTargetMissing,
          recordedTargetPath,
          candidatesChecked,
          error: null
        };
      }
    }
  }

  const home = options.homeDir || os.homedir();
  const candidates = [];
  if (platform === 'win32') {
    const localAppData = options.localAppData || env?.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    const programFiles = options.programFiles || env?.ProgramFiles || 'C:\\Program Files';
    candidates.push(
      path.join(localAppData, 'Programs', 'antigravity', 'resources', 'app.asar'),
      path.join(programFiles, 'antigravity', 'resources', 'app.asar'),
      path.join(programFiles, 'Google Antigravity', 'resources', 'app.asar'),
      path.join(home, 'AppData', 'Roaming', 'antigravity', 'resources', 'app.asar')
    );
  } else if (platform === 'darwin') {
    candidates.push(
      '/Applications/Antigravity.app/Contents/Resources/app.asar',
      path.join(home, 'Applications', 'Antigravity.app', 'Contents', 'Resources', 'app.asar'),
      '/Applications/Antigravity IDE.app/Contents/Resources/app.asar',
      path.join(home, 'Applications', 'Antigravity IDE.app', 'Contents', 'Resources', 'app.asar'),
      '/Applications/Google Antigravity.app/Contents/Resources/app.asar',
      path.join(home, 'Applications', 'Google Antigravity.app', 'Contents', 'Resources', 'app.asar')
    );
  } else {
    candidates.push(
      ...collectLinuxOptSubpaths(['resources', 'app.asar'], { homeDir: home, fs: rawFs }),
      '/opt/antigravity/resources/app.asar',
      '/opt/Antigravity/resources/app.asar',
      '/usr/lib/antigravity/resources/app.asar',
      '/usr/local/lib/antigravity/resources/app.asar',
      '/usr/share/antigravity/resources/app.asar',
      path.join(home, '.local', 'share', 'antigravity', 'resources', 'app.asar')
    );
  }
  for (const p of candidates) {
    candidatesChecked.push({ path: resolveCrossPlatformPath(p, platform), source: 'default_candidates' });
    if (rawFs.existsSync(p)) {
      const resolved = resolveCrossPlatformPath(p, platform);
      return {
        ok: true,
        asarPath: resolved,
        source: recordedTargetMissing ? 'migrated_default_candidate' : 'default_candidates',
        targetKey: computeAsarTargetKey(resolved, platform),
        recordedTargetMissing,
        recordedTargetPath,
        candidatesChecked,
        error: null
      };
    }
  }
  if (platform === 'linux' && shouldEnableWslBridge(options)) {
    const wslUtils = loadWslBridgeUtils();
    if (wslUtils && typeof wslUtils.detectWslRuntime === 'function' && typeof wslUtils.probeWindowsHostPathsFromWsl === 'function') {
      const bridgeOpts = buildWslBridgeOptions(options, env, platform, home);
      const runtime = wslUtils.detectWslRuntime(bridgeOpts);
      if (runtime && runtime.isWsl) {
        const probe = wslUtils.probeWindowsHostPathsFromWsl(bridgeOpts);
        const wslWinCandidates = [];
        const seenWslCand = new Set();
        const pushWslCand = (cand) => {
          if (!cand || typeof cand !== 'string') return;
          const norm = cand.replace(/\\/g, '/').replace(/\/+/g, '/');
          const key = norm.toLowerCase();
          if (seenWslCand.has(key)) return;
          seenWslCand.add(key);
          wslWinCandidates.push(norm);
        };
        if (probe && probe.winUserProfileWsl) {
          pushWslCand(`${probe.winUserProfileWsl}/AppData/Local/Programs/antigravity/resources/app.asar`);
          pushWslCand(`${probe.winUserProfileWsl}/AppData/Local/Programs/Antigravity/resources/app.asar`);
          pushWslCand(`${probe.winUserProfileWsl}/AppData/Roaming/antigravity/resources/app.asar`);
        }
        const mountBase = probe && probe.mountPrefix && probe.mountPrefix !== '/'
          ? String(probe.mountPrefix).replace(/\/+$/, '')
          : '';
        if (options.winUsersRoot) {
          const normUsersRoot = String(options.winUsersRoot).replace(/\\/g, '/').replace(/\/+$/, '');
          if (path.posix.basename(normUsersRoot).toLowerCase() === 'users') {
            const driveRoot = path.posix.dirname(normUsersRoot);
            if (driveRoot && driveRoot !== '.' && driveRoot !== '/') {
              pushWslCand(`${driveRoot}/Program Files/Antigravity/resources/app.asar`);
              pushWslCand(`${driveRoot}/Program Files/antigravity/resources/app.asar`);
              pushWslCand(`${driveRoot}/Program Files/Google Antigravity/resources/app.asar`);
            }
          }
        }
        const driveLetters = [];
        const addDrive = (d) => {
          const low = String(d || '').trim().toLowerCase();
          if (/^[a-z]$/.test(low) && !driveLetters.includes(low)) driveLetters.push(low);
        };
        if (probe && probe.winUserProfileWin) {
          const dm = String(probe.winUserProfileWin).match(/^([A-Za-z]):/);
          if (dm) addDrive(dm[1]);
        }
        addDrive('c');
        for (const drv of driveLetters) {
          const drvRoot = mountBase ? `${mountBase}/${drv}` : `/${drv}`;
          pushWslCand(`${drvRoot}/Program Files/Antigravity/resources/app.asar`);
          pushWslCand(`${drvRoot}/Program Files/antigravity/resources/app.asar`);
          pushWslCand(`${drvRoot}/Program Files/Google Antigravity/resources/app.asar`);
        }
        for (const p of wslWinCandidates) {
          const resolved = resolveCrossPlatformPath(p, platform);
          candidatesChecked.push({ path: resolved, source: 'wsl_windows_host' });
          let hitExists = false;
          try { hitExists = Boolean(rawFs.existsSync(p)); } catch {}
          if (hitExists) {
            return {
              ok: true,
              asarPath: resolved,
              source: recordedTargetMissing ? 'migrated_wsl_windows_host' : 'wsl_windows_host',
              targetKey: computeAsarTargetKey(resolved, platform),
              recordedTargetMissing,
              recordedTargetPath,
              candidatesChecked,
              error: null
            };
          }
        }
      }
    }
  }
  const systemProbed = probeInstalledAsarPaths({ ...options, platform });
  if (systemProbed) {
    candidatesChecked.push({ path: systemProbed, source: 'system_probe' });
    return {
      ok: true,
      asarPath: systemProbed,
      source: 'system_probe',
      targetKey: computeAsarTargetKey(systemProbed, platform),
      recordedTargetMissing,
      recordedTargetPath,
      candidatesChecked,
      error: null
    };
  }
  return {
    ok: false,
    asarPath: null,
    source: 'not_found',
    targetKey: null,
    recordedTargetMissing,
    recordedTargetPath,
    candidatesChecked,
    error: 'Could not auto-detect Antigravity installation (app.asar). Use --path <path-to-app.asar>.'
  };
}

function findAsarPath(customPath, options = {}) {
  const res = resolveAsarTarget(customPath, options);
  if (res.ok && res.asarPath) return res.asarPath;
  throw new Error(res.error || 'Could not auto-detect Antigravity installation (app.asar). Use --path <path-to-app.asar>.');
}

function buildHostInstallPathStatusPayload(customPath, resolved) {
  const found = Boolean(resolved?.ok && resolved?.asarPath);
  const effectiveAsarPath = found ? resolved.asarPath : null;
  const effectiveSource = found ? (resolved.source || 'auto') : (resolved?.source || 'not_found');
  let hostVersion = null;
  if (effectiveAsarPath) {
    try {
      const inspected = inspectCustomAsarPath(effectiveAsarPath);
      if (inspected?.ok && inspected.hostVersion) {
        hostVersion = inspected.hostVersion;
      }
    } catch {}
  }
  return {
    customPath: customPath || null,
    effectiveAsarPath,
    effectiveSource,
    hostVersion,
    resolved: {
      ...(resolved || {}),
      ok: found,
      found,
      asarPath: effectiveAsarPath,
      source: effectiveSource
    },
    recordedTargetMissing: Boolean(resolved?.recordedTargetMissing),
    recordedTargetPath: resolved?.recordedTargetPath || null
  };
}

function collectUnpackedPaths(asarLib, archivePath) {
  const unpacked = new Set();
  if (!asarLib || typeof asarLib.listPackage !== 'function') return unpacked;
  try {
    if (typeof asarLib.listUnpackedPaths === 'function') {
      for (const relPosix of asarLib.listUnpackedPaths(archivePath)) {
        unpacked.add(relPosix);
      }
      return unpacked;
    }
    const entries = asarLib.listPackage(archivePath);
    for (const file of entries) {
      const relWin = file.startsWith('/') || file.startsWith('\\') ? file.slice(1) : file;
      const stat = asarLib.statFile(archivePath, relWin);
      if (stat && stat.unpacked) {
        unpacked.add(relWin.replace(/\\/g, '/'));
      }
    }
  } catch {}
  return unpacked;
}

module.exports = {
  ASAR_HEADER_CACHE_MAX,
  loadAsarEngine,
  builtinAsar,
  readAsarHeader,
  invalidateAsarHeaderCache,
  getAsarHeaderCacheStats,
  resetAsarHeaderCacheStats,
  getAsarWriteEpoch,
  collectUnpackedPaths,
  getRawFs,
  getStateDir,
  getAppDataDir,
  isIsolatedTestPath,
  normalizeTargetPathForCompare,
  computeAsarTargetKey,
  computeLegacyCaseSensitiveAsarTargetKey,
  resolveExistingBaseBackupPath,
  resolveUnpackedSource,
  normalizeAsarPathCandidate,
  resolveAsarFromPathOrDir,
  deriveHostResourcesDirFromAsar,
  inspectCustomAsarPath,
  getConfiguredCustomAsarPath,
  getSavedCustomAsarPath,
  saveConfiguredCustomAsarPath,
  clearConfiguredCustomAsarPath,
  collectLinuxOptSubpaths,
  buildSystemAsarProbeCacheKey,
  clearSystemAsarProbeCache,
  probeInstalledAsarPaths,
  probeWindowsFallbackAsarCandidates,
  resolveAsarTarget,
  findAsarPath,
  buildHostInstallPathStatusPayload
};
