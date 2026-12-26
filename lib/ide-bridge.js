'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { runPublicFileAction } = require('./meter-file-reveal');
const http = require('http');
const crypto = require('crypto');
const { execFile: defaultExecFile } = require('child_process');
const localApi = require('./local-api');
const {
  collect,
  collectTurnState,
  collectTokenHistoryAsync,
  shouldSkipTokenHistoryRefresh,
  getTokenHistoryResponse,
  collectSessionTimelineAsync,
  fetchQuotaSnapshotFromHost,
  checkUpdateAsync,
  recordModelCallsAsync,
  getPluginSettings,
  savePluginSettings,
  savePluginSettingsAsync,
  stripClientSettingsPathOverrides,
  launchCliSession,
  syncPricingCatalogAsync
} = require('./meter-collector');
const {
  getSharedAccountsManager,
  deriveTrustedAutoSwitchQuotaContext,
  dispatchAccountsAction,
  isNonLiveQuotaCacheResult
} = require('./meter-accounts');
const { lookupModelDisplayLabel } = require('./meter-core');
const { PROJECT_VERSION, getHostCoreBuildId } = require('./modules-config');

const MAX_BODY_BYTES = 1024 * 1024;
const MAX_RECORD_CALLS = 500;
const PROCESS_INSPECT_TIMEOUT_MS = 2500;
const LOOPBACK_ORIGIN_RE = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::(\d{1,5}))?$/i;
const VSCODE_WEBVIEW_ORIGIN_RE = /^vscode-webview:\/\/[^/?#\s]+$/i;
const SNAPSHOT_JSON_CACHE_MAX_ENTRIES = 64;
const SNAPSHOT_JSON_MAX_BYTES = 4 * 1024 * 1024;
const SNAPSHOT_TEXT_CACHE_MAX_ENTRIES = 64;
const SNAPSHOT_TEXT_MAX_BYTES = 4 * 1024 * 1024;
const HUB_DISCOVERY_CACHE_MAX_ENTRIES = 32;
const HUB_DISCOVERY_CACHE_TTL_MS = 3000;
const PID_CMDLINE_CACHE_TTL_MS = 5000;
const PID_CMDLINE_CACHE_MAX_ENTRIES = 256;

const fileJsonSnapshotCache = new Map();
const fileJsonSnapshotStats = { hits: 0, misses: 0, parses: 0, evictions: 0, invalidations: 0 };
const fileTextSnapshotCache = new Map();
const fileTextSnapshotStats = { hits: 0, misses: 0, reads: 0, evictions: 0, invalidations: 0 };
const hubDiscoverySnapshotCache = new Map();
const hubDiscoverySnapshotStats = { hits: 0, misses: 0, evictions: 0 };
const pidCommandLineCache = new Map();
const pidCommandLineStats = { hits: 0, misses: 0, evictions: 0 };
let pidCommandLineInFlightByExec = new WeakMap();

function getPidCommandLineInFlightMap(execFileImpl) {
  let bucket = pidCommandLineInFlightByExec.get(execFileImpl);
  if (!bucket) {
    bucket = new Map();
    pidCommandLineInFlightByExec.set(execFileImpl, bucket);
  }
  return bucket;
}

function normalizeSnapshotCachePathKey(filePath, platform = process.platform) {
  const resolved = path.resolve(filePath);
  return platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function cloneSnapshotValue(value) {
  if (value === null || typeof value !== 'object') return value;
  if (typeof globalThis.structuredClone === 'function') {
    try {
      return globalThis.structuredClone(value);
    } catch { }
  }
  if (Array.isArray(value)) {
    return value.map(item => cloneSnapshotValue(item));
  }
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    out[k] = cloneSnapshotValue(v);
  }
  return out;
}

function readJsonFileSnapshotCached(filePath, options = {}) {
  if (typeof filePath !== 'string' || !filePath.trim()) return null;
  const fsImpl = options.fs || fs;
  const platform = options.platform || process.platform;
  const resolved = path.resolve(filePath);
  const cacheKey = normalizeSnapshotCachePathKey(resolved, platform);
  const maxBytes = Number.isFinite(Number(options.maxBytes)) ? Number(options.maxBytes) : SNAPSHOT_JSON_MAX_BYTES;
  const canCache = fsImpl === fs || options.allowCustomFsCache === true;
  const bypassCache = options.force === true || options.noCache === true || options.bypassCache === true || !canCache;

  let stat;
  try {
    stat = fsImpl.statSync(resolved);
    if (!stat || !stat.isFile() || stat.size > maxBytes) {
      if (canCache && fileJsonSnapshotCache.delete(cacheKey)) {
        fileJsonSnapshotStats.invalidations += 1;
      }
      return null;
    }
  } catch {
    if (canCache && fileJsonSnapshotCache.delete(cacheKey)) {
      fileJsonSnapshotStats.invalidations += 1;
    }
    return null;
  }

  if (!bypassCache) {
    const cached = fileJsonSnapshotCache.get(cacheKey);
    if (cached) {
      if (cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
        fileJsonSnapshotCache.delete(cacheKey);
        fileJsonSnapshotCache.set(cacheKey, cached);
        fileJsonSnapshotStats.hits += 1;
        return cloneSnapshotValue(cached.data);
      }
      fileJsonSnapshotCache.delete(cacheKey);
      fileJsonSnapshotStats.invalidations += 1;
    }
  }

  fileJsonSnapshotStats.misses += 1;
  try {
    const raw = fsImpl.readFileSync(resolved, 'utf8');
    const parsed = JSON.parse(raw);
    fileJsonSnapshotStats.parses += 1;
    if (!bypassCache) {
      if (fileJsonSnapshotCache.has(cacheKey)) {
        fileJsonSnapshotCache.delete(cacheKey);
      } else if (fileJsonSnapshotCache.size >= SNAPSHOT_JSON_CACHE_MAX_ENTRIES) {
        const oldest = fileJsonSnapshotCache.keys().next().value;
        if (oldest !== undefined) {
          fileJsonSnapshotCache.delete(oldest);
          fileJsonSnapshotStats.evictions += 1;
        }
      }
      fileJsonSnapshotCache.set(cacheKey, {
        mtimeMs: stat.mtimeMs,
        size: stat.size,
        data: cloneSnapshotValue(parsed)
      });
    }
    return cloneSnapshotValue(parsed);
  } catch {
    if (canCache && fileJsonSnapshotCache.delete(cacheKey)) {
      fileJsonSnapshotStats.invalidations += 1;
    }
    return null;
  }
}

function readTextFileSnapshotCached(filePath, options = {}) {
  if (typeof filePath !== 'string' || !filePath.trim()) return null;
  const fsImpl = options.fs || fs;
  const platform = options.platform || process.platform;
  const encoding = typeof options.encoding === 'string' && options.encoding.trim() ? options.encoding.trim() : 'utf8';
  const resolved = path.resolve(filePath);
  const cacheKey = `${normalizeSnapshotCachePathKey(resolved, platform)}|${encoding}`;
  const maxBytes = Number.isFinite(Number(options.maxBytes)) ? Number(options.maxBytes) : SNAPSHOT_TEXT_MAX_BYTES;
  const canCache = fsImpl === fs || options.allowCustomFsCache === true;
  const bypassCache = options.force === true || options.noCache === true || options.bypassCache === true || !canCache;

  let stat;
  try {
    stat = fsImpl.statSync(resolved);
    if (!stat || !stat.isFile() || stat.size > maxBytes) {
      if (canCache && fileTextSnapshotCache.delete(cacheKey)) {
        fileTextSnapshotStats.invalidations += 1;
      }
      return null;
    }
  } catch {
    if (canCache && fileTextSnapshotCache.delete(cacheKey)) {
      fileTextSnapshotStats.invalidations += 1;
    }
    return null;
  }

  if (!bypassCache) {
    const cached = fileTextSnapshotCache.get(cacheKey);
    if (cached) {
      if (cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
        fileTextSnapshotCache.delete(cacheKey);
        fileTextSnapshotCache.set(cacheKey, cached);
        fileTextSnapshotStats.hits += 1;
        return cached.text;
      }
      fileTextSnapshotCache.delete(cacheKey);
      fileTextSnapshotStats.invalidations += 1;
    }
  }

  fileTextSnapshotStats.misses += 1;
  try {
    const text = fsImpl.readFileSync(resolved, encoding);
    fileTextSnapshotStats.reads += 1;
    if (!bypassCache) {
      if (fileTextSnapshotCache.has(cacheKey)) {
        fileTextSnapshotCache.delete(cacheKey);
      } else if (fileTextSnapshotCache.size >= SNAPSHOT_TEXT_CACHE_MAX_ENTRIES) {
        const oldest = fileTextSnapshotCache.keys().next().value;
        if (oldest !== undefined) {
          fileTextSnapshotCache.delete(oldest);
          fileTextSnapshotStats.evictions += 1;
        }
      }
      fileTextSnapshotCache.set(cacheKey, {
        mtimeMs: stat.mtimeMs,
        size: stat.size,
        text
      });
    }
    return text;
  } catch {
    if (canCache && fileTextSnapshotCache.delete(cacheKey)) {
      fileTextSnapshotStats.invalidations += 1;
    }
    return null;
  }
}

function invalidateIdeBridgeFileCache(filePaths, options = {}) {
  const platform = options.platform || process.platform;
  if (filePaths === undefined || filePaths === null) {
    const removed = fileJsonSnapshotCache.size + fileTextSnapshotCache.size;
    if (fileJsonSnapshotCache.size > 0) {
      fileJsonSnapshotStats.invalidations += fileJsonSnapshotCache.size;
      fileJsonSnapshotCache.clear();
    }
    if (fileTextSnapshotCache.size > 0) {
      fileTextSnapshotStats.invalidations += fileTextSnapshotCache.size;
      fileTextSnapshotCache.clear();
    }
    return removed;
  }
  const list = Array.isArray(filePaths) ? filePaths : [filePaths];
  let removed = 0;
  for (const rawPath of list) {
    if (typeof rawPath !== 'string' || !rawPath.trim()) continue;
    const normKey = normalizeSnapshotCachePathKey(rawPath, platform);
    if (fileJsonSnapshotCache.delete(normKey)) {
      fileJsonSnapshotStats.invalidations += 1;
      removed += 1;
    }
    const textPrefix = `${normKey}|`;
    for (const k of Array.from(fileTextSnapshotCache.keys())) {
      if (k.startsWith(textPrefix) && fileTextSnapshotCache.delete(k)) {
        fileTextSnapshotStats.invalidations += 1;
        removed += 1;
      }
    }
  }
  return removed;
}

function buildFilesMetadataSignature(filePaths, fsImpl = fs) {
  if (!Array.isArray(filePaths) || filePaths.length === 0) return null;
  const parts = [];
  for (const rawPath of filePaths) {
    if (typeof rawPath !== 'string' || !rawPath.trim()) continue;
    const resolved = path.resolve(rawPath);
    try {
      const st = fsImpl.statSync(resolved);
      parts.push(`${resolved}:${st.mtimeMs}:${st.size}`);
    } catch {
      parts.push(`${resolved}:missing`);
    }
  }
  return parts.length > 0 ? parts.join('|') : null;
}

function computeDaemonDirMetadataSignature(options = {}) {
  const daemonDir = options?.daemonDir
    ? path.resolve(String(options.daemonDir))
    : path.join(options?.homeDir ? path.resolve(String(options.homeDir)) : os.homedir(), '.gemini', 'antigravity', 'daemon');
  try {
    const dirStat = fs.statSync(daemonDir);
    if (!dirStat.isDirectory()) return `${daemonDir}:notdir`;
    const entries = fs.readdirSync(daemonDir);
    const items = [];
    for (const name of entries) {
      if (!/^daemon_.*\.json$/i.test(name)) continue;
      const full = path.join(daemonDir, name);
      try {
        const st = fs.statSync(full);
        if (st.isFile()) items.push(`${name}:${st.mtimeMs}:${st.size}`);
      } catch { }
    }
    items.sort();
    return `${daemonDir}#${dirStat.mtimeMs}#${items.join(',')}`;
  } catch {
    return `${daemonDir}:missing`;
  }
}

function clonePublicHubs(hubs) {
  return (Array.isArray(hubs) ? hubs : []).map(h => ({
    ...h,
    workspacePaths: Array.isArray(h?.workspacePaths) ? [...h.workspacePaths] : []
  }));
}

function clearIdeBridgeSnapshotCache() {
  fileJsonSnapshotCache.clear();
  fileJsonSnapshotStats.hits = 0;
  fileJsonSnapshotStats.misses = 0;
  fileJsonSnapshotStats.parses = 0;
  fileJsonSnapshotStats.evictions = 0;
  fileJsonSnapshotStats.invalidations = 0;
  fileTextSnapshotCache.clear();
  fileTextSnapshotStats.hits = 0;
  fileTextSnapshotStats.misses = 0;
  fileTextSnapshotStats.reads = 0;
  fileTextSnapshotStats.evictions = 0;
  fileTextSnapshotStats.invalidations = 0;
  hubDiscoverySnapshotCache.clear();
  hubDiscoverySnapshotStats.hits = 0;
  hubDiscoverySnapshotStats.misses = 0;
  hubDiscoverySnapshotStats.evictions = 0;
  pidCommandLineCache.clear();
  pidCommandLineStats.hits = 0;
  pidCommandLineStats.misses = 0;
  pidCommandLineStats.evictions = 0;
  pidCommandLineInFlightByExec = new WeakMap();
}

function clearIdeBridgeCacheForTest() {
  clearIdeBridgeSnapshotCache();
}

function getIdeBridgeCacheStats() {
  return {
    maxEntries: SNAPSHOT_JSON_CACHE_MAX_ENTRIES,
    jsonFiles: {
      size: fileJsonSnapshotCache.size,
      maxEntries: SNAPSHOT_JSON_CACHE_MAX_ENTRIES,
      hits: fileJsonSnapshotStats.hits,
      misses: fileJsonSnapshotStats.misses,
      parses: fileJsonSnapshotStats.parses,
      evictions: fileJsonSnapshotStats.evictions,
      invalidations: fileJsonSnapshotStats.invalidations
    },
    textFiles: {
      size: fileTextSnapshotCache.size,
      maxEntries: SNAPSHOT_TEXT_CACHE_MAX_ENTRIES,
      hits: fileTextSnapshotStats.hits,
      misses: fileTextSnapshotStats.misses,
      reads: fileTextSnapshotStats.reads,
      evictions: fileTextSnapshotStats.evictions,
      invalidations: fileTextSnapshotStats.invalidations
    },
    hubDiscovery: {
      size: hubDiscoverySnapshotCache.size,
      maxEntries: HUB_DISCOVERY_CACHE_MAX_ENTRIES,
      hits: hubDiscoverySnapshotStats.hits,
      misses: hubDiscoverySnapshotStats.misses,
      evictions: hubDiscoverySnapshotStats.evictions
    },
    pidCmdLines: {
      size: pidCommandLineCache.size,
      maxEntries: PID_CMDLINE_CACHE_MAX_ENTRIES,
      hits: pidCommandLineStats.hits,
      misses: pidCommandLineStats.misses,
      evictions: pidCommandLineStats.evictions
    },
    totalSize: fileJsonSnapshotCache.size + fileTextSnapshotCache.size + hubDiscoverySnapshotCache.size + pidCommandLineCache.size,
    totalHits: fileJsonSnapshotStats.hits + fileTextSnapshotStats.hits + hubDiscoverySnapshotStats.hits + pidCommandLineStats.hits,
    totalMisses: fileJsonSnapshotStats.misses + fileTextSnapshotStats.misses + hubDiscoverySnapshotStats.misses + pidCommandLineStats.misses,
    totalEvictions: fileJsonSnapshotStats.evictions + fileTextSnapshotStats.evictions + hubDiscoverySnapshotStats.evictions + pidCommandLineStats.evictions
  };
}

function getIdeBridgeSnapshotCacheStats() {
  return getIdeBridgeCacheStats();
}

const IDE_BRIDGE_CAPABILITIES = Object.freeze({
  embedMode: 'ide-panel',
  nativeTitlebar: false,
  nativeSettings: false,
  nextPrompt: false,
  asarInstall: false,
  chineseLocalization: false,
  proxyNoTun: false,
  scan: true,
  turnState: true,
  tokenHistory: true,
  sessionTimeline: true,
  quota: true,
  quotaLedger: true,
  recordCalls: true,
  quotaAutoStart: true,
  settings: true,
  launchCli: true,
  accounts: true,
  accountAutoSwitch: false,
  syncPricing: true,
  checkUpdate: true,
  applyUpdate: false,
  contextUnlock: false,
  enhance: false,
  rehydrate: false,
  visualExplain: true,
  visualExplainEnv: true,
  modules: false,
  restartHost: false,
  hotReload: false,
  openDashboardBrowser: true,
  hostGuard: false,
  hostTheme: false,
  hostInstallPath: false,
  exportSession: true,
  revealLocalFile: true,
  openLocalFile: true,
  openContextItem: true,
  workspaceFs: true,
  readWorkspaceFile: true,
  writeWorkspaceFile: true,
  composerDrafts: true,
  listSiblingMedia: true,
  readLocalMedia: true,
  openExternal: true,
  launcherControl: false,
  cloudCodeContextProxy: false,
  nativeMigration: false,
  pluginState: false,
  autoguard: false
});

const UNSUPPORTED_IDE_ROUTES = Object.freeze([
  '/modules-status',
  '/toggle-module',
  '/test-proxy',
  '/context-unlock-status',
  '/context-unlock-apply',
  '/context-unlock-restore',
  '/enhance-status',
  '/enhance-apply',
  '/enhance-restore',
  '/restart-language-servers',
  '/rehydrate-status',
  '/rehydrate-apply',
  '/rehydrate-disable',
  '/rehydrate-restore',
  '/rehydrate-install-python',
  '/anti-silence-nudge-status',
  '/anti-silence-nudge-apply',
  '/anti-silence-nudge-disable',
  '/autoguard-status',
  '/autoguard-apply',
  '/autoguard-disable',
  '/autoguard-restore',
  '/host-guard-status',
  '/host-guard-action',
  '/host-theme',
  '/host-install-path',
  '/launcher-status',
  '/launcher-configure',
  '/launcher-relaunch',
  '/native-mount-mode',
  '/cloudcode-context-status',
  '/cloudcode-context-save',
  '/native-migration-status',
  '/native-migration-restore-asar',
  '/plugin-state',
  '/apply-update',
  '/restart-host',
  '/predict-next-prompt'
]);

const SUPPORTED_IDE_ROUTES = Object.freeze([
  '/runtime-info',
  '/ide-sessions',
  '/ide-status-summary',
  '/scan',
  '/turn-state',
  '/session-timeline',
  '/token-history',
  '/quota',
  '/get-quota-ledger',
  '/record-calls',
  '/quota-autostart-action',
  '/record-task-quota',
  '/sync-daily-usage-compare',
  '/connector-names',
  '/personal-instructions',
  '/project-memory',
  '/get-settings',
  '/save-settings',
  '/visual-explain-config',
  '/visual-explain-env',
  '/accounts-overview',
  '/accounts-action',
  '/sync-pricing',
  '/check-update',
  '/launch-cli',
  '/open-dashboard-browser',
  '/export-session-meta',
  '/export-session',
  '/reveal-local-file',
  '/open-local-file',
  '/probe-local-html',
  '/workspace-fs',
  '/read-workspace-file',
  '/write-workspace-file',
  '/composer-drafts',
  '/list-sibling-media',
  '/read-local-media',
  '/open-external',
  '/context-env-inventory',
  '/read-context-item',
  '/reveal-context-item',
  '/open-context-item',
  '/read-session-file'
]);

const ALLOWED_IDE_BRIDGE_ROUTES = Object.freeze([
  ...SUPPORTED_IDE_ROUTES,
  ...UNSUPPORTED_IDE_ROUTES
]);

const IDE_SAFE_ACCOUNT_ACTIONS = Object.freeze([
  'overview',
  'detect_active',
  'import_current',
  'preview_tools',
  'import_tools',
  'oauth_login',
  'remove',
  'refresh_quota',
  'ack_auto_switch_notice',
  'stop_keepalive'
]);

const IDE_BLOCKED_ACCOUNT_ACTIONS = Object.freeze([
  'update_auto_switch',
  'evaluate_auto_switch',
  'update_keepalive'
]);

function normalizeWorkspacePath(rawPath, platform = process.platform) {
  if (typeof rawPath !== 'string') return '';
  let val = rawPath.trim();
  if (!val) return '';
  if (val.startsWith('file://')) {
    try {
      const u = new URL(val);
      val = decodeURIComponent(u.pathname || '');
      if (platform === 'win32' && /^\/[A-Za-z]:/.test(val)) {
        val = val.slice(1);
      }
    } catch { }
  }
  if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
    val = val.slice(1, -1).trim();
  }
  if (!val) return '';
  val = val.replace(/\\/g, '/');
  if (val.length > 1 && !/^[A-Za-z]:\/$/.test(val)) {
    val = val.replace(/\/+$/, '');
  }
  return platform === 'win32' ? val.toLowerCase() : val;
}

function tokenizeCommandLine(cmdLine) {
  const str = String(cmdLine || '').trim();
  if (!str) return [];
  const tokens = [];
  let cur = '';
  let quote = '';
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (quote) {
      if (ch === quote) {
        quote = '';
      } else {
        cur += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (cur) {
        tokens.push(cur);
        cur = '';
      }
    } else {
      cur += ch;
    }
  }
  if (cur) tokens.push(cur);
  return tokens;
}

function parseHubCommandLine(cmdLine, platform = process.platform) {
  const tokens = tokenizeCommandLine(cmdLine);
  const workspacePaths = [];
  const seen = new Set();
  const pushWorkspace = raw => {
    const norm = normalizeWorkspacePath(raw, platform);
    if (norm && !seen.has(norm)) {
      seen.add(norm);
      workspacePaths.push(norm);
    }
  };

  let hubPort = null;
  let hasHubFlag = false;
  let subclientType = '';
  let overrideIdeName = '';

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const lower = tok.toLowerCase();
    if (lower === '--hub') {
      hasHubFlag = true;
    } else if (lower.startsWith('--hub-port=')) {
      const p = Number(tok.slice('--hub-port='.length));
      if (Number.isInteger(p) && p >= 1 && p <= 65535) hubPort = p;
    } else if (lower === '--hub-port' && i + 1 < tokens.length) {
      const p = Number(tokens[++i]);
      if (Number.isInteger(p) && p >= 1 && p <= 65535) hubPort = p;
    } else if (lower.startsWith('--add-dir=')) {
      pushWorkspace(tok.slice('--add-dir='.length));
    } else if (lower === '--add-dir' && i + 1 < tokens.length) {
      pushWorkspace(tokens[++i]);
    } else if (lower.startsWith('--workspace=')) {
      pushWorkspace(tok.slice('--workspace='.length));
    } else if (lower === '--workspace' && i + 1 < tokens.length) {
      pushWorkspace(tokens[++i]);
    } else if (lower.startsWith('--subclient_type=')) {
      subclientType = tok.slice('--subclient_type='.length).toLowerCase();
    } else if (lower === '--subclient_type' && i + 1 < tokens.length) {
      subclientType = String(tokens[++i] || '').toLowerCase();
    } else if (lower.startsWith('--override_ide_name=')) {
      overrideIdeName = tok.slice('--override_ide_name='.length).toLowerCase();
    } else if (lower === '--override_ide_name' && i + 1 < tokens.length) {
      overrideIdeName = String(tokens[++i] || '').toLowerCase();
    }
  }

  const rawLower = String(cmdLine || '').toLowerCase();
  let hostKind = 'unknown';
  if (/antigravity[\s_-]*ide/i.test(rawLower)) {
    hostKind = 'ide';
  } else if (/(?:^|[\\/])agy(?:\.exe)?\b/i.test(tokens[0] || rawLower) && hasHubFlag) {
    hostKind = 'vscode';
  } else if (rawLower.includes('language_server') && (subclientType === 'hub' || overrideIdeName === 'antigravity')) {
    hostKind = 'desktop';
  }

  return {
    hostKind,
    hubPort,
    workspacePaths
  };
}

function isWorkspacePathMatch(targetWorkspaceNorm, candidateNorm) {
  if (!targetWorkspaceNorm || !candidateNorm) return false;
  if (targetWorkspaceNorm === candidateNorm) return true;
  const withSlash = p => (p.endsWith('/') ? p : `${p}/`);
  return withSlash(targetWorkspaceNorm).startsWith(withSlash(candidateNorm))
    || withSlash(candidateNorm).startsWith(withSlash(targetWorkspaceNorm));
}

async function inspectProcessCommandLines(pids = [], options = {}) {
  if (typeof options?.inspectProcessCommandLines === 'function') {
    const injected = await options.inspectProcessCommandLines(pids);
    return injected instanceof Map ? injected : new Map(Object.entries(injected || {}).map(([k, v]) => [Number(k), String(v || '')]));
  }
  const cleanPids = Array.from(new Set((Array.isArray(pids) ? pids : []).map(Number).filter(n => Number.isInteger(n) && n > 0)));
  const out = new Map();
  if (cleanPids.length === 0) return out;

  const nowMs = Date.now();
  const usePidCache = options?.force !== true && options?.noCache !== true;
  const missingPids = [];
  if (usePidCache) {
    for (const pid of cleanPids) {
      const hit = pidCommandLineCache.get(pid);
      if (hit && (nowMs - hit.at) < PID_CMDLINE_CACHE_TTL_MS) {
        pidCommandLineCache.delete(pid);
        pidCommandLineCache.set(pid, hit);
        pidCommandLineStats.hits += 1;
        if (hit.cmdLine) out.set(pid, hit.cmdLine);
      } else {
        pidCommandLineStats.misses += 1;
        missingPids.push(pid);
      }
    }
    if (missingPids.length === 0) return out;
  } else {
    pidCommandLineStats.misses += cleanPids.length;
    missingPids.push(...cleanPids);
  }

  const platform = options?.platform || process.platform;
  const timeoutMs = Number.isFinite(Number(options?.timeoutMs)) ? Number(options.timeoutMs) : PROCESS_INSPECT_TIMEOUT_MS;
  const execFile = typeof options?.execFile === 'function' ? options.execFile : defaultExecFile;
  const sortedMissingPids = [...missingPids].sort((a, b) => a - b);
  const flightKey = `${platform}|${timeoutMs}|${usePidCache ? 1 : 0}|${sortedMissingPids.join(',')}`;
  const inFlightMap = getPidCommandLineInFlightMap(execFile);

  const cacheResult = (fetched) => {
    if (!usePidCache) return;
    const ts = Date.now();
    for (const pid of sortedMissingPids) {
      if (pidCommandLineCache.has(pid)) pidCommandLineCache.delete(pid);
      else if (pidCommandLineCache.size >= PID_CMDLINE_CACHE_MAX_ENTRIES) {
        const oldest = pidCommandLineCache.keys().next().value;
        if (oldest !== undefined) {
          pidCommandLineCache.delete(oldest);
          pidCommandLineStats.evictions += 1;
        }
      }
      pidCommandLineCache.set(pid, { at: ts, cmdLine: fetched.get(pid) || '' });
    }
  };

  let flight = inFlightMap.get(flightKey);
  if (!flight) {
    flight = (async () => {
      const fetched = new Map();
      if (platform === 'win32') {
        const filter = sortedMissingPids.map(pid => `ProcessId=${pid}`).join(' OR ');
        const psScript = `Get-CimInstance Win32_Process -Filter "${filter}" | Select-Object ProcessId, CommandLine | ConvertTo-Json -Compress`;
        await new Promise(resolve => {
          execFile(
            'powershell.exe',
            ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
            { timeout: timeoutMs, windowsHide: true, maxBuffer: 512 * 1024 },
            (err, stdout) => {
              if (!err && stdout && stdout.trim()) {
                try {
                  const parsed = JSON.parse(stdout.trim());
                  const rows = Array.isArray(parsed) ? parsed : [parsed];
                  for (const row of rows) {
                    const pid = Number(row?.ProcessId);
                    if (Number.isInteger(pid) && typeof row?.CommandLine === 'string' && row.CommandLine.trim()) {
                      fetched.set(pid, row.CommandLine.trim());
                    }
                  }
                } catch { }
              }
              resolve();
            }
          );
        });
      } else {
        await new Promise(resolve => {
          execFile(
            'ps',
            ['-o', 'pid=,args=', '-p', sortedMissingPids.join(',')],
            { timeout: timeoutMs, maxBuffer: 512 * 1024, windowsHide: true },
            (err, stdout) => {
              if (!err && stdout) {
                for (const line of stdout.split(/\r?\n/)) {
                  const m = line.match(/^\s*(\d+)\s+(.*)$/);
                  if (m) {
                    const pid = Number(m[1]);
                    if (Number.isInteger(pid) && m[2]) fetched.set(pid, m[2].trim());
                  }
                }
              }
              resolve();
            }
          );
        });
      }
      cacheResult(fetched);
      return fetched;
    })().finally(() => {
      if (inFlightMap.get(flightKey) === flight) {
        inFlightMap.delete(flightKey);
      }
    });
    inFlightMap.set(flightKey, flight);
  }

  const fetched = await flight;
  for (const [pid, cmdLine] of fetched.entries()) {
    out.set(pid, cmdLine);
  }
  return out;
}

function sanitizePublicHub(hub) {
  if (!hub || typeof hub !== 'object') return null;
  return {
    origin: hub.origin || null,
    httpsOrigin: hub.httpsOrigin || null,
    httpOrigin: hub.httpOrigin || null,
    httpsPort: hub.httpsPort ?? null,
    httpPort: hub.httpPort ?? null,
    pid: hub.pid ?? null,
    mtimeMs: Number(hub.mtimeMs) || 0,
    hostKind: hub.hostKind || 'unknown',
    hubPort: hub.hubPort ?? null,
    workspacePaths: Array.isArray(hub.workspacePaths) ? [...hub.workspacePaths] : [],
    workspaceMatched: Boolean(hub.workspaceMatched)
  };
}

function toFiniteNumberOrNull(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

const LAUNCH_CLI_BRIDGE_REQUEST_KEYS = [
  'cascadeId',
  'sessionId',
  'cwd',
  'model',
  'account',
  'email',
  'args',
  'cliPath',
  'hostBounds',
  'dryRun',
  'platform',
  'stateDir',
  'cliProfilesDir'
];

const LAUNCH_CLI_STORAGE_OVERRIDE_KEYS = [
  'stateDir',
  'cliProfilesDir',
  'homeDir',
  'agDir',
  'agCliDir',
  'settingsPath',
  'targetDir'
];

const LAUNCH_CLI_BRIDGE_RESULT_KEYS = [
  'dryRun',
  'code',
  'error',
  'cwd',
  'cwdSource',
  'model',
  'account',
  'keyringBypassed',
  'terminal',
  'terminalSpawned',
  'nativePlacement',
  'fallback',
  'fallbackReason',
  'cliAlive',
  'windowLocated',
  'isCentered',
  'isForeground',
  'pid'
];

function normalizePathForLockCompare(rawPath, platform = process.platform) {
  if (typeof rawPath !== 'string' || !rawPath.trim()) return '';
  const resolved = path.resolve(rawPath.trim());
  return platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function resolveLockedStorageContext(options = {}) {
  const stateDir = typeof options?.stateDir === 'string' && options.stateDir.trim()
    ? options.stateDir.trim()
    : '';
  const homeDir = typeof options?.homeDir === 'string' && options.homeDir.trim()
    ? options.homeDir.trim()
    : '';
  const daemonDir = typeof options?.daemonDir === 'string' && options.daemonDir.trim()
    ? options.daemonDir.trim()
    : '';
  const agDir = typeof options?.agDir === 'string' && options.agDir.trim()
    ? options.agDir.trim()
    : (stateDir || (homeDir ? path.join(homeDir, '.gemini', 'antigravity') : ''));
  const agCliDir = typeof options?.agCliDir === 'string' && options.agCliDir.trim()
    ? options.agCliDir.trim()
    : (homeDir
      ? path.join(homeDir, '.gemini', 'antigravity-cli')
      : (agDir ? path.join(path.dirname(path.resolve(agDir)), 'antigravity-cli') : ''));
  const cliProfilesDir = typeof options?.cliProfilesDir === 'string' && options.cliProfilesDir.trim()
    ? options.cliProfilesDir.trim()
    : (agCliDir ? path.join(agCliDir, 'profiles') : (stateDir ? path.join(stateDir, 'cli-profiles') : ''));
  const hasLockedRoot = Boolean(stateDir || homeDir);
  const hasStorageIsolation = Boolean(stateDir || homeDir || agDir || daemonDir);
  return {
    stateDir,
    homeDir,
    daemonDir,
    agDir,
    agCliDir,
    cliProfilesDir,
    hasLockedRoot,
    hasStorageIsolation
  };
}

function hasForbiddenLaunchCliStorageOverride(rawRequest, storageCtx) {
  if (!storageCtx?.hasLockedRoot || !rawRequest || typeof rawRequest !== 'object') return false;
  const expectedByKey = {
    stateDir: storageCtx.stateDir || storageCtx.agDir,
    cliProfilesDir: storageCtx.cliProfilesDir,
    homeDir: storageCtx.homeDir,
    agDir: storageCtx.agDir,
    agCliDir: storageCtx.agCliDir,
    settingsPath: '',
    targetDir: storageCtx.stateDir || storageCtx.agDir
  };
  for (const key of LAUNCH_CLI_STORAGE_OVERRIDE_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(rawRequest, key)) continue;
    const rawVal = rawRequest[key];
    if (rawVal === undefined || rawVal === null || rawVal === '') continue;
    if (typeof rawVal !== 'string') return true;
    const expected = expectedByKey[key];
    if (!expected) return true;
    if (normalizePathForLockCompare(rawVal) !== normalizePathForLockCompare(expected)) {
      return true;
    }
  }
  return false;
}

function sanitizeLaunchCliBridgeRequest(rawRequest, storageCtx = null) {
  if (!rawRequest || typeof rawRequest !== 'object') return {};
  const locked = Boolean(storageCtx && storageCtx.hasLockedRoot);
  const safe = {};
  for (const key of LAUNCH_CLI_BRIDGE_REQUEST_KEYS) {
    if (locked && (key === 'stateDir' || key === 'cliProfilesDir')) continue;
    if (rawRequest[key] !== undefined) {
      safe[key] = rawRequest[key];
    }
  }
  if (locked) {
    if (storageCtx.stateDir) safe.stateDir = storageCtx.stateDir;
    else if (storageCtx.agDir) safe.stateDir = storageCtx.agDir;
    if (storageCtx.homeDir) safe.homeDir = storageCtx.homeDir;
    if (storageCtx.agDir) safe.agDir = storageCtx.agDir;
    if (storageCtx.cliProfilesDir) safe.cliProfilesDir = storageCtx.cliProfilesDir;
  }
  return safe;
}

function sanitizeLaunchCliBridgeResult(rawResult) {
  if (!rawResult || typeof rawResult !== 'object') {
    return { ok: false, error: '启动 Antigravity CLI 失败' };
  }
  const safe = {
    ok: Boolean(rawResult.ok)
  };
  for (const key of LAUNCH_CLI_BRIDGE_RESULT_KEYS) {
    if (rawResult[key] !== undefined) {
      safe[key] = rawResult[key];
    }
  }
  if (Array.isArray(rawResult.args)) {
    safe.args = rawResult.args.filter(a => typeof a === 'string');
  }
  if (rawResult.modelContextPreference === null) {
    safe.modelContextPreference = null;
  } else if (rawResult.modelContextPreference && typeof rawResult.modelContextPreference === 'object') {
    safe.modelContextPreference = {
      mode: rawResult.modelContextPreference.mode ?? null,
      limitTokens: rawResult.modelContextPreference.limitTokens ?? null
    };
  }
  return safe;
}

async function discoverIdeHubs(options = {}) {
  const hasCustomDiscover = typeof options?.discoverLiveDaemonHubs === 'function';
  const hasCustomInspect = typeof options?.inspectProcessCommandLines === 'function';
  const hasCustomPidAlive = typeof options?.isPidAlive === 'function';
  const platform = options?.platform || process.platform;
  const targetWorkspaceNorm = normalizeWorkspacePath(options?.workspacePath || '', platform);
  const preferredHostKind = typeof options?.preferredHostKind === 'string' ? options.preferredHostKind.trim().toLowerCase() : 'vscode';
  const canUseMetaCache = !hasCustomDiscover && !hasCustomInspect && !hasCustomPidAlive
    && options?.force !== true && options?.noCache !== true;

  let metaCacheKey = '';
  let dirSignature = '';
  const nowMs = Date.now();
  if (canUseMetaCache) {
    dirSignature = computeDaemonDirMetadataSignature(options);
    metaCacheKey = `${platform}|${targetWorkspaceNorm}|${preferredHostKind}|${options?.skipProcessInspection === true ? '1' : '0'}|${options?.daemonDir || ''}|${options?.homeDir || ''}`;
    const hit = hubDiscoverySnapshotCache.get(metaCacheKey);
    if (hit && hit.dirSignature === dirSignature && (nowMs - hit.at) < HUB_DISCOVERY_CACHE_TTL_MS) {
      hubDiscoverySnapshotCache.delete(metaCacheKey);
      hubDiscoverySnapshotCache.set(metaCacheKey, hit);
      hubDiscoverySnapshotStats.hits += 1;
      return clonePublicHubs(hit.hubs);
    }
    hubDiscoverySnapshotStats.misses += 1;
  }

  const discoverFn = hasCustomDiscover
    ? options.discoverLiveDaemonHubs
    : localApi.discoverLiveDaemonHubs;
  const rawHubs = discoverFn(options) || [];
  if (!Array.isArray(rawHubs) || rawHubs.length === 0) {
    if (canUseMetaCache) {
      if (hubDiscoverySnapshotCache.size >= HUB_DISCOVERY_CACHE_MAX_ENTRIES) {
        const oldest = hubDiscoverySnapshotCache.keys().next().value;
        if (oldest !== undefined) {
          hubDiscoverySnapshotCache.delete(oldest);
          hubDiscoverySnapshotStats.evictions += 1;
        }
      }
      hubDiscoverySnapshotCache.set(metaCacheKey, { at: nowMs, dirSignature, hubs: [] });
    }
    return [];
  }

  const pids = rawHubs.map(h => Number(h?.pid)).filter(n => Number.isInteger(n) && n > 0);
  const cmdMap = options?.skipProcessInspection === true
    ? new Map()
    : await inspectProcessCommandLines(pids, options);

  const enriched = rawHubs.map(h => {
    const cmdLine = typeof h?.commandLine === 'string' ? h.commandLine : (cmdMap.get(Number(h?.pid)) || '');
    const parsedCmd = cmdLine
      ? parseHubCommandLine(cmdLine, platform)
      : { hostKind: h?.hostKind || 'unknown', hubPort: null, workspacePaths: Array.isArray(h?.workspacePaths) ? h.workspacePaths.map(p => normalizeWorkspacePath(p, platform)).filter(Boolean) : [] };
    const workspacePaths = parsedCmd.workspacePaths;
    const workspaceMatched = Boolean(
      targetWorkspaceNorm && workspacePaths.some(wp => isWorkspacePathMatch(targetWorkspaceNorm, wp))
    );
    return sanitizePublicHub({
      ...h,
      hostKind: parsedCmd.hostKind !== 'unknown' ? parsedCmd.hostKind : (h?.hostKind || 'unknown'),
      hubPort: parsedCmd.hubPort,
      workspacePaths,
      workspaceMatched
    });
  }).filter(Boolean);

  enriched.sort((a, b) => {
    if (a.workspaceMatched !== b.workspaceMatched) return a.workspaceMatched ? -1 : 1;
    if (preferredHostKind) {
      const aPref = a.hostKind === preferredHostKind;
      const bPref = b.hostKind === preferredHostKind;
      if (aPref !== bPref) return aPref ? -1 : 1;
    }
    return (b.mtimeMs - a.mtimeMs) || ((b.httpsPort || 0) - (a.httpsPort || 0));
  });

  if (canUseMetaCache) {
    if (hubDiscoverySnapshotCache.has(metaCacheKey)) {
      hubDiscoverySnapshotCache.delete(metaCacheKey);
    } else if (hubDiscoverySnapshotCache.size >= HUB_DISCOVERY_CACHE_MAX_ENTRIES) {
      const oldest = hubDiscoverySnapshotCache.keys().next().value;
      if (oldest !== undefined) {
        hubDiscoverySnapshotCache.delete(oldest);
        hubDiscoverySnapshotStats.evictions += 1;
      }
    }
    hubDiscoverySnapshotCache.set(metaCacheKey, {
      at: nowMs,
      dirSignature,
      hubs: clonePublicHubs(enriched)
    });
  }

  return enriched;
}

function parseTimestampMs(raw) {
  if (raw === undefined || raw === null || raw === '') return 0;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw > 1e12 ? raw : (raw > 1e9 ? raw * 1000 : raw);
  }
  const n = Number(raw);
  if (Number.isFinite(n) && n > 0) {
    return n > 1e12 ? n : (n > 1e9 ? n * 1000 : n);
  }
  const parsed = Date.parse(String(raw));
  return Number.isFinite(parsed) ? parsed : 0;
}

function extractSummaryWorkspacePath(summary, platform = process.platform) {
  if (!summary || typeof summary !== 'object') return '';
  const direct = summary.workspacePath || summary.workspace || summary.cwd || '';
  if (typeof direct === 'string' && direct.trim()) {
    return normalizeWorkspacePath(direct, platform);
  }
  const workspaces = Array.isArray(summary.workspaces) ? summary.workspaces : [];
  for (const ws of workspaces) {
    const candidate = typeof ws === 'string'
      ? ws
      : (ws?.workspaceFolderAbsoluteUri || ws?.workspaceUri || ws?.uri || ws?.path || ws?.cwd || '');
    const norm = normalizeWorkspacePath(candidate, platform);
    if (norm) return norm;
  }
  return '';
}

function getSummaryRawWorkspacePath(summary) {
  if (!summary || typeof summary !== 'object') return null;
  if (typeof summary.workspacePath === 'string' && summary.workspacePath.trim()) return summary.workspacePath.trim();
  const workspaces = Array.isArray(summary.workspaces) ? summary.workspaces : [];
  for (const ws of workspaces) {
    const raw = typeof ws === 'string'
      ? ws
      : (ws?.workspaceFolderAbsoluteUri || ws?.workspaceUri || ws?.uri || ws?.path || ws?.cwd || '');
    if (typeof raw === 'string' && raw.trim()) return raw.trim();
  }
  return null;
}

async function listIdeSessions(options = {}) {
  const platform = options?.platform || process.platform;
  const targetWorkspaceNorm = normalizeWorkspacePath(options?.workspacePath || '', platform);
  const hubs = await discoverIdeHubs(options);

  let targetHub = null;
  let targetOrigin = null;
  if (options?.origin) {
    const safeOrigin = localApi.normalizeLoopbackOrigin(options.origin);
    if (!safeOrigin) {
      return {
        ok: false,
        connected: false,
        error: '非法的本地回环服务地址',
        hubs,
        activeOrigin: null,
        activeSessionId: null,
        sessions: []
      };
    }
    targetOrigin = safeOrigin;
    targetHub = hubs.find(h => h.origin === safeOrigin || h.httpsOrigin === safeOrigin || h.httpOrigin === safeOrigin) || null;
  } else {
    targetHub = hubs[0] || null;
    targetOrigin = targetHub?.origin || null;
  }

  if (!targetOrigin) {
    return {
      ok: true,
      connected: false,
      hubs,
      activeOrigin: null,
      activeSessionId: null,
      sessions: []
    };
  }

  const connector = typeof options?.connect === 'function' ? options.connect : localApi.connect;
  try {
    const connectOpts = {
      origin: targetOrigin,
      ...(options?.daemonDir ? { daemonDir: options.daemonDir } : {}),
      ...(options?.homeDir ? { homeDir: options.homeDir } : {}),
      ...(typeof options?.isPidAlive === 'function' ? { isPidAlive: options.isPidAlive } : {}),
      ...(options?.authBootstrap !== undefined ? { authBootstrap: options.authBootstrap } : {}),
      ...(options?.allowDaemonFallback !== undefined ? { allowDaemonFallback: options.allowDaemonFallback } : {})
    };
    const api = await connector(connectOpts);
    const trajRes = await api.call('GetAllCascadeTrajectories', {});
    const summaries = trajRes?.trajectorySummaries && typeof trajRes.trajectorySummaries === 'object'
      ? trajRes.trajectorySummaries
      : {};

    const sessions = Object.entries(summaries).map(([id, summary]) => {
      const wsNorm = extractSummaryWorkspacePath(summary, platform);
      const rawWs = getSummaryRawWorkspacePath(summary);
      const workspaceMatched = Boolean(targetWorkspaceNorm && wsNorm && isWorkspacePathMatch(targetWorkspaceNorm, wsNorm));
      const lastModifiedMs = Math.max(
        parseTimestampMs(summary?.lastModifiedTime),
        parseTimestampMs(summary?.updatedAt),
        parseTimestampMs(summary?.createdTime),
        parseTimestampMs(summary?.lastStepTime)
      );
      return {
        id,
        title: String(summary?.summary || summary?.title || `Session ${id.slice(0, 8)}`).trim(),
        workspacePath: rawWs,
        workspaceNormalized: wsNorm || null,
        workspaceMatched,
        lastModifiedMs,
        stepCount: Number(summary?.stepCount || 0) || 0,
        status: summary?.status || null,
        origin: targetOrigin,
        hostKind: targetHub?.hostKind || 'unknown'
      };
    });

    sessions.sort((a, b) => {
      if (a.workspaceMatched !== b.workspaceMatched) return a.workspaceMatched ? -1 : 1;
      return (b.lastModifiedMs - a.lastModifiedMs) || a.id.localeCompare(b.id);
    });

    const explicitId = typeof options?.sessionId === 'string' ? options.sessionId.trim() : '';
    const strictWorkspace = options?.strictWorkspaceIsolation === true;
    const noWorkspaceFolder = !targetWorkspaceNorm;
    let activeSessionId = null;
    let workspaceUnmatched = false;
    if (explicitId) {
      const matched = sessions.find(s => s.id.toLowerCase() === explicitId.toLowerCase());
      activeSessionId = matched ? matched.id : explicitId;
    } else if (strictWorkspace) {
      if (!noWorkspaceFolder) {
        const wsMatched = sessions.find(s => s.workspaceMatched);
        if (wsMatched) {
          activeSessionId = wsMatched.id;
        } else {
          workspaceUnmatched = true;
        }
      }
    } else {
      activeSessionId = sessions[0]?.id || null;
    }

    return {
      ok: true,
      connected: true,
      hubs,
      activeOrigin: targetOrigin,
      activeHostKind: targetHub?.hostKind || 'unknown',
      activeSessionId,
      noWorkspaceFolder,
      workspaceUnmatched,
      sessions
    };
  } catch (err) {
    return {
      ok: false,
      connected: false,
      error: err?.message || String(err || '连接 Antigravity 本地服务失败'),
      hubs,
      activeOrigin: targetOrigin,
      activeHostKind: targetHub?.hostKind || 'unknown',
      activeSessionId: null,
      sessions: []
    };
  }
}

function resolveScanModelId(scanData) {
  if (!scanData || typeof scanData !== 'object') return null;
  const raw = scanData.latest?.model
    || scanData.latestCallRecord?.model
    || (Array.isArray(scanData.recentGeneratorCalls) && scanData.recentGeneratorCalls.length
      ? scanData.recentGeneratorCalls[scanData.recentGeneratorCalls.length - 1]?.model
      : null)
    || null;
  return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
}

function resolveRangeObjTokens(rangeObj) {
  if (!rangeObj || typeof rangeObj !== 'object') return null;
  const low = toFiniteNumberOrNull(rangeObj.low);
  const high = toFiniteNumberOrNull(rangeObj.high);
  if (high !== null && high > 0) {
    return (low !== null && low > 0) ? Math.round((low + high) / 2) : Math.round(high);
  }
  const tokens = toFiniteNumberOrNull(rangeObj.tokens);
  if (tokens !== null && tokens >= 0) {
    return Math.round(tokens);
  }
  const chars = toFiniteNumberOrNull(rangeObj.chars);
  if (chars !== null && chars > 0) {
    return Math.round(chars / 3.5);
  }
  return null;
}

function buildModelCandidateKeys(modelId, latest) {
  const rawValues = [
    modelId,
    latest?.modelId,
    latest?.modelRaw,
    latest?.model
  ];
  const keys = [];
  const seen = new Set();
  const pushKey = raw => {
    if (typeof raw !== 'string') return;
    const trimmed = raw.trim();
    if (!trimmed) return;
    const lower = trimmed.toLowerCase();
    const stripped = lower.replace(/^model_/, '');
    for (const k of [trimmed, lower, stripped]) {
      if (k && !seen.has(k)) {
        seen.add(k);
        keys.push(k);
      }
    }
  };
  for (const val of rawValues) pushKey(val);
  return keys;
}

function resolveScanTokenStats(scanData, modelId, settings = {}) {
  const latest = scanData?.latest || null;
  const latestCallRecord = scanData?.latestCallRecord || null;

  let usedTokens = null;
  if (latest && typeof latest === 'object') {
    const actual = toFiniteNumberOrNull(latest.actual);
    const postCompact = toFiniteNumberOrNull(latest.postCompactEstimate);
    const estimate = toFiniteNumberOrNull(latest.estimate);
    const used = toFiniteNumberOrNull(latest.used);
    if (actual !== null && actual >= 0) {
      usedTokens = Math.round(actual);
    } else if (postCompact !== null && postCompact >= 0) {
      usedTokens = Math.round(postCompact);
    } else if (estimate !== null && estimate > 0) {
      usedTokens = Math.round(estimate);
    } else if (used !== null && used >= 0) {
      usedTokens = Math.round(used);
    }
  }

  if (usedTokens === null && latestCallRecord && typeof latestCallRecord === 'object') {
    const ctxWin = toFiniteNumberOrNull(latestCallRecord.contextWindowTokens);
    const totalIn = latestCallRecord.hasInputCacheFields ? toFiniteNumberOrNull(latestCallRecord.totalInputTokens) : null;
    if (ctxWin !== null && ctxWin > 0) {
      usedTokens = Math.round(ctxWin);
    } else if (totalIn !== null && totalIn > 0) {
      usedTokens = Math.round(totalIn);
    }
  }

  if (usedTokens === null) {
    const rangeCandidates = [
      latest && (toFiniteNumberOrNull(latest.high) !== null || toFiniteNumberOrNull(latest.tokens) !== null || toFiniteNumberOrNull(latest.chars) !== null)
        ? latest
        : null,
      latest?.compacted ? scanData?.session?.postCompactActiveTotal : null,
      scanData?.session?.total
    ];
    for (const cand of rangeCandidates) {
      const val = resolveRangeObjTokens(cand);
      if (val !== null) {
        usedTokens = val;
        break;
      }
    }
  }
  let limitTokens = null;
  try {
    const hostBudgetCandidates = [
      latest?.budget,
      latest?.serviceLimit,
      scanData?.preCompactLatest?.budget,
      scanData?.preCompactLatest?.serviceLimit
    ];
    for (const cand of hostBudgetCandidates) {
      const n = toFiniteNumberOrNull(cand);
      if (n !== null && n > 0) {
        limitTokens = n;
        break;
      }
    }

    const candidateKeys = buildModelCandidateKeys(modelId, latest);
    const candidateLowerSet = new Set(candidateKeys.map(k => k.toLowerCase()));

    if (!limitTokens) {
      const prefs = settings?.contextPreferences && typeof settings.contextPreferences === 'object'
        ? settings.contextPreferences
        : {};
      const prefEntry = candidateLowerSet.size > 0
        ? Object.entries(prefs).find(([k, v]) => {
            if (!v || typeof v !== 'object') return false;
            const kl = String(k).trim().toLowerCase();
            return candidateLowerSet.has(kl) || candidateLowerSet.has(kl.replace(/^model_/, ''));
          })?.[1] || null
        : null;
      if (prefEntry && prefEntry.mode === 'fixed') {
        const prefLimit = toFiniteNumberOrNull(prefEntry.limitTokens ?? prefEntry.limit);
        if (prefLimit !== null && prefLimit > 0) {
          limitTokens = prefLimit;
        }
      }
      if (!limitTokens && settings?.contextUnifiedPreference?.mode === 'fixed') {
        const uniLimit = toFiniteNumberOrNull(settings.contextUnifiedPreference.limitTokens ?? settings.contextUnifiedPreference.limit);
        if (uniLimit !== null && uniLimit > 0) {
          limitTokens = uniLimit;
        }
      }
    }

    if (!limitTokens && candidateKeys.length > 0 && scanData?.modelCapabilitiesById && typeof scanData.modelCapabilitiesById === 'object') {
      let cap = null;
      for (const ck of candidateKeys) {
        if (scanData.modelCapabilitiesById[ck] && typeof scanData.modelCapabilitiesById[ck] === 'object') {
          cap = scanData.modelCapabilitiesById[ck];
          break;
        }
      }
      if (!cap) {
        for (const [k, v] of Object.entries(scanData.modelCapabilitiesById)) {
          if (!v || typeof v !== 'object') continue;
          const kl = String(k).trim().toLowerCase();
          if (candidateLowerSet.has(kl) || candidateLowerSet.has(kl.replace(/^model_/, ''))) {
            cap = v;
            break;
          }
        }
      }
      const capMax = toFiniteNumberOrNull(cap?.maxContextTokens ?? cap?.contextWindow ?? cap?.maxTokens);
      if (capMax !== null && capMax > 0) {
        limitTokens = capMax;
      }
    }
    if (!limitTokens && candidateLowerSet.size > 0 && Array.isArray(scanData?.cascadeModelConfigs)) {
      const matchedCfg = scanData.cascadeModelConfigs.find(cfg => {
        if (!cfg || typeof cfg !== 'object') return false;
        const cfgKeys = [cfg.modelId, cfg.modelOrAlias?.model, cfg.model, cfg.label]
          .filter(v => typeof v === 'string' && v.trim())
          .map(v => v.trim().toLowerCase());
        return cfgKeys.some(k => candidateLowerSet.has(k) || candidateLowerSet.has(k.replace(/^model_/, '')));
      });
      const cfgMax = toFiniteNumberOrNull(matchedCfg?.maxContextTokens ?? matchedCfg?.contextWindow ?? matchedCfg?.maxTokens);
      if (cfgMax !== null && cfgMax > 0) {
        limitTokens = cfgMax;
      }
    }
  } catch { }
  const latestPct = toFiniteNumberOrNull(latest?.percent);
  const usagePct = (usedTokens !== null && limitTokens !== null && limitTokens > 0)
    ? Math.min(100, Math.max(0, Math.round((usedTokens / limitTokens) * 1000) / 10))
    : (latestPct !== null ? Math.min(100, Math.max(0, Math.round(latestPct * 10) / 10)) : null);
  return { usedTokens, limitTokens, usagePct };
}

function summarizeQuotaSnapshot(quotaRes) {
  const snap = quotaRes?.snapshot || null;
  const rawDataFreshness = typeof quotaRes?.dataFreshness === 'string' && quotaRes.dataFreshness.trim()
    ? quotaRes.dataFreshness.trim()
    : null;
  const errorKind = typeof quotaRes?.errorKind === 'string'
    ? quotaRes.errorKind.trim().toLowerCase()
    : '';
  const isAccountMismatch = Boolean(
    quotaRes?.accountIdentityMismatch === true
    || quotaRes?.identityVerified === false
    || errorKind === 'account_mismatch'
    || errorKind === 'unverified_account'
    || rawDataFreshness === 'account_mismatch'
    || rawDataFreshness === 'unverified_identity'
  );
  const isStaleDiscarded = Boolean(
    quotaRes?.staleDiscarded === true
    || rawDataFreshness === 'stale_discarded'
  );

  if (isAccountMismatch || isStaleDiscarded) {
    const resolvedFreshness = rawDataFreshness || (
      isAccountMismatch
        ? (quotaRes?.identityVerified === false && quotaRes?.accountIdentityMismatch !== true
            ? 'unverified_identity'
            : 'account_mismatch')
        : 'stale_discarded'
    );
    return {
      quotaSummary: '未知',
      activePoolPct: null,
      lowestQuotaPct: null,
      lowQuotaWarning: false,
      syncState: isAccountMismatch ? 'mismatch' : 'stale',
      dataFreshness: resolvedFreshness,
      planTierSummary: null,
      pools: []
    };
  }

  const pools = Array.isArray(snap?.pools) ? snap.pools : [];
  let lowestQuotaPct = null;
  for (const pool of pools) {
    if (!pool || typeof pool !== 'object') continue;
    const pStatus = String(pool.status || '').trim().toLowerCase();
    if (pool.noPermission === true || pStatus === 'no_permission' || pStatus === 'unknown' || pStatus === 'error') {
      continue;
    }
    if (pool.primaryBucket?.isResetPassed === true || pool.isResetPassed === true) {
      continue;
    }
    const frac = toFiniteNumberOrNull(pool.remainingFraction);
    if (frac !== null && frac >= 0 && frac <= 1) {
      const pct = Math.round(frac * 1000) / 10;
      if (lowestQuotaPct === null || pct < lowestQuotaPct) {
        lowestQuotaPct = pct;
      }
    }
  }
  const activeFrac = toFiniteNumberOrNull(snap?.activePool?.remainingFraction);
  const activePoolPct = (activeFrac !== null && activeFrac >= 0 && activeFrac <= 1)
    ? Math.round(activeFrac * 1000) / 10
    : null;
  const quotaSummary = snap?.badgeText && snap.badgeText !== '未知'
    ? (snap.badgeTag ? `${snap.badgeText} (${snap.badgeTag})` : snap.badgeText)
    : (lowestQuotaPct !== null ? `${lowestQuotaPct}%` : '未知');
  const lowQuotaWarning = Boolean(
    snap?.activeStatus === 'exhausted'
    || snap?.activeStatus === 'low'
    || (lowestQuotaPct !== null && lowestQuotaPct <= 20)
  );

  const snapSyncState = typeof snap?.syncState === 'string' && snap.syncState.trim()
    ? snap.syncState.trim().toLowerCase()
    : 'unknown';
  const isNonLiveCache = typeof isNonLiveQuotaCacheResult === 'function'
    ? isNonLiveQuotaCacheResult(quotaRes)
    : Boolean(
        quotaRes?.fromCacheOnly === true
        || quotaRes?.cacheHit === true
        || quotaRes?.backoffActive === true
        || quotaRes?.forceRefreshFallback === true
      );
  const isBackoffOrCache = Boolean(
    quotaRes?.backoffActive === true
    || quotaRes?.fromCacheOnly === true
    || quotaRes?.cacheHit === true
    || quotaRes?.forceRefreshFallback === true
    || isNonLiveCache
  );
  const isTopLevelError = quotaRes?.ok === false;
  const hasQuotaReading = pools.length > 0 || (quotaSummary && quotaSummary !== '未知');

  let syncState = snapSyncState;
  if (snapSyncState === 'error' || (isTopLevelError && !hasQuotaReading && !isBackoffOrCache)) {
    syncState = 'error';
  } else if (snapSyncState === 'stale' || rawDataFreshness === 'error_fallback') {
    syncState = 'stale';
  } else if (isBackoffOrCache) {
    syncState = 'cached';
  } else if (isTopLevelError) {
    syncState = hasQuotaReading ? 'stale' : 'error';
  }

  const dataFreshness = rawDataFreshness || (quotaRes?.backoffActive === true ? 'backoff_cached' : null);

  return {
    quotaSummary,
    activePoolPct,
    lowestQuotaPct,
    lowQuotaWarning,
    syncState,
    dataFreshness,
    planTierSummary: quotaRes?.planTierSummary || null,
    pools: pools.map(p => ({
      poolKey: p.poolKey || null,
      title: p.title || null,
      percentText: p.percentText || null,
      remainingFraction: p.remainingFraction ?? null,
      status: p.status || 'unknown',
      countdownText: p.countdownText || null,
      windowShort: p.primaryBucket?.windowShort || null,
      buckets: Array.isArray(p.buckets)
        ? p.buckets.filter(Boolean).map(b => ({
          windowKey: b.windowKey || null,
          windowShort: b.windowShort || null,
          percentText: b.percentText || null,
          remainingFraction: b.remainingFraction ?? null,
          countdownText: b.countdownText || null
        }))
        : []
    }))
  };
}

async function buildIdeStatusSummary(options = {}) {
  const listFn = typeof options?.listIdeSessions === 'function' ? options.listIdeSessions : listIdeSessions;
  const collectFn = typeof options?.collect === 'function' ? options.collect : collect;
  const quotaFn = typeof options?.fetchQuotaSnapshotFromHost === 'function'
    ? options.fetchQuotaSnapshotFromHost
    : fetchQuotaSnapshotFromHost;
  const settingsFn = typeof options?.getPluginSettings === 'function' ? options.getPluginSettings : getPluginSettings;

  const sessionListing = await listFn(options);
  const activeOrigin = sessionListing.activeOrigin || null;
  const activeSessionId = sessionListing.activeSessionId || null;
  const activeSession = (sessionListing.sessions || []).find(s => s.id === activeSessionId) || null;
  const storageCtx = resolveLockedStorageContext(options);
  const settingsOpts = {
    ...(storageCtx.stateDir ? { stateDir: storageCtx.stateDir } : {}),
    ...(storageCtx.homeDir ? { homeDir: storageCtx.homeDir } : {})
  };
  const settings = (Object.keys(settingsOpts).length > 0 ? settingsFn(settingsOpts) : settingsFn()) || {};

  if (!activeOrigin) {
    return {
      ok: true,
      connected: false,
      activeOrigin: null,
      activeHostKind: null,
      activeSessionId: null,
      sessionTitle: null,
      workspacePath: options?.workspacePath || null,
      model: null,
      modelLabel: null,
      usedTokens: null,
      limitTokens: null,
      usagePct: null,
      quotaSummary: '未连接',
      activePoolPct: null,
      lowestQuotaPct: null,
      lowQuotaWarning: false,
      planTierSummary: null,
      pools: [],
      sessionCount: 0,
      backendVersion: PROJECT_VERSION,
      updatedAtMs: Date.now()
    };
  }

  const scanOpts = {
    force: options?.force === true,
    ...(storageCtx.stateDir ? { stateDir: storageCtx.stateDir } : {}),
    ...(storageCtx.homeDir ? { homeDir: storageCtx.homeDir } : {}),
    ...(storageCtx.agDir ? { agDir: storageCtx.agDir } : {}),
    ...(storageCtx.agCliDir ? { agCliDir: storageCtx.agCliDir } : {}),
    ...(storageCtx.daemonDir ? { daemonDir: storageCtx.daemonDir } : {}),
    ...(typeof options?.isPidAlive === 'function' ? { isPidAlive: options.isPidAlive } : {})
  };
  const scanPromise = activeSessionId
    ? Promise.resolve(collectFn(activeOrigin, activeSessionId, scanOpts)).catch(() => null)
    : Promise.resolve(null);
  const isManualRefresh = options?.manual === true;
  const quotaPromise = Promise.resolve(quotaFn({
    force: options?.force === true,
    manual: isManualRefresh,
    isBackground: options?.isBackground !== undefined ? options.isBackground === true : !isManualRefresh,
    enforceAutoQuotaGate: true,
    source: typeof options?.source === 'string' && options.source.trim()
      ? options.source.trim()
      : (isManualRefresh ? 'manual' : 'bg_poll'),
    origin: activeOrigin,
    backendSource: 'ide-bridge',
    ...(options?.connect ? { connect: options.connect } : {}),
    ...(storageCtx.daemonDir ? { daemonDir: storageCtx.daemonDir } : {}),
    ...(storageCtx.stateDir ? { stateDir: storageCtx.stateDir } : {}),
    ...(storageCtx.homeDir ? { homeDir: storageCtx.homeDir } : {}),
    ...(storageCtx.agDir ? { agDir: storageCtx.agDir } : {}),
    ...(typeof options?.isPidAlive === 'function' ? { isPidAlive: options.isPidAlive } : {})
  })).catch(() => null);

  const [scanData, quotaRes] = await Promise.all([scanPromise, quotaPromise]);
  const modelId = resolveScanModelId(scanData);
  const modelLabel = modelId
    ? ((typeof lookupModelDisplayLabel === 'function'
        ? lookupModelDisplayLabel(
            {
              model: scanData?.latest?.model || modelId,
              modelId: scanData?.latest?.modelId || modelId,
              modelRaw: scanData?.latest?.modelRaw || modelId
            },
            scanData?.cascadeModelConfigs || [],
            scanData?.modelCapabilitiesById || null
          )
        : null) || modelId)
    : null;
  const tokenStats = resolveScanTokenStats(scanData, modelId, settings);
  const quotaStats = summarizeQuotaSnapshot(quotaRes);

  return {
    ok: true,
    connected: Boolean(sessionListing.connected),
    activeOrigin,
    activeHostKind: sessionListing.activeHostKind || null,
    activeSessionId,
    noWorkspaceFolder: Boolean(sessionListing.noWorkspaceFolder),
    workspaceUnmatched: Boolean(sessionListing.workspaceUnmatched),
    sessionTitle: activeSession?.title || null,
    workspacePath: scanData?.workspacePath || activeSession?.workspacePath || options?.workspacePath || null,
    model: modelId,
    modelLabel,
    ...tokenStats,
    ...quotaStats,
    sessionCount: Array.isArray(sessionListing.sessions) ? sessionListing.sessions.length : 0,
    backendVersion: PROJECT_VERSION,
    updatedAtMs: Date.now()
  };
}

function createIdeBridge(options = {}) {
  const startedAt = Date.now();
  const buildId = getHostCoreBuildId(__dirname);
  const subscribers = new Set();
  const defaultWorkspacePath = typeof options?.workspacePath === 'string' ? options.workspacePath : null;
  const preferredHostKind = typeof options?.preferredHostKind === 'string' ? options.preferredHostKind : 'vscode';
  const defaultStrictWorkspaceIsolation = options?.strictWorkspaceIsolation === true;
  const ownedCliServers = new Set();
  let activeCliUiServer = null;
  let cliUiServerStartPromise = null;
  let disposed = false;
  let snapshotCacheEpoch = 0;
  const configuredSnapshotFiles = Array.isArray(options?.snapshotFiles)
    ? options.snapshotFiles.filter(p => typeof p === 'string' && p.trim())
    : [];
  const statusSnapshotCache = new Map();
  const bridgeSnapshotStats = { hits: 0, misses: 0 };

  function invalidateBridgeSnapshots() {
    snapshotCacheEpoch += 1;
    statusSnapshotCache.clear();
    if (configuredSnapshotFiles.length > 0) {
      invalidateIdeBridgeFileCache(configuredSnapshotFiles);
    }
  }

  function isManagedCliUiServerAlive(srv) {
    if (!srv || typeof srv !== 'object') return false;
    if (srv._closed === true || srv.closed === true) return false;
    if (srv.server && typeof srv.server === 'object' && typeof srv.server.listening === 'boolean') {
      return srv.server.listening;
    }
    if (typeof srv.listening === 'boolean') {
      return srv.listening;
    }
    return Boolean(srv.port || srv.baseUrl || srv.url);
  }

  function findLiveManagedCliUiServer() {
    if (activeCliUiServer && isManagedCliUiServerAlive(activeCliUiServer)) {
      return activeCliUiServer;
    }
    if (activeCliUiServer) {
      ownedCliServers.delete(activeCliUiServer);
      activeCliUiServer = null;
    }
    for (const srv of Array.from(ownedCliServers)) {
      if (isManagedCliUiServerAlive(srv)) {
        activeCliUiServer = srv;
        return srv;
      }
      ownedCliServers.delete(srv);
    }
    return null;
  }

  function registerManagedCliUiServer(srv) {
    if (!srv || typeof srv !== 'object') return;
    if (typeof srv.close === 'function') {
      ownedCliServers.add(srv);
    }
    activeCliUiServer = srv;
    if (srv.server && typeof srv.server.once === 'function') {
      srv.server.once('close', () => {
        ownedCliServers.delete(srv);
        if (activeCliUiServer === srv) activeCliUiServer = null;
      });
    }
  }

  const deps = {
    collect: options.collect || collect,
    collectTurnState: options.collectTurnState || collectTurnState,
    collectTokenHistoryAsync: options.collectTokenHistoryAsync || collectTokenHistoryAsync,
    hasCustomTokenHistoryResponse: typeof options.getTokenHistoryResponse === 'function',
    getTokenHistoryResponse: options.getTokenHistoryResponse || getTokenHistoryResponse,
    collectSessionTimelineAsync: options.collectSessionTimelineAsync || collectSessionTimelineAsync,
    fetchQuotaSnapshotFromHost: options.fetchQuotaSnapshotFromHost || fetchQuotaSnapshotFromHost,
    checkUpdateAsync: options.checkUpdateAsync || checkUpdateAsync,
    recordModelCallsAsync: options.recordModelCallsAsync || recordModelCallsAsync,
    getPluginSettings: options.getPluginSettings || getPluginSettings,
    savePluginSettings: options.savePluginSettings || savePluginSettingsAsync || savePluginSettings,
    launchCliSession: options.launchCliSession || launchCliSession,
    syncPricingCatalogAsync: options.syncPricingCatalogAsync || syncPricingCatalogAsync,
    discoverLiveDaemonHubs: options.discoverLiveDaemonHubs,
    inspectProcessCommandLines: options.inspectProcessCommandLines,
    connect: options.connect,
    getSharedAccountsManager: options.getSharedAccountsManager || getSharedAccountsManager,
    dispatchAccountsAction: options.dispatchAccountsAction || dispatchAccountsAction,
    mergeRendererTaskQuotaObservation: options.mergeRendererTaskQuotaObservation || null,
    syncDailyUsageCompareState: options.syncDailyUsageCompareState || null,
    quotaAutoStartAction: options.quotaAutoStartAction || null,
    getQuotaLedger: options.getQuotaLedger || null,
    startQuotaBoundaryClock: options.startQuotaBoundaryClock || null,
    startQuotaAutoStartHost: options.startQuotaAutoStartHost || null,
    projectMemoryRequest: options.projectMemoryRequest || null,
    getConnectorNames: options.getConnectorNames || null,
    personalInstructions: options.personalInstructions || null,
    getSessionExportMetaAsync: options.getSessionExportMetaAsync || null,
    exportSessionTranscriptAsync: options.exportSessionTranscriptAsync || null,
    revealLocalFileInManager: options.revealLocalFileInManager || null,
    openLocalFileSafe: options.openLocalFileSafe || null,
    openContextInventoryItemById: options.openContextInventoryItemById || null,
    probeLocalHtmlRisk: options.probeLocalHtmlRisk || null,
    electronShell: options.electronShell || null,
    handleComposerDraftsAction: options.handleComposerDraftsAction || null,
    startCliUiServer: options.startCliUiServer || null,
    openUrlInDefaultBrowser: options.openUrlInDefaultBrowser || null
  };

  const storageCtx = resolveLockedStorageContext(options);
  const openExternal = typeof options.openExternal === 'function' ? options.openExternal : null;
  const confirmAccountSwitch = typeof options.confirmAccountSwitch === 'function' ? options.confirmAccountSwitch : null;
  const restartHost = typeof options.restartHost === 'function' ? options.restartHost : null;

  function buildBridgeStorageOptions(extra = null) {
    const out = (extra && typeof extra === 'object' && !Array.isArray(extra)) ? { ...extra } : {};
    if (storageCtx.hasLockedRoot) {
      delete out.settingsPath;
      delete out.targetDir;
      delete out.ledgerPath;
    }
    if (storageCtx.stateDir) out.stateDir = storageCtx.stateDir;
    if (storageCtx.homeDir) out.homeDir = storageCtx.homeDir;
    if (storageCtx.agDir) out.agDir = storageCtx.agDir;
    if (storageCtx.agCliDir) out.agCliDir = storageCtx.agCliDir;
    if (storageCtx.daemonDir) out.daemonDir = storageCtx.daemonDir;
    if (typeof options.isPidAlive === 'function' && out.isPidAlive === undefined) {
      out.isPidAlive = options.isPidAlive;
    }
    return out;
  }

  function buildBridgeSettingsOptions(extra = null) {
    const safeExtra = typeof stripClientSettingsPathOverrides === 'function'
      ? stripClientSettingsPathOverrides(extra)
      : ((extra && typeof extra === 'object' && !Array.isArray(extra)) ? { ...extra } : {});
    const base = { ...safeExtra };
    delete base.settingsPath;
    delete base.targetDir;
    delete base.agDir;
    delete base.stateDir;
    delete base.homeDir;
    if (storageCtx.stateDir) base.stateDir = storageCtx.stateDir;
    if (storageCtx.homeDir) base.homeDir = storageCtx.homeDir;
    if (!storageCtx.stateDir && typeof options.agDir === 'string' && options.agDir.trim()) {
      base.agDir = options.agDir.trim();
    }
    return base;
  }

  function buildBridgeAccountsOptions(extra = {}) {
    return {
      ...extra,
      ...(storageCtx.stateDir ? { stateDir: storageCtx.stateDir } : {}),
      ...(storageCtx.homeDir ? { homeDir: storageCtx.homeDir } : {}),
      ...(storageCtx.daemonDir ? { daemonDir: storageCtx.daemonDir } : {})
    };
  }

  function buildBridgeExportOptions(extra = {}) {
    if (!storageCtx.hasStorageIsolation) return extra;
    return {
      ...extra,
      ...(storageCtx.homeDir ? { homeDir: storageCtx.homeDir } : {}),
      ...(storageCtx.agDir ? { appDataDir: storageCtx.agDir } : {}),
      ...(storageCtx.stateDir ? { stateDir: storageCtx.stateDir } : {}),
      includeWsl: false
    };
  }

  function emitEvent(event) {
    if (disposed || !event || typeof event !== 'object') return;
    for (const fn of Array.from(subscribers)) {
      try {
        fn(event);
      } catch { }
    }
  }

  function subscribe(listener) {
    if (disposed || typeof listener !== 'function') return () => {};
    subscribers.add(listener);
    return () => subscribers.delete(listener);
  }

  function resolveEffectiveOrigin(requestedOrigin, fallbackOrigin = null) {
    if (requestedOrigin) {
      const safe = localApi.normalizeLoopbackOrigin(requestedOrigin);
      if (!safe) return null;
      return safe;
    }
    return fallbackOrigin || null;
  }

  async function resolveOriginOrDefault(request = {}) {
    const explicit = resolveEffectiveOrigin(request?.origin);
    if (explicit) return explicit;
    const hubs = await discoverIdeHubs({
      workspacePath: request?.workspacePath ?? defaultWorkspacePath,
      preferredHostKind: request?.preferredHostKind ?? preferredHostKind,
      discoverLiveDaemonHubs: deps.discoverLiveDaemonHubs,
      inspectProcessCommandLines: deps.inspectProcessCommandLines,
      daemonDir: options.daemonDir,
      homeDir: options.homeDir,
      isPidAlive: options.isPidAlive
    });
    return hubs[0]?.origin || null;
  }

  async function connectQuotaOrigin({ origin }) {
    const selected = localApi.normalizeLoopbackOrigin(origin);
    if (!selected) throw Error('invalid_quota_origin');
    const client = await (deps.connect || localApi.connect)({
      origin: selected, allowDaemonFallback: false,
      resolveCsrfToken: requested => localApi.normalizeLoopbackOrigin(requested) === selected
        ? localApi.resolveDaemonHubForOrigin(selected, {
            daemonDir: options.daemonDir, homeDir: options.homeDir, isPidAlive: options.isPidAlive
          }) : null
    });
    if (client?.origin !== selected) throw Error('quota_origin_changed');
    return client;
  }

  async function dispatch(routePath, rawBody = {}, ctx = {}) {
    if (disposed) {
      return {
        ok: false,
        statusCode: 410,
        code: 'BRIDGE_DISPOSED',
        error: 'IDE 桥接器已释放'
      };
    }
    const cleanRoute = String(routePath || '').trim();
    const request = rawBody && typeof rawBody === 'object' ? rawBody : {};

    if (UNSUPPORTED_IDE_ROUTES.includes(cleanRoute)) {
      return {
        ok: false,
        supported: false,
        code: 'UNSUPPORTED_IN_IDE_HOST',
        route: cleanRoute,
        error: '当前 IDE 宿主模式不支持该桌面端专属功能'
      };
    }

    if (cleanRoute === '/runtime-info') {
      const hubs = await discoverIdeHubs({
        workspacePath: request?.workspacePath ?? defaultWorkspacePath,
        preferredHostKind,
        discoverLiveDaemonHubs: deps.discoverLiveDaemonHubs,
        inspectProcessCommandLines: deps.inspectProcessCommandLines,
        daemonDir: options.daemonDir,
        homeDir: options.homeDir,
        isPidAlive: options.isPidAlive
      });
      return {
        ok: true,
        backendVersion: PROJECT_VERSION,
        hostBuildId: buildId,
        backendSource: 'ide-bridge',
        pid: process.pid,
        startedAt,
        capabilities: { ...IDE_BRIDGE_CAPABILITIES },
        origins: hubs.map(h => h.origin).filter(Boolean),
        hubs
      };
    }

    if (cleanRoute === '/ide-sessions') {
      return await listIdeSessions({
        workspacePath: request?.workspacePath !== undefined ? request.workspacePath : defaultWorkspacePath,
        preferredHostKind: request?.preferredHostKind ?? preferredHostKind,
        strictWorkspaceIsolation: request?.strictWorkspaceIsolation !== undefined
          ? request.strictWorkspaceIsolation === true
          : defaultStrictWorkspaceIsolation,
        origin: request?.origin,
        sessionId: request?.sessionId,
        discoverLiveDaemonHubs: deps.discoverLiveDaemonHubs,
        inspectProcessCommandLines: deps.inspectProcessCommandLines,
        connect: deps.connect,
        daemonDir: options.daemonDir,
        homeDir: options.homeDir,
        isPidAlive: options.isPidAlive
      });
    }

    if (cleanRoute === '/ide-status-summary') {
      const watchFiles = Array.isArray(request?.snapshotFiles) && request.snapshotFiles.length > 0
        ? request.snapshotFiles.filter(p => typeof p === 'string' && p.trim())
        : configuredSnapshotFiles;
      const reqWorkspace = request?.workspacePath !== undefined ? request.workspacePath : defaultWorkspacePath;
      const reqHostKind = request?.preferredHostKind ?? preferredHostKind;
      const reqStrict = request?.strictWorkspaceIsolation !== undefined
        ? request.strictWorkspaceIsolation === true
        : defaultStrictWorkspaceIsolation;
      const summaryCacheKey = watchFiles.length > 0
        ? `${reqWorkspace || ''}|${reqHostKind}|${reqStrict ? '1' : '0'}|${request?.origin || ''}|${request?.sessionId || ''}|${watchFiles.join(';')}`
        : '';
      const fileSig = (summaryCacheKey && request?.force !== true)
        ? buildFilesMetadataSignature(watchFiles)
        : null;
      if (summaryCacheKey && fileSig) {
        const hit = statusSnapshotCache.get(summaryCacheKey);
        if (hit && hit.signature === fileSig) {
          statusSnapshotCache.delete(summaryCacheKey);
          statusSnapshotCache.set(summaryCacheKey, hit);
          bridgeSnapshotStats.hits += 1;
          return cloneSnapshotValue(hit.summary);
        }
        bridgeSnapshotStats.misses += 1;
      }

      const reqCacheEpoch = snapshotCacheEpoch;
      const summary = await buildIdeStatusSummary({
        workspacePath: reqWorkspace,
        preferredHostKind: reqHostKind,
        strictWorkspaceIsolation: reqStrict,
        origin: request?.origin,
        sessionId: request?.sessionId,
        force: request?.force === true,
        manual: request?.manual === true,
        ...(request?.isBackground !== undefined ? { isBackground: request.isBackground === true } : {}),
        ...(typeof request?.source === 'string' ? { source: request.source } : {}),
        discoverLiveDaemonHubs: deps.discoverLiveDaemonHubs,
        inspectProcessCommandLines: deps.inspectProcessCommandLines,
        connect: deps.connect,
        collect: deps.collect,
        fetchQuotaSnapshotFromHost: deps.fetchQuotaSnapshotFromHost,
        getPluginSettings: deps.getPluginSettings,
        daemonDir: storageCtx.daemonDir || undefined,
        stateDir: storageCtx.stateDir || undefined,
        homeDir: storageCtx.homeDir || undefined,
        agDir: storageCtx.agDir || undefined,
        agCliDir: storageCtx.agCliDir || undefined,
        isPidAlive: options.isPidAlive
      });

      if (!disposed && reqCacheEpoch === snapshotCacheEpoch && summaryCacheKey && fileSig && summary && summary.ok !== false) {
        if (statusSnapshotCache.has(summaryCacheKey)) {
          statusSnapshotCache.delete(summaryCacheKey);
        } else if (statusSnapshotCache.size >= 32) {
          const oldest = statusSnapshotCache.keys().next().value;
          if (oldest !== undefined) statusSnapshotCache.delete(oldest);
        }
        statusSnapshotCache.set(summaryCacheKey, {
          signature: fileSig,
          summary: cloneSnapshotValue(summary)
        });
      }
      return summary;
    }

    if (cleanRoute === '/get-settings') {
      const safeRequest = typeof stripClientSettingsPathOverrides === 'function'
        ? stripClientSettingsPathOverrides(request)
        : (request || {});
      return deps.getPluginSettings(buildBridgeSettingsOptions(safeRequest));
    }

    if (cleanRoute === '/visual-explain-config') {
      const { handleVisualExplainConfig } = require('./meter-rehydrate');
      return handleVisualExplainConfig(rawBody, {
        homeDir: options.homeDir, stateDir: options.stateDir, geminiMdPath: options.geminiMdPath
      });
    }
    if (cleanRoute === '/visual-explain-env') {
      const { handleVisualExplainEnv } = require('./meter-rehydrate');
      return handleVisualExplainEnv(rawBody, {
        homeDir: options.homeDir, stateDir: options.stateDir, geminiMdPath: options.geminiMdPath
      });
    }
    if (cleanRoute === '/save-settings') {
      const safeRequest = typeof stripClientSettingsPathOverrides === 'function'
        ? stripClientSettingsPathOverrides(request)
        : (request || {});
      const saveOpts = buildBridgeSettingsOptions();
      const result = Object.keys(saveOpts).length > 0
        ? await deps.savePluginSettings(safeRequest, saveOpts)
        : await deps.savePluginSettings(safeRequest);
      if (result && result.ok !== false && result.skipped !== true) {
        invalidateBridgeSnapshots();
        emitEvent({ type: 'settings-updated', ts: Date.now() });
      }
      return result;
    }

    if (cleanRoute === '/token-history') {
      const histOpts = buildBridgeStorageOptions({
        force: request?.force === true,
        knownRevision: request?.knownRevision,
        knownAccountKey: request?.knownAccountKey,
        ...(storageCtx.hasStorageIsolation ? { includeWsl: false } : {})
      });
      if (!deps.hasCustomTokenHistoryResponse && storageCtx.hasStorageIsolation) {
        const data = await deps.collectTokenHistoryAsync(histOpts);
        const accountKey = data?.accountKey ? String(data.accountKey) : null;
        if (shouldSkipTokenHistoryRefresh({
          force: request?.force === true,
          knownRevision: request?.knownRevision,
          revision: data?.revision,
          knownAccountKey: request?.knownAccountKey,
          accountKey
        })) {
          return { ok: true, unchanged: true, revision: data?.revision, accountKey };
        }
        return { ok: true, data };
      }
      return await deps.getTokenHistoryResponse(histOpts);
    }

    if (cleanRoute === '/record-calls') {
      const rawCalls = Array.isArray(request.calls) ? request.calls : [];
      if (rawCalls.length > MAX_RECORD_CALLS) {
        return {
          ok: false,
          statusCode: 400,
          error: `单次入账记录数超出上限（最多 ${MAX_RECORD_CALLS} 条）`
        };
      }
      const calls = rawCalls
        .filter(item => item && typeof item === 'object' && !Array.isArray(item))
        .map(item => {
          if (typeof item.source !== 'string') return item;
          const normSrc = item.source.trim().toLowerCase();
          if (normSrc === 'cli') return { ...item, source: 'cli' };
          if (normSrc === 'ide') return { ...item, source: 'ide' };
          if (normSrc === 'desktop') return { ...item, source: 'desktop' };
          return item;
        });
      let recOpts = buildBridgeStorageOptions();
      try {
        const mgr = deps.getSharedAccountsManager(buildBridgeAccountsOptions({ origin: await resolveOriginOrDefault(request) }));
        const ov = mgr.getOverviewState();
        const activeEmail = ov?.activeAccountEmail || null;
        const sessions = Array.isArray(ov?.accountSessions) ? ov.accountSessions : [];
        const openSess = activeEmail
          ? sessions.slice().reverse().find(s => String(s.email).toLowerCase() === String(activeEmail).toLowerCase() && s.endAtMs == null)
          : null;
        recOpts = buildBridgeStorageOptions({
          accountSessions: sessions,
          ...(activeEmail ? {
            confirmedAccountEmail: activeEmail,
            liveConfirmedAccount: {
              email: activeEmail,
              verifiedAtMs: openSess?.lastVerifiedAtMs || Date.now(),
              sessionStartMs: openSess?.startAtMs || Date.now()
            }
          } : {})
        });
      } catch { }
      const resCall = await deps.recordModelCallsAsync(calls, recOpts);
      if (resCall && typeof resCall === 'object' && resCall.ok === false) {
        return {
          ok: false,
          statusCode: 500,
          changed: false,
          error: resCall.error || '入账落盘失败',
          ...(resCall.phase ? { phase: resCall.phase } : {}),
          ...(resCall.code ? { code: resCall.code } : {})
        };
      }
      const changed = (resCall && typeof resCall === 'object') ? !!resCall.changed : !!resCall;
      if (changed) {
        invalidateBridgeSnapshots();
        emitEvent({ type: 'usage-recorded', ts: Date.now() });
      }
      return { ok: true, changed };
    }

    if (cleanRoute === '/quota-autostart-action') {
      const quotaAutoStartActionFn = deps.quotaAutoStartAction || require('./meter-collector').quotaAutoStartAction;
      const origin = await resolveOriginOrDefault(request);
      return await quotaAutoStartActionFn(request, buildBridgeStorageOptions(origin ? { origin } : {}));
    }
    if (cleanRoute === '/record-task-quota') {
      const payloadStr = JSON.stringify(request || {});
      if (Buffer.byteLength(payloadStr, 'utf8') > 64 * 1024) {
        return { ok: false, statusCode: 400, error: 'payload_too_large' };
      }
      const mergeTaskQuota = deps.mergeRendererTaskQuotaObservation
        || require('./meter-collector').mergeRendererTaskQuotaObservation;
      const taskQuotaPayload = request && typeof request === 'object' ? request : {};
      const out = storageCtx.hasStorageIsolation
        ? mergeTaskQuota(taskQuotaPayload, buildBridgeStorageOptions())
        : mergeTaskQuota(taskQuotaPayload);
      if (out && out.ok === false && out.statusCode === undefined) {
        return { statusCode: 400, ...out };
      }
      if (out && out.ok !== false) {
        invalidateBridgeSnapshots();
      }
      return out;
    }

    if (cleanRoute === '/sync-daily-usage-compare') {
      const payloadStr = JSON.stringify(request || {});
      if (Buffer.byteLength(payloadStr, 'utf8') > 512 * 1024) {
        return { ok: false, statusCode: 400, error: 'payload_too_large' };
      }
      const syncDaily = deps.syncDailyUsageCompareState
        || require('./meter-collector').syncDailyUsageCompareState;
      const dailyPayload = request && typeof request === 'object' ? request : {};
      const out = storageCtx.hasStorageIsolation
        ? syncDaily(dailyPayload, buildBridgeStorageOptions())
        : syncDaily(dailyPayload);
      if (out && out.ok === false && out.statusCode === undefined) {
        return { statusCode: 400, ...out };
      }
      if (out && out.ok !== false) {
        invalidateBridgeSnapshots();
      }
      return out;
    }

    if (cleanRoute === '/connector-names') {
      const getConnectors = deps.getConnectorNames || require('./meter-storage').getConnectorNames;
      return storageCtx.homeDir ? await getConnectors(storageCtx.homeDir) : await getConnectors();
    }

    if (cleanRoute === '/personal-instructions') {
      const getPersonalInst = deps.personalInstructions || require('./meter-storage').personalInstructions;
      return storageCtx.homeDir ? getPersonalInst(request, storageCtx.homeDir) : getPersonalInst(request);
    }

    if (cleanRoute === '/project-memory') {
      const origin = await resolveOriginOrDefault(request);
      if (!origin) {
        return { ok: false, code: 'no-project' };
      }
      const reqProjectMem = deps.projectMemoryRequest || require('./meter-collector').projectMemoryRequest;
      return await reqProjectMem(origin, request, buildBridgeStorageOptions({
        projectMemoryLocal: true,
        pluginMode: true
      }));
    }

    if (cleanRoute === '/export-session-meta') {
      const getExportMeta = deps.getSessionExportMetaAsync
        || require('./meter-session-export').getSessionExportMetaAsync;
      const cid = request?.conversationId || request?.sessionId || '';
      const out = storageCtx.hasStorageIsolation
        ? await getExportMeta(cid, buildBridgeExportOptions())
        : await getExportMeta(cid);
      return {
        ...(out || {}),
        backendVersion: PROJECT_VERSION,
        backendSource: 'ide-bridge'
      };
    }

    if (cleanRoute === '/export-session') {
      const exportTranscript = deps.exportSessionTranscriptAsync
        || require('./meter-session-export').exportSessionTranscriptAsync;
      const expPayload = { ...(request || {}), returnContent: true };
      const out = storageCtx.hasStorageIsolation
        ? await exportTranscript(expPayload, buildBridgeExportOptions())
        : await exportTranscript(expPayload);
      return {
        ...(out || {}),
        backendVersion: PROJECT_VERSION,
        backendSource: 'ide-bridge'
      };
    }

    if (cleanRoute === '/reveal-local-file') {
      const revealFile = deps.revealLocalFileInManager || require('./meter-file-reveal').revealLocalFileInManager;
      const rawUri = typeof request === 'string' ? request : (request?.uri || request?.path || '');
      const trimmedUri = String(rawUri || '').trim();
      const literalPath = !/^file:/i.test(trimmedUri)
        && !/^https?:\/\//i.test(trimmedUri)
        && !/(?::\d+(?::\d+)?|#L\d+(?:-L?\d+)?)$/i.test(trimmedUri);
      const effectiveUri = literalPath && !/[\x00-\x1f\x7f]/.test(String(rawUri || '')) ? trimmedUri : rawUri;
      const out = await runPublicFileAction(() => revealFile(effectiveUri, { electronShell: deps.electronShell || null, literalPath }), 'reveal_failed');
      return {
        ...(out || {}),
        backendVersion: PROJECT_VERSION,
        backendSource: 'ide-bridge'
      };
    }

    if (cleanRoute === '/open-local-file') {
      const openFile = deps.openLocalFileSafe || require('./meter-file-reveal').openLocalFileSafe;
      const rawUri = typeof request === 'string' ? request : (request?.uri || request?.path || request?.url || '');
      const mode = (request && typeof request === 'object' && typeof request.mode === 'string') ? request.mode : 'default';
      const trimmedUri = String(rawUri || '').trim();
      const literalPath = !/^file:/i.test(trimmedUri)
        && !/^https?:\/\//i.test(trimmedUri)
        && !/(?::\d+(?::\d+)?|#L\d+(?:-L?\d+)?)$/i.test(trimmedUri);
      const effectiveUri = literalPath && !/[\x00-\x1f\x7f]/.test(String(rawUri || '')) ? trimmedUri : rawUri;
      const out = await runPublicFileAction(() => openFile(effectiveUri, { mode, electronShell: deps.electronShell || null, literalPath }));
      return {
        ...(out || {}),
        backendVersion: PROJECT_VERSION,
        backendSource: 'ide-bridge'
      };
    }

    if (cleanRoute === '/probe-local-html') {
      const probeHtml = deps.probeLocalHtmlRisk || require('./meter-file-reveal').probeLocalHtmlRisk;
      const rawUri = typeof request === 'string' ? request : (request?.uri || request?.path || '');
      const out = await runPublicFileAction(() => probeHtml(rawUri, {}), 'probe_failed');
      return {
        ...(out || {}),
        backendVersion: PROJECT_VERSION,
        backendSource: 'ide-bridge'
      };
    }

    if (cleanRoute === '/workspace-fs' || cleanRoute === '/read-workspace-file' || cleanRoute === '/write-workspace-file') {
      const { handleWorkspaceFsAction, readWorkspaceFile, writeWorkspaceFile } = require('./meter-workspace-fs');
      const wsOpts = deps.electronShell ? { electronShell: deps.electronShell } : {};
      const out = cleanRoute === '/read-workspace-file'
        ? readWorkspaceFile(request, wsOpts)
        : cleanRoute === '/write-workspace-file'
          ? writeWorkspaceFile(request, wsOpts)
          : await handleWorkspaceFsAction(request, wsOpts);
      return { ...out, backendVersion: PROJECT_VERSION, backendSource: 'ide-bridge' };
    }

    if (cleanRoute === '/composer-drafts') {
      const collectorMod = require('./meter-collector');
      const baseDraftRunner = deps.handleComposerDraftsAction || collectorMod.handleComposerDraftsAction;
      const draftRunner = storageCtx.hasStorageIsolation
        ? (req, opt) => baseDraftRunner(req, buildBridgeStorageOptions(opt))
        : (deps.handleComposerDraftsAction || undefined);
      const out = await collectorMod.dispatchComposerDrafts(request, draftRunner);
      return {
        ...(out || {}),
        backendVersion: PROJECT_VERSION,
        backendSource: 'ide-bridge'
      };
    }

    if (cleanRoute === '/list-sibling-media' || cleanRoute === '/read-local-media') {
      const { handleMediaRequest } = require('./meter-media-preview');
      const out = await handleMediaRequest(cleanRoute, request, ctx.origin, { allowOriginless: true });
      return { ...out, backendVersion: PROJECT_VERSION, backendSource: 'ide-bridge' };
    }
    if (cleanRoute === '/open-external') {
      const rawUrl = String(typeof request === 'string' ? request : (request?.url || '')).trim();
      let parsedUrl = null;
      if (rawUrl && !/[\r\n\t\x00-\x1f\x7f]/.test(rawUrl)) {
        try { parsedUrl = new URL(rawUrl); } catch { }
      }
      if (!parsedUrl || (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:')) {
        return { ok: false, error: '仅允许打开 http/https 外部链接' };
      }
      if (typeof openExternal === 'function') {
        const opened = await openExternal(parsedUrl.href);
        return {
          ok: Boolean(opened !== false),
          opened: Boolean(opened !== false),
          url: parsedUrl.href
        };
      }
      return {
        ok: false,
        opened: false,
        error: '未配置外部链接打开回调'
      };
    }

    if (cleanRoute === '/sync-pricing') {
      return await deps.syncPricingCatalogAsync(buildBridgeStorageOptions({ force: request?.force !== false }));
    }

    if (cleanRoute === '/check-update') {
      return await deps.checkUpdateAsync(buildBridgeStorageOptions({
        force: request?.force === true,
        allowBetaUpdates: typeof request?.allowBetaUpdates === 'boolean' ? request.allowBetaUpdates : undefined,
        currentVersion: PROJECT_VERSION,
        liveOnly: true
      }));
    }

    if (cleanRoute === '/launch-cli') {
      if (hasForbiddenLaunchCliStorageOverride(request, storageCtx)) {
        return {
          ok: false,
          statusCode: 403,
          code: 'STORAGE_OVERRIDE_FORBIDDEN',
          error: '禁止覆盖桥接实例锁定的存储目录'
        };
      }
      const safeRequest = sanitizeLaunchCliBridgeRequest(request, storageCtx);
      const rawResult = await deps.launchCliSession(safeRequest);
      return sanitizeLaunchCliBridgeResult(rawResult);
    }

    if (cleanRoute === '/open-dashboard-browser') {
      const cliUiMod = (deps.startCliUiServer && deps.openUrlInDefaultBrowser) ? null : require('./meter-cli-ui');
      const startServerFn = deps.startCliUiServer || cliUiMod.startCliUiServer;
      const openBrowserFn = deps.openUrlInDefaultBrowser || cliUiMod?.openUrlInDefaultBrowser;
      const rawSid = typeof request?.sessionId === 'string' ? request.sessionId.trim() : '';
      const cleanSid = (rawSid && !/[/\\]|\.\./.test(rawSid)) ? rawSid : '';
      const rawSrc = typeof request?.source === 'string' ? request.source.trim().toLowerCase() : 'desktop';
      const cleanSrc = (rawSrc === 'cli' || rawSrc === 'desktop') ? rawSrc : 'desktop';
      const inTestEnv = String(process.env.AG_METER_TEST_MODE || '').trim() === '1'
        || Boolean(process.env.NODE_TEST_CONTEXT);
      const shouldOpenExternal = request?.openExternal === true && !inTestEnv;
      let srv = findLiveManagedCliUiServer();
      let reused = Boolean(srv);
      if (!srv) {
        if (!cliUiServerStartPromise) {
          cliUiServerStartPromise = Promise.resolve(
            startServerFn({ host: '127.0.0.1', port: 0, open: shouldOpenExternal })
          ).then(startedSrv => {
            if (disposed) {
              try { startedSrv?.close?.(); } catch { }
              return null;
            }
            registerManagedCliUiServer(startedSrv);
            return startedSrv;
          }).finally(() => {
            cliUiServerStartPromise = null;
          });
        } else {
          reused = true;
        }
        srv = await cliUiServerStartPromise;
        if (disposed || !srv) {
          if (srv && disposed) {
            try { srv.close?.(); } catch { }
          }
          return {
            ok: false,
            statusCode: 410,
            code: 'BRIDGE_DISPOSED',
            error: 'IDE 桥接器已释放'
          };
        }
      }
      const baseUrl = srv?.baseUrl || srv?.url || `http://127.0.0.1:${srv?.port || 56780}`;
      const dashboardUrl = cleanSid
        ? `${baseUrl}/?sessionId=${encodeURIComponent(cleanSid)}&source=${encodeURIComponent(cleanSrc)}`
        : baseUrl;
      if (reused && shouldOpenExternal) {
        if (typeof openExternal === 'function') {
          try { await openExternal(dashboardUrl); } catch { }
        } else if (typeof openBrowserFn === 'function') {
          try { openBrowserFn(dashboardUrl); } catch { }
        }
      }
      return {
        ok: true,
        reused,
        baseUrl,
        url: dashboardUrl,
        port: srv?.port || null,
        pid: srv?.pid || null,
        sessionId: cleanSid || null,
        source: cleanSrc,
        openedExternal: shouldOpenExternal
      };
    }

    if (cleanRoute === '/context-env-inventory') {
      const { collectContextEnvInventory } = require('./meter-collector');
      const wsPath = request?.workspacePath !== undefined ? request.workspacePath : defaultWorkspacePath;
      const invOpts = {
        force: request?.force === true,
        workspacePath: wsPath,
        dbContext: null
      };
      if (options.homeDir) {
        invOpts.geminiRoot = path.join(options.homeDir, '.gemini');
        invOpts.agentsRoot = path.join(options.homeDir, '.agents');
      }
      const inventory = collectContextEnvInventory(invOpts);
      return {
        ok: true,
        inventory
      };
    }

    if (cleanRoute === '/read-context-item') {
      const { readContextInventoryItemById } = require('./meter-collector');
      const itemId = typeof request === 'string' ? request : (request?.itemId || '');
      return readContextInventoryItemById(itemId);
    }

    if (cleanRoute === '/reveal-context-item') {
      const { revealContextInventoryItemById } = require('./meter-collector');
      const itemId = typeof request === 'string' ? request : (request?.itemId || '');
      return runPublicFileAction(() => revealContextInventoryItemById(itemId, {}), 'reveal_failed');
    }

    if (cleanRoute === '/open-context-item') {
      const { resolveContextInventoryItemPathById, openContextInventoryItemById } = require('./meter-collector');
      const itemId = typeof request === 'string' ? request : (request?.itemId || '');
      const rawMode = (request && typeof request === 'object' && typeof request.mode === 'string') ? request.mode.trim() : '';
      const preferExternal = Boolean(request && typeof request === 'object' && request.preferExternal === true);
      if (request?.intent === 'editor' || (!preferExternal && !rawMode)) {
        const resolved = resolveContextInventoryItemPathById(itemId, { forOpen: true });
        if (!resolved.ok) return resolved;
        if (typeof options.openContextItem !== 'function') {
          return { ok: false, openedInEditor: false, errorCode: 'editor_unavailable' };
        }
        let opened = false;
        try {
          opened = (await options.openContextItem(resolved.realPath, resolved.entry)) !== false;
        } catch {
          opened = false;
        }
        return {
          ok: Boolean(opened),
          openedInEditor: Boolean(opened),
          status: opened ? 'opened_in_editor' : 'open_failed',
          ...(opened ? {} : { errorCode: 'open_failed' }),
          itemId: resolved.entry.itemId,
          kind: resolved.entry.kind
        };
      }
      const openItemFn = deps.openContextInventoryItemById || openContextInventoryItemById;
      const openOpts = { mode: rawMode || 'default' };
      if (typeof deps.openLocalFileSafe === 'function') openOpts.openLocalFileSafe = deps.openLocalFileSafe;
      const out = await runPublicFileAction(() => openItemFn(itemId, openOpts));
      return {
        ...(out || {}),
        backendVersion: PROJECT_VERSION,
        backendSource: 'ide-bridge'
      };
    }

    if (cleanRoute === '/read-session-file') {
      const { readSessionTouchedFile } = require('./meter-collector');
      return readSessionTouchedFile(request && typeof request === 'object' ? request : {});
    }

    if (cleanRoute === '/accounts-overview') {
      const origin = await resolveOriginOrDefault(request);
      const mgr = deps.getSharedAccountsManager(buildBridgeAccountsOptions({ origin }));
      await mgr.detectCurrentActiveAccount();
      return mgr.getOverviewState();
    }

    if (cleanRoute === '/accounts-action') {
      const act = String(request?.action || '').trim();
      if (IDE_BLOCKED_ACCOUNT_ACTIONS.includes(act)) {
        return {
          ok: false,
          supported: false,
          code: 'UNSUPPORTED_IN_IDE_HOST',
          route: cleanRoute,
          action: act,
          error: 'IDE 扩展模式下不支持后台自动切号或实验性保活，请使用界面手动切号并重载窗口'
        };
      }

      const origin = await resolveOriginOrDefault(request);
      const mgr = deps.getSharedAccountsManager(buildBridgeAccountsOptions({
        origin,
        ...(openExternal ? { openExternal } : {})
      }));

      if (act === 'switch') {
        if (!restartHost) {
          return {
            ok: false,
            supported: false,
            code: 'UNSUPPORTED_IN_IDE_HOST',
            route: cleanRoute,
            action: act,
            error: '当前 IDE 桥接模式未配置窗口重载钩子，请在 VS Code 扩展界面或宿主侧切换账号'
          };
        }
        const targetEmail = String(request?.email || '').trim().toLowerCase();
        if (!targetEmail) {
          return {
            ok: false,
            error: '未指定目标账号邮箱',
            overview: mgr.getOverviewState()
          };
        }
        if (confirmAccountSwitch) {
          const ovBefore = mgr.getOverviewState();
          const confirmed = await confirmAccountSwitch({
            email: targetEmail,
            activeEmail: ovBefore?.activeAccountEmail || null
          });
          if (!confirmed) {
            return {
              ok: false,
              cancelled: true,
              reason: 'user_cancelled_restart',
              overview: ovBefore
            };
          }
        }
        const out = await deps.dispatchAccountsAction(mgr, request, {
          openExternal,
          requiresClientRestart: true,
          allowManualRestartPending: false,
          restartClient: () => restartHost({ reason: 'account_switch', email: targetEmail })
        });
        if (out?.ok) {
          invalidateBridgeSnapshots();
          emitEvent({ type: 'accounts-updated', action: act, email: targetEmail, ts: Date.now() });
        }
        return out;
      }

      if (IDE_SAFE_ACCOUNT_ACTIONS.includes(act)) {
        const out = await deps.dispatchAccountsAction(mgr, request, { openExternal });
        if (out?.ok && ['import_current', 'import_tools', 'oauth_login', 'remove', 'refresh_quota'].includes(act)) {
          invalidateBridgeSnapshots();
          emitEvent({ type: 'accounts-updated', action: act, ts: Date.now() });
        }
        return out;
      }

      return {
        ok: false,
        error: `未知账号操作: ${act || '(空)'}`,
        overview: mgr.getOverviewState()
      };
    }

    if (cleanRoute === '/get-quota-ledger') {
      const getQuotaLedgerFn = deps.getQuotaLedger || require('./meter-collector').getQuotaLedger;
      return storageCtx.hasStorageIsolation
        ? await getQuotaLedgerFn(request, buildBridgeStorageOptions())
        : await getQuotaLedgerFn(request);
    }
    if (cleanRoute === '/quota') {
      const origin = await resolveOriginOrDefault(request);
      if (!origin) {
        return {
          ok: false,
          error: '未检测到运行中的 Antigravity 本地服务'
        };
      }
      const resData = await deps.fetchQuotaSnapshotFromHost(buildBridgeStorageOptions({
        force: request?.force === true,
        manual: request?.manual === true,
        isBackground: request?.isBackground === true,
        resetKey: typeof request?.resetKey === 'string' ? request.resetKey : '',
        enforceAutoQuotaGate: true,
        source: typeof request?.source === 'string' ? request.source : undefined,
        origin,
        backendSource: 'ide-bridge',
        currentModel: request?.currentModel || null,
        browsePoolKey: request?.browsePoolKey || null,
        ...(deps.connect ? { connect: deps.connect } : {})
      }));
      const { _raw, ...safeData } = resData || {};
      try {
        const mgr = deps.getSharedAccountsManager(buildBridgeAccountsOptions({ origin }));
        const isCachedQuota = typeof isNonLiveQuotaCacheResult === 'function' ? isNonLiveQuotaCacheResult(resData) : false;
        const isInvalidQuotaIdentity = Boolean(
          resData?.staleDiscarded === true ||
          resData?.accountIdentityMismatch === true ||
          resData?.identityVerified === false ||
          resData?.errorKind === 'account_mismatch' ||
          resData?.errorKind === 'unverified_account'
        );
        const sourceEmail = (!isCachedQuota && !isInvalidQuotaIdentity)
          ? (resData?.email || _raw?.planStatus?.email || _raw?.userStatus?.email || _raw?.email || null)
          : null;
        const ovBeforeQuotaSync = mgr.getOverviewState?.();
        if (!isCachedQuota && !isInvalidQuotaIdentity && sourceEmail && ovBeforeQuotaSync?.pendingRestartTargetEmail) {
          await mgr.detectCurrentActiveAccount();
        }
        const activeDetectedEmail = sourceEmail || (await mgr.detectCurrentActiveAccount())?.email || null;
        const trustCtx = deriveTrustedAutoSwitchQuotaContext({
          res: resData,
          raw: _raw,
          activeEmail: activeDetectedEmail
        });
        if (!isCachedQuota && !isInvalidQuotaIdentity && trustCtx.trusted && trustCtx.email && resData?.snapshot) {
          mgr.syncActiveHostQuotaSnapshot(resData, trustCtx.email);
        }
      } catch { }
      emitEvent({ type: 'quota-updated', origin, ts: Date.now() });
      return {
        ok: true,
        data: {
          ...safeData,
          backendVersion: PROJECT_VERSION,
          backendSource: 'ide-bridge'
        },
        accountSyncResult: null
      };
    }

    if (cleanRoute === '/session-timeline') {
      const origin = await resolveOriginOrDefault(request);
      if (!origin) {
        return { ok: false, error: '未检测到运行中的 Antigravity 本地服务' };
      }
      const opts = request?.options && typeof request.options === 'object' ? request.options : request;
      const safeOpts = buildBridgeStorageOptions({
        origin,
        force: opts?.force === true,
        ...(storageCtx.hasStorageIsolation ? { includeWsl: false } : {}),
        ...(Array.isArray(opts?.liveSteps) ? { liveSteps: opts.liveSteps } : {}),
        ...(Array.isArray(opts?.liveCalls) ? { liveCalls: opts.liveCalls } : {}),
        ...(Array.isArray(opts?.cascadeModelConfigs) ? { cascadeModelConfigs: opts.cascadeModelConfigs } : {}),
        ...(opts?.userStatus && typeof opts.userStatus === 'object' ? { userStatus: opts.userStatus } : {})
      });
      const data = await deps.collectSessionTimelineAsync(request?.id || '', safeOpts);
      return {
        ok: true,
        data: {
          ...(data || {}),
          backendVersion: PROJECT_VERSION,
          backendSource: 'ide-bridge'
        }
      };
    }

    if (cleanRoute === '/turn-state') {
      const origin = await resolveOriginOrDefault(request);
      if (!origin) {
        return { ok: false, error: '未检测到运行中的 Antigravity 本地服务' };
      }
      const data = storageCtx.hasStorageIsolation
        ? await deps.collectTurnState(origin, request?.id || '', buildBridgeStorageOptions())
        : await deps.collectTurnState(origin, request?.id || '');
      return {
        ok: true,
        data: {
          ...(data || {}),
          backendVersion: PROJECT_VERSION,
          backendSource: 'ide-bridge'
        }
      };
    }

    if (cleanRoute === '/scan') {
      const origin = await resolveOriginOrDefault(request);
      if (!origin) {
        return { ok: false, error: '未检测到运行中的 Antigravity 本地服务' };
      }
      const data = await deps.collect(origin, request?.id || '', buildBridgeStorageOptions({ force: request?.force === true }));
      emitEvent({ type: 'scan-updated', origin, sessionId: request?.id || null, ts: Date.now() });
      return {
        ok: true,
        data: {
          ...(data || {}),
          backendVersion: PROJECT_VERSION,
          backendSource: 'ide-bridge'
        }
      };
    }

    return {
      ok: false,
      statusCode: 404,
      code: 'UNKNOWN_ROUTE',
      route: cleanRoute,
      error: `未知的桥接路由: ${cleanRoute}`
    };
  }

  function resolveBridgeAutoStartActiveAccount(origin) {
    const mgr = deps.getSharedAccountsManager(buildBridgeAccountsOptions({ origin, preserveAuthHooks: true }));
    const overview = mgr.getOverviewState();
    if (mgr.isSwitchInFlight?.() || overview?.switchInProgress || overview?.pendingManualRestart
      || overview?.pendingRestartTargetEmail) return null;
    return (Array.isArray(overview?.accounts) ? overview.accounts : []).find(a => a.isActive && !a.pendingManualRestart) || null;
  }

  async function resolveBridgeBoundaryActiveAccount() {
    const origins = [await resolveOriginOrDefault()].filter(Boolean);
    for (const origin of origins) {
      const safeOrigin = localApi.normalizeLoopbackOrigin(origin);
      if (!safeOrigin) continue;
      const active = resolveBridgeAutoStartActiveAccount(safeOrigin);
      if (!active?.email || active.suspended || active.authInvalid || active.validationRequired) continue;
      const scope = `acct_${crypto.createHash('sha256').update(String(active.email).trim().toLowerCase()).digest('hex').slice(0, 16)}`;
      return { origin: safeOrigin, accountScopeKey: scope };
    }
    return null;
  }

  const startQuotaBoundaryClockFn = deps.startQuotaBoundaryClock || require('./meter-collector').startQuotaBoundaryClock;
  const startQuotaAutoStartHostFn = deps.startQuotaAutoStartHost || require('./meter-collector').startQuotaAutoStartHost;
  const stopQuotaClock = startQuotaBoundaryClockFn(buildBridgeStorageOptions({
    getOrigins: async () => [await resolveOriginOrDefault()].filter(Boolean),
    connect: connectQuotaOrigin,
    ...(storageCtx.hasStorageIsolation ? { resolveActive: resolveBridgeBoundaryActiveAccount } : {})
  }));
  const quotaAutoStartHost = startQuotaAutoStartHostFn(buildBridgeStorageOptions({
    getOrigins: async () => [await resolveOriginOrDefault()].filter(Boolean),
    connect: connectQuotaOrigin,
    ...(storageCtx.hasStorageIsolation ? { resolveActive: resolveBridgeAutoStartActiveAccount } : {})
  }));
  function dispose() {
    if (disposed) return;
    disposed = true;
    snapshotCacheEpoch += 1;
    stopQuotaClock();
    quotaAutoStartHost.dispose();
    statusSnapshotCache.clear();
    subscribers.clear();
    activeCliUiServer = null;
    for (const srv of Array.from(ownedCliServers)) {
      try { srv.close?.(); } catch { }
    }
    ownedCliServers.clear();
  }

  return {
    capabilities: { ...IDE_BRIDGE_CAPABILITIES },
    dispatch,
    subscribe,
    emitEvent,
    invalidateSnapshotCache: invalidateBridgeSnapshots,
    getSnapshotCacheStats: () => ({
      size: statusSnapshotCache.size,
      hits: bridgeSnapshotStats.hits,
      misses: bridgeSnapshotStats.misses
    }),
    dispose
  };
}

function timingSafeTokenEqual(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string' || !expected) return false;
  const bufA = Buffer.from(provided, 'utf8');
  const bufB = Buffer.from(expected, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isAllowedLoopbackBridgeOrigin(trimmed) {
  const match = LOOPBACK_ORIGIN_RE.exec(trimmed);
  if (!match) return false;
  if (match[1] !== undefined) {
    const portNum = Number(match[1]);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) return false;
  }
  return true;
}

function isAllowedBridgeOrigin(rawOrigin, extraAllowedOrigins = []) {
  if (!rawOrigin) return true;
  const trimmed = String(rawOrigin).trim();
  if (!trimmed) return true;
  if (isAllowedLoopbackBridgeOrigin(trimmed) || VSCODE_WEBVIEW_ORIGIN_RE.test(trimmed)) return true;
  if (Array.isArray(extraAllowedOrigins) && extraAllowedOrigins.includes(trimmed)) return true;
  return false;
}

function extractRequestToken(req, urlObj) {
  const headerToken = req.headers['x-ag-context-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) {
    return headerToken.trim();
  }
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  if (req.method === 'GET' && urlObj?.searchParams) {
    const qToken = urlObj.searchParams.get('token');
    if (typeof qToken === 'string' && qToken.trim()) {
      return qToken.trim();
    }
  }
  return '';
}

async function startIdeBridgeServer(options = {}) {
  const bridge = options.bridge || createIdeBridge(options);
  const ownsBridge = !options.bridge;
  const token = (typeof options.token === 'string' && options.token.trim())
    ? options.token.trim()
    : crypto.randomBytes(32).toString('hex');
  const port = Number.isInteger(Number(options.port)) && Number(options.port) >= 0 ? Number(options.port) : 0;
  const allowedOrigins = Array.isArray(options.allowedOrigins) ? options.allowedOrigins : [];
  const sseKeepAliveMs = Number.isFinite(Number(options.sseKeepAliveMs)) && Number(options.sseKeepAliveMs) > 0
    ? Number(options.sseKeepAliveMs)
    : 25000;
  const sseClients = new Set();

  const isSseWritable = (res) => Boolean(res && !res.writableEnded && !res.destroyed && (!res.socket || !res.socket.destroyed));

  const server = http.createServer(async (req, res) => {
    const rawOrigin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
    if (rawOrigin && !isAllowedBridgeOrigin(rawOrigin, allowedOrigins)) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: '不允许的请求来源' }));
      return;
    }
    if (rawOrigin) {
      res.setHeader('Access-Control-Allow-Origin', rawOrigin);
      res.setHeader('Access-Control-Allow-Private-Network', 'true');
      res.setHeader('Vary', 'Origin');
    }

    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-AG-Context-Token, Authorization');
      res.writeHead(204);
      res.end();
      return;
    }

    let urlObj;
    try {
      urlObj = new URL(req.url || '/', 'http://127.0.0.1');
    } catch {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: '非法请求地址' }));
      return;
    }

    const reqToken = extractRequestToken(req, urlObj);
    if (!timingSafeTokenEqual(reqToken, token)) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: '本地桥接鉴权失败' }));
      return;
    }

    if (req.method === 'GET' && urlObj.pathname === '/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'Referrer-Policy': 'no-referrer'
      });
      let cleaned = false;
      let clientUnsubscribe = null;
      let clientKeepAliveTimer = null;
      const socket = req.socket || res.socket || null;
      const clientRecord = { res, cleanup: null };
      const cleanupClient = () => {
        if (cleaned) return;
        cleaned = true;
        sseClients.delete(clientRecord);
        if (clientKeepAliveTimer) {
          clearInterval(clientKeepAliveTimer);
          clientKeepAliveTimer = null;
        }
        if (typeof clientUnsubscribe === 'function') {
          const fn = clientUnsubscribe;
          clientUnsubscribe = null;
          try { fn(); } catch { }
        }
        req.removeListener('close', cleanupClient);
        req.removeListener('aborted', cleanupClient);
        res.removeListener('close', cleanupClient);
        res.removeListener('finish', cleanupClient);
        res.removeListener('error', cleanupClient);
        if (socket) {
          socket.removeListener('end', cleanupClient);
          socket.removeListener('close', cleanupClient);
          socket.removeListener('error', cleanupClient);
        }
      };
      clientRecord.cleanup = cleanupClient;
      const safeWriteSse = (chunk) => {
        if (cleaned || !isSseWritable(res)) {
          cleanupClient();
          return false;
        }
        try {
          res.write(chunk);
          return true;
        } catch {
          cleanupClient();
          return false;
        }
      };
      const sendEventToClient = (eventName, payload) => {
        const frame = `${eventName ? `event: ${eventName}\n` : ''}data: ${JSON.stringify(payload)}\n\n`;
        return safeWriteSse(frame);
      };
      sseClients.add(clientRecord);
      req.on('close', cleanupClient);
      req.on('aborted', cleanupClient);
      res.on('close', cleanupClient);
      res.on('finish', cleanupClient);
      res.on('error', cleanupClient);
      if (socket) {
        socket.on('end', cleanupClient);
        socket.on('close', cleanupClient);
        socket.on('error', cleanupClient);
      }
      clientUnsubscribe = bridge.subscribe(event => {
        sendEventToClient(event?.type || 'message', event);
      });
      clientKeepAliveTimer = setInterval(() => {
        safeWriteSse(': keepalive\n\n');
      }, sseKeepAliveMs);
      if (typeof clientKeepAliveTimer.unref === 'function') clientKeepAliveTimer.unref();
      sendEventToClient('ready', { ok: true, backendVersion: PROJECT_VERSION, ts: Date.now() });
      return;
    }

    if (req.method !== 'POST' || !ALLOWED_IDE_BRIDGE_ROUTES.includes(urlObj.pathname)) {
      res.writeHead(req.method === 'POST' ? 404 : 405, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: '不支持的路由或请求方法' }));
      return;
    }

    const chunks = [];
    let bodyBytes = 0;
    let exceeded = false;
    req.on('data', chunk => {
      if (exceeded) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      bodyBytes += buf.length;
      if (bodyBytes > MAX_BODY_BYTES) {
        exceeded = true;
        chunks.length = 0;
        req.pause();
        res.writeHead(413, { 'Content-Type': 'application/json', Connection: 'close' });
        res.end(JSON.stringify({ ok: false, error: '请求体积超出限制（最大 1MB）' }), () => {
          try { req.destroy(); } catch { }
        });
        return;
      }
      chunks.push(buf);
    });

    req.on('end', async () => {
      if (exceeded) return;
      try {
        const body = chunks.length > 0 ? Buffer.concat(chunks, bodyBytes).toString('utf8') : '';
        const payload = body ? JSON.parse(body) : {};
        const result = await bridge.dispatch(urlObj.pathname, payload, { origin: rawOrigin || null });
        const statusCode = Number.isInteger(result?.statusCode) ? result.statusCode : 200;
        const cleanResult = (result && typeof result === 'object' && 'statusCode' in result)
          ? (({ statusCode: _omit, ...rest }) => rest)(result)
          : result;
        res.writeHead(statusCode, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(cleanResult));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: err?.message || '内部处理异常' }));
      }
    });
  });

  await new Promise((resolve, reject) => {
    const onErr = err => {
      server.removeListener('listening', onListen);
      reject(err);
    };
    const onListen = () => {
      server.removeListener('error', onErr);
      resolve();
    };
    server.once('error', onErr);
    server.once('listening', onListen);
    server.listen(port, '127.0.0.1');
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  const baseUrl = `http://127.0.0.1:${actualPort}`;

  let closed = false;
  async function close() {
    if (closed) return;
    closed = true;
    for (const client of Array.from(sseClients)) {
      try { client.cleanup?.(); } catch { }
      if (client.res && !client.res.writableEnded && !client.res.destroyed) {
        try { client.res.end(); } catch { }
      }
    }
    sseClients.clear();
    if (ownsBridge) {
      try { bridge.dispose(); } catch { }
    }
    await new Promise(resolve => {
      try {
        server.close(() => resolve());
        if (typeof server.closeAllConnections === 'function') {
          server.closeAllConnections();
        }
      } catch {
        resolve();
      }
    });
  }

  return {
    port: actualPort,
    baseUrl,
    token,
    bridge,
    close
  };
}

module.exports = {
  IDE_BRIDGE_CAPABILITIES,
  UNSUPPORTED_IDE_ROUTES,
  SUPPORTED_IDE_ROUTES,
  ALLOWED_IDE_BRIDGE_ROUTES,
  IDE_SAFE_ACCOUNT_ACTIONS,
  IDE_BLOCKED_ACCOUNT_ACTIONS,
  normalizeWorkspacePath,
  parseHubCommandLine,
  inspectProcessCommandLines,
  discoverIdeHubs,
  listIdeSessions,
  buildIdeStatusSummary,
  createIdeBridge,
  startIdeBridgeServer,
  isAllowedBridgeOrigin,
  sanitizeLaunchCliBridgeResult,
  readJsonFileSnapshotCached,
  readTextFileSnapshotCached,
  invalidateIdeBridgeFileCache,
  clearIdeBridgeSnapshotCache,
  clearIdeBridgeCacheForTest,
  getIdeBridgeSnapshotCacheStats,
  getIdeBridgeCacheStats
};
