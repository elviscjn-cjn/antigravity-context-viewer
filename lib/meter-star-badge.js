'use strict';

/**
 * 5K 纪念赛博铭牌、免 OAuth 真实校验、本机 gh 一键点 Star 与单次永久封存模块 (lib/meter-star-badge.js)
 *
 * 核心职责：
 * 1. 通过匿名公开的 GitHub REST API 查询仓库实时 Star 总数，并在本地持久化缓存 6 小时；
 * 2. 静默探测本机已登录的 GitHub CLI (`gh`) 并缓存结果 10 分钟，支持插件内一键真点 Star 并自动铸造铭牌；
 * 3. 通过免 OAuth 的 `GET /users/{username}/starred`（携带 `Accept: application/vnd.github.star+json`）
 *    真实核验指定 GitHub 用户是否已 Star 官方仓库，读取 `starred_at` 并计算/永久锁定成员编号；
 * 4. 严格锁死「一机单次永久绑定」：禁止改绑其他账号、写入本机机器指纹封条 `cyber-nameplate-seal.json`
 *    防止跨机拷贝传播、并拦截非作者机器冒填仓库作者保留账号 `elviscjn-cjn`；
 * 5. 所有网络超时、离线、403/429 限流或 gh 缺失均静默降级，绝不抛未捕获异常、绝不触发阻塞弹窗。
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const http = require('node:http');
const https = require('node:https');
const { execFile } = require('node:child_process');

const STAR_BADGE_REPO_OWNER = 'elviscjn-cjn';
const STAR_BADGE_REPO_NAME = 'antigravity-context-viewer';
const STAR_BADGE_REPO_FULL = `${STAR_BADGE_REPO_OWNER}/${STAR_BADGE_REPO_NAME}`;
const STAR_BADGE_REPO_URL = `https://github.com/${STAR_BADGE_REPO_FULL}`;
const STAR_BADGE_RESERVED_AUTHOR = STAR_BADGE_REPO_OWNER;
const STAR_BADGE_DEFAULT_API_BASE = 'https://api.github.com';
const STAR_BADGE_USER_AGENT = 'Antigravity-Context-Viewer';

const STAR_BADGE_FOUNDER_LIMIT = 5000;
const STAR_BADGE_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 21600000 ms (6 小时)
const STAR_BADGE_GH_DETECT_CACHE_TTL_MS = 10 * 60 * 1000; // 600000 ms (10 分钟)
const STAR_BADGE_GH_DETECT_TIMEOUT_MS = 3000;
const STAR_BADGE_RECENT_STAR_WINDOW_MS = 36 * 60 * 60 * 1000; // 36 小时内视为新转化 Star 用户
const STAR_BADGE_REPO_GENESIS_MS = Date.parse('2026-11-09T00:00:00Z');
const STAR_BADGE_FETCH_TIMEOUT_MS = 5500;
const STAR_BADGE_MAX_PAGES = 6;
const STAR_BADGE_PER_PAGE = 100;
const STAR_BADGE_FALLBACK_STARS = 3201;
const STAR_BADGE_MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
const CYBER_NAMEPLATE_SEAL_FILENAME = 'cyber-nameplate-seal.json';

// GitHub 标准用户名格式：1..39 位字母数字或内部单连字符，首尾不得为连字符
const GITHUB_USERNAME_RE = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;
const FINGERPRINT_HEX_RE = /^[a-f0-9]{16}$/i;

const STAR_BADGE_DEFAULTS = Object.freeze({
  username: '',
  claimed: false,
  badgeNumber: null,
  tier: null,
  starredAt: null,
  claimedAt: null,
  founderThemeActive: false,
  hideCornerProgress: false,
  cachedStars: null,
  cachedAt: 0,
  machineFingerprint: null
});

let ghDetectCache = {
  checkedAt: 0,
  available: false,
  username: null,
  key: ''
};

/**
 * 清空本机 gh CLI 登录态内存缓存（供测试或显式刷新使用）。
 */
function clearGhCliDetectCache() {
  ghDetectCache = {
    checkedAt: 0,
    available: false,
    username: null,
    key: ''
  };
}

/**
 * 格式化赛博铭牌编号：小于 10000 时补零为 4 位（如 11 -> "0011"）。
 * @param {unknown} num
 * @returns {string}
 */
function formatBadgeNumber(num) {
  const n = Math.floor(Number(num));
  if (!Number.isInteger(n) || n < 1) return '';
  return n < 10000 ? String(n).padStart(4, '0') : String(n);
}

/**
 * 校验 GitHub 用户名是否符合官方标准格式。
 * @param {unknown} raw
 * @returns {boolean}
 */
function isValidGithubUsername(raw) {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 39) return false;
  return GITHUB_USERNAME_RE.test(trimmed);
}

/**
 * 规范化可选 ISO 时间字符串。
 * @param {unknown} raw
 * @returns {string|null}
 */
function normalizeIsoTimestamp(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Date.parse(trimmed);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).toISOString();
}

/**
 * 安全获取当前系统用户名。
 * @param {object} [options]
 * @returns {string}
 */
function getSafeOsUsername(options = {}) {
  if (typeof options.osUsername === 'string') return options.osUsername.trim();
  try {
    const info = os.userInfo();
    if (info && typeof info.username === 'string' && info.username.trim()) {
      return info.username.trim();
    }
  } catch { }
  return String(process.env.USERNAME || process.env.USER || '').trim();
}

/**
 * 计算当前设备的机器指纹（sha256(os.hostname() + '|' + os.userInfo().username) 前 16 位）。
 * 支持单元测试通过 `options.machineFingerprint` / `options.hostname` / `options.osUsername` 覆盖。
 * @param {object} [options]
 * @returns {string}
 */
function computeMachineFingerprint(options = {}) {
  if (typeof options.machineFingerprint === 'string' && options.machineFingerprint.trim()) {
    return options.machineFingerprint.trim().toLowerCase();
  }
  const hostname = typeof options.hostname === 'string' ? options.hostname : os.hostname();
  const osUser = getSafeOsUsername(options);
  return crypto
    .createHash('sha256')
    .update(`${hostname}|${osUser}`)
    .digest('hex')
    .slice(0, 16);
}

/**
 * 解析机器指纹封条目录，默认落盘到 getStateDir()，测试传入独立目录/settingsPath 时优先隔离到同目录。
 * @param {object} [options]
 * @returns {string}
 */
function resolveSealDir(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  if (typeof opts.sealDir === 'string' && opts.sealDir.trim()) {
    return path.resolve(opts.sealDir.trim());
  }
  if (typeof opts.stateDir === 'string' && opts.stateDir.trim()) {
    return path.resolve(opts.stateDir.trim());
  }
  if (typeof opts.settingsPath === 'string' && opts.settingsPath.trim()) {
    return path.dirname(path.resolve(opts.settingsPath.trim()));
  }
  const dirLike = opts.targetDir || opts.agDir;
  if (typeof dirLike === 'string' && dirLike.trim()) {
    const resolved = path.resolve(dirLike.trim());
    return resolved.endsWith('.json') ? path.dirname(resolved) : resolved;
  }
  try {
    const asarEngine = require('./asar-engine');
    if (asarEngine && typeof asarEngine.getStateDir === 'function') {
      return asarEngine.getStateDir();
    }
  } catch { }
  const envState = String(process.env.AG_METER_STATE_DIR || '').trim();
  if (envState) return path.resolve(envState);
  const home = os.homedir();
  if (process.platform === 'win32') {
    return path.join(process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'AntigravityContextMeter');
  }
  if (process.platform === 'darwin') {
    return path.join(home, 'Library', 'Application Support', 'AntigravityContextMeter');
  }
  return path.join(process.env.XDG_STATE_HOME || path.join(home, '.local', 'state'), 'AntigravityContextMeter');
}

/**
 * 获取机器指纹封条完整文件路径。
 * @param {object} [options]
 * @returns {string}
 */
function resolveSealFilePath(options = {}) {
  return path.join(resolveSealDir(options), CYBER_NAMEPLATE_SEAL_FILENAME);
}

/**
 * 读取本地机器指纹封条文件。
 * @param {object} [options]
 * @returns {object|null}
 */
function readMachineSeal(options = {}) {
  try {
    const sealPath = resolveSealFilePath(options);
    if (!fs.existsSync(sealPath)) return null;
    const raw = fs.readFileSync(sealPath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * 写入本地机器指纹封条文件（原子替换写入）。
 * @param {object} badgeState
 * @param {object} [options]
 * @returns {{ ok: boolean, path: string, fingerprint: string }}
 */
function writeMachineSeal(badgeState, options = {}) {
  const clean = sanitizeStarBadgeSettings(badgeState);
  const sealPath = resolveSealFilePath(options);
  const fp = computeMachineFingerprint(options);
  const nowIso = new Date(Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now()).toISOString();
  const payload = {
    version: 1,
    fingerprint: fp,
    username: clean.username,
    badgeNumber: clean.badgeNumber,
    tier: clean.tier,
    claimedAt: clean.claimedAt || nowIso,
    sealedAt: nowIso
  };
  try {
    fs.mkdirSync(path.dirname(sealPath), { recursive: true });
    const tmpPath = `${sealPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
    try {
      fs.renameSync(tmpPath, sealPath);
    } catch {
      fs.writeFileSync(sealPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
      try { fs.unlinkSync(tmpPath); } catch { }
    }
    return { ok: true, path: sealPath, fingerprint: fp, seal: payload };
  } catch {
    return { ok: false, path: sealPath, fingerprint: fp, seal: null };
  }
}

/**
 * 净化并标准化持久化的 starBadge 设置对象。
 * 未领取时强制关闭 founderThemeActive，避免手工篡改或损坏状态导致异常解锁。
 * @param {unknown} raw
 * @returns {object}
 */
function sanitizeStarBadgeSettings(raw) {
  const src = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  const rawUsername = typeof src.username === 'string' ? src.username.trim() : '';
  const username = isValidGithubUsername(rawUsername) ? rawUsername : '';

  const numRaw = src.badgeNumber === null || src.badgeNumber === undefined || src.badgeNumber === ''
    ? null
    : Number(src.badgeNumber);
  const validBadgeNumber = Number.isInteger(numRaw) && numRaw >= 1 && numRaw <= 100000000
    ? numRaw
    : null;

  const claimed = src.claimed === true && Boolean(username) && validBadgeNumber !== null;
  const badgeNumber = claimed ? validBadgeNumber : null;
  const tier = claimed
    ? ((src.tier === 'founder' || src.tier === 'early')
      ? src.tier
      : (badgeNumber <= STAR_BADGE_FOUNDER_LIMIT ? 'founder' : 'early'))
    : null;

  const starredAt = claimed ? normalizeIsoTimestamp(src.starredAt) : null;
  const claimedAt = claimed ? normalizeIsoTimestamp(src.claimedAt) : null;
  const founderThemeActive = claimed && src.founderThemeActive === true;
  const hideCornerProgress = src.hideCornerProgress === true;

  const starsRaw = src.cachedStars === null || src.cachedStars === undefined || src.cachedStars === ''
    ? null
    : Number(src.cachedStars);
  const cachedStars = Number.isInteger(starsRaw) && starsRaw >= 0 && starsRaw <= 100000000
    ? starsRaw
    : null;

  const cachedAtRaw = Number(src.cachedAt);
  const cachedAt = (cachedStars !== null && Number.isFinite(cachedAtRaw) && cachedAtRaw > 0)
    ? Math.floor(cachedAtRaw)
    : 0;

  const fpRaw = typeof src.machineFingerprint === 'string' ? src.machineFingerprint.trim().toLowerCase() : '';
  const machineFingerprint = claimed && fpRaw && (FINGERPRINT_HEX_RE.test(fpRaw) || fpRaw.length >= 6)
    ? fpRaw
    : null;

  return {
    username,
    claimed,
    badgeNumber,
    tier,
    starredAt,
    claimedAt,
    founderThemeActive,
    hideCornerProgress,
    cachedStars,
    cachedAt,
    machineFingerprint
  };
}

/**
 * 结合本机机器指纹封条核验已持久化的 starBadge 状态。
 * 若 settings.json 被直接拷贝到另一台设备导致封条缺失或指纹不匹配，拒绝承认已绑定状态。
 * @param {unknown} rawBadge
 * @param {object} [options]
 * @returns {{ badge: object, sealValid: boolean, sealMismatch: boolean }}
 */
function verifyStarBadgeWithSeal(rawBadge, options = {}) {
  const clean = sanitizeStarBadgeSettings(rawBadge);
  if (!clean.claimed) {
    return { badge: clean, sealValid: true, sealMismatch: false };
  }
  const currentFp = computeMachineFingerprint(options);
  const seal = readMachineSeal(options);
  const sealFp = typeof seal?.fingerprint === 'string' ? seal.fingerprint.trim().toLowerCase() : '';
  const sealUser = typeof seal?.username === 'string' ? seal.username.trim().toLowerCase() : '';
  const sealNum = Number(seal?.badgeNumber);

  const fpMatchesSeal = Boolean(sealFp) && sealFp === currentFp;
  const identityMatchesSeal = sealUser === clean.username.toLowerCase() && sealNum === clean.badgeNumber;
  const embeddedFpMatches = !clean.machineFingerprint || clean.machineFingerprint === currentFp;

  if (fpMatchesSeal && identityMatchesSeal && embeddedFpMatches) {
    return { badge: clean, sealValid: true, sealMismatch: false };
  }

  const downgraded = sanitizeStarBadgeSettings({
    username: '',
    claimed: false,
    badgeNumber: null,
    tier: null,
    starredAt: null,
    claimedAt: null,
    founderThemeActive: false,
    hideCornerProgress: clean.hideCornerProgress,
    cachedStars: clean.cachedStars,
    cachedAt: clean.cachedAt,
    machineFingerprint: null
  });
  return { badge: downgraded, sealValid: false, sealMismatch: true };
}

/**
 * 判定当前机器是否为仓库作者环境（防止非作者机器冒填 `elviscjn-cjn`）。
 * @param {object} [options]
 * @param {string|null} [detectedGhUser]
 * @returns {boolean}
 */
function isAuthorMachineEnvironment(options = {}, detectedGhUser = null) {
  const opts = options && typeof options === 'object' ? options : {};
  if (opts.isAuthorMachine === true) return true;
  if (opts.isAuthorMachine === false) return false;
  if (typeof detectedGhUser === 'string' && detectedGhUser.trim().toLowerCase() === STAR_BADGE_RESERVED_AUTHOR.toLowerCase()) {
    return true;
  }
  const osUser = getSafeOsUsername(opts).toLowerCase();
  if (osUser === 'elvis') return true;
  return false;
}

/**
 * 计算成员编号与分档。
 * - 无 starredAt 或距今 <= 36 小时（新转化 Star 用户）：直接取当前最新总 Star 数；
 * - 早于 36 小时（历史老用户）：基于创世时间 2026-11-09T00:00:00Z 到当前时间的平滑幂次曲线估算名次。
 * @param {object} params
 * @param {number} params.totalStars
 * @param {string|null} [params.starredAt]
 * @param {number} [params.nowMs]
 * @returns {{ badgeNumber: number, tier: 'founder'|'early', estimatedFromHistory: boolean }}
 */
function computeBadgeNumberAndTier({ totalStars, starredAt = null, nowMs = Date.now() }) {
  const safeTotal = Math.max(1, Number.isInteger(totalStars) && totalStars > 0 ? totalStars : STAR_BADGE_FALLBACK_STARS);
  const tNow = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
  const parsedStarMs = typeof starredAt === 'string' && starredAt.trim() ? Date.parse(starredAt.trim()) : NaN;

  let badgeNumber = safeTotal;
  let estimatedFromHistory = false;

  if (Number.isFinite(parsedStarMs) && (tNow - parsedStarMs) > STAR_BADGE_RECENT_STAR_WINDOW_MS) {
    const span = Math.max(1, tNow - STAR_BADGE_REPO_GENESIS_MS);
    const rawRatio = (parsedStarMs - STAR_BADGE_REPO_GENESIS_MS) / span;
    const clampedRatio = Math.min(0.99, Math.max(0.01, rawRatio));
    badgeNumber = Math.max(1, Math.min(safeTotal, Math.round(safeTotal * Math.pow(clampedRatio, 1.35))));
    estimatedFromHistory = true;
  }

  const tier = badgeNumber <= STAR_BADGE_FOUNDER_LIMIT ? 'founder' : 'early';
  return { badgeNumber, tier, estimatedFromHistory };
}

/**
 * 探测本机 GitHub CLI (`gh`) 可执行文件路径。
 * 检查 PATH 以及 Windows/macOS/Linux 常见安装路径。
 * @param {object} [options]
 * @returns {string}
 */
function findGhExecutablePath(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  if (typeof opts.ghPath === 'string' && opts.ghPath.trim()) {
    return opts.ghPath.trim();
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
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return candidate;
        }
      } catch { }
    }
  }

  const localAppData = String(env.LOCALAPPDATA || '').trim();
  const candidates = platform === 'win32'
    ? [
      'C:\\Program Files\\GitHub CLI\\gh.exe',
      'D:\\Tools\\gh\\bin\\gh.exe',
      ...(localAppData ? [path.join(localAppData, 'Programs', 'GitHub CLI', 'gh.exe')] : [])
    ]
    : [
      '/opt/homebrew/bin/gh',
      '/usr/local/bin/gh',
      '/usr/bin/gh'
    ];

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch { }
  }

  return platform === 'win32' ? 'gh.exe' : 'gh';
}

/**
 * 执行本机 gh CLI 子命令（支持单元测试注入 `options.ghRunner` Mock）。
 * @param {string[]} args
 * @param {object} [options]
 * @returns {Promise<{ ok: boolean, stdout: string, stderr: string, code: number }>}
 */
async function runGhCommandAsync(args, options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const timeoutMs = Math.max(500, Math.min(15000, Number(opts.ghTimeoutMs) || STAR_BADGE_GH_DETECT_TIMEOUT_MS));

  if (typeof opts.ghRunner === 'function') {
    try {
      const res = await opts.ghRunner(args, { timeoutMs });
      if (typeof res === 'string') {
        return { ok: true, stdout: res, stderr: '', code: 0 };
      }
      if (res && typeof res === 'object') {
        const ok = res.ok !== undefined ? Boolean(res.ok) : (Number(res.code ?? 0) === 0);
        return {
          ok,
          stdout: String(res.stdout ?? ''),
          stderr: String(res.stderr ?? ''),
          code: Number.isFinite(Number(res.code)) ? Number(res.code) : (ok ? 0 : 1)
        };
      }
      return { ok: false, stdout: '', stderr: 'invalid_mock_result', code: 1 };
    } catch (err) {
      return { ok: false, stdout: '', stderr: err?.message || 'gh_runner_failed', code: 1 };
    }
  }

  const ghBin = findGhExecutablePath(opts);
  return await new Promise((resolve) => {
    try {
      execFile(
        ghBin,
        args,
        { timeout: timeoutMs, windowsHide: true, maxBuffer: 512 * 1024 },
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

/**
 * 静默探测本机已登录的 GitHub CLI 用户名（超时 3s，默认缓存 10 分钟）。
 * @param {object} [options]
 * @returns {Promise<{ available: boolean, username: string|null, fromCache: boolean }>}
 */
async function detectGhCliLoginAsync(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const nowMs = Number.isFinite(Number(opts.nowMs)) ? Number(opts.nowMs) : Date.now();
  const hasCustomRunner = typeof opts.ghRunner === 'function';
  const cacheKey = String(opts.ghPath || 'default');

  if (
    !hasCustomRunner
    && opts.forceGhDetect !== true
    && opts.bypassGhCache !== true
    && ghDetectCache.key === cacheKey
    && ghDetectCache.checkedAt > 0
    && (nowMs - ghDetectCache.checkedAt) >= 0
    && (nowMs - ghDetectCache.checkedAt) < STAR_BADGE_GH_DETECT_CACHE_TTL_MS
  ) {
    return {
      available: ghDetectCache.available,
      username: ghDetectCache.username,
      fromCache: true
    };
  }

  const res = await runGhCommandAsync(['api', 'user', '--jq', '.login'], {
    ...opts,
    ghTimeoutMs: opts.ghTimeoutMs ?? STAR_BADGE_GH_DETECT_TIMEOUT_MS
  });

  const rawLogin = String(res.stdout || '').trim().split(/\r?\n/)[0]?.trim() || '';
  const valid = res.ok && isValidGithubUsername(rawLogin);
  const result = {
    available: valid,
    username: valid ? rawLogin : null,
    fromCache: false
  };

  if (!hasCustomRunner) {
    ghDetectCache = {
      checkedAt: nowMs,
      available: result.available,
      username: result.username,
      key: cacheKey
    };
  }

  return result;
}

/**
 * 通过本机已登录的 gh CLI 直接在 GitHub 上为官方仓库点亮 Star。
 * @param {object} [options]
 * @returns {Promise<{ ok: boolean, stderr: string }>}
 */
async function starRepoViaGhCliAsync(options = {}) {
  const res = await runGhCommandAsync(
    ['api', '-X', 'PUT', `/user/starred/${STAR_BADGE_REPO_OWNER}/${STAR_BADGE_REPO_NAME}`],
    {
      ...options,
      ghTimeoutMs: options.ghTimeoutMs ?? STAR_BADGE_FETCH_TIMEOUT_MS
    }
  );
  return { ok: res.ok, stderr: res.stderr };
}

function isLoopbackHost(hostname) {
  const h = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  return h === '127.0.0.1' || h === 'localhost' || h === '::1';
}

function parseRateLimitResetIso(headers) {
  if (!headers || typeof headers !== 'object') return null;
  const raw = typeof headers.get === 'function'
    ? (headers.get('x-ratelimit-reset') || headers.get('retry-after'))
    : (headers['x-ratelimit-reset'] || headers['X-RateLimit-Reset'] || headers['retry-after'] || headers['Retry-After']);
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return null;
  // 若值小于 1e9 视为 Retry-After 秒数，否则视为 Unix 秒时间戳
  const ms = num < 1000000000 ? Date.now() + num * 1000 : num * 1000;
  return new Date(ms).toISOString();
}

function resolveProxyConfigSafely(hostname) {
  if (isLoopbackHost(hostname)) return null;
  try {
    const proxyMod = require('./meter-proxy');
    if (proxyMod && typeof proxyMod.detectProxyConfig === 'function') {
      const info = proxyMod.detectProxyConfig({});
      if (info && info.enabled && info.httpProxy) {
        if (typeof proxyMod.matchesNoProxy === 'function' && proxyMod.matchesNoProxy(hostname, info.noProxy)) {
          return null;
        }
        if (typeof proxyMod.parseAndValidateProxyUrl === 'function') {
          const parsed = proxyMod.parseAndValidateProxyUrl(info.httpProxy);
          if (parsed && parsed.ok) return parsed;
        }
      }
    }
  } catch { }
  return null;
}

/**
 * 底层 HTTP/HTTPS JSON GET 请求，内置超时、代理隧道兼容与静默错误收敛。
 * 支持通过 `options.fetchImpl` 注入自定义实现，也支持通过 `options.apiBaseUrl` 指向本地 Mock Server。
 */
async function requestJsonGet(urlStr, { accept, timeoutMs = STAR_BADGE_FETCH_TIMEOUT_MS, fetchImpl = null, useProxy = true } = {}) {
  const headers = {
    'Accept': accept || 'application/vnd.github+json',
    'User-Agent': STAR_BADGE_USER_AGENT
  };

  if (typeof fetchImpl === 'function') {
    try {
      const resp = await fetchImpl(urlStr, { method: 'GET', headers, timeoutMs });
      if (!resp || typeof resp !== 'object') {
        return { ok: false, status: 0, headers: {}, data: null, error: 'empty_response' };
      }
      const status = Number(resp.status ?? resp.statusCode ?? 0) || 0;
      const respHeaders = resp.headers || {};
      let data = null;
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
      return { ok: status >= 200 && status < 300, status, headers: respHeaders, data, error: null };
    } catch (err) {
      return { ok: false, status: 0, headers: {}, data: null, error: err?.message || 'fetch_failed' };
    }
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(urlStr);
  } catch {
    return { ok: false, status: 0, headers: {}, data: null, error: 'invalid_url' };
  }

  const isHttps = parsedUrl.protocol === 'https:';
  const transportMod = isHttps ? https : http;
  const effectiveTimeout = Math.max(500, Math.min(30000, Number(timeoutMs) || STAR_BADGE_FETCH_TIMEOUT_MS));

  let tunnelSocket = null;
  if (useProxy !== false && isHttps) {
    const parsedProxy = resolveProxyConfigSafely(parsedUrl.hostname);
    if (parsedProxy) {
      try {
        const collector = require('./meter-collector');
        const targetPort = Number(parsedUrl.port) || 443;
        if ((parsedProxy.protocol === 'socks5:' || parsedProxy.protocol === 'socks5h:') && typeof collector.openSocks5Tunnel === 'function') {
          tunnelSocket = await collector.openSocks5Tunnel(parsedProxy, parsedUrl.hostname, targetPort, effectiveTimeout);
        } else if (typeof collector.openHttpConnectTunnel === 'function') {
          tunnelSocket = await collector.openHttpConnectTunnel(parsedProxy, parsedUrl.hostname, targetPort, effectiveTimeout);
        }
      } catch (tunnelErr) {
        return { ok: false, status: 0, headers: {}, data: null, error: tunnelErr?.message || 'proxy_tunnel_failed' };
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
      method: 'GET',
      headers,
      timeout: effectiveTimeout
    };

    if (tunnelSocket) {
      reqOptions.socket = tunnelSocket;
      reqOptions.agent = false;
      if (isHttps) {
        reqOptions.servername = parsedUrl.hostname;
      }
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
          if (totalBytes > STAR_BADGE_MAX_RESPONSE_BYTES) {
            oversized = true;
            try { req.destroy(); } catch { }
            finish({ ok: false, status: res.statusCode || 0, headers: res.headers || {}, data: null, error: 'response_too_large' });
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          if (oversized) return;
          const status = Number(res.statusCode || 0);
          const rawText = Buffer.concat(chunks).toString('utf8');
          let data = null;
          if (rawText.trim()) {
            try { data = JSON.parse(rawText); } catch { data = null; }
          }
          finish({ ok: status >= 200 && status < 300, status, headers: res.headers || {}, data, error: null });
        });
        res.on('error', (err) => {
          finish({ ok: false, status: Number(res.statusCode || 0), headers: res.headers || {}, data: null, error: err?.message || 'response_error' });
        });
      });
    } catch (err) {
      try { tunnelSocket?.destroy?.(); } catch { }
      finish({ ok: false, status: 0, headers: {}, data: null, error: err?.message || 'request_init_failed' });
      return;
    }

    req.setTimeout(effectiveTimeout, () => {
      try { req.destroy(new Error('timeout')); } catch { }
      finish({ ok: false, status: 0, headers: {}, data: null, error: 'timeout' });
    });
    req.on('error', (err) => {
      finish({ ok: false, status: 0, headers: {}, data: null, error: err?.message || 'network_error' });
    });
    req.end();
  });
}

function normalizeApiBaseUrl(raw) {
  const s = typeof raw === 'string' && raw.trim() ? raw.trim() : STAR_BADGE_DEFAULT_API_BASE;
  return s.replace(/\/+$/, '');
}

/**
 * 实时请求官方仓库的 Star 总数（匿名公开接口）。
 */
async function fetchRepoStarCountAsync(options = {}) {
  const apiBase = normalizeApiBaseUrl(options.apiBaseUrl);
  const url = `${apiBase}/repos/${STAR_BADGE_REPO_OWNER}/${STAR_BADGE_REPO_NAME}`;
  const res = await requestJsonGet(url, {
    accept: 'application/vnd.github+json',
    timeoutMs: options.timeoutMs ?? STAR_BADGE_FETCH_TIMEOUT_MS,
    fetchImpl: options.fetchImpl || null,
    useProxy: options.useProxy !== false
  });
  if (res.ok && res.data && Number.isInteger(res.data.stargazers_count) && res.data.stargazers_count >= 0) {
    return {
      ok: true,
      stars: res.data.stargazers_count,
      status: res.status,
      rateLimited: false,
      resetAt: null
    };
  }
  const rateLimited = res.status === 403 || res.status === 429;
  return {
    ok: false,
    stars: null,
    status: res.status,
    rateLimited,
    resetAt: rateLimited ? parseRateLimitResetIso(res.headers) : null,
    error: res.error || (res.status ? `http_${res.status}` : 'network_error')
  };
}

function buildPublicStatusEnvelope(starBadge, extra = {}) {
  const clean = sanitizeStarBadgeSettings(starBadge);
  const totalStars = clean.cachedStars;
  const remainingFounderSlots = totalStars !== null
    ? Math.max(0, STAR_BADGE_FOUNDER_LIMIT - totalStars)
    : null;
  const detectedGithubUser = typeof extra.detectedGithubUser === 'string' && isValidGithubUsername(extra.detectedGithubUser)
    ? extra.detectedGithubUser
    : null;
  const oneClickStarAvailable = Boolean(extra.oneClickStarAvailable && detectedGithubUser);
  return {
    ok: true,
    starBadge: clean,
    totalStars,
    founderLimit: STAR_BADGE_FOUNDER_LIMIT,
    remainingFounderSlots,
    repoUrl: STAR_BADGE_REPO_URL,
    fromCache: Boolean(extra.fromCache),
    degraded: Boolean(extra.degraded),
    rateLimited: Boolean(extra.rateLimited),
    resetAt: extra.resetAt || null,
    oneClickStarAvailable,
    detectedGithubUser,
    ...(extra.sealMismatch ? { sealMismatch: true } : {})
  };
}

/**
 * 获取当前 Star 赛博铭牌与仓库计数状态（默认命中 6 小时本地缓存，并静默探测本机 gh CLI 登录态）。
 * @param {object} options
 * @param {Function} [options.readStarBadge] 读取持久化 starBadge 的回调
 * @param {Function} [options.writeStarBadge] 写回持久化 starBadge 的回调
 * @param {boolean} [options.force] 是否强制忽略 6 小时缓存刷新
 * @param {boolean} [options.offlineOnly] 仅读取本地持久化状态而不发网络请求
 * @param {string} [options.apiBaseUrl] 可注入本地 Mock Server 地址
 * @param {Function} [options.fetchImpl] 可注入自定义 fetch 函数
 * @param {Function} [options.ghRunner] 可注入 gh CLI Mock 执行器
 * @param {number} [options.nowMs] 可注入当前时间戳
 */
async function getStarBadgeStatusAsync(options = {}) {
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const readFn = typeof options.readStarBadge === 'function' ? options.readStarBadge : () => STAR_BADGE_DEFAULTS;
  const writeFn = typeof options.writeStarBadge === 'function' ? options.writeStarBadge : null;

  const rawRead = await Promise.resolve(readFn());
  const sealedCheck = verifyStarBadgeWithSeal(rawRead, options);
  const current = sealedCheck.badge;

  // 静默探测本机 gh CLI 登录态（离线无 Mock 时仅复用缓存避免阻塞）
  let ghInfo = { available: false, username: null };
  if (options.skipGhDetect !== true) {
    const canProbeGh = options.offlineOnly !== true || typeof options.ghRunner === 'function' || options.forceGhDetect === true;
    if (canProbeGh) {
      ghInfo = await detectGhCliLoginAsync(options);
    } else if (ghDetectCache.checkedAt > 0 && (nowMs - ghDetectCache.checkedAt) < STAR_BADGE_GH_DETECT_CACHE_TTL_MS) {
      ghInfo = { available: ghDetectCache.available, username: ghDetectCache.username };
    }
  }
  const ghAllowed = ghInfo.available && Boolean(ghInfo.username) && (
    ghInfo.username.toLowerCase() !== STAR_BADGE_RESERVED_AUTHOR.toLowerCase()
    || isAuthorMachineEnvironment(options, ghInfo.username)
  );
  const ghExtra = {
    oneClickStarAvailable: ghAllowed,
    detectedGithubUser: ghAllowed ? ghInfo.username : null,
    sealMismatch: sealedCheck.sealMismatch
  };

  const cacheAgeMs = current.cachedAt > 0 ? (nowMs - current.cachedAt) : Infinity;
  const cacheFresh = current.cachedStars !== null && cacheAgeMs >= 0 && cacheAgeMs < STAR_BADGE_CACHE_TTL_MS;

  if (options.offlineOnly === true || (cacheFresh && options.force !== true)) {
    return buildPublicStatusEnvelope(current, { fromCache: true, degraded: false, ...ghExtra });
  }

  const fetched = await fetchRepoStarCountAsync(options);
  if (fetched.ok && fetched.stars !== null) {
    const updated = sanitizeStarBadgeSettings({
      ...current,
      cachedStars: fetched.stars,
      cachedAt: nowMs
    });
    if (writeFn) {
      try {
        await Promise.resolve(writeFn(updated));
      } catch { }
    }
    return buildPublicStatusEnvelope(updated, { fromCache: false, degraded: false, ...ghExtra });
  }

  // 离线、超时或 403/429 限流：静默降级返回本地缓存（无缓存则 cachedStars 为 null，不虚构假数字）
  return buildPublicStatusEnvelope(current, {
    fromCache: current.cachedStars !== null,
    degraded: true,
    rateLimited: fetched.rateLimited,
    resetAt: fetched.resetAt,
    ...ghExtra
  });
}

/**
 * 免 OAuth 验证或通过本机 gh 一键点 Star 铸造永久赛博铭牌。
 * 规则：
 * 1. 每台设备仅限绑定一次：若本机已合法绑定，尝试改绑其他用户名将立即拒绝返回 `already_bound_once`；
 * 2. 防冒填仓库作者号：非作者机器尝试输入 `elviscjn-cjn` 一律拦截返回 `reserved_author`；
 * 3. `payload.oneClick === true` 时使用本机已登录 gh CLI 直接 `PUT /user/starred/...` 点亮真 Star 并一步铸造；
 * 4. 首次铸造成功后同步写入本机机器指纹封条 `cyber-nameplate-seal.json`。
 *
 * @param {object|string} payload
 * @param {string} [payload.username] GitHub 用户名
 * @param {boolean} [payload.oneClick] 是否走本机 gh CLI 一键点 Star 并铸造
 * @param {boolean} [payload.activateTheme] 若为 true，验证通过后自动激活流光黑金主题
 * @param {object} [options]
 */
async function verifyStarBadgeAsync(payload = {}, options = {}) {
  const isObj = Boolean(payload && typeof payload === 'object');
  const oneClick = Boolean(isObj && payload.oneClick === true);
  const rawUser = typeof payload === 'string'
    ? payload
    : (typeof payload?.username === 'string' ? payload.username : '');
  let username = rawUser.trim();
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const readFn = typeof options.readStarBadge === 'function' ? options.readStarBadge : () => STAR_BADGE_DEFAULTS;
  const writeFn = typeof options.writeStarBadge === 'function' ? options.writeStarBadge : null;

  const rawRead = await Promise.resolve(readFn());
  const sealedCheck = verifyStarBadgeWithSeal(rawRead, options);
  const existing = sealedCheck.badge;

  let detectedGhUser = null;

  if (oneClick) {
    const ghLogin = await detectGhCliLoginAsync({ ...options, forceGhDetect: true });
    if (!ghLogin.available || !ghLogin.username) {
      return {
        ok: false,
        reason: 'gh_unavailable',
        username: '',
        repoUrl: STAR_BADGE_REPO_URL
      };
    }
    username = ghLogin.username;
    detectedGhUser = ghLogin.username;
  } else if (!isValidGithubUsername(username)) {
    return {
      ok: false,
      reason: 'invalid_username',
      username,
      repoUrl: STAR_BADGE_REPO_URL
    };
  }

  // 一机单次永久绑定锁死：一旦已有合法绑定，严禁改绑为其他任何用户名
  if (
    existing.claimed === true
    && Boolean(existing.username)
    && Number.isInteger(existing.badgeNumber)
    && existing.badgeNumber >= 1
  ) {
    if (existing.username.toLowerCase() !== username.toLowerCase()) {
      return {
        ok: false,
        reason: 'already_bound_once',
        username: existing.username,
        badgeNumber: existing.badgeNumber,
        tier: existing.tier,
        repoUrl: STAR_BADGE_REPO_URL
      };
    }

    // 同一已绑定账号再次同步：绝不重新计算或覆盖既有编号
    let nextState = existing;
    const wantActivate = Boolean(isObj && payload.activateTheme === true);
    const cacheAgeMs = existing.cachedAt > 0 ? (nowMs - existing.cachedAt) : Infinity;
    const needRefreshStars = existing.cachedStars === null || cacheAgeMs >= STAR_BADGE_CACHE_TTL_MS;
    let refreshedStars = existing.cachedStars;
    let refreshedAt = existing.cachedAt;

    if (needRefreshStars && options.skipStarRefreshOnRelock !== true) {
      const repoRes = await fetchRepoStarCountAsync(options);
      if (repoRes.ok && repoRes.stars !== null) {
        refreshedStars = repoRes.stars;
        refreshedAt = nowMs;
      }
    }

    if (
      (wantActivate && !existing.founderThemeActive)
      || refreshedStars !== existing.cachedStars
      || refreshedAt !== existing.cachedAt
    ) {
      nextState = sanitizeStarBadgeSettings({
        ...existing,
        founderThemeActive: wantActivate ? true : existing.founderThemeActive,
        cachedStars: refreshedStars,
        cachedAt: refreshedAt
      });
      if (writeFn) {
        try { await Promise.resolve(writeFn(nextState)); } catch { }
      }
    }

    return {
      ...buildPublicStatusEnvelope(nextState, {
        fromCache: true,
        degraded: false,
        oneClickStarAvailable: Boolean(detectedGhUser),
        detectedGithubUser: detectedGhUser
      }),
      ok: true,
      alreadyClaimed: true,
      badgeNumber: nextState.badgeNumber,
      tier: nextState.tier
    };
  }

  // 防路人冒填仓库作者保留账号 `elviscjn-cjn`
  if (username.toLowerCase() === STAR_BADGE_RESERVED_AUTHOR.toLowerCase()) {
    if (options.isAuthorMachine !== true && options.isAuthorMachine !== false && !detectedGhUser) {
      const osUser = getSafeOsUsername(options).toLowerCase();
      if (osUser !== 'elvis' && options.skipGhDetect !== true) {
        const ghProbe = await detectGhCliLoginAsync(options);
        if (ghProbe.available && ghProbe.username) detectedGhUser = ghProbe.username;
      }
    }
    if (!isAuthorMachineEnvironment(options, detectedGhUser)) {
      return {
        ok: false,
        reason: 'reserved_author',
        username,
        repoUrl: STAR_BADGE_REPO_URL
      };
    }
  }

  let starredAt = null;
  let oneClickStarred = false;

  if (oneClick) {
    const starRes = await starRepoViaGhCliAsync(options);
    if (!starRes.ok) {
      return {
        ok: false,
        reason: 'gh_star_failed',
        username,
        repoUrl: STAR_BADGE_REPO_URL
      };
    }
    oneClickStarred = true;
    starredAt = new Date(nowMs).toISOString();
  } else {
    const apiBase = normalizeApiBaseUrl(options.apiBaseUrl);
    const maxPages = Math.max(1, Math.min(20, Number(options.maxPages) || STAR_BADGE_MAX_PAGES));
    const perPage = Math.max(1, Math.min(100, Number(options.perPage) || STAR_BADGE_PER_PAGE));

    let matchedItem = null;
    for (let page = 1; page <= maxPages; page += 1) {
      const url = `${apiBase}/users/${encodeURIComponent(username)}/starred?per_page=${perPage}&page=${page}`;
      const res = await requestJsonGet(url, {
        accept: 'application/vnd.github.star+json',
        timeoutMs: options.timeoutMs ?? STAR_BADGE_FETCH_TIMEOUT_MS,
        fetchImpl: options.fetchImpl || null,
        useProxy: options.useProxy !== false
      });

      if (res.status === 404) {
        return {
          ok: false,
          reason: 'user_not_found',
          username,
          repoUrl: STAR_BADGE_REPO_URL
        };
      }

      if (res.status === 403 || res.status === 429) {
        return {
          ok: false,
          reason: 'rate_limited',
          username,
          resetAt: parseRateLimitResetIso(res.headers),
          repoUrl: STAR_BADGE_REPO_URL
        };
      }

      if (!res.ok || !Array.isArray(res.data)) {
        return {
          ok: false,
          reason: 'network_error',
          offline: res.status === 0,
          status: res.status,
          username,
          repoUrl: STAR_BADGE_REPO_URL
        };
      }

      const items = res.data;
      for (const item of items) {
        const fullName = String(item?.repo?.full_name || item?.full_name || '').trim().toLowerCase();
        if (fullName === STAR_BADGE_REPO_FULL.toLowerCase()) {
          matchedItem = item;
          break;
        }
      }

      if (matchedItem) break;
      if (items.length < perPage) break;
    }

    if (!matchedItem) {
      return {
        ok: false,
        reason: 'not_starred',
        username,
        repoUrl: STAR_BADGE_REPO_URL
      };
    }
    starredAt = normalizeIsoTimestamp(matchedItem.starred_at);
  }

  // 首次验证命中：获取当前最新 totalStars（失败时若走 gh 一键模式则再试 gh api，最后回退缓存或默认基数）
  const repoFetch = await fetchRepoStarCountAsync(options);
  let totalStars = (repoFetch.ok && repoFetch.stars !== null) ? repoFetch.stars : null;
  if (totalStars === null && oneClick) {
    const ghStarsRes = await runGhCommandAsync(
      ['api', `repos/${STAR_BADGE_REPO_OWNER}/${STAR_BADGE_REPO_NAME}`, '--jq', '.stargazers_count'],
      { ...options, ghTimeoutMs: options.ghTimeoutMs ?? STAR_BADGE_GH_DETECT_TIMEOUT_MS }
    );
    const parsedGhStars = Number(String(ghStarsRes.stdout || '').trim());
    if (ghStarsRes.ok && Number.isInteger(parsedGhStars) && parsedGhStars >= 0) {
      totalStars = parsedGhStars;
    }
  }
  if (totalStars === null) {
    totalStars = existing.cachedStars && existing.cachedStars > 0 ? existing.cachedStars : STAR_BADGE_FALLBACK_STARS;
  }

  const { badgeNumber, tier, estimatedFromHistory } = computeBadgeNumberAndTier({
    totalStars,
    starredAt,
    nowMs
  });

  const wantActivateTheme = Boolean(isObj && payload.activateTheme === true);
  const nextFounderThemeActive = wantActivateTheme ? true : existing.founderThemeActive;
  const machineFingerprint = computeMachineFingerprint(options);

  const updated = sanitizeStarBadgeSettings({
    ...existing,
    username,
    claimed: true,
    badgeNumber,
    tier,
    starredAt,
    claimedAt: new Date(nowMs).toISOString(),
    founderThemeActive: nextFounderThemeActive,
    cachedStars: totalStars,
    cachedAt: nowMs,
    machineFingerprint
  });

  // 同步落盘机器指纹封条，防止 settings.json 被跨机拷贝传播
  writeMachineSeal(updated, options);

  if (writeFn) {
    try {
      await Promise.resolve(writeFn(updated));
    } catch { }
  }

  return {
    ...buildPublicStatusEnvelope(updated, {
      fromCache: false,
      degraded: !repoFetch.ok && !oneClickStarred,
      oneClickStarAvailable: Boolean(detectedGhUser),
      detectedGithubUser: detectedGhUser
    }),
    ok: true,
    alreadyClaimed: false,
    oneClickStarred,
    estimatedFromHistory,
    badgeNumber: updated.badgeNumber,
    tier: updated.tier
  };
}

module.exports = {
  STAR_BADGE_REPO_OWNER,
  STAR_BADGE_REPO_NAME,
  STAR_BADGE_REPO_FULL,
  STAR_BADGE_REPO_URL,
  STAR_BADGE_RESERVED_AUTHOR,
  STAR_BADGE_DEFAULT_API_BASE,
  STAR_BADGE_USER_AGENT,
  STAR_BADGE_FOUNDER_LIMIT,
  STAR_BADGE_CACHE_TTL_MS,
  STAR_BADGE_GH_DETECT_CACHE_TTL_MS,
  STAR_BADGE_GH_DETECT_TIMEOUT_MS,
  STAR_BADGE_RECENT_STAR_WINDOW_MS,
  STAR_BADGE_REPO_GENESIS_MS,
  STAR_BADGE_FETCH_TIMEOUT_MS,
  STAR_BADGE_MAX_PAGES,
  STAR_BADGE_FALLBACK_STARS,
  CYBER_NAMEPLATE_SEAL_FILENAME,
  STAR_BADGE_DEFAULTS,
  formatBadgeNumber,
  isValidGithubUsername,
  computeMachineFingerprint,
  resolveSealDir,
  resolveSealFilePath,
  readMachineSeal,
  writeMachineSeal,
  sanitizeStarBadgeSettings,
  verifyStarBadgeWithSeal,
  isAuthorMachineEnvironment,
  computeBadgeNumberAndTier,
  findGhExecutablePath,
  runGhCommandAsync,
  detectGhCliLoginAsync,
  clearGhCliDetectCache,
  starRepoViaGhCliAsync,
  fetchRepoStarCountAsync,
  getStarBadgeStatusAsync,
  verifyStarBadgeAsync
};
