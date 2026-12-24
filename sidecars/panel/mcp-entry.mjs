#!/usr/bin/env node
/**
 * 轻量 MCP Stdio 保活与可选 Remote Control 桥接入口 (sidecars/panel/mcp-entry.mjs)
 * 职责：
 * 1. 默认保活模式：`tools/list` 返回空数组 `[]`，不向模型暴露工具定义；
 * 2. 显式开启 Remote Control 模式（`AG_METER_REMOTE_MCP=1` 或 `--remote-control`）：
 *    自动桥接至 `lib/meter-mcp.js`，提供脱敏多账号配额查询、MCP App 面板与受控切号联动（默认仍 100% 只读）；
 * 3. 当用户在 Customizations 中关闭插件开关导致 `stdin` 结束或管道断开时，及时退出并释放资源。
 */

import { existsSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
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

/**
 * 清空 settings.json 的 Remote Control 开关缓存（主要用于测试或强制热刷新）。
 */
export function clearRemoteControlSettingsCache() {
  remoteControlSettingsCache.clear();
}

function isRunningInTestMode(env = process.env) {
  return String(env?.AG_METER_TEST_MODE || process.env.AG_METER_TEST_MODE || '').trim() === '1'
    || Boolean(env?.NODE_TEST_CONTEXT || process.env.NODE_TEST_CONTEXT);
}

/**
 * 解析用于读取 settings.json 的 stateDir。
 * 在测试态下仅当显式传入 options.stateDir 或 env.AG_METER_STATE_DIR 时读取，
 * 避免误读宿主本机真实用户目录中的 settings.json 污染默认保活单测。
 */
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

function extractRemoteFlagsFromSettingsObj(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { remoteControlMcpEnabled: false, remoteControlAllowSwitch: false };
  }
  const uiPrefs = (raw.uiPreferences && typeof raw.uiPreferences === 'object' && !Array.isArray(raw.uiPreferences))
    ? raw.uiPreferences
    : {};
  const mcpEnabled = typeof raw.remoteControlMcpEnabled === 'boolean'
    ? raw.remoteControlMcpEnabled
    : uiPrefs.remoteControlMcpEnabled === true;
  const allowSwitch = typeof raw.remoteControlAllowSwitch === 'boolean'
    ? raw.remoteControlAllowSwitch
    : uiPrefs.remoteControlAllowSwitch === true;
  return {
    remoteControlMcpEnabled: mcpEnabled === true,
    remoteControlAllowSwitch: allowSwitch === true
  };
}

/**
 * 读取 stateDir/settings.json 中的 Remote Control MCP 开关配置。
 * 使用基于 mtimeMs / size 与 2000ms TTL 的轻量缓存，既避免高频 I/O 抖动，
 * 又能确保用户切换开关改写文件后立即感知生效。
 */
export function readRemoteControlSettingsFlags(env = process.env, options = {}) {
  const stateDir = resolveRemoteSettingsStateDir(env, options);
  if (!stateDir) {
    return { remoteControlMcpEnabled: false, remoteControlAllowSwitch: false, source: 'none' };
  }
  const customPlanPath = join(stateDir, 'custom_plan_v1.json');
  const legacySettingsPath = join(stateDir, 'settings.json');
  const settingsPath = existsSync(customPlanPath) ? customPlanPath : legacySettingsPath;
  const sourceLabel = settingsPath === customPlanPath ? 'custom_plan_v1.json' : 'settings.json';
  const nowFn = typeof options?.now === 'function' ? options.now : Date.now;
  const nowMs = Number(nowFn());
  const ttlMs = options?.settingsCacheTtlMs !== undefined
    ? Math.max(0, Number(options.settingsCacheTtlMs) || 0)
    : REMOTE_SETTINGS_CACHE_TTL_MS;
  const cached = remoteControlSettingsCache.get(stateDir);

  let st = null;
  try {
    st = statSync(settingsPath);
  } catch {
    st = null;
  }

  if (!st || !st.isFile()) {
    if (cached && cached.exists === false && ttlMs > 0 && (nowMs - cached.checkedAtMs) < ttlMs) {
      return cached.value;
    }
    const emptyVal = { remoteControlMcpEnabled: false, remoteControlAllowSwitch: false, source: 'missing' };
    if (remoteControlSettingsCache.size >= MAX_REMOTE_SETTINGS_CACHE_ENTRIES) {
      const oldestKey = remoteControlSettingsCache.keys().next().value;
      if (oldestKey !== undefined) remoteControlSettingsCache.delete(oldestKey);
    }
    remoteControlSettingsCache.set(stateDir, {
      filePath: settingsPath,
      exists: false,
      mtimeMs: -1,
      size: -1,
      checkedAtMs: nowMs,
      value: emptyVal
    });
    return emptyVal;
  }

  if (
    cached
    && cached.exists === true
    && cached.filePath === settingsPath
    && cached.mtimeMs === st.mtimeMs
    && cached.size === st.size
    && ttlMs > 0
    && (nowMs - cached.checkedAtMs) < ttlMs
  ) {
    return cached.value;
  }

  let parsedFlags = { remoteControlMcpEnabled: false, remoteControlAllowSwitch: false };
  try {
    const text = readFileSync(settingsPath, 'utf8').replace(/^\uFEFF/, '').trim();
    if (text) {
      parsedFlags = extractRemoteFlagsFromSettingsObj(JSON.parse(text));
    }
  } catch {
    parsedFlags = { remoteControlMcpEnabled: false, remoteControlAllowSwitch: false };
  }

  const nextVal = { ...parsedFlags, source: sourceLabel };
  if (remoteControlSettingsCache.size >= MAX_REMOTE_SETTINGS_CACHE_ENTRIES) {
    const oldestKey = remoteControlSettingsCache.keys().next().value;
    if (oldestKey !== undefined) remoteControlSettingsCache.delete(oldestKey);
  }
  remoteControlSettingsCache.set(stateDir, {
    filePath: settingsPath,
    exists: true,
    mtimeMs: st.mtimeMs,
    size: st.size,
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

/**
 * MCP 只读短窗 Single-Flight 缓存：合并并发到达的相同只读 RPC 查询，写操作绝不合并并即时失效。
 */
export function createMcpReadSingleFlightCache({
  windowMs = MCP_READ_SINGLE_FLIGHT_WINDOW_MS,
  now = () => Date.now()
} = {}) {
  const cache = new Map();
  const inFlight = new Map();
  let epoch = 0;
  const stats = {
    executions: 0,
    cacheHits: 0,
    coalescedHits: 0,
    invalidations: 0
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
          cache.set(key, { at: Number(now()), value });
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

/**
 * 统一入口消息调度：默认保活模式返回零工具；显式开启 enableRemoteControl 时桥接至 meter-mcp.js，
 * 并对只读查询启用短窗 Single-Flight 合并（写操作不合并且写后即时失效）。
 */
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

/**
 * 创建可测试的 MCP Entry Stdio 运行时（支持 NDJSON 与 Content-Length 双帧；
 * 默认保活零工具；动态感知 settings.json / 环境变量 / CLI 标志，开启 Remote Control 时
 * 经 dispatchMcpEntryMessage 桥接并启用只读 Single-Flight 合并，关闭后即时恢复零工具保活）。
 */
export function createMcpEntryTransport(options = {}) {
  const input = options.input || process.stdin;
  const output = options.output || process.stdout;
  const explicitRemoteToggle = typeof options.enableRemoteControl === 'boolean'
    ? options.enableRemoteControl
    : null;
  const transportReadCache = options.readCache || createMcpReadSingleFlightCache({
    windowMs: options.singleFlightWindowMs !== undefined
      ? Math.max(0, Number(options.singleFlightWindowMs) || 0)
      : MCP_READ_SINGLE_FLIGHT_WINDOW_MS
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
      writeMsg(handleMcpJsonRpcMessage(msg, { enableRemoteControl: false }), mode);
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
        if (!closed && msg && typeof msg === 'object' && msg.id !== undefined && msg.id !== null) {
          writeMsg({
            jsonrpc: '2.0',
            id: msg.id,
            error: { code: -32603, message: `Internal error: ${scrubEntryErrorToken(err?.message || err)}` }
          }, mode);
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
          if (parsedLen !== null && parsedLen !== val) {
            headerInvalid = true;
            break;
          }
          parsedLen = val;
        }
        const bodyLen = (!headerInvalid && parsedLen !== null) ? parsedLen : -1;
        if (!Number.isFinite(bodyLen) || bodyLen < 0 || bodyLen > maxFrameBytes) {
          buffer = Buffer.alloc(0);
          writeMsg({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Content-Length header' } }, 'content-length');
          break;
        }
        const totalLen = sep.idx + sep.len + bodyLen;
        if (buffer.length < totalLen) break;
        const bodyText = buffer.subarray(sep.idx + sep.len, totalLen).toString('utf8');
        buffer = buffer.subarray(totalLen);
        detectedFraming = 'content-length';
        processRawJson(bodyText, 'content-length');
        continue;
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
    const bufChunk = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
    buffer = buffer.length ? Buffer.concat([buffer, bufChunk]) : bufChunk;
    drainBuffer();
  };
  const onEnd = () => {
    if (closed || buffer.length === 0) return;
    if (buffer.length > maxFrameBytes) {
      buffer = Buffer.alloc(0);
      writeMsg({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Payload exceeds maximum frame size' } }, detectedFraming);
      return;
    }
    const rem = buffer.toString('utf8').replace(/^\uFEFF/, '').trim();
    buffer = Buffer.alloc(0);
    if (rem && !/^(Content-Length|Content-Type)\s*:/i.test(rem)) {
      processRawJson(rem, detectedFraming);
    }
  };
  const onError = () => {
    closed = true;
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
      buffer = Buffer.alloc(0);
      transportReadCache.invalidate();
      try { input.off?.('data', onData); } catch { }
      try { input.off?.('end', onEnd); } catch { }
      try { input.off?.('error', onError); } catch { }
      try { output.off?.('error', onError); } catch { }
    }
  };
}

/**
 * 统一绑定 MCP Entry 进程生命周期信号与 stdin/stdout 断开回收，防止残留定时器或孤儿进程。
 */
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
