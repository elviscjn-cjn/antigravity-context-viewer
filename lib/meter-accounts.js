'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const { URL } = require('url');
const childProcess = require('child_process');
const { execFileSync, spawnSync, spawn } = childProcess;

const {
  getStateDir,
  getAppDataDir,
  findAsarPath,
  resolveAsarFromPathOrDir,
  builtinAsar
} = require('./asar-engine');
const { buildModelQuotaSnapshot, selectPrimaryQuotaBucket, getModelPoolKey, getSharedQuotaGroupKey, hasDedicatedHeliumQuotaGroup, resolveEffectiveSharedQuotaGroupKey, normalizeEnterpriseQuotaSnapshot } = require('./meter-core');
const {
  applyProxyEnvironment,
  requestWithProxyTunnel,
  sanitizeDiagnosticErrorText,
  detectProxyConfig,
  resolveEffectiveProxyForRequest,
  redactProxyUrl
} = require('./meter-proxy');

const OFFICIAL_OAUTH_CLIENT_PAIRS = Object.freeze([
  {
    key: 'antigravity_default',
    oauthSlot: 'classic',
    clientIdSha256: 'bf00c418024ba6bf606ccdc37120976e41bc429dd1d46ecf16a729aa532626ea',
    clientSecretSha256: '1d2f041093fd95aa8995a038c711d50a7960da09a505381c09a745d6ad0ecc60'
  },
  {
    key: 'antigravity_enterprise',
    oauthSlot: 'unified',
    clientIdSha256: '69dee430c4e956f6b672b99a846566d6a86814999fc3b3b050697c0d65ea80c3',
    clientSecretSha256: 'a2ddedc84850a9c48b7e01d61700848083bf0e10fb8d6c99c496803e8b48ced0'
  }
]);
const UNIFIED_OAUTH_CLIENT_ID_SHA256 = '69dee430c4e956f6b672b99a846566d6a86814999fc3b3b050697c0d65ea80c3';
const CLASSIC_OAUTH_CLIENT_ID_SHA256 = 'bf00c418024ba6bf606ccdc37120976e41bc429dd1d46ecf16a729aa532626ea';

const DEFAULT_ACCOUNT_REFRESH_CONCURRENCY = 4;

async function runBoundedWorkerPool(items, workerFn, opts = {}) {
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) return [];
  const rawConcurrency = Number(typeof opts === 'number' ? opts : opts?.concurrency);
  const limit = Number.isFinite(rawConcurrency) && rawConcurrency >= 1
    ? Math.floor(rawConcurrency)
    : DEFAULT_ACCOUNT_REFRESH_CONCURRENCY;
  const workerCount = Math.min(list.length, Math.max(1, limit));
  const results = new Array(list.length);
  let nextIndex = 0;

  const worker = async () => {
    while (true) {
      const idx = nextIndex++;
      if (idx >= list.length) break;
      results[idx] = await workerFn(list[idx], idx);
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}

function inferOAuthSlot({ oauthSlot, oauthClientKey, oauthClientId } = {}) {
  const explicit = String(oauthSlot || '').trim().toLowerCase();
  if (explicit === 'unified' || explicit === 'classic') return explicit;
  const key = String(oauthClientKey || '').trim().toLowerCase();
  if (key === 'antigravity_unified' || key === 'antigravity_enterprise') return 'unified';
  if (key === 'antigravity_default' || key === 'antigravity_classic') return 'classic';
  const cid = String(oauthClientId || '').trim();
  if (cid) {
    const cidHash = crypto.createHash('sha256').update(cid).digest('hex');
    if (cidHash === UNIFIED_OAUTH_CLIENT_ID_SHA256 || cid.startsWith('884354919052-')) return 'unified';
    if (cidHash === CLASSIC_OAUTH_CLIENT_ID_SHA256 || cid.startsWith('1071006060591-')) return 'classic';
  }
  return 'classic';
}

const UNIFIED_WRITER_ID_RE = /^[A-Za-z0-9_-]{43}$/;
const CREDENTIAL_AUTH_METHOD_RE = /^[A-Za-z0-9_.-]{1,64}$/;

function normalizeUnifiedWriterId(val) {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  return UNIFIED_WRITER_ID_RE.test(trimmed) ? trimmed : '';
}

function generateUnifiedWriterId() {
  return crypto.randomBytes(32).toString('base64url');
}

function normalizeAuthMethod(val, fallback = 'consumer') {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (CREDENTIAL_AUTH_METHOD_RE.test(trimmed)) return trimmed;
  }
  return fallback;
}
const OAUTH_GOOGLE_SUFFIX = '.apps.googleusercontent.com';
const OAUTH_SECRET_TAG = 'GOCSP' + 'X-';
let cachedHostOAuthPairs = null;
let cachedHostOAuthBinPath = '';

function streamScanLanguageServerOAuthPairs(binPath) {
  if (!binPath || !fs.existsSync(binPath)) return [];
  const CHUNK_SIZE = 4 * 1024 * 1024;
  const OVERLAP = 512;
  const fd = fs.openSync(binPath, 'r');
  const idByHash = new Map();
  const secByHash = new Map();
  const wantedIdHashes = new Set(OFFICIAL_OAUTH_CLIENT_PAIRS.map(p => p.clientIdSha256));
  const wantedSecHashes = new Set(OFFICIAL_OAUTH_CLIENT_PAIRS.map(p => p.clientSecretSha256));

  try {
    const stat = fs.fstatSync(fd);
    let offset = 0;
    let tailBuf = Buffer.alloc(0);
    const idAnchor = Buffer.from(OAUTH_GOOGLE_SUFFIX, 'utf8');
    const secAnchor = Buffer.from(OAUTH_SECRET_TAG, 'utf8');

    while (offset < stat.size && (idByHash.size < wantedIdHashes.size || secByHash.size < wantedSecHashes.size)) {
      const readLen = Math.min(CHUNK_SIZE, stat.size - offset);
      const chunk = Buffer.allocUnsafe(readLen);
      const bytesRead = fs.readSync(fd, chunk, 0, readLen, offset);
      if (bytesRead <= 0) break;
      const work = tailBuf.length > 0 ? Buffer.concat([tailBuf, chunk.subarray(0, bytesRead)]) : chunk.subarray(0, bytesRead);

      if (idByHash.size < wantedIdHashes.size) {
        let idx = 0;
        while ((idx = work.indexOf(idAnchor, idx)) !== -1) {
          const sliceStart = Math.max(0, idx - 64);
          const candidateWindow = work.subarray(sliceStart, idx + idAnchor.length).toString('utf8');
          const m = candidateWindow.match(/[0-9]{10,}-[a-z0-9_-]+\.apps\.googleusercontent\.com$/);
          if (m) {
            const h = crypto.createHash('sha256').update(m[0]).digest('hex');
            if (wantedIdHashes.has(h) && !idByHash.has(h)) {
              idByHash.set(h, m[0]);
            }
          }
          idx += idAnchor.length;
        }
      }

      if (secByHash.size < wantedSecHashes.size) {
        let idx = 0;
        while ((idx = work.indexOf(secAnchor, idx)) !== -1) {
          if (idx + 35 <= work.length) {
            const cand = work.subarray(idx, idx + 35).toString('utf8');
            if (/^[A-Za-z0-9_-]{35}$/.test(cand)) {
              const h = crypto.createHash('sha256').update(cand).digest('hex');
              if (wantedSecHashes.has(h) && !secByHash.has(h)) {
                secByHash.set(h, cand);
              }
            }
          }
          idx += secAnchor.length;
        }
      }

      offset += bytesRead;
      tailBuf = work.length > OVERLAP ? Buffer.from(work.subarray(work.length - OVERLAP)) : Buffer.from(work);
    }
  } finally {
    fs.closeSync(fd);
  }

  const pairs = [];
  for (const spec of OFFICIAL_OAUTH_CLIENT_PAIRS) {
    const clientId = idByHash.get(spec.clientIdSha256);
    const clientSecret = secByHash.get(spec.clientSecretSha256);
    if (clientId && clientSecret) {
      pairs.push({
        key: spec.key,
        oauthSlot: spec.oauthSlot || 'classic',
        clientId,
        clientSecret,
        source: 'antigravity_host_binary'
      });
    }
  }
  return pairs;
}

function getHostBinaryOAuthPairs(options = {}) {
  try {
    const { detectTargetBinary, detectCliBinary } = require('./meter-context-unlock');
    const candidatePaths = [];
    if (typeof detectTargetBinary === 'function') {
      const lsPath = detectTargetBinary(options.languageServerPath);
      if (lsPath) candidatePaths.push(lsPath);
    }
    if (!options.languageServerPath && typeof detectCliBinary === 'function') {
      const cliPath = detectCliBinary();
      if (cliPath && !candidatePaths.includes(cliPath)) candidatePaths.push(cliPath);
    }
    for (const binPath of candidatePaths) {
      if (cachedHostOAuthPairs && cachedHostOAuthBinPath === binPath) return cachedHostOAuthPairs;
      const scanned = streamScanLanguageServerOAuthPairs(binPath);
      if (scanned.length) {
        cachedHostOAuthPairs = scanned;
        cachedHostOAuthBinPath = binPath;
        return scanned;
      }
    }
  } catch { }
  return cachedHostOAuthPairs || [];
}

function resolveAllAntigravityOAuthConfigs(options = {}) {
  const optId = typeof options.oauthClientId === 'string' ? options.oauthClientId.trim() : '';
  const optSec = typeof options.oauthClientSecret === 'string' ? options.oauthClientSecret.trim() : '';
  if (optId && optSec) {
    return [{
      key: options.oauthClientKey || 'explicit_option',
      clientId: optId,
      clientSecret: optSec,
      source: 'explicit_option'
    }];
  }
  const customConfigs = Array.isArray(options.oauthClientConfigs)
    ? options.oauthClientConfigs.filter((c) => c && typeof c.clientId === 'string' && c.clientId.trim() && typeof c.clientSecret === 'string' && c.clientSecret.trim())
    : [];
  const pairs = customConfigs.length
    ? customConfigs.map((c, idx) => ({
      key: String(c.key || `custom_${idx}`).trim(),
      clientId: c.clientId.trim(),
      clientSecret: c.clientSecret.trim(),
      source: c.source || 'explicit_configs'
    }))
    : (() => {
      const envId = String(process.env.ANTIGRAVITY_OAUTH_CLIENT_ID || process.env.AG_OAUTH_CLIENT_ID || '').trim();
      const envSec = String(process.env.ANTIGRAVITY_OAUTH_CLIENT_SECRET || process.env.AG_OAUTH_CLIENT_SECRET || '').trim();
      if (envId && envSec) {
        return [{
          key: 'environment',
          clientId: envId,
          clientSecret: envSec,
          source: 'environment'
        }];
      }
      return getHostBinaryOAuthPairs(options);
    })();
  if (!pairs.length) return [];

  const preferredSlot = String(options.oauthSlot || '').trim().toLowerCase();
  const preferredKey = typeof options.oauthClientKey === 'string' && options.oauthClientKey.trim()
    ? options.oauthClientKey.trim()
    : (preferredSlot === 'unified' ? 'antigravity_enterprise' : (preferredSlot === 'classic' ? 'antigravity_default' : ''));
  const preferredId = typeof options.preferredClientId === 'string' ? options.preferredClientId.trim() : '';
  if (!preferredKey && !preferredId && !preferredSlot) return pairs;

  const sorted = [...pairs].sort((a, b) => {
    const aSlot = a.oauthSlot || inferOAuthSlot({ oauthClientKey: a.key, oauthClientId: a.clientId });
    const bSlot = b.oauthSlot || inferOAuthSlot({ oauthClientKey: b.key, oauthClientId: b.clientId });
    const aHit = (preferredId && a.clientId === preferredId)
      || (preferredKey && a.key === preferredKey)
      || (preferredSlot && aSlot === preferredSlot) ? 1 : 0;
    const bHit = (preferredId && b.clientId === preferredId)
      || (preferredKey && b.key === preferredKey)
      || (preferredSlot && bSlot === preferredSlot) ? 1 : 0;
    return bHit - aHit;
  });
  return sorted;
}

function resolveAntigravityOAuthConfig(options = {}) {
  const list = resolveAllAntigravityOAuthConfigs(options);
  return list.length ? list[0] : null;
}
const ANTIGRAVITY_OAUTH_SCOPES = [
  'https://www.googleapis.com/auth/cloud-platform',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
  'https://www.googleapis.com/auth/cclog',
  'https://www.googleapis.com/auth/experimentsandconfigs',
  'https://www.googleapis.com/auth/aicode'
];
const OAUTH_AUTH_URL = 'https://accounts.google.com/o/oauth2/auth';
const OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const OAUTH_USERINFO_URL = 'https://www.googleapis.com/oauth2/v2/userinfo';
const CLOUDCODE_PROD_URL = 'https://cloudcode-pa.googleapis.com';
const CLOUDCODE_DAILY_URL = 'https://daily-cloudcode-pa.googleapis.com';
const CLOUDCODE_SANDBOX_URL = 'https://daily-cloudcode-pa.sandbox.googleapis.com';
const GOOGLE_ANTIGRAVITY_SUPPORT_URL = 'https://antigravity.google/support';

function normalizeSubscriptionTierInfo(rawTier) {
  const raw = typeof rawTier === 'string' ? rawTier.trim() : '';
  if (!raw || raw === '未知' || /^unknown$/i.test(raw)) {
    return { tierCode: null, tierName: null, rawTier: raw || null };
  }
  const low = raw.toLowerCase();
  if (
    /pay[\s_-]*as[\s_-]*you[\s_-]*go|\bpayg\b|workspace\s+ai\s+credits|gemini\s+platform\s+api|usage[\s_-]*based/.test(low)
  ) {
    return { tierCode: 'PAYG', tierName: 'Workspace Pay-As-You-Go', rawTier: raw };
  }
  if (
    /team[\s_-]*premium|teams_tier_premium|gemini\s+for\s+business\s+premium/.test(low)
  ) {
    return { tierCode: 'TEAM_PREMIUM', tierName: 'Team Premium', rawTier: raw };
  }
  if (
    /team[\s_-]*standard|teams_tier_standard|gemini\s+teams\b|gemini\s+for\s+business\b|code[\s_-]*assist[\s_-]*standard|cloudaicompanion[\s_-]*standard|^(?:g1[\s_-]*)?standard[\s_-]*tier$/.test(low)
  ) {
    return { tierCode: 'TEAM_STANDARD', tierName: 'Team Standard', rawTier: raw };
  }
  if (
    /\benterprise\b|teams_tier_enterprise|cloudaicompanion[\s_-]*enterprise|code[\s_-]*assist[\s_-]*enterprise/.test(low)
  ) {
    return { tierCode: 'ENTERPRISE', tierName: 'Gemini Enterprise', rawTier: raw };
  }
  if (low.includes('ultra')) {
    if (/(?:(?:^|[^0-9])20\s*(?:[x×](?:[^a-z0-9]|$)|倍)|ultra[_\-\s]*20(?:[x×]|[^0-9]|$))/.test(low)) {
      return { tierCode: 'ULTRA', tierName: 'Google AI Ultra 20x', rawTier: raw };
    }
    if (/(?:(?:^|[^0-9])5\s*(?:[x×](?:[^a-z0-9]|$)|倍)|ultra[_\-\s]*5(?:[x×]|[^0-9]|$))/.test(low)) {
      return { tierCode: 'ULTRA', tierName: 'Google AI Ultra 5x', rawTier: raw };
    }
    return { tierCode: 'ULTRA', tierName: 'Google AI Ultra', rawTier: raw };
  }
  if (low.includes('pro')) {
    return { tierCode: 'PRO', tierName: 'Google AI Pro', rawTier: raw };
  }
  if (low.includes('plus')) {
    return { tierCode: 'PLUS', tierName: 'Google AI Plus', rawTier: raw };
  }
  if (low.includes('free') || /\bstarter[\s_-]*quota\b/.test(low) || low.includes('免费') || low.includes('免費')) {
    return { tierCode: 'FREE', tierName: 'Free', rawTier: raw };
  }
  return { tierCode: null, tierName: raw, rawTier: raw };
}

function inferTierHintFromQuotaGroups(quotaSnapshotOrGroups) {
  const empty = {
    has5hWindow: false,
    hasWeeklyWindow: false,
    has3pAccess: false,
    hasDedicatedHighTierPool: false,
    hintTierCode: null,
    hintReason: null
  };
  if (!quotaSnapshotOrGroups) return empty;
  const rawList = Array.isArray(quotaSnapshotOrGroups)
    ? quotaSnapshotOrGroups
    : (Array.isArray(quotaSnapshotOrGroups.pools)
      ? quotaSnapshotOrGroups.pools
      : (Array.isArray(quotaSnapshotOrGroups.quota_groups) ? quotaSnapshotOrGroups.quota_groups : []));
  if (!rawList.length) return empty;

  let has5hWindow = false;
  let hasWeeklyWindow = false;
  let has3pAccess = false;
  let hasDedicatedHighTierPool = false;

  for (const grp of rawList) {
    if (!grp || typeof grp !== 'object') continue;
    const noPerm = Boolean(grp.noPermission || grp.no_permission);
    const keySig = `${grp.poolKey || ''} ${grp.group_id || ''} ${grp.groupId || ''} ${grp.display_name || ''} ${grp.displayName || ''} ${grp.title || ''}`.toLowerCase();
    if (!noPerm && (keySig.includes('3p') || keySig.includes('claude') || keySig.includes('gpt'))) {
      has3pAccess = true;
    }
    if (!noPerm && (keySig.includes('carbon') || keySig.includes('dedicated') || keySig.includes('ultra'))) {
      hasDedicatedHighTierPool = true;
    }
    const buckets = Array.isArray(grp.buckets) ? grp.buckets : [];
    for (const b of buckets) {
      if (!b || typeof b !== 'object') continue;
      const wkSig = `${b.windowKey || ''} ${b.windowShort || ''} ${b.window || ''} ${b.bucketId || ''} ${b.bucket_id || ''}`.toLowerCase();
      const durSec = Number(b.windowDurationSeconds ?? b.window_duration_seconds ?? 0);
      if (wkSig.includes('5h') || wkSig.includes('five') || (durSec > 0 && durSec <= 6 * 3600)) {
        has5hWindow = true;
      }
      if (wkSig.includes('week') || wkSig.includes('7d') || (durSec >= 6 * 86400 && durSec <= 8 * 86400)) {
        hasWeeklyWindow = true;
      }
    }
  }

  let hintTierCode = null;
  let hintReason = null;
  if (hasDedicatedHighTierPool) {
    hintTierCode = 'ULTRA';
    hintReason = 'dedicated_high_tier_pool';
  } else if (has5hWindow && hasWeeklyWindow && has3pAccess) {
    hintTierCode = 'PAID';
    hintReason = 'dual_window_with_3p_pool';
  } else if (!has3pAccess && hasWeeklyWindow && !has5hWindow) {
    hintTierCode = 'FREE';
    hintReason = 'weekly_only_no_3p_pool';
  }

  return {
    has5hWindow,
    hasWeeklyWindow,
    has3pAccess,
    hasDedicatedHighTierPool,
    hintTierCode,
    hintReason
  };
}

function extractUltraMultiplierFromSignal(rawSignal, metaObj = null) {
  const sig = String(rawSignal || '').toLowerCase();
  if (sig.includes('ultra')) {
    if (/(?:(?:^|[^0-9])20\s*(?:[x×](?:[^a-z0-9]|$)|倍)|ultra[_\-\s]*20(?:[x×]|[^0-9]|$))/.test(sig)) return 20;
    if (/(?:(?:^|[^0-9])5\s*(?:[x×](?:[^a-z0-9]|$)|倍)|ultra[_\-\s]*5(?:[x×]|[^0-9]|$))/.test(sig)) return 5;
  }
  if (metaObj && typeof metaObj === 'object') {
    const userTier = metaObj.userTier || metaObj.user_tier || null;
    const paidTier = metaObj.paidTier || metaObj.paid_tier || null;
    const planStatus = metaObj.planStatus || metaObj.plan_status || null;
    const planInfo = metaObj.planInfo || metaObj.plan_info || planStatus?.planInfo || planStatus?.plan_info || null;

    const directMult = Number(
      metaObj.multiplier
      ?? metaObj.quotaMultiplier
      ?? metaObj.quota_multiplier
      ?? metaObj.tierMultiplier
      ?? metaObj.tier_multiplier
      ?? paidTier?.multiplier
      ?? paidTier?.quotaMultiplier
      ?? paidTier?.quota_multiplier
      ?? userTier?.multiplier
      ?? userTier?.quotaMultiplier
      ?? userTier?.quota_multiplier
      ?? planStatus?.quotaMultiplier
      ?? planStatus?.quota_multiplier
      ?? planInfo?.multiplier
      ?? planInfo?.quotaMultiplier
      ?? planInfo?.quota_multiplier
    );
    if (directMult === 20 || directMult === 5) return directMult;
    const mp = Number(
      metaObj.monthlyPromptCredits
      ?? metaObj.monthly_prompt_credits
      ?? planInfo?.monthlyPromptCredits
      ?? planInfo?.monthly_prompt_credits
      ?? paidTier?.monthlyPromptCredits
      ?? paidTier?.monthly_prompt_credits
    );
    const mf = Number(
      metaObj.monthlyFlowCredits
      ?? metaObj.monthly_flow_credits
      ?? planInfo?.monthlyFlowCredits
      ?? planInfo?.monthly_flow_credits
      ?? paidTier?.monthlyFlowCredits
      ?? paidTier?.monthly_flow_credits
    );
    if ((Number.isFinite(mp) && mp >= 500000) || (Number.isFinite(mf) && mf >= 2000000)) return 20;
    if ((Number.isFinite(mp) && mp >= 200000) || (Number.isFinite(mf) && mf >= 500000)) return 5;
  }
  return null;
}

function pickOfficialTierFromLayer(candidates = []) {
  const clean = candidates
    .filter((v) => typeof v === 'string' && v.trim() && v.trim() !== '未知' && !/^unknown$/i.test(v.trim()))
    .map((v) => v.trim());
  if (!clean.length) {
    return { tierCode: null, tierName: null, primaryRaw: null, combinedSameTier: '' };
  }
  let primaryRaw = clean[0];
  let anchorInfo = null;
  for (const cand of clean) {
    const info = normalizeSubscriptionTierInfo(cand);
    if (info.tierCode) {
      primaryRaw = cand;
      anchorInfo = info;
      break;
    }
  }
  if (!anchorInfo) {
    return { tierCode: null, tierName: primaryRaw, primaryRaw, combinedSameTier: clean.join(' ') };
  }
  const compatible = [];
  for (const cand of clean) {
    const info = normalizeSubscriptionTierInfo(cand);
    if (!info.tierCode || info.tierCode === anchorInfo.tierCode) {
      compatible.push(cand);
    }
  }
  const combinedSameTier = compatible.join(' ');
  const refined = normalizeSubscriptionTierInfo(combinedSameTier || primaryRaw);
  return {
    tierCode: anchorInfo.tierCode,
    tierName: refined.tierCode === anchorInfo.tierCode ? (refined.tierName || anchorInfo.tierName) : anchorInfo.tierName,
    primaryRaw,
    combinedSameTier
  };
}

function resolveAccountSubscriptionTier(rec, savedPlanOverride = null, options = {}) {
  const r = (rec && typeof rec === 'object') ? rec : {};
  const snap = (r.quotaSnapshot && typeof r.quotaSnapshot === 'object') ? r.quotaSnapshot : null;
  const rawOverride = typeof savedPlanOverride === 'string' && savedPlanOverride.trim() && savedPlanOverride.trim().toLowerCase() !== 'auto'
    ? savedPlanOverride.trim()
    : null;

  const snapPaidTier = snap?.paidTier || snap?.paid_tier || null;
  const snapUserTier = snap?.userTier || snap?.user_tier || null;
  const snapPlanStatus = snap?.planStatus || snap?.plan_status || null;
  const snapPlanInfo = snap?.planInfo || snap?.plan_info || snapPlanStatus?.planInfo || snapPlanStatus?.plan_info || null;

  const snapshotLayerCandidates = [
    snap?.subscription_tier,
    snap?.subscriptionTier,
    snapPaidTier?.id,
    snapPaidTier?.name,
    snapPaidTier?.displayName,
    snapPaidTier?.display_name,
    snapPaidTier?.description,
    snapUserTier?.id,
    snapUserTier?.name,
    snapUserTier?.displayName,
    snapUserTier?.display_name,
    snapUserTier?.description,
    snapPlanStatus?.tierName,
    snapPlanStatus?.tier_name,
    snapPlanStatus?.tierId,
    snapPlanStatus?.tier_id,
    snapPlanStatus?.planName,
    snapPlanStatus?.plan_name,
    snapPlanStatus?.teamsTier,
    snapPlanStatus?.teams_tier,
    snapPlanInfo?.planName,
    snapPlanInfo?.plan_name,
    snapPlanInfo?.teamsTier,
    snapPlanInfo?.teams_tier,
    snap?.raw_tier,
    snap?.rawTier
  ];

  const recordLayerCandidates = [
    r.subscriptionTier,
    r.subscription_tier,
    r.planTier,
    r.plan_tier,
    r.rawTier,
    r.raw_tier,
    r.tierName,
    r.tier_name,
    r.tierId,
    r.tier_id
  ];

  const snapResolved = pickOfficialTierFromLayer(snapshotLayerCandidates);
  const recResolved = pickOfficialTierFromLayer(recordLayerCandidates);
  const activeOfficial = snapResolved.tierCode
    ? snapResolved
    : (recResolved.tierCode ? recResolved : (snapResolved.primaryRaw ? snapResolved : recResolved));

  const primaryOfficialRaw = activeOfficial.primaryRaw || null;
  const officialCombined = activeOfficial.combinedSameTier || primaryOfficialRaw || '';
  const officialNormalized = {
    tierCode: activeOfficial.tierCode || null,
    tierName: activeOfficial.tierName || null,
    rawTier: primaryOfficialRaw
  };
  const officialMetaObj = snapResolved.tierCode
    ? { ...(snap || {}) }
    : {
      ...(snap || {}),
      multiplier: r.multiplier ?? r.quotaMultiplier ?? r.quota_multiplier ?? snapUserTier?.multiplier ?? snapPlanStatus?.quotaMultiplier ?? snapPlanStatus?.quota_multiplier ?? null
    };
  const officialMult = officialNormalized.tierCode === 'ULTRA'
    ? extractUltraMultiplierFromSignal(officialCombined, officialMetaObj)
    : (officialNormalized.tierCode === 'TEAM_PREMIUM' || officialNormalized.tierCode === 'ENTERPRISE'
      ? 5
      : (officialNormalized.tierCode === 'PRO' || officialNormalized.tierCode === 'TEAM_STANDARD' ? 1 : null));
  const officialSpecKey = (() => {
    if (officialNormalized.tierCode === 'ULTRA') {
      if (officialMult === 20) return 'ultra_20x';
      if (officialMult === 5) return 'ultra_5x';
      return 'ultra';
    }
    if (officialNormalized.tierCode === 'TEAM_PREMIUM') return 'team_premium';
    if (officialNormalized.tierCode === 'TEAM_STANDARD') return 'team_standard';
    if (officialNormalized.tierCode === 'ENTERPRISE') return 'enterprise';
    if (officialNormalized.tierCode === 'PAYG') return 'payg';
    if (officialNormalized.tierCode === 'PRO') return 'pro';
    if (officialNormalized.tierCode === 'PLUS') return 'plus';
    if (officialNormalized.tierCode === 'FREE') return 'free';
    return null;
  })();
  const officialTierName = (() => {
    if (officialSpecKey === 'ultra_20x') return 'Google AI Ultra 20x';
    if (officialSpecKey === 'ultra_5x') return 'Google AI Ultra 5x';
    if (officialSpecKey === 'team_premium') return 'Team Premium';
    if (officialSpecKey === 'team_standard') return 'Team Standard';
    if (officialSpecKey === 'enterprise') return 'Gemini Enterprise';
    if (officialSpecKey === 'payg') return 'Workspace Pay-As-You-Go';
    if (officialNormalized.tierName) return officialNormalized.tierName;
    return primaryOfficialRaw || null;
  })();

  const isOfficialSpecific = Boolean(
    officialSpecKey === 'free'
    || officialSpecKey === 'plus'
    || officialSpecKey === 'pro'
    || officialSpecKey === 'ultra_5x'
    || officialSpecKey === 'ultra_20x'
    || officialSpecKey === 'team_standard'
    || officialSpecKey === 'team_premium'
    || officialSpecKey === 'enterprise'
    || officialSpecKey === 'payg'
  );
  const isOfficialAmbiguousUltra = Boolean(officialSpecKey === 'ultra');
  const bucketStructureHint = inferTierHintFromQuotaGroups(options.quotaGroups || snap || r.quota_groups || null);

  let effectiveTierCode = officialNormalized.tierCode || null;
  let effectiveSpecKey = officialSpecKey;
  let effectiveMultiplier = officialMult;
  let effectiveTierName = officialTierName;
  let tierSource = officialNormalized.tierCode ? 'official_api' : 'unknown';
  let tierLockedByOfficial = isOfficialSpecific;
  let ignoredManualOverride = null;

  if (rawOverride) {
    const ovInfo = normalizeSubscriptionTierInfo(rawOverride);
    const ovLow = rawOverride.toLowerCase();
    const ovMult = (ovInfo.tierCode === 'ULTRA' || /^(5x|20x|ultra[_\-\s]*(5|20)x?)$/.test(ovLow))
      ? (/(?:^|[^0-9])20\s*x?$/.test(ovLow) || /20\s*[x×]/.test(ovLow) ? 20 : (/(?:^|[^0-9])5\s*x?$/.test(ovLow) || /5\s*[x×]/.test(ovLow) ? 5 : null))
      : (ovInfo.tierCode === 'TEAM_PREMIUM' || ovInfo.tierCode === 'ENTERPRISE'
        ? 5
        : (ovInfo.tierCode === 'PRO' || ovInfo.tierCode === 'TEAM_STANDARD' ? 1 : null));
    const ovSpecKey = (() => {
      if (ovMult === 20) return 'ultra_20x';
      if (ovMult === 5 && ovInfo.tierCode === 'ULTRA') return 'ultra_5x';
      if (ovInfo.tierCode === 'TEAM_PREMIUM') return 'team_premium';
      if (ovInfo.tierCode === 'TEAM_STANDARD') return 'team_standard';
      if (ovInfo.tierCode === 'ENTERPRISE') return 'enterprise';
      if (ovInfo.tierCode === 'PAYG') return 'payg';
      if (ovMult === 5) return 'ultra_5x';
      if (ovInfo.tierCode === 'ULTRA') return 'ultra';
      if (ovInfo.tierCode === 'PRO') return 'pro';
      if (ovInfo.tierCode === 'PLUS') return 'plus';
      if (ovInfo.tierCode === 'FREE') return 'free';
      return null;
    })();

    if (isOfficialSpecific) {
      if (ovSpecKey && ovSpecKey !== officialSpecKey) {
        ignoredManualOverride = rawOverride;
      }
    } else if (isOfficialAmbiguousUltra) {
      if (ovSpecKey === 'ultra_5x' || ovSpecKey === 'ultra_20x') {
        effectiveTierCode = 'ULTRA';
        effectiveSpecKey = ovSpecKey;
        effectiveMultiplier = ovMult;
        effectiveTierName = ovSpecKey === 'ultra_20x' ? 'Google AI Ultra 20x' : 'Google AI Ultra 5x';
        tierSource = 'official_ultra_manual_multiplier';
        tierLockedByOfficial = false;
      } else if (ovSpecKey && ovSpecKey !== 'ultra') {
        ignoredManualOverride = rawOverride;
        tierSource = 'official_api';
        tierLockedByOfficial = true;
      }
    } else if (ovSpecKey || ovInfo.tierName) {
      effectiveTierCode = ovMult === 5 || ovMult === 20 ? 'ULTRA' : (ovInfo.tierCode || null);
      effectiveSpecKey = ovSpecKey;
      effectiveMultiplier = ovMult;
      effectiveTierName = ovSpecKey === 'ultra_20x'
        ? 'Google AI Ultra 20x'
        : (ovSpecKey === 'ultra_5x' ? 'Google AI Ultra 5x' : (ovInfo.tierName || rawOverride));
      tierSource = 'manual_override';
      tierLockedByOfficial = false;
    }
  }

  return {
    tierCode: effectiveTierCode,
    tierSpecKey: effectiveSpecKey,
    multiplier: effectiveMultiplier,
    tierName: effectiveTierName,
    tierSource,
    tierLockedByOfficial,
    officialTierCode: officialNormalized.tierCode || null,
    officialTierSpecKey: officialSpecKey,
    officialTierName,
    officialRawTier: primaryOfficialRaw,
    ignoredManualOverride,
    bucketStructureHint
  };
}

const RETIRED_CAPABILITY_MODEL_RE = /\bargon\b|(?:^|[^a-z0-9])m(?:417|418|419|668|681)\b|\bgemini[-\s._]*(?:3(?:\.[0-9]+)?|2(?:\.[0-9]+)?|1(?:\.[0-9]+)?)[-\s._]*flash\b|\b(?:3\.[0-9]+|2\.[0-9]+)[-\s._]*flash\b|\bflash[-\s._]*(?:image|lite|tiered|thinking|worker)\b|\bnano[-\s._]*banana\b|\bgemini-4-hydrogen-sonar\b|\bgemini-flash-worker-agy\b|^flash$/i;

const EXTERNAL_CUSTOM_MODEL_RE = /(?:^|[\s:|/])cv-[a-z0-9_-]{6,}\b|\b(?:model_placeholder_m1[5-9]\d{2}|placeholder-m1[5-9]\d{2}|m1[5-9]\d{2})\b|\bproduct:(?:deepseek|qwen|grok|kimi|minimax|zhipu|mistral|openrouter|ollama|other):|\b(?:deepseek|qwen|qwq|grok|kimi|moonshot|minimax|glm|chatglm|zhipu|mistral|mixtral|codestral|devstral|openrouter|ollama|lmstudio|siliconflow|doubao)\b/i;

function isExternalCustomAccountModel(rawLabel, extraHay = '', entry = null) {
  if (entry && typeof entry === 'object') {
    if (entry.isCustom === true || entry.isExternal === true || entry.source === 'custom') return true;
    const v = String(entry.vendor || '').trim().toLowerCase();
    if (v && v !== 'google' && v !== 'anthropic' && v !== 'openai') return true;
  }
  const hay = `${rawLabel == null ? '' : rawLabel} ${extraHay == null ? '' : extraHay}`;
  return EXTERNAL_CUSTOM_MODEL_RE.test(hay);
}

function stripExternalModelsFromAccountSnapshot(snap) {
  if (!snap || typeof snap !== 'object') return snap;
  const out = { ...snap };
  if (Array.isArray(snap.pools)) {
    out.pools = snap.pools.map((pool) => {
      if (!pool || typeof pool !== 'object' || !Array.isArray(pool.models)) return pool;
      const filteredModels = pool.models.filter((m) => {
        if (!m || typeof m !== 'object') return false;
        const extra = [m.productKey, m.modelId, ...(Array.isArray(m.modelIds) ? m.modelIds : []), ...(Array.isArray(m.aliases) ? m.aliases : [])].filter(Boolean).join(' ');
        return !isExternalCustomAccountModel(m.productLabel || m.label || m.displayName || '', extra, m);
      });
      return filteredModels.length === pool.models.length ? pool : { ...pool, models: filteredModels };
    });
  }
  if (snap.groupedModels && typeof snap.groupedModels === 'object') {
    const gm = { ...snap.groupedModels };
    if (Array.isArray(gm.baseModels)) {
      gm.baseModels = gm.baseModels.filter((bm) => {
        if (!bm || typeof bm !== 'object') return false;
        const presetHay = Array.isArray(bm.presets) ? bm.presets.map((p) => `${p?.modelId || ''} ${p?.alias || ''}`).join(' ') : '';
        return !isExternalCustomAccountModel(bm.label || bm.productLabel || '', `${bm.key || ''} ${bm.productKey || ''} ${bm.defaultModelId || ''} ${presetHay}`, bm);
      });
    }
    out.groupedModels = gm;
  }
  if (Array.isArray(snap.availableModels)) {
    out.availableModels = snap.availableModels.filter((item) => {
      if (typeof item === 'string') return !isExternalCustomAccountModel(item, item);
      if (item && typeof item === 'object') return !isExternalCustomAccountModel(item.label || item.displayName || item.name || item.modelId || '', `${item.modelId || ''} ${item.model || ''}`, item);
      return false;
    });
  }
  if (Array.isArray(snap.clientModelConfigs)) {
    out.clientModelConfigs = snap.clientModelConfigs.filter((cfg) => {
      if (!cfg || typeof cfg !== 'object') return false;
      return !isExternalCustomAccountModel(cfg.label || cfg.displayName || cfg.modelId || '', `${cfg.modelId || ''} ${cfg.modelOrAlias?.model || ''}`, cfg);
    });
  }
  return out;
}

const CAPABILITY_MAX_TAGS = 4;
const CAPABILITY_GEMINI_SERIES_PRIORITY = Object.freeze({
  neon: 0, carbon: 1, helium: 2, hydrogen: 3, pro: 4, ultra: 5
});

function normalizeCapabilityLabel(raw) {
  return String(raw == null ? '' : raw)
    .replace(/[（(][^()（）]*[)）]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function resolveGeminiCapabilityTag(label) {
  const clean = normalizeCapabilityLabel(label);
  if (RETIRED_CAPABILITY_MODEL_RE.test(clean) || isExternalCustomAccountModel(clean)) return null;
  const m = clean.match(/gemini\s*([0-9]+(?:[._][0-9]+)?)?\s*(neon|helium|hydrogen|carbon|pro|ultra)?/i);
  if (!m) return null;
  const ver = m[1] ? `Gemini ${String(m[1]).replace('_', '.')}` : (m[2] ? 'Gemini' : '');
  const series = m[2] ? m[2].charAt(0).toUpperCase() + m[2].slice(1).toLowerCase() : '';
  if (!ver && !series) return null;
  return [ver, series].filter(Boolean).join(' ');
}

function geminiTagRank(tag) {
  const low = String(tag || '').toLowerCase();
  const series = (low.match(/(neon|helium|hydrogen|carbon|pro|ultra|flash)/) || [])[1];
  const ver = Number((low.match(/gemini\s*([0-9]+(?:\.[0-9]+)?)/) || [])[1]);
  return [
    series && CAPABILITY_GEMINI_SERIES_PRIORITY[series] !== undefined ? CAPABILITY_GEMINI_SERIES_PRIORITY[series] : 9,
    Number.isFinite(ver) ? -ver : 0
  ];
}

function sanitizeAccountCapabilities(rawList) {
  const out = [];
  const list = Array.isArray(rawList) ? rawList : [];
  for (const item of list) {
    const label = normalizeCapabilityLabel(item);
    if (!label) continue;
    if (RETIRED_CAPABILITY_MODEL_RE.test(label) || isExternalCustomAccountModel(label)) continue;
    if (!out.includes(label)) out.push(label);
    if (out.length >= CAPABILITY_MAX_TAGS) break;
  }
  return out;
}

function deriveAccountCapabilities(quotaSnapshot, tierCode = null) {
  void tierCode;
  const pools = Array.isArray(quotaSnapshot?.pools) ? quotaSnapshot.pools : [];
  if (!pools.length) return [];
  const geminiTags = [];
  const addGemini = (label) => {
    const tag = resolveGeminiCapabilityTag(label);
    if (!tag || RETIRED_CAPABILITY_MODEL_RE.test(tag) || geminiTags.includes(tag)) return;
    geminiTags.push(tag);
  };
  let claudeVer = '';
  let hasGpt120b = false;

  const noteClaude = (hay) => {
    if (!hay.includes('claude')) return;
    if (hay.includes('5.5') || hay.includes('5-5') || hay.includes('5_5')) claudeVer = 'Claude 5.5';
    else if (hay.includes('4.6') || hay.includes('4-6') || hay.includes('4_6')) claudeVer = claudeVer || 'Claude 4.6';
    else if (!claudeVer) claudeVer = 'Claude';
  };

  for (const pool of pools) {
    if (!pool || pool.noPermission) continue;
    const models = Array.isArray(pool.models) ? pool.models : [];
    for (const m of models) {
      if (!m || m.noPermission) continue;
      const labels = [m.productLabel, m.productKey].filter(Boolean).map(String);
      const hay = labels.concat(Array.isArray(m.modelIds) ? m.modelIds : [], Array.isArray(m.aliases) ? m.aliases : [])
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (RETIRED_CAPABILITY_MODEL_RE.test(hay) || isExternalCustomAccountModel(m.productLabel || '', hay, m)) continue;
      for (const label of labels) addGemini(label);
      noteClaude(hay);
      if (hay.includes('gpt-oss') || hay.includes('gpt-120b') || hay.includes('120b')) hasGpt120b = true;
    }
  }

  geminiTags.sort((a, b) => {
    const ra = geminiTagRank(a);
    const rb = geminiTagRank(b);
    return (ra[0] - rb[0]) || (ra[1] - rb[1]);
  });

  const tags = [];
  const push = (label) => {
    if (!label || tags.includes(label) || tags.length >= CAPABILITY_MAX_TAGS) return;
    if (RETIRED_CAPABILITY_MODEL_RE.test(label)) return;
    tags.push(label);
  };
  push(geminiTags[0]);
  push(claudeVer);
  push(hasGpt120b ? 'GPT-120B' : '');
  for (let i = 1; i < geminiTags.length; i++) push(geminiTags[i]);
  return tags;
}

const VERIFIED_FAMILY_PRIORITY = Object.freeze({
  neon: 0,
  carbon: 1,
  helium: 2,
  hydrogen: 3,
  orchestrator: 4,
  claude: 5,
  gpt: 6,
  pro: 7,
  ultra: 8
});

function resolveVerifiedModelFamilyBadge(rawLabel, rawHay = '', entry = null) {
  const clean = normalizeCapabilityLabel(rawLabel);
  const hay = `${clean} ${String(rawHay || '')}`.toLowerCase();
  if (!hay.trim() || RETIRED_CAPABILITY_MODEL_RE.test(hay) || isExternalCustomAccountModel(rawLabel, rawHay, entry)) return null;
  if (/\borchestrator\b/i.test(hay)) return { label: 'Orchestrator', rank: VERIFIED_FAMILY_PRIORITY.orchestrator };
  const gemSeriesMatch = hay.match(/\b(neon|helium|carbon|hydrogen)\b/i);
  if (gemSeriesMatch) {
    const key = gemSeriesMatch[1].toLowerCase();
    return { label: key.charAt(0).toUpperCase() + key.slice(1), rank: VERIFIED_FAMILY_PRIORITY[key] ?? 9 };
  }
  if (hay.includes('claude')) {
    if (hay.includes('5.5') || hay.includes('5-5') || hay.includes('5_5')) return { label: 'Claude 5.5', rank: VERIFIED_FAMILY_PRIORITY.claude };
    if (hay.includes('4.6') || hay.includes('4-6') || hay.includes('4_6')) return { label: 'Claude 4.6', rank: VERIFIED_FAMILY_PRIORITY.claude };
    return { label: 'Claude', rank: VERIFIED_FAMILY_PRIORITY.claude };
  }
  if (hay.includes('gpt-oss') || hay.includes('gpt-120b') || hay.includes('120b') || /\bgpt\b/.test(hay)) {
    return { label: hay.includes('oss') ? 'GPT-OSS' : 'GPT-120B', rank: VERIFIED_FAMILY_PRIORITY.gpt };
  }
  if (/\bgemini\b/.test(hay) && /\bpro\b/.test(hay)) {
    return { label: 'Gemini Pro', rank: VERIFIED_FAMILY_PRIORITY.pro };
  }
  return null;
}

function deriveVerifiedAccountModels(quotaSnapshot, opts = {}) {
  const verifiedAtMs = Number(quotaSnapshot?.fetchedAtMs || quotaSnapshot?.verifiedAtMs || opts.lastQuotaUpdatedAtMs || 0) || null;
  const source = opts.quotaSource || (quotaSnapshot ? 'quota_snapshot' : null);
  const inferredTierHint = opts.tierName || opts.tierCode || quotaSnapshot?.planStatus?.tierName || null;
  const familyMap = new Map();
  const modelsList = [];
  const seenModels = new Set();

  const noteModel = (displayName, extraHay = '', entry = null) => {
    const rawName = String(displayName == null ? '' : displayName).trim();
    const hay = `${rawName} ${String(extraHay || '')}`.toLowerCase();
    if (!rawName || RETIRED_CAPABILITY_MODEL_RE.test(hay) || isExternalCustomAccountModel(rawName, extraHay, entry)) return;
    if (/^(?:chat_\d+|tab_|gemini-flash-worker-agy)$/i.test(rawName)) return;
    const normKey = rawName.toLowerCase();
    if (!seenModels.has(normKey)) {
      seenModels.add(normKey);
      modelsList.push(rawName);
    }
    const fam = resolveVerifiedModelFamilyBadge(rawName, extraHay, entry);
    if (fam) {
      if (fam.label.startsWith('Claude') && familyMap.has('Claude') && fam.label !== 'Claude') {
        familyMap.delete('Claude');
      }
      if (fam.label === 'Claude' && (familyMap.has('Claude 5.5') || familyMap.has('Claude 4.6'))) {
        return;
      }
      if (!familyMap.has(fam.label)) {
        familyMap.set(fam.label, fam.rank);
      }
    }
  };

  const gm = quotaSnapshot?.groupedModels && typeof quotaSnapshot.groupedModels === 'object'
    ? quotaSnapshot.groupedModels
    : null;
  if (gm) {
    const baseModels = Array.isArray(gm.baseModels) ? gm.baseModels : [];
    for (const bm of baseModels) {
      if (!bm || typeof bm !== 'object' || bm.unavailable || bm.noPermission) continue;
      const presetHay = Array.isArray(bm.presets)
        ? bm.presets.map((p) => `${p?.modelId || ''} ${p?.alias || ''}`).join(' ')
        : '';
      noteModel(
        bm.label || bm.productLabel || bm.displayName || bm.defaultModelId || '',
        `${bm.key || ''} ${bm.productKey || ''} ${bm.defaultModelId || ''} ${presetHay}`,
        bm
      );
    }
    const orch = gm.orchestrator;
    if (orch && typeof orch === 'object' && orch.hasOrchestrator && !orch.allUnavailable) {
      const presets = Array.isArray(orch.presets) ? orch.presets.filter((p) => p && !p.unavailable && !p.noPermission) : [];
      if (presets.length > 0) {
        for (const p of presets) {
          noteModel(p.label || 'Orchestrator', `${p.modelId || ''} ${p.alias || ''}`, p);
        }
      } else {
        noteModel(orch.label || 'Orchestrator', 'orchestrator', orch);
      }
    }
  }

  const pools = Array.isArray(quotaSnapshot?.pools) ? quotaSnapshot.pools : [];
  for (const pool of pools) {
    if (!pool || pool.noPermission) continue;
    const models = Array.isArray(pool.models) ? pool.models : [];
    for (const m of models) {
      if (!m || m.noPermission) continue;
      const primaryName = m.productLabel || m.label || m.displayName || m.productKey || m.modelId || '';
      const extraHay = [
        m.productKey,
        m.modelId,
        ...(Array.isArray(m.modelIds) ? m.modelIds : []),
        ...(Array.isArray(m.aliases) ? m.aliases : [])
      ].filter(Boolean).join(' ');
      noteModel(primaryName, extraHay, m);
    }
  }

  const rawAvailable = Array.isArray(quotaSnapshot?.availableModels) ? quotaSnapshot.availableModels : [];
  for (const item of rawAvailable) {
    if (typeof item === 'string') {
      noteModel(item, item);
    } else if (item && typeof item === 'object' && !item.noPermission && !item.disabled && !item.isDisabled) {
      noteModel(item.label || item.displayName || item.name || item.modelId || '', `${item.modelId || ''} ${item.model || ''}`, item);
    }
  }

  const rawConfigs = Array.isArray(quotaSnapshot?.clientModelConfigs) ? quotaSnapshot.clientModelConfigs : [];
  for (const cfg of rawConfigs) {
    if (!cfg || typeof cfg !== 'object' || cfg.noPermission || cfg.disabled) continue;
    noteModel(cfg.label || cfg.displayName || cfg.modelId || '', `${cfg.modelId || ''} ${cfg.modelOrAlias?.model || ''}`, cfg);
  }

  const families = Array.from(familyMap.entries())
    .sort((a, b) => (a[1] - b[1]) || a[0].localeCompare(b[0]))
    .map(([label]) => label)
    .slice(0, 8);

  return {
    status: modelsList.length > 0 ? 'verified' : 'unverified',
    verifiedAtMs,
    source,
    families,
    models: modelsList.slice(0, 24),
    inferredTierHint: modelsList.length > 0 ? null : inferredTierHint
  };
}

function detectAccountSuspendedSignal(input) {
  if (!input) return null;
  if (typeof input === 'string') {
    const s = input.trim();
    if (!s) return null;
    if (/(?:account[_\s-]?suspended|tos[_\s-]?violation|account[_\s-]?disabled|terms\s+of\s+service\s+violation|violation\s+of\s+terms\s+of\s+service|service\s+has\s+been\s+disabled\s+in\s+this\s+account|your\s+account\s+(?:has\s+been\s+)?(?:suspended|disabled)|账号已被停用|帳號已被停用|违反服务条款|違反服務條款)/i.test(s)) {
      return { suspended: true, reason: s.slice(0, 200) };
    }
    return null;
  }
  if (typeof input === 'object') {
    const us = input.userStatus && typeof input.userStatus === 'object' ? input.userStatus : input;
    if (us.suspended === true || us.isSuspended === true || us.accountSuspended === true || us.tosSuspended === true) {
      return {
        suspended: true,
        reason: String(us.suspendedReason || us.disabledReason || us.suspensionMessage || 'ACCOUNT_SUSPENDED').slice(0, 200)
      };
    }
    const statusStr = String(us.accountStatus || us.status || us.code || us.errorCode || '').trim().toUpperCase();
    if (['ACCOUNT_SUSPENDED', 'TOS_VIOLATION', 'USER_DISABLED', 'ACCOUNT_DISABLED', 'SUSPENDED'].includes(statusStr)) {
      return {
        suspended: true,
        reason: String(us.suspendedReason || us.error || statusStr).slice(0, 200)
      };
    }
    const textHit = detectAccountSuspendedSignal(us.error || us.message || us.detail || '');
    if (textHit) return textHit;
  }
  return null;
}

const CALLBACK_PORT_START = 11451;
const CALLBACK_PORT_RANGE = 80;

const AUTO_SWITCH_QUOTA_TARGETS = Object.freeze([
  Object.freeze({ targetKey: 'shared_gemini_main:5h', poolKey: 'shared_gemini_main', windowKey: '5h' }),
  Object.freeze({ targetKey: 'shared_gemini_main:7d', poolKey: 'shared_gemini_main', windowKey: '7d' }),
  Object.freeze({ targetKey: 'shared_gemini_helium:5h', poolKey: 'shared_gemini_helium', windowKey: '5h' }),
  Object.freeze({ targetKey: 'shared_gemini_helium:7d', poolKey: 'shared_gemini_helium', windowKey: '7d' }),
  Object.freeze({ targetKey: 'shared_3p_pool:5h', poolKey: 'shared_3p_pool', windowKey: '5h' }),
  Object.freeze({ targetKey: 'shared_3p_pool:7d', poolKey: 'shared_3p_pool', windowKey: '7d' })
]);
const AUTO_SWITCH_WEBHOOK_POOL_TITLES = Object.freeze({
  shared_3p_pool: 'Claude / GPT',
  shared_gemini_main: 'Gemini',
  shared_gemini_helium: 'Gemini Helium',
  shared_gemini_carbon: 'Gemini Carbon'
});
function formatWebhookPoolLabel(metric) {
  if (!metric) return null;
  const baseTitle = AUTO_SWITCH_WEBHOOK_POOL_TITLES[metric.poolKey]
    || metric.poolTitle
    || metric.poolKey
    || 'Quota';
  const winStr = (metric.windowKey === 'weekly' || metric.windowKey === '7d') ? '7D' : '5H';
  return `${baseTitle} ${winStr}`;
}
const AUTO_SWITCH_TARGET_ORDER = Object.freeze(AUTO_SWITCH_QUOTA_TARGETS.map(t => t.targetKey));
const AUTO_SWITCH_FLOAT_EPS = 1e-9;
const AUTO_SWITCH_DYNAMIC_POOL_KEY_RE = /^[a-z0-9][a-z0-9_.-]{1,63}$/i;
const AUTO_SWITCH_EXCLUDED_POOL_KEYS = Object.freeze(new Set([
  'unknown',
  'default',
  'all',
  'none',
  'enterprise',
  'payg',
  'unlimited'
]));
const AUTO_SWITCH_EXCLUDED_POOL_RE = /(?:^|[_.-])(enterprise|payg|unlimited|unbucketed|pseudo|no[_-]?bucket|no[_-]?limit|team[_-]?(?:standard|premium)|credit[_-]?pool)(?:$|[_.-])/i;
const AUTO_SWITCH_TRANSIENT_SKIP_REASONS = Object.freeze(new Set([
  'concurrent_in_flight',
  'switch_lock_busy',
  'restart_pending',
  'user_cancelled_restart',
  'generation_in_progress',
  'pre_commit_deferred',
  'pre_restart_aborted'
]));

function normalizeAutoSwitchWindowKey(windowKey) {
  const rawWk = String(windowKey || '').trim().toLowerCase();
  if (
    rawWk === '5h'
    || rawWk === 'five_hour'
    || rawWk === 'five-hour'
    || rawWk === 'five_hours'
    || rawWk === '5hour'
    || rawWk === '5_hour'
    || rawWk === '5_hours'
    || rawWk === 'quota_5h'
  ) {
    return '5h';
  }
  if (
    rawWk === '7d'
    || rawWk === 'weekly'
    || rawWk === 'week'
    || rawWk === '7day'
    || rawWk === '7days'
    || rawWk === '7_day'
    || rawWk === '7_days'
    || rawWk === '7-day'
    || rawWk === 'seven_day'
    || rawWk === 'seven_days'
    || rawWk === 'quota_weekly'
    || rawWk === 'quota_7d'
  ) {
    return '7d';
  }
  return rawWk;
}

function isAllowedDynamicAutoSwitchPoolKey(poolKey) {
  const pk = String(poolKey || '').trim();
  if (!pk || !AUTO_SWITCH_DYNAMIC_POOL_KEY_RE.test(pk)) return false;
  const low = pk.toLowerCase();
  if (AUTO_SWITCH_EXCLUDED_POOL_KEYS.has(low)) return false;
  if (AUTO_SWITCH_EXCLUDED_POOL_RE.test(low)) return false;
  return true;
}

function validateAutoSwitchQuotaTarget(poolKey, windowKey) {
  const pk = String(poolKey || '').trim();
  const wk = normalizeAutoSwitchWindowKey(windowKey);
  const matched = AUTO_SWITCH_QUOTA_TARGETS.find(t => t.poolKey === pk && t.windowKey === wk);
  if (matched) {
    return { valid: true, targetKey: matched.targetKey, poolKey: matched.poolKey, windowKey: matched.windowKey };
  }
  if ((wk === '5h' || wk === '7d') && isAllowedDynamicAutoSwitchPoolKey(pk)) {
    return { valid: true, targetKey: `${pk}:${wk}`, poolKey: pk, windowKey: wk, dynamic: true };
  }
  return { valid: false, targetKey: '', poolKey: pk, windowKey: wk, reason: 'legacy_rule_needs_migration' };
}

function normalizeAutoSwitchTargets(rawTargets, fallbackPoolKey, fallbackWindowKey) {
  const builtinSet = new Set();
  const dynamicList = [];
  const dynamicSeen = new Set();
  if (Array.isArray(rawTargets)) {
    for (const item of rawTargets) {
      let pk = '';
      let wk = '';
      if (typeof item === 'string') {
        const clean = item.trim();
        const sep = clean.indexOf(':');
        if (sep > 0) {
          pk = clean.slice(0, sep).trim();
          wk = clean.slice(sep + 1).trim().toLowerCase();
        }
      } else if (item && typeof item === 'object') {
        if (typeof item.targetKey === 'string' && item.targetKey.includes(':')) {
          const clean = item.targetKey.trim();
          const sep = clean.indexOf(':');
          pk = clean.slice(0, sep).trim();
          wk = clean.slice(sep + 1).trim().toLowerCase();
        } else {
          pk = String(item.poolKey || '').trim();
          wk = String(item.windowKey || '').trim().toLowerCase();
        }
      }
      const checked = validateAutoSwitchQuotaTarget(pk, wk);
      if (!checked.valid) continue;
      if (AUTO_SWITCH_TARGET_ORDER.includes(checked.targetKey)) {
        builtinSet.add(checked.targetKey);
      } else {
        const dedupeKey = checked.targetKey.toLowerCase();
        if (!dynamicSeen.has(dedupeKey)) {
          dynamicSeen.add(dedupeKey);
          dynamicList.push(checked.targetKey);
        }
      }
    }
    return [
      ...AUTO_SWITCH_TARGET_ORDER.filter(k => builtinSet.has(k)),
      ...dynamicList
    ];
  }
  const legacy = validateAutoSwitchQuotaTarget(fallbackPoolKey, fallbackWindowKey);
  return legacy.valid ? [legacy.targetKey] : [];
}

function parseAutoSwitchTargetKey(targetKey) {
  const clean = String(targetKey || '').trim();
  const sep = clean.indexOf(':');
  if (sep <= 0) return null;
  const checked = validateAutoSwitchQuotaTarget(clean.slice(0, sep), clean.slice(sep + 1));
  return checked.valid ? { targetKey: checked.targetKey, poolKey: checked.poolKey, windowKey: checked.windowKey } : null;
}

function buildAutoSwitchRuleSignature(cfg = {}) {
  const targets = normalizeAutoSwitchTargets(cfg?.targets, cfg?.poolKey, cfg?.windowKey);
  const first = targets.length ? parseAutoSwitchTargetKey(targets[0]) : null;
  return JSON.stringify({
    targets,
    poolKey: first ? first.poolKey : String(cfg?.poolKey || '').trim(),
    windowKey: first ? first.windowKey : String(cfg?.windowKey || '').trim().toLowerCase(),
    metricMode: String(cfg?.metricMode || 'remaining_pct'),
    thresholdPct: cfg?.thresholdPct ?? null,
    autoRestartClient: cfg?.autoRestartClient !== false,
    candidates: Array.isArray(cfg?.candidates)
      ? cfg.candidates.map(e => String(e || '').trim().toLowerCase()).filter(Boolean)
      : []
  });
}

function describeAutoSwitchRestartBlockedReason(reason, meta = {}) {
  const r = String(reason || '').trim();
  if (r === 'live_mode_cannot_auto_restart') {
    return {
      reason: r,
      title: '未运行免改盘常驻守护进程，无法自动重启客户端',
      guidance: '当前在免改盘模式下未检测到运行中的 watch --persistent 守护进程，请手动重启客户端或先运行守护命令开启受控自动重启。',
      commandHint: 'node cli.js watch --persistent'
    };
  }
  if (r === 'generation_in_progress') {
    return {
      reason: r,
      title: '当前正在生成回答，已延后切号与重启',
      guidance: '为避免中断当前生成内容，已延后自动切号，待本次回答结束后将自动继续。',
      commandHint: ''
    };
  }
  if (r === 'unsaved_draft_present') {
    const isComposer = meta?.draftKind === 'composer' || meta?.hasComposerDraft === true;
    return {
      reason: r,
      title: isComposer ? '聊天输入框存在未发送草稿，已延后切号与重启' : '检测到未发送草稿或未保存规则，已延后切号与重启',
      guidance: isComposer ? '请先发送或清空聊天输入框内容，清空后将自动继续切号与重启。' : '请先发送/清空输入框草稿并保存切号规则，随后将自动继续。',
      commandHint: ''
    };
  }
  if (r === 'multi_window_open') {
    const cnt = Number.isFinite(Number(meta?.openWindowCount)) && Number(meta.openWindowCount) > 1
      ? Number(meta.openWindowCount)
      : null;
    return {
      reason: r,
      title: cnt ? `当前打开了 ${cnt} 个客户端窗口，已延后自动重启` : '当前打开了多个客户端窗口，已延后自动重启',
      guidance: '为避免多窗口状态丢失，请关闭多余窗口仅保留一个窗口后，切号与自动重启将自动继续。',
      commandHint: ''
    };
  }
  if (r === 'auto_restart_disabled_by_user') {
    return {
      reason: r,
      title: '已关闭「切号后自动重启客户端」开关',
      guidance: '新账号凭据已写入，请手动完全退出并重新打开 Antigravity 客户端生效，或在切号设置中重新开启自动重启开关。',
      commandHint: ''
    };
  }
  return {
    reason: r || 'client_restart_requires_idle_window',
    title: '当前窗口不满足自动重启安全条件，已延后重启',
    guidance: '请确保仅保留单个空闲窗口并无正在生成的回答，或手动重启客户端生效。',
    commandHint: ''
  };
}

const DEFAULT_AUTO_SWITCH_CONFIG = Object.freeze({
  enabled: false,
  metricMode: 'remaining_pct',
  poolKey: 'shared_gemini_main',
  windowKey: '5h',
  targets: Object.freeze(['shared_gemini_main:5h']),
  autoRestartClient: true,
  thresholdPct: 10,
  debounceSec: 15,
  cooldownSec: 180,
  waitUntilIdle: true,
  strategy: 'highest_quota',
  candidates: []
});

const DEFAULT_KEEPALIVE_CONFIG = Object.freeze({
  enabled: false,
  experimentApproved: false,
  targetAccountEmail: null,
  targetSessionId: null,
  targetModelId: null,
  intervalSec: 240,
  maxDurationMin: 30,
  maxRequests: 6
});

const SOURCE_ATTRIBUTION_CAPABILITIES = Object.freeze({
  desktop: {
    source: 'desktop',
    label: 'Antigravity Desktop',
    canIdentifyHistoricalEmail: false,
    canIdentifyLiveSession: true,
    evidence: '本地 .pb/.pbtxt 对话文件不含邮箱；实时会话可依据已确认生效的 GetUserStatus 邮箱归属，早于登录记录的旧历史归入未归属。'
  },
  cli: {
    source: 'cli',
    label: 'Antigravity CLI',
    canIdentifyHistoricalEmail: false,
    canIdentifyLiveSession: true,
    evidence: '~/.gemini/antigravity-cli 会话日志与 .db 不含邮箱；仅当采集时捕获对应账号归属或带明确账户标记时归属当前账号，无依据旧历史独立保留。'
  },
  agent: {
    source: 'agent',
    label: 'Subagent / Agent',
    canIdentifyHistoricalEmail: false,
    canIdentifyLiveSession: true,
    evidence: '子代理经 parentCascadeId / subagent 描述继承父会话账号归属；若父会话未归属，子代理同样保持未归属。'
  },
  ide: {
    source: 'ide',
    label: 'Antigravity IDE',
    canIdentifyHistoricalEmail: false,
    canIdentifyLiveSession: false,
    evidence: 'IDE globalStorage/state.vscdb 仅记录当前桌面实例 userStatus，旧对话文件不含历史账号标签；旧 IDE 历史一律保留为未归属。'
  }
});

const ELV52_PROTOCOL_EVIDENCE = Object.freeze({
  checkedVersion: '2.32.1',
  rpcCountChecked: 375,
  hasServerTtlRpc: false,
  hasKeepaliveEndpoint: false,
  hasCacheWriteField: false,
  hasCacheTtlField: false,
  modelUsageFields: ['inputTokens', 'cacheReadTokens', 'outputTokens', 'responseOutputTokens', 'thinkingOutputTokens', 'model'],
  conclusion: '在已检查的 Antigravity 2.32.1 语言服务 375 个 RPC 和响应中，未发现明确的 Prompt Cache 续期或 TTL 接口，响应亦未见 cacheWriteTokens 或 cacheTtl；因此不展示虚构到期倒计时，缓存保活保持待验证/默认关闭。',
  minimalExperimentPlan: {
    id: 'elv52-ab-v1',
    requiresMaintainerApproval: true,
    isolationMode: 'dedicated_session_pair',
    targetModel: 'Gemini 4 Hydrogen (High)',
    totalRequestsPlanned: 5,
    prefixDesign: '完全一致的静态长前置上下文（约 20K tokens 中英文只读文本，禁用工具调用），两组各新建独立隔离会话并在相近时段顺序对比，以排除时间与前缀差异干扰。',
    groupA: '对照组（2 次请求，无保活）：t=0 分钟发送约 20K 前缀 + 第 1 问，静置至 t=6 分钟发送同前缀第 2 问，采集每次真实 cacheReadTokens、inputTokens、outputTokens 与剩余额度百分比变化。',
    groupB: '实验组（3 次请求，含 1 次保活）：t=0 分钟发送完全相同 20K 前缀 + 第 1 问，t=4 分钟向该独立测试会话发送 1 次极短纯文本心跳（仅 "ok"，禁用工具调用），t=6 分钟发送同前缀第 2 问，采集全部 3 次实际用量。',
    budgetAndLimits: {
      totalRequestsPlanned: 5,
      extraRequestsPerRun: 1,
      intervalSec: 240,
      maxDurationMin: 10,
      maxRequests: 2,
      estimatedTotalInputTokens: '冷启动约 20K×2（对照组、实验组首轮）；后续轮次若命中前缀则主要计入 cacheReadTokens，未命中则额外重读约 20K/轮',
      estimatedTotalOutputTokens: '总计约 60~150 output tokens（其中第 4 分钟心跳响应 <= 10 tokens）',
      stopConditions: [
        '两组各自完成第 2 轮提问（合计 5 次请求）即结束',
        '遭遇 429 限流、服务端异常或剩余额度出现非预期大幅下降立即中止',
        '发生账号切换、窗口退出或到达 maxRequests/maxDurationMin 上限立即停止',
        '检测到工具触发或前缀/模型与对照组不一致立即作废并终止'
      ]
    },
    verificationAndControl: '每次请求直接从本机真实步骤账本逐条采集 cache_read_tokens / input_tokens / output_tokens；严格固定同一模型、相同静态前缀及相邻时间窗口以排除时间与前缀差异。',
    abortRules: '任何真实额外模型请求必须先由维护者确认本实验方案后再放行，不得向用户日常对话中插入测试消息。'
  }
});

function normalizeEmail(email) {
  const s = typeof email === 'string' ? email.trim().toLowerCase() : '';
  return s && s.includes('@') ? s : '';
}

const ALLOWED_ACCOUNT_NOTE_TAGS = new Set(['', 'primary', 'backup', 'temp', 'work']);

function sanitizeAccountNoteText(rawNote) {
  if (rawNote === null || rawNote === undefined) return '';
  const cleaned = String(rawNote)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\x00-\x1F\x7F]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  return Array.from(cleaned).slice(0, 48).join('').trim();
}

function sanitizeAccountNoteTag(rawTag) {
  const clean = String(rawTag ?? '').trim().toLowerCase();
  return ALLOWED_ACCOUNT_NOTE_TAGS.has(clean) ? clean : '';
}

function parseAccountNoteUpdatedAtMs(rawVal) {
  if (rawVal === null || rawVal === undefined || rawVal === '' || typeof rawVal === 'boolean') return null;
  const n = Number(rawVal);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function buildAccountScopeKey(emailOrId) {
  const raw = typeof emailOrId === 'string' ? emailOrId.trim().toLowerCase() : '';
  if (!raw) return 'unattributed';
  return 'acct_' + crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16);
}

function maskEmail(email) {
  const clean = normalizeEmail(email);
  if (!clean) return '';
  const [local, domain] = clean.split('@');
  if (!domain) return clean;
  if (local.length <= 2) return `${local[0] || '*'}*@${domain}`;
  if (local.length <= 5) return `${local.slice(0, 2)}***@${domain}`;
  return `${local.slice(0, 2)}***${local.slice(-2)}@${domain}`;
}

const NON_LIVE_QUOTA_FRESHNESS_SET = new Set([
  'auto_quota_gated_cache',
  'collector_ttl_cache',
  'backoff_cached',
  'host_cache_fallback',
  'stale_discarded',
  'error_fallback',
  'unverified_identity',
  'account_mismatch'
]);

function isNonLiveQuotaCacheResult(res) {
  if (!res || typeof res !== 'object') return false;
  if (
    res.fromCacheOnly === true
    || res.cacheHit === true
    || res.backoffActive === true
    || res.staleDiscarded === true
    || res.forceRefreshFallback === true
    || res.accountIdentityMismatch === true
    || res.identityVerified === false
  ) {
    return true;
  }
  const freshness = typeof res.dataFreshness === 'string' ? res.dataFreshness.trim() : '';
  return Boolean(freshness && NON_LIVE_QUOTA_FRESHNESS_SET.has(freshness));
}

function deriveTrustedAutoSwitchQuotaContext({ res = null, raw = null, activeEmail = null, nowMs = Date.now(), maxAgeMs = 120000, maxFutureSkewMs = 5000 } = {}) {
  if (!res) {
    return {
      trusted: false,
      syncState: 'error',
      reason: 'quota_snapshot_unavailable'
    };
  }
  if (res.staleDiscarded === true || res.dataFreshness === 'stale_discarded') {
    return {
      trusted: false,
      syncState: 'stale_discarded',
      reason: res.discardedReason || 'quota_snapshot_stale_discarded'
    };
  }
  if (
    res.forceRefreshFallback === true ||
    res.dataFreshness === 'host_cache_fallback' ||
    res.errorKind === 'force_refresh_unsupported' ||
    (res.forceRefreshSent === true && res.forceRefreshApplied === false && !res.error)
  ) {
    return {
      trusted: false,
      syncState: 'host_cache_fallback',
      reason: 'quota_host_cache_fallback'
    };
  }
  if (res.fromCacheOnly === true || res.dataFreshness === 'auto_quota_gated_cache') {
    return {
      trusted: false,
      syncState: 'cached_only',
      reason: 'quota_auto_gate_cached'
    };
  }
  if (res.backoffActive === true || res.dataFreshness === 'backoff_cached') {
    return {
      trusted: false,
      syncState: 'backoff_cached',
      reason: 'quota_backoff_cached'
    };
  }
  if (res.accountIdentityMismatch === true || res.errorKind === 'account_mismatch') {
    return {
      trusted: false,
      syncState: 'account_mismatch',
      reason: 'quota_snapshot_account_mismatch'
    };
  }
  if (res.identityVerified === false || res.errorKind === 'unverified_account') {
    return {
      trusted: false,
      syncState: 'unverified_account',
      reason: 'quota_snapshot_unverified_identity'
    };
  }
  if (res.ok !== true || res.error || !res.snapshot) {
    const rawState = String(res?.snapshot?.syncState || res?.syncState || 'error');
    return {
      trusted: false,
      syncState: rawState === 'fresh' ? 'error' : rawState,
      reason: res?.error || 'quota_snapshot_unavailable'
    };
  }
  const snapSyncState = String(res.snapshot.syncState || res.syncState || 'unknown');
  if (snapSyncState !== 'fresh') {
    return {
      trusted: false,
      syncState: snapSyncState,
      reason: `quota_state_${snapSyncState}`
    };
  }
  const normActive = normalizeEmail(activeEmail || '');
  const snapEmail = normalizeEmail(
    res.email || res.snapshot.email || raw?.planStatus?.email || raw?.userStatus?.email || raw?.email || ''
  );
  if (!snapEmail) {
    return {
      trusted: false,
      syncState: 'unverified_account',
      reason: 'quota_snapshot_missing_account',
      activeEmail: normActive || null
    };
  }
  if (normActive && normActive !== snapEmail) {
    return {
      trusted: false,
      syncState: 'account_mismatch',
      reason: 'quota_snapshot_account_mismatch',
      snapEmail,
      activeEmail: normActive
    };
  }
  const parseStrictMs = (raw) => {
    if (raw === null || raw === undefined || typeof raw === 'boolean' || raw === '') return NaN;
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) return NaN;
    return (n > 1e9 && n < 1e11) ? n * 1000 : n;
  };
  const parseStrictNonNegMs = (raw, fallback) => {
    if (raw === null || raw === undefined || typeof raw === 'boolean' || raw === '') return fallback;
    const n = Number(raw);
    return (Number.isFinite(n) && n >= 0) ? n : fallback;
  };
  const refNow = Number.isFinite(parseStrictMs(nowMs)) ? parseStrictMs(nowMs) : Date.now();
  let snapTs = 0;
  for (const cand of [res.snapshot.updatedAtMs, res.updatedAtMs, res.snapshot.fetchedAtMs, res.fetchedAtMs]) {
    const parsedTs = parseStrictMs(cand);
    if (Number.isFinite(parsedTs) && parsedTs > 0) {
      snapTs = parsedTs;
      break;
    }
  }
  if (!Number.isFinite(snapTs) || snapTs <= 0) {
    return {
      trusted: false,
      syncState: 'untrusted_timestamp',
      reason: 'quota_snapshot_missing_timestamp',
      email: snapEmail
    };
  }
  const futureLimit = parseStrictNonNegMs(maxFutureSkewMs, 5000);
  if (snapTs > refNow + futureLimit) {
    return {
      trusted: false,
      syncState: 'untrusted_timestamp',
      reason: 'quota_snapshot_future_timestamp',
      skewMs: snapTs - refNow,
      email: snapEmail
    };
  }
  const maxAgeLimit = parseStrictNonNegMs(maxAgeMs, null);
  if (maxAgeLimit !== null && (refNow - snapTs) > maxAgeLimit) {
    return {
      trusted: false,
      syncState: 'stale',
      reason: 'quota_state_stale',
      ageMs: refNow - snapTs,
      email: snapEmail
    };
  }
  return {
    trusted: true,
    syncState: 'fresh',
    reason: null,
    email: snapEmail,
    snapTs
  };
}

function parseAcctFiniteNum(raw) {
  if (raw === null || raw === undefined || typeof raw === 'boolean') return null;
  if (typeof raw === 'string' && !raw.trim()) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function parseAcctPosMs(raw) {
  const n = parseAcctFiniteNum(raw);
  if (n === null || n <= 0) return null;
  return (n > 1e9 && n < 1e11) ? Math.round(n * 1000) : Math.round(n);
}

function resolveAcctNowMs(rawNowMs, fallbackMs) {
  const parsed = parseAcctPosMs(rawNowMs);
  if (parsed !== null) return parsed;
  if (typeof fallbackMs === 'function') return fallbackMs();
  const fb = parseAcctPosMs(fallbackMs);
  return fb !== null ? fb : Date.now();
}

function redactAccountDiagnosticEntry(entry = {}) {
  const cleanMsg = sanitizeDiagnosticErrorText(entry.message || entry.error || '');
  let cleanProxy = null;
  if (entry.proxyEndpoint) {
    cleanProxy = redactProxyUrl(String(entry.proxyEndpoint)) || null;
  }
  const httpStatusNum = parseAcctFiniteNum(entry.httpStatus);
  return {
    at: entry.at || new Date().toISOString(),
    action: String(entry.action || 'oauth'),
    stage: String(entry.stage || 'unknown'),
    targetHost: entry.targetHost ? String(entry.targetHost).split(/[/?#]/)[0] : null,
    proxySource: entry.proxySource || 'direct',
    proxyProtocol: entry.proxyProtocol || 'direct',
    proxyEndpoint: cleanProxy,
    httpStatus: httpStatusNum !== null && httpStatusNum > 0 ? Math.trunc(httpStatusNum) : null,
    errorCode: entry.errorCode ? String(entry.errorCode) : null,
    ok: Boolean(entry.ok),
    message: cleanMsg.slice(0, 300)
  };
}

function appendAccountDiagnostic(stateDir, entry = {}) {
  const clean = redactAccountDiagnosticEntry(entry);
  if (!stateDir) return clean;
  try {
    ensureDir(stateDir);
    const diagPath = path.join(stateDir, 'oauth_diagnostics.jsonl');
    fs.appendFileSync(diagPath, JSON.stringify(clean) + '\n', 'utf8');
  } catch { }
  return clean;
}

function deriveAccountSessionsFromStore(store) {
  const existing = Array.isArray(store?.accountSessions) ? store.accountSessions.filter(Boolean) : [];
  if (existing.length > 0) return existing;
  const intervals = Array.isArray(store?.quotaIntervals) ? store.quotaIntervals : [];
  if (!intervals.length) return [];

  const isFinitePositiveMs = (v) => v !== null && v !== undefined && v !== '' && typeof v !== 'boolean' && Number.isFinite(Number(v)) && Number(v) > 0;
  const sorted = intervals
    .filter(iv => iv && iv.email && isFinitePositiveMs(iv.startAtMs) && isFinitePositiveMs(iv.endAtMs) && Number(iv.endAtMs) >= Number(iv.startAtMs))
    .slice()
    .sort((a, b) => Number(a.startAtMs) - Number(b.startAtMs));

  const sessions = [];
  for (const iv of sorted) {
    const email = normalizeEmail(iv.email);
    if (!email) continue;
    const sMs = Number(iv.startAtMs);
    const eMs = Math.max(sMs, Number(iv.endAtMs));
    const scopeKey = buildAccountScopeKey(email);
    const last = sessions[sessions.length - 1];
    if (last && last.email === email && sMs - last.lastVerifiedAtMs <= 30 * 60 * 1000) {
      last.startAtMs = Math.min(last.startAtMs, sMs);
      last.lastVerifiedAtMs = Math.max(last.lastVerifiedAtMs, eMs);
      last.endAtMs = last.lastVerifiedAtMs;
    } else {
      if (last && last.endAtMs == null) last.endAtMs = last.lastVerifiedAtMs;
      sessions.push({
        email,
        accountScopeKey: scopeKey,
        source: 'desktop',
        startAtMs: sMs,
        lastVerifiedAtMs: eMs,
        endAtMs: eMs,
        evidence: 'quota_intervals_derived'
      });
    }
  }
  const activeEmail = normalizeEmail(store?.activeAccountEmail || '');
  const lastSess = sessions[sessions.length - 1];
  if (lastSess && activeEmail && lastSess.email === activeEmail) {
    lastSess.endAtMs = null;
  }
  return sessions;
}

function recordVerifiedAccountSession(store, { email, nowMs = Date.now(), source = 'desktop', evidence = 'host_user_status', forceNew = false } = {}) {
  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail || !store || typeof store !== 'object') return null;
  if (!Array.isArray(store.accountSessions)) {
    store.accountSessions = deriveAccountSessionsFromStore(store);
  }
  const ts = (nowMs !== null && nowMs !== undefined && nowMs !== '' && typeof nowMs !== 'boolean' && Number.isFinite(Number(nowMs)) && Number(nowMs) > 0)
    ? Number(nowMs)
    : Date.now();
  const scopeKey = buildAccountScopeKey(cleanEmail);
  const sessions = store.accountSessions;
  const last = sessions[sessions.length - 1];

  const normSource = String(source || 'desktop');
  if (
    !forceNew &&
    last &&
    normalizeEmail(last.email) === cleanEmail &&
    last.endAtMs == null &&
    String(last.source || 'desktop') === normSource
  ) {
    last.lastVerifiedAtMs = Math.max(Number(last.lastVerifiedAtMs) || last.startAtMs || ts, ts);
    return last;
  }
  if (last && last.endAtMs == null) {
    last.endAtMs = Math.max(last.startAtMs, Math.min(last.lastVerifiedAtMs || ts, ts));
  }
  const nextSess = {
    email: cleanEmail,
    accountScopeKey: scopeKey,
    source: normSource,
    startAtMs: ts,
    lastVerifiedAtMs: ts,
    endAtMs: null,
    evidence
  };
  sessions.push(nextSess);
  if (sessions.length > 200) {
    store.accountSessions = sessions.slice(-200);
  }
  return nextSess;
}

function closeActiveAccountSessions(store, endAtMs = Date.now()) {
  if (!store || !Array.isArray(store.accountSessions)) return;
  const ts = (endAtMs !== null && endAtMs !== undefined && endAtMs !== '' && typeof endAtMs !== 'boolean' && Number.isFinite(Number(endAtMs)) && Number(endAtMs) > 0)
    ? Number(endAtMs)
    : Date.now();
  for (const s of store.accountSessions) {
    if (s && s.endAtMs == null) {
      s.endAtMs = Math.max(s.startAtMs, Math.min(s.lastVerifiedAtMs || ts, ts));
    }
  }
}

const MAX_SAME_ACCOUNT_SESSION_GAP_MS = 12 * 60 * 60 * 1000;

function coalesceAdjacentSameAccountSessions(rawSessions = []) {
  const normalized = (Array.isArray(rawSessions) ? rawSessions : [])
    .filter(s => s && s.email && Number.isFinite(Number(s.startAtMs)))
    .map(s => {
      const sStart = Number(s.startAtMs);
      const sLast = Number.isFinite(Number(s.lastVerifiedAtMs)) ? Number(s.lastVerifiedAtMs) : sStart;
      const sEnd = s.endAtMs != null && Number.isFinite(Number(s.endAtMs)) ? Number(s.endAtMs) : null;
      return {
        ...s,
        startAtMs: sStart,
        lastVerifiedAtMs: Math.max(sLast, sStart),
        endAtMs: sEnd,
        _emailNorm: normalizeEmail(s.email),
        _sourceNorm: String(s.source || 'desktop').trim().toLowerCase() || 'desktop'
      };
    })
    .filter(s => Boolean(s._emailNorm))
    .sort((a, b) => a.startAtMs - b.startAtMs);

  const hasInterveningOtherEmail = (emailNorm, spanStart, spanEnd) => {
    for (const other of normalized) {
      if (other._emailNorm === emailNorm) continue;
      const oEnd = other.endAtMs != null ? other.endAtMs : Math.max(other.lastVerifiedAtMs, other.startAtMs);
      if (other.startAtMs <= spanEnd && oEnd >= spanStart) return true;
    }
    return false;
  };

  const merged = [];
  for (const seg of normalized) {
    const prev = merged[merged.length - 1];
    if (prev) {
      const prevEnd = prev.endAtMs != null ? prev.endAtMs : Math.max(prev.lastVerifiedAtMs, prev.startAtMs);
      const segEnd = seg.endAtMs != null ? seg.endAtMs : Math.max(seg.lastVerifiedAtMs, seg.startAtMs);
      const gapMs = seg.startAtMs - prevEnd;
      const prevEv = String(prev.evidence || '');
      const segEv = String(seg.evidence || '');
      if (
        prev._emailNorm === seg._emailNorm &&
        prev._sourceNorm === seg._sourceNorm &&
        prevEv !== 'explicit_logout' &&
        segEv !== 'account_switch' &&
        seg.startAtMs >= prev.startAtMs &&
        gapMs <= MAX_SAME_ACCOUNT_SESSION_GAP_MS &&
        !hasInterveningOtherEmail(prev._emailNorm, prev.startAtMs, Math.max(prevEnd, segEnd))
      ) {
        prev.lastVerifiedAtMs = Math.max(prev.lastVerifiedAtMs, seg.lastVerifiedAtMs, prevEnd, segEnd);
        prev.endAtMs = seg.endAtMs == null ? null : (prev.endAtMs == null ? seg.endAtMs : Math.max(prev.endAtMs, seg.endAtMs));
        if (seg.evidence) prev.evidence = seg.evidence;
        continue;
      }
    }
    merged.push({ ...seg });
  }
  return merged;
}

function resolveAccountForTimestamp({ reqStartMs, reqEndMs, source = 'desktop', accountSessions = [] } = {}) {
  const normSource = String(source || 'desktop').toLowerCase();
  if (normSource === 'ide') {
    return { accountScopeKey: null, email: null, confidence: 'unattributed', unattributedReason: 'unverified_source_ide' };
  }
  const start = parseAcctPosMs(reqStartMs);
  const parsedEnd = parseAcctPosMs(reqEndMs);
  const end = parsedEnd !== null ? parsedEnd : start;
  if (start === null || end === null) {
    return { accountScopeKey: null, email: null, confidence: 'unattributed', unattributedReason: 'missing_request_timestamp' };
  }
  const rStart = Math.min(start, end);
  const rEnd = Math.max(start, end);
  const sessions = coalesceAdjacentSameAccountSessions(accountSessions);
  if (!sessions.length) {
    return { accountScopeKey: null, email: null, confidence: 'unattributed', unattributedReason: 'before_account_tracking' };
  }

  let earliestStart = Infinity;
  const matching = [];
  for (const s of sessions) {
    if (s.startAtMs < earliestStart) earliestStart = s.startAtMs;
    const winStart = s.startAtMs - 5000;
    const winEnd = s.endAtMs != null ? (s.endAtMs + 5000) : (Math.max(s.lastVerifiedAtMs || s.startAtMs, s.startAtMs) + 180000);
    if (rStart >= winStart && rEnd <= winEnd) {
      matching.push(s);
    }
  }

  if (matching.length === 1) {
    return {
      accountScopeKey: matching[0].accountScopeKey || buildAccountScopeKey(matching[0].email),
      email: normalizeEmail(matching[0].email),
      confidence: 'verified_session_window',
      attributionSource: 'host_user_status_window'
    };
  }
  if (matching.length > 1) {
    const distinctEmails = new Set(matching.map(m => normalizeEmail(m.email)));
    if (distinctEmails.size === 1) {
      const m = matching[0];
      return {
        accountScopeKey: m.accountScopeKey || buildAccountScopeKey(m.email),
        email: normalizeEmail(m.email),
        confidence: 'verified_session_window',
        attributionSource: 'host_user_status_window'
      };
    }
    return { accountScopeKey: null, email: null, confidence: 'unattributed', unattributedReason: 'cross_switch_boundary' };
  }

  const touched = sessions.filter(s => {
    const winStart = s.startAtMs - 5000;
    const winEnd = s.endAtMs != null ? (s.endAtMs + 5000) : (Math.max(s.lastVerifiedAtMs || s.startAtMs, s.startAtMs) + 180000);
    return rEnd >= winStart && rStart <= winEnd;
  });
  if (touched.length > 0) {
    return { accountScopeKey: null, email: null, confidence: 'unattributed', unattributedReason: 'cross_switch_boundary' };
  }
  if (rEnd < earliestStart - 5000) {
    return { accountScopeKey: null, email: null, confidence: 'unattributed', unattributedReason: 'before_account_tracking' };
  }
  return { accountScopeKey: null, email: null, confidence: 'unattributed', unattributedReason: 'outside_verified_window' };
}

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath, { recursive: true });
}

const TRANSIENT_RENAME_ERROR_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const STALE_ACCOUNT_TMP_MAX_AGE_MS = 10 * 60 * 1000;
const ACCOUNT_STORE_TMP_RE = /^accounts_v1(?:\.bak)?\.json\.(\d+)\.(\d+)(?:\.[0-9a-f]{4,16})?\.tmp$/i;
const AVATAR_CACHE_TMP_RE = /^acct_[a-z0-9_-]+\.datauri\.(\d+)\.(\d+)(?:\.[0-9a-f]{4,16})?\.tmp$/i;
const GEMINI_CRED_TMP_RE = /^(?:oauth_creds|google_accounts)\.json\.(\d+)\.(\d+)(?:\.[0-9a-f]{4,16})?\.tmp$/i;
const APP_STORAGE_TMP_RE = /^app_storage\.json\.(\d+)\.(\d+)(?:\.[0-9a-f]{4,16})?\.tmp$/i;
const SENSITIVE_CRED_TMP_MAX_SCRUB_BYTES = 2 * 1024 * 1024;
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
  while (Date.now() < end) {  }
}

function isProcessAliveByPid(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

function atomicWriteTextFile(filePath, content, opts = {}) {
  ensureDir(path.dirname(filePath));
  const rand = crypto.randomBytes(4).toString('hex');
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${rand}.tmp`;
  const renameFn = typeof opts.renameSync === 'function' ? opts.renameSync : fs.renameSync;
  const unlinkFn = typeof opts.unlinkSync === 'function' ? opts.unlinkSync : fs.unlinkSync;
  const sleepFn = typeof opts.sleepSync === 'function' ? opts.sleepSync : sleepSyncBrief;
  const maxRetries = Math.max(0, Math.min(8, Number.isInteger(opts.maxRetries) ? opts.maxRetries : 5));
  const fileMode = Number.isInteger(opts.mode) && opts.mode > 0 ? opts.mode : null;
  const scrubOnFailure = Boolean(opts.scrubOnFailure || fileMode === 0o600);
  const retryDelays = [15, 30, 60, 100, 150, 200, 250, 300];

  let tmpWritten = false;
  let renamed = false;
  try {
    const writeOpts = fileMode !== null ? { encoding: 'utf8', mode: fileMode } : 'utf8';
    fs.writeFileSync(tmpPath, String(content), writeOpts);
    if (fileMode !== null && process.platform !== 'win32') {
      try { fs.chmodSync(tmpPath, fileMode); } catch { }
    }
    tmpWritten = true;
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      try {
        renameFn(tmpPath, filePath);
        renamed = true;
        return;
      } catch (err) {
        const code = String(err?.code || '');
        if (!TRANSIENT_RENAME_ERROR_CODES.has(code) || attempt >= maxRetries) {
          throw err;
        }
        sleepFn(retryDelays[attempt] || 150);
      }
    }
  } finally {
    if (tmpWritten && !renamed) {
      if (scrubOnFailure) {
        try { fs.truncateSync(tmpPath, 0); } catch { }
      }
      try { unlinkFn(tmpPath); } catch { }
    }
  }
}

function atomicWriteJson(filePath, obj, opts = {}) {
  atomicWriteTextFile(filePath, JSON.stringify(obj, null, 2), opts);
}

function cleanupStaleAccountTempFiles(stateDir, opts = {}) {
  const removed = [];
  if (!stateDir) return { removed };
  const nowMs = resolveAcctNowMs(opts.nowMs);
  const rawMaxAge = parseAcctFiniteNum(opts.maxAgeMs);
  const maxAgeMs = (rawMaxAge !== null && rawMaxAge >= 0) ? rawMaxAge : STALE_ACCOUNT_TMP_MAX_AGE_MS;
  const isAliveFn = typeof opts.isPidAlive === 'function' ? opts.isPidAlive : isProcessAliveByPid;

  const sweepOneDir = (dir, pattern, { scrubSensitive = false } = {}) => {
    if (!dir) return;
    let dirStat = null;
    try {
      dirStat = fs.lstatSync(dir);
    } catch {
      return;
    }
    if (!dirStat.isDirectory() || dirStat.isSymbolicLink()) return;
    let names = [];
    try { names = fs.readdirSync(dir); } catch { return; }
    for (const name of names) {
      const m = pattern.exec(name);
      if (!m) continue;
      const pid = Number(m[1]);
      if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) continue;
      if (isAliveFn(pid)) continue;
      const fullPath = path.join(dir, name);
      try {
        const st = fs.lstatSync(fullPath);
        if (!st.isFile() || st.isSymbolicLink()) continue;
        if (nowMs - st.mtimeMs <= maxAgeMs) continue;
        if (scrubSensitive && st.size > 0 && st.size <= SENSITIVE_CRED_TMP_MAX_SCRUB_BYTES) {
          try { fs.truncateSync(fullPath, 0); } catch { }
        }
        fs.unlinkSync(fullPath);
        removed.push(fullPath);
      } catch { }
    }
  };

  sweepOneDir(stateDir, ACCOUNT_STORE_TMP_RE, { scrubSensitive: true });
  sweepOneDir(path.join(stateDir, 'avatars'), AVATAR_CACHE_TMP_RE);
  if (typeof opts.homeDir === 'string' && opts.homeDir.trim()) {
    sweepOneDir(path.join(opts.homeDir.trim(), '.gemini'), GEMINI_CRED_TMP_RE, { scrubSensitive: true });
  }
  if (typeof opts.appDataDir === 'string' && opts.appDataDir.trim()) {
    sweepOneDir(path.join(opts.appDataDir.trim(), 'Antigravity'), APP_STORAGE_TMP_RE);
  }
  return { removed };
}

function readJsonSafe(filePath, fallback = null) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function encodeVarint(num) {
  let n = BigInt(num);
  if (n < 0n) n = BigInt.asUintN(64, n);
  const bytes = [];
  do {
    let b = Number(n & 0x7fn);
    n >>= 7n;
    if (n > 0n) b |= 0x80;
    bytes.push(b);
  } while (n > 0n);
  return Buffer.from(bytes);
}

function decodeVarint(buf, offset) {
  let result = 0n;
  let shift = 0n;
  let pos = offset;
  while (pos < buf.length) {
    const b = BigInt(buf[pos++]);
    result |= (b & 0x7fn) << shift;
    if ((b & 0x80n) === 0n) return [Number(result), pos];
    shift += 7n;
  }
  throw new Error('Protobuf varint 截断');
}

function encodeProtoFieldBytes(fieldNum, payloadBuf) {
  const tag = encodeVarint((fieldNum << 3) | 2);
  const len = encodeVarint(payloadBuf.length);
  return Buffer.concat([tag, len, payloadBuf]);
}

function encodeProtoFieldString(fieldNum, str) {
  return encodeProtoFieldBytes(fieldNum, Buffer.from(String(str || ''), 'utf8'));
}

function encodeProtoFieldVarint(fieldNum, value) {
  return Buffer.concat([encodeVarint((fieldNum << 3) | 0), encodeVarint(value)]);
}

function skipProtoField(buf, offset, wireType) {
  if (wireType === 0) return decodeVarint(buf, offset)[1];
  if (wireType === 1) return offset + 8;
  if (wireType === 2) {
    const [len, p] = decodeVarint(buf, offset);
    return p + len;
  }
  if (wireType === 5) return offset + 4;
  throw new Error(`不支持的 Protobuf wireType=${wireType}`);
}

function decodeProtoFields(buf) {
  const fields = [];
  let pos = 0;
  while (pos < buf.length) {
    const [tag, p1] = decodeVarint(buf, pos);
    pos = p1;
    const field = tag >> 3;
    const wire = tag & 7;
    if (wire === 0) {
      const [val, p2] = decodeVarint(buf, pos);
      pos = p2;
      fields.push({ field, wire, value: val });
    } else if (wire === 2) {
      const [len, p2] = decodeVarint(buf, pos);
      pos = p2;
      const bytes = buf.subarray(pos, pos + len);
      pos += len;
      fields.push({ field, wire, bytes });
    } else {
      pos = skipProtoField(buf, pos, wire);
    }
  }
  return fields;
}

function buildUnifiedOAuthTokenTopicBase64({ accessToken, refreshToken, expirySeconds, tokenType = 'Bearer', idToken = '' }) {
  const parts = [];
  if (accessToken) parts.push(encodeProtoFieldString(1, accessToken));
  if (tokenType) parts.push(encodeProtoFieldString(2, tokenType));
  if (refreshToken) parts.push(encodeProtoFieldString(3, refreshToken));
  if (Number.isFinite(Number(expirySeconds)) && Number(expirySeconds) > 0) {
    const tsBuf = Buffer.concat([
      encodeProtoFieldVarint(1, Math.floor(Number(expirySeconds))),
      encodeProtoFieldVarint(2, 0)
    ]);
    parts.push(encodeProtoFieldBytes(4, tsBuf));
  }
  if (idToken) parts.push(encodeProtoFieldString(5, idToken));

  const oauthInfoB64 = Buffer.concat(parts).toString('base64');
  const valMsg = encodeProtoFieldString(1, oauthInfoB64);
  const entryMsg = Buffer.concat([
    encodeProtoFieldString(1, 'oauthTokenInfoSentinelKey'),
    encodeProtoFieldBytes(2, valMsg)
  ]);
  return encodeProtoFieldBytes(1, entryMsg).toString('base64');
}

function parseUnifiedOAuthTokenTopicBase64(topicBase64) {
  if (!topicBase64 || typeof topicBase64 !== 'string') return null;
  try {
    const topicBuf = Buffer.from(topicBase64.trim(), 'base64');
    const entries = decodeProtoFields(topicBuf).filter(f => f.field === 1 && f.bytes);
    for (const entry of entries) {
      const eFields = decodeProtoFields(entry.bytes);
      const keyF = eFields.find(f => f.field === 1 && f.bytes);
      const valF = eFields.find(f => f.field === 2 && f.bytes);
      if (!keyF || !valF) continue;
      if (keyF.bytes.toString('utf8') !== 'oauthTokenInfoSentinelKey') continue;
      const vFields = decodeProtoFields(valF.bytes);
      const b64F = vFields.find(f => f.field === 1 && f.bytes);
      if (!b64F) continue;
      const innerBuf = Buffer.from(b64F.bytes.toString('utf8'), 'base64');
      const infoFields = decodeProtoFields(innerBuf);
      const out = { accessToken: '', tokenType: 'Bearer', refreshToken: '', expirySeconds: null, idToken: '' };
      for (const f of infoFields) {
        if (f.field === 1 && f.bytes) out.accessToken = f.bytes.toString('utf8');
        else if (f.field === 2 && f.bytes) out.tokenType = f.bytes.toString('utf8');
        else if (f.field === 3 && f.bytes) out.refreshToken = f.bytes.toString('utf8');
        else if (f.field === 4 && f.bytes) {
          const tsF = decodeProtoFields(f.bytes).find(x => x.field === 1 && typeof x.value === 'number');
          if (tsF) out.expirySeconds = tsF.value;
        } else if (f.field === 5 && f.bytes) out.idToken = f.bytes.toString('utf8');
      }
      if (out.refreshToken || out.accessToken) return out;
    }
    return null;
  } catch {
    return null;
  }
}

function buildUnifiedUserStatusTopicBase64({ email, name }) {
  const parts = [];
  if (name || email) parts.push(encodeProtoFieldString(3, name || email.split('@')[0] || 'User'));
  if (email) parts.push(encodeProtoFieldString(7, email));
  const innerB64 = Buffer.concat(parts).toString('base64');
  const valMsg = encodeProtoFieldString(1, innerB64);
  const entryMsg = Buffer.concat([
    encodeProtoFieldString(1, 'userStatusSentinelKey'),
    encodeProtoFieldBytes(2, valMsg)
  ]);
  return encodeProtoFieldBytes(1, entryMsg).toString('base64');
}

function parseUnifiedUserStatusTopicBase64(topicBase64) {
  if (!topicBase64 || typeof topicBase64 !== 'string') return null;
  try {
    const topicBuf = Buffer.from(topicBase64.trim(), 'base64');
    const entries = decodeProtoFields(topicBuf).filter(f => f.field === 1 && f.bytes);
    for (const entry of entries) {
      const eFields = decodeProtoFields(entry.bytes);
      const keyF = eFields.find(f => f.field === 1 && f.bytes);
      const valF = eFields.find(f => f.field === 2 && f.bytes);
      if (!keyF || !valF || keyF.bytes.toString('utf8') !== 'userStatusSentinelKey') continue;
      const b64F = decodeProtoFields(valF.bytes).find(f => f.field === 1 && f.bytes);
      if (!b64F) continue;
      const innerBuf = Buffer.from(b64F.bytes.toString('utf8'), 'base64');
      const uFields = decodeProtoFields(innerBuf);
      const nameF = uFields.find(f => f.field === 3 && f.bytes);
      const emailF = uFields.find(f => f.field === 7 && f.bytes);
      return {
        name: nameF ? nameF.bytes.toString('utf8') : '',
        email: emailF ? normalizeEmail(emailF.bytes.toString('utf8')) : ''
      };
    }
    return null;
  } catch {
    return null;
  }
}

function decodeJwtEmail(idToken) {
  if (!idToken || typeof idToken !== 'string') return '';
  try {
    const parts = idToken.split('.');
    if (parts.length < 2) return '';
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return normalizeEmail(payload?.email || '');
  } catch {
    return '';
  }
}

function getSqliteSyncCtor() {
  try {
    const sqliteMod = require('node:sqlite');
    if (sqliteMod?.DatabaseSync) return sqliteMod.DatabaseSync;
  } catch { }
  return null;
}

const SYSTEM_NODE_BINARY_NEGATIVE_TTL_MS = 120 * 1000;
const MAX_SYSTEM_NODE_BINARY_CACHE_ENTRIES = 32;
const _systemNodeBinaryCache = new Map();
let _customRunnerSystemNodeBinaryCaches = new WeakMap();

function getDefaultSystemNodeCandidates(platform) {
  return platform === 'win32'
    ? ['node.exe', 'node']
    : ['/usr/local/bin/node', '/opt/homebrew/bin/node', '/usr/bin/node', 'node'];
}

function isPathLikeExecutableCandidate(candidate) {
  return typeof candidate === 'string' && (path.isAbsolute(candidate) || candidate.includes('/') || candidate.includes('\\'));
}

function buildSystemNodeEnvFingerprint(platform, env, candidates) {
  const envObj = env && typeof env === 'object' ? env : process.env;
  const pathValue = platform === 'win32'
    ? String(envObj.PATH ?? envObj.Path ?? envObj.path ?? '')
    : String(envObj.PATH ?? '');
  const pathExtValue = platform === 'win32'
    ? String(envObj.PATHEXT ?? envObj.PathExt ?? '')
    : '';
  const managerHints = [
    String(envObj.NVM_BIN ?? ''),
    String(envObj.VOLTA_HOME ?? ''),
    String(envObj.FNM_MULTISHELL_PATH ?? ''),
    String(envObj.ASDF_SHIMS ?? ''),
    String(envObj.NODE_BINARY ?? '')
  ].join('\x1f');
  const candidateSig = Array.isArray(candidates) ? candidates.join('\x1f') : '';
  return `${platform}\0${pathValue}\0${pathExtValue}\0${managerHints}\0${candidateSig}`;
}

function resolveExecutableStatOnDisk(candidate, platform, env, statFn) {
  if (!candidate || typeof candidate !== 'string') return null;
  const tryStatFile = (filePath) => {
    try {
      const st = statFn(filePath);
      if (st && (typeof st.isDirectory !== 'function' || !st.isDirectory())) {
        return {
          resolvedPath: filePath,
          mtimeMs: Number.isFinite(Number(st.mtimeMs)) ? Number(st.mtimeMs) : null,
          size: Number.isFinite(Number(st.size)) ? Number(st.size) : null
        };
      }
    } catch { }
    return null;
  };

  if (isPathLikeExecutableCandidate(candidate)) {
    return tryStatFile(candidate);
  }

  const envObj = env && typeof env === 'object' ? env : process.env;
  const rawPath = platform === 'win32'
    ? String(envObj.PATH ?? envObj.Path ?? envObj.path ?? '')
    : String(envObj.PATH ?? '');
  if (!rawPath) return null;

  const rawDirs = platform === 'win32' ? rawPath.split(';') : rawPath.split(/:(?![\\/])/);
  const dirs = rawDirs.map(d => d.trim().replace(/^"+|"+$/g, '')).filter(Boolean);
  const hasExt = platform === 'win32' && /\.[a-z0-9]+$/i.test(candidate);
  const exts = platform === 'win32'
    ? (hasExt
      ? ['']
      : String(envObj.PATHEXT ?? envObj.PathExt ?? '.EXE;.CMD;.BAT;.COM')
        .split(';')
        .map(x => x.trim())
        .filter(Boolean))
    : [''];

  for (const dir of dirs) {
    for (const ext of exts) {
      const fullPath = path.join(dir, `${candidate}${ext}`);
      const meta = tryStatFile(fullPath);
      if (meta) return meta;
    }
  }
  return null;
}

function getSystemNodeBinaryCacheStore(options) {
  const customRunner = typeof options?.spawnSync === 'function'
    ? options.spawnSync
    : (typeof options?.execFileSync === 'function' ? options.execFileSync : null);
  if (!customRunner) return _systemNodeBinaryCache;
  let isolatedMap = _customRunnerSystemNodeBinaryCaches.get(customRunner);
  if (!isolatedMap) {
    isolatedMap = new Map();
    _customRunnerSystemNodeBinaryCaches.set(customRunner, isolatedMap);
  }
  return isolatedMap;
}

function setBoundedSystemNodeBinaryCache(cacheStore, fingerprint, entry) {
  if (cacheStore.has(fingerprint)) cacheStore.delete(fingerprint);
  cacheStore.set(fingerprint, entry);
  while (cacheStore.size > MAX_SYSTEM_NODE_BINARY_CACHE_ENTRIES) {
    const oldestKey = cacheStore.keys().next().value;
    if (oldestKey === undefined) break;
    cacheStore.delete(oldestKey);
  }
}

function isCachedSystemNodeBinaryValid(entry, statFn) {
  if (!entry || entry.found !== true || !entry.binary) return false;
  if (!entry.resolvedPath) return true;
  try {
    const st = statFn(entry.resolvedPath);
    if (!st || (typeof st.isDirectory === 'function' && st.isDirectory())) return false;
    if (entry.mtimeMs !== null && Number(st.mtimeMs) !== entry.mtimeMs) return false;
    if (entry.size !== null && Number(st.size) !== entry.size) return false;
    return true;
  } catch {
    return false;
  }
}

function probeSystemNodeCandidate(candidate, options) {
  const probeArgs = ['-e', 'require("node:sqlite");console.log("ok")'];
  const probeOpts = (options && options.probeOpts && typeof options.probeOpts === 'object')
    ? { encoding: 'utf8', timeout: 3000, ...options.probeOpts, windowsHide: true }
    : { encoding: 'utf8', timeout: 3000, windowsHide: true };
  if (typeof options?.spawnSync === 'function') {
    const out = options.spawnSync(candidate, probeArgs, { ...probeOpts, windowsHide: true });
    return Boolean(out && out.status === 0 && String(out.stdout || '').includes('ok'));
  }
  if (typeof options?.execFileSync === 'function') {
    const out = options.execFileSync(candidate, probeArgs, { ...probeOpts, windowsHide: true });
    return String(out || '').includes('ok');
  }
  const out = spawnSync(candidate, probeArgs, { ...probeOpts, windowsHide: true });
  return Boolean(out && out.status === 0 && String(out.stdout || '').includes('ok'));
}

function resolveSystemNodeBinary(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const platform = typeof opts.platform === 'string' && opts.platform ? opts.platform : process.platform;
  const env = opts.env && typeof opts.env === 'object' ? opts.env : process.env;
  const candidates = Array.isArray(opts.candidates) && opts.candidates.length > 0
    ? opts.candidates.map(c => String(c || '').trim()).filter(Boolean)
    : getDefaultSystemNodeCandidates(platform);
  const statFn = typeof opts.statSync === 'function' ? opts.statSync : fs.statSync;
  const nowMs = Number.isFinite(Number(opts.nowMs))
    ? Number(opts.nowMs)
    : (typeof opts.now === 'function' ? Number(opts.now()) : Date.now());
  const negativeTtlMs = (opts.negativeTtlMs !== undefined && Number.isFinite(Number(opts.negativeTtlMs)) && Number(opts.negativeTtlMs) >= 0)
    ? Number(opts.negativeTtlMs)
    : SYSTEM_NODE_BINARY_NEGATIVE_TTL_MS;
  const hasCustomRunner = typeof opts.spawnSync === 'function' || typeof opts.execFileSync === 'function';
  const useCache = opts.noCache !== true;
  const cacheStore = useCache ? getSystemNodeBinaryCacheStore(opts) : null;
  const envFingerprint = useCache ? buildSystemNodeEnvFingerprint(platform, env, candidates) : '';

  if (useCache && cacheStore) {
    const cached = cacheStore.get(envFingerprint);
    if (cached) {
      if (cached.found === true) {
        if (isCachedSystemNodeBinaryValid(cached, statFn)) {
          setBoundedSystemNodeBinaryCache(cacheStore, envFingerprint, cached);
          return cached.binary;
        }
        cacheStore.delete(envFingerprint);
      } else if (cached.found === false) {
        const ageMs = nowMs - cached.checkedAtMs;
        if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < negativeTtlMs) {
          setBoundedSystemNodeBinaryCache(cacheStore, envFingerprint, cached);
          return null;
        }
        cacheStore.delete(envFingerprint);
      }
    }
  }

  for (const cand of candidates) {
    try {
      const preDiskMeta = isPathLikeExecutableCandidate(cand)
        ? resolveExecutableStatOnDisk(cand, platform, env, statFn)
        : null;
      if (!hasCustomRunner && isPathLikeExecutableCandidate(cand) && !preDiskMeta) {
        continue;
      }
      if (probeSystemNodeCandidate(cand, opts)) {
        const diskMeta = preDiskMeta || resolveExecutableStatOnDisk(cand, platform, env, statFn);
        if (useCache && cacheStore) {
          setBoundedSystemNodeBinaryCache(cacheStore, envFingerprint, {
            found: true,
            binary: cand,
            resolvedPath: diskMeta ? diskMeta.resolvedPath : null,
            mtimeMs: diskMeta ? diskMeta.mtimeMs : null,
            size: diskMeta ? diskMeta.size : null,
            checkedAtMs: nowMs
          });
        }
        return cand;
      }
    } catch { }
  }

  if (useCache && cacheStore) {
    setBoundedSystemNodeBinaryCache(cacheStore, envFingerprint, {
      found: false,
      binary: null,
      resolvedPath: null,
      mtimeMs: null,
      size: null,
      checkedAtMs: nowMs
    });
  }
  return null;
}

function invalidateSystemNodeBinaryCacheEntry(options = {}) {
  const opts = options && typeof options === 'object' ? options : {};
  const platform = typeof opts.platform === 'string' && opts.platform ? opts.platform : process.platform;
  const env = opts.env && typeof opts.env === 'object' ? opts.env : process.env;
  const candidates = Array.isArray(opts.candidates) && opts.candidates.length > 0
    ? opts.candidates.map(c => String(c || '').trim()).filter(Boolean)
    : getDefaultSystemNodeCandidates(platform);
  const cacheStore = getSystemNodeBinaryCacheStore(opts);
  const envFingerprint = buildSystemNodeEnvFingerprint(platform, env, candidates);
  cacheStore.delete(envFingerprint);
}

function resetSystemNodeBinaryCacheForTest() {
  _systemNodeBinaryCache.clear();
  _customRunnerSystemNodeBinaryCaches = new WeakMap();
}

const _stateDbItemsCache = new Map();
const MAX_STATE_DB_ITEMS_CACHE = 32;
const _stateDbCacheStats = {
  hits: 0,
  misses: 0,
  evictions: 0,
  invalidations: 0
};

function normalizeStateDbCachePath(dbPath) {
  if (!dbPath || typeof dbPath !== 'string') return '';
  const resolved = path.resolve(dbPath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function normalizeStateDbKeyList(keys) {
  if (!Array.isArray(keys) || keys.length === 0) return [];
  const unique = [];
  const seen = new Set();
  for (const rawKey of keys) {
    const k = String(rawKey);
    if (!seen.has(k)) {
      seen.add(k);
      unique.push(k);
    }
  }
  return unique;
}

function buildStateDbCacheKey(normDbPath, keyList) {
  const sortedKeys = keyList.slice().sort();
  return `${normDbPath}\0${sortedKeys.join('\x1f')}`;
}

function isSqliteBusyLikeError(err) {
  const code = String(err?.code || '').toUpperCase();
  const msg = String(err?.message || '').toLowerCase();
  return code === 'ERR_SQLITE_BUSY'
    || code === 'SQLITE_BUSY'
    || code === 'SQLITE_LOCKED'
    || msg.includes('database is locked')
    || msg.includes('database table is locked')
    || msg.includes('sqlite_busy')
    || msg.includes('sqlite_locked');
}

function runStateDbWithBusyRetry(fn, maxAttempts = 5) {
  let lastErr = null;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return fn();
    } catch (err) {
      lastErr = err;
      if (!isSqliteBusyLikeError(err) || attempt >= maxAttempts - 1) throw err;
      sleepSyncBrief(20 * Math.pow(2, attempt));
    }
  }
  throw lastErr;
}

function setBoundedStateDbCache(cacheKey, entry) {
  if (_stateDbItemsCache.has(cacheKey)) _stateDbItemsCache.delete(cacheKey);
  _stateDbItemsCache.set(cacheKey, entry);
  while (_stateDbItemsCache.size > MAX_STATE_DB_ITEMS_CACHE) {
    const oldestKey = _stateDbItemsCache.keys().next().value;
    if (oldestKey === undefined) break;
    _stateDbItemsCache.delete(oldestKey);
    _stateDbCacheStats.evictions += 1;
  }
}

function getStateDbItemsCacheSizeForTest() {
  return _stateDbItemsCache.size;
}

function getStateDbItemsCacheStatsForTest() {
  return {
    size: _stateDbItemsCache.size,
    maxSize: MAX_STATE_DB_ITEMS_CACHE,
    hits: _stateDbCacheStats.hits,
    misses: _stateDbCacheStats.misses,
    evictions: _stateDbCacheStats.evictions,
    invalidations: _stateDbCacheStats.invalidations
  };
}

function resetStateDbItemsCacheForTest() {
  _stateDbItemsCache.clear();
  _stateDbCacheStats.hits = 0;
  _stateDbCacheStats.misses = 0;
  _stateDbCacheStats.evictions = 0;
  _stateDbCacheStats.invalidations = 0;
}

function invalidateStateDbCache(dbPath) {
  const normDbPath = normalizeStateDbCachePath(dbPath);
  if (!normDbPath) return 0;
  const prefix = `${normDbPath}\0`;
  let removed = 0;
  for (const k of Array.from(_stateDbItemsCache.keys())) {
    if (k === normDbPath || k.startsWith(prefix)) {
      _stateDbItemsCache.delete(k);
      removed += 1;
    }
  }
  if (removed > 0) _stateDbCacheStats.invalidations += removed;
  return removed;
}

function computeStateDbStatSig(dbPath) {
  try {
    const st = fs.statSync(dbPath);
    let walSig = '0:0';
    try {
      const wst = fs.statSync(`${dbPath}-wal`);
      if (wst && wst.size > 0) {
        walSig = `${wst.size}:${wst.mtimeMs}`;
      }
    } catch { }
    return `${st.mtimeMs}:${st.size}|${walSig}`;
  } catch {
    return '';
  }
}

function readStateDbItems(dbPath, keys, options = {}) {
  if (!dbPath || !fs.existsSync(dbPath)) {
    if (dbPath) invalidateStateDbCache(dbPath);
    return {};
  }
  const opts = options && typeof options === 'object' ? options : {};
  const keyList = normalizeStateDbKeyList(keys);
  const normDbPath = normalizeStateDbCachePath(dbPath);
  const cacheKey = buildStateDbCacheKey(normDbPath, keyList);
  const statSig = computeStateDbStatSig(dbPath);
  if (statSig) {
    const cached = _stateDbItemsCache.get(cacheKey);
    if (cached && cached.statSig === statSig) {
      setBoundedStateDbCache(cacheKey, cached);
      _stateDbCacheStats.hits += 1;
      return { ...cached.items };
    }
  }
  _stateDbCacheStats.misses += 1;
  const DatabaseSync = typeof opts.getSqliteSyncCtor === 'function' ? opts.getSqliteSyncCtor() : getSqliteSyncCtor();
  if (DatabaseSync) {
    try {
      return runStateDbWithBusyRetry(() => {
        let db = null;
        let out = {};
        try {
          db = new DatabaseSync(dbPath, { readOnly: true });
          db.exec('PRAGMA busy_timeout = 5000;');
          const stmt = db.prepare('SELECT value FROM ItemTable WHERE key = ?');
          for (const k of keyList) {
            const row = stmt.get(k);
            out[k] = row ? row.value : null;
          }
        } finally {
          if (db) { try { db.close(); } catch { } }
        }
        const postStatSig = computeStateDbStatSig(dbPath) || statSig;
        if (postStatSig) setBoundedStateDbCache(cacheKey, { statSig: postStatSig, items: { ...out } });
        return out;
      });
    } catch {
      return {};
    }
  }
  const nodeBin = resolveSystemNodeBinary(opts);
  if (!nodeBin) return {};
  const runSpawn = typeof opts.spawnSync === 'function' ? opts.spawnSync : spawnSync;
  const res = runSpawn(nodeBin, [
    '-e',
    'const{DatabaseSync}=require("node:sqlite"),p=JSON.parse(process.argv[1]);const db=new DatabaseSync(p.db,{readOnly:true});db.exec("PRAGMA busy_timeout = 5000;");const out={};for(const k of p.keys){const r=db.prepare("SELECT value FROM ItemTable WHERE key=?").get(k);out[k]=r?r.value:null;}db.close();console.log(JSON.stringify(out));',
    JSON.stringify({ db: dbPath, keys: keyList })
  ], { encoding: 'utf8', timeout: 5000, windowsHide: true });
  if (res && res.error && res.error.code === 'ENOENT') {
    invalidateSystemNodeBinaryCacheEntry(opts);
  }
  if (res && res.status === 0) {
    try {
      const parsed = JSON.parse(res.stdout || '{}');
      const postStatSig = computeStateDbStatSig(dbPath) || statSig;
      if (postStatSig && parsed && typeof parsed === 'object') {
        setBoundedStateDbCache(cacheKey, { statSig: postStatSig, items: { ...parsed } });
      }
      return parsed;
    } catch { return {}; }
  }
  return {};
}

function writeStateDbItems(dbPath, entriesMap, options = {}) {
  if (!dbPath || !fs.existsSync(dbPath)) {
    if (dbPath) invalidateStateDbCache(dbPath);
    return { ok: false, skipped: true, reason: 'db_missing' };
  }
  const opts = options && typeof options === 'object' ? options : {};
  const DatabaseSync = typeof opts.getSqliteSyncCtor === 'function' ? opts.getSqliteSyncCtor() : getSqliteSyncCtor();
  if (DatabaseSync) {
    try {
      return runStateDbWithBusyRetry(() => {
        let db = null;
        try {
          db = new DatabaseSync(dbPath);
          db.exec('PRAGMA busy_timeout = 5000;');
          db.exec('BEGIN IMMEDIATE');
          const upsert = db.prepare('INSERT OR REPLACE INTO ItemTable (key, value) VALUES (?, ?)');
          const del = db.prepare('DELETE FROM ItemTable WHERE key = ?');
          for (const [k, v] of Object.entries(entriesMap)) {
            if (v === null || v === undefined) del.run(k);
            else upsert.run(k, String(v));
          }
          db.exec('COMMIT');
          return { ok: true };
        } catch (e) {
          if (db) { try { db.exec('ROLLBACK'); } catch { } }
          throw e;
        } finally {
          if (db) { try { db.close(); } catch { } }
        }
      });
    } catch (e) {
      return { ok: false, error: e?.message || 'write_state_db_failed' };
    } finally {
      invalidateStateDbCache(dbPath);
    }
  }
  const nodeBin = resolveSystemNodeBinary(opts);
  if (!nodeBin) return { ok: false, error: '当前运行环境及系统均不可用 node:sqlite' };
  try {
    const runSpawn = typeof opts.spawnSync === 'function' ? opts.spawnSync : spawnSync;
    const res = runSpawn(nodeBin, [
      '-e',
      'const{DatabaseSync}=require("node:sqlite"),p=JSON.parse(process.argv[1]);const db=new DatabaseSync(p.db);db.exec("PRAGMA busy_timeout = 5000;");db.exec("BEGIN IMMEDIATE");const up=db.prepare("INSERT OR REPLACE INTO ItemTable (key,value) VALUES (?,?)"),dl=db.prepare("DELETE FROM ItemTable WHERE key=?");for(const[k,v]of Object.entries(p.entries)){if(v===null||v===undefined)dl.run(k);else up.run(k,String(v));}db.exec("COMMIT");db.close();',
      JSON.stringify({ db: dbPath, entries: entriesMap })
    ], { encoding: 'utf8', timeout: 6000, windowsHide: true });
    if (res && res.error && res.error.code === 'ENOENT') {
      invalidateSystemNodeBinaryCacheEntry(opts);
    }
    if (res && res.status === 0) {
      return { ok: true };
    }
    return { ok: false, error: (res?.stderr || res?.stdout || '写入 state.vscdb 失败').trim() };
  } finally {
    invalidateStateDbCache(dbPath);
  }
}

function readExternalToolsSqliteRows(sqlitePath, options = {}) {
  if (!sqlitePath || !fs.existsSync(sqlitePath)) {
    return { ok: true, rows: [], channel: 'missing' };
  }
  const opts = options && typeof options === 'object' ? options : {};
  const DatabaseSync = typeof opts.getSqliteSyncCtor === 'function' ? opts.getSqliteSyncCtor() : getSqliteSyncCtor();
  if (DatabaseSync) {
    try {
      const rows = runStateDbWithBusyRetry(() => {
        let db = null;
        try {
          db = new DatabaseSync(sqlitePath, { readOnly: true });
          db.exec('PRAGMA busy_timeout = 5000;');
          const result = db.prepare('SELECT account_id, email, name, created_at, last_used, plan_type FROM summaries').all();
          return Array.isArray(result) ? result : [];
        } finally {
          if (db) { try { db.close(); } catch { } }
        }
      });
      return { ok: true, rows, channel: 'builtin' };
    } catch (err) {
      return { ok: false, rows: [], error: err?.message || String(err), channel: 'builtin' };
    }
  }
  const nodeBin = typeof opts.resolveSystemNodeBinary === 'function'
    ? opts.resolveSystemNodeBinary(opts)
    : resolveSystemNodeBinary(opts);
  if (!nodeBin) {
    return { ok: false, rows: [], error: '当前运行环境及系统均不可用 node:sqlite', channel: 'unavailable' };
  }
  const runSpawn = typeof opts.spawnSync === 'function' ? opts.spawnSync : spawnSync;
  const res = runSpawn(nodeBin, [
    '-e',
    'const{DatabaseSync}=require("node:sqlite"),p=JSON.parse(process.argv[1]);const db=new DatabaseSync(p.db,{readOnly:true});try{db.exec("PRAGMA busy_timeout = 5000;");const rows=db.prepare("SELECT account_id, email, name, created_at, last_used, plan_type FROM summaries").all();console.log(JSON.stringify(Array.isArray(rows)?rows:[]));}finally{try{db.close();}catch{}}',
    JSON.stringify({ db: sqlitePath })
  ], { encoding: 'utf8', timeout: 5000, windowsHide: true });
  if (res && res.error && res.error.code === 'ENOENT') {
    invalidateSystemNodeBinaryCacheEntry(opts);
  }
  if (res && res.status === 0) {
    try {
      const parsed = JSON.parse(String(res.stdout || '[]').trim() || '[]');
      return { ok: true, rows: Array.isArray(parsed) ? parsed : [], channel: 'system_node' };
    } catch (err) {
      return { ok: false, rows: [], error: err?.message || 'parse_sqlite_rows_failed', channel: 'system_node' };
    }
  }
  const errMsg = String(res?.stderr || res?.error?.message || `exit ${res?.status}`).trim();
  return { ok: false, rows: [], error: errMsg || 'read_external_sqlite_failed', channel: 'system_node' };
}

const WIN_CREDMGR_PS_PREFIX = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;

public class AgCredMan {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct CREDENTIAL {
    public uint Flags;
    public uint Type;
    public string TargetName;
    public string Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
    public uint CredentialBlobSize;
    public IntPtr CredentialBlob;
    public uint Persist;
    public uint AttributeCount;
    public IntPtr Attributes;
    public string TargetAlias;
    public string UserName;
  }

  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool CredRead(string target, uint type, uint reservedFlag, out IntPtr credentialPtr);

  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool CredWrite([In] ref CREDENTIAL userCredential, [In] uint flags);

  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool CredDelete(string target, uint type, uint flags);

  [DllImport("advapi32.dll", SetLastError = true)]
  public static extern void CredFree([In] IntPtr buffer);

  public static string ReadUtf8(string target) {
    IntPtr ptr;
    if (!CredRead(target, 1, 0, out ptr)) return null;
    try {
      CREDENTIAL c = (CREDENTIAL)Marshal.PtrToStructure(ptr, typeof(CREDENTIAL));
      if (c.CredentialBlobSize == 0 || c.CredentialBlob == IntPtr.Zero) return "";
      byte[] bytes = new byte[c.CredentialBlobSize];
      Marshal.Copy(c.CredentialBlob, bytes, 0, (int)c.CredentialBlobSize);
      return Encoding.UTF8.GetString(bytes);
    } finally {
      CredFree(ptr);
    }
  }

  public static bool WriteUtf8(string target, string user, string secret) {
    byte[] bytes = Encoding.UTF8.GetBytes(secret);
    CREDENTIAL c = new CREDENTIAL();
    c.Type = 1;
    c.TargetName = target;
    c.UserName = user;
    c.Persist = 2; // CRED_PERSIST_LOCAL_MACHINE
    c.CredentialBlobSize = (uint)bytes.Length;
    c.CredentialBlob = Marshal.AllocCoTaskMem(bytes.Length);
    try {
      Marshal.Copy(bytes, 0, c.CredentialBlob, bytes.Length);
      return CredWrite(ref c, 0);
    } finally {
      Marshal.FreeCoTaskMem(c.CredentialBlob);
    }
  }

  public static bool Delete(string target) {
    if (CredDelete(target, 1, 0)) return true;
    int err = Marshal.GetLastWin32Error();
    return err == 1168; // ERROR_NOT_FOUND
  }
}
"@
`;

function parseKeyringSecretString(rawOut) {
  const out = String(rawOut || '').trim();
  if (!out) return null;
  const raw = out.startsWith('go-keyring-base64:')
    ? Buffer.from(out.slice('go-keyring-base64:'.length), 'base64').toString('utf8')
    : out;
  try { return JSON.parse(raw); } catch { return raw; }
}

const KEYRING_SERVICE = 'gemini';
const KEYRING_CLASSIC_ACCOUNT = 'antigravity';
const KEYRING_UNIFIED_ACCOUNT = 'antigravity-unified';
const LINUX_KEYRING_SERVICE = KEYRING_SERVICE;
const LINUX_KEYRING_USER = KEYRING_CLASSIC_ACCOUNT;
const LINUX_KEYRING_LABEL = "Password for 'antigravity' on 'gemini'";

function sanitizeKeyringAccountName(account) {
  const s = String(account || KEYRING_CLASSIC_ACCOUNT).trim();
  return /^[A-Za-z0-9._-]{1,128}$/.test(s) ? s : KEYRING_CLASSIC_ACCOUNT;
}

function buildLinuxSecretReadPy(account = LINUX_KEYRING_USER) {
  const safeUser = sanitizeKeyringAccountName(account);
  return [
    'import sys',
    `attrs = {'service': ${JSON.stringify(LINUX_KEYRING_SERVICE)}, 'username': ${JSON.stringify(safeUser)}}`,
    'try:',
    '  import secretstorage',
    '  bus = secretstorage.dbus_init()',
    '  try:',
    '    col = secretstorage.get_default_collection(bus)',
    '    if col.is_locked():',
    '      col.unlock()',
    '    items = list(secretstorage.search_items(bus, attrs))',
    '    if not items:',
    '      sys.exit(3)',
    '    it = items[0]',
    '    if it.is_locked():',
    '      it.unlock()',
    '    sec = it.get_secret()',
    "    sys.stdout.write(sec.decode('utf-8') if isinstance(sec, bytes) else str(sec))",
    '    sys.exit(0)',
    '  finally:',
    '    try: bus.close()',
    '    except Exception: pass',
    'except ImportError:',
    '  pass',
    'except SystemExit:',
    '  raise',
    'except Exception as e:',
    '  sys.stderr.write(str(e))',
    '  sys.exit(2)',
    'try:',
    '  import gi',
    "  gi.require_version('Secret', '1')",
    '  from gi.repository import Secret',
    "  schema = Secret.Schema.new('org.freedesktop.Secret.Generic', Secret.SchemaFlags.DONT_MATCH_NAME, {'service': Secret.SchemaAttributeType.STRING, 'username': Secret.SchemaAttributeType.STRING})",
    '  val = Secret.password_lookup_sync(schema, attrs, None)',
    '  if val is None:',
    '    sys.exit(3)',
    '  sys.stdout.write(val)',
    '  sys.exit(0)',
    'except ImportError:',
    '  sys.exit(4)',
    'except SystemExit:',
    '  raise',
    'except Exception as e:',
    '  sys.stderr.write(str(e))',
    '  sys.exit(2)'
  ].join('\n');
}

function buildLinuxSecretWritePy(account = LINUX_KEYRING_USER) {
  const safeUser = sanitizeKeyringAccountName(account);
  const label = `Password for '${safeUser}' on '${LINUX_KEYRING_SERVICE}'`;
  return [
    'import sys',
    `attrs = {'service': ${JSON.stringify(LINUX_KEYRING_SERVICE)}, 'username': ${JSON.stringify(safeUser)}}`,
    `label = ${JSON.stringify(label)}`,
    'secret_text = sys.stdin.read()',
    'try:',
    '  import secretstorage',
    '  bus = secretstorage.dbus_init()',
    '  try:',
    '    col = secretstorage.get_default_collection(bus)',
    '    if col.is_locked():',
    '      col.unlock()',
    '    items = list(secretstorage.search_items(bus, attrs))',
    "    raw = secret_text.encode('utf-8')",
    '    if items:',
    '      it = items[0]',
    '      if it.is_locked():',
    '        it.unlock()',
    '      it.set_secret(raw)',
    '    else:',
    "      col.create_item(label, attrs, raw, replace=True, content_type='text/plain')",
    '    sys.exit(0)',
    '  finally:',
    '    try: bus.close()',
    '    except Exception: pass',
    'except ImportError:',
    '  pass',
    'except SystemExit:',
    '  raise',
    'except Exception as e:',
    '  sys.stderr.write(str(e))',
    '  sys.exit(2)',
    'try:',
    '  import gi',
    "  gi.require_version('Secret', '1')",
    '  from gi.repository import Secret',
    "  schema = Secret.Schema.new('org.freedesktop.Secret.Generic', Secret.SchemaFlags.DONT_MATCH_NAME, {'service': Secret.SchemaAttributeType.STRING, 'username': Secret.SchemaAttributeType.STRING})",
    '  ok = Secret.password_store_sync(schema, attrs, Secret.COLLECTION_DEFAULT, label, secret_text, None)',
    '  sys.exit(0 if ok else 2)',
    'except ImportError:',
    '  sys.exit(4)',
    'except SystemExit:',
    '  raise',
    'except Exception as e:',
    '  sys.stderr.write(str(e))',
    '  sys.exit(2)'
  ].join('\n');
}

function buildLinuxSecretDeletePy(account = LINUX_KEYRING_USER) {
  const safeUser = sanitizeKeyringAccountName(account);
  return [
    'import sys',
    `attrs = {'service': ${JSON.stringify(LINUX_KEYRING_SERVICE)}, 'username': ${JSON.stringify(safeUser)}}`,
    'try:',
    '  import secretstorage',
    '  bus = secretstorage.dbus_init()',
    '  try:',
    '    col = secretstorage.get_default_collection(bus)',
    '    if col.is_locked():',
    '      col.unlock()',
    '    for it in list(secretstorage.search_items(bus, attrs)):',
    '      it.delete()',
    '    sys.exit(0)',
    '  finally:',
    '    try: bus.close()',
    '    except Exception: pass',
    'except ImportError:',
    '  pass',
    'except SystemExit:',
    '  raise',
    'except Exception as e:',
    '  sys.stderr.write(str(e))',
    '  sys.exit(2)',
    'try:',
    '  import gi',
    "  gi.require_version('Secret', '1')",
    '  from gi.repository import Secret',
    "  schema = Secret.Schema.new('org.freedesktop.Secret.Generic', Secret.SchemaFlags.DONT_MATCH_NAME, {'service': Secret.SchemaAttributeType.STRING, 'username': Secret.SchemaAttributeType.STRING})",
    '  Secret.password_clear_sync(schema, attrs, None)',
    '  sys.exit(0)',
    'except ImportError:',
    '  sys.exit(4)',
    'except SystemExit:',
    '  raise',
    'except Exception as e:',
    '  sys.stderr.write(str(e))',
    '  sys.exit(2)'
  ].join('\n');
}

const LINUX_SECRET_READ_PY = buildLinuxSecretReadPy(LINUX_KEYRING_USER);
const LINUX_SECRET_WRITE_PY = buildLinuxSecretWritePy(LINUX_KEYRING_USER);

function createDefaultSystemCredentialStore(dirs = {}) {
  const platform = dirs.platform || process.platform;
  const disableOsKeyring = Boolean(dirs.disableOsKeyring);
  const spawnSyncImpl = typeof dirs.spawnSync === 'function' ? dirs.spawnSync : spawnSync;
  const linuxSecretBackend = dirs.linuxSecretBackend || null;
  const hasExplicitHome = Boolean(dirs.homeDir);
  const isolateEnvAppData = dirs.isolateEnvAppData !== undefined
    ? Boolean(dirs.isolateEnvAppData)
    : hasExplicitHome;
  const homeDir = dirs.homeDir || os.homedir();
  const envAppDataDir = platform === 'win32'
    ? String(process.env.APPDATA || '').trim()
    : (platform === 'darwin' ? '' : String(process.env.XDG_CONFIG_HOME || '').trim());
  const appDataDir = dirs.appDataDir || (
    platform === 'win32'
      ? ((!isolateEnvAppData && envAppDataDir) || path.join(homeDir, 'AppData', 'Roaming'))
      : (platform === 'darwin'
        ? path.join(homeDir, 'Library', 'Application Support')
        : ((!isolateEnvAppData && envAppDataDir) || path.join(homeDir, '.config')))
  );
  const desktopDbCandidates = dirs.desktopDbPath
    ? [dirs.desktopDbPath]
    : [
        path.join(appDataDir, 'Antigravity', 'User', 'globalStorage', 'state.vscdb'),
        path.join(appDataDir, 'Antigravity', 'globalStorage', 'state.vscdb'),
        path.join(appDataDir, 'Antigravity', 'state.vscdb')
      ];
  const ideDbCandidates = dirs.ideDbPath
    ? [dirs.ideDbPath]
    : [
        path.join(appDataDir, 'Antigravity IDE', 'User', 'globalStorage', 'state.vscdb'),
        path.join(appDataDir, 'Antigravity IDE', 'globalStorage', 'state.vscdb'),
        path.join(appDataDir, 'Antigravity IDE', 'state.vscdb')
      ];
  const resolveExistingStateDb = (candidates) => {
    for (const candidate of candidates) {
      if (candidate && fs.existsSync(candidate)) {
        return { path: candidate, exists: true, candidates: candidates.slice() };
      }
    }
    return { path: candidates[0], exists: false, candidates: candidates.slice() };
  };
  const googleAccountsPath = path.join(homeDir, '.gemini', 'google_accounts.json');
  const oauthCredsPath = path.join(homeDir, '.gemini', 'oauth_creds.json');
  const jetskiTokenPath = path.join(homeDir, '.gemini', 'jetski-standalone-oauth-token');
  const jetskiUnifiedTokenPath = `${jetskiTokenPath}-unified`;
  const cliTokenPath = path.join(homeDir, '.gemini', 'antigravity-cli', 'antigravity-oauth-token');
  const appDataAntigravityDir = path.join(appDataDir, 'Antigravity');
  const appStoragePath = path.join(appDataAntigravityDir, 'app_storage.json');
  const credentialUserScopeCandidates = [
    path.join(appDataAntigravityDir, 'credential-user-scope'),
    path.join(homeDir, '.gemini', 'antigravity', 'credential-user-scope')
  ];
  const primaryUnifiedFlagPath = path.join(homeDir, '.gemini', 'antigravity-unified-session');
  const appDataUnifiedFlagPath = path.join(homeDir, '.gemini', 'antigravity', 'antigravity-unified-session');

  const readCredentialUserScope = () => {
    for (const p of credentialUserScopeCandidates) {
      try {
        if (!fs.existsSync(p)) continue;
        const raw = fs.readFileSync(p, 'utf8').trim();
        if (raw && /^[A-Za-z0-9._-]{1,64}$/.test(raw)) {
          return { scope: raw, path: p };
        }
      } catch { }
    }
    return { scope: '', path: null };
  };

  const getUnifiedFlagCandidates = () => {
    const scopeInfo = readCredentialUserScope();
    const list = [
      primaryUnifiedFlagPath,
      `${jetskiTokenPath}-unified-session`,
      path.join(homeDir, '.gemini', 'antigravity', 'antigravity-unified-session')
    ];
    if (scopeInfo.scope) {
      list.push(path.join(homeDir, '.gemini', `antigravity-${scopeInfo.scope}-unified-session`));
      list.push(path.join(homeDir, '.gemini', 'antigravity', `antigravity-${scopeInfo.scope}-unified-session`));
    }
    return Array.from(new Set(list));
  };

  const readUnifiedSessionFlags = () => {
    const candidates = getUnifiedFlagCandidates();
    return candidates.map((flagPath) => {
      try {
        if (fs.existsSync(flagPath)) {
          return { path: flagPath, exists: true, content: fs.readFileSync(flagPath, 'utf8') };
        }
      } catch { }
      return { path: flagPath, exists: false, content: null };
    });
  };

  const isUnifiedSessionActive = () => readUnifiedSessionFlags().some(f => f.exists);

  const setUnifiedSessionFlag = (active) => {
    const candidates = getUnifiedFlagCandidates();
    if (active) {
      ensureDir(path.dirname(primaryUnifiedFlagPath));
      if (!fs.existsSync(primaryUnifiedFlagPath)) {
        atomicWriteTextFile(primaryUnifiedFlagPath, '', { mode: 0o600 });
      }
      const syncedPaths = [primaryUnifiedFlagPath];
      const appDataUnifiedDir = path.dirname(appDataUnifiedFlagPath);
      if (fs.existsSync(appDataUnifiedDir)) {
        if (!fs.existsSync(appDataUnifiedFlagPath)) {
          atomicWriteTextFile(appDataUnifiedFlagPath, '', { mode: 0o600 });
        }
        syncedPaths.push(appDataUnifiedFlagPath);
      }
      return { ok: true, active: true, path: primaryUnifiedFlagPath, paths: syncedPaths };
    }
    for (const flagPath of candidates) {
      try {
        if (fs.existsSync(flagPath)) fs.unlinkSync(flagPath);
      } catch { }
    }
    return { ok: true, active: false, removedPaths: candidates };
  };

  const syncAppStorageLastLoginEmail = (email) => {
    if (!email || !fs.existsSync(appStoragePath)) return { ok: true, skipped: true };
    try {
      const raw = fs.readFileSync(appStoragePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: true, skipped: true };
      if (!Object.prototype.hasOwnProperty.call(parsed, 'agy.onboarding.lastLoginUsername')) {
        return { ok: true, skipped: true };
      }
      if (parsed['agy.onboarding.lastLoginUsername'] === email) {
        return { ok: true, unchanged: true };
      }
      parsed['agy.onboarding.lastLoginUsername'] = email;
      atomicWriteJson(appStoragePath, parsed);
      return { ok: true, updated: true, path: appStoragePath };
    } catch (e) {
      return { ok: false, error: e?.message || String(e) };
    }
  };

  const extractCredEmail = (credObj) => {
    if (!credObj || typeof credObj !== 'object') return '';
    return normalizeEmail(credObj.id_token_email || decodeJwtEmail(credObj.id_token) || '');
  };

  const hasUsableCredToken = (credObj) => Boolean(
    credObj && typeof credObj === 'object' && (credObj.token?.access_token || credObj.token?.refresh_token)
  );

  const annotateCredSlot = (credObj, slot) => {
    if (!credObj || typeof credObj !== 'object') return credObj;
    return { ...credObj, _oauthSlot: slot };
  };

  return {
    getPaths() {
      const desktopResolved = resolveExistingStateDb(desktopDbCandidates);
      const ideResolved = resolveExistingStateDb(ideDbCandidates);
      const scopeInfo = readCredentialUserScope();
      return {
        desktopDbPath: desktopResolved.path,
        desktopDbExists: desktopResolved.exists,
        desktopDbCandidates: desktopResolved.candidates,
        ideDbPath: ideResolved.path,
        ideDbExists: ideResolved.exists,
        ideDbCandidates: ideResolved.candidates,
        appStoragePath,
        appStorageExists: fs.existsSync(appStoragePath),
        credentialUserScope: scopeInfo.scope || null,
        credentialUserScopePath: scopeInfo.path,
        unifiedSessionFlagPath: primaryUnifiedFlagPath,
        unifiedSessionFlagPaths: getUnifiedFlagCandidates(),
        googleAccountsPath,
        oauthCredsPath,
        jetskiTokenPath,
        jetskiUnifiedTokenPath,
        cliTokenPath
      };
    },

    readUnifiedSessionFlags,
    isUnifiedSessionActive,
    setUnifiedSessionFlag,

    readWindowsSystemCredential(account = KEYRING_CLASSIC_ACCOUNT) {
      if (platform !== 'win32' || disableOsKeyring) return null;
      const safeAcc = sanitizeKeyringAccountName(account);
      const target = `${KEYRING_SERVICE}:${safeAcc}`;
      const script = `${WIN_CREDMGR_PS_PREFIX}\n$v = [AgCredMan]::ReadUtf8('${target}')\nif ($null -ne $v) { [Console]::Out.Write($v) }\n`;
      const res = spawnSyncImpl('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '-'], {
        input: script,
        encoding: 'utf8',
        timeout: 6000,
        windowsHide: true
      });
      if (res.status !== 0 || !res.stdout) return null;
      try { return JSON.parse(res.stdout); } catch { return res.stdout; }
    },

    writeWindowsSystemCredential(payloadObj, account = KEYRING_CLASSIC_ACCOUNT) {
      if (platform !== 'win32' || disableOsKeyring) return { ok: false, skipped: true };
      const safeAcc = sanitizeKeyringAccountName(account);
      const target = `${KEYRING_SERVICE}:${safeAcc}`;
      const jsonStr = typeof payloadObj === 'string' ? payloadObj : JSON.stringify(payloadObj);
      const b64 = Buffer.from(jsonStr, 'utf8').toString('base64');
      const script = `${WIN_CREDMGR_PS_PREFIX}\n$raw = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64}'))\n$ok = [AgCredMan]::WriteUtf8('${target}', '${safeAcc}', $raw)\nif (-not $ok) { exit 2 }\n`;
      const res = spawnSyncImpl('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '-'], {
        input: script,
        encoding: 'utf8',
        timeout: 6000,
        windowsHide: true
      });
      return res.status === 0
        ? { ok: true, account: safeAcc }
        : { ok: false, error: (res.stderr || `CredWrite exit ${res.status}`).trim() };
    },

    deleteWindowsSystemCredential(account = KEYRING_UNIFIED_ACCOUNT) {
      if (platform !== 'win32' || disableOsKeyring) return { ok: false, skipped: true };
      const safeAcc = sanitizeKeyringAccountName(account);
      const target = `${KEYRING_SERVICE}:${safeAcc}`;
      const script = `${WIN_CREDMGR_PS_PREFIX}\n$ok = [AgCredMan]::Delete('${target}')\nif (-not $ok) { exit 2 }\n`;
      const res = spawnSyncImpl('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '-'], {
        input: script,
        encoding: 'utf8',
        timeout: 6000,
        windowsHide: true
      });
      return res.status === 0
        ? { ok: true, account: safeAcc }
        : { ok: false, error: (res.stderr || `CredDelete exit ${res.status}`).trim() };
    },

    readMacKeychainCredential(account = KEYRING_CLASSIC_ACCOUNT) {
      if (platform !== 'darwin' || disableOsKeyring) return null;
      const safeAcc = sanitizeKeyringAccountName(account);
      try {
        const out = execFileSync('/usr/bin/security', ['find-generic-password', '-s', KEYRING_SERVICE, '-a', safeAcc, '-w'], { encoding: 'utf8', timeout: 4000, windowsHide: true }).trim();
        return parseKeyringSecretString(out);
      } catch {
        return null;
      }
    },

    writeMacKeychainCredential(payloadObj, account = KEYRING_CLASSIC_ACCOUNT) {
      if (platform !== 'darwin' || disableOsKeyring) return { ok: false, skipped: true };
      const safeAcc = sanitizeKeyringAccountName(account);
      try {
        const jsonStr = typeof payloadObj === 'string' ? payloadObj : JSON.stringify(payloadObj);
        const encoded = `go-keyring-base64:${Buffer.from(jsonStr, 'utf8').toString('base64')}`;
        execFileSync('/usr/bin/security', ['add-generic-password', '-U', '-s', KEYRING_SERVICE, '-a', safeAcc, '-w', encoded], { timeout: 5000, windowsHide: true });
        return { ok: true, account: safeAcc };
      } catch (e) {
        return { ok: false, error: e.message };
      }
    },

    deleteMacKeychainCredential(account = KEYRING_UNIFIED_ACCOUNT) {
      if (platform !== 'darwin' || disableOsKeyring) return { ok: false, skipped: true };
      const safeAcc = sanitizeKeyringAccountName(account);
      try {
        execFileSync('/usr/bin/security', ['delete-generic-password', '-s', KEYRING_SERVICE, '-a', safeAcc], { timeout: 4000, stdio: 'ignore', windowsHide: true });
        return { ok: true, account: safeAcc };
      } catch {
        return { ok: true, account: safeAcc, notFound: true };
      }
    },

    readLinuxSecretCredential(account = KEYRING_CLASSIC_ACCOUNT) {
      if (platform !== 'linux' || disableOsKeyring) return null;
      const safeAcc = sanitizeKeyringAccountName(account);
      if (typeof linuxSecretBackend?.read === 'function') {
        try {
          const raw = linuxSecretBackend.read(safeAcc);
          if (raw === null || raw === undefined) return null;
          return typeof raw === 'object' ? raw : parseKeyringSecretString(raw);
        } catch {
          return null;
        }
      }
      try {
        const stRes = spawnSyncImpl('secret-tool', ['lookup', 'service', LINUX_KEYRING_SERVICE, 'username', safeAcc], {
          encoding: 'utf8',
          timeout: 4000,
          windowsHide: true
        });
        if (stRes && stRes.status === 0 && stRes.stdout) {
          return parseKeyringSecretString(stRes.stdout);
        }
        if (stRes && !stRes.error && stRes.status === 1) {
          return null;
        }
      } catch { }
      const readPy = safeAcc === LINUX_KEYRING_USER ? LINUX_SECRET_READ_PY : buildLinuxSecretReadPy(safeAcc);
      for (const pyBin of ['python3', '/usr/bin/python3']) {
        try {
          const pyRes = spawnSyncImpl(pyBin, ['-c', readPy], {
            encoding: 'utf8',
            timeout: 5000,
            windowsHide: true
          });
          if (pyRes && pyRes.status === 0 && pyRes.stdout) {
            return parseKeyringSecretString(pyRes.stdout);
          }
          if (pyRes && !pyRes.error && pyRes.status === 3) {
            return null;
          }
        } catch { }
      }
      return null;
    },

    writeLinuxSecretCredential(payloadObj, account = KEYRING_CLASSIC_ACCOUNT) {
      if (platform !== 'linux' || disableOsKeyring) return { ok: false, skipped: true };
      const safeAcc = sanitizeKeyringAccountName(account);
      const label = `Password for '${safeAcc}' on '${LINUX_KEYRING_SERVICE}'`;
      const jsonStr = typeof payloadObj === 'string' ? payloadObj : JSON.stringify(payloadObj);
      if (typeof linuxSecretBackend?.write === 'function') {
        try {
          const res = linuxSecretBackend.write(jsonStr, payloadObj, safeAcc);
          return (res && typeof res === 'object' && 'ok' in res) ? res : { ok: Boolean(res !== false), backend: 'mock', account: safeAcc };
        } catch (e) {
          return { ok: false, error: e?.message || String(e) };
        }
      }
      let lastErr = '';
      try {
        const stRes = spawnSyncImpl(
          'secret-tool',
          ['store', `--label=${label}`, 'service', LINUX_KEYRING_SERVICE, 'username', safeAcc],
          { input: jsonStr, encoding: 'utf8', timeout: 5000, windowsHide: true }
        );
        if (stRes && stRes.status === 0) {
          return { ok: true, backend: 'secret-tool', account: safeAcc };
        }
        if (stRes?.error?.code !== 'ENOENT') {
          lastErr = String(stRes?.stderr || stRes?.error?.message || '').trim();
        }
      } catch (e) {
        lastErr = e?.message || String(e);
      }
      const writePy = safeAcc === LINUX_KEYRING_USER ? LINUX_SECRET_WRITE_PY : buildLinuxSecretWritePy(safeAcc);
      for (const pyBin of ['python3', '/usr/bin/python3']) {
        try {
          const pyRes = spawnSyncImpl(pyBin, ['-c', writePy], {
            input: jsonStr,
            encoding: 'utf8',
            timeout: 6000,
            windowsHide: true
          });
          if (pyRes && pyRes.status === 0) {
            return { ok: true, backend: pyBin, account: safeAcc };
          }
          if (pyRes && !pyRes.error && pyRes.status !== 4) {
            lastErr = String(pyRes.stderr || `exit ${pyRes.status}`).trim();
          }
        } catch (e) {
          lastErr = e?.message || String(e);
        }
      }
      return {
        ok: false,
        error: `未找到可用的 Linux Secret Service 工具或密钥环未解锁（需安装 libsecret-tools 或 python3-secretstorage / python3-gi）${lastErr ? `: ${lastErr}` : ''}`
      };
    },

    deleteLinuxSecretCredential(account = KEYRING_UNIFIED_ACCOUNT) {
      if (platform !== 'linux' || disableOsKeyring) return { ok: false, skipped: true };
      const safeAcc = sanitizeKeyringAccountName(account);
      if (typeof linuxSecretBackend?.delete === 'function') {
        try {
          const res = linuxSecretBackend.delete(safeAcc);
          return (res && typeof res === 'object' && 'ok' in res) ? res : { ok: Boolean(res !== false), account: safeAcc };
        } catch (e) {
          return { ok: false, error: e?.message || String(e) };
        }
      }
      try {
        const stRes = spawnSyncImpl('secret-tool', ['clear', 'service', LINUX_KEYRING_SERVICE, 'username', safeAcc], {
          encoding: 'utf8',
          timeout: 4000,
          windowsHide: true
        });
        if (stRes && (stRes.status === 0 || stRes.status === 1)) {
          return { ok: true, account: safeAcc };
        }
      } catch { }
      const delPy = buildLinuxSecretDeletePy(safeAcc);
      for (const pyBin of ['python3', '/usr/bin/python3']) {
        try {
          const pyRes = spawnSyncImpl(pyBin, ['-c', delPy], {
            encoding: 'utf8',
            timeout: 5000,
            windowsHide: true
          });
          if (pyRes && pyRes.status === 0) {
            return { ok: true, account: safeAcc };
          }
        } catch { }
      }
      return { ok: true, account: safeAcc, skipped: true };
    },

    readOsCredentialSlot(account = KEYRING_CLASSIC_ACCOUNT) {
      if (platform === 'win32') return this.readWindowsSystemCredential(account);
      if (platform === 'darwin') return this.readMacKeychainCredential(account);
      if (platform === 'linux') return this.readLinuxSecretCredential(account);
      return null;
    },

    writeOsCredentialSlot(payloadObj, account = KEYRING_CLASSIC_ACCOUNT) {
      if (platform === 'win32') return this.writeWindowsSystemCredential(payloadObj, account);
      if (platform === 'darwin') return this.writeMacKeychainCredential(payloadObj, account);
      if (platform === 'linux') return this.writeLinuxSecretCredential(payloadObj, account);
      return { ok: false, skipped: true };
    },

    deleteOsCredentialSlot(account = KEYRING_UNIFIED_ACCOUNT) {
      if (platform === 'win32') return this.deleteWindowsSystemCredential(account);
      if (platform === 'darwin') return this.deleteMacKeychainCredential(account);
      if (platform === 'linux') return this.deleteLinuxSecretCredential(account);
      return { ok: false, skipped: true };
    },

    readSlottedCredentials({ includeSecondary = true } = {}) {
      const unifiedActive = isUnifiedSessionActive();
      const scopeInfo = readCredentialUserScope();
      const readSlotWithFallback = (baseAccount, fileFallbackPath, slotName) => {
        let cred = this.readOsCredentialSlot(baseAccount);
        if (!hasUsableCredToken(cred) && !cred && scopeInfo.scope && !disableOsKeyring) {
          const scoped = this.readOsCredentialSlot(`${baseAccount}-${scopeInfo.scope}`);
          if (hasUsableCredToken(scoped)) cred = scoped;
        }
        if (!hasUsableCredToken(cred) && !cred && fs.existsSync(fileFallbackPath)) {
          const fileCred = readJsonSafe(fileFallbackPath, null);
          if (hasUsableCredToken(fileCred)) cred = fileCred;
        }
        return cred && typeof cred === 'object' ? annotateCredSlot(cred, slotName) : cred;
      };
      let classic = null;
      let unified = null;
      if (unifiedActive) {
        unified = readSlotWithFallback(KEYRING_UNIFIED_ACCOUNT, jetskiUnifiedTokenPath, 'unified');
        if (includeSecondary || !hasUsableCredToken(unified)) {
          classic = readSlotWithFallback(KEYRING_CLASSIC_ACCOUNT, jetskiTokenPath, 'classic');
        }
      } else {
        classic = readSlotWithFallback(KEYRING_CLASSIC_ACCOUNT, jetskiTokenPath, 'classic');
        if (includeSecondary) {
          unified = readSlotWithFallback(KEYRING_UNIFIED_ACCOUNT, jetskiUnifiedTokenPath, 'unified');
        }
      }
      return {
        unifiedActive,
        userScope: scopeInfo.scope || null,
        classic,
        unified
      };
    },

    readActiveCredential({ expectedEmail = '' } = {}) {
      const normExpected = normalizeEmail(expectedEmail || '');
      const unifiedActive = isUnifiedSessionActive();
      const primarySlot = unifiedActive ? 'unified' : 'classic';
      const secondarySlot = unifiedActive ? 'classic' : 'unified';
      const primaryAcc = primarySlot === 'unified' ? KEYRING_UNIFIED_ACCOUNT : KEYRING_CLASSIC_ACCOUNT;
      const secondaryAcc = secondarySlot === 'unified' ? KEYRING_UNIFIED_ACCOUNT : KEYRING_CLASSIC_ACCOUNT;
      const primaryFile = primarySlot === 'unified' ? jetskiUnifiedTokenPath : jetskiTokenPath;
      const secondaryFile = secondarySlot === 'unified' ? jetskiTokenPath : jetskiUnifiedTokenPath;
      const scopeInfo = readCredentialUserScope();

      const readOne = (baseAcc, filePath, slotName) => {
        let c = this.readOsCredentialSlot(baseAcc);
        if (!hasUsableCredToken(c) && !c && scopeInfo.scope && !disableOsKeyring) {
          const scoped = this.readOsCredentialSlot(`${baseAcc}-${scopeInfo.scope}`);
          if (hasUsableCredToken(scoped)) c = scoped;
        }
        if (!hasUsableCredToken(c) && !c && fs.existsSync(filePath)) {
          const fileCred = readJsonSafe(filePath, null);
          if (hasUsableCredToken(fileCred)) c = fileCred;
        }
        return c && typeof c === 'object' ? annotateCredSlot(c, slotName) : c;
      };

      const primaryCred = readOne(primaryAcc, primaryFile, primarySlot);
      const primaryUsable = hasUsableCredToken(primaryCred);
      const primaryEmail = extractCredEmail(primaryCred);
      if (primaryUsable && (!normExpected || !primaryEmail || primaryEmail === normExpected)) {
        return primaryCred;
      }
      if (primaryCred && !primaryUsable && !normExpected && !unifiedActive) {
        return primaryCred;
      }
      const secondaryCred = readOne(secondaryAcc, secondaryFile, secondarySlot);
      const secondaryUsable = hasUsableCredToken(secondaryCred);
      const secondaryEmail = extractCredEmail(secondaryCred);
      if (normExpected && secondaryUsable && secondaryEmail === normExpected) {
        return secondaryCred;
      }
      if (primaryUsable) return primaryCred;
      if (secondaryUsable) return secondaryCred;
      return primaryCred || secondaryCred || null;
    },

    captureSnapshot() {
      const desktopResolved = resolveExistingStateDb(desktopDbCandidates);
      const ideResolved = resolveExistingStateDb(ideDbCandidates);
      const scopeInfo = readCredentialUserScope();
      const winCred = this.readWindowsSystemCredential(KEYRING_CLASSIC_ACCOUNT);
      const winCredUnified = this.readWindowsSystemCredential(KEYRING_UNIFIED_ACCOUNT);
      const macCred = this.readMacKeychainCredential(KEYRING_CLASSIC_ACCOUNT);
      const macCredUnified = this.readMacKeychainCredential(KEYRING_UNIFIED_ACCOUNT);
      const linuxCred = this.readLinuxSecretCredential(KEYRING_CLASSIC_ACCOUNT);
      const linuxCredUnified = this.readLinuxSecretCredential(KEYRING_UNIFIED_ACCOUNT);
      const unifiedFlags = readUnifiedSessionFlags();
      const scopedSlots = {};
      if (scopeInfo.scope && !disableOsKeyring) {
        const cName = `${KEYRING_CLASSIC_ACCOUNT}-${scopeInfo.scope}`;
        const uName = `${KEYRING_UNIFIED_ACCOUNT}-${scopeInfo.scope}`;
        const sc = this.readOsCredentialSlot(cName);
        const su = this.readOsCredentialSlot(uName);
        if (sc !== null) scopedSlots[cName] = sc;
        if (su !== null) scopedSlots[uName] = su;
      }
      const snap = {
        capturedAtMs: Date.now(),
        platform,
        hadSlotSnapshot: true,
        winCred,
        winCredUnified,
        macCred,
        macCredUnified,
        linuxCred,
        linuxCredUnified,
        scopedSlots,
        unifiedFlags,
        unifiedSessionActive: unifiedFlags.some(f => f.exists),
        credentialUserScope: scopeInfo.scope || null,
        appStorageRaw: fs.existsSync(appStoragePath) ? (() => { try { return fs.readFileSync(appStoragePath, 'utf8'); } catch { return null; } })() : null,
        desktopDbPath: desktopResolved.exists ? desktopResolved.path : null,
        ideDbPath: ideResolved.exists ? ideResolved.path : null,
        desktopDbRows: desktopResolved.exists
          ? readStateDbItems(desktopResolved.path, [
              'antigravityUnifiedStateSync.oauthToken',
              'antigravityUnifiedStateSync.userStatus',
              'antigravityOnboarding'
            ])
          : {},
        ideDbRows: ideResolved.exists
          ? readStateDbItems(ideResolved.path, [
              'antigravityUnifiedStateSync.oauthToken',
              'antigravityUnifiedStateSync.userStatus',
              'antigravityOnboarding'
            ])
          : {},
        googleAccountsRaw: fs.existsSync(googleAccountsPath) ? fs.readFileSync(googleAccountsPath, 'utf8') : null,
        oauthCredsRaw: fs.existsSync(oauthCredsPath) ? fs.readFileSync(oauthCredsPath, 'utf8') : null,
        jetskiTokenRaw: fs.existsSync(jetskiTokenPath) ? fs.readFileSync(jetskiTokenPath, 'utf8') : null,
        jetskiUnifiedTokenRaw: fs.existsSync(jetskiUnifiedTokenPath) ? fs.readFileSync(jetskiUnifiedTokenPath, 'utf8') : null,
        cliTokenRaw: fs.existsSync(cliTokenPath) ? fs.readFileSync(cliTokenPath, 'utf8') : null
      };
      return snap;
    },

    applyCredential({ email, name, accessToken, refreshToken, expiresAt, idToken, oauthSlot, oauthClientKey, oauthClientId, writerId, authMethod }) {
      const expiryMs = expiresAt ? Date.parse(expiresAt) : Date.now() + 3600000;
      const expirySeconds = Math.floor((Number.isFinite(expiryMs) ? expiryMs : Date.now() + 3600000) / 1000);
      const isoExpiry = new Date(expirySeconds * 1000).toISOString();
      const targetSlot = inferOAuthSlot({ oauthSlot, oauthClientKey, oauthClientId });
      const targetAccount = targetSlot === 'unified' ? KEYRING_UNIFIED_ACCOUNT : KEYRING_CLASSIC_ACCOUNT;
      const secondaryAccount = targetSlot === 'unified' ? KEYRING_CLASSIC_ACCOUNT : KEYRING_UNIFIED_ACCOUNT;
      const resolvedAuthMethod = normalizeAuthMethod(authMethod, 'consumer');
      const unifiedFields = targetSlot === 'unified'
        ? {
          unified: true,
          writer_id: normalizeUnifiedWriterId(writerId) || generateUnifiedWriterId()
        }
        : {};

      let systemPayload = {
        token: {
          access_token: accessToken,
          token_type: 'Bearer',
          refresh_token: refreshToken,
          expiry: isoExpiry
        },
        auth_method: resolvedAuthMethod,
        ...unifiedFields,
        ...(email ? { id_token_email: email } : {}),
        ...(idToken ? { id_token: idToken } : {})
      };
      if (platform === 'win32' && idToken && Buffer.byteLength(JSON.stringify(systemPayload), 'utf8') > 2500) {
        systemPayload = {
          token: systemPayload.token,
          auth_method: resolvedAuthMethod,
          ...unifiedFields,
          ...(email ? { id_token_email: email } : {})
        };
      }

      const stepResults = { targetSlot };
      if (!disableOsKeyring && (platform === 'win32' || platform === 'darwin' || platform === 'linux')) {
        const stageName = platform === 'win32' ? 'windows_credmgr' : (platform === 'darwin' ? 'macos_keychain' : 'linux_keyring');
        stepResults.osCred = this.writeOsCredentialSlot(systemPayload, targetAccount);
        if (!stepResults.osCred.ok) return { ok: false, stage: stageName, ...stepResults };

        stepResults.secondaryOsCredCleanup = this.deleteOsCredentialSlot(secondaryAccount);
        const scopeInfo = readCredentialUserScope();
        if (scopeInfo.scope) {
          this.deleteOsCredentialSlot(`${secondaryAccount}-${scopeInfo.scope}`);
        }
      }

      try {
        stepResults.unifiedFlag = setUnifiedSessionFlag(targetSlot === 'unified');
      } catch (e) {
        stepResults.unifiedFlag = { ok: false, error: e?.message || String(e) };
      }

      stepResults.appStorageSync = syncAppStorageLastLoginEmail(email);

      const oauthTopicB64 = buildUnifiedOAuthTokenTopicBase64({ accessToken, refreshToken, expirySeconds, idToken });
      const userTopicB64 = buildUnifiedUserStatusTopicBase64({ email, name });
      const dbEntries = {
        'antigravityUnifiedStateSync.oauthToken': oauthTopicB64,
        'antigravityUnifiedStateSync.userStatus': userTopicB64,
        'antigravityOnboarding': 'true'
      };
      const desktopResolved = resolveExistingStateDb(desktopDbCandidates);
      if (desktopResolved.exists) {
        const wrDesktop = writeStateDbItems(desktopResolved.path, dbEntries);
        stepResults.desktopDb = { ...wrDesktop, path: desktopResolved.path };
        if (!stepResults.desktopDb.ok) return { ok: false, stage: 'desktop_state_db', ...stepResults };
      } else {
        const isHubKeyringOnly = Boolean(stepResults.osCred?.ok || fs.existsSync(appStoragePath));
        stepResults.desktopDb = {
          ok: true,
          skipped: true,
          reason: isHubKeyringOnly ? 'hub_keyring_only' : 'state_db_not_found',
          checkedPaths: desktopResolved.candidates,
          message: isHubKeyringOnly
            ? 'Standalone Hub 使用系统凭据槽位，无需 state.vscdb'
            : '未检测到 Desktop state.vscdb，已跳过并保留系统密钥环凭据同步'
        };
      }
      const ideResolved = resolveExistingStateDb(ideDbCandidates);
      if (ideResolved.exists) {
        const wrIde = writeStateDbItems(ideResolved.path, dbEntries);
        stepResults.ideDb = { ...wrIde, path: ideResolved.path };
      } else {
        stepResults.ideDb = {
          ok: true,
          skipped: true,
          reason: 'state_db_not_found',
          checkedPaths: ideResolved.candidates,
          message: '未检测到 IDE state.vscdb，已跳过'
        };
      }

      try {
        ensureDir(path.dirname(googleAccountsPath));
        const prevGa = readJsonSafe(googleAccountsPath, { active: '', old: [] }) || { active: '', old: [] };
        const oldList = Array.isArray(prevGa.old) ? prevGa.old.filter(Boolean) : [];
        if (prevGa.active && prevGa.active.toLowerCase() !== email.toLowerCase() && !oldList.includes(prevGa.active)) {
          oldList.push(prevGa.active);
        }
        atomicWriteJson(googleAccountsPath, { active: email, old: oldList }, { mode: 0o600 });

        atomicWriteJson(oauthCredsPath, {
          access_token: accessToken,
          refresh_token: refreshToken,
          token_type: 'Bearer',
          expiry_date: expirySeconds * 1000,
          scope: ANTIGRAVITY_OAUTH_SCOPES.join(' '),
          ...(idToken ? { id_token: idToken } : {})
        }, { mode: 0o600 });

        if (fs.existsSync(path.dirname(cliTokenPath))) {
          atomicWriteTextFile(cliTokenPath, JSON.stringify(systemPayload, null, 2), { mode: 0o600 });
        }
        if (targetSlot === 'unified') {
          if (fs.existsSync(jetskiUnifiedTokenPath) || fs.existsSync(jetskiTokenPath)) {
            atomicWriteTextFile(jetskiUnifiedTokenPath, JSON.stringify(systemPayload, null, 2), { mode: 0o600 });
          }
          if (fs.existsSync(jetskiTokenPath)) {
            try { fs.unlinkSync(jetskiTokenPath); } catch { }
          }
        } else {
          if (fs.existsSync(jetskiTokenPath) || fs.existsSync(jetskiUnifiedTokenPath)) {
            atomicWriteTextFile(jetskiTokenPath, JSON.stringify(systemPayload, null, 2), { mode: 0o600 });
          }
          if (fs.existsSync(jetskiUnifiedTokenPath)) {
            try { fs.unlinkSync(jetskiUnifiedTokenPath); } catch { }
          }
        }
        stepResults.cliFiles = { ok: true };
      } catch (e) {
        return { ok: false, stage: 'cli_files', error: e.message, ...stepResults };
      }

      return { ok: true, targetSlot, stepResults };
    },

    restoreSnapshot(snap) {
      if (!snap || typeof snap !== 'object') return { ok: false, error: '无有效回滚快照' };
      try {
        if (!disableOsKeyring) {
          const restoreSlot = (classicVal, unifiedVal, writeFn, deleteFn) => {
            if (classicVal) writeFn(classicVal, KEYRING_CLASSIC_ACCOUNT);
            else if (snap.hadSlotSnapshot) deleteFn(KEYRING_CLASSIC_ACCOUNT);
            if (unifiedVal) writeFn(unifiedVal, KEYRING_UNIFIED_ACCOUNT);
            else if (snap.hadSlotSnapshot) deleteFn(KEYRING_UNIFIED_ACCOUNT);
          };
          if (platform === 'win32') {
            restoreSlot(snap.winCred, snap.winCredUnified, (v, a) => this.writeWindowsSystemCredential(v, a), (a) => this.deleteWindowsSystemCredential(a));
          } else if (platform === 'darwin') {
            restoreSlot(snap.macCred, snap.macCredUnified, (v, a) => this.writeMacKeychainCredential(v, a), (a) => this.deleteMacKeychainCredential(a));
          } else if (platform === 'linux') {
            restoreSlot(snap.linuxCred, snap.linuxCredUnified, (v, a) => this.writeLinuxSecretCredential(v, a), (a) => this.deleteLinuxSecretCredential(a));
          }
          if (snap.scopedSlots && typeof snap.scopedSlots === 'object') {
            for (const [accName, val] of Object.entries(snap.scopedSlots)) {
              if (val) this.writeOsCredentialSlot(val, accName);
            }
          }
        }
        if (Array.isArray(snap.unifiedFlags)) {
          for (const f of snap.unifiedFlags) {
            if (!f?.path) continue;
            if (f.exists) {
              ensureDir(path.dirname(f.path));
              atomicWriteTextFile(f.path, typeof f.content === 'string' ? f.content : '', { mode: 0o600 });
            } else if (fs.existsSync(f.path)) {
              try { fs.unlinkSync(f.path); } catch { }
            }
          }
        }
        if (snap.appStorageRaw !== undefined && snap.appStorageRaw !== null && fs.existsSync(path.dirname(appStoragePath))) {
          atomicWriteTextFile(appStoragePath, snap.appStorageRaw);
        }
        const restoreDesktopPath = (snap.desktopDbPath && fs.existsSync(snap.desktopDbPath))
          ? snap.desktopDbPath
          : resolveExistingStateDb(desktopDbCandidates).path;
        if (restoreDesktopPath && fs.existsSync(restoreDesktopPath) && snap.desktopDbRows && Object.keys(snap.desktopDbRows).length > 0) {
          writeStateDbItems(restoreDesktopPath, snap.desktopDbRows);
        }
        const restoreIdePath = (snap.ideDbPath && fs.existsSync(snap.ideDbPath))
          ? snap.ideDbPath
          : resolveExistingStateDb(ideDbCandidates).path;
        if (restoreIdePath && fs.existsSync(restoreIdePath) && snap.ideDbRows && Object.keys(snap.ideDbRows).length > 0) {
          writeStateDbItems(restoreIdePath, snap.ideDbRows);
        }
        if (snap.googleAccountsRaw !== null) atomicWriteTextFile(googleAccountsPath, snap.googleAccountsRaw, { mode: 0o600 });
        else if (fs.existsSync(googleAccountsPath)) { try { fs.unlinkSync(googleAccountsPath); } catch { } }
        if (snap.oauthCredsRaw !== null) atomicWriteTextFile(oauthCredsPath, snap.oauthCredsRaw, { mode: 0o600 });
        else if (fs.existsSync(oauthCredsPath)) { try { fs.unlinkSync(oauthCredsPath); } catch { } }
        if (snap.jetskiTokenRaw !== null && fs.existsSync(path.dirname(jetskiTokenPath))) {
          atomicWriteTextFile(jetskiTokenPath, snap.jetskiTokenRaw, { mode: 0o600 });
        } else if (snap.jetskiTokenRaw === null && fs.existsSync(jetskiTokenPath)) {
          try { fs.unlinkSync(jetskiTokenPath); } catch { }
        }
        if (snap.jetskiUnifiedTokenRaw !== undefined) {
          if (snap.jetskiUnifiedTokenRaw !== null && fs.existsSync(path.dirname(jetskiUnifiedTokenPath))) {
            atomicWriteTextFile(jetskiUnifiedTokenPath, snap.jetskiUnifiedTokenRaw, { mode: 0o600 });
          } else if (snap.jetskiUnifiedTokenRaw === null && fs.existsSync(jetskiUnifiedTokenPath)) {
            try { fs.unlinkSync(jetskiUnifiedTokenPath); } catch { }
          }
        }
        if (snap.cliTokenRaw !== null && fs.existsSync(path.dirname(cliTokenPath))) {
          atomicWriteTextFile(cliTokenPath, snap.cliTokenRaw, { mode: 0o600 });
        } else if (snap.cliTokenRaw === null && fs.existsSync(cliTokenPath)) {
          try { fs.unlinkSync(cliTokenPath); } catch { }
        }
        return { ok: true };
      } catch (e) {
        return { ok: false, error: e.message };
      }
    }
  };
}

function openExternalUrlWithOsFallback(targetUrl, deps = {}) {
  const safeDeps = (deps && typeof deps === 'object') ? deps : {};
  const raw = String(targetUrl || '').trim();
  if (!raw || /[\r\n\t\x00-\x1f\x7f]/.test(raw)) return false;
  let cleanUrl = '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    cleanUrl = parsed.href;
  } catch {
    return false;
  }
  const hasInjectedElectronShell = safeDeps.electronShell !== undefined && safeDeps.electronShell !== null;
  const hasInjectedSpawn = typeof safeDeps.spawn === 'function'
    && safeDeps.spawn !== spawn
    && safeDeps.spawn !== childProcess.spawn;
  const envObj = safeDeps.env || process.env;
  const inTestEnv = String(envObj?.AG_METER_TEST_MODE || '').trim() === '1' || Boolean(envObj?.NODE_TEST_CONTEXT);
  if (inTestEnv && !hasInjectedElectronShell && !hasInjectedSpawn) {
    return false;
  }
  const electronShell = safeDeps.electronShell !== undefined
    ? safeDeps.electronShell
    : (() => {
      if (inTestEnv) return null;
      try {
        const electronMod = require('electron');
        return electronMod?.shell || null;
      } catch {
        return null;
      }
    })();
  if (electronShell && typeof electronShell.openExternal === 'function') {
    try {
      Promise.resolve(electronShell.openExternal(cleanUrl)).catch(() => { });
      return true;
    } catch { }
  }
  if (inTestEnv && !hasInjectedSpawn) {
    return false;
  }
  const spawnImpl = hasInjectedSpawn ? safeDeps.spawn : spawn;
  const platform = safeDeps.platform || process.platform;
  const spawnPowerShellFallback = () => {
    try {
      const psChild = spawnImpl(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', 'Start-Process -FilePath $env:AG_OPEN_URL'],
        {
          env: { ...envObj, AG_OPEN_URL: cleanUrl },
          detached: true,
          stdio: 'ignore',
          windowsHide: true
        }
      );
      if (psChild) {
        if (typeof psChild.on === 'function') psChild.on('error', () => { });
        if (typeof psChild.unref === 'function') psChild.unref();
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };
  try {
    let child = null;
    if (platform === 'win32') {
      try {
        child = spawnImpl('rundll32.exe', ['url.dll,FileProtocolHandler', cleanUrl], {
          detached: true,
          stdio: 'ignore',
          windowsHide: true
        });
      } catch {
        return spawnPowerShellFallback();
      }
      if (child) {
        let fallbackTriggered = false;
        if (typeof child.on === 'function') {
          child.on('error', () => {
            if (fallbackTriggered) return;
            fallbackTriggered = true;
            spawnPowerShellFallback();
          });
        }
        if (typeof child.unref === 'function') child.unref();
        return true;
      }
      return spawnPowerShellFallback();
    }
    if (platform === 'darwin') {
      child = spawnImpl('open', [cleanUrl], { detached: true, stdio: 'ignore', windowsHide: true });
    } else {
      child = spawnImpl('xdg-open', [cleanUrl], { detached: true, stdio: 'ignore', windowsHide: true });
    }
    if (child) {
      if (typeof child.on === 'function') child.on('error', () => { });
      if (typeof child.unref === 'function') child.unref();
      return true;
    }
    return false;
  } catch {
    return platform === 'win32' ? spawnPowerShellFallback() : false;
  }
}

async function fetchJsonWithProxy(urlStr, opts = {}, customFetch = null, proxyConfigOptions = {}) {
  const stage = opts.stage || 'http_request';
  const timeoutMs = Number(opts.timeoutMs) || 15000;
  let targetHost = '';
  try {
    targetHost = new URL(urlStr).hostname;
  } catch { }

  if (typeof customFetch === 'function') {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const startMs = Date.now();
    try {
      const res = await customFetch(urlStr, {
        method: opts.method || 'GET',
        headers: opts.headers || {},
        body: opts.body,
        signal: controller.signal
      });
      const text = await res.text();
      let json = null;
      try { json = text ? JSON.parse(text) : null; } catch { }
      return {
        ok: res.ok,
        status: res.status,
        text,
        json,
        diagnostics: {
          stage,
          targetHost,
          proxySource: 'custom_fetch',
          proxyProtocol: 'custom',
          proxyEndpoint: null,
          bypassMatched: false,
          httpStatus: res.status,
          durationMs: Date.now() - startMs
        }
      };
    } catch (e) {
      const err = (e instanceof Error) ? e : new Error(String(e || '请求失败'));
      err.stage = err.stage || stage;
      err.targetHost = err.targetHost || targetHost;
      if (!err.diagnostics) {
        err.diagnostics = {
          stage,
          targetHost,
          proxySource: 'custom_fetch',
          proxyProtocol: 'custom',
          proxyEndpoint: null,
          httpStatus: null,
          errorCode: err.code || 'FETCH_ERROR',
          durationMs: Date.now() - startMs
        };
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  const resolvedProxyUrl = opts.proxyUrl || proxyConfigOptions?.proxyUrl || undefined;
  return await requestWithProxyTunnel(urlStr, {
    method: opts.method || 'GET',
    headers: opts.headers || {},
    body: opts.body,
    timeoutMs,
    stage,
    ...(resolvedProxyUrl ? { proxyUrl: resolvedProxyUrl } : {}),
    proxyConfigOptions
  });
}

function attachStageErrorMeta(err, stage, targetHost, httpStatus, diagnostics) {
  const targetErr = (err instanceof Error) ? err : new Error(String(err || '请求失败'));
  targetErr.stage = targetErr.stage || stage;
  targetErr.targetHost = targetErr.targetHost || targetHost || diagnostics?.targetHost || null;
  if (httpStatus != null && targetErr.httpStatus == null) targetErr.httpStatus = httpStatus;
  if (diagnostics && !targetErr.diagnostics) targetErr.diagnostics = diagnostics;
  return targetErr;
}

async function exchangeOAuthCode(code, redirectUri, customFetch = null, oauthConfig = null, proxyConfigOptions = {}) {
  const cfg = oauthConfig || resolveAntigravityOAuthConfig();
  if (!cfg?.clientId || !cfg?.clientSecret) {
    throw attachStageErrorMeta(
      new Error('未检测到可用 OAuth 客户端配置；可通过“导入当前”或“导入 Tools”添加账号，或配置 AG_OAUTH_CLIENT_ID / AG_OAUTH_CLIENT_SECRET。'),
      'oauth_config',
      'oauth2.googleapis.com',
      null,
      null
    );
  }
  const params = new URLSearchParams({
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    code,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code'
  });
  let res;
  try {
    res = await fetchJsonWithProxy(OAUTH_TOKEN_URL, {
      method: 'POST',
      stage: 'token_exchange',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString()
    }, customFetch, proxyConfigOptions);
  } catch (e) {
    const diag = e?.diagnostics || {};
    const host = diag.targetHost || 'oauth2.googleapis.com';
    const cleanMsg = sanitizeDiagnosticErrorText(e);
    throw attachStageErrorMeta(
      new Error(`授权码换取 Token 网络失败 (${host}, 阶段: token_exchange): ${cleanMsg}`),
      'token_exchange',
      host,
      null,
      diag
    );
  }
  if (!res.ok || !res.json?.access_token) {
    const detail = sanitizeDiagnosticErrorText(res.json?.error_description || res.json?.error || res.text || 'unknown');
    throw attachStageErrorMeta(
      new Error(`OAuth Token 交换失败 (HTTP ${res.status}): ${detail.slice(0, 160)}`),
      'token_exchange',
      res.diagnostics?.targetHost || 'oauth2.googleapis.com',
      res.status,
      res.diagnostics
    );
  }
  return { ...res.json, _diagnostics: res.diagnostics || null };
}

async function refreshOAuthAccessToken(refreshToken, customFetch = null, oauthConfig = null, proxyConfigOptions = {}) {
  const cfg = oauthConfig || resolveAntigravityOAuthConfig();
  if (!cfg?.clientId || !cfg?.clientSecret) {
    throw attachStageErrorMeta(
      new Error('未检测到可用 OAuth 客户端配置，无法刷新 Token。'),
      'token_refresh',
      'oauth2.googleapis.com',
      null,
      null
    );
  }
  const params = new URLSearchParams({
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token'
  });
  let res;
  try {
    res = await fetchJsonWithProxy(OAUTH_TOKEN_URL, {
      method: 'POST',
      stage: 'token_refresh',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString()
    }, customFetch, proxyConfigOptions);
  } catch (e) {
    const diag = e?.diagnostics || {};
    const cleanReason = sanitizeDiagnosticErrorText(e);
    const directTimeoutHint = (diag.proxySource === 'direct' || diag.proxySource === 'direct_fallback')
      && /请求超时|ETIMEDOUT/i.test(cleanReason)
      ? '（未检测到可用代理，若使用代理软件请确认已开启系统代理、TUN 或插件免 TUN 代理）'
      : '';
    throw attachStageErrorMeta(
      new Error(`刷新 Token 网络失败 (${diag.targetHost || 'oauth2.googleapis.com'}): ${cleanReason}${directTimeoutHint}`),
      'token_refresh',
      diag.targetHost || 'oauth2.googleapis.com',
      null,
      diag
    );
  }
  if (!res.ok || !res.json?.access_token) {
    const errCode = String(res.json?.error || '').trim().toLowerCase();
    const errDesc = String(res.json?.error_description || '').trim().toLowerCase();
    const lower = String(res.text || '').toLowerCase();
    const isClientMismatch = errCode === 'invalid_client'
      || errCode === 'unauthorized_client'
      || errDesc.includes('client secret is invalid')
      || errDesc.includes('invalid client')
      || lower.includes('invalid_client')
      || (res.status === 401 && errCode !== 'invalid_grant' && !errDesc.includes('expired or revoked'));
    const isInvalidGrant = !isClientMismatch && (
      errCode === 'invalid_grant'
      || lower.includes('invalid_grant')
      || errDesc.includes('token has been expired or revoked')
      || errDesc.includes('bad_refresh_token')
    );
    const detail = sanitizeDiagnosticErrorText(res.json?.error_description || res.json?.error || res.text || 'unknown');
    const errMsg = isInvalidGrant
      ? `登录授权已过期或被撤销 (HTTP ${res.status}: ${detail.slice(0, 100)})，请点击「立即重新授权」重新完成 Google 登录`
      : (isClientMismatch
        ? `刷新 Token 失败 (HTTP ${res.status}: ${detail.slice(0, 100)})，登录凭据已失效或客户端不匹配，请点击「立即重新授权」或「添加账号」重新登录`
        : `刷新 Token 失败 (HTTP ${res.status}): ${detail.slice(0, 140)}`);
    const err = attachStageErrorMeta(
      new Error(errMsg),
      'token_refresh',
      res.diagnostics?.targetHost || 'oauth2.googleapis.com',
      res.status,
      res.diagnostics
    );
    err.oauthErrorCode = errCode || null;
    err.isClientMismatch = isClientMismatch;
    err.isAuthInvalid = isInvalidGrant;
    throw err;
  }
  return {
    accessToken: res.json.access_token,
    refreshToken: res.json.refresh_token || refreshToken,
    expiresAt: new Date(Date.now() + (Number(res.json.expires_in) || 3600) * 1000).toISOString(),
    idToken: res.json.id_token || '',
    oauthClientId: cfg.clientId,
    oauthClientKey: cfg.key || null
  };
}

function isSafeDataImageUri(raw) {
  if (typeof raw !== 'string') return false;
  const s = raw.trim();
  if (!s || s.length > 260000) return false;
  return /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(s);
}

function normalizeGoogleAvatarUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return '';
  const s = rawUrl.trim();
  if (!/^https?:\/\//i.test(s)) return '';
  if (/googleusercontent\.com/i.test(s)) {
    if (/=s\d+(-c)?$/i.test(s)) return s.replace(/=s\d+(-c)?$/i, '=s96-c');
    if (!/=s\d+/i.test(s) && !/\?/.test(s)) return `${s}=s96-c`;
  }
  return s;
}

function decodeJwtPicture(jwtStr) {
  if (typeof jwtStr !== 'string') return '';
  const parts = jwtStr.split('.');
  if (parts.length < 2) return '';
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : '';
    const json = JSON.parse(Buffer.from(b64 + pad, 'base64').toString('utf8'));
    const pic = json?.picture || json?.avatar_url || json?.photo_url || '';
    return typeof pic === 'string' ? pic.trim() : '';
  } catch {
    return '';
  }
}

function isAllowedAvatarFetchUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = String(parsed.hostname || '').toLowerCase();
    if (host === '127.0.0.1' || host === 'localhost' || host === '::1') return true;
    return parsed.protocol === 'https:' && (
      /(^|\.)googleusercontent\.com$/i.test(host)
      || /^lh\d+\.ggpht\.com$/i.test(host)
    );
  } catch {
    return false;
  }
}

async function fetchAvatarDataUriViaNode(rawUrl, customFetch = null, proxyConfigOptions = {}) {
  if (isSafeDataImageUri(rawUrl)) return String(rawUrl).trim();
  const targetUrl = normalizeGoogleAvatarUrl(rawUrl);
  if (!targetUrl || !isAllowedAvatarFetchUrl(targetUrl)) return null;
  const MAX_BYTES = 180 * 1024;
  const timeoutMs = 8000;

  if (typeof customFetch === 'function') {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await customFetch(targetUrl, {
        method: 'GET',
        headers: { Accept: 'image/webp,image/png,image/jpeg,image/*;q=0.8' },
        signal: controller.signal
      });
      if (!res || !res.ok) return null;
      const ctype = String(res.headers?.get?.('content-type') || 'image/jpeg').split(';')[0].trim().toLowerCase();
      if (!ctype.startsWith('image/')) return null;
      const buf = typeof res.arrayBuffer === 'function'
        ? Buffer.from(await res.arrayBuffer())
        : (typeof res.buffer === 'function' ? await res.buffer() : null);
      if (!buf || !buf.length || buf.length > MAX_BYTES) return null;
      return `data:${ctype};base64,${buf.toString('base64')}`;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  const proxyCfg = typeof resolveEffectiveProxyForRequest === 'function'
    ? resolveEffectiveProxyForRequest({ proxyConfigOptions })
    : (typeof detectProxyConfig === 'function' ? detectProxyConfig(proxyConfigOptions) : null);
  const tryFetchDirectOrEnv = async (urlToFetch, redirectsLeft = 3) => {
    if (redirectsLeft < 0) return null;
    let parsed;
    try { parsed = new URL(urlToFetch); } catch { return null; }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (typeof fetch === 'function' && (!proxyCfg || !proxyCfg.enabled)) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(urlToFetch, {
          method: 'GET',
          redirect: 'follow',
          headers: { Accept: 'image/webp,image/png,image/jpeg,image/*;q=0.8' },
          signal: controller.signal
        });
        if (!res.ok) return null;
        const ctype = String(res.headers.get('content-type') || 'image/jpeg').split(';')[0].trim().toLowerCase();
        if (!ctype.startsWith('image/')) return null;
        const buf = Buffer.from(await res.arrayBuffer());
        if (!buf.length || buf.length > MAX_BYTES) return null;
        return `data:${ctype};base64,${buf.toString('base64')}`;
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
      }
    }
    return await new Promise((resolve) => {
      try {
        const mod = parsed.protocol === 'https:' ? https : http;
        const req = mod.request(urlToFetch, {
          method: 'GET',
          headers: { Accept: 'image/webp,image/png,image/jpeg,image/*;q=0.8', 'User-Agent': 'AntigravityContextMeter/1.0' }
        }, (res) => {
          const code = Number(res.statusCode || 0);
          if ([301, 302, 303, 307, 308].includes(code) && res.headers?.location) {
            res.resume();
            const nextUrl = new URL(res.headers.location, urlToFetch).toString();
            void tryFetchDirectOrEnv(nextUrl, redirectsLeft - 1).then(resolve);
            return;
          }
          if (code < 200 || code >= 300) {
            res.resume();
            resolve(null);
            return;
          }
          const ctype = String(res.headers?.['content-type'] || 'image/jpeg').split(';')[0].trim().toLowerCase();
          if (!ctype.startsWith('image/')) {
            res.resume();
            resolve(null);
            return;
          }
          const chunks = [];
          let total = 0;
          res.on('data', (c) => {
            total += c.length;
            if (total > MAX_BYTES) {
              req.destroy();
              resolve(null);
              return;
            }
            chunks.push(c);
          });
          res.on('end', () => {
            if (total <= 0 || total > MAX_BYTES) return resolve(null);
            resolve(`data:${ctype};base64,${Buffer.concat(chunks).toString('base64')}`);
          });
          res.on('error', () => resolve(null));
        });
        req.setTimeout(timeoutMs, () => { try { req.destroy(); } catch { } resolve(null); });
        req.on('error', () => resolve(null));
        req.end();
      } catch {
        resolve(null);
      }
    });
  };

  if (proxyCfg && proxyCfg.enabled && typeof requestWithProxyTunnel === 'function') {
    try {
      const tunRes = await requestWithProxyTunnel(targetUrl, {
        method: 'GET',
        headers: { Accept: 'image/webp,image/png,image/jpeg,image/*;q=0.8' },
        timeoutMs,
        stage: 'avatar_fetch',
        binary: true,
        proxyConfigOptions
      });
      if (tunRes?.ok && Buffer.isBuffer(tunRes.buffer) && tunRes.buffer.length > 0 && tunRes.buffer.length <= MAX_BYTES) {
        const ctype = String(tunRes.headers?.['content-type'] || 'image/jpeg').split(';')[0].trim().toLowerCase();
        if (ctype.startsWith('image/')) {
          return `data:${ctype};base64,${tunRes.buffer.toString('base64')}`;
        }
      }
    } catch { }
  }
  return await tryFetchDirectOrEnv(targetUrl, 3);
}

async function fetchGoogleUserInfo(accessToken, customFetch = null, proxyConfigOptions = {}) {
  let res;
  try {
    res = await fetchJsonWithProxy(OAUTH_USERINFO_URL, {
      stage: 'userinfo_fetch',
      headers: { Authorization: `Bearer ${accessToken}` }
    }, customFetch, proxyConfigOptions);
  } catch (e) {
    const diag = e?.diagnostics || {};
    throw attachStageErrorMeta(
      new Error(`获取账号身份失败 (${diag.targetHost || 'www.googleapis.com'}): ${sanitizeDiagnosticErrorText(e)}`),
      'userinfo_fetch',
      diag.targetHost || 'www.googleapis.com',
      null,
      diag
    );
  }
  if (!res.ok || !res.json?.email) {
    throw attachStageErrorMeta(
      new Error(`获取 Google 用户信息失败 (HTTP ${res.status})`),
      'userinfo_fetch',
      res.diagnostics?.targetHost || 'www.googleapis.com',
      res.status,
      res.diagnostics
    );
  }
  const picRaw = res.json.picture || res.json.avatar_url || res.json.photo_url || null;
  return {
    email: normalizeEmail(res.json.email),
    name: String(res.json.name || res.json.given_name || res.json.email.split('@')[0] || ''),
    picture: typeof picRaw === 'string' && picRaw.trim() ? picRaw.trim() : null
  };
}

const DEFAULT_ANTIGRAVITY_CLIENT_VERSION = '2.36.0';
const CLIENT_VERSION_SEMVER_RE = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;
const CLIENT_VERSION_CACHE_TTL_MS = 60000;
let cachedDetectedClientVersion = null;
let cachedDetectedClientVersionAtMs = 0;

function normalizeDetectedClientVersion(raw) {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s || s === '0.0.0') return null;
  const cleaned = s.replace(/^v/i, '');
  return CLIENT_VERSION_SEMVER_RE.test(cleaned) ? cleaned : null;
}

function readClientVersionFromJsonFile(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return (
      normalizeDetectedClientVersion(parsed?.ideVersion)
      || normalizeDetectedClientVersion(parsed?.antigravityVersion)
      || normalizeDetectedClientVersion(parsed?.version)
    );
  } catch {
    return null;
  }
}

function readClientVersionFromInstallTarget(targetPath) {
  if (!targetPath || typeof targetPath !== 'string') return null;
  const resolved = path.resolve(targetPath);
  const baseDir = fs.existsSync(resolved) && fs.statSync(resolved).isFile()
    ? path.dirname(resolved)
    : resolved;

  const plainCandidates = [
    path.join(baseDir, 'resources', 'app', 'product.json'),
    path.join(baseDir, 'Contents', 'Resources', 'app', 'product.json'),
    path.join(baseDir, 'app', 'product.json'),
    path.join(baseDir, 'product.json'),
    path.join(baseDir, 'resources', 'app', 'package.json'),
    path.join(baseDir, 'Contents', 'Resources', 'app', 'package.json'),
    path.join(baseDir, 'app', 'package.json'),
    path.join(baseDir, 'package.json')
  ];
  for (const fp of plainCandidates) {
    const ver = readClientVersionFromJsonFile(fp);
    if (ver) return { version: ver, source: `file:${fp}` };
  }

  let asarPath = null;
  try {
    asarPath = typeof resolveAsarFromPathOrDir === 'function'
      ? resolveAsarFromPathOrDir(resolved)
      : null;
  } catch {
    asarPath = null;
  }
  if (!asarPath && resolved.toLowerCase().endsWith('.asar') && fs.existsSync(resolved)) {
    asarPath = resolved;
  }
  if (asarPath && fs.existsSync(asarPath) && builtinAsar && typeof builtinAsar.extractFile === 'function') {
    for (const innerName of ['product.json', 'package.json']) {
      try {
        const buf = builtinAsar.extractFile(asarPath, innerName);
        if (!buf) continue;
        const parsed = JSON.parse(buf.toString('utf8'));
        const ver = normalizeDetectedClientVersion(parsed?.ideVersion)
          || normalizeDetectedClientVersion(parsed?.antigravityVersion)
          || normalizeDetectedClientVersion(parsed?.version);
        if (ver) return { version: ver, source: `asar:${asarPath}#${innerName}` };
      } catch { }
    }
  }
  return null;
}

function readClientVersionFromLanguageServerArgs(options = {}) {
  const customReader = typeof options.readProcessArgs === 'function' ? options.readProcessArgs : null;
  const parseFromText = (text) => {
    const raw = String(text || '');
    const m = raw.match(/--override_ide_version(?:=|\s+)["']?([0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.-]+)?)["']?/);
    return m ? normalizeDetectedClientVersion(m[1]) : null;
  };
  if (customReader) {
    try {
      const ver = parseFromText(customReader());
      if (ver) return { version: ver, source: 'language_server_args' };
    } catch { }
    return null;
  }
  if (options.skipProcessProbe === true || process.env.AG_METER_TEST_MODE === '1') return null;
  try {
    if (process.platform === 'win32') {
      const out = execFileSync(
        'powershell.exe',
        ['-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"Name LIKE 'language_server%'\" | Select-Object -ExpandProperty CommandLine"],
        { encoding: 'utf8', timeout: 3000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
      );
      const ver = parseFromText(out);
      if (ver) return { version: ver, source: 'language_server_args' };
    } else {
      const out = execFileSync('ps', ['-eo', 'args'], { encoding: 'utf8', timeout: 2500, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
      const lsLines = out.split(/\r?\n/).filter(l => /language_server/i.test(l)).join('\n');
      const ver = parseFromText(lsLines);
      if (ver) return { version: ver, source: 'language_server_args' };
    }
  } catch { }
  return null;
}

function resolveAntigravityClientVersion(options = {}) {
  const explicitVer = normalizeDetectedClientVersion(options.clientVersion);
  if (explicitVer) return { version: explicitVer, source: 'explicit' };

  const hasExplicitPath = Boolean(options.installDir || options.asarPath);
  if (hasExplicitPath) {
    const fromTarget = readClientVersionFromInstallTarget(options.asarPath || options.installDir);
    if (fromTarget) return fromTarget;
    if (typeof options.readProcessArgs === 'function') {
      const fromArgs = readClientVersionFromLanguageServerArgs(options);
      if (fromArgs) return fromArgs;
    }
    return { version: DEFAULT_ANTIGRAVITY_CLIENT_VERSION, source: 'fallback' };
  }

  const nowMs = resolveAcctNowMs(options.nowMs);
  if (options.noCache !== true && cachedDetectedClientVersion && (nowMs - cachedDetectedClientVersionAtMs) < CLIENT_VERSION_CACHE_TTL_MS) {
    return cachedDetectedClientVersion;
  }

  let resolved = null;
  const envVer = normalizeDetectedClientVersion(process.env.AG_HOST_VERSION || process.env.AG_CLIENT_VERSION);
  if (envVer) {
    resolved = { version: envVer, source: 'env' };
  }
  if (!resolved && process.versions && process.versions.electron) {
    try {
      const electronMod = require('electron');
      const appVer = normalizeDetectedClientVersion(electronMod?.app?.getVersion?.());
      if (appVer) resolved = { version: appVer, source: 'electron_app' };
    } catch { }
  }
  if (!resolved) {
    try {
      const detectedAsar = typeof findAsarPath === 'function' ? findAsarPath(null) : null;
      if (detectedAsar) {
        resolved = readClientVersionFromInstallTarget(detectedAsar);
      }
    } catch { }
  }
  if (!resolved) {
    resolved = readClientVersionFromLanguageServerArgs(options);
  }
  if (!resolved) {
    try {
      const stateDir = options.stateDir || getStateDir();
      const instVer = readClientVersionFromJsonFile(path.join(stateDir, 'installation.json'));
      if (instVer) resolved = { version: instVer, source: 'installation_manifest' };
    } catch { }
  }
  if (!resolved) {
    resolved = { version: DEFAULT_ANTIGRAVITY_CLIENT_VERSION, source: 'fallback' };
  }

  if (options.noCache !== true) {
    cachedDetectedClientVersion = resolved;
    cachedDetectedClientVersionAtMs = nowMs;
  }
  return resolved;
}

function resetDetectedClientVersionCacheForTest() {
  cachedDetectedClientVersion = null;
  cachedDetectedClientVersionAtMs = 0;
}

function buildAntigravityCloudCodeUserAgent(options = {}) {
  const verInfo = resolveAntigravityClientVersion(options);
  const rawPlatform = typeof options.platform === 'string' && options.platform ? options.platform : process.platform;
  const rawArch = typeof options.arch === 'string' && options.arch ? options.arch : process.arch;
  const osTypeMap = { win32: 'windows', darwin: 'darwin', linux: 'linux' };
  const archMap = { x64: 'amd64', arm64: 'arm64', ia32: '386', arm: 'arm' };
  const uaOs = osTypeMap[rawPlatform] || rawPlatform;
  const uaArch = archMap[rawArch] || rawArch;
  return `antigravity/hub/${verInfo.version} (os_type=${uaOs}; arch=${uaArch})`;
}

async function fetchAccountQuotaViaCloudCode(accessToken, options = {}) {
  const customFetch = options.fetch || null;
  const proxyConfigOptions = {
    ...(options.proxyConfigOptions && typeof options.proxyConfigOptions === 'object' ? options.proxyConfigOptions : {}),
    ...(options.proxyUrl ? { proxyUrl: options.proxyUrl } : {})
  };
  const quotaStage = options.stage || 'quota_fetch';
  const nowMs = resolveAcctNowMs(options.nowMs);
  const ua = buildAntigravityCloudCodeUserAgent(options);
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    'User-Agent': ua,
    'Content-Type': 'application/json'
  };

  const explicitBaseUrl = options.baseUrl || (options.useDaily === false ? CLOUDCODE_PROD_URL : null);
  const loadEndpoints = explicitBaseUrl
    ? [explicitBaseUrl]
    : [CLOUDCODE_DAILY_URL, CLOUDCODE_SANDBOX_URL, CLOUDCODE_PROD_URL];
  const quotaEndpoints = explicitBaseUrl
    ? [explicitBaseUrl]
    : [CLOUDCODE_DAILY_URL, CLOUDCODE_SANDBOX_URL];

  let projectId = options.projectId || '';
  let rawTierId = null;
  let loadTargetHost = 'daily-cloudcode-pa.googleapis.com';

  for (const baseUrl of loadEndpoints) {
    let targetHost = 'daily-cloudcode-pa.googleapis.com';
    try { targetHost = new URL(baseUrl).hostname; } catch { }
    try {
      const loadRes = await fetchJsonWithProxy(`${baseUrl}/v1internal:loadCodeAssist`, {
        method: 'POST',
        stage: quotaStage,
        headers,
        body: JSON.stringify({
          metadata: {
            ideName: 'antigravity',
            ideType: 'ANTIGRAVITY',
            pluginType: 'GEMINI',
            updateChannel: 'stable'
          },
          mode: 'FULL_ELIGIBILITY_CHECK',
          ...(projectId ? { cloudaicompanionProject: projectId } : {})
        })
      }, customFetch, proxyConfigOptions);

      if (loadRes.ok && loadRes.json) {
        loadTargetHost = targetHost;
        const rawProj = loadRes.json.cloudaicompanionProject ?? loadRes.json.cloudaicompanion_project;
        if (typeof rawProj === 'string' && rawProj) {
          projectId = rawProj;
        } else if (rawProj?.id) {
          projectId = rawProj.id;
        }

        const pickTierSignal = (tierObj) => {
          if (typeof tierObj === 'string' && tierObj.trim()) return tierObj.trim();
          if (!tierObj || typeof tierObj !== 'object') return null;
          const parts = [
            tierObj.id,
            tierObj.name,
            tierObj.displayName,
            tierObj.display_name,
            tierObj.description
          ].filter((v) => typeof v === 'string' && v.trim());
          const multNum = Number(
            tierObj.quotaMultiplier
            ?? tierObj.quota_multiplier
            ?? tierObj.tierMultiplier
            ?? tierObj.tier_multiplier
            ?? tierObj.multiplier
          );
          if (Number.isFinite(multNum) && (multNum === 5 || multNum === 20)) {
            parts.push(`${multNum}x`);
          }
          if (!parts.length) return null;
          const joined = parts.join(' ');
          if (/(?:(?:^|[^0-9])(20|5)\s*(?:[x×](?:[^a-z0-9]|$)|倍)|ultra[_\-\s]*(20|5)(?:[x×]|[^0-9]|$))/i.test(joined)) return joined;
          return tierObj.id || tierObj.name || tierObj.displayName || tierObj.display_name || null;
        };
        const paidTier = loadRes.json.paidTier ?? loadRes.json.paid_tier;
        const currentTier = loadRes.json.currentTier ?? loadRes.json.current_tier;
        const rawAllowed = loadRes.json.allowedTiers ?? loadRes.json.allowed_tiers;
        const allowedTiers = Array.isArray(rawAllowed) ? rawAllowed : [];
        const isExplicitActiveAllowed = (t) => Boolean(
          t && typeof t === 'object' && (
            t.isActive === true || t.is_active === true
            || t.selected === true
            || t.isSubscribed === true || t.is_subscribed === true
            || t.entitled === true
          )
        );
        const activePaidAllowed = allowedTiers.find(t => isExplicitActiveAllowed(t) && /ultra|pro|plus|enterprise|team|standard[-_]tier|pay[\s_-]*as[\s_-]*you[\s_-]*go|\bpayg\b|business|workspace/i.test(`${t.id || ''} ${t.name || ''} ${t.displayName || t.display_name || ''}`));
        const activeAnyAllowed = allowedTiers.find(t => isExplicitActiveAllowed(t));
        const defaultNonFreeAllowed = allowedTiers.find(t => t && (t.isDefault === true || t.is_default === true) && t.id !== 'free-tier');
        const enterpriseOrTeamAllowed = allowedTiers.find(t => t && /enterprise|team|standard[-_]tier|pay[\s_-]*as[\s_-]*you[\s_-]*go|\bpayg\b/i.test(`${t.id || ''} ${t.name || ''} ${t.displayName || t.display_name || ''}`) && (t.isDefault === true || t.is_default === true || projectId));
        const defaultAllowed = allowedTiers.find(t => t && (t.isDefault === true || t.is_default === true));
        const freeAllowed = allowedTiers.find(t => t && t.id === 'free-tier');
        rawTierId =
          pickTierSignal(paidTier)
          || pickTierSignal(currentTier)
          || pickTierSignal(activePaidAllowed)
          || pickTierSignal(activeAnyAllowed)
          || pickTierSignal(defaultNonFreeAllowed)
          || pickTierSignal(enterpriseOrTeamAllowed)
          || pickTierSignal(defaultAllowed)
          || pickTierSignal(freeAllowed)
          || 'free-tier';
        break;
      } else if (loadRes.status === 401 || loadRes.status === 403) {
        const bodyText = String(loadRes.text || '');
        const susSig = detectAccountSuspendedSignal(bodyText);
        const err = attachStageErrorMeta(
          new Error(susSig ? `账号已被停用 (HTTP ${loadRes.status}): ${susSig.reason}` : `CloudCode 鉴权失效 (HTTP ${loadRes.status})`),
          quotaStage,
          targetHost,
          loadRes.status,
          loadRes.diagnostics
        );
        err.isAuthInvalid = !susSig;
        if (susSig) err.isSuspended = true;
        throw err;
      }
    } catch (e) {
      if (e.isAuthInvalid || e.isSuspended) throw e;
    }
  }

  const tierInfo = normalizeSubscriptionTierInfo(rawTierId);
  const payload = projectId ? { project: projectId } : {};

  let reqRes = null;
  let fallbackPartialRes = null;
  let lastQuotaErr = null;
  for (let i = 0; i < quotaEndpoints.length; i++) {
    const baseUrl = quotaEndpoints[i];
    let targetHost = 'daily-cloudcode-pa.googleapis.com';
    try { targetHost = new URL(baseUrl).hostname; } catch { }

    let availRes;
    let summaryRes;
    try {
      [availRes, summaryRes] = await Promise.all([
        fetchJsonWithProxy(`${baseUrl}/v1internal:fetchAvailableModels`, { method: 'POST', stage: quotaStage, headers, body: JSON.stringify(payload) }, customFetch, proxyConfigOptions),
        fetchJsonWithProxy(`${baseUrl}/v1internal:retrieveUserQuotaSummary`, { method: 'POST', stage: quotaStage, headers, body: JSON.stringify(payload) }, customFetch, proxyConfigOptions)
      ]);
    } catch (e) {
      const diag = e?.diagnostics || {};
      lastQuotaErr = attachStageErrorMeta(
        new Error(`CloudCode 配额请求网络失败 (${diag.targetHost || targetHost}): ${sanitizeDiagnosticErrorText(e)}`),
        quotaStage,
        diag.targetHost || targetHost,
        null,
        diag
      );
      continue;
    }

    const failedAuth = [summaryRes, availRes].find(r => r && (r.status === 401 || r.status === 403));
    if (failedAuth) {
      const bodyText = String(failedAuth.text || '');
      const lowText = bodyText.toLowerCase();
      const isValidation = lowText.includes('validation_required') || lowText.includes('verify your account') || lowText.includes('validation_url');
      const susSig = isValidation ? null : detectAccountSuspendedSignal(bodyText);
      const err = attachStageErrorMeta(
        new Error(
          susSig
            ? `账号服务已被停用 (HTTP ${failedAuth.status}): ${susSig.reason}`
            : (isValidation ? `账号需要验证身份 (HTTP ${failedAuth.status})` : `CloudCode 鉴权失效，需要重新登录 (HTTP ${failedAuth.status})`)
        ),
        quotaStage,
        targetHost,
        failedAuth.status,
        failedAuth.diagnostics
      );
      err.isAuthInvalid = failedAuth.status === 401 || (!susSig && !isValidation && failedAuth.status === 403);
      if (susSig) err.isSuspended = true;
      if (isValidation) err.isValidationRequired = true;
      throw err;
    }

    if (!availRes.ok && !summaryRes.ok) {
      const st = availRes.status || summaryRes.status;
      lastQuotaErr = attachStageErrorMeta(
        new Error(`CloudCode 配额请求失败 (HTTP ${st})`),
        quotaStage,
        targetHost,
        st,
        availRes.diagnostics || summaryRes.diagnostics
      );
      continue;
    }

    if (!summaryRes.ok) {
      if (!fallbackPartialRes) fallbackPartialRes = { availRes, summaryRes, targetHost };
      lastQuotaErr = attachStageErrorMeta(
        new Error(`CloudCode 额度汇总接口失败 (HTTP ${summaryRes.status ?? 'unknown'})`),
        quotaStage,
        targetHost,
        summaryRes.status ?? null,
        summaryRes.diagnostics || null
      );
      continue;
    }

    reqRes = { availRes, summaryRes, targetHost };
    break;
  }

  if (!reqRes && fallbackPartialRes) {
    reqRes = fallbackPartialRes;
  }

  if (!reqRes) {
    throw lastQuotaErr || attachStageErrorMeta(new Error('CloudCode 配额请求全部端点失败'), quotaStage, loadTargetHost, null, null);
  }

  const { availRes, summaryRes, targetHost } = reqRes;
  const modelsObj = availRes.ok && availRes.json?.models && typeof availRes.json.models === 'object' ? availRes.json.models : {};

  const officialSupportedIds = new Set();
  const rawAgentSorts = availRes.json?.agentModelSorts ?? availRes.json?.agent_model_sorts;
  const hasOfficialAgentSorts = Array.isArray(rawAgentSorts) && rawAgentSorts.length > 0;
  if (hasOfficialAgentSorts) {
    for (const sortItem of rawAgentSorts) {
      if (typeof sortItem === 'string' && sortItem.trim()) {
        officialSupportedIds.add(sortItem.trim().toLowerCase());
      } else if (sortItem && typeof sortItem === 'object' && Array.isArray(sortItem.groups)) {
        for (const grp of sortItem.groups) {
          const grpModelIds = grp?.modelIds ?? grp?.model_ids;
          if (Array.isArray(grpModelIds)) {
            for (const mid of grpModelIds) {
              if (typeof mid === 'string' && mid.trim()) officialSupportedIds.add(mid.trim().toLowerCase());
            }
          }
        }
      }
    }
  }
  const rawTopGrouped = availRes.json?.groupedModels ?? availRes.json?.grouped_models;
  const rawDeprecatedIds = new Set(
    (Array.isArray(availRes.json?.deprecatedModelIds) ? availRes.json.deprecatedModelIds : [])
      .map((id) => String(id || '').trim().toLowerCase())
      .filter(Boolean)
  );
  if (officialSupportedIds.size === 0 && rawTopGrouped && typeof rawTopGrouped === 'object' && !Array.isArray(rawTopGrouped)) {
    for (const [gKey, gVal] of Object.entries(rawTopGrouped)) {
      const baseId = String(gKey || '').trim().toLowerCase();
      if (!baseId) continue;
      officialSupportedIds.add(baseId);
      const levels = Array.isArray(gVal?.supportedThinkingLevels) ? gVal.supportedThinkingLevels : [];
      for (const lv of levels) {
        const suf = String(lv?.thinkingSuffix || '').trim().toLowerCase();
        if (suf) officialSupportedIds.add(`${baseId}-${suf}`);
      }
    }
  }

  let quotaSummaryData = summaryRes.ok ? (summaryRes.json?.response || summaryRes.json || null) : null;
  const hasDedicatedHeliumPool = hasDedicatedHeliumQuotaGroup(quotaSummaryData);
  const CORE_POOLS = new Set(['shared_gemini_main', 'shared_gemini_helium', 'shared_3p_pool', 'shared_gemini_argon', 'shared_gemini_carbon']);
  const clientModelConfigs = [];
  let hasAnyClaudeOrGptModel = false;
  let neonQuotaInfo = null;
  let carbonQuotaInfo = null;
  let hasNeonModel = false;
  let hasCarbonModel = false;
  let hasNeonOrchestrator = false;
  let hasCarbonOrchestrator = false;
  const rawModelEntries = Object.entries(modelsObj);

  for (const [k, v] of rawModelEntries) {
    if (!v || typeof v !== 'object') continue;
    if (v.isInternal === true || v.is_internal === true || v.disabled === true || v.isDisabled === true || v.is_disabled === true) continue;
    const mKey = String(k || '').trim().toLowerCase();
    const mModel = String(v.model || '').trim().toLowerCase();
    const dispName = String(v.displayName || v.display_name || k).trim();
    if (!mKey || rawDeprecatedIds.has(mKey)) continue;
    if (mKey.includes('-disabled') || mKey.endsWith('_disabled') || mKey === 'gemini-flash-worker-agy') continue;
    if ((mKey.startsWith('chat_') && /^chat_\d+$/.test(mKey)) || (mModel.startsWith('chat_') && /^chat_\d+$/.test(mModel))) continue;
    if (mKey.startsWith('tab_') || mModel.startsWith('tab_')) continue;
    if (isExternalCustomAccountModel(dispName, `${mKey} ${mModel}`, v)) continue;
    const isExplicitArgonEntry = /\bargon\b/i.test(`${mKey} ${mModel} ${dispName}`);
    if (!isExplicitArgonEntry && RETIRED_CAPABILITY_MODEL_RE.test(`${mKey} ${mModel} ${dispName}`)) continue;
    const isOrchEntry = /\borchestrator\b/i.test(mKey) || /^orchestrator\b/i.test(dispName);
    if (officialSupportedIds.size > 0 && !isOrchEntry && !officialSupportedIds.has(mKey) && !officialSupportedIds.has(mModel)) {
      continue;
    }

    const cfg = {
      modelId: k,
      label: dispName,
      modelOrAlias: { model: v.model || k },
      quotaInfo: v.quotaInfo || v.quota_info || null
    };

    const poolKey = resolveEffectiveSharedQuotaGroupKey(cfg, { hasDedicatedHeliumPool });
    if (!CORE_POOLS.has(poolKey)) {
      continue;
    }
    if (mKey.startsWith('claude') || mKey.startsWith('gpt') || poolKey === 'shared_3p_pool') {
      hasAnyClaudeOrGptModel = true;
    }
    if (/\bgemini-4-neon\b/i.test(mKey)) {
      hasNeonModel = true;
      if (!neonQuotaInfo && cfg.quotaInfo) neonQuotaInfo = cfg.quotaInfo;
    }
    if (/\bgemini-4-carbon\b/i.test(mKey)) {
      hasCarbonModel = true;
      if (!carbonQuotaInfo && cfg.quotaInfo) carbonQuotaInfo = cfg.quotaInfo;
    }
    if (mKey === 'gemini-pro-orchestrator-neon' || /orchestrator\s*\(neon\)/i.test(dispName)) hasNeonOrchestrator = true;
    if (mKey === 'gemini-pro-orchestrator' || /orchestrator\s*\(carbon\)/i.test(dispName)) hasCarbonOrchestrator = true;

    clientModelConfigs.push(cfg);
  }

  if (hasOfficialAgentSorts && officialSupportedIds.size > 0) {
    if (hasNeonModel && !hasNeonOrchestrator) {
      clientModelConfigs.push({
        modelId: 'gemini-pro-orchestrator-neon',
        label: 'Orchestrator (Neon)',
        modelOrAlias: { model: 'MODEL_PLACEHOLDER_M537' },
        quotaInfo: neonQuotaInfo
      });
    }
    if (hasCarbonModel && !hasCarbonOrchestrator) {
      clientModelConfigs.push({
        modelId: 'gemini-pro-orchestrator',
        label: 'Orchestrator (Carbon)',
        modelOrAlias: { model: 'MODEL_PLACEHOLDER_M667' },
        quotaInfo: carbonQuotaInfo
      });
    }
  }

  if (quotaSummaryData && Array.isArray(quotaSummaryData.groups) && rawModelEntries.length > 0 && !hasAnyClaudeOrGptModel) {
    quotaSummaryData = {
      ...quotaSummaryData,
      groups: quotaSummaryData.groups.filter((g) => {
        const gName = String(g?.displayName || g?.display_name || g?.name || '').toLowerCase();
        return !gName.includes('claude') && !gName.includes('gpt') && !gName.includes('3p');
      })
    };
  }

  const resolvedTierName = tierInfo.tierName || rawTierId || null;
  const userStatusCompat = {
    userStatus: {
      email: options.email || '',
      planStatus: resolvedTierName ? { planInfo: { planName: resolvedTierName, teamsTier: rawTierId || resolvedTierName } } : undefined,
      userTier: resolvedTierName ? { id: rawTierId || resolvedTierName, name: resolvedTierName } : undefined,
      cascadeModelConfigData: { clientModelConfigs }
    }
  };
  const summaryMissing = !summaryRes?.ok;
  const summaryError = summaryMissing
    ? `retrieveUserQuotaSummary failed (HTTP ${summaryRes?.status ?? 'unknown'})`
    : null;
  const snapshot = buildModelQuotaSnapshot({
    userStatusRes: userStatusCompat,
    ignoreDisabledQuotaMirrors: true,
    quotaSummaryRes: quotaSummaryData,
    cascadeModelConfigs: clientModelConfigs,
    clientModelSorts: hasOfficialAgentSorts ? rawAgentSorts : undefined,
    fetchMeta: {
      fetchedAtMs: nowMs,
      summaryMissing,
      error: summaryError,
      errorKind: summaryMissing ? 'quota_summary_failed' : null
    },
    nowMs
  });

  if (snapshot && clientModelConfigs.length > 0) {
    const seenAvail = new Set();
    const availableModels = [];
    for (const cfg of clientModelConfigs) {
      const rawLabel = String(cfg?.label || cfg?.modelId || '').trim();
      if (!rawLabel || RETIRED_CAPABILITY_MODEL_RE.test(rawLabel) || isExternalCustomAccountModel(rawLabel, cfg?.modelId || '', cfg)) continue;
      const label = /^orchestrator\b/i.test(rawLabel) ? rawLabel : normalizeCapabilityLabel(rawLabel);
      if (!label) continue;
      const low = label.toLowerCase();
      if (!seenAvail.has(low)) {
        seenAvail.add(low);
        availableModels.push(label);
      }
    }
    if (availableModels.length > 0) {
      snapshot.availableModels = availableModels.slice(0, 32);
      snapshot.verifiedAtMs = nowMs;
    }
  }

  return {
    projectId: projectId || null,
    tierId: rawTierId || null,
    tierCode: tierInfo.tierCode || null,
    tierName: resolvedTierName || snapshot?.planStatus?.tierName || null,
    targetHost,
    snapshot,
    verifiedModels: deriveVerifiedAccountModels(snapshot, {
      tierCode: tierInfo.tierCode || null,
      tierName: resolvedTierName || snapshot?.planStatus?.tierName || null,
      lastQuotaUpdatedAtMs: nowMs,
      quotaSource: 'cloudcode_direct'
    }),
    fetchedAtMs: nowMs
  };
}

function isTempIsolatedDir(dirPath) {
  if (!dirPath || typeof dirPath !== 'string') return false;
  try {
    const tmpBase = path.resolve(os.tmpdir()).toLowerCase();
    const resolved = path.resolve(dirPath).toLowerCase();
    return resolved === tmpBase || resolved.startsWith(tmpBase + path.sep);
  } catch {
    return false;
  }
}

function createAccountsManager(options = {}) {
  const explicitStateDir = options.stateDir || options.storageDir || '';
  const defaultStateDir = getStateDir();
  const stateDir = explicitStateDir || defaultStateDir;

  const pluginSettingsDir = options.agDir || options.targetDir || (
    explicitStateDir && path.resolve(explicitStateDir) !== path.resolve(defaultStateDir)
      ? explicitStateDir
      : undefined
  );
  const autoIsolateHome = !options.homeDir && Boolean(explicitStateDir && isTempIsolatedDir(explicitStateDir));
  const autoIsolateEnvHomeOnly = !options.homeDir && !explicitStateDir && Boolean(stateDir && isTempIsolatedDir(stateDir));
  const hasExplicitHomeDir = Boolean(options.homeDir);
  const homeDir = options.homeDir || ((autoIsolateHome || autoIsolateEnvHomeOnly) ? path.join(stateDir, '_isolated_home') : os.homedir());
  const resolvedAppDataDir = options.appDataDir || (autoIsolateHome ? path.join(stateDir, '_isolated_appdata') : undefined);
  const credStore = options.credentialStore || createDefaultSystemCredentialStore({
    platform: options.platform,
    homeDir: (hasExplicitHomeDir || autoIsolateHome || autoIsolateEnvHomeOnly) ? homeDir : undefined,
    isolateEnvAppData: hasExplicitHomeDir || autoIsolateHome,
    appDataDir: resolvedAppDataDir,
    desktopDbPath: options.desktopDbPath,
    ideDbPath: options.ideDbPath,
    disableOsKeyring: options.disableOsKeyring !== undefined
      ? Boolean(options.disableOsKeyring)
      : ((autoIsolateHome || autoIsolateEnvHomeOnly) && !options.linuxSecretBackend),
    linuxSecretBackend: options.linuxSecretBackend
  });
  const customFetch = options.fetch || null;
  const nowFn = typeof options.now === 'function' ? options.now : () => Date.now();
  const restartLanguageServersFn = options.restartLanguageServers || (() => require('./meter-enhance').restartLanguageServersAsync({ includeCli: false }));
  const getHostUserStatusFn = options.getHostUserStatus || null;
  const getHostProcessPidFn = typeof options.getHostProcessPid === 'function' ? options.getHostProcessPid : null;
  const getExecutionModeFn = typeof options.getExecutionMode === 'function'
    ? options.getExecutionMode
    : (() => (typeof options.executionMode === 'string' && options.executionMode.trim() ? options.executionMode.trim() : null));
  const checkHostBusyFn = options.checkHostBusy || null;
  const resolveHostPidSafe = () => {
    if (!getHostProcessPidFn) return null;
    try {
      const raw = Number(getHostProcessPidFn());
      return Number.isInteger(raw) && raw > 0 ? raw : null;
    } catch {
      return null;
    }
  };
  const resolveExecutionModeSafe = (overrideMode = null) => {
    if (typeof overrideMode === 'string' && overrideMode.trim()) return overrideMode.trim();
    try {
      const m = getExecutionModeFn();
      if (typeof m === 'string' && m.trim()) return m.trim();
    } catch { }
    return null;
  };
  const collector = options.collector || null;
  const oauthResolveOpts = {
    oauthClientId: options.oauthClientId,
    oauthClientSecret: options.oauthClientSecret,
    oauthClientConfigs: options.oauthClientConfigs,
    languageServerPath: options.languageServerPath
  };
  const externalToolsSqliteOpts = {
    ...(typeof options.getSqliteSyncCtor === 'function' ? { getSqliteSyncCtor: options.getSqliteSyncCtor } : {}),
    ...(typeof options.resolveSystemNodeBinary === 'function' ? { resolveSystemNodeBinary: options.resolveSystemNodeBinary } : {}),
    ...(typeof options.spawnSync === 'function' ? { spawnSync: options.spawnSync } : {}),
    ...(options.nodeBin ? { nodeBin: options.nodeBin } : {})
  };

  const storePath = path.join(stateDir, 'accounts_v1.json');
  const avatarsDir = path.join(stateDir, 'avatars');
  try { cleanupStaleAccountTempFiles(stateDir, { homeDir, appDataDir: resolvedAppDataDir }); } catch { }
  const switchLockPath = path.join(stateDir, 'account_switch.lock');
  const keepaliveLockPath = path.join(stateDir, 'cache_keepalive.lock');
  const avatarMemoryCache = new Map();
  let avatarHydratePromise = null;
  let lastAvatarHydrateAtMs = 0;

  let cachedQuotaLedgerApi = null;
  let cachedTaskQuotaApi = null;
  function ingestAccountQuotaSnapshotToLedgerSafe(snapshot, accountScopeKey, fetchedAtMs, triggerKind = 'poll', ingestOpts = {}) {
    try {
      const cleanScope = typeof accountScopeKey === 'string' ? accountScopeKey.trim().toLowerCase() : '';
      if (!/^acct_[a-z0-9_-]{1,64}$/i.test(cleanScope)) return;
      if (!Number.isSafeInteger(fetchedAtMs) || fetchedAtMs <= 0) return;
      const rawPools = Array.isArray(snapshot?.pools) ? snapshot.pools : [];
      if (!rawPools.length) return;
      const hasExplicitIsolation = Boolean(
        ingestOpts?.agDir
        || options.agDir
        || options.targetDir
        || (explicitStateDir && path.resolve(explicitStateDir) !== path.resolve(defaultStateDir))
        || process.env.AG_DIR
      );
      const isUnderNodeTest = Boolean(
        process.env.NODE_TEST_CONTEXT
        || (Array.isArray(process.execArgv) && process.execArgv.some(a => String(a) === '--test'))
      );
      if (isUnderNodeTest && !hasExplicitIsolation) return;

      const authPools = [];
      for (const p of rawPools) {
        if (!p || typeof p !== 'object' || p.noPermission || p.unavailableForAccounting) continue;
        if (p.sourceType === 'model_configs_only' || p.source === 'host_user_status') continue;
        const isExplicitSummary = p.sourceType === 'quota_summary_and_configs' || p.source === 'host_quota_summary';
        const validBuckets = (Array.isArray(p.buckets) ? p.buckets : []).filter(b => {
          if (!b || typeof b !== 'object' || b.disabled || b.unavailableForAccounting) return false;
          if (b.fractionSource === 'client_config' || b.source === 'host_user_status') return false;
          const frac = Number(b.remainingFraction);
          if (!Number.isFinite(frac) || frac < 0 || frac > 1) return false;
          if (isExplicitSummary && b.fractionSource && b.fractionSource !== 'fraction') return false;
          const hasReset = Number.isSafeInteger(Number(b.resetAtMs)) && Number(b.resetAtMs) > 0
            || (typeof (b.resetTimeIso || b.resetTime || b.reset_time) === 'string' && Boolean(String(b.resetTimeIso || b.resetTime || b.reset_time).trim()));
          return isExplicitSummary || hasReset;
        });
        if (!validBuckets.length) continue;
        authPools.push({
          ...p,
          sourceType: 'quota_summary_and_configs',
          buckets: validBuckets.map(b => ({ ...b, fractionSource: b.fractionSource || 'fraction' }))
        });
      }
      if (!authPools.length) return;

      if (!cachedQuotaLedgerApi) cachedQuotaLedgerApi = require('./meter-quota-ledger');
      if (!cachedTaskQuotaApi) cachedTaskQuotaApi = require('./meter-task-quota');
      const normalized = cachedTaskQuotaApi.normalizeHostQuotaSnapshot({
        ok: true,
        identityVerified: true,
        accountScopeKey: cleanScope,
        fetchedAtMs,
        snapshot: { ...snapshot, pools: authPools }
      }, { nowMs: fetchedAtMs, source: 'host_quota_summary' });
      if (!normalized || !normalized.isFresh) return;

      const overrideDir = ingestOpts?.agDir || options.agDir || options.targetDir || (
        explicitStateDir && path.resolve(explicitStateDir) !== path.resolve(defaultStateDir)
          ? explicitStateDir
          : ''
      );
      const ledgerJsonPath = overrideDir
        ? (overrideDir.endsWith('.json') ? overrideDir : path.join(overrideDir, 'pricing_ledger_v1.json'))
        : (process.env.AG_DIR
          ? path.join(process.env.AG_DIR, 'pricing_ledger_v1.json')
          : path.join(homeDir || process.env.USERPROFILE || os.homedir(), '.gemini', 'antigravity', 'pricing_ledger_v1.json'));
      cachedQuotaLedgerApi.ingestHostQuotaSnapshotToLedger(normalized, {
        stateDir,
        ledgerJsonPath,
        triggerKind,
        ...(Number.isFinite(ingestOpts?.tzOffsetMinutes) ? { tzOffsetMinutes: Number(ingestOpts.tzOffsetMinutes) } : {})
      });
    } catch {  }
  }

  const OVERVIEW_CACHE_TTL_MS = 1000;
  let mutationEpoch = 0;
  let overviewCache = null;
  const overviewCacheStats = { hits: 0, misses: 0 };

  function bumpMutationEpoch() {
    mutationEpoch += 1;
    overviewCache = null;
  }

  function cloneOverviewState(val) {
    if (typeof structuredClone === 'function') {
      return structuredClone(val);
    }
    return JSON.parse(JSON.stringify(val));
  }

  function resolveCustomPlanFilePath() {
    const baseDir = pluginSettingsDir || process.env.AG_DIR || path.join(homeDir, '.gemini', 'antigravity');
    return path.join(baseDir, 'custom_plan_v1.json');
  }

  function readFileStatStamp(filePath) {
    try {
      const st = fs.statSync(filePath);
      return `${st.mtimeMs}:${st.size}`;
    } catch {
      return 'missing';
    }
  }

  function readOverviewFilesStatSig() {
    return `${readFileStatStamp(storePath)}|${readFileStatStamp(resolveCustomPlanFilePath())}`;
  }

  function computeNextResetBoundaryMs(accountsList, refNowMs) {
    let minBoundary = Infinity;
    const considerIso = (iso) => {
      if (!iso || typeof iso !== 'string') return;
      const ts = Date.parse(iso);
      if (Number.isFinite(ts) && ts > refNowMs && ts < minBoundary) {
        minBoundary = ts;
      }
    };
    for (const acc of accountsList) {
      const pools = Array.isArray(acc?.quotaSnapshot?.pools) ? acc.quotaSnapshot.pools : [];
      for (const pl of pools) {
        considerIso(pl?.resetTimeIso || pl?.resetTime);
        const buckets = Array.isArray(pl?.buckets) ? pl.buckets : [];
        for (const b of buckets) {
          considerIso(b?.resetTimeIso || b?.resetTime);
        }
      }
    }
    return minBoundary;
  }

  function getAvatarCacheFilePath(emailOrScope) {
    const scopeKey = String(emailOrScope || '').startsWith('acct_')
      ? String(emailOrScope)
      : buildAccountScopeKey(emailOrScope);
    return path.join(avatarsDir, `${scopeKey}.datauri`);
  }

  const MAX_AVATAR_MEMORY_CACHE_ENTRIES = 64;
  const setBoundedAvatarCache = (key, val) => {
    if (avatarMemoryCache.has(key)) avatarMemoryCache.delete(key);
    avatarMemoryCache.set(key, val);
    while (avatarMemoryCache.size > MAX_AVATAR_MEMORY_CACHE_ENTRIES) {
      const oldest = avatarMemoryCache.keys().next().value;
      if (oldest === undefined) break;
      avatarMemoryCache.delete(oldest);
    }
  };

  function readCachedAvatarDataUri(emailOrScope) {
    const scopeKey = String(emailOrScope || '').startsWith('acct_')
      ? String(emailOrScope)
      : buildAccountScopeKey(emailOrScope);
    if (avatarMemoryCache.has(scopeKey)) {
      const hit = avatarMemoryCache.get(scopeKey);
      setBoundedAvatarCache(scopeKey, hit);
      return hit;
    }
    try {
      const fp = getAvatarCacheFilePath(scopeKey);
      if (fs.existsSync(fp)) {
        const raw = fs.readFileSync(fp, 'utf8').trim();
        if (isSafeDataImageUri(raw)) {
          setBoundedAvatarCache(scopeKey, raw);
          return raw;
        }
      }
    } catch { }
    return null;
  }

  function writeCachedAvatarDataUri(emailOrScope, dataUri) {
    if (!isSafeDataImageUri(dataUri)) return null;
    const scopeKey = String(emailOrScope || '').startsWith('acct_')
      ? String(emailOrScope)
      : buildAccountScopeKey(emailOrScope);
    const clean = String(dataUri).trim();
    const prev = avatarMemoryCache.get(scopeKey);
    setBoundedAvatarCache(scopeKey, clean);
    if (prev !== clean) {
      bumpMutationEpoch();
    }
    try {
      ensureDir(avatarsDir);
      const fp = getAvatarCacheFilePath(scopeKey);
      atomicWriteTextFile(fp, clean);
    } catch { }
    return clean;
  }

  async function resolveAndCacheAvatar(email, rawCandidate, opts = {}) {
    const clean = normalizeEmail(email);
    if (!clean) return null;
    if (isSafeDataImageUri(rawCandidate)) {
      return writeCachedAvatarDataUri(clean, rawCandidate);
    }
    const existingDisk = readCachedAvatarDataUri(clean);
    if (existingDisk && !opts.force) return existingDisk;
    if (typeof rawCandidate === 'string' && /^https?:\/\//i.test(rawCandidate.trim())) {
      const fetched = await fetchAvatarDataUriViaNode(rawCandidate.trim(), customFetch);
      if (fetched) return writeCachedAvatarDataUri(clean, fetched);
    }
    return existingDisk || null;
  }

  const debounceState = new Map();
  const autoSwitchDiagThrottle = new Map();
  const inFlightAccountRefresh = new Map();
  const accountRefreshBackoff = new Map();
  const accountRefreshStatus = new Map();
  let inFlightSwitch = null;
  let inFlightAutoSwitchEval = null;
  let switchCommitEpoch = 0;

  function bumpSwitchCommitEpoch() {
    switchCommitEpoch += 1;
    return switchCommitEpoch;
  }

  const OS_CRED_CACHE_TTL_MS = 30000;
  let osCredCache = { valid: false, fetchedAtMs: 0, value: null };

  function invalidateOsCredentialCache() {
    osCredCache = { valid: false, fetchedAtMs: 0, value: null };
  }

  function readOsCredentialCached({ force = false, expectedEmail = '' } = {}) {
    const now = Number(nowFn());
    const normExp = normalizeEmail(expectedEmail || '');
    if (
      !force
      && !normExp
      && osCredCache.valid
      && (now - osCredCache.fetchedAtMs) >= 0
      && (now - osCredCache.fetchedAtMs) < OS_CRED_CACHE_TTL_MS
    ) {
      return osCredCache.value;
    }
    let value = null;
    if (typeof credStore.readActiveCredential === 'function') {
      value = credStore.readActiveCredential({ expectedEmail: normExp });
    } else {
      const winCred = typeof credStore.readWindowsSystemCredential === 'function'
        ? credStore.readWindowsSystemCredential()
        : null;
      const macCred = typeof credStore.readMacKeychainCredential === 'function'
        ? credStore.readMacKeychainCredential()
        : null;
      const linuxCred = typeof credStore.readLinuxSecretCredential === 'function'
        ? credStore.readLinuxSecretCredential()
        : null;
      value = winCred || macCred || linuxCred || null;
    }
    if (!normExp) {
      osCredCache = { valid: true, fetchedAtMs: now, value };
    }
    return value;
  }

  function computeQuotaSnapshotSignature(snap) {
    if (!snap || !Array.isArray(snap.pools)) return '';
    return snap.pools
      .map(p => {
        const bSig = (Array.isArray(p.buckets) ? p.buckets : [])
          .map(b => `${b.windowKey || b.bucketId || ''}:${b.remainingFraction ?? 'n'}:${b.resetTimeIso || b.resetTime || ''}`)
          .sort()
          .join(',');
        return `${p.poolKey || ''}:${p.noPermission ? 1 : 0}:${p.remainingFraction ?? 'n'}:[${bSig}]`;
      })
      .sort()
      .join('|');
  }

  function setAccountRefreshStatus(emailOrScope, patch = {}) {
    const cleanEmail = normalizeEmail(emailOrScope);
    const scopeKey = cleanEmail ? buildAccountScopeKey(cleanEmail) : String(emailOrScope || '').trim();
    if (!scopeKey) return null;
    const prev = accountRefreshStatus.get(scopeKey) || {
      accountScopeKey: scopeKey,
      state: 'idle',
      updatedAtMs: 0,
      lastSuccessAtMs: null,
      unchanged: false,
      retryAtMs: null,
      error: null,
      reason: null
    };
    const next = { ...prev, ...patch, accountScopeKey: scopeKey };
    accountRefreshStatus.set(scopeKey, next);
    return next;
  }

  function getAccountRefreshStatus(emailOrScope) {
    const cleanEmail = normalizeEmail(emailOrScope);
    const scopeKey = cleanEmail ? buildAccountScopeKey(cleanEmail) : String(emailOrScope || '').trim();
    if (!scopeKey) return null;
    const cur = accountRefreshStatus.get(scopeKey);
    return cur ? { ...cur } : {
      accountScopeKey: scopeKey,
      state: 'idle',
      updatedAtMs: 0,
      lastSuccessAtMs: null,
      unchanged: false,
      retryAtMs: null,
      error: null,
      reason: null
    };
  }

  function logAutoSwitchDiag(store, stage, details = {}, minIntervalMs = 60000) {
    const key = `${stage}|${details.reason || ''}`;
    const now = Number(details.nowMs || Date.now());
    const last = autoSwitchDiagThrottle.get(key) || 0;
    if (minIntervalMs > 0 && (now - last) < minIntervalMs) return;
    if (autoSwitchDiagThrottle.has(key)) autoSwitchDiagThrottle.delete(key);
    autoSwitchDiagThrottle.set(key, now);
    while (autoSwitchDiagThrottle.size > 256) {
      const oldest = autoSwitchDiagThrottle.keys().next().value;
      if (oldest === undefined) break;
      autoSwitchDiagThrottle.delete(oldest);
    }
    try {
      const msgParts = [
        `stage=${stage}`,
        details.poolKey ? `pool=${details.poolKey}` : '',
        details.windowKey ? `win=${details.windowKey}` : '',
        details.syncState ? `sync=${details.syncState}` : '',
        details.remPct !== undefined && details.remPct !== null ? `rem=${details.remPct}%` : '',
        details.thresholdPct !== undefined && details.thresholdPct !== null ? `th=${details.thresholdPct}%` : '',
        details.candidateCount !== undefined ? `cands=${details.candidateCount}` : '',
        details.eligibleCount !== undefined ? `eligible=${details.eligibleCount}` : '',
        details.openWindowCount !== undefined ? `wins=${details.openWindowCount}` : '',
        details.reason ? `reason=${details.reason}` : ''
      ].filter(Boolean);
      recordDiag(store, {
        action: 'auto_switch',
        stage,
        ok: details.ok !== false,
        message: msgParts.join(' '),
        error: details.error || ''
      });
    } catch { }
  }

  const DIRECT_QUERY_DISABLED_ERROR = '需要开启「允许插件直接请求 Google 接口（有封号风险）」，或者切换到该账号';

  function readDirectGoogleFlagFromObj(obj) {
    if (!obj || typeof obj !== 'object') return undefined;
    const keys = [
      'directBackupAccountQuotaQueryEnabled',
      'directQueryEnabled',
      'allowDirectGoogleRequests',
      'directGoogleApiEnabled',
      'allowGoogleDirectApi'
    ];
    for (const k of keys) {
      if (typeof obj[k] === 'boolean') return obj[k];
    }
    return undefined;
  }

  function resolveManagerProxyConfig(callOpts = {}) {
    const baseOpts = (options.proxyConfigOptions && typeof options.proxyConfigOptions === 'object')
      ? { ...options.proxyConfigOptions }
      : {};
    const callProxyOpts = (callOpts && callOpts.proxyConfigOptions && typeof callOpts.proxyConfigOptions === 'object')
      ? { ...callOpts.proxyConfigOptions }
      : {};
    const merged = { ...baseOpts, ...callProxyOpts };
    const explicitProxyUrl = callOpts?.proxyUrl || merged.proxyUrl || options.proxyUrl || '';
    if (explicitProxyUrl) merged.proxyUrl = explicitProxyUrl;
    if (!merged.configPath) {
      for (const dirCand of [stateDir, pluginSettingsDir].filter(Boolean)) {
        const modCfg = path.join(dirCand, 'modules.json');
        if (fs.existsSync(modCfg)) {
          merged.configPath = modCfg;
          break;
        }
        const legacyProxyCfg = path.join(dirCand, 'proxy.json');
        if (fs.existsSync(legacyProxyCfg)) {
          merged.configPath = legacyProxyCfg;
          break;
        }
      }
    }
    if (!merged.homeDir && (hasExplicitHomeDir || autoIsolateHome || autoIsolateEnvHomeOnly)) {
      merged.homeDir = homeDir;
    }
    return merged;
  }

  function isDirectGoogleInternalApiEnabled(callOpts = {}) {
    const fromCall = readDirectGoogleFlagFromObj(callOpts);
    if (typeof fromCall === 'boolean') return fromCall;
    const fromOptions = readDirectGoogleFlagFromObj(options);
    if (typeof fromOptions === 'boolean') return fromOptions;
    try {
      const collectorMod = collector || require('./meter-collector');
      if (typeof collectorMod?.getPluginSettings === 'function') {
        const saved = collectorMod.getPluginSettings(pluginSettingsDir);
        const fromSaved = readDirectGoogleFlagFromObj(saved);
        if (typeof fromSaved === 'boolean') return fromSaved;
        const fromPrefs = readDirectGoogleFlagFromObj(saved?.uiPreferences);
        if (typeof fromPrefs === 'boolean') return fromPrefs;
      }
    } catch { }
    return false;
  }

  function isSwitchLockActive() {
    if (inFlightSwitch) return true;
    try {
      if (!fs.existsSync(switchLockPath)) return false;
      const existing = readJsonSafe(switchLockPath, null);
      return Boolean(existing && (Date.now() - Number(existing.acquiredAtMs || 0)) <= 25000);
    } catch {
      return false;
    }
  }

  function normalizeConsumedNoticeIds(rawList) {
    if (!Array.isArray(rawList)) return [];
    const seen = new Set();
    const out = [];
    for (const item of rawList) {
      const s = typeof item === 'string' ? item.trim() : '';
      if (!s || seen.has(s)) continue;
      seen.add(s);
      out.push(s);
    }
    return out.slice(-50);
  }

  function resolveAutoSwitchNoticeKey(lr) {
    if (!lr || typeof lr !== 'object') return '';
    if (typeof lr.noticeId === 'string' && lr.noticeId.trim()) {
      return lr.noticeId.trim();
    }
    const at = lr.atMs ?? '';
    const ver = lr.verifiedAtMs ?? '';
    const dst = normalizeEmail(lr.toEmail || '') || String(lr.targetEmailMasked || '').trim();
    if (!at && !ver && !dst) return '';
    return `legacy:${at}:${ver}:${dst}`;
  }

  function loadStore() {
    const backupStorePath = storePath.replace(/\.json$/i, '') + '.bak.json';
    let raw = readJsonSafe(storePath, null);
    if (!raw || typeof raw !== 'object') {
      let mainFileExists = false;
      try { mainFileExists = fs.existsSync(storePath); } catch { mainFileExists = false; }
      if (mainFileExists) {
        const bakRaw = readJsonSafe(backupStorePath, null);
        try {
          const corruptPath = storePath.replace(/\.json$/i, '') + `.corrupt-${Date.now()}.json`;
          for (let attempt = 0; attempt < 4; attempt++) {
            try {
              fs.renameSync(storePath, corruptPath);
              break;
            } catch (renErr) {
              if (!TRANSIENT_RENAME_ERROR_CODES.has(renErr?.code) || attempt === 3) throw renErr;
              sleepSyncBrief(15 * Math.pow(2, attempt));
            }
          }
          const dir = path.dirname(storePath);
          const prefix = path.basename(storePath).replace(/\.json$/i, '') + '.corrupt-';
          const files = fs.readdirSync(dir).filter(f => f.startsWith(prefix) && f.endsWith('.json')).sort();
          while (files.length > 3) {
            const oldest = files.shift();
            try { fs.unlinkSync(path.join(dir, oldest)); } catch { }
          }
        } catch { }
        if (bakRaw && typeof bakRaw === 'object') {
          raw = bakRaw;
          try {
            atomicWriteJson(storePath, bakRaw, { mode: 0o600 });
            bumpMutationEpoch();
          } catch { }
        }
      }
    }
    if (!raw || typeof raw !== 'object') {
      return {
        version: 1,
        activeAccountEmail: null,
        accounts: {},
        deletedAccounts: {},
        autoSwitch: { ...DEFAULT_AUTO_SWITCH_CONFIG },
        autoSwitchStatus: {
          state: 'disabled',
          lastCheckAtMs: null,
          lastSwitchAtMs: 0,
          lastResult: null,
          lastError: null,
          blockedReason: null,
          consumedNoticeIds: []
        },
        keepalive: { ...DEFAULT_KEEPALIVE_CONFIG },
        keepaliveState: {
          running: false,
          startedAtMs: null,
          requestsSent: 0,
          lastPingAtMs: null,
          stopReason: null,
          blockedReason: null,
          lastError: null,
          backoffUntilMs: 0
        },
        quotaIntervals: [],
        accountSessions: [],
        lastDiagnostics: []
      };
    }
    const deletedAccounts = {};
    if (raw.deletedAccounts && typeof raw.deletedAccounts === 'object' && !Array.isArray(raw.deletedAccounts)) {
      for (const [k, v] of Object.entries(raw.deletedAccounts)) {
        const cleanK = normalizeEmail(k);
        if (!cleanK) continue;
        deletedAccounts[cleanK] = {
          deletedAtMs: Number(v?.deletedAtMs || v || Date.now()),
          scopeKey: v?.scopeKey || buildAccountScopeKey(cleanK)
        };
      }
    }
    let normalizedAccounts = {};
    let inferredActiveEmail = raw.activeAccountEmail ? normalizeEmail(raw.activeAccountEmail) : null;
    if (Array.isArray(raw.accounts)) {
      for (const item of raw.accounts) {
        const cleanItemEmail = normalizeEmail(item?.email || '');
        if (!cleanItemEmail || deletedAccounts[cleanItemEmail]) continue;
        normalizedAccounts[cleanItemEmail] = {
          ...item,
          email: cleanItemEmail,
          accountScopeKey: item.accountScopeKey || buildAccountScopeKey(cleanItemEmail)
        };
        if (!inferredActiveEmail && item.isActive) inferredActiveEmail = cleanItemEmail;
      }
    } else if (raw.accounts && typeof raw.accounts === 'object') {
      for (const [k, item] of Object.entries(raw.accounts)) {
        const cleanItemEmail = normalizeEmail(item?.email || k);
        if (!cleanItemEmail || deletedAccounts[cleanItemEmail]) continue;
        normalizedAccounts[cleanItemEmail] = item;
      }
    }
    if (inferredActiveEmail && deletedAccounts[inferredActiveEmail]) {
      inferredActiveEmail = null;
    }
    const rawAutoSwitch = (raw.autoSwitch && typeof raw.autoSwitch === 'object') ? raw.autoSwitch : {};
    const mergedAutoSwitch = {
      ...DEFAULT_AUTO_SWITCH_CONFIG,
      ...rawAutoSwitch,
      autoRestartClient: rawAutoSwitch.autoRestartClient !== false
    };
    const hasExplicitLegacyPair = rawAutoSwitch.poolKey !== undefined || rawAutoSwitch.windowKey !== undefined;
    const legacyPairCheck = hasExplicitLegacyPair
      ? validateAutoSwitchQuotaTarget(mergedAutoSwitch.poolKey, mergedAutoSwitch.windowKey)
      : { valid: true };
    const migratedTargets = (!legacyPairCheck.valid)
      ? []
      : (Array.isArray(rawAutoSwitch.targets)
        ? normalizeAutoSwitchTargets(rawAutoSwitch.targets)
        : normalizeAutoSwitchTargets(undefined, mergedAutoSwitch.poolKey, mergedAutoSwitch.windowKey));
    mergedAutoSwitch.targets = migratedTargets;
    if (migratedTargets.length > 0) {
      const firstParsed = parseAutoSwitchTargetKey(migratedTargets[0]);
      if (firstParsed) {
        mergedAutoSwitch.poolKey = firstParsed.poolKey;
        mergedAutoSwitch.windowKey = firstParsed.windowKey;
      }
    }
    const loaded = {
      version: 1,
      activeAccountEmail: inferredActiveEmail || null,
      accounts: normalizedAccounts,
      deletedAccounts,
      autoSwitch: mergedAutoSwitch,
      autoSwitchStatus: {
        state: raw.autoSwitch?.enabled ? 'watching' : 'disabled',
        lastCheckAtMs: null,
        lastSwitchAtMs: 0,
        lastResult: null,
        lastError: null,
        blockedReason: null,
        ...(raw.autoSwitchStatus || {}),
        consumedNoticeIds: normalizeConsumedNoticeIds(raw.autoSwitchStatus?.consumedNoticeIds)
      },
      keepalive: { ...DEFAULT_KEEPALIVE_CONFIG, ...(raw.keepalive || {}) },
      keepaliveState: {
        running: false,
        startedAtMs: null,
        requestsSent: 0,
        lastPingAtMs: null,
        stopReason: null,
        blockedReason: null,
        lastError: null,
        backoffUntilMs: 0,
        ...(raw.keepaliveState || {})
      },
      quotaIntervals: Array.isArray(raw.quotaIntervals) ? raw.quotaIntervals : [],
      accountSessions: Array.isArray(raw.accountSessions) ? raw.accountSessions : [],
      lastDiagnostics: Array.isArray(raw.lastDiagnostics) ? raw.lastDiagnostics : []
    };
    if (!loaded.accountSessions.length && loaded.quotaIntervals.length) {
      loaded.accountSessions = deriveAccountSessionsFromStore(loaded);
    }
    let healedFalseAuthInvalid = false;
    for (const acc of Object.values(loaded.accounts)) {
      if (!acc || !acc.authInvalid) continue;
      const errLower = String(acc.authError || '').toLowerCase();
      const isFalseClientMismatch = Boolean(acc.credential?.refreshToken) && (
        errLower.includes('client secret is invalid')
        || errLower.includes('invalid_client')
        || errLower.includes('unauthorized_client')
      );
      if (isFalseClientMismatch) {
        acc.authInvalid = false;
        acc.authError = null;
        healedFalseAuthInvalid = true;
      }
    }
    if (healedFalseAuthInvalid) {
      try {
        atomicWriteJson(storePath, loaded, { mode: 0o600 });
        bumpMutationEpoch();
      } catch { }
    }
    return loaded;
  }

  function recordDiag(store, entry) {
    const clean = appendAccountDiagnostic(stateDir, entry);
    if (store && typeof store === 'object') {
      if (!Array.isArray(store.lastDiagnostics)) store.lastDiagnostics = [];
      store.lastDiagnostics.push(clean);
      if (store.lastDiagnostics.length > 20) store.lastDiagnostics = store.lastDiagnostics.slice(-20);
    }
    return clean;
  }

  const storeWriteLockPath = path.join(stateDir, 'accounts_v1.lock');
  const storeBackupPath = storePath.replace(/\.json$/i, '') + '.bak.json';

  function saveStore(store) {
    let lock = acquireSimpleLock(storeWriteLockPath, 8000);
    if (!lock.ok) {
      const deadline = Date.now() + 240;
      while (!lock.ok && Date.now() < deadline) {
        sleepSyncBrief(20);
        lock = acquireSimpleLock(storeWriteLockPath, 8000);
      }
    }
    try {
      try {
        if (fs.existsSync(storePath)) {
          const existingValid = readJsonSafe(storePath, null);
          if (existingValid && typeof existingValid === 'object') {
            atomicWriteJson(storeBackupPath, existingValid, { mode: 0o600 });
          }
        }
      } catch { }
      atomicWriteJson(storePath, store, { mode: 0o600 });
      bumpMutationEpoch();
    } finally {
      if (lock && lock.ok) lock.release();
    }
  }

  function acquireSimpleLock(lockPath, ttlMs = 15000) {
    ensureDir(path.dirname(lockPath));
    const lockToken = `${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    const now = Date.now();
    try {
      if (fs.existsSync(lockPath)) {
        const existing = readJsonSafe(lockPath, null);
        if (!existing || (now - Number(existing.acquiredAtMs || 0)) > ttlMs) {
          try { fs.unlinkSync(lockPath); } catch { }
        }
      }
      const fd = fs.openSync(lockPath, 'wx');
      fs.writeSync(fd, JSON.stringify({ pid: process.pid, token: lockToken, acquiredAtMs: now }));
      fs.closeSync(fd);
      return {
        ok: true,
        release() {
          try {
            const cur = readJsonSafe(lockPath, null);
            if (!cur || cur.token === lockToken) fs.unlinkSync(lockPath);
          } catch { }
        }
      };
    } catch {
      return { ok: false, reason: 'locked_by_another_window' };
    }
  }

  function normalizeSnapshotForView(rawSnap, tierContext = null) {
    if (!rawSnap || typeof rawSnap !== 'object') return null;
    if (!Array.isArray(rawSnap.pools)) return rawSnap;
    const normalizedPools = rawSnap.pools.map((pl) => {
      if (!pl || typeof pl !== 'object') return pl;
      const resetIso = pl.resetTimeIso || pl.resetTime || null;
      const buckets = Array.isArray(pl.buckets)
        ? pl.buckets.map((b) => {
          if (!b || typeof b !== 'object') return b;
          const bReset = b.resetTimeIso || b.resetTime || null;
          return {
            ...b,
            resetTime: bReset,
            resetTimeIso: bReset
          };
        })
        : [];
      return {
        ...pl,
        resetTime: resetIso,
        resetTimeIso: resetIso,
        buckets
      };
    });
    const fetchedAtMs = (rawSnap.fetchedAtMs !== null && rawSnap.fetchedAtMs !== undefined && rawSnap.fetchedAtMs !== '' && typeof rawSnap.fetchedAtMs !== 'boolean' && Number.isFinite(Number(rawSnap.fetchedAtMs)) && Number(rawSnap.fetchedAtMs) > 0)
      ? Number(rawSnap.fetchedAtMs)
      : null;
    const preNormalizedSnap = normalizeEnterpriseQuotaSnapshot(
      {
        ...rawSnap,
        fetchedAtMs,
        pools: normalizedPools
      },
      tierContext || null,
      Date.now()
    );
    const finalPools = Array.isArray(preNormalizedSnap?.pools) ? preNormalizedSnap.pools : normalizedPools;
    const isPoolIncomplete = (pl) => Boolean(pl && !pl.noPermission && !pl.isEnterpriseShared && !pl.isEnterpriseCredits && (
      pl.sourceType === 'model_configs_only'
      || (Array.isArray(pl.buckets) && pl.buckets.length > 0 && pl.buckets.every((b) =>
        String(b?.windowKey || '').toLowerCase() === 'quota'
        || b?.fractionSource === 'client_config'
        || Boolean(b?.isIncompleteSource)
      ))
    ));
    const activePools = finalPools.filter((pl) => pl && !pl.noPermission && (pl.remainingFraction !== null || pl.isEnterpriseShared || (Array.isArray(pl.buckets) && pl.buckets.length > 0)));
    const allEnterpriseShared = activePools.length > 0 && activePools.every((pl) => pl.isEnterpriseShared || pl.isEnterpriseCredits);
    const gmPool = activePools.find((pl) => pl.poolKey === 'shared_gemini_main') || null;
    const hasIncompletePool = !allEnterpriseShared && (gmPool
      ? isPoolIncomplete(gmPool)
      : (activePools.length > 0 && activePools.every(isPoolIncomplete)));
    let syncState = preNormalizedSnap?.syncState || rawSnap.syncState || 'unknown';
    if (syncState === 'fresh' && (fetchedAtMs === null || hasIncompletePool)) {
      syncState = 'incomplete';
    }
    return {
      ...preNormalizedSnap,
      syncState,
      fetchedAtMs,
      pools: finalPools
    };
  }

  let cachedCustomPlanOverrides = { path: '', mtimeMs: -1, size: -1, byEmail: Object.create(null) };
  function readPerAccountPlanTierOverride(emailKey) {
    const normEmail = normalizeEmail(emailKey);
    if (!normEmail) return null;
    try {
      const cpPath = resolveCustomPlanFilePath();
      if (!fs.existsSync(cpPath)) return null;
      const st = fs.statSync(cpPath);
      if (cachedCustomPlanOverrides.path !== cpPath || cachedCustomPlanOverrides.mtimeMs !== st.mtimeMs || cachedCustomPlanOverrides.size !== st.size) {
        const rawJson = JSON.parse(fs.readFileSync(cpPath, 'utf8'));
        const nextMap = Object.create(null);
        const accountsObj = rawJson && rawJson.accounts && typeof rawJson.accounts === 'object' ? rawJson.accounts : {};
        for (const [k, v] of Object.entries(accountsObj)) {
          const nk = normalizeEmail(k || v?.account || v?.email);
          const ov = typeof v?.planTierOverride === 'string' ? v.planTierOverride.trim().toLowerCase() : '';
          if (nk && ov && ov !== 'auto') nextMap[nk] = ov;
        }
        cachedCustomPlanOverrides = { path: cpPath, mtimeMs: st.mtimeMs, size: st.size, byEmail: nextMap };
      }
      return cachedCustomPlanOverrides.byEmail[normEmail] || null;
    } catch {
      return null;
    }
  }

  function sanitizeAccountForView(rec, activeEmail, viewMeta = {}) {
    if (!rec) return null;
    const scopeKey = rec.accountScopeKey || buildAccountScopeKey(rec.email);
    const normRecEmail = normalizeEmail(rec.email);
    const pendingTargetNorm = viewMeta.pendingRestartTargetEmail ? normalizeEmail(viewMeta.pendingRestartTargetEmail) : '';
    const isPendingRestartTarget = Boolean(pendingTargetNorm && normRecEmail === pendingTargetNorm);
    const isPendingManualRestart = Boolean(isPendingRestartTarget && viewMeta.pendingManualRestart);
    const savedPlanOverride = readPerAccountPlanTierOverride(normRecEmail);
    const snapTierSignal = rec.quotaSnapshot?.subscription_tier
      || rec.quotaSnapshot?.raw_tier
      || rec.quotaSnapshot?.userTier?.name
      || rec.quotaSnapshot?.userTier?.id
      || rec.quotaSnapshot?.planStatus?.tierName
      || rec.quotaSnapshot?.planStatus?.tierId
      || rec.quotaSnapshot?.planStatus?.planName
      || rec.quotaSnapshot?.planStatus?.teamsTier
      || null;
    const rawTier = rec.subscriptionTier || rec.rawTier || rec.tierName || rec.tierId || snapTierSignal || null;
    const resolvedTier = resolveAccountSubscriptionTier(rec, savedPlanOverride);
    const tierInfo = {
      tierCode: resolvedTier.tierCode,
      tierName: resolvedTier.tierName,
      rawTier: resolvedTier.officialRawTier || rawTier
    };
    const tierName = resolvedTier.tierName || rawTier || null;
    const resolvedMultiplier = resolvedTier.multiplier;
    const resolvedSpecKey = resolvedTier.tierSpecKey;
    const normSnap = normalizeSnapshotForView(rec.quotaSnapshot || null, {
      tierCode: tierInfo.tierCode || null,
      tierSpecKey: resolvedSpecKey || null,
      tierName,
      tierId: rec.tierId || null
    });
    const derivedCapabilities = deriveAccountCapabilities(normSnap, tierInfo.tierCode);
    const capabilities = derivedCapabilities.length
      ? derivedCapabilities
      : sanitizeAccountCapabilities(rec.capabilities);
    const verifiedModels = deriveVerifiedAccountModels(normSnap, {
      tierCode: tierInfo.tierCode || null,
      tierName,
      lastQuotaUpdatedAtMs: rec.lastQuotaUpdatedAtMs || null,
      quotaSource: rec.quotaSource || null
    });
    const cachedAvatar = readCachedAvatarDataUri(scopeKey);
    const resolvedAvatar = cachedAvatar
      || (isSafeDataImageUri(rec.profilePictureUrl) ? writeCachedAvatarDataUri(scopeKey, rec.profilePictureUrl) : null)
      || (typeof rec.profilePictureUrl === 'string' && rec.profilePictureUrl.trim() ? rec.profilePictureUrl.trim() : null);
    return {
      accountId: scopeKey,
      email: rec.email,
      maskedEmail: maskEmail(rec.email),
      accountScopeKey: scopeKey,
      name: rec.name || rec.email.split('@')[0],
      profilePictureUrl: resolvedAvatar,
      source: rec.source || 'manual',
      oauthSlot: inferOAuthSlot({ oauthSlot: rec.oauthSlot, oauthClientKey: rec.oauthClientKey, oauthClientId: rec.oauthClientId }),
      oauthClientKey: rec.oauthClientKey || null,
      isActive: Boolean(activeEmail && normalizeEmail(activeEmail) === normRecEmail && !isPendingRestartTarget),
      pendingRestartTarget: isPendingRestartTarget,
      pendingManualRestart: isPendingManualRestart,
      hasRefreshToken: Boolean(rec.credential?.refreshToken),
      hasAccessToken: Boolean(rec.credential?.accessToken),
      expiresAt: rec.credential?.expiresAt || null,
      authInvalid: Boolean(rec.authInvalid),
      validationRequired: Boolean(rec.validationRequired || /validation_required|账号需要验证身份/i.test(rec.lastQuotaError || '')),
      authError: rec.authError || null,
      suspended: Boolean(rec.suspended),
      suspendedReason: rec.suspendedReason || null,
      suspendedAtMs: rec.suspendedAtMs || null,
      supportUrl: GOOGLE_ANTIGRAVITY_SUPPORT_URL,
      tierId: rec.tierId || null,
      tierCode: tierInfo.tierCode || null,
      tierSpecKey: resolvedSpecKey,
      multiplier: resolvedMultiplier,
      planTierOverride: savedPlanOverride || null,
      tierName,
      planLabel: tierName || null,
      tierSource: resolvedTier.tierSource,
      tierLockedByOfficial: resolvedTier.tierLockedByOfficial,
      officialTierCode: resolvedTier.officialTierCode,
      officialTierSpecKey: resolvedTier.officialTierSpecKey,
      officialTierName: resolvedTier.officialTierName,
      officialRawTier: resolvedTier.officialRawTier,
      ignoredManualOverride: resolvedTier.ignoredManualOverride,
      bucketStructureHint: resolvedTier.bucketStructureHint,
      capabilities,
      verifiedModels,
      projectId: rec.projectId || null,
      quotaSnapshot: normSnap,
      quotaSource: rec.quotaSource || null,
      quotaTargetHost: rec.quotaTargetHost || null,
      lastQuotaUpdatedAtMs: rec.lastQuotaUpdatedAtMs || null,
      lastQuotaError: rec.lastQuotaError || null,
      lastQuotaErrorMeta: rec.lastQuotaErrorMeta || null,
      note: sanitizeAccountNoteText(rec.note),
      noteTag: sanitizeAccountNoteTag(rec.noteTag),
      noteUpdatedAtMs: parseAccountNoteUpdatedAtMs(rec.noteUpdatedAtMs),
      addedAtMs: rec.addedAtMs || null,
      lastUsedAtMs: rec.lastUsedAtMs || null
    };
  }

  function upsertAccountRecord(store, data) {
    const email = normalizeEmail(data.email);
    if (!email) throw new Error('无效账号邮箱');
    const prev = store.accounts[email] || {};
    const nextWriterId = normalizeUnifiedWriterId(data.credential?.writerId ?? prev.credential?.writerId);
    const nextAuthMethod = normalizeAuthMethod(data.credential?.authMethod ?? prev.credential?.authMethod, '');
    const next = {
      email,
      accountScopeKey: buildAccountScopeKey(email),
      name: data.name || prev.name || email.split('@')[0],
      profilePictureUrl: data.profilePictureUrl !== undefined ? (data.profilePictureUrl || null) : (prev.profilePictureUrl || null),
      source: data.source || prev.source || 'manual',
      credential: {
        accessToken: data.credential?.accessToken || prev.credential?.accessToken || '',
        refreshToken: data.credential?.refreshToken || prev.credential?.refreshToken || '',
        expiresAt: data.credential?.expiresAt || prev.credential?.expiresAt || null,
        idToken: data.credential?.idToken || prev.credential?.idToken || '',
        ...(nextWriterId ? { writerId: nextWriterId } : {}),
        ...(nextAuthMethod ? { authMethod: nextAuthMethod } : {})
      },
      projectId: data.projectId ?? prev.projectId ?? null,
      tierId: data.tierId ?? prev.tierId ?? null,
      tierName: data.tierName !== undefined ? (data.tierName || null) : (prev.tierName || null),
      suspended: data.suspended !== undefined ? Boolean(data.suspended) : Boolean(prev.suspended),
      suspendedReason: data.suspendedReason !== undefined ? (data.suspendedReason || null) : (prev.suspendedReason || null),
      suspendedAtMs: data.suspendedAtMs !== undefined ? data.suspendedAtMs : (prev.suspendedAtMs || null),
      actionEpoch: parseAcctFiniteNum(data.actionEpoch) !== null ? parseAcctFiniteNum(data.actionEpoch) : Number(prev.actionEpoch || 0),
      quotaSnapshot: data.quotaSnapshot !== undefined ? data.quotaSnapshot : (prev.quotaSnapshot || null),
      quotaSource: data.quotaSource !== undefined ? (data.quotaSource || null) : (prev.quotaSource || null),
      quotaTargetHost: data.quotaTargetHost !== undefined ? (data.quotaTargetHost || null) : (prev.quotaTargetHost || null),
      lastQuotaUpdatedAtMs: data.lastQuotaUpdatedAtMs ?? prev.lastQuotaUpdatedAtMs ?? null,
      lastQuotaError: data.lastQuotaError !== undefined ? data.lastQuotaError : (prev.lastQuotaError || null),
      lastQuotaErrorMeta: data.lastQuotaErrorMeta !== undefined ? data.lastQuotaErrorMeta : (prev.lastQuotaErrorMeta || null),
      validationRequired: data.validationRequired !== undefined ? Boolean(data.validationRequired) : Boolean(prev.validationRequired),
      authInvalid: data.authInvalid !== undefined ? Boolean(data.authInvalid) : Boolean(prev.authInvalid),
      authError: data.authError !== undefined ? data.authError : (prev.authError || null),
      oauthSlot: data.oauthSlot !== undefined
        ? (data.oauthSlot || null)
        : (prev.oauthSlot || inferOAuthSlot({
          oauthClientKey: data.oauthClientKey !== undefined ? data.oauthClientKey : prev.oauthClientKey,
          oauthClientId: data.oauthClientId !== undefined ? data.oauthClientId : prev.oauthClientId
        })),
      oauthClientKey: data.oauthClientKey !== undefined ? (data.oauthClientKey || null) : (prev.oauthClientKey || null),
      oauthClientId: data.oauthClientId !== undefined ? (data.oauthClientId || null) : (prev.oauthClientId || null),
      oauthClientKeyVerified: data.oauthClientKeyVerified !== undefined ? Boolean(data.oauthClientKeyVerified) : Boolean(prev.oauthClientKeyVerified),
      note: data.note !== undefined ? sanitizeAccountNoteText(data.note) : sanitizeAccountNoteText(prev.note),
      noteTag: data.noteTag !== undefined ? sanitizeAccountNoteTag(data.noteTag) : sanitizeAccountNoteTag(prev.noteTag),
      noteUpdatedAtMs: data.noteUpdatedAtMs !== undefined
        ? parseAccountNoteUpdatedAtMs(data.noteUpdatedAtMs)
        : parseAccountNoteUpdatedAtMs(prev.noteUpdatedAtMs),
      addedAtMs: prev.addedAtMs || Date.now(),
      lastUsedAtMs: data.lastUsedAtMs ?? prev.lastUsedAtMs ?? null
    };
    store.accounts[email] = next;
    return next;
  }

  function isAccountDeleted(store, email) {
    const clean = normalizeEmail(email);
    return Boolean(clean && store?.deletedAccounts && store.deletedAccounts[clean]);
  }

  function clearAccountDeletionTombstone(store, email) {
    const clean = normalizeEmail(email);
    if (clean && store?.deletedAccounts && store.deletedAccounts[clean]) {
      delete store.deletedAccounts[clean];
    }
  }

  function markAccountSuspended(email, reason = 'ACCOUNT_SUSPENDED', opts = {}) {
    const clean = normalizeEmail(email);
    if (!clean) return { ok: false, error: '无效账号邮箱' };
    const nowMs = resolveAcctNowMs(opts.nowMs);
    const store = loadStore();
    if (!store.accounts[clean] && isAccountDeleted(store, clean)) {
      return { ok: false, removed: true, error: '账号已被移除' };
    }
    const rec = store.accounts[clean] || upsertAccountRecord(store, { email: clean, source: 'host_detected', credential: {} });
    rec.suspended = true;
    rec.suspendedReason = String(reason || 'ACCOUNT_SUSPENDED').slice(0, 200);
    rec.suspendedAtMs = rec.suspendedAtMs || nowMs;
    rec.actionEpoch = Number(rec.actionEpoch || 0) + 1;
    if (store.keepalive && normalizeEmail(store.keepalive.targetAccountEmail) === clean) {
      store.keepalive.enabled = false;
      store.keepaliveState = {
        ...(store.keepaliveState || {}),
        running: false,
        stopReason: 'account_suspended',
        blockedReason: 'account_suspended'
      };
      try { if (fs.existsSync(keepaliveLockPath)) fs.unlinkSync(keepaliveLockPath); } catch { }
    }
    for (const k of Array.from(debounceState.keys())) {
      if (k === clean || k.startsWith(`${clean}|`) || k.startsWith(`${clean}:`)) debounceState.delete(k);
    }
    saveStore(store);
    return {
      ok: true,
      suspended: true,
      supportUrl: GOOGLE_ANTIGRAVITY_SUPPORT_URL,
      account: sanitizeAccountForView(rec, store.activeAccountEmail)
    };
  }

  function settlePendingRestartResult(store, targetEmailNorm, nowMs, settleOpts = {}) {
    if (!store || !targetEmailNorm) return false;
    const pending = store.autoSwitchStatus?.lastResult || null;
    if (!pending?.restartPending) return false;
    const pendingTarget = normalizeEmail(pending.toEmail || '');
    if (!pendingTarget || pendingTarget !== targetEmailNorm) return false;

    const evidence = settleOpts.evidence || 'account_switch_verified';
    closeActiveAccountSessions(store, nowMs);
    store.activeAccountEmail = targetEmailNorm;
    bumpSwitchCommitEpoch();
    if (store.accounts[targetEmailNorm]) {
      store.accounts[targetEmailNorm].lastUsedAtMs = nowMs;
    }
    recordVerifiedAccountSession(store, {
      email: targetEmailNorm,
      nowMs,
      source: 'desktop',
      evidence,
      forceNew: true
    });
    const maskedTarget = maskEmail(targetEmailNorm);
    const noticeId = pending.noticeId || `as_verified_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;
    store.autoSwitchStatus = {
      ...(store.autoSwitchStatus || {}),
      state: store.autoSwitch?.enabled ? 'cooldown' : 'disabled',
      lastSwitchAtMs: nowMs,
      blockedReason: null,
      blockedMeta: null,
      lastError: null,
      lastResult: {
        ...pending,
        restartPending: false,
        manualRestartRequired: false,
        ok: true,
        verifiedEffective: true,
        verifiedAtMs: nowMs,
        targetEmailMasked: maskedTarget,
        noticeId,
        noticeConsumedAtMs: null,
        message: pending.trigger === 'auto_switch'
          ? `已自动切换至 ${maskedTarget}，重启后已通过 GetUserStatus 核验生效。`
          : `已切换至 ${maskedTarget}，客户端重启后已通过 GetUserStatus 核验生效。`
      }
    };
    debounceState.clear();
    return true;
  }

  async function detectCurrentActiveAccount() {
    if (isSwitchLockActive()) {
      const lockedStore = loadStore();
      const lockedEmail = lockedStore.activeAccountEmail || null;
      return {
        email: lockedEmail,
        accountScopeKey: lockedEmail ? buildAccountScopeKey(lockedEmail) : null,
        switchInProgress: true,
        skippedWrite: true,
        sources: { hostEmail: null, dbEmail: null, cliEmail: null }
      };
    }
    let hostEmail = '';
    let hostUserStatus = null;
    if (typeof getHostUserStatusFn === 'function') {
      try {
        const status = await getHostUserStatusFn();
        hostUserStatus = status?.userStatus || status || null;
        hostEmail = normalizeEmail(status?.email || status?.userStatus?.email || '');
      } catch (e) {
        const sus = detectAccountSuspendedSignal(e?.message || String(e || ''));
        if (sus) {
          const curSt = loadStore();
          if (curSt.activeAccountEmail) {
            markAccountSuspended(curSt.activeAccountEmail, sus.reason);
          }
        }
      }
    }
    const paths = credStore.getPaths();
    let osEmail = '';
    if (!hostEmail) {
      const osCred = readOsCredentialCached();
      const osIdentity = resolveSameSourceEmail(decodeJwtEmail(osCred?.id_token), osCred?.id_token_email);
      if (!osIdentity.conflicting && osIdentity.email) {
        osEmail = osIdentity.email;
      }
    }
    let dbEmail = '';
    if (paths.desktopDbPath && fs.existsSync(paths.desktopDbPath)) {
      const items = readStateDbItems(paths.desktopDbPath, ['antigravityUnifiedStateSync.userStatus', 'antigravityUnifiedStateSync.oauthToken']);
      const u = parseUnifiedUserStatusTopicBase64(items['antigravityUnifiedStateSync.userStatus']);
      const tok = parseUnifiedOAuthTokenTopicBase64(items['antigravityUnifiedStateSync.oauthToken']);
      const dbIdentity = resolveSameSourceEmail(decodeJwtEmail(tok?.idToken), u?.email);
      if (!dbIdentity.conflicting && dbIdentity.email) {
        dbEmail = dbIdentity.email;
      }
    }
    let gaEmail = '';
    const ga = readJsonSafe(paths.googleAccountsPath, null);
    if (ga?.active) gaEmail = normalizeEmail(ga.active);

    const resolved = hostEmail || osEmail || dbEmail || gaEmail || null;
    const switchStore = loadStore();
    const pending = switchStore.autoSwitchStatus.lastResult;
    if (pending?.restartPending) {
      const now = Number(nowFn());
      const targetEmailNorm = normalizeEmail(pending.toEmail || '');
      const fromEmailNorm = normalizeEmail(pending.fromEmail || '');
      const currentHostPid = resolveHostPidSafe();
      const pendingHostPid = Number.isInteger(Number(pending.hostPid)) && Number(pending.hostPid) > 0 ? Number(pending.hostPid) : null;
      const isLiveHostMode = pending.executionMode === 'live-host' || resolveExecutionModeSafe() === 'live-host';
      const isNewProcess = pending.pid !== process.pid;
      const hostPidChanged = Boolean(pendingHostPid && currentHostPid && pendingHostPid !== currentHostPid);
      const hostRestartObserved = isNewProcess || hostPidChanged;
      const elapsedSinceStartMs = now - Number(pending.atMs || 0);
      const isManualRestartWait = Boolean(pending.manualRestartRequired);

      const verified = Boolean(targetEmailNorm)
        && hostEmail === targetEmailNorm
        && (hostRestartObserved || ((isLiveHostMode || isManualRestartWait) && fromEmailNorm !== targetEmailNorm));
      const newProcessWrongAccount = hostRestartObserved
        && Boolean(hostEmail)
        && hostEmail !== targetEmailNorm
        && elapsedSinceStartMs >= (isManualRestartWait ? 15000 : 25000);

      const timedOut = !isManualRestartWait && elapsedSinceStartMs >= 120000;
      if (!verified && !newProcessWrongAccount && !timedOut) {
        const effectiveActive = (hostEmail && hostEmail !== targetEmailNorm)
          ? hostEmail
          : (fromEmailNorm || (switchStore.activeAccountEmail !== targetEmailNorm ? switchStore.activeAccountEmail : null));
        return {
          email: effectiveActive || null,
          accountScopeKey: effectiveActive ? buildAccountScopeKey(effectiveActive) : null,
          switchInProgress: true,
          restartPending: true,
          manualRestartRequired: isManualRestartWait,
          pendingTargetEmail: targetEmailNorm || null
        };
      }
      if (verified) {
        settlePendingRestartResult(switchStore, targetEmailNorm, now, { evidence: 'account_switch_verified' });
        saveStore(switchStore);
      } else {
        let rolledBack = Boolean(fromEmailNorm && hostEmail === fromEmailNorm);
        if (!isManualRestartWait && fromEmailNorm && switchStore.accounts[fromEmailNorm]?.credential?.refreshToken) {
          try {
            const origRec = switchStore.accounts[fromEmailNorm];
            const origCred = origRec.credential;
            const rb = credStore.applyCredential({
              email: fromEmailNorm,
              name: origRec.name,
              accessToken: origCred.accessToken,
              refreshToken: origCred.refreshToken,
              expiresAt: origCred.expiresAt,
              idToken: origCred.idToken,
              oauthSlot: origRec.oauthSlot,
              oauthClientKey: origRec.oauthClientKey,
              oauthClientId: origRec.oauthClientId,
              writerId: origCred.writerId,
              authMethod: origCred.authMethod
            });
            invalidateOsCredentialCache();
            rolledBack = Boolean(rb?.ok) || rolledBack;
          } catch { }
        }
        const failReason = newProcessWrongAccount
          ? (isManualRestartWait
            ? `客户端已完成重启但当前仍登录 ${hostEmail}，未切换至 ${targetEmailNorm || '目标账号'}，已自动清除待重启状态`
            : `客户端重启后仍回报 ${hostEmail}，未切换至 ${targetEmailNorm || '目标账号'}${rolledBack ? '，已回滚原账号凭据' : ''}`)
          : `客户端重启验证超时，未确认切换到 ${targetEmailNorm || '目标账号'}${rolledBack ? '，已回滚原账号凭据' : ''}`;
        const isAutoTrigger = String(pending.trigger || '').startsWith('auto');
        if (isAutoTrigger) {
          switchStore.autoSwitch.enabled = false;
        }
        switchStore.autoSwitchStatus = {
          ...switchStore.autoSwitchStatus,
          state: isAutoTrigger ? 'error' : (switchStore.autoSwitch?.enabled ? 'watching' : 'disabled'),
          blockedReason: null,
          blockedMeta: null,
          lastError: failReason,
          lastResult: {
            ...pending,
            restartPending: false,
            manualRestartRequired: false,
            ok: false,
            verifiedEffective: false,
            rolledBack,
            observedEmail: hostEmail || null,
            error: failReason
          }
        };
        saveStore(switchStore);
        if (!hostEmail) {
          return { email: switchStore.activeAccountEmail, accountScopeKey: null, skippedWrite: true };
        }
      }
    }
      if (resolved) {
        const store = switchStore;
        let dirty = false;
        if (store.activeAccountEmail !== resolved) {
          store.activeAccountEmail = resolved;
          dirty = true;
        }
        if (hostUserStatus && (!hostEmail || hostEmail === resolved)) {
          const us = hostUserStatus;
          const prevAcc = store.accounts[resolved];
          const nextName = typeof us.name === 'string' && us.name.trim() ? us.name.trim() : null;
          const rawHostAvatar = us.profilePictureUrl || us.avatarUrl || us.photoUrl || us.picture || null;
          let nextAvatar = typeof rawHostAvatar === 'string' && rawHostAvatar.trim() ? rawHostAvatar.trim() : null;
          if (nextAvatar) {
            if (isSafeDataImageUri(nextAvatar)) {
              writeCachedAvatarDataUri(resolved, nextAvatar);
            } else if (/^https?:\/\//i.test(nextAvatar)) {
              const cached = await resolveAndCacheAvatar(resolved, nextAvatar);
              if (cached) nextAvatar = cached;
            }
          }
          const planInfoObj = us.planStatus?.planInfo && typeof us.planStatus.planInfo === 'object' ? us.planStatus.planInfo : null;
          const tierDescParts = [us.userTier?.id, us.userTier?.name, us.userTier?.description].filter(v => typeof v === 'string' && v.trim());
          const joinedTierDesc = tierDescParts.join(' ');
          const hasMultInTierDesc = /(?:(?:^|[^0-9])(20|5)\s*(?:[x×](?:[^a-z0-9]|$)|倍)|ultra[_\-\s]*(20|5)(?:[x×]|[^0-9]|$))/i.test(joinedTierDesc);
          const nextTierId = us.userTier?.id
            || planInfoObj?.teamsTier
            || us.planTierSummary?.tierId
            || us.planStatus?.tierId
            || null;
          const nextTierName = (hasMultInTierDesc ? joinedTierDesc : null)
            || us.userTier?.name
            || planInfoObj?.planName
            || us.planTierSummary?.tierName
            || us.planStatus?.tierName
            || (Number(planInfoObj?.monthlyPromptCredits) >= 25000 ? 'Google AI Ultra' : null)
            || nextTierId
            || null;
          const susSig = detectAccountSuspendedSignal(us);
          if (prevAcc) {
            if (nextName && prevAcc.name !== nextName) { prevAcc.name = nextName; dirty = true; }
            if (nextAvatar && prevAcc.profilePictureUrl !== nextAvatar) { prevAcc.profilePictureUrl = nextAvatar; dirty = true; }
            if (nextTierId && prevAcc.tierId !== nextTierId) { prevAcc.tierId = nextTierId; dirty = true; }
            if (nextTierName && prevAcc.tierName !== nextTierName) { prevAcc.tierName = nextTierName; dirty = true; }
            const fallbackSnapTier = prevAcc.quotaSnapshot?.userTier?.name
              || prevAcc.quotaSnapshot?.planStatus?.tierName
              || prevAcc.quotaSnapshot?.planStatus?.planName
              || null;
            if (!prevAcc.tierName && fallbackSnapTier) { prevAcc.tierName = fallbackSnapTier; dirty = true; }
            if (susSig && !prevAcc.suspended) {
              prevAcc.suspended = true;
              prevAcc.suspendedReason = susSig.reason;
              prevAcc.suspendedAtMs = Date.now();
              prevAcc.actionEpoch = Number(prevAcc.actionEpoch || 0) + 1;
              dirty = true;
            }
          } else if (!isAccountDeleted(store, resolved)) {
            upsertAccountRecord(store, {
              email: resolved,
              name: nextName || resolved.split('@')[0],
              profilePictureUrl: nextAvatar,
              tierId: nextTierId,
              tierName: nextTierName,
              suspended: Boolean(susSig),
              suspendedReason: susSig ? susSig.reason : null,
              suspendedAtMs: susSig ? Date.now() : null,
              source: 'client_auto_detected',
              credential: {},
              lastUsedAtMs: Date.now()
            });
            dirty = true;
          }
          if (tryHydrateActiveAccountCredentialFromClient(store, resolved, null, 'detect_active').hydrated) {
            dirty = true;
          }
        }
        if (hostEmail || osEmail || dbEmail) {
          const nowMs = Date.now();
          const prevOpen = Array.isArray(store.accountSessions)
            ? store.accountSessions.find(s => s && s.endAtMs == null && normalizeEmail(s.email) === resolved)
            : null;
          const prevVerifiedAt = Number(prevOpen?.lastVerifiedAtMs || 0);
          recordVerifiedAccountSession(store, {
            email: resolved,
            nowMs,
            source: 'desktop',
            evidence: hostEmail ? 'host_user_status' : (osEmail ? 'os_keyring' : 'desktop_state_db')
          });
          if (!prevOpen || (nowMs - prevVerifiedAt) >= 60000) {
            dirty = true;
          }
        }
        if (dirty) saveStore(store);
      }
      return {
        email: resolved,
        accountScopeKey: resolved ? buildAccountScopeKey(resolved) : null,
        sources: { hostEmail: hostEmail || null, osEmail: osEmail || null, dbEmail: dbEmail || null, cliEmail: gaEmail || null }
      };
    }

    async function importFromCurrentClient() {
      let hostEmail = '';
      let hostName = '';
      let hostAvatar = '';
      if (typeof getHostUserStatusFn === 'function') {
        try {
          const hs = await getHostUserStatusFn();
          const hsUs = hs?.userStatus || hs || {};
          hostEmail = normalizeEmail(hs?.email || hsUs?.email || '');
          if (typeof hsUs?.name === 'string') hostName = hsUs.name.trim();
          const hsPic = hsUs?.profilePictureUrl || hsUs?.avatarUrl || hsUs?.photoUrl || hsUs?.picture || '';
          if (typeof hsPic === 'string' && hsPic.trim()) hostAvatar = hsPic.trim();
        } catch { }
      }

      const paths = credStore.getPaths();
      const osCred = readOsCredentialCached({ force: true, expectedEmail: hostEmail });
      const desktopDbRows = fs.existsSync(paths.desktopDbPath)
        ? readStateDbItems(paths.desktopDbPath, ['antigravityUnifiedStateSync.oauthToken', 'antigravityUnifiedStateSync.userStatus'])
        : {};
      const oauthCredsRaw = fs.existsSync(paths.oauthCredsPath)
        ? (() => { try { return fs.readFileSync(paths.oauthCredsPath, 'utf8'); } catch { return null; } })()
        : null;
      const googleAccountsRaw = fs.existsSync(paths.googleAccountsPath)
        ? (() => { try { return fs.readFileSync(paths.googleAccountsPath, 'utf8'); } catch { return null; } })()
        : null;

      const isUnifiedOs = osCred && typeof osCred === 'object' && osCred._oauthSlot === 'unified';
      const snap = {
        winCred: isUnifiedOs ? null : osCred,
        winCredUnified: isUnifiedOs ? osCred : null,
        unifiedSessionActive: Boolean(isUnifiedOs || (typeof credStore.isUnifiedSessionActive === 'function' && credStore.isUnifiedSessionActive())),
        activeOsCred: osCred,
        desktopDbRows,
        oauthCredsRaw,
        googleAccountsRaw
      };
      const { osSource, dbSource, cliSource, dbUser } = parseSnapshotCredentialSources(snap, hostEmail);
      const desktopIdentityConflict = Boolean(
        osSource.conflicting
        || dbSource.conflicting
        || (osSource.email && dbSource.email && osSource.email !== dbSource.email)
      );
      const hasAnyToken = Boolean(osSource.hasToken || dbSource.hasToken || cliSource.hasToken);
      if (!hasAnyToken) {
        return { ok: false, error: '当前本机未检测到可用 Antigravity 登录凭据' };
      }

      const tryResolveEmailViaUserInfo = async (sourceObj) => {
        if (!sourceObj?.accessToken || !isDirectGoogleInternalApiEnabled()) return null;
        try {
          const info = await fetchGoogleUserInfo(sourceObj.accessToken, customFetch);
          const infoEmail = normalizeEmail(info?.email || '');
          if (infoEmail) {
            return {
              email: infoEmail,
              name: typeof info?.name === 'string' ? info.name.trim() : '',
              picture: typeof info?.picture === 'string' ? info.picture.trim() : ''
            };
          }
        } catch { }
        return null;
      };

      let selected = null;
      let userInfoMeta = null;

      if (hostEmail) {
        if (osSource.hasToken) {
          if (osSource.conflicting) {
            return { ok: false, error: '系统凭据中的账号信息冲突，请在客户端重新登录后再添加' };
          }
          if (osSource.email) {
            if (osSource.email !== hostEmail) {
              return { ok: false, error: '客户端当前账号与系统凭据不一致，请在客户端重新登录后再添加' };
            }
            selected = osSource;
          } else {
            userInfoMeta = await tryResolveEmailViaUserInfo(osSource);
            if (userInfoMeta?.email && userInfoMeta.email !== hostEmail) {
              return { ok: false, error: '客户端当前账号与系统凭据不一致，请在客户端重新登录后再添加' };
            }
            selected = { ...osSource, email: userInfoMeta?.email || hostEmail };
          }
        } else {
          const verified = extractCredentialFromSnapshot(snap, hostEmail);
          if (verified) {
            selected = verified;
          } else {
            const candidatePool = desktopIdentityConflict ? [cliSource] : [dbSource, cliSource];
            const fallbackSingle = candidatePool.find(s => s.hasToken && !s.conflicting && s.email === hostEmail);
            if (fallbackSingle) {
              selected = fallbackSingle;
            } else {
              const mismatchSource = candidatePool.find(s => s.hasToken && !s.conflicting && s.email && s.email !== hostEmail);
              if (mismatchSource || desktopIdentityConflict) {
                return { ok: false, error: '客户端当前账号与系统凭据不一致，请在客户端重新登录后再添加' };
              }
              return { ok: false, error: '未找到与客户端当前账号一致的本地凭据，请在客户端重新登录后再添加' };
            }
          }
        }
      } else {
        if (osSource.hasToken) {
          if (osSource.conflicting) {
            return { ok: false, error: '系统凭据中的账号信息冲突，请在客户端重新登录后再添加' };
          }
          if (osSource.email) {
            selected = osSource;
          } else {
            userInfoMeta = await tryResolveEmailViaUserInfo(osSource);
            if (!userInfoMeta?.email) {
              return { ok: false, error: '系统凭据缺少账号身份信息，请在客户端重新登录后再添加' };
            }
            selected = { ...osSource, email: userInfoMeta.email };
          }
        } else {
          const verified = extractCredentialFromSnapshot(snap);
          if (verified) {
            selected = verified;
          } else {
            const candidatePool = desktopIdentityConflict ? [cliSource] : [dbSource, cliSource];
            const validList = candidatePool.filter(s => s.hasToken && !s.conflicting && s.email);
            const distinctEmails = new Set(validList.map(s => s.email));
            if (distinctEmails.size === 1) {
              selected = validList[0];
            } else {
              return { ok: false, error: '本地登录凭据身份冲突或缺少所属邮箱，请在客户端重新登录后再添加' };
            }
          }
        }
      }

      const email = normalizeEmail(selected.email || '');
      if (!email) {
        return { ok: false, error: '已找到本地登录记录但未能识别所属邮箱，请在客户端重新登录后再添加' };
      }

      const accessToken = selected.accessToken || '';
      const refreshToken = selected.refreshToken || '';
      const idToken = selected.idToken || '';
      const expiresAt = selected.expiresAt || null;

      let name = (hostEmail && hostEmail === email && hostName)
        ? hostName
        : ((selected.source === 'desktop_db' && dbUser?.name) ? dbUser.name : (userInfoMeta?.name || ''));
      let rawAvatar = (hostEmail && hostEmail === email && hostAvatar)
        ? hostAvatar
        : (decodeJwtPicture(idToken) || userInfoMeta?.picture || '');

      const cachedAvatar = isSafeDataImageUri(rawAvatar)
        ? writeCachedAvatarDataUri(email, rawAvatar)
        : readCachedAvatarDataUri(email);
      const nowMs = Date.now();
      const store = loadStore();
      clearAccountDeletionTombstone(store, email);
      const importedSlot = inferOAuthSlot({ oauthSlot: selected.oauthSlot });
      const importedClientKey = importedSlot === 'unified' ? 'antigravity_enterprise' : 'antigravity_default';
      const importedOAuthCfg = resolveAntigravityOAuthConfig({ ...oauthResolveOpts, oauthSlot: importedSlot, oauthClientKey: importedClientKey });
      const importedWriterId = importedSlot === 'unified'
        ? (normalizeUnifiedWriterId(selected.writerId) || generateUnifiedWriterId())
        : '';
      const importedAuthMethod = normalizeAuthMethod(selected.authMethod, '');
      upsertAccountRecord(store, {
        email,
        name,
        ...(cachedAvatar ? { profilePictureUrl: cachedAvatar } : {}),
        source: 'client_import',
        oauthSlot: importedSlot,
        oauthClientKey: importedClientKey,
        ...(importedOAuthCfg?.clientId ? { oauthClientId: importedOAuthCfg.clientId } : {}),
        oauthClientKeyVerified: false,
        credential: {
          accessToken,
          refreshToken,
          expiresAt,
          idToken,
          ...(importedWriterId ? { writerId: importedWriterId } : {}),
          ...(importedAuthMethod ? { authMethod: importedAuthMethod } : {})
        },
        authInvalid: false,
        authError: null,
        lastUsedAtMs: nowMs
      });
      store.activeAccountEmail = email;
      recordVerifiedAccountSession(store, {
        email,
        nowMs,
        source: 'desktop',
        evidence: 'client_import'
      });
      saveStore(store);
      invalidateOsCredentialCache();
      return { ok: true, account: sanitizeAccountForView(store.accounts[email], store.activeAccountEmail) };
    }

    function discoverExternalToolsRoots() {
      const candidates = [];
      const pushCand = (dirPath, kind, label) => {
        if (!dirPath || typeof dirPath !== 'string') return;
        const trimmed = dirPath.trim();
        if (!trimmed) return;
        candidates.push({ dir: path.resolve(trimmed), kind, label });
      };

      pushCand(path.join(homeDir, '.antigravity_tools'), 'antigravity_tools', 'Antigravity Tools');

      const envCockpitDir = process.env.COCKPIT_TOOLS_DATA_DIR;
      if (envCockpitDir && !options.ignoreEnvToolsDir) {
        pushCand(envCockpitDir, 'cockpit_tools', 'Cockpit Tools');
      }
      const customRootJson = readJsonSafe(path.join(homeDir, '.cockpit_tools-data-root.json'), null);
      if (typeof customRootJson === 'string' && customRootJson.trim()) {
        pushCand(customRootJson.trim(), 'cockpit_tools', 'Cockpit Tools');
      } else if (customRootJson && typeof customRootJson === 'object') {
        const customPath = customRootJson.data_root || customRootJson.dataRoot || customRootJson.path || customRootJson.dir || '';
        if (typeof customPath === 'string' && customPath.trim()) {
          pushCand(customPath.trim(), 'cockpit_tools', 'Cockpit Tools');
        }
      }
      pushCand(path.join(homeDir, '.cockpit_tools'), 'cockpit_tools', 'Cockpit Tools');
      pushCand(path.join(homeDir, '.antigravity_cockpit'), 'cockpit_tools', 'Cockpit Tools');

      const seenReal = new Set();
      const roots = [];
      for (const c of candidates) {
        try {
          if (!fs.existsSync(c.dir) || !fs.statSync(c.dir).isDirectory()) continue;
          let real = c.dir;
          try { real = fs.realpathSync(c.dir); } catch { }
          const key = process.platform === 'win32' ? real.toLowerCase() : real;
          if (seenReal.has(key)) continue;
          seenReal.add(key);
          roots.push({ ...c, realDir: real });
        } catch { }
      }
      return roots;
    }

    function loadAes256KeyFile(keyPath) {
      try {
        if (!fs.existsSync(keyPath)) return null;
        const rawBuf = fs.readFileSync(keyPath);
        if (rawBuf.length === 32) return rawBuf;
        const text = rawBuf.toString('utf8').trim();
        if (!text) return null;
        const decoded = Buffer.from(text, 'base64');
        if (decoded.length === 32) return decoded;
        if (/^[0-9a-f]{64}$/i.test(text)) return Buffer.from(text, 'hex');
        return null;
      } catch {
        return null;
      }
    }

    function decryptAes256GcmPayload(keyBuf, nonceB64, ciphertextB64) {
      if (!Buffer.isBuffer(keyBuf) || keyBuf.length !== 32) {
        throw new Error('密钥长度无效（需 32 字节）');
      }
      const nonce = Buffer.from(String(nonceB64 || ''), 'base64');
      const combined = Buffer.from(String(ciphertextB64 || ''), 'base64');
      if (nonce.length !== 12) throw new Error('GCM nonce 长度无效');
      if (combined.length < 16) throw new Error('密文长度不足');
      const authTag = combined.subarray(combined.length - 16);
      const ciphertext = combined.subarray(0, combined.length - 16);
      const decipher = crypto.createDecipheriv('aes-256-gcm', keyBuf, nonce);
      decipher.setAuthTag(authTag);
      const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      return plain.toString('utf8');
    }

    function readExternalAccountDetail(rootDir, accountId) {
      const safeId = String(accountId || '').trim();
      if (!safeId || /[/\\]|\.\./.test(safeId)) return { detail: null, decryptError: null };
      const filePath = path.join(rootDir, 'accounts', `${safeId}.json`);
      const raw = readJsonSafe(filePath, null);
      if (!raw || typeof raw !== 'object') return { detail: null, decryptError: null };

      if (raw.algorithm === 'AES-256-GCM' && raw.nonce && raw.ciphertext) {
        if (Number(raw.version || 1) !== 1) {
          return { detail: null, decryptError: `不支持的加密信封版本 v${raw.version}` };
        }
        const keyBuf = loadAes256KeyFile(path.join(rootDir, 'secure-account-storage.key'));
        if (!keyBuf) {
          return { detail: null, decryptError: '缺少或无法读取 secure-account-storage.key' };
        }
        try {
          const plainStr = decryptAes256GcmPayload(keyBuf, raw.nonce, raw.ciphertext);
          return { detail: JSON.parse(plainStr), decryptError: null, format: 'cockpit_envelope_v1' };
        } catch (err) {
          return { detail: null, decryptError: `整文件解密失败: ${err?.message || err}` };
        }
      }

      if (raw.token_encrypted && typeof raw.token_encrypted === 'object' && raw.token_encrypted.nonce && raw.token_encrypted.ciphertext) {
        if (Number(raw.token_encrypted.version || 1) !== 1) {
          return { detail: raw, decryptError: `不支持的 token_encrypted 版本 v${raw.token_encrypted.version}` };
        }
        const keyBuf = loadAes256KeyFile(path.join(rootDir, 'account-token.key'));
        if (!keyBuf) {
          return { detail: raw, decryptError: '缺少或无法读取 account-token.key' };
        }
        try {
          const plainStr = decryptAes256GcmPayload(keyBuf, raw.token_encrypted.nonce, raw.token_encrypted.ciphertext);
          const tokObj = JSON.parse(plainStr);
          return { detail: { ...raw, token: tokObj }, decryptError: null, format: 'cockpit_token_encrypted_v1' };
        } catch (err) {
          return { detail: raw, decryptError: `token 字段解密失败: ${err?.message || err}` };
        }
      }

      return { detail: raw, decryptError: null, format: 'plaintext_json' };
    }

    function readExternalToolsIndex(rootInfo, report = null) {
      const byEmail = new Map();
      const addEntry = (item) => {
        const email = normalizeEmail(item?.email || '');
        if (!email) {
          if (report) {
            report.invalidCount = (report.invalidCount || 0) + 1;
            report.warnings.push(`${rootInfo.label}: 跳过缺少有效邮箱的损坏/无效记录`);
          }
          return;
        }
        const prev = byEmail.get(email);
        if (!prev || (!prev.id && item.id)) {
          byEmail.set(email, {
            id: String(item.id || ''),
            email,
            name: String(item.name || ''),
            disabled: Boolean(item.disabled),
            createdAt: item.createdAt ?? null,
            lastUsed: item.lastUsed ?? null,
            planType: item.planType || null,
            token: item.token || null,
            sourceKind: rootInfo.kind,
            sourceLabel: rootInfo.label,
            rootDir: rootInfo.dir
          });
        }
      };

      const sqlitePath = path.join(rootInfo.dir, 'antigravity_accounts.sqlite');
      if (fs.existsSync(sqlitePath)) {
        const sqlRes = readExternalToolsSqliteRows(sqlitePath, externalToolsSqliteOpts);
        if (sqlRes.ok) {
          for (const row of sqlRes.rows) {
            addEntry({
              id: row.account_id || row.id || '',
              email: row.email || '',
              name: row.name || '',
              createdAt: row.created_at ?? null,
              lastUsed: row.last_used ?? null,
              planType: row.plan_type || null
            });
          }
        } else if (report) {
          report.errors.push(`${rootInfo.label} SQLite 索引损坏或无法读取: ${sqlRes.error || 'unknown_error'}`);
        }
      }

      const jsonPath = path.join(rootInfo.dir, 'accounts.json');
      if (fs.existsSync(jsonPath)) {
        let jsonIdx = null;
        try {
          jsonIdx = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
        } catch (err) {
          if (report) report.errors.push(`${rootInfo.label} accounts.json 已损坏: ${err?.message || err}`);
        }
        if (jsonIdx !== null) {
          if (Array.isArray(jsonIdx.accounts)) {
            for (const a of jsonIdx.accounts) {
              if (!a || typeof a !== 'object') {
                if (report) {
                  report.invalidCount = (report.invalidCount || 0) + 1;
                  report.warnings.push(`${rootInfo.label}: 跳过非对象类型的无效记录`);
                }
                continue;
              }
              addEntry({
                id: a.id || a.account_id || '',
                email: a.email || '',
                name: a.name || '',
                disabled: Boolean(a.disabled),
                createdAt: a.created_at ?? null,
                lastUsed: a.last_used ?? null,
                planType: a.plan_type || null,
                token: a.token || null
              });
            }
          } else if (report) {
            report.errors.push(`${rootInfo.label} accounts.json 缺少有效的 accounts 数组`);
          }
        }
      }

      return Array.from(byEmail.values());
    }

    function listAntigravityToolsAccounts() {
      const roots = discoverExternalToolsRoots();
      if (!roots.length) return { ok: true, available: false, count: 0, accounts: [] };
      const mergedByEmail = new Map();
      for (const r of roots) {
        const entries = readExternalToolsIndex(r);
        for (const e of entries) {
          if (!mergedByEmail.has(e.email)) mergedByEmail.set(e.email, e);
        }
      }
      const items = Array.from(mergedByEmail.values());
      return {
        ok: true,
        available: items.length > 0,
        count: items.length,
        roots: roots.map(r => ({ kind: r.kind, label: r.label })),
        accounts: items.map(({ id, email, name, disabled, createdAt, sourceKind, sourceLabel }) => ({
          id,
          email,
          name,
          disabled,
          createdAt,
          sourceKind,
          sourceLabel
        }))
      };
    }

    function convertToolsQuotaToSnapshot(detail, email) {
      const q = detail?.quota;
      if (!q || typeof q !== 'object') return null;
      const rawGroups = Array.isArray(q.quota_groups) ? q.quota_groups : [];
      const rawModels = Array.isArray(q.models) ? q.models : [];
      if (!rawGroups.length && !rawModels.length) return null;

      const summaryGroups = rawGroups.map((g, idx) => ({
        groupId: g.group_id || g.display_name || `tools-group-${idx}`,
        displayName: g.display_name || g.displayName || '',
        description: g.description || '',
        buckets: (Array.isArray(g.buckets) ? g.buckets : []).map((b, bIdx) => ({
          bucketId: b.bucket_id || b.bucketId || `bucket-${bIdx}`,
          window: b.window || '',
          remainingFraction: typeof b.remaining_fraction === 'number'
            ? b.remaining_fraction
            : (typeof b.remainingFraction === 'number'
              ? b.remainingFraction
              : (typeof b.remaining_percentage === 'number' ? Math.max(0, Math.min(1, b.remaining_percentage / 100)) : undefined)),
          windowDurationSeconds: b.window_duration_seconds || b.windowDurationSeconds || undefined,
          resetTime: b.reset_time || b.resetTime || ''
        }))
      }));

      const clientModelConfigs = rawModels
        .filter(m => m && m.name)
        .map(m => ({
          modelId: m.name,
          label: m.display_name || m.name,
          modelOrAlias: { model: m.model || m.name },
          quotaInfo: {
            remainingFraction: typeof m.percentage === 'number' ? Math.max(0, Math.min(1, m.percentage / 100)) : undefined,
            resetTime: m.reset_time || undefined
          }
        }));

      const tierInfo = normalizeSubscriptionTierInfo(q.subscription_tier || q.raw_tier || '');
      const updatedMs = parseAcctPosMs(q.last_updated) ?? Date.now();

      const snap = buildModelQuotaSnapshot({
        userStatusRes: {
          userStatus: {
            email,
            planStatus: tierInfo.tierName ? { planInfo: { planName: tierInfo.tierName } } : undefined,
            cascadeModelConfigData: { clientModelConfigs }
          }
        },
        quotaSummaryRes: summaryGroups.length ? { groups: summaryGroups } : null,
        cascadeModelConfigs: clientModelConfigs,
        fetchMeta: { fetchedAtMs: updatedMs },
        nowMs: updatedMs
      });

      return { snapshot: snap, updatedAtMs: updatedMs, tierInfo };
    }

    function importFromAntigravityTools(selectedEmails = null) {
      const roots = discoverExternalToolsRoots();
      if (!roots.length) {
        return { ok: false, error: '未发现 ~/.antigravity_tools 或 Cockpit Tools 账号索引' };
      }
      const filterSet = Array.isArray(selectedEmails) && selectedEmails.length
        ? new Set(selectedEmails.map(normalizeEmail).filter(Boolean))
        : null;

      const store = loadStore();
      const imported = [];
      const warnings = [];
      const indexReport = { errors: [], warnings: [], invalidCount: 0 };
      let credentialsImportedCount = 0;
      const seenEmails = new Set();

      for (const r of roots) {
        const entries = readExternalToolsIndex(r, indexReport);
        for (const meta of entries) {
          const email = normalizeEmail(meta?.email || '');
          if (!email || seenEmails.has(email)) continue;
          if (filterSet && !filterSet.has(email)) continue;
          if (!filterSet && isAccountDeleted(store, email)) continue;
          seenEmails.add(email);
          if (filterSet) clearAccountDeletionTombstone(store, email);

          const { detail, decryptError } = readExternalAccountDetail(r.dir, meta.id);
          if (decryptError) {
            warnings.push(`${maskEmail(email)}: ${decryptError}`);
          } else if (!detail && meta.id) {
            const detailPath = path.join(r.dir, 'accounts', `${meta.id}.json`);
            if (fs.existsSync(detailPath)) {
              warnings.push(`${maskEmail(email)}: 账号详情文件已损坏或无法解析`);
            }
          }

          const tok = detail?.token || meta?.token || {};
          const refreshToken = String(tok.refresh_token || detail?.refresh_token || '').trim();
          const accessToken = String(tok.access_token || detail?.access_token || '').trim();
          const idToken = String(tok.id_token || detail?.id_token || '').trim();
          const rawExpTs = tok.expiry_timestamp ?? detail?.expiry_timestamp ?? null;
          const parsedExpMs = parseAcctPosMs(rawExpTs);
          const expiresAt = tok.expiry
            || (parsedExpMs !== null ? new Date(parsedExpMs).toISOString() : null);
          const hasCred = Boolean(refreshToken);
          if (hasCred) credentialsImportedCount += 1;

          const prev = store.accounts[email] || null;
          const toolsQuota = convertToolsQuotaToSnapshot(detail, email);
          const rawLastUsed = detail?.last_used ?? meta?.lastUsed ?? null;
          const lastUsedMs = parseAcctPosMs(rawLastUsed);
          const rawTier = detail?.quota?.subscription_tier || detail?.quota?.raw_tier || meta?.planType || null;
          const tierInfo = normalizeSubscriptionTierInfo(rawTier);
          const shouldAdoptToolsSnap = Boolean(
            toolsQuota?.snapshot
            && (!prev?.quotaSnapshot || !prev.lastQuotaUpdatedAtMs || toolsQuota.updatedAtMs > prev.lastQuotaUpdatedAtMs)
          );
          const susSig = detail?.quota?.is_forbidden ? detectAccountSuspendedSignal(detail?.quota?.forbidden_reason || '') : null;
          const toolsRawAvatar = detail?.profilePictureUrl || detail?.avatarUrl || detail?.photoUrl || detail?.picture || null;
          const safeLocalAvatar = isSafeDataImageUri(toolsRawAvatar) ? writeCachedAvatarDataUri(email, toolsRawAvatar) : null;

          upsertAccountRecord(store, {
            email,
            name: detail?.name || meta.name || email.split('@')[0],
            ...(safeLocalAvatar ? { profilePictureUrl: safeLocalAvatar } : {}),
            source: r.kind === 'cockpit_tools' ? 'cockpit_tools_import' : 'antigravity_tools_import',
            ...(hasCred ? {
              oauthClientKey: tok.oauth_client_key || (r.kind === 'cockpit_tools' ? 'antigravity_default' : 'antigravity_enterprise'),
              oauthClientId: tok.client_id || null,
              oauthClientKeyVerified: false,
              credential: { accessToken, refreshToken, expiresAt, idToken },
              authInvalid: false,
              authError: null
            } : {}),
            tierId: rawTier || undefined,
            tierName: tierInfo.tierName || undefined,
            ...(shouldAdoptToolsSnap ? { quotaSnapshot: toolsQuota.snapshot, lastQuotaUpdatedAtMs: toolsQuota.updatedAtMs } : {}),
            ...(lastUsedMs && (!prev?.lastUsedAtMs || lastUsedMs > prev.lastUsedAtMs) ? { lastUsedAtMs: lastUsedMs } : {}),
            ...(susSig ? { suspended: true, suspendedReason: susSig.reason, suspendedAtMs: Date.now() } : {})
          });
          imported.push(email);
        }
      }
      const allWarnings = [...indexReport.errors, ...indexReport.warnings, ...warnings];
      const invalidCount = Number(indexReport.invalidCount || 0);
      if (imported.length === 0 && (indexReport.errors.length > 0 || invalidCount > 0 || warnings.length > 0)) {
        const errDetail = allWarnings[0] || 'Tools 数据损坏或无可导入有效账号';
        return {
          ok: false,
          credentialsImported: false,
          credentialsImportedCount: 0,
          importedCount: 0,
          invalidCount,
          warnings: allWarnings,
          error: `导入失败：${errDetail}`,
          message: `未导入有效账号：${errDetail}`,
          accounts: []
        };
      }
      if (imported.length > 0) saveStore(store);
      const warnSuffix = allWarnings.length > 0
        ? `；另有 ${allWarnings.length} 条异常/无效记录（${allWarnings[0]}）`
        : '';
      return {
        ok: imported.length > 0 || allWarnings.length === 0,
        partial: imported.length > 0 && allWarnings.length > 0,
        credentialsImported: credentialsImportedCount > 0,
        credentialsImportedCount,
        importedCount: imported.length,
        invalidCount,
        warnings: allWarnings,
        message: imported.length > 0
          ? `已从 Tools 导入 ${imported.length} 个账号${credentialsImportedCount > 0 ? `（含 ${credentialsImportedCount} 份可刷新/可切换凭据）` : ''}${warnSuffix}`
          : '未发现可导入的 Tools 账号记录',
        accounts: imported.map(e => sanitizeAccountForView(store.accounts[e], store.activeAccountEmail))
      };
    }

    function importFromCockpitBackupJson(rawData) {
      let data = rawData;
      if (typeof rawData === 'string') {
        try { data = JSON.parse(rawData); } catch (e) {
          return { ok: false, error: `JSON 解析失败: ${e?.message || e}` };
        }
      }
      if (!data || typeof data !== 'object') {
        return { ok: false, error: '无效的 Cockpit Tools 导出数据' };
      }
      if (data.schema && data.schema !== 'cockpit-tools.data-transfer') {
        return { ok: false, error: `不支持的导出格式 schema: ${data.schema}` };
      }
      const list = data?.accounts?.platforms?.antigravity?.exported_data;
      if (!Array.isArray(list) || !list.length) {
        return { ok: false, error: '导出文件中未找到 Antigravity 账号数据' };
      }
      const store = loadStore();
      const imported = [];
      for (const item of list) {
        const email = normalizeEmail(item?.email || '');
        const refreshToken = String(item?.refresh_token || item?.token?.refresh_token || '').trim();
        if (!email || !refreshToken) continue;
        clearAccountDeletionTombstone(store, email);
        upsertAccountRecord(store, {
          email,
          name: item?.name || email.split('@')[0],
          source: 'cockpit_tools_backup',
          oauthClientKey: item?.oauth_client_key || item?.token?.oauth_client_key || 'antigravity_default',
          oauthClientId: item?.client_id || item?.token?.client_id || null,
          oauthClientKeyVerified: false,
          credential: {
            accessToken: String(item?.access_token || item?.token?.access_token || '').trim(),
            refreshToken,
            expiresAt: item?.expiry || null,
            idToken: String(item?.id_token || item?.token?.id_token || '').trim()
          },
          authInvalid: false,
          authError: null
        });
        imported.push(email);
      }
      saveStore(store);
      return {
        ok: imported.length > 0,
        credentialsImported: imported.length > 0,
        importedCount: imported.length,
        message: imported.length > 0 ? `已从 Cockpit Tools 备份导入 ${imported.length} 个账号` : '导出文件中无有效凭据账号',
        accounts: imported.map(e => sanitizeAccountForView(store.accounts[e], store.activeAccountEmail))
      };
    }

    let activeOAuthCancelFn = null;

    function cancelOAuthLogin() {
      if (typeof activeOAuthCancelFn === 'function') {
        const fn = activeOAuthCancelFn;
        activeOAuthCancelFn = null;
        try { fn(); } catch { }
        return { ok: true, cancelled: true, message: '已取消 OAuth 登录授权' };
      }
      return { ok: true, cancelled: false, message: '当前无进行中的 OAuth 登录' };
    }

    async function startOAuthLogin({ openExternal = options.openExternal || null, timeoutMs = 120000, directBackupAccountQuotaQueryEnabled } = {}) {
      if (!isDirectGoogleInternalApiEnabled({ directBackupAccountQuotaQueryEnabled })) {
        return {
          ok: false,
          blockedByPolicy: true,
          reason: 'direct_query_disabled',
          error: '用 Google 登录添加账号需要开启「允许插件直接请求 Google 接口（有封号风险）」。也可以先在 Antigravity 里登录这个账号，再点「导入当前账号」，不需要开启。'
        };
      }
      if (typeof activeOAuthCancelFn === 'function') {
        cancelOAuthLogin();
      }
      const stateStr = crypto.randomBytes(16).toString('hex');
      let server = null;
      let boundPort = 0;
      let curStage = 'oauth_callback_bind';

      const logFailAndReturn = (stage, err, extraDiag = {}) => {
        const diag = err?.diagnostics || {};
        const entry = {
          action: 'oauth_login',
          stage: err?.stage || stage,
          targetHost: err?.targetHost || diag.targetHost || extraDiag.targetHost || null,
          proxySource: diag.proxySource || extraDiag.proxySource || 'direct',
          proxyProtocol: diag.proxyProtocol || extraDiag.proxyProtocol || 'direct',
          proxyEndpoint: diag.proxyEndpoint || extraDiag.proxyEndpoint || null,
          httpStatus: err?.httpStatus ?? diag.httpStatus ?? null,
          errorCode: diag.errorCode || err?.code || null,
          ok: false,
          message: sanitizeDiagnosticErrorText(err)
        };
        const st = loadStore();
        const recorded = recordDiag(st, entry);
        saveStore(st);
        return {
          ok: false,
          stage: recorded.stage,
          targetHost: recorded.targetHost,
          httpStatus: recorded.httpStatus,
          proxySource: recorded.proxySource,
          proxyEndpoint: recorded.proxyEndpoint,
          errorCode: recorded.errorCode,
          error: recorded.message,
          diagnostics: recorded
        };
      };

      let code = '';
      try {
        code = await new Promise((resolve, reject) => {
          let port = CALLBACK_PORT_START;
          let tries = 0;
          let settled = false;
          const closeCallbackServer = () => {
            try { server?.close(); } catch { }
            try { server?.closeAllConnections?.(); } catch { }
          };
          const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            activeOAuthCancelFn = null;
            closeCallbackServer();
            reject(attachStageErrorMeta(new Error('OAuth 授权超时（请重新点击登录添加后在浏览器完成授权）'), curStage, '127.0.0.1', null, null));
          }, timeoutMs);

          activeOAuthCancelFn = () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            closeCallbackServer();
            const cancelErr = attachStageErrorMeta(new Error('已取消 OAuth 授权登录'), 'user_cancelled', '127.0.0.1', null, null);
            cancelErr.cancelled = true;
            reject(cancelErr);
          };

          const handleReq = (req, res) => {
            try {
              const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${boundPort}`);
              if (reqUrl.pathname === '/favicon.ico') {
                res.writeHead(204, { Connection: 'close' });
                res.end();
                return;
              }
              const errParam = reqUrl.searchParams.get('error');
              const codeParam = reqUrl.searchParams.get('code');
              const stParam = reqUrl.searchParams.get('state');
              if (errParam) {
                res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' });
                res.end('<html><body><h3>OAuth 授权失败</h3><p>您可以关闭此标签页。</p></body></html>');
                if (!settled) {
                  settled = true;
                  clearTimeout(timer);
                  closeCallbackServer();
                  reject(attachStageErrorMeta(new Error(`OAuth 拒绝或失败: ${errParam}`), 'loopback_callback', '127.0.0.1', 400, null));
                }
                return;
              }
              if (codeParam && stParam === stateStr) {
                res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' });
                res.end('<html><body><h3>授权回调已接收，正在返回 Antigravity Context Viewer…</h3><script>setTimeout(()=>window.close(),1500)</script></body></html>');
                if (!settled) {
                  settled = true;
                  clearTimeout(timer);
                  closeCallbackServer();
                  resolve(codeParam);
                }
                return;
              }
              res.writeHead(400, { Connection: 'close' });
              res.end('Invalid callback');
            } catch (e) {
              res.writeHead(500);
              res.end('Error');
            }
          };

          const tryNextPort = () => {
            if (tries >= CALLBACK_PORT_RANGE) {
              if (!settled) {
                settled = true;
                clearTimeout(timer);
                reject(attachStageErrorMeta(new Error('无法绑定本地 OAuth 回调端口'), 'oauth_callback_bind', '127.0.0.1', null, null));
              }
              return;
            }
            const s = http.createServer(handleReq);
            s.on('error', err => {
              try { s.close(); } catch { }
              if (err.code === 'EADDRINUSE') {
                port++;
                tries++;
                tryNextPort();
              } else if (!settled) {
                settled = true;
                clearTimeout(timer);
                reject(attachStageErrorMeta(err, 'oauth_callback_bind', '127.0.0.1', null, null));
              }
            });
            s.listen(port, '127.0.0.1', () => {
              const oauthCfg = resolveAntigravityOAuthConfig(oauthResolveOpts);
              if (!oauthCfg?.clientId || !oauthCfg?.clientSecret) {
                if (!settled) {
                  settled = true;
                  clearTimeout(timer);
                  try { s.close(); } catch { }
                  reject(attachStageErrorMeta(
                    new Error('未检测到可用 OAuth 客户端配置；可通过“导入当前”或“导入 Tools”添加账号，或设置 AG_OAUTH_CLIENT_ID / AG_OAUTH_CLIENT_SECRET。'),
                    'oauth_config',
                    null,
                    null,
                    null
                  ));
                }
                return;
              }
              server = s;
              boundPort = port;
              curStage = 'loopback_callback';
              const redirectUri = `http://127.0.0.1:${boundPort}`;
              const params = new URLSearchParams({
                client_id: oauthCfg.clientId,
                redirect_uri: redirectUri,
                response_type: 'code',
                scope: ANTIGRAVITY_OAUTH_SCOPES.join(' '),
                access_type: 'offline',
                prompt: 'select_account consent',
                state: stateStr
              });
              const authUrl = `${OAUTH_AUTH_URL}?${params.toString()}`;
              if (typeof openExternal === 'function') {
                Promise.resolve(openExternal(authUrl)).catch(() => { });
              } else {
                openExternalUrlWithOsFallback(authUrl);
              }
            });
          };
          tryNextPort();
        });
      } catch (e) {
        activeOAuthCancelFn = null;
        if (e?.cancelled) {
          return { ok: false, cancelled: true, stage: 'user_cancelled', message: '已取消 OAuth 授权登录' };
        }
        return logFailAndReturn(e?.stage || curStage, e, { targetHost: '127.0.0.1', proxySource: 'loopback_direct' });
      }
      activeOAuthCancelFn = null;

      const redirectUri = `http://127.0.0.1:${boundPort}`;
      const loginOAuthCfg = resolveAntigravityOAuthConfig(oauthResolveOpts);
      let tokData;
      try {
        curStage = 'token_exchange';
        tokData = await exchangeOAuthCode(code, redirectUri, customFetch, loginOAuthCfg);
      } catch (e) {
        return logFailAndReturn('token_exchange', e, { targetHost: 'oauth2.googleapis.com' });
      }

      let userInfo;
      try {
        curStage = 'userinfo_fetch';
        userInfo = await fetchGoogleUserInfo(tokData.access_token, customFetch);
      } catch (e) {
        return logFailAndReturn('userinfo_fetch', e, { targetHost: 'www.googleapis.com' });
      }

      let rec;
      const normEmail = normalizeEmail(userInfo.email);
      let existedBefore = false;
      const oauthAvatarRaw = userInfo.picture || decodeJwtPicture(tokData.id_token || '') || null;
      const cachedOauthAvatar = oauthAvatarRaw ? await resolveAndCacheAvatar(normEmail, oauthAvatarRaw) : null;
      try {
        curStage = 'credential_persist';
        const store = loadStore();
        existedBefore = Boolean(store.accounts[normEmail]);
        clearAccountDeletionTombstone(store, normEmail);
        rec = upsertAccountRecord(store, {
          email: normEmail,
          name: userInfo.name,
          profilePictureUrl: cachedOauthAvatar || oauthAvatarRaw || null,
          source: 'oauth_login',
          oauthClientKey: loginOAuthCfg?.key || 'antigravity_default',
          oauthClientId: loginOAuthCfg?.clientId || null,
          oauthClientKeyVerified: true,
          credential: {
            accessToken: tokData.access_token,
            refreshToken: tokData.refresh_token || '',
            expiresAt: new Date(Date.now() + (Number(tokData.expires_in) || 3600) * 1000).toISOString(),
            idToken: tokData.id_token || ''
          },
          authInvalid: false,
          authError: null
        });
        recordDiag(store, {
          action: 'oauth_login',
          stage: 'credential_persist',
          targetHost: 'local_store',
          proxySource: tokData?._diagnostics?.proxySource || 'plugin_config',
          proxyProtocol: tokData?._diagnostics?.proxyProtocol || 'direct',
          proxyEndpoint: tokData?._diagnostics?.proxyEndpoint || null,
          httpStatus: 200,
          ok: true,
          message: `凭据已保存 (${maskEmail(normEmail)})`
        });
        saveStore(store);
      } catch (e) {
        return logFailAndReturn('credential_persist', e, { targetHost: 'local_store' });
      }

      const quotaRes = await refreshAccountQuota(normEmail, { stage: 'initial_quota_fetch', manual: true, source: 'oauth_login_initial' });
      const freshStore = loadStore();
      const viewAccount = sanitizeAccountForView(freshStore.accounts[normEmail] || rec, freshStore.activeAccountEmail);
      if (!quotaRes.ok) {
        return {
          ok: true,
          quotaOk: false,
          updatedExisting: existedBefore,
          stage: quotaRes.stage || 'initial_quota_fetch',
          targetHost: quotaRes.targetHost || 'cloudcode-pa.googleapis.com',
          httpStatus: quotaRes.httpStatus ?? null,
          quotaError: quotaRes.error || '初始额度查询暂不可用',
          account: viewAccount
        };
      }
      return {
        ok: true,
        quotaOk: true,
        updatedExisting: existedBefore,
        stage: 'completed',
        account: viewAccount
      };
    }

    function addAccountWithCredential({ email, name, accessToken, refreshToken, expiresAt, idToken, source = 'manual' }) {
      const cleanEmail = normalizeEmail(email);
      if (!cleanEmail) return { ok: false, error: '邮箱格式无效' };
      const store = loadStore();
      clearAccountDeletionTombstone(store, cleanEmail);
      const rec = upsertAccountRecord(store, {
        email: cleanEmail,
        name,
        source,
        credential: { accessToken, refreshToken, expiresAt, idToken },
        authInvalid: false,
        authError: null
      });
      saveStore(store);
      return { ok: true, account: sanitizeAccountForView(rec, store.activeAccountEmail) };
    }

    function removeAccount(email) {
      const clean = normalizeEmail(email);
      if (!clean) return { ok: false, error: '无效邮箱' };
      const store = loadStore();
      if (!store.accounts[clean]) return { ok: false, error: '账号不存在' };

      const removedScopeKey = store.accounts[clean].accountScopeKey || buildAccountScopeKey(clean);
      const wasActive = store.activeAccountEmail === clean;

      delete store.accounts[clean];
      if (!store.deletedAccounts || typeof store.deletedAccounts !== 'object') {
        store.deletedAccounts = {};
      }
      store.deletedAccounts[clean] = {
        deletedAtMs: Date.now(),
        scopeKey: removedScopeKey
      };
      store.autoSwitch.candidates = (store.autoSwitch.candidates || []).filter(e => normalizeEmail(e) !== clean);

      inFlightAccountRefresh.delete(clean);
      accountRefreshBackoff.delete(clean);
      accountRefreshStatus.delete(removedScopeKey);
      avatarMemoryCache.delete(removedScopeKey);
      try {
        const avatarFile = getAvatarCacheFilePath(removedScopeKey);
        if (fs.existsSync(avatarFile)) fs.unlinkSync(avatarFile);
      } catch { }

      for (const k of Array.from(debounceState.keys())) {
        if (k === clean || k.startsWith(`${clean}|`) || k.startsWith(`${clean}:`)) debounceState.delete(k);
      }

      if (wasActive) {
        store.activeAccountEmail = null;
        debounceState.clear();
        if (store.autoSwitchStatus && (store.autoSwitchStatus.state === 'waiting_idle' || store.autoSwitchStatus.state === 'pending_idle')) {
          store.autoSwitchStatus.state = store.autoSwitch.enabled ? 'watching' : 'disabled';
          store.autoSwitchStatus.blockedReason = null;
        }
      }

      if (store.keepalive) {
        const targetEmail = normalizeEmail(store.keepalive.targetAccountEmail);
        if (targetEmail === clean || (wasActive && !targetEmail)) {
          store.keepalive.enabled = false;
          store.keepalive.targetAccountEmail = null;
          store.keepaliveState = {
            ...(store.keepaliveState || {}),
            running: false,
            stopReason: 'account_removed'
          };
          try { if (fs.existsSync(keepaliveLockPath)) fs.unlinkSync(keepaliveLockPath); } catch { }
        }
      }

      const remainingCount = Object.keys(store.accounts).length;
      if (remainingCount === 0) {
        store.activeAccountEmail = null;
        store.autoSwitch.enabled = false;
        store.autoSwitchStatus = {
          ...(store.autoSwitchStatus || {}),
          state: 'disabled',
          blockedReason: null
        };
        debounceState.clear();
      }

      saveStore(store);
      return { ok: true, removedEmail: clean, removedScopeKey, wasActive, remainingCount };
    }

    async function ensureFreshTokenForAccount(email, opts = {}) {
      const clean = normalizeEmail(email);
      const store = loadStore();
      const rec = store.accounts[clean];
      if (!rec) throw new Error(`账号不存在: ${clean}`);
      const expiresAtMs = rec.credential?.expiresAt ? Date.parse(rec.credential.expiresAt) : 0;
      const isNearExpiry = opts.forceRefresh === true
        || !rec.credential?.accessToken
        || !Number.isFinite(expiresAtMs)
        || (expiresAtMs - Date.now() < 5 * 60 * 1000);
      if (!isNearExpiry) return { ...rec.credential, _freshlyRefreshed: false };
      if (!isDirectGoogleInternalApiEnabled(opts)) {
        throw Object.assign(new Error(DIRECT_QUERY_DISABLED_ERROR), {
          blockedByPolicy: true,
          reason: 'direct_query_disabled'
        });
      }
      if (!rec.credential?.refreshToken) {
        throw Object.assign(new Error('缺少 refresh_token 凭据，请重新导入凭据或重新授权'), {
          code: 'MISSING_REFRESH_TOKEN',
          reason: 'missing_refresh_token',
          isAuthInvalid: true
        });
      }
      const proxyConfigOptions = resolveManagerProxyConfig(opts);
      const candidates = resolveAllAntigravityOAuthConfigs({
        ...oauthResolveOpts,
        oauthSlot: rec.oauthSlot || inferOAuthSlot({ oauthClientKey: rec.oauthClientKey, oauthClientId: rec.oauthClientId }),
        oauthClientKey: rec.oauthClientKey || (rec.source === 'antigravity_tools_import' ? 'antigravity_enterprise' : ''),
        preferredClientId: rec.oauthClientId || ''
      });
      const configsToTry = candidates.length ? candidates : [null];
      let lastErr = null;
      let firstAuthInvalidErr = null;
      for (let i = 0; i < configsToTry.length; i++) {
        const cfg = configsToTry[i];
        try {
          const refreshed = await refreshOAuthAccessToken(rec.credential.refreshToken, customFetch, cfg, proxyConfigOptions);
          const nextStore = loadStore();
          if (nextStore.accounts[clean]) {
            nextStore.accounts[clean].credential = { ...nextStore.accounts[clean].credential, ...refreshed };
            if (refreshed.oauthClientId) nextStore.accounts[clean].oauthClientId = refreshed.oauthClientId;
            if (refreshed.oauthClientKey) {
              nextStore.accounts[clean].oauthClientKey = refreshed.oauthClientKey;
              nextStore.accounts[clean].oauthSlot = inferOAuthSlot({
                oauthClientKey: refreshed.oauthClientKey,
                oauthClientId: refreshed.oauthClientId
              });
              nextStore.accounts[clean].oauthClientKeyVerified = true;
            }
            nextStore.accounts[clean].authInvalid = false;
            nextStore.accounts[clean].authError = null;
            saveStore(nextStore);
            return { ...nextStore.accounts[clean].credential, _freshlyRefreshed: true };
          }
          return { ...refreshed, _freshlyRefreshed: true };
        } catch (e) {
          lastErr = e;
          if (e?.isAuthInvalid && !firstAuthInvalidErr) firstAuthInvalidErr = e;

          const lockedClientKey = Boolean(rec.oauthClientKeyVerified) && Boolean(rec.oauthClientKey && cfg?.key && cfg.key === rec.oauthClientKey);
          const canRetryNextOfficialPair = (i + 1 < configsToTry.length) && (e.isClientMismatch || (e.isAuthInvalid && !lockedClientKey));
          if (canRetryNextOfficialPair) continue;
          break;
        }
      }
      const finalErr = (firstAuthInvalidErr && lastErr?.isClientMismatch) ? firstAuthInvalidErr : lastErr;
      if (finalErr?.isAuthInvalid) {
        const nextStore = loadStore();
        if (nextStore.accounts[clean]) {
          nextStore.accounts[clean].authInvalid = true;
          nextStore.accounts[clean].authError = finalErr.message;
          saveStore(nextStore);
        }
      }
      throw finalErr;
    }

    function queryIntervalLocalUsage(scopeKey, poolKey, startMs, endMs, options = {}) {
      let localStats = {
        requestCount: 0,
        uncachedInputTokens: 0,
        cacheCreationTokens: 0,
        cacheReadTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        costUsd: 0,
        keepaliveRequests: 0,
        keepaliveTokens: 0
      };
      if (typeof options.queryLocalUsageInWindow === 'function') {
        localStats = { ...localStats, ...(options.queryLocalUsageInWindow({ accountScopeKey: scopeKey, poolKey, startMs, endMs }) || {}) };
      } else if (collector && typeof collector.summarizeAccountWindowUsage === 'function') {
        localStats = {
          ...localStats,
          ...(collector.summarizeAccountWindowUsage({
            accountScopeKey: scopeKey,
            poolKey,
            startMs,
            endMs,
            ledgerPath: options.ledgerPath || undefined,
            agDir: options.agDir || pluginSettingsDir || undefined
          }) || {})
        };
      }
      return localStats;
    }

    function normalizeIntervalWindowKey(bucket) {
      const raw = String(bucket?.windowKey || bucket?.windowShort || bucket?.bucketId || '').toLowerCase();
      if (raw === '5h' || raw.includes('5h') || raw.includes('five') || raw.includes('hour')) return '5h';
      if (raw === 'weekly' || raw === '7d' || raw.includes('week') || raw.includes('7d')) return 'weekly';
      return raw || 'primary';
    }

    function parseIsoTimeMs(iso) {
      if (!iso) return NaN;
      const t = Date.parse(String(iso));
      return Number.isFinite(t) ? t : NaN;
    }

    function hasResetTimeShifted(prevIso, nextIso, toleranceMs = 60000) {
      if (!prevIso || !nextIso || prevIso === nextIso) return false;
      const prevMs = parseIsoTimeMs(prevIso);
      const nextMs = parseIsoTimeMs(nextIso);
      if (Number.isFinite(prevMs) && Number.isFinite(nextMs)) {
        return Math.abs(nextMs - prevMs) > toleranceMs;
      }
      return true;
    }

    function computePoolBucketDeltas(prevPool, nextPool, baseBucketDeltas = null) {
      const isValidBucketFrac = (v) => v !== null && v !== undefined && typeof v !== 'boolean' && !(typeof v === 'string' && !v.trim()) && Number.isFinite(Number(v));
      const prevMap = new Map();
      for (const b of (Array.isArray(prevPool?.buckets) ? prevPool.buckets : [])) {
        if (!b || !isValidBucketFrac(b.remainingFraction)) continue;
        prevMap.set(normalizeIntervalWindowKey(b), b);
      }
      const out = Object.create(null);
      for (const b of (Array.isArray(nextPool?.buckets) ? nextPool.buckets : [])) {
        if (!b || !isValidBucketFrac(b.remainingFraction)) continue;
        const wk = normalizeIntervalWindowKey(b);
        const pb = prevMap.get(wk);
        if (!pb) continue;
        const basePrev = baseBucketDeltas && baseBucketDeltas[wk] ? baseBucketDeltas[wk] : null;
        const prevStepFrac = Number(pb.remainingFraction);
        const endFrac = Number(b.remainingFraction);
        const prevResetIso = basePrev?.resetTimeIso || pb.resetTimeIso || pb.resetTime || null;
        const nextResetIso = b.resetTimeIso || b.resetTime || null;
        const subBucketReset = Boolean(
          basePrev?.resetDetected
          || (endFrac > prevStepFrac + 0.015)
          || hasResetTimeShifted(prevResetIso, nextResetIso, 60000)
        );
        const startFrac = (basePrev && basePrev.startRemainingFraction !== null && basePrev.startRemainingFraction !== undefined && basePrev.startRemainingFraction !== '' && typeof basePrev.startRemainingFraction !== 'boolean' && Number.isFinite(Number(basePrev.startRemainingFraction)))
          ? Number(basePrev.startRemainingFraction)
          : prevStepFrac;
        const startPct = Number((startFrac * 100).toFixed(4));
        const endPct = Number((endFrac * 100).toFixed(4));
        out[wk] = {
          windowKey: wk,
          startRemainingFraction: Number(startFrac.toFixed(6)),
          endRemainingFraction: Number(endFrac.toFixed(6)),
          startRemainingPct: startPct,
          endRemainingPct: endPct,
          deltaPp: Number(((endFrac - startFrac) * 100).toFixed(4)),
          resetTimeIso: nextResetIso,
          ...(subBucketReset ? { resetDetected: true } : {})
        };
      }
      return Object.keys(out).length ? out : null;
    }

    function recordQuotaComparisonSample(store, email, prevSnapshot, prevAtMs, nextSnapshot, nextAtMs, options = {}) {
      const cleanEmail = normalizeEmail(email);
      if (!cleanEmail || !nextSnapshot || !Array.isArray(nextSnapshot.pools)) return;
      const scopeKey = buildAccountScopeKey(cleanEmail);
      const parsedNextAt = parseOptNum(nextAtMs, NaN, 1);
      const nowMs = Number.isFinite(parsedNextAt)
        ? ((parsedNextAt > 1e9 && parsedNextAt < 1e11) ? parsedNextAt * 1000 : parsedNextAt)
        : Date.now();
      const gapSplitMs = parseOptNum(options.gapSplitMs, 30 * 60 * 1000, 1);

      if (!Array.isArray(store.quotaIntervals)) store.quotaIntervals = [];

      for (const pool of nextSnapshot.pools) {
        if (!pool || pool.noPermission || pool.remainingFraction == null) continue;
        const pb = pool.primaryBucket || selectPrimaryQuotaBucket(pool.buckets || []).primaryBucket;
        const winKey = pb?.windowKey || 'primary';
        const winShort = pb?.windowShort || '';
        const endPct = Number((pool.remainingFraction * 100).toFixed(2));

        const prevPool = prevSnapshot?.pools?.find(p => p.poolKey === pool.poolKey) || null;
        if (!prevPool || prevPool.remainingFraction == null || prevAtMs == null || prevAtMs >= nowMs) {
          continue;
        }

        const startPct = Number((prevPool.remainingFraction * 100).toFixed(2));
        const timeGapMs = nowMs - prevAtMs;
        const isSwitchedDuringWindow = Boolean(options.accountSwitched);
        const debounceMs = parseOptNum(options.debounceMs, 2000, 0);
        const prevPb = prevPool.primaryBucket || selectPrimaryQuotaBucket(prevPool.buckets || []).primaryBucket;
        const resolveResetIsoOrMs = (bucketObj, poolObj) => {
          const rawIso = bucketObj?.resetTimeIso || bucketObj?.resetTime || bucketObj?.reset_time
            || poolObj?.resetTimeIso || poolObj?.resetTime || poolObj?.reset_time || null;
          if (typeof rawIso === 'string' && rawIso.trim()) return rawIso.trim();
          const rawMs = bucketObj?.resetAtMs ?? poolObj?.resetAtMs;
          if (rawMs !== null && rawMs !== undefined && rawMs !== '' && typeof rawMs !== 'boolean' && Number.isFinite(Number(rawMs)) && Number(rawMs) > 0) {
            const ms = (Number(rawMs) > 1e9 && Number(rawMs) < 1e11) ? Number(rawMs) * 1000 : Number(rawMs);
            return new Date(ms).toISOString();
          }
          return null;
        };
        const prevResetIso = resolveResetIsoOrMs(prevPb, prevPool);
        const nextResetIso = resolveResetIsoOrMs(pb, pool);
        const prevResetMs = prevResetIso ? Date.parse(prevResetIso) : NaN;
        const resetPassedBetween = Number.isFinite(prevResetMs) && prevResetMs > prevAtMs && prevResetMs <= nowMs;
        const resetShifted = hasResetTimeShifted(prevResetIso, nextResetIso, 60000);
        if (debounceMs > 0 && !isSwitchedDuringWindow && timeGapMs < debounceMs && endPct === startPct && !resetShifted && !resetPassedBetween) {
          continue;
        }
        const isResetOrRecovery = endPct > startPct + 1.0 || resetShifted || resetPassedBetween;
        const hasGap = timeGapMs > gapSplitMs || Boolean(options.hadStaleOrOfflineGap);

        let splitReason = null;
        if (isSwitchedDuringWindow) splitReason = 'account_switched';
        else if (isResetOrRecovery) splitReason = endPct >= 99 ? 'quota_reset' : 'rolling_recovery';
        else if (hasGap) splitReason = 'sampling_gap';

        if (!splitReason && !hasGap) {
          let mergeIdx = -1;
          for (let i = store.quotaIntervals.length - 1; i >= 0; i--) {
            const cand = store.quotaIntervals[i];
            if (!cand || cand.poolKey !== pool.poolKey) continue;
            if (String(cand.accountScopeKey || '').toLowerCase() !== String(scopeKey || '').toLowerCase()) break;
            if (!cand.splitReason && !cand.hasSamplingGap && cand.isReliableContinuous !== false
              && Number.isFinite(cand.endAtMs) && cand.endAtMs <= nowMs
              && (nowMs - cand.endAtMs) <= gapSplitMs
              && (cand.endAtMs === prevAtMs || Math.abs(cand.endAtMs - prevAtMs) <= gapSplitMs)) {
              mergeIdx = i;
            }
            break;
          }
          if (mergeIdx >= 0) {
            const baseIv = store.quotaIntervals[mergeIdx];
            const mergedStartMs = baseIv.startAtMs;
            const mergedStats = queryIntervalLocalUsage(scopeKey, pool.poolKey, mergedStartMs, nowMs, options);
            const mergedBucketDeltas = computePoolBucketDeltas(prevPool, pool, baseIv.bucketDeltas || null);
            store.quotaIntervals[mergeIdx] = {
              ...baseIv,
              endAtMs: nowMs,
              endRemainingPct: endPct,
              deltaPp: Number((endPct - baseIv.startRemainingPct).toFixed(2)),
              ...(mergedBucketDeltas ? { bucketDeltas: mergedBucketDeltas } : {}),
              requestCount: mergedStats.requestCount || 0,
              uncachedInputTokens: mergedStats.uncachedInputTokens || 0,
              cacheCreationTokens: mergedStats.cacheCreationTokens || 0,
              cacheReadTokens: mergedStats.cacheReadTokens || 0,
              outputTokens: mergedStats.outputTokens || 0,
              totalTokens: mergedStats.totalTokens || 0,
              costUsd: Number((Number(mergedStats.costUsd) || 0).toFixed(4)),
              keepaliveRequests: mergedStats.keepaliveRequests || 0,
              keepaliveTokens: mergedStats.keepaliveTokens || 0,
              updatedAtMs: nowMs
            };
            continue;
          }
        }

        const localStats = queryIntervalLocalUsage(scopeKey, pool.poolKey, prevAtMs, nowMs, options);
        const bucketDeltas = computePoolBucketDeltas(prevPool, pool, null);

        const deltaPp = Number((endPct - startPct).toFixed(2));
        const interval = {
          id: `qi_${scopeKey}_${pool.poolKey}_${nowMs}`,
          email: cleanEmail,
          accountScopeKey: scopeKey,
          poolKey: pool.poolKey,
          poolTitle: pool.title || pool.poolKey,
          windowKey: winKey,
          windowShort: winShort,
          startAtMs: prevAtMs,
          endAtMs: nowMs,
          startRemainingPct: startPct,
          endRemainingPct: endPct,
          deltaPp,
          ...(bucketDeltas ? { bucketDeltas } : {}),
          requestCount: localStats.requestCount || 0,
          uncachedInputTokens: localStats.uncachedInputTokens || 0,
          cacheCreationTokens: localStats.cacheCreationTokens || 0,
          cacheReadTokens: localStats.cacheReadTokens || 0,
          outputTokens: localStats.outputTokens || 0,
          totalTokens: localStats.totalTokens || 0,
          costUsd: Number((Number(localStats.costUsd) || 0).toFixed(4)),
          keepaliveRequests: localStats.keepaliveRequests || 0,
          keepaliveTokens: localStats.keepaliveTokens || 0,
          hasSamplingGap: hasGap,
          splitReason,
          isReliableContinuous: !splitReason && !hasGap,
          updatedAtMs: nowMs,
          disclaimer: '同一账号其余设备并发使用、平台按比例取整、滚动恢复及采样延迟均会导致账面百分比变化与本机 Token 消耗不成严格线性关系。'
        };
        store.quotaIntervals.push(interval);
      }

      if (store.quotaIntervals.length > 200) {
        store.quotaIntervals = store.quotaIntervals.slice(-200);
      }
    }

    function rebuildQuotaIntervalsFromHistory(options = {}) {
      const gapSplitMs = Number(options.gapSplitMs) || 30 * 60 * 1000;
      const store = loadStore();
      const rawList = Array.isArray(store.quotaIntervals) ? store.quotaIntervals.slice() : [];
      const sorted = rawList
        .filter(iv => iv && iv.accountScopeKey && iv.poolKey && Number.isFinite(iv.startAtMs) && Number.isFinite(iv.endAtMs) && iv.endAtMs >= iv.startAtMs)
        .sort((a, b) => (a.startAtMs - b.startAtMs) || (a.endAtMs - b.endAtMs));

      const merged = [];

      const lastMergedByPool = new Map();
      const normalizeIntervalBucketWindowKey = (rawWinKey) => {
        const k = normalizeQuotaMetricWindowKey(rawWinKey);
        if (k === '7d') return 'weekly';
        return k;
      };
      const findNormalizedBucketDelta = (bdMap, rawWinKey) => {
        if (!bdMap || typeof bdMap !== 'object') return null;
        if (bdMap[rawWinKey]) return bdMap[rawWinKey];
        const normTarget = normalizeIntervalBucketWindowKey(rawWinKey);
        if (!normTarget) return null;
        for (const [k, v] of Object.entries(bdMap)) {
          if (normalizeIntervalBucketWindowKey(k) === normTarget) return v;
        }
        return null;
      };
      const normalizeBucketDeltasMap = (bdMap) => {
        const out = {};
        if (!bdMap || typeof bdMap !== 'object') return out;
        for (const [wk, val] of Object.entries(bdMap)) {
          if (!val || typeof val !== 'object') continue;
          const normKey = normalizeIntervalBucketWindowKey(wk) || wk;
          out[normKey] = { ...val, windowKey: val.windowKey ? (normalizeIntervalBucketWindowKey(val.windowKey) || val.windowKey) : normKey };
        }
        return out;
      };
      for (const cur of sorted) {
        const prev = lastMergedByPool.get(cur.poolKey) || null;
        const prevWinKey = normalizeIntervalBucketWindowKey(prev?.windowKey) || prev?.windowKey || 'primary';
        const curWinKey = normalizeIntervalBucketWindowKey(cur?.windowKey) || cur?.windowKey || 'primary';
        const prevMainResetIso = findNormalizedBucketDelta(prev?.bucketDeltas, prevWinKey)?.resetTimeIso || null;
        const curMainResetIso = findNormalizedBucketDelta(cur?.bucketDeltas, curWinKey)?.resetTimeIso || null;
        const mainResetShifted = hasResetTimeShifted(prevMainResetIso, curMainResetIso, 60000);
        const canMerge = prev
          && String(prev.accountScopeKey || '').toLowerCase() === String(cur.accountScopeKey || '').toLowerCase()
          && prev.poolKey === cur.poolKey
          && !prev.splitReason && !prev.hasSamplingGap && prev.isReliableContinuous !== false
          && !cur.splitReason && !cur.hasSamplingGap && cur.isReliableContinuous !== false
          && !mainResetShifted
          && cur.startAtMs >= prev.startAtMs
          && (cur.startAtMs - prev.endAtMs) <= gapSplitMs
          && cur.endRemainingPct <= (cur.startRemainingPct + 1.0)
          && cur.endRemainingPct <= (prev.endRemainingPct + 1.0);

        if (canMerge) {
          prev.endAtMs = Math.max(prev.endAtMs, cur.endAtMs);
          prev.endRemainingPct = cur.endRemainingPct;
          prev.deltaPp = Number((prev.endRemainingPct - prev.startRemainingPct).toFixed(2));
          if (cur.bucketDeltas && typeof cur.bucketDeltas === 'object') {
            const mergedBd = normalizeBucketDeltasMap(prev.bucketDeltas);
            const incomingBd = normalizeBucketDeltasMap(cur.bucketDeltas);
            for (const [wk, curBd] of Object.entries(incomingBd)) {
              const prevBd = mergedBd[wk];
              const isFiniteFracVal = (v) => v !== null && v !== undefined && v !== '' && typeof v !== 'boolean' && Number.isFinite(Number(v));
              if (prevBd && isFiniteFracVal(prevBd.startRemainingFraction) && isFiniteFracVal(curBd.endRemainingFraction)) {
                const startF = Number(prevBd.startRemainingFraction);
                const prevEndF = isFiniteFracVal(prevBd.endRemainingFraction) ? Number(prevBd.endRemainingFraction) : startF;
                const endF = Number(curBd.endRemainingFraction);
                const subReset = Boolean(
                  prevBd.resetDetected
                  || curBd.resetDetected
                  || (endF > prevEndF + 0.015)
                  || hasResetTimeShifted(prevBd.resetTimeIso, curBd.resetTimeIso, 60000)
                );
                mergedBd[wk] = {
                  ...prevBd,
                  endRemainingFraction: Number(endF.toFixed(6)),
                  endRemainingPct: Number((endF * 100).toFixed(4)),
                  deltaPp: Number(((endF - startF) * 100).toFixed(4)),
                  resetTimeIso: curBd.resetTimeIso || prevBd.resetTimeIso || null,
                  ...(subReset ? { resetDetected: true } : {})
                };
              } else {
                mergedBd[wk] = { ...curBd };
              }
            }
            if (Object.keys(mergedBd).length) prev.bucketDeltas = mergedBd;
          }
          prev.updatedAtMs = Math.max(prev.updatedAtMs || 0, cur.updatedAtMs || cur.endAtMs);
        } else {
          const copy = {
            ...cur,
            ...(cur.bucketDeltas && typeof cur.bucketDeltas === 'object' ? { bucketDeltas: normalizeBucketDeltasMap(cur.bucketDeltas) } : {})
          };
          merged.push(copy);
          lastMergedByPool.set(cur.poolKey, copy);
        }
      }

      for (const iv of merged) {
        const localStats = queryIntervalLocalUsage(iv.accountScopeKey, iv.poolKey, iv.startAtMs, iv.endAtMs, options);
        iv.requestCount = localStats.requestCount || 0;
        iv.uncachedInputTokens = localStats.uncachedInputTokens || 0;
        iv.cacheCreationTokens = localStats.cacheCreationTokens || 0;
        iv.cacheReadTokens = localStats.cacheReadTokens || 0;
        iv.outputTokens = localStats.outputTokens || 0;
        iv.totalTokens = localStats.totalTokens || 0;
        iv.costUsd = Number((Number(localStats.costUsd) || 0).toFixed(4));
        iv.keepaliveRequests = localStats.keepaliveRequests || 0;
        iv.keepaliveTokens = localStats.keepaliveTokens || 0;
      }

      store.quotaIntervals = merged.slice(-200);
      saveStore(store);
      return { ok: true, beforeCount: rawList.length, afterCount: store.quotaIntervals.length, intervals: store.quotaIntervals };
    }

    async function refreshAccountQuota(email, opts = {}) {
      const clean = normalizeEmail(email);
      const scopeKey = buildAccountScopeKey(clean);
      const store = loadStore();
      const rec = store.accounts[clean];
      const nowMs = resolveAcctNowMs(opts.nowMs);
      if (!rec || isAccountDeleted(store, clean)) return { ok: false, status: 'error', error: '账号不存在' };
      if (rec.suspended && opts.explicitVerify !== true) {
        setAccountRefreshStatus(scopeKey, {
          state: 'suspended',
          updatedAtMs: nowMs,
          lastSuccessAtMs: rec.lastQuotaUpdatedAtMs || null,
          unchanged: false,
          retryAtMs: null,
          error: '该账号当前处于停用状态，已停止后台刷新，请前往官方支持页确认状态或点击手动重新核验',
          reason: 'account_suspended'
        });
        return {
          ok: false,
          status: 'suspended',
          suspended: true,
          skipped: true,
          lastSuccessAtMs: rec.lastQuotaUpdatedAtMs || null,
          supportUrl: GOOGLE_ANTIGRAVITY_SUPPORT_URL,
          error: '该账号当前处于停用状态，已停止后台刷新，请前往官方支持页确认状态或点击手动重新核验'
        };
      }

      const activeBackoff = accountRefreshBackoff.get(clean);
      if (activeBackoff && nowMs < activeBackoff.untilMs && opts.explicitVerify !== true && !opts.mockQuotaSnapshot) {
        const retryAfterMs = Math.max(0, activeBackoff.untilMs - nowMs);
        setAccountRefreshStatus(scopeKey, {
          state: 'backoff',
          updatedAtMs: nowMs,
          lastSuccessAtMs: rec.lastQuotaUpdatedAtMs || null,
          unchanged: false,
          retryAtMs: activeBackoff.untilMs,
          error: activeBackoff.message,
          reason: 'rate_limited_429'
        });
        return {
          ok: false,
          status: 'backoff',
          backoffActive: true,
          retryAfterMs,
          retryAtMs: activeBackoff.untilMs,
          lastSuccessAtMs: rec.lastQuotaUpdatedAtMs || null,
          account: sanitizeAccountForView(rec, store.activeAccountEmail),
          error: activeBackoff.message
        };
      }
      if (activeBackoff && nowMs >= activeBackoff.untilMs) {
        accountRefreshBackoff.delete(clean);
      }

      if (inFlightAccountRefresh.has(clean) && opts.explicitVerify !== true && !opts.mockQuotaSnapshot) {
        return inFlightAccountRefresh.get(clean);
      }

      const isCurrentActive = Boolean(store.activeAccountEmail && normalizeEmail(store.activeAccountEmail) === clean);
      const directAllowed = isDirectGoogleInternalApiEnabled(opts);
      const hostFetcher = typeof opts.fetchActiveHostSnapshot === 'function'
        ? opts.fetchActiveHostSnapshot
        : (typeof options.fetchActiveHostSnapshot === 'function' ? options.fetchActiveHostSnapshot : null);
      if (isCurrentActive && hostFetcher && !opts.mockQuotaSnapshot && !opts.forceCloudCode) {
        const startSwitchEpoch = switchCommitEpoch;
        setAccountRefreshStatus(scopeKey, { state: 'refreshing', updatedAtMs: nowMs, error: null, reason: null });
        const hostRun = (async () => {
          try {
            const prevSig = computeQuotaSnapshotSignature(rec.quotaSnapshot);
            const hostRes = await hostFetcher({ email: clean, accountScopeKey: scopeKey, force: Boolean(opts.force), manual: opts.manual !== false, nowMs });
            const postHostStore = loadStore();
            const postHostRec = postHostStore.accounts[clean];
            if (!postHostRec || isAccountDeleted(postHostStore, clean)) {
              return { ok: false, status: 'error', error: '账号已被移除' };
            }
            const postActiveEmail = normalizeEmail(postHostStore.activeAccountEmail || '');
            const respEmail = normalizeEmail(hostRes?.email || hostRes?.userStatus?.email || '');
            const epochChanged = switchCommitEpoch !== startSwitchEpoch;
            const activeMismatch = !postActiveEmail || postActiveEmail !== clean;
            const respEmailMismatch = Boolean(respEmail && respEmail !== clean);
            if (epochChanged || activeMismatch) {
              return {
                ok: false,
                skipped: true,
                stale: true,
                status: 'stale_discarded',
                reason: 'active_account_switched_during_refresh',
                expectedEmail: clean,
                currentActiveEmail: postActiveEmail || null,
                responseEmail: respEmail || null,
                error: '账号已在刷新期间切换，已丢弃过时额度快照'
              };
            }
            const hostScopeKey = typeof hostRes?.accountScopeKey === 'string' ? hostRes.accountScopeKey.trim() : '';
            const isIdentityFlagMismatch = Boolean(
              hostRes?.accountSwitched === true
              || hostRes?.accountIdentityMismatch === true
              || hostRes?.identityVerified === false
              || hostRes?.errorKind === 'account_mismatch'
              || hostRes?.errorKind === 'unverified_account'
            );
            const isTargetIdentityMismatch = Boolean(
              hostRes && hostRes.ok && hostRes.snapshot && (
                !respEmail
                || (hostScopeKey && hostScopeKey !== scopeKey)
              )
            );
            if (respEmailMismatch || isIdentityFlagMismatch || isTargetIdentityMismatch) {
              const reason = hostRes?.errorKind
                || (hostRes?.accountSwitched === true
                  ? 'account_switched'
                  : (hostRes?.identityVerified === false || !respEmail ? 'unverified_account' : 'account_mismatch'));
              const errMsg = hostRes?.error || (reason === 'unverified_account'
                ? '宿主返回的账号身份未核验，已保留上次读数'
                : '宿主当前账号与目标刷新账号不一致，已保留上次读数');
              setAccountRefreshStatus(scopeKey, {
                state: 'error',
                updatedAtMs: nowMs,
                lastSuccessAtMs: postHostRec.lastQuotaUpdatedAtMs || null,
                unchanged: false,
                retryAtMs: null,
                error: errMsg,
                reason
              });
              return {
                ok: false,
                status: respEmailMismatch && hostRes?.ok ? 'stale_discarded' : 'error',
                skipped: respEmailMismatch,
                stale: respEmailMismatch,
                reason,
                accountIdentityMismatch: true,
                accountSwitched: Boolean(hostRes?.accountSwitched),
                lastSuccessAtMs: postHostRec.lastQuotaUpdatedAtMs || null,
                account: sanitizeAccountForView(postHostRec, postHostStore.activeAccountEmail),
                error: errMsg
              };
            }
            if (hostRes && hostRes.ok && hostRes.snapshot) {
              if (isNonLiveQuotaCacheResult(hostRes)) {
                const isBackoff = Boolean(hostRes?.backoffActive);
                const reason = hostRes?.gateReason
                  || hostRes?.errorKind
                  || (typeof hostRes?.dataFreshness === 'string' && hostRes.dataFreshness.trim())
                  || (isBackoff ? 'backoff_cached' : 'non_live_cache');
                const status = isBackoff ? 'backoff' : 'cached';
                const errMsg = hostRes?.error || '宿主仅返回缓存额度快照，已保留上次读数';
                setAccountRefreshStatus(scopeKey, {
                  state: status,
                  updatedAtMs: nowMs,
                  lastSuccessAtMs: postHostRec.lastQuotaUpdatedAtMs || null,
                  unchanged: false,
                  retryAtMs: hostRes?.retryAtMs || hostRes?.nextAllowedAtMs || null,
                  error: errMsg,
                  reason
                });
                return {
                  ok: false,
                  status,
                  reason,
                  fromCacheOnly: Boolean(hostRes?.fromCacheOnly || hostRes?.cacheHit),
                  backoffActive: isBackoff,
                  retryAfterMs: hostRes?.retryAfterMs ?? null,
                  retryAtMs: hostRes?.retryAtMs ?? hostRes?.nextAllowedAtMs ?? null,
                  dataFreshness: hostRes?.dataFreshness || null,
                  lastSuccessAtMs: postHostRec.lastQuotaUpdatedAtMs || null,
                  account: sanitizeAccountForView(postHostRec, postHostStore.activeAccountEmail),
                  error: errMsg
                };
              }
              const nextSig = computeQuotaSnapshotSignature(hostRes.snapshot);
              const unchanged = Boolean(prevSig && nextSig && prevSig === nextSig);
              const synced = syncActiveHostQuotaSnapshot(hostRes, clean, {
                nowMs,
                expectedSwitchCommitEpoch: startSwitchEpoch,
                expectedActiveEmail: clean
              });
              if (!synced) {
                const latestActiveEmail = normalizeEmail(loadStore().activeAccountEmail || '');
                if (isSwitchLockActive()) {
                  const error = '账号切换进行中，已跳过本次宿主额度写入并保留上次读数';
                  const lastSuccessAtMs = postHostRec.lastQuotaUpdatedAtMs || null;
                  setAccountRefreshStatus(scopeKey, {
                    state: 'blocked', reason: 'switch_lock_active', error, updatedAtMs: nowMs,
                    lastSuccessAtMs, unchanged: false, retryAtMs: null
                  });
                  return {
                    ok: false, skipped: true, stale: true, switchLocked: true, status: 'blocked',
                    reason: 'switch_lock_active', error, lastSuccessAtMs
                  };
                }
                return {
                  ok: false,
                  skipped: true,
                  stale: true,
                  status: 'stale_discarded',
                  reason: 'active_account_switched_during_refresh',
                  expectedEmail: clean,
                  currentActiveEmail: latestActiveEmail || null,
                  responseEmail: respEmail || null,
                  error: '账号已在刷新期间切换，已丢弃过时额度快照'
                };
              }
              const updatedAt = hostRes.fetchedAtMs || nowMs;
              setAccountRefreshStatus(scopeKey, {
                state: unchanged ? 'unchanged' : 'updated',
                updatedAtMs: updatedAt,
                lastSuccessAtMs: updatedAt,
                unchanged,
                retryAtMs: null,
                error: null,
                reason: unchanged ? 'snapshot_unchanged' : 'host_snapshot_updated'
              });
              return {
                ok: true,
                status: unchanged ? 'unchanged' : 'updated',
                unchanged,
                source: 'host_local_snapshot',
                targetHost: null,
                fetchedAtMs: updatedAt,
                lastSuccessAtMs: updatedAt,
                account: synced
              };
            }
            if (hostRes?.backoffActive || hostRes?.fromCacheOnly || hostRes?.staleDiscarded || hostRes?.forceRefreshFallback || !rec.credential?.refreshToken || !directAllowed) {
              const isBackoff = Boolean(hostRes?.backoffActive);
              const isCached = !isBackoff && Boolean(hostRes?.fromCacheOnly || hostRes?.cacheHit);
              const status = isBackoff ? 'backoff' : (isCached ? 'cached' : 'error');
              const reason = hostRes?.gateReason || hostRes?.errorKind || (isCached ? (hostRes?.dataFreshness || 'non_live_cache') : 'host_snapshot_failed');
              const errMsg = hostRes?.error || (isCached
                ? '宿主仅返回缓存额度快照，已保留上次读数'
                : '未能从宿主读取最新额度快照，已保留上次读数');
              setAccountRefreshStatus(scopeKey, {
                state: status,
                updatedAtMs: nowMs,
                lastSuccessAtMs: postHostRec.lastQuotaUpdatedAtMs || null,
                unchanged: false,
                retryAtMs: hostRes?.retryAtMs || hostRes?.nextAllowedAtMs || null,
                error: errMsg,
                reason
              });
              return {
                ok: false,
                status,
                reason,
                fromCacheOnly: Boolean(hostRes?.fromCacheOnly || hostRes?.cacheHit),
                backoffActive: isBackoff,
                retryAfterMs: hostRes?.retryAfterMs ?? null,
                retryAtMs: hostRes?.retryAtMs ?? hostRes?.nextAllowedAtMs ?? null,
                lastSuccessAtMs: postHostRec.lastQuotaUpdatedAtMs || null,
                account: sanitizeAccountForView(postHostRec, postHostStore.activeAccountEmail),
                error: errMsg
              };
            }
            return null;
          } finally {
            inFlightAccountRefresh.delete(clean);
          }
        })();
        inFlightAccountRefresh.set(clean, hostRun);
        const hostOutcome = await hostRun;
        if (hostOutcome) return hostOutcome;
      }

      if (!opts.mockQuotaSnapshot && !directAllowed) {
        return {
          ok: false,
          status: 'blocked',
          blockedByPolicy: true,
          reason: 'direct_query_disabled',
          lastSuccessAtMs: rec.lastQuotaUpdatedAtMs || null,
          account: sanitizeAccountForView(rec, store.activeAccountEmail),
          error: DIRECT_QUERY_DISABLED_ERROR
        };
      }

      const startEpoch = Number(rec.actionEpoch || 0);
      setAccountRefreshStatus(scopeKey, {
        state: 'refreshing',
        updatedAtMs: nowMs,
        lastSuccessAtMs: rec.lastQuotaUpdatedAtMs || null,
        unchanged: false,
        retryAtMs: null,
        error: null,
        reason: null
      });

      const execRefresh = async () => {
      try {
        let quotaData = null;
        if (opts.mockQuotaSnapshot) {
          quotaData = {
            projectId: rec.projectId,
            tierId: rec.tierId,
            snapshot: opts.mockQuotaSnapshot,
            fetchedAtMs: nowMs
          };
        } else {
          const proxyConfigOptions = resolveManagerProxyConfig(opts);
          const tokenOpts = {
            ...opts,
            directBackupAccountQuotaQueryEnabled: directAllowed,
            proxyConfigOptions
          };
          let freshCred = await ensureFreshTokenForAccount(clean, tokenOpts);
          const cloudCodeOpts = {
            email: clean,
            projectId: rec.projectId,
            fetch: customFetch,
            proxyConfigOptions,
            ...(proxyConfigOptions.proxyUrl ? { proxyUrl: proxyConfigOptions.proxyUrl } : {}),
            nowMs
          };
          try {
            quotaData = await fetchAccountQuotaViaCloudCode(freshCred.accessToken, cloudCodeOpts);
          } catch (cloudErr) {

            const canRetryWithFreshToken = Boolean(
              !freshCred._freshlyRefreshed
              && rec.credential?.refreshToken
              && !cloudErr?.isSuspended
              && !cloudErr?.isValidationRequired
              && (cloudErr?.isAuthInvalid || Number(cloudErr?.httpStatus) === 401)
            );
            if (!canRetryWithFreshToken) throw cloudErr;
            freshCred = await ensureFreshTokenForAccount(clean, { ...tokenOpts, forceRefresh: true });
            quotaData = await fetchAccountQuotaViaCloudCode(freshCred.accessToken, cloudCodeOpts);
          }
        }

        const freshStore = loadStore();
        const targetRec = freshStore.accounts[clean];
        if (!targetRec || isAccountDeleted(freshStore, clean)) return { ok: false, status: 'error', error: '账号已被移除' };
        if (opts.explicitVerify !== true && (targetRec.suspended || Number(targetRec.actionEpoch || 0) !== startEpoch)) {
          return {
            ok: false,
            status: 'stale_discarded',
            staleDiscarded: true,
            suspended: Boolean(targetRec.suspended),
            supportUrl: GOOGLE_ANTIGRAVITY_SUPPORT_URL,
            error: '账号状态已变更，已忽略迟到响应'
          };
        }

        const prevSnap = targetRec.quotaSnapshot || null;
        const prevAtMs = targetRec.lastQuotaUpdatedAtMs || null;
        const prevSig = computeQuotaSnapshotSignature(prevSnap);
        const nextSig = computeQuotaSnapshotSignature(quotaData.snapshot);
        const unchanged = Boolean(prevSig && nextSig && prevSig === nextSig);

        recordQuotaComparisonSample(
          freshStore,
          clean,
          prevSnap,
          prevAtMs,
          quotaData.snapshot,
          quotaData.fetchedAtMs || nowMs,
          {
            accountSwitched: Boolean(opts.accountSwitched),
            hadStaleOrOfflineGap: Boolean(opts.hadStaleOrOfflineGap),
            queryLocalUsageInWindow: opts.queryLocalUsageInWindow
          }
        );

        const resolvedQuotaSource = opts.mockQuotaSnapshot ? 'mock_snapshot' : 'cloudcode_direct';
        const resolvedTargetHost = quotaData.targetHost || null;
        targetRec.projectId = quotaData.projectId ?? targetRec.projectId;
        targetRec.tierId = quotaData.tierId ?? targetRec.tierId;
        targetRec.tierName = quotaData.tierName || quotaData.snapshot?.planStatus?.tierName || targetRec.tierName || null;
        targetRec.quotaSnapshot = quotaData.snapshot;
        targetRec.quotaSource = resolvedQuotaSource;
        targetRec.quotaTargetHost = resolvedTargetHost;
        targetRec.lastQuotaUpdatedAtMs = quotaData.fetchedAtMs || nowMs;
        targetRec.lastQuotaError = null;
        targetRec.lastQuotaErrorMeta = null;
        targetRec.validationRequired = false;
        targetRec.authInvalid = false;
        targetRec.authError = null;
        if (opts.explicitVerify === true && targetRec.suspended) {
          targetRec.suspended = false;
          targetRec.suspendedReason = null;
          targetRec.suspendedAtMs = null;
        }
        accountRefreshBackoff.delete(clean);
        saveStore(freshStore);
        ingestAccountQuotaSnapshotToLedgerSafe(
          quotaData.snapshot,
          targetRec.accountScopeKey || scopeKey,
          targetRec.lastQuotaUpdatedAtMs,
          opts.manual === true ? 'manual' : 'poll',
          opts
        );
        setAccountRefreshStatus(scopeKey, {
          state: unchanged ? 'unchanged' : 'updated',
          updatedAtMs: targetRec.lastQuotaUpdatedAtMs,
          lastSuccessAtMs: targetRec.lastQuotaUpdatedAtMs,
          unchanged,
          retryAtMs: null,
          error: null,
          reason: unchanged ? 'snapshot_unchanged' : 'snapshot_updated'
        });
        return {
          ok: true,
          status: unchanged ? 'unchanged' : 'updated',
          unchanged,
          source: resolvedQuotaSource,
          targetHost: resolvedTargetHost,
          fetchedAtMs: targetRec.lastQuotaUpdatedAtMs,
          lastSuccessAtMs: targetRec.lastQuotaUpdatedAtMs,
          account: sanitizeAccountForView(targetRec, freshStore.activeAccountEmail)
        };
      } catch (e) {
        const susSig = detectAccountSuspendedSignal(e?.message || e);
        if (susSig) {
          markAccountSuspended(clean, susSig.reason, { nowMs });
        }
        const httpStatusNum = Number(e?.httpStatus ?? e?.status ?? NaN);
        const is429 = httpStatusNum === 429 || /\b429\b|resource_exhausted|too many requests|rate[_\s-]?limit/i.test(String(e?.message || ''));
        let backoffUntil = null;
        if (is429) {
          const prevB = accountRefreshBackoff.get(clean);
          const attempts = prevB && nowMs < (prevB.untilMs + 120000) ? (prevB.attempts + 1) : 1;
          const expMs = Math.min(300000, 30000 * Math.pow(2, Math.min(4, attempts - 1)));
          const explicitMs = Number(e?.retryAfterMs ?? e?.retryAfterSec * 1000);
          const waitMs = Number.isFinite(explicitMs) && explicitMs > 0 ? Math.max(expMs, Math.min(600000, explicitMs)) : expMs;
          backoffUntil = nowMs + waitMs;
          accountRefreshBackoff.set(clean, {
            untilMs: backoffUntil,
            attempts,
            httpStatus: 429,
            message: '请求频率受限，已保留上次读数并进入退避等待'
          });
        }
        const freshStore = loadStore();
        const diagEntry = recordDiag(freshStore, {
          at: new Date().toISOString(),
          flow: 'refresh_quota',
          stage: e.stage || 'quota_fetch',
          targetHost: e.targetHost || 'cloudcode-pa.googleapis.com',
          httpStatus: Number.isFinite(httpStatusNum) ? httpStatusNum : null,
          proxySource: e.proxySource || null,
          proxyEndpoint: e.proxyEndpoint || null,
          errorCode: e.errorCode || e.code || null,
          error: e.message || String(e),
          emailMasked: maskEmail(clean)
        });
        const existingRec = freshStore.accounts[clean] || null;
        if (existingRec) {
          existingRec.lastQuotaError = e.message;
          existingRec.lastQuotaErrorMeta = diagEntry;
          if (e.isValidationRequired) existingRec.validationRequired = true;
          if (e.isAuthInvalid) {
            existingRec.authInvalid = true;
            existingRec.authError = e.message;
          }
          saveStore(freshStore);
        } else {
          saveStore(freshStore);
        }
        setAccountRefreshStatus(scopeKey, {
          state: susSig ? 'suspended' : (is429 ? 'backoff' : 'error'),
          updatedAtMs: nowMs,
          lastSuccessAtMs: existingRec?.lastQuotaUpdatedAtMs || null,
          unchanged: false,
          retryAtMs: backoffUntil,
          error: e.message,
          reason: susSig ? 'account_suspended' : (is429 ? 'rate_limited_429' : (e.isAuthInvalid ? 'auth_invalid' : 'refresh_failed'))
        });
        return {
          ok: false,
          status: susSig ? 'suspended' : (is429 ? 'backoff' : 'error'),
          backoffActive: Boolean(is429),
          retryAfterMs: backoffUntil ? Math.max(0, backoffUntil - nowMs) : null,
          retryAtMs: backoffUntil,
          lastSuccessAtMs: existingRec?.lastQuotaUpdatedAtMs || null,
          account: existingRec ? sanitizeAccountForView(existingRec, freshStore.activeAccountEmail) : null,
          error: e.message,
          stage: diagEntry.stage,
          targetHost: diagEntry.targetHost,
          httpStatus: diagEntry.httpStatus,
          diagnostics: diagEntry,
          authInvalid: Boolean(e.isAuthInvalid),
          suspended: Boolean(susSig),
          supportUrl: GOOGLE_ANTIGRAVITY_SUPPORT_URL,
          isClientMismatch: Boolean(e.isClientMismatch)
        };
      }
      };

      if (opts.mockQuotaSnapshot) {
        return execRefresh();
      }
      const p = execRefresh().finally(() => {
        if (inFlightAccountRefresh.get(clean) === p) {
          inFlightAccountRefresh.delete(clean);
        }
      });
      inFlightAccountRefresh.set(clean, p);
      return p;
    }

    function syncActiveHostQuotaSnapshot(hostQuotaResult, hostEmail, opts = {}) {
      if (isSwitchLockActive()) return null;
      if (isNonLiveQuotaCacheResult(hostQuotaResult)) return null;
      if (opts.expectedSwitchCommitEpoch !== undefined && Number(opts.expectedSwitchCommitEpoch) !== switchCommitEpoch) {
        return null;
      }
      const clean = normalizeEmail(hostEmail);
      if (!clean || !hostQuotaResult?.snapshot) return null;
      const hostResEmail = normalizeEmail(hostQuotaResult.email || hostQuotaResult.userStatus?.email || '');
      if (hostResEmail && hostResEmail !== clean) return null;
      const nowMs = resolveAcctNowMs(opts.nowMs, hostQuotaResult.fetchedAtMs);
      const store = loadStore();
      const expectedActive = normalizeEmail(opts.expectedActiveEmail || '');
      if (expectedActive && store.activeAccountEmail && normalizeEmail(store.activeAccountEmail) !== expectedActive) {
        return null;
      }
      const prevActive = store.activeAccountEmail;
      const accountSwitched = Boolean(prevActive && prevActive !== clean);
      let rec = store.accounts[clean];
      if (!rec) {
        if (isAccountDeleted(store, clean)) return null;
        rec = upsertAccountRecord(store, {
          email: clean,
          name: hostQuotaResult.name || undefined,
          profilePictureUrl: hostQuotaResult.profilePictureUrl || null,
          source: 'client_auto_detected',
          credential: {}
        });
      }
      tryHydrateActiveAccountCredentialFromClient(store, clean, null, 'sync_active_quota');
      const prevSnap = rec.quotaSnapshot || null;
      const prevAtMs = rec.lastQuotaUpdatedAtMs || null;
      const cleanedHostSnapshot = stripExternalModelsFromAccountSnapshot(hostQuotaResult.snapshot);
      recordQuotaComparisonSample(store, clean, prevSnap, prevAtMs, cleanedHostSnapshot, nowMs, {
        accountSwitched,
        hadStaleOrOfflineGap: Boolean(hostQuotaResult.error),
        queryLocalUsageInWindow: opts.queryLocalUsageInWindow
      });
      rec.quotaSnapshot = cleanedHostSnapshot;
      rec.quotaSource = 'host_local_snapshot';
      rec.quotaTargetHost = null;
      rec.lastQuotaUpdatedAtMs = nowMs;
      rec.lastQuotaError = hostQuotaResult.error || null;
      if (!hostQuotaResult.error) rec.lastQuotaErrorMeta = null;
      if (hostQuotaResult.name && typeof hostQuotaResult.name === 'string') rec.name = hostQuotaResult.name;
      if (hostQuotaResult.profilePictureUrl && typeof hostQuotaResult.profilePictureUrl === 'string') {
        rec.profilePictureUrl = hostQuotaResult.profilePictureUrl;
      }
      const hostTierParts = [hostQuotaResult.userTier?.id, hostQuotaResult.userTier?.name, hostQuotaResult.userTier?.description].filter(v => typeof v === 'string' && v.trim());
      const hostJoinedDesc = hostTierParts.join(' ');
      const hostHasMult = /(?:(?:^|[^0-9])(20|5)\s*(?:[x×](?:[^a-z0-9]|$)|倍)|ultra[_\-\s]*(20|5)(?:[x×]|[^0-9]|$))/i.test(hostJoinedDesc);
      const resolvedTierId = hostQuotaResult.userTier?.id
        || hostQuotaResult.planTierSummary?.tierId
        || hostQuotaResult.planStatus?.tierId
        || hostQuotaResult.planStatus?.planInfo?.teamsTier
        || hostQuotaResult.snapshot?.planStatus?.tierId
        || null;
      const resolvedTierName = (hostHasMult ? hostJoinedDesc : null)
        || hostQuotaResult.userTier?.name
        || hostQuotaResult.planTierSummary?.tierName
        || hostQuotaResult.planStatus?.tierName
        || hostQuotaResult.planStatus?.planInfo?.planName
        || hostQuotaResult.snapshot?.planStatus?.tierName
        || hostQuotaResult.snapshot?.planStatus?.planName
        || resolvedTierId
        || null;
      if (resolvedTierId) rec.tierId = resolvedTierId;
      if (resolvedTierName) rec.tierName = resolvedTierName;
      const susSig = detectAccountSuspendedSignal(hostQuotaResult);
      if (susSig) {
        rec.suspended = true;
        rec.suspendedReason = susSig.reason;
        rec.suspendedAtMs = rec.suspendedAtMs || nowMs;
        rec.actionEpoch = Number(rec.actionEpoch || 0) + 1;
      }
      rec.lastUsedAtMs = nowMs;
      const settledPending = settlePendingRestartResult(store, clean, nowMs, { evidence: 'host_quota_sync' });
      if (!settledPending) {
        if (accountSwitched) {
          closeActiveAccountSessions(store, nowMs);
        }
        recordVerifiedAccountSession(store, {
          email: clean,
          nowMs,
          source: 'desktop',
          evidence: 'host_quota_sync',
          forceNew: accountSwitched
        });
        store.activeAccountEmail = clean;
        if (accountSwitched) {
          bumpSwitchCommitEpoch();
        }
      }
      saveStore(store);
      if (!hostQuotaResult.error) {
        ingestAccountQuotaSnapshotToLedgerSafe(
          cleanedHostSnapshot,
          rec.accountScopeKey || buildAccountScopeKey(clean),
          nowMs,
          opts.manual === true ? 'manual' : 'poll',
          opts
        );
      }
      return sanitizeAccountForView(rec, store.activeAccountEmail);
    }

    function stopKeepalive(reason = 'manual_stop') {
      const store = loadStore();
      const wasRunning = Boolean(store.keepaliveState?.running);
      store.keepalive.enabled = false;
      store.keepaliveState = {
        ...store.keepaliveState,
        running: false,
        stopReason: reason,
        stoppedAtMs: Date.now()
      };
      saveStore(store);
      try { if (fs.existsSync(keepaliveLockPath)) fs.unlinkSync(keepaliveLockPath); } catch { }
      return { ok: true, wasRunning, reason, keepaliveState: store.keepaliveState };
    }

    function updateKeepaliveConfig(patch = {}) {
      const store = loadStore();
      const next = {
        ...store.keepalive,
        enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : store.keepalive.enabled,
        experimentApproved: patch.experimentApproved !== undefined ? Boolean(patch.experimentApproved) : store.keepalive.experimentApproved,
        targetAccountEmail: patch.targetAccountEmail !== undefined ? (normalizeEmail(patch.targetAccountEmail) || null) : store.keepalive.targetAccountEmail,
        targetSessionId: patch.targetSessionId !== undefined ? (patch.targetSessionId ? String(patch.targetSessionId).trim() : null) : store.keepalive.targetSessionId,
        targetModelId: patch.targetModelId !== undefined ? (patch.targetModelId ? String(patch.targetModelId).trim() : null) : store.keepalive.targetModelId,
        intervalSec: patch.intervalSec !== undefined ? Math.max(60, Math.min(1800, Number(patch.intervalSec) || 240)) : store.keepalive.intervalSec,
        maxDurationMin: patch.maxDurationMin !== undefined ? Math.max(1, Math.min(240, Number(patch.maxDurationMin) || 30)) : store.keepalive.maxDurationMin,
        maxRequests: patch.maxRequests !== undefined ? Math.max(1, Math.min(20, Number(patch.maxRequests) || 6)) : store.keepalive.maxRequests
      };
      store.keepalive = next;
      if (!next.enabled) {
        store.keepaliveState = { ...store.keepaliveState, running: false, stopReason: 'disabled_by_user' };
      }
      saveStore(store);
      return { ok: true, keepalive: next, keepaliveState: store.keepaliveState };
    }

  async function evaluateKeepaliveTick(ctx = {}) {
    const nowMs = resolveAcctNowMs(ctx.nowMs);
    const store = loadStore();
    const cfg = store.keepalive || DEFAULT_KEEPALIVE_CONFIG;
    const st = store.keepaliveState || {};

    if (!cfg.enabled) {
      return { ok: false, action: 'noop', reason: 'disabled' };
    }
    if (ctx.productionGuard === true) {
      store.keepaliveState = { ...st, running: false, blockedReason: 'consumer_keepalive_disabled' };
      saveStore(store);
      return {
        ok: false,
        action: 'blocked',
        reason: 'consumer_keepalive_disabled',
        message: '消费版生产环境已停用缓存保活外发请求，仅保留历史状态展示与离线测试回归'
      };
    }
    if (!cfg.experimentApproved) {
      store.keepaliveState = { ...st, running: false, blockedReason: 'pending_maintainer_experiment_approval' };
      saveStore(store);
      return {
        ok: false,
        action: 'blocked',
        reason: 'pending_maintainer_experiment_approval',
        message: '实机保活对照实验尚未获得维护者确认，已拦截真实模型请求。'
      };
    }
    if (!cfg.targetAccountEmail || !cfg.targetSessionId || !cfg.targetModelId) {
      return { ok: false, action: 'blocked', reason: 'missing_scope_binding', message: '必须明确绑定单一目标账号、隔离会话 ID 与单一模型 ID。' };
    }
    if (ctx.activeUserSessionId && ctx.activeUserSessionId === cfg.targetSessionId && ctx.isGenerating) {
      return { ok: false, action: 'deferred', reason: 'active_user_session_busy' };
    }
    if (ctx.isGenerating) {
      return { ok: false, action: 'deferred', reason: 'generation_in_progress' };
    }
    const activeEmail = normalizeEmail(ctx.confirmedActiveEmail || store.activeAccountEmail || '');
    if (!activeEmail || activeEmail !== cfg.targetAccountEmail) {
      stopKeepalive('account_mismatch_or_unconfirmed');
      return { ok: false, action: 'stopped', reason: 'account_mismatch_or_unconfirmed' };
    }
    if (st.backoffUntilMs && nowMs < st.backoffUntilMs) {
      return { ok: false, action: 'backoff', reason: 'rate_limit_or_error_backoff', retryAtMs: st.backoffUntilMs };
    }
    if ((st.requestsSent || 0) >= cfg.maxRequests) {
      stopKeepalive('max_requests_reached');
      return { ok: false, action: 'stopped', reason: 'max_requests_reached' };
    }
    if (st.startedAtMs && (nowMs - st.startedAtMs) >= cfg.maxDurationMin * 60 * 1000) {
      stopKeepalive('max_duration_reached');
      return { ok: false, action: 'stopped', reason: 'max_duration_reached' };
    }
    if (store.autoSwitch?.enabled && store.accounts[activeEmail]?.quotaSnapshot) {
      const pool = (store.accounts[activeEmail].quotaSnapshot.pools || []).find(p => p.poolKey === store.autoSwitch.poolKey);
      if (pool && pool.remainingFraction != null && (pool.remainingFraction * 100) <= (store.autoSwitch.thresholdPct + 2)) {
        stopKeepalive('auto_switch_threshold_guard');
        return { ok: false, action: 'stopped', reason: 'auto_switch_threshold_guard' };
      }
    }

    const lock = acquireSimpleLock(keepaliveLockPath, Math.max(30000, cfg.intervalSec * 500));
    if (!lock.ok) {
      return { ok: false, action: 'skipped', reason: 'multi_window_lock_held' };
    }
    try {
      if (typeof ctx.sendIsolatedPing !== 'function') {
        return { ok: false, action: 'blocked', reason: 'no_transport_handler' };
      }
      const res = await ctx.sendIsolatedPing({
        accountEmail: activeEmail,
        accountScopeKey: buildAccountScopeKey(activeEmail),
        sessionId: cfg.targetSessionId,
        modelId: cfg.targetModelId,
        allowTools: false,
        isKeepalive: true
      });
      const nextStore = loadStore();
      if (!res || res.ok === false) {
        const is429 = Number(res?.status) === 429 || /rate_limit|429/i.test(String(res?.error || ''));
        if (is429) {
          nextStore.keepaliveState = {
            ...nextStore.keepaliveState,
            running: true,
            backoffUntilMs: nowMs + 5 * 60 * 1000,
            lastError: res?.error || 'HTTP 429 限流退避'
          };
          saveStore(nextStore);
          return { ok: false, action: 'backoff', reason: 'rate_limited_429' };
        }
        stopKeepalive('ping_failed');
        return { ok: false, action: 'stopped', reason: 'ping_failed', error: res?.error || '保活请求失败' };
      }
      nextStore.keepaliveState = {
        ...nextStore.keepaliveState,
        running: true,
        startedAtMs: nextStore.keepaliveState.startedAtMs || nowMs,
        requestsSent: (nextStore.keepaliveState.requestsSent || 0) + 1,
        lastPingAtMs: nowMs,
        lastError: null,
        blockedReason: null
      };
      saveStore(nextStore);
      return { ok: true, action: 'ping_sent', requestsSent: nextStore.keepaliveState.requestsSent, isKeepalive: true };
    } finally {
      lock.release();
    }
  }

  function parseJsonStringSafe(raw, fallback = null) {
    if (!raw || typeof raw !== 'string') return fallback;
    try { return JSON.parse(raw); } catch { return fallback; }
  }

  function resolveSameSourceEmail(primaryEmail, secondaryEmail) {
    const a = normalizeEmail(primaryEmail || '');
    const b = normalizeEmail(secondaryEmail || '');
    if (a && b && a !== b) {
      return { email: '', conflicting: true };
    }
    return { email: a || b, conflicting: false };
  }

  function parseSnapshotCredentialSources(snap, expectedEmail = '') {
    const normExp = normalizeEmail(expectedEmail || '');
    const classicOsCred = snap?.winCred || snap?.macCred || snap?.linuxCred || null;
    const unifiedOsCred = snap?.winCredUnified || snap?.macCredUnified || snap?.linuxCredUnified || null;
    const buildOsSourceObj = (credObj, slot) => {
      const ident = resolveSameSourceEmail(decodeJwtEmail(credObj?.id_token), credObj?.id_token_email);
      const access = credObj?.token?.access_token || '';
      const refresh = credObj?.token?.refresh_token || '';
      const writerId = normalizeUnifiedWriterId(credObj?.writer_id || credObj?.writerId);
      const authMethod = normalizeAuthMethod(credObj?.auth_method || credObj?.authMethod, '');
      return {
        source: slot === 'unified' ? 'os_keyring_unified' : 'os_keyring',
        oauthSlot: slot,
        hasToken: Boolean(access || refresh),
        email: ident.email,
        conflicting: ident.conflicting,
        accessToken: access,
        refreshToken: refresh,
        idToken: credObj?.id_token || '',
        expiresAt: credObj?.token?.expiry || null,
        writerId,
        authMethod
      };
    };
    const classicOsSource = buildOsSourceObj(classicOsCred, 'classic');
    const unifiedOsSource = buildOsSourceObj(unifiedOsCred, 'unified');
    let osSource = classicOsSource;
    if (snap?.activeOsCred && typeof snap.activeOsCred === 'object') {
      const activeSlot = (snap.activeOsCred._oauthSlot === 'unified' || snap.activeOsCred.unified === true) ? 'unified' : 'classic';
      const activeBuilt = buildOsSourceObj(snap.activeOsCred, activeSlot);
      if (activeBuilt.hasToken) osSource = activeBuilt;
    } else if (normExp) {
      if (unifiedOsSource.hasToken && !unifiedOsSource.conflicting && unifiedOsSource.email === normExp) {
        osSource = unifiedOsSource;
      } else if (classicOsSource.hasToken && !classicOsSource.conflicting && classicOsSource.email === normExp) {
        osSource = classicOsSource;
      } else if (snap?.unifiedSessionActive && unifiedOsSource.hasToken) {
        osSource = unifiedOsSource;
      } else if (!classicOsSource.hasToken && unifiedOsSource.hasToken) {
        osSource = unifiedOsSource;
      }
    } else if (snap?.unifiedSessionActive && unifiedOsSource.hasToken) {
      osSource = unifiedOsSource;
    } else if (!classicOsSource.hasToken && unifiedOsSource.hasToken) {
      osSource = unifiedOsSource;
    }

    const dbRows = snap?.desktopDbRows && typeof snap.desktopDbRows === 'object' ? snap.desktopDbRows : {};
    const dbTok = parseUnifiedOAuthTokenTopicBase64(dbRows['antigravityUnifiedStateSync.oauthToken']);
    const dbUser = parseUnifiedUserStatusTopicBase64(dbRows['antigravityUnifiedStateSync.userStatus']);
    const cliCreds = parseJsonStringSafe(snap?.oauthCredsRaw, null);
    const ga = parseJsonStringSafe(snap?.googleAccountsRaw, null);

    const dbIdentity = resolveSameSourceEmail(decodeJwtEmail(dbTok?.idToken), dbUser?.email);
    const dbAccess = dbTok?.accessToken || '';
    const dbRefresh = dbTok?.refreshToken || '';
    const dbSource = {
      source: 'desktop_db',
      oauthSlot: 'classic',
      hasToken: Boolean(dbAccess || dbRefresh),
      email: dbIdentity.email,
      conflicting: dbIdentity.conflicting,
      accessToken: dbAccess,
      refreshToken: dbRefresh,
      idToken: dbTok?.idToken || '',
      expiresAt: dbTok?.expirySeconds ? new Date(dbTok.expirySeconds * 1000).toISOString() : null
    };

    const cliIdentity = resolveSameSourceEmail(decodeJwtEmail(cliCreds?.id_token), ga?.active);
    const cliAccess = cliCreds?.access_token || '';
    const cliRefresh = cliCreds?.refresh_token || '';
    const cliSource = {
      source: 'cli_creds',
      oauthSlot: 'classic',
      hasToken: Boolean(cliAccess || cliRefresh),
      email: cliIdentity.email,
      conflicting: cliIdentity.conflicting,
      accessToken: cliAccess,
      refreshToken: cliRefresh,
      idToken: cliCreds?.id_token || '',
      expiresAt: cliCreds?.expiry_date ? new Date(cliCreds.expiry_date).toISOString() : null
    };

    return { osSource, classicOsSource, unifiedOsSource, dbSource, cliSource, dbUser };
  }

  function extractCredentialFromSnapshot(snap, expectedEmail = '') {
    if (!snap || typeof snap !== 'object') return null;
    const normExpected = normalizeEmail(expectedEmail || '');
    const { osSource, dbSource, cliSource } = parseSnapshotCredentialSources(snap, normExpected);

    const desktopIdentityConflict = Boolean(
      osSource.conflicting ||
      dbSource.conflicting ||
      (osSource.email && dbSource.email && osSource.email !== dbSource.email)
    );

    const candidates = [
      ...(desktopIdentityConflict ? [] : [osSource, dbSource]),
      ...(cliSource.conflicting ? [] : [cliSource])
    ];

    for (const cand of candidates) {
      if (!cand.refreshToken || !cand.email) continue;
      if (normExpected && cand.email !== normExpected) continue;
      return {
        source: cand.source,
        oauthSlot: cand.oauthSlot || 'classic',
        email: cand.email,
        accessToken: cand.accessToken,
        refreshToken: cand.refreshToken,
        idToken: cand.idToken,
        expiresAt: cand.expiresAt,
        writerId: cand.writerId || '',
        authMethod: cand.authMethod || ''
      };
    }
    return null;
  }

  function tryHydrateActiveAccountCredentialFromClient(store, email, existingSnap = null, stage = 'auto_detect') {
    const clean = normalizeEmail(email || '');
    if (!store || !clean) return { hydrated: false, reason: 'invalid_email' };
    const rec = store.accounts?.[clean];
    if (!rec) return { hydrated: false, reason: 'account_not_found' };
    if (rec.credential?.refreshToken) return { hydrated: false, alreadyHasToken: true };
    try {
      const snap = existingSnap || (typeof credStore?.captureSnapshot === 'function' ? credStore.captureSnapshot() : null);
      if (!snap) return { hydrated: false, reason: 'snapshot_unavailable' };
      const preserved = extractCredentialFromSnapshot(snap, clean);
      if (!preserved?.refreshToken || preserved.email !== clean) {
        return { hydrated: false, reason: 'no_verified_same_source_token' };
      }
      const slot = inferOAuthSlot({ oauthSlot: preserved.oauthSlot });
      const hydratedWriterId = slot === 'unified'
        ? (normalizeUnifiedWriterId(preserved.writerId || rec.credential?.writerId) || generateUnifiedWriterId())
        : '';
      const hydratedAuthMethod = normalizeAuthMethod(preserved.authMethod || rec.credential?.authMethod, '');
      rec.credential = {
        accessToken: preserved.accessToken || rec.credential?.accessToken || '',
        refreshToken: preserved.refreshToken,
        expiresAt: preserved.expiresAt || rec.credential?.expiresAt || null,
        idToken: preserved.idToken || rec.credential?.idToken || '',
        ...(hydratedWriterId ? { writerId: hydratedWriterId } : {}),
        ...(hydratedAuthMethod ? { authMethod: hydratedAuthMethod } : {})
      };
      rec.oauthSlot = slot;
      if (!rec.oauthClientKey) rec.oauthClientKey = slot === 'unified' ? 'antigravity_enterprise' : 'antigravity_default';
      rec.authInvalid = false;
      rec.authError = null;
      recordDiag(store, {
        action: 'account_credential_sync',
        stage: `${stage}_credential_hydrated`,
        errorCode: null,
        ok: true,
        message: `${maskEmail(clean)} 已从本机客户端同源凭据 (${preserved.source}) 自动补存可切换授权`
      });
      return { hydrated: true, source: preserved.source, oauthSlot: slot };
    } catch {
      return { hydrated: false, reason: 'hydrate_error' };
    }
  }

  function recordSwitchDiagnostic(storeRef, {
    stage = 'preflight',
    reason = 'switch_failed',
    error = '',
    trigger = 'manual',
    fromEmail = '',
    targetEmail = '',
    ok = false,
    atMs = Date.now(),
    persistLastError = true
  } = {}) {
    try {
      const st = storeRef || loadStore();
      const fromDisp = fromEmail ? maskEmail(fromEmail) : 'none';
      const toDisp = targetEmail ? maskEmail(targetEmail) : 'unknown';
      const msg = `[${trigger}] ${fromDisp} -> ${toDisp} | ${reason}: ${error || reason}`;
      const entry = recordDiag(st, {
        at: new Date(atMs).toISOString(),
        action: 'account_switch',
        stage: String(stage || 'preflight'),
        errorCode: String(reason || 'switch_failed'),
        ok: Boolean(ok),
        message: msg
      });
      if (!ok && persistLastError && st && st.autoSwitchStatus && !st.autoSwitchStatus.lastResult?.restartPending) {
        st.autoSwitchStatus.lastError = sanitizeDiagnosticErrorText(error || reason).slice(0, 300);
        saveStore(st);
      } else if (st && storeRef) {
        saveStore(st);
      }
      return entry;
    } catch {
      return null;
    }
  }

  async function switchActiveAccount(targetEmail, opts = {}) {
    const triggerMode = String(opts.trigger || 'manual');
    const cleanTarget = normalizeEmail(targetEmail);
    if (!cleanTarget) {
      const errMsg = '目标账号邮箱无效';
      const diag = recordSwitchDiagnostic(null, { stage: 'preflight_validate', reason: 'invalid_target_email', error: errMsg, trigger: triggerMode });
      return { ok: false, reason: 'invalid_target_email', error: errMsg, diagnostic: diag };
    }
    if (inFlightSwitch) {
      const errMsg = '已有切号任务正在执行，请勿并发触发';
      const diag = recordSwitchDiagnostic(null, { stage: 'preflight_concurrency', reason: 'concurrent_in_flight', error: errMsg, trigger: triggerMode, targetEmail: cleanTarget });
      return { ok: false, reason: 'concurrent_in_flight', error: errMsg, busy: true, diagnostic: diag };
    }

    const execSwitch = async () => {
      const callNowMs = resolveAcctNowMs(opts.nowMs);
      const store = loadStore();
      const currentActive = store.activeAccountEmail || '';
      const targetRec = store.accounts[cleanTarget];
      const pending = store.autoSwitchStatus.lastResult;
      if (pending?.restartPending && !pending?.manualRestartRequired && callNowMs - pending.atMs < 120000) {
        const errMsg = '正在等待客户端重启后验证账号切换';
        const diag = recordSwitchDiagnostic(store, { stage: 'preflight_restart_pending', reason: 'restart_pending', error: errMsg, trigger: triggerMode, fromEmail: currentActive, targetEmail: cleanTarget, atMs: callNowMs, persistLastError: false });
        return { ok: false, busy: true, reason: 'restart_pending', error: errMsg, diagnostic: diag };
      }
      if (!targetRec) {
        const errMsg = `未在多账号列表中找到 ${cleanTarget}`;
        const diag = recordSwitchDiagnostic(store, { stage: 'preflight_target', reason: 'account_not_found', error: errMsg, trigger: triggerMode, fromEmail: currentActive, targetEmail: cleanTarget, atMs: callNowMs });
        return { ok: false, reason: 'account_not_found', error: errMsg, diagnostic: diag };
      }
      if (targetRec.suspended) {
        const errMsg = `${maskEmail(cleanTarget)} 已被标记停用，请先前往官方支持页核实账号状态`;
        const diag = recordSwitchDiagnostic(store, { stage: 'preflight_target', reason: 'account_suspended', error: errMsg, trigger: triggerMode, fromEmail: currentActive, targetEmail: cleanTarget, atMs: callNowMs });
        return {
          ok: false,
          suspended: true,
          reason: 'account_suspended',
          supportUrl: GOOGLE_ANTIGRAVITY_SUPPORT_URL,
          error: errMsg,
          diagnostic: diag
        };
      }
      if (!targetRec.credential?.refreshToken) {
        const errMsg = `${maskEmail(cleanTarget)} 缺少可切换凭据，请点击「立即重新授权」登录 Google，或先在客户端退出后重新登录`;
        const diag = recordSwitchDiagnostic(store, { stage: 'preflight_credential', reason: 'missing_target_refresh_token', error: errMsg, trigger: triggerMode, fromEmail: currentActive, targetEmail: cleanTarget, atMs: callNowMs });
        return {
          ok: false,
          email: cleanTarget,
          reason: 'missing_target_refresh_token',
          needsNativeReauth: true,
          needsReauth: true,
          error: errMsg,
          diagnostic: diag
        };
      }
      if (targetRec.authInvalid) {
        const errMsg = `${maskEmail(cleanTarget)} 登录授权已失效，请重新完成 Google 登录授权后再切换`;
        const diag = recordSwitchDiagnostic(store, { stage: 'preflight_credential', reason: 'target_auth_invalid', error: errMsg, trigger: triggerMode, fromEmail: currentActive, targetEmail: cleanTarget, atMs: callNowMs });
        return {
          ok: false,
          email: cleanTarget,
          reason: 'target_auth_invalid',
          authInvalid: true,
          needsReauth: true,
          error: errMsg,
          diagnostic: diag
        };
      }

      if (typeof checkHostBusyFn === 'function' && !opts.forceWhileBusy) {
        try {
          const busyInfo = await checkHostBusyFn();
          if (busyInfo?.isGenerating) {
            const errMsg = '检测到当前会话仍在生成中，为避免静默中断已延后切换（请等待本轮生成完成或手动强制切换）。';
            const diag = recordSwitchDiagnostic(store, { stage: 'preflight_busy', reason: 'generation_in_progress', error: errMsg, trigger: triggerMode, fromEmail: currentActive, targetEmail: cleanTarget, atMs: callNowMs });
            return {
              ok: false,
              deferred: true,
              reason: 'generation_in_progress',
              error: errMsg,
              diagnostic: diag
            };
          }
        } catch { }
      }

    const lock = acquireSimpleLock(switchLockPath, 25000);
    if (!lock.ok) {
      const errMsg = '另一 Antigravity 窗口正在执行切号，本窗口已跳过以防并发冲突';
      const diag = recordSwitchDiagnostic(store, { stage: 'preflight_lock', reason: 'switch_lock_busy', error: errMsg, trigger: triggerMode, fromEmail: currentActive, targetEmail: cleanTarget, atMs: callNowMs, persistLastError: false });
      return { ok: false, reason: 'switch_lock_busy', error: errMsg, busy: true, locked: true, diagnostic: diag };
    }

      let preSnap = null;
      const preStore = loadStore();
      const preActiveEmail = preStore.activeAccountEmail || null;
      const switchStartMs = callNowMs;
      const preOpenSessions = (preStore.accountSessions || [])
        .filter(s => s && s.endAtMs == null && normalizeEmail(s.email) === normalizeEmail(preActiveEmail))
        .map(s => ({ startAtMs: s.startAtMs, source: s.source || 'desktop' }));

      const finalizeFailureStore = ({ errMsg, rolledBack, verifiedEmail, atMs }) => {
        const failStore = loadStore();
        const fallbackActive = (verifiedEmail && verifiedEmail !== cleanTarget && failStore.accounts[verifiedEmail])
          ? verifiedEmail
          : preActiveEmail;
        failStore.activeAccountEmail = fallbackActive || null;
        if (Array.isArray(failStore.accountSessions)) {
          const nextSessions = [];
          for (const s of failStore.accountSessions) {
            if (!s) continue;
            const sEmail = normalizeEmail(s.email);
            const isProvisionalTarget = sEmail === cleanTarget
              && Number(s.startAtMs || 0) >= (switchStartMs - 1000)
              && s.evidence !== 'account_switch_verified';
            if (isProvisionalTarget) continue;
            if (rolledBack && preActiveEmail && sEmail === normalizeEmail(preActiveEmail)
              && preOpenSessions.some(po => po.startAtMs === s.startAtMs && po.source === (s.source || 'desktop'))) {
              s.endAtMs = null;
              s.lastVerifiedAtMs = Math.max(Number(s.lastVerifiedAtMs || 0), atMs);
            }
            nextSessions.push(s);
          }
          failStore.accountSessions = nextSessions;
        }
        const nextAutoSwitchStatus = {
          ...failStore.autoSwitchStatus,
          lastResult: {
            ok: false,
            fromEmail: preActiveEmail,
            toEmail: cleanTarget,
            atMs,
            trigger: opts.trigger || 'manual',
            rolledBack: Boolean(rolledBack),
            error: errMsg
          },
          lastError: errMsg
        };
        if (nextAutoSwitchStatus.state === 'restarting') {
          nextAutoSwitchStatus.state = failStore.autoSwitch?.enabled ? 'watching' : 'disabled';
        }
        failStore.autoSwitchStatus = nextAutoSwitchStatus;
        saveStore(failStore);
        return failStore;
      };

      try {
        stopKeepalive('pre_account_switch');

        let freshCred = null;
        if ((opts.skipTokenRefresh || !isDirectGoogleInternalApiEnabled(opts)) && (targetRec.credential?.accessToken || targetRec.credential?.refreshToken)) {
          freshCred = targetRec.credential;
        } else {
          freshCred = await ensureFreshTokenForAccount(cleanTarget, opts);
        }

        if (typeof opts.preCommitCheck === 'function') {
          const preWriteCheck = await opts.preCommitCheck({
            phase: 'before_credential_write',
            targetEmail: cleanTarget,
            preActiveEmail
          });
          if (preWriteCheck && preWriteCheck.ok === false) {
            return {
              ok: false,
              abortedBeforeWrite: true,
              deferred: Boolean(preWriteCheck.deferred),
              reason: preWriteCheck.reason || 'pre_commit_aborted',
              error: preWriteCheck.error || '提交切换前状态已变化，已取消写入凭据'
            };
          }
        }

        preSnap = credStore.captureSnapshot();

        const normPrevActive = normalizeEmail(preActiveEmail || '');
        let previousAccountUnrecoverable = false;
        if (normPrevActive && normPrevActive !== cleanTarget) {
          try {
            const preserveStore = loadStore();
            const prevRec = preserveStore.accounts[normPrevActive];
            if (prevRec && !prevRec.credential?.refreshToken) {
              const preserved = extractCredentialFromSnapshot(preSnap, normPrevActive);
              if (
                preserved?.refreshToken &&
                preserved.email === normPrevActive &&
                preserved.refreshToken !== freshCred?.refreshToken
              ) {
                const preservedSlot = inferOAuthSlot({ oauthSlot: preserved.oauthSlot });
                const preservedWriterId = preservedSlot === 'unified'
                  ? (normalizeUnifiedWriterId(preserved.writerId || prevRec.credential?.writerId) || generateUnifiedWriterId())
                  : '';
                const preservedAuthMethod = normalizeAuthMethod(preserved.authMethod || prevRec.credential?.authMethod, '');
                prevRec.credential = {
                  accessToken: preserved.accessToken || prevRec.credential?.accessToken || '',
                  refreshToken: preserved.refreshToken,
                  expiresAt: preserved.expiresAt || prevRec.credential?.expiresAt || null,
                  idToken: preserved.idToken || prevRec.credential?.idToken || '',
                  ...(preservedWriterId ? { writerId: preservedWriterId } : {}),
                  ...(preservedAuthMethod ? { authMethod: preservedAuthMethod } : {})
                };
                prevRec.oauthSlot = preservedSlot;
                if (!prevRec.oauthClientKey) prevRec.oauthClientKey = preservedSlot === 'unified' ? 'antigravity_enterprise' : 'antigravity_default';
                prevRec.authInvalid = false;
                prevRec.authError = null;
                recordDiag(preserveStore, {
                  at: new Date(callNowMs).toISOString(),
                  action: 'account_switch',
                  stage: 'preserve_active_credential_hydrated',
                  errorCode: null,
                  ok: true,
                  message: `[${triggerMode}] 切出前已从 ${preserved.source} 自动补存 ${maskEmail(normPrevActive)} 的可切换授权`
                });
                saveStore(preserveStore);
              } else {
                previousAccountUnrecoverable = true;
                const warnMsg = `当前账号 ${maskEmail(normPrevActive)} 未保存可切换凭据，且无法从本机客户端确认同源授权，切出后将无法直接快捷切回，需先通过官方登录重新授权`;
                const diag = recordSwitchDiagnostic(preserveStore, {
                  stage: triggerMode === 'auto' ? 'auto_switch_active_unrecoverable' : 'preserve_active_credential_unavailable',
                  reason: 'active_account_missing_credential',
                  error: warnMsg,
                  trigger: triggerMode,
                  fromEmail: normPrevActive,
                  targetEmail: cleanTarget,
                  atMs: callNowMs,
                  persistLastError: triggerMode !== 'auto'
                });
                if (
                  opts.warnIfActiveUnrecoverable === true &&
                  triggerMode !== 'auto' &&
                  opts.confirmSwitchWithoutBackup !== true
                ) {
                  return {
                    ok: false,
                    requiresConfirm: true,
                    abortedBeforeWrite: true,
                    reason: 'active_account_missing_credential',
                    fromEmail: normPrevActive,
                    fromEmailMasked: maskEmail(normPrevActive),
                    targetEmail: cleanTarget,
                    targetEmailMasked: maskEmail(cleanTarget),
                    needsReauth: true,
                    error: warnMsg,
                    diagnostic: diag
                  };
                }
              }
            }
          } catch { }
        }

        const writeRes = credStore.applyCredential({
          email: cleanTarget,
          name: targetRec.name,
          accessToken: freshCred.accessToken,
          refreshToken: freshCred.refreshToken,
          expiresAt: freshCred.expiresAt,
          idToken: freshCred.idToken,
          oauthSlot: targetRec.oauthSlot,
          oauthClientKey: targetRec.oauthClientKey,
          oauthClientId: targetRec.oauthClientId,
          writerId: freshCred.writerId || targetRec.credential?.writerId,
          authMethod: freshCred.authMethod || targetRec.credential?.authMethod
        });
        if (!writeRes.ok) {
          const rb = credStore.restoreSnapshot(preSnap);
          const rolledBack = Boolean(rb?.ok !== false);
          const errMsg = `写入客户端凭据失败（阶段: ${writeRes.stage}）：${writeRes.error || '未知错误'}，已自动回滚至切换前状态`;
          finalizeFailureStore({ errMsg, rolledBack, verifiedEmail: '', atMs: callNowMs });
          return {
            ok: false,
            error: errMsg,
            rolledBack
          };
        }
        invalidateOsCredentialCache();
        if (writeRes.stepResults?.desktopDb?.skipped) {
          const skipReason = writeRes.stepResults.desktopDb.reason || 'state_db_not_found';
          recordSwitchDiagnostic(loadStore(), {
            stage: 'state_db_sync',
            ok: true,
            reason: skipReason,
            trigger: triggerMode,
            fromEmail: preActiveEmail,
            targetEmail: cleanTarget,
            error: writeRes.stepResults.desktopDb.message || (skipReason === 'hub_keyring_only' ? 'Standalone Hub 使用系统凭据槽位，无需 state.vscdb' : '未找到 Desktop state.vscdb，已跳过'),
            atMs: callNowMs,
            persistLastError: false
          });
        }
        const currentHostPidAtSwitch = Number.isInteger(Number(opts.hostPid)) && Number(opts.hostPid) > 0
          ? Number(opts.hostPid)
          : resolveHostPidSafe();
        const currentExecModeAtSwitch = resolveExecutionModeSafe(opts.executionMode);

        if (typeof opts.restartClient === 'function') {
          const noticeMeta = {
            ...(opts.switchContext || {}),
            fromEmailMasked: maskEmail(preActiveEmail),
            targetEmailMasked: maskEmail(cleanTarget),
            trigger: opts.trigger || 'manual',
            noticeId: opts.switchContext?.noticeId || `as_pre_${switchStartMs}`
          };
          if (typeof opts.onBeforeRestartNotice === 'function') {
            try {
              await opts.onBeforeRestartNotice(noticeMeta);
            } catch { }
            const rawNoticeWait = parseAcctFiniteNum(opts.preRestartNoticeDelayMs);
            const noticeWaitMs = rawNoticeWait !== null ? Math.max(0, rawNoticeWait) : 0;
            if (noticeWaitMs > 0) {
              await new Promise(r => setTimeout(r, noticeWaitMs));
            }
          }
          if (typeof opts.preCommitCheck === 'function') {
            const preRestartCheck = await opts.preCommitCheck({
              phase: 'before_restart',
              targetEmail: cleanTarget,
              preActiveEmail,
              switchContext: noticeMeta
            });
            if (preRestartCheck && preRestartCheck.ok === false) {
              if (typeof opts.onAbortRestartNotice === 'function') {
                try { await opts.onAbortRestartNotice(preRestartCheck); } catch { }
              }
              const rb = credStore.restoreSnapshot(preSnap);
              const rolledBack = Boolean(rb?.ok !== false);
              const abortMsg = preRestartCheck.error || '发起客户端重启前状态已变化，已回滚凭据并取消重启';
              finalizeFailureStore({ errMsg: abortMsg, rolledBack, verifiedEmail: preActiveEmail || '', atMs: callNowMs });
              const restoreSt = loadStore();
              if (preRestartCheck.deferred && restoreSt.autoSwitch?.enabled) {
                restoreSt.autoSwitchStatus.state = 'waiting_idle';
                restoreSt.autoSwitchStatus.blockedReason = preRestartCheck.reason || 'pre_restart_aborted';
                restoreSt.autoSwitchStatus.lastError = null;
                saveStore(restoreSt);
              }
              return {
                ok: false,
                deferred: Boolean(preRestartCheck.deferred),
                rolledBack,
                reason: preRestartCheck.reason || 'pre_restart_aborted',
                error: abortMsg
              };
            }
          }
          const pendingStore = loadStore();
          if (pendingStore.autoSwitch?.enabled) {
            pendingStore.autoSwitchStatus.state = 'restarting';
          }
          pendingStore.autoSwitchStatus.blockedReason = null;
          pendingStore.autoSwitchStatus.blockedMeta = null;
          pendingStore.autoSwitchStatus.lastResult = {
            ok: false,
            restartPending: true,
            fromEmail: preActiveEmail,
            toEmail: cleanTarget,
            targetEmailMasked: maskEmail(cleanTarget),
            noticeId: noticeMeta.noticeId,
            poolKey: noticeMeta.poolKey || null,
            windowKey: noticeMeta.windowKey || null,
            metricMode: noticeMeta.metricMode || null,
            thresholdPct: noticeMeta.thresholdPct ?? null,
            currentRemPct: noticeMeta.currentRemPct ?? null,
            currentUsedPct: noticeMeta.currentUsedPct ?? null,
            atMs: switchStartMs,
            pid: process.pid,
            ...(currentHostPidAtSwitch ? { hostPid: currentHostPidAtSwitch } : {}),
            ...(currentExecModeAtSwitch ? { executionMode: currentExecModeAtSwitch } : {}),
            trigger: opts.trigger || 'manual'
          };
          pendingStore.autoSwitchStatus.lastError = null;
          saveStore(pendingStore);
          const result = await opts.restartClient();
          if (result?.cancelled) {
            const rb = credStore.restoreSnapshot(preSnap);
            const rolledBack = Boolean(rb?.ok !== false);
            const cancelMsg = '已取消重启客户端，已恢复原账号凭据';
            finalizeFailureStore({ errMsg: cancelMsg, rolledBack, verifiedEmail: preActiveEmail || '', atMs: Date.now() });
            const stRestore = loadStore();
            stRestore.autoSwitchStatus.state = stRestore.autoSwitch?.enabled ? 'watching' : 'disabled';
            stRestore.autoSwitchStatus.lastError = null;
            saveStore(stRestore);
            return { ok: false, cancelled: true, rolledBack, reason: 'user_cancelled_restart', message: cancelMsg };
          }

          const restartSupported = result?.supported === true || (result?.ok === true && result?.relaunching === true && result?.supported !== false);
          if (!restartSupported || result?.ok === false) throw new Error(result?.error || '当前客户端无法自动重启');
          bumpSwitchCommitEpoch();
          return { ok: true, restartPending: true, verifiedEffective: false, message: '已准备切换账号，正在重启客户端' };
        }
        if (opts.requiresClientRestart) {
            const allowManualAutoSwitch = Boolean(opts.allowManualRestartPending && opts.manualRestartByUserConfig === true);
            if (opts.allowManualRestartPending && (allowManualAutoSwitch || !String(opts.trigger || '').startsWith('auto'))) {
              const isDeferAutoRestart = Boolean(!allowManualAutoSwitch && opts.deferRestart && opts.canAutoRestart);
              const pendingStore = loadStore();
              const nowPendingMs = resolveAcctNowMs(opts.nowMs);
              if (allowManualAutoSwitch && pendingStore.autoSwitch?.enabled) {
                const blockedDesc = describeAutoSwitchRestartBlockedReason('auto_restart_disabled_by_user', {});
                pendingStore.autoSwitchStatus.state = 'manual_restart_required';
                pendingStore.autoSwitchStatus.lastSwitchAtMs = nowPendingMs;
                pendingStore.autoSwitchStatus.blockedReason = 'auto_restart_disabled_by_user';
                pendingStore.autoSwitchStatus.blockedMeta = {
                  targets: opts.switchContext?.targets || pendingStore.autoSwitch.targets || [],
                  triggeredTargets: opts.switchContext?.triggeredTargets || [],
                  toEmail: cleanTarget,
                  targetEmailMasked: maskEmail(cleanTarget),
                  autoRestartClient: false,
                  title: blockedDesc.title,
                  guidance: blockedDesc.guidance,
                  commandHint: blockedDesc.commandHint
                };
              }
              const manualRestartMessage = isDeferAutoRestart
                ? '已写入目标账号凭据，即将重启客户端生效'
                : (opts.manualRestartByUserConfig
                  ? '已写入目标账号凭据，因已关闭自动重启开关，请手动退出并重启 Antigravity 客户端生效'
                  : '已写入目标账号凭据，请手动完全退出并重启 Antigravity 客户端后生效（改用 node cli.js watch --persistent 启动可支持自动重启）');
              pendingStore.autoSwitchStatus.lastResult = {
                ok: true,
                restartPending: true,
                manualRestartRequired: !isDeferAutoRestart,
                autoRestartDisabledByUser: Boolean(opts.manualRestartByUserConfig),
                fromEmail: preActiveEmail,
                toEmail: cleanTarget,
                targetEmailMasked: maskEmail(cleanTarget),
                noticeId: opts.switchContext?.noticeId || `as_man_${nowPendingMs}`,
                poolKey: opts.switchContext?.poolKey || null,
                windowKey: opts.switchContext?.windowKey || null,
                targets: opts.switchContext?.targets || null,
                triggeredTargets: opts.switchContext?.triggeredTargets || null,
                atMs: nowPendingMs,
                pid: process.pid,
                ...(currentHostPidAtSwitch ? { hostPid: currentHostPidAtSwitch } : {}),
                ...(currentExecModeAtSwitch ? { executionMode: currentExecModeAtSwitch } : {}),
                message: manualRestartMessage,
                trigger: opts.trigger || 'manual'
              };
              pendingStore.autoSwitchStatus.lastError = null;
              saveStore(pendingStore);
              bumpSwitchCommitEpoch();
              return {
                ok: true,
                restartPending: true,
                pendingRestart: true,
                deferRestart: isDeferAutoRestart,
                canAutoRestart: Boolean(!allowManualAutoSwitch && opts.canAutoRestart),
                manualRestartRequired: !isDeferAutoRestart,
                autoRestartDisabledByUser: Boolean(opts.manualRestartByUserConfig),
                blockedRestartReason: opts.manualRestartByUserConfig ? 'auto_restart_disabled_by_user' : (opts.blockedRestartReason || undefined),
                targetEmail: cleanTarget,
                targetEmailMasked: maskEmail(cleanTarget),
                verifiedEffective: false,
                message: manualRestartMessage
              };
            }
            const rb = credStore.restoreSnapshot(preSnap);
            const rolledBack = Boolean(rb?.ok !== false);
            const errMsg = opts.blockedRestartMessage || '当前运行模式无法自动重启客户端，已回滚原凭据';
            finalizeFailureStore({ errMsg, rolledBack, verifiedEmail: preActiveEmail || '', atMs: Date.now() });
            return { ok: false, rolledBack, reason: opts.blockedRestartReason || 'client_restart_unavailable', error: errMsg };
          }

          let lsRestarted = false;
          if (opts.restartLanguageServer !== false) {
            const lsRes = await Promise.resolve(restartLanguageServersFn({ includeCli: false }));
            lsRestarted = Boolean(lsRes && lsRes.ok !== false);
          }

          let verifiedEmail = '';
          let verifiedEffective = false;
          if (typeof getHostUserStatusFn === 'function') {
            if (lsRestarted) {
              await new Promise(r => setTimeout(r, 350));
            }
            const verifyTimeout = Number(opts.verifyTimeoutMs) || DEFAULT_SWITCH_VERIFY_TIMEOUT_MS;
            const deadline = Date.now() + verifyTimeout;
            while (Date.now() <= deadline) {
              try {
                const hs = await getHostUserStatusFn({ force: true });
                verifiedEmail = normalizeEmail(hs?.email || hs?.userStatus?.email || '');
                if (verifiedEmail === cleanTarget) {
                  verifiedEffective = true;
                  break;
                }
              } catch { }
              if (Date.now() + 500 > deadline) break;
              await new Promise(r => setTimeout(r, 450));
            }
          } else if (opts.assumeVerifiedInDryRun) {
            verifiedEmail = cleanTarget;
            verifiedEffective = true;
          }

          const nextStore = loadStore();
          const nowMs = resolveAcctNowMs(opts.nowMs);
          if (verifiedEffective) {
            closeActiveAccountSessions(nextStore, nowMs);
            nextStore.activeAccountEmail = cleanTarget;
            if (nextStore.accounts[cleanTarget]) nextStore.accounts[cleanTarget].lastUsedAtMs = nowMs;
            recordVerifiedAccountSession(nextStore, {
              email: cleanTarget,
              nowMs,
              source: 'desktop',
              evidence: 'account_switch_verified',
              forceNew: true
            });
            const okMessage = lsRestarted
              ? `已切换至 ${cleanTarget}，语言服务已重启并通过 GetUserStatus 核验生效。`
              : `已写入 ${cleanTarget} 凭据并通过生效校验（部分桌面扩展若仍显示旧缓存，建议重载窗口）。`;
            nextStore.autoSwitchStatus = {
              ...nextStore.autoSwitchStatus,
              lastSwitchAtMs: nowMs,
              blockedReason: null,
              blockedMeta: null,
              lastResult: {
                ok: true,
                fromEmail: preActiveEmail,
                toEmail: cleanTarget,
                atMs: nowMs,
                trigger: opts.trigger || 'manual',
                rolledBack: false,
                message: okMessage
              },
              lastError: null
            };
            saveStore(nextStore);
            bumpSwitchCommitEpoch();
            return {
              ok: true,
              email: cleanTarget,
              accountScopeKey: buildAccountScopeKey(cleanTarget),
              lsRestarted,
              verifiedEffective: true,
              requiresWindowReloadHint: !lsRestarted,
              message: okMessage
            };
          }

          const isAutoTrigger = String(opts.trigger || '').startsWith('auto');
          const shouldPersist = isAutoTrigger
            ? Boolean(opts.persistOnVerifyMismatch)
            : Boolean(opts.persistOnVerifyMismatch || opts.allowManualRestartPending) && opts.rollbackOnVerifyMismatch !== true;
          let rolledBack = false;
          if (!shouldPersist && preSnap) {
            try {
              const rb = credStore.restoreSnapshot(preSnap);
              rolledBack = Boolean(rb?.ok !== false);
            } catch { }
          }
          let clientRelaunchScheduled = false;
          if (shouldPersist && opts.restartClientOnVerifyFail !== false) {
            try {
              const electronMod = (() => { try { return require('electron'); } catch { return null; } })();
              const app = electronMod && typeof electronMod === 'object' && electronMod.app && typeof electronMod.app.quit === 'function'
                ? electronMod.app
                : null;
              if (app) {
                clientRelaunchScheduled = true;
                const launcherCandidates = [
                  path.join(os.homedir(), 'Documents', 'MyFiles', 'agy-tool', '启动Antigravity.command')
                ];
                const launcher = launcherCandidates.find(p => { try { return fs.existsSync(p); } catch { return false; } });
                if (launcher) {
                  try {
                    const relChild = spawn('/bin/bash', ['-c', `sleep 5; exec '${launcher.replace(/'/g, `'\\''`)}' >/dev/null 2>&1`], { detached: true, stdio: 'ignore', windowsHide: true });
                    relChild.on('error', () => {});
                    relChild.unref();
                  } catch { clientRelaunchScheduled = false; }
                }
                if (!clientRelaunchScheduled) {
                  setTimeout(() => {
                    try { app.relaunch(); app.quit(); } catch { }
                  }, 1500);
                } else {
                  setTimeout(() => {
                    try { app.quit(); } catch { }
                  }, 1500);
                }
              }
            } catch { }
          }
          const failErrMsg = shouldPersist
            ? `已写入 ${cleanTarget} 凭据。当前版本语言服务凭据由客户端启动时下发，仅重启语言服务不会生效${clientRelaunchScheduled ? '，客户端即将自动重启以完成切换' : '，请完全退出并重启 Antigravity 后自动生效（改用 node cli.js watch --persistent 启动可支持自动重启）'}。`
            : `凭据验证未生效，宿主暂未切换至 ${cleanTarget}${verifiedEmail ? `（当前仍回报 ${verifiedEmail}）` : ''}${rolledBack ? '，已自动回滚原凭据' : ''}。请重载或重启 Antigravity 客户端后重试。`;
          const savedFailStore = finalizeFailureStore({ errMsg: failErrMsg, rolledBack, verifiedEmail, atMs: nowMs });
          if (shouldPersist) {
            savedFailStore.activeAccountEmail = preActiveEmail || verifiedEmail || savedFailStore.activeAccountEmail || null;
            savedFailStore.autoSwitchStatus = {
              ...savedFailStore.autoSwitchStatus,
              lastResult: {
                ...(savedFailStore.autoSwitchStatus?.lastResult || {}),
                ok: false,
                pendingRestart: true,
                restartPending: true,
                manualRestartRequired: !clientRelaunchScheduled,
                verifiedEffective: false,
                fromEmail: preActiveEmail,
                toEmail: cleanTarget,
                targetEmailMasked: maskEmail(cleanTarget),
                atMs: nowMs,
                pid: process.pid,
                ...(currentHostPidAtSwitch ? { hostPid: currentHostPidAtSwitch } : {}),
                ...(currentExecModeAtSwitch ? { executionMode: currentExecModeAtSwitch } : {}),
                trigger: opts.trigger || 'manual',
                rolledBack: false,
                error: failErrMsg
              }
            };
            saveStore(savedFailStore);
          }
          return {
            ok: false,
            verifiedEffective: false,
            rolledBack,
            lsRestarted,
            pendingRestart: shouldPersist,
            restartPending: shouldPersist,
            clientRelaunchScheduled,
            observedEmail: verifiedEmail || null,
            activeAccountEmail: savedFailStore.activeAccountEmail || null,
            error: failErrMsg
          };
        } catch (e) {
          let rolledBack = false;
          if (preSnap) {
            try {
              const rb = credStore.restoreSnapshot(preSnap);
              rolledBack = Boolean(rb?.ok !== false);
            } catch { }
          }
          const errMsg = e.message || String(e);
          finalizeFailureStore({ errMsg, rolledBack, verifiedEmail: '', atMs: Date.now() });
          return {
            ok: false,
            email: cleanTarget,
            error: errMsg,
            rolledBack,
            authInvalid: Boolean(e.isAuthInvalid),
            isClientMismatch: Boolean(e.isClientMismatch),
            httpStatus: e.httpStatus ?? null,
            needsReauth: Boolean(e.isAuthInvalid || e.isClientMismatch || e.httpStatus === 401)
          };
        } finally {
          invalidateOsCredentialCache();
          lock.release();
        }
      };

      bumpMutationEpoch();
      inFlightSwitch = execSwitch().finally(() => {
        inFlightSwitch = null;
        bumpMutationEpoch();
      });
      return inFlightSwitch;
    }

    function updateAutoSwitchConfig(patch = {}) {
      const store = loadStore();
      const prev = store.autoSwitch || DEFAULT_AUTO_SWITCH_CONFIG;
      const prevEnabled = Boolean(prev.enabled);
      const prevTargets = normalizeAutoSwitchTargets(prev.targets, prev.poolKey, prev.windowKey);
      const hasExplicitTargets = Array.isArray(patch.targets);
      const hasLegacyPoolOrWin = patch.poolKey !== undefined || patch.windowKey !== undefined;

      let nextPoolKey = patch.poolKey ? String(patch.poolKey).trim() : prev.poolKey;
      let nextWindowKey = ['primary', '5h', '7d', '24h'].includes(patch.windowKey) ? patch.windowKey : prev.windowKey;
      let nextTargets = prevTargets;
      if (hasExplicitTargets) {
        nextTargets = normalizeAutoSwitchTargets(patch.targets);
        if (nextTargets.length > 0) {
          const first = parseAutoSwitchTargetKey(nextTargets[0]);
          if (first) {
            nextPoolKey = first.poolKey;
            nextWindowKey = first.windowKey;
          }
        }
      } else if (hasLegacyPoolOrWin) {
        const legacyCheck = validateAutoSwitchQuotaTarget(nextPoolKey, nextWindowKey);
        nextTargets = legacyCheck.valid ? [legacyCheck.targetKey] : [];
      }

      const next = {
        ...prev,
        enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : prev.enabled,
        metricMode: patch.metricMode === 'used_pct' ? 'used_pct' : (patch.metricMode === 'remaining_pct' ? 'remaining_pct' : prev.metricMode),
        poolKey: nextPoolKey,
        windowKey: nextWindowKey,
        targets: nextTargets,
        autoRestartClient: patch.autoRestartClient !== undefined ? Boolean(patch.autoRestartClient) : (prev.autoRestartClient !== false),
        thresholdPct: (() => {
          const v = parseOptNum(patch.thresholdPct, NaN, -Infinity);
          return Number.isFinite(v) ? Math.max(1, Math.min(95, v)) : prev.thresholdPct;
        })(),
        debounceSec: (() => {
          const v = parseOptNum(patch.debounceSec, NaN, -Infinity);
          return Number.isFinite(v) ? Math.max(0, Math.min(300, v)) : prev.debounceSec;
        })(),
        cooldownSec: (() => {
          const v = parseOptNum(patch.cooldownSec, NaN, -Infinity);
          return Number.isFinite(v) ? Math.max(10, Math.min(3600, v)) : prev.cooldownSec;
        })(),
        waitUntilIdle: patch.waitUntilIdle !== undefined ? Boolean(patch.waitUntilIdle) : prev.waitUntilIdle,
        strategy: patch.strategy === 'candidate_order' ? 'candidate_order' : (patch.strategy === 'highest_quota' ? 'highest_quota' : prev.strategy),
        candidates: Array.isArray(patch.candidates)
          ? Array.from(new Set(patch.candidates.map(normalizeEmail).filter(Boolean)))
          : prev.candidates
      };

      const hasValidTargets = next.targets.length > 0;
      if (next.enabled && !hasValidTargets) {
        const emptyFromMulti = hasExplicitTargets && patch.targets.length === 0;
        const reason = emptyFromMulti ? 'no_targets_selected' : 'legacy_rule_needs_migration';
        store.autoSwitchStatus = {
          ...(store.autoSwitchStatus || {}),
          state: 'blocked_legacy_rule',
          blockedReason: reason,
          blockedMeta: { poolKey: next.poolKey, windowKey: next.windowKey, targets: next.targets },
          needsRuleMigration: !emptyFromMulti
        };
        debounceState.clear();
        saveStore(store);
        return {
          ok: false,
          reason,
          error: emptyFromMulti
            ? '请至少勾选一项监控额度（Gemini 5H/7D 或 Claude / GPT 5H/7D）后再开启自动切号'
            : '当前规则使用了旧版监控池或未指定周期，请先从四项具体监控额度中勾选至少一项并保存',
          autoSwitch: store.autoSwitch,
          autoSwitchStatus: store.autoSwitchStatus
        };
      }
      const ruleChanged = buildAutoSwitchRuleSignature(prev) !== buildAutoSwitchRuleSignature(next);
      store.autoSwitch = next;
      if (!next.enabled) {
        store.autoSwitchStatus.state = 'disabled';
        store.autoSwitchStatus.blockedReason = null;
        store.autoSwitchStatus.blockedMeta = null;
        store.autoSwitchStatus.needsRuleMigration = !hasValidTargets;
        debounceState.clear();
      } else if (!prevEnabled || ruleChanged || store.autoSwitchStatus.state === 'blocked_legacy_rule') {
        store.autoSwitchStatus.state = 'watching';
        store.autoSwitchStatus.lastError = null;
        store.autoSwitchStatus.blockedReason = null;
        store.autoSwitchStatus.blockedMeta = null;
        store.autoSwitchStatus.needsRuleMigration = false;
        debounceState.clear();
      }
      saveStore(store);
      return { ok: true, autoSwitch: next, autoSwitchStatus: store.autoSwitchStatus };
    }

  function parsePositiveResetAtMs(rawVal, rawIso) {
    if (rawVal !== null && rawVal !== undefined && typeof rawVal !== 'boolean' && rawVal !== '') {
      const n = Number(rawVal);
      if (Number.isFinite(n) && n > 0) return (n > 1e9 && n < 1e11) ? n * 1000 : n;
      if (typeof rawVal === 'string') {
        const parsedFromVal = Date.parse(rawVal);
        if (Number.isFinite(parsedFromVal) && parsedFromVal > 0) return parsedFromVal;
      }
    }
    if (rawIso) {
      const parsed = Date.parse(rawIso);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    return NaN;
  }

  function normalizeQuotaMetricWindowKey(rawWindowKey) {
    const k = String(rawWindowKey || '').trim().toLowerCase();
    if (!k) return '';
    if (k === '5h' || k === 'five_hour' || k === 'five-hour' || k === 'five_hours' || k === '5hour' || k === '5_hour' || k === '5_hours' || k === 'quota_5h') return '5h';
    if (k === '7d' || k === 'weekly' || k === 'week' || k === '7day' || k === '7days' || k === '7_day' || k === '7_days' || k === '7-day' || k === 'seven_day' || k === 'seven_days' || k === 'quota_weekly' || k === 'quota_7d') return '7d';
    if (k === 'primary') return 'primary';
    return k;
  }

  function resolveQuotaWindowDurationMs(windowKey, bucket = null) {
    const wk = normalizeQuotaMetricWindowKey(bucket?.windowKey || windowKey);
    const ws = normalizeQuotaMetricWindowKey(bucket?.windowShort);
    const bid = String(bucket?.bucketId || '').trim().toLowerCase();
    if (wk === '5h' || ws === '5h' || bid.includes('5h') || bid.includes('hour')) {
      return 5 * 3600 * 1000;
    }
    if (wk === '7d' || ws === '7d' || bid.includes('week') || bid.includes('7d')) {
      return 7 * 24 * 3600 * 1000;
    }
    return 0;
  }

  function inspectPoolMetric(quotaSnapshot, poolKey, windowKey = '5h', opts = {}) {
    const parseStrictPositiveMs = (v) => {
      if (v === null || v === undefined || typeof v === 'boolean' || v === '') return NaN;
      const n = Number(v);
      if (!Number.isFinite(n) || n <= 0) return NaN;
      return (n > 1e9 && n < 1e11) ? n * 1000 : n;
    };
    const nowParsed = parseStrictPositiveMs(opts.nowMs);
    const nowMs = Number.isFinite(nowParsed) ? nowParsed : Date.now();
    const assumeResetWhenExpired = Boolean(opts.assumeResetWhenExpired);
    const normWindowKey = normalizeQuotaMetricWindowKey(windowKey) || '5h';
    let recordedAtMs = NaN;
    for (const cand of [opts.recordedAtMs, quotaSnapshot?.fetchedAtMs, quotaSnapshot?.updatedAtMs]) {
      const p = parseStrictPositiveMs(cand);
      if (Number.isFinite(p)) {
        recordedAtMs = p;
        break;
      }
    }
    if (!quotaSnapshot || !Array.isArray(quotaSnapshot.pools)) {
      return { ok: false, pct: null, remPct: null, usedPct: null, reason: 'target_pool_missing_in_snapshot', poolKey, windowKey: normWindowKey };
    }
    const cleanPoolKeyLower = String(poolKey || '').trim().toLowerCase();
    const pool = quotaSnapshot.pools.find(p => p && p.poolKey === poolKey)
      || quotaSnapshot.pools.find(p => p && String(p.poolKey || '').trim().toLowerCase() === cleanPoolKeyLower);
    if (!pool) {
      return { ok: false, pct: null, remPct: null, usedPct: null, reason: 'target_pool_missing_in_snapshot', poolKey, windowKey: normWindowKey };
    }
    if (pool.noPermission || pool.status === 'no_permission') {
      return { ok: false, pct: null, remPct: null, usedPct: null, reason: 'target_pool_no_permission', poolKey, windowKey: normWindowKey };
    }
    const buckets = Array.isArray(pool.buckets) ? pool.buckets.filter(Boolean) : [];
    if (
      buckets.length === 0
      && (pool.isUnlimited || pool.unlimited || pool.isPayg || pool.noBucketLimit)
    ) {
      return { ok: false, pct: null, remPct: null, usedPct: null, reason: 'target_pool_unbucketed_enterprise', poolKey, windowKey: normWindowKey };
    }
    let targetBucket = null;
    if (normWindowKey === 'primary') {
      targetBucket = pool.primaryBucket || selectPrimaryQuotaBucket(buckets).primaryBucket;
      if (!targetBucket && buckets.length === 0) {
        const poolResetMs = parsePositiveResetAtMs(pool.resetAtMs, pool.resetTimeIso || pool.resetAtIso || pool.resetTime);
        const poolWinDurMs = resolveQuotaWindowDurationMs(pool.windowKey || normWindowKey, pool);
        const poolExpiredByWindow = Boolean(
          assumeResetWhenExpired
          && !Number.isFinite(poolResetMs)
          && Number.isFinite(recordedAtMs)
          && poolWinDurMs > 0
          && (recordedAtMs + poolWinDurMs) <= nowMs
        );
        const poolExpired = Boolean(pool.isResetPassed || pool.resetPassed || (Number.isFinite(poolResetMs) && poolResetMs <= nowMs) || poolExpiredByWindow);
        if (poolExpired) {
          if (assumeResetWhenExpired) {
            return {
              ok: true,
              pct: 100,
              remPct: 100,
              usedPct: 0,
              displayRemPct: 100,
              displayUsedPct: 0,
              assumedReset: true,
              reason: null,
              poolKey,
              windowKey: normWindowKey
            };
          }
          return { ok: false, pct: null, remPct: null, usedPct: null, reason: 'target_window_reset_passed', poolKey, windowKey: normWindowKey };
        }
        if (
          pool.remainingFraction !== null
          && pool.remainingFraction !== undefined
          && typeof pool.remainingFraction !== 'boolean'
          && pool.remainingFraction !== ''
          && Number.isFinite(Number(pool.remainingFraction))
        ) {
          const numFrac = Math.min(1, Math.max(0, Number(pool.remainingFraction)));
          const remPct = numFrac * 100;
          const usedPct = (1 - numFrac) * 100;
          return {
            ok: true,
            pct: remPct,
            remPct,
            usedPct,
            displayRemPct: Math.round(remPct),
            displayUsedPct: Math.round(usedPct),
            poolTitle: pool.title || poolKey,
            resetAtIso: Number.isFinite(poolResetMs) ? new Date(poolResetMs).toISOString() : (pool.resetTimeIso || pool.resetAtIso || pool.resetTime || null),
            reason: null,
            poolKey,
            windowKey: normWindowKey
          };
        }
      }
    } else {
      targetBucket = buckets.find(b =>
        normalizeQuotaMetricWindowKey(b.windowShort) === normWindowKey ||
        normalizeQuotaMetricWindowKey(b.windowKey) === normWindowKey ||
        normalizeQuotaMetricWindowKey(b.bucketId) === normWindowKey
      ) || null;
      if (!targetBucket) {
        return { ok: false, pct: null, remPct: null, usedPct: null, reason: 'target_window_unavailable', poolKey, windowKey: normWindowKey };
      }
    }
    const bucketResetMs = targetBucket
      ? parsePositiveResetAtMs(targetBucket.resetAtMs, targetBucket.resetTimeIso || targetBucket.resetAtIso || targetBucket.resetTime)
      : NaN;
    const bucketFetchedMs = targetBucket ? parseStrictPositiveMs(targetBucket.fetchedAtMs ?? targetBucket.updatedAtMs) : NaN;
    const bucketRecMs = Number.isFinite(bucketFetchedMs) ? bucketFetchedMs : recordedAtMs;
    const bucketWinDurMs = resolveQuotaWindowDurationMs(normWindowKey, targetBucket);
    const bucketExpiredByWindow = Boolean(
      targetBucket
      && assumeResetWhenExpired
      && !Number.isFinite(bucketResetMs)
      && Number.isFinite(bucketRecMs)
      && bucketWinDurMs > 0
      && (bucketRecMs + bucketWinDurMs) <= nowMs
    );
    const bucketExpired = Boolean(
      targetBucket && (
        targetBucket.isResetPassed
        || targetBucket.resetPassed
        || (Number.isFinite(bucketResetMs) && bucketResetMs <= nowMs)
        || bucketExpiredByWindow
      )
    );
    if (bucketExpired) {
      if (assumeResetWhenExpired) {
        return {
          ok: true,
          pct: 100,
          remPct: 100,
          usedPct: 0,
          displayRemPct: 100,
          displayUsedPct: 0,
          assumedReset: true,
          reason: null,
          poolKey,
          windowKey: normWindowKey
        };
      }
      return { ok: false, pct: null, remPct: null, usedPct: null, reason: 'target_window_reset_passed', poolKey, windowKey: normWindowKey };
    }
    const frac = targetBucket ? targetBucket.remainingFraction : null;
    if (frac === null || frac === undefined || typeof frac === 'boolean' || frac === '' || !Number.isFinite(Number(frac))) {
      return { ok: false, pct: null, remPct: null, usedPct: null, reason: 'target_pool_missing_value', poolKey, windowKey: normWindowKey };
    }
    const numFrac = Math.min(1, Math.max(0, Number(frac)));
    const remPct = numFrac * 100;
    const usedPct = (1 - numFrac) * 100;
    return {
      ok: true,
      pct: remPct,
      remPct,
      usedPct,
      displayRemPct: Math.round(remPct),
      displayUsedPct: Math.round(usedPct),
      poolTitle: pool.title || poolKey,
      resetAtIso: Number.isFinite(bucketResetMs) ? new Date(bucketResetMs).toISOString() : (targetBucket?.resetTimeIso || targetBucket?.resetAtIso || targetBucket?.resetTime || null),
      reason: null,
      poolKey,
      windowKey: normWindowKey
    };
  }

  function extractPoolMetricPct(quotaSnapshot, poolKey, windowKey = '5h') {
    const res = inspectPoolMetric(quotaSnapshot, poolKey, windowKey);
    return res.ok ? res.pct : null;
  }

  function parseOptNum(v, fallback, minVal = -Infinity) {
    if (v === null || v === undefined || typeof v === 'boolean') return fallback;
    if (typeof v === 'string' && !v.trim()) return fallback;
    const n = Number(v);
    return (Number.isFinite(n) && n >= minVal) ? n : fallback;
  }

  function evaluateAutoSwitchCandidateReadiness(accountsSource, cfg = {}, opts = {}) {
    const rawNow = parseOptNum(opts.nowMs, Date.now(), 1);
    const nowMs = (rawNow > 1e9 && rawNow < 1e11) ? rawNow * 1000 : rawNow;
    const maxStaleMs = parseOptNum(opts.maxStaleMs, 5 * 60 * 1000, 0);
    const enforceMaxAge = Boolean(opts.enforceMaxAge);
    const activeEmail = normalizeEmail(opts.activeEmail || '');
    const normalizedTargets = normalizeAutoSwitchTargets(cfg?.targets, cfg?.poolKey, cfg?.windowKey);
    const parsedTargets = normalizedTargets.length > 0
      ? normalizedTargets.map(parseAutoSwitchTargetKey).filter(Boolean)
      : [{
        targetKey: `${cfg?.poolKey || 'shared_gemini_main'}:${String(cfg?.windowKey || '5h').trim().toLowerCase()}`,
        poolKey: cfg?.poolKey || 'shared_gemini_main',
        windowKey: String(cfg?.windowKey || '5h').trim().toLowerCase()
      }];
    const poolKey = parsedTargets[0].poolKey;
    const windowKey = parsedTargets[0].windowKey;
    const metricMode = cfg?.metricMode || 'remaining_pct';
    const thresholdPct = parseOptNum(cfg?.thresholdPct, 10, 0);

    const accByEmail = new Map();
    if (Array.isArray(accountsSource)) {
      for (const a of accountsSource) {
        if (!a || !a.email) continue;
        accByEmail.set(normalizeEmail(a.email), a);
      }
    } else if (accountsSource && typeof accountsSource === 'object') {
      for (const [k, v] of Object.entries(accountsSource)) {
        if (!v) continue;
        accByEmail.set(normalizeEmail(v.email || k), v);
      }
    }

    const configuredEmails = [];
    const seen = new Set();
    for (const rawE of (Array.isArray(cfg?.candidates) ? cfg.candidates : [])) {
      const e = normalizeEmail(rawE);
      if (!e || e === activeEmail || seen.has(e)) continue;
      if (!accByEmail.has(e)) continue;
      seen.add(e);
      configuredEmails.push(e);
    }

    const suspendedEmails = [];
    const reauthEmails = [];
    const missingWindowEmails = [];
    const staleOrErrorEmails = [];
    const belowThresholdEmails = [];
    const eligible = [];

    for (const ce of configuredEmails) {
      const cRec = accByEmail.get(ce);
      if (!cRec) continue;
      if (cRec.suspended) {
        suspendedEmails.push(ce);
        continue;
      }
      const hasRefresh = Boolean(cRec.credential?.refreshToken || cRec.hasRefreshToken);
      if (cRec.authInvalid || !hasRefresh) {
        reauthEmails.push(ce);
        continue;
      }
      const targetMetrics = [];
      let anyMissing = false;
      let anyAssumedReset = false;
      let anyStillLow = false;
      let minRemPct = Infinity;
      let sumRemPct = 0;
      let maxUsedPct = -Infinity;
      for (const tgt of parsedTargets) {
        const cMetric = inspectPoolMetric(cRec.quotaSnapshot, tgt.poolKey, tgt.windowKey, {
          nowMs,
          assumeResetWhenExpired: opts.assumeResetWhenExpired !== false,
          recordedAtMs: cRec.lastQuotaUpdatedAtMs || cRec.quotaSnapshot?.fetchedAtMs || null
        });
        if (!cMetric.ok) {
          anyMissing = true;
          targetMetrics.push({ targetKey: tgt.targetKey, ok: false, reason: cMetric.reason || 'target_window_unavailable' });
          continue;
        }
        if (cMetric.assumedReset) anyAssumedReset = true;
        const cRem = cMetric.pct;
        const cUsed = Number.isFinite(cMetric.usedPct) ? cMetric.usedPct : (100 - cRem);
        const cLow = metricMode === 'used_pct'
          ? (cUsed + AUTO_SWITCH_FLOAT_EPS >= thresholdPct)
          : (cRem - AUTO_SWITCH_FLOAT_EPS <= thresholdPct);
        if (cLow) anyStillLow = true;
        if (cRem < minRemPct) minRemPct = cRem;
        if (cUsed > maxUsedPct) maxUsedPct = cUsed;
        sumRemPct += cRem;
        targetMetrics.push({
          targetKey: tgt.targetKey,
          ok: true,
          remainingPct: cRem,
          usedPct: cUsed,
          assumedReset: Boolean(cMetric.assumedReset),
          belowThreshold: cLow
        });
      }
      if (anyMissing) {
        missingWindowEmails.push(ce);
        continue;
      }
      let updatedTs = NaN;
      for (const cand of [cRec.lastQuotaUpdatedAtMs, cRec.quotaSnapshot?.fetchedAtMs, cRec.quotaSnapshot?.updatedAtMs]) {
        const n = parseOptNum(cand, NaN, 1);
        if (Number.isFinite(n)) {
          updatedTs = (n > 1e9 && n < 1e11) ? n * 1000 : n;
          break;
        }
      }
      const cAgeMs = Number.isFinite(updatedTs) ? (nowMs - updatedTs) : Infinity;
      const allAssumedReset = targetMetrics.length > 0 && targetMetrics.every(m => m.assumedReset);
      if (cRec.lastQuotaError || (!allAssumedReset && enforceMaxAge && cAgeMs > maxStaleMs)) {
        staleOrErrorEmails.push(ce);
        continue;
      }
      if (anyStillLow) {
        belowThresholdEmails.push(ce);
        continue;
      }
      const avgRemPct = targetMetrics.length > 0 ? (sumRemPct / targetMetrics.length) : minRemPct;
      eligible.push({
        email: ce,
        remainingPct: minRemPct,
        minRemainingPct: minRemPct,
        avgRemainingPct: avgRemPct,
        usedPct: maxUsedPct,
        assumedReset: anyAssumedReset,
        targetMetrics
      });
    }

    const nonSuspendedCount = configuredEmails.length - suspendedEmails.length;
    return {
      poolKey,
      windowKey,
      targets: parsedTargets.map(t => t.targetKey),
      configuredEmails,
      configuredCount: configuredEmails.length,
      nonSuspendedCount,
      suspendedEmails,
      reauthEmails,
      missingWindowEmails,
      staleOrErrorEmails,
      belowThresholdEmails,
      eligible,
      switchableCount: eligible.length
    };
  }

  async function requestCandidateQuotaRefresh(email, opts = {}) {
    if (!isDirectGoogleInternalApiEnabled(opts)) {
      return { ok: false, skipped: true, blockedByPolicy: true, reason: 'direct_query_disabled' };
    }
    let gate = typeof opts.autoQuotaGate === 'function'
      ? opts.autoQuotaGate
      : (typeof options.autoQuotaGate === 'function' ? options.autoQuotaGate : null);
    if (!gate && opts.autoQuotaGate !== false && options.autoQuotaGate !== false) {
      const shouldUseSharedGate = opts.enforceAutoQuotaGate === true || typeof options.fetch !== 'function';
      if (shouldUseSharedGate) {
        try {
          const collectorMod = collector || require('./meter-collector');
          if (typeof collectorMod?.evaluateSharedAutoQuotaGate === 'function') {
            gate = (req) => collectorMod.evaluateSharedAutoQuotaGate({
              manual: false,
              source: req.source || 'autoswitch_candidate_backfill',
              nowMs: req.nowMs,
              isBackground: Boolean(opts.isBackground)
            }, pluginSettingsDir ? { stateDir: pluginSettingsDir } : {});
          }
        } catch { }
      }
    }
    if (gate) {
      const gateRes = await gate({
        kind: 'candidate_backfill',
        source: opts.source || 'autoswitch_candidate_backfill',
        email,
        nowMs: opts.nowMs,
        isBackground: Boolean(opts.isBackground)
      });
      if (gateRes === false || (gateRes && gateRes.allowed === false)) {
        return { ok: false, skipped: true, gated: true, reason: gateRes?.reason || 'auto_quota_gated' };
      }
    }
    return refreshAccountQuota(email, {
      nowMs: opts.nowMs,
      source: opts.source || 'autoswitch_candidate_backfill',
      manual: false
    });
  }

  function dispatchAutoSwitchWebhook(eventInput, ctx = {}) {
    try {
      const { loadRawWebhookNotificationConfig, loadWebhookModuleSafe } = require('./meter-collector');
      const { sendWebhookNotification } = loadWebhookModuleSafe();
      const rawCfg = loadRawWebhookNotificationConfig(pluginSettingsDir);
      if (!rawCfg || !rawCfg.enabled || !rawCfg.url) {
        return Promise.resolve({ ok: true, skipped: true, reason: 'webhook_disabled' });
      }
      const whTimeout = parseOptNum(ctx._webhookTimeoutMs, NaN, 1);
      const whRetry = parseOptNum(ctx._webhookRetryDelayMs, NaN, 0);
      const whCooldown = parseOptNum(ctx._webhookCooldownMs, NaN, 0);
      const sendOpts = {
        ...(Number.isFinite(whTimeout) ? { timeoutMs: whTimeout } : {}),
        ...(Number.isFinite(whRetry) ? { retryDelayMs: whRetry } : {}),
        ...(Number.isFinite(whCooldown) ? { cooldownMs: whCooldown } : {})
      };
      return sendWebhookNotification(rawCfg, eventInput, sendOpts).catch(() => ({ ok: false, skipped: false }));
    } catch {
      return Promise.resolve({ ok: false, skipped: false });
    }
  }

  function evaluateAutoSwitch(ctx = {}) {
    if (inFlightAutoSwitchEval) {
      return inFlightAutoSwitchEval;
    }
    const runAutoSwitchEval = (async () => {
    const normalizeEvalTimestampMs = (raw) => {
      const n = parseOptNum(raw, NaN, 1);
      if (!Number.isFinite(n)) return NaN;
      return (n > 1e9 && n < 1e11) ? n * 1000 : n;
    };
    const extractSnapshotUpdatedAtMs = (rec, snap) => {
      for (const cand of [rec?.lastQuotaUpdatedAtMs, snap?.fetchedAtMs, snap?.updatedAtMs]) {
        const ts = normalizeEvalTimestampMs(cand);
        if (Number.isFinite(ts)) return ts;
      }
      return NaN;
    };
    const ctxClockFn = typeof ctx.getNowMs === 'function'
      ? ctx.getNowMs
      : (typeof ctx.nowMs === 'function' ? ctx.nowMs : null);
    const ctxFixedNowMs = !ctxClockFn ? normalizeEvalTimestampMs(ctx.nowMs) : NaN;
    const optClockFn = (!ctxClockFn && !Number.isFinite(ctxFixedNowMs))
      ? (typeof options.getNowMs === 'function'
        ? options.getNowMs
        : (typeof options.nowMs === 'function' ? options.nowMs : null))
      : null;
    const optFixedNowMs = (!ctxClockFn && !Number.isFinite(ctxFixedNowMs) && !optClockFn)
      ? normalizeEvalTimestampMs(options.nowMs)
      : NaN;
    const evalClockFn = ctxClockFn || optClockFn || (
      (!Number.isFinite(ctxFixedNowMs) && !Number.isFinite(optFixedNowMs)) ? nowFn : null
    );
    const fixedBaseNowMs = Number.isFinite(ctxFixedNowMs) ? ctxFixedNowMs : optFixedNowMs;
    const resolveEvalNowMs = (elapsedOffsetMs = 0) => {
      if (evalClockFn) {
        const dynamicTs = normalizeEvalTimestampMs(evalClockFn());
        return Number.isFinite(dynamicTs) ? dynamicTs : Date.now();
      }
      if (Number.isFinite(fixedBaseNowMs)) {
        return fixedBaseNowMs + Math.max(0, elapsedOffsetMs);
      }
      return Date.now();
    };
    const nowMs = resolveEvalNowMs(0);
    const store = loadStore();
    const cfg = store.autoSwitch;
    const st = store.autoSwitchStatus;
    const initialStoreActiveEmail = normalizeEmail(store.activeAccountEmail || '');
    const initialSwitchCommitEpoch = switchCommitEpoch;

    if (!cfg.enabled) {
      return { ok: true, action: 'noop', state: 'disabled' };
    }
    if (ctx.autoQuotaEnabled === false) {
      st.state = 'blocked_auto_quota_disabled';
      st.blockedReason = 'auto_quota_disabled';
      debounceState.clear();
      saveStore(store);
      return { ok: true, action: 'blocked', state: st.state, reason: 'auto_quota_disabled' };
    }
    if (
      ctx.usingPersonalApiKey === true
      || ctx.billingSource === 'personal_api_key'
      || ctx.requestSource === 'personal_api_key'
    ) {
      st.state = 'blocked_personal_api_key';
      st.blockedReason = 'personal_api_key_active';
      debounceState.clear();
      saveStore(store);
      return { ok: true, action: 'blocked', state: st.state, reason: 'personal_api_key_active' };
    }
    if (st.lastResult?.restartPending && (nowMs - st.lastResult.atMs) < 120000) {
      return { ok: true, action: 'blocked', state: st.state, reason: 'client_restart_pending' };
    }
    if (isSwitchLockActive()) {
      return { ok: true, action: 'blocked', state: 'switching', reason: 'switch_lock_active' };
    }
    st.lastCheckAtMs = nowMs;

    const activeTargets = normalizeAutoSwitchTargets(cfg.targets, cfg.poolKey, cfg.windowKey);
    const parsedTargets = activeTargets.map(parseAutoSwitchTargetKey).filter(Boolean);
    if (parsedTargets.length === 0) {
      st.state = 'blocked_legacy_rule';
      st.blockedReason = 'legacy_rule_needs_migration';
      st.blockedMeta = { poolKey: cfg.poolKey, windowKey: cfg.windowKey, targets: activeTargets };
      st.needsRuleMigration = true;
      debounceState.clear();
      logAutoSwitchDiag(store, st.state, { poolKey: cfg.poolKey, windowKey: cfg.windowKey, reason: st.blockedReason, ok: false, nowMs });
      saveStore(store);
      return { ok: true, action: 'blocked', reason: st.blockedReason, state: st.state, blockedMeta: st.blockedMeta };
    }
    st.needsRuleMigration = false;

        const activeEmail = normalizeEmail(ctx.activeEmail || store.activeAccountEmail || '');
        const activeSnapshot = ctx.activeSnapshot || store.accounts[activeEmail]?.quotaSnapshot || null;
        if (!activeEmail || !activeSnapshot) {
          st.state = 'blocked_missing_account';
          st.blockedReason = 'no_active_account_or_snapshot';
          st.blockedMeta = { activeEmail: activeEmail || null };
          logAutoSwitchDiag(store, st.state, { reason: st.blockedReason, ok: false, nowMs });
          saveStore(store);
          return { ok: true, action: 'blocked', reason: st.blockedReason, state: st.state };
        }

    const syncState = ctx.syncState || 'unknown';
    if (syncState !== 'fresh') {
      st.state = 'blocked_untrusted_quota';
      st.blockedReason = `quota_state_${syncState}`;
      st.blockedMeta = { syncState };
      debounceState.clear();
      logAutoSwitchDiag(store, st.state, { reason: st.blockedReason, syncState, ok: false, nowMs });
      saveStore(store);
      return { ok: true, action: 'blocked', reason: st.blockedReason, state: st.state };
    }

        const targetMetrics = [];
        const triggeredMetrics = [];
        let firstUnavailable = null;
        for (const tgt of parsedTargets) {
          const m = inspectPoolMetric(activeSnapshot, tgt.poolKey, tgt.windowKey, { nowMs });
          if (!m.ok) {
            if (!firstUnavailable) firstUnavailable = { ...tgt, reason: m.reason || 'target_pool_missing_in_snapshot' };
            targetMetrics.push({
              targetKey: tgt.targetKey,
              poolKey: tgt.poolKey,
              windowKey: tgt.windowKey,
              ok: false,
              reason: m.reason || 'target_pool_missing_in_snapshot',
              triggered: false
            });
            continue;
          }
          const tRem = m.pct;
          const tUsed = Number.isFinite(m.usedPct) ? m.usedPct : (100 - tRem);
          const isHit = cfg.metricMode === 'used_pct'
            ? (tUsed + AUTO_SWITCH_FLOAT_EPS >= cfg.thresholdPct)
            : (tRem - AUTO_SWITCH_FLOAT_EPS <= cfg.thresholdPct);
          const entry = {
            targetKey: tgt.targetKey,
            poolKey: tgt.poolKey,
            windowKey: tgt.windowKey,
            poolTitle: m.poolTitle || tgt.poolKey,
            resetAtIso: m.resetAtIso || null,
            ok: true,
            remPct: tRem,
            usedPct: tUsed,
            displayRemPct: Math.round(tRem),
            displayUsedPct: Math.round(tUsed),
            triggered: isHit
          };
          targetMetrics.push(entry);
          if (isHit) triggeredMetrics.push(entry);
        }

        const availableMetrics = targetMetrics.filter(m => m.ok);
        if (availableMetrics.length === 0) {
          const miss = firstUnavailable || { poolKey: parsedTargets[0].poolKey, windowKey: parsedTargets[0].windowKey, reason: 'target_pool_missing_in_snapshot' };
          st.state = 'blocked_missing_pool';
          st.blockedReason = miss.reason || 'target_pool_missing_in_snapshot';
          st.blockedMeta = { poolKey: miss.poolKey, windowKey: miss.windowKey, targets: activeTargets, targetMetrics, reason: st.blockedReason };
          logAutoSwitchDiag(store, st.state, { poolKey: miss.poolKey, windowKey: miss.windowKey, targets: activeTargets, reason: st.blockedReason, ok: false, nowMs });
          saveStore(store);
          return { ok: true, action: 'blocked', reason: st.blockedReason, state: st.state, blockedMeta: st.blockedMeta };
        }

        const dbKey = `${activeEmail}|${activeTargets.join(',')}`;
        const triggered = triggeredMetrics.length > 0;
        if (!triggered) {
          debounceState.delete(dbKey);
          st.state = 'watching';
          st.blockedReason = null;
          st.blockedMeta = null;
          saveStore(store);
          const lowestMetric = availableMetrics.reduce((a, b) => (b.remPct < a.remPct ? b : a), availableMetrics[0]);
          return {
            ok: true,
            action: 'ok_above_threshold',
            remainingPct: lowestMetric.remPct,
            usedPct: lowestMetric.usedPct,
            targets: activeTargets,
            targetMetrics,
            state: 'watching'
          };
        }

        const primaryTriggered = cfg.metricMode === 'used_pct'
          ? triggeredMetrics.reduce((a, b) => (b.usedPct > a.usedPct ? b : a), triggeredMetrics[0])
          : triggeredMetrics.reduce((a, b) => (b.remPct < a.remPct ? b : a), triggeredMetrics[0]);
        const remPct = primaryTriggered.remPct;
        const usedPct = primaryTriggered.usedPct;
        const triggeredTargetKeys = triggeredMetrics.map(m => m.targetKey);
        const trigPoolKey = primaryTriggered.poolKey;
        const trigWindowKey = primaryTriggered.windowKey;
        const trigPoolLabel = formatWebhookPoolLabel(primaryTriggered);
        const trigResetAtIso = primaryTriggered.resetAtIso || null;

        const quotaLowHookPromise = dispatchAutoSwitchWebhook({
          event: 'quota_low',
          rawAccountKey: activeEmail,
          fromAccount: activeEmail,
          poolKey: `${trigPoolKey}:${trigWindowKey}`,
          poolLabel: trigPoolLabel,
          remainingPct: remPct,
          resetAtIso: trigResetAtIso,
          nowMs
        }, ctx);
        if (ctx._awaitWebhookForTest === true) {
          await quotaLowHookPromise;
        }

        if (st.lastSwitchAtMs && (nowMs - st.lastSwitchAtMs) < cfg.cooldownSec * 1000) {
          st.state = 'cooldown';
          st.blockedReason = null;
          st.blockedMeta = null;
          logAutoSwitchDiag(store, 'cooldown', { poolKey: trigPoolKey, windowKey: trigWindowKey, targets: activeTargets, triggeredTargets: triggeredTargetKeys, remPct, thresholdPct: cfg.thresholdPct, nowMs });
          saveStore(store);
          return { ok: true, action: 'cooldown', retryInSec: Math.ceil((st.lastSwitchAtMs + cfg.cooldownSec * 1000 - nowMs) / 1000), triggeredTargets: triggeredTargetKeys, state: 'cooldown' };
        }

        const dbEntry = debounceState.get(dbKey);
        if (!dbEntry) {
          debounceState.set(dbKey, { firstSeenMs: nowMs });
          if (cfg.debounceSec > 0) {
            st.state = 'pending_debounce';
            st.blockedReason = null;
            st.blockedMeta = null;
            logAutoSwitchDiag(store, 'pending_debounce', { poolKey: trigPoolKey, windowKey: trigWindowKey, targets: activeTargets, triggeredTargets: triggeredTargetKeys, remPct, thresholdPct: cfg.thresholdPct, nowMs });
            saveStore(store);
            return { ok: true, action: 'pending_debounce', state: st.state, remainingPct: remPct, triggeredTargets: triggeredTargetKeys, retryInSec: cfg.debounceSec };
          }
        } else if ((nowMs - dbEntry.firstSeenMs) < cfg.debounceSec * 1000) {
          const retryInSec = Math.max(1, Math.ceil((dbEntry.firstSeenMs + cfg.debounceSec * 1000 - nowMs) / 1000));
          st.state = 'pending_debounce';
          st.blockedReason = null;
          st.blockedMeta = null;
          logAutoSwitchDiag(store, 'pending_debounce', { poolKey: trigPoolKey, windowKey: trigWindowKey, targets: activeTargets, triggeredTargets: triggeredTargetKeys, remPct, thresholdPct: cfg.thresholdPct, nowMs });
          saveStore(store);
          return { ok: true, action: 'pending_debounce', state: st.state, remainingPct: remPct, triggeredTargets: triggeredTargetKeys, retryInSec };
        }

        if (ctx.isGenerating && cfg.waitUntilIdle) {
          const desc = describeAutoSwitchRestartBlockedReason('generation_in_progress');
          st.state = 'waiting_idle';
          st.blockedReason = 'generation_in_progress';
          st.blockedMeta = { poolKey: trigPoolKey, windowKey: trigWindowKey, targets: activeTargets, triggeredTargets: triggeredTargetKeys, title: desc.title, guidance: desc.guidance, commandHint: desc.commandHint };
          logAutoSwitchDiag(store, 'waiting_idle', { poolKey: trigPoolKey, windowKey: trigWindowKey, targets: activeTargets, triggeredTargets: triggeredTargetKeys, remPct, thresholdPct: cfg.thresholdPct, reason: st.blockedReason, guidance: desc.guidance, nowMs });
          saveStore(store);
          return { ok: true, action: 'waiting_idle', state: 'waiting_idle', reason: 'generation_in_progress', blockedMeta: st.blockedMeta };
        }
        if (ctx.hasUnsavedDraft) {
          const desc = describeAutoSwitchRestartBlockedReason('unsaved_draft_present', { hasComposerDraft: ctx.hasComposerDraft === true });
          st.state = 'waiting_idle';
          st.blockedReason = 'unsaved_draft_present';
          st.blockedMeta = { poolKey: trigPoolKey, windowKey: trigWindowKey, targets: activeTargets, triggeredTargets: triggeredTargetKeys, hasComposerDraft: ctx.hasComposerDraft === true, title: desc.title, guidance: desc.guidance, commandHint: desc.commandHint };
          logAutoSwitchDiag(store, 'waiting_idle', { poolKey: trigPoolKey, windowKey: trigWindowKey, targets: activeTargets, triggeredTargets: triggeredTargetKeys, remPct, thresholdPct: cfg.thresholdPct, reason: st.blockedReason, guidance: desc.guidance, nowMs });
          saveStore(store);
          return { ok: true, action: 'waiting_idle', state: 'waiting_idle', reason: 'unsaved_draft_present', blockedMeta: st.blockedMeta };
        }

        const directAllowedForSwitch = isDirectGoogleInternalApiEnabled(ctx);
        const preReadiness = evaluateAutoSwitchCandidateReadiness(store.accounts, cfg, {
          activeEmail,
          nowMs,
          maxStaleMs: parseOptNum(ctx.candidateMaxStaleMs, 5 * 60 * 1000, 1),
          enforceMaxAge: false,
          assumeResetWhenExpired: true
        });
        const configuredNonSuspended = preReadiness.configuredEmails.filter(e => !preReadiness.suspendedEmails.includes(e));
        const candidateEmails = configuredNonSuspended
          .filter(e => store.accounts[e] && !store.accounts[e].authInvalid && store.accounts[e].credential?.refreshToken);

        if (ctx.productionAlertOnly === true) {
          st.state = 'alert_only';
          st.blockedReason = 'consumer_auto_switch_disabled';
          st.blockedMeta = {
            poolKey: trigPoolKey,
            windowKey: trigWindowKey,
            targets: activeTargets,
            triggeredTargets: triggeredTargetKeys,
            remPct,
            usedPct,
            thresholdPct: cfg.thresholdPct,
            candidateCount: candidateEmails.length,
            eligibleCount: preReadiness.switchableCount,
            reauthEmails: preReadiness.reauthEmails,
            missingWindowEmails: preReadiness.missingWindowEmails
          };
          logAutoSwitchDiag(store, 'alert_only', {
            poolKey: trigPoolKey,
            windowKey: trigWindowKey,
            targets: activeTargets,
            triggeredTargets: triggeredTargetKeys,
            remPct,
            thresholdPct: cfg.thresholdPct,
            candidateCount: candidateEmails.length,
            reason: 'consumer_auto_switch_disabled',
            ok: true,
            nowMs
          });
          saveStore(store);
          return {
            ok: true,
            action: 'alert_only',
            state: 'alert_only',
            reason: 'consumer_auto_switch_disabled',
            remainingPct: remPct,
            usedPct,
            triggeredTargets: triggeredTargetKeys,
            candidateCount: candidateEmails.length
          };
        }

        if (configuredNonSuspended.length === 0) {
          st.state = 'no_candidates';
          st.blockedReason = 'no_candidates_configured';
          st.blockedMeta = { poolKey: trigPoolKey, windowKey: trigWindowKey, targets: activeTargets, triggeredTargets: triggeredTargetKeys, candidateCount: 0, eligibleCount: 0 };
          logAutoSwitchDiag(store, 'no_candidates', { poolKey: trigPoolKey, windowKey: trigWindowKey, targets: activeTargets, triggeredTargets: triggeredTargetKeys, remPct, thresholdPct: cfg.thresholdPct, candidateCount: 0, reason: st.blockedReason, ok: false, nowMs });
          saveStore(store);
          return { ok: true, action: 'no_candidates', state: 'no_candidates', reason: 'no_candidates_configured' };
        }

        const initialRuleSig = buildAutoSwitchRuleSignature(cfg);
        const initialActiveSnapTs = extractSnapshotUpdatedAtMs(
          ctx.activeSnapshot ? null : store.accounts[activeEmail],
          activeSnapshot
        );
        const initialStoreActiveRec = store.accounts?.[activeEmail] || null;
        const initialStoreActiveSnapTs = extractSnapshotUpdatedAtMs(
          initialStoreActiveRec,
          initialStoreActiveRec?.quotaSnapshot
        );

        const maxStaleMs = parseOptNum(ctx.candidateMaxStaleMs, 5 * 60 * 1000, 1);
        const refreshWallStartMs = Date.now();
        let didAttemptCandidateRefresh = false;
        if (directAllowedForSwitch && ctx.skipCandidateRefresh !== true && (typeof customFetch === 'function' || ctx.allowLiveCandidateRefresh === true || !options.credentialStore)) {
          for (const ce of candidateEmails) {
            const curSnapStore = loadStore();
            const curSnapCfg = curSnapStore.autoSwitch || {};
            const curSnapActiveEmail = normalizeEmail(curSnapStore.activeAccountEmail || '');
            const curActiveChanged = Boolean(
              (curSnapActiveEmail !== initialStoreActiveEmail && curSnapActiveEmail !== activeEmail)
              || (initialStoreActiveEmail === activeEmail && curSnapActiveEmail !== activeEmail)
              || (switchCommitEpoch !== initialSwitchCommitEpoch)
            );
            if (!curSnapCfg.enabled || curActiveChanged) {
              break;
            }
            const cRec = curSnapStore.accounts[ce];
            if (!cRec || cRec.authInvalid) continue;
            const loopNowMs = resolveEvalNowMs(didAttemptCandidateRefresh ? (Date.now() - refreshWallStartMs) : 0);
            const updatedTs = extractSnapshotUpdatedAtMs(cRec, cRec.quotaSnapshot);
            const cAgeMs = Number.isFinite(updatedTs) ? (loopNowMs - updatedTs) : Infinity;
            const missingAnyTargetWindow = parsedTargets.some(tgt => !inspectPoolMetric(cRec.quotaSnapshot, tgt.poolKey, tgt.windowKey, { nowMs: loopNowMs }).ok);
            if (!cRec.quotaSnapshot || cRec.lastQuotaError || cAgeMs > maxStaleMs || missingAnyTargetWindow) {
              didAttemptCandidateRefresh = true;
              try {
                await requestCandidateQuotaRefresh(ce, {
                  nowMs: loopNowMs,
                  source: missingAnyTargetWindow ? 'autoswitch_missing_window_backfill' : 'autoswitch_candidate_refresh',
                  autoQuotaGate: ctx.autoQuotaGate,
                  directBackupAccountQuotaQueryEnabled: true
                });
              } catch { }
            }
          }
        }

        const postRefreshNowMs = resolveEvalNowMs(didAttemptCandidateRefresh ? (Date.now() - refreshWallStartMs) : 0);
        const latestStore = loadStore();
        const latestCfg = latestStore.autoSwitch || {};
        const latestRuleSig = buildAutoSwitchRuleSignature(latestCfg);
        if (!latestCfg.enabled) {
          debounceState.clear();
          if (latestStore.autoSwitchStatus && latestStore.autoSwitchStatus.state !== 'disabled') {
            latestStore.autoSwitchStatus = {
              ...(latestStore.autoSwitchStatus || {}),
              state: 'disabled',
              blockedReason: null,
              blockedMeta: null
            };
            saveStore(latestStore);
          }
          return { ok: true, action: 'noop', state: 'disabled', reason: 'auto_switch_disabled' };
        }
        const latestStoreActiveEmail = normalizeEmail(latestStore.activeAccountEmail || '');
        const activeAccountChangedDuringEval = Boolean(
          (latestStoreActiveEmail !== initialStoreActiveEmail && latestStoreActiveEmail !== activeEmail)
          || (initialStoreActiveEmail === activeEmail && latestStoreActiveEmail !== activeEmail)
          || (switchCommitEpoch !== initialSwitchCommitEpoch)
        );
        if (activeAccountChangedDuringEval) {
          debounceState.clear();
          latestStore.autoSwitchStatus = {
            ...(latestStore.autoSwitchStatus || {}),
            state: 'watching',
            blockedReason: null,
            blockedMeta: null
          };
          logAutoSwitchDiag(latestStore, 'active_account_changed_aborted', {
            fromEmail: activeEmail,
            activeAccountEmail: latestStoreActiveEmail || null,
            poolKey: latestCfg.poolKey,
            windowKey: latestCfg.windowKey,
            targets: latestCfg.targets,
            reason: 'active_account_changed_during_eval',
            ok: true,
            nowMs: postRefreshNowMs
          });
          saveStore(latestStore);
          return {
            ok: true,
            action: 'aborted_active_changed',
            state: 'watching',
            reason: 'active_account_changed_during_eval',
            fromEmail: activeEmail,
            activeAccountEmail: latestStoreActiveEmail || null
          };
        }
        if (latestRuleSig !== initialRuleSig) {
          debounceState.clear();
          latestStore.autoSwitchStatus = {
            ...(latestStore.autoSwitchStatus || {}),
            state: 'watching',
            blockedReason: null,
            blockedMeta: null
          };
          logAutoSwitchDiag(latestStore, 'rule_changed_aborted', { poolKey: latestCfg.poolKey, windowKey: latestCfg.windowKey, targets: latestCfg.targets, reason: 'rule_changed_during_eval', ok: true, nowMs: postRefreshNowMs });
          saveStore(latestStore);
          return { ok: true, action: 'waiting_idle', state: 'watching', reason: 'rule_changed_during_eval' };
        }
        const latestStatus = latestStore.autoSwitchStatus || (latestStore.autoSwitchStatus = {});
        const latestActiveTargets = normalizeAutoSwitchTargets(latestCfg.targets, latestCfg.poolKey, latestCfg.windowKey);
        const latestParsedTargets = latestActiveTargets.map(parseAutoSwitchTargetKey).filter(Boolean);
        const latestActiveAccountRec = latestStore.accounts?.[activeEmail] || null;
        const latestStoreActiveSnap = latestActiveAccountRec?.quotaSnapshot || null;
        const latestStoreActiveSnapTs = extractSnapshotUpdatedAtMs(latestActiveAccountRec, latestStoreActiveSnap);
        const storeActiveSnapAdvancedDuringEval = Boolean(
          latestStoreActiveSnap
          && Number.isFinite(latestStoreActiveSnapTs)
          && (!Number.isFinite(initialStoreActiveSnapTs) || latestStoreActiveSnapTs > initialStoreActiveSnapTs)
          && (!Number.isFinite(initialActiveSnapTs) || latestStoreActiveSnapTs > initialActiveSnapTs)
        );
        const latestActiveSnapshot = (!ctx.activeSnapshot && latestStoreActiveSnap)
          ? latestStoreActiveSnap
          : (storeActiveSnapAdvancedDuringEval ? latestStoreActiveSnap : activeSnapshot);
        const postTargetMetrics = [];
        const postTriggeredMetrics = [];
        for (const tgt of latestParsedTargets) {
          const m = inspectPoolMetric(latestActiveSnapshot, tgt.poolKey, tgt.windowKey, { nowMs: postRefreshNowMs });
          if (!m.ok && m.reason === 'target_window_reset_passed') {
            postTargetMetrics.push({
              targetKey: tgt.targetKey,
              poolKey: tgt.poolKey,
              windowKey: tgt.windowKey,
              poolTitle: tgt.poolKey,
              resetAtIso: null,
              assumedReset: true,
              ok: true,
              remPct: 100,
              usedPct: 0,
              displayRemPct: 100,
              displayUsedPct: 0,
              triggered: false
            });
            continue;
          }
          if (!m.ok) {
            postTargetMetrics.push({
              targetKey: tgt.targetKey,
              poolKey: tgt.poolKey,
              windowKey: tgt.windowKey,
              ok: false,
              reason: m.reason || 'target_pool_missing_in_snapshot',
              triggered: false
            });
            continue;
          }
          const tRem = m.pct;
          const tUsed = Number.isFinite(m.usedPct) ? m.usedPct : (100 - tRem);
          const isHit = latestCfg.metricMode === 'used_pct'
            ? (tUsed + AUTO_SWITCH_FLOAT_EPS >= latestCfg.thresholdPct)
            : (tRem - AUTO_SWITCH_FLOAT_EPS <= latestCfg.thresholdPct);
          const entry = {
            targetKey: tgt.targetKey,
            poolKey: tgt.poolKey,
            windowKey: tgt.windowKey,
            poolTitle: m.poolTitle || tgt.poolKey,
            resetAtIso: m.resetAtIso || null,
            assumedReset: Boolean(m.assumedReset),
            ok: true,
            remPct: tRem,
            usedPct: tUsed,
            displayRemPct: Math.round(tRem),
            displayUsedPct: Math.round(tUsed),
            triggered: isHit
          };
          postTargetMetrics.push(entry);
          if (isHit) postTriggeredMetrics.push(entry);
        }
        if (postTriggeredMetrics.length === 0) {
          debounceState.delete(dbKey);
          latestStatus.state = 'watching';
          latestStatus.blockedReason = null;
          latestStatus.blockedMeta = null;
          const postAvailableMetrics = postTargetMetrics.filter(m => m.ok);
          const recoveredByReset = postAvailableMetrics.some(m => m.assumedReset);
          const lowestPostMetric = postAvailableMetrics.length > 0
            ? postAvailableMetrics.reduce((a, b) => (b.remPct < a.remPct ? b : a), postAvailableMetrics[0])
            : null;
          const recoverReason = recoveredByReset
            ? 'active_window_reset_during_eval'
            : 'active_quota_recovered_during_eval';
          logAutoSwitchDiag(latestStore, 'recovered_during_eval_aborted', {
            poolKey: trigPoolKey,
            windowKey: trigWindowKey,
            targets: latestActiveTargets,
            reason: recoverReason,
            remainingPct: lowestPostMetric ? lowestPostMetric.remPct : null,
            thresholdPct: latestCfg.thresholdPct,
            ok: true,
            nowMs: postRefreshNowMs
          });
          saveStore(latestStore);
          return {
            ok: true,
            action: 'ok_above_threshold',
            state: 'watching',
            reason: recoverReason,
            remainingPct: lowestPostMetric ? lowestPostMetric.remPct : 100,
            usedPct: lowestPostMetric ? lowestPostMetric.usedPct : 0,
            targets: latestActiveTargets,
            targetMetrics: postTargetMetrics
          };
        }
        const postPrimaryTriggered = latestCfg.metricMode === 'used_pct'
          ? postTriggeredMetrics.reduce((a, b) => (b.usedPct > a.usedPct ? b : a), postTriggeredMetrics[0])
          : postTriggeredMetrics.reduce((a, b) => (b.remPct < a.remPct ? b : a), postTriggeredMetrics[0]);
        const postRemPct = postPrimaryTriggered.remPct;
        const postUsedPct = postPrimaryTriggered.usedPct;
        const postTriggeredTargetKeys = postTriggeredMetrics.map(m => m.targetKey);
        const postTrigPoolKey = postPrimaryTriggered.poolKey;
        const postTrigWindowKey = postPrimaryTriggered.windowKey;
        const postTrigPoolLabel = formatWebhookPoolLabel(postPrimaryTriggered);
        const postTrigResetAtIso = postPrimaryTriggered.resetAtIso || null;

        const postReadiness = evaluateAutoSwitchCandidateReadiness(latestStore.accounts, latestCfg, {
          activeEmail,
          nowMs: postRefreshNowMs,
          maxStaleMs,
          enforceMaxAge: directAllowedForSwitch,
          assumeResetWhenExpired: true
        });
        const eligible = postReadiness.eligible;

        if (!eligible.length) {
          const hasReauth = postReadiness.reauthEmails.length > 0;
          const hasMissingWin = postReadiness.missingWindowEmails.length > 0;
          let resolvedBlockedReason = 'all_candidates_insufficient_or_stale';
          if (hasReauth && hasMissingWin) {
            resolvedBlockedReason = 'candidates_reauth_and_missing_window';
          } else if (hasReauth && postReadiness.belowThresholdEmails.length === 0 && postReadiness.staleOrErrorEmails.length === 0) {
            resolvedBlockedReason = 'candidates_reauth_required';
          } else if (hasMissingWin) {
            resolvedBlockedReason = 'candidates_missing_window';
          } else if (hasReauth) {
            resolvedBlockedReason = 'candidates_reauth_required';
          }
          latestStatus.state = 'all_candidates_exhausted';
          latestStatus.blockedReason = resolvedBlockedReason;
          latestStatus.blockedMeta = {
            poolKey: postTrigPoolKey,
            windowKey: postTrigWindowKey,
            targets: latestActiveTargets,
            triggeredTargets: postTriggeredTargetKeys,
            candidateCount: postReadiness.nonSuspendedCount,
            eligibleCount: 0,
            reauthEmails: postReadiness.reauthEmails,
            missingWindowEmails: postReadiness.missingWindowEmails,
            staleOrErrorEmails: postReadiness.staleOrErrorEmails,
            belowThresholdEmails: postReadiness.belowThresholdEmails
          };
          logAutoSwitchDiag(latestStore, 'all_candidates_exhausted', {
            poolKey: postTrigPoolKey,
            windowKey: postTrigWindowKey,
            targets: latestActiveTargets,
            triggeredTargets: postTriggeredTargetKeys,
            remPct: postRemPct,
            thresholdPct: latestCfg.thresholdPct,
            candidateCount: postReadiness.nonSuspendedCount,
            eligibleCount: 0,
            reason: latestStatus.blockedReason,
            ok: false,
            nowMs: postRefreshNowMs
          });
          saveStore(latestStore);
          return {
            ok: true,
            action: 'all_candidates_exhausted',
            state: 'all_candidates_exhausted',
            reason: resolvedBlockedReason,
            triggeredTargets: postTriggeredTargetKeys,
            blockedMeta: latestStatus.blockedMeta
          };
        }

        if (latestCfg.strategy === 'highest_quota') {
          eligible.sort((a, b) => (b.minRemainingPct - a.minRemainingPct) || ((b.avgRemainingPct || 0) - (a.avgRemainingPct || 0)));
        }
    const chosen = eligible[0];
    const autoRestartEnabled = latestCfg.autoRestartClient !== false;

    if (ctx.requiresClientRestart && autoRestartEnabled && typeof ctx.restartClient !== 'function') {
      const blockedReasonCode = ctx.blockedRestartReason || 'client_restart_requires_idle_window';
      const blockedDesc = describeAutoSwitchRestartBlockedReason(blockedReasonCode, {
        openWindowCount: ctx.openWindowCount ?? null,
        hasComposerDraft: ctx.hasComposerDraft === true
      });
      latestStatus.state = 'waiting_idle';
      latestStatus.blockedReason = blockedReasonCode;
      latestStatus.blockedMeta = {
        poolKey: postTrigPoolKey,
        windowKey: postTrigWindowKey,
        targets: latestActiveTargets,
        triggeredTargets: postTriggeredTargetKeys,
        reason: blockedReasonCode,
        openWindowCount: ctx.openWindowCount ?? null,
        title: blockedDesc.title,
        guidance: blockedDesc.guidance,
        commandHint: blockedDesc.commandHint
      };
      logAutoSwitchDiag(latestStore, 'blocked_restart_guard', {
        poolKey: postTrigPoolKey,
        windowKey: postTrigWindowKey,
        targets: latestActiveTargets,
        triggeredTargets: postTriggeredTargetKeys,
        remPct: postRemPct,
        thresholdPct: latestCfg.thresholdPct,
        candidateCount: candidateEmails.length,
        eligibleCount: eligible.length,
        openWindowCount: ctx.openWindowCount ?? null,
        reason: blockedReasonCode,
        guidance: blockedDesc.guidance,
        commandHint: blockedDesc.commandHint,
        ok: false,
        nowMs: postRefreshNowMs
      });
      saveStore(latestStore);
      return { ok: true, action: 'blocked', state: 'waiting_idle', reason: blockedReasonCode, blockedMeta: latestStatus.blockedMeta };
    }

    const manualRestartOnlyByUserConfig = Boolean(ctx.requiresClientRestart && !autoRestartEnabled);
    latestStatus.state = 'switching';
    latestStatus.blockedReason = null;
    latestStatus.blockedMeta = null;
    logAutoSwitchDiag(latestStore, 'switching', { poolKey: postTrigPoolKey, windowKey: postTrigWindowKey, targets: latestActiveTargets, triggeredTargets: postTriggeredTargetKeys, remPct: postRemPct, thresholdPct: latestCfg.thresholdPct, candidateCount: candidateEmails.length, eligibleCount: eligible.length, autoRestartClient: autoRestartEnabled, nowMs: postRefreshNowMs }, 0);
    saveStore(latestStore);
    const switchContext = {
      poolKey: postTrigPoolKey,
      windowKey: postTrigWindowKey,
      targets: latestActiveTargets,
      triggeredTargets: postTriggeredTargetKeys,
      targetMetrics: postTargetMetrics,
      metricMode: latestCfg.metricMode,
      thresholdPct: latestCfg.thresholdPct,
      autoRestartClient: autoRestartEnabled,
      currentRemPct: postRemPct,
      currentUsedPct: postUsedPct,
      displayRemPct: Math.round(postRemPct),
      displayUsedPct: Math.round(postUsedPct),
      targetEmailMasked: maskEmail(chosen.email),
      initialRuleSig,
      noticeId: `as_${postRefreshNowMs}_${Math.random().toString(36).slice(2, 8)}`
    };
    const swRes = await (optsSwitchExecutor(ctx))(chosen.email, {
      trigger: 'auto_switch',
      restartClient: manualRestartOnlyByUserConfig ? undefined : ctx.restartClient,
      requiresClientRestart: Boolean(ctx.requiresClientRestart),
      allowManualRestartPending: manualRestartOnlyByUserConfig,
      manualRestartByUserConfig: manualRestartOnlyByUserConfig,
      blockedRestartReason: manualRestartOnlyByUserConfig ? 'auto_restart_disabled_by_user' : ctx.blockedRestartReason,
      preCommitCheck: ctx.preCommitCheck,
      onBeforeRestartNotice: manualRestartOnlyByUserConfig ? undefined : ctx.onBeforeRestartNotice,
      onAbortRestartNotice: manualRestartOnlyByUserConfig ? undefined : ctx.onAbortRestartNotice,
      preRestartNoticeDelayMs: manualRestartOnlyByUserConfig ? 0 : ctx.preRestartNoticeDelayMs,
      switchContext,
      nowMs: postRefreshNowMs,
      forceWhileBusy: !latestCfg.waitUntilIdle,
      restartLanguageServer: ctx.restartLanguageServer,
      skipTokenRefresh: ctx.skipTokenRefresh,
      assumeVerifiedInDryRun: ctx.assumeVerifiedInDryRun
    });

    const postStore = loadStore();
    if (!swRes.ok) {
      const swReason = String(swRes.reason || '').trim();
      const isTransientNonFatal = Boolean(
        swRes.deferred
        || swRes.busy
        || swRes.locked
        || swRes.cancelled
        || AUTO_SWITCH_TRANSIENT_SKIP_REASONS.has(swReason)
      );
      if (isTransientNonFatal) {
        const defReason = swReason || (
          swRes.cancelled
            ? 'user_cancelled_restart'
            : (swRes.locked ? 'switch_lock_busy' : (swRes.busy ? 'concurrent_in_flight' : 'pre_commit_deferred'))
        );
        const isWaitIdle = Boolean(
          swRes.deferred
          || defReason === 'generation_in_progress'
          || defReason === 'unsaved_draft_present'
          || defReason === 'pre_commit_deferred'
        );
        const nextState = defReason === 'restart_pending'
          ? (postStore.autoSwitchStatus?.state === 'restarting' ? 'restarting' : 'watching')
          : ((swRes.busy || swRes.locked || defReason === 'concurrent_in_flight' || defReason === 'switch_lock_busy')
            ? 'switching'
            : (isWaitIdle ? 'waiting_idle' : 'watching'));
        const defDesc = describeAutoSwitchRestartBlockedReason(defReason, { openWindowCount: ctx.openWindowCount ?? null });
        if (defReason !== 'restart_pending') {
          postStore.autoSwitchStatus = {
            ...(postStore.autoSwitchStatus || {}),
            state: nextState,
            blockedReason: (isWaitIdle || swRes.busy || swRes.locked) ? defReason : null,
            blockedMeta: {
              poolKey: postTrigPoolKey,
              windowKey: postTrigWindowKey,
              targets: latestActiveTargets,
              triggeredTargets: postTriggeredTargetKeys,
              openWindowCount: ctx.openWindowCount ?? null,
              title: defDesc.title,
              guidance: defDesc.guidance,
              commandHint: defDesc.commandHint
            },
            lastError: null
          };
          saveStore(postStore);
        }
        return {
          ok: true,
          action: isWaitIdle ? 'waiting_idle' : 'deferred_transient',
          state: nextState,
          reason: defReason,
          deferred: true,
          busy: Boolean(swRes.busy),
          locked: Boolean(swRes.locked),
          cancelled: Boolean(swRes.cancelled),
          blockedMeta: postStore.autoSwitchStatus?.blockedMeta || null
        };
      }
      postStore.autoSwitch.enabled = false;
      postStore.autoSwitchStatus = {
        ...(postStore.autoSwitchStatus || {}),
        state: 'error',
        blockedReason: null,
        blockedMeta: null,
        lastError: swRes.error || '自动切号失败，已停止自动切换保护账号状态',
        lastResult: { ok: false, toEmail: chosen.email, atMs: postRefreshNowMs, error: swRes.error }
      };
      logAutoSwitchDiag(postStore, 'switch_failed_halted', { poolKey: postTrigPoolKey, windowKey: postTrigWindowKey, targets: latestActiveTargets, triggeredTargets: postTriggeredTargetKeys, reason: swRes.reason || 'switch_failed', error: swRes.error, ok: false, nowMs: postRefreshNowMs }, 0);
      saveStore(postStore);
      const failHookPromise = dispatchAutoSwitchWebhook({
        event: 'switch_failed',
        fromAccount: activeEmail,
        toAccount: chosen.email,
        poolLabel: postTrigPoolLabel,
        remainingPct: postRemPct,
        resetAtIso: postTrigResetAtIso,
        reason: swRes.error || swRes.reason || 'switch_failed',
        nowMs: postRefreshNowMs
      }, ctx);
      if (ctx._awaitWebhookForTest === true) {
        await failHookPromise;
      }
      return { ok: false, action: 'switch_failed_halted', targetEmail: chosen.email, error: swRes.error };
    }

    if (swRes.restartPending) {
      debounceState.clear();
      const diagEvent = swRes.autoRestartDisabledByUser ? 'manual_restart_required' : 'restart_pending';
      logAutoSwitchDiag(postStore, diagEvent, { poolKey: postTrigPoolKey, windowKey: postTrigWindowKey, targets: latestActiveTargets, triggeredTargets: postTriggeredTargetKeys, autoRestartDisabledByUser: Boolean(swRes.autoRestartDisabledByUser), nowMs: postRefreshNowMs }, 0);
      const pendingOkHookPromise = dispatchAutoSwitchWebhook({
        event: 'switch_succeeded',
        fromAccount: activeEmail,
        toAccount: chosen.email,
        poolLabel: postTrigPoolLabel,
        remainingPct: postRemPct,
        resetAtIso: postTrigResetAtIso,
        reason: swRes.autoRestartDisabledByUser ? 'pending_manual_restart' : 'restarting_client',
        nowMs: postRefreshNowMs
      }, ctx);
      if (ctx._awaitWebhookForTest === true) {
        await pendingOkHookPromise;
      }
      return {
        ok: true,
        action: swRes.autoRestartDisabledByUser ? 'manual_restart_required' : 'restart_pending',
        state: swRes.autoRestartDisabledByUser ? 'manual_restart_required' : 'restarting',
        reason: swRes.autoRestartDisabledByUser ? 'auto_restart_disabled_by_user' : undefined,
        fromEmail: activeEmail,
        toEmail: chosen.email,
        triggeredTargets: postTriggeredTargetKeys,
        switchResult: swRes
      };
    }

    postStore.autoSwitchStatus = {
      ...(postStore.autoSwitchStatus || {}),
      state: 'cooldown',
      lastSwitchAtMs: postStore.autoSwitchStatus?.lastSwitchAtMs || postRefreshNowMs,
      lastError: null,
      blockedReason: null,
      blockedMeta: null
    };
    logAutoSwitchDiag(postStore, 'switched', { poolKey: postTrigPoolKey, windowKey: postTrigWindowKey, targets: latestActiveTargets, triggeredTargets: postTriggeredTargetKeys, nowMs: postRefreshNowMs }, 0);
    saveStore(postStore);
    debounceState.clear();
    const okHookPromise = dispatchAutoSwitchWebhook({
      event: 'switch_succeeded',
      fromAccount: activeEmail,
      toAccount: chosen.email,
      poolLabel: postTrigPoolLabel,
      remainingPct: postRemPct,
      resetAtIso: postTrigResetAtIso,
      reason: 'switched',
      nowMs: postRefreshNowMs
    }, ctx);
    if (ctx._awaitWebhookForTest === true) {
      await okHookPromise;
    }
    return { ok: true, action: 'switched', fromEmail: activeEmail, toEmail: chosen.email, targetRemainingPct: chosen.remainingPct, triggeredTargets: postTriggeredTargetKeys, state: 'cooldown', switchResult: swRes };
    })();
    const trackedEval = runAutoSwitchEval.finally(() => {
      if (inFlightAutoSwitchEval === trackedEval) {
        inFlightAutoSwitchEval = null;
      }
    });
    inFlightAutoSwitchEval = trackedEval;
    return trackedEval;
  }

  function optsSwitchExecutor(ctx) {
    return typeof ctx.switchFn === 'function' ? ctx.switchFn : switchActiveAccount;
  }

  function ackAutoSwitchNotice(noticeId = null) {
    const store = loadStore();
    if (!store.autoSwitchStatus || typeof store.autoSwitchStatus !== 'object') {
      store.autoSwitchStatus = { state: store.autoSwitch?.enabled ? 'watching' : 'disabled', consumedNoticeIds: [] };
    }
    const existing = normalizeConsumedNoticeIds(store.autoSwitchStatus.consumedNoticeIds);
    const lr = store.autoSwitchStatus.lastResult || null;
    const explicit = typeof noticeId === 'string' ? noticeId.trim() : '';
    const fallbackKey = resolveAutoSwitchNoticeKey(lr);
    const targetId = explicit || fallbackKey;
    if (!targetId) {
      return { ok: true, consumed: false, noticeId: null, consumedNoticeIds: existing };
    }
    const nextList = normalizeConsumedNoticeIds([...existing, targetId]);
    store.autoSwitchStatus.consumedNoticeIds = nextList;
    if (lr && typeof lr === 'object') {
      const lrKey = resolveAutoSwitchNoticeKey(lr);
      if (lrKey === targetId || !lr.noticeId) {
        lr.noticeConsumedAtMs = lr.noticeConsumedAtMs || Date.now();
      }
    }
    saveStore(store);
    return { ok: true, consumed: true, noticeId: targetId, consumedNoticeIds: nextList };
  }

  function getOverviewState(opts = {}) {
    const effectiveNowMs = resolveAcctNowMs(opts?.nowMs, nowFn);
    const currentFilesSig = readOverviewFilesStatSig();
    if (overviewCache && overviewCache.filesSig !== currentFilesSig) {
      bumpMutationEpoch();
    }
    const bypassCache = Boolean(opts && (opts.bypassCache === true || opts.force === true));
    const currentSwitchInProgress = isSwitchLockActive();
    const currentHostPid = resolveHostPidSafe();
    if (
      !bypassCache
      && overviewCache
      && overviewCache.epoch === mutationEpoch
      && overviewCache.filesSig === currentFilesSig
      && overviewCache.switchInProgress === currentSwitchInProgress
      && overviewCache.hostPid === currentHostPid
      && !overviewCache.hasPendingRestart
      && effectiveNowMs >= overviewCache.cachedAtNowMs
      && (effectiveNowMs - overviewCache.cachedAtNowMs) < OVERVIEW_CACHE_TTL_MS
      && effectiveNowMs < overviewCache.nextResetBoundaryMs
    ) {
      overviewCacheStats.hits += 1;
      return cloneOverviewState(overviewCache.value);
    }

    overviewCacheStats.misses += 1;
    const store = loadStore();
    const rawAutoSwitchStatus = store.autoSwitchStatus || {};
    let rawLastResult = rawAutoSwitchStatus.lastResult || null;
    if (rawLastResult?.restartPending && rawLastResult?.verifiedEffective !== true && rawLastResult?.toEmail) {
      const targetNorm = normalizeEmail(rawLastResult.toEmail);
      const activeNorm = normalizeEmail(store.activeAccountEmail || '');
      const currentHostPid = resolveHostPidSafe();
      const pendingHostPid = Number.isInteger(Number(rawLastResult.hostPid)) && Number(rawLastResult.hostPid) > 0 ? Number(rawLastResult.hostPid) : null;
      const hostPidChanged = Boolean(pendingHostPid && currentHostPid && pendingHostPid !== currentHostPid);
      const processChanged = Boolean(rawLastResult.pid && rawLastResult.pid !== process.pid);
      const restartObserved = hostPidChanged || processChanged;
      const elapsedMs = effectiveNowMs - Number(rawLastResult.atMs || 0);
      if (restartObserved && targetNorm && activeNorm === targetNorm) {
        const maskedTarget = maskEmail(targetNorm);
        store.autoSwitchStatus = {
          ...rawAutoSwitchStatus,
          state: store.autoSwitch?.enabled ? 'cooldown' : 'disabled',
          lastSwitchAtMs: effectiveNowMs,
          blockedReason: null,
          blockedMeta: null,
          lastError: null,
          lastResult: {
            ...rawLastResult,
            restartPending: false,
            manualRestartRequired: false,
            ok: true,
            verifiedEffective: true,
            verifiedAtMs: effectiveNowMs,
            targetEmailMasked: maskedTarget,
            message: `已切换至 ${maskedTarget}，重启后已核验生效.`
          }
        };
        saveStore(store);
        rawLastResult = store.autoSwitchStatus.lastResult;
      } else if (restartObserved && activeNorm && activeNorm !== targetNorm && elapsedMs >= 20000) {
        const staleMsg = `客户端已完成重启但当前仍为 ${maskEmail(activeNorm)}，已自动清除过期的待重启标记.`;
        store.autoSwitchStatus = {
          ...rawAutoSwitchStatus,
          state: store.autoSwitch?.enabled ? 'watching' : 'disabled',
          blockedReason: null,
          blockedMeta: null,
          lastError: staleMsg,
          lastResult: {
            ...rawLastResult,
            restartPending: false,
            manualRestartRequired: false,
            ok: false,
            verifiedEffective: false,
            observedEmail: activeNorm,
            staleClearedAtMs: effectiveNowMs,
            error: staleMsg
          }
        };
        recordDiag(store, {
          at: new Date(effectiveNowMs).toISOString(),
          action: 'account_switch',
          stage: 'stale_restart_pending_cleared',
          errorCode: 'host_restarted_with_other_account',
          ok: false,
          message: staleMsg
        });
        saveStore(store);
        rawLastResult = store.autoSwitchStatus.lastResult;
      }
    }
    const latestAutoSwitchStatus = store.autoSwitchStatus || rawAutoSwitchStatus;
    const pendingRestartTargetEmail = (rawLastResult?.restartPending && rawLastResult?.verifiedEffective !== true && rawLastResult?.toEmail)
      ? normalizeEmail(rawLastResult.toEmail)
      : null;
    const pendingManualRestart = Boolean(pendingRestartTargetEmail && rawLastResult?.manualRestartRequired);
    const effectiveActiveEmail = (
      pendingRestartTargetEmail
      && store.activeAccountEmail
      && normalizeEmail(store.activeAccountEmail) === pendingRestartTargetEmail
    )
      ? (normalizeEmail(rawLastResult?.fromEmail || '') || null)
      : (store.activeAccountEmail || null);
    const viewMeta = { pendingRestartTargetEmail, pendingManualRestart };
    const list = Object.values(store.accounts || {}).map(rec => sanitizeAccountForView(rec, effectiveActiveEmail, viewMeta));
    list.sort((a, b) => (b.isActive ? 1 : 0) - (a.isActive ? 1 : 0) || (b.pendingRestartTarget ? 1 : 0) - (a.pendingRestartTarget ? 1 : 0) || String(a.email).localeCompare(String(b.email)));
    const accountSessions = (store.accountSessions || []).map(s => ({
      email: s.email,
      accountScopeKey: s.accountScopeKey || buildAccountScopeKey(s.email),
      source: s.source || 'desktop',
      startAtMs: s.startAtMs,
      lastVerifiedAtMs: s.lastVerifiedAtMs,
      endAtMs: s.endAtMs ?? null,
      evidence: s.evidence || 'unknown'
    }));
    const effectiveTargets = normalizeAutoSwitchTargets(store.autoSwitch?.targets, store.autoSwitch?.poolKey, store.autoSwitch?.windowKey);
    const hasValidTargets = effectiveTargets.length > 0;
    const consumedNoticeIds = normalizeConsumedNoticeIds(latestAutoSwitchStatus.consumedNoticeIds);
    let normalizedLastResult = rawLastResult;
    if (normalizedLastResult && typeof normalizedLastResult === 'object') {
      const hasExplicitNoticeId = Boolean(
        typeof normalizedLastResult.noticeId === 'string' && normalizedLastResult.noticeId.trim()
      );
      const noticeKey = resolveAutoSwitchNoticeKey(normalizedLastResult);
      const isLegacyHistorical = Boolean(
        normalizedLastResult.trigger === 'auto_switch' &&
        normalizedLastResult.ok === true &&
        normalizedLastResult.verifiedEffective === true &&
        !hasExplicitNoticeId
      );
      const noticeConsumed = Boolean(
        normalizedLastResult.noticeConsumedAtMs ||
        isLegacyHistorical ||
        (noticeKey && consumedNoticeIds.includes(noticeKey))
      );
      normalizedLastResult = {
        ...normalizedLastResult,
        isLegacyNotice: isLegacyHistorical,
        noticeConsumed
      };
    }
    const isLegacyBlocked = !hasValidTargets && Boolean(store.autoSwitch?.enabled)
      && !['error', 'switching', 'restarting', 'manual_restart_required'].includes(latestAutoSwitchStatus.state);
    const effectiveAutoSwitchStatus = {
      ...latestAutoSwitchStatus,
      consumedNoticeIds,
      lastResult: normalizedLastResult,
      needsRuleMigration: !hasValidTargets,
      validTargetKey: hasValidTargets ? effectiveTargets[0] : '',
      validTargetKeys: effectiveTargets,
      ...(isLegacyBlocked ? {
        state: 'blocked_legacy_rule',
        blockedReason: 'legacy_rule_needs_migration',
        blockedMeta: { poolKey: store.autoSwitch?.poolKey || '', windowKey: store.autoSwitch?.windowKey || '', targets: effectiveTargets }
      } : {})
    };
    const readiness = evaluateAutoSwitchCandidateReadiness(store.accounts, store.autoSwitch || {}, {
      activeEmail: store.activeAccountEmail || '',
      nowMs: effectiveNowMs,
      enforceMaxAge: false,
      assumeResetWhenExpired: true
    });
    const prevMetaTargets = Array.isArray(effectiveAutoSwitchStatus.blockedMeta?.targets)
      ? effectiveAutoSwitchStatus.blockedMeta.targets
      : (effectiveAutoSwitchStatus.blockedMeta?.poolKey && effectiveAutoSwitchStatus.blockedMeta?.windowKey
        ? [`${effectiveAutoSwitchStatus.blockedMeta.poolKey}:${effectiveAutoSwitchStatus.blockedMeta.windowKey}`]
        : []);
    const isBlockedWithZeroEligible = effectiveAutoSwitchStatus.state === 'all_candidates_exhausted'
      && effectiveAutoSwitchStatus.blockedMeta?.eligibleCount === 0
      && JSON.stringify(prevMetaTargets) === JSON.stringify(effectiveTargets);
    const autoSwitchReadiness = {
      poolKey: readiness.poolKey,
      windowKey: readiness.windowKey,
      targets: readiness.targets,
      configuredCount: readiness.configuredCount,
      switchableCount: isBlockedWithZeroEligible ? 0 : readiness.switchableCount,
      eligibleEmails: isBlockedWithZeroEligible ? [] : readiness.eligible.map(e => e.email),
      reauthEmails: readiness.reauthEmails,
      missingWindowEmails: readiness.missingWindowEmails,
      staleOrErrorEmails: readiness.staleOrErrorEmails,
      belowThresholdEmails: readiness.belowThresholdEmails,
      suspendedEmails: readiness.suspendedEmails
    };
    const overviewResult = {
      ok: true,
      activeAccountEmail: effectiveActiveEmail,
      activeAccountScopeKey: effectiveActiveEmail ? buildAccountScopeKey(effectiveActiveEmail) : null,
      pendingRestartTargetEmail: pendingRestartTargetEmail || null,
      pendingManualRestart,
      switchInProgress: isSwitchLockActive(),
      accounts: list,
      accountSessions,
      diagnosticsPath: path.join(stateDir, 'oauth_diagnostics.jsonl'),
      lastDiagnostics: (store.lastDiagnostics || []).slice(-10),
      autoSwitch: store.autoSwitch,
      autoSwitchStatus: effectiveAutoSwitchStatus,
      autoSwitchReadiness,
      webhookNotification: (() => {
        try {
          return require('./meter-collector').getPluginSettings(pluginSettingsDir).webhookNotification;
        } catch {
          try {
            return require('./meter-collector').loadWebhookModuleSafe().toPublicWebhookConfig(null);
          } catch {
            return {
              enabled: false,
              provider: 'generic',
              url: '',
              maskedUrl: '',
              hasUrl: false,
              telegramChatId: '',
              events: {
                switchSucceeded: true,
                switchFailed: true,
                quotaLow: true
              }
            };
          }
        }
      })(),
      keepalive: store.keepalive,
      keepaliveState: store.keepaliveState,
      quotaIntervals: (store.quotaIntervals || []).slice().reverse(),
      sourceCapabilities: SOURCE_ATTRIBUTION_CAPABILITIES,
      protocolEvidence: ELV52_PROTOCOL_EVIDENCE
    };
    if (!pendingRestartTargetEmail) {
      const postFilesSig = readOverviewFilesStatSig();
      overviewCache = {
        epoch: mutationEpoch,
        filesSig: postFilesSig,
        cachedAtNowMs: effectiveNowMs,
        switchInProgress: overviewResult.switchInProgress,
        hostPid: currentHostPid,
        hasPendingRestart: false,
        nextResetBoundaryMs: computeNextResetBoundaryMs(list, effectiveNowMs),
        value: overviewResult
      };
    } else {
      overviewCache = null;
    }
    return cloneOverviewState(overviewResult);
  }

  async function hydrateMissingAvatars(opts = {}) {
    const nowMs = Date.now();
    const allowRemoteFetch = opts.allowRemoteFetch === true;
    if (!opts.force && avatarHydratePromise) return avatarHydratePromise;
    if (!opts.force && lastAvatarHydrateAtMs && (nowMs - lastAvatarHydrateAtMs) < 5 * 60 * 1000) {
      return { ok: true, skipped: true, updated: 0 };
    }
    const maxCount = Math.max(1, Math.min(12, Number(opts.limit) || 6));
    const run = async () => {
      lastAvatarHydrateAtMs = Date.now();
      const store = loadStore();
      const all = Object.values(store.accounts || {}).filter(Boolean);
      const remoteTargets = [];
      const seenEmails = new Set();
      for (const rec of all) {
        if (remoteTargets.length >= maxCount) break;
        const clean = normalizeEmail(rec.email);
        if (!clean || seenEmails.has(clean)) continue;
        seenEmails.add(clean);
        if (readCachedAvatarDataUri(clean)) continue;
        if (isSafeDataImageUri(rec.profilePictureUrl)) {
          writeCachedAvatarDataUri(clean, rec.profilePictureUrl);
          continue;
        }
        if (!allowRemoteFetch) continue;
        const picCandidate = (typeof rec.profilePictureUrl === 'string' && /^https?:\/\//i.test(rec.profilePictureUrl))
          ? rec.profilePictureUrl.trim()
          : '';
        if (!picCandidate || !isAllowedAvatarFetchUrl(picCandidate)) continue;
        remoteTargets.push({ clean, picCandidate });
      }
      let updated = 0;
      const tried = remoteTargets.length;
      if (tried > 0) {
        const avatarConcurrency = Number(opts.concurrency);
        await runBoundedWorkerPool(
          remoteTargets,
          async ({ clean, picCandidate }) => {
            const cached = await resolveAndCacheAvatar(clean, picCandidate);
            if (cached) {
              const freshStore = loadStore();
              if (freshStore.accounts[clean]) {
                freshStore.accounts[clean].profilePictureUrl = cached;
                saveStore(freshStore);
              }
              updated += 1;
            }
          },
          {
            concurrency: Number.isFinite(avatarConcurrency) && avatarConcurrency >= 1
              ? avatarConcurrency
              : DEFAULT_ACCOUNT_REFRESH_CONCURRENCY
          }
        );
      }
      return { ok: true, updated, tried, remoteFetchAllowed: allowRemoteFetch };
    };
    avatarHydratePromise = run().finally(() => { avatarHydratePromise = null; });
    return avatarHydratePromise;
  }

  function getWebhookConfig() {
    const collectorMod = require('./meter-collector');
    return {
      ok: true,
      webhookNotification: collectorMod.getPluginSettings(pluginSettingsDir).webhookNotification
    };
  }

  function updateWebhookConfig(nextConfig = {}) {
    const collectorMod = require('./meter-collector');
    const saved = collectorMod.savePluginSettings({ webhookNotification: nextConfig }, pluginSettingsDir);
    if (!saved.ok) {
      return {
        ok: false,
        code: saved.code || 'invalid_webhook',
        error: saved.error || 'Webhook 配置保存失败'
      };
    }
    bumpMutationEpoch();
    return {
      ok: true,
      webhookNotification: collectorMod.getPluginSettings(pluginSettingsDir).webhookNotification
    };
  }

  async function testWebhookNotification(draftConfig = null, sendOpts = {}) {
    const collectorMod = require('./meter-collector');
    const webhookMod = collectorMod.loadWebhookModuleSafe();
    const rawExisting = collectorMod.loadRawWebhookNotificationConfig(pluginSettingsDir);
    const incoming = (draftConfig && typeof draftConfig === 'object' && !Array.isArray(draftConfig))
      ? { ...draftConfig, enabled: true }
      : { enabled: true };
    const merged = webhookMod.mergeWebhookConfigWithExisting(incoming, rawExisting);
    if (!merged.ok) {
      return { ok: false, code: merged.code || 'invalid_webhook', error: merged.error || 'Webhook 地址无效' };
    }
    const store = loadStore();
    const activeEmail = normalizeEmail(store.activeAccountEmail || '');
    const parsedTimeoutMs = parseAcctFiniteNum(sendOpts.timeoutMs);
    const testRes = await webhookMod.sendWebhookNotification(merged.config, {
      event: 'test_ping',
      fromAccount: activeEmail || null,
      nowMs: nowFn()
    }, {
      maxRetries: 0,
      timeoutMs: (parsedTimeoutMs !== null && parsedTimeoutMs > 0) ? parsedTimeoutMs : 5000
    });
    return {
      ok: Boolean(testRes.ok),
      code: testRes.ok ? null : (testRes.code || testRes.errorCode || 'network_error'),
      errorCode: testRes.ok ? null : (testRes.errorCode || testRes.code || 'network_error'),
      statusCode: testRes.statusCode || 0,
      durationMs: testRes.durationMs || 0,
      provider: testRes.provider || merged.config.provider,
      error: testRes.error || null
    };
  }

  function updateAccountNote(email, patch = {}) {
    const cleanEmail = normalizeEmail(email);
    const store = loadStore();
    if (!cleanEmail || !store.accounts[cleanEmail]) {
      return { ok: false, error: 'Account not found' };
    }
    const rec = store.accounts[cleanEmail];
    const safePatch = (patch && typeof patch === 'object') ? patch : {};
    rec.note = sanitizeAccountNoteText(safePatch.note !== undefined ? safePatch.note : rec.note);
    rec.noteTag = sanitizeAccountNoteTag(safePatch.noteTag !== undefined ? safePatch.noteTag : rec.noteTag);
    rec.noteUpdatedAtMs = Date.now();
    saveStore(store);
    return {
      ok: true,
      email: cleanEmail,
      note: rec.note,
      noteTag: rec.noteTag,
      account: sanitizeAccountForView(rec, store.activeAccountEmail)
    };
  }

  return {
    getPaths: () => ({
      storePath,
      switchLockPath,
      keepaliveLockPath,
      avatarsDir,
      ...(typeof credStore?.getPaths === 'function' ? credStore.getPaths() : {})
    }),
    loadStore,
    saveStore,
    getOverviewState,
    getOverviewCacheStats: () => ({
      hits: overviewCacheStats.hits,
      misses: overviewCacheStats.misses,
      mutationEpoch,
      cached: Boolean(overviewCache)
    }),
    hydrateMissingAvatars,
    ackAutoSwitchNotice,
    detectCurrentActiveAccount,
    importFromCurrentClient,
    listAntigravityToolsAccounts,
    importFromAntigravityTools,
    importFromCockpitBackupJson,
    startOAuthLogin,
    cancelOAuthLogin,
    addAccountWithCredential,
    updateAccountNote,
    removeAccount,
    ensureFreshTokenForAccount,
    refreshAccountQuota,
    getAccountRefreshStatus,
    syncActiveHostQuotaSnapshot,
    markAccountSuspended,
    switchActiveAccount,
    inspectPoolMetric,
    evaluateAutoSwitchCandidateReadiness,
    updateAutoSwitchConfig,
    evaluateAutoSwitch,
    getWebhookConfig,
    updateWebhookConfig,
    testWebhookNotification,
    updateKeepaliveConfig,
    stopKeepalive,
    evaluateKeepaliveTick,
    recordQuotaComparisonSample,
    rebuildQuotaIntervalsFromHistory,
    getSwitchCommitEpoch: () => switchCommitEpoch,
    isSwitchInFlight: isSwitchLockActive
  };
}

const DEFAULT_SWITCH_VERIFY_TIMEOUT_MS = 20000;

function defaultIsPidAlive(pid) {
  const num = Number(pid);
  if (!Number.isInteger(num) || num <= 0) return false;
  try {
    process.kill(num, 0);
    return true;
  } catch (e) {
    return e?.code === 'EPERM';
  }
}

function discoverDaemonHubOrigins(opts = {}) {
  try {
    const { discoverLiveDaemonHubs } = require('./local-api');
    const hubs = discoverLiveDaemonHubs({
      ...opts,
      allowDaemonFallback: true,
      isPidAlive: typeof opts.isPidAlive === 'function' ? opts.isPidAlive : defaultIsPidAlive
    });
    return hubs
      .filter(h => h && (h.httpsOrigin || h.httpOrigin || h.origin))
      .map(h => ({
        origin: h.httpsOrigin || h.httpOrigin || h.origin,
        httpsPort: h.httpsPort || h.httpPort || null,
        csrfToken: h.csrfToken,
        pid: h.pid,
        filePath: h.filePath || null,
        mtimeMs: h.mtimeMs
      }));
  } catch {
    return [];
  }
}

function requestGetUserStatusDirect(origin, csrfToken, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    try {
      const targetUrl = new URL('/exa.language_server_pb.LanguageServerService/GetUserStatus', origin);
      const client = targetUrl.protocol === 'https:' ? https : http;
      const bodyStr = '{}';
      const req = client.request(
        targetUrl,
        {
          agent: false,
          rejectUnauthorized: false,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': String(Buffer.byteLength(bodyStr)),
            'Connect-Protocol-Version': '1',
            ...(csrfToken ? { 'x-codeium-csrf-token': csrfToken } : {})
          }
        },
        (res) => {
          const chunks = [];
          res.on('data', c => chunks.push(c));
          res.on('end', () => {
            const raw = Buffer.concat(chunks).toString('utf8');
            if ((res.statusCode || 0) >= 400) {
              return reject(new Error(`GetUserStatus HTTP ${res.statusCode}`));
            }
            try {
              const parsed = JSON.parse(raw || '{}');
              resolve({
                email: parsed?.userStatus?.email || '',
                userStatus: parsed?.userStatus || null
              });
            } catch (err) {
              reject(err);
            }
          });
        }
      );
      req.setTimeout(Number(timeoutMs) || 4000, () => {
        req.destroy(new Error('GetUserStatus 请求超时'));
      });
      req.on('error', reject);
      req.end(bodyStr);
    } catch (e) {
      reject(e);
    }
  });
}

let sharedAccountsMgr = null;
let sharedMgrStateDir = null;
const sharedMgrRuntime = {
  currentOrigin: '',
  getLiveOrigins: null,
  localApi: null,
  daemonDir: undefined,
  homeDir: undefined,
  isPidAlive: undefined,
  directRequestFn: null,
  resolveCsrfToken: null,
  resolveCsrfTokenOrigin: '',
  authOrigin: '',
  sessionFetch: null,
  getCapturedCsrfToken: null,
  refreshCapturedCsrfToken: null,
  onCapturedCsrfRejected: null,
  rendererRpcFetcher: null,
  isRemoteSender: false,
  allowDaemonFallback: undefined,
  allowHostOriginFallback: false,
  authByOrigin: new Map(),
  getHostProcessPid: null,
  executionMode: null
};

function getSharedAccountsManager(opts = {}) {
  const applyRuntimeOpts = (targetRuntime, srcOpts) => {
    if (!(targetRuntime.authByOrigin instanceof Map)) {
      targetRuntime.authByOrigin = new Map();
    }
    const preserveAuthHooks = srcOpts.preserveAuthHooks === true;
    const hasExplicitOrigin = Boolean(srcOpts.origin && typeof srcOpts.origin === 'string' && srcOpts.origin.trim());
    const hasExplicitAuthConfig = Boolean(
      srcOpts.isRemoteSender !== undefined ||
      srcOpts.allowDaemonFallback !== undefined ||
      srcOpts.allowHostOriginFallback !== undefined ||
      typeof srcOpts.sessionFetch === 'function' ||
      typeof srcOpts.getCapturedCsrfToken === 'function' ||
      typeof srcOpts.refreshCapturedCsrfToken === 'function' ||
      typeof srcOpts.onCapturedCsrfRejected === 'function' ||
      typeof srcOpts.rendererRpcFetcher === 'function' ||
      typeof srcOpts.resolveCsrfToken === 'function'
    );
    if (!preserveAuthHooks) {
      if (hasExplicitOrigin) {
        const cleanOrigin = srcOpts.origin.trim();
        targetRuntime.currentOrigin = cleanOrigin;
        targetRuntime.authOrigin = cleanOrigin;
        const bucket = hasExplicitAuthConfig
          ? {
              sessionFetch: typeof srcOpts.sessionFetch === 'function' ? srcOpts.sessionFetch : null,
              getCapturedCsrfToken: typeof srcOpts.getCapturedCsrfToken === 'function' ? srcOpts.getCapturedCsrfToken : null,
              refreshCapturedCsrfToken: typeof srcOpts.refreshCapturedCsrfToken === 'function' ? srcOpts.refreshCapturedCsrfToken : null,
              onCapturedCsrfRejected: typeof srcOpts.onCapturedCsrfRejected === 'function' ? srcOpts.onCapturedCsrfRejected : null,
              rendererRpcFetcher: typeof srcOpts.rendererRpcFetcher === 'function' ? srcOpts.rendererRpcFetcher : null,
              resolveCsrfToken: typeof srcOpts.resolveCsrfToken === 'function' ? srcOpts.resolveCsrfToken : null,
              isRemoteSender: srcOpts.isRemoteSender === true,
              allowDaemonFallback: srcOpts.allowDaemonFallback,
              allowHostOriginFallback: srcOpts.allowHostOriginFallback === true
            }
          : (targetRuntime.authByOrigin.get(cleanOrigin) || {
              sessionFetch: null,
              getCapturedCsrfToken: null,
              refreshCapturedCsrfToken: null,
              onCapturedCsrfRejected: null,
              rendererRpcFetcher: null,
              resolveCsrfToken: null,
              isRemoteSender: false,
              allowDaemonFallback: undefined,
              allowHostOriginFallback: false
            });
        if (hasExplicitAuthConfig) {
          targetRuntime.authByOrigin.delete(cleanOrigin);
          targetRuntime.authByOrigin.set(cleanOrigin, bucket);
          while (targetRuntime.authByOrigin.size > 32) {
            const oldestKey = targetRuntime.authByOrigin.keys().next().value;
            targetRuntime.authByOrigin.delete(oldestKey);
          }
        }
        targetRuntime.sessionFetch = bucket.sessionFetch;
        targetRuntime.getCapturedCsrfToken = bucket.getCapturedCsrfToken;
        targetRuntime.refreshCapturedCsrfToken = bucket.refreshCapturedCsrfToken;
        targetRuntime.onCapturedCsrfRejected = bucket.onCapturedCsrfRejected;
        targetRuntime.rendererRpcFetcher = bucket.rendererRpcFetcher;
        targetRuntime.resolveCsrfToken = bucket.resolveCsrfToken;
        targetRuntime.resolveCsrfTokenOrigin = bucket.resolveCsrfToken ? cleanOrigin : '';
        targetRuntime.isRemoteSender = bucket.isRemoteSender;
        targetRuntime.allowDaemonFallback = bucket.allowDaemonFallback;
        targetRuntime.allowHostOriginFallback = bucket.allowHostOriginFallback;
      } else {
        if (typeof srcOpts.sessionFetch === 'function') targetRuntime.sessionFetch = srcOpts.sessionFetch;
        if (typeof srcOpts.getCapturedCsrfToken === 'function') targetRuntime.getCapturedCsrfToken = srcOpts.getCapturedCsrfToken;
        if (typeof srcOpts.refreshCapturedCsrfToken === 'function') targetRuntime.refreshCapturedCsrfToken = srcOpts.refreshCapturedCsrfToken;
        if (typeof srcOpts.onCapturedCsrfRejected === 'function') targetRuntime.onCapturedCsrfRejected = srcOpts.onCapturedCsrfRejected;
        if (typeof srcOpts.rendererRpcFetcher === 'function') targetRuntime.rendererRpcFetcher = srcOpts.rendererRpcFetcher;
        if (typeof srcOpts.resolveCsrfToken === 'function') {
          targetRuntime.resolveCsrfToken = srcOpts.resolveCsrfToken;
          targetRuntime.resolveCsrfTokenOrigin = targetRuntime.currentOrigin;
        }
        if (srcOpts.isRemoteSender !== undefined) targetRuntime.isRemoteSender = srcOpts.isRemoteSender === true;
        if (srcOpts.allowDaemonFallback !== undefined) targetRuntime.allowDaemonFallback = srcOpts.allowDaemonFallback;
        if (srcOpts.allowHostOriginFallback !== undefined) targetRuntime.allowHostOriginFallback = srcOpts.allowHostOriginFallback === true;
      }
    }
    if (typeof srcOpts.getLiveOrigins === 'function') {
      targetRuntime.getLiveOrigins = srcOpts.getLiveOrigins;
    }
    if (srcOpts.localApi) {
      targetRuntime.localApi = srcOpts.localApi;
    }
    if (srcOpts.daemonDir !== undefined) {
      targetRuntime.daemonDir = srcOpts.daemonDir;
    }
    if (srcOpts.homeDir !== undefined) {
      targetRuntime.homeDir = srcOpts.homeDir;
    }
    if (typeof srcOpts.isPidAlive === 'function') {
      targetRuntime.isPidAlive = srcOpts.isPidAlive;
    }
    if (typeof srcOpts.directRequestFn === 'function') {
      targetRuntime.directRequestFn = srcOpts.directRequestFn;
    }
    if (typeof srcOpts.getHostProcessPid === 'function') {
      targetRuntime.getHostProcessPid = srcOpts.getHostProcessPid;
    }
    if (typeof srcOpts.executionMode === 'string' && srcOpts.executionMode.trim()) {
      targetRuntime.executionMode = srcOpts.executionMode.trim();
    }
  };

  const resolvedStateDir = opts.stateDir || opts.storageDir || getStateDir();
  const stateDirDiffers = Boolean(resolvedStateDir && resolvedStateDir !== sharedMgrStateDir);
  if (!sharedAccountsMgr || opts.forceNew || stateDirDiffers) {
    if (!opts.forceNew && stateDirDiffers) {
      sharedMgrRuntime.localApi = null;
      sharedMgrRuntime.directRequestFn = null;
      sharedMgrRuntime.authByOrigin = new Map();
    }
    if (!opts.forceNew && resolvedStateDir) sharedMgrStateDir = resolvedStateDir;
    const collector = opts.collector || require('./meter-collector');
    const localRuntime = opts.forceNew
      ? {
          currentOrigin: '',
          getLiveOrigins: null,
          localApi: null,
          daemonDir: undefined,
          homeDir: undefined,
          isPidAlive: undefined,
          directRequestFn: null,
          resolveCsrfToken: null,
          resolveCsrfTokenOrigin: '',
          authOrigin: '',
          sessionFetch: null,
          getCapturedCsrfToken: null,
          refreshCapturedCsrfToken: null,
          onCapturedCsrfRejected: null,
          rendererRpcFetcher: null,
          isRemoteSender: false,
          allowDaemonFallback: undefined,
          allowHostOriginFallback: false,
          authByOrigin: new Map(),
          getHostProcessPid: null,
          executionMode: null
        }
      : sharedMgrRuntime;
    applyRuntimeOpts(localRuntime, opts);

    const mgr = createAccountsManager({
      ...opts,
      collector,
      getHostProcessPid: opts.getHostProcessPid || (() => (typeof localRuntime.getHostProcessPid === 'function' ? localRuntime.getHostProcessPid() : null)),
      getExecutionMode: () => localRuntime.executionMode || opts.executionMode || null,
      getHostUserStatus: opts.getHostUserStatus || (async (callOpts = {}) => {
        const snap = {
          localApi: localRuntime.localApi || require('./local-api'),
          directFn: localRuntime.directRequestFn || requestGetUserStatusDirect,
          getLiveOrigins: localRuntime.getLiveOrigins,
          currentOrigin: localRuntime.currentOrigin || '',
          authOrigin: localRuntime.authOrigin || '',
          sessionFetch: localRuntime.sessionFetch,
          getCapturedCsrfToken: localRuntime.getCapturedCsrfToken,
          refreshCapturedCsrfToken: localRuntime.refreshCapturedCsrfToken,
          onCapturedCsrfRejected: localRuntime.onCapturedCsrfRejected,
          rendererRpcFetcher: localRuntime.rendererRpcFetcher,
          resolveCsrfToken: localRuntime.resolveCsrfToken,
          resolveCsrfTokenOrigin: localRuntime.resolveCsrfTokenOrigin || '',
          isRemoteSender: localRuntime.isRemoteSender === true,
          allowDaemonFallback: localRuntime.allowDaemonFallback,
          allowHostOriginFallback: localRuntime.allowHostOriginFallback === true,
          daemonDir: localRuntime.daemonDir,
          homeDir: localRuntime.homeDir,
          isPidAlive: localRuntime.isPidAlive
        };
        const { localApi, directFn } = snap;
        const extractVerifiedStatus = (raw) => {
          const us = raw?.userStatus || (raw && typeof raw === 'object' && raw.email ? raw : null);
          const email = normalizeEmail(raw?.email || us?.email || '');
          if (!email) return null;
          return {
            email,
            userStatus: us || { email }
          };
        };
        const matchesBoundOrigin = (targetOrigin) => Boolean(
          targetOrigin &&
          snap.authOrigin &&
          (targetOrigin === snap.authOrigin || localApi.isSameLoopbackEndpoint?.(targetOrigin, snap.authOrigin))
        );
        const tryOriginCandidate = async (cand) => {
          const isBound = matchesBoundOrigin(cand.origin);
          const useBoundRemoteSession = Boolean(isBound && snap.isRemoteSender && typeof snap.sessionFetch === 'function');
          if (cand.csrfToken && !useBoundRemoteSession) {
            try {
              const res = await directFn(cand.origin, cand.csrfToken);
              const verified = extractVerifiedStatus(res);
              if (verified) {
                localRuntime.currentOrigin = cand.origin;
                return verified;
              }
            } catch { }
          }
          if (typeof localApi?.connect === 'function') {
            const connectOpts = { origin: cand.origin };
            if (isBound) {
              if (typeof snap.sessionFetch === 'function') connectOpts.sessionFetch = snap.sessionFetch;
              if (typeof snap.getCapturedCsrfToken === 'function') connectOpts.getCapturedCsrfToken = snap.getCapturedCsrfToken;
              if (typeof snap.refreshCapturedCsrfToken === 'function') connectOpts.refreshCapturedCsrfToken = snap.refreshCapturedCsrfToken;
              if (typeof snap.onCapturedCsrfRejected === 'function') connectOpts.onCapturedCsrfRejected = snap.onCapturedCsrfRejected;
              if (typeof snap.resolveCsrfToken === 'function') connectOpts.resolveCsrfToken = snap.resolveCsrfToken;
            } else if (typeof snap.resolveCsrfToken === 'function' && snap.resolveCsrfTokenOrigin && cand.origin === snap.resolveCsrfTokenOrigin) {
              connectOpts.resolveCsrfToken = snap.resolveCsrfToken;
            }
            const api = await localApi.connect(connectOpts);
            if (api?.origin) localRuntime.currentOrigin = api.origin;
            const u = await api.call('GetUserStatus', {});
            const verified = extractVerifiedStatus(u);
            if (verified) return verified;
          }
          return null;
        };
        const tryRendererRpcFallback = async (targetOrigin) => {
          if (typeof snap.rendererRpcFetcher !== 'function' || !targetOrigin) return null;
          try {
            const pair = await snap.rendererRpcFetcher(targetOrigin);
            const rawStatus = pair?.userStatusRes || pair?.userStatus || pair || null;
            const verified = extractVerifiedStatus(rawStatus);
            if (verified) {
              localRuntime.currentOrigin = targetOrigin;
              return verified;
            }
          } catch { }
          return null;
        };

        const candidates = [];
        const seen = new Set();
        const pushCandidate = (origin, csrfToken = '', fromSource = '') => {
          if (!origin || typeof origin !== 'string') return;
          const cleanOrigin = origin.trim();
          if (!cleanOrigin) return;
          const key = `${cleanOrigin}|${csrfToken ? 'tok' : 'notok'}`;
          if (seen.has(key)) return;
          seen.add(key);
          candidates.push({ origin: cleanOrigin, csrfToken, fromSource });
        };

        let liveOrigins = [];
        if (typeof snap.getLiveOrigins === 'function') {
          try {
            const rawLive = snap.getLiveOrigins();
            if (Array.isArray(rawLive)) liveOrigins = rawLive;
          } catch { }
        }
        let bootstrapAuth = null;
        try {
          if (typeof localApi?.loadHostAuthBootstrap === 'function') {
            bootstrapAuth = localApi.loadHostAuthBootstrap({
              daemonDir: snap.daemonDir,
              homeDir: snap.homeDir
            });
          }
        } catch { }
        const hasOwnProcessTarget = Boolean(
          snap.currentOrigin ||
          liveOrigins.length > 0 ||
          (bootstrapAuth?.origin && bootstrapAuth?.csrfToken)
        );
        const allowDaemonHubs = Boolean(
          snap.allowDaemonFallback === true ||
          snap.isRemoteSender === true ||
          snap.allowHostOriginFallback === true ||
          (!hasOwnProcessTarget && snap.allowDaemonFallback !== false) ||
          snap.daemonDir !== undefined ||
          snap.homeDir !== undefined
        );
        const hubBackups = allowDaemonHubs
          ? discoverDaemonHubOrigins({
            daemonDir: snap.daemonDir,
            homeDir: snap.homeDir,
            isPidAlive: snap.isPidAlive
          })
          : [];

        const primaryBoundOrigin = snap.authOrigin || snap.currentOrigin || '';
        if (callOpts?.force && !snap.isRemoteSender) {
          for (const lo of liveOrigins) pushCandidate(lo, '', 'electron_window');
          if (primaryBoundOrigin) pushCandidate(primaryBoundOrigin, '', 'current_origin');
          if (bootstrapAuth?.origin && bootstrapAuth?.csrfToken) pushCandidate(bootstrapAuth.origin, bootstrapAuth.csrfToken, 'auth_bootstrap');
          for (const hub of hubBackups) pushCandidate(hub.origin, hub.csrfToken, 'daemon_hub');
        } else {
          if (primaryBoundOrigin) pushCandidate(primaryBoundOrigin, '', 'current_origin');
          for (const lo of liveOrigins) pushCandidate(lo, '', 'electron_window');
          if (bootstrapAuth?.origin && bootstrapAuth?.csrfToken) pushCandidate(bootstrapAuth.origin, bootstrapAuth.csrfToken, 'auth_bootstrap');
          for (const hub of hubBackups) pushCandidate(hub.origin, hub.csrfToken, 'daemon_hub');
        }

        let triedRendererRpc = false;
        for (const cand of candidates) {
          const isBound = matchesBoundOrigin(cand.origin);
          if (!isBound && !triedRendererRpc && primaryBoundOrigin && typeof snap.rendererRpcFetcher === 'function') {
            triedRendererRpc = true;
            const rpcRes = await tryRendererRpcFallback(primaryBoundOrigin);
            if (rpcRes) return rpcRes;
          }
          try {
            const res = await tryOriginCandidate(cand);
            if (res) return res;
          } catch { }
          if (isBound && !triedRendererRpc && typeof snap.rendererRpcFetcher === 'function') {
            triedRendererRpc = true;
            const rpcRes = await tryRendererRpcFallback(cand.origin);
            if (rpcRes) return rpcRes;
          }
        }
        if (!triedRendererRpc && primaryBoundOrigin && typeof snap.rendererRpcFetcher === 'function') {
          const rpcRes = await tryRendererRpcFallback(primaryBoundOrigin);
          if (rpcRes) return rpcRes;
        }
        return null;
      })
    });
    if (!opts.forceNew) sharedAccountsMgr = mgr;
    return mgr;
  }
  applyRuntimeOpts(sharedMgrRuntime, opts);
  return sharedAccountsMgr;
}

async function dispatchAccountsAction(mgr, payload = {}, options = {}) {
  const act = String(payload?.action || '').trim();
  if (!mgr) return { ok: false, error: '账号管理器尚未初始化' };
  switch (act) {
    case 'overview':
      return mgr.getOverviewState();
    case 'detect_active':
      return { ok: true, active: await mgr.detectCurrentActiveAccount(), overview: mgr.getOverviewState() };
    case 'import_current':
      return { ...(await mgr.importFromCurrentClient()), overview: mgr.getOverviewState() };
    case 'preview_tools':
      return mgr.listAntigravityToolsAccounts();
    case 'import_tools':
      return { ...mgr.importFromAntigravityTools(payload.emails || null), overview: mgr.getOverviewState() };
    case 'import_cockpit_backup':
      return { ...mgr.importFromCockpitBackupJson(payload.data), overview: mgr.getOverviewState() };
    case 'oauth_login': {
      const oauthTimeoutMs = parseAcctFiniteNum(payload.timeoutMs);
      return {
        ...(await mgr.startOAuthLogin({
          ...(typeof options.openExternal === 'function' ? { openExternal: options.openExternal } : {}),
          ...(oauthTimeoutMs !== null && oauthTimeoutMs > 0 ? { timeoutMs: oauthTimeoutMs } : {})
        })),
        overview: mgr.getOverviewState()
      };
    }
    case 'oauth_cancel':
      return { ...mgr.cancelOAuthLogin(), overview: mgr.getOverviewState() };
    case 'remove':
      return { ...mgr.removeAccount(payload.email), overview: mgr.getOverviewState() };
    case 'update_note':
    case 'save_note': {
      const res = mgr.updateAccountNote(payload.email, {
        note: payload.note,
        noteTag: payload.noteTag
      });
      return { ...res, overview: mgr.getOverviewState({ bypassCache: true }) };
    }
    case 'refresh_quota': {
      const targetEmail = payload.email ? normalizeEmail(payload.email) : '';
      const explicitDirectFlag = typeof payload.directBackupAccountQuotaQueryEnabled === 'boolean'
        ? payload.directBackupAccountQuotaQueryEnabled
        : (typeof payload.directQueryEnabled === 'boolean'
          ? payload.directQueryEnabled
          : (typeof payload.allowDirectGoogleRequests === 'boolean'
            ? payload.allowDirectGoogleRequests
            : (typeof payload.directGoogleApiEnabled === 'boolean'
              ? payload.directGoogleApiEnabled
              : (typeof payload.allowGoogleDirectApi === 'boolean' ? payload.allowGoogleDirectApi : undefined))));
      const refreshExtraOpts = {
        explicitVerify: Boolean(payload.explicitVerify),
        force: Boolean(payload.force),
        manual: payload.manual !== false,
        ...(typeof explicitDirectFlag === 'boolean' ? { directBackupAccountQuotaQueryEnabled: explicitDirectFlag } : {}),
        ...(payload.proxyUrl ? { proxyUrl: payload.proxyUrl } : {}),
        ...(payload.proxyConfigOptions ? { proxyConfigOptions: payload.proxyConfigOptions } : {}),
        ...(typeof options.fetchActiveHostSnapshot === 'function' ? { fetchActiveHostSnapshot: options.fetchActiveHostSnapshot } : {})
      };
      if (targetEmail) {
        const res = await mgr.refreshAccountQuota(targetEmail, refreshExtraOpts);
        return {
          ...res,
          ...(res.ok ? { message: res.unchanged ? `已核对 ${maskEmail(targetEmail)} 最新额度快照，当前数值无变化` : `已刷新 ${maskEmail(targetEmail)} 最新额度快照` } : {}),
          overview: mgr.getOverviewState()
        };
      }
      const st = mgr.getOverviewState();
      const accounts = Array.isArray(st?.accounts) ? st.accounts : [];
      const rawRefreshConcurrency = Number(payload.concurrency ?? options.concurrency);
      const plannedEntries = [];
      const eligibleAccounts = [];
      let skippedSuspended = 0;
      let skippedMissingCred = 0;
      for (const acc of accounts) {
        if (acc.suspended) { skippedSuspended += 1; continue; }
        if (!acc.isActive && !acc.hasRefreshToken && !acc.hasAccessToken) {
          skippedMissingCred += 1;
          plannedEntries.push({
            type: 'skipped_missing_cred',
            result: {
              email: acc.email,
              ok: false,
              skipped: true,
              status: 'missing_credentials',
              reason: 'missing_refresh_token',
              error: '缺少 refresh_token 凭据，请重新导入凭据或重新授权'
            }
          });
          continue;
        }
        const taskIndex = eligibleAccounts.length;
        eligibleAccounts.push(acc);
        plannedEntries.push({
          type: 'refresh',
          taskIndex,
          email: acc.email
        });
      }
      const refreshResults = await runBoundedWorkerPool(
        eligibleAccounts,
        async (acc) => await mgr.refreshAccountQuota(acc.email, refreshExtraOpts),
        {
          concurrency: Number.isFinite(rawRefreshConcurrency) && rawRefreshConcurrency >= 1
            ? rawRefreshConcurrency
            : DEFAULT_ACCOUNT_REFRESH_CONCURRENCY
        }
      );
      const results = [];
      let successCount = 0;
      let failCount = 0;
      let firstError = '';
      for (const entry of plannedEntries) {
        if (entry.type === 'skipped_missing_cred') {
          results.push(entry.result);
          continue;
        }
        const r = refreshResults[entry.taskIndex] || { ok: false, error: '刷新失败' };
        results.push({ email: entry.email, ...r });
        if (r.ok) successCount += 1;
        else {
          failCount += 1;
          if (!firstError) firstError = r.error || '刷新失败';
        }
      }
      if (failCount > 0) {
        return {
          ok: false,
          partialOk: successCount > 0,
          successCount,
          failCount,
          skippedSuspended,
          skippedMissingCred,
          error: `额度刷新部分或全部失败，成功 ${successCount} 失败 ${failCount}，${firstError}`,
          results,
          overview: mgr.getOverviewState()
        };
      }
      return {
        ok: true,
        successCount,
        failCount: 0,
        skippedSuspended,
        skippedMissingCred,
        message: successCount > 0
          ? `已刷新 ${successCount} 个账号最新额度快照${skippedMissingCred > 0 ? `（另有 ${skippedMissingCred} 个备用账号缺少凭据待重新导入）` : ''}`
          : (skippedMissingCred > 0 ? `有 ${skippedMissingCred} 个备用账号缺少 refresh_token 凭据，请先重新导入凭据` : '当前无可刷新账号'),
        results,
        overview: mgr.getOverviewState()
      };
    }
    case 'verify_account': {
      const targetEmail = payload.email ? normalizeEmail(payload.email) : '';
      if (!targetEmail) return { ok: false, error: '请指定待核验账号', overview: mgr.getOverviewState() };
      const verifyExtraOpts = {
        explicitVerify: true,
        ...(typeof options.fetchActiveHostSnapshot === 'function' ? { fetchActiveHostSnapshot: options.fetchActiveHostSnapshot } : {})
      };
      const res = await mgr.refreshAccountQuota(targetEmail, verifyExtraOpts);
      return { ...res, overview: mgr.getOverviewState() };
    }
    case 'mark_suspended': {
      const targetEmail = payload.email ? normalizeEmail(payload.email) : '';
      const res = mgr.markAccountSuspended(targetEmail, payload.reason || 'ACCOUNT_SUSPENDED');
      return { ...res, overview: mgr.getOverviewState() };
    }
    case 'switch': {
      return {
        ...(await mgr.switchActiveAccount(payload.email, {
          restartClient: options.restartClient,
          requiresClientRestart: Boolean(options.requiresClientRestart),
          allowManualRestartPending: Boolean(options.allowManualRestartPending),
          persistOnVerifyMismatch: Boolean(options.persistOnVerifyMismatch),
          deferRestart: Boolean(options.deferRestart),
          canAutoRestart: Boolean(options.canAutoRestart),
          forceWhileBusy: Boolean(payload.forceWhileBusy),
          warnIfActiveUnrecoverable: Boolean(payload.warnIfActiveUnrecoverable),
          confirmSwitchWithoutBackup: Boolean(payload.confirmSwitchWithoutBackup),
          ...(options.executionMode ? { executionMode: options.executionMode } : {}),
          ...(options.hostPid ? { hostPid: options.hostPid } : {}),
          ...(payload.verifyTimeoutMs != null ? { verifyTimeoutMs: payload.verifyTimeoutMs } : {})
        })),
        overview: mgr.getOverviewState()
      };
    }
    case 'update_auto_switch':
      return { ...mgr.updateAutoSwitchConfig(payload.config || {}), overview: mgr.getOverviewState() };
    case 'evaluate_auto_switch':
      return { ...(await mgr.evaluateAutoSwitch(payload.context || {})), overview: mgr.getOverviewState() };
    case 'ack_auto_switch_notice':
      return { ...mgr.ackAutoSwitchNotice(payload.noticeId || null), overview: mgr.getOverviewState() };
    case 'get_webhook_config':
      return { ...mgr.getWebhookConfig(), overview: mgr.getOverviewState() };
    case 'update_webhook_config':
      return { ...mgr.updateWebhookConfig(payload.config || {}), overview: mgr.getOverviewState() };
    case 'test_webhook':
      return { ...(await mgr.testWebhookNotification(payload.config || null, payload.options || {})), overview: mgr.getOverviewState() };
    case 'update_keepalive': {
      if (payload?.config?.enabled === true && options.allowKeepaliveInTest !== true) {
        return {
          ok: false,
          reason: 'consumer_keepalive_disabled',
          error: '消费版生产环境已停用缓存保活外发请求，避免产生额外背景流量',
          overview: mgr.getOverviewState()
        };
      }
      return { ...mgr.updateKeepaliveConfig(payload.config || {}), overview: mgr.getOverviewState() };
    }
    case 'stop_keepalive':
      return { ...mgr.stopKeepalive(payload.reason || 'manual_stop'), overview: mgr.getOverviewState() };
    default:
      return { ok: false, error: `未知账号操作: ${act}` };
  }
}

module.exports = {
  OFFICIAL_OAUTH_CLIENT_PAIRS,
  inferOAuthSlot,
  normalizeUnifiedWriterId,
  generateUnifiedWriterId,
  normalizeAuthMethod,
  openExternalUrlWithOsFallback,
  resolveAntigravityOAuthConfig,
  resolveAllAntigravityOAuthConfigs,
  SOURCE_ATTRIBUTION_CAPABILITIES,
  ELV52_PROTOCOL_EVIDENCE,
  AUTO_SWITCH_QUOTA_TARGETS,
  AUTO_SWITCH_TARGET_ORDER,
  formatWebhookPoolLabel,
  validateAutoSwitchQuotaTarget,
  normalizeAutoSwitchTargets,
  parseAutoSwitchTargetKey,
  buildAutoSwitchRuleSignature,
  describeAutoSwitchRestartBlockedReason,
  DEFAULT_AUTO_SWITCH_CONFIG,
  DEFAULT_KEEPALIVE_CONFIG,
  DEFAULT_SWITCH_VERIFY_TIMEOUT_MS,
  discoverDaemonHubOrigins,
  requestGetUserStatusDirect,
  normalizeEmail,
  ALLOWED_ACCOUNT_NOTE_TAGS,
  sanitizeAccountNoteText,
  sanitizeAccountNoteTag,
  buildAccountScopeKey,
  maskEmail,
  isSafeDataImageUri,
  normalizeGoogleAvatarUrl,
  fetchAvatarDataUriViaNode,
  decodeJwtPicture,
  isNonLiveQuotaCacheResult,
  deriveTrustedAutoSwitchQuotaContext,
  redactAccountDiagnosticEntry,
  appendAccountDiagnostic,
  deriveAccountSessionsFromStore,
  recordVerifiedAccountSession,
  closeActiveAccountSessions,
  resolveAccountForTimestamp,
  buildUnifiedOAuthTokenTopicBase64,
  parseUnifiedOAuthTokenTopicBase64,
  buildUnifiedUserStatusTopicBase64,
  parseUnifiedUserStatusTopicBase64,
  createDefaultSystemCredentialStore,
  DEFAULT_ACCOUNT_REFRESH_CONCURRENCY,
  runBoundedWorkerPool,
  createAccountsManager,
  getSharedAccountsManager,
  dispatchAccountsAction,
  atomicWriteTextFile,
  atomicWriteJson,
  readStateDbItems,
  writeStateDbItems,
  readExternalToolsSqliteRows,
  probeSystemNodeCandidate,
  resolveSystemNodeBinary,
  resetSystemNodeBinaryCacheForTest,
  getStateDbItemsCacheSizeForTest,
  getStateDbItemsCacheStatsForTest,
  resetStateDbItemsCacheForTest,
  cleanupStaleAccountTempFiles,
  DEFAULT_ANTIGRAVITY_CLIENT_VERSION,
  resolveAntigravityClientVersion,
  resetDetectedClientVersionCacheForTest,
  buildAntigravityCloudCodeUserAgent,
  fetchAccountQuotaViaCloudCode,
  fetchJsonWithProxy,
  CLOUDCODE_DAILY_URL,
  CLOUDCODE_SANDBOX_URL,
  CLOUDCODE_PROD_URL,
  normalizeSubscriptionTierInfo,
  inferTierHintFromQuotaGroups,
  resolveAccountSubscriptionTier,
  deriveAccountCapabilities,
  deriveVerifiedAccountModels,
  sanitizeAccountCapabilities,
  normalizeCapabilityLabel,
  resolveGeminiCapabilityTag,
  RETIRED_CAPABILITY_MODEL_RE,
  CAPABILITY_MAX_TAGS,
  GOOGLE_ANTIGRAVITY_SUPPORT_URL,
  detectAccountSuspendedSignal,
  ANTIGRAVITY_OAUTH_SCOPES
};
