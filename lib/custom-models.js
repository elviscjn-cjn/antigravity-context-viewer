'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const zlib = require('node:zlib');
const { promisify } = require('node:util');
const { createHash } = require('node:crypto');
const { generate } = require('./custom-generation');
const { resolveModelBrand, getBrandSvgDataUri } = require('./model-icons');
const { withFileLockSync } = require('./meter-storage');

const LOCAL_HTTP_FALLBACK_KEY = 'sk-local-http';
const MAX_ROUTE_BODY_BYTES = 32 * 1024 * 1024;
const brotliDecompressAsync = promisify(zlib.brotliDecompress);
const unzipAsync = promisify(zlib.unzip);

function stripIpv6ZoneId(hostname) {
  const host = String(hostname || '').trim().replace(/^\[|\]$/g, '');
  if (!host.includes(':')) return host;
  return host.replace(/(?:%25|%)[0-9a-z._~-]+$/i, '');
}

function parseIpv6Groups(host) {
  if (!net.isIPv6(host)) return null;
  let working = host.toLowerCase();
  const lastColon = working.lastIndexOf(':');
  if (lastColon >= 0 && working.slice(lastColon + 1).includes('.')) {
    const v4Part = working.slice(lastColon + 1);
    if (!net.isIPv4(v4Part)) return null;
    const octets = v4Part.split('.').map(Number);
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    working = `${working.slice(0, lastColon)}:${hi}:${lo}`;
  }
  const halves = working.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':').filter(Boolean) : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':').filter(Boolean) : [];
  const missing = halves.length === 2 ? 8 - (left.length + right.length) : 0;
  if (missing < 0 || (halves.length === 1 && left.length !== 8)) return null;
  const rawGroups = [...left, ...Array(missing).fill('0'), ...right];
  if (rawGroups.length !== 8) return null;
  const groups = rawGroups.map((part) => parseInt(part, 16));
  if (groups.some((n) => !Number.isInteger(n) || n < 0 || n > 0xffff)) return null;
  return groups;
}

function extractMappedIpv4(groups) {
  if (
    !groups ||
    groups.length !== 8 ||
    groups[0] !== 0 ||
    groups[1] !== 0 ||
    groups[2] !== 0 ||
    groups[3] !== 0 ||
    groups[4] !== 0 ||
    groups[5] !== 0xffff
  ) {
    return null;
  }
  const a = (groups[6] >> 8) & 0xff;
  const b = groups[6] & 0xff;
  const c = (groups[7] >> 8) & 0xff;
  const d = groups[7] & 0xff;
  return `${a}.${b}.${c}.${d}`;
}

function safeDecodeUriComponent(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function isLoopbackHost(hostname) {
  const clean = stripIpv6ZoneId(hostname).toLowerCase();
  if (!clean) return false;
  if (
    clean === 'localhost' ||
    clean.endsWith('.localhost') ||
    clean === '::1' ||
    clean === '0:0:0:0:0:0:0:1' ||
    clean === '0.0.0.0'
  ) {
    return true;
  }
  if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(clean) && net.isIPv4(clean)) {
    return true;
  }
  const groups = parseIpv6Groups(clean);
  if (groups) {
    if (
      groups[0] === 0 &&
      groups[1] === 0 &&
      groups[2] === 0 &&
      groups[3] === 0 &&
      groups[4] === 0 &&
      groups[5] === 0 &&
      groups[6] === 0 &&
      groups[7] === 1
    ) {
      return true;
    }
    const mappedIpv4 = extractMappedIpv4(groups);
    if (mappedIpv4) return isLoopbackHost(mappedIpv4);
  }
  return false;
}

function isIpLiteralHost(hostname) {
  const clean = stripIpv6ZoneId(hostname);
  if (!clean) return false;
  return net.isIP(clean) !== 0;
}

function isDirectLocalOrPrivateHost(hostname) {
  const clean = stripIpv6ZoneId(hostname).toLowerCase();
  if (!clean) return false;
  if (isLoopbackHost(clean)) return true;
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    const a = parts[0];
    const b = parts[1];
    if (a === 10) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    return false;
  }
  const groups = parseIpv6Groups(clean);
  if (groups) {
    if ((groups[0] & 0xfe00) === 0xfc00) return true;
    if ((groups[0] & 0xffc0) === 0xfe80) return true;
    const mappedIpv4 = extractMappedIpv4(groups);
    if (mappedIpv4) return isDirectLocalOrPrivateHost(mappedIpv4);
    return false;
  }
  return false;
}

function isAllowedLocalHttpUrl(rawUrl, allowLanHttp = false) {
  try {
    const url = new URL(String(rawUrl || '').trim());
    if (url.protocol !== 'http:' || url.username || url.password || url.search || url.hash) return false;
    return isLoopbackHost(url.hostname) || (allowLanHttp === true && isIpLiteralHost(url.hostname));
  } catch {
    return false;
  }
}
const endpoints = new Map([
  ['responses', 'responses'],
  ['chat', 'chat/completions'],
  ['deepseek', 'chat/completions'],
  ['claude', 'messages']
]);
const SUBAGENT_ROUTING_MODES = Object.freeze(['default', 'follow_active', 'custom']);
const SUBAGENT_SLOT_KEYS = Object.freeze(['flash_lite', 'flash', 'pro']);
const SUBAGENT_ACTIVE_FOLLOW_TTL_MS = 30 * 60 * 1000;
const INTERNAL_AUX_MODEL_RE = /^(?:sir[_-]|tab[_-]|autocomplete|fim(?:[-_.]|$)|.*embedding.*|imagen|veo(?:[-_.]|$)|lyria|tts(?:[-_.]|$)|whisper|nano[-_ ]?banana|image[-_ ]?gen)/i;
const INTERNAL_AUX_PROMPT_RE = /\b(?:generate\s+(?:a\s+)?(?:short|concise|brief)\s+title|conversation\s+title|safety\s+classifier|tool\s+safety|policy\s+classifier|tab\s+completion|commit\s+message\s+generator|next[- ]edit\s+prediction)\b/i;
const EXPLICIT_SUBAGENT_ROLE_RE = /\b(?:sub[-_]?agent|research[_-]?agent|worker[_-]?agent|explorer[_-]?agent)\b/i;
const EXPLICIT_SUBAGENT_SYSTEM_RE = /\b(?:you\s+are\s+(?:a\s+|an\s+)?(?:[\w-]+\s+){0,4}(?:sub-?agent|research\s+agent|worker\s+agent)|invoked\s+(?:as|by)\s+(?:a\s+)?(?:sub-?agent|parent\s+agent)|report\s+back\s+to\s+(?:the\s+)?parent(?:\s+agent)?|return\s+your\s+findings\s+to\s+(?:the\s+)?parent|running\s+as\s+a\s+sub-?agent|subagent_role)\b|<subagent\b/i;

function normalizeSubagentRouting(raw, { strict = false } = {}) {
  const def = { mode: 'default', targetModelId: '', slotOverrides: {} };
  if (raw === undefined || raw === null) return def;
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    if (strict) throw Error('Invalid subagent routing config');
    return def;
  }
  const rawMode = raw.mode === undefined || raw.mode === null || raw.mode === ''
    ? 'default'
    : String(raw.mode).trim().toLowerCase();
  if (!SUBAGENT_ROUTING_MODES.includes(rawMode)) {
    if (strict) throw Error('Invalid subagent routing mode');
    return def;
  }
  if (raw.targetModelId !== undefined && raw.targetModelId !== null && typeof raw.targetModelId !== 'string') {
    if (strict) throw Error('Invalid subagent target model');
    return def;
  }
  const targetModelId = typeof raw.targetModelId === 'string' ? raw.targetModelId.trim().slice(0, 200) : '';
  const slotOverrides = {};
  if (raw.slotOverrides !== undefined && raw.slotOverrides !== null) {
    if (typeof raw.slotOverrides !== 'object' || Array.isArray(raw.slotOverrides)) {
      if (strict) throw Error('Invalid subagent slot overrides');
    } else {
      for (const [k, v] of Object.entries(raw.slotOverrides)) {
        const cleanKey = String(k || '').trim().toLowerCase();
        if (!SUBAGENT_SLOT_KEYS.includes(cleanKey)) {
          if (strict) throw Error('Invalid subagent slot key');
          continue;
        }
        if (v === undefined || v === null || v === '') continue;
        if (typeof v !== 'string') {
          if (strict) throw Error('Invalid subagent slot model');
          continue;
        }
        const trimmedVal = v.trim().slice(0, 200);
        if (trimmedVal) slotOverrides[cleanKey] = trimmedVal;
      }
    }
  }
  return { mode: rawMode, targetModelId, slotOverrides };
}

function buildCustomModelRef(row) {
  if (!row || typeof row !== 'object') return '';
  const providerId = String(row.provider || row.providerId || '').trim();
  const modelId = String(row.id || '').trim();
  return providerId && modelId ? `${providerId}::${modelId}` : String(row.slug || modelId || '').trim();
}

function resolveCustomModelRef(ref, activeRows) {
  const clean = String(ref || '').trim();
  if (!clean || !Array.isArray(activeRows) || activeRows.length === 0) return null;
  const pickPrimary = (list) => list.find((m) => m.primary || !m.family) || list[0] || null;
  const parts = clean.split('::');
  if (parts.length >= 3) {
    const [pid, mid, eff] = parts;
    const hit = activeRows.find((m) => m.provider === pid && m.id === mid && m.effort === eff);
    if (hit) return hit;
  }
  if (parts.length >= 2) {
    const [pid, mid] = parts;
    const matches = activeRows.filter((m) => m.provider === pid && m.id === mid);
    if (matches.length) return pickPrimary(matches);
  }
  const bySlug = activeRows.find((m) => m.slug === clean);
  if (bySlug) return bySlug;
  const byFamily = activeRows.filter((m) => m.family === clean);
  if (byFamily.length) return pickPrimary(byFamily);
  const byPlaceholder = activeRows.find((m) => m.placeholder === clean || String(1000 + m.slot) === clean || String(m.slot) === clean);
  if (byPlaceholder) return byPlaceholder;
  const byId = activeRows.filter((m) => m.id === clean || m.upstreamId === clean);
  if (byId.length) return pickPrimary(byId);
  return null;
}

function inferSubagentSlot(rawModel, body = null) {
  const req = (body && typeof body === 'object' ? (body.request || body) : {}) || {};
  const hint = String(
    body?.subagentModel ||
    req?.subagentModel ||
    body?.metadata?.subagentModel ||
    req?.metadata?.subagentModel ||
    ''
  ).trim().toLowerCase();
  if (hint === 'flash_lite' || hint === 'flash-lite') return 'flash_lite';
  if (hint === 'flash') return 'flash';
  if (hint === 'pro') return 'pro';
  const low = String(rawModel || '').trim().toLowerCase();
  if (!low) return 'default';
  if (/flash[-_.\s]?lite|[-_.]lite(?:$|[-_.\s])|\bmini\b|\bhaiku\b|\bnano\b/.test(low)) return 'flash_lite';
  if (/flash(?:$|[-_.\s])|\bhydrogen\b/.test(low)) return 'flash';
  if (/(?:^|[-_.\s])pro(?:$|[-_.\s])|\bneon\b|\bcarbon\b|\bargon\b|\bhelium\b|(?:^|[-_.\s/])helium(?:$|[-_.\s/])|(?:^|[-_.\s/])m55[6-9](?:$|[-_.\s/])|\bultra\b|\bopus\b|\bsonnet\b/.test(low)) return 'pro';
  return 'default';
}

function classifySubagentRequest(body, url, ctx = {}) {
  const safeBody = (body && typeof body === 'object') ? body : {};
  const req = (safeBody.request && typeof safeBody.request === 'object') ? safeBody.request : safeBody;
  const urlModelMatch = url && typeof url.pathname === 'string'
    ? /^\/v1(?:beta)?\/models\/([^/:]+):/.exec(url.pathname)
    : null;
  const names = [
    safeBody.model,
    safeBody.modelId,
    safeBody.model_id,
    req.model,
    urlModelMatch ? decodeURIComponent(urlModelMatch[1]) : undefined
  ]
    .filter((v) => v !== undefined && v !== null && String(v).trim() !== '')
    .map((v) => String(v).trim().replace(/^models\//, ''));
  const rawModel = names[0] || '';
  const slot = inferSubagentSlot(rawModel, safeBody);
  const convId = String(
    safeBody.conversationId ||
    req.conversationId ||
    safeBody.sessionId ||
    req.sessionId ||
    safeBody.metadata?.conversationId ||
    req.metadata?.conversationId ||
    ''
  ).trim();

  if (names.some((n) => n.startsWith('cv-') || INTERNAL_AUX_MODEL_RE.test(n))) {
    return { isSubagent: false, reason: 'excluded_internal_model', rawModel, slot, conversationId: convId, hasTools: false };
  }

  const sysParts = req.systemInstruction?.parts || req.system_instruction?.parts || [];
  const systemText = Array.isArray(sysParts)
    ? sysParts.map((p) => (typeof p?.text === 'string' ? p.text : '')).filter(Boolean).join('\n')
    : '';
  const rawTools = Array.isArray(req.tools) ? req.tools : [];
  const toolNames = [];
  for (const tObj of rawTools) {
    const decls = tObj?.functionDeclarations || tObj?.function_declarations || [];
    if (!Array.isArray(decls)) continue;
    for (const d of decls) {
      if (d && typeof d.name === 'string' && d.name.trim()) {
        toolNames.push(d.name.trim().toLowerCase());
      }
    }
  }
  const hasTools = toolNames.length > 0;

  const parentConvId = String(
    safeBody.parentConversationId ||
    safeBody.parent_conversation_id ||
    req.parentConversationId ||
    req.parent_conversation_id ||
    safeBody.metadata?.parentConversationId ||
    req.metadata?.parentConversationId ||
    ''
  ).trim();
  const metaRoleText = [
    safeBody.agentRole,
    req.agentRole,
    safeBody.subagentType,
    req.subagentType,
    safeBody.requestType,
    req.requestType,
    safeBody.metadata?.agentRole,
    req.metadata?.agentRole,
    safeBody.metadata?.subagentType,
    req.metadata?.subagentType,
    safeBody.metadata?.caller,
    req.metadata?.caller
  ].filter(Boolean).join(' ');
  const explicitMeta = Boolean(
    safeBody.isSubagent === true ||
    req.isSubagent === true ||
    safeBody.subagent === true ||
    req.subagent === true ||
    safeBody.metadata?.isSubagent === true ||
    req.metadata?.isSubagent === true ||
    parentConvId ||
    (metaRoleText && EXPLICIT_SUBAGENT_ROLE_RE.test(metaRoleText))
  );

  if (!hasTools && !explicitMeta && INTERNAL_AUX_PROMPT_RE.test(systemText)) {
    return { isSubagent: false, reason: 'excluded_aux_prompt', rawModel, slot, conversationId: convId, hasTools };
  }

  const explicitSystem = Boolean(systemText && EXPLICIT_SUBAGENT_SYSTEM_RE.test(systemText));
  const explicitToolSig = Boolean(toolNames.includes('send_message') && !toolNames.includes('ask_question'));

  if (explicitMeta) {
    return { isSubagent: true, reason: 'explicit_metadata', rawModel, slot, conversationId: convId, hasTools };
  }
  if (explicitSystem && (hasTools || !INTERNAL_AUX_PROMPT_RE.test(systemText))) {
    return { isSubagent: true, reason: 'explicit_system_prompt', rawModel, slot, conversationId: convId, hasTools };
  }
  if (explicitToolSig) {
    return { isSubagent: true, reason: 'subagent_tool_signature', rawModel, slot, conversationId: convId, hasTools };
  }

  const nowMs = Number.isFinite(Number(ctx.nowMs)) ? Number(ctx.nowMs) : Date.now();
  const lastActive = ctx.lastActiveCustom;
  if (
    hasTools &&
    !INTERNAL_AUX_PROMPT_RE.test(systemText) &&
    lastActive &&
    lastActive.at &&
    (nowMs - lastActive.at) <= SUBAGENT_ACTIVE_FOLLOW_TTL_MS &&
    convId &&
    lastActive.conversationId &&
    convId !== lastActive.conversationId
  ) {
    return { isSubagent: true, reason: 'derived_child_conversation', rawModel, slot, conversationId: convId, hasTools };
  }

  return { isSubagent: false, reason: 'not_subagent', rawModel, slot, conversationId: convId, hasTools };
}
function resolveCustomModelsConfigPath(opts = {}) {
  if (typeof opts === 'string' && opts.trim()) return opts.trim();
  const explicit = opts && typeof opts === 'object' ? opts.customModelsFile : null;
  if (explicit && typeof explicit === 'string' && explicit.trim()) return explicit.trim();
  const envFile = String(process.env.AG_METER_CUSTOM_MODELS_FILE || process.env.AG_METER_CUSTOM_MODELS_PATH || '').trim();
  if (envFile) return envFile;
  const envState = String(process.env.AG_METER_STATE_DIR || '').trim();
  if (envState) return path.join(path.resolve(envState), 'context-viewer-models.json');
  const home = (opts && typeof opts === 'object' && opts.homeDir) ? opts.homeDir : os.homedir();
  if (
    !(opts && typeof opts === 'object' && opts.homeDir) &&
    (process.env.AG_METER_TEST_MODE === '1' || process.env.NODE_ENV === 'test' || Boolean(process.env.NODE_TEST_CONTEXT))
  ) {
    return path.join(os.tmpdir(), `ag-cv-test-models-${process.pid}.json`);
  }
  return path.join(home, '.gemini', 'config', 'context-viewer-models.json');
}
const CONFIG_CACHE_MAX_ENTRIES = 64;
const DANGEROUS_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const configReadCache = new Map();

function sanitizeConfigTree(node) {
  if (Array.isArray(node)) return node.map(sanitizeConfigTree);
  if (!node || typeof node !== 'object') return node;
  const clean = {};
  for (const [k, v] of Object.entries(node)) {
    if (DANGEROUS_OBJECT_KEYS.has(k)) continue;
    clean[k] = sanitizeConfigTree(v);
  }
  return clean;
}

function invalidateConfigCache(filename) {
  if (filename === null) {
    configReadCache.clear();
    return;
  }
  const target = filename || resolveCustomModelsConfigPath();
  configReadCache.delete(path.resolve(target));
}

function readConfig(filename) {
  const target = filename || resolveCustomModelsConfigPath();
  const cacheKey = path.resolve(target);
  try {
    const stat = fs.statSync(target);
    if (process.platform !== 'win32' && stat.mode & 0o077) {
      configReadCache.delete(cacheKey);
      throw Error('Use chmod 600 for model settings');
    }
    const cached = configReadCache.get(cacheKey);
    if (
      cached &&
      cached.mtimeMs === stat.mtimeMs &&
      cached.size === stat.size &&
      (!stat.ctimeMs || !cached.ctimeMs || cached.ctimeMs === stat.ctimeMs) &&
      (!stat.ino || !cached.ino || cached.ino === stat.ino)
    ) {
      return structuredClone(cached.data);
    }
    const parsed = JSON.parse(fs.readFileSync(target, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      configReadCache.delete(cacheKey);
      throw Error('Invalid model settings');
    }
    const cleanData = sanitizeConfigTree(parsed);
    if (configReadCache.has(cacheKey)) {
      configReadCache.delete(cacheKey);
    } else if (configReadCache.size >= CONFIG_CACHE_MAX_ENTRIES) {
      const oldestKey = configReadCache.keys().next().value;
      if (oldestKey !== undefined) configReadCache.delete(oldestKey);
    }
    configReadCache.set(cacheKey, {
      mtimeMs: stat.mtimeMs,
      ctimeMs: stat.ctimeMs || 0,
      size: stat.size,
      ino: stat.ino || 0,
      data: cleanData
    });
    return structuredClone(cleanData);
  } catch (e) {
    if (e && e.code === 'ENOENT') {
      configReadCache.delete(cacheKey);
      return {};
    }
    throw e;
  }
}
const levels = { none: -1, minimal: 0, low: 1, medium: 2, high: 3, xhigh: 100, max: 100 };
const titles = { none: 'Off', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra High', max: 'Max' };
function isValidSlotNumber(slot) {
  return Number.isInteger(slot) && slot >= 0 && slot <= 1650;
}
function resolveEffectiveBaseEffort(model) {
  return typeof model?.baseEffort === 'string' && model.baseEffort !== ''
    ? model.baseEffort
    : model?.effort;
}
function hasResidualSingleModelGroupedState(model) {
  if (!model || typeof model !== 'object') return false;
  if (Array.isArray(model.levels) && model.levels.length > 1) return false;
  return Object.hasOwn(model, 'levelSlots') || (Array.isArray(model.levels) && model.levels.length === 1);
}
function wasGroupedOrDirtyModel(previous) {
  if (!previous || typeof previous !== 'object') return false;
  return (
    (Array.isArray(previous.levels) && previous.levels.length > 1) ||
    Object.hasOwn(previous, 'levelSlots') ||
    (Array.isArray(previous.levels) && previous.levels.length === 1)
  );
}
function capabilities(m) {
  const supportedMimeTypes = { 'text/plain': true, 'text/markdown': true, 'application/json': true };
  if (m.vision) for (const format of ['png','jpeg','webp','gif']) supportedMimeTypes['image/' + format] = true;
  const supportsThinking = m.thinking !== false && m.effort !== 'none' && !!(m.thinking || m.budget || m.effort);
  return {
    supportsImages: !!m.vision, supportsVideo: false, supportedMimeTypes, supportsThinking,
    ...(supportsThinking && Object.hasOwn(levels, m.effort) ? { thinkingLevel: levels[m.effort] } : {})
  };
}
function extractCompactProviderHost(baseUrl) {
  const raw = String(baseUrl || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    if (isLoopbackHost(url.hostname)) {
      return String(url.host || url.hostname || '').trim();
    }
    const host = String(url.hostname || '').trim();
    const stripped = host.replace(/^api\./i, '');
    return stripped || host;
  } catch {
    return '';
  }
}

function buildProviderDisambiguation(config) {
  const providerBadges = new Map();
  const collidingBaseLabels = new Set();
  if (!config || typeof config !== 'object' || config.enabled !== true || !Array.isArray(config.providers)) {
    return {
      providerBadges,
      collidingBaseLabels,
      resolve(providerId, baseLabel) {
        const cleanBase = String(baseLabel || '').trim();
        return { baseLabel: cleanBase, effectiveLabel: cleanBase, providerBadge: '', isColliding: false };
      }
    };
  }

  const activeProviders = [];
  const seenProviderIds = new Set();
  const labelProviders = new Map();

  for (const p of config.providers) {
    if (!p || typeof p !== 'object' || Array.isArray(p) || p.enabled === false || !Array.isArray(p.models)) continue;
    const pid = typeof p.id === 'string' ? p.id.trim() : '';
    if (!pid) continue;
    let hasActiveModel = false;
    for (const m of p.models) {
      if (!m || typeof m !== 'object' || Array.isArray(m) || m.enabled === false) continue;
      const baseLabel = String(m.label || m.id || '').trim();
      if (!baseLabel) continue;
      hasActiveModel = true;
      const low = baseLabel.toLowerCase();
      let pset = labelProviders.get(low);
      if (!pset) {
        pset = new Set();
        labelProviders.set(low, pset);
      }
      pset.add(pid);
    }
    if (hasActiveModel && !seenProviderIds.has(pid)) {
      seenProviderIds.add(pid);
      activeProviders.push(p);
    }
  }

  for (const [low, pset] of labelProviders.entries()) {
    if (pset.size >= 2) collidingBaseLabels.add(low);
  }

  const rawCandidates = activeProviders.map((p) => {
    const pid = p.id.trim();
    const name = typeof p.name === 'string' ? p.name.trim() : '';
    const compactHost = extractCompactProviderHost(p.baseUrl);
    const baseBadge = name || compactHost || pid;
    return { pid, name, compactHost, baseBadge };
  });

  const baseBadgeCounts = new Map();
  for (const item of rawCandidates) {
    const k = item.baseBadge.toLowerCase();
    baseBadgeCounts.set(k, (baseBadgeCounts.get(k) || 0) + 1);
  }

  const hostSuffixCounts = new Map();
  for (const item of rawCandidates) {
    if ((baseBadgeCounts.get(item.baseBadge.toLowerCase()) || 0) < 2) continue;
    if (item.compactHost && item.compactHost.toLowerCase() !== item.baseBadge.toLowerCase()) {
      const combined = `${item.baseBadge} (${item.compactHost})`.toLowerCase();
      hostSuffixCounts.set(combined, (hostSuffixCounts.get(combined) || 0) + 1);
    }
  }

  const usedFinalBadges = new Set();
  for (const item of rawCandidates) {
    let badge = item.baseBadge;
    if ((baseBadgeCounts.get(badge.toLowerCase()) || 0) >= 2) {
      const withHost = item.compactHost && item.compactHost.toLowerCase() !== badge.toLowerCase()
        ? `${badge} (${item.compactHost})`
        : '';
      if (withHost && (hostSuffixCounts.get(withHost.toLowerCase()) || 0) === 1 && !usedFinalBadges.has(withHost.toLowerCase())) {
        badge = withHost;
      } else {
        badge = `${badge} (${item.pid})`;
      }
    }
    if (usedFinalBadges.has(badge.toLowerCase())) {
      badge = `${item.baseBadge} (${item.pid})`;
    }
    usedFinalBadges.add(badge.toLowerCase());
    providerBadges.set(item.pid, badge);
  }

  return {
    providerBadges,
    collidingBaseLabels,
    resolve(providerId, baseLabel) {
      const cleanBase = String(baseLabel || '').trim();
      if (!cleanBase) {
        return { baseLabel: '', effectiveLabel: '', providerBadge: '', isColliding: false };
      }
      const isColliding = collidingBaseLabels.has(cleanBase.toLowerCase());
      if (!isColliding) {
        return { baseLabel: cleanBase, effectiveLabel: cleanBase, providerBadge: '', isColliding: false };
      }
      const pid = String(providerId || '').trim();
      const badge = providerBadges.get(pid) || pid;
      if (!badge) {
        return { baseLabel: cleanBase, effectiveLabel: cleanBase, providerBadge: '', isColliding: false };
      }
      const alreadyTagged = cleanBase.toLowerCase().includes(badge.toLowerCase());
      const effectiveLabel = alreadyTagged ? cleanBase : `${cleanBase} \u00b7 ${badge}`;
      return { baseLabel: cleanBase, effectiveLabel, providerBadge: badge, isColliding: true };
    }
  };
}

function catalog(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config))
    throw Error('Invalid model settings');
  if (config.providers !== undefined && !Array.isArray(config.providers))
    throw Error('Invalid provider');
  const disambiguation = buildProviderDisambiguation(config);
  const rows = [],
    slots = new Set(),
    ids = new Set();
  for (const p of config.providers || []) {
    if (
      !p ||
      typeof p !== 'object' ||
      Array.isArray(p) ||
      !endpoints.has(p.protocol) ||
      typeof p.id !== 'string' ||
      !p.id.trim() ||
      !p.apiKey ||
      typeof p.apiKey !== 'string' ||
      typeof p.baseUrl !== 'string' ||
      !p.baseUrl.trim() ||
      !Array.isArray(p.models) ||
      (p.enabled !== undefined && typeof p.enabled !== 'boolean')
    )
      throw Error('Invalid provider');
    const url = new URL(p.baseUrl.replace(/\/+$/, '') + '/' + endpoints.get(p.protocol));
    const officialDeep = url.origin === 'https://api.deepseek.com';
    if (officialDeep && url.pathname === '/anthropic/messages') url.pathname='/anthropic/v1/messages';
    if (
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !(
        url.protocol === 'https:' ||
        (url.protocol === 'http:' &&
          (isLoopbackHost(url.hostname) ||
            (p.allowLanHttp === true && isIpLiteralHost(url.hostname))))
      )
    )
      throw Error('Use HTTPS or local HTTP');
    for (const m of p.models) {
      if (!m || typeof m !== 'object' || Array.isArray(m))
        throw Error('Invalid model or duplicate slot');
      const { slot, id, effort } = m;
      if (
        m.roles &&
        (!Array.isArray(m.roles) ||
          m.roles.some((role) => !['executor', 'orchestrator'].includes(role)))
      )
        throw Error('Invalid roles');
      for (const limit of [m.context, m.output, m.budget])
        if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1))
          throw Error('Invalid limit');
      if (m.upstreamId != null && (typeof m.upstreamId !== 'string' || !m.upstreamId.trim())) throw Error('Invalid upstream model');
      if (m.label !== undefined && typeof m.label !== 'string') throw Error('Invalid label');
      if (effort !== undefined && effort !== '' && (typeof effort !== 'string' || !Object.hasOwn(levels, effort)))
        throw Error('Invalid thinking levels');
      if (m.baseEffort !== undefined && m.baseEffort !== '' && (typeof m.baseEffort !== 'string' || !Object.hasOwn(levels, m.baseEffort)))
        throw Error('Invalid thinking levels');
      if (m.thinking != null && typeof m.thinking !== 'boolean') throw Error('Invalid thinking option');
      if (m.codex != null && typeof m.codex !== 'boolean') throw Error('Invalid codex option');
      if (m.enabled != null && typeof m.enabled !== 'boolean') throw Error('Invalid enabled option');
      const slugBaseEffort = resolveEffectiveBaseEffort(m);
      const slug =
        'cv-' +
        createHash('sha256')
          .update(JSON.stringify([p.id, id, slugBaseEffort]))
          .digest('hex')
          .slice(0, 20);
      if (
        !Number.isInteger(slot) ||
        slot < 0 ||
        slot > 1650 ||
        slots.has(slot) ||
        ids.has(slug) ||
        typeof id !== 'string' ||
        !id.trim()
      )
        throw Error('Invalid model or duplicate slot');
      slots.add(slot);
      ids.add(slug);
      if (m.levels != null && (!Array.isArray(m.levels) ||
          m.levels.some(v => !Object.hasOwn(levels, v)) || new Set(m.levels).size !== m.levels.length))
        throw Error('Invalid thinking levels');
      if (m.levels?.length === 1) throw Error('Select at least two thinking levels');
      if (m.tools != null && typeof m.tools !== 'boolean') throw Error('Invalid tools option');
      if (m.vision != null && typeof m.vision !== 'boolean') throw Error('Invalid vision option');
      if (p.protocol === 'claude' && m.budget && m.effort) throw Error('Claude 思考预算和等级请只选一项');
      const deepseek = officialDeep || p.protocol==='deepseek' || p.preset==='deepseek' ||
        p.deepseek === true || /^(?:deepseek\/)?deepseek[-_.]/i.test(m.upstreamId || id);
      const grouped = m.levels?.length > 1;
      if (grouped && (!m.levels.includes(effort) || (m.thinking === false && !(effort === 'none' && m.levels.includes('none')))))
        throw Error('请启用思考并将默认等级加入可选等级');
      const isRowActive = config.enabled === true && p.enabled !== false && m.enabled !== false;
      const rawBaseLabel = String(m.label || m.id || '').trim();
      const disambiguated = isRowActive
        ? disambiguation.resolve(p.id, rawBaseLabel)
        : { baseLabel: rawBaseLabel, effectiveLabel: rawBaseLabel, providerBadge: '', isColliding: false };
      const base = {
        ...m,
        slug,
        placeholder: 'MODEL_PLACEHOLDER_M' + slot,
        url,
        provider: p.id,
        providerName: p.name || '',
        providerBadge: disambiguated.providerBadge,
        baseLabel: disambiguated.baseLabel,
        effectiveLabel: disambiguated.effectiveLabel,
        preset: p.preset || '',
        baseUrl: p.baseUrl || '',
        brand: resolveModelBrand({
          id: m.id,
          upstreamId: m.upstreamId,
          label: m.label,
          preset: p.preset,
          providerId: p.id,
          providerName: p.name,
          baseUrl: p.baseUrl,
          protocol: p.protocol
        }) || 'custom',
        protocol: p.protocol==='deepseek'?'chat':p.protocol,
        deepseek,
        key: p.apiKey,
        active: isRowActive
      };
      if (!grouped) rows.push(base);
      else for (const level of [effort, ...m.levels.filter(v => v !== effort)]) {
        const number = level === slugBaseEffort ? slot : m.levelSlots?.[level];
        if (level !== slugBaseEffort) {
          if (!isValidSlotNumber(number) || slots.has(number))
            throw Error('Invalid thinking slot');
          slots.add(number);
        }
        const levelThinking = level === 'none'
          ? false
          : (base.thinking === false ? true : base.thinking);
        rows.push({ ...base, thinking: levelThinking, family: slug, slug: slug + '-' + level, effort: level,
          primary: level === effort, slot: number, placeholder: 'MODEL_PLACEHOLDER_M' + number });
      }
    }
  }
  return rows;
}
function createModels(config = {}, runtimeState = null) {
  const rows = catalog(config),
    blocked = new Set(),
    attempts = new Map();
  const subagentRouting = normalizeSubagentRouting(config.subagentRouting);
  const active = () => rows.filter((m) => m.active && !blocked.has(m.slot));
  let catalogReady = false, rolesReady = false;
  let lastActiveCustom = null;
  let lastSubagentRoute = null;
  if (runtimeState && runtimeState.lastActiveCustom?.ref) {
    const restored = resolveCustomModelRef(runtimeState.lastActiveCustom.ref, active());
    if (restored) {
      lastActiveCustom = {
        row: restored,
        ref: buildCustomModelRef(restored),
        conversationId: runtimeState.lastActiveCustom.conversationId || '',
        at: Number(runtimeState.lastActiveCustom.at) || Date.now()
      };
    }
  }
  function rewrite(text, roles) {
    if (typeof text === 'string' && !text.includes('\\u')) {
      if (roles && !text.includes('orchestrator-model-roles')) {
        rolesReady = false;
        return text;
      }
      if (!roles && !text.includes('models') && !text.includes('Models')) {
        return text;
      }
    }
    const data = JSON.parse(text);
    if (roles) {
      rolesReady = false;
      const flags = data.flags ?? data.experimentConfig?.experiments ?? data.experiments;
      if (!Array.isArray(flags)) return text;
      const flag = flags.find((f) => (f?.name ?? f?.keyString) === 'orchestrator-model-roles');
      if (!flag) return text;
      const k = ['stringValue', 'string_value', 'string'].find(key => typeof flag[key] === 'string');
      if (!k) return text;
      let map;
      try { map = JSON.parse(flag[k]); } catch { return text; }
      if (!map || !Array.isArray(map.orchestrators) || !Array.isArray(map.executors)) return text;
      for (const role of ['orchestrator', 'executor']) {
        const list = map[role + 's'];
        if (!Array.isArray(list)) return text;
        for (const m of active())
          if (m.roles?.includes(role) && !list.includes(m.family || m.slug)) list.push(m.family || m.slug);
      }
      flag[k] = JSON.stringify(map);

      for (const mendelFlag of flags) {
        const fname = mendelFlag?.name ?? mendelFlag?.keyString;
        if (fname === 'use-aicode-mendel' || fname === 'shadow-call-aicode-mendel') {
          for (const bk of ['boolValue', 'bool_value', 'bool']) {
            if (typeof mendelFlag[bk] === 'boolean') mendelFlag[bk] = false;
          }
        }
      }
      rolesReady = true;
    } else {
      const models = data.models ?? data.availableModels ?? data.available_models;
      if (!models || typeof models !== 'object') return text;
      const native = Object.values(models);
      for (const m of rows)
        if (
          native.some(
            (v) =>
              v?.model === m.placeholder ||
              v?.model === String(1000 + m.slot) ||
              v?.model === 1000 + m.slot ||
              v?.name === 'models/' + m.placeholder
          ) ||
          Object.hasOwn(models, m.slug)
        )
          blocked.add(m.slot);
      for (const m of active()) {
        if (!m.family || Array.isArray(models)) continue;
        data.groupedModels ??= {};
        const groupIconDetails = {
          uri: getBrandSvgDataUri(m.brand || 'custom', 'light'),
          darkUri: getBrandSvgDataUri(m.brand || 'custom', 'dark')
        };
        const group = data.groupedModels[m.family] ??= {
          displayName: m.effectiveLabel || m.label || m.id,
          iconDetails: groupIconDetails,
          supportedThinkingLevels: []
        };
        if (!Array.isArray(group.supportedThinkingLevels)) group.supportedThinkingLevels = [];
        if (m.primary) group.defaultThinkingSuffix = m.effort;
        const levelEntry = { thinkingSuffix: m.effort, thinkingDisplayName: titles[m.effort] };
        const existingIdx = group.supportedThinkingLevels.findIndex(
          (item) => item && item.thinkingSuffix === m.effort
        );
        if (existingIdx >= 0) {
          group.supportedThinkingLevels[existingIdx] = levelEntry;
        } else {
          group.supportedThinkingLevels.push(levelEntry);
        }
        const dedupedLevels = [];
        const seenSuffixes = new Set();
        for (const item of group.supportedThinkingLevels) {
          if (!item || typeof item !== 'object') continue;
          if (seenSuffixes.has(item.thinkingSuffix)) continue;
          seenSuffixes.add(item.thinkingSuffix);
          dedupedLevels.push(item);
        }
        dedupedLevels.sort((a, b) => (levels[a.thinkingSuffix] ?? 0) - (levels[b.thinkingSuffix] ?? 0));
        group.supportedThinkingLevels = dedupedLevels;
      }
      const ids = [];
      for (const m of active()) {
        ids.push(m.slug);
        const displayName = (m.effectiveLabel || m.label || m.id) + (m.family ? ' (' + titles[m.effort] + ')' : ''),
          maxTokens = m.context || 128000,
          maxOutputTokens = m.output || 8192;
        const iconDetails = {
          uri: getBrandSvgDataUri(m.brand || 'custom', 'light'),
          darkUri: getBrandSvgDataUri(m.brand || 'custom', 'dark')
        };
        if (Array.isArray(models))
          models.push({
            name: 'models/' + m.slug,
            displayName,
            iconDetails,
            ...capabilities(m),
            inputTokenLimit: maxTokens,
            outputTokenLimit: maxOutputTokens,
            supportedGenerationMethods: ['generateContent']
          });
        else
          models[m.slug] = {
            displayName,
            model: m.placeholder,
            maxTokens,
            maxOutputTokens,
            recommended: true,
            iconDetails,
            ...capabilities(m),
            tokenizerType: 'LLAMA_WITH_SPECIAL',
            apiProvider: 'API_PROVIDER_GOOGLE_GEMINI',
            modelProvider: 'MODEL_PROVIDER_GOOGLE'
          };
      }
      if (!ids.length) return text;
      data.agentModelSorts ??= [];
      catalogReady = true;
      let attached = false;
      for (const sort of data.agentModelSorts)
        for (const group of sort.groups || [])
          if (Array.isArray(group.modelIds)) {
            group.modelIds = [...new Set([...group.modelIds, ...ids])];
            attached = true;
          }
      if (!attached)
        data.agentModelSorts.push({ displayName: 'Custom models', groups: [{ modelIds: ids }] });
    }
    return JSON.stringify(data);
  }
  function selectDirect(body, url) {
    const urlModelMatch = url && typeof url.pathname === 'string'
      ? /^\/v1(?:beta)?\/models\/([^/:]+):/.exec(url.pathname)
      : null;
    const names = [body.model, body.modelId, body.model_id, body.request?.model, urlModelMatch ? safeDecodeUriComponent(urlModelMatch[1]) : undefined]
      .filter((v) => v !== undefined && v !== null && String(v).trim() !== '')
      .map((v) => String(v).replace(/^models\//, ''));
    const found = rows.filter(
      (m) =>
        names.includes(m.slug) ||
        (m.primary && names.includes(m.family)) ||
        (!blocked.has(m.slot) &&
          (names.includes(m.placeholder) || names.includes(String(1000 + m.slot))))
    );
    if (
      found.length > 1 ||
      found.some((m) => !m.active || blocked.has(m.slot)) ||
      names.some((n) => n.startsWith('cv-') && !found.some((m) => m.slug === n || m.family === n))
    )
      throw Error('Unavailable model');
    return found[0];
  }
  function resolveSubagentTarget(body, url, nowMs = Date.now()) {
    if (subagentRouting.mode === 'default') return null;
    const activeRows = active();
    if (!activeRows.length) return null;
    const cls = classifySubagentRequest(body, url, { lastActiveCustom, nowMs });
    if (!cls.isSubagent) {
      if (
        cls.conversationId &&
        lastActiveCustom &&
        lastActiveCustom.conversationId &&
        cls.conversationId === lastActiveCustom.conversationId &&
        cls.reason === 'not_subagent'
      ) {
        lastActiveCustom = null;
      }
      return null;
    }
    let targetRow = null;
    if (subagentRouting.mode === 'follow_active') {
      if (lastActiveCustom && (nowMs - lastActiveCustom.at) <= SUBAGENT_ACTIVE_FOLLOW_TTL_MS) {
        targetRow = resolveCustomModelRef(lastActiveCustom.ref, activeRows);
      }
    } else if (subagentRouting.mode === 'custom') {
      const slotRef = cls.slot && subagentRouting.slotOverrides[cls.slot]
        ? subagentRouting.slotOverrides[cls.slot]
        : '';
      targetRow = (slotRef ? resolveCustomModelRef(slotRef, activeRows) : null)
        || (subagentRouting.targetModelId ? resolveCustomModelRef(subagentRouting.targetModelId, activeRows) : null);
    }
    if (!targetRow) return null;
    return {
      model: targetRow,
      meta: {
        mode: subagentRouting.mode,
        reason: cls.reason,
        slot: cls.slot,
        fromModel: cls.rawModel,
        toModel: targetRow.upstreamId || targetRow.id,
        toRef: buildCustomModelRef(targetRow)
      }
    };
  }
  function select(body, url, opts = null) {
    const direct = selectDirect(body, url);
    if (direct) return direct;
    if (opts && opts.includeSubagent === true) {
      return resolveSubagentTarget(body, url, opts.nowMs)?.model;
    }
    return undefined;
  }
  async function route(req, res, url, connect) {
    if (String(req?.method || '').toUpperCase() === 'POST') {
      const rawContentType = req?.headers?.['content-type'] ?? req?.headers?.['Content-Type'];
      const contentType = Array.isArray(rawContentType)
        ? String(rawContentType[0] || '')
        : String(rawContentType || '');
      const mediaType = contentType.split(';', 1)[0].trim().toLowerCase();
      if (mediaType !== 'application/json') {
        if (!res.headersSent && !res.destroyed) {
          res.writeHead(415, { 'Content-Type': 'application/json', Connection: 'close' });
          res.end(JSON.stringify({ error: 'unsupported_media_type' }));
        }
        return null;
      }
    }
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      if ((size += chunk.length) > MAX_ROUTE_BODY_BYTES) throw Error('Request too large');
      chunks.push(chunk);
    }
    const raw = Buffer.concat(chunks);
    const rawEncoding = req.headers?.['content-encoding'] ?? req.headers?.['Content-Encoding'];
    const encoding = String(Array.isArray(rawEncoding) ? rawEncoding[0] : (rawEncoding || '')).trim().toLowerCase();
    const decodedRaw = encoding === 'br'
      ? await brotliDecompressAsync(raw, { maxOutputLength: MAX_ROUTE_BODY_BYTES })
      : encoding && encoding !== 'identity'
        ? await unzipAsync(raw, { maxOutputLength: MAX_ROUTE_BODY_BYTES })
        : raw;
    const body = JSON.parse(decodedRaw);
    let m = selectDirect(body, url);
    let subagentHit = null;
    if (m) {
      const reqInner = body?.request || body || {};
      const convId = String(
        body?.conversationId ||
        reqInner?.conversationId ||
        body?.sessionId ||
        reqInner?.sessionId ||
        ''
      ).trim();
      lastActiveCustom = {
        row: m,
        ref: buildCustomModelRef(m),
        conversationId: convId,
        at: Date.now()
      };
    } else {
      subagentHit = resolveSubagentTarget(body, url, Date.now());
      if (subagentHit) {
        m = subagentHit.model;
        lastSubagentRoute = { ...subagentHit.meta, at: Date.now() };
      }
    }
    if (!m) return raw;
    const stream =
      url.pathname.endsWith(':streamGenerateContent') || url.searchParams.get('alt') === 'sse';
    const attempt = { state: 'pending', at: Date.now() };
    if (subagentHit) attempt.subagentRouted = true;
    const record = { attempt };
    attempts.set(m.family || m.slug, record);
    if (m.effort) attempt.effort = m.effort;
    let stats;
    try {
      stats = await generate(m, body, stream, res, connect, (meta) => {
        if (meta && typeof meta.actualModel === 'string' && meta.actualModel.trim()) {
          attempt.actualModel = meta.actualModel.trim();
          record.actualModel = attempt.actualModel;
        }
        if (meta && meta.usage && typeof meta.usage === 'object') {
          record.usage = meta.usage;
        }
      }, req);
      attempt.state = res.writableEnded ? 'completed' : 'cancelled';
    } catch (err) {
      attempt.state = (res.destroyed || req?.aborted || err?.name === 'AbortError') ? 'cancelled' : 'failed';
      if (Number.isInteger(err.providerStatus)) attempt.providerStatus = err.providerStatus;
      throw err;
    }
    if (stats && attempt.state === 'completed') record.usage = stats;
    return null;
  }
  return {
    enabled: rows.some((m) => m.active),
    rewrite,
    select,
    route,
    resolveSubagentTarget,
    getSubagentRouting: () => ({
      mode: subagentRouting.mode,
      targetModelId: subagentRouting.targetModelId,
      slotOverrides: { ...subagentRouting.slotOverrides }
    }),
    getRuntimeState: () => ({
      lastActiveCustom: lastActiveCustom
        ? { ref: lastActiveCustom.ref, conversationId: lastActiveCustom.conversationId, at: lastActiveCustom.at }
        : null,
      lastSubagentRoute: lastSubagentRoute ? { ...lastSubagentRoute } : null
    }),
    status: () =>
      rows.filter(m => !m.family || m.primary).map((m) => ({
        name: m.effectiveLabel || m.label || m.id,
        enabled: m.active,
        conflict: blocked.has(m.slot),
        catalogReady,
        rolesReady: rolesReady && !!m.roles?.length,
        actualModel: attempts.get(m.family || m.slug)?.actualModel || null,
        lastAttempt: attempts.get(m.family || m.slug)?.attempt,
        usage: attempts.get(m.family || m.slug)?.usage
      }))
  };
}
module.exports = { createModels, readConfig };

function publicModel(model) {
  if (!model || typeof model !== 'object' || Array.isArray(model)) return {};
  const fields = [
    'slot',
    'id',
    'label',
    'upstreamId',
    'enabled',
    'roles',
    'effort',
    'baseEffort',
    'levels',
    'tools',
    'budget',
    'vision',
    'output',
    'context',
    'codex',
    'pricing',
    'thinking'
  ];
  return Object.fromEntries(
    fields.filter((key) => Object.hasOwn(model, key)).map((key) => [key, model[key]])
  );
}
function panelConfig(config) {
  const safe = (config && typeof config === 'object' && !Array.isArray(config)) ? config : {};
  const rawProviders = Array.isArray(safe.providers) ? safe.providers : [];
  return {
    enabled: safe.enabled === true,
    subagentRouting: normalizeSubagentRouting(safe.subagentRouting),
    providers: rawProviders
      .filter((p) => p && typeof p === 'object' && !Array.isArray(p))
      .map(
        ({ id, name, preset, protocol, deepseek, baseUrl, models, enabled, allowLanHttp }) => ({
          name, preset,
          id,
          protocol: protocol==='deepseek'?'chat':protocol,
          deepseek: protocol==='deepseek' || deepseek || undefined,
          baseUrl,
          allowLanHttp,
          models: (Array.isArray(models) ? models : [])
            .filter((m) => m && typeof m === 'object' && !Array.isArray(m))
            .map(publicModel),
          enabled
        })
      )
  };
}
function sameDestination(old, next) {
  if (!old || !next || typeof old !== 'object' || typeof next !== 'object') return false;
  if (old.id !== next.id) return false;
  const official = ['https://api.deepseek.com','https://api.deepseek.com/v1','https://api.deepseek.com/anthropic'];
  if ([old,next].every(p=>official.includes(p.baseUrl))) return true;
  if (old.baseUrl !== next.baseUrl) return false;
  if (old.protocol==='deepseek' && next.protocol==='chat') return true;
  return old.protocol === next.protocol || (old.preset === 'openai' && next.preset === 'openai' &&
    old.baseUrl === 'https://api.openai.com/v1' && [old.protocol,next.protocol].every(x=>['chat','responses'].includes(x)));
}
module.exports.sameDestination = sameDestination;

function writeConfig(saved, filename) {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) {
    throw Error('Invalid model settings');
  }
  const target = filename || resolveCustomModelsConfigPath();
  const cacheKey = path.resolve(target);
  fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  const tmp = target + '.' + require('node:crypto').randomUUID();
  const serialized = JSON.stringify(sanitizeConfigTree(saved), null, 2) + '\n';
  fs.writeFileSync(tmp, serialized, { mode: 0o600, flag: 'wx' });
  try {
    fs.renameSync(tmp, target);
  } catch (err) {
    try { fs.rmSync(tmp, { force: true }); } catch { }
    throw err;
  } finally {
    configReadCache.delete(cacheKey);
  }
}

function saveConfig(next, filename) {
  if (!next || typeof next !== 'object' || Array.isArray(next) || !Array.isArray(next.providers))
    throw Error('Invalid model settings');
  if (next.removed !== undefined && !Array.isArray(next.removed))
    throw Error('Invalid removed models');
  for (const p of next.providers) {
    if (!p || typeof p !== 'object' || Array.isArray(p) || !Array.isArray(p.models))
      throw Error('Invalid provider');
    for (const m of p.models) {
      if (!m || typeof m !== 'object' || Array.isArray(m))
        throw Error('Invalid model or duplicate slot');
    }
  }
  const target = filename || resolveCustomModelsConfigPath();
  return withFileLockSync(target, () => {
    const current = readConfig(target);
    const currentProviders = Array.isArray(current.providers) ? current.providers : [];
    const providers = new Set();
    const oldSlots = new Map();
    for (const p of currentProviders) {
      if (!p || typeof p !== 'object' || !Array.isArray(p.models)) continue;
      for (const m of p.models) {
        if (m && Number.isInteger(m.slot)) oldSlots.set(m.slot, JSON.stringify([p.id, m.id]));
      }
    }
    const retired = new Set(
      Array.isArray(current.retiredSlots)
        ? current.retiredSlots.filter((s) => isValidSlotNumber(s))
        : []
    );
    const reserved = new Set([...oldSlots.keys(), ...retired]);
    for (const p of currentProviders) {
      if (!p || typeof p !== 'object' || !Array.isArray(p.models)) continue;
      for (const m of p.models) {
        if (!m || typeof m !== 'object') continue;
        if (m.levelSlots && typeof m.levelSlots === 'object' && !Array.isArray(m.levelSlots)) {
          for (const slot of Object.values(m.levelSlots)) {
            if (isValidSlotNumber(slot)) reserved.add(slot);
          }
        }
      }
    }
    const prepared = sanitizeConfigTree(structuredClone(next));
    for (const p of prepared.providers) for (const m of p.models) {
      if (m.slot != null && (!Number.isInteger(m.slot) || m.slot < 0 || m.slot > 1650))
        throw Error('Invalid model or duplicate slot');
      if (m.slot != null && reserved.has(m.slot) && !oldSlots.has(m.slot))
        throw Error('Slot already reserved');
      if (m.slot != null) reserved.add(m.slot);
    }
    let free = 1650;
    for (const p of prepared.providers) for (const m of p.models) {
      if (m.slot != null) continue;
      while (reserved.has(free)) free--;
      if (free < 0) throw Error('No free model slots');
      m.slot = free--;
    }
    const normalizedSubagentRouting = prepared.subagentRouting !== undefined
      ? normalizeSubagentRouting(prepared.subagentRouting, { strict: true })
      : normalizeSubagentRouting(current.subagentRouting);
    const saved = {
      enabled: prepared.enabled === true,
      subagentRouting: normalizedSubagentRouting,
      providers: prepared.providers.map((p) => {
        if (typeof p.id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(p.id) || providers.has(p.id)) throw Error('Invalid ID');
        providers.add(p.id);
        const old = currentProviders.find(
          (x) => sameDestination(x, p)
        );
        const apiKey = p.apiKey || old?.apiKey;
        for (const m of p.models) {
          if (m.pricing != null) require('./model-pricing').validate(m.pricing);
          if (oldSlots.has(m.slot) && oldSlots.get(m.slot) !== JSON.stringify([p.id, m.id]))
            throw Error('Slot already reserved');
          oldSlots.delete(m.slot);
          if (Object.keys(m).length !== Object.keys(publicModel(m)).length)
            throw Error('Unknown model option');
        }
        return {
          id: p.id,
          name: typeof p.name === 'string' ? p.name.trim().slice(0, 100) : undefined,
          preset: ['openai', 'deepseek', 'claude'].includes(p.preset) ? p.preset : undefined,
          protocol: p.protocol,
          deepseek: p.deepseek === true || undefined,
          baseUrl: p.baseUrl,
          allowLanHttp: p.allowLanHttp === true,
          enabled: p.enabled,
          models: p.models.map(publicModel),
          apiKey
        };
      })
    };
    const activeUsedSlots = new Set(retired);
    for (const p of saved.providers) {
      for (const m of p.models) {
        if (isValidSlotNumber(m.slot)) activeUsedSlots.add(m.slot);
      }
    }
    for (const p of saved.providers) for (const m of p.models) {
      const previous = currentProviders.find(x => x && x.id === p.id)?.models?.find(x => x && x.slot === m.slot);
      if (m.baseEffort !== undefined && m.baseEffort !== '' && (typeof m.baseEffort !== 'string' || !Object.hasOwn(levels, m.baseEffort))) {
        throw Error('Invalid thinking levels');
      }
      const isGrouped = Array.isArray(m.levels) && m.levels.length > 1;
      if (!isGrouped) {
        if (wasGroupedOrDirtyModel(previous)) {
          delete m.baseEffort;
          delete m.levelSlots;
          if (Array.isArray(m.levels) && m.levels.length === 0) {
            delete m.levels;
          }
          continue;
        }
        const anchoredBase = (typeof previous?.baseEffort === 'string' && Object.hasOwn(levels, previous.baseEffort))
          ? previous.baseEffort
          : (typeof previous?.effort === 'string' && Object.hasOwn(levels, previous.effort))
            ? previous.effort
            : (typeof m.baseEffort === 'string' && Object.hasOwn(levels, m.baseEffort))
              ? m.baseEffort
              : (typeof m.effort === 'string' && Object.hasOwn(levels, m.effort) ? m.effort : 'none');
        m.baseEffort = anchoredBase;
        delete m.levelSlots;
        continue;
      }
      for (const level of m.levels) {
        if (!Object.hasOwn(levels, level)) throw Error('Invalid thinking level');
      }
      const prevBase = (typeof previous?.baseEffort === 'string' && Object.hasOwn(levels, previous.baseEffort))
        ? previous.baseEffort
        : (previous && Array.isArray(previous.levels) && previous.levels.length > 1 && typeof previous.effort === 'string' && Object.hasOwn(levels, previous.effort))
          ? previous.effort
          : undefined;
      m.baseEffort = (prevBase !== undefined && m.levels.includes(prevBase))
        ? prevBase
        : (typeof m.effort === 'string' && m.levels.includes(m.effort) ? m.effort : m.levels[0]);
      const assigned = {};
      if (previous?.levelSlots && typeof previous.levelSlots === 'object' && !Array.isArray(previous.levelSlots)) {
        for (const [level, levelSlot] of Object.entries(previous.levelSlots)) {
          if (
            level !== m.baseEffort &&
            m.levels.includes(level) &&
            isValidSlotNumber(levelSlot) &&
            !activeUsedSlots.has(levelSlot)
          ) {
            assigned[level] = levelSlot;
            activeUsedSlots.add(levelSlot);
            reserved.add(levelSlot);
          }
        }
      }
      for (const level of m.levels) {
        if (level === m.baseEffort || assigned[level] != null) continue;
        while (reserved.has(free) || activeUsedSlots.has(free)) free--;
        if (free < 0) throw Error('No free model slots');
        assigned[level] = free;
        activeUsedSlots.add(free);
        reserved.add(free--);
      }
      if (Object.keys(assigned).length) m.levelSlots = assigned;
      else delete m.levelSlots;
    }
    if (Array.isArray(current.retiredPricing)) saved.retiredPricing = current.retiredPricing;
    for (const item of prepared.removed || []) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw Error('Invalid removed models');
      const { provider, id, slot } = item;
      if (oldSlots.get(slot) !== JSON.stringify([provider, id])) throw Error('模型配置已变化，请刷新后重试');
      const previous = currentProviders.find(p => p && p.id === provider).models.find(m => m && m.slot === slot);
      const { upstreamId, label, pricing, levelSlots } = previous;
      const slug = 'cv-' + createHash('sha256').update(JSON.stringify([provider, id, resolveEffectiveBaseEffort(previous)])).digest('hex').slice(0, 20);
      (saved.retiredPricing ??= []).push({ slot, id, slug, upstreamId, label, pricing, levelSlots });
      retired.add(slot);
      if (previous.levelSlots && typeof previous.levelSlots === 'object' && !Array.isArray(previous.levelSlots)) {
        for (const n of Object.values(previous.levelSlots)) {
          if (isValidSlotNumber(n)) retired.add(n);
        }
      }
      oldSlots.delete(slot);
    }
    if (oldSlots.size) throw Error('模型配置已变化，请刷新后重试');
    if (retired.size) saved.retiredSlots = [...retired];
    catalog(saved);
    writeConfig(saved, target);
    return panelConfig(saved);
  });
}

function saveQuickEffort(slot, effort, filename) {
  const target = filename || resolveCustomModelsConfigPath();
  if (
    slot === null ||
    slot === undefined ||
    typeof slot === 'boolean' ||
    Array.isArray(slot) ||
    (typeof slot === 'string' && !slot.trim())
  ) {
    throw Error('Invalid quick effort parameters');
  }
  const slotNum = Number(slot);
  const lvl = String(effort || '').trim().toLowerCase();
  if (!Number.isInteger(slotNum) || !Object.hasOwn(levels, lvl)) {
    throw Error('Invalid quick effort parameters');
  }
  return withFileLockSync(target, () => {
    const current = readConfig(target);
    const currentProviders = Array.isArray(current.providers) ? current.providers : [];
    let targetModel = null;
    for (const p of currentProviders) {
      if (!p || typeof p !== 'object' || !Array.isArray(p.models)) continue;
      for (const m of p.models) {
        if (!m || typeof m !== 'object' || Array.isArray(m)) continue;
        if (Number(m.slot) === slotNum) {
          targetModel = m;
          break;
        }
      }
      if (targetModel) break;
    }
    if (!targetModel) {
      for (const p of currentProviders) {
        if (!p || typeof p !== 'object' || !Array.isArray(p.models)) continue;
        for (const m of p.models) {
          if (!m || typeof m !== 'object' || Array.isArray(m)) continue;
          if (
            m.levelSlots &&
            typeof m.levelSlots === 'object' &&
            !Array.isArray(m.levelSlots) &&
            Object.values(m.levelSlots).some((levelSlot) => Number(levelSlot) === slotNum)
          ) {
            targetModel = m;
            break;
          }
        }
        if (targetModel) break;
      }
    }
    if (!targetModel) throw Error('Model slot not found');
    const retiredSet = new Set(
      Array.isArray(current.retiredSlots)
        ? current.retiredSlots.filter((s) => isValidSlotNumber(s))
        : []
    );
    const reserved = new Set(retiredSet);
    const usedSlots = new Set(retiredSet);
    for (const p of currentProviders) {
      if (!p || typeof p !== 'object' || !Array.isArray(p.models)) continue;
      for (const item of p.models) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
        if (isValidSlotNumber(item.slot)) {
          reserved.add(item.slot);
          usedSlots.add(item.slot);
        }
        if (item.levelSlots && typeof item.levelSlots === 'object' && !Array.isArray(item.levelSlots)) {
          for (const levelSlot of Object.values(item.levelSlots)) {
            if (isValidSlotNumber(levelSlot)) {
              reserved.add(levelSlot);
            }
          }
        }
      }
    }
    let free = 1650;
    const reconcileGroupedLevelSlots = (gm, effectiveBase) => {
      const nextLevelSlots = {};
      if (gm.levelSlots && typeof gm.levelSlots === 'object' && !Array.isArray(gm.levelSlots)) {
        for (const [levelKey, levelSlot] of Object.entries(gm.levelSlots)) {
          if (
            levelKey !== effectiveBase &&
            gm.levels.includes(levelKey) &&
            isValidSlotNumber(levelSlot) &&
            !usedSlots.has(levelSlot)
          ) {
            nextLevelSlots[levelKey] = levelSlot;
            usedSlots.add(levelSlot);
            reserved.add(levelSlot);
          }
        }
      }
      for (const level of gm.levels) {
        if (level === effectiveBase || isValidSlotNumber(nextLevelSlots[level])) continue;
        while (reserved.has(free) || usedSlots.has(free)) free--;
        if (free < 0) throw Error('No free model slots');
        nextLevelSlots[level] = free;
        usedSlots.add(free);
        reserved.add(free--);
      }
      if (Object.keys(nextLevelSlots).length) gm.levelSlots = nextLevelSlots;
      else delete gm.levelSlots;
    };
    const m = targetModel;
    const prevEffort = m.effort;
    const prevBase = m.baseEffort;
    const isGrouped = Array.isArray(m.levels) && m.levels.length > 1;
    m.effort = lvl;
    if (isGrouped) {
      if (m.thinking === false && lvl !== 'none') {
        m.thinking = true;
      }
      if (!m.levels.includes(lvl)) {
        m.levels = [...m.levels, lvl];
      }
      const hasEmptyPrevBase = prevBase === undefined || prevBase === null || prevBase === '';
      if (typeof prevBase === 'string' && m.levels.includes(prevBase)) {
        m.baseEffort = prevBase;
      } else if (hasEmptyPrevBase && typeof prevEffort === 'string' && m.levels.includes(prevEffort)) {
        m.baseEffort = prevEffort;
      } else {
        m.baseEffort = lvl;
      }
      reconcileGroupedLevelSlots(m, m.baseEffort);
    } else {
      if (hasResidualSingleModelGroupedState(m)) {
        delete m.baseEffort;
        delete m.levelSlots;
        if (Array.isArray(m.levels) && m.levels.length === 1) {
          delete m.levels;
        }
      } else {
        if (typeof m.baseEffort !== 'string' || !Object.hasOwn(levels, m.baseEffort)) {
          m.baseEffort = (typeof prevEffort === 'string' && Object.hasOwn(levels, prevEffort))
            ? prevEffort
            : 'none';
        }
        delete m.levelSlots;
      }
      if (lvl === 'none') {
        m.thinking = false;
      } else if (m.thinking === false) {
        m.thinking = true;
      }
    }
    for (const p of currentProviders) {
      if (!p || typeof p !== 'object' || !Array.isArray(p.models)) continue;
      for (const item of p.models) {
        if (!item || typeof item !== 'object' || Array.isArray(item) || item === targetModel) continue;
        if (Array.isArray(item.levels) && item.levels.length > 1) {
          if (
            item.baseEffort !== undefined &&
            item.baseEffort !== '' &&
            (typeof item.baseEffort !== 'string' || !item.levels.includes(item.baseEffort))
          ) {
            item.baseEffort = (typeof item.effort === 'string' && item.levels.includes(item.effort))
              ? item.effort
              : item.levels[0];
          }
          const itemBase = resolveEffectiveBaseEffort(item);
          reconcileGroupedLevelSlots(item, itemBase);
        }
      }
    }
    catalog(current);
    writeConfig(current, target);
    return panelConfig(current);
  });
}

function extractCustomModelBrandMeta(config) {
  if (!config || config.enabled !== true || !Array.isArray(config.providers)) return [];
  const disambiguation = buildProviderDisambiguation(config);
  const out = [];
  for (const p of config.providers) {
    if (!p || p.enabled === false || !Array.isArray(p.models)) continue;
    for (const m of p.models) {
      if (!m || m.enabled === false) continue;
      const baseLabel = String(m.label || m.id || '').trim();
      if (!baseLabel) continue;
      const disambiguated = disambiguation.resolve(p.id, baseLabel);
      const brand = resolveModelBrand({
        id: m.id,
        upstreamId: m.upstreamId,
        label: baseLabel,
        preset: p.preset,
        providerId: p.id,
        providerName: p.name,
        baseUrl: p.baseUrl,
        protocol: p.protocol
      }) || 'custom';
      const grouped = Array.isArray(m.levels) && m.levels.length > 1;
      const hasExplicitEffort = Boolean(
        (typeof m.effort === 'string' && Object.hasOwn(levels, m.effort)) ||
        (typeof m.baseEffort === 'string' && Object.hasOwn(levels, m.baseEffort))
      );
      const isKnownEffortFamily = Boolean(
        p.preset === 'deepseek' ||
        p.preset === 'openai' ||
        p.preset === 'claude' ||
        /deepseek|claude|gpt-[56]|^o[134]|codex/i.test(String(m.upstreamId || m.id || ''))
      );
      const supportsEffort = Boolean(
        grouped ||
        m.thinking === true ||
        hasExplicitEffort ||
        isKnownEffortFamily
      );
      const quickLevels = p.preset === 'deepseek' || /deepseek/i.test(String(m.upstreamId || m.id || ''))
        ? ['none', 'low', 'high', 'max']
        : ['none', 'low', 'medium', 'high', 'max'];
      out.push({
        label: disambiguated.effectiveLabel,
        baseLabel: disambiguated.baseLabel,
        providerBadge: disambiguated.providerBadge,
        id: m.id,
        upstreamId: m.upstreamId || m.id,
        brand,
        preset: p.preset || '',
        providerId: p.id,
        providerName: p.name || '',
        baseUrl: p.baseUrl || '',
        protocol: p.protocol || '',
        slot: m.slot,
        effort: m.effort || (m.thinking === false ? 'none' : 'high'),
        levels: Array.isArray(m.levels) ? m.levels.slice() : [],
        grouped,
        supportsEffort,
        quickLevels
      });
    }
  }
  return out;
}

function extractCustomRoleIds(config) {
  if (!config || config.enabled !== true) return null;
  let rows;
  try {
    rows = catalog(config);
  } catch {
    return null;
  }
  const orchestrators = [];
  const executors = [];
  for (const m of rows) {
    if (!m.active || !Array.isArray(m.roles) || !m.roles.length) continue;
    const roleId = m.family || m.slug;
    if (m.roles.includes('orchestrator') && !orchestrators.includes(roleId)) orchestrators.push(roleId);
    if (m.roles.includes('executor') && !executors.includes(roleId)) executors.push(roleId);
  }
  if (!orchestrators.length && !executors.length) return null;
  return { orchestrators, executors };
}

module.exports.resolveCustomModelsConfigPath = resolveCustomModelsConfigPath;
module.exports.panelConfig = panelConfig;
module.exports.saveConfig = saveConfig;
module.exports.writeConfig = writeConfig;
module.exports.invalidateConfigCache = invalidateConfigCache;
module.exports.saveQuickEffort = saveQuickEffort;
module.exports.buildProviderDisambiguation = buildProviderDisambiguation;
module.exports.extractCustomModelBrandMeta = extractCustomModelBrandMeta;
module.exports.extractCustomRoleIds = extractCustomRoleIds;
module.exports.normalizeSubagentRouting = normalizeSubagentRouting;
module.exports.buildCustomModelRef = buildCustomModelRef;
module.exports.resolveCustomModelRef = resolveCustomModelRef;
module.exports.inferSubagentSlot = inferSubagentSlot;
module.exports.classifySubagentRequest = classifySubagentRequest;
module.exports.SUBAGENT_ROUTING_MODES = SUBAGENT_ROUTING_MODES;
module.exports.SUBAGENT_SLOT_KEYS = SUBAGENT_SLOT_KEYS;
module.exports.isLoopbackHost = isLoopbackHost;
module.exports.isIpLiteralHost = isIpLiteralHost;
module.exports.isDirectLocalOrPrivateHost = isDirectLocalOrPrivateHost;
module.exports.isAllowedLocalHttpUrl = isAllowedLocalHttpUrl;
module.exports.LOCAL_HTTP_FALLBACK_KEY = LOCAL_HTTP_FALLBACK_KEY;
