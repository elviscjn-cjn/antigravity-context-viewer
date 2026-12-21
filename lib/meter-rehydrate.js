'use strict';
// Preserve Electron ASAR support in the host process.

/**
 * Antigravity 压缩后上下文恢复与跨 /fork 溯源 Hook 生命周期管理模块 (meter-rehydrate.js)
 * 思路参考 AGY Post-Compact Rehydration 方案，本仓库附带的恢复脚本与管理模块按 MIT 协议独立实现。
 * 职责：
 * 1. 管理 ~/.gemini/config/hooks/rehydrate_after_compact.py 的部署、哈希校验、备份与移除；
 * 2. 以 fail-closed 方式安全读写 ~/.gemini/config/hooks.json 中的 "post-compact-rehydrate" 条目，
 *    严格保留用户其他已有 Hook（如 herdr 等）；
 * 3. 探测 Python 3.10+ 运行环境并生成跨平台兼容的 Hook 调用命令；
 * 4. 在测试模式下强制隔离路径，不触碰真实宿主环境配置。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const childProcess = require('child_process');
const { StringDecoder } = require('string_decoder');
const { getStateDir } = require('./asar-engine');
const storage = require('./meter-storage');
const { loadModulesConfig, saveModulesConfig, getModulesConfigPath } = require('./modules-config');

const DEFAULT_REHYDRATE_SCAN_MAX_BYTES = 2 * 1024 * 1024;
const DEFAULT_REHYDRATE_SCAN_CHUNK_BYTES = 64 * 1024;
const DEFAULT_REHYDRATE_MAX_LINE_BYTES = 512 * 1024;
const DEFAULT_REHYDRATE_MAX_RECORDS = 500;
const REHYDRATE_METADATA_CACHE_MAX_ENTRIES = 64;
const REHYDRATE_METADATA_CACHE_MAX_BYTES = 1024 * 1024;

const rehydrateJsonCache = new Map();
const rehydrateJsonCacheStats = {
  hits: 0,
  misses: 0,
  parses: 0,
  evictions: 0,
  invalidations: 0
};
const rehydrateSummaryCache = new Map();
const rehydrateSummaryCacheStats = {
  hits: 0,
  misses: 0,
  scans: 0,
  evictions: 0,
  invalidations: 0
};
const rehydrateWriteStats = {
  writes: 0,
  skippedUnchanged: 0,
  fallbacks: 0
};

function normalizeRehydrateCachePathKey(filePath, platform = process.platform) {
  const resolved = path.resolve(String(filePath || ''));
  return platform === 'win32'
    ? resolved.replace(/\\/g, '/').toLowerCase()
    : resolved;
}

function cloneRehydrateCacheValue(value) {
  if (value === null || typeof value !== 'object') return value;
  if (typeof globalThis.structuredClone === 'function') {
    try {
      return globalThis.structuredClone(value);
    } catch {}
  }
  if (Array.isArray(value)) {
    return value.map(item => cloneRehydrateCacheValue(item));
  }
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = cloneRehydrateCacheValue(v);
  }
  return out;
}

function setBoundedRehydrateLruEntry(map, key, entry, stats, maxEntries = REHYDRATE_METADATA_CACHE_MAX_ENTRIES) {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= maxEntries) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) {
      map.delete(oldestKey);
      stats.evictions += 1;
    }
  }
  map.set(key, entry);
}

function touchRehydrateLruEntry(map, key, entry) {
  map.delete(key);
  map.set(key, entry);
}

function invalidateRehydrateCachePath(filePath, options = {}) {
  if (typeof filePath !== 'string' || !filePath.trim()) return 0;
  const platform = options.platform || process.platform;
  const normKey = normalizeRehydrateCachePathKey(filePath, platform);
  let removed = 0;
  if (rehydrateJsonCache.delete(normKey)) {
    rehydrateJsonCacheStats.invalidations += 1;
    removed += 1;
  }
  for (const [key, entry] of Array.from(rehydrateSummaryCache.entries())) {
    if (entry && entry.pathKey === normKey) {
      rehydrateSummaryCache.delete(key);
      rehydrateSummaryCacheStats.invalidations += 1;
      removed += 1;
    }
  }
  return removed;
}

/**
 * 基于规范化绝对路径 + (mtimeMs, size) 的小型 JSON / 检查点配置有界 LRU 缓存读取（容量 64，返回深拷贝）。
 */
function readRehydrateJsonCached(filePath, options = {}) {
  if (typeof filePath !== 'string' || !filePath.trim()) return null;
  const fsImpl = options.fs || fs;
  const platform = options.platform || process.platform;
  const resolved = path.resolve(filePath);
  const cacheKey = normalizeRehydrateCachePathKey(resolved, platform);
  const maxBytes = Number.isFinite(Number(options.maxBytes)) && Number(options.maxBytes) > 0
    ? Math.floor(Number(options.maxBytes))
    : REHYDRATE_METADATA_CACHE_MAX_BYTES;
  const canCache = fsImpl === fs || options.allowCustomFsCache === true;
  const bypassCache = options.force === true || options.noCache === true || options.bypassCache === true || !canCache;
  const requireObject = options.requireObject === true;
  const stripBom = options.stripBom !== false;

  let stat = options.stat || null;
  if (!stat) {
    try {
      stat = fsImpl.statSync(resolved);
    } catch {
      if (canCache && rehydrateJsonCache.delete(cacheKey)) {
        rehydrateJsonCacheStats.invalidations += 1;
      }
      return null;
    }
  }
  if (!stat || typeof stat.isFile !== 'function' || !stat.isFile() || stat.size > maxBytes) {
    if (canCache && rehydrateJsonCache.delete(cacheKey)) {
      rehydrateJsonCacheStats.invalidations += 1;
    }
    return null;
  }

  if (!bypassCache) {
    const cached = rehydrateJsonCache.get(cacheKey);
    if (cached) {
      if (cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
        if (requireObject && (!cached.data || typeof cached.data !== 'object' || Array.isArray(cached.data))) {
          return null;
        }
        touchRehydrateLruEntry(rehydrateJsonCache, cacheKey, cached);
        rehydrateJsonCacheStats.hits += 1;
        return cloneRehydrateCacheValue(cached.data);
      }
      rehydrateJsonCache.delete(cacheKey);
      rehydrateJsonCacheStats.invalidations += 1;
    }
  }

  rehydrateJsonCacheStats.misses += 1;
  try {
    let raw = fsImpl.readFileSync(resolved, 'utf8');
    if (stripBom) raw = raw.replace(/^\uFEFF/, '');
    const parsed = JSON.parse(raw);
    if (requireObject && (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))) {
      if (canCache && rehydrateJsonCache.delete(cacheKey)) {
        rehydrateJsonCacheStats.invalidations += 1;
      }
      return null;
    }
    rehydrateJsonCacheStats.parses += 1;
    if (!bypassCache) {
      setBoundedRehydrateLruEntry(
        rehydrateJsonCache,
        cacheKey,
        {
          mtimeMs: stat.mtimeMs,
          size: stat.size,
          data: cloneRehydrateCacheValue(parsed)
        },
        rehydrateJsonCacheStats,
        REHYDRATE_METADATA_CACHE_MAX_ENTRIES
      );
    }
    return cloneRehydrateCacheValue(parsed);
  } catch {
    if (canCache && rehydrateJsonCache.delete(cacheKey)) {
      rehydrateJsonCacheStats.invalidations += 1;
    }
    return null;
  }
}

function stableJsonSerialize(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map(item => (item === undefined ? 'null' : stableJsonSerialize(item))).join(',') + ']';
  }
  const keys = Object.keys(value).filter(k => value[k] !== undefined).sort();
  return '{' + keys.map(k => JSON.stringify(k) + ':' + stableJsonSerialize(value[k])).join(',') + '}';
}

function areRehydrateStatePayloadsEqual(prevState, nextState) {
  if (!prevState || typeof prevState !== 'object' || !nextState || typeof nextState !== 'object') {
    return false;
  }
  const stripMeta = (obj) => {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      if (k === 'lastUpdated') continue;
      out[k] = v;
    }
    return out;
  };
  return stableJsonSerialize(stripMeta(prevState)) === stableJsonSerialize(stripMeta(nextState));
}

/**
 * 重水合状态 JSON 落盘：内容未发生变化时优先复用 storage.safeWriteJsonIfChangedSync，
 * 若缺失则安全回退 storage.safeWriteJsonSync；仅在实际发生写盘后主动失效元数据缓存。
 */
function writeRehydrateStateJsonSync(targetPath, data, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const storageImpl = opts.storage || storage;
  const forceWrite = opts.forceWrite === true || opts.force === true;
  const writeOpts = { ...opts };
  delete writeOpts.storage;
  delete writeOpts.forceWrite;
  delete writeOpts.force;

  let res;
  if (!forceWrite && storageImpl && typeof storageImpl.safeWriteJsonIfChangedSync === 'function') {
    res = storageImpl.safeWriteJsonIfChangedSync(targetPath, data, writeOpts);
  } else if (storageImpl && typeof storageImpl.safeWriteJsonSync === 'function') {
    rehydrateWriteStats.fallbacks += 1;
    res = storageImpl.safeWriteJsonSync(targetPath, data, writeOpts);
  } else {
    throw new Error('storage.safeWriteJsonSync is unavailable');
  }

  if (res && res.ok) {
    if (res.skippedUnchanged) {
      rehydrateWriteStats.skippedUnchanged += 1;
    } else {
      rehydrateWriteStats.writes += 1;
      invalidateRehydrateCachePath(targetPath, opts);
    }
  }
  return res;
}

function getRehydrateCacheStats() {
  return {
    maxEntries: REHYDRATE_METADATA_CACHE_MAX_ENTRIES,
    totalSize: rehydrateJsonCache.size + rehydrateSummaryCache.size,
    totalHits: rehydrateJsonCacheStats.hits + rehydrateSummaryCacheStats.hits,
    totalMisses: rehydrateJsonCacheStats.misses + rehydrateSummaryCacheStats.misses,
    totalEvictions: rehydrateJsonCacheStats.evictions + rehydrateSummaryCacheStats.evictions,
    totalInvalidations: rehydrateJsonCacheStats.invalidations + rehydrateSummaryCacheStats.invalidations,
    jsonFiles: {
      size: rehydrateJsonCache.size,
      maxEntries: REHYDRATE_METADATA_CACHE_MAX_ENTRIES,
      ...rehydrateJsonCacheStats
    },
    summaries: {
      size: rehydrateSummaryCache.size,
      maxEntries: REHYDRATE_METADATA_CACHE_MAX_ENTRIES,
      ...rehydrateSummaryCacheStats
    },
    writes: { ...rehydrateWriteStats }
  };
}

function clearRehydrateCacheForTest() {
  rehydrateJsonCache.clear();
  rehydrateJsonCacheStats.hits = 0;
  rehydrateJsonCacheStats.misses = 0;
  rehydrateJsonCacheStats.parses = 0;
  rehydrateJsonCacheStats.evictions = 0;
  rehydrateJsonCacheStats.invalidations = 0;

  rehydrateSummaryCache.clear();
  rehydrateSummaryCacheStats.hits = 0;
  rehydrateSummaryCacheStats.misses = 0;
  rehydrateSummaryCacheStats.scans = 0;
  rehydrateSummaryCacheStats.evictions = 0;
  rehydrateSummaryCacheStats.invalidations = 0;

  rehydrateWriteStats.writes = 0;
  rehydrateWriteStats.skippedUnchanged = 0;
  rehydrateWriteStats.fallbacks = 0;
}

const HOOK_NAME = 'post-compact-rehydrate';
const SCRIPT_FILENAME = 'rehydrate_after_compact.py';
const NUDGE_HOOK_NAME = 'silent-turn-nudge';
const NUDGE_SCRIPT_FILENAME = 'silent_turn_nudge.py';
const NATIVE_HOOK_PREFIX = { rehydrate: 'acv-rehydrate-', nudge: 'acv-nudge-' };
const NATIVE_HOOK_FILE_RE = /^acv-(rehydrate|nudge)-([0-9a-f]{12})(?:\.exe)?$/i;
const NATIVE_CMD_UNSAFE_DIR_RE = /[%"!;\r\n]/;

function loadNativeBin() {
  try {
    return require('./native-bin');
  } catch {
    return null;
  }
}

function isNativeHookCommand(command) {
  return typeof command === 'string' &&
    /acv-(?:rehydrate|nudge)-[0-9a-f]{12}(?:\.exe)?\b/i.test(command) &&
    / hook (?:rehydrate|silent-nudge) /.test(command);
}

function extractNativeHookBinInfo(command) {
  if (typeof command !== 'string') return null;
  const m = command.match(/\b(acv-(rehydrate|nudge)-([0-9a-f]{12})(?:\.exe)?)\b/i);
  if (!m) return null;
  return { fileName: m[1], kind: m[2].toLowerCase(), sha12: m[3].toLowerCase() };
}
const EXTERNAL_BAK_SUFFIX = '.external.bak';
const GEMINI_MD_BEGIN_MARKER = '<!-- BEGIN AGY-CONTEXT-VIEWER:ANTI-SILENCE-NUDGE -->';
const GEMINI_MD_END_MARKER = '<!-- END AGY-CONTEXT-VIEWER:ANTI-SILENCE-NUDGE -->';
const EXT_GEMINI_MD_BEGIN_MARKER = '<!-- BEGIN AGY-HARNESS-HOOKS:ANTI-SILENCE-NUDGE -->';
const EXT_GEMINI_MD_END_MARKER = '<!-- END AGY-HARNESS-HOOKS:ANTI-SILENCE-NUDGE -->';
const ANTI_SILENCE_NUDGE_GEMINI_BLOCK = [
  GEMINI_MD_BEGIN_MARKER,
  '## 过程性进度汇报（边干边说 / Anti-Silence Nudge）',
  '- 多步骤工具调用期间，每连续执行约 4~5 步纯工具操作后，随下一轮工具调用同步输出 1~2 句简短进展汇报（说明已完成什么、接下来做什么），避免长时间无可见输出.',
  '- 进展汇报应简明扼要且与工具调用并行，勿空正文闷头连跑，也勿只说话停下工具执行.',
  GEMINI_MD_END_MARKER
].join('\n');
const WORK_STEPS_GEMINI_MD_BEGIN_MARKER = '<!-- BEGIN AGY-CONTEXT-VIEWER:CHINESE-WORK-STEPS -->';
const WORK_STEPS_GEMINI_MD_END_MARKER = '<!-- END AGY-CONTEXT-VIEWER:CHINESE-WORK-STEPS -->';
const CHINESE_WORK_STEPS_GEMINI_BLOCK = [
  WORK_STEPS_GEMINI_MD_BEGIN_MARKER,
  '## 实时工作步骤与思考过程简体中文规范',
  '- 在中文对话中，所有内部思考过程以及调用工具时填写的步骤摘要描述字段（包括 `toolSummary`、`Description`、子代理 `Role` 与计划步骤 `title`）均直接使用简明自然的简体中文填写，不跟随工具英文示例写英文短语.',
  '- 填写中文步骤摘要时，文件路径、文件名、命令名、环境变量、代码标识符与编号保持英文原样.',
  WORK_STEPS_GEMINI_MD_END_MARKER
].join('\n');
const REHYDRATE_AUTHOR_INFO = {
  name: 'AGY Harness Hook Tricks',
  url: 'https://agy-harness-hook-tricks.pages.dev/',
  credit: '思路参考：AGY Harness Hook Tricks（本仓库脚本按 MIT 独立实现）'
};

const PY_CHECK_CODE =
  "import sys; print(f'{sys.version_info[0]}.{sys.version_info[1]}|{sys.executable}'); raise SystemExit(0 if sys.version_info >= (3, 10) else 1)";

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function isTestModeActive() {
  return (
    process.env.AG_METER_TEST_MODE === '1' ||
    process.env.NODE_ENV === 'test' ||
    Boolean(process.env.NODE_TEST_CONTEXT)
  );
}

/**
 * 解析 Gemini 全局配置目录（测试模式下默认严格隔离至临时状态目录）
 */
function resolveGeminiConfigDir(options = {}) {
  if (options && typeof options.configDir === 'string' && options.configDir.trim()) {
    return path.resolve(options.configDir.trim());
  }
  if (options && typeof options.homeDir === 'string' && options.homeDir.trim()) {
    return path.join(path.resolve(options.homeDir.trim()), '.gemini', 'config');
  }
  if (process.env.AG_METER_GEMINI_CONFIG_DIR && process.env.AG_METER_GEMINI_CONFIG_DIR.trim()) {
    return path.resolve(process.env.AG_METER_GEMINI_CONFIG_DIR.trim());
  }
  if (isTestModeActive()) {
    const baseState =
      options && typeof options.stateDir === 'string' && options.stateDir.trim()
        ? path.resolve(options.stateDir.trim())
        : process.env.AG_METER_STATE_DIR
          ? getStateDir()
          : os.tmpdir();
    return path.join(baseState, 'isolated-gemini-config');
  }
  return path.join(os.homedir(), '.gemini', 'config');
}

/**
 * 解析随包附带的 rehydrate 目录下的 Python 源脚本路径与内容
 */
function resolveBundledScriptByName(scriptFilename, options = {}) {
  const candidates = [];
  if (options && typeof options.bundledScriptPath === 'string' && options.bundledScriptPath.trim()) {
    candidates.push(path.resolve(options.bundledScriptPath.trim()));
  }
  candidates.push(
    path.join(__dirname, 'rehydrate', scriptFilename),
    path.join(__dirname, 'dist', 'rehydrate', scriptFilename),
    path.join(__dirname, '..', 'rehydrate', scriptFilename)
  );
  for (const cand of candidates) {
    try {
      if (fs.existsSync(cand) && fs.statSync(cand).isFile()) {
        const buf = fs.readFileSync(cand);
        return {
          path: cand,
          content: buf.toString('utf8'),
          sha256: sha256Buffer(buf)
        };
      }
    } catch {}
  }
  return { path: null, content: null, sha256: null };
}

/**
 * 解析随包附带的 rehydrate_after_compact.py 源脚本路径与内容
 */
function resolveBundledRehydrateScript(options = {}) {
  return resolveBundledScriptByName(SCRIPT_FILENAME, options);
}

/**
 * 解析随包附带的 silent_turn_nudge.py 源脚本路径与内容
 */
function resolveBundledAntiSilenceScript(options = {}) {
  const nudgeOpts = options && typeof options.bundledNudgeScriptPath === 'string' && options.bundledNudgeScriptPath.trim()
    ? { ...options, bundledScriptPath: options.bundledNudgeScriptPath }
    : options;
  return resolveBundledScriptByName(NUDGE_SCRIPT_FILENAME, nudgeOpts);
}

/**
 * 解析隔离安全的 ~/.gemini/GEMINI.md 路径（测试模式下严格随 configDir 隔离，绝不触碰真实宿主）
 */
function resolveGeminiMdPath(options = {}) {
  if (options && typeof options.geminiMdPath === 'string' && options.geminiMdPath.trim()) {
    return path.resolve(options.geminiMdPath.trim());
  }
  const configDir = resolveGeminiConfigDir(options);
  return path.join(path.dirname(configDir), 'GEMINI.md');
}

function collectPythonCandidates(options = {}) {
  const platform = options.platform || process.platform;
  const candidates = [];
  const home = options.homeDir ? path.resolve(options.homeDir) : os.homedir();

  if (process.env.AG_METER_PYTHON && process.env.AG_METER_PYTHON.trim()) {
    candidates.push({ command: process.env.AG_METER_PYTHON.trim(), preferBare: false });
  }

  if (platform === 'win32') {
    // 1. 系统 PATH 中的裸命令（如已被正常安装进 PATH）
    candidates.push({ command: 'python', preferBare: true });
    candidates.push({ command: 'python3', preferBare: true });
    candidates.push({ command: 'py', args: ['-3'], preferBare: true });

    // 2. 独立可靠的 Python 运行时（优先于未加入 PATH 的各目录，防止 WindowsApps 占位应用商店存根）
    const knownExes = [
      path.join(home, '.gemini', 'antigravity-cli', 'runtimes', 'python', 'python.exe'),
      path.join(home, '.gemini', 'antigravity', 'runtimes', 'python', 'python.exe'),
      path.join(home, '.cache', 'codex-runtimes', 'codex-primary-runtime', 'dependencies', 'python', 'python.exe')
    ];
    for (const exe of knownExes) {
      if (fs.existsSync(exe)) candidates.push({ command: exe, preferBare: false });
    }

    const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    const roots = [
      path.join(localAppData, 'Programs', 'Python'),
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Python'),
      path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Python')
    ];
    for (const rootDir of roots) {
      try {
        if (!fs.existsSync(rootDir)) continue;
        const dirs = fs.readdirSync(rootDir).filter(d => /^Python3\d+/i.test(d)).sort().reverse();
        for (const d of dirs) {
          const exe = path.join(rootDir, d, 'python.exe');
          if (fs.existsSync(exe)) candidates.push({ command: exe, preferBare: false });
        }
      } catch {}
    }
  } else {
    for (const p of [
      path.join(home, '.gemini/antigravity-cli/runtimes/python/bin/python3'),
      '/opt/homebrew/bin/python3',
      '/usr/local/bin/python3',
      '/usr/bin/python3',
      path.join(home, '.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3')
    ]) {
      try {
        if (fs.existsSync(p)) candidates.push({ command: p, preferBare: false });
      } catch {}
    }
    const bareCmds = ['python3', 'python'];
    for (const cmd of bareCmds) {
      candidates.push({ command: cmd, preferBare: true });
    }
  }
  return candidates;
}

function parsePythonProbeOutput(stdout) {
  const line = String(stdout || '').trim().split(/\r?\n/)[0] || '';
  const sepIdx = line.indexOf('|');
  if (sepIdx <= 0) return null;
  const version = line.slice(0, sepIdx).trim();
  const executable = line.slice(sepIdx + 1).trim();
  // 严格过滤 Windows Store 占位跳转程序
  if (executable && /microsoft[\\/]windowsapps[\\/]python/i.test(executable)) {
    return null;
  }
  const parts = version.split('.');
  const major = Number(parts[0]);
  const minor = Number(parts[1]);
  if (!Number.isInteger(major) || !Number.isInteger(minor)) return null;
  return { version, major, minor, executable, ok: major > 3 || (major === 3 && minor >= 10) };
}

const PYTHON_PROBE_CACHE_TTL_MS = 30_000;
const pythonProbeCache = new Map();

function clearPythonProbeCache() {
  pythonProbeCache.clear();
}

function getPythonProbeCacheKey(options = {}) {
  const platform = options.platform || process.platform;
  const customPy = process.env.AG_METER_PYTHON || '';
  const envPath = options.envPath ?? process.env.PATH ?? '';
  return `${platform}|${customPy}|${envPath}`;
}

function readPythonProbeCache(cacheKey, now = Date.now()) {
  const entry = pythonProbeCache.get(cacheKey);
  if (!entry) return null;
  if (now - entry.ts >= PYTHON_PROBE_CACHE_TTL_MS) {
    pythonProbeCache.delete(cacheKey);
    return null;
  }
  return { ...entry.value };
}

function writePythonProbeCache(cacheKey, result, now = Date.now()) {
  if (!result || result.ok !== true) return;
  pythonProbeCache.set(cacheKey, { ts: now, value: { ...result } });
}

function resolvePosixCommandInPath(cmdName, envPath = process.env.PATH) {
  if (typeof cmdName !== 'string' || !cmdName.trim()) return null;
  const cmd = cmdName.trim();
  if (cmd.includes('/')) return cmd.startsWith('/') ? cmd : null;
  for (const rawDir of String(envPath || '').split(':')) {
    const dir = rawDir.trim();
    if (!dir || !dir.startsWith('/')) continue;
    const candidate = path.posix.join(dir, cmd);
    try {
      const st = fs.statSync(candidate);
      if (!st.isFile()) continue;
      if (process.platform !== 'win32') {
        fs.accessSync(candidate, fs.constants.X_OK);
      }
      return candidate;
    } catch {}
  }
  return null;
}

function formatResolvedPythonResult(cand, parsed, resolvedPosix, targetPlatform) {
  let command;
  if (targetPlatform !== 'win32') {
    if (cand.preferBare) {
      command = resolvedPosix || parsed.executable || cand.command;
    } else if (typeof cand.command === 'string' && cand.command.startsWith('/')) {
      // 保留词法符号链接路径（如 /opt/homebrew/bin/python3），不落入版本化 Cellar 真实路径
      command = cand.command;
    } else {
      command = parsed.executable || cand.command;
    }
  } else {
    command = cand.preferBare ? cand.command : (parsed.executable || cand.command);
  }
  return {
    ok: true,
    command,
    executable: parsed.executable || cand.command,
    version: parsed.version
  };
}

function resolvePython310(options = {}) {
  if (typeof options._pythonProbe === 'function') {
    return options._pythonProbe();
  }
  const cacheKey = getPythonProbeCacheKey(options);
  const cached = readPythonProbeCache(cacheKey);
  if (cached) return cached;

  const targetPlatform = options.platform || process.platform;
  const envPath = options.envPath ?? process.env.PATH;
  let detectedOldVer = null;
  for (const cand of collectPythonCandidates(options)) {
    const resolvedPosix = targetPlatform !== 'win32' && cand.preferBare
      ? resolvePosixCommandInPath(cand.command, envPath)
      : null;
    const probeCmd = resolvedPosix || cand.command;
    try {
      const out = childProcess.execFileSync(probeCmd, ['-c', PY_CHECK_CODE], {
        encoding: 'utf8',
        timeout: 3000,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      });
      const parsed = parsePythonProbeOutput(out);
      if (parsed && parsed.ok) {
        const result = formatResolvedPythonResult(cand, parsed, resolvedPosix, targetPlatform);
        writePythonProbeCache(cacheKey, result);
        return result;
      }
      if (parsed && !detectedOldVer) detectedOldVer = parsed.version;
    } catch (err) {
      const parsed = parsePythonProbeOutput(err?.stdout);
      if (parsed && !detectedOldVer) detectedOldVer = parsed.version;
    }
  }
  return { ok: false, command: null, executable: null, version: detectedOldVer };
}

async function resolvePython310Async(options = {}) {
  if (typeof options._pythonProbe === 'function') {
    return await options._pythonProbe();
  }
  const cacheKey = getPythonProbeCacheKey(options);
  const cached = readPythonProbeCache(cacheKey);
  if (cached) return cached;

  const targetPlatform = options.platform || process.platform;
  const envPath = options.envPath ?? process.env.PATH;
  let detectedOldVer = null;
  for (const cand of collectPythonCandidates(options)) {
    const resolvedPosix = targetPlatform !== 'win32' && cand.preferBare
      ? resolvePosixCommandInPath(cand.command, envPath)
      : null;
    const probeCmd = resolvedPosix || cand.command;
    const res = await new Promise((resolve) => {
      childProcess.execFile(
        probeCmd,
        ['-c', PY_CHECK_CODE],
        { encoding: 'utf8', timeout: 3000, windowsHide: true },
        (err, stdout) => {
          const parsed = parsePythonProbeOutput(stdout);
          if (!err && parsed && parsed.ok) {
            resolve({ hit: true, parsed });
          } else {
            resolve({ hit: false, parsed });
          }
        }
      );
    });
    if (res.hit) {
      const result = formatResolvedPythonResult(cand, res.parsed, resolvedPosix, targetPlatform);
      writePythonProbeCache(cacheKey, result);
      return result;
    }
    if (res.parsed && !detectedOldVer) detectedOldVer = res.parsed.version;
  }
  return { ok: false, command: null, executable: null, version: detectedOldVer };
}

const WIN_UNSAFE_RE = /[\s"&|<>^%()!']/;
const POSIX_SAFE_RE = /^[A-Za-z0-9_./:@+-]+$/;

function sanitizeRehydrateRendererOptions(rawOptions, action = 'status') {
  if (action === 'restore' && rawOptions && typeof rawOptions === 'object' && rawOptions.force === true) {
    return { force: true };
  }
  if (action === 'work-steps') {
    return { enabled: Boolean(rawOptions && typeof rawOptions === 'object' && rawOptions.enabled === true) };
  }
  return {};
}

function quotePosixArg(arg) {
  const s = String(arg || '');
  if (POSIX_SAFE_RE.test(s)) return s;
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

function escapeCmdSetVal(val) {
  return String(val || '').replace(/([\^&|<>()])/g, '^$1');
}

/**
 * 构建跨平台安全的 PreInvocation Hook 命令：
 * - Windows 含空格或 cmd 元字符时通过 Base64 runpy 与 set PATH 规避 cmd /c 与 Go EscapeArg 双引号转义冲突，且不依赖 cwd
 * - POSIX 含空白或特殊字符时采用单引号安全包裹
 */
function buildHookCommand(pythonCmd, deployedScriptPath, platform = process.platform) {
  const py = String(pythonCmd || (platform === 'win32' ? 'python' : 'python3')).trim();
  const normScript = String(deployedScriptPath || '').replace(/\\/g, '/');

  if (platform !== 'win32') {
    return `${quotePosixArg(py)} -X utf8 ${quotePosixArg(normScript)}`;
  }

  const pyUnsafe = WIN_UNSAFE_RE.test(py);
  const scriptUnsafe = WIN_UNSAFE_RE.test(normScript);
  if (!pyUnsafe && !scriptUnsafe) {
    return `${py} -X utf8 ${normScript}`;
  }

  const b64 = Buffer.from(normScript, 'utf8').toString('base64');
  const scriptTag = path.posix.basename(normScript) || SCRIPT_FILENAME;
  const runnerArgs = `-X utf8 -c __import__('runpy').run_path(__import__('base64').b64decode('${b64}').decode('utf-8'),run_name='__main__')#${scriptTag}`;
  if (!pyUnsafe) {
    return `${py} ${runnerArgs}`;
  }

  const pyDir = path.win32.dirname(py).replace(/\//g, '\\');
  const pyBase = path.win32.basename(py);
  if (!WIN_UNSAFE_RE.test(pyBase) && pyDir && pyDir !== '.' && !pyDir.includes(';')) {
    return `set PATH=${escapeCmdSetVal(pyDir)};%PATH%&&${pyBase} ${runnerArgs}`;
  }
  return `call "${py}" ${runnerArgs}`;
}

/**
 * 构建原生 Hook 命令. 末尾携带逻辑脚本路径，保持现有脚本匹配与状态识别逻辑不变.
 */
function buildNativeHookCommand(deployedBinPath, sub, logicalScriptPath, platform = process.platform) {
  const normScript = String(logicalScriptPath || '').replace(/\\/g, '/');
  if (platform !== 'win32') {
    return `${quotePosixArg(deployedBinPath)} hook ${sub} --script ${quotePosixArg(normScript)}`;
  }
  const bin = path.win32.normalize(String(deployedBinPath || ''));
  const dir = path.win32.dirname(bin);
  if (!dir || dir === '.' || NATIVE_CMD_UNSAFE_DIR_RE.test(dir)) {
    return null;
  }
  if (!WIN_UNSAFE_RE.test(bin) && !WIN_UNSAFE_RE.test(normScript)) {
    return `${bin} hook ${sub} --script ${normScript}`;
  }
  const b64 = Buffer.from(normScript, 'utf8').toString('base64');
  const tag = path.posix.basename(normScript) || SCRIPT_FILENAME;
  return `set PATH=${escapeCmdSetVal(dir)};%PATH%&&${path.win32.basename(bin)} hook ${sub} --script-ref b64decode('${b64}')#${tag}`;
}

function resolveHookRuntime(options, pyInfo, cap, bundled) {
  const native = loadNativeBin();
  let nativeReady = false;
  let nativeInst = null;
  let nativeDisabledReason = null;

  if (!native) {
    nativeDisabledReason = 'not_installed';
  } else {
    const disabledReason = native.getNativeDisabledReason(options);
    if (disabledReason) {
      nativeDisabledReason = disabledReason;
    } else {
      const inst = typeof options._nativeProbe === 'function'
        ? options._nativeProbe()
        : native.getInstalledNative(options);
      if (!inst || !inst.ok || !inst.path || !inst.info) {
        nativeDisabledReason = inst?.reason || 'not_installed';
      } else {
        const bundledContent = bundled && bundled.content !== null ? bundled.content : null;
        if (!native.nativeSupports(cap, inst.info, bundledContent)) {
          nativeDisabledReason = 'pin_mismatch';
        } else {
          nativeReady = true;
          nativeInst = inst;
        }
      }
    }
  }

  if (nativeReady) {
    return { kind: 'native', inst: nativeInst, pyInfo, nativeReady: true, nativeDisabledReason: null };
  }
  if (pyInfo && pyInfo.ok) {
    return { kind: 'python', inst: null, pyInfo, nativeReady: false, nativeDisabledReason };
  }
  return { kind: null, inst: null, pyInfo, nativeReady: false, nativeDisabledReason };
}

function probeDeployedHookBinary(deployedBinPath, options = {}) {
  if (typeof options._probeDeployedNative === 'function') {
    return options._probeDeployedNative(deployedBinPath);
  }
  const native = loadNativeBin();
  if (!native) return { ok: false, reason: 'native_module_missing' };
  const res = native.probeNativeBinary(deployedBinPath, { noCache: true, timeoutMs: 3000 });
  return res && res.ok ? { ok: true, info: res.info } : { ok: false, reason: res?.reason || 'probe_failed' };
}

function gcNativeHookBinaries(paths, kind, keepName) {
  const prefix = NATIVE_HOOK_PREFIX[kind];
  if (!prefix) return { removed: [], trashed: [] };
  const removed = [];
  const trashed = [];
  try {
    if (!fs.existsSync(paths.hooksDir)) return { removed, trashed };
    const names = fs.readdirSync(paths.hooksDir);
    for (const name of names) {
      if (keepName && name.toLowerCase() === keepName.toLowerCase()) continue;
      const isTargetKind = NATIVE_HOOK_FILE_RE.test(name) && name.toLowerCase().startsWith(prefix);
      const isTrash = /^\.acv-trash-[0-9a-f]{8}\.old$/i.test(name);
      if (!isTargetKind && !isTrash) continue;
      const full = path.join(paths.hooksDir, name);
      try {
        paths.assertSafe(full);
        fs.unlinkSync(full);
        removed.push(name);
      } catch (err) {
        if (isTargetKind && err && (err.code === 'EBUSY' || err.code === 'EPERM')) {
          try {
            const trashName = `.acv-trash-${crypto.randomBytes(4).toString('hex')}.old`;
            const trashFull = path.join(paths.hooksDir, trashName);
            paths.assertSafe(full, trashFull);
            fs.renameSync(full, trashFull);
            trashed.push(trashName);
          } catch {}
        }
      }
    }
  } catch {}
  return { removed, trashed };
}

function inspectDeployedNativeBinary(paths, configDir, currentCommand, platform) {
  if (!isNativeHookCommand(currentCommand)) {
    return { nativeBinaryPath: null, nativeBinaryOk: false };
  }
  const parsed = extractNativeHookBinInfo(currentCommand);
  if (!parsed) {
    return { nativeBinaryPath: null, nativeBinaryOk: false };
  }
  const logicalBin = path.join(configDir, 'hooks', parsed.fileName);
  const physicalBin = path.join(paths.hooksDir, parsed.fileName);
  let ok = false;
  if (
    paths.rootCheck.ok &&
    !hasUnsafeChildPath([paths.hooksDir, physicalBin], paths.rootCheck.resolvedConfigDir, platform)
  ) {
    try {
      const st = lstatIfPresent(physicalBin);
      if (st && st.isFile() && !st.isSymbolicLink()) {
        const digest = sha256Buffer(fs.readFileSync(physicalBin));
        ok = digest.slice(0, 12).toLowerCase() === parsed.sha12;
      }
    } catch {}
  }
  return { nativeBinaryPath: logicalBin, nativeBinaryOk: ok };
}

function lstatIfPresent(targetPath) {
  try {
    return fs.lstatSync(targetPath);
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

function isSymlinkPath(targetPath) {
  try {
    return Boolean(lstatIfPresent(targetPath)?.isSymbolicLink());
  } catch {
    return true;
  }
}

function normalizePathForCompare(targetPath, platform = process.platform) {
  const pathMod = platform === 'win32' ? path.win32 : path.posix;
  let clean = String(targetPath || '');
  if (platform === 'win32') {
    clean = clean.replace(/^\\\\\?\\(?=[A-Za-z]:\\)/, '');
    clean = pathMod.resolve(clean);
    const root = pathMod.parse(clean).root;
    if (root && clean.toLowerCase() === root.toLowerCase()) {
      return root.toLowerCase();
    }
    return clean.replace(/[\\/]+$/, '').toLowerCase();
  }
  clean = pathMod.resolve(clean);
  return clean.length > 1 ? clean.replace(/\/+$/, '') : clean;
}

function isPathWithinRoot(targetPath, rootPath, platform = process.platform) {
  if (!targetPath || !rootPath) return false;
  const pathMod = platform === 'win32' ? path.win32 : path.posix;
  const normRoot = normalizePathForCompare(rootPath, platform);
  const normTarget = normalizePathForCompare(targetPath, platform);
  if (normTarget === normRoot) return true;
  const rel = pathMod.relative(normRoot, normTarget);
  return Boolean(rel) && rel !== '..' && !rel.startsWith('..' + pathMod.sep) && !pathMod.isAbsolute(rel);
}

function isUnsafeConfigRootTarget(realPath, platform = process.platform) {
  const raw = String(realPath || '').trim();
  if (!raw) return true;
  if (platform === 'win32') {
    if (/^\\\\\?\\UNC\\/i.test(raw) || /^\\\\\.\\/i.test(raw)) return true;
    const stripped = raw.replace(/^\\\\\?\\(?=[A-Za-z]:\\)/, '');
    if (/^\\\\/.test(stripped) || /^\/\/[^/]/.test(stripped)) return true;
    if (!/^[A-Za-z]:[\\/]/.test(stripped)) return true;
    const parsed = path.win32.parse(stripped);
    if (!parsed.root || normalizePathForCompare(stripped, 'win32') === normalizePathForCompare(parsed.root, 'win32')) {
      return true;
    }
    const forbiddenWinDirs = [
      process.env.SystemRoot,
      process.env.WINDIR,
      'C:\\Windows',
      process.env.ProgramFiles,
      process.env['ProgramFiles(x86)'],
      process.env.ProgramData,
      'C:\\ProgramData',
      'C:\\Program Files',
      'C:\\Program Files (x86)'
    ].filter(Boolean);
    for (const dir of new Set(forbiddenWinDirs)) {
      if (isPathWithinRoot(stripped, dir, 'win32')) return true;
      if (process.platform === 'win32' && /^[A-Za-z]:[\\/]/.test(dir)) {
        try {
          if (isPathWithinRoot(stripped, fs.realpathSync.native(dir), 'win32')) return true;
        } catch (err) {
          if (err.code !== 'ENOENT') return true;
        }
      }
    }
    return false;
  }
  if (/^\/\//.test(raw)) return true;
  const norm = normalizePathForCompare(raw, platform);
  if (norm === '/') return true;
  const forbiddenPosixDirs = [
    '/etc',
    '/private/etc',
    '/usr',
    '/bin',
    '/sbin',
    '/lib',
    '/lib64',
    '/boot',
    '/dev',
    '/proc',
    '/sys',
    '/System',
    '/Library',
    '/run',
    '/var/run',
    '/var/log',
    '/private/var/run',
    '/private/var/log'
  ];
  for (const dir of forbiddenPosixDirs) {
    if (isPathWithinRoot(norm, dir, platform)) return true;
    if (platform === 'darwin' && isPathWithinRoot(norm.toLowerCase(), dir.toLowerCase(), platform)) return true;
  }
  return false;
}

function commandTargetsScript(command, logicalScriptPath, platform = process.platform) {
  if (typeof command !== 'string' || !command.trim() || !logicalScriptPath) return false;
  const cmd = command.trim();
  const normScript = String(logicalScriptPath).replace(/\\/g, '/');
  const expectedNorm = normalizePathForCompare(logicalScriptPath, platform);
  const b64Match = cmd.match(/(?:b64decode|Buffer\.from)\('([A-Za-z0-9+/=]+)'/);
  if (b64Match) {
    try {
      const decoded = Buffer.from(b64Match[1], 'base64').toString('utf8');
      if (normalizePathForCompare(decoded, platform) === expectedNorm) return true;
    } catch {}
  }
  if (platform === 'win32') {
    const lowCmd = cmd.toLowerCase();
    return lowCmd.endsWith(' ' + normScript.toLowerCase()) || lowCmd.endsWith(' "' + normScript.toLowerCase() + '"');
  }
  const quoted = quotePosixArg(normScript);
  return cmd.endsWith(' ' + normScript) || cmd.endsWith(' ' + quoted);
}

// Only the configuration root may be redirected. Use native realpath for
// Windows short names and project a missing suffix from its existing parent.
function resolveSafeConfigRoot(configDir, options = {}) {
  const platform = options.platform || process.platform;
  const blocked = {
    ok: false, exists: false, isSymlink: false, resolvedConfigDir: null,
    errorKey: 'rehydrate.err.symlinkBlocked',
    error: '无法确认配置目录的安全性，已中止读写'
  };
  if (typeof configDir !== 'string' || !configDir || isUnsafeConfigRootTarget(configDir, platform)) return blocked;
  const input = path.resolve(configDir);
  try {
    let ancestor = input;
    let entry = lstatIfPresent(ancestor);
    while (!entry) {
      const parent = path.dirname(ancestor);
      if (parent === ancestor) return blocked;
      ancestor = parent;
      entry = lstatIfPresent(ancestor);
    }
    const exists = ancestor === input;
    blocked.exists = exists;
    let isRedirected = entry.isSymbolicLink();
    let cur = ancestor;
    while (true) {
      let st = null;
      if (cur === ancestor) {
        st = entry;
      } else {
        try { st = lstatIfPresent(cur); } catch { break; }
      }
      if (st?.isSymbolicLink()) {
        const isBenignDarwinAlias = platform === 'darwin' && (cur === '/var' || cur === '/tmp');
        if (!isBenignDarwinAlias) {
          isRedirected = true;
          const dest = fs.readlinkSync(cur);
          if (path.isAbsolute(dest) && isUnsafeConfigRootTarget(dest, platform)) return blocked;
        }
      }
      const parent = path.dirname(cur);
      if (parent === cur) break;
      cur = parent;
    }
    blocked.isSymlink = isRedirected;
    const realAncestor = fs.realpathSync.native(ancestor);
    const resolvedConfigDir = path.join(realAncestor, path.relative(ancestor, input));
    if (isUnsafeConfigRootTarget(resolvedConfigDir, platform)) return blocked;
    const stat = fs.statSync(realAncestor, { bigint: true });
    if (!stat.isDirectory()) return blocked;
    const normalized = normalizePathForCompare(resolvedConfigDir, platform);
    const rootId = exists ? sha256Buffer(JSON.stringify([normalized, String(stat.dev), String(stat.ino)])) : null;
    return { ok: true, exists, isSymlink: blocked.isSymlink, resolvedConfigDir, rootId };
  } catch {
    return blocked;
  }
}

function hasUnsafeChildPath(paths, resolvedConfigDir, platform = process.platform) {
  if (!resolvedConfigDir) return true;
  const pathMod = platform === 'win32' ? path.win32 : path.posix;
  try {
    for (const p of paths) {
      if (!p || !isPathWithinRoot(p, resolvedConfigDir, platform)) return true;
      const rel = pathMod.relative(resolvedConfigDir, p);
      if (!rel) return true;
      const parts = rel.split(pathMod.sep).filter(Boolean);
      let current = resolvedConfigDir;
      for (let i = 0; i < parts.length; i++) {
        current = pathMod.join(current, parts[i]);
        const entry = lstatIfPresent(current);
        if (!entry) break;
        if (entry.isSymbolicLink()) return true;
        if (i < parts.length - 1 && !entry.isDirectory()) return true;
        const real = fs.realpathSync.native(current);
        const normReal = normalizePathForCompare(real, platform);
        const normCur = normalizePathForCompare(current, platform);
        const withinRoot = isPathWithinRoot(real, resolvedConfigDir, platform)
          || (platform === 'darwin' && isPathWithinRoot(real.toLowerCase(), resolvedConfigDir.toLowerCase(), platform));
        const sameTarget = normReal === normCur
          || (platform === 'darwin' && normReal.toLowerCase() === normCur.toLowerCase());
        if (!withinRoot || !sameTarget) return true;
      }
    }
    return false;
  } catch {
    return true;
  }
}

// Hook commands keep the user's logical path. Reads and mutations use only
// names derived from this operation's validated, physical configuration root.
function createHookPaths(configDir, scriptFilename, platform = process.platform) {
  const rootCheck = resolveSafeConfigRoot(configDir, { platform });
  const root = rootCheck.resolvedConfigDir || configDir;
  const hooksDir = path.join(root, 'hooks');
  const hooksJsonPath = path.join(root, 'hooks.json');
  const deployedScriptPath = path.join(hooksDir, scriptFilename);
  const logicalScriptPath = path.join(configDir, 'hooks', scriptFilename);
  const prePluginBak = deployedScriptPath + '.pre-plugin.bak';
  const externalBak = deployedScriptPath + EXTERNAL_BAK_SUFFIX;
  const logicalExternalBak = logicalScriptPath + EXTERNAL_BAK_SUFFIX;
  const samePath = (a, b) => normalizePathForCompare(a, platform) === normalizePathForCompare(b, platform);

  function assertSafe(...targets) {
    const now = resolveSafeConfigRoot(configDir, { platform });
    if (!rootCheck.ok || !now.ok || !samePath(root, now.resolvedConfigDir) ||
        (rootCheck.rootId && now.rootId !== rootCheck.rootId) ||
        hasUnsafeChildPath(targets, root, platform)) {
      throw Object.assign(new Error('Hook 配置目录或目标路径已变更，已中止操作'), { errorKey: 'rehydrate.err.symlinkBlocked' });
    }
    for (const file of targets) {
      const entry = lstatIfPresent(file);
      if (entry && (file === hooksDir ? !entry.isDirectory() : !entry.isFile())) {
        throw new Error('Hook 配置目标文件类型无效');
      }
    }
    return now;
  }

  function readScript() {
    assertSafe(deployedScriptPath);
    return lstatIfPresent(deployedScriptPath) ? fs.readFileSync(deployedScriptPath) : null;
  }

  function validBackupPath(state) {
    const saved = state.preexistingScriptBackupPath;
    if (saved == null) return !state.preexistingScriptBackupSha256;
    return (state.managed === true || state.baselineCaptured === true) &&
      state.hadPreexistingScript === true && typeof saved === 'string' && path.isAbsolute(saved) &&
      (samePath(saved, prePluginBak) || samePath(saved, logicalScriptPath + '.pre-plugin.bak'));
  }

  function readBackup(state) {
    if (!validBackupPath(state) || !state.preexistingScriptBackupPath) return null;
    try {
      assertSafe(prePluginBak);
      const content = fs.readFileSync(prePluginBak);
      const expected = state.preexistingScriptBackupSha256;
      return expected == null || expected === sha256Buffer(content) ? content : null;
    } catch {
      return null;
    }
  }

  function matchesBaseline(state, verifyLegacy) {
    if (!rootCheck.ok || !validBackupPath(state)) return false;
    if (!state.managed && !state.baselineCaptured) return true;
    if (!rootCheck.exists) return false;
    if (state.configRootId != null) return state.configRootId === rootCheck.rootId;
    if (!rootCheck.isSymlink) return true;
    // A legacy record has no directory identity. Only adopt a migrated
    // installation when its registration, deployed bytes and backup agree.
    try {
      const proof = verifyLegacy?.();
      if (!proof?.registered || !proof.sha256) return false;
      const current = readScript();
      if (!current || sha256Buffer(current) !== proof.sha256) return false;
      return state.preexistingScriptBackupPath ? Boolean(readBackup(state)) : !lstatIfPresent(prePluginBak);
    } catch {
      return false;
    }
  }

  function baselineBinding(state, { allowMissingBackup = false } = {}) {
    assertSafe();
    const binding = { configRootId: rootCheck.rootId };
    if (state.preexistingScriptBackupPath && !state.preexistingScriptBackupSha256) {
      const backup = readBackup(state);
      if (!backup && allowMissingBackup && !lstatIfPresent(prePluginBak)) return binding;
      if (!backup) throw new Error('无法验证接管前的脚本备份');
      binding.preexistingScriptBackupSha256 = sha256Buffer(backup);
    }
    return binding;
  }

  // Keep even a matching bundled copy. The next update may replace it.
  function captureBaseline(script, persist) {
    const baseline = {
      managed: false,
      baselineCaptured: true,
      configRootId: rootCheck.rootId,
      hadPreexistingScript: script !== null,
      preexistingScriptBackupPath: script ? prePluginBak : null,
      preexistingScriptBackupSha256: script ? sha256Buffer(script) : null
    };
    if (!script) return persist(baseline);
    assertSafe(deployedScriptPath, prePluginBak);
    const original = fs.lstatSync(deployedScriptPath, { bigint: true });
    const fd = fs.openSync(prePluginBak, 'wx', 0o600);
    let created;
    try {
      created = fs.fstatSync(fd, { bigint: true });
      fs.writeFileSync(fd, script);
    } finally {
      fs.closeSync(fd);
    }
    try {
      persist(baseline);
    } catch (err) {
      // Undo only our own exclusive create. Never adopt an orphan on retry.
      try {
        assertSafe(deployedScriptPath, prePluginBak);
        const unchanged = (file, before) => {
          const now = fs.lstatSync(file, { bigint: true });
          return before.ino !== 0n && now.ino === before.ino && now.dev === before.dev &&
            now.isFile() && fs.readFileSync(file).equals(script);
        };
        if (unchanged(deployedScriptPath, original) && unchanged(prePluginBak, created)) remove(prePluginBak);
      } catch { /* Keep the backup when either file or its parent cannot be verified. */ }
      throw err;
    }
  }

  function ensureHooksDir() {
    assertSafe(hooksDir);
    fs.mkdirSync(hooksDir, { recursive: true });
    const now = assertSafe(hooksDir);
    if (!now.rootId) throw new Error('未找到新建的 Hook 配置目录');
    Object.assign(rootCheck, now);
  }

  function write(target, content, mode, { exclusive = false } = {}) {
    assertSafe(target);
    if (exclusive) {
      fs.writeFileSync(target, content, { flag: 'wx', mode: 0o600 });
    } else {
      writeFileAtomic(target, content, mode, assertSafe);
    }
    invalidateRehydrateCachePath(target, { platform });
  }

  function remove(target) {
    assertSafe(target);
    fs.unlinkSync(target);
    invalidateRehydrateCachePath(target, { platform });
  }

  return {
    rootCheck, hooksDir, hooksJsonPath, deployedScriptPath, logicalScriptPath, prePluginBak, externalBak, logicalExternalBak,
    matchesBaseline, baselineBinding, captureBaseline, readScript, readBackup, ensureHooksDir, assertSafe, write, remove
  };
}

function readHooksJsonSafe(hooksJsonPath, guardPaths = [], rootCheck = null, platform = process.platform) {
  if (rootCheck && !rootCheck.ok) {
    invalidateRehydrateCachePath(hooksJsonPath, { platform });
    return {
      exists: null,
      valid: false,
      isSymlink: Boolean(rootCheck.isSymlink),
      errorKey: rootCheck.errorKey || 'rehydrate.err.symlinkBlocked',
      error: rootCheck.error || '检测到 ~/.gemini/config 或 hooks.json 为符号链接，出于安全考虑已中止读写'
    };
  }
  if (hasUnsafeChildPath([...guardPaths, hooksJsonPath], rootCheck?.resolvedConfigDir || null, platform)) {
    invalidateRehydrateCachePath(hooksJsonPath, { platform });
    return {
      exists: null,
      valid: false,
      isSymlink: true,
      errorKey: 'rehydrate.err.symlinkBlocked',
      error: '检测到 ~/.gemini/config 内部子路径或 hooks.json 为符号链接，出于安全考虑已中止读写'
    };
  }
  try {
    const stat = lstatIfPresent(hooksJsonPath);
    if (!stat) {
      invalidateRehydrateCachePath(hooksJsonPath, { platform });
      return { exists: false, valid: true, data: {} };
    }
    if (!stat.isFile()) {
      invalidateRehydrateCachePath(hooksJsonPath, { platform });
      return {
        exists: true,
        valid: false,
        errorKey: 'rehydrate.err.corruptHooksJson',
        error: 'hooks.json 不是常规文件，为保护配置已中止操作'
      };
    }
    const cacheKey = normalizeRehydrateCachePathKey(hooksJsonPath, platform);
    const cacheable = stat.size <= REHYDRATE_METADATA_CACHE_MAX_BYTES;
    if (cacheable) {
      const cached = rehydrateJsonCache.get(cacheKey);
      if (cached) {
        if (cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
          touchRehydrateLruEntry(rehydrateJsonCache, cacheKey, cached);
          rehydrateJsonCacheStats.hits += 1;
          return { exists: true, valid: true, data: cloneRehydrateCacheValue(cached.data) };
        }
        rehydrateJsonCache.delete(cacheKey);
        rehydrateJsonCacheStats.invalidations += 1;
      }
    }
    rehydrateJsonCacheStats.misses += 1;
    const raw = fs.readFileSync(hooksJsonPath, 'utf8').replace(/^\uFEFF/, '');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      invalidateRehydrateCachePath(hooksJsonPath, { platform });
      return {
        exists: true,
        valid: false,
        errorKey: 'rehydrate.err.corruptHooksJson',
        error: 'hooks.json 根节点必须为 JSON 对象，为保护现有 Hook 配置已中止写入'
      };
    }
    rehydrateJsonCacheStats.parses += 1;
    if (cacheable) {
      setBoundedRehydrateLruEntry(
        rehydrateJsonCache,
        cacheKey,
        {
          mtimeMs: stat.mtimeMs,
          size: stat.size,
          data: cloneRehydrateCacheValue(parsed)
        },
        rehydrateJsonCacheStats,
        REHYDRATE_METADATA_CACHE_MAX_ENTRIES
      );
    }
    return { exists: true, valid: true, data: parsed };
  } catch {
    invalidateRehydrateCachePath(hooksJsonPath, { platform });
    return {
      exists: true,
      valid: false,
      errorKey: 'rehydrate.err.corruptHooksJson',
      error: 'hooks.json 格式损坏或无法解析，为保护现有其他 Hook 配置已中止写入'
    };
  }
}

function writeFileAtomic(targetPath, content, mode, assertSafe) {
  const suffix = crypto.randomBytes(12).toString('hex');
  const tmpPath = path.join(path.dirname(targetPath), `.${path.basename(targetPath)}.tmp_${suffix}`);
  const fd = fs.openSync(tmpPath, 'wx', mode);
  try {
    try {
      fs.writeFileSync(fd, content);
      if (mode !== undefined && process.platform !== 'win32') fs.fchmodSync(fd, mode);
    } finally {
      fs.closeSync(fd);
    }
    assertSafe(tmpPath, targetPath);
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    try { assertSafe(tmpPath); fs.unlinkSync(tmpPath); } catch {}
    throw err;
  }
}

// Validate all rotation destinations before changing the script or hook JSON.
function planArchiveScriptBackup(paths, contents) {
  if (!contents.length) return null;
  const bakPath = paths.deployedScriptPath + '.bak';
  paths.assertSafe(bakPath);
  const original = lstatIfPresent(bakPath) ? fs.readFileSync(bakPath) : null;
  const final = contents.at(-1);
  const history = new Map();
  for (const content of [original, ...contents.slice(0, -1)]) {
    if (!content || content.equals(final)) continue;
    const dest = bakPath + '.' + sha256Buffer(content).slice(0, 8);
    paths.assertSafe(dest);
    const existing = history.get(dest) || (lstatIfPresent(dest) ? fs.readFileSync(dest) : null);
    if (existing && !content.equals(existing)) throw new Error('历史备份名称冲突，已中止写入');
    if (!existing) history.set(dest, content);
  }
  return { bakPath, original, final, history };
}

function commitArchiveScriptBackup(paths, plan) {
  if (!plan) return null;
  for (const [dest, content] of plan.history) paths.write(dest, content, undefined, { exclusive: true });
  if (!plan.original?.equals(plan.final)) paths.write(plan.bakPath, plan.final);
  return paths.logicalScriptPath + '.bak';
}

function archiveScriptBackup(paths, contents) {
  return commitArchiveScriptBackup(paths, planArchiveScriptBackup(paths, contents));
}

function getRehydrateCfgOpts(options = {}) {
  if (options && typeof options.stateDir === 'string' && options.stateDir.trim()) {
    return { stateDir: path.resolve(options.stateDir.trim()) };
  }
  if (isTestModeActive() && !process.env.AG_METER_STATE_DIR) {
    return { stateDir: path.join(os.tmpdir(), 'ag-meter-isolated-test-state') };
  }
  return {};
}

const CORRUPT_MODULES_CFG_ERR = 'modules.json 配置文件已损坏，为保护其他模块设置与恢复基线已中止写入';

function readRehydrateModuleState(options = {}) {
  const cfg = loadModulesConfig(getRehydrateCfgOpts(options));
  const state = {
    enabled: false,
    managed: false,
    baselineCaptured: false,
    hadPreexistingHook: false,
    preexistingHook: null,
    hadPreexistingScript: false,
    preexistingScriptBackupPath: null,
    adoptedExternalBackup: false,
    lastUpdated: null,
    ...(cfg?.modules?.rehydrate || {})
  };
  Object.defineProperties(state, {
    _configCorrupted: { value: Boolean(cfg?.__configCorrupted), enumerable: false },
    _configError: { value: cfg?.__configError || null, enumerable: false }
  });
  return state;
}

function writeRehydrateModuleState(patch, options = {}) {
  const cfgOpts = getRehydrateCfgOpts(options);
  const cfg = loadModulesConfig(cfgOpts);
  if (cfg && cfg.__configCorrupted) {
    throw new Error(CORRUPT_MODULES_CFG_ERR);
  }
  if (!cfg.modules) cfg.modules = {};
  const prevEntry = cfg.modules.rehydrate && typeof cfg.modules.rehydrate === 'object'
    ? cfg.modules.rehydrate
    : null;
  const candidate = {
    enabled: false,
    managed: false,
    baselineCaptured: false,
    hadPreexistingHook: false,
    preexistingHook: null,
    hadPreexistingScript: false,
    preexistingScriptBackupPath: null,
    ...(prevEntry || {}),
    ...patch
  };
  const cfgPath = getModulesConfigPath(cfgOpts);
  const forceWrite = Boolean(options && options.forceWrite === true);
  const unchangedPayload = Boolean(
    !forceWrite &&
    prevEntry &&
    fs.existsSync(cfgPath) &&
    areRehydrateStatePayloadsEqual(prevEntry, candidate)
  );
  if (unchangedPayload) {
    const res = writeRehydrateStateJsonSync(cfgPath, cfg, {
      storage: options._storage || storage
    });
    if (!res.ok) {
      throw new Error(`保存模块配置失败 (${res.phase || 'write'}): ${res.error || '未知错误'}`);
    }
    return;
  }
  cfg.modules.rehydrate = {
    ...candidate,
    lastUpdated: new Date().toISOString()
  };
  if (options && options._storage) {
    const res = writeRehydrateStateJsonSync(cfgPath, cfg, {
      storage: options._storage,
      forceWrite: true
    });
    if (!res.ok) {
      throw new Error(`保存模块配置失败 (${res.phase || 'write'}): ${res.error || '未知错误'}`);
    }
    return;
  }
  saveModulesConfig(cfg, cfgOpts);
  rehydrateWriteStats.writes += 1;
  invalidateRehydrateCachePath(cfgPath);
}

function isPluginManagedHookEntry(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
  const extraKeys = Object.keys(entry).filter(k => k !== 'enabled' && k !== 'PreInvocation');
  if (extraKeys.length > 0) return false;
  const handlers = Array.isArray(entry.PreInvocation) ? entry.PreInvocation : [];
  if (handlers.length === 0) return true;
  return handlers.every(
    h => h && typeof h === 'object' && typeof h.command === 'string' && h.command.includes(SCRIPT_FILENAME)
  );
}

function buildRehydrateStatus(options = {}, pyInfo) {
  const platform = options.platform || process.platform;
  const configDir = resolveGeminiConfigDir(options);
  const paths = createHookPaths(configDir, SCRIPT_FILENAME, platform);
  const { rootCheck, hooksDir, hooksJsonPath, deployedScriptPath } = paths;
  const bundled = resolveBundledRehydrateScript(options);

  const hooksRead = readHooksJsonSafe(hooksJsonPath, [hooksDir, deployedScriptPath], rootCheck, platform);
  const modState = readRehydrateModuleState(options);
  const modulesConfigValid = !modState._configCorrupted;
  const otherHookNames = hooksRead.valid
    ? Object.keys(hooksRead.data).filter(k => k !== HOOK_NAME && k !== NUDGE_HOOK_NAME)
    : [];

  let hookRegistered = false;
  let hookEnabled = false;
  let currentCommand = null;
  if (hooksRead.valid && hooksRead.data[HOOK_NAME] && typeof hooksRead.data[HOOK_NAME] === 'object' && !Array.isArray(hooksRead.data[HOOK_NAME])) {
    const entry = hooksRead.data[HOOK_NAME];
    const preInv = Array.isArray(entry.PreInvocation) ? entry.PreInvocation : [];
    const matched = preInv.find(
      h => h && typeof h === 'object' && typeof h.command === 'string' && h.command.includes(SCRIPT_FILENAME)
    );
    if (matched) {
      hookRegistered = true;
      hookEnabled = entry.enabled !== false;
      currentCommand = matched.command;
    }
  }

  let scriptInstalled = false;
  let deployedSha256 = null;
  let scriptMatchesBundled = false;
  if (
    rootCheck.ok &&
    !hasUnsafeChildPath([hooksDir, deployedScriptPath], rootCheck.resolvedConfigDir, platform) &&
    fs.existsSync(deployedScriptPath)
  ) {
    try {
      const st = fs.statSync(deployedScriptPath);
      if (st.isFile()) {
        scriptInstalled = true;
        deployedSha256 = sha256Buffer(fs.readFileSync(deployedScriptPath));
        scriptMatchesBundled = Boolean(bundled.sha256 && deployedSha256 === bundled.sha256);
      }
    } catch {}
  }

  const pythonReady = Boolean(pyInfo && pyInfo.ok);
  const native = loadNativeBin();
  const rt = resolveHookRuntime(options, pyInfo, native ? native.CAP_REHYDRATE : 'hook.rehydrate.v1', bundled);
  const runtime = currentCommand ? (isNativeHookCommand(currentCommand) ? 'native' : 'python') : null;
  const binCheck = inspectDeployedNativeBinary(paths, configDir, currentCommand, platform);
  const runtimeReady = Boolean(rt.nativeReady || pythonReady);
  let status = 'not_installed';
  let errorKey = null;
  let error = null;

  if (!hooksRead.valid) {
    status = 'corrupt_hooks_json';
    errorKey = hooksRead.errorKey;
    error = hooksRead.error;
  } else if (hookRegistered && hookEnabled) {
    if (!scriptInstalled) {
      status = 'broken';
      errorKey = 'rehydrate.err.missingScript';
      error = 'hooks.json 已注册 post-compact-rehydrate，但缺失脚本文件 rehydrate_after_compact.py';
    } else if (runtime === 'native' && !binCheck.nativeBinaryOk) {
      status = 'broken';
      errorKey = 'rehydrate.err.missingNativeBinary';
      error = 'hooks.json 已注册原生引擎命令，但缺失对应原生二进制副本或哈希校验不通过';
    } else if (runtime === 'python' && !pythonReady) {
      status = 'broken';
      errorKey = 'rehydrate.err.noPython310';
      error = '未检测到 Python 3.10+ 运行环境，Hook 将无法执行';
    } else {
      status = 'enabled';
    }
  } else if (hookRegistered && !hookEnabled) {
    status = 'disabled';
  }
  if (!modulesConfigValid && !errorKey) {
    errorKey = 'rehydrate.err.corruptModulesJson';
    error = CORRUPT_MODULES_CFG_ERR;
  }

  let externalBakExists = false;
  if (
    rootCheck.ok &&
    !hasUnsafeChildPath([hooksDir, paths.externalBak], rootCheck.resolvedConfigDir, platform) &&
    fs.existsSync(paths.externalBak)
  ) {
    try {
      externalBakExists = fs.statSync(paths.externalBak).isFile();
    } catch {}
  }

  return {
    supported: true,
    status,
    hookName: HOOK_NAME,
    hookRegistered,
    hookEnabled,
    scriptInstalled,
    scriptMatchesBundled,
    adoptedExternalBackup: Boolean(modState.adoptedExternalBackup || externalBakExists),
    externalBackupPath: externalBakExists ? paths.logicalExternalBak : null,
    bundledAvailable: Boolean(bundled.path),
    bundledScriptPath: bundled.path,
    configDir,
    hooksJsonPath: path.join(configDir, 'hooks.json'),
    hooksFileExists: hooksRead.exists,
    hooksFileValid: hooksRead.valid,
    modulesConfigValid,
    deployedScriptPath: paths.logicalScriptPath,
    otherHookNames,
    pythonReady,
    pythonVersion: pyInfo?.version || null,
    pythonCommand: pyInfo?.command || null,
    runtime,
    runtimeReady,
    nativeReady: Boolean(rt.nativeReady),
    nativeVersion: rt.inst?.info?.engineVersion || null,
    nativeProductVersion: rt.inst?.info?.productVersion || null,
    nativeBinaryPath: binCheck.nativeBinaryPath,
    nativeBinaryOk: binCheck.nativeBinaryOk,
    nativeDisabledReason: rt.nativeReady ? null : rt.nativeDisabledReason,
    command: currentCommand,
    errorKey,
    error,
    author: REHYDRATE_AUTHOR_INFO
  };
}

function getRehydrateStatus(options = {}) {
  const pyInfo = resolvePython310(options);
  return buildRehydrateStatus(options, pyInfo);
}

async function getRehydrateStatusAsync(options = {}) {
  const pyInfo = await resolvePython310Async(options);
  return buildRehydrateStatus(options, pyInfo);
}

function changeRehydrate(options, pyInfo, operation) {
  const platform = options.platform || process.platform;
  const paths = createHookPaths(resolveGeminiConfigDir(options), SCRIPT_FILENAME, platform);
  const { rootCheck, hooksDir, hooksJsonPath, deployedScriptPath, prePluginBak } = paths;
  const hooksRead = readHooksJsonSafe(hooksJsonPath, [hooksDir, deployedScriptPath], rootCheck, platform);
  const result = data => ({ ...data, status: buildRehydrateStatus(options, pyInfo) });
  if (!hooksRead.valid) return result({ ok: false, errorKey: hooksRead.errorKey, error: hooksRead.error });
  const modState = readRehydrateModuleState(options);
  const forceRemove = operation === executeRestoreRehydrate && options.force === true;
  if (modState._configCorrupted && !forceRemove) {
    return result({ ok: false, errorKey: 'rehydrate.err.corruptModulesJson', error: CORRUPT_MODULES_CFG_ERR });
  }
  const sameInstallation = paths.matchesBaseline(modState, () => {
    const entry = hooksRead.data[HOOK_NAME];
    const handlers = entry?.PreInvocation;
    return {
      registered: isPluginManagedHookEntry(entry) && Array.isArray(handlers) && handlers.length === 1 &&
        commandTargetsScript(handlers[0]?.command, paths.logicalScriptPath, platform),
      sha256: resolveBundledRehydrateScript(options).sha256
    };
  });
  if (!sameInstallation) {
    return result({ ok: false, errorKey: 'rehydrate.err.symlinkBlocked', error: '配置目录或备份路径与接管记录不符，已中止操作' });
  }
  try {
    let preContent = null;
    if (operation !== executeDisableRehydrate) {
      paths.assertSafe(hooksDir, deployedScriptPath, deployedScriptPath + '.bak', prePluginBak);
      if (modState.preexistingScriptBackupPath) {
        preContent = paths.readBackup(modState);
        if (!preContent && (!forceRemove || lstatIfPresent(prePluginBak))) {
          return result({ ok: false, errorKey: 'rehydrate.err.missingBackup', error: '接管前的脚本备份缺失或已被修改' });
        }
      }
    }
    return result(operation({ options, pyInfo, paths, hooksRead, modState, preContent, forceRemove }));
  } catch (err) {
    return result({ ok: false, errorKey: err.errorKey, error: err.message });
  }
}

function executeApplyRehydrate({ options, pyInfo, paths, hooksRead, modState: prevModState }) {
  const { hooksJsonPath, deployedScriptPath, prePluginBak } = paths;
  const platform = options.platform || process.platform;
  const configDir = resolveGeminiConfigDir(options);
  const bundled = resolveBundledRehydrateScript(options);
  if (!bundled.path || bundled.content === null) {
    return {
      ok: false,
      errorKey: 'rehydrate.err.missingBundledScript',
      error: '未找到随包附带的 rehydrate_after_compact.py 脚本文件'
    };
  }

  const native = loadNativeBin();
  const rt = resolveHookRuntime(options, pyInfo, native ? native.CAP_REHYDRATE : 'hook.rehydrate.v1', bundled);
  if (!rt.kind) {
    return {
      ok: false,
      errorKey: 'rehydrate.err.noPython310',
      error: '未检测到 Python 3.10+ 运行环境，请安装 Python 3.10 或更高版本后再启用压缩后回水 Hook'
    };
  }

  const hasSavedBaseline = Boolean(prevModState.managed === true || prevModState.baselineCaptured === true);
  const hookExistedBefore = Object.prototype.hasOwnProperty.call(hooksRead.data, HOOK_NAME);
  let backupPath = null;
  let adoptedExternalBackup = false;
  let externalBackupPath = null;
  const existing = paths.readScript();
  const scriptChanged = !existing || sha256Buffer(existing) !== bundled.sha256;
  const isDifferentExternalScript = Boolean(existing && sha256Buffer(existing) !== bundled.sha256);
  if (isDifferentExternalScript) {
    paths.assertSafe(paths.externalBak);
  }
  paths.ensureHooksDir();
  const orphanPreBak = !hasSavedBaseline && existing && lstatIfPresent(prePluginBak)
    ? fs.readFileSync(prePluginBak)
    : null;
  const archiveInputs = [];
  if (orphanPreBak) archiveInputs.push(orphanPreBak);
  if (existing && scriptChanged) archiveInputs.push(existing);
  const archivePlan = archiveInputs.length ? planArchiveScriptBackup(paths, archiveInputs) : null;
  if (orphanPreBak) {
    paths.remove(prePluginBak);
  }
  if (!hasSavedBaseline) {
    paths.captureBaseline(existing, baseline => writeRehydrateModuleState({
      ...baseline,
      enabled: Boolean(prevModState.enabled),
      hadPreexistingHook: hookExistedBefore,
      preexistingHook: hookExistedBefore ? hooksRead.data[HOOK_NAME] : null,
      adoptedExternalBackup: Boolean(prevModState.adoptedExternalBackup || isDifferentExternalScript)
    }, options));
  }
  if (isDifferentExternalScript) {
    paths.write(paths.externalBak, existing);
    adoptedExternalBackup = true;
    externalBackupPath = paths.logicalExternalBak;
  }
  if (archivePlan) backupPath = commitArchiveScriptBackup(paths, archivePlan);
  if (scriptChanged) {
    paths.write(deployedScriptPath, bundled.content, 0o755);
  }

  const verifiedSha = sha256Buffer(paths.readScript());
  if (verifiedSha !== bundled.sha256) {
    throw new Error('部署的 rehydrate_after_compact.py SHA-256 校验失败');
  }

  let usedNative = false;
  let deployedNativeSha = null;
  let keepNativeName = null;
  let targetCmd = null;

  if (rt.kind === 'native' && rt.inst && rt.inst.path) {
    const binBuf = fs.readFileSync(rt.inst.path);
    const binSha = sha256Buffer(binBuf);
    const ext = platform === 'win32' ? '.exe' : '';
    const binName = `${NATIVE_HOOK_PREFIX.rehydrate}${binSha.slice(0, 12)}${ext}`;
    const targetBin = path.join(paths.hooksDir, binName);
    const logicalBin = path.join(configDir, 'hooks', binName);
    const candCmd = buildNativeHookCommand(logicalBin, 'rehydrate', paths.logicalScriptPath, platform);

    if (candCmd) {
      paths.assertSafe(targetBin);
      const curBinStat = lstatIfPresent(targetBin);
      const needBinWrite = !curBinStat || sha256Buffer(fs.readFileSync(targetBin)) !== binSha;
      if (needBinWrite) {
        paths.write(targetBin, binBuf, 0o755);
      }
      const verifiedBinSha = sha256Buffer(fs.readFileSync(targetBin));
      if (verifiedBinSha !== binSha) {
        throw new Error('部署的原生回水二进制 SHA-256 校验失败');
      }
      const probe = probeDeployedHookBinary(targetBin, options);
      if (probe.ok) {
        usedNative = true;
        deployedNativeSha = binSha;
        keepNativeName = binName;
        targetCmd = candCmd;
      } else if (!pyInfo || !pyInfo.ok) {
        return {
          ok: false,
          errorKey: 'rehydrate.err.nativeProbeFailed',
          error: '原生回水引擎探测失败，可能受到系统安全策略拦截，请安装 Python 3.10+ 或放行该程序后重试'
        };
      }
    } else if (!pyInfo || !pyInfo.ok) {
      return {
        ok: false,
        errorKey: 'rehydrate.err.noPython310',
        error: '配置目录路径包含无法安全传入原生命令的特殊字符，且未检测到 Python 3.10+ 运行环境'
      };
    }
  }

  if (!targetCmd) {
    targetCmd = buildHookCommand(pyInfo.command, paths.logicalScriptPath, platform);
  }

  const hooksObj = { ...hooksRead.data };
  const nextEntry = {
    enabled: true,
    PreInvocation: [
      {
        type: 'command',
        command: targetCmd,
        timeout: 10
      }
    ]
  };
  const hookChanged = JSON.stringify(hooksObj[HOOK_NAME]) !== JSON.stringify(nextEntry);
  if (hookChanged || !hooksRead.exists) {
    hooksObj[HOOK_NAME] = nextEntry;
    paths.write(hooksJsonPath, JSON.stringify(hooksObj, null, 2) + '\n');
  }

  if (usedNative && keepNativeName) {
    gcNativeHookBinaries(paths, 'rehydrate', keepNativeName);
  }

  writeRehydrateModuleState({
    enabled: true,
    managed: true,
    baselineCaptured: true,
    runtime: usedNative ? 'native' : 'python',
    nativeSha256: usedNative ? deployedNativeSha : null,
    adoptedExternalBackup: Boolean(prevModState.adoptedExternalBackup || adoptedExternalBackup),
    ...paths.baselineBinding(prevModState)
  }, options);

  return {
    ok: true,
    changed: Boolean(scriptChanged || hookChanged || !hooksRead.exists || prevModState.managed !== true),
    backupPath,
    adoptedExternalBackup,
    externalBackupPath
  };
}

function applyRehydrate(options = {}) {
  const pyInfo = resolvePython310(options);
  return changeRehydrate(options, pyInfo, executeApplyRehydrate);
}

async function applyRehydrateAsync(options = {}) {
  const pyInfo = await resolvePython310Async(options);
  return changeRehydrate(options, pyInfo, executeApplyRehydrate);
}

function executeDisableRehydrate({ options, paths, hooksRead, modState }) {
  const binding = modState.managed || modState.baselineCaptured
    ? paths.baselineBinding(modState, { allowMissingBackup: true }) : {};
  const { hooksJsonPath } = paths;
  let changed = false;
  if (hooksRead.exists && hooksRead.data[HOOK_NAME] && typeof hooksRead.data[HOOK_NAME] === 'object' && !Array.isArray(hooksRead.data[HOOK_NAME])) {
    const hooksObj = { ...hooksRead.data };
    if (hooksObj[HOOK_NAME].enabled !== false) {
      hooksObj[HOOK_NAME] = {
        ...hooksObj[HOOK_NAME],
        enabled: false
      };
      paths.write(hooksJsonPath, JSON.stringify(hooksObj, null, 2) + '\n');
      changed = true;
    }
  }

  paths.assertSafe();
  writeRehydrateModuleState({ enabled: false, ...binding }, options);

  return { ok: true, changed };
}

function disableRehydrate(options = {}) {
  const pyInfo = resolvePython310(options);
  return changeRehydrate(options, pyInfo, executeDisableRehydrate);
}

async function disableRehydrateAsync(options = {}) {
  const pyInfo = await resolvePython310Async(options);
  return changeRehydrate(options, pyInfo, executeDisableRehydrate);
}

function executeRestoreRehydrate({ options, paths, hooksRead, modState, preContent, forceRemove }) {
  const { hooksJsonPath, deployedScriptPath, prePluginBak } = paths;
  const isManaged = Boolean(modState.managed === true || modState.baselineCaptured === true);

  if (!forceRemove && !isManaged) {
    if (modState.enabled !== false) {
      writeRehydrateModuleState({
        enabled: false,
        managed: false,
        baselineCaptured: false
      }, options);
    }
    return {
      ok: true,
      changed: false,
      skippedUnmanaged: true,
      backupPath: null
    };
  }

  const hooksObj = { ...hooksRead.data };
  const hasHookEntry = Object.prototype.hasOwnProperty.call(hooksObj, HOOK_NAME);
  if (!forceRemove && modState.hadPreexistingHook && modState.preexistingHook &&
      typeof modState.preexistingHook === 'object' && !Array.isArray(modState.preexistingHook)) {
    if (!hasHookEntry || isPluginManagedHookEntry(hooksObj[HOOK_NAME])) {
      hooksObj[HOOK_NAME] = modState.preexistingHook;
    }
  } else if (hasHookEntry && (forceRemove || isPluginManagedHookEntry(hooksObj[HOOK_NAME]))) {
    delete hooksObj[HOOK_NAME];
  }
  const hookChanged = JSON.stringify(hooksObj) !== JSON.stringify(hooksRead.data);
  let changed = hookChanged;
  const bundled = resolveBundledRehydrateScript(options);
  const current = paths.readScript();
  const archives = [];
  if (forceRemove && preContent) archives.push(preContent);
  if (current && sha256Buffer(current) !== bundled.sha256 && (!preContent || !current.equals(preContent))) {
    archives.push(current);
  }
  const backupPath = archiveScriptBackup(paths, archives);
  // Save the migration proof before removing the registration or script.
  // If a later write fails, a retry can still identify this installation.
  if (isManaged && modState.configRootId == null && (!modState.preexistingScriptBackupPath || preContent)) {
    writeRehydrateModuleState(paths.baselineBinding(modState), options);
  }
  if (hookChanged) paths.write(hooksJsonPath, JSON.stringify(hooksObj, null, 2) + '\n');
  if (forceRemove || !modState.hadPreexistingScript) {
    if (current) {
      paths.remove(deployedScriptPath);
      changed = true;
    }
  } else if (preContent && !current?.equals(preContent)) {
    paths.write(deployedScriptPath, preContent, 0o755);
    changed = true;
  }

  const gcRes = gcNativeHookBinaries(paths, 'rehydrate', null);
  if (gcRes.removed.length > 0 || gcRes.trashed.length > 0) {
    changed = true;
  }

  if (!modState._configCorrupted) {
    paths.assertSafe();
    writeRehydrateModuleState({
      enabled: !forceRemove && Boolean(modState.hadPreexistingHook && modState.preexistingHook?.enabled !== false),
      managed: false,
      baselineCaptured: false,
      configRootId: null,
      runtime: null,
      nativeSha256: null,
      hadPreexistingHook: false,
      preexistingHook: null,
      hadPreexistingScript: false,
      preexistingScriptBackupPath: null,
      preexistingScriptBackupSha256: null
    }, options);
  }

  // Keep the original on any commit failure so a retry is recoverable.
  if (preContent && paths.readBackup(modState)?.equals(preContent)) {
    try { paths.remove(prePluginBak); changed = true; } catch {}
  }
  return { ok: true, changed, backupPath };
}

function restoreRehydrate(options = {}) {
  const pyInfo = options && options.skipPythonProbe === true
    ? { ok: false, command: null, executable: null, version: null }
    : resolvePython310(options);
  return changeRehydrate(options, pyInfo, executeRestoreRehydrate);
}

async function restoreRehydrateAsync(options = {}) {
  const pyInfo = options && options.skipPythonProbe === true
    ? { ok: false, command: null, executable: null, version: null }
    : await resolvePython310Async(options);
  return changeRehydrate(options, pyInfo, executeRestoreRehydrate);
}

const DEFAULT_WIN_PYTHON_VERSION = '3.12.8';

function getManagedPythonDir(options = {}) {
  if (options && typeof options.pythonDir === 'string' && options.pythonDir.trim()) {
    return path.resolve(options.pythonDir.trim());
  }
  if (options && typeof options.homeDir === 'string' && options.homeDir.trim()) {
    return path.join(path.resolve(options.homeDir.trim()), '.gemini', 'antigravity-cli', 'runtimes', 'python');
  }
  if (isTestModeActive()) {
    const baseState =
      options && typeof options.stateDir === 'string' && options.stateDir.trim()
        ? path.resolve(options.stateDir.trim())
        : (process.env.AG_METER_STATE_DIR ? getStateDir() : os.tmpdir());
    return path.join(baseState, 'isolated-runtimes', 'python');
  }
  return path.join(os.homedir(), '.gemini', 'antigravity-cli', 'runtimes', 'python');
}

function getPythonEmbedDownloadUrl(arch = process.arch) {
  const suffix = arch === 'arm64' ? 'arm64' : (arch === 'ia32' ? 'win32' : 'amd64');
  return `https://www.python.org/ftp/python/${DEFAULT_WIN_PYTHON_VERSION}/python-${DEFAULT_WIN_PYTHON_VERSION}-embed-${suffix}.zip`;
}

async function downloadPythonZipAsync(urlStr, destZipPath, options = {}) {
  if (typeof options._downloadFile === 'function') {
    await options._downloadFile(urlStr, destZipPath, options);
    return;
  }
  const { requestWithProxyTunnel } = require('./meter-proxy');
  let currentUrl = urlStr;
  for (let hop = 0; hop <= 3; hop++) {
    const res = await requestWithProxyTunnel(currentUrl, {
      method: 'GET',
      timeoutMs: Number(options.timeoutMs) || 30000,
      maxBytes: 64 * 1024 * 1024,
      binary: true,
      stage: 'rehydrate_python_download',
      headers: {
        'User-Agent': 'AntigravityContextMeter/0.8.9',
        'Accept': 'application/octet-stream,*/*'
      }
    });
    if (res.status >= 300 && res.status < 400 && res.headers?.location && hop < 3) {
      currentUrl = new URL(res.headers.location, currentUrl).toString();
      continue;
    }
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`HTTP ${res.status}`);
    }
    const buf = Buffer.isBuffer(res.bodyBuffer)
      ? res.bodyBuffer
      : (Buffer.isBuffer(res.body) ? res.body : Buffer.from(res.body || '', 'binary'));
    if (!buf || buf.length < 1024) {
      throw new Error('下载的 Python 运行时压缩包内容异常');
    }
    fs.mkdirSync(path.dirname(destZipPath), { recursive: true });
    fs.writeFileSync(destZipPath, buf);
    return;
  }
  throw new Error('下载 Python 运行时重定向次数过多');
}

function execAsyncSimple(command, args, opts = {}) {
  if (typeof opts._execFile === 'function') {
    return opts._execFile(command, args, opts);
  }
  return new Promise((resolve, reject) => {
    childProcess.execFile(
      command,
      args,
      {
        encoding: 'utf8',
        timeout: opts.timeoutMs || 180000,
        windowsHide: true
      },
      (err, stdout, stderr) => {
        if (err) {
          err.stdout = stdout;
          err.stderr = stderr;
          reject(err);
        } else {
          resolve({ stdout, stderr });
        }
      }
    );
  });
}

async function extractZipToDirAsync(zipPath, targetDir, options = {}) {
  fs.mkdirSync(targetDir, { recursive: true });
  const platform = options.platform || process.platform;
  if (platform === 'win32') {
    const tarExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
    if (fs.existsSync(tarExe)) {
      try {
        await execAsyncSimple(tarExe, ['-xf', zipPath, '-C', targetDir], options);
        return;
      } catch {}
    }
    const psCmd = `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${targetDir.replace(/'/g, "''")}' -Force`;
    await execAsyncSimple('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psCmd], options);
    return;
  }
  await execAsyncSimple('unzip', ['-o', zipPath, '-d', targetDir], options);
}

/**
 * 缺 Python 3.10+ 时的一键安装实现：
 * - Windows：优先下载官方 Python 3.12 嵌入式免安装运行包至独立目录 ~/.gemini/antigravity-cli/runtimes/python，
 *   失败时回退至 winget 用户级静默安装；
 * - macOS：检测并调用 Homebrew 安装 python@3.12；
 * - 安装完成后自动清理探测缓存并返回最新状态。
 */
async function installPythonRuntimeAsync(options = {}) {
  if (typeof options._installPython === 'function') {
    const customRes = await options._installPython(options);
    clearPythonProbeCache();
    const pyAfter = await resolvePython310Async(options);
    const st = buildRehydrateStatus(options, pyAfter);
    if (customRes && customRes.ok === false) {
      return {
        ok: false,
        errorKey: customRes.errorKey || 'rehydrate.err.installPythonFailed',
        error: customRes.error || '自动安装 Python 3.10+ 失败',
        status: st
      };
    }
    return {
      ok: Boolean(pyAfter && pyAfter.ok),
      installed: Boolean(pyAfter && pyAfter.ok),
      alreadyInstalled: Boolean(customRes?.alreadyInstalled),
      method: customRes?.method || 'custom',
      python: pyAfter,
      status: st,
      ...(pyAfter && pyAfter.ok ? {} : {
        errorKey: 'rehydrate.err.installPythonFailed',
        error: '自动安装完成但未能探测到可用的 Python 3.10+ 运行时'
      })
    };
  }

  clearPythonProbeCache();
  const existing = typeof options._probePython === 'function'
    ? await options._probePython(options)
    : await resolvePython310Async(options);
  if (existing && existing.ok) {
    return {
      ok: true,
      installed: false,
      alreadyInstalled: true,
      method: 'existing',
      python: existing,
      status: buildRehydrateStatus(options, existing)
    };
  }

  const platform = options.platform || process.platform;
  const errors = [];
  let method = null;

  if (platform === 'win32') {
    const pyDir = getManagedPythonDir(options);
    const tmpZip = path.join(os.tmpdir(), `ag-python-embed-${process.pid}-${Date.now()}.zip`);
    try {
      const url = getPythonEmbedDownloadUrl(options.arch || process.arch);
      await downloadPythonZipAsync(url, tmpZip, options);
      await extractZipToDirAsync(tmpZip, pyDir, options);
      method = 'python_embed_zip';
    } catch (e) {
      errors.push(`embed: ${e?.message || String(e)}`);
      try {
        await execAsyncSimple(
          'winget',
          ['install', '-e', '--id', 'Python.Python.3.12', '--scope', 'user', '--accept-package-agreements', '--accept-source-agreements', '--silent'],
          options
        );
        method = 'winget';
      } catch (we) {
        errors.push(`winget: ${we?.message || String(we)}`);
      }
    } finally {
      try { if (fs.existsSync(tmpZip)) fs.unlinkSync(tmpZip); } catch {}
    }
  } else if (platform === 'darwin') {
    try {
      await execAsyncSimple('brew', ['install', 'python@3.12'], options);
      method = 'homebrew';
    } catch (e) {
      errors.push(`brew: ${e?.message || String(e)}`);
    }
  } else {
    errors.push('请使用系统包管理器安装 Python 3.10+ (例如 sudo apt install -y python3)');
  }

  clearPythonProbeCache();
  const pyAfter = typeof options._probePython === 'function'
    ? await options._probePython(options)
    : await resolvePython310Async(options);
  const st = buildRehydrateStatus(options, pyAfter);
  if (pyAfter && pyAfter.ok) {
    return {
      ok: true,
      installed: true,
      alreadyInstalled: false,
      method: method || 'detected',
      python: pyAfter,
      status: st
    };
  }

  return {
    ok: false,
    errorKey: 'rehydrate.err.installPythonFailed',
    error: errors.length ? `自动安装 Python 3.10+ 失败 (${errors.join('; ')})` : '自动安装 Python 3.10+ 失败',
    status: st
  };
}

function escapeRegExpLiteral(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasMarkedBlock(raw, beginMarker, endMarker) {
  if (typeof raw !== 'string' || !raw) return false;
  const re = new RegExp(`${escapeRegExpLiteral(beginMarker)}[\\s\\S]*?${escapeRegExpLiteral(endMarker)}`);
  return re.test(raw);
}

/**
 * 精准剥离指定的 HTML 注释边界块，完整保留用户其他全部内容与段落分隔
 */
function stripMarkedBlock(raw, beginMarker, endMarker) {
  if (typeof raw !== 'string' || !raw) return { text: '', removed: false };
  const re = new RegExp(`${escapeRegExpLiteral(beginMarker)}[\\s\\S]*?${escapeRegExpLiteral(endMarker)}`, 'g');
  let removed = false;
  let cur = raw.replace(/\r\n/g, '\n');
  while (true) {
    re.lastIndex = 0;
    const m = re.exec(cur);
    if (!m) break;
    removed = true;
    const before = cur.slice(0, m.index).replace(/[ \t]+$/g, '').replace(/\n+$/g, '');
    const after = cur.slice(m.index + m[0].length).replace(/^\n+/g, '');
    if (before && after) {
      cur = `${before}\n\n${after}`;
    } else if (before) {
      cur = `${before}\n`;
    } else if (after) {
      cur = after;
    } else {
      cur = '';
    }
  }
  if (!removed) return { text: raw, removed: false };
  if (!cur.trim()) return { text: '', removed: true };
  return { text: cur.endsWith('\n') ? cur : `${cur}\n`, removed: true };
}

function createGeminiMdGuard(geminiMdPath, platform = process.platform) {
  const parentDir = path.dirname(geminiMdPath);
  const rootCheck = resolveSafeConfigRoot(parentDir, { platform });
  const resolvedParent = rootCheck.resolvedConfigDir || parentDir;
  const resolvedMdPath = path.join(resolvedParent, path.basename(geminiMdPath));
  const resolvedExtBak = resolvedMdPath + EXTERNAL_BAK_SUFFIX;
  const logicalExtBak = geminiMdPath + EXTERNAL_BAK_SUFFIX;
  const samePath = (a, b) => normalizePathForCompare(a, platform) === normalizePathForCompare(b, platform);

  function assertSafe(...targets) {
    const now = resolveSafeConfigRoot(parentDir, { platform });
    if (
      !rootCheck.ok ||
      !now.ok ||
      !samePath(resolvedParent, now.resolvedConfigDir) ||
      (rootCheck.rootId && now.rootId !== rootCheck.rootId) ||
      hasUnsafeChildPath(targets, resolvedParent, platform)
    ) {
      throw Object.assign(new Error('GEMINI.md 所在目录或目标路径为符号链接或不安全，已中止操作'), {
        errorKey: 'rehydrate.err.symlinkBlocked'
      });
    }
    for (const file of targets) {
      const entry = lstatIfPresent(file);
      if (entry && !entry.isFile()) {
        throw new Error('GEMINI.md 目标路径不是常规文件');
      }
    }
    return now;
  }

  return { rootCheck, resolvedParent, resolvedMdPath, resolvedExtBak, logicalExtBak, assertSafe };
}

function inspectAntiSilenceGeminiMd(geminiMdPath, platform = process.platform) {
  const guard = createGeminiMdGuard(geminiMdPath, platform);
  if (
    !guard.rootCheck.ok ||
    hasUnsafeChildPath([guard.resolvedMdPath, guard.resolvedExtBak], guard.resolvedParent, platform)
  ) {
    return {
      safe: false,
      exists: false,
      managed: false,
      hasExternalBlock: false,
      externalBackupExists: false,
      externalBackupPath: null
    };
  }
  let exists = false;
  let raw = '';
  try {
    const st = lstatIfPresent(guard.resolvedMdPath);
    if (st && st.isFile()) {
      exists = true;
      raw = fs.readFileSync(guard.resolvedMdPath, 'utf8');
    }
  } catch {}
  let externalBackupExists = false;
  try {
    const bakSt = lstatIfPresent(guard.resolvedExtBak);
    externalBackupExists = Boolean(bakSt && bakSt.isFile());
  } catch {}
  return {
    safe: true,
    exists,
    managed: hasMarkedBlock(raw, GEMINI_MD_BEGIN_MARKER, GEMINI_MD_END_MARKER),
    hasExternalBlock: hasMarkedBlock(raw, EXT_GEMINI_MD_BEGIN_MARKER, EXT_GEMINI_MD_END_MARKER),
    externalBackupExists,
    externalBackupPath: externalBackupExists ? guard.logicalExtBak : null
  };
}

function upsertAntiSilenceGeminiMd(geminiMdPath, platform = process.platform) {
  const guard = createGeminiMdGuard(geminiMdPath, platform);
  guard.assertSafe(guard.resolvedMdPath, guard.resolvedExtBak);
  fs.mkdirSync(guard.resolvedParent, { recursive: true });
  const now = guard.assertSafe(guard.resolvedMdPath, guard.resolvedExtBak);
  Object.assign(guard.rootCheck, now);

  const existed = Boolean(lstatIfPresent(guard.resolvedMdPath));
  const originalRaw = existed ? fs.readFileSync(guard.resolvedMdPath, 'utf8') : '';
  let adoptedExternalGeminiMdBackup = false;
  let externalGeminiMdBackupPath = null;
  let working = originalRaw;

  if (hasMarkedBlock(working, EXT_GEMINI_MD_BEGIN_MARKER, EXT_GEMINI_MD_END_MARKER)) {
    writeFileAtomic(guard.resolvedExtBak, originalRaw, 0o600, guard.assertSafe);
    adoptedExternalGeminiMdBackup = true;
    externalGeminiMdBackupPath = guard.logicalExtBak;
    working = stripMarkedBlock(working, EXT_GEMINI_MD_BEGIN_MARKER, EXT_GEMINI_MD_END_MARKER).text;
  }

  working = stripMarkedBlock(working, GEMINI_MD_BEGIN_MARKER, GEMINI_MD_END_MARKER).text;
  const trimmedBody = working.replace(/\r\n/g, '\n').replace(/\n+$/g, '');
  const nextRaw = trimmedBody
    ? `${trimmedBody}\n\n${ANTI_SILENCE_NUDGE_GEMINI_BLOCK}\n`
    : `${ANTI_SILENCE_NUDGE_GEMINI_BLOCK}\n`;

  const changed = !existed || originalRaw.replace(/\r\n/g, '\n') !== nextRaw;
  if (changed) {
    writeFileAtomic(guard.resolvedMdPath, nextRaw, undefined, guard.assertSafe);
  }
  return {
    changed,
    adoptedExternalGeminiMdBackup,
    externalGeminiMdBackupPath
  };
}

function removeAntiSilenceGeminiMd(geminiMdPath, platform = process.platform) {
  const guard = createGeminiMdGuard(geminiMdPath, platform);
  guard.assertSafe(guard.resolvedMdPath);
  const st = lstatIfPresent(guard.resolvedMdPath);
  if (!st) return { changed: false };
  const originalRaw = fs.readFileSync(guard.resolvedMdPath, 'utf8');
  const stripped = stripMarkedBlock(originalRaw, GEMINI_MD_BEGIN_MARKER, GEMINI_MD_END_MARKER);
  if (!stripped.removed) return { changed: false };
  if (!stripped.text) {
    guard.assertSafe(guard.resolvedMdPath);
    fs.unlinkSync(guard.resolvedMdPath);
  } else {
    writeFileAtomic(guard.resolvedMdPath, stripped.text, undefined, guard.assertSafe);
  }
  return { changed: true };
}

/**
 * 检查 ~/.gemini/GEMINI.md 中是否存在实时工作步骤简体中文规则标记块
 */
function inspectWorkStepsGeminiMd(geminiMdPath, platform = process.platform) {
  const guard = createGeminiMdGuard(geminiMdPath, platform);
  if (
    !guard.rootCheck.ok ||
    hasUnsafeChildPath([guard.resolvedMdPath], guard.resolvedParent, platform)
  ) {
    return { safe: false, exists: false, managed: false };
  }
  let exists = false;
  let raw = '';
  try {
    const st = lstatIfPresent(guard.resolvedMdPath);
    if (st && st.isFile()) {
      exists = true;
      raw = fs.readFileSync(guard.resolvedMdPath, 'utf8');
    }
  } catch {}
  return {
    safe: true,
    exists,
    managed: hasMarkedBlock(raw, WORK_STEPS_GEMINI_MD_BEGIN_MARKER, WORK_STEPS_GEMINI_MD_END_MARKER)
  };
}

/**
 * 幂等写入或更新 ~/.gemini/GEMINI.md 的实时工作步骤简体中文规则块（完整保留 ANTI-SILENCE-NUDGE 与用户其余规则）
 */
function upsertWorkStepsGeminiMd(geminiMdPath, platform = process.platform) {
  const guard = createGeminiMdGuard(geminiMdPath, platform);
  guard.assertSafe(guard.resolvedMdPath);
  fs.mkdirSync(guard.resolvedParent, { recursive: true });
  const now = guard.assertSafe(guard.resolvedMdPath);
  Object.assign(guard.rootCheck, now);

  const existed = Boolean(lstatIfPresent(guard.resolvedMdPath));
  const originalRaw = existed ? fs.readFileSync(guard.resolvedMdPath, 'utf8') : '';
  const working = stripMarkedBlock(originalRaw, WORK_STEPS_GEMINI_MD_BEGIN_MARKER, WORK_STEPS_GEMINI_MD_END_MARKER).text;
  const trimmedBody = working.replace(/\r\n/g, '\n').replace(/\n+$/g, '');
  const nextRaw = trimmedBody
    ? `${trimmedBody}\n\n${CHINESE_WORK_STEPS_GEMINI_BLOCK}\n`
    : `${CHINESE_WORK_STEPS_GEMINI_BLOCK}\n`;

  const changed = !existed || originalRaw.replace(/\r\n/g, '\n') !== nextRaw;
  if (changed) {
    writeFileAtomic(guard.resolvedMdPath, nextRaw, undefined, guard.assertSafe);
  }
  return { changed, managed: true, path: geminiMdPath };
}

/**
 * 精准移除 ~/.gemini/GEMINI.md 的实时工作步骤简体中文规则块（绝不触碰其余规则）
 */
function removeWorkStepsGeminiMd(geminiMdPath, platform = process.platform) {
  const guard = createGeminiMdGuard(geminiMdPath, platform);
  guard.assertSafe(guard.resolvedMdPath);
  const st = lstatIfPresent(guard.resolvedMdPath);
  if (!st) return { changed: false, managed: false, path: geminiMdPath };
  const originalRaw = fs.readFileSync(guard.resolvedMdPath, 'utf8');
  const stripped = stripMarkedBlock(originalRaw, WORK_STEPS_GEMINI_MD_BEGIN_MARKER, WORK_STEPS_GEMINI_MD_END_MARKER);
  if (!stripped.removed) return { changed: false, managed: false, path: geminiMdPath };
  if (!stripped.text) {
    guard.assertSafe(guard.resolvedMdPath);
    fs.unlinkSync(guard.resolvedMdPath);
  } else {
    writeFileAtomic(guard.resolvedMdPath, stripped.text, undefined, guard.assertSafe);
  }
  return { changed: true, managed: false, path: geminiMdPath };
}

/**
 * 异步同步 GEMINI.md 中的实时工作步骤简体中文规则（渲染层调用时先经 sanitizeRehydrateRendererOptions 过滤路径参数）
 */
async function syncWorkStepsGeminiRuleAsync(payload = {}) {
  const opts = payload && typeof payload === 'object' ? payload : {};
  const enabled = opts.enabled === true;
  const platform = opts.platform || process.platform;
  const geminiMdPath = resolveGeminiMdPath(opts);
  try {
    const res = enabled
      ? upsertWorkStepsGeminiMd(geminiMdPath, platform)
      : removeWorkStepsGeminiMd(geminiMdPath, platform);
    const inspected = inspectWorkStepsGeminiMd(geminiMdPath, platform);
    return {
      ok: true,
      enabled,
      changed: Boolean(res.changed),
      managed: Boolean(inspected.managed),
      exists: Boolean(inspected.exists)
    };
  } catch (err) {
    return {
      ok: false,
      enabled,
      errorKey: err?.errorKey || null,
      error: err?.message || 'sync_work_steps_rule_failed'
    };
  }
}

function readAntiSilenceModuleState(options = {}) {
  const cfg = loadModulesConfig(getRehydrateCfgOpts(options));
  const state = {
    enabled: false,
    managed: false,
    adoptedExternalBackup: false,
    adoptedExternalGeminiMdBackup: false,
    lastUpdated: null,
    ...(cfg?.modules?.antiSilenceNudge || {})
  };
  Object.defineProperties(state, {
    _configCorrupted: { value: Boolean(cfg?.__configCorrupted), enumerable: false },
    _configError: { value: cfg?.__configError || null, enumerable: false }
  });
  return state;
}

function writeAntiSilenceModuleState(patch, options = {}) {
  const cfgOpts = getRehydrateCfgOpts(options);
  const cfg = loadModulesConfig(cfgOpts);
  if (cfg && cfg.__configCorrupted) {
    throw new Error(CORRUPT_MODULES_CFG_ERR);
  }
  if (!cfg.modules) cfg.modules = {};
  const prevEntry = cfg.modules.antiSilenceNudge && typeof cfg.modules.antiSilenceNudge === 'object'
    ? cfg.modules.antiSilenceNudge
    : null;
  const candidate = {
    enabled: false,
    managed: false,
    adoptedExternalBackup: false,
    adoptedExternalGeminiMdBackup: false,
    ...(prevEntry || {}),
    ...patch
  };
  const cfgPath = getModulesConfigPath(cfgOpts);
  const forceWrite = Boolean(options && options.forceWrite === true);
  const unchangedPayload = Boolean(
    !forceWrite &&
    prevEntry &&
    fs.existsSync(cfgPath) &&
    areRehydrateStatePayloadsEqual(prevEntry, candidate)
  );
  if (unchangedPayload) {
    const res = writeRehydrateStateJsonSync(cfgPath, cfg, {
      storage: options._storage || storage
    });
    if (!res.ok) {
      throw new Error(`保存模块配置失败 (${res.phase || 'write'}): ${res.error || '未知错误'}`);
    }
    return;
  }
  cfg.modules.antiSilenceNudge = {
    ...candidate,
    lastUpdated: new Date().toISOString()
  };
  if (options && options._storage) {
    const res = writeRehydrateStateJsonSync(cfgPath, cfg, {
      storage: options._storage,
      forceWrite: true
    });
    if (!res.ok) {
      throw new Error(`保存模块配置失败 (${res.phase || 'write'}): ${res.error || '未知错误'}`);
    }
    return;
  }
  saveModulesConfig(cfg, cfgOpts);
  rehydrateWriteStats.writes += 1;
  invalidateRehydrateCachePath(cfgPath);
}

function buildAntiSilenceNudgeStatus(options = {}, pyInfo) {
  const platform = options.platform || process.platform;
  const configDir = resolveGeminiConfigDir(options);
  const paths = createHookPaths(configDir, NUDGE_SCRIPT_FILENAME, platform);
  const { rootCheck, hooksDir, hooksJsonPath, deployedScriptPath } = paths;
  const bundled = resolveBundledAntiSilenceScript(options);
  const geminiMdPath = resolveGeminiMdPath(options);
  const geminiMdInfo = inspectAntiSilenceGeminiMd(geminiMdPath, platform);

  const hooksRead = readHooksJsonSafe(hooksJsonPath, [hooksDir, deployedScriptPath], rootCheck, platform);
  const modState = readAntiSilenceModuleState(options);
  const modulesConfigValid = !modState._configCorrupted;

  let hookRegistered = false;
  let hookEnabled = false;
  let currentCommand = null;
  if (
    hooksRead.valid &&
    hooksRead.data[NUDGE_HOOK_NAME] &&
    typeof hooksRead.data[NUDGE_HOOK_NAME] === 'object' &&
    !Array.isArray(hooksRead.data[NUDGE_HOOK_NAME])
  ) {
    const entry = hooksRead.data[NUDGE_HOOK_NAME];
    const preInv = Array.isArray(entry.PreInvocation) ? entry.PreInvocation : [];
    const matched = preInv.find(
      h => h && typeof h === 'object' && typeof h.command === 'string' && h.command.includes(NUDGE_SCRIPT_FILENAME)
    );
    if (matched) {
      hookRegistered = true;
      hookEnabled = entry.enabled !== false;
      currentCommand = matched.command;
    }
  }

  let scriptInstalled = false;
  let scriptMatchesBundled = false;
  if (
    rootCheck.ok &&
    !hasUnsafeChildPath([hooksDir, deployedScriptPath], rootCheck.resolvedConfigDir, platform) &&
    fs.existsSync(deployedScriptPath)
  ) {
    try {
      const st = fs.statSync(deployedScriptPath);
      if (st.isFile()) {
        scriptInstalled = true;
        const deployedSha256 = sha256Buffer(fs.readFileSync(deployedScriptPath));
        scriptMatchesBundled = Boolean(bundled.sha256 && deployedSha256 === bundled.sha256);
      }
    } catch {}
  }

  let externalBakExists = false;
  if (
    rootCheck.ok &&
    !hasUnsafeChildPath([hooksDir, paths.externalBak], rootCheck.resolvedConfigDir, platform) &&
    fs.existsSync(paths.externalBak)
  ) {
    try {
      externalBakExists = fs.statSync(paths.externalBak).isFile();
    } catch {}
  }

  const pythonReady = Boolean(pyInfo && pyInfo.ok);
  const native = loadNativeBin();
  const rt = resolveHookRuntime(options, pyInfo, native ? native.CAP_NUDGE : 'hook.silent-nudge.v1', bundled);
  const runtime = currentCommand ? (isNativeHookCommand(currentCommand) ? 'native' : 'python') : null;
  const binCheck = inspectDeployedNativeBinary(paths, configDir, currentCommand, platform);
  const runtimeReady = Boolean(rt.nativeReady || pythonReady);
  let status = 'not_installed';
  let errorKey = null;
  let error = null;

  if (!hooksRead.valid) {
    status = 'corrupt_hooks_json';
    errorKey = hooksRead.errorKey;
    error = hooksRead.error;
  } else if (!geminiMdInfo.safe) {
    status = 'corrupt_hooks_json';
    errorKey = 'rehydrate.err.symlinkBlocked';
    error = '检测到 GEMINI.md 或所在目录为符号链接，出于安全考虑已中止读写';
  } else if (hookRegistered && hookEnabled) {
    if (!scriptInstalled) {
      status = 'broken';
      errorKey = 'nudge.err.missingScript';
      error = 'hooks.json 已注册 silent-turn-nudge，但缺失脚本文件 silent_turn_nudge.py';
    } else if (runtime === 'native' && !binCheck.nativeBinaryOk) {
      status = 'broken';
      errorKey = 'rehydrate.err.missingNativeBinary';
      error = 'hooks.json 已注册原生引擎命令，但缺失对应原生二进制副本或哈希校验不通过';
    } else if (runtime === 'python' && !pythonReady) {
      status = 'broken';
      errorKey = 'rehydrate.err.noPython310';
      error = '未检测到 Python 3.10+ 运行环境，Hook 将无法执行';
    } else {
      status = 'enabled';
    }
  } else if (hookRegistered && !hookEnabled) {
    status = 'disabled';
  }
  if (!modulesConfigValid && !errorKey) {
    errorKey = 'rehydrate.err.corruptModulesJson';
    error = CORRUPT_MODULES_CFG_ERR;
  }

  return {
    supported: true,
    enabled: status === 'enabled',
    status,
    hookName: NUDGE_HOOK_NAME,
    hookRegistered,
    hookEnabled,
    scriptInstalled,
    scriptMatchesBundled,
    bundledAvailable: Boolean(bundled.path),
    bundledScriptPath: bundled.path,
    configDir,
    hooksJsonPath: path.join(configDir, 'hooks.json'),
    hooksFileExists: hooksRead.exists,
    hooksFileValid: hooksRead.valid,
    modulesConfigValid,
    deployedScriptPath: paths.logicalScriptPath,
    geminiMdPath,
    geminiMdManaged: geminiMdInfo.managed,
    externalGeminiMdConflict: geminiMdInfo.hasExternalBlock,
    adoptedExternalBackup: Boolean(modState.adoptedExternalBackup || externalBakExists),
    externalBackupPath: externalBakExists ? paths.logicalExternalBak : null,
    adoptedExternalGeminiMdBackup: Boolean(modState.adoptedExternalGeminiMdBackup || geminiMdInfo.externalBackupExists),
    externalGeminiMdBackupPath: geminiMdInfo.externalBackupPath,
    pythonReady,
    pythonVersion: pyInfo?.version || null,
    pythonCommand: pyInfo?.command || null,
    runtime,
    runtimeReady,
    nativeReady: Boolean(rt.nativeReady),
    nativeVersion: rt.inst?.info?.engineVersion || null,
    nativeProductVersion: rt.inst?.info?.productVersion || null,
    nativeBinaryPath: binCheck.nativeBinaryPath,
    nativeBinaryOk: binCheck.nativeBinaryOk,
    nativeDisabledReason: rt.nativeReady ? null : rt.nativeDisabledReason,
    command: currentCommand,
    errorKey,
    error
  };
}

function getAntiSilenceNudgeStatus(options = {}) {
  const pyInfo = resolvePython310(options);
  return buildAntiSilenceNudgeStatus(options, pyInfo);
}

async function getAntiSilenceNudgeStatusAsync(options = {}) {
  const pyInfo = await resolvePython310Async(options);
  return buildAntiSilenceNudgeStatus(options, pyInfo);
}

function executeApplyAntiSilenceNudge(options, pyInfo) {
  const platform = options.platform || process.platform;
  const configDir = resolveGeminiConfigDir(options);
  const paths = createHookPaths(configDir, NUDGE_SCRIPT_FILENAME, platform);
  const { rootCheck, hooksDir, hooksJsonPath, deployedScriptPath } = paths;
  const geminiMdPath = resolveGeminiMdPath(options);
  const result = data => ({ ...data, status: buildAntiSilenceNudgeStatus(options, pyInfo) });

  const hooksRead = readHooksJsonSafe(hooksJsonPath, [hooksDir, deployedScriptPath], rootCheck, platform);
  if (!hooksRead.valid) return result({ ok: false, errorKey: hooksRead.errorKey, error: hooksRead.error });

  const modState = readAntiSilenceModuleState(options);
  if (modState._configCorrupted) {
    return result({ ok: false, errorKey: 'rehydrate.err.corruptModulesJson', error: CORRUPT_MODULES_CFG_ERR });
  }

  const bundled = resolveBundledAntiSilenceScript(options);
  if (!bundled.path || bundled.content === null) {
    return result({
      ok: false,
      errorKey: 'nudge.err.missingBundledScript',
      error: '未找到随包附带的 silent_turn_nudge.py 脚本文件'
    });
  }

  const native = loadNativeBin();
  const rt = resolveHookRuntime(options, pyInfo, native ? native.CAP_NUDGE : 'hook.silent-nudge.v1', bundled);
  if (!rt.kind) {
    return result({
      ok: false,
      errorKey: 'rehydrate.err.noPython310',
      error: '未检测到 Python 3.10+ 运行环境，请安装 Python 3.10 或更高版本后再启用防静默进度汇报 Hook'
    });
  }

  try {
    paths.assertSafe(hooksDir, deployedScriptPath, paths.externalBak);
    const existing = paths.readScript();
    const scriptChanged = !existing || sha256Buffer(existing) !== bundled.sha256;
    const isDifferentExternal = Boolean(existing && sha256Buffer(existing) !== bundled.sha256);

    paths.ensureHooksDir();
    let adoptedExternalBackup = false;
    let externalBackupPath = null;
    if (isDifferentExternal) {
      paths.write(paths.externalBak, existing);
      adoptedExternalBackup = true;
      externalBackupPath = paths.logicalExternalBak;
    }
    if (scriptChanged) {
      paths.write(deployedScriptPath, bundled.content, 0o755);
    }

    const verifiedSha = sha256Buffer(paths.readScript());
    if (verifiedSha !== bundled.sha256) {
      throw new Error('部署的 silent_turn_nudge.py SHA-256 校验失败');
    }

    let usedNative = false;
    let deployedNativeSha = null;
    let keepNativeName = null;
    let targetCmd = null;

    if (rt.kind === 'native' && rt.inst && rt.inst.path) {
      const binBuf = fs.readFileSync(rt.inst.path);
      const binSha = sha256Buffer(binBuf);
      const ext = platform === 'win32' ? '.exe' : '';
      const binName = `${NATIVE_HOOK_PREFIX.nudge}${binSha.slice(0, 12)}${ext}`;
      const targetBin = path.join(paths.hooksDir, binName);
      const logicalBin = path.join(configDir, 'hooks', binName);
      const candCmd = buildNativeHookCommand(logicalBin, 'silent-nudge', paths.logicalScriptPath, platform);

      if (candCmd) {
        paths.assertSafe(targetBin);
        const curBinStat = lstatIfPresent(targetBin);
        const needBinWrite = !curBinStat || sha256Buffer(fs.readFileSync(targetBin)) !== binSha;
        if (needBinWrite) {
          paths.write(targetBin, binBuf, 0o755);
        }
        const verifiedBinSha = sha256Buffer(fs.readFileSync(targetBin));
        if (verifiedBinSha !== binSha) {
          throw new Error('部署的原生防静默二进制 SHA-256 校验失败');
        }
        const probe = probeDeployedHookBinary(targetBin, options);
        if (probe.ok) {
          usedNative = true;
          deployedNativeSha = binSha;
          keepNativeName = binName;
          targetCmd = candCmd;
        } else if (!pyInfo || !pyInfo.ok) {
          return result({
            ok: false,
            errorKey: 'rehydrate.err.nativeProbeFailed',
            error: '原生防静默引擎探测失败，可能受到系统安全策略拦截，请安装 Python 3.10+ 或放行该程序后重试'
          });
        }
      } else if (!pyInfo || !pyInfo.ok) {
        return result({
          ok: false,
          errorKey: 'rehydrate.err.noPython310',
          error: '配置目录路径包含无法安全传入原生命令的特殊字符，且未检测到 Python 3.10+ 运行环境'
        });
      }
    }

    if (!targetCmd) {
      targetCmd = buildHookCommand(pyInfo.command, paths.logicalScriptPath, platform);
    }

    const hooksObj = { ...hooksRead.data };
    const nextEntry = {
      enabled: true,
      PreInvocation: [
        {
          type: 'command',
          command: targetCmd,
          timeout: 5
        }
      ]
    };
    const hookChanged = JSON.stringify(hooksObj[NUDGE_HOOK_NAME]) !== JSON.stringify(nextEntry);
    if (hookChanged || !hooksRead.exists) {
      hooksObj[NUDGE_HOOK_NAME] = nextEntry;
      paths.write(hooksJsonPath, JSON.stringify(hooksObj, null, 2) + '\n');
    }

    if (usedNative && keepNativeName) {
      gcNativeHookBinaries(paths, 'nudge', keepNativeName);
    }

    const mdRes = upsertAntiSilenceGeminiMd(geminiMdPath, platform);

    writeAntiSilenceModuleState({
      enabled: true,
      managed: true,
      runtime: usedNative ? 'native' : 'python',
      nativeSha256: usedNative ? deployedNativeSha : null,
      adoptedExternalBackup: Boolean(modState.adoptedExternalBackup || adoptedExternalBackup),
      adoptedExternalGeminiMdBackup: Boolean(modState.adoptedExternalGeminiMdBackup || mdRes.adoptedExternalGeminiMdBackup)
    }, options);

    return result({
      ok: true,
      changed: Boolean(scriptChanged || hookChanged || mdRes.changed || !hooksRead.exists || modState.enabled !== true),
      adoptedExternalBackup,
      externalBackupPath,
      adoptedExternalGeminiMdBackup: mdRes.adoptedExternalGeminiMdBackup,
      externalGeminiMdBackupPath: mdRes.externalGeminiMdBackupPath
    });
  } catch (err) {
    return result({ ok: false, errorKey: err.errorKey, error: err.message });
  }
}

function applyAntiSilenceNudge(options = {}) {
  const pyInfo = resolvePython310(options);
  return executeApplyAntiSilenceNudge(options, pyInfo);
}

async function applyAntiSilenceNudgeAsync(options = {}) {
  const pyInfo = await resolvePython310Async(options);
  return executeApplyAntiSilenceNudge(options, pyInfo);
}

function executeDisableAntiSilenceNudge(options, pyInfo) {
  const platform = options.platform || process.platform;
  const configDir = resolveGeminiConfigDir(options);
  const paths = createHookPaths(configDir, NUDGE_SCRIPT_FILENAME, platform);
  const { rootCheck, hooksDir, hooksJsonPath, deployedScriptPath } = paths;
  const geminiMdPath = resolveGeminiMdPath(options);
  const result = data => ({ ...data, status: buildAntiSilenceNudgeStatus(options, pyInfo) });

  const hooksRead = readHooksJsonSafe(hooksJsonPath, [hooksDir, deployedScriptPath], rootCheck, platform);
  if (!hooksRead.valid) return result({ ok: false, errorKey: hooksRead.errorKey, error: hooksRead.error });

  const modState = readAntiSilenceModuleState(options);
  if (modState._configCorrupted) {
    return result({ ok: false, errorKey: 'rehydrate.err.corruptModulesJson', error: CORRUPT_MODULES_CFG_ERR });
  }

  try {
    paths.assertSafe(hooksDir, deployedScriptPath);
    let changed = false;

    if (hooksRead.exists && Object.prototype.hasOwnProperty.call(hooksRead.data, NUDGE_HOOK_NAME)) {
      const hooksObj = { ...hooksRead.data };
      delete hooksObj[NUDGE_HOOK_NAME];
      paths.write(hooksJsonPath, JSON.stringify(hooksObj, null, 2) + '\n');
      changed = true;
    }

    const existingScript = paths.readScript();
    if (existingScript !== null) {
      paths.remove(deployedScriptPath);
      changed = true;
    }

    const gcRes = gcNativeHookBinaries(paths, 'nudge', null);
    if (gcRes.removed.length > 0 || gcRes.trashed.length > 0) {
      changed = true;
    }

    const mdRes = removeAntiSilenceGeminiMd(geminiMdPath, platform);
    if (mdRes.changed) changed = true;

    writeAntiSilenceModuleState({
      enabled: false,
      managed: false,
      runtime: null,
      nativeSha256: null
    }, options);

    return result({ ok: true, changed });
  } catch (err) {
    return result({ ok: false, errorKey: err.errorKey, error: err.message });
  }
}

function disableAntiSilenceNudge(options = {}) {
  const pyInfo = options && options.skipPythonProbe === true
    ? { ok: false, command: null, executable: null, version: null }
    : resolvePython310(options);
  return executeDisableAntiSilenceNudge(options, pyInfo);
}

async function disableAntiSilenceNudgeAsync(options = {}) {
  const pyInfo = options && options.skipPythonProbe === true
    ? { ok: false, command: null, executable: null, version: null }
    : await resolvePython310Async(options);
  return executeDisableAntiSilenceNudge(options, pyInfo);
}

/**
 * 单行隔离容错解析 JSONL 文本：任意损坏、截断或非对象脏行均单独跳过，不中断整场回水。
 */
function parseJsonlLinesTolerant(text, options = {}) {
  const requireObject = options.requireObject !== false;
  const maxRecords = Number.isFinite(Number(options.maxRecords)) && Number(options.maxRecords) > 0
    ? Math.floor(Number(options.maxRecords))
    : DEFAULT_REHYDRATE_MAX_RECORDS;
  const keepTail = options.keepTail !== false;
  const raw = typeof text === 'string' ? text : '';
  const lines = raw ? raw.split(/\r?\n/) : [];
  const records = [];
  const corruptSamples = [];
  let totalLines = 0;
  let validLines = 0;
  let corruptLines = 0;

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    totalLines += 1;
    try {
      const parsed = JSON.parse(trimmed);
      if (requireObject && (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))) {
        corruptLines += 1;
        if (corruptSamples.length < 20) corruptSamples.push({ lineNumber: i + 1, reason: 'non_object_json' });
        continue;
      }
      validLines += 1;
      if (keepTail) {
        records.push(parsed);
        if (records.length > maxRecords * 2) {
          records.splice(0, records.length - maxRecords);
        }
      } else if (records.length < maxRecords) {
        records.push(parsed);
      }
    } catch (err) {
      corruptLines += 1;
      if (corruptSamples.length < 20) {
        corruptSamples.push({
          lineNumber: i + 1,
          reason: String(err?.message || 'json_parse_error').slice(0, 120)
        });
      }
    }
  }

  const finalRecords = keepTail && records.length > maxRecords
    ? records.slice(records.length - maxRecords)
    : records;

  return {
    records: finalRecords,
    stats: {
      totalLines,
      validLines,
      corruptLines,
      corruptSamples
    }
  };
}

/**
 * 大文件流式有界 JSONL 扫描器：
 * - 基于 fs.openSync / fs.readSync + finally fs.closeSync(fd) 固定缓冲区逐块读取；
 * - 支持 tail（默认尾部有界窗口）与 head 模式，自动对齐多字节 UTF-8 截断边界与超长行隔离；
 * - 单行 JSON 损坏或截断时自动跳过，保证回水链路稳定完成。
 */
function scanTranscriptJsonlBounded(filePath, options = {}) {
  const fsImpl = options.fs || fs;
  const mode = options.mode === 'head' ? 'head' : 'tail';
  const maxBytes = Number.isFinite(Number(options.maxBytes)) && Number(options.maxBytes) > 0
    ? Math.floor(Number(options.maxBytes))
    : DEFAULT_REHYDRATE_SCAN_MAX_BYTES;
  const chunkBytes = Math.min(
    maxBytes,
    Number.isFinite(Number(options.chunkBytes)) && Number(options.chunkBytes) > 0
      ? Math.floor(Number(options.chunkBytes))
      : DEFAULT_REHYDRATE_SCAN_CHUNK_BYTES
  );
  const maxLineBytes = Number.isFinite(Number(options.maxLineBytes)) && Number(options.maxLineBytes) > 0
    ? Math.floor(Number(options.maxLineBytes))
    : DEFAULT_REHYDRATE_MAX_LINE_BYTES;
  const maxRecords = Number.isFinite(Number(options.maxRecords)) && Number(options.maxRecords) > 0
    ? Math.floor(Number(options.maxRecords))
    : DEFAULT_REHYDRATE_MAX_RECORDS;
  const requireObject = options.requireObject !== false;

  const emptyStats = {
    totalLines: 0,
    validLines: 0,
    corruptLines: 0,
    droppedPartialHead: false,
    droppedPartialTail: false,
    skippedOversizedLines: 0,
    mtimeMs: 0
  };

  let fd;
  try {
    fd = fsImpl.openSync(filePath, 'r');
  } catch (err) {
    return {
      ok: false,
      error: String(err?.message || err || 'open_failed'),
      mode,
      fileSize: 0,
      scannedBytes: 0,
      startOffset: 0,
      truncated: false,
      records: [],
      stats: emptyStats
    };
  }

  try {
    const stat = fsImpl.fstatSync(fd);
    const fileSize = Number(stat?.size || 0);
    const mtimeMs = Number(stat?.mtimeMs || 0);
    if (!stat || !stat.isFile() || fileSize <= 0) {
      return {
        ok: true,
        mode,
        fileSize: Math.max(0, fileSize),
        scannedBytes: 0,
        startOffset: 0,
        truncated: false,
        records: [],
        stats: { ...emptyStats, mtimeMs }
      };
    }

    const bytesToScan = Math.min(fileSize, maxBytes);
    const startOffset = mode === 'tail' ? (fileSize - bytesToScan) : 0;
    const truncated = bytesToScan < fileSize;
    const endOffset = startOffset + bytesToScan;
    const buf = Buffer.allocUnsafe(Math.min(chunkBytes, bytesToScan));
    const decoder = new StringDecoder('utf8');

    const records = [];
    let totalLines = 0;
    let validLines = 0;
    let corruptLines = 0;
    let skippedOversizedLines = 0;
    let droppedPartialHead = false;
    let droppedPartialTail = false;

    let needDropFirstLine = mode === 'tail' && startOffset > 0;
    let firstChunk = true;
    let skippingOversized = false;
    let carry = '';
    let pos = startOffset;
    let scannedBytes = 0;
    let lastByteWasNewline = true;

    const consumeCompleteLine = (rawLine, isFinalRemainder = false) => {
      if (needDropFirstLine) {
        needDropFirstLine = false;
        droppedPartialHead = true;
        return;
      }
      const trimmed = rawLine.trim();
      if (!trimmed) return;
      totalLines += 1;
      try {
        const parsed = JSON.parse(trimmed);
        if (requireObject && (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))) {
          corruptLines += 1;
          if (isFinalRemainder) droppedPartialTail = true;
          return;
        }
        validLines += 1;
        if (mode === 'tail') {
          records.push(parsed);
          if (records.length > maxRecords * 2) {
            records.splice(0, records.length - maxRecords);
          }
        } else if (records.length < maxRecords) {
          records.push(parsed);
        }
      } catch {
        corruptLines += 1;
        if (isFinalRemainder && (!lastByteWasNewline || (mode === 'head' && truncated))) {
          droppedPartialTail = true;
        }
      }
    };

    while (pos < endOffset) {
      const toRead = Math.min(buf.length, endOffset - pos);
      const n = fsImpl.readSync(fd, buf, 0, toRead, pos);
      if (!n || n <= 0) break;
      pos += n;
      scannedBytes += n;
      lastByteWasNewline = buf[n - 1] === 0x0A || buf[n - 1] === 0x0D;

      let sliceStart = 0;
      if (firstChunk && startOffset > 0) {
        const maxSkip = Math.min(n, 4);
        while (sliceStart < maxSkip && (buf[sliceStart] & 0xC0) === 0x80) {
          sliceStart += 1;
        }
      }
      firstChunk = false;

      const textChunk = decoder.write(buf.subarray(sliceStart, n));
      if (!textChunk) continue;

      let cursor = 0;
      while (cursor < textChunk.length) {
        const nlIdx = textChunk.indexOf('\n', cursor);
        if (nlIdx === -1) {
          if (!skippingOversized) {
            const tailPart = textChunk.slice(cursor);
            if (carry.length + tailPart.length > maxLineBytes) {
              carry = '';
              skippingOversized = true;
              skippedOversizedLines += 1;
              if (needDropFirstLine) {
                needDropFirstLine = false;
                droppedPartialHead = true;
              }
            } else {
              carry += tailPart;
            }
          }
          break;
        }

        if (skippingOversized) {
          skippingOversized = false;
          carry = '';
          cursor = nlIdx + 1;
          continue;
        }

        const seg = textChunk.slice(cursor, nlIdx);
        cursor = nlIdx + 1;
        if (carry.length + seg.length > maxLineBytes) {
          carry = '';
          skippedOversizedLines += 1;
          if (needDropFirstLine) {
            needDropFirstLine = false;
            droppedPartialHead = true;
          }
          continue;
        }

        const fullLine = carry ? (carry + seg) : seg;
        carry = '';
        consumeCompleteLine(fullLine, false);
        if (mode === 'head' && records.length >= maxRecords) {
          pos = endOffset;
          break;
        }
      }
    }

    const flushed = decoder.end();
    if (!skippingOversized && (carry || flushed)) {
      const rem = carry + flushed;
      if (rem.length > maxLineBytes) {
        skippedOversizedLines += 1;
      } else if (rem.trim()) {
        consumeCompleteLine(rem, true);
      }
    }

    const finalRecords = mode === 'tail' && records.length > maxRecords
      ? records.slice(records.length - maxRecords)
      : records;

    return {
      ok: true,
      mode,
      fileSize,
      scannedBytes,
      startOffset,
      truncated,
      records: finalRecords,
      stats: {
        totalLines,
        validLines,
        corruptLines,
        droppedPartialHead,
        droppedPartialTail,
        skippedOversizedLines,
        mtimeMs
      }
    };
  } catch (err) {
    return {
      ok: false,
      error: String(err?.message || err || 'scan_failed'),
      mode,
      fileSize: 0,
      scannedBytes: 0,
      startOffset: 0,
      truncated: false,
      records: [],
      stats: emptyStats
    };
  } finally {
    fsImpl.closeSync(fd);
  }
}

/**
 * 基于流式有界容错扫描从会话 JSONL 提取回水恢复上下文，坏行与截断行自动隔离。
 * 文件未变化且未注入自定义 fs 时，按规范化路径 + (mtimeMs, size) 命中容量 64 的 LRU 缓存并返回深拷贝。
 */
function extractRehydrateContextFromJsonl(filePath, options = {}) {
  const fsImpl = options.fs || fs;
  const platform = options.platform || process.platform;
  const mode = options.mode === 'head' ? 'head' : 'tail';
  const maxBytes = Number.isFinite(Number(options.maxBytes)) && Number(options.maxBytes) > 0
    ? Math.floor(Number(options.maxBytes))
    : DEFAULT_REHYDRATE_SCAN_MAX_BYTES;
  const chunkBytes = Math.min(
    maxBytes,
    Number.isFinite(Number(options.chunkBytes)) && Number(options.chunkBytes) > 0
      ? Math.floor(Number(options.chunkBytes))
      : DEFAULT_REHYDRATE_SCAN_CHUNK_BYTES
  );
  const maxLineBytes = Number.isFinite(Number(options.maxLineBytes)) && Number(options.maxLineBytes) > 0
    ? Math.floor(Number(options.maxLineBytes))
    : DEFAULT_REHYDRATE_MAX_LINE_BYTES;
  const maxRecords = Number.isFinite(Number(options.maxRecords)) && Number(options.maxRecords) > 0
    ? Math.floor(Number(options.maxRecords))
    : DEFAULT_REHYDRATE_MAX_RECORDS;
  const requireObject = options.requireObject !== false;
  const maxPrompts = Number.isFinite(Number(options.maxPrompts)) && Number(options.maxPrompts) > 0
    ? Math.floor(Number(options.maxPrompts))
    : 8;
  const maxCheckpoints = Number.isFinite(Number(options.maxCheckpoints)) && Number(options.maxCheckpoints) > 0
    ? Math.floor(Number(options.maxCheckpoints))
    : 5;

  const canCache = (fsImpl === fs || options.allowCustomFsCache === true) &&
    typeof filePath === 'string' && filePath.trim() !== '';
  const bypassCache = !canCache || options.bypassCache === true || options.noCache === true || options.force === true;
  let pathKey = '';
  let summaryKey = '';
  let preStat = null;

  if (!bypassCache) {
    const resolved = path.resolve(filePath);
    pathKey = normalizeRehydrateCachePathKey(resolved, platform);
    summaryKey = JSON.stringify([
      pathKey,
      mode,
      maxBytes,
      chunkBytes,
      maxLineBytes,
      maxRecords,
      maxPrompts,
      maxCheckpoints,
      requireObject
    ]);
    try {
      const st = fsImpl.statSync(resolved);
      if (st && st.isFile()) {
        preStat = st;
        const cached = rehydrateSummaryCache.get(summaryKey);
        if (cached) {
          if (cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
            touchRehydrateLruEntry(rehydrateSummaryCache, summaryKey, cached);
            rehydrateSummaryCacheStats.hits += 1;
            return cloneRehydrateCacheValue(cached.data);
          }
          rehydrateSummaryCache.delete(summaryKey);
          rehydrateSummaryCacheStats.invalidations += 1;
        }
      } else if (rehydrateSummaryCache.delete(summaryKey)) {
        rehydrateSummaryCacheStats.invalidations += 1;
      }
    } catch {
      if (rehydrateSummaryCache.delete(summaryKey)) {
        rehydrateSummaryCacheStats.invalidations += 1;
      }
    }
    rehydrateSummaryCacheStats.misses += 1;
  }

  const scan = scanTranscriptJsonlBounded(filePath, options);
  if (!bypassCache) {
    rehydrateSummaryCacheStats.scans += 1;
  }
  if (!scan.ok) {
    return {
      ok: false,
      error: scan.error,
      recovered: false,
      conversationId: null,
      forkFrom: null,
      recentUserPrompts: [],
      recentCheckpoints: [],
      records: [],
      stats: scan.stats
    };
  }

  let conversationId = null;
  let forkFrom = null;
  const recentUserPrompts = [];
  const recentCheckpoints = [];

  for (const rec of scan.records) {
    if (!rec || typeof rec !== 'object') continue;
    if (!conversationId && typeof (rec.conversationId || rec.conversation_id || rec.sessionId) === 'string') {
      conversationId = String(rec.conversationId || rec.conversation_id || rec.sessionId).trim() || null;
    }
    if (!forkFrom && typeof (rec.forkFrom || rec.fork_from || rec.parentConversationId) === 'string') {
      forkFrom = String(rec.forkFrom || rec.fork_from || rec.parentConversationId).trim() || null;
    }
    const role = String(rec.role || rec.type || '').toLowerCase();
    const content = typeof rec.content === 'string'
      ? rec.content.trim()
      : (typeof rec.text === 'string' ? rec.text.trim() : (typeof rec.summary === 'string' ? rec.summary.trim() : ''));
    if (content) {
      if (role === 'user' || role === 'user_input' || role === 'prompt') {
        recentUserPrompts.push(content.slice(0, 600));
        if (recentUserPrompts.length > maxPrompts) recentUserPrompts.shift();
      } else if (role === 'checkpoint' || role === 'compact_summary' || role === 'summary') {
        recentCheckpoints.push(content.slice(0, 1200));
        if (recentCheckpoints.length > maxCheckpoints) recentCheckpoints.shift();
      }
    }
  }

  const result = {
    ok: true,
    recovered: scan.records.length > 0,
    conversationId,
    forkFrom,
    recentUserPrompts,
    recentCheckpoints,
    records: scan.records,
    fileSize: scan.fileSize,
    scannedBytes: scan.scannedBytes,
    truncated: scan.truncated,
    stats: scan.stats
  };

  if (!bypassCache && summaryKey && preStat) {
    setBoundedRehydrateLruEntry(
      rehydrateSummaryCache,
      summaryKey,
      {
        pathKey,
        mtimeMs: Number.isFinite(scan.stats?.mtimeMs) ? scan.stats.mtimeMs : preStat.mtimeMs,
        size: Number.isFinite(scan.fileSize) ? scan.fileSize : preStat.size,
        data: cloneRehydrateCacheValue(result)
      },
      rehydrateSummaryCacheStats,
      REHYDRATE_METADATA_CACHE_MAX_ENTRIES
    );
  }

  return result;
}

module.exports = {
  HOOK_NAME,
  SCRIPT_FILENAME,
  NUDGE_HOOK_NAME,
  NUDGE_SCRIPT_FILENAME,
  EXTERNAL_BAK_SUFFIX,
  GEMINI_MD_BEGIN_MARKER,
  GEMINI_MD_END_MARKER,
  EXT_GEMINI_MD_BEGIN_MARKER,
  EXT_GEMINI_MD_END_MARKER,
  ANTI_SILENCE_NUDGE_GEMINI_BLOCK,
  WORK_STEPS_GEMINI_MD_BEGIN_MARKER,
  WORK_STEPS_GEMINI_MD_END_MARKER,
  CHINESE_WORK_STEPS_GEMINI_BLOCK,
  REHYDRATE_AUTHOR_INFO,
  sanitizeRehydrateRendererOptions,
  resolveGeminiConfigDir,
  resolveGeminiMdPath,
  lstatIfPresent,
  isSymlinkPath,
  isPathWithinRoot,
  isUnsafeConfigRootTarget,
  commandTargetsScript,
  resolveSafeConfigRoot,
  hasUnsafeChildPath,
  createHookPaths,
  readHooksJsonSafe,
  archiveScriptBackup,
  getManagedPythonDir,
  getPythonEmbedDownloadUrl,
  resolveBundledRehydrateScript,
  resolveBundledAntiSilenceScript,
  resolvePosixCommandInPath,
  clearPythonProbeCache,
  resolvePython310,
  resolvePython310Async,
  installPythonRuntimeAsync,
  buildHookCommand,
  isNativeHookCommand,
  buildNativeHookCommand,
  resolveHookRuntime,
  gcNativeHookBinaries,
  stripMarkedBlock,
  getRehydrateStatus,
  getRehydrateStatusAsync,
  applyRehydrate,
  applyRehydrateAsync,
  disableRehydrate,
  disableRehydrateAsync,
  restoreRehydrate,
  restoreRehydrateAsync,
  getAntiSilenceNudgeStatus,
  getAntiSilenceNudgeStatusAsync,
  applyAntiSilenceNudge,
  applyAntiSilenceNudgeAsync,
  disableAntiSilenceNudge,
  disableAntiSilenceNudgeAsync,
  inspectWorkStepsGeminiMd,
  upsertWorkStepsGeminiMd,
  removeWorkStepsGeminiMd,
  syncWorkStepsGeminiRuleAsync,
  DEFAULT_REHYDRATE_SCAN_MAX_BYTES,
  DEFAULT_REHYDRATE_SCAN_CHUNK_BYTES,
  DEFAULT_REHYDRATE_MAX_LINE_BYTES,
  REHYDRATE_METADATA_CACHE_MAX_ENTRIES,
  readRehydrateJsonCached,
  invalidateRehydrateCachePath,
  writeRehydrateStateJsonSync,
  getRehydrateCacheStats,
  clearRehydrateCacheForTest,
  parseJsonlLinesTolerant,
  scanTranscriptJsonlBounded,
  extractRehydrateContextFromJsonl
};
