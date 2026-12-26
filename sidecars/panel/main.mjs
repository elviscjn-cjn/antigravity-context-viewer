#!/usr/bin/env node
import crypto from 'node:crypto';
import net from 'node:net';
import { createRequire } from 'node:module';
import { existsSync, fstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  READ_CACHE_DEFAULT_MAX_ENTRIES,
  stableSerializeKey,
  createSingleFlightReadCache as createSharedSingleFlightReadCache
} from './single-flight-cache.mjs';

const require = createRequire(import.meta.url);
const PANEL_DIR = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = resolve(PANEL_DIR, '..', '..');
const resolvePluginModule = (filename) => {
  const flatPath = join(PLUGIN_ROOT, filename);
  if (existsSync(flatPath)) return flatPath;
  const libPath = join(PLUGIN_ROOT, 'lib', filename);
  return existsSync(libPath) ? libPath : flatPath;
};

const { getStateDir, isIsolatedTestPath } = require(resolvePluginModule('asar-engine.js'));
const { PROJECT_VERSION, loadModulesConfig } = require(resolvePluginModule('modules-config.js'));
const { getHostGuardOverview, enableHostGuard, disableHostGuard, readActiveDesktopAsarInstallation } = require(resolvePluginModule('host-guard.js'));
const {
  getPluginSettings,
  savePluginSettings,
  trimCollectorIdleMemory,
  isCollectorLiteModeActive
} = require(resolvePluginModule('meter-collector.js'));
const liveHostMod = require(resolvePluginModule('live-host.js'));
const {
  startEmbeddedLiveHost,
  inspectLiveCdpState,
  filterOwnedCdpPages,
  reinjectMissingCdpPagesIfNeeded,
  filterSelfOwnedCdpBridgePages,
  detachForeignOwnedCdpBridgePages,
  isExternalOpenBlockedInTestMode
} = liveHostMod;
const {
  injectRuntimeI18nIntoTargets,
  probeRuntimeI18nTargets,
  resolveRuntimeChineseConfig,
  buildConfigSignature,
  isAllowedPluginIframeUrl,
  sanitizeTargetUrl,
  trimRuntimeI18nCaches
} = require(resolvePluginModule('live-i18n.js'));
const { tryHotDispose } = require(resolvePluginModule('restore.js'));
const {
  configureDesktopLaunchEntries,
  relaunchDesktopHost,
  resolveEffectiveProxyLaunchSpec,
  inspectLauncherStatus
} = require(resolvePluginModule('launcher-config.js'));
const { DEFAULT_CONTEXT_OVERRIDE_SPEC, getSharedCloudCodeProxy } = require(resolvePluginModule('cloudcode-proxy.js'));
const { cleanupStaleAccountTempFiles } = require(resolvePluginModule('meter-accounts.js'));
const { requestWithProxyTunnel } = require(resolvePluginModule('meter-proxy.js'));

const LEASE_FILENAME = '.sidecar-lease.json';
const POLL_INTERVAL_MS = 2500;
const POLL_IDLE_INTERVAL_MS = 30000;
const LEASE_HEARTBEAT_MS = 10000;
const SNAPSHOT_TTL_FAST_MS = 15000;
const SNAPSHOT_TTL_MEDIUM_MS = 30000;
const SNAPSHOT_TTL_SLOW_MS = 60000;
const READ_SINGLE_FLIGHT_WINDOW_MS = 350;
const IDLE_MEMORY_MAINTENANCE_INTERVAL_MS = 60000;
const IDLE_CLIENT_QUIET_MS = 15000;
const HOST_LIVENESS_INTERVAL_MS = 4000;
const HOST_LIVENESS_MAX_MISSES = 4;
const HOST_LIVENESS_PROBE_TIMEOUT_MS = 1500;
const STANDALONE_MAX_BODY_BYTES = 1024 * 1024;
const STANDALONE_IMAGE_UPLOAD_MAX_BODY_BYTES = 14 * 1024 * 1024;
export const SIDECAR_READ_ONLY_INVOKE_ROUTES = new Set([
  '/scan',
  '/turn-state',
  '/quota',
  '/token-history',
  '/accounts-overview',
  '/get-settings',
  '/star-badge-status',
  '/community-submit-status',
  '/community-lounge-feed',
  '/modules-status',
  '/cloudcode-context-status',
  '/native-migration-status',
  '/launcher-status',
  '/host-guard-status',
  '/runtime-info',
  '/swarm-session-status',
  '/anti-silence-nudge-status',
  '/rehydrate-status',
  '/autoguard-status',
  '/enhance-status',
  '/context-unlock-status',
  '/host-theme',
  '/host-install-path',
  '/session-storage-stats',
  '/session-search-query',
  '/config-backup-snapshots',
  '/config-sync-status',
  '/gemini-reset-status'
]);
export const ALLOWED_SIDECAR_INVOKE_ROUTES = new Set([
  '/scan',
  '/turn-state',
  '/quota',
  '/token-history',
  '/accounts-overview',
  '/accounts-action',
  '/get-settings',
  '/save-settings',
  '/star-badge-status',
  '/star-badge-verify',
  '/community-submit-status',
  '/community-submit-issue',
  '/community-submit-pr',
  '/community-auth-start',
  '/community-auth-poll',
  '/community-auth-cancel',
  '/community-auth-disconnect',
  '/community-lounge-feed',
  '/community-lounge-comment',
  '/community-upload-image',
  '/gemini-reset-status',
  '/open-external',
  '/session-batch-action',
  '/session-storage-stats',
  '/session-storage-reclaim',
  '/session-search-query',
  '/session-tags-action',
  '/session-bookmarks-action',
  '/sidebar-decorations-action',
  '/config-backup-export',
  '/config-backup-preview',
  '/config-backup-import',
  '/config-backup-snapshots',
  '/config-backup-restore-snapshot',
  '/config-sync-status',
  '/config-sync-save',
  '/config-sync-run',
  '/code-snippet-open-editor',
  '/modules-status',
  '/toggle-module',
  '/test-proxy',
  '/cloudcode-context-status',
  '/cloudcode-context-save',
  '/native-migration-status',
  '/native-migration-restore-asar',
  '/launcher-status',
  '/launcher-configure',
  '/native-mount-mode',
  '/host-guard-status',
  '/host-guard-action',
  '/runtime-info',
  '/check-update',
  '/apply-update',
  '/custom-models',
  '/swarm-session-status',
  '/anti-silence-nudge-status',
  '/anti-silence-nudge-apply',
  '/anti-silence-nudge-disable',
  '/rehydrate-status',
  '/rehydrate-apply',
  '/rehydrate-disable',
  '/rehydrate-restore',
  '/rehydrate-install-python',
  '/autoguard-status',
  '/autoguard-apply',
  '/autoguard-disable',
  '/autoguard-restore',
  '/enhance-status',
  '/enhance-apply',
  '/enhance-restore',
  '/restart-language-servers',
  '/context-unlock-status',
  '/context-unlock-apply',
  '/context-unlock-restore',
  '/translate-work-steps',
  '/sync-work-steps-rule',
  '/predict-next-prompt',
  '/host-theme',
  '/host-install-path',
  '/export-ledger'
]);

const CONVERSATION_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GEMINI_RESET_STATUS_CACHE_TTL_MS = 5 * 60 * 1000;
export const GEMINI_RESET_STATUS_NEGATIVE_CACHE_TTL_MS = 30 * 1000;
const GEMINI_RESET_ANNOUNCEMENT_URL = 'https://discuss.ai.google.dev/t/antigravity-quota-reset-updates/latest.json';
let geminiResetFallbackCache = {
  value: null,
  expiresAtMs: 0,
  negative: false
};
let geminiResetFallbackInFlight = null;

export function clearGeminiResetStatusFallbackCache() {
  geminiResetFallbackCache = {
    value: null,
    expiresAtMs: 0,
    negative: false
  };
  geminiResetFallbackInFlight = null;
}

export function extractConversationIdFromTargetUrl(rawUrl) {
  const text = String(rawUrl || '').trim();
  if (!text) return '';
  try {
    const parsed = new URL(text, 'http://127.0.0.1');
    const focused = String(parsed.searchParams.get('focused') || '').trim();
    if (CONVERSATION_UUID_RE.test(focused)) {
      return focused;
    }
    const segMatch = parsed.pathname.match(/(?:^|\/)(?:c|cascade|chat)\/([^/?#]+)/i);
    if (segMatch && segMatch[1]) {
      let decodedSeg = segMatch[1];
      try {
        decodedSeg = decodeURIComponent(segMatch[1]);
      } catch { }
      const trimmedSeg = decodedSeg.trim();
      if (CONVERSATION_UUID_RE.test(trimmedSeg)) {
        return trimmedSeg;
      }
      if (!focused || focused.toLowerCase() === '_new') {
        const slots = trimmedSeg.split('+');
        for (const rawSlot of slots) {
          const slot = rawSlot.trim();
          if (CONVERSATION_UUID_RE.test(slot)) {
            return slot;
          }
        }
      }
    }
  } catch { }
  return '';
}

export function isBlankConversationTargetUrl(rawUrl) {
  const text = String(rawUrl || '').trim();
  if (!text) return false;
  try {
    const parsed = new URL(text, 'http://127.0.0.1');
    const focused = String(parsed.searchParams.get('focused') || '').trim();
    if (CONVERSATION_UUID_RE.test(focused)) {
      return false;
    }
    const segMatch = parsed.pathname.match(/(?:^|\/)(?:c|cascade|chat)\/([^/?#]+)/i);
    if (!segMatch || !segMatch[1]) return false;
    let decodedSeg = segMatch[1];
    try {
      decodedSeg = decodeURIComponent(segMatch[1]);
    } catch { }
    const slots = decodedSeg.split('+').map((slot) => slot.trim()).filter(Boolean);
    if (slots.length === 0) return false;
    return slots.every((slot) => slot.toLowerCase() === '_new');
  } catch {
    return false;
  }
}

const STANDALONE_FORBIDDEN_JSON_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function stripForbiddenStandaloneJsonKeys(value) {
  if (Array.isArray(value)) {
    return value.map((item) => stripForbiddenStandaloneJsonKeys(item));
  }
  if (!value || typeof value !== 'object') {
    return value;
  }
  const clean = {};
  for (const key of Object.keys(value)) {
    if (STANDALONE_FORBIDDEN_JSON_KEYS.has(key)) continue;
    clean[key] = stripForbiddenStandaloneJsonKeys(value[key]);
  }
  return clean;
}

export function parseSafeStandaloneJsonBody(rawBody) {
  const text = String(rawBody || '').trim();
  if (!text) return {};
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid JSON object payload');
  }
  return stripForbiddenStandaloneJsonKeys(parsed);
}

function sanitizeResetText(rawText, maxLen = 280) {
  return String(rawText ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[\x00-\x1f\x7f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function sanitizeResetHttpUrl(rawUrl) {
  const cleaned = String(rawUrl || '').trim();
  if (!cleaned || /[\r\n\t\x00-\x1f\x7f]/.test(cleaned)) return '';
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.href.slice(0, 512);
  } catch {
    return '';
  }
}

export function sanitizeGeminiResetAnnouncementPayload(rawPayload, meta = {}) {
  const data = rawPayload && typeof rawPayload === 'object' && !Array.isArray(rawPayload) ? rawPayload : {};
  const rawItems = Array.isArray(data.announcements)
    ? data.announcements
    : (Array.isArray(data.items) ? data.items : []);
  const announcements = [];
  for (const item of rawItems.slice(0, 20)) {
    if (!item || typeof item !== 'object') continue;
    const title = sanitizeResetText(item.title || item.headline || '', 200);
    const summary = sanitizeResetText(item.summary || item.excerpt || item.message || '', 280);
    const url = sanitizeResetHttpUrl(item.url || item.link || '');
    const updatedAt = sanitizeResetText(item.updatedAt || item.publishedAt || item.date || '', 64);
    if (!title && !summary) continue;
    announcements.push({
      title,
      summary,
      ...(url ? { url } : {}),
      ...(updatedAt ? { updatedAt } : {})
    });
  }
  const title = sanitizeResetText(data.title, 200) || sanitizeResetText(announcements[0]?.title, 200);
  const summary = sanitizeResetText(data.summary || data.message, 280) || sanitizeResetText(announcements[0]?.summary, 280);
  const url = sanitizeResetHttpUrl(data.url) || sanitizeResetHttpUrl(announcements[0]?.url);
  const rawStatus = sanitizeResetText(data.status || '', 48).toLowerCase();
  const status = rawStatus || (data.active === true || announcements.length > 0 ? 'announced' : 'unknown');
  const fetchedAt = Number.isFinite(Number(data.fetchedAt))
    ? Number(data.fetchedAt)
    : Number(meta.fetchedAt || Date.now());
  return {
    ok: data.ok !== false,
    source: sanitizeResetText(meta.source || data.source || 'sidecar_fallback', 64) || 'sidecar_fallback',
    cached: Boolean(meta.cached ?? data.cached),
    fetchedAt,
    status,
    active: Boolean(data.active === true || announcements.length > 0),
    title,
    summary,
    ...(url ? { url } : {}),
    ...(data.latestReset && typeof data.latestReset === 'object' ? { latestReset: data.latestReset, latest_reset: data.latestReset } : {}),
    ...(data.stats && typeof data.stats === 'object' ? { stats: data.stats } : {}),
    ...(data.attribution && typeof data.attribution === 'object' ? { attribution: data.attribution } : {}),
    announcements
  };
}

export async function fetchGeminiResetStatusFallback(options = {}) {
  const nowFn = typeof options.now === 'function' ? options.now : Date.now;
  const nowMs = Number(nowFn());
  const force = options.force === true;
  const ttlMs = Number.isFinite(Number(options.cacheTtlMs))
    ? Math.max(0, Number(options.cacheTtlMs))
    : GEMINI_RESET_STATUS_CACHE_TTL_MS;
  const negativeTtlMs = options.negativeCacheTtlMs !== undefined
    ? Math.max(0, Number(options.negativeCacheTtlMs) || 0)
    : (ttlMs > 0 ? Math.min(ttlMs, GEMINI_RESET_STATUS_NEGATIVE_CACHE_TTL_MS) : 0);
  const isTestEnv = Boolean(
    options.testMode === true
    || process.env.AG_METER_TEST_MODE === '1'
    || process.env.NODE_ENV === 'test'
    || process.env.NODE_TEST_CONTEXT
  );

  if (!force && (ttlMs > 0 || negativeTtlMs > 0) && geminiResetFallbackCache.value && nowMs < geminiResetFallbackCache.expiresAtMs) {
    return {
      ...geminiResetFallbackCache.value,
      cached: true
    };
  }

  const hasCustomFetch = typeof options.fetchImpl === 'function';
  const hasCustomProxyRequest = typeof options.proxyRequestImpl === 'function';

  if (isTestEnv && !hasCustomFetch && !hasCustomProxyRequest && options.allowProxyTunnelInTest !== true) {
    const offlinePayload = sanitizeGeminiResetAnnouncementPayload(
      { status: 'unknown', active: false, announcements: [], summary: '' },
      { source: 'test_mode_offline', cached: false, fetchedAt: nowMs }
    );
    if (ttlMs > 0) {
      geminiResetFallbackCache = {
        value: offlinePayload,
        expiresAtMs: nowMs + ttlMs,
        negative: false
      };
    }
    return offlinePayload;
  }

  if (!force && geminiResetFallbackInFlight) {
    const sharedRes = await geminiResetFallbackInFlight;
    return { ...sharedRes, cached: true };
  }

  const cacheNegativeResult = (source, fetchedAtMs) => {
    const failedPayload = sanitizeGeminiResetAnnouncementPayload(
      { status: 'unavailable', active: false, announcements: [], summary: '' },
      { source, cached: false, fetchedAt: fetchedAtMs }
    );
    if (negativeTtlMs > 0) {
      geminiResetFallbackCache = {
        value: failedPayload,
        expiresAtMs: fetchedAtMs + negativeTtlMs,
        negative: true
      };
    }
    return failedPayload;
  };

  const executeFetch = async () => {
    const attemptAtMs = Number(nowFn());
    const proxyRequestFn = hasCustomProxyRequest
      ? options.proxyRequestImpl
      : (!hasCustomFetch && typeof requestWithProxyTunnel === 'function' ? requestWithProxyTunnel : null);
    const fetchFn = hasCustomFetch ? options.fetchImpl : globalThis.fetch;

    if (typeof proxyRequestFn !== 'function' && typeof fetchFn !== 'function') {
      return cacheNegativeResult('sidecar_fallback_unavailable', attemptAtMs);
    }

    const controller = new AbortController();
    const timeoutMs = Math.max(500, Number(options.timeoutMs) || 6000);
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    timer.unref?.();
    try {
      const targetUrl = sanitizeResetHttpUrl(options.url || GEMINI_RESET_ANNOUNCEMENT_URL) || GEMINI_RESET_ANNOUNCEMENT_URL;
      let parsed = null;
      if (typeof proxyRequestFn === 'function') {
        const proxyConfigEnv = options.stateDir
          ? { ...(options.env || process.env), AG_METER_STATE_DIR: String(options.stateDir) }
          : (options.env || undefined);
        const defaultProxyConfigOptions = (options.stateDir || options.homeDir || proxyConfigEnv)
          ? {
              ...(proxyConfigEnv ? { env: proxyConfigEnv } : {}),
              ...(options.homeDir ? { homeDir: options.homeDir } : {})
            }
          : undefined;
        const mergedProxyOptions = {
          ...(defaultProxyConfigOptions ? { proxyConfigOptions: defaultProxyConfigOptions } : {}),
          ...(options.homeDir ? { homeDir: options.homeDir } : {}),
          ...(proxyConfigEnv ? { env: proxyConfigEnv } : {}),
          ...(options.proxyOptions && typeof options.proxyOptions === 'object' ? options.proxyOptions : {})
        };
        const tunnelRes = await proxyRequestFn(targetUrl, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          timeoutMs,
          maxBytes: 262144,
          stage: 'sidecar-gemini-reset-fallback',
          signal: controller.signal,
          ...mergedProxyOptions
        });
        const statusCode = Number(tunnelRes?.status ?? tunnelRes?.statusCode ?? 0);
        if (!tunnelRes || statusCode < 200 || statusCode >= 300) {
          return cacheNegativeResult('sidecar_fallback_http_error', attemptAtMs);
        }
        if (tunnelRes.json && typeof tunnelRes.json === 'object') {
          parsed = tunnelRes.json;
        } else {
          const rawText = String(tunnelRes.text ?? '').slice(0, 262144);
          parsed = rawText ? JSON.parse(rawText) : {};
        }
      } else {
        const response = await fetchFn(targetUrl, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: controller.signal
        });
        if (!response || !response.ok) {
          return cacheNegativeResult('sidecar_fallback_http_error', attemptAtMs);
        }
        const rawText = String(await response.text()).slice(0, 262144);
        parsed = rawText ? JSON.parse(rawText) : {};
      }
      const sanitized = sanitizeGeminiResetAnnouncementPayload(parsed, {
        source: 'sidecar_fallback',
        cached: false,
        fetchedAt: attemptAtMs
      });
      if (ttlMs > 0) {
        geminiResetFallbackCache = {
          value: sanitized,
          expiresAtMs: attemptAtMs + ttlMs,
          negative: false
        };
      }
      return sanitized;
    } catch {
      return cacheNegativeResult('sidecar_fallback_error', attemptAtMs);
    } finally {
      clearTimeout(timer);
    }
  };

  if (force) {
    return await executeFetch();
  }

  const task = executeFetch();
  geminiResetFallbackInFlight = task;
  try {
    return await task;
  } finally {
    if (geminiResetFallbackInFlight === task) {
      geminiResetFallbackInFlight = null;
    }
  }
}

function timingSafeStrEq(a, b) {
  const sa = Buffer.from(String(a || ''), 'utf8');
  const sb = Buffer.from(String(b || ''), 'utf8');
  if (sa.length === 0 || sa.length !== sb.length) return false;
  return crypto.timingSafeEqual(sa, sb);
}

function isLoopbackHostHeader(rawHost) {
  const h = String(rawHost || '').trim().toLowerCase();
  if (!h) return false;
  return /^127\.0\.0\.1(?::\d+)?$/.test(h) || /^localhost(?::\d+)?$/.test(h) || /^\[::1\](?::\d+)?$/.test(h);
}

function isAllowedStandaloneOrigin(rawOrigin) {
  if (!rawOrigin) return true;
  try {
    const u = new URL(String(rawOrigin));
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    return host === '127.0.0.1' || host === 'localhost' || host === '::1';
  } catch {
    return false;
  }
}

function readStaticAsset(filename) {
  return readFileSync(join(PANEL_DIR, filename), 'utf8');
}

let cachedSidecarI18n = null;
function loadSidecarI18nDicts() {
  if (cachedSidecarI18n) return cachedSidecarI18n;
  try {
    const p = join(PANEL_DIR, 'sidecar-i18n.json');
    if (existsSync(p)) {
      cachedSidecarI18n = JSON.parse(readFileSync(p, 'utf8'));
      return cachedSidecarI18n;
    }
  } catch { }
  return {};
}

const SIDECAR_CANONICAL_LOCALES = Object.freeze([
  'zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'pt-BR', 'it',
  'ru', 'uk', 'ar', 'hi', 'id', 'vi', 'th', 'tr', 'nl', 'pl', 'nb-NO',
  'es-419', 'bn', 'cs', 'fi', 'fil', 'kk', 'ms', 'ro', 'si', 'sv', 'uz'
]);
const SIDECAR_LATAM_ES_REGIONS = new Set([
  '419', 'ar', 'bo', 'cl', 'co', 'cr', 'cu', 'do', 'ec', 'gt',
  'hn', 'mx', 'ni', 'pa', 'pe', 'pr', 'py', 'sv', 'uy', 've', 'us'
]);

function normalizeSidecarLocaleCode(rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return 'zh-CN';
  const lowRaw = trimmed.toLowerCase().replace(/_/g, '-');
  if (lowRaw === 'auto' || lowRaw === 'follow' || lowRaw === 'default') return 'zh-CN';
  const exact = SIDECAR_CANONICAL_LOCALES.find((c) => c.toLowerCase() === lowRaw);
  if (exact) return exact;
  if (lowRaw.startsWith('zh-tw') || lowRaw.startsWith('zh-hk') || lowRaw.startsWith('zh-mo') || lowRaw.startsWith('zh-hant')) return 'zh-TW';
  if (lowRaw.startsWith('zh')) return 'zh-CN';
  if (lowRaw === 'nb' || lowRaw.startsWith('nb-') || lowRaw === 'no' || lowRaw.startsWith('no-')) return 'nb-NO';
  if (lowRaw.startsWith('pt')) return 'pt-BR';
  if (lowRaw.startsWith('es-')) {
    const region = lowRaw.slice(3).split('-')[0];
    return SIDECAR_LATAM_ES_REGIONS.has(region) ? 'es-419' : 'es';
  }
  if (lowRaw === 'tl' || lowRaw.startsWith('tl-') || lowRaw === 'fil' || lowRaw.startsWith('fil-')) return 'fil';
  if (lowRaw === 'cz' || lowRaw === 'cs' || lowRaw.startsWith('cs-')) return 'cs';
  if (lowRaw === 'in' || lowRaw.startsWith('in-')) return 'id';
  const base = lowRaw.split('-')[0];
  const baseHit = SIDECAR_CANONICAL_LOCALES.find((c) => c.toLowerCase() === base);
  return baseHit || 'en';
}

export function resolveSidecarLanguageBundle(settingsObj) {
  const raw = String(
    settingsObj?.panelLanguage ||
    settingsObj?.uiPreferences?.panelLanguage ||
    'zh-CN'
  ).trim() || 'zh-CN';
  const dicts = loadSidecarI18nDicts();
  const code = Object.prototype.hasOwnProperty.call(dicts, raw)
    ? raw
    : normalizeSidecarLocaleCode(raw);
  const baseEn = dicts.en || {};
  const fallbackEs = code === 'es-419' ? dicts.es : null;
  const target = dicts[code] || fallbackEs || baseEn;
  return {
    panelLanguage: code,
    isRtl: code === 'ar',
    i18n: { ...baseEn, ...target }
  };
}

function getCliFlagValue(flag) {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && idx + 1 < process.argv.length) return String(process.argv[idx + 1] || '').trim();
  const eqPrefix = `${flag}=`;
  const hit = process.argv.find(a => typeof a === 'string' && a.startsWith(eqPrefix));
  return hit ? hit.slice(eqPrefix.length).trim() : '';
}

function resolveSidecarLeasePath(stateDirOverride = null) {
  return join(stateDirOverride || getStateDir(), LEASE_FILENAME);
}

export function parseHostLsEndpoint(rawAddr) {
  const text = String(rawAddr || '').trim();
  if (!text || text === 'test.invalid') return null;
  const candidate = /^https?:\/\//i.test(text) ? text : `http://${text}`;
  try {
    const u = new URL(candidate);
    const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1') return null;
    const port = Number(u.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
    return { host, port };
  } catch {
    return null;
  }
}

export function probeTcpEndpointAlive(endpoint, timeoutMs = HOST_LIVENESS_PROBE_TIMEOUT_MS) {
  if (!endpoint || !endpoint.host || !endpoint.port) return Promise.resolve(false);
  return new Promise((resolveProbe) => {
    let settled = false;
    const done = (alive) => {
      if (settled) return;
      settled = true;
      try { socket.destroy(); } catch { }
      resolveProbe(alive);
    };
    const socket = net.createConnection({ host: endpoint.host, port: endpoint.port });
    socket.setTimeout(Math.max(200, Number(timeoutMs) || HOST_LIVENESS_PROBE_TIMEOUT_MS));
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

export function createHostLivenessWatcher({
  lsAddress,
  intervalMs = HOST_LIVENESS_INTERVAL_MS,
  maxMisses = HOST_LIVENESS_MAX_MISSES,
  probeTimeoutMs = HOST_LIVENESS_PROBE_TIMEOUT_MS,
  sleepJumpFactor = 3,
  now = () => Date.now(),
  probe = null,
  onHostGone = null,
  autoStart = false
} = {}) {
  const endpoint = parseHostLsEndpoint(lsAddress);
  if (!endpoint) {
    return {
      active: false,
      endpoint: null,
      checkOnce: async () => true,
      start: () => {},
      stop: () => {},
      getState: () => ({ active: false, misses: 0, triggered: false, endpoint: null })
    };
  }
  const safeIntervalMs = Math.max(20, Number(intervalMs) || HOST_LIVENESS_INTERVAL_MS);
  const safeMaxMisses = Math.max(2, Number(maxMisses) || HOST_LIVENESS_MAX_MISSES);
  const probeFn = typeof probe === 'function' ? probe : (ep) => probeTcpEndpointAlive(ep, probeTimeoutMs);

  let timer = null;
  let busy = false;
  let stopped = false;
  let triggered = false;
  let misses = 0;
  let lastCheckAt = Number(now());

  const stop = () => {
    stopped = true;
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  };

  const checkOnce = async () => {
    if (stopped || triggered || busy) return !triggered;
    busy = true;
    try {
      const currentNow = Number(now());
      if (lastCheckAt > 0 && currentNow - lastCheckAt > safeIntervalMs * sleepJumpFactor) {
        misses = 0;
      }
      lastCheckAt = currentNow;
      let alive = false;
      try {
        alive = Boolean(await probeFn(endpoint));
      } catch {
        alive = false;
      }
      if (stopped || triggered) return false;
      if (alive) {
        misses = 0;
        return true;
      }
      misses += 1;
      if (misses >= safeMaxMisses) {
        triggered = true;
        stop();
        try {
          if (typeof onHostGone === 'function') await onHostGone({ endpoint, misses });
        } catch { }
        return false;
      }
      return true;
    } finally {
      busy = false;
    }
  };

  const start = () => {
    if (stopped || triggered || timer) return;
    lastCheckAt = Number(now());
    timer = setInterval(() => {
      void checkOnce();
    }, safeIntervalMs);
    timer.unref?.();
  };

  if (autoStart) start();

  return {
    active: true,
    endpoint,
    checkOnce,
    start,
    stop,
    getState: () => ({ active: !stopped && !triggered, misses, triggered, endpoint })
  };
}

export function writeSidecarLease(extra = {}, stateDirOverride = null, fsOps = null) {
  const mkdirFn = fsOps?.mkdirSync || mkdirSync;
  const writeFn = fsOps?.writeFileSync || writeFileSync;
  const renameFn = fsOps?.renameSync || renameSync;
  const unlinkFn = fsOps?.unlinkSync || unlinkSync;
  let tmpPath = '';
  try {
    const p = resolveSidecarLeasePath(stateDirOverride);
    const dir = dirname(p);
    mkdirFn(dir, { recursive: true });
    tmpPath = join(dir, `${LEASE_FILENAME}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`);
    const payload = JSON.stringify({
      pid: process.pid,
      role: 'sidecar',
      version: PROJECT_VERSION,
      pluginRoot: PLUGIN_ROOT,
      updatedAtMs: Date.now(),
      ...extra
    }, null, 2);
    writeFn(tmpPath, payload, 'utf8');
    renameFn(tmpPath, p);
    return true;
  } catch {
    if (tmpPath) {
      try { unlinkFn(tmpPath); } catch { }
    }
    return false;
  }
}

export function removeOwnSidecarLease(leasePath, { pid = process.pid, instanceId = '' } = {}) {
  try {
    const p = leasePath || resolveSidecarLeasePath();
    if (!existsSync(p)) return false;
    const raw = JSON.parse(readFileSync(p, 'utf8'));
    if (!raw || Number(raw.pid) !== Number(pid)) return false;
    if (instanceId && raw.instanceId && String(raw.instanceId) !== String(instanceId)) {
      return false;
    }
    unlinkSync(p);
    return true;
  } catch {
    return false;
  }
}

export function createSingleFlightReadCache({
  defaultWindowMs = READ_SINGLE_FLIGHT_WINDOW_MS,
  maxEntries = READ_CACHE_DEFAULT_MAX_ENTRIES,
  now = () => Date.now()
} = {}) {
  const parsedMaxEntries = Number(maxEntries);
  const safeMaxEntries = Number.isFinite(parsedMaxEntries)
    ? Math.max(0, Math.floor(parsedMaxEntries))
    : READ_CACHE_DEFAULT_MAX_ENTRIES;
  let overrideNowMs = null;
  const effectiveNow = () => (overrideNowMs !== null ? overrideNowMs : Number(now()));
  const base = createSharedSingleFlightReadCache({
    defaultWindowMs,
    maxEntries: safeMaxEntries,
    now: effectiveNow
  });
  const trackedMeta = new Map();
  let pruneExecAdjust = 0;
  let prunedExpired = 0;
  let wrapperEpoch = 0;

  const recordMeta = (key, entryMeta) => {
    if (safeMaxEntries <= 0) return;
    if (trackedMeta.has(key)) trackedMeta.delete(key);
    trackedMeta.set(key, entryMeta);
    while (trackedMeta.size > safeMaxEntries) {
      const oldestKey = trackedMeta.keys().next().value;
      if (oldestKey === undefined) break;
      trackedMeta.delete(oldestKey);
    }
  };

  const run = async (key, loader, runOpts = {}) => {
    const safeTtlMs = Math.max(0, Number(runOpts?.ttlMs ?? defaultWindowMs) || 0);
    const bypassCache = Boolean(runOpts?.bypassCache);
    const callEpoch = wrapperEpoch;
    if (!bypassCache && safeTtlMs > 0) {
      const existingMeta = trackedMeta.get(key);
      const entryNow = effectiveNow();
      if (existingMeta) {
        if ((entryNow - existingMeta.storedAt) < existingMeta.ttlMs) {
          trackedMeta.delete(key);
          trackedMeta.set(key, existingMeta);
        } else {
          trackedMeta.delete(key);
        }
      }
    }
    const p = base.run(key, loader, runOpts);
    if (!bypassCache && safeTtlMs > 0) {
      p.then((val) => {
        const allowStore = typeof runOpts?.shouldCache === 'function' ? Boolean(runOpts.shouldCache(val)) : true;
        if (callEpoch === wrapperEpoch && allowStore && !trackedMeta.has(key)) {
          recordMeta(key, { storedAt: effectiveNow(), ttlMs: safeTtlMs });
        }
      }, () => {});
    }
    return p;
  };

  const invalidate = () => {
    wrapperEpoch += 1;
    trackedMeta.clear();
    base.invalidate();
  };

  const pruneExpired = (customNowMs) => {
    const hasCustomNow = customNowMs !== undefined && Number.isFinite(Number(customNowMs));
    const prevOverride = overrideNowMs;
    if (hasCustomNow) overrideNowMs = Number(customNowMs);
    try {
      const currentNow = effectiveNow();
      let prunedThisRun = 0;
      for (const [key, meta] of Array.from(trackedMeta.entries())) {
        if (!meta || (currentNow - meta.storedAt) < meta.ttlMs) continue;
        trackedMeta.delete(key);
        const beforeStats = base.getStats();
        void base.run(key, () => null, {
          ttlMs: meta.ttlMs,
          bypassCache: false,
          coalesceInFlight: false,
          shouldCache: () => false
        });
        const afterStats = base.getStats();
        const execDelta = Math.max(0, afterStats.executions - beforeStats.executions);
        pruneExecAdjust += execDelta;
        if (afterStats.cacheSize < beforeStats.cacheSize) {
          prunedThisRun += (beforeStats.cacheSize - afterStats.cacheSize);
        }
      }
      prunedExpired += prunedThisRun;
      return prunedThisRun;
    } finally {
      overrideNowMs = prevOverride;
    }
  };

  return {
    run,
    invalidate,
    pruneExpired,
    getStats: () => {
      const raw = base.getStats();
      return {
        ...raw,
        executions: Math.max(0, raw.executions - pruneExecAdjust),
        prunedExpired
      };
    }
  };
}

export function isParentPipeStdin(stdinStream = process.stdin) {
  if (!stdinStream || stdinStream.isTTY) return false;
  if (stdinStream !== process.stdin) return true;
  try {
    const st = fstatSync(0);
    if (st.isFIFO() || st.isSocket()) return true;
    if (process.platform === 'win32' && !st.isCharacterDevice() && !st.isFile() && !st.isDirectory()) {
      return true;
    }
  } catch { }
  return false;
}

export function bindSidecarLifecycleSignals({
  proc = process,
  stdin = process.stdin,
  watchStdin = null,
  onSignalExit = null,
  onParentStdinClosed = null
} = {}) {
  let triggered = false;
  let disposed = false;
  const fire = (kind, reason) => {
    if (triggered || disposed) return;
    triggered = true;
    dispose();
    if (kind === 'signal') {
      if (typeof onSignalExit === 'function') onSignalExit(reason);
    } else if (typeof onParentStdinClosed === 'function') {
      onParentStdinClosed(reason);
    }
  };

  const onSigTerm = () => fire('signal', 'SIGTERM');
  const onSigInt = () => fire('signal', 'SIGINT');
  const onSigHup = () => fire('signal', 'SIGHUP');
  const onDisconnect = () => fire('parent', 'ipc_disconnect');
  const onStdinEnd = () => fire('parent', 'stdin_end');
  const onStdinClose = () => fire('parent', 'stdin_close');
  const onStdinError = () => fire('parent', 'stdin_error');

  proc?.once?.('SIGTERM', onSigTerm);
  proc?.once?.('SIGINT', onSigInt);
  if (process.platform !== 'win32') {
    proc?.once?.('SIGHUP', onSigHup);
  }
  proc?.once?.('disconnect', onDisconnect);

  const shouldWatchStdin = watchStdin === true || (watchStdin === null && isParentPipeStdin(stdin));
  if (shouldWatchStdin && stdin) {
    stdin.once?.('end', onStdinEnd);
    stdin.once?.('close', onStdinClose);
    stdin.once?.('error', onStdinError);
    try { stdin.resume?.(); } catch { }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    try { proc?.off?.('SIGTERM', onSigTerm); } catch { }
    try { proc?.off?.('SIGINT', onSigInt); } catch { }
    try { proc?.off?.('SIGHUP', onSigHup); } catch { }
    try { proc?.off?.('disconnect', onDisconnect); } catch { }
    if (shouldWatchStdin && stdin) {
      try { stdin.off?.('end', onStdinEnd); } catch { }
      try { stdin.off?.('close', onStdinClose); } catch { }
      try { stdin.off?.('error', onStdinError); } catch { }
    }
  }

  return {
    watchingStdin: Boolean(shouldWatchStdin && stdin),
    dispose
  };
}

export function createGracefulExitController({
  forceExitMs = 2500,
  exit = (code) => process.exit(code),
  onShutdown = null
} = {}) {
  let exitPromise = null;
  let shutdownStarted = false;
  let lastDisposeWindows = null;
  const triggerExit = (disposeWindows = true) => {
    if (exitPromise) return exitPromise;
    lastDisposeWindows = Boolean(disposeWindows);
    exitPromise = (async () => {
      const timeoutMs = Math.max(20, Number(forceExitMs) || 2500);
      let exited = false;
      const safeExit = (code = 0) => {
        if (exited) return;
        exited = true;
        exit(code);
      };
      const forceTimer = setTimeout(() => safeExit(0), timeoutMs);
      forceTimer.unref?.();
      try {
        if (!shutdownStarted) {
          shutdownStarted = true;
          if (typeof onShutdown === 'function') {
            await onShutdown({ disposeWindows: lastDisposeWindows });
          }
        }
      } catch {
      } finally {
        clearTimeout(forceTimer);
        safeExit(0);
      }
    })();
    return exitPromise;
  };
  return {
    triggerExit,
    isExiting: () => Boolean(exitPromise),
    getState: () => ({ exiting: Boolean(exitPromise), shutdownStarted, lastDisposeWindows })
  };
}

export async function reconcileConflictingExternalHostGuard(options = {}) {
  const isTestMode = Boolean(
    options.testMode === true ||
    process.env.AG_METER_TEST_MODE === '1' ||
    process.env.NODE_ENV === 'test' ||
    Boolean(process.env.NODE_TEST_CONTEXT)
  );
  const stateDir = options.stateDir ? resolve(String(options.stateDir)) : getStateDir();
  if (isTestMode && (options.reconcileHostGuardInTest !== true || !isIsolatedTestPath(stateDir))) {
    return { ok: true, healed: false, skipped: true, reason: 'skipped_in_test_mode' };
  }

  const platform = options.platform || process.platform;
  const activeAsar = readActiveDesktopAsarInstallation(stateDir, platform);
  const cfg = loadModulesConfig({ stateDir, platform });
  const guardCfg = cfg?.modules?.hostGuard || null;
  const readLiveSessionConflict = () => {
    const liveSessionFile = join(stateDir, '.live-session.json');
    if (!existsSync(liveSessionFile)) return null;
    let parsed = null;
    try {
      parsed = JSON.parse(readFileSync(liveSessionFile, 'utf8'));
    } catch {
      parsed = null;
    }
    const pid = Number(parsed?.pid || 0);
    if (pid && pid === process.pid) return null;
    let alive = false;
    if (Number.isInteger(pid) && pid > 0) {
      try {
        process.kill(pid, 0);
        alive = true;
      } catch (e) {
        alive = e?.code === 'EPERM';
      }
    }
    return { liveSessionFile, parsed, pid, alive };
  };

  const requestExternalLiveHostShutdown = (sessionInfo) => new Promise((resolveDone) => {
    const token = typeof sessionInfo?.token === 'string' ? sessionInfo.token.trim() : '';
    const loopbackIpv4Re = /^127(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
    const isAllowedLoopbackHost = (rawHost) => {
      const host = String(rawHost || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
      return host === '127.0.0.1' || host === '::1' || host === 'localhost' || loopbackIpv4Re.test(host);
    };
    const parseLoopbackUrl = (raw) => {
      if (typeof raw !== 'string' || !raw.trim()) return null;
      try {
        const parsed = new URL(raw.trim());
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
        const hostname = String(parsed.hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
        if (!isAllowedLoopbackHost(hostname)) return null;
        return { parsed, hostname };
      } catch {
        return null;
      }
    };
    const explicitPort = sessionInfo?.port !== undefined && sessionInfo?.port !== null && sessionInfo?.port !== ''
      ? Number(sessionInfo.port)
      : null;
    const rawOriginCandidate = Array.isArray(sessionInfo?.origins) && sessionInfo.origins[0]
      ? String(sessionInfo.origins[0]).trim()
      : (typeof sessionInfo?.origin === 'string' && sessionInfo.origin.trim()
        ? sessionInfo.origin.trim()
        : (typeof sessionInfo?.url === 'string' && sessionInfo.url.trim()
          ? sessionInfo.url.trim()
          : (explicitPort && explicitPort > 0 ? `http://127.0.0.1:${explicitPort}` : '')));
    const rawHostCandidate = typeof sessionInfo?.url === 'string' && sessionInfo.url.trim()
      ? sessionInfo.url.trim()
      : rawOriginCandidate;
    if (!token || !rawOriginCandidate || !rawHostCandidate) {
      resolveDone(false);
      return;
    }
    const parsedHost = parseLoopbackUrl(rawHostCandidate);
    const parsedOrigin = parseLoopbackUrl(rawOriginCandidate);
    if (!parsedHost || !parsedOrigin) {
      resolveDone(false);
      return;
    }
    const targetHostname = parsedHost.hostname;
    const port = explicitPort !== null ? explicitPort : Number(parsedHost.parsed.port || parsedOrigin.parsed.port || 0);
    if (!Number.isInteger(port) || port <= 0 || port > 65535) {
      resolveDone(false);
      return;
    }
    const formattedOriginHost = parsedOrigin.hostname === '::1' ? '[::1]' : parsedOrigin.hostname;
    const originHeader = parsedOrigin.parsed.port
      ? parsedOrigin.parsed.origin
      : `${parsedOrigin.parsed.protocol}//${formattedOriginHost}:${port}`;
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      resolveDone(ok);
    };
    try {
      const payload = JSON.stringify({ reason: 'native_sidecar_takeover' });
      const requestFn = typeof options._httpRequest === 'function' ? options._httpRequest : httpRequest;
      const req = requestFn({
        hostname: targetHostname,
        port,
        path: '/shutdown',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
          'Origin': originHeader,
          'X-AG-Context-Token': token
        }
      }, (res) => {
        res.resume();
        finish(res.statusCode === 200);
      });
      req.setTimeout(1200, () => {
        try { req.destroy(); } catch { }
        finish(false);
      });
      req.on('error', () => finish(false));
      req.end(payload);
    } catch {
      finish(false);
    }
  });

  const cleanupExternalLiveSession = async (stoppedSet) => {
    let liveSessionCleaned = false;
    let externalLiveHostStopped = false;
    try {
      const latestLiveSession = readLiveSessionConflict();
      if (latestLiveSession) {
        let stoppedByShutdown = false;
        if (latestLiveSession.alive && !stoppedSet.has(latestLiveSession.pid) && latestLiveSession.parsed) {
          stoppedByShutdown = await requestExternalLiveHostShutdown(latestLiveSession.parsed);
          if (stoppedByShutdown) {
            externalLiveHostStopped = true;
            stoppedSet.add(latestLiveSession.pid);
          }
        }
        if (!latestLiveSession.alive || stoppedSet.has(latestLiveSession.pid) || stoppedByShutdown) {
          try {
            unlinkSync(latestLiveSession.liveSessionFile);
            liveSessionCleaned = true;
          } catch { }
        }
      }
    } catch { }
    return { liveSessionCleaned, externalLiveHostStopped };
  };

  if (activeAsar.active === true) {
    const liveCleanup = await cleanupExternalLiveSession(new Set());
    const asarOverview = getHostGuardOverview({
      stateDir,
      platform,
      asarPath: activeAsar.asarPath,
      isNativePlugin: false,
      ...(options.homeDir ? { homeDir: options.homeDir } : {}),
      ...(typeof options.autostartExec === 'function' ? { exec: options.autostartExec } : {}),
      ...(typeof options._execFileSync === 'function' ? { _execFileSync: options._execFileSync } : {})
    });
    const shouldAutoArm = (!isTestMode || options.autoArmAsarHostGuardInTest === true)
      && guardCfg?.disabledBy !== 'user';
    const needsArm = Boolean(
      !asarOverview?.daemonRunning
      || !asarOverview?.autostartRegistered
      || (platform === 'win32' && !asarOverview?.silentLauncherExists)
      || guardCfg?.enabled !== true
    );
    let enableResult = null;
    let armedHostGuard = false;
    if (shouldAutoArm && needsArm) {
      enableResult = await enableHostGuard({
        stateDir,
        platform,
        asarPath: activeAsar.asarPath,
        isNativePlugin: false,
        reason: 'native_sidecar_coexist_asar_guard',
        ...(options.homeDir ? { homeDir: options.homeDir } : {}),
        ...(typeof options.autostartExec === 'function' ? { exec: options.autostartExec } : {}),
        ...(typeof options._execFileSync === 'function' ? { _execFileSync: options._execFileSync } : {}),
        ...(typeof options._spawnDaemon === 'function' ? { _spawnDaemon: options._spawnDaemon } : {}),
        ...(options.nodePath ? { nodePath: options.nodePath } : {}),
        ...(options.sourceDir ? { sourceDir: options.sourceDir } : {})
      });
      armedHostGuard = Boolean(enableResult?.ok);
    }
    return {
      ok: Boolean(!enableResult || enableResult.ok !== false),
      healed: Boolean(armedHostGuard || liveCleanup.liveSessionCleaned || liveCleanup.externalLiveHostStopped),
      reason: 'native_sidecar_coexist_asar_guard',
      activeAsar,
      armedHostGuard,
      enableResult,
      liveSessionCleaned: liveCleanup.liveSessionCleaned,
      externalLiveHostStopped: liveCleanup.externalLiveHostStopped,
      overview: enableResult?.overview || asarOverview
    };
  }

  const overview = getHostGuardOverview({
    stateDir,
    platform,
    isNativePlugin: true,
    ...(options.homeDir ? { homeDir: options.homeDir } : {}),
    ...(typeof options.autostartExec === 'function' ? { exec: options.autostartExec } : {}),
    ...(typeof options._execFileSync === 'function' ? { _execFileSync: options._execFileSync } : {})
  });
  const liveSessionInfo = readLiveSessionConflict();
  const hasConflict = Boolean(
    overview?.daemonRunning ||
    overview?.autostartRegistered ||
    overview?.silentLauncherExists ||
    guardCfg?.enabled === true ||
    guardCfg?.preference === 'enabled' ||
    Boolean(liveSessionInfo)
  );
  if (!hasConflict) {
    return { ok: true, healed: false, reason: 'clean', overview };
  }

  const hasHostGuardConflict = Boolean(
    overview?.daemonRunning ||
    overview?.autostartRegistered ||
    overview?.silentLauncherExists ||
    guardCfg?.enabled === true ||
    guardCfg?.preference === 'enabled'
  );
  const disableRes = hasHostGuardConflict
    ? await disableHostGuard({
      stateDir,
      platform,
      isNativePlugin: true,
      resetToPluginDefault: true,
      reason: 'native_sidecar_takeover',
      ...(options.homeDir ? { homeDir: options.homeDir } : {}),
      ...(typeof options.autostartExec === 'function' ? { exec: options.autostartExec } : {}),
      ...(typeof options._execFileSync === 'function' ? { _execFileSync: options._execFileSync } : {})
    })
    : { ok: true, stoppedPids: [], watchStop: null, overview };

  const stoppedSet = new Set(Array.isArray(disableRes?.stoppedPids) ? disableRes.stoppedPids.map(Number) : []);
  if (disableRes?.watchStop?.pid) stoppedSet.add(Number(disableRes.watchStop.pid));

  const liveCleanup = await cleanupExternalLiveSession(stoppedSet);

  return {
    ok: Boolean(disableRes?.ok !== false),
    healed: Boolean(hasHostGuardConflict || liveCleanup.liveSessionCleaned || liveCleanup.externalLiveHostStopped),
    reason: 'native_sidecar_takeover',
    disableResult: disableRes,
    liveSessionCleaned: liveCleanup.liveSessionCleaned,
    externalLiveHostStopped: liveCleanup.externalLiveHostStopped,
    overview: disableRes?.overview || getHostGuardOverview({
      stateDir,
      platform,
      isNativePlugin: true,
      ...(options.homeDir ? { homeDir: options.homeDir } : {}),
      ...(typeof options.autostartExec === 'function' ? { exec: options.autostartExec } : {})
    })
  };
}

export async function bootNativeSidecarRuntime(options = {}) {
  const isTestMode = Boolean(
    options.testMode === true ||
    process.env.AG_METER_TEST_MODE === '1' ||
    process.env.NODE_ENV === 'test'
  );
  const effectiveStateDir = options.stateDir ? resolve(String(options.stateDir)) : getStateDir();
  const readScopedPluginSettings = (reqOpts) => {
    if (typeof reqOpts === 'string' && reqOpts.trim()) {
      return getPluginSettings(reqOpts);
    }
    if (reqOpts && typeof reqOpts === 'object') {
      return getPluginSettings({ stateDir: effectiveStateDir, ...reqOpts });
    }
    return getPluginSettings({ stateDir: effectiveStateDir });
  };
  const saveScopedPluginSettings = (payload, reqOpts) => savePluginSettings(
    payload,
    reqOpts && typeof reqOpts === 'object' ? { stateDir: effectiveStateDir, ...reqOpts } : { stateDir: effectiveStateDir }
  );
  const savedSettings = (() => {
    try {
      return readScopedPluginSettings() || {};
    } catch {
      return {};
    }
  })();

  const runtimeState = {
    mountMode: savedSettings?.nativeMountMode === 'sidecar-only' ? 'sidecar-only' : 'dual',
    cdpConnected: false,
    cdpPort: null,
    injectedWindowCount: 0,
    totalWindowCount: 0,
    launcherConfigured: false,
    lastLauncherSync: null,
    lastInjectError: null,
    lastPollAt: null,
    healedExternalHostGuard: false,
    startedAt: Date.now()
  };

  const verifiedPageMap = new Map();
  const panelFallbackState = { firstMissingPanelAt: null };
  const inspectLiveCdpStateFn = typeof options._inspectLiveCdpState === 'function'
    ? options._inspectLiveCdpState
    : inspectLiveCdpState;
  const reinjectMissingCdpPagesFn = typeof options._reinjectMissingCdpPages === 'function'
    ? options._reinjectMissingCdpPages
    : reinjectMissingCdpPagesIfNeeded;
  const injectRuntimeI18nFn = typeof options._injectRuntimeI18n === 'function'
    ? options._injectRuntimeI18n
    : injectRuntimeI18nIntoTargets;
  const probeRuntimeI18nFn = typeof options._probeRuntimeI18n === 'function'
    ? options._probeRuntimeI18n
    : probeRuntimeI18nTargets;
  const tryHotDisposeFn = typeof options._tryHotDispose === 'function'
    ? options._tryHotDispose
    : tryHotDispose;
  const startEmbeddedLiveHostFn = typeof options._startEmbeddedLiveHost === 'function'
    ? options._startEmbeddedLiveHost
    : startEmbeddedLiveHost;
  const inspectLauncherFn = typeof options.inspectLauncherStatusFn === 'function'
    ? options.inspectLauncherStatusFn
    : inspectLauncherStatus;
  const configureDesktopLaunchEntriesFn = typeof options._configureDesktopLaunchEntries === 'function'
    ? options._configureDesktopLaunchEntries
    : configureDesktopLaunchEntries;
  const relaunchDesktopHostFn = typeof options._relaunchDesktopHost === 'function'
    ? options._relaunchDesktopHost
    : relaunchDesktopHost;
  const resolveEffectiveProxyLaunchSpecFn = typeof options._resolveEffectiveProxyLaunchSpec === 'function'
    ? options._resolveEffectiveProxyLaunchSpec
    : resolveEffectiveProxyLaunchSpec;
  const i18nReverifyIntervalMs = Number.isFinite(Number(options.i18nReverifyIntervalMs))
    ? Math.max(0, Number(options.i18nReverifyIntervalMs))
    : POLL_IDLE_INTERVAL_MS;
  const i18nRetryBaseMs = Number.isFinite(Number(options.i18nRetryBaseMs))
    ? Math.max(0, Number(options.i18nRetryBaseMs))
    : 2000;
  const instanceId = crypto.randomBytes(8).toString('hex');
  const ownedLsAddress = options.lsAddress !== undefined ? options.lsAddress : process.env.ANTIGRAVITY_LS_ADDRESS;
  const models = require(resolvePluginModule('custom-models.js'));
  let customModels = {};
  let modelsEnabled = false;
  if (!isTestMode && !options.cloudCodeProxy) {
    try {
      customModels = models.readConfig();
      modelsEnabled = models.createModels(customModels).enabled;
    } catch {
      customModels = {};
      console.warn('Invalid Context Viewer model settings. Check JSON and file permissions.');
    }
  }
  const cloudCodeProxy = options.cloudCodeProxy || getSharedCloudCodeProxy({ customModels });
  const readSingleFlightWindowMs = Math.max(
    0,
    options.readSingleFlightWindowMs !== undefined
      ? Number(options.readSingleFlightWindowMs)
      : READ_SINGLE_FLIGHT_WINDOW_MS
  );
  const readCache = createSingleFlightReadCache({
    defaultWindowMs: readSingleFlightWindowMs,
    ...(options.readCacheMaxEntries !== undefined ? { maxEntries: options.readCacheMaxEntries } : {})
  });
  const clearSnapshotSubCache = () => { readCache.invalidate(); };
  const getCachedSnapshotPart = (key, ttlMs, force, loader) => readCache.run(
    `part:${key}`,
    loader,
    {
      ttlMs,
      bypassCache: force,
      coalesceInFlight: !force
    }
  );
  const runReadOnlyRouteWithCache = async (route, payload) => {
    const body = payload && typeof payload === 'object' ? payload : {};
    const isForceRead = Boolean(body.force === true || body.manual === true || body.fullReload === true);
    if (isForceRead) {
      return await embeddedHost.invokeLocal(route, body);
    }
    const cacheKey = `read:${route}:${stableSerializeKey(body)}`;
    return await readCache.run(
      cacheKey,
      () => embeddedHost.invokeLocal(route, body),
      {
        ttlMs: readSingleFlightWindowMs,
        bypassCache: false,
        coalesceInFlight: true,
        shouldCache: (val) => Boolean(val && val.ok !== false)
      }
    );
  };

  let embeddedHost = null;
  let webServer = null;
  let sidecarApp = null;
  let boundWebPort = null;
  const standaloneToken = String(options.standaloneToken || process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN || crypto.randomBytes(24).toString('hex'));
  let pollTimer = null;
  let leaseTimer = null;
  let idleMaintenanceTimer = null;
  let hostLivenessWatcher = null;
  let bootRestoreTask = null;
  let pollBusy = false;
  let rescheduleDualPollAfterBusy = false;
  let mountModeEpoch = 0;
  let lastResolvedConvProbeAt = 0;
  let lastPanelApiActivityAt = Date.now();
  let lastIdleMemoryMaintenanceAt = 0;
  const idleMaintenanceIntervalMs = Number.isFinite(Number(options.idleMemoryMaintenanceIntervalMs))
    ? Math.max(20, Number(options.idleMemoryMaintenanceIntervalMs))
    : IDLE_MEMORY_MAINTENANCE_INTERVAL_MS;
  const idleClientQuietMs = Number.isFinite(Number(options.idleClientQuietMs))
    ? Math.max(0, Number(options.idleClientQuietMs))
    : IDLE_CLIENT_QUIET_MS;
  let shuttingDown = false;
  let shutdownPromise = null;
  let lastChineseSig = '';
  let lastChineseBuildHash = '';
  let reloadRequiredChineseSig = '';
  let lastChineseProbeAt = 0;
  let i18nFailureCount = 0;
  let i18nNextRetryAt = 0;
  let lastFailedChineseSig = '';

  const isBootCancelled = () => Boolean(
    shuttingDown ||
    options.abortSignal?.aborted === true ||
    (typeof options.isBootCancelled === 'function' && options.isBootCancelled())
  );

  const resetChineseSyncState = () => {
    lastChineseSig = '';
    lastChineseBuildHash = '';
    reloadRequiredChineseSig = '';
    lastChineseProbeAt = 0;
    i18nFailureCount = 0;
    i18nNextRetryAt = 0;
    lastFailedChineseSig = '';
  };

  const getNativeBridgeState = () => ({
    ...runtimeState,
    mountModeEpoch,
    version: PROJECT_VERSION,
    pluginRoot: PLUGIN_ROOT,
    embeddedPort: embeddedHost?.port || null,
    cloudCodeProxy: cloudCodeProxy.getStatus()
  });

  const buildScopedRuntimeDirOptions = () => ({
    stateDir: effectiveStateDir,
    ...(options.homeDir ? { homeDir: options.homeDir } : {})
  });

  const resolveLoadedMeterMainTrimFn = () => {
    try {
      const meterMainPath = resolvePluginModule('meter-main.js');
      const cachedMod = require.cache?.[meterMainPath];
      const fn = cachedMod?.exports?.trimMeterSourceCache;
      return typeof fn === 'function' ? fn : null;
    } catch {
      return null;
    }
  };

  const runIdleMemoryMaintenance = (maintOpts = {}) => {
    if (shuttingDown) {
      return { ok: false, skipped: true, reason: 'shutting_down' };
    }
    const mOpts = (maintOpts && typeof maintOpts === 'object') ? maintOpts : {};
    const nowMs = Number.isFinite(Number(mOpts.nowMs)) ? Number(mOpts.nowMs) : Date.now();
    const force = mOpts.force === true;
    if (!force && lastIdleMemoryMaintenanceAt > 0 && (nowMs - lastIdleMemoryMaintenanceAt) < idleMaintenanceIntervalMs) {
      return { ok: true, skipped: true, reason: 'throttled' };
    }
    const prunedReadCacheEntries = typeof readCache.pruneExpired === 'function'
      ? readCache.pruneExpired(nowMs)
      : 0;
    if (geminiResetFallbackCache.value && nowMs >= geminiResetFallbackCache.expiresAtMs && !geminiResetFallbackInFlight) {
      geminiResetFallbackCache = { value: null, expiresAtMs: 0, negative: false };
    }
    const clientQuietElapsed = Math.max(0, nowMs - lastPanelApiActivityAt);
    if (!force && (pollBusy || readCache.getStats().inFlightSize > 0 || clientQuietElapsed < idleClientQuietMs)) {
      return {
        ok: true,
        skipped: false,
        prunedOnly: true,
        prunedReadCacheEntries
      };
    }
    lastIdleMemoryMaintenanceAt = nowMs;
    const liteMode = typeof mOpts.liteMode === 'boolean'
      ? mOpts.liteMode
      : (typeof isCollectorLiteModeActive === 'function' ? Boolean(isCollectorLiteModeActive()) : false);
    const activeCascadeId = typeof mOpts.activeCascadeId === 'string'
      ? mOpts.activeCascadeId
      : String(runtimeState.lastConversationId || '');
    let collectorTrim = null;
    if (typeof trimCollectorIdleMemory === 'function') {
      try {
        collectorTrim = trimCollectorIdleMemory({
          activeCascadeId,
          liteMode,
          aggressive: mOpts.aggressive === true,
          ...(mOpts.maxIdleMs !== undefined ? { maxIdleMs: mOpts.maxIdleMs } : {}),
          nowMs
        });
      } catch { }
    }
    let runtimeI18nTrimmed = 0;
    if (typeof trimRuntimeI18nCaches === 'function') {
      try {
        runtimeI18nTrimmed = trimRuntimeI18nCaches();
      } catch { }
    }
    let meterSourceTrimmed = null;
    const trimMeterSourceFn = resolveLoadedMeterMainTrimFn();
    if (trimMeterSourceFn) {
      try {
        meterSourceTrimmed = trimMeterSourceFn();
      } catch { }
    }
    return {
      ok: true,
      skipped: false,
      prunedOnly: false,
      liteMode,
      activeCascadeId,
      prunedReadCacheEntries,
      collectorTrim,
      runtimeI18nTrimmed,
      meterSourceTrimmed
    };
  };

  const syncLauncherConfig = async ({ cdpEnabled, cdpMode, proxySpec } = {}) => {
    const resolvedCdpMode = (cdpMode === 'preserve' || cdpMode === 'enable' || cdpMode === 'disable')
      ? cdpMode
      : (cdpEnabled !== undefined ? (cdpEnabled ? 'enable' : 'disable') : (runtimeState.mountMode !== 'sidecar-only' ? 'enable' : 'disable'));
    const useCdp = resolvedCdpMode === 'enable' || (resolvedCdpMode === 'preserve' && runtimeState.mountMode !== 'sidecar-only');
    const scopedDirOpts = buildScopedRuntimeDirOptions();
    const effProxy = proxySpec || resolveEffectiveProxyLaunchSpecFn({
      ...scopedDirOpts,
      ...(options.launcherOptions || {})
    });
    const res = configureDesktopLaunchEntriesFn({
      ...scopedDirOpts,
      cdpMode: resolvedCdpMode,
      ...(resolvedCdpMode === 'preserve' ? {} : { cdpEnabled: resolvedCdpMode === 'enable' }),
      proxySpec: effProxy,
      probeScriptPath: resolvePluginModule('launch-proxy-probe.js'),
      ...(options.launcherOptions || {})
    });
    runtimeState.launcherConfigured = Boolean(res?.ok && (useCdp ? (res.configured?.length > 0 || res.skipped) : true));
    runtimeState.lastLauncherSync = {
      at: Date.now(),
      ok: Boolean(res?.ok),
      cdpMode: resolvedCdpMode,
      cdpEnabled: resolvedCdpMode === 'preserve' ? Boolean(res?.cdpEnabled) : useCdp,
      proxyEnabled: Boolean(effProxy?.enabled),
      updatedCount: Array.isArray(res?.updated) ? res.updated.length : 0,
      readOnlyCount: Array.isArray(res?.readOnly) ? res.readOnly.length : 0,
      error: res?.error || null
    };
    return res;
  };

  const disposeInjectedMainWindows = async () => {
    verifiedPageMap.clear();
    resetChineseSyncState();
    runtimeState.cdpConnected = false;
    runtimeState.injectedWindowCount = 0;
    runtimeState.totalWindowCount = 0;
    try { embeddedHost?.cdpBridgeMgr?.closeAll?.(); } catch { }
    if (!isTestMode || typeof options._tryHotDispose === 'function') {
      try {
        await tryHotDisposeFn({
          ...buildScopedRuntimeDirOptions(),
          ...(options.appDataDir !== undefined ? { appDataDir: options.appDataDir } : {})
        });
      } catch { }
    }
  };

  const isDualCycleStale = (cycleEpoch) => (
    shuttingDown ||
    mountModeEpoch !== cycleEpoch ||
    runtimeState.mountMode !== 'dual'
  );

  const cleanupStaleDualCycle = () => {
    if (runtimeState.mountMode !== 'dual' || shuttingDown) {
      verifiedPageMap.clear();
      resetChineseSyncState();
      runtimeState.cdpConnected = false;
      runtimeState.injectedWindowCount = 0;
      runtimeState.totalWindowCount = 0;
      try { embeddedHost?.cdpBridgeMgr?.closeAll?.(); } catch { }
    }
  };

  const setNativeMountMode = async (nextMode) => {
    const prevMode = runtimeState.mountMode;
    const norm = String(nextMode || '').trim().toLowerCase() === 'sidecar-only' ? 'sidecar-only' : 'dual';
    if (norm === 'sidecar-only' || norm !== prevMode) {
      mountModeEpoch += 1;
    }
    const targetEpoch = mountModeEpoch;
    runtimeState.mountMode = norm;
    if (norm === 'sidecar-only') {
      verifiedPageMap.clear();
      resetChineseSyncState();
      runtimeState.cdpConnected = false;
      runtimeState.injectedWindowCount = 0;
      runtimeState.totalWindowCount = 0;
      runtimeState.lastInjectError = null;
      try { embeddedHost?.cdpBridgeMgr?.closeAll?.(); } catch { }
    }
    try {
      savePluginSettings({ nativeMountMode: norm }, options.stateDir ? { stateDir: effectiveStateDir } : undefined);
    } catch { }
    const launcherRes = await syncLauncherConfig({ cdpEnabled: norm === 'dual' });
    if (norm === 'sidecar-only') {
      if (mountModeEpoch === targetEpoch && runtimeState.mountMode === 'sidecar-only') {
        await disposeInjectedMainWindows();
      }
    } else if (!isTestMode && mountModeEpoch === targetEpoch && runtimeState.mountMode === 'dual') {
      if (pollBusy) {
        rescheduleDualPollAfterBusy = true;
      } else {
        void runDualModePollCycle();
      }
    }
    return {
      ok: true,
      mode: norm,
      mountMode: norm,
      mountModeEpoch,
      launcher: launcherRes,
      nativeBridgeState: getNativeBridgeState()
    };
  };

  const triggerRelaunchHost = async (opts = {}) => {
    const useCdp = opts.cdpEnabled !== undefined ? Boolean(opts.cdpEnabled) : runtimeState.mountMode !== 'sidecar-only';
    const scopedDirOpts = buildScopedRuntimeDirOptions();
    const proxySpec = resolveEffectiveProxyLaunchSpecFn({
      ...scopedDirOpts,
      ...(options.launcherOptions || {})
    });
    await syncLauncherConfig({ cdpEnabled: useCdp, proxySpec });
    return relaunchDesktopHostFn({
      ...scopedDirOpts,
      ...(options.appDataDir !== undefined ? { appDataDir: options.appDataDir } : {}),
      cdpEnabled: useCdp,
      proxySpec,
      probeScriptPath: resolvePluginModule('launch-proxy-probe.js'),
      ...(options.launcherOptions || {})
    });
  };

  async function shutdown({ disposeWindows = true } = {}) {
    if (shutdownPromise) return shutdownPromise;
    shuttingDown = true;
    mountModeEpoch += 1;
    shutdownPromise = (async () => {
      if (hostLivenessWatcher) {
        try { hostLivenessWatcher.stop(); } catch { }
        hostLivenessWatcher = null;
      }
      if (bootRestoreTask) {
        try { bootRestoreTask.cancel(); } catch { }
        bootRestoreTask = null;
      }
      try { cloudCodeProxy.cancelBootRestore?.(); } catch { }
      if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
      if (leaseTimer) { clearInterval(leaseTimer); leaseTimer = null; }
      if (idleMaintenanceTimer) { clearInterval(idleMaintenanceTimer); idleMaintenanceTimer = null; }
      clearSnapshotSubCache();
      verifiedPageMap.clear();
      resetChineseSyncState();
      try { embeddedHost?.cdpBridgeMgr?.closeAll?.(); } catch { }
      removeOwnSidecarLease(resolveSidecarLeasePath(effectiveStateDir), { pid: process.pid, instanceId });
      try { await cloudCodeProxy.stop({ restoreUpstream: true, rpcOptions: { connectOptions: { useSidecarEnv: true } } }); } catch { }
      if (disposeWindows && (!isTestMode || typeof options._tryHotDispose === 'function')) {
        await disposeInjectedMainWindows();
      }
      try { await embeddedHost?.stop?.(); } catch { }
      if (sidecarApp) {
        try { await sidecarApp.close(); } catch { }
      }
      if (webServer) {
        await new Promise((resolveClose) => {
          try {
            webServer.close(() => resolveClose());
            if (typeof webServer.closeAllConnections === 'function') webServer.closeAllConnections();
          } catch {
            resolveClose();
          }
        });
      }
    })();
    return shutdownPromise;
  }

  const abortBootAndCleanup = async () => {
    const disposeOnCancel = typeof options.getDisposeWindowsOnCancel === 'function'
      ? Boolean(options.getDisposeWindowsOnCancel())
      : false;
    await shutdown({ disposeWindows: disposeOnCancel });
    return {
      aborted: true,
      webPort: boundWebPort,
      embeddedPort: embeddedHost?.port || null,
      standaloneToken,
      bootRestorePromise: Promise.resolve(null),
      getNativeBridgeState,
      getReadCacheStats: () => readCache.getStats(),
      invalidateReadCache: clearSnapshotSubCache,
      pruneExpiredReadCache: (nowMs) => readCache.pruneExpired(nowMs),
      runIdleMemoryMaintenance,
      setNativeMountMode,
      dispatchPanelApi,
      runDualModePollCycle,
      shutdown
    };
  };

  if (typeof options.onShutdownReady === 'function') {
    options.onShutdownReady(shutdown);
  }

  const readLiveCustomModelsEnabled = () => {
    if (options.modelSettingsFile || (!isTestMode && !options.cloudCodeProxy)) {
      try {
        const latestCfg = models.readConfig(options.modelSettingsFile);
        const liveEnabled = Boolean(models.createModels(latestCfg).enabled);
        modelsEnabled = liveEnabled;
        return liveEnabled;
      } catch { }
    }
    try {
      const status = cloudCodeProxy.getStatus?.();
      if (status && typeof status.customModelsEnabled === 'boolean') {
        modelsEnabled = status.customModelsEnabled;
        return status.customModelsEnabled;
      }
    } catch { }
    return false;
  };

  try {
    if (isBootCancelled()) return await abortBootAndCleanup();

    try {
      const healRes = await reconcileConflictingExternalHostGuard({
        testMode: isTestMode,
        reconcileHostGuardInTest: options.reconcileHostGuardInTest === true,
        autoArmAsarHostGuardInTest: options.autoArmAsarHostGuardInTest === true,
        ...(options.stateDir ? { stateDir: options.stateDir } : {}),
        ...(options.platform ? { platform: options.platform } : {}),
        ...(options.homeDir ? { homeDir: options.homeDir } : {}),
        ...(options.nodePath ? { nodePath: options.nodePath } : {}),
        ...(options.sourceDir ? { sourceDir: options.sourceDir } : {}),
        ...(typeof options.autostartExec === 'function' ? { autostartExec: options.autostartExec } : {}),
        ...(typeof options._execFileSync === 'function' ? { _execFileSync: options._execFileSync } : {}),
        ...(typeof options._spawnDaemon === 'function' ? { _spawnDaemon: options._spawnDaemon } : {})
      });
      if (healRes && healRes.healed) {
        runtimeState.healedExternalHostGuard = true;
      }
    } catch { }

    if (isBootCancelled()) return await abortBootAndCleanup();

    embeddedHost = options.embeddedHost || await startEmbeddedLiveHostFn({
      cdpPort: options.cdpPort || null,
      getNativeBridgeState,
      onSetNativeMountMode: setNativeMountMode,
      onConfigureLauncher: syncLauncherConfig,
      onRelaunchHost: triggerRelaunchHost,
      ...(typeof options.autostartExec === 'function' ? { _hostGuardExec: options.autostartExec } : {}),
      ...(typeof options._spawnExternal === 'function' ? { _spawnExternal: options._spawnExternal } : {}),
      ...(options.stateDir ? { _configSyncStateDir: effectiveStateDir, _getPluginSettings: readScopedPluginSettings, _savePluginSettings: saveScopedPluginSettings } : {}),
      ...(typeof options._configSyncTransport === 'function' ? { _configSyncTransport: options._configSyncTransport } : {}),
      cloudCodeProxy
    });

    if (isBootCancelled()) return await abortBootAndCleanup();

    if ((!isTestMode || options.enableBootRestoreForTest === true) && (modelsEnabled || savedSettings?.cloudCodeContextProxyEnabled === true)) {
      if (typeof cloudCodeProxy.startBootRestore === 'function') {
        const savedOverrides = savedSettings.cloudCodeContextOverrides;
        const hasSavedOverrides = savedOverrides && typeof savedOverrides === 'object' && !Array.isArray(savedOverrides) && Object.keys(savedOverrides).length > 0;
        bootRestoreTask = cloudCodeProxy.startBootRestore({
          overrides: !savedSettings?.cloudCodeContextProxyEnabled ? {} : hasSavedOverrides ? savedOverrides : { '*': DEFAULT_CONTEXT_OVERRIDE_SPEC },
          autoRebind: savedSettings?.cloudCodeContextAutoRebind === true,
          syncLs: true,
          rpcOptions: { connectOptions: { useSidecarEnv: true }, yieldToHostFixedProxy: true },
          ...(Array.isArray(options.cloudCodeBootRetryDelaysMs) ? { retryDelaysMs: options.cloudCodeBootRetryDelaysMs } : {}),
          isCancelled: () => {
            if (isBootCancelled()) return true;
            try {
              const latest = getPluginSettings(options.stateDir ? { stateDir: effectiveStateDir } : undefined);
              return !readLiveCustomModelsEnabled() && latest?.cloudCodeContextProxyEnabled !== true;
            } catch {
              return false;
            }
          }
        });
      }
    }

    if (isBootCancelled()) return await abortBootAndCleanup();

    if (!isTestMode && options.skipAutoLauncherSync !== true) {
      try {
        await syncLauncherConfig({ cdpEnabled: runtimeState.mountMode === 'dual' });
      } catch { }
    }

    if (isBootCancelled()) return await abortBootAndCleanup();
  } catch (bootErr) {
    await shutdown({ disposeWindows: false });
    throw bootErr;
  }

  const shouldKeepCloudCodeProxyBound = () => {
    try {
      if (cloudCodeProxy.getStatus?.()?.enabled === true) return true;
    } catch { }
    return readLiveCustomModelsEnabled();
  };

  const ensureCloudCodeProxyBoundIfActive = () => {
    if ((isTestMode && options.enableCloudCodeEnsureForTest !== true) || shuttingDown) return;
    if (!shouldKeepCloudCodeProxyBound()) return;
    if (typeof cloudCodeProxy.ensureLanguageServerBound === 'function') {
      void cloudCodeProxy.ensureLanguageServerBound({ connectOptions: { useSidecarEnv: true }, yieldToHostFixedProxy: true }).catch(() => {});
    }
  };

  async function runDualModePollCycle() {
    if (shuttingDown || pollBusy) return;
    const cycleEpoch = mountModeEpoch;
    runtimeState.lastPollAt = Date.now();
    pollBusy = true;
    try {
      if (isDualCycleStale(cycleEpoch)) {
        cleanupStaleDualCycle();
        return;
      }
      const cdpSnap = await inspectLiveCdpStateFn(
        options.cdpPort ? { port: options.cdpPort, strictPort: true } : {}
      );
      if (isDualCycleStale(cycleEpoch)) {
        cleanupStaleDualCycle();
        return;
      }
      runtimeState.cdpPort = cdpSnap.port || null;
      const allPages = Array.isArray(cdpSnap.pages) ? cdpSnap.pages : [];
      const pages = filterOwnedCdpPages(allPages, {
        ownedLsAddress,
        ownedWebPort: boundWebPort,
        allTargets: cdpSnap.allTargets,
        cdpPort: cdpSnap.port,
        panelFallbackState
      });
      const ownedOrigins = Array.from(new Set(
        pages.map(p => {
          try { return new URL(String(p?.url || '')).origin; } catch { return ''; }
        }).filter(Boolean)
      ));
      const ownedSnap = { ...cdpSnap, pages, origins: ownedOrigins };
      runtimeState.totalWindowCount = pages.length;
      runtimeState.cdpConnected = Boolean(pages.length > 0 || (!parseHostLsEndpoint(ownedLsAddress) && cdpSnap.cdpPortAlive));

      if (pages.length > 0) {
        embeddedHost.setWindowCount(pages.length);
        let matchedConvId = '';
        let sawBlankConvRoute = false;
        for (const p of pages) {
          const extractedConvId = extractConversationIdFromTargetUrl(p?.url);
          if (extractedConvId) {
            matchedConvId = extractedConvId;
            break;
          }
          if (isBlankConversationTargetUrl(p?.url)) {
            sawBlankConvRoute = true;
          }
        }
        if (matchedConvId) {
          runtimeState.lastConversationId = matchedConvId;
        } else if (sawBlankConvRoute) {
          runtimeState.lastConversationId = '';
        }
        for (const o of ownedOrigins) {
          embeddedHost.registerOrigin(o);
        }
        const preSyncBridgePages = filterSelfOwnedCdpBridgePages(pages, verifiedPageMap);
        try {
          await embeddedHost.cdpBridgeMgr.syncPages(preSyncBridgePages);
        } catch { }
        if (isDualCycleStale(cycleEpoch)) {
          cleanupStaleDualCycle();
          return;
        }

        const liveInfo = embeddedHost.getLiveInfo({
          mountMode: runtimeState.mountMode,
          ...(cdpSnap.port ? { cdpPort: cdpSnap.port } : {})
        });
        const reinjectOut = await reinjectMissingCdpPagesFn(ownedSnap, liveInfo, {
          stateDir: effectiveStateDir,
          bundleDir: PLUGIN_ROOT,
          strictPort: Boolean(options.cdpPort),
          ownedLsAddress,
          ownedWebPort: boundWebPort,
          allTargets: cdpSnap.allTargets,
          panelFallbackState,
          verifiedPageMap
        });
        if (isDualCycleStale(cycleEpoch)) {
          cleanupStaleDualCycle();
          return;
        }
        try {
          detachForeignOwnedCdpBridgePages(embeddedHost.cdpBridgeMgr, pages, verifiedPageMap, reinjectOut);
        } catch { }
        if (preSyncBridgePages.length < pages.length && reinjectOut && reinjectOut.reinjected) {
          try {
            await embeddedHost.cdpBridgeMgr.syncPages(filterSelfOwnedCdpBridgePages(pages, verifiedPageMap));
          } catch { }
          if (isDualCycleStale(cycleEpoch)) {
            cleanupStaleDualCycle();
            return;
          }
        }
        const report = reinjectOut?.report || null;
        const activeCount = verifiedPageMap.size > 0
          ? verifiedPageMap.size
          : Number(report?.injectedCount || 0);
        runtimeState.injectedWindowCount = Math.min(pages.length, Math.max(0, activeCount));
        if (reinjectOut?.skippedReason && reinjectOut.skippedReason !== 'inject_lock_busy') {
          runtimeState.lastInjectError = String(reinjectOut.skippedReason);
        } else if (report && Number(report.failedCount || 0) > 0 && activeCount === 0) {
          runtimeState.lastInjectError = 'cdp_inject_failed';
        } else {
          runtimeState.lastInjectError = null;
        }

        if (!reinjectOut?.ownedByAnother) {
          try {
            const chCfg = resolveRuntimeChineseConfig({ stateDir: effectiveStateDir });
            if (!chCfg.shouldInject) {
              resetChineseSyncState();
            } else {
              const configSig = buildConfigSignature(chCfg);
              const ownedWsPorts = new Set(
                pages.map((p) => {
                  try { return Number(new URL(String(p?.webSocketDebuggerUrl || '')).port) || 0; } catch { return 0; }
                }).filter(Boolean)
              );
              const builtinIframes = (Array.isArray(cdpSnap.allTargets) ? cdpSnap.allTargets : [])
                .filter((t) => {
                  if (!t || t.type !== 'iframe' || !isAllowedPluginIframeUrl(t.url)) return false;
                  if (ownedWsPorts.size === 0) return true;
                  try {
                    const wsPort = Number(new URL(String(t.webSocketDebuggerUrl || '')).port) || 0;
                    return !wsPort || ownedWsPorts.has(wsPort);
                  } catch {
                    return false;
                  }
                });
              const pageTargetsSig = pages
                .map(p => `${String(p?.id || p?.webSocketDebuggerUrl || '')}@${String(p?.url || '')}`)
                .sort()
                .join(',');
              const iframeTargetsSig = builtinIframes
                .map(t => `${String(t?.id || t?.webSocketDebuggerUrl || '')}@${String(t?.url || '')}`)
                .sort()
                .join(',');
              const sig = `${configSig}|p:${pageTargetsSig}|f:${iframeTargetsSig}`;

              if (reinjectOut?.reinjected) {
                lastChineseSig = '';
                reloadRequiredChineseSig = '';
                i18nFailureCount = 0;
                i18nNextRetryAt = 0;
                lastFailedChineseSig = '';
              }

              const pageLostI18n = pages.some((p) => {
                const pageId = p?.id || p?.webSocketDebuggerUrl;
                if (!pageId) return false;
                const v = verifiedPageMap.get(pageId);
                return Boolean(v && v.runtimeI18nActive === false);
              });
              const pageStaleI18n = !pageLostI18n && pages.some((p) => {
                const pageId = p?.id || p?.webSocketDebuggerUrl;
                if (!pageId) return false;
                const v = verifiedPageMap.get(pageId);
                if (!v || v.runtimeI18nActive !== true) return false;
                if (v.runtimeI18nConfigSig && v.runtimeI18nConfigSig !== configSig) return true;
                if (lastChineseBuildHash && v.runtimeI18nBuildHash && v.runtimeI18nBuildHash !== lastChineseBuildHash) return true;
                if (chCfg.enabled && v.runtimeI18nChineseActive === false) return true;
                return false;
              });
              const pageMissingOrStaleI18n = pageLostI18n || pageStaleI18n;
              if (pageLostI18n) {
                reloadRequiredChineseSig = '';
              }

              const nowMs = Date.now();
              let needsI18nSync = Boolean(
                reinjectOut?.reinjected ||
                pageMissingOrStaleI18n ||
                sig !== lastChineseSig
              );

              const shouldProbeSubTargets = !needsI18nSync
                && sig === lastChineseSig
                && reloadRequiredChineseSig !== sig
                && (builtinIframes.length > 0 || reinjectOut?.skippedReason === 'meter_disabled')
                && (nowMs - lastChineseProbeAt) >= i18nReverifyIntervalMs;
              if (shouldProbeSubTargets) {
                lastChineseProbeAt = nowMs;
                const probeRes = await probeRuntimeI18nFn({
                  rootDir: PLUGIN_ROOT,
                  stateDir: effectiveStateDir,
                  ...(cdpSnap.port ? { port: cdpSnap.port, strictPort: true } : {})
                });
                if (isDualCycleStale(cycleEpoch)) {
                  cleanupStaleDualCycle();
                  return;
                }
                const probeTargets = Array.isArray(probeRes?.targets) ? probeRes.targets : [];
                const expectedIds = new Set([
                  ...pages.map(p => p?.id).filter(Boolean).map(String),
                  ...builtinIframes.map(t => t?.id).filter(Boolean).map(String)
                ]);
                const expectedUrls = new Set([
                  ...pages.map(p => sanitizeTargetUrl(p?.url)).filter(Boolean),
                  ...builtinIframes.map(t => sanitizeTargetUrl(t?.url)).filter(Boolean)
                ]);
                const relevantProbeTargets = probeTargets.filter((t) => {
                  if (!t) return false;
                  if (t.id && expectedIds.has(String(t.id))) return true;
                  const clean = sanitizeTargetUrl(t.url);
                  return Boolean(clean && expectedUrls.has(clean));
                });
                const probeDetectedMissing = relevantProbeTargets.length === 0
                  || relevantProbeTargets.some((t) => (
                    !t.i18nActive ||
                    (t.configSig && t.configSig !== configSig) ||
                    (lastChineseBuildHash && t.buildHash && t.buildHash !== lastChineseBuildHash) ||
                    (chCfg.enabled && t.chineseActive === false)
                  ));
                if (probeDetectedMissing) {
                  needsI18nSync = true;
                  lastChineseSig = '';
                }
              }

              const blockedByReloadRequired = reloadRequiredChineseSig === sig && !reinjectOut?.reinjected && !pageLostI18n;
              if (sig !== lastFailedChineseSig) {
                i18nFailureCount = 0;
                i18nNextRetryAt = 0;
                lastFailedChineseSig = '';
              }
              const retryReady = Boolean(reinjectOut?.reinjected || nowMs >= i18nNextRetryAt);

              if (needsI18nSync && !blockedByReloadRequired && retryReady) {
                const i18nRes = await injectRuntimeI18nFn({
                  rootDir: PLUGIN_ROOT,
                  stateDir: effectiveStateDir,
                  chineseConfig: chCfg,
                  ...(cdpSnap.port ? { port: cdpSnap.port, strictPort: true } : {})
                });
                if (isDualCycleStale(cycleEpoch)) {
                  cleanupStaleDualCycle();
                  return;
                }
                if (i18nRes && i18nRes.reloadRequired) {
                  reloadRequiredChineseSig = sig;
                  lastChineseSig = '';
                  i18nFailureCount = 0;
                  i18nNextRetryAt = 0;
                } else if (i18nRes && i18nRes.ok) {
                  const targetResults = Array.isArray(i18nRes.targets) ? i18nRes.targets : [];
                  const resultById = new Map();
                  const resultByUrl = new Map();
                  for (const t of targetResults) {
                    if (t?.id) resultById.set(String(t.id), t);
                    const clean = sanitizeTargetUrl(t?.url);
                    if (clean && !resultByUrl.has(clean)) resultByUrl.set(clean, t);
                  }
                  const allOwnedPagesReady = targetResults.length === 0 || pages.every((p) => {
                    const hit = (p?.id && resultById.get(String(p.id)))
                      || resultByUrl.get(sanitizeTargetUrl(p?.url))
                      || null;
                    return Boolean(hit && hit.ok && hit.reason !== 'non_host_page');
                  });
                  if (allOwnedPagesReady) {
                    lastChineseSig = sig;
                    if (i18nRes.buildHash) lastChineseBuildHash = i18nRes.buildHash;
                    reloadRequiredChineseSig = '';
                    lastChineseProbeAt = Date.now();
                    i18nFailureCount = 0;
                    i18nNextRetryAt = 0;
                    lastFailedChineseSig = '';
                    for (const p of pages) {
                      const pageId = p?.id || p?.webSocketDebuggerUrl;
                      const v = pageId ? verifiedPageMap.get(pageId) : null;
                      if (v) {
                        v.runtimeI18nActive = true;
                        v.runtimeI18nChineseActive = Boolean(chCfg.enabled);
                        v.runtimeI18nBuildHash = i18nRes.buildHash || v.runtimeI18nBuildHash || null;
                        v.runtimeI18nConfigSig = i18nRes.configSig || configSig;
                      }
                    }
                  } else {
                    lastChineseSig = '';
                    i18nFailureCount += 1;
                    lastFailedChineseSig = sig;
                    i18nNextRetryAt = Date.now() + Math.min(POLL_IDLE_INTERVAL_MS, i18nRetryBaseMs * Math.pow(2, Math.min(i18nFailureCount - 1, 4)));
                  }
                } else {
                  lastChineseSig = '';
                  i18nFailureCount += 1;
                  lastFailedChineseSig = sig;
                  i18nNextRetryAt = Date.now() + Math.min(POLL_IDLE_INTERVAL_MS, i18nRetryBaseMs * Math.pow(2, Math.min(i18nFailureCount - 1, 4)));
                }
              }
            }
          } catch {
            lastChineseSig = '';
          }
        }
      } else {
        verifiedPageMap.clear();
        resetChineseSyncState();
        runtimeState.injectedWindowCount = 0;
      }
    } catch (err) {
      if (isDualCycleStale(cycleEpoch)) {
        cleanupStaleDualCycle();
      } else {
        runtimeState.cdpConnected = false;
        runtimeState.lastInjectError = err?.message || 'cdp_unavailable';
      }
    } finally {
      ensureCloudCodeProxyBoundIfActive();
      pollBusy = false;
      if (rescheduleDualPollAfterBusy && !shuttingDown && runtimeState.mountMode === 'dual') {
        rescheduleDualPollAfterBusy = false;
        void runDualModePollCycle();
      }
    }
  }

  async function resolveActiveConversationId(explicitId = '') {
    const clean = (v) => {
      const s = String(v || '').trim();
      return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s) ? s : '';
    };
    const direct = clean(explicitId) || clean(process.env.ANTIGRAVITY_CONVERSATION_ID) || clean(runtimeState.lastConversationId);
    if (direct) return direct;
    if (isTestMode && options.enableConversationProbeForTest !== true) return '';
    const now = Date.now();
    if (now - lastResolvedConvProbeAt < POLL_IDLE_INTERVAL_MS) return '';
    lastResolvedConvProbeAt = now;
    try {
      const { connect } = require(resolvePluginModule('local-api.js'));
      const api = await connect({
        useSidecarEnv: true,
        ...(options.localApiConnectOptions && typeof options.localApiConnectOptions === 'object'
          ? options.localApiConnectOptions
          : {})
      });
      const res = await api.rpc('GetAllCascadeTrajectories', {});
      const map = res?.trajectorySummaries && typeof res.trajectorySummaries === 'object' ? res.trajectorySummaries : {};
      let bestId = '';
      let bestScore = -1;
      for (const [id, entry] of Object.entries(map)) {
        if (!clean(id)) continue;
        const ts = Date.parse(entry?.lastModifiedTime || entry?.updatedAt || '') || 0;
        const runningBonus = /RUNNING|STREAM|THINK/i.test(String(entry?.status || '')) ? 1e15 : 0;
        const score = runningBonus + ts + (Number(entry?.stepCount || 0) * 10);
        if (score > bestScore) {
          bestScore = score;
          bestId = id;
        }
      }
      if (bestId) runtimeState.lastConversationId = bestId;
      return bestId;
    } catch {
      return '';
    }
  }

  async function buildSidecarSnapshot(reqData = {}) {
    const manualQuota = reqData?.manualQuota === true;
    const bypassCache = Boolean(reqData?.bypassCache || reqData?.force || manualQuota);
    const force = manualQuota;
    const convId = await resolveActiveConversationId(reqData?.conversationId);
    const assembleSnapshot = async () => {
      const [scanRes, quotaRes, accountsRes, settingsRes, modulesRes, cloudCodeRes, migrationRes, launcherRes] = await Promise.all([
        convId
          ? getCachedSnapshotPart(`scan:${convId}`, SNAPSHOT_TTL_FAST_MS, bypassCache, () =>
              embeddedHost.invokeLocal('/scan', { id: convId, force: bypassCache }).catch(e => ({ ok: false, error: e.message }))
            )
          : Promise.resolve({ ok: false, waitingForConversation: true }),
        getCachedSnapshotPart('quota', SNAPSHOT_TTL_SLOW_MS, bypassCache, () =>
          embeddedHost.invokeLocal('/quota', {
            force,
            ...(force ? { manual: true, source: 'sidecar_manual_refresh' } : { source: 'sidecar_snapshot' })
          }).catch(e => ({ ok: false, error: e.message }))
        ),
        getCachedSnapshotPart('accounts', SNAPSHOT_TTL_MEDIUM_MS, bypassCache, () =>
          embeddedHost.invokeLocal('/accounts-overview', {}).catch(e => ({ ok: false, error: e.message }))
        ),
        getCachedSnapshotPart('settings', SNAPSHOT_TTL_MEDIUM_MS, bypassCache, () =>
          embeddedHost.invokeLocal('/get-settings', {}).catch(e => ({ ok: false, error: e.message }))
        ),
        getCachedSnapshotPart('modules', SNAPSHOT_TTL_SLOW_MS, bypassCache, () =>
          embeddedHost.invokeLocal('/modules-status', {}).catch(e => ({ ok: false, error: e.message }))
        ),
        getCachedSnapshotPart('cloudcode', SNAPSHOT_TTL_MEDIUM_MS, bypassCache, () =>
          embeddedHost.invokeLocal('/cloudcode-context-status', {}).catch(e => ({ ok: false, error: e.message }))
        ),
        getCachedSnapshotPart('migration', SNAPSHOT_TTL_SLOW_MS, bypassCache, () =>
          embeddedHost.invokeLocal('/native-migration-status', {}).catch(e => ({ ok: false, error: e.message }))
        ),
        getCachedSnapshotPart('launcher', SNAPSHOT_TTL_SLOW_MS, bypassCache, () => inspectLauncherFn())
      ]);
      const quotaData = quotaRes?.data || quotaRes || null;
      if (manualQuota && quotaData && quotaData.ok !== false && quotaData.snapshot && typeof embeddedHost?.broadcastQuotaSnapshot === 'function') {
        void embeddedHost.broadcastQuotaSnapshot(quotaData).catch(() => { });
      }
      const settingsData = settingsRes?.data || settingsRes || null;
      const langBundle = resolveSidecarLanguageBundle(settingsData);
      return {
        ok: true,
        version: PROJECT_VERSION,
        timestamp: Date.now(),
        panelLanguage: langBundle.panelLanguage,
        isRtl: langBundle.isRtl,
        i18n: langBundle.i18n,
        conversationId: convId || scanRes?.data?.conversation || scanRes?.data?.id || '',
        scan: scanRes?.data || scanRes || null,
        quota: quotaData,
        accounts: accountsRes || null,
        settings: settingsData,
        modules: modulesRes || null,
        cloudCodeContext: cloudCodeRes || null,
        migration: migrationRes || null,
        launcher: launcherRes,
        nativeBridgeState: getNativeBridgeState()
      };
    };

    ensureCloudCodeProxyBoundIfActive();
    if (bypassCache) {
      return await assembleSnapshot();
    }
    return await readCache.run(`snapshot:${convId || ''}`, assembleSnapshot, {
      ttlMs: readSingleFlightWindowMs,
      bypassCache: false,
      coalesceInFlight: true
    });
  }

  const resolveGeminiResetStatus = async (payload = {}) => {
    const body = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
    const isForceRead = Boolean(body.force === true || body.manual === true || body.fullReload === true);
    const hasCustomSidecarFetch = typeof options.geminiResetFetchImpl === 'function';
    const hasExplicitDelegate = typeof options.fetchGeminiResetAnnouncementStatus === 'function';
    const delegateFn = hasExplicitDelegate
      ? options.fetchGeminiResetAnnouncementStatus
      : (!hasCustomSidecarFetch && typeof liveHostMod.fetchGeminiResetAnnouncementStatus === 'function'
        ? liveHostMod.fetchGeminiResetAnnouncementStatus
        : null);
    const loadStatus = async () => {
      if (delegateFn) {
        const delegated = await delegateFn({
          ...body,
          force: isForceRead
        });
        if (!hasExplicitDelegate && delegated && delegated.errorCode === 'TEST_MODE_OFFLINE') {
          return await fetchGeminiResetStatusFallback({
            force: isForceRead,
            testMode: isTestMode,
            ...buildScopedRuntimeDirOptions()
          });
        }
        return sanitizeGeminiResetAnnouncementPayload(delegated, {
          source: delegated?.source || 'live_host_delegate',
          cached: Boolean(delegated?.cached ?? delegated?.fromCache),
          fetchedAt: delegated?.fetchedAt || Date.now()
        });
      }
      return await fetchGeminiResetStatusFallback({
        force: isForceRead,
        testMode: isTestMode,
        ...buildScopedRuntimeDirOptions(),
        ...(hasCustomSidecarFetch ? { fetchImpl: options.geminiResetFetchImpl } : {}),
        ...(typeof options.geminiResetProxyRequestImpl === 'function' ? { proxyRequestImpl: options.geminiResetProxyRequestImpl } : {})
      });
    };
    if (isForceRead) {
      return await loadStatus();
    }
    const cacheKey = `read:/gemini-reset-status:${stableSerializeKey(body)}`;
    return await readCache.run(cacheKey, loadStatus, {
      ttlMs: readSingleFlightWindowMs,
      bypassCache: false,
      coalesceInFlight: true,
      shouldCache: (val) => Boolean(val && val.ok !== false)
    });
  };

  async function dispatchPanelApi(pathname, payload = {}) {
    if (pathname === '/api/health') {
      return {
        ok: true,
        version: PROJECT_VERSION,
        edition: 'native-plugin',
        pid: process.pid,
        nativeBridgeState: getNativeBridgeState()
      };
    }
    lastPanelApiActivityAt = Date.now();
    if (pathname === '/api/snapshot') {
      return await buildSidecarSnapshot(payload || {});
    }
    if (pathname === '/api/custom-models') {
      if (isTestMode && !options.modelSettingsFile) return { ok: false };
      try {
        const catalog = require(resolvePluginModule('provider-catalog.js'));
        if (payload?.detect) {
          try { return { ok:true, entries:await catalog.detect(payload.detect,options.modelSettingsFile) }; }
          catch (err) { return { ok:false, error:err.message }; }
        }
        const config = payload?.saveQuickEffort
          ? models.saveQuickEffort(payload.saveQuickEffort.slot, payload.saveQuickEffort.effort, options.modelSettingsFile)
          : (payload?.save
            ? models.saveConfig(payload.save, options.modelSettingsFile)
            : models.panelConfig(models.readConfig(options.modelSettingsFile)));
        if (payload?.save || payload?.saveQuickEffort) {
          const fullConfig = models.readConfig(options.modelSettingsFile);
          cloudCodeProxy.updateCustomModels?.(fullConfig);
          modelsEnabled = models.createModels(fullConfig).enabled;
          const current = cloudCodeProxy.getStatus();
          if (modelsEnabled) {
            await cloudCodeProxy.applyConfig?.({
              enabled: true,
              overrides: current.overrides || {},
              autoRebind: Boolean(getPluginSettings({ stateDir: effectiveStateDir })?.cloudCodeContextAutoRebind),
              syncLs: true,
              skipProbe: true,
              rpcOptions: { connectOptions: { useSidecarEnv: true } }
            });
          } else if (!modelsEnabled && current.running && !getPluginSettings({ stateDir: effectiveStateDir })?.cloudCodeContextProxyEnabled) {
            await cloudCodeProxy.applyConfig?.({
              enabled: false,
              syncLs: true,
              rpcOptions: { connectOptions: { useSidecarEnv: true } }
            });
          }
          clearSnapshotSubCache();
        }
        const fullAfter = models.readConfig(options.modelSettingsFile);
        const status = cloudCodeProxy.getStatus();
        const lsAttached = Boolean(status.languageServerConnected);
        return {
          ok: true,
          config,
          prices: require(resolvePluginModule('model-pricing.js')).rates,
          presets: catalog.presets,
          status: status.customModels || [],
          brandMeta: models.extractCustomModelBrandMeta ? models.extractCustomModelBrandMeta(fullAfter) : [],
          connected: lsAttached,
          lsAttached,
          needsLsRestart: Boolean(modelsEnabled && !lsAttached),
          modelsEnabled
        };
      } catch {
        return { ok: false, error: 'Check provider, URL, API key, file permissions and unique slots. Disable existing slots instead of deleting them.' };
      }
    }
    if (pathname === '/api/swarm-session-status') {
      const fetchSwarm = async () => {
        try {
          const { getSwarmSessionStatus } = require(resolvePluginModule('swarm-native-bridge.js'));
          return await getSwarmSessionStatus({
            conversationId: payload?.conversationId || '',
            ...(payload?.appDataDirs ? { appDataDirs: payload.appDataDirs } : {}),
            ...(payload?.force ? { force: true } : {})
          });
        } catch (err) {
          return { ok: false, hasSwarm: false, sidecarFound: false, error: err?.message || 'swarm_status_failed' };
        }
      };
      if (payload?.force) {
        return await fetchSwarm();
      }
      const swarmKey = `swarm:${stableSerializeKey({
        conversationId: payload?.conversationId || '',
        appDataDirs: payload?.appDataDirs || null
      })}`;
      return await readCache.run(swarmKey, fetchSwarm, {
        ttlMs: readSingleFlightWindowMs,
        bypassCache: false,
        coalesceInFlight: true,
        shouldCache: (val) => Boolean(val && val.ok !== false)
      });
    }
    if (pathname === '/api/star-badge-status' || pathname === '/star-badge-status') {
      return await runReadOnlyRouteWithCache('/star-badge-status', payload);
    }
    if (pathname === '/api/star-badge-verify' || pathname === '/star-badge-verify') {
      clearSnapshotSubCache();
      try {
        return await embeddedHost.invokeLocal('/star-badge-verify', payload || {});
      } finally {
        clearSnapshotSubCache();
      }
    }
    if (pathname === '/api/community-submit-status' || pathname === '/community-submit-status') {
      return await runReadOnlyRouteWithCache('/community-submit-status', payload);
    }
    if (pathname === '/api/community-submit-issue' || pathname === '/community-submit-issue') {
      clearSnapshotSubCache();
      try {
        return await embeddedHost.invokeLocal('/community-submit-issue', payload || {});
      } finally {
        clearSnapshotSubCache();
      }
    }
    if (pathname === '/api/community-submit-pr' || pathname === '/community-submit-pr') {
      clearSnapshotSubCache();
      try {
        return await embeddedHost.invokeLocal('/community-submit-pr', payload || {});
      } finally {
        clearSnapshotSubCache();
      }
    }
    if (pathname === '/api/community-auth-start' || pathname === '/community-auth-start') {
      clearSnapshotSubCache();
      try {
        return await embeddedHost.invokeLocal('/community-auth-start', payload || {});
      } finally {
        clearSnapshotSubCache();
      }
    }
    if (pathname === '/api/community-auth-poll' || pathname === '/community-auth-poll') {
      clearSnapshotSubCache();
      try {
        return await embeddedHost.invokeLocal('/community-auth-poll', payload || {});
      } finally {
        clearSnapshotSubCache();
      }
    }
    if (pathname === '/api/community-auth-cancel' || pathname === '/community-auth-cancel') {
      clearSnapshotSubCache();
      try {
        return await embeddedHost.invokeLocal('/community-auth-cancel', payload || {});
      } finally {
        clearSnapshotSubCache();
      }
    }
    if (pathname === '/api/community-auth-disconnect' || pathname === '/community-auth-disconnect') {
      clearSnapshotSubCache();
      try {
        return await embeddedHost.invokeLocal('/community-auth-disconnect', payload || {});
      } finally {
        clearSnapshotSubCache();
      }
    }
    if (pathname === '/api/community-lounge-feed' || pathname === '/community-lounge-feed') {
      return await runReadOnlyRouteWithCache('/community-lounge-feed', payload);
    }
    if (pathname === '/api/community-lounge-comment' || pathname === '/community-lounge-comment') {
      clearSnapshotSubCache();
      try {
        return await embeddedHost.invokeLocal('/community-lounge-comment', payload || {});
      } finally {
        clearSnapshotSubCache();
      }
    }
    if (pathname === '/api/community-upload-image' || pathname === '/community-upload-image') {
      clearSnapshotSubCache();
      try {
        return await embeddedHost.invokeLocal('/community-upload-image', payload || {});
      } finally {
        clearSnapshotSubCache();
      }
    }
    if (pathname === '/api/gemini-reset-status' || pathname === '/gemini-reset-status') {
      return await resolveGeminiResetStatus(payload);
    }
    if (pathname === '/api/config-backup-export' || pathname === '/config-backup-export') {
      return await embeddedHost.invokeLocal('/config-backup-export', payload || {});
    }
    if (pathname === '/api/config-backup-preview' || pathname === '/config-backup-preview') {
      return await embeddedHost.invokeLocal('/config-backup-preview', payload || {});
    }
    if (pathname === '/api/config-backup-import' || pathname === '/config-backup-import') {
      clearSnapshotSubCache();
      try {
        return await embeddedHost.invokeLocal('/config-backup-import', payload || {});
      } finally {
        clearSnapshotSubCache();
      }
    }
    if (pathname === '/api/config-backup-snapshots' || pathname === '/config-backup-snapshots') {
      return await runReadOnlyRouteWithCache('/config-backup-snapshots', payload);
    }
    if (pathname === '/api/config-backup-restore-snapshot' || pathname === '/config-backup-restore-snapshot') {
      clearSnapshotSubCache();
      try {
        return await embeddedHost.invokeLocal('/config-backup-restore-snapshot', payload || {});
      } finally {
        clearSnapshotSubCache();
      }
    }
    if (pathname === '/api/config-sync-status' || pathname === '/config-sync-status') {
      return await runReadOnlyRouteWithCache('/config-sync-status', payload);
    }
    if (pathname === '/api/config-sync-save' || pathname === '/config-sync-save') {
      clearSnapshotSubCache();
      try {
        return await embeddedHost.invokeLocal('/config-sync-save', payload || {});
      } finally {
        clearSnapshotSubCache();
      }
    }
    if (pathname === '/api/config-sync-run' || pathname === '/config-sync-run') {
      clearSnapshotSubCache();
      try {
        return await embeddedHost.invokeLocal('/config-sync-run', payload || {});
      } finally {
        clearSnapshotSubCache();
      }
    }
    if (pathname === '/api/invoke') {
      const route = String(payload?.route || '').trim();
      if (!route || !ALLOWED_SIDECAR_INVOKE_ROUTES.has(route)) {
        return { ok: false, error: 'Route is not in the Sidecar panel allowlist' };
      }
      if (route === '/open-external') {
        const rawBody = payload?.body;
        const rawUrl = String(typeof rawBody === 'string' ? rawBody : (rawBody?.url || '')).trim();
        let parsedUrl = null;
        if (rawUrl && !/[\r\n\t\x00-\x1f\x7f]/.test(rawUrl)) {
          try { parsedUrl = new URL(rawUrl); } catch { }
        }
        if (!parsedUrl || (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:')) {
          return { ok: false, error: 'Only http/https external URLs are allowed' };
        }
        const guardEnv = options.testMode === true
          ? { ...process.env, AG_METER_TEST_MODE: '1' }
          : process.env;
        if (isExternalOpenBlockedInTestMode({ env: guardEnv, spawn: options._spawnExternal })) {
          return {
            ok: false,
            blockedInTestMode: true,
            url: parsedUrl.href,
            error: 'Blocked external browser launch in test mode'
          };
        }
        const forwardBody = typeof rawBody === 'string'
          ? { url: parsedUrl.href }
          : { ...(rawBody && typeof rawBody === 'object' ? rawBody : {}), url: parsedUrl.href };
        return await embeddedHost.invokeLocal(route, forwardBody);
      }
      if (route === '/gemini-reset-status') {
        return await resolveGeminiResetStatus(payload?.body || {});
      }
      if (route === '/code-snippet-open-editor') {
        const guardEnv = options.testMode === true
          ? { ...process.env, AG_METER_TEST_MODE: '1' }
          : process.env;
        if (isExternalOpenBlockedInTestMode({ env: guardEnv, spawn: options._spawnExternal })) {
          return {
            ok: false,
            blockedInTestMode: true,
            error: 'Blocked external editor launch in test mode'
          };
        }
        return await embeddedHost.invokeLocal(route, payload?.body || {});
      }
      const rawBody = payload?.body && typeof payload.body === 'object' ? payload.body : {};
      const body = (route === '/check-update' || route === '/apply-update')
        ? {
            ...rawBody,
            ...(typeof rawBody.updateProxyMode === 'string' ? { updateProxyMode: rawBody.updateProxyMode } : {}),
            ...(typeof rawBody.updateProxyUrl === 'string' ? { updateProxyUrl: rawBody.updateProxyUrl } : {})
          }
        : rawBody;
      const isReadOnlyRoute = SIDECAR_READ_ONLY_INVOKE_ROUTES.has(route);
      const isForceRead = Boolean(body?.force === true || body?.manual === true || body?.fullReload === true);
      if (isReadOnlyRoute && !isForceRead) {
        return await runReadOnlyRouteWithCache(route, body);
      }
      if (/save|toggle|action|configure|restore|mount-mode|apply|disable|sync|community-submit|community-auth|community-lounge-comment|community-upload-image/i.test(route)) {
        clearSnapshotSubCache();
      } else if (!isReadOnlyRoute) {
        clearSnapshotSubCache();
      }
      try {
        return await embeddedHost.invokeLocal(route, body);
      } finally {
        if (!isReadOnlyRoute || /save|toggle|action|configure|restore|mount-mode|apply|disable|sync|community-submit|community-auth|community-lounge-comment|community-upload-image/i.test(route)) {
          clearSnapshotSubCache();
        }
      }
    }
    if (pathname === '/api/mount-mode') {
      clearSnapshotSubCache();
      try {
        return await setNativeMountMode(payload?.mode);
      } finally {
        clearSnapshotSubCache();
      }
    }
    if (pathname === '/api/relaunch') {
      clearSnapshotSubCache();
      try {
        return await triggerRelaunchHost(payload || {});
      } finally {
        clearSnapshotSubCache();
      }
    }
    if (pathname === '/api/configure-launcher') {
      clearSnapshotSubCache();
      try {
        return await syncLauncherConfig({ cdpEnabled: payload?.cdpEnabled !== false });
      } finally {
        clearSnapshotSubCache();
      }
    }
    return { ok: false, error: `Unknown endpoint: ${pathname}` };
  }

  function renderHtmlPage(viewMode = 'aux') {
    const html = readStaticAsset('sidecar-ui.html');
    return html.replace('__AG_SIDECAR_VIEW_MODE__', viewMode === 'full' ? 'full' : 'aux');
  }

  const hasSidecarHostEnv = Boolean(
    process.env.ANTIGRAVITY_SIDECAR_WEB_PORT &&
    process.env.ANTIGRAVITY_LS_ADDRESS &&
    process.env.ANTIGRAVITY_CSRF_TOKEN
  );

  try {
    if (isBootCancelled()) return await abortBootAndCleanup();

    if (hasSidecarHostEnv && options.forceStandalone !== true) {
    const { SidecarApp, Response } = await import('sidecar_sdk');
    sidecarApp = new SidecarApp();
    const noStore = { 'Cache-Control': 'no-store, no-cache, must-revalidate' };
    sidecarApp.page('/', () => new Response(renderHtmlPage('aux'), { contentType: 'text/html; charset=utf-8', headers: noStore }));
    sidecarApp.page('/full', () => new Response(renderHtmlPage('full'), { contentType: 'text/html; charset=utf-8', headers: noStore }));
    sidecarApp.page('/sidecar-ui.js', () => new Response(readStaticAsset('sidecar-ui.js'), { contentType: 'application/javascript; charset=utf-8', headers: noStore }));
    sidecarApp.page('/sidecar-ui.css', () => new Response(readStaticAsset('sidecar-ui.css'), { contentType: 'text/css; charset=utf-8', headers: noStore }));
    const logoPath = join(PLUGIN_ROOT, 'assets', 'logo.png');
    if (existsSync(logoPath)) {
      sidecarApp.page('/assets/logo.png', () => new Response(readFileSync(logoPath), { contentType: 'image/png', headers: noStore }));
    }

    sidecarApp.api('/api/health', (data) => dispatchPanelApi('/api/health', data), 'GET');
    sidecarApp.api('/api/star-badge-status', (data) => dispatchPanelApi('/api/star-badge-status', data), 'GET');
    sidecarApp.api('/star-badge-status', (data) => dispatchPanelApi('/star-badge-status', data), 'GET');
    sidecarApp.api('/api/community-submit-status', (data) => dispatchPanelApi('/api/community-submit-status', data), 'GET');
    sidecarApp.api('/community-submit-status', (data) => dispatchPanelApi('/community-submit-status', data), 'GET');
    sidecarApp.api('/api/community-lounge-feed', (data) => dispatchPanelApi('/api/community-lounge-feed', data), 'GET');
    sidecarApp.api('/community-lounge-feed', (data) => dispatchPanelApi('/community-lounge-feed', data), 'GET');
    sidecarApp.api('/api/config-backup-snapshots', (data) => dispatchPanelApi('/api/config-backup-snapshots', data), 'GET');
    sidecarApp.api('/config-backup-snapshots', (data) => dispatchPanelApi('/config-backup-snapshots', data), 'GET');
    sidecarApp.api('/api/config-sync-status', (data) => dispatchPanelApi('/api/config-sync-status', data), 'GET');
    sidecarApp.api('/config-sync-status', (data) => dispatchPanelApi('/config-sync-status', data), 'GET');
    sidecarApp.api('/api/gemini-reset-status', (data) => dispatchPanelApi('/api/gemini-reset-status', data), 'GET');
    sidecarApp.api('/gemini-reset-status', (data) => dispatchPanelApi('/gemini-reset-status', data), 'GET');
    for (const apiPath of [
      '/api/snapshot', '/api/custom-models', '/api/swarm-session-status', '/api/invoke',
      '/api/star-badge-status', '/api/star-badge-verify', '/star-badge-status', '/star-badge-verify',
      '/api/community-submit-status', '/api/community-submit-issue', '/api/community-submit-pr',
      '/community-submit-status', '/community-submit-issue', '/community-submit-pr',
      '/api/community-auth-start', '/community-auth-start',
      '/api/community-auth-poll', '/community-auth-poll',
      '/api/community-auth-cancel', '/community-auth-cancel',
      '/api/community-auth-disconnect', '/community-auth-disconnect',
      '/api/community-lounge-feed', '/api/community-lounge-comment', '/community-lounge-feed', '/community-lounge-comment',
      '/api/community-upload-image', '/community-upload-image',
      '/api/gemini-reset-status', '/gemini-reset-status',
      '/api/config-backup-export', '/config-backup-export',
      '/api/config-backup-preview', '/config-backup-preview',
      '/api/config-backup-import', '/config-backup-import',
      '/api/config-backup-snapshots', '/config-backup-snapshots',
      '/api/config-backup-restore-snapshot', '/config-backup-restore-snapshot',
      '/api/config-sync-status', '/config-sync-status',
      '/api/config-sync-save', '/config-sync-save',
      '/api/config-sync-run', '/config-sync-run',
      '/api/mount-mode', '/api/relaunch', '/api/configure-launcher'
    ]) {
      sidecarApp.api(apiPath, (data) => dispatchPanelApi(apiPath, data), 'POST');
    }
    await sidecarApp.run();
    boundWebPort = Number(process.env.ANTIGRAVITY_SIDECAR_WEB_PORT) || null;
  } else {
    const standalonePortRaw = options.standalonePort !== undefined
      ? Number(options.standalonePort)
      : Number(getCliFlagValue('--standalone-port') || 0);
    const listenPort = Number.isInteger(standalonePortRaw) && standalonePortRaw >= 0 && standalonePortRaw <= 65535
      ? standalonePortRaw
      : 0;
    const logoPath = join(PLUGIN_ROOT, 'assets', 'logo.png');

    webServer = createServer(async (req, res) => {
      if (!isLoopbackHostHeader(req.headers.host)) {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'Forbidden host' }));
        return;
      }
      if (!isAllowedStandaloneOrigin(req.headers.origin)) {
        res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: 'Forbidden origin' }));
        return;
      }
      const parsed = new URL(req.url || '/', 'http://127.0.0.1');
      if (req.method === 'GET' && parsed.pathname === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' });
        res.end(renderHtmlPage('aux'));
        return;
      }
      if (req.method === 'GET' && parsed.pathname === '/full') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' });
        res.end(renderHtmlPage('full'));
        return;
      }
      if (req.method === 'GET' && parsed.pathname === '/sidecar-ui.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(readStaticAsset('sidecar-ui.js'));
        return;
      }
      if (req.method === 'GET' && parsed.pathname === '/sidecar-ui.css') {
        res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(readStaticAsset('sidecar-ui.css'));
        return;
      }
      if (req.method === 'GET' && parsed.pathname === '/assets/logo.png' && existsSync(logoPath)) {
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
        res.end(readFileSync(logoPath));
        return;
      }
      if (req.method === 'GET' && parsed.pathname === '/preload.js') {
        const fetchSite = String(req.headers['sec-fetch-site'] || '').trim().toLowerCase();
        const referer = String(req.headers.referer || '').trim();
        if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
          res.writeHead(403, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end('// forbidden cross-site preload');
          return;
        }
        if (referer && !isAllowedStandaloneOrigin(referer)) {
          res.writeHead(403, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end('// forbidden cross-origin referer');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store', 'Cross-Origin-Resource-Policy': 'same-origin' });
        res.end(`window.__ANTIGRAVITY_SIDECAR_CONFIG__ = { token: ${JSON.stringify(standaloneToken)} };\nwindow.sidecar = window.sidecar || { conversationId: "" };`);
        return;
      }
      const isDirectStarBadgeRoute = parsed.pathname === '/star-badge-status'
        || parsed.pathname === '/star-badge-verify'
        || parsed.pathname === '/community-submit-status'
        || parsed.pathname === '/community-submit-issue'
        || parsed.pathname === '/community-submit-pr'
        || parsed.pathname === '/community-auth-start'
        || parsed.pathname === '/community-auth-poll'
        || parsed.pathname === '/community-auth-cancel'
        || parsed.pathname === '/community-auth-disconnect'
        || parsed.pathname === '/community-lounge-feed'
        || parsed.pathname === '/community-lounge-comment'
        || parsed.pathname === '/community-upload-image'
        || parsed.pathname === '/gemini-reset-status'
        || parsed.pathname === '/config-backup-export'
        || parsed.pathname === '/config-backup-preview'
        || parsed.pathname === '/config-backup-import'
        || parsed.pathname === '/config-backup-snapshots'
        || parsed.pathname === '/config-backup-restore-snapshot'
        || parsed.pathname === '/config-sync-status'
        || parsed.pathname === '/config-sync-save'
        || parsed.pathname === '/config-sync-run';
      if (parsed.pathname.startsWith('/api/') || isDirectStarBadgeRoute) {
        const providedToken = String(req.headers['x-sidecar-token'] || '');
        if (!timingSafeStrEq(providedToken, standaloneToken)) {
          res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: 'Unauthorized sidecar token' }));
          return;
        }
        const isReadOnlyGetAllowed = req.method === 'GET' && (
          parsed.pathname === '/api/health'
          || parsed.pathname === '/api/star-badge-status'
          || parsed.pathname === '/star-badge-status'
          || parsed.pathname === '/api/community-submit-status'
          || parsed.pathname === '/community-submit-status'
          || parsed.pathname === '/api/community-lounge-feed'
          || parsed.pathname === '/community-lounge-feed'
          || parsed.pathname === '/api/gemini-reset-status'
          || parsed.pathname === '/gemini-reset-status'
          || parsed.pathname === '/api/config-backup-snapshots'
          || parsed.pathname === '/config-backup-snapshots'
          || parsed.pathname === '/api/config-sync-status'
          || parsed.pathname === '/config-sync-status'
        );
        if (!isReadOnlyGetAllowed && req.method !== 'POST') {
          res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8', 'Allow': 'POST' });
          res.end(JSON.stringify({ ok: false, error: 'Method not allowed' }));
          return;
        }
        if (req.method === 'POST') {
          const ct = String(req.headers['content-type'] || '').toLowerCase();
          if (ct && !ct.includes('application/json')) {
            res.writeHead(415, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: false, error: 'Unsupported content-type' }));
            return;
          }
        }
        const chunks = [];
        let bodyBytes = 0;
        let oversized = false;
        const isDirectUploadRoute = parsed.pathname === '/api/community-upload-image'
          || parsed.pathname === '/community-upload-image';
        const allowLargerReadBuffer = isDirectUploadRoute || parsed.pathname === '/api/invoke';
        const routeReadMaxBytes = allowLargerReadBuffer
          ? STANDALONE_IMAGE_UPLOAD_MAX_BODY_BYTES
          : STANDALONE_MAX_BODY_BYTES;
        req.on('data', (c) => {
          if (oversized) return;
          bodyBytes += c.length;
          if (bodyBytes > routeReadMaxBytes) {
            oversized = true;
            chunks.length = 0;
            if (!res.headersSent) {
              res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8', 'Connection': 'close' });
              res.end(JSON.stringify({ ok: false, error: 'Payload too large' }));
            }
            try { req.resume(); } catch { }
            return;
          }
          chunks.push(c);
        });
        req.on('end', async () => {
          if (oversized || res.headersSent) return;
          try {
            const rawBody = Buffer.concat(chunks).toString('utf8').trim();
            const payload = parseSafeStandaloneJsonBody(rawBody);
            if (
              !isDirectUploadRoute
              && bodyBytes > STANDALONE_MAX_BODY_BYTES
              && String(payload?.route || '').trim() !== '/community-upload-image'
            ) {
              res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' });
              res.end(JSON.stringify({ ok: false, error: 'Payload too large' }));
              return;
            }
            const out = await dispatchPanelApi(parsed.pathname, payload);
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify(out));
          } catch (err) {
            res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: false, error: err?.message || 'sidecar_api_error' }));
          }
        });
        return;
      }
      res.writeHead(404);
      res.end('Not found');
    });

    await new Promise((resolveListen, rejectListen) => {
      webServer.on('error', rejectListen);
      webServer.listen(listenPort, '127.0.0.1', () => {
        boundWebPort = webServer.address().port;
        resolveListen();
      });
    });
  }

    if (isBootCancelled()) return await abortBootAndCleanup();

    const shouldWriteLease = !isTestMode || (options.enableLeaseForTest === true && Boolean(options.stateDir));

    if (!isTestMode || (options.enableLauncherUpgradeForTest === true && Boolean(options.stateDir))) {
      if (!isTestMode) {
        try { cleanupStaleAccountTempFiles(effectiveStateDir); } catch { }
      }
      try {
        const activePlatform = options.platform || process.platform;
        const launcherDir = join(effectiveStateDir, 'launchers');
        let needsLauncherUpgrade = false;
        if (activePlatform === 'win32') {
          const winCfgPath = join(launcherDir, 'launch-config.json');
          if (existsSync(winCfgPath)) {
            const parsed = JSON.parse(readFileSync(winCfgPath, 'utf8'));
            if (Number(parsed?.version || 0) < 3) needsLauncherUpgrade = true;
          }
        } else if (activePlatform === 'darwin') {
          const macCfgPath = join(launcherDir, 'mac-launch-config.json');
          if (existsSync(macCfgPath)) {
            const parsed = JSON.parse(readFileSync(macCfgPath, 'utf8'));
            if (Number(parsed?.version || 0) < 2) needsLauncherUpgrade = true;
          }
        } else {
          const linuxWrapper = join(launcherDir, 'wrapper.sh');
          if (existsSync(linuxWrapper) && !readFileSync(linuxWrapper, 'utf8').includes('launch-proxy-probe')) {
            needsLauncherUpgrade = true;
          }
        }
        if (needsLauncherUpgrade) {
          const scopedDirOpts = buildScopedRuntimeDirOptions();
          const proxySpec = resolveEffectiveProxyLaunchSpecFn(scopedDirOpts);
          configureDesktopLaunchEntriesFn({
            platform: activePlatform,
            ...scopedDirOpts,
            cdpMode: 'preserve',
            proxySpec,
            probeScriptPath: resolvePluginModule('launch-proxy-probe.js')
          });
        }
      } catch { }
    }

    if (shouldWriteLease) {
      if (isBootCancelled()) return await abortBootAndCleanup();
      writeSidecarLease({ instanceId, webPort: boundWebPort, embeddedPort: embeddedHost.port }, effectiveStateDir);
      if (typeof options._afterLeaseWritten === 'function') {
        await options._afterLeaseWritten({
          leasePath: resolveSidecarLeasePath(effectiveStateDir),
          instanceId,
          webPort: boundWebPort,
          embeddedPort: embeddedHost.port
        });
      }
      if (isBootCancelled()) return await abortBootAndCleanup();
    }

    if (!isTestMode) {
      leaseTimer = setInterval(() => {
        if (!shuttingDown && !isBootCancelled()) {
          writeSidecarLease({ instanceId, webPort: boundWebPort, embeddedPort: embeddedHost.port }, effectiveStateDir);
          try { runIdleMemoryMaintenance(); } catch { }
        }
      }, LEASE_HEARTBEAT_MS);
      leaseTimer.unref?.();

      const scheduleNextDualPoll = () => {
        if (shuttingDown || isBootCancelled()) return;
        if (pollTimer) {
          clearTimeout(pollTimer);
          pollTimer = null;
        }
        const isStableMounted = runtimeState.mountMode === 'sidecar-only'
          || (
            runtimeState.cdpConnected
            && runtimeState.totalWindowCount > 0
            && runtimeState.injectedWindowCount >= runtimeState.totalWindowCount
            && !runtimeState.lastInjectError
          );
        const nextDelayMs = isStableMounted ? POLL_IDLE_INTERVAL_MS : POLL_INTERVAL_MS;
        pollTimer = setTimeout(async () => {
          pollTimer = null;
          await runDualModePollCycle();
          if (isStableMounted) {
            try { runIdleMemoryMaintenance(); } catch { }
          }
          scheduleNextDualPoll();
        }, nextDelayMs);
        pollTimer.unref?.();
      };
      void runDualModePollCycle().finally(scheduleNextDualPoll);
    } else if (options.enableIdleMaintenanceTimerForTest === true) {
      idleMaintenanceTimer = setInterval(() => {
        if (!shuttingDown && !isBootCancelled()) {
          try { runIdleMemoryMaintenance(); } catch { }
        }
      }, idleMaintenanceIntervalMs);
      idleMaintenanceTimer.unref?.();
    }

    if (isBootCancelled()) return await abortBootAndCleanup();

    if ((!isTestMode || options.enableHostLivenessForTest === true) && parseHostLsEndpoint(ownedLsAddress)) {
      hostLivenessWatcher = createHostLivenessWatcher({
        lsAddress: ownedLsAddress,
        ...(options.hostLivenessIntervalMs ? { intervalMs: options.hostLivenessIntervalMs } : {}),
        ...(options.hostLivenessMaxMisses ? { maxMisses: options.hostLivenessMaxMisses } : {}),
        ...(options.hostLivenessProbeTimeoutMs ? { probeTimeoutMs: options.hostLivenessProbeTimeoutMs } : {}),
        ...(typeof options.hostLivenessProbe === 'function' ? { probe: options.hostLivenessProbe } : {}),
        autoStart: true,
        onHostGone: async (info) => {
          if (options.delegateShutdownToOnHostGone === true && typeof options.onHostGone === 'function') {
            try {
              await options.onHostGone({
                ...info,
                shutdown: () => shutdown({ disposeWindows: false })
              });
            } catch { }
            return;
          }
          await shutdown({ disposeWindows: false });
          if (typeof options.onHostGone === 'function') {
            try { await options.onHostGone(info); } catch { }
          }
        }
      });
    }

    if (isBootCancelled()) return await abortBootAndCleanup();

    return {
      webPort: boundWebPort,
      embeddedPort: embeddedHost.port,
      standaloneToken,
      bootRestorePromise: bootRestoreTask ? bootRestoreTask.promise : Promise.resolve(null),
      getNativeBridgeState,
      getReadCacheStats: () => readCache.getStats(),
      invalidateReadCache: clearSnapshotSubCache,
      pruneExpiredReadCache: (nowMs) => readCache.pruneExpired(nowMs),
      runIdleMemoryMaintenance,
      setNativeMountMode,
      dispatchPanelApi,
      runDualModePollCycle,
      shutdown
    };
  } catch (bootErr) {
    await shutdown({ disposeWindows: false });
    throw bootErr;
  }
}

export function startDirectSidecarProcess({
  proc = process,
  stdin = process.stdin,
  watchStdin = null,
  forceExitMs = 2500,
  exit = (code) => process.exit(code),
  bootFn = bootNativeSidecarRuntime,
  bootOptions = {},
  onBootError = (err) => {
    console.error('Context Viewer Sidecar 启动失败:', err?.message || err);
    if (proc) proc.exitCode = 1;
  }
} = {}) {
  let runtime = null;
  let fallbackShutdown = null;
  let lifecycleBinding = null;
  let bootCancelled = false;
  let bootSettled = false;
  let bootPromise = null;
  let pendingDisposeWindows = false;
  const safeForceExitMs = Math.max(20, Number(forceExitMs) || 2500);

  const exitCtrl = createGracefulExitController({
    forceExitMs: safeForceExitMs,
    exit,
    onShutdown: async ({ disposeWindows }) => {
      bootCancelled = true;
      pendingDisposeWindows = Boolean(disposeWindows);
      try { lifecycleBinding?.dispose?.(); } catch { }
      if (!bootSettled && bootPromise) {
        const settleWaitMs = Math.max(50, Math.floor(safeForceExitMs * 0.6));
        let waitTimer = null;
        try {
          const settledRt = await Promise.race([
            bootPromise,
            new Promise((resolveWait) => {
              waitTimer = setTimeout(() => resolveWait(null), settleWaitMs);
              waitTimer.unref?.();
            })
          ]);
          if (settledRt && !runtime) runtime = settledRt;
        } catch {
        } finally {
          if (waitTimer) clearTimeout(waitTimer);
        }
      }
      const fn = runtime?.shutdown || fallbackShutdown;
      if (typeof fn === 'function') {
        await fn({ disposeWindows: Boolean(disposeWindows) });
      }
    }
  });

  lifecycleBinding = bindSidecarLifecycleSignals({
    proc,
    stdin,
    watchStdin,
    onSignalExit: () => {
      bootCancelled = true;
      pendingDisposeWindows = true;
      void exitCtrl.triggerExit(true);
    },
    onParentStdinClosed: () => {
      bootCancelled = true;
      pendingDisposeWindows = false;
      void exitCtrl.triggerExit(false);
    }
  });

  bootPromise = Promise.resolve()
    .then(() => bootFn({
      ...bootOptions,
      isBootCancelled: () => Boolean(bootCancelled || exitCtrl.isExiting() || bootOptions?.isBootCancelled?.()),
      getDisposeWindowsOnCancel: () => pendingDisposeWindows,
      onShutdownReady: (fn) => {
        if (typeof fn === 'function') fallbackShutdown = fn;
        if (typeof bootOptions?.onShutdownReady === 'function') bootOptions.onShutdownReady(fn);
      },
      delegateShutdownToOnHostGone: true,
      onHostGone: (info) => {
        if (typeof info?.shutdown === 'function') fallbackShutdown = info.shutdown;
        if (typeof bootOptions?.onHostGone === 'function') bootOptions.onHostGone(info);
        bootCancelled = true;
        pendingDisposeWindows = false;
        void exitCtrl.triggerExit(false);
      }
    }))
    .then((rt) => {
      runtime = rt;
      bootSettled = true;
      return rt;
    }, (err) => {
      bootSettled = true;
      if (!bootCancelled && !exitCtrl.isExiting()) {
        try { lifecycleBinding?.dispose?.(); } catch { }
        onBootError(err);
      }
      return null;
    });

  return {
    bootPromise,
    exitCtrl,
    lifecycleBinding,
    isBootCancelled: () => bootCancelled,
    getRuntime: () => runtime
  };
}

const isDirectExecution = (() => {
  if (!process.argv[1]) return false;
  try {
    return resolve(fileURLToPath(import.meta.url)).toLowerCase() === resolve(process.argv[1]).toLowerCase();
  } catch {
    return false;
  }
})();

if (isDirectExecution) {
  startDirectSidecarProcess();
}
