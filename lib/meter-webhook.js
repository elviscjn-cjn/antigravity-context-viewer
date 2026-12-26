'use strict';

const http = require('http');
const https = require('https');
const crypto = require('crypto');
const dns = require('dns');
const net = require('net');
const tls = require('tls');
const { URL } = require('url');
const { PROJECT_VERSION } = require('./modules-config');

function loadMeterProxySafe() {
  try { return require('./meter-proxy'); } catch { return null; }
}

function hasTestModeEnvFlag(envObj) {
  const e = (envObj && typeof envObj === 'object') ? envObj : {};
  return Boolean(
    e.AG_METER_TEST_MODE === '1'
    || e.NODE_ENV === 'test'
    || e.NODE_TEST_CONTEXT
  );
}

function isTestRuntimeEnv(env = process.env) {
  return Boolean(
    hasTestModeEnvFlag(env)
    || hasTestModeEnvFlag(process.env)
    || (Array.isArray(process.execArgv) && process.execArgv.some((arg) => String(arg) === '--test'))
  );
}

const TRUSTED_PUBLIC_WEBHOOK_HOSTS = Object.freeze([
  'api.telegram.org',
  'discord.com',
  'discordapp.com',
  'ptb.discord.com',
  'canary.discord.com',
  'ptb.discordapp.com',
  'canary.discordapp.com',
  'hooks.slack.com',
  'hooks.slack-gov.com',
  'api.day.app',
  'open.feishu.cn',
  'open.larksuite.com',
  'open.larkoffice.com',
  'qyapi.weixin.qq.com',
  'oapi.dingtalk.com',
  'api.dingtalk.com'
]);

const TRUSTED_PUBLIC_WEBHOOK_HOST_SET = new Set(TRUSTED_PUBLIC_WEBHOOK_HOSTS);
const REMOTE_PROXY_DNS_FALLBACK_CODES = new Set([
  'ENOTFOUND',
  'EAI_AGAIN',
  'ENODATA',
  'EAI_NONAME',
  'EAI_FAIL',
  'EREFUSED',
  'ECONNREFUSED',
  'ENETUNREACH',
  'EHOSTUNREACH'
]);

const WEBHOOK_PROVIDERS = Object.freeze([
  'generic',
  'bark',
  'telegram',
  'feishu',
  'wecom',
  'discord',
  'slack'
]);

const VALID_PROVIDER_SET = new Set(WEBHOOK_PROVIDERS);
const VALID_EVENTS = new Set([
  'switch_succeeded',
  'switch_failed',
  'quota_low',
  'cost_budget_warning',
  'cost_budget_exceeded',
  'test_ping'
]);
const VALID_COST_PERIODS = new Set(['daily', 'monthly']);
const WEBHOOK_MASK_MARKER = '••••';
const QUOTA_LOW_MIN_COOLDOWN_MS = 30 * 60 * 1000;
const QUOTA_LOW_RESET_JITTER_TOLERANCE_MS = 60 * 1000;
const MAX_QUOTA_LOW_COOLDOWN_ENTRIES = 256;
const DEFAULT_ALERT_DEDUPE_WINDOW_MS = 10 * 1000;
const MAX_ALERT_DEDUPE_ENTRIES = 256;

function parseFiniteNumOrNull(val) {
  if (val === null || val === undefined || typeof val === 'boolean') return null;
  if (typeof val === 'string' && !val.trim()) return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function parsePositiveMsOrNull(val) {
  const n = parseFiniteNumOrNull(val);
  if (n === null || n <= 0) return null;
  return n < 1e11 ? Math.round(n * 1000) : Math.round(n);
}

const DEFAULT_COST_BUDGET_CONFIG = Object.freeze({
  dailyCapUSD: 0,
  monthlyCapUSD: 0,
  warningPct: 80
});

const DEFAULT_WEBHOOK_CONFIG = Object.freeze({
  enabled: false,
  provider: 'generic',
  url: '',
  telegramChatId: '',
  events: Object.freeze({
    switchSucceeded: true,
    switchFailed: true,
    quotaLow: true,
    costBudgetWarning: true,
    costBudgetExceeded: true
  }),
  costBudget: DEFAULT_COST_BUDGET_CONFIG
});

const SENSITIVE_QUERY_KEY_RE = /^(?:key|token|access_token|secret|webhook|webhook_key|device_key|devicekey|auth|auth_token|sig|sign|signature|api_key|apikey|bot_token|appsecret|client_secret|pass|password|x-api-key)$/i;
const STATIC_SAFE_PATH_WORDS = new Set([
  'api', 'v1', 'v2', 'v3', 'bot', 'webhooks', 'webhook', 'hook', 'hooks',
  'send', 'push', 'message', 'messages', 'sendmessage', 'open-apis',
  'cgi-bin', 'notify', 'notification', 'notifications', 'antigravity', 'services', 'robot'
]);
const SECRET_ANCHOR_SEGMENTS = new Set([
  'hook', 'hooks', 'webhook', 'webhooks', 'services', 'secret', 'secrets', 'token', 'tokens', 'bot'
]);

const quotaLowCooldownMap = new Map();
const alertDedupeMap = new Map();
const quotaLowInFlightSet = new Set();
const alertDedupeInFlightSet = new Set();

function resetWebhookCooldownForTest() {
  quotaLowCooldownMap.clear();
  alertDedupeMap.clear();
  quotaLowInFlightSet.clear();
  alertDedupeInFlightSet.clear();
}

function maskEmailStrict(email) {
  const raw = String(email || '').trim();
  if (!raw) return null;
  if (/^[^@\s]{1,4}\*{3}@[^@\s]+\.[^@\s]+$/.test(raw)) return raw;
  const atIdx = raw.indexOf('@');
  if (atIdx <= 0 || atIdx === raw.length - 1) {
    return raw.length <= 3 ? '***' : `${raw.slice(0, 2)}***`;
  }
  const local = raw.slice(0, atIdx);
  const domain = raw.slice(atIdx + 1).toLowerCase();
  const prefix = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${prefix}***@${domain}`;
}

function scrubSensitiveText(input, maxLen = 180) {
  if (input === null || input === undefined) return '';
  let s = String(input);
  s = s.replace(/https?:\/\/[^\s"'<>)\]]+/gi, (matched) => {
    const trailingMatch = /[.,;:!?]+$/.exec(matched);
    const trailing = trailingMatch ? trailingMatch[0] : '';
    const core = trailing ? matched.slice(0, -trailing.length) : matched;
    return `${maskWebhookUrl(core)}${trailing}`;
  });
  s = s.replace(/\bya29\.[A-Za-z0-9._-]+/g, '[REDACTED_TOKEN]');
  s = s.replace(/\b1\/\/[A-Za-z0-9._-]+/g, '[REDACTED_TOKEN]');
  s = s.replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]*)?/g, '[REDACTED_JWT]');
  s = s.replace(/\bGOCSPX-[A-Za-z0-9._-]+/g, '[REDACTED_SECRET]');
  s = s.replace(/\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, '[REDACTED_AUTH]');
  s = s.replace(/\b(?:access_token|refresh_token|id_token|client_secret|oauth_token)\s*[:=]\s*[^\s,;'"&]+/gi, '[REDACTED_AUTH]');
  s = s.replace(
    /([?&]|\b)(key|token|secret|webhook_key|auth_token|sig|sign|signature|api_key|apikey|bot_token|appsecret|pass|password)=([^\s&,;'"<>]+)/gi,
    (_m, prefix, k, v) => `${prefix}${k}=${maskSecretTokenPart(v)}`
  );
  s = s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, (m) => maskEmailStrict(m) || '[REDACTED_EMAIL]');
  s = s.replace(/\b[A-Za-z]:\\[^\s"'<>|]+/g, '[REDACTED_PATH]');
  s = s.replace(/(^|[\s"'(=])(\/(?:Users|home|var|tmp|private|etc|opt|mnt|Volumes|Applications|root)\/[^\s"')<>]+)/g, '$1[REDACTED_PATH]');
  s = s.replace(/\s+/g, ' ').trim();
  return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
}

function parseIpv6AddressBytes(ipStr) {
  if (net.isIP(ipStr) !== 6) return null;
  let normalized = ipStr.toLowerCase();
  const lastColon = normalized.lastIndexOf(':');
  if (lastColon >= 0 && normalized.slice(lastColon + 1).includes('.')) {
    const ipv4Tail = normalized.slice(lastColon + 1);
    if (net.isIP(ipv4Tail) !== 4) return null;
    const octets = ipv4Tail.split('.').map(Number);
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    normalized = `${normalized.slice(0, lastColon + 1)}${hi}:${lo}`;
  }
  const doubleColonParts = normalized.split('::');
  if (doubleColonParts.length > 2) return null;
  let groups;
  if (doubleColonParts.length === 2) {
    const left = doubleColonParts[0] ? doubleColonParts[0].split(':') : [];
    const right = doubleColonParts[1] ? doubleColonParts[1].split(':') : [];
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    groups = [...left, ...new Array(missing).fill('0'), ...right];
  } else {
    groups = normalized.split(':');
    if (groups.length !== 8) return null;
  }
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 8; i++) {
    const g = groups[i];
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    const val = parseInt(g, 16);
    bytes[i * 2] = (val >> 8) & 0xff;
    bytes[i * 2 + 1] = val & 0xff;
  }
  return bytes;
}

function isBlockedMetadataHostname(rawHost) {
  const host = String(rawHost || '').trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!host) return false;
  return (
    host === 'metadata.google.internal'
    || host.endsWith('.metadata.google.internal')
    || host === 'metadata.goog'
    || host.endsWith('.metadata.goog')
    || host === 'metadata.nic.google'
    || host === 'metadata.azure.internal'
    || host.endsWith('.metadata.azure.internal')
    || host === 'metadata.azure.com'
    || host.endsWith('.metadata.azure.com')
    || host === 'metadata.azure.cn'
    || host.endsWith('.metadata.azure.cn')
    || host === 'metadata.aws.internal'
    || host.endsWith('.metadata.aws.internal')
    || host === 'instance-data'
    || host.endsWith('.instance-data')
    || host === 'instance-data.ec2.internal'
    || host.endsWith('.instance-data.ec2.internal')
    || host === 'metadata'
    || host === 'metadata.internal'
    || host === 'metadata.tencentyun.com'
    || host === 'metadata.aliyun.com'
    || host === 'metadata.alicloud.com'
  );
}

function isBlockedTargetIpAddress(ipRaw, allowLoopback = false) {
  const raw = String(ipRaw || '').trim();
  if (!raw || raw.includes('%')) return true;
  const ip = raw.toLowerCase().replace(/^\[|\]$/g, '');
  if (!ip) return true;
  if (ip === '127.0.0.1' || ip === '::1') {
    return !allowLoopback;
  }
  if (ip === '0.0.0.0' || ip === '::' || ip === '0:0:0:0:0:0:0:0') return true;

  if (net.isIP(ip) === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 100 && parts[1] === 100 && parts[2] === 100 && parts[3] === 200) return true;
    if (parts[0] === 127) return !allowLoopback || ip !== '127.0.0.1';
    if (parts[0] >= 224) return true;
    return false;
  }

  if (net.isIP(ip) === 6) {
    const bytes = parseIpv6AddressBytes(ip);
    if (!bytes) return true;
    const isAllZeroPrefix12 = bytes.slice(0, 12).every((b) => b === 0);
    const isAllZeroPrefix10 = bytes.slice(0, 10).every((b) => b === 0);
    const isAllZeroPrefix8 = bytes.slice(0, 8).every((b) => b === 0);

    if (isAllZeroPrefix12 && bytes[12] === 0 && bytes[13] === 0 && bytes[14] === 0 && bytes[15] === 0) {
      return true;
    }
    if (isAllZeroPrefix12 && bytes[12] === 0 && bytes[13] === 0 && bytes[14] === 0 && bytes[15] === 1) {
      return !allowLoopback;
    }
    if (bytes[0] === 0xfd && bytes[1] === 0x00 && bytes[2] === 0x0e && bytes[3] === 0xc2) {
      return true;
    }
    if (bytes[0] === 0xfe && (bytes[1] & 0xc0) === 0x80) {
      return true;
    }
    if (bytes[0] === 0xfe && (bytes[1] & 0xc0) === 0xc0) {
      return true;
    }
    if (bytes[0] === 0xff) {
      return true;
    }
    if (isAllZeroPrefix10 && bytes[10] === 0xff && bytes[11] === 0xff) {
      if (bytes[12] === 0) return true;
      const mappedIpv4 = `${bytes[12]}.${bytes[13]}.${bytes[14]}.${bytes[15]}`;
      return isBlockedTargetIpAddress(mappedIpv4, allowLoopback);
    }
    if (isAllZeroPrefix8 && bytes[8] === 0xff && bytes[9] === 0xff && bytes[10] === 0 && bytes[11] === 0) {
      if (bytes[12] === 0) return true;
      const translatedIpv4 = `${bytes[12]}.${bytes[13]}.${bytes[14]}.${bytes[15]}`;
      return isBlockedTargetIpAddress(translatedIpv4, allowLoopback);
    }
    if (
      bytes[0] === 0x00 && bytes[1] === 0x64 && bytes[2] === 0xff && bytes[3] === 0x9b
      && bytes.slice(4, 12).every((b) => b === 0)
    ) {
      if (bytes[12] === 0) return true;
      const nat64Ipv4 = `${bytes[12]}.${bytes[13]}.${bytes[14]}.${bytes[15]}`;
      return isBlockedTargetIpAddress(nat64Ipv4, allowLoopback);
    }
    if (isAllZeroPrefix12) {
      const compatIpv4 = `${bytes[12]}.${bytes[13]}.${bytes[14]}.${bytes[15]}`;
      return isBlockedTargetIpAddress(compatIpv4, allowLoopback);
    }
    return false;
  }

  if (ip.startsWith('::ffff:')) {
    const tail = ip.slice(7);
    if (net.isIP(tail) === 4) {
      return isBlockedTargetIpAddress(tail, allowLoopback);
    }
    return true;
  }

  return false;
}

function isTrustedPublicWebhookHost(rawHost) {
  const host = String(rawHost || '').trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!host) return false;
  return TRUSTED_PUBLIC_WEBHOOK_HOST_SET.has(host);
}

function isPrivateOrCgnatIpv4(ip) {
  if (net.isIP(ip) !== 4) return false;
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  if (parts[0] === 10) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  if (parts[0] === 192 && parts[1] === 168) return true;
  if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
  return false;
}

function isBlockedTunnelTargetIpAddress(ipRaw, allowLoopback = false) {
  if (isBlockedTargetIpAddress(ipRaw, allowLoopback)) return true;
  if (allowLoopback) return false;
  const raw = String(ipRaw || '').trim();
  const ip = raw.toLowerCase().replace(/^\[|\]$/g, '');
  if (net.isIP(ip) === 4) {
    return isPrivateOrCgnatIpv4(ip);
  }
  if (net.isIP(ip) === 6) {
    const bytes = parseIpv6AddressBytes(ip);
    if (!bytes) return true;
    if ((bytes[0] & 0xfe) === 0xfc) return true;
    const isAllZeroPrefix12 = bytes.slice(0, 12).every((b) => b === 0);
    const isAllZeroPrefix10 = bytes.slice(0, 10).every((b) => b === 0);
    const isAllZeroPrefix8 = bytes.slice(0, 8).every((b) => b === 0);
    if (isAllZeroPrefix10 && bytes[10] === 0xff && bytes[11] === 0xff) {
      return isPrivateOrCgnatIpv4(`${bytes[12]}.${bytes[13]}.${bytes[14]}.${bytes[15]}`);
    }
    if (isAllZeroPrefix8 && bytes[8] === 0xff && bytes[9] === 0xff && bytes[10] === 0 && bytes[11] === 0) {
      return isPrivateOrCgnatIpv4(`${bytes[12]}.${bytes[13]}.${bytes[14]}.${bytes[15]}`);
    }
    if (
      bytes[0] === 0x00 && bytes[1] === 0x64 && bytes[2] === 0xff && bytes[3] === 0x9b
      && bytes.slice(4, 12).every((b) => b === 0)
    ) {
      return isPrivateOrCgnatIpv4(`${bytes[12]}.${bytes[13]}.${bytes[14]}.${bytes[15]}`);
    }
    if (isAllZeroPrefix12) {
      return isPrivateOrCgnatIpv4(`${bytes[12]}.${bytes[13]}.${bytes[14]}.${bytes[15]}`);
    }
  }
  if (ip.startsWith('::ffff:')) {
    const tail = ip.slice(7);
    if (net.isIP(tail) === 4) {
      return isPrivateOrCgnatIpv4(tail);
    }
  }
  return false;
}

function validateWebhookTargetUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { ok: false, code: 'empty_url', error: '请填写有效的 Webhook 通知地址' };
  }
  if (trimmed.length > 2048) {
    return { ok: false, code: 'url_too_long', error: 'Webhook 地址长度超出上限' };
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, code: 'invalid_url', error: 'Webhook 地址格式无效' };
  }

  const proto = String(parsed.protocol || '').toLowerCase();
  if (proto !== 'https:' && proto !== 'http:') {
    return { ok: false, code: 'invalid_protocol', error: 'Webhook 仅支持 https:// 协议 (本地测试支持 http://127.0.0.1)' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, code: 'credentials_forbidden', error: 'Webhook 地址不允许内嵌用户名或密码凭据' };
  }

  const hostRaw = String(parsed.hostname || '').trim().toLowerCase();
  const host = hostRaw.replace(/^\[|\]$/g, '');
  if (!host) {
    return { ok: false, code: 'missing_host', error: 'Webhook 地址缺少有效主机名' };
  }

  const isExactLoopback = host === '127.0.0.1' || host === 'localhost' || host === '::1';
  if (proto === 'http:' && !isExactLoopback) {
    return { ok: false, code: 'https_required', error: '远程 Webhook 地址必须使用 https:// 协议' };
  }

  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    return { ok: false, code: 'ip_obfuscation_forbidden', error: '不允许使用整数或十六进制变形 IP 地址' };
  }
  if (/^[0-9.]+$/.test(host)) {
    const octets = host.split('.');
    if (octets.length !== 4 || octets.some((o) => !o || (o.length > 1 && o.startsWith('0')) || Number(o) > 255)) {
      return { ok: false, code: 'invalid_ipv4', error: 'Webhook IPv4 地址格式不合法' };
    }
  }

  if (isBlockedMetadataHostname(host)) {
    return { ok: false, code: 'metadata_host_forbidden', error: '禁止访问云元数据服务地址' };
  }

  if (!isExactLoopback && isBlockedTargetIpAddress(host, false)) {
    return { ok: false, code: 'ssrf_blocked_ip', error: '禁止访问链路本地、未指定或元数据网段地址' };
  }

  return {
    ok: true,
    url: parsed.toString(),
    parsed,
    isLoopback: isExactLoopback
  };
}

function maskSecretTokenPart(tokenStr) {
  const s = String(tokenStr || '');
  if (!s) return '';
  if (s.length <= 6) return `${WEBHOOK_MASK_MARKER}••`;
  return `${WEBHOOK_MASK_MARKER}${s.slice(-4)}`;
}

function maskWebhookUrl(rawUrl, providerHint = '') {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return WEBHOOK_MASK_MARKER;
  }

  const normProvider = typeof providerHint === 'string'
    ? providerHint.trim().toLowerCase()
    : (providerHint && typeof providerHint === 'object' && typeof providerHint.provider === 'string'
      ? providerHint.provider.trim().toLowerCase()
      : '');
  const hostLower = parsed.hostname.toLowerCase();
  const isBarkTarget = normProvider === 'bark' || hostLower.includes('day.app') || hostLower.includes('bark');
  const segs = parsed.pathname.split('/');
  let lastNonEmptyIdx = -1;
  for (let i = 0; i < segs.length; i++) {
    if (segs[i]) lastNonEmptyIdx = i;
  }
  let afterSecretAnchor = false;
  let barkKeyMasked = false;
  const maskedSegs = segs.map((seg, idx) => {
    if (!seg) return seg;
    const lower = seg.toLowerCase();
    if (/^bot\d+:[A-Za-z0-9_-]+$/i.test(seg)) {
      afterSecretAnchor = true;
      barkKeyMasked = true;
      return `bot${maskSecretTokenPart(seg.slice(3))}`;
    }
    if (SECRET_ANCHOR_SEGMENTS.has(lower)) {
      afterSecretAnchor = true;
      return seg;
    }
    if (isBarkTarget && lower === 'bark' && idx < lastNonEmptyIdx) {
      return seg;
    }
    if (STATIC_SAFE_PATH_WORDS.has(lower)) return seg;
    if (afterSecretAnchor) {
      if (VALID_PROVIDER_SET.has(lower)) return seg;
      barkKeyMasked = true;
      return maskSecretTokenPart(seg);
    }
    if (isBarkTarget && !barkKeyMasked) {
      barkKeyMasked = true;
      return maskSecretTokenPart(seg);
    }
    if (seg.length >= 16 && /[A-Za-z0-9_-]{16,}/.test(seg)) {
      return maskSecretTokenPart(seg);
    }
    return seg;
  });

  const queryParts = [];
  for (const [k, v] of parsed.searchParams.entries()) {
    const encK = encodeURIComponent(k);
    if (SENSITIVE_QUERY_KEY_RE.test(k) || (v && v.length >= 20)) {
      queryParts.push(`${encK}=${maskSecretTokenPart(v)}`);
    } else {
      queryParts.push(`${encK}=${encodeURIComponent(v)}`);
    }
  }

  const searchStr = queryParts.length ? `?${queryParts.join('&')}` : '';
  const hashStr = parsed.hash && parsed.hash.length > 1 ? `#${WEBHOOK_MASK_MARKER}` : '';
  return `${parsed.origin}${maskedSegs.join('/')}${searchStr}${hashStr}`;
}

function isMaskedWebhookUrl(urlStr) {
  if (typeof urlStr !== 'string') return false;
  return urlStr.includes(WEBHOOK_MASK_MARKER) || /\*{4,}/.test(urlStr);
}

function sanitizeWebhookEvents(rawEvents) {
  const ev = (rawEvents && typeof rawEvents === 'object' && !Array.isArray(rawEvents)) ? rawEvents : {};
  return {
    switchSucceeded: ev.switchSucceeded !== false,
    switchFailed: ev.switchFailed !== false,
    quotaLow: ev.quotaLow !== false,
    costBudgetWarning: ev.costBudgetWarning !== false,
    costBudgetExceeded: ev.costBudgetExceeded !== false
  };
}

function roundUsdAmount(val) {
  return Math.round(val * 10000) / 10000;
}

function sanitizeCostBudgetConfig(raw) {
  const src = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  const rawDaily = parseFiniteNumOrNull(src.dailyCapUSD);
  const rawMonthly = parseFiniteNumOrNull(src.monthlyCapUSD);
  const rawWarn = parseFiniteNumOrNull(src.warningPct);
  const dailyCapUSD = (rawDaily !== null && rawDaily > 0) ? roundUsdAmount(rawDaily) : 0;
  const monthlyCapUSD = (rawMonthly !== null && rawMonthly > 0) ? roundUsdAmount(rawMonthly) : 0;
  const warningPct = (rawWarn !== null && rawWarn >= 1 && rawWarn <= 99)
    ? Math.round(rawWarn)
    : DEFAULT_COST_BUDGET_CONFIG.warningPct;
  return {
    dailyCapUSD,
    monthlyCapUSD,
    warningPct
  };
}

function validateCostBudgetPatch(incomingRaw, existingBudget) {
  const base = sanitizeCostBudgetConfig(existingBudget);
  if (incomingRaw === undefined) {
    return { ok: true, costBudget: base };
  }
  if (incomingRaw === null) {
    return { ok: true, costBudget: { ...DEFAULT_COST_BUDGET_CONFIG } };
  }
  if (typeof incomingRaw !== 'object' || Array.isArray(incomingRaw)) {
    return { ok: false, code: 'invalid_cost_budget', error: '费用预算配置格式无效' };
  }

  let dailyCapUSD = base.dailyCapUSD;
  if (Object.prototype.hasOwnProperty.call(incomingRaw, 'dailyCapUSD')) {
    const v = incomingRaw.dailyCapUSD;
    if (v === null || v === undefined || (typeof v === 'string' && !v.trim())) {
      dailyCapUSD = 0;
    } else if (typeof v === 'boolean') {
      return { ok: false, code: 'invalid_cost_budget', error: '每日费用上限必须为大于等于 0 的有效数字' };
    } else {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0) {
        return { ok: false, code: 'invalid_cost_budget', error: '每日费用上限必须为大于等于 0 的有效数字' };
      }
      dailyCapUSD = n === 0 ? 0 : roundUsdAmount(n);
    }
  }

  let monthlyCapUSD = base.monthlyCapUSD;
  if (Object.prototype.hasOwnProperty.call(incomingRaw, 'monthlyCapUSD')) {
    const v = incomingRaw.monthlyCapUSD;
    if (v === null || v === undefined || (typeof v === 'string' && !v.trim())) {
      monthlyCapUSD = 0;
    } else if (typeof v === 'boolean') {
      return { ok: false, code: 'invalid_cost_budget', error: '每月费用上限必须为大于等于 0 的有效数字' };
    } else {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0) {
        return { ok: false, code: 'invalid_cost_budget', error: '每月费用上限必须为大于等于 0 的有效数字' };
      }
      monthlyCapUSD = n === 0 ? 0 : roundUsdAmount(n);
    }
  }

  let warningPct = base.warningPct;
  if (Object.prototype.hasOwnProperty.call(incomingRaw, 'warningPct')) {
    const v = incomingRaw.warningPct;
    if (v === null || v === undefined || (typeof v === 'string' && !v.trim())) {
      warningPct = DEFAULT_COST_BUDGET_CONFIG.warningPct;
    } else if (typeof v === 'boolean') {
      return { ok: false, code: 'invalid_warning_pct', error: '预警百分比必须在 1 到 99 之间' };
    } else {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 1 || n > 99) {
        return { ok: false, code: 'invalid_warning_pct', error: '预警百分比必须在 1 到 99 之间' };
      }
      warningPct = Math.round(n);
    }
  }

  return {
    ok: true,
    costBudget: {
      dailyCapUSD,
      monthlyCapUSD,
      warningPct
    }
  };
}

function sanitizeStoredWebhookConfig(raw) {
  const src = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  const provider = typeof src.provider === 'string' && VALID_PROVIDER_SET.has(src.provider.trim().toLowerCase())
    ? src.provider.trim().toLowerCase()
    : 'generic';
  const rawUrl = typeof src.url === 'string' ? src.url.trim() : '';
  let validUrl = '';
  if (rawUrl) {
    const check = validateWebhookTargetUrl(rawUrl);
    if (check.ok) validUrl = check.url;
  }
  const telegramChatId = typeof src.telegramChatId === 'string'
    ? src.telegramChatId.replace(/[\r\n\t<>]/g, '').trim().slice(0, 64)
    : '';
  return {
    enabled: Boolean(src.enabled && validUrl),
    provider,
    url: validUrl,
    telegramChatId,
    events: sanitizeWebhookEvents(src.events),
    costBudget: sanitizeCostBudgetConfig(src.costBudget)
  };
}

function toPublicWebhookConfig(raw) {
  const clean = sanitizeStoredWebhookConfig(raw);
  const masked = clean.url ? maskWebhookUrl(clean.url, clean.provider) : '';
  return {
    enabled: clean.enabled,
    provider: clean.provider,
    url: masked,
    maskedUrl: masked,
    hasUrl: Boolean(clean.url),
    telegramChatId: clean.telegramChatId,
    events: clean.events,
    costBudget: clean.costBudget
  };
}

function mergeWebhookConfigWithExisting(incoming, existingRaw) {
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
    return { ok: false, code: 'invalid_config', error: 'Webhook 配置格式无效' };
  }
  const existing = sanitizeStoredWebhookConfig(existingRaw);
  const provider = typeof incoming.provider === 'string'
    ? incoming.provider.trim().toLowerCase()
    : existing.provider;
  if (!VALID_PROVIDER_SET.has(provider)) {
    return { ok: false, code: 'invalid_provider', error: `不支持的 Webhook 平台模板: ${provider}` };
  }

  let resolvedUrl = existing.url;
  if (Object.prototype.hasOwnProperty.call(incoming, 'url')) {
    const candidate = String(incoming.url ?? '').trim();
    if (!candidate) {
      resolvedUrl = '';
    } else if (
      existing.url
      && (
        candidate === maskWebhookUrl(existing.url, existing.provider)
        || candidate === maskWebhookUrl(existing.url, provider)
        || candidate === maskWebhookUrl(existing.url)
      )
    ) {
      resolvedUrl = existing.url;
    } else {
      if (isMaskedWebhookUrl(candidate)) {
        return { ok: false, code: 'masked_without_existing', error: '请填写完整的 Webhook 地址后再保存' };
      }
      const check = validateWebhookTargetUrl(candidate);
      if (!check.ok) {
        return { ok: false, code: check.code, error: check.error };
      }
      resolvedUrl = check.url;
    }
  }

  const nextEnabled = typeof incoming.enabled === 'boolean' ? incoming.enabled : existing.enabled;
  if (nextEnabled && !resolvedUrl) {
    return { ok: false, code: 'empty_url', error: '启用 Webhook 通知前请先填写有效的通知地址' };
  }

  const telegramChatId = Object.prototype.hasOwnProperty.call(incoming, 'telegramChatId')
    ? String(incoming.telegramChatId ?? '').replace(/[\r\n\t<>]/g, '').trim().slice(0, 64)
    : existing.telegramChatId;
  const events = incoming.events
    ? sanitizeWebhookEvents({ ...existing.events, ...incoming.events })
    : existing.events;
  const budgetValidation = validateCostBudgetPatch(incoming.costBudget, existing.costBudget);
  if (!budgetValidation.ok) {
    return budgetValidation;
  }

  const merged = {
    enabled: Boolean(nextEnabled && resolvedUrl),
    provider,
    url: resolvedUrl,
    telegramChatId,
    events,
    costBudget: budgetValidation.costBudget
  };
  return {
    ok: true,
    config: merged,
    publicConfig: toPublicWebhookConfig(merged)
  };
}

function buildSafeWebhookEventPayload(eventInput = {}) {
  const rawEvent = String(eventInput.event || 'test_ping').trim().toLowerCase();
  const event = VALID_EVENTS.has(rawEvent) ? rawEvent : 'test_ping';
  const nowMs = parsePositiveMsOrNull(eventInput.nowMs) ?? Date.now();
  const remNum = parseFiniteNumOrNull(eventInput.remainingPct);
  const remainingPct = remNum !== null
    ? Math.max(0, Math.min(100, Math.round(remNum * 10) / 10))
    : null;
  const resetAtIso = (typeof eventInput.resetAtIso === 'string' && eventInput.resetAtIso.trim())
    ? scrubSensitiveText(eventInput.resetAtIso.trim(), 48)
    : null;
  const poolLabel = (typeof eventInput.poolLabel === 'string' && eventInput.poolLabel.trim())
    ? scrubSensitiveText(eventInput.poolLabel.trim(), 64)
    : null;
  const reason = (typeof eventInput.reason === 'string' && eventInput.reason.trim())
    ? scrubSensitiveText(eventInput.reason.trim(), 160)
    : null;

  const rawCostSrc = (eventInput.costBudget && typeof eventInput.costBudget === 'object' && !Array.isArray(eventInput.costBudget))
    ? eventInput.costBudget
    : eventInput;
  const rawPeriodCandidate = rawCostSrc.period !== undefined ? rawCostSrc.period : eventInput.budgetPeriod;
  const rawPeriod = typeof rawPeriodCandidate === 'string' ? rawPeriodCandidate.trim().toLowerCase() : '';
  const period = VALID_COST_PERIODS.has(rawPeriod) ? rawPeriod : null;
  const rawPeriodKeyCandidate = rawCostSrc.periodKey !== undefined ? rawCostSrc.periodKey : eventInput.budgetPeriodKey;
  const periodKey = (typeof rawPeriodKeyCandidate === 'string' && rawPeriodKeyCandidate.trim())
    ? scrubSensitiveText(rawPeriodKeyCandidate.trim(), 32)
    : null;
  const rawSpend = parseFiniteNumOrNull(rawCostSrc.currentSpendUSD);
  const currentSpendUSD = (rawSpend !== null && rawSpend >= 0) ? roundUsdAmount(rawSpend) : null;
  const rawCap = parseFiniteNumOrNull(rawCostSrc.budgetCapUSD);
  const budgetCapUSD = (rawCap !== null && rawCap >= 0) ? roundUsdAmount(rawCap) : null;
  const rawThreshold = parseFiniteNumOrNull(rawCostSrc.thresholdPct);
  const thresholdPct = (rawThreshold !== null && rawThreshold >= 0)
    ? Math.round(rawThreshold * 10) / 10
    : null;
  const rawUtil = parseFiniteNumOrNull(rawCostSrc.utilizationPct);
  const computedUtil = (rawUtil !== null && rawUtil >= 0)
    ? Math.round(rawUtil * 10) / 10
    : ((currentSpendUSD !== null && budgetCapUSD !== null && budgetCapUSD > 0)
      ? Math.round((currentSpendUSD / budgetCapUSD) * 1000) / 10
      : null);
  const isCostEvent = event === 'cost_budget_warning' || event === 'cost_budget_exceeded';
  const hasCostMeta = Boolean(period || periodKey || currentSpendUSD !== null || budgetCapUSD !== null || thresholdPct !== null);
  const costBudget = (isCostEvent || hasCostMeta)
    ? {
      period,
      periodKey,
      currentSpendUSD,
      budgetCapUSD,
      thresholdPct,
      utilizationPct: computedUtil
    }
    : null;

  return {
    event,
    fromAccount: eventInput.fromAccount ? maskEmailStrict(eventInput.fromAccount) : null,
    toAccount: eventInput.toAccount ? maskEmailStrict(eventInput.toAccount) : null,
    poolLabel,
    remainingPct,
    resetAtIso,
    reason,
    ...(costBudget ? { costBudget } : {}),
    timestampIso: new Date(nowMs).toISOString(),
    appVersion: String(eventInput.appVersion || PROJECT_VERSION || '1.0.60')
  };
}

function formatUsdForSummary(val) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '--';
  return `$${val.toFixed(2)}`;
}

function formatHumanSummary(safeData) {
  const ev = safeData.event;
  const poolPart = safeData.poolLabel
    ? `${safeData.poolLabel}${safeData.remainingPct !== null ? ` (${safeData.remainingPct}%)` : ''}`
    : (safeData.remainingPct !== null ? `${safeData.remainingPct}%` : '');
  const resetPart = safeData.resetAtIso ? ` · 重置: ${safeData.resetAtIso}` : '';

  if (ev === 'switch_succeeded') {
    const title = '[Antigravity] 自动切号已完成';
    const parts = [
      `账号: ${safeData.fromAccount || '--'} -> ${safeData.toAccount || '--'}`,
      poolPart ? `触发池: ${poolPart}` : '',
      safeData.reason ? `状态: ${safeData.reason}` : ''
    ].filter(Boolean);
    return { title, text: `${parts.join(' · ')}${resetPart}.` };
  }
  if (ev === 'switch_failed') {
    const title = '[Antigravity] 自动切号失败';
    const parts = [
      `当前账号: ${safeData.fromAccount || '--'}`,
      safeData.toAccount ? `目标账号: ${safeData.toAccount}` : '',
      poolPart ? `触发池: ${poolPart}` : '',
      safeData.reason ? `原因: ${safeData.reason}` : ''
    ].filter(Boolean);
    return { title, text: `${parts.join(' · ')}${resetPart}.` };
  }
  if (ev === 'quota_low') {
    const title = '[Antigravity] 账号低额度预警';
    const parts = [
      `账号: ${safeData.fromAccount || '--'}`,
      poolPart ? `监控池: ${poolPart}` : '',
      safeData.reason ? `说明: ${safeData.reason}` : ''
    ].filter(Boolean);
    return { title, text: `${parts.join(' · ')}${resetPart}.` };
  }
  if (ev === 'cost_budget_warning' || ev === 'cost_budget_exceeded') {
    const cb = safeData.costBudget || {};
    const periodLabel = cb.period === 'daily' ? '每日' : (cb.period === 'monthly' ? '每月' : '周期');
    const title = ev === 'cost_budget_exceeded'
      ? `[Antigravity] ${periodLabel}费用已达上限`
      : `[Antigravity] ${periodLabel}费用预算预警`;
    const periodPart = cb.periodKey ? `${periodLabel} (${cb.periodKey})` : periodLabel;
    const spendPart = cb.currentSpendUSD !== null && cb.budgetCapUSD !== null
      ? `当前花费: ${formatUsdForSummary(cb.currentSpendUSD)} / ${formatUsdForSummary(cb.budgetCapUSD)}`
      : (cb.currentSpendUSD !== null ? `当前花费: ${formatUsdForSummary(cb.currentSpendUSD)}` : '');
    const utilPart = cb.utilizationPct !== null ? `占比: ${cb.utilizationPct}%` : '';
    const threshPart = cb.thresholdPct !== null ? `阈值: ${cb.thresholdPct}%` : '';
    const parts = [
      `周期: ${periodPart}`,
      spendPart,
      utilPart,
      threshPart,
      safeData.reason ? `说明: ${safeData.reason}` : ''
    ].filter(Boolean);
    return { title, text: `${parts.join(' · ')}.` };
  }
  return {
    title: '[Antigravity] Webhook 连通性测试',
    text: `测试通知已送达 · 版本 v${safeData.appVersion} · 时间 ${safeData.timestampIso}.`
  };
}

function formatProviderRequest(providerRaw, targetUrl, safeData, telegramChatId = '') {
  const provider = VALID_PROVIDER_SET.has(providerRaw) ? providerRaw : 'generic';
  const { title, text } = formatHumanSummary(safeData);
  const combinedText = `${title}\n${text}`;
  let bodyObj;

  if (provider === 'bark') {
    bodyObj = {
      title,
      body: text,
      group: 'Antigravity',
      category: safeData.event
    };
  } else if (provider === 'telegram') {
    let chatId = String(telegramChatId || '').trim();
    try {
      const u = new URL(targetUrl);
      if (!chatId && u.searchParams.get('chat_id')) {
        chatId = String(u.searchParams.get('chat_id')).trim();
      }
    } catch { }
    bodyObj = {
      ...(chatId ? { chat_id: chatId } : {}),
      text: combinedText,
      disable_web_page_preview: true
    };
  } else if (provider === 'feishu') {
    bodyObj = {
      msg_type: 'text',
      content: { text: combinedText }
    };
  } else if (provider === 'wecom') {
    bodyObj = {
      msgtype: 'text',
      text: { content: combinedText }
    };
  } else if (provider === 'discord') {
    bodyObj = {
      content: `**${title}**\n${text}`
    };
  } else if (provider === 'slack') {
    const safeTitle = scrubSensitiveText(title, 150);
    const safeText = scrubSensitiveText(text, 2800);
    bodyObj = {
      text: `*${safeTitle}*\n${safeText}`,
      blocks: [
        {
          type: 'header',
          text: {
            type: 'plain_text',
            text: safeTitle,
            emoji: false
          }
        },
        {
          type: 'section',
          text: {
            type: 'mrkdwn',
            text: safeText
          }
        }
      ]
    };
  } else {
    bodyObj = {
      ...safeData,
      title,
      message: text
    };
  }

  let rawBody = JSON.stringify(bodyObj);
  rawBody = rawBody
    .replace(/\bya29\.[A-Za-z0-9._-]+/g, '[REDACTED_TOKEN]')
    .replace(/\b1\/\/[A-Za-z0-9._-]+/g, '[REDACTED_TOKEN]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, (m) => maskEmailStrict(m) || '[REDACTED_EMAIL]');

  return {
    provider,
    url: targetUrl,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'User-Agent': `AntigravityContextViewer/${safeData.appVersion}`
    },
    body: rawBody,
    bodyObject: JSON.parse(rawBody)
  };
}

function buildQuotaLowWindowKey(accountEmail, poolKey) {
  const normAcc = String(accountEmail || 'unknown').trim().toLowerCase();
  const normPool = String(poolKey || 'default').trim().toLowerCase();
  return `win:${normAcc}|${normPool}`;
}

function isQuotaLowNotificationAllowed({ accountEmail, poolKey, resetAtIso, nowMs = Date.now(), cooldownMs = QUOTA_LOW_MIN_COOLDOWN_MS }) {
  const safeNowMs = parsePositiveMsOrNull(nowMs) ?? Date.now();
  const normAcc = String(accountEmail || 'unknown').trim().toLowerCase();
  const normPool = String(poolKey || 'default').trim().toLowerCase();
  const normReset = String(resetAtIso || '').trim();

  const winKey = `win:${normAcc}|${normPool}`;
  const winExp = Number(quotaLowCooldownMap.get(winKey) || 0);
  if (winExp > safeNowMs) {
    return false;
  }

  if (normReset) {
    const parsedResetMs = Date.parse(normReset);
    const hasParsedReset = Number.isFinite(parsedResetMs) && parsedResetMs > 0;
    const cycleKey = `reset:${normAcc}|${normPool}|${normReset}`;
    const prevCycleExp = Number(quotaLowCooldownMap.get(cycleKey) || 0);
    if (prevCycleExp > safeNowMs) {
      return false;
    }
    if (hasParsedReset) {
      const lastResetKey = `lastReset:${normAcc}|${normPool}`;
      const prevMeta = quotaLowCooldownMap.get(lastResetKey);
      if (
        prevMeta
        && typeof prevMeta === 'object'
        && Number(prevMeta.expMs) > safeNowMs
        && Math.abs(parsedResetMs - Number(prevMeta.resetMs)) <= QUOTA_LOW_RESET_JITTER_TOLERANCE_MS
      ) {
        return false;
      }
    }
  }

  return true;
}

function commitQuotaLowNotification({ accountEmail, poolKey, resetAtIso, nowMs = Date.now(), cooldownMs = QUOTA_LOW_MIN_COOLDOWN_MS }) {
  const safeNowMs = parsePositiveMsOrNull(nowMs) ?? Date.now();
  const rawCd = parseFiniteNumOrNull(cooldownMs);
  const safeCooldownMs = (rawCd !== null && rawCd >= 0) ? rawCd : QUOTA_LOW_MIN_COOLDOWN_MS;
  const normAcc = String(accountEmail || 'unknown').trim().toLowerCase();
  const normPool = String(poolKey || 'default').trim().toLowerCase();
  const normReset = String(resetAtIso || '').trim();

  if (quotaLowCooldownMap.size > MAX_QUOTA_LOW_COOLDOWN_ENTRIES) {
    for (const [k, entry] of quotaLowCooldownMap.entries()) {
      const expMs = typeof entry === 'number' ? entry : Number(entry?.expMs || 0);
      if (expMs <= safeNowMs) quotaLowCooldownMap.delete(k);
    }
    while (quotaLowCooldownMap.size > MAX_QUOTA_LOW_COOLDOWN_ENTRIES) {
      const oldestKey = quotaLowCooldownMap.keys().next().value;
      if (oldestKey === undefined) break;
      quotaLowCooldownMap.delete(oldestKey);
    }
  }

  const winKey = `win:${normAcc}|${normPool}`;
  if (normReset) {
    const parsedResetMs = Date.parse(normReset);
    const hasParsedReset = Number.isFinite(parsedResetMs) && parsedResetMs > 0;
    const cycleExp = (hasParsedReset && parsedResetMs > safeNowMs)
      ? parsedResetMs
      : (safeNowMs + safeCooldownMs);
    const cycleKey = `reset:${normAcc}|${normPool}|${normReset}`;
    if (hasParsedReset) {
      const lastResetKey = `lastReset:${normAcc}|${normPool}`;
      quotaLowCooldownMap.set(lastResetKey, { resetMs: parsedResetMs, expMs: cycleExp });
    }
    quotaLowCooldownMap.set(cycleKey, cycleExp);
  }

  quotaLowCooldownMap.set(winKey, safeNowMs + safeCooldownMs);
}

function shouldAllowQuotaLowNotification(params) {
  if (!isQuotaLowNotificationAllowed(params)) {
    return false;
  }
  if (params?.commit !== false) {
    commitQuotaLowNotification(params);
  }
  return true;
}

function hashShortSha256(value) {
  const raw = String(value || '');
  if (!raw) return '';
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex').slice(0, 16);
}

function hashWebhookAccountKey(rawAccount) {
  const normalized = String(rawAccount || '').trim().toLowerCase();
  if (!normalized) return '';
  return `acct:${hashShortSha256(normalized)}`;
}

function normalizeWebhookBudgetPeriod(rawPeriod) {
  if (typeof rawPeriod !== 'string') return '';
  const normalized = rawPeriod.trim().toLowerCase();
  return VALID_COST_PERIODS.has(normalized) ? normalized : '';
}

function normalizeWebhookBudgetPeriodKey(rawPeriodKey) {
  if (typeof rawPeriodKey !== 'string') return '';
  const trimmed = rawPeriodKey.trim();
  if (!trimmed) return '';
  return scrubSensitiveText(trimmed, 32).toLowerCase();
}

function buildWebhookAlertDedupeKey({
  provider,
  urlObj,
  event,
  alertKey,
  dedupeKey,
  fromAccount,
  toAccount,
  poolKey,
  poolLabel,
  reason,
  costBudget,
  budgetPeriod,
  budgetPeriodKey,
  period,
  periodKey,
  telegramChatId
} = {}) {
  const explicit = String(alertKey || dedupeKey || '').trim();
  if (explicit) return `custom:${explicit.toLowerCase()}`;
  const rawCostObj = (costBudget && typeof costBudget === 'object' && !Array.isArray(costBudget))
    ? costBudget
    : null;
  const normalizedBudgetPeriod = normalizeWebhookBudgetPeriod(
    budgetPeriod !== undefined ? budgetPeriod : (rawCostObj?.period !== undefined ? rawCostObj.period : period)
  );
  const normalizedBudgetPeriodKey = normalizeWebhookBudgetPeriodKey(
    budgetPeriodKey !== undefined ? budgetPeriodKey : (rawCostObj?.periodKey !== undefined ? rawCostObj.periodKey : periodKey)
  );
  const baseTarget = urlObj ? `${urlObj.origin}${urlObj.pathname}`.toLowerCase() : '';
  const searchHash = (urlObj && urlObj.search) ? hashShortSha256(urlObj.search) : '';
  let effectiveChatId = String(telegramChatId || '').trim();
  if (!effectiveChatId && urlObj && urlObj.searchParams) {
    const queryChatId = urlObj.searchParams.get('chat_id');
    if (queryChatId) effectiveChatId = String(queryChatId).trim();
  }
  const chatHash = effectiveChatId ? hashShortSha256(effectiveChatId) : '';
  const targetParts = [baseTarget];
  if (searchHash) targetParts.push(`q:${searchHash}`);
  if (chatHash) targetParts.push(`chat:${chatHash}`);
  const targetId = targetParts.join('#');
  return [
    String(provider || 'generic').trim().toLowerCase(),
    String(event || '').trim().toLowerCase(),
    String(fromAccount || '').trim().toLowerCase(),
    String(toAccount || '').trim().toLowerCase(),
    String(poolKey || poolLabel || '').trim().toLowerCase(),
    String(reason || '').trim().toLowerCase(),
    normalizedBudgetPeriod,
    normalizedBudgetPeriodKey,
    targetId
  ].join('|');
}

function isAlertDispatchAllowed({ alertKey, nowMs = Date.now(), dedupeWindowMs = DEFAULT_ALERT_DEDUPE_WINDOW_MS }) {
  const safeNowMs = parsePositiveMsOrNull(nowMs) ?? Date.now();
  const rawWin = parseFiniteNumOrNull(dedupeWindowMs);
  const safeWinMs = rawWin !== null ? rawWin : DEFAULT_ALERT_DEDUPE_WINDOW_MS;
  if (safeWinMs <= 0) return true;
  const key = String(alertKey || '').trim();
  if (!key) return true;
  const prevExp = Number(alertDedupeMap.get(key) || 0);
  return prevExp <= safeNowMs;
}

function commitAlertDispatch({ alertKey, nowMs = Date.now(), dedupeWindowMs = DEFAULT_ALERT_DEDUPE_WINDOW_MS }) {
  const safeNowMs = parsePositiveMsOrNull(nowMs) ?? Date.now();
  const rawWin = parseFiniteNumOrNull(dedupeWindowMs);
  const safeWinMs = rawWin !== null ? rawWin : DEFAULT_ALERT_DEDUPE_WINDOW_MS;
  if (safeWinMs <= 0) return;
  const key = String(alertKey || '').trim();
  if (!key) return;

  if (alertDedupeMap.size > MAX_ALERT_DEDUPE_ENTRIES) {
    for (const [k, expMs] of alertDedupeMap.entries()) {
      if (Number(expMs) <= safeNowMs) alertDedupeMap.delete(k);
    }
    while (alertDedupeMap.size > MAX_ALERT_DEDUPE_ENTRIES) {
      const oldestKey = alertDedupeMap.keys().next().value;
      if (oldestKey === undefined) break;
      alertDedupeMap.delete(oldestKey);
    }
  }

  alertDedupeMap.set(key, safeNowMs + safeWinMs);
}

function shouldAllowAlertDispatch(params) {
  if (!isAlertDispatchAllowed(params)) {
    return false;
  }
  if (params?.commit !== false) {
    commitAlertDispatch(params);
  }
  return true;
}

function extractDnsErrorCode(err) {
  const rawCode = String(err?.code || '').trim().toUpperCase();
  if (rawCode) return rawCode;
  const msgMatch = /\b(ESSRFBLOCKED|ETIMEOUT|ETIMEDOUT|ESERVFAIL|ENOTFOUND|EAI_AGAIN|ENODATA|EAI_NONAME|EAI_FAIL|EREFUSED|ECONNREFUSED|ENETUNREACH|EHOSTUNREACH)\b/i.exec(
    String(err?.message || '')
  );
  return msgMatch ? msgMatch[1].toUpperCase() : '';
}

async function precheckWebhookDnsSsrf(cleanHost, isLoopback, lookupFn, timeoutMs, useTunnel = true, options = {}) {
  const normalizedHost = String(cleanHost || '').trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!normalizedHost) {
    return useTunnel
      ? { ok: false, code: 'webhook_dns_lookup_failed', error: 'Webhook DNS lookup failed before proxy tunnel' }
      : { ok: false, code: 'missing_host', error: 'Webhook 地址缺少有效主机名' };
  }
  if (isBlockedMetadataHostname(normalizedHost)) {
    return { ok: false, code: 'ssrf_blocked_ip', error: 'SSRF target IP blocked' };
  }
  const checkIpBlocked = useTunnel ? isBlockedTunnelTargetIpAddress : isBlockedTargetIpAddress;
  if (net.isIP(normalizedHost) || normalizedHost.includes('%')) {
    if (checkIpBlocked(normalizedHost, isLoopback)) {
      return { ok: false, code: 'ssrf_blocked_ip', error: 'SSRF target IP blocked' };
    }
    return { ok: true };
  }
  const effectiveLookup = typeof lookupFn === 'function' ? lookupFn : dns.lookup;
  const dnsTimeoutMs = Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.min(timeoutMs, 2000) : 2000;
  let timedOut = false;
  let lookupFailed = false;
  let lookupErr = null;
  let records = null;
  try {
    records = await new Promise((resolve, reject) => {
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        timedOut = true;
        resolve(null);
      }, dnsTimeoutMs);
      if (typeof timer.unref === 'function') timer.unref();
      const finish = (err, val) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (err) reject(err);
        else resolve(val);
      };
      try {
        const maybePromise = effectiveLookup(normalizedHost, { all: true, verbatim: true }, (err, addresses) => {
          finish(err, addresses);
        });
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then((val) => finish(null, val), (err) => finish(err));
        }
      } catch (syncErr) {
        finish(syncErr);
      }
    });
  } catch (err) {
    lookupFailed = true;
    lookupErr = err;
  }

  if (timedOut || lookupFailed) {
    const errCode = extractDnsErrorCode(lookupErr);
    if (errCode === 'ESSRFBLOCKED') {
      return { ok: false, code: 'ssrf_blocked_ip', error: 'SSRF target IP blocked' };
    }
    if (useTunnel) {
      const isDnsTimeoutErr = timedOut || errCode === 'ETIMEOUT' || errCode === 'ETIMEDOUT';
      const allowEncryptedRemoteDns = options && typeof options === 'object' && options.protocol
        ? String(options.protocol).toLowerCase() === 'https:'
        : true;
      if (
        !isDnsTimeoutErr
        && allowEncryptedRemoteDns
        && !isLoopback
        && isTrustedPublicWebhookHost(normalizedHost)
        && REMOTE_PROXY_DNS_FALLBACK_CODES.has(errCode)
      ) {
        return { ok: true, remoteDnsFallback: true };
      }
      return {
        ok: false,
        code: 'webhook_dns_lookup_failed',
        error: isDnsTimeoutErr
          ? 'Webhook DNS precheck timed out before proxy tunnel'
          : 'Webhook DNS lookup failed before proxy tunnel'
      };
    }
    return { ok: true };
  }

  const ipList = [];
  if (Array.isArray(records)) {
    for (const entry of records) {
      if (typeof entry === 'string' && entry.trim()) ipList.push(entry.trim());
      else if (entry && typeof entry.address === 'string' && entry.address.trim()) ipList.push(entry.address.trim());
    }
  } else if (typeof records === 'string' && records.trim()) {
    ipList.push(records.trim());
  } else if (records && typeof records.address === 'string' && records.address.trim()) {
    ipList.push(records.address.trim());
  }

  if (useTunnel && ipList.length === 0) {
    return {
      ok: false,
      code: 'webhook_dns_lookup_failed',
      error: 'Webhook DNS lookup returned no addresses before proxy tunnel'
    };
  }

  for (const addr of ipList) {
    if (checkIpBlocked(addr, isLoopback)) {
      return { ok: false, code: 'ssrf_blocked_ip', error: 'SSRF target IP blocked' };
    }
  }
  return { ok: true };
}

async function ensureWebhookSystemProxyWarmAsync(proxyMod, deadlineMs, options = {}, context = {}) {
  if (
    !proxyMod
    || options.useProxy === false
    || options.allowSystemProxyFallback === false
    || context.hasExplicitProxyUrl
    || context.hasPluginProxy
    || context.hasValidEnvProxy
    || context.hasCustomInterceptor
    || typeof context.customSyncExec === 'function'
  ) {
    return null;
  }
  const sysOptsRaw = context.sysOptsRaw;
  const customAsyncExec = context.customAsyncExec;
  const inIsolatedTest = context.inIsolatedTest;
  const remainMs = Math.max(100, deadlineMs - Date.now());
  const probeTimeoutMs = Math.min(remainMs, 1500);

  let effectiveEnv = options.env;
  if (inIsolatedTest && !customAsyncExec && effectiveEnv && typeof effectiveEnv === 'object' && !hasTestModeEnvFlag(effectiveEnv)) {
    effectiveEnv = { ...effectiveEnv, AG_METER_TEST_MODE: '1' };
  }

  const warmupOpts = {
    ...(sysOptsRaw || {}),
    ...(effectiveEnv ? { env: effectiveEnv } : {}),
    ...(options.platform ? { platform: options.platform } : {}),
    ...(options.allowSystemProxyProbeInTest === true ? { allowSystemProxyProbeInTest: true } : {}),
    timeoutMs: sysOptsRaw?.timeoutMs ?? probeTimeoutMs
  };
  if (typeof customAsyncExec === 'function') {
    warmupOpts.execFile = customAsyncExec;
    if (warmupOpts.force === undefined) warmupOpts.force = true;
    if (warmupOpts.bypassCache === undefined) warmupOpts.bypassCache = true;
    if (warmupOpts.updateCache === undefined) warmupOpts.updateCache = false;
  }

  try {
    if (typeof proxyMod.ensureSystemProxyDetectedAsync === 'function') {
      const detected = await proxyMod.ensureSystemProxyDetectedAsync(warmupOpts);
      if (detected && detected.detected && detected.proxyUrl) {
        return detected;
      }
      return null;
    }
    if (typeof proxyMod.refreshSystemProxyCacheAsync === 'function' && (typeof customAsyncExec === 'function' || !inIsolatedTest)) {
      const detected = await proxyMod.refreshSystemProxyCacheAsync(warmupOpts);
      if (detected && detected.detected && detected.proxyUrl) {
        return detected;
      }
    }
  } catch { }
  return null;
}

async function resolveWebhookProxyRoute(cleanHost, isLoopback, deadlineMs, options = {}) {
  const injectedProxyMod = (options._proxyMod && typeof options._proxyMod === 'object')
    ? options._proxyMod
    : ((options.proxyMod && typeof options.proxyMod === 'object') ? options.proxyMod : null);
  const proxyMod = injectedProxyMod || loadMeterProxySafe();
  const hostIsLoopback = isLoopback || Boolean(proxyMod && typeof proxyMod.isLoopbackHost === 'function' && proxyMod.isLoopbackHost(cleanHost));
  if (hostIsLoopback || options.useProxy === false || !proxyMod) {
    return { useTunnel: false, parsedProxy: null, strict: false, proxyMod };
  }

  const baseEnvForCfg = (options.env && typeof options.env === 'object') ? options.env : undefined;
  const stateDirEnvPatch = (typeof options.stateDir === 'string' && options.stateDir.trim())
    ? {
      ...(baseEnvForCfg || process.env || {}),
      AG_METER_STATE_DIR: options.stateDir.trim()
    }
    : baseEnvForCfg;
  const effectiveProxyConfigOptions = {
    ...(stateDirEnvPatch ? { env: stateDirEnvPatch } : {}),
    ...(options.platform ? { platform: options.platform } : {}),
    ...(options.homeDir ? { homeDir: options.homeDir } : {}),
    ...(options.proxyConfigOptions && typeof options.proxyConfigOptions === 'object' ? options.proxyConfigOptions : {})
  };

  const sysOptsRaw = (options.systemProxyOptions && typeof options.systemProxyOptions === 'object')
    ? options.systemProxyOptions
    : null;
  const customSyncExec = typeof options.execFileSync === 'function'
    ? options.execFileSync
    : (typeof sysOptsRaw?.execFileSync === 'function' ? sysOptsRaw.execFileSync : undefined);
  const customAsyncExec = typeof options.execFile === 'function'
    ? options.execFile
    : (typeof options.systemProxyExecFile === 'function'
      ? options.systemProxyExecFile
      : (typeof sysOptsRaw?.execFile === 'function' ? sysOptsRaw.execFile : undefined));
  const hasCustomInterceptor = Boolean(
    options.offlineOnly === true
    || typeof options.fetchImpl === 'function'
    || typeof options.fetch === 'function'
    || typeof options.transportFn === 'function'
    || typeof options.resolveProxy === 'function'
  );
  const hasExplicitProxyUrl = typeof options.proxyUrl === 'string' && options.proxyUrl.trim().length > 0;
  const targetEnv = (options.env && typeof options.env === 'object') ? options.env : (process.env || {});
  const rawEnvProxyCandidate = String(
    targetEnv.HTTPS_PROXY || targetEnv.https_proxy
    || targetEnv.HTTP_PROXY || targetEnv.http_proxy
    || targetEnv.ALL_PROXY || targetEnv.all_proxy
    || ''
  ).trim();
  const hasValidEnvProxy = Boolean(
    rawEnvProxyCandidate
    && (typeof proxyMod.parseAndValidateProxyUrl !== 'function'
      || proxyMod.parseAndValidateProxyUrl(
        /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(rawEnvProxyCandidate)
          ? rawEnvProxyCandidate
          : `http://${rawEnvProxyCandidate}`
      ).ok)
  );
  let hasPluginProxy = false;
  if (!hasExplicitProxyUrl && typeof proxyMod.detectProxyConfig === 'function') {
    try {
      const detectedCfg = proxyMod.detectProxyConfig(effectiveProxyConfigOptions);
      hasPluginProxy = Boolean(detectedCfg && detectedCfg.enabled && detectedCfg.httpProxy);
    } catch { }
  }

  const inIsolatedTest = isTestRuntimeEnv(options.env) && options.allowSystemProxyProbeInTest !== true;
  const warmSysProxy = await ensureWebhookSystemProxyWarmAsync(proxyMod, deadlineMs, options, {
    sysOptsRaw,
    customSyncExec,
    customAsyncExec,
    hasCustomInterceptor,
    hasExplicitProxyUrl,
    hasPluginProxy,
    hasValidEnvProxy,
    inIsolatedTest
  });

  const allowSyncProbe = options.allowSyncProbe === true || typeof customSyncExec === 'function';
  const safeSystemProxyOptions = allowSyncProbe
    ? sysOptsRaw
    : {
      ...(sysOptsRaw || {}),
      ...(options.platform ? { platform: options.platform } : {}),
      ...(options.env ? { env: options.env } : {}),
      preferCachedSystemProxy: true,
      execFileSync: () => ''
    };

  let proxyInfo = typeof proxyMod.resolveEffectiveProxyForRequest === 'function'
    ? proxyMod.resolveEffectiveProxyForRequest({
      useProxy: options.useProxy,
      proxyUrl: options.proxyUrl,
      noProxy: options.noProxy,
      proxyConfigOptions: effectiveProxyConfigOptions,
      allowSystemProxyFallback: options.allowSystemProxyFallback,
      env: options.env,
      platform: options.platform,
      execFileSync: allowSyncProbe ? customSyncExec : (() => ''),
      execFile: customAsyncExec,
      allowSyncProbe,
      systemProxyOptions: safeSystemProxyOptions
    })
    : { enabled: false, httpProxy: null, noProxy: '', proxySource: 'direct', strict: false };

  if (
    (!proxyInfo || !proxyInfo.enabled || !proxyInfo.httpProxy)
    && options.allowSystemProxyFallback !== false
    && warmSysProxy
    && warmSysProxy.detected
    && warmSysProxy.proxyUrl
  ) {
    proxyInfo = {
      enabled: true,
      httpProxy: warmSysProxy.proxyUrl,
      noProxy: warmSysProxy.noProxy || proxyMod.DEFAULT_NO_PROXY || '',
      proxySource: warmSysProxy.source === 'env' ? 'env_proxy' : 'system_proxy',
      strict: false
    };
  }

  if (!proxyInfo || !proxyInfo.enabled || !proxyInfo.httpProxy) {
    return { useTunnel: false, parsedProxy: null, strict: false, proxyMod };
  }

  const envObj = options.env || null;
  const explicitEnvNoProxy = envObj ? String(envObj.NO_PROXY || envObj.no_proxy || '').trim() : '';
  const effectiveNoProxy = options.noProxy !== undefined
    ? options.noProxy
    : (proxyInfo.proxySource === 'explicit_proxy' && explicitEnvNoProxy
      ? `${proxyInfo.noProxy || ''},${explicitEnvNoProxy}`
      : (proxyInfo.noProxy || ''));
  const bypassed = typeof proxyMod.matchesNoProxy === 'function'
    ? Boolean(proxyMod.matchesNoProxy(cleanHost, effectiveNoProxy))
    : false;
  if (bypassed) {
    return { useTunnel: false, parsedProxy: null, strict: false, bypassed: true, proxyMod };
  }

  const parsedProxy = typeof proxyMod.parseAndValidateProxyUrl === 'function'
    ? proxyMod.parseAndValidateProxyUrl(proxyInfo.httpProxy)
    : null;
  if (!parsedProxy || !parsedProxy.ok) {
    return {
      useTunnel: false,
      parsedProxy: null,
      strict: Boolean(proxyInfo.strict),
      invalidProxyError: parsedProxy?.error || 'Invalid proxy URL',
      proxyMod
    };
  }

  return {
    useTunnel: true,
    parsedProxy,
    strict: Boolean(proxyInfo.strict),
    proxySource: proxyInfo.proxySource || 'system_proxy',
    proxyMod
  };
}

function destroySocketSafe(sock) {
  if (!sock || sock.destroyed) return;
  try { sock.once('error', () => { }); } catch { }
  try { sock.destroy(); } catch { }
}

function postSingleHttpJson(urlObj, isLoopback, headers, bodyStr, timeoutMs = 5000, options = {}) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const deadlineMs = startedAt + timeoutMs;
    const isHttps = urlObj.protocol === 'https:';
    const mod = isHttps ? https : http;
    const cleanHost = urlObj.hostname.replace(/^\[|\]$/g, '');
    const targetPort = Number(urlObj.port) || (isHttps ? 443 : 80);
    const bodyBuf = Buffer.from(bodyStr, 'utf8');
    const timeoutLabel = timeoutMs === 5000 ? '5s' : `${timeoutMs}ms`;
    const activeDnsLookup = typeof options.dnsLookup === 'function'
      ? options.dnsLookup
      : (typeof options.lookup === 'function' ? options.lookup : dns.lookup);

    const safeLookup = (hostname, opts, cb) => {
      const callback = typeof opts === 'function' ? opts : cb;
      const lookupOpts = typeof opts === 'object' && opts ? opts : {};
      activeDnsLookup(hostname, lookupOpts, (err, address, family) => {
        if (err) return callback(err);
        if (Array.isArray(address)) {
          for (const entry of address) {
            if (isBlockedTargetIpAddress(entry?.address, isLoopback)) {
              const blockErr = new Error('SSRF DNS target IP blocked');
              blockErr.code = 'ESSRFBLOCKED';
              return callback(blockErr);
            }
          }
        } else if (isBlockedTargetIpAddress(address, isLoopback)) {
          const blockErr = new Error('SSRF DNS target IP blocked');
          blockErr.code = 'ESSRFBLOCKED';
          return callback(blockErr);
        }
        return callback(null, address, family);
      });
    };

    let settled = false;
    let inTunnelDnsPrecheck = false;
    let activeRes = null;
    let resEnded = false;
    let req = null;
    let hardTimer = null;
    let activeTunnelSocket = null;
    let activeTlsSocket = null;
    let tunnelAgent = null;
    const tunnelAbortController = typeof AbortController === 'function' ? new AbortController() : null;

    const clearHardTimer = () => {
      if (hardTimer) {
        clearTimeout(hardTimer);
        hardTimer = null;
      }
    };

    const destroyHandles = () => {
      clearHardTimer();
      if (tunnelAbortController && !tunnelAbortController.signal.aborted) {
        try { tunnelAbortController.abort(); } catch { }
      }
      try { activeRes?.destroy(); } catch { }
      try {
        if (req?.socket && !req.socket.destroyed) {
          req.socket.once('error', () => { });
          req.socket.destroy();
        }
      } catch { }
      try { req?.destroy(); } catch { }
      destroySocketSafe(activeTlsSocket);
      destroySocketSafe(activeTunnelSocket);
      if (tunnelAgent && typeof tunnelAgent.destroy === 'function') {
        try { tunnelAgent.destroy(); } catch { }
      }
      activeRes = null;
      req = null;
      activeTlsSocket = null;
      activeTunnelSocket = null;
      tunnelAgent = null;
    };

    const finish = (resObj) => {
      if (settled) return;
      settled = true;
      destroyHandles();
      resolve({
        ...resObj,
        durationMs: Math.max(1, Date.now() - startedAt)
      });
    };

    const failWithTimeout = () => {
      if (settled) return;
      if (inTunnelDnsPrecheck) {
        finish({
          ok: false,
          code: 'webhook_dns_lookup_failed',
          statusCode: 0,
          retryable: false,
          error: 'Webhook DNS precheck timed out before proxy tunnel'
        });
        return;
      }
      finish({ ok: false, code: 'timeout', statusCode: 0, retryable: true, error: `Request timed out (${timeoutLabel})` });
    };

    hardTimer = setTimeout(failWithTimeout, timeoutMs);
    if (typeof hardTimer.unref === 'function') hardTimer.unref();

    const dispatchHttpRequest = (tunnelSocket) => {
      if (settled) {
        destroySocketSafe(tunnelSocket);
        return;
      }
      activeTunnelSocket = tunnelSocket || null;
      const remainingMs = deadlineMs - Date.now();
      if (remainingMs <= 0) {
        failWithTimeout();
        return;
      }

      try {
        const reqOpts = {
          protocol: urlObj.protocol,
          hostname: cleanHost,
          port: targetPort,
          path: `${urlObj.pathname}${urlObj.search}`,
          method: 'POST',
          headers: {
            ...headers,
            'Content-Length': bodyBuf.length
          },
          agent: false
        };

        if (isHttps) {
          if (options.ca) reqOpts.ca = options.ca;
          if (typeof options.rejectUnauthorized === 'boolean') {
            reqOpts.rejectUnauthorized = options.rejectUnauthorized;
          }
        }

        if (tunnelSocket) {
          let tunnelConsumed = false;
          tunnelAgent = new mod.Agent({ keepAlive: false });
          tunnelAgent.createConnection = () => {
            if (tunnelConsumed) {
              const dupErr = new Error('Proxy tunnel socket already consumed');
              destroySocketSafe(tunnelSocket);
              throw dupErr;
            }
            tunnelConsumed = true;
            if (!isHttps) return tunnelSocket;
            try {
              const tlsOpts = { socket: tunnelSocket };
              if (!net.isIP(cleanHost)) tlsOpts.servername = cleanHost;
              if (options.ca) tlsOpts.ca = options.ca;
              if (typeof options.rejectUnauthorized === 'boolean') {
                tlsOpts.rejectUnauthorized = options.rejectUnauthorized;
              }
              activeTlsSocket = tls.connect(tlsOpts);
              activeTlsSocket.once('error', () => {
                destroySocketSafe(tunnelSocket);
              });
              activeTlsSocket.once('close', () => {
                destroySocketSafe(tunnelSocket);
              });
              return activeTlsSocket;
            } catch (tlsInitErr) {
              destroySocketSafe(tunnelSocket);
              throw tlsInitErr;
            }
          };
          reqOpts.agent = tunnelAgent;
        } else {
          reqOpts.lookup = safeLookup;
        }

        req = mod.request(reqOpts, (res) => {
          if (settled) {
            try { res.destroy(); } catch { }
            destroySocketSafe(tunnelSocket);
            destroyHandles();
            return;
          }
          activeRes = res;
          const chunks = [];
          let total = 0;
          res.on('data', (chunk) => {
            if (total < 2048) {
              chunks.push(chunk);
              total += chunk.length;
            }
          });
          res.on('end', () => {
            resEnded = true;
            const statusCode = Number(res.statusCode || 0);
            const ok = statusCode >= 200 && statusCode < 300;
            const snippet = Buffer.concat(chunks).toString('utf8').slice(0, 200);
            finish({
              ok,
              code: ok ? null : 'http_status',
              statusCode,
              retryable: statusCode === 429 || statusCode >= 500,
              error: ok ? null : `HTTP ${statusCode}${snippet ? ` · ${scrubSensitiveText(snippet, 120)}` : ''}`
            });
          });
          res.on('aborted', () => {
            if (!settled && !resEnded) {
              finish({ ok: false, code: 'network_error', statusCode: 0, retryable: true, error: 'Response aborted before completion' });
            }
          });
          res.on('close', () => {
            if (!settled && !resEnded) {
              finish({ ok: false, code: 'network_error', statusCode: 0, retryable: true, error: 'Connection closed before response ended' });
            }
          });
          res.on('error', (err) => {
            finish({
              ok: false,
              code: 'network_error',
              statusCode: 0,
              retryable: true,
              error: scrubSensitiveText(err?.message || 'Response stream failed', 120)
            });
          });
        });

        req.setTimeout(remainingMs, failWithTimeout);

        req.on('error', (err) => {
          const isSsrf = err && err.code === 'ESSRFBLOCKED';
          finish({
            ok: false,
            code: isSsrf ? 'ssrf_blocked_ip' : 'network_error',
            statusCode: 0,
            retryable: !isSsrf,
            error: isSsrf ? 'SSRF target IP blocked' : scrubSensitiveText(err?.message || 'Network connection failed', 120)
          });
        });

        req.write(bodyBuf);
        req.end();
      } catch (err) {
        finish({
          ok: false,
          code: 'network_error',
          statusCode: 0,
          retryable: true,
          error: scrubSensitiveText(err?.message || 'Network connection failed', 120)
        });
      }
    };

    (async () => {
      try {
        const route = await resolveWebhookProxyRoute(cleanHost, isLoopback, deadlineMs, options);
        if (settled) return;

        if (route.invalidProxyError && route.strict) {
          finish({
            ok: false,
            code: 'network_error',
            statusCode: 0,
            retryable: false,
            error: scrubSensitiveText(route.invalidProxyError, 120)
          });
          return;
        }

        if (route.useTunnel && route.parsedProxy && route.proxyMod) {
          const precheckRemainMs = deadlineMs - Date.now();
          if (precheckRemainMs <= 0) {
            finish({
              ok: false,
              code: 'webhook_dns_lookup_failed',
              statusCode: 0,
              retryable: false,
              error: 'Webhook DNS precheck timed out before proxy tunnel'
            });
            return;
          }
          const customDnsTimeoutMs = parseFiniteNumOrNull(options.dnsTimeoutMs);
          const effectiveDnsTimeoutMs = (customDnsTimeoutMs !== null && customDnsTimeoutMs > 0)
            ? Math.min(precheckRemainMs, customDnsTimeoutMs)
            : precheckRemainMs;
          inTunnelDnsPrecheck = true;
          const dnsCheck = await precheckWebhookDnsSsrf(
            cleanHost,
            isLoopback,
            activeDnsLookup,
            effectiveDnsTimeoutMs,
            route.useTunnel,
            { protocol: urlObj.protocol }
          );
          inTunnelDnsPrecheck = false;
          if (settled) return;
          if (!dnsCheck.ok) {
            finish({
              ok: false,
              code: dnsCheck.code || 'ssrf_blocked_ip',
              statusCode: 0,
              retryable: false,
              error: dnsCheck.error || 'SSRF target IP blocked'
            });
            return;
          }

          const tunnelTimeoutMs = deadlineMs - Date.now();
          if (tunnelTimeoutMs <= 0) {
            failWithTimeout();
            return;
          }

          const parsedProxy = route.parsedProxy;
          const isSocks = parsedProxy.isSocks || parsedProxy.protocol === 'socks5:' || parsedProxy.protocol === 'socks5h:';
          const openTunnelFn = isSocks ? route.proxyMod.openSocks5Tunnel : route.proxyMod.openHttpConnectTunnel;
          if (typeof openTunnelFn !== 'function') {
            dispatchHttpRequest(null);
            return;
          }

          let tunnelSocket = null;
          const tunnelSignal = tunnelAbortController ? tunnelAbortController.signal : null;
          try {
            tunnelSocket = isSocks
              ? await openTunnelFn(parsedProxy, cleanHost, targetPort, tunnelTimeoutMs, tunnelSignal)
              : await openTunnelFn(parsedProxy, cleanHost, targetPort, tunnelTimeoutMs, {
                ca: options.proxyCa || options.ca,
                rejectUnauthorized: options.proxyRejectUnauthorized,
                ...(tunnelSignal ? { signal: tunnelSignal } : {})
              });
          } catch (tunnelErr) {
            if (settled) return;
            const errMsg = String(tunnelErr?.message || '');
            const isTimeoutErr = /超时|timeout|ETIMEDOUT/i.test(errMsg)
              || tunnelErr?.code === 'ETIMEDOUT'
              || tunnelErr?.code === 'ABORT_ERR';
            if (isTimeoutErr) {
              failWithTimeout();
              return;
            }
            const isLocalProxyUnreachable = !route.strict
              && options.allowDirectFallback !== false
              && /ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|EADDRNOTAVAIL|连接失败|握手完成前意外关闭/i.test(errMsg);
            if (isLocalProxyUnreachable) {
              dispatchHttpRequest(null);
              return;
            }
            finish({
              ok: false,
              code: 'network_error',
              statusCode: 0,
              retryable: true,
              error: scrubSensitiveText(errMsg || 'Proxy tunnel failed', 120)
            });
            return;
          }

          if (tunnelSocket && typeof tunnelSocket.on === 'function') {
            tunnelSocket.on('error', () => { });
          }
          if (settled) {
            destroySocketSafe(tunnelSocket);
            return;
          }
          dispatchHttpRequest(tunnelSocket);
          return;
        }

        dispatchHttpRequest(null);
      } catch (err) {
        finish({
          ok: false,
          code: 'network_error',
          statusCode: 0,
          retryable: true,
          error: scrubSensitiveText(err?.message || 'Network connection failed', 120)
        });
      }
    })();
  });
}

async function sendWebhookNotification(configRaw, eventInput = {}, options = {}) {
  const urlCheck = validateWebhookTargetUrl(configRaw?.url);
  if (!urlCheck.ok) {
    return { ok: false, skipped: false, code: urlCheck.code, error: urlCheck.error };
  }

  const provider = typeof configRaw?.provider === 'string' && VALID_PROVIDER_SET.has(configRaw.provider.trim().toLowerCase())
    ? configRaw.provider.trim().toLowerCase()
    : 'generic';
  const events = sanitizeWebhookEvents(configRaw?.events);
  const rawFromAccountSource = eventInput.rawAccountKey || eventInput.fromAccount || '';
  const fromAccountFingerprint = rawFromAccountSource ? hashWebhookAccountKey(rawFromAccountSource) : '';
  const rawToAccountSource = eventInput.rawToAccountKey || eventInput.toAccount || '';
  const toAccountFingerprint = rawToAccountSource ? hashWebhookAccountKey(rawToAccountSource) : '';
  const safeData = buildSafeWebhookEventPayload(eventInput);
  const effectiveFromAccountKey = fromAccountFingerprint || safeData.fromAccount || '';
  const effectiveToAccountKey = toAccountFingerprint || safeData.toAccount || '';
  const explicitNowMs = parsePositiveMsOrNull(eventInput.nowMs);
  const checkNowMs = explicitNowMs ?? Date.now();

  let quotaLowCommitParams = null;
  let quotaLowLockKey = null;
  let dedupeCommitParams = null;
  let dedupeLockKey = null;

  if (safeData.event !== 'test_ping') {
    if (!configRaw?.enabled) {
      return { ok: true, skipped: true, reason: 'webhook_disabled' };
    }
    if (safeData.event === 'switch_succeeded' && !events.switchSucceeded) {
      return { ok: true, skipped: true, reason: 'event_disabled' };
    }
    if (safeData.event === 'switch_failed' && !events.switchFailed) {
      return { ok: true, skipped: true, reason: 'event_disabled' };
    }
    if (safeData.event === 'cost_budget_warning' && !events.costBudgetWarning) {
      return { ok: true, skipped: true, reason: 'event_disabled' };
    }
    if (safeData.event === 'cost_budget_exceeded' && !events.costBudgetExceeded) {
      return { ok: true, skipped: true, reason: 'event_disabled' };
    }
    if (safeData.event === 'quota_low') {
      if (!events.quotaLow) {
        return { ok: true, skipped: true, reason: 'event_disabled' };
      }
      const rawCooldownMs = parseFiniteNumOrNull(options.cooldownMs);
      const qAccount = effectiveFromAccountKey;
      const qPool = eventInput.poolKey || safeData.poolLabel;
      const qParams = {
        accountEmail: qAccount,
        poolKey: qPool,
        resetAtIso: safeData.resetAtIso,
        nowMs: checkNowMs,
        ...(rawCooldownMs !== null && rawCooldownMs >= 0 ? { cooldownMs: rawCooldownMs } : {})
      };
      const qLockKey = buildQuotaLowWindowKey(qAccount, qPool);
      if (quotaLowInFlightSet.has(qLockKey) || !isQuotaLowNotificationAllowed(qParams)) {
        return { ok: true, skipped: true, reason: 'quota_low_cooldown' };
      }
      quotaLowCommitParams = qParams;
      quotaLowLockKey = qLockKey;
    }

    const rawDedupeMs = parseFiniteNumOrNull(options.dedupeWindowMs);
    const effectiveDedupeWinMs = rawDedupeMs !== null ? rawDedupeMs : DEFAULT_ALERT_DEDUPE_WINDOW_MS;
    const dedupeKey = buildWebhookAlertDedupeKey({
      provider,
      urlObj: urlCheck.parsed,
      event: safeData.event,
      alertKey: options.alertKey || eventInput.alertKey,
      dedupeKey: options.dedupeKey || eventInput.dedupeKey,
      fromAccount: effectiveFromAccountKey,
      toAccount: effectiveToAccountKey,
      poolKey: eventInput.poolKey,
      poolLabel: safeData.poolLabel,
      reason: safeData.reason,
      costBudget: safeData.costBudget,
      budgetPeriod: safeData.costBudget?.period ?? eventInput.budgetPeriod,
      budgetPeriodKey: safeData.costBudget?.periodKey ?? eventInput.budgetPeriodKey,
      telegramChatId: configRaw?.telegramChatId || ''
    });
    const dParams = {
      alertKey: dedupeKey,
      nowMs: checkNowMs,
      ...(rawDedupeMs !== null && rawDedupeMs >= 0 ? { dedupeWindowMs: rawDedupeMs } : {})
    };
    if (effectiveDedupeWinMs > 0 && dedupeKey) {
      if (alertDedupeInFlightSet.has(dedupeKey) || !isAlertDispatchAllowed(dParams)) {
        return { ok: true, skipped: true, reason: 'alert_deduped' };
      }
      dedupeCommitParams = dParams;
      dedupeLockKey = dedupeKey;
    }
  }

  const formatted = formatProviderRequest(provider, urlCheck.url, safeData, configRaw?.telegramChatId || '');
  const rawTimeoutMs = parseFiniteNumOrNull(options.timeoutMs);
  const timeoutMs = (rawTimeoutMs !== null && rawTimeoutMs > 0)
    ? Math.min(10000, rawTimeoutMs)
    : 5000;
  const rawRetryDelayMs = parseFiniteNumOrNull(options.retryDelayMs);
  const retryDelayMs = (rawRetryDelayMs !== null && rawRetryDelayMs >= 0)
    ? rawRetryDelayMs
    : 1500;
  const maxRetries = Number.isInteger(options.maxRetries) ? Math.max(0, Math.min(1, options.maxRetries)) : 1;

  if (quotaLowLockKey) quotaLowInFlightSet.add(quotaLowLockKey);
  if (dedupeLockKey) alertDedupeInFlightSet.add(dedupeLockKey);

  try {
    let lastRes = null;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      lastRes = await postSingleHttpJson(urlCheck.parsed, urlCheck.isLoopback, formatted.headers, formatted.body, timeoutMs, options);
      if (lastRes.ok || !lastRes.retryable || attempt >= maxRetries) {
        if (lastRes.ok) {
          const commitNowMs = explicitNowMs ?? Date.now();
          if (quotaLowCommitParams) {
            commitQuotaLowNotification({ ...quotaLowCommitParams, nowMs: commitNowMs });
          }
          if (dedupeCommitParams) {
            commitAlertDispatch({ ...dedupeCommitParams, nowMs: commitNowMs });
          }
        }
        return {
          ok: lastRes.ok,
          skipped: false,
          code: lastRes.ok ? null : (lastRes.code || 'network_error'),
          provider,
          event: safeData.event,
          statusCode: lastRes.statusCode,
          durationMs: lastRes.durationMs,
          attempts: attempt + 1,
          error: lastRes.error || null
        };
      }
      if (retryDelayMs > 0) {
        await new Promise((r) => {
          const t = setTimeout(r, retryDelayMs);
          if (typeof t.unref === 'function') t.unref();
        });
      }
    }
    return {
      ok: false,
      skipped: false,
      code: lastRes?.code || 'network_error',
      provider,
      event: safeData.event,
      statusCode: lastRes?.statusCode || 0,
      durationMs: lastRes?.durationMs || 0,
      attempts: maxRetries + 1,
      error: lastRes?.error || 'Network connection failed'
    };
  } finally {
    if (quotaLowLockKey) quotaLowInFlightSet.delete(quotaLowLockKey);
    if (dedupeLockKey) alertDedupeInFlightSet.delete(dedupeLockKey);
  }
}

module.exports = {
  WEBHOOK_PROVIDERS,
  TRUSTED_PUBLIC_WEBHOOK_HOSTS,
  DEFAULT_COST_BUDGET_CONFIG,
  DEFAULT_WEBHOOK_CONFIG,
  WEBHOOK_MASK_MARKER,
  QUOTA_LOW_MIN_COOLDOWN_MS,
  DEFAULT_ALERT_DEDUPE_WINDOW_MS,
  maskEmailStrict,
  scrubSensitiveText,
  isTrustedPublicWebhookHost,
  isBlockedTargetIpAddress,
  isBlockedTunnelTargetIpAddress,
  validateWebhookTargetUrl,
  maskWebhookUrl,
  isMaskedWebhookUrl,
  sanitizeCostBudgetConfig,
  sanitizeStoredWebhookConfig,
  toPublicWebhookConfig,
  mergeWebhookConfigWithExisting,
  buildSafeWebhookEventPayload,
  formatHumanSummary,
  formatProviderRequest,
  shouldAllowQuotaLowNotification,
  hashWebhookAccountKey,
  buildWebhookAlertDedupeKey,
  precheckWebhookDnsSsrf,
  resolveWebhookProxyRoute,
  shouldAllowAlertDispatch,
  resetWebhookCooldownForTest,
  sendWebhookNotification
};
