'use strict';
/**
 * Antigravity 会话本地磁盘占用异步统计与安全清理服务 (lib/meter-session-storage-stats.js)
 *
 * 核心职责：
 * 1. 全异步非阻塞 I/O (fs.promises) + 分批让出事件循环 + 子目录 mtimeMs 增量缓存，
 *    持久化至 session_storage_stats_cache_v1.json，未改动历史会话直接命中缓存返回。
 * 2. 四分类字节统计（加总恒等于 totalBytes）：
 *    - transcriptBytes: transcript.jsonl / transcript_full.jsonl / conversations/<id>.pb 等核心对话账本（永久锁定保护）
 *    - mediaBytes: .user_uploaded/ 及图片、音视频媒体文件
 *    - tempSystemBytes: .system_generated/steps/* / .system_generated/tasks/*.log / scratch/ 等系统临时生成物
 *    - artifactOtherBytes: *.md 产物文档与其余附属文件
 * 3. 安全瘦身清理 reclaimSessionTempStorage(options) 与一键还原 restoreReclaimedStorage(txId, options)：
 *    - 强制校验 confirmed === true；
 *    - 硬件级路径白名单与核心账本保护锁，仅允许回收符合策略的 tempSystemBytes 临时文件，不触碰对话记录与产物；
 *    - 清理前自动压缩备份至临时回收保险箱并二次校验 SHA-256，支持按事务 ID 原位还原并恢复时间戳。
 */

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

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_MIN_AGE_DAYS = 3;
const DEFAULT_MIN_STEP_LOG_BYTES = 16 * 1024;
const DEFAULT_MIN_TASK_LOG_BYTES = 16 * 1024;
const DEFAULT_MIN_SCRATCH_BYTES = 1;
const DEFAULT_YIELD_EVERY_OPS = 32;
const DEFAULT_CACHE_PERSIST_THROTTLE_MS = 1200;

const MB_UNIT = 1024 * 1024;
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

function resolveAppDataDirs(options = {}) {
  const dirs = [];
  const pushUnique = (p) => {
    if (!p || typeof p !== 'string') return;
    const resolved = path.resolve(p);
    if (!dirs.includes(resolved)) dirs.push(resolved);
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
  if (process.env.AG_DIR) pushUnique(process.env.AG_DIR);
  if (process.env.ANTIGRAVITY_APP_DATA_DIR) pushUnique(process.env.ANTIGRAVITY_APP_DATA_DIR);
  const home = os.homedir();
  pushUnique(path.join(home, '.gemini', 'antigravity'));
  pushUnique(path.join(home, '.gemini', 'antigravity-cli'));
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

/**
 * 归一化可安全瘦身回收策略参数，保证统计扫描与实际清理使用完全相同的口径。
 */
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

/**
 * 判断文件是否属于核心受保护对话记录（不可被任何清理策略触碰）。
 */
function isProtectedTranscriptFile(relPath, options = {}) {
  if (options && options.isExternalPb === true) return true;
  const posix = toPosixRelPath(relPath);
  if (!posix) return false;
  const base = path.posix.basename(posix);
  const ext = path.posix.extname(base).toLowerCase();
  if (TRANSCRIPT_FILENAME_RE.test(base)) return true;
  if (/^transcript/i.test(base) && ext === '.jsonl') return true;
  if (ext === '.pb') return true;
  return false;
}

/**
 * 判断会话内相对路径是否属于系统临时生成物及细分类型。
 * 返回 '' | 'step_output' | 'task_log' | 'scratch' | 'system_temp'
 */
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
    // 核心对话账本已在上方提前排除，此处仅接纳非 .jsonl 的纯运行日志文件
    if (ext !== '.jsonl' && (ext === '.log' || ext === '.tmp')) {
      return 'task_log';
    }
    return '';
  }
  return '';
}

/**
 * 将会话文件精确划分为 4 大互斥且完备的分类，保证四项之和恒等于 totalBytes。
 */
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

/**
 * 判断单个文件元数据在给定策略下是否属于“可安全瘦身回收空间”。
 */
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

/**
 * 硬件级白名单校验：判断会话内相对路径是否允许被瘦身清理接口删除。
 */
function isAllowedReclaimRelPath(relPath) {
  const posix = toPosixRelPath(relPath);
  if (!posix || posix.includes('..')) return false;
  if (isProtectedTranscriptFile(posix)) return false;
  const base = path.posix.basename(posix);
  const ext = path.posix.extname(base).toLowerCase();
  if (ext === '.jsonl' || ext === '.pb') return false;
  if (posix.startsWith('.user_uploaded/')) return false;

  const tempKind = classifyTempSystemSubkind(posix);
  return tempKind === 'step_output'
    || tempKind === 'task_log'
    || tempKind === 'scratch'
    || tempKind === 'system_temp';
}

async function safeLstat(fsp, targetPath) {
  try {
    return await fsp.lstat(targetPath);
  } catch (err) {
    if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) return null;
    throw err;
  }
}

async function atomicWriteJsonAsync(fsp, filePath, payload) {
  const dir = path.dirname(filePath);
  await fsp.mkdir(dir, { recursive: true });
  const rand = crypto.randomBytes(4).toString('hex');
  const tmpPath = path.join(dir, `.${path.basename(filePath)}.${process.pid}.${Date.now()}.${rand}.tmp`);
  const raw = JSON.stringify(payload, null, 2);
  await fsp.writeFile(tmpPath, raw, 'utf8');
  try {
    await fsp.rename(tmpPath, filePath);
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

/**
 * 格式化可读字节大小（纯 ASCII 单位，零彩色 Emoji）。
 */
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

/**
 * 根据空间体检报告生成结构化 Markdown 空间体检摘要（支持中英文，零彩色 Emoji）。
 */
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

/**
 * 纯函数：会话存储与空间膨胀健康快诊顾问 (Session Storage & Bloat Quick-Advisor)。
 * 自动识别：
 * 1. 磁盘总占用 Top 3 巨型会话与全部超阈值巨型会话；
 * 2. 媒体附件占比过高（>= 60% 且 >= 10MB）的重度附件会话；
 * 3. 可立即无损回收的临时日志空间汇总；
 * 4. 健康分级（healthy / moderate / bloated）与结构化建议项（一键筛选巨型会话、一键勾选可回收日志、导出 Markdown 空间体检摘要）。
 */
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

/**
 * 从会话缓存快照（dirSnapshots + pbMeta）快速聚合四分类字节与可回收字节（纯内存 O(1) 计算）。
 */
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
        const relFile = relDir === '.' ? f.name : `${relDir}/${f.name}`;
        const candidate = {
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
    pbPath: snapshot.pbMeta?.exists ? pbPath : null,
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

/**
 * 创建带内存+磁盘增量缓存的会话存储统计服务实例。
 */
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
  let cacheLoaded = false;
  let cacheDirty = false;
  let lastPersistAtMs = 0;
  let pendingPersistTimer = null;
  let activePersistPromise = null;

  // Map<sessionCacheKey, { conversationId, appDataDir, pbMeta, hotFiles, dirs }>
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
    const dirs = resolveAppDataDirs({ ...baseOptions, ...options });
    const targetCachePath = resolveCacheFilePath({ ...baseOptions, ...options }, dirs[0] || '');
    if (cacheLoaded && loadedCachePath === targetCachePath) {
      return targetCachePath;
    }
    loadedCachePath = targetCachePath;
    cacheLoaded = true;
    const diskData = await readJsonIfExistsAsync(fsp, targetCachePath);
    if (diskData && diskData.version === CACHE_SCHEMA_VERSION && diskData.sessions && typeof diskData.sessions === 'object') {
      for (const [k, v] of Object.entries(diskData.sessions)) {
        if (v && typeof v === 'object' && v.conversationId) {
          sessionCacheMap.set(k, v);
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

  /**
   * 增量扫描单个会话的磁盘占用。
   * 未发生目录 mtimeMs 与核心账本变化的会话全程 0 次 readdir，直接复用缓存。
   */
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

    // 1. 探测外部 conversations/<cid>.pb
    await bumpOp('stat');
    const pbStat = await safeLstat(fsp, pbPath);
    const pbMeta = (pbStat && pbStat.isFile() && !pbStat.isSymbolicLink())
      ? { exists: true, size: pbStat.size, mtimeMs: pbStat.mtimeMs }
      : { exists: false, size: 0, mtimeMs: 0 };

    // 2. 探测 brain/<cid> 会话根目录
    await bumpOp('stat');
    const brainRootStat = await safeLstat(fsp, sessionBrainDir);
    const brainExists = Boolean(brainRootStat && brainRootStat.isDirectory() && !brainRootStat.isSymbolicLink());

    if (!brainExists && !pbMeta.exists) {
      sessionCacheMap.delete(cacheKey);
      return null;
    }

    const nextDirs = {};
    let hadAnyReaddir = false;
    let reusedDirCount = 0;

    if (brainExists) {
      // 检查热文件（transcript.jsonl / transcript_full.jsonl）是否在目录 mtime 未变的情况下发生了原地追加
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

      // BFS 遍历目录树：对 mtimeMs 未变且无热文件原地追加的子目录跳过 readdir 与子文件 lstat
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
          reusedDirCount += 1;
          nextDirs[relDir] = prevDirNode;
          for (const childName of prevDirNode.childDirs) {
            const childRel = relDir === '.' ? childName : `${relDir}/${childName}`;
            const childAbs = path.join(absDir, childName);
            queue.push({ relDir: childRel, absDir: childAbs, knownStat: null });
          }
          continue;
        }

        // 目录发生变更或首次扫描：执行异步 readdir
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
          childDirs,
          files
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

      const fullCacheHit = Boolean(prevSnap && !hadAnyReaddir && pbUnchanged && prevDirCount === nextDirCount);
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

    // 仅有 conversations/<cid>.pb 而无 brain/<cid> 目录的会话
    const pbOnlyUnchanged = Boolean(
      prevSnap &&
      (!prevSnap.dirs || Object.keys(prevSnap.dirs).length === 0) &&
      prevSnap.pbMeta &&
      prevSnap.pbMeta.exists === pbMeta.exists &&
      Number(prevSnap.pbMeta.size) === Number(pbMeta.size) &&
      Number(prevSnap.pbMeta.mtimeMs) === Number(pbMeta.mtimeMs)
    );
    const nextSnapshot = {
      conversationId: cid,
      appDataDir: resolvedAppDir,
      pbMeta,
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

  /**
   * 扫描单个指定会话的磁盘占用。
   */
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
        result = stats;
        break;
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

  /**
   * 异步扫描全部本地会话磁盘占用，汇总全局四分类大盘与会话排行榜数据。
   */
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

    // 发现所有会话 ID（支持按缓存目录 mtimeMs 发现新增/删除会话；枚举顶层 brain 与 conversations 仅 O(1) 次顶层列表或按传入 conversationIds 过滤）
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
      if (brainRootStat && brainRootStat.isDirectory() && !brainRootStat.isSymbolicLink()) {
        // 若缓存中已记录顶层 brainRoot 的 mtimeMs 且未发生变化，可直接复用已知会话列表，连顶层 brain readdir 都省掉！
        const brainMetaKey = `__root_brain__::${process.platform === 'win32' ? resolvedApp.toLowerCase() : resolvedApp}`;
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
      }

      const convRootStat = await safeLstat(fsp, convRoot);
      if (convRootStat && convRootStat.isDirectory() && !convRootStat.isSymbolicLink()) {
        const convMetaKey = `__root_conv__::${process.platform === 'win32' ? resolvedApp.toLowerCase() : resolvedApp}`;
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
          for (const d of entries) {
            if (!d || (typeof d.isSymbolicLink === 'function' && d.isSymbolicLink())) continue;
            if (d.isFile() && d.name.toLowerCase().endsWith('.pb')) {
              const cid = d.name.slice(0, -3);
              if (isValidConversationId(cid)) {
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
      }
    }

    const sessions = [];
    const sessionById = {};
    const totals = createEmptyCategoryBreakdown();

    for (let i = 0; i < discoveredPairs.length; i += 1) {
      const pair = discoveredPairs[i];
      const item = await scanSingleSessionInternal(
        pair.conversationId,
        pair.appDataDir,
        { ...options, _normalizedPolicy: policy },
        metrics
      );
      if (item) {
        // 若同一 conversationId 在多个 appDataDir 下同时出现，合并归集
        if (sessionById[item.conversationId]) {
          const existing = sessionById[item.conversationId];
          existing.totalBytes += item.totalBytes;
          existing.transcriptBytes += item.transcriptBytes;
          existing.mediaBytes += item.mediaBytes;
          existing.tempSystemBytes += item.tempSystemBytes;
          existing.artifactOtherBytes += item.artifactOtherBytes;
          existing.reclaimableBytes += item.reclaimableBytes;
          existing.reclaimableFileCount += item.reclaimableFileCount;
          existing.fileCount += item.fileCount;
          existing.protectedBytes += item.protectedBytes;
          existing.updatedAtMs = Math.max(existing.updatedAtMs, item.updatedAtMs);
          existing.fromCache = existing.fromCache && item.fromCache;
        } else {
          sessionById[item.conversationId] = item;
          sessions.push(item);
        }

        totals.totalBytes += item.totalBytes;
        totals.transcriptBytes += item.transcriptBytes;
        totals.mediaBytes += item.mediaBytes;
        totals.tempSystemBytes += item.tempSystemBytes;
        totals.artifactOtherBytes += item.artifactOtherBytes;
        totals.reclaimableBytes += item.reclaimableBytes;
        totals.reclaimableFileCount += item.reclaimableFileCount;
        totals.fileCount += item.fileCount;
      }

      if ((i + 1) % 8 === 0) {
        await yieldEventLoop();
      }
    }

    // 默认按总磁盘占用倒序排列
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

  /**
   * 尝试自底向上清理已清空的临时子目录（仅限 scratch/ 与 .system_generated/steps/* 空壳子目录，绝不删除会话根目录）。
   */
  async function pruneEmptyTempSubdirs(sessionBrainDir, deletedRelPaths) {
    const candidateDirs = new Set();
    for (const rel of deletedRelPaths) {
      const posix = toPosixRelPath(rel);
      let dir = path.posix.dirname(posix);
      while (dir && dir !== '.' && (dir.startsWith('scratch') || dir.startsWith('.system_generated/steps/'))) {
        if (dir === '.system_generated/steps' || dir === '.system_generated') break;
        candidateDirs.add(dir);
        dir = path.posix.dirname(dir);
      }
    }
    const sorted = Array.from(candidateDirs).sort((a, b) => b.length - a.length);
    for (const relDir of sorted) {
      const absDir = path.join(sessionBrainDir, ...relDir.split('/'));
      if (!isSubPathSafe(sessionBrainDir, absDir)) continue;
      try {
        const items = await fsp.readdir(absDir);
        if (items.length === 0) {
          await fsp.rmdir(absDir);
        }
      } catch { }
    }
  }

  /**
   * 安全瘦身清理接口：
   * - 强制要求 options.confirmed === true；
   * - 硬件级白名单锁死仅允许清理 tempSystemBytes 中符合策略的临时文件，保护所有 transcript*.jsonl、.pb、媒体附件与产物文档；
   * - 清理前自动 gzip 备份至临时回收保险箱并读回校验 SHA-256，校验通过后方可执行删除。
   */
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
    // 若调用方传入了非法分类请求或目标路径列表，统计并硬件拦截一切非 tempSystemBytes 请求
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

    // 先做一次最新状态扫描，获取候选临时文件列表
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

    const backedUpEntries = [];
    const affectedSessionSet = new Set();
    const deletedBySessionDir = new Map();
    let reclaimedBytes = 0;
    let blobIndex = 0;

    for (const sess of scanRes.sessions) {
      const candidates = Array.isArray(sess.reclaimCandidates) ? sess.reclaimCandidates : [];
      if (candidates.length === 0) continue;

      for (const cand of candidates) {
        const posixRel = toPosixRelPath(cand.relPath);
        if (optionalRelFilter && !optionalRelFilter.has(posixRel)) {
          continue;
        }

        // 双重硬件级防线 1：白名单与核心对话账本保护校验
        if (!isAllowedReclaimRelPath(posixRel) || isProtectedTranscriptFile(posixRel)) {
          blockedProtectedCount += 1;
          continue;
        }

        const absFilePath = path.join(sess.sessionDir, ...posixRel.split('/'));
        // 双重硬件级防线 2：防止任何路径逃逸出该会话目录
        if (!isSubPathSafe(sess.sessionDir, absFilePath)) {
          blockedProtectedCount += 1;
          continue;
        }

        // 双重硬件级防线 3：TOCTOU 二次 lstat 校验（防止软链接替换或活跃任务刚刚写入更新）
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

        // 读取原文件并压缩写入回收保险箱，读回解压核验 SHA-256 一致后才执行删除
        const rawBuf = await fsp.readFile(absFilePath);
        const expectedHash = sha256Buffer(rawBuf);
        const expectedSize = rawBuf.length;

        await fsp.mkdir(blobsDir, { recursive: true });
        blobIndex += 1;
        const blobFileName = `blob_${String(blobIndex).padStart(5, '0')}.gz`;
        const blobAbsPath = path.join(blobsDir, blobFileName);
        const compressed = await gzipAsync(rawBuf);
        await fsp.writeFile(blobAbsPath, compressed);

        // 读回校验备份完整性
        const verifyCompressed = await fsp.readFile(blobAbsPath);
        const verifyUncompressed = await gunzipAsync(verifyCompressed);
        const verifyHash = sha256Buffer(verifyUncompressed);
        if (verifyUncompressed.length !== expectedSize || verifyHash !== expectedHash) {
          throw new Error(`保险箱备份哈希校验不一致 (${posixRel})，已中止删除以保护原文件`);
        }

        await fsp.unlink(absFilePath);

        reclaimedBytes += expectedSize;
        affectedSessionSet.add(sess.conversationId);
        if (!deletedBySessionDir.has(sess.sessionDir)) {
          deletedBySessionDir.set(sess.sessionDir, []);
        }
        deletedBySessionDir.get(sess.sessionDir).push(posixRel);

        backedUpEntries.push({
          index: blobIndex,
          conversationId: sess.conversationId,
          appDataDir: sess.appDataDir,
          sessionDir: sess.sessionDir,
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

    if (backedUpEntries.length === 0) {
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

    // 清理空的 scratch/ 与 steps/<id> 空目录
    for (const [sDir, relList] of deletedBySessionDir.entries()) {
      await pruneEmptyTempSubdirs(sDir, relList);
    }

    // 写入保险箱事务清单并附带确定性字段顺序的清单校验哈希
    const manifestBase = {
      version: 1,
      txId,
      createdAt: Date.now(),
      restoredAt: null,
      totalReclaimedBytes: reclaimedBytes,
      fileCount: backedUpEntries.length,
      policy,
      entries: backedUpEntries
    };
    const manifestHash = sha256Buffer(Buffer.from(JSON.stringify(buildCanonicalManifestCore(manifestBase)), 'utf8'));
    const manifestPayload = { ...manifestBase, manifestHash };
    const manifestPath = path.join(txDir, 'manifest.json');
    await atomicWriteJsonAsync(fsp, manifestPath, manifestPayload);

    // 立即失效受影响会话缓存并刷新落盘，使下一次读取实时反映瘦身后的大小
    for (const cid of affectedSessionSet) {
      invalidateSessionCache(cid);
    }
    await flushCache({ ...options, force: true });

    return {
      ok: true,
      txId,
      vaultManifestPath: manifestPath,
      reclaimedBytes,
      deletedFileCount: backedUpEntries.length,
      blockedProtectedCount,
      affectedSessions: Array.from(affectedSessionSet),
      policy
    };
  }

  /**
   * 按事务 ID 一键从临时回收保险箱还原已清理的临时文件，并逐文件核验 SHA-256 与原始字节大小。
   */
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
    const vaultRoot = resolveVaultRootDir({ ...baseOptions, ...options }, dirs[0] || '');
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

    const manifestPath = path.join(txDir, 'manifest.json');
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

    // 校验清单自身完整性哈希（基于固定字段顺序的核心载荷）
    if (manifest.manifestHash) {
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
    }

    const blobsDir = path.join(txDir, 'blobs');
    let restoredBytes = 0;
    let restoredFileCount = 0;
    const restoredSessionSet = new Set();

    for (let i = 0; i < manifest.entries.length; i += 1) {
      const entry = manifest.entries[i];
      const posixRel = toPosixRelPath(entry.relPath);
      if (!isAllowedReclaimRelPath(posixRel) || isProtectedTranscriptFile(posixRel)) {
        throw new Error(`还原目标路径不被允许 (${posixRel})`);
      }

      const sessionDir = path.resolve(entry.sessionDir);
      const targetAbs = path.join(sessionDir, ...posixRel.split('/'));
      if (!isSubPathSafe(sessionDir, targetAbs)) {
        throw new Error(`还原目标路径越界 (${posixRel})`);
      }

      const blobAbs = path.join(blobsDir, path.basename(String(entry.blobFile || '')));
      if (!isSubPathSafe(blobsDir, blobAbs)) {
        throw new Error(`备份块路径越界 (${entry.blobFile})`);
      }

      const compressedBuf = await fsp.readFile(blobAbs);
      const restoredBuf = await gunzipAsync(compressedBuf);
      const actualHash = sha256Buffer(restoredBuf);

      if (restoredBuf.length !== Number(entry.size) || actualHash !== entry.sha256) {
        throw new Error(`备份块哈希校验失败 (${posixRel}): expected=${entry.sha256}, actual=${actualHash}`);
      }

      const parentDir = path.dirname(targetAbs);
      await fsp.mkdir(parentDir, { recursive: true });
      const tmpRestorePath = path.join(parentDir, `.restore_${process.pid}_${Date.now()}_${i}.tmp`);
      await fsp.writeFile(tmpRestorePath, restoredBuf);
      try {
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

      // 落盘二次核验字节与哈希
      const diskVerifyBuf = await fsp.readFile(targetAbs);
      if (diskVerifyBuf.length !== Number(entry.size) || sha256Buffer(diskVerifyBuf) !== entry.sha256) {
        throw new Error(`还原落盘二次校验失败 (${posixRel})`);
      }

      restoredBytes += restoredBuf.length;
      restoredFileCount += 1;
      if (entry.conversationId) restoredSessionSet.add(entry.conversationId);

      if ((i + 1) % 16 === 0) {
        await yieldEventLoop();
      }
    }

    const updatedManifest = {
      ...manifest,
      restoredAt: Date.now()
    };
    await atomicWriteJsonAsync(fsp, manifestPath, updatedManifest);

    for (const cid of restoredSessionSet) {
      invalidateSessionCache(cid);
    }
    await flushCache({ ...options, force: true });

    return {
      ok: true,
      txId: cleanTxId,
      restoredBytes,
      restoredFileCount,
      restoredSessions: Array.from(restoredSessionSet)
    };
  }

  /**
   * 列出当前保险箱内可还原的清理事务记录（按创建时间倒序）。
   */
  async function listReclaimTransactions(options = {}) {
    const dirs = resolveAppDataDirs({ ...baseOptions, ...options });
    const vaultRoot = resolveVaultRootDir({ ...baseOptions, ...options }, dirs[0] || '');
    const rootStat = await safeLstat(fsp, vaultRoot);
    if (!rootStat || !rootStat.isDirectory()) return [];

    const entries = await fsp.readdir(vaultRoot, { withFileTypes: true }).catch(() => []);
    const out = [];
    for (const d of entries) {
      if (!d || !d.isDirectory() || !isValidTxId(d.name)) continue;
      const mf = await readJsonIfExistsAsync(fsp, path.join(vaultRoot, d.name, 'manifest.json'));
      if (mf && mf.txId === d.name) {
        out.push({
          txId: mf.txId,
          createdAt: mf.createdAt,
          restoredAt: mf.restoredAt || null,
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

// 默认单例导出便捷方法，同时支持 createSessionStorageScanner 创建完全隔离实例
const defaultScanner = createSessionStorageScanner();

module.exports = {
  CACHE_SCHEMA_VERSION,
  CACHE_FILENAME,
  VAULT_DIRNAME,
  STORAGE_CATEGORIES,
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
