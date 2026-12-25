'use strict';

const GITHUB_ALLOWED_REDIRECT_HOSTS = new Set(['api.github.com', 'github.com']);

const DEFAULT_AUTH_ERROR_PATTERN = /(?:bad credentials|token revoked|token expired|invalid token)/i;
const DEFAULT_RATE_LIMIT_PATTERN = /(?:secondary\s+)?rate\s*limit|abuse\s*detection/i;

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

function classifyGithubErrorCategory(res, options = {}) {
  if (!res || typeof res !== 'object') return 'network_offline';
  if (res.ok || res.status === 304) return null;
  const opts = options && typeof options === 'object' ? options : {};
  const requireAuthTokenFor403 = Boolean(opts.requireAuthTokenFor403);
  const hasAuthToken = Boolean(opts.hasAuthToken);
  const authErrorPattern = opts.authErrorPattern instanceof RegExp
    ? opts.authErrorPattern
    : DEFAULT_AUTH_ERROR_PATTERN;
  const rateLimitPattern = opts.rateLimitPattern instanceof RegExp
    ? opts.rateLimitPattern
    : DEFAULT_RATE_LIMIT_PATTERN;

  const status = Number(res.status || 0);
  const rl = res.rateLimit || parseGithubRateLimitHeaders(res.headers);
  const msg = `${res.data?.message || ''} ${res.error || ''}`.toLowerCase();

  if (status === 401) return 'auth_expired';
  const canMatch403Auth = !requireAuthTokenFor403 || hasAuthToken;
  if (status === 403 && canMatch403Auth && authErrorPattern.test(msg)) {
    return 'auth_expired';
  }
  if (
    status === 429
    || (status === 403 && (
      rl.remaining === 0
      || rl.retryAfterSec !== null
      || rateLimitPattern.test(msg)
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

function parseCanonicalRepoRedirect(origUrl, targetUrl, expectedOwner, expectedRepo) {
  if (!origUrl || !targetUrl || !expectedOwner || !expectedRepo) return null;
  try {
    const origPath = String(origUrl.pathname || '');
    const targetPath = String(targetUrl.pathname || '');
    const expectedPrefix = `/repos/${expectedOwner}/${expectedRepo}`.toLowerCase();
    const source = origPath.toLowerCase();
    if (source !== expectedPrefix && !source.startsWith(expectedPrefix + '/')) return null;

    const repoIdMatch = /^(\/repositories\/(\d+))(?:\/|$)/i.exec(targetPath);
    if (repoIdMatch) {
      const idNum = Number(repoIdMatch[2]);
      return {
        kind: 'repo_id',
        origin: origUrl.origin,
        prefix: repoIdMatch[1],
        repoId: Number.isInteger(idNum) && idNum > 0 ? idNum : null
      };
    }
    const renamedMatch = /^(\/repos\/([^/]+)\/([^/]+))(?:\/|$)/i.exec(targetPath);
    if (renamedMatch) {
      const owner = String(renamedMatch[2] || '').trim().toLowerCase();
      const repo = String(renamedMatch[3] || '').trim().toLowerCase();
      return {
        kind: 'renamed',
        origin: origUrl.origin,
        prefix: renamedMatch[1],
        owner,
        repo,
        fullName: `${renamedMatch[2]}/${renamedMatch[3]}`.toLowerCase()
      };
    }
  } catch { }
  return null;
}

module.exports = {
  GITHUB_ALLOWED_REDIRECT_HOSTS,
  isLoopbackHostName,
  readRespHeaderCaseInsensitive,
  parseGithubRateLimitHeaders,
  classifyGithubErrorCategory,
  isAllowedGithubRedirectTarget,
  shouldKeepAuthHeaderOnRedirect,
  stripSensitiveHeadersForRedirect,
  parseCanonicalRepoRedirect
};
