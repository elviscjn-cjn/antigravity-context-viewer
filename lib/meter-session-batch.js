'use strict';
/**
 * Antigravity 全能型会话批量操作与跨项目会话迁移后端引擎 (meter-session-batch.js)
 *
 * 核心能力与安全契约：
 * 1. 会话批量状态与元数据持久化（session_batch_meta_v1.json & session_user_tags_v1.json）：
 *    - 批量置顶 / 取消置顶 (batchSetPinned)
 *    - 批量归档 / 取消归档及归档清理 (batchSetArchived)
 *    - 批量打标签 / 移除标签，统一 #tag 归一化并与搜索模块共享结构 (batchUpdateTags)
 *    - 批量 9 态状态标记 (batchSetStatus)
 * 2. 批量多格式导出 (batchExportSessions)：
 *    - 复用并兼容 lib/meter-session-export.js，支持 Markdown / 单文件自包含 HTML / 结构化 JSON
 *      独立目录导出与单文件汇总包导出，逐文件核验落盘字节数与 SHA-256。
 * 3. 跨项目会话批量迁移 (batchMigrateSessionsProject)：
 *    - 强制校验 confirmed === true + 参数指纹绑定的 confirmToken 二次确认；
 *    - 先执行会话目录树与前置元数据完整原子快照备份，逐文件校验字节数与 SHA-256；
 *    - 原子写穿工作区映射表与会话目录内工作区元数据，逐文件复核 SHA-256 零丢失，任何异常立即自动无损回滚。
 * 4. 批量安全删除 (batchDeleteSessionsWithBackup) 与一键事务撤销 (undoBatchTransaction)：
 *    - 绝不裸删，先完整备份至 session_batch_backups/<txId>/ 并核验 manifest.json 全部文件 SHA-256 后才移除；
 *    - 支持撤销任意一次批量删除、跨项目迁移、归档/置顶/标签/状态操作，采用双向暂存原子还原并二次核验 100% SHA-256 一致。
 * 5. 测试态物理沙盒护栏：
 *    - 测试环境下严禁访问或回退至宿主机真实用户会话目录，所有读写强制锁定在 os.tmpdir() 隔离沙盒树内。
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL, fileURLToPath } = require('node:url');

const { safeWriteJsonSync } = require('./meter-storage');
const {
  isValidConversationId,
  parseTranscriptForExportAsync,
  renderTranscriptMarkdown,
  renderTranscriptHtml,
  sanitizeExportTargetFilename,
  truncateUtfSafe,
  writeExportFileAtomically,
  escapeHtml
} = require('./meter-session-export');

const BATCH_META_FILENAME = 'session_batch_meta_v1.json';
const USER_TAGS_FILENAME = 'session_user_tags_v1.json';
const BACKUPS_DIRNAME = 'session_batch_backups';
const MANIFEST_FILENAME = 'manifest.json';
const STREAM_CHUNK_BYTES = 64 * 1024;
const MAX_TRANSACTION_HISTORY = 200;

const VALID_SESSION_STATUSES = Object.freeze([
  'draft',
  'todo',
  'in_progress',
  'in_review',
  'completed',
  'shipped',
  'canceled',
  'paused',
  'blocked'
]);
const VALID_STATUS_SET = new Set(VALID_SESSION_STATUSES);

const WORKSPACE_META_CANDIDATES = Object.freeze([
  'workspace.json',
  'metadata.json',
  'session_meta.json',
  '.ag_workspace_binding.json'
]);

/**
 * 判断当前是否处于自动化单测或强制沙盒隔离环境。
 */
function isTestOrSandboxMode(options = {}) {
  return Boolean(
    options?.enforceSandbox === true
    || process.env.AG_METER_TEST_MODE === '1'
    || process.env.NODE_TEST_CONTEXT
  );
}

function normalizePathForCompare(rawPath, platform = process.platform) {
  if (!rawPath || typeof rawPath !== 'string') return '';
  const resolved = path.resolve(rawPath);
  const trimmed = resolved.replace(/[\\/]+$/, '') || resolved;
  return platform === 'win32' ? trimmed.toLowerCase() : trimmed;
}

function isSameOrSubPath(candidatePath, basePath, platform = process.platform) {
  const cand = normalizePathForCompare(candidatePath, platform);
  const base = normalizePathForCompare(basePath, platform);
  if (!cand || !base) return false;
  if (cand === base) return true;
  const sep = platform === 'win32' ? '\\' : '/';
  const prefix = base.endsWith(sep) ? base : `${base}${sep}`;
  return cand.startsWith(prefix);
}

function resolveNearestExistingRealPath(targetPath, fsImpl = fs) {
  let cur = path.resolve(targetPath);
  for (let depth = 0; depth < 32; depth += 1) {
    try {
      if (fsImpl.existsSync(cur)) {
        if (typeof fsImpl.realpathSync?.native === 'function') {
          return fsImpl.realpathSync.native(cur);
        }
        if (typeof fsImpl.realpathSync === 'function') {
          return fsImpl.realpathSync(cur);
        }
        return cur;
      }
    } catch { }
    const parent = path.dirname(cur);
    if (!parent || parent === cur) break;
    cur = parent;
  }
  return path.resolve(targetPath);
}

/**
 * 收集当前允许的临时沙盒根目录集合（兼容 Windows D:\ACV-TestTemp 与 os.tmpdir() 实路径）。
 */
function collectAllowedTempRoots(fsImpl = fs) {
  const roots = [];
  const pushRoot = (raw) => {
    if (!raw || typeof raw !== 'string' || !raw.trim()) return;
    const resolved = path.resolve(raw.trim());
    if (!roots.includes(resolved)) roots.push(resolved);
    const real = resolveNearestExistingRealPath(resolved, fsImpl);
    if (real && !roots.includes(real)) roots.push(real);
  };
  pushRoot(os.tmpdir());
  pushRoot(process.env.TEMP);
  pushRoot(process.env.TMP);
  pushRoot(process.env.TMPDIR);
  return roots;
}

/**
 * 严格校验目标目录安全性：
 * 1. 任何环境下禁止指向磁盘根目录；
 * 2. 测试态 / 沙盒态下强制要求目录位于 os.tmpdir() 临时树内，且严禁触碰宿主机真实用户 .gemini 会话数据目录。
 */
function assertSafeBatchDirectory(targetDir, roleLabel, options = {}) {
  const fsImpl = options.fs || fs;
  if (!targetDir || typeof targetDir !== 'string' || !targetDir.trim()) {
    const err = new Error(`缺少有效的 ${roleLabel} 目录路径`);
    err.code = 'INVALID_DIRECTORY';
    throw err;
  }
  const resolved = path.resolve(targetDir.trim());
  const parsedRoot = path.parse(resolved).root;
  if (normalizePathForCompare(resolved) === normalizePathForCompare(parsedRoot)) {
    const err = new Error(`禁止将磁盘根目录作为 ${roleLabel}: ${resolved}`);
    err.code = 'UNSAFE_ROOT_DIRECTORY';
    throw err;
  }

  if (isTestOrSandboxMode(options)) {
    const realTarget = resolveNearestExistingRealPath(resolved, fsImpl);
    const realHome = resolveNearestExistingRealPath(os.homedir(), fsImpl);
    const forbiddenHostDirs = [
      path.join(realHome, '.gemini', 'antigravity'),
      path.join(realHome, '.gemini', 'antigravity-cli'),
      path.join(os.homedir(), '.gemini', 'antigravity'),
      path.join(os.homedir(), '.gemini', 'antigravity-cli')
    ];
    if (process.env.APPDATA) {
      forbiddenHostDirs.push(path.join(process.env.APPDATA, 'Antigravity'));
    }
    const allowedTempRoots = collectAllowedTempRoots(fsImpl);
    const insideAllowedTemp = allowedTempRoots.some(
      (tmpRoot) => isSameOrSubPath(resolved, tmpRoot) || isSameOrSubPath(realTarget, tmpRoot)
    );

    // 若宿主机本身将 HOME 设在临时测试目录之外，绝不允许触碰真实 .gemini 目录
    for (const hostDir of forbiddenHostDirs) {
      const hostInTemp = allowedTempRoots.some((tmpRoot) => isSameOrSubPath(hostDir, tmpRoot));
      if (!hostInTemp && (isSameOrSubPath(resolved, hostDir) || isSameOrSubPath(realTarget, hostDir))) {
        const err = new Error(`安全护栏拦截：测试态禁止访问宿主机真实会话目录 (${roleLabel}: ${resolved})`);
        err.code = 'SANDBOX_VIOLATION';
        throw err;
      }
    }

    if (!insideAllowedTemp) {
      const err = new Error(`安全铁律拦截：测试态 ${roleLabel} 必须位于 os.tmpdir() 隔离副本目录内 (${resolved})`);
      err.code = 'SANDBOX_VIOLATION';
      throw err;
    }
  }
  return resolved;
}

/**
 * 解析批量操作元数据与事务备份的存储目录 stateDir。
 */
function resolveBatchStateDir(options = {}) {
  const explicit = options.stateDir || options.storageDir || options.dataDir || '';
  if (typeof explicit === 'string' && explicit.trim()) {
    return assertSafeBatchDirectory(explicit, 'stateDir', options);
  }
  if (isTestOrSandboxMode(options)) {
    const err = new Error('安全铁律拦截：测试环境下必须显式传入位于 os.tmpdir() 内的隔离 stateDir');
    err.code = 'SANDBOX_VIOLATION';
    throw err;
  }
  if (typeof process.env.AG_METER_STATE_DIR === 'string' && process.env.AG_METER_STATE_DIR.trim()) {
    return assertSafeBatchDirectory(process.env.AG_METER_STATE_DIR, 'stateDir', options);
  }
  const fallback = path.join(os.homedir(), '.gemini', 'antigravity-context-viewer');
  return assertSafeBatchDirectory(fallback, 'stateDir', options);
}

/**
 * 解析会话数据所在的 appDataDir 候选列表（对应 <appDataDir>/brain/<sessionId>）。
 */
function resolveBatchAppDataDirs(options = {}) {
  const dirs = [];
  const pushDir = (raw) => {
    if (!raw || typeof raw !== 'string' || !raw.trim()) return;
    const safe = assertSafeBatchDirectory(raw, 'appDataDir', options);
    if (!dirs.includes(safe)) dirs.push(safe);
  };

  if (options.appDataDir) pushDir(options.appDataDir);
  if (Array.isArray(options.appDataDirs)) {
    for (const d of options.appDataDirs) pushDir(d);
  }

  if (dirs.length > 0) return dirs;

  if (isTestOrSandboxMode(options)) {
    const err = new Error('安全铁律拦截：测试环境下必须显式传入位于 os.tmpdir() 内的隔离 appDataDir');
    err.code = 'SANDBOX_VIOLATION';
    throw err;
  }

  if (process.env.AG_DIR) pushDir(process.env.AG_DIR);
  if (process.env.ANTIGRAVITY_APP_DATA_DIR) pushDir(process.env.ANTIGRAVITY_APP_DATA_DIR);
  const home = os.homedir();
  pushDir(path.join(home, '.gemini', 'antigravity'));
  pushDir(path.join(home, '.gemini', 'antigravity-cli'));
  return dirs;
}

/**
 * 校验并归一化会话 ID 列表，严防路径穿越与重复操作。
 */
function normalizeSessionIdList(rawIds) {
  if (!Array.isArray(rawIds)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of rawIds) {
    const sid = String(raw ?? '').trim();
    if (!sid) continue;
    if (!isValidConversationId(sid)) {
      const err = new Error(`非法会话 ID: ${sid}`);
      err.code = 'INVALID_SESSION_ID';
      throw err;
    }
    if (!seen.has(sid)) {
      seen.add(sid);
      out.push(sid);
    }
  }
  return out;
}

/**
 * 归一化单条用户标签：剥离前导 # 与空白、过滤控制字符，统一转为无前导 # 的紧凑标签名。
 */
function normalizeUserTag(rawTag, options = {}) {
  if (typeof rawTag !== 'string' && typeof rawTag !== 'number') return '';
  let clean = String(rawTag)
    .replace(/[\x00-\x1f\x7f]+/g, '')
    .trim()
    .replace(/^#+/, '')
    .trim()
    .replace(/\s+/g, '-');
  if (!clean) return '';
  if (options.preserveCase !== true) {
    clean = clean.toLowerCase();
  }
  if (clean.length > 64) {
    clean = clean.slice(0, 64);
  }
  return clean;
}

/**
 * 批量归一化并去重标签数组（同时支持传入空格/逗号分隔的标签字符串如 "#Frontend #Urgent"）。
 */
function normalizeUserTagList(rawInput, options = {}) {
  let items = [];
  if (Array.isArray(rawInput)) {
    items = rawInput;
  } else if (typeof rawInput === 'string') {
    items = rawInput.split(/[\s,，;；]+/).filter(Boolean);
  }
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const tag = normalizeUserTag(item, options);
    if (!tag) continue;
    const dedupeKey = tag.toLowerCase();
    if (!seen.has(dedupeKey)) {
      seen.add(dedupeKey);
      out.push(tag);
    }
  }
  return out;
}

function formatHashtag(tag) {
  const norm = normalizeUserTag(tag, { preserveCase: true });
  return norm ? `#${norm}` : '';
}

/**
 * 归一化项目/工作区绑定信息，同时输出标准 file:/// URI、本地路径与可读项目名称。
 */
function normalizeProjectBinding(rawProject, explicitName = '') {
  const raw = String(rawProject || '').trim();
  if (!raw) {
    return { projectUri: '', workspaceRoot: '', projectName: '' };
  }
  let projectUri = '';
  let workspaceRoot = '';

  if (/^file:\/\//i.test(raw)) {
    projectUri = raw.replace(/\/+$/, '');
    try {
      workspaceRoot = fileURLToPath(raw);
      projectUri = pathToFileURL(workspaceRoot).href.replace(/\/+$/, '');
    } catch {
      workspaceRoot = raw.replace(/^file:\/\/\/?/i, '');
    }
  } else if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    // 支持远程工作区 URI（如 vscode-remote://ssh-remote+host/path）
    projectUri = raw.replace(/\/+$/, '');
    workspaceRoot = raw;
  } else {
    workspaceRoot = path.resolve(raw);
    projectUri = pathToFileURL(workspaceRoot).href.replace(/\/+$/, '');
  }

  let derivedName = String(explicitName || '').trim();
  if (!derivedName) {
    const cleanSource = workspaceRoot || projectUri;
    const parts = cleanSource.replace(/[\\/]+$/, '').split(/[\\/]/).filter(Boolean);
    derivedName = parts.length > 0 ? decodeURIComponent(parts[parts.length - 1]) : cleanSource;
  }

  return {
    projectUri,
    workspaceRoot,
    projectName: derivedName
  };
}

/**
 * O(1) 堆内存流式计算单个文件的 SHA-256 哈希与精确字节大小（固定 64KB 复用块读取）。
 */
function computeFileSha256Sync(filePath, fsImpl = fs) {
  const fd = fsImpl.openSync(filePath, 'r');
  try {
    const st = fsImpl.fstatSync(fd);
    if (!st.isFile()) {
      const err = new Error(`目标不是普通文件: ${filePath}`);
      err.code = 'NOT_REGULAR_FILE';
      throw err;
    }
    const hash = crypto.createHash('sha256');
    const buf = Buffer.allocUnsafe(STREAM_CHUNK_BYTES);
    let offset = 0;
    let totalRead = 0;
    while (true) {
      const bytesRead = fsImpl.readSync(fd, buf, 0, STREAM_CHUNK_BYTES, offset);
      if (bytesRead <= 0) break;
      hash.update(bytesRead === STREAM_CHUNK_BYTES ? buf : buf.subarray(0, bytesRead));
      offset += bytesRead;
      totalRead += bytesRead;
    }
    if (totalRead !== st.size) {
      const err = new Error(`读取文件字节数与元数据不一致 (${filePath}: read=${totalRead}, stat=${st.size})`);
      err.code = 'SHORT_FILE_READ';
      throw err;
    }
    return {
      sha256: hash.digest('hex'),
      size: totalRead,
      mode: st.mode,
      mtimeMs: st.mtimeMs
    };
  } finally {
    try { fsImpl.closeSync(fd); } catch { }
  }
}

/**
 * 使用 64KB 固定块安全复制单个文件并保留时间戳，随后立即读回目标文件核对字节数与 SHA-256。
 */
function copyFileWithSha256VerifySync(srcPath, destPath, expectedEntry, fsImpl = fs) {
  const parentDir = path.dirname(destPath);
  fsImpl.mkdirSync(parentDir, { recursive: true });

  const readFd = fsImpl.openSync(srcPath, 'r');
  let writeFd = null;
  try {
    writeFd = fsImpl.openSync(destPath, 'w', expectedEntry?.mode || 0o666);
    const buf = Buffer.allocUnsafe(STREAM_CHUNK_BYTES);
    let readOffset = 0;
    while (true) {
      const bytesRead = fsImpl.readSync(readFd, buf, 0, STREAM_CHUNK_BYTES, readOffset);
      if (bytesRead <= 0) break;
      let writtenOffset = 0;
      while (writtenOffset < bytesRead) {
        const w = fsImpl.writeSync(writeFd, buf, writtenOffset, bytesRead - writtenOffset);
        writtenOffset += w;
      }
      readOffset += bytesRead;
    }
  } finally {
    if (writeFd !== null) {
      try { fsImpl.closeSync(writeFd); } catch { }
    }
    try { fsImpl.closeSync(readFd); } catch { }
  }

  if (expectedEntry && Number.isFinite(expectedEntry.mtimeMs)) {
    try {
      const mtimeSec = expectedEntry.mtimeMs / 1000;
      fsImpl.utimesSync(destPath, mtimeSec, mtimeSec);
    } catch { }
  }

  const verified = computeFileSha256Sync(destPath, fsImpl);
  if (expectedEntry) {
    if (verified.size !== expectedEntry.size || verified.sha256 !== expectedEntry.sha256) {
      const err = new Error(
        `文件复制后 SHA-256 完整性校验失败 (${destPath}): expected=${expectedEntry.size}/${expectedEntry.sha256}, actual=${verified.size}/${verified.sha256}`
      );
      err.code = 'SHA256_VERIFY_MISMATCH';
      throw err;
    }
  }
  return verified;
}

/**
 * 递归扫描会话目录树，输出稳定排序的逐文件大小、SHA-256 清单及空目录列表。
 * 拒绝任何内部符号链接以杜绝越权文件拷贝或误删。
 */
function scanDirectoryManifestSync(rootDir, fsImpl = fs, options = {}) {
  const ignoreTmp = options.ignoreAtomicTmp === true;
  if (!fsImpl.existsSync(rootDir)) {
    return {
      exists: false,
      files: [],
      emptyDirs: [],
      fileCount: 0,
      totalBytes: 0
    };
  }
  const rootStat = fsImpl.lstatSync(rootDir);
  if (rootStat.isSymbolicLink()) {
    const err = new Error(`安全拦截：拒绝操作符号链接会话目录 (${rootDir})`);
    err.code = 'SYMLINK_BLOCKED';
    throw err;
  }
  if (!rootStat.isDirectory()) {
    const err = new Error(`目标会话路径不是目录: ${rootDir}`);
    err.code = 'NOT_A_DIRECTORY';
    throw err;
  }

  const files = [];
  const emptyDirs = [];
  let totalBytes = 0;

  function walk(currentDir, relPrefix) {
    const entries = fsImpl.readdirSync(currentDir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    let keptChildren = 0;

    for (const ent of entries) {
      const name = ent.name;
      if (ignoreTmp && /^\..+\.[0-9a-f]{8}\.tmp$/i.test(name)) {
        continue;
      }
      const absPath = path.join(currentDir, name);
      const relPosix = relPrefix ? `${relPrefix}/${name}` : name;
      const lst = fsImpl.lstatSync(absPath);
      if (lst.isSymbolicLink()) {
        const err = new Error(`安全拦截：会话目录内包含非法符号链接 (${absPath})`);
        err.code = 'SYMLINK_BLOCKED';
        throw err;
      }
      keptChildren += 1;
      if (lst.isDirectory()) {
        walk(absPath, relPosix);
      } else if (lst.isFile()) {
        const digest = computeFileSha256Sync(absPath, fsImpl);
        files.push({
          relPath: relPosix,
          size: digest.size,
          sha256: digest.sha256,
          mode: digest.mode,
          mtimeMs: digest.mtimeMs
        });
        totalBytes += digest.size;
      }
    }

    if (keptChildren === 0 && relPrefix) {
      emptyDirs.push(relPrefix);
    }
  }

  walk(rootDir, '');
  files.sort((a, b) => a.relPath.localeCompare(b.relPath));
  emptyDirs.sort((a, b) => a.localeCompare(b));

  return {
    exists: true,
    files,
    emptyDirs,
    fileCount: files.length,
    totalBytes
  };
}

/**
 * 核对目录当前磁盘状态与预期清单是否 100% 字节级一致（文件数、路径、字节大小、SHA-256 哈希、空子目录）。
 */
function verifyDirectoryMatchesManifestSync(targetDir, expectedManifest, fsImpl = fs) {
  if (!expectedManifest.exists) {
    if (fsImpl.existsSync(targetDir)) {
      const err = new Error(`预期不存在的会话目录在磁盘上残留: ${targetDir}`);
      err.code = 'UNEXPECTED_DIR_EXISTS';
      throw err;
    }
    return { ok: true, verifiedFileCount: 0, totalBytes: 0 };
  }

  const actual = scanDirectoryManifestSync(targetDir, fsImpl);
  if (!actual.exists) {
    const err = new Error(`会话目录缺失，校验未通过: ${targetDir}`);
    err.code = 'MISSING_TARGET_DIR';
    throw err;
  }
  if (actual.files.length !== expectedManifest.files.length) {
    const err = new Error(
      `会话目录文件数量不一致 (${targetDir}): expected=${expectedManifest.files.length}, actual=${actual.files.length}`
    );
    err.code = 'FILE_COUNT_MISMATCH';
    throw err;
  }
  for (let i = 0; i < expectedManifest.files.length; i += 1) {
    const exp = expectedManifest.files[i];
    const act = actual.files[i];
    if (act.relPath !== exp.relPath || act.size !== exp.size || act.sha256 !== exp.sha256) {
      const err = new Error(
        `逐文件 SHA-256 完整性校验失败 (${targetDir}/${exp.relPath}): expected=${exp.size}/${exp.sha256}, actual=${act.relPath}:${act.size}/${act.sha256}`
      );
      err.code = 'SHA256_INTEGRITY_MISMATCH';
      throw err;
    }
  }
  for (const emptyRel of expectedManifest.emptyDirs || []) {
    const absEmpty = path.join(targetDir, ...emptyRel.split('/'));
    if (!fsImpl.existsSync(absEmpty)) {
      const err = new Error(`空子目录结构缺失 (${absEmpty})`);
      err.code = 'EMPTY_DIR_MISSING';
      throw err;
    }
  }
  return {
    ok: true,
    verifiedFileCount: actual.fileCount,
    totalBytes: actual.totalBytes
  };
}

/**
 * 将整个目录树复制到目标目录，并在复制完成后独立扫描目标目录核验全部文件的字节大小与 SHA-256。
 */
function cloneAndVerifyDirectoryTreeSync(srcDir, destDir, srcManifest, fsImpl = fs) {
  if (!srcManifest.exists) return { verifiedFileCount: 0, totalBytes: 0 };
  fsImpl.mkdirSync(destDir, { recursive: true });
  for (const emptyRel of srcManifest.emptyDirs || []) {
    fsImpl.mkdirSync(path.join(destDir, ...emptyRel.split('/')), { recursive: true });
  }
  for (const entry of srcManifest.files) {
    const srcFile = path.join(srcDir, ...entry.relPath.split('/'));
    const destFile = path.join(destDir, ...entry.relPath.split('/'));
    copyFileWithSha256VerifySync(srcFile, destFile, entry, fsImpl);
  }
  return verifyDirectoryMatchesManifestSync(destDir, srcManifest, fsImpl);
}

/**
 * 定位某个会话在 appDataDirs 下的物理目录（默认 <firstAppDataDir>/brain/<sessionId>）。
 */
function locateSessionBrainDir(sessionId, appDataDirs, fsImpl = fs) {
  const sid = String(sessionId || '').trim();
  if (!isValidConversationId(sid)) {
    const err = new Error(`非法会话 ID: ${sid}`);
    err.code = 'INVALID_SESSION_ID';
    throw err;
  }
  for (const appDir of appDataDirs) {
    const brainRoot = path.resolve(appDir, 'brain');
    const candidate = path.resolve(brainRoot, sid);
    if (!isSameOrSubPath(candidate, brainRoot) || normalizePathForCompare(candidate) === normalizePathForCompare(brainRoot)) {
      const err = new Error(`会话目录越界拦截: ${candidate}`);
      err.code = 'PATH_ESCAPE_BLOCKED';
      throw err;
    }
    if (fsImpl.existsSync(candidate)) {
      return {
        exists: true,
        appDataDir: appDir,
        brainRoot,
        sessionDir: candidate
      };
    }
  }
  const primaryAppDir = appDataDirs[0];
  const primaryBrainRoot = path.resolve(primaryAppDir, 'brain');
  const fallbackDir = path.resolve(primaryBrainRoot, sid);
  return {
    exists: false,
    appDataDir: primaryAppDir,
    brainRoot: primaryBrainRoot,
    sessionDir: fallbackDir
  };
}

function getBatchMetaFilePath(stateDir) {
  return path.join(stateDir, BATCH_META_FILENAME);
}

function getUserTagsFilePath(stateDir) {
  return path.join(stateDir, USER_TAGS_FILENAME);
}

function getBackupsRootDir(stateDir) {
  return path.join(stateDir, BACKUPS_DIRNAME);
}

function createEmptyBatchMeta() {
  return {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    sessions: {},
    workspaceMap: {},
    transactions: []
  };
}

function createEmptyUserTagsDoc() {
  return {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    sessions: {},
    tagIndex: {}
  };
}

function loadBatchMetaSync(stateDir, fsImpl = fs) {
  const filePath = getBatchMetaFilePath(stateDir);
  try {
    if (!fsImpl.existsSync(filePath)) return createEmptyBatchMeta();
    const raw = fsImpl.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return createEmptyBatchMeta();
    }
    return {
      schemaVersion: 1,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      sessions: (parsed.sessions && typeof parsed.sessions === 'object' && !Array.isArray(parsed.sessions))
        ? parsed.sessions
        : {},
      workspaceMap: (parsed.workspaceMap && typeof parsed.workspaceMap === 'object' && !Array.isArray(parsed.workspaceMap))
        ? parsed.workspaceMap
        : {},
      transactions: Array.isArray(parsed.transactions) ? parsed.transactions : []
    };
  } catch {
    return createEmptyBatchMeta();
  }
}

function saveBatchMetaSync(stateDir, metaDoc, fsImpl = fs) {
  const filePath = getBatchMetaFilePath(stateDir);
  const nextDoc = {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    sessions: metaDoc.sessions || {},
    workspaceMap: metaDoc.workspaceMap || {},
    transactions: Array.isArray(metaDoc.transactions)
      ? metaDoc.transactions.slice(-MAX_TRANSACTION_HISTORY)
      : []
  };
  const res = safeWriteJsonSync(filePath, nextDoc, {
    fs: fsImpl,
    validate: (obj) => Boolean(obj && obj.schemaVersion === 1 && typeof obj.sessions === 'object')
  });
  if (!res.ok) {
    const err = new Error(`保存会话批量元数据失败 (${res.phase}): ${res.error}`);
    err.code = 'SAVE_BATCH_META_FAILED';
    throw err;
  }
  return nextDoc;
}

function rebuildTagIndex(sessionsTagsMap) {
  const tagIndex = {};
  for (const [sid, list] of Object.entries(sessionsTagsMap || {})) {
    if (!Array.isArray(list)) continue;
    for (const rawTag of list) {
      const t = normalizeUserTag(rawTag, { preserveCase: true });
      if (!t) continue;
      const key = t.toLowerCase();
      if (!Array.isArray(tagIndex[key])) tagIndex[key] = [];
      if (!tagIndex[key].includes(sid)) tagIndex[key].push(sid);
    }
  }
  return tagIndex;
}

/**
 * 读取与搜索模块共享的 session_user_tags_v1.json（兼容 { sessions: {...} } 与扁平 { "<sid>": [...] } 两种结构）。
 */
function loadUserTagsSync(stateDir, fsImpl = fs) {
  const filePath = getUserTagsFilePath(stateDir);
  try {
    if (!fsImpl.existsSync(filePath)) return createEmptyUserTagsDoc();
    const raw = fsImpl.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return createEmptyUserTagsDoc();
    }
    const sessions = {};
    if (parsed.sessions && typeof parsed.sessions === 'object' && !Array.isArray(parsed.sessions)) {
      for (const [sid, arr] of Object.entries(parsed.sessions)) {
        if (isValidConversationId(sid)) {
          const norm = normalizeUserTagList(arr, { preserveCase: true });
          if (norm.length > 0) sessions[sid] = norm;
        }
      }
    } else {
      for (const [k, v] of Object.entries(parsed)) {
        if (k === 'schemaVersion' || k === 'updatedAt' || k === 'tagIndex') continue;
        if (isValidConversationId(k) && Array.isArray(v)) {
          const norm = normalizeUserTagList(v, { preserveCase: true });
          if (norm.length > 0) sessions[k] = norm;
        }
      }
    }
    return {
      schemaVersion: 1,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      sessions,
      tagIndex: rebuildTagIndex(sessions)
    };
  } catch {
    return createEmptyUserTagsDoc();
  }
}

function saveUserTagsSync(stateDir, tagsDoc, fsImpl = fs) {
  const filePath = getUserTagsFilePath(stateDir);
  const cleanSessions = {};
  for (const [sid, arr] of Object.entries(tagsDoc.sessions || {})) {
    if (!isValidConversationId(sid)) continue;
    const norm = normalizeUserTagList(arr, { preserveCase: true });
    if (norm.length > 0) {
      cleanSessions[sid] = norm;
    }
  }
  const nextDoc = {
    schemaVersion: 1,
    updatedAt: new Date().toISOString(),
    sessions: cleanSessions,
    tagIndex: rebuildTagIndex(cleanSessions)
  };
  const res = safeWriteJsonSync(filePath, nextDoc, {
    fs: fsImpl,
    validate: (obj) => Boolean(obj && obj.schemaVersion === 1 && typeof obj.sessions === 'object')
  });
  if (!res.ok) {
    const err = new Error(`保存用户标签索引失败 (${res.phase}): ${res.error}`);
    err.code = 'SAVE_USER_TAGS_FAILED';
    throw err;
  }
  return nextDoc;
}

function generateTransactionId(action = 'batch') {
  const cleanAct = String(action || 'batch').replace(/[^a-z0-9_]+/gi, '').slice(0, 20) || 'batch';
  return `tx_${cleanAct}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

/**
 * 计算绑定动作类型、排序会话集合与目标项目 URI 的防篡改二次确认令牌摘要。
 */
function computeConfirmTokenDigest({ action, sessionIds, targetProject = '' }) {
  const normAction = String(action || '').trim().toLowerCase();
  const sortedIds = normalizeSessionIdList(sessionIds).slice().sort();
  const normTarget = targetProject ? normalizeProjectBinding(targetProject).projectUri : '';
  const payload = `ag-session-batch-confirm-v1|${normAction}|${sortedIds.join(',')}|${normTarget}`;
  return crypto.createHash('sha256').update(payload, 'utf8').digest('hex').slice(0, 32);
}

/**
 * 签发二次确认安全令牌 confirmToken。
 */
function issueBatchConfirmToken(spec = {}) {
  const sessionIds = normalizeSessionIdList(spec.sessionIds || spec.conversationIds || []);
  if (sessionIds.length === 0) {
    const err = new Error('签发二次确认令牌失败：会话列表不能为空');
    err.code = 'EMPTY_SESSION_IDS';
    throw err;
  }
  const action = String(spec.action || '').trim().toLowerCase();
  if (!action) {
    const err = new Error('签发二次确认令牌失败：缺少操作类型 action');
    err.code = 'INVALID_CONFIRM_ACTION';
    throw err;
  }
  const digest = computeConfirmTokenDigest({
    action,
    sessionIds,
    targetProject: spec.targetProject || spec.toProject || ''
  });
  return `agconfirm_v1_${digest}`;
}

/**
 * 校验二次确认标志 confirmed === true 与防篡改 confirmToken（常量时间比较防止伪造）。
 */
function verifyBatchConfirmation(payload = {}, expectedSpec = {}) {
  if (payload?.confirmed !== true) {
    return {
      ok: false,
      code: 'CONFIRMATION_REQUIRED',
      error: '安全拦截：高危或变更路径类批量操作必须显式确认 (confirmed === true)'
    };
  }
  const candidate = String(payload?.confirmToken || '').trim();
  if (!candidate || !candidate.startsWith('agconfirm_v1_')) {
    return {
      ok: false,
      code: 'CONFIRM_TOKEN_REQUIRED',
      error: '安全拦截：缺少有效的二次确认令牌 confirmToken'
    };
  }
  const expectedToken = issueBatchConfirmToken(expectedSpec);
  const candBuf = Buffer.from(candidate, 'utf8');
  const expBuf = Buffer.from(expectedToken, 'utf8');
  if (candBuf.length !== expBuf.length || !crypto.timingSafeEqual(candBuf, expBuf)) {
    return {
      ok: false,
      code: 'CONFIRM_TOKEN_MISMATCH',
      error: '安全拦截：二次确认令牌与当前受影响会话列表或目标项目不匹配，请重新确认'
    };
  }
  return { ok: true };
}

function formatHumanBytes(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/**
 * 预评估批量操作影响范围（会话数量、文件总数、总字节大小、自动备份路径预览）并签发 confirmToken。
 */
function previewBatchImpact(payload = {}, options = {}) {
  const fsImpl = options.fs || fs;
  const stateDir = resolveBatchStateDir(options);
  const sessionIds = normalizeSessionIdList(payload.sessionIds || payload.conversationIds || []);
  if (sessionIds.length === 0) {
    return { ok: false, code: 'EMPTY_SESSION_IDS', error: '请至少选择 1 个会话' };
  }
  const action = String(payload.action || 'delete').trim().toLowerCase();
  const targetProject = payload.targetProject || payload.toProject || '';

  let appDataDirs = [];
  try {
    appDataDirs = resolveBatchAppDataDirs(options);
  } catch {
    appDataDirs = [];
  }

  let totalBytes = 0;
  let totalFiles = 0;
  let existingDiskSessions = 0;
  const sessionDetails = [];

  for (const sid of sessionIds) {
    if (appDataDirs.length > 0) {
      const located = locateSessionBrainDir(sid, appDataDirs, fsImpl);
      if (located.exists) {
        const scan = scanDirectoryManifestSync(located.sessionDir, fsImpl, { ignoreAtomicTmp: true });
        existingDiskSessions += 1;
        totalBytes += scan.totalBytes;
        totalFiles += scan.fileCount;
        sessionDetails.push({
          sessionId: sid,
          existsOnDisk: true,
          fileCount: scan.fileCount,
          byteLength: scan.totalBytes
        });
        continue;
      }
    }
    sessionDetails.push({
      sessionId: sid,
      existsOnDisk: false,
      fileCount: 0,
      byteLength: 0
    });
  }

  const confirmToken = issueBatchConfirmToken({
    action,
    sessionIds,
    targetProject
  });
  const backupsRoot = getBackupsRootDir(stateDir);

  return {
    ok: true,
    action,
    sessionIds,
    sessionCount: sessionIds.length,
    existingDiskSessions,
    totalFiles,
    totalBytes,
    humanSize: formatHumanBytes(totalBytes),
    backupsRoot,
    backupPathPromise: path.join(backupsRoot, `tx_${action}_<auto>`),
    targetProject: targetProject ? normalizeProjectBinding(targetProject) : null,
    confirmToken,
    sessions: sessionDetails
  };
}

/**
 * 提取指定会话集合在元数据表与标签表中的完整前置快照，供原子回滚与无损 Undo 使用。
 */
function capturePrevMetadataSnapshot(sessionIds, batchMeta, userTags) {
  const metaEntries = {};
  const workspaceEntries = {};
  const tagEntries = {};

  for (const sid of sessionIds) {
    if (Object.prototype.hasOwnProperty.call(batchMeta.sessions, sid)) {
      metaEntries[sid] = {
        existed: true,
        value: JSON.parse(JSON.stringify(batchMeta.sessions[sid]))
      };
    } else {
      metaEntries[sid] = { existed: false, value: null };
    }

    if (Object.prototype.hasOwnProperty.call(batchMeta.workspaceMap, sid)) {
      workspaceEntries[sid] = {
        existed: true,
        value: JSON.parse(JSON.stringify(batchMeta.workspaceMap[sid]))
      };
    } else {
      workspaceEntries[sid] = { existed: false, value: null };
    }

    if (Object.prototype.hasOwnProperty.call(userTags.sessions, sid)) {
      tagEntries[sid] = {
        existed: true,
        value: [...userTags.sessions[sid]]
      };
    } else {
      tagEntries[sid] = { existed: false, value: [] };
    }
  }

  return {
    metaEntries,
    workspaceEntries,
    tagEntries
  };
}

/**
 * 将 capturePrevMetadataSnapshot 采集的前置元数据快照精确恢复回内存结构并持久化。
 */
function restoreMetadataSnapshotSync(stateDir, prevSnapshot, batchMeta, userTags, fsImpl = fs) {
  if (!prevSnapshot || typeof prevSnapshot !== 'object') return;
  for (const [sid, rec] of Object.entries(prevSnapshot.metaEntries || {})) {
    if (rec && rec.existed && rec.value) {
      batchMeta.sessions[sid] = JSON.parse(JSON.stringify(rec.value));
    } else {
      delete batchMeta.sessions[sid];
    }
  }
  for (const [sid, rec] of Object.entries(prevSnapshot.workspaceEntries || {})) {
    if (rec && rec.existed && rec.value) {
      batchMeta.workspaceMap[sid] = JSON.parse(JSON.stringify(rec.value));
    } else {
      delete batchMeta.workspaceMap[sid];
    }
  }
  for (const [sid, rec] of Object.entries(prevSnapshot.tagEntries || {})) {
    if (rec && rec.existed && Array.isArray(rec.value) && rec.value.length > 0) {
      userTags.sessions[sid] = [...rec.value];
    } else {
      delete userTags.sessions[sid];
    }
  }
  saveUserTagsSync(stateDir, userTags, fsImpl);
  saveBatchMetaSync(stateDir, batchMeta, fsImpl);
}

/**
 * 创建带完整 SHA-256 清单核验的事务备份包（session_batch_backups/<txId>/）。
 * 若 includeDiskFiles 为 true，将完整克隆所有会话目录树并在克隆后逐文件复核 SHA-256 与字节大小。
 */
function createVerifiedTransactionBackupSync(spec = {}, options = {}) {
  const fsImpl = options.fs || fs;
  const {
    txId,
    action,
    stateDir,
    appDataDirs = [],
    sessionIds = [],
    prevMetaSnapshot,
    includeDiskFiles = false,
    extraMeta = {}
  } = spec;

  const backupsRoot = getBackupsRootDir(stateDir);
  fsImpl.mkdirSync(backupsRoot, { recursive: true });

  const finalBackupDir = path.join(backupsRoot, txId);
  const stagingDir = path.join(backupsRoot, `.${txId}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.staging`);

  let totalBytes = 0;
  let totalFiles = 0;
  const sessionEntries = [];
  const transcriptBrainIndex = {};

  try {
    fsImpl.mkdirSync(stagingDir, { recursive: true });

    if (includeDiskFiles) {
      for (const sid of sessionIds) {
        const located = locateSessionBrainDir(sid, appDataDirs, fsImpl);
        const scan = scanDirectoryManifestSync(located.sessionDir, fsImpl, { ignoreAtomicTmp: true });
        const backupRelDir = `files/${sid}`;
        const destSessionDir = path.join(stagingDir, 'files', sid);

        if (scan.exists) {
          cloneAndVerifyDirectoryTreeSync(located.sessionDir, destSessionDir, scan, fsImpl);
          if (typeof options.faultHook === 'function') {
            options.faultHook({ phase: 'after_backup_session', txId, sessionId: sid, destSessionDir });
          }
          // 二次复核备份副本 SHA-256
          verifyDirectoryMatchesManifestSync(destSessionDir, scan, fsImpl);
        }

        const transcriptFile = scan.files.find(
          (f) => f.relPath === '.system_generated/logs/transcript.jsonl' || f.relPath === 'transcript.jsonl'
        ) || null;
        const diskWsMeta = scan.exists ? readSessionDiskWorkspaceMetaSync(located.sessionDir, fsImpl) : null;
        transcriptBrainIndex[sid] = {
          sessionId: sid,
          existedOnDisk: scan.exists,
          appDataDir: located.appDataDir,
          brainDir: located.sessionDir,
          transcriptRelPath: transcriptFile ? transcriptFile.relPath : null,
          transcriptSha256: transcriptFile ? transcriptFile.sha256 : null,
          transcriptBytes: transcriptFile ? transcriptFile.size : 0,
          artifactRelPaths: scan.files
            .filter((f) => f.relPath !== (transcriptFile && transcriptFile.relPath))
            .map((f) => f.relPath),
          workspaceMetaFile: diskWsMeta ? diskWsMeta.fileName : null,
          workspaceUri: diskWsMeta ? diskWsMeta.existingUri : ''
        };

        totalBytes += scan.totalBytes;
        totalFiles += scan.fileCount;
        sessionEntries.push({
          sessionId: sid,
          existedOnDisk: scan.exists,
          appDataDir: located.appDataDir,
          originalDir: located.sessionDir,
          backupSubdir: backupRelDir,
          fileCount: scan.fileCount,
          totalBytes: scan.totalBytes,
          emptyDirs: scan.emptyDirs,
          files: scan.files
        });
      }
    }

    const manifest = {
      schemaVersion: 1,
      txId,
      action,
      createdAt: new Date().toISOString(),
      undoneAt: null,
      rolledBackAt: null,
      includeDiskFiles: Boolean(includeDiskFiles),
      sessionIds: [...sessionIds],
      sessionCount: sessionIds.length,
      totalFiles,
      totalBytes,
      extraMeta,
      prevMetaSnapshot,
      transcriptBrainIndex,
      sessions: sessionEntries
    };

    const stagingManifestPath = path.join(stagingDir, MANIFEST_FILENAME);
    const writeRes = safeWriteJsonSync(stagingManifestPath, manifest, {
      fs: fsImpl,
      validate: (obj) => Boolean(obj && obj.txId === txId && Array.isArray(obj.sessionIds))
    });
    if (!writeRes.ok) {
      const err = new Error(`写入备份事务清单 manifest.json 失败 (${writeRes.phase}): ${writeRes.error}`);
      err.code = 'MANIFEST_WRITE_FAILED';
      throw err;
    }

    renameWithRetrySync(fsImpl, stagingDir, finalBackupDir);
    return {
      txId,
      backupDir: finalBackupDir,
      manifestPath: path.join(finalBackupDir, MANIFEST_FILENAME),
      manifest,
      totalFiles,
      totalBytes
    };
  } catch (err) {
    try {
      if (fsImpl.existsSync(stagingDir)) {
        fsImpl.rmSync(stagingDir, { recursive: true, force: true });
      }
    } catch { }
    throw err;
  }
}

/**
 * 校验某个已落盘备份事务包的自身完整性（所有备份文件与 manifest.json 中的大小及 SHA-256 100% 匹配）。
 */
function verifyBackupIntegrity(txId, options = {}) {
  const fsImpl = options.fs || fs;
  const stateDir = resolveBatchStateDir(options);
  const cleanTxId = String(txId || '').trim();
  if (!cleanTxId || !/^[a-zA-Z0-9_-]{4,120}$/.test(cleanTxId)) {
    return { ok: false, code: 'INVALID_TX_ID', error: '无效的事务 ID' };
  }
  const backupDir = path.join(getBackupsRootDir(stateDir), cleanTxId);
  const manifestPath = path.join(backupDir, MANIFEST_FILENAME);
  if (!fsImpl.existsSync(manifestPath)) {
    return { ok: false, code: 'TX_NOT_FOUND', error: `未找到备份事务清单: ${cleanTxId}` };
  }

  let manifest;
  try {
    manifest = JSON.parse(fsImpl.readFileSync(manifestPath, 'utf8'));
  } catch (err) {
    return { ok: false, code: 'MANIFEST_CORRUPTED', error: `解析备份清单失败: ${err.message}` };
  }

  let verifiedFileCount = 0;
  let totalBytes = 0;
  if (manifest.includeDiskFiles && Array.isArray(manifest.sessions)) {
    for (const entry of manifest.sessions) {
      if (!entry.existedOnDisk) continue;
      const backupSessionDir = path.join(backupDir, ...String(entry.backupSubdir || `files/${entry.sessionId}`).split('/'));
      try {
        const res = verifyDirectoryMatchesManifestSync(
          backupSessionDir,
          { exists: true, files: entry.files || [], emptyDirs: entry.emptyDirs || [] },
          fsImpl
        );
        verifiedFileCount += res.verifiedFileCount;
        totalBytes += res.totalBytes;
      } catch (err) {
        return {
          ok: false,
          code: err.code || 'BACKUP_CORRUPTED',
          error: err.message,
          txId: cleanTxId
        };
      }
    }
  }

  return {
    ok: true,
    txId: cleanTxId,
    action: manifest.action,
    backupDir,
    manifestPath,
    manifest,
    verifiedFileCount,
    totalBytes
  };
}

/**
 * 双向原子暂存还原单个会话目录，并在最终目标路径上再次执行逐文件 SHA-256 100% 校验。
 */
function restoreSingleSessionDirAtomicallySync(sessionEntry, backupDir, fsImpl = fs, options = {}) {
  const originalDir = path.resolve(sessionEntry.originalDir);
  assertSafeBatchDirectory(path.dirname(originalDir), 'restoreBrainDir', options);

  if (!sessionEntry.existedOnDisk) {
    if (fsImpl.existsSync(originalDir)) {
      fsImpl.rmSync(originalDir, { recursive: true, force: true });
    }
    return { verifiedFileCount: 0, totalBytes: 0 };
  }

  const backupSessionDir = path.join(
    backupDir,
    ...String(sessionEntry.backupSubdir || `files/${sessionEntry.sessionId}`).split('/')
  );
  const expectedSpec = {
    exists: true,
    files: sessionEntry.files || [],
    emptyDirs: sessionEntry.emptyDirs || []
  };

  // 1. 先核验备份源本身 100% 完好
  verifyDirectoryMatchesManifestSync(backupSessionDir, expectedSpec, fsImpl);

  const parentDir = path.dirname(originalDir);
  fsImpl.mkdirSync(parentDir, { recursive: true });
  const rand = crypto.randomBytes(4).toString('hex');
  const stagingRestoreDir = path.join(parentDir, `.restore-${sessionEntry.sessionId}-${rand}.staging`);
  const prevSwapDir = path.join(parentDir, `.prev-${sessionEntry.sessionId}-${rand}.swap`);

  let swappedExisting = false;
  try {
    // 2. 在同分区临时目录完整构建还原目录树并校验 SHA-256
    cloneAndVerifyDirectoryTreeSync(backupSessionDir, stagingRestoreDir, expectedSpec, fsImpl);

    // 3. 若当前位置存在目录（例如迁移后已被修改的目录），先原子移入暂存区，防止还原失败时两头空
    if (fsImpl.existsSync(originalDir)) {
      renameWithRetrySync(fsImpl, originalDir, prevSwapDir);
      swappedExisting = true;
    }

    // 4. 原子重命名还原目录就位
    renameWithRetrySync(fsImpl, stagingRestoreDir, originalDir);

    // 5. 在最终路径上再次执行逐文件 SHA-256 与字节大小 100% 终检
    const finalVerify = verifyDirectoryMatchesManifestSync(originalDir, expectedSpec, fsImpl);

    if (swappedExisting && fsImpl.existsSync(prevSwapDir)) {
      fsImpl.rmSync(prevSwapDir, { recursive: true, force: true });
    }
    return finalVerify;
  } catch (err) {
    try {
      if (fsImpl.existsSync(stagingRestoreDir)) {
        fsImpl.rmSync(stagingRestoreDir, { recursive: true, force: true });
      }
    } catch { }
    if (swappedExisting && !fsImpl.existsSync(originalDir) && fsImpl.existsSync(prevSwapDir)) {
      try { renameWithRetrySync(fsImpl, prevSwapDir, originalDir); } catch { }
    }
    throw err;
  }
}

function ensureSessionMetaRecord(batchMeta, sessionId) {
  if (!batchMeta.sessions[sessionId] || typeof batchMeta.sessions[sessionId] !== 'object') {
    batchMeta.sessions[sessionId] = {
      sessionId,
      pinned: false,
      pinnedAt: null,
      archived: false,
      archivedAt: null,
      status: null,
      statusUpdatedAt: 0,
      statusSource: '',
      tags: [],
      projectUri: '',
      projectName: '',
      updatedAt: new Date().toISOString()
    };
  }
  return batchMeta.sessions[sessionId];
}

function appendTransactionRecord(batchMeta, record) {
  if (!Array.isArray(batchMeta.transactions)) {
    batchMeta.transactions = [];
  }
  batchMeta.transactions.push(record);
  if (batchMeta.transactions.length > MAX_TRANSACTION_HISTORY) {
    batchMeta.transactions = batchMeta.transactions.slice(-MAX_TRANSACTION_HISTORY);
  }
}

/**
 * 1. 批量置顶 / 取消置顶 (batchSetPinned)
 */
function batchSetPinned(payload = {}, options = {}) {
  const fsImpl = options.fs || fs;
  const stateDir = resolveBatchStateDir(options);
  const sessionIds = normalizeSessionIdList(payload.sessionIds || payload.conversationIds || []);
  if (sessionIds.length === 0) {
    return { ok: false, code: 'EMPTY_SESSION_IDS', error: '请至少选择 1 个会话' };
  }
  const pinned = payload.pinned !== false;
  const nowIso = new Date().toISOString();

  const batchMeta = loadBatchMetaSync(stateDir, fsImpl);
  const userTags = loadUserTagsSync(stateDir, fsImpl);
  const prevMetaSnapshot = capturePrevMetadataSnapshot(sessionIds, batchMeta, userTags);
  const txId = generateTransactionId(pinned ? 'pin' : 'unpin');

  const backup = createVerifiedTransactionBackupSync({
    txId,
    action: 'set_pinned',
    stateDir,
    sessionIds,
    prevMetaSnapshot,
    includeDiskFiles: false,
    extraMeta: { pinned }
  }, options);

  const updatedSessions = [];
  for (const sid of sessionIds) {
    const rec = ensureSessionMetaRecord(batchMeta, sid);
    rec.pinned = pinned;
    rec.pinnedAt = pinned ? nowIso : null;
    rec.updatedAt = nowIso;
    updatedSessions.push({ ...rec });
  }

  appendTransactionRecord(batchMeta, {
    txId,
    action: 'set_pinned',
    sessionIds,
    sessionCount: sessionIds.length,
    totalBytes: 0,
    backupDir: backup.backupDir,
    createdAt: nowIso,
    undoneAt: null,
    summary: `${pinned ? '批量置顶' : '批量取消置顶'} ${sessionIds.length} 个会话`
  });

  saveBatchMetaSync(stateDir, batchMeta, fsImpl);
  return {
    ok: true,
    txId,
    backupDir: backup.backupDir,
    pinned,
    updatedIds: sessionIds,
    count: sessionIds.length,
    sessions: updatedSessions
  };
}

/**
 * 2. 批量归档 / 取消归档及归档清理 (batchSetArchived)
 * 当 cleanup === true 时（归档并清理本地缓存/目录），强制要求 confirmed + confirmToken 与磁盘级完整 SHA-256 备份。
 */
function batchSetArchived(payload = {}, options = {}) {
  const fsImpl = options.fs || fs;
  const stateDir = resolveBatchStateDir(options);
  const sessionIds = normalizeSessionIdList(payload.sessionIds || payload.conversationIds || []);
  if (sessionIds.length === 0) {
    return { ok: false, code: 'EMPTY_SESSION_IDS', error: '请至少选择 1 个会话' };
  }
  const archived = payload.archived !== false;
  const cleanup = payload.cleanup === true;

  if (cleanup) {
    const confirmCheck = verifyBatchConfirmation(payload, {
      action: 'archive_cleanup',
      sessionIds
    });
    if (!confirmCheck.ok) return confirmCheck;
  }

  const appDataDirs = cleanup ? resolveBatchAppDataDirs(options) : [];
  const nowIso = new Date().toISOString();
  const batchMeta = loadBatchMetaSync(stateDir, fsImpl);
  const userTags = loadUserTagsSync(stateDir, fsImpl);
  const prevMetaSnapshot = capturePrevMetadataSnapshot(sessionIds, batchMeta, userTags);
  const actionName = cleanup ? 'archive_cleanup' : 'set_archived';
  const txId = generateTransactionId(cleanup ? 'archclean' : (archived ? 'archive' : 'unarchive'));

  const backup = createVerifiedTransactionBackupSync({
    txId,
    action: actionName,
    stateDir,
    appDataDirs,
    sessionIds,
    prevMetaSnapshot,
    includeDiskFiles: cleanup,
    extraMeta: { archived, cleanup }
  }, options);

  if (cleanup) {
    // 备份与 SHA-256 清单核验完成后，安全清理会话内的临时上传缓存与构建缓存，或移除已归档冷目录
    for (const entry of backup.manifest.sessions) {
      if (entry.existedOnDisk && fsImpl.existsSync(entry.originalDir)) {
        fsImpl.rmSync(entry.originalDir, { recursive: true, force: true });
      }
    }
  }

  const updatedSessions = [];
  for (const sid of sessionIds) {
    const rec = ensureSessionMetaRecord(batchMeta, sid);
    rec.archived = archived;
    rec.archivedAt = archived ? nowIso : null;
    if (archived && payload.unpinOnArchive === true) {
      rec.pinned = false;
      rec.pinnedAt = null;
    }
    rec.updatedAt = nowIso;
    updatedSessions.push({ ...rec });
  }

  appendTransactionRecord(batchMeta, {
    txId,
    action: actionName,
    sessionIds,
    sessionCount: sessionIds.length,
    totalBytes: backup.totalBytes,
    backupDir: backup.backupDir,
    createdAt: nowIso,
    undoneAt: null,
    summary: `${cleanup ? '批量归档清理' : (archived ? '批量归档' : '批量取消归档')} ${sessionIds.length} 个会话`
  });

  saveBatchMetaSync(stateDir, batchMeta, fsImpl);
  return {
    ok: true,
    txId,
    backupDir: backup.backupDir,
    archived,
    cleanup,
    updatedIds: sessionIds,
    count: sessionIds.length,
    totalBytes: backup.totalBytes,
    sessions: updatedSessions
  };
}

/**
 * 3. 批量打标签 / 移除标签 (batchUpdateTags)
 * 统一归一化 #tag，并与搜索模块共享同一 session_user_tags_v1.json。
 */
function batchUpdateTags(payload = {}, options = {}) {
  const fsImpl = options.fs || fs;
  const stateDir = resolveBatchStateDir(options);
  const sessionIds = normalizeSessionIdList(payload.sessionIds || payload.conversationIds || []);
  if (sessionIds.length === 0) {
    return { ok: false, code: 'EMPTY_SESSION_IDS', error: '请至少选择 1 个会话' };
  }

  const mode = String(payload.mode || 'merge').trim().toLowerCase();
  const tagOpts = { preserveCase: payload.preserveCase === true };
  const addTags = normalizeUserTagList(
    payload.addTags !== undefined ? payload.addTags : (mode === 'add' || mode === 'merge' ? payload.tags : []),
    tagOpts
  );
  const removeTags = normalizeUserTagList(
    payload.removeTags !== undefined ? payload.removeTags : (mode === 'remove' ? payload.tags : []),
    tagOpts
  );
  const replaceTags = (mode === 'replace' || Array.isArray(payload.setTags))
    ? normalizeUserTagList(payload.setTags !== undefined ? payload.setTags : payload.tags, tagOpts)
    : null;

  if (replaceTags === null && addTags.length === 0 && removeTags.length === 0) {
    return { ok: false, code: 'EMPTY_TAG_PATCH', error: '未提供有效的待添加或待移除标签' };
  }

  const nowIso = new Date().toISOString();
  const batchMeta = loadBatchMetaSync(stateDir, fsImpl);
  const userTags = loadUserTagsSync(stateDir, fsImpl);
  const prevMetaSnapshot = capturePrevMetadataSnapshot(sessionIds, batchMeta, userTags);
  const txId = generateTransactionId('tags');

  const backup = createVerifiedTransactionBackupSync({
    txId,
    action: 'update_tags',
    stateDir,
    sessionIds,
    prevMetaSnapshot,
    includeDiskFiles: false,
    extraMeta: { mode, addTags, removeTags, replaceTags }
  }, options);

  const removeLowerSet = new Set(removeTags.map((t) => t.toLowerCase()));
  const tagsBySession = {};

  for (const sid of sessionIds) {
    const rec = ensureSessionMetaRecord(batchMeta, sid);
    const existing = normalizeUserTagList(
      userTags.sessions[sid] || rec.tags || [],
      tagOpts
    );

    let nextTags;
    if (replaceTags !== null) {
      nextTags = [...replaceTags];
    } else {
      const merged = [...existing];
      const lowerSeen = new Set(merged.map((t) => t.toLowerCase()));
      for (const add of addTags) {
        if (!lowerSeen.has(add.toLowerCase())) {
          lowerSeen.add(add.toLowerCase());
          merged.push(add);
        }
      }
      nextTags = merged.filter((t) => !removeLowerSet.has(t.toLowerCase()));
    }

    rec.tags = nextTags;
    rec.updatedAt = nowIso;
    if (nextTags.length > 0) {
      userTags.sessions[sid] = nextTags;
    } else {
      delete userTags.sessions[sid];
    }
    tagsBySession[sid] = nextTags;
  }

  appendTransactionRecord(batchMeta, {
    txId,
    action: 'update_tags',
    sessionIds,
    sessionCount: sessionIds.length,
    totalBytes: 0,
    backupDir: backup.backupDir,
    createdAt: nowIso,
    undoneAt: null,
    summary: `批量更新 ${sessionIds.length} 个会话的标签`
  });

  const savedTagsDoc = saveUserTagsSync(stateDir, userTags, fsImpl);
  saveBatchMetaSync(stateDir, batchMeta, fsImpl);

  return {
    ok: true,
    txId,
    backupDir: backup.backupDir,
    updatedIds: sessionIds,
    count: sessionIds.length,
    tagsBySession,
    tagIndex: savedTagsDoc.tagIndex,
    userTagsPath: getUserTagsFilePath(stateDir)
  };
}

/**
 * 4. 批量状态标记 (batchSetStatus) — 对齐 9 态（并支持 null / 'none' 清除状态）
 */
function batchSetStatus(payload = {}, options = {}) {
  const fsImpl = options.fs || fs;
  const stateDir = resolveBatchStateDir(options);
  const sessionIds = normalizeSessionIdList(payload.sessionIds || payload.conversationIds || []);
  if (sessionIds.length === 0) {
    return { ok: false, code: 'EMPTY_SESSION_IDS', error: '请至少选择 1 个会话' };
  }

  const rawStatus = payload.status;
  const clearRequested = rawStatus === null || rawStatus === '' || String(rawStatus || '').trim().toLowerCase() === 'none';
  const cleanStatus = clearRequested ? null : String(rawStatus || '').trim().toLowerCase();

  if (!clearRequested && !VALID_STATUS_SET.has(cleanStatus)) {
    return {
      ok: false,
      code: 'INVALID_STATUS',
      error: `不支持的会话状态 "${rawStatus}"，合法 9 态为: ${VALID_SESSION_STATUSES.join(', ')}`
    };
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const batchMeta = loadBatchMetaSync(stateDir, fsImpl);
  const userTags = loadUserTagsSync(stateDir, fsImpl);
  const prevMetaSnapshot = capturePrevMetadataSnapshot(sessionIds, batchMeta, userTags);
  const txId = generateTransactionId('status');

  const backup = createVerifiedTransactionBackupSync({
    txId,
    action: 'set_status',
    stateDir,
    sessionIds,
    prevMetaSnapshot,
    includeDiskFiles: false,
    extraMeta: { status: cleanStatus }
  }, options);

  const statusBySession = {};
  for (const sid of sessionIds) {
    const rec = ensureSessionMetaRecord(batchMeta, sid);
    rec.status = cleanStatus;
    rec.statusUpdatedAt = nowMs;
    rec.statusSource = 'manual';
    rec.updatedAt = nowIso;
    statusBySession[sid] = cleanStatus;
  }

  appendTransactionRecord(batchMeta, {
    txId,
    action: 'set_status',
    sessionIds,
    sessionCount: sessionIds.length,
    totalBytes: 0,
    backupDir: backup.backupDir,
    createdAt: nowIso,
    undoneAt: null,
    summary: `批量标记 ${sessionIds.length} 个会话状态为 ${cleanStatus || '未设置'}`
  });

  saveBatchMetaSync(stateDir, batchMeta, fsImpl);
  return {
    ok: true,
    txId,
    backupDir: backup.backupDir,
    status: cleanStatus,
    updatedIds: sessionIds,
    count: sessionIds.length,
    statusBySession
  };
}

function normalizeBatchExportFormat(rawFormat) {
  const f = String(rawFormat || 'md').trim().toLowerCase().replace(/^\.+/, '');
  if (f === 'markdown' || f === 'md') return 'md';
  if (f === 'html' || f === 'htm') return 'html';
  if (f === 'json') return 'json';
  return '';
}

/**
 * 写盘后立即核对磁盘文件真实字节数与预期 Buffer 字节长度及 SHA-256 100% 匹配。
 */
async function writeAndVerifyExportBufferAsync(targetPath, contentStr, options = {}) {
  const fsImpl = options.fs || fs;
  const expectedBuf = Buffer.from(contentStr, 'utf8');
  const expectedSha256 = crypto.createHash('sha256').update(expectedBuf).digest('hex');
  await writeExportFileAtomically(targetPath, contentStr, 'utf8', options);
  const verified = computeFileSha256Sync(targetPath, fsImpl);
  if (verified.size !== expectedBuf.length || verified.sha256 !== expectedSha256) {
    const err = new Error(
      `导出文件落盘字节校验失败 (${targetPath}): expected=${expectedBuf.length}, actual=${verified.size}`
    );
    err.code = 'EXPORT_BYTE_VERIFY_FAILED';
    throw err;
  }
  return {
    savedPath: targetPath,
    byteLength: verified.size,
    sha256: verified.sha256
  };
}

function buildBatchBundleHtml(sessionPayloads, exportedAt) {
  const navItems = sessionPayloads.map((item, idx) => {
    const anchor = `batch-session-${idx + 1}`;
    const tagsHtml = item.tags.length > 0
      ? ` <span class="ag-bexp-tags">${item.tags.map((t) => escapeHtml(formatHashtag(t))).join(' ')}</span>`
      : '';
    return `<li><a href="#${anchor}">${idx + 1}. ${escapeHtml(item.title)}</a> <small>(${item.totalTurns} 轮)</small>${tagsHtml}</li>`;
  }).join('\n');

  const sections = sessionPayloads.map((item, idx) => {
    const anchor = `batch-session-${idx + 1}`;
    // 提取单个会话 HTML 的 main 主体，或安全包裹回退
    const singleHtml = renderTranscriptHtml(item.parsed, {
      conversationId: item.sessionId,
      includeThinking: item.includeThinking,
      includeTools: item.includeTools,
      exportedAt
    });
    const bodyMatch = singleHtml.match(/<main class="ag-exp-page">([\s\S]*?)<\/main>/i);
    const innerHtml = bodyMatch ? bodyMatch[1] : `<pre>${escapeHtml(item.markdown)}</pre>`;
    const metaBadges = [
      `会话 ID: <code>${escapeHtml(item.sessionId)}</code>`,
      item.status ? `状态: <code>${escapeHtml(item.status)}</code>` : '',
      item.projectUri ? `项目: <code>${escapeHtml(item.projectUri)}</code>` : '',
      item.tags.length > 0 ? `标签: ${item.tags.map((t) => `<code>${escapeHtml(formatHashtag(t))}</code>`).join(' ')}` : ''
    ].filter(Boolean).join(' · ');

    return `<section id="${anchor}" class="ag-bexp-section">
      <div class="ag-bexp-sec-bar">${metaBadges}</div>
      ${innerHtml}
    </section>`;
  }).join('\n<hr class="ag-exp-hr">\n');

  const firstHtml = renderTranscriptHtml(sessionPayloads[0].parsed, {
    conversationId: sessionPayloads[0].sessionId,
    includeThinking: sessionPayloads[0].includeThinking,
    includeTools: sessionPayloads[0].includeTools,
    exportedAt
  });
  const styleMatch = firstHtml.match(/<style>([\s\S]*?)<\/style>/i);
  const baseStyle = styleMatch ? styleMatch[1] : '';

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Antigravity 批量会话导出汇总 (${sessionPayloads.length} 个会话)</title>
<style>
${baseStyle}
.ag-bexp-toc { margin: 0 0 24px; padding: 14px 18px; border-radius: 12px; border: 1px solid var(--border, rgba(128,128,128,0.22)); background: var(--surface, rgba(128,128,128,0.06)); }
.ag-bexp-toc h2 { margin: 0 0 10px; font-size: 1.05em; }
.ag-bexp-toc ol { margin: 0; padding-left: 20px; }
.ag-bexp-toc li { margin: 4px 0; }
.ag-bexp-sec-bar { margin-bottom: 10px; font-size: 0.82em; color: var(--muted, #71717a); }
.ag-bexp-section { margin-bottom: 28px; }
</style>
</head>
<body>
  <main class="ag-exp-page">
    <nav class="ag-bexp-toc" aria-label="批量导出目录">
      <h2>会话汇总目录（共 ${sessionPayloads.length} 个会话 · 导出于 ${escapeHtml(exportedAt)}）</h2>
      <ol>${navItems}</ol>
    </nav>
    ${sections}
  </main>
</body>
</html>\n`;
}

/**
 * 5. 批量导出 (batchExportSessions)
 * 支持将选中的多个会话批量导出为 Markdown / HTML / JSON 目标文件夹或汇总包，并严格校验写出字节数。
 */
async function batchExportSessions(payload = {}, options = {}) {
  const fsImpl = options.fs || fs;
  const stateDir = resolveBatchStateDir(options);
  const appDataDirs = resolveBatchAppDataDirs(options);
  const sessionIds = normalizeSessionIdList(payload.sessionIds || payload.conversationIds || []);
  if (sessionIds.length === 0) {
    return { ok: false, code: 'EMPTY_SESSION_IDS', error: '请至少选择 1 个会话' };
  }

  const format = normalizeBatchExportFormat(payload.format || 'md');
  if (!format) {
    return { ok: false, code: 'INVALID_EXPORT_FORMAT', error: `不支持的导出格式: ${payload.format}` };
  }

  const outputDir = typeof payload.outputDir === 'string' && payload.outputDir.trim()
    ? assertSafeBatchDirectory(payload.outputDir, 'outputDir', options)
    : '';
  const outputPath = typeof payload.outputPath === 'string' && payload.outputPath.trim()
    ? path.resolve(payload.outputPath.trim())
    : '';
  if (outputPath) {
    assertSafeBatchDirectory(path.dirname(outputPath), 'outputPathParent', options);
  }
  const returnContentOnly = !outputDir && !outputPath && payload.returnContent === true;
  if (!outputDir && !outputPath && !returnContentOnly) {
    return { ok: false, code: 'MISSING_EXPORT_TARGET', error: '批量导出必须指定 outputDir、outputPath 或 returnContent: true' };
  }

  const includeThinking = payload.includeThinking === true;
  const includeTools = payload.includeTools === true;
  const writeBundle = Boolean(outputPath || payload.bundle === true || returnContentOnly);
  const exportedAt = payload.exportedAt || new Date().toISOString();

  const batchMeta = loadBatchMetaSync(stateDir, fsImpl);
  const userTags = loadUserTagsSync(stateDir, fsImpl);

  const sessionPayloads = [];
  const skippedSessions = [];

  for (const sid of sessionIds) {
    const located = locateSessionBrainDir(sid, appDataDirs, fsImpl);
    const candidates = [
      path.join(located.sessionDir, '.system_generated', 'logs', 'transcript.jsonl'),
      path.join(located.sessionDir, 'transcript.jsonl')
    ];
    const transcriptPath = candidates.find((p) => fsImpl.existsSync(p)) || '';
    if (!transcriptPath) {
      if (payload.skipMissing === true) {
        skippedSessions.push({ sessionId: sid, reason: 'TRANSCRIPT_NOT_FOUND' });
        continue;
      }
      return {
        ok: false,
        code: 'TRANSCRIPT_NOT_FOUND',
        error: `未找到会话 ${sid} 的 transcript.jsonl`,
        sessionId: sid
      };
    }

    const parsed = await parseTranscriptForExportAsync(transcriptPath, options);
    const metaRec = batchMeta.sessions[sid] || {};
    const wsRec = batchMeta.workspaceMap[sid] || {};
    const tags = normalizeUserTagList(userTags.sessions[sid] || metaRec.tags || [], { preserveCase: true });
    const projectUri = wsRec.projectUri || metaRec.projectUri || '';
    const status = metaRec.status || null;
    const pinned = Boolean(metaRec.pinned);
    const archived = Boolean(metaRec.archived);

    const baseMd = renderTranscriptMarkdown(parsed, {
      conversationId: sid,
      includeThinking,
      includeTools,
      exportedAt
    });
    const metaHeaderLines = [];
    if (projectUri) metaHeaderLines.push(`> 所属项目: ${projectUri}`);
    if (status) metaHeaderLines.push(`> 会话状态: ${status}`);
    if (tags.length > 0) metaHeaderLines.push(`> 会话标签: ${tags.map(formatHashtag).join(' ')}`);
    const enrichedMd = metaHeaderLines.length > 0
      ? `${metaHeaderLines.join('\n')}\n\n${baseMd}`
      : baseMd;

    sessionPayloads.push({
      sessionId: sid,
      title: parsed.title || sid,
      totalTurns: parsed.totalTurns,
      totalSteps: parsed.totalSteps,
      transcriptPath,
      parsed,
      includeThinking,
      includeTools,
      tags,
      status,
      pinned,
      archived,
      projectUri,
      markdown: enrichedMd
    });
  }

  if (sessionPayloads.length === 0) {
    return { ok: false, code: 'NO_EXPORTABLE_SESSIONS', error: '选中的会话均无有效对话记录可导出' };
  }

  const exportedFiles = [];
  let totalBytes = 0;

  if (outputDir) {
    fsImpl.mkdirSync(outputDir, { recursive: true });
    for (let i = 0; i < sessionPayloads.length; i += 1) {
      const item = sessionPayloads[i];
      const shortSid = item.sessionId.slice(0, 8);
      const safeFile = sanitizeExportTargetFilename(
        `${String(i + 1).padStart(2, '0')}-${item.title}-${shortSid}.${format}`,
        { defaultExt: format, fallbackStem: `session-${shortSid}` }
      );
      const filePath = path.join(outputDir, safeFile);

      let content = '';
      if (format === 'md') {
        content = item.markdown;
      } else if (format === 'html') {
        content = renderTranscriptHtml(item.parsed, {
          conversationId: item.sessionId,
          includeThinking,
          includeTools,
          exportedAt
        });
      } else {
        content = JSON.stringify({
          schemaVersion: 1,
          exportedAt,
          conversationId: item.sessionId,
          title: item.title,
          projectUri: item.projectUri || null,
          status: item.status,
          pinned: item.pinned,
          archived: item.archived,
          tags: item.tags,
          hashtags: item.tags.map(formatHashtag),
          totalTurns: item.totalTurns,
          totalSteps: item.totalSteps,
          turns: item.parsed.turns
        }, null, 2) + '\n';
      }

      const verified = await writeAndVerifyExportBufferAsync(filePath, content, options);
      totalBytes += verified.byteLength;
      exportedFiles.push({
        sessionId: item.sessionId,
        title: item.title,
        format,
        savedPath: verified.savedPath,
        byteLength: verified.byteLength,
        sha256: verified.sha256,
        totalTurns: item.totalTurns
      });
    }
  }

  let bundleResult = null;
  let inlineContent = null;
  const suggestedFilename = sanitizeExportTargetFilename(
    `antigravity-batch-export-${sessionPayloads.length}sessions.${format}`,
    { defaultExt: format }
  );

  if (writeBundle) {
    let bundleContent = '';
    if (format === 'md') {
      const toc = sessionPayloads.map((it, idx) => `${idx + 1}. **${it.title}** (\`${it.sessionId}\` · ${it.totalTurns} 轮)`).join('\n');
      const body = sessionPayloads.map((it) => it.markdown).join('\n\n---\n\n');
      bundleContent = `# Antigravity 批量会话导出汇总\n\n- 导出时间: ${exportedAt}\n- 会话总数: ${sessionPayloads.length}\n\n## 目录\n\n${toc}\n\n---\n\n${body}`;
    } else if (format === 'html') {
      bundleContent = buildBatchBundleHtml(sessionPayloads, exportedAt);
    } else {
      bundleContent = JSON.stringify({
        schemaVersion: 1,
        exportedAt,
        sessionCount: sessionPayloads.length,
        sessions: sessionPayloads.map((it) => ({
          conversationId: it.sessionId,
          title: it.title,
          projectUri: it.projectUri || null,
          status: it.status,
          pinned: it.pinned,
          archived: it.archived,
          tags: it.tags,
          hashtags: it.tags.map(formatHashtag),
          totalTurns: it.totalTurns,
          totalSteps: it.totalSteps,
          turns: it.parsed.turns
        }))
      }, null, 2) + '\n';
    }

    if (returnContentOnly) {
      const buf = Buffer.from(bundleContent, 'utf8');
      const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
      totalBytes += buf.length;
      inlineContent = bundleContent;
      bundleResult = {
        savedPath: null,
        byteLength: buf.length,
        sha256
      };
    } else {
      const resolvedBundlePath = outputPath
        || path.join(outputDir, sanitizeExportTargetFilename(`batch-sessions-summary.${format}`, { defaultExt: format }));
      const verifiedBundle = await writeAndVerifyExportBufferAsync(resolvedBundlePath, bundleContent, options);
      totalBytes += verifiedBundle.byteLength;
      if (payload.returnContent === true) {
        inlineContent = bundleContent;
      }
      bundleResult = {
        savedPath: verifiedBundle.savedPath,
        byteLength: verifiedBundle.byteLength,
        sha256: verifiedBundle.sha256
      };
    }
  }

  return {
    ok: true,
    format,
    exportedAt,
    exportedCount: sessionPayloads.length,
    skippedSessions,
    totalBytes,
    suggestedFilename,
    files: exportedFiles,
    bundlePath: bundleResult ? bundleResult.savedPath : null,
    bundleByteLength: bundleResult ? bundleResult.byteLength : 0,
    bundleSha256: bundleResult ? bundleResult.sha256 : null,
    ...(inlineContent !== null ? { content: inlineContent } : {})
  };
}

const HANDOFF_FILE_EXT_RE = /\.(?:js|mjs|cjs|ts|tsx|jsx|json|md|css|scss|less|html|vue|svelte|py|rs|go|java|kt|c|cc|cpp|h|hpp|cs|rb|php|sh|ps1|bat|cmd|yml|yaml|toml|sql|xml|proto|lock)$/i;

/**
 * 清理交接简报摘录文本：剥离外部包装标签、浓缩多行代码块为简短占位并压缩空白。
 */
function summarizeTextForHandoff(rawText, maxChars = 420) {
  let text = String(rawText || '').trim();
  if (!text) return '';
  text = text
    .replace(/<\/?USER_REQUEST>/gi, '')
    .replace(/```([a-zA-Z0-9_+#.-]*)\r?\n[\s\S]*?```/g, (_m, lang) => {
      const tag = String(lang || '').trim();
      return tag ? `[代码块: ${tag}]` : '[代码块]';
    })
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!text) return '';
  const limit = Math.max(48, Number(maxChars) || 420);
  if (text.length <= limit) return text;
  const clipped = truncateUtfSafe(text, limit, limit * 3).trimEnd();
  return `${clipped}...`;
}

/**
 * 归一化单条候选文件路径，过滤网页链接、锚点与非路径噪声。
 */
function normalizeMentionedFilePathCandidate(rawCandidate) {
  let s = String(rawCandidate || '').trim();
  if (!s) return '';
  s = s.replace(/^[`"'([{<]+|[`"')\]}>.,;:!?。，、；：！？]+$/g, '').trim();
  if (!s || /^(?:https?|mailto|data|javascript|vscode-webview):/i.test(s)) return '';

  if (/^file:\/\//i.test(s)) {
    const noHash = s.replace(/#.*$/, '').replace(/\?.*$/, '');
    try {
      s = fileURLToPath(noHash);
    } catch {
      s = decodeURIComponent(noHash.replace(/^file:\/\/\/?/i, ''));
    }
  } else {
    s = s.replace(/#L\d+(?:-L?\d+)?$/i, '').replace(/:\d+(?::\d+)?$/, '');
  }

  s = s.replace(/\\/g, '/').replace(/\/{2,}/g, '/').trim();
  if (!s || s === '.' || s === '..' || s === '/' || s.length > 260) return '';
  if (/^[@#]/.test(s) || /\s/.test(s) && !/^[A-Za-z]:\//.test(s)) return '';

  const base = s.split('/').pop() || '';
  if (!base || /^\d+(?:\.\d+)+$/.test(base)) return '';
  const hasDirSlash = s.includes('/');
  const hasKnownExt = HANDOFF_FILE_EXT_RE.test(base);
  if (!hasKnownExt) return '';
  if (!hasDirSlash && !/^(?:package\.json|tsconfig\.json|Cargo\.toml|pyproject\.toml|README\.md|AGENTS\.md|CLAUDE\.md|cli\.js)$/i.test(base)) {
    return '';
  }
  return s;
}

/**
 * 从解析后的会话轮次结构中只读提取高频/重点提及的文件路径集合。
 */
function extractSessionMentionedFiles(parsed, maxFiles = 12) {
  const limit = Math.max(1, Math.min(40, Number(maxFiles) || 12));
  const counts = new Map();
  const displayByKey = new Map();

  const recordCandidate = (raw, weight = 1) => {
    const norm = normalizeMentionedFilePathCandidate(raw);
    if (!norm) return;
    const key = process.platform === 'win32' ? norm.toLowerCase() : norm;
    if (!displayByKey.has(key)) displayByKey.set(key, norm);
    counts.set(key, (counts.get(key) || 0) + weight);
  };

  const scanFreeText = (txt, weight = 1) => {
    const src = String(txt || '');
    if (!src) return;
    for (const m of src.matchAll(/file:\/\/\/[^\s<>)"'`]+/gi)) {
      recordCandidate(m[0], weight + 1);
    }
    for (const m of src.matchAll(/`([^`\r\n]{3,240})`/g)) {
      recordCandidate(m[1], weight + 1);
    }
    for (const m of src.matchAll(/(?:[A-Za-z]:[\\/]|[A-Za-z0-9_.-]+[\\/])[A-Za-z0-9_./\\-]+\.[A-Za-z0-9]{1,8}/g)) {
      recordCandidate(m[0], weight);
    }
  };

  const turns = Array.isArray(parsed?.turns) ? parsed.turns : [];
  for (const turn of turns) {
    if (!turn || typeof turn !== 'object') continue;
    if (turn.userText) scanFreeText(turn.userText, 2);
    if (Array.isArray(turn.attachments)) {
      for (const att of turn.attachments) {
        if (att?.path) recordCandidate(att.path, 2);
      }
    }
    if (Array.isArray(turn.toolEvents)) {
      for (const ev of turn.toolEvents) {
        if (ev?.kind === 'call' && ev.args && typeof ev.args === 'object') {
          for (const k of ['Path', 'path', 'filePath', 'TargetFile', 'file', 'ScriptPath']) {
            if (typeof ev.args[k] === 'string') recordCandidate(ev.args[k], 3);
          }
          if (Array.isArray(ev.args.paths)) {
            for (const p of ev.args.paths) {
              if (typeof p === 'string') recordCandidate(p, 2);
            }
          }
        }
      }
    }
    if (Array.isArray(turn.assistantParts)) {
      for (const part of turn.assistantParts) {
        if (part?.markdown) scanFreeText(part.markdown, 1);
      }
    }
  }

  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([k]) => displayByKey.get(k));
}

/**
 * 5B. 跨窗口多会话交接简报生成器 (buildBatchHandoffBrief)
 * 只读解析 1~N 个会话的标题、工作区项目路径、首尾用户目标提问、最近一条助手核心结论摘要及重点文件路径，
 * 生成可直接粘贴到新会话续接工作的结构化 Markdown 交接提示词，全程不修改任何会话与状态文件。
 */
async function buildBatchHandoffBrief(payload = {}, options = {}) {
  const fsImpl = options.fs || fs;
  const appDataDirs = resolveBatchAppDataDirs(options);
  const sessionIds = normalizeSessionIdList(payload.sessionIds || payload.conversationIds || []);
  if (sessionIds.length === 0) {
    return { ok: false, code: 'EMPTY_SESSION_IDS', error: '请至少选择 1 个会话' };
  }

  let batchMeta = createEmptyBatchMeta();
  let userTags = createEmptyUserTagsDoc();
  const hasExplicitState = Boolean(options.stateDir || options.storageDir || options.dataDir);
  if (hasExplicitState || !isTestOrSandboxMode(options)) {
    try {
      const stateDir = resolveBatchStateDir(options);
      batchMeta = loadBatchMetaSync(stateDir, fsImpl);
      userTags = loadUserTagsSync(stateDir, fsImpl);
    } catch (err) {
      if (err && err.code === 'SANDBOX_VIOLATION') throw err;
    }
  }

  const maxPromptChars = Math.max(80, Math.min(2000, Number(payload.maxPromptChars) || 360));
  const maxSummaryChars = Math.max(100, Math.min(3000, Number(payload.maxSummaryChars) || 480));
  const maxFilesPerSession = Math.max(1, Math.min(30, Number(payload.maxFilesPerSession) || 12));
  const generatedAt = payload.generatedAt || new Date().toISOString();

  const sessions = [];
  const skippedSessions = [];
  const globalFilesSeen = new Set();
  const allMentionedFiles = [];
  const workspaceSet = new Set();

  for (const sid of sessionIds) {
    const located = locateSessionBrainDir(sid, appDataDirs, fsImpl);
    const candidates = [
      path.join(located.sessionDir, '.system_generated', 'logs', 'transcript.jsonl'),
      path.join(located.sessionDir, 'transcript.jsonl')
    ];
    const transcriptPath = candidates.find((p) => fsImpl.existsSync(p)) || '';
    if (!transcriptPath) {
      if (payload.skipMissing === true) {
        skippedSessions.push({ sessionId: sid, reason: 'TRANSCRIPT_NOT_FOUND' });
        continue;
      }
      return {
        ok: false,
        code: 'TRANSCRIPT_NOT_FOUND',
        error: `未找到会话 ${sid} 的 transcript.jsonl`,
        sessionId: sid
      };
    }

    const parsed = await parseTranscriptForExportAsync(transcriptPath, options);
    const metaRec = batchMeta.sessions[sid] || {};
    const wsRec = batchMeta.workspaceMap[sid] || {};
    const diskWs = located.exists ? readSessionDiskWorkspaceMetaSync(located.sessionDir, fsImpl) : null;
    const rawProject = wsRec.workspaceRoot
      || wsRec.projectUri
      || metaRec.projectUri
      || diskWs?.data?.workspaceRoot
      || diskWs?.existingUri
      || '';
    const binding = normalizeProjectBinding(
      rawProject,
      wsRec.projectName || metaRec.projectName || diskWs?.data?.projectName || ''
    );
    const workspacePath = (binding.workspaceRoot || binding.projectUri || '').replace(/\\/g, '/');
    if (workspacePath) workspaceSet.add(workspacePath);

    const tags = normalizeUserTagList(userTags.sessions[sid] || metaRec.tags || [], { preserveCase: true });
    const status = metaRec.status || null;

    const turns = Array.isArray(parsed.turns) ? parsed.turns : [];
    const userTurns = turns.filter((t) => t && typeof t.userText === 'string' && t.userText.trim());
    const firstUserPrompt = userTurns.length > 0
      ? summarizeTextForHandoff(userTurns[0].userText, maxPromptChars)
      : '';
    const latestUserRaw = userTurns.length > 1
      ? userTurns[userTurns.length - 1].userText
      : '';
    const latestUserPrompt = latestUserRaw
      ? summarizeTextForHandoff(latestUserRaw, maxPromptChars)
      : firstUserPrompt;

    let latestAssistantSummary = '';
    for (let idx = turns.length - 1; idx >= 0; idx -= 1) {
      const assistantParts = Array.isArray(turns[idx]?.assistantParts) ? turns[idx].assistantParts : [];
      const joined = assistantParts
        .map((p) => String(p?.markdown || '').trim())
        .filter(Boolean)
        .join('\n\n')
        .trim();
      if (joined) {
        latestAssistantSummary = summarizeTextForHandoff(joined, maxSummaryChars);
        break;
      }
    }

    const mentionedFiles = extractSessionMentionedFiles(parsed, maxFilesPerSession);
    for (const fp of mentionedFiles) {
      const dedupeKey = process.platform === 'win32' ? fp.toLowerCase() : fp;
      if (!globalFilesSeen.has(dedupeKey)) {
        globalFilesSeen.add(dedupeKey);
        allMentionedFiles.push(fp);
      }
    }

    sessions.push({
      sessionId: sid,
      title: parsed.title || sid,
      projectName: binding.projectName || '',
      workspacePath,
      projectUri: binding.projectUri || '',
      tags,
      hashtags: tags.map(formatHashtag),
      status,
      totalTurns: parsed.totalTurns,
      totalSteps: parsed.totalSteps,
      firstUserPrompt,
      latestUserPrompt,
      hasDistinctLatestPrompt: Boolean(userTurns.length > 1 && latestUserPrompt && latestUserPrompt !== firstUserPrompt),
      latestAssistantSummary,
      mentionedFiles
    });
  }

  if (sessions.length === 0) {
    return { ok: false, code: 'NO_EXPORTABLE_SESSIONS', error: '选中的会话均无有效对话记录可生成交接简报' };
  }

  const mdLines = [];
  mdLines.push('# 跨窗口会话交接简报 (Session Handoff Brief)');
  mdLines.push('');
  mdLines.push('以下为前序相关会话的核心目标、最新进展结论与重点文件索引，请在此上下文基础上直接续接后续工作：');
  mdLines.push('');
  mdLines.push(`- 关联会话数: ${sessions.length}`);
  if (workspaceSet.size > 0) {
    mdLines.push(`- 涉及工作区: ${Array.from(workspaceSet).map((w) => `\`${w}\``).join(', ')}`);
  }
  if (allMentionedFiles.length > 0) {
    mdLines.push(`- 核心涉及文件 (${allMentionedFiles.length}): ${allMentionedFiles.slice(0, 15).map((f) => `\`${f}\``).join(', ')}`);
  }
  mdLines.push('');
  mdLines.push('---');

  sessions.forEach((item, index) => {
    mdLines.push('');
    mdLines.push(`## ${index + 1}. ${item.title} (\`${item.sessionId}\`)`);
    const metaItems = [];
    if (item.workspacePath) {
      metaItems.push(`工作区: \`${item.workspacePath}\``);
    } else if (item.projectName) {
      metaItems.push(`项目: \`${item.projectName}\``);
    }
    metaItems.push(`轮次: ${item.totalTurns}`);
    if (item.status) metaItems.push(`状态: \`${item.status}\``);
    if (item.hashtags.length > 0) metaItems.push(`标签: ${item.hashtags.join(' ')}`);
    mdLines.push(`- ${metaItems.join(' · ')}`);

    if (item.firstUserPrompt) {
      mdLines.push(`- **初始目标提问**: ${item.firstUserPrompt.replace(/\n+/g, ' ')}`);
    }
    if (item.hasDistinctLatestPrompt) {
      mdLines.push(`- **最新推进提问**: ${item.latestUserPrompt.replace(/\n+/g, ' ')}`);
    }
    if (item.latestAssistantSummary) {
      mdLines.push(`- **最近核心结论**: ${item.latestAssistantSummary.replace(/\n+/g, ' ')}`);
    }
    if (item.mentionedFiles.length > 0) {
      mdLines.push(`- **重点文件路径**: ${item.mentionedFiles.map((f) => `\`${f}\``).join(', ')}`);
    }
  });

  mdLines.push('');
  mdLines.push('---');
  mdLines.push('');
  mdLines.push('## 本窗口续接任务');
  mdLines.push('');
  mdLines.push('请结合上述交接背景，继续执行以下任务：');
  mdLines.push('');

  const markdown = `${mdLines.join('\n')}\n`;
  return {
    ok: true,
    action: 'handoff_brief',
    generatedAt,
    markdown,
    byteLength: Buffer.byteLength(markdown, 'utf8'),
    sessionCount: sessions.length,
    skippedSessions,
    allMentionedFiles,
    sessions
  };
}

/**
 * 读取会话目录内已有的项目工作区元数据（若存在）。
 */
function readSessionDiskWorkspaceMetaSync(sessionDir, fsImpl = fs) {
  for (const candidateName of WORKSPACE_META_CANDIDATES) {
    const filePath = path.join(sessionDir, candidateName);
    if (!fsImpl.existsSync(filePath)) continue;
    try {
      const parsed = JSON.parse(fsImpl.readFileSync(filePath, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const uri = parsed.projectUri
          || parsed.workspaceUri
          || (Array.isArray(parsed.workspaceUris) ? parsed.workspaceUris[0] : '')
          || parsed.workspaceRoot
          || '';
        return { fileName: candidateName, filePath, data: parsed, existingUri: String(uri || '') };
      }
    } catch { }
  }
  return null;
}

/**
 * 原子更新会话目录中的工作区关联元数据文件，并在落盘后逐字节校验 SHA-256。
 */
function writeSessionWorkspaceBindingAtomicallySync(sessionDir, sessionId, targetBinding, prevProjectUri, nowIso, fsImpl = fs) {
  const existing = readSessionDiskWorkspaceMetaSync(sessionDir, fsImpl);
  const targetFileName = existing ? existing.fileName : 'workspace.json';
  const targetPath = path.join(sessionDir, targetFileName);
  const baseObj = existing ? { ...existing.data } : { schemaVersion: 1, sessionId };

  const updatedPayload = {
    ...baseObj,
    sessionId,
    projectUri: targetBinding.projectUri,
    workspaceUri: targetBinding.projectUri,
    workspaceUris: [targetBinding.projectUri],
    workspaces: [
      {
        workspaceFolderAbsoluteUri: targetBinding.projectUri,
        workspaceRoot: targetBinding.workspaceRoot,
        projectName: targetBinding.projectName
      }
    ],
    workspaceRoot: targetBinding.workspaceRoot,
    projectName: targetBinding.projectName,
    previousProjectUri: prevProjectUri || baseObj.projectUri || baseObj.workspaceUri || '',
    migratedAt: nowIso
  };

  const serialized = JSON.stringify(updatedPayload, null, 2) + '\n';
  const expectedBytes = Buffer.byteLength(serialized, 'utf8');
  const expectedSha256 = crypto.createHash('sha256').update(serialized, 'utf8').digest('hex');

  const tmpPath = path.join(
    sessionDir,
    `.${targetFileName}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`
  );

  try {
    fsImpl.writeFileSync(tmpPath, serialized, 'utf8');
    const preVerify = computeFileSha256Sync(tmpPath, fsImpl);
    if (preVerify.size !== expectedBytes || preVerify.sha256 !== expectedSha256) {
      const err = new Error(`工作区元数据临时文件写前 SHA-256 校验失败: ${tmpPath}`);
      err.code = 'WORKSPACE_META_PRE_VERIFY_FAILED';
      throw err;
    }
    renameWithRetrySync(fsImpl, tmpPath, targetPath);
  } catch (err) {
    try { if (fsImpl.existsSync(tmpPath)) fsImpl.unlinkSync(tmpPath); } catch { }
    throw err;
  }

  const postVerify = computeFileSha256Sync(targetPath, fsImpl);
  if (postVerify.size !== expectedBytes || postVerify.sha256 !== expectedSha256) {
    const err = new Error(`工作区元数据写穿后 SHA-256 校验失败: ${targetPath}`);
    err.code = 'WORKSPACE_META_POST_VERIFY_FAILED';
    throw err;
  }

  return {
    relPath: targetFileName,
    filePath: targetPath,
    size: expectedBytes,
    sha256: expectedSha256
  };
}

/**
 * 6. 跨项目会话批量迁移 (batchMigrateSessionsProject)
 * - 强制要求 confirmed === true + confirmToken 二次确认；
 * - 先完整备份所有涉及会话目录与元数据快照并核验 SHA-256；
 * - 更新会话目录工作区元数据与插件 workspaceMap，逐文件复核 SHA-256 零丢失；
 * - 中途任何异常或校验失败立即自动回滚全部已变更会话并再次核验 SHA-256 100% 恢复原状。
 */
function batchMigrateSessionsProject(payload = {}, options = {}) {
  const fsImpl = options.fs || fs;
  const stateDir = resolveBatchStateDir(options);
  const appDataDirs = resolveBatchAppDataDirs(options);
  const sessionIds = normalizeSessionIdList(payload.sessionIds || payload.conversationIds || []);
  if (sessionIds.length === 0) {
    return { ok: false, code: 'EMPTY_SESSION_IDS', error: '请至少选择 1 个待迁移会话' };
  }

  const rawTarget = payload.targetProject || payload.toProject || payload.targetWorkspace || '';
  const targetBinding = normalizeProjectBinding(rawTarget, payload.targetProjectName || '');
  if (!targetBinding.projectUri) {
    return { ok: false, code: 'INVALID_TARGET_PROJECT', error: '目标项目路径或 Workspace URI 不能为空' };
  }

  const rawSource = payload.sourceProject || payload.fromProject || payload.sourceWorkspace || '';
  const sourceBinding = rawSource ? normalizeProjectBinding(rawSource) : null;

  const confirmCheck = verifyBatchConfirmation(payload, {
    action: 'migrate_project',
    sessionIds,
    targetProject: rawTarget
  });
  if (!confirmCheck.ok) return confirmCheck;

  // 确认所有需要迁移磁盘目录的会话可访问（若要求会话必须存在于磁盘，默认存在才迁移目录，不存在若 strictExist !== false 则报错防误操作空 ID）
  const requireDiskSession = payload.allowMetadataOnly !== true;
  for (const sid of sessionIds) {
    const located = locateSessionBrainDir(sid, appDataDirs, fsImpl);
    if (requireDiskSession && !located.exists) {
      return {
        ok: false,
        code: 'SESSION_NOT_FOUND',
        error: `未找到待迁移会话的本地目录: ${sid}`,
        sessionId: sid
      };
    }
  }

  const nowIso = new Date().toISOString();
  const batchMeta = loadBatchMetaSync(stateDir, fsImpl);
  const userTags = loadUserTagsSync(stateDir, fsImpl);
  const prevMetaSnapshot = capturePrevMetadataSnapshot(sessionIds, batchMeta, userTags);
  const txId = generateTransactionId('migrate');

  // 阶段一：执行完整原子快照备份并逐文件校验 SHA-256
  const backup = createVerifiedTransactionBackupSync({
    txId,
    action: 'migrate_project',
    stateDir,
    appDataDirs,
    sessionIds,
    prevMetaSnapshot,
    includeDiskFiles: true,
    extraMeta: {
      sourceProjectUri: sourceBinding ? sourceBinding.projectUri : '',
      targetProjectUri: targetBinding.projectUri,
      targetWorkspaceRoot: targetBinding.workspaceRoot,
      targetProjectName: targetBinding.projectName
    }
  }, options);

  // 阶段二：逐会话原子写穿工作区元数据并核验每个文件字节与 SHA-256 零丢失，失败立即全量自动回滚
  let verifiedFileCount = 0;
  try {
    for (let idx = 0; idx < backup.manifest.sessions.length; idx += 1) {
      const entry = backup.manifest.sessions[idx];
      const sid = entry.sessionId;
      const prevMetaRec = batchMeta.sessions[sid] || {};
      const prevWsRec = batchMeta.workspaceMap[sid] || {};
      const diskWs = entry.existedOnDisk ? readSessionDiskWorkspaceMetaSync(entry.originalDir, fsImpl) : null;
      const prevProjectUri = prevWsRec.projectUri
        || prevMetaRec.projectUri
        || diskWs?.existingUri
        || (sourceBinding ? sourceBinding.projectUri : '');

      if (typeof options.faultHook === 'function') {
        options.faultHook({
          phase: 'before_migrate_session',
          txId,
          sessionId: sid,
          index: idx,
          sessionDir: entry.originalDir
        });
      }

      if (entry.existedOnDisk) {
        const writtenMeta = writeSessionWorkspaceBindingAtomicallySync(
          entry.originalDir,
          sid,
          targetBinding,
          prevProjectUri,
          nowIso,
          fsImpl
        );

        if (typeof options.faultHook === 'function') {
          options.faultHook({
            phase: 'after_migrate_session_write',
            txId,
            sessionId: sid,
            index: idx,
            sessionDir: entry.originalDir,
            writtenMeta
          });
        }

        // 构造预期迁移后文件清单：除更新/新增的工作区元数据文件外，其余所有原始文件（transcript.jsonl、图片、artifact.md 等）必须 SHA-256 零变动！
        const expectedAfterFiles = entry.files
          .filter((f) => f.relPath !== writtenMeta.relPath)
          .concat([{
            relPath: writtenMeta.relPath,
            size: writtenMeta.size,
            sha256: writtenMeta.sha256
          }])
          .sort((a, b) => a.relPath.localeCompare(b.relPath));

        const sessionVerify = verifyDirectoryMatchesManifestSync(
          entry.originalDir,
          { exists: true, files: expectedAfterFiles, emptyDirs: entry.emptyDirs || [] },
          fsImpl
        );
        verifiedFileCount += sessionVerify.verifiedFileCount;
      }

      const rec = ensureSessionMetaRecord(batchMeta, sid);
      rec.previousProjectUri = prevProjectUri;
      rec.projectUri = targetBinding.projectUri;
      rec.projectName = targetBinding.projectName;
      rec.migratedAt = nowIso;
      rec.updatedAt = nowIso;

      batchMeta.workspaceMap[sid] = {
        sessionId: sid,
        projectUri: targetBinding.projectUri,
        workspaceRoot: targetBinding.workspaceRoot,
        projectName: targetBinding.projectName,
        previousProjectUri: prevProjectUri,
        updatedAt: nowIso
      };
    }

    if (typeof options.faultHook === 'function') {
      options.faultHook({ phase: 'before_commit_meta', txId });
    }

    appendTransactionRecord(batchMeta, {
      txId,
      action: 'migrate_project',
      sessionIds,
      sessionCount: sessionIds.length,
      totalBytes: backup.totalBytes,
      backupDir: backup.backupDir,
      createdAt: nowIso,
      undoneAt: null,
      targetProjectUri: targetBinding.projectUri,
      targetProjectName: targetBinding.projectName,
      summary: `跨项目迁移 ${sessionIds.length} 个会话至 ${targetBinding.projectName}`
    });

    saveBatchMetaSync(stateDir, batchMeta, fsImpl);

    return {
      ok: true,
      txId,
      backupDir: backup.backupDir,
      manifestPath: backup.manifestPath,
      migratedIds: sessionIds,
      count: sessionIds.length,
      sourceProject: sourceBinding,
      targetProject: targetBinding,
      verifiedFileCount,
      totalBytes: backup.totalBytes
    };
  } catch (migrationErr) {
    // 自动回滚：从刚验证完好的备份包逐文件原子还原所有会话目录与前置元数据，并复核 SHA-256
    let rollbackVerifiedFiles = 0;
    let rollbackError = null;
    try {
      for (const entry of backup.manifest.sessions) {
        const res = restoreSingleSessionDirAtomicallySync(entry, backup.backupDir, fsImpl, options);
        rollbackVerifiedFiles += res.verifiedFileCount;
      }
      const cleanMeta = loadBatchMetaSync(stateDir, fsImpl);
      const cleanTags = loadUserTagsSync(stateDir, fsImpl);
      restoreMetadataSnapshotSync(stateDir, prevMetaSnapshot, cleanMeta, cleanTags, fsImpl);

      backup.manifest.rolledBackAt = new Date().toISOString();
      backup.manifest.rollbackReason = migrationErr.message;
      safeWriteJsonSync(backup.manifestPath, backup.manifest, { fs: fsImpl });
    } catch (rbErr) {
      rollbackError = rbErr;
    }

    return {
      ok: false,
      code: migrationErr.code || 'MIGRATION_FAILED_ROLLED_BACK',
      error: migrationErr.message || '跨项目迁移校验未通过，已自动无损回滚',
      rolledBack: rollbackError === null,
      rollbackVerifiedFiles,
      ...(rollbackError ? { rollbackError: rollbackError.message } : {}),
      txId,
      backupDir: backup.backupDir
    };
  }
}

/**
 * 7. 批量安全删除（移入可撤销备份保险箱） (batchDeleteSessionsWithBackup)
 * - 强制校验 confirmed === true + confirmToken；
 * - 先完整备份整个会话目录树并逐文件校验 manifest.json 中全部 SHA-256 无误后，才移除原目录！
 */
function batchDeleteSessionsWithBackup(payload = {}, options = {}) {
  const fsImpl = options.fs || fs;
  const stateDir = resolveBatchStateDir(options);
  const appDataDirs = resolveBatchAppDataDirs(options);
  const sessionIds = normalizeSessionIdList(payload.sessionIds || payload.conversationIds || []);
  if (sessionIds.length === 0) {
    return { ok: false, code: 'EMPTY_SESSION_IDS', error: '请至少选择 1 个待删除会话' };
  }

  const confirmCheck = verifyBatchConfirmation(payload, {
    action: 'delete',
    sessionIds
  });
  if (!confirmCheck.ok) return confirmCheck;

  for (const sid of sessionIds) {
    const located = locateSessionBrainDir(sid, appDataDirs, fsImpl);
    if (!located.exists && payload.allowMissing !== true) {
      return {
        ok: false,
        code: 'SESSION_NOT_FOUND',
        error: `待删除会话目录不存在: ${sid}`,
        sessionId: sid
      };
    }
  }

  const nowIso = new Date().toISOString();
  const batchMeta = loadBatchMetaSync(stateDir, fsImpl);
  const userTags = loadUserTagsSync(stateDir, fsImpl);
  const prevMetaSnapshot = capturePrevMetadataSnapshot(sessionIds, batchMeta, userTags);
  const txId = generateTransactionId('delete');

  // 1. 完整原子快照备份至 session_batch_backups/<txId>/ 并核验 SHA-256
  const backup = createVerifiedTransactionBackupSync({
    txId,
    action: 'delete',
    stateDir,
    appDataDirs,
    sessionIds,
    prevMetaSnapshot,
    includeDiskFiles: true
  }, options);

  // 2. 独立二次巡检落盘后的备份事务包 manifest.json 与全部备份文件 SHA-256 100% 通过后，才允许移除源目录
  const integrity = verifyBackupIntegrity(txId, options);
  if (!integrity.ok) {
    return {
      ok: false,
      code: 'BACKUP_VERIFY_FAILED_ABORT_DELETE',
      error: `备份校验未通过，已中止删除以保护源数据: ${integrity.error}`,
      txId
    };
  }

  // 3. 安全移除原会话目录并同步移除活动元数据映射
  const deletedIds = [];
  for (const entry of backup.manifest.sessions) {
    if (entry.existedOnDisk && fsImpl.existsSync(entry.originalDir)) {
      assertSafeBatchDirectory(path.dirname(entry.originalDir), 'deleteBrainParent', options);
      fsImpl.rmSync(entry.originalDir, { recursive: true, force: false });
    }
    delete batchMeta.sessions[entry.sessionId];
    delete batchMeta.workspaceMap[entry.sessionId];
    delete userTags.sessions[entry.sessionId];
    deletedIds.push(entry.sessionId);
  }

  appendTransactionRecord(batchMeta, {
    txId,
    action: 'delete',
    sessionIds: deletedIds,
    sessionCount: deletedIds.length,
    totalBytes: backup.totalBytes,
    totalFiles: backup.totalFiles,
    backupDir: backup.backupDir,
    createdAt: nowIso,
    undoneAt: null,
    summary: `安全备份并移除 ${deletedIds.length} 个会话`
  });

  saveUserTagsSync(stateDir, userTags, fsImpl);
  saveBatchMetaSync(stateDir, batchMeta, fsImpl);

  return {
    ok: true,
    txId,
    backupDir: backup.backupDir,
    manifestPath: backup.manifestPath,
    deletedIds,
    count: deletedIds.length,
    totalFiles: backup.totalFiles,
    totalBytes: backup.totalBytes
  };
}

/**
 * 8. 一键事务撤销 (undoBatchTransaction)
 * 支持指定 txId 或省略 txId 自动撤销最近一次未撤销的批量事务（删除、跨项目迁移、归档、置顶、标签、状态），
 * 逐文件还原并在最终路径再次校验 SHA-256 100% 字节级一致。
 */
function undoBatchTransaction(txId = '', options = {}) {
  const fsImpl = options.fs || fs;
  const stateDir = resolveBatchStateDir(options);
  const batchMeta = loadBatchMetaSync(stateDir, fsImpl);
  const userTags = loadUserTagsSync(stateDir, fsImpl);

  let targetTxId = String(txId || '').trim();
  if (!targetTxId) {
    for (let i = batchMeta.transactions.length - 1; i >= 0; i -= 1) {
      const cand = batchMeta.transactions[i];
      if (cand && cand.txId && !cand.undoneAt) {
        targetTxId = cand.txId;
        break;
      }
    }
  }
  if (!targetTxId) {
    return { ok: false, code: 'NO_UNDOABLE_TRANSACTION', error: '当前没有可撤销的批量操作事务' };
  }

  // 1. 核验备份包自身完整性
  const integrity = verifyBackupIntegrity(targetTxId, options);
  if (!integrity.ok) {
    return integrity;
  }
  const { manifest, backupDir, manifestPath } = integrity;
  if (manifest.undoneAt && options.allowRepeatUndo !== true) {
    return {
      ok: false,
      code: 'TX_ALREADY_UNDONE',
      error: `事务 ${targetTxId} 已于 ${manifest.undoneAt} 撤销恢复`,
      txId: targetTxId
    };
  }

  // 2. 若包含磁盘会话目录备份，逐会话双向暂存原子还原并在最终目录复核全部文件 SHA-256
  let verifiedFileCount = 0;
  let totalBytes = 0;
  if (manifest.includeDiskFiles && Array.isArray(manifest.sessions)) {
    for (const entry of manifest.sessions) {
      const res = restoreSingleSessionDirAtomicallySync(entry, backupDir, fsImpl, options);
      verifiedFileCount += res.verifiedFileCount;
      totalBytes += res.totalBytes;
    }
  }

  // 3. 还原元数据快照（session_batch_meta_v1.json 与 session_user_tags_v1.json）
  const undoneIso = new Date().toISOString();
  for (const txRec of batchMeta.transactions) {
    if (txRec && txRec.txId === targetTxId) {
      txRec.undoneAt = undoneIso;
    }
  }
  restoreMetadataSnapshotSync(stateDir, manifest.prevMetaSnapshot, batchMeta, userTags, fsImpl);

  manifest.undoneAt = undoneIso;
  safeWriteJsonSync(manifestPath, manifest, { fs: fsImpl });

  return {
    ok: true,
    txId: targetTxId,
    action: manifest.action,
    undoneAt: undoneIso,
    restoredIds: [...(manifest.sessionIds || [])],
    count: Array.isArray(manifest.sessionIds) ? manifest.sessionIds.length : 0,
    verifiedFileCount,
    totalBytes
  };
}

/**
 * 查询当前所有会话的批量元数据快照与历史备份事务列表。
 */
function getSessionBatchState(options = {}) {
  const fsImpl = options.fs || fs;
  const stateDir = resolveBatchStateDir(options);
  const batchMeta = loadBatchMetaSync(stateDir, fsImpl);
  const userTags = loadUserTagsSync(stateDir, fsImpl);
  return {
    ok: true,
    stateDir,
    sessions: batchMeta.sessions,
    workspaceMap: batchMeta.workspaceMap,
    userTags: userTags.sessions,
    tagIndex: userTags.tagIndex,
    transactions: batchMeta.transactions.slice().reverse()
  };
}

function listBatchTransactions(options = {}) {
  const state = getSessionBatchState(options);
  return {
    ok: true,
    transactions: state.transactions
  };
}

/**
 * Windows 瞬态句柄占用（Defender / Search Indexer 导致的 EPERM / EBUSY / EACCES）安全原子重命名重试。
 */
const RETRY_WAIT_BUFFER = typeof SharedArrayBuffer === 'function'
  ? new Int32Array(new SharedArrayBuffer(4))
  : null;

function renameWithRetrySync(fsImpl, srcPath, destPath, maxAttempts = 4) {
  let lastErr = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      fsImpl.renameSync(srcPath, destPath);
      return;
    } catch (err) {
      lastErr = err;
      const code = String(err?.code || '');
      const retryable = code === 'EPERM' || code === 'EBUSY' || code === 'EACCES';
      if (!retryable || attempt >= maxAttempts) {
        throw err;
      }
      if (RETRY_WAIT_BUFFER && typeof Atomics?.wait === 'function') {
        try { Atomics.wait(RETRY_WAIT_BUFFER, 0, 0, attempt * 12); } catch { }
      }
    }
  }
  if (lastErr) throw lastErr;
}

/**
 * 按 stateDir 作用域隔离的异步串行互斥队列，防止并发批量写请求产生元数据覆盖竞态（Lost Update）。
 */
const STATE_DIR_MUTEX_QUEUES = new Map();

async function withBatchStateLock(lockKey, taskFn) {
  const key = normalizePathForCompare(lockKey || '__default__') || '__default__';
  const prev = STATE_DIR_MUTEX_QUEUES.get(key) || Promise.resolve();
  let releaseNext;
  const currentGate = new Promise((resolve) => {
    releaseNext = resolve;
  });
  const chained = prev.then(() => currentGate, () => currentGate);
  STATE_DIR_MUTEX_QUEUES.set(key, chained);

  await prev.catch(() => { });
  try {
    return await taskFn();
  } finally {
    releaseNext();
    if (STATE_DIR_MUTEX_QUEUES.get(key) === chained) {
      STATE_DIR_MUTEX_QUEUES.delete(key);
    }
  }
}

/**
 * 归一化路由动作名称（统一转小写并把连字符转为下划线）。
 */
function normalizeBatchRouteAction(rawAction) {
  return String(rawAction || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

/**
 * 顶层路由分发函数：对接 live-host.js 的 /session-batch-action 端点。
 * 同时支持 (request, options) 与 (routeUrl, request, options) 两种调用签名。
 */
async function dispatchSessionBatchAction(arg1 = {}, arg2 = {}, arg3 = undefined) {
  let rawPayload = arg1;
  let rawOptions = arg2;
  if (typeof arg1 === 'string') {
    rawPayload = (arg2 && typeof arg2 === 'object') ? arg2 : {};
    rawOptions = (arg3 && typeof arg3 === 'object') ? arg3 : {};
  }
  const payload = (rawPayload && typeof rawPayload === 'object' && !Array.isArray(rawPayload))
    ? rawPayload
    : {};
  const options = (rawOptions && typeof rawOptions === 'object' && !Array.isArray(rawOptions))
    ? { ...rawOptions }
    : {};

  // 测试/沙盒模式下若调用方通过 payload 携带隔离沙盒路径而 options 未指定，允许合并并继续走 assertSafeBatchDirectory 强校验
  if (isTestOrSandboxMode(options)) {
    if (!options.stateDir && typeof payload.stateDir === 'string') options.stateDir = payload.stateDir;
    if (!options.appDataDir && typeof payload.appDataDir === 'string') options.appDataDir = payload.appDataDir;
    if (!options.appDataDirs && Array.isArray(payload.appDataDirs)) options.appDataDirs = payload.appDataDirs;
  }

  const action = normalizeBatchRouteAction(payload.action || 'state');
  const readonlyActions = new Set([
    'state',
    'get_state',
    'overview',
    'transactions',
    'list_transactions',
    'history',
    'backups',
    'preview',
    'preview_impact',
    'impact',
    'issue_token',
    'confirm_token',
    'verify_backup',
    'check_backup',
    'handoff_brief',
    'build_handoff_brief',
    'batch_handoff_brief',
    'handoff'
  ]);

  const execute = async () => {
    switch (action) {
      case 'state':
      case 'get_state':
      case 'overview':
        return getSessionBatchState(options);

      case 'transactions':
      case 'list_transactions':
      case 'history':
      case 'backups':
        return listBatchTransactions(options);

      case 'preview':
      case 'preview_impact':
      case 'impact':
        return previewBatchImpact(
          { ...payload, action: payload.targetAction || payload.confirmAction || payload.previewAction || 'delete' },
          options
        );

      case 'issue_token':
      case 'confirm_token': {
        const confirmToken = issueBatchConfirmToken({
          action: payload.targetAction || payload.confirmAction || 'delete',
          sessionIds: payload.sessionIds || payload.conversationIds || [],
          targetProject: payload.targetProject || payload.toProject || ''
        });
        return { ok: true, confirmToken };
      }

      case 'verify_backup':
      case 'check_backup':
        return verifyBackupIntegrity(payload.txId, options);

      case 'handoff_brief':
      case 'build_handoff_brief':
      case 'batch_handoff_brief':
      case 'handoff':
        return await buildBatchHandoffBrief(payload, options);

      case 'pin':
      case 'set_pinned':
      case 'batch_pin':
        return batchSetPinned({ ...payload, pinned: payload.pinned !== false }, options);

      case 'unpin':
      case 'batch_unpin':
        return batchSetPinned({ ...payload, pinned: false }, options);

      case 'archive':
      case 'set_archived':
      case 'batch_archive':
        return batchSetArchived({ ...payload, archived: payload.archived !== false }, options);

      case 'unarchive':
      case 'batch_unarchive':
        return batchSetArchived({ ...payload, archived: false }, options);

      case 'archive_cleanup':
      case 'batch_archive_cleanup':
        return batchSetArchived({ ...payload, archived: true, cleanup: true }, options);

      case 'tags':
      case 'update_tags':
      case 'set_tags':
      case 'batch_tags':
        return batchUpdateTags(payload, options);

      case 'status':
      case 'set_status':
      case 'batch_status':
        return batchSetStatus(payload, options);

      case 'export':
      case 'export_sessions':
      case 'batch_export':
        return await batchExportSessions(
          {
            ...payload,
            // 若前端未指定本地输出目录则自动启用内存汇总内容返回供浏览器下载
            returnContent: payload.returnContent !== undefined
              ? Boolean(payload.returnContent)
              : (!payload.outputDir && !payload.outputPath)
          },
          options
        );

      case 'migrate':
      case 'migrate_project':
      case 'batch_migrate':
        return batchMigrateSessionsProject(payload, options);

      case 'delete':
      case 'delete_sessions':
      case 'batch_delete':
        return batchDeleteSessionsWithBackup(payload, options);

      case 'undo':
      case 'undo_transaction':
      case 'restore':
        return undoBatchTransaction(payload.txId || '', options);

      default:
        return {
          ok: false,
          code: 'UNSUPPORTED_BATCH_ACTION',
          error: `不支持的会话批量操作类型: ${payload.action || ''}`
        };
    }
  };

  try {
    if (readonlyActions.has(action)) {
      return await execute();
    }
    const resolvedLockDir = resolveBatchStateDir(options);
    return await withBatchStateLock(resolvedLockDir, execute);
  } catch (err) {
    return {
      ok: false,
      code: err?.code || 'BATCH_ACTION_FAILED',
      error: err?.message || String(err)
    };
  }
}

// 提供同名语义别名，确保 live-host.js 无论导入 dispatchSessionBatchAction 还是 handleSessionBatchAction 均可直接对接
const handleSessionBatchAction = dispatchSessionBatchAction;

module.exports = {
  BATCH_META_FILENAME,
  USER_TAGS_FILENAME,
  BACKUPS_DIRNAME,
  MANIFEST_FILENAME,
  VALID_SESSION_STATUSES,
  isTestOrSandboxMode,
  assertSafeBatchDirectory,
  resolveBatchStateDir,
  resolveBatchAppDataDirs,
  normalizeSessionIdList,
  normalizeUserTag,
  normalizeUserTagList,
  formatHashtag,
  normalizeProjectBinding,
  computeFileSha256Sync,
  scanDirectoryManifestSync,
  verifyDirectoryMatchesManifestSync,
  issueBatchConfirmToken,
  verifyBatchConfirmation,
  previewBatchImpact,
  verifyBackupIntegrity,
  batchSetPinned,
  batchSetArchived,
  batchUpdateTags,
  batchSetStatus,
  batchExportSessions,
  buildBatchHandoffBrief,
  extractSessionMentionedFiles,
  batchMigrateSessionsProject,
  batchDeleteSessionsWithBackup,
  undoBatchTransaction,
  getSessionBatchState,
  listBatchTransactions,
  formatHumanBytes,
  renameWithRetrySync,
  withBatchStateLock,
  dispatchSessionBatchAction,
  handleSessionBatchAction
};
