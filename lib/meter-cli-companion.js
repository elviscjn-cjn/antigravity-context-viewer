'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');
const { scanCliSessions, formatCliStatusLine } = require('./meter-cli-monitor');
const { readFileTailChunkSync, readTailJsonlRecordsSync } = require('./meter-cli-adapter');
const storage = require('./meter-storage');
const { getStateDir } = require('./asar-engine');

const registryFileCache = new Map();
const tailSummaryCache = new Map();
const TAIL_SUMMARY_CACHE_MAX_ENTRIES = 64;
const DEFAULT_REGISTRY_MAX_ENTRIES = 128;
const DEFAULT_DEAD_PID_TTL_MS = 5 * 60 * 1000;
const DEFAULT_BINDING_REFRESH_INTERVAL_MS = 60 * 1000;

function serializeRegistry(regObj) {
  return JSON.stringify(regObj, null, 2) + '\n';
}

function cloneRegistryEntries(regObj) {
  const out = {};
  if (!regObj || typeof regObj !== 'object' || Array.isArray(regObj)) return out;
  for (const [k, v] of Object.entries(regObj)) {
    out[k] = v && typeof v === 'object' ? { ...v } : v;
  }
  return out;
}

function pruneDeadProcessRegistryEntries(regObj, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  if (!regObj || typeof regObj !== 'object' || Array.isArray(regObj)) {
    return {
      registry: {},
      changed: false,
      removedDead: 0,
      removedInvalid: 0,
      evictedOverflow: 0,
      kept: 0
    };
  }

  const nowRaw = Number(opts.now);
  const now = Number.isFinite(nowRaw) ? nowRaw : Date.now();
  const ttlRaw = Number(opts.deadTtlMs);
  const deadTtlMs = Number.isFinite(ttlRaw) && ttlRaw >= 0 ? ttlRaw : DEFAULT_DEAD_PID_TTL_MS;
  const maxRaw = Number(opts.maxEntries);
  const maxEntries = Number.isInteger(maxRaw) && maxRaw >= 0 ? maxRaw : DEFAULT_REGISTRY_MAX_ENTRIES;
  const aliveCheck = typeof opts.isPidAliveFn === 'function' ? opts.isPidAliveFn : isPidAlive;
  const protectPidKey = opts.protectPid !== undefined && opts.protectPid !== null
    ? String(opts.protectPid)
    : null;

  const rawEntries = Object.entries(regObj);
  const survivors = [];
  let removedDead = 0;
  let removedInvalid = 0;
  let changed = false;

  for (const [rawKey, entry] of rawEntries) {
    const pidNum = Number(rawKey);
    const validKey = /^\d+$/.test(rawKey) && Number.isInteger(pidNum) && pidNum > 0;
    const validEntry = Boolean(
      entry &&
      typeof entry === 'object' &&
      !Array.isArray(entry) &&
      typeof entry.sessionId === 'string' &&
      entry.sessionId.trim().length > 0
    );

    if (!validKey || !validEntry) {
      removedInvalid += 1;
      changed = true;
      continue;
    }

    const isProtected = protectPidKey !== null && rawKey === protectPidKey;
    let alive = false;
    if (isProtected) {
      alive = true;
    } else {
      try {
        alive = Boolean(aliveCheck(pidNum));
      } catch {
        alive = false;
      }
    }

    const updatedAt = toFiniteNumber(entry.updatedAt) ?? 0;
    const ageMs = now - updatedAt;

    if (!alive) {
      const isExpired = deadTtlMs <= 0 ? true : (updatedAt <= 0 || ageMs > deadTtlMs);
      if (isExpired) {
        removedDead += 1;
        changed = true;
        continue;
      }
    }

    survivors.push({
      key: rawKey,
      pid: pidNum,
      alive,
      isProtected,
      updatedAt,
      entry: { ...entry }
    });
  }

  let evictedOverflow = 0;
  let finalList = survivors;
  if (survivors.length > maxEntries) {
    const sorted = survivors.slice().sort((a, b) => {
      if (a.isProtected !== b.isProtected) return a.isProtected ? -1 : 1;
      if (a.alive !== b.alive) return a.alive ? -1 : 1;
      if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt;
      return b.pid - a.pid;
    });
    finalList = sorted.slice(0, maxEntries);
    evictedOverflow = survivors.length - finalList.length;
    if (evictedOverflow > 0) changed = true;
  }

  const keptSet = new Set(finalList.map(item => item.key));
  const nextReg = {};
  for (const [rawKey] of rawEntries) {
    if (!keptSet.has(rawKey)) continue;
    const item = finalList.find(x => x.key === rawKey);
    if (item) nextReg[rawKey] = item.entry;
  }

  return {
    registry: nextReg,
    changed,
    removedDead,
    removedInvalid,
    evictedOverflow,
    kept: Object.keys(nextReg).length
  };
}

function writeProcessRegistryAtomic(regPath, regObj, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const fsImpl = opts._fs || fs;
  const isRealFs = fsImpl === fs;
  const runtimePlatform = opts._platform || process.platform;
  const resolvedPath = path.resolve(regPath);
  const pruned = opts.skipPrune === true
    ? { registry: cloneRegistryEntries(regObj), changed: false, removedDead: 0, removedInvalid: 0, evictedOverflow: 0, kept: Object.keys(regObj || {}).length }
    : pruneDeadProcessRegistryEntries(regObj, opts);
  const targetObj = pruned.registry;
  const serialized = serializeRegistry(targetObj);

  if (opts.forceWrite !== true) {
    try {
      const st = fsImpl.statSync(resolvedPath);
      if (st.isFile()) {
        if (isRealFs) {
          const cached = registryFileCache.get(resolvedPath);
          if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size && cached.serialized === serialized) {
            return { written: false, pruned, registry: targetObj };
          }
        }
        if (st.size === Buffer.byteLength(serialized, 'utf8')) {
          const existingText = fsImpl.readFileSync(resolvedPath, 'utf8');
          if (existingText === serialized) {
            if (isRealFs) {
              registryFileCache.set(resolvedPath, {
                mtimeMs: st.mtimeMs,
                size: st.size,
                serialized,
                data: cloneRegistryEntries(targetObj)
              });
            }
            return { written: false, pruned, registry: targetObj };
          }
        }
      }
    } catch {}
  }

  const dir = path.dirname(resolvedPath);
  fsImpl.mkdirSync(dir, { recursive: true });
  const tmpPath = `${resolvedPath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fsImpl.writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
    if (runtimePlatform !== 'win32' && typeof fsImpl.chmodSync === 'function') {
      try { fsImpl.chmodSync(tmpPath, 0o600); } catch {}
    }
    storage.renameFileWithTransientRetrySync(fsImpl, tmpPath, resolvedPath);
    if (runtimePlatform !== 'win32' && typeof fsImpl.chmodSync === 'function') {
      try { fsImpl.chmodSync(resolvedPath, 0o600); } catch {}
    }
    if (isRealFs) {
      try {
        const st = fsImpl.statSync(resolvedPath);
        registryFileCache.set(resolvedPath, {
          mtimeMs: st.mtimeMs,
          size: st.size,
          serialized,
          data: cloneRegistryEntries(targetObj)
        });
      } catch {
        registryFileCache.delete(resolvedPath);
      }
    }
    return { written: true, pruned, registry: targetObj };
  } finally {
    try { if (fsImpl.existsSync(tmpPath)) fsImpl.unlinkSync(tmpPath); } catch {}
  }
}

function isPidAlive(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (err) {
    if (err && err.code === 'EPERM') return true;
    return false;
  }
}

function getProcessRegistryPath(stateDir = null) {
  const dir = stateDir || getStateDir();
  return path.join(dir, '.cli-process-sessions.json');
}

function readProcessRegistry(stateDir = null, options = {}) {
  let regPath = null;
  try {
    regPath = path.resolve(getProcessRegistryPath(stateDir));
    const bypassCache = Boolean(options && options.bypassCache === true);
    let stat;
    try {
      stat = fs.statSync(regPath);
    } catch {
      registryFileCache.delete(regPath);
      return {};
    }
    if (!stat.isFile()) {
      registryFileCache.delete(regPath);
      return {};
    }
    if (!bypassCache) {
      const cached = registryFileCache.get(regPath);
      if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
        return cloneRegistryEntries(cached.data);
      }
    }
    const rawText = fs.readFileSync(regPath, 'utf8');
    const parsed = JSON.parse(rawText);
    const normalized = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    if (registryFileCache.size >= 32) {
      const oldest = registryFileCache.keys().next().value;
      if (oldest !== undefined) registryFileCache.delete(oldest);
    }
    registryFileCache.set(regPath, {
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      serialized: rawText,
      data: cloneRegistryEntries(normalized)
    });
    return cloneRegistryEntries(normalized);
  } catch {
    if (regPath) {
      registryFileCache.delete(regPath);
    }
    return {};
  }
}

function toFiniteNumber(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function collectCliSessionTailSummary(logFilePath, options = {}) {
  if (typeof logFilePath !== 'string' || !logFilePath.trim()) {
    return { ok: false, error: 'invalid_log_path', fromCache: false };
  }
  const fsImpl = options.fs || fs;
  const resolved = path.resolve(logFilePath);
  const useCache = fsImpl === fs && options.force !== true && options.noCache !== true;

  let stat = null;
  if (useCache) {
    try {
      stat = fsImpl.statSync(resolved);
      if (stat && stat.isFile()) {
        const hit = tailSummaryCache.get(resolved);
        if (hit && hit.mtimeMs === stat.mtimeMs && hit.size === stat.size && hit.maxBytes === (options.maxBytes || 0)) {
          return { ...hit.summary, fromCache: true };
        }
      }
    } catch {
      tailSummaryCache.delete(resolved);
    }
  }

  const tailRes = readTailJsonlRecordsSync(resolved, {
    maxBytes: options.maxBytes,
    maxRecords: options.maxRecords || 100,
    fs: fsImpl
  });
  if (!tailRes.ok) {
    return {
      ok: false,
      error: tailRes.error,
      fromCache: false,
      stats: tailRes.stats
    };
  }

  let sessionId = null;
  let model = null;
  let cwd = null;
  let usedTokens = null;
  let limitTokens = null;
  let timestampMs = 0;

  for (let i = tailRes.records.length - 1; i >= 0; i--) {
    const rec = tailRes.records[i];
    if (!rec || typeof rec !== 'object') continue;
    if (!sessionId && typeof (rec.sessionId || rec.conversationId || rec.session_id) === 'string') {
      sessionId = String(rec.sessionId || rec.conversationId || rec.session_id).trim() || null;
    }
    if (!model && typeof (rec.model || rec.modelId || rec.model_id) === 'string') {
      model = String(rec.model || rec.modelId || rec.model_id).trim() || null;
    }
    if (!cwd && typeof (rec.cwd || rec.workspacePath || rec.workspace) === 'string') {
      cwd = String(rec.cwd || rec.workspacePath || rec.workspace).trim() || null;
    }
    if (usedTokens === null) {
      const candUsed = toFiniteNumber(
        rec.usedTokens ?? rec.contextUsedTokens ?? rec.totalInputTokens ?? rec.usage?.input_tokens ?? rec.usage?.prompt_tokens
      );
      if (candUsed !== null && candUsed >= 0) usedTokens = Math.round(candUsed);
    }
    if (limitTokens === null) {
      const candLimit = toFiniteNumber(rec.limitTokens ?? rec.contextLimitTokens ?? rec.budget ?? rec.maxContextTokens);
      if (candLimit !== null && candLimit > 0) limitTokens = Math.round(candLimit);
    }
    if (!timestampMs) {
      const rawTs = rec.timestampMs ?? rec.timestamp ?? rec.ts ?? rec.updatedAt;
      if (typeof rawTs === 'number' && Number.isFinite(rawTs)) {
        timestampMs = rawTs > 1e12 ? rawTs : (rawTs > 1e9 ? rawTs * 1000 : rawTs);
      } else if (typeof rawTs === 'string' && rawTs.trim()) {
        const parsedTs = Date.parse(rawTs);
        if (Number.isFinite(parsedTs)) timestampMs = parsedTs;
      }
    }
    if (sessionId && model && cwd && usedTokens !== null && limitTokens !== null && timestampMs) {
      break;
    }
  }

  const summary = {
    ok: true,
    sessionId,
    model,
    cwd,
    usedTokens,
    limitTokens,
    timestampMs,
    latestRecord: tailRes.latest,
    validLines: tailRes.stats.validLines,
    corruptLines: tailRes.stats.corruptLines,
    truncated: tailRes.stats.truncated,
    fileSize: tailRes.stats.fileSize,
    bytesRead: tailRes.stats.bytesRead,
    stats: tailRes.stats,
    fromCache: false
  };

  if (useCache) {
    if (tailSummaryCache.has(resolved)) {
      tailSummaryCache.delete(resolved);
    } else if (tailSummaryCache.size >= TAIL_SUMMARY_CACHE_MAX_ENTRIES) {
      const oldest = tailSummaryCache.keys().next().value;
      if (oldest !== undefined) tailSummaryCache.delete(oldest);
    }
    tailSummaryCache.set(resolved, {
      mtimeMs: tailRes.stats.mtimeMs || (stat ? stat.mtimeMs : 0),
      size: tailRes.stats.fileSize,
      maxBytes: options.maxBytes || 0,
      summary
    });
  }

  return summary;
}

function clearCompanionCaches() {
  registryFileCache.clear();
  tailSummaryCache.clear();
}

function recordProcessSessionBinding({
  pid,
  sessionId,
  cwd = null,
  stateDir = null,
  now = Date.now(),
  deadTtlMs = DEFAULT_DEAD_PID_TTL_MS,
  maxEntries = DEFAULT_REGISTRY_MAX_ENTRIES,
  isPidAliveFn = isPidAlive,
  refreshIntervalMs = DEFAULT_BINDING_REFRESH_INTERVAL_MS,
  lockOptions = undefined,
  _withFileLockSync = null
} = {}) {
  const pidNum = Number(pid);
  const normSessionId = typeof sessionId === 'string' ? sessionId.trim() : '';
  if (!Number.isInteger(pidNum) || pidNum <= 0 || !normSessionId) {
    return { ok: false, written: false, changed: false, removedDead: 0, evictedOverflow: 0 };
  }
  try {
    const regPath = path.resolve(getProcessRegistryPath(stateDir));
    const lockFn = typeof _withFileLockSync === 'function' ? _withFileLockSync : storage.withFileLockSync;
    return lockFn(regPath, () => {
      const reg = readProcessRegistry(stateDir, { bypassCache: true });
      const pidKey = String(pidNum);
      const normCwd = cwd ? path.resolve(cwd) : null;
      const nowTs = Number.isFinite(Number(now)) ? Number(now) : Date.now();
      const refreshGap = Number.isFinite(Number(refreshIntervalMs)) && Number(refreshIntervalMs) >= 0
        ? Number(refreshIntervalMs)
        : DEFAULT_BINDING_REFRESH_INTERVAL_MS;

      const pruned = pruneDeadProcessRegistryEntries(reg, {
        now: nowTs,
        deadTtlMs,
        maxEntries,
        isPidAliveFn,
        protectPid: pidNum
      });
      const nextReg = pruned.registry;
      const existing = nextReg[pidKey];
      const existingUpdatedAt = toFiniteNumber(existing?.updatedAt) ?? 0;
      const sameBinding = Boolean(
        existing &&
        existing.pid === pidNum &&
        existing.sessionId === normSessionId &&
        (existing.cwd || null) === normCwd &&
        existingUpdatedAt > 0 &&
        (nowTs - existingUpdatedAt) >= 0 &&
        (nowTs - existingUpdatedAt) < refreshGap
      );

      if (sameBinding && !pruned.changed && fs.existsSync(regPath)) {
        return {
          ok: true,
          written: false,
          changed: false,
          removedDead: 0,
          evictedOverflow: 0,
          kept: pruned.kept
        };
      }

      nextReg[pidKey] = {
        pid: pidNum,
        sessionId: normSessionId,
        cwd: normCwd,
        updatedAt: sameBinding ? existingUpdatedAt : nowTs
      };

      const finalPruned = pruneDeadProcessRegistryEntries(nextReg, {
        now: nowTs,
        deadTtlMs,
        maxEntries,
        isPidAliveFn,
        protectPid: pidNum
      });
      const writeRes = writeProcessRegistryAtomic(regPath, finalPruned.registry, {
        skipPrune: true
      });
      return {
        ok: true,
        written: writeRes.written,
        changed: writeRes.written || pruned.changed || finalPruned.changed,
        removedDead: pruned.removedDead + finalPruned.removedDead,
        evictedOverflow: pruned.evictedOverflow + finalPruned.evictedOverflow,
        kept: finalPruned.kept
      };
    }, lockOptions);
  } catch {
    return { ok: false, written: false, changed: false, removedDead: 0, evictedOverflow: 0 };
  }
}

function getProcessSessionBinding(pid, { stateDir = null } = {}) {
  if (!pid) return null;
  const reg = readProcessRegistry(stateDir);
  return reg[String(pid)] || null;
}

function removeProcessSessionBinding(pid, {
  stateDir = null,
  now = Date.now(),
  deadTtlMs = DEFAULT_DEAD_PID_TTL_MS,
  maxEntries = DEFAULT_REGISTRY_MAX_ENTRIES,
  isPidAliveFn = isPidAlive,
  lockOptions = undefined,
  _withFileLockSync = null
} = {}) {
  if (!pid) return { ok: false, written: false, changed: false };
  try {
    const regPath = path.resolve(getProcessRegistryPath(stateDir));
    if (!fs.existsSync(path.dirname(regPath))) {
      return { ok: true, written: false, changed: false };
    }
    const lockFn = typeof _withFileLockSync === 'function' ? _withFileLockSync : storage.withFileLockSync;
    return lockFn(regPath, () => {
      if (!fs.existsSync(regPath)) {
        registryFileCache.delete(regPath);
        return { ok: true, written: false, changed: false };
      }
      const reg = readProcessRegistry(stateDir, { bypassCache: true });
      const pidKey = String(pid);
      const hadTarget = Object.prototype.hasOwnProperty.call(reg, pidKey);
      if (hadTarget) {
        delete reg[pidKey];
      }
      const pruned = pruneDeadProcessRegistryEntries(reg, {
        now,
        deadTtlMs,
        maxEntries,
        isPidAliveFn
      });
      if (!hadTarget && !pruned.changed) {
        return { ok: true, written: false, changed: false };
      }
      const writeRes = writeProcessRegistryAtomic(regPath, pruned.registry, { skipPrune: true });
      return { ok: true, written: writeRes.written, changed: hadTarget || pruned.changed };
    }, lockOptions);
  } catch {
    return { ok: false, written: false, changed: false };
  }
}

function setTerminalTitle(title, options = {}) {
  if (!title) return;
  try {
    const safeTitle = String(title).replace(/[\x00-\x1f\x7f-\x9f]/g, ' ').trim();
    if (!safeTitle) return;
    const stdoutRef = options.stdout || process.stdout;
    const stderrRef = options.stderr || process.stderr;
    if (stdoutRef && stdoutRef.isTTY && typeof stdoutRef.write === 'function') {
      stdoutRef.write(`\x1b]0;${safeTitle}\x07`);
    } else if (stderrRef && stderrRef.isTTY && typeof stderrRef.write === 'function') {
      stderrRef.write(`\x1b]0;${safeTitle}\x07`);
    } else if (process.platform === 'win32' && options && options.allowCmdTitleFallback === true) {
      const cmdSafeTitle = safeTitle.replace(/[&|<>^%!"`\r\n]/g, ' ').slice(0, 240).trim();
      if (!cmdSafeTitle) return;
      spawnSync('cmd.exe', ['/d', '/c', 'title', cmdSafeTitle], {
        stdio: 'ignore',
        windowsHide: true,
        timeout: 1000
      });
    }
  } catch {}
}

const NON_INTERACTIVE_SUBCOMMANDS = new Set([
  'acp',
  'mcp',
  'lsp',
  'serve',
  'server',
  'daemon',
  'version',
  'help'
]);

const NON_INTERACTIVE_FLAGS = new Set([
  '--acp',
  '--mcp',
  '--version',
  '-v',
  '-V',
  '--help',
  '-h'
]);

function extractPrimarySubcommand(runArgs = []) {
  if (!Array.isArray(runArgs)) return '';
  const valueTakingFlags = new Set([
    '--model', '-m',
    '--gemini-dir',
    '--cwd',
    '--conversation',
    '--add-dir',
    '--config',
    '--log-level',
    '--output-format'
  ]);
  for (let i = 0; i < runArgs.length; i++) {
    const arg = String(runArgs[i] || '').trim();
    if (!arg) continue;
    if (arg === '--') break;
    if (arg.startsWith('-')) {
      if (!arg.includes('=') && valueTakingFlags.has(arg)) {
        i += 1;
      }
      continue;
    }
    return arg.toLowerCase();
  }
  return '';
}

function isNonInteractiveCliInvocation(runArgs = [], options = {}) {
  if (options && options.forceInteractive === true) return false;
  if (options && options.nonInteractive === true) return true;
  const args = Array.isArray(runArgs) ? runArgs : [];
  for (const raw of args) {
    const token = String(raw || '').trim();
    if (NON_INTERACTIVE_FLAGS.has(token)) return true;
  }
  const sub = extractPrimarySubcommand(args);
  if (sub && NON_INTERACTIVE_SUBCOMMANDS.has(sub)) return true;
  const stdoutRef = options.stdout || process.stdout;
  const stderrRef = options.stderr || process.stderr;
  const hasTty = Boolean((stdoutRef && stdoutRef.isTTY) || (stderrRef && stderrRef.isTTY));
  if (!hasTty && options.allowHeadlessPolling !== true) return true;
  return false;
}

function parseCompanionArgs(argv = process.argv.slice(2)) {
  const opts = {
    targetPid: null,
    parentPid: null,
    cwd: process.cwd(),
    interval: 1000,
    stateDir: null,
    agCliDir: null,
    agDir: null,
    once: false,
    runTarget: null,
    runArgs: []
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--run' && i + 1 < argv.length) {
      opts.runTarget = argv[++i];
      opts.runArgs = argv.slice(i + 1);
      break;
    } else if (a === '--target-pid' && i + 1 < argv.length) {
      const n = parseInt(argv[++i], 10);
      if (Number.isInteger(n) && n > 0) opts.targetPid = n;
    } else if (a === '--parent-pid' && i + 1 < argv.length) {
      const n = parseInt(argv[++i], 10);
      if (Number.isInteger(n) && n > 0) opts.parentPid = n;
    } else if (a === '--cwd' && i + 1 < argv.length) {
      opts.cwd = argv[++i];
    } else if (a === '--interval' && i + 1 < argv.length) {
      const n = parseInt(argv[++i], 10);
      if (Number.isInteger(n) && n >= 200) opts.interval = n;
    } else if (a === '--state-dir' && i + 1 < argv.length) {
      opts.stateDir = argv[++i];
    } else if (a === '--ag-cli-dir' && i + 1 < argv.length) {
      opts.agCliDir = argv[++i];
    } else if (a === '--ag-dir' && i + 1 < argv.length) {
      opts.agDir = argv[++i];
    } else if (a === '--once') {
      opts.once = true;
    }
  }

  return opts;
}

const DEFAULT_WRAPPER_MATCH_WINDOW_MS = 3000;
const DEFAULT_WATCHER_ATTACH_WINDOW_MS = 5 * 60 * 1000;

function normalizeWorkspacePathForPlatform(rawPath, runtimePlatform = process.platform, options = {}) {
  if (!rawPath || typeof rawPath !== 'string') return null;
  const trimmed = rawPath.trim();
  if (!trimmed) return null;
  const isCaseInsensitive = runtimePlatform === 'win32' || runtimePlatform === 'darwin';
  const isSimulatedPosixOnWin = process.platform === 'win32' && runtimePlatform !== 'win32' && trimmed.startsWith('/');
  const isSimulatedWinOnPosix = process.platform !== 'win32' && runtimePlatform === 'win32';
  let resolved;
  if (runtimePlatform === 'win32') {
    resolved = path.win32.resolve(trimmed);
  } else if (isSimulatedPosixOnWin) {
    resolved = path.posix.resolve(trimmed);
  } else {
    resolved = path.resolve(trimmed);
  }
  const fsImpl = (options && (options._fs || options.fs)) || fs;
  const hasCustomFs = fsImpl !== fs;
  if (hasCustomFs || (!isSimulatedPosixOnWin && !isSimulatedWinOnPosix)) {
    try {
      const existsOk = typeof fsImpl.existsSync === 'function' ? fsImpl.existsSync(resolved) : true;
      if (existsOk) {
        const realpathFn = (fsImpl.realpathSync && typeof fsImpl.realpathSync.native === 'function')
          ? fsImpl.realpathSync.native
          : (typeof fsImpl.realpathSync === 'function' ? fsImpl.realpathSync : null);
        if (realpathFn) {
          const real = realpathFn(resolved);
          if (typeof real === 'string' && real.trim()) {
            resolved = real.trim();
          }
        }
      }
    } catch {}
  }
  return isCaseInsensitive ? resolved.toLowerCase() : resolved;
}

function extractConversationIdFromArgs(runArgs) {
  if (!Array.isArray(runArgs) || runArgs.length === 0) return null;
  for (let i = 0; i < runArgs.length; i++) {
    const arg = typeof runArgs[i] === 'string' ? runArgs[i] : '';
    if (!arg) continue;
    if (arg === '--') break;
    if (arg === '--conversation') {
      const nextVal = typeof runArgs[i + 1] === 'string' ? runArgs[i + 1].trim() : '';
      if (nextVal && !nextVal.startsWith('-')) {
        return nextVal;
      }
      return null;
    }
    if (arg.startsWith('--conversation=')) {
      const inlineVal = arg.slice('--conversation='.length).trim();
      if (inlineVal && !inlineVal.startsWith('-')) {
        return inlineVal;
      }
      return null;
    }
  }
  return null;
}

function pickLatestSessionCandidate(candidates) {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];
  const statusRank = (s) => {
    if (s?.status === 'active') return 3;
    if (s?.status === 'started') return 2;
    if (s?.hasPresenceLock) return 1;
    return 0;
  };
  return candidates.slice().sort((a, b) => {
    const aMs = Number(a?.lastActiveMs || 0);
    const bMs = Number(b?.lastActiveMs || 0);
    if (bMs !== aMs) return bMs - aMs;
    return statusRank(b) - statusRank(a);
  })[0];
}

function resolveSessionForCwd(scan, cwd, options = {}) {
  if (!scan || !Array.isArray(scan.sessions) || scan.sessions.length === 0) {
    return null;
  }

  const targetPid = options.targetPid || null;
  const stateDir = options.stateDir || null;
  const startTime = Number(options.startTime) || 0;
  const runtimePlatform = options.platform || process.platform;
  const mode = options.mode || (options.allowLateAttach === true ? 'watcher' : null);
  const allowLateAttach = mode !== 'wrapper';
  const rawAttachWindow = Number(options.attachWindowMs);
  const attachWindowMs = Number.isFinite(rawAttachWindow) && rawAttachWindow >= DEFAULT_WRAPPER_MATCH_WINDOW_MS
    ? rawAttachWindow
    : DEFAULT_WATCHER_ATTACH_WINDOW_MS;

  const pidCandidates = [targetPid, options.companionPid].filter(Boolean);
  for (const pidCand of pidCandidates) {
    const binding = getProcessSessionBinding(pidCand, { stateDir });
    if (binding && binding.sessionId) {
      const matched = scan.sessions.find(s => s.sessionId === binding.sessionId);
      if (matched) return matched;
    }
  }

  const normTarget = normalizeWorkspacePathForPlatform(cwd, runtimePlatform);
  if (normTarget && startTime > 0) {
    const sameCwdSessions = scan.sessions.filter(s => {
      const normSessionCwd = normalizeWorkspacePathForPlatform(s?.cwd, runtimePlatform);
      return Boolean(normSessionCwd && normSessionCwd === normTarget);
    });

    const strictCandidates = sameCwdSessions.filter(s => Number(s?.lastActiveMs || 0) >= (startTime - DEFAULT_WRAPPER_MATCH_WINDOW_MS));
    let selected = null;
    if (strictCandidates.length === 1) {
      selected = strictCandidates[0];
    } else if (strictCandidates.length > 1 && allowLateAttach) {
      selected = pickLatestSessionCandidate(strictCandidates);
    } else if (strictCandidates.length === 0 && allowLateAttach) {
      const lateAttachCandidates = sameCwdSessions.filter(s => {
        if (s?.status === 'stale') return false;
        const lastMs = Number(s?.lastActiveMs || 0);
        const isActiveLike = s?.status === 'active' || s?.status === 'started' || s?.hasPresenceLock === true;
        if (!isActiveLike) return false;
        if (lastMs > 0) {
          return lastMs >= (startTime - attachWindowMs);
        }
        return s?.status === 'started' || s?.hasPresenceLock === true;
      });
      selected = pickLatestSessionCandidate(lateAttachCandidates);
    }

    if (selected) {
      if (targetPid) {
        recordProcessSessionBinding({ pid: targetPid, sessionId: selected.sessionId, cwd, stateDir });
      }
      return selected;
    }
  }

  return null;
}

function runCompanion(options = {}) {
  const opts = { ...parseCompanionArgs(), ...options };

  if (opts.runTarget) {
    return runAsWrapper(opts);
  }

  return runAsWatcher(opts);
}

function runAsWrapper(opts) {
  const startTime = Date.now();
  const passivePassthrough = isNonInteractiveCliInvocation(opts.runArgs, opts);
  let originalTitleRestored = false;
  let timer = null;

  const restoreTitle = () => {
    if (passivePassthrough || originalTitleRestored) return;
    originalTitleRestored = true;
    setTerminalTitle('Antigravity CLI', opts);
  };

  if (!passivePassthrough) {
    setTerminalTitle('◔ 上下文: 等待当前会话就绪… | agy', opts);
  }

  let safeCwd = opts.cwd;
  try {
    if (!safeCwd || !fs.existsSync(safeCwd) || !fs.statSync(safeCwd).isDirectory()) {
      safeCwd = process.cwd();
    }
  } catch {
    safeCwd = process.cwd();
  }

  let child = null;
  if (passivePassthrough || typeof opts._spawn === 'function') {
    const spawnFn = typeof opts._spawn === 'function' ? opts._spawn : spawn;
    try {
      child = spawnFn(opts.runTarget, opts.runArgs, {
        stdio: 'inherit',
        cwd: safeCwd,
        env: {
          ...process.env,
          AG_METER_COMPANION_PID: String(process.pid)
        },
        windowsHide: passivePassthrough ? true : false
      });
    } catch (spawnErr) {
      restoreTitle();
      if (opts.noProcessExit === true) {
        return { child: null, error: spawnErr, stop: restoreTitle, tick: () => {}, passivePassthrough };
      }
      console.error('启动 agy 失败:', spawnErr && spawnErr.message ? spawnErr.message : String(spawnErr));
      process.exit(1);
      return { child: null, error: spawnErr, stop: restoreTitle, tick: () => {}, passivePassthrough };
    }
  } else {
    try {
      child = spawn(opts.runTarget, opts.runArgs, {
        stdio: 'inherit',
        cwd: safeCwd,
        env: {
          ...process.env,
          AG_METER_COMPANION_PID: String(process.pid)
        },
        windowsHide: false
      });
  } catch (spawnErr) {
    restoreTitle();
    if (opts.noProcessExit === true) {
      return { child: null, error: spawnErr, stop: restoreTitle, tick: () => {} };
    }
    console.error('启动 agy 失败:', spawnErr && spawnErr.message ? spawnErr.message : String(spawnErr));
    process.exit(1);
      return { child: null, error: spawnErr, stop: restoreTitle, tick: () => {} };
    }
  }

  const targetPid = child && child.pid ? child.pid : null;
  let initialTimer = null;
  let signalHandlersBound = false;
  let exitHandlerBound = false;

  const resumeId = !passivePassthrough && targetPid ? extractConversationIdFromArgs(opts.runArgs) : null;
  if (resumeId) {
    recordProcessSessionBinding({
      pid: targetPid,
      sessionId: resumeId,
      cwd: safeCwd,
      stateDir: opts.stateDir
    });
    recordProcessSessionBinding({
      pid: process.pid,
      sessionId: resumeId,
      cwd: safeCwd,
      stateDir: opts.stateDir
    });
  }

  const onSigInt = () => {};
  const onSigTerm = () => {
    try { child.kill('SIGTERM'); } catch {}
  };
  const onProcessExit = () => {
    restoreTitle();
  };

  const detachSignalHandlers = () => {
    if (signalHandlersBound) {
      signalHandlersBound = false;
      process.removeListener('SIGINT', onSigInt);
      process.removeListener('SIGTERM', onSigTerm);
    }
    if (exitHandlerBound) {
      exitHandlerBound = false;
      process.removeListener('exit', onProcessExit);
    }
  };

  const cleanup = () => {
    detachSignalHandlers();
    if (initialTimer) {
      clearTimeout(initialTimer);
      initialTimer = null;
    }
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    if (!passivePassthrough) {
      if (targetPid) {
        removeProcessSessionBinding(targetPid, { stateDir: opts.stateDir });
      }
      removeProcessSessionBinding(process.pid, { stateDir: opts.stateDir });
      restoreTitle();
    }
  };

  const tick = () => {
    if (passivePassthrough) return;
    if (targetPid && !isPidAlive(targetPid)) {
      cleanup();
      if (opts.noProcessExit !== true) {
        process.exit(0);
      }
      return;
    }
    try {
      const scan = scanCliSessions({
        stateDir: opts.stateDir,
        agCliDir: opts.agCliDir,
        agDir: opts.agDir
      });
      const session = resolveSessionForCwd(scan, safeCwd, {
        targetPid,
        companionPid: process.pid,
        stateDir: opts.stateDir,
        startTime,
        mode: 'wrapper'
      });
      if (session) {
        const line = formatCliStatusLine(session, { columns: 100 });
        setTerminalTitle(`${line} | agy`, opts);
      } else {
        setTerminalTitle('◔ 上下文: 等待当前会话就绪… | agy', opts);
      }
    } catch {}
  };

  if (!passivePassthrough) {
    initialTimer = setTimeout(() => {
      initialTimer = null;
      tick();
    }, 300);
    initialTimer.unref?.();
    timer = setInterval(tick, opts.interval);
    timer.unref?.();
  }

  child.on('exit', (code, signal) => {
    cleanup();
    if (opts.noProcessExit === true) return;
    const exitCode = typeof code === 'number' ? code : (signal ? 1 : 0);
    process.exit(exitCode);
  });

  child.on('error', (err) => {
    cleanup();
    if (opts.noProcessExit === true) return;
    console.error('启动 agy 失败:', err.message);
    process.exit(1);
  });

  if (opts.noProcessExit !== true) {
    process.on('SIGINT', onSigInt);
    process.on('SIGTERM', onSigTerm);
    signalHandlersBound = true;
    if (!passivePassthrough) {
      process.on('exit', onProcessExit);
      exitHandlerBound = true;
    }
  }

  return { child, stop: cleanup, tick, passivePassthrough };
}

function runAsWatcher(opts) {
  const startTime = Date.now();
  let timer = null;
  let running = true;
  let originalTitleRestored = false;
  let signalHandlersBound = false;
  const noExit = opts.noProcessExit === true;
  const pidAliveCheck = typeof opts.isPidAliveFn === 'function' ? opts.isPidAliveFn : isPidAlive;

  const restoreTitle = () => {
    if (originalTitleRestored) return;
    originalTitleRestored = true;
    setTerminalTitle('Antigravity CLI', opts);
  };

  const onSigInt = () => {
    cleanup();
    if (!noExit) {
      process.exit(0);
    }
  };

  const onSigTerm = () => {
    cleanup();
    if (!noExit) {
      process.exit(0);
    }
  };

  const onProcessExit = () => {
    restoreTitle();
  };

  const detachSignalHandlers = () => {
    if (!signalHandlersBound) return;
    signalHandlersBound = false;
    process.removeListener('SIGINT', onSigInt);
    process.removeListener('SIGTERM', onSigTerm);
    process.removeListener('exit', onProcessExit);
  };

  const cleanup = () => {
    detachSignalHandlers();
    if (!running) return;
    running = false;
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    if (opts.targetPid) {
      removeProcessSessionBinding(opts.targetPid, { stateDir: opts.stateDir });
    }
    restoreTitle();
  };

  const tick = () => {
    if (!running) return;
    if (opts.targetPid && !pidAliveCheck(opts.targetPid)) {
      cleanup();
      if (!noExit) {
        process.exit(0);
      }
      return;
    }
    if (opts.parentPid && !pidAliveCheck(opts.parentPid)) {
      cleanup();
      if (!noExit) {
        process.exit(0);
      }
      return;
    }

    try {
      const scan = scanCliSessions({
        stateDir: opts.stateDir,
        agCliDir: opts.agCliDir,
        agDir: opts.agDir
      });
      const session = resolveSessionForCwd(scan, opts.cwd, {
        targetPid: opts.targetPid || opts.parentPid,
        stateDir: opts.stateDir,
        startTime,
        mode: 'watcher'
      });
      if (session) {
        const line = formatCliStatusLine(session, { columns: 80 });
        setTerminalTitle(`${line} | agy`, opts);
      } else {
        setTerminalTitle('◔ 上下文: 等待当前会话就绪… | agy', opts);
      }
    } catch {}

    if (opts.once) {
      cleanup();
    }
  };

  tick();

  if (!opts.once && running) {
    timer = setInterval(tick, opts.interval);
    timer.unref?.();

    process.on('SIGINT', onSigInt);
    process.on('SIGTERM', onSigTerm);
    process.on('exit', onProcessExit);
    signalHandlersBound = true;
  }

  return { stop: cleanup, tick };
}

if (require.main === module) {
  runCompanion();
}

module.exports = {
  DEFAULT_REGISTRY_MAX_ENTRIES,
  DEFAULT_DEAD_PID_TTL_MS,
  DEFAULT_BINDING_REFRESH_INTERVAL_MS,
  DEFAULT_WRAPPER_MATCH_WINDOW_MS,
  DEFAULT_WATCHER_ATTACH_WINDOW_MS,
  isPidAlive,
  setTerminalTitle,
  extractPrimarySubcommand,
  extractConversationIdFromArgs,
  isNonInteractiveCliInvocation,
  parseCompanionArgs,
  pruneDeadProcessRegistryEntries,
  writeProcessRegistryAtomic,
  readProcessRegistry,
  recordProcessSessionBinding,
  getProcessSessionBinding,
  removeProcessSessionBinding,
  normalizeWorkspacePathForPlatform,
  resolveSessionForCwd,
  readFileTailChunkSync,
  readTailJsonlRecordsSync,
  collectCliSessionTailSummary,
  clearCompanionCaches,
  runCompanion
};
