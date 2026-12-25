#!/usr/bin/env node
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const PANEL_DIR = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = resolve(PANEL_DIR, '..', '..');
const resolvePluginModule = (filename) => {
  const flatPath = join(PLUGIN_ROOT, filename);
  if (existsSync(flatPath)) return flatPath;
  const libPath = join(PLUGIN_ROOT, 'lib', filename);
  return existsSync(libPath) ? libPath : flatPath;
};
const { getStateDir } = require(resolvePluginModule('asar-engine.js'));
const { PROJECT_VERSION } = require(resolvePluginModule('modules-config.js'));

let cachedRemoteMcpModule = null;
function loadRemoteMcpModule() {
  if (cachedRemoteMcpModule) return cachedRemoteMcpModule;
  const modPath = resolvePluginModule('meter-mcp.js');
  if (!existsSync(modPath)) return null;
  cachedRemoteMcpModule = require(modPath);
  return cachedRemoteMcpModule;
}

const REMOTE_SETTINGS_CACHE_TTL_MS = 2000;
const MAX_REMOTE_SETTINGS_CACHE_ENTRIES = 32;
const remoteControlSettingsCache = new Map();

export function clearRemoteControlSettingsCache() {
  remoteControlSettingsCache.clear();
}

function isRunningInTestMode(env = process.env) {
  return String(env?.AG_METER_TEST_MODE || process.env.AG_METER_TEST_MODE || '').trim() === '1'
    || Boolean(env?.NODE_TEST_CONTEXT || process.env.NODE_TEST_CONTEXT);
}

export function resolveRemoteSettingsStateDir(env = process.env, options = {}) {
  const optDir = typeof options?.stateDir === 'string' ? options.stateDir.trim() : '';
  if (optDir) return optDir;
  const envDir = typeof env?.AG_METER_STATE_DIR === 'string' ? env.AG_METER_STATE_DIR.trim() : '';
  if (envDir) return envDir;
  if (isRunningInTestMode(env)) return null;
  try {
    return getStateDir({ env });
  } catch {
    return null;
  }
}

function extractExplicitRemoteFlagsFromSettingsObj(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      hasMcpEnabled: false,
      remoteControlMcpEnabled: false,
      hasAllowSwitch: false,
      remoteControlAllowSwitch: false
    };
  }
  const uiPrefs = (raw.uiPreferences && typeof raw.uiPreferences === 'object' && !Array.isArray(raw.uiPreferences))
    ? raw.uiPreferences
    : {};
  const hasTopMcp = typeof raw.remoteControlMcpEnabled === 'boolean';
  const hasUiMcp = typeof uiPrefs.remoteControlMcpEnabled === 'boolean';
  const hasMcpEnabled = hasTopMcp || hasUiMcp;
  const remoteControlMcpEnabled = hasTopMcp
    ? raw.remoteControlMcpEnabled
    : (hasUiMcp ? uiPrefs.remoteControlMcpEnabled : false);
  const hasTopSwitch = typeof raw.remoteControlAllowSwitch === 'boolean';
  const hasUiSwitch = typeof uiPrefs.remoteControlAllowSwitch === 'boolean';
  const hasAllowSwitch = hasTopSwitch || hasUiSwitch;
  const remoteControlAllowSwitch = hasTopSwitch
    ? raw.remoteControlAllowSwitch
    : (hasUiSwitch ? uiPrefs.remoteControlAllowSwitch : false);
  return {
    hasMcpEnabled,
    remoteControlMcpEnabled,
    hasAllowSwitch,
    remoteControlAllowSwitch
  };
}

function normalizeCustomPlanTarget(rawPath) {
  const cleaned = typeof rawPath === 'string' ? rawPath.trim() : '';
  if (!cleaned) return '';
  return cleaned.toLowerCase().endsWith('.json') ? cleaned : join(cleaned, 'custom_plan_v1.json');
}

function resolveRemoteSettingsHomeDir(env = process.env, options = {}) {
  const optHome = typeof options?.homeDir === 'string' ? options.homeDir.trim() : '';
  if (optHome) return optHome;
  const envHome = (typeof env?.USERPROFILE === 'string' && env.USERPROFILE.trim())
    || (typeof env?.HOME === 'string' && env.HOME.trim())
    || '';
  if (!isRunningInTestMode(env)) {
    if (envHome) return envHome;
    try {
      return homedir();
    } catch {
      return '';
    }
  }
  if (!envHome) return '';
  if (options?.allowHomeInTest === true) return envHome;
  if (env !== process.env) {
    try {
      if (resolve(envHome).toLowerCase() !== resolve(homedir()).toLowerCase()) {
        return envHome;
      }
    } catch {
      return envHome;
    }
  }
  return '';
}

function isCustomEnvHomeOverride(env = process.env, options = {}) {
  const optHome = typeof options?.homeDir === 'string' ? options.homeDir.trim() : '';
  if (optHome) return false;
  if (env === process.env) return false;
  const envHome = (typeof env?.USERPROFILE === 'string' && env.USERPROFILE.trim())
    || (typeof env?.HOME === 'string' && env.HOME.trim())
    || '';
  if (!envHome) return false;
  try {
    return resolve(envHome).toLowerCase() !== resolve(homedir()).toLowerCase();
  } catch {
    return true;
  }
}

export function resolveRemoteSettingsCandidatePaths(env = process.env, options = {}) {
  const candidates = [];
  const seen = new Set();
  const pushCandidate = (filePath, source) => {
    const cleaned = typeof filePath === 'string' ? filePath.trim() : '';
    if (!cleaned) return;
    const normKey = resolve(cleaned).toLowerCase();
    if (seen.has(normKey)) return;
    seen.add(normKey);
    candidates.push({ filePath: cleaned, source });
  };
  const pushStateDirCandidates = (dirPath) => {
    const cleaned = typeof dirPath === 'string' ? dirPath.trim() : '';
    if (!cleaned) return;
    pushCandidate(join(cleaned, 'custom_plan_v1.json'), 'custom_plan_v1.json');
    pushCandidate(join(cleaned, 'settings.json'), 'settings.json');
  };

  const optAgDir = typeof options?.agDir === 'string' ? options.agDir.trim() : '';
  const envAgDir = typeof env?.AG_DIR === 'string' ? env.AG_DIR.trim() : '';
  const optStateDir = typeof options?.stateDir === 'string' ? options.stateDir.trim() : '';
  const envStateDir = typeof env?.AG_METER_STATE_DIR === 'string' ? env.AG_METER_STATE_DIR.trim() : '';
  const hasExplicitAgDir = Boolean(optAgDir || envAgDir);
  const resolvedHome = hasExplicitAgDir ? '' : resolveRemoteSettingsHomeDir(env, options);
  const homePlanPath = resolvedHome ? join(resolvedHome, '.gemini', 'antigravity', 'custom_plan_v1.json') : '';

  if (optAgDir) {
    pushCandidate(normalizeCustomPlanTarget(optAgDir), 'custom_plan_v1.json');
  } else if (envAgDir) {
    pushCandidate(normalizeCustomPlanTarget(envAgDir), 'custom_plan_v1.json');
  }

  if (optStateDir) {
    pushStateDirCandidates(optStateDir);
    if (homePlanPath) pushCandidate(homePlanPath, 'custom_plan_v1.json');
    return candidates;
  }

  if (envStateDir) {
    if (isCustomEnvHomeOverride(env, options)) {
      if (homePlanPath) pushCandidate(homePlanPath, 'custom_plan_v1.json');
      pushStateDirCandidates(envStateDir);
    } else {
      pushStateDirCandidates(envStateDir);
      if (homePlanPath) pushCandidate(homePlanPath, 'custom_plan_v1.json');
    }
    return candidates;
  }

  if (homePlanPath) {
    pushCandidate(homePlanPath, 'custom_plan_v1.json');
  }

  const stateDir = resolveRemoteSettingsStateDir(env, options);
  if (stateDir) {
    pushStateDirCandidates(stateDir);
  }
  return candidates;
}

export function readRemoteControlSettingsFlags(env = process.env, options = {}) {
  const candidates = resolveRemoteSettingsCandidatePaths(env, options);
  if (candidates.length === 0) {
    return { remoteControlMcpEnabled: false, remoteControlAllowSwitch: false, source: 'none' };
  }
  const cacheKey = candidates.map((item) => item.filePath).join('|');
  const nowFn = typeof options?.now === 'function' ? options.now : Date.now;
  const nowMs = Number(nowFn());
  const ttlMs = options?.settingsCacheTtlMs !== undefined
    ? Math.max(0, Number(options.settingsCacheTtlMs) || 0)
    : REMOTE_SETTINGS_CACHE_TTL_MS;
  const cached = remoteControlSettingsCache.get(cacheKey);

  const existingEntries = [];
  const sigParts = [];
  for (const candidate of candidates) {
    let st = null;
    try {
      st = statSync(candidate.filePath);
    } catch {
      st = null;
    }
    if (st && st.isFile()) {
      existingEntries.push({ candidate, stat: st });
      sigParts.push(`1:${st.mtimeMs}:${st.size}`);
    } else {
      sigParts.push('0:-1:-1');
    }
  }
  const fileStatesSig = sigParts.join('|');

  if (existingEntries.length === 0) {
    if (cached && cached.exists === false && cached.fileStatesSig === fileStatesSig && ttlMs > 0 && (nowMs - cached.checkedAtMs) < ttlMs) {
      return cached.value;
    }
    const emptyVal = { remoteControlMcpEnabled: false, remoteControlAllowSwitch: false, source: 'missing' };
    if (remoteControlSettingsCache.size >= MAX_REMOTE_SETTINGS_CACHE_ENTRIES) {
      const oldestKey = remoteControlSettingsCache.keys().next().value;
      if (oldestKey !== undefined) remoteControlSettingsCache.delete(oldestKey);
    }
    remoteControlSettingsCache.set(cacheKey, {
      fileStatesSig,
      exists: false,
      checkedAtMs: nowMs,
      value: emptyVal
    });
    return emptyVal;
  }

  if (
    cached
    && cached.exists === true
    && cached.fileStatesSig === fileStatesSig
    && ttlMs > 0
    && (nowMs - cached.checkedAtMs) < ttlMs
  ) {
    return cached.value;
  }

  let resolvedMcp = false;
  let resolvedSwitch = false;
  let remoteControlMcpEnabled = false;
  let remoteControlAllowSwitch = false;
  let matchedSource = '';

  for (const { candidate } of existingEntries) {
    try {
      const text = readFileSync(candidate.filePath, 'utf8').replace(/^\uFEFF/, '').trim();
      if (!text) continue;
      const flags = extractExplicitRemoteFlagsFromSettingsObj(JSON.parse(text));
      if (!resolvedMcp && flags.hasMcpEnabled) {
        remoteControlMcpEnabled = flags.remoteControlMcpEnabled;
        resolvedMcp = true;
        if (!matchedSource) matchedSource = candidate.source;
      }
      if (!resolvedSwitch && flags.hasAllowSwitch) {
        remoteControlAllowSwitch = flags.remoteControlAllowSwitch;
        resolvedSwitch = true;
        if (!matchedSource) matchedSource = candidate.source;
      }
      if (resolvedMcp && resolvedSwitch) break;
    } catch { }
  }

  const nextVal = {
    remoteControlMcpEnabled,
    remoteControlAllowSwitch,
    source: matchedSource || existingEntries[0].candidate.source
  };
  if (remoteControlSettingsCache.size >= MAX_REMOTE_SETTINGS_CACHE_ENTRIES) {
    const oldestKey = remoteControlSettingsCache.keys().next().value;
    if (oldestKey !== undefined) remoteControlSettingsCache.delete(oldestKey);
  }
  remoteControlSettingsCache.set(cacheKey, {
    fileStatesSig,
    exists: true,
    checkedAtMs: nowMs,
    value: nextVal
  });
  return nextVal;
}

export function isRemoteControlMcpEnabled(env = process.env, argv = process.argv, options = {}) {
  const flagEnv = String(env?.AG_METER_REMOTE_MCP || '').trim().toLowerCase();
  if (flagEnv === '1' || flagEnv === 'true' || flagEnv === 'yes') return true;
  if (flagEnv === '0' || flagEnv === 'false' || flagEnv === 'no') return false;
  if (Array.isArray(argv) && argv.includes('--remote-control')) return true;
  const settingsFlags = readRemoteControlSettingsFlags(env, options);
  return settingsFlags.remoteControlMcpEnabled === true;
}

export function isRemoteSwitchAllowed(env = process.env, argv = process.argv, options = {}) {
  const flagEnv = String(env?.AG_METER_ALLOW_REMOTE_SWITCH || '').trim().toLowerCase();
  if (flagEnv === '1' || flagEnv === 'true' || flagEnv === 'yes') return true;
  if (flagEnv === '0' || flagEnv === 'false' || flagEnv === 'no') return false;
  if (Array.isArray(argv) && argv.includes('--allow-remote-switch')) return true;
  const settingsFlags = readRemoteControlSettingsFlags(env, options);
  return settingsFlags.remoteControlAllowSwitch === true;
}

const LEASE_TTL_MS = 12_000;
const MCP_READ_SINGLE_FLIGHT_WINDOW_MS = 400;
const MCP_READ_CACHE_DEFAULT_MAX_ENTRIES = 64;
const MCP_READ_ONLY_TOOLS = new Set(['get_accounts_quota', 'get_remote_switch_status']);
const SUPPORTED_PROTOCOL_VERSIONS = new Set([
  '2025-11-25',
  '2025-06-18',
  '2025-03-26',
  '2024-11-05'
]);

function stableSerializeMcpKey(value) {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableSerializeMcpKey(item)).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableSerializeMcpKey(value[k])}`).join(',')}}`;
}

function isTruthyRefreshFlag(raw) {
  return raw === true || String(raw || '').trim().toLowerCase() === 'true';
}

export function createMcpReadSingleFlightCache({
  windowMs = MCP_READ_SINGLE_FLIGHT_WINDOW_MS,
  maxEntries = MCP_READ_CACHE_DEFAULT_MAX_ENTRIES,
  now = () => Date.now()
} = {}) {
  const parsedMaxEntries = Number(maxEntries);
  const safeMaxEntries = Number.isFinite(parsedMaxEntries)
    ? Math.max(0, Math.floor(parsedMaxEntries))
    : MCP_READ_CACHE_DEFAULT_MAX_ENTRIES;
  const cache = new Map();
  const inFlight = new Map();
  let epoch = 0;
  const stats = {
    executions: 0,
    cacheHits: 0,
    coalescedHits: 0,
    invalidations: 0,
    evictions: 0
  };

  const setWithLruEviction = (key, entry) => {
    if (safeMaxEntries <= 0) return;
    if (cache.has(key)) cache.delete(key);
    cache.set(key, entry);
    while (cache.size > safeMaxEntries) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey === undefined) break;
      cache.delete(oldestKey);
      stats.evictions += 1;
    }
  };

  const run = async (key, loader, {
    ttlMs = windowMs,
    bypassCache = false,
    coalesceInFlight = true,
    shouldCache = null
  } = {}) => {
    const safeTtlMs = Math.max(0, Number(ttlMs) || 0);
    const currentNow = Number(now());

    if (!bypassCache && safeTtlMs > 0) {
      const hit = cache.get(key);
      if (hit && (currentNow - hit.at) < safeTtlMs) {
        cache.delete(key);
        cache.set(key, hit);
        stats.cacheHits += 1;
        return hit.value;
      }
      if (hit) cache.delete(key);
    }

    if (!bypassCache && coalesceInFlight) {
      const existing = inFlight.get(key);
      if (existing) {
        stats.coalescedHits += 1;
        return existing;
      }
    }

    const startEpoch = epoch;
    stats.executions += 1;
    let rawPromise;
    try {
      rawPromise = Promise.resolve(loader());
    } catch (syncErr) {
      rawPromise = Promise.reject(syncErr);
    }
    const promise = rawPromise
      .then((value) => {
        if (inFlight.get(key) === promise) inFlight.delete(key);
        const allowStore = typeof shouldCache === 'function' ? Boolean(shouldCache(value)) : true;
        if (epoch === startEpoch && safeTtlMs > 0 && allowStore) {
          setWithLruEviction(key, { at: Number(now()), value });
        }
        return value;
      }, (err) => {
        if (inFlight.get(key) === promise) inFlight.delete(key);
        throw err;
      });

    if (!bypassCache && coalesceInFlight) {
      inFlight.set(key, promise);
    }
    return promise;
  };

  const invalidate = () => {
    epoch += 1;
    cache.clear();
    inFlight.clear();
    stats.invalidations += 1;
  };

  return {
    run,
    invalidate,
    getStats: () => ({
      ...stats,
      epoch,
      maxEntries: safeMaxEntries,
      cacheSize: cache.size,
      inFlightSize: inFlight.size
    })
  };
}

const defaultMcpReadCache = createMcpReadSingleFlightCache();

export function classifyMcpEntryRequest(msg) {
  if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
    return { kind: 'passthrough', key: '' };
  }
  const method = String(msg.method || '').trim();
  const params = msg.params && typeof msg.params === 'object' ? msg.params : {};
  if (method === 'tools/call') {
    const toolName = String(params.name || '').trim();
    const args = params.arguments && typeof params.arguments === 'object' ? params.arguments : {};
    if (MCP_READ_ONLY_TOOLS.has(toolName)) {
      const key = `tools/call:${toolName}:${stableSerializeMcpKey(args)}`;
      if (isTruthyRefreshFlag(args.refresh)) {
        return { kind: 'read_bypass', key };
      }
      return { kind: 'read', key };
    }
    return { kind: 'write', key: `tools/call:${toolName}` };
  }
  if (method === 'resources/read') {
    const uri = String(params.uri || '').trim();
    return { kind: 'read', key: `resources/read:${uri}` };
  }
  if (method === 'prompts/get') {
    const promptName = String(params.name || '').trim();
    const args = params.arguments && typeof params.arguments === 'object' ? params.arguments : {};
    const key = `prompts/get:${promptName}:${stableSerializeMcpKey(args)}`;
    if (isTruthyRefreshFlag(args.refresh)) {
      return { kind: 'read_bypass', key };
    }
    return { kind: 'read', key };
  }
  return { kind: 'passthrough', key: '' };
}

function bindJsonRpcResponseId(resp, reqMsg) {
  if (!resp || typeof resp !== 'object') return resp;
  const hasId = reqMsg && reqMsg.id !== undefined && reqMsg.id !== null;
  if (!hasId) return null;
  if (resp.id === reqMsg.id) return resp;
  return { ...resp, id: reqMsg.id };
}

export function isProcessAlive(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

export function isSidecarLeaseActive({ leasePath = '', nowMs = Date.now(), isAliveFn = isProcessAlive } = {}) {
  const targetPath = leasePath || join(getStateDir(), '.sidecar-lease.json');
  try {
    if (!existsSync(targetPath)) return false;
    const data = JSON.parse(readFileSync(targetPath, 'utf8'));
    if (!data || data.role !== 'sidecar') return false;
    const pid = Number(data.pid || 0);
    if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) return false;
    const age = nowMs - Number(data.updatedAtMs || 0);
    if (!(age >= 0 && age < LEASE_TTL_MS)) return false;
    return Boolean(isAliveFn(pid));
  } catch {
    return false;
  }
}

const VALID_LOG_LEVELS = new Set(['debug', 'info', 'notice', 'warning', 'error', 'critical', 'alert', 'emergency']);

function scrubEntryErrorToken(text) {
  return String(text || '')
    .replace(/\b(?:ya29\.[A-Za-z0-9._-]{8,}|1\/\/[A-Za-z0-9._-]{8,}|GOCSPX-[A-Za-z0-9._-]{6,}|sk-[A-Za-z0-9_-]{10,}|Bearer\s+[A-Za-z0-9._-]{8,})\b/gi, '[REDACTED]')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[REDACTED_EMAIL]')
    .slice(0, 120);
}

export function handleMcpJsonRpcMessage(msg, options = {}) {
  if (Array.isArray(msg)) {
    if (msg.length === 0) {
      return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request: empty batch' } };
    }
    if (msg.length > 50) {
      return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request: batch size exceeds limit (50)' } };
    }
    const out = [];
    for (const item of msg) {
      const r = handleMcpJsonRpcMessage(item, options);
      if (r) out.push(r);
    }
    return out.length ? out : null;
  }
  if (!msg || typeof msg !== 'object') return null;
  const { id, method, params } = msg;
  const hasId = id !== undefined && id !== null;

  if (method === 'initialize') {
    const requested = typeof params?.protocolVersion === 'string' ? params.protocolVersion : '';
    const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.has(requested) ? requested : '2025-03-26';
    const capabilities = options?.enableRemoteControl === true
      ? { tools: {}, resources: {}, prompts: {} }
      : { tools: {} };
    return hasId ? {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion,
        capabilities,
        serverInfo: {
          name: 'context-meter-host',
          version: PROJECT_VERSION
        }
      }
    } : null;
  }

  if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
    return null;
  }

  if (method === 'ping') {
    return hasId ? { jsonrpc: '2.0', id, result: {} } : null;
  }

  if (method === 'logging/setLevel') {
    const lvl = typeof params?.level === 'string' ? params.level.trim().toLowerCase() : '';
    if (!VALID_LOG_LEVELS.has(lvl)) {
      return hasId ? { jsonrpc: '2.0', id, error: { code: -32602, message: 'Invalid params: unsupported logging level' } } : null;
    }
    return hasId ? { jsonrpc: '2.0', id, result: {} } : null;
  }

  if (method === 'tools/list') {
    return hasId ? { jsonrpc: '2.0', id, result: { tools: [] } } : null;
  }

  if (method === 'resources/list') {
    return hasId ? { jsonrpc: '2.0', id, result: { resources: [] } } : null;
  }

  if (method === 'resources/templates/list') {
    return hasId ? { jsonrpc: '2.0', id, result: { resourceTemplates: [] } } : null;
  }

  if (method === 'prompts/list') {
    return hasId ? { jsonrpc: '2.0', id, result: { prompts: [] } } : null;
  }

  if (hasId) {
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${scrubEntryErrorToken(method)}` }
    };
  }
  return null;
}

export async function dispatchMcpEntryMessage(msg, options = {}) {
  const remoteEnabled = typeof options.enableRemoteControl === 'boolean'
    ? options.enableRemoteControl
    : isRemoteControlMcpEnabled(options.env, options.argv, options);
  if (remoteEnabled) {
    const remoteMod = options.remoteMcpModule || loadRemoteMcpModule();
    if (remoteMod && typeof remoteMod.handleMcpJsonRpcMessage === 'function') {
      const allowRemoteSwitch = typeof options.allowRemoteSwitch === 'boolean'
        ? options.allowRemoteSwitch
        : isRemoteSwitchAllowed(options.env, options.argv, options);
      const readCache = options.readCache || defaultMcpReadCache;
      const ttlMs = options.singleFlightWindowMs !== undefined
        ? Math.max(0, Number(options.singleFlightWindowMs) || 0)
        : MCP_READ_SINGLE_FLIGHT_WINDOW_MS;
      const resolvedStateDir = resolveRemoteSettingsStateDir(options.env, options) || '';
      const rpcOptions = {
        ...options,
        ...(resolvedStateDir ? { stateDir: resolvedStateDir } : {}),
        allowRemoteSwitch
      };

      if (Array.isArray(msg)) {
        if (msg.length === 0 || msg.length > 50) {
          return remoteMod.handleMcpJsonRpcMessage(msg, rpcOptions);
        }
        const hasWrite = msg.some((item) => classifyMcpEntryRequest(item).kind === 'write');
        if (hasWrite) {
          const out = [];
          for (const item of msg) {
            const r = await dispatchMcpEntryMessage(item, { ...options, readCache, allowRemoteSwitch });
            if (r) out.push(r);
          }
          return out.length ? out : null;
        }
        const results = await Promise.all(
          msg.map((item) => dispatchMcpEntryMessage(item, { ...options, readCache, allowRemoteSwitch }))
        );
        const filtered = results.filter(Boolean);
        return filtered.length ? filtered : null;
      }

      const cls = classifyMcpEntryRequest(msg);
      if (cls.kind === 'read' && cls.key) {
        const scopeSuffix = `${allowRemoteSwitch ? ':sw1' : ':sw0'}${resolvedStateDir ? `:${resolvedStateDir}` : ''}`;
        const baseResp = await readCache.run(
          `${cls.key}${scopeSuffix}`,
          () => remoteMod.handleMcpJsonRpcMessage(msg, rpcOptions),
          {
            ttlMs,
            bypassCache: false,
            coalesceInFlight: true,
            shouldCache: (val) => Boolean(val && typeof val === 'object' && !val.error)
          }
        );
        return bindJsonRpcResponseId(baseResp, msg);
      }
      if (cls.kind === 'write') {
        readCache.invalidate();
        try {
          return await remoteMod.handleMcpJsonRpcMessage(msg, rpcOptions);
        } finally {
          readCache.invalidate();
        }
      }
      return await remoteMod.handleMcpJsonRpcMessage(msg, rpcOptions);
    }
    return handleMcpJsonRpcMessage(msg, { enableRemoteControl: true });
  }
  return handleMcpJsonRpcMessage(msg, { enableRemoteControl: false });
}

export function createMcpEntryTransport(options = {}) {
  const input = options.input || process.stdin;
  const output = options.output || process.stdout;
  const explicitRemoteToggle = typeof options.enableRemoteControl === 'boolean'
    ? options.enableRemoteControl
    : null;
  const transportReadCache = options.readCache || createMcpReadSingleFlightCache({
    windowMs: options.singleFlightWindowMs !== undefined
      ? Math.max(0, Number(options.singleFlightWindowMs) || 0)
      : MCP_READ_SINGLE_FLIGHT_WINDOW_MS,
    ...(options.readCacheMaxEntries !== undefined ? { maxEntries: options.readCacheMaxEntries } : {})
  });
  let lastDynamicRemoteEnabled = null;
  const resolveCurrentRemoteEnabled = () => {
    const enabled = explicitRemoteToggle !== null
      ? explicitRemoteToggle
      : isRemoteControlMcpEnabled(options.env, options.argv, options);
    if (lastDynamicRemoteEnabled !== null && lastDynamicRemoteEnabled !== enabled) {
      transportReadCache.invalidate();
    }
    lastDynamicRemoteEnabled = enabled;
    return enabled;
  };
  const dispatchOpts = {
    ...options,
    readCache: transportReadCache
  };

  const maxFrameBytes = Math.max(4096, Number(options.maxFrameBytes) || 1024 * 1024);
  const maxBufferBytes = maxFrameBytes + 4096;
  let buffer = Buffer.alloc(0);
  let discardRemainingBytes = 0;
  let detectedFraming = 'ndjson';
  let closed = false;
  const pendingTasks = new Set();
  let writeBarrier = Promise.resolve();
  const isWritePayload = (payload) => {
    if (Array.isArray(payload)) {
      return payload.some((item) => classifyMcpEntryRequest(item).kind === 'write');
    }
    return classifyMcpEntryRequest(payload).kind === 'write';
  };
  const writeMsg = (obj, mode = detectedFraming) => {
    if (closed || !obj) return;
    try {
      const json = JSON.stringify(obj);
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
  const buildInternalErrorResponse = (msg, err) => {
    const errMessage = `Internal error: ${scrubEntryErrorToken(err?.message || err)}`;
    if (Array.isArray(msg)) {
      const out = [];
      for (const item of msg) {
        if (item && typeof item === 'object' && !Array.isArray(item) && item.id !== undefined && item.id !== null) {
          out.push({
            jsonrpc: '2.0',
            id: item.id,
            error: { code: -32603, message: errMessage }
          });
        }
      }
      return out.length > 0 ? out : null;
    }
    if (msg && typeof msg === 'object' && msg.id !== undefined && msg.id !== null) {
      return {
        jsonrpc: '2.0',
        id: msg.id,
        error: { code: -32603, message: errMessage }
      };
    }
    return null;
  };
  const isPartialContentHeaderPrefix = (text) => {
    if (!text || /[:\r\n]/.test(text)) return false;
    const lower = text.toLowerCase();
    if (lower.startsWith('content-')) return true;
    const trimmedRight = lower.replace(/[ \t]+$/, '');
    if (trimmedRight === 'content-length' || trimmedRight === 'content-type') return true;
    return 'content-length'.startsWith(lower) || 'content-type'.startsWith(lower);
  };
  const processRawJson = (rawText, mode) => {
    const line = String(rawText || '').replace(/^\uFEFF/, '').trim();
    if (!line) return;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      writeMsg({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error' }
      }, mode);
      return;
    }
    const remoteEnabled = resolveCurrentRemoteEnabled();
    if (!remoteEnabled && pendingTasks.size === 0) {
      try {
        writeMsg(handleMcpJsonRpcMessage(msg, { enableRemoteControl: false }), mode);
      } catch (err) {
        const errResp = buildInternalErrorResponse(msg, err);
        if (errResp) writeMsg(errResp, mode);
      }
      return;
    }
    const writeOp = remoteEnabled ? isWritePayload(msg) : false;
    const prevWrite = writeBarrier;
    const prevAll = (writeOp || !remoteEnabled) ? Array.from(pendingTasks) : null;
    const runTask = async () => {
      await prevWrite.catch(() => { });
      if (prevAll && prevAll.length > 0) {
        await Promise.allSettled(prevAll);
      }
      if (closed) return;
      try {
        const resp = remoteEnabled
          ? await dispatchMcpEntryMessage(msg, { ...dispatchOpts, enableRemoteControl: true })
          : handleMcpJsonRpcMessage(msg, { enableRemoteControl: false });
        if (!closed && resp) writeMsg(resp, mode);
      } catch (err) {
        if (!closed) {
          const errResp = buildInternalErrorResponse(msg, err);
          if (errResp) writeMsg(errResp, mode);
        }
      }
    };
    const task = runTask().finally(() => {
      pendingTasks.delete(task);
    });
    pendingTasks.add(task);
    if (writeOp) {
      writeBarrier = task.catch(() => { });
    }
  };
  const findHeaderSep = (buf) => {
    const crlf = buf.indexOf('\r\n\r\n');
    const lf = buf.indexOf('\n\n');
    if (crlf !== -1 && (lf === -1 || crlf < lf)) return { idx: crlf, len: 4 };
    if (lf !== -1) return { idx: lf, len: 2 };
    return { idx: -1, len: 0 };
  };
  const drainBuffer = () => {
    while (!closed && buffer.length > 0) {
      if (discardRemainingBytes > 0) {
        if (buffer.length <= discardRemainingBytes) {
          discardRemainingBytes -= buffer.length;
          buffer = Buffer.alloc(0);
          break;
        }
        buffer = buffer.subarray(discardRemainingBytes);
        discardRemainingBytes = 0;
        continue;
      }
      if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
        buffer = buffer.subarray(3);
      }
      let lead = 0;
      while (lead < buffer.length && (buffer[lead] === 0x0d || buffer[lead] === 0x0a)) lead += 1;
      if (lead > 0) buffer = buffer.subarray(lead);
      if (buffer.length === 0) break;

      const headSlice = buffer.subarray(0, Math.min(64, buffer.length)).toString('ascii');
      if (/^(Content-Length|Content-Type)\s*:/i.test(headSlice)) {
        const sep = findHeaderSep(buffer);
        if (sep.idx === -1) {
          if (buffer.length > maxBufferBytes) {
            buffer = Buffer.alloc(0);
            writeMsg({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Payload exceeds maximum frame size' } }, 'content-length');
          }
          break;
        }
        const headerText = buffer.subarray(0, sep.idx).toString('ascii');
        let parsedLen = null;
        let headerInvalid = false;
        for (const hLine of headerText.split(/\r?\n/)) {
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
          writeMsg({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Content-Length header' } }, 'content-length');
          break;
        }
        if (bodyLen > maxFrameBytes) {
          const bodyStart = sep.idx + sep.len;
          const availableBodyBytes = Math.max(0, buffer.length - bodyStart);
          if (availableBodyBytes >= bodyLen) {
            buffer = buffer.subarray(bodyStart + bodyLen);
          } else {
            discardRemainingBytes = bodyLen - availableBodyBytes;
            buffer = Buffer.alloc(0);
          }
          detectedFraming = 'content-length';
          writeMsg({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Payload exceeds maximum frame size' } }, 'content-length');
          continue;
        }
        const totalLen = sep.idx + sep.len + bodyLen;
        if (buffer.length < totalLen) break;
        const bodyText = buffer.subarray(sep.idx + sep.len, totalLen).toString('utf8');
        buffer = buffer.subarray(totalLen);
        detectedFraming = 'content-length';
        processRawJson(bodyText, 'content-length');
        continue;
      }

      const hasHeaderDelim = buffer.indexOf(0x3a) !== -1 || buffer.indexOf(0x0d) !== -1 || buffer.indexOf(0x0a) !== -1;
      if (!hasHeaderDelim && isPartialContentHeaderPrefix(headSlice)) {
        if (buffer.length > maxBufferBytes) {
          buffer = Buffer.alloc(0);
          writeMsg({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Payload exceeds maximum frame size' } }, 'content-length');
        }
        break;
      }

      const nlIdx = buffer.indexOf(0x0a);
      if (nlIdx === -1) {
        if (buffer.length > maxFrameBytes) {
          buffer = Buffer.alloc(0);
          writeMsg({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Payload exceeds maximum frame size' } }, 'ndjson');
        }
        break;
      }
      if (nlIdx > maxFrameBytes) {
        buffer = buffer.subarray(nlIdx + 1);
        writeMsg({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Payload exceeds maximum frame size' } }, 'ndjson');
        continue;
      }
      const lineText = buffer.subarray(0, nlIdx).toString('utf8');
      buffer = buffer.subarray(nlIdx + 1);
      detectedFraming = 'ndjson';
      processRawJson(lineText, 'ndjson');
    }
  };
  const onData = (chunk) => {
    if (closed) return;
    let bufChunk = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
    if (discardRemainingBytes > 0) {
      if (bufChunk.length <= discardRemainingBytes) {
        discardRemainingBytes -= bufChunk.length;
        return;
      }
      bufChunk = bufChunk.subarray(discardRemainingBytes);
      discardRemainingBytes = 0;
    }
    buffer = buffer.length ? Buffer.concat([buffer, bufChunk]) : bufChunk;
    drainBuffer();
  };
  const onEnd = () => {
    if (closed) return;
    if (discardRemainingBytes > 0) {
      discardRemainingBytes = 0;
      buffer = Buffer.alloc(0);
      return;
    }
    if (buffer.length === 0) return;
    if (buffer.length > maxFrameBytes) {
      buffer = Buffer.alloc(0);
      writeMsg({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Payload exceeds maximum frame size' } }, detectedFraming);
      return;
    }
    const rem = buffer.toString('utf8').replace(/^\uFEFF/, '').trim();
    buffer = Buffer.alloc(0);
    if (rem && !/^(Content-Length|Content-Type)\s*:/i.test(rem) && !isPartialContentHeaderPrefix(rem)) {
      processRawJson(rem, detectedFraming);
    }
  };
  const onError = () => {
    closed = true;
    discardRemainingBytes = 0;
    buffer = Buffer.alloc(0);
  };
  input.on('data', onData);
  input.on?.('end', onEnd);
  input.on?.('error', onError);
  output.on?.('error', onError);
  return {
    flush: async () => {
      while (pendingTasks.size > 0) {
        await Promise.allSettled(Array.from(pendingTasks));
      }
    },
    getReadCacheStats: () => transportReadCache.getStats(),
    invalidateReadCache: () => transportReadCache.invalidate(),
    destroy() {
      closed = true;
      discardRemainingBytes = 0;
      buffer = Buffer.alloc(0);
      transportReadCache.invalidate();
      try { input.off?.('data', onData); } catch { }
      try { input.off?.('end', onEnd); } catch { }
      try { input.off?.('error', onError); } catch { }
      try { output.off?.('error', onError); } catch { }
    }
  };
}

export function bindMcpEntryLifecycle({
  proc = process,
  input = process.stdin,
  output = process.stdout,
  transport = null,
  flushTimeoutMs = 3000,
  exit = (code) => process.exit(code)
} = {}) {
  let exiting = false;
  let guardTimer = null;
  let disposed = false;

  const cleanupListeners = () => {
    if (disposed) return;
    disposed = true;
    try { input?.off?.('end', gracefulExitAfterFlush); } catch { }
    try { input?.off?.('close', gracefulExitAfterFlush); } catch { }
    try { output?.off?.('error', finishExit); } catch { }
    try { proc?.off?.('SIGTERM', finishExit); } catch { }
    try { proc?.off?.('SIGINT', finishExit); } catch { }
    try { proc?.off?.('SIGHUP', finishExit); } catch { }
    try { proc?.off?.('disconnect', finishExit); } catch { }
  };

  const finishExit = () => {
    if (exiting) return;
    exiting = true;
    if (guardTimer) {
      clearTimeout(guardTimer);
      guardTimer = null;
    }
    cleanupListeners();
    try { transport?.destroy?.(); } catch { }
    exit(0);
  };

  const gracefulExitAfterFlush = () => {
    if (exiting || guardTimer) return;
    const waitMs = Math.max(20, Number(flushTimeoutMs) || 3000);
    guardTimer = setTimeout(finishExit, waitMs);
    if (typeof guardTimer.unref === 'function') guardTimer.unref();
    Promise.resolve(transport ? transport.flush?.() : null)
      .catch(() => { })
      .finally(() => {
        if (guardTimer) {
          clearTimeout(guardTimer);
          guardTimer = null;
        }
        finishExit();
      });
  };

  input?.on?.('end', gracefulExitAfterFlush);
  input?.on?.('close', gracefulExitAfterFlush);
  output?.on?.('error', finishExit);
  proc?.once?.('SIGTERM', finishExit);
  proc?.once?.('SIGINT', finishExit);
  if (process.platform !== 'win32') {
    proc?.once?.('SIGHUP', finishExit);
  }
  proc?.once?.('disconnect', finishExit);

  return {
    finishExit,
    gracefulExitAfterFlush,
    isExiting: () => exiting,
    dispose() {
      if (guardTimer) {
        clearTimeout(guardTimer);
        guardTimer = null;
      }
      cleanupListeners();
    }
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
  const transport = createMcpEntryTransport({
    input: process.stdin,
    output: process.stdout,
    env: process.env,
    argv: process.argv
  });
  bindMcpEntryLifecycle({
    proc: process,
    input: process.stdin,
    output: process.stdout,
    transport,
    flushTimeoutMs: 3000,
    exit: (code) => process.exit(code)
  });
}
