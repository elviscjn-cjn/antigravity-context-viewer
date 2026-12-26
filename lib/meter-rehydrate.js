'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const childProcess = require('child_process');
const { StringDecoder } = require('string_decoder');
const { getStateDir, isIsolatedTestPath } = require('./asar-engine');
const storage = require('./meter-storage');
const {
  loadModulesConfig, saveModulesConfig, DEFAULT_CONFIG, getModulesConfigPath, validateModulesSchema, acquireFileLock
} = require('./modules-config');
const { resolveLocalPathSafe, normalizeWinPathForCompare } = require('./meter-file-reveal');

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
const EMPTY_GUARD_SCRIPT_FILENAME = 'empty_response_guard.py';
const LEGACY_BUNDLED_REHYDRATE_SHA256S = Object.freeze([
  'd4b73dabc56900b2f235f35411d4fc944bde625893762c3bbe318add7ca59ab8',
  '30d84cd97126dd99df5053c2d9a5eb9c4389f5c666aab43e231c5c9044ae6f2e',
  'ee2fe7a8a0794595b7ce42ac2f92a55876ac68ed95102357cfced349a6c4ffb8',
  '290ea9544b081cb037dc882d8f2c2a51b8b219880dd42d37ea4ac2aa39568823',
  'd408c5c00bcc11d5fe41f031da45109114d42f2fb319db99a8247195df4e2957',
  'f82a51e31a63ddaf0f3b2484086df3be30abe01d92004065089b80f8c7cd93e0'
]);
const LEGACY_BUNDLED_EMPTY_GUARD_SHA256S = Object.freeze([
  '3ed8cbac477bd2839c38d06123fe60c184cf8c4887c1c2df00278ce825e2a59a',
  '3e3ab7d9cbca6e5f941eec6e89d0532365e440a49c25be7e3d8a7bbac5a0fd08',
  'c5d690b196c9c60c7dc6dffd4497d45ba7f905860b3093de551c2e0d66c27932',
  '78cd06bddaae96932114bcab9ebdc856f22793f07ab71ff3fe2bb12bfd88fe2f'
]);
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
const VISUAL_EXPLAIN_GEMINI_MD_BEGIN_MARKER = '<!-- BEGIN AGY-CONTEXT-VIEWER:VISUAL-EXPLAIN -->';
const VISUAL_EXPLAIN_GEMINI_MD_END_MARKER = '<!-- END AGY-CONTEXT-VIEWER:VISUAL-EXPLAIN -->';
const VISUAL_EXPLAIN_CORE_PACKAGES = Object.freeze(['matplotlib', 'pillow', 'numpy']);
const VISUAL_EXPLAIN_ALLOWED_PACKAGES = Object.freeze(['matplotlib', 'pillow', 'numpy', 'seaborn']);
const VISUAL_EXPLAIN_PACKAGE_IMPORTS = Object.freeze({
  matplotlib: 'matplotlib',
  pillow: 'PIL',
  numpy: 'numpy',
  seaborn: 'seaborn'
});
const VISUAL_EXPLAIN_MANAGED_VENV_MARKER = '.acv-visual-explain-venv.json';
const VISUAL_EXPLAIN_MANAGED_VENV_TAG = 'antigravity-context-viewer';
const VISUAL_EXPLAIN_PYTHON_BASENAME_RE = /^python(?:\d+(?:\.\d+)*)?(?:\.exe)?$/i;
const VISUAL_EXPLAIN_ENV_PROBE_PY = [
  'import glob, importlib.util, json, os, sys, sysconfig',
  'cwd = os.path.normcase(os.path.abspath(os.getcwd()))',
  'sys.path = [p for p in sys.path if p and os.path.normcase(os.path.abspath(p)) != cwd]',
  'def _has(m):',
  '    try:',
  '        return bool(importlib.util.find_spec(m))',
  '    except Exception:',
  '        return False',
  'pkgs = {"matplotlib": _has("matplotlib"), "pillow": _has("PIL"), "numpy": _has("numpy"), "seaborn": _has("seaborn")}',
  'base_prefix = getattr(sys, "base_prefix", sys.prefix)',
  'in_venv = (sys.prefix != base_prefix) or hasattr(sys, "real_prefix")',
  'is_conda = os.path.isdir(os.path.join(sys.prefix, "conda-meta"))',
  'base_is_conda = os.path.isdir(os.path.join(base_prefix, "conda-meta"))',
  'stdlib_dir = sysconfig.get_path("stdlib") or ""',
  'if in_venv:',
  '    ext_managed = os.path.isfile(os.path.join(sys.prefix, "EXTERNALLY-MANAGED"))',
  'else:',
  '    ext_managed = (bool(stdlib_dir) and os.path.isfile(os.path.join(stdlib_dir, "EXTERNALLY-MANAGED"))) or os.path.isfile(os.path.join(sys.prefix, "EXTERNALLY-MANAGED"))',
  'is_uv_venv = False',
  'pyvenv_cfg = os.path.join(sys.prefix, "pyvenv.cfg")',
  'if os.path.isfile(pyvenv_cfg):',
  '    try:',
  '        with open(pyvenv_cfg, "r", encoding="utf-8", errors="ignore") as f:',
  '            is_uv_venv = any(line.strip().lower().startswith(("uv =", "uv=")) for line in f.read(8192).splitlines())',
  '    except Exception:',
  '        pass',
  'exe_dir = os.path.dirname(sys.executable)',
  'is_embeddable = bool(glob.glob(os.path.join(exe_dir, "python*._pth")))',
  'print(json.dumps({"major": sys.version_info[0], "minor": sys.version_info[1], "micro": sys.version_info[2], "version": f"{sys.version_info[0]}.{sys.version_info[1]}.{sys.version_info[2]}", "executable": sys.executable, "prefix": sys.prefix, "basePrefix": base_prefix, "sitePackages": sysconfig.get_path("purelib") or "", "packages": pkgs, "inVenv": bool(in_venv), "isConda": bool(is_conda), "baseIsConda": bool(base_is_conda), "externallyManaged": bool(ext_managed), "hasPip": _has("pip"), "hasVenv": _has("venv"), "hasEnsurepip": _has("ensurepip"), "isEmbeddable": bool(is_embeddable), "isUvVenv": bool(is_uv_venv)}))'
].join('\n');

function buildVisualExplainRuleBlock({
  mode = 'lite',
  hasPython = false,
  pythonPath = '',
  pythonTierLabel = '',
  installedPackages = null
} = {}) {
  const cleanPythonPath = typeof pythonPath === 'string' && !/[\r\n`]|<!--|-->/.test(pythonPath) ? pythonPath.trim() : '';
  const readyPkgs = Array.isArray(installedPackages)
    ? installedPackages.filter(p => VISUAL_EXPLAIN_ALLOWED_PACKAGES.includes(p))
    : [];
  const envLine = (hasPython === true && cleanPythonPath)
    ? `优先调用本机就绪环境（${pythonTierLabel || 'Python 3'}：\`${cleanPythonPath}\`${readyPkgs.length ? '；已装：' + readyPkgs.join('/') : ''}）进行数据计算与绘图。`
    : '';
  const lines = [
    VISUAL_EXPLAIN_GEMINI_MD_BEGIN_MARKER,
    '## 图文辅助讲解',
    '仅在图示有助理解时配图。先给结论，标明单位、来源和假设。',
    '- 对比与决策（选购、预算、理财、房贷、行程方案）可用对照表或条形图，指出取舍。',
    '- 流程与步骤（审批办事、学习路线、备考、操作顺序）可用流程图或时间线，标出分支。',
    '- 趋势与占比（账单、营收、成绩、问卷）只用真实数据，缺数据先询问，不口算编造结果。',
    '- 知识脉络与层级（读书笔记、学科框架、任务分工）可用树状图说明关系。',
    '- 原理与因果（生活、医学、经济、物理科普）可用标注示意图，区分相关性与因果关系。',
    '- 短答、闲聊、翻译润色或要求纯文字时不要配图。避免用简陋的 ASCII 字符框线图敷衍。',
    '优先用自适配浅深色的轻量 HTML/SVG 模板、generative_ui、Mermaid 或表格。不上传隐私数据。',
    '仅链接本次实际生成的本机图片，优先 PNG 或 SVG，每张不超过 20 MiB。将相关图与结论放在同一段，用 Markdown 链接 [图名](file:///实际路径)，路径做 URI 编码。预览折叠或关闭时，文字仍需说明结论。',
    hasPython === true
      ? '有真实数据时优先使用本机 Python 计算并精确绘图，核对结果，缺少绘图库时可输出 SVG。'
      : '未检测到本机 Python，优先使用轻量 SVG 或组件，不擅自安装工具。'
  ];
  if (envLine) lines.push(envLine);
  lines.push(
    mode === 'balanced'
      ? '空间原理、科普示意或演示配图难以用轻量图表表达时，可适度调用生图模型。不可用生图替代精确数据图。'
      : '不主动调用生图模型，除非用户明确要求插画或写实图。',
    VISUAL_EXPLAIN_GEMINI_MD_END_MARKER
  );
  return lines.join('\n');
}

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

function resolveBundledRehydrateScript(options = {}) {
  return resolveBundledScriptByName(SCRIPT_FILENAME, options);
}

function resolveBundledEmptyGuardScript(options = {}) {
  const guardOpts = options && typeof options.bundledEmptyGuardScriptPath === 'string' && options.bundledEmptyGuardScriptPath.trim()
    ? { ...options, bundledScriptPath: options.bundledEmptyGuardScriptPath }
    : options;
  return resolveBundledScriptByName(EMPTY_GUARD_SCRIPT_FILENAME, guardOpts);
}

function resolveBundledAntiSilenceScript(options = {}) {
  const nudgeOpts = options && typeof options.bundledNudgeScriptPath === 'string' && options.bundledNudgeScriptPath.trim()
    ? { ...options, bundledScriptPath: options.bundledNudgeScriptPath }
    : options;
  return resolveBundledScriptByName(NUDGE_SCRIPT_FILENAME, nudgeOpts);
}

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
    candidates.push({ command: 'python', preferBare: true });
    candidates.push({ command: 'python3', preferBare: true });
    candidates.push({ command: 'py', args: ['-3'], preferBare: false });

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
  const hasExtraArgs = Array.isArray(cand.args) && cand.args.length > 0;
  let command;
  if (hasExtraArgs) {
    command = parsed.executable || resolvedPosix || cand.command;
  } else if (targetPlatform !== 'win32') {
    if (cand.preferBare) {
      command = resolvedPosix || parsed.executable || cand.command;
    } else if (typeof cand.command === 'string' && cand.command.startsWith('/')) {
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
    const probeArgs = [...(Array.isArray(cand.args) ? cand.args : []), '-c', PY_CHECK_CODE];
    try {
      const out = childProcess.execFileSync(probeCmd, probeArgs, {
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
    const probeArgs = [...(Array.isArray(cand.args) ? cand.args : []), '-c', PY_CHECK_CODE];
    const res = await new Promise((resolve) => {
      childProcess.execFile(
        probeCmd,
        probeArgs,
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
        const isCurrentMatch = native.nativeSupports(cap, inst.info, bundledContent);
        const pinnedSha = cap === native.CAP_REHYDRATE && inst.info?.parityPins && typeof inst.info.parityPins[SCRIPT_FILENAME] === 'string'
          ? inst.info.parityPins[SCRIPT_FILENAME].toLowerCase()
          : '';
        const isLegacyOfficialNoPythonFallback = !isCurrentMatch &&
          cap === native.CAP_REHYDRATE &&
          (!pyInfo || !pyInfo.ok) &&
          native.nativeSupports(cap, inst.info) &&
          LEGACY_BUNDLED_REHYDRATE_SHA256S.includes(pinnedSha);
        if (!isCurrentMatch && !isLegacyOfficialNoPythonFallback) {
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
    let realAncestor = fs.realpathSync.native(ancestor);
    if (platform === 'win32' && /^\\\\\?\\[A-Za-z]:\\/.test(realAncestor)) {
      realAncestor = realAncestor.slice(4);
    }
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

    try {
      const proof = verifyLegacy?.();
      const accepted = new Set([
        ...(proof?.sha256 ? [proof.sha256] : []),
        ...(Array.isArray(proof?.acceptedSha256s) ? proof.acceptedSha256s : [])
      ]);
      if (!proof?.registered || accepted.size === 0) return false;
      const current = readScript();
      if (!current || !accepted.has(sha256Buffer(current))) return false;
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
      try {
        assertSafe(deployedScriptPath, prePluginBak);
        const unchanged = (file, before) => {
          const now = fs.lstatSync(file, { bigint: true });
          return before.ino !== 0n && now.ino === before.ino && now.dev === before.dev &&
            now.isFile() && fs.readFileSync(file).equals(script);
        };
        if (unchanged(deployedScriptPath, original) && unchanged(prePluginBak, created)) remove(prePluginBak);
      } catch {  }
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

  function rename(src, dest) {
    assertSafe(src, dest);
    try {
      fs.renameSync(src, dest);
    } catch (err) {
      if (platform === 'win32' && (err.code === 'EEXIST' || err.code === 'EPERM')) {
        assertSafe(src, dest);
        if (lstatIfPresent(dest)) fs.unlinkSync(dest);
        fs.renameSync(src, dest);
      } else {
        throw err;
      }
    }
    invalidateRehydrateCachePath(src, { platform });
    invalidateRehydrateCachePath(dest, { platform });
  }

  return {
    rootCheck, hooksDir, hooksJsonPath, deployedScriptPath, logicalScriptPath, prePluginBak, externalBak, logicalExternalBak,
    matchesBaseline, baselineBinding, captureBaseline, readScript, readBackup, ensureHooksDir, assertSafe, write, remove, rename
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

const HOOKS_LOCK_FILENAME = '.hooks.json.lock';
const DEFAULT_HOOKS_LOCK_TIMEOUT_MS = 10000;
const DEFAULT_HOOKS_LOCK_POLL_MS = 15;
const DEFAULT_HOOKS_LOCK_STALE_MS = 30000;
const hooksInProcessQueues = new Map();

function sleepHooksLockSyncMs(ms) {
  const waitMs = Math.max(1, Math.min(250, Math.floor(Number(ms) || DEFAULT_HOOKS_LOCK_POLL_MS)));
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, waitMs);
  } catch {
    const deadline = Date.now() + waitMs;
    while (Date.now() < deadline) {}
  }
}

function isHooksLockPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  if (pid === process.pid) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return Boolean(err && err.code === 'EPERM');
  }
}

function parseHooksLockPayload(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return {
        pid: Number.isInteger(parsed.pid) ? parsed.pid : Number.parseInt(String(parsed.pid || ''), 10),
        nonce: typeof parsed.nonce === 'string' ? parsed.nonce : null,
        createdAt: Number.isFinite(Number(parsed.createdAt)) ? Number(parsed.createdAt) : 0
      };
    }
  } catch {}
  return null;
}

function tryReclaimStaleHooksLock(lockPath, staleMs) {
  try {
    const stat = lstatIfPresent(lockPath);
    if (!stat || stat.isSymbolicLink() || !stat.isFile()) return false;
    const raw = fs.readFileSync(lockPath, 'utf8');
    const info = parseHooksLockPayload(raw);
    if (info && info.pid === process.pid) return false;
    const deadOwner = Boolean(info && Number.isInteger(info.pid) && info.pid > 0 && !isHooksLockPidAlive(info.pid));
    const ageMs = info && info.createdAt > 0 ? (Date.now() - info.createdAt) : (Date.now() - stat.mtimeMs);
    const expired = ageMs > staleMs;
    if (!deadOwner && !expired) return false;
    const latestStat = lstatIfPresent(lockPath);
    if (!latestStat || latestStat.isSymbolicLink() || !latestStat.isFile()) return false;
    const latestRaw = fs.readFileSync(lockPath, 'utf8');
    if (latestRaw !== raw) return false;
    fs.unlinkSync(lockPath);
    return true;
  } catch {
    return false;
  }
}

function tryCreateHooksLockOnce(lockPath) {
  const nonce = crypto.randomBytes(12).toString('hex');
  const payload = JSON.stringify({
    pid: process.pid,
    nonce,
    createdAt: Date.now()
  }) + '\n';
  const fd = fs.openSync(lockPath, 'wx', 0o600);
  try {
    fs.writeFileSync(fd, payload, 'utf8');
    if (process.platform !== 'win32') {
      try { fs.fchmodSync(fd, 0o600); } catch {}
    }
  } finally {
    fs.closeSync(fd);
  }
  let released = false;
  return {
    lockPath,
    nonce,
    release() {
      if (released) return;
      released = true;
      for (let attempt = 0; attempt < 5; attempt++) {
        try {
          const stat = lstatIfPresent(lockPath);
          if (!stat || stat.isSymbolicLink() || !stat.isFile()) return;
          const info = parseHooksLockPayload(fs.readFileSync(lockPath, 'utf8'));
          if (info && info.nonce && info.nonce !== nonce) return;
          fs.unlinkSync(lockPath);
          return;
        } catch (err) {
          if (err && err.code === 'ENOENT') return;
          if (process.platform === 'win32' && err && (err.code === 'EBUSY' || err.code === 'EPERM') && attempt < 4) {
            sleepHooksLockSyncMs(5);
            continue;
          }
          return;
        }
      }
    }
  };
}

function resolveHooksLockContext(options = {}) {
  const platform = options.platform || process.platform;
  const configDir = resolveGeminiConfigDir(options);
  let rootCheck = resolveSafeConfigRoot(configDir, { platform });
  if (!rootCheck.ok) {
    return { ok: false, skipLock: true, platform, rootCheck };
  }
  let root = rootCheck.resolvedConfigDir || configDir;
  if (!fs.existsSync(root)) {
    if (options._createConfigDirForLock !== true) {
      return { ok: true, skipLock: true, platform, hooksJsonPath: path.join(root, 'hooks.json') };
    }
    fs.mkdirSync(root, { recursive: true });
    rootCheck = resolveSafeConfigRoot(configDir, { platform });
    if (!rootCheck.ok) {
      return { ok: false, skipLock: true, platform, rootCheck };
    }
    root = rootCheck.resolvedConfigDir || configDir;
  }
  const hooksJsonPath = path.join(root, 'hooks.json');
  const lockPath = path.join(root, HOOKS_LOCK_FILENAME);
  if (hasUnsafeChildPath([hooksJsonPath, lockPath], root, platform)) {
    return { ok: false, skipLock: true, platform, unsafe: true };
  }
  const existingLockStat = lstatIfPresent(lockPath);
  if (existingLockStat && (existingLockStat.isSymbolicLink() || !existingLockStat.isFile())) {
    return { ok: false, skipLock: true, platform, unsafe: true };
  }
  const timeoutMs = Number.isFinite(Number(options._hooksLockTimeoutMs)) && Number(options._hooksLockTimeoutMs) >= 0
    ? Number(options._hooksLockTimeoutMs)
    : DEFAULT_HOOKS_LOCK_TIMEOUT_MS;
  const pollMs = Number.isFinite(Number(options._hooksLockPollMs)) && Number(options._hooksLockPollMs) > 0
    ? Number(options._hooksLockPollMs)
    : DEFAULT_HOOKS_LOCK_POLL_MS;
  const staleMs = Number.isFinite(Number(options._hooksLockStaleMs)) && Number(options._hooksLockStaleMs) > 0
    ? Number(options._hooksLockStaleMs)
    : DEFAULT_HOOKS_LOCK_STALE_MS;
  return { ok: true, skipLock: false, platform, hooksJsonPath, lockPath, timeoutMs, pollMs, staleMs };
}

function createHooksLockBusyError(lockPath) {
  return Object.assign(
    new Error(`hooks.json 事务锁获取超时 (${path.basename(lockPath)})，请稍后重试`),
    { code: 'EHOOKSLOCKBUSY', errorKey: 'rehydrate.err.hooksLockBusy' }
  );
}

function acquireHooksJsonLockSync(ctx) {
  const start = Date.now();
  let consecutiveReclaims = 0;
  while (true) {
    try {
      return tryCreateHooksLockOnce(ctx.lockPath);
    } catch (err) {
      if (!err || err.code !== 'EEXIST') throw err;
      if (consecutiveReclaims < 3 && tryReclaimStaleHooksLock(ctx.lockPath, ctx.staleMs)) {
        consecutiveReclaims += 1;
        continue;
      }
      const elapsed = Date.now() - start;
      if (elapsed >= ctx.timeoutMs) {
        throw createHooksLockBusyError(ctx.lockPath);
      }
      consecutiveReclaims = 0;
      sleepHooksLockSyncMs(Math.min(ctx.pollMs, Math.max(1, ctx.timeoutMs - elapsed)));
    }
  }
}

async function acquireHooksJsonLockAsync(ctx) {
  const start = Date.now();
  let consecutiveReclaims = 0;
  while (true) {
    try {
      return tryCreateHooksLockOnce(ctx.lockPath);
    } catch (err) {
      if (!err || err.code !== 'EEXIST') throw err;
      if (consecutiveReclaims < 3 && tryReclaimStaleHooksLock(ctx.lockPath, ctx.staleMs)) {
        consecutiveReclaims += 1;
        continue;
      }
      const elapsed = Date.now() - start;
      if (elapsed >= ctx.timeoutMs) {
        throw createHooksLockBusyError(ctx.lockPath);
      }
      consecutiveReclaims = 0;
      const waitMs = Math.min(ctx.pollMs, Math.max(1, ctx.timeoutMs - elapsed));
      await new Promise(resolve => setTimeout(resolve, waitMs));
    }
  }
}

function withHooksJsonLockSync(options, fn) {
  const ctx = resolveHooksLockContext(options);
  if (!ctx.ok || ctx.skipLock) return fn();
  const lock = acquireHooksJsonLockSync(ctx);
  try {
    invalidateRehydrateCachePath(ctx.hooksJsonPath, { platform: ctx.platform });
    return fn();
  } finally {
    lock.release();
  }
}

async function withHooksJsonLockAsync(options, fn) {
  const ctx = resolveHooksLockContext(options);
  if (!ctx.ok || ctx.skipLock) return await fn();
  const queueKey = normalizeRehydrateCachePathKey(ctx.lockPath, ctx.platform);
  const previous = hooksInProcessQueues.get(queueKey) || Promise.resolve();
  let releaseQueueSlot;
  const currentSlot = new Promise(resolve => {
    releaseQueueSlot = resolve;
  });
  const chainedSlot = previous.then(() => currentSlot, () => currentSlot);
  hooksInProcessQueues.set(queueKey, chainedSlot);
  try {
    await previous;
    const lock = await acquireHooksJsonLockAsync(ctx);
    try {
      invalidateRehydrateCachePath(ctx.hooksJsonPath, { platform: ctx.platform });
      return await fn();
    } finally {
      lock.release();
    }
  } finally {
    releaseQueueSlot();
    if (hooksInProcessQueues.get(queueKey) === chainedSlot) {
      hooksInProcessQueues.delete(queueKey);
    }
  }
}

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

function isKnownBundledRehydrateSha(sha, modState, bundledSha, options = {}) {
  if (!sha || typeof sha !== 'string') return false;
  if (bundledSha && sha === bundledSha) return true;
  if (LEGACY_BUNDLED_REHYDRATE_SHA256S.includes(sha)) return true;
  if (modState && typeof modState.deployedScriptSha256 === 'string' && modState.deployedScriptSha256 === sha) return true;
  if (Array.isArray(options._legacyBundledSha256s) && options._legacyBundledSha256s.includes(sha)) return true;
  return false;
}

function isKnownBundledEmptyGuardSha(sha, modState, bundledGuardSha, options = {}) {
  if (!sha || typeof sha !== 'string') return false;
  if (bundledGuardSha && sha === bundledGuardSha) return true;
  if (LEGACY_BUNDLED_EMPTY_GUARD_SHA256S.includes(sha)) return true;
  if (modState && typeof modState.deployedEmptyGuardSha256 === 'string' && modState.deployedEmptyGuardSha256 === sha) return true;
  if (Array.isArray(options._legacyEmptyGuardSha256s) && options._legacyEmptyGuardSha256s.includes(sha)) return true;
  return false;
}

function isPluginManagedHookEntry(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
  const extraKeys = Object.keys(entry).filter(k => k !== 'enabled' && k !== 'PreInvocation' && k !== 'Stop');
  if (extraKeys.length > 0) return false;
  const handlers = Array.isArray(entry.PreInvocation) ? entry.PreInvocation : [];
  if (handlers.length > 0 && !handlers.every(
    h => h && typeof h === 'object' && typeof h.command === 'string' && h.command.includes(SCRIPT_FILENAME)
  )) {
    return false;
  }
  if (entry.Stop !== undefined) {
    if (!Array.isArray(entry.Stop)) return false;
    if (!entry.Stop.every(
      h => h && typeof h === 'object' && typeof h.command === 'string' && h.command.includes(EMPTY_GUARD_SCRIPT_FILENAME)
    )) {
      return false;
    }
  }
  return true;
}

function buildRehydrateStatus(options = {}, pyInfo) {
  const platform = options.platform || process.platform;
  const configDir = resolveGeminiConfigDir(options);
  const paths = createHookPaths(configDir, SCRIPT_FILENAME, platform);
  const { rootCheck, hooksDir, hooksJsonPath, deployedScriptPath } = paths;
  const bundled = resolveBundledRehydrateScript(options);
  const bundledEmptyGuard = resolveBundledEmptyGuardScript(options);
  const deployedEmptyGuardPath = path.join(hooksDir, EMPTY_GUARD_SCRIPT_FILENAME);
  const logicalEmptyGuardPath = path.join(configDir, 'hooks', EMPTY_GUARD_SCRIPT_FILENAME);

  const hooksRead = readHooksJsonSafe(hooksJsonPath, [hooksDir, deployedScriptPath], rootCheck, platform);
  const modState = readRehydrateModuleState(options);
  const modulesConfigValid = !modState._configCorrupted;
  const otherHookNames = hooksRead.valid
    ? Object.keys(hooksRead.data).filter(k => k !== HOOK_NAME && k !== NUDGE_HOOK_NAME)
    : [];

  let hookRegistered = false;
  let hookEnabled = false;
  let hookManagedByPlugin = false;
  let currentCommand = null;
  let emptyGuardRegistered = false;
  let emptyGuardCommand = null;
  if (hooksRead.valid && hooksRead.data[HOOK_NAME] && typeof hooksRead.data[HOOK_NAME] === 'object' && !Array.isArray(hooksRead.data[HOOK_NAME])) {
    const entry = hooksRead.data[HOOK_NAME];
    hookManagedByPlugin = isPluginManagedHookEntry(entry);
    const preInv = Array.isArray(entry.PreInvocation) ? entry.PreInvocation : [];
    const matched = preInv.find(
      h => h && typeof h === 'object' && typeof h.command === 'string' && h.command.includes(SCRIPT_FILENAME)
    );
    if (matched) {
      hookRegistered = true;
      hookEnabled = entry.enabled !== false;
      currentCommand = matched.command;
    }
    const stopHandlers = Array.isArray(entry.Stop) ? entry.Stop : [];
    const matchedStop = stopHandlers.find(
      h => h && typeof h === 'object' && typeof h.command === 'string' && h.command.includes(EMPTY_GUARD_SCRIPT_FILENAME)
    );
    if (matchedStop) {
      emptyGuardRegistered = true;
      emptyGuardCommand = matchedStop.command;
    }
  }

  let scriptInstalled = false;
  let deployedSha256 = null;
  let scriptMatchesBundled = false;
  let emptyGuardInstalled = false;
  let emptyGuardSha256 = null;
  let emptyGuardMatchesBundled = false;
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
  if (
    rootCheck.ok &&
    !hasUnsafeChildPath([hooksDir, deployedEmptyGuardPath], rootCheck.resolvedConfigDir, platform) &&
    fs.existsSync(deployedEmptyGuardPath)
  ) {
    try {
      const st = fs.statSync(deployedEmptyGuardPath);
      if (st.isFile()) {
        emptyGuardInstalled = true;
        emptyGuardSha256 = sha256Buffer(fs.readFileSync(deployedEmptyGuardPath));
        emptyGuardMatchesBundled = Boolean(bundledEmptyGuard.sha256 && emptyGuardSha256 === bundledEmptyGuard.sha256);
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
    hookManagedByPlugin,
    scriptInstalled,
    deployedSha256,
    scriptMatchesBundled,
    emptyGuardRegistered,
    emptyGuardInstalled,
    emptyGuardSha256,
    emptyGuardMatchesBundled,
    bundledEmptyGuardAvailable: Boolean(bundledEmptyGuard.path),
    deployedEmptyGuardPath: logicalEmptyGuardPath,
    emptyGuardCommand,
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

function changeRehydrateUnlocked(options, pyInfo, operation) {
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
    const bundledSha = resolveBundledRehydrateScript(options).sha256;
    const extraLegacy = Array.isArray(options._legacyBundledSha256s) ? options._legacyBundledSha256s : [];
    return {
      registered: isPluginManagedHookEntry(entry) && Array.isArray(handlers) && handlers.length === 1 &&
        commandTargetsScript(handlers[0]?.command, paths.logicalScriptPath, platform),
      sha256: bundledSha,
      acceptedSha256s: [
        ...(bundledSha ? [bundledSha] : []),
        ...(typeof modState.deployedScriptSha256 === 'string' && modState.deployedScriptSha256 ? [modState.deployedScriptSha256] : []),
        ...LEGACY_BUNDLED_REHYDRATE_SHA256S,
        ...extraLegacy
      ]
    };
  });
  if (!sameInstallation) {
    return result({ ok: false, errorKey: 'rehydrate.err.symlinkBlocked', error: '配置目录或备份路径与接管记录不符，已中止操作' });
  }
  try {
    let preContent = null;
    const deployedEmptyGuardPath = path.join(hooksDir, EMPTY_GUARD_SCRIPT_FILENAME);
    if (operation !== executeDisableRehydrate) {
      paths.assertSafe(
        hooksDir,
        deployedScriptPath,
        deployedScriptPath + '.bak',
        prePluginBak,
        deployedEmptyGuardPath,
        deployedEmptyGuardPath + '.bak',
        deployedEmptyGuardPath + EXTERNAL_BAK_SUFFIX
      );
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

function changeRehydrate(options, pyInfo, operation) {
  try {
    return withHooksJsonLockSync(
      { ...options, _createConfigDirForLock: operation === executeApplyRehydrate },
      () => changeRehydrateUnlocked(options, pyInfo, operation)
    );
  } catch (err) {
    if (err && err.code === 'EHOOKSLOCKBUSY') {
      return {
        ok: false,
        reason: 'busy',
        errorKey: err.errorKey || 'rehydrate.err.hooksLockBusy',
        error: err.message,
        status: buildRehydrateStatus(options, pyInfo)
      };
    }
    return {
      ok: false,
      errorKey: err?.errorKey,
      error: err?.message || String(err),
      status: buildRehydrateStatus(options, pyInfo)
    };
  }
}

async function changeRehydrateAsync(options, pyInfo, operation) {
  try {
    return await withHooksJsonLockAsync(
      { ...options, _createConfigDirForLock: operation === executeApplyRehydrate },
      () => changeRehydrateUnlocked(options, pyInfo, operation)
    );
  } catch (err) {
    if (err && err.code === 'EHOOKSLOCKBUSY') {
      return {
        ok: false,
        reason: 'busy',
        errorKey: err.errorKey || 'rehydrate.err.hooksLockBusy',
        error: err.message,
        status: buildRehydrateStatus(options, pyInfo)
      };
    }
    return {
      ok: false,
      errorKey: err?.errorKey,
      error: err?.message || String(err),
      status: buildRehydrateStatus(options, pyInfo)
    };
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
  const existingSha = existing ? sha256Buffer(existing) : null;
  const scriptChanged = !existing || existingSha !== bundled.sha256;
  const existingIsKnownManaged = Boolean(
    existingSha && isKnownBundledRehydrateSha(existingSha, prevModState, bundled.sha256, options)
  );
  const isDifferentExternalScript = Boolean(existing && scriptChanged && !existingIsKnownManaged);
  if (isDifferentExternalScript) {
    paths.assertSafe(paths.externalBak);
  }
  paths.ensureHooksDir();
  const orphanPreBak = !hasSavedBaseline && existing && lstatIfPresent(prePluginBak)
    ? fs.readFileSync(prePluginBak)
    : null;
  const archiveInputs = [];
  if (orphanPreBak) archiveInputs.push(orphanPreBak);
  if (existing && scriptChanged && !existingIsKnownManaged) archiveInputs.push(existing);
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

  let stopCmd = null;
  let emptyGuardChanged = false;
  const bundledEmptyGuard = resolveBundledEmptyGuardScript(options);
  if (bundledEmptyGuard.path && bundledEmptyGuard.content !== null && pyInfo && pyInfo.ok) {
    const deployedEmptyGuardPath = path.join(paths.hooksDir, EMPTY_GUARD_SCRIPT_FILENAME);
    const logicalEmptyGuardPath = path.join(configDir, 'hooks', EMPTY_GUARD_SCRIPT_FILENAME);
    paths.assertSafe(deployedEmptyGuardPath);
    const existingGuardStat = lstatIfPresent(deployedEmptyGuardPath);
    const existingGuard = existingGuardStat && existingGuardStat.isFile() ? fs.readFileSync(deployedEmptyGuardPath) : null;
    const existingGuardSha = existingGuard ? sha256Buffer(existingGuard) : null;
    const guardChanged = !existingGuard || existingGuardSha !== bundledEmptyGuard.sha256;
    const existingGuardIsKnownManaged = Boolean(
      existingGuardSha && isKnownBundledEmptyGuardSha(existingGuardSha, prevModState, bundledEmptyGuard.sha256, options)
    );
    if (existingGuard && guardChanged && !existingGuardIsKnownManaged) {
      const extGuardBak = deployedEmptyGuardPath + EXTERNAL_BAK_SUFFIX;
      paths.assertSafe(extGuardBak);
      if (!lstatIfPresent(extGuardBak)) {
        paths.write(extGuardBak, existingGuard);
      }
    }
    if (guardChanged) {
      paths.write(deployedEmptyGuardPath, bundledEmptyGuard.content, 0o755);
      emptyGuardChanged = true;
    }
    const verifiedGuardSha = sha256Buffer(fs.readFileSync(deployedEmptyGuardPath));
    if (verifiedGuardSha !== bundledEmptyGuard.sha256) {
      throw new Error('部署的 empty_response_guard.py SHA-256 校验失败');
    }
    stopCmd = buildHookCommand(pyInfo.command, logicalEmptyGuardPath, platform);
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
    ],
    ...(stopCmd ? {
      Stop: [
        {
          type: 'command',
          command: stopCmd,
          timeout: 5
        }
      ]
    } : {})
  };
  const hookChanged = JSON.stringify(hooksObj[HOOK_NAME]) !== JSON.stringify(nextEntry);
  if (hookChanged || !hooksRead.exists) {
    hooksObj[HOOK_NAME] = nextEntry;
    paths.write(hooksJsonPath, JSON.stringify(hooksObj, null, 2) + '\n');
  }

  gcNativeHookBinaries(paths, 'rehydrate', usedNative && keepNativeName ? keepNativeName : null);

  writeRehydrateModuleState({
    enabled: true,
    managed: true,
    baselineCaptured: true,
    runtime: usedNative ? 'native' : 'python',
    nativeSha256: usedNative ? deployedNativeSha : null,
    deployedScriptSha256: bundled.sha256,
    deployedEmptyGuardSha256: stopCmd ? bundledEmptyGuard.sha256 : (prevModState.deployedEmptyGuardSha256 || null),
    adoptedExternalBackup: Boolean(prevModState.adoptedExternalBackup || adoptedExternalBackup),
    ...paths.baselineBinding(prevModState)
  }, options);

  return {
    ok: true,
    changed: Boolean(scriptChanged || emptyGuardChanged || hookChanged || !hooksRead.exists || prevModState.managed !== true),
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
  return changeRehydrateAsync(options, pyInfo, executeApplyRehydrate);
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
  return changeRehydrateAsync(options, pyInfo, executeDisableRehydrate);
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

  const deployedEmptyGuardPath = path.join(paths.hooksDir, EMPTY_GUARD_SCRIPT_FILENAME);
  const guardExtBak = deployedEmptyGuardPath + EXTERNAL_BAK_SUFFIX;
  paths.assertSafe(paths.hooksDir, deployedEmptyGuardPath, deployedEmptyGuardPath + '.bak', guardExtBak);
  const curGuardStat = lstatIfPresent(deployedEmptyGuardPath);
  const curGuardBuf = curGuardStat ? fs.readFileSync(deployedEmptyGuardPath) : null;
  const extGuardStat = lstatIfPresent(guardExtBak);
  const extGuardBuf = extGuardStat ? fs.readFileSync(guardExtBak) : null;
  const bundledGuard = resolveBundledEmptyGuardScript(options);
  if (
    curGuardBuf &&
    bundledGuard.sha256 &&
    sha256Buffer(curGuardBuf) !== bundledGuard.sha256 &&
    (!extGuardBuf || !curGuardBuf.equals(extGuardBuf))
  ) {
    const guardBak = deployedEmptyGuardPath + '.bak';
    paths.assertSafe(guardBak);
    paths.write(guardBak, curGuardBuf);
  }
  if (!forceRemove && extGuardBuf) {
    if (!curGuardBuf || !curGuardBuf.equals(extGuardBuf)) {
      paths.rename(guardExtBak, deployedEmptyGuardPath);
      changed = true;
    } else {
      try {
        paths.remove(guardExtBak);
        changed = true;
      } catch (err) {
        if (!err || err.code !== 'ENOENT') throw err;
      }
    }
  } else {
    if (curGuardBuf) {
      try {
        paths.remove(deployedEmptyGuardPath);
        changed = true;
      } catch (err) {
        if (!err || err.code !== 'ENOENT') throw err;
      }
    }
    if (forceRemove && extGuardBuf) {
      try {
        paths.remove(guardExtBak);
        changed = true;
      } catch (err) {
        if (!err || err.code !== 'ENOENT') throw err;
      }
    }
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
      deployedScriptSha256: null,
      deployedEmptyGuardSha256: null,
      hadPreexistingHook: false,
      preexistingHook: null,
      hadPreexistingScript: false,
      preexistingScriptBackupPath: null,
      preexistingScriptBackupSha256: null
    }, options);
  }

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
  return changeRehydrateAsync(options, pyInfo, executeRestoreRehydrate);
}

function shouldSyncManagedRehydrateUpgrade(status, modState, options = {}) {
  if (!status || !modState) return false;
  if (!status.hooksFileValid || !status.modulesConfigValid) return false;
  if (!status.hookRegistered || !status.hookEnabled) return false;
  if (!status.hookManagedByPlugin) return false;
  if (modState.managed !== true) return false;
  if (!status.bundledAvailable) return false;
  if (!status.runtimeReady) return false;

  const bundled = resolveBundledRehydrateScript(options);
  const bundledEmptyGuard = resolveBundledEmptyGuardScript(options);
  if (status.scriptInstalled && !status.scriptMatchesBundled) {
    if (!isKnownBundledRehydrateSha(status.deployedSha256, modState, bundled.sha256, options)) {
      return false;
    }
  }
  if (status.emptyGuardInstalled && !status.emptyGuardMatchesBundled) {
    if (!isKnownBundledEmptyGuardSha(status.emptyGuardSha256, modState, bundledEmptyGuard.sha256, options)) {
      return false;
    }
  }

  if (!status.scriptMatchesBundled) return true;
  if (
    status.pythonReady &&
    status.bundledEmptyGuardAvailable &&
    (!status.emptyGuardRegistered || !status.emptyGuardInstalled || !status.emptyGuardMatchesBundled)
  ) {
    return true;
  }
  return false;
}

function shouldSkipManagedUpgradeInIsolatedTest(options = {}) {
  if (options && options._allowInTest === true) return false;
  const hasExplicitTarget = Boolean(
    (options && typeof options.configDir === 'string' && options.configDir.trim()) ||
    (options && typeof options.homeDir === 'string' && options.homeDir.trim()) ||
    (options && typeof options.hooksPath === 'string' && options.hooksPath.trim()) ||
    (options && typeof options.targetDir === 'string' && options.targetDir.trim()) ||
    (process.env.AG_METER_GEMINI_CONFIG_DIR && process.env.AG_METER_GEMINI_CONFIG_DIR.trim())
  );
  if (hasExplicitTarget) return false;
  const effStateDir = options && typeof options.stateDir === 'string' && options.stateDir.trim()
    ? path.resolve(options.stateDir.trim())
    : getStateDir();
  return isTestModeActive() || isIsolatedTestPath(effStateDir);
}

function syncManagedRehydrateUpgrade(options = {}) {
  if (shouldSkipManagedUpgradeInIsolatedTest(options)) {
    return { ok: true, upgraded: false, skippedIsolatedTest: true };
  }
  const pyInfo = resolvePython310(options);
  const status = buildRehydrateStatus(options, pyInfo);
  const modState = readRehydrateModuleState(options);
  if (!shouldSyncManagedRehydrateUpgrade(status, modState, options)) {
    return { ok: true, upgraded: false, status };
  }
  const applied = changeRehydrate({ ...options, _isManagedUpgrade: true }, pyInfo, executeApplyRehydrate);
  return { ...applied, upgraded: Boolean(applied.ok && applied.changed) };
}

async function syncManagedRehydrateUpgradeAsync(options = {}) {
  if (shouldSkipManagedUpgradeInIsolatedTest(options)) {
    return { ok: true, upgraded: false, skippedIsolatedTest: true };
  }
  const pyInfo = await resolvePython310Async(options);
  const status = buildRehydrateStatus(options, pyInfo);
  const modState = readRehydrateModuleState(options);
  if (!shouldSyncManagedRehydrateUpgrade(status, modState, options)) {
    return { ok: true, upgraded: false, status };
  }
  const applied = await changeRehydrateAsync({ ...options, _isManagedUpgrade: true }, pyInfo, executeApplyRehydrate);
  return { ...applied, upgraded: Boolean(applied.ok && applied.changed) };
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

function getVisualExplainManagedVenvDir(options = {}) {
  if (options && typeof options.visualExplainVenvDir === 'string' && options.visualExplainVenvDir.trim()) {
    return path.resolve(options.visualExplainVenvDir.trim());
  }
  if (options && typeof options.homeDir === 'string' && options.homeDir.trim()) {
    return path.join(path.resolve(options.homeDir.trim()), '.gemini', 'antigravity-cli', 'runtimes', 'visual-explain-venv');
  }
  if (isTestModeActive()) {
    const baseState =
      options && typeof options.stateDir === 'string' && options.stateDir.trim()
        ? path.resolve(options.stateDir.trim())
        : (process.env.AG_METER_STATE_DIR ? getStateDir() : os.tmpdir());
    return path.join(baseState, 'isolated-runtimes', 'visual-explain-venv');
  }
  return path.join(os.homedir(), '.gemini', 'antigravity-cli', 'runtimes', 'visual-explain-venv');
}

function getPythonEmbedDownloadUrl(arch = process.arch) {
  const suffix = arch === 'arm64' ? 'arm64' : (arch === 'ia32' ? 'win32' : 'amd64');
  return `https://www.python.org/ftp/python/${DEFAULT_WIN_PYTHON_VERSION}/python-${DEFAULT_WIN_PYTHON_VERSION}-embed-${suffix}.zip`;
}

const TRUSTED_PYTHON_DOWNLOAD_DOMAINS = Object.freeze([
  'python.org',
  'pythonhosted.org'
]);

function isTrustedPythonDownloadHost(hostname) {
  if (typeof hostname !== 'string') return false;
  const host = hostname.trim().replace(/\.$/, '').toLowerCase();
  if (!host || host.includes('..') || !/^[a-z0-9.-]+$/.test(host)) return false;
  return TRUSTED_PYTHON_DOWNLOAD_DOMAINS.some(
    domain => host === domain || host.endsWith(`.${domain}`)
  );
}

function assertTrustedPythonDownloadUrl(rawUrl, baseUrl) {
  let parsed;
  try {
    parsed = baseUrl ? new URL(String(rawUrl || '').trim(), baseUrl) : new URL(String(rawUrl || '').trim());
  } catch {
    throw Object.assign(
      new Error('Python 运行时下载地址格式无效，已中止下载'),
      { errorKey: 'rehydrate.err.untrustedDownloadRedirect' }
    );
  }
  if (parsed.protocol !== 'https:') {
    throw Object.assign(
      new Error(`已拦截非 HTTPS 的 Python 下载地址 (${parsed.protocol})`),
      { errorKey: 'rehydrate.err.untrustedDownloadRedirect' }
    );
  }
  if (parsed.username || parsed.password) {
    throw Object.assign(
      new Error('已拦截包含凭据信息的 Python 下载地址'),
      { errorKey: 'rehydrate.err.untrustedDownloadRedirect' }
    );
  }
  if (parsed.port && parsed.port !== '443') {
    throw Object.assign(
      new Error(`已拦截非标准 HTTPS 端口的 Python 下载地址 (${parsed.port})`),
      { errorKey: 'rehydrate.err.untrustedDownloadRedirect' }
    );
  }
  if (!isTrustedPythonDownloadHost(parsed.hostname)) {
    throw Object.assign(
      new Error(`已拦截不可信域名跳转 (${parsed.hostname})，仅允许官方 Python 下载域名`),
      { errorKey: 'rehydrate.err.untrustedDownloadRedirect' }
    );
  }
  return parsed.toString();
}

async function downloadPythonZipAsync(urlStr, destZipPath, options = {}) {
  const safeInitialUrl = assertTrustedPythonDownloadUrl(urlStr);
  if (typeof options._downloadFile === 'function') {
    await options._downloadFile(safeInitialUrl, destZipPath, options);
    return;
  }
  const requestFn = typeof options._requestWithProxyTunnel === 'function'
    ? options._requestWithProxyTunnel
    : require('./meter-proxy').requestWithProxyTunnel;
  let currentUrl = safeInitialUrl;
  for (let hop = 0; hop <= 3; hop++) {
    const res = await requestFn(currentUrl, {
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
    const rawLocation = res.headers?.location ?? res.headers?.Location;
    const locationStr = Array.isArray(rawLocation) ? rawLocation[0] : rawLocation;
    if (res.status >= 301 && res.status <= 308 && locationStr) {
      const nextUrl = assertTrustedPythonDownloadUrl(locationStr, currentUrl);
      if (hop >= 3) {
        throw new Error('下载 Python 运行时重定向次数过多');
      }
      currentUrl = nextUrl;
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
    const destDir = path.dirname(destZipPath);
    fs.mkdirSync(destDir, { recursive: true, mode: 0o700 });
    const existingDest = lstatIfPresent(destZipPath);
    if (existingDest && existingDest.isSymbolicLink()) {
      throw new Error('Python 下载目标路径为符号链接，已中止写入');
    }
    const fd = fs.openSync(destZipPath, existingDest ? 'w' : 'wx', 0o600);
    try {
      fs.writeFileSync(fd, buf);
      if (process.platform !== 'win32') {
        try { fs.fchmodSync(fd, 0o600); } catch {}
      }
    } finally {
      fs.closeSync(fd);
    }
    return;
  }
  throw new Error('下载 Python 运行时重定向次数过多');
}

async function ensureEmbeddedPythonAsync(pyDir, options = {}) {
  const tmpBaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-python-embed-'));
  if (process.platform !== 'win32') {
    try { fs.chmodSync(tmpBaseDir, 0o700); } catch {}
  }
  const tmpZip = path.join(tmpBaseDir, 'python-embed.zip');
  try {
    const url = getPythonEmbedDownloadUrl(options.arch || process.arch);
    await downloadPythonZipAsync(url, tmpZip, options);
    await extractZipToDirAsync(tmpZip, pyDir, options);
    return { ok: true, pyDir, tmpBaseDir, tmpZip };
  } finally {
    try {
      if (tmpBaseDir && fs.existsSync(tmpBaseDir)) {
        fs.rmSync(tmpBaseDir, { recursive: true, force: true });
      }
    } catch {}
  }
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
    try {
      await ensureEmbeddedPythonAsync(pyDir, options);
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

const RULE_CREATED = '<!-- acv:created-file -->';
const RULE_JOINED = '<!-- acv:added-newline -->';

function ruleFlag(body) {
  const flag = body.split('\n', 2)[1]?.trim();
  return flag === RULE_CREATED || flag === RULE_JOINED ? flag : '';
}

function precedingRuleFlag(text) {
  const start = text.lastIndexOf('<!-- BEGIN AGY-CONTEXT-VIEWER:');
  if (start < 0) return '';
  const end = text.indexOf('<!-- END AGY-CONTEXT-VIEWER:', start);
  if (end < 0 || !/^<!-- END AGY-CONTEXT-VIEWER:[A-Z-]+ -->\r?\n$/.test(text.slice(end))) return '';
  return ruleFlag(text.slice(start, end));
}

function assertRuleBoundary(text) {
  let open = '';
  for (const [, action, name, close] of text.matchAll(/<!--\s*(BEGIN|END)\s+(AGY-[\w.:-]*)([ \t]*-->)?/gi)) {
    const begin = action.toUpperCase() === 'BEGIN';
    if (!close || (begin ? open : name !== open)) throw new Error('invalid_markers');
    open = begin ? name : '';
  }
  if (open) throw new Error('invalid_markers');
}

function findMarkedBlock(text, begin, end, from = 0) {
  const start = text.indexOf(begin, from);
  const last = text.indexOf(end, from);
  if (!from && begin === VISUAL_EXPLAIN_GEMINI_MD_BEGIN_MARKER) {
    const tags = text.match(/<!--\s*(?:BEGIN|END)\s+AGY-CONTEXT-VIEWER:VISUAL-EXPLAIN/gi);
    if (tags && (tags.length !== 2 || start < 0 || last < 0)) throw new Error('invalid_markers');
  }
  if (start < 0 && last < 0) return null;
  const after = last + end.length;
  const newline = text.startsWith('\r\n', after) ? '\r\n' : text[after] === '\n' ? '\n' : '';
  const body = text.slice(start + begin.length, last);
  const before = text.slice(from, start);
  if (start < 0 || last <= start || (start && text[start - 1] !== '\n')
    || !/^\r?\n/.test(body) || !body.endsWith('\n') || (after !== text.length && !newline)
    || /<!--\s*(?:BEGIN|END)\s+AGY-/i.test(body)) {
    throw new Error('invalid_markers');
  }
  assertRuleBoundary(before);
  return { start, after: after + newline.length, newline, flag: ruleFlag(body) };
}

function updateMarkedBlock(original, begin, end, replacement) {
  const bom = original?.startsWith('\ufeff') ? '\ufeff' : '';
  const text = (original || '').slice(bom.length);
  const eol = text.includes('\r\n') || text.endsWith('\r') ? '\r\n' : '\n';
  const format = flag => {
    const lines = replacement.split('\n');
    if (flag) lines.splice(1, 0, flag);
    return lines.join(eol);
  };
  let block = findMarkedBlock(text, begin, end);
  if (!block) {
    if (!replacement) return original;
    assertRuleBoundary(text);
    const join = text && !text.endsWith('\n');
    const flag = original === null ? RULE_CREATED : join ? RULE_JOINED : precedingRuleFlag(text);
    return bom + text + (join ? eol : '') + format(flag) + eol;
  }

  let result = text.slice(0, block.start);
  if (replacement) result += format(block.flag) + block.newline;
  const flag = block.flag;
  let offset;
  while (block) {
    offset = block.after;
    block = findMarkedBlock(text, begin, end, offset);
    result += text.slice(offset, block?.start);
  }
  if (!replacement && offset === text.length) {
    if (flag === RULE_JOINED && !precedingRuleFlag(result)) result = result.replace(/\r?\n$/, '');
    if (flag === RULE_CREATED && !bom && !result) return null;
  }
  return bom + result;
}

function stripMarkedBlock(raw, beginMarker, endMarker) {
  if (typeof raw !== 'string' || !raw) return { text: '', removed: false };
  const next = updateMarkedBlock(raw, beginMarker, endMarker, null);
  return { text: next || '', removed: next !== raw };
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

const GEMINI_RULE_FILE_LIMIT = 8 * 1024 * 1024;

function readGuardedText(guard, file = guard.resolvedMdPath, { allowRedirectedRoot = false } = {}) {
  if (!allowRedirectedRoot && guard.rootCheck.isSymlink) throw new Error('unsafe_path');
  guard.assertSafe(file);
  const stat = lstatIfPresent(file);
  if (!stat) return null;
  if (stat.nlink !== 1 || stat.size > GEMINI_RULE_FILE_LIMIT) throw new Error('unsafe_file');
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
  try {
    const current = fs.fstatSync(fd);
    if (!current.isFile() || current.nlink !== 1 || stat.ino !== current.ino
      || stat.dev !== current.dev || stat.size !== current.size) {
      throw new Error('rules_changed');
    }
    const data = Buffer.allocUnsafe(current.size);
    for (let offset = 0; offset < data.length;) {
      const count = fs.readSync(fd, data, offset, data.length - offset);
      if (!count) throw new Error('rules_changed');
      offset += count;
    }
    const after = fs.fstatSync(fd);
    if (after.size !== current.size || after.ctimeMs !== current.ctimeMs) throw new Error('rules_changed');
    if (!require('node:buffer').isUtf8(data) || data.includes(0)) throw new Error('invalid_encoding');
    return data.toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
}

function assertGeminiRuleSize(next) {
  if (next !== null && Buffer.byteLength(next) > GEMINI_RULE_FILE_LIMIT) throw new Error('rules_too_large');
}

function replaceGeminiRules(guard, expected, next, options = {}) {
  assertGeminiRuleSize(next);
  const file = guard.resolvedMdPath;
  const check = (...paths) => {
    guard.assertSafe(...paths);
    if (readGuardedText(guard, file, options) !== expected) throw new Error('rules_changed');
  };
  check(file);
  if (next === null) {
    fs.unlinkSync(file);
    return;
  }
  const mode = lstatIfPresent(file)?.mode;
  writeFileAtomic(file, next, mode === undefined ? 0o600 : mode & 0o777, check);
}

function backupVisualRules(guard, original) {
  let backup = guard.resolvedMdPath + '.visual-explain.bak';
  const first = readGuardedText(guard, backup);
  if (first === original) return;
  if (first !== null) {
    backup += '.' + sha256Buffer(original).slice(0, 16);
    const existing = readGuardedText(guard, backup);
    if (existing === original) return;
    if (existing !== null) throw new Error('backup_conflict');
  }
  writeFileAtomic(backup, original, 0o600, (...paths) => {
    guard.assertSafe(...paths);
    if (lstatIfPresent(backup)) throw new Error('backup_conflict');
  });
}

function syncVisualExplainRuleBlock(options = {}, saveConfig) {
  const { enabled, mode = 'lite' } = options || {};
  if (typeof enabled !== 'boolean' || !['lite', 'balanced'].includes(mode)) {
    return { ok: false, reason: 'invalid_config' };
  }
  try {
    const file = resolveGeminiMdPath(options);
    const guard = createGeminiMdGuard(file);
    const original = readGuardedText(guard);
    const next = updateMarkedBlock(original, VISUAL_EXPLAIN_GEMINI_MD_BEGIN_MARKER,
      VISUAL_EXPLAIN_GEMINI_MD_END_MARKER, enabled ? buildVisualExplainRuleBlock(options) : null);
    const changed = next !== original;
    if (changed) {
      assertGeminiRuleSize(next);
      if (!guard.rootCheck.exists) fs.mkdirSync(guard.resolvedParent, { recursive: true, mode: 0o700 });
      if (enabled && original !== null && !original.includes(VISUAL_EXPLAIN_GEMINI_MD_BEGIN_MARKER)) {
        backupVisualRules(guard, original);
      }
      replaceGeminiRules(guard, original, next);
    }
    try {
      saveConfig?.();
    } catch {
      if (changed) {
        try { replaceGeminiRules(guard, next, original); }
        catch { return { ok: false, reason: 'rollback_conflict' }; }
      }
      return { ok: false, reason: 'config_write_failed' };
    }
    return { ok: true, changed, managed: enabled };
  } catch (error) {
    return { ok: false, reason: error.message === 'invalid_markers' ? 'invalid_markers' : 'unsafe_rules' };
  }
}

function inspectVisualRule(text, current, hasPython, envHint = null) {
  const block = findMarkedBlock(text, VISUAL_EXPLAIN_GEMINI_MD_BEGIN_MARKER, VISUAL_EXPLAIN_GEMINI_MD_END_MARKER);
  if (!block) return { enabled: false, mode: current.mode, drift: current.enabled };

  const lines = text.slice(block.start, block.after - block.newline.length).split(/\r?\n/);
  if (block.flag) lines.splice(1, 1);
  const content = lines.join('\n');
  const envOpts = envHint && envHint.pythonPath ? {
    pythonPath: envHint.pythonPath,
    pythonTierLabel: envHint.pythonTierLabel || '',
    installedPackages: envHint.installedPackages || null
  } : {};
  const normalizedContent = content.replace(/\n优先调用本机就绪环境（[^\n]+）进行数据计算与绘图。/, '');
  for (const mode of ['lite', 'balanced']) {
    const match = content === buildVisualExplainRuleBlock({ mode, hasPython })
      || normalizedContent === buildVisualExplainRuleBlock({ mode, hasPython })
      || (envOpts.pythonPath && content === buildVisualExplainRuleBlock({ mode, hasPython, ...envOpts }));
    if (match || normalizedContent === buildVisualExplainRuleBlock({ mode, hasPython: !hasPython })) {
      return { enabled: true, mode, drift: !match || !current.enabled || mode !== current.mode };
    }
  }
  return { enabled: true, mode: current.mode, drift: true };
}

function isWindowsAppsPythonStub(exePath, platform = process.platform) {
  if (platform !== 'win32' || typeof exePath !== 'string') return false;
  return /(?:^|[\\/])Microsoft[\\/]WindowsApps(?:[\\/]|$)/i.test(exePath)
    || /[\\/]WindowsApps[\\/]python[^\\/]*\.exe$/i.test(exePath);
}

function isUvToolsPath(exePath) {
  if (typeof exePath !== 'string' || !exePath) return false;
  return /[\\/]uv[\\/]tools(?:[\\/]|$)/i.test(exePath);
}

function isLikelyReadOnlySystemPrefix(targetPath, platform = process.platform) {
  const s = String(targetPath || '').trim();
  if (!s) return false;
  if (platform === 'win32') {
    const norm = s.replace(/\//g, '\\');
    return /^[A-Za-z]:\\(?:Program Files(?: \(x86\))?|ProgramData|Windows)(?:\\|$)/i.test(norm);
  }
  return /^\/(?:usr|bin|sbin|lib|lib64|System|Library)(?:\/|$)/.test(s);
}

function inferVisualEnvPrefix(executable, platform = process.platform) {
  if (!executable || typeof executable !== 'string') return '';
  const pathMod = platform === 'win32' ? path.win32 : path.posix;
  const dir = pathMod.dirname(executable);
  const base = pathMod.basename(dir).toLowerCase();
  if (base === 'scripts' || base === 'bin') return pathMod.dirname(dir);
  return dir;
}

function hasEmbeddablePthFile(executable, fsImpl = fs) {
  try {
    const dir = path.dirname(String(executable || ''));
    if (!dir || !fsImpl.existsSync(dir)) return false;
    return fsImpl.readdirSync(dir).some(name => /^python[^\\/]*\._pth$/i.test(name));
  } catch {
    return false;
  }
}

function hasPyvenvCfgInDir(dirPath, fsImpl = fs) {
  try {
    return Boolean(dirPath && fsImpl.existsSync(path.join(dirPath, 'pyvenv.cfg')));
  } catch {
    return false;
  }
}

function hasCondaMetaInDir(dirPath, fsImpl = fs) {
  try {
    return Boolean(dirPath && fsImpl.existsSync(path.join(dirPath, 'conda-meta')));
  } catch {
    return false;
  }
}

function isCondaLikePath(executable, platform = process.platform) {
  if (!executable || typeof executable !== 'string') return false;
  const prefix = inferVisualEnvPrefix(executable, platform);
  if (hasCondaMetaInDir(prefix) || hasCondaMetaInDir(path.dirname(executable))) return true;
  return /(?:^|[\\/])(?:anaconda3?|miniconda3?|miniforge3?|mambaforge|micromamba|conda)(?:[\\/]|$)/i.test(executable);
}

function resolveSafeSubprocessCwd(options = {}) {
  try {
    const managedParent = path.dirname(getVisualExplainManagedVenvDir(options));
    const st = lstatIfPresent(managedParent);
    if (st && st.isDirectory() && !st.isSymbolicLink()) return managedParent;
  } catch {  }
  return os.tmpdir();
}

const VISUAL_SUBPROCESS_STRIP_ENV_KEYS = new Set([
  'PIP_REQUIRE_VIRTUALENV',
  'PIP_USER',
  'PIP_TARGET',
  'PIP_PREFIX',
  'PIP_BREAK_SYSTEM_PACKAGES',
  'PIP_PYTHON',
  'PYTHONHOME',
  'PYTHONPATH',
  'PYTHONUSERBASE',
  'PYTHONSTARTUP',
  'PYTHONNOUSERSITE',
  'VIRTUAL_ENV',
  'CONDA_PREFIX',
  'CONDA_DEFAULT_ENV',
  'CONDA_SHLVL',
  'UV_SYSTEM_PYTHON',
  'UV_PYTHON_PREFERENCE',
  'UV_PYTHON',
  'UV_PROJECT_ENVIRONMENT',
  'UV_VIRTUAL_ENV',
  'UV_NO_PROJECT',
  'UV_PYTHON_DOWNLOADS'
]);

function getEnvValueCaseInsensitive(env, targetKey) {
  if (!env || typeof env !== 'object') return '';
  if (Object.prototype.hasOwnProperty.call(env, targetKey) && env[targetKey] != null) {
    return String(env[targetKey]);
  }
  const upper = String(targetKey || '').toUpperCase();
  for (const [k, v] of Object.entries(env)) {
    if (v != null && k.toUpperCase() === upper) return String(v);
  }
  return '';
}

function getMergedPathEnvValue(env, platform = process.platform) {
  if (!env || typeof env !== 'object') return '';
  const sep = platform === 'win32' ? ';' : ':';
  const parts = [];
  for (const [k, v] of Object.entries(env)) {
    if (v != null && k.toUpperCase() === 'PATH') {
      const s = String(v);
      if (s) parts.push(s);
    }
  }
  return parts.join(sep);
}

function buildVisualPythonSubprocessEnv(baseEnv, executable, meta = {}, platform = process.platform) {
  const src = baseEnv && typeof baseEnv === 'object' ? baseEnv : process.env;
  const out = {};
  const sep = platform === 'win32' ? ';' : ':';
  let pathKey = platform === 'win32' ? 'Path' : 'PATH';
  let foundPathKey = false;
  const rawPathValues = [];
  for (const [k, v] of Object.entries(src)) {
    if (v === undefined) continue;
    const upper = k.toUpperCase();
    if (VISUAL_SUBPROCESS_STRIP_ENV_KEYS.has(upper)) continue;
    if (upper === 'PATH') {
      if (!foundPathKey) {
        pathKey = k;
        foundPathKey = true;
      }
      if (String(v)) rawPathValues.push(String(v));
      continue;
    }
    out[k] = v;
  }
  if (foundPathKey) {
    out[pathKey] = rawPathValues.join(sep);
  }

  const pathMod = platform === 'win32' ? path.win32 : path.posix;
  const prefix = (typeof meta.prefix === 'string' && meta.prefix.trim())
    ? meta.prefix.trim()
    : inferVisualEnvPrefix(executable, platform);
  const basePrefix = (typeof meta.basePrefix === 'string' && meta.basePrefix.trim())
    ? meta.basePrefix.trim()
    : '';
  const prependDirs = [];

  if (meta.inVenv && prefix) {
    out.VIRTUAL_ENV = prefix;
    prependDirs.push(pathMod.join(prefix, platform === 'win32' ? 'Scripts' : 'bin'));
  }
  const treatAsConda = Boolean(meta.isConda || (platform === 'win32' && isCondaLikePath(executable, platform)));
  if (platform === 'win32' && treatAsConda && prefix) {
    out.CONDA_PREFIX = prefix;
    prependDirs.push(
      pathMod.join(prefix, 'Library', 'bin'),
      pathMod.join(prefix, 'Library', 'mingw-w64', 'bin'),
      pathMod.join(prefix, 'Library', 'usr', 'bin'),
      pathMod.join(prefix, 'Scripts'),
      prefix
    );
  } else if (platform === 'win32' && meta.inVenv && basePrefix && basePrefix.toLowerCase() !== prefix.toLowerCase()) {
    const baseLooksConda = Boolean(meta.baseIsConda || hasCondaMetaInDir(basePrefix) || isCondaLikePath(pathMod.join(basePrefix, 'python.exe'), platform));
    if (baseLooksConda) {
      prependDirs.push(
        pathMod.join(basePrefix, 'Library', 'bin'),
        pathMod.join(basePrefix, 'Library', 'mingw-w64', 'bin'),
        pathMod.join(basePrefix, 'Library', 'usr', 'bin')
      );
    }
  }
  if (prependDirs.length) {
    const existing = String(out[pathKey] || '').split(sep).filter(Boolean);
    const seen = new Set();
    const merged = [];
    for (const dir of [...prependDirs, ...existing]) {
      const norm = platform === 'win32' ? dir.toLowerCase() : dir;
      if (!dir || seen.has(norm)) continue;
      seen.add(norm);
      merged.push(dir);
    }
    out[pathKey] = merged.join(sep);
  }
  return out;
}

function readManagedVenvMarker(venvDir, fsImpl = fs) {
  try {
    const markerPath = path.join(venvDir, VISUAL_EXPLAIN_MANAGED_VENV_MARKER);
    const st = lstatIfPresent(markerPath, fsImpl);
    if (!st || !st.isFile() || st.isSymbolicLink() || st.nlink !== 1 || st.size > 65536) return null;
    const raw = fsImpl.readFileSync(markerPath, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed?.managedBy !== VISUAL_EXPLAIN_MANAGED_VENV_TAG || parsed?.purpose !== 'visual-explain') return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeManagedVenvMarker(venvDir, meta = {}) {
  const markerPath = path.join(venvDir, VISUAL_EXPLAIN_MANAGED_VENV_MARKER);
  const existing = lstatIfPresent(markerPath);
  if (existing && (existing.isSymbolicLink() || !existing.isFile())) {
    throw new Error('managed_venv_untrusted');
  }
  const payload = {
    managedBy: VISUAL_EXPLAIN_MANAGED_VENV_TAG,
    purpose: 'visual-explain',
    version: 1,
    createdAt: new Date().toISOString(),
    creator: String(meta.creator || 'venv'),
    basePython: typeof meta.basePython === 'string' ? meta.basePython : ''
  };
  writeFileAtomic(markerPath, JSON.stringify(payload, null, 2) + '\n', 0o600, (...targets) => {
    for (const t of targets) {
      const st = lstatIfPresent(t);
      if (st && (st.isSymbolicLink() || !st.isFile())) throw new Error('managed_venv_untrusted');
    }
  });
}

function validateManagedVenvDirSafe(venvDir, options = {}) {
  const platform = options.platform || process.platform;
  const pathMod = platform === 'win32' ? path.win32 : path.posix;
  const target = String(venvDir || '').trim();
  if (!target || /[\x00-\x1f\x7f"]/.test(target)) {
    return { ok: false, reason: 'managed_venv_untrusted' };
  }
  const parsedRoot = pathMod.parse(target).root;
  if (!parsedRoot || normalizeWinPathForCompareFallback(target, platform) === normalizeWinPathForCompareFallback(parsedRoot, platform)) {
    return { ok: false, reason: 'managed_venv_untrusted' };
  }
  const homeDir = options.homeDir || os.homedir();
  if (homeDir && normalizeWinPathForCompareFallback(target, platform) === normalizeWinPathForCompareFallback(homeDir, platform)) {
    return { ok: false, reason: 'managed_venv_untrusted' };
  }
  const safe = resolveLocalPathSafe(target, {
    mustExist: false, allowAncestorJunction: true, allowLeafSymlink: false, platform
  });
  if (!safe.ok) return { ok: false, reason: 'managed_venv_untrusted', detail: safe.errorCode || safe.reason };
  const dirStat = lstatIfPresent(target);
  if (dirStat) {
    if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
      return { ok: false, reason: 'managed_venv_untrusted' };
    }
    const marker = readManagedVenvMarker(target);
    if (marker) {
      const cfgStat = lstatIfPresent(path.join(target, 'pyvenv.cfg'));
      if (cfgStat && (cfgStat.isSymbolicLink() || !cfgStat.isFile() || cfgStat.nlink !== 1)) {
        return { ok: false, reason: 'managed_venv_untrusted' };
      }
      for (const binSub of ['Scripts', 'bin']) {
        const subStat = lstatIfPresent(path.join(target, binSub));
        if (subStat && (subStat.isSymbolicLink() || !subStat.isDirectory())) {
          return { ok: false, reason: 'managed_venv_untrusted' };
        }
      }
      return { ok: true, exists: true, trustedExisting: true, emptyExisting: false, marker, resolvedDir: safe.realPath || target };
    }
    try {
      const entries = fs.readdirSync(target);
      if (entries.length === 0) {
        return { ok: true, exists: true, trustedExisting: false, emptyExisting: true, marker: null, resolvedDir: safe.realPath || target };
      }
    } catch {
      return { ok: false, reason: 'managed_venv_untrusted' };
    }
    return { ok: false, reason: 'managed_venv_untrusted' };
  }
  return { ok: true, exists: false, trustedExisting: false, emptyExisting: false, marker: null, resolvedDir: safe.realPath || target };
}

function isDirectoryWritableForInstall(dirPath) {
  if (!dirPath || typeof dirPath !== 'string') return true;
  let fd = null;
  let probeFile = '';
  try {
    if (!fs.existsSync(dirPath)) return false;
    probeFile = path.join(dirPath, `.acv-write-probe-${process.pid}-${crypto.randomBytes(4).toString('hex')}`);
    fd = fs.openSync(probeFile, fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_WRONLY, 0o600);
  } catch (err) {
    if (err && (err.code === 'EACCES' || err.code === 'EPERM' || err.code === 'EROFS')) return false;
    return false;
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch {  }
    }
    if (probeFile) {
      try { fs.unlinkSync(probeFile); } catch {  }
    }
  }
  return true;
}

function sanitizeInstallLogTail(rawText, options = {}) {
  let text = String(rawText || '');
  if (!text) return '';
  text = text.replace(/\b(https?|socks5h?):\/\/([^/\s:@]+):([^/\s@]+)@/gi, '$1://***:***@');
  text = text.replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, '$1***');
  text = text.replace(/([?&](?:token|api[_-]?key|password|passwd|secret|auth)=)[^&\s]+/gi, '$1***');
  const homes = Array.from(new Set([
    typeof options.homeDir === 'string' ? options.homeDir.trim() : '',
    os.homedir()
  ].filter(Boolean)));
  for (const h of homes) {
    const escapedWin = escapeRegExpLiteral(h.replace(/\//g, '\\'));
    const escapedPosix = escapeRegExpLiteral(h.replace(/\\/g, '/'));
    text = text.replace(new RegExp(escapedWin, 'gi'), '~');
    if (escapedPosix !== escapedWin) text = text.replace(new RegExp(escapedPosix, 'gi'), '~');
  }
  text = text.replace(/[A-Za-z]:\\Users\\[^\\\s/:*?"<>|]+/gi, '~');
  text = text.replace(/\/(?:Users|home)\/[^/\s:]+/g, '~');
  return text.slice(-4000);
}

function sanitizeInstallErrorDetail(rawText, options = {}) {
  const sanitized = sanitizeInstallLogTail(rawText, options);
  if (!sanitized) return '';
  const lines = sanitized
    .split(/\r?\n/)
    .map(l => l.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  if (!lines.length) return '';
  const priority = lines.filter(l => /^(?:error:|fatal:|permissionerror:|sslerror:|oserror:|filenotfounderror:|modulenotfounderror:|×|hint:)/i.test(l)
    || /externally-managed-environment|no module named|access is denied|certificate_verify_failed|dll load failed|connection|timed out/i.test(l));
  const picked = (priority.length ? priority.slice(-2) : lines.slice(-2)).join(' | ');
  return picked.length > 240 ? picked.slice(0, 237) + '...' : picked;
}

function classifyInstallFailure(exitCode, logText, fallbackReason = 'install_failed') {
  if (exitCode === 124) return 'install_timeout';
  const text = String(logText || '');
  if (/externally-managed-environment|PEP\s*668/i.test(text)) return 'externally_managed';
  if (/No module named ['"]?pip['"]?|pip is not installed/i.test(text)) return 'pip_missing';
  if (/ensurepip is not available|No module named ['"]?venv['"]?|python3(?:\.\d+)?-venv/i.test(text)) return 'venv_module_missing';
  if (/PermissionError|Access is denied|WinError 5|\bEACCES\b|\bEPERM\b|Read-only file system|not writable/i.test(text)) return 'permission_denied';
  if (/SSLError|CERTIFICATE_VERIFY_FAILED|DLL load failed.*_ssl|No module named ['"]?_ssl['"]?|ssl module in Python is not available|tls.*certificate|self[- ]signed certificate/i.test(text)) return 'ssl_error';
  if (/Temporary failure in name resolution|NameResolutionError|ConnectionError|ProxyError|ReadTimeoutError|NewConnectionError|Failed to establish a new connection|Could not find a version|No matching distribution|getaddrinfo failed|Network is unreachable|ConnectTimeout|timed out|failed to download|error sending request/i.test(text)) return 'network_error';
  return fallbackReason || 'install_failed';
}

async function discoverTrustedUvBinary(options = {}) {
  if (typeof options._discoverUvBinary === 'function') {
    return options._discoverUvBinary(options);
  }
  const platform = options.platform || process.platform;
  const env = options.env || process.env;
  const homeDir = options.homeDir || os.homedir();
  const pathMod = platform === 'win32' ? path.win32 : path.posix;
  const sep = platform === 'win32' ? ';' : ':';
  const uvName = platform === 'win32' ? 'uv.exe' : 'uv';

  const blockedWorkspaceRoots = [];
  const blockedExactDirs = [];
  const homeNorm = homeDir ? normalizeWinPathForCompareFallback(homeDir, platform) : '';
  const localAppData = getEnvValueCaseInsensitive(env, 'LOCALAPPDATA');
  const programData = getEnvValueCaseInsensitive(env, 'ProgramData');
  const standardSafeBinDirs = new Set([
    homeDir ? normalizeWinPathForCompareFallback(pathMod.join(homeDir, '.local', 'bin'), platform) : '',
    homeDir ? normalizeWinPathForCompareFallback(pathMod.join(homeDir, '.cargo', 'bin'), platform) : '',
    platform === 'win32' && localAppData ? normalizeWinPathForCompareFallback(pathMod.join(localAppData, 'uv', 'bin'), platform) : '',
    platform !== 'win32' ? '/opt/homebrew/bin' : '',
    platform !== 'win32' ? '/usr/local/bin' : '',
    platform !== 'win32' ? '/usr/bin' : ''
  ].filter(Boolean));
  const normalizeRealDir = (rawDir) => {
    try {
      const realDir = typeof fs.realpathSync.native === 'function' ? fs.realpathSync.native(rawDir) : fs.realpathSync(rawDir);
      return platform === 'win32' && /^\\\\\?\\[A-Za-z]:[\\/]/.test(realDir) ? realDir.slice(4) : realDir;
    } catch {
      return pathMod.resolve(rawDir);
    }
  };
  for (const [rawDir, isExplicitWorkspace] of [[process.cwd(), false], [options.workspaceDir, true]]) {
    if (typeof rawDir !== 'string' || !rawDir.trim()) continue;
    const realDir = normalizeRealDir(rawDir);
    const normDir = normalizeWinPathForCompareFallback(realDir, platform);
    const rootNorm = normalizeWinPathForCompareFallback(pathMod.parse(realDir).root, platform);
    if (!normDir || standardSafeBinDirs.has(normDir)) continue;
    blockedExactDirs.push(normDir);
    if (normDir !== rootNorm && (isExplicitWorkspace || normDir !== homeNorm)) {
      blockedWorkspaceRoots.push(realDir);
    }
  }
  const isInsideBlockedRoot = (candidateRealPath) => {
    const candDir = pathMod.dirname(candidateRealPath);
    const candDirNorm = normalizeWinPathForCompareFallback(candDir, platform);
    if (standardSafeBinDirs.has(candDirNorm)) return false;
    if (blockedExactDirs.includes(candDirNorm)) return true;
    for (const root of blockedWorkspaceRoots) {
      if (isPathWithinRoot(candDir, root, platform) || candDirNorm === normalizeWinPathForCompareFallback(root, platform)) {
        return true;
      }
    }
    return false;
  };

  const skipSystemStandardDirs = options.skipSystemStandardDirs === true;
  const candidates = [];
  if (platform === 'win32') {
    if (homeDir) {
      candidates.push(pathMod.join(homeDir, '.local', 'bin', 'uv.exe'));
      candidates.push(pathMod.join(homeDir, '.cargo', 'bin', 'uv.exe'));
    }
    if (localAppData) {
      candidates.push(pathMod.join(localAppData, 'uv', 'bin', 'uv.exe'));
      if (!skipSystemStandardDirs) {
        candidates.push(pathMod.join(localAppData, 'Microsoft', 'WinGet', 'Links', 'uv.exe'));
      }
    }
    if (!skipSystemStandardDirs && programData) {
      candidates.push(pathMod.join(programData, 'chocolatey', 'bin', 'uv.exe'));
    }
  } else {
    if (homeDir) {
      candidates.push(pathMod.join(homeDir, '.local', 'bin', 'uv'));
      candidates.push(pathMod.join(homeDir, '.cargo', 'bin', 'uv'));
    }
    if (!skipSystemStandardDirs) {
      candidates.push('/opt/homebrew/bin/uv', '/usr/local/bin/uv', '/usr/bin/uv');
    }
  }
  const rawPathVal = getMergedPathEnvValue(env, platform);
  for (const rawEntry of String(rawPathVal).split(sep)) {
    const dir = rawEntry.trim().replace(/^"(.*)"$/, '$1');
    if (!dir || dir === '.' || !pathMod.isAbsolute(dir)) continue;
    if (isWindowsAppsPythonStub(pathMod.join(dir, uvName), platform)) continue;
    candidates.push(pathMod.join(dir, uvName));
  }

  const seen = new Set();
  const safeCwd = resolveSafeSubprocessCwd(options);
  const cleanEnv = buildVisualPythonSubprocessEnv(env, '', {}, platform);
  for (const cand of candidates) {
    if (!cand || /[\x00-\x1f\x7f"]/.test(cand) || !pathMod.isAbsolute(cand)) continue;
    if (isWindowsAppsPythonStub(cand, platform)) continue;
    const baseName = pathMod.basename(cand);
    if (!/^uv(?:\.exe)?$/i.test(baseName)) continue;
    const normCand = normalizeWinPathForCompareFallback(cand, platform);
    if (!normCand || seen.has(normCand)) continue;
    seen.add(normCand);
    const safe = resolveLocalPathSafe(cand, {
      mustExist: true, allowAncestorJunction: true, allowLeafSymlink: true, requireFile: true, platform
    });
    if (!safe.ok || !safe.realPath) continue;
    const realBaseName = pathMod.basename(safe.realPath);
    if (!/^uv(?:-[a-z0-9._-]+)?(?:\.exe)?$/i.test(realBaseName)) continue;
    if (isWindowsAppsPythonStub(safe.realPath, platform)) continue;
    if (isInsideBlockedRoot(safe.realPath) || isInsideBlockedRoot(cand)) continue;
    const verRes = await execFileTextAsync(safe.realPath, ['--version'], {
      timeout: 2000,
      maxBuffer: 4096,
      cwd: safeCwd,
      env: { ...cleanEnv, UV_NO_PROJECT: '1', UV_PYTHON_DOWNLOADS: 'never' }
    });
    if (!verRes.ok) continue;
    const firstLine = verRes.stdout.trim().split(/\r?\n/)[0] || '';
    const match = firstLine.match(/^uv\s+(\d+\.\d+(?:\.\d+)?[^\s]*)/i);
    if (match) {
      return { ok: true, executable: safe.realPath, version: match[1] };
    }
  }
  return null;
}

function execFileTextAsync(exe, args, opts = {}) {
  return new Promise(resolve => {
    try {
      childProcess.execFile(exe, args, {
        windowsHide: true,
        timeout: opts.timeout || 2500,
        maxBuffer: opts.maxBuffer || 65536,
        shell: false,
        env: opts.env || process.env,
        cwd: opts.cwd
      }, (err, stdout, stderr) => {
        resolve({ ok: !err, stdout: String(stdout || ''), stderr: String(stderr || ''), err });
      });
    } catch (err) {
      resolve({ ok: false, stdout: '', stderr: '', err });
    }
  });
}

function condaPythonInPrefix(prefixDir, platform = process.platform) {
  if (!prefixDir) return '';
  return platform === 'win32'
    ? path.join(prefixDir, 'python.exe')
    : path.join(prefixDir, 'bin', 'python');
}

function resolveCondaPythonInPrefix(prefixDir, platform = process.platform) {
  if (!prefixDir) return '';
  const probes = platform === 'win32'
    ? [path.join(prefixDir, 'python.exe')]
    : [path.join(prefixDir, 'bin', 'python'), path.join(prefixDir, 'bin', 'python3')];
  for (const p of probes) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {  }
  }
  return '';
}

function venvPythonInPrefix(prefixDir, platform = process.platform) {
  if (!prefixDir) return '';
  const probes = platform === 'win32'
    ? [path.join(prefixDir, 'Scripts', 'python.exe'), path.join(prefixDir, 'python.exe')]
    : [path.join(prefixDir, 'bin', 'python3'), path.join(prefixDir, 'bin', 'python')];
  for (const p of probes) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {  }
  }
  return '';
}

function condaNameFromPrefix(prefixDir, baseHint = '') {
  if (!prefixDir) return 'conda';
  const norm = prefixDir.replace(/[\\/]+$/, '');
  const base = path.basename(norm);
  if (baseHint && norm.toLowerCase() === baseHint.replace(/[\\/]+$/, '').toLowerCase()) return 'conda:base';
  if (/^(?:anaconda3?|miniconda3?|miniforge3?|mambaforge|micromamba|conda)$/i.test(base)) return 'conda:base';
  return 'conda:' + base;
}

async function discoverVisualExplainCandidates(options = {}) {
  const platform = options.platform || process.platform;
  const env = options.env || process.env;
  const homeDir = options.homeDir || os.homedir();
  const virtualEnv = getEnvValueCaseInsensitive(env, 'VIRTUAL_ENV').trim();
  const condaPrefix = getEnvValueCaseInsensitive(env, 'CONDA_PREFIX').trim();
  const condaExe = getEnvValueCaseInsensitive(env, 'CONDA_EXE').trim();
  const mambaRootPrefix = getEnvValueCaseInsensitive(env, 'MAMBA_ROOT_PREFIX').trim();
  const localAppData = getEnvValueCaseInsensitive(env, 'LOCALAPPDATA').trim();
  const appData = getEnvValueCaseInsensitive(env, 'APPDATA').trim();
  const programFiles = getEnvValueCaseInsensitive(env, 'ProgramFiles').trim();
  const uvProjectEnv = getEnvValueCaseInsensitive(env, 'UV_PROJECT_ENVIRONMENT').trim();
  const uvPythonInstallDir = getEnvValueCaseInsensitive(env, 'UV_PYTHON_INSTALL_DIR').trim();
  const poetryVenvsPath = getEnvValueCaseInsensitive(env, 'POETRY_VIRTUALENVS_PATH').trim();
  const pyenvRoot = getEnvValueCaseInsensitive(env, 'PYENV_ROOT').trim();
  const pyenvDir = getEnvValueCaseInsensitive(env, 'PYENV').trim();
  const agMeterPython = getEnvValueCaseInsensitive(env, 'AG_METER_PYTHON').trim();
  const candidates = [];
  const pushCand = (executable, meta) => {
    if (!executable || typeof executable !== 'string') return;
    const trimmed = executable.trim().replace(/^"(.*)"$/, '$1');
    if (!trimmed || isWindowsAppsPythonStub(trimmed, platform) || isUvToolsPath(trimmed)) return;
    candidates.push({ executable: trimmed, ...meta });
  };

  try {
    const managedVenvDir = getVisualExplainManagedVenvDir(options);
    const managedCheck = validateManagedVenvDirSafe(managedVenvDir, options);
    if (managedCheck.ok && managedCheck.trustedExisting) {
      const managedVenvPy = venvPythonInPrefix(managedVenvDir, platform);
      if (managedVenvPy) {
        pushCand(managedVenvPy, {
          tier: 1, tierLabel: 'Plugin Venv', source: 'plugin-venv',
          name: 'acv:visual-explain', isManagedVenv: true
        });
      }
    }
  } catch {  }

  if (virtualEnv) {
    const activeVenvPy = venvPythonInPrefix(virtualEnv, platform);
    if (activeVenvPy) {
      const venvBase = path.basename(virtualEnv.replace(/[\\/]+$/, '')) || 'venv';
      pushCand(activeVenvPy, {
        tier: 1, tierLabel: 'Virtual Env', source: 'venv-active', isActiveEnv: true,
        name: 'venv:' + venvBase
      });
    }
  }
  const condaRoots = [];
  if (condaPrefix) {
    pushCand(resolveCondaPythonInPrefix(condaPrefix, platform) || condaPythonInPrefix(condaPrefix, platform), {
      tier: 1, tierLabel: 'Conda', source: 'conda-active', isActiveConda: true, isActiveEnv: true,
      name: condaNameFromPrefix(condaPrefix)
    });
  }
  const condaBins = [];
  if (condaExe) condaBins.push(condaExe);
  const discoveredCondaRoots = new Set();
  const addCondaRootFromBin = (binPath) => {
    if (!binPath || typeof binPath !== 'string') return;
    const dir = path.dirname(binPath.trim());
    const base = path.basename(dir).toLowerCase();
    if (base === 'bin' && path.basename(path.dirname(dir)).toLowerCase() === 'library') {
      discoveredCondaRoots.add(path.dirname(path.dirname(dir)));
    } else if (base === 'condabin' || base === 'scripts' || base === 'bin') {
      discoveredCondaRoots.add(path.dirname(dir));
    } else {
      discoveredCondaRoots.add(dir);
    }
  };
  if (condaExe) addCondaRootFromBin(condaExe);
  const pathSep = platform === 'win32' ? ';' : ':';
  for (const rawDir of getMergedPathEnvValue(env, platform).split(pathSep)) {
    const dir = rawDir.trim().replace(/^"(.*)"$/, '$1');
    if (!dir || !/(?:conda|mamba|miniforge)/i.test(dir)) continue;
    const base = path.basename(dir).toLowerCase();
    if (base === 'bin' && path.basename(path.dirname(dir)).toLowerCase() === 'library') {
      discoveredCondaRoots.add(path.dirname(path.dirname(dir)));
    } else if (base === 'condabin' || base === 'scripts' || base === 'bin') {
      discoveredCondaRoots.add(path.dirname(dir));
    } else {
      discoveredCondaRoots.add(dir);
    }
  }
  if (platform === 'win32') {
    for (const cmd of ['conda', 'mamba']) {
      const whereRes = await execFileTextAsync('where', [cmd], { timeout: 1500, env });
      if (whereRes.ok) {
        for (const line of whereRes.stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean)) {
          if (fs.existsSync(line)) {
            if (/\.exe$/i.test(line)) condaBins.push(line);
            addCondaRootFromBin(line);
          }
        }
      }
    }
  } else {
    const whichConda = await execFileTextAsync('which', ['-a', 'conda', 'mamba'], { timeout: 1500, env });
    if (whichConda.ok) {
      for (const line of whichConda.stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean)) {
        if (fs.existsSync(line)) {
          condaBins.push(line);
          addCondaRootFromBin(line);
        }
      }
    }
  }
  if (mambaRootPrefix) discoveredCondaRoots.add(mambaRootPrefix);
  const micromambaRoots = [
    homeDir ? path.join(homeDir, 'micromamba') : '',
    platform === 'win32' && localAppData ? path.join(localAppData, 'micromamba') : ''
  ].filter(Boolean);
  const standardCondaRoots = platform === 'win32'
    ? [
      'C:\\ProgramData\\Anaconda3',
      'C:\\ProgramData\\Miniconda3',
      homeDir ? path.join(homeDir, 'Anaconda3') : '',
      homeDir ? path.join(homeDir, 'Miniconda3') : '',
      homeDir ? path.join(homeDir, 'Miniforge3') : '',
      homeDir ? path.join(homeDir, 'Mambaforge') : '',
      localAppData ? path.join(localAppData, 'anaconda3') : '',
      localAppData ? path.join(localAppData, 'miniconda3') : '',
      localAppData ? path.join(localAppData, 'Continuum', 'anaconda3') : '',
      ...micromambaRoots
    ].filter(Boolean)
    : [
      homeDir ? path.join(homeDir, 'anaconda3') : '',
      homeDir ? path.join(homeDir, 'miniconda3') : '',
      homeDir ? path.join(homeDir, 'miniforge3') : '',
      homeDir ? path.join(homeDir, 'mambaforge') : '',
      '/opt/conda', '/opt/anaconda3', '/opt/miniconda3',
      ...micromambaRoots
    ].filter(Boolean);
  const commonCondaRoots = Array.from(new Set([...discoveredCondaRoots, ...standardCondaRoots]));

  for (const root of commonCondaRoots) {
    try {
      const rootPy = resolveCondaPythonInPrefix(root, platform);
      if (rootPy) {
        condaRoots.push(root);
        pushCand(rootPy, {
          tier: 1, tierLabel: 'Conda', source: 'conda-root', name: condaNameFromPrefix(root, root)
        });
        const bin = platform === 'win32' ? path.join(root, 'Scripts', 'conda.exe') : path.join(root, 'bin', 'conda');
        if (fs.existsSync(bin)) condaBins.push(bin);
      }
      const envsDir = path.join(root, 'envs');
      if (fs.existsSync(envsDir)) {
        for (const ent of fs.readdirSync(envsDir, { withFileTypes: true })) {
          if (!ent.isDirectory() && !ent.isSymbolicLink()) continue;
          if (ent.name.startsWith('.')) continue;
          const subPrefix = path.join(envsDir, ent.name);
          const py = resolveCondaPythonInPrefix(subPrefix, platform);
          if (py) {
            pushCand(py, { tier: 1, tierLabel: 'Conda', source: 'conda-env', name: 'conda:' + ent.name });
          }
        }
      }
    } catch {  }
  }
  condaBins.push(platform === 'win32' ? 'conda.exe' : 'conda');

  if (homeDir) {
    try {
      const envTxtPath = path.join(homeDir, '.conda', 'environments.txt');
      if (fs.existsSync(envTxtPath)) {
        const lines = fs.readFileSync(envTxtPath, 'utf8').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
        for (const prefix of lines) {
          const py = resolveCondaPythonInPrefix(prefix, platform);
          if (py) {
            pushCand(py, {
              tier: 1, tierLabel: 'Conda', source: 'conda-envtxt',
              name: condaNameFromPrefix(prefix, condaRoots[0] || '')
            });
          }
        }
      }
    } catch {  }
  }

  for (const cbin of Array.from(new Set(condaBins)).slice(0, 3)) {
    const res = await execFileTextAsync(cbin, ['info', '--envs', '--json'], { timeout: 2500, env });
    if (res.ok && res.stdout.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(res.stdout);
        const list = Array.isArray(parsed.envs) ? parsed.envs : [];
        for (const prefix of list) {
          if (typeof prefix !== 'string' || !prefix.trim()) continue;
          const py = resolveCondaPythonInPrefix(prefix.trim(), platform);
          if (py) {
            pushCand(py, {
              tier: 1, tierLabel: 'Conda', source: 'conda-cli',
              name: condaNameFromPrefix(prefix.trim(), list[0] || '')
            });
          }
        }
        break;
      } catch {  }
    }
  }

  const scanSubEnvs = (roots, metaBuilder, maxPerRoot = 6) => {
    for (const rootDir of Array.from(new Set(roots.filter(Boolean)))) {
      try {
        if (!fs.existsSync(rootDir)) continue;
        let found = 0;
        for (const ent of fs.readdirSync(rootDir, { withFileTypes: true })) {
          if (!ent.isDirectory() && !ent.isSymbolicLink()) continue;
          if (ent.name.startsWith('.')) continue;
          const subDir = path.join(rootDir, ent.name);
          const py = venvPythonInPrefix(subDir, platform);
          if (!py) continue;
          pushCand(py, metaBuilder(ent.name, subDir));
          if (++found >= maxPerRoot) break;
        }
      } catch {  }
    }
  };
  if (uvProjectEnv) {
    const uvProjPy = venvPythonInPrefix(uvProjectEnv, platform);
    if (uvProjPy) {
      const uvBase = path.basename(uvProjectEnv.replace(/[\\/]+$/, '')) || 'project';
      pushCand(uvProjPy, {
        tier: 1, tierLabel: 'uv', source: 'uv-project',
        isActiveEnv: true, isProjectLocked: true, name: 'uv:' + uvBase
      });
    }
  }

  const uvPythonRoots = [
    uvPythonInstallDir,
    platform === 'win32' && appData ? path.join(appData, 'uv', 'python') : '',
    platform === 'win32' && localAppData ? path.join(localAppData, 'uv', 'python') : '',
    platform !== 'win32' && homeDir ? path.join(homeDir, '.local', 'share', 'uv', 'python') : ''
  ];
  scanSubEnvs(uvPythonRoots, dirName => ({
    tier: 2, tierLabel: 'uv Python', source: 'uv-python', isBaseRuntime: true, name: 'uv:' + dirName
  }));

  const poetryVenvRoots = [
    poetryVenvsPath,
    platform === 'win32' && localAppData ? path.join(localAppData, 'pypoetry', 'Cache', 'virtualenvs') : '',
    platform === 'darwin' && homeDir ? path.join(homeDir, 'Library', 'Caches', 'pypoetry', 'virtualenvs') : '',
    platform !== 'win32' && homeDir ? path.join(homeDir, '.cache', 'pypoetry', 'virtualenvs') : ''
  ];
  scanSubEnvs(poetryVenvRoots, dirName => ({
    tier: 1, tierLabel: 'Poetry', source: 'poetry-venv', isProjectLocked: true, name: 'poetry:' + dirName
  }));

  const pyenvRoots = [
    pyenvRoot ? path.join(pyenvRoot, 'versions') : '',
    pyenvDir ? path.join(pyenvDir, 'versions') : '',
    platform === 'win32' && homeDir ? path.join(homeDir, '.pyenv', 'pyenv-win', 'versions') : '',
    homeDir ? path.join(homeDir, '.pyenv', 'versions') : ''
  ];
  for (const rootDir of Array.from(new Set(pyenvRoots.filter(Boolean)))) {
    try {
      if (!fs.existsSync(rootDir)) continue;
      let foundBase = 0;
      let foundVenv = 0;
      for (const ent of fs.readdirSync(rootDir, { withFileTypes: true })) {
        if (!ent.isDirectory() && !ent.isSymbolicLink()) continue;
        if (ent.name.startsWith('.')) continue;
        const verDir = path.join(rootDir, ent.name);
        const envsSubDir = path.join(verDir, 'envs');
        if (fs.existsSync(envsSubDir)) {
          try {
            for (const subEnt of fs.readdirSync(envsSubDir, { withFileTypes: true })) {
              if (!subEnt.isDirectory() && !subEnt.isSymbolicLink()) continue;
              if (subEnt.name.startsWith('.')) continue;
              const subPy = venvPythonInPrefix(path.join(envsSubDir, subEnt.name), platform);
              if (!subPy) continue;
              pushCand(subPy, { tier: 1, tierLabel: 'pyenv-venv', source: 'pyenv-venv', name: 'pyenv:' + subEnt.name });
              if (++foundVenv >= 8) break;
            }
          } catch {  }
        }
        const py = venvPythonInPrefix(verDir, platform);
        if (!py) continue;
        if (hasPyvenvCfgInDir(verDir)) {
          if (foundVenv < 8) {
            pushCand(py, { tier: 1, tierLabel: 'pyenv-venv', source: 'pyenv-venv', name: 'pyenv:' + ent.name });
            foundVenv++;
          }
        } else if (foundBase < 6) {
          pushCand(py, { tier: 2, tierLabel: 'pyenv', source: 'pyenv', isBaseRuntime: true, name: 'pyenv:' + ent.name });
          foundBase++;
        }
      }
    } catch {  }
  }

  if (agMeterPython) {
    pushCand(agMeterPython, { tier: 2, tierLabel: 'Local Python', source: 'env-override', name: 'Local Python' });
  }
  if (platform === 'win32') {
    const pyLauncher = await execFileTextAsync('py', ['-0p'], { timeout: 1500, env });
    if (pyLauncher.ok) {
      for (const line of pyLauncher.stdout.split(/\r?\n/)) {
        const m = line.match(/([A-Za-z]:\\[^\r\n]+python[^\\/\r\n]*\.exe)/i);
        if (m && fs.existsSync(m[1])) {
          pushCand(m[1], { tier: 2, tierLabel: 'Local Python', source: 'py-launcher', name: 'Local Python' });
        }
      }
    }
    const wherePy = await execFileTextAsync('where', ['python'], { timeout: 1500, env });
    if (wherePy.ok) {
      for (const line of wherePy.stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean)) {
        if (fs.existsSync(line)) {
          pushCand(line, { tier: 2, tierLabel: 'Local Python', source: 'path', name: 'Local Python' });
        }
      }
    }
    const localRoots = [
      localAppData ? path.join(localAppData, 'Programs', 'Python') : '',
      programFiles ? path.join(programFiles, 'Python') : ''
    ].filter(Boolean);
    for (const base of localRoots) {
      try {
        if (!fs.existsSync(base)) continue;
        for (const ent of fs.readdirSync(base, { withFileTypes: true })) {
          if ((!ent.isDirectory() && !ent.isSymbolicLink()) || !/^python/i.test(ent.name)) continue;
          const exe = path.join(base, ent.name, 'python.exe');
          if (fs.existsSync(exe)) {
            pushCand(exe, { tier: 2, tierLabel: 'Local Python', source: 'local-dir', name: ent.name });
          }
        }
      } catch {  }
    }
  } else {
    const whichPy = await execFileTextAsync('which', ['-a', 'python3', 'python'], { timeout: 1500, env });
    if (whichPy.ok) {
      for (const line of whichPy.stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean)) {
        if (fs.existsSync(line)) {
          pushCand(line, { tier: 2, tierLabel: 'Local Python', source: 'path', name: 'Local Python' });
        }
      }
    }
    for (const p of ['/opt/homebrew/bin/python3', '/usr/local/bin/python3', '/usr/bin/python3']) {
      if (fs.existsSync(p)) pushCand(p, { tier: 2, tierLabel: 'Local Python', source: 'local-dir', name: 'Local Python' });
    }
  }

  try {
    const managedDir = getManagedPythonDir(options);
    const managedExe = platform === 'win32' ? path.join(managedDir, 'python.exe') : path.join(managedDir, 'bin', 'python3');
    if (fs.existsSync(managedExe)) {
      pushCand(managedExe, { tier: 3, tierLabel: 'Antigravity Bundled', source: 'bundled', name: 'Antigravity Python' });
    }
    const hostPython = platform === 'win32'
      ? path.join(path.dirname(process.execPath), 'resources', 'python', 'python.exe')
      : path.join(path.dirname(process.execPath), 'resources', 'python', 'bin', 'python3');
    if (fs.existsSync(hostPython)) {
      pushCand(hostPython, { tier: 3, tierLabel: 'Antigravity Bundled', source: 'bundled', name: 'Antigravity Python' });
    }
  } catch {  }

  return candidates;
}

async function probeSingleVisualPython(executable, options = {}) {
  if (typeof options._probeExecutable === 'function') {
    return options._probeExecutable(executable);
  }
  const platform = options.platform || process.platform;
  const probeEnv = buildVisualPythonSubprocessEnv(options.env || process.env, executable, {
    isConda: isCondaLikePath(executable, platform)
  }, platform);
  const res = await execFileTextAsync(executable, ['-B', '-c', VISUAL_EXPLAIN_ENV_PROBE_PY], {
    timeout: 2500,
    maxBuffer: 32768,
    cwd: resolveSafeSubprocessCwd(options),
    env: probeEnv
  });
  if (!res.ok) return null;
  const line = res.stdout.trim().split(/\r?\n/).pop() || '';
  if (!line.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(line);
    if (parsed.major !== 3) return null;
    const pkgs = parsed.packages || {};
    return {
      major: 3,
      minor: Number(parsed.minor) || 0,
      micro: Number(parsed.micro) || 0,
      version: String(parsed.version || `3.${parsed.minor || 0}`),
      executable: typeof parsed.executable === 'string' && parsed.executable.trim() ? parsed.executable.trim() : executable,
      prefix: typeof parsed.prefix === 'string' ? parsed.prefix.trim() : '',
      basePrefix: typeof parsed.basePrefix === 'string' ? parsed.basePrefix.trim() : '',
      sitePackages: typeof parsed.sitePackages === 'string' ? parsed.sitePackages.trim() : '',
      inVenv: parsed.inVenv === true,
      isConda: parsed.isConda === true,
      baseIsConda: parsed.baseIsConda === true,
      externallyManaged: parsed.externallyManaged === true,
      hasPip: parsed.hasPip === true,
      hasVenv: parsed.hasVenv === true,
      hasEnsurepip: parsed.hasEnsurepip === true,
      isEmbeddable: parsed.isEmbeddable === true,
      isUvVenv: parsed.isUvVenv === true,
      packages: {
        matplotlib: pkgs.matplotlib === true,
        pillow: pkgs.pillow === true,
        numpy: pkgs.numpy === true,
        seaborn: pkgs.seaborn === true
      }
    };
  } catch {
    return null;
  }
}

function normalizeProbedEnvMetadata(cand = {}, info = {}, platform = process.platform) {
  const exe = cand.executable || info.executable || '';
  const prefix = (typeof info.prefix === 'string' && info.prefix.trim())
    ? info.prefix.trim()
    : inferVisualEnvPrefix(exe, platform);
  const src = String(cand.source || '');
  const isManagedVenv = Boolean(cand.isManagedVenv || src === 'plugin-venv');
  const isEmbeddable = typeof info.isEmbeddable === 'boolean'
    ? info.isEmbeddable
    : (src === 'bundled' && hasEmbeddablePthFile(exe));
  const isConda = typeof info.isConda === 'boolean'
    ? info.isConda
    : (src.startsWith('conda') || cand.tierLabel === 'Conda' || isCondaLikePath(exe, platform));
  const inVenv = typeof info.inVenv === 'boolean'
    ? info.inVenv
    : (isManagedVenv || src === 'venv-active' || src === 'uv-project' || src === 'poetry-venv' || src === 'pyenv-venv' || hasPyvenvCfgInDir(prefix));
  const externallyManaged = typeof info.externallyManaged === 'boolean' ? info.externallyManaged : false;
  const hasPip = typeof info.hasPip === 'boolean' ? info.hasPip : !isEmbeddable;
  const hasVenv = typeof info.hasVenv === 'boolean' ? info.hasVenv : !isEmbeddable;
  const hasEnsurepip = typeof info.hasEnsurepip === 'boolean' ? info.hasEnsurepip : !isEmbeddable;
  const isUvVenv = typeof info.isUvVenv === 'boolean' ? info.isUvVenv : (src === 'uv-project');
  const sitePackages = typeof info.sitePackages === 'string' ? info.sitePackages.trim() : '';
  const basePrefix = typeof info.basePrefix === 'string' ? info.basePrefix.trim() : '';
  const baseIsConda = typeof info.baseIsConda === 'boolean'
    ? info.baseIsConda
    : Boolean(basePrefix && hasCondaMetaInDir(basePrefix));

  let tier = Number(cand.tier) || 2;
  let tierLabel = cand.tierLabel || (tier === 1 ? 'Virtual Env' : (tier === 3 ? 'Antigravity Bundled' : 'Local Python'));
  const isBaseMgrRuntime = !inVenv && (src === 'uv-python' || src === 'pyenv');
  if (isEmbeddable) {
    tier = 3;
    if (!cand.tierLabel || cand.tierLabel === 'Local Python') tierLabel = 'Antigravity Bundled';
  } else if (isManagedVenv) {
    tier = 1;
    tierLabel = 'Plugin Venv';
  } else if ((inVenv || isConda) && tier > 1 && !isBaseMgrRuntime) {
    tier = 1;
    tierLabel = inVenv ? (isUvVenv ? 'uv' : 'Virtual Env') : 'Conda';
  } else if (src === 'uv-python' && !inVenv) {
    tier = 2;
    tierLabel = 'uv Python';
  } else if (src === 'pyenv' && !inVenv) {
    tier = 2;
    tierLabel = 'pyenv';
  }

  const readOnlyHint = isLikelyReadOnlySystemPrefix(sitePackages || prefix || exe, platform);
  let installStrategy = 'managed_venv';
  let protectedReason = '';
  if (isEmbeddable) {
    installStrategy = 'unsupported';
    protectedReason = 'embeddable_python';
  } else if (externallyManaged) {
    installStrategy = 'managed_venv';
    protectedReason = 'externally_managed';
  } else if (readOnlyHint) {
    installStrategy = 'managed_venv';
    protectedReason = 'read_only_env';
  } else if (tier === 1 && (inVenv || isConda)) {
    installStrategy = 'direct';
  } else {
    installStrategy = 'managed_venv';
    protectedReason = 'base_python';
  }

  return {
    tier,
    tierLabel,
    prefix,
    basePrefix,
    sitePackages,
    inVenv,
    isConda,
    baseIsConda,
    isManagedVenv,
    isEmbeddable,
    isUvVenv,
    externallyManaged,
    hasPip,
    hasVenv,
    hasEnsurepip,
    projectLocked: Boolean(cand.isProjectLocked || src === 'poetry-venv' || src === 'uv-project'),
    installStrategy,
    protectedReason
  };
}

function getVisualExplainEnvPrefPath(options = {}) {
  const cfgOpts = getRehydrateCfgOpts(options);
  const stateDir = path.dirname(getModulesConfigPath(cfgOpts));
  return path.join(stateDir, 'visual-explain-env.json');
}

function readSavedVisualExplainEnvPref(options = {}) {
  try {
    const file = getVisualExplainEnvPrefPath(options);
    const guard = createGeminiMdGuard(file);
    if (!guard.rootCheck.ok || !guard.rootCheck.exists) return { pythonPath: '', tierLabel: '' };
    const raw = readGuardedText(guard, guard.resolvedMdPath, { allowRedirectedRoot: true });
    if (!raw) return { pythonPath: '', tierLabel: '' };
    const parsed = JSON.parse(raw);
    return {
      pythonPath: typeof parsed?.selectedPythonPath === 'string' ? parsed.selectedPythonPath.trim() : '',
      tierLabel: typeof parsed?.selectedTierLabel === 'string' ? parsed.selectedTierLabel.trim() : ''
    };
  } catch {
    return { pythonPath: '', tierLabel: '' };
  }
}

function readSavedVisualExplainPythonPath(options = {}) {
  return readSavedVisualExplainEnvPref(options).pythonPath;
}

function writeSavedVisualExplainPythonPath(pythonPath, options = {}, tierLabel = '') {
  const file = getVisualExplainEnvPrefPath(options);
  const guard = createGeminiMdGuard(file);
  if (!guard.rootCheck.ok) throw new Error('unsafe_config');
  if (!guard.rootCheck.exists) fs.mkdirSync(guard.resolvedParent, { recursive: true, mode: 0o700 });
  const now = guard.assertSafe(guard.resolvedMdPath);
  Object.assign(guard.rootCheck, now);
  const payload = {
    selectedPythonPath: pythonPath || '',
    updatedAt: new Date().toISOString()
  };
  if (typeof tierLabel === 'string' && tierLabel.trim()) {
    payload.selectedTierLabel = tierLabel.trim();
  }
  writeFileAtomic(guard.resolvedMdPath, JSON.stringify(payload, null, 2) + '\n', 0o600, (...targets) => guard.assertSafe(...targets));
}

function normalizeWinPathForCompareFallback(rawPath, platform = process.platform) {
  let s = String(rawPath || '').trim();
  if (!s) return '';
  if (platform === 'win32') {
    if (/^\\\\\?\\[A-Za-z]:[\\/]/.test(s)) s = s.slice(4);
    return path.win32.normalize(s).replace(/\\+$/, '').toLowerCase();
  }
  return path.posix.normalize(s).replace(/\/+$/, '');
}

function resolveVisualPythonIdentity(rawExe, safeResult, platform = process.platform, fsImpl = fs) {
  const pathMod = platform === 'win32' ? path.win32 : path.posix;
  const realPath = safeResult?.realPath || safeResult?.resolvedPath || '';
  if (!realPath || isWindowsAppsPythonStub(realPath, platform) || isUvToolsPath(realPath)) {
    return { ok: false, reason: 'invalid_python' };
  }
  const logicalInput = safeResult?.inputPath || pathMod.resolve(String(rawExe || ''));
  const parentDir = pathMod.dirname(logicalInput);
  let realParent = parentDir;
  try {
    realParent = typeof fsImpl.realpathSync?.native === 'function'
      ? fsImpl.realpathSync.native(parentDir)
      : fsImpl.realpathSync(parentDir);
    if (platform === 'win32' && /^\\\\\?\\[A-Za-z]:[\\/]/.test(realParent)) realParent = realParent.slice(4);
  } catch {  }
  const envRoot = pathMod.dirname(realParent);
  const existsSafe = (p) => {
    try { return Boolean(fsImpl.existsSync(p)); } catch { return false; }
  };
  const isVenv = existsSafe(pathMod.join(realParent, 'pyvenv.cfg'))
    || existsSafe(pathMod.join(envRoot, 'pyvenv.cfg'))
    || existsSafe(pathMod.join(realParent, 'conda-meta'))
    || existsSafe(pathMod.join(envRoot, 'conda-meta'));
  const preservedExe = pathMod.join(realParent, pathMod.basename(logicalInput));
  const execPath = isVenv ? preservedExe : realPath;
  return { ok: true, isVenv, execPath, dedupPath: execPath, realPath };
}

function resolveVisualPythonMatchKeys(rawPath, options = {}) {
  const platform = options.platform || process.platform;
  const keys = new Set();
  const target = typeof rawPath === 'string' ? rawPath.trim() : '';
  if (!target || /[\x00-\x1f\x7f]/.test(target)) return keys;
  const rawNorm = normalizeWinPathForCompare(target, platform);
  if (rawNorm) keys.add(rawNorm);
  if (isWindowsAppsPythonStub(target, platform) || isUvToolsPath(target)) return keys;
  try {
    const safe = resolveLocalPathSafe(target, {
      mustExist: true, allowAncestorJunction: true, allowLeafSymlink: true, requireFile: true, platform
    });
    if (safe.ok) {
      const ident = resolveVisualPythonIdentity(target, safe, platform);
      const pathMod = platform === 'win32' ? path.win32 : path.posix;
      if (ident.ok
        && VISUAL_EXPLAIN_PYTHON_BASENAME_RE.test(pathMod.basename(ident.execPath))
        && VISUAL_EXPLAIN_PYTHON_BASENAME_RE.test(pathMod.basename(safe.realPath))) {
        const dedupNorm = normalizeWinPathForCompare(ident.dedupPath, platform);
        if (dedupNorm) keys.add(dedupNorm);
      }
    }
  } catch {  }
  return keys;
}

function findMatchingProbedVisualEnv(environments, rawPath, options = {}) {
  const platform = options.platform || process.platform;
  const target = typeof rawPath === 'string' ? rawPath.trim() : '';
  if (!target || !Array.isArray(environments) || !environments.length) return null;
  const matchKeys = resolveVisualPythonMatchKeys(target, options);
  const fastMatch = environments.find(e => {
    if (!e) return false;
    if (e.executable === target || e.id === target) return true;
    const exeNorm = normalizeWinPathForCompare(e.executable, platform);
    if (exeNorm && matchKeys.has(exeNorm)) return true;
    if (e.id && matchKeys.has(e.id)) return true;
    return false;
  });
  if (fastMatch || !matchKeys.size) return fastMatch || null;
  return environments.find(e => {
    if (!e?.executable) return false;
    const envKeys = resolveVisualPythonMatchKeys(e.executable, options);
    for (const k of envKeys) {
      if (matchKeys.has(k)) return true;
    }
    return false;
  }) || null;
}

async function probeVisualExplainEnvironments(options = {}) {
  const platform = options.platform || process.platform;
  const rawCandidates = typeof options._discoverCandidates === 'function'
    ? await options._discoverCandidates(options)
    : await discoverVisualExplainCandidates(options);

  const dedup = new Map();
  for (const cand of (rawCandidates || [])) {
    if (!cand?.executable || isWindowsAppsPythonStub(cand.executable, platform) || isUvToolsPath(cand.executable)) continue;
    let resolvedExe = cand.executable;
    let dedupTarget = cand.executable;
    if (typeof options._probeExecutable !== 'function') {
      const safe = resolveLocalPathSafe(cand.executable, {
        mustExist: true, allowAncestorJunction: true, allowLeafSymlink: true, requireFile: true, platform
      });
      if (!safe.ok) continue;
      const ident = resolveVisualPythonIdentity(cand.executable, safe, platform);
      if (!ident.ok) continue;
      const pathMod = platform === 'win32' ? path.win32 : path.posix;
      if (!VISUAL_EXPLAIN_PYTHON_BASENAME_RE.test(pathMod.basename(ident.execPath))
        || !VISUAL_EXPLAIN_PYTHON_BASENAME_RE.test(pathMod.basename(safe.realPath))) {
        continue;
      }
      resolvedExe = ident.execPath;
      dedupTarget = ident.dedupPath;
    }
    const key = normalizeWinPathForCompare(dedupTarget, platform);
    if (!key) continue;
    const prev = dedup.get(key);
    const candOverride = cand.source === 'env-override';
    const candActive = Boolean(cand.isActiveEnv || cand.isActiveConda || cand.isManagedVenv);
    const prevActive = Boolean(prev && (prev.isActiveEnv || prev.isActiveConda || prev.isManagedVenv));
    if (!prev || cand.tier < prev.tier || (cand.tier === prev.tier && candActive && !prevActive)) {
      dedup.set(key, {
        ...cand,
        isEnvOverride: Boolean(candOverride || prev?.isEnvOverride),
        executable: cand.executable,
        realExecutable: resolvedExe,
        normKey: key
      });
    } else if (candOverride && prev && !prev.isEnvOverride) {
      prev.isEnvOverride = true;
    }
  }

  const byTier = { 1: [], 2: [], 3: [] };
  for (const cand of dedup.values()) {
    const bucket = byTier[cand.tier] || byTier[2];
    bucket.push(cand);
  }
  byTier[1].sort((a, b) =>
    (Number(Boolean(b.isManagedVenv)) - Number(Boolean(a.isManagedVenv)))
    || (Number(Boolean(b.isEnvOverride || b.source === 'env-override')) - Number(Boolean(a.isEnvOverride || a.source === 'env-override')))
    || (Number(Boolean(b.isActiveEnv || b.isActiveConda)) - Number(Boolean(a.isActiveEnv || a.isActiveConda)))
  );
  byTier[2].sort((a, b) =>
    Number(Boolean(b.isEnvOverride || b.source === 'env-override')) - Number(Boolean(a.isEnvOverride || a.source === 'env-override'))
  );
  const orderedCandidates = [
    ...byTier[1].slice(0, 16),
    ...byTier[2].slice(0, 12),
    ...byTier[3].slice(0, 2)
  ];

  const environments = [];
  const probeConcurrency = 4;
  let cursor = 0;
  const probeWorker = async () => {
    while (cursor < orderedCandidates.length) {
      const cand = orderedCandidates[cursor++];
      const info = await probeSingleVisualPython(cand.executable, options);
      if (!info) continue;
      const packages = info.packages || { matplotlib: false, pillow: false, numpy: false, seaborn: false };
      const installedPackages = VISUAL_EXPLAIN_ALLOWED_PACKAGES.filter(p => packages[p] === true);
      const missingCore = VISUAL_EXPLAIN_CORE_PACKAGES.filter(p => packages[p] !== true);
      const meta = normalizeProbedEnvMetadata(cand, info, platform);
      environments.push({
        id: cand.normKey,
        name: cand.name || (meta.tier === 1 ? 'Virtual Env' : (meta.tier === 3 ? 'Antigravity Python' : `Python ${info.version}`)),
        tier: meta.tier,
        tierLabel: meta.tierLabel,
        source: cand.source || 'detected',
        isActiveConda: Boolean(cand.isActiveConda),
        isActiveEnv: Boolean(cand.isActiveEnv || cand.isActiveConda),
        isManagedVenv: meta.isManagedVenv,
        projectLocked: meta.projectLocked,
        inVenv: meta.inVenv,
        isConda: meta.isConda,
        externallyManaged: meta.externallyManaged,
        hasPip: meta.hasPip,
        hasVenv: meta.hasVenv,
        hasEnsurepip: meta.hasEnsurepip,
        isEmbeddable: meta.isEmbeddable,
        isUvVenv: meta.isUvVenv,
        prefix: meta.prefix,
        sitePackages: meta.sitePackages,
        installStrategy: meta.installStrategy,
        protectedReason: meta.protectedReason,
        executable: cand.executable,
        version: info.version,
        minor: info.minor || 0,
        packages,
        installedPackages,
        missingCore,
        ready: missingCore.length === 0
      });
    }
  };
  const workerCount = Math.min(probeConcurrency, orderedCandidates.length);
  if (workerCount > 0) {
    await Promise.all(Array.from({ length: workerCount }, () => probeWorker()));
  }

  environments.sort((a, b) =>
    (a.tier - b.tier)
    || (Number(b.ready) - Number(a.ready))
    || (Number(Boolean(b.isManagedVenv)) - Number(Boolean(a.isManagedVenv)))
    || (b.installedPackages.length - a.installedPackages.length)
    || (Number(Boolean(a.projectLocked)) - Number(Boolean(b.projectLocked)))
    || (Number(b.isActiveEnv || b.isActiveConda) - Number(a.isActiveEnv || a.isActiveConda))
    || (b.minor - a.minor)
  );

  const savedPath = options.selectedPythonPath !== undefined
    ? String(options.selectedPythonPath || '').trim()
    : readSavedVisualExplainPythonPath(options);
  const selectedEnv = (savedPath && findMatchingProbedVisualEnv(environments, savedPath, { ...options, platform }))
    || environments[0]
    || null;

  return {
    ok: true,
    hasPython: environments.length > 0,
    environments,
    selected: selectedEnv,
    allowedPackages: [...VISUAL_EXPLAIN_ALLOWED_PACKAGES],
    corePackages: [...VISUAL_EXPLAIN_CORE_PACKAGES]
  };
}

let visualExplainInstallInFlight = false;

function spawnVisualInstallSubprocess(exe, args, { env, cwd, timeoutMs, _execInstall } = {}) {
  const safeTimeout = Math.max(1000, Number(timeoutMs) || 180000);
  if (typeof _execInstall === 'function') {
    return Promise.resolve(_execInstall(exe, args, { shell: false, windowsHide: true, cwd, env, timeoutMs: safeTimeout }))
      .then(mocked => ({
        exitCode: Number(mocked?.exitCode ?? (mocked?.ok ? 0 : 1)),
        logTail: String(mocked?.logTail || '')
      }));
  }
  return new Promise(resolve => {
    let out = '';
    const append = chunk => {
      out += String(chunk || '');
      if (out.length > 16000) out = out.slice(-8000);
    };
    let child;
    try {
      child = childProcess.spawn(exe, args, {
        shell: false,
        windowsHide: true,
        cwd: cwd || os.tmpdir(),
        stdio: ['ignore', 'pipe', 'pipe'],
        env: env || process.env
      });
    } catch (err) {
      resolve({ exitCode: 1, logTail: String(err?.message || err) });
      return;
    }
    const timer = setTimeout(() => {
      try { child.kill(); } catch { }
      resolve({ exitCode: 124, logTail: (out + '\n[timeout]').slice(-8000) });
    }, safeTimeout);
    timer.unref?.();
    child.stdout?.on('data', append);
    child.stderr?.on('data', append);
    child.once('error', err => {
      clearTimeout(timer);
      resolve({ exitCode: 1, logTail: (out + '\n' + String(err?.message || err)).slice(-8000) });
    });
    child.once('close', code => {
      clearTimeout(timer);
      resolve({ exitCode: code == null ? 1 : code, logTail: out.slice(-8000) });
    });
  });
}

async function ensureManagedVisualExplainVenv(baseExe, baseMeta, options = {}, deadline = Date.now() + 180000) {
  const platform = options.platform || process.platform;
  const managedVenvDir = getVisualExplainManagedVenvDir(options);
  const check = validateManagedVenvDirSafe(managedVenvDir, options);
  if (!check.ok) {
    return { ok: false, reason: check.reason || 'managed_venv_untrusted', logTail: 'Managed venv directory failed safety validation.' };
  }

  const verifyVenvPython = async (dir) => {
    const dirSafe = validateManagedVenvDirSafe(dir, options);
    if (!dirSafe.ok || !dirSafe.trustedExisting) return null;
    const rawPy = venvPythonInPrefix(dir, platform);
    if (!rawPy) return null;
    let execPath = rawPy;
    if (typeof options._execInstall !== 'function') {
      const safe = resolveLocalPathSafe(rawPy, {
        mustExist: true, allowAncestorJunction: true, allowLeafSymlink: true, requireFile: true, platform
      });
      if (!safe.ok) return null;
      const ident = resolveVisualPythonIdentity(rawPy, safe, platform);
      if (!ident.ok) return null;
      const pathMod = platform === 'win32' ? path.win32 : path.posix;
      if (!VISUAL_EXPLAIN_PYTHON_BASENAME_RE.test(pathMod.basename(ident.execPath))) return null;
      if (!VISUAL_EXPLAIN_PYTHON_BASENAME_RE.test(pathMod.basename(safe.realPath))) return null;
      execPath = ident.execPath;
    }
    const probed = await probeSingleVisualPython(execPath, options);
    if (!probed) return null;
    const norm = normalizeProbedEnvMetadata({
      executable: execPath, tier: 1, tierLabel: 'Plugin Venv', source: 'plugin-venv', isManagedVenv: true
    }, probed, platform);
    if (!norm.inVenv && typeof options._probeExecutable !== 'function') return null;
    return { executable: execPath, probe: probed, meta: norm };
  };

  if (check.trustedExisting) {
    const existing = await verifyVenvPython(managedVenvDir);
    if (existing && !existing.meta.externallyManaged) {
      return { ok: true, created: false, managedVenvDir, ...existing };
    }
    const recheck = validateManagedVenvDirSafe(managedVenvDir, options);
    if (!recheck.ok || !recheck.trustedExisting) {
      return { ok: false, reason: 'managed_venv_untrusted', logTail: 'Refused to remove untrusted directory.' };
    }
    try {
      fs.rmSync(managedVenvDir, { recursive: true, force: true });
    } catch (err) {
      return { ok: false, reason: 'permission_denied', logTail: String(err?.message || err) };
    }
  }

  const parentDir = path.dirname(managedVenvDir);
  try {
    fs.mkdirSync(parentDir, { recursive: true, mode: 0o700 });
  } catch (err) {
    return { ok: false, reason: 'permission_denied', logTail: String(err?.message || err) };
  }

  const safeCwd = resolveSafeSubprocessCwd(options);
  const baseEnv = buildVisualPythonSubprocessEnv(options.env || process.env, baseExe, baseMeta, platform);
  const uvSubprocessEnv = { ...baseEnv, UV_NO_PROJECT: '1', UV_PYTHON_DOWNLOADS: 'never' };
  const trustedUv = await discoverTrustedUvBinary(options);
  const uvVenvArgs = ['venv', '--python', baseExe, managedVenvDir];

  const preferUvVenv = Boolean(trustedUv?.ok && (!baseMeta.hasVenv || !baseMeta.hasEnsurepip));
  const attempts = [];
  if (preferUvVenv) {
    attempts.push({ creator: 'uv_venv', exe: trustedUv.executable, args: uvVenvArgs, env: uvSubprocessEnv });
    if (baseMeta.hasVenv !== false) {
      attempts.push({ creator: 'venv', exe: baseExe, args: ['-m', 'venv', managedVenvDir], env: baseEnv });
    }
  } else {
    if (baseMeta.hasVenv !== false) {
      attempts.push({ creator: 'venv', exe: baseExe, args: ['-m', 'venv', managedVenvDir], env: baseEnv });
    }
    if (trustedUv?.ok) {
      attempts.push({ creator: 'uv_venv', exe: trustedUv.executable, args: uvVenvArgs, env: uvSubprocessEnv });
    }
  }

  if (!attempts.length) {
    return { ok: false, reason: 'venv_module_missing', logTail: 'No module named venv and no trusted uv binary found.' };
  }

  const canCleanPartialDir = !check.exists || check.emptyExisting || check.trustedExisting;
  let lastExit = 1;
  let lastLog = '';
  let creatorUsed = '';
  for (const step of attempts) {
    const remaining = deadline - Date.now();
    if (remaining <= 1000) {
      return { ok: false, reason: 'install_timeout', exitCode: 124, logTail: lastLog || '[timeout]' };
    }
    const pre = validateManagedVenvDirSafe(managedVenvDir, options);
    if (!pre.ok) return { ok: false, reason: 'managed_venv_untrusted', logTail: 'Managed venv path failed safety check.' };
    if (pre.exists && pre.trustedExisting) {
      try { fs.rmSync(managedVenvDir, { recursive: true, force: true }); } catch { }
    }
    const res = await spawnVisualInstallSubprocess(step.exe, step.args, {
      env: step.env || baseEnv,
      cwd: safeCwd,
      timeoutMs: remaining,
      _execInstall: options._execInstall
    });
    lastExit = res.exitCode;
    lastLog = res.logTail;
    if (res.exitCode === 0) {
      creatorUsed = step.creator;
      break;
    }
    if (res.exitCode === 124) {
      return { ok: false, reason: 'install_timeout', exitCode: 124, logTail: lastLog };
    }

    if (canCleanPartialDir && fs.existsSync(managedVenvDir)) {
      const lst = lstatIfPresent(managedVenvDir);
      if (lst && lst.isDirectory() && !lst.isSymbolicLink()) {
        try { fs.rmSync(managedVenvDir, { recursive: true, force: true }); } catch { }
      }
    }
  }

  if (!creatorUsed) {
    const reason = classifyInstallFailure(lastExit, lastLog, baseMeta.hasVenv === false ? 'venv_module_missing' : 'install_failed');
    return { ok: false, reason, exitCode: lastExit, logTail: lastLog };
  }

  try {
    if (!fs.existsSync(managedVenvDir)) fs.mkdirSync(managedVenvDir, { recursive: true, mode: 0o700 });
    const postStat = lstatIfPresent(managedVenvDir);
    if (!postStat || postStat.isSymbolicLink() || !postStat.isDirectory()) {
      return { ok: false, reason: 'managed_venv_untrusted', logTail: 'Managed venv directory became unsafe.' };
    }
    writeManagedVenvMarker(managedVenvDir, { creator: creatorUsed, basePython: baseExe });
  } catch (err) {
    return { ok: false, reason: 'managed_venv_untrusted', logTail: String(err?.message || err) };
  }

  const createdVenv = await verifyVenvPython(managedVenvDir);
  if (!createdVenv) {
    return { ok: false, reason: 'install_failed', exitCode: 1, logTail: lastLog || 'Created managed venv python could not be verified.' };
  }
  if (createdVenv.meta.externallyManaged) {
    return { ok: false, reason: 'externally_managed', exitCode: 1, logTail: 'Created virtual environment unexpectedly carries EXTERNALLY-MANAGED.' };
  }
  return { ok: true, created: true, creator: creatorUsed, managedVenvDir, ...createdVenv };
}

async function installPackagesIntoVenv(targetExe, targetMeta, packages, options = {}, deadline = Date.now() + 180000) {
  const platform = options.platform || process.platform;
  const safeCwd = resolveSafeSubprocessCwd(options);
  const subEnv = buildVisualPythonSubprocessEnv(options.env || process.env, targetExe, targetMeta, platform);
  const pipArgs = ['-m', 'pip', 'install', '--no-input', '--disable-pip-version-check', ...packages];

  let exitCode = 1;
  let logBuf = '';
  let installerUsed = 'pip';
  let needNoPipRoute = targetMeta.hasPip === false;

  if (!needNoPipRoute) {
    const remaining = deadline - Date.now();
    if (remaining <= 1000) return { ok: false, exitCode: 124, reason: 'install_timeout', installerUsed, logTail: '[timeout]' };
    const pipRes = await spawnVisualInstallSubprocess(targetExe, pipArgs, {
      env: subEnv,
      cwd: safeCwd,
      timeoutMs: remaining,
      _execInstall: options._execInstall
    });
    exitCode = pipRes.exitCode;
    logBuf = pipRes.logTail;
    if (exitCode === 0) {
      return { ok: true, exitCode: 0, installerUsed: 'pip', logTail: logBuf };
    }
    const reason = classifyInstallFailure(exitCode, logBuf);
    if (reason === 'pip_missing') {
      needNoPipRoute = true;
    } else {
      return { ok: false, exitCode, reason, installerUsed: 'pip', logTail: logBuf };
    }
  }

  const trustedUv = await discoverTrustedUvBinary(options);
  if (trustedUv?.ok && (targetMeta.inVenv || targetMeta.isConda)) {
    const remaining = deadline - Date.now();
    if (remaining <= 1000) return { ok: false, exitCode: 124, reason: 'install_timeout', installerUsed: 'uv_pip', logTail: logBuf || '[timeout]' };
    installerUsed = 'uv_pip';
    const uvArgs = ['pip', 'install', '--python', targetExe, '--', ...packages];
    const uvRes = await spawnVisualInstallSubprocess(trustedUv.executable, uvArgs, {
      env: { ...subEnv, UV_NO_PROJECT: '1', UV_PYTHON_DOWNLOADS: 'never' },
      cwd: safeCwd,
      timeoutMs: remaining,
      _execInstall: options._execInstall
    });
    exitCode = uvRes.exitCode;
    logBuf = uvRes.logTail;
    if (exitCode === 0) {
      return { ok: true, exitCode: 0, installerUsed: 'uv_pip', logTail: logBuf };
    }
    if (exitCode === 124) {
      return { ok: false, exitCode: 124, reason: 'install_timeout', installerUsed: 'uv_pip', logTail: logBuf };
    }
    const uvReason = classifyInstallFailure(exitCode, logBuf);
    if (uvReason === 'network_error' || uvReason === 'ssl_error' || uvReason === 'permission_denied' || uvReason === 'externally_managed') {
      return { ok: false, exitCode, reason: uvReason, installerUsed: 'uv_pip', logTail: logBuf };
    }
  }

  if (targetMeta.hasEnsurepip === true) {
    const remaining = deadline - Date.now();
    if (remaining <= 1000) return { ok: false, exitCode: 124, reason: 'install_timeout', installerUsed: 'ensurepip_pip', logTail: logBuf || '[timeout]' };
    const ensRes = await spawnVisualInstallSubprocess(targetExe, ['-m', 'ensurepip', '--upgrade'], {
      env: subEnv,
      cwd: safeCwd,
      timeoutMs: remaining,
      _execInstall: options._execInstall
    });
    if (ensRes.exitCode === 0) {
      const remaining2 = deadline - Date.now();
      if (remaining2 <= 1000) return { ok: false, exitCode: 124, reason: 'install_timeout', installerUsed: 'ensurepip_pip', logTail: ensRes.logTail || '[timeout]' };
      installerUsed = 'ensurepip_pip';
      const pipAfter = await spawnVisualInstallSubprocess(targetExe, pipArgs, {
        env: subEnv,
        cwd: safeCwd,
        timeoutMs: remaining2,
        _execInstall: options._execInstall
      });
      if (pipAfter.exitCode === 0) {
        return { ok: true, exitCode: 0, installerUsed: 'ensurepip_pip', logTail: pipAfter.logTail };
      }
      return {
        ok: false,
        exitCode: pipAfter.exitCode,
        reason: classifyInstallFailure(pipAfter.exitCode, pipAfter.logTail),
        installerUsed: 'ensurepip_pip',
        logTail: pipAfter.logTail
      };
    }
    logBuf = ensRes.logTail || logBuf;
    exitCode = ensRes.exitCode;
  }

  const finalReason = classifyInstallFailure(exitCode, logBuf, 'pip_missing');
  return { ok: false, exitCode, reason: finalReason, installerUsed, logTail: logBuf };
}

async function installVisualExplainDeps(request = {}, options = {}) {
  if (visualExplainInstallInFlight) {
    return { ok: false, reason: 'install_in_progress', error: '已有绘图库安装任务正在进行中' };
  }
  const rawPkgs = Array.isArray(request?.packages) ? request.packages : [];
  if (!rawPkgs.length) {
    return { ok: false, reason: 'invalid_package', invalidPackages: [] };
  }
  const invalidPackages = rawPkgs.filter(p => typeof p !== 'string' || !VISUAL_EXPLAIN_ALLOWED_PACKAGES.includes(p));
  if (invalidPackages.length) {
    return { ok: false, reason: 'invalid_package', invalidPackages };
  }
  const packages = Array.from(new Set(rawPkgs));
  const rawPython = typeof request?.pythonPath === 'string' ? request.pythonPath.trim() : '';
  if (!rawPython || /[\x00-\x1f\x7f]/.test(rawPython)) {
    return { ok: false, reason: 'invalid_python' };
  }
  const platform = options.platform || process.platform;
  if (isWindowsAppsPythonStub(rawPython, platform) || isUvToolsPath(rawPython)) {
    return { ok: false, reason: 'invalid_python' };
  }

  visualExplainInstallInFlight = true;
  const deadline = Date.now() + (Number(options.installTimeoutMs) || 180000);
  try {
    let verifiedExe = rawPython;
    let probeBefore = null;
    if (typeof options._execInstall !== 'function') {
      const safe = resolveLocalPathSafe(rawPython, {
        mustExist: true, allowAncestorJunction: true, allowLeafSymlink: true, requireFile: true, platform
      });
      if (!safe.ok) return { ok: false, reason: safe.errorCode || 'invalid_python' };
      const ident = resolveVisualPythonIdentity(rawPython, safe, platform);
      if (!ident.ok) return { ok: false, reason: ident.reason || 'invalid_python' };
      verifiedExe = ident.execPath;
      if (typeof options._probeExecutable !== 'function') {
        const pathMod = platform === 'win32' ? path.win32 : path.posix;
        if (!VISUAL_EXPLAIN_PYTHON_BASENAME_RE.test(pathMod.basename(verifiedExe))
          || !VISUAL_EXPLAIN_PYTHON_BASENAME_RE.test(pathMod.basename(safe.realPath))) {
          return { ok: false, reason: 'invalid_python' };
        }
      }
      probeBefore = await probeSingleVisualPython(verifiedExe, options);
      if (!probeBefore) return { ok: false, reason: 'invalid_python' };
    } else if (typeof options._probeExecutable === 'function') {
      probeBefore = await probeSingleVisualPython(verifiedExe, options);
    }

    const trustedCand = options.trustedEnvironment || {};
    const targetMeta = normalizeProbedEnvMetadata(
      {
        ...trustedCand,
        executable: verifiedExe,
        tier: trustedCand.tier ?? (isCondaLikePath(verifiedExe, platform) ? 1 : undefined)
      },
      probeBefore || {},
      platform
    );
    targetMeta.isUvPython = Boolean(trustedCand.source === 'uv-python' || /[\\/]uv[\\/]python[\\/]/i.test(verifiedExe));

    if (targetMeta.isEmbeddable) {
      return {
        ok: false,
        reason: 'embeddable_python',
        errorDetail: 'Embedded Python runtime (._pth) does not support direct package installation.',
        exitCode: 1,
        installed: [],
        missingCore: [...VISUAL_EXPLAIN_CORE_PACKAGES],
        packages: probeBefore?.packages || {},
        logTail: ''
      };
    }

    let needManagedVenv = targetMeta.installStrategy === 'managed_venv';
    const isMockedExec = typeof options._execInstall === 'function';
    if (!needManagedVenv && !isMockedExec && targetMeta.sitePackages && !isDirectoryWritableForInstall(targetMeta.sitePackages)) {
      needManagedVenv = true;
    }
    if (!needManagedVenv && probeBefore && probeBefore.writable === false) {
      needManagedVenv = true;
    }

    let effectiveExe = verifiedExe;
    let effectiveMeta = targetMeta;
    let usedManagedVenv = Boolean(targetMeta.isManagedVenv);
    let managedVenvCreated = false;
    let installStep = null;

    if (needManagedVenv) {
      const managedRes = await ensureManagedVisualExplainVenv(verifiedExe, targetMeta, options, deadline);
      if (!managedRes.ok) {
        return {
          ok: false,
          reason: managedRes.reason || 'install_failed',
          errorDetail: sanitizeInstallErrorDetail(managedRes.logTail, options),
          exitCode: managedRes.exitCode ?? 1,
          installed: [],
          missingCore: [...VISUAL_EXPLAIN_CORE_PACKAGES],
          packages: probeBefore?.packages || {},
          usedManagedVenv: true,
          logTail: sanitizeInstallLogTail(managedRes.logTail, options)
        };
      }
      effectiveExe = managedRes.executable;
      effectiveMeta = managedRes.meta;
      usedManagedVenv = true;
      managedVenvCreated = Boolean(managedRes.created);
      const existingPkgs = managedRes.probe?.packages || {};
      const missingRequested = packages.filter(p => existingPkgs[p] !== true);
      if (missingRequested.length === 0) {
        installStep = { ok: true, exitCode: 0, installerUsed: 'already_installed', logTail: '' };
      } else {
        installStep = await installPackagesIntoVenv(effectiveExe, effectiveMeta, missingRequested, options, deadline);
      }
    } else {
      installStep = await installPackagesIntoVenv(effectiveExe, effectiveMeta, packages, options, deadline);
      if (!installStep.ok && !usedManagedVenv && (installStep.reason === 'permission_denied' || installStep.reason === 'externally_managed')) {
        const managedRes = await ensureManagedVisualExplainVenv(verifiedExe, targetMeta, options, deadline);
        if (managedRes.ok) {
          effectiveExe = managedRes.executable;
          effectiveMeta = managedRes.meta;
          usedManagedVenv = true;
          managedVenvCreated = Boolean(managedRes.created);
          const existingPkgs = managedRes.probe?.packages || {};
          const missingRequested = packages.filter(p => existingPkgs[p] !== true);
          installStep = missingRequested.length === 0
            ? { ok: true, exitCode: 0, installerUsed: 'already_installed', logTail: '' }
            : await installPackagesIntoVenv(effectiveExe, effectiveMeta, missingRequested, options, deadline);
        } else if (managedRes.reason === 'managed_venv_untrusted') {
          installStep = {
            ok: false,
            exitCode: managedRes.exitCode ?? 1,
            reason: 'managed_venv_untrusted',
            installerUsed: installStep.installerUsed,
            logTail: managedRes.logTail || installStep.logTail
          };
        }
      }
    }

    const afterProbe = await probeSingleVisualPython(effectiveExe, options);
    const afterPkgs = afterProbe?.packages || {};
    const installed = packages.filter(p => afterPkgs[p] === true);
    const missingCore = VISUAL_EXPLAIN_CORE_PACKAGES.filter(p => afterPkgs[p] !== true);
    const ok = Boolean(installStep?.ok && installStep.exitCode === 0 && installed.length === packages.length);

    if (ok && usedManagedVenv) {
      try {
        writeSavedVisualExplainPythonPath(effectiveExe, options, 'Plugin Venv');
      } catch {  }
    }

    const logTail = sanitizeInstallLogTail(installStep?.logTail || '', options);
    const reason = ok ? undefined : (installStep?.reason || classifyInstallFailure(installStep?.exitCode ?? 1, installStep?.logTail || ''));
    return {
      ok,
      reason,
      errorDetail: ok ? '' : sanitizeInstallErrorDetail(installStep?.logTail || '', options),
      exitCode: installStep?.exitCode ?? (ok ? 0 : 1),
      installed,
      missingCore,
      packages: afterPkgs,
      installerUsed: installStep?.installerUsed || 'pip',
      usedManagedVenv,
      managedVenvCreated,
      effectivePythonPath: effectiveExe,
      basePythonPath: usedManagedVenv ? verifiedExe : undefined,
      logTail
    };
  } finally {
    visualExplainInstallInFlight = false;
  }
}

async function handleVisualExplainEnv(request = {}, options = {}) {
  if (!request || typeof request !== 'object' || Array.isArray(request)) {
    return { ok: false, reason: 'invalid_request' };
  }
  const action = String(request.action || 'probe').trim();
  if (!['probe', 'select', 'install'].includes(action)) {
    return { ok: false, reason: 'invalid_action' };
  }
  if (action === 'probe') {
    return probeVisualExplainEnvironments(options);
  }
  const platform = options.platform || process.platform;

  if (action === 'select') {
    const targetPath = typeof request.pythonPath === 'string' ? request.pythonPath.trim() : '';
    if (!targetPath) return { ok: false, reason: 'invalid_python' };
    const envReport = await probeVisualExplainEnvironments({ ...options, selectedPythonPath: targetPath });
    const matched = findMatchingProbedVisualEnv(envReport.environments, targetPath, { ...options, platform });
    if (!matched) return { ok: false, reason: 'invalid_python' };
    try { writeSavedVisualExplainPythonPath(matched.executable, options, matched.tierLabel || ''); } catch { return { ok: false, reason: 'save_failed' }; }
    try {
      const cfg = loadModulesConfig(getRehydrateCfgOpts(options));
      const cur = cfg?.modules?.visualExplain;
      if (cur?.enabled === true) {
        const ruleLock = tryAcquireRuleLock(options);
        if (ruleLock) {
          try {
            syncVisualExplainRuleBlock({
              geminiMdPath: resolveGeminiMdPath(options),
              enabled: true,
              mode: cur.mode || 'lite',
              hasPython: true,
              pythonPath: matched.executable,
              pythonTierLabel: matched.tierLabel,
              installedPackages: matched.installedPackages
            });
          } finally {
            ruleLock.release();
          }
        }
      }
    } catch {  }
    return { ...envReport, selected: matched };
  }

  const targetPath = typeof request.pythonPath === 'string' ? request.pythonPath.trim() : '';
  if (!targetPath || /[\x00-\x1f\x7f]/.test(targetPath)) {
    return { ok: false, reason: 'invalid_python' };
  }
  const targetKeys = resolveVisualPythonMatchKeys(targetPath, { ...options, platform });
  const preReport = await probeVisualExplainEnvironments({ ...options, selectedPythonPath: targetPath });
  const matchedEnv = findMatchingProbedVisualEnv(preReport.environments, targetPath, { ...options, platform });
  let trustedTarget = matchedEnv || null;
  if (!trustedTarget) {
    const managedDir = getVisualExplainManagedVenvDir(options);
    const managedSafe = validateManagedVenvDirSafe(managedDir, options);
    const managedPy = (managedSafe.ok && managedSafe.trustedExisting) ? venvPythonInPrefix(managedDir, platform) : '';
    const managedResolvedPy = (managedSafe.ok && managedSafe.trustedExisting && managedSafe.resolvedDir)
      ? venvPythonInPrefix(managedSafe.resolvedDir, platform)
      : '';
    const managedKeys = new Set([
      managedPy ? normalizeWinPathForCompare(managedPy, platform) : '',
      managedResolvedPy ? normalizeWinPathForCompare(managedResolvedPy, platform) : ''
    ].filter(Boolean));
    const matchesManaged = Array.from(targetKeys).some(k => managedKeys.has(k));
    if (managedPy && matchesManaged) {
      trustedTarget = {
        executable: managedPy,
        tier: 1,
        tierLabel: 'Plugin Venv',
        source: 'plugin-venv',
        isManagedVenv: true
      };
    }
  }
  if (!trustedTarget) {
    return { ok: false, reason: 'untrusted_python', envReport: preReport };
  }

  const installRes = await installVisualExplainDeps({
    pythonPath: trustedTarget.executable,
    packages: request.packages
  }, { ...options, trustedEnvironment: trustedTarget });

  const nextSelectedPath = (installRes.ok && installRes.effectivePythonPath)
    ? installRes.effectivePythonPath
    : (trustedTarget.executable || readSavedVisualExplainPythonPath(options));
  const envReport = await probeVisualExplainEnvironments({
    ...options,
    selectedPythonPath: nextSelectedPath
  });
  if (installRes.ok) {
    const effKeys = installRes.effectivePythonPath
      ? resolveVisualPythonMatchKeys(installRes.effectivePythonPath, { ...options, platform })
      : new Set();
    const selKeys = envReport.selected?.executable
      ? resolveVisualPythonMatchKeys(envReport.selected.executable, { ...options, platform })
      : new Set();
    const selectedMatchesEffective = Boolean(
      envReport.selected
      && installRes.effectivePythonPath
      && (Array.from(selKeys).some(k => effKeys.has(k)) || (envReport.selected.id && effKeys.has(envReport.selected.id)))
    );
    const persistExe = (installRes.usedManagedVenv && !selectedMatchesEffective && installRes.effectivePythonPath)
      ? installRes.effectivePythonPath
      : (envReport.selected?.executable || installRes.effectivePythonPath || '');
    const persistTier = (installRes.usedManagedVenv && !selectedMatchesEffective)
      ? 'Plugin Venv'
      : (envReport.selected?.tierLabel || (installRes.usedManagedVenv ? 'Plugin Venv' : ''));
    const persistPkgs = selectedMatchesEffective
      ? envReport.selected.installedPackages
      : (installRes.packages ? VISUAL_EXPLAIN_ALLOWED_PACKAGES.filter(p => installRes.packages[p] === true) : envReport.selected?.installedPackages);
    if (persistExe) {
      try {
        writeSavedVisualExplainPythonPath(persistExe, options, persistTier);
      } catch {  }
      try {
        const cfg = loadModulesConfig(getRehydrateCfgOpts(options));
        const cur = cfg?.modules?.visualExplain;
        if (cur?.enabled === true) {
          const ruleLock = tryAcquireRuleLock(options);
          if (ruleLock) {
            try {
              syncVisualExplainRuleBlock({
                geminiMdPath: resolveGeminiMdPath(options),
                enabled: true,
                mode: cur.mode || 'lite',
                hasPython: true,
                pythonPath: persistExe,
                pythonTierLabel: persistTier,
                installedPackages: persistPkgs
              });
            } finally {
              ruleLock.release();
            }
          }
        }
      } catch {  }
    }
  }
  return { ...installRes, envReport };
}

function tryAcquireRuleLock(options) {
  try {
    const configPath = getModulesConfigPath(getRehydrateCfgOpts(options));
    return acquireFileLock(resolveGeminiMdPath(options), 0, { stateDir: path.dirname(configPath) });
  } catch {
    return null;
  }
}

function ruleWriteBusy() {
  return { ok: false, reason: 'busy', errorKey: 'visualExplain.error', error: '规则文件暂时无法锁定，请稍后重试。' };
}

async function handleVisualExplainConfig(request = {}, options = {}) {
  if (!request || typeof request !== 'object' || Array.isArray(request)) return { ok: false, reason: 'invalid_config' };
  const keys = Object.keys(request);
  const write = keys.length > 0;
  const { enabled, mode } = request;
  if (write && (keys.length !== 2 || !keys.includes('enabled') || !keys.includes('mode')
    || typeof enabled !== 'boolean' || !['lite', 'balanced'].includes(mode))) {
    return { ok: false, reason: 'invalid_config' };
  }

  const detectPython = options.detectPython || require('./meter-collector').hasPythonForPlotting;
  let hasPython = false;
  try { hasPython = await detectPython() === true; } catch {  }

  let envExtra = {};
  const shouldInspectSavedEnv = !write || enabled;
  if (shouldInspectSavedEnv) {
    const platform = options.platform || process.platform;
    const savedPref = readSavedVisualExplainEnvPref(options);
    let candidatePath = savedPref.pythonPath;
    let candidateTierLabel = savedPref.tierLabel;
    if (!candidatePath) {
      try {
        const managedDir = getVisualExplainManagedVenvDir(options);
        const managedCheck = validateManagedVenvDirSafe(managedDir, options);
        if (managedCheck.ok && managedCheck.trustedExisting) {
          const managedPy = venvPythonInPrefix(managedDir, platform);
          if (managedPy) {
            candidatePath = managedPy;
            candidateTierLabel = 'Plugin Venv';
          }
        }
      } catch {  }
    }
    const probeCandidateFast = async (rawPath, tierHint) => {
      if (!rawPath) return null;
      let targetExe = rawPath;
      let identOk = !isWindowsAppsPythonStub(targetExe, platform) && !isUvToolsPath(targetExe);
      let isVenv = false;
      if (identOk && typeof options._probeExecutable !== 'function') {
        const safe = resolveLocalPathSafe(rawPath, {
          mustExist: true, allowAncestorJunction: true, allowLeafSymlink: true, requireFile: true, platform
        });
        if (!safe.ok) {
          identOk = false;
        } else {
          const ident = resolveVisualPythonIdentity(rawPath, safe, platform);
          const pathMod = platform === 'win32' ? path.win32 : path.posix;
          if (ident.ok
            && VISUAL_EXPLAIN_PYTHON_BASENAME_RE.test(pathMod.basename(ident.execPath))
            && VISUAL_EXPLAIN_PYTHON_BASENAME_RE.test(pathMod.basename(safe.realPath))) {
            identOk = true;
            targetExe = ident.execPath;
            isVenv = ident.isVenv;
          } else {
            identOk = false;
          }
        }
      }
      if (!identOk) return null;
      const info = await probeSingleVisualPython(targetExe, options);
      if (!info) return null;
      const pkgs = info.packages || {};
      return {
        pythonPath: targetExe,
        pythonTierLabel: tierHint || (isVenv || info.inVenv ? 'Virtual Env' : (info.isConda ? 'Conda' : 'Python 3')),
        installedPackages: VISUAL_EXPLAIN_ALLOWED_PACKAGES.filter(p => pkgs[p] === true)
      };
    };

    if (!hasPython && candidatePath) {
      try {
        const fastInfo = await probeCandidateFast(candidatePath, candidateTierLabel);
        if (fastInfo) {
          hasPython = true;
          if (write && enabled && typeof options._discoverCandidates !== 'function') {
            envExtra = fastInfo;
          }
        }
      } catch {  }
    }

    if (write && enabled && hasPython && !envExtra.pythonPath && candidatePath) {
      try {
        let resolvedFast = false;
        if (typeof options._discoverCandidates !== 'function') {
          const fastInfo = await probeCandidateFast(candidatePath, candidateTierLabel);
          if (fastInfo) {
            envExtra = fastInfo;
            resolvedFast = true;
          }
        }

        if (!resolvedFast) {
          const probed = await probeVisualExplainEnvironments({ ...options, selectedPythonPath: candidatePath });
          if (probed?.selected?.executable) {
            envExtra = {
              pythonPath: probed.selected.executable,
              pythonTierLabel: probed.selected.tierLabel || 'Python 3',
              installedPackages: probed.selected.installedPackages || null
            };
          }
        }
      } catch {  }
    }
  }

  let lock;
  try {
    const file = resolveGeminiMdPath(options);
    const cfgOpts = getRehydrateCfgOpts(options);
    const configPath = getModulesConfigPath(cfgOpts);
    const configGuard = createGeminiMdGuard(configPath);
    if (configGuard.rootCheck.isSymlink) return { ok: false, reason: 'unsafe_config' };
    configGuard.assertSafe(configGuard.resolvedMdPath);
    if (write) {
      lock = tryAcquireRuleLock(options);
      if (!lock) return { ok: false, reason: 'busy' };
    }

    const readConfig = () => readGuardedText(configGuard);
    const raw = readConfig();
    const cfg = raw === null ? null : JSON.parse(raw);
    if (raw !== null && !validateModulesSchema(cfg).ok) return { ok: false, reason: 'unsafe_config' };
    const current = { ...DEFAULT_CONFIG.modules.visualExplain, ...cfg?.modules?.visualExplain };
    if (!write) {
      const text = readGuardedText(createGeminiMdGuard(file)) || '';
      return { ok: true, ...inspectVisualRule(text.replace(/^\ufeff/, ''), current, hasPython), hasPython };
    }

    const configChanged = enabled !== current.enabled || mode !== current.mode;
    let next;
    if (configChanged) {
      next = cfg || loadModulesConfig({ ...cfgOpts, persistDefaults: false });
      next.modules.visualExplain = { ...next.modules.visualExplain, enabled, mode };
      if (Buffer.byteLength(JSON.stringify(next, null, 2) + '\n') > GEMINI_RULE_FILE_LIMIT) {
        return { ok: false, reason: 'unsafe_config' };
      }
    }
    const result = syncVisualExplainRuleBlock({ geminiMdPath: file, enabled, mode, hasPython, ...envExtra }, () => {
      if (readConfig() !== raw) throw new Error('config_changed');
      if (configChanged) saveModulesConfig(next, cfgOpts);
    });
    if (!result.ok) return result;
    return { ok: true, enabled, mode, hasPython, changed: result.changed || configChanged };
  } catch (error) {
    return { ok: false, reason: error.message === 'invalid_markers' ? 'invalid_markers' : 'unsafe_config' };
  } finally {
    lock?.release();
  }
}

function inspectAntiSilenceGeminiMd(geminiMdPath, platform = process.platform) {
  const guard = createGeminiMdGuard(geminiMdPath, platform);
  const unsafe = {
    safe: false,
    exists: false,
    managed: false,
    hasExternalBlock: false,
    externalBackupExists: false,
    externalBackupPath: null
  };
  if (
    !guard.rootCheck.ok ||
    hasUnsafeChildPath([guard.resolvedMdPath, guard.resolvedExtBak], guard.resolvedParent, platform)
  ) return unsafe;
  let raw;
  try { raw = readGuardedText(guard, guard.resolvedMdPath, { allowRedirectedRoot: true }); }
  catch { return { ...unsafe, unreadable: true }; }
  let externalBackupExists = false;
  try {
    const bakSt = lstatIfPresent(guard.resolvedExtBak);
    externalBackupExists = Boolean(bakSt && bakSt.isFile());
  } catch {}
  return {
    safe: true,
    exists: raw !== null,
    managed: hasMarkedBlock(raw, GEMINI_MD_BEGIN_MARKER, GEMINI_MD_END_MARKER),
    hasExternalBlock: hasMarkedBlock(raw, EXT_GEMINI_MD_BEGIN_MARKER, EXT_GEMINI_MD_END_MARKER),
    externalBackupExists,
    externalBackupPath: externalBackupExists ? guard.logicalExtBak : null
  };
}

function planAntiSilenceGeminiMd(geminiMdPath, platform, enabled, planOptions = {}) {
  const guard = createGeminiMdGuard(geminiMdPath, platform);
  const original = readGuardedText(guard, guard.resolvedMdPath, { allowRedirectedRoot: true });
  const adopt = enabled && hasMarkedBlock(original, EXT_GEMINI_MD_BEGIN_MARKER, EXT_GEMINI_MD_END_MARKER);
  if (adopt) guard.assertSafe(guard.resolvedExtBak);

  let restoreExternalBak = false;
  let externalBakContent = null;
  let externalBakRegularExists = false;
  if (!enabled) {
    const bakStat = lstatIfPresent(guard.resolvedExtBak);
    if (
      bakStat &&
      !bakStat.isSymbolicLink() &&
      bakStat.isFile() &&
      !hasUnsafeChildPath([guard.resolvedExtBak], guard.resolvedParent, platform)
    ) {
      externalBakRegularExists = true;
      if (planOptions.restoreExternalBackup !== false) {
        let candidateContent = null;
        try {
          candidateContent = readGuardedText(guard, guard.resolvedExtBak, { allowRedirectedRoot: true });
        } catch {
          candidateContent = null;
        }
        if (
          candidateContent !== null &&
          (
            planOptions.restoreExternalBackup === true ||
            hasMarkedBlock(candidateContent, EXT_GEMINI_MD_BEGIN_MARKER, EXT_GEMINI_MD_END_MARKER)
          )
        ) {
          restoreExternalBak = true;
          externalBakContent = candidateContent;
        }
      }
    }
  }

  const working = adopt
    ? stripMarkedBlock(original, EXT_GEMINI_MD_BEGIN_MARKER, EXT_GEMINI_MD_END_MARKER).text
    : original;
  const next = restoreExternalBak
    ? externalBakContent
    : updateMarkedBlock(working, GEMINI_MD_BEGIN_MARKER, GEMINI_MD_END_MARKER,
      enabled ? ANTI_SILENCE_NUDGE_GEMINI_BLOCK : null);
  assertGeminiRuleSize(next);

  return function applyGeminiMd() {
    if (restoreExternalBak) {
      guard.assertSafe(guard.resolvedExtBak);
      if (readGuardedText(guard, guard.resolvedExtBak, { allowRedirectedRoot: true }) !== externalBakContent) {
        throw new Error('rules_changed');
      }
      if (!guard.rootCheck.exists) fs.mkdirSync(guard.resolvedParent, { recursive: true });
      if (original !== next) {
        replaceGeminiRules(guard, original, next, { allowRedirectedRoot: true });
      }
      guard.assertSafe(guard.resolvedExtBak);
      fs.unlinkSync(guard.resolvedExtBak);
      return {
        changed: true,
        adoptedExternalGeminiMdBackup: false,
        externalGeminiMdBackupPath: null,
        restoredExternalGeminiMdBackup: true,
        externalGeminiMdBackupExists: false
      };
    }
    const changed = original !== next;
    if (changed) {
      if (!guard.rootCheck.exists) fs.mkdirSync(guard.resolvedParent, { recursive: true });
      if (adopt) writeFileAtomic(guard.resolvedExtBak, original, 0o600, guard.assertSafe);
      replaceGeminiRules(guard, original, next, { allowRedirectedRoot: true });
    }
    return {
      changed,
      adoptedExternalGeminiMdBackup: adopt,
      externalGeminiMdBackupPath: adopt ? guard.logicalExtBak : null,
      restoredExternalGeminiMdBackup: false,
      externalGeminiMdBackupExists: adopt || externalBakRegularExists
    };
  };
}

function removeGeminiRuleBlock(geminiMdPath, platform, begin, end) {
  const guard = createGeminiMdGuard(geminiMdPath, platform);
  const original = readGuardedText(guard, guard.resolvedMdPath, { allowRedirectedRoot: true });
  const next = updateMarkedBlock(original, begin, end, null);
  if (next === original) return false;
  replaceGeminiRules(guard, original, next, { allowRedirectedRoot: true });
  return true;
}

function inspectWorkStepsGeminiMd(geminiMdPath, platform = process.platform) {
  const guard = createGeminiMdGuard(geminiMdPath, platform);
  if (
    !guard.rootCheck.ok ||
    hasUnsafeChildPath([guard.resolvedMdPath], guard.resolvedParent, platform)
  ) {
    return { safe: false, exists: false, managed: false };
  }
  let raw;
  try { raw = readGuardedText(guard, guard.resolvedMdPath, { allowRedirectedRoot: true }); }
  catch { return { safe: false, exists: false, managed: false }; }
  return {
    safe: true,
    exists: raw !== null,
    managed: hasMarkedBlock(raw, WORK_STEPS_GEMINI_MD_BEGIN_MARKER, WORK_STEPS_GEMINI_MD_END_MARKER)
  };
}

function upsertWorkStepsGeminiMd(geminiMdPath, platform = process.platform) {
  const guard = createGeminiMdGuard(geminiMdPath, platform);
  guard.assertSafe(guard.resolvedMdPath);
  fs.mkdirSync(guard.resolvedParent, { recursive: true });
  const now = guard.assertSafe(guard.resolvedMdPath);
  Object.assign(guard.rootCheck, now);

  const originalRaw = readGuardedText(guard, guard.resolvedMdPath, { allowRedirectedRoot: true });
  const nextRaw = updateMarkedBlock(originalRaw, WORK_STEPS_GEMINI_MD_BEGIN_MARKER,
    WORK_STEPS_GEMINI_MD_END_MARKER, CHINESE_WORK_STEPS_GEMINI_BLOCK);
  const changed = originalRaw !== nextRaw;
  if (changed) {
    replaceGeminiRules(guard, originalRaw, nextRaw, { allowRedirectedRoot: true });
  }
  return { changed, managed: true, path: geminiMdPath };
}

function removeWorkStepsGeminiMd(geminiMdPath, platform = process.platform) {
  const changed = removeGeminiRuleBlock(geminiMdPath, platform, WORK_STEPS_GEMINI_MD_BEGIN_MARKER, WORK_STEPS_GEMINI_MD_END_MARKER);
  return { changed, managed: false, path: geminiMdPath };
}

async function syncWorkStepsGeminiRuleAsync(payload = {}) {
  const opts = payload && typeof payload === 'object' ? payload : {};
  const enabled = opts.enabled === true;
  const platform = opts.platform || process.platform;
  const geminiMdPath = resolveGeminiMdPath(opts);
  const lock = tryAcquireRuleLock(opts);
  if (!lock) return { ...ruleWriteBusy(), enabled };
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
  } finally {
    lock.release();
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
  } else if (geminiMdInfo.unreadable) {
    status = 'broken';
    errorKey = 'rehydrate.err.ruleReadFailed';
    error = '无法安全读取 GEMINI.md，请检查文件大小、编码和访问权限';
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

function isPluginManagedNudgeHookEntry(entry, logicalScriptPath, platform = process.platform) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
  const extraKeys = Object.keys(entry).filter(k => k !== 'enabled' && k !== 'PreInvocation');
  if (extraKeys.length > 0) return false;
  const handlers = Array.isArray(entry.PreInvocation) ? entry.PreInvocation : null;
  if (!handlers || handlers.length !== 1) return false;
  const handler = handlers[0];
  if (!handler || typeof handler !== 'object' || Array.isArray(handler)) return false;
  if (handler.type !== 'command' || typeof handler.command !== 'string') return false;
  const cmd = handler.command.trim();
  if (!cmd || !commandTargetsScript(cmd, logicalScriptPath, platform)) return false;
  const isManagedNative = isNativeHookCommand(cmd) && / hook silent-nudge /.test(cmd);
  const isManagedPython = /(?:^|\s)-X\s+utf8(?:\s|$)/.test(cmd);
  return isManagedNative || isManagedPython;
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
    const applyGeminiMd = planAntiSilenceGeminiMd(geminiMdPath, platform, true);
    paths.assertSafe(hooksDir, deployedScriptPath, paths.externalBak);
    const hasSavedBaseline = Boolean(modState.managed === true || modState.hadPreexistingHook === true);
    const existingHookEntry = Object.prototype.hasOwnProperty.call(hooksRead.data, NUDGE_HOOK_NAME)
      ? hooksRead.data[NUDGE_HOOK_NAME]
      : null;
    const isExternalPreexistingHook = Boolean(
      !hasSavedBaseline &&
      existingHookEntry &&
      typeof existingHookEntry === 'object' &&
      !Array.isArray(existingHookEntry) &&
      !isPluginManagedNudgeHookEntry(existingHookEntry, paths.logicalScriptPath, platform)
    );
    const hadPreexistingHook = hasSavedBaseline ? Boolean(modState.hadPreexistingHook) : isExternalPreexistingHook;
    const preexistingHook = hasSavedBaseline
      ? (modState.preexistingHook || null)
      : (isExternalPreexistingHook ? cloneRehydrateCacheValue(existingHookEntry) : null);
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

    const mdRes = applyGeminiMd();

    writeAntiSilenceModuleState({
      enabled: true,
      managed: true,
      runtime: usedNative ? 'native' : 'python',
      nativeSha256: usedNative ? deployedNativeSha : null,
      hadPreexistingHook,
      preexistingHook,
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

function updateAntiSilenceRules(options, pyInfo, update) {
  const lock = tryAcquireRuleLock(options);
  if (!lock) return ruleWriteBusy();
  try {
    return withHooksJsonLockSync(
      { ...options, _createConfigDirForLock: update === executeApplyAntiSilenceNudge },
      () => update(options, pyInfo)
    );
  } catch (err) {
    if (err && err.code === 'EHOOKSLOCKBUSY') {
      return {
        ok: false,
        reason: 'busy',
        errorKey: err.errorKey || 'rehydrate.err.hooksLockBusy',
        error: err.message,
        status: buildAntiSilenceNudgeStatus(options, pyInfo)
      };
    }
    return {
      ok: false,
      errorKey: err?.errorKey,
      error: err?.message || String(err),
      status: buildAntiSilenceNudgeStatus(options, pyInfo)
    };
  } finally {
    lock.release();
  }
}

async function updateAntiSilenceRulesAsync(options, pyInfo, update) {
  const lock = tryAcquireRuleLock(options);
  if (!lock) return ruleWriteBusy();
  try {
    return await withHooksJsonLockAsync(
      { ...options, _createConfigDirForLock: update === executeApplyAntiSilenceNudge },
      () => update(options, pyInfo)
    );
  } catch (err) {
    if (err && err.code === 'EHOOKSLOCKBUSY') {
      return {
        ok: false,
        reason: 'busy',
        errorKey: err.errorKey || 'rehydrate.err.hooksLockBusy',
        error: err.message,
        status: buildAntiSilenceNudgeStatus(options, pyInfo)
      };
    }
    return {
      ok: false,
      errorKey: err?.errorKey,
      error: err?.message || String(err),
      status: buildAntiSilenceNudgeStatus(options, pyInfo)
    };
  } finally {
    lock.release();
  }
}

function applyAntiSilenceNudge(options = {}) {
  const pyInfo = resolvePython310(options);
  return updateAntiSilenceRules(options, pyInfo, executeApplyAntiSilenceNudge);
}

async function applyAntiSilenceNudgeAsync(options = {}) {
  const pyInfo = await resolvePython310Async(options);
  return updateAntiSilenceRulesAsync(options, pyInfo, executeApplyAntiSilenceNudge);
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

  const bundled = resolveBundledAntiSilenceScript(options);

  try {
    const hasActivePreexistingHook = Boolean(modState.hadPreexistingHook && modState.preexistingHook && typeof modState.preexistingHook === 'object');
    const shouldRestoreExternal = Boolean(hasActivePreexistingHook || options.restoreExternalBackup === true);
    const applyGeminiMd = planAntiSilenceGeminiMd(geminiMdPath, platform, false, {
      restoreExternalBackup: shouldRestoreExternal
    });
    paths.assertSafe(hooksDir, deployedScriptPath, paths.externalBak);
    let changed = false;
    let skippedUnmanaged = false;
    let restoredExternalBackup = false;

    const hasHookEntry = Boolean(hooksRead.exists && Object.prototype.hasOwnProperty.call(hooksRead.data, NUDGE_HOOK_NAME));
    const currentHookEntry = hasHookEntry ? hooksRead.data[NUDGE_HOOK_NAME] : null;
    const managedHookEntry = Boolean(hasHookEntry && isPluginManagedNudgeHookEntry(currentHookEntry, paths.logicalScriptPath, platform));
    const hasPreexistingHook = Boolean(
      modState.hadPreexistingHook &&
      modState.preexistingHook &&
      typeof modState.preexistingHook === 'object' &&
      !Array.isArray(modState.preexistingHook)
    );

    if (hasHookEntry) {
      if (managedHookEntry) {
        const hooksObj = { ...hooksRead.data };
        if (hasPreexistingHook) {
          hooksObj[NUDGE_HOOK_NAME] = modState.preexistingHook;
        } else {
          delete hooksObj[NUDGE_HOOK_NAME];
        }
        paths.write(hooksJsonPath, JSON.stringify(hooksObj, null, 2) + '\n');
        changed = true;
      } else {
        skippedUnmanaged = true;
      }
    }

    const existingScript = paths.readScript();
    const isPluginDeployedScript = Boolean(
      existingScript !== null &&
      bundled.sha256 &&
      sha256Buffer(existingScript) === bundled.sha256
    );
    if (existingScript !== null) {
      if (isPluginDeployedScript) {
        const externalBakStat = lstatIfPresent(paths.externalBak);
        const canRestoreExternalBak = Boolean(
          (hasPreexistingHook || options.restoreExternalBackup === true) &&
          externalBakStat &&
          !externalBakStat.isSymbolicLink() &&
          externalBakStat.isFile()
        );
        if (canRestoreExternalBak) {
          paths.rename(paths.externalBak, deployedScriptPath);
          restoredExternalBackup = true;
        } else {
          paths.remove(deployedScriptPath);
        }
        changed = true;
      } else {
        skippedUnmanaged = true;
      }
    }

    const gcRes = gcNativeHookBinaries(paths, 'nudge', null);
    if (gcRes.removed.length > 0 || gcRes.trashed.length > 0) {
      changed = true;
    }

    const mdRes = applyGeminiMd();
    if (mdRes.changed) changed = true;

    const remainingExtBak = lstatIfPresent(paths.externalBak);

    writeAntiSilenceModuleState({
      enabled: false,
      managed: false,
      runtime: null,
      nativeSha256: null,
      hadPreexistingHook: false,
      preexistingHook: null,
      adoptedExternalBackup: restoredExternalBackup
        ? false
        : Boolean(modState.adoptedExternalBackup && remainingExtBak && !remainingExtBak.isSymbolicLink() && remainingExtBak.isFile()),
      adoptedExternalGeminiMdBackup: mdRes.restoredExternalGeminiMdBackup
        ? false
        : Boolean(modState.adoptedExternalGeminiMdBackup && mdRes.externalGeminiMdBackupExists)
    }, options);

    return result({
      ok: true,
      changed,
      restoredExternalBackup,
      restoredExternalGeminiMdBackup: Boolean(mdRes.restoredExternalGeminiMdBackup),
      ...(skippedUnmanaged ? { skippedUnmanaged: true } : {})
    });
  } catch (err) {
    return result({ ok: false, errorKey: err.errorKey, error: err.message });
  }
}

function disableAntiSilenceNudge(options = {}) {
  const pyInfo = options && options.skipPythonProbe === true
    ? { ok: false, command: null, executable: null, version: null }
    : resolvePython310(options);
  return updateAntiSilenceRules(options, pyInfo, executeDisableAntiSilenceNudge);
}

async function disableAntiSilenceNudgeAsync(options = {}) {
  const pyInfo = options && options.skipPythonProbe === true
    ? { ok: false, command: null, executable: null, version: null }
    : await resolvePython310Async(options);
  return updateAntiSilenceRulesAsync(options, pyInfo, executeDisableAntiSilenceNudge);
}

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

    let needDropFirstLine = false;
    if (mode === 'tail' && startOffset > 0) {
      const prevByteBuf = Buffer.allocUnsafe(1);
      const prevRead = fsImpl.readSync(fd, prevByteBuf, 0, 1, startOffset - 1);
      needDropFirstLine = !(prevRead === 1 && prevByteBuf[0] === 0x0A);
    }
    let firstChunk = true;
    let skippingOversized = false;
    let carry = '';
    let carryBytes = 0;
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
      if (firstChunk && startOffset > 0 && needDropFirstLine) {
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
            const tailBytes = Buffer.byteLength(tailPart, 'utf8');
            if (carryBytes + tailBytes > maxLineBytes) {
              carry = '';
              carryBytes = 0;
              skippingOversized = true;
              skippedOversizedLines += 1;
              if (needDropFirstLine) {
                needDropFirstLine = false;
                droppedPartialHead = true;
              }
            } else {
              carry += tailPart;
              carryBytes += tailBytes;
            }
          }
          break;
        }

        if (skippingOversized) {
          skippingOversized = false;
          carry = '';
          carryBytes = 0;
          cursor = nlIdx + 1;
          continue;
        }

        const seg = textChunk.slice(cursor, nlIdx);
        cursor = nlIdx + 1;
        const segBytes = Buffer.byteLength(seg, 'utf8');
        if (carryBytes + segBytes > maxLineBytes) {
          carry = '';
          carryBytes = 0;
          skippedOversizedLines += 1;
          if (needDropFirstLine) {
            needDropFirstLine = false;
            droppedPartialHead = true;
          }
          continue;
        }

        const fullLine = carry ? (carry + seg) : seg;
        carry = '';
        carryBytes = 0;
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
      if (Buffer.byteLength(rem, 'utf8') > maxLineBytes) {
        skippedOversizedLines += 1;
        if (needDropFirstLine) {
          needDropFirstLine = false;
          droppedPartialHead = true;
        }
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

const REHYDRATE_SKIPPED_BLOCK_TYPES = new Set([
  'image',
  'image_url',
  'input_image',
  'audio',
  'input_audio',
  'video',
  'file',
  'document',
  'tool_use',
  'tool_call',
  'function_call',
  'thinking',
  'redacted_thinking'
]);

function extractBoundedStructuredText(value, maxChars = 1600, maxDepth = 6, maxItems = 64) {
  if (value === null || value === undefined) return '';
  const charBudget = Number.isFinite(Number(maxChars)) && Number(maxChars) > 0
    ? Math.floor(Number(maxChars))
    : 1600;
  const depthBudget = Number.isFinite(Number(maxDepth)) && Number(maxDepth) >= 0
    ? Math.floor(Number(maxDepth))
    : 6;
  const itemBudget = Number.isFinite(Number(maxItems)) && Number(maxItems) > 0
    ? Math.floor(Number(maxItems))
    : 64;

  const chunks = [];
  let charCount = 0;
  let visitedItems = 0;

  const pushSegment = (raw) => {
    const trimmed = String(raw).trim();
    if (!trimmed || charCount >= charBudget) return;
    const sep = chunks.length > 0 ? 1 : 0;
    const remain = charBudget - charCount - sep;
    if (remain <= 0) return;
    const piece = trimmed.length > remain ? trimmed.slice(0, remain) : trimmed;
    chunks.push(piece);
    charCount += sep + piece.length;
  };

  const visit = (node, depth) => {
    if (node === null || node === undefined || depth > depthBudget || charCount >= charBudget || visitedItems >= itemBudget) {
      return;
    }
    visitedItems += 1;
    if (typeof node === 'string') {
      pushSegment(node);
      return;
    }
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i += 1) {
        if (charCount >= charBudget || visitedItems >= itemBudget) break;
        visit(node[i], depth + 1);
      }
      return;
    }
    if (typeof node !== 'object') return;
    const blockType = typeof node.type === 'string' ? node.type.trim().toLowerCase() : '';
    if (blockType && REHYDRATE_SKIPPED_BLOCK_TYPES.has(blockType)) return;
    if (typeof node.text === 'string') {
      pushSegment(node.text);
    } else if (node.text && typeof node.text === 'object' && typeof node.text.value === 'string') {
      pushSegment(node.text.value);
    }
    if (typeof node.summary === 'string') {
      pushSegment(node.summary);
    }
    if (node.content !== undefined) {
      visit(node.content, depth + 1);
    }
    if (Array.isArray(node.parts)) {
      visit(node.parts, depth + 1);
    }
    if (node.message && typeof node.message === 'object') {
      visit(node.message, depth + 1);
    }
    if (
      typeof node.value === 'string' &&
      node.text === undefined &&
      node.content === undefined &&
      node.summary === undefined &&
      !Array.isArray(node.parts) &&
      (!blockType || blockType.includes('text'))
    ) {
      pushSegment(node.value);
    }
  };

  visit(value, 0);
  return chunks.join('\n').trim();
}

function resolveRehydrateRecordRole(rec) {
  if (!rec || typeof rec !== 'object') return '';
  if (typeof rec.role === 'string' && rec.role.trim()) {
    return rec.role.trim().toLowerCase();
  }
  const topType = typeof rec.type === 'string' ? rec.type.trim().toLowerCase() : '';
  const nestedRole = rec.message && typeof rec.message === 'object' && typeof rec.message.role === 'string'
    ? rec.message.role.trim().toLowerCase()
    : '';
  if (topType && topType !== 'message' && topType !== 'event') {
    return topType;
  }
  if (nestedRole) return nestedRole;
  return topType;
}

function extractRehydrateRecordText(rec, maxChars) {
  if (!rec || typeof rec !== 'object') return '';
  const candidates = [rec.content, rec.parts, rec.message, rec.text, rec.summary];
  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    if (candidate === undefined || candidate === null) continue;
    const extracted = extractBoundedStructuredText(candidate, maxChars);
    if (extracted) return extracted;
  }
  return '';
}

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
    const rawConvId = rec.conversationId || rec.conversation_id || rec.sessionId
      || (rec.message && typeof rec.message === 'object' ? (rec.message.conversationId || rec.message.conversation_id || rec.message.sessionId) : null);
    if (!conversationId && typeof rawConvId === 'string') {
      conversationId = String(rawConvId).trim() || null;
    }
    const rawForkFrom = rec.forkFrom || rec.fork_from || rec.parentConversationId
      || (rec.message && typeof rec.message === 'object' ? (rec.message.forkFrom || rec.message.fork_from || rec.message.parentConversationId) : null);
    if (!forkFrom && typeof rawForkFrom === 'string') {
      forkFrom = String(rawForkFrom).trim() || null;
    }
    const role = resolveRehydrateRecordRole(rec);
    if (role === 'user' || role === 'user_input' || role === 'prompt') {
      const content = extractRehydrateRecordText(rec, 600);
      if (content) {
        recentUserPrompts.push(content.slice(0, 600));
        if (recentUserPrompts.length > maxPrompts) recentUserPrompts.shift();
      }
    } else if (role === 'checkpoint' || role === 'compact_summary' || role === 'summary') {
      const content = extractRehydrateRecordText(rec, 1200);
      if (content) {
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
  EMPTY_GUARD_SCRIPT_FILENAME,
  LEGACY_BUNDLED_REHYDRATE_SHA256S,
  LEGACY_BUNDLED_EMPTY_GUARD_SHA256S,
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
  VISUAL_EXPLAIN_GEMINI_MD_BEGIN_MARKER,
  VISUAL_EXPLAIN_GEMINI_MD_END_MARKER,
  VISUAL_EXPLAIN_CORE_PACKAGES,
  VISUAL_EXPLAIN_ALLOWED_PACKAGES,
  VISUAL_EXPLAIN_MANAGED_VENV_MARKER,
  buildVisualExplainRuleBlock,
  syncVisualExplainRuleBlock,
  handleVisualExplainConfig,
  resolveVisualPythonIdentity,
  getVisualExplainManagedVenvDir,
  validateManagedVenvDirSafe,
  buildVisualPythonSubprocessEnv,
  discoverTrustedUvBinary,
  classifyInstallFailure,
  sanitizeInstallErrorDetail,
  sanitizeInstallLogTail,
  probeVisualExplainEnvironments,
  installVisualExplainDeps,
  handleVisualExplainEnv,
  isWindowsAppsPythonStub,
  isUvToolsPath,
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
  HOOKS_LOCK_FILENAME,
  withHooksJsonLockSync,
  withHooksJsonLockAsync,
  isPluginManagedNudgeHookEntry,
  archiveScriptBackup,
  getManagedPythonDir,
  getPythonEmbedDownloadUrl,
  TRUSTED_PYTHON_DOWNLOAD_DOMAINS,
  isTrustedPythonDownloadHost,
  assertTrustedPythonDownloadUrl,
  downloadPythonZipAsync,
  ensureEmbeddedPythonAsync,
  resolveBundledRehydrateScript,
  resolveBundledEmptyGuardScript,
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
  syncManagedRehydrateUpgrade,
  syncManagedRehydrateUpgradeAsync,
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
