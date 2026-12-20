'use strict';

/**
 * 自动切号与低额度预警 Webhook 通知引擎 (meter-webhook.js)
 * 职责:
 * 1. 支持 6 种平台模板 (generic / bark / telegram / feishu / wecom / discord) 载荷格式化.
 * 2. 严格 SSRF 防护: 仅允许 https: (http: 仅限 127.0.0.1 / localhost / ::1), 拦截内嵌凭据、云元数据与链路本地地址及 DNS 重绑定.
 * 3. 绝对零敏感数据泄漏: 严格白名单字段, 邮箱强制打码, 剥离 OAuth 令牌与本机路径, 配置回显 URL 敏感段自动掩码防窥.
 * 4. 纯 Node 内置 http/https 非阻塞发送: 5s 超时, 失败最多延迟 1.5s 重试 1 次, quota_low 同 resetAtIso 周期与 30 分钟冷却防轰炸.
 */

const http = require('http');
const https = require('https');
const dns = require('dns');
const net = require('net');
const { URL } = require('url');
const { PROJECT_VERSION } = require('./modules-config');

const WEBHOOK_PROVIDERS = Object.freeze([
  'generic',
  'bark',
  'telegram',
  'feishu',
  'wecom',
  'discord'
]);

const VALID_PROVIDER_SET = new Set(WEBHOOK_PROVIDERS);
const VALID_EVENTS = new Set(['switch_succeeded', 'switch_failed', 'quota_low', 'test_ping']);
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

const DEFAULT_WEBHOOK_CONFIG = Object.freeze({
  enabled: false,
  provider: 'generic',
  url: '',
  telegramChatId: '',
  events: Object.freeze({
    switchSucceeded: true,
    switchFailed: true,
    quotaLow: true
  })
});

const SENSITIVE_QUERY_KEY_RE = /^(?:key|token|access_token|secret|webhook|webhook_key|auth|auth_token|sig|sign|signature|api_key|apikey|bot_token|appsecret|client_secret|pass|password|x-api-key)$/i;
const STATIC_SAFE_PATH_WORDS = new Set([
  'api', 'v1', 'v2', 'v3', 'bot', 'webhooks', 'webhook', 'hook', 'hooks',
  'send', 'push', 'message', 'messages', 'sendmessage', 'open-apis',
  'cgi-bin', 'notify', 'notification', 'notifications', 'antigravity', 'services', 'robot'
]);
const SECRET_PRECEDING_SEGMENTS = new Set(['hook', 'hooks', 'webhook', 'webhooks', 'secret', 'secrets', 'token', 'tokens']);

const quotaLowCooldownMap = new Map();
const alertDedupeMap = new Map();

function resetWebhookCooldownForTest() {
  quotaLowCooldownMap.clear();
  alertDedupeMap.clear();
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
  // 优先脱敏日志/错误中的完整 URL 敏感路径段与 Query Token
  s = s.replace(/https?:\/\/[^\s"'<>)\]]+/gi, (matched) => {
    const trailingMatch = /[.,;:!?]+$/.exec(matched);
    const trailing = trailingMatch ? trailingMatch[0] : '';
    const core = trailing ? matched.slice(0, -trailing.length) : matched;
    return `${maskWebhookUrl(core)}${trailing}`;
  });
  // 剥离常见 Google / JWT / Bearer 令牌模式
  s = s.replace(/\bya29\.[A-Za-z0-9._-]+/g, '[REDACTED_TOKEN]');
  s = s.replace(/\b1\/\/[A-Za-z0-9._-]+/g, '[REDACTED_TOKEN]');
  s = s.replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]*)?/g, '[REDACTED_JWT]');
  s = s.replace(/\bGOCSPX-[A-Za-z0-9._-]+/g, '[REDACTED_SECRET]');
  s = s.replace(/\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, '[REDACTED_AUTH]');
  s = s.replace(/\b(?:access_token|refresh_token|id_token|client_secret|oauth_token)\s*[:=]\s*[^\s,;'"&]+/gi, '[REDACTED_AUTH]');
  // 脱敏裸露的 Webhook Query Token / Secret 键值对
  s = s.replace(
    /([?&]|\b)(key|token|secret|webhook_key|auth_token|sig|sign|signature|api_key|apikey|bot_token|appsecret|pass|password)=([^\s&,;'"<>]+)/gi,
    (_m, prefix, k, v) => `${prefix}${k}=${maskSecretTokenPart(v)}`
  );
  // 强制打码任何未打码完整邮箱
  s = s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, (m) => maskEmailStrict(m) || '[REDACTED_EMAIL]');
  // 剥离 Windows 与 POSIX 本机文件系统路径
  s = s.replace(/\b[A-Za-z]:\\[^\s"'<>|]+/g, '[REDACTED_PATH]');
  s = s.replace(/(^|[\s"'(=])(\/(?:Users|home|var|tmp|private|etc|opt|mnt|Volumes|Applications|root)\/[^\s"')<>]+)/g, '$1[REDACTED_PATH]');
  s = s.replace(/\s+/g, ' ').trim();
  return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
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
    if (parts[0] === 0) return true; // 0.0.0.0/8
    if (parts[0] === 169 && parts[1] === 254) return true; // 169.254.0.0/16 云元数据与链路本地
    if (parts[0] === 100 && parts[1] === 100 && parts[2] === 100 && parts[3] === 200) return true; // 阿里云 ECS 元数据 100.100.100.200
    if (parts[0] === 127) return !allowLoopback || ip !== '127.0.0.1';
    return false;
  }

  if (net.isIP(ip) === 6) {
    let normIp = ip;
    try {
      normIp = new URL(`http://[${ip}]/`).hostname.slice(1, -1).toLowerCase();
    } catch {
      return true;
    }
    if (normIp === '::1') return !allowLoopback;
    if (normIp === '::') return true;
    if (normIp === 'fd00:ec2::254') return true; // AWS IPv6 IMDSv2 云元数据地址
    if (/^fe[89ab][0-9a-f]:/i.test(normIp)) return true; // fe80::/10 链路本地

    // IPv4-mapped IPv6 (::ffff:w.x.y.z / ::ffff:hi16:lo16) 与已废弃 IPv4-compatible IPv6 (::hi16:lo16)
    if (normIp.startsWith('::ffff:')) {
      const tail = normIp.slice(7);
      if (net.isIP(tail) === 4) {
        return isBlockedTargetIpAddress(tail, allowLoopback);
      }
      const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(tail);
      if (hexMatch) {
        const hi = parseInt(hexMatch[1], 16);
        const lo = parseInt(hexMatch[2], 16);
        const mappedIpv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isBlockedTargetIpAddress(mappedIpv4, allowLoopback);
      }
      return true;
    }
    const compatMatch = /^::([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(normIp);
    if (compatMatch) {
      const hi = parseInt(compatMatch[1], 16);
      const lo = parseInt(compatMatch[2], 16);
      const compatIpv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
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

  // 拒绝十进制/十六进制变形整数 IP 或含八进制前导零的点分 IP
  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    return { ok: false, code: 'ip_obfuscation_forbidden', error: '不允许使用整数或十六进制变形 IP 地址' };
  }
  if (/^[0-9.]+$/.test(host)) {
    const octets = host.split('.');
    if (octets.length !== 4 || octets.some((o) => !o || (o.length > 1 && o.startsWith('0')) || Number(o) > 255)) {
      return { ok: false, code: 'invalid_ipv4', error: 'Webhook IPv4 地址格式不合法' };
    }
  }

  if (
    host === 'metadata.google.internal'
    || host === 'metadata'
    || host === 'instance-data'
    || host.endsWith('.metadata.google.internal')
  ) {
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

function maskWebhookUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return WEBHOOK_MASK_MARKER;
  }

  const hostLower = parsed.hostname.toLowerCase();
  const segs = parsed.pathname.split('/');
  const maskedSegs = segs.map((seg, idx) => {
    if (!seg) return seg;
    const lower = seg.toLowerCase();
    if (STATIC_SAFE_PATH_WORDS.has(lower)) return seg;
    // Telegram /bot<id>:<secret>/sendMessage
    if (/^bot\d+:[A-Za-z0-9_-]+$/i.test(seg)) {
      return `bot${maskSecretTokenPart(seg.slice(3))}`;
    }
    // Discord /api/webhooks/<id>/<token>
    if (idx >= 3 && segs[idx - 2]?.toLowerCase() === 'webhooks') {
      return maskSecretTokenPart(seg);
    }
    // Slack /services/<T>/<B>/<secret>
    if (idx >= 2 && segs[idx - 3]?.toLowerCase() === 'services') {
      return maskSecretTokenPart(seg);
    }
    // 飞书 /open-apis/bot/v2/hook/<uuid> 或通用 /hooks/<secret> /secret/<val> /token/<val>
    const prevLower = segs[idx - 1]?.toLowerCase() || '';
    if (idx >= 1 && prevLower === 'hook' && !VALID_PROVIDER_SET.has(lower)) {
      return maskSecretTokenPart(seg);
    }
    if (idx >= 1 && SECRET_PRECEDING_SEGMENTS.has(prevLower) && !VALID_PROVIDER_SET.has(lower) && seg.length >= 8) {
      return maskSecretTokenPart(seg);
    }
    // Bark https://api.day.app/<device_key>
    if (idx === 1 && (hostLower.includes('day.app') || hostLower.includes('bark'))) {
      return maskSecretTokenPart(seg);
    }
    // 通用高长度密钥路径段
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
  return `${parsed.origin}${maskedSegs.join('/')}${searchStr}`;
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
    quotaLow: ev.quotaLow !== false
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
    events: sanitizeWebhookEvents(src.events)
  };
}

function toPublicWebhookConfig(raw) {
  const clean = sanitizeStoredWebhookConfig(raw);
  const masked = clean.url ? maskWebhookUrl(clean.url) : '';
  return {
    enabled: clean.enabled,
    provider: clean.provider,
    url: masked,
    maskedUrl: masked,
    hasUrl: Boolean(clean.url),
    telegramChatId: clean.telegramChatId,
    events: clean.events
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
    } else if (existing.url && candidate === maskWebhookUrl(existing.url)) {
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

  const merged = {
    enabled: Boolean(nextEnabled && resolvedUrl),
    provider,
    url: resolvedUrl,
    telegramChatId,
    events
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

  return {
    event,
    fromAccount: eventInput.fromAccount ? maskEmailStrict(eventInput.fromAccount) : null,
    toAccount: eventInput.toAccount ? maskEmailStrict(eventInput.toAccount) : null,
    poolLabel,
    remainingPct,
    resetAtIso,
    reason,
    timestampIso: new Date(nowMs).toISOString(),
    appVersion: String(eventInput.appVersion || PROJECT_VERSION || '1.0.60')
  };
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
  } else {
    bodyObj = {
      ...safeData,
      title,
      message: text
    };
  }

  let rawBody = JSON.stringify(bodyObj);
  // 终极防线: 确保序列化结果中绝无任何残余 token 或未打码邮箱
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

function shouldAllowQuotaLowNotification({ accountEmail, poolKey, resetAtIso, nowMs = Date.now(), cooldownMs = QUOTA_LOW_MIN_COOLDOWN_MS }) {
  const safeNowMs = parsePositiveMsOrNull(nowMs) ?? Date.now();
  const rawCd = parseFiniteNumOrNull(cooldownMs);
  const safeCooldownMs = (rawCd !== null && rawCd >= 0) ? rawCd : QUOTA_LOW_MIN_COOLDOWN_MS;
  const normAcc = String(accountEmail || 'unknown').trim().toLowerCase();
  const normPool = String(poolKey || 'default').trim().toLowerCase();
  const normReset = String(resetAtIso || '').trim();

  // 清理已过期冷却项防止内存增长，若仍超上限则按 FIFO 裁剪最旧键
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
  const winExp = Number(quotaLowCooldownMap.get(winKey) || 0);
  if (winExp > safeNowMs) {
    return false;
  }

  if (normReset) {
    const parsedResetMs = Date.parse(normReset);
    const hasParsedReset = Number.isFinite(parsedResetMs) && parsedResetMs > 0;
    const cycleExp = (hasParsedReset && parsedResetMs > safeNowMs)
      ? parsedResetMs
      : (safeNowMs + safeCooldownMs);
    const cycleKey = `reset:${normAcc}|${normPool}|${normReset}`;
    const prevCycleExp = Number(quotaLowCooldownMap.get(cycleKey) || 0);
    if (prevCycleExp > safeNowMs) {
      return false;
    }
    // 容忍上游 CloudCode 滚动重置时间 ±60s 微抖动，避免同周期重复推送预警
    const lastResetKey = `lastReset:${normAcc}|${normPool}`;
    if (hasParsedReset) {
      const prevMeta = quotaLowCooldownMap.get(lastResetKey);
      if (
        prevMeta
        && typeof prevMeta === 'object'
        && Number(prevMeta.expMs) > safeNowMs
        && Math.abs(parsedResetMs - Number(prevMeta.resetMs)) <= QUOTA_LOW_RESET_JITTER_TOLERANCE_MS
      ) {
        return false;
      }
      quotaLowCooldownMap.set(lastResetKey, { resetMs: parsedResetMs, expMs: cycleExp });
    }
    quotaLowCooldownMap.set(cycleKey, cycleExp);
  }

  quotaLowCooldownMap.set(winKey, safeNowMs + safeCooldownMs);
  return true;
}

function buildWebhookAlertDedupeKey({ provider, urlObj, event, alertKey, dedupeKey, fromAccount, toAccount, poolKey, poolLabel, reason }) {
  const explicit = String(alertKey || dedupeKey || '').trim();
  if (explicit) return `custom:${explicit.toLowerCase()}`;
  const targetId = urlObj ? `${urlObj.origin}${urlObj.pathname}`.toLowerCase() : '';
  return [
    String(provider || 'generic').trim().toLowerCase(),
    String(event || '').trim().toLowerCase(),
    String(fromAccount || '').trim().toLowerCase(),
    String(toAccount || '').trim().toLowerCase(),
    String(poolKey || poolLabel || '').trim().toLowerCase(),
    String(reason || '').trim().toLowerCase(),
    targetId
  ].join('|');
}

function shouldAllowAlertDispatch({ alertKey, nowMs = Date.now(), dedupeWindowMs = DEFAULT_ALERT_DEDUPE_WINDOW_MS }) {
  const safeNowMs = parsePositiveMsOrNull(nowMs) ?? Date.now();
  const rawWin = parseFiniteNumOrNull(dedupeWindowMs);
  const safeWinMs = rawWin !== null ? rawWin : DEFAULT_ALERT_DEDUPE_WINDOW_MS;
  if (safeWinMs <= 0) return true;
  const key = String(alertKey || '').trim();
  if (!key) return true;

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

  const prevExp = Number(alertDedupeMap.get(key) || 0);
  if (prevExp > safeNowMs) {
    return false;
  }
  alertDedupeMap.set(key, safeNowMs + safeWinMs);
  return true;
}

function postSingleHttpJson(urlObj, isLoopback, headers, bodyStr, timeoutMs = 5000) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    const isHttps = urlObj.protocol === 'https:';
    const mod = isHttps ? https : http;
    const bodyBuf = Buffer.from(bodyStr, 'utf8');
    const timeoutLabel = timeoutMs === 5000 ? '5s' : `${timeoutMs}ms`;

    const safeLookup = (hostname, opts, cb) => {
      const callback = typeof opts === 'function' ? opts : cb;
      const options = typeof opts === 'object' && opts ? opts : {};
      dns.lookup(hostname, options, (err, address, family) => {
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
    let activeRes = null;
    let resEnded = false;
    let req = null;
    let hardTimer = null;

    const clearHardTimer = () => {
      if (hardTimer) {
        clearTimeout(hardTimer);
        hardTimer = null;
      }
    };

    const destroyHandles = () => {
      clearHardTimer();
      try { activeRes?.destroy(); } catch { }
      try {
        if (req?.socket && !req.socket.destroyed) {
          req.socket.once('error', () => { });
          req.socket.destroy();
        }
      } catch { }
      try { req?.destroy(); } catch { }
    };

    const finish = (resObj) => {
      if (settled) return;
      settled = true;
      clearHardTimer();
      resolve({
        ...resObj,
        durationMs: Math.max(1, Date.now() - startedAt)
      });
    };

    const failWithTimeout = () => {
      if (settled) return;
      finish({ ok: false, code: 'timeout', statusCode: 0, retryable: true, error: `Request timed out (${timeoutLabel})` });
      destroyHandles();
    };

    hardTimer = setTimeout(failWithTimeout, timeoutMs);
    if (typeof hardTimer.unref === 'function') hardTimer.unref();

    req = mod.request({
      protocol: urlObj.protocol,
      hostname: urlObj.hostname.replace(/^\[|\]$/g, ''),
      port: urlObj.port || (isHttps ? 443 : 80),
      path: `${urlObj.pathname}${urlObj.search}`,
      method: 'POST',
      headers: {
        ...headers,
        'Content-Length': bodyBuf.length
      },
      lookup: safeLookup,
      agent: false
    }, (res) => {
      if (settled) {
        try { res.destroy(); } catch { }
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
        clearHardTimer();
        try { req.socket?.destroy(); } catch { }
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
          destroyHandles();
          finish({ ok: false, code: 'network_error', statusCode: 0, retryable: true, error: 'Response aborted before completion' });
        }
      });
      res.on('close', () => {
        if (!settled && !resEnded) {
          destroyHandles();
          finish({ ok: false, code: 'network_error', statusCode: 0, retryable: true, error: 'Connection closed before response ended' });
        }
      });
      res.on('error', (err) => {
        destroyHandles();
        finish({
          ok: false,
          code: 'network_error',
          statusCode: 0,
          retryable: true,
          error: scrubSensitiveText(err?.message || 'Response stream failed', 120)
        });
      });
    });

    req.setTimeout(timeoutMs, failWithTimeout);

    req.on('error', (err) => {
      destroyHandles();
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
  const safeData = buildSafeWebhookEventPayload(eventInput);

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
    if (safeData.event === 'quota_low') {
      if (!events.quotaLow) {
        return { ok: true, skipped: true, reason: 'event_disabled' };
      }
      const safeEventNowMs = parsePositiveMsOrNull(eventInput.nowMs) ?? Date.now();
      const rawCooldownMs = parseFiniteNumOrNull(options.cooldownMs);
      const allowed = shouldAllowQuotaLowNotification({
        accountEmail: eventInput.rawAccountKey || safeData.fromAccount,
        poolKey: eventInput.poolKey || safeData.poolLabel,
        resetAtIso: safeData.resetAtIso,
        nowMs: safeEventNowMs,
        ...(rawCooldownMs !== null && rawCooldownMs >= 0 ? { cooldownMs: rawCooldownMs } : {})
      });
      if (!allowed) {
        return { ok: true, skipped: true, reason: 'quota_low_cooldown' };
      }
    }

    const safeAlertNowMs = parsePositiveMsOrNull(eventInput.nowMs) ?? Date.now();
    const rawDedupeMs = parseFiniteNumOrNull(options.dedupeWindowMs);
    const dedupeKey = buildWebhookAlertDedupeKey({
      provider,
      urlObj: urlCheck.parsed,
      event: safeData.event,
      alertKey: options.alertKey || eventInput.alertKey,
      dedupeKey: options.dedupeKey || eventInput.dedupeKey,
      fromAccount: eventInput.rawAccountKey || safeData.fromAccount,
      toAccount: safeData.toAccount,
      poolKey: eventInput.poolKey,
      poolLabel: safeData.poolLabel,
      reason: safeData.reason
    });
    const dedupeAllowed = shouldAllowAlertDispatch({
      alertKey: dedupeKey,
      nowMs: safeAlertNowMs,
      ...(rawDedupeMs !== null && rawDedupeMs >= 0 ? { dedupeWindowMs: rawDedupeMs } : {})
    });
    if (!dedupeAllowed) {
      return { ok: true, skipped: true, reason: 'alert_deduped' };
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

  let lastRes = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    lastRes = await postSingleHttpJson(urlCheck.parsed, urlCheck.isLoopback, formatted.headers, formatted.body, timeoutMs);
    if (lastRes.ok || !lastRes.retryable || attempt >= maxRetries) {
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
}

module.exports = {
  WEBHOOK_PROVIDERS,
  DEFAULT_WEBHOOK_CONFIG,
  WEBHOOK_MASK_MARKER,
  QUOTA_LOW_MIN_COOLDOWN_MS,
  DEFAULT_ALERT_DEDUPE_WINDOW_MS,
  maskEmailStrict,
  scrubSensitiveText,
  isBlockedTargetIpAddress,
  validateWebhookTargetUrl,
  maskWebhookUrl,
  isMaskedWebhookUrl,
  sanitizeStoredWebhookConfig,
  toPublicWebhookConfig,
  mergeWebhookConfigWithExisting,
  buildSafeWebhookEventPayload,
  formatProviderRequest,
  shouldAllowQuotaLowNotification,
  buildWebhookAlertDedupeKey,
  shouldAllowAlertDispatch,
  resetWebhookCooldownForTest,
  sendWebhookNotification
};
