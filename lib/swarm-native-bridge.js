'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');

const SWARM_DISK_CACHE_TTL_MS = 2000;
const SWARM_BRAIN_INDEX_MAX_DIRS = 32;
const SWARM_LINE_SCAN_CHUNK_BYTES = 64 * 1024;
const SWARM_LINE_SCAN_EXACT_MAX_BYTES = 128 * 1024 * 1024;
const SWARM_LINE_COUNT_CACHE_MAX_FILES = 128;
const SWARM_LINE_FINGERPRINT_SLICE_BYTES = 512;
const SWARM_LINE_SAMPLE_WINDOW_MAX_BYTES = 1024 * 1024;
const SWARM_BOARD_SUMMARY_CACHE_MAX_DIRS = 64;
const SWARM_BOARD_WINDOW_CACHE_MAX_FILES = 64;
const SWARM_TOPOLOGY_CACHE_MAX_DIRS = 64;
const SWARM_BOARD_DEFAULT_MAX_TAIL_BYTES = 8 * 1024 * 1024;
const SWARM_BOARD_FIRST_LINE_MAX_BYTES = 256 * 1024;
const swarmDiskCache = new Map();
const swarmBrainIndexCache = new Map();
const swarmLineCountCache = new Map();
const swarmBoardSummaryCache = new Map();
const swarmBoardWindowCache = new Map();
const swarmTopologyCache = new Map();

function getBoundedCacheEntry(cacheMap, key) {
  if (!cacheMap.has(key)) return null;
  const val = cacheMap.get(key);
  cacheMap.delete(key);
  cacheMap.set(key, val);
  return val;
}

function setBoundedCacheEntry(cacheMap, key, val, maxEntries) {
  if (cacheMap.has(key)) {
    cacheMap.delete(key);
  } else if (cacheMap.size >= maxEntries) {
    const oldest = cacheMap.keys().next().value;
    if (oldest !== undefined) cacheMap.delete(oldest);
  }
  cacheMap.set(key, val);
  return val;
}

function sanitizeConversationId(rawId) {
  const id = String(rawId || '').trim();
  if (!id || id.length > 160) return '';
  if (id.includes('..') || id.includes('/') || id.includes('\\') || id.includes('\0')) return '';
  if (!/^[a-zA-Z0-9._-]{4,160}$/.test(id)) return '';
  return id;
}

function isPathInsideDir(parentDir, childPath) {
  try {
    const resolvedParent = path.resolve(parentDir);
    const resolvedChild = path.resolve(childPath);
    const rel = path.relative(resolvedParent, resolvedChild);
    return Boolean(rel && !rel.startsWith('..') && !path.isAbsolute(rel));
  } catch {
    return false;
  }
}

function resolveSwarmAppDataDirs(options = {}) {
  const dirs = [];
  const pushDir = (p) => {
    const clean = String(p || '').trim();
    if (!clean) return;
    const resolved = path.resolve(clean);
    if (!dirs.includes(resolved)) dirs.push(resolved);
  };

  if (Array.isArray(options.appDataDirs) && options.appDataDirs.length > 0) {
    for (const d of options.appDataDirs) pushDir(d);
    return dirs;
  }
  if (typeof options.appDataDirs === 'string' && options.appDataDirs.trim()) {
    for (const part of options.appDataDirs.split(/[;,]/)) pushDir(part);
    return dirs;
  }
  if (typeof options.appDataDir === 'string' && options.appDataDir.trim()) {
    pushDir(options.appDataDir);
    return dirs;
  }

  const envSandbox = String(process.env.AG_METER_SWARM_APP_DATA_DIR || '').trim();
  if (envSandbox) {
    for (const part of envSandbox.split(/[;,]/)) pushDir(part);
    return dirs;
  }

  if (options.activeAppDataDir) pushDir(options.activeAppDataDir);
  const home = options.homeDir || os.homedir();
  if (home) {
    pushDir(path.join(home, '.gemini', 'antigravity'));
    pushDir(path.join(home, '.gemini', 'antigravity-cli'));
  }
  return dirs;
}

function safeReadJson(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size > 4 * 1024 * 1024) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function computeBufferSliceFingerprint(buf, length) {
  const len = Math.max(0, Math.min(Number(length) || 0, buf ? buf.length : 0));
  if (len <= 0) return '0:0:0';
  let h1 = 0x811c9dc5;
  let h2 = 5381;
  for (let i = 0; i < len; i++) {
    const b = buf[i];
    h1 ^= b;
    h1 = Math.imul(h1, 0x01000193);
    h2 = ((h2 << 5) + h2) ^ b;
  }
  return `${len}:${h1 >>> 0}:${h2 >>> 0}`;
}

function readFdSliceBuffer(fd, offset, length) {
  const len = Math.max(0, Math.floor(Number(length) || 0));
  if (len <= 0) return Buffer.alloc(0);
  const buf = Buffer.allocUnsafe(len);
  const n = fs.readSync(fd, buf, 0, len, Math.max(0, Math.floor(Number(offset) || 0)));
  if (!n || n <= 0) return Buffer.alloc(0);
  return n === len ? buf : buf.subarray(0, n);
}

function readFdSliceFingerprint(fd, offset, length) {
  const slice = readFdSliceBuffer(fd, offset, length);
  if (slice.length <= 0) return '0:0:0';
  return computeBufferSliceFingerprint(slice, slice.length);
}

function scanJsonlByteRange(fd, startOffset, endOffset, chunkBytes, initClosedCount = 0, initLineHasNonWhitespace = false, fpSliceCap = SWARM_LINE_FINGERPRINT_SLICE_BYTES) {
  const span = Math.max(0, endOffset - startOffset);
  if (span <= 0) {
    return {
      closedCount: initClosedCount,
      trailingHasNonWhitespace: Boolean(initLineHasNonWhitespace),
      count: initClosedCount + (initLineHasNonWhitespace ? 1 : 0),
      bytesRead: 0,
      firstChunkFp: '0:0:0',
      firstChunkFpLen: 0,
      tailRollingBuf: Buffer.alloc(0)
    };
  }
  const buf = Buffer.allocUnsafe(Math.min(span, chunkBytes));
  let closedCount = initClosedCount;
  let lineHasNonWhitespace = Boolean(initLineHasNonWhitespace);
  let offset = startOffset;
  let bytesRead = 0;
  let firstNewlineRelEnd = 0;
  let firstClosedCountAtNewline = 0;
  let lastNewlineRelEnd = 0;
  let firstChunkFp = null;
  let firstChunkFpLen = 0;
  const maxTailKeep = Math.max(0, Math.min(fpSliceCap, span));
  let tailRollingBuf = Buffer.alloc(0);

  while (offset < endOffset) {
    const chunkRelBase = bytesRead;
    const toRead = Math.min(buf.length, endOffset - offset);
    const n = fs.readSync(fd, buf, 0, toRead, offset);
    if (!n || n <= 0) break;
    offset += n;
    bytesRead += n;
    if (firstChunkFp === null) {
      firstChunkFpLen = Math.min(n, fpSliceCap);
      firstChunkFp = computeBufferSliceFingerprint(buf, firstChunkFpLen);
    }
    if (maxTailKeep > 0) {
      const slice = buf.subarray(0, n);
      if (n >= maxTailKeep) {
        tailRollingBuf = Buffer.from(slice.subarray(n - maxTailKeep));
      } else if (tailRollingBuf.length + n <= maxTailKeep) {
        tailRollingBuf = tailRollingBuf.length > 0 ? Buffer.concat([tailRollingBuf, slice]) : Buffer.from(slice);
      } else {
        const keepOld = maxTailKeep - n;
        tailRollingBuf = Buffer.concat([tailRollingBuf.subarray(tailRollingBuf.length - keepOld), slice]);
      }
    }
    for (let i = 0; i < n; i++) {
      const b = buf[i];
      if (b === 0x0A) {
        const nlPos = chunkRelBase + i + 1;
        lastNewlineRelEnd = nlPos;
        if (lineHasNonWhitespace) {
          closedCount += 1;
          lineHasNonWhitespace = false;
        }
        if (firstNewlineRelEnd === 0) {
          firstNewlineRelEnd = nlPos;
          firstClosedCountAtNewline = closedCount;
        }
      } else if (b !== 0x20 && b !== 0x09 && b !== 0x0D) {
        lineHasNonWhitespace = true;
      }
    }
  }

  return {
    closedCount,
    trailingHasNonWhitespace: lineHasNonWhitespace,
    count: closedCount + (lineHasNonWhitespace ? 1 : 0),
    bytesRead,
    firstNewlineRelEnd,
    firstClosedCountAtNewline,
    closedSpanBytes: lastNewlineRelEnd,
    firstChunkFp: firstChunkFp || '0:0:0',
    firstChunkFpLen,
    tailRollingBuf
  };
}

function countJsonlLines(filePath, options = {}) {
  if (!filePath) return 0;
  const resolvedPath = path.resolve(String(filePath));
  let fd = null;
  try {
    const stat = safeStatMeta(resolvedPath, false);
    if (!stat || stat.size <= 0) {
      swarmLineCountCache.delete(resolvedPath);
      return 0;
    }
    const fileSize = stat.size;
    const mtimeMs = stat.mtimeMs;
    const chunkBytes = Number.isFinite(Number(options.chunkBytes)) && Number(options.chunkBytes) > 0
      ? Math.floor(Number(options.chunkBytes))
      : SWARM_LINE_SCAN_CHUNK_BYTES;
    const rawExactMax = options.hardExactMaxBytes ?? options.safetyMaxExactBytes;
    const exactMaxBytes = Number.isFinite(Number(rawExactMax)) && Number(rawExactMax) > 0
      ? Math.floor(Number(rawExactMax))
      : SWARM_LINE_SCAN_EXACT_MAX_BYTES;
    const fpSliceCap = Math.max(16, Math.min(SWARM_LINE_FINGERPRINT_SLICE_BYTES, Math.floor(exactMaxBytes / 4) || 16));

    const cached = options.force === true ? null : getBoundedCacheEntry(swarmLineCountCache, resolvedPath);
    if (
      cached
      && cached.mtimeMs === mtimeMs
      && cached.size === fileSize
      && cached.exactMaxBytes === exactMaxBytes
    ) {
      return cached.count;
    }

    fd = fs.openSync(resolvedPath, 'r');

    if (
      cached
      && fileSize > cached.size
      && cached.exactMaxBytes === exactMaxBytes
      && (fileSize - cached.size) <= exactMaxBytes
      && cached.headLen > 0
      && cached.tailLen > 0
    ) {
      const currentHeadBuf = readFdSliceBuffer(fd, 0, cached.headLen);
      const currentHeadFp = computeBufferSliceFingerprint(currentHeadBuf, currentHeadBuf.length);
      const sameHeadAndTailSlice = cached.tailOffset === 0 && cached.tailLen === cached.headLen;
      const currentPrevTailBuf = sameHeadAndTailSlice
        ? currentHeadBuf
        : readFdSliceBuffer(fd, cached.tailOffset, cached.tailLen);
      const currentPrevTailFp = sameHeadAndTailSlice
        ? currentHeadFp
        : computeBufferSliceFingerprint(currentPrevTailBuf, currentPrevTailBuf.length);
      if (currentHeadFp === cached.headFp && currentPrevTailFp === cached.tailFp) {
        const deltaScan = scanJsonlByteRange(
          fd,
          cached.size,
          fileSize,
          chunkBytes,
          cached.closedCount,
          cached.trailingHasNonWhitespace,
          fpSliceCap
        );
        const nextTailLen = Math.min(fileSize, fpSliceCap);
        const nextTailOffset = fileSize - nextTailLen;
        let nextTailFp;
        if (deltaScan.tailRollingBuf.length >= nextTailLen) {
          const sub = deltaScan.tailRollingBuf.subarray(deltaScan.tailRollingBuf.length - nextTailLen);
          nextTailFp = computeBufferSliceFingerprint(sub, nextTailLen);
        } else if (
          deltaScan.bytesRead === (fileSize - cached.size)
          && (currentPrevTailBuf.length + deltaScan.tailRollingBuf.length) >= nextTailLen
        ) {
          const mergedTail = Buffer.concat([currentPrevTailBuf, deltaScan.tailRollingBuf]);
          const sub = mergedTail.subarray(mergedTail.length - nextTailLen);
          nextTailFp = computeBufferSliceFingerprint(sub, nextTailLen);
        } else {
          nextTailFp = readFdSliceFingerprint(fd, nextTailOffset, nextTailLen);
        }
        const nextHeadLen = cached.headLen;
        const nextEntry = {
          mtimeMs,
          size: fileSize,
          exactMaxBytes,
          count: deltaScan.count,
          closedCount: deltaScan.closedCount,
          trailingHasNonWhitespace: deltaScan.trailingHasNonWhitespace,
          estimated: Boolean(cached.estimated),
          headLen: nextHeadLen,
          headFp: cached.headFp,
          tailOffset: nextTailOffset,
          tailLen: nextTailLen,
          tailFp: nextTailFp
        };
        setBoundedCacheEntry(swarmLineCountCache, resolvedPath, nextEntry, SWARM_LINE_COUNT_CACHE_MAX_FILES);
        return nextEntry.count;
      }
    }

    if (fileSize <= exactMaxBytes) {
      const fullScan = scanJsonlByteRange(fd, 0, fileSize, chunkBytes, 0, false, fpSliceCap);
      const headLen = Math.min(fileSize, fpSliceCap);
      const headFp = fullScan.firstChunkFpLen === headLen
        ? fullScan.firstChunkFp
        : readFdSliceFingerprint(fd, 0, headLen);
      const tailLen = Math.min(fileSize, fpSliceCap);
      const tailOffset = fileSize - tailLen;
      const tailFp = fullScan.tailRollingBuf.length === tailLen
        ? computeBufferSliceFingerprint(fullScan.tailRollingBuf, tailLen)
        : (tailOffset === 0 && tailLen === headLen ? headFp : readFdSliceFingerprint(fd, tailOffset, tailLen));
      const entry = {
        mtimeMs,
        size: fileSize,
        exactMaxBytes,
        count: fullScan.count,
        closedCount: fullScan.closedCount,
        trailingHasNonWhitespace: fullScan.trailingHasNonWhitespace,
        estimated: false,
        headLen,
        headFp,
        tailOffset,
        tailLen,
        tailFp
      };
      setBoundedCacheEntry(swarmLineCountCache, resolvedPath, entry, SWARM_LINE_COUNT_CACHE_MAX_FILES);
      return entry.count;
    }

    const sampleBudget = Math.max(64, Math.min(exactMaxBytes, SWARM_LINE_SAMPLE_WINDOW_MAX_BYTES));
    const headWindowBytes = Math.min(fileSize, Math.ceil(sampleBudget / 2));
    const tailWindowBytes = Math.min(Math.max(0, fileSize - headWindowBytes), sampleBudget - headWindowBytes);
    const headScan = scanJsonlByteRange(fd, 0, headWindowBytes, Math.min(chunkBytes, headWindowBytes), 0, false, fpSliceCap);
    const tailStart = fileSize - tailWindowBytes;
    const tailScan = tailWindowBytes > 0
      ? scanJsonlByteRange(fd, tailStart, fileSize, Math.min(chunkBytes, tailWindowBytes), 0, false, fpSliceCap)
      : null;

    const headClosedBytes = headScan.closedCount > 0 && headScan.closedSpanBytes > 0 ? headScan.closedSpanBytes : 0;
    const headClosedLines = headClosedBytes > 0 ? headScan.closedCount : 0;
    const tailBoundedBytes = tailScan && tailScan.closedSpanBytes > tailScan.firstNewlineRelEnd
      ? (tailScan.closedSpanBytes - tailScan.firstNewlineRelEnd)
      : 0;
    const tailBoundedLines = tailBoundedBytes > 0
      ? Math.max(0, tailScan.closedCount - tailScan.firstClosedCountAtNewline)
      : 0;
    const totalClosedBytes = headClosedBytes + (tailBoundedLines > 0 ? tailBoundedBytes : 0);
    const totalClosedLines = headClosedLines + (tailBoundedLines > 0 ? tailBoundedLines : 0);
    const sampledBytes = headScan.bytesRead + (tailScan ? tailScan.bytesRead : 0);
    const sampledLines = headScan.count + (tailScan ? tailScan.count : 0);
    let estimatedCount = 1;
    if (totalClosedBytes > 0 && totalClosedLines > 0) {
      estimatedCount = Math.max(totalClosedLines, Math.round((totalClosedLines / totalClosedBytes) * fileSize));
    } else if (sampledBytes > 0 && sampledLines > 0) {
      estimatedCount = Math.max(sampledLines, Math.round((sampledLines / sampledBytes) * fileSize));
    }
    const trailingFlag = tailScan ? tailScan.trailingHasNonWhitespace : headScan.trailingHasNonWhitespace;
    const headLen = Math.min(headWindowBytes, fpSliceCap);
    const headFp = headScan.firstChunkFpLen >= headLen
      ? headScan.firstChunkFp
      : readFdSliceFingerprint(fd, 0, headLen);
    const tailSource = tailScan || headScan;
    const tailLen = Math.min(tailSource.tailRollingBuf.length, fpSliceCap);
    const tailOffset = tailWindowBytes > 0
      ? (fileSize - tailLen)
      : Math.max(0, headWindowBytes - tailLen);
    const tailFp = tailLen > 0
      ? computeBufferSliceFingerprint(
        tailSource.tailRollingBuf.subarray(tailSource.tailRollingBuf.length - tailLen),
        tailLen
      )
      : '0:0:0';

    const estimatedEntry = {
      mtimeMs,
      size: fileSize,
      exactMaxBytes,
      count: estimatedCount,
      closedCount: Math.max(0, estimatedCount - (trailingFlag ? 1 : 0)),
      trailingHasNonWhitespace: trailingFlag,
      estimated: true,
      headLen,
      headFp,
      tailOffset,
      tailLen,
      tailFp
    };
    setBoundedCacheEntry(swarmLineCountCache, resolvedPath, estimatedEntry, SWARM_LINE_COUNT_CACHE_MAX_FILES);
    return estimatedCount;
  } catch {
    return 0;
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

function extractMembersArray(membersData) {
  if (!membersData || typeof membersData !== 'object') return [];
  if (Array.isArray(membersData)) return membersData;
  if (Array.isArray(membersData.members)) return membersData.members;
  if (membersData.members && typeof membersData.members === 'object') {
    return Object.entries(membersData.members).map(([name, val]) => ({
      name,
      ...(val && typeof val === 'object' ? val : {})
    }));
  }
  return [];
}

function cloneBoardSummarySnapshot(summary) {
  if (!summary || typeof summary !== 'object') return summary;
  return {
    title: summary.title,
    memberCount: summary.memberCount,
    messageCount: summary.messageCount,
    members: Array.isArray(summary.members) ? summary.members.map((m) => ({ ...m })) : []
  };
}

function buildSwarmBoardSummary(swarmDir, options = {}) {
  const resolvedSwarmDir = path.resolve(String(swarmDir || ''));
  const membersFile = path.join(resolvedSwarmDir, 'members.json');
  const swarmMetaFile = path.join(resolvedSwarmDir, 'swarm.json');
  const boardFile = path.join(resolvedSwarmDir, 'board.jsonl');
  const membersMeta = safeStatMeta(membersFile, false);
  const swarmJsonMeta = safeStatMeta(swarmMetaFile, false);
  const boardMeta = safeStatMeta(boardFile, false);

  if (options.force !== true) {
    const cachedSummary = getBoundedCacheEntry(swarmBoardSummaryCache, resolvedSwarmDir);
    if (
      cachedSummary
      && sameStatMeta(cachedSummary.membersMeta, membersMeta)
      && sameStatMeta(cachedSummary.swarmJsonMeta, swarmJsonMeta)
      && sameStatMeta(cachedSummary.boardMeta, boardMeta)
    ) {
      return cloneBoardSummarySnapshot(cachedSummary.summary);
    }
  }

  const membersData = membersMeta ? safeReadJson(membersFile) : null;
  const swarmMeta = swarmJsonMeta ? safeReadJson(swarmMetaFile) : null;
  const membersList = extractMembersArray(membersData);
  const messageCount = boardMeta ? countJsonlLines(boardFile, options) : 0;
  const title = String(
    swarmMeta?.title ||
    swarmMeta?.name ||
    membersData?.title ||
    membersData?.swarm_title ||
    ''
  ).trim();
  const compactMembers = membersList.slice(0, 16).map((m) => ({
    name: String(m?.name || m?.role || m?.id || '').trim() || 'worker',
    status: String(m?.status || m?.state || 'active').trim(),
    model: String(m?.model || '').trim(),
    conversationId: String(m?.conversation_id || m?.conversationId || '').trim()
  }));
  const summary = {
    title: title || 'Swarm',
    memberCount: membersList.length,
    messageCount,
    members: compactMembers
  };
  setBoundedCacheEntry(swarmBoardSummaryCache, resolvedSwarmDir, {
    membersMeta,
    swarmJsonMeta,
    boardMeta,
    summary
  }, SWARM_BOARD_SUMMARY_CACHE_MAX_DIRS);
  return cloneBoardSummarySnapshot(summary);
}

function hasSwarmMarkerFiles(swarmDir) {
  try {
    if (!fs.existsSync(swarmDir)) return false;
    const stat = fs.statSync(swarmDir);
    if (!stat.isDirectory()) return false;
    return (
      fs.existsSync(path.join(swarmDir, 'members.json')) ||
      fs.existsSync(path.join(swarmDir, 'swarm.json')) ||
      fs.existsSync(path.join(swarmDir, 'board.jsonl'))
    );
  } catch {
    return false;
  }
}

function safeStatMeta(targetPath, expectDir = false) {
  try {
    const st = fs.statSync(targetPath);
    if (expectDir ? !st.isDirectory() : !st.isFile()) return null;
    return {
      mtimeMs: Number(st.mtimeMs) || 0,
      size: Number(st.size) || 0
    };
  } catch {
    return null;
  }
}

function sameStatMeta(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.mtimeMs === b.mtimeMs && a.size === b.size;
}

function collectBrainConversationDirs(brainDir) {
  const entries = [];
  let topEntries = [];
  try {
    if (!fs.existsSync(brainDir)) return entries;
    topEntries = fs.readdirSync(brainDir, { withFileTypes: true });
  } catch {
    return entries;
  }
  for (const ent of topEntries) {
    if (!ent.isDirectory() || ent.name.startsWith('.')) continue;
    if (ent.name === 'v1') {
      const v1Dir = path.join(brainDir, 'v1');
      let realms = [];
      try { realms = fs.readdirSync(v1Dir, { withFileTypes: true }); } catch { realms = []; }
      for (const realm of realms) {
        if (!realm.isDirectory() || realm.name.startsWith('.')) continue;
        const realmDir = path.join(v1Dir, realm.name);
        let actors = [];
        try { actors = fs.readdirSync(realmDir, { withFileTypes: true }); } catch { actors = []; }
        for (const actor of actors) {
          if (!actor.isDirectory() || actor.name.startsWith('.')) continue;
          const actorDir = path.join(realmDir, actor.name);
          let convs = [];
          try { convs = fs.readdirSync(actorDir, { withFileTypes: true }); } catch { convs = []; }
          for (const conv of convs) {
            if (!conv.isDirectory() || conv.name.startsWith('.')) continue;
            entries.push({
              convId: conv.name,
              convDir: path.join(actorDir, conv.name)
            });
          }
        }
      }
      continue;
    }
    entries.push({
      convId: ent.name,
      convDir: path.join(brainDir, ent.name)
    });
  }
  return entries;
}

function getOrBuildBrainSwarmIndex(brainDir, nowMs, force = false) {
  const resolvedBrainDir = path.resolve(brainDir);
  const rootMeta = safeStatMeta(resolvedBrainDir, true);
  if (!rootMeta) {
    swarmBrainIndexCache.delete(resolvedBrainDir);
    return null;
  }
  const dirMtimeMs = rootMeta.mtimeMs;

  const cached = swarmBrainIndexCache.get(resolvedBrainDir);
  if (!force && cached && cached.dirMtimeMs === dirMtimeMs && (nowMs - cached.at) < SWARM_DISK_CACHE_TTL_MS) {
    return cached;
  }

  const prevSubDirs = cached?.subDirs instanceof Map ? cached.subDirs : new Map();
  const nextSubDirs = new Map();
  const convDirs = collectBrainConversationDirs(resolvedBrainDir);
  let dirty = !cached;

  for (const item of convDirs) {
    const convMeta = safeStatMeta(item.convDir, true);
    if (!convMeta) continue;
    const swarmDir = path.join(item.convDir, '.system_generated', 'swarm');
    const swarmMeta = safeStatMeta(swarmDir, true);
    const membersPath = path.join(swarmDir, 'members.json');
    const membersMeta = swarmMeta ? safeStatMeta(membersPath, false) : null;
    const prev = prevSubDirs.get(item.convDir);
    if (
      prev
      && sameStatMeta(prev.convMeta, convMeta)
      && sameStatMeta(prev.swarmMeta, swarmMeta)
      && sameStatMeta(prev.membersMeta, membersMeta)
    ) {
      nextSubDirs.set(item.convDir, prev);
      continue;
    }
    dirty = true;
    const hasSwarm = Boolean(swarmMeta && hasSwarmMarkerFiles(swarmDir));
    const memberEntries = [];
    if (hasSwarm && membersMeta) {
      const membersData = safeReadJson(membersPath);
      const members = extractMembersArray(membersData);
      for (const m of members) {
        const cid = String(m?.conversation_id || m?.conversationId || '').trim();
        if (cid) {
          memberEntries.push({
            cid,
            member: String(m?.name || m?.role || 'worker')
          });
        }
      }
    }
    nextSubDirs.set(item.convDir, {
      convId: item.convId,
      convDir: item.convDir,
      swarmDir,
      convMeta,
      swarmMeta,
      membersMeta,
      hasSwarm,
      memberEntries
    });
  }

  if (prevSubDirs.size !== nextSubDirs.size) {
    dirty = true;
  }

  if (!dirty && cached) {
    cached.at = nowMs;
    cached.dirMtimeMs = dirMtimeMs;
    cached.subDirs = nextSubDirs;
    return cached;
  }

  const coordinatorByConvId = new Map();
  const memberByConvId = new Map();
  for (const entry of nextSubDirs.values()) {
    if (!entry.hasSwarm) continue;
    const coordKey = entry.convId ? entry.convId.toLowerCase() : '';
    if (coordKey && !coordinatorByConvId.has(coordKey)) {
      coordinatorByConvId.set(coordKey, {
        swarmId: entry.convId,
        swarmDir: entry.swarmDir
      });
    }
    for (const m of entry.memberEntries) {
      const memberKey = m.cid ? m.cid.toLowerCase() : '';
      if (memberKey && !memberByConvId.has(memberKey)) {
        memberByConvId.set(memberKey, {
          swarmId: entry.convId,
          swarmDir: entry.swarmDir,
          member: m.member
        });
      }
    }
  }

  const indexEntry = {
    at: nowMs,
    dirMtimeMs,
    subDirs: nextSubDirs,
    coordinatorByConvId,
    memberByConvId
  };
  if (swarmBrainIndexCache.has(resolvedBrainDir)) {
    swarmBrainIndexCache.delete(resolvedBrainDir);
  } else if (swarmBrainIndexCache.size >= SWARM_BRAIN_INDEX_MAX_DIRS) {
    const oldest = swarmBrainIndexCache.keys().next().value;
    if (oldest !== undefined) swarmBrainIndexCache.delete(oldest);
  }
  swarmBrainIndexCache.set(resolvedBrainDir, indexEntry);
  return indexEntry;
}

function buildSwarmTopology(input = {}, options = {}) {
  const swarmId = String(input?.swarmId || input?.id || '').trim() || 'swarm';
  const title = String(input?.title || input?.name || 'Swarm').trim() || 'Swarm';
  const rawMembers = Array.isArray(input?.members) ? input.members : extractMembersArray(input?.members);
  const rawSessions = Array.isArray(input?.sessions) ? input.sessions : [];
  const rawMessages = Array.isArray(input?.messages) ? input.messages : [];
  const rawParentLinks = Array.isArray(input?.parentLinks) ? input.parentLinks : [];

  const nodeById = new Map();
  const nodeIdByLowerId = new Map();
  const nodeIdByName = new Map();
  const registerNameAlias = (rawName, nodeId) => {
    const clean = String(rawName || '').trim().toLowerCase();
    if (clean && !nodeIdByName.has(clean)) {
      nodeIdByName.set(clean, nodeId);
    }
  };

  const ensureNode = (rawId, defaults = {}) => {
    const id = String(rawId || '').trim();
    if (!id) return null;
    const lowerId = id.toLowerCase();
    const existingCanonicalId = nodeIdByLowerId.get(lowerId);
    let node = existingCanonicalId ? nodeById.get(existingCanonicalId) : nodeById.get(id);
    if (!node) {
      node = {
        id,
        conversationId: id,
        name: String(defaults.name || id).trim() || id,
        role: String(defaults.role || 'worker').trim() || 'worker',
        status: String(defaults.status || 'active').trim() || 'active',
        model: String(defaults.model || '').trim(),
        parentId: defaults.parentId ? String(defaults.parentId).trim() : null,
        spawnedBy: defaults.spawnedBy ? String(defaults.spawnedBy).trim() : null,
        totalTokens: Number(defaults.totalTokens || 0) || 0,
        updatedAtMs: Number(defaults.updatedAtMs || 0) || 0,
        depth: 0,
        sentCount: 0,
        receivedCount: 0,
        lastMessageAtMs: 0,
        childIds: []
      };
      nodeById.set(id, node);
      nodeIdByLowerId.set(lowerId, id);
    }
    return node;
  };

  let coordinatorId = String(input?.coordinatorId || '').trim() || null;
  if (coordinatorId) {
    const coord = ensureNode(coordinatorId, { name: 'coordinator', role: 'coordinator', status: 'active' });
    if (coord) {
      registerNameAlias('coordinator', coord.id);
      registerNameAlias(coord.name, coord.id);
    }
  }

  for (let i = 0; i < rawMembers.length; i++) {
    const m = rawMembers[i];
    if (!m || typeof m !== 'object') continue;
    const rawName = String(m.name || m.role || m.id || `worker-${i + 1}`).trim();
    const convId = String(m.conversation_id || m.conversationId || m.id || rawName).trim();
    if (!convId) continue;
    const role = String(m.role || (rawName.toLowerCase() === 'coordinator' ? 'coordinator' : 'worker')).trim();
    const isCoordinator = role.toLowerCase() === 'coordinator' || rawName.toLowerCase() === 'coordinator';
    if (!coordinatorId && isCoordinator) coordinatorId = convId;

    const node = ensureNode(convId, { name: rawName, role });
    if (rawName) node.name = rawName;
    if (role) node.role = role;
    if (m.status || m.state) node.status = String(m.status || m.state).trim();
    if (m.model) node.model = String(m.model).trim();
    const parentRaw = m.parentConversationId || m.parent_conversation_id || m.parentId || m.parent_id;
    if (parentRaw && !node.parentId) node.parentId = String(parentRaw).trim();
    const spawnedByRaw = m.spawnedBy || m.spawned_by || m.addedBy || m.added_by;
    if (spawnedByRaw && !node.spawnedBy) node.spawnedBy = String(spawnedByRaw).trim();
    const tok = Number(m.totalTokens ?? m.tokens ?? 0);
    if (Number.isFinite(tok) && tok > node.totalTokens) node.totalTokens = tok;
    const upd = Number(m.updatedAtMs ?? m.updatedAt ?? 0);
    if (Number.isFinite(upd) && upd > node.updatedAtMs) node.updatedAtMs = upd;

    registerNameAlias(rawName, node.id);
    if (m.id) registerNameAlias(m.id, node.id);
  }

  for (let i = 0; i < rawSessions.length; i++) {
    const s = rawSessions[i];
    if (!s || typeof s !== 'object') continue;
    const convId = String(s.conversationId || s.conversation_id || s.id || '').trim();
    if (!convId) continue;
    const node = ensureNode(convId, {
      name: s.name || s.title || s.role || convId,
      role: s.role || 'worker'
    });
    if (s.status || s.state) node.status = String(s.status || s.state).trim();
    if (s.model) node.model = String(s.model).trim();
    const parentRaw = s.parentConversationId || s.parent_conversation_id || s.parentId || s.parent_id;
    if (parentRaw && !node.parentId) node.parentId = String(parentRaw).trim();
    const tok = Number(s.totalTokens ?? s.usedTokens ?? s.tokens ?? 0);
    if (Number.isFinite(tok) && tok > node.totalTokens) node.totalTokens = tok;
    const upd = Number(s.updatedAtMs ?? s.lastActiveMs ?? s.updatedAt ?? 0);
    if (Number.isFinite(upd) && upd > node.updatedAtMs) node.updatedAtMs = upd;
    if (s.name) registerNameAlias(s.name, node.id);
  }

  for (let i = 0; i < rawParentLinks.length; i++) {
    const link = rawParentLinks[i];
    if (!link || typeof link !== 'object') continue;
    const childId = String(link.childId || link.childConversationId || link.child || '').trim();
    const parentId = String(link.parentId || link.parentConversationId || link.parent || '').trim();
    if (!childId || !parentId || childId.toLowerCase() === parentId.toLowerCase()) continue;
    const canonicalChildId = nodeById.has(childId) ? childId : (nodeIdByLowerId.get(childId.toLowerCase()) || null);
    const childNode = canonicalChildId ? nodeById.get(canonicalChildId) : null;
    if (childNode) childNode.parentId = parentId;
  }

  const resolveRefToNodeId = (rawRef) => {
    const clean = String(rawRef || '').trim();
    if (!clean) return null;
    if (nodeById.has(clean)) return clean;
    const lower = clean.toLowerCase();
    const byLowerId = nodeIdByLowerId.get(lower);
    if (byLowerId) return byLowerId;
    const byName = nodeIdByName.get(lower);
    return byName || null;
  };

  if (coordinatorId) {
    coordinatorId = resolveRefToNodeId(coordinatorId) || coordinatorId;
  } else if (nodeById.size > 0) {
    coordinatorId = nodeIdByName.get('coordinator') || nodeById.keys().next().value || null;
  }

  for (const node of nodeById.values()) {
    if (node.id === coordinatorId) {
      node.parentId = null;
      continue;
    }
    let resolvedParent = resolveRefToNodeId(node.parentId) || resolveRefToNodeId(node.spawnedBy);
    if (resolvedParent === node.id) resolvedParent = null;
    if (!resolvedParent && coordinatorId && coordinatorId !== node.id && options.attachUnparentedToCoordinator !== false) {
      resolvedParent = coordinatorId;
    }
    node.parentId = resolvedParent;
  }

  const visitState = new Map();
  for (const node of nodeById.values()) {
    if ((visitState.get(node.id) || 0) !== 0) continue;
    const chain = [];
    let cur = node;
    while (cur) {
      const stateVal = visitState.get(cur.id) || 0;
      if (stateVal === 2) break;
      if (stateVal === 1) {
        cur.parentId = null;
        break;
      }
      visitState.set(cur.id, 1);
      chain.push(cur);
      const nextParentId = cur.parentId;
      cur = nextParentId && nextParentId !== cur.id ? (nodeById.get(nextParentId) || null) : null;
    }
    for (let i = 0; i < chain.length; i++) {
      visitState.set(chain[i].id, 2);
    }
  }

  const childrenByParentMap = new Map();
  const rootIds = [];
  let orphanCount = 0;

  for (const node of nodeById.values()) {
    node.childIds = [];
    node.depth = 0;
  }

  for (const node of nodeById.values()) {
    const pId = node.parentId;
    if (pId && pId !== node.id && nodeById.has(pId)) {
      let arr = childrenByParentMap.get(pId);
      if (!arr) {
        arr = [];
        childrenByParentMap.set(pId, arr);
      }
      arr.push(node.id);
    } else {
      node.parentId = null;
      rootIds.push(node.id);
      if (node.id !== coordinatorId) {
        orphanCount += 1;
      }
    }
  }

  for (const [pId, kids] of childrenByParentMap.entries()) {
    const pNode = nodeById.get(pId);
    if (pNode) pNode.childIds = kids.slice();
  }

  const visited = new Set();
  const queue = [];
  let qHead = 0;
  let maxDepth = 0;
  for (let i = 0; i < rootIds.length; i++) {
    const rid = rootIds[i];
    if (visited.has(rid)) continue;
    visited.add(rid);
    const rNode = nodeById.get(rid);
    if (rNode) {
      rNode.depth = 0;
      queue.push(rNode);
    }
  }

  while (qHead < queue.length) {
    const cur = queue[qHead++];
    if (cur.depth > maxDepth) maxDepth = cur.depth;
    const kids = cur.childIds;
    for (let i = 0; i < kids.length; i++) {
      const cid = kids[i];
      if (visited.has(cid)) continue;
      visited.add(cid);
      const childNode = nodeById.get(cid);
      if (childNode) {
        childNode.depth = cur.depth + 1;
        queue.push(childNode);
      }
    }
  }

  const edgeMap = new Map();
  let linkedMessageCount = 0;
  const recordEdge = (fromId, toId, tsMs) => {
    if (!fromId || !toId || fromId === toId) return;
    const key = `${fromId}\0${toId}`;
    let edge = edgeMap.get(key);
    if (!edge) {
      edge = { from: fromId, to: toId, count: 0, lastAtMs: 0 };
      edgeMap.set(key, edge);
    }
    edge.count += 1;
    if (tsMs > edge.lastAtMs) edge.lastAtMs = tsMs;
  };

  for (let i = 0; i < rawMessages.length; i++) {
    const msg = rawMessages[i];
    if (!msg || typeof msg !== 'object') continue;
    const rawTs = msg.timestampMs ?? msg.ts ?? msg.timestamp ?? msg.createdAt ?? 0;
    const tsMs = typeof rawTs === 'number' && Number.isFinite(rawTs)
      ? rawTs
      : (typeof rawTs === 'string' ? (Date.parse(rawTs) || 0) : 0);

    const senderId = resolveRefToNodeId(msg.senderId || msg.sender || msg.from || msg.author || msg.member);
    if (senderId) {
      const sNode = nodeById.get(senderId);
      if (sNode) {
        sNode.sentCount += 1;
        if (tsMs > sNode.lastMessageAtMs) sNode.lastMessageAtMs = tsMs;
      }
    }

    const recipients = [];
    const pushRecipient = (r) => {
      const resolved = resolveRefToNodeId(r);
      if (resolved) recipients.push(resolved);
    };
    if (msg.recipientId || msg.recipient || msg.to) {
      pushRecipient(msg.recipientId || msg.recipient || msg.to);
    }
    if (Array.isArray(msg.mentions)) {
      for (let j = 0; j < msg.mentions.length; j++) pushRecipient(msg.mentions[j]);
    }
    if (Array.isArray(msg.recipients)) {
      for (let j = 0; j < msg.recipients.length; j++) pushRecipient(msg.recipients[j]);
    }

    if (senderId || recipients.length > 0) linkedMessageCount += 1;
    const seenRecip = recipients.length > 1 ? new Set() : null;
    for (let j = 0; j < recipients.length; j++) {
      const rid = recipients[j];
      if (seenRecip) {
        if (seenRecip.has(rid)) continue;
        seenRecip.add(rid);
      }
      const rNode = nodeById.get(rid);
      if (rNode) {
        rNode.receivedCount += 1;
        if (tsMs > rNode.lastMessageAtMs) rNode.lastMessageAtMs = tsMs;
      }
      if (senderId) recordEdge(senderId, rid, tsMs);
    }
  }

  const nodes = Array.from(nodeById.values());
  const edges = Array.from(edgeMap.values());
  const childrenByParent = {};
  for (const [k, v] of childrenByParentMap.entries()) {
    childrenByParent[k] = v.slice();
  }

  return {
    swarmId,
    title,
    coordinatorId,
    nodeCount: nodes.length,
    edgeCount: edges.length,
    messageCount: rawMessages.length,
    linkedMessageCount,
    orphanCount,
    maxDepth,
    roots: rootIds,
    nodes,
    childrenByParent,
    edges
  };
}

function parseJsonObjectLine(lineBuf) {
  if (!lineBuf || lineBuf.length === 0) return null;
  const text = lineBuf.toString('utf8').replace(/^\uFEFF/, '').trim();
  if (!text) return null;
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function readFirstBoardRecord(fd, fileSize, chunkBytes = SWARM_LINE_SCAN_CHUNK_BYTES) {
  const maxHeadBytes = Math.min(fileSize, SWARM_BOARD_FIRST_LINE_MAX_BYTES);
  if (maxHeadBytes <= 0) return null;
  const buf = Buffer.allocUnsafe(Math.min(maxHeadBytes, chunkBytes));
  let offset = 0;
  let carry = Buffer.alloc(0);
  let carryStart = 0;
  while (offset < maxHeadBytes) {
    const toRead = Math.min(buf.length, maxHeadBytes - offset);
    const n = fs.readSync(fd, buf, 0, toRead, offset);
    if (!n || n <= 0) break;
    const chunk = buf.subarray(0, n);
    const combined = carry.length > 0 ? Buffer.concat([carry, chunk]) : chunk;
    let cursor = 0;
    while (cursor < combined.length) {
      const nlIdx = combined.indexOf(0x0A, cursor);
      if (nlIdx === -1) break;
      const lineBuf = combined.subarray(cursor, nlIdx);
      const parsed = parseJsonObjectLine(lineBuf);
      if (parsed) {
        return {
          record: parsed,
          lineStartOffset: carryStart + cursor,
          lineEndOffset: carryStart + nlIdx
        };
      }
      cursor = nlIdx + 1;
    }
    carryStart += cursor;
    carry = cursor < combined.length ? Buffer.from(combined.subarray(cursor)) : Buffer.alloc(0);
    offset += n;
  }
  if (offset >= fileSize && carry.length > 0) {
    const parsed = parseJsonObjectLine(carry);
    if (parsed) {
      return {
        record: parsed,
        lineStartOffset: carryStart,
        lineEndOffset: fileSize
      };
    }
  }
  return null;
}

function readBoardJsonlTailWindow(boardFile, options = {}) {
  const maxMessages = Number.isFinite(Number(options.maxMessages)) && Number(options.maxMessages) > 0
    ? Math.floor(Number(options.maxMessages))
    : 5000;
  const maxTailBytes = Number.isFinite(Number(options.maxTailBytes)) && Number(options.maxTailBytes) > 0
    ? Math.floor(Number(options.maxTailBytes))
    : SWARM_BOARD_DEFAULT_MAX_TAIL_BYTES;
  const chunkBytes = Number.isFinite(Number(options.chunkBytes)) && Number(options.chunkBytes) > 0
    ? Math.floor(Number(options.chunkBytes))
    : SWARM_LINE_SCAN_CHUNK_BYTES;

  let fd = null;
  try {
    if (!fs.existsSync(boardFile)) return { messages: [], firstRecord: null };
    fd = fs.openSync(boardFile, 'r');
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.size <= 0) return { messages: [], firstRecord: null };
    const fileSize = stat.size;
    const firstInfo = readFirstBoardRecord(fd, fileSize, chunkBytes);
    const tailReversed = [];
    let coveredFirstRecord = false;
    let pos = fileSize;
    let scannedBytes = 0;
    let carryBuf = Buffer.alloc(0);
    const readBuf = Buffer.allocUnsafe(Math.min(fileSize, chunkBytes));

    while (pos > 0 && tailReversed.length < maxMessages && scannedBytes < maxTailBytes) {
      const remainingBudget = maxTailBytes - scannedBytes;
      const toRead = Math.min(readBuf.length, pos, remainingBudget);
      if (toRead <= 0) break;
      pos -= toRead;
      const n = fs.readSync(fd, readBuf, 0, toRead, pos);
      if (!n || n <= 0) break;
      const chunk = readBuf.subarray(0, n);
      const combined = carryBuf.length > 0 ? Buffer.concat([chunk, carryBuf]) : chunk;
      let lineEnd = combined.length;
      while (lineEnd > 0 && tailReversed.length < maxMessages) {
        const nlIdx = combined.lastIndexOf(0x0A, lineEnd - 1);
        if (nlIdx === -1) break;
        const lineStartInCombined = nlIdx + 1;
        const lineBuf = combined.subarray(lineStartInCombined, lineEnd);
        const parsed = parseJsonObjectLine(lineBuf);
        if (parsed) {
          const lineAbsStart = pos + lineStartInCombined;
          if (firstInfo && lineAbsStart === firstInfo.lineStartOffset) {
            coveredFirstRecord = true;
          }
          tailReversed.push(parsed);
        }
        lineEnd = nlIdx;
      }
      carryBuf = lineEnd > 0 ? Buffer.from(combined.subarray(0, lineEnd)) : Buffer.alloc(0);
      scannedBytes += n;
    }

    if (pos === 0 && carryBuf.length > 0 && tailReversed.length < maxMessages) {
      const parsed = parseJsonObjectLine(carryBuf);
      if (parsed) {
        if (firstInfo && firstInfo.lineStartOffset === 0) {
          coveredFirstRecord = true;
        }
        tailReversed.push(parsed);
      }
    }

    const tailMessages = tailReversed.reverse();
    let messages = tailMessages;
    if (firstInfo && firstInfo.record && !coveredFirstRecord) {
      if (maxMessages >= 2) {
        const keptTail = tailMessages.length >= maxMessages
          ? tailMessages.slice(tailMessages.length - (maxMessages - 1))
          : tailMessages;
        messages = [firstInfo.record, ...keptTail];
      } else if (tailMessages.length === 0) {
        messages = [firstInfo.record];
      }
    }
    return {
      messages,
      firstRecord: firstInfo ? firstInfo.record : null
    };
  } catch {
    return { messages: [], firstRecord: null };
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch { }
    }
  }
}

function cloneSwarmTopologySnapshot(topology) {
  if (!topology || typeof topology !== 'object') return topology;
  if (typeof structuredClone === 'function') {
    try { return structuredClone(topology); } catch { }
  }
  return JSON.parse(JSON.stringify(topology));
}

function loadSwarmTopologyFromDisk(swarmDir, options = {}) {
  const resolvedSwarmDir = path.resolve(String(swarmDir || ''));
  const membersFile = path.join(resolvedSwarmDir, 'members.json');
  const swarmMetaFile = path.join(resolvedSwarmDir, 'swarm.json');
  const boardFile = path.join(resolvedSwarmDir, 'board.jsonl');
  const membersMeta = safeStatMeta(membersFile, false);
  const swarmJsonMeta = safeStatMeta(swarmMetaFile, false);
  const boardMeta = safeStatMeta(boardFile, false);

  const maxMessages = Number.isFinite(Number(options.maxMessages)) && Number(options.maxMessages) > 0
    ? Math.floor(Number(options.maxMessages))
    : 5000;
  const maxTailBytes = Number.isFinite(Number(options.maxTailBytes)) && Number(options.maxTailBytes) > 0
    ? Math.floor(Number(options.maxTailBytes))
    : SWARM_BOARD_DEFAULT_MAX_TAIL_BYTES;
  const attachFlag = options.attachUnparentedToCoordinator === false ? '0' : '1';
  const topoCacheKey = `${resolvedSwarmDir}|${options.swarmId || ''}|${options.coordinatorId || ''}|${maxMessages}|${maxTailBytes}|${attachFlag}`;

  if (options.force !== true) {
    const cachedTopo = getBoundedCacheEntry(swarmTopologyCache, topoCacheKey);
    if (
      cachedTopo
      && sameStatMeta(cachedTopo.membersMeta, membersMeta)
      && sameStatMeta(cachedTopo.swarmJsonMeta, swarmJsonMeta)
      && sameStatMeta(cachedTopo.boardMeta, boardMeta)
    ) {
      return cloneSwarmTopologySnapshot(cachedTopo.topology);
    }
  }

  const membersData = membersMeta ? safeReadJson(membersFile) : null;
  const swarmMeta = swarmJsonMeta ? safeReadJson(swarmMetaFile) : null;
  const boardWindowKey = `${boardFile}|${maxMessages}|${maxTailBytes}`;
  let boardWindow = null;
  if (!boardMeta || boardMeta.size <= 0) {
    swarmBoardWindowCache.delete(boardWindowKey);
    boardWindow = { messages: [], firstRecord: null };
  } else {
    if (options.force !== true) {
      const cachedWindow = getBoundedCacheEntry(swarmBoardWindowCache, boardWindowKey);
      if (cachedWindow && sameStatMeta(cachedWindow.boardMeta, boardMeta)) {
        boardWindow = cachedWindow.windowData;
      }
    }
    if (!boardWindow) {
      boardWindow = readBoardJsonlTailWindow(boardFile, options);
      setBoundedCacheEntry(swarmBoardWindowCache, boardWindowKey, {
        boardMeta,
        windowData: boardWindow
      }, SWARM_BOARD_WINDOW_CACHE_MAX_FILES);
    }
  }
  const { messages, firstRecord } = boardWindow;

  const topology = buildSwarmTopology({
    swarmId: options.swarmId || swarmMeta?.id || firstRecord?.swarmId || firstRecord?.swarm_id || path.basename(path.dirname(path.dirname(resolvedSwarmDir))),
    title: swarmMeta?.title || swarmMeta?.name || membersData?.title || firstRecord?.title || firstRecord?.swarm_title || 'Swarm',
    coordinatorId: options.coordinatorId || swarmMeta?.coordinatorId || swarmMeta?.coordinator_id || firstRecord?.coordinatorId || firstRecord?.coordinator_id || null,
    members: extractMembersArray(membersData),
    messages
  }, options);

  setBoundedCacheEntry(swarmTopologyCache, topoCacheKey, {
    membersMeta,
    swarmJsonMeta,
    boardMeta,
    topology
  }, SWARM_TOPOLOGY_CACHE_MAX_DIRS);

  return cloneSwarmTopologySnapshot(topology);
}
function inspectConversationSwarmDiskState(options = {}) {
  const convId = sanitizeConversationId(options.conversationId);
  const appDataDirs = resolveSwarmAppDataDirs(options);
  if (!convId) {
    return {
      ok: true,
      conversationId: '',
      hasSwarm: false,
      swarmId: null,
      member: null,
      boardSummary: null
    };
  }

  const convIdKey = convId.toLowerCase();
  const cacheKey = `${convIdKey}|${appDataDirs.join(';')}`;
  const now = Date.now();
  if (!options.force) {
    const hit = swarmDiskCache.get(cacheKey);
    if (hit && (now - hit.at) < SWARM_DISK_CACHE_TTL_MS) {
      return hit.value;
    }
  }

  let result = {
    ok: true,
    conversationId: convId,
    hasSwarm: false,
    swarmId: null,
    member: null,
    boardSummary: null
  };

  for (const appDir of appDataDirs) {
    const brainDir = path.join(appDir, 'brain');
    if (!fs.existsSync(brainDir)) continue;

    const directConvDir = path.join(brainDir, convId);
    if (isPathInsideDir(brainDir, directConvDir)) {
      const directSwarmDir = path.join(directConvDir, '.system_generated', 'swarm');
      if (hasSwarmMarkerFiles(directSwarmDir)) {
        result = {
          ok: true,
          conversationId: convId,
          hasSwarm: true,
          swarmId: convId,
          member: 'coordinator',
          boardSummary: buildSwarmBoardSummary(directSwarmDir)
        };
        break;
      }
    }

    const brainIndex = getOrBuildBrainSwarmIndex(brainDir, now, options.force === true);
    if (!brainIndex) continue;

    const coordHit = brainIndex.coordinatorByConvId.get(convIdKey);
    if (coordHit) {
      result = {
        ok: true,
        conversationId: convId,
        hasSwarm: true,
        swarmId: coordHit.swarmId,
        member: 'coordinator',
        boardSummary: buildSwarmBoardSummary(coordHit.swarmDir)
      };
      break;
    }

    const memberHit = brainIndex.memberByConvId.get(convIdKey);
    if (memberHit) {
      result = {
        ok: true,
        conversationId: convId,
        hasSwarm: true,
        swarmId: memberHit.swarmId,
        member: memberHit.member,
        boardSummary: buildSwarmBoardSummary(memberHit.swarmDir)
      };
      break;
    }
  }

  swarmDiskCache.set(cacheKey, { at: now, value: result });
  if (swarmDiskCache.size > 128) {
    const firstKey = swarmDiskCache.keys().next().value;
    if (firstKey) swarmDiskCache.delete(firstKey);
  }
  return result;
}

function normalizeLoopbackHostname(rawHostname) {
  const host = String(rawHostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (host === '127.0.0.1' || host === 'localhost') return host;
  if (host === '::1' || host === '0:0:0:0:0:0:0:1') return '::1';
  return '';
}

function normalizeLoopbackSidecarBaseUrl(rawUrl, fallbackPort = 0) {
  let candidate = String(rawUrl || '').trim();
  if (!candidate && Number.isInteger(Number(fallbackPort)) && Number(fallbackPort) > 0) {
    candidate = `http://127.0.0.1:${Number(fallbackPort)}/`;
  }
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = normalizeLoopbackHostname(parsed.hostname);
    if (!host) return null;
    const port = Number(parsed.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
    const formattedHost = host === '::1' ? '[::1]' : host;
    return `${parsed.protocol}//${formattedHost}:${port}/`;
  } catch {
    return null;
  }
}

function extractLoopbackSidecarAuthSearch(rawUrl) {
  const candidate = String(rawUrl || '').trim();
  if (!candidate || !candidate.includes('?')) return '';
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    if (!normalizeLoopbackHostname(parsed.hostname)) return '';
    const cleanParams = new URLSearchParams();
    for (const [k, v] of parsed.searchParams.entries()) {
      if (k === 'conversationId' || k === 'theme') continue;
      cleanParams.append(k, v);
    }
    const qs = cleanParams.toString();
    return qs ? `?${qs}` : '';
  } catch {
    return '';
  }
}

function computeSidecarAuthority(sidecarId, webPort) {
  const id = String(sidecarId || '').trim();
  const port = Number(webPort);
  if (!id || !Number.isInteger(port) || port < 1 || port > 65535) return '';
  return `${id.replace(/\//g, '--')}-${port}`.toLowerCase();
}

function postJsonLoopback(port, pathname, headers, bodyText, timeoutMs = 2500, useHttps = false, hostname = '127.0.0.1') {
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (err, val) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(val);
    };
    const targetHost = normalizeLoopbackHostname(hostname) || '127.0.0.1';
    const transport = useHttps ? https : http;
    const req = transport.request({
      hostname: targetHost,
      port: Number(port),
      path: pathname,
      method: 'POST',
      agent: false,
      ...(useHttps ? { rejectUnauthorized: false } : {}),
      headers: {
        ...headers,
        'content-length': String(Buffer.byteLength(bodyText))
      }
    }, (res) => {
      const chunks = [];
      let total = 0;
      res.on('data', (chunk) => {
        total += chunk.length;
        if (total <= 4 * 1024 * 1024) chunks.push(chunk);
      });
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
          try {
            done(null, JSON.parse(raw || '{}'));
          } catch (parseErr) {
            done(parseErr);
          }
        } else {
          done(new Error(`GetSidecars HTTP ${res.statusCode || 0}`));
        }
      });
      res.on('error', (err) => done(err));
    });
    req.setTimeout(Math.max(300, Number(timeoutMs) || 2500), () => {
      req.destroy(new Error('GetSidecars timeout'));
    });
    req.on('error', (err) => done(err));
    req.end(bodyText);
  });
}

async function discoverAndRegisterNativeSwarmSidecar(options = {}) {
  const emptyResult = {
    sidecarFound: false,
    sidecarId: null,
    authority: null,
    pluginUrl: null,
    baseUrl: null,
    webPort: null,
    registeredInCustomScheme: false
  };

  let lsHost = normalizeLoopbackHostname(options.lsHost || options.lsHostname || '');
  let lsPort = Number(options.lsPort || 0);
  let lsUseHttps = Boolean(options.lsUseHttps);
  let lsCsrfToken = String(options.lsCsrfToken || '').trim();

  if ((!(lsPort > 0) || !lsHost) && typeof options.senderUrl === 'string' && options.senderUrl.trim()) {
    try {
      const su = new URL(options.senderUrl.trim());
      const suHost = normalizeLoopbackHostname(su.hostname);
      if ((su.protocol === 'http:' || su.protocol === 'https:') && suHost) {
        if (!lsHost) lsHost = suHost;
        if (!(lsPort > 0) && Number(su.port) > 0) {
          lsPort = Number(su.port);
          lsUseHttps = su.protocol === 'https:';
        }
      }
    } catch { }
  }

  if (!(lsPort > 0) || !lsCsrfToken) {
    const lsMod = options.languageServerModule || (() => {
      try { return require('./languageServer'); } catch { return null; }
    })();
    if (lsMod && typeof lsMod === 'object') {
      try {
        if (!(lsPort > 0) && typeof lsMod.getLsBaseUrl === 'function') {
          const bu = String(lsMod.getLsBaseUrl() || '').trim();
          if (bu) {
            const parsed = new URL(bu);
            const parsedHost = normalizeLoopbackHostname(parsed.hostname);
            if (parsedHost && Number(parsed.port) > 0) {
              lsHost = parsedHost;
              lsPort = Number(parsed.port);
              lsUseHttps = parsed.protocol === 'https:';
            }
          }
        }
        if (!(lsPort > 0) && typeof lsMod.getLsPort === 'function') {
          lsPort = Number(lsMod.getLsPort() || 0);
          if (!lsHost && typeof lsMod.getLsHost === 'function') {
            lsHost = normalizeLoopbackHostname(lsMod.getLsHost() || '');
          }
        }
        if (!lsCsrfToken && typeof lsMod.getLsCsrfToken === 'function') {
          lsCsrfToken = String(lsMod.getLsCsrfToken() || '').trim();
        }
      } catch { }
    }
  }

  if (!(lsPort > 0) || !lsCsrfToken) {
    const abMod = options.authBootstrapModule || (() => {
      try { return require('./authBootstrap'); } catch { return null; }
    })();
    if (abMod && typeof abMod === 'object') {
      try {
        if (!(lsPort > 0) && typeof abMod.getActiveLsBaseUrl === 'function') {
          const bu = String(abMod.getActiveLsBaseUrl() || '').trim();
          if (bu) {
            const parsed = new URL(bu);
            const parsedHost = normalizeLoopbackHostname(parsed.hostname);
            if (parsedHost && Number(parsed.port) > 0) {
              lsHost = parsedHost;
              lsPort = Number(parsed.port);
              lsUseHttps = parsed.protocol === 'https:';
            }
          }
        }
        if (!lsCsrfToken && typeof abMod.getActiveLsCsrfToken === 'function') {
          lsCsrfToken = String(abMod.getActiveLsCsrfToken() || '').trim();
        }
      } catch { }
    }
  }

  const isTestMode = Boolean(
    process.env.AG_METER_TEST_MODE === '1' ||
    process.env.NODE_ENV === 'test' ||
    process.env.NODE_TEST_CONTEXT
  );

  if (!(lsPort > 0) && (!isTestMode || typeof options.localApiConnect === 'function')) {
    try {
      const connectFn = typeof options.localApiConnect === 'function'
        ? options.localApiConnect
        : require('./local-api').connect;
      const api = await connectFn({ useSidecarEnv: true });
      if (api) {
        if (Number(api.port) > 0) {
          lsPort = Number(api.port);
          lsUseHttps = api.https === true || String(api.protocol || '').startsWith('https');
          const apiHostRaw = api.host || api.hostname || '';
          const apiHostNorm = normalizeLoopbackHostname(apiHostRaw);
          if (apiHostNorm) {
            lsHost = apiHostNorm;
          } else if (typeof api.baseUrl === 'string' || typeof api.origin === 'string') {
            try {
              const parsedApi = new URL(String(api.baseUrl || api.origin));
              const parsedApiHost = normalizeLoopbackHostname(parsedApi.hostname);
              if (parsedApiHost) lsHost = parsedApiHost;
            } catch { }
          }
        }
        if (!lsCsrfToken && api.csrf) lsCsrfToken = String(api.csrf).trim();
        if (!lsCsrfToken && api.csrfToken) lsCsrfToken = String(api.csrfToken).trim();
      }
    } catch { }
  }

  if (!Number.isInteger(lsPort) || lsPort < 1 || lsPort > 65535) {
    return emptyResult;
  }

  const effectiveHost = normalizeLoopbackHostname(lsHost) || '127.0.0.1';
  const formattedHost = effectiveHost === '::1' ? '[::1]' : effectiveHost;

  let data = null;
  try {
    const headers = {
      'content-type': 'application/json',
      'connect-protocol-version': '1',
      ...(lsCsrfToken ? { 'x-codeium-csrf-token': lsCsrfToken } : {})
    };
    if (typeof options.fetchFn === 'function') {
      const scheme = lsUseHttps ? 'https' : 'http';
      const resp = await options.fetchFn(
        `${scheme}://${formattedHost}:${lsPort}/exa.language_server_pb.LanguageServerService/GetSidecars`,
        { method: 'POST', headers, body: '{}' }
      );
      if (resp && typeof resp.json === 'function') {
        data = await resp.json();
      } else if (resp && typeof resp === 'object') {
        data = resp;
      }
    } else {
      data = await postJsonLoopback(
        lsPort,
        '/exa.language_server_pb.LanguageServerService/GetSidecars',
        headers,
        '{}',
        options.timeoutMs || 2500,
        lsUseHttps,
        effectiveHost
      );
    }
  } catch {
    return emptyResult;
  }

  const sidecars = Array.isArray(data?.sidecars)
    ? data.sidecars
    : (Array.isArray(data?.sidecar_infos) ? data.sidecar_infos : []);
  if (!sidecars.length) return emptyResult;

  const cs = options.customSchemeModule !== undefined
    ? options.customSchemeModule
    : (() => {
      try { return require('./customScheme'); } catch { return null; }
    })();

  let registeredInCustomScheme = false;
  let swarmHit = null;

  for (const sc of sidecars) {
    if (!sc || typeof sc !== 'object') continue;
    const scId = String(sc.sidecarId || sc.sidecar_id || sc.id || '').trim();
    const rawWebPort = Number(sc.webPort ?? sc.web_port ?? sc.port ?? 0);
    const rawBaseUrl = String(sc.baseUrl || sc.base_url || sc.url || '').trim();
    const normalizedBase = normalizeLoopbackSidecarBaseUrl(rawBaseUrl, rawWebPort);
    if (!scId || !normalizedBase) continue;
    let effectiveWebPort = rawWebPort;
    if (!(effectiveWebPort > 0)) {
      try { effectiveWebPort = Number(new URL(normalizedBase).port); } catch { }
    }
    const authority = computeSidecarAuthority(scId, effectiveWebPort);
    if (!authority) continue;

    if (cs && cs.extensionAuthorities instanceof Map) {
      if (!cs.extensionAuthorities.has(authority)) {
        cs.extensionAuthorities.set(authority, normalizedBase);
      }
      registeredInCustomScheme = true;
    }

    const isExactSwarm = scId.toLowerCase() === 'swarm/swarm_board';
    const isSwarmPrefix = /^swarm(\/|$)/i.test(scId);
    if (isExactSwarm || (!swarmHit && isSwarmPrefix)) {
      const authSearch = extractLoopbackSidecarAuthSearch(rawBaseUrl);
      swarmHit = {
        sidecarFound: true,
        sidecarId: scId,
        authority,
        pluginUrl: `plugin://${authority}/${authSearch}`,
        baseUrl: `${normalizedBase}${authSearch}`,
        webPort: effectiveWebPort,
        registeredInCustomScheme
      };
    }
  }

  if (swarmHit) {
    swarmHit.registeredInCustomScheme = registeredInCustomScheme;
    return swarmHit;
  }
  return { ...emptyResult, registeredInCustomScheme };
}

async function getSwarmSessionStatus(options = {}) {
  const disk = inspectConversationSwarmDiskState(options);
  const skipSidecar = options.skipSidecarDiscovery === true
    || (!disk.hasSwarm && options.discoverSidecarWhenEmpty !== true);
  const sidecar = skipSidecar
    ? {
      sidecarFound: false,
      sidecarId: null,
      authority: null,
      pluginUrl: null,
      baseUrl: null,
      webPort: null,
      registeredInCustomScheme: false
    }
    : await discoverAndRegisterNativeSwarmSidecar(options);

  return {
    ok: true,
    conversationId: disk.conversationId,
    hasSwarm: disk.hasSwarm,
    swarmId: disk.swarmId,
    member: disk.member,
    boardSummary: disk.boardSummary,
    sidecarFound: sidecar.sidecarFound,
    sidecarId: sidecar.sidecarId,
    authority: sidecar.authority,
    pluginUrl: sidecar.pluginUrl,
    baseUrl: sidecar.baseUrl,
    webPort: sidecar.webPort,
    registeredInCustomScheme: sidecar.registeredInCustomScheme
  };
}

function clearSwarmDiskCacheForTest() {
  swarmDiskCache.clear();
  swarmBrainIndexCache.clear();
  swarmLineCountCache.clear();
  swarmBoardSummaryCache.clear();
  swarmBoardWindowCache.clear();
  swarmTopologyCache.clear();
}

module.exports = {
  SWARM_LINE_SCAN_EXACT_MAX_BYTES,
  sanitizeConversationId,
  resolveSwarmAppDataDirs,
  computeSidecarAuthority,
  countJsonlLines,
  normalizeLoopbackHostname,
  normalizeLoopbackSidecarBaseUrl,
  postJsonLoopback,
  inspectConversationSwarmDiskState,
  discoverAndRegisterNativeSwarmSidecar,
  getSwarmSessionStatus,
  buildSwarmTopology,
  loadSwarmTopologyFromDisk,
  clearSwarmDiskCacheForTest
};
