'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const childProcess = require('child_process');
const {
  maskEmail,
  getSharedAccountsManager
} = require('./meter-accounts');
const {
  scrubSensitiveText,
  maskEmailStrict,
  sendWebhookNotification
} = require('./meter-webhook');

const { PROJECT_VERSION } = require('./modules-config');
let wslBridgeUtils = null;
try {
  wslBridgeUtils = require('./wsl-bridge-utils');
} catch {
  wslBridgeUtils = null;
}

const MCP_PROTOCOL_VERSION = '2024-11-05';
const SUPPORTED_MCP_PROTOCOL_VERSIONS = new Set(['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25']);
const MCP_SERVER_NAME = 'antigravity-context-viewer-remote';
const MCP_SERVER_VERSION = String(PROJECT_VERSION || '1.0.60');
const MCP_ACCOUNTS_UI_URI = 'ui://antigravity-context-viewer/accounts';
const REMOTE_CONTROL_INSTANCES_FILENAME = 'remote-control-instances.json';
const DANGEROUS_INSTANCE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_MCP_METHOD_LENGTH = 128;
const MAX_MCP_ID_LENGTH = 512;
const MAX_MCP_PARAM_DEPTH = 20;
const MAX_MCP_PARAM_NODES = 1000;
const MAX_MCP_PARAMS_BYTES = 256 * 1024;
const MAX_MCP_HEADER_BYTES = 8192;
const STANDARD_HEADER_LINE_RE = /^[A-Za-z][A-Za-z0-9-]*\s*:/;
const TRANSIENT_RENAME_ERROR_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const RENAME_RETRY_DELAYS_MS = [15, 30, 60, 100, 150];
const ATOMIC_SLEEP_BUF = typeof SharedArrayBuffer === 'function' ? new Int32Array(new SharedArrayBuffer(4)) : null;

function sleepSyncBrief(ms) {
  const delay = Math.max(1, Math.min(500, Math.floor(Number(ms) || 15)));
  if (ATOMIC_SLEEP_BUF && typeof Atomics?.wait === 'function') {
    try {
      Atomics.wait(ATOMIC_SLEEP_BUF, 0, 0, delay);
      return;
    } catch { }
  }
  const end = Date.now() + delay;
  while (Date.now() < end) { }
}

function renameWithTransientRetrySync(srcPath, destPath, options = {}) {
  const renameFn = typeof options.renameSync === 'function' ? options.renameSync : fs.renameSync;
  const sleepFn = typeof options.sleepSync === 'function' ? options.sleepSync : sleepSyncBrief;
  const maxRetries = Math.max(0, Math.min(8, Number.isInteger(options.maxRetries) ? options.maxRetries : RENAME_RETRY_DELAYS_MS.length));
  const retryDelays = Array.isArray(options.retryDelaysMs) && options.retryDelaysMs.length
    ? options.retryDelaysMs
    : RENAME_RETRY_DELAYS_MS;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      renameFn(srcPath, destPath);
      return { ok: true, attempts: attempt + 1 };
    } catch (err) {
      const code = String(err?.code || '').toUpperCase();
      if (!TRANSIENT_RENAME_ERROR_CODES.has(code) || attempt >= maxRetries) {
        throw err;
      }
      sleepFn(retryDelays[attempt] || retryDelays[retryDelays.length - 1] || 150);
    }
  }
}

const SENSITIVE_FIELD_RE = /(access[_-]?token|refresh[_-]?token|id[_-]?token|client[_-]?secret|oauth[_-]?token|authorization|cookie|password|secret)/i;

function safeMaskEmail(rawEmail) {
  const s = String(rawEmail || '').trim();
  if (!s) return '--';
  if (typeof maskEmailStrict === 'function') {
    const out = maskEmailStrict(s);
    if (out && out !== s && out.includes('*')) return out;
  }
  if (typeof maskEmail === 'function') {
    const out = maskEmail(s);
    if (out && out !== s && out.includes('*')) return out;
  }
  const at = s.indexOf('@');
  if (at <= 0) return '***';
  const local = s.slice(0, at);
  const domain = s.slice(at + 1);
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
}

function safeScrubText(input) {
  const s = String(input == null ? '' : input);
  if (!s) return '';
  if (typeof scrubSensitiveText === 'function') return scrubSensitiveText(s);
  return s
    .replace(/\bya29\.[A-Za-z0-9._-]{10,}\b/g, '[REDACTED_TOKEN]')
    .replace(/\b1\/\/[A-Za-z0-9._-]{10,}\b/g, '[REDACTED_REFRESH_TOKEN]')
    .replace(/\bGOCSPX-[A-Za-z0-9._-]{8,}\b/g, '[REDACTED_SECRET]');
}

function safeScrubMultilineText(input, maxChars = 8000) {
  const s = String(input == null ? '' : input);
  if (!s) return '';
  const scrubbedLines = s.split(/\r?\n/).map((line) => {
    return line
      .replace(/\bya29\.[A-Za-z0-9._-]{10,}\b/gi, '[REDACTED_TOKEN]')
      .replace(/\b1\/\/[A-Za-z0-9._-]{10,}\b/gi, '[REDACTED_REFRESH_TOKEN]')
      .replace(/\bGOCSPX-[A-Za-z0-9._-]{8,}\b/gi, '[REDACTED_SECRET]')
      .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{12,}\b/gi, 'Bearer [REDACTED_TOKEN]')
      .replace(/(^|[\s([{"'`:|,])([A-Za-z0-9._%+-]{1,}@[A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g, (full, prefix, addr) => (
        addr.includes('***') ? full : `${prefix}${safeMaskEmail(addr)}`
      ));
  });
  const joined = scrubbedLines.join('\n');
  return joined.length > maxChars ? `${joined.slice(0, maxChars)}\n…` : joined;
}

const MULTILINE_SAFE_KEYS = new Set(['summaryMarkdown', 'reconnectGuidance']);

function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function deepStripSensitiveFields(value, keyName = '', depth = 0, seen = null) {
  if (value == null) return value;
  if (typeof value === 'string') {
    return MULTILINE_SAFE_KEYS.has(keyName) ? safeScrubMultilineText(value) : safeScrubText(value);
  }
  if (typeof value !== 'object') return value;
  if (depth >= 32) return '[TRUNCATED_DEPTH]';
  const tracker = seen || new WeakSet();
  if (tracker.has(value)) return '[CIRCULAR]';
  tracker.add(value);
  try {
    if (Array.isArray(value)) return value.map((item) => deepStripSensitiveFields(item, keyName, depth + 1, tracker));
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_FIELD_RE.test(k)) continue;
      out[k] = deepStripSensitiveFields(v, k, depth + 1, tracker);
    }
    return out;
  } finally {
    tracker.delete(value);
  }
}

function isValidJsonRpcId(id) {
  if (id === undefined || id === null) return true;
  if (typeof id === 'string') return id.length <= MAX_MCP_ID_LENGTH;
  if (typeof id === 'number') return Number.isFinite(id);
  return false;
}

function validateMcpPayloadBounds(value, limits = {}) {
  const maxDepth = Math.max(2, Number(limits.maxDepth) || MAX_MCP_PARAM_DEPTH);
  const maxNodes = Math.max(8, Number(limits.maxNodes) || MAX_MCP_PARAM_NODES);
  const maxBytes = Math.max(128, Number(limits.maxBytes) || MAX_MCP_PARAMS_BYTES);
  let nodeCount = 0;
  let estBytes = 0;
  const activeAncestors = new WeakSet();

  const walk = (cur, depth) => {
    if (depth > maxDepth) return 'depth_exceeded';
    nodeCount += 1;
    if (nodeCount > maxNodes) return 'nodes_exceeded';
    if (cur === null || cur === undefined) {
      estBytes += 4;
      return estBytes > maxBytes ? 'size_exceeded' : null;
    }
    const t = typeof cur;
    if (t === 'string') {
      estBytes += Buffer.byteLength(cur, 'utf8') + 2;
      return estBytes > maxBytes ? 'size_exceeded' : null;
    }
    if (t === 'number' || t === 'boolean') {
      estBytes += 12;
      return estBytes > maxBytes ? 'size_exceeded' : null;
    }
    if (t !== 'object') {
      return 'unsupported_value_type';
    }
    if (activeAncestors.has(cur)) return 'circular_reference';
    activeAncestors.add(cur);
    try {
      if (Array.isArray(cur)) {
        estBytes += 2;
        if (estBytes > maxBytes) return 'size_exceeded';
        for (let i = 0; i < cur.length; i++) {
          const reason = walk(cur[i], depth + 1);
          if (reason) return reason;
        }
      } else {
        estBytes += 2;
        if (estBytes > maxBytes) return 'size_exceeded';
        const keys = Object.keys(cur);
        for (let i = 0; i < keys.length; i++) {
          const k = keys[i];
          estBytes += Buffer.byteLength(k, 'utf8') + 4;
          if (estBytes > maxBytes) return 'size_exceeded';
          const reason = walk(cur[k], depth + 1);
          if (reason) return reason;
        }
      }
      return null;
    } finally {
      activeAncestors.delete(cur);
    }
  };

  try {
    const errReason = walk(value, 0);
    return errReason ? { ok: false, reason: errReason } : { ok: true, nodes: nodeCount, bytes: estBytes };
  } catch {
    return { ok: false, reason: 'unreadable_payload' };
  }
}

function parseStrictBool(raw) {
  if (raw === true) return true;
  if (typeof raw === 'string') return raw.trim().toLowerCase() === 'true';
  return false;
}

function parseNullablePct(raw) {
  if (raw === null || raw === undefined || typeof raw === 'boolean') return null;
  if (typeof raw === 'string' && raw.trim() === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : null;
}

function normalizeMcpBucketWindow(raw) {
  const k = String(raw || '').trim().toLowerCase();
  if (k === '5h' || k === 'five_hour' || k === 'five-hour' || k === '5hour' || k === '5_hour' || k === 'fivehour') return '5h';
  if (k === 'weekly' || k === '7d' || k === '7day' || k === 'week') return '7d';
  return '';
}

function parsePoolAndWindowTargets(poolKeys) {
  const targets = [];
  for (const key of poolKeys) {
    const low = String(key || '').trim().toLowerCase();
    const colon = low.indexOf(':');
    if (colon > 0) {
      targets.push({ poolKey: low.slice(0, colon), win: normalizeMcpBucketWindow(low.slice(colon + 1)) });
    }
  }
  return targets;
}

function findMatchingPoolBucket(quotaSnapshot, poolKeys) {
  if (!quotaSnapshot || !Array.isArray(quotaSnapshot.pools)) return null;
  const targets = parsePoolAndWindowTargets(poolKeys);
  if (!targets.length) return null;
  for (const p of quotaSnapshot.pools) {
    if (!p || typeof p !== 'object' || p.noPermission === true) continue;
    const pk = String(p.poolKey || p.pool_key || p.key || p.id || '').trim().toLowerCase();
    const matchedTarget = targets.find((t) => t.poolKey === pk);
    if (!matchedTarget) continue;
    const buckets = Array.isArray(p.buckets) ? p.buckets : [];
    for (const b of buckets) {
      if (!b || typeof b !== 'object') continue;
      const bWin = normalizeMcpBucketWindow(b.windowKey || b.window_key || b.windowShort || b.window || b.bucketId);
      if (bWin && bWin === matchedTarget.win) {
        return { pool: p, bucket: b };
      }
    }
  }
  return null;
}

function parseFractionOrPct(val, isFraction = false) {
  if (val === null || val === undefined || val === '' || typeof val === 'boolean') return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  if (isFraction) {
    if (n <= 1.5) return Math.max(0, Math.min(100, Math.round(n * 100)));
  }
  return Math.max(0, Math.min(100, Math.round(n)));
}

function parseNullableFractionPct(rawFrac) {
  return parseFractionOrPct(rawFrac, true);
}

function formatResetCandidateIso(obj) {
  if (!obj || typeof obj !== 'object') return null;
  const candidates = [
    obj.resetTimeIso,
    obj.reset_time_iso,
    obj.resetAt,
    obj.resetTime,
    obj.reset_at,
    obj.reset_time,
    obj.resetAtMs,
    obj.reset_at_ms
  ];
  for (const cand of candidates) {
    const norm = normalizeResetAtIso(cand);
    if (norm) return norm;
  }
  return null;
}

function readPoolPct(quotaSnapshot, poolKeys) {
  if (!quotaSnapshot || typeof quotaSnapshot !== 'object') return null;
  for (const key of poolKeys) {
    const direct = quotaSnapshot[key];
    if (direct && typeof direct === 'object') {
      const pct = parseNullablePct(direct.remainingPct ?? direct.pct ?? direct.remaining_pct)
        ?? parseNullableFractionPct(direct.remainingFraction ?? direct.remaining_fraction);
      if (pct !== null) return pct;
      const frac = parseFractionOrPct(direct.remainingFraction ?? direct.remaining_fraction, true);
      if (frac !== null) return frac;
    }
    const directPct = parseNullablePct(direct);
    if (directPct !== null) return directPct;
  }
  if (quotaSnapshot.pools && typeof quotaSnapshot.pools === 'object' && !Array.isArray(quotaSnapshot.pools)) {
    const nested = readPoolPct(quotaSnapshot.pools, poolKeys);
    if (nested !== null) return nested;
  }
  if (Array.isArray(quotaSnapshot.pools)) {
    for (const p of quotaSnapshot.pools) {
      if (!p || typeof p !== 'object' || p.noPermission === true) continue;
      const pk = String(p.key || p.id || p.poolKey || p.pool_key || '').toLowerCase();
      if (poolKeys.some((target) => pk === target.toLowerCase())) {
        const pct = parseNullablePct(p.remainingPct ?? p.pct ?? p.remaining_pct)
          ?? parseNullableFractionPct(p.remainingFraction ?? p.remaining_fraction);
        if (pct !== null) return pct;
        const frac = parseFractionOrPct(p.remainingFraction ?? p.remaining_fraction, true);
        if (frac !== null) return frac;
      }
    }
    const matched = findMatchingPoolBucket(quotaSnapshot, poolKeys);
    if (matched?.bucket) {
      const b = matched.bucket;
      const pct = parseNullablePct(b.remainingPct ?? b.pct ?? b.remaining_pct)
        ?? parseNullableFractionPct(b.remainingFraction ?? b.remaining_fraction);
      if (pct !== null) return pct;
    }
  }
  return null;
}

function normalizeResetAtIso(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return null;
    const ms = raw >= 1e11 ? raw : (raw >= 1e9 ? raw * 1000 : null);
    if (ms === null) return null;
    const d = new Date(ms);
    return Number.isFinite(d.getTime()) ? d.toISOString() : null;
  }
  const s = String(raw).trim();
  if (!s) return null;
  if (/^\d{9,15}$/.test(s)) {
    const n = Number(s);
    const ms = n >= 1e11 ? n : n * 1000;
    const d = new Date(ms);
    return Number.isFinite(d.getTime()) ? d.toISOString() : null;
  }
  const parsed = Date.parse(s);
  if (!Number.isFinite(parsed)) return null;
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s) ? s : new Date(parsed).toISOString();
}

function readPoolResetAt(quotaSnapshot, poolKeys, flatResetKeys = []) {
  if (!quotaSnapshot || typeof quotaSnapshot !== 'object') return null;
  for (const fk of flatResetKeys) {
    const norm = normalizeResetAtIso(quotaSnapshot[fk]);
    if (norm) return norm;
  }
  for (const key of poolKeys) {
    const direct = quotaSnapshot[key];
    if (direct && typeof direct === 'object') {
      const resetAt = formatResetCandidateIso(direct);
      if (resetAt) return resetAt;
    }
  }
  if (quotaSnapshot.pools && typeof quotaSnapshot.pools === 'object' && !Array.isArray(quotaSnapshot.pools)) {
    const nestedReset = readPoolResetAt(quotaSnapshot.pools, poolKeys, flatResetKeys);
    if (nestedReset) return nestedReset;
  }
  if (Array.isArray(quotaSnapshot.pools)) {
    for (const p of quotaSnapshot.pools) {
      if (!p || typeof p !== 'object' || p.noPermission === true) continue;
      const pk = String(p.key || p.id || p.poolKey || p.pool_key || '').toLowerCase();
      if (poolKeys.some((target) => pk === target.toLowerCase())) {
        const resetAt = formatResetCandidateIso(p);
        if (resetAt) return resetAt;
      }
    }
    const matched = findMatchingPoolBucket(quotaSnapshot, poolKeys);
    if (matched?.bucket) {
      const resetAt = formatResetCandidateIso(matched.bucket);
      if (resetAt) return resetAt;
    }
  }
  return null;
}

function buildSanitizedAccountSummary(acc, index, activeAccountEmail = null) {
  const maskedEmail = safeMaskEmail(acc?.email || acc?.maskedEmail || '');
  const q = acc?.quota || acc?.quotas || acc?.quotaSnapshot || acc?.quota_snapshot || acc?.cachedQuota || {};
  const g5Keys = ['shared_gemini_main:5h', 'shared_gemini_main:five_hour', 'gemini5h', 'gemini_5h', 'gemini5hPct', 'gemini_5h_pct'];
  const g7Keys = ['shared_gemini_main:7d', 'gemini7d', 'gemini_7d', 'geminiWeekly', 'gemini7dPct', 'gemini_7d_pct'];
  const h5Keys = ['shared_gemini_helium:5h', 'shared_gemini_helium:five_hour', 'helium5h', 'helium_5h', 'helium5hPct', 'helium_5h_pct'];
  const h7Keys = ['shared_gemini_helium:7d', 'shared_gemini_helium:weekly', 'helium7d', 'helium_7d', 'heliumWeekly', 'helium7dPct', 'helium_7d_pct'];
  const c5Keys = ['shared_3p_pool:5h', 'shared_3p_pool:five_hour', 'claude5h', 'claude_5h', 'claude5hPct', 'claude_5h_pct'];
  const c7Keys = ['shared_3p_pool:7d', 'claude7d', 'claude_7d', 'claudeWeekly', 'claude7dPct', 'claude_7d_pct'];
  const gemini5hPct = readPoolPct(q, g5Keys);
  const gemini7dPct = readPoolPct(q, g7Keys);
  const helium5hPct = readPoolPct(q, h5Keys);
  const helium7dPct = readPoolPct(q, h7Keys);
  const claude5hPct = readPoolPct(q, c5Keys);
  const claude7dPct = readPoolPct(q, c7Keys);
  const carb5Keys = ['shared_gemini_carbon:5h', 'shared_gemini_carbon:five_hour', 'carbon5h', 'carbon_5h', 'carbon5hPct'];
  const carb7Keys = ['shared_gemini_carbon:7d', 'carbon7d', 'carbon_7d', 'carbon7dPct'];
  const arg5Keys = ['shared_gemini_argon:5h', 'shared_gemini_argon:five_hour', 'argon5h', 'argon_5h', 'argon5hPct'];
  const carbon5hPct = readPoolPct(q, carb5Keys);
  const carbon7dPct = readPoolPct(q, carb7Keys);
  const argon5hPct = readPoolPct(q, arg5Keys);
  const extraPools = {};
  if (helium5hPct !== null) {
    extraPools.helium5hPct = helium5hPct;
    const r = readPoolResetAt(q, h5Keys, ['helium5hResetAt', 'helium_5h_reset_at']);
    if (r) extraPools.helium5hResetAt = r;
  }
  if (helium7dPct !== null) {
    extraPools.helium7dPct = helium7dPct;
    const r = readPoolResetAt(q, h7Keys, ['helium7dResetAt', 'helium_7d_reset_at']);
    if (r) extraPools.helium7dResetAt = r;
  }
  if (carbon5hPct !== null) {
    extraPools.carbon5hPct = carbon5hPct;
    const r = readPoolResetAt(q, carb5Keys, ['carbon5hResetAt', 'carbon_5h_reset_at']);
    if (r) extraPools.carbon5hResetAt = r;
  }
  if (carbon7dPct !== null) {
    extraPools.carbon7dPct = carbon7dPct;
    const r = readPoolResetAt(q, carb7Keys, ['carbon7dResetAt', 'carbon_7d_reset_at']);
    if (r) extraPools.carbon7dResetAt = r;
  }
  if (argon5hPct !== null) {
    extraPools.argon5hPct = argon5hPct;
    const r = readPoolResetAt(q, arg5Keys, ['argon5hResetAt', 'argon_5h_reset_at']);
    if (r) extraPools.argon5hResetAt = r;
  }

  const numericScores = [gemini5hPct, gemini7dPct, helium5hPct, helium7dPct, claude5hPct, claude7dPct, carbon5hPct, carbon7dPct, argon5hPct].filter((v) => Number.isFinite(v));
  const compositeScore = numericScores.length
    ? Math.round(numericScores.reduce((a, b) => a + b, 0) / numericScores.length)
    : -1;
  const minPoolPct = numericScores.length ? Math.min(...numericScores) : -1;
  const rawIsActive = acc?.isActive !== undefined ? acc.isActive : acc?.is_active;
  const isActive = rawIsActive !== undefined
    ? Boolean(rawIsActive)
    : Boolean(activeAccountEmail && acc?.email && String(acc.email).trim().toLowerCase() === String(activeAccountEmail).trim().toLowerCase());

  return {
    index: index + 1,
    maskedEmail,
    isActive,
    pendingRestartTarget: Boolean(acc?.pendingRestartTarget ?? acc?.pending_restart_target),
    planTier: safeScrubText(acc?.planTier || acc?.plan_tier || acc?.tierName || acc?.tierCode || acc?.subscriptionTier || acc?.tier || acc?.plan || 'unknown'),
    suspended: Boolean(acc?.suspended),
    authInvalid: Boolean(acc?.authInvalid ?? acc?.auth_invalid),
    quotas: {
      gemini5hPct,
      gemini5hResetAt: readPoolResetAt(q, g5Keys, ['gemini5hResetAt', 'gemini_5h_reset_at']),
      gemini7dPct,
      gemini7dResetAt: readPoolResetAt(q, g7Keys, ['gemini7dResetAt', 'gemini_7d_reset_at']),
      claude5hPct,
      claude5hResetAt: readPoolResetAt(q, c5Keys, ['claude5hResetAt', 'claude_5h_reset_at']),
      claude7dPct,
      claude7dResetAt: readPoolResetAt(q, c7Keys, ['claude7dResetAt', 'claude_7d_reset_at']),
      ...extraPools
    },
    compositeScore,
    minPoolPct,
    updatedAt: acc?.quotaUpdatedAt || acc?.updatedAt || acc?.updated_at || null
  };
}

async function probeAccountsQuotaReadOnly(options = {}) {
  const manager = options.accountsManager
    || (typeof getSharedAccountsManager === 'function'
      ? getSharedAccountsManager(options.stateDir ? { stateDir: options.stateDir, forceNew: true } : undefined)
      : null);
  const rawState = options.accountsState
    || (manager && typeof manager.getPublicState === 'function' ? await manager.getPublicState({ refresh: Boolean(options.refresh) }) : null)
    || (manager && typeof manager.getOverviewState === 'function' ? manager.getOverviewState() : null)
    || (manager && typeof manager.listAccounts === 'function' ? { accounts: await manager.listAccounts() } : { accounts: [] });

  const rawAccounts = Array.isArray(rawState?.accounts) ? rawState.accounts : [];
  const activeEmailHint = rawState?.activeAccountEmail || null;
  const accounts = rawAccounts.map((acc, idx) => buildSanitizedAccountSummary(acc, idx, activeEmailHint));
  const activeAccount = accounts.find((a) => a.isActive) || null;
  const pendingRestartAccount = accounts.find((a) => a.pendingRestartTarget) || null;

  const getPlanTierRank = (tier) => {
    const s = String(tier || '').toLowerCase();
    if (s.includes('ultra')) return 4;
    if (s.includes('pro')) return 3;
    if (s.includes('plus')) return 2;
    if (s.includes('free')) return 1;
    return 0;
  };

  const computeLowestActivePool = (acc) => {
    if (!acc || !acc.quotas) return null;
    const entries = [
      ['gemini5h', acc.quotas.gemini5hPct, acc.quotas.gemini5hResetAt],
      ['gemini7d', acc.quotas.gemini7dPct, acc.quotas.gemini7dResetAt],
      ['helium5h', acc.quotas.helium5hPct, acc.quotas.helium5hResetAt],
      ['helium7d', acc.quotas.helium7dPct, acc.quotas.helium7dResetAt],
      ['claude5h', acc.quotas.claude5hPct, acc.quotas.claude5hResetAt],
      ['claude7d', acc.quotas.claude7dPct, acc.quotas.claude7dResetAt],
      ['carbon5h', acc.quotas.carbon5hPct, acc.quotas.carbon5hResetAt],
      ['carbon7d', acc.quotas.carbon7dPct, acc.quotas.carbon7dResetAt],
      ['argon5h', acc.quotas.argon5hPct, acc.quotas.argon5hResetAt]
    ].filter((e) => e[1] != null && Number.isFinite(e[1]));
    if (!entries.length) return null;
    entries.sort((a, b) => a[1] - b[1]);
    return { pool: entries[0][0], remainingPct: entries[0][1], resetAt: entries[0][2] || null };
  };
  const lowestActivePool = computeLowestActivePool(activeAccount);
  const activeBottleneckKey = (lowestActivePool && lowestActivePool.remainingPct <= 35) ? lowestActivePool.pool : null;
  const activeBottleneckPct = activeBottleneckKey ? lowestActivePool.remainingPct : null;

  const getPoolPctByKey = (acc, poolKey) => {
    if (!acc || !acc.quotas || !poolKey) return null;
    const val = acc.quotas[`${poolKey}Pct`];
    return (val != null && Number.isFinite(val)) ? val : null;
  };

  const getSameFamilyPoolMinPct = (acc, poolKey) => {
    if (!acc || !acc.quotas || !poolKey) return null;
    const direct = getPoolPctByKey(acc, poolKey);
    const siblingMap = {
      gemini5h: 'gemini7d',
      gemini7d: 'gemini5h',
      helium5h: 'helium7d',
      helium7d: 'helium5h',
      claude5h: 'claude7d',
      claude7d: 'claude5h',
      carbon5h: 'carbon7d',
      carbon7d: 'carbon5h'
    };
    const siblingKey = siblingMap[poolKey];
    const sibling = siblingKey ? getPoolPctByKey(acc, siblingKey) : null;
    const vals = [direct, sibling].filter((v) => v !== null);
    return vals.length ? Math.min(...vals) : null;
  };

  const getBottleneckReliefRank = (acc) => {
    if (!activeBottleneckKey) return 0;
    const effPct = getSameFamilyPoolMinPct(acc, activeBottleneckKey);
    if (effPct === null) return 2;
    if (effPct <= 0) return 0;
    if (effPct <= 15 && effPct <= activeBottleneckPct) return 1;
    if (effPct > 15 && effPct > activeBottleneckPct) return 4;
    if (effPct > activeBottleneckPct) return 3;
    return 2;
  };

  const getNonDepletedRank = (acc) => {
    if (acc.minPoolPct > 0) return 2;
    if (acc.minPoolPct === 0) return 0;
    return 1;
  };

  const fallbackPool = accounts
    .filter((a) => !a.isActive && !a.suspended && !a.authInvalid)
    .sort((a, b) => {
      if (activeBottleneckKey) {
        const reliefDiff = getBottleneckReliefRank(b) - getBottleneckReliefRank(a);
        if (reliefDiff !== 0) return reliefDiff;
      }
      const nonDepletedDiff = getNonDepletedRank(b) - getNonDepletedRank(a);
      if (nonDepletedDiff !== 0) return nonDepletedDiff;
      const scoreDiff = (b.compositeScore ?? -1) - (a.compositeScore ?? -1);
      if (scoreDiff !== 0) return scoreDiff;
      if (activeBottleneckKey) {
        const aBottle = getSameFamilyPoolMinPct(a, activeBottleneckKey);
        const bBottle = getSameFamilyPoolMinPct(b, activeBottleneckKey);
        const bottleDiff = (bBottle ?? -1) - (aBottle ?? -1);
        if (bottleDiff !== 0) return bottleDiff;
      }
      const minPoolDiff = (b.minPoolPct ?? -1) - (a.minPoolPct ?? -1);
      if (minPoolDiff !== 0) return minPoolDiff;
      const tierDiff = getPlanTierRank(b.planTier) - getPlanTierRank(a.planTier);
      if (tierDiff !== 0) return tierDiff;
      return a.index - b.index;
    });
  const topFallbackCandidate = fallbackPool[0] || null;
  const activeExhaustedSamePool = Boolean(
    topFallbackCandidate
    && activeAccount
    && !activeAccount.suspended
    && !activeAccount.authInvalid
    && lowestActivePool
    && lowestActivePool.remainingPct <= 0
    && getSameFamilyPoolMinPct(topFallbackCandidate, lowestActivePool.pool) === 0
  );
  const recommendedFallback = activeExhaustedSamePool ? null : topFallbackCandidate;
  const healthyBackupCount = fallbackPool.length;

  const autoSwitchEnabled = Boolean(rawState?.autoSwitch?.enabled ?? rawState?.autoSwitchEnabled);
  const webhookEnabled = Boolean(rawState?.webhookNotification?.enabled ?? rawState?.webhookEnabled);

  const nowMs = Number(options.nowMs) || Date.now();
  let soonestConsumedReset = null;
  let soonestAnyReset = null;
  for (const acc of accounts) {
    if (acc.suspended || acc.authInvalid) continue;
    const poolEntries = [
      ['gemini5h', acc.quotas?.gemini5hResetAt, acc.quotas?.gemini5hPct],
      ['gemini7d', acc.quotas?.gemini7dResetAt, acc.quotas?.gemini7dPct],
      ['helium5h', acc.quotas?.helium5hResetAt, acc.quotas?.helium5hPct],
      ['helium7d', acc.quotas?.helium7dResetAt, acc.quotas?.helium7dPct],
      ['claude5h', acc.quotas?.claude5hResetAt, acc.quotas?.claude5hPct],
      ['claude7d', acc.quotas?.claude7dResetAt, acc.quotas?.claude7dPct],
      ['carbon5h', acc.quotas?.carbon5hResetAt, acc.quotas?.carbon5hPct],
      ['carbon7d', acc.quotas?.carbon7dResetAt, acc.quotas?.carbon7dPct],
      ['argon5h', acc.quotas?.argon5hResetAt, acc.quotas?.argon5hPct]
    ];
    for (const [poolKey, resetIso, pctVal] of poolEntries) {
      if (!resetIso) continue;
      const ts = Date.parse(resetIso);
      if (!Number.isFinite(ts) || ts < nowMs - 60000) continue;
      const entry = {
        index: acc.index,
        maskedEmail: acc.maskedEmail,
        pool: poolKey,
        resetAt: resetIso,
        _ts: ts
      };
      if (!soonestAnyReset || ts < soonestAnyReset._ts) soonestAnyReset = entry;
      if ((pctVal == null || pctVal < 100) && (!soonestConsumedReset || ts < soonestConsumedReset._ts)) {
        soonestConsumedReset = entry;
      }
    }
  }
  const soonestReset = soonestConsumedReset || soonestAnyReset;
  const soonestResetAt = soonestReset
    ? { index: soonestReset.index, maskedEmail: soonestReset.maskedEmail, pool: soonestReset.pool, resetAt: soonestReset.resetAt }
    : null;

  const summaryLines = [
    '| # | Account | Plan | Status | G5H | G7D | C5H | C7D |',
    '|---|---------|------|--------|-----|-----|-----|-----|'
  ];
  if (!accounts.length) {
    summaryLines.push('| -- | No registered local accounts | -- | -- | -- | -- | -- | -- |');
  }
  const escMdCell = (v) => String(v == null ? '--' : v).replace(/\|/g, '\\|').replace(/\r?\n+/g, ' ').trim() || '--';
  for (const a of accounts) {
    const stText = a.isActive
      ? 'Active'
      : (a.pendingRestartTarget ? 'Pending Restart' : (a.suspended ? 'Suspended' : (a.authInvalid ? 'Re-auth' : 'Backup')));
    const fmt = (v) => (v != null ? `${v}%` : '--');
    summaryLines.push(`| #${a.index} | ${escMdCell(a.maskedEmail)} | ${escMdCell(a.planTier)} | ${stText} | ${fmt(a.quotas?.gemini5hPct)} | ${fmt(a.quotas?.gemini7dPct)} | ${fmt(a.quotas?.claude5hPct)} | ${fmt(a.quotas?.claude7dPct)} |`);
  }
  const heliumPoolNotes = [];
  for (const a of accounts) {
    const parts = [];
    if (a.quotas?.helium5hPct != null) parts.push(`Hel5H ${a.quotas.helium5hPct}%`);
    if (a.quotas?.helium7dPct != null) parts.push(`Hel7D ${a.quotas.helium7dPct}%`);
    if (parts.length) heliumPoolNotes.push(`#${a.index} ${escMdCell(a.maskedEmail)}: ${parts.join(', ')}`);
  }
  if (heliumPoolNotes.length) {
    summaryLines.push('', `Helium pools: ${heliumPoolNotes.join(' | ')}`);
  }
  const extraPoolNotes = [];
  for (const a of accounts) {
    const parts = [];
    if (a.quotas?.carbon5hPct != null) parts.push(`Carb5H ${a.quotas.carbon5hPct}%`);
    if (a.quotas?.carbon7dPct != null) parts.push(`Carb7D ${a.quotas.carbon7dPct}%`);
    if (a.quotas?.argon5hPct != null) parts.push(`Arg5H ${a.quotas.argon5hPct}%`);
    if (parts.length) extraPoolNotes.push(`#${a.index} ${escMdCell(a.maskedEmail)}: ${parts.join(', ')}`);
  }
  if (extraPoolNotes.length) {
    summaryLines.push('', `Carbon/Argon pools: ${extraPoolNotes.join(' | ')}`);
  }
  if (recommendedFallback) {
    summaryLines.push('', `Recommended fallback: #${recommendedFallback.index} ${recommendedFallback.maskedEmail} (${recommendedFallback.planTier}, score ${recommendedFallback.compositeScore}%)`);
  }
  if (soonestResetAt) {
    summaryLines.push(`Soonest pool reset: #${soonestResetAt.index} ${soonestResetAt.maskedEmail} · ${soonestResetAt.pool} @ ${soonestResetAt.resetAt}`);
  }

  let switchAdvisory;
  if (pendingRestartAccount) {
    switchAdvisory = {
      level: 'pending_restart',
      shouldSwitch: false,
      reason: `Credentials are staged for #${pendingRestartAccount.index} (${pendingRestartAccount.maskedEmail}). Restart desktop and switch mobile Remote Control browser.`,
      recommendedTargetIndex: pendingRestartAccount.index
    };
  } else if (activeAccount && activeAccount.suspended) {
    switchAdvisory = {
      level: 'critical',
      shouldSwitch: Boolean(recommendedFallback),
      reason: recommendedFallback
        ? `Active account #${activeAccount.index} (${activeAccount.maskedEmail}) is suspended. Recommend switching to #${recommendedFallback.index} (${recommendedFallback.maskedEmail}).`
        : `Active account #${activeAccount.index} (${activeAccount.maskedEmail}) is suspended, and no healthy backup account is available.`,
      recommendedTargetIndex: recommendedFallback ? recommendedFallback.index : null
    };
  } else if (activeAccount && activeAccount.authInvalid) {
    switchAdvisory = {
      level: 'critical',
      shouldSwitch: Boolean(recommendedFallback),
      reason: recommendedFallback
        ? `Active account #${activeAccount.index} (${activeAccount.maskedEmail}) requires re-authentication. Recommend switching to #${recommendedFallback.index} (${recommendedFallback.maskedEmail}).`
        : `Active account #${activeAccount.index} (${activeAccount.maskedEmail}) requires re-authentication, and no healthy backup account is available.`,
      recommendedTargetIndex: recommendedFallback ? recommendedFallback.index : null
    };
  } else if (lowestActivePool && lowestActivePool.remainingPct <= 15) {
    switchAdvisory = {
      level: 'critical',
      shouldSwitch: Boolean(recommendedFallback),
      reason: recommendedFallback
        ? `Active pool ${lowestActivePool.pool} is critically low (${lowestActivePool.remainingPct}%). Recommend switching to #${recommendedFallback.index} (${recommendedFallback.maskedEmail}).`
        : `Active pool ${lowestActivePool.pool} is critically low (${lowestActivePool.remainingPct}%), and no healthy backup account is available.`,
      recommendedTargetIndex: recommendedFallback ? recommendedFallback.index : null
    };
  } else if (lowestActivePool && lowestActivePool.remainingPct <= 35) {
    switchAdvisory = {
      level: 'warning',
      shouldSwitch: false,
      reason: `Active pool ${lowestActivePool.pool} is running low (${lowestActivePool.remainingPct}%).`,
      recommendedTargetIndex: recommendedFallback ? recommendedFallback.index : null
    };
  } else if (activeAccount && !lowestActivePool) {
    switchAdvisory = {
      level: 'unknown',
      shouldSwitch: false,
      reason: 'Quota not yet refreshed for active account. Pass refresh: true to probe current usage.',
      recommendedTargetIndex: recommendedFallback ? recommendedFallback.index : null
    };
  } else {
    switchAdvisory = {
      level: 'healthy',
      shouldSwitch: false,
      reason: activeAccount ? 'Active account quota pools are healthy.' : 'No active account detected yet.',
      recommendedTargetIndex: recommendedFallback ? recommendedFallback.index : null
    };
  }

  return deepStripSensitiveFields({
    ok: true,
    readOnly: true,
    generatedAt: new Date(nowMs).toISOString(),
    totalAccounts: accounts.length,
    healthyBackupCount,
    activeAccount: activeAccount ? { index: activeAccount.index, maskedEmail: activeAccount.maskedEmail, planTier: activeAccount.planTier, quotas: activeAccount.quotas } : null,
    lowestActivePool,
    switchAdvisory,
    pendingRestartTarget: pendingRestartAccount ? { index: pendingRestartAccount.index, maskedEmail: pendingRestartAccount.maskedEmail } : null,
    recommendedFallback: recommendedFallback
      ? {
          index: recommendedFallback.index,
          maskedEmail: recommendedFallback.maskedEmail,
          planTier: recommendedFallback.planTier,
          compositeScore: recommendedFallback.compositeScore,
          quotas: recommendedFallback.quotas
        }
      : null,
    soonestResetAt,
    summaryMarkdown: summaryLines.join('\n'),
    automation: {
      autoSwitchEnabled,
      webhookEnabled
    },
    accounts
  });
}

function detectRemoteHostRuntime(options = {}) {
  const base = (wslBridgeUtils && typeof wslBridgeUtils.detectWslRuntime === 'function')
    ? wslBridgeUtils.detectWslRuntime(options)
    : (() => {
        const platform = String(options.platform || process.platform || 'linux');
        const env = options.env || process.env || {};
        const distroName = String(env.WSL_DISTRO_NAME || '').trim() || null;
        const isWsl = platform === 'linux' && Boolean(distroName || String(env.WSL_INTEROP || '').trim());
        const hostKind = platform === 'win32'
          ? 'windows'
          : (platform === 'darwin' ? 'macos' : (isWsl ? 'wsl2' : 'linux'));
        return { platform, isWsl, wslVersion: isWsl ? 2 : null, distroName, hasInterop: Boolean(env.WSL_INTEROP), hostKind };
      })();
  return {
    platform: base.platform,
    hostKind: base.hostKind,
    isWsl: Boolean(base.isWsl),
    wslVersion: base.wslVersion ?? null,
    distroName: base.distroName || null,
    remoteSwitchAllowed: Boolean(options.allowRemoteSwitch),
    supportedProtocolVersions: Array.from(SUPPORTED_MCP_PROTOCOL_VERSIONS)
  };
}

function buildRemoteReconnectGuidance(targetMaskedEmail, opts = {}) {
  const target = targetMaskedEmail || '--';
  const pendingRestart = Boolean(opts.pendingRestart);
  const mode = String(opts.mode || '').trim().toLowerCase();
  const runtimeEnv = opts.runtimeEnv || null;
  const hostSuffix = runtimeEnv?.isWsl
    ? ` (WSL${runtimeEnv.wslVersion || 2}${runtimeEnv.distroName ? `/${runtimeEnv.distroName}` : ''} session bridged to Windows desktop host)`
    : (runtimeEnv?.hostKind === 'macos' ? ' (macOS desktop host)' : '');
  if (mode === 'isolated_remote_control') {
    return `Isolated Remote Control instance launched for ${target}${hostSuffix} without restarting desktop. Switch your mobile Remote Control browser (antigravity.google.com) to ${target} to connect directly.`;
  }
  if (pendingRestart) {
    return `Desktop credentials are staged for ${target}${hostSuffix}. Restart Antigravity on desktop, then switch your mobile Remote Control browser (antigravity.google.com) to ${target} to reconnect (or use launch_account_remote_control to run a backup account without restarting desktop).`;
  }
  return `Desktop is now using ${target}${hostSuffix}. Switch your mobile Remote Control browser (antigravity.google.com) to ${target} to rediscover and reconnect this workstation, or launch an isolated backup Remote Control instance without restarting desktop.`;
}

async function getRemoteSwitchStatus(options = {}) {
  const snapshot = await probeAccountsQuotaReadOnly(options);
  const runtimeEnv = detectRemoteHostRuntime(options);
  let wslBridge = null;
  if (runtimeEnv.isWsl && options.includeWslDiagnostics !== false && wslBridgeUtils && typeof wslBridgeUtils.probeWindowsHostPathsFromWsl === 'function' && typeof wslBridgeUtils.buildWslSyncDiagnosticSummary === 'function') {
    try {
      const probe = wslBridgeUtils.probeWindowsHostPathsFromWsl(options);
      wslBridge = wslBridgeUtils.buildWslSyncDiagnosticSummary(probe, options);
    } catch {
      wslBridge = null;
    }
  }
  const lastEvent = options.lastSwitchEvent || null;
  const pending = snapshot.pendingRestartTarget;
  const targetMasked = pending?.maskedEmail
    || (lastEvent?.targetEmail ? safeMaskEmail(lastEvent.targetEmail) : null)
    || snapshot.activeAccount?.maskedEmail
    || null;

  return deepStripSensitiveFields({
    ok: true,
    readOnly: true,
    runtimeEnv,
    ...(wslBridge ? { wslBridge } : {}),
    totalAccounts: snapshot.totalAccounts,
    healthyBackupCount: snapshot.healthyBackupCount,
    activeAccount: snapshot.activeAccount,
    lowestActivePool: snapshot.lowestActivePool,
    switchAdvisory: snapshot.switchAdvisory,
    pendingRestart: Boolean(pending),
    pendingRestartTarget: pending,
    recommendedFallback: snapshot.recommendedFallback,
    soonestResetAt: snapshot.soonestResetAt,
    summaryMarkdown: snapshot.summaryMarkdown,
    lastSwitchEvent: lastEvent
      ? {
          status: safeScrubText(lastEvent.status || 'unknown'),
          fromMaskedEmail: lastEvent.fromEmail ? safeMaskEmail(lastEvent.fromEmail) : null,
          targetMaskedEmail: lastEvent.targetEmail ? safeMaskEmail(lastEvent.targetEmail) : null,
          at: lastEvent.at || null,
          webhookNotified: Boolean(lastEvent.webhookNotified),
          reason: safeScrubText(lastEvent.reason || '')
        }
      : null,
    reconnectGuidance: targetMasked
      ? buildRemoteReconnectGuidance(targetMasked, { pendingRestart: Boolean(pending), runtimeEnv })
      : 'No active account detected yet.'
  });
}

function buildSafeIsolatedProfileName(rawEmail, accountIndex) {
  const norm = String(rawEmail || '').trim().toLowerCase();
  const digest = crypto.createHash('sha256').update(norm || `acct-${accountIndex}`).digest('hex').slice(0, 8);
  return `rc-profile-${accountIndex}-${digest}`;
}

async function resolveControlledTargetAccount(args = {}, options = {}) {
  const manager = options.accountsManager
    || (typeof getSharedAccountsManager === 'function'
      ? getSharedAccountsManager(options.stateDir ? { stateDir: options.stateDir, forceNew: true } : undefined)
      : null);
  const rawState = options.accountsState
    || (manager && typeof manager.getPublicState === 'function' ? await manager.getPublicState({ refresh: false }) : null)
    || (manager && typeof manager.getOverviewState === 'function' ? manager.getOverviewState() : null)
    || { accounts: [] };
  const rawAccounts = Array.isArray(rawState?.accounts) ? rawState.accounts : [];

  const hasTargetIndex = args.targetIndex !== undefined && args.targetIndex !== null && args.targetIndex !== '';
  const reqIdx = (hasTargetIndex && typeof args.targetIndex !== 'boolean') ? Number(args.targetIndex) : NaN;
  const hasRawMasked = args.targetMaskedEmail !== undefined && args.targetMaskedEmail !== null && args.targetMaskedEmail !== '';
  if (hasRawMasked && typeof args.targetMaskedEmail !== 'string') {
    return {
      ok: false,
      code: 'INVALID_TARGET_EMAIL',
      error: 'targetMaskedEmail must be a non-empty string.'
    };
  }
  const reqMasked = hasRawMasked ? args.targetMaskedEmail.trim().toLowerCase() : '';
  if (!hasTargetIndex && !reqMasked) {
    return {
      ok: false,
      code: 'MISSING_TARGET',
      error: 'Either targetIndex (#1, #2, ...) or targetMaskedEmail is required.'
    };
  }
  if (hasTargetIndex && (!Number.isInteger(reqIdx) || reqIdx < 1)) {
    return {
      ok: false,
      code: 'INVALID_TARGET_INDEX',
      error: 'targetIndex must be a 1-based positive integer.'
    };
  }

  let matchedRaw = null;
  let matchedIdx = -1;
  if (hasTargetIndex) {
    if (Number.isInteger(reqIdx) && reqIdx >= 1 && reqIdx <= rawAccounts.length) {
      matchedIdx = reqIdx - 1;
      matchedRaw = rawAccounts[matchedIdx];
      if (reqMasked) {
        const idxMasked = safeMaskEmail(matchedRaw?.email || matchedRaw?.maskedEmail || '').toLowerCase();
        if (idxMasked !== reqMasked) {
          return {
            ok: false,
            code: 'TARGET_MISMATCH',
            error: `targetIndex #${reqIdx} (${idxMasked}) does not match targetMaskedEmail (${reqMasked}).`
          };
        }
      }
    }
  } else if (reqMasked) {
    const matches = [];
    rawAccounts.forEach((acc, idx) => {
      const m = safeMaskEmail(acc?.email || acc?.maskedEmail || '').toLowerCase();
      if (m === reqMasked) matches.push({ acc, idx });
    });
    if (matches.length > 1) {
      return {
        ok: false,
        code: 'AMBIGUOUS_MASKED_TARGET',
        error: 'Multiple accounts share this masked email. Specify targetIndex (#1, #2, ...) instead.'
      };
    }
    if (matches.length === 1) {
      matchedRaw = matches[0].acc;
      matchedIdx = matches[0].idx;
    }
  }

  if (!matchedRaw) {
    return { ok: false, code: 'TARGET_NOT_FOUND', error: 'Target account not found in local pool.' };
  }

  const targetIsActive = Boolean(matchedRaw.isActive ?? matchedRaw.is_active);
  const targetPendingRestart = Boolean(matchedRaw.pendingRestartTarget ?? matchedRaw.pending_restart_target);
  const targetAuthInvalid = Boolean(matchedRaw.authInvalid ?? matchedRaw.auth_invalid);
  const targetEmailRaw = matchedRaw.email || matchedRaw.maskedEmail || '';
  if (options.rejectActive && targetIsActive && !targetPendingRestart) {
    return {
      ok: false,
      code: 'ALREADY_ACTIVE',
      error: `Account #${matchedIdx + 1} (${safeMaskEmail(targetEmailRaw)}) is already active.`
    };
  }
  if (!options.allowUnavailableTarget && matchedRaw.suspended) {
    return {
      ok: false,
      code: 'TARGET_SUSPENDED',
      error: `Account #${matchedIdx + 1} (${safeMaskEmail(targetEmailRaw)}) is suspended and cannot be used.`
    };
  }
  if (!options.allowUnavailableTarget && targetAuthInvalid) {
    return {
      ok: false,
      code: 'TARGET_AUTH_INVALID',
      error: `Account #${matchedIdx + 1} (${safeMaskEmail(targetEmailRaw)}) requires re-authentication first.`
    };
  }

  const fromAcc = rawAccounts.find((a) => a && Boolean(a.isActive ?? a.is_active)) || null;
  return {
    ok: true,
    manager,
    rawState,
    rawAccounts,
    matchedRaw,
    matchedIdx,
    targetIsActive,
    targetPendingRestart,
    targetEmailRaw,
    targetMasked: safeMaskEmail(targetEmailRaw),
    fromAcc,
    fromMasked: fromAcc ? safeMaskEmail(fromAcc.email || fromAcc.maskedEmail || '') : null
  };
}

async function executeRemoteAccountSwitch(args = {}, options = {}) {
  const allowRemoteSwitch = Boolean(options.allowRemoteSwitch);
  if (!allowRemoteSwitch) {
    return {
      ok: false,
      code: 'REMOTE_SWITCH_DISABLED',
      error: 'Remote account switching is disabled by default. Enable allowRemoteSwitch in host configuration to allow controlled switching.'
    };
  }
  if (args.confirm !== true) {
    return {
      ok: false,
      code: 'CONFIRMATION_REQUIRED',
      error: 'Explicit confirm: true is required before switching desktop account credentials.'
    };
  }

  const resolved = await resolveControlledTargetAccount(args, { ...options, rejectActive: true });
  if (!resolved.ok) return resolved;

  const {
    manager,
    rawState,
    matchedRaw,
    matchedIdx,
    targetMasked,
    fromAcc,
    fromMasked
  } = resolved;
  const runtimeEnv = detectRemoteHostRuntime(options);

  if (args.dryRun === true) {
    return deepStripSensitiveFields({
      ok: true,
      dryRun: true,
      targetIndex: matchedIdx + 1,
      fromMaskedEmail: fromMasked,
      targetMaskedEmail: targetMasked,
      reconnectGuidance: buildRemoteReconnectGuidance(targetMasked, { pendingRestart: true, runtimeEnv })
    });
  }

  const switchFn = typeof options.switchAccount === 'function'
    ? options.switchAccount
    : (manager && typeof manager.switchAccount === 'function' ? (email, opts) => manager.switchAccount(email, opts) : null);
  if (!switchFn) {
    return {
      ok: false,
      code: 'SWITCH_EXECUTOR_UNAVAILABLE',
      error: 'Local accounts manager switch executor is unavailable in this environment.'
    };
  }

  const switchLock = options.switchLock && typeof options.switchLock === 'object' ? options.switchLock : null;
  if (switchLock && switchLock.inFlight) {
    return {
      ok: false,
      code: 'SWITCH_IN_PROGRESS',
      error: 'An account switch is already in progress. Please wait for it to finish.'
    };
  }
  if (switchLock) switchLock.inFlight = true;

  const webhookSender = typeof options.sendWebhookNotification === 'function'
    ? options.sendWebhookNotification
    : sendWebhookNotification;
  const webhookConfig = options.webhookConfig || rawState?.webhookNotification || null;

  try {
    const switchRes = await switchFn(matchedRaw.email, {
      source: 'remote_control_mcp',
      autoRestart: args.autoRestart === true
    });
    const succeeded = Boolean(switchRes && switchRes.ok !== false);
    const pendingRestart = Boolean(switchRes?.pendingRestart || switchRes?.requiresRestart);
    let webhookResult = null;
    if (webhookConfig && webhookConfig.enabled && typeof webhookSender === 'function') {
      try {
        webhookResult = await webhookSender(webhookConfig, {
          eventType: succeeded ? 'switch_succeeded' : 'switch_failed',
          fromEmail: fromAcc?.email || '',
          toEmail: matchedRaw.email || '',
          reason: succeeded ? 'Remote Control MCP switch' : safeScrubText(switchRes?.error || 'Switch failed'),
          pendingRestart
        });
      } catch (whErr) {
        webhookResult = { ok: false, error: safeScrubText(whErr?.message || String(whErr)) };
      }
    }
    if (!succeeded) {
      if (typeof options.onSwitchEvent === 'function') {
        try {
          options.onSwitchEvent({
            status: 'failed',
            fromEmail: fromAcc?.email || null,
            targetEmail: matchedRaw.email || null,
            at: new Date().toISOString(),
            webhookNotified: Boolean(webhookResult?.ok),
            reason: safeScrubText(switchRes?.error || 'Desktop account switch failed')
          });
        } catch { }
      }
      return deepStripSensitiveFields({
        ok: false,
        code: 'SWITCH_FAILED',
        targetIndex: matchedIdx + 1,
        targetMaskedEmail: targetMasked,
        error: safeScrubText(switchRes?.error || 'Desktop account switch failed'),
        webhookNotified: Boolean(webhookResult?.ok)
      });
    }
    if (typeof options.onSwitchEvent === 'function') {
      try {
        options.onSwitchEvent({
          status: pendingRestart ? 'pending_restart' : 'succeeded',
          fromEmail: fromAcc?.email || null,
          targetEmail: matchedRaw.email || null,
          at: new Date().toISOString(),
          webhookNotified: Boolean(webhookResult?.ok),
          reason: 'Remote Control MCP switch'
        });
      } catch { }
    }
    return deepStripSensitiveFields({
      ok: true,
      switched: true,
      pendingRestart,
      targetIndex: matchedIdx + 1,
      fromMaskedEmail: fromMasked,
      targetMaskedEmail: targetMasked,
      webhookNotified: Boolean(webhookResult?.ok),
      reconnectGuidance: buildRemoteReconnectGuidance(targetMasked, { pendingRestart, runtimeEnv })
    });
  } catch (err) {
    const errText = safeScrubText(err?.message || String(err));
    let webhookResult = null;
    if (webhookConfig && webhookConfig.enabled && typeof webhookSender === 'function') {
      try {
        webhookResult = await webhookSender(webhookConfig, {
          eventType: 'switch_failed',
          fromEmail: fromAcc?.email || '',
          toEmail: matchedRaw.email || '',
          reason: errText || 'Switch exception',
          pendingRestart: false
        });
      } catch (whErr) {
        webhookResult = { ok: false, error: safeScrubText(whErr?.message || String(whErr)) };
      }
    }
    if (typeof options.onSwitchEvent === 'function') {
      try {
        options.onSwitchEvent({
          status: 'exception',
          fromEmail: fromAcc?.email || null,
          targetEmail: matchedRaw.email || null,
          at: new Date().toISOString(),
          webhookNotified: Boolean(webhookResult?.ok),
          reason: errText || 'Switch exception'
        });
      } catch { }
    }
    return deepStripSensitiveFields({
      ok: false,
      code: 'SWITCH_EXCEPTION',
      targetIndex: matchedIdx + 1,
      targetMaskedEmail: targetMasked,
      webhookNotified: Boolean(webhookResult?.ok),
      error: errText
    });
  } finally {
    if (switchLock) switchLock.inFlight = false;
  }
}

function isMcpTestRuntime(options = {}) {
  const envObj = options.env || process.env;
  return String(envObj?.AG_METER_TEST_MODE || process.env.AG_METER_TEST_MODE || '').trim() === '1'
    || Boolean(envObj?.NODE_TEST_CONTEXT || process.env.NODE_TEST_CONTEXT);
}

function buildAccountInstanceKey(rawEmail, accountIndex) {
  const norm = String(rawEmail || '').trim().toLowerCase();
  return crypto.createHash('sha256').update(norm || `acct-${accountIndex}`).digest('hex').slice(0, 24);
}

function resolveRemoteControlInstancesPath(options = {}) {
  const explicitDir = typeof options.stateDir === 'string' && options.stateDir.trim()
    ? path.resolve(options.stateDir.trim())
    : '';
  if (explicitDir) {
    return path.join(explicitDir, REMOTE_CONTROL_INSTANCES_FILENAME);
  }
  const envObj = options.env || process.env || {};
  const envDir = typeof envObj.AG_METER_STATE_DIR === 'string' && envObj.AG_METER_STATE_DIR.trim()
    ? path.resolve(envObj.AG_METER_STATE_DIR.trim())
    : '';
  if (envDir) {
    return path.join(envDir, REMOTE_CONTROL_INSTANCES_FILENAME);
  }
  if (isMcpTestRuntime(options)) {
    return null;
  }
  try {
    const asarEngine = require('./asar-engine');
    if (asarEngine && typeof asarEngine.getStateDir === 'function') {
      const dir = asarEngine.getStateDir({ env: envObj, platform: options.platform || process.platform });
      if (dir) return path.join(path.resolve(dir), REMOTE_CONTROL_INSTANCES_FILENAME);
    }
  } catch { }
  return null;
}

function readRemoteControlInstancesTable(filePath) {
  if (!filePath || !fs.existsSync(filePath)) {
    return { version: 1, instances: {} };
  }
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    const srcInstances = (parsed && typeof parsed === 'object' && parsed.instances && typeof parsed.instances === 'object' && !Array.isArray(parsed.instances))
      ? parsed.instances
      : {};
    const cleanInstances = {};
    for (const [k, v] of Object.entries(srcInstances)) {
      if (DANGEROUS_INSTANCE_KEYS.has(k) || !v || typeof v !== 'object' || Array.isArray(v)) continue;
      if (!Number.isInteger(v.pid) || v.pid <= 0) continue;
      cleanInstances[k] = {
        accountKey: k,
        profileName: typeof v.profileName === 'string' ? v.profileName : '',
        maskedEmail: typeof v.maskedEmail === 'string' ? v.maskedEmail : '--',
        targetIndex: Number.isInteger(v.targetIndex) ? v.targetIndex : null,
        pid: v.pid,
        startedAt: typeof v.startedAt === 'string' ? v.startedAt : null
      };
    }
    return { version: 1, instances: cleanInstances };
  } catch {
    return { version: 1, instances: {} };
  }
}

function writeRemoteControlInstancesTable(filePath, table, options = {}) {
  if (!filePath) return { ok: false, skipped: true };
  const fsImpl = options.fsImpl || fs;
  const resolved = path.resolve(filePath);
  const dir = path.dirname(resolved);
  fsImpl.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const payload = JSON.stringify({
    version: 1,
    updatedAt: new Date().toISOString(),
    instances: table && table.instances && typeof table.instances === 'object' ? table.instances : {}
  }, null, 2) + '\n';
  const tmpPath = `${resolved}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fsImpl.writeFileSync(tmpPath, payload, { encoding: 'utf8', mode: 0o600 });
    renameWithTransientRetrySync(tmpPath, resolved, {
      renameSync: typeof options.renameSync === 'function' ? options.renameSync : fsImpl.renameSync.bind(fsImpl),
      sleepSync: options.sleepSync,
      maxRetries: options.maxRetries,
      retryDelaysMs: options.retryDelaysMs
    });
    if (typeof fsImpl.chmodSync === 'function') {
      try { fsImpl.chmodSync(resolved, 0o600); } catch { }
    }
    return { ok: true, path: resolved };
  } catch (err) {
    try { fsImpl.unlinkSync(tmpPath); } catch { }
    return { ok: false, error: safeScrubText(err?.message || 'write_failed') };
  }
}

function defaultIsPidAlive(pid) {
  const num = Number(pid);
  if (!Number.isInteger(num) || num <= 0) return false;
  try {
    process.kill(num, 0);
    return true;
  } catch (err) {
    if (err && err.code === 'EPERM') return true;
    return false;
  }
}

function checkPidAlive(pid, options = {}) {
  const checker = typeof options.isPidAliveFn === 'function' ? options.isPidAliveFn : defaultIsPidAlive;
  try {
    return Boolean(checker(pid));
  } catch {
    return false;
  }
}

const SENSITIVE_WORKSPACE_SEGMENTS = new Set([
  '.ssh',
  '.gnupg',
  '.aws',
  '.kube',
  '.azure',
  '.antigravity-context-viewer'
]);

function hasSensitiveWorkspaceSegment(segments) {
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i].toLowerCase();
    if (SENSITIVE_WORKSPACE_SEGMENTS.has(seg)) return true;
    if (seg === '.config' && i + 1 < segments.length) {
      const nextSeg = segments[i + 1].toLowerCase();
      if (nextSeg === 'gcloud' || nextSeg === 'gh' || nextSeg === 'aws' || nextSeg === 'ssh') {
        return true;
      }
    }
  }
  return false;
}

function validateRemoteControlWorkspacePath(rawWorkspacePath, options = {}) {
  if (typeof rawWorkspacePath !== 'string' || !rawWorkspacePath.trim() || /[\x00-\x1f\x7f\r\n]/.test(rawWorkspacePath)) {
    return {
      ok: false,
      code: 'INVALID_WORKSPACE_PATH',
      error: 'workspacePath must be a valid non-empty directory path string without control characters.'
    };
  }
  const trimmed = rawWorkspacePath.trim();
  const platform = options.platform || process.platform;
  const envObj = options.env || process.env || {};
  const homeDir = options.homeDir || envObj.USERPROFILE || envObj.HOME || os.homedir();

  if (/^\\\\[?.]\\/.test(trimmed) || /^\\\\[^\\]+\\?$/.test(trimmed)) {
    return {
      ok: false,
      code: 'UNSAFE_WORKSPACE_PATH',
      error: 'System device or bare UNC root paths are not allowed as workspacePath.'
    };
  }

  if (trimmed === '~' || trimmed === '~/' || trimmed === '~\\') {
    return {
      ok: false,
      code: 'UNSAFE_WORKSPACE_PATH',
      error: 'Bare home root directory is not allowed as workspacePath; choose a dedicated project subdirectory.'
    };
  }

  let candidate = trimmed;
  if (/^~[\\/]/.test(trimmed)) {
    const relFromHome = trimmed.slice(2);
    const homeSegments = relFromHome.split(/[\\/]+/).filter(Boolean);
    if (hasSensitiveWorkspaceSegment(homeSegments)) {
      return {
        ok: false,
        code: 'UNSAFE_WORKSPACE_PATH',
        error: 'Sensitive credential or configuration directories are not allowed as workspacePath.'
      };
    }
    candidate = path.join(homeDir, relFromHome);
  }

  const isExplicitPosix = candidate.startsWith('/') && !candidate.startsWith('//');
  const isExplicitWindows = /^[A-Za-z]:(?:[\\/]|$)/.test(candidate);

  if (isExplicitPosix) {
    const normPosix = path.posix.normalize(candidate).replace(/\/+$/, '') || '/';
    if (normPosix === '/') {
      return {
        ok: false,
        code: 'UNSAFE_WORKSPACE_PATH',
        error: 'Filesystem root (/) is not allowed as workspacePath.'
      };
    }
    const posixSegments = normPosix.split('/').filter(Boolean);
    if (hasSensitiveWorkspaceSegment(posixSegments)) {
      return {
        ok: false,
        code: 'UNSAFE_WORKSPACE_PATH',
        error: 'Sensitive credential or configuration directories are not allowed as workspacePath.'
      };
    }
    const lowerPosix = normPosix.toLowerCase();
    const blockedPosixPrefixes = [
      '/bin', '/sbin', '/usr', '/etc', '/sys', '/proc', '/dev', '/boot', '/lib', '/lib64',
      '/run', '/root', '/system', '/library', '/applications',
      '/private/etc', '/private/var/db', '/private/var/root',
      '/var/log', '/var/db', '/var/run', '/var/lib', '/var/spool', '/var/mail', '/var/backups', '/var/cache', '/var/root'
    ];
    for (const prefix of blockedPosixPrefixes) {
      if (lowerPosix === prefix || lowerPosix.startsWith(`${prefix}/`)) {
        return {
          ok: false,
          code: 'UNSAFE_WORKSPACE_PATH',
          error: 'System directory paths are not allowed as workspacePath.'
        };
      }
    }
    const blockedPosixExact = new Set(['/var', '/private/var', '/users', '/home', '/volumes', '/mnt']);
    if (blockedPosixExact.has(lowerPosix)) {
      return {
        ok: false,
        code: 'UNSAFE_WORKSPACE_PATH',
        error: 'System or top-level user directories are not allowed as workspacePath.'
      };
    }
    return {
      ok: true,
      workspacePath: platform === 'win32' ? normPosix : path.resolve(normPosix)
    };
  }

  if (isExplicitWindows || platform === 'win32') {
    const normalizedWin = isExplicitWindows
      ? (/^[A-Za-z]:$/.test(candidate) ? `${candidate}\\` : path.win32.normalize(candidate))
      : path.win32.resolve(candidate);
    const rootWin = path.win32.parse(normalizedWin).root;
    if (normalizedWin.replace(/\\+$/, '').toLowerCase() === rootWin.replace(/\\+$/, '').toLowerCase()) {
      return {
        ok: false,
        code: 'UNSAFE_WORKSPACE_PATH',
        error: 'Drive root directories are not allowed as workspacePath.'
      };
    }
    const winSegments = normalizedWin.replace(/^[A-Za-z]:\\*/, '').split(/\\+/).filter(Boolean);
    if (hasSensitiveWorkspaceSegment(winSegments)) {
      return {
        ok: false,
        code: 'UNSAFE_WORKSPACE_PATH',
        error: 'Sensitive credential or configuration directories are not allowed as workspacePath.'
      };
    }
    const lowerWin = normalizedWin.replace(/\\+$/, '').toLowerCase();
    const driveBody = lowerWin.replace(/^[a-z]:\\/, '');
    const blockedWinPrefixes = [
      'windows',
      'program files',
      'program files (x86)',
      'programdata',
      'recovery',
      '$recycle.bin',
      'system volume information',
      'perflogs',
      'boot'
    ];
    for (const prefix of blockedWinPrefixes) {
      if (driveBody === prefix || driveBody.startsWith(`${prefix}\\`)) {
        return {
          ok: false,
          code: 'UNSAFE_WORKSPACE_PATH',
          error: 'Windows system directories are not allowed as workspacePath.'
        };
      }
    }
    if (driveBody === 'users') {
      return {
        ok: false,
        code: 'UNSAFE_WORKSPACE_PATH',
        error: 'Users root directory is not allowed as workspacePath.'
      };
    }
    if (
      lowerWin.includes('\\appdata\\roaming\\microsoft\\credentials')
      || lowerWin.includes('\\appdata\\roaming\\microsoft\\protect')
      || lowerWin.includes('\\appdata\\local\\microsoft\\credentials')
    ) {
      return {
        ok: false,
        code: 'UNSAFE_WORKSPACE_PATH',
        error: 'Windows credential store directories are not allowed as workspacePath.'
      };
    }
    return {
      ok: true,
      workspacePath: platform === 'win32' ? path.resolve(normalizedWin) : normalizedWin
    };
  }

  const resolvedGeneric = path.resolve(candidate);
  const genericSegments = resolvedGeneric.split(/[\\/]+/).filter(Boolean);
  if (hasSensitiveWorkspaceSegment(genericSegments)) {
    return {
      ok: false,
      code: 'UNSAFE_WORKSPACE_PATH',
      error: 'Sensitive credential or configuration directories are not allowed as workspacePath.'
    };
  }
  return {
    ok: true,
    workspacePath: resolvedGeneric
  };
}

function settleSpawnedChildProcess(child, settleWindowMs) {
  if (!child || typeof child !== 'object') {
    return Promise.resolve({ ok: false, error: new Error('spawn_failed') });
  }
  const hasEventApi = typeof child.on === 'function' || typeof child.once === 'function';
  if (!hasEventApi) {
    return Promise.resolve({ ok: true, error: null });
  }
  const waitMs = (Number.isFinite(settleWindowMs) && settleWindowMs >= 0)
    ? Math.min(settleWindowMs, 5000)
    : 50;
  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    const remove = (ev, fn) => {
      if (typeof child.off === 'function') child.off(ev, fn);
      else if (typeof child.removeListener === 'function') child.removeListener(ev, fn);
    };
    const finish = (ok, err) => {
      if (settled) return;
      settled = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      remove('error', onError);
      remove('spawn', onSpawn);
      remove('exit', onExit);
      if (typeof child.on === 'function') {
        child.on('error', () => { });
      }
      resolve({ ok, error: err || null });
    };
    const onError = (err) => {
      finish(false, err || new Error('spawn_failed'));
    };
    const onSpawn = () => {
      finish(true, null);
    };
    const onExit = (code, signal) => {
      if (code !== 0 || signal) {
        finish(false, new Error(signal ? `spawn_exited_${signal}` : `spawn_exited_${code}`));
        return;
      }
      finish(true, null);
    };
    if (typeof child.once === 'function') {
      child.once('error', onError);
      child.once('spawn', onSpawn);
      child.once('exit', onExit);
    } else {
      child.on('error', onError);
      child.on('spawn', onSpawn);
      child.on('exit', onExit);
    }
    timer = setTimeout(() => {
      finish(true, null);
    }, waitMs);
    if (typeof timer.unref === 'function') timer.unref();
  });
}

async function terminateRemoteControlProcessTree(pid, options = {}) {
  const numPid = Number(pid);
  if (!Number.isInteger(numPid) || numPid <= 0) {
    return {
      ok: false,
      code: 'STOP_FAILED',
      error: 'Invalid target process PID.'
    };
  }
  const platform = options.platform || process.platform;
  const inTestMode = isMcpTestRuntime(options);
  if (platform === 'win32') {
    const execFileFn = typeof options._execFile === 'function' ? options._execFile : childProcess.execFile;
    const taskkillRes = await new Promise((resolve) => {
      try {
        execFileFn(
          'taskkill',
          ['/PID', String(numPid), '/T', '/F'],
          { windowsHide: true, timeout: 10000 },
          (err, stdout, stderr) => {
            if (!err) {
              resolve({ ok: true });
              return;
            }
            const detail = `${String(stderr || '')} ${String(stdout || '')} ${String(err?.message || '')}`;
            if (err.code === 128 || /not found|no running instance|没有找到/i.test(detail)) {
              resolve({ ok: true, alreadyExited: true });
              return;
            }
            if (err.code === 'ENOENT') {
              resolve({ ok: false, fallbackKill: true, error: err });
              return;
            }
            resolve({ ok: false, error: err, stderr: String(stderr || '') });
          }
        );
      } catch (syncErr) {
        resolve({ ok: false, error: syncErr });
      }
    });
    if (taskkillRes.ok) {
      return { ok: true, alreadyExited: Boolean(taskkillRes.alreadyExited) };
    }
    if (!taskkillRes.fallbackKill || (inTestMode && typeof options._processKill !== 'function')) {
      return {
        ok: false,
        code: 'STOP_FAILED',
        error: safeScrubText(taskkillRes.stderr || taskkillRes.error?.message || 'Failed to terminate isolated Remote Control process tree.')
      };
    }
  }
  try {
    const killProc = typeof options._processKill === 'function' ? options._processKill : process.kill;
    killProc(numPid, 'SIGTERM');
    return { ok: true };
  } catch (killErr) {
    if (killErr && killErr.code === 'ESRCH') {
      return { ok: true, alreadyExited: true };
    }
    return {
      ok: false,
      code: 'STOP_FAILED',
      error: safeScrubText(killErr?.message || 'Failed to terminate isolated Remote Control instance.')
    };
  }
}

async function launchIsolatedRemoteControlProcess(email, options = {}) {
  const cliLauncher = options.cliLauncher || require('./meter-cli-launcher');
  const envObj = options.env || process.env;
  const platform = options.platform || process.platform;
  if (options.workspacePath !== undefined && options.workspacePath !== null && options.workspacePath !== '') {
    const wsCheck = validateRemoteControlWorkspacePath(options.workspacePath, options);
    if (!wsCheck.ok) return wsCheck;
  }
  const cliInfo = cliLauncher.resolveCliExecutable(options.cliPath, {
    ...options,
    env: envObj,
    platform
  });
  if (!cliInfo?.ok) {
    return {
      ok: false,
      code: cliInfo?.code || 'CLI_NOT_FOUND',
      error: safeScrubText(cliInfo?.error || 'Antigravity CLI executable (agy) was not found.')
    };
  }

  const wsInfo = await cliLauncher.resolveCliWorkspace({
    ...options,
    cwd: options.workspacePath || options.cwd,
    strictCwd: Boolean(options.workspacePath)
  });
  if (!wsInfo?.ok) {
    return {
      ok: false,
      code: wsInfo?.code || 'CWD_NOT_FOUND',
      error: safeScrubText(wsInfo?.error || 'Requested workspacePath does not exist.')
    };
  }

  const accProfile = await cliLauncher.resolveCliAccountProfile(email, {
    ...options,
    cwd: wsInfo.cwd,
    platform
  });
  if (!accProfile?.ok || !accProfile.isolated) {
    return {
      ok: false,
      code: accProfile?.code || 'PROFILE_PREPARE_ERROR',
      error: safeScrubText(accProfile?.error || 'Failed to prepare isolated OAuth account profile.')
    };
  }

  const appDataCliFlag = accProfile.appDataSubdir
    ? `--app_data_dir=${accProfile.appDataSubdir}`
    : null;
  const remoteFlag = String(options.remoteControlArg || 'remote-control').trim() || 'remote-control';
  const cliArgs = [
    ...(appDataCliFlag ? [appDataCliFlag] : []),
    remoteFlag
  ];

  let spawnEnv = { ...envObj };
  try {
    const { buildCliProxyEnv } = require('./meter-proxy');
    if (typeof buildCliProxyEnv === 'function') {
      spawnEnv = buildCliProxyEnv(envObj, options);
    }
  } catch { }
  spawnEnv.JETSKI_APP_DATA_DIR = accProfile.isolatedDir;
  spawnEnv.AGY_CLI_FORCE_FILE_TOKEN_STORAGE = '1';
  spawnEnv.AG_CLI_ACCOUNT_EMAIL = accProfile.email;
  delete spawnEnv.JETSKI_OAUTH_TOKEN;

  const spawnFn = typeof options._spawn === 'function' ? options._spawn : childProcess.spawn;
  const targetBin = cliInfo.exePath || cliInfo.cliPath;
  const isWindowsBatch = platform === 'win32' && /\.(cmd|bat)$/i.test(String(targetBin || ''));
  let child;
  try {
    if (isWindowsBatch) {
      child = spawnFn('cmd.exe', ['/d', '/c', targetBin, ...cliArgs], {
        cwd: wsInfo.cwd,
        env: spawnEnv,
        detached: true,
        stdio: 'ignore',
        windowsHide: true
      });
    } else {
      child = spawnFn(targetBin, cliArgs, {
        cwd: wsInfo.cwd,
        env: spawnEnv,
        detached: true,
        stdio: 'ignore',
        windowsHide: true
      });
    }
  } catch (err) {
    return {
      ok: false,
      code: 'CLI_SPAWN_FAILED',
      error: safeScrubText(err?.code || err?.message || 'spawn_failed')
    };
  }
  const settled = await settleSpawnedChildProcess(child, options.spawnSettleMs);
  child?.unref?.();
  if (!settled.ok) {
    return {
      ok: false,
      code: 'CLI_SPAWN_FAILED',
      error: safeScrubText(settled.error?.code || settled.error?.message || 'spawn_failed')
    };
  }
  const validPid = Number.isInteger(child?.pid) && child.pid > 0 ? child.pid : null;
  if (validPid === null) {
    return {
      ok: false,
      code: 'CLI_SPAWN_FAILED',
      error: 'CLI process spawned without a valid PID.'
    };
  }

  return {
    ok: true,
    launched: true,
    isolated: true,
    pid: validPid,
    appDataSubdir: accProfile.appDataSubdir || null,
    args: cliArgs
  };
}

async function executeLaunchAccountRemoteControl(args = {}, options = {}) {
  const allowRemoteSwitch = Boolean(options.allowRemoteSwitch);
  if (!allowRemoteSwitch) {
    return {
      ok: false,
      code: 'REMOTE_SWITCH_DISABLED',
      error: 'Isolated Remote Control launch is disabled by default. Enable allowRemoteSwitch in host configuration to allow controlled launch.'
    };
  }
  if (args.confirm !== true) {
    return {
      ok: false,
      code: 'CONFIRMATION_REQUIRED',
      error: 'Explicit confirm: true is required before launching an isolated Remote Control instance.'
    };
  }

  let workspacePath = null;
  if (args.workspacePath !== undefined && args.workspacePath !== null && args.workspacePath !== '') {
    const wsCheck = validateRemoteControlWorkspacePath(args.workspacePath, options);
    if (!wsCheck.ok) return wsCheck;
    workspacePath = wsCheck.workspacePath;
  }

  const resolved = await resolveControlledTargetAccount(args, { ...options, rejectActive: false });
  if (!resolved.ok) return resolved;

  const {
    rawState,
    matchedRaw,
    matchedIdx,
    targetIsActive,
    targetMasked,
    fromMasked
  } = resolved;
  const runtimeEnv = detectRemoteHostRuntime(options);
  const safeProfileName = buildSafeIsolatedProfileName(matchedRaw.email || targetMasked, matchedIdx + 1);
  const accountKey = buildAccountInstanceKey(matchedRaw.email || targetMasked, matchedIdx + 1);
  const instancesFilePath = resolveRemoteControlInstancesPath(options);
  const planTier = safeScrubText(matchedRaw.planTier || matchedRaw.plan_tier || matchedRaw.tierName || matchedRaw.tierCode || matchedRaw.tier || 'unknown');
  const mobileSteps = [
    '1. Keep your desktop Antigravity client running on its current account (no restart needed).',
    `2. Open antigravity.google.com on your phone browser and switch to Google account ${targetMasked}.`,
    '3. Select the newly launched isolated Remote Control session to connect directly.'
  ];

  let existingEntry = null;
  let instancesTable = null;
  if (instancesFilePath) {
    instancesTable = readRemoteControlInstancesTable(instancesFilePath);
    const candidateEntry = instancesTable.instances[accountKey];
    if (candidateEntry) {
      if (checkPidAlive(candidateEntry.pid, options)) {
        existingEntry = candidateEntry;
      } else {
        delete instancesTable.instances[accountKey];
        writeRemoteControlInstancesTable(instancesFilePath, instancesTable, options);
      }
    }
  }

  if (args.dryRun === true) {
    return deepStripSensitiveFields({
      ok: true,
      dryRun: true,
      mode: 'isolated_remote_control',
      desktopRestartRequired: false,
      targetIndex: matchedIdx + 1,
      targetIsActive,
      fromMaskedEmail: fromMasked,
      targetMaskedEmail: targetMasked,
      planTier,
      profileName: safeProfileName,
      ...(existingEntry ? { alreadyRunning: true, existingPid: existingEntry.pid } : {}),
      commandPreview: `agy --app_data_dir=<isolated:${safeProfileName}> remote-control`,
      reconnectGuidance: buildRemoteReconnectGuidance(targetMasked, {
        mode: 'isolated_remote_control',
        pendingRestart: false,
        runtimeEnv
      }),
      mobileSteps
    });
  }

  if (existingEntry && args.restart !== true) {
    return deepStripSensitiveFields({
      ok: true,
      launched: false,
      alreadyRunning: true,
      mode: 'isolated_remote_control',
      desktopRestartRequired: false,
      targetIndex: matchedIdx + 1,
      targetIsActive,
      fromMaskedEmail: fromMasked,
      targetMaskedEmail: targetMasked,
      planTier,
      profileName: existingEntry.profileName || safeProfileName,
      pid: existingEntry.pid,
      startedAt: existingEntry.startedAt || null,
      webhookNotified: false,
      reconnectGuidance: buildRemoteReconnectGuidance(targetMasked, {
        mode: 'isolated_remote_control',
        pendingRestart: false,
        runtimeEnv
      }),
      mobileSteps
    });
  }

  const platform = options.platform || process.platform;
  const hasInjectedLauncher = typeof options.launchCliFn === 'function';
  const hasInjectedKill = typeof options.killFn === 'function';
  const hasInjectedWinTaskkill = platform === 'win32' && typeof options._execFile === 'function';
  const inTestMode = isMcpTestRuntime(options);
  if (inTestMode && !hasInjectedLauncher) {
    return deepStripSensitiveFields({
      ok: false,
      code: 'BLOCKED_IN_TEST_MODE',
      blockedInTestMode: true,
      mode: 'isolated_remote_control',
      targetIndex: matchedIdx + 1,
      targetMaskedEmail: targetMasked,
      profileName: safeProfileName,
      error: 'Blocked external agy Remote Control process spawn in test mode without injected launchCliFn.'
    });
  }
  if (existingEntry && args.restart === true && inTestMode && !hasInjectedKill && !hasInjectedWinTaskkill) {
    return deepStripSensitiveFields({
      ok: false,
      code: 'BLOCKED_IN_TEST_MODE',
      blockedInTestMode: true,
      mode: 'isolated_remote_control',
      targetIndex: matchedIdx + 1,
      targetMaskedEmail: targetMasked,
      profileName: existingEntry.profileName || safeProfileName,
      pid: existingEntry.pid,
      error: 'Blocked terminating existing Remote Control process during restart in test mode without injected killFn.'
    });
  }

  const launchLock = (options.launchLock && typeof options.launchLock === 'object')
    ? options.launchLock
    : ((options.switchLock && typeof options.switchLock === 'object') ? options.switchLock : null);
  if (launchLock && launchLock.inFlight) {
    return {
      ok: false,
      code: 'LAUNCH_IN_PROGRESS',
      error: 'An isolated Remote Control launch or switch is already in progress. Please wait for it to finish.'
    };
  }
  if (launchLock) launchLock.inFlight = true;

  const webhookSender = typeof options.sendWebhookNotification === 'function'
    ? options.sendWebhookNotification
    : sendWebhookNotification;
  const webhookConfig = options.webhookConfig || rawState?.webhookNotification || null;

  try {
    let restartedPreviousPid = null;
    if (existingEntry && args.restart === true) {
      if (hasInjectedKill) {
        const stopRes = await options.killFn(existingEntry.pid, 'SIGTERM', {
          targetIndex: matchedIdx + 1,
          maskedEmail: targetMasked,
          profileName: existingEntry.profileName || safeProfileName
        });
        if (stopRes && stopRes.ok === false) {
          return deepStripSensitiveFields({
            ok: false,
            code: safeScrubText(stopRes.code || 'STOP_FAILED'),
            mode: 'isolated_remote_control',
            targetIndex: matchedIdx + 1,
            targetMaskedEmail: targetMasked,
            profileName: existingEntry.profileName || safeProfileName,
            pid: existingEntry.pid,
            error: safeScrubText(stopRes.error || 'Failed to stop existing isolated Remote Control instance before restart.')
          });
        }
      } else {
        const stopRes = await terminateRemoteControlProcessTree(existingEntry.pid, options);
        if (!stopRes.ok) {
          return deepStripSensitiveFields({
            ok: false,
            code: safeScrubText(stopRes.code || 'STOP_FAILED'),
            mode: 'isolated_remote_control',
            targetIndex: matchedIdx + 1,
            targetMaskedEmail: targetMasked,
            profileName: existingEntry.profileName || safeProfileName,
            pid: existingEntry.pid,
            error: safeScrubText(stopRes.error || 'Failed to terminate previous isolated instance.')
          });
        }
      }
      restartedPreviousPid = existingEntry.pid;
      if (instancesFilePath && instancesTable) {
        delete instancesTable.instances[accountKey];
        writeRemoteControlInstancesTable(instancesFilePath, instancesTable, options);
      }
    }

    const launchRes = hasInjectedLauncher
      ? await options.launchCliFn({
          email: matchedRaw.email,
          targetIndex: matchedIdx + 1,
          maskedEmail: targetMasked,
          profileName: safeProfileName,
          workspacePath,
          stateDir: options.stateDir || null,
          restart: args.restart === true,
          detached: true,
          windowsHide: true,
          args: ['remote-control']
        }, options)
      : await launchIsolatedRemoteControlProcess(matchedRaw.email, {
          ...options,
          workspacePath
        });

    const succeeded = Boolean(launchRes && launchRes.ok !== false);
    if (!succeeded) {
      return deepStripSensitiveFields({
        ok: false,
        code: safeScrubText(launchRes?.code || 'LAUNCH_FAILED'),
        mode: 'isolated_remote_control',
        targetIndex: matchedIdx + 1,
        targetMaskedEmail: targetMasked,
        profileName: safeProfileName,
        error: safeScrubText(launchRes?.error || 'Failed to launch isolated Remote Control instance.')
      });
    }

    const launchedPid = Number.isInteger(launchRes?.pid) && launchRes.pid > 0 ? launchRes.pid : null;
    if (instancesFilePath && launchedPid !== null) {
      const latestTable = readRemoteControlInstancesTable(instancesFilePath);
      latestTable.instances[accountKey] = {
        accountKey,
        profileName: safeProfileName,
        maskedEmail: targetMasked,
        targetIndex: matchedIdx + 1,
        pid: launchedPid,
        startedAt: new Date().toISOString()
      };
      writeRemoteControlInstancesTable(instancesFilePath, latestTable, options);
    }

    let webhookResult = null;
    if (webhookConfig && webhookConfig.enabled && typeof webhookSender === 'function') {
      try {
        const reasonText = `已为备用账号 ${targetMasked} 拉起 Remote Control 实例，请在手机浏览器 antigravity.google.com 切换至该 Google 账号即可直连`;
        webhookResult = await webhookSender(webhookConfig, {
          event: 'switch_succeeded',
          eventType: 'remote_control_launched',
          fromAccount: fromMasked || '',
          toAccount: targetMasked,
          fromEmail: fromMasked || '',
          toEmail: targetMasked,
          reason: reasonText,
          pendingRestart: false,
          mode: 'isolated_remote_control'
        });
      } catch (whErr) {
        webhookResult = { ok: false, error: safeScrubText(whErr?.message || String(whErr)) };
      }
    }

    if (typeof options.onSwitchEvent === 'function') {
      try {
        options.onSwitchEvent({
          status: 'remote_control_launched',
          fromEmail: fromMasked || null,
          targetEmail: targetMasked || null,
          at: new Date().toISOString(),
          webhookNotified: Boolean(webhookResult?.ok),
          reason: `Isolated Remote Control launched (${safeProfileName})`
        });
      } catch { }
    }

    return deepStripSensitiveFields({
      ok: true,
      launched: true,
      alreadyRunning: false,
      ...(restartedPreviousPid !== null ? { restartedFromPid: restartedPreviousPid } : {}),
      mode: 'isolated_remote_control',
      desktopRestartRequired: false,
      targetIndex: matchedIdx + 1,
      targetIsActive,
      fromMaskedEmail: fromMasked,
      targetMaskedEmail: targetMasked,
      planTier,
      profileName: safeProfileName,
      pid: launchedPid,
      webhookNotified: Boolean(webhookResult?.ok),
      reconnectGuidance: buildRemoteReconnectGuidance(targetMasked, {
        mode: 'isolated_remote_control',
        pendingRestart: false,
        runtimeEnv
      }),
      mobileSteps
    });
  } catch (err) {
    return deepStripSensitiveFields({
      ok: false,
      code: 'LAUNCH_EXCEPTION',
      mode: 'isolated_remote_control',
      targetIndex: matchedIdx + 1,
      targetMaskedEmail: targetMasked,
      profileName: safeProfileName,
      error: safeScrubText(err?.message || String(err))
    });
  } finally {
    if (launchLock) launchLock.inFlight = false;
  }
}

async function executeStopAccountRemoteControl(args = {}, options = {}) {
  const allowRemoteSwitch = Boolean(options.allowRemoteSwitch);
  if (!allowRemoteSwitch) {
    return {
      ok: false,
      code: 'REMOTE_SWITCH_DISABLED',
      error: 'Stopping isolated Remote Control instances is disabled by default. Enable allowRemoteSwitch in host configuration.'
    };
  }
  if (args.confirm !== true) {
    return {
      ok: false,
      code: 'CONFIRMATION_REQUIRED',
      error: 'Explicit confirm: true is required before stopping an isolated Remote Control instance.'
    };
  }

  const resolved = await resolveControlledTargetAccount(args, {
    ...options,
    rejectActive: false,
    allowUnavailableTarget: true
  });
  if (!resolved.ok) return resolved;

  const {
    matchedRaw,
    matchedIdx,
    targetMasked
  } = resolved;
  const safeProfileName = buildSafeIsolatedProfileName(matchedRaw.email || targetMasked, matchedIdx + 1);
  const accountKey = buildAccountInstanceKey(matchedRaw.email || targetMasked, matchedIdx + 1);
  const instancesFilePath = resolveRemoteControlInstancesPath(options);

  if (!instancesFilePath) {
    return deepStripSensitiveFields({
      ok: false,
      code: 'INSTANCE_NOT_RUNNING',
      stopped: false,
      mode: 'isolated_remote_control',
      targetIndex: matchedIdx + 1,
      targetMaskedEmail: targetMasked,
      profileName: safeProfileName,
      error: 'No isolated Remote Control instance state store is available for this environment.'
    });
  }

  const table = readRemoteControlInstancesTable(instancesFilePath);
  const entry = table.instances[accountKey];
  if (!entry) {
    return deepStripSensitiveFields({
      ok: false,
      code: 'INSTANCE_NOT_RUNNING',
      stopped: false,
      mode: 'isolated_remote_control',
      targetIndex: matchedIdx + 1,
      targetMaskedEmail: targetMasked,
      profileName: safeProfileName,
      error: 'No running isolated Remote Control instance found for this account.'
    });
  }

  const alive = checkPidAlive(entry.pid, options);
  if (!alive) {
    delete table.instances[accountKey];
    writeRemoteControlInstancesTable(instancesFilePath, table, options);
    return deepStripSensitiveFields({
      ok: true,
      stopped: false,
      alreadyExited: true,
      clearedRecord: true,
      mode: 'isolated_remote_control',
      targetIndex: matchedIdx + 1,
      targetMaskedEmail: targetMasked,
      profileName: entry.profileName || safeProfileName,
      pid: entry.pid
    });
  }

  const platform = options.platform || process.platform;
  const hasInjectedKill = typeof options.killFn === 'function';
  const hasInjectedWinTaskkill = platform === 'win32' && typeof options._execFile === 'function';
  const inTestMode = isMcpTestRuntime(options);
  if (inTestMode && !hasInjectedKill && !hasInjectedWinTaskkill) {
    return deepStripSensitiveFields({
      ok: false,
      code: 'BLOCKED_IN_TEST_MODE',
      blockedInTestMode: true,
      stopped: false,
      mode: 'isolated_remote_control',
      targetIndex: matchedIdx + 1,
      targetMaskedEmail: targetMasked,
      profileName: entry.profileName || safeProfileName,
      pid: entry.pid,
      error: 'Blocked terminating external Remote Control process in test mode without injected killFn.'
    });
  }

  try {
    if (hasInjectedKill) {
      const killRes = await options.killFn(entry.pid, 'SIGTERM', {
        targetIndex: matchedIdx + 1,
        maskedEmail: targetMasked,
        profileName: entry.profileName || safeProfileName
      });
      if (killRes && killRes.ok === false) {
        return deepStripSensitiveFields({
          ok: false,
          code: safeScrubText(killRes.code || 'STOP_FAILED'),
          stopped: false,
          mode: 'isolated_remote_control',
          targetIndex: matchedIdx + 1,
          targetMaskedEmail: targetMasked,
          profileName: entry.profileName || safeProfileName,
          pid: entry.pid,
          error: safeScrubText(killRes.error || 'Failed to terminate isolated Remote Control instance.')
        });
      }
    } else {
      const killRes = await terminateRemoteControlProcessTree(entry.pid, options);
      if (!killRes.ok) {
        return deepStripSensitiveFields({
          ok: false,
          code: safeScrubText(killRes.code || 'STOP_FAILED'),
          stopped: false,
          mode: 'isolated_remote_control',
          targetIndex: matchedIdx + 1,
          targetMaskedEmail: targetMasked,
          profileName: entry.profileName || safeProfileName,
          pid: entry.pid,
          error: safeScrubText(killRes.error || 'Failed to terminate isolated Remote Control instance.')
        });
      }
    }
  } catch (err) {
    return deepStripSensitiveFields({
      ok: false,
      code: 'STOP_EXCEPTION',
      stopped: false,
      mode: 'isolated_remote_control',
      targetIndex: matchedIdx + 1,
      targetMaskedEmail: targetMasked,
      profileName: entry.profileName || safeProfileName,
      pid: entry.pid,
      error: safeScrubText(err?.message || String(err))
    });
  }

  delete table.instances[accountKey];
  writeRemoteControlInstancesTable(instancesFilePath, table, options);

  if (typeof options.onSwitchEvent === 'function') {
    try {
      options.onSwitchEvent({
        status: 'remote_control_stopped',
        fromEmail: null,
        targetEmail: targetMasked || null,
        at: new Date().toISOString(),
        webhookNotified: false,
        reason: `Isolated Remote Control stopped (${entry.profileName || safeProfileName})`
      });
    } catch { }
  }

  return deepStripSensitiveFields({
    ok: true,
    stopped: true,
    clearedRecord: true,
    mode: 'isolated_remote_control',
    targetIndex: matchedIdx + 1,
    targetMaskedEmail: targetMasked,
    profileName: entry.profileName || safeProfileName,
    pid: entry.pid
  });
}

function renderQuotaBarCell(pct, resetAt, label) {
  if (pct == null || typeof pct === 'boolean' || (typeof pct === 'string' && !pct.trim()) || !Number.isFinite(Number(pct))) {
    return `<div class="qbar"><div class="qbar-top"><span>${escapeHtml(label)}</span><span class="muted">--</span></div><div class="qtrack" role="progressbar" aria-label="${escapeHtml(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuetext="unknown"><i style="width:0%"></i></div></div>`;
  }
  const n = Math.max(0, Math.min(100, Math.round(Number(pct))));
  const tone = n <= 15 ? 'danger' : (n <= 35 ? 'warn' : 'ok');
  const resetNote = resetAt ? ` · ${escapeHtml(String(resetAt).slice(11, 16))}` : '';
  return `<div class="qbar"><div class="qbar-top"><span>${escapeHtml(label)}</span><span class="pct ${tone}">${n}%${resetNote}</span></div><div class="qtrack" role="progressbar" aria-label="${escapeHtml(label)}" aria-valuenow="${n}" aria-valuemin="0" aria-valuemax="100"><i class="${tone}" style="width:${n}%"></i></div></div>`;
}

function renderRemoteAccountsMcpAppHtml(snapshot, options = {}) {
  const snap = snapshot && typeof snapshot === 'object' ? snapshot : { accounts: [] };
  const accounts = Array.isArray(snap.accounts) ? snap.accounts : [];
  const active = snap.activeAccount;
  const fallback = snap.recommendedFallback;
  const lowestPool = snap.lowestActivePool;
  const soonestReset = snap.soonestResetAt || null;
  const advisory = snap.switchAdvisory || null;
  const runtimeEnv = snap.runtimeEnv || options.runtimeEnv || null;
  const wslBridge = snap.wslBridge || options.wslBridge || null;
  const runtimeLabel = runtimeEnv
    ? (runtimeEnv.isWsl
        ? `WSL${runtimeEnv.wslVersion || 2}${runtimeEnv.distroName ? ` · ${runtimeEnv.distroName}` : ''}`
        : (runtimeEnv.hostKind === 'macos' ? 'macOS' : (runtimeEnv.hostKind === 'windows' ? 'Windows' : String(runtimeEnv.hostKind || 'Linux'))))
    : '';
  const runtimeBadge = runtimeLabel ? ` <span class="pill" aria-label="Host runtime">${escapeHtml(runtimeLabel)}</span>` : '';
  const wslBridgeLine = (wslBridge && wslBridge.isWsl)
    ? `<div class="muted" style="margin-top:6px;">WSL2 host bridge: <span class="pill ${wslBridge.ready ? 'ok' : 'warn'}">${wslBridge.ready ? 'Ready' : (wslBridge.stateDirBridged ? 'Plugin pending' : 'stateDir unbridged')}</span> (mount ${escapeHtml(String(wslBridge.mountPrefix || '/mnt'))})</div>`
    : '';
  const advisoryBadge = advisory && (advisory.level === 'critical' || advisory.level === 'warning' || advisory.level === 'pending_restart')
    ? `<div style="margin-top:6px;"><span class="pill ${advisory.level === 'critical' ? 'danger' : 'warn'}">${escapeHtml(advisory.level.toUpperCase())}</span> <span class="muted">${escapeHtml(advisory.reason || '')}</span></div>`
    : '';
  const rowsHtml = accounts.length
    ? accounts.map((a) => {
        const badge = a.isActive
          ? '<span class="pill ok">Active</span>'
          : (a.pendingRestartTarget
              ? '<span class="pill warn">Pending Restart</span>'
              : (a.suspended
                  ? '<span class="pill danger">Suspended</span>'
                  : (a.authInvalid ? '<span class="pill warn">Re-auth</span>' : '<span class="pill">Backup</span>')));
        const gemCell = renderQuotaBarCell(a.quotas?.gemini5hPct, a.quotas?.gemini5hResetAt, '5H')
          + renderQuotaBarCell(a.quotas?.gemini7dPct, a.quotas?.gemini7dResetAt, '7D')
          + (a.quotas?.helium5hPct != null ? renderQuotaBarCell(a.quotas.helium5hPct, a.quotas.helium5hResetAt, 'Helium 5H') : '')
          + (a.quotas?.helium7dPct != null ? renderQuotaBarCell(a.quotas.helium7dPct, a.quotas.helium7dResetAt, 'Helium 7D') : '')
          + (a.quotas?.carbon5hPct != null ? renderQuotaBarCell(a.quotas.carbon5hPct, a.quotas.carbon5hResetAt, 'Carb 5H') : '')
          + (a.quotas?.carbon7dPct != null ? renderQuotaBarCell(a.quotas.carbon7dPct, a.quotas.carbon7dResetAt, 'Carb 7D') : '')
          + (a.quotas?.argon5hPct != null ? renderQuotaBarCell(a.quotas.argon5hPct, a.quotas.argon5hResetAt, 'Arg 5H') : '');
        const cldCell = renderQuotaBarCell(a.quotas?.claude5hPct, a.quotas?.claude5hResetAt, '5H')
          + renderQuotaBarCell(a.quotas?.claude7dPct, a.quotas?.claude7dResetAt, '7D');
        return `<tr><td>#${a.index}</td><td>${escapeHtml(a.maskedEmail)}</td><td>${escapeHtml(a.planTier)}</td><td>${badge}</td><td>${gemCell}</td><td>${cldCell}</td></tr>`;
      }).join('')
    : '<tr><td colspan="6" class="muted">No registered local accounts.</td></tr>';

  const guidance = active
    ? buildRemoteReconnectGuidance(active.maskedEmail, { pendingRestart: Boolean(snap.pendingRestartTarget), runtimeEnv })
    : 'Connect your desktop Antigravity client to inspect quota.';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>Antigravity Context Viewer · Remote Accounts</title>
<style>
  :root { color-scheme: dark light; font-family: system-ui, -apple-system, sans-serif; }
  body { margin: 0; padding: 14px; background: #141518; color: #ececef; font-size: 13px; }
  .card { border: 1px solid rgba(255,255,255,0.12); border-radius: 10px; padding: 12px 14px; background: rgba(255,255,255,0.03); margin-bottom: 12px; }
  h1 { margin: 0 0 6px; font-size: 15px; }
  .muted { color: #a1a1aa; font-size: 12px; }
  .steps { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 8px; margin-top: 10px; }
  .step { border: 1px solid rgba(255,255,255,0.08); border-radius: 8px; padding: 7px 9px; font-size: 11.5px; background: rgba(255,255,255,0.02); }
  .modes { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 8px; margin-top: 10px; }
  .mode { border: 1px solid rgba(255,255,255,0.1); border-radius: 8px; padding: 8px 10px; font-size: 11.5px; background: rgba(255,255,255,0.025); }
  .mode strong { display: block; margin-bottom: 3px; font-size: 12px; }
  .mode code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; padding: 1px 4px; border-radius: 4px; background: rgba(148,163,184,0.16); }
  .table-wrap { width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; }
  table { width: 100%; min-width: 520px; border-collapse: collapse; margin-top: 8px; font-variant-numeric: tabular-nums; }
  th, td { text-align: left; padding: 7px 6px; border-bottom: 1px solid rgba(255,255,255,0.08); vertical-align: middle; }
  th { font-size: 11px; color: #a1a1aa; font-weight: 600; }
  .pill { display: inline-block; padding: 2px 7px; border-radius: 999px; font-size: 11px; background: rgba(148,163,184,0.18); }
  .pill.ok { background: rgba(16,185,129,0.2); color: #34d399; }
  .pill.warn { background: rgba(245,158,11,0.2); color: #fbbf24; }
  .pill.danger { background: rgba(239,68,68,0.2); color: #f87171; }
  .qbar { min-width: 96px; margin: 2px 0; }
  .qbar-top { display: flex; justify-content: space-between; font-size: 11px; gap: 6px; }
  .qtrack { height: 4px; border-radius: 999px; background: rgba(255,255,255,0.1); overflow: hidden; margin-top: 2px; }
  .qtrack > i { display: block; height: 100%; border-radius: 999px; background: #34d399; }
  .qtrack > i.warn { background: #fbbf24; }
  .qtrack > i.danger { background: #f87171; }
  .pct.ok { color: #34d399; }
  .pct.warn { color: #fbbf24; }
  .pct.danger { color: #f87171; }
  @media (prefers-color-scheme: light) {
    body { background: #f8fafc; color: #0f172a; }
    .card { border-color: rgba(15,23,42,0.12); background: #ffffff; }
    .muted, th { color: #475569; }
    .step { border-color: rgba(15,23,42,0.1); background: #f1f5f9; }
    .mode { border-color: rgba(15,23,42,0.12); background: #f8fafc; }
    th, td { border-bottom-color: rgba(15,23,42,0.08); }
    .qtrack { background: rgba(15,23,42,0.1); }
    .pct.ok, .pill.ok { color: #047857; }
    .pct.warn, .pill.warn { color: #b45309; }
    .pct.danger, .pill.danger { color: #b91c1c; }
  }
</style>
</head>
<body>
  <div class="card">
    <h1>Antigravity Context Viewer · Remote Account Pool${runtimeBadge}</h1>
    <div class="muted">${escapeHtml(guidance)}</div>
    ${wslBridgeLine}
    ${advisoryBadge}
    ${lowestPool ? `<div class="muted" style="margin-top:6px;">Lowest active pool: ${escapeHtml(lowestPool.pool)} · ${escapeHtml(String(lowestPool.remainingPct))}%${lowestPool.resetAt ? ` (resets ${escapeHtml(String(lowestPool.resetAt).slice(11, 16))})` : ''}</div>` : ''}
    ${typeof snap.healthyBackupCount === 'number' ? `<div class="muted" style="margin-top:4px;">Pool health: <span class="pill ${snap.healthyBackupCount > 0 ? 'ok' : 'warn'}">${snap.healthyBackupCount} healthy backup${snap.healthyBackupCount === 1 ? '' : 's'}</span> (${accounts.length} total)</div>` : ''}
    ${soonestReset ? `<div class="muted" style="margin-top:4px;">Soonest pool reset: #${soonestReset.index} ${escapeHtml(soonestReset.maskedEmail)} · ${escapeHtml(soonestReset.pool)} @ ${escapeHtml(String(soonestReset.resetAt))}</div>` : ''}
    ${fallback ? `<div class="muted" style="margin-top:6px;">Recommended fallback: #${fallback.index} ${escapeHtml(fallback.maskedEmail)} (${escapeHtml(fallback.planTier)})</div>` : ''}
    <div class="modes" aria-label="Remote Control switching modes">
      <div class="mode"><strong>Mode A · Switch Desktop Primary</strong><div class="muted">Use <code>request_account_switch</code> to switch desktop credentials (restart if staged) and reconnect mobile on the new account.</div></div>
      <div class="mode"><strong>Mode B · No-Restart Isolated Backup</strong><div class="muted">Use <code>launch_account_remote_control</code> to launch an isolated <code>--app_data_dir</code> backup instance without restarting desktop, then switch mobile browser to that Google account.</div></div>
    </div>
    <div class="steps">
      <div class="step">1. Check masked quota pool below</div>
      <div class="step">2. Switch desktop primary OR launch isolated backup Remote Control &amp; await Webhook</div>
      <div class="step">3. Switch mobile antigravity.google.com to target account</div>
    </div>
  </div>
  <div class="card">
    <div class="table-wrap" role="region" aria-label="Remote account quota table" tabindex="0">
      <table aria-label="Account pool quotas">
        <thead><tr><th>#</th><th>Account</th><th>Plan</th><th>Status</th><th>Gemini</th><th>Claude / GPT</th></tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>
  </div>
</body>
</html>`;
}

function getMcpToolDefinitions(options = {}) {
  const allowSwitch = Boolean(options.allowRemoteSwitch);
  const tools = [
    {
      name: 'get_accounts_quota',
      description: 'Read-only, masked summary of local Antigravity account pool quotas and recommended fallback for Remote Control.',
      annotations: {
        title: 'Get Accounts Quota (Read-Only)',
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      inputSchema: {
        type: 'object',
        properties: {
          refresh: { type: 'boolean', description: 'Optional read-only quota refresh trigger.' }
        },
        additionalProperties: false
      }
    },
    {
      name: 'get_remote_switch_status',
      description: 'Read-only status of the active desktop account, pending restart state, and mobile Remote Control reconnect instructions.',
      annotations: {
        title: 'Get Remote Switch Status (Read-Only)',
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false
      },
      inputSchema: {
        type: 'object',
        properties: {
          refresh: { type: 'boolean', description: 'Optional read-only quota refresh trigger.' }
        },
        additionalProperties: false
      }
    }
  ];
  if (allowSwitch) {
    tools.push({
      name: 'request_account_switch',
      description: 'Controlled desktop account switch with explicit confirmation and optional Webhook notification for mobile Remote Control.',
      annotations: {
        title: 'Request Desktop Account Switch',
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false
      },
      inputSchema: {
        type: 'object',
        properties: {
          targetIndex: { type: 'integer', minimum: 1, description: '1-based account index from get_accounts_quota.' },
          targetMaskedEmail: { type: 'string', description: 'Masked email returned by get_accounts_quota.' },
          confirm: { type: 'boolean', description: 'Must be true to authorize switching.' },
          dryRun: { type: 'boolean', description: 'Preview target and reconnect guidance without mutating state.' },
          autoRestart: { type: 'boolean', description: 'Request host restart when idle.' }
        },
        required: ['confirm'],
        additionalProperties: false
      }
    });
    tools.push({
      name: 'launch_account_remote_control',
      description: 'Launch a detached isolated Remote Control CLI instance (--app_data_dir) for a backup account without restarting the desktop client, with explicit confirmation and optional Webhook notification.',
      annotations: {
        title: 'Launch Isolated Account Remote Control',
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false
      },
      inputSchema: {
        type: 'object',
        properties: {
          targetIndex: { type: 'integer', minimum: 1, description: '1-based account index from get_accounts_quota.' },
          targetMaskedEmail: { type: 'string', description: 'Masked email returned by get_accounts_quota.' },
          confirm: { type: 'boolean', description: 'Must be true to authorize launching an isolated Remote Control instance.' },
          dryRun: { type: 'boolean', description: 'Preview masked account summary, isolated profile name, and mobile reconnect guidance without spawning a process.' },
          restart: { type: 'boolean', description: 'Stop an existing running isolated instance for this account and launch a fresh one.' },
          workspacePath: { type: 'string', description: 'Optional workspace directory for the isolated Remote Control instance.' }
        },
        required: ['confirm'],
        additionalProperties: false
      }
    });
    tools.push({
      name: 'stop_account_remote_control',
      description: 'Stop a running isolated Remote Control CLI instance for a target account and clear its PID lock record, with explicit confirmation.',
      annotations: {
        title: 'Stop Isolated Account Remote Control',
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false
      },
      inputSchema: {
        type: 'object',
        properties: {
          targetIndex: { type: 'integer', minimum: 1, description: '1-based account index from get_accounts_quota.' },
          targetMaskedEmail: { type: 'string', description: 'Masked email returned by get_accounts_quota.' },
          confirm: { type: 'boolean', description: 'Must be true to authorize stopping the isolated Remote Control instance.' }
        },
        required: ['confirm'],
        additionalProperties: false
      }
    });
  }
  return tools;
}

function getMcpPromptDefinitions() {
  return [
    {
      name: 'check_quota_and_switch_plan',
      description: 'Inspect masked multi-account quotas and draft a safe Remote Control switch & mobile reconnect plan.',
      arguments: [
        {
          name: 'refresh',
          description: 'Set to "true" to trigger a read-only quota refresh before summarizing.',
          required: false
        }
      ]
    },
    {
      name: 'wsl2_remote_bridge_guide',
      description: 'Generate a read-only WSL2 / macOS cross-host Remote Control diagnostic & setup checklist.',
      arguments: []
    }
  ];
}

async function getMcpPromptResult(promptName, args = {}, options = {}) {
  const name = String(promptName || '').trim();
  if (name === 'check_quota_and_switch_plan') {
    const refresh = String(args?.refresh || '').trim().toLowerCase() === 'true' || args?.refresh === true;
    const status = await getRemoteSwitchStatus({ ...options, refresh });
    const text = safeScrubMultilineText([
      'Review this sanitized desktop account pool snapshot and recommend whether to stay or switch:',
      '',
      `Host runtime: ${status.runtimeEnv?.hostKind || 'unknown'}${status.runtimeEnv?.distroName ? ` (${status.runtimeEnv.distroName})` : ''}`,
      `Switch advisory: ${status.switchAdvisory?.level || 'unknown'} — ${status.switchAdvisory?.reason || ''}`,
      `Reconnect guidance: ${status.reconnectGuidance || ''}`,
      '',
      status.summaryMarkdown || '',
      '',
      'Never ask for or display raw OAuth tokens or unmasked emails. If switching is needed, confirm targetIndex explicitly and choose between request_account_switch (switch desktop primary) or launch_account_remote_control (launch an isolated backup instance without restarting desktop).'
    ].join('\n'));
    return {
      description: 'Sanitized Remote Control account quota & switch planning prompt.',
      messages: [
        {
          role: 'user',
          content: { type: 'text', text }
        }
      ]
    };
  }
  if (name === 'wsl2_remote_bridge_guide') {
    const rt = detectRemoteHostRuntime(options);
    const lines = [
      `Current runtime: hostKind=${rt.hostKind}, platform=${rt.platform}, isWsl=${rt.isWsl}${rt.distroName ? `, distro=${rt.distroName}` : ''}.`,
      'Provide concise, actionable steps for keeping Antigravity Context Viewer synchronized across Windows desktop host and WSL2 / macOS:',
      '1. Verify AG_METER_STATE_DIR points to the shared host state directory when running inside WSL2.',
      '2. Verify mobile Remote Control (antigravity.google.com) is signed into the exact same account as the desktop host.',
      '3. Confirm Webhook notifications are enabled for automatic switch alerts.'
    ];
    return {
      description: 'Cross-host WSL2 / macOS Remote Control bridge checklist.',
      messages: [
        {
          role: 'user',
          content: { type: 'text', text: safeScrubMultilineText(lines.join('\n')) }
        }
      ]
    };
  }
  return null;
}

async function handleMcpJsonRpcMessage(message, options = {}, _internal = {}) {
  let id;
  let isNotification = false;
  try {
    if (Array.isArray(message)) {
      if (_internal && _internal.inBatch === true) {
        return {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32600, message: 'Invalid JSON-RPC 2.0 nested batch' }
        };
      }
      if (message.length === 0 || message.length > 32) {
        return {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32600, message: message.length === 0 ? 'Invalid JSON-RPC 2.0 empty batch' : 'JSON-RPC batch size exceeds limit (32)' }
        };
      }
      const responses = [];
      for (const item of message) {
        const r = await handleMcpJsonRpcMessage(item, options, { inBatch: true });
        if (r !== null && r !== undefined) responses.push(r);
      }
      return responses.length > 0 ? responses : null;
    }
    if (!message || typeof message !== 'object' || message.jsonrpc !== '2.0') {
      const safeErrId = (message && typeof message === 'object' && isValidJsonRpcId(message.id) && message.id !== undefined)
        ? message.id
        : null;
      return {
        jsonrpc: '2.0',
        id: safeErrId,
        error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request' }
      };
    }

    const rawId = message.id;
    if (!isValidJsonRpcId(rawId)) {
      return {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request: id must be a string, finite number, or null' }
      };
    }
    id = rawId;
    isNotification = id === undefined;

    const rawMethod = message.method;
    if (typeof rawMethod !== 'string') {
      return {
        jsonrpc: '2.0',
        id: isNotification ? null : id,
        error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request: method must be a non-empty string' }
      };
    }
    const method = rawMethod.trim();
    if (!method || method.length > MAX_MCP_METHOD_LENGTH || /[\x00-\x1f\x7f]/.test(method)) {
      return {
        jsonrpc: '2.0',
        id: isNotification ? null : id,
        error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request: malformed method name' }
      };
    }

    const params = message.params;
    if (params !== undefined) {
      if (typeof params !== 'object' || params === null || Array.isArray(params)) {
        return isNotification ? null : {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: 'Invalid params: params must be a JSON object' }
        };
      }
      const bounds = validateMcpPayloadBounds(params, {
        maxDepth: options?.maxParamDepth,
        maxNodes: options?.maxParamNodes,
        maxBytes: options?.maxParamsBytes
      });
      if (!bounds.ok) {
        return isNotification ? null : {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: `Invalid params: payload exceeds safety limits (${bounds.reason})` }
        };
      }
    }

    if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
      return null;
    }
    if (method === 'ping') {
      return isNotification ? null : { jsonrpc: '2.0', id, result: {} };
    }
    if (method === 'logging/setLevel') {
      const validLevels = new Set(['debug', 'info', 'notice', 'warning', 'error', 'critical', 'alert', 'emergency']);
      const lvl = typeof params?.level === 'string' ? params.level.trim().toLowerCase() : '';
      if (!validLevels.has(lvl)) {
        return isNotification ? null : {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: 'Invalid params: level must be a valid RFC 5424 syslog severity' }
        };
      }
      return isNotification ? null : { jsonrpc: '2.0', id, result: {} };
    }
    if (method === 'initialize') {
      if (isNotification) return null;
      const requestedVer = typeof params?.protocolVersion === 'string' ? params.protocolVersion.trim() : '';
      const negotiatedVer = SUPPORTED_MCP_PROTOCOL_VERSIONS.has(requestedVer) ? requestedVer : MCP_PROTOCOL_VERSION;
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: negotiatedVer,
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
            prompts: { listChanged: false }
          },
          serverInfo: {
            name: MCP_SERVER_NAME,
            version: options.serverVersion || MCP_SERVER_VERSION
          }
        }
      };
    }
    if (method === 'tools/list') {
      if (isNotification) return null;
      return {
        jsonrpc: '2.0',
        id,
        result: { tools: getMcpToolDefinitions(options) }
      };
    }
    if (method === 'resources/list') {
      if (isNotification) return null;
      return {
        jsonrpc: '2.0',
        id,
        result: {
          resources: [
            {
              uri: MCP_ACCOUNTS_UI_URI,
              name: 'Remote Control Account Quota Panel',
              description: 'Sanitized, read-only multi-account quota overview and Remote Control reconnect instructions.',
              mimeType: 'text/html'
            }
          ]
        }
      };
    }
    if (method === 'resources/templates/list') {
      if (isNotification) return null;
      return {
        jsonrpc: '2.0',
        id,
        result: { resourceTemplates: [] }
      };
    }
    if (method === 'resources/read') {
      if (isNotification) return null;
      if (!params || typeof params.uri !== 'string' || !params.uri.trim() || params.uri.length > 512) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: 'Invalid params: uri must be a valid non-empty string' }
        };
      }
      const uri = params.uri.trim();
      if (uri !== MCP_ACCOUNTS_UI_URI) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32002, message: `Unknown resource URI: ${safeScrubText(uri).slice(0, 120)}` }
        };
      }
      const snap = await probeAccountsQuotaReadOnly(options);
      const runtimeEnv = detectRemoteHostRuntime(options);
      let wslBridge = null;
      if (runtimeEnv.isWsl && options.includeWslDiagnostics !== false && wslBridgeUtils && typeof wslBridgeUtils.probeWindowsHostPathsFromWsl === 'function' && typeof wslBridgeUtils.buildWslSyncDiagnosticSummary === 'function') {
        try {
          const probe = wslBridgeUtils.probeWindowsHostPathsFromWsl(options);
          wslBridge = wslBridgeUtils.buildWslSyncDiagnosticSummary(probe, options);
        } catch {
          wslBridge = null;
        }
      }
      const html = renderRemoteAccountsMcpAppHtml(snap, { runtimeEnv, wslBridge });
      return {
        jsonrpc: '2.0',
        id,
        result: {
          contents: [
            {
              uri: MCP_ACCOUNTS_UI_URI,
              mimeType: 'text/html',
              text: html
            }
          ]
        }
      };
    }
    if (method === 'prompts/list') {
      if (isNotification) return null;
      return {
        jsonrpc: '2.0',
        id,
        result: { prompts: getMcpPromptDefinitions() }
      };
    }
    if (method === 'prompts/get') {
      if (isNotification) return null;
      if (!params || typeof params.name !== 'string' || !params.name.trim() || params.name.length > MAX_MCP_METHOD_LENGTH) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: 'Invalid params: prompt name must be a non-empty string' }
        };
      }
      if (params.arguments !== undefined && (typeof params.arguments !== 'object' || params.arguments === null || Array.isArray(params.arguments))) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: 'Invalid params: arguments must be a JSON object' }
        };
      }
      const promptRes = await getMcpPromptResult(params.name, params.arguments || {}, options);
      if (!promptRes) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: `Unknown prompt: ${safeScrubText(params.name.trim()).slice(0, 120)}` }
        };
      }
      return {
        jsonrpc: '2.0',
        id,
        result: promptRes
      };
    }
    if (method === 'tools/call') {
      if (isNotification) return null;
      if (!params || typeof params.name !== 'string' || !params.name.trim() || params.name.length > MAX_MCP_METHOD_LENGTH) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: 'Invalid params: tool name must be a non-empty string' }
        };
      }
      if (params.arguments !== undefined && (typeof params.arguments !== 'object' || params.arguments === null || Array.isArray(params.arguments))) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: 'Invalid params: arguments must be a JSON object' }
        };
      }
      const toolName = params.name.trim();
      const args = params.arguments || {};
      let payload = null;
      if (toolName === 'get_accounts_quota') {
        payload = await probeAccountsQuotaReadOnly({ ...options, refresh: parseStrictBool(args.refresh) });
      } else if (toolName === 'get_remote_switch_status') {
        payload = await getRemoteSwitchStatus({ ...options, refresh: parseStrictBool(args.refresh) });
      } else if (toolName === 'request_account_switch') {
        payload = await executeRemoteAccountSwitch(args, options);
      } else if (toolName === 'launch_account_remote_control') {
        payload = await executeLaunchAccountRemoteControl(args, options);
      } else if (toolName === 'stop_account_remote_control') {
        payload = await executeStopAccountRemoteControl(args, options);
      } else {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Unknown tool: ${safeScrubText(toolName).slice(0, 120)}` }
        };
      }
      return {
        jsonrpc: '2.0',
        id,
        result: {
          isError: payload?.ok === false,
          content: [
            {
              type: 'text',
              text: JSON.stringify(payload, null, 2)
            }
          ],
          structuredContent: payload
        }
      };
    }

    return isNotification
      ? null
      : {
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Method not found: ${safeScrubText(method).slice(0, 120)}` }
        };
  } catch (err) {
    if (isNotification) return null;
    return {
      jsonrpc: '2.0',
      id: (isValidJsonRpcId(id) && id !== undefined) ? id : null,
      error: {
        code: -32603,
        message: safeScrubText(err?.message || String(err || 'Internal error')) || 'Internal error'
      }
    };
  }
}

function createMcpStdioTransport(options = {}) {
  const input = options.input || process.stdin;
  const output = options.output || process.stdout;
  const framing = options.framing || 'auto';
  const maxFrameBytes = Math.max(256, Number(options.maxFrameBytes) || (4 * 1024 * 1024));
  const maxHeaderBytes = Math.min(MAX_MCP_HEADER_BYTES, maxFrameBytes + 1024);
  const maxBufferBytes = maxFrameBytes + 4096;
  const transportSwitchLock = options.switchLock || { inFlight: false };
  let sessionLastSwitchEvent = options.lastSwitchEvent || null;
  const getRpcOptions = () => ({
    ...options,
    switchLock: transportSwitchLock,
    lastSwitchEvent: options.lastSwitchEvent || sessionLastSwitchEvent,
    onSwitchEvent: (ev) => {
      if (ev && typeof ev === 'object') sessionLastSwitchEvent = ev;
      if (typeof options.onSwitchEvent === 'function') {
        try { options.onSwitchEvent(ev); } catch { }
      }
    }
  });
  let buffer = Buffer.alloc(0);
  let detectedFraming = framing === 'auto' ? 'ndjson' : framing;
  let closed = false;
  let queue = Promise.resolve();
  let discardBodyBytes = 0;
  let droppingOversizedLine = false;

  const writeResponse = (resp, mode) => {
    if (closed || !resp) return;
    let json;
    try {
      json = JSON.stringify(resp);
    } catch {
      json = JSON.stringify({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32603, message: 'Internal error: failed to serialize response' }
      });
    }
    try {
      if (mode === 'content-length') {
        const byteLen = Buffer.byteLength(json, 'utf8');
        output.write(`Content-Length: ${byteLen}\r\n\r\n${json}`);
      } else {
        output.write(`${json}\n`);
      }
    } catch {
      closed = true;
      buffer = Buffer.alloc(0);
    }
  };

  const dispatchRawJson = (rawText, frameMode) => {
    queue = queue.then(async () => {
      if (closed) return;
      let msg;
      try {
        msg = JSON.parse(rawText);
      } catch {
        writeResponse({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: 'Parse error: invalid JSON payload' }
        }, frameMode);
        return;
      }
      try {
        const resp = await handleMcpJsonRpcMessage(msg, getRpcOptions());
        if (resp) writeResponse(resp, frameMode);
      } catch (err) {
        if (msg && typeof msg === 'object' && isValidJsonRpcId(msg.id) && msg.id !== undefined && msg.id !== null) {
          writeResponse({
            jsonrpc: '2.0',
            id: msg.id,
            error: {
              code: -32603,
              message: `Internal error: ${safeScrubText(String(err?.message || err || 'unexpected failure')).slice(0, 120)}`
            }
          }, frameMode);
        }
      }
    }).catch(() => { });
  };

  const findHeaderSeparator = (buf) => {
    const crlf = buf.indexOf('\r\n\r\n');
    const lf = buf.indexOf('\n\n');
    if (crlf !== -1 && (lf === -1 || crlf < lf)) return { idx: crlf, len: 4 };
    if (lf !== -1) return { idx: lf, len: 2 };
    return { idx: -1, len: 0 };
  };

  const isHeaderFrameBuffer = (buf) => {
    if (!buf || buf.length === 0) return false;
    let offset = 0;
    if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
      offset = 3;
    }
    while (offset < buf.length && (buf[offset] === 0x0d || buf[offset] === 0x0a)) {
      offset += 1;
    }
    if (offset >= buf.length) return false;
    const firstNl = buf.indexOf(0x0a, offset);
    const probeEnd = firstNl === -1
      ? Math.min(buf.length, offset + maxHeaderBytes)
      : Math.min(firstNl, offset + maxHeaderBytes);
    const firstLine = buf.subarray(offset, probeEnd).toString('ascii').replace(/\r$/, '');
    return STANDARD_HEADER_LINE_RE.test(firstLine);
  };

  const drainBuffer = () => {
    while (!closed && buffer.length > 0) {
      if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
        buffer = buffer.subarray(3);
      }
      let lead = 0;
      while (lead < buffer.length && (buffer[lead] === 0x0d || buffer[lead] === 0x0a)) lead += 1;
      if (lead > 0) buffer = buffer.subarray(lead);
      if (buffer.length === 0) break;

      if (isHeaderFrameBuffer(buffer)) {
        const sep = findHeaderSeparator(buffer);
        if (sep.idx === -1) {
          if (buffer.length > maxHeaderBytes) {
            buffer = Buffer.alloc(0);
            writeResponse({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Header exceeds maximum allowed size' } }, 'content-length');
          }
          break;
        }
        if (sep.idx > maxHeaderBytes) {
          buffer = Buffer.alloc(0);
          writeResponse({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Header exceeds maximum allowed size' } }, 'content-length');
          break;
        }
        const headerText = buffer.subarray(0, sep.idx).toString('ascii');
        const headerLines = headerText.split(/\r?\n/);
        let parsedLen = null;
        let headerInvalid = false;
        for (const hLine of headerLines) {
          if (!STANDARD_HEADER_LINE_RE.test(hLine)) {
            headerInvalid = true;
            break;
          }
          if (!/^Content-Length\s*:/i.test(hLine)) continue;
          const strictMatch = hLine.match(/^Content-Length\s*:\s*(\d+)\s*$/i);
          if (!strictMatch) {
            headerInvalid = true;
            break;
          }
          const val = Number(strictMatch[1]);
          if (!Number.isSafeInteger(val) || val < 0) {
            headerInvalid = true;
            break;
          }
          if (parsedLen !== null && parsedLen !== val) {
            headerInvalid = true;
            break;
          }
          parsedLen = val;
        }
        const bodyLen = (!headerInvalid && parsedLen !== null) ? parsedLen : -1;
        if (!Number.isSafeInteger(bodyLen) || bodyLen < 0) {
          buffer = Buffer.alloc(0);
          writeResponse({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Content-Length header' } }, 'content-length');
          break;
        }
        if (bodyLen > maxFrameBytes) {
          const bodyStart = sep.idx + sep.len;
          const availableBody = Math.max(0, buffer.length - bodyStart);
          if (availableBody >= bodyLen) {
            buffer = buffer.subarray(bodyStart + bodyLen);
          } else {
            discardBodyBytes = bodyLen - availableBody;
            buffer = Buffer.alloc(0);
          }
          detectedFraming = 'content-length';
          writeResponse({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Payload exceeds maximum frame size' } }, framing === 'auto' ? 'content-length' : framing);
          continue;
        }
        const totalLen = sep.idx + sep.len + bodyLen;
        if (buffer.length < totalLen) break;
        const bodyText = buffer.subarray(sep.idx + sep.len, totalLen).toString('utf8');
        buffer = buffer.subarray(totalLen);
        detectedFraming = 'content-length';
        dispatchRawJson(bodyText, framing === 'auto' ? 'content-length' : framing);
        continue;
      }

      const nlIdx = buffer.indexOf(0x0a);
      if (nlIdx === -1) {
        if (buffer.length > maxFrameBytes) {
          buffer = Buffer.alloc(0);
          droppingOversizedLine = true;
          writeResponse({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Payload exceeds maximum frame size' } }, framing === 'auto' ? 'ndjson' : framing);
        }
        break;
      }
      if (nlIdx > maxFrameBytes) {
        buffer = buffer.subarray(nlIdx + 1);
        writeResponse({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Payload exceeds maximum frame size' } }, framing === 'auto' ? 'ndjson' : framing);
        continue;
      }
      const lineText = buffer.subarray(0, nlIdx).toString('utf8').trim();
      buffer = buffer.subarray(nlIdx + 1);
      if (!lineText) continue;
      detectedFraming = 'ndjson';
      dispatchRawJson(lineText, framing === 'auto' ? 'ndjson' : framing);
    }
  };

  const onData = (chunk) => {
    if (closed || chunk === undefined || chunk === null) return;
    try {
      let bufChunk = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
      if (discardBodyBytes > 0) {
        if (bufChunk.length <= discardBodyBytes) {
          discardBodyBytes -= bufChunk.length;
          return;
        }
        bufChunk = bufChunk.subarray(discardBodyBytes);
        discardBodyBytes = 0;
      }
      if (droppingOversizedLine) {
        const nl = bufChunk.indexOf(0x0a);
        if (nl === -1) return;
        droppingOversizedLine = false;
        bufChunk = bufChunk.subarray(nl + 1);
        if (bufChunk.length === 0) return;
      }
      if (buffer.length + bufChunk.length > maxBufferBytes && buffer.indexOf(0x0a) === -1 && findHeaderSeparator(buffer).idx === -1) {
        const probeBuf = buffer.length > 0
          ? (buffer.length >= maxHeaderBytes ? buffer : Buffer.concat([buffer, bufChunk.subarray(0, Math.max(0, maxHeaderBytes - buffer.length))]))
          : bufChunk;
        if (!isHeaderFrameBuffer(probeBuf)) {
          const nlInChunk = bufChunk.indexOf(0x0a);
          if (nlInChunk === -1) {
            buffer = Buffer.alloc(0);
            droppingOversizedLine = true;
            writeResponse({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Payload exceeds maximum frame size' } }, framing === 'auto' ? 'ndjson' : framing);
            return;
          }
          buffer = bufChunk.subarray(nlInChunk + 1);
          writeResponse({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Payload exceeds maximum frame size' } }, framing === 'auto' ? 'ndjson' : framing);
          drainBuffer();
          return;
        }
      }
      buffer = buffer.length ? Buffer.concat([buffer, bufChunk]) : bufChunk;
      drainBuffer();
    } catch {
      buffer = Buffer.alloc(0);
      discardBodyBytes = 0;
      droppingOversizedLine = false;
      writeResponse({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error: unreadable input chunk' } }, detectedFraming);
    }
  };

  const onEnd = () => {
    discardBodyBytes = 0;
    droppingOversizedLine = false;
    if (buffer.length > 0 && !closed) {
      if (buffer.length > maxFrameBytes) {
        buffer = Buffer.alloc(0);
        writeResponse({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Payload exceeds maximum frame size' } }, detectedFraming);
        return;
      }
      const rem = buffer.toString('utf8').replace(/^\uFEFF/, '').trim();
      buffer = Buffer.alloc(0);
      if (rem && !STANDARD_HEADER_LINE_RE.test(rem)) {
        dispatchRawJson(rem, detectedFraming);
      }
    }
  };

  const onStreamError = () => {
    closed = true;
    buffer = Buffer.alloc(0);
    discardBodyBytes = 0;
    droppingOversizedLine = false;
  };

  input.on('data', onData);
  input.on('end', onEnd);
  input.on?.('error', onStreamError);
  output.on?.('error', onStreamError);

  return {
    flush: () => queue,
    destroy() {
      closed = true;
      discardBodyBytes = 0;
      droppingOversizedLine = false;
      try { input.off?.('data', onData); } catch { }
      try { input.off?.('end', onEnd); } catch { }
      try { input.off?.('error', onStreamError); } catch { }
      try { output.off?.('error', onStreamError); } catch { }
      buffer = Buffer.alloc(0);
    }
  };
}

module.exports = {
  MCP_PROTOCOL_VERSION,
  MCP_SERVER_NAME,
  MCP_SERVER_VERSION,
  MCP_ACCOUNTS_UI_URI,
  REMOTE_CONTROL_INSTANCES_FILENAME,
  safeMaskEmail,
  safeScrubText,
  deepStripSensitiveFields,
  validateMcpPayloadBounds,
  validateRemoteControlWorkspacePath,
  writeRemoteControlInstancesTable,
  buildSanitizedAccountSummary,
  probeAccountsQuotaReadOnly,
  detectRemoteHostRuntime,
  buildRemoteReconnectGuidance,
  getRemoteSwitchStatus,
  executeRemoteAccountSwitch,
  launchIsolatedRemoteControlProcess,
  executeLaunchAccountRemoteControl,
  executeStopAccountRemoteControl,
  renderRemoteAccountsMcpAppHtml,
  getMcpToolDefinitions,
  getMcpPromptDefinitions,
  getMcpPromptResult,
  handleMcpJsonRpcMessage,
  createMcpStdioTransport
};
