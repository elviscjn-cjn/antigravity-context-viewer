#!/usr/bin/env node
/**
 * Antigravity Sidecar 插件主入口 (sidecars/panel/main.mjs)
 * 职责：
 * 1. 运行在 Antigravity 2.x Sidecar 运行时内（`sidecar_sdk`），提供 `/` (AUX_PANE) 与 `/full` (SIDEBAR) 面板；
 * 2. 同进程内嵌启动 `live-host` 回环桥接与主窗口 CDP 注入协调器，为主窗口与 Remote SSH 窗口注入界面与 20 语种翻译；
 * 3. 管理快捷方式调试端口与代理启动参数，并驱动 `SetCloudCodeURL` 本地上下文反代；
 * 4. 在插件关闭（收到 SIGTERM/SIGINT）或切回「仅侧栏」时，卸载主窗口注入 DOM 并还原上游状态。
 */

import crypto from 'node:crypto';
import net from 'node:net';
import { createRequire } from 'node:module';
import { existsSync, fstatSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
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

const { getStateDir, isIsolatedTestPath } = require(resolvePluginModule('asar-engine.js'));
const { PROJECT_VERSION, loadModulesConfig } = require(resolvePluginModule('modules-config.js'));
const { getHostGuardOverview, disableHostGuard } = require(resolvePluginModule('host-guard.js'));
const { getPluginSettings, savePluginSettings } = require(resolvePluginModule('meter-collector.js'));
const {
  startEmbeddedLiveHost,
  inspectLiveCdpState,
  filterOwnedCdpPages,
  reinjectMissingCdpPagesIfNeeded,
  isExternalOpenBlockedInTestMode
} = require(resolvePluginModule('live-host.js'));
const {
  injectRuntimeI18nIntoTargets,
  probeRuntimeI18nTargets,
  resolveRuntimeChineseConfig,
  buildConfigSignature,
  isAllowedPluginIframeUrl,
  sanitizeTargetUrl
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

const LEASE_FILENAME = '.sidecar-lease.json';
const POLL_INTERVAL_MS = 2500;
const POLL_IDLE_INTERVAL_MS = 30000;
const LEASE_HEARTBEAT_MS = 10000;
const SNAPSHOT_TTL_FAST_MS = 15000;
const SNAPSHOT_TTL_MEDIUM_MS = 30000;
const SNAPSHOT_TTL_SLOW_MS = 60000;
const READ_SINGLE_FLIGHT_WINDOW_MS = 350;
const HOST_LIVENESS_INTERVAL_MS = 4000;
const HOST_LIVENESS_MAX_MISSES = 4;
const HOST_LIVENESS_PROBE_TIMEOUT_MS = 1500;
const STANDALONE_MAX_BODY_BYTES = 1024 * 1024;
const SIDECAR_READ_ONLY_INVOKE_ROUTES = new Set([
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
  '/session-search-query'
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
  '/open-external',
  '/session-batch-action',
  '/session-storage-stats',
  '/session-storage-reclaim',
  '/session-search-query',
  '/session-tags-action',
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
  '/host-install-path'
]);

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

export function resolveSidecarLanguageBundle(settingsObj) {
  const raw = String(
    settingsObj?.panelLanguage ||
    settingsObj?.uiPreferences?.panelLanguage ||
    'zh-CN'
  ).trim() || 'zh-CN';
  const dicts = loadSidecarI18nDicts();
  const lowRaw = raw.toLowerCase().replace(/_/g, '-');
  const lang = Object.prototype.hasOwnProperty.call(dicts, raw)
    ? raw
    : (lowRaw.startsWith('zh-tw') || lowRaw.startsWith('zh-hk')
      ? 'zh-TW'
      : (lowRaw.startsWith('zh')
        ? 'zh-CN'
        : ((lowRaw === 'nb' || lowRaw.startsWith('nb-') || lowRaw === 'no' || lowRaw.startsWith('no-')) && dicts['nb-NO']
          ? 'nb-NO'
          : (lowRaw.startsWith('pt') && dicts['pt-BR']
            ? 'pt-BR'
            : (dicts[raw.split('-')[0]] ? raw.split('-')[0] : 'en')))));
  const baseEn = dicts.en || {};
  const target = dicts[lang] || baseEn;
  return {
    panelLanguage: lang,
    isRtl: lang === 'ar',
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

/**
 * 解析客户端注入的 ANTIGRAVITY_LS_ADDRESS，仅接受本机回环地址与合法端口。
 */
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

/**
 * 使用轻量 TCP 建连判断所属客户端本地服务是否仍在监听（三平台统一行为）。
 */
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

/**
 * 监控所属客户端存活状态：连续多次确认不可达才触发退出，避免单次抖动或系统休眠恢复误退出。
 */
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
      // 检测系统休眠/挂起后的时钟跳变，清零挂起前计数以留出客户端恢复窗口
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

function writeSidecarLease(extra = {}, stateDirOverride = null) {
  try {
    const p = resolveSidecarLeasePath(stateDirOverride);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, JSON.stringify({
      pid: process.pid,
      role: 'sidecar',
      version: PROJECT_VERSION,
      pluginRoot: PLUGIN_ROOT,
      updatedAtMs: Date.now(),
      ...extra
    }, null, 2), 'utf8');
  } catch { }
}

/**
 * 退出时仅删除本进程实例写入的租约文件，避免误删其他活跃进程的新租约。
 */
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

function stableSerializeReadKey(value) {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableSerializeReadKey(item)).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableSerializeReadKey(value[k])}`).join(',')}}`;
}

/**
 * 短窗口只读 Single-Flight 合并缓存：
 * 1. 同一键的并发只读请求复用单个在途 Promise，避免并发轮询重复读盘与重复 RPC；
 * 2. 写操作不合并且调用 invalidate() 递增代次（epoch），彻底防止写前发起的慢读回填陈旧缓存；
 * 3. 异常结果不写入短窗缓存，避免瞬时故障锁死后续重试。
 */
export function createSingleFlightReadCache({
  defaultWindowMs = READ_SINGLE_FLIGHT_WINDOW_MS,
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
    ttlMs = defaultWindowMs,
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

/**
 * 判断标准输入是否来自父进程管道/套接字（排除交互 TTY、普通文件与 NUL / /dev/null 字符设备）。
 */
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

/**
 * 统一绑定 Sidecar 退出信号（SIGINT/SIGTERM/SIGHUP/IPC disconnect）与父进程 stdin 关闭事件，
 * 并返回幂等 dispose() 用于清理监听器，杜绝孤儿残留与监听器泄漏。
 */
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

/**
 * 统一退出协调器：先启动强制退出计时器，再执行 shutdown，防止清理卡死导致后台进程残留。
 */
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

/**
 * 启动期自动检测并清理与官方原生插件冲突的旧版外置宿主守护、登录自启与失效会话锁，
 * 避免双后台 CDP 抢注覆盖窗口 Token 导致 403 Forbidden。
 */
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
  const overview = getHostGuardOverview({
    stateDir,
    platform,
    isNativePlugin: true,
    ...(options.homeDir ? { homeDir: options.homeDir } : {}),
    ...(typeof options.autostartExec === 'function' ? { exec: options.autostartExec } : {}),
    ...(typeof options._execFileSync === 'function' ? { _execFileSync: options._execFileSync } : {})
  });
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
    const port = Number(sessionInfo?.port || 0);
    const token = typeof sessionInfo?.token === 'string' ? sessionInfo.token.trim() : '';
    const originCandidate = Array.isArray(sessionInfo?.origins) && sessionInfo.origins[0]
      ? String(sessionInfo.origins[0])
      : (typeof sessionInfo?.origin === 'string' && sessionInfo.origin.trim() ? sessionInfo.origin.trim() : (port > 0 ? `http://127.0.0.1:${port}` : ''));
    if (!Number.isInteger(port) || port <= 0 || port > 65535 || !token || !originCandidate) {
      resolveDone(false);
      return;
    }
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      resolveDone(ok);
    };
    try {
      const payload = JSON.stringify({ reason: 'native_sidecar_takeover' });
      const req = httpRequest({
        hostname: '127.0.0.1',
        port,
        path: '/shutdown',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
          'Origin': originCandidate,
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

  return {
    ok: Boolean(disableRes?.ok !== false),
    healed: Boolean(hasHostGuardConflict || liveSessionCleaned || externalLiveHostStopped),
    reason: 'native_sidecar_takeover',
    disableResult: disableRes,
    liveSessionCleaned,
    externalLiveHostStopped,
    overview: disableRes?.overview || getHostGuardOverview({
      stateDir,
      platform,
      isNativePlugin: true,
      ...(options.homeDir ? { homeDir: options.homeDir } : {}),
      ...(typeof options.autostartExec === 'function' ? { exec: options.autostartExec } : {})
    })
  };
}

/**
 * 创建并启动 Sidecar 运行时（主窗口协调 + 侧栏面板服务）
 */
export async function bootNativeSidecarRuntime(options = {}) {
  const isTestMode = Boolean(
    options.testMode === true ||
    process.env.AG_METER_TEST_MODE === '1' ||
    process.env.NODE_ENV === 'test'
  );
  const savedSettings = (() => {
    try { return getPluginSettings() || {}; } catch { return {}; }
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
  const effectiveStateDir = options.stateDir ? resolve(String(options.stateDir)) : getStateDir();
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
  let embeddedHost = null;
  let pollTimer = null;
  let leaseTimer = null;
  let hostLivenessWatcher = null;
  let bootRestoreTask = null;
  let pollBusy = false;
  let shuttingDown = false;
  let shutdownPromise = null;
  let lastChineseSig = '';
  let lastChineseBuildHash = '';
  let reloadRequiredChineseSig = '';
  let lastChineseProbeAt = 0;
  let i18nFailureCount = 0;
  let i18nNextRetryAt = 0;
  let lastFailedChineseSig = '';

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
    version: PROJECT_VERSION,
    pluginRoot: PLUGIN_ROOT,
    embeddedPort: embeddedHost?.port || null,
    cloudCodeProxy: cloudCodeProxy.getStatus()
  });

  const syncLauncherConfig = async ({ cdpEnabled, cdpMode, proxySpec } = {}) => {
    const resolvedCdpMode = (cdpMode === 'preserve' || cdpMode === 'enable' || cdpMode === 'disable')
      ? cdpMode
      : (cdpEnabled !== undefined ? (cdpEnabled ? 'enable' : 'disable') : (runtimeState.mountMode !== 'sidecar-only' ? 'enable' : 'disable'));
    const useCdp = resolvedCdpMode === 'enable' || (resolvedCdpMode === 'preserve' && runtimeState.mountMode !== 'sidecar-only');
    const effProxy = proxySpec || resolveEffectiveProxyLaunchSpec();
    const res = configureDesktopLaunchEntries({
      cdpMode: resolvedCdpMode,
      ...(resolvedCdpMode === 'preserve' ? {} : { cdpEnabled: resolvedCdpMode === 'enable' }),
      proxySpec: effProxy,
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
    runtimeState.injectedWindowCount = 0;
    try {
      await tryHotDispose({ appDataDir: options.appDataDir });
    } catch { }
  };

  const setNativeMountMode = async (nextMode) => {
    const norm = String(nextMode || '').trim().toLowerCase() === 'sidecar-only' ? 'sidecar-only' : 'dual';
    runtimeState.mountMode = norm;
    try { savePluginSettings({ nativeMountMode: norm }); } catch { }
    const launcherRes = await syncLauncherConfig({ cdpEnabled: norm === 'dual' });
    if (!isTestMode) {
      if (norm === 'sidecar-only') {
        await disposeInjectedMainWindows();
      } else {
        void runDualModePollCycle();
      }
    }
    return {
      ok: true,
      mode: norm,
      mountMode: norm,
      launcher: launcherRes,
      nativeBridgeState: getNativeBridgeState()
    };
  };

  const triggerRelaunchHost = async (opts = {}) => {
    const useCdp = opts.cdpEnabled !== undefined ? Boolean(opts.cdpEnabled) : runtimeState.mountMode !== 'sidecar-only';
    const proxySpec = resolveEffectiveProxyLaunchSpec();
    await syncLauncherConfig({ cdpEnabled: useCdp, proxySpec });
    return relaunchDesktopHost({
      cdpEnabled: useCdp,
      proxySpec,
      ...(options.launcherOptions || {})
    });
  };

  // 在拉起内嵌 live-host 与 CDP 注入循环前，自动清理历史遗留的冲突外置宿主守护与自启项
  try {
    const healRes = await reconcileConflictingExternalHostGuard({
      testMode: isTestMode,
      reconcileHostGuardInTest: options.reconcileHostGuardInTest === true,
      ...(options.stateDir ? { stateDir: options.stateDir } : {}),
      ...(options.platform ? { platform: options.platform } : {}),
      ...(options.homeDir ? { homeDir: options.homeDir } : {}),
      ...(typeof options.autostartExec === 'function' ? { autostartExec: options.autostartExec } : {}),
      ...(typeof options._execFileSync === 'function' ? { _execFileSync: options._execFileSync } : {})
    });
    if (healRes && healRes.healed) {
      runtimeState.healedExternalHostGuard = true;
    }
  } catch { }

  embeddedHost = options.embeddedHost || await startEmbeddedLiveHost({
    cdpPort: options.cdpPort || null,
    getNativeBridgeState,
    onSetNativeMountMode: setNativeMountMode,
    onConfigureLauncher: syncLauncherConfig,
    onRelaunchHost: triggerRelaunchHost,
    ...(typeof options.autostartExec === 'function' ? { _hostGuardExec: options.autostartExec } : {}),
    ...(typeof options._spawnExternal === 'function' ? { _spawnExternal: options._spawnExternal } : {}),
    ...(options.stateDir ? { _configSyncStateDir: options.stateDir } : {}),
    ...(typeof options._configSyncTransport === 'function' ? { _configSyncTransport: options._configSyncTransport } : {}),
    cloudCodeProxy
  });

  // 后台异步恢复已保存的 CloudCode 上下文上限代理：检测失败不修改持久化开关，不拖慢侧栏启动；连接失败/超时有限次重试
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
          if (shuttingDown) return true;
          try {
            const latest = getPluginSettings();
            return !modelsEnabled && latest?.cloudCodeContextProxyEnabled !== true;
          } catch {
            return false;
          }
        }
      });
    }
  }

  // 完整挂载模式下首次静默同步快捷方式调试端口与代理参数
  if (!isTestMode && options.skipAutoLauncherSync !== true) {
    try {
      await syncLauncherConfig({ cdpEnabled: runtimeState.mountMode === 'dual' });
    } catch { }
  }

  const shouldKeepCloudCodeProxyBound = () => {
    if (modelsEnabled) return true;
    try {
      return Boolean(cloudCodeProxy.getStatus?.()?.enabled);
    } catch {
      return false;
    }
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
    runtimeState.lastPollAt = Date.now();
    pollBusy = true;
    try {
      if (runtimeState.mountMode !== 'dual') {
        runtimeState.cdpConnected = false;
        runtimeState.injectedWindowCount = 0;
        return;
      }
      const cdpSnap = await inspectLiveCdpStateFn(
        options.cdpPort ? { port: options.cdpPort, strictPort: true } : {}
      );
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
        for (const p of pages) {
          const m = String(p?.url || '').match(/\/(?:c|cascade|chat)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
          if (m && m[1]) {
            runtimeState.lastConversationId = m[1];
            break;
          }
        }
        for (const o of ownedOrigins) {
          embeddedHost.registerOrigin(o);
        }
        try {
          await embeddedHost.cdpBridgeMgr.syncPages(pages);
        } catch { }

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

        // 仅当当前进程是活跃负责方时同步运行时宿主翻译，避免多进程重复注入；
        // 同时结合主页面实测状态、重注事件与内置 plugin:// 子框架变化，确保页面原地刷新或冷启动竞态后自动恢复。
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

              // 当存在内置 plugin:// 子框架或主模块监控被禁用时，按稳态间隔探测一次目标存活态，捕获子框架原地刷新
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
      runtimeState.cdpConnected = false;
      runtimeState.lastInjectError = err?.message || 'cdp_unavailable';
    } finally {
      ensureCloudCodeProxyBoundIfActive();
      pollBusy = false;
    }
  }

  let lastResolvedConvProbeAt = 0;

  /**
   * 尝试解析当前最活跃的会话 UUID（依次回退：请求参数 -> 环境变量 -> CDP 活跃页 -> 本地 LS 最近轨迹）
   */
  async function resolveActiveConversationId(explicitId = '') {
    const clean = (v) => {
      const s = String(v || '').trim();
      return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s) ? s : '';
    };
    const direct = clean(explicitId) || clean(process.env.ANTIGRAVITY_CONVERSATION_ID) || clean(runtimeState.lastConversationId);
    if (direct) return direct;
    if (isTestMode) return '';
    const now = Date.now();
    if (now - lastResolvedConvProbeAt < POLL_IDLE_INTERVAL_MS) return '';
    lastResolvedConvProbeAt = now;
    try {
      const { connect } = require(join(PLUGIN_ROOT, 'local-api.js'));
      const api = await connect({ useSidecarEnv: true });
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

  const inspectLauncherFn = typeof options.inspectLauncherStatusFn === 'function'
    ? options.inspectLauncherStatusFn
    : inspectLauncherStatus;
  const readSingleFlightWindowMs = Math.max(
    0,
    options.readSingleFlightWindowMs !== undefined
      ? Number(options.readSingleFlightWindowMs)
      : READ_SINGLE_FLIGHT_WINDOW_MS
  );
  const readCache = createSingleFlightReadCache({ defaultWindowMs: readSingleFlightWindowMs });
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

  /**
   * 聚合侧栏面板快照（上下文、额度、账号、设置、挂载状态与迁移状态）
   */
  async function buildSidecarSnapshot(reqData = {}) {
    const force = reqData?.force === true;
    const convId = await resolveActiveConversationId(reqData?.conversationId);
    const assembleSnapshot = async () => {
      const [scanRes, quotaRes, accountsRes, settingsRes, modulesRes, cloudCodeRes, migrationRes, launcherRes] = await Promise.all([
        convId
          ? getCachedSnapshotPart(`scan:${convId}`, SNAPSHOT_TTL_FAST_MS, force, () =>
              embeddedHost.invokeLocal('/scan', { id: convId, force }).catch(e => ({ ok: false, error: e.message }))
            )
          : Promise.resolve({ ok: false, waitingForConversation: true }),
        getCachedSnapshotPart('quota', SNAPSHOT_TTL_SLOW_MS, force, () =>
          embeddedHost.invokeLocal('/quota', {
            force,
            ...(force ? { manual: true, source: 'sidecar_manual_refresh' } : { source: 'sidecar_snapshot' })
          }).catch(e => ({ ok: false, error: e.message }))
        ),
        getCachedSnapshotPart('accounts', SNAPSHOT_TTL_MEDIUM_MS, force, () =>
          embeddedHost.invokeLocal('/accounts-overview', {}).catch(e => ({ ok: false, error: e.message }))
        ),
        getCachedSnapshotPart('settings', SNAPSHOT_TTL_MEDIUM_MS, force, () =>
          embeddedHost.invokeLocal('/get-settings', {}).catch(e => ({ ok: false, error: e.message }))
        ),
        getCachedSnapshotPart('modules', SNAPSHOT_TTL_SLOW_MS, force, () =>
          embeddedHost.invokeLocal('/modules-status', {}).catch(e => ({ ok: false, error: e.message }))
        ),
        getCachedSnapshotPart('cloudcode', SNAPSHOT_TTL_MEDIUM_MS, force, () =>
          embeddedHost.invokeLocal('/cloudcode-context-status', {}).catch(e => ({ ok: false, error: e.message }))
        ),
        getCachedSnapshotPart('migration', SNAPSHOT_TTL_SLOW_MS, force, () =>
          embeddedHost.invokeLocal('/native-migration-status', {}).catch(e => ({ ok: false, error: e.message }))
        ),
        getCachedSnapshotPart('launcher', SNAPSHOT_TTL_SLOW_MS, force, () => inspectLauncherFn())
      ]);
      const quotaData = quotaRes?.data || quotaRes || null;
      if (force && quotaData && quotaData.ok !== false && quotaData.snapshot && typeof embeddedHost?.broadcastQuotaSnapshot === 'function') {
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
    if (force) {
      return await assembleSnapshot();
    }
    return await readCache.run(`snapshot:${convId || ''}`, assembleSnapshot, {
      ttlMs: readSingleFlightWindowMs,
      bypassCache: false,
      coalesceInFlight: true
    });
  }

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
              autoRebind: Boolean(getPluginSettings()?.cloudCodeContextAutoRebind),
              syncLs: true,
              skipProbe: true,
              rpcOptions: { connectOptions: { useSidecarEnv: true } }
            });
          } else if (!modelsEnabled && current.running && !getPluginSettings()?.cloudCodeContextProxyEnabled) {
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
      const swarmKey = `swarm:${stableSerializeReadKey({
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
      const body = payload && typeof payload === 'object' ? payload : {};
      const isForce = Boolean(body.force === true);
      if (!isForce) {
        const key = `star-badge-status:${stableSerializeReadKey(body)}`;
        return await readCache.run(
          key,
          () => embeddedHost.invokeLocal('/star-badge-status', body),
          {
            ttlMs: readSingleFlightWindowMs,
            bypassCache: false,
            coalesceInFlight: true,
            shouldCache: (val) => Boolean(val && val.ok !== false)
          }
        );
      }
      return await embeddedHost.invokeLocal('/star-badge-status', body);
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
      return await embeddedHost.invokeLocal('/community-submit-status', payload || {});
    }
    if (pathname === '/api/community-submit-issue' || pathname === '/community-submit-issue') {
      return await embeddedHost.invokeLocal('/community-submit-issue', payload || {});
    }
    if (pathname === '/api/community-submit-pr' || pathname === '/community-submit-pr') {
      return await embeddedHost.invokeLocal('/community-submit-pr', payload || {});
    }
    if (pathname === '/api/community-auth-start' || pathname === '/community-auth-start') {
      return await embeddedHost.invokeLocal('/community-auth-start', payload || {});
    }
    if (pathname === '/api/community-auth-poll' || pathname === '/community-auth-poll') {
      return await embeddedHost.invokeLocal('/community-auth-poll', payload || {});
    }
    if (pathname === '/api/community-auth-cancel' || pathname === '/community-auth-cancel') {
      return await embeddedHost.invokeLocal('/community-auth-cancel', payload || {});
    }
    if (pathname === '/api/community-auth-disconnect' || pathname === '/community-auth-disconnect') {
      return await embeddedHost.invokeLocal('/community-auth-disconnect', payload || {});
    }
    if (pathname === '/api/community-lounge-feed' || pathname === '/community-lounge-feed') {
      return await embeddedHost.invokeLocal('/community-lounge-feed', payload || {});
    }
    if (pathname === '/api/community-lounge-comment' || pathname === '/community-lounge-comment') {
      clearSnapshotSubCache();
      try {
        return await embeddedHost.invokeLocal('/community-lounge-comment', payload || {});
      } finally {
        clearSnapshotSubCache();
      }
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
      return await embeddedHost.invokeLocal('/config-backup-snapshots', payload || {});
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
      return await embeddedHost.invokeLocal('/config-sync-status', payload || {});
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
        // 双重防线第一层：在 Sidecar 网关层直接拦截测试态外部浏览器唤起，不向下游 OS 进程放行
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
      const body = payload?.body || {};
      const isReadOnlyRoute = SIDECAR_READ_ONLY_INVOKE_ROUTES.has(route);
      const isForceRead = Boolean(body?.force === true || body?.manual === true || body?.fullReload === true);
      if (isReadOnlyRoute && !isForceRead) {
        const invokeKey = `invoke:${route}:${stableSerializeReadKey(body)}`;
        return await readCache.run(
          invokeKey,
          () => embeddedHost.invokeLocal(route, body),
          {
            ttlMs: readSingleFlightWindowMs,
            bypassCache: false,
            coalesceInFlight: true,
            shouldCache: (val) => Boolean(val && val.ok !== false)
          }
        );
      }
      if (/save|toggle|action|configure|restore|mount-mode|apply|disable|sync|community-submit|community-auth|community-lounge-comment/i.test(route)) {
        clearSnapshotSubCache();
      } else if (!isReadOnlyRoute) {
        clearSnapshotSubCache();
      }
      try {
        return await embeddedHost.invokeLocal(route, body);
      } finally {
        if (!isReadOnlyRoute || /save|toggle|action|configure|restore|mount-mode|apply|disable|sync|community-submit|community-auth|community-lounge-comment/i.test(route)) {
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

  let webServer = null;
  let sidecarApp = null;
  let boundWebPort = null;
  const standaloneToken = String(options.standaloneToken || process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN || crypto.randomBytes(24).toString('hex'));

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
    for (const apiPath of [
      '/api/snapshot', '/api/custom-models', '/api/swarm-session-status', '/api/invoke',
      '/api/star-badge-status', '/api/star-badge-verify', '/star-badge-status', '/star-badge-verify',
      '/api/community-submit-status', '/api/community-submit-issue', '/api/community-submit-pr',
      '/community-submit-status', '/community-submit-issue', '/community-submit-pr',
      '/api/community-lounge-feed', '/api/community-lounge-comment', '/community-lounge-feed', '/community-lounge-comment',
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
        || parsed.pathname === '/community-lounge-feed'
        || parsed.pathname === '/community-lounge-comment'
        || parsed.pathname === '/config-backup-export'
        || parsed.pathname === '/config-backup-preview'
        || parsed.pathname === '/config-backup-import'
        || parsed.pathname === '/config-backup-snapshots'
        || parsed.pathname === '/config-backup-restore-snapshot'
        || parsed.pathname === '/config-sync-status'
        || parsed.pathname === '/config-sync-save'
        || parsed.pathname === '/config-sync-run';
      if (parsed.pathname.startsWith('/api/') || isDirectStarBadgeRoute) {
        // 仅允许通过自定义请求头鉴权，不接受通过 URL Query 传参触发写操作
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
        req.on('data', (c) => {
          bodyBytes += c.length;
          if (bodyBytes > STANDALONE_MAX_BODY_BYTES) {
            oversized = true;
            req.destroy();
            if (!res.headersSent) {
              res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' });
              res.end(JSON.stringify({ ok: false, error: 'Payload too large' }));
            }
            return;
          }
          chunks.push(c);
        });
        req.on('end', async () => {
          if (oversized || res.headersSent) return;
          try {
            let payload = {};
            const rawBody = Buffer.concat(chunks).toString('utf8').trim();
            if (rawBody) Object.assign(payload, JSON.parse(rawBody));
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

  if (!isTestMode) {
    try { cleanupStaleAccountTempFiles(getStateDir()); } catch { }
    // 旧版升级至 1.0.15 时静默将旧版启动脚本刷新为带启动前代理探测的新版，无需用户重新保存代理
    try {
      const stateDir = getStateDir();
      const launcherDir = join(stateDir, 'launchers');
      let needsLauncherUpgrade = false;
      if (process.platform === 'win32') {
        const winCfgPath = join(launcherDir, 'launch-config.json');
        if (existsSync(winCfgPath)) {
          const parsed = JSON.parse(readFileSync(winCfgPath, 'utf8'));
          if (Number(parsed?.version || 0) < 3) needsLauncherUpgrade = true;
        }
      } else if (process.platform === 'darwin') {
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
        const proxySpec = resolveEffectiveProxyLaunchSpec({ stateDir });
        configureDesktopLaunchEntries({
          platform: process.platform,
          stateDir,
          cdpMode: 'preserve',
          proxySpec,
          probeScriptPath: join(PLUGIN_ROOT, 'launch-proxy-probe.js')
        });
      }
    } catch { }

    writeSidecarLease({ instanceId, webPort: boundWebPort, embeddedPort: embeddedHost.port });
    leaseTimer = setInterval(() => {
      if (!shuttingDown) writeSidecarLease({ instanceId, webPort: boundWebPort, embeddedPort: embeddedHost.port });
    }, LEASE_HEARTBEAT_MS);
    leaseTimer.unref?.();

    const scheduleNextDualPoll = () => {
      if (shuttingDown) return;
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
        scheduleNextDualPoll();
      }, nextDelayMs);
      pollTimer.unref?.();
    };
    void runDualModePollCycle().finally(scheduleNextDualPoll);
  }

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
        // 所属客户端已退出，仅清理自身资源，不触发全局 tryHotDispose 以免误伤其他运行中的客户端窗口
        await shutdown({ disposeWindows: false });
        if (typeof options.onHostGone === 'function') {
          try { await options.onHostGone(info); } catch { }
        }
      }
    });
  }

  async function shutdown({ disposeWindows = true } = {}) {
    if (shutdownPromise) return shutdownPromise;
    shuttingDown = true;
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
      clearSnapshotSubCache();
      verifiedPageMap.clear();
      resetChineseSyncState();
      removeOwnSidecarLease(resolveSidecarLeasePath(), { pid: process.pid, instanceId });
      try { await cloudCodeProxy.stop({ restoreUpstream: true, rpcOptions: { connectOptions: { useSidecarEnv: true } } }); } catch { }
      if (disposeWindows && !isTestMode) {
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

  return {
    webPort: boundWebPort,
    embeddedPort: embeddedHost.port,
    standaloneToken,
    bootRestorePromise: bootRestoreTask ? bootRestoreTask.promise : Promise.resolve(null),
    getNativeBridgeState,
    getReadCacheStats: () => readCache.getStats(),
    invalidateReadCache: clearSnapshotSubCache,
    setNativeMountMode,
    dispatchPanelApi,
    runDualModePollCycle,
    shutdown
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
  let runtime = null;
  let fallbackShutdown = null;
  let lifecycleBinding = null;
  const exitCtrl = createGracefulExitController({
    forceExitMs: 2500,
    onShutdown: async ({ disposeWindows }) => {
      try { lifecycleBinding?.dispose?.(); } catch { }
      const fn = runtime?.shutdown || fallbackShutdown;
      if (typeof fn === 'function') {
        await fn({ disposeWindows });
      }
    }
  });
  lifecycleBinding = bindSidecarLifecycleSignals({
    proc: process,
    stdin: process.stdin,
    onSignalExit: () => { void exitCtrl.triggerExit(true); },
    onParentStdinClosed: () => { void exitCtrl.triggerExit(false); }
  });

  bootNativeSidecarRuntime({
    delegateShutdownToOnHostGone: true,
    onHostGone: ({ shutdown: runShutdown }) => {
      fallbackShutdown = runShutdown;
      void exitCtrl.triggerExit(false);
    }
  }).then((rt) => {
    runtime = rt;
    if (exitCtrl.isExiting()) {
      void rt.shutdown({ disposeWindows: Boolean(exitCtrl.getState().lastDisposeWindows) });
    }
  }).catch((err) => {
    try { lifecycleBinding?.dispose?.(); } catch { }
    console.error('Context Viewer Sidecar 启动失败:', err?.message || err);
    process.exitCode = 1;
  });
}
