'use strict';

/**
 * 插件内社区 Issue / PR 直提后端服务模块 (lib/meter-community-submit.js)
 *
 * 核心职责：
 * 1. 静默探测本机 GitHub CLI (`gh`) 可执行文件与登录状态（60s 内存缓存，所有子进程显式启用 windowsHide: true）；
 * 2. 支持双通道直发官方仓库 GitHub Issue 与 Pull Request：
 *    - 优先使用用户显式传入的 githubToken 或本地设置保存的可选 communityGithubPat，走 GitHub REST API（自动兼容 meter-proxy）；
 *    - 其次使用本机已登录 gh CLI，通过 execFile 参数数组与临时正文文件直发，杜绝命令注入，发送完毕立即清理临时文件；
 *    - 当两者均不可用或调用失败时，返回结构化 fallbackWeb: true 供前端携带已填标题与正文跳转网页预填页；
 * 3. 严格校验标题、正文、Fork 分支格式，自动补齐脱敏环境签名、Issue 类型前缀与 PR 验收任务清单 (- [x])。
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const http = require('node:http');
const https = require('node:https');
const childProcess = require('node:child_process');
const { execFile, spawn } = childProcess;

const COMMUNITY_REPO_OWNER = 'elviscjn-cjn';
const COMMUNITY_REPO_NAME = 'antigravity-context-viewer';
const COMMUNITY_REPO_FULL = `${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}`;
const COMMUNITY_REPO_URL = `https://github.com/${COMMUNITY_REPO_FULL}`;
const COMMUNITY_REPO_KNOWN_OWNERS = new Set([COMMUNITY_REPO_OWNER.toLowerCase(), 'elvisc06']);
const GITHUB_MAX_REDIRECTS = 4;
const GITHUB_REDIRECT_STATUS_CODES = new Set([301, 302, 303, 307, 308]);
const GITHUB_ALLOWED_REDIRECT_HOSTS = new Set(['api.github.com', 'github.com']);
const COMMUNITY_LOUNGE_ISSUE_NUMBER = 161;
const COMMUNITY_LOUNGE_ISSUE_URL = `${COMMUNITY_REPO_URL}/issues/${COMMUNITY_LOUNGE_ISSUE_NUMBER}`;
const COMMUNITY_LOUNGE_FEED_CACHE_TTL_MS = 15 * 1000;
const COMMUNITY_LOUNGE_INDEX_CACHE_TTL_MS = 20 * 1000;
const COMMUNITY_RECENT_CREATED_TTL_MS = 180 * 1000;
const COMMUNITY_SINCE_LOOKBACK_MS = 60 * 1000;
const COMMUNITY_LOUNGE_COMMENT_MAX_LEN = 800;
const COMMUNITY_HUB_THREADS_CACHE_FILENAME = 'community_hub_threads_cache_v1.json';
const COMMUNITY_HUB_CACHE_SCHEMA_VERSION = 1;
const COMMUNITY_INDEX_PER_PAGE = 100;
const COMMUNITY_INDEX_MAX_PAGES = 20;
const COMMUNITY_INDEX_PAGE_CONCURRENCY = 4;
const COMMUNITY_PULLS_PER_PAGE = 100;
const COMMUNITY_PULLS_MAX_PAGES = 15;
const COMMUNITY_INCREMENTAL_PULLS_PER_PAGE = 50;
const COMMUNITY_INCREMENTAL_ISSUES_MAX_PAGES = 5;
const COMMUNITY_RECENT_COMMENTS_PER_PAGE = 35;
const COMMUNITY_THREAD_PER_PAGE = 100;
const COMMUNITY_THREAD_MAX_PAGES = 15;
const COMMUNITY_THREAD_PAGE_CONCURRENCY = 4;
const COMMUNITY_DEFAULT_API_BASE = 'https://api.github.com';
const COMMUNITY_DEFAULT_OAUTH_BASE = 'https://github.com';
const GITHUB_DEVICE_VERIFICATION_URL = 'https://github.com/login/device';
// GitHub 官方开源 CLI 公开 Device Flow Client ID（无密钥纯设备流，可通过 ACV_GITHUB_OAUTH_CLIENT_ID 覆盖）
const COMMUNITY_DEFAULT_OAUTH_CLIENT_ID = '178c6fc778ccc68e1d6a';
const COMMUNITY_OAUTH_FILENAME = 'community_github_oauth_v1.json';
const COMMUNITY_OAUTH_SCOPE = 'public_repo';
const COMMUNITY_USER_AGENT = 'Antigravity-Context-Viewer';

const GH_STATUS_CACHE_TTL_MS = 60 * 1000;
const GH_STATUS_TIMEOUT_MS = 4000;
const GH_SUBMIT_TIMEOUT_MS = 15000;
const GH_WEB_AUTH_CODE_WAIT_MS = 6000;
const API_SUBMIT_TIMEOUT_MS = 15000;
const MAX_API_RESPONSE_BYTES = 6 * 1024 * 1024;
const DEFAULT_DEVICE_EXPIRES_SEC = 900;
const DEFAULT_DEVICE_INTERVAL_SEC = 5;

const TITLE_MIN_LEN = 3;
const TITLE_MINIMAL_MIN_LEN = 2;
const TITLE_MAX_LEN = 200;
const BODY_MIN_LEN = 3;
const BODY_MAX_LEN = 15000;
const ALLOWED_GITHUB_REACTIONS = Object.freeze(['+1', '-1', 'laugh', 'confused', 'heart', 'hooray', 'rocket', 'eyes']);
const ALLOWED_GITHUB_REACTION_SET = new Set(ALLOWED_GITHUB_REACTIONS);

const GITHUB_LOGIN_RE = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;
const DEVICE_USER_CODE_RE = /\b([A-Z0-9]{4}-[A-Z0-9]{4})\b/;
const SAFE_PR_HEAD_RE = /^[A-Za-z0-9_.-]+:[A-Za-z0-9_./-]+$/;
const SAFE_PR_BASE_RE = /^[A-Za-z0-9_.-][A-Za-z0-9_./-]*$/;
const SENSITIVE_LEAK_RE = /(?:[A-Za-z]:\\|\/(?:Users|home|var|etc|mnt|Volumes)\/|[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+|gh[pousr]_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{12,}|Bearer\s+[A-Za-z0-9._-]{8,}|sk-[A-Za-z0-9]{8,}|eyJ[A-Za-z0-9_-]{8,})/i;
const CHECKLIST_ITEM_RE = /^\s*-\s*\[[ xX]\]\s+\S/m;

const activeBrowserAuthSessions = new Map();

const ISSUE_CATEGORY_PREFIX = Object.freeze({
  feedback: '[Feedback]',
  bug: '[Bug]',
  feature: '[Feature]',
  discussion: '[Discussion]'
});

const PR_DEFAULT_CHECKLIST_LINES = Object.freeze([
  'Read `AGENTS.md` and `CONTRIBUTING.md`, confirming changes match repository conventions',
  'Added or updated automated tests in `tests/*.test.js` and verified locally',
  'Verified i18n, theme contrast, build output, and clean checks where applicable'
]);

let ghCapabilityCache = {
  checkedAt: 0,
  key: '',
  ghAvailable: false,
  ghAuthenticated: false,
  ghLogin: '',
  ghPath: ''
};

let ghAuthTokenCache = {
  checkedAt: 0,
  key: '',
  token: ''
};

const loungeFeedCache = new Map();
const hubFullSnapshotCache = new Map();
const recentCreatedThreadsCache = new Map();
// 缓存各 apiBase 探测到的 canonical repository API 前缀（例如 /repositories/1079825753），避免每次请求多跳一次 301
const canonicalRepoApiPrefixCache = new Map();

/**
 * 清空探测到的 canonical repository API 前缀缓存（供测试或显式重置使用）。
 */
function clearCanonicalRepoApiCache() {
  canonicalRepoApiPrefixCache.clear();
}

/**
 * 清空社区讨论读缓存；默认连同内存全量快照、canonical 缓存与新建帖保活池一并重置，
 * 传入 { preserveFullSnapshot: true } 时保留全量基线以走 since 增量。
 */
function clearCommunityLoungeFeedCache(options = {}) {
  loungeFeedCache.clear();
  if (!options || options.preserveFullSnapshot !== true) {
    hubFullSnapshotCache.clear();
    recentCreatedThreadsCache.clear();
    if (!options || options.preserveCanonical !== true) {
      canonicalRepoApiPrefixCache.clear();
    }
  }
}

/**
 * 将刚创建的归一化 Issue / PR 话题直接写穿内存全量快照、磁盘持久化快照与短时保活池，随后清理短期读缓存，
 * 防止 GitHub 列表接口读写分离索引延迟导致紧随其后的 index 同步漏单或新帖闪现消失。
 */
function upsertCreatedThreadIntoSnapshots(threadRecord, options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const norm = threadRecord && typeof threadRecord === 'object' && parsePositiveIssueNumber(threadRecord.number)
    ? threadRecord
    : null;
  if (!norm) {
    invalidateLoungeCachesAfterWrite();
    return null;
  }

  const nowMs = Number.isFinite(Number(opts.nowMs)) ? Number(opts.nowMs) : Date.now();
  const apiBase = normalizeApiBaseUrl(opts.apiBaseUrl);
  const useDiskCache = shouldUseHubDiskCache(opts, apiBase);
  const diskCachePath = useDiskCache ? resolveHubThreadsCachePath(opts) : '';
  const snapshotKey = String(opts.snapshotKey || `${apiBase}|${diskCachePath || 'mem'}`);
  const prMeta = norm.kind === 'pr' ? {
    isPr: true,
    draft: Boolean(norm.draft),
    merged: Boolean(norm.merged),
    mergedAt: norm.mergedAt || null,
    headLabel: String(norm.headLabel || ''),
    baseRef: String(norm.baseRef || 'main')
  } : null;

  // 1) 写入短时保活池（即使冷启动尚无全量快照或强制 fullReload 时也能兜住远端索引延迟）
  let bucket = recentCreatedThreadsCache.get(apiBase);
  if (!bucket) {
    bucket = new Map();
    recentCreatedThreadsCache.set(apiBase, bucket);
  }
  for (const [k, entry] of bucket.entries()) {
    if (!entry || entry.expiresAt <= nowMs) bucket.delete(k);
  }
  bucket.set(norm.number, {
    thread: norm,
    prMeta,
    expiresAt: nowMs + COMMUNITY_RECENT_CREATED_TTL_MS
  });

  // 2) 写穿内存中所有匹配该 apiBase 或 snapshotKey 的全量快照
  let diskPersisted = false;
  for (const [key, snap] of hubFullSnapshotCache.entries()) {
    if (!snap || !(snap.threadsMap instanceof Map)) continue;
    const matchesKey = key === snapshotKey || key.startsWith(`${apiBase}|`);
    if (!matchesKey) continue;
    snap.threadsMap.set(norm.number, norm);
    if (prMeta) {
      if (!(snap.prMetaMap instanceof Map)) snap.prMetaMap = new Map();
      snap.prMetaMap.set(norm.number, prMeta);
    }
    snap.lastSyncedAt = nowMs;
    if (!snap.lastFullSyncIso) {
      snap.lastFullSyncIso = computeSafeSinceIso(snap.threadsMap, nowMs);
    }
    if (useDiskCache && diskCachePath && key === snapshotKey) {
      writeHubThreadsDiskSnapshot(diskCachePath, snap);
      diskPersisted = true;
    }
  }

  // 3) 若启用了磁盘持久化且本次未覆盖写回，尝试读取现有磁盘全量快照并同步写穿落盘
  if (useDiskCache && diskCachePath && !diskPersisted) {
    const diskSnap = readHubThreadsDiskSnapshot(diskCachePath);
    if (diskSnap && diskSnap.threadsMap instanceof Map) {
      diskSnap.threadsMap.set(norm.number, norm);
      if (prMeta) {
        if (!(diskSnap.prMetaMap instanceof Map)) diskSnap.prMetaMap = new Map();
        diskSnap.prMetaMap.set(norm.number, prMeta);
      }
      diskSnap.lastSyncedAt = nowMs;
      hubFullSnapshotCache.set(snapshotKey, diskSnap);
      writeHubThreadsDiskSnapshot(diskCachePath, diskSnap);
    }
  }

  // 4) 清理短期读缓存，确保下次 index / thread 拉取立即可见
  invalidateLoungeCachesAfterWrite(norm.number);
  return norm;
}

/**
 * 写操作（发评论、新建 Issue/PR、发送 Reaction）成功后仅清空短期读缓存，保留全量基线使下次同步秒级走 since 增量更新。
 */
function invalidateLoungeCachesAfterWrite(targetNumber = null) {
  if (!targetNumber) {
    loungeFeedCache.clear();
    return;
  }
  const numStr = String(targetNumber);
  for (const key of Array.from(loungeFeedCache.keys())) {
    if (key.startsWith('index|') || key.includes(`|${numStr}|`) || key.startsWith('thread|')) {
      loungeFeedCache.delete(key);
    }
  }
}

/**
 * 清空本机 gh 就绪探测的内存缓存（供测试或主动刷新使用）。
 */
function clearCommunitySubmitCapabilityCache() {
  ghCapabilityCache = {
    checkedAt: 0,
    key: '',
    ghAvailable: false,
    ghAuthenticated: false,
    ghLogin: '',
    ghPath: ''
  };
  ghAuthTokenCache = {
    checkedAt: 0,
    key: '',
    token: ''
  };
}

/**
 * 校验并规范化可选 GitHub PAT（拒绝换行与空白）。
 * @param {unknown} raw
 * @returns {string}
 */
function sanitizeGithubToken(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length < 10 || trimmed.length > 300) return '';
  if (/[\s\r\n\0]/.test(trimmed)) return '';
  return trimmed;
}

/**
 * 对错误消息进行脱敏，避免泄露本机路径或 Token。
 * @param {unknown} text
 * @param {string} [tokenToMask]
 * @returns {string}
 */
function redactErrorMessage(text, tokenToMask = '') {
  let msg = String(text || '').replace(/[\r\n]+/g, ' ').trim();
  if (!msg) return '';
  if (tokenToMask) {
    msg = msg.split(tokenToMask).join('[REDACTED]');
  }
  msg = msg
    .replace(/(?:gh[pousr]_[A-Za-z0-9_]+|github_pat_[A-Za-z0-9_]+)/gi, '[REDACTED_TOKEN]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]');
  return msg.slice(0, 320);
}

/**
 * 归一化平台名称为公开通用标签，不泄露主机名或本机路径。
 */
function normalizePlatformName(rawPlatform) {
  let raw = typeof rawPlatform === 'string' ? rawPlatform.trim() : '';
  if (!raw && typeof process !== 'undefined' && process && typeof process.platform === 'string') {
    raw = process.platform;
  }
  const low = raw.toLowerCase();
  if (!low) return 'Unknown';
  if (low.includes('win')) return 'Windows';
  if (low.includes('mac') || low.includes('darwin') || low.includes('os x')) return 'macOS';
  if (low.includes('linux') || low.includes('x11') || low.includes('ubuntu') || low.includes('debian') || low.includes('fedora')) return 'Linux';
  if (low.includes('web') || low.includes('browser')) return 'Web';
  return 'Unknown';
}

function sanitizeVersion(rawVersion) {
  const raw = String(rawVersion || '').trim().replace(/^v/i, '');
  if (!raw || SENSITIVE_LEAK_RE.test(raw)) return 'unknown';
  const cleaned = raw.replace(/[^0-9A-Za-z._-]/g, '').slice(0, 32);
  if (!cleaned || !/^\d/.test(cleaned)) return 'unknown';
  return cleaned;
}

function sanitizeRuntimeMode(rawMode) {
  const raw = String(rawMode || '').trim();
  if (!raw || SENSITIVE_LEAK_RE.test(raw)) return 'desktop';
  const tokens = raw
    .split(/[|,/]+/)
    .map((seg) => seg.trim().toLowerCase().replace(/[^a-z0-9._ -]/g, '').replace(/\s+/g, '-'))
    .filter((seg) => seg && seg.length <= 24 && !/(?:token|secret|password|passwd|email|user|home|path|key|cookie|auth)/i.test(seg));
  if (!tokens.length) return 'desktop';
  return tokens.slice(0, 2).join('/');
}

/**
 * 提取并脱敏运行环境元信息（仅保留公开的 version / runtimeMode / platform）。
 * @param {object} [meta]
 * @returns {{ version: string, runtimeMode: string, platform: string }}
 */
function sanitizeRuntimeMeta(meta = {}) {
  const src = (meta && typeof meta === 'object') ? meta : {};
  return {
    version: sanitizeVersion(src.version),
    runtimeMode: sanitizeRuntimeMode(src.runtimeMode),
    platform: normalizePlatformName(src.platform)
  };
}

/**
 * 生成公开脱敏的环境签名行，并在正文中尚未包含时附加到末尾。
 */
function buildSanitizedEnvSignature(meta = {}) {
  const clean = sanitizeRuntimeMeta(meta);
  return `<!-- Environment: Antigravity Context Viewer v${clean.version} | Mode: ${clean.runtimeMode} | Platform: ${clean.platform} -->\n\n_Environment: v${clean.version} | ${clean.runtimeMode} | ${clean.platform}_`;
}

function appendEnvSignatureIfMissing(body, meta = {}) {
  const cleanBody = String(body || '').trim();
  const cleanMeta = sanitizeRuntimeMeta(meta);
  const compactTag = `v${cleanMeta.version} | ${cleanMeta.runtimeMode} | ${cleanMeta.platform}`;
  if (cleanBody.includes(compactTag) || /<!--\s*Environment:\s*Antigravity Context Viewer/i.test(cleanBody)) {
    return cleanBody;
  }
  const sig = buildSanitizedEnvSignature(cleanMeta);
  return `${cleanBody}\n\n---\n${sig}`;
}

/**
 * 格式化 Issue 最终标题（校验长度并在缺少 [...] 前缀时按分类补齐前缀；minimalTitleOnly 支持 2 字符起）。
 */
function formatIssueTitle(rawTitle, category = 'feedback', options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const minLen = Number.isInteger(opts.minLen) && opts.minLen >= 1 ? opts.minLen : TITLE_MIN_LEN;
  const normalized = String(rawTitle || '').replace(/[\r\n\0]+/g, ' ').trim();
  if (normalized.length < minLen || normalized.length > TITLE_MAX_LEN) {
    return { ok: false, reason: 'invalid_title', title: '' };
  }
  const rawCat = String(category || '').trim().toLowerCase();
  const catKey = Object.prototype.hasOwnProperty.call(ISSUE_CATEGORY_PREFIX, rawCat)
    ? rawCat
    : 'feedback';
  const prefix = ISSUE_CATEGORY_PREFIX[catKey];
  if (/^\[[^\]\r\n]{1,24}\]\s*/.test(normalized)) {
    return { ok: true, category: catKey, title: normalized.slice(0, TITLE_MAX_LEN) };
  }
  const combined = `${prefix} ${normalized}`;
  return { ok: true, category: catKey, title: combined.slice(0, TITLE_MAX_LEN) };
}

/**
 * 校验 PR head 分支规格（格式 owner:branch，禁止以 - 开头及 .. 穿越）。
 */
function validatePrHeadSpec(rawHead) {
  const trimmed = String(rawHead || '').trim();
  if (!trimmed || trimmed.length > 160) {
    return { ok: false, reason: 'invalid_head', head: '' };
  }
  if (trimmed.startsWith('-') || trimmed.includes('..') || /[\s\r\n\0`$|;&<>'"\\]/.test(trimmed)) {
    return { ok: false, reason: 'invalid_head', head: '' };
  }
  if (!SAFE_PR_HEAD_RE.test(trimmed)) {
    return { ok: false, reason: 'invalid_head', head: '' };
  }
  const colonIdx = trimmed.indexOf(':');
  const owner = trimmed.slice(0, colonIdx);
  const branch = trimmed.slice(colonIdx + 1);
  if (
    !owner || !branch
    || owner.startsWith('-') || owner.endsWith('-')
    || branch.startsWith('-') || branch.startsWith('/') || branch.endsWith('/')
    || branch.includes('//')
  ) {
    return { ok: false, reason: 'invalid_head', head: '' };
  }
  return { ok: true, head: trimmed, owner, branch };
}

/**
 * 校验 PR 目标基准分支名称（默认 main，禁止以 - 开头及 ..）。
 */
function validatePrBaseSpec(rawBase = 'main') {
  const trimmed = String(rawBase === undefined || rawBase === null || rawBase === '' ? 'main' : rawBase).trim();
  if (!trimmed || trimmed.length > 80) {
    return { ok: false, reason: 'invalid_base', base: '' };
  }
  if (trimmed.startsWith('-') || trimmed.startsWith('/') || trimmed.endsWith('/') || trimmed.includes('..') || trimmed.includes('//')) {
    return { ok: false, reason: 'invalid_base', base: '' };
  }
  if (!SAFE_PR_BASE_RE.test(trimmed)) {
    return { ok: false, reason: 'invalid_base', base: '' };
  }
  return { ok: true, base: trimmed };
}

/**
 * 若 PR 正文尚未包含 Markdown 任务清单 (- [x] / - [ ])，自动在末尾补充规范验收清单。
 */
function ensurePrChecklistInBody(body, checklistConfirmed = true) {
  const cleanBody = String(body || '').trim();
  if (CHECKLIST_ITEM_RE.test(cleanBody)) {
    return cleanBody;
  }
  const mark = checklistConfirmed === false ? ' ' : 'x';
  const checklistBlock = [
    '## Checklist',
    '',
    ...PR_DEFAULT_CHECKLIST_LINES.map((line) => `- [${mark}] ${line}`)
  ].join('\n');
  return `${cleanBody}\n\n${checklistBlock}`;
}

/**
 * 在 PATH 与跨平台常见安装路径探测本机 gh 可执行文件。
 * @param {object} [options]
 * @returns {{ found: boolean, path: string|null }}
 */
function findGhExecutable(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const fsImpl = opts.fs || fs;

  if (typeof opts.ghPath === 'string' && opts.ghPath.trim()) {
    const custom = opts.ghPath.trim();
    if (opts.skipPathExistsCheck === true) {
      return { found: true, path: custom };
    }
    try {
      if (fsImpl.existsSync(custom) && fsImpl.statSync(custom).isFile()) {
        return { found: true, path: custom };
      }
    } catch { }
    return { found: false, path: null };
  }

  const env = opts.env || process.env || {};
  const platform = opts.platform || process.platform;
  const pathSep = platform === 'win32' ? ';' : ':';
  const binNames = platform === 'win32' ? ['gh.exe', 'gh.cmd', 'gh'] : ['gh'];

  const pathEnv = String(env.PATH || env.Path || '');
  for (const dir of pathEnv.split(pathSep)) {
    const cleanDir = dir.trim().replace(/^"|"$/g, '');
    if (!cleanDir) continue;
    for (const bn of binNames) {
      const candidate = path.join(cleanDir, bn);
      try {
        if (fsImpl.existsSync(candidate) && fsImpl.statSync(candidate).isFile()) {
          return { found: true, path: candidate };
        }
      } catch { }
    }
  }

  const localAppData = String(env.LOCALAPPDATA || '').trim();
  const extraCandidates = platform === 'win32'
    ? [
      'D:\\Tools\\gh\\bin\\gh.exe',
      'C:\\Program Files\\GitHub CLI\\gh.exe',
      'C:\\Program Files (x86)\\GitHub CLI\\gh.exe',
      ...(localAppData ? [path.join(localAppData, 'Programs', 'GitHub CLI', 'gh.exe')] : [])
    ]
    : [
      '/opt/homebrew/bin/gh',
      '/usr/local/bin/gh',
      '/usr/bin/gh'
    ];

  for (const candidate of extraCandidates) {
    try {
      if (fsImpl.existsSync(candidate) && fsImpl.statSync(candidate).isFile()) {
        return { found: true, path: candidate };
      }
    } catch { }
  }

  return { found: false, path: null };
}

/**
 * 通过参数数组执行 gh CLI（严禁使用 shell 拼接，强制启用 windowsHide: true）。
 */
async function runGhExecAsync(args, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const timeoutMs = Math.max(500, Math.min(30000, Number(opts.timeoutMs) || GH_STATUS_TIMEOUT_MS));

  if (typeof opts.ghRunner === 'function') {
    try {
      const res = await opts.ghRunner(args, { timeoutMs, windowsHide: true });
      if (typeof res === 'string') {
        return { ok: true, stdout: res, stderr: '', code: 0 };
      }
      if (res && typeof res === 'object') {
        const ok = res.ok !== undefined ? Boolean(res.ok) : Number(res.code ?? 0) === 0;
        return {
          ok,
          stdout: String(res.stdout ?? ''),
          stderr: String(res.stderr ?? ''),
          code: Number.isFinite(Number(res.code)) ? Number(res.code) : (ok ? 0 : 1)
        };
      }
      return { ok: false, stdout: '', stderr: 'invalid_runner_result', code: 1 };
    } catch (err) {
      return { ok: false, stdout: '', stderr: err?.message || 'gh_runner_failed', code: 1 };
    }
  }

  const ghBin = typeof opts.resolvedGhPath === 'string' && opts.resolvedGhPath.trim()
    ? opts.resolvedGhPath.trim()
    : findGhExecutable(opts).path;

  if (!ghBin) {
    return { ok: false, stdout: '', stderr: 'gh_not_found', code: 127 };
  }

  return await new Promise((resolve) => {
    try {
      execFile(
        ghBin,
        args,
        { timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024 },
        (err, stdout, stderr) => {
          if (err) {
            resolve({
              ok: false,
              stdout: String(stdout || ''),
              stderr: String(stderr || err.message || ''),
              code: Number.isFinite(Number(err.code)) ? Number(err.code) : 1
            });
            return;
          }
          resolve({
            ok: true,
            stdout: String(stdout || ''),
            stderr: String(stderr || ''),
            code: 0
          });
        }
      );
    } catch (err) {
      resolve({ ok: false, stdout: '', stderr: err?.message || 'exec_failed', code: 1 });
    }
  });
}

function parseGhAuthStatusLogin(output) {
  const text = String(output || '');
  const patterns = [
    /Logged in to\s+\S+\s+account\s+([A-Za-z0-9-]+)\b/i,
    /Logged in to\s+\S+\s+as\s+([A-Za-z0-9-]+)\b/i
  ];
  for (const re of patterns) {
    const m = re.exec(text);
    if (m && m[1] && GITHUB_LOGIN_RE.test(m[1].trim())) {
      return m[1].trim();
    }
  }
  return '';
}

function readSavedTokenSafely(options = {}) {
  if (typeof options.readSavedToken === 'function') {
    try {
      return sanitizeGithubToken(options.readSavedToken());
    } catch {
      return '';
    }
  }
  return '';
}

function resolveOAuthStorePath(options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  if (typeof opts.oauthStorePath === 'string' && opts.oauthStorePath.trim()) {
    return path.resolve(opts.oauthStorePath.trim());
  }
  if (typeof opts.stateDir === 'string' && opts.stateDir.trim()) {
    return path.join(path.resolve(opts.stateDir.trim()), COMMUNITY_OAUTH_FILENAME);
  }
  if (typeof opts.settingsPath === 'string' && opts.settingsPath.trim()) {
    return path.join(path.dirname(path.resolve(opts.settingsPath.trim())), COMMUNITY_OAUTH_FILENAME);
  }
  if (typeof opts.targetDir === 'string' && opts.targetDir.trim()) {
    return path.join(path.resolve(opts.targetDir.trim()), COMMUNITY_OAUTH_FILENAME);
  }
  try {
    const { getStateDir } = require('./asar-engine');
    if (typeof getStateDir === 'function') {
      const dir = getStateDir();
      if (dir && typeof dir === 'string') {
        return path.join(path.resolve(dir), COMMUNITY_OAUTH_FILENAME);
      }
    }
  } catch { }
  return path.join(os.homedir(), '.antigravity-context-viewer', COMMUNITY_OAUTH_FILENAME);
}

/**
 * 读取本地浏览器免密 OAuth 验证保存的凭据记录（仅存本地 0o600，绝不上传第三方）。
 */
function readSavedOAuthRecord(options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  if (typeof opts.readSavedOAuthRecord === 'function') {
    try {
      const rec = opts.readSavedOAuthRecord();
      if (!rec || typeof rec !== 'object') return null;
      const token = sanitizeGithubToken(rec.token || rec.accessToken);
      if (!token) return null;
      const login = typeof rec.login === 'string' && GITHUB_LOGIN_RE.test(rec.login.trim()) ? rec.login.trim() : '';
      return {
        version: 1,
        token,
        login,
        scope: typeof rec.scope === 'string' ? rec.scope.trim() : COMMUNITY_OAUTH_SCOPE,
        tokenType: typeof rec.tokenType === 'string' && rec.tokenType.trim() ? rec.tokenType.trim() : 'bearer',
        source: typeof rec.source === 'string' && rec.source.trim() ? rec.source.trim() : 'device-flow',
        updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : ''
      };
    } catch {
      return null;
    }
  }
  if (opts.disableOAuthFileStore === true) return null;
  const storePath = resolveOAuthStorePath(opts);
  try {
    if (!fs.existsSync(storePath)) return null;
    const raw = fs.readFileSync(storePath, 'utf8');
    if (!raw || !raw.trim()) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const token = sanitizeGithubToken(parsed.token || parsed.accessToken);
    if (!token) return null;
    const login = typeof parsed.login === 'string' && GITHUB_LOGIN_RE.test(parsed.login.trim()) ? parsed.login.trim() : '';
    return {
      version: 1,
      token,
      login,
      scope: typeof parsed.scope === 'string' ? parsed.scope.trim() : COMMUNITY_OAUTH_SCOPE,
      tokenType: typeof parsed.tokenType === 'string' && parsed.tokenType.trim() ? parsed.tokenType.trim() : 'bearer',
      source: typeof parsed.source === 'string' && parsed.source.trim() ? parsed.source.trim() : 'device-flow',
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : ''
    };
  } catch {
    return null;
  }
}

/**
 * 原子安全写入本地浏览器 OAuth Token 文件（0o600 仅当前用户可读）。
 */
function writeSavedOAuthRecord(record, options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const token = sanitizeGithubToken(record?.token || record?.accessToken);
  if (!token) return { ok: false, reason: 'invalid_token' };
  const cleanRec = {
    version: 1,
    token,
    login: typeof record?.login === 'string' && GITHUB_LOGIN_RE.test(record.login.trim()) ? record.login.trim() : '',
    scope: typeof record?.scope === 'string' && record.scope.trim() ? record.scope.trim() : COMMUNITY_OAUTH_SCOPE,
    tokenType: typeof record?.tokenType === 'string' && record.tokenType.trim() ? record.tokenType.trim() : 'bearer',
    source: typeof record?.source === 'string' && record.source.trim() ? record.source.trim() : 'device-flow',
    updatedAt: typeof record?.updatedAt === 'string' && record.updatedAt ? record.updatedAt : new Date().toISOString()
  };

  if (typeof opts.writeSavedOAuthRecord === 'function') {
    try {
      opts.writeSavedOAuthRecord(cleanRec);
      return { ok: true, record: cleanRec };
    } catch (err) {
      return { ok: false, reason: 'custom_store_failed', message: redactErrorMessage(err?.message, token) };
    }
  }

  const storePath = resolveOAuthStorePath(opts);
  const dir = path.dirname(storePath);
  const tmpPath = `${storePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(tmpPath, JSON.stringify(cleanRec, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, storePath);
    try { fs.chmodSync(storePath, 0o600); } catch { }
    return { ok: true, path: storePath, record: cleanRec };
  } catch (err) {
    removeFileQuietly(tmpPath);
    return { ok: false, reason: 'write_failed', message: redactErrorMessage(err?.message, token) };
  }
}

/**
 * 清除本地保存的浏览器 OAuth Token 文件。
 */
function clearSavedOAuthRecord(options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  if (typeof opts.clearSavedOAuthRecord === 'function') {
    try {
      opts.clearSavedOAuthRecord();
      return { ok: true };
    } catch {
      return { ok: false };
    }
  }
  const storePath = resolveOAuthStorePath(opts);
  removeFileQuietly(storePath);
  return { ok: true, path: storePath };
}

/**
 * 接口 1：探测本机 GitHub 直提能力（gh 可用性与登录状态缓存 60s，本地 OAuth 与 PAT 实时读取）。
 */
async function getCommunitySubmitCapability(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const nowMs = Number.isFinite(Number(opts.nowMs)) ? Number(opts.nowMs) : Date.now();
  const savedPat = readSavedTokenSafely(opts);
  const oauthRec = readSavedOAuthRecord(opts);
  const oauthAuthenticated = Boolean(oauthRec && oauthRec.token);
  const oauthLogin = oauthRec?.login || '';
  const hasSavedPat = Boolean(savedPat);
  const hasSavedToken = Boolean(hasSavedPat || oauthAuthenticated);
  const hasCustomRunner = typeof opts.ghRunner === 'function';
  const allowCache = !hasCustomRunner || typeof opts.cacheKey === 'string';
  const cacheKey = String(opts.cacheKey || opts.ghPath || 'default');

  const composeResult = (ghAvailable, ghAuthenticated, ghLogin, fromCache) => {
    const authSource = ghAuthenticated
      ? 'gh-cli'
      : (oauthAuthenticated ? 'oauth-browser' : (hasSavedPat ? 'pat' : ''));
    const connectedLogin = ghLogin || oauthLogin || '';
    return {
      ok: true,
      ghAvailable,
      ghAuthenticated,
      ghLogin,
      oauthAuthenticated,
      oauthLogin,
      hasSavedPat,
      hasSavedToken,
      authSource,
      connectedLogin,
      ready: Boolean(ghAuthenticated || oauthAuthenticated || hasSavedPat),
      fromCache
    };
  };

  if (
    allowCache
    && opts.force !== true
    && opts.bypassCache !== true
    && ghCapabilityCache.key === cacheKey
    && ghCapabilityCache.checkedAt > 0
    && (nowMs - ghCapabilityCache.checkedAt) >= 0
    && (nowMs - ghCapabilityCache.checkedAt) < GH_STATUS_CACHE_TTL_MS
  ) {
    return composeResult(
      ghCapabilityCache.ghAvailable,
      ghCapabilityCache.ghAuthenticated,
      ghCapabilityCache.ghLogin,
      true
    );
  }

  const found = hasCustomRunner
    ? { found: opts.ghAvailable !== false, path: opts.ghPath || 'gh' }
    : findGhExecutable(opts);

  if (!found.found) {
    if (allowCache) {
      ghCapabilityCache = {
        checkedAt: nowMs,
        key: cacheKey,
        ghAvailable: false,
        ghAuthenticated: false,
        ghLogin: '',
        ghPath: ''
      };
    }
    return composeResult(false, false, '', false);
  }

  let ghAuthenticated = false;
  let ghLogin = '';

  const apiUserRes = await runGhExecAsync(['api', 'user', '--jq', '.login'], {
    ...opts,
    resolvedGhPath: found.path,
    timeoutMs: opts.timeoutMs ?? GH_STATUS_TIMEOUT_MS
  });
  const firstLine = String(apiUserRes.stdout || '').trim().split(/\r?\n/)[0]?.trim() || '';
  if (apiUserRes.ok && GITHUB_LOGIN_RE.test(firstLine)) {
    ghAuthenticated = true;
    ghLogin = firstLine;
  } else {
    const authStatusRes = await runGhExecAsync(['auth', 'status'], {
      ...opts,
      resolvedGhPath: found.path,
      timeoutMs: opts.timeoutMs ?? GH_STATUS_TIMEOUT_MS
    });
    const combinedOut = `${authStatusRes.stdout || ''}\n${authStatusRes.stderr || ''}`;
    const parsedLogin = parseGhAuthStatusLogin(combinedOut);
    if (authStatusRes.ok || parsedLogin) {
      ghAuthenticated = true;
      ghLogin = parsedLogin;
    }
  }

  if (allowCache) {
    ghCapabilityCache = {
      checkedAt: nowMs,
      key: cacheKey,
      ghAvailable: true,
      ghAuthenticated,
      ghLogin,
      ghPath: found.path || ''
    };
  }

  return composeResult(true, ghAuthenticated, ghLogin, false);
}

function normalizeApiBaseUrl(raw) {
  const s = typeof raw === 'string' && raw.trim() ? raw.trim() : COMMUNITY_DEFAULT_API_BASE;
  return s.replace(/\/+$/, '');
}

function normalizeOAuthBaseUrl(raw) {
  const s = typeof raw === 'string' && raw.trim() ? raw.trim() : COMMUNITY_DEFAULT_OAUTH_BASE;
  return s.replace(/\/+$/, '');
}

function resolveOAuthClientId(options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const fromOpt = typeof opts.clientId === 'string' ? opts.clientId.trim() : '';
  if (fromOpt) return fromOpt;
  const fromEnv = typeof process !== 'undefined' && process.env && typeof process.env.ACV_GITHUB_OAUTH_CLIENT_ID === 'string'
    ? process.env.ACV_GITHUB_OAUTH_CLIENT_ID.trim()
    : '';
  if (fromEnv) return fromEnv;
  return COMMUNITY_DEFAULT_OAUTH_CLIENT_ID;
}

function resolveProxyForGithubHost(hostname, options = {}) {
  try {
    const proxyMod = require('./meter-proxy');
    if (proxyMod.isLoopbackHost && proxyMod.isLoopbackHost(hostname)) return null;
    if (typeof proxyMod.resolveEffectiveProxyForRequest === 'function') {
      const eff = proxyMod.resolveEffectiveProxyForRequest({
        useProxy: options.useProxy !== false
      });
      if (eff && eff.enabled && eff.httpProxy) {
        if (typeof proxyMod.matchesNoProxy === 'function' && proxyMod.matchesNoProxy(hostname, eff.noProxy)) {
          return null;
        }
        const parsed = proxyMod.parseAndValidateProxyUrl(eff.httpProxy);
        if (parsed && parsed.ok) {
          return { parsed, strict: Boolean(eff.strict), proxyMod };
        }
      }
    }
  } catch { }
  return null;
}

function isLoopbackHostName(hostname) {
  const h = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  return h === '127.0.0.1' || h === 'localhost' || h === '::1';
}

function readRespHeaderCaseInsensitive(headers, name) {
  if (!headers || typeof headers !== 'object') return '';
  const target = String(name || '').toLowerCase();
  if (!target) return '';
  if (typeof headers.get === 'function') {
    const val = headers.get(target) ?? headers.get(name);
    return val === null || val === undefined ? '' : String(val);
  }
  for (const [k, v] of Object.entries(headers)) {
    if (String(k).toLowerCase() === target) {
      if (Array.isArray(v)) return v.join(', ');
      return v === null || v === undefined ? '' : String(v);
    }
  }
  return '';
}

/**
 * 解析 GitHub 限流响应头（X-RateLimit-Limit / Remaining / Reset 与 Retry-After）。
 * @param {object} headers
 * @param {number} [nowMs]
 * @returns {{ limit: number|null, remaining: number|null, resetEpochSec: number|null, resetAtIso: string|null, retryAfterSec: number|null }}
 */
function parseGithubRateLimitHeaders(headers, nowMs = Date.now()) {
  const limitRaw = readRespHeaderCaseInsensitive(headers, 'x-ratelimit-limit').trim();
  const remRaw = readRespHeaderCaseInsensitive(headers, 'x-ratelimit-remaining').trim();
  const resetRaw = readRespHeaderCaseInsensitive(headers, 'x-ratelimit-reset').trim();
  const retryRaw = readRespHeaderCaseInsensitive(headers, 'retry-after').trim();

  const limitNum = limitRaw !== '' ? Number(limitRaw) : NaN;
  const remNum = remRaw !== '' ? Number(remRaw) : NaN;
  const resetNum = resetRaw !== '' ? Number(resetRaw) : NaN;

  let retryAfterSec = null;
  if (retryRaw !== '') {
    const n = Number(retryRaw);
    if (Number.isFinite(n) && n >= 0) {
      retryAfterSec = Math.ceil(n);
    } else {
      const parsedDate = Date.parse(retryRaw);
      if (Number.isFinite(parsedDate)) {
        retryAfterSec = Math.max(0, Math.ceil((parsedDate - nowMs) / 1000));
      }
    }
  }

  let resetEpochSec = Number.isFinite(resetNum) && resetNum > 0 ? Math.floor(resetNum) : null;
  if (resetEpochSec === null && retryAfterSec !== null) {
    resetEpochSec = Math.ceil(nowMs / 1000) + retryAfterSec;
  }

  return {
    limit: Number.isFinite(limitNum) && limitNum >= 0 ? Math.floor(limitNum) : null,
    remaining: Number.isFinite(remNum) && remNum >= 0 ? Math.floor(remNum) : null,
    resetEpochSec,
    resetAtIso: resetEpochSec ? new Date(resetEpochSec * 1000).toISOString() : null,
    retryAfterSec
  };
}

/**
 * 统一判定 GitHub API 错误分类：rate_limited / auth_expired / network_offline / null。
 */
function classifyGithubErrorCategory(res, hasAuthToken = false) {
  if (!res || typeof res !== 'object') return 'network_offline';
  if (res.ok || res.status === 304) return null;
  const status = Number(res.status || 0);
  const rl = res.rateLimit || parseGithubRateLimitHeaders(res.headers);
  const msg = `${res.data?.message || ''} ${res.error || ''}`.toLowerCase();

  if (status === 401) return 'auth_expired';
  if (hasAuthToken && (status === 403 || status === 401) && /(?:bad credentials|token revoked|token expired|invalid token|requires authentication)/i.test(msg)) {
    return 'auth_expired';
  }
  if (
    status === 429
    || (status === 403 && (
      rl.remaining === 0
      || rl.retryAfterSec !== null
      || /(?:secondary\s+)?rate\s*limit|abuse\s*detection|api\s*rate\s*limit/i.test(msg)
    ))
  ) {
    return 'rate_limited';
  }
  if (status === 0 || (status >= 500 && status <= 599)) {
    return 'network_offline';
  }
  return null;
}

function isAllowedGithubRedirectTarget(origUrl, targetUrl) {
  if (!origUrl || !targetUrl) return false;
  if (targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:') return false;
  const origHost = String(origUrl.hostname || '').toLowerCase();
  const targetHost = String(targetUrl.hostname || '').toLowerCase();
  const origLoopback = isLoopbackHostName(origHost);
  const targetLoopback = isLoopbackHostName(targetHost);
  if (origUrl.protocol === 'https:' && targetUrl.protocol !== 'https:' && !(origLoopback && targetLoopback)) {
    return false;
  }
  if (targetHost === origHost) return true;
  if (origLoopback && targetLoopback) return true;
  if (GITHUB_ALLOWED_REDIRECT_HOSTS.has(origHost) && GITHUB_ALLOWED_REDIRECT_HOSTS.has(targetHost)) {
    return true;
  }
  return false;
}

function shouldKeepAuthHeaderOnRedirect(origUrl, targetUrl) {
  if (!origUrl || !targetUrl) return false;
  if (origUrl.origin === targetUrl.origin) return true;
  const origHost = String(origUrl.hostname || '').toLowerCase();
  const targetHost = String(targetUrl.hostname || '').toLowerCase();
  if (origUrl.protocol === 'https:' && targetUrl.protocol === 'https:') {
    if (GITHUB_ALLOWED_REDIRECT_HOSTS.has(origHost) && GITHUB_ALLOWED_REDIRECT_HOSTS.has(targetHost)) {
      return true;
    }
  }
  return false;
}

function stripSensitiveHeadersForRedirect(headers) {
  const next = {};
  for (const [k, v] of Object.entries(headers || {})) {
    const low = k.toLowerCase();
    if (low === 'authorization' || low === 'cookie' || low === 'proxy-authorization') continue;
    next[k] = v;
  }
  return next;
}

function stripBodyHeadersForGetRedirect(headers) {
  const next = {};
  for (const [k, v] of Object.entries(headers || {})) {
    const low = k.toLowerCase();
    if (low === 'content-length' || low === 'content-type' || low === 'transfer-encoding') continue;
    next[k] = v;
  }
  return next;
}

function recordCanonicalRepoPrefixFromRedirect(origUrl, targetUrl) {
  try {
    const origPath = String(origUrl.pathname || '');
    const targetPath = String(targetUrl.pathname || '');
    const legacyPrefix = `/repos/${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}`.toLowerCase();
    if (!origPath.toLowerCase().startsWith(legacyPrefix)) return;

    const repoIdMatch = /^(\/repositories\/\d+)(?:\/|$)/i.exec(targetPath);
    if (repoIdMatch) {
      canonicalRepoApiPrefixCache.set(origUrl.origin, {
        prefix: repoIdMatch[1],
        origin: origUrl.origin,
        detectedAt: Date.now()
      });
      return;
    }
    const renamedMatch = /^(\/repos\/([^/]+)\/([^/]+))(?:\/|$)/i.exec(targetPath);
    if (renamedMatch) {
      const newOwner = String(renamedMatch[2] || '').trim().toLowerCase();
      if (newOwner) COMMUNITY_REPO_KNOWN_OWNERS.add(newOwner);
      canonicalRepoApiPrefixCache.set(origUrl.origin, {
        prefix: renamedMatch[1],
        origin: origUrl.origin,
        detectedAt: Date.now()
      });
    }
  } catch { }
}

/**
 * 解析当前仓库 API 前缀（优先命中已缓存的 canonical repository API 前缀如 /repositories/1079825753，避免每次多跳 301）。
 */
function resolveRepoApiBase(apiBase) {
  const normalizedBase = normalizeApiBaseUrl(apiBase);
  try {
    const baseUrl = new URL(normalizedBase);
    const cached = canonicalRepoApiPrefixCache.get(baseUrl.origin);
    if (cached && cached.prefix) {
      return `${normalizedBase}${cached.prefix}`;
    }
  } catch { }
  return `${normalizedBase}/repos/${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}`;
}

/**
 * 单跳底层 HTTP/HTTPS JSON 请求（供 requestGithubJsonAsync 内部重定向循环调用）。
 */
async function requestGithubJsonSingleHopAsync({
  urlStr,
  method,
  headers,
  payloadStr,
  tokenToMask,
  timeoutMs
}, opts) {
  if (typeof opts.fetchImpl === 'function') {
    try {
      const resp = await opts.fetchImpl(urlStr, {
        method,
        headers,
        ...(payloadStr !== null ? { body: payloadStr } : {}),
        timeoutMs
      });
      if (!resp || typeof resp !== 'object') {
        return { ok: false, notModified: false, status: 0, headers: {}, data: null, etag: '', link: '', location: '', error: 'empty_response' };
      }
      const status = Number(resp.status ?? resp.statusCode ?? 0) || 0;
      const respHeaders = resp.headers || {};
      const notModified = status === 304;
      let data = null;
      if (!notModified) {
        if (resp.data !== undefined) {
          data = resp.data;
        } else if (typeof resp.json === 'function') {
          try { data = await resp.json(); } catch { data = null; }
        } else if (typeof resp.text === 'function') {
          try {
            const txt = await resp.text();
            data = txt ? JSON.parse(txt) : null;
          } catch { data = null; }
        } else if (typeof resp.body === 'string') {
          try { data = resp.body ? JSON.parse(resp.body) : null; } catch { data = null; }
        }
      }
      const etag = readRespHeaderCaseInsensitive(respHeaders, 'etag');
      const link = readRespHeaderCaseInsensitive(respHeaders, 'link');
      const location = readRespHeaderCaseInsensitive(respHeaders, 'location');
      return {
        ok: (status >= 200 && status < 300) || notModified,
        notModified,
        status,
        headers: respHeaders,
        data,
        etag,
        link,
        location,
        error: null
      };
    } catch (err) {
      return {
        ok: false,
        notModified: false,
        status: 0,
        headers: {},
        data: null,
        etag: '',
        link: '',
        location: '',
        error: redactErrorMessage(err?.message || 'fetch_failed', tokenToMask)
      };
    }
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(urlStr);
  } catch {
    return { ok: false, notModified: false, status: 0, headers: {}, data: null, etag: '', link: '', location: '', error: 'invalid_url' };
  }

  const isHttps = parsedUrl.protocol === 'https:';
  const transportMod = isHttps ? https : http;
  const reqHeaders = { ...headers };
  const payloadBuf = payloadStr !== null ? Buffer.from(payloadStr, 'utf8') : null;
  if (payloadBuf) {
    reqHeaders['Content-Length'] = String(payloadBuf.length);
  } else {
    delete reqHeaders['Content-Length'];
    delete reqHeaders['content-length'];
  }

  let tunnelSocket = null;
  if (opts.useProxy !== false && isHttps) {
    const proxyInfo = resolveProxyForGithubHost(parsedUrl.hostname, opts);
    if (proxyInfo && proxyInfo.parsed) {
      try {
        const targetPort = Number(parsedUrl.port) || 443;
        if (proxyInfo.parsed.isSocks && typeof proxyInfo.proxyMod.openSocks5Tunnel === 'function') {
          tunnelSocket = await proxyInfo.proxyMod.openSocks5Tunnel(proxyInfo.parsed, parsedUrl.hostname, targetPort, timeoutMs);
        } else if (typeof proxyInfo.proxyMod.openHttpConnectTunnel === 'function') {
          tunnelSocket = await proxyInfo.proxyMod.openHttpConnectTunnel(proxyInfo.parsed, parsedUrl.hostname, targetPort, timeoutMs);
        }
      } catch (tunnelErr) {
        if (proxyInfo.strict) {
          return {
            ok: false,
            notModified: false,
            status: 0,
            headers: {},
            data: null,
            etag: '',
            link: '',
            location: '',
            error: redactErrorMessage(tunnelErr?.message || 'proxy_tunnel_failed', tokenToMask)
          };
        }
        tunnelSocket = null;
      }
    }
  }

  return await new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    const reqOptions = {
      protocol: parsedUrl.protocol,
      hostname: parsedUrl.hostname,
      port: parsedUrl.port ? Number(parsedUrl.port) : (isHttps ? 443 : 80),
      path: `${parsedUrl.pathname}${parsedUrl.search}`,
      method,
      headers: reqHeaders,
      timeout: timeoutMs
    };

    if (tunnelSocket) {
      reqOptions.socket = tunnelSocket;
      reqOptions.agent = false;
      if (isHttps) reqOptions.servername = parsedUrl.hostname;
    }

    let req;
    try {
      req = transportMod.request(reqOptions, (res) => {
        const chunks = [];
        let totalBytes = 0;
        let oversized = false;
        res.on('data', (chunk) => {
          if (oversized) return;
          totalBytes += chunk.length;
          if (totalBytes > MAX_API_RESPONSE_BYTES) {
            oversized = true;
            try { req.destroy(); } catch { }
            finish({
              ok: false,
              notModified: false,
              status: Number(res.statusCode || 0),
              headers: res.headers || {},
              data: null,
              etag: '',
              link: '',
              location: '',
              error: 'response_too_large'
            });
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          if (oversized) return;
          const status = Number(res.statusCode || 0);
          const notModified = status === 304;
          const rawText = notModified ? '' : Buffer.concat(chunks).toString('utf8');
          let data = null;
          if (rawText.trim()) {
            try {
              data = JSON.parse(rawText);
            } catch {
              try {
                const usp = new URLSearchParams(rawText.trim());
                const obj = {};
                let hasPair = false;
                for (const [k, v] of usp.entries()) {
                  obj[k] = v;
                  hasPair = true;
                }
                if (hasPair) data = obj;
              } catch { data = null; }
            }
          }
          const respHeaders = res.headers || {};
          const etag = readRespHeaderCaseInsensitive(respHeaders, 'etag');
          const link = readRespHeaderCaseInsensitive(respHeaders, 'link');
          const location = readRespHeaderCaseInsensitive(respHeaders, 'location');
          finish({
            ok: (status >= 200 && status < 300) || notModified,
            notModified,
            status,
            headers: respHeaders,
            data,
            etag,
            link,
            location,
            error: null
          });
        });
        res.on('error', (err) => {
          finish({
            ok: false,
            notModified: false,
            status: Number(res.statusCode || 0),
            headers: res.headers || {},
            data: null,
            etag: '',
            link: '',
            location: '',
            error: redactErrorMessage(err?.message || 'response_error', tokenToMask)
          });
        });
      });
    } catch (err) {
      try { tunnelSocket?.destroy?.(); } catch { }
      finish({
        ok: false,
        notModified: false,
        status: 0,
        headers: {},
        data: null,
        etag: '',
        link: '',
        location: '',
        error: redactErrorMessage(err?.message || 'request_init_failed', tokenToMask)
      });
      return;
    }

    req.setTimeout(timeoutMs, () => {
      try { req.destroy(new Error('timeout')); } catch { }
      finish({ ok: false, notModified: false, status: 0, headers: {}, data: null, etag: '', link: '', location: '', error: 'timeout' });
    });
    req.on('error', (err) => {
      finish({
        ok: false,
        notModified: false,
        status: 0,
        headers: {},
        data: null,
        etag: '',
        link: '',
        location: '',
        error: redactErrorMessage(err?.message || 'network_error', tokenToMask)
      });
    });
    if (payloadBuf) req.end(payloadBuf);
    else req.end();
  });
}

/**
 * 通用 Node http/https JSON 请求助手：
 * - 支持最多 4 跳安全重定向跟随 (301/302/303/307/308)，同域/白名单校验且跨域绝不泄露 Authorization；
 * - 自动缓存探测到的 canonical repository API 前缀（如 /repositories/1079825753）；
 * - 解析 X-RateLimit-* / Retry-After、支持 If-None-Match -> HTTP 304 与统一 errorCategory 分类；
 * - 兼容 meter-proxy 隧道与测试 fetchImpl。
 */
async function requestGithubJsonAsync(reqCfg = {}, options = {}) {
  const cfg = (reqCfg && typeof reqCfg === 'object') ? reqCfg : {};
  const opts = (options && typeof options === 'object') ? options : {};
  const initUrlStr = String(cfg.url || '').trim();
  let currentMethod = String(cfg.method || 'GET').toUpperCase();
  const tokenToMask = typeof cfg.tokenToMask === 'string' ? cfg.tokenToMask : '';
  const timeoutMs = Math.max(1000, Math.min(30000, Number(cfg.timeoutMs ?? opts.timeoutMs) || API_SUBMIT_TIMEOUT_MS));
  const maxRedirects = Math.max(0, Math.min(GITHUB_MAX_REDIRECTS, Number(cfg.maxRedirects ?? opts.maxRedirects ?? GITHUB_MAX_REDIRECTS)));

  let currentHeaders = {
    'Accept': 'application/json',
    'User-Agent': COMMUNITY_USER_AGENT,
    ...(cfg.headers && typeof cfg.headers === 'object' ? cfg.headers : {})
  };
  const hadAuthHeader = Object.keys(currentHeaders).some((k) => k.toLowerCase() === 'authorization');

  let currentPayloadStr = null;
  if (currentMethod !== 'GET' && currentMethod !== 'HEAD') {
    if (cfg.formEncoded === true) {
      const usp = new URLSearchParams();
      for (const [k, v] of Object.entries(cfg.bodyObj || {})) {
        if (v !== undefined && v !== null) usp.set(k, String(v));
      }
      currentPayloadStr = usp.toString();
      if (!currentHeaders['Content-Type']) {
        currentHeaders['Content-Type'] = 'application/x-www-form-urlencoded; charset=utf-8';
      }
    } else if (cfg.bodyObj !== undefined) {
      currentPayloadStr = JSON.stringify(cfg.bodyObj || {});
      if (!currentHeaders['Content-Type']) {
        currentHeaders['Content-Type'] = 'application/json; charset=utf-8';
      }
    }
  }

  let origParsedUrl;
  try {
    origParsedUrl = new URL(initUrlStr);
  } catch {
    return {
      ok: false,
      notModified: false,
      status: 0,
      data: null,
      etag: '',
      link: '',
      rateLimit: parseGithubRateLimitHeaders({}),
      errorCategory: 'network_offline',
      redirected: false,
      redirectCount: 0,
      finalUrl: initUrlStr,
      error: 'invalid_url'
    };
  }

  let currentUrl = initUrlStr;
  let redirectCount = 0;

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const hopRes = await requestGithubJsonSingleHopAsync({
      urlStr: currentUrl,
      method: currentMethod,
      headers: currentHeaders,
      payloadStr: currentPayloadStr,
      tokenToMask,
      timeoutMs
    }, opts);
    const rateLimit = parseGithubRateLimitHeaders(hopRes.headers);

    if (GITHUB_REDIRECT_STATUS_CODES.has(hopRes.status)) {
      const rawLoc = String(hopRes.location || '').trim()
        || (hopRes.data && typeof hopRes.data === 'object' && typeof hopRes.data.url === 'string' ? hopRes.data.url.trim() : '');

      if (!rawLoc || hop >= maxRedirects) {
        const failed = {
          ok: false,
          notModified: false,
          status: hopRes.status,
          data: hopRes.data,
          etag: hopRes.etag || '',
          link: hopRes.link || '',
          rateLimit,
          redirected: redirectCount > 0,
          redirectCount,
          finalUrl: currentUrl,
          error: !rawLoc ? 'redirect_missing_location' : 'too_many_redirects'
        };
        failed.errorCategory = classifyGithubErrorCategory(failed, hadAuthHeader);
        return failed;
      }

      let nextParsed;
      try {
        nextParsed = new URL(rawLoc, currentUrl);
      } catch {
        const failed = {
          ok: false,
          notModified: false,
          status: hopRes.status,
          data: hopRes.data,
          etag: hopRes.etag || '',
          link: hopRes.link || '',
          rateLimit,
          redirected: redirectCount > 0,
          redirectCount,
          finalUrl: currentUrl,
          error: 'redirect_invalid_location'
        };
        failed.errorCategory = classifyGithubErrorCategory(failed, hadAuthHeader);
        return failed;
      }

      if (!isAllowedGithubRedirectTarget(origParsedUrl, nextParsed)) {
        const failed = {
          ok: false,
          notModified: false,
          status: hopRes.status,
          data: hopRes.data,
          etag: hopRes.etag || '',
          link: hopRes.link || '',
          rateLimit,
          redirected: redirectCount > 0,
          redirectCount,
          finalUrl: currentUrl,
          error: 'redirect_host_blocked'
        };
        failed.errorCategory = classifyGithubErrorCategory(failed, hadAuthHeader);
        return failed;
      }

      recordCanonicalRepoPrefixFromRedirect(origParsedUrl, nextParsed);

      if (!shouldKeepAuthHeaderOnRedirect(origParsedUrl, nextParsed)) {
        currentHeaders = stripSensitiveHeadersForRedirect(currentHeaders);
      }

      // 307/308 严格保留原 HTTP 方法与请求体；301/302/303 对非 GET/HEAD 按 HTTP 规范切换为 GET 并丢弃 body
      if (hopRes.status !== 307 && hopRes.status !== 308 && currentMethod !== 'GET' && currentMethod !== 'HEAD') {
        currentMethod = 'GET';
        currentPayloadStr = null;
        currentHeaders = stripBodyHeadersForGetRedirect(currentHeaders);
      }

      currentUrl = nextParsed.href;
      redirectCount += 1;
      continue;
    }

    const reqIfNoneMatch = readRespHeaderCaseInsensitive(currentHeaders, 'if-none-match');
    const result = {
      ok: hopRes.ok,
      notModified: Boolean(hopRes.notModified),
      status: hopRes.status,
      data: hopRes.data,
      etag: hopRes.etag || (hopRes.notModified ? reqIfNoneMatch : ''),
      link: hopRes.link || '',
      rateLimit,
      redirected: redirectCount > 0,
      redirectCount,
      finalUrl: currentUrl,
      error: hopRes.error
    };
    result.errorCategory = classifyGithubErrorCategory(result, hadAuthHeader);
    return result;
  }

  return {
    ok: false,
    notModified: false,
    status: 0,
    data: null,
    etag: '',
    link: '',
    rateLimit: parseGithubRateLimitHeaders({}),
    errorCategory: 'network_offline',
    redirected: redirectCount > 0,
    redirectCount,
    finalUrl: currentUrl,
    error: 'too_many_redirects'
  };
}

/**
 * 通过 Node https / http（自动兼容 meter-proxy 隧道）或注入 fetchImpl 调用 GitHub REST API POST。
 * 若已缓存 canonical repository API 前缀（如 /repositories/1079825753），自动改写路径避免撞 301。
 */
async function requestGithubApiPostAsync(apiPath, bodyObj, token, options = {}) {
  const apiBase = normalizeApiBaseUrl(options.apiBaseUrl);
  const normalizedPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  const legacyPrefix = `/repos/${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}`;
  let effectivePath = normalizedPath;
  try {
    const baseUrl = new URL(apiBase);
    const cached = canonicalRepoApiPrefixCache.get(baseUrl.origin);
    if (cached && cached.prefix && normalizedPath.toLowerCase().startsWith(legacyPrefix.toLowerCase())) {
      effectivePath = `${cached.prefix}${normalizedPath.slice(legacyPrefix.length)}`;
    }
  } catch { }
  const urlStr = `${apiBase}${effectivePath}`;
  return await requestGithubJsonAsync({
    url: urlStr,
    method: 'POST',
    headers: {
      'Accept': 'application/vnd.github+json',
      'Authorization': `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json; charset=utf-8'
    },
    bodyObj: bodyObj || {},
    tokenToMask: token
  }, options);
}

/**
 * 调用 GET /user 校验 GitHub Access Token 并解析真实用户名。
 */
async function fetchGithubAuthenticatedUserLogin(token, options = {}) {
  const cleanToken = sanitizeGithubToken(token);
  if (!cleanToken) return { ok: false, login: '', error: 'invalid_token' };
  const apiBase = normalizeApiBaseUrl(options.apiBaseUrl);
  const res = await requestGithubJsonAsync({
    url: `${apiBase}/user`,
    method: 'GET',
    headers: {
      'Accept': 'application/vnd.github+json',
      'Authorization': `Bearer ${cleanToken}`,
      'X-GitHub-Api-Version': '2022-11-28'
    },
    tokenToMask: cleanToken
  }, options);
  const login = typeof res?.data?.login === 'string' && GITHUB_LOGIN_RE.test(res.data.login.trim())
    ? res.data.login.trim()
    : '';
  if (res.ok && login) {
    return { ok: true, login, status: res.status };
  }
  return {
    ok: false,
    login: '',
    status: res.status || 0,
    error: redactErrorMessage(res?.data?.message || res?.error || 'user_lookup_failed', cleanToken)
  };
}

function cleanupExpiredBrowserAuthSessions(nowMs = Date.now()) {
  for (const [id, sess] of activeBrowserAuthSessions.entries()) {
    if (!sess) {
      activeBrowserAuthSessions.delete(id);
      continue;
    }
    const isExpired = sess.expiresAt > 0 && nowMs > sess.expiresAt + 60_000;
    const isStaleDone = (sess.status === 'authorized' || sess.status === 'cancelled' || sess.status === 'error' || sess.status === 'expired' || sess.status === 'denied')
      && (nowMs - (sess.updatedAt || sess.startedAt || nowMs)) > 5 * 60_000;
    if (isExpired || isStaleDone) {
      try { sess.child?.kill?.(); } catch { }
      activeBrowserAuthSessions.delete(id);
    }
  }
}

/**
 * 判断当前调用是否处于自动化测试态（支持通过 options.env 覆盖模拟生产/测试环境）。
 */
function isCommunityTestEnv(options = {}) {
  const envObj = (options && options.env) || process.env;
  return String(envObj?.AG_METER_TEST_MODE || '').trim() === '1' || Boolean(envObj?.NODE_TEST_CONTEXT);
}

/**
 * 解析调用方显式注入的自定义 spawn mock（排除真实的 node:child_process.spawn）。
 */
function resolveInjectedSpawn(options = {}) {
  if (!options || typeof options !== 'object') return null;
  if (typeof options.spawn === 'function' && options.spawn !== spawn && options.spawn !== childProcess.spawn) {
    return options.spawn;
  }
  return null;
}

function tryOpenBrowserDirect(url, options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const safeUrl = String(url || '').trim();
  if (!/^https:\/\/github\.com\/login\/device(?:[/?#]|$)/i.test(safeUrl)) {
    return false;
  }
  if (typeof opts.openBrowserFn === 'function') {
    try {
      const r = opts.openBrowserFn(safeUrl);
      return r !== false;
    } catch {
      return false;
    }
  }
  if (opts.autoOpenBrowser !== true) {
    return false;
  }
  const injectedSpawn = resolveInjectedSpawn(opts);
  if (isCommunityTestEnv(opts) && !injectedSpawn) {
    return false;
  }
  const spawnImpl = injectedSpawn || spawn;
  const platform = opts.platform || process.platform;
  try {
    let child = null;
    if (platform === 'win32') {
      child = spawnImpl('rundll32.exe', ['url.dll,FileProtocolHandler', safeUrl], { detached: true, stdio: 'ignore', windowsHide: true });
    } else if (platform === 'darwin') {
      child = spawnImpl('open', [safeUrl], { detached: true, stdio: 'ignore' });
    } else {
      child = spawnImpl('xdg-open', [safeUrl], { detached: true, stdio: 'ignore' });
    }
    if (child) {
      child.on?.('error', () => { });
      child.unref?.();
      return true;
    }
  } catch { }
  return false;
}

function parseDeviceVerificationUri(text) {
  const m = /https:\/\/github\.com\/login\/device[^\s"'<>]*/i.exec(String(text || ''));
  return m ? m[0] : GITHUB_DEVICE_VERIFICATION_URL;
}

/**
 * 引擎 A：使用本机 gh CLI 拉起免密网页授权 (`gh auth login --hostname github.com --git-protocol https --web`)，
 * 全程显式启用 windowsHide: true 零黑框闪烁，解析一次性设备码 XXXX-XXXX 后后台静默等待授权完成。
 */
async function startGhWebBrowserAuthEngine(ghPath, options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const args = ['auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--web'];
  const waitMs = Math.max(800, Math.min(12000, Number(opts.ghCodeWaitMs) || GH_WEB_AUTH_CODE_WAIT_MS));
  const expiresIn = DEFAULT_DEVICE_EXPIRES_SEC;
  const injectedSpawn = resolveInjectedSpawn(opts);
  const hasCustomSpawner = typeof opts.ghWebSpawner === 'function' || Boolean(injectedSpawn);
  const envObj = opts.env || process.env;

  // 测试态未注入自定义 spawner 时，严禁真实拉起宿主机 gh auth login --web 浏览器弹窗
  if (isCommunityTestEnv(opts) && !hasCustomSpawner) {
    return {
      ok: false,
      reason: 'blocked_in_test_mode',
      blockedInTestMode: true,
      message: 'Blocked gh auth login --web launch in test mode without mock spawner'
    };
  }

  let child = null;
  try {
    if (typeof opts.ghWebSpawner === 'function') {
      child = opts.ghWebSpawner(ghPath, args, {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true
      });
    } else {
      const spawnImpl = injectedSpawn || spawn;
      child = spawnImpl(ghPath, args, {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        env: {
          ...envObj,
          GH_NO_UPDATE_NOTIFIER: '1'
        }
      });
    }
  } catch (err) {
    return { ok: false, reason: 'gh_spawn_failed', message: redactErrorMessage(err?.message) };
  }

  if (!child) {
    return { ok: false, reason: 'gh_spawn_failed', message: 'Failed to spawn gh auth login' };
  }

  const sessionId = `ghweb-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  const nowMs = Date.now();
  const session = {
    sessionId,
    engine: 'gh-web',
    status: 'pending',
    userCode: '',
    verificationUri: GITHUB_DEVICE_VERIFICATION_URL,
    intervalSec: 2,
    startedAt: nowMs,
    updatedAt: nowMs,
    expiresAt: nowMs + expiresIn * 1000,
    login: '',
    error: '',
    child,
    stdinPushed: false,
    outputBuf: '',
    optsSnapshot: {
      ghPath,
      ghRunner: opts.ghRunner,
      stateDir: opts.stateDir,
      oauthStorePath: opts.oauthStorePath,
      settingsPath: opts.settingsPath
    }
  };

  let settled = false;
  return await new Promise((resolve) => {
    let waitTimer = null;

    const finishStart = (result) => {
      if (settled) return;
      settled = true;
      if (waitTimer) {
        clearTimeout(waitTimer);
        waitTimer = null;
      }
      resolve(result);
    };

    const handleChunk = (chunk) => {
      const text = String(chunk || '');
      session.outputBuf = (session.outputBuf + text).slice(-8192);
      const codeMatch = DEVICE_USER_CODE_RE.exec(session.outputBuf);
      if (codeMatch && !session.userCode) {
        session.userCode = codeMatch[1].toUpperCase();
        session.verificationUri = parseDeviceVerificationUri(session.outputBuf);
        session.updatedAt = Date.now();
        // 向 gh CLI 写入回车推进其进入轮询等待态（若未设置自动开浏览器，仍由前端打开）
        if (!session.stdinPushed && child.stdin && typeof child.stdin.write === 'function') {
          session.stdinPushed = true;
          try { child.stdin.write('\n'); } catch { }
        }
        activeBrowserAuthSessions.set(sessionId, session);
        const openedInBrowser = tryOpenBrowserDirect(session.verificationUri, opts);
        finishStart({
          ok: true,
          sessionId,
          engine: 'gh-web',
          status: 'pending',
          userCode: session.userCode,
          verificationUri: session.verificationUri,
          expiresIn,
          intervalSec: session.intervalSec,
          openedInBrowser
        });
      }
    };

    child.stdout?.on?.('data', handleChunk);
    child.stderr?.on?.('data', handleChunk);

    child.on?.('error', (err) => {
      session.status = 'error';
      session.error = redactErrorMessage(err?.message || 'gh_web_error');
      session.updatedAt = Date.now();
      finishStart({ ok: false, reason: 'gh_web_error', message: session.error });
    });

    child.on?.('exit', async (code) => {
      session.updatedAt = Date.now();
      if (session.status === 'cancelled') return;
      if (code === 0) {
        clearCommunitySubmitCapabilityCache();
        try {
          const cap = await getCommunitySubmitCapability({
            ...session.optsSnapshot,
            force: true
          });
          session.login = cap.ghLogin || '';
        } catch { }
        session.status = 'authorized';
        finishStart({
          ok: true,
          sessionId,
          engine: 'gh-web',
          status: 'authorized',
          login: session.login,
          userCode: session.userCode,
          verificationUri: session.verificationUri,
          alreadyConnected: !session.userCode
        });
      } else {
        session.status = 'error';
        session.error = redactErrorMessage(session.outputBuf || `gh auth login exited with code ${code}`);
        finishStart({ ok: false, reason: 'gh_web_exited', message: session.error });
      }
    });

    waitTimer = setTimeout(() => {
      if (settled) return;
      try { child.kill?.(); } catch { }
      finishStart({ ok: false, reason: 'gh_web_timeout', message: 'Timed out waiting for gh one-time verification code' });
    }, waitMs);
  });
}

/**
 * 引擎 B：纯 Node 标准 GitHub OAuth Device Flow（零 gh 依赖，兼容代理 meter-proxy）。
 */
async function startDeviceFlowBrowserAuthEngine(options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const oauthBase = normalizeOAuthBaseUrl(opts.oauthBaseUrl);
  const clientId = resolveOAuthClientId(opts);
  const scope = typeof opts.scope === 'string' && opts.scope.trim() ? opts.scope.trim() : COMMUNITY_OAUTH_SCOPE;

  const res = await requestGithubJsonAsync({
    url: `${oauthBase}/login/device/code`,
    method: 'POST',
    headers: {
      'Accept': 'application/json'
    },
    bodyObj: {
      client_id: clientId,
      scope
    },
    formEncoded: true
  }, opts);

  if (!res.ok || !res.data || !res.data.device_code || !res.data.user_code) {
    const detail = redactErrorMessage(
      res?.data?.error_description || res?.data?.error || res?.data?.message || res?.error || 'device_code_request_failed'
    );
    return {
      ok: false,
      engine: 'device-flow',
      fallbackManual: true,
      verificationUri: GITHUB_DEVICE_VERIFICATION_URL,
      reason: res?.data?.error || (res.status === 0 ? 'network_error' : 'device_code_failed'),
      message: detail
    };
  }

  const deviceCode = String(res.data.device_code).trim();
  const userCode = String(res.data.user_code).trim().toUpperCase();
  const verificationUri = typeof res.data.verification_uri === 'string' && res.data.verification_uri.trim()
    ? res.data.verification_uri.trim()
    : GITHUB_DEVICE_VERIFICATION_URL;
  const expiresIn = Math.max(30, Number(res.data.expires_in) || DEFAULT_DEVICE_EXPIRES_SEC);
  const rawInterval = Number(res.data.interval);
  const intervalSec = Number.isFinite(rawInterval) && rawInterval > 0 ? Math.max(0.05, Math.min(30, rawInterval)) : DEFAULT_DEVICE_INTERVAL_SEC;

  const sessionId = `devflow-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  const nowMs = Date.now();
  const session = {
    sessionId,
    engine: 'device-flow',
    status: 'pending',
    clientId,
    scope,
    deviceCode,
    userCode,
    verificationUri,
    intervalSec,
    startedAt: nowMs,
    updatedAt: nowMs,
    expiresAt: nowMs + expiresIn * 1000,
    login: '',
    oauthBaseUrl: oauthBase,
    apiBaseUrl: opts.apiBaseUrl || COMMUNITY_DEFAULT_API_BASE,
    useProxy: opts.useProxy,
    fetchImpl: opts.fetchImpl,
    stateDir: opts.stateDir,
    oauthStorePath: opts.oauthStorePath,
    settingsPath: opts.settingsPath,
    writeSavedOAuthRecord: opts.writeSavedOAuthRecord
  };

  activeBrowserAuthSessions.set(sessionId, session);
  const openedInBrowser = tryOpenBrowserDirect(verificationUri, opts);

  return {
    ok: true,
    sessionId,
    engine: 'device-flow',
    status: 'pending',
    userCode,
    verificationUri,
    expiresIn,
    intervalSec,
    openedInBrowser
  };
}

/**
 * 接口 4：启动浏览器免密一键验证 GitHub（双引擎：本机 gh CLI --web 与纯 Node OAuth Device Flow）。
 */
async function startGithubBrowserAuth(options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  cleanupExpiredBrowserAuthSessions();

  const preferEngine = String(opts.preferEngine || 'auto').trim().toLowerCase();

  // 若未要求强制重连且已经就绪，直接返回已连接状态
  if (opts.force !== true && preferEngine === 'auto') {
    const cap = await getCommunitySubmitCapability({ ...opts, force: false });
    if (cap.ghAuthenticated) {
      return {
        ok: true,
        status: 'authorized',
        engine: 'gh-cli',
        alreadyConnected: true,
        login: cap.ghLogin || '',
        ready: true
      };
    }
    if (cap.oauthAuthenticated) {
      return {
        ok: true,
        status: 'authorized',
        engine: 'device-flow',
        alreadyConnected: true,
        login: cap.oauthLogin || '',
        ready: true
      };
    }
  }

  // 引擎 A：仅在未显式指定 device-flow 且未传入自定义 oauthBaseUrl 时优先尝试本机 gh --web
  const allowGhWeb = preferEngine === 'gh-web'
    || (preferEngine === 'auto' && !opts.oauthBaseUrl);
  if (allowGhWeb) {
    const foundGh = (typeof opts.ghWebSpawner === 'function' || Boolean(resolveInjectedSpawn(opts)))
      ? { found: true, path: opts.ghPath || 'gh' }
      : findGhExecutable(opts);
    if (foundGh.found) {
      const ghRes = await startGhWebBrowserAuthEngine(foundGh.path, opts);
      if (ghRes.ok) return ghRes;
      if (preferEngine === 'gh-web') return ghRes;
    }
  }

  // 引擎 B：纯 Node OAuth Device Flow
  return await startDeviceFlowBrowserAuthEngine(opts);
}

/**
 * 接口 5：轮询浏览器免密一键验证状态；授权完成后自动校验 /user 用户名并安全落盘 community_github_oauth_v1.json (0o600)。
 */
async function pollGithubBrowserAuth(payload = {}, options = {}) {
  const body = (payload && typeof payload === 'object') ? payload : {};
  const opts = (options && typeof options === 'object') ? options : {};
  cleanupExpiredBrowserAuthSessions();

  const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
  if (!sessionId || !activeBrowserAuthSessions.has(sessionId)) {
    return {
      ok: false,
      status: 'not_found',
      reason: 'session_not_found',
      message: 'Verification session not found or expired'
    };
  }

  const session = activeBrowserAuthSessions.get(sessionId);
  const nowMs = Date.now();
  if (session.status === 'cancelled') {
    activeBrowserAuthSessions.delete(sessionId);
    return { ok: true, sessionId, engine: session.engine, status: 'cancelled' };
  }
  if (session.expiresAt > 0 && nowMs > session.expiresAt) {
    try { session.child?.kill?.(); } catch { }
    session.status = 'expired';
    activeBrowserAuthSessions.delete(sessionId);
    return { ok: true, sessionId, engine: session.engine, status: 'expired' };
  }

  // 引擎 A：gh-web 轮询
  if (session.engine === 'gh-web') {
    if (session.status === 'authorized') {
      const login = session.login || '';
      activeBrowserAuthSessions.delete(sessionId);
      return {
        ok: true,
        sessionId,
        engine: 'gh-web',
        status: 'authorized',
        login,
        ghAuthenticated: true,
        ready: true
      };
    }
    if (session.status === 'error') {
      const msg = session.error || 'gh_web_failed';
      activeBrowserAuthSessions.delete(sessionId);
      return {
        ok: false,
        sessionId,
        engine: 'gh-web',
        status: 'error',
        reason: 'gh_web_failed',
        message: msg
      };
    }
    return {
      ok: true,
      sessionId,
      engine: 'gh-web',
      status: 'pending',
      userCode: session.userCode,
      verificationUri: session.verificationUri,
      intervalSec: session.intervalSec
    };
  }

  // 引擎 B：纯 Node OAuth Device Flow 轮询
  const mergedOpts = {
    ...opts,
    oauthBaseUrl: opts.oauthBaseUrl || session.oauthBaseUrl,
    apiBaseUrl: opts.apiBaseUrl || session.apiBaseUrl,
    useProxy: opts.useProxy !== undefined ? opts.useProxy : session.useProxy,
    fetchImpl: opts.fetchImpl || session.fetchImpl,
    stateDir: opts.stateDir || session.stateDir,
    oauthStorePath: opts.oauthStorePath || session.oauthStorePath,
    settingsPath: opts.settingsPath || session.settingsPath,
    writeSavedOAuthRecord: opts.writeSavedOAuthRecord || session.writeSavedOAuthRecord
  };

  const tokenRes = await requestGithubJsonAsync({
    url: `${normalizeOAuthBaseUrl(mergedOpts.oauthBaseUrl)}/login/oauth/access_token`,
    method: 'POST',
    headers: {
      'Accept': 'application/json'
    },
    bodyObj: {
      client_id: session.clientId,
      device_code: session.deviceCode,
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code'
    },
    formEncoded: true
  }, mergedOpts);

  if (!tokenRes.ok && tokenRes.status === 0) {
    return {
      ok: false,
      sessionId,
      engine: 'device-flow',
      status: 'network_error',
      reason: 'network_error',
      message: tokenRes.error || 'Network error while polling GitHub',
      intervalSec: session.intervalSec
    };
  }

  const data = tokenRes.data || {};
  const errCode = typeof data.error === 'string' ? data.error.trim() : '';

  if (errCode === 'authorization_pending') {
    session.updatedAt = Date.now();
    return {
      ok: true,
      sessionId,
      engine: 'device-flow',
      status: 'pending',
      userCode: session.userCode,
      verificationUri: session.verificationUri,
      intervalSec: session.intervalSec
    };
  }

  if (errCode === 'slow_down') {
    const nextInterval = Number.isFinite(Number(data.interval)) && Number(data.interval) > 0
      ? Number(data.interval)
      : session.intervalSec + 5;
    session.intervalSec = Math.min(30, nextInterval);
    session.updatedAt = Date.now();
    return {
      ok: true,
      sessionId,
      engine: 'device-flow',
      status: 'pending',
      slowDown: true,
      userCode: session.userCode,
      verificationUri: session.verificationUri,
      intervalSec: session.intervalSec
    };
  }

  if (errCode === 'expired_token') {
    session.status = 'expired';
    activeBrowserAuthSessions.delete(sessionId);
    return { ok: true, sessionId, engine: 'device-flow', status: 'expired' };
  }

  if (errCode === 'access_denied') {
    session.status = 'denied';
    activeBrowserAuthSessions.delete(sessionId);
    return { ok: true, sessionId, engine: 'device-flow', status: 'denied' };
  }

  const accessToken = sanitizeGithubToken(data.access_token);
  if (!accessToken) {
    const detail = redactErrorMessage(data.error_description || errCode || tokenRes.error || 'oauth_token_missing');
    session.status = 'error';
    activeBrowserAuthSessions.delete(sessionId);
    return {
      ok: false,
      sessionId,
      engine: 'device-flow',
      status: 'error',
      reason: errCode || 'oauth_error',
      message: detail
    };
  }

  // 通过 /user 校验获取真实 GitHub 登录用户名
  const userRes = await fetchGithubAuthenticatedUserLogin(accessToken, mergedOpts);
  const login = userRes.ok ? userRes.login : '';
  const scope = typeof data.scope === 'string' && data.scope.trim() ? data.scope.trim() : session.scope;
  const tokenType = typeof data.token_type === 'string' && data.token_type.trim() ? data.token_type.trim() : 'bearer';

  const saveRes = writeSavedOAuthRecord({
    token: accessToken,
    login,
    scope,
    tokenType,
    source: 'device-flow',
    updatedAt: new Date().toISOString()
  }, mergedOpts);

  if (!saveRes.ok) {
    session.status = 'error';
    activeBrowserAuthSessions.delete(sessionId);
    return {
      ok: false,
      sessionId,
      engine: 'device-flow',
      status: 'error',
      reason: saveRes.reason || 'save_oauth_failed',
      message: saveRes.message || 'Failed to persist local GitHub OAuth credential'
    };
  }

  session.status = 'authorized';
  session.login = login;
  activeBrowserAuthSessions.delete(sessionId);
  clearCommunitySubmitCapabilityCache();

  return {
    ok: true,
    sessionId,
    engine: 'device-flow',
    status: 'authorized',
    login,
    scope,
    oauthAuthenticated: true,
    ready: true
  };
}

/**
 * 接口 6：取消进行中的浏览器免密验证会话并清理子进程。
 */
function cancelGithubBrowserAuth(payload = {}) {
  const sessionId = typeof payload === 'string'
    ? payload.trim()
    : (typeof payload?.sessionId === 'string' ? payload.sessionId.trim() : '');
  if (sessionId) {
    const sess = activeBrowserAuthSessions.get(sessionId);
    if (sess) {
      sess.status = 'cancelled';
      try { sess.child?.kill?.(); } catch { }
      activeBrowserAuthSessions.delete(sessionId);
      return { ok: true, cancelled: true, sessionId };
    }
    return { ok: true, cancelled: false, sessionId };
  }
  let count = 0;
  for (const [id, sess] of activeBrowserAuthSessions.entries()) {
    sess.status = 'cancelled';
    try { sess.child?.kill?.(); } catch { }
    activeBrowserAuthSessions.delete(id);
    count += 1;
  }
  return { ok: true, cancelled: count > 0, count };
}

/**
 * 接口 7：断开本地浏览器 OAuth 连接（可选同步清理已保存 PAT）。
 */
function disconnectGithubBrowserAuth(options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  cancelGithubBrowserAuth();
  clearSavedOAuthRecord(opts);
  if (opts.clearPat !== false && typeof opts.writeSavedToken === 'function') {
    try { opts.writeSavedToken(''); } catch { }
  }
  clearCommunitySubmitCapabilityCache();
  return { ok: true, disconnected: true };
}

function classifyGithubApiError(res, tokenToMask = '') {
  const status = Number(res?.status || 0);
  const apiMsg = typeof res?.data?.message === 'string' ? res.data.message : '';
  const firstSubErr = Array.isArray(res?.data?.errors) && res.data.errors[0]
    ? (res.data.errors[0].message || res.data.errors[0].code || '')
    : '';
  const detail = redactErrorMessage([apiMsg, firstSubErr, res?.error].filter(Boolean).join(' · '), tokenToMask);
  const rateLimit = res?.rateLimit || parseGithubRateLimitHeaders(res?.headers);
  const errorCategory = res?.errorCategory || classifyGithubErrorCategory(res, Boolean(tokenToMask));

  if (errorCategory === 'auth_expired' || status === 401) {
    return { reason: 'auth_failed', errorCategory: 'auth_expired', rateLimit, message: detail || 'GitHub token authentication failed' };
  }
  if (errorCategory === 'rate_limited') {
    return { reason: 'rate_limited_or_forbidden', errorCategory: 'rate_limited', rateLimit, message: detail || 'GitHub API rate limit exceeded' };
  }
  if (status === 403 || status === 429) {
    return { reason: 'rate_limited_or_forbidden', errorCategory, rateLimit, message: detail || 'GitHub API permission denied or rate limited' };
  }
  if (status === 422) return { reason: 'validation_failed', errorCategory: null, rateLimit, message: detail || 'GitHub rejected the submission parameters' };
  if (status === 404) return { reason: 'not_found', errorCategory: null, rateLimit, message: detail || 'Target repository or branch was not found' };
  if (errorCategory === 'network_offline' || status === 0) {
    return { reason: 'network_error', errorCategory: 'network_offline', rateLimit, message: detail || 'Network request to GitHub failed' };
  }
  return { reason: 'api_error', errorCategory, rateLimit, message: detail || `GitHub API returned HTTP ${status}` };
}

function createTempMarkdownFile(prefix, content, options = {}) {
  const tmpDir = typeof options.tmpDir === 'string' && options.tmpDir.trim()
    ? options.tmpDir.trim()
    : os.tmpdir();
  fs.mkdirSync(tmpDir, { recursive: true });
  const rand = crypto.randomBytes(8).toString('hex');
  const filePath = path.join(tmpDir, `${prefix}-${process.pid}-${Date.now()}-${rand}.md`);
  fs.writeFileSync(filePath, String(content || ''), { encoding: 'utf8', mode: 0o600 });
  return filePath;
}

function removeFileQuietly(filePath) {
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch { }
}

function extractCreatedUrl(output, kind) {
  const text = String(output || '');
  const seg = kind === 'pr' ? 'pull' : 'issues';
  const exactRe = new RegExp(`https://github\\.com/${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}/${seg}/(\\d+)`, 'i');
  const m1 = exactRe.exec(text);
  if (m1) {
    return {
      url: m1[0],
      number: Number(m1[1])
    };
  }
  const genericRe = new RegExp(`https://github\\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/${seg}/(\\d+)`, 'i');
  const m2 = genericRe.exec(text);
  if (m2) {
    return {
      url: m2[0],
      number: Number(m2[1])
    };
  }
  return null;
}

function maybePersistToken(payload, options) {
  if (!options || typeof options.writeSavedToken !== 'function') return;
  if (payload?.clearSavedToken === true) {
    try { options.writeSavedToken(''); } catch { }
    return;
  }
  if (payload?.saveToken === true) {
    const clean = sanitizeGithubToken(payload?.githubToken);
    if (clean) {
      try { options.writeSavedToken(clean); } catch { }
    }
  }
}

/**
 * 接口 2：插件内直接提交 GitHub Issue（支持 minimalTitleOnly 仅标题空正文直创；优先 githubToken / 本地 OAuth / PAT -> 其次本机 gh CLI -> 兜底返回 fallbackWeb）。
 */
async function submitCommunityIssue(payload = {}, options = {}) {
  const bodyObj = (payload && typeof payload === 'object') ? payload : {};
  const opts = (options && typeof options === 'object') ? options : {};

  const minimalTitleOnly = bodyObj.minimalTitleOnly === true;
  const titleMinLen = minimalTitleOnly ? TITLE_MINIMAL_MIN_LEN : TITLE_MIN_LEN;
  const titleCheck = formatIssueTitle(bodyObj.title, bodyObj.category, { minLen: titleMinLen });
  if (!titleCheck.ok) {
    return {
      ok: false,
      fallbackWeb: false,
      reason: 'invalid_title',
      message: `Title must be between ${titleMinLen} and ${TITLE_MAX_LEN} characters.`
    };
  }

  const trimmedBody = String(bodyObj.body == null ? '' : bodyObj.body).trim();
  const requireBody = bodyObj.requireBody === true && !minimalTitleOnly && bodyObj.allowEmptyBody !== true;
  if ((requireBody && trimmedBody.length < BODY_MIN_LEN) || trimmedBody.length > BODY_MAX_LEN) {
    return {
      ok: false,
      fallbackWeb: false,
      reason: 'invalid_body',
      message: requireBody
        ? `Body must be between ${BODY_MIN_LEN} and ${BODY_MAX_LEN} characters.`
        : `Body must be ${BODY_MAX_LEN} characters or fewer.`
    };
  }

  const finalTitle = titleCheck.title;
  let finalBody;
  if (!trimmedBody) {
    finalBody = bodyObj.includeEnv === true
      ? buildSanitizedEnvSignature(bodyObj.runtimeMeta || {})
      : '';
  } else {
    finalBody = bodyObj.includeEnv === false
      ? trimmedBody
      : appendEnvSignatureIfMissing(trimmedBody, bodyObj.runtimeMeta || {});
  }

  maybePersistToken(bodyObj, opts);

  const explicitToken = sanitizeGithubToken(bodyObj.githubToken);
  const oauthRecord = explicitToken ? null : readSavedOAuthRecord(opts);
  const oauthToken = oauthRecord?.token || '';
  const savedPatToken = (explicitToken || oauthToken) ? '' : readSavedTokenSafely(opts);
  const effectiveToken = explicitToken || oauthToken || savedPatToken;
  const authSource = explicitToken ? 'pat' : (oauthToken ? 'oauth-browser' : (savedPatToken ? 'pat' : ''));

  if (effectiveToken) {
    const apiRes = await requestGithubApiPostAsync(
      `/repos/${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}/issues`,
      { title: finalTitle, body: finalBody },
      effectiveToken,
      opts
    );
    if (apiRes.ok && apiRes.data && apiRes.data.html_url) {
      const createdNum = Number(apiRes.data.number) || null;
      const createdUrl = String(apiRes.data.html_url);
      const nowIso = new Date().toISOString();
      const resolvedAuthor = String(apiRes.data?.user?.login || oauthRecord?.login || '').trim();
      const resolvedAssoc = String(
        apiRes.data?.author_association
        || (resolvedAuthor && resolvedAuthor.toLowerCase() === COMMUNITY_REPO_OWNER.toLowerCase() ? 'OWNER' : 'NONE')
      ).trim();
      const createdThreadRecord = createdNum ? normalizeLoungeThreadRecord({
        ...apiRes.data,
        number: createdNum,
        kind: 'issue',
        state: apiRes.data.state || 'open',
        title: finalTitle,
        body: finalBody,
        html_url: createdUrl,
        author_association: resolvedAssoc,
        created_at: apiRes.data.created_at || nowIso,
        updated_at: apiRes.data.updated_at || apiRes.data.created_at || nowIso,
        ...(resolvedAuthor ? { user: { ...(apiRes.data.user || {}), login: resolvedAuthor } } : {})
      }) : null;
      upsertCreatedThreadIntoSnapshots(createdThreadRecord, opts);
      return {
        ok: true,
        channel: 'github-api',
        authSource,
        number: createdNum,
        url: createdUrl,
        title: finalTitle,
        issueNumber: createdNum,
        issueUrl: createdUrl,
        finalTitle,
        author: resolvedAuthor || createdThreadRecord?.author || '',
        body: finalBody,
        thread: createdThreadRecord
      };
    }
    const errInfo = classifyGithubApiError(apiRes, effectiveToken);
    return {
      ok: false,
      fallbackWeb: true,
      channel: 'github-api',
      authSource,
      reason: errInfo.reason,
      message: errInfo.message,
      status: apiRes.status || 0
    };
  }

  const cap = await getCommunitySubmitCapability({
    ...opts,
    force: opts.forceGhDetect === true
  });
  if (!cap.ghAvailable || !cap.ghAuthenticated) {
    return {
      ok: false,
      fallbackWeb: true,
      reason: cap.ghAvailable ? 'gh_not_authenticated' : 'gh_unavailable',
      message: cap.ghAvailable
        ? 'GitHub CLI is installed but not logged in.'
        : 'Neither GitHub CLI login nor a personal access token is available.'
    };
  }

  let tmpBodyPath = null;
  try {
    tmpBodyPath = createTempMarkdownFile('acv-issue-body', finalBody, opts);
    const foundGh = typeof opts.ghRunner === 'function' ? { path: 'gh' } : findGhExecutable(opts);
    const args = [
      'issue',
      'create',
      '--repo',
      COMMUNITY_REPO_FULL,
      '--title',
      finalTitle,
      '--body-file',
      tmpBodyPath
    ];
    const execRes = await runGhExecAsync(args, {
      ...opts,
      resolvedGhPath: foundGh.path || undefined,
      timeoutMs: opts.submitTimeoutMs ?? GH_SUBMIT_TIMEOUT_MS
    });
    if (execRes.ok) {
      const parsed = extractCreatedUrl(`${execRes.stdout}\n${execRes.stderr}`, 'issue');
      if (parsed) {
        const nowIso = new Date().toISOString();
        const ghLogin = String(cap.ghLogin || '').trim();
        const createdThreadRecord = normalizeLoungeThreadRecord({
          number: parsed.number,
          kind: 'issue',
          state: 'open',
          title: finalTitle,
          body: finalBody,
          ...(ghLogin ? { author: ghLogin } : {}),
          authorAssociation: ghLogin.toLowerCase() === COMMUNITY_REPO_OWNER.toLowerCase() ? 'OWNER' : 'NONE',
          labels: [],
          comments: 0,
          reactions: { total_count: 0 },
          created_at: nowIso,
          updated_at: nowIso,
          html_url: parsed.url
        });
        upsertCreatedThreadIntoSnapshots(createdThreadRecord, opts);
        return {
          ok: true,
          channel: 'gh-cli',
          number: parsed.number,
          url: parsed.url,
          title: finalTitle,
          issueNumber: parsed.number,
          issueUrl: parsed.url,
          finalTitle,
          author: ghLogin || createdThreadRecord?.author || '',
          body: finalBody,
          thread: createdThreadRecord
        };
      }
      return {
        ok: false,
        fallbackWeb: true,
        channel: 'gh-cli',
        reason: 'gh_parse_url_failed',
        message: redactErrorMessage(execRes.stdout || execRes.stderr || 'Unable to parse created Issue URL')
      };
    }
    return {
      ok: false,
      fallbackWeb: true,
      channel: 'gh-cli',
      reason: 'gh_submit_failed',
      message: redactErrorMessage(execRes.stderr || execRes.stdout || 'gh issue create failed')
    };
  } catch (err) {
    return {
      ok: false,
      fallbackWeb: true,
      channel: 'gh-cli',
      reason: 'gh_submit_exception',
      message: redactErrorMessage(err?.message || 'gh issue create failed')
    };
  } finally {
    removeFileQuietly(tmpBodyPath);
  }
}

/**
 * 接口 3：插件内直接提交 GitHub Pull Request（自动校验 head/base、补齐 - [x] 清单与脱敏环境签名）。
 */
async function submitCommunityPr(payload = {}, options = {}) {
  const bodyObj = (payload && typeof payload === 'object') ? payload : {};
  const opts = (options && typeof options === 'object') ? options : {};

  const normalizedTitle = String(bodyObj.title || '').replace(/[\r\n\0]+/g, ' ').trim();
  if (normalizedTitle.length < TITLE_MIN_LEN || normalizedTitle.length > TITLE_MAX_LEN) {
    return {
      ok: false,
      fallbackWeb: false,
      reason: 'invalid_title',
      message: `PR title must be between ${TITLE_MIN_LEN} and ${TITLE_MAX_LEN} characters.`
    };
  }

  const headCheck = validatePrHeadSpec(bodyObj.head);
  if (!headCheck.ok) {
    return {
      ok: false,
      fallbackWeb: false,
      reason: 'invalid_head',
      message: 'PR head branch must use format <github-user>:<branch> without leading dashes or invalid characters.'
    };
  }

  const baseCheck = validatePrBaseSpec(bodyObj.base);
  if (!baseCheck.ok) {
    return {
      ok: false,
      fallbackWeb: false,
      reason: 'invalid_base',
      message: 'Invalid base branch name.'
    };
  }

  const trimmedBody = String(bodyObj.body || '').trim();
  if (trimmedBody.length < BODY_MIN_LEN || trimmedBody.length > BODY_MAX_LEN) {
    return {
      ok: false,
      fallbackWeb: false,
      reason: 'invalid_body',
      message: `PR description must be between ${BODY_MIN_LEN} and ${BODY_MAX_LEN} characters.`
    };
  }

  const checklistConfirmed = bodyObj.checklistConfirmed !== false && bodyObj.appendChecklist !== false;
  const bodyWithChecklist = ensurePrChecklistInBody(trimmedBody, checklistConfirmed);
  const finalBody = appendEnvSignatureIfMissing(bodyWithChecklist, bodyObj.runtimeMeta || {});
  const finalTitle = normalizedTitle;
  const safeHead = headCheck.head;
  const safeBase = baseCheck.base;

  maybePersistToken(bodyObj, opts);

  const explicitToken = sanitizeGithubToken(bodyObj.githubToken);
  const oauthRecord = explicitToken ? null : readSavedOAuthRecord(opts);
  const oauthToken = oauthRecord?.token || '';
  const savedPatToken = (explicitToken || oauthToken) ? '' : readSavedTokenSafely(opts);
  const effectiveToken = explicitToken || oauthToken || savedPatToken;
  const authSource = explicitToken ? 'pat' : (oauthToken ? 'oauth-browser' : (savedPatToken ? 'pat' : ''));

  if (effectiveToken) {
    const apiRes = await requestGithubApiPostAsync(
      `/repos/${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}/pulls`,
      {
        title: finalTitle,
        head: safeHead,
        base: safeBase,
        body: finalBody
      },
      effectiveToken,
      opts
    );
    if (apiRes.ok && apiRes.data && apiRes.data.html_url) {
      const createdNum = Number(apiRes.data.number) || null;
      const createdUrl = String(apiRes.data.html_url);
      const nowIso = new Date().toISOString();
      const resolvedAuthor = String(apiRes.data?.user?.login || oauthRecord?.login || '').trim();
      const resolvedAssoc = String(
        apiRes.data?.author_association
        || (resolvedAuthor && resolvedAuthor.toLowerCase() === COMMUNITY_REPO_OWNER.toLowerCase() ? 'OWNER' : 'NONE')
      ).trim();
      const prMeta = {
        isPr: true,
        draft: Boolean(apiRes.data.draft),
        merged: Boolean(apiRes.data.merged || apiRes.data.merged_at),
        mergedAt: apiRes.data.merged_at || null,
        headLabel: String(apiRes.data.head?.label || safeHead),
        baseRef: String(apiRes.data.base?.ref || safeBase),
        additions: apiRes.data.additions,
        deletions: apiRes.data.deletions,
        changedFiles: apiRes.data.changed_files,
        mergeableState: apiRes.data.mergeable_state
      };
      const createdThreadRecord = createdNum ? normalizeLoungeThreadRecord({
        ...apiRes.data,
        number: createdNum,
        kind: 'pr',
        state: apiRes.data.state || 'open',
        title: finalTitle,
        body: finalBody,
        html_url: createdUrl,
        author_association: resolvedAssoc,
        created_at: apiRes.data.created_at || nowIso,
        updated_at: apiRes.data.updated_at || apiRes.data.created_at || nowIso,
        ...(resolvedAuthor ? { user: { ...(apiRes.data.user || {}), login: resolvedAuthor } } : {})
      }, prMeta) : null;
      upsertCreatedThreadIntoSnapshots(createdThreadRecord, opts);
      return {
        ok: true,
        channel: 'github-api',
        authSource,
        number: createdNum,
        url: createdUrl,
        title: finalTitle,
        prNumber: createdNum,
        prUrl: createdUrl,
        finalTitle,
        author: resolvedAuthor || createdThreadRecord?.author || '',
        body: finalBody,
        thread: createdThreadRecord
      };
    }
    const errInfo = classifyGithubApiError(apiRes, effectiveToken);
    return {
      ok: false,
      fallbackWeb: true,
      channel: 'github-api',
      authSource,
      reason: errInfo.reason,
      message: errInfo.message,
      status: apiRes.status || 0
    };
  }

  const cap = await getCommunitySubmitCapability({
    ...opts,
    force: opts.forceGhDetect === true
  });
  if (!cap.ghAvailable || !cap.ghAuthenticated) {
    return {
      ok: false,
      fallbackWeb: true,
      reason: cap.ghAvailable ? 'gh_not_authenticated' : 'gh_unavailable',
      message: cap.ghAvailable
        ? 'GitHub CLI is installed but not logged in.'
        : 'Neither GitHub CLI login nor a personal access token is available.'
    };
  }

  let tmpBodyPath = null;
  try {
    tmpBodyPath = createTempMarkdownFile('acv-pr-body', finalBody, opts);
    const foundGh = typeof opts.ghRunner === 'function' ? { path: 'gh' } : findGhExecutable(opts);
    const args = [
      'pr',
      'create',
      '--repo',
      COMMUNITY_REPO_FULL,
      '--base',
      safeBase,
      '--head',
      safeHead,
      '--title',
      finalTitle,
      '--body-file',
      tmpBodyPath
    ];
    const execRes = await runGhExecAsync(args, {
      ...opts,
      resolvedGhPath: foundGh.path || undefined,
      timeoutMs: opts.submitTimeoutMs ?? GH_SUBMIT_TIMEOUT_MS
    });
    if (execRes.ok) {
      const parsed = extractCreatedUrl(`${execRes.stdout}\n${execRes.stderr}`, 'pr');
      if (parsed) {
        const nowIso = new Date().toISOString();
        const ghLogin = String(cap.ghLogin || '').trim();
        const prMeta = {
          isPr: true,
          draft: false,
          merged: false,
          mergedAt: null,
          headLabel: safeHead,
          baseRef: safeBase
        };
        const createdThreadRecord = normalizeLoungeThreadRecord({
          number: parsed.number,
          kind: 'pr',
          state: 'open',
          title: finalTitle,
          body: finalBody,
          ...(ghLogin ? { author: ghLogin } : {}),
          authorAssociation: ghLogin.toLowerCase() === COMMUNITY_REPO_OWNER.toLowerCase() ? 'OWNER' : 'NONE',
          labels: [],
          comments: 0,
          reactions: { total_count: 0 },
          created_at: nowIso,
          updated_at: nowIso,
          html_url: parsed.url
        }, prMeta);
        upsertCreatedThreadIntoSnapshots(createdThreadRecord, opts);
        return {
          ok: true,
          channel: 'gh-cli',
          number: parsed.number,
          url: parsed.url,
          title: finalTitle,
          prNumber: parsed.number,
          prUrl: parsed.url,
          finalTitle,
          author: ghLogin || createdThreadRecord?.author || '',
          body: finalBody,
          thread: createdThreadRecord
        };
      }
      return {
        ok: false,
        fallbackWeb: true,
        channel: 'gh-cli',
        reason: 'gh_parse_url_failed',
        message: redactErrorMessage(execRes.stdout || execRes.stderr || 'Unable to parse created PR URL')
      };
    }
    return {
      ok: false,
      fallbackWeb: true,
      channel: 'gh-cli',
      reason: 'gh_submit_failed',
      message: redactErrorMessage(execRes.stderr || execRes.stdout || 'gh pr create failed')
    };
  } catch (err) {
    return {
      ok: false,
      fallbackWeb: true,
      channel: 'gh-cli',
      reason: 'gh_submit_exception',
      message: redactErrorMessage(err?.message || 'gh pr create failed')
    };
  } finally {
    removeFileQuietly(tmpBodyPath);
  }
}

/**
 * 校验 1..999999 范围内的正整数 Issue / PR 编号。
 * @param {unknown} raw
 * @returns {number|null}
 */
function parsePositiveIssueNumber(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 1 || num > 999999) return null;
  return num;
}

/**
 * 校验并规范化固定仓库下的 Issue / PR 链接。
 */
function sanitizeRepoThreadHtmlUrl(rawUrl, threadNumber, isPr = false) {
  const safeNum = parsePositiveIssueNumber(threadNumber) || COMMUNITY_LOUNGE_ISSUE_NUMBER;
  const raw = String(rawUrl || '').trim();
  if (raw) {
    try {
      const u = new URL(raw);
      if (u.protocol === 'https:' && u.hostname === 'github.com') {
        const m = /^\/([^/]+)\/([^/]+)\/(issues|pull)\//i.exec(u.pathname);
        if (
          m
          && COMMUNITY_REPO_KNOWN_OWNERS.has(String(m[1]).toLowerCase())
          && String(m[2]).toLowerCase() === COMMUNITY_REPO_NAME.toLowerCase()
        ) {
          return u.href;
        }
      }
    } catch { }
  }
  return `${COMMUNITY_REPO_URL}/${isPr ? 'pull' : 'issues'}/${safeNum}`;
}

/**
 * 校验并规范化安全的 GitHub 头像与评论跳转链接（支持全仓库任意 Issue / PR 楼层）。
 */
function sanitizeLoungeAvatarUrl(rawUrl) {
  const raw = String(rawUrl || '').trim();
  if (!raw) return '';
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:') return '';
    if (u.hostname === 'avatars.githubusercontent.com' || u.hostname === 'github.com') {
      return u.href;
    }
  } catch { }
  return '';
}

function sanitizeLoungeCommentHtmlUrl(rawUrl, commentId, threadNumber = COMMUNITY_LOUNGE_ISSUE_NUMBER) {
  const safeNum = parsePositiveIssueNumber(threadNumber) || COMMUNITY_LOUNGE_ISSUE_NUMBER;
  const raw = String(rawUrl || '').trim();
  if (raw) {
    try {
      const u = new URL(raw);
      if (u.protocol === 'https:' && u.hostname === 'github.com') {
        const m = /^\/([^/]+)\/([^/]+)\/(issues|pull)\//i.exec(u.pathname);
        if (
          m
          && COMMUNITY_REPO_KNOWN_OWNERS.has(String(m[1]).toLowerCase())
          && String(m[2]).toLowerCase() === COMMUNITY_REPO_NAME.toLowerCase()
        ) {
          return u.href;
        }
      }
    } catch { }
  }
  const baseUrl = `${COMMUNITY_REPO_URL}/issues/${safeNum}`;
  return commentId > 0
    ? `${baseUrl}#issuecomment-${commentId}`
    : baseUrl;
}

/**
 * 从跨帖评论的 issue_url 或 html_url 中解析出所属 Issue / PR 编号。
 */
function extractThreadNumberFromComment(item, fallbackNumber = null) {
  if (item && typeof item === 'object') {
    const explicit = parsePositiveIssueNumber(item.threadNumber);
    if (explicit) return explicit;
    const issueUrl = String(item.issue_url || '').trim();
    const issueMatch = /\/issues\/(\d+)(?:[/?#]|$)/i.exec(issueUrl);
    if (issueMatch) {
      const parsed = parsePositiveIssueNumber(issueMatch[1]);
      if (parsed) return parsed;
    }
    const htmlUrl = String(item.html_url || '').trim();
    const htmlMatch = /\/(?:issues|pull)\/(\d+)(?:[/?#]|$)/i.exec(htmlUrl);
    if (htmlMatch) {
      const parsed = parsePositiveIssueNumber(htmlMatch[1]);
      if (parsed) return parsed;
    }
  }
  return parsePositiveIssueNumber(fallbackNumber);
}

/**
 * 归一化 GitHub Issue / PR 主楼或评论楼层的分项 Reactions 计数明细。
 */
function normalizeGithubReactions(rawReactions) {
  const r = (rawReactions && typeof rawReactions === 'object') ? rawReactions : {};
  const plusOne = Math.max(0, Number(r['+1'] ?? r.plusOne ?? 0) || 0);
  const heart = Math.max(0, Number(r.heart ?? 0) || 0);
  const hooray = Math.max(0, Number(r.hooray ?? 0) || 0);
  const rocket = Math.max(0, Number(r.rocket ?? 0) || 0);
  const eyes = Math.max(0, Number(r.eyes ?? 0) || 0);
  const laugh = Math.max(0, Number(r.laugh ?? 0) || 0);
  const minusOne = Math.max(0, Number(r['-1'] ?? 0) || 0);
  const confused = Math.max(0, Number(r.confused ?? 0) || 0);
  const sumKnown = plusOne + heart + hooray + rocket + eyes + laugh + minusOne + confused;
  const rawTotal = Number(r.total_count ?? r.total);
  const total = Number.isFinite(rawTotal) && rawTotal >= 0
    ? Math.max(rawTotal, sumKnown)
    : sumKnown;
  return {
    plusOne,
    heart,
    hooray,
    rocket,
    eyes,
    laugh,
    total
  };
}

function countGithubCommentReactions(reactions) {
  return normalizeGithubReactions(reactions).total;
}

function normalizeLoungeCommentRecord(item, fallbackFloor = null, fallbackThreadNumber = null) {
  if (!item || typeof item !== 'object') return null;
  const commentId = Number(item.id) || 0;
  if (commentId <= 0) return null;
  const threadNumber = extractThreadNumberFromComment(item, fallbackThreadNumber);
  const rawLogin = typeof item.user?.login === 'string' ? item.user.login.trim() : '';
  const author = rawLogin ? rawLogin.replace(/[^\w.-]/g, '').slice(0, 64) || 'github_user' : 'github_user';
  const createdMs = Number.isFinite(Date.parse(item.created_at)) ? Date.parse(item.created_at) : Date.now();
  const createdAt = typeof item.created_at === 'string' && item.created_at.trim()
    ? item.created_at.trim()
    : new Date(createdMs).toISOString();
  const body = String(item.body == null ? '' : item.body)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .slice(0, 4000);
  const authorAssociation = String(item.author_association || 'NONE').trim().toUpperCase() || 'NONE';
  const reactions = normalizeGithubReactions(item.reactions);
  return {
    id: `gh-${commentId}`,
    commentId,
    ...(threadNumber ? { threadNumber } : {}),
    ...(Number.isInteger(fallbackFloor) && fallbackFloor > 0 ? { floor: fallbackFloor } : {}),
    author,
    avatarUrl: sanitizeLoungeAvatarUrl(item.user?.avatar_url),
    authorAssociation,
    createdAt,
    createdMs,
    body,
    htmlUrl: sanitizeLoungeCommentHtmlUrl(item.html_url, commentId, threadNumber || COMMUNITY_LOUNGE_ISSUE_NUMBER),
    reactions,
    reactionsCount: reactions.total
  };
}

/**
 * 归一化单个 GitHub Issue 或 Pull Request 话题条目（统一供 index 列表与 thread 主楼复用）。
 */
function normalizeLoungeThreadRecord(item, prMeta = null) {
  if (!item || typeof item !== 'object') return null;
  const num = parsePositiveIssueNumber(item.number);
  if (!num) return null;
  const isPr = Boolean(item.pull_request || prMeta?.isPr || item.kind === 'pr');
  const mergedAt = isPr
    ? (prMeta?.mergedAt || item.merged_at || item.mergedAt || item.pull_request?.merged_at || null)
    : null;
  const isMerged = isPr && Boolean(prMeta?.merged || mergedAt || item.merged);
  const isDraft = isPr && !isMerged && Boolean(
    prMeta && prMeta.draft !== undefined ? prMeta.draft : item.draft
  );
  const rawState = (item.rawState === 'closed' || item.state === 'closed' || isMerged) ? 'closed' : 'open';
  const state = isMerged ? 'merged' : (isDraft ? 'draft' : rawState);
  const rawLogin = typeof item.author === 'string' && item.author.trim()
    ? item.author.trim()
    : (typeof item.user?.login === 'string' ? item.user.login.trim() : '');
  const author = rawLogin ? rawLogin.replace(/[^\w.-]/g, '').slice(0, 64) || 'github-user' : 'github-user';
  const body = String(item.body == null ? '' : item.body)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .slice(0, 20000);
  const createdSrc = item.created_at || item.createdAt || '';
  const createdMs = Number.isFinite(Date.parse(createdSrc))
    ? Date.parse(createdSrc)
    : (Number.isFinite(Number(item.createdMs)) ? Number(item.createdMs) : Date.now());
  const createdAt = typeof createdSrc === 'string' && createdSrc.trim() ? createdSrc.trim() : '';
  const updatedSrc = item.updated_at || item.updatedAt || createdSrc || '';
  const updatedMs = Number.isFinite(Date.parse(updatedSrc))
    ? Date.parse(updatedSrc)
    : (Number.isFinite(Number(item.updatedMs)) ? Number(item.updatedMs) : createdMs);
  const updatedAt = typeof updatedSrc === 'string' && updatedSrc.trim() ? updatedSrc.trim() : '';
  const labels = Array.isArray(item.labels)
    ? item.labels.map((l) => ({
      name: String(typeof l === 'string' ? l : (l?.name || '')).trim(),
      color: String(typeof l === 'object' && l?.color ? l.color : '5f8de8').replace(/^#/, '')
    })).filter((l) => l.name)
    : [];
  const reactions = normalizeGithubReactions(item.reactions);
  const rawAvatar = typeof item.avatarUrl === 'string' && item.avatarUrl.trim()
    ? item.avatarUrl
    : item.user?.avatar_url;
  const rawHtml = typeof item.htmlUrl === 'string' && item.htmlUrl.trim()
    ? item.htmlUrl
    : item.html_url;

  const thread = {
    number: num,
    kind: isPr ? 'pr' : 'issue',
    state,
    rawState,
    draft: Boolean(isDraft),
    merged: Boolean(isMerged),
    mergedAt,
    title: String(item.title || '').trim(),
    body,
    bodyPreview: body.replace(/\r?\n+/g, ' ').trim().slice(0, 220),
    author,
    avatarUrl: sanitizeLoungeAvatarUrl(rawAvatar),
    authorAssociation: String(item.author_association ?? item.authorAssociation ?? '').trim(),
    labels,
    commentsCount: Math.max(0, Number(item.comments ?? item.commentsCount ?? 0)),
    reactions,
    reactionsCount: reactions.total,
    createdAt,
    createdMs,
    updatedAt,
    updatedMs,
    htmlUrl: sanitizeRepoThreadHtmlUrl(rawHtml, num, isPr),
    headLabel: isPr ? String(prMeta?.headLabel || item.headLabel || item.head?.label || item.head?.ref || '') : '',
    baseRef: isPr ? String(prMeta?.baseRef || item.baseRef || item.base?.ref || 'main') : '',
    isPinned: num === COMMUNITY_LOUNGE_ISSUE_NUMBER
  };

  if (isPr && prMeta) {
    if (Number.isFinite(Number(prMeta.additions))) {
      thread.additions = Math.max(0, Number(prMeta.additions));
    }
    if (Number.isFinite(Number(prMeta.deletions))) {
      thread.deletions = Math.max(0, Number(prMeta.deletions));
    }
    if (Number.isFinite(Number(prMeta.changedFiles))) {
      thread.changedFiles = Math.max(0, Number(prMeta.changedFiles));
      thread.changed_files = thread.changedFiles;
    }
    if (typeof prMeta.mergeableState === 'string' && prMeta.mergeableState.trim()) {
      thread.mergeableState = prMeta.mergeableState.trim();
      thread.mergeable_state = thread.mergeableState;
    }
  }

  return thread;
}

/**
 * 解析 GitHub 分页响应头 Link 中的 rel="last" 页码。
 */
function parseGithubLinkLastPage(linkHeader) {
  const raw = String(linkHeader || '').trim();
  if (!raw) return null;
  const parts = raw.split(',');
  for (const part of parts) {
    if (!/;\s*rel\s*=\s*"?last"?/i.test(part)) continue;
    const urlMatch = /<([^>]+)>/.exec(part);
    if (!urlMatch || !urlMatch[1]) continue;
    try {
      const parsed = new URL(urlMatch[1], COMMUNITY_DEFAULT_API_BASE);
      const p = Number(parsed.searchParams.get('page'));
      if (Number.isInteger(p) && p >= 1 && p <= 1000) return p;
    } catch { }
  }
  return null;
}

/**
 * 判断 GitHub 分页响应头 Link 中是否存在 rel="next"。
 */
function parseGithubLinkHasNext(linkHeader) {
  return /;\s*rel\s*=\s*"?next"?/i.test(String(linkHeader || ''));
}

/**
 * 解析全仓库 Issues/PRs 全量快照缓存文件路径（遵循测试隔离 options.stateDir）。
 */
function resolveHubThreadsCachePath(options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  if (typeof opts.hubThreadsCachePath === 'string' && opts.hubThreadsCachePath.trim()) {
    return path.resolve(opts.hubThreadsCachePath.trim());
  }
  if (typeof opts.stateDir === 'string' && opts.stateDir.trim()) {
    return path.join(path.resolve(opts.stateDir.trim()), COMMUNITY_HUB_THREADS_CACHE_FILENAME);
  }
  if (typeof opts.settingsPath === 'string' && opts.settingsPath.trim()) {
    return path.join(path.dirname(path.resolve(opts.settingsPath.trim())), COMMUNITY_HUB_THREADS_CACHE_FILENAME);
  }
  if (typeof opts.targetDir === 'string' && opts.targetDir.trim()) {
    return path.join(path.resolve(opts.targetDir.trim()), COMMUNITY_HUB_THREADS_CACHE_FILENAME);
  }
  try {
    const { getStateDir } = require('./asar-engine');
    if (typeof getStateDir === 'function') {
      const dir = getStateDir();
      if (dir && typeof dir === 'string') {
        return path.join(path.resolve(dir), COMMUNITY_HUB_THREADS_CACHE_FILENAME);
      }
    }
  } catch { }
  return path.join(os.homedir(), '.antigravity-context-viewer', COMMUNITY_HUB_THREADS_CACHE_FILENAME);
}

/**
 * 判断当前请求是否应读写磁盘全量快照（测试使用本地 Mock 服务且未显式传 stateDir 时自动隔离为纯内存）。
 */
function shouldUseHubDiskCache(options = {}, apiBase = COMMUNITY_DEFAULT_API_BASE) {
  const opts = (options && typeof options === 'object') ? options : {};
  if (opts.disableDiskCache === true) return false;
  const hasExplicitDir = Boolean(
    (typeof opts.hubThreadsCachePath === 'string' && opts.hubThreadsCachePath.trim())
    || (typeof opts.stateDir === 'string' && opts.stateDir.trim())
    || (typeof opts.settingsPath === 'string' && opts.settingsPath.trim())
    || (typeof opts.targetDir === 'string' && opts.targetDir.trim())
  );
  if (hasExplicitDir) return true;
  return apiBase === COMMUNITY_DEFAULT_API_BASE;
}

function readHubThreadsDiskSnapshot(cachePath) {
  if (!cachePath) return null;
  try {
    if (!fs.existsSync(cachePath)) return null;
    const raw = fs.readFileSync(cachePath, 'utf8');
    if (!raw || !raw.trim()) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.version !== COMMUNITY_HUB_CACHE_SCHEMA_VERSION) return null;
    if (parsed.repo !== COMMUNITY_REPO_FULL) return null;
    if (!Array.isArray(parsed.threads) || parsed.threads.length === 0) return null;
    if (typeof parsed.lastFullSyncIso !== 'string' || !Number.isFinite(Date.parse(parsed.lastFullSyncIso))) {
      return null;
    }
    const threadsMap = new Map();
    const prMetaMap = new Map();
    for (const item of parsed.threads) {
      const norm = normalizeLoungeThreadRecord(item, item?.kind === 'pr' ? {
        isPr: true,
        draft: Boolean(item.draft),
        merged: Boolean(item.merged),
        mergedAt: item.mergedAt || null,
        headLabel: String(item.headLabel || ''),
        baseRef: String(item.baseRef || 'main')
      } : null);
      if (!norm) continue;
      threadsMap.set(norm.number, norm);
      if (norm.kind === 'pr') {
        prMetaMap.set(norm.number, {
          isPr: true,
          draft: norm.draft,
          merged: norm.merged,
          mergedAt: norm.mergedAt || null,
          headLabel: norm.headLabel || '',
          baseRef: norm.baseRef || 'main'
        });
      }
    }
    if (threadsMap.size === 0) return null;
    const recentComments = Array.isArray(parsed.recentComments)
      ? parsed.recentComments.map((c) => normalizeLoungeCommentRecord(c)).filter(Boolean)
      : [];
    return {
      version: COMMUNITY_HUB_CACHE_SCHEMA_VERSION,
      repo: COMMUNITY_REPO_FULL,
      lastFullSyncIso: parsed.lastFullSyncIso,
      lastSyncedAt: Number(parsed.lastSyncedAt) || 0,
      issuesEtag: typeof parsed.issuesEtag === 'string' ? parsed.issuesEtag : '',
      issuesEtagUrl: typeof parsed.issuesEtagUrl === 'string' ? parsed.issuesEtagUrl : '',
      pullsEtag: typeof parsed.pullsEtag === 'string' ? parsed.pullsEtag : '',
      pullsEtagUrl: typeof parsed.pullsEtagUrl === 'string' ? parsed.pullsEtagUrl : '',
      recentCommentsEtag: typeof parsed.recentCommentsEtag === 'string' ? parsed.recentCommentsEtag : '',
      recentComments,
      threadsMap,
      prMetaMap
    };
  } catch {
    return null;
  }
}

function writeHubThreadsDiskSnapshot(cachePath, snapshot) {
  if (!cachePath || !snapshot || !(snapshot.threadsMap instanceof Map)) return false;
  const dir = path.dirname(cachePath);
  const tmpPath = `${cachePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.mkdirSync(dir, { recursive: true });
    const serialized = JSON.stringify({
      version: COMMUNITY_HUB_CACHE_SCHEMA_VERSION,
      repo: COMMUNITY_REPO_FULL,
      lastFullSyncIso: snapshot.lastFullSyncIso,
      lastSyncedAt: snapshot.lastSyncedAt,
      issuesEtag: typeof snapshot.issuesEtag === 'string' ? snapshot.issuesEtag : '',
      issuesEtagUrl: typeof snapshot.issuesEtagUrl === 'string' ? snapshot.issuesEtagUrl : '',
      pullsEtag: typeof snapshot.pullsEtag === 'string' ? snapshot.pullsEtag : '',
      pullsEtagUrl: typeof snapshot.pullsEtagUrl === 'string' ? snapshot.pullsEtagUrl : '',
      recentCommentsEtag: typeof snapshot.recentCommentsEtag === 'string' ? snapshot.recentCommentsEtag : '',
      recentComments: Array.isArray(snapshot.recentComments) ? snapshot.recentComments.slice(0, COMMUNITY_RECENT_COMMENTS_PER_PAGE) : [],
      threads: Array.from(snapshot.threadsMap.values())
    });
    fs.writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, cachePath);
    return true;
  } catch {
    removeFileQuietly(tmpPath);
    return false;
  }
}

/**
 * 从全量快照构建排序后的线程数组、统计汇总、#161 大厅摘要与最新跨帖评论。
 */
function buildIndexSummaryFromSnapshot(threadsMap, recentCommentsInput, state = 'all') {
  const allThreads = Array.from(threadsMap instanceof Map ? threadsMap.values() : []).sort((a, b) => {
    if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
    return (b.updatedMs - a.updatedMs) || (b.number - a.number);
  });
  const threads = state === 'all'
    ? allThreads
    : allThreads.filter((t) => t.rawState === state);
  const recentComments = Array.isArray(recentCommentsInput)
    ? recentCommentsInput.slice(0, COMMUNITY_RECENT_COMMENTS_PER_PAGE)
    : [];
  const totalThreadsCount = allThreads.length;
  const totalIssuesCount = allThreads.filter((t) => t.kind === 'issue').length;
  const totalPrsCount = allThreads.filter((t) => t.kind === 'pr').length;
  const openIssuesCount = allThreads.filter((t) => t.kind === 'issue' && t.rawState === 'open').length;
  const openPrsCount = allThreads.filter((t) => t.kind === 'pr' && t.rawState === 'open').length;
  const closedTotalCount = allThreads.filter((t) => t.rawState === 'closed').length;
  const totalComments = Math.max(
    recentComments.length,
    allThreads.reduce((sum, item) => sum + (Number(item.commentsCount) || 0), 0)
  );
  const loungeIssue = allThreads.find((t) => t.number === COMMUNITY_LOUNGE_ISSUE_NUMBER) || null;
  return {
    allThreads,
    threads,
    recentComments,
    loungeIssue,
    stats: {
      totalThreadsCount,
      totalIssuesCount,
      totalPrsCount,
      openIssuesCount,
      openPrsCount,
      closedTotalCount,
      totalComments
    },
    totalThreadsCount,
    totalIssuesCount,
    totalPrsCount,
    openIssuesCount,
    openPrsCount,
    closedTotalCount,
    totalComments
  };
}

/**
 * 计算安全的 since 增量水位线 ISO 时间戳：基于全量帖子最大 updatedMs（回退 60 秒以免疫客户端时钟偏移与 GitHub 列表索引传播延迟，幂等去重零副作用）。
 */
function computeSafeSinceIso(threadsMap, fallbackNowMs) {
  let maxUpdatedMs = 0;
  if (threadsMap instanceof Map) {
    for (const item of threadsMap.values()) {
      const ms = Number(item?.updatedMs) || 0;
      if (ms > maxUpdatedMs) maxUpdatedMs = ms;
    }
  }
  if (maxUpdatedMs > 0) {
    return new Date(Math.max(0, maxUpdatedMs - COMMUNITY_SINCE_LOOKBACK_MS)).toISOString();
  }
  const baseMs = Number.isFinite(Number(fallbackNowMs)) ? Number(fallbackNowMs) : Date.now();
  return new Date(Math.max(0, baseMs - COMMUNITY_SINCE_LOOKBACK_MS)).toISOString();
}

/**
 * 按批次并发执行多个页码拉取请求，确保吞吐高速同时不打爆连接池。
 */
async function runPagedConcurrentFetch(pageNumbers, fetchPageFn, concurrency = 4) {
  const results = [];
  const step = Math.max(1, Number(concurrency) || 4);
  for (let i = 0; i < pageNumbers.length; i += step) {
    const batch = pageNumbers.slice(i, i + step);
    const batchRes = await Promise.all(
      batch.map(async (page) => ({ page, res: await fetchPageFn(page) }))
    );
    results.push(...batchRes);
  }
  return results;
}

/**
 * 静默尝试读取本机已登录 gh CLI 的访问令牌（用于提升 GitHub API 只读配额至 5000 次/小时，带 60s 内存缓存）。
 */
async function readGhAuthTokenSafely(options = {}) {
  const opts = (options && typeof options === 'object') ? options : {};
  const nowMs = Number.isFinite(Number(opts.nowMs)) ? Number(opts.nowMs) : Date.now();
  const key = String(opts.cacheKey || opts.ghPath || 'default');
  if (
    typeof opts.ghRunner !== 'function'
    && ghAuthTokenCache.key === key
    && ghAuthTokenCache.checkedAt > 0
    && (nowMs - ghAuthTokenCache.checkedAt) >= 0
    && (nowMs - ghAuthTokenCache.checkedAt) < GH_STATUS_CACHE_TTL_MS
  ) {
    return ghAuthTokenCache.token;
  }
  const found = typeof opts.ghRunner === 'function'
    ? { found: opts.ghAvailable !== false, path: opts.ghPath || 'gh' }
    : findGhExecutable(opts);
  if (!found.found) return '';
  const tokenRes = await runGhExecAsync(['auth', 'token'], {
    ...opts,
    resolvedGhPath: found.path,
    timeoutMs: Math.min(3000, Number(opts.timeoutMs) || 2500)
  });
  const firstLine = String(tokenRes.stdout || '').trim().split(/\r?\n/)[0]?.trim() || '';
  const clean = tokenRes.ok ? sanitizeGithubToken(firstLine) : '';
  if (typeof opts.ghRunner !== 'function') {
    ghAuthTokenCache = { checkedAt: nowMs, key, token: clean };
  }
  return clean;
}

/**
 * 解析社区只读接口使用的有效 GitHub 凭据与登录态。
 */
async function resolveLoungeReadAuth(bodyObj, opts) {
  const explicitToken = sanitizeGithubToken(bodyObj.githubToken || opts.githubToken);
  const oauthRec = explicitToken ? null : readSavedOAuthRecord(opts);
  const oauthToken = oauthRec?.token || '';
  const savedPat = (explicitToken || oauthToken) ? '' : readSavedTokenSafely(opts);

  let effectiveToken = explicitToken || oauthToken || savedPat;
  let authLogin = oauthRec?.login || '';
  let authReady = Boolean(effectiveToken);

  if (!effectiveToken && opts.skipGhAuthLookup !== true) {
    try {
      const cap = await getCommunitySubmitCapability({ ...opts, force: false });
      if (cap.ghAuthenticated) {
        authReady = true;
        if (cap.ghLogin) authLogin = cap.ghLogin;
        if (!opts.apiBaseUrl || opts.attachGhTokenOnCustomBase === true) {
          const ghTok = await readGhAuthTokenSafely(opts);
          if (ghTok) effectiveToken = ghTok;
        }
      } else if (cap.ready) {
        authReady = true;
        if (cap.connectedLogin) authLogin = cap.connectedLogin;
      }
    } catch { }
  }

  return { effectiveToken, authLogin, authReady };
}

/**
 * 将一批 PR 接口原始条目归入 prMetaMap。
 */
function ingestPullsListIntoMap(pullsList, prMetaMap) {
  if (!Array.isArray(pullsList) || !(prMetaMap instanceof Map)) return;
  for (const pr of pullsList) {
    const prNum = parsePositiveIssueNumber(pr?.number);
    if (!prNum) continue;
    prMetaMap.set(prNum, {
      isPr: true,
      draft: Boolean(pr.draft),
      merged: Boolean(pr.merged_at || pr.merged),
      mergedAt: pr.merged_at || null,
      headLabel: String(pr.head?.label || pr.head?.ref || ''),
      baseRef: String(pr.base?.ref || 'main')
    });
  }
}

/**
 * 内部实现：mode === 'index' 全仓库 100% 全量分页并发拉取 + 内存/磁盘持久化快照 + since 毫秒级增量更新引擎。
 */
async function fetchCommunityLoungeIndexFeed(bodyObj, opts, authCtx) {
  let effectiveToken = authCtx.effectiveToken;
  let authLogin = authCtx.authLogin;
  let authReady = authCtx.authReady;
  let authExpiredDegraded = false;
  const force = bodyObj.force === true || opts.force === true;
  const fullReload = bodyObj.fullReload === true || opts.fullReload === true;
  const nowMs = Number.isFinite(Number(opts.nowMs)) ? Number(opts.nowMs) : Date.now();
  const rawState = typeof bodyObj.state === 'string' ? bodyObj.state.trim().toLowerCase() : 'all';
  const state = (rawState === 'open' || rawState === 'closed' || rawState === 'all') ? rawState : 'all';

  // 默认按 100 条/页全量拉取，仅在测试/调用显式通过 options.perPage 覆盖时允许自定义页尺寸
  const rawOptPerPage = Number(opts.perPage);
  const issuesPageSize = Number.isFinite(rawOptPerPage)
    ? Math.max(10, Math.min(100, Math.floor(rawOptPerPage)))
    : COMMUNITY_INDEX_PER_PAGE;
  const maxPages = Number.isFinite(Number(opts.maxPages))
    ? Math.max(1, Math.min(COMMUNITY_INDEX_MAX_PAGES, Math.floor(Number(opts.maxPages))))
    : COMMUNITY_INDEX_MAX_PAGES;
  const pullsMaxPages = Number.isFinite(Number(opts.pullsMaxPages))
    ? Math.max(1, Math.min(COMMUNITY_PULLS_MAX_PAGES, Math.floor(Number(opts.pullsMaxPages))))
    : COMMUNITY_PULLS_MAX_PAGES;

  const apiBase = normalizeApiBaseUrl(opts.apiBaseUrl);
  const useDiskCache = shouldUseHubDiskCache(opts, apiBase);
  const diskCachePath = useDiskCache ? resolveHubThreadsCachePath(opts) : '';
  const snapshotKey = String(opts.snapshotKey || `${apiBase}|${diskCachePath || 'mem'}`);
  const cacheKey = String(opts.cacheKey || `index|${snapshotKey}|${state}`);

  const cached = loungeFeedCache.get(cacheKey) || null;
  if (
    !force
    && !fullReload
    && cached
    && (nowMs - cached.fetchedAt) >= 0
    && (nowMs - cached.fetchedAt) < COMMUNITY_LOUNGE_INDEX_CACHE_TTL_MS
  ) {
    return {
      ...cached.payload,
      fromCache: true,
      authReady,
      authLogin
    };
  }

  const makeApiHeaders = (etagValue = '') => {
    const h = {
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
    if (effectiveToken) h.Authorization = `Bearer ${effectiveToken}`;
    if (!fullReload && etagValue) h['If-None-Match'] = etagValue;
    return h;
  };

  const getRepoApiBase = () => resolveRepoApiBase(apiBase);

  // 加载可用于增量更新或失败兜底的持久快照（内存优先，其次 stateDir 磁盘缓存）
  let persistedBaseline = hubFullSnapshotCache.get(snapshotKey) || null;
  if (!persistedBaseline && diskCachePath) {
    const diskSnap = readHubThreadsDiskSnapshot(diskCachePath);
    if (diskSnap) {
      persistedBaseline = diskSnap;
      hubFullSnapshotCache.set(snapshotKey, diskSnap);
    }
  }
  const baseline = fullReload ? null : persistedBaseline;

  const buildErrorReturn = (issuesRes) => {
    const errInfo = classifyGithubApiError(issuesRes, effectiveToken);
    const errorCategory = authExpiredDegraded
      ? (errInfo.errorCategory || 'auth_expired')
      : errInfo.errorCategory;
    const rateLimit = issuesRes?.rateLimit || errInfo.rateLimit || parseGithubRateLimitHeaders({});

    // 离线 / 限流 / 异常兜底：只要内存或磁盘存在上次成功快照，立刻随响应附带完整缓存数据绝不归零
    const fallbackSnap = persistedBaseline && persistedBaseline.threadsMap instanceof Map && persistedBaseline.threadsMap.size > 0
      ? persistedBaseline
      : null;
    if (fallbackSnap) {
      const summary = buildIndexSummaryFromSnapshot(fallbackSnap.threadsMap, fallbackSnap.recentComments, state);
      const cachedAtMs = Number(fallbackSnap.lastSyncedAt) || Number(cached?.fetchedAt) || 0;
      return {
        ok: false,
        mode: 'index',
        repo: COMMUNITY_REPO_FULL,
        status: issuesRes?.status || 0,
        reason: errInfo.reason,
        errorCategory,
        rateLimit,
        etag: fallbackSnap.issuesEtag || '',
        message: errInfo.message,
        authReady,
        authLogin,
        ...(authExpiredDegraded ? { authExpired: true, degradedToAnonymous: true } : {}),
        cachedFallback: true,
        cachedAtMs,
        syncedAt: cachedAtMs,
        loungeIssue: summary.loungeIssue,
        stats: summary.stats,
        totalThreadsCount: summary.totalThreadsCount,
        totalIssuesCount: summary.totalIssuesCount,
        totalPrsCount: summary.totalPrsCount,
        openIssuesCount: summary.openIssuesCount,
        openPrsCount: summary.openPrsCount,
        closedTotalCount: summary.closedTotalCount,
        totalComments: summary.totalComments,
        threads: summary.threads,
        recentComments: summary.recentComments,
        comments: summary.recentComments
      };
    }

    if (cached && cached.payload && Array.isArray(cached.payload.threads) && cached.payload.threads.length > 0) {
      const cachedAtMs = Number(cached.payload.syncedAt || cached.fetchedAt) || 0;
      return {
        ...cached.payload,
        ok: false,
        status: issuesRes?.status || 0,
        reason: errInfo.reason,
        errorCategory,
        rateLimit,
        message: errInfo.message,
        authReady,
        authLogin,
        ...(authExpiredDegraded ? { authExpired: true, degradedToAnonymous: true } : {}),
        cachedFallback: true,
        cachedAtMs
      };
    }

    return {
      ok: false,
      mode: 'index',
      repo: COMMUNITY_REPO_FULL,
      status: issuesRes?.status || 0,
      reason: errInfo.reason,
      errorCategory,
      rateLimit,
      etag: issuesRes?.etag || '',
      message: errInfo.message,
      authReady,
      authLogin,
      ...(authExpiredDegraded ? { authExpired: true, degradedToAnonymous: true } : {}),
      cachedFallback: false,
      cachedAtMs: 0,
      loungeIssue: null,
      stats: {
        totalThreadsCount: 0,
        totalIssuesCount: 0,
        totalPrsCount: 0,
        openIssuesCount: 0,
        openPrsCount: 0,
        closedTotalCount: 0,
        totalComments: 0
      },
      totalThreadsCount: 0,
      totalIssuesCount: 0,
      totalPrsCount: 0,
      openIssuesCount: 0,
      openPrsCount: 0,
      closedTotalCount: 0,
      totalComments: 0,
      threads: [],
      recentComments: [],
      comments: []
    };
  };

  let threadsMap;
  let prMetaMap;
  let recentCommentsRes;
  let syncMode = 'full';
  let syncedPagesCount = 1;
  let latestRateLimit = parseGithubRateLimitHeaders({});
  let nextIssuesEtag = baseline?.issuesEtag || '';
  let nextIssuesEtagUrl = baseline?.issuesEtagUrl || '';
  let nextPullsEtag = baseline?.pullsEtag || '';
  let nextPullsEtagUrl = baseline?.pullsEtagUrl || '';
  let nextRecentEtag = baseline?.recentCommentsEtag || '';
  let allNotModified = false;

  const pickRateLimit = (resObj) => {
    if (resObj && resObj.rateLimit && (resObj.rateLimit.limit !== null || resObj.rateLimit.remaining !== null || resObj.rateLimit.resetEpochSec !== null)) {
      latestRateLimit = resObj.rateLimit;
    }
  };

  if (baseline && baseline.threadsMap instanceof Map && baseline.threadsMap.size > 0 && baseline.lastFullSyncIso) {
    // === 路径 A：已有全量基线 -> since 毫秒级增量同步（带 ETag 304 零配额复用 + 401 无感降级匿名只读） ===
    syncMode = 'incremental';
    const sinceParam = encodeURIComponent(baseline.lastFullSyncIso);
    const runIncrementalTriplet = async () => {
      const repoApiBase = getRepoApiBase();
      const incIssuesUrl1 = `${repoApiBase}/issues?state=all&sort=updated&direction=desc&per_page=${issuesPageSize}&since=${sinceParam}&page=1`;
      const incPullsUrl = `${repoApiBase}/pulls?state=all&sort=updated&direction=desc&per_page=${COMMUNITY_INCREMENTAL_PULLS_PER_PAGE}&page=1`;
      const recentCommentsUrl = `${repoApiBase}/issues/comments?sort=created&direction=desc&per_page=${COMMUNITY_RECENT_COMMENTS_PER_PAGE}`;

      const reuseIssuesEtag = (!force && baseline.issuesEtag && baseline.issuesEtagUrl === incIssuesUrl1) ? baseline.issuesEtag : '';
      const reusePullsEtag = (!force && baseline.pullsEtag && baseline.pullsEtagUrl === incPullsUrl) ? baseline.pullsEtag : '';
      const reuseRecentEtag = (!force && baseline.recentCommentsEtag) ? baseline.recentCommentsEtag : '';

      const [r1, r2, r3] = await Promise.all([
        requestGithubJsonAsync({ url: incIssuesUrl1, method: 'GET', headers: makeApiHeaders(reuseIssuesEtag), tokenToMask: effectiveToken }, opts),
        requestGithubJsonAsync({ url: incPullsUrl, method: 'GET', headers: makeApiHeaders(reusePullsEtag), tokenToMask: effectiveToken }, opts),
        requestGithubJsonAsync({ url: recentCommentsUrl, method: 'GET', headers: makeApiHeaders(reuseRecentEtag), tokenToMask: effectiveToken }, opts)
      ]);
      return { incIssuesUrl1, incPullsUrl, incIssuesRes1: r1, incPullsRes: r2, recRes: r3 };
    };

    let incBatch = await runIncrementalTriplet();
    if (effectiveToken && (incBatch.incIssuesRes1.status === 401 || incBatch.incIssuesRes1.errorCategory === 'auth_expired')) {
      // 过期 Token 401 自动剥离 Authorization 匿名只读重试一次，绝不卡死公共讨论浏览
      effectiveToken = '';
      authReady = false;
      authExpiredDegraded = true;
      incBatch = await runIncrementalTriplet();
    }

    const { incIssuesUrl1, incPullsUrl, incIssuesRes1, incPullsRes, recRes } = incBatch;
    recentCommentsRes = recRes;
    pickRateLimit(incPullsRes);
    pickRateLimit(recRes);
    pickRateLimit(incIssuesRes1);

    if (!incIssuesRes1.ok || (!incIssuesRes1.notModified && !Array.isArray(incIssuesRes1.data))) {
      return buildErrorReturn(incIssuesRes1);
    }

    if (incIssuesRes1.etag) {
      nextIssuesEtag = incIssuesRes1.etag;
      nextIssuesEtagUrl = incIssuesRes1.finalUrl || incIssuesUrl1;
    }
    if (incPullsRes?.etag) {
      nextPullsEtag = incPullsRes.etag;
      nextPullsEtagUrl = incPullsRes.finalUrl || incPullsUrl;
    }
    if (recRes?.etag) {
      nextRecentEtag = recRes.etag;
    }

    threadsMap = new Map(baseline.threadsMap);
    prMetaMap = new Map(baseline.prMetaMap instanceof Map ? baseline.prMetaMap : []);

    const issues304 = Boolean(incIssuesRes1.notModified || incIssuesRes1.status === 304);
    const pulls304 = Boolean(incPullsRes && (incPullsRes.notModified || incPullsRes.status === 304));
    const recent304 = Boolean(recRes && (recRes.notModified || recRes.status === 304));
    allNotModified = issues304 && (!incPullsRes || pulls304) && (!recRes || recent304);

    if (!issues304 && Array.isArray(incIssuesRes1.data)) {
      const updatedIssueItems = incIssuesRes1.data.slice();
      if (incIssuesRes1.data.length >= issuesPageSize) {
        const repoApiBase = getRepoApiBase();
        const linkLastInc = parseGithubLinkLastPage(incIssuesRes1.link);
        const maxIncPage = linkLastInc
          ? Math.min(COMMUNITY_INCREMENTAL_ISSUES_MAX_PAGES, linkLastInc)
          : COMMUNITY_INCREMENTAL_ISSUES_MAX_PAGES;
        if (maxIncPage >= 2) {
          const extraPages = [];
          for (let p = 2; p <= maxIncPage; p += 1) extraPages.push(p);
          const extraResList = await runPagedConcurrentFetch(
            extraPages,
            (p) => requestGithubJsonAsync({
              url: `${repoApiBase}/issues?state=all&sort=updated&direction=desc&per_page=${issuesPageSize}&since=${sinceParam}&page=${p}`,
              method: 'GET',
              headers: makeApiHeaders(''),
              tokenToMask: effectiveToken
            }, opts),
            COMMUNITY_INDEX_PAGE_CONCURRENCY
          );
          for (const { res } of extraResList) {
            pickRateLimit(res);
            if (res.ok && Array.isArray(res.data)) {
              syncedPagesCount += 1;
              updatedIssueItems.push(...res.data);
              if (res.data.length < issuesPageSize) break;
            }
          }
        }
      }

      if (incPullsRes && incPullsRes.ok && !pulls304 && Array.isArray(incPullsRes.data)) {
        ingestPullsListIntoMap(incPullsRes.data, prMetaMap);
      }

      for (const rawItem of updatedIssueItems) {
        const num = parsePositiveIssueNumber(rawItem?.number);
        if (!num) continue;
        const existing = threadsMap.get(num) || null;
        const prMeta = prMetaMap.get(num) || (existing?.kind === 'pr' ? {
          isPr: true,
          draft: existing.draft,
          merged: existing.merged,
          mergedAt: existing.mergedAt || null,
          headLabel: existing.headLabel || '',
          baseRef: existing.baseRef || 'main'
        } : null);
        const norm = normalizeLoungeThreadRecord(rawItem, prMeta);
        if (norm) threadsMap.set(num, norm);
      }
    } else if (incPullsRes && incPullsRes.ok && !pulls304 && Array.isArray(incPullsRes.data)) {
      ingestPullsListIntoMap(incPullsRes.data, prMetaMap);
    }

    if (incPullsRes && incPullsRes.ok && !pulls304 && Array.isArray(incPullsRes.data)) {
      for (const pr of incPullsRes.data) {
        const prNum = parsePositiveIssueNumber(pr?.number);
        if (!prNum || !threadsMap.has(prNum)) continue;
        const cur = threadsMap.get(prNum);
        const meta = prMetaMap.get(prNum);
        if (cur && meta) {
          const merged = Boolean(meta.merged || cur.merged);
          const draft = !merged && Boolean(meta.draft);
          const rawSt = merged ? 'closed' : cur.rawState;
          const nextState = merged ? 'merged' : (draft ? 'draft' : rawSt);
          threadsMap.set(prNum, {
            ...cur,
            kind: 'pr',
            merged,
            mergedAt: meta.mergedAt || cur.mergedAt || null,
            draft,
            rawState: rawSt,
            state: nextState,
            headLabel: meta.headLabel || cur.headLabel || '',
            baseRef: meta.baseRef || cur.baseRef || 'main'
          });
        }
      }
    }
  } else {
    // === 路径 B：首次全仓库全量并发分页同步（或 fullReload: true） ===
    syncMode = 'full';
    const pullsPageSize = Math.min(COMMUNITY_PULLS_PER_PAGE, issuesPageSize === COMMUNITY_INDEX_PER_PAGE ? COMMUNITY_PULLS_PER_PAGE : issuesPageSize);

    const runFullTriplet = async () => {
      const repoApiBase = getRepoApiBase();
      const issuesUrl1 = `${repoApiBase}/issues?state=all&sort=updated&direction=desc&per_page=${issuesPageSize}&page=1`;
      const pullsUrl1 = `${repoApiBase}/pulls?state=all&sort=updated&direction=desc&per_page=${pullsPageSize}&page=1`;
      const recentCommentsUrl = `${repoApiBase}/issues/comments?sort=created&direction=desc&per_page=${COMMUNITY_RECENT_COMMENTS_PER_PAGE}`;

      const [r1, r2, r3] = await Promise.all([
        requestGithubJsonAsync({ url: issuesUrl1, method: 'GET', headers: makeApiHeaders(''), tokenToMask: effectiveToken }, opts),
        requestGithubJsonAsync({ url: pullsUrl1, method: 'GET', headers: makeApiHeaders(''), tokenToMask: effectiveToken }, opts),
        requestGithubJsonAsync({ url: recentCommentsUrl, method: 'GET', headers: makeApiHeaders(''), tokenToMask: effectiveToken }, opts)
      ]);
      return { issuesUrl1, pullsUrl1, issuesRes1: r1, pullsRes1: r2, recRes: r3 };
    };

    let fullBatch = await runFullTriplet();
    if (effectiveToken && (fullBatch.issuesRes1.status === 401 || fullBatch.issuesRes1.errorCategory === 'auth_expired')) {
      effectiveToken = '';
      authReady = false;
      authExpiredDegraded = true;
      fullBatch = await runFullTriplet();
    }

    const { issuesUrl1, pullsUrl1, issuesRes1, pullsRes1, recRes } = fullBatch;
    recentCommentsRes = recRes;
    pickRateLimit(pullsRes1);
    pickRateLimit(recRes);
    pickRateLimit(issuesRes1);

    if (!issuesRes1.ok || !Array.isArray(issuesRes1.data)) {
      return buildErrorReturn(issuesRes1);
    }

    if (issuesRes1.etag) {
      nextIssuesEtag = issuesRes1.etag;
      nextIssuesEtagUrl = issuesRes1.finalUrl || issuesUrl1;
    }
    if (pullsRes1?.etag) {
      nextPullsEtag = pullsRes1.etag;
      nextPullsEtagUrl = pullsRes1.finalUrl || pullsUrl1;
    }
    if (recRes?.etag) {
      nextRecentEtag = recRes.etag;
    }

    const rawIssueItems = issuesRes1.data.slice();
    const issuesLastPage = parseGithubLinkLastPage(issuesRes1.link);
    const repoApiBase = getRepoApiBase();

    // 1) 全量拉齐 Issues & PRs 剩余分页
    if (issuesLastPage && issuesLastPage >= 2) {
      const targetLast = Math.min(maxPages, issuesLastPage);
      const pagesToFetch = [];
      for (let p = 2; p <= targetLast; p += 1) pagesToFetch.push(p);
      const batchRes = await runPagedConcurrentFetch(
        pagesToFetch,
        (p) => requestGithubJsonAsync({
          url: `${repoApiBase}/issues?state=all&sort=updated&direction=desc&per_page=${issuesPageSize}&page=${p}`,
          method: 'GET',
          headers: makeApiHeaders(''),
          tokenToMask: effectiveToken
        }, opts),
        COMMUNITY_INDEX_PAGE_CONCURRENCY
      );
      for (const { res } of batchRes) {
        pickRateLimit(res);
        if (res.ok && Array.isArray(res.data)) {
          syncedPagesCount += 1;
          rawIssueItems.push(...res.data);
        }
      }
    } else if (!issuesLastPage && issuesRes1.data.length >= issuesPageSize && maxPages >= 2) {
      let nextPage = 2;
      while (nextPage <= maxPages) {
        const batch = [];
        for (let k = 0; k < COMMUNITY_INDEX_PAGE_CONCURRENCY && nextPage <= maxPages; k += 1) {
          batch.push(nextPage);
          nextPage += 1;
        }
        const batchRes = await Promise.all(
          batch.map(async (p) => ({
            page: p,
            res: await requestGithubJsonAsync({
              url: `${repoApiBase}/issues?state=all&sort=updated&direction=desc&per_page=${issuesPageSize}&page=${p}`,
              method: 'GET',
              headers: makeApiHeaders(''),
              tokenToMask: effectiveToken
            }, opts)
          }))
        );
        let reachedEnd = false;
        for (const { res } of batchRes) {
          pickRateLimit(res);
          if (!res.ok || !Array.isArray(res.data)) {
            reachedEnd = true;
            break;
          }
          if (res.data.length > 0) {
            syncedPagesCount += 1;
            rawIssueItems.push(...res.data);
          }
          if (res.data.length < issuesPageSize) {
            reachedEnd = true;
            break;
          }
        }
        if (reachedEnd) break;
      }
    }

    // 2) 全量拉齐 Pull Requests 元数据剩余分页（失败优雅降级，不阻塞主列表）
    prMetaMap = new Map();
    if (pullsRes1 && pullsRes1.ok && Array.isArray(pullsRes1.data)) {
      ingestPullsListIntoMap(pullsRes1.data, prMetaMap);
      const pullsLastPage = parseGithubLinkLastPage(pullsRes1.link);
      const discoveredPrCount = rawIssueItems.reduce((acc, it) => acc + (it?.pull_request ? 1 : 0), 0);
      const expectedPrPagesByCount = discoveredPrCount > 0 ? Math.ceil(discoveredPrCount / pullsPageSize) : 1;

      if (pullsLastPage && pullsLastPage >= 2) {
        const targetPullLast = Math.min(pullsMaxPages, pullsLastPage);
        const pullPages = [];
        for (let p = 2; p <= targetPullLast; p += 1) pullPages.push(p);
        const pullBatchRes = await runPagedConcurrentFetch(
          pullPages,
          (p) => requestGithubJsonAsync({
            url: `${repoApiBase}/pulls?state=all&sort=updated&direction=desc&per_page=${pullsPageSize}&page=${p}`,
            method: 'GET',
            headers: makeApiHeaders(''),
            tokenToMask: effectiveToken
          }, opts),
          COMMUNITY_INDEX_PAGE_CONCURRENCY
        );
        for (const { res } of pullBatchRes) {
          if (res.ok && Array.isArray(res.data)) {
            ingestPullsListIntoMap(res.data, prMetaMap);
          }
        }
      } else if (!pullsLastPage && pullsRes1.data.length >= pullsPageSize && pullsMaxPages >= 2) {
        const probeLimit = Math.min(pullsMaxPages, Math.max(expectedPrPagesByCount, 5));
        let nextPullPage = 2;
        while (nextPullPage <= probeLimit) {
          const batch = [];
          for (let k = 0; k < COMMUNITY_INDEX_PAGE_CONCURRENCY && nextPullPage <= probeLimit; k += 1) {
            batch.push(nextPullPage);
            nextPullPage += 1;
          }
          const pullBatchRes = await Promise.all(
            batch.map(async (p) => ({
              page: p,
              res: await requestGithubJsonAsync({
                url: `${repoApiBase}/pulls?state=all&sort=updated&direction=desc&per_page=${pullsPageSize}&page=${p}`,
                method: 'GET',
                headers: makeApiHeaders(''),
                tokenToMask: effectiveToken
              }, opts)
            }))
          );
          let reachedPullEnd = false;
          for (const { res } of pullBatchRes) {
            if (!res.ok || !Array.isArray(res.data)) {
              reachedPullEnd = true;
              break;
            }
            ingestPullsListIntoMap(res.data, prMetaMap);
            if (res.data.length < pullsPageSize) {
              reachedPullEnd = true;
              break;
            }
          }
          if (reachedPullEnd) break;
        }
      }
    }

    threadsMap = new Map();
    for (const rawItem of rawIssueItems) {
      const num = parsePositiveIssueNumber(rawItem?.number);
      if (!num || threadsMap.has(num)) continue;
      const prMeta = prMetaMap.get(num) || null;
      const norm = normalizeLoungeThreadRecord(rawItem, prMeta);
      if (norm) threadsMap.set(num, norm);
    }
  }

  // 合并短时新建帖保活池（兜底 GitHub 列表接口读写分离索引延迟，即使 fullReload 或冷启动也不会丢单）
  const createdBucket = recentCreatedThreadsCache.get(apiBase);
  if (createdBucket && createdBucket.size > 0) {
    for (const [createdNum, entry] of Array.from(createdBucket.entries())) {
      if (!entry || entry.expiresAt <= nowMs) {
        createdBucket.delete(createdNum);
        continue;
      }
      if (!threadsMap.has(createdNum)) {
        threadsMap.set(createdNum, entry.thread);
        if (entry.prMeta) prMetaMap.set(createdNum, entry.prMeta);
      } else {
        entry.thread = threadsMap.get(createdNum);
      }
    }
    if (createdBucket.size === 0) recentCreatedThreadsCache.delete(apiBase);
  }

  // 检查全量池是否已含置顶大厅 #161，未包含则优雅补拉一次 /issues/161
  if (!threadsMap.has(COMMUNITY_LOUNGE_ISSUE_NUMBER)) {
    try {
      const pinnedRes = await requestGithubJsonAsync({
        url: `${getRepoApiBase()}/issues/${COMMUNITY_LOUNGE_ISSUE_NUMBER}`,
        method: 'GET',
        headers: makeApiHeaders(''),
        tokenToMask: effectiveToken
      }, opts);
      pickRateLimit(pinnedRes);
      if (pinnedRes.ok && pinnedRes.data && parsePositiveIssueNumber(pinnedRes.data.number) === COMMUNITY_LOUNGE_ISSUE_NUMBER) {
        const normPinned = normalizeLoungeThreadRecord(pinnedRes.data, prMetaMap.get(COMMUNITY_LOUNGE_ISSUE_NUMBER) || null);
        if (normPinned) threadsMap.set(COMMUNITY_LOUNGE_ISSUE_NUMBER, normPinned);
      }
    } catch { }
  }

  // 归一化跨帖最新评论流（304 复用上次缓存，失败优雅降级保留上次缓存或空数组）
  let recentComments = [];
  if (recentCommentsRes && recentCommentsRes.notModified && Array.isArray(baseline?.recentComments)) {
    recentComments = baseline.recentComments.slice(0, COMMUNITY_RECENT_COMMENTS_PER_PAGE);
  } else if (recentCommentsRes && recentCommentsRes.ok && Array.isArray(recentCommentsRes.data)) {
    const recentMap = new Map();
    for (const rawComment of recentCommentsRes.data) {
      const norm = normalizeLoungeCommentRecord(rawComment);
      if (norm && !recentMap.has(norm.commentId)) {
        recentMap.set(norm.commentId, norm);
      }
    }
    recentComments = Array.from(recentMap.values())
      .sort((a, b) => (b.createdMs - a.createdMs) || (b.commentId - a.commentId))
      .slice(0, COMMUNITY_RECENT_COMMENTS_PER_PAGE);
  } else if (Array.isArray(baseline?.recentComments) && baseline.recentComments.length > 0) {
    recentComments = baseline.recentComments.slice(0, COMMUNITY_RECENT_COMMENTS_PER_PAGE);
  }

  // 更新并持久化全量快照基线
  const lastFullSyncIso = computeSafeSinceIso(threadsMap, nowMs);
  const nextSnapshot = {
    version: COMMUNITY_HUB_CACHE_SCHEMA_VERSION,
    repo: COMMUNITY_REPO_FULL,
    lastFullSyncIso,
    lastSyncedAt: nowMs,
    issuesEtag: nextIssuesEtag,
    issuesEtagUrl: nextIssuesEtagUrl,
    pullsEtag: nextPullsEtag,
    pullsEtagUrl: nextPullsEtagUrl,
    recentCommentsEtag: nextRecentEtag,
    recentComments,
    threadsMap,
    prMetaMap
  };
  hubFullSnapshotCache.set(snapshotKey, nextSnapshot);
  if (diskCachePath) {
    writeHubThreadsDiskSnapshot(diskCachePath, nextSnapshot);
  }

  const summary = buildIndexSummaryFromSnapshot(threadsMap, recentComments, state);

  const resultPayload = {
    ok: true,
    mode: 'index',
    repo: COMMUNITY_REPO_FULL,
    status: allNotModified ? 304 : 200,
    notModified: allNotModified,
    etag: nextIssuesEtag,
    rateLimit: latestRateLimit,
    errorCategory: authExpiredDegraded ? 'auth_expired' : null,
    syncedAt: nowMs,
    fromCache: allNotModified,
    cachedFallback: false,
    syncMode,
    syncedPagesCount,
    lastFullSyncIso,
    authReady,
    authLogin,
    ...(authExpiredDegraded ? { authExpired: true, degradedToAnonymous: true } : {}),
    loungeIssue: summary.loungeIssue,
    stats: summary.stats,
    totalThreadsCount: summary.totalThreadsCount,
    totalIssuesCount: summary.totalIssuesCount,
    totalPrsCount: summary.totalPrsCount,
    openIssuesCount: summary.openIssuesCount,
    openPrsCount: summary.openPrsCount,
    closedTotalCount: summary.closedTotalCount,
    totalComments: summary.totalComments,
    threads: summary.threads,
    recentComments: summary.recentComments,
    comments: summary.recentComments
  };

  loungeFeedCache.set(cacheKey, {
    fetchedAt: nowMs,
    payload: resultPayload
  });

  return resultPayload;
}

/**
 * 内部实现：mode === 'thread' 100% 全量拉取指定 #number Issue / PR 主楼详情与全部评论楼层（含完整 Reactions 明细，上限 15 页 = 1,500 楼）。
 */
async function fetchCommunityLoungeThreadFeed(bodyObj, opts, authCtx) {
  let effectiveToken = authCtx.effectiveToken;
  let authLogin = authCtx.authLogin;
  let authReady = authCtx.authReady;
  let authExpiredDegraded = false;
  const num = parsePositiveIssueNumber(bodyObj.number);
  if (!num) {
    return {
      ok: false,
      mode: 'thread',
      repo: COMMUNITY_REPO_FULL,
      reason: 'invalid_number',
      message: 'Thread number must be an integer between 1 and 999999.',
      authReady,
      authLogin,
      totalComments: 0,
      thread: null,
      comments: []
    };
  }

  const force = bodyObj.force === true || opts.force === true;
  const nowMs = Number.isFinite(Number(opts.nowMs)) ? Number(opts.nowMs) : Date.now();
  // 默认按 per_page=100 全量拉齐全部楼层（不再截断 60 条），仅在测试显式传 opts.perPage 时允许自定义
  const rawOptPerPage = Number(opts.perPage);
  const perPage = Number.isFinite(rawOptPerPage)
    ? Math.max(10, Math.min(100, Math.floor(rawOptPerPage)))
    : COMMUNITY_THREAD_PER_PAGE;
  const maxPages = Number.isFinite(Number(opts.maxPages))
    ? Math.max(1, Math.min(20, Math.floor(Number(opts.maxPages))))
    : COMMUNITY_THREAD_MAX_PAGES;
  const apiBase = normalizeApiBaseUrl(opts.apiBaseUrl);
  const cacheKey = String(opts.cacheKey || `thread|${apiBase}|${num}|${perPage}`);

  const cached = loungeFeedCache.get(cacheKey) || null;
  if (
    !force
    && cached
    && (nowMs - cached.fetchedAt) >= 0
    && (nowMs - cached.fetchedAt) < COMMUNITY_LOUNGE_FEED_CACHE_TTL_MS
  ) {
    return {
      ...cached.payload,
      fromCache: true,
      authReady,
      authLogin
    };
  }

  const makeApiHeaders = (etagValue = '') => {
    const h = {
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
    if (effectiveToken) h.Authorization = `Bearer ${effectiveToken}`;
    if (!force && etagValue) h['If-None-Match'] = etagValue;
    return h;
  };

  const fetchIssueHead = () => requestGithubJsonAsync({
    url: `${resolveRepoApiBase(apiBase)}/issues/${num}`,
    method: 'GET',
    headers: makeApiHeaders(cached?.issueEtag || ''),
    tokenToMask: effectiveToken
  }, opts);

  let issueRes = await fetchIssueHead();
  if (effectiveToken && (issueRes.status === 401 || issueRes.errorCategory === 'auth_expired')) {
    effectiveToken = '';
    authReady = false;
    authExpiredDegraded = true;
    issueRes = await fetchIssueHead();
  }

  if (!force && (issueRes.notModified || issueRes.status === 304) && cached) {
    cached.fetchedAt = nowMs;
    return {
      ...cached.payload,
      status: 304,
      fromCache: true,
      notModified: true,
      etag: issueRes.etag || cached.issueEtag || '',
      rateLimit: issueRes.rateLimit || cached.payload.rateLimit || parseGithubRateLimitHeaders({}),
      errorCategory: authExpiredDegraded ? 'auth_expired' : null,
      authReady,
      authLogin,
      ...(authExpiredDegraded ? { authExpired: true, degradedToAnonymous: true } : {})
    };
  }

  const buildThreadErrorReturn = (errRes, fallbackThreadObj = null, totalHint = 0) => {
    const errInfo = classifyGithubApiError(errRes, effectiveToken);
    const errorCategory = authExpiredDegraded ? (errInfo.errorCategory || 'auth_expired') : errInfo.errorCategory;
    const rateLimit = errRes?.rateLimit || errInfo.rateLimit || parseGithubRateLimitHeaders({});
    if (cached && cached.payload && cached.payload.thread) {
      const cachedAtMs = Number(cached.payload.syncedAt || cached.fetchedAt) || 0;
      return {
        ...cached.payload,
        ok: false,
        status: errRes?.status || 0,
        reason: errInfo.reason,
        errorCategory,
        rateLimit,
        message: errInfo.message,
        authReady,
        authLogin,
        ...(authExpiredDegraded ? { authExpired: true, degradedToAnonymous: true } : {}),
        cachedFallback: true,
        cachedAtMs
      };
    }
    // 进程重启后若内存 thread 缓存为空，尝试从内存/磁盘全量快照捞回该帖主楼元数据做降级展示
    let snapThread = fallbackThreadObj;
    let snapCachedAtMs = 0;
    if (!snapThread) {
      const useDiskCache = shouldUseHubDiskCache(opts, apiBase);
      const diskCachePath = useDiskCache ? resolveHubThreadsCachePath(opts) : '';
      const snapshotKey = String(opts.snapshotKey || `${apiBase}|${diskCachePath || 'mem'}`);
      let snap = hubFullSnapshotCache.get(snapshotKey) || null;
      if (!snap && diskCachePath) {
        snap = readHubThreadsDiskSnapshot(diskCachePath);
        if (snap) hubFullSnapshotCache.set(snapshotKey, snap);
      }
      if (snap && snap.threadsMap instanceof Map && snap.threadsMap.has(num)) {
        snapThread = snap.threadsMap.get(num);
        snapCachedAtMs = Number(snap.lastSyncedAt) || 0;
      }
    }
    return {
      ok: false,
      mode: 'thread',
      repo: COMMUNITY_REPO_FULL,
      number: num,
      issueNumber: num,
      issueUrl: snapThread?.htmlUrl || `${COMMUNITY_REPO_URL}/issues/${num}`,
      totalComments: Math.max(totalHint, Number(snapThread?.commentsCount) || 0),
      status: errRes?.status || 0,
      reason: errInfo.reason,
      errorCategory,
      rateLimit,
      message: errInfo.message,
      authReady,
      authLogin,
      ...(authExpiredDegraded ? { authExpired: true, degradedToAnonymous: true } : {}),
      cachedFallback: Boolean(snapThread),
      cachedAtMs: snapCachedAtMs,
      thread: snapThread,
      comments: []
    };
  };

  if (!issueRes.ok || !issueRes.data || typeof issueRes.data !== 'object') {
    return buildThreadErrorReturn(issueRes, null, 0);
  }

  const repoApiBase = resolveRepoApiBase(apiBase);
  const issueData = issueRes.data;
  const isPr = Boolean(issueData.pull_request);
  const totalCommentsHint = Math.max(0, Number(issueData.comments) || 0);
  const nextIssueEtag = issueRes.etag || cached?.issueEtag || '';
  let nextLastPageUrl = '';
  let nextLastPageEtag = '';
  const mergedMap = new Map();

  const ingestPageItems = (items, pageNum) => {
    if (!Array.isArray(items)) return;
    items.forEach((rawItem, idx) => {
      const floor = (pageNum - 1) * perPage + idx + 1;
      const norm = normalizeLoungeCommentRecord(rawItem, floor, num);
      if (norm) mergedMap.set(norm.commentId, norm);
    });
  };

  // 并行拉取 PR 专属详情（仅当 pull_request 存在）与全量评论分页
  const prDetailPromise = isPr
    ? requestGithubJsonAsync({
      url: `${repoApiBase}/pulls/${num}`,
      method: 'GET',
      headers: makeApiHeaders(''),
      tokenToMask: effectiveToken
    }, opts)
    : Promise.resolve(null);

  const expectedPages = totalCommentsHint > 0
    ? Math.min(maxPages, Math.max(1, Math.ceil(totalCommentsHint / perPage)))
    : 0;

  let commentsPagesPromise = Promise.resolve([]);
  if (expectedPages === 1) {
    const page1Url = `${repoApiBase}/issues/${num}/comments?per_page=${perPage}&page=1`;
    nextLastPageUrl = page1Url;
    const reuseEtag = (!force && cached && cached.lastPageUrl === page1Url && cached.totalComments === totalCommentsHint)
      ? cached.lastPageEtag
      : '';
    commentsPagesPromise = requestGithubJsonAsync({
      url: page1Url,
      method: 'GET',
      headers: makeApiHeaders(reuseEtag),
      tokenToMask: effectiveToken
    }, opts).then((res) => [{ page: 1, res }]);
  } else if (expectedPages > 1) {
    const pages = [];
    for (let p = 1; p <= expectedPages; p += 1) pages.push(p);
    commentsPagesPromise = runPagedConcurrentFetch(
      pages,
      (p) => requestGithubJsonAsync({
        url: `${repoApiBase}/issues/${num}/comments?per_page=${perPage}&page=${p}`,
        method: 'GET',
        headers: makeApiHeaders(''),
        tokenToMask: effectiveToken
      }, opts),
      COMMUNITY_THREAD_PAGE_CONCURRENCY
    );
  }

  const [prDetailRes, commentPageResults] = await Promise.all([prDetailPromise, commentsPagesPromise]);

  let prDetailMeta = null;
  if (isPr && prDetailRes && prDetailRes.ok && prDetailRes.data && typeof prDetailRes.data === 'object') {
    const pr = prDetailRes.data;
    prDetailMeta = {
      isPr: true,
      draft: Boolean(pr.draft),
      merged: Boolean(pr.merged || pr.merged_at),
      mergedAt: pr.merged_at || null,
      headLabel: String(pr.head?.label || pr.head?.ref || ''),
      baseRef: String(pr.base?.ref || 'main'),
      additions: pr.additions,
      deletions: pr.deletions,
      changedFiles: pr.changed_files,
      mergeableState: String(pr.mergeable_state || '')
    };
  }

  const thread = normalizeLoungeThreadRecord(issueData, prDetailMeta);
  let latestRateLimit = issueRes.rateLimit || parseGithubRateLimitHeaders({});

  if (expectedPages > 0 && commentPageResults.length > 0) {
    // 单页 ETag 304 复用
    if (expectedPages === 1 && !force && (commentPageResults[0].res.notModified || commentPageResults[0].res.status === 304) && cached) {
      cached.fetchedAt = nowMs;
      cached.issueEtag = nextIssueEtag;
      return {
        ...cached.payload,
        status: 304,
        fromCache: true,
        notModified: true,
        etag: nextIssueEtag,
        rateLimit: commentPageResults[0].res.rateLimit || latestRateLimit,
        errorCategory: authExpiredDegraded ? 'auth_expired' : null,
        authReady,
        authLogin,
        ...(authExpiredDegraded ? { authExpired: true, degradedToAnonymous: true } : {})
      };
    }

    // 校验首页或全部页请求状态
    const firstFailed = commentPageResults.find((entry) => !entry.res.ok || !Array.isArray(entry.res.data));
    if (firstFailed && commentPageResults.every((entry) => !entry.res.ok || !Array.isArray(entry.res.data))) {
      return buildThreadErrorReturn(firstFailed.res, thread, totalCommentsHint);
    }

    for (const { page, res } of commentPageResults) {
      if (res.rateLimit && (res.rateLimit.limit !== null || res.rateLimit.remaining !== null)) {
        latestRateLimit = res.rateLimit;
      }
      if (res.ok && Array.isArray(res.data)) {
        ingestPageItems(res.data, page);
        if (page === expectedPages) {
          nextLastPageEtag = res.etag || '';
        }
      }
    }

    // 若最后一页返回满页且响应头仍提示 rel="next"，继续补拉至末尾（不超过 maxPages）确保一楼不漏
    let tailEntry = commentPageResults[commentPageResults.length - 1];
    let currentTailPage = expectedPages;
    while (
      tailEntry
      && tailEntry.res.ok
      && Array.isArray(tailEntry.res.data)
      && tailEntry.res.data.length >= perPage
      && parseGithubLinkHasNext(tailEntry.res.link)
      && currentTailPage < maxPages
    ) {
      currentTailPage += 1;
      const extraRes = await requestGithubJsonAsync({
        url: `${repoApiBase}/issues/${num}/comments?per_page=${perPage}&page=${currentTailPage}`,
        method: 'GET',
        headers: makeApiHeaders(''),
        tokenToMask: effectiveToken
      }, opts);
      if (extraRes.rateLimit && (extraRes.rateLimit.limit !== null || extraRes.rateLimit.remaining !== null)) {
        latestRateLimit = extraRes.rateLimit;
      }
      if (!extraRes.ok || !Array.isArray(extraRes.data) || extraRes.data.length === 0) break;
      ingestPageItems(extraRes.data, currentTailPage);
      tailEntry = { page: currentTailPage, res: extraRes };
    }
  }

  // 按时间升序 100% 返回该帖从 #L1 到最新一楼的全部楼层（不再截断为 60 条）
  const comments = Array.from(mergedMap.values())
    .sort((a, b) => (a.createdMs - b.createdMs) || (a.commentId - b.commentId))
    .map((item, idx) => ({
      ...item,
      floor: idx + 1
    }));

  const totalComments = Math.max(totalCommentsHint, comments.length);

  const resultPayload = {
    ok: true,
    mode: 'thread',
    repo: COMMUNITY_REPO_FULL,
    status: 200,
    notModified: false,
    etag: nextIssueEtag,
    rateLimit: latestRateLimit,
    errorCategory: authExpiredDegraded ? 'auth_expired' : null,
    number: num,
    issueNumber: num,
    issueUrl: thread?.htmlUrl || `${COMMUNITY_REPO_URL}/issues/${num}`,
    syncedAt: nowMs,
    fromCache: false,
    cachedFallback: false,
    authReady,
    authLogin,
    ...(authExpiredDegraded ? { authExpired: true, degradedToAnonymous: true } : {}),
    totalComments,
    thread,
    comments
  };

  loungeFeedCache.set(cacheKey, {
    fetchedAt: nowMs,
    issueEtag: nextIssueEtag,
    lastPageUrl: nextLastPageUrl,
    lastPageEtag: nextLastPageEtag,
    totalComments,
    payload: resultPayload
  });

  return resultPayload;
}

/**
 * 接口 8：拉取官方仓库全量 GitHub Issues & PRs 广场（mode: 'index'）或单帖详情与全量评论楼层（mode: 'thread'）。
 * 默认 mode = payload.number ? 'thread' : 'index'。
 */
async function fetchCommunityLoungeFeed(payload = {}, options = {}) {
  const bodyObj = (payload && typeof payload === 'object') ? payload : {};
  const opts = (options && typeof options === 'object') ? options : {};
  const rawMode = typeof bodyObj.mode === 'string' ? bodyObj.mode.trim().toLowerCase() : '';
  const hasNumber = bodyObj.number !== undefined && bodyObj.number !== null && String(bodyObj.number).trim() !== '';
  const mode = rawMode === 'thread'
    ? 'thread'
    : (rawMode === 'index' ? 'index' : (hasNumber ? 'thread' : 'index'));

  const authCtx = await resolveLoungeReadAuth(bodyObj, opts);
  if (mode === 'thread') {
    return await fetchCommunityLoungeThreadFeed(bodyObj, opts, authCtx);
  }
  return await fetchCommunityLoungeIndexFeed(bodyObj, opts, authCtx);
}

/**
 * 校验正整数 GitHub 评论 ID。
 */
function parsePositiveCommentId(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  const num = Number(raw);
  if (!Number.isSafeInteger(num) || num < 1) return null;
  return num;
}

/**
 * 内部实现：向 GitHub Issue/PR 主楼或评论楼层发送真实 Reaction（支持 Token 与本机 gh api 双通道）。
 */
async function submitCommunityLoungeReaction(bodyObj, opts) {
  const content = String(bodyObj.content || '').trim();
  if (!ALLOWED_GITHUB_REACTION_SET.has(content)) {
    return {
      ok: false,
      action: 'react',
      reason: 'invalid_reaction',
      message: `Reaction content must be one of: ${ALLOWED_GITHUB_REACTIONS.join(', ')}.`
    };
  }

  const rawTargetType = String(bodyObj.targetType || '').trim().toLowerCase();
  const parsedCommentId = parsePositiveCommentId(bodyObj.commentId);
  const parsedNumber = parsePositiveIssueNumber(bodyObj.number);

  let targetType = '';
  if (rawTargetType === 'comment') {
    targetType = 'comment';
  } else if (rawTargetType === 'issue' || rawTargetType === 'pr' || rawTargetType === 'thread') {
    targetType = 'issue';
  } else if (!rawTargetType) {
    targetType = parsedCommentId ? 'comment' : 'issue';
  } else {
    return {
      ok: false,
      action: 'react',
      reason: 'invalid_target_type',
      message: 'targetType must be "issue" or "comment".'
    };
  }

  let apiPath = '';
  let ghApiPath = '';
  if (targetType === 'comment') {
    if (!parsedCommentId) {
      return {
        ok: false,
        action: 'react',
        targetType: 'comment',
        reason: 'invalid_comment_id',
        message: 'commentId must be a positive integer.'
      };
    }
    apiPath = `/repos/${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}/issues/comments/${parsedCommentId}/reactions`;
    ghApiPath = `repos/${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}/issues/comments/${parsedCommentId}/reactions`;
  } else {
    if (!parsedNumber) {
      return {
        ok: false,
        action: 'react',
        targetType: 'issue',
        reason: 'invalid_number',
        message: 'Target issue/PR number must be an integer between 1 and 999999.'
      };
    }
    apiPath = `/repos/${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}/issues/${parsedNumber}/reactions`;
    ghApiPath = `repos/${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}/issues/${parsedNumber}/reactions`;
  }

  const explicitToken = sanitizeGithubToken(bodyObj.githubToken || opts.githubToken);
  const oauthRec = explicitToken ? null : readSavedOAuthRecord(opts);
  const oauthToken = oauthRec?.token || '';
  const savedPat = (explicitToken || oauthToken) ? '' : readSavedTokenSafely(opts);
  const effectiveToken = explicitToken || oauthToken || savedPat;
  const authSource = explicitToken ? 'pat' : (oauthToken ? 'oauth-browser' : (savedPat ? 'pat' : ''));

  if (effectiveToken) {
    const apiRes = await requestGithubApiPostAsync(
      apiPath,
      { content },
      effectiveToken,
      opts
    );
    if (apiRes.ok) {
      invalidateLoungeCachesAfterWrite(parsedNumber);
      return {
        ok: true,
        action: 'react',
        targetType,
        ...(parsedNumber ? { number: parsedNumber } : {}),
        ...(parsedCommentId ? { commentId: parsedCommentId } : {}),
        content,
        channel: 'github-api',
        authSource,
        reactionId: Number(apiRes.data?.id) || null,
        alreadyReacted: apiRes.status === 200
      };
    }
    const errInfo = classifyGithubApiError(apiRes, effectiveToken);
    return {
      ok: false,
      action: 'react',
      targetType,
      ...(parsedNumber ? { number: parsedNumber } : {}),
      ...(parsedCommentId ? { commentId: parsedCommentId } : {}),
      content,
      channel: 'github-api',
      authSource,
      reason: errInfo.reason,
      message: errInfo.message,
      status: apiRes.status || 0
    };
  }

  const cap = await getCommunitySubmitCapability({
    ...opts,
    force: opts.forceGhDetect === true
  });
  if (!cap.ghAvailable || !cap.ghAuthenticated) {
    return {
      ok: false,
      action: 'react',
      targetType,
      ...(parsedNumber ? { number: parsedNumber } : {}),
      ...(parsedCommentId ? { commentId: parsedCommentId } : {}),
      content,
      reason: 'auth_required',
      message: 'Please connect GitHub via one-click browser auth or gh CLI before reacting.'
    };
  }

  const foundGh = typeof opts.ghRunner === 'function' ? { path: 'gh' } : findGhExecutable(opts);
  const args = [
    'api',
    '-X',
    'POST',
    '-H',
    'Accept: application/vnd.github+json',
    ghApiPath,
    '-f',
    `content=${content}`
  ];
  const execRes = await runGhExecAsync(args, {
    ...opts,
    resolvedGhPath: foundGh.path || undefined,
    timeoutMs: opts.submitTimeoutMs ?? GH_SUBMIT_TIMEOUT_MS
  });
  if (!execRes.ok) {
    return {
      ok: false,
      action: 'react',
      targetType,
      ...(parsedNumber ? { number: parsedNumber } : {}),
      ...(parsedCommentId ? { commentId: parsedCommentId } : {}),
      content,
      channel: 'gh-cli',
      reason: 'gh_react_failed',
      message: redactErrorMessage(execRes.stderr || execRes.stdout || 'Failed to add reaction via gh CLI')
    };
  }

  let reactionData = null;
  try {
    reactionData = JSON.parse(String(execRes.stdout || '').trim());
  } catch {
    reactionData = null;
  }
  invalidateLoungeCachesAfterWrite(parsedNumber);
  return {
    ok: true,
    action: 'react',
    targetType,
    ...(parsedNumber ? { number: parsedNumber } : {}),
    ...(parsedCommentId ? { commentId: parsedCommentId } : {}),
    content,
    channel: 'gh-cli',
    reactionId: Number(reactionData?.id) || null
  };
}

/**
 * 接口 9：向官方仓库任意指定 Issue 或 PR（默认 #161）真实发表一条跟帖评论，或当 action === 'react' 时发送真实 GitHub Reaction。
 * 严格锁死目标仓库，校验 number 为 1..999999 正整数、正文非空、长度 <= 800 且无敏感路径/密钥，发送成功后立即清理短期读缓存。
 */
async function submitCommunityLoungeComment(payload = {}, options = {}) {
  const bodyObj = (payload && typeof payload === 'object') ? payload : {};
  const opts = (options && typeof options === 'object') ? options : {};

  if (String(bodyObj.action || '').trim().toLowerCase() === 'react') {
    return await submitCommunityLoungeReaction(bodyObj, opts);
  }

  const hasExplicitNumber = bodyObj.number !== undefined && bodyObj.number !== null && String(bodyObj.number).trim() !== '';
  const targetNumber = hasExplicitNumber
    ? parsePositiveIssueNumber(bodyObj.number)
    : COMMUNITY_LOUNGE_ISSUE_NUMBER;
  if (!targetNumber) {
    return {
      ok: false,
      reason: 'invalid_number',
      message: 'Target issue/PR number must be an integer between 1 and 999999.'
    };
  }

  const rawBody = String(bodyObj.body == null ? '' : bodyObj.body).trim();
  if (!rawBody) {
    return {
      ok: false,
      reason: 'invalid_body',
      message: 'Comment body cannot be empty.'
    };
  }
  if (rawBody.length > COMMUNITY_LOUNGE_COMMENT_MAX_LEN) {
    return {
      ok: false,
      reason: 'body_too_long',
      message: `Comment body must be ${COMMUNITY_LOUNGE_COMMENT_MAX_LEN} characters or fewer.`
    };
  }
  if (SENSITIVE_LEAK_RE.test(rawBody)) {
    return {
      ok: false,
      reason: 'sensitive',
      message: 'Blocked potential local private path or secret token.'
    };
  }

  const explicitToken = sanitizeGithubToken(bodyObj.githubToken || opts.githubToken);
  const oauthRec = explicitToken ? null : readSavedOAuthRecord(opts);
  const oauthToken = oauthRec?.token || '';
  const savedPat = (explicitToken || oauthToken) ? '' : readSavedTokenSafely(opts);
  const effectiveToken = explicitToken || oauthToken || savedPat;
  const authSource = explicitToken ? 'pat' : (oauthToken ? 'oauth-browser' : (savedPat ? 'pat' : ''));

  if (effectiveToken) {
    const apiRes = await requestGithubApiPostAsync(
      `/repos/${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}/issues/${targetNumber}/comments`,
      { body: rawBody },
      effectiveToken,
      opts
    );
    if (apiRes.ok && apiRes.data && apiRes.data.id) {
      invalidateLoungeCachesAfterWrite(targetNumber);
      const normalized = normalizeLoungeCommentRecord(apiRes.data, null, targetNumber);
      if (normalized) {
        normalized.threadNumber = targetNumber;
      }
      return {
        ok: true,
        number: targetNumber,
        channel: 'github-api',
        authSource,
        comment: normalized
      };
    }
    const errInfo = classifyGithubApiError(apiRes, effectiveToken);
    return {
      ok: false,
      number: targetNumber,
      channel: 'github-api',
      authSource,
      reason: errInfo.reason,
      message: errInfo.message,
      status: apiRes.status || 0
    };
  }

  const cap = await getCommunitySubmitCapability({
    ...opts,
    force: opts.forceGhDetect === true
  });
  if (!cap.ghAvailable || !cap.ghAuthenticated) {
    return {
      ok: false,
      number: targetNumber,
      reason: 'auth_required',
      message: 'Please connect GitHub via one-click browser auth or gh CLI before posting directly.'
    };
  }

  const foundGh = typeof opts.ghRunner === 'function' ? { path: 'gh' } : findGhExecutable(opts);
  const args = [
    'api',
    `repos/${COMMUNITY_REPO_OWNER}/${COMMUNITY_REPO_NAME}/issues/${targetNumber}/comments`,
    '-f',
    `body=${rawBody}`
  ];
  const execRes = await runGhExecAsync(args, {
    ...opts,
    resolvedGhPath: foundGh.path || undefined,
    timeoutMs: opts.submitTimeoutMs ?? GH_SUBMIT_TIMEOUT_MS
  });
  if (!execRes.ok) {
    return {
      ok: false,
      number: targetNumber,
      channel: 'gh-cli',
      reason: 'gh_comment_failed',
      message: redactErrorMessage(execRes.stderr || execRes.stdout || 'Failed to post comment via gh CLI')
    };
  }

  let createdData = null;
  try {
    createdData = JSON.parse(String(execRes.stdout || '').trim());
  } catch {
    createdData = null;
  }
  invalidateLoungeCachesAfterWrite(targetNumber);
  const normalized = normalizeLoungeCommentRecord(createdData, null, targetNumber);
  if (normalized) {
    normalized.threadNumber = targetNumber;
    return {
      ok: true,
      number: targetNumber,
      channel: 'gh-cli',
      comment: normalized
    };
  }
  return {
    ok: false,
    number: targetNumber,
    channel: 'gh-cli',
    reason: 'gh_parse_comment_failed',
    message: 'Comment may have been created, but response JSON could not be parsed.'
  };
}

module.exports = {
  COMMUNITY_REPO_OWNER,
  COMMUNITY_REPO_NAME,
  COMMUNITY_REPO_FULL,
  COMMUNITY_REPO_URL,
  COMMUNITY_LOUNGE_ISSUE_NUMBER,
  COMMUNITY_LOUNGE_ISSUE_URL,
  COMMUNITY_LOUNGE_FEED_CACHE_TTL_MS,
  COMMUNITY_LOUNGE_INDEX_CACHE_TTL_MS,
  COMMUNITY_LOUNGE_COMMENT_MAX_LEN,
  COMMUNITY_HUB_THREADS_CACHE_FILENAME,
  COMMUNITY_INDEX_PER_PAGE,
  COMMUNITY_INDEX_MAX_PAGES,
  COMMUNITY_THREAD_PER_PAGE,
  COMMUNITY_THREAD_MAX_PAGES,
  ALLOWED_GITHUB_REACTIONS,
  COMMUNITY_DEFAULT_API_BASE,
  COMMUNITY_DEFAULT_OAUTH_BASE,
  COMMUNITY_DEFAULT_OAUTH_CLIENT_ID,
  COMMUNITY_OAUTH_FILENAME,
  COMMUNITY_OAUTH_SCOPE,
  GITHUB_DEVICE_VERIFICATION_URL,
  GH_STATUS_CACHE_TTL_MS,
  GH_STATUS_TIMEOUT_MS,
  ISSUE_CATEGORY_PREFIX,
  clearCommunitySubmitCapabilityCache,
  clearCommunityLoungeFeedCache,
  clearCanonicalRepoApiCache,
  resolveRepoApiBase,
  parseGithubRateLimitHeaders,
  classifyGithubErrorCategory,
  upsertCreatedThreadIntoSnapshots,
  computeSafeSinceIso,
  sanitizeGithubToken,
  redactErrorMessage,
  normalizePlatformName,
  sanitizeRuntimeMeta,
  buildSanitizedEnvSignature,
  appendEnvSignatureIfMissing,
  formatIssueTitle,
  validatePrHeadSpec,
  validatePrBaseSpec,
  ensurePrChecklistInBody,
  parsePositiveIssueNumber,
  parsePositiveCommentId,
  parseGithubLinkLastPage,
  parseGithubLinkHasNext,
  resolveHubThreadsCachePath,
  readHubThreadsDiskSnapshot,
  writeHubThreadsDiskSnapshot,
  extractThreadNumberFromComment,
  normalizeGithubReactions,
  normalizeLoungeThreadRecord,
  normalizeLoungeCommentRecord,
  findGhExecutable,
  runGhExecAsync,
  parseGhAuthStatusLogin,
  resolveOAuthStorePath,
  readSavedOAuthRecord,
  writeSavedOAuthRecord,
  clearSavedOAuthRecord,
  getCommunitySubmitCapability,
  requestGithubJsonAsync,
  requestGithubApiPostAsync,
  fetchGithubAuthenticatedUserLogin,
  tryOpenBrowserDirect,
  startGhWebBrowserAuthEngine,
  startGithubBrowserAuth,
  pollGithubBrowserAuth,
  cancelGithubBrowserAuth,
  disconnectGithubBrowserAuth,
  submitCommunityIssue,
  submitCommunityPr,
  fetchCommunityLoungeFeed,
  submitCommunityLoungeComment
};
