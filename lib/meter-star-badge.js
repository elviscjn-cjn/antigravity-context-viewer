'use strict';

/**
 * Star 早期创始成员徽章与免 OAuth 真实校验模块 (lib/meter-star-badge.js)
 *
 * 核心职责：
 * 1. 通过匿名公开的 GitHub REST API 查询仓库实时 Star 总数，并在本地持久化缓存 6 小时；
 * 2. 通过免 OAuth 的 `GET /users/{username}/starred`（携带 `Accept: application/vnd.github.star+json`）
 *    真实核验指定 GitHub 用户是否已 Star 官方仓库，读取 `starred_at` 并计算/永久锁定成员编号；
 * 3. 所有网络超时（5.5s）、离线、403/429 限流均静默降级，绝不抛未捕获异常、绝不触发阻塞弹窗。
 */

const http = require('node:http');
const https = require('node:https');

const STAR_BADGE_REPO_OWNER = 'elviscjn-cjn';
const STAR_BADGE_REPO_NAME = 'antigravity-context-viewer';
const STAR_BADGE_REPO_FULL = `${STAR_BADGE_REPO_OWNER}/${STAR_BADGE_REPO_NAME}`;
const STAR_BADGE_REPO_URL = `https://github.com/${STAR_BADGE_REPO_FULL}`;
const STAR_BADGE_DEFAULT_API_BASE = 'https://api.github.com';
const STAR_BADGE_USER_AGENT = 'Antigravity-Context-Viewer';

const STAR_BADGE_FOUNDER_LIMIT = 5000;
const STAR_BADGE_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 21600000 ms (6 小时)
const STAR_BADGE_RECENT_STAR_WINDOW_MS = 36 * 60 * 60 * 1000; // 36 小时内视为新转化 Star 用户
const STAR_BADGE_REPO_GENESIS_MS = Date.parse('2026-11-09T00:00:00Z');
const STAR_BADGE_FETCH_TIMEOUT_MS = 5500;
const STAR_BADGE_MAX_PAGES = 6;
const STAR_BADGE_PER_PAGE = 100;
const STAR_BADGE_FALLBACK_STARS = 3201;
const STAR_BADGE_MAX_RESPONSE_BYTES = 4 * 1024 * 1024;

// GitHub 标准用户名格式：1..39 位字母数字或内部单连字符，首尾不得为连字符
const GITHUB_USERNAME_RE = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;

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
  cachedAt: 0
});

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
    cachedAt
  };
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
    resetAt: extra.resetAt || null
  };
}

/**
 * 获取当前 Star 徽章与仓库计数状态（默认命中 6 小时本地缓存，失败静默降级）。
 * @param {object} options
 * @param {Function} [options.readStarBadge] 读取持久化 starBadge 的回调
 * @param {Function} [options.writeStarBadge] 写回持久化 starBadge 的回调
 * @param {boolean} [options.force] 是否强制忽略 6 小时缓存刷新
 * @param {boolean} [options.offlineOnly] 仅读取本地持久化状态而不发网络请求
 * @param {string} [options.apiBaseUrl] 可注入本地 Mock Server 地址
 * @param {Function} [options.fetchImpl] 可注入自定义 fetch 函数
 * @param {number} [options.nowMs] 可注入当前时间戳（供单测稳定控制 6 小时缓存窗口）
 */
async function getStarBadgeStatusAsync(options = {}) {
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const readFn = typeof options.readStarBadge === 'function' ? options.readStarBadge : () => STAR_BADGE_DEFAULTS;
  const writeFn = typeof options.writeStarBadge === 'function' ? options.writeStarBadge : null;

  let current = sanitizeStarBadgeSettings(await Promise.resolve(readFn()));
  const cacheAgeMs = current.cachedAt > 0 ? (nowMs - current.cachedAt) : Infinity;
  const cacheFresh = current.cachedStars !== null && cacheAgeMs >= 0 && cacheAgeMs < STAR_BADGE_CACHE_TTL_MS;

  if (options.offlineOnly === true || (cacheFresh && options.force !== true)) {
    return buildPublicStatusEnvelope(current, { fromCache: true, degraded: false });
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
    return buildPublicStatusEnvelope(updated, { fromCache: false, degraded: false });
  }

  // 离线、超时或 403/429 限流：静默降级返回本地缓存（无缓存则 cachedStars 为 null，不虚构假数字）
  return buildPublicStatusEnvelope(current, {
    fromCache: current.cachedStars !== null,
    degraded: true,
    rateLimited: fetched.rateLimited,
    resetAt: fetched.resetAt
  });
}

/**
 * 免 OAuth 验证指定 GitHub 用户名是否已 Star 官方仓库，并在首次验证通过时永久锁定编号。
 * @param {object} payload
 * @param {string} payload.username GitHub 用户名
 * @param {boolean} [payload.activateTheme] 若为 true，验证通过后自动激活创始流光金专属主题
 * @param {object} [options]
 */
async function verifyStarBadgeAsync(payload = {}, options = {}) {
  const rawUser = typeof payload === 'string'
    ? payload
    : (typeof payload?.username === 'string' ? payload.username : '');
  const username = rawUser.trim();
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const readFn = typeof options.readStarBadge === 'function' ? options.readStarBadge : () => STAR_BADGE_DEFAULTS;
  const writeFn = typeof options.writeStarBadge === 'function' ? options.writeStarBadge : null;

  if (!isValidGithubUsername(username)) {
    return {
      ok: false,
      reason: 'invalid_username',
      username,
      repoUrl: STAR_BADGE_REPO_URL
    };
  }

  const existing = sanitizeStarBadgeSettings(await Promise.resolve(readFn()));

  // 永久编号锁定规则：同一已领取账号再次验证，绝不重新计算或覆盖已锁定的 badgeNumber
  if (
    existing.claimed === true
    && existing.username.toLowerCase() === username.toLowerCase()
    && Number.isInteger(existing.badgeNumber)
    && existing.badgeNumber >= 1
  ) {
    let nextState = existing;
    const wantActivate = payload && typeof payload === 'object' && payload.activateTheme === true;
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
      ...buildPublicStatusEnvelope(nextState, { fromCache: true, degraded: false }),
      ok: true,
      alreadyClaimed: true,
      badgeNumber: nextState.badgeNumber,
      tier: nextState.tier
    };
  }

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

  // 首次验证命中：获取当前最新 totalStars（失败则回退到缓存或默认基数 3201）
  const repoFetch = await fetchRepoStarCountAsync(options);
  const totalStars = (repoFetch.ok && repoFetch.stars !== null)
    ? repoFetch.stars
    : (existing.cachedStars && existing.cachedStars > 0 ? existing.cachedStars : STAR_BADGE_FALLBACK_STARS);

  const starredAt = normalizeIsoTimestamp(matchedItem.starred_at);
  const { badgeNumber, tier, estimatedFromHistory } = computeBadgeNumberAndTier({
    totalStars,
    starredAt,
    nowMs
  });

  const wantActivateTheme = Boolean(payload && typeof payload === 'object' && payload.activateTheme === true);
  const nextFounderThemeActive = wantActivateTheme ? true : existing.founderThemeActive;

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
    cachedAt: nowMs
  });

  if (writeFn) {
    try {
      await Promise.resolve(writeFn(updated));
    } catch { }
  }

  return {
    ...buildPublicStatusEnvelope(updated, { fromCache: false, degraded: !repoFetch.ok }),
    ok: true,
    alreadyClaimed: false,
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
  STAR_BADGE_DEFAULT_API_BASE,
  STAR_BADGE_USER_AGENT,
  STAR_BADGE_FOUNDER_LIMIT,
  STAR_BADGE_CACHE_TTL_MS,
  STAR_BADGE_RECENT_STAR_WINDOW_MS,
  STAR_BADGE_REPO_GENESIS_MS,
  STAR_BADGE_FETCH_TIMEOUT_MS,
  STAR_BADGE_MAX_PAGES,
  STAR_BADGE_FALLBACK_STARS,
  STAR_BADGE_DEFAULTS,
  isValidGithubUsername,
  sanitizeStarBadgeSettings,
  computeBadgeNumberAndTier,
  fetchRepoStarCountAsync,
  getStarBadgeStatusAsync,
  verifyStarBadgeAsync
};
