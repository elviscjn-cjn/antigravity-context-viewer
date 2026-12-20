'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const https = require('https');
const { normalizeLoopbackOrigin } = require('./local-api');
const { fileURLToPath } = require('url');
const { spawn, spawnSync, execFile } = require('child_process');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const origDateNow = Date.now;
const origFsMethods = {
  readFileSync: fs.readFileSync,
  writeFileSync: fs.writeFileSync,
  copyFileSync: fs.copyFileSync,
  renameSync: fs.renameSync,
  readdirSync: fs.readdirSync,
  statSync: fs.statSync,
  existsSync: fs.existsSync
};
const {
  safeWriteJsonSync,
  renameFileWithTransientRetrySync,
  unlinkTempWithDeferredRetry,
  safeReadJsonSync,
  readLedgerJsonStreamingSync,
  streamLedgerCallsSync,
  readLedgerCallSlicesSync,
  computeFileHeadTailFingerprintSync,
  cleanupStaleLedgerTempFiles,
  cleanupStalePluginDataTempFiles,
  writeMapJsonStreamingSync,
  getPricingLedgerSqlitePath,
  getPricingLedgerColdArchivePath,
  getSqliteWriteEpoch,
  ensureSqliteLedgerMigratedSync,
  readSqliteLedgerAllSync,
  readSqliteColdArchiveAllSync,
  forEachSqliteLedgerCallSync,
  forEachSqliteLedgerHotCallsSync,
  forEachSqliteLedgerCallsInWindowSync,
  lookupSqliteLedgerCallsSync,
  upsertSqliteLedgerCallsSync,
  writeSqliteLedgerAllSync,
  querySqliteLedgerByCascadeIdsSync,
  querySqliteColdArchiveByCascadeIdsSync,
  exportSqliteLedgerToJsonSync,
  archiveOldSqliteLedgerCallsSync,
  withFileLockSync,
  withFileLockAsync
} = require('./meter-storage');

const LARGE_LEDGER_STREAM_BYTES = 4 * 1024 * 1024;
const LARGE_LEDGER_LOCK_CACHE_BYTES = 2 * 1024 * 1024;
const LARGE_LEDGER_STREAM_CALLS = 2000;
const SQLITE_LEDGER_AUTO_MIGRATE_BYTES = 256 * 1024;
const MAX_IPC_SPEED_RECORDS = 5000;
const TRANSCRIPT_DISK_CACHE_WRITE_INTERVAL_MS = 60000;
const TOKEN_HISTORY_SNAPSHOT_WRITE_INTERVAL_MS = 30000;

function isDiskFileDueForThrottledWrite(filePath, minIntervalMs, fsImpl = fs) {
  if (!filePath || !(minIntervalMs > 0)) return true;
  try {
    if (!fsImpl.existsSync(filePath)) return true;
    const st = fsImpl.statSync(filePath);
    if (!st || !st.isFile()) return true;
    return (Date.now() - Number(st.mtimeMs || 0)) >= minIntervalMs;
  } catch {
    return true;
  }
}
const {
  buildCliProxyEnv,
  detectProxyConfig,
  parseAndValidateProxyUrl,
  matchesNoProxy,
  redactProxyUrl,
  openSocks5Tunnel,
  openHttpConnectTunnel,
  requestWithProxyTunnel,
  classifyRequestTimeoutPhase,
  sanitizeDiagnosticErrorText
} = require('./meter-proxy');
const {
  conversationWorkspaces,
  extractWorkspacePathFromUri,
  extractWorkspaceFromTrajectory,
  extractWorkspaceFromTranscriptFile,
  resolveCliExecutable,
  resolveCliWorkspace,
  launchCliSession
} = require('./meter-cli-launcher');
const {
  analyzeBinaryAsync: getContextUnlockStatus,
  analyzeBinary,
  analyzeBinaryAsync,
  applyUnlock: applyContextUnlock,
  applyUnlockAsync: applyContextUnlockAsync,
  restoreUnlock: restoreContextUnlock,
  restoreUnlockAsync: restoreContextUnlockAsync,
  validateContextLimit,
  DEFAULT_CHECKPOINT_TOKENS,
  AUTHOR_INFO: CONTEXT_UNLOCK_AUTHOR
} = require('./meter-context-unlock');
const {
  VALID_AUTO_QUOTA_INTERVAL_MINUTES,
  normalizeAutoQuotaSettings,
  createAutoQuotaGate,
  analyzeSteps,
  buildSessionCompositionBreakdown,
  sanitizeCommandPreview,
  sanitizeCompositionPreview,
  extractCommandProgram,
  extractGeneratorMaxStep,
  isCheckpointNewerThanGenerator,
  buildPostCompactSummary,
  detectContextChangeEvents,
  buildExecutionTrace,
  summarize,
  summarizeTurnTiming,
  add,
  empty,
  measure,
  summarizeApiCost,
  summarizeSessionApiValue,
  calculateReferenceModelCost,
  resolveEffectivePlanStatus,
  SUBSCRIPTION_ACQUISITION_PRESETS,
  SUBSCRIPTION_TIER_SPECS,
  SUBSCRIPTION_TIER_REGION_PRICES,
  resolvePlanSpecKey,
  getPlanTierSpec,
  getRegionPlanReferencePrice,
  CURRENCY_SYMBOLS,
  parseUserPlanStatus,
  buildModelQuotaSnapshot,
  sanitizeClientModelSorts,
  isDecorativeBadgeTagTitle,
  normalizeDecorativeBadgeTagTitle,
  getModelPoolKey,
  getSharedQuotaGroupKey,
  extractCallId,
  parseGeneratorCall,
  extractModelString,
  normalizeModelId,
  resolveStableModelId,
  resolveRequestedModelDisplay,
  UNATTRIBUTED_MODEL_KEY,
  lookupModelDisplayLabel,
  resolveModelUsageBucket,
  computeCacheReadStats,
  summarizeCacheReadStats,
  summarizeDailyMapCacheStats,
  normalizeSessionCallRecord,
  sanitizeTurnPreviewText,
  groupSessionCallsByTurns,
  isValidSpeedSample,
  resolveRequestRowSpeed,
  MAX_SPEED_SAMPLES_PER_MODEL,
  parseSpeedDateRange,
  calculateRequestApiCost,
  setDynamicPricingCatalog,
  setCustomPricingCatalog,
  getDynamicPricingCatalog,
  parseModelsDevPricingCatalog,
  parseLiteLlmPricingCatalog,
  mergePricingCatalogs,
  filterReleases,
  findReleaseAsset,
  compareVersions,
  reconcileCompactionTerminalState,
  summarizeSessionCompactions,
  resolveTurnFooterModelAttribution,
  buildUsageOverviewReconciliation,
  extractOrchestratorTelemetry
} = require('./meter-core');
const {
  normalizeHostQuotaSnapshot,
  createTaskQuotaTracker,
  attachTaskQuotaToReplies,
  buildTaskQuotaHistoryPayload,
  parseTaskQuotaHistoryPayload,
  mergeTaskQuotaHistoryEntries,
  serializeTaskQuotaHistoryEntry,
  TASK_QUOTA_HISTORY_FILE
} = require('./meter-task-quota');
const sharedTaskQuotaTracker = createTaskQuotaTracker();
const MAX_SESSION_TASK_QUOTA_SESSIONS = 128;
const MAX_PREV_TURN_CALL_IDS_PER_SESSION = 500;
const MAX_TURN_STATE_GM_CACHE_ENTRIES = 128;
const MAX_ANNOTATIONS_PBTXT_CACHE_ENTRIES = 2000;
const MAX_CONVERSATION_SUMMARIES_DB_CACHE_ENTRIES = 16;
const MAX_SUBAGENT_DB_META_CACHE_ENTRIES = 512;
const MAX_TRANSCRIPT_FILE_CACHE_ENTRIES = 1000;
const activeTaskQuotaBySession = new Map();
const sessionTaskQuotaHistory = new Map();

// 逐轮任务额度历史快照落盘（重启后历史轮次仍显示 5H / 7D）
// 与价格缓存同策略：路径走同一 stateDir，写入复用 meter-storage 的「临时文件 + 原子重命名」、
// 防抖合并高频刷盘、按会话 / 总条数滚动保留；只存脱敏账号标识，异常做非致命降级。
const TASK_QUOTA_HISTORY_SAVE_DEBOUNCE_MS = 1200;
let taskQuotaHistoryLoadState = 'idle';
let taskQuotaHistorySaveTimer = null;
let taskQuotaHistorySavePending = false;
let taskQuotaHistoryExitHookBound = false;
let taskQuotaHistorySaveCtx = { stateDir: null };
let taskQuotaHistoryLastSignature = '';
const taskQuotaHistoryWarned = new Set();

/**
 * 后端检测到新一轮开始（扫描发现 RUNNING）往往比真实提交晚十几秒，而客户端刚重启时任务追踪器里还没有该账号的快照，
 * 结果整轮被记为 missing_start，持久化后重启只剩「缺样本」。这里在 beginTask 之前，用同账号最近一次已完成的额度拉取
 * （渲染层提交前采样也走这条链路）作为基线：只接受开始前 120s 内、且早于本轮开始时刻的结果，更旧的忽略不使用。
 */
const TASK_QUOTA_BASELINE_MAX_AGE_MS = 120 * 1000;
const TASK_QUOTA_END_SYNC_MAX_MS = 90 * 1000;
const TASK_QUOTA_RETRO_MAX_AGE_MS = 10 * 60 * 1000;
// 每个账号保留最近几次已完成的额度拉取（任务追踪器只留最新一份，短回合结束时提交前那份早已被覆盖）
const recentQuotaFetchesByAccount = new Map();
const MAX_RECENT_QUOTA_FETCH_ACCOUNTS = 64;
function parseCollStrictNum(raw) {
  if (raw === null || raw === undefined || typeof raw === 'boolean') return null;
  if (typeof raw === 'string' && !raw.trim()) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function parseCollPosMs(raw) {
  const n = parseCollStrictNum(raw);
  if (n === null || n <= 0) return null;
  return (n > 1e9 && n < 1e11) ? Math.round(n * 1000) : Math.round(n);
}

function resolveCollNowMs(rawNowMs) {
  const parsed = parseCollPosMs(rawNowMs);
  return parsed !== null ? parsed : Date.now();
}

function rememberQuotaFetchForTaskQuota(out) {
  try {
    const fetchedMs = parseCollPosMs(out?.fetchedAtMs);
    const normScope = typeof out?.accountScopeKey === 'string' ? out.accountScopeKey.trim().toLowerCase() : '';
    if (!out || !normScope || fetchedMs === null) return;
    const list = recentQuotaFetchesByAccount.get(normScope) || [];
    list.push({ ...out, fetchedAtMs: fetchedMs });
    list.sort((a, b) => Number(a.fetchedAtMs) - Number(b.fetchedAtMs));
    while (list.length > 8) list.shift();
    setBoundedMap(recentQuotaFetchesByAccount, normScope, list, MAX_RECENT_QUOTA_FETCH_ACCOUNTS);
  } catch { }
}
function seedTaskQuotaBaselineFromCache(accountScopeKey, taskStartMs) {
  try {
    if (!accountScopeKey || !sharedTaskQuotaTracker || typeof sharedTaskQuotaTracker.recordSnapshot !== 'function') return false;
    const normScope = String(accountScopeKey).trim().toLowerCase();
    const startMs = parseCollPosMs(taskStartMs);
    if (!normScope || startMs === null) return false;
    let best = null;
    const candidates = [...(recentQuotaFetchesByAccount.get(normScope) || []), ...cachedQuotaStateByOrigin.values()];
    for (const cached of candidates) {
      if (!cached || String(cached.accountScopeKey || '').trim().toLowerCase() !== normScope) continue;
      const at = parseCollPosMs(cached.fetchedAtMs);
      if (at === null || at > startMs || startMs - at > TASK_QUOTA_BASELINE_MAX_AGE_MS) continue;
      if (!best || at > parseCollPosMs(best.fetchedAtMs)) best = { ...cached, fetchedAtMs: at };
    }
    if (!best) return false;
    sharedTaskQuotaTracker.recordSnapshot(best, { nowMs: Number(best.fetchedAtMs) });
    return true;
  } catch {
    return false;
  }
}

/**
 * 额度拉取会让追踪器里「待同步」的回合结算，但历史只在下一次会话扫描时才刷新落盘；若此前客户端退出，磁盘上永远停在待同步。
 * 每次拉取完成后立即把仍待同步的历史条目按追踪器最新结果刷新，有变化才防抖落盘。
 */
function refreshPendingTaskQuotaHistory(nowMs = Date.now()) {
  try {
    if (!sharedTaskQuotaTracker || typeof sharedTaskQuotaTracker.getTaskObservation !== 'function') return 0;
    let changed = 0;
    for (const hist of sessionTaskQuotaHistory.values()) {
      for (const [taskId, entry] of hist.entries()) {
        const ws = entry && entry.windows ? Object.values(entry.windows) : [];
        if (!ws.some(w => w && w.status === 'pending_sync')) continue;
        const fresh = sharedTaskQuotaTracker.getTaskObservation(taskId, nowMs);
        if (!fresh || !fresh.windows) continue;
        const before = JSON.stringify(Object.values(entry.windows).map(w => w && w.status));
        const after = JSON.stringify(Object.values(fresh.windows).map(w => w && w.status));
        if (before === after) continue;
        hist.set(taskId, { ...fresh, turnStepIndex: entry.turnStepIndex ?? null, lastCallId: entry.lastCallId || null, callIds: Array.isArray(entry.callIds) ? entry.callIds : [] });
        changed++;
      }
    }
    if (changed > 0) {
      try { scheduleTaskQuotaHistorySave(taskQuotaHistorySaveCtx && taskQuotaHistorySaveCtx.stateDir ? taskQuotaHistorySaveCtx : {}); } catch { }
    }
    return changed;
  } catch {
    return 0;
  }
}

/**
 * 渲染层逐轮额度观测回传：渲染层在提交前自行采样（可能直接走语言服务，后端看不到），因此常能结算后端记为 missing_start 的回合。
 * 只接收已结算的窗口；只在后端没有该轮已结算条目时写入，不覆盖后端自己的结算结果；字段走持久化白名单脱敏。
 */
function isSettledTaskQuotaWindowStatus(status) {
  return Boolean(status) && status !== 'pending_sync' && status !== 'missing_start' && status !== 'missing_end' && status !== 'unavailable';
}
function mergeRendererTaskQuotaObservation(payload = {}, options = {}) {
  try {
    const obs = payload && payload.observation;
    const sessionId = String(payload?.sessionId || obs?.sessionId || '').trim();
    if (!obs || typeof obs !== 'object' || !sessionId || !obs.windows || typeof obs.windows !== 'object') {
      return { ok: false, error: 'invalid_observation' };
    }
    const settledKeys = Object.keys(obs.windows).filter(k => isSettledTaskQuotaWindowStatus(obs.windows[k]?.status));
    if (!settledKeys.length) return { ok: true, merged: false, reason: 'not_settled' };
    const stepIdx = Number.isInteger(Number(payload.turnStepIndex)) && Number(payload.turnStepIndex) >= 0 ? Number(payload.turnStepIndex) : null;
    const callIds = Array.isArray(payload.callIds) ? payload.callIds.map(x => String(x || '').slice(0, 80)).filter(Boolean).slice(0, 40) : [];
    const taskId = stepIdx != null ? `${sessionId}::user_${stepIdx}` : String(obs.taskId || '').trim();
    if (!taskId) return { ok: false, error: 'missing_task_id' };
    let hist = sessionTaskQuotaHistory.get(sessionId);
    const existing = hist ? (hist.get(taskId) || Array.from(hist.values()).find(e => (stepIdx != null && e?.turnStepIndex === stepIdx) || (callIds.length && Array.isArray(e?.callIds) && e.callIds.some(id => callIds.includes(String(id)))))) : null;
    if (existing && existing.windows && Object.values(existing.windows).some(w => isSettledTaskQuotaWindowStatus(w?.status))) {
      return { ok: true, merged: false, reason: 'backend_settled' };
    }
    const serialized = serializeTaskQuotaHistoryEntry({
      ...obs,
      taskId,
      sessionId,
      turnStepIndex: stepIdx,
      lastCallId: payload.lastCallId ? String(payload.lastCallId).slice(0, 80) : (existing?.lastCallId || null),
      callIds: callIds.length ? callIds : (Array.isArray(existing?.callIds) ? existing.callIds : []),
      observationSource: 'renderer'
    });
    if (!serialized) return { ok: false, error: 'serialize_failed' };
    if (!hist) { hist = new Map(); setBoundedMap(sessionTaskQuotaHistory, sessionId, hist, MAX_SESSION_TASK_QUOTA_SESSIONS); }
    else { setBoundedMap(sessionTaskQuotaHistory, sessionId, hist, MAX_SESSION_TASK_QUOTA_SESSIONS); }
    if (existing && existing.taskId && existing.taskId !== taskId) hist.delete(existing.taskId);
    hist.delete(taskId);
    hist.set(taskId, serialized);
    while (hist.size > 20) hist.delete(hist.keys().next().value);
    try { scheduleTaskQuotaHistorySave(options && options.stateDir ? { stateDir: options.stateDir } : {}); } catch { }
    return { ok: true, merged: true, taskId };
  } catch (err) {
    return { ok: false, error: String(err?.message || err).slice(0, 160) };
  }
}

/** 回合结束后补喂结束时刻之后 90s 内最早的一次拉取，让补记的回合也能结算（不晚于同步窗口） */
function replayTaskQuotaEndSnapshot(accountScopeKey, taskEndMs) {
  try {
    if (!accountScopeKey || !sharedTaskQuotaTracker || typeof sharedTaskQuotaTracker.recordSnapshot !== 'function') return false;
    const endMs = Number(taskEndMs);
    const list = recentQuotaFetchesByAccount.get(accountScopeKey) || [];
    const hit = list.find(s => Number(s.fetchedAtMs) >= endMs && Number(s.fetchedAtMs) - endMs <= TASK_QUOTA_END_SYNC_MAX_MS);
    if (!hit) return false;
    sharedTaskQuotaTracker.recordSnapshot(hit, { nowMs: Number(hit.fetchedAtMs) });
    return true;
  } catch {
    return false;
  }
}

function parseStepTimeMs(step, keys) {
  for (const k of keys) {
    const v = step?.metadata?.[k];
    if (!v) continue;
    const ms = typeof v === 'number' ? v : Date.parse(String(v));
    if (Number.isFinite(ms) && ms > 0) return ms;
  }
  return null;
}

/**
 * 后端扫描两次之间就已结束的短回合（从未观测到 RUNNING）不会建立任务，渲染层显示的逐轮额度也就无从持久化。
 * 这里按回合真实起止时刻补记：起点只用开始前 120s 内的拉取，终点只用结束后 90s 内的拉取；只处理 10 分钟内的回合。
 */
function recordRetroTaskQuota({ taskId, sessionId, accountScopeKey, poolKey = null, modelId = null, startMs, endMs, nowMs = Date.now() }) {
  try {
    if (!taskId || !accountScopeKey || !sharedTaskQuotaTracker) return null;
    if (typeof sharedTaskQuotaTracker.beginTask !== 'function' || typeof sharedTaskQuotaTracker.finishTask !== 'function') return null;
    const s = Number(startMs), e = Number(endMs);
    if (!Number.isFinite(s) || !Number.isFinite(e) || s <= 0 || e < s || nowMs - s > TASK_QUOTA_RETRO_MAX_AGE_MS) return null;
    if (typeof sharedTaskQuotaTracker.getTaskObservation === 'function' && sharedTaskQuotaTracker.getTaskObservation(taskId, nowMs)) return null;
    seedTaskQuotaBaselineFromCache(accountScopeKey, s);
    sharedTaskQuotaTracker.beginTask({ taskId, sessionId, accountScopeKey, poolKey, modelId, nowMs: s });
    let obs = sharedTaskQuotaTracker.finishTask(taskId, { taskStatus: 'completed', nowMs: e });
    if (replayTaskQuotaEndSnapshot(accountScopeKey, e) && typeof sharedTaskQuotaTracker.getTaskObservation === 'function') {
      obs = sharedTaskQuotaTracker.getTaskObservation(taskId, nowMs) || obs;
    }
    return obs;
  } catch {
    return null;
  }
}

function resolveTaskQuotaHistoryPath(options = {}) {
  return path.join(resolvePricingStateDir(options), TASK_QUOTA_HISTORY_FILE);
}

function warnTaskQuotaHistoryOnce(kind, detail) {
  if (taskQuotaHistoryWarned.has(kind)) return;
  taskQuotaHistoryWarned.add(kind);
  try {
    console.warn('[TaskQuotaHistory]', JSON.stringify({ kind, detail: String(detail || '').slice(0, 240) }));
  } catch { }
}

function isIsolatedTaskQuotaHistoryEnv(options = {}) {
  // 测试运行环境或隔离扫描未显式指定 stateDir 时，不读写宿主真实全局状态（与价格缓存同口径）
  return Boolean(
    !options.stateDir && (
      options.agDir
      || options.fs
      || options.hostFetcher
      || process.env.NODE_TEST_CONTEXT
    )
  );
}

/** 启动后首次扫描会话时把磁盘历史载入 sessionTaskQuotaHistory（与内存新快照按 taskId 去重合并） */
function ensureTaskQuotaHistoryLoaded(options = {}) {
  if (taskQuotaHistoryLoadState !== 'idle') return false;
  if (isIsolatedTaskQuotaHistoryEnv(options)) {
    taskQuotaHistoryLoadState = 'skipped';
    return false;
  }
  taskQuotaHistoryLoadState = 'loaded';
  let filePath = '';
  try {
    filePath = resolveTaskQuotaHistoryPath(options);
  } catch (err) {
    warnTaskQuotaHistoryOnce('resolve', err?.message || err);
    return false;
  }
  let read = null;
  try {
    read = safeReadJsonSync(filePath, null);
  } catch (err) {
    warnTaskQuotaHistoryOnce('read_throw', err?.message || err);
    return false;
  }
  if (!read || !read.exists) return false;
  if (!read.ok) {
    warnTaskQuotaHistoryOnce('read', `${read.code || ''} ${read.error || ''} ${read.corrupted ? 'corrupted' : ''}`);
    return false;
  }
  let parsed = null;
  try {
    parsed = parseTaskQuotaHistoryPayload(read.data);
  } catch (err) {
    warnTaskQuotaHistoryOnce('parse_throw', err?.message || err);
    return false;
  }
  if (!parsed || !parsed.ok) {
    warnTaskQuotaHistoryOnce('parse', parsed?.reason || 'invalid_payload');
    return false;
  }
  let restored = 0;
  for (const session of parsed.sessions) {
    const sessionId = String(session?.sessionId || '').trim();
    if (!sessionId || !Array.isArray(session.entries)) continue;
    let hist = sessionTaskQuotaHistory.get(sessionId);
    if (!hist) {
      hist = new Map();
      setBoundedMap(sessionTaskQuotaHistory, sessionId, hist, MAX_SESSION_TASK_QUOTA_SESSIONS);
    } else {
      setBoundedMap(sessionTaskQuotaHistory, sessionId, hist, MAX_SESSION_TASK_QUOTA_SESSIONS);
    }
    // 上次退出时仍在「待同步」且同步窗口已过的条目：追踪器里的任务已随进程结束，再也无法结算，如实标记为缺结束样本
    const loadNowMs = Date.now();
    const restoredEntries = session.entries.map((entry) => {
      if (!entry || !entry.windows || typeof entry.windows !== 'object') return entry;
      let touched = false;
      const windows = {};
      for (const [k, w] of Object.entries(entry.windows)) {
        if (w && w.status === 'pending_sync' && Number(w.syncWindowDeadlineMs || 0) < loadNowMs) {
          windows[k] = { ...w, status: 'missing_end', reasonCode: 'sync_window_expired_before_restart', settled: true };
          touched = true;
        } else {
          windows[k] = w;
        }
      }
      return touched ? { ...entry, windows } : entry;
    });
    const merged = mergeTaskQuotaHistoryEntries(restoredEntries, Array.from(hist.values()));
    hist.clear();
    for (const entry of merged) hist.set(String(entry.taskId), entry);
    while (hist.size > 20) {
      const oldestKey = hist.keys().next().value;
      hist.delete(oldestKey);
    }
    restored += session.entries.length;
  }
  if (restored > 0) {
    try {
      console.warn('[TaskQuotaHistory]', JSON.stringify({ kind: 'restored', entries: restored, sessions: parsed.sessions.length, dropped: parsed.dropped || 0, file: filePath }));
    } catch { }
  }
  return restored > 0;
}

/** 同步落盘（防抖结束后调用；也能在进程退出钩子里直接调用） */
function flushTaskQuotaHistoryToDisk(options = {}) {
  if (taskQuotaHistorySaveTimer) {
    try { clearTimeout(taskQuotaHistorySaveTimer); } catch { }
    taskQuotaHistorySaveTimer = null;
  }
  taskQuotaHistorySavePending = false;
  const ctx = options && options.stateDir ? options : taskQuotaHistorySaveCtx;
  if (isIsolatedTaskQuotaHistoryEnv(ctx || {})) return { ok: true, skipped: true, reason: 'isolated' };
  let payload = null;
  try {
    payload = buildTaskQuotaHistoryPayload(sessionTaskQuotaHistory, { nowMs: Date.now() });
  } catch (err) {
    warnTaskQuotaHistoryOnce('build', err?.message || err);
    return { ok: false, phase: 'build' };
  }
  if (!payload || !Array.isArray(payload.sessions) || !payload.sessions.length) {
    return { ok: true, skipped: true, reason: 'empty' };
  }
  // 内容签名去重：扫到但没新变化时不重复刷盘（扫描可能每几秒触发一次）
  let signature = '';
  try {
    signature = JSON.stringify(payload.sessions);
  } catch { signature = ''; }
  if (signature && signature === taskQuotaHistoryLastSignature) {
    return { ok: true, skipped: true, reason: 'unchanged' };
  }
  let filePath = '';
  try {
    filePath = resolveTaskQuotaHistoryPath(ctx || {});
  } catch (err) {
    warnTaskQuotaHistoryOnce('resolve', err?.message || err);
    return { ok: false, phase: 'resolve' };
  }
  let res = null;
  try {
    res = safeWriteJsonSync(filePath, payload, {
      validate: (data) => Boolean(data && Array.isArray(data.sessions))
    });
  } catch (err) {
    warnTaskQuotaHistoryOnce('write_throw', err?.message || err);
    return { ok: false, phase: 'write_throw' };
  }
  if (!res || !res.ok) {
    warnTaskQuotaHistoryOnce(`write_${res?.phase || 'unknown'}`, res?.error || 'write failed');
    return { ok: false, phase: res?.phase || 'write', path: filePath };
  }
  taskQuotaHistoryLastSignature = signature;
  return { ok: true, path: filePath, bytes: res.bytesWritten, entries: payload.totalEntries, sessions: payload.sessions.length };
}

/** 防抖写入：每轮观测只标记，合并到下一次定时落盘，避免高频刷盘 */
function scheduleTaskQuotaHistorySave(options = {}) {
  taskQuotaHistorySavePending = true;
  if (options && options.stateDir) taskQuotaHistorySaveCtx = { stateDir: options.stateDir };
  if (!taskQuotaHistoryExitHookBound && typeof process !== 'undefined' && typeof process.once === 'function') {
    taskQuotaHistoryExitHookBound = true;
    try {
      process.once('exit', () => {
        if (!taskQuotaHistorySavePending) return;
        try { flushTaskQuotaHistoryToDisk(taskQuotaHistorySaveCtx); } catch { }
      });
    } catch { }
  }
  if (taskQuotaHistorySaveTimer) return false;
  taskQuotaHistorySaveTimer = setTimeout(() => {
    taskQuotaHistorySaveTimer = null;
    try { flushTaskQuotaHistoryToDisk(taskQuotaHistorySaveCtx); } catch { }
  }, TASK_QUOTA_HISTORY_SAVE_DEBOUNCE_MS);
  if (typeof taskQuotaHistorySaveTimer.unref === 'function') taskQuotaHistorySaveTimer.unref();
  return true;
}

function resetTaskQuotaHistoryForTest() {
  if (taskQuotaHistorySaveTimer) {
    try { clearTimeout(taskQuotaHistorySaveTimer); } catch { }
    taskQuotaHistorySaveTimer = null;
  }
  taskQuotaHistorySavePending = false;
  taskQuotaHistoryLoadState = 'idle';
  taskQuotaHistorySaveCtx = { stateDir: null };
  taskQuotaHistoryLastSignature = '';
  taskQuotaHistoryWarned.clear();
  sessionTaskQuotaHistory.clear();
}

const DAILY_USAGE_COMPARE_FILE = 'daily_usage_compare_v1.json';
const DAILY_USAGE_KEEP_DAYS = 14;
const DAILY_USAGE_MAX_CHECKPOINTS = 320;
const DAILY_USAGE_WINDOWS = ['5h', 'weekly'];
let dailyUsageCompareLastSignature = '';

function resolveDailyUsageComparePath(options = {}) {
  return path.join(resolvePricingStateDir(options), DAILY_USAGE_COMPARE_FILE);
}

function createEmptyDailyUsageCompareState() {
  return { schemaVersion: 1, accounts: {} };
}

function parseDailyDayKeyStartMs(dayKey) {
  if (typeof dayKey !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dayKey)) return NaN;
  const parts = dayKey.split('-').map(Number);
  return new Date(parts[0], parts[1] - 1, parts[2]).getTime();
}

function sanitizeDailyUsageCompareState(raw) {
  const out = createEmptyDailyUsageCompareState();
  if (!raw || typeof raw !== 'object' || !raw.accounts || typeof raw.accounts !== 'object') return out;
  for (const [rawAcctKey, rawAcct] of Object.entries(raw.accounts)) {
    const acctKey = String(rawAcctKey || '').trim().toLowerCase();
    if (!acctKey || !rawAcct || typeof rawAcct !== 'object') continue;
    const cleanAcct = { last: {}, days: {} };
    if (rawAcct.last && typeof rawAcct.last === 'object') {
      for (const [slotKey, rec] of Object.entries(rawAcct.last)) {
        if (!slotKey || !rec || typeof rec !== 'object') continue;
        const ts = parseCollPosMs(rec.ts);
        const frac = parseCollStrictNum(rec.frac);
        if (ts === null || frac === null) continue;
        cleanAcct.last[slotKey] = {
          ts,
          frac: Math.max(0, Math.min(1, frac)),
          resetAtMs: parseCollPosMs(rec.resetAtMs)
        };
      }
    }
    if (rawAcct.days && typeof rawAcct.days === 'object') {
      for (const [dayKey, day] of Object.entries(rawAcct.days)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKey) || !day || typeof day !== 'object') continue;
        const cleanQuota = {};
        if (day.quota && typeof day.quota === 'object') {
          for (const [poolKey, wins] of Object.entries(day.quota)) {
            if (!poolKey || !wins || typeof wins !== 'object') continue;
            const cleanWins = {};
            for (const wk of DAILY_USAGE_WINDOWS) {
              const s = wins[wk];
              if (!s || typeof s !== 'object') continue;
              const pp = parseCollStrictNum(s.pp);
              if (pp === null || pp < 0) continue;
              cleanWins[wk] = {
                pp: Number(pp.toFixed(6)),
                events: Math.max(0, Math.floor(Number(s.events) || 0)),
                estimated: Boolean(s.estimated),
                ...(parseCollStrictNum(s.pendingEstimatedPp) > 0
                  ? { pendingEstimatedPp: Number(Number(s.pendingEstimatedPp).toFixed(6)) }
                  : {})
              };
            }
            if (Object.keys(cleanWins).length > 0) cleanQuota[poolKey] = cleanWins;
          }
        }
        const cleanCps = [];
        for (const cp of (Array.isArray(day.checkpoints) ? day.checkpoints : [])) {
          if (!cp || typeof cp !== 'object') continue;
          const t = parseCollStrictNum(cp.t);
          if (t === null || t < 0 || t > 86400000) continue;
          const tokens = parseCollStrictNum(cp.tokens);
          const q5 = parseCollStrictNum(cp.q5);
          const q7 = parseCollStrictNum(cp.q7);
          cleanCps.push({
            t: Math.round(t),
            tokens: tokens !== null && tokens >= 0 ? tokens : null,
            q5: q5 !== null && q5 >= 0 ? Number(q5.toFixed(4)) : null,
            q7: q7 !== null && q7 >= 0 ? Number(q7.toFixed(4)) : null
          });
        }
        cleanCps.sort((a, b) => a.t - b.t);
        const trimmedCps = cleanCps.length > DAILY_USAGE_MAX_CHECKPOINTS
          ? [cleanCps[0], ...cleanCps.slice(cleanCps.length - (DAILY_USAGE_MAX_CHECKPOINTS - 1))]
          : cleanCps;
        const firstTs = parseCollPosMs(day.firstTs);
        cleanAcct.days[dayKey] = {
          quota: cleanQuota,
          estimated: Boolean(day.estimated),
          samples: Math.max(0, Math.floor(Number(day.samples) || 0)),
          ...(firstTs !== null ? { firstTs } : {}),
          checkpoints: trimmedCps
        };
      }
    }
    out.accounts[acctKey] = cleanAcct;
  }
  return out;
}

function pruneDailyUsageCompareState(state, nowMs = Date.now()) {
  if (!state || !state.accounts || typeof state.accounts !== 'object') return state;
  const d = new Date(Number(nowMs) || Date.now());
  const todayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const cutoff = todayStart - DAILY_USAGE_KEEP_DAYS * 86400000;
  for (const acct of Object.values(state.accounts)) {
    if (!acct || !acct.days) continue;
    for (const dk of Object.keys(acct.days)) {
      const t = parseDailyDayKeyStartMs(dk);
      if (!Number.isFinite(t) || t < cutoff) delete acct.days[dk];
    }
  }
  return state;
}

function mergeDailyUsageCompareStates(baseRaw, incomingRaw, nowMs = Date.now()) {
  const base = sanitizeDailyUsageCompareState(baseRaw);
  const inc = sanitizeDailyUsageCompareState(incomingRaw);
  const merged = createEmptyDailyUsageCompareState();
  const allAcctKeys = new Set([...Object.keys(base.accounts), ...Object.keys(inc.accounts)]);

  const mergeQuotaSlot = (a, b) => {
    if (!a) return b ? { ...b } : null;
    if (!b) return { ...a };
    const aReal = !a.estimated && !(a.pendingEstimatedPp > 0);
    const bReal = !b.estimated && !(b.pendingEstimatedPp > 0);
    if (aReal && !bReal && a.pp >= b.pp * 0.5) return { ...a };
    if (bReal && !aReal && b.pp >= a.pp * 0.5) return { ...b };
    const pickB = (b.events > a.events) || (b.events === a.events && b.pp > a.pp);
    const chosen = pickB ? b : a;
    return {
      pp: Math.max(Number(a.pp) || 0, Number(b.pp) || 0),
      events: Math.max(Number(a.events) || 0, Number(b.events) || 0),
      estimated: Boolean(a.estimated && b.estimated),
      ...(chosen.pendingEstimatedPp > 0 && a.estimated && b.estimated
        ? { pendingEstimatedPp: chosen.pendingEstimatedPp }
        : {})
    };
  };

  const mergeCheckpoints = (listA, listB) => {
    const combined = [...(Array.isArray(listA) ? listA : []), ...(Array.isArray(listB) ? listB : [])]
      .filter(p => p && Number.isFinite(Number(p.t)))
      .sort((a, b) => a.t - b.t);
    const out = [];
    for (const cp of combined) {
      const last = out[out.length - 1];
      if (last && Math.abs(cp.t - last.t) < 60000) {
        out[out.length - 1] = {
          t: Math.max(last.t, cp.t),
          tokens: cp.tokens !== null ? (last.tokens !== null ? Math.max(last.tokens, cp.tokens) : cp.tokens) : last.tokens,
          q5: cp.q5 !== null ? (last.q5 !== null ? Math.max(last.q5, cp.q5) : cp.q5) : last.q5,
          q7: cp.q7 !== null ? (last.q7 !== null ? Math.max(last.q7, cp.q7) : cp.q7) : last.q7
        };
      } else {
        out.push({ ...cp });
      }
    }
    if (out.length > DAILY_USAGE_MAX_CHECKPOINTS) {
      return [out[0], ...out.slice(out.length - (DAILY_USAGE_MAX_CHECKPOINTS - 1))];
    }
    return out;
  };

  for (const acctKey of allAcctKeys) {
    const a = base.accounts[acctKey] || { last: {}, days: {} };
    const b = inc.accounts[acctKey] || { last: {}, days: {} };
    const nextAcct = { last: {}, days: {} };
    for (const slotKey of new Set([...Object.keys(a.last || {}), ...Object.keys(b.last || {})])) {
      const la = a.last?.[slotKey];
      const lb = b.last?.[slotKey];
      if (!la) nextAcct.last[slotKey] = { ...lb };
      else if (!lb) nextAcct.last[slotKey] = { ...la };
      else nextAcct.last[slotKey] = lb.ts >= la.ts ? { ...lb } : { ...la };
    }
    for (const dayKey of new Set([...Object.keys(a.days || {}), ...Object.keys(b.days || {})])) {
      const da = a.days?.[dayKey];
      const db = b.days?.[dayKey];
      if (!da) { nextAcct.days[dayKey] = db; continue; }
      if (!db) { nextAcct.days[dayKey] = da; continue; }
      const quota = {};
      for (const pk of new Set([...Object.keys(da.quota || {}), ...Object.keys(db.quota || {})])) {
        quota[pk] = {};
        for (const wk of DAILY_USAGE_WINDOWS) {
          const slot = mergeQuotaSlot(da.quota?.[pk]?.[wk], db.quota?.[pk]?.[wk]);
          if (slot) quota[pk][wk] = slot;
        }
        if (!Object.keys(quota[pk]).length) delete quota[pk];
      }
      let anyEst = false;
      for (const wins of Object.values(quota)) {
        for (const s of Object.values(wins)) {
          if (s && s.estimated) { anyEst = true; break; }
        }
        if (anyEst) break;
      }
      const firstTsCandidates = [da.firstTs, db.firstTs].filter(v => Number.isFinite(Number(v)) && Number(v) > 0).map(Number);
      nextAcct.days[dayKey] = {
        quota,
        estimated: anyEst,
        samples: Math.max(Number(da.samples) || 0, Number(db.samples) || 0),
        ...(firstTsCandidates.length ? { firstTs: Math.min(...firstTsCandidates) } : {}),
        checkpoints: mergeCheckpoints(da.checkpoints, db.checkpoints)
      };
    }
    merged.accounts[acctKey] = nextAcct;
  }
  return pruneDailyUsageCompareState(merged, nowMs);
}

function loadDailyUsageCompareState(options = {}) {
  const nowMs = resolveCollNowMs(options?.nowMs);
  if (isIsolatedTaskQuotaHistoryEnv(options)) {
    return createEmptyDailyUsageCompareState();
  }
  try {
    const filePath = resolveDailyUsageComparePath(options);
    const read = safeReadJsonSync(filePath, null);
    if (!read || !read.exists || !read.ok || !read.data) {
      return createEmptyDailyUsageCompareState();
    }
    return pruneDailyUsageCompareState(sanitizeDailyUsageCompareState(read.data), nowMs);
  } catch {
    return createEmptyDailyUsageCompareState();
  }
}

function syncDailyUsageCompareState(payload = {}, options = {}) {
  const nowMs = resolveCollNowMs(payload?.nowMs ?? options?.nowMs);
  const isolated = isIsolatedTaskQuotaHistoryEnv(options);
  const existing = isolated ? createEmptyDailyUsageCompareState() : loadDailyUsageCompareState({ ...options, nowMs });
  const incoming = payload && typeof payload === 'object' ? (payload.state || null) : null;
  const merged = incoming
    ? mergeDailyUsageCompareStates(existing, incoming, nowMs)
    : existing;
  const readOnly = Boolean(payload?.readOnly);
  if (readOnly || isolated || !incoming) {
    return { ok: true, state: merged, persisted: false };
  }
  let sig = '';
  try { sig = JSON.stringify(merged); } catch { sig = ''; }
  let existingSig = '';
  try { existingSig = JSON.stringify(existing); } catch { existingSig = ''; }
  if (sig && (sig === existingSig || (sig === dailyUsageCompareLastSignature && !options.stateDir))) {
    return { ok: true, state: merged, persisted: false, unchanged: true };
  }
  try {
    const filePath = resolveDailyUsageComparePath(options);
    const res = safeWriteJsonSync(filePath, merged, {
      validate: (data) => Boolean(data && data.schemaVersion === 1 && data.accounts && typeof data.accounts === 'object')
    });
    if (!res || !res.ok) {
      return { ok: false, error: res?.error || 'write_failed', state: merged, persisted: false };
    }
    if (!options.stateDir) dailyUsageCompareLastSignature = sig;
    return { ok: true, state: merged, persisted: true, path: filePath };
  } catch (err) {
    return { ok: false, error: err?.message || 'write_error', state: merged, persisted: false };
  }
}

/**
 * 仅解析具有真实时间精度（至少包含时分）的调用时间戳，拒绝纯日期字符串（避免 UTC 00:00 误落至本地 08:00 分钟桶）
 */
function resolveCallPreciseTimestampMs(rec) {
  if (!rec || typeof rec !== 'object') return null;
  const numCandidates = [
    rec.timestamp,
    rec.timestampMs,
    rec.tsMs,
    rec.ts,
    rec.time,
    rec.recordedAtMs,
    rec.createdAtMs,
    rec.endedAtMs,
    rec.startedAtMs
  ];
  for (const raw of numCandidates) {
    const ms = parseCollPosMs(raw);
    if (ms !== null) return ms;
  }
  const strCandidates = [rec.created_at, rec.createdAt, rec.updated_at, rec.updatedAt, rec.timestampIso];
  for (const raw of strCandidates) {
    if (typeof raw !== 'string') continue;
    const s = raw.trim();
    if (!s || !/(?:T|\s)\d{1,2}:\d{2}/.test(s)) continue;
    const parsed = Date.parse(s);
    if (Number.isFinite(parsed) && parsed > 0) return Math.trunc(parsed);
  }
  return null;
}

/**
 * 汇总任务额度历史（内存 + task_quota_history_v1.json）按账号与 1 分钟分时桶的 5H / 7D 消耗回填
 */
function collectTaskQuotaIntradayBuckets({ todayKey, yesterdayKey, todayStartMs, yesterdayStartMs, options = {} } = {}) {
  const byAccount = {};
  const ensure = (scopeKey) => {
    if (!byAccount[scopeKey]) {
      byAccount[scopeKey] = {
        hasHistoryBeforeToday: false,
        todayQuota5hBuckets1m: {},
        todayQuota7dBuckets1m: {},
        yesterdayQuota5hBuckets1m: {},
        yesterdayQuota7dBuckets1m: {},
        todayQuota5hTotal: 0,
        todayQuota7dTotal: 0,
        yesterdayQuota5hTotal: 0,
        yesterdayQuota7dTotal: 0
      };
    }
    return byAccount[scopeKey];
  };

  const entriesByTaskId = new Map();
  const pushEntries = (list) => {
    for (const entry of (Array.isArray(list) ? list : [])) {
      if (!entry || typeof entry !== 'object') continue;
      const tid = String(entry.taskId || '').trim();
      if (tid) entriesByTaskId.set(tid, entry);
      else entriesByTaskId.set(`anon_${entriesByTaskId.size}`, entry);
    }
  };

  // 1. 若调用方直接传入任务历史（用于单测或离盘场景）
  if (options && options.taskQuotaHistory) {
    const parsed = parseTaskQuotaHistoryPayload(options.taskQuotaHistory);
    if (parsed && parsed.ok) {
      for (const sess of parsed.sessions) pushEntries(sess.entries);
    }
  } else if (!isIsolatedTaskQuotaHistoryEnv(options)) {
    // 2. 先读磁盘持久化历史，再用内存中最新记录覆盖同 taskId
    try {
      const filePath = resolveTaskQuotaHistoryPath(options);
      const read = safeReadJsonSync(filePath, null);
      if (read && read.exists && read.ok && read.data) {
        const parsed = parseTaskQuotaHistoryPayload(read.data);
        if (parsed && parsed.ok) {
          for (const sess of parsed.sessions) pushEntries(sess.entries);
        }
      }
    } catch { }
    for (const histMap of sessionTaskQuotaHistory.values()) {
      if (histMap instanceof Map) pushEntries(Array.from(histMap.values()));
    }
  } else if (options && options.includeMemoryTaskQuotaHistory) {
    for (const histMap of sessionTaskQuotaHistory.values()) {
      if (histMap instanceof Map) pushEntries(Array.from(histMap.values()));
    }
  }

  const addBucket = (obj, minIdx, delta) => {
    const prev = Number(obj[minIdx]) || 0;
    obj[minIdx] = Number((prev + delta).toFixed(4));
  };

  const extractDeltaPp = (win) => {
    if (!win || typeof win !== 'object') return 0;
    const status = String(win.status || '').trim().toLowerCase();
    if (status === 'missing_start' || status === 'missing_end' || status === 'pending_sync' || status === 'reset_invalid' || status === 'no_permission') {
      return 0;
    }
    const candidates = [win.attributedDeltaPp, win.realDeltaPp, win.deltaPp, win.estimatedDeltaPp];
    for (const c of candidates) {
      const n = parseCollStrictNum(c);
      if (n !== null && n > 0) return n;
    }
    return 0;
  };

  const processSegment = (scopeRaw, windows, tsCandidates) => {
    const scopeKey = String(scopeRaw || '').trim().toLowerCase();
    if (!scopeKey) return;
    let ts = null;
    for (const c of tsCandidates) {
      const ms = parseCollPosMs(c);
      if (ms !== null) { ts = ms; break; }
    }
    if (ts === null) return;
    const dKey = formatLocalDateKey(new Date(ts));
    const rec = ensure(scopeKey);
    if (dKey < todayKey) rec.hasHistoryBeforeToday = true;
    if (dKey !== todayKey && dKey !== yesterdayKey) return;
    const baseStart = dKey === todayKey ? todayStartMs : yesterdayStartMs;
    const minIdx = Math.max(0, Math.min(1439, Math.floor((ts - baseStart) / 60000)));
    const d5 = extractDeltaPp(windows?.['5h']);
    const d7 = extractDeltaPp(windows?.weekly);
    if (d5 > 0) {
      if (dKey === todayKey) {
        addBucket(rec.todayQuota5hBuckets1m, minIdx, d5);
        rec.todayQuota5hTotal = Number((rec.todayQuota5hTotal + d5).toFixed(4));
      } else {
        addBucket(rec.yesterdayQuota5hBuckets1m, minIdx, d5);
        rec.yesterdayQuota5hTotal = Number((rec.yesterdayQuota5hTotal + d5).toFixed(4));
      }
    }
    if (d7 > 0) {
      if (dKey === todayKey) {
        addBucket(rec.todayQuota7dBuckets1m, minIdx, d7);
        rec.todayQuota7dTotal = Number((rec.todayQuota7dTotal + d7).toFixed(4));
      } else {
        addBucket(rec.yesterdayQuota7dBuckets1m, minIdx, d7);
        rec.yesterdayQuota7dTotal = Number((rec.yesterdayQuota7dTotal + d7).toFixed(4));
      }
    }
  };

  for (const entry of entriesByTaskId.values()) {
    if (!entry || typeof entry !== 'object') continue;
    const segs = Array.isArray(entry.accountSegments) && entry.accountSegments.length > 0
      ? entry.accountSegments
      : null;
    if (segs) {
      for (const seg of segs) {
        if (!seg || typeof seg !== 'object') continue;
        processSegment(
          seg.accountScopeKey || entry.accountScopeKey,
          seg.windows || entry.windows,
          [
            seg.endedAtMs,
            seg.windows?.['5h']?.after?.sampledAtMs,
            seg.windows?.weekly?.after?.sampledAtMs,
            entry.endedAtMs,
            entry.updatedAtMs,
            seg.startedAtMs,
            entry.startedAtMs
          ]
        );
      }
    } else {
      processSegment(
        entry.accountScopeKey,
        entry.windows,
        [
          entry.endedAtMs,
          entry.windows?.['5h']?.after?.sampledAtMs,
          entry.windows?.weekly?.after?.sampledAtMs,
          entry.updatedAtMs,
          entry.startedAtMs,
          entry.windows?.['5h']?.before?.sampledAtMs,
          entry.windows?.weekly?.before?.sampledAtMs
        ]
      );
    }
  }
  return byAccount;
}

const previousTurnCallIdsBySession = new Map();
const postTurnLocalQuotaSyncTimers = new Map();
const { PROJECT_VERSION } = require('./modules-config');

const PRICING_FEED_MODELS_DEV = 'https://models.dev/api.json';
const PRICING_FEED_LITELLM = 'https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json';
const PRICING_CATALOG_TTL_MS = 24 * 60 * 60 * 1000;
const PRICING_AUTO_RETRY_COOLDOWN_MS = 10 * 60 * 1000;

let _lastPricingCacheSig = '';
let _lastCustomPricingSig = '';
let _lastPricingAutoAttemptMs = 0;
let _activePricingSyncPromise = null;

function resolvePricingStateDir(options = {}) {
  if (options && typeof options.stateDir === 'string' && options.stateDir.trim()) {
    return path.resolve(options.stateDir.trim());
  }
  const { getStateDir } = require('./asar-engine');
  return getStateDir();
}

function getPricingCatalogCachePath(stateDir = null) {
  return path.join(stateDir || resolvePricingStateDir(), 'pricing_catalog_cache.json');
}

function getCustomPricingPath(stateDir = null) {
  return path.join(stateDir || resolvePricingStateDir(), 'custom_pricing.json');
}

function loadPersistedPricingCatalog(options = {}) {
  // 测试运行环境（node --test）或隔离扫描未显式指定 stateDir 时，不读取宿主真实全局价格缓存，避免污染测试基线
  const isIsolatedWithoutState = Boolean(
    !options.stateDir && (
      options.agDir ||
      options.fs ||
      options.hostFetcher ||
      process.env.NODE_TEST_CONTEXT
    )
  );
  if (isIsolatedWithoutState) return getDynamicPricingCatalog();
  try {
    const stateDir = resolvePricingStateDir(options);
    const cachePath = getPricingCatalogCachePath(stateDir);
    let cacheSig = `${cachePath}:missing`;
    if (origFsMethods.existsSync(cachePath)) {
      const st = origFsMethods.statSync(cachePath);
      cacheSig = `${cachePath}:${st.size}:${st.mtimeMs}`;
    }
    if (cacheSig !== _lastPricingCacheSig) {
      const prevSig = _lastPricingCacheSig;
      _lastPricingCacheSig = cacheSig;
      if (origFsMethods.existsSync(cachePath)) {
        const readRes = safeReadJsonSync(cachePath, null);
        const parsed = readRes && readRes.ok ? readRes.data : null;
        if (parsed && typeof parsed === 'object' && parsed.models && typeof parsed.models === 'object') {
          setDynamicPricingCatalog(parsed);
        }
      } else if (prevSig && !prevSig.endsWith(':missing')) {
        setDynamicPricingCatalog(null);
      }
    }

    const customPath = getCustomPricingPath(stateDir);
    let customSig = `${customPath}:missing`;
    if (origFsMethods.existsSync(customPath)) {
      const st = origFsMethods.statSync(customPath);
      customSig = `${customPath}:${st.size}:${st.mtimeMs}`;
    }
    if (customSig !== _lastCustomPricingSig) {
      _lastCustomPricingSig = customSig;
      if (origFsMethods.existsSync(customPath)) {
        const readCustom = safeReadJsonSync(customPath, null);
        const parsedCustom = readCustom && readCustom.ok ? readCustom.data : null;
        if (parsedCustom && typeof parsedCustom === 'object') {
          setCustomPricingCatalog(parsedCustom);
        }
      } else {
        setCustomPricingCatalog({});
      }
    }
  } catch { }
  return getDynamicPricingCatalog();
}

async function fetchPricingFeedJson(urlStr, options = {}) {
  if (typeof options.fetcher === 'function') {
    return options.fetcher(urlStr);
  }
  let currentUrl = urlStr;
  for (let hop = 0; hop <= 3; hop++) {
    const res = await requestWithProxyTunnel(currentUrl, {
      method: 'GET',
      timeoutMs: Number(options.timeoutMs) || 12000,
      maxBytes: 24 * 1024 * 1024,
      stage: 'pricing_sync',
      headers: {
        'User-Agent': `AntigravityContextMeter/${PROJECT_VERSION}`,
        'Accept': 'application/json',
        'Accept-Encoding': 'identity'
      },
      ...(options.proxyUrl ? { proxyUrl: options.proxyUrl } : {})
    });
    if (res.status >= 300 && res.status < 400 && res.headers?.location && hop < 3) {
      const nextUrl = new URL(res.headers.location, currentUrl);
      if (nextUrl.protocol !== 'https:') {
        throw new Error(`拒绝非 HTTPS 价格源重定向: ${nextUrl.protocol}`);
      }
      currentUrl = nextUrl.toString();
      continue;
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    if (!res.json || typeof res.json !== 'object') {
      throw new Error('返回内容不是有效 JSON');
    }
    return res.json;
  }
  throw new Error('价格源重定向次数过多');
}

function repriceUnpricedLedgerCallsUnlocked(agDir, resolvedLedgerPath, options = {}) {
  let repricedCount = 0;
  const cacheKey = normalizeLedgerKey(resolvedLedgerPath);
  ledgerCacheByPath.delete(cacheKey);

  // SQLite 账本热路径：直接由 SQL 层过滤未计价条目并流式扫描，避免为少数未计价调用全表反序列化数万行
  if (!options.disableSqlite && !isFsMonkeyPatched()) {
    const mig = ensureSqliteLedgerMigratedSync(resolvedLedgerPath, {
      minBytes: SQLITE_LEDGER_AUTO_MIGRATE_BYTES,
      readOnly: false,
      force: Boolean(options.useSqlite)
    });
    if (mig && mig.ok) {
      const dirtyUpserts = [];
      const streamRes = forEachSqliteLedgerHotCallsSync(
        resolvedLedgerPath,
        { unpricedOnly: !options.repriceAll },
        (c, k) => {
          if (!c || typeof c !== 'object') return;
          if (c.isPriced && !options.repriceAll) return;
          const calc = calculateRequestApiCost(c);
          if (calc && calc.isPriced) {
            const nextCost = calc.costUSD ?? 0;
            if (!c.isPriced || c.modelKey !== calc.modelKey || Number(c.costUSD || 0) !== nextCost) {
              const updatedCall = {
                ...c,
                modelKey: calc.modelKey,
                isPriced: true,
                costUSD: nextCost
              };
              dirtyUpserts.push({ key: k, value: updatedCall });
              repricedCount += 1;
            }
          }
        }
      );
      if (streamRes && streamRes.ok) {
        incrementalReadStats.sqliteStreamingReprices = (incrementalReadStats.sqliteStreamingReprices || 0) + 1;
        if (dirtyUpserts.length === 0) {
          return 0;
        }
        const nextUpdatedAt = new Date().toISOString();
        const upRes = upsertSqliteLedgerCallsSync(resolvedLedgerPath, {
          upserts: dirtyUpserts,
          deletes: [],
          version: streamRes.version || '1.0.0',
          updatedAt: nextUpdatedAt
        });
        if (upRes && upRes.ok) {
          ledgerCacheByPath.delete(cacheKey);
          ledgerCascadeIndexMemCache.delete(cacheKey);
          cachedAccountApiUsageSummary = { sig: '', atMs: 0, value: null };
          return repricedCount;
        }
        // 局部写入偶发失败时重置计数并回退至完整写盘兜底
        repricedCount = 0;
      }
    }
  }

  const ledger = loadPricingLedger(agDir, options.disableSqlite ? { disableSqlite: true } : undefined);
  if (!ledger || ledger.__corrupted || ledger.__unreadable) return 0;
  const calls = ledger.calls && typeof ledger.calls === 'object' ? ledger.calls : {};
  let changed = false;
  const dirtyUpserts = [];
  for (const [k, c] of Object.entries(calls)) {
    if (!c || typeof c !== 'object') continue;
    if (c.isPriced && !options.repriceAll) continue;
    const calc = calculateRequestApiCost(c);
    if (calc && calc.isPriced) {
      const nextCost = calc.costUSD ?? 0;
      if (!c.isPriced || c.modelKey !== calc.modelKey || Number(c.costUSD || 0) !== nextCost) {
        const updatedCall = {
          ...c,
          modelKey: calc.modelKey,
          isPriced: true,
          costUSD: nextCost
        };
        calls[k] = updatedCall;
        dirtyUpserts.push({ key: k, value: updatedCall });
        repricedCount++;
        changed = true;
      }
    }
  }
  if (changed) {
    const nextUpdatedAt = new Date().toISOString();
    ledger.updatedAt = nextUpdatedAt;
    if (ledger.__fromSqlite && dirtyUpserts.length > 0 && !options.disableSqlite && !isFsMonkeyPatched()) {
      // SQLite 账本局部增量更新，避免为少数新计价条目全表 DELETE+INSERT 数万行
      const upRes = upsertSqliteLedgerCallsSync(resolvedLedgerPath, {
        upserts: dirtyUpserts,
        deletes: [],
        version: ledger.version || '1.0.0',
        updatedAt: nextUpdatedAt
      });
      if (!upRes || !upRes.ok) {
        savePricingLedger(ledger, agDir);
      } else {
        ledgerCacheByPath.delete(cacheKey);
        ledgerCascadeIndexMemCache.delete(cacheKey);
      }
    } else {
      savePricingLedger(ledger, agDir);
      try { syncAccountLedgerPartitions(resolvedLedgerPath, calls); } catch { }
    }
    cachedAccountApiUsageSummary = { sig: '', atMs: 0, value: null };
  }
  return repricedCount;
}

function repriceUnpricedLedgerCalls(customAgDir = null, options = {}) {
  const agDir = customAgDir ? path.resolve(customAgDir) : resolvePrimaryGeminiDirs(options).agDir;
  const ledgerPath = getPricingLedgerPath(agDir);
  const sqlitePath = getPricingLedgerSqlitePath(ledgerPath);
  if (!origFsMethods.existsSync(ledgerPath) && !(sqlitePath && origFsMethods.existsSync(sqlitePath))) return 0;
  let repricedCount = 0;
  try {
    const resolvedLedgerPath = path.resolve(ledgerPath);
    withFileLockSync(ledgerPath, () => {
      repricedCount = repriceUnpricedLedgerCallsUnlocked(agDir, resolvedLedgerPath, options);
    }, { timeoutMs: 4000 });
  } catch { }
  if (repricedCount > 0) {
    cachedTokenHistoryAt = 0;
  }
  return repricedCount;
}

async function repriceUnpricedLedgerCallsAsync(customAgDir = null, options = {}) {
  const agDir = customAgDir ? path.resolve(customAgDir) : resolvePrimaryGeminiDirs(options).agDir;
  const ledgerPath = getPricingLedgerPath(agDir);
  const sqlitePath = getPricingLedgerSqlitePath(ledgerPath);
  if (!origFsMethods.existsSync(ledgerPath) && !(sqlitePath && origFsMethods.existsSync(sqlitePath))) return 0;
  let repricedCount = 0;
  try {
    const resolvedLedgerPath = path.resolve(ledgerPath);
    await withFileLockAsync(ledgerPath, () => {
      repricedCount = repriceUnpricedLedgerCallsUnlocked(agDir, resolvedLedgerPath, options);
    }, { timeoutMs: 4000 });
  } catch { }
  if (repricedCount > 0) {
    cachedTokenHistoryAt = 0;
  }
  return repricedCount;
}

async function syncPricingCatalogAsync(options = {}) {
  const isolated = Boolean(options.stateDir || options.agDir || options.fetcher);
  if (!isolated && _activePricingSyncPromise) {
    return _activePricingSyncPromise;
  }
  const run = (async () => {
    const stateDir = resolvePricingStateDir(options);
    const cachePath = getPricingCatalogCachePath(stateDir);
    loadPersistedPricingCatalog({ stateDir });
    const existing = getDynamicPricingCatalog();
    const rawTtl = parseCollStrictNum(options.ttlMs);
    const ttlMs = (rawTtl !== null && rawTtl >= 0) ? rawTtl : PRICING_CATALOG_TTL_MS;
    if (!options.force && existing.modelCount > 0 && existing.fetchedAtMs > 0 && (Date.now() - existing.fetchedAtMs) < ttlMs) {
      return {
        ok: true,
        cached: true,
        skipped: true,
        updatedAt: existing.updatedAt,
        fetchedAtMs: existing.fetchedAtMs,
        sources: existing.sources,
        modelCount: existing.modelCount,
        customCount: existing.customCount || 0,
        repricedCount: 0
      };
    }

    const modelsDevUrl = options.modelsDevUrl || PRICING_FEED_MODELS_DEV;
    const liteLlmUrl = options.liteLlmUrl || PRICING_FEED_LITELLM;
    const [rModelsDev, rLiteLlm] = await Promise.allSettled([
      fetchPricingFeedJson(modelsDevUrl, options),
      fetchPricingFeedJson(liteLlmUrl, options)
    ]);

    const errors = [];
    const sources = [];
    let mapModelsDev = null;
    let mapLiteLlm = null;

    if (rModelsDev.status === 'fulfilled') {
      const parsed = parseModelsDevPricingCatalog(rModelsDev.value);
      if (Object.keys(parsed).length > 0) {
        mapModelsDev = parsed;
        sources.push('models.dev');
      } else {
        errors.push('models.dev: 未解析到有效模型价目');
      }
    } else {
      errors.push(`models.dev: ${sanitizeDiagnosticErrorText(rModelsDev.reason?.message || String(rModelsDev.reason || 'fetch_failed'))}`);
    }

    if (rLiteLlm.status === 'fulfilled') {
      const parsed = parseLiteLlmPricingCatalog(rLiteLlm.value);
      if (Object.keys(parsed).length > 0) {
        mapLiteLlm = parsed;
        sources.push('litellm');
      } else {
        errors.push('litellm: 未解析到有效模型价目');
      }
    } else {
      errors.push(`litellm: ${sanitizeDiagnosticErrorText(rLiteLlm.reason?.message || String(rLiteLlm.reason || 'fetch_failed'))}`);
    }

    const mergedModels = mergePricingCatalogs(mapModelsDev, mapLiteLlm);
    const modelCount = Object.keys(mergedModels).length;
    if (modelCount === 0) {
      return {
        ok: false,
        error: errors.join('；') || '所有价格源拉取失败',
        errors,
        sources: [],
        modelCount: existing.modelCount || 0,
        repricedCount: 0
      };
    }

    const nowMs = Date.now();
    const updatedAt = new Date(nowMs).toISOString();
    const payload = {
      schemaVersion: 1,
      updatedAt,
      fetchedAtMs: nowMs,
      sources,
      modelCount,
      models: mergedModels
    };
    try {
      fs.mkdirSync(stateDir, { recursive: true });
      safeWriteJsonSync(cachePath, payload);
      const st = origFsMethods.statSync(cachePath);
      _lastPricingCacheSig = `${cachePath}:${st.size}:${st.mtimeMs}`;
    } catch { }

    setDynamicPricingCatalog(payload);
    loadPersistedPricingCatalog({ stateDir });
    const repricedCount = options.skipReprice ? 0 : await repriceUnpricedLedgerCallsAsync(options.agDir || null);
    cachedTokenHistoryAt = 0;

    return {
      ok: true,
      cached: false,
      updatedAt,
      fetchedAtMs: nowMs,
      sources,
      modelCount,
      customCount: getDynamicPricingCatalog().customCount || 0,
      repricedCount,
      errors
    };
  })();

  if (!isolated) {
    _activePricingSyncPromise = run.finally(() => {
      if (_activePricingSyncPromise === run) _activePricingSyncPromise = null;
    });
    return _activePricingSyncPromise;
  }
  return run;
}


let cachedPython = undefined;
function resolvePython() {
  if (cachedPython !== undefined) return cachedPython;
  const home = os.homedir();
  const candidates = [];
  if (process.env.AG_METER_PYTHON) candidates.push(process.env.AG_METER_PYTHON);
  candidates.push(
    path.join(home, '.cache', 'codex-runtimes', 'codex-primary-runtime', 'dependencies', 'python', process.platform === 'win32' ? 'python.exe' : 'bin/python3')
  );
  if (process.platform === 'win32') {
    const localPrograms = path.join(process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'Programs', 'Python');
    if (fs.existsSync(localPrograms)) {
      for (const dir of fs.readdirSync(localPrograms).sort().reverse()) {
        candidates.push(path.join(localPrograms, dir, 'python.exe'));
      }
    }
  }
  for (const p of candidates) {
    try {
      if (p && fs.existsSync(p) && fs.statSync(p).size > 0) {
        cachedPython = p;
        return cachedPython;
      }
    } catch { }
  }
  for (const cmd of process.platform === 'win32' ? ['python', 'python3', 'py'] : ['python3', 'python']) {
    try {
      const check = spawnSync(cmd, ['-c', 'import sys; print(sys.executable)'], { encoding: 'utf8', timeout: 3000, windowsHide: true });
      if (check.status === 0 && check.stdout.trim()) {
        cachedPython = check.stdout.trim().split(/\r?\n/)[0];
        return cachedPython;
      }
    } catch { }
  }
  cachedPython = null;
  return null;
}

/**
 * 规范化模型标识符（小写且去掉 proto 常见 MODEL_ 前缀）
 * @param {string} raw
 * @returns {string}
 */
function normalizeModelKeyForCap(raw) {
  if (raw === null || raw === undefined) return '';
  return String(raw).trim().toLowerCase().replace(/^model_/, '');
}

/**
 * 读取正整数能力数值；非正数或非法值统一返回 null
 * @param {unknown} v
 * @returns {number|null}
 */
function toPositiveIntOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/**
 * 读取非负整数能力数值（如 minThinkingBudget/maxOutputTokens 为 0）
 * @param {unknown} v
 * @returns {number|null}
 */
function toNonNegativeIntOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

/**
 * 解析 LanguageServerService.GetAvailableModels 响应为安全能力映射表
 * 仅提取数值/枚举/标签元数据，不保留敏感或无关负载
 * @param {object|null|undefined} raw
 * @returns {Record<string, object>}
 */
function parseAvailableModelsResponse(raw) {
  const out = Object.create(null);
  const modelsObj = raw?.response?.models || raw?.models || (raw && typeof raw === 'object' && !Array.isArray(raw) && !raw.userStatus ? raw : null);
  if (!modelsObj || typeof modelsObj !== 'object') return out;

  const entries = Array.isArray(modelsObj)
    ? modelsObj.map(item => [item?.model || item?.modelId || item?.id || '', item])
    : Object.entries(modelsObj);

  for (const [entryKey, d] of entries) {
    if (!d || typeof d !== 'object') continue;
    const rawId = String(d.model || d.modelId || entryKey || '').trim();
    if (!rawId) continue;
    const normKey = normalizeModelKeyForCap(rawId);
    const entry = {
      modelId: rawId,
      normalizedId: normKey,
      displayName: typeof d.displayName === 'string' && d.displayName.trim() ? d.displayName.trim() : null,
      maxTokens: toPositiveIntOrNull(d.maxTokens ?? d.max_tokens),
      maxOutputTokens: toNonNegativeIntOrNull(d.maxOutputTokens ?? d.max_output_tokens),
      thinkingBudget: toNonNegativeIntOrNull(d.thinkingBudget ?? d.thinking_budget),
      minThinkingBudget: toNonNegativeIntOrNull(d.minThinkingBudget ?? d.min_thinking_budget),
      thinkingLevel: typeof (d.thinkingLevel ?? d.thinking_level) === 'string' ? (d.thinkingLevel ?? d.thinking_level) : null,
      supportsModelInfoOverride: typeof (d.supportsModelInfoOverride ?? d.supports_model_info_override) === 'boolean'
        ? Boolean(d.supportsModelInfoOverride ?? d.supports_model_info_override)
        : null,
      modelProvider: typeof (d.modelProvider ?? d.model_provider) === 'string' ? (d.modelProvider ?? d.model_provider) : null,
      disabled: typeof d.disabled === 'boolean' ? d.disabled : null,
      recommended: typeof d.recommended === 'boolean' ? d.recommended : null,
      tagTitle: typeof (d.tagTitle ?? d.tag_title) === 'string' ? (d.tagTitle ?? d.tag_title).trim() : null,
      tagDescription: typeof (d.tagDescription ?? d.tag_description) === 'string' ? (d.tagDescription ?? d.tag_description).trim() : null,
      capabilitySource: 'get_available_models'
    };
    if (normKey) out[normKey] = entry;
    if (entryKey && normalizeModelKeyForCap(entryKey) && !out[normalizeModelKeyForCap(entryKey)]) {
      out[normalizeModelKeyForCap(entryKey)] = entry;
    }
  }
  return out;
}

/**
 * 从会话 steps[].metadata.modelInfo 中提取实测上报的模型能力元数据
 * 严格隐私边界：仅提取 ModelInfo 数值与枚举标识，不读取/存储任何用户消息文本或令牌
 * @param {Array<object>} steps
 * @returns {Record<string, object>}
 */
function extractObservedModelInfoFromSteps(steps) {
  const out = Object.create(null);
  if (!Array.isArray(steps)) return out;
  for (const s of steps) {
    const md = s?.metadata;
    const mi = md?.modelInfo || md?.model_info;
    if (!mi || typeof mi !== 'object') continue;
    const rawId = String(
      mi.modelId || mi.model_id || md.requestedModel?.model || md.generatorModel?.model || ''
    ).trim();
    const normKey = normalizeModelKeyForCap(rawId);
    const maxTokens = toPositiveIntOrNull(mi.maxTokens ?? mi.max_tokens);
    const maxOutputTokens = toNonNegativeIntOrNull(mi.maxOutputTokens ?? mi.max_output_tokens);
    if (!normKey || (!maxTokens && maxOutputTokens === null)) continue;
    out[normKey] = {
      modelId: rawId,
      normalizedId: normKey,
      displayName: typeof (mi.displayName ?? mi.display_name) === 'string' ? (mi.displayName ?? mi.display_name).trim() : null,
      maxTokens,
      maxOutputTokens,
      thinkingBudget: toNonNegativeIntOrNull(mi.thinkingBudget ?? mi.thinking_budget),
      minThinkingBudget: toNonNegativeIntOrNull(mi.minThinkingBudget ?? mi.min_thinking_budget),
      thinkingLevel: typeof (mi.thinkingLevel ?? mi.thinking_level) === 'string' ? (mi.thinkingLevel ?? mi.thinking_level) : null,
      capabilitySource: 'step_model_info'
    };
  }
  return out;
}

/**
 * 将 GetAvailableModels 与 Step.metadata.modelInfo 的能力字段安全合并到 cascadeModelConfigs
 * 不做按模型名称猜上限；缺失能力保持 null
 */
function mergeModelCapabilitiesIntoConfigs(configs, availableMap = null, stepCapsMap = null) {
  const list = Array.isArray(configs) ? configs.slice() : [];
  const availEntries = availableMap && typeof availableMap === 'object' ? Object.values(availableMap) : [];
  const stepEntries = stepCapsMap && typeof stepCapsMap === 'object' ? Object.values(stepCapsMap) : [];

  const lookupCap = (candidates, label) => {
    for (const c of candidates) {
      const k = normalizeModelKeyForCap(c);
      if (!k) continue;
      if (availableMap?.[k]) return availableMap[k];
      if (stepCapsMap?.[k]) return stepCapsMap[k];
    }
    const cleanLbl = typeof label === 'string' ? label.trim().toLowerCase() : '';
    if (cleanLbl) {
      const aMatches = availEntries.filter(e => e?.displayName && e.displayName.toLowerCase() === cleanLbl);
      if (aMatches.length === 1) return aMatches[0];
      const sMatches = stepEntries.filter(e => e?.displayName && e.displayName.toLowerCase() === cleanLbl);
      if (sMatches.length === 1) return sMatches[0];
    }
    return null;
  };

  const merged = list.map(cfg => {
    if (!cfg || typeof cfg !== 'object') return cfg;
    const cap = lookupCap([cfg.modelId, cfg.model, cfg.modelOrAlias?.model, cfg.modelOrAlias?.alias], cfg.label || cfg.modelDisplayName);
    if (!cap) return cfg;
    const next = { ...cfg };
    if (next.maxTokens == null && cap.maxTokens != null) next.maxTokens = cap.maxTokens;
    if (next.maxOutputTokens == null && cap.maxOutputTokens != null) next.maxOutputTokens = cap.maxOutputTokens;
    if (next.thinkingBudget == null && cap.thinkingBudget != null) next.thinkingBudget = cap.thinkingBudget;
    if (next.minThinkingBudget == null && cap.minThinkingBudget != null) next.minThinkingBudget = cap.minThinkingBudget;
    if (!next.thinkingLevel && cap.thinkingLevel) next.thinkingLevel = cap.thinkingLevel;
    if (next.supportsModelInfoOverride == null && cap.supportsModelInfoOverride != null) {
      next.supportsModelInfoOverride = cap.supportsModelInfoOverride;
    }
    if (!next.modelProvider && cap.modelProvider) next.modelProvider = cap.modelProvider;
    if (!next.capabilitySource && cap.capabilitySource) next.capabilitySource = cap.capabilitySource;
    if (next.disabled === undefined && cap.disabled !== null) next.disabled = cap.disabled;
    if (!next.tagTitle && cap.tagTitle) next.tagTitle = cap.tagTitle;
    if (!next.tagDescription && cap.tagDescription) next.tagDescription = cap.tagDescription;
    return next;
  });

  return merged;
}

function sanitizeCascadeModelConfig(c) {
  if (!c || typeof c !== 'object') return null;
  const tagTitle = typeof c.tagTitle === 'string' ? c.tagTitle.trim() : '';
  const tagDesc = typeof c.tagDescription === 'string' ? c.tagDescription.trim() : '';
  const isTagUnavailable = /unavailable|disabled|不可用|无权限|無權限/i.test(tagTitle);
  const isDecoTag = isDecorativeBadgeTagTitle(tagTitle);
  const isUnavail = Boolean(
    c.unavailable === true ||
    c.isUnavailable === true ||
    c.status === 'unavailable' ||
    c.disabled === true ||
    c.enabled === false ||
    isTagUnavailable
  );
  const isHist = Boolean(
    c.isHistorical === true ||
    c.historical === true ||
    c.deprecated === true ||
    c.isDeprecated === true ||
    (typeof c.label === 'string' && /\(legacy\)|\(deprecated\)|\(old\)/i.test(c.label))
  );
  const rawReason = String(c.unavailabilityReason || c.disabledReason || c.reason || '').trim();
  const safeReason = (rawReason && !isDecorativeBadgeTagTitle(rawReason)) ? rawReason : null;
  const fallbackTagReason = isUnavail ? (tagDesc || (!isDecoTag && tagTitle ? tagTitle : null)) : null;
  return {
    modelId: c.modelId || c.model || '',
    label: c.label || c.modelDisplayName || c.modelId || '',
    modelOrAlias: c.modelOrAlias || null,
    value: c.value !== undefined ? c.value : undefined,
    modelAlias: c.modelAlias !== undefined ? c.modelAlias : undefined,
    quotaInfo: c.quotaInfo ? {
      remainingFraction: typeof c.quotaInfo.remainingFraction === 'number' ? c.quotaInfo.remainingFraction : null,
      resetTime: c.quotaInfo.resetTime || null
    } : null,
    tagTitle: tagTitle || null,
    tagDescription: tagDesc || null,
    contextWindowOptions: Array.isArray(c.contextWindowOptions) ? c.contextWindowOptions : undefined,
    maxTokens: toPositiveIntOrNull(c.maxTokens ?? c.max_tokens),
    maxOutputTokens: toNonNegativeIntOrNull(c.maxOutputTokens ?? c.max_output_tokens),
    thinkingBudget: toNonNegativeIntOrNull(c.thinkingBudget ?? c.thinking_budget),
    minThinkingBudget: toNonNegativeIntOrNull(c.minThinkingBudget ?? c.min_thinking_budget),
    thinkingLevel: typeof (c.thinkingLevel ?? c.thinking_level) === 'string' ? (c.thinkingLevel ?? c.thinking_level) : null,
    supportsModelInfoOverride: typeof (c.supportsModelInfoOverride ?? c.supports_model_info_override) === 'boolean'
      ? Boolean(c.supportsModelInfoOverride ?? c.supports_model_info_override)
      : null,
    modelProvider: typeof (c.modelProvider ?? c.model_provider) === 'string' ? (c.modelProvider ?? c.model_provider) : null,
    capabilitySource: typeof c.capabilitySource === 'string' ? c.capabilitySource : null,
    disabled: c.disabled === true,
    allowedTiers: Array.isArray(c.allowedTiers) ? c.allowedTiers.slice() : undefined,
    unavailable: isUnavail,
    unavailabilityReason: safeReason || fallbackTagReason || null,
    notice: c.notice || c.clientNotice || c.warning || (!isUnavail && !isDecoTag && (tagTitle || tagDesc) ? `${tagTitle}${tagDesc ? `${tagTitle ? ' · ' : ''}${tagDesc}` : ''}` : null),
    decorativeBadgeTag: isDecoTag ? normalizeDecorativeBadgeTagTitle(tagTitle) : null,
    isHistorical: isHist,
    releaseDate: c.releaseDate || null,
    family: c.family || null,
    effort: c.effort || null,
    isRecommended: c.isRecommended === true,
    orchestratorRole: typeof c.orchestratorRole === 'string' ? c.orchestratorRole : undefined,
    plannerModel: c.plannerModel || undefined,
    executorModel: c.executorModel || undefined
  };
}

const FILES_CACHE_MAX_ENTRIES = 512;
const CONVERSATIONS_CACHE_MAX_ENTRIES = 32;
const filesCache = new Map();
const conversations = new Map();
const csrfTokenByOrigin = new Map();
let pythonQueue = Promise.resolve();

function setBoundedMap(map, key, val, maxEntries) {
  if (map.has(key)) map.delete(key);
  map.set(key, val);
  while (map.size > maxEntries) {
    const oldest = map.keys().next().value;
    map.delete(oldest);
  }
}

/**
 * 安全向目标数组追加大批量元素，避免 `target.push(...source)` 在超大会话 (>10 万项) 下触发 V8 参数栈溢出。
 */
function appendArrayItems(target, source) {
  if (!Array.isArray(target) || !Array.isArray(source) || source.length === 0) return target;
  for (let i = 0; i < source.length; i++) {
    target.push(source[i]);
  }
  return target;
}

const _collectorHttpsAgent = new https.Agent({ keepAlive: true, maxSockets: 8, rejectUnauthorized: false, proxyEnv: {} });
const _collectorHttpAgent = new http.Agent({ keepAlive: true, maxSockets: 8, proxyEnv: {} });

async function requestViaSessionFetch(sessionFetch, url, method, body, token, signal = null) {
  if (signal?.aborted) {
    const err = new Error('请求已取消');
    err.name = 'AbortError';
    throw err;
  }
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  let timer = null;
  const onAbort = () => {
    try { controller?.abort(signal.reason); } catch { }
  };
  if (controller && signal) {
    signal.addEventListener('abort', onAbort, { once: true });
  }
  if (controller) {
    timer = setTimeout(() => controller.abort(new Error('本机接口读取超时')), 20000);
  }
  try {
    const res = await sessionFetch(url, {
      method: method ? 'POST' : 'GET',
      headers: method ? { 'Content-Type': 'application/json', 'Connect-Protocol-Version': '1', 'x-codeium-csrf-token': token } : {},
      ...(method ? { body: JSON.stringify(body) } : {}),
      ...(controller ? { signal: controller.signal } : {})
    });
    if (signal?.aborted) {
      const err = new Error('请求已取消');
      err.name = 'AbortError';
      throw err;
    }
    const text = typeof res?.text === 'function' ? await res.text() : '';
    if (Buffer.byteLength(text, 'utf8') > 96 * 1024 * 1024) {
      throw new Error('本地响应过大，扫描不完整');
    }
    if (Number(res?.status) !== 200) {
      throw new Error(`本机接口 HTTP ${res?.status}`);
    }
    return method ? JSON.parse(text) : text;
  } catch (err) {
    if (signal?.aborted) {
      const abortErr = new Error('请求已取消');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    if (err && (err.name === 'AbortError' || /本机接口读取超时/.test(String(err.message || '')))) {
      throw new Error('本机接口读取超时');
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
    if (signal) {
      try { signal.removeEventListener('abort', onAbort); } catch { }
    }
  }
}

function request(origin, method, body, token, signal = null, requestOptions = null) {
  const url = method ? `${origin}/exa.language_server_pb.LanguageServerService/${method}` : origin + '/';
  if (typeof requestOptions?.sessionFetch === 'function') {
    return requestViaSessionFetch(requestOptions.sessionFetch, url, method, body, token, signal);
  }
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const err = new Error('请求已取消');
      err.name = 'AbortError';
      reject(err);
      return;
    }
    const isHttps = url.startsWith('https:');
    const transport = isHttps ? https : http;
    const req = transport.request(url, {
      agent: isHttps ? _collectorHttpsAgent : _collectorHttpAgent,
      rejectUnauthorized: false,
      method: method ? 'POST' : 'GET',
      headers: method ? { 'Content-Type': 'application/json', 'Connect-Protocol-Version': '1', 'x-codeium-csrf-token': token } : {},
      ...(signal ? { signal } : {})
    }, response => {
      const chunks = [];
      let size = 0;
      response.on('data', chunk => {
        size += chunk.length;
        if (size > 96 * 1024 * 1024) {
          req.destroy(new Error('本地响应过大，扫描不完整'));
          return;
        }
        chunks.push(chunk);
      });
      response.on('end', () => {
        if (signal?.aborted) {
          const err = new Error('请求已取消');
          err.name = 'AbortError';
          reject(err);
          return;
        }
        const text = Buffer.concat(chunks).toString();
        if (response.statusCode !== 200) reject(new Error(`本机接口 HTTP ${response.statusCode}`));
        else { try { resolve(method ? JSON.parse(text) : text); } catch (e) { reject(e); } }
      });
    });
    req.setTimeout(20000, () => req.destroy(new Error('本机接口读取超时')));
    req.on('error', reject);
    req.end(method ? JSON.stringify(body) : undefined);
  });
}

function pythonScan(items, signal = null) {
  const task = pythonQueue.then(() => {
    if (signal?.aborted) return items.map(item => ({ key: item.key, ...empty(), status: 'unknown', unknownParts: ['扫描已切换会话取消'] }));
    return runPythonScan(items, signal);
  });
  pythonQueue = task.catch(() => { });
  return task;
}

function runPythonScan(items, signal = null) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return resolve(items.map(item => ({ key: item.key, ...empty(), status: 'unknown', unknownParts: ['扫描已切换会话取消'] })));
    const py = resolvePython();
    if (!py) return reject(new Error('本地 Python 解析环境不可用'));
    const source = fs.readFileSync(path.join(__dirname, 'attachment_scan.py'), 'utf8');
    const child = spawn(py, ['-I', '-c', source, '--json-lines'], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let output = '', errors = '', timedOut = false, aborted = false;
    const completed = [];
    const onAbort = () => { aborted = true; try { child.kill(); } catch { } };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, 120000);
    child.stdout.on('data', chunk => { output += chunk; let at; while ((at = output.indexOf('\n')) >= 0) { const line = output.slice(0, at).trim(); output = output.slice(at + 1); if (line) { try { completed.push(JSON.parse(line)); } catch { } } } }); child.stderr.on('data', chunk => { if (errors.length < 1000) errors += chunk; });
    child.on('error', e => { clearTimeout(timer); if (signal) signal.removeEventListener('abort', onAbort); reject(e); });
    child.on('close', code => { clearTimeout(timer); if (signal) signal.removeEventListener('abort', onAbort); const reason = aborted ? '扫描已切换会话取消' : timedOut ? '扫描超时，未完成部分不计为零' : code !== 0 ? '解析进程失败：' + errors.slice(0, 160) : '附件没有返回解析结果'; const done = new Set(completed.map(v => v.key)); for (const item of items) if (!done.has(item.key)) completed.push({ key: item.key, ...empty(), status: 'unknown', unknownParts: [reason] }); resolve(completed); });
    child.stdin.on('error', () => { }); child.stdin.end(JSON.stringify(items));
  });
}

function getImageDimensions(buf) {
  try {
    if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    if (buf.length >= 10 && (buf.toString('ascii', 0, 6) === 'GIF87a' || buf.toString('ascii', 0, 6) === 'GIF89a')) {
      return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    }
    if (buf.length >= 26 && buf[0] === 0x42 && buf[1] === 0x4D) {
      return { width: Math.abs(buf.readInt32LE(18)), height: Math.abs(buf.readInt32LE(22)) };
    }
    if (buf.length >= 16 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
      const chunk = buf.toString('ascii', 12, 16);
      if (chunk === 'VP8 ' && buf.length >= 30) {
        if ((buf[20] & 0x01) === 0 && buf[23] === 0x9D && buf[24] === 0x01 && buf[25] === 0x2A) {
          const width = buf.readUInt16LE(26) & 0x3FFF;
          const height = buf.readUInt16LE(28) & 0x3FFF;
          if (width > 0 && height > 0) return { width, height };
        }
      } else if (chunk === 'VP8L' && buf.length >= 25 && buf[20] === 0x2F) {
        const packed = buf.readUInt32LE(21);
        const width = (packed & 0x3FFF) + 1;
        const height = ((packed >>> 14) & 0x3FFF) + 1;
        if (width > 0 && height > 0) return { width, height };
      } else if (chunk === 'VP8X' && buf.length >= 30) {
        const width = buf.readUIntLE(24, 3) + 1;
        const height = buf.readUIntLE(27, 3) + 1;
        if (width > 0 && height > 0) return { width, height };
      }
    }
    if (buf.length >= 4 && buf[0] === 0xFF && buf[1] === 0xD8) {
      let offset = 2;
      while (offset < buf.length - 8) {
        if (buf[offset] === 0xFF && [0xC0, 0xC1, 0xC2, 0xC3].includes(buf[offset + 1])) {
          return { height: buf.readUInt16BE(offset + 5), width: buf.readUInt16BE(offset + 7) };
        } else if (buf[offset] === 0xFF) {
          const len = buf.readUInt16BE(offset + 2);
          offset += 2 + len;
        } else {
          offset++;
        }
      }
    }
  } catch { }
  return { width: null, height: null };
}

const INLINE_IMAGE_DIMS_CACHE = new Map();
const MAX_INLINE_IMAGE_DIMS_CACHE = 512;

/**
 * 解析并缓存内联 Base64 图片尺寸与字节长度，优先仅解码头部前 128 个字符以降低大图片内存分配
 */
function inspectInlineImageMeta(uri, mime, b64) {
  const safeUri = String(uri || '');
  const safeMime = String(mime || '').toLowerCase();
  const raw = String(b64 || '');
  const cacheKey = raw.length <= 256
    ? `${safeMime}|${raw}`
    : `${safeUri}|${safeMime}|${raw.length}|${raw.slice(0, 64)}|${raw.slice(-64)}`;

  if (INLINE_IMAGE_DIMS_CACHE.has(cacheKey)) {
    const cachedMeta = INLINE_IMAGE_DIMS_CACHE.get(cacheKey);
    INLINE_IMAGE_DIMS_CACHE.delete(cacheKey);
    INLINE_IMAGE_DIMS_CACHE.set(cacheKey, cachedMeta);
    return { ...cachedMeta, cacheHit: true };
  }

  let dims = { width: null, height: null };
  let bytes = 0;
  const hasWhitespace = raw.indexOf('\n') !== -1 || raw.indexOf('\r') !== -1 || raw.indexOf(' ') !== -1 || raw.indexOf('\t') !== -1;

  if (!hasWhitespace && raw.length > 128) {
    // PNG/GIF/BMP/WebP 宽高均在前 30 字节内，先解码前 128 字符避免每次全量分配 Buffer
    const headDims = getImageDimensions(Buffer.from(raw.slice(0, 128), 'base64'));
    if (headDims.width && headDims.height) {
      dims = headDims;
      bytes = Buffer.byteLength(raw, 'base64');
    } else {
      const fullBuf = Buffer.from(raw, 'base64');
      dims = getImageDimensions(fullBuf);
      bytes = fullBuf.length;
    }
  } else {
    const fullBuf = Buffer.from(raw, 'base64');
    dims = getImageDimensions(fullBuf);
    bytes = fullBuf.length;
  }

  const meta = { width: dims.width, height: dims.height, bytes };
  setBoundedMap(INLINE_IMAGE_DIMS_CACHE, cacheKey, meta, MAX_INLINE_IMAGE_DIMS_CACHE);
  return { ...meta, cacheHit: false };
}

function calcImageTokens(w, h) {
  if (!w || !h) return [258, 1120];
  if (w <= 384 && h <= 384) return [258, 258];
  const tiles = Math.ceil(w / 768) * Math.ceil(h / 768);
  const tok = tiles * 258;
  return [tok, Math.max(tok, (w > 384 || h > 384) ? 1120 : 258)];
}

async function scanFiles(media, scanOptions = {}) {
  const signal = scanOptions?.signal || null;
  const results = new Map(), work = [];
  for (const item of media) {
    if (signal?.aborted) break;
    try {
      if (item.inlineData) {
        const mime = String(item.mime || '').toLowerCase();
        if (mime.startsWith('image/')) {
          const meta = inspectInlineImageMeta(item.uri, mime, item.inlineData);
          const [low, high] = calcImageTokens(meta.width, meta.height);
          results.set(item.uri, {
            status: 'parsed',
            width: meta.width,
            height: meta.height,
            chars: 0,
            dimensions: meta.width ? `${meta.width}×${meta.height}` : null,
            bytes: meta.bytes,
            low,
            high,
            unknownParts: []
          });
          continue;
        }
        const buf = Buffer.from(item.inlineData, 'base64');
        if (mime.startsWith('text/') || mime === 'application/json' || mime === 'text/csv') {
          const text = buf.toString('utf8');
          const m = measure(text);
          results.set(item.uri, {
            status: 'parsed',
            chars: text.length,
            bytes: buf.length,
            low: m.low,
            high: m.high,
            unknownParts: []
          });
          continue;
        } else {
          const est = Math.ceil(buf.length / 4);
          results.set(item.uri, {
            status: 'parsed',
            chars: buf.length,
            bytes: buf.length,
            low: Math.ceil(est * 0.7),
            high: Math.ceil(est * 1.4),
            unknownParts: []
          });
          continue;
        }
      }
      if (!item.inlineData && (scanOptions.isRemote === true || /^(?:ssh|vscode-remote|remote):/i.test(String(item.uri || '')))) {
        results.set(item.uri, {
          ...empty(),
          status: 'unknown',
          remoteSkipped: true,
          unknownParts: [item.reason || '远程/SSH 对话不支持扫描远端磁盘附件']
        });
        continue;
      }
      if (!item.uri || /^https?:/i.test(item.uri)) throw new Error('无可用本地附件，内容未知');
      const targetPath = item.uri.startsWith('file:') ? fileURLToPath(item.uri) : item.uri;
      let target;
      let stat;
      try {
        target = await fs.promises.realpath(targetPath);
        stat = await fs.promises.stat(target);
      } catch (fsErr) {
        if (fsErr && (fsErr.code === 'ENOENT' || fsErr.code === 'ENOTDIR')) {
          throw new Error('附件文件不存在或已移动');
        }
        throw fsErr;
      }
      if (!stat.isFile()) throw new Error('附件不是普通文件');
      const key = `${target.toLowerCase()}|${stat.size}|${stat.mtimeMs}`;
      if (filesCache.has(key)) {
        const hit = filesCache.get(key);
        setBoundedMap(filesCache, key, hit, FILES_CACHE_MAX_ENTRIES);
        results.set(item.uri, hit);
      } else {
        work.push({ key: item.uri, path: target, cacheKey: key });
      }
    } catch (e) { results.set(item.uri, { ...empty(), status: 'unknown', unknownParts: [item.reason || e.message] }); }
  }
  if (work.length && !signal?.aborted) {
    try {
      let nativeBin = null;
      let nativeInst = null;
      try {
        nativeBin = require('./native-bin');
        const inst = nativeBin.getInstalledNative(scanOptions);
        if (inst && inst.ok && inst.path && inst.info) {
          let pyBuf = null;
          try {
            pyBuf = fs.readFileSync(path.join(__dirname, 'attachment_scan.py'));
          } catch {}
          if (nativeBin.nativeSupports(nativeBin.CAP_ATTACH, inst.info, pyBuf)) {
            nativeInst = inst;
          }
        }
      } catch {
        nativeBin = null;
        nativeInst = null;
      }

      let parsed = [];
      if (!nativeInst) {
        parsed = await pythonScan(work.map(({ key, path: filePath }) => ({ key, path: filePath })), signal);
      } else {
        const PY_PREFERRED = new Set(['.xlsx', '.xlsm', '.xltx', '.xltm', '.xls', '.xlsb', '.docx', '.pptx', '.pdf']);
        const py = scanOptions._disablePythonForTest === true ? null : resolvePython();
        const nativeJobs = [];
        const pyJobs = [];
        for (const j of work) {
          const ext = path.extname(j.path || '').toLowerCase();
          if (PY_PREFERRED.has(ext) && py) {
            pyJobs.push(j);
          } else {
            nativeJobs.push(j);
          }
        }

        const tasks = [];
        if (nativeJobs.length) {
          tasks.push(
            nativeBin.runNativeAttachmentScan(
              nativeJobs.map(({ key, path: filePath }) => ({ key, path: filePath })),
              { binPath: nativeInst.path, signal, timeoutMs: 120000 }
            ).catch(async (nativeErr) => {
              if (py && !signal?.aborted) {
                return pythonScan(nativeJobs.map(({ key, path: filePath }) => ({ key, path: filePath })), signal);
              }
              return nativeJobs.map(j => ({
                key: j.key,
                ...empty(),
                status: 'unknown',
                unknownParts: [nativeErr?.message || '原生附件扫描失败']
              }));
            })
          );
        }
        if (pyJobs.length) {
          tasks.push(
            pythonScan(pyJobs.map(({ key, path: filePath }) => ({ key, path: filePath })), signal)
              .catch(err => pyJobs.map(j => ({
                key: j.key,
                ...empty(),
                status: 'unknown',
                unknownParts: [err?.message || '本地 Python 解析环境不可用']
              })))
          );
        }
        const batches = await Promise.all(tasks);
        for (const batch of batches) {
          if (Array.isArray(batch)) parsed.push(...batch);
        }
      }

      for (const result of parsed) {
        const job = work.find(w => w.key === result.key);
        if (job) {
          if (result && result.status !== 'unknown') {
            setBoundedMap(filesCache, job.cacheKey, result, FILES_CACHE_MAX_ENTRIES);
          }
          results.set(job.key, result);
        }
      }
    } catch (e) { for (const job of work) results.set(job.key, { ...empty(), status: 'unknown', unknownParts: [e.message] }); }
  }
  return media.map(item => ({ ...item, ...(results.get(item.uri) || { ...empty(), status: 'unknown', unknownParts: ['未返回附件统计'] }), uri: undefined, key: undefined }));
}

let collectSeqCounter = 0;
let collectTaskSeq = 0;
const latestCollectSeqByOrigin = new Map();

async function resolveCollectCsrfToken(origin, signal, options = {}, isSuperseded = null) {
  let token = '';
  let hasConfig = false;
  let htmlFetchErr = null;
  const reqOpts = typeof options?.sessionFetch === 'function' ? { sessionFetch: options.sessionFetch } : null;
  try {
    const html = await request(origin, null, null, null, signal, reqOpts);
    if (typeof isSuperseded === 'function' && isSuperseded()) return '';
    const match = String(html || '').match(/window\.__APP_CONFIG__\s*=\s*(\{.*?\})\s*;/s);
    if (match) {
      hasConfig = true;
      const parsed = JSON.parse(match[1]);
      token = typeof parsed?.csrfToken === 'string' ? parsed.csrfToken.trim() : '';
    }
  } catch (err) {
    if (err?.name === 'AbortError' || signal?.aborted) throw err;
    htmlFetchErr = err;
  }

  const canFallback = !htmlFetchErr || /HTTP 40[13]\b/.test(String(htmlFetchErr.message || ''));
  const canUseExplicitOriginAuth = canFallback || /HTTP 404\b/.test(String(htmlFetchErr?.message || ''));
  if (!token && canFallback) {
    try {
      const { resolveOriginCsrfToken } = require('./local-api');
      const fallbackToken = resolveOriginCsrfToken(origin, options);
      if (fallbackToken) {
        token = fallbackToken;
        hasConfig = true;
      }
    } catch { }
  }
  if (!token && canUseExplicitOriginAuth && typeof options?.resolveCsrfToken === 'function') {
    try {
      const resolved = await options.resolveCsrfToken(origin);
      if (typeof isSuperseded === 'function' && isSuperseded()) return '';
      const cleanResolved = typeof resolved === 'string' ? resolved.trim() : '';
      if (cleanResolved) {
        token = cleanResolved;
        hasConfig = true;
      }
    } catch { }
  }
  if (!token && canFallback && typeof options?.refreshCapturedCsrfToken === 'function') {
    try {
      const refreshedToken = String((await options.refreshCapturedCsrfToken(origin)) || '').trim();
      if (refreshedToken) {
        token = refreshedToken;
        hasConfig = true;
      }
    } catch { }
  }
  if (!token && canUseExplicitOriginAuth && typeof options?.csrfToken === 'string' && options.csrfToken.trim()) {
    token = options.csrfToken.trim();
    hasConfig = true;
  }

  if (!token && htmlFetchErr) throw htmlFetchErr;
  if (!hasConfig) throw new Error('Antigravity 本地连接信息尚未就绪，请稍后重试');
  if (!token) throw new Error('Antigravity 本地鉴权信息尚未就绪，请稍后重试');
  return token;
}

const incrementalReadStats = {
  collectProbeHits: 0,
  collectIncrementalRuns: 0,
  collectStreamingTailRuns: 0,
  collectFullRuns: 0,
  transcriptCacheHits: 0,
  transcriptDiskCacheHits: 0,
  transcriptIncrementalReads: 0,
  transcriptFullReads: 0,
  transcriptLastBytesRead: 0,
  transcriptOversizedLines: 0,
  transcriptDoubleParseAvoided: 0,
  transcriptCompactedEvents: 0,
  transcriptOverlayStepClonesAvoided: 0,
  timelineStreamingInPlaceUpdates: 0,
  timelineCacheHits: 0,
  tokenHistoryDiskSigHits: 0,
  speedDbDiskCacheHits: 0,
  ledgerFullReads: 0,
  sqliteWindowQueries: 0,
  sqliteStreamingReprices: 0,
  sqliteStreamingRepairs: 0,
  dbMetaStreamingReads: 0,
  transcriptNoopFastPathHits: 0,
  dbBackfillSigSkips: 0,
  historyLedgerAlignShortCircuits: 0
};

function getIncrementalReadStats() {
  return {
    ...incrementalReadStats,
    fullReads: incrementalReadStats.transcriptFullReads
  };
}

let cachedTokenHistoryDiskSig = '';
let cachedTokenHistoryBaseSig = '';
let cachedTokenHistoryTranscriptSigs = null;

const _allTrajectoriesSummaryCache = new Map();
const ALL_TRAJECTORIES_SUMMARY_TTL_MS = 15000;
const _turnStateResultCache = new Map();
const TURN_STATE_IDLE_TTL_MS = 15000;
const COLLECT_RUNNING_TTL_MS = 12000;
const COLLECT_IDLE_TTL_MS = 30000;

function isCascadeStatusRunning(status) {
  return /RUNNING|STREAM|THINK|ACTIVE|IN_PROGRESS/i.test(String(status || ''));
}

async function fetchAllCascadeTrajectoriesCached(origin, callFn, options = {}) {
  const key = String(origin || '').toLowerCase();
  const now = Date.now();
  if (!options.force) {
    const cached = _allTrajectoriesSummaryCache.get(key);
    if (cached && (now - cached.at) < ALL_TRAJECTORIES_SUMMARY_TTL_MS) {
      return cached.data;
    }
  }
  const data = await callFn('GetAllCascadeTrajectories', {});
  if (data && typeof data === 'object') {
    setBoundedMap(_allTrajectoriesSummaryCache, key, { at: Date.now(), data }, 16);
  }
  return data;
}

function clearIncrementalReadCachesForTest() {
  conversations.clear();
  csrfTokenByOrigin.clear();
  latestCollectSeqByOrigin.clear();
  _allTrajectoriesSummaryCache.clear();
  _turnStateResultCache.clear();
  _turnStateGmCountCache.clear();
  transcriptTimelineIncrementalCache.clear();
  sessionTimelineResultCache.clear();
  coldArchiveCacheByPath.clear();
  billingTranscriptTitleCache.clear();
  cachedTokenHistory = null;
  cachedTokenHistoryAt = 0;
  cachedTokenHistoryScope = '';
  cachedTokenHistoryDiskSig = '';
  cachedTokenHistoryBaseSig = '';
  cachedTokenHistoryTranscriptSigs = null;
  incrementalReadStats.collectProbeHits = 0;
  incrementalReadStats.collectIncrementalRuns = 0;
  incrementalReadStats.collectStreamingTailRuns = 0;
  incrementalReadStats.collectFullRuns = 0;
  incrementalReadStats.transcriptCacheHits = 0;
  incrementalReadStats.transcriptIncrementalReads = 0;
  incrementalReadStats.transcriptFullReads = 0;
  incrementalReadStats.transcriptLastBytesRead = 0;
  incrementalReadStats.transcriptOversizedLines = 0;
  incrementalReadStats.transcriptDoubleParseAvoided = 0;
  incrementalReadStats.transcriptCompactedEvents = 0;
  incrementalReadStats.transcriptOverlayStepClonesAvoided = 0;
  incrementalReadStats.timelineStreamingInPlaceUpdates = 0;
  incrementalReadStats.timelineCacheHits = 0;
  incrementalReadStats.tokenHistoryDiskSigHits = 0;
  incrementalReadStats.ledgerFullReads = 0;
  incrementalReadStats.sqliteWindowQueries = 0;
  incrementalReadStats.sqliteStreamingReprices = 0;
  incrementalReadStats.sqliteStreamingRepairs = 0;
  incrementalReadStats.dbMetaStreamingReads = 0;
  incrementalReadStats.sqliteLedgerCacheHits = 0;
  incrementalReadStats.coldArchiveCacheHits = 0;
  incrementalReadStats.coldArchiveFullReads = 0;
  incrementalReadStats.transcriptNoopFastPathHits = 0;
  incrementalReadStats.dbBackfillSigSkips = 0;
  incrementalReadStats.historyLedgerAlignShortCircuits = 0;
}

function getIncrementalReadStatsForTest() {
  return { ...incrementalReadStats };
}

function getRuntimeCacheBoundsStatsForTest() {
  return {
    sizes: {
      sessionTaskQuotaHistory: sessionTaskQuotaHistory.size,
      activeTaskQuotaBySession: activeTaskQuotaBySession.size,
      previousTurnCallIdsBySession: previousTurnCallIdsBySession.size,
      turnStateGmCountCache: _turnStateGmCountCache.size,
      annotationsPbtxtCache: annotationsPbtxtCache.size,
      conversationSummariesDbCache: conversationSummariesDbCache.size,
      subagentDbFileMetaCache: subagentDbFileMetaCache.size,
      conversationDbMetaCache: conversationDbMetaCache.size,
      transcriptFileCache: transcriptFileCache.size,
      ledgerCacheByPath: ledgerCacheByPath.size,
      coldArchiveCacheByPath: coldArchiveCacheByPath.size,
      recentQuotaFetchesByAccount: recentQuotaFetchesByAccount.size,
      cachedUserStatusByOrigin: cachedUserStatusByOrigin.size,
      cachedQuotaStateByOrigin: cachedQuotaStateByOrigin.size,
      cachedQuotaByAccount: cachedQuotaByAccount.size,
      quotaBackoffByScope: quotaBackoffByScope.size,
      quotaExpectedAccountByOrigin: quotaExpectedAccountByOrigin.size,
      csrfTokenByOrigin: csrfTokenByOrigin.size,
      latestCollectSeqByOrigin: latestCollectSeqByOrigin.size,
      inlineImageDimsCache: INLINE_IMAGE_DIMS_CACHE.size
    },
    limits: {
      sessionTaskQuotaHistory: MAX_SESSION_TASK_QUOTA_SESSIONS,
      activeTaskQuotaBySession: MAX_SESSION_TASK_QUOTA_SESSIONS,
      previousTurnCallIdsBySession: MAX_SESSION_TASK_QUOTA_SESSIONS,
      prevTurnCallIdsPerSession: MAX_PREV_TURN_CALL_IDS_PER_SESSION,
      turnStateGmCountCache: MAX_TURN_STATE_GM_CACHE_ENTRIES,
      annotationsPbtxtCache: MAX_ANNOTATIONS_PBTXT_CACHE_ENTRIES,
      conversationSummariesDbCache: MAX_CONVERSATION_SUMMARIES_DB_CACHE_ENTRIES,
      subagentDbFileMetaCache: MAX_SUBAGENT_DB_META_CACHE_ENTRIES,
      conversationDbMetaCache: MAX_CONVERSATION_DB_CACHE_ENTRIES,
      transcriptFileCache: MAX_TRANSCRIPT_FILE_CACHE_ENTRIES,
      ledgerCacheByPath: MAX_LEDGER_MEM_CACHE_ENTRIES,
      coldArchiveCacheByPath: MAX_COLD_ARCHIVE_CACHE_ENTRIES,
      recentQuotaFetchesByAccount: MAX_RECENT_QUOTA_FETCH_ACCOUNTS,
      cachedUserStatusByOrigin: MAX_QUOTA_ORIGIN_CACHE_ENTRIES,
      cachedQuotaStateByOrigin: MAX_QUOTA_ORIGIN_CACHE_ENTRIES,
      cachedQuotaByAccount: MAX_QUOTA_ACCOUNT_CACHE_ENTRIES,
      quotaBackoffByScope: MAX_QUOTA_ACCOUNT_CACHE_ENTRIES,
      quotaExpectedAccountByOrigin: MAX_QUOTA_ACCOUNT_CACHE_ENTRIES,
      csrfTokenByOrigin: MAX_QUOTA_ORIGIN_CACHE_ENTRIES,
      latestCollectSeqByOrigin: MAX_QUOTA_ORIGIN_CACHE_ENTRIES,
      inlineImageDimsCache: MAX_INLINE_IMAGE_DIMS_CACHE
    }
  };
}

/**
 * 计算单步的轻量签名，用于判定长会话末尾最后一步是否仍在更新。
 */
function buildLastStepSignature(step) {
  if (!step || typeof step !== 'object') return '';
  const st = String(step.status || step.metadata?.status || '');
  const respLen = String(step.plannerResponse?.modifiedResponse || step.plannerResponse?.response || '').length;
  const thinkLen = String(step.plannerResponse?.thinking || '').length;
  const userLen = String(step.userInput?.userResponse || '').length;
  const errLen = String(step.errorMessage || step.error || '').length;
  const hasCp = Boolean(step.checkpoint || step.checkpointMetadata);
  return `${st}|${respLen}|${thinkLen}|${userLen}|${errLen}|${hasCp ? 1 : 0}`;
}

/**
 * 将尾部增量步骤的 analyzeSteps 结果合并到基线 session 汇总中（仅适用于增量部分不含 checkpoint 的常规追加场景）。
 */
function mergeAnalyzedStepDelta(baseSession, deltaSession, baseStepOffset) {
  if (!baseSession || !deltaSession) return deltaSession || baseSession;
  const offset = Math.max(0, Number(baseStepOffset) || 0);
  const clonePair = (p) => ({
    chars: Number(p?.chars || 0),
    bytes: Number(p?.bytes || 0),
    low: Number(p?.low || 0),
    high: Number(p?.high || 0)
  });
  const addPair = (a, b) => {
    const out = clonePair(a);
    out.chars += Number(b?.chars || 0);
    out.bytes += Number(b?.bytes || 0);
    out.low += Number(b?.low || 0);
    out.high += Number(b?.high || 0);
    return out;
  };

  const groups = {
    user: addPair(baseSession.groups?.user, deltaSession.groups?.user),
    assistant: addPair(baseSession.groups?.assistant, deltaSession.groups?.assistant),
    thinking: addPair(baseSession.groups?.thinking, deltaSession.groups?.thinking),
    tools: addPair(baseSession.groups?.tools, deltaSession.groups?.tools),
    summaries: addPair(baseSession.groups?.summaries, deltaSession.groups?.summaries)
  };
  const bSub = baseSession.compositionSubgroups || {};
  const dSub = deltaSession.compositionSubgroups || {};
  const compositionSubgroups = {
    injections: addPair(bSub.injections, dSub.injections),
    skills: addPair(bSub.skills, dSub.skills),
    injectionCount: Number(bSub.injectionCount || 0) + Number(dSub.injectionCount || 0),
    skillCount: Number(bSub.skillCount || 0) + Number(dSub.skillCount || 0),
    userCount: Number(bSub.userCount || 0) + Number(dSub.userCount || 0),
    assistantCount: Number(bSub.assistantCount || 0) + Number(dSub.assistantCount || 0),
    thinkingCount: Number(bSub.thinkingCount || 0) + Number(dSub.thinkingCount || 0),
    toolCount: Number(bSub.toolCount || 0) + Number(dSub.toolCount || 0),
    summaryCount: Number(bSub.summaryCount || 0) + Number(dSub.summaryCount || 0)
  };

  const MAX_COMP_ENTRIES = 200;
  const MAX_SLICE_ENTRIES = 400;
  const stepCompositionItems = {};
  for (const cat of ['injections', 'skills', 'summaries', 'user', 'assistant', 'thinking', 'tools']) {
    const baseList = Array.isArray(baseSession.stepCompositionItems?.[cat]) ? baseSession.stepCompositionItems[cat].slice() : [];
    const deltaList = Array.isArray(deltaSession.stepCompositionItems?.[cat]) ? deltaSession.stepCompositionItems[cat] : [];
    for (const item of deltaList) {
      baseList.push({
        ...item,
        stepIndex: Number.isInteger(Number(item?.stepIndex)) ? Number(item.stepIndex) + offset : item?.stepIndex
      });
    }
    stepCompositionItems[cat] = baseList.length > MAX_COMP_ENTRIES ? baseList.slice(-MAX_COMP_ENTRIES) : baseList;
  }

  const baseSlices = Array.isArray(baseSession.sequentialSlices) ? baseSession.sequentialSlices.slice() : [];
  const deltaSlices = Array.isArray(deltaSession.sequentialSlices) ? deltaSession.sequentialSlices : [];
  for (const sl of deltaSlices) {
    baseSlices.push({
      ...sl,
      stepIndex: Number.isInteger(Number(sl?.stepIndex)) ? Number(sl.stepIndex) + offset : sl?.stepIndex
    });
  }
  const sequentialSlices = baseSlices.length > MAX_SLICE_ENTRIES ? baseSlices.slice(-MAX_SLICE_ENTRIES) : baseSlices;

  // 合并媒体引用计数并记录新出现的媒体项
  const mediaMap = new Map();
  for (const m of (Array.isArray(baseSession.media) ? baseSession.media : [])) {
    if (!m?.uri) continue;
    mediaMap.set(m.uri, { ...m });
  }
  const addedMedia = [];
  for (const m of (Array.isArray(deltaSession.media) ? deltaSession.media : [])) {
    if (!m?.uri) continue;
    const prevM = mediaMap.get(m.uri);
    if (prevM) {
      prevM.references = Number(prevM.references || 1) + Number(m.references || 1);
    } else {
      const cloned = { ...m };
      mediaMap.set(m.uri, cloned);
      addedMedia.push(cloned);
    }
  }

  const total = addPair(baseSession.total, deltaSession.total);
  const lastUserAt = (deltaSession.lastUserAt ?? -1) >= 0 ? (offset + deltaSession.lastUserAt) : (baseSession.lastUserAt ?? -1);
  const lastAssistantAt = (deltaSession.lastAssistantAt ?? -1) >= 0 ? (offset + deltaSession.lastAssistantAt) : (baseSession.lastAssistantAt ?? -1);
  const lastModelStepAt = (deltaSession.lastModelStepAt ?? -1) >= 0 ? (offset + deltaSession.lastModelStepAt) : (baseSession.lastModelStepAt ?? -1);

  let postCheckpoint = baseSession.postCheckpoint ? {
    checkpointIndex: baseSession.postCheckpoint.checkpointIndex,
    textTotal: addPair(baseSession.postCheckpoint.textTotal, deltaSession.total),
    mediaRefs: { ...(baseSession.postCheckpoint.mediaRefs || {}) }
  } : null;
  if (postCheckpoint && Array.isArray(deltaSession.media)) {
    for (const m of deltaSession.media) {
      if (!m?.uri) continue;
      postCheckpoint.mediaRefs[m.uri] = (postCheckpoint.mediaRefs[m.uri] || 0) + Number(m.references || 1);
    }
  }

  let currentError = null;
  if (deltaSession.currentError) {
    currentError = { ...deltaSession.currentError, index: Number(deltaSession.currentError.index || 0) + offset };
  } else if ((deltaSession.lastUserAt ?? -1) < 0 && (deltaSession.lastAssistantAt ?? -1) < 0) {
    currentError = baseSession.currentError || null;
  }

  return {
    merged: {
      ...baseSession,
      groups,
      compositionSubgroups,
      stepCompositionItems,
      sequentialSlices,
      total,
      media: [...mediaMap.values()],
      steps: Number(baseSession.steps || 0) + Number(deltaSession.steps || 0),
      userMessages: Number(baseSession.userMessages || 0) + Number(deltaSession.userMessages || 0),
      assistantMessages: Number(baseSession.assistantMessages || 0) + Number(deltaSession.assistantMessages || 0),
      lastUserAt,
      lastAssistantAt,
      lastModelStepAt,
      postCheckpoint,
      currentError
    },
    addedMedia
  };
}

async function collect(origin, id, options = {}) {
  const safeOrigin = normalizeLoopbackOrigin(origin);
  if (!safeOrigin || !/^[a-f\d-]{36}$/i.test(id)) throw new Error('无效本机会话');
  origin = safeOrigin;
  const key = `${origin}/${id}`;
  const supersede = options.supersedePrevious === true;
  const mySeq = supersede ? (++collectSeqCounter) : 0;
  const abortController = supersede ? new AbortController() : null;
  if (supersede) {
    const prevLatest = latestCollectSeqByOrigin.get(origin);
    if (prevLatest && prevLatest.id !== id && prevLatest.abortController) {
      try { prevLatest.abortController.abort(); } catch { }
    }
    setBoundedMap(latestCollectSeqByOrigin, origin, { seq: mySeq, id, abortController }, MAX_QUOTA_ORIGIN_CACHE_ENTRIES);
  }
  const isSuperseded = () => {
    if (!supersede) return false;
    const latest = latestCollectSeqByOrigin.get(origin);
    return Boolean((latest && latest.seq > mySeq && latest.id !== id) || abortController?.signal?.aborted);
  };
  const previous = conversations.get(key);
  if (previous?.pending && !options.force) return previous.pending;
  if (options.clearFilesCache) filesCache.clear();
  if (!options.force && previous?.result) {
    const prevRunning = isCascadeStatusRunning(previous.incMeta?.cascadeStatus ?? previous.result?.cascadeStatus);
    const cacheTtlMs = prevRunning ? COLLECT_RUNNING_TTL_MS : COLLECT_IDLE_TTL_MS;
    if (Date.now() - previous.at < cacheTtlMs) return previous.result;
  }
  const taskSeq = ++collectTaskSeq;
  const task = (async () => {
    const signal = abortController?.signal || null;
    try {
      let token = csrfTokenByOrigin.get(origin) || null;
      if (!token) {
        token = await resolveCollectCsrfToken(origin, signal, options, isSuperseded);
        if (isSuperseded()) return { version: PROJECT_VERSION, conversation: id, abortedStale: true, scannedAt: Date.now(), errors: [] };
        setBoundedMap(csrfTokenByOrigin, origin, token, MAX_QUOTA_ORIGIN_CACHE_ENTRIES);
      }
      const reqOpts = typeof options?.sessionFetch === 'function' ? { sessionFetch: options.sessionFetch } : null;
      const call = async (method, body) => {
        try {
          return await request(origin, method, body, token, signal, reqOpts);
        } catch (err) {
          if (err && /HTTP 40[13]/.test(String(err.message || '')) && !signal?.aborted) {
            csrfTokenByOrigin.delete(origin);
            if (typeof options?.onCapturedCsrfRejected === 'function') {
              try { options.onCapturedCsrfRejected(origin); } catch { }
            }
            token = await resolveCollectCsrfToken(origin, signal, options, isSuperseded);
            if (isSuperseded()) return { version: PROJECT_VERSION, conversation: id, abortedStale: true, scannedAt: Date.now(), errors: [] };
            setBoundedMap(csrfTokenByOrigin, origin, token, MAX_QUOTA_ORIGIN_CACHE_ENTRIES);
            return await request(origin, method, body, token, signal, reqOpts);
          }
          throw err;
        }
      };
      const prevMeta = (!options.clearFilesCache && !options.fullRescan && previous?.result && previous?.incMeta)
        ? previous.incMeta
        : null;

      let full = null;
      let trajectory = null;
      let steps = null;
      let expected = 0;
      let count = 0;
      let session = null;
      let attachments = null;
      let wsPath = null;
      let stepCapabilities = null;
      let lastUserStepIdx = -1;
      let tailStepsForTiming = [];
      let tailStepsOffset = 0;
      let lastStepSig = '';
      let usedIncrementalPath = false;
      let summaryEntryFromAll = null;
      let sessionBeforeLastStepSnapshot = null;

      // 长会话二次及以后轮询优先走轻量的 GetAllCascadeTrajectories 与尾部 GeneratorMetadata，
      // 无变化直接复用缓存，有新增按 stepOffset 增量拉取
      if (prevMeta) {
        try {
          let headExpected = null;
          let headGmCount = null;
          let headStatus = null;
          let headLastModified = null;
          let headObj = null;

          // 1. 优先查 GetAllCascadeTrajectories 摘要（共享短 TTL 缓存）
          let summaryEntry = null;
          try {
            const allSummaries = await fetchAllCascadeTrajectoriesCached(origin, call, { force: options.force === true });
            summaryEntry = allSummaries?.trajectorySummaries?.[id] || allSummaries?.trajectorySummaries?.[id.toLowerCase()] || null;
            if (summaryEntry) summaryEntryFromAll = summaryEntry;
          } catch { }
          if (isSuperseded()) return { version: PROJECT_VERSION, conversation: id, abortedStale: true, scannedAt: Date.now(), errors: [] };

          if (summaryEntry && Number.isFinite(Number(summaryEntry.stepCount))) {
            headExpected = Math.max(0, Number(summaryEntry.stepCount));
            headStatus = summaryEntry.status || null;
            headLastModified = String(summaryEntry.lastModifiedTime || '');
            // 用尾部偏移量探测最新 generatorMetadata 总数（响应仅几 KB）
            const probeGmOff = Math.max(0, Number(prevMeta.generatorCount || 0) - 1);
            let gmTailProbe = null;
            try {
              gmTailProbe = await call('GetCascadeTrajectoryGeneratorMetadata', { cascadeId: id, generatorMetadataOffset: probeGmOff, includeMessages: false });
            } catch { }
            if (isSuperseded()) return { version: PROJECT_VERSION, conversation: id, abortedStale: true, scannedAt: Date.now(), errors: [] };
            const gmTailRows = Array.isArray(gmTailProbe?.generatorMetadata) ? gmTailProbe.generatorMetadata : null;
            if (gmTailRows !== null) {
              headGmCount = gmTailRows.length > 0 ? (probeGmOff + gmTailRows.length) : prevMeta.generatorCount;
            } else {
              headGmCount = prevMeta.generatorCount;
            }
            headObj = { status: headStatus, numTotalSteps: headExpected, numTotalGeneratorMetadata: headGmCount, trajectory: {} };
          } else {
            // 兼容未提供 GetAllCascadeTrajectories 的 mock 环境：回退到 GetCascadeTrajectory(verbosity:0)
            const head = await call('GetCascadeTrajectory', { cascadeId: id, trajectoryVerbosity: 0 });
            if (isSuperseded()) return { version: PROJECT_VERSION, conversation: id, abortedStale: true, scannedAt: Date.now(), errors: [] };
            if (head && (head.numTotalSteps != null || head.trajectory)) {
              headExpected = Number(head.numTotalSteps ?? head.trajectory?.steps?.length ?? 0);
              headGmCount = Number(head.numTotalGeneratorMetadata ?? head.trajectory?.generatorMetadata?.length ?? 0);
              headStatus = head.status || null;
              headObj = head;
            }
          }

          if (headExpected !== null && headObj) {
            const isHeadRunning = String(headStatus || '').toUpperCase().includes('RUNNING');
            const sameCountsAndStatus = headExpected === prevMeta.numTotalSteps
              && headGmCount === prevMeta.generatorCount
              && headStatus === prevMeta.cascadeStatus
              && (!headLastModified || !prevMeta.lastModifiedTime || headLastModified === prevMeta.lastModifiedTime);

            // 分支 1：步数、生成数与状态完全一致（静止/已完成会话），零 90MB 全量拉取直接复用缓存
            let prefetchedRunningLastStep = null;
            if (sameCountsAndStatus && !options.force) {
              let tailUnchanged = true;
              if (isHeadRunning && headExpected > 0) {
                try {
                  const lastPage = await call('GetCascadeTrajectorySteps', { cascadeId: id, stepOffset: headExpected - 1, trajectoryVerbosity: 3 });
                  const lastStep = Array.isArray(lastPage?.steps) ? lastPage.steps[lastPage.steps.length - 1] : null;
                  if (lastStep) prefetchedRunningLastStep = lastStep;
                  if (lastStep && buildLastStepSignature(lastStep) !== prevMeta.lastStepSig) {
                    tailUnchanged = false;
                  }
                } catch {
                  tailUnchanged = false;
                }
              }
              if (tailUnchanged) {
                incrementalReadStats.collectProbeHits += 1;
                const refreshed = { ...previous.result, scannedAt: Date.now() };
                const nextMeta = headLastModified && !prevMeta.lastModifiedTime
                  ? { ...prevMeta, lastModifiedTime: headLastModified }
                  : prevMeta;
                const curDone = conversations.get(key);
                if (!curDone || !curDone.taskSeq || curDone.taskSeq <= taskSeq) {
                  setBoundedMap(conversations, key, { result: refreshed, incMeta: nextMeta, at: Date.now(), taskSeq }, CONVERSATIONS_CACHE_MAX_ENTRIES);
                }
                return refreshed;
              }
            }

            // 分支 2：仅尾部追加了新步骤，按 stepOffset 增量拉取新增部分并合并统计
            if (headExpected > prevMeta.numTotalSteps && prevMeta.numTotalSteps > 0 && !prevMeta.sessionBase?.currentError) {
              const deltaSteps = [];
              let offsetCursor = prevMeta.numTotalSteps;
              let deltaFetchOk = true;
              while (offsetCursor < headExpected) {
                if (isSuperseded()) return { version: PROJECT_VERSION, conversation: id, abortedStale: true, scannedAt: Date.now(), errors: [] };
                const page = await call('GetCascadeTrajectorySteps', { cascadeId: id, stepOffset: offsetCursor, trajectoryVerbosity: 3 });
                if (!Array.isArray(page?.steps) || !page.steps.length) {
                  deltaFetchOk = false;
                  break;
                }
                appendArrayItems(deltaSteps, page.steps);
                offsetCursor += page.steps.length;
              }
              if (deltaFetchOk && deltaSteps.length > 0) {
                const deltaAnalyzed = analyzeSteps(deltaSteps);
                const hasCheckpointDelta = Number(deltaAnalyzed.checkpointCount || 0) > 0 || Number(deltaAnalyzed.inProgressCheckpointIndex ?? -1) >= 0;
                if (!hasCheckpointDelta) {
                  // 顺手维护前 N-1 步冻结基线，供后续流式末步吐字期 O(1) 增量合并（避免回退全量）
                  if (deltaSteps.length === 1) {
                    sessionBeforeLastStepSnapshot = prevMeta.sessionBase;
                  } else {
                    const prefixDelta = analyzeSteps(deltaSteps.slice(0, -1));
                    sessionBeforeLastStepSnapshot = mergeAnalyzedStepDelta(prevMeta.sessionBase, prefixDelta, prevMeta.numTotalSteps).merged;
                  }
                  const { merged, addedMedia } = mergeAnalyzedStepDelta(prevMeta.sessionBase, deltaAnalyzed, prevMeta.numTotalSteps);
                  session = merged;
                  session.isRemote = prevMeta.isRemote;
                  session.locationKind = prevMeta.locationKind;
                  session.title = prevMeta.title;
                  session.firstUserMessage = prevMeta.firstUserMessage;
                  wsPath = prevMeta.wsPath;
                  if (!options.sessionFetch || options.projectMemoryLocal === true) captureProjectPreferences(session.memoryScope, session.isRemote, deltaSteps);
                  const deltaCaps = extractObservedModelInfoFromSteps(deltaSteps);
                  stepCapabilities = { ...(prevMeta.stepCapabilities || {}), ...(deltaCaps || {}) };
                  const newAttachments = addedMedia.length
                    ? await scanFiles(addedMedia, { signal, isRemote: session.isRemote === true })
                    : [];
                  if (isSuperseded()) return { version: PROJECT_VERSION, conversation: id, abortedStale: true, scannedAt: Date.now(), errors: [] };
                  // 按合并后 session.media 顺序重建 attachments 列表（复用已扫描结果）
                  const attByUri = new Map();
                  for (let ai = 0; ai < (prevMeta.attachments || []).length; ai++) {
                    const prevOrig = prevMeta.sessionBase?.media?.[ai];
                    if (prevOrig?.uri) attByUri.set(prevOrig.uri, prevMeta.attachments[ai]);
                  }
                  for (let ni = 0; ni < addedMedia.length; ni++) {
                    if (addedMedia[ni]?.uri && newAttachments[ni]) attByUri.set(addedMedia[ni].uri, newAttachments[ni]);
                  }
                  attachments = session.media.map(m => {
                    const baseAtt = attByUri.get(m.uri);
                    return baseAtt ? { ...baseAtt, references: m.references || baseAtt.references || 1 } : null;
                  }).filter(Boolean);
                  expected = headExpected;
                  count = headGmCount;
                  full = headObj;
                  trajectory = headObj.trajectory || {};
                  const combinedTail = (prevMeta.tailSteps || []).concat(deltaSteps);
                  const keepCount = Math.min(80, combinedTail.length);
                  tailStepsForTiming = combinedTail.slice(-keepCount);
                  tailStepsOffset = Math.max(0, expected - tailStepsForTiming.length);
                  lastStepSig = buildLastStepSignature(deltaSteps[deltaSteps.length - 1]);
                  lastUserStepIdx = prevMeta.lastUserStepIdx;
                  for (let di = deltaSteps.length - 1; di >= 0; di--) {
                    if (deltaSteps[di]?.userInput) {
                      lastUserStepIdx = prevMeta.numTotalSteps + di;
                      break;
                    }
                  }
                  usedIncrementalPath = true;
                  incrementalReadStats.collectIncrementalRuns += 1;
                }
              }
            } else if (
              headExpected === prevMeta.numTotalSteps
              && headExpected >= 2
              && isHeadRunning
              && prevMeta.sessionBeforeLastStep
              && !prevMeta.sessionBeforeLastStep.currentError
            ) {
              // 分支 2B：超大会话流式吐字期，步数未增但末步内容在增长 -> 仅用末步 O(1) 合并前 N-1 步冻结基线，避免全量重拉 500+ 步
              let freshLastStep = prefetchedRunningLastStep;
              if (!freshLastStep) {
                try {
                  const lastPage = await call('GetCascadeTrajectorySteps', { cascadeId: id, stepOffset: headExpected - 1, trajectoryVerbosity: 3 });
                  freshLastStep = Array.isArray(lastPage?.steps) ? lastPage.steps[lastPage.steps.length - 1] : null;
                } catch {
                  freshLastStep = null;
                }
              }
              if (freshLastStep) {
                const lastAnalyzed = analyzeSteps([freshLastStep]);
                const hasCheckpointLast = Number(lastAnalyzed.checkpointCount || 0) > 0 || Number(lastAnalyzed.inProgressCheckpointIndex ?? -1) >= 0;
                if (!hasCheckpointLast) {
                  const { merged, addedMedia } = mergeAnalyzedStepDelta(prevMeta.sessionBeforeLastStep, lastAnalyzed, headExpected - 1);
                  session = merged;
                  session.isRemote = prevMeta.isRemote;
                  session.locationKind = prevMeta.locationKind;
                  session.title = prevMeta.title;
                  session.firstUserMessage = prevMeta.firstUserMessage;
                  wsPath = prevMeta.wsPath;
                  sessionBeforeLastStepSnapshot = prevMeta.sessionBeforeLastStep;
                  const deltaCaps = extractObservedModelInfoFromSteps([freshLastStep]);
                  stepCapabilities = { ...(prevMeta.stepCapabilities || {}), ...(deltaCaps || {}) };
                  const newAttachments = addedMedia.length
                    ? await scanFiles(addedMedia, { signal, isRemote: session.isRemote === true })
                    : [];
                  if (isSuperseded()) return { version: PROJECT_VERSION, conversation: id, abortedStale: true, scannedAt: Date.now(), errors: [] };
                  const attByUri = new Map();
                  for (let ai = 0; ai < (prevMeta.attachments || []).length; ai++) {
                    const prevOrig = prevMeta.sessionBase?.media?.[ai];
                    if (prevOrig?.uri) attByUri.set(prevOrig.uri, prevMeta.attachments[ai]);
                  }
                  for (let ni = 0; ni < addedMedia.length; ni++) {
                    if (addedMedia[ni]?.uri && newAttachments[ni]) attByUri.set(addedMedia[ni].uri, newAttachments[ni]);
                  }
                  attachments = session.media.map(m => {
                    const baseAtt = attByUri.get(m.uri);
                    return baseAtt ? { ...baseAtt, references: m.references || baseAtt.references || 1 } : null;
                  }).filter(Boolean);
                  expected = headExpected;
                  count = headGmCount;
                  full = headObj;
                  trajectory = headObj.trajectory || {};
                  const prevTail = Array.isArray(prevMeta.tailSteps) ? prevMeta.tailSteps.slice() : [];
                  if (prevTail.length > 0) prevTail[prevTail.length - 1] = freshLastStep;
                  else prevTail.push(freshLastStep);
                  tailStepsForTiming = prevTail;
                  tailStepsOffset = Math.max(0, expected - tailStepsForTiming.length);
                  lastStepSig = buildLastStepSignature(freshLastStep);
                  lastUserStepIdx = freshLastStep?.userInput ? (headExpected - 1) : prevMeta.lastUserStepIdx;
                  usedIncrementalPath = true;
                  incrementalReadStats.collectIncrementalRuns += 1;
                  incrementalReadStats.collectStreamingTailRuns += 1;
                }
              }
            } else if (headExpected === prevMeta.numTotalSteps && headExpected > 0 && !isHeadRunning) {
              // 分支 3：步数未变且非运行态，但 generatorCount / status 变化或手动 force（非 clearFilesCache）：复用 sessionBase，仅刷新尾部元数据
              session = {
                ...prevMeta.sessionBase,
                groups: { ...prevMeta.sessionBase.groups }
              };
              sessionBeforeLastStepSnapshot = prevMeta.sessionBeforeLastStep || null;
              attachments = Array.isArray(prevMeta.attachments) ? prevMeta.attachments.slice() : [];
              wsPath = prevMeta.wsPath;
              stepCapabilities = { ...(prevMeta.stepCapabilities || {}) };
              expected = headExpected;
              count = headGmCount;
              full = headObj;
              trajectory = headObj.trajectory || {};
              tailStepsForTiming = Array.isArray(prevMeta.tailSteps) ? prevMeta.tailSteps : [];
              tailStepsOffset = Math.max(0, expected - tailStepsForTiming.length);
              lastStepSig = prevMeta.lastStepSig;
              lastUserStepIdx = prevMeta.lastUserStepIdx;
              usedIncrementalPath = true;
              incrementalReadStats.collectIncrementalRuns += 1;
            }
          }
        } catch {
          // 轻量探针失败时安全回退全量路径
        }
      }

      if (!usedIncrementalPath) {
        incrementalReadStats.collectFullRuns += 1;
        // 首次扫描优先通过摘要 + GetCascadeTrajectorySteps 分页拉取，避开单次超大型 GetCascadeTrajectory 响应
        let summaryEntry = summaryEntryFromAll;
        if (!summaryEntry) {
          try {
            const allSummaries = await fetchAllCascadeTrajectoriesCached(origin, call, { force: options.force === true });
            summaryEntry = allSummaries?.trajectorySummaries?.[id] || allSummaries?.trajectorySummaries?.[id.toLowerCase()] || null;
            if (summaryEntry) summaryEntryFromAll = summaryEntry;
          } catch { }
        }
        if (isSuperseded()) return { version: PROJECT_VERSION, conversation: id, abortedStale: true, scannedAt: Date.now(), errors: [] };

        const summaryStepCount = Number(summaryEntry?.stepCount);
        if (summaryEntry && Number.isFinite(summaryStepCount) && summaryStepCount > 0) {
          try {
            const pagedSteps = [];
            let pagedOk = true;
            for (let pageNo = 0; pageNo < 400 && pagedSteps.length < summaryStepCount; pageNo++) {
              if (isSuperseded()) return { version: PROJECT_VERSION, conversation: id, abortedStale: true, scannedAt: Date.now(), errors: [] };
              const page = await call('GetCascadeTrajectorySteps', { cascadeId: id, stepOffset: pagedSteps.length, trajectoryVerbosity: 3 });
              const chunk = Array.isArray(page?.steps) ? page.steps : [];
              if (!chunk.length) {
                pagedOk = false;
                break;
              }
              appendArrayItems(pagedSteps, chunk);
            }
            if (pagedOk && pagedSteps.length >= summaryStepCount) {
              let gmRows = [];
              try {
                const gmPage = await call('GetCascadeTrajectoryGeneratorMetadata', { cascadeId: id, generatorMetadataOffset: 0, includeMessages: false });
                if (Array.isArray(gmPage?.generatorMetadata)) gmRows = gmPage.generatorMetadata;
              } catch { }
              const sumTitle = String(summaryEntry.title || summaryEntry.summary || '').trim();
              full = {
                status: summaryEntry.status || null,
                numTotalSteps: pagedSteps.length,
                numTotalGeneratorMetadata: gmRows.length,
                title: sumTitle,
                cloud: summaryEntry.cloud === true,
                isRemote: summaryEntry.isRemote === true,
                trajectory: {
                  cascadeId: id,
                  steps: pagedSteps,
                  generatorMetadata: gmRows,
                  summary: String(summaryEntry.summary || '').trim(),
                  title: sumTitle,
                  metadata: {
                    summary: String(summaryEntry.summary || '').trim(),
                    ...(Array.isArray(summaryEntry.workspaces) ? { workspaces: summaryEntry.workspaces } : {}),
                    ...(Array.isArray(summaryEntry.workspaceUris) ? { workspaceUris: summaryEntry.workspaceUris } : {})
                  }
                }
              };
            }
          } catch {
            full = null;
          }
        }

        if (!full) {
          full = await call('GetCascadeTrajectory', { cascadeId: id, trajectoryVerbosity: 3 });
        }
        if (isSuperseded()) return { version: PROJECT_VERSION, conversation: id, abortedStale: true, scannedAt: Date.now(), errors: [] };
        trajectory = full.trajectory;
        if (!trajectory) throw new Error('未取得会话历史，无法完整统计');
        wsPath = extractWorkspaceFromTrajectory(trajectory);
        if (wsPath) conversationWorkspaces.set(id.toLowerCase(), wsPath);
        steps = trajectory.steps || [];
        expected = Number(full.numTotalSteps ?? steps.length);
        while (steps.length < expected) {
          if (isSuperseded()) return { version: PROJECT_VERSION, conversation: id, abortedStale: true, scannedAt: Date.now(), errors: [] };
          const page = await call('GetCascadeTrajectorySteps', { cascadeId: id, stepOffset: steps.length, trajectoryVerbosity: 3 });
          if (!page.steps?.length) throw new Error(`历史仅取得 ${steps.length}/${expected} 步，扫描未完成`);
          appendArrayItems(steps, page.steps);
        }
        if (isSuperseded()) return { version: PROJECT_VERSION, conversation: id, abortedStale: true, scannedAt: Date.now(), errors: [] };
        session = analyzeSteps(steps);
        const trajectoryMeta = trajectory.metadata || trajectory.trajectoryMetadata;
        const workspaceUris = Array.isArray(trajectoryMeta?.workspaceUris) ? trajectoryMeta.workspaceUris : [];
        const workspaceEntries = Array.isArray(trajectoryMeta?.workspaces) ? trajectoryMeta.workspaces : [];
        session.isRemote = full.cloud === true || trajectory.cloud === true || full.isRemote === true || trajectory.isRemote === true || trajectoryMeta?.isRemote === true
          || [...workspaceUris, ...workspaceEntries.flatMap(ws => [ws?.workspaceFolderAbsoluteUri, ws?.gitRootAbsoluteUri])]
            .some(uri => typeof uri === 'string' && /^(?:ssh:\/\/|vscode-remote:\/\/ssh-remote\+)/i.test(uri));
        session.locationKind = session.isRemote ? 'remote' : 'local';
        session.trajectoryCascadeId = typeof trajectory?.cascadeId === 'string' && trajectory.cascadeId.trim()
          ? trajectory.cascadeId.trim()
          : null;
        const firstUserStep = steps.find(s => s?.userInput);
        const firstUserTitleRaw = firstUserStep?.userInput
          ? (firstUserStep.userInput.userResponse || (firstUserStep.userInput.items || []).map(it => it?.text || '').join(' '))
          : '';
        const firstUserClean = sanitizeTurnPreviewText(firstUserTitleRaw, 120);
        let summaryDbTitle = '';
        try {
          const idxMap = loadConversationSummariesIndex([path.join(os.homedir(), '.gemini', 'antigravity')]);
          const sumRow = idxMap.get(String(id || '').toLowerCase());
          if (sumRow?.title) summaryDbTitle = sumRow.title;
          // SQLite carries the host project identity even for a folderless trajectory.
          const uriText = sumRow?.workspaceUris?.trim();
          let uris = [];
          if (uriText) {
            try { uris = JSON.parse(uriText); } catch { uris = [uriText]; }
            if (!Array.isArray(uris)) uris = [uriText];
          }
          session.memoryScope = projectMemoryScope(trajectory,{projectId:sumRow?.projectId,workspaceUris:uris,cloud:full.cloud});
        } catch { }
        if (session.memoryScope === undefined) session.memoryScope = projectMemoryScope(trajectory,{cloud:full.cloud});
        const trajectoryMatchesRequestedId = !session.trajectoryCascadeId
          || session.trajectoryCascadeId.toLowerCase() === String(id || '').toLowerCase();
        if (trajectoryMatchesRequestedId && (!options.sessionFetch || options.projectMemoryLocal === true)) {
          captureProjectPreferences(session.memoryScope, session.isRemote, steps);
        }
        const explicitHostTitle = String(
          full.title
          || trajectory.title
          || full.sidebarTitle
          || trajectory.sidebarTitle
          || full.displayTitle
          || trajectory.displayTitle
          || full.metadata?.title
          || trajectory.metadata?.title
          || full.metadata?.summary
          || trajectory.metadata?.summary
          || trajectory.summary
          || summaryDbTitle
          || ''
        ).trim();
        const rawSessionTitle = explicitHostTitle || sanitizeTurnPreviewText(firstUserTitleRaw, 56) || '';
        session.title = rawSessionTitle ? sanitizeTurnPreviewText(rawSessionTitle, 80) : '';
        session.firstUserMessage = firstUserClean || '';
        stepCapabilities = extractObservedModelInfoFromSteps(steps);
        attachments = await scanFiles(session.media, { signal, isRemote: session.isRemote === true });
        if (isSuperseded()) return { version: PROJECT_VERSION, conversation: id, abortedStale: true, scannedAt: Date.now(), errors: [] };
        count = Number(full.numTotalGeneratorMetadata ?? trajectory.generatorMetadata?.length ?? 0);
        lastUserStepIdx = -1;
        for (let i = steps.length - 1; i >= 0; i--) {
          if (steps[i]?.userInput) { lastUserStepIdx = i; break; }
        }
        const keepTailCount = Math.min(80, steps.length);
        tailStepsForTiming = steps.slice(-keepTailCount);
        tailStepsOffset = Math.max(0, steps.length - tailStepsForTiming.length);
        lastStepSig = steps.length ? buildLastStepSignature(steps[steps.length - 1]) : '';
        if (steps.length >= 2 && isCascadeStatusRunning(full.status) && !session.currentError) {
          const prevPrefixAnalyzed = analyzeSteps(steps.slice(0, -1));
          sessionBeforeLastStepSnapshot = {
            ...prevPrefixAnalyzed,
            isRemote: session.isRemote,
            locationKind: session.locationKind,
            title: session.title,
            firstUserMessage: session.firstUserMessage,
            memoryScope: session.memoryScope
          };
        }
      }

      // 保留合并后的纯净 sessionBase（不含 system/definitions，供下次增量合并使用）
      const sessionBaseSnapshot = {
        ...session,
        groups: {
          user: { ...(session.groups?.user || empty()) },
          assistant: { ...(session.groups?.assistant || empty()) },
          thinking: { ...(session.groups?.thinking || empty()) },
          tools: { ...(session.groups?.tools || empty()) },
          summaries: { ...(session.groups?.summaries || empty()) }
        }
      };

      const attachmentTotal = empty();
      for (const a of attachments) { const n = a.references || 1; add(attachmentTotal, Object.fromEntries(['chars', 'bytes', 'low', 'high'].map(k => [k, (a[k] || 0) * n]))); }
      const postCheckpointAttachmentTotal = empty();
      if (session.postCheckpoint?.mediaRefs) {
        for (let idx = 0; idx < attachments.length; idx++) {
          const origMedia = session.media[idx];
          const a = attachments[idx];
          const postRefs = origMedia?.uri ? (session.postCheckpoint.mediaRefs[origMedia.uri] || 0) : 0;
          if (postRefs > 0 && a) {
            add(postCheckpointAttachmentTotal, Object.fromEntries(['chars', 'bytes', 'low', 'high'].map(k => [k, (a[k] || 0) * postRefs])));
          }
        }
      }
      const total = add({ ...session.total }, attachmentTotal);
      let latest = null;
      const tail = await call('GetCascadeTrajectoryGeneratorMetadata', { cascadeId: id, generatorMetadataOffset: Math.max(0, count - 3), includeMessages: false });
      let cachedHostUserStatus = cachedUserStatusByOrigin.get(normalizeQuotaOriginScope({ origin }))?.status || null;
      let knownCascadeConfigs = Array.isArray(cachedHostUserStatus?.cascadeModelConfigs) ? cachedHostUserStatus.cascadeModelConfigs : [];
      const hasAnyCap = knownCascadeConfigs.some(c => Number.isFinite(c?.maxTokens) && c.maxTokens > 0);
      if (!knownCascadeConfigs.length || !hasAnyCap) {
        try {
          const freshStatus = await fetchUserStatusFromHost({
            origin,
            ...(options.csrfToken ? { csrfToken: options.csrfToken } : {}),
            ...(typeof options.resolveCsrfToken === 'function' ? { resolveCsrfToken: options.resolveCsrfToken } : {}),
            ...(options.authBootstrap !== undefined ? { authBootstrap: options.authBootstrap } : {}),
            ...(options.daemonDir ? { daemonDir: options.daemonDir } : {}),
            ...(options.homeDir ? { homeDir: options.homeDir } : {}),
            ...(typeof options.isPidAlive === 'function' ? { isPidAlive: options.isPidAlive } : {}),
            ...(options.allowDaemonFallback !== undefined ? { allowDaemonFallback: options.allowDaemonFallback } : {}),
            ...(options.allowHostOriginFallback !== undefined ? { allowHostOriginFallback: options.allowHostOriginFallback } : {}),
            ...(Array.isArray(options.fallbackOrigins) ? { fallbackOrigins: options.fallbackOrigins } : {})
          });
          if (freshStatus) cachedHostUserStatus = freshStatus;
          if (Array.isArray(freshStatus?.cascadeModelConfigs) && freshStatus.cascadeModelConfigs.length) {
            knownCascadeConfigs = freshStatus.cascadeModelConfigs;
          }
        } catch { }
      }
      const mergedCascadeConfigs = mergeModelCapabilitiesIntoConfigs(
        knownCascadeConfigs,
        cachedHostUserStatus?.availableModelDetails || null,
        stepCapabilities
      );
      let latestModel = null;
      let latestGeneratorMeta = null;
      let latestCallId = null;
      let latestCallRecord = null;
      const recentGeneratorCalls = [];
      for (const m of (tail.generatorMetadata || [])) {
        const callMeta = parseGeneratorCall(m, id, 'desktop', { cascadeModelConfigs: mergedCascadeConfigs });
        if (callMeta) {
          const normCall = normalizeSessionCallRecord(callMeta, { cascadeId: id, cascadeModelConfigs: mergedCascadeConfigs });
          if (normCall) recentGeneratorCalls.push(normCall);
        }
      }
      const reversedTail = (tail.generatorMetadata || []).slice().reverse();
      for (const m of reversedTail) {
        latest = summarize(m, { cascadeModelConfigs: mergedCascadeConfigs });
        if (latest) {
          latestGeneratorMeta = m;
          latestModel = m.chatModel;
          const callMeta = parseGeneratorCall(m, id, 'desktop', { cascadeModelConfigs: mergedCascadeConfigs });
          latestCallId = callMeta?.callId || null;
          if (callMeta) {
            latestCallRecord = normalizeSessionCallRecord(callMeta, { cascadeId: id, cascadeModelConfigs: mergedCascadeConfigs });
          }
          break;
        }
      }
      let referenceLatest = latest ? { ...latest } : null;
      let referenceChatModel = latestModel;
      if (session.lastCheckpointIndex >= 0 && reversedTail.length > 1) {
        const isSummarizerMeta = latestGeneratorMeta && extractGeneratorMaxStep(latestGeneratorMeta) === session.lastCheckpointIndex;
        for (const m of reversedTail) {
          if (m === latestGeneratorMeta) continue;
          const candSum = summarize(m, { cascadeModelConfigs: mergedCascadeConfigs });
          if (!candSum) continue;
          if (referenceLatest && !referenceLatest.budget && candSum.budget) {
            referenceLatest.budget = candSum.budget;
          }
          if (isSummarizerMeta) {
            if (candSum.model) {
              referenceLatest.model = candSum.model;
              referenceLatest.modelId = candSum.modelId || referenceLatest.modelId;
              referenceLatest.modelRaw = candSum.modelRaw || referenceLatest.modelRaw;
            }
            if (m.chatModel && (!referenceChatModel?.tools?.length && m.chatModel.tools?.length)) {
              referenceChatModel = m.chatModel;
            }
          }
          if (referenceLatest?.budget && (!isSummarizerMeta || referenceChatModel?.tools?.length)) break;
        }
      }
      const systemSourceModel = referenceChatModel || latestModel;
      const system = systemSourceModel ? measure((systemSourceModel.promptSections || []).map(p => p.content || '').join('\n') || systemSourceModel.systemPrompt || '') : empty();
      const definitions = systemSourceModel ? measure(JSON.stringify(systemSourceModel.tools || [])) : empty();
      session.definitionsCount = Array.isArray(systemSourceModel?.tools) ? systemSourceModel.tools.length : (definitions.chars > 0 ? 1 : 0);
      session.systemCount = Array.isArray(systemSourceModel?.promptSections) && systemSourceModel.promptSections.length > 0
        ? systemSourceModel.promptSections.length
        : (system.chars > 0 ? 1 : 0);
      session.groups.system = system; session.groups.definitions = definitions;
      add(total, system); add(total, definitions);
      const postCompactActiveTotal = session.postCheckpoint
        ? add(add(add({ ...session.postCheckpoint.textTotal }, postCheckpointAttachmentTotal), system), definitions)
        : null;
      if (!session.currentError && isCheckpointNewerThanGenerator(session, latestGeneratorMeta, latest)) {
        latest = buildPostCompactSummary({
          session: { ...session, postCompactActiveTotal },
          postCheckpointAttachmentTotal,
          system,
          definitions,
          previousLatest: referenceLatest || latest
        });
      }
      if (session.currentError) {
        const fromStep = summarize({ chatModel: { retryInfos: [{ error: session.currentError.text }] } }, {
          currentModel: latest?.model || latestModel?.modelDisplayName || latestModel?.model || '',
          cascadeModelConfigs: mergedCascadeConfigs,
          previousValidContext: latest
        });
        if (fromStep?.error) {
          latest = {
            ...(latest || {}),
            error: fromStep.error,
            errorClassification: fromStep.errorClassification,
            exceeded: fromStep.exceeded,
            network: fromStep.network,
            serviceLimit: fromStep.serviceLimit || latest?.serviceLimit || null,
            status: fromStep.status,
            actual: fromStep.exceeded ? null : (latest?.actual ?? null),
            percent: fromStep.exceeded ? null : (latest?.percent ?? null),
            estimated: latest?.actual == null
          };
        }
      }
      const unknownFiles = attachments.filter(a => a.status !== 'parsed').length;
      const compactCascadeConfigs = mergedCascadeConfigs.map(sanitizeCascadeModelConfig).filter(Boolean);
      const modelCapabilitiesById = {
        ...(cachedHostUserStatus?.availableModelDetails || {}),
        ...stepCapabilities
      };
      const scannedAt = Date.now();
      let turnGmRows = tail.generatorMetadata || [];
      if (lastUserStepIdx >= 0 && count > 40 && turnGmRows.length > 0) {
        const firstGmStep = turnGmRows[0]?.stepIndices?.[0] ?? turnGmRows[0]?.stepIndex ?? null;
        if (firstGmStep !== null && Number(firstGmStep) > lastUserStepIdx) {
          try {
            const wider = await call('GetCascadeTrajectoryGeneratorMetadata', { cascadeId: id, generatorMetadataOffset: Math.max(0, count - 160), includeMessages: false });
            if (Array.isArray(wider?.generatorMetadata) && wider.generatorMetadata.length > turnGmRows.length) {
              turnGmRows = wider.generatorMetadata;
            }
          } catch { }
        }
      }
      const turnTiming = summarizeTurnTiming({
        steps: Array.isArray(steps) ? steps : tailStepsForTiming,
        stepOffset: Array.isArray(steps) ? 0 : tailStepsOffset,
        generatorMetadata: turnGmRows,
        cascadeStatus: full.status || null,
        nowMs: scannedAt
      });
      const compactionSummary = typeof summarizeSessionCompactions === 'function'
        ? summarizeSessionCompactions({
          checkpoints: Array.isArray(session?.checkpoints) ? session.checkpoints : [],
          hasFullHistory: true
        })
        : null;
      const latestTurnModelAttribution = typeof resolveTurnFooterModelAttribution === 'function'
        ? resolveTurnFooterModelAttribution(
          Array.isArray(recentGeneratorCalls) && recentGeneratorCalls.length ? recentGeneratorCalls : (latestCallRecord ? [latestCallRecord] : []),
          { cascadeModelConfigs: mergedCascadeConfigs, availableModels: modelCapabilitiesById, isTurnAggregate: true }
        )
        : null;
      const orchestratorTelemetry = typeof extractOrchestratorTelemetry === 'function'
        ? extractOrchestratorTelemetry({
          cascadeModelConfigs: mergedCascadeConfigs,
          sessionCalls: Array.isArray(recentGeneratorCalls) ? recentGeneratorCalls : [],
          trajectoryEvents: Array.isArray(steps) ? steps.slice(-40) : tailStepsForTiming.slice(-40)
        })
        : null;
      const activeQuotaScopeKey = cachedHostUserStatus?.email ? buildAccountScopeKey(cachedHostUserStatus.email) : null;
      const turnAnchor = lastUserStepIdx >= 0 ? `user_${lastUserStepIdx}` : (latestCallId ? `call_${latestCallId}` : 'session');
      const activeTaskQuotaId = `${id}::${turnAnchor}`;
      const prevTurnCallIdsForModel = previousTurnCallIdsBySession.get(id) || null;
      const currentTurnCallsForQuota = lastUserStepIdx >= 0
        ? (recentGeneratorCalls || []).filter(rc => rc && rc.stepIndex != null && Number(rc.stepIndex) >= lastUserStepIdx)
        : (recentGeneratorCalls || []);
      const lastCurrentTurnCall = currentTurnCallsForQuota.length
        ? currentTurnCallsForQuota[currentTurnCallsForQuota.length - 1]
        : null;
      const latestGenStep = latestCallRecord?.stepIndex ?? (latestGeneratorMeta && typeof extractGeneratorMaxStep === 'function' ? extractGeneratorMaxStep(latestGeneratorMeta) : null);
      const latestBelongsToCurrentTurn = lastUserStepIdx < 0
        || (latestGenStep != null
          ? Number(latestGenStep) >= lastUserStepIdx
          : (latestCallId && (!prevTurnCallIdsForModel || !prevTurnCallIdsForModel.has(String(latestCallId)))));
      const rawTaskQuotaModelId = lastCurrentTurnCall
        ? (lastCurrentTurnCall.modelExactId || lastCurrentTurnCall.modelRaw || lastCurrentTurnCall.model || null)
        : (latestBelongsToCurrentTurn ? (latest?.model || latestCallRecord?.modelExactId || latestCallRecord?.modelRaw || latestCallRecord?.model || null) : null);
      const resolvedTaskQuotaPoolKey = rawTaskQuotaModelId && typeof getSharedQuotaGroupKey === 'function'
        ? getSharedQuotaGroupKey(rawTaskQuotaModelId)
        : null;
      let taskQuotaObservation = null;
      // 首次扫描会话前先把磁盘上的历史轮次快照载入内存（文件缺失或损坏按非致命降级）
      try { ensureTaskQuotaHistoryLoaded({ stateDir: options && options.stateDir }); } catch { }
      if (sharedTaskQuotaTracker && typeof sharedTaskQuotaTracker.getTaskObservation === 'function') {
        try {
          const isRunningNow = String(full.status || '').toUpperCase().includes('RUNNING');
          const prevActive = activeTaskQuotaBySession.get(id) || null;
          let sessHist = sessionTaskQuotaHistory.get(id);
          if (!sessHist) {
            sessHist = new Map();
          }
          setBoundedMap(sessionTaskQuotaHistory, id, sessHist, MAX_SESSION_TASK_QUOTA_SESSIONS);
          let prevTurnCallIds = previousTurnCallIdsBySession.get(id);
          if (!prevTurnCallIds) {
            prevTurnCallIds = new Set();
          }
          setBoundedMap(previousTurnCallIdsBySession, id, prevTurnCallIds, MAX_SESSION_TASK_QUOTA_SESSIONS);
          const archivePrevCallIds = (entry) => {
            if (!entry) return;
            if (entry.lastCallId) prevTurnCallIds.add(String(entry.lastCallId));
            for (const cid of (entry.callIds || [])) {
              if (cid) prevTurnCallIds.add(String(cid));
            }
            while (prevTurnCallIds.size > MAX_PREV_TURN_CALL_IDS_PER_SESSION) {
              const oldestCid = prevTurnCallIds.values().next().value;
              prevTurnCallIds.delete(oldestCid);
            }
          };
          const collectTurnCallIds = (seedSet) => {
            const set = seedSet instanceof Set ? new Set(seedSet) : new Set();
            if (latestCallId && (lastUserStepIdx < 0 || !prevTurnCallIds.has(String(latestCallId)))) {
              set.add(String(latestCallId));
            }
            for (const rc of (recentGeneratorCalls || [])) {
              if (!rc?.callId) continue;
              if (lastUserStepIdx >= 0) {
                if (rc.stepIndex == null || Number(rc.stepIndex) < lastUserStepIdx) continue;
              }
              set.add(String(rc.callId));
            }
            return set;
          };
          const recordHistoryObs = (obs, meta = {}) => {
            if (!obs || !obs.taskId) return null;
            const enriched = {
              ...obs,
              turnStepIndex: meta.turnStepIndex ?? null,
              lastCallId: meta.lastCallId || null,
              callIds: Array.isArray(meta.callIds) ? meta.callIds : []
            };
            sessHist.delete(obs.taskId);
            sessHist.set(obs.taskId, enriched);
            while (sessHist.size > 20) {
              const oldestKey = sessHist.keys().next().value;
              sessHist.delete(oldestKey);
            }
            try { scheduleTaskQuotaHistorySave({ stateDir: options && options.stateDir }); } catch { }
            return enriched;
          };
          const schedulePostTurnLocalSync = (_closedObs) => {
            // 对话结束后只读缓存，不单独触发额度查询，避免频繁请求触发风控
            return;
          };
          if (isRunningNow && typeof sharedTaskQuotaTracker.beginTask === 'function') {
            if (prevActive && prevActive.taskId !== activeTaskQuotaId && typeof sharedTaskQuotaTracker.finishTask === 'function') {
              archivePrevCallIds(prevActive);
              const closedPrev = sharedTaskQuotaTracker.finishTask(prevActive.taskId, {
                taskStatus: 'completed',
                nowMs: scannedAt
              });
              recordHistoryObs(closedPrev, { ...prevActive, callIds: Array.from(prevActive.callIds || []) });
              schedulePostTurnLocalSync(closedPrev);
            }
            const callIdsSet = collectTurnCallIds(prevActive && prevActive.taskId === activeTaskQuotaId ? prevActive.callIds : null);
            seedTaskQuotaBaselineFromCache(activeQuotaScopeKey, scannedAt);
            taskQuotaObservation = sharedTaskQuotaTracker.beginTask({
              taskId: activeTaskQuotaId,
              sessionId: id,
              accountScopeKey: activeQuotaScopeKey,
              poolKey: resolvedTaskQuotaPoolKey,
              modelId: rawTaskQuotaModelId,
              nowMs: scannedAt
            });
            if (typeof sharedTaskQuotaTracker.recordModelCall === 'function' && (rawTaskQuotaModelId || resolvedTaskQuotaPoolKey)) {
              taskQuotaObservation = sharedTaskQuotaTracker.recordModelCall(activeTaskQuotaId, {
                modelId: rawTaskQuotaModelId,
                poolKey: resolvedTaskQuotaPoolKey
              }) || taskQuotaObservation;
            }
            const cleanLatestCallId = (latestCallId && (lastUserStepIdx < 0 || !prevTurnCallIds.has(String(latestCallId))))
              ? latestCallId
              : (prevActive?.taskId === activeTaskQuotaId ? (prevActive.lastCallId || null) : null);
            const meta = {
              taskId: activeTaskQuotaId,
              turnStepIndex: lastUserStepIdx >= 0 ? lastUserStepIdx : null,
              lastCallId: cleanLatestCallId,
              callIds: callIdsSet
            };
            setBoundedMap(activeTaskQuotaBySession, id, meta, MAX_SESSION_TASK_QUOTA_SESSIONS);
            taskQuotaObservation = recordHistoryObs(taskQuotaObservation, { ...meta, callIds: Array.from(callIdsSet) });
          } else {
            if (prevActive && prevActive.taskId !== activeTaskQuotaId && typeof sharedTaskQuotaTracker.finishTask === 'function') {
              archivePrevCallIds(prevActive);
              const prevObs = sharedTaskQuotaTracker.getTaskObservation(prevActive.taskId, scannedAt);
              const finalizedPrev = prevObs && prevObs.taskStatus === 'running'
                ? sharedTaskQuotaTracker.finishTask(prevActive.taskId, { taskStatus: 'completed', nowMs: scannedAt })
                : prevObs;
              recordHistoryObs(finalizedPrev, { ...prevActive, callIds: Array.from(prevActive.callIds || []) });
              if (prevObs?.taskStatus === 'running') schedulePostTurnLocalSync(finalizedPrev);
            }
            const existingObs = sharedTaskQuotaTracker.getTaskObservation(activeTaskQuotaId, scannedAt);
            let justFinishedExisting = false;
            if (existingObs && existingObs.taskStatus === 'running' && typeof sharedTaskQuotaTracker.finishTask === 'function') {
              taskQuotaObservation = sharedTaskQuotaTracker.finishTask(activeTaskQuotaId, {
                taskStatus: 'completed',
                nowMs: scannedAt
              });
              justFinishedExisting = true;
            } else if (!existingObs && lastUserStepIdx >= 0 && !sessHist.has(activeTaskQuotaId)) {
              // 两次扫描之间就已结束的短回合：按真实起止时刻补记，避免该轮额度既无法结算也无法持久化
              const lastStep = steps[steps.length - 1];
              const retroObs = recordRetroTaskQuota({
                taskId: activeTaskQuotaId,
                sessionId: id,
                accountScopeKey: activeQuotaScopeKey,
                poolKey: resolvedTaskQuotaPoolKey,
                modelId: rawTaskQuotaModelId,
                startMs: parseStepTimeMs(steps[lastUserStepIdx], ['createdAt', 'viewableAt']),
                endMs: parseStepTimeMs(lastStep, ['completedAt', 'finishedGeneratingAt', 'createdAt']),
                nowMs: scannedAt
              });
              taskQuotaObservation = retroObs || existingObs;
              if (retroObs) justFinishedExisting = true;
            } else {
              taskQuotaObservation = existingObs;
            }
            const seedIds = prevActive && prevActive.taskId === activeTaskQuotaId
              ? prevActive.callIds
              : (sessHist.get(activeTaskQuotaId)?.callIds || null);
            const callIdsSet = collectTurnCallIds(seedIds ? new Set(seedIds) : null);
            activeTaskQuotaBySession.delete(id);
            if (taskQuotaObservation) {
              const cleanLatestCallId = (latestCallId && (lastUserStepIdx < 0 || !prevTurnCallIds.has(String(latestCallId))))
                ? latestCallId
                : (sessHist.get(activeTaskQuotaId)?.lastCallId || null);
              taskQuotaObservation = recordHistoryObs(taskQuotaObservation, {
                turnStepIndex: lastUserStepIdx >= 0 ? lastUserStepIdx : null,
                lastCallId: cleanLatestCallId,
                callIds: Array.from(callIdsSet)
              });
              if (justFinishedExisting) schedulePostTurnLocalSync(taskQuotaObservation);
            }
          }
        } catch { }
      }
      const sessHistoryMap = sessionTaskQuotaHistory.get(id);
      const refreshHistoryEntry = (entry) => {
        if (!entry || !entry.taskId) return entry;
        if (!sharedTaskQuotaTracker || typeof sharedTaskQuotaTracker.getTaskObservation !== 'function') return entry;
        try {
          const fresh = sharedTaskQuotaTracker.getTaskObservation(entry.taskId, scannedAt);
          if (!fresh) return entry;
          const merged = {
            ...fresh,
            turnStepIndex: entry.turnStepIndex ?? null,
            lastCallId: entry.lastCallId || null,
            callIds: Array.isArray(entry.callIds) ? entry.callIds : []
          };
          sessHistoryMap?.set?.(entry.taskId, merged);
          try { scheduleTaskQuotaHistorySave({ stateDir: options && options.stateDir }); } catch { }
          return merged;
        } catch {
          return entry;
        }
      };
      const taskQuotaSnapshots = taskQuotaObservation
        ? [
            taskQuotaObservation,
            ...(sessHistoryMap ? Array.from(sessHistoryMap.values()).filter(x => x && x.taskId !== taskQuotaObservation.taskId).reverse().map(refreshHistoryEntry) : [])
          ]
        : (sessHistoryMap ? Array.from(sessHistoryMap.values()).reverse().map(refreshHistoryEntry) : []);
      const attachmentsDetail = (attachments || []).map((a, idx) => ({
        id: `att-${idx}`,
        name: a?.name || 'attachment',
        mime: a?.mime || '',
        sizeBytes: Number(a?.bytes || 0) || 0,
        width: a?.width || null,
        height: a?.height || null,
        dimensions: a?.dimensions || (a?.width && a?.height ? `${a.width}×${a.height}` : null),
        low: Number(a?.low || 0),
        high: Number(a?.high || 0),
        estimatedTokens: Math.round(((Number(a?.low || 0)) + (Number(a?.high || 0))) / 2),
        references: Number(a?.references || 1),
        source: a?.source || 'user',
        status: a?.status || 'unknown'
      }));
      const dbContext = (() => {
        try {
          return readLatestDbContextForConversation(id);
        } catch {
          return null;
        }
      })();
      const contextEnvInventory = (() => {
        try {
          return collectContextEnvInventory();
        } catch {
          return null;
        }
      })();
      const sessionApiValue = (() => {
        try {
          return typeof summarizeSessionApiValue === 'function'
            ? summarizeSessionApiValue(recentGeneratorCalls)
            : null;
        } catch {
          return null;
        }
      })();
      const result = { version: PROJECT_VERSION, conversation: id, cascadeStatus: full.status || null, turnTiming, workspacePath: wsPath || null, latest, preCompactLatest: referenceLatest || null, latestCallId, latestCallRecord, recentGeneratorCalls, sessionApiValue, generatorCount: count, cascadeModelConfigs: compactCascadeConfigs, modelCapabilitiesById, compactionSummary, latestTurnModelAttribution, orchestratorTelemetry, taskQuotaSnapshots, dbContext, contextEnvInventory, session: { ...session, media: undefined, attachmentTotal, postCheckpointAttachmentTotal, postCompactActiveTotal, total, attachments, attachmentsDetail, unknownFiles, complete: unknownFiles === 0, scope: '全量可读取历史 + 上传附件 + 当前系统提示与工具定义；不将每轮重复输入累加；非服务端分词结果' }, scannedAt, errors: [] };
      if (isSuperseded()) {
        const curSup = conversations.get(key);
        if (!curSup || !curSup.taskSeq || curSup.taskSeq <= taskSeq) {
          conversations.delete(key);
        }
        return { version: PROJECT_VERSION, conversation: id, abortedStale: true, scannedAt: Date.now(), errors: [] };
      }
      const curDone = conversations.get(key);
      if (!curDone || !curDone.taskSeq || curDone.taskSeq <= taskSeq) {
        const incMeta = {
          numTotalSteps: expected,
          generatorCount: count,
          cascadeStatus: full.status || null,
          lastModifiedTime: String(summaryEntryFromAll?.lastModifiedTime || prevMeta?.lastModifiedTime || ''),
          lastStepSig,
          sessionBase: sessionBaseSnapshot,
          sessionBeforeLastStep: sessionBeforeLastStepSnapshot,
          attachments,
          wsPath,
          stepCapabilities,
          lastUserStepIdx,
          tailSteps: tailStepsForTiming.slice(-40),
          isRemote: session.isRemote === true,
          locationKind: session.locationKind || 'local',
          title: session.title || '',
          firstUserMessage: session.firstUserMessage || ''
        };
        setBoundedMap(conversations, key, { result, incMeta, at: Date.now(), taskSeq }, CONVERSATIONS_CACHE_MAX_ENTRIES);
      }
      return result;
    } catch (err) {
      if (isSuperseded() || (err && err.name === 'AbortError' && signal?.aborted)) {
        return { version: PROJECT_VERSION, conversation: id, abortedStale: true, scannedAt: Date.now(), errors: [] };
      }
      throw err;
    }
  })();
  setBoundedMap(conversations, key, { ...previous, pending: task, taskSeq }, CONVERSATIONS_CACHE_MAX_ENTRIES);
  try {
    return await task;
  } catch (e) {
    const curErr = conversations.get(key);
    if (!curErr || !curErr.taskSeq || curErr.taskSeq <= taskSeq) {
      conversations.delete(key);
    }
    throw e;
  }
}

const _turnStateGmCountCache = new Map();

/**
 * 轻量级轮次状态与墙钟耗时探测（兼容 Antigravity 2.34.0 HTTP+HTTPS 与 authBootstrap）
 * 优先走 GetAllCascadeTrajectories 摘要 + 增量尾部 GeneratorMetadata，避免拉取数十 MB 全量 steps。
 */
async function collectTurnState(origin, id, options = {}) {
  const safeOrigin = normalizeLoopbackOrigin(origin);
  if (!safeOrigin || !/^[a-f\d-]{36}$/i.test(id)) throw new Error('无效本机会话');
  origin = safeOrigin;
  const turnCacheKey = `${origin}|${id.toLowerCase()}`;
  if (!options.force) {
    const cachedTurn = _turnStateResultCache.get(turnCacheKey);
    if (cachedTurn && !isCascadeStatusRunning(cachedTurn.data?.cascadeStatus) && (Date.now() - cachedTurn.at) < TURN_STATE_IDLE_TTL_MS) {
      return { ...cachedTurn.data, fetchedAt: Date.now() };
    }
  }
  let token = csrfTokenByOrigin.get(origin) || null;
  if (!token) {
    token = await resolveCollectCsrfToken(origin, null, options, () => false);
    setBoundedMap(csrfTokenByOrigin, origin, token, MAX_QUOTA_ORIGIN_CACHE_ENTRIES);
  }
  const reqOpts = typeof options?.sessionFetch === 'function' ? { sessionFetch: options.sessionFetch } : null;
  const call = async (method, body) => {
    try {
      return await request(origin, method, body, token, null, reqOpts);
    } catch (err) {
      if (err && /HTTP 40[13]/.test(String(err.message || ''))) {
        csrfTokenByOrigin.delete(origin);
        if (typeof options?.onCapturedCsrfRejected === 'function') {
          try { options.onCapturedCsrfRejected(origin); } catch { }
        }
        token = await resolveCollectCsrfToken(origin, null, options, () => false);
        setBoundedMap(csrfTokenByOrigin, origin, token, MAX_QUOTA_ORIGIN_CACHE_ENTRIES);
        return await request(origin, method, body, token, null, reqOpts);
      }
      throw err;
    }
  };

  let summaryEntry = null;
  try {
    const allSummaries = await fetchAllCascadeTrajectoriesCached(origin, call, { force: options.force === true });
    summaryEntry = allSummaries?.trajectorySummaries?.[id] || allSummaries?.trajectorySummaries?.[id.toLowerCase()] || null;
  } catch { }

  let cascadeStatus = null;
  let totalSteps = 0;
  let totalGm = 0;
  let stepOffset = 0;
  let tailSteps = [];
  let tailGm = [];
  const stepWindow = 80;

  if (summaryEntry && Number.isFinite(Number(summaryEntry.stepCount))) {
    cascadeStatus = summaryEntry.status || null;
    totalSteps = Math.max(0, Number(summaryEntry.stepCount));
    const hintUserStep = Number.isInteger(Number(summaryEntry.lastUserInputStepIndex)) && Number(summaryEntry.lastUserInputStepIndex) >= 0
      ? Number(summaryEntry.lastUserInputStepIndex)
      : null;
    stepOffset = Math.max(0, totalSteps - stepWindow);
    if (hintUserStep !== null && hintUserStep < stepOffset && (totalSteps - hintUserStep) <= 480) {
      stepOffset = hintUserStep;
    }
    const gmCacheKey = `${origin}|${id.toLowerCase()}`;
    const prevGmCount = _turnStateGmCountCache.get(gmCacheKey);
    const gmReqOffset = (Number.isInteger(prevGmCount) && prevGmCount > 40) ? Math.max(0, prevGmCount - 40) : 0;
    const [stepsPage, gmPage] = await Promise.all([
      totalSteps > 0
        ? call('GetCascadeTrajectorySteps', { cascadeId: id, stepOffset, trajectoryVerbosity: 1 })
        : Promise.resolve({ steps: [] }),
      totalSteps > 0
        ? call('GetCascadeTrajectoryGeneratorMetadata', { cascadeId: id, generatorMetadataOffset: gmReqOffset, includeMessages: false })
        : Promise.resolve({ generatorMetadata: [] })
    ]);
    tailSteps = Array.isArray(stepsPage?.steps) ? stepsPage.steps : [];
    const fetchedGm = Array.isArray(gmPage?.generatorMetadata) ? gmPage.generatorMetadata : [];
    totalGm = gmReqOffset + fetchedGm.length;
    setBoundedMap(_turnStateGmCountCache, gmCacheKey, totalGm, MAX_TURN_STATE_GM_CACHE_ENTRIES);
    tailGm = fetchedGm.length > 40 ? fetchedGm.slice(-40) : fetchedGm;
  } else {
    const head = await call('GetCascadeTrajectory', { cascadeId: id, trajectoryVerbosity: 0 });
    cascadeStatus = head.status || null;
    totalSteps = Number(head.numTotalSteps ?? head.trajectory?.steps?.length ?? 0);
    totalGm = Number(head.numTotalGeneratorMetadata ?? head.trajectory?.generatorMetadata?.length ?? 0);
    stepOffset = Math.max(0, totalSteps - stepWindow);
    const [stepsPage, gmPage] = await Promise.all([
      totalSteps > 0
        ? call('GetCascadeTrajectorySteps', { cascadeId: id, stepOffset, trajectoryVerbosity: 1 })
        : Promise.resolve({ steps: [] }),
      totalGm > 0
        ? call('GetCascadeTrajectoryGeneratorMetadata', { cascadeId: id, generatorMetadataOffset: Math.max(0, totalGm - 40), includeMessages: false })
        : Promise.resolve({ generatorMetadata: [] })
    ]);
    tailSteps = Array.isArray(stepsPage?.steps) ? stepsPage.steps : [];
    tailGm = Array.isArray(gmPage?.generatorMetadata) ? gmPage.generatorMetadata : [];
  }

  if (stepOffset > 0 && !tailSteps.some(s => s?.userInput)) {
    let backOffset = stepOffset;
    for (let hop = 0; hop < 4 && backOffset > 0; hop++) {
      const nextOff = Math.max(0, backOffset - 160);
      const olderPage = await call('GetCascadeTrajectorySteps', { cascadeId: id, stepOffset: nextOff, trajectoryVerbosity: 1 });
      const olderSteps = Array.isArray(olderPage?.steps) ? olderPage.steps.slice(0, backOffset - nextOff) : [];
      if (!olderSteps.length) break;
      tailSteps = olderSteps.concat(tailSteps);
      backOffset = nextOff;
      stepOffset = nextOff;
      if (olderSteps.some(s => s?.userInput)) break;
    }
  }

  let minTurnStepIdx = null;
  for (let i = tailSteps.length - 1; i >= 0; i--) {
    if (tailSteps[i]?.userInput) {
      const rawIdx = tailSteps[i]?.metadata?.sourceTrajectoryStepInfo?.stepIndex;
      minTurnStepIdx = Number.isInteger(Number(rawIdx)) && Number(rawIdx) >= 0 ? Number(rawIdx) : (stepOffset + i);
      break;
    }
  }

  if (minTurnStepIdx !== null && totalGm > 40 && tailGm.length > 0) {
    const firstGmIdx = tailGm[0]?.stepIndices?.[0] ?? tailGm[0]?.stepIndex ?? null;
    if (firstGmIdx !== null && Number(firstGmIdx) > minTurnStepIdx) {
      const gmStartOff = Math.max(0, totalGm - 160);
      if (gmStartOff < totalGm - 40) {
        const olderGmPage = await call('GetCascadeTrajectoryGeneratorMetadata', { cascadeId: id, generatorMetadataOffset: gmStartOff, includeMessages: false });
        const olderGm = Array.isArray(olderGmPage?.generatorMetadata) ? olderGmPage.generatorMetadata : [];
        if (olderGm.length > tailGm.length) tailGm = olderGm;
      }
    }
  }

  const nowMs = Date.now();
  const turnTiming = summarizeTurnTiming({
    steps: tailSteps,
    stepOffset,
    generatorMetadata: tailGm,
    cascadeStatus,
    nowMs
  });

  const turnResult = {
    conversation: id,
    cascadeStatus,
    numTotalSteps: totalSteps,
    numTotalGeneratorMetadata: totalGm,
    turnTiming,
    fetchedAt: nowMs
  };
  setBoundedMap(_turnStateResultCache, turnCacheKey, { at: nowMs, data: turnResult }, 32);
  return turnResult;
}

let cachedTokenHistory = null;
let cachedTokenHistoryAt = 0;

function formatLocalDateKey(dateObj, options = null) {
  const d = dateObj instanceof Date ? dateObj : new Date(dateObj);
  if (Number.isNaN(d.getTime())) return '';
  const tzOff = options && options.tzOffsetMinutes !== undefined && options.tzOffsetMinutes !== null
    ? Number(options.tzOffsetMinutes)
    : null;
  if (tzOff !== null && Number.isFinite(tzOff)) {
    const shifted = new Date(d.getTime() + tzOff * 60000);
    const y = shifted.getUTCFullYear();
    const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
    const day = String(shifted.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// 检查是否为 SQLite 伴生文件或临时文件
function isCompanionOrTempFile(fileName) {
  const lower = fileName.toLowerCase();
  return lower.endsWith('-wal') ||
    lower.endsWith('-shm') ||
    lower.endsWith('-journal') ||
    lower.endsWith('.tmp') ||
    lower.endsWith('.lock') ||
    lower.endsWith('.bak');
}

// 尝试安全读取 LanguageServer 的 GetUserStatus

// ============================================================================
// 逐请求已计价账本持久化、合成数据隔离与幂等入账
// ============================================================================
const ledgerCacheByPath = new Map();
const MAX_LEDGER_MEM_CACHE_ENTRIES = 16;
const coldArchiveCacheByPath = new Map();
const MAX_COLD_ARCHIVE_CACHE_ENTRIES = 4;

function buildColdArchiveFileSigSync(coldPath) {
  if (!coldPath) return '';
  try {
    const st = origFsMethods.statSync(coldPath);
    if (!st || !st.isFile()) return '';
    let walSig = '0:0';
    try {
      const wst = origFsMethods.statSync(`${coldPath}-wal`);
      if (wst && wst.isFile() && wst.size > 0) walSig = `${Math.round(wst.mtimeMs)}:${wst.size}`;
    } catch { }
    return `${Math.round(st.mtimeMs)}:${st.size}:${st.ino || 0}|wal:${walSig}`;
  } catch {
    return '';
  }
}

function loadColdArchiveCallsCachedSync(resolvedLedgerPath) {
  const coldPath = getPricingLedgerColdArchivePath(resolvedLedgerPath);
  const fileSig = buildColdArchiveFileSigSync(coldPath);
  const cacheKey = normalizeLedgerKey(resolvedLedgerPath);
  if (!fileSig) {
    coldArchiveCacheByPath.delete(cacheKey);
    return null;
  }
  const ep = typeof getSqliteWriteEpoch === 'function' ? getSqliteWriteEpoch(coldPath) : 0;
  const sig = `ep:${ep}|${fileSig}`;
  const hit = coldArchiveCacheByPath.get(cacheKey);
  if (hit && hit.sig === sig && hit.calls && typeof hit.calls === 'object') {
    // 真 LRU 尾部晋升
    coldArchiveCacheByPath.delete(cacheKey);
    coldArchiveCacheByPath.set(cacheKey, hit);
    incrementalReadStats.coldArchiveCacheHits = (incrementalReadStats.coldArchiveCacheHits || 0) + 1;
    return hit.calls;
  }
  const coldData = readSqliteColdArchiveAllSync(resolvedLedgerPath);
  if (coldData && coldData.calls && typeof coldData.calls === 'object') {
    incrementalReadStats.coldArchiveFullReads = (incrementalReadStats.coldArchiveFullReads || 0) + 1;
    const postFileSig = buildColdArchiveFileSigSync(coldPath) || fileSig;
    const postEp = typeof getSqliteWriteEpoch === 'function' ? getSqliteWriteEpoch(coldPath) : ep;
    setBoundedMap(coldArchiveCacheByPath, cacheKey, { sig: `ep:${postEp}|${postFileSig}`, calls: coldData.calls }, MAX_COLD_ARCHIVE_CACHE_ENTRIES);
    return coldData.calls;
  }
  return null;
}

function normalizeLedgerKey(filePath) {
  const resolved = path.resolve(filePath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isSyntheticCall(callId, call = {}) {
  if (!callId) return false;
  const sId = String(callId).toLowerCase();
  const cId = String(call?.cascadeId || '').toLowerCase();
  return sId.startsWith('test_') ||
    sId.startsWith('fixture_') ||
    sId.startsWith('synthetic_') ||
    sId.includes('desktop_response_001') ||
    cId.includes('verify') ||
    cId.includes('test') ||
    cId.includes('mock');
}

function getPricingLedgerPath(overridePathOrDir) {
  if (overridePathOrDir) {
    if (overridePathOrDir.endsWith('.json')) return overridePathOrDir;
    return path.join(overridePathOrDir, 'pricing_ledger_v1.json');
  }
  if (process.env.AG_DIR) {
    return path.join(process.env.AG_DIR, 'pricing_ledger_v1.json');
  }
  const home = process.env.USERPROFILE || os.homedir();
  return path.join(home, '.gemini', 'antigravity', 'pricing_ledger_v1.json');
}

function createUnreadableLedger(filePath, error, isCorrupted = false, phase = 'unreadable_guard', code = undefined) {
  return {
    version: '1.0.0',
    updatedAt: '',
    calls: {},
    ...(isCorrupted ? { __corrupted: true } : {}),
    __unreadable: true,
    __guardPhase: phase,
    ...(code ? { __code: code } : {}),
    __corruptedPath: filePath,
    __error: error || '账本文件当前不可读'
  };
}

function quarantineSyntheticCalls(overridePathOrDir, options = {}) {
  const fsImpl = (options && options.fs) || fs;
  const p = path.resolve(getPricingLedgerPath(overridePathOrDir));
  const cacheKey = normalizeLedgerKey(p);
  const qPath = p.replace('pricing_ledger_v1.json', 'pricing_ledger_quarantine.json');

  try {
    const readRes = safeReadJsonSync(p, null, { fs: fsImpl });
    if (!readRes.exists || !readRes.ok || !readRes.data || typeof readRes.data !== 'object') {
      return { quarantinedCount: 0 };
    }
    const raw = readRes.data;
    const calls = raw.calls || {};
    const quarantined = {};
    const kept = {};

    for (const [id, call] of Object.entries(calls)) {
      if (isSyntheticCall(id, call)) {
        quarantined[id] = call;
      } else {
        kept[id] = call;
      }
    }

    const qCount = Object.keys(quarantined).length;
    if (qCount > 0) {
      let qData = { version: '1.0.0', quarantinedAt: new Date().toISOString(), calls: {} };
      const qRead = safeReadJsonSync(qPath, null, { fs: fsImpl });
      if (qRead.exists && qRead.ok && qRead.data && typeof qRead.data === 'object') {
        qData = qRead.data;
      }
      qData.calls = { ...qData.calls, ...quarantined };
      safeWriteJsonSync(qPath, qData, { fs: fsImpl });

      raw.calls = kept;
      raw.updatedAt = new Date().toISOString();
      const saveRes = safeWriteJsonSync(p, raw, { fs: fsImpl });
      if (saveRes.ok) {
        ledgerCacheByPath.delete(cacheKey);
      }
    }
    return { quarantinedCount: qCount };
  } catch {
    return { quarantinedCount: 0 };
  }
}

function loadPricingLedger(overridePathOrDir, options = {}) {
  const fsImpl = (options && options.fs) || fs;
  const p = path.resolve(getPricingLedgerPath(overridePathOrDir));
  const cacheKey = normalizeLedgerKey(p);
  const def = { version: '1.0.0', updatedAt: '', calls: {} };

  // 中大型账本 (>= 256KB) 或已迁移 SQLite 时直接走原生 node:sqlite，避免全量重读写 JSON
  if (!options?.fs && !isFsMonkeyPatched() && !options?.disableSqlite) {
    const mig = ensureSqliteLedgerMigratedSync(p, {
      minBytes: SQLITE_LEDGER_AUTO_MIGRATE_BYTES,
      readOnly: Boolean(options?.readOnly),
      force: Boolean(options?.useSqlite)
    });
    if (mig.ok) {
      const sqlPath = mig.sqlitePath || getPricingLedgerSqlitePath(p);
      const sqlFileSig = buildColdArchiveFileSigSync(sqlPath);
      const sqlEpoch = typeof getSqliteWriteEpoch === 'function' ? getSqliteWriteEpoch(sqlPath) : 0;
      const sqlCacheSig = sqlFileSig ? `sql|ep:${sqlEpoch}|${sqlFileSig}` : '';
      if (sqlCacheSig) {
        const cachedSql = ledgerCacheByPath.get(cacheKey);
        if (
          cachedSql
          && cachedSql.isSqlite === true
          && cachedSql.sqliteSig === sqlCacheSig
          && cachedSql.ledger
          && !cachedSql.ledger.__corrupted
          && !cachedSql.ledger.__unreadable
        ) {
          setBoundedMap(ledgerCacheByPath, cacheKey, cachedSql, MAX_LEDGER_MEM_CACHE_ENTRIES);
          incrementalReadStats.sqliteLedgerCacheHits = (incrementalReadStats.sqliteLedgerCacheHits || 0) + 1;
          return cachedSql.ledger;
        }
      }
      const sqlData = readSqliteLedgerAllSync(p);
      if (sqlData && typeof sqlData === 'object' && sqlData.calls && typeof sqlData.calls === 'object') {
        incrementalReadStats.ledgerFullReads += 1;
        const ledger = {
          version: sqlData.version || '1.0.0',
          updatedAt: sqlData.updatedAt || '',
          calls: sqlData.calls
        };
        let hasFallbackKey = false;
        for (const id in ledger.calls) {
          if (!Object.prototype.hasOwnProperty.call(ledger.calls, id)) continue;
          const call = ledger.calls[id];
          if (id.includes('#') && parseStepFallbackKey(id, call?.cascadeId)) {
            hasFallbackKey = true;
            break;
          }
        }
        if (hasFallbackKey && reconcileConfirmableDuplicateStepCalls(ledger.calls)) {
          Object.defineProperty(ledger, '__hadDuplicateStepKeys', { value: true, configurable: true });
        }
        if (!hasFallbackKey) {
          Object.defineProperty(ledger, '__noFallbackKeys', { value: true, configurable: true, writable: true });
        }
        Object.defineProperty(ledger, '__fromSqlite', { value: true, configurable: true });
        if (sqlCacheSig) {
          const postFileSig = buildColdArchiveFileSigSync(sqlPath) || sqlFileSig;
          const postEpoch = typeof getSqliteWriteEpoch === 'function' ? getSqliteWriteEpoch(sqlPath) : sqlEpoch;
          setBoundedMap(ledgerCacheByPath, cacheKey, {
            isSqlite: true,
            sqliteSig: `sql|ep:${postEpoch}|${postFileSig}`,
            mtimeMs: 0,
            size: 0,
            ino: null,
            ledger
          }, MAX_LEDGER_MEM_CACHE_ENTRIES);
        }
        return ledger;
      }
    }
  }

  let st = null;
  try {
    st = fsImpl.statSync(p);
  } catch (statErr) {
    ledgerCacheByPath.delete(cacheKey);
    if (statErr && statErr.code === 'ENOENT') {
      return def;
    }
    return createUnreadableLedger(p, statErr?.message || '检查账本文件状态失败', false, 'unreadable_guard', statErr?.code);
  }

  if (!st || typeof st.isFile !== 'function' || !st.isFile()) {
    ledgerCacheByPath.delete(cacheKey);
    const nonFileCode = (st && typeof st.isDirectory === 'function' && st.isDirectory()) ? 'EISDIR' : 'EINVAL';
    return createUnreadableLedger(p, '账本目标路径不是普通文件', false, 'unreadable_guard', nonFileCode);
  }

  if (!options?.fs) {
    const cached = ledgerCacheByPath.get(cacheKey);
    if (
      cached
      && !cached.ledger?.__corrupted
      && !cached.ledger?.__unreadable
      && cached.mtimeMs === st.mtimeMs
      && cached.size === st.size
      && (cached.ino == null || st.ino == null || cached.ino === st.ino)
    ) {
      // 真 LRU 尾部晋升，避免常驻账本在 16 条上限下被顺序淘汰
      setBoundedMap(ledgerCacheByPath, cacheKey, cached, MAX_LEDGER_MEM_CACHE_ENTRIES);
      return cached.ledger;
    }
  }

  const bakPath = p.replace(/\.json$/i, '') + '.bak.json';
  const validateLedgerObj = (data) => Boolean(data && typeof data === 'object' && data.calls && typeof data.calls === 'object');
  incrementalReadStats.ledgerFullReads += 1;
  const useStreamingRead = !options?.fs && st.size >= LARGE_LEDGER_STREAM_BYTES;
  let readRes = null;
  if (useStreamingRead) {
    try {
      const parsed = readLedgerJsonStreamingSync(p, { fs: fsImpl });
      if (!validateLedgerObj(parsed)) {
        throw new Error('数据结构未通过业务校验');
      }
      readRes = { ok: true, data: parsed, exists: true, corrupted: false };
    } catch (streamErr) {
      // 大文件流式解析失败时走备份恢复（大备份文件同样使用流式解析，避免百 MB 全量读入）
      let recovered = null;
      if (fsImpl.existsSync(bakPath)) {
        try {
          const bakSt = fsImpl.statSync(bakPath);
          const bakParsed = bakSt.size >= LARGE_LEDGER_STREAM_BYTES
            ? readLedgerJsonStreamingSync(bakPath, { fs: fsImpl })
            : JSON.parse(fsImpl.readFileSync(bakPath, 'utf8'));
          if (validateLedgerObj(bakParsed)) {
            recovered = bakParsed;
          }
        } catch { }
      }
      if (recovered) {
        if (!options?.readOnly) {
          try {
            const corruptPath = p.replace(/\.json$/i, '') + `.corrupt-${Date.now()}.json`;
            renameFileWithTransientRetrySync(fsImpl, p, corruptPath);
            // 仅保留最近 3 份损坏隔离文件，防止目录膨胀
            const dir = path.dirname(p);
            const prefix = path.basename(p).replace(/\.json$/i, '') + '.corrupt-';
            const corruptFiles = fsImpl.readdirSync(dir)
              .filter(f => f.startsWith(prefix) && f.endsWith('.json'))
              .sort();
            while (corruptFiles.length > 3) {
              const oldest = corruptFiles.shift();
              try { fsImpl.unlinkSync(path.join(dir, oldest)); } catch { }
            }
          } catch { }
          try {
            fsImpl.copyFileSync(bakPath, p);
          } catch { }
        }
        readRes = {
          ok: true,
          data: recovered,
          exists: true,
          corrupted: true,
          recoveredFromBackup: true,
          backupPath: bakPath,
          error: streamErr?.message || '原始大账本损坏，已从备份恢复'
        };
      } else {
        readRes = {
          ok: false,
          data: null,
          exists: true,
          corrupted: true,
          error: streamErr?.message || '流式读取大账本失败'
        };
      }
    }
  } else {
    readRes = safeReadJsonSync(p, null, {
      fs: fsImpl,
      backupPath: bakPath,
      quarantineCorrupt: !options?.readOnly,
      validate: validateLedgerObj
    });
  }

  if (!readRes.exists) {
    ledgerCacheByPath.delete(cacheKey);
    // statSync 已确认文件存在，后续读取却返回 exists: false 时必须阻断写入，防止瞬态异常清空账本
    return createUnreadableLedger(p, readRes.error || '账本文件状态不一致（stat 存在但读取返回不存在）', false, 'unreadable_guard', readRes.code || 'ENOENT');
  }

  if (readRes.corrupted && !readRes.recoveredFromBackup) {
    ledgerCacheByPath.delete(cacheKey);
    // 文件存在但损坏且无备份可恢复，不能当作正常空数据覆盖
    return createUnreadableLedger(p, readRes.error, true, 'corrupted_guard', readRes.code);
  }

  if (!readRes.ok || !readRes.data || typeof readRes.data !== 'object') {
    ledgerCacheByPath.delete(cacheKey);
    return createUnreadableLedger(p, readRes.error || '读取账本文件失败', false, 'unreadable_guard', readRes.code);
  }

  const raw = readRes.data;
  // 直接接管解析后的 calls 映射（不再浅拷贝 7 万+ 键对象，降低冷加载峰值堆分配）
  const ownedCalls = (raw.calls && typeof raw.calls === 'object' && !Array.isArray(raw.calls)) ? raw.calls : {};
  const ledger = { version: raw.version || '1.0.0', updatedAt: raw.updatedAt || '', calls: ownedCalls };
  let hasSynthetic = false;
  let hasFallbackKey = false;
  for (const id in ledger.calls) {
    if (!Object.prototype.hasOwnProperty.call(ledger.calls, id)) continue;
    const call = ledger.calls[id];
    if (!hasSynthetic && isSyntheticCall(id, call)) {
      hasSynthetic = true;
    }
    if (!hasFallbackKey && id.includes('#') && parseStepFallbackKey(id, call?.cascadeId)) {
      hasFallbackKey = true;
    }
  }
  if (hasSynthetic && !options?.readOnly) {
    quarantineSyntheticCalls(overridePathOrDir, options);
    const cleanedRes = safeReadJsonSync(p, null, { fs: fsImpl });
    if (cleanedRes.exists && cleanedRes.ok && cleanedRes.data && typeof cleanedRes.data === 'object') {
      ledger.calls = (cleanedRes.data.calls && typeof cleanedRes.data.calls === 'object') ? cleanedRes.data.calls : {};
      ledger.updatedAt = cleanedRes.data.updatedAt || '';
      hasFallbackKey = true;
    }
  }

  // 读取阶段仅在存在 step fallback 键时才执行跨键双键消解，避免对纯真实 responseId 大账本做无效扫描
  if (hasFallbackKey && reconcileConfirmableDuplicateStepCalls(ledger.calls)) {
    Object.defineProperty(ledger, '__hadDuplicateStepKeys', { value: true, configurable: true });
  }
  if (!hasFallbackKey) {
    Object.defineProperty(ledger, '__noFallbackKeys', { value: true, configurable: true, writable: true });
  }

  // 正常落盘数据建立自动滚动备份（限 10 分钟以上且文件实际变化才更新 .bak，避免 40MB+ 账本高频读盘引发阻塞；只读模式不写盘）
  if (!readRes.corrupted && !options?.readOnly) {
    try {
      let shouldCopyBak = !fsImpl.existsSync(bakPath);
      if (!shouldCopyBak && st) {
        const bakSt = fsImpl.statSync(bakPath);
        const bakAgeMs = Date.now() - (bakSt.mtimeMs || 0);
        const fileChanged = (st.mtimeMs > (bakSt.mtimeMs || 0)) || (st.size !== bakSt.size);
        if (bakAgeMs >= 600000 && fileChanged) {
          shouldCopyBak = true;
        }
      }
      if (shouldCopyBak) {
        fsImpl.copyFileSync(p, bakPath);
      }
    } catch { }
  }

  if (readRes.ok && !hasSynthetic && !options?.fs) {
    try {
      const stAfter = fsImpl.statSync(p);
      // 大账本 (>= 2MB) 不常驻内存缓存，防止主进程长期持有百 MB 级 calls 映射
      if (stAfter.isFile() && stAfter.size < LARGE_LEDGER_LOCK_CACHE_BYTES && stAfter.mtimeMs === st.mtimeMs && stAfter.size === st.size) {
        setBoundedMap(
          ledgerCacheByPath,
          cacheKey,
          { ledger, mtimeMs: stAfter.mtimeMs, size: stAfter.size, ino: stAfter.ino ?? null },
          MAX_LEDGER_MEM_CACHE_ENTRIES
        );
      } else {
        ledgerCacheByPath.delete(cacheKey);
      }
    } catch {
      ledgerCacheByPath.delete(cacheKey);
    }
  }
  return ledger;
}

const LEDGER_CASCADE_INDEX_VERSION = 1;
const ledgerCascadeIndexMemCache = new Map();
const LEDGER_CASCADE_INDEX_MEM_MAX = 8;
const ledgerTmpCleanupDoneDirs = new Set();

function getLedgerCascadeIndexPath(ledgerPath) {
  return path.resolve(ledgerPath).replace(/\.json$/i, '') + '.cascade-index.json';
}

function isSameFileFingerprint(a, b) {
  return Boolean(
    a && b
    && a.size === b.size
    && a.mtimeMs === b.mtimeMs
    && a.headHash === b.headHash
    && a.tailHash === b.tailHash
  );
}

function getLedgerMemoryCacheStats() {
  let largeEntriesCount = 0;
  let totalEstimatedBytes = 0;
  for (const entry of ledgerCacheByPath.values()) {
    const sz = Number(entry?.size || 0);
    totalEstimatedBytes += sz;
    if (sz >= LARGE_LEDGER_LOCK_CACHE_BYTES) largeEntriesCount += 1;
  }
  return {
    entriesCount: ledgerCacheByPath.size,
    largeEntriesCount,
    totalEstimatedBytes,
    cascadeIndexEntriesCount: ledgerCascadeIndexMemCache.size
  };
}

/**
 * 构建或复用账本按 cascadeId 划分的字节偏移侧边索引，主账本格式保持原样。
 */
function loadOrBuildLedgerCascadeIndexSync(overridePathOrDir, options = {}) {
  const fsImpl = (options && options.fs) || fs;
  const ledgerPath = path.resolve(getPricingLedgerPath(overridePathOrDir));
  if (!fsImpl.existsSync(ledgerPath)) return null;
  const fp = computeFileHeadTailFingerprintSync(ledgerPath, { fs: fsImpl });
  if (!fp) return null;

  const memKey = normalizeLedgerKey(ledgerPath);
  const memHit = ledgerCascadeIndexMemCache.get(memKey);
  if (memHit && isSameFileFingerprint(memHit.fingerprint, fp)) {
    return memHit;
  }

  const indexPath = getLedgerCascadeIndexPath(ledgerPath);
  if (fsImpl.existsSync(indexPath)) {
    try {
      const diskIdx = JSON.parse(fsImpl.readFileSync(indexPath, 'utf8'));
      if (
        diskIdx
        && diskIdx.version === LEDGER_CASCADE_INDEX_VERSION
        && isSameFileFingerprint(diskIdx.fingerprint, fp)
        && diskIdx.byCascadeId
        && typeof diskIdx.byCascadeId === 'object'
      ) {
        if (ledgerCascadeIndexMemCache.size >= LEDGER_CASCADE_INDEX_MEM_MAX) {
          const oldest = ledgerCascadeIndexMemCache.keys().next().value;
          if (oldest) ledgerCascadeIndexMemCache.delete(oldest);
        }
        ledgerCascadeIndexMemCache.set(memKey, diskIdx);
        return diskIdx;
      }
    } catch { }
  }

  const byCascadeId = Object.create(null);
  let totalCalls = 0;
  streamLedgerCallsSync(ledgerPath, (callKey, callObj, byteStart, byteEnd) => {
    totalCalls += 1;
    if (!callObj || !callObj.cascadeId) return;
    if (isSyntheticCall(callKey, callObj)) return;
    const cidLower = String(callObj.cascadeId).trim().toLowerCase();
    if (!cidLower) return;
    if (!byCascadeId[cidLower]) byCascadeId[cidLower] = [];
    byCascadeId[cidLower].push([byteStart, byteEnd]);
  }, { fs: fsImpl });

  const built = {
    version: LEDGER_CASCADE_INDEX_VERSION,
    fingerprint: fp,
    totalCalls,
    byCascadeId: { ...byCascadeId }
  };

  if (ledgerCascadeIndexMemCache.size >= LEDGER_CASCADE_INDEX_MEM_MAX) {
    const oldest = ledgerCascadeIndexMemCache.keys().next().value;
    if (oldest) ledgerCascadeIndexMemCache.delete(oldest);
  }
  ledgerCascadeIndexMemCache.set(memKey, built);

  if (!options.readOnly && !options.fs && fp.size >= LARGE_LEDGER_LOCK_CACHE_BYTES) {
    try {
      safeWriteJsonSync(indexPath, built, { indent: 0 });
    } catch { }
  }
  return built;
}

/**
 * 仅按字节偏移切片读取指定一个或多个会话的账本调用，不将整份账本加载到内存。
 */
function loadLedgerCallsForCascadeSync(overridePathOrDir, cascadeIds, options = {}) {
  const fsImpl = (options && options.fs) || fs;
  const idList = (Array.isArray(cascadeIds) ? cascadeIds : [cascadeIds])
    .map(v => String(v || '').trim().toLowerCase())
    .filter(Boolean);
  if (idList.length === 0) return [];

  const ledgerPath = path.resolve(getPricingLedgerPath(overridePathOrDir));
  const mergeDedupCascadeRows = (primaryRows, secondaryRows) => {
    const merged = [];
    const seen = new Set();
    const pushList = (list) => {
      if (!Array.isArray(list)) return;
      for (let i = 0; i < list.length; i++) {
        const r = list[i];
        if (!r || typeof r !== 'object') continue;
        const cidKey = r.callId
          ? `id:${String(r.callId)}`
          : (r.responseId ? `resp:${String(r.responseId)}` : (r.requestId ? `req:${String(r.requestId)}` : null));
        if (cidKey && seen.has(cidKey)) continue;
        if (cidKey) seen.add(cidKey);
        merged.push(r);
      }
    };
    pushList(primaryRows);
    pushList(secondaryRows);
    return merged;
  };

  // SQLite 索引直查：按 cascadeId 命中热库与冷归档，避免全量重扫大账本；
  // 若热库 .sqlite 不存在或损坏返回 null，严禁仅凭冷归档提前返回而遮蔽热 JSON 账本。
  let cachedColdRows = null;
  if (!options?.fs && !isFsMonkeyPatched() && !options?.disableSqlite) {
    const sqlPath = getPricingLedgerSqlitePath(ledgerPath);
    const coldPath = getPricingLedgerColdArchivePath(ledgerPath);
    const hasHotSql = Boolean(sqlPath && origFsMethods.existsSync(sqlPath));
    const hasColdSql = Boolean(coldPath && origFsMethods.existsSync(coldPath));
    if (hasColdSql) {
      const cr = querySqliteColdArchiveByCascadeIdsSync(ledgerPath, idList);
      if (Array.isArray(cr)) cachedColdRows = cr;
    }
    if (hasHotSql) {
      const hotRows = querySqliteLedgerByCascadeIdsSync(ledgerPath, idList);
      if (Array.isArray(hotRows)) {
        return mergeDedupCascadeRows(hotRows, cachedColdRows);
      }
    }
  }

  let st = null;
  try {
    st = fsImpl.statSync(ledgerPath);
    if (!st.isFile()) return Array.isArray(cachedColdRows) ? cachedColdRows : [];
  } catch {
    return Array.isArray(cachedColdRows) ? cachedColdRows : [];
  }

  // 小账本 (< 2MB) 直接走常规轻量读取，大账本走侧边偏移索引切片读取
  if (options.fs || st.size < LARGE_LEDGER_LOCK_CACHE_BYTES) {
    const ledger = loadPricingLedger(overridePathOrDir, { ...(options.fs ? { fs: options.fs } : {}), readOnly: true });
    const callsObj = ledger && ledger.calls && typeof ledger.calls === 'object' ? ledger.calls : {};
    const wanted = new Set(idList);
    const matched = [];
    for (const key in callsObj) {
      if (!Object.prototype.hasOwnProperty.call(callsObj, key)) continue;
      const lc = callsObj[key];
      if (!lc || !lc.cascadeId) continue;
      if (wanted.has(String(lc.cascadeId).trim().toLowerCase())) {
        matched.push(lc);
      }
    }
    return mergeDedupCascadeRows(matched, cachedColdRows);
  }

  try {
    const idx = loadOrBuildLedgerCascadeIndexSync(overridePathOrDir, options);
    if (!idx || !idx.byCascadeId) return Array.isArray(cachedColdRows) ? cachedColdRows : [];
    const ranges = [];
    for (const cidLower of new Set(idList)) {
      const list = idx.byCascadeId[cidLower];
      if (Array.isArray(list) && list.length) {
        for (const r of list) ranges.push(r);
      }
    }
    const hotSliced = ranges.length > 0 ? readLedgerCallSlicesSync(ledgerPath, ranges, { fs: fsImpl }) : [];
    return mergeDedupCascadeRows(hotSliced, cachedColdRows);
  } catch {
    const ledger = loadPricingLedger(overridePathOrDir, { readOnly: true });
    const callsObj = ledger && ledger.calls && typeof ledger.calls === 'object' ? ledger.calls : {};
    const wanted = new Set(idList);
    const matched = Object.values(callsObj).filter(lc => lc && lc.cascadeId && wanted.has(String(lc.cascadeId).trim().toLowerCase()));
    return mergeDedupCascadeRows(matched, cachedColdRows);
  }
}

function maybeCleanupStaleLedgerTempFilesOnce(targetDir) {
  if (!targetDir) return null;
  const key = normalizeLedgerKey(targetDir);
  if (ledgerTmpCleanupDoneDirs.has(key)) return null;
  if (ledgerTmpCleanupDoneDirs.size >= MAX_LEDGER_TMP_CLEANUP_DIRS) {
    ledgerTmpCleanupDoneDirs.clear();
  }
  ledgerTmpCleanupDoneDirs.add(key);
  try {
    const legacyRes = cleanupStaleLedgerTempFiles(targetDir);
    try {
      cleanupStalePluginDataTempFiles(targetDir);
    } catch { }
    return legacyRes;
  } catch {
    return null;
  }
}

function savePricingLedger(ledger, overridePathOrDir, options = {}) {
  const fsImpl = (options && options.fs) || fs;
  if (ledger && (ledger.__corrupted || ledger.__unreadable)) {
    const errMsg = ledger.__corrupted
      ? '原账本数据已损坏且未从备份恢复，已阻止以空数据覆盖原有历史'
      : `原账本当前不可读 (${ledger.__error || 'I/O 异常'})，已阻止写入覆盖原有历史`;
    return {
      ok: false,
      phase: ledger.__guardPhase || (ledger.__corrupted ? 'corrupted_guard' : 'unreadable_guard'),
      ...(ledger.__code ? { code: ledger.__code } : {}),
      error: errMsg
    };
  }
  const p = path.resolve(getPricingLedgerPath(overridePathOrDir));
  const cacheKey = normalizeLedgerKey(p);
  const callsObj = (ledger && ledger.calls && typeof ledger.calls === 'object') ? ledger.calls : {};

  if (!options?.fs && !isFsMonkeyPatched() && !options?.disableSqlite) {
    const sqlPath = getPricingLedgerSqlitePath(p);
    if ((sqlPath && origFsMethods.existsSync(sqlPath)) || options?.useSqlite === true) {
      const sqlWriteRes = writeSqliteLedgerAllSync(p, {
        version: ledger.version || '1.0.0',
        updatedAt: ledger.updatedAt || '',
        calls: callsObj
      });
      if (sqlWriteRes.ok) {
        ledgerCacheByPath.delete(cacheKey);
        ledgerCascadeIndexMemCache.delete(cacheKey);
        return { ok: true, path: sqlWriteRes.sqlitePath, sqlite: true };
      }
    }
  }
  let callCount = 0;
  for (const k in callsObj) {
    if (Object.prototype.hasOwnProperty.call(callsObj, k)) callCount++;
  }
  const useStreamingWrite = !options?.fs && (Boolean(options?.forceStreaming) || callCount >= LARGE_LEDGER_STREAM_CALLS);
  const res = useStreamingWrite
    ? writeMapJsonStreamingSync(
      p,
      { version: ledger.version || '1.0.0', updatedAt: ledger.updatedAt || '' },
      'calls',
      callsObj,
      { fs: fsImpl }
    )
    : safeWriteJsonSync(p, ledger, {
      fs: fsImpl,
      validate: (data) => data && typeof data === 'object' && typeof data.calls === 'object'
    });
  if (res.ok && !options?.fs) {
    ledgerCascadeIndexMemCache.delete(cacheKey);
    try {
      const st = fsImpl.statSync(p);
      if (st.isFile() && st.size < LARGE_LEDGER_LOCK_CACHE_BYTES) {
        const cachedCopy = {
          version: ledger.version || '1.0.0',
          updatedAt: ledger.updatedAt || '',
          calls: { ...callsObj }
        };
        if (reconcileConfirmableDuplicateStepCalls(cachedCopy.calls)) {
          Object.defineProperty(cachedCopy, '__hadDuplicateStepKeys', { value: true, configurable: true });
        }
        ledgerCacheByPath.set(cacheKey, { ledger: cachedCopy, mtimeMs: st.mtimeMs, size: st.size, ino: st.ino ?? null });
      } else {
        ledgerCacheByPath.delete(cacheKey);
      }
    } catch {
      ledgerCacheByPath.delete(cacheKey);
    }
    maybeCleanupStaleLedgerTempFilesOnce(path.dirname(p));
  }
  return res;
}

function createRecordResult(ok, changed, error, phase, code) {
  return {
    ok: !!ok,
    changed: !!changed,
    error: error || undefined,
    phase: phase || undefined,
    ...(code ? { code } : {}),
    valueOf() { return this.changed; }
  };
}

function hasSpeedMetrics(rec) {
  if (!rec || typeof rec !== 'object') return false;
  return rec.durationSec != null || rec.tps != null || rec.ttftSec != null || rec.streamingSec != null;
}

function getCallSortTimestamp(rec) {
  if (!rec) return 0;
  const rawTs = rec.timestamp ?? rec.timestampMs ?? rec.tsMs ?? rec.recordedAtMs;
  if (rawTs !== undefined && rawTs !== null && Number.isFinite(Number(rawTs)) && Number(rawTs) > 0) {
    return Number(rawTs);
  }
  if (rec.created_at) {
    const t = Date.parse(rec.created_at);
    if (Number.isFinite(t) && t > 0) return t;
  }
  if (rec.date) {
    const t = Date.parse(rec.date);
    if (Number.isFinite(t) && t > 0) return t;
  }
  return Number(rec.updatedAt) || 0;
}

/**
 * 每个准确模型 ID 最多保留最近 200 条速度样本；超出的只清除速度字段，计费与 token 数据保留不动
 */
function pruneExcessSpeedSamples(draftCalls, limit = MAX_SPEED_SAMPLES_PER_MODEL || 200) {
  if (!draftCalls || typeof draftCalls !== 'object') return false;
  const byModel = new Map();
  for (const [callId, rec] of Object.entries(draftCalls)) {
    if (!rec || !hasSpeedMetrics(rec)) continue;
    const exactId = String(rec.modelExactId || resolveStableModelId(rec) || rec.model || '').trim().toLowerCase();
    if (!exactId) continue;
    if (!byModel.has(exactId)) byModel.set(exactId, []);
    byModel.get(exactId).push({ callId, ts: getCallSortTimestamp(rec) });
  }
  let pruned = false;
  for (const entries of byModel.values()) {
    if (entries.length <= limit) continue;
    entries.sort((a, b) => b.ts - a.ts);
    for (let i = limit; i < entries.length; i++) {
      const rec = draftCalls[entries[i].callId];
      if (!rec) continue;
      const copy = { ...rec };
      copy.speedArchive = {
        ...rec.speedArchive,
        ...Object.fromEntries(['durationSec', 'ttftSec', 'streamingSec', 'tps', 'streamingTps', 'origin']
          .filter(key => rec[key] != null).map(key => [key, rec[key]]))
      };
      delete copy.ttftSec;
      delete copy.streamingSec;
      delete copy.durationSec;
      delete copy.tps;
      delete copy.streamingTps;
      delete copy.origin;
      draftCalls[entries[i].callId] = copy;
      pruned = true;
    }
  }
  return pruned;
}

function parseStepFallbackKey(callId, cascadeId) {
  if (typeof callId !== 'string' || !callId.includes('#')) return null;
  const hashIdx = callId.lastIndexOf('#');
  if (hashIdx <= 0) return null;
  const idPart = callId.slice(0, hashIdx);
  const stepPart = callId.slice(hashIdx + 1);
  const m = stepPart.match(/^(\d+)(?:@(.+))?$/);
  if (!m) return null;
  if (cascadeId && idPart.toLowerCase() !== String(cascadeId).toLowerCase()) return null;
  return {
    cascadeId: cascadeId ? String(cascadeId) : idPart,
    stepIndex: Number(m[1]),
    variantSuffix: m[2] || null
  };
}

function isStepFallbackCallId(callId, cascadeId) {
  return parseStepFallbackKey(callId, cascadeId) !== null;
}

function extractCallStepNumbers(c, fallbackKey = null) {
  const steps = [];
  if (!c) return steps;
  if (c.stepIndex !== null && c.stepIndex !== undefined && c.stepIndex !== '' && Number.isInteger(Number(c.stepIndex)) && Number(c.stepIndex) >= 0) {
    steps.push(Number(c.stepIndex));
  }
  if (Array.isArray(c.stepIndices)) {
    for (const s of c.stepIndices) {
      if (s !== null && s !== undefined && s !== '' && Number.isInteger(Number(s)) && Number(s) >= 0 && !steps.includes(Number(s))) {
        steps.push(Number(s));
      }
    }
  }
  if (!steps.length) {
    const parsed = parseStepFallbackKey(c.callId || fallbackKey, c.cascadeId);
    if (parsed) steps.push(parsed.stepIndex);
  }
  return steps;
}

function getCallTokenBreakdown(c) {
  if (!c || typeof c !== 'object') return { inp: 0, cacheWrite: 0, cap: 0, out: 0, think: 0, tot: 0 };
  const inp = Number(c.inputTokens ?? c.input_tokens ?? c.input ?? 0) || 0;
  const cacheWrite = Number(
    c.cacheCreationInputTokens
    ?? c.cache_creation_input_tokens
    ?? c.cache_creation_tokens
    ?? c.cacheWriteTokens
    ?? c.cacheWriteInputTokens
    ?? c.cacheWrite
    ?? 0
  ) || 0;
  const cap = Number(c.cacheTokens ?? c.cacheReadTokens ?? c.cache_read_tokens ?? c.cached ?? 0) || 0;
  const out = Number(c.outputTokens ?? c.output_tokens ?? c.output ?? 0) || 0;
  const think = Number(c.thinkingTokens ?? c.thinking_output_tokens ?? c.thinking ?? 0) || 0;
  const computedTot = inp + cacheWrite + cap + out;
  const rawTot = Number(c.totalTokens ?? 0) || 0;
  return { inp, cacheWrite, cap, out, think, tot: computedTot > 0 ? computedTot : rawTot };
}

function isPlaceholderModel(raw) {
  if (!raw || typeof raw !== 'string') return false;
  return /^model_placeholder_/i.test(raw.trim());
}

function getCollectorModelRank(raw) {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s) return 0;
  if (isPlaceholderModel(s)) return 1;
  if (/^gemini-pro-orchestrator$/i.test(s)) return 2;
  if (!normalizeModelId(s)) return 2;
  return 3;
}

function areModelsCompatible(mA, mB) {
  const a = typeof mA === 'string' ? mA.trim() : '';
  const b = typeof mB === 'string' ? mB.trim() : '';
  if (!a || !b || isPlaceholderModel(a) || isPlaceholderModel(b)) return true;
  if (a.toLowerCase() === b.toLowerCase()) return true;
  const normA = normalizeModelId(a);
  const normB = normalizeModelId(b);
  if (normA && normB) return normA === normB;
  return false;
}

function areCallRecordsModelCompatible(recA, recB) {
  if (!recA || !recB) return false;
  if (areModelsCompatible(recA.model, recB.model)) return true;
  const bA = resolveModelUsageBucket(recA);
  const bB = resolveModelUsageBucket(recB);
  if (bA?.isAttributed && bB?.isAttributed) {
    if (bA.variantKey && bB.variantKey && bA.variantKey === bB.variantKey) return true;
    if (bA.modelKey && bB.modelKey && bA.modelKey === bB.modelKey && bA.modelKey !== 'orchestrator') return true;
  }
  const candsA = [recA.modelLabel, recA.modelExactId, recA.model].filter(v => typeof v === 'string' && v.trim() && !isPlaceholderModel(v));
  const candsB = [recB.modelLabel, recB.modelExactId, recB.model].filter(v => typeof v === 'string' && v.trim() && !isPlaceholderModel(v));
  for (const a of candsA) {
    if (/^gemini-pro-orchestrator$/i.test(a.trim())) continue;
    for (const b of candsB) {
      if (/^gemini-pro-orchestrator$/i.test(b.trim())) continue;
      if (areModelsCompatible(a, b)) return true;
    }
  }
  return false;
}

function areLedgerCallTimestampsCompatible(recA, recB) {
  if (!recA || !recB) return false;
  if (recA.dateIsProvisional || recB.dateIsProvisional || recA.dateSource === 'provisional' || recB.dateSource === 'provisional') {
    return true;
  }
  const tsA = extractCallTimeBoundsMs(recA);
  const tsB = extractCallTimeBoundsMs(recB);
  if (tsA.startMs == null || tsB.startMs == null) return true;
  const gapMs = Math.max(tsA.startMs, tsB.startMs) - Math.min(tsA.endMs ?? tsA.startMs, tsB.endMs ?? tsB.startMs);
  return gapMs <= 120000;
}

function pickRicherModel(primaryModel, secondaryModel) {
  const a = typeof primaryModel === 'string' ? primaryModel.trim() : '';
  const b = typeof secondaryModel === 'string' ? secondaryModel.trim() : '';
  if (!a) return b;
  if (!b) return a;
  const rankA = getCollectorModelRank(a);
  const rankB = getCollectorModelRank(b);
  if (rankB > rankA) return b;
  if (rankA > rankB) return a;
  return a;
}

function extractNormalizedDateInfo(e) {
  if (!e || typeof e !== 'object') {
    return { rank: 0, date: null, created_at: null, dateSource: null, dateIsProvisional: true };
  }
  const rawDate = (e.date && /^\d{4}-\d{2}-\d{2}/.test(String(e.date))) ? String(e.date).slice(0, 10) : null;
  const isProv = e.dateIsProvisional === true || e.dateSource === 'provisional';
  if (isProv) {
    return {
      rank: rawDate ? 1 : 0,
      date: rawDate,
      created_at: null,
      dateSource: rawDate ? 'provisional' : null,
      dateIsProvisional: true
    };
  }
  let parsedLocalFromCreated = null;
  if (e.created_at) {
    const dt = new Date(e.created_at);
    if (!Number.isNaN(dt.getTime())) {
      parsedLocalFromCreated = formatLocalDateKey(dt);
    }
  }
  if (e.dateSource === 'transcript' && (rawDate || parsedLocalFromCreated)) {
    return {
      rank: 4,
      date: parsedLocalFromCreated || rawDate,
      created_at: e.created_at ? String(e.created_at) : null,
      dateSource: 'transcript',
      dateIsProvisional: false
    };
  }
  if (parsedLocalFromCreated) {
    return {
      rank: 3,
      date: parsedLocalFromCreated,
      created_at: String(e.created_at),
      dateSource: e.dateSource || 'created_at',
      dateIsProvisional: false
    };
  }
  if (rawDate) {
    return {
      rank: 2,
      date: rawDate,
      created_at: null,
      dateSource: e.dateSource || 'explicit_date',
      dateIsProvisional: false
    };
  }
  return { rank: 0, date: null, created_at: null, dateSource: null, dateIsProvisional: true };
}

function compareCallUsage(uA, uB) {
  if (uA.tot !== uB.tot) return uA.tot - uB.tot;
  return uA.out - uB.out;
}

function extractSourceRevision(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const raw = entry.sourceRevision ?? entry.revision ?? entry.metadataRevision;
  if (raw !== undefined && raw !== null && raw !== '') {
    const num = Number(raw);
    if (Number.isFinite(num)) return num;
  }
  const rawUpdated = entry.updated_at ?? entry.sourceUpdatedAt;
  if (rawUpdated !== undefined && rawUpdated !== null && rawUpdated !== '') {
    const ts = typeof rawUpdated === 'number' ? rawUpdated : Date.parse(String(rawUpdated));
    if (Number.isFinite(ts)) return ts;
  }
  return null;
}

function compareSourceRevision(incRev, baseRev) {
  const a = typeof incRev === 'number' && Number.isFinite(incRev) ? incRev : null;
  const b = typeof baseRev === 'number' && Number.isFinite(baseRev) ? baseRev : null;
  if (a === null && b === null) return 0;
  if (a !== null && b === null) return 1;
  if (a === null && b !== null) return -1;
  if (a === b) return 0;
  return a > b ? 1 : -1;
}

function shouldAdoptSameRankAuthDate(baseEntry, incomingEntry, baseDateInfo, incDateInfo, usageCmp, revCmp, forceIncomingDate = false) {
  const incomingIsStaleStatus = baseEntry.status === 'final' && Boolean(incomingEntry.status) && incomingEntry.status !== 'final';
  if (incomingIsStaleStatus || !incDateInfo.date) return false;
  if (!baseDateInfo.date) return true;
  if (forceIncomingDate) return true;
  if (baseEntry.status !== 'final' && incomingEntry.status === 'final' && usageCmp >= 0 && revCmp >= 0) return true;
  if (revCmp > 0 && usageCmp >= 0) return true;
  if (usageCmp > 0 && revCmp >= 0) return true;
  return false;
}

const CURRENT_ATTRIBUTION_REPAIR_VERSION = 'elv89-v3';
const LIVE_ATTRIBUTION_PROTECT_WINDOW_MS = 180000;

function isLiveProtectedAttributionRecord(rec, nowMs = Date.now()) {
  if (!rec || typeof rec !== 'object') return false;
  if (rec.accountAttributionConfidence !== 'live_confirmed_account') return false;
  if (!isValidAccountScopeKey(rec.accountScopeKey)) return false;
  const rawUpdatedAt = typeof rec.updatedAt === 'number'
    ? rec.updatedAt
    : (rec.updatedAt ? Date.parse(rec.updatedAt) : NaN);
  const obsMs = Number(rec.liveObservedAtMs) || rawUpdatedAt || Number(rec.timestamp);
  return Number.isFinite(obsMs) && (nowMs - obsMs) >= 0 && (nowMs - obsMs) < LIVE_ATTRIBUTION_PROTECT_WINDOW_MS;
}

function sanitizeBackupSuffix(rawSuffix) {
  if (rawSuffix === null || rawSuffix === undefined) return '';
  return String(rawSuffix).trim().replace(/[^A-Za-z0-9._-]/g, '');
}

function mergeSameCallRecords(baseEntry, incomingEntry, canonicalKey, explicitStep = null, preferIncomingModel = false, preferIncomingDate = false) {
  const uBase = getCallTokenBreakdown(baseEntry);
  const uInc = getCallTokenBreakdown(incomingEntry);
  const incMissingCacheWrite = uInc.cacheWrite === 0 && uBase.cacheWrite > 0
    && incomingEntry.cacheCreationInputTokens == null
    && incomingEntry.cache_creation_input_tokens == null
    && incomingEntry.cache_creation_tokens == null
    && incomingEntry.cacheWriteTokens == null;
  const uIncEff = incMissingCacheWrite
    ? { ...uInc, cacheWrite: uBase.cacheWrite, tot: uInc.tot + uBase.cacheWrite }
    : uInc;
  const baseRev = extractSourceRevision(baseEntry);
  const incRev = extractSourceRevision(incomingEntry);
  const usageCmp = compareCallUsage(uIncEff, uBase);
  const revCmp = compareSourceRevision(incRev, baseRev);
  const incomingIsStaleStatus = baseEntry.status === 'final' && Boolean(incomingEntry.status) && incomingEntry.status !== 'final';
  const takeIncUsage = !incomingIsStaleStatus && (usageCmp > 0 || (usageCmp === 0 && revCmp > 0));

  const inp = takeIncUsage ? uIncEff.inp : uBase.inp;
  const cacheWrite = takeIncUsage
    ? (uIncEff.cacheWrite > 0 ? uIncEff.cacheWrite : uBase.cacheWrite)
    : (uBase.cacheWrite > 0 ? uBase.cacheWrite : uIncEff.cacheWrite);
  const cap = takeIncUsage ? uIncEff.cap : uBase.cap;
  const out = takeIncUsage ? uIncEff.out : uBase.out;
  const think = takeIncUsage ? (uIncEff.out < uBase.out ? Math.min(uIncEff.out, uIncEff.think) : Math.max(uBase.think, uIncEff.think)) : uBase.think;
  const tot = takeIncUsage ? Math.max(uIncEff.tot, inp + cacheWrite + cap + out) : Math.max(uBase.tot, inp + cacheWrite + cap + out);

  const mergedModel = preferIncomingModel && !incomingIsStaleStatus
    ? pickRicherModel(incomingEntry.model, baseEntry.model)
    : pickRicherModel(baseEntry.model, incomingEntry.model);

  const resolvedStep = explicitStep
    ?? baseEntry.stepIndex
    ?? incomingEntry.stepIndex
    ?? extractCallStepNumbers(baseEntry)[0]
    ?? extractCallStepNumbers(incomingEntry)[0]
    ?? null;

  const resolvedCascadeId = baseEntry.cascadeId
    || incomingEntry.cascadeId
    || parseStepFallbackKey(baseEntry.callId, null)?.cascadeId
    || parseStepFallbackKey(incomingEntry.callId, null)?.cascadeId
    || undefined;

  const baseDateInfo = extractNormalizedDateInfo(baseEntry);
  const incDateInfo = extractNormalizedDateInfo(incomingEntry);
  const adoptSameRankDate = incDateInfo.rank >= 2 &&
    incDateInfo.rank === baseDateInfo.rank &&
    shouldAdoptSameRankAuthDate(baseEntry, incomingEntry, baseDateInfo, incDateInfo, usageCmp, revCmp, preferIncomingDate);
  let chosenDateInfo;
  if (incDateInfo.rank > baseDateInfo.rank) {
    chosenDateInfo = incDateInfo;
  } else if (baseDateInfo.rank > incDateInfo.rank) {
    chosenDateInfo = baseDateInfo;
  } else if (adoptSameRankDate) {
    chosenDateInfo = incDateInfo;
  } else if (incDateInfo.rank === 1 && baseDateInfo.date && incDateInfo.date) {
    chosenDateInfo = baseDateInfo.date <= incDateInfo.date ? baseDateInfo : incDateInfo;
  } else {
    chosenDateInfo = baseDateInfo.date ? baseDateInfo : incDateInfo;
  }

  const mergedStatus = (baseEntry.status === 'final' || incomingEntry.status === 'final')
    ? 'final'
    : (incomingEntry.status || baseEntry.status || 'final');
  const mergedRev = !incomingIsStaleStatus && revCmp >= 0 ? (incRev ?? baseRev) : baseRev;

  // 保护已有测速指标与精确模型元数据不被无测速的后续校准覆盖
  const preservedExactId = incomingEntry.modelExactId || baseEntry.modelExactId;
  const preservedLabel = incomingEntry.modelLabel || baseEntry.modelLabel;
  const preservedEffort = incomingEntry.effort || baseEntry.effort;
  const preservedRequestedModel = preferIncomingModel && !incomingIsStaleStatus
    ? pickRicherModel(incomingEntry.requestedModel, baseEntry.requestedModel)
    : pickRicherModel(baseEntry.requestedModel, incomingEntry.requestedModel);
  const preservedRequestedRaw = baseEntry.requestedModelRaw || incomingEntry.requestedModelRaw;
  const keepSpeed = (!hasSpeedMetrics(baseEntry) && hasSpeedMetrics(incomingEntry) && isValidSpeedSample(incomingEntry))
    ? {
      ...(incomingEntry.ttftSec != null ? { ttftSec: incomingEntry.ttftSec } : {}),
      ...(incomingEntry.streamingSec != null ? { streamingSec: incomingEntry.streamingSec } : {}),
      ...(incomingEntry.durationSec != null ? { durationSec: incomingEntry.durationSec } : {}),
      ...(incomingEntry.tps != null ? { tps: incomingEntry.tps } : {}),
      ...(incomingEntry.origin ? { origin: incomingEntry.origin } : {})
    }
    : (hasSpeedMetrics(baseEntry)
      ? {
        ...(baseEntry.ttftSec != null ? { ttftSec: baseEntry.ttftSec } : {}),
        ...(baseEntry.streamingSec != null ? { streamingSec: baseEntry.streamingSec } : {}),
        ...(baseEntry.durationSec != null ? { durationSec: baseEntry.durationSec } : {}),
        ...(baseEntry.tps != null ? { tps: baseEntry.tps } : {}),
        ...(baseEntry.origin ? { origin: baseEntry.origin } : {})
      }
      : {});

  // 保留账号归属元数据，避免后续无账号扫描富化抹除已确认的账号归属
  const attributionMerged = mergeAccountAttributionFields(baseEntry, incomingEntry);

  const merged = {
    ...baseEntry,
    ...(!incomingIsStaleStatus && takeIncUsage ? incomingEntry : {}),
    ...(chosenDateInfo === incDateInfo && incomingEntry.timestamp !== undefined ? { timestamp: incomingEntry.timestamp } : {}),
    callId: canonicalKey,
    source: baseEntry.source || incomingEntry.source || 'desktop',
    ...(resolvedCascadeId ? { cascadeId: resolvedCascadeId } : {}),
    stepIndex: resolvedStep,
    ...(preservedRequestedModel ? { requestedModel: preservedRequestedModel } : {}),
    ...(preservedRequestedRaw ? { requestedModelRaw: preservedRequestedRaw } : {}),
    model: mergedModel,
    ...(preservedExactId ? { modelExactId: preservedExactId } : {}),
    ...(preservedLabel ? { modelLabel: preservedLabel } : {}),
    ...(preservedEffort ? { effort: preservedEffort } : {}),
    inputTokens: inp,
    ...(cacheWrite > 0 ? { cacheCreationInputTokens: cacheWrite } : {}),
    cacheTokens: cap,
    cacheReadTokens: cap,
    outputTokens: out,
    thinkingTokens: think,
    totalTokens: tot,
    status: mergedStatus,
    date: chosenDateInfo.date,
    created_at: chosenDateInfo.created_at,
    ...(chosenDateInfo.dateSource ? { dateSource: chosenDateInfo.dateSource } : {}),
    dateIsProvisional: Boolean(chosenDateInfo.dateIsProvisional),
    ...(mergedRev !== null ? { sourceRevision: mergedRev } : {}),
    ...keepSpeed,
    ...attributionMerged,
    updatedAt: Date.now()
  };
  if (
    incomingEntry.attributionRepairVersion === CURRENT_ATTRIBUTION_REPAIR_VERSION &&
    attributionMerged.accountScopeKey &&
    attributionMerged.accountScopeKey === incomingEntry.accountScopeKey &&
    attributionMerged.accountAttributionConfidence !== 'live_confirmed_account'
  ) {
    merged.attributionRepairVersion = CURRENT_ATTRIBUTION_REPAIR_VERSION;
  }
  if (!attributionMerged.accountScopeKey) {
    delete merged.accountScopeKey;
  }
  if (!attributionMerged.accountAttributionEvidence) {
    delete merged.accountAttributionEvidence;
  }
  if (!attributionMerged.unattributedReason) {
    delete merged.unattributedReason;
  }
  if (!chosenDateInfo.dateSource) {
    delete merged.dateSource;
  }
  if (mergedRev === null) {
    delete merged.sourceRevision;
  }

  const costCalc = calculateRequestApiCost(merged);
  if (costCalc.isPriced) {
    merged.modelKey = costCalc.modelKey;
    merged.isPriced = true;
    merged.costUSD = costCalc.costUSD ?? 0;
  } else {
    merged.modelKey = costCalc.modelKey || normalizeModelId(merged.model) || null;
    merged.isPriced = false;
    merged.costUSD = 0;
  }
  merged.isEstimated = Boolean(baseEntry.isEstimated && incomingEntry.isEstimated);
  return merged;
}

// 判定跨键单候选 (real, syn) 是否有充分证据确认为同一调用：已完成的非零真实记录不要接受跨键异构 ID 的用量改写
function isConfirmableSingleStepMatch(real, syn) {
  if (!real || !syn) return false;
  if (!areCallRecordsModelCompatible(real, syn)) return false;
  const uReal = getCallTokenBreakdown(real);
  const uSyn = getCallTokenBreakdown(syn);
  const cwCompatible = uReal.cacheWrite === uSyn.cacheWrite || uReal.cacheWrite === 0 || uSyn.cacheWrite === 0;
  if (uReal.inp === uSyn.inp && uReal.cap === uSyn.cap && uReal.out === uSyn.out && cwCompatible) {
    return true;
  }
  if (real.status === 'streaming' || uReal.tot === 0) {
    return true;
  }
  if ((syn.status === 'streaming' || uSyn.tot === 0) && compareCallUsage(uSyn, uReal) <= 0) {
    return true;
  }
  return false;
}

function callSemanticSignature(c) {
  if (!c || typeof c !== 'object') return '';
  const u = getCallTokenBreakdown(c);
  const rev = extractSourceRevision(c);
  return [
    String(c.callId || ''),
    String(c.source || 'desktop'),
    String(c.cascadeId || ''),
    c.stepIndex ?? '',
    String(c.requestedModel || ''),
    String(c.model || ''),
    String(c.modelKey || ''),
    String(c.modelExactId || ''),
    String(c.status || ''),
    Boolean(c.isEstimated),
    Boolean(c.isPriced),
    Number(c.costUSD || 0),
    u.inp,
    u.cacheWrite,
    u.cap,
    u.out,
    u.think,
    u.tot,
    c.durationSec ?? '',
    c.tps ?? '',
    String(c.date || ''),
    String(c.created_at || ''),
    String(c.dateSource || ''),
    Boolean(c.dateIsProvisional),
    rev ?? '',
    String(c.accountScopeKey || ''),
    String(c.accountAttributionConfidence || ''),
    String(c.unattributedReason || '')
  ].join('|');
}

function hasCallsMapChanged(beforeCalls = {}, afterCalls = {}) {
  const bKeys = Object.keys(beforeCalls);
  const aKeys = Object.keys(afterCalls);
  if (bKeys.length !== aKeys.length) return true;
  for (const k of aKeys) {
    if (!Object.prototype.hasOwnProperty.call(beforeCalls, k)) return true;
    if (callSemanticSignature(beforeCalls[k]) !== callSemanticSignature(afterCalls[k])) return true;
  }
  return false;
}

function reconcileConfirmableDuplicateStepCalls(callsObj) {
  if (!callsObj || typeof callsObj !== 'object') return false;
  const synItems = [];
  const realItems = [];

  for (const [key, entry] of Object.entries(callsObj)) {
    if (!entry || typeof entry !== 'object') continue;
    const parsedKey = parseStepFallbackKey(key, entry.cascadeId);
    if (parsedKey) {
      synItems.push({
        synKey: key,
        syn: entry,
        synSrc: entry.source || 'desktop',
        synCid: parsedKey.cascadeId.toLowerCase(),
        synStep: parsedKey.stepIndex,
        synVariantSuffix: parsedKey.variantSuffix || null
      });
    } else {
      realItems.push({ realKey: key, real: entry });
    }
  }

  if (!synItems.length || !realItems.length) return false;

  // 按 (source, cascadeId) 建立局部哈希索引，将 O(syn * real) 降至线性 O(syn + real)
  const synCidSet = new Set();
  const synCountByStep = new Map();
  for (let i = 0; i < synItems.length; i++) {
    synCidSet.add(`${synItems[i].synSrc}\0${synItems[i].synCid}`);
    const stepKey = `${synItems[i].synSrc}\0${synItems[i].synCid}\0${synItems[i].synStep}`;
    synCountByStep.set(stepKey, (synCountByStep.get(stepKey) || 0) + 1);
  }
  const ruleAIndex = new Map();
  const ruleBIndex = new Map();
  for (let i = 0; i < realItems.length; i++) {
    const item = realItems[i];
    const { realKey, real } = item;
    const src = real.source || 'desktop';
    const cid = String(real.cascadeId || '').toLowerCase();
    const srcCid = `${src}\0${cid}`;
    if (!synCidSet.has(srcCid)) continue;
    const stepNums = extractCallStepNumbers(real, realKey);
    if (stepNums.length > 0) {
      for (let j = 0; j < stepNums.length; j++) {
        const aKey = `${srcCid}\0${stepNums[j]}`;
        let list = ruleAIndex.get(aKey);
        if (!list) { list = []; ruleAIndex.set(aKey, list); }
        list.push(item);
      }
    } else {
      const uReal = getCallTokenBreakdown(real);
      const bKey = `${srcCid}\0${uReal.inp}:${uReal.cap}:${uReal.out}`;
      let list = ruleBIndex.get(bKey);
      if (!list) { list = []; ruleBIndex.set(bKey, list); }
      list.push(item);
    }
  }

  let reconciled = false;
  const usedRealKeys = new Set();
  const unmatchedSyn = [];

  // Rule A: 同 (source, cascadeId) 下显式包含相同 stepIndex 且模型兼容的真实 responseId 记录，或唯一精确 Token 三元组一致且时间兼容的记录
  for (const sItem of synItems) {
    const { synKey, syn, synSrc, synCid, synStep, synVariantSuffix } = sItem;
    const stepKey = `${synSrc}\0${synCid}\0${synStep}`;
    const hasMultiSynOnStep = (synCountByStep.get(stepKey) || 0) > 1 || Boolean(synVariantSuffix);
    const indexedA = ruleAIndex.get(stepKey);
    const availableReal = indexedA ? indexedA.filter(({ realKey }) => !usedRealKeys.has(realKey) && Boolean(callsObj[realKey])) : [];
    const cands = availableReal.filter(({ real }) => areCallRecordsModelCompatible(real, syn));

    let matchedRealKey = null;
    if (!hasMultiSynOnStep && cands.length === 1) {
      if (isConfirmableSingleStepMatch(cands[0].real, syn) && areLedgerCallTimestampsCompatible(cands[0].real, syn)) {
        matchedRealKey = cands[0].realKey;
      }
    } else if (cands.length >= 1) {
      const uSyn = getCallTokenBreakdown(syn);
      if (uSyn.inp + uSyn.cap + uSyn.out > 0) {
        const exactCands = cands.filter(({ real }) => {
          const uReal = getCallTokenBreakdown(real);
          return uReal.inp === uSyn.inp
            && uReal.cap === uSyn.cap
            && uReal.out === uSyn.out
            && areLedgerCallTimestampsCompatible(real, syn);
        });
        if (exactCands.length === 1) {
          matchedRealKey = exactCands[0].realKey;
        }
      }
    }

    // 跨历史版本路由名称变更导致的精确三元组同 step 双记消解（如 Orchestrator Carbon M667 vs gemini-pro-orchestrator、或 vertex/cli 历史同 step 双键）
    if (!matchedRealKey && availableReal.length > 0) {
      const uSyn = getCallTokenBreakdown(syn);
      if (uSyn.inp + uSyn.cap + uSyn.out > 0) {
        const exactTripletCands = availableReal.filter(({ real }) => {
          const uReal = getCallTokenBreakdown(real);
          return uReal.inp === uSyn.inp
            && uReal.cap === uSyn.cap
            && uReal.out === uSyn.out
            && areLedgerCallTimestampsCompatible(real, syn);
        });
        if (exactTripletCands.length === 1) {
          matchedRealKey = exactTripletCands[0].realKey;
        }
      }
    }

    if (matchedRealKey && callsObj[matchedRealKey]) {
      callsObj[matchedRealKey] = mergeSameCallRecords(callsObj[matchedRealKey], syn, matchedRealKey, synStep, false);
      delete callsObj[synKey];
      usedRealKeys.add(matchedRealKey);
      reconciled = true;
    } else {
      unmatchedSyn.push(sItem);
    }
  }

  // Rule B: 遗留 stepIndex == null 的真实记录，按唯一非零 (source, cascadeId, inp, cap, out) + 兼容模型 1-to-1 消重
  if (unmatchedSyn.length) {
    const synByUsage = new Map();
    for (const sItem of unmatchedSyn) {
      const uSyn = getCallTokenBreakdown(sItem.syn);
      if (uSyn.inp + uSyn.cap + uSyn.out <= 0) continue;
      const uKey = `${sItem.synSrc}:${sItem.synCid}:${uSyn.inp}:${uSyn.cap}:${uSyn.out}`;
      let list = synByUsage.get(uKey);
      if (!list) { list = []; synByUsage.set(uKey, list); }
      list.push(sItem);
    }

    for (const [, synGroup] of synByUsage.entries()) {
      if (synGroup.length !== 1) continue;
      const { synKey, syn, synSrc, synCid, synStep } = synGroup[0];
      const uSyn = getCallTokenBreakdown(syn);
      const indexedB = ruleBIndex.get(`${synSrc}\0${synCid}\0${uSyn.inp}:${uSyn.cap}:${uSyn.out}`);
      const cands = indexedB ? indexedB.filter(({ realKey, real }) => {
        if (usedRealKeys.has(realKey) || !callsObj[realKey]) return false;
        return areModelsCompatible(real.model, syn.model);
      }) : [];

      if (cands.length === 1) {
        const matchedRealKey = cands[0].realKey;
        callsObj[matchedRealKey] = mergeSameCallRecords(callsObj[matchedRealKey], syn, matchedRealKey, synStep, false);
        delete callsObj[synKey];
        usedRealKeys.add(matchedRealKey);
        reconciled = true;
      }
    }
  }

  return reconciled;
}

const SCOPE_KEY_REGEX = /^acct_[0-9a-f]{16}$/i;

function isValidAccountScopeKey(val) {
  return typeof val === 'string' && SCOPE_KEY_REGEX.test(val.trim());
}

function getAccountAttributionRank(conf) {
  switch (String(conf || '')) {
    case 'explicit_account_email':
    case 'keepalive_bound':
      return 4;
    case 'session_window_verified':
      return 3;
    case 'repaired_session_window':
    case 'live_confirmed_account':
      return 2;
    case 'unattributed':
    default:
      return 0;
  }
}

function parseTimestampToMs(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return null;
    return raw < 1e11 ? Math.round(raw * 1000) : Math.round(raw);
  }
  const str = String(raw).trim();
  if (!str) return null;
  // 纯日期 YYYY-MM-DD 缺少精确时刻，不得视为请求精确时间窗边界
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return null;
  if (/^\d+(\.\d+)?$/.test(str)) {
    const num = Number(str);
    if (!Number.isFinite(num) || num <= 0) return null;
    return num < 1e11 ? Math.round(num * 1000) : Math.round(num);
  }
  const parsed = Date.parse(str);
  return (Number.isFinite(parsed) && parsed > 0) ? parsed : null;
}

function extractCallTimeBoundsMs(call) {
  if (!call || typeof call !== 'object') return { startMs: null, endMs: null };
  // 临时轮询时间戳 (dateIsProvisional / dateSource === 'provisional') 是点开旧会话时填入的浏览时刻 Date.now，不可当作请求真实发生时间
  const isProvisional = Boolean(call.dateIsProvisional || call.dateSource === 'provisional');
  const allowRawTimestamp = !isProvisional;
  const liveObsMs = call.liveRealtimeConfirmed === true ? parseTimestampToMs(call.liveObservedAtMs) : null;
  const startCand = parseTimestampToMs(call.requestStartMs)
    ?? parseTimestampToMs(call.startTimeMs)
    ?? parseTimestampToMs(call.startTime)
    ?? parseTimestampToMs(call.startedAt)
    ?? parseTimestampToMs(call.created_at)
    ?? parseTimestampToMs(call.createdAt)
    ?? (allowRawTimestamp ? parseTimestampToMs(call.timestamp) : null)
    ?? liveObsMs;
  const endCand = parseTimestampToMs(call.requestEndMs)
    ?? parseTimestampToMs(call.endTimeMs)
    ?? parseTimestampToMs(call.endTime)
    ?? parseTimestampToMs(call.completedAt)
    ?? (allowRawTimestamp ? parseTimestampToMs(call.timestamp) : null)
    ?? parseTimestampToMs(call.created_at)
    ?? liveObsMs
    ?? startCand;
  if (startCand == null && endCand == null) return { startMs: null, endMs: null };
  const s = startCand ?? endCand;
  const e = endCand ?? startCand;
  return { startMs: Math.min(s, e), endMs: Math.max(s, e) };
}

function mergeAccountAttributionFields(baseEntry = {}, incomingEntry = {}) {
  const bScope = isValidAccountScopeKey(baseEntry.accountScopeKey) && baseEntry.accountAttributionConfidence !== 'unattributed'
    ? baseEntry.accountScopeKey.trim()
    : null;
  const iScope = isValidAccountScopeKey(incomingEntry.accountScopeKey) && incomingEntry.accountAttributionConfidence !== 'unattributed'
    ? incomingEntry.accountScopeKey.trim()
    : null;
  const bRank = bScope ? Math.max(1, getAccountAttributionRank(baseEntry.accountAttributionConfidence)) : 0;
  const iRank = iScope ? Math.max(1, getAccountAttributionRank(incomingEntry.accountAttributionConfidence)) : 0;

  if (bScope && iScope) {
    if (bScope === iScope) {
      const winner = iRank >= bRank ? incomingEntry : baseEntry;
      return {
        accountScopeKey: bScope,
        accountAttributionConfidence: winner.accountAttributionConfidence || baseEntry.accountAttributionConfidence || incomingEntry.accountAttributionConfidence || 'live_confirmed_account',
        accountAttributionEvidence: winner.accountAttributionEvidence || baseEntry.accountAttributionEvidence || incomingEntry.accountAttributionEvidence || null,
        unattributedReason: null
      };
    }
    if (iRank > bRank) {
      return {
        accountScopeKey: iScope,
        accountAttributionConfidence: incomingEntry.accountAttributionConfidence,
        accountAttributionEvidence: incomingEntry.accountAttributionEvidence || null,
        unattributedReason: null
      };
    }
    if (bRank > iRank) {
      return {
        accountScopeKey: bScope,
        accountAttributionConfidence: baseEntry.accountAttributionConfidence,
        accountAttributionEvidence: baseEntry.accountAttributionEvidence || null,
        unattributedReason: null
      };
    }
    // 同一置信度指向不同账号时拒绝猜测，降级未归属冲突
    return {
      accountScopeKey: null,
      accountAttributionConfidence: 'unattributed',
      accountAttributionEvidence: null,
      unattributedReason: 'account_conflict'
    };
  }

  if (bScope && !iScope) {
    const baseIsHardBound = baseEntry.accountAttributionConfidence === 'explicit_account_email'
      || baseEntry.accountAttributionConfidence === 'keepalive_bound';
    if (!baseIsHardBound && incomingEntry.forceUnattributed && incomingEntry.unattributedReason) {
      return {
        accountScopeKey: null,
        accountAttributionConfidence: 'unattributed',
        accountAttributionEvidence: null,
        unattributedReason: incomingEntry.unattributedReason
      };
    }
    return {
      accountScopeKey: bScope,
      accountAttributionConfidence: baseEntry.accountAttributionConfidence || 'live_confirmed_account',
      accountAttributionEvidence: baseEntry.accountAttributionEvidence || null,
      unattributedReason: null
    };
  }

  if (!bScope && iScope) {
    return {
      accountScopeKey: iScope,
      accountAttributionConfidence: incomingEntry.accountAttributionConfidence || 'live_confirmed_account',
      accountAttributionEvidence: incomingEntry.accountAttributionEvidence || null,
      unattributedReason: null
    };
  }

  return {
    accountScopeKey: null,
    accountAttributionConfidence: 'unattributed',
    accountAttributionEvidence: incomingEntry.accountAttributionEvidence || baseEntry.accountAttributionEvidence || null,
    unattributedReason: incomingEntry.unattributedReason || baseEntry.unattributedReason || null
  };
}

function matchTimestampAgainstSessions(startMs, endMs, source, accountSessions = [], matchOpts = {}) {
  const normSource = String(source || 'desktop').toLowerCase();
  if (normSource === 'ide') {
    return { accountScopeKey: null, confidence: 'unattributed', unattributedReason: 'unverified_source_ide' };
  }
  const normStartMs = parseCollPosMs(startMs);
  if (normStartMs === null) {
    return { accountScopeKey: null, confidence: 'unattributed', unattributedReason: 'missing_request_timestamp' };
  }
  const normEndMs = parseCollPosMs(endMs);
  const effEndMs = normEndMs !== null ? normEndMs : normStartMs;
  const rStart = Math.min(normStartMs, effEndMs);
  const rEnd = Math.max(normStartMs, effEndMs);
  const sessions = Array.isArray(accountSessions)
    ? accountSessions
      .map(s => {
        if (!s || !s.email) return null;
        const sStart = parseCollPosMs(s.startAtMs);
        if (sStart === null) return null;
        return {
          ...s,
          _normStartAtMs: sStart,
          _normLastVerifiedAtMs: parseCollPosMs(s.lastVerifiedAtMs),
          _normEndAtMs: parseCollPosMs(s.endAtMs)
        };
      })
      .filter(Boolean)
    : [];
  if (!sessions.length) {
    return { accountScopeKey: null, confidence: 'unattributed', unattributedReason: 'before_account_tracking' };
  }

  const openVerifiedMs = parseCollPosMs(matchOpts.openSessionVerifiedUntilMs) || 0;
  const openEmailNorm = typeof matchOpts.openSessionEmail === 'string'
    ? matchOpts.openSessionEmail.trim().toLowerCase()
    : '';

  const getSessionWinEnd = (s) => {
    const sStart = s._normStartAtMs;
    const sLast = s._normLastVerifiedAtMs !== null ? s._normLastVerifiedAtMs : sStart;
    if (s._normEndAtMs !== null) return s._normEndAtMs + 5000;
    const isMatchedOpen = openVerifiedMs > 0 && (!openEmailNorm || String(s.email).trim().toLowerCase() === openEmailNorm);
    const effLast = isMatchedOpen ? Math.max(sLast, sStart, openVerifiedMs) : Math.max(sLast, sStart);
    return effLast + 180000;
  };

  let earliestStart = Infinity;
  const matching = [];
  for (const s of sessions) {
    const sStart = s._normStartAtMs;
    if (sStart < earliestStart) earliestStart = sStart;
    const winStart = sStart - 5000;
    const winEnd = getSessionWinEnd(s);
    if (rStart >= winStart && rEnd <= winEnd) {
      matching.push(s);
    }
  }
  if (matching.length > 0) {
    const distinct = new Set(matching.map(m => String(m.email).trim().toLowerCase()));
    if (distinct.size === 1) {
      const m = matching[0];
      return {
        accountScopeKey: isValidAccountScopeKey(m.accountScopeKey) ? m.accountScopeKey.trim().toLowerCase() : buildAccountScopeKey(m.email),
        confidence: 'session_window_verified',
        evidence: m.evidence || 'host_user_status_window'
      };
    }
    return { accountScopeKey: null, confidence: 'unattributed', unattributedReason: 'cross_switch_boundary' };
  }
  const touched = sessions.filter(s => {
    const sStart = s._normStartAtMs;
    const winStart = sStart - 5000;
    const winEnd = getSessionWinEnd(s);
    return rEnd >= winStart && rStart <= winEnd;
  });
  if (touched.length > 0) {
    return { accountScopeKey: null, confidence: 'unattributed', unattributedReason: 'cross_switch_boundary' };
  }
  if (rEnd < earliestStart - 5000) {
    return { accountScopeKey: null, confidence: 'unattributed', unattributedReason: 'before_account_tracking' };
  }
  return { accountScopeKey: null, confidence: 'unattributed', unattributedReason: 'outside_verified_window' };
}

function resolveCallAccountAttribution(call, options = {}, existing = null) {
  if (call.accountAttributionConfidence === 'unattributed' && !call.accountEmail) {
    return {
      accountScopeKey: null,
      accountAttributionConfidence: 'unattributed',
      unattributedReason: call.unattributedReason || 'explicit_unattributed',
      forceUnattributed: Boolean(call.forceUnattributed)
    };
  }
  const explicitEmail = (typeof call.accountEmail === 'string' && call.accountEmail.includes('@'))
    ? call.accountEmail.trim().toLowerCase()
    : '';
  const explicitScope = isValidAccountScopeKey(call.accountScopeKey) ? call.accountScopeKey.trim() : null;
  const isHardBound = Boolean(explicitEmail || (explicitScope && (call.isKeepalive || call.accountAttributionConfidence === 'explicit_account_email' || call.accountAttributionConfidence === 'keepalive_bound')));
  if (isHardBound || (explicitScope && !Array.isArray(options.accountSessions))) {
    return {
      accountScopeKey: explicitScope || buildAccountScopeKey(explicitEmail),
      accountAttributionConfidence: call.accountAttributionConfidence || (call.isKeepalive ? 'keepalive_bound' : 'explicit_account_email'),
      accountAttributionEvidence: call.accountAttributionEvidence || (explicitEmail ? 'call_account_email' : 'call_account_scope_key'),
      unattributedReason: null
    };
  }

  const callSource = String(call.source || existing?.source || 'desktop').toLowerCase();
  if (Array.isArray(options.accountSessions)) {
    if (callSource === 'ide') {
      return {
        accountScopeKey: null,
        accountAttributionConfidence: 'unattributed',
        unattributedReason: 'unverified_source_ide',
        forceUnattributed: true
      };
    }
    // 优先采用非临时的权威请求时间戳（若入参为点开旧会话产生的 provisional 浏览记录，必须使用账本已有 existing 的权威时间）
    const callBounds = extractCallTimeBoundsMs(call);
    const existBounds = existing ? extractCallTimeBoundsMs(existing) : { startMs: null, endMs: null };
    const authBounds = callBounds.startMs != null ? callBounds : existBounds;
    const hasExactTs = authBounds.startMs != null;

    if (hasExactTs && options.accountSessions.length > 0) {
      const liveAcct = options.liveConfirmedAccount;
      const m = matchTimestampAgainstSessions(authBounds.startMs, authBounds.endMs, callSource, options.accountSessions, {
        openSessionEmail: liveAcct?.email || null,
        openSessionVerifiedUntilMs: liveAcct?.verifiedAtMs || null
      });
      if (m.accountScopeKey) {
        return {
          accountScopeKey: m.accountScopeKey,
          accountAttributionConfidence: m.confidence,
          accountAttributionEvidence: m.evidence || 'host_user_status_window',
          unattributedReason: null
        };
      }
      return {
        accountScopeKey: null,
        accountAttributionConfidence: 'unattributed',
        unattributedReason: m.unattributedReason || 'outside_verified_window',
        forceUnattributed: true
      };
    }

    if (hasExactTs && options.accountSessions.length === 0) {
      return {
        accountScopeKey: null,
        accountAttributionConfidence: 'unattributed',
        unattributedReason: 'before_account_tracking',
        forceUnattributed: true
      };
    }

    // 尚无 transcript 精确时间时：仅对前端明确确认为“会话水合后实时新产生/流式刚结束”的本机请求归入当前已验证活跃账号；
    // 点开历史旧会话首次水合出来的旧步骤不要按当前登录账号猜测归属！
    const liveAcct = options.liveConfirmedAccount;
    const isOfflineScan = Boolean(options.trustTranscriptDate || call.fromTranscriptScan);
    if (!hasExactTs && !isOfflineScan && call.liveRealtimeConfirmed === true && callSource === 'desktop' && liveAcct && typeof liveAcct.email === 'string' && liveAcct.email.includes('@')) {
      const nowMs = Date.now();
      const verifiedAt = Number(liveAcct.verifiedAtMs) || nowMs;
      if (nowMs <= verifiedAt + 180000) {
        return {
          accountScopeKey: buildAccountScopeKey(liveAcct.email),
          accountAttributionConfidence: 'live_confirmed_account',
          accountAttributionEvidence: 'live_ipc_confirmed_account',
          unattributedReason: null
        };
      }
    }

    // 若既无精确时间也非实时确认新请求，保持现有有效归属或暂列未归属（等待 transcript 权威时间落盘裁决）
    if (existing && isValidAccountScopeKey(existing.accountScopeKey) && existing.accountAttributionConfidence !== 'unattributed') {
      return {
        accountScopeKey: existing.accountScopeKey.trim(),
        accountAttributionConfidence: existing.accountAttributionConfidence,
        accountAttributionEvidence: existing.accountAttributionEvidence || null,
        unattributedReason: null
      };
    }

    return {
      accountScopeKey: null,
      accountAttributionConfidence: 'unattributed',
      unattributedReason: 'pending_authoritative_timestamp'
    };
  }

  // 未提供 accountSessions 时：历史离线扫描不要按当前账号强行归属；保留测试或明确传参兼容性
  if (options.trustTranscriptDate || call.fromTranscriptScan) {
    return {
      accountScopeKey: null,
      accountAttributionConfidence: 'unattributed',
      unattributedReason: 'history_scan_without_sessions'
    };
  }

  const fallbackEmail = (typeof options.confirmedAccountEmail === 'string' && options.confirmedAccountEmail.includes('@'))
    ? options.confirmedAccountEmail.trim().toLowerCase()
    : '';
  const fallbackScope = fallbackEmail
    ? buildAccountScopeKey(fallbackEmail)
    : (isValidAccountScopeKey(options.accountScopeKey) ? options.accountScopeKey.trim() : null);

  if (fallbackScope) {
    return {
      accountScopeKey: fallbackScope,
      accountAttributionConfidence: options.accountAttributionConfidence || 'live_confirmed_account',
      accountAttributionEvidence: options.accountAttributionEvidence || 'confirmed_account_email_option',
      unattributedReason: null
    };
  }

  return {
    accountScopeKey: null,
    accountAttributionConfidence: 'unattributed',
    unattributedReason: 'missing_account_context'
  };
}

function buildRecordModelCallsLockedExecutor(newCalls = [], options = {}) {
  const targetDir = typeof options === 'string' ? options : (options.ledgerPath || options.agDir || options.targetDir);
  const fsOpt = (options && typeof options === 'object' && options.fs) ? { fs: options.fs } : undefined;
  const resolvedLedgerPath = path.resolve(getPricingLedgerPath(targetDir));

  const executeLocked = () => {
    const ledgerCacheKey = normalizeLedgerKey(resolvedLedgerPath);

    // 中大型账本 (>= 256KB) 或已启用 SQLite 时走 O(1) 点查与点写热路径：
    // 仅从 SQLite 索引拉取本批涉及的旧记录执行合并，避免大账本全量流式读写与整片重写。
    let useSqliteHotPath = false;
    let sqliteBeforeKeys = null;
    let ledger = null;
    if (!fsOpt && !isFsMonkeyPatched() && !options?.disableSqlite) {
      const mig = ensureSqliteLedgerMigratedSync(resolvedLedgerPath, {
        minBytes: SQLITE_LEDGER_AUTO_MIGRATE_BYTES,
        force: Boolean(options?.useSqlite)
      });
      if (mig.ok) {
        const lookupKeys = [];
        const lookupResponseIds = [];
        const lookupCascadeStepPairs = [];
        for (const call of newCalls) {
          if (!call || !call.callId) continue;
          if (!options.allowSynthetic && isSyntheticCall(call.callId, call)) continue;
          const k = String(call.callId);
          lookupKeys.push(k);
          if (call.responseId) lookupResponseIds.push(String(call.responseId).trim());
          const fb = parseStepFallbackKey(k, call.cascadeId);
          const cidRaw = call.cascadeId || fb?.cascadeId;
          const stepIdx = Number.isInteger(Number(call.stepIndex))
            ? Number(call.stepIndex)
            : (fb && Number.isInteger(fb.stepIndex) ? fb.stepIndex : null);
          if (cidRaw && stepIdx !== null) {
            lookupCascadeStepPairs.push({ cascadeIdLower: String(cidRaw).trim().toLowerCase(), stepIndex: stepIdx });
          }
        }
        const looked = lookupSqliteLedgerCallsSync(resolvedLedgerPath, {
          keys: lookupKeys,
          responseIds: lookupResponseIds,
          cascadeStepPairs: lookupCascadeStepPairs
        });
        if (looked && looked.ok) {
          useSqliteHotPath = true;
          sqliteBeforeKeys = new Set(Object.keys(looked.calls || {}));
          ledger = {
            version: looked.version || '1.0.0',
            updatedAt: looked.updatedAt || '',
            calls: looked.calls || {}
          };
          Object.defineProperty(ledger, '__fromSqlite', { value: true, configurable: true });
          Object.defineProperty(ledger, '__noFallbackKeys', { value: true, configurable: true, writable: true });
          Object.defineProperty(ledger, '__speedPruned', { value: true, configurable: true, writable: true });
        }
      }
    }

    const ledgerIoOpt = options?.disableSqlite
      ? { ...(fsOpt || {}), disableSqlite: true }
      : fsOpt;
    if (!useSqliteHotPath) {
      // 小账本保持持锁失效缓存策略；大账本 (>=2MB) 由 loadPricingLedger 依据 (mtimeMs, size, ino) 准确校验，
      // 跨进程修改自动失效重读，本进程连续入账/重复入账免于每次全量重读百 MB 账本
      if (!fsOpt) {
        const cachedEntry = ledgerCacheByPath.get(ledgerCacheKey);
        if (!cachedEntry || Number(cachedEntry.size || 0) < LARGE_LEDGER_LOCK_CACHE_BYTES) {
          ledgerCacheByPath.delete(ledgerCacheKey);
        }
      }
      ledger = loadPricingLedger(targetDir, ledgerIoOpt);
    }

    if (ledger.__corrupted || ledger.__unreadable) {
      const prefix = ledger.__corrupted
        ? '账本已损坏，阻止空覆盖'
        : `账本当前不可读 (${ledger.__error || 'I/O 异常'})，阻止覆盖`;
      return createRecordResult(
        false,
        false,
        `${prefix} (${ledger.__corruptedPath})`,
        ledger.__guardPhase || (ledger.__corrupted ? 'corrupted_guard' : 'unreadable_guard'),
        ledger.__code
      );
    }

    // 第一阶段：每条传入记录仅按自身 targetKey 入表或同键合并。
    // 大账本场景使用写时增量记录 (touchedPrev) 原地更新并在失败时回滚，避免每次入账浅拷贝 7 万+ 键对象。
    const beforeCalls = ledger.calls || {};
    let totalBeforeCount = 0;
    for (const k in beforeCalls) {
      if (Object.prototype.hasOwnProperty.call(beforeCalls, k)) totalBeforeCount++;
    }
    const useIncrementalCow = useSqliteHotPath || (!fsOpt && totalBeforeCount >= LARGE_LEDGER_STREAM_CALLS);
    const draftCalls = useIncrementalCow ? beforeCalls : { ...beforeCalls };
    const touchedPrev = new Map();
    const affectedScopes = new Set();
    let incomingHasFallbackKey = false;
    let incomingHasSpeed = false;
    const recordScopeKey = (rec) => {
      if (!rec || typeof rec !== 'object') return 'unattributed';
      return (typeof rec.accountScopeKey === 'string' && /^acct_[0-9a-f]{16}$/i.test(rec.accountScopeKey.trim()))
        ? rec.accountScopeKey.trim().toLowerCase()
        : 'unattributed';
    };
    const markTouched = (k, prevVal) => {
      if (useIncrementalCow && !touchedPrev.has(k)) {
        touchedPrev.set(k, prevVal);
      }
      if (prevVal) affectedScopes.add(recordScopeKey(prevVal));
    };

    for (const call of newCalls) {
      if (!call || !call.callId) continue;
      // 默认阻止测试样例和合成调用污染生产账本
      if (!options.allowSynthetic && isSyntheticCall(call.callId, call)) continue;

      const targetKey = String(call.callId);
      const incomingFallback = parseStepFallbackKey(targetKey, call.cascadeId);
      if (incomingFallback) incomingHasFallbackKey = true;
      if (hasSpeedMetrics(call)) incomingHasSpeed = true;
      const callCidRaw = call.cascadeId || incomingFallback?.cascadeId;
      const existing = draftCalls[targetKey];

      // 严格账号归属：结合会话活跃时间窗或显式已核实账号，不把离线扫描旧记录或跨号边界错记到当前账号
      const attrRes = resolveCallAccountAttribution(call, options, existing);
      const resolvedScopeKey = attrRes.accountScopeKey;
      const resolvedAttrConf = attrRes.accountAttributionConfidence;
      const resolvedAttrEvidence = attrRes.accountAttributionEvidence || null;
      const resolvedUnattrReason = attrRes.unattributedReason || null;
      const hasExplicitEmail = typeof call.accountEmail === 'string' && call.accountEmail.includes('@');
      const isAuthoritativelyAttributed = Boolean(
        resolvedScopeKey && (
          resolvedAttrConf === 'session_window_verified'
          || (resolvedAttrConf === 'explicit_account_email' && hasExplicitEmail)
          || (resolvedAttrConf === 'keepalive_bound' && Boolean(call.isKeepalive))
        )
      );
      const callWithAttr = {
        ...call,
        ...(resolvedScopeKey ? { accountScopeKey: resolvedScopeKey } : {}),
        accountAttributionConfidence: resolvedAttrConf,
        ...(resolvedAttrEvidence ? { accountAttributionEvidence: resolvedAttrEvidence } : {}),
        ...(resolvedUnattrReason ? { unattributedReason: resolvedUnattrReason } : {}),
        ...(isAuthoritativelyAttributed ? { attributionRepairVersion: CURRENT_ATTRIBUTION_REPAIR_VERSION } : {}),
        ...(attrRes.forceUnattributed ? { forceUnattributed: true } : {})
      };
      if (!resolvedScopeKey) {
        delete callWithAttr.accountScopeKey;
      }

      if (!existing) {
        const normalizedStep = extractCallStepNumbers(callWithAttr, targetKey)[0] ?? null;
        const uInc = getCallTokenBreakdown(callWithAttr);
        const dInfo = extractNormalizedDateInfo(callWithAttr);
        const incRev = extractSourceRevision(callWithAttr);
        const nextEntry = {
          ...callWithAttr,
          callId: targetKey,
          ...(resolvedScopeKey ? { accountScopeKey: resolvedScopeKey } : {}),
          accountAttributionConfidence: resolvedAttrConf,
          ...(resolvedAttrEvidence ? { accountAttributionEvidence: resolvedAttrEvidence } : {}),
          ...(resolvedUnattrReason ? { unattributedReason: resolvedUnattrReason } : {}),
          ...(isAuthoritativelyAttributed ? { attributionRepairVersion: CURRENT_ATTRIBUTION_REPAIR_VERSION } : {}),
          ...(call.isKeepalive ? { isKeepalive: true } : {}),
          ...(callCidRaw && !call.cascadeId ? { cascadeId: callCidRaw } : {}),
          ...(normalizedStep !== null && call.stepIndex == null ? { stepIndex: normalizedStep } : {}),
          ...(call.totalTokens == null && uInc.tot > 0 ? { totalTokens: uInc.tot } : {}),
          ...(dInfo.date ? { date: dInfo.date } : {}),
          ...(dInfo.created_at ? { created_at: dInfo.created_at } : (dInfo.dateIsProvisional ? { created_at: null } : {})),
          ...(dInfo.dateSource ? { dateSource: dInfo.dateSource } : {}),
          dateIsProvisional: Boolean(dInfo.dateIsProvisional),
          ...(incRev !== null ? { sourceRevision: incRev } : {}),
          updatedAt: Date.now()
        };
        if (incRev === null) {
          delete nextEntry.sourceRevision;
        }
        if (dInfo.date && dInfo.date !== call.date) {
          const recalc = calculateRequestApiCost(nextEntry);
          if (recalc.isPriced) {
            nextEntry.modelKey = recalc.modelKey;
            nextEntry.isPriced = true;
            nextEntry.costUSD = recalc.costUSD ?? 0;
          }
        }
        markTouched(targetKey, undefined);
        draftCalls[targetKey] = nextEntry;
        affectedScopes.add(recordScopeKey(nextEntry));
        continue;
      }

      const uExist = getCallTokenBreakdown(existing);
      const uCallRaw = getCallTokenBreakdown(call);
      const incMissingCacheWrite = uCallRaw.cacheWrite === 0 && uExist.cacheWrite > 0
        && call.cacheCreationInputTokens == null
        && call.cache_creation_input_tokens == null
        && call.cache_creation_tokens == null
        && call.cacheWriteTokens == null;
      const uCall = incMissingCacheWrite
        ? { ...uCallRaw, cacheWrite: uExist.cacheWrite, tot: uCallRaw.tot + uExist.cacheWrite }
        : uCallRaw;
      const usageCmp = compareCallUsage(uCall, uExist);
      const existRev = extractSourceRevision(existing);
      const callRev = extractSourceRevision(call);
      const revCmp = compareSourceRevision(callRev, existRev);
      const incomingIsStaleStatus = existing.status === 'final' && Boolean(call.status) && call.status !== 'final';
      const isUsageRollback = incomingIsStaleStatus || (existing.status === 'final' && usageCmp < 0);
      const existDateInfo = extractNormalizedDateInfo(existing);
      const callDateInfo = extractNormalizedDateInfo(call);
      const trustIncomingTranscriptDate = Boolean(options.trustTranscriptDate && callDateInfo.dateSource === 'transcript');
      const adoptIncomingSameRankDate = callDateInfo.rank >= 2 &&
        callDateInfo.rank === existDateInfo.rank &&
        shouldAdoptSameRankAuthDate(existing, call, existDateInfo, callDateInfo, usageCmp, revCmp, trustIncomingTranscriptDate);
      const sameRankAuthDateProgressed = adoptIncomingSameRankDate && (
        callDateInfo.date !== existDateInfo.date ||
        (callDateInfo.rank >= 3 && Boolean(callDateInfo.created_at) && callDateInfo.created_at !== existDateInfo.created_at)
      );
      const dateProgressed = (
        callDateInfo.rank > existDateInfo.rank ||
        sameRankAuthDateProgressed ||
        (existing.date && existDateInfo.date && existing.date !== existDateInfo.date)
      ) && Boolean(callDateInfo.date || existDateInfo.date);
      const stateProgressed = existing.status !== 'final' && call.status === 'final';
      const usageProgressed = !incomingIsStaleStatus && usageCmp > 0;
      const revisionUsageProgressed = !isUsageRollback && usageCmp === 0 && revCmp > 0 && (
        uCall.inp !== uExist.inp || uCall.cacheWrite !== uExist.cacheWrite || uCall.cap !== uExist.cap || uCall.think !== uExist.think
      );
      const revisionMetaProgressed = !isUsageRollback && revCmp > 0 && callRev !== existRev;
      const modelProgressed = getCollectorModelRank(call.model) > getCollectorModelRank(existing.model);
      const speedProgressed = !hasSpeedMetrics(existing) && hasSpeedMetrics(call) && isValidSpeedSample(call);
      const modelExactProgressed = !existing.modelExactId && Boolean(call.modelExactId);
      const recalcExist = calculateRequestApiCost(existing);
      const costOutOfSync = Boolean(recalcExist.isPriced) !== Boolean(existing.isPriced)
        || (recalcExist.isPriced && Math.abs(Number(existing.costUSD || 0) - Number(recalcExist.costUSD || 0)) > 1e-9);
      const existingMissingPrice = !existing.isPriced || existing.costUSD === null || existing.costUSD === undefined;
      const pricingProgressed = costOutOfSync || (existingMissingPrice && Boolean((call.isPriced && call.costUSD > 0) || normalizeModelId(call.model || existing.model)));
      const resolvedStepIndex = existing.stepIndex ?? call.stepIndex ?? extractCallStepNumbers(existing, targetKey)[0] ?? extractCallStepNumbers(call, targetKey)[0] ?? null;
      const existScopeClean = isValidAccountScopeKey(existing.accountScopeKey) && existing.accountAttributionConfidence !== 'unattributed'
        ? existing.accountScopeKey.trim()
        : null;
      const existRank = existScopeClean ? Math.max(1, getAccountAttributionRank(existing.accountAttributionConfidence)) : 0;
      const incRank = resolvedScopeKey ? Math.max(1, getAccountAttributionRank(resolvedAttrConf)) : 0;
      const existBaseHardBound = existing.accountAttributionConfidence === 'explicit_account_email'
        || existing.accountAttributionConfidence === 'keepalive_bound';
      const attributionProgressed = Boolean(
        (!existScopeClean && resolvedScopeKey)
        || (existScopeClean && resolvedScopeKey && existScopeClean === resolvedScopeKey && incRank > existRank)
        || (existScopeClean && resolvedScopeKey && existScopeClean !== resolvedScopeKey && incRank >= existRank)
        || (existScopeClean && !resolvedScopeKey && attrRes.forceUnattributed && !existBaseHardBound)
        || (!existScopeClean && !existing.unattributedReason && resolvedUnattrReason)
      );
      const metaProgressed = (existing.stepIndex == null && resolvedStepIndex != null) || (!existing.cascadeId && Boolean(callCidRaw)) || modelExactProgressed || attributionProgressed;

      if (modelProgressed || metaProgressed || dateProgressed || (!isUsageRollback && (stateProgressed || usageProgressed || revisionUsageProgressed || revisionMetaProgressed || pricingProgressed || speedProgressed))) {
        markTouched(targetKey, existing);
        const mergedEntry = mergeSameCallRecords(
          existing,
          callWithAttr,
          targetKey,
          resolvedStepIndex,
          !isUsageRollback && revCmp >= 0,
          adoptIncomingSameRankDate
        );
        draftCalls[targetKey] = mergedEntry;
        affectedScopes.add(recordScopeKey(mergedEntry));
      }
    }

    // 第二阶段：仅当账本或本批包含 fallback 键时才执行跨键消解；仅当本批含速度样本或尚未裁剪过时才执行速度裁剪
    const needFullReconcile = useSqliteHotPath
      ? (incomingHasFallbackKey || sqliteBeforeKeys.size > 0)
      : (!useIncrementalCow || !ledger.__noFallbackKeys || incomingHasFallbackKey);
    const reconciledAny = needFullReconcile ? reconcileConfirmableDuplicateStepCalls(draftCalls) : false;
    const needSpeedPrune = useSqliteHotPath
      ? false
      : (!useIncrementalCow || !ledger.__speedPruned || incomingHasSpeed);
    const prunedAny = needSpeedPrune ? pruneExcessSpeedSamples(draftCalls) : false;

    let changed = Boolean(ledger.__hadDuplicateStepKeys) || reconciledAny || prunedAny;
    if (!changed) {
      if (useIncrementalCow) {
        for (const [k, prevVal] of touchedPrev.entries()) {
          const curVal = draftCalls[k];
          if (!prevVal && curVal) { changed = true; break; }
          if (prevVal && !curVal) { changed = true; break; }
          if (prevVal && curVal && callSemanticSignature(prevVal) !== callSemanticSignature(curVal)) {
            changed = true;
            break;
          }
        }
      } else {
        changed = hasCallsMapChanged(beforeCalls, draftCalls);
      }
    }

    if (changed) {
      const nextUpdatedAt = new Date().toISOString();
      if (useSqliteHotPath) {
        const upserts = [];
        const deletes = [];
        const dirtyKeys = new Set(touchedPrev.keys());
        if (reconciledAny) {
          for (const k of Object.keys(draftCalls)) dirtyKeys.add(k);
          for (const k of sqliteBeforeKeys) dirtyKeys.add(k);
        }
        for (const k of dirtyKeys) {
          if (Object.prototype.hasOwnProperty.call(draftCalls, k) && draftCalls[k]) {
            upserts.push({ key: k, value: draftCalls[k] });
          } else if (sqliteBeforeKeys.has(k)) {
            deletes.push(k);
          }
        }
        const sqlRes = upsertSqliteLedgerCallsSync(resolvedLedgerPath, {
          upserts,
          deletes,
          version: ledger.version || '1.0.0',
          updatedAt: nextUpdatedAt
        });
        if (!sqlRes.ok) {
          return createRecordResult(false, false, sqlRes.error || 'SQLite 账本写入失败', 'sqlite_upsert', sqlRes.code);
        }
      } else {
        const draftLedger = {
          ...ledger,
          calls: draftCalls,
          updatedAt: nextUpdatedAt
        };
        if (useIncrementalCow && !incomingHasFallbackKey && ledger.__noFallbackKeys) {
          Object.defineProperty(draftLedger, '__noFallbackKeys', { value: true, configurable: true, writable: true });
        }
        if (!prunedAny) {
          Object.defineProperty(draftLedger, '__speedPruned', { value: true, configurable: true, writable: true });
        }
        const saveRes = savePricingLedger(draftLedger, targetDir, ledgerIoOpt);
        if (!saveRes.ok) {
          if (useIncrementalCow) {
            for (const [k, prevVal] of touchedPrev.entries()) {
              if (prevVal === undefined) delete draftCalls[k];
              else draftCalls[k] = prevVal;
            }
            ledgerCacheByPath.delete(ledgerCacheKey);
          }
          return createRecordResult(false, false, saveRes.error || '保存账本落盘失败', saveRes.phase, saveRes.code);
        }
        // 同步落盘物理隔离的分账号账本目录（大账本仅流式重写本次受影响的账号分片，避免重复写百 MB 未变分片）
        if (!fsOpt || typeof fsOpt.fs?.writeFileSync === 'function') {
          try {
            const partOpts = (useIncrementalCow && !reconciledAny && !prunedAny && affectedScopes.size > 0)
              ? { onlyScopes: affectedScopes }
              : undefined;
            syncAccountLedgerPartitions(resolvedLedgerPath, draftCalls, fsOpt?.fs || fs, partOpts);
          } catch { }
        }
      }
      // 账本变化时失效聚合热缓存（含按 agDir 隔离作用域的扫描缓存）
      cachedTokenHistoryAt = 0;
    } else if (useIncrementalCow && touchedPrev.size > 0) {
      // 未触发落盘时还原被触碰条目引用（如 updatedAt 变化但语义未变），确保内存缓存完全一致
      for (const [k, prevVal] of touchedPrev.entries()) {
        if (prevVal === undefined) delete draftCalls[k];
        else draftCalls[k] = prevVal;
      }
    }

    return createRecordResult(true, changed);
  };

  return { fsOpt, resolvedLedgerPath, executeLocked };
}

function recordModelCalls(newCalls = [], options = {}) {
  if (!Array.isArray(newCalls) || !newCalls.length) return createRecordResult(true, false);
  const { fsOpt, resolvedLedgerPath, executeLocked } = buildRecordModelCallsLockedExecutor(newCalls, options);
  if (fsOpt) {
    return executeLocked();
  }
  return withFileLockSync(resolvedLedgerPath, executeLocked, options.lockOptions);
}

async function recordModelCallsLockedAsync(newCalls = [], options = {}) {
  if (!Array.isArray(newCalls) || !newCalls.length) return createRecordResult(true, false);
  const { fsOpt, resolvedLedgerPath, executeLocked } = buildRecordModelCallsLockedExecutor(newCalls, options);
  if (fsOpt) {
    return executeLocked();
  }
  return withFileLockAsync(resolvedLedgerPath, executeLocked, options.lockOptions);
}

/**
 * 将账本 calls 按 accountScopeKey 严格拆分为独立账号分片与 unattributed.json
 * 不同账号数据不互相混合，未归属历史单独隔离。
 */
function syncAccountLedgerPartitions(resolvedLedgerPath, callsMap = {}, fsImpl = fs, opts = null) {
  const partDir = path.join(path.dirname(resolvedLedgerPath), 'account_ledgers');
  const dirExisted = fsImpl.existsSync(partDir);
  if (!dirExisted) {
    fsImpl.mkdirSync(partDir, { recursive: true });
  }
  const onlyScopes = (dirExisted && opts && opts.onlyScopes instanceof Set && opts.onlyScopes.size > 0)
    ? new Set(Array.from(opts.onlyScopes, s => String(s || '').trim().toLowerCase()).filter(Boolean))
    : null;

  const existingFiles = new Set();
  if (onlyScopes && typeof fsImpl.readdirSync === 'function') {
    try {
      for (const fn of fsImpl.readdirSync(partDir)) {
        if (fn.endsWith('.json')) existingFiles.add(fn.slice(0, -5).toLowerCase());
      }
    } catch { }
  }

  const buckets = new Map();
  const seenScopes = new Set(['unattributed']);
  const srcCalls = callsMap || {};
  for (const callId in srcCalls) {
    if (!Object.prototype.hasOwnProperty.call(srcCalls, callId)) continue;
    const rec = srcCalls[callId];
    if (!rec || typeof rec !== 'object') continue;
    const rawKey = (typeof rec.accountScopeKey === 'string' && /^acct_[0-9a-f]{16}$/i.test(rec.accountScopeKey.trim()))
      ? rec.accountScopeKey.trim().toLowerCase()
      : 'unattributed';
    seenScopes.add(rawKey);
    if (onlyScopes && !onlyScopes.has(rawKey) && existingFiles.has(rawKey)) {
      continue;
    }
    let b = buckets.get(rawKey);
    if (!b) {
      b = { calls: {}, count: 0 };
      buckets.set(rawKey, b);
    }
    b.calls[callId] = rec;
    b.count++;
  }
  if (!onlyScopes || onlyScopes.has('unattributed') || !existingFiles.has('unattributed')) {
    if (!buckets.has('unattributed')) buckets.set('unattributed', { calls: {}, count: 0 });
  }

  const nowIso = new Date().toISOString();
  const canStream = fsImpl === fs;
  for (const [scopeKey, bucket] of buckets.entries()) {
    const targetFile = path.join(partDir, `${scopeKey}.json`);
    if (canStream && bucket.count >= LARGE_LEDGER_STREAM_CALLS) {
      writeMapJsonStreamingSync(
        targetFile,
        {
          version: 1,
          accountScopeKey: scopeKey,
          updatedAt: nowIso,
          callCount: bucket.count
        },
        'calls',
        bucket.calls,
        { fs: fsImpl }
      );
    } else {
      const payload = JSON.stringify({
        version: 1,
        accountScopeKey: scopeKey,
        updatedAt: nowIso,
        callCount: bucket.count,
        calls: bucket.calls
      });
      const tmp = path.join(partDir, `.${scopeKey}.json.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`);
      try {
        fsImpl.writeFileSync(tmp, payload, 'utf8');
        renameFileWithTransientRetrySync(fsImpl, tmp, targetFile);
      } catch (err) {
        unlinkTempWithDeferredRetry(fsImpl, tmp);
        throw err;
      }
    }
  }
  // 清理纠偏后已无归属记录的 acct_*.json 分片文件，保持分片目录与主账本一致
  if (typeof fsImpl.readdirSync === 'function' && typeof fsImpl.unlinkSync === 'function') {
    try {
      for (const fName of fsImpl.readdirSync(partDir)) {
        if (!/^acct_[0-9a-f]{16}\.json$/i.test(fName)) continue;
        const sk = fName.slice(0, -5).toLowerCase();
        if (!seenScopes.has(sk)) {
          fsImpl.unlinkSync(path.join(partDir, fName));
        }
      }
    } catch { }
  }
}

function accumulateDayBucket(map, dKey, u, tot, steps = 1) {
  if (!dKey) return;
  if (!map[dKey]) {
    map[dKey] = { input: 0, cache: 0, output: 0, total: 0, steps: 0 };
  }
  map[dKey].input += u.inp;
  if (u.cacheWrite > 0) {
    map[dKey].cacheWrite = (map[dKey].cacheWrite || 0) + u.cacheWrite;
  }
  map[dKey].cache += u.cap;
  map[dKey].output += u.out;
  map[dKey].total += tot;
  map[dKey].steps += steps;
}

function accumulateModelDayBucket(srcMap, dKey, vKey, u, tot, steps = 1) {
  if (!dKey || !vKey) return;
  if (!srcMap[dKey]) srcMap[dKey] = {};
  if (!srcMap[dKey][vKey]) {
    srcMap[dKey][vKey] = { total: 0, input: 0, output: 0, cache: 0, steps: 0 };
  }
  srcMap[dKey][vKey].total += tot;
  srcMap[dKey][vKey].input += u.inp;
  if (u.cacheWrite > 0) {
    srcMap[dKey][vKey].cacheWrite = (srcMap[dKey][vKey].cacheWrite || 0) + u.cacheWrite;
  }
  srcMap[dKey][vKey].output += u.out;
  srcMap[dKey][vKey].cache += u.cap;
  srcMap[dKey][vKey].steps += steps;
}

function buildRefCostBundle(inp, outp, cap, tot, mInp, mOutp, mCap, mTot, costAll, costMonth, cw = 0, mCw = 0) {
  const safeCw = Math.max(0, Number(cw) || 0);
  const safeMCw = Math.max(0, Number(mCw) || 0);
  return {
    all: calculateReferenceModelCost({ inputTokens: inp, cacheCreationTokens: safeCw, outputTokens: outp, cacheTokens: cap, totalTokens: tot }, 'gemini-3.8-flash', { pricingDate: '2026-11-08', mode: 'all' }),
    currentMonth: calculateReferenceModelCost({ inputTokens: mInp, cacheCreationTokens: safeMCw, outputTokens: mOutp, cacheTokens: mCap, totalTokens: mTot }, 'gemini-3.8-flash', { pricingDate: '2026-11-08', mode: 'all' }),
    hybrid: calculateReferenceModelCost({ inputTokens: inp, cacheCreationTokens: safeCw, outputTokens: outp, cacheTokens: cap, totalTokens: tot }, 'gemini-3.8-flash', {
      pricingDate: '2026-11-09',
      mode: 'unpriced_only',
      knownUsage: { byCategory: costAll?.byCategory, costUSD: costAll?.pricedCostUSD || 0 }
    }),
    currentMonthHybrid: calculateReferenceModelCost({ inputTokens: mInp, cacheCreationTokens: safeMCw, outputTokens: mOutp, cacheTokens: mCap, totalTokens: mTot }, 'gemini-3.8-flash', {
      pricingDate: '2026-11-09',
      mode: 'unpriced_only',
      knownUsage: { byCategory: costMonth?.byCategory, costUSD: costMonth?.pricedCostUSD || 0 }
    })
  };
}

/**
 * 构建严格的跨账号用量隔离统计：
 * - 只有带明确 accountScopeKey 且非 unattributed 的记录计入对应账号；
 * - 为每个账号完整生成 dailyMapBySource / dailyModelMapBySource / 费用 / 缓存 / 对话数，确保全界面任意筛选项严密同步；
 * - 未归属记录与旧档案按照「全量 - 已归属各账号总和」精确对账并入 unattributed，不默认算给当前账号。
 * - 保活请求 (isKeepalive: true) 计入对应账号同时提供独立统计 keepaliveStats。
 */
function buildAccountUsageBreakdown({
  finalCallsEntries = [],
  resolveLedgerCallDate = (k, c) => c?.date || null,
  dailyMapAll = {},
  mergedDesktop = {},
  mergedCli = {},
  mergedLegacyUnallocated = {},
  dailyModelMapBySource = null,
  modelMetaByKey = {},
  compactModelConfigs = [],
  availableModelDetails = null,
  totalConversationsAll = 0,
  unpricedSummaryBySource = null,
  taskQuotaIntradayByAccount = null,
  now = new Date()
} = {}) {
  const todayKey = formatLocalDateKey(now);
  const todayStartMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const yesterdayDate = new Date(todayStartMs - 12 * 3600 * 1000);
  const yesterdayKey = formatLocalDateKey(yesterdayDate);
  const yesterdayStartMs = new Date(yesterdayDate.getFullYear(), yesterdayDate.getMonth(), yesterdayDate.getDate()).getTime();
  const monthPrefix = todayKey.slice(0, 7);
  const yearPrefix = todayKey.slice(0, 4);

  const createCacheReadAcc = () => ({
    totalUncachedInput: 0,
    totalCacheRead: 0,
    totalInput: 0,
    totalOutput: 0,
    evaluatedRequestCount: 0,
    cacheHitRequestCount: 0,
    missingCount: 0,
    zeroInputCount: 0
  });
  const ingestCacheReadAcc = (accObj, u) => {
    const uncached = (u.inp || 0) + (u.cacheWrite || 0);
    const cacheRead = u.cap || 0;
    const totalIn = uncached + cacheRead;
    accObj.totalOutput += (u.out || 0);
    if (totalIn <= 0) {
      accObj.zeroInputCount += 1;
      return;
    }
    accObj.evaluatedRequestCount += 1;
    accObj.totalUncachedInput += uncached;
    accObj.totalCacheRead += cacheRead;
    accObj.totalInput += totalIn;
    if (cacheRead > 0) accObj.cacheHitRequestCount += 1;
  };
  const finalizeCacheReadAcc = (accObj) => {
    const cacheReadRatio = accObj.totalInput > 0 ? Math.max(0, Math.min(1, accObj.totalCacheRead / accObj.totalInput)) : null;
    const cacheReadPct = cacheReadRatio !== null ? Number((cacheReadRatio * 100).toFixed(1)) : null;
    const requestHitRatio = accObj.evaluatedRequestCount > 0 ? accObj.cacheHitRequestCount / accObj.evaluatedRequestCount : null;
    const requestHitPct = requestHitRatio !== null ? Number((requestHitRatio * 100).toFixed(1)) : null;
    const cacheStatus = accObj.totalInput > 0
      ? (accObj.totalCacheRead > 0 ? 'hit' : 'zero_cache')
      : (accObj.missingCount > 0 && accObj.zeroInputCount === 0 ? 'missing' : (accObj.zeroInputCount > 0 ? 'zero_input' : 'missing'));
    return {
      totalUncachedInput: accObj.totalUncachedInput,
      totalCacheRead: accObj.totalCacheRead,
      totalInput: accObj.totalInput,
      totalOutput: accObj.totalOutput,
      cacheReadRatio,
      cacheReadPct,
      cacheStatus,
      evaluatedRequestCount: accObj.evaluatedRequestCount,
      cacheHitRequestCount: accObj.cacheHitRequestCount,
      requestHitRatio,
      requestHitPct,
      missingCount: accObj.missingCount,
      zeroInputCount: accObj.zeroInputCount
    };
  };

  const ensureAcct = (scopeKey) => ({
    accountScopeKey: scopeKey,
    totalTokens: 0,
    totalInputTokens: 0,
    totalCacheCreationTokens: 0,
    totalCacheTokens: 0,
    totalOutputTokens: 0,
    todayTokens: 0,
    monthTokens: 0,
    yearTokens: 0,
    currentMonthInput: 0,
    currentMonthCacheCreation: 0,
    currentMonthCache: 0,
    currentMonthOutput: 0,
    callCount: 0,
    totalSteps: 0,
    totalConversations: 0,
    activeDaysCount: 0,
    firstUseDate: null,
    keepaliveRequests: 0,
    keepaliveTokens: 0,
    sources: { desktop: 0, cli: 0, agent: 0, ide: 0 },
    dailyMap: {},
    dailyMapBySource: { all: {}, desktop: {}, cli: {}, legacyUnallocated: {} },
    dailyModelMapBySource: { all: {}, desktop: {}, cli: {} },
    modelMetaByKey: {},
    _convIds: new Set(),
    _cacheAcc: createCacheReadAcc(),
    _monthCacheAcc: createCacheReadAcc(),
    _calls: [],
    _monthCalls: [],
    _desktopCalls: [],
    _cliCalls: [],
    _intradayTodayTok1m: {},
    _intradayYesterdayTok1m: {},
    _hasHistoryBeforeToday: false
  });

  const byAccount = {};
  const unattributedCallsMap = new Map();
  const attributedByDayAll = {};
  const attributedByDayDesktop = {};
  const attributedByDayCli = {};
  const attributedModelByDay = { all: {}, desktop: {}, cli: {} };
  const attributedConvIds = new Set();
  const bucketMemo = new Map();

  const resolveCallModelBucket = (callObj) => {
    const memoKey = `${callObj.model || ''}\0${callObj.modelExactId || ''}\0${callObj.modelLabel || ''}\0${callObj.rawPlaceholderId || ''}\0${callObj.effort || ''}`;
    let bucket = bucketMemo.get(memoKey);
    if (!bucket) {
      bucket = resolveModelUsageBucket(callObj, compactModelConfigs, availableModelDetails);
      if (bucketMemo.size < 2000) bucketMemo.set(memoKey, bucket);
    }
    return bucket;
  };

  for (const [ledgerKey, call] of (Array.isArray(finalCallsEntries) ? finalCallsEntries : [])) {
    if (!call || typeof call !== 'object') continue;
    const scopeKey = call.externalModel ? 'external' : (typeof call.accountScopeKey === 'string' && SCOPE_KEY_REGEX.test(call.accountScopeKey.trim()) && call.accountAttributionConfidence !== 'unattributed')
      ? call.accountScopeKey.trim().toLowerCase()
      : 'unattributed';
    const dKey = resolveLedgerCallDate(ledgerKey, call) || todayKey;
    const u = getCallTokenBreakdown(call);
    const tot = u.tot || (u.inp + u.cacheWrite + u.cap + u.out);
    if (tot <= 0 && !call.isKeepalive) continue;

    if (scopeKey === 'unattributed') {
      unattributedCallsMap.set(ledgerKey, { call, dKey, u, tot });
      continue;
    }

    if (!byAccount[scopeKey]) byAccount[scopeKey] = ensureAcct(scopeKey);
    const acc = byAccount[scopeKey];
    acc.callCount += 1;
    acc.totalSteps += 1;
    acc.totalInputTokens += u.inp;
    acc.totalCacheCreationTokens += u.cacheWrite;
    acc.totalCacheTokens += u.cap;
    acc.totalOutputTokens += u.out;
    acc.totalTokens += tot;
    if (!acc.firstUseDate || dKey < acc.firstUseDate) acc.firstUseDate = dKey;
    if (dKey < todayKey) acc._hasHistoryBeforeToday = true;
    if (dKey === todayKey) acc.todayTokens += tot;
    if (dKey === todayKey || dKey === yesterdayKey) {
      const preciseTs = resolveCallPreciseTimestampMs(call);
      if (preciseTs !== null) {
        const tsDayKey = formatLocalDateKey(new Date(preciseTs));
        if (tsDayKey === todayKey) {
          const minIdx = Math.max(0, Math.min(1439, Math.floor((preciseTs - todayStartMs) / 60000)));
          acc._intradayTodayTok1m[minIdx] = (acc._intradayTodayTok1m[minIdx] || 0) + tot;
        } else if (tsDayKey === yesterdayKey) {
          const minIdx = Math.max(0, Math.min(1439, Math.floor((preciseTs - yesterdayStartMs) / 60000)));
          acc._intradayYesterdayTok1m[minIdx] = (acc._intradayYesterdayTok1m[minIdx] || 0) + tot;
        }
      }
    }
    if (dKey.startsWith(monthPrefix)) {
      acc.monthTokens += tot;
      acc.currentMonthInput += u.inp;
      acc.currentMonthCacheCreation += u.cacheWrite;
      acc.currentMonthCache += u.cap;
      acc.currentMonthOutput += u.out;
      ingestCacheReadAcc(acc._monthCacheAcc, u);
      acc._monthCalls.push(call);
    }
    if (dKey.startsWith(yearPrefix)) acc.yearTokens += tot;
    if (call.isKeepalive) {
      acc.keepaliveRequests += 1;
      acc.keepaliveTokens += tot;
    }

    const rawCallSource = String(call.source || '').trim().toLowerCase();
    const roleSrc = call.agentRole === 'subagent' ? 'agent' : (rawCallSource === 'cli' ? 'cli' : (rawCallSource === 'ide' ? 'ide' : 'desktop'));
    acc.sources[roleSrc] = (acc.sources[roleSrc] || 0) + 1;

    const srcKey = rawCallSource === 'cli' ? 'cli' : 'desktop';
    const convKey = call.cascadeId ? `${srcKey}:${String(call.cascadeId).toLowerCase()}` : `call:${ledgerKey}`;
    acc._convIds.add(convKey);
    attributedConvIds.add(convKey);

    accumulateDayBucket(acc.dailyMap, dKey, u, tot, 1);
    accumulateDayBucket(acc.dailyMapBySource.all, dKey, u, tot, 1);
    accumulateDayBucket(acc.dailyMapBySource[srcKey], dKey, u, tot, 1);
    accumulateDayBucket(attributedByDayAll, dKey, u, tot, 1);
    accumulateDayBucket(srcKey === 'cli' ? attributedByDayCli : attributedByDayDesktop, dKey, u, tot, 1);

    const bucket = resolveCallModelBucket(call);
    const vKey = bucket.variantKey || UNATTRIBUTED_MODEL_KEY;
    if (bucket.isAttributed && vKey !== UNATTRIBUTED_MODEL_KEY) {
      acc.modelMetaByKey[vKey] = modelMetaByKey[vKey] || {
        modelKey: bucket.modelKey,
        modelLabel: bucket.modelLabel,
        variantKey: vKey,
        variantLabel: bucket.variantLabel,
        ...(bucket.rawPlaceholderId ? { rawPlaceholderId: bucket.rawPlaceholderId, isUnknownRawId: true } : {})
      };
    }
    accumulateModelDayBucket(acc.dailyModelMapBySource.all, dKey, vKey, u, tot, 1);
    accumulateModelDayBucket(acc.dailyModelMapBySource[srcKey], dKey, vKey, u, tot, 1);
    accumulateModelDayBucket(attributedModelByDay.all, dKey, vKey, u, tot, 1);
    accumulateModelDayBucket(attributedModelByDay[srcKey], dKey, vKey, u, tot, 1);

    ingestCacheReadAcc(acc._cacheAcc, u);
    acc._calls.push(call);
    if (srcKey === 'cli') acc._cliCalls.push(call);
    else acc._desktopCalls.push(call);
  }

  for (const acc of Object.values(byAccount)) {
    acc.activeDaysCount = Object.keys(acc.dailyMap).length;
    acc.totalConversations = acc._convIds.size;
    acc.cacheReadStats = finalizeCacheReadAcc(acc._cacheAcc);
    acc.currentMonthCacheReadStats = finalizeCacheReadAcc(acc._monthCacheAcc);
    acc.cacheReadStatsBySource = {
      all: acc.cacheReadStats,
      desktop: summarizeDailyMapCacheStats(acc.dailyMapBySource.desktop),
      cli: summarizeDailyMapCacheStats(acc.dailyMapBySource.cli)
    };
    acc.currentMonthCacheReadStatsBySource = {
      all: acc.currentMonthCacheReadStats,
      desktop: summarizeDailyMapCacheStats(acc.dailyMapBySource.desktop, monthPrefix),
      cli: summarizeDailyMapCacheStats(acc.dailyMapBySource.cli, monthPrefix)
    };
    acc.costEstimate = summarizeApiCost(acc._calls, 0, {}, 0);
    acc.costEstimateCurrentMonth = summarizeApiCost(acc._monthCalls, 0, {}, 0);
    acc.costEstimateBySource = {
      all: acc.costEstimate,
      desktop: summarizeApiCost(acc._desktopCalls, 0, {}, 0),
      cli: summarizeApiCost(acc._cliCalls, 0, {}, 0)
    };
    acc.referenceCost = buildRefCostBundle(
      acc.totalInputTokens, acc.totalOutputTokens, acc.totalCacheTokens, acc.totalTokens,
      acc.currentMonthInput, acc.currentMonthOutput, acc.currentMonthCache, acc.monthTokens,
      acc.costEstimate, acc.costEstimateCurrentMonth,
      acc.totalCacheCreationTokens, acc.currentMonthCacheCreation
    );
    const tqIntraday = taskQuotaIntradayByAccount?.[acc.accountScopeKey] || null;
    acc.intradayBackfill = {
      bucketMinutes: 1,
      todayKey,
      yesterdayKey,
      hasHistoryBeforeToday: Boolean(acc._hasHistoryBeforeToday || tqIntraday?.hasHistoryBeforeToday),
      todayTokenBuckets1m: acc._intradayTodayTok1m,
      yesterdayTokenBuckets1m: acc._intradayYesterdayTok1m,
      todayQuota5hBuckets1m: tqIntraday?.todayQuota5hBuckets1m || {},
      todayQuota7dBuckets1m: tqIntraday?.todayQuota7dBuckets1m || {},
      yesterdayQuota5hBuckets1m: tqIntraday?.yesterdayQuota5hBuckets1m || {},
      yesterdayQuota7dBuckets1m: tqIntraday?.yesterdayQuota7dBuckets1m || {},
      todayQuota5hTotal: tqIntraday?.todayQuota5hTotal || 0,
      todayQuota7dTotal: tqIntraday?.todayQuota7dTotal || 0,
      yesterdayQuota5hTotal: tqIntraday?.yesterdayQuota5hTotal || 0,
      yesterdayQuota7dTotal: tqIntraday?.yesterdayQuota7dTotal || 0
    };
    delete acc._convIds;
    delete acc._cacheAcc;
    delete acc._monthCacheAcc;
    delete acc._calls;
    delete acc._monthCalls;
    delete acc._desktopCalls;
    delete acc._cliCalls;
    delete acc._intradayTodayTok1m;
    delete acc._intradayYesterdayTok1m;
    delete acc._hasHistoryBeforeToday;
  }

  // 构建严格“未归属历史”视图：严格遵循「全量 - SUM(已归属账号)」守恒公式
  const unattributed = ensureAcct('unattributed');
  unattributed.unattributedReasonCounts = {};
  unattributed.unattributedReasonTokens = {};

  const subtractSourceDailyMap = (fullMap, attrMap, targetMap) => {
    for (const [dKey, rec] of Object.entries(fullMap || {})) {
      if (!rec || typeof rec !== 'object') continue;
      const attr = attrMap[dKey] || { input: 0, cacheWrite: 0, cache: 0, output: 0, total: 0, steps: 0 };
      const remInp = Math.max(0, Number(rec.input || 0) - attr.input);
      const remCw = Math.max(0, Number(rec.cacheWrite || 0) - Number(attr.cacheWrite || 0));
      const remCap = Math.max(0, Number(rec.cache || 0) - attr.cache);
      const remOut = Math.max(0, Number(rec.output || 0) - attr.output);
      const remTot = Math.max(0, Number(rec.total || 0) - attr.total);
      const remSteps = Math.max(0, Number(rec.steps || rec.conversations || 0) - attr.steps);
      if (remTot <= 0 && remSteps <= 0) continue;
      targetMap[dKey] = {
        input: remInp,
        ...(remCw > 0 ? { cacheWrite: remCw } : {}),
        cache: remCap,
        output: remOut,
        total: remTot,
        steps: remSteps
      };
    }
  };

  subtractSourceDailyMap(dailyMapAll, attributedByDayAll, unattributed.dailyMap);
  unattributed.dailyMapBySource.all = unattributed.dailyMap;
  subtractSourceDailyMap(mergedDesktop, attributedByDayDesktop, unattributed.dailyMapBySource.desktop);
  subtractSourceDailyMap(mergedCli, attributedByDayCli, unattributed.dailyMapBySource.cli);
  unattributed.dailyMapBySource.legacyUnallocated = { ...(mergedLegacyUnallocated || {}) };

  for (const [dKey, rec] of Object.entries(unattributed.dailyMap)) {
    if (!unattributed.firstUseDate || dKey < unattributed.firstUseDate) unattributed.firstUseDate = dKey;
    unattributed.totalInputTokens += rec.input;
    unattributed.totalCacheCreationTokens += Number(rec.cacheWrite || 0);
    unattributed.totalCacheTokens += rec.cache;
    unattributed.totalOutputTokens += rec.output;
    unattributed.totalTokens += rec.total;
    unattributed.callCount += rec.steps;
    unattributed.totalSteps += rec.steps;
    if (dKey === todayKey) unattributed.todayTokens += rec.total;
    if (dKey.startsWith(monthPrefix)) {
      unattributed.monthTokens += rec.total;
      unattributed.currentMonthInput += rec.input;
      unattributed.currentMonthCacheCreation += Number(rec.cacheWrite || 0);
      unattributed.currentMonthCache += rec.cache;
      unattributed.currentMonthOutput += rec.output;
    }
    if (dKey.startsWith(yearPrefix)) unattributed.yearTokens += rec.total;
  }

  const subtractSourceModelMap = (srcName, authDailyMap) => {
    const fullSrcModel = dailyModelMapBySource?.[srcName] || {};
    const attrSrcModel = attributedModelByDay[srcName] || {};
    const out = {};
    for (const [dKey, authRec] of Object.entries(authDailyMap || {})) {
      if (!authRec || authRec.total <= 0) continue;
      const fullDay = fullSrcModel[dKey] || {};
      const attrDay = attrSrcModel[dKey] || {};
      const dayOut = {};
      let sumTot = 0, sumInp = 0, sumCw = 0, sumCap = 0, sumOut = 0, sumSteps = 0;
      for (const [vKey, fRec] of Object.entries(fullDay)) {
        const aRec = attrDay[vKey] || { total: 0, input: 0, cacheWrite: 0, cache: 0, output: 0, steps: 0 };
        const rTot = Math.max(0, Number(fRec.total || 0) - aRec.total);
        if (rTot <= 0) continue;
        const rInp = Math.max(0, Number(fRec.input || 0) - aRec.input);
        const rCw = Math.max(0, Number(fRec.cacheWrite || 0) - Number(aRec.cacheWrite || 0));
        const rCap = Math.max(0, Number(fRec.cache || 0) - aRec.cache);
        const rOut = Math.max(0, Number(fRec.output || 0) - aRec.output);
        const rStp = Math.max(0, Number(fRec.steps || 0) - aRec.steps);
        dayOut[vKey] = {
          total: rTot,
          input: rInp,
          ...(rCw > 0 ? { cacheWrite: rCw } : {}),
          output: rOut,
          cache: rCap,
          steps: rStp
        };
        if (modelMetaByKey?.[vKey]) unattributed.modelMetaByKey[vKey] = modelMetaByKey[vKey];
        sumTot += rTot; sumInp += rInp; sumCw += rCw; sumCap += rCap; sumOut += rOut; sumSteps += rStp;
      }
      const diffTot = Math.max(0, authRec.total - sumTot);
      if (diffTot > 0) {
        if (!dayOut[UNATTRIBUTED_MODEL_KEY]) {
          dayOut[UNATTRIBUTED_MODEL_KEY] = { total: 0, input: 0, output: 0, cache: 0, steps: 0 };
        }
        dayOut[UNATTRIBUTED_MODEL_KEY].total += diffTot;
        dayOut[UNATTRIBUTED_MODEL_KEY].input += Math.max(0, authRec.input - sumInp);
        const diffCw = Math.max(0, Number(authRec.cacheWrite || 0) - sumCw);
        if (diffCw > 0) {
          dayOut[UNATTRIBUTED_MODEL_KEY].cacheWrite = (dayOut[UNATTRIBUTED_MODEL_KEY].cacheWrite || 0) + diffCw;
        }
        dayOut[UNATTRIBUTED_MODEL_KEY].cache += Math.max(0, authRec.cache - sumCap);
        dayOut[UNATTRIBUTED_MODEL_KEY].output += Math.max(0, authRec.output - sumOut);
        dayOut[UNATTRIBUTED_MODEL_KEY].steps += Math.max(0, authRec.steps - sumSteps);
      }
      if (Object.keys(dayOut).length > 0) out[dKey] = dayOut;
    }
    unattributed.dailyModelMapBySource[srcName] = out;
  };
  subtractSourceModelMap('all', unattributed.dailyMapBySource.all);
  subtractSourceModelMap('desktop', unattributed.dailyMapBySource.desktop);
  subtractSourceModelMap('cli', unattributed.dailyMapBySource.cli);

  const unattrCalls = [], unattrMonthCalls = [], unattrDesktopCalls = [], unattrCliCalls = [];
  for (const { call, dKey, tot } of unattributedCallsMap.values()) {
    const rawUnattrSrc = String(call.source || '').trim().toLowerCase();
    const reason = call.unattributedReason || (rawUnattrSrc === 'ide' ? 'unverified_source_ide' : 'before_account_tracking');
    unattributed.unattributedReasonCounts[reason] = (unattributed.unattributedReasonCounts[reason] || 0) + 1;
    unattributed.unattributedReasonTokens[reason] = (unattributed.unattributedReasonTokens[reason] || 0) + tot;
    unattrCalls.push(call);
    if (dKey.startsWith(monthPrefix)) unattrMonthCalls.push(call);
    if (rawUnattrSrc === 'cli') unattrCliCalls.push(call);
    else unattrDesktopCalls.push(call);
  }

  unattributed.activeDaysCount = Object.keys(unattributed.dailyMap).length;
  unattributed.totalConversations = Math.max(0, (Number(totalConversationsAll) || unattributed.activeDaysCount) - attributedConvIds.size);
  unattributed.cacheReadStats = summarizeDailyMapCacheStats(unattributed.dailyMap);
  unattributed.currentMonthCacheReadStats = summarizeDailyMapCacheStats(unattributed.dailyMap, monthPrefix);
  unattributed.cacheReadStatsBySource = {
    all: unattributed.cacheReadStats,
    desktop: summarizeDailyMapCacheStats(unattributed.dailyMapBySource.desktop),
    cli: summarizeDailyMapCacheStats(unattributed.dailyMapBySource.cli)
  };
  unattributed.currentMonthCacheReadStatsBySource = {
    all: unattributed.currentMonthCacheReadStats,
    desktop: summarizeDailyMapCacheStats(unattributed.dailyMapBySource.desktop, monthPrefix),
    cli: summarizeDailyMapCacheStats(unattributed.dailyMapBySource.cli, monthPrefix)
  };
  unattributed.costEstimate = summarizeApiCost(
    unattrCalls,
    unpricedSummaryBySource?.all?.count || 0,
    unpricedSummaryBySource?.all?.reasons || {},
    unpricedSummaryBySource?.all?.tokens || 0
  );
  unattributed.costEstimateCurrentMonth = summarizeApiCost(
    unattrMonthCalls,
    unpricedSummaryBySource?.currentMonth?.count || 0,
    unpricedSummaryBySource?.currentMonth?.reasons || {},
    unpricedSummaryBySource?.currentMonth?.tokens || 0
  );
  unattributed.costEstimateBySource = {
    all: unattributed.costEstimate,
    desktop: summarizeApiCost(
      unattrDesktopCalls,
      unpricedSummaryBySource?.desktop?.count || 0,
      unpricedSummaryBySource?.desktop?.reasons || {},
      unpricedSummaryBySource?.desktop?.tokens || 0
    ),
    cli: summarizeApiCost(
      unattrCliCalls,
      unpricedSummaryBySource?.cli?.count || 0,
      unpricedSummaryBySource?.cli?.reasons || {},
      unpricedSummaryBySource?.cli?.tokens || 0
    )
  };
  unattributed.referenceCost = buildRefCostBundle(
    unattributed.totalInputTokens, unattributed.totalOutputTokens, unattributed.totalCacheTokens, unattributed.totalTokens,
    unattributed.currentMonthInput, unattributed.currentMonthOutput, unattributed.currentMonthCache, unattributed.monthTokens,
    unattributed.costEstimate, unattributed.costEstimateCurrentMonth,
    unattributed.totalCacheCreationTokens, unattributed.currentMonthCacheCreation
  );
  delete unattributed._convIds;
  delete unattributed._cacheAcc;
  delete unattributed._monthCacheAcc;
  delete unattributed._calls;
  delete unattributed._monthCalls;
  delete unattributed._desktopCalls;
  delete unattributed._cliCalls;
  delete unattributed._intradayTodayTok1m;
  delete unattributed._intradayYesterdayTok1m;
  delete unattributed._hasHistoryBeforeToday;

  return {
    byAccount,
    unattributed
  };
}

/**
 * 同一账本最多保留最近 N=3 份归属纠偏备份：
 * 1 份用于最近一次变更的即时回滚，另 2 份覆盖跨版本纠偏迁移，避免多实例与周期扫描导致磁盘无限膨胀。
 */
const MAX_LEDGER_REPAIR_BACKUPS = 3;
const LEDGER_BACKUP_CLEANUP_MARKER_VERSION = '0.8.9';

/**
 * 列出指定账本对应的 .bak-pre-elv89-* 备份文件（仅普通文件、防符号链接并按时间从新到旧排序）
 */
function listLedgerRepairBackups(resolvedLedgerPath, fsImpl = fs) {
  const dir = path.dirname(resolvedLedgerPath);
  const prefix = `${path.basename(resolvedLedgerPath)}.bak-pre-elv89-`;
  if (!fsImpl.existsSync(dir)) return [];
  const entries = fsImpl.readdirSync(dir, { withFileTypes: true });
  const items = [];
  for (const entry of entries) {
    const name = typeof entry === 'string' ? entry : entry.name;
    if (typeof name !== 'string' || !name.startsWith(prefix) || path.basename(name) !== name) continue;
    if (typeof entry !== 'string' && typeof entry.isFile === 'function' && !entry.isFile()) continue;
    const fullPath = path.join(dir, name);
    const suffix = name.slice(prefix.length);
    const numericTs = /^\d{10,16}$/.test(suffix) ? Number(suffix) : NaN;
    let mtimeMs = 0;
    let size = 0;
    try {
      const lst = typeof fsImpl.lstatSync === 'function' ? fsImpl.lstatSync(fullPath) : fsImpl.statSync(fullPath);
      if (lst && ((typeof lst.isSymbolicLink === 'function' && lst.isSymbolicLink()) || (typeof lst.isFile === 'function' && !lst.isFile()))) {
        continue;
      }
      mtimeMs = Number(lst.mtimeMs) || 0;
      size = Number(lst.size) || 0;
    } catch {
      continue;
    }
    items.push({ name, path: fullPath, numericTs, mtimeMs, size });
  }
  items.sort((a, b) => {
    const aHasTs = Number.isFinite(a.numericTs);
    const bHasTs = Number.isFinite(b.numericTs);
    if (aHasTs && bHasTs && b.numericTs !== a.numericTs) return b.numericTs - a.numericTs;
    if (b.mtimeMs !== a.mtimeMs) return b.mtimeMs - a.mtimeMs;
    return b.name.localeCompare(a.name);
  });
  return items;
}

/**
 * 裁剪同一账本的历史备份，只保留最新的 keep 份
 */
function pruneLedgerRepairBackups(resolvedLedgerPath, { keep = MAX_LEDGER_REPAIR_BACKUPS, fs: fsImpl = fs } = {}) {
  const parsedKeep = parseCollStrictNum(keep);
  const keepCount = Math.max(0, parsedKeep !== null ? Math.floor(parsedKeep) : MAX_LEDGER_REPAIR_BACKUPS);
  const all = listLedgerRepairBackups(resolvedLedgerPath, fsImpl);
  const kept = all.slice(0, keepCount);
  const toRemove = all.slice(keepCount);
  const removed = [];
  let removedBytes = 0;
  for (const item of toRemove) {
    try {
      fsImpl.unlinkSync(item.path);
      removed.push(item.path);
      removedBytes += item.size;
    } catch { }
  }
  return {
    totalBefore: all.length,
    keptCount: kept.length,
    keptPaths: kept.map(x => x.path),
    removedCount: removed.length,
    removedPaths: removed,
    removedBytes
  };
}

/**
 * 升级时清理历史堆积的 .bak-pre-elv89-* 备份，只保留最新 1 份
 */
function cleanupUpgradeLedgerBackups({
  agDir = null,
  ledgerPath = null,
  stateDir = null,
  keep = 1,
  force = false,
  readOnly = false,
  fs: fsImpl = fs
} = {}) {
  const targetDir = ledgerPath || agDir;
  const resolvedLedgerPath = path.resolve(getPricingLedgerPath(targetDir));
  if (readOnly) {
    return { ok: true, skipped: true, reason: 'read_only', ledgerPath: resolvedLedgerPath, removedCount: 0 };
  }
  const markerDir = stateDir || path.dirname(resolvedLedgerPath);
  const markerPath = path.join(markerDir, '.pricing_ledger_backup_cleanup_v1.json');

  try {
    if (!force && fsImpl.existsSync(markerPath)) {
      const parsed = JSON.parse(fsImpl.readFileSync(markerPath, 'utf8'));
      if (parsed && parsed.cleanedVersion === LEDGER_BACKUP_CLEANUP_MARKER_VERSION &&
        parsed.ledgerPath === resolvedLedgerPath) {
        return { ok: true, skipped: true, reason: 'already_cleaned', ledgerPath: resolvedLedgerPath, removedCount: 0 };
      }
    }
  } catch { }

  const existing = listLedgerRepairBackups(resolvedLedgerPath, fsImpl);
  if (existing.length <= Math.max(1, keep) && !force) {
    return {
      ok: true,
      skipped: false,
      ledgerPath: resolvedLedgerPath,
      totalBefore: existing.length,
      keptCount: existing.length,
      removedCount: 0,
      removedPaths: [],
      removedBytes: 0
    };
  }

  const pruneRes = pruneLedgerRepairBackups(resolvedLedgerPath, { keep, fs: fsImpl });
  try {
    fsImpl.mkdirSync(markerDir, { recursive: true });
    fsImpl.writeFileSync(markerPath, JSON.stringify({
      cleanedVersion: LEDGER_BACKUP_CLEANUP_MARKER_VERSION,
      ledgerPath: resolvedLedgerPath,
      cleanedAt: new Date().toISOString(),
      keptPaths: pruneRes.keptPaths,
      removedCount: pruneRes.removedCount
    }, null, 2));
  } catch { }

  return {
    ok: true,
    skipped: false,
    ledgerPath: resolvedLedgerPath,
    ...pruneRes
  };
}

/**
 * 幂等账本账号归属迁移与纠偏：
 * - 仅在账本内容确实发生变化时才对原 pricing_ledger_v1.json 做 .bak 备份，并按 N=3 上限轮转清理；
 * - 对带有精确时间戳且落在单一已核实 accountSessions 窗口内的记录准确归属；
 * - 剥离早于追踪起点、缺时间戳、IDE 未核实或跨切号边界却被错误标为当前账号的 accountScopeKey；
 * - 写入 attributionRepairVersion: CURRENT_ATTRIBUTION_REPAIR_VERSION，多次执行保持幂等不重复计数。
 */
function recordAttributionBucketCount(counts, rec) {
  if (!rec || typeof rec !== 'object') return;
  counts.total += 1;
  const sk = isValidAccountScopeKey(rec.accountScopeKey) && rec.accountAttributionConfidence !== 'unattributed'
    ? rec.accountScopeKey.trim()
    : null;
  if (sk) counts.attributed[sk] = (counts.attributed[sk] || 0) + 1;
  else counts.unattributed += 1;
}

/**
 * 评估单条账本调用的账号归属纠偏结果（供 SQLite 流式扫描与 JSON 兜底路径共享，确保口径完全一致）。
 */
function evaluateCallAttributionRepair(rec, { force = false, accountSessions = [] } = {}) {
  if (!rec || typeof rec !== 'object') {
    return { skipped: true, nextRec: rec, changed: false, updatedDelta: 0, clearedDelta: 0, attributedOrFixedDelta: 0, unattributedReason: null };
  }
  if (!force && rec.attributionRepairVersion === CURRENT_ATTRIBUTION_REPAIR_VERSION) {
    return { skipped: true, nextRec: rec, changed: false, updatedDelta: 0, clearedDelta: 0, attributedOrFixedDelta: 0, unattributedReason: null };
  }

  const copy = { ...rec };
  const curScope = isValidAccountScopeKey(copy.accountScopeKey) && copy.accountAttributionConfidence !== 'unattributed'
    ? copy.accountScopeKey.trim()
    : null;

  // 保护近期（3分钟内）实时确认的新增调用，避免在 transcript 落盘前或窗口同步间隙被误清除
  if (!force && isLiveProtectedAttributionRecord(copy)) {
    return { skipped: true, nextRec: copy, changed: false, updatedDelta: 0, clearedDelta: 0, attributedOrFixedDelta: 0, unattributedReason: null };
  }

  // 显式保留用户/实验硬绑定的账号记录（keepalive / explicit email），其余均依据权威时间戳严格复核
  if (copy.isKeepalive && curScope && copy.accountAttributionConfidence === 'keepalive_bound') {
    let changed = false;
    if (copy.attributionRepairVersion !== CURRENT_ATTRIBUTION_REPAIR_VERSION) {
      copy.attributionRepairVersion = CURRENT_ATTRIBUTION_REPAIR_VERSION;
      changed = true;
    }
    return { skipped: false, nextRec: copy, changed, updatedDelta: 0, clearedDelta: 0, attributedOrFixedDelta: 0, unattributedReason: null };
  }

  if (copy.accountEmail && typeof copy.accountEmail === 'string' && copy.accountEmail.includes('@')) {
    const nextScopeKey = buildAccountScopeKey(copy.accountEmail);
    const nextEvidence = copy.accountAttributionEvidence || 'call_account_email';
    const changed = (
      copy.accountScopeKey !== nextScopeKey ||
      copy.accountAttributionConfidence !== 'explicit_account_email' ||
      copy.accountAttributionEvidence !== nextEvidence ||
      copy.unattributedReason !== undefined ||
      copy.attributionRepairVersion !== CURRENT_ATTRIBUTION_REPAIR_VERSION
    );
    copy.accountScopeKey = nextScopeKey;
    copy.accountAttributionConfidence = 'explicit_account_email';
    copy.accountAttributionEvidence = nextEvidence;
    delete copy.unattributedReason;
    copy.attributionRepairVersion = CURRENT_ATTRIBUTION_REPAIR_VERSION;
    return {
      skipped: false,
      nextRec: copy,
      changed,
      updatedDelta: curScope !== copy.accountScopeKey ? 1 : 0,
      clearedDelta: 0,
      attributedOrFixedDelta: 0,
      unattributedReason: null
    };
  }

  const { startMs, endMs } = extractCallTimeBoundsMs(copy);
  const src = String(copy.source || 'desktop').toLowerCase();
  let verdict;
  if (src === 'ide') {
    verdict = { accountScopeKey: null, confidence: 'unattributed', unattributedReason: 'unverified_source_ide' };
  } else if (startMs != null) {
    verdict = matchTimestampAgainstSessions(startMs, endMs, src, accountSessions);
  } else {
    verdict = { accountScopeKey: null, confidence: 'unattributed', unattributedReason: 'missing_request_timestamp' };
  }

  let changed = false;
  let updatedDelta = 0;
  let clearedDelta = 0;
  let attributedOrFixedDelta = 0;
  let unattributedReason = null;

  if (verdict.accountScopeKey) {
    const nextEvidence = verdict.evidence || 'session_window_repair';
    if (curScope !== verdict.accountScopeKey || copy.accountAttributionConfidence !== 'repaired_session_window') {
      attributedOrFixedDelta = 1;
      updatedDelta = 1;
      changed = true;
    } else if (
      copy.accountAttributionEvidence !== nextEvidence ||
      copy.unattributedReason !== undefined ||
      copy.attributionRepairVersion !== CURRENT_ATTRIBUTION_REPAIR_VERSION
    ) {
      changed = true;
    }
    copy.accountScopeKey = verdict.accountScopeKey;
    copy.accountAttributionConfidence = 'repaired_session_window';
    copy.accountAttributionEvidence = nextEvidence;
    delete copy.unattributedReason;
  } else {
    const nextReason = verdict.unattributedReason || 'before_account_tracking';
    if (curScope) {
      clearedDelta = 1;
      updatedDelta = 1;
      changed = true;
    } else if (copy.accountAttributionConfidence !== 'unattributed' || !copy.unattributedReason) {
      updatedDelta = 1;
      changed = true;
    } else if (
      copy.accountScopeKey !== undefined ||
      copy.accountAttributionEvidence !== undefined ||
      copy.unattributedReason !== nextReason ||
      copy.attributionRepairVersion !== CURRENT_ATTRIBUTION_REPAIR_VERSION
    ) {
      changed = true;
    }
    delete copy.accountScopeKey;
    copy.accountAttributionConfidence = 'unattributed';
    copy.unattributedReason = nextReason;
    delete copy.accountAttributionEvidence;
    unattributedReason = copy.unattributedReason;
  }

  copy.attributionRepairVersion = CURRENT_ATTRIBUTION_REPAIR_VERSION;
  return {
    skipped: false,
    nextRec: copy,
    changed,
    updatedDelta,
    clearedDelta,
    attributedOrFixedDelta,
    unattributedReason
  };
}

function buildRepairAndMigrateLedgerExecutor({
  agDir = null,
  ledgerPath = null,
  accountSessions = [],
  force = false,
  dryRun = false,
  backupSuffix = null,
  maxBackups = MAX_LEDGER_REPAIR_BACKUPS,
  stateDir = null,
  disableSqlite = false
} = {}) {
  const targetDir = ledgerPath || agDir;
  const resolvedLedgerPath = path.resolve(getPricingLedgerPath(targetDir));

  const runLocked = () => {
    if (!dryRun) {
      try {
        cleanupUpgradeLedgerBackups({ agDir, ledgerPath, stateDir, keep: 1 });
      } catch { }
    }
    const cacheKey = normalizeLedgerKey(resolvedLedgerPath);
    ledgerCacheByPath.delete(cacheKey);
    const safeSuffix = sanitizeBackupSuffix(backupSuffix);

    // SQLite 流式归属纠偏热路径：单遍 O(1) 堆内存扫描 + 零峰值流式备份 + 仅 O(K) 局部 upsert 写回脏行
    if (!disableSqlite && !isFsMonkeyPatched()) {
      const mig = ensureSqliteLedgerMigratedSync(resolvedLedgerPath, {
        minBytes: SQLITE_LEDGER_AUTO_MIGRATE_BYTES,
        readOnly: Boolean(dryRun)
      });
      if (mig && mig.ok) {
        const before = { total: 0, attributed: {}, unattributed: 0 };
        const after = { total: 0, attributed: {}, unattributed: 0 };
        let updatedCount = 0;
        let clearedCount = 0;
        let attributedOrFixedCount = 0;
        let hasContentChange = false;
        const unattributedReasons = {};
        const dirtyUpserts = [];

        const streamRes = forEachSqliteLedgerHotCallsSync(resolvedLedgerPath, {}, (rec, k) => {
          if (!rec || typeof rec !== 'object') return;
          recordAttributionBucketCount(before, rec);
          const ev = evaluateCallAttributionRepair(rec, { force, accountSessions });
          recordAttributionBucketCount(after, ev.nextRec);
          if (ev.updatedDelta) updatedCount += ev.updatedDelta;
          if (ev.clearedDelta) clearedCount += ev.clearedDelta;
          if (ev.attributedOrFixedDelta) attributedOrFixedCount += ev.attributedOrFixedDelta;
          if (ev.unattributedReason) {
            unattributedReasons[ev.unattributedReason] = (unattributedReasons[ev.unattributedReason] || 0) + 1;
          }
          if (ev.changed) {
            hasContentChange = true;
            dirtyUpserts.push({ key: k, value: ev.nextRec });
          }
        });

        if (streamRes && streamRes.ok) {
          incrementalReadStats.sqliteStreamingRepairs = (incrementalReadStats.sqliteStreamingRepairs || 0) + 1;
          const shouldSave = !dryRun && hasContentChange;
          let backupPath = null;
          let prunedBackups = null;

          if (shouldSave) {
            const existingBackups = (!force && !safeSuffix)
              ? listLedgerRepairBackups(resolvedLedgerPath, fs)
              : [];
            if (existingBackups.length > 0) {
              backupPath = existingBackups[0].path;
              prunedBackups = pruneLedgerRepairBackups(resolvedLedgerPath, { keep: maxBackups });
            } else {
              const tsTag = safeSuffix || `${Date.now()}`;
              backupPath = `${resolvedLedgerPath}.bak-pre-elv89-${tsTag}`;
              const expRes = exportSqliteLedgerToJsonSync(resolvedLedgerPath, backupPath);
              if (!expRes || !expRes.ok) {
                return { ok: false, error: expRes?.error || 'SQLite 账本流式备份失败', backupPath };
              }
              prunedBackups = pruneLedgerRepairBackups(resolvedLedgerPath, { keep: maxBackups });
            }

            const upRes = upsertSqliteLedgerCallsSync(resolvedLedgerPath, {
              upserts: dirtyUpserts,
              deletes: [],
              version: streamRes.version || '1.0.0',
              updatedAt: new Date().toISOString()
            });
            if (!upRes || !upRes.ok) {
              return { ok: false, error: upRes?.error || '修正后的 SQLite 账本增量保存失败', backupPath };
            }
            ledgerCacheByPath.delete(cacheKey);
            ledgerCascadeIndexMemCache.delete(cacheKey);
            cachedAccountApiUsageSummary = { sig: '', atMs: 0, value: null };
            cachedTokenHistoryAt = 0;
          }

          return {
            ok: true,
            dryRun: Boolean(dryRun),
            changed: hasContentChange,
            ledgerPath: resolvedLedgerPath,
            backupPath,
            prunedBackups,
            updatedCount,
            clearedCount,
            attributedOrFixedCount,
            unattributedReasons,
            before,
            after
          };
        }
      }
    }

    const ledger = loadPricingLedger(targetDir, disableSqlite ? { disableSqlite: true } : undefined);
    if (!ledger || ledger.__corrupted || ledger.__unreadable) {
      return { ok: false, error: ledger?.__error || '账本不可读或已损坏' };
    }
    const calls = ledger.calls || {};
    const nextCalls = { ...calls };

    const before = { total: 0, attributed: {}, unattributed: 0 };
    const after = { total: 0, attributed: {}, unattributed: 0 };
    let updatedCount = 0;
    let clearedCount = 0;
    let attributedOrFixedCount = 0;
    let hasContentChange = false;
    const unattributedReasons = {};

    for (const [k, rec] of Object.entries(calls)) {
      if (!rec || typeof rec !== 'object') continue;
      recordAttributionBucketCount(before, rec);
      const ev = evaluateCallAttributionRepair(rec, { force, accountSessions });
      nextCalls[k] = ev.nextRec;
      recordAttributionBucketCount(after, ev.nextRec);
      if (ev.updatedDelta) updatedCount += ev.updatedDelta;
      if (ev.clearedDelta) clearedCount += ev.clearedDelta;
      if (ev.attributedOrFixedDelta) attributedOrFixedCount += ev.attributedOrFixedDelta;
      if (ev.unattributedReason) {
        unattributedReasons[ev.unattributedReason] = (unattributedReasons[ev.unattributedReason] || 0) + 1;
      }
      if (ev.changed) hasContentChange = true;
    }

    const shouldSave = !dryRun && hasContentChange;
    let backupPath = null;
    let prunedBackups = null;
    if (shouldSave) {
      const isSqliteSource = Boolean(ledger.__fromSqlite);
      if (isSqliteSource || fs.existsSync(resolvedLedgerPath)) {
        const existingBackups = (!force && !safeSuffix)
          ? listLedgerRepairBackups(resolvedLedgerPath, fs)
          : [];
        if (existingBackups.length > 0) {
          backupPath = existingBackups[0].path;
          prunedBackups = pruneLedgerRepairBackups(resolvedLedgerPath, { keep: maxBackups });
        } else {
          const tsTag = safeSuffix || `${Date.now()}`;
          backupPath = `${resolvedLedgerPath}.bak-pre-elv89-${tsTag}`;
          if (isSqliteSource) {
            writeMapJsonStreamingSync(
              backupPath,
              { version: ledger.version || '1.0.0', updatedAt: ledger.updatedAt || '' },
              'calls',
              calls
            );
          } else {
            fs.copyFileSync(resolvedLedgerPath, backupPath);
          }
          prunedBackups = pruneLedgerRepairBackups(resolvedLedgerPath, { keep: maxBackups });
        }
      }
      const draftLedger = {
        ...ledger,
        calls: nextCalls,
        updatedAt: new Date().toISOString()
      };
      const saveRes = savePricingLedger(draftLedger, targetDir);
      if (!saveRes.ok) {
        return { ok: false, error: saveRes.error || '修正后的账本保存失败', backupPath };
      }
      try {
        syncAccountLedgerPartitions(resolvedLedgerPath, nextCalls, fs);
      } catch { }
      cachedAccountApiUsageSummary = { sig: '', atMs: 0, value: null };
      cachedTokenHistoryAt = 0;
    }

    return {
      ok: true,
      dryRun: Boolean(dryRun),
      changed: hasContentChange,
      ledgerPath: resolvedLedgerPath,
      backupPath,
      prunedBackups,
      updatedCount,
      clearedCount,
      attributedOrFixedCount,
      unattributedReasons,
      before,
      after
    };
  };

  return { resolvedLedgerPath, runLocked };
}

function repairAndMigrateAccountLedger(options = {}) {
  const { resolvedLedgerPath, runLocked } = buildRepairAndMigrateLedgerExecutor(options);
  return withFileLockSync(resolvedLedgerPath, runLocked, options.lockOptions);
}

async function repairAndMigrateAccountLedgerAsync(options = {}) {
  const { resolvedLedgerPath, runLocked } = buildRepairAndMigrateLedgerExecutor(options);
  return withFileLockAsync(resolvedLedgerPath, runLocked, options.lockOptions);
}

/**
 * 查询某账号在某模型共享池与指定时间区间内的本地实测消耗（用于配额变化对照使用）
 */
function summarizeAccountWindowUsage({ agDir, ledgerPath, accountScopeKey, poolKey, startMs, endMs, disableSqlite = false, fs: customFs = null } = {}) {
  const targetDir = ledgerPath || agDir;
  const resolvedLedgerPath = path.resolve(getPricingLedgerPath(targetDir));
  const start = Number(startMs) || 0;
  const end = Number(endMs) || Date.now();
  let requestCount = 0;
  let uncachedInputTokens = 0;
  let cacheCreationTokens = 0;
  let cacheReadTokens = 0;
  let outputTokens = 0;
  let totalTokens = 0;
  let costUsd = 0;
  let keepaliveRequests = 0;
  let keepaliveTokens = 0;

  const targetScopeLower = accountScopeKey ? String(accountScopeKey).trim().toLowerCase() : '';
  const ingestCall = (call) => {
    if (!call || typeof call !== 'object') return;
    if (targetScopeLower && String(call.accountScopeKey || '').trim().toLowerCase() !== targetScopeLower) return;
    if (call.accountAttributionConfidence === 'unattributed') return;
    const ts = getCallSortTimestamp(call);
    if (!Number.isFinite(ts) || ts <= 0 || ts < start || ts > end) return;
    if (poolKey) {
      const modelHint = call.modelLabel || extractModelString(call) || call.model || '';
      const sharedKey = typeof getSharedQuotaGroupKey === 'function' ? getSharedQuotaGroupKey(call, modelHint) : null;
      const singlePoolKey = typeof getModelPoolKey === 'function' ? getModelPoolKey(call, modelHint) : null;
      if (sharedKey !== poolKey && singlePoolKey !== poolKey) return;
    }
    const u = getCallTokenBreakdown(call);
    const tot = u.tot || (u.inp + u.cacheWrite + u.cap + u.out);
    requestCount += 1;
    uncachedInputTokens += u.inp;
    cacheCreationTokens += u.cacheWrite;
    cacheReadTokens += u.cap;
    outputTokens += u.out;
    totalTokens += tot;
    costUsd += resolveLedgerCallCostUsd(call);
    if (call.isKeepalive) {
      keepaliveRequests += 1;
      keepaliveTokens += tot;
    }
  };

  let usedSqliteWindow = false;
  if (!customFs && !disableSqlite && !isFsMonkeyPatched()) {
    const sqlRes = forEachSqliteLedgerCallsInWindowSync(
      resolvedLedgerPath,
      {
        accountScopeKey: accountScopeKey || '',
        startMs: start,
        endMs: end,
        includeColdArchive: true,
        requireHot: true
      },
      (call) => ingestCall(call)
    );
    if (sqlRes && sqlRes.ok && sqlRes.hotOk) {
      usedSqliteWindow = true;
      incrementalReadStats.sqliteWindowQueries = (incrementalReadStats.sqliteWindowQueries || 0) + 1;
    }
  }

  if (!usedSqliteWindow) {
    const ledger = loadPricingLedger(targetDir, {
      ...(customFs ? { fs: customFs } : {}),
      ...(disableSqlite ? { disableSqlite: true } : {}),
      readOnly: true
    });
    const seenKeys = new Set();
    const callsObj = ledger?.calls && typeof ledger.calls === 'object' ? ledger.calls : null;
    if (callsObj) {
      for (const key in callsObj) {
        if (!Object.prototype.hasOwnProperty.call(callsObj, key)) continue;
        seenKeys.add(key);
        ingestCall(callsObj[key]);
      }
    }
    if (!customFs && !disableSqlite && !isFsMonkeyPatched()) {
      forEachSqliteLedgerCallsInWindowSync(
        resolvedLedgerPath,
        {
          accountScopeKey: accountScopeKey || '',
          startMs: start,
          endMs: end,
          includeHot: false,
          includeColdArchive: true
        },
        (call, key) => {
          if (!seenKeys.has(key)) ingestCall(call);
        }
      );
    }
  }

  return {
    requestCount,
    uncachedInputTokens,
    cacheCreationTokens,
    cacheReadTokens,
    outputTokens,
    totalTokens,
    costUsd: Number(costUsd.toFixed(4)),
    keepaliveRequests,
    keepaliveTokens
  };
}

// ============================================================================
// 用户自定义订阅配置与插件栏偏好持久化（按账号隔离 + default 回退 + 损坏自愈）
// ============================================================================
function getCustomPlanPath(overridePathOrDir) {
  if (overridePathOrDir) {
    if (overridePathOrDir.endsWith('.json')) return overridePathOrDir;
    return path.join(overridePathOrDir, 'custom_plan_v1.json');
  }
  if (process.env.AG_DIR) {
    return path.join(process.env.AG_DIR, 'custom_plan_v1.json');
  }
  const home = process.env.USERPROFILE || os.homedir();
  return path.join(home, '.gemini', 'antigravity', 'custom_plan_v1.json');
}

const SESSION_STATUS_VALID_VALUES = new Set([
  'draft', 'todo', 'in_progress', 'in_review', 'completed', 'shipped', 'canceled', 'paused', 'blocked'
]);
const SESSION_STATUS_MAX_ENTRIES = 1000;

function getSessionStatusStorePath(overridePathOrDir) {
  const customPlanPath = getCustomPlanPath(overridePathOrDir);
  return path.join(path.dirname(customPlanPath), 'session_status_v1.json');
}

function normalizeSessionStatusKey(rawId) {
  const sid = String(rawId || '').trim();
  if (!sid || sid.length > 160) return '';
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sid)) {
    return sid.toLowerCase();
  }
  return sid;
}

function sanitizeSessionStatusMap(rawMap) {
  if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return {};
  const deduped = new Map();
  for (const [rawId, rawVal] of Object.entries(rawMap)) {
    const sid = normalizeSessionStatusKey(rawId);
    if (!sid) continue;
    const rawStatus = typeof rawVal === 'string'
      ? rawVal.trim()
      : (rawVal && typeof rawVal === 'object' ? String(rawVal.status || '').trim() : '');
    if (!SESSION_STATUS_VALID_VALUES.has(rawStatus)) continue;
    const rawTs = (rawVal && typeof rawVal === 'object') ? Number(rawVal.updatedAt) : NaN;
    const updatedAt = Number.isFinite(rawTs) && rawTs > 0 ? Math.round(rawTs) : 0;
    const rawSource = (rawVal && typeof rawVal === 'object' && typeof rawVal.source === 'string')
      ? rawVal.source.trim().toLowerCase()
      : '';
    const source = (rawSource === 'auto' || rawSource === 'manual') ? rawSource : '';
    const record = source ? { status: rawStatus, updatedAt, source } : { status: rawStatus, updatedAt };
    const prev = deduped.get(sid);
    const prevTs = prev ? Number(prev.updatedAt || 0) : -1;
    if (
      !prev
      || updatedAt > prevTs
      || (updatedAt === prevTs && source === 'manual' && prev.source !== 'manual')
    ) {
      deduped.set(sid, record);
    }
  }
  const entries = Array.from(deduped.entries());
  if (entries.length > SESSION_STATUS_MAX_ENTRIES) {
    entries.sort((a, b) => Number(a[1].updatedAt || 0) - Number(b[1].updatedAt || 0));
    return Object.fromEntries(entries.slice(entries.length - SESSION_STATUS_MAX_ENTRIES));
  }
  return Object.fromEntries(entries);
}

function sanitizeSidebarStatusFilter(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  const seen = new Set();
  for (const item of rawList) {
    const st = String(item || '').trim();
    if (!SESSION_STATUS_VALID_VALUES.has(st) || seen.has(st)) continue;
    seen.add(st);
    out.push(st);
  }
  return out;
}

function loadSessionStatusStore(overridePathOrDir) {
  const p = getSessionStatusStorePath(overridePathOrDir);
  try {
    if (!fs.existsSync(p)) return { exists: false, map: {}, path: p };
    const readRes = safeReadJsonSync(p, null);
    if (!readRes.ok || !readRes.data || typeof readRes.data !== 'object' || Array.isArray(readRes.data)) {
      return { exists: true, map: {}, path: p };
    }
    const rawEntries = (readRes.data.entries && typeof readRes.data.entries === 'object' && !Array.isArray(readRes.data.entries))
      ? readRes.data.entries
      : readRes.data;
    return { exists: true, map: sanitizeSessionStatusMap(rawEntries), path: p };
  } catch {
    return { exists: false, map: {}, path: p };
  }
}

function saveSessionStatusStore(rawMap, overridePathOrDir) {
  const p = getSessionStatusStorePath(overridePathOrDir);
  const cleanMap = sanitizeSessionStatusMap(rawMap);
  const payload = {
    version: '1.0.0',
    updatedAt: new Date().toISOString(),
    entries: cleanMap
  };
  const res = safeWriteJsonSync(p, payload, {
    validate: (data) => data && typeof data === 'object' && data.entries && typeof data.entries === 'object' && !Array.isArray(data.entries)
  });
  if (!res.ok) {
    return { ok: false, error: res.error || '写入会话状态文件失败', path: p, map: cleanMap };
  }
  return { ok: true, path: p, map: cleanMap };
}

function sanitizeAccountPlanEntry(entry, accountKey = 'default') {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
  const out = { ...entry };
  out.account = String(entry.account || accountKey || 'default').trim().toLowerCase();

  // 1. 账号所在地区 (accountRegion / country)：独立保留，仅修改本地记录
  const rawAccReg = (typeof out.accountRegion === 'string' && out.accountRegion.trim())
    ? out.accountRegion.trim()
    : ((typeof out.country === 'string' && out.country.trim()) ? out.country.trim() : '');
  if (rawAccReg && !rawAccReg.includes('未知')) {
    out.accountRegion = rawAccReg;
    out.country = rawAccReg;
  } else {
    delete out.accountRegion;
    delete out.country;
  }

  // 2. 订阅国家 (subscriptionCountry / subscriptionRegion / region)：独立保留，可与账号所在地区不同
  const rawSubCountry = (typeof out.subscriptionCountry === 'string' && out.subscriptionCountry.trim())
    ? out.subscriptionCountry.trim()
    : ((typeof out.subscriptionRegion === 'string' && out.subscriptionRegion.trim())
      ? out.subscriptionRegion.trim()
      : ((typeof out.region === 'string' && out.region.trim()) ? out.region.trim() : ''));
  if (rawSubCountry && !rawSubCountry.includes('未知')) {
    out.subscriptionCountry = rawSubCountry;
    out.subscriptionRegion = rawSubCountry;
    out.region = rawSubCountry;
  } else {
    delete out.subscriptionCountry;
    delete out.subscriptionRegion;
    delete out.region;
  }

  // 3. 订阅币种 (subscriptionCurrency / currency)：独立保留，支持标记手动(custom)或自动(auto)来源
  const rawCur = (typeof out.subscriptionCurrency === 'string' && out.subscriptionCurrency.trim())
    ? out.subscriptionCurrency.trim()
    : ((typeof out.currency === 'string' && out.currency.trim()) ? out.currency.trim() : '');
  if (rawCur) {
    let cur = rawCur.toUpperCase();
    if (cur === 'NTD') cur = 'TWD';
    if (CURRENCY_SYMBOLS[cur]) {
      out.subscriptionCurrency = cur;
      out.currency = cur;
      if (!out.currencySymbol) out.currencySymbol = CURRENCY_SYMBOLS[cur];
    } else {
      delete out.subscriptionCurrency;
      delete out.currency;
      delete out.currencySymbol;
    }
  } else {
    delete out.subscriptionCurrency;
    delete out.currency;
    delete out.currencySymbol;
  }

  if (out.currencySource) {
    out.currencySource = String(out.currencySource).trim();
  }

  // 1. 先清洗校验实付金额 (actualPricePaid)，拒绝空白串与布尔（防 Number(false)===0 / Number(true)===1）
  const isStrictNumCandidate = (v) => v !== undefined && v !== null && typeof v !== 'boolean' && !(typeof v === 'string' && !v.trim());
  if (isStrictNumCandidate(out.actualPricePaid)) {
    const num = Number(out.actualPricePaid);
    if (Number.isFinite(num) && num >= 0) {
      out.actualPricePaid = num;
    } else {
      out.actualPricePaid = null;
    }
  } else {
    out.actualPricePaid = null;
  }

  // 2. 校验价格模式 (priceMode)
  if (out.priceMode === 'custom' || out.priceMode === 'preset') {
    // 保持用户显式模式
  } else if (out.priceSource === 'preset_region') {
    out.priceMode = 'preset';
  } else if (out.actualPricePaid !== null) {
    out.priceMode = 'custom';
  } else {
    out.priceMode = 'preset';
  }

  if (out.priceMode === 'custom' && out.actualPricePaid !== null) {
    out.customActualPrice = out.actualPricePaid;
  }

  if (isStrictNumCandidate(out.customActualPrice)) {
    const cNum = Number(out.customActualPrice);
    if (Number.isFinite(cNum) && cNum >= 0) {
      out.customActualPrice = cNum;
    } else {
      delete out.customActualPrice;
    }
  } else if (out.customActualPrice !== undefined) {
    delete out.customActualPrice;
  }

  if (out.planTierOverride !== undefined) {
    const rawTier = String(out.planTierOverride || '').trim();
    if (!rawTier || rawTier.toLowerCase() === 'auto') {
      delete out.planTierOverride;
    } else {
      out.planTierOverride = rawTier;
    }
  }

  // 套餐页动效与金属材质外观偏好
  if (out.priceAnim !== undefined) {
    const pa = String(out.priceAnim || '').trim();
    if (['slot', 'focus', 'count'].includes(pa)) out.priceAnim = pa;
    else delete out.priceAnim;
  }
  if (out.platinumPreset !== undefined) {
    const pp = String(out.platinumPreset || '').trim();
    if (['warm18k', 'pt950', 'champagnePt'].includes(pp)) out.platinumPreset = pp;
    else delete out.platinumPreset;
  }
  if (out.goldPreset !== undefined) {
    const gp = String(out.goldPreset || '').trim();
    if (['rose', 'champagne', 'neon'].includes(gp)) out.goldPreset = gp;
    else delete out.goldPreset;
  }
  if (out.showDelta !== undefined) {
    out.showDelta = Boolean(out.showDelta);
  }

  return out;
}

function sanitizeContextPreferenceEntry(raw, fallbackModelId = null) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const isProductScope = raw.scope === 'product' || (typeof raw.productKey === 'string' && raw.productKey.trim()) || (typeof fallbackModelId === 'string' && fallbackModelId.startsWith('product:'));
  const rawModelId = isProductScope ? (raw.productKey || raw.modelId || fallbackModelId) : (raw.modelId || fallbackModelId);
  if (!rawModelId || typeof rawModelId !== 'string') return null;
  const stableKey = isProductScope
    ? rawModelId.trim().toLowerCase()
    : (resolveStableModelId(rawModelId) || rawModelId.trim().toLowerCase());
  if (!stableKey) return null;

  const modeRaw = String(raw.mode || 'default').trim().toLowerCase();
  if (modeRaw !== 'default' && modeRaw !== 'fixed' && modeRaw !== 'dynamic') {
    return null;
  }

  let limitTokens = null;
  if (modeRaw === 'default') {
    limitTokens = DEFAULT_CHECKPOINT_TOKENS;
  } else if (modeRaw === 'fixed') {
    const val = validateContextLimit(raw.limitTokens);
    if (!val.ok) return null;
    limitTokens = val.limitTokens;
  }

  const out = {
    modelId: stableKey,
    label: typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim() : String(rawModelId).trim(),
    mode: modeRaw,
    limitTokens,
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : new Date().toISOString()
  };
  if (isProductScope) {
    out.scope = 'product';
    out.productKey = stableKey;
  }
  return out;
}

function sanitizeContextPreferencesMap(rawMap) {
  const out = {};
  if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return out;
  for (const [k, v] of Object.entries(rawMap)) {
    const clean = sanitizeContextPreferenceEntry(v, k);
    if (clean) out[clean.modelId] = clean;
  }
  return out;
}

function loadCustomPlanSettings(overridePathOrDir, options = {}) {
  const readOnly = Boolean(options?.readOnly);
  const p = getCustomPlanPath(overridePathOrDir);
  const def = {
    version: '1.1.0',
    updatedAt: '',
    lastAccount: 'default',
    accounts: {},
    uiPreferences: {},
    contextPreferences: {},
    contextScopeMode: 'unified',
    contextUnifiedPreference: { mode: 'default', limitTokens: null }
  };
  try {
    if (!fs.existsSync(p)) return def;
    const content = fs.readFileSync(p, 'utf8');
    if (!content.trim()) return def;
    let raw;
    try {
      raw = JSON.parse(content);
    } catch (parseErr) {
      // 配置文件损坏时自动隔离备份并恢复默认结构，防止崩溃（只读模式不写盘）
      if (!readOnly) {
        try {
          const bakCorrupt = p.replace(/\.json$/i, '') + '.corrupt.bak.json';
          fs.copyFileSync(p, bakCorrupt);
        } catch { }
      }
      return { ...def, recoveredFromCorruption: true };
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ...def, recoveredFromCorruption: true };
    }

    const accounts = {};
    // 兼容旧版直接平铺在顶层的配置结构
    if (!raw.accounts && (raw.region || raw.subscriptionRegion || raw.country || raw.currency || raw.actualPricePaid !== undefined)) {
      const legacyEntry = sanitizeAccountPlanEntry(raw, raw.email || raw.account || 'default');
      if (legacyEntry) {
        accounts[legacyEntry.account] = legacyEntry;
        accounts['default'] = { ...legacyEntry, account: 'default' };
      }
    } else if (raw.accounts && typeof raw.accounts === 'object' && !Array.isArray(raw.accounts)) {
      for (const [k, v] of Object.entries(raw.accounts)) {
        const cleanKey = String(k).trim().toLowerCase();
        if (!cleanKey) continue;
        const sanitized = sanitizeAccountPlanEntry(v, cleanKey);
        if (!sanitized) continue;
        const prev = accounts[cleanKey];
        if (prev) {
          // 大小写重复键碰撞时按 updatedAt 保留较新配置，防旧记录反盖新记录
          const prevTs = Date.parse(String(prev.updatedAt || '')) || 0;
          const nextTs = Date.parse(String(sanitized.updatedAt || '')) || 0;
          if (prevTs > nextTs) continue;
        }
        accounts[cleanKey] = sanitized;
      }
    }

    const uiPreferences = (raw.uiPreferences && typeof raw.uiPreferences === 'object' && !Array.isArray(raw.uiPreferences))
      ? { ...raw.uiPreferences }
      : {};
    const contextPreferences = sanitizeContextPreferencesMap(raw.contextPreferences);

    // 默认使用统一模式，但升级时若已保存非默认模型偏好则保留分别模式，不覆盖用户选择
    let contextScopeMode = 'unified';
    if (raw.contextScopeMode === 'per_model' || raw.contextScopeMode === 'unified') {
      contextScopeMode = raw.contextScopeMode;
    } else if (Object.keys(contextPreferences).length > 0) {
      contextScopeMode = 'per_model';
    }

    const contextUnifiedPreference = raw.contextUnifiedPreference && typeof raw.contextUnifiedPreference === 'object'
      ? (sanitizeContextPreferenceEntry({ ...raw.contextUnifiedPreference, modelId: 'unified' }) || { mode: 'default', limitTokens: null })
      : { mode: 'default', limitTokens: null };

    return {
      version: raw.version || '1.1.0',
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
      lastAccount: (typeof raw.lastAccount === 'string' && raw.lastAccount.trim()) ? raw.lastAccount.trim().toLowerCase() : 'default',
      accounts,
      uiPreferences,
      contextPreferences,
      contextScopeMode,
      contextUnifiedPreference
    };
  } catch {
    return def;
  }
}

function saveCustomPlanSettingsDetailed(settings, overridePathOrDir) {
  const p = getCustomPlanPath(overridePathOrDir);
  const res = safeWriteJsonSync(p, settings, {
    validate: (data) => data && typeof data === 'object' && !Array.isArray(data)
  });
  if (!res.ok) {
    return { ok: false, error: res.error || '写入配置文件失败', phase: res.phase, path: p };
  }
  return { ok: true, path: p };
}

function saveCustomPlanSettings(settings, overridePathOrDir) {
  return saveCustomPlanSettingsDetailed(settings, overridePathOrDir).ok;
}

function setCustomPlanForAccount(accountKey, customData = {}, overridePathOrDir) {
  if (!accountKey) return false;
  const settings = loadCustomPlanSettings(overridePathOrDir);
  const key = String(accountKey).trim().toLowerCase();
  const merged = sanitizeAccountPlanEntry({
    ...(settings.accounts[key] || {}),
    ...customData,
    account: key,
    updatedAt: new Date().toISOString()
  }, key);
  if (!merged) return false;
  settings.accounts[key] = merged;
  // 同步 default 槽位与最近活跃账号，供启动早期尚未取得邮箱时读取
  settings.accounts['default'] = {
    ...(settings.accounts['default'] || {}),
    ...merged,
    account: 'default'
  };
  if (key !== 'default') settings.lastAccount = key;
  settings.updatedAt = new Date().toISOString();
  return saveCustomPlanSettings(settings, overridePathOrDir);
}

function clearCustomPlanForAccount(accountKey, overridePathOrDir) {
  if (!accountKey) return false;
  const settings = loadCustomPlanSettings(overridePathOrDir);
  const key = String(accountKey).trim().toLowerCase();
  delete settings.accounts[key];
  const curLast = String(settings.lastAccount || '').trim().toLowerCase();
  // 仅当清除 default 或当前最近活跃账号本身时，才清理 default 槽位，避免清除非活跃账号误伤活跃账号的启动早期兜底
  if (key === 'default' || !curLast || curLast === key) {
    delete settings.accounts['default'];
    if (curLast === key) {
      const remainingKey = Object.keys(settings.accounts).find(k => k !== 'default') || 'default';
      settings.lastAccount = remainingKey;
    }
  }
  settings.updatedAt = new Date().toISOString();
  return saveCustomPlanSettings(settings, overridePathOrDir);
}

function resolveAccountCustomPlan(customSettingsAll, currentAccountKey) {
  if (!customSettingsAll || !customSettingsAll.accounts) return null;
  const accMap = customSettingsAll.accounts;
  const findEntryCaseInsensitive = (targetKey) => {
    if (!targetKey) return null;
    if (accMap[targetKey]) return accMap[targetKey];
    for (const [rawK, val] of Object.entries(accMap)) {
      if (String(rawK).trim().toLowerCase() === targetKey && val) return val;
    }
    return null;
  };
  const k = currentAccountKey ? String(currentAccountKey).trim().toLowerCase() : '';
  if (k) {
    const exact = findEntryCaseInsensitive(k);
    if (exact) return exact;
    // 账号隔离：明确指定了账号（非 default），但在配置中不存在该账号记录时，不回退到 default 或 lastAccount
    if (k !== 'default') return null;
  }
  // 仅在未指定账号（启动早期）或明确是 default 时，才允许检查 lastAccount 或 default
  if (!k || k === 'default') {
    const lastNorm = customSettingsAll.lastAccount ? String(customSettingsAll.lastAccount).trim().toLowerCase() : '';
    const lastEntry = lastNorm ? findEntryCaseInsensitive(lastNorm) : null;
    if (lastEntry) return lastEntry;
    const defEntry = findEntryCaseInsensitive('default');
    if (defEntry) return defEntry;
  }
  return null;
}

const DEFAULT_VIEW_PREFS = Object.freeze({
  heatView: 'daily',
  modelUsagePeriodDays: 7,
  speedRangeDays: '7',
  costScope: 'period',
  contextTrendMode: 'total',
  contextTrendGranularity: 'step',
  timelineDeltaOnly: false,
  timelineSortOrder: 'newest',
  reqLogSortBy: 'time_desc'
});

const VALID_VIEW_PREF_SETS = {
  heatView: new Set(['daily', 'weekly', 'monthly', 'yearly', 'cum']),
  modelUsagePeriodDays: new Set([7, 30]),
  speedRangeDays: new Set(['1', '3', '5', '7', '30', 'all', 'custom']),
  costScope: new Set(['period', 'all']),
  contextTrendMode: new Set(['total', 'delta']),
  contextTrendGranularity: new Set(['step', 'turn']),
  timelineSortOrder: new Set(['newest', 'oldest', 'delta_desc']),
  reqLogSortBy: new Set(['time_desc', 'tokens_desc', 'cost_desc', 'duration_desc', 'speed_desc'])
};

/**
 * 清洗并规范化视图默认偏好 9 字段，过滤非法取值并回退默认值
 */
function sanitizeDefaultViewPrefs(raw, fallbackSavedHeatView = null) {
  const src = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  const fbHeat = (typeof fallbackSavedHeatView === 'string' && VALID_VIEW_PREF_SETS.heatView.has(fallbackSavedHeatView))
    ? fallbackSavedHeatView
    : DEFAULT_VIEW_PREFS.heatView;
  const rawPeriod = Number(src.modelUsagePeriodDays);
  const rawSpeed = src.speedRangeDays != null ? String(src.speedRangeDays) : '';
  return {
    heatView: VALID_VIEW_PREF_SETS.heatView.has(src.heatView) ? src.heatView : fbHeat,
    modelUsagePeriodDays: VALID_VIEW_PREF_SETS.modelUsagePeriodDays.has(rawPeriod) ? rawPeriod : DEFAULT_VIEW_PREFS.modelUsagePeriodDays,
    speedRangeDays: VALID_VIEW_PREF_SETS.speedRangeDays.has(rawSpeed) && (rawSpeed !== 'custom' || parseSpeedDateRange(src.speedDateRange)) ? rawSpeed : DEFAULT_VIEW_PREFS.speedRangeDays,
    ...(parseSpeedDateRange(src.speedDateRange) ? { speedDateRange: { start: src.speedDateRange.start, end: src.speedDateRange.end } } : {}),
    costScope: VALID_VIEW_PREF_SETS.costScope.has(src.costScope) ? src.costScope : DEFAULT_VIEW_PREFS.costScope,
    contextTrendMode: VALID_VIEW_PREF_SETS.contextTrendMode.has(src.contextTrendMode) ? src.contextTrendMode : DEFAULT_VIEW_PREFS.contextTrendMode,
    contextTrendGranularity: VALID_VIEW_PREF_SETS.contextTrendGranularity.has(src.contextTrendGranularity) ? src.contextTrendGranularity : DEFAULT_VIEW_PREFS.contextTrendGranularity,
    timelineDeltaOnly: typeof src.timelineDeltaOnly === 'boolean' ? src.timelineDeltaOnly : DEFAULT_VIEW_PREFS.timelineDeltaOnly,
    timelineSortOrder: VALID_VIEW_PREF_SETS.timelineSortOrder.has(src.timelineSortOrder) ? src.timelineSortOrder : DEFAULT_VIEW_PREFS.timelineSortOrder,
    reqLogSortBy: VALID_VIEW_PREF_SETS.reqLogSortBy.has(src.reqLogSortBy) ? src.reqLogSortBy : DEFAULT_VIEW_PREFS.reqLogSortBy
  };
}

const VALID_COCKPIT_PRESETS = new Set(['cockpit', 'minimal', 'debug', 'speed_cost', 'collab']);
const VALID_COCKPIT_WIDGET_IDS = [
  'overview-kpi',
  'token-breakdown',
  'request-cost',
  'timing-speed',
  'trend-pulse',
  'context-inspector',
  'execution-trace',
  'context-events',
  'file-radar',
  'command-audit',
  'agent-collab',
  'tech-drawer'
];
const VALID_COCKPIT_WIDGET_SET = new Set(VALID_COCKPIT_WIDGET_IDS);
const VALID_COCKPIT_SPANS = new Set([3, 4, 6, 8, 12]);
const VALID_COCKPIT_HEIGHTS = new Set(['compact', 'standard', 'expanded']);

function sanitizeSessionCockpitLayout(raw, includePresets = true) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const presetId = VALID_COCKPIT_PRESETS.has(raw.presetId) ? raw.presetId : 'cockpit';
  const defaultSpanById = {
    'overview-kpi': 12,
    'token-breakdown': 6,
    'request-cost': 6,
    'timing-speed': 6,
    'trend-pulse': 6,
    'context-inspector': 6,
    'execution-trace': 12,
    'context-events': 6,
    'file-radar': 6,
    'command-audit': 12,
    'agent-collab': 12,
    'tech-drawer': 12
  };
  const hasExplicitModules = Array.isArray(raw.modules);
  const explicitModulesSet = hasExplicitModules
    ? new Set(raw.modules.map(m => String(m || '').trim()).filter(id => VALID_COCKPIT_WIDGET_SET.has(id)))
    : null;
  const isExplicitEmptyGroup = Boolean(
    raw.emptyGroup === true
    || raw.userClearedAll === true
    || raw.emptyPresetCatalog === true
  );
  const sanitizeFreeRect = (fr) => {
    if (!fr || typeof fr !== 'object' || Array.isArray(fr)) return null;
    const x = Number(fr.x);
    const y = Number(fr.y);
    const w = Number(fr.w);
    const h = Number(fr.h);
    if (!Number.isFinite(w) || !Number.isFinite(h) || w < 48 || h < 48) return null;
    const out = {
      x: Number.isFinite(x) ? Math.max(0, Math.round(x)) : 0,
      y: Number.isFinite(y) ? Math.max(0, Math.round(y)) : 0,
      w: Math.max(48, Math.min(3200, Math.round(w))),
      h: Math.max(48, Math.min(1600, Math.round(h)))
    };
    const xr = Number(fr.xRatio);
    const wr = Number(fr.wRatio);
    const bw = Number(fr.baseW);
    if (Number.isFinite(xr) && xr >= 0 && xr <= 1) out.xRatio = Number(xr.toFixed(6));
    if (Number.isFinite(wr) && wr > 0 && wr <= 1) out.wRatio = Number(wr.toFixed(6));
    if (Number.isFinite(bw) && bw >= 120 && bw <= 4000) out.baseW = Math.round(bw);
    return out;
  };
  const seen = new Set();
  const widgets = [];

  if (Array.isArray(raw.widgets) && raw.widgets.length > 0) {
    for (const item of raw.widgets) {
      if (!item || typeof item !== 'object') continue;
      const id = String(item.id || '').trim();
      if (!VALID_COCKPIT_WIDGET_SET.has(id) || seen.has(id)) continue;
      seen.add(id);
      const spanNum = Number(item.span);
      const customWidth = item.customWidth === true && Number.isInteger(spanNum) && spanNum >= 1 && spanNum <= 12;
      const span = customWidth || VALID_COCKPIT_SPANS.has(spanNum) ? spanNum : (defaultSpanById[id] || 12);
      const height = VALID_COCKPIT_HEIGHTS.has(item.height) ? item.height : (id === 'tech-drawer' ? 'compact' : 'standard');
      const visible = typeof item.visible === 'boolean'
        ? item.visible
        : (hasExplicitModules && explicitModulesSet.size > 0 ? explicitModulesSet.has(id) : !isExplicitEmptyGroup);
      const rawPx = Number(item.customHeightPx ?? item.heightPx);
      const customHeightPx = Number.isFinite(rawPx) && rawPx >= 48
        ? Math.max(48, Math.min(1600, Math.round(rawPx)))
        : null;
      // 宿主侧同样透传自由缩放宽度与 freeRect，避免回灌时丢失
      const rawRatio = Number(item.widthRatio);
      const widthRatio = Number.isFinite(rawRatio) && rawRatio > 0 && rawRatio <= 1 ? rawRatio : null;
      const freeRect = sanitizeFreeRect(item.freeRect);
      widgets.push({
        id,
        span,
        height,
        visible,
        customHeightPx,
        ...(customWidth ? { customWidth } : {}),
        ...(widthRatio != null ? { widthRatio } : {}),
        ...(freeRect ? { freeRect } : {})
      });
    }
  } else {
    const hiddenSet = new Set(Array.isArray(raw.hiddenIds) ? raw.hiddenIds : []);
    const srcOrder = Array.isArray(raw.order) ? raw.order : [];
    for (const id of srcOrder) {
      if (typeof id !== 'string' || !VALID_COCKPIT_WIDGET_SET.has(id) || seen.has(id)) continue;
      seen.add(id);
      const spanNum = Number(raw.spans?.[id]);
      const span = VALID_COCKPIT_SPANS.has(spanNum) ? spanNum : (defaultSpanById[id] || 12);
      const hRaw = raw.heights?.[id];
      const height = VALID_COCKPIT_HEIGHTS.has(hRaw) ? hRaw : (id === 'tech-drawer' ? 'compact' : 'standard');
      const rawPx = Number(raw.heightPx?.[id]);
      const customHeightPx = Number.isFinite(rawPx) && rawPx >= 48
        ? Math.max(48, Math.min(1600, Math.round(rawPx)))
        : null;
      const vis = hasExplicitModules && explicitModulesSet.size > 0
        ? explicitModulesSet.has(id)
        : (isExplicitEmptyGroup ? false : !hiddenSet.has(id));
      widgets.push({ id, span, height, visible: vis, customHeightPx });
    }
  }

  for (const id of VALID_COCKPIT_WIDGET_IDS) {
    if (!seen.has(id)) {
      const defaultVis = hasExplicitModules && explicitModulesSet.size > 0
        ? explicitModulesSet.has(id)
        : (isExplicitEmptyGroup ? false : (id !== 'request-cost' || presetId === 'speed_cost'));
      const widget = {
        id,
        span: defaultSpanById[id] || 12,
        height: id === 'tech-drawer' ? 'compact' : 'standard',
        visible: defaultVis,
        customHeightPx: null
      };
      const after = id === 'request-cost' && presetId === 'speed_cost' ? widgets.findIndex(w => w.id === 'token-breakdown') : -1;
      if (after >= 0) widgets.splice(after + 1, 0, widget);
      else widgets.push(widget);
    }
  }

  const order = widgets.map(w => w.id);
  const spans = {};
  const heights = {};
  const heightPx = {};
  const hiddenIds = [];
  const visibleModules = [];
  for (const w of widgets) {
    spans[w.id] = w.span;
    heights[w.id] = w.height;
    if (w.customHeightPx != null) heightPx[w.id] = w.customHeightPx;
    if (!w.visible) hiddenIds.push(w.id);
    else visibleModules.push(w.id);
  }
  const allHidden = visibleModules.length === 0;
  const layoutMode = raw.layoutMode === 'freestyle' || raw.layoutMode === 'grid' ? raw.layoutMode : undefined;

  const result = {
    version: 1,
    presetId,
    widgets,
    modules: visibleModules,
    ...(allHidden ? { emptyGroup: true } : {}),
    ...(raw.userClearedAll === true ? { userClearedAll: true } : {}),
    ...(raw.emptyPresetCatalog === true ? { emptyPresetCatalog: true } : {}),
    ...(layoutMode ? { layoutMode } : {}),
    order,
    spans,
    heights,
    heightPx,
    hiddenIds,
    timingDiagExpanded: raw.timingDiagExpanded === true,
    trendOverviewRibbon: raw.trendOverviewRibbon === true,
    trendLatencyOverlay: raw.trendLatencyOverlay === true
  };
  const builtinPresetIds = ['cockpit', 'minimal', 'debug', 'speed_cost', 'collab'];
  const customPresets = [];
  const seenPresets = new Set();
  if (includePresets && Array.isArray(raw.customPresets)) {
    for (const item of raw.customPresets) {
      const id = String(item?.id || '');
      const name = String(item?.name || '').replace(/[（）()]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
      if (!/^custom-[\w-]{1,72}$/.test(id) || !name || seenPresets.has(id)) continue;
      const normalized = sanitizeSessionCockpitLayout(item, false);
      seenPresets.add(id);
      customPresets.push({
        id,
        name,
        presetId: normalized.presetId,
        widgets: normalized.widgets,
        modules: normalized.modules,
        ...(normalized.emptyGroup ? { emptyGroup: true } : {})
      });
    }
    if (customPresets.length) result.customPresets = customPresets;
    if (seenPresets.has(raw.activeCustomId)) result.activeCustomId = raw.activeCustomId;
  }
  if (includePresets) {
    const deletedSet = new Set(
      (Array.isArray(raw.deletedPresetIds) ? raw.deletedPresetIds : [])
        .map(id => (typeof id === 'string' ? id.trim() : ''))
        .filter(Boolean)
    );
    if (deletedSet.size) result.deletedPresetIds = Array.from(deletedSet);
    const activeBuiltins = builtinPresetIds.filter(bId => !deletedSet.has(bId));
    const validPresetIds = new Set([...activeBuiltins, ...customPresets.map(p => p.id)]);
    const seenOrder = new Set();
    const presetOrder = [];
    for (const pid of (Array.isArray(raw.presetOrder) ? raw.presetOrder : [])) {
      const s = typeof pid === 'string' ? pid.trim() : '';
      if (!s || !validPresetIds.has(s) || seenOrder.has(s)) continue;
      seenOrder.add(s);
      presetOrder.push(s);
    }
    for (const bId of activeBuiltins) {
      if (!seenOrder.has(bId)) { seenOrder.add(bId); presetOrder.push(bId); }
    }
    for (const cp of customPresets) {
      if (!seenOrder.has(cp.id)) { seenOrder.add(cp.id); presetOrder.push(cp.id); }
    }
    result.presetOrder = presetOrder;
  }
  return result;
}

const FULL_PANEL_VALID_CARD_IDS = Object.freeze([
  'overview-kpi',
  'request-cost',
  'trend-pulse',
  'execution-trace',
  'token-breakdown',
  'timing-speed',
  'context-inspector',
  'context-events',
  'file-radar',
  'command-audit',
  'agent-collab',
  'tech-drawer'
]);
const FULL_PANEL_VALID_CARD_SET = new Set(FULL_PANEL_VALID_CARD_IDS);
const FULL_PANEL_BUILTIN_PRESETS = new Set(['panorama', 'triad', 'debug', 'cost_perf']);
const FULL_PANEL_TIERS = ['S', 'M', 'L', 'XL', 'XXL'];

function sanitizeFullPanelLayoutV1(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const customPresets = [];
  const seenPresetIds = new Set();
  if (Array.isArray(raw.customPresets)) {
    for (const cp of raw.customPresets) {
      if (!cp || typeof cp !== 'object') continue;
      const id = String(cp.id || '').trim();
      const name = String(cp.name || '').trim().slice(0, 48);
      if (!/^cust_[\w-]{1,48}$/.test(id) || !name || seenPresetIds.has(id)) continue;
      const rawItems = Array.isArray(cp.items) ? cp.items : [];
      const items = [];
      const seenItems = new Set();
      for (const it of rawItems) {
        const cid = Array.isArray(it) ? String(it[0] || '').trim() : String(it?.id || '').trim();
        if (!FULL_PANEL_VALID_CARD_SET.has(cid) || seenItems.has(cid)) continue;
        seenItems.add(cid);
        const spRaw = Array.isArray(it) ? Number(it[1]) : Number(it?.span24);
        const hwRaw = Array.isArray(it) ? Number(it[2]) : Number(it?.hWeight);
        const chRaw = Array.isArray(it) ? Number(it[3]) : Number(it?.customH);
        const sp = Number.isFinite(spRaw) ? Math.max(6, Math.min(24, Math.round(spRaw))) : 12;
        const hw = Number.isFinite(hwRaw) && hwRaw > 0 ? Math.max(0.4, Math.min(6, Number(hwRaw.toFixed(2)))) : 1.4;
        const ch = Number.isFinite(chRaw) && chRaw >= 36 ? Math.max(36, Math.min(1200, Math.round(chRaw))) : null;
        items.push([cid, sp, hw, ch]);
      }
      if (!items.length) continue;
      seenPresetIds.add(id);
      customPresets.push({
        id,
        name,
        desc: String(cp.desc || '').trim().slice(0, 120),
        items
      });
      if (customPresets.length >= 20) break;
    }
  }

  const rawPresetId = String(raw.presetId || '').trim();
  const presetId = (FULL_PANEL_BUILTIN_PRESETS.has(rawPresetId) || seenPresetIds.has(rawPresetId))
    ? rawPresetId
    : 'panorama';

  const cards = [];
  const seenCards = new Set();
  if (Array.isArray(raw.cards)) {
    for (const c of raw.cards) {
      if (!c || typeof c !== 'object') continue;
      const id = String(c.id || '').trim();
      if (!FULL_PANEL_VALID_CARD_SET.has(id) || seenCards.has(id)) continue;
      seenCards.add(id);
      const spRaw = Number(c.span24);
      const hwRaw = Number(c.hWeight);
      const chRaw = Number(c.customH);
      cards.push({
        id,
        vis: c.vis !== false,
        span24: Number.isFinite(spRaw) ? Math.max(6, Math.min(24, Math.round(spRaw))) : 12,
        hWeight: Number.isFinite(hwRaw) && hwRaw > 0 ? Math.max(0.4, Math.min(6, Number(hwRaw.toFixed(2)))) : 1.4,
        customH: Number.isFinite(chRaw) && chRaw >= 36 ? Math.max(36, Math.min(1200, Math.round(chRaw))) : null
      });
    }
  }
  for (const id of FULL_PANEL_VALID_CARD_IDS) {
    if (!seenCards.has(id)) {
      cards.push({ id, vis: true, span24: id === 'overview-kpi' || id === 'tech-drawer' ? 24 : 12, hWeight: 1.4, customH: null });
    }
  }
  if (!cards.some((c) => c.vis)) {
    cards[0].vis = true;
  }

  const panColShares = {};
  if (raw.panColShares && typeof raw.panColShares === 'object' && !Array.isArray(raw.panColShares)) {
    for (const tier of FULL_PANEL_TIERS) {
      const arr = raw.panColShares[tier];
      if (!Array.isArray(arr) || !arr.length || arr.length > 4) continue;
      const clean = arr.map((v) => Number(v)).filter((v) => Number.isFinite(v) && v > 0.1 && v < 10);
      if (clean.length === arr.length) panColShares[tier] = clean.map((v) => Number(v.toFixed(4)));
    }
  }

  const panCardH = {};
  if (raw.panCardH && typeof raw.panCardH === 'object' && !Array.isArray(raw.panCardH)) {
    for (const [cid, val] of Object.entries(raw.panCardH)) {
      if (!FULL_PANEL_VALID_CARD_SET.has(cid)) continue;
      const n = Number(val);
      if (Number.isFinite(n) && n >= 36 && n <= 1200) panCardH[cid] = Math.round(n);
    }
  }

  return {
    version: 1,
    presetId,
    modified: raw.modified === true,
    forceGrid: raw.forceGrid === true,
    guideHidden: raw.guideHidden === true,
    cards,
    panColShares,
    panCardH,
    customPresets
  };
}

const COMPOSER_GLOW_PRESET_WEIGHTS = Object.freeze({
  video: Object.freeze({ blue: 54, green: 18, yellow: 9, red: 19 }),
  cool: Object.freeze({ blue: 62, green: 16, yellow: 7, red: 15 }),
  sparkle: Object.freeze({ blue: 46, green: 20, yellow: 14, red: 20 })
});

const COMPOSER_GLOW_DEFAULTS = Object.freeze({
  enabled: false,
  disableHalo: false,
  style: 'comet',
  trigger: 'has-text',
  typingPulse: true,
  colorPreset: 'video',
  weights: Object.freeze({ blue: 54, green: 18, yellow: 9, red: 19 }),
  periodSec: 3.8,
  arcRatio: 0.74,
  lineWidth: 1.7,
  glowIntensity: 0.92,
  brightness: 1.35,
  sharpness: 0.72
});

function sanitizeComposerGlowPrefs(raw) {
  const src = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  const validStyles = new Set(['comet', 'ring', 'breathe']);
  const validTriggers = new Set(['on-send', 'has-text', 'on-focus', 'always']);
  const validPresets = new Set(['video', 'cool', 'sparkle', 'custom']);
  const clampNum = (val, min, max, fallback, decimals) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    const c = Math.min(max, Math.max(min, n));
    const f = Math.pow(10, decimals);
    return Math.round(c * f) / f;
  };
  let colorPreset = validPresets.has(src.colorPreset) ? src.colorPreset : COMPOSER_GLOW_DEFAULTS.colorPreset;
  let rawW = (src.weights && typeof src.weights === 'object' && !Array.isArray(src.weights)) ? src.weights : null;
  if (!rawW && colorPreset !== 'custom' && COMPOSER_GLOW_PRESET_WEIGHTS[colorPreset]) {
    rawW = { ...COMPOSER_GLOW_PRESET_WEIGHTS[colorPreset] };
  }
  const wOut = { blue: 0, green: 0, yellow: 0, red: 0 };
  let sum = 0;
  if (rawW) {
    for (const k of ['blue', 'green', 'yellow', 'red']) {
      const v = Number(rawW[k]);
      if (Number.isFinite(v) && v >= 0) {
        wOut[k] = Math.round(Math.min(100, v) * 100) / 100;
        sum += wOut[k];
      }
    }
  }
  let usedFallback = false;
  if (!Number.isFinite(sum) || sum <= 0) {
    usedFallback = true;
    Object.assign(wOut, COMPOSER_GLOW_PRESET_WEIGHTS.video);
  }
  if (usedFallback) {
    colorPreset = 'video';
  } else if (colorPreset !== 'custom') {
    const matched = ['video', 'cool', 'sparkle'].find((pk) => {
      const p = COMPOSER_GLOW_PRESET_WEIGHTS[pk];
      return Math.abs(wOut.blue - p.blue) < 0.01
        && Math.abs(wOut.green - p.green) < 0.01
        && Math.abs(wOut.yellow - p.yellow) < 0.01
        && Math.abs(wOut.red - p.red) < 0.01;
    }) || 'custom';
    if (matched !== colorPreset) colorPreset = matched;
  }
  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : COMPOSER_GLOW_DEFAULTS.enabled,
    disableHalo: typeof src.disableHalo === 'boolean' ? src.disableHalo : COMPOSER_GLOW_DEFAULTS.disableHalo,
    style: validStyles.has(src.style) ? src.style : COMPOSER_GLOW_DEFAULTS.style,
    trigger: validTriggers.has(src.trigger) ? src.trigger : COMPOSER_GLOW_DEFAULTS.trigger,
    typingPulse: typeof src.typingPulse === 'boolean' ? src.typingPulse : COMPOSER_GLOW_DEFAULTS.typingPulse,
    colorPreset,
    weights: wOut,
    periodSec: clampNum(src.periodSec, 0.8, 16.0, COMPOSER_GLOW_DEFAULTS.periodSec, 1),
    arcRatio: clampNum(src.arcRatio, 0.15, 0.85, COMPOSER_GLOW_DEFAULTS.arcRatio, 2),
    lineWidth: clampNum(src.lineWidth, 1.0, 4.0, COMPOSER_GLOW_DEFAULTS.lineWidth, 1),
    glowIntensity: clampNum(src.glowIntensity, 0.0, 2.0, COMPOSER_GLOW_DEFAULTS.glowIntensity, 2),
    brightness: clampNum(src.brightness, 0.5, 2.2, COMPOSER_GLOW_DEFAULTS.brightness, 2),
    sharpness: clampNum(src.sharpness, 0.0, 1.0, COMPOSER_GLOW_DEFAULTS.sharpness, 2)
  };
}

const TYPING_PREDICTION_FX_DEFAULTS = Object.freeze({
  enabled: false,
  predictEnabled: false,
  triggerMode: 'always-focus',
  palette: 'starlight',
  beamRange: 250,
  beamSpread: 1.0,
  beamAlpha: 0.78,
  particleDensity: 1.0,
  ghostOpacity: 0.78,
  acceptSweep: true,
  predictBackend: 'host_account',
  predictExternalModel: 'auto',
  predictCustomBaseUrl: '',
  predictCustomModel: '',
  predictCustomApiKey: '',
  predictStrictIsolation: true
});

function sanitizeTypingPredictionFxPrefs(raw) {
  const src = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  const validTriggers = new Set(['always-focus', 'prediction-only']);
  const validBackends = new Set(['host_account', 'external_models', 'custom_endpoint', 'local_only']);
  const validPalettes = new Set([
    'starlight', 'google', 'silver', 'mint',
    'claude', 'gpt', 'deepseek',
    'aurora', 'sunset', 'gold', 'cyber', 'sakura'
  ]);
  const paletteAliases = {
    'periwinkle-mist': 'starlight',
    'google-prism': 'google',
    'minimal-silver': 'silver',
    'mint-neon': 'mint',
    'claude-terracotta': 'claude',
    'cc': 'claude',
    'gpt-pure-white': 'gpt',
    'codex': 'gpt',
    'deepseek-blue': 'deepseek',
    'harness': 'deepseek',
    'aurora-cyan-violet': 'aurora',
    'sunset-molten-gold': 'sunset',
    'iridescent-gold': 'gold',
    'cyber-neon': 'cyber',
    'sakura-blush': 'sakura'
  };
  const clampNum = (val, min, max, fallback, decimals) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    const c = Math.min(max, Math.max(min, n));
    const f = Math.pow(10, decimals);
    return Math.round(c * f) / f;
  };
  const rawPal = typeof src.palette === 'string' ? src.palette.trim().toLowerCase() : '';
  const mappedPal = paletteAliases[rawPal] || rawPal;
  const rawBackend = typeof src.predictBackend === 'string' ? src.predictBackend.trim() : '';
  const rawExtModel = typeof src.predictExternalModel === 'string' ? src.predictExternalModel.trim().slice(0, 200) : '';
  const rawCustomBaseUrl = typeof src.predictCustomBaseUrl === 'string'
    ? src.predictCustomBaseUrl.trim().replace(/\/+$/, '').slice(0, 512)
    : '';
  const rawCustomModel = typeof src.predictCustomModel === 'string'
    ? src.predictCustomModel.trim().slice(0, 160)
    : '';
  const rawCustomApiKey = typeof src.predictCustomApiKey === 'string'
    ? src.predictCustomApiKey.trim().slice(0, 512)
    : '';
  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : TYPING_PREDICTION_FX_DEFAULTS.enabled,
    predictEnabled: typeof src.predictEnabled === 'boolean' ? src.predictEnabled : TYPING_PREDICTION_FX_DEFAULTS.predictEnabled,
    triggerMode: validTriggers.has(src.triggerMode) ? src.triggerMode : TYPING_PREDICTION_FX_DEFAULTS.triggerMode,
    palette: validPalettes.has(mappedPal) ? mappedPal : TYPING_PREDICTION_FX_DEFAULTS.palette,
    beamRange: clampNum(src.beamRange, 100, 420, TYPING_PREDICTION_FX_DEFAULTS.beamRange, 0),
    beamSpread: clampNum(src.beamSpread, 0.5, 2.0, TYPING_PREDICTION_FX_DEFAULTS.beamSpread, 2),
    beamAlpha: clampNum(src.beamAlpha, 0.15, 1.0, TYPING_PREDICTION_FX_DEFAULTS.beamAlpha, 2),
    particleDensity: clampNum(src.particleDensity, 0, 2.0, TYPING_PREDICTION_FX_DEFAULTS.particleDensity, 2),
    ghostOpacity: clampNum(src.ghostOpacity, 0.35, 0.95, TYPING_PREDICTION_FX_DEFAULTS.ghostOpacity, 2),
    acceptSweep: typeof src.acceptSweep === 'boolean' ? src.acceptSweep : TYPING_PREDICTION_FX_DEFAULTS.acceptSweep,
    predictBackend: validBackends.has(rawBackend) ? rawBackend : TYPING_PREDICTION_FX_DEFAULTS.predictBackend,
    predictExternalModel: rawExtModel || TYPING_PREDICTION_FX_DEFAULTS.predictExternalModel,
    predictCustomBaseUrl: rawCustomBaseUrl,
    predictCustomModel: rawCustomModel,
    predictCustomApiKey: rawCustomApiKey,
    predictStrictIsolation: typeof src.predictStrictIsolation === 'boolean'
      ? src.predictStrictIsolation
      : TYPING_PREDICTION_FX_DEFAULTS.predictStrictIsolation
  };
}

const DYNAMIC_BG_DEFAULTS = Object.freeze({
  dynamicBgEnabled: false,
  dynamicBgColorLogo: true,
  dynamicBgScope: 'canvas',
  dynamicBgSpread: 'top',
  dynamicBgDotTrigger: 'cold_and_new',
  dynamicBgThinkingMode: 'first',
  dynamicBgThinkingDurationMode: 'until_thinking_end',
  dynamicBgThinkingDurationSec: 15,
  dynamicBgAmbientTint: true,
  dynamicBgTranslucentBubbles: true,
  dynamicBgKeepInSettings: true,
  dynamicBgIntensity: 1.0,
  dynamicBgSpeed: 1.0,
  dynamicBgSpatialLag: 0.24,
  dynamicBgDepth: 0.56,
  dynamicBgDotPitch: 8.5,
  dynamicBgDotGlow: 1.0,
  dynamicBgDotDuration: 2.0
});

const DYNAMIC_BG_KEYS = Object.freeze(Object.keys(DYNAMIC_BG_DEFAULTS));

function sanitizeDynamicBgPrefs(raw) {
  const src = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  const validScopes = new Set(['canvas', 'full']);
  const validSpreads = new Set(['top', 'wide']);
  const validDotTriggers = new Set(['cold_and_new', 'cold_only']);
  const validThinkingModes = new Set(['first', 'every']);
  const validThinkingDurationModes = new Set(['until_thinking_end', 'until_answer_end', 'fixed_seconds']);
  const clampNum = (val, min, max, fallback, decimals) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    const c = Math.min(max, Math.max(min, n));
    const f = Math.pow(10, decimals);
    return Math.round(c * f) / f;
  };
  return {
    dynamicBgEnabled: typeof src.dynamicBgEnabled === 'boolean' ? src.dynamicBgEnabled : DYNAMIC_BG_DEFAULTS.dynamicBgEnabled,
    dynamicBgColorLogo: typeof src.dynamicBgColorLogo === 'boolean' ? src.dynamicBgColorLogo : DYNAMIC_BG_DEFAULTS.dynamicBgColorLogo,
    dynamicBgScope: validScopes.has(src.dynamicBgScope) ? src.dynamicBgScope : DYNAMIC_BG_DEFAULTS.dynamicBgScope,
    dynamicBgSpread: validSpreads.has(src.dynamicBgSpread) ? src.dynamicBgSpread : DYNAMIC_BG_DEFAULTS.dynamicBgSpread,
    dynamicBgDotTrigger: validDotTriggers.has(src.dynamicBgDotTrigger) ? src.dynamicBgDotTrigger : DYNAMIC_BG_DEFAULTS.dynamicBgDotTrigger,
    dynamicBgThinkingMode: validThinkingModes.has(src.dynamicBgThinkingMode) ? src.dynamicBgThinkingMode : DYNAMIC_BG_DEFAULTS.dynamicBgThinkingMode,
    dynamicBgThinkingDurationMode: validThinkingDurationModes.has(src.dynamicBgThinkingDurationMode) ? src.dynamicBgThinkingDurationMode : DYNAMIC_BG_DEFAULTS.dynamicBgThinkingDurationMode,
    dynamicBgThinkingDurationSec: clampNum(src.dynamicBgThinkingDurationSec, 3, 120, DYNAMIC_BG_DEFAULTS.dynamicBgThinkingDurationSec, 0),
    dynamicBgAmbientTint: typeof src.dynamicBgAmbientTint === 'boolean' ? src.dynamicBgAmbientTint : DYNAMIC_BG_DEFAULTS.dynamicBgAmbientTint,
    dynamicBgTranslucentBubbles: typeof src.dynamicBgTranslucentBubbles === 'boolean' ? src.dynamicBgTranslucentBubbles : DYNAMIC_BG_DEFAULTS.dynamicBgTranslucentBubbles,
    dynamicBgKeepInSettings: typeof src.dynamicBgKeepInSettings === 'boolean' ? src.dynamicBgKeepInSettings : DYNAMIC_BG_DEFAULTS.dynamicBgKeepInSettings,
    dynamicBgIntensity: clampNum(src.dynamicBgIntensity, 0.4, 1.6, DYNAMIC_BG_DEFAULTS.dynamicBgIntensity, 2),
    dynamicBgSpeed: clampNum(src.dynamicBgSpeed, 0.4, 2.2, DYNAMIC_BG_DEFAULTS.dynamicBgSpeed, 2),
    dynamicBgSpatialLag: clampNum(src.dynamicBgSpatialLag, 0.0, 0.55, DYNAMIC_BG_DEFAULTS.dynamicBgSpatialLag, 2),
    dynamicBgDepth: clampNum(src.dynamicBgDepth, 0.30, 0.85, DYNAMIC_BG_DEFAULTS.dynamicBgDepth, 2),
    dynamicBgDotPitch: clampNum(src.dynamicBgDotPitch, 5, 12, DYNAMIC_BG_DEFAULTS.dynamicBgDotPitch, 1),
    dynamicBgDotGlow: clampNum(src.dynamicBgDotGlow, 0.5, 1.8, DYNAMIC_BG_DEFAULTS.dynamicBgDotGlow, 2),
    dynamicBgDotDuration: clampNum(src.dynamicBgDotDuration, 1.0, 3.5, DYNAMIC_BG_DEFAULTS.dynamicBgDotDuration, 1)
  };
}

const DEFAULT_DISPLAY_MODE_PRESETS = Object.freeze({
  compact: Object.freeze({
    sessionStatusPill: false,
    composerStatusBar: true,
    topbarUsage: false,
    radialOrb: false,
    sessionFourViews: false,
    profileHome: true
  }),
  full: Object.freeze({
    sessionStatusPill: false,
    composerStatusBar: true,
    topbarUsage: true,
    radialOrb: false,
    sessionFourViews: false,
    profileHome: true
  })
});

function normalizeDisplayModePresets(raw) {
  const out = {
    compact: { ...DEFAULT_DISPLAY_MODE_PRESETS.compact },
    full: { ...DEFAULT_DISPLAY_MODE_PRESETS.full }
  };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const mode of ['compact', 'full']) {
    const src = raw[mode];
    if (!src || typeof src !== 'object' || Array.isArray(src)) continue;
    for (const key of Object.keys(DEFAULT_DISPLAY_MODE_PRESETS[mode])) {
      if (typeof src[key] === 'boolean') {
        out[mode][key] = src[key];
      }
    }
  }
  return out;
}

const FALLBACK_WEBHOOK_PROVIDERS = Object.freeze([
  'generic',
  'bark',
  'telegram',
  'feishu',
  'wecom',
  'discord'
]);
const FALLBACK_WEBHOOK_PROVIDER_SET = new Set(FALLBACK_WEBHOOK_PROVIDERS);
const FALLBACK_DEFAULT_WEBHOOK_CONFIG = Object.freeze({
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

function createFallbackWebhookModule() {
  const maskFallbackUrl = (rawUrl) => {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed) return '';
    try {
      const parsed = new URL(trimmed);
      return `${parsed.origin}/••••`;
    } catch {
      return '••••';
    }
  };
  const validateFallbackUrl = (rawUrl) => {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed || trimmed.length > 2048) {
      return { ok: false, code: 'invalid_url', error: 'Webhook 地址格式无效' };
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
    const host = String(parsed.hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
    const isLoopback = host === '127.0.0.1' || host === 'localhost' || host === '::1';
    if (proto === 'http:' && !isLoopback) {
      return { ok: false, code: 'https_required', error: '远程 Webhook 地址必须使用 https:// 协议' };
    }
    return { ok: true, url: parsed.toString() };
  };
  const sanitizeEvents = (rawEvents) => {
    const ev = (rawEvents && typeof rawEvents === 'object' && !Array.isArray(rawEvents)) ? rawEvents : {};
    return {
      switchSucceeded: ev.switchSucceeded !== false,
      switchFailed: ev.switchFailed !== false,
      quotaLow: ev.quotaLow !== false
    };
  };
  const sanitizeStoredWebhookConfig = (raw) => {
    const src = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
    const rawProvider = typeof src.provider === 'string' ? src.provider.trim().toLowerCase() : 'generic';
    const provider = FALLBACK_WEBHOOK_PROVIDER_SET.has(rawProvider) ? rawProvider : 'generic';
    const rawUrl = typeof src.url === 'string' ? src.url.trim() : '';
    const checked = rawUrl ? validateFallbackUrl(rawUrl) : { ok: false };
    const validUrl = checked.ok ? checked.url : '';
    const telegramChatId = typeof src.telegramChatId === 'string'
      ? src.telegramChatId.replace(/[\r\n\t<>]/g, '').trim().slice(0, 64)
      : '';
    return {
      enabled: Boolean(src.enabled && validUrl),
      provider,
      url: validUrl,
      telegramChatId,
      events: sanitizeEvents(src.events)
    };
  };
  const toPublicWebhookConfig = (raw) => {
    const clean = sanitizeStoredWebhookConfig(raw);
    const masked = clean.url ? maskFallbackUrl(clean.url) : '';
    return {
      enabled: clean.enabled,
      provider: clean.provider,
      url: masked,
      maskedUrl: masked,
      hasUrl: Boolean(clean.url),
      telegramChatId: clean.telegramChatId,
      events: clean.events
    };
  };
  const mergeWebhookConfigWithExisting = (incoming, existingRaw) => {
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) {
      return { ok: false, code: 'invalid_config', error: 'Webhook 配置格式无效' };
    }
    const existing = sanitizeStoredWebhookConfig(existingRaw);
    const provider = typeof incoming.provider === 'string'
      ? incoming.provider.trim().toLowerCase()
      : existing.provider;
    if (!FALLBACK_WEBHOOK_PROVIDER_SET.has(provider)) {
      return { ok: false, code: 'invalid_provider', error: `不支持的 Webhook 平台模板: ${provider}` };
    }
    let resolvedUrl = existing.url;
    if (Object.prototype.hasOwnProperty.call(incoming, 'url')) {
      const candidate = String(incoming.url ?? '').trim();
      if (!candidate) {
        resolvedUrl = '';
      } else if (existing.url && candidate === maskFallbackUrl(existing.url)) {
        resolvedUrl = existing.url;
      } else if (candidate.includes('••••') || /\*{4,}/.test(candidate)) {
        return { ok: false, code: 'masked_without_existing', error: '请填写完整的 Webhook 地址后再保存' };
      } else {
        const checked = validateFallbackUrl(candidate);
        if (!checked.ok) return { ok: false, code: checked.code, error: checked.error };
        resolvedUrl = checked.url;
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
      ? sanitizeEvents({ ...existing.events, ...incoming.events })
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
  };
  const sendWebhookNotification = async () => ({
    ok: false,
    skipped: false,
    code: 'webhook_module_missing',
    errorCode: 'webhook_module_missing',
    error: 'Webhook module missing in legacy partial update; reinstall plugin package to enable external webhook delivery'
  });
  return {
    __fallback: true,
    WEBHOOK_PROVIDERS: FALLBACK_WEBHOOK_PROVIDERS,
    DEFAULT_WEBHOOK_CONFIG: FALLBACK_DEFAULT_WEBHOOK_CONFIG,
    sanitizeStoredWebhookConfig,
    toPublicWebhookConfig,
    mergeWebhookConfigWithExisting,
    sendWebhookNotification
  };
}

let cachedFallbackWebhookModule = null;
function loadWebhookModuleSafe() {
  try {
    return require('./meter-webhook');
  } catch {
    try {
      const altPath = path.join(__dirname, '..', 'lib', 'meter-webhook.js');
      if (fs.existsSync(altPath)) {
        return require(altPath);
      }
    } catch { }
    if (!cachedFallbackWebhookModule) {
      cachedFallbackWebhookModule = createFallbackWebhookModule();
    }
    return cachedFallbackWebhookModule;
  }
}

function loadRawWebhookNotificationConfig(options = {}) {
  const targetDir = typeof options === 'string'
    ? options
    : (options?.settingsPath || options?.targetDir || options?.agDir || options?.stateDir);
  const settings = loadCustomPlanSettings(targetDir);
  const { sanitizeStoredWebhookConfig } = loadWebhookModuleSafe();
  return sanitizeStoredWebhookConfig(settings?.uiPreferences?.webhookNotification);
}

// Drop malformed or unknown fields on both the IPC/HTTP boundary and disk
// reads. A bad update must leave the last valid thresholds intact.
function sanitizeHeatThresholdPreference(prefs) {
  if (!Object.prototype.hasOwnProperty.call(prefs, 'heatThresholdConfig')) return;
  const { mode, thresholdsM: values } = prefs.heatThresholdConfig || {};
  if ((mode === 'absolute' || mode === 'quantile') &&
      Array.isArray(values) && values.length === 3 &&
      values.every(m => {
        if (!Number.isFinite(m)) return false;
        const tokens = Math.round(m * 1e6);
        return Number.isSafeInteger(tokens) && tokens > 0 && tokens / 1e6 === m;
      }) && values[0] < values[1] && values[1] < values[2]) {
    prefs.heatThresholdConfig = { mode, thresholdsM: values.slice() };
  } else {
    delete prefs.heatThresholdConfig;
  }
}

function getPluginSettings(options = {}) {
  const targetDir = typeof options === 'string'
    ? options
    : (options?.settingsPath || options?.targetDir || options?.agDir || options?.stateDir);
  const settings = loadCustomPlanSettings(targetDir);
  const email = options?.email || cachedTokenHistory?.planStatus?.email || null;
  const customPlan = resolveAccountCustomPlan(settings, email);
  const uiPrefs = settings.uiPreferences || {};
  const contextPreferences = settings.contextPreferences || {};
  const validDockPositions = new Set(['flow', 'compact', 'fixed', 'aux', 'page', 'hide']);
  const validTopbarModes = new Set(['full', 'compact', 'hidden']);
  const validPanelDockModes = new Set(['popover', 'aux', 'page']);
  const validQuotaWindowModes = new Set(['auto', '5h', 'weekly', 'both']);
  const validPanelLanguages = new Set([
    'zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'pt-BR', 'it',
    'ru', 'uk', 'ar', 'hi', 'id', 'vi', 'th', 'tr', 'nl', 'pl', 'nb-NO'
  ]);
  const validQuickMenuStyles = new Set(['floating', 'topbar', 'bottombar', 'classic']);
  const defaultViewPrefs = sanitizeDefaultViewPrefs(uiPrefs.defaultViewPrefs, uiPrefs.savedHeatView);
  const hasExplicitPanelLanguage = typeof uiPrefs.panelLanguage === 'string' && validPanelLanguages.has(uiPrefs.panelLanguage);
  const savedOrbPos = (uiPrefs.radialOrbPos && typeof uiPrefs.radialOrbPos === 'object'
    && Number.isFinite(Number(uiPrefs.radialOrbPos.x)) && Number.isFinite(Number(uiPrefs.radialOrbPos.y)))
    ? { x: Math.round(Number(uiPrefs.radialOrbPos.x)), y: Math.round(Number(uiPrefs.radialOrbPos.y)) }
    : null;
  const sessionCockpitLayout = sanitizeSessionCockpitLayout(uiPrefs.sessionCockpitLayout) || null;
  const fullPanelLayoutV1 = sanitizeFullPanelLayoutV1(uiPrefs.fullPanelLayoutV1) || null;
  const composerGlow = sanitizeComposerGlowPrefs(uiPrefs.composerGlow);
  const typingPredictionFx = sanitizeTypingPredictionFxPrefs(uiPrefs.typingPredictionFx);
  const rawDynamicBgFromPrefs = {
    ...(uiPrefs.dynamicBg && typeof uiPrefs.dynamicBg === 'object' && !Array.isArray(uiPrefs.dynamicBg) ? uiPrefs.dynamicBg : {})
  };
  for (const k of DYNAMIC_BG_KEYS) {
    if (uiPrefs[k] !== undefined) rawDynamicBgFromPrefs[k] = uiPrefs[k];
  }
  const dynamicBg = sanitizeDynamicBgPrefs(rawDynamicBgFromPrefs);

  // 正交双字段及无损旧字段映射
  const resolvedTopbarMode = (() => {
    if (typeof uiPrefs.topbarMode === 'string' && validTopbarModes.has(uiPrefs.topbarMode)) {
      return uiPrefs.topbarMode;
    }
    if (uiPrefs.hideTopbar === true || uiPrefs.dockPosition === 'hide') return 'hidden';
    if (uiPrefs.dockPosition === 'compact' || uiPrefs.dockPosition === 'fixed') return 'compact';
    return 'full';
  })();
  const resolvedPanelDockMode = (() => {
    if (typeof uiPrefs.panelDockMode === 'string' && validPanelDockModes.has(uiPrefs.panelDockMode)) {
      return uiPrefs.panelDockMode;
    }
    if (uiPrefs.dockPosition === 'aux') return 'aux';
    if (uiPrefs.dockPosition === 'page') return 'page';
    return 'popover';
  })();
  const autoHideTopbarOnDockedPanel = uiPrefs.autoHideTopbarOnDockedPanel === true;
  const legacyQuickMenuStyle = validQuickMenuStyles.has(uiPrefs.quickMenuStyle) ? uiPrefs.quickMenuStyle : 'classic';
  const resolvedRadialTopbarEnabled = typeof uiPrefs.radialTopbarEnabled === 'boolean'
    ? uiPrefs.radialTopbarEnabled
    : legacyQuickMenuStyle === 'topbar';
  const resolvedRadialBottombarEnabled = typeof uiPrefs.radialBottombarEnabled === 'boolean'
    ? uiPrefs.radialBottombarEnabled
    : legacyQuickMenuStyle === 'bottombar';
  const resolvedRadialOrbEnabled = (() => {
    if (typeof uiPrefs.radialOrbEnabled === 'boolean') return uiPrefs.radialOrbEnabled;
    if (typeof uiPrefs.floatingOrbHidden === 'boolean') return !uiPrefs.floatingOrbHidden;
    return legacyQuickMenuStyle === 'floating';
  })();
  const validBarFontScales = new Set(['compact', 'standard', 'large']);
  const validComposerBarAligns = new Set(['center', 'right', 'spread']);
  const validFooterContrasts = new Set(['standard', 'high']);
  const resolveBarFontScale = (rawVal, legacySize) => {
    if (typeof rawVal === 'string' && validBarFontScales.has(rawVal)) return rawVal;
    const ls = String(legacySize || '').trim().toLowerCase();
    if (ls === 'small' || ls === 'sm' || ls === 'compact') return 'compact';
    if (ls === 'large' || ls === 'lg' || ls === 'big') return 'large';
    return 'standard';
  };
  const resolveComposerBarAlign = (rawVal) => {
    if (typeof rawVal === 'string' && validComposerBarAligns.has(rawVal)) return rawVal;
    return 'center';
  };
  const resolveFooterContrast = (rawVal, legacyHigh) => {
    if (typeof rawVal === 'string' && validFooterContrasts.has(rawVal)) return rawVal;
    if (legacyHigh === true || String(legacyHigh || '').trim().toLowerCase() === 'high') return 'high';
    return 'standard';
  };
  const resolveCapsuleMetricFontSize = (rawVal) => {
    const n = Number(rawVal);
    if (Number.isFinite(n) && n >= 8 && n <= 14) return Math.round(n);
    return 10;
  };
  const resolvedBarFontScale = resolveBarFontScale(uiPrefs.barFontScale, uiPrefs.composerStatusFontSize);
  const resolvedComposerBarAlign = resolveComposerBarAlign(uiPrefs.composerBarAlign);
  const resolvedFooterContrast = resolveFooterContrast(uiPrefs.footerContrast, uiPrefs.turnFooterHighContrast);
  const resolvedCapsuleMetricFontSize = resolveCapsuleMetricFontSize(uiPrefs.capsuleMetricFontSize);
  const sessionStatusStore = loadSessionStatusStore(targetDir);
  const resolvedSidebarStatusFilter = sanitizeSidebarStatusFilter(uiPrefs.sidebarStatusFilter);
  const resolvedQuotaBoardColorMode = uiPrefs.quotaBoardColorMode === 'progressive' ? 'progressive' : 'uniform';
  const { toPublicWebhookConfig } = loadWebhookModuleSafe();
  const publicWebhookNotification = toPublicWebhookConfig(uiPrefs.webhookNotification);
  const safeUiPrefs = { ...uiPrefs };
  if (uiPrefs.webhookNotification) safeUiPrefs.webhookNotification = publicWebhookNotification;
  sanitizeHeatThresholdPreference(safeUiPrefs);
  return {
    ok: true,
    customPlan,
    uiPreferences: safeUiPrefs,
    webhookNotification: publicWebhookNotification,
    contextPreferences,
    contextScopeMode: settings.contextScopeMode || 'unified',
    contextUnifiedPreference: settings.contextUnifiedPreference || { mode: 'default', limitTokens: null },
    savedHeatView: uiPrefs.savedHeatView || defaultViewPrefs.heatView,
    defaultViewPrefs,
    sessionCockpitLayout,
    fullPanelLayoutV1,
    composerGlow,
    typingPredictionFx,
    dynamicBg,
    ...dynamicBg,
    autoCheckUpdate: uiPrefs.autoCheckUpdate === true,
    allowBetaUpdates: uiPrefs.allowBetaUpdates === true,
    dockPosition: validDockPositions.has(uiPrefs.dockPosition) ? uiPrefs.dockPosition : 'flow',
    hideTopbar: uiPrefs.hideTopbar === true,
    topbarMode: resolvedTopbarMode,
    panelDockMode: resolvedPanelDockMode,
    autoHideTopbarOnDockedPanel,
    auxViewTab: uiPrefs.auxViewTab === 'browser' ? 'browser' : (uiPrefs.auxViewTab === 'both' ? 'both' : 'plugin'),
    auxOrder: uiPrefs.auxOrder === 'browser-first' ? 'browser-first' : 'plugin-first',
    auxLayoutMode: uiPrefs.auxLayoutMode === 'center' ? 'center' : 'full',
    auxCollapsed: uiPrefs.auxCollapsed === true,
    auxWidthPx: (Number.isFinite(Number(uiPrefs.auxWidthPx)) && Number(uiPrefs.auxWidthPx) >= 260 && Number(uiPrefs.auxWidthPx) <= 3200)
      ? Math.round(Number(uiPrefs.auxWidthPx))
      : null,
    auxSingleWidthPx: (Number.isFinite(Number(uiPrefs.auxSingleWidthPx)) && Number(uiPrefs.auxSingleWidthPx) >= 260 && Number(uiPrefs.auxSingleWidthPx) <= 3200)
      ? Math.round(Number(uiPrefs.auxSingleWidthPx))
      : null,
    auxTriWidthPx: (Number.isFinite(Number(uiPrefs.auxTriWidthPx)) && Number(uiPrefs.auxTriWidthPx) >= 600 && Number(uiPrefs.auxTriWidthPx) <= 3200)
      ? Math.round(Number(uiPrefs.auxTriWidthPx))
      : null,
    auxPluginSharePx: (Number.isFinite(Number(uiPrefs.auxPluginSharePx)) && Number(uiPrefs.auxPluginSharePx) >= 240 && Number(uiPrefs.auxPluginSharePx) <= 2400)
      ? Math.round(Number(uiPrefs.auxPluginSharePx))
      : null,
    auxRatios: (uiPrefs.auxRatios && typeof uiPrefs.auxRatios === 'object' && !Array.isArray(uiPrefs.auxRatios))
      ? uiPrefs.auxRatios
      : null,
    auxSessionWeights: (uiPrefs.auxSessionWeights && typeof uiPrefs.auxSessionWeights === 'object' && !Array.isArray(uiPrefs.auxSessionWeights))
      ? uiPrefs.auxSessionWeights
      : null,
    auxAutoCollapseSessions: uiPrefs.auxAutoCollapseSessions !== false,
    // 兼容历史旧配置：忽略残留手动折叠列表，始终以空数组返回防止旧折叠锁死窗格
    auxManualCollapsedPanes: [],
    quickMenuStyle: legacyQuickMenuStyle,
    radialOrbEnabled: resolvedRadialOrbEnabled,
    radialTopbarEnabled: resolvedRadialTopbarEnabled,
    radialBottombarEnabled: resolvedRadialBottombarEnabled,
    floatingOrbHidden: !resolvedRadialOrbEnabled,
    radialOrbPos: savedOrbPos,
    quotaBadgeWindowMode: validQuotaWindowModes.has(uiPrefs.quotaBadgeWindowMode) ? uiPrefs.quotaBadgeWindowMode : 'auto',
    autoQuotaRefreshEnabled: normalizeAutoQuotaSettings(uiPrefs).autoQuotaRefreshEnabled,
    autoQuotaRefreshIntervalMin: normalizeAutoQuotaSettings(uiPrefs).autoQuotaRefreshIntervalMin,
    perTurnQuotaStatsEnabled: normalizeAutoQuotaSettings(uiPrefs).perTurnQuotaStatsEnabled,
    directBackupAccountQuotaQueryEnabled: normalizeAutoQuotaSettings(uiPrefs).directBackupAccountQuotaQueryEnabled,
    customInstallPath: typeof uiPrefs.customInstallPath === 'string' ? uiPrefs.customInstallPath : '',
    speedDisplayMode: uiPrefs.speedDisplayMode === 'e2e' ? 'e2e' : (uiPrefs.speedDisplayMode === 'stream' ? 'stream' : (uiPrefs.speedDisplayMode === 'streaming' ? 'streaming' : 'streaming')),
    barFontScale: resolvedBarFontScale,
    composerBarAlign: resolvedComposerBarAlign,
    footerContrast: resolvedFooterContrast,
    capsuleMetricFontSize: resolvedCapsuleMetricFontSize,
    panelLanguage: hasExplicitPanelLanguage ? uiPrefs.panelLanguage : 'zh-CN',
    panelLanguageExplicit: hasExplicitPanelLanguage,
    showTurnFooterStats: uiPrefs.showTurnFooterStats !== false,
    showComposerQuotaSummary: uiPrefs.showComposerQuotaSummary !== false,
    hoverCardsEnabled: uiPrefs.hoverCardsEnabled !== false,
    simplifiedModelPickerEnabled: uiPrefs.simplifiedModelPickerEnabled === true,
    nextPromptEnabled: uiPrefs.nextPromptEnabled === true,
    workStepsTranslateEnabled: uiPrefs.workStepsTranslateEnabled !== false,
    sessionFourViewsEnabled: uiPrefs.sessionFourViewsEnabled === true,
    profileHomeEnabled: uiPrefs.profileHomeEnabled !== false,
    codeCollapseEnabled: uiPrefs.codeCollapseEnabled !== false,
    sessionStatusPillEnabled: uiPrefs.sessionStatusPillEnabled === true,
    rightPaneNativePopoverEntry: uiPrefs.rightPaneNativePopoverEntry !== false,
    rightPaneShowRecentTurns: uiPrefs.rightPaneShowRecentTurns !== false,
    sidebarStatusIconEnabled: uiPrefs.sidebarStatusIconEnabled === true,
    sidebarStatusReserveSpace: uiPrefs.sidebarStatusReserveSpace === true,
    sidebarStatusFilterBarEnabled: uiPrefs.sidebarStatusFilterBarEnabled === true,
    sidebarStatusRememberFilter: uiPrefs.sidebarStatusRememberFilter === true,
    sidebarStatusFilter: resolvedSidebarStatusFilter,
    sidebarStatusFilterExplicit: Array.isArray(uiPrefs.sidebarStatusFilter),
    sessionStatusMap: sessionStatusStore.map,
    sessionStatusMapPersisted: sessionStatusStore.exists,
    autoSessionStatusEnabled: uiPrefs.autoSessionStatusEnabled === true,
    autoSessionStatusEnabledExplicit: typeof uiPrefs.autoSessionStatusEnabled === 'boolean',
    hideAccountEmail: uiPrefs.hideAccountEmail === true,
    hideAccountEmailExplicit: typeof uiPrefs.hideAccountEmail === 'boolean',
    quotaBoardColorMode: resolvedQuotaBoardColorMode,
    quotaBoardColorModeExplicit: uiPrefs.quotaBoardColorMode === 'progressive' || uiPrefs.quotaBoardColorMode === 'uniform',
    compactModeToggleGuideSeen: uiPrefs.compactModeToggleGuideSeen === true,
    dualModeShowcaseV1017Seen: uiPrefs.dualModeShowcaseV1017Seen === true,
    showTopbarThemeSwitch: uiPrefs.showTopbarThemeSwitch !== false,
    fileLinkContextMenuEnabled: uiPrefs.fileLinkContextMenuEnabled !== false,
    sidebarContextMenuMode: (uiPrefs.sidebarContextMenuMode === 'native' || uiPrefs.sidebarContextMenuMode === 'compat')
      ? uiPrefs.sidebarContextMenuMode
      : 'enhanced',
    shareButtonPosition: (uiPrefs.shareButtonPosition === 'top-right' || uiPrefs.shareButtonPosition === 'top-left' || uiPrefs.shareButtonPosition === 'bottom-right' || uiPrefs.shareButtonPosition === 'bottom-left')
      ? uiPrefs.shareButtonPosition
      : 'off',
    shareButtonShowLabel: uiPrefs.shareButtonShowLabel === true,
    turnBranchEnabled: uiPrefs.turnBranchEnabled === true,
    sidebarQuickPinEnabled: uiPrefs.sidebarQuickPinEnabled !== false,
    sidebarAccountWidgetEnabled: uiPrefs.sidebarAccountWidgetEnabled !== false,
    themeMode: (uiPrefs.themeMode === 'light' || uiPrefs.themeMode === 'dark') ? uiPrefs.themeMode : 'auto',
    displayMode: uiPrefs.displayMode === 'compact' ? 'compact' : 'full',
    displayModePresets: normalizeDisplayModePresets(uiPrefs.displayModePresets),
    compactionLineObservations: (uiPrefs.compactionLineObservations && typeof uiPrefs.compactionLineObservations === 'object' && !Array.isArray(uiPrefs.compactionLineObservations))
      ? uiPrefs.compactionLineObservations
      : null,
    auxCoexistMode: uiPrefs.auxCoexistMode === 'split' ? 'split' : 'tab',
    nativeMountMode: uiPrefs.nativeMountMode === 'sidecar-only' ? 'sidecar-only' : 'dual',
    cloudCodeContextProxyEnabled: uiPrefs.cloudCodeContextProxyEnabled === true,
    cloudCodeContextOverrides: (uiPrefs.cloudCodeContextOverrides && typeof uiPrefs.cloudCodeContextOverrides === 'object' && !Array.isArray(uiPrefs.cloudCodeContextOverrides))
      ? uiPrefs.cloudCodeContextOverrides
      : {},
    cliAccountEmail: uiPrefs.cliAccountEmail || null,
    accounts: settings.accounts || {},
    updatedAt: settings.updatedAt || '',
    recoveredFromCorruption: Boolean(settings.recoveredFromCorruption)
  };
}

function savePluginSettings(payload = {}, options = {}) {
  if (!payload || typeof payload !== 'object') {
    return { ok: false, error: '无效的设置参数' };
  }
  const targetDir = typeof options === 'string'
    ? options
    : (options?.settingsPath || options?.targetDir || options?.agDir || options?.stateDir || payload?.settingsPath || payload?.targetDir || payload?.agDir || payload?.stateDir);
  const settings = loadCustomPlanSettings(targetDir);
  const rawKey = payload.account || payload.email || cachedTokenHistory?.planStatus?.email || settings.lastAccount || 'default';
  const key = String(rawKey).trim().toLowerCase() || 'default';

  if (payload.clearPlan === true) {
    delete settings.accounts[key];
    if (key === 'default' || settings.lastAccount === key) {
      delete settings.accounts['default'];
      settings.lastAccount = 'default';
    }
  } else if (payload.customPlan && typeof payload.customPlan === 'object') {
    // 账号隔离约束：新账号独立初始化，阻止从默认配置继承以避免跨账号数据污染
    const prev = settings.accounts[key] || {};
    const inputPlan = payload.customPlan;
    const mergedRaw = {
      ...prev,
      ...inputPlan,
      account: key,
      updatedAt: new Date().toISOString()
    };

    // 兼容层双向同步：若更新了兼容字段（如 currency），同步更新规范字段，防止被 prev 中的旧规范字段覆盖
    if (inputPlan.currency && !inputPlan.subscriptionCurrency) {
      mergedRaw.subscriptionCurrency = inputPlan.currency;
    }
    if (inputPlan.subscriptionCurrency && !inputPlan.currency) {
      mergedRaw.currency = inputPlan.subscriptionCurrency;
    }
    if (inputPlan.country && !inputPlan.accountRegion) {
      mergedRaw.accountRegion = inputPlan.country;
    }
    if (inputPlan.accountRegion && !inputPlan.country) {
      mergedRaw.country = inputPlan.accountRegion;
    }
    if (inputPlan.subscriptionRegion && !inputPlan.subscriptionCountry) {
      mergedRaw.subscriptionCountry = inputPlan.subscriptionRegion;
    }
    if (inputPlan.subscriptionCountry && !inputPlan.subscriptionRegion) {
      mergedRaw.subscriptionRegion = inputPlan.subscriptionCountry;
      mergedRaw.region = inputPlan.subscriptionCountry;
    }

    // 传入 null 或空字符串时，从合并对象中删除对应字段
    if (inputPlan.country === null || inputPlan.country === '' || inputPlan.accountRegion === null || inputPlan.accountRegion === '') {
      delete mergedRaw.country;
      delete mergedRaw.accountRegion;
    }
    if (inputPlan.subscriptionRegion === null || inputPlan.subscriptionRegion === '' || inputPlan.subscriptionCountry === null || inputPlan.subscriptionCountry === '' || inputPlan.region === null || inputPlan.region === '') {
      delete mergedRaw.subscriptionRegion;
      delete mergedRaw.subscriptionCountry;
      delete mergedRaw.region;
    }
    if (inputPlan.currency === null || inputPlan.currency === '' || inputPlan.subscriptionCurrency === null || inputPlan.subscriptionCurrency === '') {
      delete mergedRaw.currency;
      delete mergedRaw.subscriptionCurrency;
      delete mergedRaw.currencySymbol;
    }
    if (inputPlan.planTierOverride === null || inputPlan.planTierOverride === '' || String(inputPlan.planTierOverride).toLowerCase() === 'auto') {
      delete mergedRaw.planTierOverride;
    }
    if (inputPlan.priceMode === 'preset' && (inputPlan.actualPricePaid === null || inputPlan.actualPricePaid === undefined || inputPlan.resetCustomPaid === true)) {
      delete mergedRaw.actualPricePaid;
      delete mergedRaw.customActualPrice;
      mergedRaw.isZeroExtraCost = false;
    }

    const sanitized = sanitizeAccountPlanEntry(mergedRaw, key);
    if (!sanitized) {
      return { ok: false, error: '订阅设置格式无效' };
    }
    settings.accounts[key] = sanitized;
    if (key === 'default') {
      settings.accounts['default'] = { ...sanitized, account: 'default' };
    } else {
      settings.lastAccount = key;
      settings.accounts['default'] = { ...sanitized, account: 'default' };
    }
  }

  const topLevelUiPrefs = {};
  if (typeof payload.savedHeatView === 'string' && payload.savedHeatView) {
    topLevelUiPrefs.savedHeatView = payload.savedHeatView;
  }
  const validPanelLanguages = new Set([
    'zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'pt-BR', 'it',
    'ru', 'uk', 'ar', 'hi', 'id', 'vi', 'th', 'tr', 'nl', 'pl', 'nb-NO'
  ]);
  const validDockPositions = new Set(['flow', 'compact', 'fixed', 'aux', 'page', 'hide']);
  const validQuotaWindowModes = new Set(['auto', '5h', 'weekly', 'both']);
  const validSpeedDisplayModes = new Set(['stream', 'streaming', 'e2e']);
  const validQuickMenuStyles = new Set(['floating', 'topbar', 'bottombar', 'classic']);
  if (typeof payload.autoCheckUpdate === 'boolean') {
    topLevelUiPrefs.autoCheckUpdate = payload.autoCheckUpdate;
  }
  if (typeof payload.allowBetaUpdates === 'boolean') {
    topLevelUiPrefs.allowBetaUpdates = payload.allowBetaUpdates;
    cachedUpdateCheck = null;
    cachedUpdateCheckAt = 0;
  }
  if (typeof payload.topbarMode === 'string' && validTopbarModes.has(payload.topbarMode)) {
    topLevelUiPrefs.topbarMode = payload.topbarMode;
    topLevelUiPrefs.hideTopbar = payload.topbarMode === 'hidden';
    if (payload.topbarMode === 'compact') {
      topLevelUiPrefs.dockPosition = 'compact';
    } else if (payload.topbarMode === 'full') {
      topLevelUiPrefs.dockPosition = topLevelUiPrefs.panelDockMode === 'aux' ? 'aux' : (topLevelUiPrefs.panelDockMode === 'page' ? 'page' : 'flow');
    }
  }
  if (typeof payload.panelDockMode === 'string' && validPanelDockModes.has(payload.panelDockMode)) {
    topLevelUiPrefs.panelDockMode = payload.panelDockMode;
    if (payload.panelDockMode === 'aux') {
      topLevelUiPrefs.dockPosition = 'aux';
    } else if (payload.panelDockMode === 'page') {
      topLevelUiPrefs.dockPosition = 'page';
    } else {
      topLevelUiPrefs.dockPosition = topLevelUiPrefs.topbarMode === 'compact' ? 'compact' : 'flow';
    }
  }
  if (typeof payload.autoHideTopbarOnDockedPanel === 'boolean') {
    topLevelUiPrefs.autoHideTopbarOnDockedPanel = payload.autoHideTopbarOnDockedPanel;
  }
  if (typeof payload.dockPosition === 'string' && validDockPositions.has(payload.dockPosition)) {
    topLevelUiPrefs.dockPosition = payload.dockPosition;
    // 兼容映射到新字段
    if (payload.dockPosition === 'compact' || payload.dockPosition === 'fixed') {
      topLevelUiPrefs.topbarMode = 'compact';
      topLevelUiPrefs.panelDockMode = 'popover';
    } else if (payload.dockPosition === 'aux') {
      topLevelUiPrefs.panelDockMode = 'aux';
    } else if (payload.dockPosition === 'page') {
      topLevelUiPrefs.panelDockMode = 'page';
    } else if (payload.dockPosition === 'hide') {
      topLevelUiPrefs.topbarMode = 'hidden';
      topLevelUiPrefs.hideTopbar = true;
    } else if (payload.dockPosition === 'flow') {
      topLevelUiPrefs.topbarMode = 'full';
      topLevelUiPrefs.panelDockMode = 'popover';
    }
  }
  if (typeof payload.hideTopbar === 'boolean') {
    topLevelUiPrefs.hideTopbar = payload.hideTopbar;
    if (payload.hideTopbar) {
      topLevelUiPrefs.topbarMode = 'hidden';
    } else if (topLevelUiPrefs.topbarMode === 'hidden') {
      topLevelUiPrefs.topbarMode = 'full';
    }
  }
  if (typeof payload.quickMenuStyle === 'string' && validQuickMenuStyles.has(payload.quickMenuStyle)) {
    topLevelUiPrefs.quickMenuStyle = payload.quickMenuStyle;
  }
  if (typeof payload.radialOrbEnabled === 'boolean' || typeof payload.floatingOrbHidden === 'boolean') {
    const orbEnabled = typeof payload.radialOrbEnabled === 'boolean'
      ? payload.radialOrbEnabled
      : !payload.floatingOrbHidden;
    topLevelUiPrefs.radialOrbEnabled = orbEnabled;
    topLevelUiPrefs.floatingOrbHidden = !orbEnabled;
  }
  if (typeof payload.radialTopbarEnabled === 'boolean') {
    topLevelUiPrefs.radialTopbarEnabled = payload.radialTopbarEnabled;
  }
  if (typeof payload.radialBottombarEnabled === 'boolean') {
    topLevelUiPrefs.radialBottombarEnabled = payload.radialBottombarEnabled;
  }
  if (payload.radialOrbPos && typeof payload.radialOrbPos === 'object'
    && Number.isFinite(Number(payload.radialOrbPos.x)) && Number.isFinite(Number(payload.radialOrbPos.y))) {
    topLevelUiPrefs.radialOrbPos = {
      x: Math.round(Number(payload.radialOrbPos.x)),
      y: Math.round(Number(payload.radialOrbPos.y))
    };
  } else if (payload.radialOrbPos === null) {
    topLevelUiPrefs.radialOrbPos = null;
  }
  if (typeof payload.quotaBadgeWindowMode === 'string' && validQuotaWindowModes.has(payload.quotaBadgeWindowMode)) {
    topLevelUiPrefs.quotaBadgeWindowMode = payload.quotaBadgeWindowMode;
  }
  if (typeof payload.autoQuotaRefreshEnabled === 'boolean') {
    topLevelUiPrefs.autoQuotaRefreshEnabled = payload.autoQuotaRefreshEnabled;
  }
  if (typeof payload.perTurnQuotaStatsEnabled === 'boolean') {
    topLevelUiPrefs.perTurnQuotaStatsEnabled = payload.perTurnQuotaStatsEnabled;
  }
  if (typeof payload.directBackupAccountQuotaQueryEnabled === 'boolean') {
    topLevelUiPrefs.directBackupAccountQuotaQueryEnabled = payload.directBackupAccountQuotaQueryEnabled;
  }
  if (payload.autoQuotaRefreshIntervalMin !== undefined) {
    const parsedAutoMin = Number(payload.autoQuotaRefreshIntervalMin);
    if (VALID_AUTO_QUOTA_INTERVAL_MINUTES.includes(parsedAutoMin)) {
      topLevelUiPrefs.autoQuotaRefreshIntervalMin = parsedAutoMin;
    } else {
      topLevelUiPrefs.autoQuotaRefreshIntervalMin = 15;
    }
  }
  if (typeof payload.speedDisplayMode === 'string' && validSpeedDisplayModes.has(payload.speedDisplayMode)) {
    topLevelUiPrefs.speedDisplayMode = payload.speedDisplayMode;
  }
  // 自定义 Antigravity 安装路径，保存前必须能解析到真实 app.asar，空串表示清除
  if (payload.customInstallPath !== undefined) {
    const rawInstallPath = typeof payload.customInstallPath === 'string' ? payload.customInstallPath.trim() : '';
    if (!rawInstallPath) {
      topLevelUiPrefs.customInstallPath = '';
    } else {
      const installCheck = require('./asar-engine').inspectCustomAsarPath(rawInstallPath);
      if (!installCheck.ok) {
        return { ok: false, error: installCheck.error || '未找到可用的 app.asar' };
      }
      topLevelUiPrefs.customInstallPath = installCheck.asarPath;
    }
  }
  const validBarFontScales = new Set(['compact', 'standard', 'large']);
  const validComposerBarAligns = new Set(['center', 'right', 'spread']);
  const validFooterContrasts = new Set(['standard', 'high']);
  if (typeof payload.barFontScale === 'string' && validBarFontScales.has(payload.barFontScale)) {
    topLevelUiPrefs.barFontScale = payload.barFontScale;
  } else if (typeof payload.composerStatusFontSize === 'string') {
    const ls = payload.composerStatusFontSize.trim().toLowerCase();
    if (ls === 'small' || ls === 'sm' || ls === 'compact') topLevelUiPrefs.barFontScale = 'compact';
    else if (ls === 'large' || ls === 'lg' || ls === 'big') topLevelUiPrefs.barFontScale = 'large';
    else if (ls === 'standard' || ls === 'normal' || ls === 'medium') topLevelUiPrefs.barFontScale = 'standard';
  }
  if (typeof payload.composerBarAlign === 'string' && validComposerBarAligns.has(payload.composerBarAlign)) {
    topLevelUiPrefs.composerBarAlign = payload.composerBarAlign;
  }
  if (typeof payload.footerContrast === 'string' && validFooterContrasts.has(payload.footerContrast)) {
    topLevelUiPrefs.footerContrast = payload.footerContrast;
  } else if (typeof payload.turnFooterHighContrast === 'boolean') {
    topLevelUiPrefs.footerContrast = payload.turnFooterHighContrast ? 'high' : 'standard';
  }
  if (payload.capsuleMetricFontSize !== undefined) {
    if (payload.capsuleMetricFontSize === null) {
      topLevelUiPrefs.capsuleMetricFontSize = 10;
    } else {
      const capFs = Number(payload.capsuleMetricFontSize);
      if (Number.isFinite(capFs) && capFs >= 8 && capFs <= 14) {
        topLevelUiPrefs.capsuleMetricFontSize = Math.round(capFs);
      }
    }
  }
  if (typeof payload.panelLanguage === 'string' && validPanelLanguages.has(payload.panelLanguage)) {
    topLevelUiPrefs.panelLanguage = payload.panelLanguage;
  }
  if (typeof payload.showTurnFooterStats === 'boolean') {
    topLevelUiPrefs.showTurnFooterStats = payload.showTurnFooterStats;
  }
  if (typeof payload.showComposerQuotaSummary === 'boolean') {
    topLevelUiPrefs.showComposerQuotaSummary = payload.showComposerQuotaSummary;
  }
  if (typeof payload.hoverCardsEnabled === 'boolean') {
    topLevelUiPrefs.hoverCardsEnabled = payload.hoverCardsEnabled;
  }
  if (typeof payload.simplifiedModelPickerEnabled === 'boolean') {
    topLevelUiPrefs.simplifiedModelPickerEnabled = payload.simplifiedModelPickerEnabled;
  }
  if (typeof payload.nextPromptEnabled === 'boolean') {
    topLevelUiPrefs.nextPromptEnabled = payload.nextPromptEnabled;
  }
  if (typeof payload.workStepsTranslateEnabled === 'boolean') {
    topLevelUiPrefs.workStepsTranslateEnabled = payload.workStepsTranslateEnabled;
  }
  if (typeof payload.sessionFourViewsEnabled === 'boolean') {
    topLevelUiPrefs.sessionFourViewsEnabled = payload.sessionFourViewsEnabled;
  }
  if (typeof payload.profileHomeEnabled === 'boolean') {
    topLevelUiPrefs.profileHomeEnabled = payload.profileHomeEnabled;
  }
  if (typeof payload.codeCollapseEnabled === 'boolean') {
    topLevelUiPrefs.codeCollapseEnabled = payload.codeCollapseEnabled;
  }
  if (typeof payload.turnBranchEnabled === 'boolean') {
    topLevelUiPrefs.turnBranchEnabled = payload.turnBranchEnabled;
  }
  if (typeof payload.sidebarQuickPinEnabled === 'boolean') {
    topLevelUiPrefs.sidebarQuickPinEnabled = payload.sidebarQuickPinEnabled;
  }
  if (typeof payload.sidebarAccountWidgetEnabled === 'boolean') {
    topLevelUiPrefs.sidebarAccountWidgetEnabled = payload.sidebarAccountWidgetEnabled;
  }
  if (typeof payload.sessionStatusPillEnabled === 'boolean') {
    topLevelUiPrefs.sessionStatusPillEnabled = payload.sessionStatusPillEnabled;
  }
  if (typeof payload.rightPaneNativePopoverEntry === 'boolean') {
    topLevelUiPrefs.rightPaneNativePopoverEntry = payload.rightPaneNativePopoverEntry;
  }
  if (typeof payload.rightPaneShowRecentTurns === 'boolean') {
    topLevelUiPrefs.rightPaneShowRecentTurns = payload.rightPaneShowRecentTurns;
  }
  if (typeof payload.sidebarStatusIconEnabled === 'boolean') {
    topLevelUiPrefs.sidebarStatusIconEnabled = payload.sidebarStatusIconEnabled;
  }
  if (typeof payload.sidebarStatusReserveSpace === 'boolean') {
    topLevelUiPrefs.sidebarStatusReserveSpace = payload.sidebarStatusReserveSpace;
  }
  if (typeof payload.sidebarStatusFilterBarEnabled === 'boolean') {
    topLevelUiPrefs.sidebarStatusFilterBarEnabled = payload.sidebarStatusFilterBarEnabled;
  }
  if (typeof payload.sidebarStatusRememberFilter === 'boolean') {
    topLevelUiPrefs.sidebarStatusRememberFilter = payload.sidebarStatusRememberFilter;
  }
  if (typeof payload.fileLinkContextMenuEnabled === 'boolean') {
    topLevelUiPrefs.fileLinkContextMenuEnabled = payload.fileLinkContextMenuEnabled;
  }
  if (typeof payload.sidebarContextMenuMode === 'string') {
    const mode = payload.sidebarContextMenuMode.trim().toLowerCase();
    if (mode === 'enhanced' || mode === 'compat' || mode === 'native') {
      topLevelUiPrefs.sidebarContextMenuMode = mode;
    }
  }
  if (typeof payload.shareButtonPosition === 'string') {
    const pos = payload.shareButtonPosition.trim().toLowerCase();
    if (pos === 'off' || pos === 'top-right' || pos === 'top-left' || pos === 'bottom-right' || pos === 'bottom-left') {
      topLevelUiPrefs.shareButtonPosition = pos;
    }
  }
  if (typeof payload.shareButtonShowLabel === 'boolean') {
    topLevelUiPrefs.shareButtonShowLabel = payload.shareButtonShowLabel;
  }
  if (typeof payload.themeMode === 'string') {
    const tm = payload.themeMode.trim().toLowerCase();
    if (tm === 'auto' || tm === 'light' || tm === 'dark') {
      topLevelUiPrefs.themeMode = tm;
    }
  }
  if (typeof payload.displayMode === 'string') {
    const dm = payload.displayMode.trim().toLowerCase();
    if (dm === 'compact' || dm === 'full') {
      topLevelUiPrefs.displayMode = dm;
    }
  }
  if (payload.displayModePresets && typeof payload.displayModePresets === 'object' && !Array.isArray(payload.displayModePresets)) {
    topLevelUiPrefs.displayModePresets = payload.displayModePresets;
  }
  if (typeof payload.autoSessionStatusEnabled === 'boolean') {
    topLevelUiPrefs.autoSessionStatusEnabled = payload.autoSessionStatusEnabled;
  }
  if (Array.isArray(payload.sidebarStatusFilter)) {
    topLevelUiPrefs.sidebarStatusFilter = sanitizeSidebarStatusFilter(payload.sidebarStatusFilter);
  }
  if (typeof payload.hideAccountEmail === 'boolean') {
    topLevelUiPrefs.hideAccountEmail = payload.hideAccountEmail;
  }
  if (typeof payload.quotaBoardColorMode === 'string') {
    const qcm = payload.quotaBoardColorMode.trim().toLowerCase();
    if (qcm === 'uniform' || qcm === 'progressive') {
      topLevelUiPrefs.quotaBoardColorMode = qcm;
    }
  }
  if (typeof payload.compactModeToggleGuideSeen === 'boolean') {
    topLevelUiPrefs.compactModeToggleGuideSeen = payload.compactModeToggleGuideSeen;
  }
  if (typeof payload.dualModeShowcaseV1017Seen === 'boolean') {
    topLevelUiPrefs.dualModeShowcaseV1017Seen = payload.dualModeShowcaseV1017Seen;
  }
  if (typeof payload.showTopbarThemeSwitch === 'boolean') {
    topLevelUiPrefs.showTopbarThemeSwitch = payload.showTopbarThemeSwitch;
  }
  const incomingSessionStatusMap = (payload.sessionStatusMap && typeof payload.sessionStatusMap === 'object' && !Array.isArray(payload.sessionStatusMap))
    ? payload.sessionStatusMap
    : ((payload.uiPreferences?.sessionStatusMap && typeof payload.uiPreferences.sessionStatusMap === 'object' && !Array.isArray(payload.uiPreferences.sessionStatusMap))
      ? payload.uiPreferences.sessionStatusMap
      : null);
  if (incomingSessionStatusMap) {
    const ssRes = saveSessionStatusStore(incomingSessionStatusMap, targetDir);
    if (!ssRes.ok) {
      return { ok: false, error: ssRes.error || '会话状态落盘失败' };
    }
  }
  if (payload.compactionLineObservations && typeof payload.compactionLineObservations === 'object' && !Array.isArray(payload.compactionLineObservations)) {
    topLevelUiPrefs.compactionLineObservations = payload.compactionLineObservations;
  }
  if (typeof payload.cliAccountEmail === 'string') {
    topLevelUiPrefs.cliAccountEmail = payload.cliAccountEmail.trim() || null;
  } else if (payload.cliAccountEmail === null) {
    topLevelUiPrefs.cliAccountEmail = null;
  }
  if (payload.auxViewTab === 'plugin' || payload.auxViewTab === 'browser' || payload.auxViewTab === 'both') {
    topLevelUiPrefs.auxViewTab = payload.auxViewTab;
  }
  if (payload.auxCoexistMode === 'tab' || payload.auxCoexistMode === 'split') {
    topLevelUiPrefs.auxCoexistMode = payload.auxCoexistMode;
  }
  if (payload.auxOrder === 'plugin-first' || payload.auxOrder === 'browser-first') {
    topLevelUiPrefs.auxOrder = payload.auxOrder;
  }
  if (payload.auxLayoutMode === 'center' || payload.auxLayoutMode === 'full') {
    topLevelUiPrefs.auxLayoutMode = payload.auxLayoutMode;
  }
  if (typeof payload.auxCollapsed === 'boolean') {
    topLevelUiPrefs.auxCollapsed = payload.auxCollapsed;
  }
  if (payload.auxWidthPx !== undefined) {
    const aw = Number(payload.auxWidthPx);
    if (payload.auxWidthPx === null) {
      topLevelUiPrefs.auxWidthPx = null;
    } else if (Number.isFinite(aw) && aw >= 260 && aw <= 3200) {
      topLevelUiPrefs.auxWidthPx = Math.round(aw);
    }
  }
  if (payload.auxSingleWidthPx !== undefined) {
    const sw = Number(payload.auxSingleWidthPx);
    if (payload.auxSingleWidthPx === null) {
      topLevelUiPrefs.auxSingleWidthPx = null;
    } else if (Number.isFinite(sw) && sw >= 260 && sw <= 3200) {
      topLevelUiPrefs.auxSingleWidthPx = Math.round(sw);
    }
  }
  if (payload.auxTriWidthPx !== undefined) {
    const tw = Number(payload.auxTriWidthPx);
    if (payload.auxTriWidthPx === null) {
      topLevelUiPrefs.auxTriWidthPx = null;
    } else if (Number.isFinite(tw) && tw >= 600 && tw <= 3200) {
      topLevelUiPrefs.auxTriWidthPx = Math.round(tw);
    }
  }
  if (payload.auxPluginSharePx !== undefined) {
    const sp = Number(payload.auxPluginSharePx);
    if (payload.auxPluginSharePx === null) {
      topLevelUiPrefs.auxPluginSharePx = null;
    } else if (Number.isFinite(sp) && sp >= 240 && sp <= 2400) {
      topLevelUiPrefs.auxPluginSharePx = Math.round(sp);
    }
  }
  if (payload.auxRatios && typeof payload.auxRatios === 'object' && !Array.isArray(payload.auxRatios)) {
    const cleanRatios = {};
    const clampR = (v) => (Number.isFinite(Number(v)) && Number(v) > 0.05 && Number(v) < 0.95 ? Number(Number(v).toFixed(4)) : null);
    if (payload.auxRatios.tripane && typeof payload.auxRatios.tripane === 'object') {
      const s = clampR(payload.auxRatios.tripane.sessions ?? payload.auxRatios.tripane.session);
      const p = clampR(payload.auxRatios.tripane.plugin);
      const b = clampR(payload.auxRatios.tripane.browser);
      if (s && p && b) cleanRatios.tripane = { sessions: s, plugin: p, browser: b };
    }
    if (payload.auxRatios.pluginOnly && typeof payload.auxRatios.pluginOnly === 'object') {
      const p = clampR(payload.auxRatios.pluginOnly.plugin);
      const s = clampR(payload.auxRatios.pluginOnly.sessions ?? payload.auxRatios.pluginOnly.session ?? (p ? 1 - p : null));
      if (s && p) cleanRatios.pluginOnly = { sessions: s, plugin: p };
    }
    if (payload.auxRatios.browserOnly && typeof payload.auxRatios.browserOnly === 'object') {
      const b = clampR(payload.auxRatios.browserOnly.browser);
      const s = clampR(payload.auxRatios.browserOnly.sessions ?? payload.auxRatios.browserOnly.session ?? (b ? 1 - b : null));
      if (s && b) cleanRatios.browserOnly = { sessions: s, browser: b };
    }
    if (Object.keys(cleanRatios).length > 0) {
      topLevelUiPrefs.auxRatios = {
        ...(settings.uiPreferences?.auxRatios && typeof settings.uiPreferences.auxRatios === 'object' ? settings.uiPreferences.auxRatios : {}),
        ...cleanRatios
      };
    }
  }
  if (payload.auxSessionWeights && typeof payload.auxSessionWeights === 'object' && !Array.isArray(payload.auxSessionWeights)) {
    const cleanWeights = {};
    for (const [k, v] of Object.entries(payload.auxSessionWeights).slice(0, 16)) {
      const n = Number(v);
      if (k && Number.isFinite(n) && n >= 0.05 && n <= 10) {
        cleanWeights[String(k).slice(0, 96)] = Number(n.toFixed(4));
      }
    }
    topLevelUiPrefs.auxSessionWeights = cleanWeights;
  }
  if (typeof payload.auxAutoCollapseSessions === 'boolean') {
    topLevelUiPrefs.auxAutoCollapseSessions = payload.auxAutoCollapseSessions;
  }
  // 兼容旧客户端写盘请求：不再持久化手动会话折叠列表
  if (Array.isArray(payload.auxManualCollapsedPanes)) {
    topLevelUiPrefs.auxManualCollapsedPanes = [];
  }
  const rawViewPrefs = (payload.defaultViewPrefs && typeof payload.defaultViewPrefs === 'object' && !Array.isArray(payload.defaultViewPrefs))
    ? payload.defaultViewPrefs
    : ((payload.uiPreferences?.defaultViewPrefs && typeof payload.uiPreferences.defaultViewPrefs === 'object' && !Array.isArray(payload.uiPreferences.defaultViewPrefs))
      ? payload.uiPreferences.defaultViewPrefs
      : null);
  if (rawViewPrefs) {
    const mergedRaw = {
      ...(settings.uiPreferences?.defaultViewPrefs || {}),
      ...rawViewPrefs
    };
    const sanitizedViews = sanitizeDefaultViewPrefs(mergedRaw, topLevelUiPrefs.savedHeatView || settings.uiPreferences?.savedHeatView);
    topLevelUiPrefs.defaultViewPrefs = sanitizedViews;
    topLevelUiPrefs.savedHeatView = sanitizedViews.heatView;
  }
  const rawCockpitLayout = payload.sessionCockpitLayout !== undefined
    ? payload.sessionCockpitLayout
    : payload.uiPreferences?.sessionCockpitLayout;
  if (rawCockpitLayout !== undefined) {
    const cleanLayout = sanitizeSessionCockpitLayout(rawCockpitLayout);
    if (cleanLayout) {
      topLevelUiPrefs.sessionCockpitLayout = cleanLayout;
    } else if (rawCockpitLayout === null) {
      topLevelUiPrefs.sessionCockpitLayout = null;
    }
  }
  const rawFullPanelLayout = payload.fullPanelLayoutV1 !== undefined
    ? payload.fullPanelLayoutV1
    : payload.uiPreferences?.fullPanelLayoutV1;
  if (rawFullPanelLayout !== undefined) {
    const cleanFull = sanitizeFullPanelLayoutV1(rawFullPanelLayout);
    if (cleanFull) {
      topLevelUiPrefs.fullPanelLayoutV1 = cleanFull;
    } else if (rawFullPanelLayout === null) {
      topLevelUiPrefs.fullPanelLayoutV1 = null;
    }
  }
  const rawComposerGlow = payload.composerGlow !== undefined
    ? payload.composerGlow
    : payload.uiPreferences?.composerGlow;
  if (rawComposerGlow !== undefined) {
    if (rawComposerGlow === null) {
      topLevelUiPrefs.composerGlow = sanitizeComposerGlowPrefs(COMPOSER_GLOW_DEFAULTS);
    } else if (rawComposerGlow && typeof rawComposerGlow === 'object' && !Array.isArray(rawComposerGlow)) {
      const mergedGlow = {
        ...(settings.uiPreferences?.composerGlow && typeof settings.uiPreferences.composerGlow === 'object' ? settings.uiPreferences.composerGlow : {}),
        ...rawComposerGlow,
        ...(rawComposerGlow.weights && typeof rawComposerGlow.weights === 'object' && !Array.isArray(rawComposerGlow.weights)
          ? { weights: { ...rawComposerGlow.weights } }
          : {})
      };
      topLevelUiPrefs.composerGlow = sanitizeComposerGlowPrefs(mergedGlow);
    }
  }
  const rawTypingPredictionFx = payload.typingPredictionFx !== undefined
    ? payload.typingPredictionFx
    : payload.uiPreferences?.typingPredictionFx;
  if (rawTypingPredictionFx !== undefined) {
    if (rawTypingPredictionFx === null) {
      topLevelUiPrefs.typingPredictionFx = sanitizeTypingPredictionFxPrefs(TYPING_PREDICTION_FX_DEFAULTS);
    } else if (rawTypingPredictionFx && typeof rawTypingPredictionFx === 'object' && !Array.isArray(rawTypingPredictionFx)) {
      const mergedTfx = {
        ...(settings.uiPreferences?.typingPredictionFx && typeof settings.uiPreferences.typingPredictionFx === 'object' ? settings.uiPreferences.typingPredictionFx : {}),
        ...rawTypingPredictionFx
      };
      topLevelUiPrefs.typingPredictionFx = sanitizeTypingPredictionFxPrefs(mergedTfx);
    }
  }
  const rawDynamicBgObj = payload.dynamicBg !== undefined
    ? payload.dynamicBg
    : payload.uiPreferences?.dynamicBg;
  const flatDynamicBgPatch = {};
  let hasFlatDynamicBg = false;
  for (const k of DYNAMIC_BG_KEYS) {
    if (payload[k] !== undefined) {
      flatDynamicBgPatch[k] = payload[k];
      hasFlatDynamicBg = true;
    } else if (payload.uiPreferences && payload.uiPreferences[k] !== undefined) {
      flatDynamicBgPatch[k] = payload.uiPreferences[k];
      hasFlatDynamicBg = true;
    }
  }
  if (rawDynamicBgObj !== undefined || hasFlatDynamicBg) {
    if (rawDynamicBgObj === null && !hasFlatDynamicBg) {
      const resetDbg = sanitizeDynamicBgPrefs(DYNAMIC_BG_DEFAULTS);
      topLevelUiPrefs.dynamicBg = resetDbg;
      Object.assign(topLevelUiPrefs, resetDbg);
    } else {
      const existingDbg = {};
      if (settings.uiPreferences?.dynamicBg && typeof settings.uiPreferences.dynamicBg === 'object' && !Array.isArray(settings.uiPreferences.dynamicBg)) {
        Object.assign(existingDbg, settings.uiPreferences.dynamicBg);
      }
      for (const k of DYNAMIC_BG_KEYS) {
        if (settings.uiPreferences?.[k] !== undefined) existingDbg[k] = settings.uiPreferences[k];
      }
      const mergedDbg = {
        ...existingDbg,
        ...(rawDynamicBgObj && typeof rawDynamicBgObj === 'object' && !Array.isArray(rawDynamicBgObj) ? rawDynamicBgObj : {}),
        ...flatDynamicBgPatch
      };
      const cleanDbg = sanitizeDynamicBgPrefs(mergedDbg);
      topLevelUiPrefs.dynamicBg = cleanDbg;
      Object.assign(topLevelUiPrefs, cleanDbg);
    }
  }
  if (payload.nativeMountMode !== undefined) {
    topLevelUiPrefs.nativeMountMode = payload.nativeMountMode;
  }
  if (payload.cloudCodeContextProxyEnabled !== undefined) {
    topLevelUiPrefs.cloudCodeContextProxyEnabled = payload.cloudCodeContextProxyEnabled;
  }
  if (payload.cloudCodeContextOverrides !== undefined) {
    topLevelUiPrefs.cloudCodeContextOverrides = payload.cloudCodeContextOverrides;
  }
  const rawWebhookPatch = payload.webhookNotification !== undefined
    ? payload.webhookNotification
    : payload.uiPreferences?.webhookNotification;
  if (rawWebhookPatch !== undefined) {
    const webhookMod = loadWebhookModuleSafe();
    if (rawWebhookPatch === null) {
      topLevelUiPrefs.webhookNotification = webhookMod.sanitizeStoredWebhookConfig(webhookMod.DEFAULT_WEBHOOK_CONFIG);
    } else {
      const whMerged = webhookMod.mergeWebhookConfigWithExisting(rawWebhookPatch, settings.uiPreferences?.webhookNotification);
      if (!whMerged.ok) {
        return { ok: false, code: whMerged.code || 'invalid_webhook', error: whMerged.error || 'Webhook 配置无效' };
      }
      topLevelUiPrefs.webhookNotification = whMerged.config;
    }
  }
  const incomingUiPrefs = (payload.uiPreferences && typeof payload.uiPreferences === 'object' && !Array.isArray(payload.uiPreferences))
    ? { ...payload.uiPreferences, ...topLevelUiPrefs }
    : (Object.keys(topLevelUiPrefs).length > 0 ? topLevelUiPrefs : null);

  if (incomingUiPrefs) {
    if (incomingUiPrefs.autoCompactEnabled !== undefined && typeof incomingUiPrefs.autoCompactEnabled !== 'boolean') {
      return { ok: false, error: '无效的自动压缩开关' };
    }
    if (incomingUiPrefs.autoCompactThreshold !== undefined && (!Number.isInteger(incomingUiPrefs.autoCompactThreshold)
      || incomingUiPrefs.autoCompactThreshold < 50 || incomingUiPrefs.autoCompactThreshold > 99)) {
      return { ok: false, error: '自动压缩阈值必须为 50 到 99 的整数' };
    }
    if (incomingUiPrefs.panelLanguage !== undefined && !validPanelLanguages.has(incomingUiPrefs.panelLanguage)) {
      delete incomingUiPrefs.panelLanguage;
    }
    if (incomingUiPrefs.speedDisplayMode !== undefined && !validSpeedDisplayModes.has(incomingUiPrefs.speedDisplayMode)) {
      delete incomingUiPrefs.speedDisplayMode;
    }
    if (incomingUiPrefs.autoQuotaRefreshEnabled !== undefined) {
      incomingUiPrefs.autoQuotaRefreshEnabled = Boolean(incomingUiPrefs.autoQuotaRefreshEnabled);
    }
    if (incomingUiPrefs.perTurnQuotaStatsEnabled !== undefined) {
      incomingUiPrefs.perTurnQuotaStatsEnabled = Boolean(incomingUiPrefs.perTurnQuotaStatsEnabled);
    }
    if (incomingUiPrefs.sessionStatusPillEnabled !== undefined) {
      incomingUiPrefs.sessionStatusPillEnabled = Boolean(incomingUiPrefs.sessionStatusPillEnabled);
    }
    if (incomingUiPrefs.rightPaneNativePopoverEntry !== undefined) {
      incomingUiPrefs.rightPaneNativePopoverEntry = Boolean(incomingUiPrefs.rightPaneNativePopoverEntry);
    }
    if (incomingUiPrefs.rightPaneShowRecentTurns !== undefined) {
      incomingUiPrefs.rightPaneShowRecentTurns = Boolean(incomingUiPrefs.rightPaneShowRecentTurns);
    }
    if (incomingUiPrefs.sidebarStatusIconEnabled !== undefined) {
      incomingUiPrefs.sidebarStatusIconEnabled = Boolean(incomingUiPrefs.sidebarStatusIconEnabled);
    }
    if (incomingUiPrefs.sidebarStatusReserveSpace !== undefined) {
      incomingUiPrefs.sidebarStatusReserveSpace = Boolean(incomingUiPrefs.sidebarStatusReserveSpace);
    }
    if (incomingUiPrefs.sidebarStatusFilterBarEnabled !== undefined) {
      incomingUiPrefs.sidebarStatusFilterBarEnabled = Boolean(incomingUiPrefs.sidebarStatusFilterBarEnabled);
    }
    if (incomingUiPrefs.sidebarStatusRememberFilter !== undefined) {
      incomingUiPrefs.sidebarStatusRememberFilter = Boolean(incomingUiPrefs.sidebarStatusRememberFilter);
    }
    if (incomingUiPrefs.sessionStatusMap !== undefined) {
      delete incomingUiPrefs.sessionStatusMap;
    }
    if (incomingUiPrefs.autoSessionStatusEnabled !== undefined) {
      incomingUiPrefs.autoSessionStatusEnabled = Boolean(incomingUiPrefs.autoSessionStatusEnabled);
    }
    if (incomingUiPrefs.sidebarStatusFilter !== undefined) {
      if (Array.isArray(incomingUiPrefs.sidebarStatusFilter)) {
        incomingUiPrefs.sidebarStatusFilter = sanitizeSidebarStatusFilter(incomingUiPrefs.sidebarStatusFilter);
      } else {
        delete incomingUiPrefs.sidebarStatusFilter;
      }
    }
    if (incomingUiPrefs.hideAccountEmail !== undefined) {
      incomingUiPrefs.hideAccountEmail = Boolean(incomingUiPrefs.hideAccountEmail);
    }
    if (incomingUiPrefs.quotaBoardColorMode !== undefined) {
      const qcmVal = String(incomingUiPrefs.quotaBoardColorMode || '').trim().toLowerCase();
      if (qcmVal === 'uniform' || qcmVal === 'progressive') incomingUiPrefs.quotaBoardColorMode = qcmVal;
      else delete incomingUiPrefs.quotaBoardColorMode;
    }
    if (incomingUiPrefs.compactModeToggleGuideSeen !== undefined) {
      incomingUiPrefs.compactModeToggleGuideSeen = Boolean(incomingUiPrefs.compactModeToggleGuideSeen);
    }
    if (incomingUiPrefs.dualModeShowcaseV1017Seen !== undefined) {
      incomingUiPrefs.dualModeShowcaseV1017Seen = Boolean(incomingUiPrefs.dualModeShowcaseV1017Seen);
    }
    if (incomingUiPrefs.showTopbarThemeSwitch !== undefined) {
      incomingUiPrefs.showTopbarThemeSwitch = Boolean(incomingUiPrefs.showTopbarThemeSwitch);
    }
    if (incomingUiPrefs.fileLinkContextMenuEnabled !== undefined) {
      incomingUiPrefs.fileLinkContextMenuEnabled = Boolean(incomingUiPrefs.fileLinkContextMenuEnabled);
    }
    if (incomingUiPrefs.sidebarContextMenuMode !== undefined) {
      const modeVal = String(incomingUiPrefs.sidebarContextMenuMode || '').trim().toLowerCase();
      if (modeVal === 'enhanced' || modeVal === 'compat' || modeVal === 'native') {
        incomingUiPrefs.sidebarContextMenuMode = modeVal;
      } else {
        delete incomingUiPrefs.sidebarContextMenuMode;
      }
    }
    if (incomingUiPrefs.directBackupAccountQuotaQueryEnabled !== undefined) {
      incomingUiPrefs.directBackupAccountQuotaQueryEnabled = Boolean(incomingUiPrefs.directBackupAccountQuotaQueryEnabled);
    }
    if (incomingUiPrefs.shareButtonPosition !== undefined) {
      const validSharePositions = new Set(['off', 'top-right', 'top-left', 'bottom-right', 'bottom-left']);
      const posVal = String(incomingUiPrefs.shareButtonPosition || '').trim().toLowerCase();
      if (validSharePositions.has(posVal)) incomingUiPrefs.shareButtonPosition = posVal;
      else delete incomingUiPrefs.shareButtonPosition;
    }
    if (incomingUiPrefs.sessionFourViewsEnabled !== undefined) {
      incomingUiPrefs.sessionFourViewsEnabled = Boolean(incomingUiPrefs.sessionFourViewsEnabled);
    }
    if (incomingUiPrefs.profileHomeEnabled !== undefined) {
      incomingUiPrefs.profileHomeEnabled = Boolean(incomingUiPrefs.profileHomeEnabled);
    }
    if (incomingUiPrefs.codeCollapseEnabled !== undefined) {
      incomingUiPrefs.codeCollapseEnabled = Boolean(incomingUiPrefs.codeCollapseEnabled);
    }
    if (incomingUiPrefs.turnBranchEnabled !== undefined) {
      incomingUiPrefs.turnBranchEnabled = Boolean(incomingUiPrefs.turnBranchEnabled);
    }
    if (incomingUiPrefs.sidebarQuickPinEnabled !== undefined) {
      incomingUiPrefs.sidebarQuickPinEnabled = Boolean(incomingUiPrefs.sidebarQuickPinEnabled);
    }
    if (incomingUiPrefs.sidebarAccountWidgetEnabled !== undefined) {
      incomingUiPrefs.sidebarAccountWidgetEnabled = Boolean(incomingUiPrefs.sidebarAccountWidgetEnabled);
    }
    if (incomingUiPrefs.shareButtonShowLabel !== undefined) {
      incomingUiPrefs.shareButtonShowLabel = Boolean(incomingUiPrefs.shareButtonShowLabel);
    }
    if (incomingUiPrefs.themeMode !== undefined) {
      const tmVal = String(incomingUiPrefs.themeMode || '').trim().toLowerCase();
      if (tmVal === 'auto' || tmVal === 'light' || tmVal === 'dark') incomingUiPrefs.themeMode = tmVal;
      else delete incomingUiPrefs.themeMode;
    }
    if (incomingUiPrefs.displayMode !== undefined) {
      const dmVal = String(incomingUiPrefs.displayMode || '').trim().toLowerCase();
      if (dmVal === 'compact' || dmVal === 'full') incomingUiPrefs.displayMode = dmVal;
      else delete incomingUiPrefs.displayMode;
    }
    if (incomingUiPrefs.displayModePresets !== undefined) {
      if (incomingUiPrefs.displayModePresets && typeof incomingUiPrefs.displayModePresets === 'object' && !Array.isArray(incomingUiPrefs.displayModePresets)) {
        const prevPresets = normalizeDisplayModePresets(settings.uiPreferences?.displayModePresets);
        const nextPresets = {
          compact: { ...prevPresets.compact },
          full: { ...prevPresets.full }
        };
        for (const mode of ['compact', 'full']) {
          const patch = incomingUiPrefs.displayModePresets[mode];
          if (!patch || typeof patch !== 'object' || Array.isArray(patch)) continue;
          for (const key of Object.keys(DEFAULT_DISPLAY_MODE_PRESETS[mode])) {
            if (typeof patch[key] === 'boolean') nextPresets[mode][key] = patch[key];
          }
        }
        incomingUiPrefs.displayModePresets = nextPresets;
      } else {
        delete incomingUiPrefs.displayModePresets;
      }
    }
    if (incomingUiPrefs.compactionLineObservations !== undefined) {
      if (!incomingUiPrefs.compactionLineObservations || typeof incomingUiPrefs.compactionLineObservations !== 'object' || Array.isArray(incomingUiPrefs.compactionLineObservations)) {
        delete incomingUiPrefs.compactionLineObservations;
      }
    }
    if (incomingUiPrefs.auxCoexistMode !== undefined) {
      if (incomingUiPrefs.auxCoexistMode !== 'tab' && incomingUiPrefs.auxCoexistMode !== 'split') {
        delete incomingUiPrefs.auxCoexistMode;
      }
    }
    if (incomingUiPrefs.nativeMountMode !== undefined) {
      incomingUiPrefs.nativeMountMode = incomingUiPrefs.nativeMountMode === 'sidecar-only' ? 'sidecar-only' : 'dual';
    }
    if (incomingUiPrefs.cloudCodeContextProxyEnabled !== undefined) {
      incomingUiPrefs.cloudCodeContextProxyEnabled = Boolean(incomingUiPrefs.cloudCodeContextProxyEnabled);
    }
    if (incomingUiPrefs.cloudCodeContextOverrides !== undefined) {
      const { normalizeContextOverrides } = require('./cloudcode-proxy');
      incomingUiPrefs.cloudCodeContextOverrides = normalizeContextOverrides(incomingUiPrefs.cloudCodeContextOverrides);
    }
    if (incomingUiPrefs.autoQuotaRefreshIntervalMin !== undefined) {
      const parsedMin = Number(incomingUiPrefs.autoQuotaRefreshIntervalMin);
      incomingUiPrefs.autoQuotaRefreshIntervalMin = VALID_AUTO_QUOTA_INTERVAL_MINUTES.includes(parsedMin) ? parsedMin : 15;
    }
    if (
      incomingUiPrefs.autoQuotaRefreshEnabled !== undefined
      || incomingUiPrefs.autoQuotaRefreshIntervalMin !== undefined
      || incomingUiPrefs.perTurnQuotaStatsEnabled !== undefined
      || incomingUiPrefs.directBackupAccountQuotaQueryEnabled !== undefined
    ) {
      sharedAutoQuotaGate.updateSettings({
        ...(incomingUiPrefs.autoQuotaRefreshEnabled !== undefined ? { enabled: incomingUiPrefs.autoQuotaRefreshEnabled } : {}),
        ...(incomingUiPrefs.autoQuotaRefreshIntervalMin !== undefined ? { intervalMin: incomingUiPrefs.autoQuotaRefreshIntervalMin } : {}),
        ...(incomingUiPrefs.perTurnQuotaStatsEnabled !== undefined ? { perTurnQuotaStatsEnabled: incomingUiPrefs.perTurnQuotaStatsEnabled } : {}),
        ...(incomingUiPrefs.directBackupAccountQuotaQueryEnabled !== undefined ? { directBackupAccountQuotaQueryEnabled: incomingUiPrefs.directBackupAccountQuotaQueryEnabled } : {})
      });
    }
    if (incomingUiPrefs.barFontScale !== undefined && !validBarFontScales.has(incomingUiPrefs.barFontScale)) {
      delete incomingUiPrefs.barFontScale;
    }
    if (incomingUiPrefs.composerBarAlign !== undefined && !validComposerBarAligns.has(incomingUiPrefs.composerBarAlign)) {
      delete incomingUiPrefs.composerBarAlign;
    }
    sanitizeHeatThresholdPreference(incomingUiPrefs);
    if (incomingUiPrefs.heatPreset !== undefined) {
      const validHeatPresets = new Set(['purple', 'yellow', 'green', 'blue', 'red']);
      if (typeof incomingUiPrefs.heatPreset !== 'string' || !validHeatPresets.has(incomingUiPrefs.heatPreset)) {
        delete incomingUiPrefs.heatPreset;
      }
    }
    if (incomingUiPrefs.customColors !== undefined) {
      if (incomingUiPrefs.customColors && typeof incomingUiPrefs.customColors === 'object' && !Array.isArray(incomingUiPrefs.customColors)) {
        const allowedColorKeys = new Set([
          'panelBg', 'ringUsed', 'ringTrack', 'contextText', 'speedText',
          'tokenTotal', 'tokenAccent', 'monthAccent', 'heatLow', 'heatHigh',
          'heatLvl0', 'heatLvl1', 'heatLvl2', 'heatLvl3', 'heatLvl4',
          'poolGem7d', 'poolGem5h', 'poolShared7d', 'poolShared5h', 'fxGlow', 'fxPulse'
        ]);
        const cleanedColors = {};
        for (const [ck, cv] of Object.entries(incomingUiPrefs.customColors)) {
          if (!allowedColorKeys.has(ck) || typeof cv !== 'string') continue;
          const trimmed = cv.trim();
          if (trimmed === '' || /^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(trimmed)) {
            cleanedColors[ck] = trimmed;
          }
        }
        incomingUiPrefs.customColors = cleanedColors;
      } else {
        delete incomingUiPrefs.customColors;
      }
    }
    if (incomingUiPrefs.profileMonthPrefs !== undefined) {
      if (incomingUiPrefs.profileMonthPrefs && typeof incomingUiPrefs.profileMonthPrefs === 'object' && !Array.isArray(incomingUiPrefs.profileMonthPrefs)) {
        const pm = incomingUiPrefs.profileMonthPrefs;
        const validViews = new Set(['pulse', 'ridge', 'lunar']);
        const validScales = new Set(['hybrid', 'linear']);
        const accentRaw = typeof pm.accentColor === 'string' ? pm.accentColor.trim() : '';
        incomingUiPrefs.profileMonthPrefs = {
          view: validViews.has(pm.view) ? pm.view : 'pulse',
          scaleMode: validScales.has(pm.scaleMode) ? pm.scaleMode : 'hybrid',
          showCumulative: Boolean(pm.showCumulative),
          alignMonSun: pm.alignMonSun !== false,
          accentColor: /^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(accentRaw) ? accentRaw : ''
        };
      } else {
        delete incomingUiPrefs.profileMonthPrefs;
      }
    }
    if (incomingUiPrefs.footerContrast !== undefined && !validFooterContrasts.has(incomingUiPrefs.footerContrast)) {
      delete incomingUiPrefs.footerContrast;
    }
    if (incomingUiPrefs.capsuleMetricFontSize !== undefined) {
      if (incomingUiPrefs.capsuleMetricFontSize === null) {
        incomingUiPrefs.capsuleMetricFontSize = 10;
      } else {
        const capFs = Number(incomingUiPrefs.capsuleMetricFontSize);
        if (Number.isFinite(capFs) && capFs >= 8 && capFs <= 14) {
          incomingUiPrefs.capsuleMetricFontSize = Math.round(capFs);
        } else {
          delete incomingUiPrefs.capsuleMetricFontSize;
        }
      }
    }
    if (incomingUiPrefs.defaultViewPrefs && !topLevelUiPrefs.defaultViewPrefs) {
      incomingUiPrefs.defaultViewPrefs = sanitizeDefaultViewPrefs(incomingUiPrefs.defaultViewPrefs, incomingUiPrefs.savedHeatView || settings.uiPreferences?.savedHeatView);
    }
    if (incomingUiPrefs.sessionCockpitLayout && !topLevelUiPrefs.sessionCockpitLayout) {
      const cleanUiLayout = sanitizeSessionCockpitLayout(incomingUiPrefs.sessionCockpitLayout);
      if (cleanUiLayout) incomingUiPrefs.sessionCockpitLayout = cleanUiLayout;
      else delete incomingUiPrefs.sessionCockpitLayout;
    }
    const nextUi = {
      ...(settings.uiPreferences || {}),
      ...incomingUiPrefs,
      updatedAt: new Date().toISOString()
    };
    if (nextUi.restartVerification === null) {
      delete nextUi.restartVerification;
    }
    if (nextUi.sessionCockpitLayout === null) {
      delete nextUi.sessionCockpitLayout;
    }
    settings.uiPreferences = nextUi;
  }

  if (!settings.contextPreferences || typeof settings.contextPreferences !== 'object') {
    settings.contextPreferences = {};
  }

  if (Array.isArray(payload.clearContextPreferences)) {
    for (const rawKey of payload.clearContextPreferences) {
      if (typeof rawKey !== 'string' || !rawKey.trim()) continue;
      const kNorm = rawKey.trim().toLowerCase();
      delete settings.contextPreferences[kNorm];
      const resolvedK = resolveStableModelId(rawKey);
      if (resolvedK) delete settings.contextPreferences[resolvedK];
    }
  }

  if (payload.clearContextPreference === true) {
    const rawTargetModel = payload.productKey || payload.modelId || payload.contextPreference?.productKey || payload.contextPreference?.modelId;
    if (!rawTargetModel || typeof rawTargetModel !== 'string' || !rawTargetModel.trim()) {
      return { ok: false, error: '恢复模型默认偏好时缺少模型标识' };
    }
    const trimmed = rawTargetModel.trim().toLowerCase();
    delete settings.contextPreferences[trimmed];
    if (!trimmed.startsWith('product:')) {
      const stableKey = resolveStableModelId(rawTargetModel);
      if (stableKey) delete settings.contextPreferences[stableKey];
    }
  } else if (payload.contextPreference !== undefined) {
    const cp = payload.contextPreference;
    if (!cp || typeof cp !== 'object' || Array.isArray(cp)) {
      return { ok: false, error: '无效的模型上下文偏好参数格式' };
    }
    const isProd = cp.scope === 'product' || (typeof cp.productKey === 'string' && cp.productKey.trim());
    const idField = isProd ? (cp.productKey || cp.modelId) : cp.modelId;
    if (!idField || typeof idField !== 'string' || !idField.trim()) {
      return { ok: false, error: '按模型保存偏好时必须提供模型标识' };
    }
    const modeRaw = String(cp.mode || 'default').trim().toLowerCase();
    if (modeRaw !== 'default' && modeRaw !== 'fixed' && modeRaw !== 'dynamic') {
      return { ok: false, error: `不支持的上下文偏好模式: ${cp.mode}` };
    }
    if (modeRaw === 'fixed') {
      const valCheck = validateContextLimit(cp.limitTokens);
      if (!valCheck.ok) {
        return { ok: false, error: valCheck.error };
      }
    }
    const sanitizedPref = sanitizeContextPreferenceEntry({
      ...cp,
      modelId: idField,
      mode: modeRaw,
      updatedAt: new Date().toISOString()
    });
    if (!sanitizedPref) {
      return { ok: false, error: '模型上下文偏好参数校验失败' };
    }
    if (Array.isArray(cp.clearLegacyKeys)) {
      for (const lk of cp.clearLegacyKeys) {
        if (typeof lk !== 'string' || !lk.trim()) continue;
        delete settings.contextPreferences[lk.trim().toLowerCase()];
        const rk = resolveStableModelId(lk);
        if (rk) delete settings.contextPreferences[rk];
      }
    }
    settings.contextPreferences[sanitizedPref.modelId] = sanitizedPref;
  }

  if (payload.contextScopeMode === 'unified' || payload.contextScopeMode === 'per_model') {
    settings.contextScopeMode = payload.contextScopeMode;
  }
  if (payload.contextUnifiedPreference !== undefined) {
    if (payload.contextUnifiedPreference === null) {
      delete settings.contextUnifiedPreference;
    } else if (typeof payload.contextUnifiedPreference === 'object') {
      const sanitizedUnified = sanitizeContextPreferenceEntry({
        ...payload.contextUnifiedPreference,
        modelId: 'unified',
        updatedAt: new Date().toISOString()
      });
      if (sanitizedUnified) {
        settings.contextUnifiedPreference = sanitizedUnified;
      }
    }
  }

  delete settings.recoveredFromCorruption;
  settings.updatedAt = new Date().toISOString();
  const writeRes = saveCustomPlanSettingsDetailed(settings, targetDir);
  if (!writeRes.ok) {
    return { ok: false, error: writeRes.error || '配置落盘失败' };
  }

  const activeCustom = resolveAccountCustomPlan(settings, key === 'default' ? null : key);
  const baseLive = cachedTokenHistory?.rawPlanStatus || cachedTokenHistory?.planStatus || null;
  const effectivePlanStatus = resolveEffectivePlanStatus(baseLive, activeCustom, {
    cachedLivePlan: baseLive,
    currentEmail: key === 'default' ? (baseLive?.email || null) : key
  });

  // 同步更新内存缓存与 v2 归档中的 planStatus，确保刷新或重启即刻一致
  if (!targetDir && cachedTokenHistory) {
    cachedTokenHistory.planStatus = effectivePlanStatus;
    cachedTokenHistory.customPlanSettings = activeCustom;
    cachedTokenHistory.uiPreferences = settings.uiPreferences;
  }
  let archiveSyncWarning = null;
  let archiveSynced = false;
  try {
    const home = process.env.USERPROFILE || os.homedir();
    const agDir = targetDir && !targetDir.endsWith('.json') ? targetDir : (process.env.AG_DIR || path.join(home, '.gemini', 'antigravity'));
    const archivePathV2 = path.join(agDir, 'token_usage_archive_v2.json');
    if (fs.existsSync(archivePathV2)) {
      const readRes = safeReadJsonSync(archivePathV2, null);
      if (readRes.ok && readRes.data && typeof readRes.data === 'object') {
        const v2Raw = { ...readRes.data };
        v2Raw.planStatus = effectivePlanStatus;
        v2Raw.customPlanSettings = activeCustom;
        const writeArch = safeWriteJsonSync(archivePathV2, v2Raw);
        if (!writeArch.ok) {
          archiveSyncWarning = writeArch.error || '写入 v2 归档文件失败';
        } else {
          archiveSynced = true;
        }
      } else if (readRes.corrupted) {
        archiveSyncWarning = 'v2 归档文件内容已损坏，已阻止回写覆盖以保护原始数据';
      }
    }
  } catch (err) {
    archiveSyncWarning = err?.message || '同步派生归档时发生未知异常';
  }

  return {
    ok: true,
    partial: archiveSyncWarning !== null,
    warning: archiveSyncWarning ? `主配置已保存，但派生归档同步失败: ${archiveSyncWarning}` : undefined,
    archiveSynced,
    path: writeRes.path,
    savedAt: settings.updatedAt,
    customPlan: activeCustom,
    planStatus: effectivePlanStatus,
    uiPreferences: settings.uiPreferences,
    contextPreferences: settings.contextPreferences || {},
    contextScopeMode: settings.contextScopeMode || 'unified',
    contextUnifiedPreference: settings.contextUnifiedPreference || null
  };
}

const MAX_QUOTA_ORIGIN_CACHE_ENTRIES = 32;
const MAX_QUOTA_ACCOUNT_CACHE_ENTRIES = 64;
const MAX_LEDGER_TMP_CLEANUP_DIRS = 128;
const cachedUserStatusByOrigin = new Map();
const cachedQuotaStateByOrigin = new Map();
const cachedQuotaByAccount = new Map();
const activeQuotaFetchByOrigin = new Map();
const quotaFetchSeqByOrigin = new Map();
const quotaCommittedSeqByOrigin = new Map();
const quotaExpectedAccountByOrigin = new Map();
const quotaBackoffByScope = new Map();
const sharedAutoQuotaGate = createAutoQuotaGate();

function getSharedAutoQuotaGate() {
  return sharedAutoQuotaGate;
}

function resetSharedAutoQuotaGateForTest(nextSettings) {
  sharedAutoQuotaGate.reset(nextSettings);
}

/**
 * 后端统一自动查额度关卡（主进程 /quota、live-host /quota、ide-bridge /quota 与自动切号候选补查共用）
 */
function evaluateSharedAutoQuotaGate(req = {}, opts = {}) {
  const gate = opts.autoQuotaGate && typeof opts.autoQuotaGate.checkAndConsume === 'function'
    ? opts.autoQuotaGate
    : sharedAutoQuotaGate;
  let effectiveSettings = gate.getSettings();
  if (
    req.enabled === undefined
    && req.intervalMin === undefined
    && req.perTurnQuotaStatsEnabled === undefined
    && opts.skipDiskSettings !== true
  ) {
    try {
      const saved = getPluginSettings(opts.stateDir || opts.agDir || opts.targetDir);
      effectiveSettings = gate.updateSettings({
        autoQuotaRefreshEnabled: saved.autoQuotaRefreshEnabled,
        autoQuotaRefreshIntervalMin: saved.autoQuotaRefreshIntervalMin,
        perTurnQuotaStatsEnabled: saved.perTurnQuotaStatsEnabled,
        directBackupAccountQuotaQueryEnabled: saved.directBackupAccountQuotaQueryEnabled
      });
    } catch { }
  }
  return gate.checkAndConsume({
    ...req,
    enabled: req.enabled !== undefined ? req.enabled : effectiveSettings.enabled,
    intervalMin: req.intervalMin !== undefined ? req.intervalMin : effectiveSettings.intervalMin,
    perTurnQuotaStatsEnabled: req.perTurnQuotaStatsEnabled !== undefined
      ? req.perTurnQuotaStatsEnabled
      : effectiveSettings.perTurnQuotaStatsEnabled
  });
}

// 服务边界：后台/切页/聚焦/回合结束/菜单打开/定时重置等自动来源不要触发远端 forceRefresh，均降级读宿主本地快照
const BLOCKED_REMOTE_FORCE_SOURCES = new Set([
  'auto_poll',
  'bg_poll',
  'window_focus',
  'visibility_resume',
  'turn_end',
  'tab_switch',
  'startup_scan',
  'menu_open',
  'autoswitch_debounce',
  'reset_timer',
  'topbar_badge_cycle'
]);

function normalizeQuotaOriginScope(options = {}) {
  const raw = typeof options.origin === 'string' ? options.origin.trim() : '';
  return raw || '__default__';
}

function canonicalizeLoopbackCacheOrigin(originScope) {
  const raw = typeof originScope === 'string' ? originScope.trim() : '';
  if (!raw || raw === '__default__') return '__default__';
  try {
    const u = new URL(raw);
    if ((u.protocol === 'http:' || u.protocol === 'https:') && u.hostname.toLowerCase() === 'localhost') {
      return `${u.protocol}//127.0.0.1${u.port ? `:${u.port}` : ''}`;
    }
  } catch { }
  return raw;
}

function buildAccountScopeKey(emailOrId) {
  const raw = typeof emailOrId === 'string' ? emailOrId.trim().toLowerCase() : '';
  if (!raw) return 'anonymous';
  return 'acct_' + crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16);
}

function buildOriginAccountCacheKey(originScope, accountScopeKey) {
  return `${canonicalizeLoopbackCacheOrigin(originScope)}::${accountScopeKey || 'anonymous'}`;
}

function isForceRefreshUnsupportedError(err) {
  const msg = String(err?.message || err || '').toLowerCase();
  if (/timeout|timed out|etimedout|deadline|econnrefused|econnreset|enotfound|not running|unreachable|network|socket|http\s*5\d\d|\b50[234]\b/.test(msg)) {
    return false;
  }
  return /unknown\s+field|unrecognized\s+field|invalid_argument|cannot\s+decode|http\s*400|unexpected\s+field/.test(msg);
}

function resetQuotaHostCacheForTest() {
  cachedUserStatusByOrigin.clear();
  cachedQuotaStateByOrigin.clear();
  cachedQuotaByAccount.clear();
  activeQuotaFetchByOrigin.clear();
  quotaFetchSeqByOrigin.clear();
  quotaCommittedSeqByOrigin.clear();
  quotaExpectedAccountByOrigin.clear();
  quotaBackoffByScope.clear();
  sharedAutoQuotaGate.reset();
}

function getQuotaBackoffState(originScope = '__default__', accountScopeKey = null, nowMs = Date.now()) {
  const keys = [];
  if (accountScopeKey && accountScopeKey !== 'anonymous') {
    keys.push(buildOriginAccountCacheKey(originScope, accountScopeKey));
  }
  keys.push(buildOriginAccountCacheKey(originScope, '__origin__'));
  for (const k of keys) {
    const entry = quotaBackoffByScope.get(k);
    if (!entry) continue;
    if (nowMs < entry.untilMs) {
      return {
        active: true,
        scopeKey: k,
        kind: entry.kind,
        attempts: entry.attempts,
        untilMs: entry.untilMs,
        retryAfterMs: Math.max(0, entry.untilMs - nowMs),
        message: entry.message
      };
    }
    quotaBackoffByScope.delete(k);
  }
  return null;
}

function recordQuotaBackoff(originScope, accountScopeKey, classified, nowMs = Date.now()) {
  if (!classified || classified.kind !== 'rate_limit') return null;
  const scopeKey = buildOriginAccountCacheKey(originScope, (accountScopeKey && accountScopeKey !== 'anonymous') ? accountScopeKey : '__origin__');
  const prev = quotaBackoffByScope.get(scopeKey);
  const attempts = prev && nowMs < (prev.untilMs + 120000) ? (prev.attempts + 1) : 1;
  const expMs = Math.min(300000, 30000 * Math.pow(2, Math.min(4, attempts - 1)));
  const retryMs = Number.isFinite(Number(classified.retryAfterMs)) && Number(classified.retryAfterMs) > 0
    ? Math.max(expMs, Math.min(600000, Number(classified.retryAfterMs)))
    : expMs;
  const entry = {
    kind: classified.kind,
    attempts,
    untilMs: nowMs + retryMs,
    message: classified.message || '请求触发限流，已进入退避等待'
  };
  setBoundedMap(quotaBackoffByScope, scopeKey, entry, MAX_QUOTA_ACCOUNT_CACHE_ENTRIES);
  return entry;
}

function clearQuotaBackoff(originScope, accountScopeKey) {
  if (accountScopeKey && accountScopeKey !== 'anonymous') {
    quotaBackoffByScope.delete(buildOriginAccountCacheKey(originScope, accountScopeKey));
  }
  quotaBackoffByScope.delete(buildOriginAccountCacheKey(originScope, '__origin__'));
}

function classifyQuotaFetchError(err) {
  const msg = String(err?.message || err || '未知错误').trim();
  const lower = msg.toLowerCase();
  const httpStatus = Number(err?.httpStatus ?? err?.status ?? NaN);
  const retryAfterRaw = Number(err?.retryAfterMs ?? err?.retryAfterSec * 1000);
  const retryAfterMs = Number.isFinite(retryAfterRaw) && retryAfterRaw > 0 ? retryAfterRaw : null;
  if (httpStatus === 429 || /\b429\b|resource_exhausted|too many requests|rate[_\s-]?limit|限流/i.test(lower)) {
    return { kind: 'rate_limit', retryAfterMs, message: '请求频率受限，已保留旧读数并等待退避恢复' };
  }
  if (/terms of service|tos|suspended|account.*disabled|service.*disabled|停用/i.test(lower)) {
    return { kind: 'suspended', message: '账号服务状态受限，请前往官方支持页核实' };
  }
  if (/enoent|devtoolsactiveport/i.test(lower)) {
    return { kind: 'network', message: '本地额度服务尚未就绪，请稍后重试' };
  }
  if (/timeout|timed out|etimedout|deadline/i.test(lower)) {
    return { kind: 'timeout', message: '请求语言服务超时' };
  }
  if (/econnrefused|econnreset|enotfound|not running|unreachable|network|socket|connect/i.test(lower)) {
    return { kind: 'network', message: '未能连接到 Antigravity 本地服务' };
  }
  if (/unauthorized|forbidden|401|403|csrf|鉴权/i.test(lower)) {
    return { kind: 'auth', message: '本地鉴权失败或已失效' };
  }
  return { kind: 'network', message: msg || '额度数据获取失败' };
}

function hasUsableQuotaData(userStatusRes, quotaSummaryRes) {
  const configs = userStatusRes?.userStatus?.cascadeModelConfigData?.clientModelConfigs
    || userStatusRes?.cascadeModelConfigData?.clientModelConfigs
    || [];
  const groups = quotaSummaryRes?.response?.groups
    || quotaSummaryRes?.groups
    || [];
  return (Array.isArray(configs) && configs.length > 0) || (Array.isArray(groups) && groups.length > 0);
}

function collectHostFallbackOrigins(primaryOrigin, options = {}) {
  const localApi = require('./local-api');
  const normPrimary = normalizeLoopbackOrigin(primaryOrigin);
  const out = [];
  const pushOrigin = (cand) => {
    const norm = normalizeLoopbackOrigin(cand);
    if (!norm) return;
    if (normPrimary && localApi.isSameLoopbackEndpoint?.(norm, normPrimary)) return;
    if (out.some(existing => localApi.isSameLoopbackEndpoint?.(existing, norm) || existing === norm)) return;
    out.push(norm);
  };
  try {
    const auth = typeof localApi.loadHostAuthBootstrap === 'function'
      ? localApi.loadHostAuthBootstrap(options)
      : null;
    if (auth?.origin) pushOrigin(auth.origin);
  } catch { }
  if (Array.isArray(options.fallbackOrigins)) {
    for (const fb of options.fallbackOrigins) pushOrigin(fb);
  }
  try {
    const hubs = typeof localApi.discoverLiveDaemonHubs === 'function'
      ? localApi.discoverLiveDaemonHubs(options)
      : [];
    for (const hub of hubs) {
      if (hub?.httpsOrigin) pushOrigin(hub.httpsOrigin);
      if (hub?.httpOrigin) pushOrigin(hub.httpOrigin);
      if (hub?.origin) pushOrigin(hub.origin);
    }
  } catch { }
  return out;
}

/**
 * 并发拉取宿主模型额度池与可用模型详情，带多窗口 origin 隔离、同源在途强刷去重、强刷穿透 forceRefresh、服务边界自动降级、429 退避、单 RPC 失败保护、旧后台防倒灌与账号级可信快照回退
 * @param {Object} options - 支持 force / manual / origin / source / generation / expectedAccountScopeKey / backendSource / userStatus / quotaSummary / connect 等参数
 */
async function fetchQuotaSnapshotFromHost(options = {}) {
  const nowMs = resolveCollNowMs(options.nowMs);
  const requestSource = typeof options.source === 'string' && options.source.trim() ? options.source.trim() : 'default';
  const rawForce = options.force === true;
  const remoteForceDowngraded = Boolean(rawForce && options.manual !== true && BLOCKED_REMOTE_FORCE_SOURCES.has(requestSource));
  const force = rawForce && !remoteForceDowngraded;
  const hasStaticFixture = options.userStatus !== undefined || options.quotaSummary !== undefined || options.error !== undefined;
  const originScope = normalizeQuotaOriginScope(options);
  const cacheOriginScope = canonicalizeLoopbackCacheOrigin(originScope);
  const rawExpectedScope = typeof options.expectedAccountScopeKey === 'string' && options.expectedAccountScopeKey.trim()
    ? options.expectedAccountScopeKey.trim()
    : null;
  const expectedAccountScopeKey = (rawExpectedScope && rawExpectedScope !== 'anonymous') ? rawExpectedScope : null;
  const backendSource = typeof options.backendSource === 'string' && options.backendSource.trim()
    ? options.backendSource.trim()
    : 'host';

  // 短缓存防刷（仅在非强制刷新、无静态测试桩、上次为可信非回退成功、且账号严格匹配时生效，15s 内复用同 origin 结果）
  const prevCachedQuota = cachedQuotaStateByOrigin.get(cacheOriginScope) || null;
  const prevExpectedScope = quotaExpectedAccountByOrigin.get(cacheOriginScope) || null;
  const requiredTtlScope = expectedAccountScopeKey || prevExpectedScope || null;
  const prevCachedScope = (prevCachedQuota?.accountScopeKey && prevCachedQuota.accountScopeKey !== 'anonymous')
    ? prevCachedQuota.accountScopeKey
    : null;
  const ttlAccountMatched = requiredTtlScope
    ? (prevCachedScope === requiredTtlScope)
    : Boolean(prevCachedScope);

  // 统一自动查询额度总开关与全局限速关卡
  // 手动点击刷新（manual === true）永远放行；所有非手动查询必须经由同一关卡判定，阻止绕过。
  const shouldApplyAutoQuotaGate = Boolean(
    !hasStaticFixture
    && options.bypassAutoQuotaGateForTest !== true
    && (options.enforceAutoQuotaGate === true || typeof options.connect !== 'function')
  );
  if (shouldApplyAutoQuotaGate) {
    const gateRes = evaluateSharedAutoQuotaGate({
      manual: options.manual === true,
      source: requestSource,
      nowMs,
      isBackground: options.isBackground === true,
      resetKey: options.resetKey || '',
      ...(options.autoQuotaRefreshEnabled !== undefined ? { enabled: options.autoQuotaRefreshEnabled } : {}),
      ...(options.autoQuotaRefreshIntervalMin !== undefined ? { intervalMin: options.autoQuotaRefreshIntervalMin } : {}),
      ...(options.perTurnQuotaStatsEnabled !== undefined ? { perTurnQuotaStatsEnabled: options.perTurnQuotaStatsEnabled } : {})
    }, {
      autoQuotaGate: options.autoQuotaGate,
      stateDir: options.stateDir || options.agDir,
      skipDiskSettings: options.autoQuotaRefreshEnabled !== undefined
        || options.autoQuotaRefreshIntervalMin !== undefined
        || options.perTurnQuotaStatsEnabled !== undefined
    });
    // 冷启动尚未拿到任何快照时，允许空缓存补查穿透一次 rate_limited（仍受 auto_quota_disabled 与 429 退避约束）
    const bypassRateLimitForEmptyColdRetry = Boolean(
      options.allowEmptyCacheRetry === true
      && gateRes.reason === 'rate_limited'
      && !prevCachedQuota?.snapshot
    );
    if (!gateRes.allowed && !bypassRateLimitForEmptyColdRetry) {
      const gatedScopeKey = requiredTtlScope || prevCachedScope || null;
      const gatedAcctCached = gatedScopeKey
        ? (cachedQuotaByAccount.get(buildOriginAccountCacheKey(originScope, gatedScopeKey)) || null)
        : null;
      const baseCached = (gatedAcctCached && gatedAcctCached.accountScopeKey === gatedScopeKey)
        ? gatedAcctCached
        : (prevCachedQuota && (!gatedScopeKey || prevCachedQuota.accountScopeKey === gatedScopeKey) ? prevCachedQuota : null);
      const prevRaw = baseCached?._raw || null;
      const cachedFetchedAtMs = prevRaw?.fetchedAtMs || baseCached?.lastSuccessAtMs || baseCached?.fetchedAtMs || null;
      const cachedSnap = prevRaw
        ? buildModelQuotaSnapshot({
          cascadeModelConfigs: prevRaw.cascadeModelConfigs || [],
          clientModelSorts: prevRaw.clientModelSorts || [],
          defaultOverrideModelConfig: prevRaw.defaultOverrideModelConfig || null,
          quotaSummaryRes: prevRaw.quotaSummaryRes || null,
          planStatus: prevRaw.planStatus || null,
          currentModel: options.currentModel || null,
          browsePoolKey: options.browsePoolKey || null,
          fetchMeta: {
            fetchedAtMs: cachedFetchedAtMs
          },
          nowMs
        })
        : (baseCached?.snapshot || null);
      return {
        ...(baseCached ? {
          accountScopeKey: baseCached.accountScopeKey || null,
          email: baseCached.email || null,
          planStatus: baseCached.planStatus || null,
          planTierSummary: baseCached.planTierSummary || null,
          cascadeModelConfigs: baseCached.cascadeModelConfigs || [],
          clientModelSorts: baseCached.clientModelSorts || [],
          groupedModels: baseCached.groupedModels || null,
          defaultOverrideModelConfig: baseCached.defaultOverrideModelConfig || null,
          identityVerified: baseCached.identityVerified,
          _raw: prevRaw
        } : {}),
        ok: Boolean(cachedSnap),
        gated: true,
        fromCacheOnly: true,
        gateReason: gateRes.reason,
        autoQuotaDisabled: gateRes.reason === 'auto_quota_disabled',
        retryAfterMs: Number.isFinite(gateRes.retryAfterMs) ? gateRes.retryAfterMs : null,
        nextAllowedAtMs: gateRes.nextAllowedAtMs || null,
        remoteForceDowngraded,
        collectorVersion: PROJECT_VERSION,
        backendVersion: PROJECT_VERSION,
        backendSource,
        originScope,
        requestSource,
        fetchSeq: quotaFetchSeqByOrigin.get(cacheOriginScope) || 0,
        forceRefreshSent: false,
        dataFreshness: 'auto_quota_gated_cache',
        fetchedAtMs: cachedFetchedAtMs,
        lastSuccessAtMs: cachedFetchedAtMs,
        snapshot: cachedSnap
      };
    }
  }
  // 429 退避保护：在退避窗口内直接复用同账号已有快照，不向外发任何刷新请求，保留原始采样时间
  const activeBackoff = (!hasStaticFixture && !options.agDir)
    ? getQuotaBackoffState(cacheOriginScope, requiredTtlScope || prevCachedScope || null, nowMs)
    : null;
  if (activeBackoff && activeBackoff.active) {
    const backoffScopeKey = requiredTtlScope || prevCachedScope || null;
    const backoffAcctCached = backoffScopeKey
      ? (cachedQuotaByAccount.get(buildOriginAccountCacheKey(cacheOriginScope, backoffScopeKey)) || null)
      : null;
    const baseCached = (backoffAcctCached && backoffAcctCached.accountScopeKey === backoffScopeKey)
      ? backoffAcctCached
      : (prevCachedQuota && (!backoffScopeKey || prevCachedQuota.accountScopeKey === backoffScopeKey) ? prevCachedQuota : null);
    const prevRaw = baseCached?._raw || null;
    const backoffSnap = buildModelQuotaSnapshot({
      cascadeModelConfigs: prevRaw?.cascadeModelConfigs || [],
      clientModelSorts: prevRaw?.clientModelSorts || [],
      defaultOverrideModelConfig: prevRaw?.defaultOverrideModelConfig || null,
      quotaSummaryRes: prevRaw?.quotaSummaryRes || null,
      planStatus: prevRaw?.planStatus || null,
      currentModel: options.currentModel || null,
      browsePoolKey: options.browsePoolKey || null,
      fetchMeta: {
        fetchedAtMs: prevRaw?.fetchedAtMs || baseCached?.lastSuccessAtMs || null,
        error: activeBackoff.message,
        errorKind: activeBackoff.kind
      },
      nowMs
    });
    return {
      ok: false,
      backoffActive: true,
      retryAfterMs: activeBackoff.retryAfterMs,
      retryAtMs: activeBackoff.untilMs,
      remoteForceDowngraded,
      collectorVersion: PROJECT_VERSION,
      backendVersion: PROJECT_VERSION,
      backendSource,
      originScope,
      requestSource,
      fetchSeq: quotaFetchSeqByOrigin.get(cacheOriginScope) || 0,
      forceRefreshSent: false,
      forceRefreshApplied: false,
      forceRefreshFallback: false,
      cacheHit: Boolean(baseCached),
      dataFreshness: 'backoff_cached',
      rpcTimings: { getUserStatusMs: null, retrieveQuotaSummaryMs: null },
      email: baseCached?.email || prevRaw?.email || null,
      accountScopeKey: baseCached?.accountScopeKey || backoffScopeKey || 'anonymous',
      identityVerified: Boolean(baseCached?.identityVerified),
      accountSwitched: false,
      accountIdentityMismatch: false,
      fetchedAtMs: nowMs,
      lastSuccessAtMs: baseCached?.lastSuccessAtMs || prevRaw?.fetchedAtMs || null,
      error: activeBackoff.message,
      errorKind: activeBackoff.kind,
      planTierSummary: baseCached?.planTierSummary || null,
      snapshot: backoffSnap,
      groupedModels: backoffSnap?.groupedModels || null,
      clientModelSorts: prevRaw?.clientModelSorts || [],
      _raw: prevRaw
    };
  }

  if (
    !force &&
    !hasStaticFixture &&
    !options.agDir &&
    prevCachedQuota &&
    prevCachedQuota.ok === true &&
    !prevCachedQuota.staleDiscarded &&
    !prevCachedQuota.forceRefreshFallback &&
    prevCachedQuota.dataFreshness !== 'host_cache_fallback' &&
    ttlAccountMatched &&
    (nowMs - prevCachedQuota.fetchedAtMs < 15000)
  ) {
    if (prevCachedQuota.backendSource === backendSource && prevCachedQuota.collectorVersion === PROJECT_VERSION) {
      return { ...prevCachedQuota, cacheHit: true, remoteForceDowngraded, dataFreshness: 'collector_ttl_cache' };
    }
    return {
      ...prevCachedQuota,
      collectorVersion: PROJECT_VERSION,
      backendVersion: PROJECT_VERSION,
      backendSource,
      cacheHit: true,
      remoteForceDowngraded,
      dataFreshness: 'collector_ttl_cache'
    };
  }

  // 在途去重：
  // 1) 仅与当前最新有效在途请求合并，不复用已被新请求超越的旧在途请求；
  // 2) 非强刷与强刷均必须核对账号作用域：显式指定预期账号时，在途请求账号未知或不匹配不得共享；
  // 3) 强刷仅与同 origin、同账号作用域的在途强刷合并，不复用旧的非强刷后台请求。
  const latestIssuedBefore = quotaFetchSeqByOrigin.get(cacheOriginScope) || 0;
  const activeEntry = activeQuotaFetchByOrigin.get(cacheOriginScope) || null;
  if (!hasStaticFixture && activeEntry && activeEntry.promise && activeEntry.fetchSeq === latestIssuedBefore) {
    const activeScope = (activeEntry.accountScopeKey && activeEntry.accountScopeKey !== 'anonymous')
      ? activeEntry.accountScopeKey
      : null;
    const sameAccountScope = expectedAccountScopeKey
      ? (activeScope === expectedAccountScopeKey)
      : (!prevExpectedScope || !activeScope || activeScope === prevExpectedScope);
    if (sameAccountScope) {
      if (!force) {
        return activeEntry.promise;
      }
      if (activeEntry.force === true) {
        return activeEntry.promise;
      }
    }
  }

  const fetchSeq = latestIssuedBefore + 1;
  setBoundedMap(quotaFetchSeqByOrigin, cacheOriginScope, fetchSeq, MAX_QUOTA_ACCOUNT_CACHE_ENTRIES);
  if (!hasStaticFixture && !options.agDir && expectedAccountScopeKey) {
    setBoundedMap(quotaExpectedAccountByOrigin, cacheOriginScope, expectedAccountScopeKey, MAX_QUOTA_ACCOUNT_CACHE_ENTRIES);
  }

  const runFetch = async () => {
    let userStatusRes = null;
    let quotaSummaryRes = null;
    let fetchError = null;
    let errorKind = null;
    let errorRetryAfterMs = null;
    let forceRefreshSent = false;
    let forceRefreshApplied = false;
    let forceRefreshFallback = false;
    let getUserStatusMs = null;
    let retrieveQuotaSummaryMs = null;
    let connectedOrigin = options.origin ? normalizeLoopbackOrigin(options.origin) : null;

    if (options.error) {
      const classified = classifyQuotaFetchError(options.error);
      fetchError = classified.message;
      errorKind = classified.kind;
      errorRetryAfterMs = classified.retryAfterMs || null;
    } else if (options.userStatus !== undefined || options.quotaSummary !== undefined) {
      userStatusRes = options.userStatus || null;
      quotaSummaryRes = options.quotaSummary || null;
    } else {
      try {
        const connector = typeof options.connect === 'function' ? options.connect : require('./local-api').connect;
        const buildBaseConnectOpts = () => {
          const base = {};
          if (options.authBootstrap !== undefined) base.authBootstrap = options.authBootstrap;
          if (options.daemonDir) base.daemonDir = options.daemonDir;
          if (options.homeDir) base.homeDir = options.homeDir;
          if (typeof options.isPidAlive === 'function') base.isPidAlive = options.isPidAlive;
          if (options.allowDaemonFallback !== undefined) base.allowDaemonFallback = options.allowDaemonFallback;
          return base;
        };
        const connectOpts = buildBaseConnectOpts();
        if (options.origin) connectOpts.origin = options.origin;
        if (typeof options.capturedCsrfToken === 'string' && options.capturedCsrfToken.trim()) connectOpts.capturedCsrfToken = options.capturedCsrfToken.trim();
        if (options.capturedCsrfOrigin !== undefined) connectOpts.capturedCsrfOrigin = options.capturedCsrfOrigin;
        if (typeof options.getCapturedCsrfToken === 'function') connectOpts.getCapturedCsrfToken = options.getCapturedCsrfToken;
        if (typeof options.refreshCapturedCsrfToken === 'function') connectOpts.refreshCapturedCsrfToken = options.refreshCapturedCsrfToken;
        if (typeof options.onCapturedCsrfRejected === 'function') connectOpts.onCapturedCsrfRejected = options.onCapturedCsrfRejected;
        if (typeof options.sessionFetch === 'function') connectOpts.sessionFetch = options.sessionFetch;
        if (typeof options.csrfToken === 'string' && options.csrfToken.trim()) {
          connectOpts.csrfToken = options.csrfToken.trim();
        }
        if (typeof options.resolveCsrfToken === 'function') {
          connectOpts.resolveCsrfToken = options.resolveCsrfToken;
        }
        const runPairWithConnectOpts = async (cOpts) => {
          const api = await connector(Object.keys(cOpts).length ? cOpts : undefined);
          if (api?.origin) connectedOrigin = api.origin;
          const callUserStatus = async () => {
            const t0 = Date.now();
            try {
              return await api.call('GetUserStatus', {});
            } finally {
              getUserStatusMs = Date.now() - t0;
            }
          };
          const callQuotaSummary = async () => {
            const t0 = Date.now();
            try {
              if (force) {
                forceRefreshSent = true;
                try {
                  const res = await api.call('RetrieveUserQuotaSummary', { forceRefresh: true });
                  forceRefreshApplied = true;
                  return res;
                } catch (err) {
                  if (isForceRefreshUnsupportedError(err)) {
                    forceRefreshFallback = true;
                    forceRefreshApplied = false;
                    return await api.call('RetrieveUserQuotaSummary', {});
                  }
                  throw err;
                }
              }
              return await api.call('RetrieveUserQuotaSummary', {});
            } finally {
              retrieveQuotaSummaryMs = Date.now() - t0;
            }
          };
          return await Promise.allSettled([callUserStatus(), callQuotaSummary()]);
        };

        let primaryPairErr = null;
        let uRes = { status: 'rejected', reason: null };
        let qRes = { status: 'rejected', reason: null };
        try {
          [uRes, qRes] = await runPairWithConnectOpts(connectOpts);
          if (uRes.status === 'fulfilled' && uRes.value) userStatusRes = uRes.value;
          if (qRes.status === 'fulfilled' && qRes.value) quotaSummaryRes = qRes.value;
        } catch (err) {
          primaryPairErr = err;
        }

        // Tier 2: 主连接失败或未返回额度池时，通过同源渲染进程 fetch 获取（携带远程会话 Cookie）
        if ((!userStatusRes || !quotaSummaryRes || !hasUsableQuotaData(userStatusRes, quotaSummaryRes)) && typeof options.rendererRpcFetcher === 'function') {
          try {
            const rendererPair = await options.rendererRpcFetcher(options.origin);
            const rU = rendererPair?.userStatusRes || null;
            const rQ = rendererPair?.quotaSummaryRes || null;
            if (hasUsableQuotaData(rU, rQ)) {
              userStatusRes = rU || userStatusRes;
              quotaSummaryRes = rQ || quotaSummaryRes;
              if (rU) uRes = { status: 'fulfilled', value: rU };
              if (rQ) qRes = { status: 'fulfilled', value: rQ };
              primaryPairErr = null;
            }
          } catch (err) {
            if (!primaryPairErr) primaryPairErr = err;
          }
        }

        // Tier 3: 远程 SSH 窗口无法返回额度时，回退至本机宿主 LS（不跨端口透传 Token）
        if ((!userStatusRes || !quotaSummaryRes || !hasUsableQuotaData(userStatusRes, quotaSummaryRes)) && options.allowHostOriginFallback === true) {
          for (const fbOrigin of collectHostFallbackOrigins(options.origin, options)) {
            try {
              const [fbU, fbQ] = await runPairWithConnectOpts({ ...buildBaseConnectOpts(), origin: fbOrigin });
              const uVal = fbU.status === 'fulfilled' && fbU.value ? fbU.value : null;
              const qVal = fbQ.status === 'fulfilled' && fbQ.value ? fbQ.value : null;
              if (uVal && qVal && hasUsableQuotaData(uVal, qVal)) {
                uRes = fbU;
                qRes = fbQ;
                userStatusRes = uVal;
                quotaSummaryRes = qVal;
                primaryPairErr = null;
                break;
              }
            } catch { }
          }
        }

        // 单 RPC 失败即拒绝进入成功状态，避免部分模型池旧值或缺失套餐污染前端状态
        if (primaryPairErr || uRes.status === 'rejected' || qRes.status === 'rejected' || !userStatusRes || !quotaSummaryRes) {
          const failedReasons = [];
          if (primaryPairErr) failedReasons.push(primaryPairErr);
          if (uRes.status === 'rejected' && uRes.reason) failedReasons.push(uRes.reason);
          if (qRes.status === 'rejected' && qRes.reason) failedReasons.push(qRes.reason);
          const primaryErr = failedReasons[0]
            || (!userStatusRes ? new Error('GetUserStatus 未返回有效用户与套餐状态') : new Error('RetrieveUserQuotaSummary 未返回有效额度数据'));
          const classified = classifyQuotaFetchError(primaryErr);
          fetchError = classified.message;
          errorKind = classified.kind;
          errorRetryAfterMs = classified.retryAfterMs || null;
        }
      } catch (e) {
        const classified = classifyQuotaFetchError(e);
        fetchError = classified.message;
        errorKind = classified.kind;
        errorRetryAfterMs = classified.retryAfterMs || null;
      }
    }

    const doneAtMs = resolveCollNowMs(options.nowMs);
    const rawConfigs = userStatusRes?.userStatus?.cascadeModelConfigData?.clientModelConfigs
      || userStatusRes?.cascadeModelConfigData?.clientModelConfigs
      || [];
    const rawSorts = userStatusRes?.userStatus?.cascadeModelConfigData?.clientModelSorts
      || userStatusRes?.cascadeModelConfigData?.clientModelSorts
      || [];
    const defaultOverrideModelConfig = userStatusRes?.userStatus?.cascadeModelConfigData?.defaultOverrideModelConfig
      || userStatusRes?.cascadeModelConfigData?.defaultOverrideModelConfig
      || null;
    const sanitizedConfigs = Array.isArray(rawConfigs)
      ? rawConfigs.map(sanitizeCascadeModelConfig).filter(Boolean)
      : [];
    const sanitizedSorts = sanitizeClientModelSorts(rawSorts);
    const parsedPlan = userStatusRes ? parseUserPlanStatus(userStatusRes) : null;
    const rawEmail = String(parsedPlan?.email || userStatusRes?.userStatus?.email || '').trim();
    const rawName = String(userStatusRes?.userStatus?.name || '').trim() || null;
    const rawProfilePictureUrl = typeof userStatusRes?.userStatus?.profilePictureUrl === 'string' && userStatusRes.userStatus.profilePictureUrl.trim()
      ? userStatusRes.userStatus.profilePictureUrl.trim()
      : null;
    const rawUserTier = userStatusRes?.userStatus?.userTier && typeof userStatusRes.userStatus.userTier === 'object'
      ? {
        id: userStatusRes.userStatus.userTier.id || null,
        name: userStatusRes.userStatus.userTier.name || null,
        description: userStatusRes.userStatus.userTier.description || null
      }
      : null;
    const hasVerifiedIdentity = Boolean(rawEmail);
    const verifiedScopeKey = hasVerifiedIdentity ? buildAccountScopeKey(rawEmail) : null;

    // 只读快照当前 origin 状态：所有过期序号、错账号与身份未验证判定必须发生在任何缓存删写与提交序号推进之前
    const latestIssuedSeq = quotaFetchSeqByOrigin.get(cacheOriginScope) || 0;
    const latestCommittedSeq = quotaCommittedSeqByOrigin.get(cacheOriginScope) || 0;
    const currentOriginExpected = quotaExpectedAccountByOrigin.get(cacheOriginScope) || null;
    const scopeQuotaState = cachedQuotaStateByOrigin.get(cacheOriginScope) || null;
    const scopeUserEntry = cachedUserStatusByOrigin.get(cacheOriginScope) || null;
    const prevAccountScopeKey = scopeUserEntry?.accountScopeKey || scopeQuotaState?.accountScopeKey || null;

    // 1. 竞态防倒灌：一旦已有更新序号的提交或更新的有效请求发出，迟到响应直接丢弃，不删改任何缓存或回写序号
    const isStaleSeq = Boolean(
      !hasStaticFixture &&
      !options.agDir &&
      (fetchSeq < latestCommittedSeq || fetchSeq < latestIssuedSeq)
    );
    if (isStaleSeq) {
      const latestMatchesExpected = Boolean(
        scopeQuotaState &&
        (!currentOriginExpected || scopeQuotaState.accountScopeKey === currentOriginExpected)
      );
      if (latestMatchesExpected) {
        return {
          ...scopeQuotaState,
          ok: false,
          staleDiscarded: true,
          discardedReason: 'stale_fetch_seq',
          dataFreshness: 'stale_discarded',
          fetchSeq
        };
      }
      return {
        ok: false,
        staleDiscarded: true,
        discardedReason: 'stale_fetch_seq',
        collectorVersion: PROJECT_VERSION,
        backendVersion: PROJECT_VERSION,
        backendSource,
        originScope,
        requestSource,
        fetchSeq,
        forceRefreshSent,
        forceRefreshApplied,
        forceRefreshFallback,
        cacheHit: false,
        dataFreshness: 'stale_discarded',
        rpcTimings: { getUserStatusMs, retrieveQuotaSummaryMs },
        email: null,
        accountScopeKey: currentOriginExpected || null,
        identityVerified: false,
        accountSwitched: false,
        accountIdentityMismatch: Boolean(verifiedScopeKey && currentOriginExpected && verifiedScopeKey !== currentOriginExpected),
        fetchedAtMs: doneAtMs,
        lastSuccessAtMs: null,
        error: null,
        errorKind: null,
        planTierSummary: null,
        snapshot: null,
        groupedModels: null,
        clientModelSorts: [],
        _raw: null
      };
    }

    // 区分合法切号（沿用旧已知账号或未指定，最新请求带回可信新身份）与明确错账号（显式指定新目标账号但返回了其他账号）
    const isExplicitTargetMismatch = Boolean(
      !hasStaticFixture &&
      !options.agDir &&
      hasVerifiedIdentity &&
      expectedAccountScopeKey &&
      verifiedScopeKey !== expectedAccountScopeKey &&
      expectedAccountScopeKey !== prevAccountScopeKey
    );
    const accountSwitched = Boolean(
      hasVerifiedIdentity &&
      !isExplicitTargetMismatch &&
      prevAccountScopeKey &&
      verifiedScopeKey !== prevAccountScopeKey
    );
    const accountIdentityMismatch = Boolean(isExplicitTargetMismatch);

    const resolveSameAccountFallbackRecord = (targetScopeKey) => {
      if (!targetScopeKey || targetScopeKey === 'anonymous') return null;
      const acctCached = cachedQuotaByAccount.get(buildOriginAccountCacheKey(originScope, targetScopeKey)) || null;
      if (acctCached?._raw && acctCached.accountScopeKey === targetScopeKey) {
        return acctCached._raw;
      }
      if (scopeQuotaState?._raw && scopeQuotaState.accountScopeKey === targetScopeKey) {
        return scopeQuotaState._raw;
      }
      return null;
    };

    if (fetchError) {
      // 保留同 origin 同账号最后一次可信原始响应以产出 stale 回退；切号无新账号缓存或账号不匹配时不拿旧账号数据顶替
      const fallbackScopeKey = isExplicitTargetMismatch
        ? expectedAccountScopeKey
        : (verifiedScopeKey || expectedAccountScopeKey || currentOriginExpected || prevAccountScopeKey || null);
      let recordedBackoff = null;
      if (!hasStaticFixture && !options.agDir && errorKind === 'rate_limit') {
        recordedBackoff = recordQuotaBackoff(
          originScope,
          fallbackScopeKey,
          { kind: errorKind, retryAfterMs: errorRetryAfterMs, message: fetchError },
          doneAtMs
        );
      }
      const fallbackRecord = (!accountSwitched && fallbackScopeKey)
        ? resolveSameAccountFallbackRecord(fallbackScopeKey)
        : null;
      const snapshot = buildModelQuotaSnapshot({
        cascadeModelConfigs: fallbackRecord?.cascadeModelConfigs || [],
        clientModelSorts: fallbackRecord?.clientModelSorts || [],
        defaultOverrideModelConfig: fallbackRecord?.defaultOverrideModelConfig || null,
        quotaSummaryRes: fallbackRecord?.quotaSummaryRes || null,
        planStatus: fallbackRecord?.planStatus || null,
        currentModel: options.currentModel || null,
        browsePoolKey: options.browsePoolKey || null,
        fetchMeta: {
          fetchedAtMs: fallbackRecord?.fetchedAtMs || null,
          error: fetchError,
          errorKind
        },
        nowMs: doneAtMs
      });
      return {
        ok: false,
        backoffActive: Boolean(recordedBackoff),
        retryAfterMs: recordedBackoff ? Math.max(0, recordedBackoff.untilMs - doneAtMs) : null,
        retryAtMs: recordedBackoff ? recordedBackoff.untilMs : null,
        remoteForceDowngraded,
        collectorVersion: PROJECT_VERSION,
        backendVersion: PROJECT_VERSION,
        backendSource,
        originScope,
        requestSource,
        fetchSeq,
        forceRefreshSent,
        forceRefreshApplied,
        forceRefreshFallback,
        cacheHit: false,
        dataFreshness: 'error_fallback',
        rpcTimings: { getUserStatusMs, retrieveQuotaSummaryMs },
        email: fallbackRecord?.email || (hasVerifiedIdentity && !isExplicitTargetMismatch ? rawEmail : null),
        accountScopeKey: fallbackRecord?.accountScopeKey || fallbackScopeKey || 'anonymous',
        identityVerified: hasVerifiedIdentity && !isExplicitTargetMismatch,
        accountSwitched,
        accountIdentityMismatch,
        fetchedAtMs: doneAtMs,
        lastSuccessAtMs: fallbackRecord?.fetchedAtMs || null,
        error: fetchError,
        errorKind,
        planTierSummary: fallbackRecord?.planStatus ? {
          status: fallbackRecord.planStatus.status,
          tierKey: fallbackRecord.planStatus.tierKey,
          tierId: fallbackRecord.planStatus.tierId || null,
          teamsTier: fallbackRecord.planStatus.teamsTier || null,
          tierName: fallbackRecord.planStatus.tierName || null,
          planName: fallbackRecord.planStatus.planName || null
        } : null,
        snapshot,
        groupedModels: snapshot?.groupedModels || null,
        clientModelSorts: fallbackRecord?.clientModelSorts || [],
        _raw: fallbackRecord
      };
    }

    // 2. 真实宿主响应缺失可验证账号身份：不得伪装为预期/旧账号，不得清删或覆盖已有可信缓存，也不推进提交序号
    if (!hasStaticFixture && !options.agDir && !hasVerifiedIdentity) {
      const targetScope = expectedAccountScopeKey || currentOriginExpected || null;
      const fallbackRecord = targetScope ? resolveSameAccountFallbackRecord(targetScope) : null;
      const unverifiedErr = '未识别到当前账号身份';
      const snapshot = buildModelQuotaSnapshot({
        cascadeModelConfigs: fallbackRecord?.cascadeModelConfigs || [],
        clientModelSorts: fallbackRecord?.clientModelSorts || [],
        defaultOverrideModelConfig: fallbackRecord?.defaultOverrideModelConfig || null,
        quotaSummaryRes: fallbackRecord?.quotaSummaryRes || null,
        planStatus: fallbackRecord?.planStatus || null,
        currentModel: options.currentModel || null,
        browsePoolKey: options.browsePoolKey || null,
        fetchMeta: {
          fetchedAtMs: fallbackRecord?.fetchedAtMs || null,
          error: unverifiedErr,
          errorKind: 'unverified_account'
        },
        nowMs: doneAtMs
      });
      return {
        ok: false,
        collectorVersion: PROJECT_VERSION,
        backendVersion: PROJECT_VERSION,
        backendSource,
        originScope,
        requestSource,
        fetchSeq,
        forceRefreshSent,
        forceRefreshApplied,
        forceRefreshFallback,
        cacheHit: false,
        dataFreshness: 'unverified_identity',
        rpcTimings: { getUserStatusMs, retrieveQuotaSummaryMs },
        email: null,
        accountScopeKey: 'anonymous',
        identityVerified: false,
        accountSwitched: false,
        accountIdentityMismatch: Boolean(targetScope),
        fetchedAtMs: doneAtMs,
        lastSuccessAtMs: fallbackRecord?.fetchedAtMs || null,
        error: unverifiedErr,
        errorKind: 'unverified_account',
        planTierSummary: null,
        snapshot,
        groupedModels: snapshot?.groupedModels || null,
        clientModelSorts: fallbackRecord?.clientModelSorts || [],
        _raw: fallbackRecord
      };
    }

    // 3. 显式目标账号不匹配：不得清删任何缓存、不得入缓存、不得推进提交序号，也不透出错账号额度
    if (isExplicitTargetMismatch) {
      const fallbackRecord = resolveSameAccountFallbackRecord(expectedAccountScopeKey);
      const mismatchErr = '返回账号与当前预期账号不一致';
      const snapshot = buildModelQuotaSnapshot({
        cascadeModelConfigs: fallbackRecord?.cascadeModelConfigs || [],
        clientModelSorts: fallbackRecord?.clientModelSorts || [],
        defaultOverrideModelConfig: fallbackRecord?.defaultOverrideModelConfig || null,
        quotaSummaryRes: fallbackRecord?.quotaSummaryRes || null,
        planStatus: fallbackRecord?.planStatus || null,
        currentModel: options.currentModel || null,
        browsePoolKey: options.browsePoolKey || null,
        fetchMeta: {
          fetchedAtMs: fallbackRecord?.fetchedAtMs || null,
          error: mismatchErr,
          errorKind: 'account_mismatch'
        },
        nowMs: doneAtMs
      });
      return {
        ok: false,
        collectorVersion: PROJECT_VERSION,
        backendVersion: PROJECT_VERSION,
        backendSource,
        originScope,
        connectedOrigin,
        requestSource,
        fetchSeq,
        forceRefreshSent,
        forceRefreshApplied,
        forceRefreshFallback,
        cacheHit: false,
        dataFreshness: 'account_mismatch',
        rpcTimings: { getUserStatusMs, retrieveQuotaSummaryMs },
        email: rawEmail || null,
        accountScopeKey: verifiedScopeKey,
        expectedAccountScopeKey,
        identityVerified: true,
        accountSwitched: false,
        accountIdentityMismatch: true,
        fetchedAtMs: doneAtMs,
        lastSuccessAtMs: fallbackRecord?.fetchedAtMs || null,
        error: mismatchErr,
        errorKind: 'account_mismatch',
        planTierSummary: null,
        snapshot,
        groupedModels: snapshot?.groupedModels || null,
        clientModelSorts: fallbackRecord?.clientModelSorts || [],
        _raw: fallbackRecord
      };
    }

    const nextScopeKey = verifiedScopeKey || (hasStaticFixture ? (expectedAccountScopeKey || prevAccountScopeKey || 'anonymous') : 'anonymous');

    // 4. 合法账号切换：仅在通过序号与身份核对后，再清除旧账号同源活跃缓存并更新预期账号
    if (accountSwitched && !hasStaticFixture && !options.agDir) {
      cachedQuotaStateByOrigin.delete(cacheOriginScope);
      cachedUserStatusByOrigin.delete(cacheOriginScope);
    }
    if (!hasStaticFixture && !options.agDir && verifiedScopeKey) {
      setBoundedMap(quotaExpectedAccountByOrigin, cacheOriginScope, verifiedScopeKey, MAX_QUOTA_ACCOUNT_CACHE_ENTRIES);
    }

    // 5. 旧宿主协议不支持 forceRefresh 时的 {} 缓存回退：
    // 保留同账号有用缓存，但不得当作新采样成功、不得刷新 lastSuccessAtMs、不得写入新鲜 TTL 缓存或供自动切号采信
    if (force && forceRefreshFallback) {
      const sameAcctPrev = (!accountSwitched && nextScopeKey !== 'anonymous')
        ? resolveSameAccountFallbackRecord(nextScopeKey)
        : null;
      const prevSuccessAtMs = sameAcctPrev?.fetchedAtMs || null;
      const probeSnap = buildModelQuotaSnapshot({
        cascadeModelConfigs: sanitizedConfigs,
        clientModelSorts: sanitizedSorts,
        defaultOverrideModelConfig,
        quotaSummaryRes,
        planStatus: parsedPlan,
        currentModel: options.currentModel || null,
        browsePoolKey: options.browsePoolKey || null,
        fetchMeta: {
          fetchedAtMs: prevSuccessAtMs,
          error: null,
          errorKind: null
        },
        nowMs: doneAtMs
      });
      const fallbackHasValidPools = Boolean(probeSnap && Array.isArray(probeSnap.pools) && probeSnap.pools.length > 0);
      const effectiveRecord = fallbackHasValidPools
        ? {
          cascadeModelConfigs: sanitizedConfigs,
          clientModelSorts: sanitizedSorts,
          defaultOverrideModelConfig,
          quotaSummaryRes,
          planStatus: parsedPlan,
          email: rawEmail || null,
          fetchedAtMs: prevSuccessAtMs,
          accountScopeKey: nextScopeKey
        }
        : sameAcctPrev;
      const hasUsableData = Boolean(fallbackHasValidPools || sameAcctPrev);
      const fallbackErrMsg = hasUsableData
        ? '当前宿主不支持实时强制刷新，已保留同账号缓存数据.'
        : '当前宿主不支持实时强制刷新，且暂无可用缓存数据.';
      const fallbackSnapshot = buildModelQuotaSnapshot({
        cascadeModelConfigs: effectiveRecord?.cascadeModelConfigs || [],
        clientModelSorts: effectiveRecord?.clientModelSorts || [],
        defaultOverrideModelConfig: effectiveRecord?.defaultOverrideModelConfig || null,
        quotaSummaryRes: effectiveRecord?.quotaSummaryRes || null,
        planStatus: effectiveRecord?.planStatus || parsedPlan || null,
        currentModel: options.currentModel || null,
        browsePoolKey: options.browsePoolKey || null,
        fetchMeta: {
          fetchedAtMs: prevSuccessAtMs,
          error: fallbackErrMsg,
          errorKind: 'force_refresh_unsupported'
        },
        nowMs: doneAtMs
      });
      if (rawEmail && !hasStaticFixture && !options.agDir) {
        const existingEntry = cachedUserStatusByOrigin.get(cacheOriginScope) || {};
        setBoundedMap(cachedUserStatusByOrigin, cacheOriginScope, {
          ...existingEntry,
          status: parsedPlan || existingEntry.status || null,
          fetchedAt: doneAtMs,
          accountScopeKey: nextScopeKey
        }, MAX_QUOTA_ORIGIN_CACHE_ENTRIES);
      }
      return {
        ok: false,
        collectorVersion: PROJECT_VERSION,
        backendVersion: PROJECT_VERSION,
        backendSource,
        originScope,
        requestSource,
        fetchSeq,
        forceRefreshSent,
        forceRefreshApplied: false,
        forceRefreshFallback: true,
        cacheHit: false,
        dataFreshness: 'host_cache_fallback',
        rpcTimings: { getUserStatusMs, retrieveQuotaSummaryMs },
        email: rawEmail || null,
        accountScopeKey: nextScopeKey,
        identityVerified: hasVerifiedIdentity,
        accountSwitched,
        accountIdentityMismatch: false,
        fetchedAtMs: doneAtMs,
        lastSuccessAtMs: prevSuccessAtMs,
        error: fallbackErrMsg,
        errorKind: 'force_refresh_unsupported',
        planTierSummary: (effectiveRecord?.planStatus || parsedPlan) ? {
          status: (effectiveRecord?.planStatus || parsedPlan).status,
          tierKey: (effectiveRecord?.planStatus || parsedPlan).tierKey,
          tierId: (effectiveRecord?.planStatus || parsedPlan).tierId || null,
          teamsTier: (effectiveRecord?.planStatus || parsedPlan).teamsTier || null,
          tierName: (effectiveRecord?.planStatus || parsedPlan).tierName || null,
          planName: (effectiveRecord?.planStatus || parsedPlan).planName || null,
          email: (effectiveRecord?.planStatus || parsedPlan).email || rawEmail || null,
          multiplier: (effectiveRecord?.planStatus || parsedPlan).multiplier ?? null,
          officialPriceMonthly: (effectiveRecord?.planStatus || parsedPlan).officialPriceMonthly ?? null
        } : null,
        snapshot: fallbackSnapshot,
        groupedModels: fallbackSnapshot?.groupedModels || null,
        clientModelSorts: effectiveRecord?.clientModelSorts || [],
        cascadeModelConfigs: effectiveRecord?.cascadeModelConfigs || [],
        _raw: effectiveRecord || null
      };
    }

    if (rawEmail && !hasStaticFixture && !options.agDir) {
      const existingEntry = cachedUserStatusByOrigin.get(cacheOriginScope) || {};
      setBoundedMap(cachedUserStatusByOrigin, cacheOriginScope, {
        ...existingEntry,
        status: parsedPlan || existingEntry.status || null,
        fetchedAt: doneAtMs,
        accountScopeKey: nextScopeKey
      }, MAX_QUOTA_ORIGIN_CACHE_ENTRIES);
    }

    const rawRecord = {
      cascadeModelConfigs: sanitizedConfigs,
      clientModelSorts: sanitizedSorts,
      defaultOverrideModelConfig,
      quotaSummaryRes,
      planStatus: parsedPlan,
      email: rawEmail || null,
      name: rawName || null,
      profilePictureUrl: rawProfilePictureUrl || null,
      userTier: rawUserTier || null,
      fetchedAtMs: doneAtMs,
      accountScopeKey: nextScopeKey
    };

    const snapshot = buildModelQuotaSnapshot({
      cascadeModelConfigs: sanitizedConfigs,
      clientModelSorts: sanitizedSorts,
      defaultOverrideModelConfig,
      quotaSummaryRes,
      planStatus: parsedPlan,
      currentModel: options.currentModel || null,
      browsePoolKey: options.browsePoolKey || null,
      fetchMeta: {
        fetchedAtMs: doneAtMs,
        error: null,
        errorKind: null
      },
      nowMs: doneAtMs
    });

    const dataFreshness = force
      ? (hasStaticFixture ? 'fixture' : 'live_force_refresh')
      : (hasStaticFixture ? 'fixture' : 'host_default');

    const out = {
      ok: true,
      backoffActive: false,
      remoteForceDowngraded,
      collectorVersion: PROJECT_VERSION,
      backendVersion: PROJECT_VERSION,
      backendSource,
      originScope,
      connectedOrigin,
      requestSource,
      fetchSeq,
      forceRefreshSent,
      forceRefreshApplied,
      forceRefreshFallback,
      cacheHit: false,
      dataFreshness,
      rpcTimings: { getUserStatusMs, retrieveQuotaSummaryMs },
      email: rawEmail || null,
      name: rawName || null,
      profilePictureUrl: rawProfilePictureUrl || null,
      userTier: rawUserTier || null,
      accountScopeKey: nextScopeKey,
      identityVerified: hasVerifiedIdentity,
      accountSwitched,
      accountIdentityMismatch: false,
      fetchedAtMs: doneAtMs,
      lastSuccessAtMs: doneAtMs,
      error: null,
      errorKind: null,
      planTierSummary: parsedPlan ? {
        status: parsedPlan.status,
        tierKey: parsedPlan.tierKey,
        tierId: parsedPlan.tierId || null,
        teamsTier: parsedPlan.teamsTier || null,
        tierName: parsedPlan.tierName || null,
        planName: parsedPlan.planName || null,
        email: parsedPlan.email || rawEmail || null,
        multiplier: parsedPlan.multiplier ?? null,
        officialPriceMonthly: parsedPlan.officialPriceMonthly ?? null
      } : null,
      snapshot,
      groupedModels: snapshot?.groupedModels || null,
      clientModelSorts: sanitizedSorts,
      cascadeModelConfigs: sanitizedConfigs,
      _raw: rawRecord
    };

    if (!hasStaticFixture && !options.agDir && hasVerifiedIdentity) {
      clearQuotaBackoff(cacheOriginScope, nextScopeKey);
      setBoundedMap(quotaCommittedSeqByOrigin, cacheOriginScope, fetchSeq, MAX_QUOTA_ACCOUNT_CACHE_ENTRIES);
      setBoundedMap(cachedQuotaStateByOrigin, cacheOriginScope, out, MAX_QUOTA_ORIGIN_CACHE_ENTRIES);
      setBoundedMap(cachedQuotaByAccount, buildOriginAccountCacheKey(cacheOriginScope, nextScopeKey), out, MAX_QUOTA_ACCOUNT_CACHE_ENTRIES);
    }
    if (sharedTaskQuotaTracker && typeof sharedTaskQuotaTracker.recordSnapshot === 'function') {
      try {
        sharedTaskQuotaTracker.recordSnapshot(out, { nowMs: doneAtMs });
      } catch { }
    }
    rememberQuotaFetchForTaskQuota(out);
    refreshPendingTaskQuotaHistory(doneAtMs);
    return out;
  };

  if (!hasStaticFixture) {
    const entry = {
      promise: null,
      force,
      source: requestSource,
      fetchSeq,
      accountScopeKey: expectedAccountScopeKey || prevExpectedScope || prevCachedScope || null,
      startedAtMs: nowMs
    };
    const p = runFetch().finally(() => {
      if (activeQuotaFetchByOrigin.get(cacheOriginScope) === entry) {
        activeQuotaFetchByOrigin.delete(cacheOriginScope);
      }
    });
    entry.promise = p;
    activeQuotaFetchByOrigin.set(cacheOriginScope, entry);
    return p;
  }
  return runFetch();
}

async function fetchUserStatusFromHost(options = {}) {
  if (options && options.userStatus !== undefined) {
    if (!options.userStatus) return null;
    const parsed = parseUserPlanStatus(options.userStatus);
    const configs = options.userStatus?.userStatus?.cascadeModelConfigData?.clientModelConfigs || options.userStatus?.cascadeModelConfigData?.clientModelConfigs || [];
    const sorts = options.userStatus?.userStatus?.cascadeModelConfigData?.clientModelSorts || options.userStatus?.cascadeModelConfigData?.clientModelSorts || [];
    const availMap = options.availableModels ? parseAvailableModelsResponse(options.availableModels) : {};
    if (parsed) {
      if (Object.keys(availMap).length) parsed.availableModelDetails = availMap;
      if (configs.length) parsed.cascadeModelConfigs = mergeModelCapabilitiesIntoConfigs(configs, availMap);
      if (sorts.length) parsed.clientModelSorts = sanitizeClientModelSorts(sorts);
    }
    return parsed;
  }
  const originScope = normalizeQuotaOriginScope(options);
  const cachedEntry = cachedUserStatusByOrigin.get(originScope) || null;
  const userStatusTtlMs = (options.force && !options.forceUserStatus) ? 15000 : 60000;
  if (!options.agDir && !options.forceUserStatus && cachedEntry?.status && Date.now() - (cachedEntry.fetchedAt || 0) < userStatusTtlMs) {
    return cachedEntry.status;
  }
  try {
    const { connect } = require('./local-api');
    const buildBaseConnectOpts = () => {
      const base = {};
      if (options.authBootstrap !== undefined) base.authBootstrap = options.authBootstrap;
      if (options.daemonDir) base.daemonDir = options.daemonDir;
      if (options.homeDir) base.homeDir = options.homeDir;
      if (typeof options.isPidAlive === 'function') base.isPidAlive = options.isPidAlive;
      if (options.allowDaemonFallback !== undefined) base.allowDaemonFallback = options.allowDaemonFallback;
      return base;
    };
    const fetchStatusWithConnectOpts = async (cOpts) => {
      const api = await connect(Object.keys(cOpts).length ? cOpts : undefined);
      const [res, availRes] = await Promise.all([
        api.call('GetUserStatus', {}),
        api.call('GetAvailableModels', { forceRefresh: false }).catch(() => null)
      ]);
      return { res, availRes };
    };
    let fetched = null;
    try {
      const connectOpts = buildBaseConnectOpts();
      if (options.origin) connectOpts.origin = options.origin;
      if (typeof options.capturedCsrfToken === 'string' && options.capturedCsrfToken.trim()) connectOpts.capturedCsrfToken = options.capturedCsrfToken.trim();
      if (options.capturedCsrfOrigin !== undefined) connectOpts.capturedCsrfOrigin = options.capturedCsrfOrigin;
      if (typeof options.getCapturedCsrfToken === 'function') connectOpts.getCapturedCsrfToken = options.getCapturedCsrfToken;
      if (typeof options.refreshCapturedCsrfToken === 'function') connectOpts.refreshCapturedCsrfToken = options.refreshCapturedCsrfToken;
      if (typeof options.onCapturedCsrfRejected === 'function') connectOpts.onCapturedCsrfRejected = options.onCapturedCsrfRejected;
      if (typeof options.sessionFetch === 'function') connectOpts.sessionFetch = options.sessionFetch;
      if (typeof options.csrfToken === 'string' && options.csrfToken.trim()) connectOpts.csrfToken = options.csrfToken.trim();
      if (typeof options.resolveCsrfToken === 'function') connectOpts.resolveCsrfToken = options.resolveCsrfToken;
      fetched = await fetchStatusWithConnectOpts(connectOpts);
    } catch {
      if (options.allowHostOriginFallback === true) {
        for (const fbOrigin of collectHostFallbackOrigins(options.origin, options)) {
          try {
            fetched = await fetchStatusWithConnectOpts({ ...buildBaseConnectOpts(), origin: fbOrigin });
            if (fetched?.res) break;
          } catch { }
        }
      }
    }
    if (!fetched?.res) return cachedEntry?.status || null;
    const { res, availRes } = fetched;
    const parsed = parseUserPlanStatus(res);
    const configs = res?.userStatus?.cascadeModelConfigData?.clientModelConfigs || [];
    const sorts = res?.userStatus?.cascadeModelConfigData?.clientModelSorts || [];
    const availMap = availRes ? parseAvailableModelsResponse(availRes) : {};
    if (parsed) {
      if (Object.keys(availMap).length) parsed.availableModelDetails = availMap;
      if (configs.length) parsed.cascadeModelConfigs = mergeModelCapabilitiesIntoConfigs(configs, availMap);
      if (sorts.length) parsed.clientModelSorts = sanitizeClientModelSorts(sorts);
    }
    if (parsed && !options.agDir) {
      const nextScope = parsed.email ? buildAccountScopeKey(parsed.email) : null;
      const prevScope = cachedEntry?.accountScopeKey || null;
      const expectedScope = quotaExpectedAccountByOrigin.get(originScope) || null;
      const conflictsActiveQuota = Boolean(
        nextScope &&
        expectedScope &&
        nextScope !== expectedScope &&
        activeQuotaFetchByOrigin.has(originScope)
      );
      if (!conflictsActiveQuota) {
        if (nextScope && prevScope && nextScope !== prevScope) {
          cachedQuotaStateByOrigin.delete(originScope);
        }
        if (nextScope) {
          setBoundedMap(quotaExpectedAccountByOrigin, originScope, nextScope, MAX_QUOTA_ACCOUNT_CACHE_ENTRIES);
        }
        setBoundedMap(cachedUserStatusByOrigin, originScope, {
          status: parsed,
          fetchedAt: Date.now(),
          accountScopeKey: nextScope || prevScope || null
        }, MAX_QUOTA_ORIGIN_CACHE_ENTRIES);
      }
    }
    return parsed;
  } catch {
    return cachedEntry?.status || null;
  }
}

let activeScanPromise = null;
let activeScanScope = '';
let cachedTokenHistoryScope = '';
let currentScanSequence = 0;
const TRANSCRIPT_SKIP_DIRS = new Set(['steps', 'tasks', 'scratch', 'media', 'artifacts', 'node_modules', '.git', '__pycache__']);
const transcriptFileCache = new Map();

function parseEventDurSec(rawDur) {
  if (rawDur == null) return null;
  if (typeof rawDur === 'number' && Number.isFinite(rawDur) && rawDur >= 0) return Number(rawDur.toFixed(4));
  if (typeof rawDur === 'string') {
    const m = rawDur.trim().match(/^(\d+(?:\.\d+)?)\s*s$/i);
    if (m) return Number(Number(m[1]).toFixed(4));
    const n = Number(rawDur);
    if (Number.isFinite(n) && n >= 0) return Number(n.toFixed(4));
  } else if (typeof rawDur === 'object') {
    const sec = Number(rawDur.seconds || 0) + Number(rawDur.nanos || 0) / 1e9;
    if (Number.isFinite(sec) && sec >= 0) return Number(sec.toFixed(4));
  }
  return null;
}

function extractRequestedModelRawCompat(val) {
  if (!val) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'object') {
    return String(val.model || val.alias || val.modelOrAlias?.model || val.choice?.value || val.modelId || '').trim();
  }
  return '';
}

function parseTranscriptLineRecord(line, fallbackLineIdx, jobPath, brainMatch) {
  if (!line) return null;
  const cleanLine = line.charCodeAt(0) === 0xFEFF ? line.slice(1) : line;
  if (!cleanLine.trim()) return null;
  let event = null;
  try {
    event = JSON.parse(cleanLine);
  } catch {
    return null;
  }

  let hasValidCreatedAt = false;
  if (event && event.created_at) {
    const parsedTs = Date.parse(event.created_at);
    if (Number.isFinite(parsedTs)) {
      hasValidCreatedAt = true;
    }
  }
  if (!hasValidCreatedAt) return null;

  let inp = 0, outp = 0, cap = 0, cacheWrite = 0, thinking = 0;
  const model = event.chatModel?.modelDisplayName || event.chatModel?.responseModel || event.chatModel?.model || event.model || event.modelId || '';
  const modelExactId = event.chatModel?.modelId || event.modelId || '';
  const modelLabel = event.chatModel?.modelDisplayName || '';
  const requestedModelRaw = extractRequestedModelRawCompat(
    event.requestedModel
    || event.requested_model
    || event.metadata?.requestedModel
    || event.chatModel?.requestedModel
    || event.chatModel?.modelOrAlias
    || ((event.chatModel?.model && event.chatModel?.responseModel && event.chatModel.model !== event.chatModel.responseModel) ? event.chatModel.model : '')
  );

  if (event.input_tokens != null || event.output_tokens != null || event.cache_read_tokens != null || event.cache_creation_tokens != null || event.cache_creation_input_tokens != null) {
    inp = Number(event.input_tokens || 0);
    outp = Number(event.output_tokens || 0);
    cap = Number(event.cache_read_tokens || 0);
    cacheWrite = Number(event.cache_creation_tokens ?? event.cache_creation_input_tokens ?? 0);
    thinking = Number(event.thinking_output_tokens || 0);
  } else if (event.chatModel?.usage) {
    const u = event.chatModel.usage;
    inp = Number(u.inputTokens || 0);
    outp = Number(u.outputTokens || 0);
    cap = Number(u.cacheReadTokens || 0);
    cacheWrite = Number(u.cacheCreationInputTokens ?? u.cacheWriteTokens ?? u.cacheWriteInputTokens ?? 0);
    thinking = Number(u.thinkingOutputTokens || 0);
  }

  const tot = inp + outp + cap + cacheWrite;
  const cascadeIdMeta = String(event.cascadeId || (brainMatch ? brainMatch[1] : path.basename(jobPath, '.jsonl')));
  let toolNames = null;
  let commandPrograms = null;
  let skillNames = null;
  let titleHint = null;
  let explicitTitle = null;
  let firstUserMessage = null;
  let messagePreview = null;
  let workspaceHint = null;

  const rawExplicitTitle = String(
    event.sidebarTitle
    || event.displayTitle
    || event.sessionTitle
    || event.metadata?.sidebarTitle
    || event.metadata?.displayTitle
    || event.metadata?.title
    || ((event.type !== 'USER_INPUT' && event.type !== 'user' && event.role !== 'user') ? (event.title || event.summary || '') : '')
    || ''
  ).trim();
  if (rawExplicitTitle) {
    explicitTitle = sanitizeTurnPreviewText(rawExplicitTitle, 80);
  }

  const rawWsField = event.workspacePath
    || event.workspace
    || event.workspaceUri
    || event.cwd
    || event.metadata?.workspacePath
    || event.metadata?.workspaceUri
    || event.metadata?.workspaceUris
    || event.metadata?.cwd
    || '';
  if (rawWsField) {
    workspaceHint = extractWorkspaceTagFromRaw(rawWsField);
  }

  if (event.type === 'USER_INPUT' || event.type === 'user' || event.role === 'user') {
    const rawUserTxt = typeof event.content === 'string'
      ? event.content
      : (typeof event.text === 'string' ? event.text : '');
    if (rawUserTxt && event.source !== 'SYSTEM_SDK') {
      const cleaned120 = sanitizeTurnPreviewText(rawUserTxt, 120);
      if (cleaned120) {
        titleHint = cleaned120.slice(0, 56);
        firstUserMessage = cleaned120;
        messagePreview = cleaned120;
      }
    }
    if (rawUserTxt && (rawUserTxt.indexOf('SKILL.md') !== -1 || rawUserTxt.indexOf('skill.md') !== -1 || /SKILL\.md/i.test(rawUserTxt))) {
      const skMatches = rawUserTxt.match(/([A-Za-z0-9_.-]+)[\\/]SKILL\.md/gi) || [];
      if (skMatches.length) {
        skillNames = skMatches.map(m => m.replace(/[\\/]SKILL\.md/i, '')).slice(0, 6);
      }
    }
  } else if (typeof event.content === 'string' || typeof event.response === 'string' || typeof event.text === 'string') {
    const rawMsg = typeof event.response === 'string'
      ? event.response
      : (typeof event.content === 'string' ? event.content : event.text);
    const cleanedMsg = sanitizeTurnPreviewText(rawMsg, 120);
    if (cleanedMsg) messagePreview = cleanedMsg;
  }
  if (Array.isArray(event.tool_calls) && event.tool_calls.length) {
    toolNames = [];
    for (const tc of event.tool_calls) {
      if (!tc || !tc.name) continue;
      const tName = String(tc.name).trim();
      toolNames.push(tName);
      if (COMMAND_TOOL_NAMES.has(tName)) {
        const rawCmd = String(unwrapToolArg(tc.args?.CommandLine ?? tc.args?.command ?? tc.args?.cmd ?? '') || '').trim();
        if (rawCmd) {
          if (!commandPrograms) commandPrograms = [];
          commandPrograms.push(extractCommandProgram(rawCmd));
        }
      }
      const cwdArg = String(unwrapToolArg(tc.args?.Cwd ?? tc.args?.WorkingDirectory ?? tc.args?.cwd ?? '') || '').trim();
      if (!workspaceHint && cwdArg) {
        workspaceHint = extractWorkspaceTagFromRaw(cwdArg);
      }
      const pArg = String(unwrapToolArg(tc.args?.Path ?? tc.args?.AbsolutePath ?? tc.args?.file_path ?? '') || '');
      if (!workspaceHint && pArg) {
        workspaceHint = inferWorkspaceTagFromFilePath(pArg);
      }
      if (/skill\.md$/i.test(pArg)) {
        const skFolder = pArg.split(/[\\/]/).slice(-2, -1)[0] || path.basename(pArg);
        if (skFolder) {
          if (!skillNames) skillNames = [];
          skillNames.push(skFolder);
        }
      }
    }
  }
  if (tot > 0) {
    const cascadeId = cascadeIdMeta;
    const rawStep = event.step_index ?? event.stepIndex;
    const parsedStep = rawStep !== undefined && rawStep !== null && rawStep !== '' ? Number(rawStep) : NaN;
    const stepIndex = Number.isInteger(parsedStep) && parsedStep >= 0 ? parsedStep : null;
    const fallbackScope = (event.cascadeId || brainMatch) ? cascadeId : jobPath;
    const eventId = extractCallId(event, fallbackScope, stepIndex ?? fallbackLineIdx);
    const evTtft = parseEventDurSec(event.chatModel?.timeToFirstToken ?? event.ttftSec);
    const evStream = parseEventDurSec(event.chatModel?.streamingDuration ?? event.streamingSec);
    const evError = event.error ? String(event.error).slice(0, 200) : '';
    const evStatus = event.status === 'RUNNING' ? 'streaming' : 'final';

    return {
      eventId,
      cascadeId,
      stepIndex,
      ...(requestedModelRaw ? { requestedModel: requestedModelRaw } : {}),
      model,
      ...(modelExactId ? { modelExactId } : {}),
      ...(modelLabel ? { modelLabel } : {}),
      ...(evTtft !== null ? { ttftSec: evTtft } : {}),
      ...(evStream !== null ? { streamingSec: evStream } : {}),
      ...(evError ? { error: evError } : {}),
      status: evStatus,
      inp,
      outp,
      cap,
      ...(cacheWrite > 0 ? { cacheCreationInputTokens: cacheWrite } : {}),
      thinking,
      tot,
      created_at: event.created_at,
      ...(toolNames?.length ? { toolNames } : {}),
      ...(commandPrograms?.length ? { commandPrograms } : {}),
      ...(skillNames?.length ? { skillNames } : {}),
      ...(explicitTitle ? { explicitTitle } : {}),
      ...(messagePreview ? { messagePreview } : {}),
      ...(workspaceHint ? { workspaceHint } : {}),
      _hasExplicitId: !isStepFallbackCallId(eventId, cascadeId)
    };
  }

  return {
    tot: 0,
    cascadeId: cascadeIdMeta,
    created_at: event.created_at,
    ...(toolNames?.length ? { toolNames } : {}),
    ...(commandPrograms?.length ? { commandPrograms } : {}),
    ...(skillNames?.length ? { skillNames } : {}),
    ...(explicitTitle ? { explicitTitle } : {}),
    ...(firstUserMessage ? { firstUserMessage } : {}),
    ...(messagePreview ? { messagePreview } : {}),
    ...(workspaceHint ? { workspaceHint } : {}),
    ...(titleHint ? { titleHint } : {}),
    ...(event.type === 'USER_INPUT' || event.type === 'user' || event.role === 'user' ? { isUserTurn: event.source !== 'SYSTEM_SDK' } : {})
  };
}

function cloneStepStateMap(srcMap) {
  const copy = new Map();
  if (!srcMap || !(srcMap instanceof Map)) return copy;
  for (const [step, list] of srcMap.entries()) {
    copy.set(step, list.map(item => ({ ...item })));
  }
  return copy;
}

/**
 * 写时复制（Copy-On-Write）StepStateMap 视图：
 * 在大 transcript 尾部增量/未提交尾行解析时，只克隆本次增量触及的 1~2 个 stepIndex，
 * 彻底消除每次高频流式轮询对数千条历史 stepState 做 O(N) 全量深拷贝。
 */
function createOverlayStepStateMap(baseMap) {
  const overrides = new Map();
  const safeBase = baseMap instanceof Map ? baseMap : null;
  return {
    get(step) {
      if (overrides.has(step)) return overrides.get(step);
      if (!safeBase || !safeBase.has(step)) return undefined;
      const cloned = safeBase.get(step).map(item => ({ ...item }));
      overrides.set(step, cloned);
      return cloned;
    },
    set(step, val) {
      overrides.set(step, val);
      return this;
    },
    has(step) {
      return overrides.has(step) || Boolean(safeBase && safeBase.has(step));
    },
    getOverrides() {
      return overrides;
    }
  };
}

/**
 * 为缺失显式 responseId/callId 的记录分配确定性 step 键：
 * 同步重复镜像或流式增量更新复用原 eventId，而回退/编辑/重发在同 stepIndex 产生的独立调用则分配 @2/@3 后缀防止碰撞。
 */
function assignDeterministicStepEventId(rec, stepStateMap) {
  if (!rec || !(rec.tot > 0) || rec.stepIndex === null || rec._hasExplicitId) return rec;
  const normModel = String(normalizeModelId(rec.model) || rec.model || '').trim().toLowerCase();
  const tsMs = Date.parse(rec.created_at);
  let list = stepStateMap.get(rec.stepIndex);
  let matchedPrev = null;

  if (list) {
    for (let i = list.length - 1; i >= 0; i--) {
      const prev = list[i];
      const exactSamePayload =
        prev.normModel === normModel &&
        prev.inp === rec.inp &&
        prev.cap === rec.cap &&
        prev.out === rec.outp &&
        prev.created_at === rec.created_at;
      if (exactSamePayload) {
        matchedPrev = prev;
        break;
      }
      const modelsCompat = !prev.normModel || !normModel || prev.normModel === normModel || areModelsCompatible(prev.rawModel, rec.model);
      const timeClose = Number.isFinite(tsMs) && Number.isFinite(prev.tsMs)
        ? Math.abs(tsMs - prev.tsMs) <= 120000
        : prev.created_at === rec.created_at;
      if (modelsCompat && timeClose) {
        if (prev.status === 'streaming') {
          matchedPrev = prev;
          break;
        }
        if (rec.status === 'final' && prev.inp === rec.inp && prev.cap === rec.cap && rec.outp >= prev.out && prev.created_at === rec.created_at) {
          matchedPrev = prev;
          break;
        }
      }
    }
  }

  if (matchedPrev) {
    rec.eventId = matchedPrev.eventId;
    if (rec.tot > matchedPrev.tot || (rec.tot === matchedPrev.tot && rec.outp >= matchedPrev.out) || rec.status === 'final') {
      matchedPrev.inp = rec.inp;
      matchedPrev.cap = rec.cap;
      matchedPrev.out = rec.outp;
      matchedPrev.tot = rec.tot;
      matchedPrev.status = rec.status;
      matchedPrev.created_at = rec.created_at;
      if (Number.isFinite(tsMs)) matchedPrev.tsMs = tsMs;
      if (normModel && (!matchedPrev.normModel || getCollectorModelRank(rec.model) > getCollectorModelRank(matchedPrev.rawModel))) {
        matchedPrev.normModel = normModel;
        matchedPrev.rawModel = rec.model;
      }
    }
    return rec;
  }

  if (!list) {
    list = [];
    stepStateMap.set(rec.stepIndex, list);
  }
  const occ = list.length + 1;
  rec.eventId = occ === 1
    ? `${rec.cascadeId}#${rec.stepIndex}`
    : `${rec.cascadeId}#${rec.stepIndex}@${occ}`;
  list.push({
    eventId: rec.eventId,
    created_at: rec.created_at,
    tsMs,
    normModel,
    rawModel: rec.model,
    inp: rec.inp,
    cap: rec.cap,
    out: rec.outp,
    tot: rec.tot,
    status: rec.status
  });
  return rec;
}

const TRANSCRIPT_STREAM_CHUNK_BYTES = 1024 * 1024;
const TRANSCRIPT_MAX_SINGLE_LINE_BYTES = 32 * 1024 * 1024;

function readFdExactRange(fd, offset, length, fsImpl = fs) {
  if (length <= 0) return Buffer.alloc(0);
  const buf = Buffer.allocUnsafe(length);
  let totalRead = 0;
  while (totalRead < length) {
    const n = fsImpl.readSync(fd, buf, totalRead, length - totalRead, offset + totalRead);
    if (!n || n <= 0) break;
    totalRead += n;
  }
  return totalRead < length ? buf.subarray(0, totalRead) : buf;
}

function sliceTailBytes(buf, maxBytes) {
  if (!(maxBytes > 0) || !Buffer.isBuffer(buf) || buf.length === 0) return Buffer.alloc(0);
  return buf.length <= maxBytes
    ? Buffer.from(buf)
    : Buffer.from(buf.subarray(buf.length - maxBytes));
}

/**
 * 以固定 1MB 复用缓冲块按字节流式扫描换行符并逐行回调，将超大 JSONL 文件的解析峰值内存限制在常数级，
 * 避免整文件 Buffer + UTF-8 大字符串 + split 行数组造成数百 MB 堆内存尖峰或超出 V8 字符串长度上限。
 */
function streamFdLinesSync(fd, startOffset, byteLength, onCommittedLine, options = {}) {
  const fsImpl = options.fsImpl || fs;
  const captureHeadBytes = Math.max(0, Number(options.captureHeadBytes || 0));
  const captureAnchorBytes = Math.max(0, Number(options.captureAnchorBytes || 0));
  const initialAnchor = Buffer.isBuffer(options.initialAnchorBuf) ? options.initialAnchorBuf : Buffer.alloc(0);
  const initialPrefix = (Buffer.isBuffer(options.initialPrefixBuf) && options.initialPrefixBuf.length > 0)
    ? options.initialPrefixBuf
    : null;

  // rollingTail 始终维护文件自续读起点前 (initialAnchor / initialPrefix) 至已读块末尾的最后 captureAnchorBytes 字节
  let rollingTail = captureAnchorBytes > 0
    ? sliceTailBytes(initialAnchor.length > 0 ? initialAnchor : (initialPrefix || Buffer.alloc(0)), captureAnchorBytes)
    : Buffer.alloc(0);

  if (!(byteLength > 0)) {
    return {
      bytesRead: 0,
      committedBytes: 0,
      hasNewline: false,
      oversizedLines: 0,
      headSample: Buffer.alloc(0),
      anchorBuf: rollingTail,
      endAnchorBuf: rollingTail,
      tailBuf: initialPrefix || Buffer.alloc(0)
    };
  }

  const chunkSize = Math.min(TRANSCRIPT_STREAM_CHUNK_BYTES, byteLength);
  const readBuf = Buffer.allocUnsafe(chunkSize);
  let bytesRead = 0;
  let committedBytes = 0;
  let hasNewline = false;
  let oversizedLines = 0;
  let headSample = null;
  let anchorBuf = rollingTail;
  const carryChunks = initialPrefix ? [initialPrefix] : [];
  let carryBytes = initialPrefix ? initialPrefix.length : 0;
  let carryOverflowed = carryBytes > TRANSCRIPT_MAX_SINGLE_LINE_BYTES;

  while (bytesRead < byteLength) {
    const toRead = Math.min(chunkSize, byteLength - bytesRead);
    const n = fsImpl.readSync(fd, readBuf, 0, toRead, startOffset + bytesRead);
    if (!n || n <= 0) break;
    const chunkOffsetInRange = bytesRead;
    bytesRead += n;
    const block = readBuf.subarray(0, n);
    const tailBeforeBlock = rollingTail;

    if (captureHeadBytes > 0 && headSample === null) {
      headSample = Buffer.from(block.subarray(0, Math.min(captureHeadBytes, block.length)));
    } else if (captureHeadBytes > 0 && headSample.length < captureHeadBytes) {
      const need = captureHeadBytes - headSample.length;
      headSample = Buffer.concat([headSample, block.subarray(0, Math.min(need, block.length))]);
    }

    let lineStart = 0;
    let lastNlInBlock = -1;
    let nlIdx = block.indexOf(0x0A, 0);
    while (nlIdx !== -1) {
      lastNlInBlock = nlIdx;
      hasNewline = true;
      if (carryOverflowed) {
        oversizedLines += 1;
        onCommittedLine('');
      } else {
        let lineStr = '';
        if (carryBytes > 0) {
          const tailSegLen = nlIdx - lineStart;
          if (carryBytes + tailSegLen <= TRANSCRIPT_MAX_SINGLE_LINE_BYTES) {
            if (tailSegLen > 0) carryChunks.push(Buffer.from(block.subarray(lineStart, nlIdx)));
            const fullLineBuf = carryChunks.length === 1 ? carryChunks[0] : Buffer.concat(carryChunks, carryBytes + Math.max(0, tailSegLen));
            const endPos = (fullLineBuf.length > 0 && fullLineBuf[fullLineBuf.length - 1] === 0x0D)
              ? fullLineBuf.length - 1
              : fullLineBuf.length;
            lineStr = endPos > 0 ? fullLineBuf.toString('utf8', 0, endPos) : '';
          } else {
            oversizedLines += 1;
          }
        } else {
          const endPos = (nlIdx > lineStart && block[nlIdx - 1] === 0x0D) ? nlIdx - 1 : nlIdx;
          if (endPos - lineStart <= TRANSCRIPT_MAX_SINGLE_LINE_BYTES) {
            lineStr = endPos > lineStart ? block.toString('utf8', lineStart, endPos) : '';
          } else {
            oversizedLines += 1;
          }
        }
        onCommittedLine(lineStr);
      }
      carryChunks.length = 0;
      carryBytes = 0;
      carryOverflowed = false;
      lineStart = nlIdx + 1;
      nlIdx = block.indexOf(0x0A, lineStart);
    }

    if (lastNlInBlock >= 0) {
      committedBytes = chunkOffsetInRange + lastNlInBlock + 1;
      if (captureAnchorBytes > 0) {
        const committedSlice = block.subarray(0, lastNlInBlock + 1);
        anchorBuf = committedSlice.length >= captureAnchorBytes
          ? Buffer.from(committedSlice.subarray(committedSlice.length - captureAnchorBytes))
          : sliceTailBytes(Buffer.concat([tailBeforeBlock, committedSlice]), captureAnchorBytes);
      }
    }

    if (captureAnchorBytes > 0) {
      rollingTail = block.length >= captureAnchorBytes
        ? Buffer.from(block.subarray(block.length - captureAnchorBytes))
        : sliceTailBytes(Buffer.concat([tailBeforeBlock, block]), captureAnchorBytes);
    }

    if (lineStart < block.length) {
      const remLen = block.length - lineStart;
      if (!carryOverflowed && carryBytes + remLen <= TRANSCRIPT_MAX_SINGLE_LINE_BYTES) {
        carryChunks.push(Buffer.from(block.subarray(lineStart)));
        carryBytes += remLen;
      } else {
        carryChunks.length = 0;
        carryBytes = 0;
        carryOverflowed = true;
      }
    }
  }

  if (oversizedLines > 0) {
    incrementalReadStats.transcriptOversizedLines += oversizedLines;
  }

  const tailBuf = (!carryOverflowed && carryBytes > 0)
    ? (carryChunks.length === 1 ? carryChunks[0] : Buffer.concat(carryChunks, carryBytes))
    : Buffer.alloc(0);

  return {
    bytesRead,
    committedBytes,
    hasNewline,
    oversizedLines,
    headSample: headSample || Buffer.alloc(0),
    anchorBuf,
    endAnchorBuf: rollingTail,
    tailBuf
  };
}

/**
 * 按字节偏移增量读取并结构化解析 JSONL transcript：
 * - 通过 size + mtimeMs + ino + 头部 64B + 块尾 32B 锚点校验识别轮换/截断/同大小覆写，失配自动回退全量；
 * - 仅将末尾完整 `\n` 之前的内容提交到 parsedOffset，保障跨字节 UTF-8 多字节字符与无换行尾行安全。
 */
function loadIncrementalTranscriptRecords(jobPath, st, cacheMap = transcriptFileCache) {
  if (!st) return { records: [], mode: 'full', bytesRead: 0, cachedEntry: null };
  const brainMatch = String(jobPath).match(/[\\/]brain[\\/]([^\\/]+)[\\/]/i);
  if (isFsMonkeyPatched()) {
    const content = fs.readFileSync(jobPath, 'utf8');
    const stepStateMap = new Map();
    const records = [];
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const rec = parseTranscriptLineRecord(lines[i], i, jobPath, brainMatch);
      if (rec) {
        assignDeterministicStepEventId(rec, stepStateMap);
        records.push(rec);
      }
    }
    return { records, mode: 'full', bytesRead: Buffer.byteLength(content, 'utf8'), cachedEntry: null };
  }
  const cachedFile = cacheMap.get(jobPath);
  const sameIno = st.ino == null || cachedFile?.ino == null || cachedFile.ino === st.ino;
  if (cachedFile && cachedFile.size === st.size && cachedFile.mtimeMs === st.mtimeMs && sameIno) {
    // 命中缓存时晋升至真 LRU 尾部，避免活跃会话在容量上限下被按 FIFO 误淘汰
    cacheMap.delete(jobPath);
    cacheMap.set(jobPath, cachedFile);
    return { records: cachedFile.records, mode: 'cache-hit', bytesRead: 0, cachedEntry: cachedFile };
  }

  let canResume = Boolean(
    cachedFile &&
    sameIno &&
    Number.isFinite(cachedFile.parsedOffset) &&
    cachedFile.parsedOffset >= 0 &&
    st.size >= cachedFile.parsedOffset &&
    Array.isArray(cachedFile.committedRecords) &&
    (cachedFile.parsedOffset === 0 || (Buffer.isBuffer(cachedFile.anchorBuf) && cachedFile.anchorBuf.length > 0))
  );

  let committedRecords = canResume ? cachedFile.committedRecords : [];
  let committedLineCount = canResume ? (cachedFile.committedLineCount || 0) : 0;
  let baseCommittedStepState = (canResume && cachedFile.committedStepState instanceof Map)
    ? cachedFile.committedStepState
    : new Map();
  let startOffset = canResume ? cachedFile.parsedOffset : 0;
  let newHeadBuf = (canResume && Buffer.isBuffer(cachedFile?.headBuf) && cachedFile.headBuf.length > 0)
    ? cachedFile.headBuf
    : Buffer.alloc(0);
  let newAnchorBuf = (canResume && Buffer.isBuffer(cachedFile?.anchorBuf))
    ? cachedFile.anchorBuf
    : Buffer.alloc(0);

  let bytesRead = 0;
  const deltaCommittedRecords = [];
  let newCommittedStepState = baseCommittedStepState;
  let newParsedOffset = startOffset;
  let newCommittedLineCount = committedLineCount;
  let tailBuf = Buffer.alloc(0);

  const fd = fs.openSync(jobPath, 'r');
  try {
    let fullAnchorPrefix = null;
    if (canResume && cachedFile.parsedOffset > 0) {
      if (Buffer.isBuffer(cachedFile.headBuf) && cachedFile.headBuf.length > 0) {
        const curHead = readFdExactRange(fd, 0, cachedFile.headBuf.length);
        bytesRead += curHead.length;
        if (!curHead.equals(cachedFile.headBuf)) {
          canResume = false;
        }
      }
      if (canResume) {
        const anchorLen = cachedFile.anchorBuf.length;
        const curAnchor = readFdExactRange(fd, cachedFile.parsedOffset - anchorLen, anchorLen);
        bytesRead += curAnchor.length;
        if (!curAnchor.equals(cachedFile.anchorBuf)) {
          canResume = false;
        } else {
          fullAnchorPrefix = curAnchor;
        }
      }
    }

    if (!canResume) {
      startOffset = 0;
      committedRecords = [];
      committedLineCount = 0;
      baseCommittedStepState = new Map();
      newHeadBuf = Buffer.alloc(0);
      newAnchorBuf = Buffer.alloc(0);
      newParsedOffset = 0;
      newCommittedLineCount = 0;
    }

    // 增量续读采用写时复制 overlay，仅对本次新增行触及的 stepIndex 分配副本，零 O(N) 全量克隆
    const committedStepView = canResume ? createOverlayStepStateMap(baseCommittedStepState) : baseCommittedStepState;
    if (canResume && baseCommittedStepState.size > 0) {
      incrementalReadStats.transcriptOverlayStepClonesAvoided += 1;
    }

    const streamRes = streamFdLinesSync(
      fd,
      startOffset,
      Math.max(0, st.size - startOffset),
      (lineStr) => {
        const lineIdx = newCommittedLineCount++;
        const rec = parseTranscriptLineRecord(lineStr, lineIdx, jobPath, brainMatch);
        if (rec) {
          assignDeterministicStepEventId(rec, committedStepView);
          deltaCommittedRecords.push(rec);
        }
      },
      {
        captureHeadBytes: (newHeadBuf.length === 0 && startOffset === 0) ? 256 : 0,
        captureAnchorBytes: 32,
        initialAnchorBuf: canResume ? (fullAnchorPrefix || newAnchorBuf) : Buffer.alloc(0)
      }
    );

    if (canResume && typeof committedStepView.getOverrides === 'function') {
      const overrides = committedStepView.getOverrides();
      if (overrides.size > 0) {
        for (const [k, v] of overrides.entries()) {
          baseCommittedStepState.set(k, v);
        }
      }
    }
    newCommittedStepState = baseCommittedStepState;

    bytesRead += streamRes.bytesRead;
    tailBuf = streamRes.tailBuf;
    if (streamRes.hasNewline) {
      newParsedOffset = startOffset + streamRes.committedBytes;
      newAnchorBuf = streamRes.anchorBuf;
      if (newHeadBuf.length === 0 && startOffset === 0 && streamRes.headSample.length > 0) {
        newHeadBuf = streamRes.headSample;
      }
    } else if (!canResume && streamRes.headSample.length > 0) {
      newHeadBuf = streamRes.headSample;
    }
  } finally {
    fs.closeSync(fd);
  }

  let newCommittedRecords = committedRecords;
  if (deltaCommittedRecords.length > 0) {
    if (committedRecords.length === 0) {
      newCommittedRecords = deltaCommittedRecords;
    } else {
      for (let i = 0; i < deltaCommittedRecords.length; i++) {
        committedRecords.push(deltaCommittedRecords[i]);
      }
      newCommittedRecords = committedRecords;
    }
  }

  let fileRecords = newCommittedRecords;
  if (tailBuf.length > 0) {
    const tailStr = tailBuf.toString('utf8');
    const tailLines = tailStr.split(/\r?\n/);
    const tailRecords = [];
    // 未提交尾行使用写时复制 overlay，零 O(N) 克隆整张 committedStepState
    const tailStepState = createOverlayStepStateMap(newCommittedStepState);
    if (newCommittedStepState.size > 0) {
      incrementalReadStats.transcriptOverlayStepClonesAvoided += 1;
    }
    for (let i = 0; i < tailLines.length; i++) {
      const rec = parseTranscriptLineRecord(tailLines[i], newCommittedLineCount + i, jobPath, brainMatch);
      if (rec) {
        assignDeterministicStepEventId(rec, tailStepState);
        tailRecords.push(rec);
      }
    }
    if (tailRecords.length > 0) {
      fileRecords = newCommittedRecords.concat(tailRecords);
    }
  }

  const cacheEntry = {
    size: st.size,
    mtimeMs: st.mtimeMs,
    ino: st.ino ?? null,
    headBuf: newHeadBuf,
    parsedOffset: newParsedOffset,
    committedLineCount: newCommittedLineCount,
    anchorBuf: newAnchorBuf,
    committedRecords: newCommittedRecords,
    committedStepState: newCommittedStepState,
    records: fileRecords,
    hasPendingDbMeta: undefined
  };
  setBoundedMap(cacheMap, jobPath, cacheEntry, MAX_TRANSCRIPT_FILE_CACHE_ENTRIES);

  return {
    records: fileRecords,
    mode: canResume ? 'incremental' : 'full',
    bytesRead,
    cachedEntry: cacheEntry
  };
}

const IGNORED_WSL_DISTRO_RE = /^(?:docker-desktop(?:-data)?|rancher-desktop(?:-data)?|podman-machine(?:-[a-z0-9_-]+)?)$/i;
const WSL_LXSS_REG_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Lxss';

function dedupeScanPaths(paths = [], platform = process.platform) {
  const out = [];
  const seen = new Set();
  for (const raw of paths) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const pathMod = (platform === 'win32' || trimmed.startsWith('\\\\')) ? path.win32 : path;
    const resolved = pathMod.resolve(trimmed);
    const key = (platform === 'win32' || resolved.startsWith('\\\\')) ? resolved.toLowerCase() : resolved;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(resolved);
  }
  return out;
}

/**
 * 解析 Windows 注册表 Lxss 导出内容，提取已安装且可用的 WSL 发行版
 * @param {string} rawText
 */
function parseLxssRegistryOutput(rawText = '') {
  if (typeof rawText !== 'string' || !rawText.trim()) return [];
  const distros = [];
  const seenNames = new Set();
  let current = null;

  const flush = () => {
    if (!current || !current.name) return;
    const name = current.name.trim();
    if (!name || IGNORED_WSL_DISTRO_RE.test(name)) return;
    if (current.state !== null && current.state !== 1) return;
    const key = name.toLowerCase();
    if (seenNames.has(key)) return;
    seenNames.add(key);
    distros.push({
      name,
      state: current.state,
      version: current.version,
      defaultUid: current.defaultUid
    });
  };

  for (const line of rawText.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^(?:HKEY_CURRENT_USER|HKCU)\\Software\\Microsoft\\Windows\\CurrentVersion\\Lxss\\/i.test(trimmed)) {
      flush();
      current = { name: '', state: null, version: null, defaultUid: null };
      continue;
    }
    if (!current) continue;
    const nameMatch = trimmed.match(/^DistributionName\s+REG_SZ\s+(.+)$/i);
    if (nameMatch) {
      current.name = nameMatch[1].trim();
      continue;
    }
    const stateMatch = trimmed.match(/^State\s+REG_DWORD\s+(?:0x([0-9a-f]+)|(\d+))$/i);
    if (stateMatch) {
      current.state = stateMatch[1] ? parseInt(stateMatch[1], 16) : parseInt(stateMatch[2], 10);
      continue;
    }
    const verMatch = trimmed.match(/^Version\s+REG_DWORD\s+(?:0x([0-9a-f]+)|(\d+))$/i);
    if (verMatch) {
      current.version = verMatch[1] ? parseInt(verMatch[1], 16) : parseInt(verMatch[2], 10);
      continue;
    }
    const uidMatch = trimmed.match(/^DefaultUid\s+REG_DWORD\s+(?:0x([0-9a-f]+)|(\d+))$/i);
    if (uidMatch) {
      current.defaultUid = uidMatch[1] ? parseInt(uidMatch[1], 16) : parseInt(uidMatch[2], 10);
    }
  }
  flush();
  return distros;
}

function parseRunningWslOutput(rawOutput) {
  let text = '';
  if (Buffer.isBuffer(rawOutput)) {
    // wsl.exe 在旧版 Windows 上可能无视 WSL_UTF8 输出 UTF-16LE（带或不带 BOM）
    const hasZeroEven = rawOutput.length >= 2 && (rawOutput[1] === 0 || (rawOutput[0] === 0xff && rawOutput[1] === 0xfe));
    text = hasZeroEven ? rawOutput.toString('utf16le') : rawOutput.toString('utf8');
  } else {
    text = String(rawOutput || '');
  }
  text = text.replace(/\u0000/g, '').replace(/^\ufeff/, '');
  const out = [];
  const seen = new Set();
  for (const rawLine of text.split(/\r?\n/)) {
    const name = rawLine.trim();
    if (!name || IGNORED_WSL_DISTRO_RE.test(name)) continue;
    // 排除 wsl.exe 错误提示行（英文或本地化提示通常包含冒号、空格句或横杠参数）
    if (/\s{2,}|[:：]|--help|wsl\.exe/i.test(name)) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name, state: 1, running: true, version: null, defaultUid: null });
  }
  return out;
}

/**
 * 仅查询当前处于 Running 状态的 WSL 发行版。
 * Windows 上对任何 Stopped 发行版访问 \\wsl.localhost\<distro> 或 \\wsl$\<distro> 都会经 Plan9 重定向器强行唤醒 WSL 与 vmmem；
 * 因此自动扫描前必须先用 wsl.exe --list --running --quiet 过滤，失败或无运行中发行版时 fail-closed 返回空数组。
 */
function listRunningWslDistros(options = {}) {
  if (Array.isArray(options.wslRunningDistros)) {
    const out = [];
    const seen = new Set();
    for (const item of options.wslRunningDistros) {
      const rawName = typeof item === 'string' ? item : item?.name;
      const name = typeof rawName === 'string' ? rawName.trim() : '';
      if (!name || IGNORED_WSL_DISTRO_RE.test(name)) continue;
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ name, state: 1, running: true, version: null, defaultUid: null });
    }
    return out;
  }
  if (Array.isArray(options.wslDistros)) {
    return listRegisteredWslDistros(options);
  }
  const platform = options.platform || process.platform;
  if (platform !== 'win32') return [];
  const spawnSyncFn = typeof options.spawnSync === 'function' ? options.spawnSync : spawnSync;
  try {
    const res = spawnSyncFn('wsl.exe', ['--list', '--running', '--quiet'], {
      timeout: 2500,
      windowsHide: true,
      env: { ...process.env, WSL_UTF8: '1' }
    });
    if (res.error || res.status !== 0 || !res.stdout) return [];
    return parseRunningWslOutput(res.stdout);
  } catch {
    return [];
  }
}

function listRegisteredWslDistros(options = {}) {
  if (Array.isArray(options.wslDistros)) {
    const out = [];
    const seen = new Set();
    for (const item of options.wslDistros) {
      const rawName = typeof item === 'string' ? item : item?.name;
      const name = typeof rawName === 'string' ? rawName.trim() : '';
      if (!name || IGNORED_WSL_DISTRO_RE.test(name)) continue;
      const state = typeof item === 'object' && item && item.state !== undefined ? Number(item.state) : null;
      if (state !== null && Number.isFinite(state) && state !== 1) continue;
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        name,
        state: Number.isFinite(state) ? state : null,
        version: typeof item === 'object' && item ? (item.version ?? null) : null,
        defaultUid: typeof item === 'object' && item ? (item.defaultUid ?? null) : null
      });
    }
    return out;
  }
  const platform = options.platform || process.platform;
  if (platform !== 'win32') return [];
  try {
    const res = spawnSync('reg.exe', ['query', WSL_LXSS_REG_KEY, '/s'], {
      encoding: 'utf8',
      timeout: 2500,
      windowsHide: true
    });
    if (res.error || res.status !== 0 || !res.stdout) return [];
    return parseLxssRegistryOutput(res.stdout);
  } catch {
    return [];
  }
}

function resolveWslDistroUncRoot(distroName, options = {}) {
  const fsApi = options.fs || fs;
  const name = typeof distroName === 'string' ? distroName.trim() : '';
  if (!name) return null;
  for (const prefix of ['\\\\wsl.localhost', '\\\\wsl$']) {
    const candidate = `${prefix}\\${name}`;
    try {
      if (fsApi.existsSync(path.win32.join(candidate, 'root')) || fsApi.existsSync(path.win32.join(candidate, 'home'))) {
        return candidate;
      }
    } catch { }
  }
  return null;
}

function collectGeminiDirsFromLinuxRoot(rootDir, options = {}) {
  const fsApi = options.fs || fs;
  const platform = options.platform || process.platform;
  const desktopDirs = [];
  const cliDirs = [];
  if (typeof rootDir !== 'string' || !rootDir.trim()) return { desktopDirs, cliDirs };
  const pathMod = (platform === 'win32' || rootDir.startsWith('\\\\')) ? path.win32 : path;

  const candidateHomes = [];
  const rootHome = pathMod.join(rootDir, 'root');
  try {
    if (fsApi.existsSync(rootHome)) candidateHomes.push(rootHome);
  } catch { }

  const homeParent = pathMod.join(rootDir, 'home');
  try {
    if (fsApi.existsSync(homeParent)) {
      for (const entry of fsApi.readdirSync(homeParent, { withFileTypes: true })) {
        const sub = pathMod.join(homeParent, entry.name);
        if (entry.isDirectory()) {
          candidateHomes.push(sub);
        } else if (entry.isSymbolicLink()) {
          try {
            if (fsApi.statSync(sub).isDirectory()) candidateHomes.push(sub);
          } catch { }
        }
      }
    }
  } catch { }

  const uniqueHomes = dedupeScanPaths(candidateHomes.map((h) => {
    try {
      return typeof fsApi.realpathSync === 'function' ? fsApi.realpathSync(h) : h;
    } catch {
      return h;
    }
  }), platform);

  for (const h of uniqueHomes) {
    const ag = pathMod.join(h, '.gemini', 'antigravity');
    const cli = pathMod.join(h, '.gemini', 'antigravity-cli');
    try {
      if (fsApi.existsSync(ag)) desktopDirs.push(ag);
    } catch { }
    try {
      if (fsApi.existsSync(cli)) cliDirs.push(cli);
    } catch { }
  }
  return {
    desktopDirs: dedupeScanPaths(desktopDirs, platform),
    cliDirs: dedupeScanPaths(cliDirs, platform)
  };
}

const WSL_DISCOVERY_CACHE_TTL_MS = 45000;
let wslDiscoveryCache = { scopeKey: '', at: 0, value: null };

function discoverWslGeminiDirs(options = {}) {
  const platform = options.platform || process.platform;
  if (options.includeWsl === false || process.env.AG_DISABLE_WSL_SCAN === '1') {
    return { distros: [], roots: [], desktopDirs: [], cliDirs: [], skippedRoots: [] };
  }
  const hasExplicitPrimary = Boolean(options.agDir || options.agCliDir || process.env.AG_DIR || process.env.AG_CLI_DIR);
  const allowAutoDistros = options.includeWsl === true ||
    (platform === 'win32' && !hasExplicitPrimary && process.env.AG_METER_TEST_MODE !== '1');

  const distros = allowAutoDistros ? listRunningWslDistros(options) : [];
  const discoveredRoots = [];
  const skippedRoots = [];
  for (const d of distros) {
    try {
      const uncRoot = resolveWslDistroUncRoot(d.name, options);
      if (uncRoot) discoveredRoots.push(uncRoot);
      else skippedRoots.push({ target: d.name, reason: 'unreachable' });
    } catch (e) {
      skippedRoots.push({ target: d.name, reason: e?.code || e?.message || 'error' });
    }
  }
  const explicitRoots = Array.isArray(options.wslRoots) ? options.wslRoots : [];
  const roots = dedupeScanPaths([...discoveredRoots, ...explicitRoots], platform);

  const desktopDirs = [];
  const cliDirs = [];
  for (const r of roots) {
    try {
      const found = collectGeminiDirsFromLinuxRoot(r, options);
      desktopDirs.push(...found.desktopDirs);
      cliDirs.push(...found.cliDirs);
    } catch (e) {
      skippedRoots.push({ target: r, reason: e?.code || e?.message || 'error' });
    }
  }
  return {
    distros: distros.map(d => d.name),
    roots,
    desktopDirs: dedupeScanPaths(desktopDirs, platform),
    cliDirs: dedupeScanPaths(cliDirs, platform),
    skippedRoots
  };
}

/**
 * 带超时保护与缓存的异步 WSL 目录发现：
 * - 对慢 UNC/休眠发行版施加有界超时（默认 1500ms），不阻塞主循环或拖慢 UI；
 * - 不执行任何写入或主动拉起未运行发行版，权限不足/不可达时记录 skippedRoots 并安全跳过。
 */
async function discoverWslGeminiDirsAsync(options = {}) {
  const platform = options.platform || process.platform;
  if (options.includeWsl === false || process.env.AG_DISABLE_WSL_SCAN === '1') {
    return { distros: [], roots: [], desktopDirs: [], cliDirs: [], skippedRoots: [] };
  }
  const hasCustomOverride = Boolean(options.fs || options.wslDistros || options.wslProbeFn || options.wslProbeTimeoutMs);
  loadPersistedPricingCatalog(options);
  const isRuntimeHostScan = !options.agDir && !options.fs && !options.hostFetcher && !process.env.NODE_TEST_CONTEXT;
  if (isRuntimeHostScan) {
    const cat = getDynamicPricingCatalog();
    const isCatalogStale = !cat.fetchedAtMs || (Date.now() - cat.fetchedAtMs) >= PRICING_CATALOG_TTL_MS;
    if (isCatalogStale && (Date.now() - _lastPricingAutoAttemptMs) >= PRICING_AUTO_RETRY_COOLDOWN_MS) {
      _lastPricingAutoAttemptMs = Date.now();
      void syncPricingCatalogAsync({ force: false }).catch(() => { });
    }
  }
  const scopeKey = getEffectiveScanScopeKey(options);
  if (!hasCustomOverride && !options.force && wslDiscoveryCache.value && wslDiscoveryCache.scopeKey === scopeKey && (Date.now() - wslDiscoveryCache.at) < WSL_DISCOVERY_CACHE_TTL_MS) {
    return wslDiscoveryCache.value;
  }

  const hasExplicitPrimary = Boolean(options.agDir || options.agCliDir || process.env.AG_DIR || process.env.AG_CLI_DIR);
  const allowAutoDistros = options.includeWsl === true ||
    (platform === 'win32' && !hasExplicitPrimary && process.env.AG_METER_TEST_MODE !== '1');

  const distros = allowAutoDistros ? listRunningWslDistros(options) : [];
  const timeoutMs = Number.isFinite(Number(options.wslProbeTimeoutMs)) && Number(options.wslProbeTimeoutMs) > 0
    ? Number(options.wslProbeTimeoutMs)
    : 1500;
  const fsPromises = options.fs?.promises || fs.promises;
  const pathMod = platform === 'win32' ? path.win32 : path;

  const runWithBoundedTimeout = async (promiseFactory, targetLabel) => {
    let timer = null;
    try {
      const timeoutPromise = new Promise((_, reject) => {
        timer = setTimeout(() => {
          const err = new Error(`WSL 探测超时 (${timeoutMs}ms): ${targetLabel}`);
          err.code = 'ETIMEDOUT';
          reject(err);
        }, timeoutMs);
        if (typeof timer.unref === 'function') timer.unref();
      });
      return await Promise.race([promiseFactory(), timeoutPromise]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  const probeDistroAsync = async (d) => {
    if (typeof options.wslProbeFn === 'function') {
      return await runWithBoundedTimeout(() => Promise.resolve(options.wslProbeFn(d)), d.name);
    }
    if (options.fs && !options.fs.promises) {
      return resolveWslDistroUncRoot(d.name, options);
    }
    return await runWithBoundedTimeout(async () => {
      for (const prefix of ['\\\\wsl.localhost', '\\\\wsl$']) {
        const candidate = `${prefix}\\${d.name}`;
        for (const sub of ['root', 'home']) {
          try {
            await fsPromises.access(pathMod.join(candidate, sub));
            return candidate;
          } catch { }
        }
      }
      return null;
    }, d.name);
  };

  const discoveredRoots = [];
  const skippedRoots = [];
  const probeResults = await Promise.all(distros.map(async (d) => {
    try {
      const root = await probeDistroAsync(d);
      return { name: d.name, root, error: null };
    } catch (e) {
      return { name: d.name, root: null, error: e };
    }
  }));

  for (const r of probeResults) {
    if (r.error) {
      skippedRoots.push({ target: r.name, reason: r.error.code === 'ETIMEDOUT' ? 'timeout' : (r.error.code || r.error.message || 'error') });
    } else if (r.root) {
      discoveredRoots.push(r.root);
    } else {
      skippedRoots.push({ target: r.name, reason: 'unreachable' });
    }
  }

  const explicitRoots = Array.isArray(options.wslRoots) ? options.wslRoots : [];
  const roots = dedupeScanPaths([...discoveredRoots, ...explicitRoots], platform);

  const desktopDirs = [];
  const cliDirs = [];
  for (const r of roots) {
    try {
      const found = await runWithBoundedTimeout(
        () => Promise.resolve(collectGeminiDirsFromLinuxRoot(r, options)),
        r
      );
      desktopDirs.push(...found.desktopDirs);
      cliDirs.push(...found.cliDirs);
    } catch (e) {
      skippedRoots.push({ target: r, reason: e?.code === 'ETIMEDOUT' ? 'timeout' : (e?.code || e?.message || 'error') });
    }
  }

  const result = {
    distros: distros.map(d => d.name),
    roots,
    desktopDirs: dedupeScanPaths(desktopDirs, platform),
    cliDirs: dedupeScanPaths(cliDirs, platform),
    skippedRoots
  };
  if (!hasCustomOverride) {
    wslDiscoveryCache = { scopeKey, at: Date.now(), value: result };
  }
  return result;
}

function resolvePrimaryGeminiDirs(options = {}) {
  const home = process.env.USERPROFILE || os.homedir();
  const explicitAg = options.agDir || process.env.AG_DIR || null;
  const agDir = explicitAg || path.join(home, '.gemini', 'antigravity');
  const agCliDir = options.agCliDir || process.env.AG_CLI_DIR || (
    explicitAg
      ? path.join(path.dirname(path.resolve(explicitAg)), 'antigravity-cli')
      : path.join(home, '.gemini', 'antigravity-cli')
  );
  return { home, agDir, agCliDir };
}

function getEffectiveScanScopeKey(options = {}) {
  const resolved = resolvePrimaryGeminiDirs(options);
  const agDir = path.resolve(resolved.agDir);
  const agCliDir = path.resolve(resolved.agCliDir);
  const extraDesk = dedupeScanPaths(Array.isArray(options.extraAgDirs) ? options.extraAgDirs : []);
  const extraCli = dedupeScanPaths(Array.isArray(options.extraAgCliDirs) ? options.extraAgCliDirs : []);
  const wslRoots = dedupeScanPaths(Array.isArray(options.wslRoots) ? options.wslRoots : []);
  const wslFlag = options.includeWsl === false || process.env.AG_DISABLE_WSL_SCAN === '1'
    ? 'wsl=0'
    : (options.includeWsl === true ? 'wsl=1' : 'wsl=auto');
  const originTag = options.origin ? `origin=${normalizeLoopbackOrigin(options.origin) || String(options.origin).trim()}` : '';
  const parts = [agDir, agCliDir, wslFlag, ...(originTag ? [originTag] : []), ...extraDesk, ...extraCli, ...wslRoots];
  return process.platform === 'win32'
    ? parts.map(p => p.toLowerCase()).join('|')
    : parts.join('|');
}

function isFsMonkeyPatched() {
  return fs.readFileSync !== origFsMethods.readFileSync ||
    fs.writeFileSync !== origFsMethods.writeFileSync ||
    fs.copyFileSync !== origFsMethods.copyFileSync ||
    fs.renameSync !== origFsMethods.renameSync ||
    fs.readdirSync !== origFsMethods.readdirSync ||
    fs.statSync !== origFsMethods.statSync ||
    fs.existsSync !== origFsMethods.existsSync;
}

function captureCollectorEnvSnapshot() {
  const snap = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (typeof v === 'string') snap[k] = v;
  }
  return snap;
}

function cloneCollectorOptionsForWorker(options = {}) {
  const out = {};
  if (!options || typeof options !== 'object') return out;
  for (const [k, v] of Object.entries(options)) {
    if (k === '_inWorker' || k === 'fs' || k === 'hostFetcher') continue;
    if (typeof v === 'function' || typeof v === 'symbol' || v === undefined) continue;
    out[k] = v;
  }
  return out;
}

function canUseHistoryWorker(options = {}) {
  if (!isMainThread || typeof Worker !== 'function') return false;
  if (historyWorkerDisabled || options.useWorker === false || options._inWorker) return false;
  if (options.fs || options.hostFetcher) return false;
  if (Date.now !== origDateNow || isFsMonkeyPatched()) return false;
  return true;
}

let historyWorkerDisabled = false;
let historyWorkerConsecutiveErrors = 0;
let historyWorkerInstance = null;
let historyWorkerScriptPath = __filename;
let historyWorkerIdleTimer = null;
let historyWorkerReqId = 1;
const historyWorkerPending = new Map();
const HISTORY_WORKER_IDLE_MS = 5000;
const DEFAULT_HISTORY_WORKER_TIMEOUT_MS = 45000;

function clearAllHistoryWorkerPending(targetWorker = null, errReason = null) {
  for (const [id, entry] of historyWorkerPending.entries()) {
    if (targetWorker && entry.worker !== targetWorker) continue;
    historyWorkerPending.delete(id);
    if (entry.timer) clearTimeout(entry.timer);
    entry.resolve(errReason ? { _workerHandled: false, error: errReason } : null);
  }
}

function scheduleHistoryWorkerIdleCleanup() {
  if (historyWorkerIdleTimer) {
    clearTimeout(historyWorkerIdleTimer);
    historyWorkerIdleTimer = null;
  }
  if (!historyWorkerInstance || historyWorkerPending.size > 0) return;
  const idleMs = process.env.NODE_TEST_CONTEXT ? 120 : HISTORY_WORKER_IDLE_MS;
  historyWorkerIdleTimer = setTimeout(() => {
    historyWorkerIdleTimer = null;
    if (historyWorkerInstance && historyWorkerPending.size === 0) {
      const w = historyWorkerInstance;
      historyWorkerInstance = null;
      try { w.terminate(); } catch { }
    }
  }, idleMs);
  if (typeof historyWorkerIdleTimer.unref === 'function') historyWorkerIdleTimer.unref();
}

function getOrStartHistoryWorker(workerEntry = __filename) {
  const targetScript = workerEntry || __filename;
  if (historyWorkerInstance && historyWorkerScriptPath === targetScript) return historyWorkerInstance;
  if (historyWorkerInstance && historyWorkerScriptPath !== targetScript) {
    const oldW = historyWorkerInstance;
    historyWorkerInstance = null;
    clearAllHistoryWorkerPending(oldW, 'worker_replaced');
    try { oldW.terminate(); } catch { }
  }
  historyWorkerScriptPath = targetScript;
  const w = new Worker(targetScript, {
    workerData: { agCollectorHistoryWorker: true }
  });
  w.on('message', (msg) => {
    if (!msg || !msg.id) return;
    const entry = historyWorkerPending.get(msg.id);
    if (!entry) return;
    historyWorkerPending.delete(msg.id);
    if (entry.timer) clearTimeout(entry.timer);
    historyWorkerConsecutiveErrors = 0;
    if (historyWorkerPending.size === 0) {
      try { w.unref(); } catch { }
    }
    scheduleHistoryWorkerIdleCleanup();
    if (msg.ok) entry.resolve({ _workerHandled: true, result: msg.result });
    else entry.resolve({ _workerHandled: false, error: msg.error || 'Worker 执行失败' });
  });
  w.on('error', (err) => {
    historyWorkerConsecutiveErrors++;
    if (historyWorkerConsecutiveErrors >= 3) {
      historyWorkerDisabled = true;
    }
    if (historyWorkerInstance === w) historyWorkerInstance = null;
    clearAllHistoryWorkerPending(w, err?.message || 'worker_error');
    try { w.terminate(); } catch { }
  });
  w.on('exit', (code) => {
    if (code !== 0) {
      let hadPending = false;
      for (const entry of historyWorkerPending.values()) {
        if (entry.worker === w) { hadPending = true; break; }
      }
      if (hadPending) {
        historyWorkerConsecutiveErrors++;
        if (historyWorkerConsecutiveErrors >= 3) {
          historyWorkerDisabled = true;
        }
      }
    }
    if (historyWorkerInstance === w) historyWorkerInstance = null;
    clearAllHistoryWorkerPending(w, code !== 0 ? `worker_exit_${code}` : null);
  });
  // Node.js v24 注册 message 监听会隐式 ref 底层 MessagePort，必须在全部监听绑定之后再 unref
  try { w.unref(); } catch { }
  historyWorkerInstance = w;
  return w;
}

let recordCallsAsyncQueue = Promise.resolve();

function invalidateHostLedgerAndHistoryCaches() {
  ledgerCacheByPath.clear();
  cachedTokenHistory = null;
  cachedTokenHistoryAt = 0;
  cachedTokenHistoryDiskSig = '';
  cachedTokenHistoryBaseSig = '';
  cachedTokenHistoryTranscriptSigs = null;
}

/**
 * 异步入账模型调用记录（优先交由后台 Worker 线程执行大账本读写与合并，保持串行无竞态并不阻塞主进程事件循环）
 * @param {Array<object>} newCalls
 * @param {object|string} options
 */
async function recordModelCallsAsync(newCalls = [], options = {}) {
  if (!Array.isArray(newCalls) || !newCalls.length) return { ok: true, changed: false };
  const optsObj = typeof options === 'string' ? { agDir: options } : (options && typeof options === 'object' ? options : {});
  const task = recordCallsAsyncQueue.then(async () => {
    if (canUseHistoryWorker(optsObj)) {
      const workerResp = await runHistoryWorkerTask({
        newCalls,
        options: cloneCollectorOptionsForWorker(optsObj)
      }, 'recordModelCalls', optsObj);
      if (workerResp && workerResp._workerHandled) {
        const res = workerResp.result;
        if (res && res.changed) {
          invalidateHostLedgerAndHistoryCaches();
        }
        return res;
      }
    }
    const res = await recordModelCallsLockedAsync(newCalls, optsObj);
    if (res && res.changed) {
      invalidateHostLedgerAndHistoryCaches();
    }
    return res;
  });
  recordCallsAsyncQueue = task.catch(() => { });
  return task;
}

function resolveHistorySubprocessNodeExec() {
  const isAsarScript = String(__filename || '').toLowerCase().includes('.asar');
  const isElectron = Boolean(process.versions && process.versions.electron);
  if (isAsarScript && isElectron && process.execPath && origFsMethods.existsSync(process.execPath)) {
    return { execPath: process.execPath, useElectronAsNode: true };
  }
  try {
    const resolved = typeof resolveNodeRuntime === 'function' ? resolveNodeRuntime() : null;
    const nodeBin = typeof resolved === 'string'
      ? resolved
      : (resolved?.runtime || resolved?.nodePath || resolved?.path || '');
    if (nodeBin && origFsMethods.existsSync(nodeBin)) {
      return { execPath: nodeBin, useElectronAsNode: false };
    }
  } catch { }
  if (process.execPath && origFsMethods.existsSync(process.execPath)) {
    return { execPath: process.execPath, useElectronAsNode: isElectron };
  }
  return null;
}

/**
 * 在短生命周期独立子进程中执行大账本与历史聚合，彻底将重算堆峰值与宿主主进程 WorkingSet 隔离。
 */
async function runHistorySubprocessTask(payload, cmd = 'collectTokenHistory', taskOptions = {}) {
  if (cmd !== 'collectTokenHistory') return null;
  if (taskOptions && taskOptions._historyWorkerScript) return null;
  const execInfo = resolveHistorySubprocessNodeExec();
  if (!execInfo) return null;

  const tmpDir = os.tmpdir();
  const token = `${process.pid}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  const reqFile = path.join(tmpDir, `ag-hist-req-${token}.json`);
  const resFile = path.join(tmpDir, `ag-hist-res-${token}.json`);
  const metaFile = path.join(tmpDir, `ag-hist-meta-${token}.json`);
  const timeoutMs = Number.isFinite(Number(taskOptions?.workerTimeoutMs)) && Number(taskOptions.workerTimeoutMs) > 0
    ? Number(taskOptions.workerTimeoutMs)
    : DEFAULT_HISTORY_WORKER_TIMEOUT_MS;

  const cleanupTmp = () => {
    for (const f of [reqFile, resFile, metaFile]) {
      try { if (origFsMethods.existsSync(f)) fs.unlinkSync(f); } catch { }
    }
  };

  try {
    fs.writeFileSync(reqFile, JSON.stringify({
      cmd,
      payload,
      env: captureCollectorEnvSnapshot(),
      knownRevision: typeof taskOptions?.knownRevision === 'string' ? taskOptions.knownRevision : null,
      knownAccountKey: typeof taskOptions?.knownAccountKey === 'string' ? taskOptions.knownAccountKey : null
    }), 'utf8');

    const childEnv = {
      ...process.env,
      AG_COLLECTOR_HISTORY_SUBPROC: '1',
      AG_HIST_REQ_FILE: reqFile,
      AG_HIST_RES_FILE: resFile,
      AG_HIST_META_FILE: metaFile,
      NODE_NO_WARNINGS: '1',
      ...(execInfo.useElectronAsNode ? { ELECTRON_RUN_AS_NODE: '1' } : {})
    };
    delete childEnv.NODE_TEST_CONTEXT;

    const exitCode = await new Promise((resolve) => {
      let settled = false;
      let child = null;
      const done = (code) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        resolve(code);
      };
      const timer = setTimeout(() => {
        try { child?.kill?.(); } catch { }
        done(-1);
      }, timeoutMs);
      if (typeof timer.unref === 'function') timer.unref();
      try {
        child = spawn(execInfo.execPath, [__filename], {
          stdio: ['ignore', 'ignore', 'ignore'],
          env: childEnv,
          windowsHide: true
        });
        child.once('error', () => done(-2));
        child.once('exit', (code) => done(code == null ? -3 : code));
      } catch {
        done(-4);
      }
    });

    if (exitCode !== 0) {
      cleanupTmp();
      return null;
    }
    if (origFsMethods.existsSync(metaFile)) {
      const meta = JSON.parse(origFsMethods.readFileSync(metaFile, 'utf8'));
      if (meta && meta.ok === true) {
        if (meta.unchangedByRevision === true) {
          cleanupTmp();
          return {
            _workerHandled: true,
            _unchangedByRevision: true,
            result: {
              out: null,
              revision: meta.revision || null,
              archiveSig: meta.archiveSig || null,
              accountKey: meta.accountKey || null
            }
          };
        }
        if (origFsMethods.existsSync(resFile)) {
          const parsedRes = JSON.parse(origFsMethods.readFileSync(resFile, 'utf8'));
          cleanupTmp();
          if (parsedRes && parsedRes.out) {
            return { _workerHandled: true, result: parsedRes };
          }
        }
      }
    }
    cleanupTmp();
    return null;
  } catch {
    cleanupTmp();
    return null;
  }
}

async function runHistoryWorkerTask(payload, cmd = 'collectTokenHistory', taskOptions = {}) {
  try {
    if (historyWorkerIdleTimer) {
      clearTimeout(historyWorkerIdleTimer);
      historyWorkerIdleTimer = null;
    }
    const workerEntry = (taskOptions && taskOptions._historyWorkerScript) || __filename;
    const timeoutMs = Number.isFinite(Number(taskOptions?.workerTimeoutMs)) && Number(taskOptions.workerTimeoutMs) > 0
      ? Number(taskOptions.workerTimeoutMs)
      : DEFAULT_HISTORY_WORKER_TIMEOUT_MS;
    const w = getOrStartHistoryWorker(workerEntry);
    const id = historyWorkerReqId++;
    return await new Promise((resolve) => {
      const entry = { resolve, timer: null, worker: w };
      entry.timer = setTimeout(() => {
        if (!historyWorkerPending.has(id)) return;
        historyWorkerPending.delete(id);
        if (historyWorkerInstance === w) historyWorkerInstance = null;
        clearAllHistoryWorkerPending(w, `Worker 任务超时 (${timeoutMs}ms)`);
        try { w.terminate(); } catch { }
        resolve({ _workerHandled: false, error: `Worker 任务超时 (${timeoutMs}ms)`, timedOut: true });
      }, timeoutMs);
      if (typeof entry.timer.unref === 'function') entry.timer.unref();
      historyWorkerPending.set(id, entry);
      try {
        try { w.ref(); } catch { }
        w.postMessage({ id, cmd, payload, env: captureCollectorEnvSnapshot() });
      } catch {
        historyWorkerPending.delete(id);
        if (historyWorkerPending.size === 0) {
          try { w.unref(); } catch { }
        }
        if (entry.timer) clearTimeout(entry.timer);
        resolve(null);
      }
    });
  } catch {
    return null;
  }
}

let cachedNodeDatabaseSync;

function getNodeDatabaseSync() {
  if (cachedNodeDatabaseSync !== undefined) return cachedNodeDatabaseSync;
  try {
    cachedNodeDatabaseSync = require('node:sqlite').DatabaseSync || null;
  } catch {
    cachedNodeDatabaseSync = null;
  }
  return cachedNodeDatabaseSync;
}

function buildSqliteUriWithQuery(dbPath, query) {
  const normalized = String(dbPath || '').replace(/\\/g, '/');
  const encoded = encodeURI(normalized).replace(/#/g, '%23').replace(/\?/g, '%3F');
  if (encoded.startsWith('//')) {
    return `file://${encoded}?${query}`;
  }
  return `file:///${encoded.replace(/^\/+/, '')}?${query}`;
}

/**
 * 构建 SQLite 只读 immutable URI，兼容 Windows 盘符、UNC (\\wsl.localhost\...) 与 POSIX 路径。
 * 必须显式使用 file:////wsl.localhost/...?immutable=1，否则 9P 共享目录会报 database is locked。
 * @param {string} dbPath
 * @returns {string}
 */
function buildSqliteImmutableUri(dbPath) {
  return buildSqliteUriWithQuery(dbPath, 'immutable=1');
}

function buildSqliteModeRoUri(dbPath) {
  return buildSqliteUriWithQuery(dbPath, 'mode=ro');
}

const WORKSPACE_SKIP_SEGMENTS = new Set([
  '', '.', '..', 'users', 'home', 'windows', 'program files', 'program files (x86)',
  'appdata', 'local', 'roaming', 'temp', 'tmp', '.gemini', 'antigravity', 'brain',
  'conversations', 'scratch', 'system_generated', '.system_generated', 'logs', 'steps',
  'messages', 'subagents', 'tasks', 'skills', 'config', 'builtin', 'cache', 'downloads',
  'documents', 'desktop', 'c:', 'd:', 'e:', 'f:', 'g:'
]);

const WORKSPACE_CODE_SUBDIRS = new Set([
  'src', 'renderer', 'lib', 'app', 'packages', 'test', 'tests', '__tests__', 'spec',
  'scripts', 'docs', 'dist', 'build', 'out', 'public', 'assets', 'components', 'pages',
  'utils', 'helpers', 'modules', 'i18n', 'styles', 'server', 'client', 'api', 'bin', 'config'
]);

/**
 * 从 URI 数组、单条 file:/// URI 或本地路径中提取真实项目名称（workspaceTag）。
 */
function extractWorkspaceTagFromRaw(rawVal) {
  if (!rawVal) return '';
  let candidates = [];
  if (Array.isArray(rawVal)) {
    candidates = rawVal;
  } else if (typeof rawVal === 'string') {
    const trimmed = rawVal.trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) candidates = parsed;
      } catch {
        candidates = [trimmed];
      }
    } else {
      candidates = [trimmed];
    }
  } else if (typeof rawVal === 'object') {
    const u = rawVal.workspaceFolderAbsoluteUri || rawVal.gitRootAbsoluteUri || rawVal.path || rawVal.uri || '';
    if (u) candidates = [u];
  }

  for (const item of candidates) {
    if (typeof item !== 'string' || !item.trim()) continue;
    let s = item.trim().replace(/[?#].*$/, '');
    if (/^(?:file|vscode-remote):\/\//i.test(s)) {
      s = s.replace(/^file:\/\/\//i, '').replace(/^vscode-remote:\/\/[^/]+\//i, '');
      try { s = decodeURIComponent(s); } catch { }
    }
    s = s.replace(/\\/g, '/').replace(/\/+$/, '');
    const parts = s.split('/').filter(Boolean);
    for (let i = parts.length - 1; i >= 0; i--) {
      const seg = parts[i].trim();
      const low = seg.toLowerCase();
      if (!seg || /^[a-z]:$/i.test(seg) || WORKSPACE_SKIP_SEGMENTS.has(low)) continue;
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seg)) continue;
      return seg;
    }
  }
  return '';
}

/**
 * 从工具调用文件路径回推项目根目录名称（避开 src/scripts 等内部子目录与系统临时目录）。
 */
function inferWorkspaceTagFromFilePath(filePath) {
  if (typeof filePath !== 'string' || !filePath.trim()) return '';
  let s = filePath.trim().replace(/[?#].*$/, '');
  if (/^file:\/\//i.test(s)) {
    s = s.replace(/^file:\/\/\//i, '');
    try { s = decodeURIComponent(s); } catch { }
  }
  s = s.replace(/\\/g, '/').replace(/\/+$/, '');
  if (/\/(?:\.gemini|appdata|windows|temp|tmp)\//i.test(`/${s}/`)) return '';
  const parts = s.split('/').filter(Boolean);
  if (parts.length < 2) return '';
  // 去掉文件名
  const dirs = /\.[a-z0-9]{1,8}$/i.test(parts[parts.length - 1]) ? parts.slice(0, -1) : parts.slice();
  while (dirs.length > 1 && WORKSPACE_CODE_SUBDIRS.has(dirs[dirs.length - 1].toLowerCase())) {
    dirs.pop();
  }
  for (let i = dirs.length - 1; i >= 0; i--) {
    const seg = dirs[i].trim();
    const low = seg.toLowerCase();
    if (!seg || /^[a-z]:$/i.test(seg) || WORKSPACE_SKIP_SEGMENTS.has(low)) continue;
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seg)) continue;
    return seg;
  }
  return '';
}

const conversationSummariesDbCache = new Map();
const annotationsPbtxtCache = new Map();

/**
 * 解析 Antigravity annotations/<conversation_id>.pbtxt 中的 archived 标记。
 * 先剥离双引号字符串字面量，防止标题正文含 archived:true 导致误判。
 */
function parseAnnotationPbtxtArchived(rawText) {
  if (typeof rawText !== 'string' || !rawText) return null;
  const stripped = rawText.replace(/"(?:\\.|[^"\\])*"/g, '""');
  const m = stripped.match(/(?:^|[\s\r\n])archived\s*:\s*(true|false)\b/i);
  if (!m) return null;
  return m[1].toLowerCase() === 'true';
}

/**
 * 只读扫描 candidateDirs 下的 annotations/*.pbtxt，返回按小写 conversation_id 索引的归档态映射。
 */
function loadAnnotationsArchivedIndex(candidateDirs = [], options = {}) {
  const archivedMap = new Map();
  const fsApi = options.fs || fs;
  const annDirs = [];
  const seenDirs = new Set();
  const addAnnDir = (dirPath) => {
    if (!dirPath || typeof dirPath !== 'string') return;
    const resolved = path.resolve(dirPath);
    const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    if (seenDirs.has(key)) return;
    seenDirs.add(key);
    annDirs.push(resolved);
  };
  if (options.summariesDbPath) {
    addAnnDir(path.join(path.dirname(path.resolve(options.summariesDbPath)), 'annotations'));
  }
  for (const dir of Array.isArray(candidateDirs) ? candidateDirs : []) {
    if (!dir) continue;
    addAnnDir(path.join(dir, 'annotations'));
  }

  for (const annDir of annDirs) {
    try {
      if (!fsApi.existsSync(annDir)) continue;
      const entries = fsApi.readdirSync(annDir);
      for (const name of entries) {
        if (!name || !name.toLowerCase().endsWith('.pbtxt')) continue;
        const cidLower = name.slice(0, -6).trim().toLowerCase();
        if (!cidLower || archivedMap.has(cidLower)) continue;
        const fullPath = path.join(annDir, name);
        try {
          const st = fsApi.statSync(fullPath);
          if (!st || !st.isFile() || st.size > 256 * 1024) continue;
          const sig = `${st.size}:${st.mtimeMs}`;
          const cached = !options.fs ? annotationsPbtxtCache.get(fullPath) : null;
          let archivedVal;
          if (cached && cached.sig === sig) {
            archivedVal = cached.archived;
          } else {
            const text = fsApi.readFileSync(fullPath, 'utf8');
            archivedVal = parseAnnotationPbtxtArchived(text);
            if (!options.fs) {
              setBoundedMap(annotationsPbtxtCache, fullPath, { sig, archived: archivedVal }, MAX_ANNOTATIONS_PBTXT_CACHE_ENTRIES);
            }
          }
          if (archivedVal !== null) {
            archivedMap.set(cidLower, archivedVal);
          }
        } catch { }
      }
    } catch { }
  }
  return archivedMap;
}

/**
 * 只读加载宿主 conversation_summaries.db 与同级 annotations/*.pbtxt，返回按 conversation_id(lowercase) 索引的真实标题、项目与归档映射。
 */
function loadConversationSummariesIndex(candidateDirs = [], options = {}) {
  const result = new Map();
  const annArchivedMap = loadAnnotationsArchivedIndex(candidateDirs, options);

  if (!options.fs && !isFsMonkeyPatched()) {
    const DatabaseSync = getNodeDatabaseSync();
    if (DatabaseSync) {
      const dbPaths = [];
      const seenPaths = new Set();
      const addDb = (p) => {
        if (!p || typeof p !== 'string') return;
        const resolved = path.resolve(p);
        const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
        if (seenPaths.has(key)) return;
        seenPaths.add(key);
        dbPaths.push(resolved);
      };
      if (options.summariesDbPath) addDb(options.summariesDbPath);
      for (const dir of Array.isArray(candidateDirs) ? candidateDirs : []) {
        if (!dir) continue;
        addDb(path.join(dir, 'conversation_summaries.db'));
      }

      for (const dbPath of dbPaths) {
        try {
          if (!fs.existsSync(dbPath)) continue;
          const st = fs.statSync(dbPath);
          const sig = `${st.size}:${st.mtimeMs}`;
          const cached = conversationSummariesDbCache.get(dbPath);
          let rowsMap = null;
          if (cached && cached.sig === sig && cached.map instanceof Map) {
            rowsMap = cached.map;
          } else {
            rowsMap = new Map();
            let db = null;
            try {
              db = new DatabaseSync(dbPath, { readOnly: true });
              const rows = db.prepare(
                'SELECT conversation_id, title, preview, workspace_uris, project_id, step_count, status, killed FROM conversation_summaries'
              ).all();
              for (const r of rows) {
                const cidLower = String(r?.conversation_id || '').trim().toLowerCase();
                if (!cidLower) continue;
                const wsTag = extractWorkspaceTagFromRaw(r?.workspace_uris || '');
                const cleanTitle = typeof r?.title === 'string' ? sanitizeTurnPreviewText(r.title, 80) : '';
                const cleanPreview = typeof r?.preview === 'string' ? sanitizeTurnPreviewText(r.preview, 120) : '';
                rowsMap.set(cidLower, {
                  title: cleanTitle,
                  preview: cleanPreview,
                  workspaceTag: wsTag,
                  workspaceUris: String(r?.workspace_uris || ''),
                  projectId: String(r?.project_id || ''),
                  stepCount: Number(r?.step_count || 0),
                  status: String(r?.status || ''),
                  archived: Boolean(r?.killed)
                });
              }
              setBoundedMap(conversationSummariesDbCache, dbPath, { sig, map: rowsMap }, MAX_CONVERSATION_SUMMARIES_DB_CACHE_ENTRIES);
            } finally {
              try { db?.close?.(); } catch { }
            }
          }
          for (const [k, v] of rowsMap.entries()) {
            if (!result.has(k)) {
              const annArchived = annArchivedMap.get(k);
              result.set(k, annArchived === true ? { ...v, archived: true } : v);
            }
          }
        } catch { }
      }
    }
  }

  for (const [cidLower, isArchived] of annArchivedMap.entries()) {
    if (!isArchived || !result.has(cidLower)) continue;
    const existing = result.get(cidLower);
    if (!existing.archived) result.set(cidLower, { ...existing, archived: true });
  }
  Object.defineProperty(result, '_annArchivedMap', { value: annArchivedMap, configurable: true });
  return result;
}

const MAX_BILLING_TRANSCRIPT_TITLE_CACHE_ENTRIES = 2000;
const billingTranscriptTitleCache = new Map();

/**
 * 将单个工具名称归入计费中心工具活动四大类：
 * 0 = 文件与代码，1 = 终端与命令，2 = 内置浏览器，3 = MCP 与技能。
 */
function classifyBillingToolBucket(rawName) {
  const tn = String(rawName || '').trim();
  if (!tn) return -1;
  if (/browser|playwright|puppeteer|devtools|navigate_page|screenshot|click_element|read_browser|open_browser/i.test(tn)) return 2;
  if (COMMAND_TOOL_NAMES.has(tn) || /command|terminal|shell|exec|powershell|bash|pwsh/i.test(tn)) return 1;
  if (/^mcp|mcp_|__|skill|call_mcp|read_resource|list_resources|use_skill/i.test(tn)) return 3;
  return 0;
}

/**
 * 从单条请求对象直接提取四类工具计数（兼容 c.toolNames / c.tools / c.toolCalls）。
 */
function extractDirectCallToolBuckets(c) {
  const out = [0, 0, 0, 0];
  if (!c || typeof c !== 'object') return out;
  const addName = (name) => {
    const idx = classifyBillingToolBucket(name);
    if (idx >= 0) out[idx] += 1;
  };
  if (Array.isArray(c.toolNames)) {
    for (const rawName of c.toolNames) addName(rawName);
  }
  if (Array.isArray(c.tools)) {
    if (c.tools.length === 4 && c.tools.every(v => typeof v === 'number' && Number.isFinite(v))) {
      for (let i = 0; i < 4; i++) out[i] += Math.max(0, Math.round(c.tools[i]));
    } else {
      for (const item of c.tools) {
        addName(typeof item === 'string' ? item : (item?.name || item?.toolName || ''));
      }
    }
  }
  if (Array.isArray(c.toolCalls)) {
    for (const tc of c.toolCalls) {
      addName(typeof tc === 'string' ? tc : (tc?.name || tc?.toolName || tc?.function?.name || ''));
    }
  }
  return out;
}

/**
 * 将四类工具计数确定性、零舍入误差地分摊并累加到 usageBilling.calls 的指定调用下标列表上。
 */
function distributeToolBucketsToCallIndices(callsArr, indices, buckets) {
  if (!Array.isArray(callsArr) || !Array.isArray(indices) || !indices.length || !Array.isArray(buckets)) return;
  if (!buckets.some(v => Number(v) > 0)) return;
  const n = indices.length;
  for (let b = 0; b < 4; b++) {
    const total = Math.max(0, Math.round(Number(buckets[b]) || 0));
    if (total <= 0) continue;
    const base = Math.floor(total / n);
    const rem = total % n;
    for (let i = 0; i < n; i++) {
      const addVal = base + (i < rem ? 1 : 0);
      if (addVal <= 0) continue;
      const row = callsArr[indices[i]];
      if (!Array.isArray(row)) continue;
      if (!Array.isArray(row[13])) row[13] = [0, 0, 0, 0];
      row[13][b] = (Number(row[13][b]) || 0) + addVal;
    }
  }
}

/**
 * 清洗会话标题：优先剥离 <USER_REQUEST> 标签与系统注入包装，保留用户真实首行语义并按码点截取至 maxLen 字。
 */
function extractCleanBillingTitle(raw, maxLen = 48) {
  if (typeof raw !== 'string') return '';
  let text = raw;
  const userReqMatch = text.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/i);
  if (userReqMatch) text = userReqMatch[1];
  text = text
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, ' ')
    .replace(/<SYSTEM_MESSAGE>[\s\S]*?<\/SYSTEM_MESSAGE>/gi, ' ')
    .replace(/<\/?[A-Z_]{3,}>/g, ' ')
    .replace(/@\[(?:plugin|skill|file|folder):[^\]]*\]/gi, ' ');
  const lines = text.split(/\r?\n/);
  let chosen = '';
  for (const rawLine of lines) {
    let ln = rawLine
      .replace(/^\s*(?:#+\s*|>\s*|[-*•]\s*)+/, '')
      .replace(/[\u0000-\u001F\u007F]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!ln) continue;
    if (/^(?:the following is a|the following system message|\[agy-fast startup snapshot\]|\[进度轻推\]|workspace:|git:|layout\s*\()/i.test(ln)) continue;
    chosen = ln;
    break;
  }
  if (!chosen) return '';
  const chars = Array.from(chosen);
  return chars.length > maxLen ? chars.slice(0, maxLen).join('').trim() : chosen;
}

/**
 * 按需缓存读取本地 transcript.jsonl 前 64KB，提取首条 <USER_REQUEST>（或首条用户输入 / 子代理指令）首行干净文本（限 48 字）。
 */
function readFirstUserTitleFromTranscriptCached(filePath, fsImpl = fs) {
  if (!filePath || typeof filePath !== 'string') return '';
  const useCustomFs = fsImpl !== fs || isFsMonkeyPatched();
  let st = null;
  try {
    st = fsImpl.statSync(filePath);
  } catch {
    return '';
  }
  if (!st || !st.isFile() || !(st.size > 0)) return '';
  const sig = `${st.size}:${Math.trunc(st.mtimeMs || 0)}`;
  if (!useCustomFs) {
    const cached = billingTranscriptTitleCache.get(filePath);
    if (cached && cached.sig === sig) {
      billingTranscriptTitleCache.delete(filePath);
      billingTranscriptTitleCache.set(filePath, cached);
      return cached.title;
    }
  }
  let headText = '';
  try {
    if (useCustomFs) {
      headText = String(fsImpl.readFileSync(filePath, 'utf8') || '').slice(0, 65536);
    } else {
      const readLen = Math.min(st.size, 65536);
      const buf = Buffer.allocUnsafe(readLen);
      const fd = fs.openSync(filePath, 'r');
      try {
        const actual = fs.readSync(fd, buf, 0, readLen, 0);
        headText = buf.toString('utf8', 0, actual);
      } finally {
        fs.closeSync(fd);
      }
    }
  } catch {
    return '';
  }
  let resolved = '';
  const lines = headText.split(/\r?\n/);
  // 1) 优先找包含 <USER_REQUEST> 或 USER_INPUT 的首条真实用户消息
  for (const ln of lines) {
    if (!ln || !ln.trim()) continue;
    try {
      const obj = JSON.parse(ln);
      if (!obj || typeof obj !== 'object') continue;
      const content = typeof obj.content === 'string' ? obj.content : (typeof obj.text === 'string' ? obj.text : '');
      if (content && /<USER_REQUEST>/i.test(content)) {
        const clean = extractCleanBillingTitle(content, 48);
        if (clean) { resolved = clean; break; }
      }
      if ((obj.type === 'USER_INPUT' || obj.type === 'user' || obj.role === 'user') && obj.source !== 'SYSTEM_SDK') {
        const clean = extractCleanBillingTitle(content, 48);
        if (clean) { resolved = clean; break; }
      }
    } catch {
      const m = ln.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/i);
      if (m) {
        const clean = extractCleanBillingTitle(m[1], 48);
        if (clean) { resolved = clean; break; }
      }
    }
  }
  // 2) 若整份前 64KB 未含标准 USER_INPUT，再尝试纯文本正则提取 <USER_REQUEST>（应对大行被截断的 JSON）
  if (!resolved) {
    const rawMatch = headText.match(/<USER_REQUEST>([\s\S]*?)(?:<\/USER_REQUEST>|$)/i);
    if (rawMatch) {
      const unescaped = rawMatch[1].replace(/\\n/g, '\n').replace(/\\r/g, '').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
      resolved = extractCleanBillingTitle(unescaped, 48);
    }
  }
  // 3) 兜底：子代理会话通过 [Message] ... content=... 传入的任务指令
  if (!resolved) {
    for (const ln of lines) {
      if (!ln || ln.indexOf('content=') === -1) continue;
      try {
        const obj = JSON.parse(ln);
        const content = typeof obj?.content === 'string' ? obj.content : '';
        const msgMatch = content.match(/\[Message\][^\n]*?\bcontent=([\s\S]+)/);
        if (msgMatch) {
          const clean = extractCleanBillingTitle(msgMatch[1], 48);
          if (clean) { resolved = clean; break; }
        }
      } catch { }
    }
  }
  if (!useCustomFs) {
    setBoundedMap(billingTranscriptTitleCache, filePath, { sig, title: resolved }, MAX_BILLING_TRANSCRIPT_TITLE_CACHE_ENTRIES);
  }
  return resolved;
}

/**
 * 枚举给定 CLI 根目录下的 profiles/* 子目录，用于覆盖多账号 profile 独立的 conversation_summaries.db 与 brain 目录。
 */
function discoverProfileSubdirs(baseDirs = [], fsImpl = fs) {
  const out = [];
  for (const dir of Array.isArray(baseDirs) ? baseDirs : []) {
    if (!dir || typeof dir !== 'string') continue;
    const profilesRoot = path.join(dir, 'profiles');
    try {
      if (!fsImpl.existsSync(profilesRoot)) continue;
      for (const name of fsImpl.readdirSync(profilesRoot)) {
        const sub = path.join(profilesRoot, name);
        try {
          if (fsImpl.statSync(sub).isDirectory()) out.push(sub);
        } catch { }
      }
    } catch { }
  }
  return out;
}

function readPbVarint(buf, offset, end = buf.length) {
  let value = 0;
  let multiplier = 1;
  let pos = offset;
  while (pos < end && pos - offset < 10) {
    const byte = buf[pos++];
    value += (byte & 0x7f) * multiplier;
    if ((byte & 0x80) === 0) {
      return { value, next: pos };
    }
    multiplier *= 128;
  }
  return null;
}

function walkPbFields(buf, start, end, onField) {
  let pos = start;
  while (pos < end) {
    const tagInfo = readPbVarint(buf, pos, end);
    if (!tagInfo) break;
    pos = tagInfo.next;
    const fieldNum = Math.floor(tagInfo.value / 8);
    const wireType = tagInfo.value % 8;
    if (fieldNum <= 0) break;

    if (wireType === 0) {
      const valInfo = readPbVarint(buf, pos, end);
      if (!valInfo) break;
      pos = valInfo.next;
      onField(fieldNum, wireType, valInfo.value, 0, 0);
    } else if (wireType === 1) {
      if (pos + 8 > end) break;
      pos += 8;
      onField(fieldNum, wireType, 0, pos - 8, pos);
    } else if (wireType === 2) {
      const lenInfo = readPbVarint(buf, pos, end);
      if (!lenInfo || lenInfo.value < 0) break;
      const valStart = lenInfo.next;
      const valEnd = valStart + lenInfo.value;
      if (valEnd > end) break;
      pos = valEnd;
      onField(fieldNum, wireType, 0, valStart, valEnd);
    } else if (wireType === 5) {
      if (pos + 4 > end) break;
      pos += 4;
      onField(fieldNum, wireType, 0, pos - 4, pos);
    } else {
      break;
    }
  }
}

function parsePbDurationSec(buf, start, end) {
  let seconds = 0;
  let nanos = 0;
  let hasField = false;
  walkPbFields(buf, start, end, (fn, wt, val) => {
    if (wt !== 0) return;
    if (fn === 1) { seconds = val; hasField = true; }
    else if (fn === 2) { nanos = val; hasField = true; }
  });
  if (!hasField) return null;
  const secVal = seconds + nanos / 1e9;
  return Number.isFinite(secVal) && secVal >= 0 ? Number(secVal.toFixed(4)) : null;
}

const MAX_CONTEXT_BREAKDOWN_GROUPS = 20;
const MAX_CONTEXT_BREAKDOWN_CHILDREN = 120;

/**
 * 解析 chat.start.context_window_metadata.breakdown（官方真实上下文分段）：
 * groups[] -> { label, tokens, children[{ label, tokens }] }。字段号见 Antigravity gen_metadata protobuf：
 * breakdown(3) 的每个 group 取 label(1)/tokens(4)，其 children(5) 取 label(1)/tokens(3)。
 */
function readContextBreakdownGroups(buf, start, end) {
  const groups = [];
  walkPbFields(buf, start, end, (bfn, bwt, _bval, bvs, bve) => {
    if (bfn !== 1 || bwt !== 2 || groups.length >= MAX_CONTEXT_BREAKDOWN_GROUPS) return;
    const group = { label: '', tokens: 0, children: [] };
    walkPbFields(buf, bvs, bve, (gfn, gwt, gval, gvs, gve) => {
      if (gfn === 1 && gwt === 2) {
        group.label = buf.toString('utf8', gvs, gve).trim();
      } else if ((gfn === 4 || gfn === 3) && gwt === 0) {
        group.tokens = Number(gval) || 0;
      } else if (gfn === 5 && gwt === 2 && group.children.length < MAX_CONTEXT_BREAKDOWN_CHILDREN) {
        const child = { label: '', tokens: 0 };
        walkPbFields(buf, gvs, gve, (hfn, hwt, hval, hvs, hve) => {
          if (hfn === 1 && hwt === 2) child.label = buf.toString('utf8', hvs, hve).trim();
          else if ((hfn === 3 || hfn === 4) && hwt === 0) child.tokens = Number(hval) || 0;
        });
        if (child.label || child.tokens > 0) group.children.push(child);
      }
    });
    if (group.label || group.tokens > 0) groups.push(group);
  });
  if (!groups.length) return null;
  const total = groups.reduce((sum, g) => sum + Math.max(0, g.tokens || 0), 0);
  return { groups, total };
}

/**
 * 从 stepMetaMap 抽取按 step 的官方上下文快照（供请求级明细）。
 * 仅保留最近 maxSteps 步；子项明细只保留最近 childSteps 步，更早的只留分组总量以控内存。
 */
function selectStepContexts(stepMetaMap, options = {}) {
  const maxSteps = Number(options.maxSteps) > 0 ? Number(options.maxSteps) : 200;
  const childSteps = Number(options.childSteps) > 0 ? Number(options.childSteps) : 40;
  if (!(stepMetaMap instanceof Map)) return [];
  const entries = [];
  for (const [stepIndex, item] of stepMetaMap.entries()) {
    const ctx = item && item.context;
    if (!ctx) continue;
    if (ctx.usedTokens == null && ctx.maxTokens == null && !ctx.groups && !ctx.groupTokens) continue;
    entries.push({ stepIndex: Number(stepIndex), ctx });
  }
  if (!entries.length) return [];
  entries.sort((a, b) => a.stepIndex - b.stepIndex);
  const kept = entries.slice(-maxSteps);
  const childCutIndex = kept.length > childSteps ? kept.length - childSteps : 0;
  return kept.map((entry, idx) => {
    const groups = Array.isArray(entry.ctx.groups) ? entry.ctx.groups : null;
    const keepChildren = idx >= childCutIndex;
    return {
      stepIndex: entry.stepIndex,
      usedTokens: entry.ctx.usedTokens ?? null,
      maxTokens: entry.ctx.maxTokens ?? null,
      groupTokens: entry.ctx.groupTokens || 0,
      groups: groups
        ? groups.map(g => ({
          label: g.label,
          tokens: g.tokens,
          children: keepChildren && Array.isArray(g.children) ? g.children : []
        }))
        : null
    };
  });
}

/**
 * 从 gen_metadata.data 的 Protobuf 负载提取完整的步骤元数据（兼容模型 ID、展示标签、耗时、responseId 与父子关联）。
 * 同时解析官方 usage(input/output/cacheRead/thinking/response) 与 context_window_metadata(usedTokens/maxTokens/breakdown)。
 */
function extractStepMetaFromGenMetadataBlob(rawData) {
  if (!rawData || !rawData.length) return [];
  const buf = Buffer.isBuffer(rawData) ? rawData : Buffer.from(rawData);
  const steps = [];
  let rawModel = '';
  let label = '';
  let modelEnum = '';
  let requestedModel = '';
  let responseId = '';
  let ttftSec = null;
  let streamingSec = null;
  let parentCascadeId = '';
  let rootCascadeId = '';
  let subagentType = '';
  let usageInputTokens = null;
  let usageOutputTokens = null;
  let usageCacheReadTokens = null;
  let usageThinkingTokens = null;
  let usageResponseTokens = null;
  let contextUsedTokens = null;
  let contextMaxTokens = null;
  let contextBreakdown = null;

  walkPbFields(buf, 0, buf.length, (fn, wt, val, vs, ve) => {
    if (fn === 2) {
      if (wt === 0 && Number.isInteger(val) && val >= 0) {
        steps.push(val);
      } else if (wt === 2) {
        let p = vs;
        while (p < ve) {
          const item = readPbVarint(buf, p, ve);
          if (!item) break;
          if (Number.isInteger(item.value) && item.value >= 0) {
            steps.push(item.value);
          }
          p = item.next;
        }
      }
    } else if (fn === 1 && wt === 2) {
      walkPbFields(buf, vs, ve, (cfn, cwt, _cval, cvs, cve) => {
        if (cwt !== 2) return;
        if (cfn === 4) {
          walkPbFields(buf, cvs, cve, (ufn, uwt, uval, uvs, uve) => {
            if (uwt === 0) {
              if (ufn === 2) usageInputTokens = Number(uval);
              else if (ufn === 3) usageOutputTokens = Number(uval);
              else if (ufn === 5) usageCacheReadTokens = Number(uval);
              else if (ufn === 9) usageThinkingTokens = Number(uval);
              else if (ufn === 10) usageResponseTokens = Number(uval);
            } else if (ufn === 7 && uwt === 2) {
              const str = buf.toString('utf8', uvs, uve).trim();
              if (str) responseId = str;
            }
          });
        } else if (cfn === 9) {
          walkPbFields(buf, cvs, cve, (sfn, swt, _sval, svs, sve) => {
            if (sfn !== 10 || swt !== 2) return;
            walkPbFields(buf, svs, sve, (mfn, mwt, mval, mvs, mve) => {
              if (mfn === 1 && mwt === 0) contextUsedTokens = Number(mval);
              else if ((mfn === 4 || mfn === 2) && mwt === 0) contextMaxTokens = Number(mval);
              else if (mfn === 3 && mwt === 2) contextBreakdown = readContextBreakdownGroups(buf, mvs, mve);
            });
          });
        } else if (cfn === 11) {
          const d = parsePbDurationSec(buf, cvs, cve);
          if (d !== null) ttftSec = d;
        } else if (cfn === 12) {
          const d = parsePbDurationSec(buf, cvs, cve);
          if (d !== null) streamingSec = d;
        } else if (cfn === 19) {
          const str = buf.toString('utf8', cvs, cve).trim();
          if (str) rawModel = str;
        } else if (cfn === 20) {
          let k = '';
          let v = '';
          walkPbFields(buf, cvs, cve, (kfn, kwt, _kval, kvs, kve) => {
            if (kwt !== 2) return;
            if (kfn === 1) k = buf.toString('utf8', kvs, kve).trim();
            else if (kfn === 2) v = buf.toString('utf8', kvs, kve).trim();
          });
          if (k === 'model_enum' && v) modelEnum = v;
          else if ((k === 'requested_model' || k === 'requested_model_id') && v) requestedModel = v;
          else if (k === 'parent_cascade_id' && v) parentCascadeId = v;
          else if (k === 'root_cascade_id' && v) rootCascadeId = v;
          else if (k === 'subagent_type' && v) subagentType = v;
        } else if (cfn === 21) {
          const str = buf.toString('utf8', cvs, cve).trim();
          if (str) label = str;
        }
      });
    }
  });

  const resolvedModel = label || rawModel || modelEnum;
  const resolvedExactId = modelEnum || rawModel || '';
  const resolvedRequestedModel = requestedModel || (modelEnum && rawModel && modelEnum !== rawModel ? modelEnum : '');
  if (!steps.length) return [];
  if (!resolvedModel && !resolvedExactId && !resolvedRequestedModel && !responseId && ttftSec === null && streamingSec === null && !parentCascadeId && !rootCascadeId && !contextBreakdown) {
    return [];
  }
  const hasUsage = usageInputTokens !== null || usageOutputTokens !== null || usageCacheReadTokens !== null
    || usageThinkingTokens !== null || usageResponseTokens !== null;
  const usage = hasUsage
    ? {
      inputTokens: Math.max(0, Number(usageInputTokens) || 0),
      outputTokens: Math.max(0, Number(usageOutputTokens) || 0),
      cacheReadTokens: Math.max(0, Number(usageCacheReadTokens) || 0),
      thinkingTokens: Math.max(0, Number(usageThinkingTokens) || 0),
      responseTokens: Math.max(0, Number(usageResponseTokens) || 0)
    }
    : null;
  const hasContext = contextUsedTokens !== null || contextMaxTokens !== null || Boolean(contextBreakdown);
  const context = hasContext
    ? {
      usedTokens: contextUsedTokens !== null ? Math.max(0, Number(contextUsedTokens) || 0) : null,
      maxTokens: contextMaxTokens !== null ? Math.max(0, Number(contextMaxTokens) || 0) : null,
      groups: contextBreakdown?.groups || null,
      groupTokens: contextBreakdown?.total || 0
    }
    : null;
  const topStepIndex = steps.reduce((max, idx) => (idx > max ? idx : max), steps[0]);
  return steps.map(stepIndex => ({
    stepIndex,
    model: resolvedModel,
    rawModel,
    modelLabel: label,
    modelExactId: resolvedExactId,
    ...(resolvedRequestedModel ? { requestedModel: resolvedRequestedModel } : {}),
    responseId,
    ttftSec,
    streamingSec,
    parentCascadeId,
    rootCascadeId,
    subagentType,
    ...(usage ? { usage } : {}),
    ...(context ? {
      context: {
        ...context,
        groups: (stepIndex === topStepIndex && contextBreakdown?.groups) ? contextBreakdown.groups : null
      }
    } : {})
  }));
}

/**
 * 从会话数据库 gen_metadata.data 的 Protobuf 负载提取 stepIndex -> model/label 映射（保持兼容旧签名）。
 * 顶层字段 2 为 stepIndices（单个 varint 或 packed varint），字段 1 内的 19 为 rawModel、21 为展示标签。
 * @param {Buffer|Uint8Array} rawData
 * @returns {Array<{stepIndex: number, model: string}>}
 */
function extractStepModelsFromGenMetadataBlob(rawData) {
  return extractStepMetaFromGenMetadataBlob(rawData)
    .filter(item => Boolean(item.model))
    .map(item => ({ stepIndex: item.stepIndex, model: item.model }));
}

function extractTrajectoryBlobMeta(rawData, selfCascadeId = '') {
  const out = { parentCascadeId: '', rootCascadeId: '', subagentType: '', subagentRole: '' };
  if (!rawData || !rawData.length) return out;
  const buf = Buffer.isBuffer(rawData) ? rawData : Buffer.from(rawData);
  const selfNorm = String(selfCascadeId || '').trim().toLowerCase();
  const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  walkPbFields(buf, 0, buf.length, (fn, wt, _val, vs, ve) => {
    if (wt !== 2) return;
    if (fn === 4) {
      walkPbFields(buf, vs, ve, (cfn, cwt, _cval, cvs, cve) => {
        if (cwt !== 2) return;
        if (cfn === 1) {
          const s = buf.toString('utf8', cvs, cve).trim();
          if (s && s.length < 64) out.subagentType = s;
        } else if (cfn === 2) {
          const s = buf.toString('utf8', cvs, cve).trim();
          if (s && s.length < 120) out.subagentRole = s;
        }
      });
    } else if (fn === 5) {
      const s = buf.toString('utf8', vs, ve).trim();
      if (uuidRe.test(s) && s.toLowerCase() !== selfNorm) out.parentCascadeId = s;
    } else if (fn === 6) {
      const s = buf.toString('utf8', vs, ve).trim();
      if (uuidRe.test(s) && s.toLowerCase() !== selfNorm) out.rootCascadeId = s;
    }
  });
  return out;
}

const conversationDbMetaCache = new Map();
const MAX_CONVERSATION_DB_CACHE_ENTRIES = 64;
const loadedRuleItemRegistry = new Map();
const MAX_LOADED_RULE_REGISTRY_ENTRIES = 512;

/**
 * 推导会话 .db 对应的 .gemini 根目录（优先显式参数，其次从 <geminiRoot>/antigravity/conversations/<id>.db 路径推断，最后回退本机默认根目录）。
 */
function inferGeminiRootFromDbPath(dbPath, opts = {}) {
  if (opts?.geminiRoot || opts?.agDir) {
    return resolveLocalGeminiRoot(opts);
  }
  try {
    const absDb = path.resolve(String(dbPath || ''));
    const convDir = path.dirname(absDb);
    const agDir = path.dirname(convDir);
    if (
      path.basename(convDir).toLowerCase() === 'conversations'
      && path.basename(agDir).toLowerCase() === 'antigravity'
    ) {
      return path.dirname(agDir);
    }
  } catch { }
  return resolveLocalGeminiRoot(opts);
}

/**
 * 从 gen_metadata 的原始二进制 BLOB 中提取真实注入的 <RULE[tag]> 规则列表及其正文字节数。
 * 若存在闭合标签 </RULE[tag]> 则精确计量正文长度并跳过正文内部文本，防止规则文档内的示例标签被误识别；
 * 若无闭合标签则匹配起始标签本身并由下游回退磁盘文件字节数。
 */
function extractLoadedRulesFromGenMetadataBlob(rawData) {
  if (!rawData || !rawData.length) return [];
  const buf = Buffer.isBuffer(rawData) ? rawData : Buffer.from(rawData);
  if (buf.indexOf('<RULE[') === -1) return [];
  const text = buf.toString('utf8');
  const openRe = /<RULE\[([^\]\r\n]+)\]>/g;
  const results = [];
  const seen = new Set();
  let match;
  while ((match = openRe.exec(text)) !== null) {
    const tag = String(match[1] || '').trim();
    if (!tag) continue;
    const openEnd = match.index + match[0].length;
    const closeTag = `</RULE[${tag}]>`;
    const closeIdx = text.indexOf(closeTag, openEnd);
    let bodyBytes = 0;
    if (closeIdx !== -1) {
      bodyBytes = Buffer.byteLength(text.slice(openEnd, closeIdx), 'utf8');
      openRe.lastIndex = closeIdx + closeTag.length;
    }
    const dedupeKey = process.platform === 'win32' ? tag.toLowerCase() : tag;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    results.push({ tag, bodyBytes });
  }
  return results;
}

/**
 * 将 <RULE[tag]> 的标签名归一化映射为展示名称、作用域与候选磁盘路径。
 */
function classifyLoadedRuleTag(tag, geminiRoot) {
  const cleanTag = String(tag || '').trim();
  if (cleanTag === 'user_global') {
    return {
      label: 'GEMINI.md',
      scope: 'user',
      candidatePath: path.join(geminiRoot, 'GEMINI.md')
    };
  }
  const normSlash = cleanTag.replace(/\\/g, '/');
  const label = path.posix.basename(normSlash) || path.basename(cleanTag) || cleanTag;
  const pluginMatch = normSlash.match(/(?:^|\/)\.gemini\/config\/plugins\/([^/]+)\//i);
  let scope = 'workspace';
  if (pluginMatch && pluginMatch[1]) {
    scope = `plugin:${pluginMatch[1]}`;
  } else if (/(?:^|\/)\.gemini\//i.test(normSlash)) {
    scope = 'user';
  }
  return {
    label,
    scope,
    candidatePath: cleanTag
  };
}

/**
 * 按最大余数法（Largest Remainder Method）将整数 totalTokens 按权重精确分摊到各项，确保分摊后整数之和严格等于 totalTokens。
 */
function allocateTokensByWeights(totalTokens, weights) {
  const total = Math.max(0, Math.round(Number(totalTokens) || 0));
  const n = Array.isArray(weights) ? weights.length : 0;
  if (n === 0) return [];
  if (total === 0) return new Array(n).fill(0);
  const safeWeights = weights.map(w => (Number.isFinite(w) && w > 0 ? w : 1));
  const weightSum = safeWeights.reduce((sum, w) => sum + w, 0);
  const exact = safeWeights.map(w => (total * w) / weightSum);
  const floors = exact.map(v => Math.floor(v));
  const remainder = total - floors.reduce((sum, v) => sum + v, 0);
  const order = exact
    .map((v, idx) => ({ idx, frac: v - floors[idx], weight: safeWeights[idx] }))
    .sort((a, b) => (b.frac - a.frac) || (b.weight - a.weight) || (a.idx - b.idx));
  for (let i = 0; i < remainder && i < order.length; i++) {
    floors[order[i].idx] += 1;
  }
  return floors;
}

/**
 * 将会话 .db 实载的 .md 规则文件安全注册到独立的持久化规则表，确保 envInventory 重扫后仍可安全只读预览且保持目录穿越与扩展名校验。
 */
function registerLoadedRuleItem({ label, scope, candidatePath }) {
  const cleanPath = String(candidatePath || '').trim();
  if (!cleanPath || !/\.md$/i.test(path.extname(cleanPath))) {
    return { itemId: '', fileBytes: 0, entry: null };
  }
  let st;
  try {
    st = origFsMethods.statSync(cleanPath);
  } catch {
    return { itemId: '', fileBytes: 0, entry: null };
  }
  if (!st || !st.isFile()) {
    return { itemId: '', fileBytes: 0, entry: null };
  }
  const fileBytes = Number(st.size || 0);
  let rootRealDir = '';
  let realFilePath = '';
  try {
    rootRealDir = fs.realpathSync(path.dirname(cleanPath));
    realFilePath = fs.realpathSync(cleanPath);
  } catch {
    return { itemId: '', fileBytes, entry: null };
  }
  if (!/\.md$/i.test(path.extname(realFilePath)) || !isRealPathInsideRoot(realFilePath, rootRealDir)) {
    return { itemId: '', fileBytes, entry: null };
  }
  const itemId = buildContextInventoryItemId('memory', scope || '', cleanPath);
  const entry = {
    itemId,
    kind: 'memory',
    label,
    scope: scope || '',
    server: '',
    filePath: cleanPath,
    rootRealDir,
    scannedAt: Date.now()
  };
  setBoundedMap(loadedRuleItemRegistry, itemId, entry, MAX_LOADED_RULE_REGISTRY_ENTRIES);
  return { itemId, fileBytes, entry };
}

function getDbFileCacheSig(dbPath) {
  try {
    const stDb = origFsMethods.statSync(dbPath);
    if (!stDb.isFile()) return null;
    const walPath = `${dbPath}-wal`;
    const shmPath = `${dbPath}-shm`;
    let walSize = 0;
    let walMtimeMs = 0;
    let hasWal = false;
    let hasShm = false;
    try {
      if (origFsMethods.existsSync(walPath)) {
        const stWal = origFsMethods.statSync(walPath);
        hasWal = stWal.isFile();
        walSize = stWal.size || 0;
        walMtimeMs = stWal.mtimeMs || 0;
      }
    } catch { }
    try {
      hasShm = origFsMethods.existsSync(shmPath) && origFsMethods.statSync(shmPath).isFile();
    } catch { }
    return {
      sig: `${stDb.size}:${stDb.mtimeMs}:${hasWal ? 1 : 0}:${walSize}:${walMtimeMs}:${hasShm ? 1 : 0}`,
      dbSize: stDb.size || 0,
      dbMtimeMs: stDb.mtimeMs || 0,
      hasWal,
      walSize,
      hasShm
    };
  } catch {
    return null;
  }
}

/**
 * 严格只读且兼顾 WAL 一致性地读取会话 .db（不修改 .db / -wal / -shm，不以 immutable 绕过活跃锁读取撕裂页）：
 * - 当不存在非空 -wal 时，使用 ?immutable=1（零写零锁，且兼容 WSL UNC）；
 * - 当存在非空 -wal 且存在 -shm 时，使用 ?mode=ro（遵守 SQLite 锁读取一致 WAL 快照，不创建新伴生文件）；
 * - 当存在非空 -wal 但缺少 -shm 或只读受锁阻断时，安全降级返回空（保留未知，等待后续 checkpoint 后再回填）。
 */
function loadConversationDbMeta(dbPath, selfCascadeId = '', opts = {}) {
  const emptyResult = {
    stepMetaMap: new Map(),
    stepToModel: new Map(),
    parentCascadeId: '',
    rootCascadeId: '',
    subagentType: '',
    subagentRole: '',
    latestContext: null,
    readMode: 'skipped',
    skippedReason: null
  };
  if (!dbPath || !origFsMethods.existsSync(dbPath)) {
    return { ...emptyResult, skippedReason: 'missing' };
  }
  const DatabaseSync = getNodeDatabaseSync();
  if (!DatabaseSync) {
    return { ...emptyResult, skippedReason: 'sqlite_unavailable' };
  }
  const sigInfo = getDbFileCacheSig(dbPath);
  if (!sigInfo) {
    return { ...emptyResult, skippedReason: 'stat_failed' };
  }

  // 0 字节文件代表宿主正创建/初始化 SQLite 头部，跳过读取以零干扰避开建库锁竞争
  if (!sigInfo.dbSize) {
    return { ...emptyResult, readMode: 'skipped', skippedReason: 'initializing_empty_db' };
  }

  const geminiRoot = inferGeminiRootFromDbPath(dbPath, opts);
  const normDbKey = process.platform === 'win32' ? String(dbPath).toLowerCase() : String(dbPath);
  const normRootKey = process.platform === 'win32' ? String(geminiRoot).toLowerCase() : String(geminiRoot);
  const cacheKey = `${normDbKey}::${normRootKey}`;
  const cached = conversationDbMetaCache.get(cacheKey);
  if (cached && cached.sig === sigInfo.sig) {
    // 命中缓存时晋升至真 LRU 尾部，避免活跃超大会话被按 FIFO 误淘汰，并确保关联规则条目仍在持久化预览表中
    conversationDbMetaCache.delete(cacheKey);
    conversationDbMetaCache.set(cacheKey, cached);
    if (Array.isArray(cached.loadedRuleEntries)) {
      for (const entry of cached.loadedRuleEntries) {
        if (entry?.itemId && !loadedRuleItemRegistry.has(entry.itemId)) {
          setBoundedMap(loadedRuleItemRegistry, entry.itemId, entry, MAX_LOADED_RULE_REGISTRY_ENTRIES);
        }
      }
    }
    return cached.value;
  }

  let targetUri = null;
  let readMode = 'immutable';
  if (!sigInfo.hasWal || sigInfo.walSize === 0) {
    targetUri = buildSqliteImmutableUri(dbPath);
    readMode = 'immutable';
  } else if (sigInfo.hasShm) {
    targetUri = buildSqliteModeRoUri(dbPath);
    readMode = 'mode_ro_wal';
  } else {
    return { ...emptyResult, readMode: 'skipped', skippedReason: 'wal_without_shm' };
  }

  const stepMetaMap = new Map();
  const stepToModel = new Map();
  let latestContext = null;
  let bestRawRules = null;
  let bestRawRulesStep = -Infinity;
  let parentCascadeId = '';
  let rootCascadeId = '';
  let subagentType = '';
  let subagentRole = '';

  let db = null;
  try {
    db = new DatabaseSync(targetUri, { readOnly: true });
    try {
      const stmt = db.prepare('SELECT data FROM gen_metadata');
      incrementalReadStats.dbMetaStreamingReads = (incrementalReadStats.dbMetaStreamingReads || 0) + 1;
      for (const row of stmt.iterate()) {
        const entries = extractStepMetaFromGenMetadataBlob(row?.data);
        let rowMaxStep = null;
        for (const item of entries) {
          if (!item || !Number.isInteger(item.stepIndex)) continue;
          if (rowMaxStep === null || item.stepIndex > rowMaxStep) rowMaxStep = item.stepIndex;
          stepMetaMap.set(item.stepIndex, item);
          if (item.model) stepToModel.set(item.stepIndex, item.model);
          if (!parentCascadeId && item.parentCascadeId) parentCascadeId = item.parentCascadeId;
          if (!rootCascadeId && item.rootCascadeId) rootCascadeId = item.rootCascadeId;
          if (!subagentType && item.subagentType) subagentType = item.subagentType;
          if (item.context && (latestContext === null || item.stepIndex > latestContext.stepIndex)) {
            latestContext = {
              stepIndex: item.stepIndex,
              usedTokens: item.context.usedTokens ?? null,
              maxTokens: item.context.maxTokens ?? null,
              groupTokens: item.context.groupTokens || 0,
              groups: item.context.groups || null,
              usage: item.usage || null
            };
          }
        }
        const rowRules = extractLoadedRulesFromGenMetadataBlob(row?.data);
        if (rowRules.length > 0 && (rowMaxStep === null || rowMaxStep >= bestRawRulesStep)) {
          bestRawRules = rowRules;
          if (rowMaxStep !== null) bestRawRulesStep = rowMaxStep;
        }
      }
    } catch {
      // 忽略缺失 gen_metadata 表或非预期 schema
    }
    try {
      const tmbRows = db.prepare('SELECT data FROM trajectory_metadata_blob LIMIT 2').all();
      for (const row of tmbRows) {
        const tm = extractTrajectoryBlobMeta(row?.data, selfCascadeId);
        if (!parentCascadeId && tm.parentCascadeId) parentCascadeId = tm.parentCascadeId;
        if (!rootCascadeId && tm.rootCascadeId) rootCascadeId = tm.rootCascadeId;
        if (!subagentType && tm.subagentType) subagentType = tm.subagentType;
        if (!subagentRole && tm.subagentRole) subagentRole = tm.subagentRole;
      }
    } catch {
      // 旧库可能没有 trajectory_metadata_blob
    }
  } catch (err) {
    return {
      ...emptyResult,
      readMode: 'skipped',
      skippedReason: err?.code || err?.message || 'sqlite_open_error'
    };
  } finally {
    if (db) {
      try { db.close(); } catch { }
    }
  }

  const loadedRuleEntries = [];
  if (latestContext && Array.isArray(latestContext.groups) && Array.isArray(bestRawRules) && bestRawRules.length > 0) {
    const rulesGroup = latestContext.groups.find(g => String(g?.label || '').trim().toLowerCase() === 'rules');
    if (rulesGroup) {
      const rulesTotalTokens = Math.max(0, Math.round(Number(rulesGroup.tokens) || 0));
      const resolvedRules = bestRawRules.map((raw) => {
        const info = classifyLoadedRuleTag(raw.tag, geminiRoot);
        const reg = registerLoadedRuleItem(info);
        if (reg.entry) loadedRuleEntries.push(reg.entry);
        const bytes = raw.bodyBytes > 0 ? raw.bodyBytes : reg.fileBytes;
        return {
          label: info.label,
          scope: info.scope,
          bytes,
          itemId: reg.itemId
        };
      });
      const allocatedTokens = allocateTokensByWeights(
        rulesTotalTokens,
        resolvedRules.map(r => (r.bytes > 0 ? r.bytes : 1))
      );
      latestContext.loadedRules = resolvedRules.map((r, idx) => ({
        label: r.label,
        scope: r.scope,
        tokens: allocatedTokens[idx],
        bytes: r.bytes,
        itemId: r.itemId
      }));
    }
  }

  const out = {
    stepMetaMap,
    stepToModel,
    parentCascadeId,
    rootCascadeId,
    subagentType,
    subagentRole,
    latestContext,
    contextByStep: selectStepContexts(stepMetaMap),
    readMode,
    skippedReason: null
  };
  setBoundedMap(conversationDbMetaCache, cacheKey, { sig: sigInfo.sig, value: out, loadedRuleEntries }, MAX_CONVERSATION_DB_CACHE_ENTRIES);
  return out;
}

function loadStepModelMapFromSqlite(dbPath) {
  return loadConversationDbMeta(dbPath).stepToModel;
}

/**
 * 推导本地 .gemini 根目录（优先使用调用方显式传入的 geminiRoot/agDir 或环境变量 AG_DIR，最后回退主目录）。
 */
function resolveLocalGeminiRoot(opts = {}) {
  if (opts?.geminiRoot) return path.resolve(opts.geminiRoot);
  const rawAgDir = opts?.agDir || process.env.AG_DIR || '';
  if (rawAgDir) {
    const absAg = path.resolve(rawAgDir);
    return path.basename(absAg).toLowerCase() === 'antigravity' ? path.dirname(absAg) : absAg;
  }
  return path.join(os.homedir(), '.gemini');
}

/**
 * 按会话 ID 读取本地 conversations/<id>.db 中最新官方上下文分段（复用 mtime/size 缓存）。
 */
function readLatestDbContextForConversation(cascadeId, opts = {}) {
  const id = String(cascadeId || '').trim();
  if (!id || !/^[a-z0-9-]+$/i.test(id)) return null;
  const geminiRoot = resolveLocalGeminiRoot(opts);
  const rawAgDir = opts?.agDir || process.env.AG_DIR || '';
  const dbPath = rawAgDir
    ? path.join(path.resolve(rawAgDir), 'conversations', `${id}.db`)
    : path.join(geminiRoot, 'antigravity', 'conversations', `${id}.db`);
  if (!fs.existsSync(dbPath)) return null;
  const meta = loadConversationDbMeta(dbPath, id, { geminiRoot });
  return meta?.latestContext || null;
}

let contextEnvInventoryCache = { at: 0, key: '', value: null };
const CONTEXT_ENV_INVENTORY_TTL_MS = 30000;
const CONTEXT_ITEM_MAX_READ_BYTES = 1024 * 1024;
const CONTEXT_ITEM_ALLOWED_EXT_RE = /\.(?:md|json)$/i;
let contextInventoryItemRegistry = new Map();

function buildContextInventoryItemId(kind, scope, fullFilePath) {
  const hash = crypto
    .createHash('sha256')
    .update(`${String(kind)}\0${String(scope || '')}\0${path.resolve(String(fullFilePath || ''))}`)
    .digest('hex')
    .slice(0, 16);
  return `ctxfile_${hash}`;
}

function isRealPathInsideRoot(realFilePath, realRootDir) {
  if (!realFilePath || !realRootDir) return false;
  const normFile = process.platform === 'win32' ? path.resolve(realFilePath).toLowerCase() : path.resolve(realFilePath);
  const normRoot = process.platform === 'win32' ? path.resolve(realRootDir).toLowerCase() : path.resolve(realRootDir);
  const rel = path.relative(normRoot, normFile);
  if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    return false;
  }
  return true;
}

function sliceUtf8SafeBuffer(buf, maxBytes) {
  if (!Buffer.isBuffer(buf) || buf.length <= maxBytes) return buf;
  let end = maxBytes;
  // 若末尾正好落在多字节 UTF-8 续字节 (10xxxxxx) 上，退回至字符起始前，避免截断产生替换符
  let back = 0;
  while (end > 0 && back < 4 && (buf[end - 1] & 0xc0) === 0x80) {
    end--;
    back++;
  }
  if (end > 0) {
    const lead = buf[end - 1];
    let charLen = 1;
    if ((lead & 0xe0) === 0xc0) charLen = 2;
    else if ((lead & 0xf0) === 0xe0) charLen = 3;
    else if ((lead & 0xf8) === 0xf0) charLen = 4;
    if (end - 1 + charLen > maxBytes) {
      end--;
    }
  }
  return buf.subarray(0, end);
}

function resolveContextInventoryItemPathById(itemId) {
  const cleanId = typeof itemId === 'string' ? itemId.trim() : '';
  if (!cleanId || !/^ctxfile_[0-9a-f]{16}$/i.test(cleanId)) {
    return { ok: false, errorCode: 'unknown_item_id', message: 'Invalid or unknown context item id' };
  }
  const entry = contextInventoryItemRegistry.get(cleanId) || loadedRuleItemRegistry.get(cleanId);
  if (!entry || !entry.filePath || !entry.rootRealDir) {
    return { ok: false, errorCode: 'unknown_item_id', message: 'Context item not found in latest scan' };
  }
  const ext = path.extname(entry.filePath).toLowerCase();
  if (!CONTEXT_ITEM_ALLOWED_EXT_RE.test(ext)) {
    return { ok: false, errorCode: 'unsupported_extension', message: 'Only .md and .json files are allowed' };
  }
  let realFilePath;
  try {
    realFilePath = fs.realpathSync(entry.filePath);
  } catch (err) {
    const code = err?.code || '';
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return { ok: false, errorCode: 'file_not_found', message: 'File was deleted or moved' };
    }
    if (code === 'EACCES' || code === 'EPERM') {
      return { ok: false, errorCode: 'permission_denied', message: 'Permission denied' };
    }
    return { ok: false, errorCode: 'read_failed', message: 'Failed to resolve file path' };
  }
  const realExt = path.extname(realFilePath).toLowerCase();
  if (!CONTEXT_ITEM_ALLOWED_EXT_RE.test(realExt)) {
    return { ok: false, errorCode: 'unsupported_extension', message: 'Only .md and .json files are allowed' };
  }
  if (!isRealPathInsideRoot(realFilePath, entry.rootRealDir)) {
    return { ok: false, errorCode: 'outside_scan_root', message: 'Target file resolves outside scanned directory' };
  }
  return { ok: true, entry, realPath: realFilePath, ext: realExt };
}

/**
 * 按扫描编号安全只读读取上下文对应文件（仅允许 .md / .json，最多 1 MB，不写文件内容到日志）。
 */
function readContextInventoryItemById(itemId, options = {}) {
  const maxBytes = Math.min(
    CONTEXT_ITEM_MAX_READ_BYTES,
    Math.max(1024, Number(options?.maxBytes || CONTEXT_ITEM_MAX_READ_BYTES))
  );
  const resolved = resolveContextInventoryItemPathById(itemId);
  if (!resolved.ok) return resolved;
  const { entry, realPath, ext } = resolved;

  let st;
  try {
    st = fs.statSync(realPath);
  } catch (err) {
    const code = err?.code || '';
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return { ok: false, errorCode: 'file_not_found', message: 'File was deleted or moved' };
    }
    if (code === 'EACCES' || code === 'EPERM') {
      return { ok: false, errorCode: 'permission_denied', message: 'Permission denied' };
    }
    return { ok: false, errorCode: 'read_failed', message: 'Failed to stat file' };
  }
  if (!st.isFile()) {
    return { ok: false, errorCode: 'file_not_found', message: 'Target is not a regular file' };
  }

  let fd = null;
  try {
    fd = fs.openSync(realPath, 'r');
    const probeLen = maxBytes + 1;
    const rawBuf = Buffer.allocUnsafe(probeLen);
    let totalRead = 0;
    while (totalRead < probeLen) {
      const n = fs.readSync(fd, rawBuf, totalRead, probeLen - totalRead, totalRead);
      if (n <= 0) break;
      totalRead += n;
    }
    const truncated = totalRead > maxBytes || st.size > maxBytes;
    const contentBuf = truncated
      ? sliceUtf8SafeBuffer(rawBuf.subarray(0, Math.min(totalRead, maxBytes)), maxBytes)
      : rawBuf.subarray(0, totalRead);
    const content = contentBuf.toString('utf8');
    return {
      ok: true,
      itemId: entry.itemId,
      kind: entry.kind,
      name: entry.label,
      scope: entry.scope || '',
      server: entry.server || '',
      ext,
      content,
      truncated,
      totalBytes: Number(st.size || totalRead),
      shownBytes: contentBuf.length,
      maxBytes
    };
  } catch (err) {
    const code = err?.code || '';
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return { ok: false, errorCode: 'file_not_found', message: 'File was deleted or moved' };
    }
    if (code === 'EACCES' || code === 'EPERM') {
      return { ok: false, errorCode: 'permission_denied', message: 'Permission denied' };
    }
    return { ok: false, errorCode: 'read_failed', message: 'Failed to read file' };
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch { }
    }
  }
}

/**
 * 按扫描编号在系统文件管理器中定位对应文件，不接受前端任意路径。
 */
function revealContextInventoryItemById(itemId, options = {}) {
  const resolved = resolveContextInventoryItemPathById(itemId);
  if (!resolved.ok) return resolved;
  const { revealLocalFileInManager } = require('./meter-file-reveal');
  return revealLocalFileInManager(resolved.realPath, options);
}

const SESSION_FILE_MAX_READ_BYTES = 256 * 1024;
const MAX_SESSION_TOUCHED_REGISTRY_ENTRIES = 64;
const sessionTouchedFilesRegistry = new Map();

function normalizeTrackedPathKey(rawPath) {
  const resolved = path.resolve(String(rawPath || ''));
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function tryRealpathSafe(rawPath) {
  try {
    return fs.realpathSync(rawPath);
  } catch {
    return '';
  }
}

/**
 * 记录已扫描会话轨迹触达的真实文件路径及所属工作区根目录，作为受控源码预览白名单。
 */
function registerSessionTouchedFiles(sessionId, filePaths = [], workspaceRoot = '') {
  const cid = String(sessionId || '').trim().toLowerCase();
  if (!cid) return;
  let rec = sessionTouchedFilesRegistry.get(cid);
  if (!rec) {
    rec = {
      files: new Set(),
      workspaceRealRoots: new Set(),
      updatedAt: Date.now()
    };
    sessionTouchedFilesRegistry.set(cid, rec);
  } else {
    rec.updatedAt = Date.now();
  }
  const addWorkspace = (ws) => {
    const clean = String(ws || '').trim();
    if (!clean) return;
    const realWs = tryRealpathSafe(clean);
    if (realWs) rec.workspaceRealRoots.add(realWs);
  };
  addWorkspace(workspaceRoot);
  const knownWs = conversationWorkspaces?.get?.(cid) || '';
  if (knownWs) addWorkspace(knownWs);

  if (Array.isArray(filePaths)) {
    for (const raw of filePaths) {
      const p = String(raw || '').trim();
      if (!p) continue;
      let target = p;
      if (!path.isAbsolute(target) && rec.workspaceRealRoots.size > 0) {
        const firstRoot = Array.from(rec.workspaceRealRoots)[0];
        target = path.resolve(firstRoot, target);
      }
      if (!path.isAbsolute(target)) continue;
      rec.files.add(normalizeTrackedPathKey(target));
      const real = tryRealpathSafe(target);
      if (real) rec.files.add(normalizeTrackedPathKey(real));
    }
  }
  while (sessionTouchedFilesRegistry.size > MAX_SESSION_TOUCHED_REGISTRY_ENTRIES) {
    const oldestKey = sessionTouchedFilesRegistry.keys().next().value;
    if (oldestKey === undefined) break;
    sessionTouchedFilesRegistry.delete(oldestKey);
  }
}

/**
 * 仅允许只读预览当前会话轨迹触达或所属工作区根目录内的文本文件，拒绝未追踪路径与二进制文件。
 */
function readSessionTouchedFile(input = {}) {
  const opts = (input && typeof input === 'object') ? input : {};
  const sessionId = String(opts.sessionId || '').trim().toLowerCase();
  const rawFilePath = String(opts.filePath || opts.path || '').trim();
  const maxBytes = Math.min(
    SESSION_FILE_MAX_READ_BYTES,
    Math.max(1024, Number(opts.maxBytes || SESSION_FILE_MAX_READ_BYTES))
  );
  if (!rawFilePath) {
    return { ok: false, errorCode: 'untracked_session_file', message: 'Missing file path' };
  }

  let candidatePath = rawFilePath;
  if (/^file:\/\//i.test(candidatePath)) {
    try {
      const { fileURLToPath } = require('url');
      candidatePath = fileURLToPath(candidatePath);
    } catch {
      return { ok: false, errorCode: 'untracked_session_file', message: 'Invalid file URI' };
    }
  }

  const rec = sessionId ? sessionTouchedFilesRegistry.get(sessionId) : null;
  const knownWsRaw = sessionId ? (conversationWorkspaces?.get?.(sessionId) || '') : '';
  const workspaceRoots = new Set();
  if (rec) {
    for (const r of rec.workspaceRealRoots) workspaceRoots.add(r);
  }
  if (knownWsRaw) {
    const realKnown = tryRealpathSafe(knownWsRaw);
    if (realKnown) workspaceRoots.add(realKnown);
  }

  if (!path.isAbsolute(candidatePath)) {
    if (workspaceRoots.size > 0) {
      const firstRoot = Array.from(workspaceRoots)[0];
      candidatePath = path.resolve(firstRoot, candidatePath);
    } else {
      return { ok: false, errorCode: 'untracked_session_file', message: 'Relative path has no known workspace' };
    }
  }

  const resolvedCandidate = path.resolve(candidatePath);
  const candidateKey = normalizeTrackedPathKey(resolvedCandidate);
  let realPath = '';
  try {
    realPath = fs.realpathSync(resolvedCandidate);
  } catch (err) {
    const code = err?.code || '';
    // 若文件在白名单内但已被删除，返回 file_not_found；未在白名单或工作区内一律返回 untracked_session_file
    const trackedMissing = Boolean(
      (rec && rec.files.has(candidateKey))
      || Array.from(workspaceRoots).some((ws) => isRealPathInsideRoot(resolvedCandidate, ws))
    );
    if (!trackedMissing) {
      return { ok: false, errorCode: 'untracked_session_file', message: 'File is not tracked in session trajectory or workspace' };
    }
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return { ok: false, errorCode: 'file_not_found', message: 'File was deleted or moved' };
    }
    if (code === 'EACCES' || code === 'EPERM') {
      return { ok: false, errorCode: 'permission_denied', message: 'Permission denied' };
    }
    return { ok: false, errorCode: 'read_failed', message: 'Failed to resolve file path' };
  }

  const realKey = normalizeTrackedPathKey(realPath);
  let allowed = false;
  if (rec) {
    if (rec.files.has(realKey) || rec.files.has(candidateKey)) {
      allowed = true;
    }
  } else if (!sessionId) {
    for (const entry of sessionTouchedFilesRegistry.values()) {
      if (entry.files.has(realKey) || entry.files.has(candidateKey)) {
        allowed = true;
        break;
      }
    }
  }
  if (!allowed && workspaceRoots.size > 0) {
    for (const wsRoot of workspaceRoots) {
      if (isRealPathInsideRoot(realPath, wsRoot)) {
        allowed = true;
        break;
      }
    }
  }
  if (!allowed) {
    return { ok: false, errorCode: 'untracked_session_file', message: 'File is not tracked in session trajectory or workspace' };
  }

  let st;
  try {
    st = fs.statSync(realPath);
  } catch (err) {
    const code = err?.code || '';
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return { ok: false, errorCode: 'file_not_found', message: 'File was deleted or moved' };
    }
    if (code === 'EACCES' || code === 'EPERM') {
      return { ok: false, errorCode: 'permission_denied', message: 'Permission denied' };
    }
    return { ok: false, errorCode: 'read_failed', message: 'Failed to stat file' };
  }
  if (!st.isFile()) {
    return { ok: false, errorCode: 'file_not_found', message: 'Target is not a regular file' };
  }

  let fd = null;
  try {
    fd = fs.openSync(realPath, 'r');
    const probeLen = maxBytes + 1;
    const rawBuf = Buffer.allocUnsafe(probeLen);
    let totalRead = 0;
    while (totalRead < probeLen) {
      const n = fs.readSync(fd, rawBuf, totalRead, probeLen - totalRead, totalRead);
      if (n <= 0) break;
      totalRead += n;
    }
    const inspectLen = Math.min(totalRead, 8192);
    for (let i = 0; i < inspectLen; i++) {
      if (rawBuf[i] === 0) {
        return { ok: false, errorCode: 'binary_file', message: 'Binary file cannot be previewed as text' };
      }
    }
    const truncated = totalRead > maxBytes || st.size > maxBytes;
    const contentBuf = truncated
      ? sliceUtf8SafeBuffer(rawBuf.subarray(0, Math.min(totalRead, maxBytes)), maxBytes)
      : rawBuf.subarray(0, totalRead);
    const content = contentBuf.toString('utf8');
    return {
      ok: true,
      name: path.basename(realPath),
      ext: path.extname(realPath).toLowerCase(),
      content,
      truncated,
      totalBytes: Number(st.size || totalRead),
      shownBytes: contentBuf.length,
      maxBytes
    };
  } catch (err) {
    const code = err?.code || '';
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return { ok: false, errorCode: 'file_not_found', message: 'File was deleted or moved' };
    }
    if (code === 'EACCES' || code === 'EPERM') {
      return { ok: false, errorCode: 'permission_denied', message: 'Permission denied' };
    }
    return { ok: false, errorCode: 'read_failed', message: 'Failed to read file' };
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch { }
    }
  }
}

function estimateFileTokensSimple(bytes) {
  const n = Number(bytes || 0);
  if (!(n > 0)) return 0;
  return Math.max(10, Math.round(n / 3.6));
}

/**
 * 读取 ~/.gemini/config/config.json 并返回已显式禁用的插件名集合。
 * 配置文件缺失、解析失败、插件未记录或 enabled !== false 均保持启用，兼容官方默认插件。
 */
function readDisabledPluginNames(geminiRoot) {
  const disabledSet = new Set();
  const cfgPath = path.join(geminiRoot, 'config', 'config.json');
  try {
    if (!fs.existsSync(cfgPath)) return disabledSet;
    const raw = fs.readFileSync(cfgPath, 'utf8');
    const parsed = JSON.parse(raw);
    const plugins = parsed && typeof parsed === 'object' ? parsed.plugins : null;
    if (!plugins || typeof plugins !== 'object' || Array.isArray(plugins)) {
      return disabledSet;
    }
    for (const [pluginName, val] of Object.entries(plugins)) {
      if (!pluginName) continue;
      if (val === false || (val && typeof val === 'object' && val.enabled === false)) {
        disabledSet.add(pluginName);
      }
    }
  } catch {
    // 配置不存在或损坏时安全忽略，保持默认启用语义
  }
  return disabledSet;
}

/**
 * 计算单文件轻量缓存指纹（存在普通文件时返回 "size:mtimeMs"，否则返回 "0"）。
 */
function getFileCacheFingerprint(filePath) {
  try {
    const st = fs.statSync(filePath);
    if (st && st.isFile()) {
      return `${st.size}:${Math.trunc(st.mtimeMs)}`;
    }
  } catch { }
  return '0';
}

/**
 * 扫描本机 MCP 工具定义/指令、记忆与规则文件及已安装技能清单（30s TTL 缓存，纯本地只读）。
 */
function collectContextEnvInventory(opts = {}) {
  const now = Date.now();
  const force = Boolean(opts && opts.force);
  const geminiRoot = resolveLocalGeminiRoot(opts);
  const isCustomRoot = Boolean(opts?.geminiRoot || opts?.agDir || process.env.AG_DIR);
  const agentsRoot = opts?.agentsRoot || (isCustomRoot ? path.join(path.dirname(geminiRoot), '.agents') : path.join(os.homedir(), '.agents'));
  const globalGeminiMd = path.join(geminiRoot, 'GEMINI.md');
  const configJsonPath = path.join(geminiRoot, 'config', 'config.json');
  const geminiMdFp = getFileCacheFingerprint(globalGeminiMd);
  const configJsonFp = getFileCacheFingerprint(configJsonPath);
  const cacheKey = `${geminiRoot}::${agentsRoot}::gm=${geminiMdFp}::cfg=${configJsonFp}`;
  if (!force && contextEnvInventoryCache.value && contextEnvInventoryCache.key === cacheKey && (now - contextEnvInventoryCache.at) < CONTEXT_ENV_INVENTORY_TTL_MS) {
    return contextEnvInventoryCache.value;
  }

  const mcpTools = [];
  const mcpInstructions = [];
  const memoryFiles = [];
  const seenMemoryNames = new Set();
  const skills = [];
  const seenSkillNames = new Set();
  const nextRegistry = new Map();

  const registerItem = ({ kind, label, scope, server, filePath, rootRealDir }) => {
    const itemId = buildContextInventoryItemId(kind, scope || server || '', filePath);
    nextRegistry.set(itemId, {
      itemId,
      kind,
      label,
      scope: scope || '',
      server: server || '',
      filePath,
      rootRealDir,
      scannedAt: now
    });
    return itemId;
  };

  // 1. 扫描 ~/.gemini/antigravity/mcp/<server>/*.json 与 instructions.md
  const mcpBaseDir = path.join(geminiRoot, 'antigravity', 'mcp');
  try {
    if (fs.existsSync(mcpBaseDir)) {
      const mcpRootReal = fs.realpathSync(mcpBaseDir);
      const serverDirs = fs.readdirSync(mcpBaseDir, { withFileTypes: true })
        .filter(d => d.isDirectory() || d.isSymbolicLink());
      for (const sDir of serverDirs) {
        const serverName = sDir.name;
        const fullServerDir = path.join(mcpBaseDir, serverName);
        let dirStat;
        try { dirStat = fs.statSync(fullServerDir); } catch { continue; }
        if (!dirStat.isDirectory()) continue;
        let files = [];
        try { files = fs.readdirSync(fullServerDir, { withFileTypes: true }); } catch { continue; }
        for (const f of files) {
          if (!f.isFile() && !f.isSymbolicLink()) continue;
          const fullFile = path.join(fullServerDir, f.name);
          let st;
          try { st = fs.statSync(fullFile); } catch { continue; }
          if (!st.isFile()) continue;
          const size = st.size;
          if (/\.json$/i.test(f.name)) {
            const toolShort = f.name.replace(/\.json$/i, '');
            const itemId = registerItem({
              kind: 'mcp_tool',
              label: `${serverName}/${f.name}`,
              scope: `mcp:${serverName}`,
              server: serverName,
              filePath: fullFile,
              rootRealDir: mcpRootReal
            });
            mcpTools.push({
              itemId,
              server: serverName,
              tool: toolShort,
              fullName: `mcp_${serverName}_${toolShort}`,
              bytes: size,
              estimatedTokens: estimateFileTokensSimple(size)
            });
          } else if (/^instructions\.md$/i.test(f.name)) {
            const itemId = registerItem({
              kind: 'mcp_instruction',
              label: `${serverName}/instructions.md`,
              scope: `mcp:${serverName}`,
              server: serverName,
              filePath: fullFile,
              rootRealDir: mcpRootReal
            });
            mcpInstructions.push({
              itemId,
              server: serverName,
              name: `${serverName}/instructions.md`,
              bytes: size,
              estimatedTokens: estimateFileTokensSimple(size)
            });
          }
        }
      }
    }
  } catch { }

  // 2. 扫描全局记忆/规则文件（~/.gemini/GEMINI.md、~/.gemini/config/rules/*.md 与已启用插件 rules/*.md）
  try {
    if (fs.existsSync(globalGeminiMd)) {
      const st = fs.statSync(globalGeminiMd);
      if (st.isFile()) {
        const rootRealDir = fs.realpathSync(geminiRoot);
        const uniqKey = 'user:GEMINI.md';
        if (!seenMemoryNames.has(uniqKey)) {
          seenMemoryNames.add(uniqKey);
          const itemId = registerItem({
            kind: 'memory',
            label: 'GEMINI.md',
            scope: 'user',
            server: '',
            filePath: globalGeminiMd,
            rootRealDir
          });
          memoryFiles.push({
            itemId,
            name: 'GEMINI.md',
            scope: 'user',
            bytes: st.size,
            estimatedTokens: estimateFileTokensSimple(st.size)
          });
        }
      }
    }
  } catch { }
  const scanRulesDir = (dirPath, scopeLabel) => {
    try {
      if (!fs.existsSync(dirPath)) return;
      const rootReal = fs.realpathSync(dirPath);
      const entries = fs.readdirSync(dirPath, { withFileTypes: true });
      for (const ent of entries) {
        if ((!ent.isFile() && !ent.isSymbolicLink()) || !/\.md$/i.test(ent.name)) continue;
        const fullFile = path.join(dirPath, ent.name);
        let st;
        try { st = fs.statSync(fullFile); } catch { continue; }
        if (!st.isFile()) continue;
        const size = st.size;
        const uniqKey = `${scopeLabel}:${ent.name}`;
        if (seenMemoryNames.has(uniqKey)) continue;
        seenMemoryNames.add(uniqKey);
        const itemId = registerItem({
          kind: 'memory',
          label: ent.name,
          scope: scopeLabel,
          server: '',
          filePath: fullFile,
          rootRealDir: rootReal
        });
        memoryFiles.push({
          itemId,
          name: ent.name,
          scope: scopeLabel,
          bytes: size,
          estimatedTokens: estimateFileTokensSimple(size)
        });
      }
    } catch { }
  };
  scanRulesDir(path.join(geminiRoot, 'config', 'rules'), 'user');
  const disabledPlugins = readDisabledPluginNames(geminiRoot);
  try {
    const pluginsDir = path.join(geminiRoot, 'config', 'plugins');
    if (fs.existsSync(pluginsDir)) {
      for (const pDir of fs.readdirSync(pluginsDir, { withFileTypes: true })) {
        if (!pDir.isDirectory() && !pDir.isSymbolicLink()) continue;
        if (disabledPlugins.has(pDir.name)) continue;
        scanRulesDir(path.join(pluginsDir, pDir.name, 'rules'), `plugin:${pDir.name}`);
      }
    }
  } catch { }

  // 3. 扫描已注册技能目录（若技能目录本身是联接，以扫描时的真实目录位置为准）
  const scanSkillsDir = (dirPath, scopeLabel) => {
    try {
      if (!fs.existsSync(dirPath)) return;
      const rootReal = fs.realpathSync(dirPath);
      for (const ent of fs.readdirSync(dirPath, { withFileTypes: true })) {
        if (!ent.isDirectory() && !ent.isSymbolicLink()) continue;
        const skillDir = path.join(dirPath, ent.name);
        let dSt;
        try { dSt = fs.statSync(skillDir); } catch { continue; }
        if (!dSt.isDirectory()) continue;
        const skillMd = path.join(skillDir, 'SKILL.md');
        let fSt;
        try { fSt = fs.statSync(skillMd); } catch { continue; }
        if (!fSt.isFile()) continue;
        const uniqKey = `${scopeLabel}:${ent.name}`;
        if (seenSkillNames.has(uniqKey)) continue;
        seenSkillNames.add(uniqKey);
        const itemId = registerItem({
          kind: 'skill',
          label: `${ent.name}/SKILL.md`,
          scope: scopeLabel,
          server: '',
          filePath: skillMd,
          rootRealDir: rootReal
        });
        skills.push({
          itemId,
          name: ent.name,
          scope: scopeLabel,
          bytes: fSt.size,
          estimatedTokens: estimateFileTokensSimple(fSt.size)
        });
      }
    } catch { }
  };
  scanSkillsDir(path.join(geminiRoot, 'config', 'skills'), 'user');
  scanSkillsDir(path.join(agentsRoot, 'skills'), 'agents');
  scanSkillsDir(path.join(geminiRoot, 'antigravity', 'builtin', 'skills'), 'builtin');

  mcpTools.sort((a, b) => b.estimatedTokens - a.estimatedTokens || a.fullName.localeCompare(b.fullName));
  memoryFiles.sort((a, b) => b.estimatedTokens - a.estimatedTokens || a.name.localeCompare(b.name));

  // 用最新一次扫描索引覆盖同批编号，确保始终基于最近扫描结果查表
  contextInventoryItemRegistry = nextRegistry;

  const value = {
    scannedAt: now,
    mcpTools,
    mcpInstructions,
    memoryFiles,
    skillsCount: skills.length,
    skills: skills.slice(0, 80)
  };
  if (!opts?.geminiRoot) {
    contextEnvInventoryCache = { at: now, key: cacheKey, value };
  }
  return value;
}

function needsDbLabelEnrichment(rec) {
  if (!rec || !(rec.tot > 0)) return false;
  if (!rec.model) return true;
  if (/^model_/i.test(rec.model)) return true;
  if (!rec.modelLabel && !/[A-Z\s()]/.test(rec.model)) return true;
  return false;
}

function backfillMissingModelsFromConversationDb(records, convDir, options = {}) {
  if (!Array.isArray(records) || !records.length || !convDir || options.fs || isFsMonkeyPatched()) return 0;

  const targetByCascade = new Map();
  for (const rec of records) {
    if (!rec || !(rec.tot > 0)) continue;
    const needsLabel = needsDbLabelEnrichment(rec);
    const needsMeta = !rec.modelExactId || rec.ttftSec == null || rec.streamingSec == null;
    if (!needsLabel && !needsMeta) continue;
    if (!Number.isInteger(rec.stepIndex) || rec.stepIndex < 0) continue;
    const cid = String(rec.cascadeId || '').trim();
    if (!cid || cid.includes('..') || cid.includes('/') || cid.includes('\\')) continue;
    let list = targetByCascade.get(cid);
    if (!list) {
      list = [];
      targetByCascade.set(cid, list);
    }
    list.push(rec);
  }
  if (targetByCascade.size === 0) return 0;

  let filledCount = 0;
  for (const [cid, recs] of targetByCascade.entries()) {
    const dbPath = path.join(convDir, `${cid}.db`);
    const dbMeta = loadConversationDbMeta(dbPath, cid);
    if (dbMeta.stepMetaMap.size === 0) continue;
    for (const rec of recs) {
      const recovered = dbMeta.stepMetaMap.get(rec.stepIndex);
      if (!recovered) continue;
      let modelOrLabelFilled = false;
      if (recovered.model && (!rec.model || (/^model_/i.test(rec.model) && recovered.model !== rec.model))) {
        rec.model = recovered.model;
        modelOrLabelFilled = true;
      }
      if (!rec.modelExactId && recovered.modelExactId) {
        rec.modelExactId = recovered.modelExactId;
      }
      if (!rec.requestedModel && recovered.requestedModel) {
        rec.requestedModel = recovered.requestedModel;
      }
      const recoveredLabel = recovered.modelLabel || (recovered.model && /[A-Z\s()]/.test(recovered.model) ? recovered.model : '');
      if (!rec.modelLabel && recoveredLabel) {
        rec.modelLabel = recoveredLabel;
        modelOrLabelFilled = true;
      }
      if (modelOrLabelFilled) filledCount++;
      if (rec.ttftSec == null && recovered.ttftSec != null) {
        rec.ttftSec = recovered.ttftSec;
      }
      if (rec.streamingSec == null && recovered.streamingSec != null) {
        rec.streamingSec = recovered.streamingSec;
      }
      if (!rec.responseId && recovered.responseId) {
        rec.responseId = recovered.responseId;
      }
      if (!rec.parentCascadeId && (recovered.parentCascadeId || dbMeta.parentCascadeId)) {
        rec.parentCascadeId = recovered.parentCascadeId || dbMeta.parentCascadeId;
      }
      if (!rec.rootCascadeId && (recovered.rootCascadeId || dbMeta.rootCascadeId)) {
        rec.rootCascadeId = recovered.rootCascadeId || dbMeta.rootCascadeId;
      }
      if (!rec.subagentType && (recovered.subagentType || dbMeta.subagentType)) {
        rec.subagentType = recovered.subagentType || dbMeta.subagentType;
      }
    }
  }
  return filledCount;
}

function mergeModelDailyMaps(...maps) {
  const out = {};
  for (const m of maps) {
    if (!m || typeof m !== 'object') continue;
    for (const [dateKey, modelRecs] of Object.entries(m)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !modelRecs || typeof modelRecs !== 'object') continue;
      if (!out[dateKey]) out[dateKey] = {};
      for (const [mKey, rec] of Object.entries(modelRecs)) {
        if (!rec || typeof rec !== 'object') continue;
        if (!out[dateKey][mKey]) {
          out[dateKey][mKey] = { total: 0, input: 0, output: 0, cache: 0, steps: 0 };
        }
        out[dateKey][mKey].total += Number(rec.total) || 0;
        out[dateKey][mKey].input += Number(rec.input) || 0;
        const addCw = Math.max(0, Number(rec.cacheWrite ?? rec.cacheCreation ?? 0) || 0);
        if (addCw > 0) out[dateKey][mKey].cacheWrite = (Number(out[dateKey][mKey].cacheWrite) || 0) + addCw;
        out[dateKey][mKey].output += Number(rec.output) || 0;
        out[dateKey][mKey].cache += Number(rec.cache) || 0;
        out[dateKey][mKey].steps += Number(rec.steps) || 0;
      }
    }
  }
  return out;
}

/**
 * 基于账本（含 RPC 富化模型）与未匹配 transcript 实时记录构建分来源按日按模型用量分布，
 * 并严格对齐 dailyMap 权威总额（未能归属模型的差额落入 UNATTRIBUTED_MODEL_KEY）。
 */
function buildDailyModelBreakdown(params) {
  const {
    recentRequests,
    finalCallsEntries,
    matchedTranscriptReqs,
    matchedLedgerKeys,
    resolveLedgerCallDate,
    mergedDesktop,
    mergedCli,
    mergedLegacyUnallocated,
    archiveV2,
    compactModelConfigs,
    availableModelDetails
  } = params;

  const modelMetaByKey = {};
  const archivedMetaByKey = (archiveV2?.modelMetaByKey && typeof archiveV2.modelMetaByKey === 'object')
    ? archiveV2.modelMetaByKey
    : {};
  const matchedModels = { desktop: {}, cli: {} };
  const extraModels = { desktop: {}, cli: {} };
  const bucketMemo = new Map();

  const addModelBucket = (srcMap, dateKey, callObj, inp, cap, outp, tot, steps = 1, cw = 0) => {
    if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return;
    if (tot <= 0 && steps <= 0) return;
    const memoKey = `${callObj.model || ''}\0${callObj.modelExactId || ''}\0${callObj.modelLabel || ''}\0${callObj.rawPlaceholderId || ''}\0${callObj.effort || ''}`;
    let bucket = bucketMemo.get(memoKey);
    if (!bucket) {
      bucket = resolveModelUsageBucket(callObj, compactModelConfigs, availableModelDetails);
      if (bucketMemo.size < 2000) bucketMemo.set(memoKey, bucket);
    }
    const vKey = bucket.variantKey || UNATTRIBUTED_MODEL_KEY;
    if (bucket.isAttributed && vKey !== UNATTRIBUTED_MODEL_KEY) {
      modelMetaByKey[vKey] = {
        modelKey: bucket.modelKey,
        modelLabel: bucket.modelLabel,
        variantKey: vKey,
        variantLabel: bucket.variantLabel,
        ...(bucket.rawPlaceholderId ? { rawPlaceholderId: bucket.rawPlaceholderId, isUnknownRawId: true } : {})
      };
    }
    if (!srcMap[dateKey]) srcMap[dateKey] = {};
    if (!srcMap[dateKey][vKey]) {
      srcMap[dateKey][vKey] = { total: 0, input: 0, output: 0, cache: 0, steps: 0 };
    }
    srcMap[dateKey][vKey].total += tot;
    srcMap[dateKey][vKey].input += inp;
    const safeCw = Math.max(0, Number(cw) || 0);
    if (safeCw > 0) srcMap[dateKey][vKey].cacheWrite = (Number(srcMap[dateKey][vKey].cacheWrite) || 0) + safeCw;
    srcMap[dateKey][vKey].output += outp;
    srcMap[dateKey][vKey].cache += cap;
    srcMap[dateKey][vKey].steps += steps;
  };

  for (const [ledgerKey, c] of finalCallsEntries) {
    if (!c) continue;
    const effDate = resolveLedgerCallDate(ledgerKey, c);
    if (!effDate || !/^\d{4}-\d{2}-\d{2}$/.test(effDate)) continue;
    const srcKey = String(c.source || '').trim().toLowerCase() === 'cli' ? 'cli' : 'desktop';
    const inp = Number(c.inputTokens ?? c.input_tokens ?? c.input ?? 0) || 0;
    const cap = Number(c.cacheTokens ?? c.cacheReadTokens ?? c.cache_read_tokens ?? c.cached ?? 0) || 0;
    const cw = Math.max(0, Number(c.cacheCreationInputTokens ?? c.cache_creation_input_tokens ?? c.cache_creation_tokens ?? c.cacheWriteTokens ?? c.cacheCreationTokens ?? c.cacheWrite ?? 0) || 0);
    const outp = Number(c.outputTokens ?? c.output_tokens ?? c.output ?? 0) || 0;
    const tot = Math.max(Number(c.totalTokens) || 0, inp + cap + cw + outp);
    addModelBucket(matchedLedgerKeys.has(ledgerKey) ? matchedModels[srcKey] : extraModels[srcKey], effDate, c, inp, cap, outp, tot, 1, cw);
  }

  for (const r of recentRequests) {
    if (matchedTranscriptReqs && matchedTranscriptReqs.has(r)) continue;
    const srcKey = String(r.source || '').trim().toLowerCase() === 'cli' ? 'cli' : 'desktop';
    const inp = Number(r.inputTokens) || 0;
    const cap = Number(r.cacheTokens ?? r.cacheReadTokens ?? 0) || 0;
    const cw = Math.max(0, Number(r.cacheCreationInputTokens ?? r.cache_creation_input_tokens ?? r.cache_creation_tokens ?? r.cacheWriteTokens ?? r.cacheCreationTokens ?? r.cacheWrite ?? 0) || 0);
    const outp = Number(r.outputTokens) || 0;
    const tot = Math.max(Number(r.totalTokens) || 0, inp + cap + cw + outp);
    addModelBucket(matchedModels[srcKey], r.date, r, inp, cap, outp, tot, 1, cw);
  }

  const appendScaledDayBuckets = (dayOut, srcDay, authTotal, state) => {
    if (!srcDay) return;
    for (const [mKey, rec] of Object.entries(srcDay)) {
      if (state.sumTot >= authTotal) break;
      const takeTot = Math.min(rec.total, authTotal - state.sumTot);
      const ratio = rec.total > 0 ? takeTot / rec.total : 0;
      if (!dayOut[mKey]) dayOut[mKey] = { total: 0, input: 0, output: 0, cache: 0, steps: 0 };
      const addInp = takeTot === rec.total ? rec.input : Math.round(rec.input * ratio);
      const addCw = takeTot === rec.total ? (Number(rec.cacheWrite) || 0) : Math.round((Number(rec.cacheWrite) || 0) * ratio);
      const addOut = takeTot === rec.total ? rec.output : Math.round(rec.output * ratio);
      const addCap = takeTot === rec.total ? rec.cache : Math.max(0, takeTot - addInp - addCw - addOut);
      dayOut[mKey].total += takeTot;
      dayOut[mKey].input += addInp;
      if (addCw > 0) dayOut[mKey].cacheWrite = (Number(dayOut[mKey].cacheWrite) || 0) + addCw;
      dayOut[mKey].output += addOut;
      dayOut[mKey].cache += addCap;
      dayOut[mKey].steps += rec.steps;
      state.sumTot += takeTot;
      state.sumInp += addInp;
      state.sumCw += addCw;
      state.sumOut += addOut;
      state.sumCap += addCap;
      state.sumSteps += rec.steps;
    }
  };

  const reconcileSourceMap = (srcKey, authDailyMap) => {
    const archivedModels = archiveV2?.dailyModelMapBySource?.[srcKey] || {};
    const outMap = {};
    const allDates = new Set([
      ...Object.keys(authDailyMap || {}),
      ...Object.keys(matchedModels[srcKey]),
      ...Object.keys(extraModels[srcKey])
    ]);
    for (const dateKey of allDates) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
      const authRec = authDailyMap?.[dateKey];
      if (!authRec || Number(authRec.total) <= 0) continue;

      const dayOut = {};
      const scanDay = matchedModels[srcKey][dateKey];
      const extraDay = extraModels[srcKey][dateKey];
      const state = { sumTot: 0, sumInp: 0, sumCw: 0, sumOut: 0, sumCap: 0, sumSteps: 0 };

      if (scanDay || extraDay) {
        appendScaledDayBuckets(dayOut, scanDay, authRec.total, state);
        appendScaledDayBuckets(dayOut, extraDay, authRec.total, state);
      } else if (archivedModels[dateKey]) {
        for (const [mKey, rec] of Object.entries(archivedModels[dateKey])) {
          if (!rec || typeof rec !== 'object') continue;
          const addTot = Number(rec.total) || 0;
          const addInp = Number(rec.input) || 0;
          const addCw = Number(rec.cacheWrite ?? rec.cacheCreation ?? 0) || 0;
          const addOut = Number(rec.output) || 0;
          const addCap = Number(rec.cache) || 0;
          const addSteps = Number(rec.steps) || 0;
          let effKey = mKey;
          if (mKey !== UNATTRIBUTED_MODEL_KEY) {
            const oldMeta = archivedMetaByKey[mKey] || null;
            const rawFromKey = mKey.startsWith('raw_id__') ? mKey.slice('raw_id__'.length) : '';
            const probeRawId = oldMeta?.rawPlaceholderId || rawFromKey || '';
            const probeLabel = probeRawId ? '' : (oldMeta?.variantLabel || oldMeta?.modelLabel || '');
            const reBucket = resolveModelUsageBucket(
              { model: probeRawId || mKey, ...(probeRawId ? { rawPlaceholderId: probeRawId } : {}), ...(probeLabel ? { modelLabel: probeLabel } : {}) },
              compactModelConfigs,
              availableModelDetails
            );
            effKey = reBucket.variantKey || mKey;
            if (reBucket.isAttributed && effKey !== UNATTRIBUTED_MODEL_KEY) {
              modelMetaByKey[effKey] = {
                modelKey: reBucket.modelKey,
                modelLabel: reBucket.modelLabel,
                variantKey: effKey,
                variantLabel: reBucket.variantLabel,
                ...(reBucket.rawPlaceholderId ? { rawPlaceholderId: reBucket.rawPlaceholderId, isUnknownRawId: true } : {})
              };
            } else if (oldMeta && !modelMetaByKey[effKey]) {
              modelMetaByKey[effKey] = oldMeta;
            }
          }
          if (!dayOut[effKey]) dayOut[effKey] = { total: 0, input: 0, output: 0, cache: 0, steps: 0 };
          dayOut[effKey].total += addTot;
          dayOut[effKey].input += addInp;
          if (addCw > 0) dayOut[effKey].cacheWrite = (Number(dayOut[effKey].cacheWrite) || 0) + addCw;
          dayOut[effKey].output += addOut;
          dayOut[effKey].cache += addCap;
          dayOut[effKey].steps += addSteps;
          state.sumTot += addTot;
          state.sumInp += addInp;
          state.sumCw += addCw;
          state.sumOut += addOut;
          state.sumCap += addCap;
          state.sumSteps += addSteps;
        }
      }

      const diffTot = Math.max(0, (Number(authRec.total) || 0) - state.sumTot);
      if (diffTot > 0) {
        if (!dayOut[UNATTRIBUTED_MODEL_KEY]) {
          dayOut[UNATTRIBUTED_MODEL_KEY] = { total: 0, input: 0, output: 0, cache: 0, steps: 0 };
        }
        dayOut[UNATTRIBUTED_MODEL_KEY].total += diffTot;
        dayOut[UNATTRIBUTED_MODEL_KEY].input += Math.max(0, (Number(authRec.input) || 0) - state.sumInp);
        const diffCw = Math.max(0, (Number(authRec.cacheWrite ?? authRec.cacheCreation ?? 0) || 0) - state.sumCw);
        if (diffCw > 0) dayOut[UNATTRIBUTED_MODEL_KEY].cacheWrite = (Number(dayOut[UNATTRIBUTED_MODEL_KEY].cacheWrite) || 0) + diffCw;
        dayOut[UNATTRIBUTED_MODEL_KEY].output += Math.max(0, (Number(authRec.output) || 0) - state.sumOut);
        dayOut[UNATTRIBUTED_MODEL_KEY].cache += Math.max(0, (Number(authRec.cache) || 0) - state.sumCap);
        dayOut[UNATTRIBUTED_MODEL_KEY].steps += Math.max(0, (Number(authRec.steps) || 0) - state.sumSteps);
      }

      if (Object.keys(dayOut).length > 0) outMap[dateKey] = dayOut;
    }
    return outMap;
  };

  const desktopModelMap = reconcileSourceMap('desktop', mergedDesktop);
  const cliModelMap = reconcileSourceMap('cli', mergedCli);
  const unallocatedModelMap = {};
  for (const [dateKey, rec] of Object.entries(mergedLegacyUnallocated || {})) {
    if (!rec || Number(rec.total) <= 0) continue;
    unallocatedModelMap[dateKey] = { [UNATTRIBUTED_MODEL_KEY]: { ...rec } };
  }
  const allModelMap = mergeModelDailyMaps(desktopModelMap, cliModelMap, unallocatedModelMap);

  return {
    dailyModelMapBySource: {
      all: allModelMap,
      desktop: desktopModelMap,
      cli: cliModelMap
    },
    modelMetaByKey
  };
}

/**
 * 历史用量与账本聚合核心逻辑（支持在 Worker 线程或主线程直接运行）
 * @param {object} options
 * @param {object} extraContext
 */
async function collectTokenHistoryCoreAsync(options = {}, extraContext = {}) {
  const { home, agDir, agCliDir } = resolvePrimaryGeminiDirs(options);

  const archivePathV1 = path.join(agDir, 'token_usage_archive_v1.json');
  const archivePathV2 = path.join(agDir, 'token_usage_archive_v2.json');

  // 1. 读取旧 v1 归档（非只读模式下首次迁移生成 .bak 备份）
  const bakPathV1 = path.join(agDir, 'token_usage_archive_v1.bak.json');
  const readV1 = safeReadJsonSync(archivePathV1, null, {
    backupPath: bakPathV1,
    quarantineCorrupt: !options.readOnly
  });
  let legacyV1Archive = { firstUseDate: null, dailyMap: {}, maxConversations: 0 };
  if (readV1.exists) {
    if (readV1.ok && readV1.data && typeof readV1.data === 'object') {
      legacyV1Archive = readV1.data;
      if (!options.readOnly && !fs.existsSync(bakPathV1)) {
        try { fs.copyFileSync(archivePathV1, bakPathV1); } catch { }
      }
    }
  }

  // 2. 读取已有的 v2 归档
  const bakPathV2 = path.join(agDir, 'token_usage_archive_v2.bak.json');
  const readV2 = safeReadJsonSync(archivePathV2, null, {
    backupPath: bakPathV2,
    quarantineCorrupt: !options.readOnly
  });
  let archiveV2 = {
    version: '2.0.0',
    firstUseDate: legacyV1Archive.firstUseDate || null,
    planStatus: null,
    dailyMapBySource: {
      desktop: {},
      cli: {},
      legacyUnallocated: legacyV1Archive.dailyMap || {}
    }
  };
  if (readV2.exists) {
    if (readV2.ok && readV2.data && typeof readV2.data === 'object') {
      archiveV2 = { ...archiveV2, ...readV2.data };
      if (!options.readOnly && !fs.existsSync(bakPathV2)) {
        try { fs.copyFileSync(archivePathV2, bakPathV2); } catch { }
      }
    }
  }

  let earliestDate = archiveV2.firstUseDate || legacyV1Archive.firstUseDate || null;
  const registerDate = (dateStr) => {
    if (dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      if (!earliestDate || dateStr < earliestDate) earliestDate = dateStr;
    }
  };

  // 3. 扫描桌面端与 CLI 会话文件（含 Windows 异步探测的 WSL 发行版目录，忽略伴生文件并仅对标准 UUID 跨根去重）
  const extraWsl = await discoverWslGeminiDirsAsync(options);
  const desktopAgDirs = dedupeScanPaths([
    agDir,
    ...(Array.isArray(options.extraAgDirs) ? options.extraAgDirs : []),
    ...extraWsl.desktopDirs
  ]);
  const cliAgDirs = dedupeScanPaths([
    agCliDir,
    ...(Array.isArray(options.extraAgCliDirs) ? options.extraAgCliDirs : []),
    ...extraWsl.cliDirs
  ]);

  let desktopPbCount = 0;
  let cliPbCount = 0;
  const seenDesktopConvs = new Set();
  const seenCliConvs = new Set();
  const nonUuidConvDirsBySource = {
    desktop: new Map(),
    cli: new Map()
  };
  const UUID_SESSION_FILE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:db|pb)$/i;
  const scanSessionDir = (dir, sourceName, seenSet = null) => {
    let count = 0;
    try {
      if (!fs.existsSync(dir)) return 0;
      const normDirKey = process.platform === 'win32' ? path.resolve(dir).toLowerCase() : path.resolve(dir);
      for (const name of fs.readdirSync(dir)) {
        if (isCompanionOrTempFile(name)) continue;
        if (!name.endsWith('.pb') && !name.endsWith('.db')) continue;
        const p = path.join(dir, name);
        const isUuid = UUID_SESSION_FILE_RE.test(name);
        let dedupeKey;
        if (isUuid) {
          dedupeKey = process.platform === 'win32' ? name.toLowerCase() : name;
        } else {
          // 非 UUID 会话不仅靠文件名合并，仅在真实路径相同时视作同一个文件，或后续通过共享 responseId 事件确认镜像
          let realFile = p;
          try { realFile = fs.realpathSync(p); } catch { }
          dedupeKey = process.platform === 'win32' ? realFile.toLowerCase() : realFile;
        }
        if (seenSet && seenSet.has(dedupeKey)) continue;
        try {
          const st = fs.statSync(p);
          if (st.isFile()) {
            if (seenSet) seenSet.add(dedupeKey);
            count++;
            if (!isUuid) {
              const baseLower = name.replace(/\.(?:db|pb)$/i, '').toLowerCase();
              const dirMap = nonUuidConvDirsBySource[sourceName];
              if (dirMap) {
                if (!dirMap.has(baseLower)) dirMap.set(baseLower, new Set());
                dirMap.get(baseLower).add(normDirKey);
              }
            }
            const ts = st.birthtimeMs && st.birthtimeMs > 946684800000 ? Math.min(st.birthtimeMs, st.mtimeMs) : st.mtimeMs;
            if (ts > 946684800000) registerDate(formatLocalDateKey(new Date(ts)));
          }
        } catch { }
      }
    } catch { }
    return count;
  };

  for (const dDir of desktopAgDirs) {
    desktopPbCount += scanSessionDir(path.join(dDir, 'conversations'), 'desktop', seenDesktopConvs);
  }
  for (const cDir of cliAgDirs) {
    cliPbCount += scanSessionDir(path.join(cDir, 'conversations'), 'cli', seenCliConvs);
  }

  // 4. 多目录遍历扫描 transcript.jsonl（跳过 steps/scratch 重型目录，软链接与环路去重）
  const visitedRealDirs = new Set();
  const transcriptJobs = [];

  const walkTranscripts = (dir, sourceName, depth = 0, convDirPath = '') => {
    if (depth > 4) return;
    try {
      if (!fs.existsSync(dir)) return;
      const normDir = path.resolve(dir);
      const normKey = process.platform === 'win32' ? normDir.toLowerCase() : normDir;
      if (visitedRealDirs.has(normKey)) return;
      visitedRealDirs.add(normKey);

      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (TRANSCRIPT_SKIP_DIRS.has(entry.name)) continue;
        const fullPath = path.join(dir, entry.name);
        if (entry.isSymbolicLink()) {
          try {
            const realTarget = fs.realpathSync(fullPath);
            const realKey = process.platform === 'win32' ? realTarget.toLowerCase() : realTarget;
            const st = fs.statSync(realTarget);
            if (st.isDirectory()) {
              if (!visitedRealDirs.has(realKey)) {
                walkTranscripts(realTarget, sourceName, depth + 1, convDirPath);
              }
            } else if (entry.name === 'transcript.jsonl') {
              transcriptJobs.push({ path: realTarget, source: sourceName, convDir: convDirPath });
            }
          } catch { }
        } else if (entry.isDirectory()) {
          if (depth === 0) {
            const stdLogPath = path.join(fullPath, '.system_generated', 'logs', 'transcript.jsonl');
            const directLogPath = path.join(fullPath, 'transcript.jsonl');
            let matchedFast = false;
            if (fs.existsSync(stdLogPath)) {
              transcriptJobs.push({ path: stdLogPath, source: sourceName, convDir: convDirPath });
              matchedFast = true;
            }
            if (fs.existsSync(directLogPath)) {
              transcriptJobs.push({ path: directLogPath, source: sourceName, convDir: convDirPath });
              matchedFast = true;
            }
            if (matchedFast) continue;
          }
          walkTranscripts(fullPath, sourceName, depth + 1, convDirPath);
        } else if (entry.name === 'transcript.jsonl') {
          transcriptJobs.push({ path: fullPath, source: sourceName, convDir: convDirPath });
        }
      }
    } catch { }
  };

  for (const dDir of desktopAgDirs) {
    const bDir = path.join(dDir, 'brain');
    if (fs.existsSync(bDir)) walkTranscripts(bDir, 'desktop', 0, path.join(dDir, 'conversations'));
  }
  for (const cDir of cliAgDirs) {
    const cbDir = path.join(cDir, 'brain');
    if (fs.existsSync(cbDir)) walkTranscripts(cbDir, 'cli', 0, path.join(cDir, 'conversations'));
  }

  // 5. 结构化 JSON 解析 transcript.jsonl（基于 size+mtimeMs 单文件增量缓存，去重并汇总）
  const scannedBySource = {
    desktop: {},
    cli: {}
  };
  const seenEvents = new Map();
  const seenForkFingerprints = new Map();
  const recentRequests = [];
  const crossToolAgg = new Map();
  const crossCmdAgg = new Map();
  const crossSkillAgg = new Map();
  const sessionMetaHints = new Map();
  const commandProgramNameRe = /^[A-Za-z][A-Za-z0-9_.-]*$/;
  const commandNonPrograms = new Set([
    'if', 'then', 'else', 'elif', 'fi', 'for', 'while', 'until', 'do', 'done', 'case', 'esac',
    'function', 'return', 'exit', 'echo', 'printf', 'true', 'false', 'set', 'export', 'unset',
    'cd', 'source', 'alias', 'local', 'read', 'shift', 'trap', 'wait', 'eval', 'exec',
    'try', 'catch', 'finally', 'throw', 'param', 'begin', 'process', 'end'
  ]);
  const isCommandProgramName = (name) => {
    const text = String(name || '').trim();
    if (!text || !commandProgramNameRe.test(text)) return false;
    return !commandNonPrograms.has(text.toLowerCase());
  };

  const TRANSCRIPT_DISK_CACHE_VERSION = 1;
  const transcriptDiskCachePath = path.join(agDir, 'transcript_scan_cache_v1.json');
  const canUseTranscriptDiskCache = !options.fs && !isFsMonkeyPatched();
  let transcriptDiskCacheEntries = Object.create(null);
  let transcriptDiskCacheDirty = false;
  if (canUseTranscriptDiskCache) {
    try {
      if (origFsMethods.existsSync(transcriptDiskCachePath)) {
        const parsedDiskCache = JSON.parse(origFsMethods.readFileSync(transcriptDiskCachePath, 'utf8'));
        if (parsedDiskCache && parsedDiskCache.version === TRANSCRIPT_DISK_CACHE_VERSION && parsedDiskCache.files && typeof parsedDiskCache.files === 'object') {
          transcriptDiskCacheEntries = parsedDiskCache.files;
        }
      }
    } catch { }
  }
  const seenTranscriptNormKeys = new Set();

  const computeTranscriptPendingDbSig = (fileRecords, convDir) => {
    if (!convDir || !Array.isArray(fileRecords) || !fileRecords.length) return 'none';
    const cids = new Set();
    for (const r of fileRecords) {
      if (!r || !(r.tot > 0)) continue;
      if (needsDbLabelEnrichment(r) || !r.modelExactId || r.ttftSec == null || r.streamingSec == null) {
        const cid = String(r.cascadeId || '').trim();
        if (cid && !cid.includes('..') && !cid.includes('/') && !cid.includes('\\')) cids.add(cid);
      }
    }
    if (cids.size === 0) return 'done';
    const parts = [];
    for (const cid of Array.from(cids).sort()) {
      const dbP = path.join(convDir, `${cid}.db`);
      try {
        const dbSt = origFsMethods.statSync(dbP);
        parts.push(`${cid}:${dbSt.size}:${Math.trunc(dbSt.mtimeMs)}`);
      } catch {
        parts.push(`${cid}:0`);
      }
    }
    return parts.join('|');
  };

  const compactRecordsForDiskCache = (fileRecords) => {
    if (!Array.isArray(fileRecords) || fileRecords.length <= 2) return fileRecords;
    let firstPreviewIdx = -1;
    let lastPreviewIdx = -1;
    for (let i = 0; i < fileRecords.length; i++) {
      const r = fileRecords[i];
      if (!r || !r.messagePreview) continue;
      if (firstPreviewIdx === -1) firstPreviewIdx = i;
      lastPreviewIdx = i;
    }
    if (firstPreviewIdx === lastPreviewIdx) return fileRecords;
    return fileRecords.map((r, idx) => {
      if (!r || !r.messagePreview || idx === firstPreviewIdx || idx === lastPreviewIdx) return r;
      const { messagePreview: _dropPreview, ...rest } = r;
      return rest;
    });
  };

  for (let jIdx = 0; jIdx < transcriptJobs.length; jIdx++) {
    const job = transcriptJobs[jIdx];
    if (jIdx > 0 && jIdx % 15 === 0) {
      await new Promise(resolve => setImmediate(resolve));
    }
    try {
      const st = fs.statSync(job.path);
      const normJobPath = process.platform === 'win32' ? path.resolve(job.path).toLowerCase() : path.resolve(job.path);
      seenTranscriptNormKeys.add(normJobPath);
      const mtimeInt = Math.trunc(st.mtimeMs);
      let loaded = null;
      let hitDiskEntry = null;
      if (canUseTranscriptDiskCache && !transcriptFileCache.has(job.path)) {
        const dc = transcriptDiskCacheEntries[normJobPath];
        if (dc && dc.size === st.size && dc.mtimeMs === mtimeInt && Array.isArray(dc.records)) {
          hitDiskEntry = dc;
          incrementalReadStats.transcriptDiskCacheHits += 1;
          loaded = {
            records: dc.records,
            mode: 'cache-hit',
            bytesRead: 0,
            cachedEntry: dc
          };
        }
      }
      if (!loaded) {
        loaded = loadIncrementalTranscriptRecords(job.path, st, transcriptFileCache);
      }
      const fileRecords = loaded.records;

      if (loaded.mode === 'cache-hit') {
        if (loaded.cachedEntry && loaded.cachedEntry.hasPendingDbMeta !== false) {
          const curDbSig = computeTranscriptPendingDbSig(fileRecords, job.convDir);
          if (loaded.cachedEntry.checkedDbSig && loaded.cachedEntry.checkedDbSig === curDbSig) {
            incrementalReadStats.dbBackfillSigSkips += 1;
          } else {
            backfillMissingModelsFromConversationDb(fileRecords, job.convDir, options);
            loaded.cachedEntry.hasPendingDbMeta = fileRecords.some(
              r => r && r.tot > 0 && (needsDbLabelEnrichment(r) || !r.modelExactId || r.ttftSec == null || r.streamingSec == null)
            );
            loaded.cachedEntry.checkedDbSig = loaded.cachedEntry.hasPendingDbMeta ? curDbSig : 'done';
            if (hitDiskEntry) transcriptDiskCacheDirty = true;
          }
        }
      } else {
        backfillMissingModelsFromConversationDb(fileRecords, job.convDir, options);
        const hasPendingDbMeta = fileRecords.some(
          r => r && r.tot > 0 && (needsDbLabelEnrichment(r) || !r.modelExactId || r.ttftSec == null || r.streamingSec == null)
        );
        const checkedDbSig = hasPendingDbMeta ? computeTranscriptPendingDbSig(fileRecords, job.convDir) : 'done';
        if (loaded.cachedEntry) {
          loaded.cachedEntry.hasPendingDbMeta = hasPendingDbMeta;
          loaded.cachedEntry.checkedDbSig = checkedDbSig;
        }
        if (canUseTranscriptDiskCache) {
          transcriptDiskCacheEntries[normJobPath] = {
            size: st.size,
            mtimeMs: mtimeInt,
            hasPendingDbMeta,
            checkedDbSig,
            records: compactRecordsForDiskCache(fileRecords)
          };
          transcriptDiskCacheDirty = true;
        }
      }

      const jobConvNorm = job.convDir ? (process.platform === 'win32' ? path.resolve(job.convDir).toLowerCase() : path.resolve(job.convDir)) : '';
      const jobCidMatch = String(job.path || '').match(/[\\/]brain[\\/]([^\\/]+)[\\/]/i);
      const jobCidLower = String(jobCidMatch ? jobCidMatch[1] : path.basename(String(job.path || ''), '.jsonl')).toLowerCase();
      if (jobCidLower && !sessionMetaHints.has(jobCidLower)) {
        sessionMetaHints.set(jobCidLower, {
          title: '',
          explicitTitle: '',
          firstUserMessage: '',
          lastMessagePreview: '',
          turnCount: 0,
          workspaceTag: '',
          source: job.source,
          toolNames: new Set(),
          skillNames: new Set(),
          commandPrograms: new Set(),
          toolCounts: new Map(),
          skillCounts: new Map(),
          commandCounts: new Map(),
          toolBucketsByDate: new Map(),
          cmdCountByDate: new Map(),
          skillCountByDate: new Map(),
          dayKeys: new Set()
        });
      }
      const metaHint = jobCidLower ? sessionMetaHints.get(jobCidLower) : null;
      const seenSessionTools = new Set();
      const seenSessionSkills = new Set();
      const seenSessionCommands = new Set();
      for (let rIdx = 0; rIdx < fileRecords.length; rIdx++) {
        const rec = fileRecords[rIdx];
        const parsedDate = new Date(rec.created_at);
        if (Number.isNaN(parsedDate.getTime())) continue;
        const dateKey = formatLocalDateKey(parsedDate);
        registerDate(dateKey);
        if (metaHint) {
          if (!metaHint.explicitTitle && rec.explicitTitle) metaHint.explicitTitle = rec.explicitTitle;
          if (!metaHint.firstUserMessage && (rec.firstUserMessage || rec.titleHint)) {
            metaHint.firstUserMessage = rec.firstUserMessage || rec.titleHint;
          }
          if (rec.messagePreview || rec.titleHint) {
            metaHint.lastMessagePreview = rec.messagePreview || rec.titleHint;
          }
          if (!metaHint.title && (rec.explicitTitle || rec.titleHint)) {
            metaHint.title = rec.explicitTitle || rec.titleHint;
          } else if (rec.explicitTitle && metaHint.title === metaHint.firstUserMessage) {
            metaHint.title = rec.explicitTitle;
          }
          if (!metaHint.workspaceTag && rec.workspaceHint) metaHint.workspaceTag = rec.workspaceHint;
          if (rec.isUserTurn) metaHint.turnCount++;
          metaHint.dayKeys.add(dateKey);
        }
        if (Array.isArray(rec.toolNames)) {
          for (const tn of rec.toolNames) {
            let ta = crossToolAgg.get(tn);
            if (!ta) { ta = { name: tn, count: 0, sessions: new Set(), byDate: {} }; crossToolAgg.set(tn, ta); }
            ta.count++;
            if (jobCidLower && !seenSessionTools.has(tn)) { ta.sessions.add(jobCidLower); seenSessionTools.add(tn); }
            if (metaHint) {
              metaHint.toolNames.add(tn);
              metaHint.toolCounts.set(tn, (metaHint.toolCounts.get(tn) || 0) + 1);
              const bucketIdx = classifyBillingToolBucket(tn);
              if (bucketIdx >= 0) {
                let db = metaHint.toolBucketsByDate.get(dateKey);
                if (!db) { db = [0, 0, 0, 0]; metaHint.toolBucketsByDate.set(dateKey, db); }
                db[bucketIdx] += 1;
              }
            }
            ta.byDate[dateKey] = (ta.byDate[dateKey] || 0) + 1;
          }
        }
        if (Array.isArray(rec.commandPrograms)) {
          for (const cp of rec.commandPrograms) {
            if (!isCommandProgramName(cp)) continue;
            let ca = crossCmdAgg.get(cp);
            if (!ca) { ca = { program: cp, count: 0, sessions: new Set(), byDate: {} }; crossCmdAgg.set(cp, ca); }
            ca.count++;
            if (jobCidLower && !seenSessionCommands.has(cp)) { ca.sessions.add(jobCidLower); seenSessionCommands.add(cp); }
            if (metaHint) {
              metaHint.commandPrograms.add(cp);
              metaHint.commandCounts.set(cp, (metaHint.commandCounts.get(cp) || 0) + 1);
              metaHint.cmdCountByDate.set(dateKey, (metaHint.cmdCountByDate.get(dateKey) || 0) + 1);
            }
            ca.byDate[dateKey] = (ca.byDate[dateKey] || 0) + 1;
          }
        }
        if (Array.isArray(rec.skillNames)) {
          for (const sk of rec.skillNames) {
            let sa = crossSkillAgg.get(sk);
            if (!sa) { sa = { name: sk, count: 0, sessions: new Set(), byDate: {} }; crossSkillAgg.set(sk, sa); }
            sa.count++;
            if (jobCidLower && !seenSessionSkills.has(sk)) { sa.sessions.add(jobCidLower); seenSessionSkills.add(sk); }
            if (metaHint) {
              metaHint.skillNames.add(sk);
              metaHint.skillCounts.set(sk, (metaHint.skillCounts.get(sk) || 0) + 1);
              metaHint.skillCountByDate.set(dateKey, (metaHint.skillCountByDate.get(dateKey) || 0) + 1);
            }
            sa.byDate[dateKey] = (sa.byDate[dateKey] || 0) + 1;
          }
        }
        if (!rec.tot || !rec.eventId) continue;

        // 对话分支会在新 cascadeId 中复制分支前的历史步骤：
        // 带显式 responseId/callId 的记录由 seenEvents 按 eventId 精确去重（不同显式 ID 绝不误合并）；
        // 缺失显式 ID（使用 step fallback）的记录按精确时间戳与模型/用量四元组跨会话去重
        const hasExplicitCallId = Boolean(rec._hasExplicitId || rec.responseId);
        const recCw = Math.max(0, Number(rec.cacheCreationInputTokens || 0) || 0);
        const forkFp = (!hasExplicitCallId && rec.created_at && rec.tot > 0)
          ? `${job.source}|${rec.created_at}|${normalizeModelId(rec.model)}|${rec.inp}|${rec.outp}|${rec.cap}|${recCw}|${rec.thinking}`
          : null;
        const forkDup = forkFp ? seenForkFingerprints.get(forkFp) : null;
        if (forkDup && forkDup.cascadeId && rec.cascadeId && forkDup.cascadeId !== rec.cascadeId) {
          continue;
        }

        const existingReq = seenEvents.get(rec.eventId);
        if (existingReq) {
          // 跨根/流式重复事件不重复累加 Token；仅当新行包含更完整用量、流式终态或更优模型标识时就地更新原记录
          const prevCw = Math.max(0, Number(existingReq.cacheCreationInputTokens || 0) || 0);
          const effCw = Math.max(prevCw, recCw);
          const effRecTot = Math.max(rec.tot, rec.inp + rec.cap + effCw + rec.outp);
          const isUsageUpdated = (
            effRecTot > existingReq.totalTokens ||
            effCw > prevCw ||
            (effRecTot === existingReq.totalTokens && rec.outp > existingReq.outputTokens) ||
            (existingReq.status === 'streaming' && rec.status === 'final' && effRecTot >= existingReq.totalTokens)
          );
          if (isUsageUpdated) {
            existingReq.inputTokens = rec.inp;
            existingReq.cacheTokens = rec.cap;
            existingReq.cacheReadTokens = rec.cap;
            if (effCw > 0) existingReq.cacheCreationInputTokens = effCw;
            existingReq.outputTokens = rec.outp;
            existingReq.thinkingTokens = rec.thinking;
            existingReq.totalTokens = effRecTot;
            existingReq.status = rec.status || existingReq.status;
            existingReq.date = dateKey;
            if (rec.created_at) existingReq.created_at = rec.created_at;
            existingReq.timestamp = parsedDate.getTime();
          }
          if (getCollectorModelRank(rec.model) > getCollectorModelRank(existingReq.model)) {
            existingReq.model = rec.model;
            existingReq.modelKey = normalizeModelId(rec.model);
          }
          if (isUsageUpdated || getCollectorModelRank(rec.model) >= getCollectorModelRank(existingReq.model)) {
            const enrichedCost = calculateRequestApiCost(existingReq);
            existingReq.isPriced = enrichedCost.isPriced;
            existingReq.costUSD = enrichedCost.costUSD ?? 0;
          }
          if (!existingReq.requestedModel && rec.requestedModel) existingReq.requestedModel = rec.requestedModel;
          if (!existingReq.modelExactId && rec.modelExactId) existingReq.modelExactId = rec.modelExactId;
          if (!existingReq.modelLabel && rec.modelLabel) existingReq.modelLabel = rec.modelLabel;
          if (existingReq.ttftSec == null && rec.ttftSec != null) existingReq.ttftSec = rec.ttftSec;
          if (existingReq.streamingSec == null && rec.streamingSec != null) existingReq.streamingSec = rec.streamingSec;
          if (existingReq.durationSec == null && (existingReq.ttftSec != null || existingReq.streamingSec != null)) {
            const dSum = (existingReq.ttftSec != null && existingReq.streamingSec != null)
              ? Number((Number(existingReq.ttftSec) + Number(existingReq.streamingSec)).toFixed(4))
              : Number((existingReq.streamingSec ?? existingReq.ttftSec));
            if (Number.isFinite(dSum) && dSum > 0) existingReq.durationSec = dSum;
          }
          if (existingReq.tps == null && existingReq.outputTokens > 0 && existingReq.durationSec > 0) {
            existingReq.tps = Number((existingReq.outputTokens / existingReq.durationSec).toFixed(1));
          }
          if (existingReq.streamingTps == null && existingReq.outputTokens > 0 && existingReq.streamingSec > 0) {
            existingReq.streamingTps = Number((existingReq.outputTokens / existingReq.streamingSec).toFixed(1));
          }
          // 若两个不同 convDir 下的非 UUID 同名会话共享同一真实 responseId（非 step 拼接键），证明是同一镜像会话
          if (
            !String(rec.eventId).includes('#') &&
            existingReq.source === job.source &&
            existingReq._convDirNorm &&
            jobConvNorm &&
            existingReq._convDirNorm !== jobConvNorm &&
            existingReq.cascadeId &&
            existingReq.cascadeId === rec.cascadeId &&
            !UUID_SESSION_FILE_RE.test(`${rec.cascadeId}.db`)
          ) {
            const baseLower = String(rec.cascadeId).toLowerCase();
            const mirrorKey = `${job.source}|${jobConvNorm}|${baseLower}`;
            const convDirSet = nonUuidConvDirsBySource[job.source]?.get(baseLower);
            if (convDirSet && convDirSet.has(existingReq._convDirNorm) && convDirSet.has(jobConvNorm) && !seenEvents.has(`__mirror_dedup:${mirrorKey}`)) {
              seenEvents.set(`__mirror_dedup:${mirrorKey}`, true);
              if (job.source === 'cli' && cliPbCount > 1) cliPbCount--;
              else if (job.source === 'desktop' && desktopPbCount > 1) desktopPbCount--;
            }
          }
          continue;
        }

        const srcMap = scannedBySource[job.source] || scannedBySource.desktop;
        if (!srcMap[dateKey]) {
          srcMap[dateKey] = { total: 0, input: 0, output: 0, cache: 0, steps: 0 };
        }
        srcMap[dateKey].total += rec.tot;
        srcMap[dateKey].input += rec.inp;
        srcMap[dateKey].output += rec.outp;
        srcMap[dateKey].cache += rec.cap;
        srcMap[dateKey].steps += 1;

        const modelKey = normalizeModelId(rec.model);
        const recTtft = (rec.ttftSec != null && Number.isFinite(Number(rec.ttftSec)) && Number(rec.ttftSec) >= 0)
          ? Number(Number(rec.ttftSec).toFixed(4))
          : null;
        const recStream = (rec.streamingSec != null && Number.isFinite(Number(rec.streamingSec)) && Number(rec.streamingSec) >= 0)
          ? Number(Number(rec.streamingSec).toFixed(4))
          : null;
        const recDuration = (recTtft !== null && recStream !== null)
          ? Number((recTtft + recStream).toFixed(4))
          : (recStream !== null && recStream > 0 ? recStream : (recTtft !== null && recTtft > 0 ? recTtft : null));
        const recTps = (rec.outp > 0 && recDuration !== null && recDuration > 0)
          ? Number((rec.outp / recDuration).toFixed(1))
          : null;
        const recStreamingTps = (rec.outp > 0 && recStream !== null && recStream > 0)
          ? Number((rec.outp / recStream).toFixed(1))
          : null;
        const reqObj = {
          callId: rec.eventId,
          ...(rec.responseId ? { responseId: rec.responseId } : {}),
          source: job.source,
          _convDirNorm: jobConvNorm,
          cascadeId: rec.cascadeId,
          stepIndex: rec.stepIndex,
          ...(rec.requestedModel ? { requestedModel: rec.requestedModel } : {}),
          model: rec.model,
          ...(rec.modelExactId ? { modelExactId: rec.modelExactId } : {}),
          ...(rec.modelLabel ? { modelLabel: rec.modelLabel } : {}),
          ...(recTtft !== null ? { ttftSec: recTtft } : {}),
          ...(recStream !== null ? { streamingSec: recStream } : {}),
          ...(recDuration !== null ? { durationSec: recDuration } : {}),
          ...(recTps !== null ? { tps: recTps } : {}),
          ...(recStreamingTps !== null ? { streamingTps: recStreamingTps } : {}),
          ...(rec.error ? { error: rec.error } : {}),
          ...(rec.parentCascadeId ? { parentCascadeId: rec.parentCascadeId } : {}),
          ...(rec.subagentType ? { subagentType: rec.subagentType } : {}),
          modelKey,
          inputTokens: rec.inp,
          cacheTokens: rec.cap,
          cacheReadTokens: rec.cap,
          ...(recCw > 0 ? { cacheCreationInputTokens: recCw } : {}),
          outputTokens: rec.outp,
          thinkingTokens: rec.thinking,
          totalTokens: rec.tot,
          status: rec.status || 'final',
          isEstimated: false,
          date: dateKey,
          dateSource: 'transcript',
          dateIsProvisional: false,
          created_at: rec.created_at || null,
          timestamp: parsedDate.getTime()
        };
        const costCalc = calculateRequestApiCost(reqObj);
        reqObj.isPriced = costCalc.isPriced;
        reqObj.costUSD = costCalc.costUSD ?? 0;

        seenEvents.set(rec.eventId, reqObj);
        if (forkFp && !seenForkFingerprints.has(forkFp)) {
          seenForkFingerprints.set(forkFp, reqObj);
        }
        recentRequests.push(reqObj);
      }
    } catch { }
  }

  // 6. 自动识别套餐、加载归属窗口并先与既有持久化账本对齐，再由联合调用集合计算分来源与分日汇总（避免删除会话导致用量缺失）
  const now = new Date();
  const todayKey = formatLocalDateKey(now);
  const monthPrefix = todayKey.slice(0, 7);
  const yearPrefix = todayKey.slice(0, 4);

  const totalConversations = Math.max(
    legacyV1Archive.maxConversations || 0,
    transcriptJobs.length,
    desktopPbCount + cliPbCount
  );

  // 7. 自动识别套餐与用户自定义设置合并（实际读取优先于自定义优先于未知）
  let livePlanStatus = Object.prototype.hasOwnProperty.call(extraContext, 'livePlanStatus')
    ? extraContext.livePlanStatus
    : await fetchUserStatusFromHost(options);
  // 宿主不可达时回落到归档里的「原始」状态（而不是已合并自定义设置的结果），
  // 保证同一份数据重复采集得到完全相同的 planStatus / rawPlanStatus 与 revision 指纹
  let livePlanStatusFromArchive = false;
  if (!livePlanStatus) {
    livePlanStatus = archiveV2.rawPlanStatus || archiveV2.planStatus || parseUserPlanStatus(null);
    livePlanStatusFromArchive = Boolean(archiveV2.rawPlanStatus || archiveV2.planStatus);
  }

  const customSettingsAll = loadCustomPlanSettings(agDir, { readOnly: Boolean(options.readOnly) });
  const currentAccountKey = livePlanStatus?.email || archiveV2.planStatus?.email || null;
  const currentCustom = resolveAccountCustomPlan(customSettingsAll, currentAccountKey);

  const effectivePlanStatus = resolveEffectivePlanStatus(livePlanStatus, currentCustom, {
    cachedLivePlan: livePlanStatusFromArchive ? null : archiveV2.planStatus,
    currentEmail: currentAccountKey
  });

  // 加载可用于历史补扫归属校验的账号活跃时段（仅在使用默认宿主目录或显式传入时读取，隔离测试不读宿主真实账号）
  let sessionWindowsForHistory = Array.isArray(extraContext.accountSessions)
    ? extraContext.accountSessions
    : (Array.isArray(options.accountSessions) ? options.accountSessions : null);
  let hasRealAccountStore = false;
  if (!sessionWindowsForHistory || !options.skipAutoRepair) {
    try {
      const defaultAgDir = path.resolve(path.join(os.homedir(), '.gemini', 'antigravity'));
      const isDefaultHostAg = path.resolve(agDir) === defaultAgDir;
      if (isDefaultHostAg || options.stateDir) {
        const { getStateDir } = require('./asar-engine');
        const stDir = options.stateDir || getStateDir();
        const acctStorePath = path.join(stDir, 'accounts_v1.json');
        if (fs.existsSync(acctStorePath)) {
          hasRealAccountStore = true;
          const parsedAcct = JSON.parse(fs.readFileSync(acctStorePath, 'utf8'));
          if (!sessionWindowsForHistory && Array.isArray(parsedAcct?.accountSessions) && parsedAcct.accountSessions.length > 0) {
            sessionWindowsForHistory = parsedAcct.accountSessions;
          }
        }
      } else if (Array.isArray(options.accountSessions) && options.accountSessions.length > 0) {
        hasRealAccountStore = true;
      }
    } catch { }
  }

  // 在任何 transcript 对齐或富化写入覆盖之前，先清理历史堆积的旧版本备份，并对未经历最新归属版本校验的账本执行幂等纠偏
  if (!options.readOnly && !options.skipAutoRepair && (!options.fs || options.fs === fs)) {
    try {
      cleanupUpgradeLedgerBackups({
        agDir,
        stateDir: options.stateDir || null,
        keep: 1
      });
    } catch { }
  }
  const ledgerReadOpt = options.readOnly ? { readOnly: true } : undefined;
  const resolvedPrimaryLedgerPath = path.resolve(getPricingLedgerPath(agDir));
  const loadColdArchiveCallsMap = () => {
    if (options.fs || isFsMonkeyPatched() || options.disableSqlite) return null;
    try {
      return loadColdArchiveCallsCachedSync(resolvedPrimaryLedgerPath);
    } catch { }
    return null;
  };
  const mergeWithColdArchiveCalls = (hotCalls, coldCalls) => {
    if (!coldCalls || typeof coldCalls !== 'object') return hotCalls || {};
    let hasColdEntry = false;
    for (const _ck in coldCalls) {
      if (Object.prototype.hasOwnProperty.call(coldCalls, _ck)) {
        hasColdEntry = true;
        break;
      }
    }
    if (!hasColdEntry) return hotCalls || {};
    const combined = { ...(hotCalls || {}) };
    for (const k in coldCalls) {
      if (!Object.prototype.hasOwnProperty.call(coldCalls, k)) continue;
      if (!Object.prototype.hasOwnProperty.call(combined, k)) {
        combined[k] = coldCalls[k];
      }
    }
    return combined;
  };
  const coldArchiveCallsMap = loadColdArchiveCallsMap();
  let initialCallsMap = loadPricingLedger(agDir, ledgerReadOpt).calls || {};
  if (!options.readOnly && hasRealAccountStore && !options.skipAutoRepair && (!options.fs || options.fs === fs)) {
    try {
      const nowForRepair = Date.now();
      let needsAttributionRepair = false;
      for (const k in initialCallsMap) {
        if (!Object.prototype.hasOwnProperty.call(initialCallsMap, k)) continue;
        const rec = initialCallsMap[k];
        if (
          rec &&
          typeof rec === 'object' &&
          rec.attributionRepairVersion !== CURRENT_ATTRIBUTION_REPAIR_VERSION &&
          isValidAccountScopeKey(rec.accountScopeKey) &&
          rec.accountAttributionConfidence !== 'unattributed' &&
          !isLiveProtectedAttributionRecord(rec, nowForRepair)
        ) {
          needsAttributionRepair = true;
          break;
        }
      }
      if (needsAttributionRepair) {
        await repairAndMigrateAccountLedgerAsync({
          agDir,
          stateDir: options.stateDir || null,
          accountSessions: Array.isArray(sessionWindowsForHistory) ? sessionWindowsForHistory : []
        });
        initialCallsMap = loadPricingLedger(agDir, ledgerReadOpt).calls || {};
      }
    } catch { }
  }
  const initialCallsWithCold = mergeWithColdArchiveCalls(initialCallsMap, coldArchiveCallsMap);
  initialCallsMap = initialCallsWithCold;

  // 8. 结合持久化逐请求账本与本次扫描调用：先与既有账本做双阶段 1-to-1 对齐与富化，再将所有未匹配的真实扫描调用（含未计价模型）落盘保留
  const normalizeAlignSource = (src) => {
    const s = String(src || '').trim().toLowerCase();
    return s || 'desktop';
  };
  const matchedTranscriptReqs = new Set();
  const matchedLedgerKeys = new Set();
  const callEffectiveDate = new Map();
  const reqsByCallId = new Map();
  const reqsByStepKey = new Map();

  for (const r of recentRequests) {
    if (r.callId) {
      const rId = String(r.callId);
      let list = reqsByCallId.get(rId);
      if (!list) { list = []; reqsByCallId.set(rId, list); }
      list.push(r);
    }
    if (r.cascadeId && r.stepIndex !== null && r.stepIndex !== undefined) {
      const sKey = `${normalizeAlignSource(r.source)}:${String(r.cascadeId).toLowerCase()}#${r.stepIndex}`;
      let list = reqsByStepKey.get(sKey);
      if (!list) { list = []; reqsByStepKey.set(sKey, list); }
      list.push(r);
    }
  }

  // 统计每个 (source, cascadeId, stepIndex) 上的非合成账本调用数量，避免同步骤多条独立 responseId 错绑其它调用的用量；
  // 稳态无新扫描请求时直接短路跳过 3 次全表遍历与测速数组排序，削峰万级大账本刷新开销
  const realLedgerCountByStepKey = new Map();
  const speedLimitPerModel = MAX_SPEED_SAMPLES_PER_MODEL || 200;
  const speedSampleMinTsByModel = new Map();
  if (recentRequests.length > 0) {
    const speedBuckets = new Map();
    for (const ledgerKey in initialCallsMap) {
      if (!Object.prototype.hasOwnProperty.call(initialCallsMap, ledgerKey)) continue;
      const c = initialCallsMap[ledgerKey];
      if (!c) continue;
      if (hasSpeedMetrics(c)) {
        const exactKey = String(c.modelExactId || resolveStableModelId(c) || c.model || '').trim().toLowerCase();
        if (exactKey) {
          let tsList = speedBuckets.get(exactKey);
          if (!tsList) { tsList = []; speedBuckets.set(exactKey, tsList); }
          tsList.push(getCallSortTimestamp(c));
        }
      }
      if (!c.cascadeId) continue;
      const cidKey = String(c.callId || ledgerKey);
      if (isStepFallbackCallId(ledgerKey, c.cascadeId) || isStepFallbackCallId(cidKey, c.cascadeId)) continue;
      const cSrc = normalizeAlignSource(c.source);
      const cCid = String(c.cascadeId).toLowerCase();
      for (const stIdx of extractCallStepNumbers(c, ledgerKey)) {
        const sKey = `${cSrc}:${cCid}#${stIdx}`;
        realLedgerCountByStepKey.set(sKey, (realLedgerCountByStepKey.get(sKey) || 0) + 1);
      }
    }
    for (const [mKey, tsList] of speedBuckets.entries()) {
      if (tsList.length >= speedLimitPerModel) {
        tsList.sort((a, b) => b - a);
        speedSampleMinTsByModel.set(mKey, tsList[speedLimitPerModel - 1] || 0);
      }
    }
  } else {
    incrementalReadStats.historyLedgerAlignShortCircuits = (incrementalReadStats.historyLedgerAlignShortCircuits || 0) + 1;
  }

  const takeUnmatchedReq = (list, predicate = null) => {
    if (!list) return null;
    for (const item of list) {
      if (matchedTranscriptReqs.has(item)) continue;
      if (predicate && !predicate(item)) continue;
      matchedTranscriptReqs.add(item);
      return item;
    }
    return null;
  };

  // 严格规则：仅允许“合成键 <-> 真实 ID”（或合成键之间）通过 stepIndex / 用量指纹兜底关联，不要两条不同真实 ID 跨绑
  const canFallbackLink = (ledgerKey, c, cidKey, reqItem) => {
    const cIsFallback = isStepFallbackCallId(ledgerKey, c.cascadeId) || isStepFallbackCallId(cidKey, c.cascadeId);
    const rId = String(reqItem.callId || '');
    const rIsFallback = !rId || isStepFallbackCallId(rId, reqItem.cascadeId);
    return cIsFallback || rIsFallback;
  };

  const ledgerEnrichmentCalls = [];
  const inMemoryEnrichments = new Map();
  const matchedReqByCallKey = new Map();

  const applyTranscriptMatch = (ledgerKey, c, cidKey, matched) => {
    const cIsFallback = isStepFallbackCallId(ledgerKey, c.cascadeId) || isStepFallbackCallId(cidKey, c.cascadeId);
    const mId = String(matched.callId || '');
    const mIsFallback = !mId || isStepFallbackCallId(mId, matched.cascadeId);
    const targetCallId = (cIsFallback && !mIsFallback) ? mId : cidKey;

    matchedReqByCallKey.set(ledgerKey, matched);
    if (targetCallId) matchedReqByCallKey.set(targetCallId, matched);

    const uC = getCallTokenBreakdown(c);
    const merged = mergeSameCallRecords(c, matched, targetCallId, null, false, true);
    const uMerged = getCallTokenBreakdown(merged);

    const keyChanged = targetCallId !== ledgerKey;
    const modelEnriched = getCollectorModelRank(merged.model) > getCollectorModelRank(c.model);
    const usageEnriched = uMerged.tot > uC.tot
      || uMerged.cacheWrite > uC.cacheWrite
      || (uMerged.tot === uC.tot && uMerged.out > uC.out);
    const stepEnriched = (c.stepIndex === null || c.stepIndex === undefined) && merged.stepIndex !== null && merged.stepIndex !== undefined;
    const cascadeEnriched = !c.cascadeId && Boolean(merged.cascadeId);
    const dateEnriched = String(c.date || '') !== String(merged.date || '')
      || String(c.created_at || '') !== String(merged.created_at || '')
      || Boolean(c.dateIsProvisional) !== Boolean(merged.dateIsProvisional);
    const statusEnriched = String(c.status || '') !== String(merged.status || '');
    const pricingEnriched = Boolean(c.isPriced) !== Boolean(merged.isPriced) || Number(c.costUSD || 0) !== Number(merged.costUSD || 0);
    const mergedExactKey = String(merged.modelExactId || resolveStableModelId(merged) || merged.model || '').trim().toLowerCase();
    const speedCutoffTs = mergedExactKey ? (speedSampleMinTsByModel.get(mergedExactKey) ?? 0) : 0;
    const withinSpeedWindow = !speedCutoffTs || getCallSortTimestamp(merged) >= speedCutoffTs;
    const speedEnriched = withinSpeedWindow && (
      (c.ttftSec == null && merged.ttftSec != null)
      || (c.streamingSec == null && merged.streamingSec != null)
      || (c.durationSec == null && merged.durationSec != null)
      || (c.streamingSec == null && merged.streamingSec != null && Number(merged.durationSec) > Number(c.durationSec || 0))
      || (c.tps == null && merged.tps != null)
      || (c.streamingTps == null && merged.streamingTps != null)
    );

    if (keyChanged || modelEnriched || usageEnriched || stepEnriched || cascadeEnriched || dateEnriched || statusEnriched || pricingEnriched || speedEnriched) {
      ledgerEnrichmentCalls.push(merged);
      inMemoryEnrichments.set(ledgerKey, { targetCallId, merged });
    }
    const effectiveDateVal = merged.date || matched.date || c.date || null;
    matchedLedgerKeys.add(ledgerKey);
    callEffectiveDate.set(ledgerKey, effectiveDateVal);
    if (targetCallId !== ledgerKey) {
      matchedLedgerKeys.add(targetCallId);
      callEffectiveDate.set(targetCallId, effectiveDateVal);
    }
  };

  // Pass 1A: 优先在全量账本记录上完成精确 callId 对齐，避免同键记录被其它同步骤记录抢先消费
  const unmatchedAfterExactId = [];
  if (recentRequests.length > 0) {
    for (const ledgerKey in initialCallsMap) {
      if (!Object.prototype.hasOwnProperty.call(initialCallsMap, ledgerKey)) continue;
      const c = initialCallsMap[ledgerKey];
      if (!c) continue;
      const cidKey = String(c.callId || ledgerKey);
      let matched = takeUnmatchedReq(reqsByCallId.get(cidKey));
      if (!matched && cidKey !== ledgerKey) {
        matched = takeUnmatchedReq(reqsByCallId.get(ledgerKey));
      }
      if (matched) {
        applyTranscriptMatch(ledgerKey, c, cidKey, matched);
      } else {
        unmatchedAfterExactId.push([ledgerKey, c]);
      }
    }
  }

  // Pass 1B: 跨键 stepIndex 对齐（同步骤出现多条调用或回退重发时强制精确三元组+时间窗，阻止宽松合并撞车）
  const unmatchedLedgerPass2 = [];
  for (const [ledgerKey, c] of unmatchedAfterExactId) {
    const cidKey = String(c.callId || ledgerKey);
    let matched = null;
    if (c.cascadeId) {
      const cSrc = normalizeAlignSource(c.source);
      const cCid = String(c.cascadeId).toLowerCase();
      const candSteps = extractCallStepNumbers(c, ledgerKey);
      const uC = getCallTokenBreakdown(c);
      const parsedLedgerFb = parseStepFallbackKey(ledgerKey, c.cascadeId) || parseStepFallbackKey(cidKey, c.cascadeId);
      for (const stIdx of candSteps) {
        const sKey = `${cSrc}:${cCid}#${stIdx}`;
        const stepList = reqsByStepKey.get(sKey) || [];
        const multiRealAtStep = (realLedgerCountByStepKey.get(sKey) || 0) > 1 || stepList.length > 1 || Boolean(parsedLedgerFb?.variantSuffix);
        if (multiRealAtStep && (uC.inp + uC.cacheWrite + uC.cap + uC.out) > 0) {
          matched = takeUnmatchedReq(stepList, (item) => {
            if (!canFallbackLink(ledgerKey, c, cidKey, item)) return false;
            if (!areCallRecordsModelCompatible(c, item)) return false;
            if (!areLedgerCallTimestampsCompatible(c, item)) return false;
            const uItem = getCallTokenBreakdown(item);
            return uItem.inp === uC.inp
              && uItem.cacheWrite === uC.cacheWrite
              && uItem.cap === uC.cap
              && uItem.out === uC.out;
          });
        } else if (!multiRealAtStep) {
          const cIsFallback = isStepFallbackCallId(ledgerKey, c.cascadeId) || isStepFallbackCallId(cidKey, c.cascadeId);
          matched = takeUnmatchedReq(stepList, (item) => {
            if (!canFallbackLink(ledgerKey, c, cidKey, item)) return false;
            if (!areLedgerCallTimestampsCompatible(c, item)) return false;
            const rId = String(item.callId || '');
            const rIsFallback = !rId || isStepFallbackCallId(rId, item.cascadeId);
            return (cIsFallback && !rIsFallback)
              ? isConfirmableSingleStepMatch(item, c)
              : isConfirmableSingleStepMatch(c, item);
          });
        }
        if (matched) break;
      }
    }
    if (matched) {
      applyTranscriptMatch(ledgerKey, c, cidKey, matched);
    } else {
      unmatchedLedgerPass2.push([ledgerKey, c]);
    }
  }

  // Pass 2: 兼容尚未记录 stepIndex 的历史账本条目，按同会话精确非零用量指纹 + 兼容模型双边唯一（1-to-1）匹配
  if (unmatchedLedgerPass2.length) {
    const reqsByUsageKey = new Map();
    for (const r of recentRequests) {
      if (matchedTranscriptReqs.has(r) || !r.cascadeId) continue;
      const uR = getCallTokenBreakdown(r);
      if (uR.inp + uR.cacheWrite + uR.cap + uR.out <= 0) continue;
      const uKey = `${normalizeAlignSource(r.source)}:${String(r.cascadeId).toLowerCase()}:${uR.inp}:${uR.cacheWrite}:${uR.cap}:${uR.out}`;
      let list = reqsByUsageKey.get(uKey);
      if (!list) { list = []; reqsByUsageKey.set(uKey, list); }
      list.push(r);
    }
    const ledgerCandsByUsageKey = new Map();
    for (const [ledgerKey, c] of unmatchedLedgerPass2) {
      if (!c.cascadeId) continue;
      if (c.stepIndex !== null && c.stepIndex !== undefined) continue;
      if (extractCallStepNumbers(c, ledgerKey).length > 0) continue;
      const uC = getCallTokenBreakdown(c);
      if (uC.inp + uC.cacheWrite + uC.cap + uC.out <= 0) continue;
      const uKey = `${normalizeAlignSource(c.source)}:${String(c.cascadeId).toLowerCase()}:${uC.inp}:${uC.cacheWrite}:${uC.cap}:${uC.out}`;
      let list = ledgerCandsByUsageKey.get(uKey);
      if (!list) { list = []; ledgerCandsByUsageKey.set(uKey, list); }
      list.push([ledgerKey, c, String(c.callId || ledgerKey)]);
    }
    for (const [uKey, ledgerGroup] of ledgerCandsByUsageKey.entries()) {
      const reqCandidates = (reqsByUsageKey.get(uKey) || []).filter(item => !matchedTranscriptReqs.has(item));
      if (!reqCandidates.length) continue;
      const reqToCompatibleLedgers = new Map();
      const ledgerToCompatibleReqs = new Map();
      for (const lEntry of ledgerGroup) {
        const [ledgerKey, c, cidKey] = lEntry;
        const compatReqs = reqCandidates.filter(
          item => canFallbackLink(ledgerKey, c, cidKey, item) && areCallRecordsModelCompatible(c, item)
        );
        ledgerToCompatibleReqs.set(lEntry, compatReqs);
        for (const rItem of compatReqs) {
          let lList = reqToCompatibleLedgers.get(rItem);
          if (!lList) { lList = []; reqToCompatibleLedgers.set(rItem, lList); }
          lList.push(lEntry);
        }
      }
      for (const lEntry of ledgerGroup) {
        const compatReqs = ledgerToCompatibleReqs.get(lEntry) || [];
        if (compatReqs.length !== 1) continue;
        const targetReq = compatReqs[0];
        if ((reqToCompatibleLedgers.get(targetReq) || []).length !== 1) continue;
        if (matchedTranscriptReqs.has(targetReq)) continue;
        matchedTranscriptReqs.add(targetReq);
        const [ledgerKey, c, cidKey] = lEntry;
        applyTranscriptMatch(ledgerKey, c, cidKey, targetReq);
      }
    }
  }

  // 向账本写入既有记录的富化更新（补齐 model / 最新完整用量 / stepIndex）以及未匹配的真实扫描调用：
  // 已计价模型、带显式 responseId、或带有明确模型名的调用落盘至 pricing_ledger_v1.json；
  // 缺模型且无 responseId 的 provisional fallback 暂不落盘（避免污染 RPC 对账门禁），其已删会话保留由 archiveV2.unpersistedBySource 接管
  const unmatchedTranscriptReqsToPersist = recentRequests.filter(r => {
    if (matchedTranscriptReqs.has(r) || !r.callId || isSyntheticCall(r.callId, r)) return false;
    const rCw = Math.max(0, Number(r.cacheCreationInputTokens ?? r.cache_creation_input_tokens ?? r.cache_creation_tokens ?? r.cacheWriteTokens ?? r.cacheCreationTokens ?? r.cacheWrite ?? 0) || 0);
    const hasUsage = (r.totalTokens > 0) || ((Number(r.inputTokens) || 0) + rCw + (Number(r.cacheTokens ?? r.cacheReadTokens) || 0) + (Number(r.outputTokens) || 0) > 0);
    return hasUsage && (r.isPriced || !isStepFallbackCallId(r.callId, r.cascadeId) || Boolean(r.model && String(r.model).trim()));
  });
  const ledgerUpdates = [
    ...ledgerEnrichmentCalls,
    ...unmatchedTranscriptReqsToPersist.map(r => (r.fromTranscriptScan ? r : { ...r, fromTranscriptScan: true }))
  ];
  if (!options.readOnly && ledgerUpdates.length) {
    await recordModelCallsLockedAsync(ledgerUpdates, {
      agDir,
      trustTranscriptDate: true,
      ...(sessionWindowsForHistory ? { accountSessions: sessionWindowsForHistory } : {})
    });
  }

  const baseEffectiveCalls = (!options.readOnly && ledgerUpdates.length)
    ? mergeWithColdArchiveCalls(loadPricingLedger(agDir, ledgerReadOpt).calls || {}, coldArchiveCallsMap)
    : initialCallsMap;
  const effectiveCallsMap = inMemoryEnrichments.size > 0
    ? { ...baseEffectiveCalls }
    : baseEffectiveCalls;
  for (const [origKey, { targetCallId, merged }] of inMemoryEnrichments.entries()) {
    if (effectiveCallsMap[targetCallId]) {
      const diskRec = effectiveCallsMap[targetCallId];
      const nextMerged = mergeSameCallRecords(diskRec, merged, targetCallId, merged.stepIndex, false, true);
      if (diskRec.attributionRepairVersion === CURRENT_ATTRIBUTION_REPAIR_VERSION) {
        nextMerged.attributionRepairVersion = diskRec.attributionRepairVersion;
        if (diskRec.accountAttributionConfidence === 'unattributed') {
          delete nextMerged.accountScopeKey;
          delete nextMerged.accountAttributionEvidence;
          nextMerged.accountAttributionConfidence = 'unattributed';
          if (diskRec.unattributedReason) nextMerged.unattributedReason = diskRec.unattributedReason;
        } else if (isValidAccountScopeKey(diskRec.accountScopeKey)) {
          nextMerged.accountScopeKey = diskRec.accountScopeKey;
          nextMerged.accountAttributionConfidence = diskRec.accountAttributionConfidence;
          if (diskRec.accountAttributionEvidence) nextMerged.accountAttributionEvidence = diskRec.accountAttributionEvidence;
        }
      }
      effectiveCallsMap[targetCallId] = nextMerged;
    } else if (effectiveCallsMap[origKey]) {
      if (targetCallId !== origKey) delete effectiveCallsMap[origKey];
      effectiveCallsMap[targetCallId] = merged;
    }
  }

  const finalRealKeysByStep = new Map();
  if (unmatchedTranscriptReqsToPersist.length > 0) {
    for (const ledgerKey in effectiveCallsMap) {
      if (!Object.prototype.hasOwnProperty.call(effectiveCallsMap, ledgerKey)) continue;
      const c = effectiveCallsMap[ledgerKey];
      if (!c || !c.cascadeId) continue;
      if (isStepFallbackCallId(ledgerKey, c.cascadeId)) continue;
      const src = normalizeAlignSource(c.source);
      const cid = String(c.cascadeId).toLowerCase();
      for (const st of extractCallStepNumbers(c, ledgerKey)) {
        const sKey = `${src}:${cid}#${st}`;
        let list = finalRealKeysByStep.get(sKey);
        if (!list) { list = []; finalRealKeysByStep.set(sKey, list); }
        list.push(ledgerKey);
      }
    }
  }
  for (const r of unmatchedTranscriptReqsToPersist) {
    const rKey = String(r.callId);
    let persistedKey = effectiveCallsMap[rKey] ? rKey : null;
    const parsedRFb = parseStepFallbackKey(rKey, r.cascadeId);
    if (!persistedKey && parsedRFb && r.cascadeId && r.stepIndex !== null && r.stepIndex !== undefined) {
      const sKey = `${normalizeAlignSource(r.source)}:${String(r.cascadeId).toLowerCase()}#${r.stepIndex}`;
      const stepSiblingCount = (reqsByStepKey.get(sKey) || []).length;
      const cands = (finalRealKeysByStep.get(sKey) || [])
        .filter(k => effectiveCallsMap[k] && areCallRecordsModelCompatible(effectiveCallsMap[k], r));
      if (cands.length === 1 && stepSiblingCount <= 1 && !parsedRFb.variantSuffix) {
        if (isConfirmableSingleStepMatch(effectiveCallsMap[cands[0]], r) && areLedgerCallTimestampsCompatible(effectiveCallsMap[cands[0]], r)) {
          persistedKey = cands[0];
        }
      } else if (cands.length >= 1) {
        const uR = getCallTokenBreakdown(r);
        if (uR.inp + uR.cap + uR.out > 0) {
          const exact = cands.filter(k => {
            const uK = getCallTokenBreakdown(effectiveCallsMap[k]);
            return uK.inp === uR.inp && uK.cap === uR.cap && uK.out === uR.out && areLedgerCallTimestampsCompatible(effectiveCallsMap[k], r);
          });
          if (exact.length === 1) persistedKey = exact[0];
        }
      }
    }
    if (!persistedKey && !isSyntheticCall(rKey, r)) {
      effectiveCallsMap[rKey] = r;
      persistedKey = rKey;
    }
    if (persistedKey) {
      matchedTranscriptReqs.add(r);
      matchedLedgerKeys.add(persistedKey);
      callEffectiveDate.set(persistedKey, r.date || effectiveCallsMap[persistedKey].date || null);
    }
  }

  const customModelsFilePath = resolveCollectorCustomModelsPath(options, { home, agDir });
  // Price the in-memory view only. The on-disk ledger remains the raw usage source.
  const billing = require('./model-pricing');
  let externalModel = () => null;
  try {
    externalModel = billing.index(require('./custom-models').readConfig(customModelsFilePath));
  } catch { /* Non-CV installations can still show native accounting. */ }
  const priceCall=c=>{
    if(!c)return c;
    const model=externalModel(c);
    if(!model)return c;
    const ts=c.timestamp||c.created_at ? getCallSortTimestamp(c) : null;
    const price=billing.quote(model.pricing,c,ts);
    const rawM = String(c.model || '').trim();
    const isOpaqueOrUpgraded = !rawM || /^model_placeholder_/i.test(rawM) || /^cv-[a-f0-9]{20}/i.test(rawM) || Boolean(model.configuredId);
    return {
      ...c,
      accountScopeKey:null,
      accountAttributionConfidence:null,
      externalModel:true,
      billingLabel:model.label,
      ...(isOpaqueOrUpgraded && model.label ? { modelLabel: model.label } : {}),
      ...((!rawM || /^model_placeholder_/i.test(rawM) || /^cv-[a-f0-9]{20}/i.test(rawM)) && model.label ? { model: model.label } : {}),
      priceRules:price?.rules,
      costUSD:price?.costUSD??null,
      isPriced:!!price
    };
  };
  const finalCallsEntries = Object.entries(effectiveCallsMap).map(([key,c])=>[key,priceCall(c)]);
  const mergedCalls = finalCallsEntries.map(([, c]) => c);

  const resolveLedgerCallDate = (ledgerKey, c) => {
    const mapped = callEffectiveDate.get(ledgerKey);
    if (mapped) return String(mapped).slice(0, 10);
    const dInfo = extractNormalizedDateInfo(c);
    if (dInfo.date) return dInfo.date;
    return null;
  };

  // 9. 从权威逐请求联合集合 (会话相关账本记录 + 本次未入盘扫描调用 + 已删会话无模型未入盘基线) 构建分来源日汇总，
  //    并将前序 v1/v2 无逐请求明细历史基线仅在首次迁移时冻结一次，解决删会话吞当日新增与回退双记问题
  const accumulateDailyEntry = (targetMap, dateKey, inp, cap, outp, tot, steps = 1, cw = 0) => {
    if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || tot <= 0) return;
    registerDate(dateKey);
    if (!targetMap[dateKey]) {
      targetMap[dateKey] = { total: 0, input: 0, output: 0, cache: 0, steps: 0 };
    }
    targetMap[dateKey].total += tot;
    targetMap[dateKey].input += inp;
    const safeCw = Math.max(0, Number(cw) || 0);
    if (safeCw > 0) {
      targetMap[dateKey].cacheWrite = (targetMap[dateKey].cacheWrite || 0) + safeCw;
    }
    targetMap[dateKey].output += outp;
    targetMap[dateKey].cache += cap;
    targetMap[dateKey].steps += steps;
  };

  const scannedCascadeKeysBySource = { desktop: new Set(), cli: new Set() };
  for (const job of transcriptJobs) {
    const bm = String(job.path || '').match(/[\\/]brain[\\/]([^\\/]+)[\\/]/i);
    const cidGuess = bm ? bm[1] : path.basename(String(job.path || ''), '.jsonl');
    if (cidGuess) {
      const sBucket = normalizeAlignSource(job.source) === 'cli' ? scannedCascadeKeysBySource.cli : scannedCascadeKeysBySource.desktop;
      sBucket.add(String(cidGuess).toLowerCase());
    }
  }
  for (const r of recentRequests) {
    if (r && r.cascadeId) {
      const sBucket = normalizeAlignSource(r.source) === 'cli' ? scannedCascadeKeysBySource.cli : scannedCascadeKeysBySource.desktop;
      sBucket.add(String(r.cascadeId).toLowerCase());
    }
  }

  const unionBySource = { desktop: {}, cli: {} };
  for (const [ledgerKey, c] of finalCallsEntries) {
    if (!c) continue;
    // 无 cascadeId 且未匹配任何扫描会话、亦非 transcript 来源的孤立测试/手动条目不凭空改变日汇总（保持兼容）
    if (!c.cascadeId && !c.fromTranscriptScan && !matchedLedgerKeys.has(ledgerKey)) continue;
    const effDate = resolveLedgerCallDate(ledgerKey, c);
    if (!effDate || !/^\d{4}-\d{2}-\d{2}$/.test(effDate)) continue;
    const uC = getCallTokenBreakdown(c);
    if (uC.tot <= 0) continue;
    const cSrc = normalizeAlignSource(c.source) === 'cli' ? 'cli' : 'desktop';
    accumulateDailyEntry(unionBySource[cSrc], effDate, uC.inp, uC.cap, uC.out, uC.tot, 1, uC.cacheWrite);
  }

  const nextUnpersistedBySource = { desktop: {}, cli: {} };
  for (const r of recentRequests) {
    if (matchedTranscriptReqs.has(r)) continue;
    const rInp = Number(r.inputTokens) || 0;
    const rCap = Number(r.cacheTokens ?? r.cacheReadTokens ?? 0) || 0;
    const rCw = Math.max(0, Number(r.cacheCreationInputTokens ?? r.cache_creation_input_tokens ?? r.cache_creation_tokens ?? r.cacheWriteTokens ?? 0) || 0);
    const rOut = Number(r.outputTokens) || 0;
    const rTot = Math.max(Number(r.totalTokens) || 0, rInp + rCap + rCw + rOut);
    if (rTot <= 0) continue;
    const rSrc = normalizeAlignSource(r.source) === 'cli' ? 'cli' : 'desktop';
    accumulateDailyEntry(unionBySource[rSrc], r.date, rInp, rCap, rOut, rTot, 1, rCw);
    if (r.cascadeId && r.date && /^\d{4}-\d{2}-\d{2}$/.test(r.date) && !isSyntheticCall(r.callId, r)) {
      const cidLower = String(r.cascadeId).toLowerCase();
      if (!nextUnpersistedBySource[rSrc][cidLower]) nextUnpersistedBySource[rSrc][cidLower] = {};
      accumulateDailyEntry(nextUnpersistedBySource[rSrc][cidLower], r.date, rInp, rCap, rOut, rTot, 1, rCw);
    }
  }

  const preservedUnpersistedDaily = { desktop: {}, cli: {} };
  for (const srcName of ['desktop', 'cli']) {
    const prevUnp = archiveV2.unpersistedBySource?.[srcName];
    if (!prevUnp || typeof prevUnp !== 'object') continue;
    const liveSet = scannedCascadeKeysBySource[srcName];
    for (const [cidLower, dayMap] of Object.entries(prevUnp)) {
      if (liveSet.has(cidLower) || !dayMap || typeof dayMap !== 'object') continue;
      for (const [dk, rec] of Object.entries(dayMap)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dk) || !rec || typeof rec !== 'object') continue;
        const tot = Math.max(0, Number(rec.total) || 0);
        if (tot <= 0) continue;
        const inp = Math.max(0, Number(rec.input) || 0);
        const cw = Math.max(0, Number(rec.cacheWrite ?? rec.cacheCreation ?? 0) || 0);
        const cap = Math.max(0, Number(rec.cache) || 0);
        const outp = Math.max(0, Number(rec.output) || 0);
        const steps = Math.max(1, Number(rec.steps) || 0);
        accumulateDailyEntry(preservedUnpersistedDaily[srcName], dk, inp, cap, outp, tot, steps, cw);
        if (!nextUnpersistedBySource[srcName][cidLower]) nextUnpersistedBySource[srcName][cidLower] = {};
        accumulateDailyEntry(nextUnpersistedBySource[srcName][cidLower], dk, inp, cap, outp, tot, steps, cw);
      }
    }
  }

  const cloneFrozenMap = (srcObj) => {
    const cloned = {};
    if (!srcObj || typeof srcObj !== 'object') return cloned;
    for (const [dk, rec] of Object.entries(srcObj)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dk) || !rec || typeof rec !== 'object') continue;
      const tot = Math.max(0, Number(rec.total) || 0);
      if (tot <= 0) continue;
      const cw = Math.max(0, Number(rec.cacheWrite ?? rec.cacheCreation ?? 0) || 0);
      cloned[dk] = {
        total: tot,
        input: Math.max(0, Number(rec.input) || 0),
        ...(cw > 0 ? { cacheWrite: cw } : {}),
        output: Math.max(0, Number(rec.output) || 0),
        cache: Math.max(0, Number(rec.cache) || 0),
        steps: Math.max(0, Number(rec.steps ?? rec.conversations) || 0)
      };
    }
    return cloned;
  };

  const legacyDaily = legacyV1Archive.dailyMap || {};
  let frozenDesk = {};
  let frozenCli = {};
  let frozenUnalloc = {};
  if (archiveV2.legacyBaselineMigrated === true && archiveV2.frozenLegacyBySource && typeof archiveV2.frozenLegacyBySource === 'object') {
    frozenDesk = cloneFrozenMap(archiveV2.frozenLegacyBySource.desktop);
    frozenCli = cloneFrozenMap(archiveV2.frozenLegacyBySource.cli);
    frozenUnalloc = cloneFrozenMap(archiveV2.frozenLegacyBySource.legacyUnallocated);
  } else {
    const prevDesk = (readV2.exists && readV2.ok && archiveV2.dailyMapBySource?.desktop) ? archiveV2.dailyMapBySource.desktop : {};
    const prevCli = (readV2.exists && readV2.ok && archiveV2.dailyMapBySource?.cli) ? archiveV2.dailyMapBySource.cli : {};
    const migDates = new Set([
      ...Object.keys(legacyDaily),
      ...Object.keys(prevDesk),
      ...Object.keys(prevCli)
    ]);
    for (const k of migDates) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) continue;
      const uD = unionBySource.desktop[k] || { total: 0, input: 0, output: 0, cache: 0, steps: 0 };
      const uC = unionBySource.cli[k] || { total: 0, input: 0, output: 0, cache: 0, steps: 0 };
      const pD = prevDesk[k] || { total: 0, input: 0, output: 0, cache: 0, steps: 0 };
      const pC = prevCli[k] || { total: 0, input: 0, output: 0, cache: 0, steps: 0 };
      const lR = legacyDaily[k] || { total: 0, input: 0, output: 0, cache: 0, steps: 0 };

      const fdTot = Math.max(0, (Number(pD.total) || 0) - uD.total);
      if (fdTot > 0) {
        const fdCw = Math.max(0, Number(pD.cacheWrite ?? pD.cacheCreation ?? 0) - Number(uD.cacheWrite || 0));
        frozenDesk[k] = {
          total: fdTot,
          input: Math.max(0, (Number(pD.input) || 0) - uD.input),
          ...(fdCw > 0 ? { cacheWrite: fdCw } : {}),
          output: Math.max(0, (Number(pD.output) || 0) - uD.output),
          cache: Math.max(0, (Number(pD.cache) || 0) - uD.cache),
          steps: Math.max(0, (Number(pD.steps ?? pD.conversations) || 0) - uD.steps)
        };
      }
      const fcTot = Math.max(0, (Number(pC.total) || 0) - uC.total);
      if (fcTot > 0) {
        const fcCw = Math.max(0, Number(pC.cacheWrite ?? pC.cacheCreation ?? 0) - Number(uC.cacheWrite || 0));
        frozenCli[k] = {
          total: fcTot,
          input: Math.max(0, (Number(pC.input) || 0) - uC.input),
          ...(fcCw > 0 ? { cacheWrite: fcCw } : {}),
          output: Math.max(0, (Number(pC.output) || 0) - uC.output),
          cache: Math.max(0, (Number(pC.cache) || 0) - uC.cache),
          steps: Math.max(0, (Number(pC.steps ?? pC.conversations) || 0) - uC.steps)
        };
      }
      const coveredDeskTot = uD.total + (frozenDesk[k]?.total || 0);
      const coveredCliTot = uC.total + (frozenCli[k]?.total || 0);
      const fuTot = Math.max(0, (Number(lR.total) || 0) - coveredDeskTot - coveredCliTot);
      if (fuTot > 0) {
        const covInp = uD.input + (frozenDesk[k]?.input || 0) + uC.input + (frozenCli[k]?.input || 0);
        const covCw = Number(uD.cacheWrite || 0) + Number(frozenDesk[k]?.cacheWrite || 0) + Number(uC.cacheWrite || 0) + Number(frozenCli[k]?.cacheWrite || 0);
        const covOut = uD.output + (frozenDesk[k]?.output || 0) + uC.output + (frozenCli[k]?.output || 0);
        const covCap = uD.cache + (frozenDesk[k]?.cache || 0) + uC.cache + (frozenCli[k]?.cache || 0);
        const covSteps = uD.steps + (frozenDesk[k]?.steps || 0) + uC.steps + (frozenCli[k]?.steps || 0);
        const fuCw = Math.max(0, Number(lR.cacheWrite ?? lR.cacheCreation ?? 0) - covCw);
        frozenUnalloc[k] = {
          total: fuTot,
          input: Math.max(0, (Number(lR.input) || 0) - covInp),
          ...(fuCw > 0 ? { cacheWrite: fuCw } : {}),
          output: Math.max(0, (Number(lR.output) || 0) - covOut),
          cache: Math.max(0, (Number(lR.cache) || 0) - covCap),
          steps: Math.max(0, (Number(lR.steps ?? lR.conversations) || 0) - covSteps)
        };
      }
    }
  }

  const mergedDesktop = {};
  const mergedCli = {};
  const mergedLegacyUnallocated = {};
  const dailyMapAll = {};
  const allDateKeys = new Set([
    ...Object.keys(unionBySource.desktop),
    ...Object.keys(unionBySource.cli),
    ...Object.keys(preservedUnpersistedDaily.desktop),
    ...Object.keys(preservedUnpersistedDaily.cli),
    ...Object.keys(frozenDesk),
    ...Object.keys(frozenCli),
    ...Object.keys(frozenUnalloc)
  ]);

  let grandTotalTokens = 0, totalInputTokens = 0, totalCacheCreationTokens = 0, totalOutputTokens = 0, totalCacheTokens = 0, totalSteps = 0;
  let todayTokens = 0, monthTokens = 0, yearTokens = 0;
  let currentMonthInput = 0, currentMonthCacheCreation = 0, currentMonthOutput = 0, currentMonthCache = 0, currentMonthSteps = 0;
  let archDeskUncovSteps = 0, archDeskUncovTokens = 0;
  let archCliUncovSteps = 0, archCliUncovTokens = 0;
  let archMonthUncovSteps = 0, archMonthUncovTokens = 0;

  for (const k of Array.from(allDateKeys).sort()) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) continue;
    registerDate(k);
    const uD = unionBySource.desktop[k] || { total: 0, input: 0, cacheWrite: 0, output: 0, cache: 0, steps: 0 };
    const uC = unionBySource.cli[k] || { total: 0, input: 0, cacheWrite: 0, output: 0, cache: 0, steps: 0 };
    const pUD = preservedUnpersistedDaily.desktop[k] || { total: 0, input: 0, cacheWrite: 0, output: 0, cache: 0, steps: 0 };
    const pUC = preservedUnpersistedDaily.cli[k] || { total: 0, input: 0, cacheWrite: 0, output: 0, cache: 0, steps: 0 };
    const fD = frozenDesk[k] || { total: 0, input: 0, cacheWrite: 0, output: 0, cache: 0, steps: 0 };
    const fC = frozenCli[k] || { total: 0, input: 0, cacheWrite: 0, output: 0, cache: 0, steps: 0 };
    const fU = frozenUnalloc[k] || { total: 0, input: 0, cacheWrite: 0, output: 0, cache: 0, steps: 0 };

    const dCw = Number(uD.cacheWrite || 0) + Number(pUD.cacheWrite || 0) + Number(fD.cacheWrite || 0);
    const dTotal = uD.total + pUD.total + fD.total;
    if (dTotal > 0) {
      mergedDesktop[k] = {
        total: dTotal,
        input: uD.input + pUD.input + fD.input,
        ...(dCw > 0 ? { cacheWrite: dCw } : {}),
        output: uD.output + pUD.output + fD.output,
        cache: uD.cache + pUD.cache + fD.cache,
        steps: uD.steps + pUD.steps + fD.steps
      };
    }
    const cCw = Number(uC.cacheWrite || 0) + Number(pUC.cacheWrite || 0) + Number(fC.cacheWrite || 0);
    const cTotal = uC.total + pUC.total + fC.total;
    if (cTotal > 0) {
      mergedCli[k] = {
        total: cTotal,
        input: uC.input + pUC.input + fC.input,
        ...(cCw > 0 ? { cacheWrite: cCw } : {}),
        output: uC.output + pUC.output + fC.output,
        cache: uC.cache + pUC.cache + fC.cache,
        steps: uC.steps + pUC.steps + fC.steps
      };
    }
    if (fU.total > 0) {
      mergedLegacyUnallocated[k] = { ...fU };
    }

    const allCw = dCw + cCw + Number(fU.cacheWrite || 0);
    const dayRec = {
      total: dTotal + cTotal + fU.total,
      input: (uD.input + pUD.input + fD.input) + (uC.input + pUC.input + fC.input) + fU.input,
      ...(allCw > 0 ? { cacheWrite: allCw } : {}),
      output: (uD.output + pUD.output + fD.output) + (uC.output + pUC.output + fC.output) + fU.output,
      cache: (uD.cache + pUD.cache + fD.cache) + (uC.cache + pUC.cache + fC.cache) + fU.cache,
      steps: (uD.steps + pUD.steps + fD.steps) + (uC.steps + pUC.steps + fC.steps) + fU.steps
    };
    dailyMapAll[k] = dayRec;

    grandTotalTokens += dayRec.total;
    totalInputTokens += dayRec.input;
    totalCacheCreationTokens += allCw;
    totalOutputTokens += dayRec.output;
    totalCacheTokens += dayRec.cache;
    totalSteps += dayRec.steps;
    if (k === todayKey) todayTokens += dayRec.total;
    if (k.startsWith(monthPrefix)) {
      monthTokens += dayRec.total;
      currentMonthInput += dayRec.input;
      currentMonthCacheCreation += allCw;
      currentMonthOutput += dayRec.output;
      currentMonthCache += dayRec.cache;
      currentMonthSteps += dayRec.steps;
    }
    if (k.startsWith(yearPrefix)) yearTokens += dayRec.total;

    const fdSteps = fD.total > 0 ? Math.max(1, fD.steps || 0) : 0;
    const fcSteps = fC.total > 0 ? Math.max(1, fC.steps || 0) : 0;
    const fuSteps = fU.total > 0 ? Math.max(1, fU.steps || 0) : 0;
    const pudSteps = pUD.total > 0 ? Math.max(1, pUD.steps || 0) : 0;
    const pucSteps = pUC.total > 0 ? Math.max(1, pUC.steps || 0) : 0;
    archDeskUncovTokens += pUD.total + fD.total + fU.total;
    archDeskUncovSteps += pudSteps + fdSteps + fuSteps;
    archCliUncovTokens += pUC.total + fC.total;
    archCliUncovSteps += pucSteps + fcSteps;
    if (k.startsWith(monthPrefix)) {
      archMonthUncovTokens += pUD.total + pUC.total + fD.total + fC.total + fU.total;
      archMonthUncovSteps += pudSteps + pucSteps + fdSteps + fcSteps + fuSteps;
    }
  }
  if (!earliestDate) earliestDate = todayKey;

  const frozenLegacyBySource = {
    desktop: frozenDesk,
    cli: frozenCli,
    legacyUnallocated: frozenUnalloc
  };

  // 分来源与全量动态统计未被账本覆盖的剩余未计价请求与原因
  const unmatchedRecentUnpriced = recentRequests.filter(r => !matchedTranscriptReqs.has(r) && !r.isPriced);
  const desktopRecentUnpriced = unmatchedRecentUnpriced.filter(r => r.source === 'desktop');
  const cliRecentUnpriced = unmatchedRecentUnpriced.filter(r => normalizeAlignSource(r.source) === 'cli');

  function aggregateUnpriced(items, extraCount = 0, extraTokens = 0) {
    const reasons = { missingModel: extraCount, unsupportedModel: 0, missingUsage: 0 };
    let tokens = extraTokens;
    for (const it of items) {
      const itCw = Math.max(0, Number(it.cacheCreationInputTokens ?? it.cache_creation_input_tokens ?? it.cache_creation_tokens ?? it.cacheWriteTokens ?? 0) || 0);
      const itSum = (it.inputTokens || 0) + (it.cacheTokens || 0) + itCw + (it.outputTokens || 0);
      tokens += Math.max(Number(it.totalTokens) || 0, itSum);
      if (!it.model) reasons.missingModel++;
      else if (itSum === 0) reasons.missingUsage++;
      else reasons.unsupportedModel++;
    }
    return { count: items.length + extraCount, tokens, reasons };
  }

  const deskUnpriced = aggregateUnpriced(desktopRecentUnpriced, archDeskUncovSteps, archDeskUncovTokens);
  const cliUnpriced = aggregateUnpriced(cliRecentUnpriced, archCliUncovSteps, archCliUncovTokens);

  const totalUnpricedCount = deskUnpriced.count + cliUnpriced.count;
  const totalUnpricedTokens = deskUnpriced.tokens + cliUnpriced.tokens;
  const totalUnpricedReasons = {
    missingModel: deskUnpriced.reasons.missingModel + cliUnpriced.reasons.missingModel,
    unsupportedModel: deskUnpriced.reasons.unsupportedModel + cliUnpriced.reasons.unsupportedModel,
    missingUsage: deskUnpriced.reasons.missingUsage + cliUnpriced.reasons.missingUsage
  };

  const costEstimateAll = summarizeApiCost(mergedCalls, totalUnpricedCount, totalUnpricedReasons, totalUnpricedTokens);
  const desktopMergedCalls = [];
  const cliMergedCalls = [];
  for (let i = 0; i < mergedCalls.length; i++) {
    const c = mergedCalls[i];
    if (!c) continue;
    const srcLower = String(c.source || 'desktop').trim().toLowerCase();
    if (srcLower === 'cli') cliMergedCalls.push(c);
    else desktopMergedCalls.push(c);
  }
  const costEstimateDesktop = summarizeApiCost(desktopMergedCalls, deskUnpriced.count, deskUnpriced.reasons, deskUnpriced.tokens);
  const costEstimateCli = summarizeApiCost(cliMergedCalls, cliUnpriced.count, cliUnpriced.reasons, cliUnpriced.tokens);

  // 本期 (本月自然月) 账本过滤与计价分析（仅追加未被账本覆盖的本月剩余步骤与 v2/v1 遗留差额）
  const currentMonthCalls = finalCallsEntries
    .filter(([ledgerKey, c]) => {
      if (!c) return false;
      const effDate = resolveLedgerCallDate(ledgerKey, c);
      return effDate && effDate.startsWith(monthPrefix);
    })
    .map(([, c]) => c);
  const currentMonthUnmatchedReqs = unmatchedRecentUnpriced.filter(r => r.date && String(r.date).startsWith(monthPrefix));
  const monthUnpriced = aggregateUnpriced(currentMonthUnmatchedReqs, archMonthUncovSteps, archMonthUncovTokens);
  const costEstimateCurrentMonth = summarizeApiCost(
    currentMonthCalls,
    monthUnpriced.count,
    monthUnpriced.reasons,
    monthUnpriced.tokens
  );

  // 9. 参考模型折算（官方标准价格表 2026-11-08）
  const referenceCostAll = calculateReferenceModelCost({
    inputTokens: totalInputTokens,
    cacheCreationTokens: totalCacheCreationTokens,
    outputTokens: totalOutputTokens,
    cacheTokens: totalCacheTokens,
    totalTokens: grandTotalTokens
  }, 'gemini-3.8-flash', {
    pricingDate: '2026-11-08',
    mode: 'all'
  });

  const referenceCostCurrentMonth = calculateReferenceModelCost({
    inputTokens: currentMonthInput,
    cacheCreationTokens: currentMonthCacheCreation,
    outputTokens: currentMonthOutput,
    cacheTokens: currentMonthCache,
    totalTokens: monthTokens
  }, 'gemini-3.8-flash', {
    pricingDate: '2026-11-08',
    mode: 'all'
  });

  const referenceCostHybrid = calculateReferenceModelCost({
    inputTokens: totalInputTokens,
    cacheCreationTokens: totalCacheCreationTokens,
    outputTokens: totalOutputTokens,
    cacheTokens: totalCacheTokens,
    totalTokens: grandTotalTokens
  }, 'gemini-3.8-flash', {
    pricingDate: '2026-11-09',
    mode: 'unpriced_only',
    knownUsage: {
      byCategory: costEstimateAll.byCategory,
      costUSD: costEstimateAll.pricedCostUSD
    }
  });

  const referenceCostCurrentMonthHybrid = calculateReferenceModelCost({
    inputTokens: currentMonthInput,
    cacheCreationTokens: currentMonthCacheCreation,
    outputTokens: currentMonthOutput,
    cacheTokens: currentMonthCache,
    totalTokens: monthTokens
  }, 'gemini-3.8-flash', {
    pricingDate: '2026-11-09',
    mode: 'unpriced_only',
    knownUsage: {
      byCategory: costEstimateCurrentMonth.byCategory,
      costUSD: costEstimateCurrentMonth.pricedCostUSD
    }
  });

  const costEstimate = costEstimateAll;

  const DB_SPEED_CACHE_VERSION = 1;
  const dbSpeedCachePath = path.join(agDir, 'db_speed_meta_cache_v1.json');
  const canUseDbSpeedCache = !options.fs && !isFsMonkeyPatched();
  let dbSpeedDiskFiles = Object.create(null);
  let dbSpeedDiskDirty = false;
  if (canUseDbSpeedCache) {
    try {
      if (origFsMethods.existsSync(dbSpeedCachePath)) {
        const parsedSpeedCache = JSON.parse(origFsMethods.readFileSync(dbSpeedCachePath, 'utf8'));
        if (parsedSpeedCache && parsedSpeedCache.version === DB_SPEED_CACHE_VERSION && parsedSpeedCache.files && typeof parsedSpeedCache.files === 'object') {
          dbSpeedDiskFiles = parsedSpeedCache.files;
        }
      }
    } catch { }
  }

  const localSpeedDb = new Map();
  const LOCAL_SPEED_DB_MAX = 8;
  const loadCompactDbSpeedSteps = (dbPath, cid) => {
    const sigInfo = getDbFileCacheSig(dbPath);
    if (!sigInfo || !sigInfo.dbSize) return null;
    const normPath = process.platform === 'win32' ? path.resolve(dbPath).toLowerCase() : path.resolve(dbPath);
    if (canUseDbSpeedCache) {
      const hit = dbSpeedDiskFiles[normPath];
      if (hit && hit.sig === sigInfo.sig && hit.steps && typeof hit.steps === 'object') {
        incrementalReadStats.speedDbDiskCacheHits += 1;
        return hit.steps;
      }
    }
    const meta = loadConversationDbMeta(dbPath, cid);
    const compactSteps = Object.create(null);
    if (meta && meta.stepMetaMap && meta.stepMetaMap.size > 0) {
      for (const [stIdx, item] of meta.stepMetaMap.entries()) {
        if (!item || !item.responseId) continue;
        if (item.durationSec == null && item.ttftSec == null && item.streamingSec == null && item.tps == null && item.streamingTps == null) continue;
        compactSteps[String(stIdx)] = {
          responseId: item.responseId,
          ...(item.durationSec != null ? { durationSec: item.durationSec } : {}),
          ...(item.ttftSec != null ? { ttftSec: item.ttftSec } : {}),
          ...(item.streamingSec != null ? { streamingSec: item.streamingSec } : {}),
          ...(item.tps != null ? { tps: item.tps } : {}),
          ...(item.streamingTps != null ? { streamingTps: item.streamingTps } : {}),
          ...(item.origin ? { origin: item.origin } : {})
        };
      }
    }
    if (canUseDbSpeedCache) {
      dbSpeedDiskFiles[normPath] = { sig: sigInfo.sig, steps: compactSteps };
      dbSpeedDiskDirty = true;
    }
    return compactSteps;
  };
  const speedDbMeta = call => {
    const cid = String(call.cascadeId || '');
    if (!UUID_SESSION_FILE_RE.test(`${cid}.db`) || !Number.isInteger(call.stepIndex) || options.fs || isFsMonkeyPatched()) return null;
    const source = normalizeAlignSource(call.source) === 'cli' ? 'cli' : 'desktop';
    const key = `${source}:${cid}`;
    if (!localSpeedDb.has(key)) {
      if (localSpeedDb.size >= LOCAL_SPEED_DB_MAX) {
        const oldest = localSpeedDb.keys().next().value;
        if (oldest) localSpeedDb.delete(oldest);
      }
      const dirs = source === 'cli' ? cliAgDirs : desktopAgDirs;
      const stepMaps = [];
      for (const dir of dirs) {
        const stepsObj = loadCompactDbSpeedSteps(path.join(dir, 'conversations', `${cid}.db`), cid);
        if (stepsObj && Object.keys(stepsObj).length > 0) stepMaps.push(stepsObj);
      }
      localSpeedDb.set(key, stepMaps);
    }
    const stepKey = String(call.stepIndex);
    for (const stepsObj of localSpeedDb.get(key)) {
      const meta = stepsObj[stepKey];
      if (meta?.responseId && (meta.responseId === call.responseId || meta.responseId === call.callId)) return meta;
    }
    return null;
  };
  const speedRecords = [];
  const missingSpeedRaw = [];
  for (let index = 0; index < finalCallsEntries.length; index++) {
    if (index > 0 && index % 500 === 0) await new Promise(resolve => setImmediate(resolve));
    const [ledgerKey, call] = finalCallsEntries[index];
    let c = call;
    if (!isValidSpeedSample(c) && Number(c.outputTokens) > 0) {
      const matched = matchedReqByCallKey.get(ledgerKey) || matchedReqByCallKey.get(call.callId);
      const db = !call.speedArchive && !matched?.durationSec ? speedDbMeta(c) : null;
      c = { ...call };
      for (const key of ['durationSec', 'ttftSec', 'streamingSec', 'tps', 'streamingTps', 'origin']) {
        c[key] ??= call.speedArchive?.[key] ?? matched?.[key] ?? db?.[key];
      }
      if (db && c.durationSec == null && Number(c.streamingSec) > 0) {
        c.durationSec = Number(c.ttftSec || 0) + Number(c.streamingSec);
      }
    }
    if (!isValidSpeedSample(c)) {
      missingSpeedRaw.push(c);
      continue;
    }
    speedRecords.push({
      callId: c.callId || null,
      responseId: c.responseId || null,
      cascadeId: c.cascadeId || null,
      stepIndex: Number.isInteger(c.stepIndex) && c.stepIndex >= 0 ? c.stepIndex : null,
      source: normalizeAlignSource(c.source) === 'cli' ? 'cli' : 'desktop',
      accountScopeKey: isValidAccountScopeKey(c.accountScopeKey) ? String(c.accountScopeKey).trim().toLowerCase() : null,
      model: c.model,
      modelKey: c.modelKey || normalizeModelId(c.modelExactId || c.model || '') || null,
      modelExactId: c.modelExactId || resolveStableModelId(c, livePlanStatus?.cascadeModelConfigs || []) || null,
      modelLabel: c.modelLabel || c.model || null,
      requestedModel: c.requestedModel || null,
      effort: c.effort || null,
      inputTokens: c.inputTokens,
      cacheCreationTokens: Math.max(0, Number(c.cacheCreationInputTokens ?? c.cacheCreationTokens ?? c.cache_creation_input_tokens ?? c.cache_creation_tokens ?? c.cacheWriteTokens ?? c.cacheWrite ?? 0) || 0),
      cacheReadTokens: c.cacheReadTokens ?? c.cacheTokens ?? 0,
      outputTokens: c.outputTokens,
      thinkingTokens: Math.max(0, Number(c.thinkingTokens || 0) || 0),
      responseTokens: c.responseTokens != null ? Math.max(0, Number(c.responseTokens) || 0) : null,
      totalTokens: Number(c.totalTokens || 0) || ((Number(c.inputTokens || 0) || 0) + (Math.max(0, Number(c.cacheCreationInputTokens ?? c.cacheCreationTokens ?? c.cache_creation_input_tokens ?? c.cache_creation_tokens ?? c.cacheWriteTokens ?? c.cacheWrite ?? 0) || 0)) + (Number(c.cacheReadTokens ?? c.cacheTokens ?? 0) || 0) + (Number(c.outputTokens || 0) || 0)),
      ttftSec: c.ttftSec ?? c.speedArchive?.ttftSec ?? null,
      streamingSec: c.streamingSec ?? c.speedArchive?.streamingSec ?? null,
      durationSec: c.durationSec ?? c.speedArchive?.durationSec ?? null,
      tps: c.tps ?? c.speedArchive?.tps ?? null,
      streamingTps: c.streamingTps ?? c.speedArchive?.streamingTps ?? null,
      costUSD: Number.isFinite(Number(c.costUSD)) ? Number(c.costUSD) : null,
      isPriced: Boolean(c.isPriced),
      origin: c.origin === 'speed-test' ? 'speed-test' : 'chat',
      status: c.status,
      isEstimated: Boolean(c.isEstimated),
      date: c.date || null,
      created_at: c.created_at || null,
      timestamp: getCallSortTimestamp(c) || null
    });
  }

  let speedRecordsOut = speedRecords;
  const speedAggregateBuckets = [];
  if (speedRecords.length > MAX_IPC_SPEED_RECORDS) {
    const sortedSpeed = speedRecords
      .map((r, idx) => ({ r, idx, ts: Number(r?.timestamp || 0) }))
      .sort((a, b) => (b.ts - a.ts) || (b.idx - a.idx));
    const kept = sortedSpeed.slice(0, MAX_IPC_SPEED_RECORDS);
    const older = sortedSpeed.slice(MAX_IPC_SPEED_RECORDS);
    kept.sort((a, b) => a.idx - b.idx);
    speedRecordsOut = kept.map(item => item.r);

    // 将超出近期窗口的旧有效速度样本按 (date|source|accountScopeKey|modelExactId|effort) 聚合为速度桶，
    // 限制快照缓存与 Electron IPC 载荷体积，同时在各筛选维度下保留平均延迟、TTFT、TPS 与总样本数统计
    const aggMap = new Map();
    for (let i = 0; i < older.length; i++) {
      const r = older[i].r;
      if (!r) continue;
      const dateStr = r.date || '';
      const src = String(r.source || '').trim().toLowerCase() === 'cli' ? 'cli' : 'desktop';
      const scope = (typeof r.accountScopeKey === 'string' && r.accountScopeKey.trim())
        ? r.accountScopeKey.trim().toLowerCase()
        : 'unattributed';
      const exactId = r.modelExactId || r.model || 'unknown';
      const eff = r.effort || '';
      const bKey = `${dateStr}|${src}|${scope}|${exactId}|${eff}`;
      let b = aggMap.get(bKey);
      if (!b) {
        b = {
          date: dateStr,
          source: src,
          accountScopeKey: scope === 'unattributed' ? null : scope,
          model: r.model || exactId,
          modelKey: r.modelKey || null,
          modelExactId: r.modelExactId || null,
          modelLabel: r.modelLabel || r.model || null,
          effort: r.effort || null,
          count: 0,
          durationCount: 0,
          durationSecSum: 0,
          maxDurationSec: 0,
          ttftCount: 0,
          ttftSecSum: 0,
          streamingCount: 0,
          streamingSecSum: 0,
          tpsCount: 0,
          tpsSum: 0,
          streamingTpsCount: 0,
          streamingTpsSum: 0,
          inputTokens: 0,
          cacheCreationTokens: 0,
          cacheReadTokens: 0,
          outputTokens: 0,
          thinkingTokens: 0,
          responseTokens: 0,
          totalTokens: 0
        };
        aggMap.set(bKey, b);
      }
      b.count += 1;
      const dSec = parseCollStrictNum(r.durationSec);
      if (dSec !== null && dSec > 0) {
        b.durationCount += 1;
        b.durationSecSum += dSec;
        if (dSec > b.maxDurationSec) b.maxDurationSec = dSec;
      }
      const tSec = parseCollStrictNum(r.ttftSec);
      if (tSec !== null && tSec >= 0) {
        b.ttftCount += 1;
        b.ttftSecSum += tSec;
      }
      const sSec = parseCollStrictNum(r.streamingSec);
      if (sSec !== null && sSec > 0) {
        b.streamingCount += 1;
        b.streamingSecSum += sSec;
      }
      const tps = parseCollStrictNum(r.tps);
      if (tps !== null && tps > 0) {
        b.tpsCount += 1;
        b.tpsSum += tps;
      }
      const stps = parseCollStrictNum(r.streamingTps);
      if (stps !== null && stps > 0) {
        b.streamingTpsCount += 1;
        b.streamingTpsSum += stps;
      }
      b.inputTokens += Math.max(0, Number(r.inputTokens || 0) || 0);
      b.cacheCreationTokens += Math.max(0, Number(r.cacheCreationTokens || 0) || 0);
      b.cacheReadTokens += Math.max(0, Number(r.cacheReadTokens || 0) || 0);
      b.outputTokens += Math.max(0, Number(r.outputTokens || 0) || 0);
      b.thinkingTokens += Math.max(0, Number(r.thinkingTokens || 0) || 0);
      b.responseTokens += Math.max(0, Number(r.responseTokens || 0) || 0);
      b.totalTokens += Math.max(0, Number(r.totalTokens || 0) || 0);
    }
    for (const b of aggMap.values()) {
      speedAggregateBuckets.push(b);
    }
  }

  // 将缺少有效速度字段的本机账本请求去重后按（日期/来源/账号/模型）轻量聚合，供模型横向比较准确还原总请求数且不膨胀 IPC 载荷
  const speedMissingCallBuckets = (() => {
    const isSynthId = (id) => {
      if (!id) return true;
      const s = String(id).trim();
      return !s || /#\d+$/.test(s) || /[\\/]/.test(s);
    };
    const seenIds = new Set();
    const seenStepKeys = new Set();
    const seenSynthStepKeys = new Set();
    const seenContentSigs = new Set();
    const seenSynthContentSigs = new Set();
    const makeContentSig = (src, ts, outTok, inTok) => {
      if (!ts || !(outTok > 0)) return null;
      return `${src}|${Math.round(ts / 2000)}|${outTok}|${inTok}`;
    };
    const hasContentSig = (set, src, ts, outTok, inTok) => {
      if (!ts || !(outTok > 0)) return false;
      const b = Math.round(ts / 2000);
      return set.has(`${src}|${b}|${outTok}|${inTok}`)
        || set.has(`${src}|${b - 1}|${outTok}|${inTok}`)
        || set.has(`${src}|${b + 1}|${outTok}|${inTok}`);
    };
    for (const r of speedRecords) {
      if (r.callId) seenIds.add(String(r.callId).trim());
      if (r.responseId) seenIds.add(String(r.responseId).trim());
      const synth = isSynthId(r.callId);
      if (r.cascadeId && r.stepIndex !== null) {
        const sk = `${r.source}:${String(r.cascadeId).trim().toLowerCase()}#${r.stepIndex}`;
        seenStepKeys.add(sk);
        if (synth) seenSynthStepKeys.add(sk);
      }
      const sig = makeContentSig(r.source, r.timestamp, Math.max(0, Number(r.outputTokens || 0) || 0), Math.max(0, Number(r.inputTokens || 0) || 0));
      if (sig) {
        seenContentSigs.add(sig);
        if (synth) seenSynthContentSigs.add(sig);
      }
    }
    const buckets = new Map();
    for (const c of missingSpeedRaw) {
      if (!c || typeof c !== 'object') continue;
      if (c.isDemo === true || c.demo === true || c.simulated === true || c.remote === true || c.imported === true || c.synced === true) continue;
      const cid = c.callId ? String(c.callId).trim() : '';
      const rid = c.responseId ? String(c.responseId).trim() : '';
      const src = String(c.source || '').trim().toLowerCase() === 'cli' ? 'cli' : 'desktop';
      const cas = c.cascadeId ? String(c.cascadeId).trim().toLowerCase() : '';
      const rawStIdx = c.stepIndex;
      const stIdxNum = (rawStIdx !== null && rawStIdx !== undefined && typeof rawStIdx !== 'boolean' && rawStIdx !== '')
        ? Number(rawStIdx)
        : NaN;
      const stIdx = Number.isInteger(stIdxNum) && stIdxNum >= 0 ? stIdxNum : null;
      const sk = (cas && stIdx !== null) ? `${src}:${cas}#${stIdx}` : '';
      const ts = getCallSortTimestamp(c) || null;
      const outTok = Math.max(0, Number(c.outputTokens || 0) || 0);
      const inTok = Math.max(0, Number(c.inputTokens || 0) || 0);
      if ((cid && seenIds.has(cid)) || (rid && seenIds.has(rid))) continue;
      const synth = isSynthId(cid);
      if (sk && (synth ? seenStepKeys.has(sk) : seenSynthStepKeys.has(sk))) continue;
      if (hasContentSig(synth ? seenContentSigs : seenSynthContentSigs, src, ts, outTok, inTok)) continue;
      if (cid) seenIds.add(cid);
      if (rid) seenIds.add(rid);
      if (sk) {
        seenStepKeys.add(sk);
        if (synth) seenSynthStepKeys.add(sk);
      }
      const sig = makeContentSig(src, ts, outTok, inTok);
      if (sig) {
        seenContentSigs.add(sig);
        if (synth) seenSynthContentSigs.add(sig);
      }
      const dateStr = (typeof c.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(c.date.trim()))
        ? c.date.trim()
        : (ts ? formatLocalDateKey(new Date(ts)) : '');
      const acct = isValidAccountScopeKey(c.accountScopeKey) ? String(c.accountScopeKey).trim().toLowerCase() : 'unattributed';
      const modelExactId = c.modelExactId || resolveStableModelId(c, livePlanStatus?.cascadeModelConfigs || []) || null;
      const modelKey = c.modelKey || normalizeModelId(modelExactId || c.model || '') || null;
      const model = c.model || null;
      const modelLabel = c.modelLabel || c.model || null;
      const requestedModel = c.requestedModel || null;
      const effort = c.effort || null;
      const bk = [dateStr, src, acct, model || '', modelKey || '', modelExactId || '', modelLabel || '', requestedModel || '', effort || ''].join('|');
      let entry = buckets.get(bk);
      if (!entry) {
        entry = {
          date: dateStr,
          source: src,
          accountScopeKey: acct,
          model,
          modelKey,
          modelExactId,
          modelLabel,
          requestedModel,
          effort,
          count: 0
        };
        buckets.set(bk, entry);
      }
      entry.count += 1;
    }
    return Array.from(buckets.values());
  })();

  const recentRequestLogs = (() => {
    const MAX_RECENT_LOGS = 300;
    const modelConfigs = Array.isArray(livePlanStatus?.cascadeModelConfigs) ? livePlanStatus.cascadeModelConfigs : [];
    const normLogSource = (raw) => {
      const s = String(raw || '').trim().toLowerCase();
      return s === 'cli' ? 'cli' : (s === 'ide' ? 'ide' : 'desktop');
    };
    const matchedReqByStep = new Map();
    for (const r of recentRequests) {
      if (!r || !r.cascadeId || !Number.isInteger(r.stepIndex) || r.stepIndex < 0) continue;
      const sk = `${normLogSource(r.source)}:${String(r.cascadeId).toLowerCase()}#${r.stepIndex}`;
      if (!matchedReqByStep.has(sk)) matchedReqByStep.set(sk, r);
    }
    // 严格等价于原降序 comparator (a 优于 b 返回 > 0)
    const compareEntryAsc = (a, b) => {
      if (a.ts !== b.ts) return a.ts - b.ts;
      const sa = Number.isInteger(a.c.stepIndex) ? a.c.stepIndex : -1;
      const sb = Number.isInteger(b.c.stepIndex) ? b.c.stepIndex : -1;
      if (sa !== sb) return sa - sb;
      return String(a.c.callId || '').localeCompare(String(b.c.callId || ''));
    };
    // 固定容量 MAX_RECENT_LOGS 最小堆：大账本数万条调用仅保留 Top-300，消除 O(N log N) 全表排序与对象克隆峰值
    const minHeap = [];
    const heapSwap = (i, j) => {
      const t = minHeap[i];
      minHeap[i] = minHeap[j];
      minHeap[j] = t;
    };
    const heapSiftUp = (idx) => {
      let i = idx;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (compareEntryAsc(minHeap[i], minHeap[p]) < 0) {
          heapSwap(i, p);
          i = p;
        } else break;
      }
    };
    const heapSiftDown = (idx) => {
      let i = idx;
      const n = minHeap.length;
      while (true) {
        const l = (i << 1) + 1;
        const r = l + 1;
        let smallest = i;
        if (l < n && compareEntryAsc(minHeap[l], minHeap[smallest]) < 0) smallest = l;
        if (r < n && compareEntryAsc(minHeap[r], minHeap[smallest]) < 0) smallest = r;
        if (smallest !== i) {
          heapSwap(i, smallest);
          i = smallest;
        } else break;
      }
    };
    const seenKeys = new Set();
    const ingest = (c) => {
      if (!c || typeof c !== 'object') return;
      const inp = Math.max(0, Number(c.inputTokens ?? c.input_tokens ?? c.input ?? 0) || 0);
      const cache = Math.max(0, Number(c.cacheReadTokens ?? c.cacheTokens ?? c.cache_read_tokens ?? c.cached ?? 0) || 0);
      const rawCw = c.cacheCreationInputTokens ?? c.cacheCreationTokens ?? c.cache_creation_input_tokens ?? c.cache_creation_tokens ?? c.cacheWriteTokens ?? c.cacheWrite ?? null;
      const cacheWrite = (rawCw !== null && rawCw !== undefined && typeof rawCw !== 'boolean' && rawCw !== '' && Number.isFinite(Number(rawCw)) && Number(rawCw) >= 0)
        ? Math.round(Number(rawCw))
        : 0;
      const outp = Math.max(0, Number(c.outputTokens ?? c.output_tokens ?? c.output ?? 0) || 0);
      const tot = inp + cache + cacheWrite + outp;
      if (tot <= 0 && !c.error && c.status !== 'streaming') return;
      const ts = getCallSortTimestamp(c);
      if (!Number.isFinite(ts) || ts <= 0) return;
      const normSrc = normLogSource(c.source);
      const key = String(c.callId || `${normSrc}:${c.cascadeId || ''}:${c.stepIndex ?? ''}:${ts}`);
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      const cand = { key, c, ts, inp, cache, outp, tot };
      if (minHeap.length < MAX_RECENT_LOGS) {
        minHeap.push(cand);
        heapSiftUp(minHeap.length - 1);
      } else if (compareEntryAsc(cand, minHeap[0]) > 0) {
        minHeap[0] = cand;
        heapSiftDown(0);
      }
    };
    for (const c of mergedCalls) ingest(c);
    for (const r of recentRequests) {
      if (matchedTranscriptReqs.has(r)) continue;
      ingest(priceCall(r));
    }
    const sorted = minHeap.sort((a, b) => compareEntryAsc(b, a));
    return sorted.map(({ key, c: origCall, ts, inp, cache, outp, tot }) => {
      // 仅对入围 Top-300 的条目按需从本轮 .db/transcript 扫描结果回填被 200 条账本裁剪窗剪掉的耗时与速度
      let c = origCall;
      const normSrc = normLogSource(origCall.source);
      const stepLookupKey = (origCall.cascadeId && Number.isInteger(origCall.stepIndex) && origCall.stepIndex >= 0)
        ? `${normSrc}:${String(origCall.cascadeId).toLowerCase()}#${origCall.stepIndex}`
        : '';
      const liveMatched = matchedReqByCallKey.get(key) || (stepLookupKey ? matchedReqByStep.get(stepLookupKey) : null);
      if (liveMatched && (origCall.ttftSec == null || origCall.streamingSec == null || origCall.durationSec == null || origCall.tps == null || origCall.streamingTps == null)) {
        c = {
          ...origCall,
          ttftSec: origCall.ttftSec ?? liveMatched.ttftSec ?? null,
          streamingSec: origCall.streamingSec ?? liveMatched.streamingSec ?? null,
          durationSec: (origCall.streamingSec == null && liveMatched.streamingSec != null && liveMatched.durationSec != null)
            ? liveMatched.durationSec
            : (origCall.durationSec ?? liveMatched.durationSec ?? null),
          tps: origCall.tps ?? liveMatched.tps ?? null,
          streamingTps: origCall.streamingTps ?? liveMatched.streamingTps ?? null
        };
      }
      const ttftSec = (c.ttftSec != null && Number.isFinite(Number(c.ttftSec)) && Number(c.ttftSec) >= 0)
        ? Number(Number(c.ttftSec).toFixed(4))
        : null;
      const streamingSec = (c.streamingSec != null && Number.isFinite(Number(c.streamingSec)) && Number(c.streamingSec) >= 0)
        ? Number(Number(c.streamingSec).toFixed(4))
        : null;
      const rawDur = (c.durationSec != null && Number.isFinite(Number(c.durationSec)) && Number(c.durationSec) > 0)
        ? Number(Number(c.durationSec).toFixed(4))
        : null;
      const durationSec = rawDur !== null
        ? rawDur
        : ((ttftSec !== null && streamingSec !== null)
          ? Number((ttftSec + streamingSec).toFixed(4))
          : (streamingSec !== null && streamingSec > 0 ? streamingSec : (ttftSec !== null && ttftSec > 0 ? ttftSec : null)));
      const tps = (c.tps != null && Number.isFinite(Number(c.tps)) && Number(c.tps) > 0)
        ? Number(Number(c.tps).toFixed(1))
        : ((outp > 0 && durationSec !== null && durationSec > 0) ? Number((outp / durationSec).toFixed(1)) : null);
      const rowSpeedInfo = resolveRequestRowSpeed({
        outputTokens: outp,
        ttftSec,
        streamingSec,
        durationSec,
        tps,
        streamingTps: c.streamingTps,
        status: c.status,
        outcomeStatus: c.outcomeStatus
      });
      const streamingTps = rowSpeedInfo.source === 'streaming'
        ? rowSpeedInfo.speed
        : ((c.streamingTps != null && Number.isFinite(Number(c.streamingTps)) && Number(c.streamingTps) > 0)
          ? Number(Number(c.streamingTps).toFixed(1))
          : ((outp > 0 && streamingSec !== null && streamingSec > 0) ? Number((outp / streamingSec).toFixed(1)) : null));
      const rawCacheWrite = c.cacheCreationInputTokens ?? c.cacheCreationTokens ?? c.cache_creation_input_tokens ?? c.cache_creation_tokens ?? c.cacheWriteTokens ?? c.cacheWrite ?? null;
      const cacheWriteTokens = (rawCacheWrite !== null && rawCacheWrite !== undefined && typeof rawCacheWrite !== 'boolean' && rawCacheWrite !== '' && Number.isFinite(Number(rawCacheWrite)) && Number(rawCacheWrite) >= 0)
        ? Math.round(Number(rawCacheWrite))
        : null;
      const totalInput = inp + cache + (cacheWriteTokens || 0);
      const cacheReadPct = totalInput > 0 ? Number(((cache / totalInput) * 100).toFixed(1)) : null;
      const exactId = c.modelExactId || resolveStableModelId(c, modelConfigs) || null;
      const modelKey = c.modelKey || normalizeModelId(exactId || c.model || '') || null;
      const hasValidPresetCost = Boolean(
        c.isPriced
        && c.costUSD !== null
        && c.costUSD !== undefined
        && typeof c.costUSD !== 'boolean'
        && c.costUSD !== ''
        && Number.isFinite(Number(c.costUSD))
      );
      let isPriced = hasValidPresetCost;
      let costUSD = hasValidPresetCost ? Number(c.costUSD) : 0;
      if (!c.externalModel && !isPriced && (exactId || c.model || modelKey) && tot > 0) {
        const calc = calculateRequestApiCost({
          ...c,
          model: exactId || c.model || modelKey,
          modelKey,
          inputTokens: inp,
          cacheReadTokens: cache,
          cacheTokens: cache,
          ...(cacheWriteTokens && cacheWriteTokens > 0 ? { cacheCreationInputTokens: cacheWriteTokens } : {}),
          outputTokens: outp,
          totalTokens: tot
        });
        if (calc && calc.isPriced) {
          isPriced = true;
          costUSD = Number(calc.costUSD || 0);
        }
      }
      const status = c.status === 'streaming' ? 'streaming' : 'final';
      const errText = c.error ? String(c.error).slice(0, 200) : null;
      const outcomeStatus = c.outcomeStatus || (errText ? 'failed' : (status === 'streaming' ? 'streaming' : 'success'));
      const reqMeta = resolveRequestedModelDisplay(
        c.requestedModel || c.requestedModelRaw || null,
        modelConfigs,
        livePlanStatus?.availableModels || null
      );
      const reqModelCandidate = reqMeta.text || null;
      const isDateProv = Boolean(c.dateIsProvisional || c.dateSource === 'provisional');
      return {
        callId: c.callId || null,
        cascadeId: c.cascadeId || null,
        sessionTitle: c.sessionTitle || c.title || null,
        stepIndex: Number.isInteger(c.stepIndex) ? c.stepIndex : null,
        timestamp: ts,
        created_at: c.created_at || new Date(ts).toISOString(),
        date: c.date || formatLocalDateKey(new Date(ts)),
        dateSource: c.dateSource || (c.created_at ? 'created_at' : null),
        dateIsProvisional: isDateProv,
        source: normSrc,
        agentRole: c.agentRole || (c.parentCascadeId || c.subagentType ? 'subagent' : 'main'),
        subagentType: c.subagentType || null,
        requestedModel: reqModelCandidate,
        ...(reqMeta.rawId && reqMeta.rawId !== reqModelCandidate ? { requestedModelRaw: reqMeta.rawId } : (c.requestedModelRaw ? { requestedModelRaw: c.requestedModelRaw } : {})),
        model: c.model || exactId || modelKey || '',
        modelExactId: exactId,
        modelKey,
        modelLabel: c.externalModel && /^custom-hermes-/.test(c.model||'') ? c.billingLabel : c.modelLabel || null,
        effort: c.effort || null,
        accountScopeKey: c.externalModel?'external':isValidAccountScopeKey(c.accountScopeKey) ? c.accountScopeKey.trim().toLowerCase() : null,
        accountAttributionConfidence: c.accountAttributionConfidence || null,
        inputTokens: inp,
        cacheReadTokens: cache,
        ...(cacheWriteTokens !== null ? { cacheCreationInputTokens: cacheWriteTokens } : {}),
        outputTokens: outp,
        thinkingTokens: Math.max(0, Number(c.thinkingTokens || 0) || 0),
        totalTokens: tot,
        cacheReadPct,
        externalModel:!!c.externalModel,
        priceRules:c.priceRules,
        costUSD: isPriced ? Number(costUSD.toFixed(8)) : null,
        isPriced,
        ttftSec,
        streamingSec,
        durationSec,
        tps,
        streamingTps,
        speedSource: rowSpeedInfo.source,
        speedReason: rowSpeedInfo.reasonCode || null,
        isShortStream: Boolean(rowSpeedInfo.isShortStream),
        status,
        outcomeStatus,
        error: errText
      };
    });
  })();


  const compactModelConfigs = Array.isArray(livePlanStatus?.cascadeModelConfigs)
    ? livePlanStatus.cascadeModelConfigs.map(sanitizeCascadeModelConfig).filter(Boolean)
    : [];

  // 汇总最近 8 天各共享额度池真实消耗事件（供 5h / weekly 双周期剩余 Token 约数校准使用）
  // 统计口径：原始 inputTokens + cacheReadTokens + outputTokens 之和；同时计算全历史最小已知调用时间戳以判断周期起点覆盖完整性
  const quotaNowMs = Date.now();
  const quotaCutoffMs = quotaNowMs - 8 * 86400000;
  const quotaRecentCutoffMs = quotaNowMs - 86400000;
  const currentAccountScopeKey = currentAccountKey ? buildAccountScopeKey(currentAccountKey) : null;
  const seenQuotaCallIds = new Set();
  const recentModelUsage = [];
  const olderQuotaBuckets = new Map();
  let allKnownCallsMinTs = null;
  const pushQuotaUsageCall = (call) => {
    if (!call || typeof call !== 'object') return;
    if ((call.callId && seenQuotaCallIds.has(call.callId)) || (call.responseId && seenQuotaCallIds.has(call.responseId))) return;
    const rawTs = getCallSortTimestamp(call) ?? call.timestamp ?? (call.created_at ? new Date(call.created_at).getTime() : NaN);
    const ts = Number(rawTs);
    if (!Number.isFinite(ts) || ts <= 0 || ts > quotaNowMs + 60000) return;
    if (allKnownCallsMinTs === null || ts < allKnownCallsMinTs) {
      allKnownCallsMinTs = ts;
    }
    if (ts < quotaCutoffMs) return;
    const callScopeKey = (typeof call.accountScopeKey === 'string' && isValidAccountScopeKey(call.accountScopeKey) && call.accountAttributionConfidence !== 'unattributed')
      ? call.accountScopeKey.trim()
      : null;
    if (currentAccountScopeKey && callScopeKey && callScopeKey.toLowerCase() !== currentAccountScopeKey.toLowerCase()) return;
    const resolvedDisplayLabel = typeof lookupModelDisplayLabel === 'function'
      ? lookupModelDisplayLabel(call, compactModelConfigs, livePlanStatus?.availableModelDetails || null)
      : '';
    const modelHint = resolvedDisplayLabel || call.modelLabel || extractModelString(call) || call.model || '';
    const poolKey = typeof getModelPoolKey === 'function' ? getModelPoolKey(call, modelHint) : 'unknown';
    const sharedGroupKey = typeof getSharedQuotaGroupKey === 'function' ? getSharedQuotaGroupKey(call, modelHint || poolKey) : 'unknown';
    if ((!poolKey || poolKey === 'unknown') && (!sharedGroupKey || sharedGroupKey === 'unknown')) return;
    const inp = Math.max(0, Number(call.inputTokens || 0));
    const cache = Math.max(0, Number(call.cacheTokens ?? call.cacheReadTokens ?? 0));
    const cacheWrite = Math.max(0, Number(call.cacheCreationInputTokens ?? call.cacheCreationTokens ?? call.cache_creation_input_tokens ?? call.cache_creation_tokens ?? call.cacheWriteTokens ?? call.cacheWrite ?? 0) || 0);
    const outp = Math.max(0, Number(call.outputTokens || 0));
    const sumParts = inp + cache + cacheWrite + outp;
    const totalTokens = Math.max(Number(call.totalTokens || 0) || 0, sumParts);
    if (!Number.isFinite(totalTokens) || totalTokens <= 0) return;
    if (call.callId) seenQuotaCallIds.add(call.callId);
    if (call.responseId) seenQuotaCallIds.add(call.responseId);
    const modelExactId = call.modelExactId || call.modelId || null;
    if (ts >= quotaRecentCutoffMs) {
      recentModelUsage.push({
        id: call.callId || null,
        poolKey,
        sharedGroupKey,
        ...(modelExactId ? { modelExactId } : {}),
        ...(callScopeKey ? { accountScopeKey: callScopeKey } : {}),
        ts,
        inputTokens: inp,
        cacheTokens: cache,
        ...(cacheWrite > 0 ? { cacheCreationInputTokens: cacheWrite } : {}),
        outputTokens: outp,
        totalTokens
      });
    } else {
      const bTs = Math.floor(ts / 60000) * 60000;
      const bKey = `${callScopeKey || ''}:${sharedGroupKey}:${poolKey}:${modelExactId || ''}:${bTs}`;
      const existingB = olderQuotaBuckets.get(bKey);
      if (existingB) {
        if (ts > existingB.ts) existingB.ts = ts;
        existingB.inputTokens += inp;
        existingB.cacheTokens += cache;
        if (cacheWrite > 0) {
          existingB.cacheCreationInputTokens = (existingB.cacheCreationInputTokens || 0) + cacheWrite;
        }
        existingB.outputTokens += outp;
        existingB.totalTokens += totalTokens;
      } else {
        olderQuotaBuckets.set(bKey, {
          poolKey,
          sharedGroupKey,
          ...(modelExactId ? { modelExactId } : {}),
          ...(callScopeKey ? { accountScopeKey: callScopeKey } : {}),
          ts,
          inputTokens: inp,
          cacheTokens: cache,
          ...(cacheWrite > 0 ? { cacheCreationInputTokens: cacheWrite } : {}),
          outputTokens: outp,
          totalTokens
        });
      }
    }
  };
  for (const c of mergedCalls) pushQuotaUsageCall(c);
  for (const c of recentRequests) {
    if (matchedTranscriptReqs.has(c)) continue;
    pushQuotaUsageCall(c);
  }
  for (const b of olderQuotaBuckets.values()) recentModelUsage.push(b);
  const quotaUsageCoverageStartMs = allKnownCallsMinTs !== null ? Math.max(quotaCutoffMs, allKnownCallsMinTs) : null;

  const modelBreakdown = buildDailyModelBreakdown({
    recentRequests,
    finalCallsEntries,
    matchedTranscriptReqs,
    matchedLedgerKeys,
    resolveLedgerCallDate,
    mergedDesktop,
    mergedCli,
    mergedLegacyUnallocated,
    archiveV2,
    compactModelConfigs,
    availableModelDetails: livePlanStatus?.availableModelDetails || null
  });

  const cacheReadStatsAll = summarizeDailyMapCacheStats(dailyMapAll);
  const cacheReadStatsDesktop = summarizeDailyMapCacheStats(mergedDesktop);
  const cacheReadStatsCli = summarizeDailyMapCacheStats(mergedCli);
  const currentMonthCacheReadStatsAll = summarizeDailyMapCacheStats(dailyMapAll, monthPrefix);
  const currentMonthCacheReadStatsDesktop = summarizeDailyMapCacheStats(mergedDesktop, monthPrefix);
  const currentMonthCacheReadStatsCli = summarizeDailyMapCacheStats(mergedCli, monthPrefix);

  const prevAccountEmail = Object.prototype.hasOwnProperty.call(extraContext, 'prevAccountEmail')
    ? extraContext.prevAccountEmail
    : (collectTokenHistoryAsync._lastAccountEmail || null);
  const todayStartMsForBackfill = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const yesterdayDateForBackfill = new Date(todayStartMsForBackfill - 12 * 3600 * 1000);
  const yesterdayKeyForBackfill = formatLocalDateKey(yesterdayDateForBackfill);
  const yesterdayStartMsForBackfill = new Date(
    yesterdayDateForBackfill.getFullYear(),
    yesterdayDateForBackfill.getMonth(),
    yesterdayDateForBackfill.getDate()
  ).getTime();
  const taskQuotaIntradayByAccount = collectTaskQuotaIntradayBuckets({
    todayKey,
    yesterdayKey: yesterdayKeyForBackfill,
    todayStartMs: todayStartMsForBackfill,
    yesterdayStartMs: yesterdayStartMsForBackfill,
    options
  });
  const accountUsageBreakdown = buildAccountUsageBreakdown({
    finalCallsEntries,
    resolveLedgerCallDate,
    dailyMapAll,
    mergedDesktop,
    mergedCli,
    mergedLegacyUnallocated,
    dailyModelMapBySource: modelBreakdown.dailyModelMapBySource,
    modelMetaByKey: modelBreakdown.modelMetaByKey,
    compactModelConfigs,
    availableModelDetails: livePlanStatus?.availableModelDetails || null,
    totalConversationsAll: totalConversations,
    unpricedSummaryBySource: {
      all: { count: totalUnpricedCount, reasons: totalUnpricedReasons, tokens: totalUnpricedTokens },
      desktop: deskUnpriced,
      cli: cliUnpriced,
      currentMonth: monthUnpriced
    },
    taskQuotaIntradayByAccount,
    now
  });
  const dailyUsageBackfillByAccount = {};
  for (const [scopeKey, acc] of Object.entries(accountUsageBreakdown.byAccount || {})) {
    if (acc && acc.intradayBackfill) dailyUsageBackfillByAccount[scopeKey] = acc.intradayBackfill;
  }
  for (const [scopeKey, tqRec] of Object.entries(taskQuotaIntradayByAccount || {})) {
    if (!dailyUsageBackfillByAccount[scopeKey]) {
      dailyUsageBackfillByAccount[scopeKey] = {
        bucketMinutes: 1,
        todayKey,
        yesterdayKey: yesterdayKeyForBackfill,
        hasHistoryBeforeToday: Boolean(tqRec.hasHistoryBeforeToday),
        todayTokenBuckets1m: {},
        yesterdayTokenBuckets1m: {},
        todayQuota5hBuckets1m: tqRec.todayQuota5hBuckets1m || {},
        todayQuota7dBuckets1m: tqRec.todayQuota7dBuckets1m || {},
        yesterdayQuota5hBuckets1m: tqRec.yesterdayQuota5hBuckets1m || {},
        yesterdayQuota7dBuckets1m: tqRec.yesterdayQuota7dBuckets1m || {},
        todayQuota5hTotal: tqRec.todayQuota5hTotal || 0,
        todayQuota7dTotal: tqRec.todayQuota7dTotal || 0,
        yesterdayQuota5hTotal: tqRec.yesterdayQuota5hTotal || 0,
        yesterdayQuota7dTotal: tqRec.yesterdayQuota7dTotal || 0
      };
    }
  }
  const dailyUsageCompareServerState = loadDailyUsageCompareState({ ...options, nowMs: now.getTime() });
  const cliProfileDirs = discoverProfileSubdirs(cliAgDirs, options.fs || fs);
  const summaryCandidateDirs = dedupeScanPaths([
    ...desktopAgDirs,
    ...cliAgDirs,
    ...cliProfileDirs,
    ...transcriptJobs.map(job => (job?.convDir ? path.resolve(job.convDir, '..') : '')).filter(Boolean)
  ]);
  const brainRootDirs = dedupeScanPaths([
    ...summaryCandidateDirs.map(d => path.join(d, 'brain')),
    ...(Array.isArray(options.brainDirs) ? options.brainDirs : [])
  ]);
  const conversationSummariesIndex = loadConversationSummariesIndex(summaryCandidateDirs, options);

  const archiveMap = new Map();
  const dailyInsightExtras = new Map();
  const dailyInsightExtrasDesktop = new Map();
  const dailyInsightExtrasCli = new Map();
  const dailyByAccount = {};
  const dailyByAccountBySource = { desktop: {}, cli: {} };
  // 会话 → 涉及的归属账号键集合（一个会话可能跨账号），供会话列表按账号过滤
  // Keep the same deduplicated calls as billingRows. Intern repeated strings and never
  // transport prompts or response bodies. The recent-request feed only covers 300 calls.
  const usageBilling = { labels: [], calls: [], titles: {} };
  const billingIndex = new Map();
  function internBilling(value) {
    const key = String(value || '');
    if (!billingIndex.has(key)) billingIndex.set(key, usageBilling.labels.push(key) - 1);
    return billingIndex.get(key);
  }
  const ubDayTokensByAccount = new Map();
  const ubCallIndicesBySessionDay = new Map();
  const ubCallIndicesBySession = new Map();
  const ubCallIndicesByDay = new Map();
  const ubDirectToolsBySessionDay = new Map();
  const ubDirectToolsBySession = new Map();
  const callTitleBySession = new Map();
  const ubSessionIds = new Set();
  const billingRows=new Map();
  function addBillingRow(c,dKey,uC){
    const source=c.source==='cli'?'cli':'desktop';
    const account=c.externalModel?'external':isValidAccountScopeKey(c.accountScopeKey)&&c.accountAttributionConfidence!=='unattributed'?c.accountScopeKey.trim().toLowerCase():'unattributed';
    const group=c.externalModel?'external':'builtin';
    const label=c.billingLabel||c.modelLabel||c.model||c.modelExactId||'--';
    let ts = getCallSortTimestamp(c);
    if (!(ts > 0) && dKey && /^\d{4}-\d{2}-\d{2}$/.test(dKey)) {
      const [yy, mm, dd] = dKey.split('-').map(Number);
      ts = new Date(yy, mm - 1, dd, 12, 0, 0).getTime();
    }
    if (ts > 0 && uC.tot > 0) {
      const agent = c.agentRole === 'subagent' || c.subagentType || c.isSubagent || c.subagentId || c.parentCascadeId || /subagent|extension|ide/i.test(c.source);
      const effort = c.effort || c.reasoningEffort || c.thinkingLevel || c.thinkingEffort || '';
      const model = c.modelLabel || c.modelExactId || label;
      const pool = getSharedQuotaGroupKey(c, model);
      // 工具活动分类计数 [文件与代码, 终端与命令, 内置浏览器, MCP 与技能]；单条未直接携带工具时先写 0，后由 sessionMetaHints 精确补齐
      const toolCounts = extractDirectCallToolBuckets(c);
      const tpsValue = Number(c.tps ?? c.speedArchive?.tps);
      const feature = agent ? 'subagent' : toolCounts[2] ? 'browser' : toolCounts[1] ? 'terminal'
        : /memory|compact|rehydrat/i.test(String(c.requestType || c.kind || '')) ? 'memory'
          : /suggest|predict|next[-_ ]?prompt/i.test(String(c.source || '')) ? 'suggest' : 'chat';
      const rawSessionId = c.cascadeId || c.sessionId || '';
      const cidLower = String(rawSessionId).trim().toLowerCase();
      const rowIdx = usageBilling.calls.push([
        ts, internBilling(account), internBilling(rawSessionId),
        internBilling(model), internBilling(effort), internBilling(pool),
        agent ? 2 : source === 'cli' ? 0 : 1, uC.cap, uC.inp + uC.cacheWrite, uC.out,
        c.isPriced && Number.isFinite(c.costUSD) ? c.costUSD : null,
        uC.cacheWrite, internBilling(c.modelExactId || c.model || model),
        toolCounts.some(Boolean) ? toolCounts : 0,
        Number.isFinite(tpsValue) && tpsValue > 0 ? Math.round(tpsValue * 10) / 10 : null,
        internBilling(feature)
      ]) - 1;
      const effDayKey = (dKey && /^\d{4}-\d{2}-\d{2}$/.test(dKey)) ? dKey : formatLocalDateKey(new Date(ts));
      const rowTokSum = uC.cap + (uC.inp + uC.cacheWrite) + uC.out;
      if (effDayKey) {
        const acctDayKey = `${account}|${effDayKey}`;
        ubDayTokensByAccount.set(acctDayKey, (ubDayTokensByAccount.get(acctDayKey) || 0) + rowTokSum);
        let dayList = ubCallIndicesByDay.get(effDayKey);
        if (!dayList) { dayList = []; ubCallIndicesByDay.set(effDayKey, dayList); }
        dayList.push(rowIdx);
      }
      if (cidLower) {
        ubSessionIds.add(cidLower);
        let sessList = ubCallIndicesBySession.get(cidLower);
        if (!sessList) { sessList = []; ubCallIndicesBySession.set(cidLower, sessList); }
        sessList.push(rowIdx);
        if (effDayKey) {
          const sdKey = `${cidLower}|${effDayKey}`;
          let sdList = ubCallIndicesBySessionDay.get(sdKey);
          if (!sdList) { sdList = []; ubCallIndicesBySessionDay.set(sdKey, sdList); }
          sdList.push(rowIdx);
        }
        if (toolCounts.some(Boolean)) {
          let dtS = ubDirectToolsBySession.get(cidLower);
          if (!dtS) { dtS = [0, 0, 0, 0]; ubDirectToolsBySession.set(cidLower, dtS); }
          for (let ti = 0; ti < 4; ti++) dtS[ti] += toolCounts[ti];
          if (effDayKey) {
            const sdKey = `${cidLower}|${effDayKey}`;
            let dtSd = ubDirectToolsBySessionDay.get(sdKey);
            if (!dtSd) { dtSd = [0, 0, 0, 0]; ubDirectToolsBySessionDay.set(sdKey, dtSd); }
            for (let ti = 0; ti < 4; ti++) dtSd[ti] += toolCounts[ti];
          }
        }
        if (!callTitleBySession.has(cidLower)) {
          const rawCallTitle = String(c.sessionTitle || c.title || '').trim();
          if (rawCallTitle) callTitleBySession.set(cidLower, rawCallTitle);
        }
      }
    }
    const key=JSON.stringify([dKey,source,account,group,label]);
    if(!billingRows.has(key))billingRows.set(key,{date:dKey,source,account,group,label,input:0,cache:0,output:0,total:0,costUSD:0,missing:0});
    const b=billingRows.get(key);
    b.input+=uC.inp;b.cache+=uC.cap;b.output+=uC.out;b.total+=uC.tot;
    if(c.isPriced&&Number.isFinite(c.costUSD))b.costUSD+=c.costUSD;
    else b.missing++;
  }
  for(const r of recentRequests)if(!matchedTranscriptReqs.has(r)&&r.date&&getCallTokenBreakdown(r).tot)
    addBillingRow(priceCall(r),r.date,getCallTokenBreakdown(r));
  const sessionAccountKeys = new Map();
  for (const [ledgerKey, c] of finalCallsEntries) {
    if (!c) continue;
    const cid = c.cascadeId ? String(c.cascadeId) : '';
    const dKey = resolveLedgerCallDate(ledgerKey, c);
    if (!dKey || !/^\d{4}-\d{2}-\d{2}$/.test(dKey)) continue;
    const uC = getCallTokenBreakdown(c);
    if (uC.tot <= 0) continue;
    let hasValidCost = c.isPriced
      && c.costUSD !== null
      && c.costUSD !== undefined
      && typeof c.costUSD !== 'boolean'
      && !(typeof c.costUSD === 'string' && !c.costUSD.trim())
      && Number.isFinite(Number(c.costUSD));
    let costV = hasValidCost ? Math.max(0, Number(c.costUSD)) : 0;
    if (!hasValidCost && uC.tot > 0 && (c.model || c.modelExactId || c.modelLabel)) {
      const recalc = calculateRequestApiCost(c.model ? c : { ...c, model: c.modelExactId || c.modelLabel });
      if (recalc?.isPriced && Number.isFinite(Number(recalc.costUSD))) {
        costV = Math.max(0, Number(recalc.costUSD));
        hasValidCost = true;
      }
    }
    addBillingRow({...c,isPriced:hasValidCost,costUSD:costV},dKey,uC);
    const isCliCall = normalizeAlignSource(c.source) === 'cli';
    {
      // 按账号归属累计完整日聚合（全部来源 + 分来源）；统一小写防大小写分裂，无法归属的调用归入 'unattributed'
      const acctKey = c.externalModel ? 'external' : (isValidAccountScopeKey(c.accountScopeKey) && c.accountAttributionConfidence !== 'unattributed')
        ? c.accountScopeKey.trim().toLowerCase()
        : 'unattributed';
      const srcKey = isCliCall ? 'cli' : 'desktop';
      if (cid) {
        const cidKey = cid.toLowerCase();
        let keySet = sessionAccountKeys.get(cidKey);
        if (!keySet) { keySet = new Set(); sessionAccountKeys.set(cidKey, keySet); }
        keySet.add(acctKey);
      }
      for (const bucket of [dailyByAccount, dailyByAccountBySource[srcKey]]) {
        const acctDays = bucket[acctKey] || (bucket[acctKey] = {});
        const ad = acctDays[dKey] || (acctDays[dKey] = { total: 0, input: 0, cacheWrite: 0, cache: 0, output: 0, steps: 0, costUSD: 0, sessions: new Set() });
        ad.total += uC.tot;
        ad.input += uC.inp;
        ad.cacheWrite += uC.cacheWrite;
        ad.cache += uC.cap;
        ad.output += uC.out;
        ad.steps += 1;
        ad.costUSD += costV;
        if (cid) ad.sessions.add(cid.toLowerCase());
      }
    }
    const pushDayExtra = (targetMap) => {
      let de = targetMap.get(dKey);
      if (!de) { de = { costUSD: 0, calls: 0, sessions: new Set() }; targetMap.set(dKey, de); }
      de.costUSD += costV;
      de.calls++;
      if (cid) de.sessions.add(cid.toLowerCase());
    };
    pushDayExtra(dailyInsightExtras);
    pushDayExtra(isCliCall ? dailyInsightExtrasCli : dailyInsightExtrasDesktop);
    if (!cid) continue;
    const cidLower = cid.toLowerCase();
    let sa = archiveMap.get(cidLower);
    const hint = sessionMetaHints.get(cidLower);
    const summaryRow = conversationSummariesIndex.get(cidLower) || null;
    const liveWsRaw = conversationWorkspaces?.get?.(cidLower) || '';
    const callWsRaw = c.workspaceTag || c.workspacePath || c.workspace || '';
    const resolvedWsTag = extractWorkspaceTagFromRaw(liveWsRaw)
      || summaryRow?.workspaceTag
      || hint?.workspaceTag
      || extractWorkspaceTagFromRaw(callWsRaw)
      || '';
    const resolvedTitle = String(
      summaryRow?.title
      || hint?.explicitTitle
      || c.sessionTitle
      || c.title
      || summaryRow?.preview
      || hint?.firstUserMessage
      || hint?.title
      || ''
    ).trim();
    if (!sa) {
      sa = {
        cascadeId: cid,
        title: resolvedTitle,
        firstUserMessage: hint?.firstUserMessage || '',
        lastMessagePreview: hint?.lastMessagePreview || summaryRow?.preview || hint?.firstUserMessage || '',
        date: dKey,
        updatedAt: getCallSortTimestamp(c) || 0,
        workspaceTag: resolvedWsTag,
        project: resolvedWsTag,
        projectId: summaryRow?.projectId || '',
        modelLabel: c.modelLabel || c.model || '',
        totalTokens: 0,
        inputTokens: 0,
        cacheCreationTokens: 0,
        cacheReadTokens: 0,
        outputTokens: 0,
        costUSD: 0,
        callCount: 0,
        turnCount: hint?.turnCount || 0,
        stepCount: Number(summaryRow?.stepCount || 0),
        archived: Boolean(summaryRow?.archived),
        source: isCliCall ? 'cli' : 'desktop',
        toolNames: new Set(hint?.toolNames || []),
        skillNames: new Set(hint?.skillNames || []),
        commandPrograms: new Set(hint?.commandPrograms || []),
        toolCounts: new Map(hint?.toolCounts || []),
        skillCounts: new Map(hint?.skillCounts || []),
        commandCounts: new Map(hint?.commandCounts || []),
        dayKeys: new Set(hint?.dayKeys || []),
        durationMs: 0,
        ttftMs: 0
      };
      archiveMap.set(cidLower, sa);
    } else {
      if (!sa.workspaceTag && resolvedWsTag) {
        sa.workspaceTag = resolvedWsTag;
        sa.project = resolvedWsTag;
      }
      if (!sa.projectId && summaryRow?.projectId) sa.projectId = summaryRow.projectId;
      if (summaryRow?.title && sa.title !== summaryRow.title) {
        sa.title = summaryRow.title;
      } else if (!sa.title && resolvedTitle) {
        sa.title = resolvedTitle;
      }
      if (hint) {
        for (const tn of hint.toolNames || []) sa.toolNames.add(tn);
        for (const sk of hint.skillNames || []) sa.skillNames.add(sk);
        for (const cp of hint.commandPrograms || []) sa.commandPrograms.add(cp);
        for (const dk of hint.dayKeys || []) sa.dayKeys.add(dk);
      }
    }
    sa.dayKeys.add(dKey);
    sa.durationMs += Number(c.durationSec || 0) > 0 ? Number(c.durationSec) * 1000 : 0;
    sa.ttftMs += Number(c.ttftSec || 0) > 0 ? Number(c.ttftSec) * 1000 : 0;
    sa.totalTokens += uC.tot;
    sa.inputTokens += uC.inp;
    sa.cacheCreationTokens += uC.cacheWrite;
    sa.cacheReadTokens += uC.cap;
    sa.outputTokens += uC.out;
    sa.costUSD += costV;
    sa.callCount++;
    if (sa.callCount > sa.stepCount) sa.stepCount = sa.callCount;
    const tsC = getCallSortTimestamp(c) || 0;
    if (tsC >= sa.updatedAt) {
      sa.updatedAt = tsC;
      sa.date = dKey;
      if (c.modelLabel || c.model) sa.modelLabel = c.modelLabel || c.model;
    }
  }
  // 1) 历史日聚合合成补齐：确保持久化账本 / dailyByAccount / usageByAccount 中所有账号过去 30 天及更早的历史日数据 100% 进入 usageBilling.calls
  {
    const mergedAccountDailySources = new Map();
    const registerAcctDay = (rawAcct, dKey, rec) => {
      if (!rawAcct || !dKey || !/^\d{4}-\d{2}-\d{2}$/.test(dKey) || !rec) return;
      const acct = String(rawAcct).trim().toLowerCase();
      if (!acct) return;
      const tot = Number(rec.total ?? rec.tokens ?? 0) || 0;
      if (!(tot > 0)) return;
      let acctMap = mergedAccountDailySources.get(acct);
      if (!acctMap) { acctMap = new Map(); mergedAccountDailySources.set(acct, acctMap); }
      const prev = acctMap.get(dKey);
      if (!prev || tot > prev.total) {
        acctMap.set(dKey, {
          total: tot,
          input: Math.max(0, Number(rec.input) || 0),
          cacheWrite: Math.max(0, Number(rec.cacheWrite ?? rec.cacheCreation ?? 0) || 0),
          cache: Math.max(0, Number(rec.cache) || 0),
          output: Math.max(0, Number(rec.output) || 0),
          costUSD: Number.isFinite(Number(rec.costUSD)) && Number(rec.costUSD) > 0 ? Number(rec.costUSD) : null
        });
      }
    };
    for (const [acctKey, days] of Object.entries(dailyByAccount || {})) {
      for (const [dKey, rec] of Object.entries(days || {})) registerAcctDay(acctKey, dKey, rec);
    }
    for (const [acctKey, accObj] of Object.entries(accountUsageBreakdown?.byAccount || {})) {
      for (const [dKey, rec] of Object.entries(accObj?.dailyMap || {})) registerAcctDay(acctKey, dKey, rec);
    }
    for (const [acctKey, days] of Object.entries(archiveV2?.dailyByAccount || {})) {
      for (const [dKey, rec] of Object.entries(days || {})) registerAcctDay(acctKey, dKey, rec);
    }
    for (const [acctKey, days] of Object.entries(options?.dailyByAccountFallback || {})) {
      for (const [dKey, rec] of Object.entries(days || {})) registerAcctDay(acctKey, dKey, rec);
    }
    for (const [acct, dayMap] of mergedAccountDailySources.entries()) {
      const acctModelDays = accountUsageBreakdown?.byAccount?.[acct]?.dailyModelMapBySource?.all || null;
      const acctMeta = accountUsageBreakdown?.byAccount?.[acct]?.modelMetaByKey || modelBreakdown?.modelMetaByKey || {};
      for (const [dKey, rec] of dayMap.entries()) {
        const covered = ubDayTokensByAccount.get(`${acct}|${dKey}`) || 0;
        const diffTot = rec.total - covered;
        if (!(diffTot > 0)) continue;
        const [yy, mm, dd] = dKey.split('-').map(Number);
        const baseTs = new Date(yy, mm - 1, dd, 12, 0, 0).getTime();
        const scale = rec.total > 0 ? Math.min(1, diffTot / rec.total) : 1;
        const modelDay = acctModelDays?.[dKey] || null;
        const modelEntries = modelDay
          ? Object.entries(modelDay).filter(([, mRec]) => Number(mRec?.total) > 0)
          : [];
        const modelTotSum = modelEntries.reduce((s, [, mRec]) => s + (Number(mRec.total) || 0), 0);
        const pushSyntheticPoint = (tsVal, modelLabel, exactModel, capVal, inpVal, cwVal, outVal, costVal) => {
          const poolKey = getSharedQuotaGroupKey({ model: exactModel || modelLabel }, modelLabel);
          const rowIdx = usageBilling.calls.push([
            tsVal, internBilling(acct), internBilling(''),
            internBilling(modelLabel), internBilling(''), internBilling(poolKey),
            1, capVal, inpVal + cwVal, outVal,
            costVal != null && Number.isFinite(costVal) ? costVal : null,
            cwVal, internBilling(exactModel || modelLabel),
            0, null, internBilling('chat')
          ]) - 1;
          ubDayTokensByAccount.set(`${acct}|${dKey}`, (ubDayTokensByAccount.get(`${acct}|${dKey}`) || 0) + capVal + inpVal + cwVal + outVal);
          let dayList = ubCallIndicesByDay.get(dKey);
          if (!dayList) { dayList = []; ubCallIndicesByDay.set(dKey, dayList); }
          dayList.push(rowIdx);
        };
        if (modelEntries.length > 0 && modelTotSum > 0) {
          let remTot = diffTot;
          modelEntries.forEach(([mKey, mRec], idx) => {
            const share = idx === modelEntries.length - 1 ? remTot / diffTot : Math.min(remTot, Math.round(diffTot * (Number(mRec.total) || 0) / modelTotSum)) / diffTot;
            const partTot = idx === modelEntries.length - 1 ? remTot : Math.round(diffTot * share);
            if (!(partTot > 0)) return;
            remTot = Math.max(0, remTot - partTot);
            const mScale = Number(mRec.total) > 0 ? partTot / Number(mRec.total) : 0;
            const capVal = Math.round((Number(mRec.cache) || 0) * mScale);
            const cwVal = Math.round((Number(mRec.cacheWrite ?? mRec.cacheCreation ?? 0) || 0) * mScale);
            const outVal = Math.round((Number(mRec.output) || 0) * mScale);
            const inpVal = Math.max(0, partTot - capVal - cwVal - outVal);
            const meta = acctMeta[mKey] || {};
            const mLabel = meta.variantLabel || meta.modelLabel || (mKey === UNATTRIBUTED_MODEL_KEY ? 'Gemini' : mKey);
            const costVal = rec.costUSD != null ? Number((rec.costUSD * scale * (partTot / diffTot)).toFixed(6)) : null;
            pushSyntheticPoint(baseTs + idx * 60000, mLabel, meta.modelKey || mLabel, capVal, inpVal, cwVal, outVal, costVal);
          });
        } else {
          const capVal = Math.round(rec.cache * scale);
          const cwVal = Math.round(rec.cacheWrite * scale);
          const outVal = Math.round(rec.output * scale);
          const inpVal = Math.max(0, Math.round(diffTot) - capVal - cwVal - outVal);
          const costVal = rec.costUSD != null ? Number((rec.costUSD * scale).toFixed(6)) : null;
          pushSyntheticPoint(baseTs, 'Gemini', 'Gemini', capVal, inpVal, cwVal, outVal, costVal);
        }
      }
    }
  }

  // 2) 多源会话标题解析器：trajectorySummaries -> conversationSummariesIndex -> sessionMetaHints -> c.sessionTitle/title -> 本地 brain transcript 首条 <USER_REQUEST>（缓存读取，限 48 字）
  {
    const trajectoryTitleMap = new Map();
    const ingestTrajectories = (trajObj) => {
      if (!trajObj || typeof trajObj !== 'object') return;
      for (const [rawCid, entry] of Object.entries(trajObj)) {
        if (!rawCid || !entry || typeof entry !== 'object') continue;
        const cidLower = String(rawCid).trim().toLowerCase();
        if (!cidLower || trajectoryTitleMap.has(cidLower)) continue;
        const rawT = String(entry.summary || entry.title || entry.name || '').trim();
        if (rawT) {
          const clean = extractCleanBillingTitle(rawT, 80);
          if (clean) trajectoryTitleMap.set(cidLower, clean);
        }
      }
    };
    ingestTrajectories(options?.trajectorySummaries);
    ingestTrajectories(options?.allSummaries?.trajectorySummaries);
    ingestTrajectories(extraContext?.trajectorySummaries);
    ingestTrajectories(extraContext?.allSummaries?.trajectorySummaries);
    for (const cached of _allTrajectoriesSummaryCache.values()) {
      ingestTrajectories(cached?.data?.trajectorySummaries);
    }

    const fsImplForTitles = options.fs || fs;
    let brainTranscriptMap = null;
    const ensureBrainTranscriptMap = () => {
      if (brainTranscriptMap) return brainTranscriptMap;
      brainTranscriptMap = new Map();
      for (const bRoot of brainRootDirs) {
        try {
          if (!fsImplForTitles.existsSync(bRoot)) continue;
          for (const entryName of fsImplForTitles.readdirSync(bRoot)) {
            const cidLower = String(entryName || '').trim().toLowerCase();
            if (!cidLower || brainTranscriptMap.has(cidLower)) continue;
            const stdLog = path.join(bRoot, entryName, '.system_generated', 'logs', 'transcript.jsonl');
            const directLog = path.join(bRoot, entryName, 'transcript.jsonl');
            if (fsImplForTitles.existsSync(stdLog)) brainTranscriptMap.set(cidLower, stdLog);
            else if (fsImplForTitles.existsSync(directLog)) brainTranscriptMap.set(cidLower, directLog);
          }
        } catch { }
      }
      return brainTranscriptMap;
    };

    const allTitleTargets = new Set([...ubSessionIds, ...archiveMap.keys()]);
    for (const cidLower of allTitleTargets) {
      if (!cidLower) continue;
      let resolved = trajectoryTitleMap.get(cidLower) || '';
      if (!resolved) {
        const summaryRow = conversationSummariesIndex.get(cidLower);
        if (summaryRow) {
          const rawDbTitle = String(summaryRow.title || '').trim();
          const rawDbPrev = String(summaryRow.preview || '').trim();
          resolved = rawDbTitle
            ? (extractCleanBillingTitle(rawDbTitle, 80) || rawDbTitle.slice(0, 80))
            : extractCleanBillingTitle(rawDbPrev, 48);
        }
      }
      if (!resolved) {
        const hint = sessionMetaHints.get(cidLower);
        if (hint) {
          const rawHint = String(hint.explicitTitle || hint.title || hint.firstUserMessage || '').trim();
          if (rawHint) resolved = extractCleanBillingTitle(rawHint, 64) || rawHint.slice(0, 64);
        }
      }
      if (!resolved) {
        const rawCallT = callTitleBySession.get(cidLower);
        if (rawCallT) resolved = extractCleanBillingTitle(rawCallT, 64) || rawCallT.slice(0, 64);
      }
      if (!resolved) {
        const lp = ensureBrainTranscriptMap().get(cidLower);
        if (lp) resolved = readFirstUserTitleFromTranscriptCached(lp, fsImplForTitles);
      }
      if (resolved) {
        if (ubSessionIds.has(cidLower)) usageBilling.titles[cidLower] = resolved;
        const sa = archiveMap.get(cidLower);
        if (sa && !sa.title) sa.title = resolved;
      }
    }
  }

  // 3) 工具活动归集绑定：将 sessionMetaHints（toolCounts / skillCounts / commandCounts）按四大类精确绑定到 usageBilling.calls，并对缺 hints 的日期按日兜底对齐
  {
    const sessionAssignedTotals = new Map();
    for (const [cidLower, sessCallIndices] of ubCallIndicesBySession.entries()) {
      if (!sessCallIndices.length) continue;
      const hint = sessionMetaHints.get(cidLower);
      if (!hint) continue;
      const assigned = [0, 0, 0, 0];
      const hintDateKeys = new Set([
        ...(hint.toolBucketsByDate ? hint.toolBucketsByDate.keys() : []),
        ...(hint.cmdCountByDate ? hint.cmdCountByDate.keys() : []),
        ...(hint.skillCountByDate ? hint.skillCountByDate.keys() : [])
      ]);
      for (const dk of hintDateKeys) {
        const rawDay = hint.toolBucketsByDate?.get(dk);
        const dayTotal = [
          Number(rawDay?.[0]) || 0,
          Number(rawDay?.[1]) || 0,
          Number(rawDay?.[2]) || 0,
          Number(rawDay?.[3]) || 0
        ];
        const cmdCnt = Number(hint.cmdCountByDate?.get(dk)) || 0;
        if (cmdCnt > dayTotal[1]) dayTotal[1] = cmdCnt;
        const skillCnt = Number(hint.skillCountByDate?.get(dk)) || 0;
        if (skillCnt > 0) dayTotal[3] += skillCnt;
        const directDay = ubDirectToolsBySessionDay.get(`${cidLower}|${dk}`) || [0, 0, 0, 0];
        const remDay = dayTotal.map((v, i) => Math.max(0, v - directDay[i]));
        if (!remDay.some(Boolean)) continue;
        const targetIndices = ubCallIndicesBySessionDay.get(`${cidLower}|${dk}`) || sessCallIndices;
        distributeToolBucketsToCallIndices(usageBilling.calls, targetIndices, remDay);
        for (let i = 0; i < 4; i++) assigned[i] += remDay[i];
      }
      // 兼容外部或历史仅含总计 toolCounts/skillCounts/commandCounts 但无按日明细的 hint
      const totalFromHint = [0, 0, 0, 0];
      for (const [tn, cnt] of (hint.toolCounts || new Map()).entries()) {
        const bi = classifyBillingToolBucket(tn);
        if (bi >= 0) totalFromHint[bi] += Math.max(0, Number(cnt) || 0);
      }
      let cmdSum = 0;
      for (const cnt of (hint.commandCounts || new Map()).values()) cmdSum += Math.max(0, Number(cnt) || 0);
      if (cmdSum > totalFromHint[1]) totalFromHint[1] = cmdSum;
      let skillSum = 0;
      for (const cnt of (hint.skillCounts || new Map()).values()) skillSum += Math.max(0, Number(cnt) || 0);
      if (skillSum > 0) totalFromHint[3] += skillSum;
      const directSess = ubDirectToolsBySession.get(cidLower) || [0, 0, 0, 0];
      const remSess = totalFromHint.map((v, i) => Math.max(0, v - directSess[i] - assigned[i]));
      if (remSess.some(Boolean)) {
        distributeToolBucketsToCallIndices(usageBilling.calls, sessCallIndices, remSess);
        for (let i = 0; i < 4; i++) assigned[i] += remSess[i];
      }
      sessionAssignedTotals.set(cidLower, assigned);
    }

    // 兜底对齐：若某日 crossToolAgg/crossCmdAgg/crossSkillAgg 或 dailyInsightExtras 有工具统计，但当日 usageBilling.calls 尚未绑定任何工具计数，按日安全补齐
    const globalDayToolBuckets = new Map();
    const ensureGlobalDay = (dk) => {
      let arr = globalDayToolBuckets.get(dk);
      if (!arr) { arr = [0, 0, 0, 0]; globalDayToolBuckets.set(dk, arr); }
      return arr;
    };
    for (const [tn, agg] of crossToolAgg.entries()) {
      const bi = classifyBillingToolBucket(tn);
      if (bi < 0) continue;
      for (const [dk, cnt] of Object.entries(agg?.byDate || {})) {
        if (Number(cnt) > 0) ensureGlobalDay(dk)[bi] += Number(cnt);
      }
    }
    const globalDayCmd = new Map();
    for (const agg of crossCmdAgg.values()) {
      for (const [dk, cnt] of Object.entries(agg?.byDate || {})) {
        if (Number(cnt) > 0) globalDayCmd.set(dk, (globalDayCmd.get(dk) || 0) + Number(cnt));
      }
    }
    for (const [dk, cmdCnt] of globalDayCmd.entries()) {
      const arr = ensureGlobalDay(dk);
      if (cmdCnt > arr[1]) arr[1] = cmdCnt;
    }
    for (const agg of crossSkillAgg.values()) {
      for (const [dk, cnt] of Object.entries(agg?.byDate || {})) {
        if (Number(cnt) > 0) ensureGlobalDay(dk)[3] += Number(cnt);
      }
    }
    for (const [dk, ext] of dailyInsightExtras.entries()) {
      if (Array.isArray(ext?.toolBuckets) && ext.toolBuckets.some(v => Number(v) > 0)) {
        const arr = ensureGlobalDay(dk);
        for (let i = 0; i < 4; i++) arr[i] = Math.max(arr[i], Math.max(0, Math.round(Number(ext.toolBuckets[i]) || 0)));
      }
    }
    for (const [dk, dayBuckets] of globalDayToolBuckets.entries()) {
      if (!dayBuckets.some(Boolean)) continue;
      const dayIndices = ubCallIndicesByDay.get(dk);
      if (!dayIndices || !dayIndices.length) continue;
      let alreadyAssigned = 0;
      for (const idx of dayIndices) {
        const t = usageBilling.calls[idx]?.[13];
        if (Array.isArray(t)) alreadyAssigned += t[0] + t[1] + t[2] + t[3];
      }
      if (alreadyAssigned === 0) {
        distributeToolBucketsToCallIndices(usageBilling.calls, dayIndices, dayBuckets);
      }
    }
  }

  const buildDailyInsightsMap = (sourceDailyMap, extrasMap, attachToDailyMap = false) => {
    const res = {};
    for (const [dk, dRec] of Object.entries(sourceDailyMap || {})) {
      const ext = extrasMap.get(dk);
      const exactCost = ext ? Number(ext.costUSD.toFixed(4)) : 0;
      const cw = Math.max(0, Number(dRec.cacheWrite ?? dRec.cacheCreation ?? 0) || 0);
      const inPlusCache = (Number(dRec.input) || 0) + cw + (Number(dRec.cache) || 0);
      if (attachToDailyMap && exactCost > 0 && dRec && typeof dRec === 'object') {
        dRec.costUSD = exactCost;
      }
      res[dk] = {
        tokens: Number(dRec.total) || 0,
        input: Number(dRec.input) || 0,
        cacheWrite: cw,
        cache: Number(dRec.cache) || 0,
        output: Number(dRec.output) || 0,
        costUSD: exactCost,
        calls: ext ? ext.calls : (Number(dRec.steps) || 0),
        sessions: ext ? ext.sessions.size : 0,
        cacheReadPct: inPlusCache > 0 ? Number((((Number(dRec.cache) || 0) / inPlusCache) * 100).toFixed(1)) : 0
      };
    }
    return res;
  };
  const dailyInsights = buildDailyInsightsMap(dailyMapAll, dailyInsightExtras, true);
  const dailyInsightsDesktop = buildDailyInsightsMap(mergedDesktop, dailyInsightExtrasDesktop, true);
  const dailyInsightsCli = buildDailyInsightsMap(mergedCli, dailyInsightExtrasCli, true);
  const projectAggMap = new Map();
  for (const s of archiveMap.values()) {
    const pName = String(s.workspaceTag || s.project || '').trim();
    if (!pName) continue;
    let pRec = projectAggMap.get(pName);
    if (!pRec) {
      pRec = { name: pName, count: 0, tokens: 0, costUSD: 0 };
      projectAggMap.set(pName, pRec);
    }
    pRec.count += 1;
    pRec.tokens += Number(s.totalTokens || 0);
    pRec.costUSD += Number(s.costUSD || 0);
  }
  const topProjects = Array.from(projectAggMap.values())
    .map(p => ({ ...p, costUSD: Number(p.costUSD.toFixed(4)) }))
    .sort((a, b) => (b.tokens - a.tokens) || (b.count - a.count))
    .slice(0, 20);
  const totalToolUses = Array.from(crossToolAgg.values()).reduce((s, x) => s + x.count, 0);
  const totalSkillLoads = Array.from(crossSkillAgg.values()).reduce((s, x) => s + x.count, 0);
  const totalCommandRuns = Array.from(crossCmdAgg.values()).reduce((s, x) => s + x.count, 0);
  const topTools = Array.from(crossToolAgg.values())
    .map(x => ({
      name: x.name,
      count: x.count,
      pct: totalToolUses > 0 ? Number(((x.count / totalToolUses) * 100).toFixed(1)) : 0,
      sessionCount: x.sessions.size,
      byDate: x.byDate
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 20);
  const topCommands = Array.from(crossCmdAgg.values())
    .map(x => ({
      name: x.program,
      program: x.program,
      count: x.count,
      sessionCount: x.sessions.size,
      byDate: x.byDate
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 20);
  const topSkills = Array.from(crossSkillAgg.values())
    .map(x => ({
      name: x.name,
      count: x.count,
      sessionCount: x.sessions.size,
      byDate: x.byDate
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 20);
  const sessionArchives = Array.from(archiveMap.values())
    .sort((a, b) => (b.updatedAt - a.updatedAt) || (b.totalTokens - a.totalTokens))
    .slice(0, 500)
    .map(s => {
      const inpTot = s.inputTokens + (s.cacheCreationTokens || 0) + s.cacheReadTokens;
      const tot = Math.max(1, s.totalTokens);
      const { toolCounts, skillCounts, commandCounts, ...rest } = s;
      return {
        ...rest,
        accountScopeKeys: [...(sessionAccountKeys.get(String(s.cascadeId || '').toLowerCase()) || [])].sort(),
        toolNames: [...s.toolNames].sort(),
        skillNames: [...s.skillNames].sort(),
        commandPrograms: [...s.commandPrograms].sort(),
        toolCount: [...s.toolCounts.values()].reduce((acc, v) => acc + Number(v || 0), 0),
        skillCount: [...s.skillCounts.values()].reduce((acc, v) => acc + Number(v || 0), 0),
        commandCount: [...s.commandCounts.values()].reduce((acc, v) => acc + Number(v || 0), 0),
        durationMs: Math.round(Number(s.durationMs || 0)),
        ttftMs: Math.round(Number(s.ttftMs || 0)),
        dayKeys: [...s.dayKeys].sort(),
        costUSD: Number(s.costUSD.toFixed(4)),
        cacheReadPct: inpTot > 0 ? Number(((s.cacheReadTokens / inpTot) * 100).toFixed(1)) : 0,
        compositionRatios: {
          inputPct: Math.round((s.inputTokens / tot) * 1000) / 10,
          cacheWritePct: Math.round(((s.cacheCreationTokens || 0) / tot) * 1000) / 10,
          cachePct: Math.round((s.cacheReadTokens / tot) * 1000) / 10,
          outputPct: Math.round((s.outputTokens / tot) * 1000) / 10
        }
      };
    });
  // 对账守恒：归档基线（冻结的旧账本/未持久化补记）里有、账本逐请求记录里没有的每日差额并入 unattributed，
  // 使「各账号 + 无法归属 = 全部」逐日成立；差额为负（账本多于归档）时不做修正，保持各账号原值。
  const foldResidualIntoUnattributed = (accountMap, totalDailyMap) => {
    const perDay = {};
    for (const days of Object.values(accountMap)) {
      for (const [dk, d] of Object.entries(days)) {
        const p = perDay[dk] || (perDay[dk] = { total: 0, input: 0, cacheWrite: 0, cache: 0, output: 0, steps: 0 });
        p.total += d.total; p.input += d.input; p.cacheWrite += Number(d.cacheWrite || 0); p.cache += d.cache; p.output += d.output; p.steps += d.steps;
      }
    }
    for (const [dk, rec] of Object.entries(totalDailyMap || {})) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dk) || !rec) continue;
      const p = perDay[dk] || { total: 0, input: 0, cacheWrite: 0, cache: 0, output: 0, steps: 0 };
      const resTotal = (Number(rec.total) || 0) - p.total;
      if (resTotal <= 0) continue;
      const un = accountMap.unattributed || (accountMap.unattributed = {});
      const ud = un[dk] || (un[dk] = { total: 0, input: 0, cacheWrite: 0, cache: 0, output: 0, steps: 0, costUSD: 0, sessions: new Set() });
      ud.total += resTotal;
      ud.input += Math.max(0, (Number(rec.input) || 0) - p.input);
      ud.cacheWrite += Math.max(0, Number(rec.cacheWrite || 0) - p.cacheWrite);
      ud.cache += Math.max(0, (Number(rec.cache) || 0) - p.cache);
      ud.output += Math.max(0, (Number(rec.output) || 0) - p.output);
      ud.steps += Math.max(0, (Number(rec.steps ?? rec.conversations) || 0) - p.steps);
    }
  };
  foldResidualIntoUnattributed(dailyByAccount, dailyMapAll);
  foldResidualIntoUnattributed(dailyByAccountBySource.desktop, mergedDesktop);
  foldResidualIntoUnattributed(dailyByAccountBySource.cli, mergedCli);
  const serializeAccountDaily = (src) => {
    const out = {};
    for (const [acctKey, days] of Object.entries(src)) {
      const outDays = {};
      for (const [dk, d] of Object.entries(days)) {
        outDays[dk] = {
          total: d.total,
          tokens: d.total,
          input: d.input,
          cacheWrite: Number(d.cacheWrite || 0),
          cache: d.cache,
          output: d.output,
          steps: d.steps,
          calls: d.steps,
          sessions: d.sessions.size,
          costUSD: Number(d.costUSD.toFixed(4))
        };
      }
      out[acctKey] = outDays;
    }
    return out;
  };
  const dailyByAccountOut = serializeAccountDaily(dailyByAccount);
  const dailyByAccountBySourceOut = { desktop: serializeAccountDaily(dailyByAccountBySource.desktop), cli: serializeAccountDaily(dailyByAccountBySource.cli) };
  const crossSessionInsights = {
    dailyInsights,
    dailyByAccount: dailyByAccountOut,
    dailyByAccountBySource: dailyByAccountBySourceOut,
    dailyInsightsBySource: {
      all: dailyInsights,
      desktop: dailyInsightsDesktop,
      cli: dailyInsightsCli
    },
    topProjects,
    topTools,
    topCommands,
    topSkills,
    tallyTotals: {
      projects: projectAggMap.size,
      tools: crossToolAgg.size,
      toolCalls: totalToolUses,
      skills: crossSkillAgg.size,
      skillLoads: totalSkillLoads,
      commands: crossCmdAgg.size,
      commandRuns: totalCommandRuns
    },
    archivedConversationIds: Array.from(new Set([
      ...Array.from(conversationSummariesIndex.entries())
        .filter(([, meta]) => Boolean(meta?.archived))
        .map(([cid]) => cid),
      ...Array.from((conversationSummariesIndex._annArchivedMap || loadAnnotationsArchivedIndex(summaryCandidateDirs, options)).entries())
        .filter(([, isArchived]) => Boolean(isArchived))
        .map(([cid]) => cid)
    ])),
    sessionArchives
  };

  // 利用已聚合的 archiveMap / sessionMetaHints 回填近期请求日志的会话标题
  if (Array.isArray(recentRequestLogs) && recentRequestLogs.length > 0) {
    for (const r of recentRequestLogs) {
      if (!r || r.sessionTitle || !r.cascadeId) continue;
      const cidLower = String(r.cascadeId).toLowerCase();
      const sa = archiveMap.get(cidLower);
      const summaryRow = conversationSummariesIndex.get(cidLower);
      const hint = sessionMetaHints.get(cidLower);
      const title = String(sa?.title || summaryRow?.title || hint?.explicitTitle || hint?.title || hint?.firstUserMessage || '').trim();
      if (title) r.sessionTitle = title;
    }
  }

  const usageOverviewReconciliation = typeof buildUsageOverviewReconciliation === 'function'
    ? buildUsageOverviewReconciliation(
      Array.isArray(finalCallsEntries) ? finalCallsEntries.map(e => (Array.isArray(e) ? e[1] : e)).filter(Boolean) : [],
      { accountScopeKey: 'all', source: 'all' }
    )
    : null;

  const out = {
    schemaVersion: PROJECT_VERSION,
    version: PROJECT_VERSION,
    accountScopeKey: currentAccountKey ? buildAccountScopeKey(currentAccountKey) : null,
    accountScopeVerified: Boolean(!livePlanStatusFromArchive && livePlanStatus?.email),
    currentAccountEmail: currentAccountKey || null,
    usageByAccount: accountUsageBreakdown.byAccount,
    unattributedUsage: accountUsageBreakdown.unattributed,
    dailyUsageCompareServerState,
    dailyUsageBackfillByAccount,
    usageOverviewReconciliation,
    attributionPolicy: {
      historicalFilesAttributed: false,
      description: '仅带有可靠账号归属证据的请求计入对应账号；未携带账号依据的历史会话及离线日志统一保留在未归属账本，不会默认算给当前登录账号。'
    },
    isAccountSwitched: Boolean(
      currentAccountKey &&
      prevAccountEmail &&
      String(prevAccountEmail).toLowerCase() !== String(currentAccountKey).toLowerCase()
    ),
    updatedAt: `${todayKey} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`,
    firstUseDate: earliestDate,
    quotaUsageCoverageStartMs,
    quotaUsageAccounting: 'raw_input_cache_output',
    recentModelUsage,
    speedRecords: speedRecordsOut,
    speedAggregateBuckets,
    speedMissingCallBuckets,
    recentRequestLogs,
    usageBilling,
    billingRows:[...billingRows.values()],
    crossSessionInsights,
    dynamicPricingCatalog: getDynamicPricingCatalog(),
    cascadeModelConfigs: compactModelConfigs,
    modelCapabilitiesById: livePlanStatus?.availableModelDetails || null,
    currentPeriod: {
      key: monthPrefix,
      periodType: 'calendar_month',
      label: monthPrefix,
      isCurrentMonth: true
    },
    sources: {
      desktop: {
        conversationsCount: desktopPbCount,
        transcriptsCount: transcriptJobs.filter(j => j.source === 'desktop').length
      },
      cli: {
        dirExists: cliAgDirs.some(d => fs.existsSync(d)),
        conversationsCount: cliPbCount,
        transcriptsCount: transcriptJobs.filter(j => j.source === 'cli').length
      },
      wsl: {
        distros: extraWsl.distros,
        desktopDirsCount: extraWsl.desktopDirs.length,
        cliDirsCount: extraWsl.cliDirs.length,
        skippedRoots: Array.isArray(extraWsl.skippedRoots) ? extraWsl.skippedRoots : []
      }
    },
    planStatus: effectivePlanStatus,
    rawPlanStatus: livePlanStatus,
    customPlanSettings: currentCustom,
    uiPreferences: customSettingsAll.uiPreferences || {},
    costEstimate,
    costEstimateCurrentMonth,
    costEstimateBySource: {
      all: costEstimateAll,
      desktop: costEstimateDesktop,
      cli: costEstimateCli
    },
    cacheReadStatsBySource: {
      all: cacheReadStatsAll,
      desktop: cacheReadStatsDesktop,
      cli: cacheReadStatsCli
    },
    currentMonthCacheReadStatsBySource: {
      all: currentMonthCacheReadStatsAll,
      desktop: currentMonthCacheReadStatsDesktop,
      cli: currentMonthCacheReadStatsCli
    },
    referenceCost: {
      all: referenceCostAll,
      currentMonth: referenceCostCurrentMonth,
      hybrid: referenceCostHybrid,
      currentMonthHybrid: referenceCostCurrentMonthHybrid
    },
    summary: {
      grandTotalTokens,
      totalInputTokens,
      totalCacheCreationTokens,
      totalOutputTokens,
      totalCacheTokens,
      todayTokens,
      monthTokens,
      yearTokens,
      currentMonthInput,
      currentMonthCacheCreation,
      currentMonthOutput,
      currentMonthCache,
      cacheReadStats: cacheReadStatsAll,
      currentMonthCacheReadStats: currentMonthCacheReadStatsAll,
      totalSteps,
      totalConversations,
      firstUseDate: earliestDate,
      activeDaysCount: Object.keys(dailyMapAll).length,
      costEstimate,
      costEstimateCurrentMonth,
      referenceCost: {
        all: referenceCostAll,
        currentMonth: referenceCostCurrentMonth,
        hybrid: referenceCostHybrid,
        currentMonthHybrid: referenceCostCurrentMonthHybrid
      }
    },
    dailyMap: dailyMapAll,
    dailyMapBySource: {
      all: dailyMapAll,
      desktop: mergedDesktop,
      cli: mergedCli,
      legacyUnallocated: mergedLegacyUnallocated
    },
    dailyModelMapBySource: modelBreakdown.dailyModelMapBySource,
    modelMetaByKey: modelBreakdown.modelMetaByKey
  };

  const unattributedModelTokens = Object.values(modelBreakdown.dailyModelMapBySource?.all || {}).reduce(
    (acc, dayRec) => acc + (Number(dayRec?.[UNATTRIBUTED_MODEL_KEY]?.total) || 0),
    0
  );
  const unpersistedDeskCnt = Object.keys(nextUnpersistedBySource.desktop).length;
  const unpersistedCliCnt = Object.keys(nextUnpersistedBySource.cli).length;
  const modelMetaSig = Object.keys(modelBreakdown.modelMetaByKey).sort().join(',');
  const archiveSig = `${agDir}|${earliestDate}|${totalConversations}|${grandTotalTokens}|${totalSteps}|m:${modelMetaSig}|u:${unattributedModelTokens}|up:${unpersistedDeskCnt}:${unpersistedCliCnt}|${effectivePlanStatus?.tierKey || ''}|${effectivePlanStatus?.tierId || ''}|${effectivePlanStatus?.teamsTier || ''}|${effectivePlanStatus?.actualPricePaid ?? ''}|${effectivePlanStatus?.currency || ''}|${costEstimate?.pricedCostUSD ?? ''}`;
  const isStaleCheck = typeof extraContext.isStale === 'function' ? extraContext.isStale : null;
  if (isStaleCheck && isStaleCheck()) {
    return { out, archiveSig: null, accountKey: currentAccountKey || null, stale: true };
  }

  // 持久化保存到 v2 与 v1 归档（仅在数据变化或文件不存在时原子写入，减少高频磁盘 I/O）
  const prevArchiveSig = Object.prototype.hasOwnProperty.call(extraContext, 'prevArchiveSig')
    ? extraContext.prevArchiveSig
    : collectTokenHistoryAsync._lastArchiveSig;
  try {
    const shouldWriteArchive = !options.readOnly && (
      options.agDir ||
      archiveSig !== prevArchiveSig ||
      archiveV2.legacyBaselineMigrated !== true ||
      !fs.existsSync(archivePathV2) ||
      !fs.existsSync(archivePathV1)
    );
    if (shouldWriteArchive) {
      const v2Payload = {
        version: '2.0.0',
        legacyBaselineMigrated: true,
        frozenLegacyBySource,
        unpersistedBySource: nextUnpersistedBySource,
        firstUseDate: earliestDate,
        updatedAt: out.updatedAt,
        maxConversations: totalConversations,
        planStatus: effectivePlanStatus,
        // 同时留存「未合并自定义设置的原始状态」：宿主不可达时下次采集直接回到原始状态，
        // 避免归档里的已合并结果被反复回灌导致 planStatus 每轮漂移、revision 指纹不幂等
        rawPlanStatus: livePlanStatus,
        costEstimate,
        costEstimateCurrentMonth,
        referenceCost: out.referenceCost,
        dailyMapBySource: out.dailyMapBySource,
        dailyModelMapBySource: modelBreakdown.dailyModelMapBySource,
        modelMetaByKey: modelBreakdown.modelMetaByKey
      };
      safeWriteJsonSync(archivePathV2, v2Payload);

      // 同时写回 v1 格式以保持向下完全兼容
      const v1Payload = {
        firstUseDate: earliestDate,
        maxConversations: totalConversations,
        updatedAt: out.updatedAt,
        dailyMap: dailyMapAll
      };
      safeWriteJsonSync(archivePathV1, v1Payload);
    }
  } catch { }

  const { updatedAt: _collectedAt, ...visibleHistoryRaw } = out;
  // 嵌套的 updatedAt（planStatus / rawPlanStatus 每次采集都会刷新）不参与指纹，避免数据未变时指纹变化导致缓存失效
  const stripVolatile = (o) => (o && typeof o === 'object' && !Array.isArray(o) && o.updatedAt !== undefined ? { ...o, updatedAt: undefined } : o);
  const visibleHistory = {
    ...visibleHistoryRaw,
    ...(visibleHistoryRaw.planStatus !== undefined ? { planStatus: stripVolatile(visibleHistoryRaw.planStatus) } : {}),
    ...(visibleHistoryRaw.rawPlanStatus !== undefined ? { rawPlanStatus: stripVolatile(visibleHistoryRaw.rawPlanStatus) } : {})
  };
  out.accountKey = currentAccountKey ? String(currentAccountKey) : null;
  out.revision = crypto.createHash('sha256')
    .update(String(out.accountKey || '') + '|' + JSON.stringify(visibleHistory))
    .digest('hex').slice(0, 16);

  if (canUseTranscriptDiskCache && !options.readOnly) {
    for (const k of Object.keys(transcriptDiskCacheEntries)) {
      if (!seenTranscriptNormKeys.has(k)) {
        delete transcriptDiskCacheEntries[k];
        transcriptDiskCacheDirty = true;
      }
    }
    if (transcriptDiskCacheDirty) {
      if (options.forceDiskCache || isDiskFileDueForThrottledWrite(transcriptDiskCachePath, TRANSCRIPT_DISK_CACHE_WRITE_INTERVAL_MS)) {
        try {
          safeWriteJsonSync(transcriptDiskCachePath, {
            version: TRANSCRIPT_DISK_CACHE_VERSION,
            files: transcriptDiskCacheEntries
          }, { indent: 0 });
        } catch { }
      }
    }
  }
  if (canUseDbSpeedCache && !options.readOnly && dbSpeedDiskDirty) {
    try {
      safeWriteJsonSync(dbSpeedCachePath, {
        version: DB_SPEED_CACHE_VERSION,
        files: dbSpeedDiskFiles
      }, { indent: 0 });
    } catch { }
  }

  if (options._inWorker) {
    ledgerCacheByPath.clear();
    conversationDbMetaCache.clear();
    transcriptFileCache.clear();
  }

  return {
    out,
    archiveSig,
    accountKey: currentAccountKey ? String(currentAccountKey) : null,
    stale: false
  };
}

/**
 * /token-history 重复回包跳过判据。
 * revision 是对「全部可见历史」整体做的 SHA-256（不含 updatedAt），因此请求状态、
 * 耗时、缓存命中、模型等任一可见字段变化都会改变 revision；这里只额外拦截两种必须刷新
 * 的情形：强制刷新，以及账号切换（不同账号的 revision 即便碰撞也不能复用）。
 */
function shouldSkipTokenHistoryRefresh({ force, knownRevision, revision, knownAccountKey, accountKey } = {}) {
  if (force === true) return false;
  if (typeof knownRevision !== 'string' || !knownRevision) return false;
  if (!revision || knownRevision !== revision) return false;
  if (typeof knownAccountKey === 'string' && knownAccountKey) {
    // 已知旧账号但当前账号取不到（或已变化）时，无法确认是同账号，必须刷新
    if (!accountKey) return false;
    if (knownAccountKey !== accountKey) return false;
  }
  return true;
}

async function getTokenHistoryResponse({
  force = false,
  knownRevision,
  knownAccountKey,
  origin,
  csrfToken,
  resolveCsrfToken,
  capturedCsrfToken,
  capturedCsrfOrigin,
  getCapturedCsrfToken,
  refreshCapturedCsrfToken,
  onCapturedCsrfRejected,
  sessionFetch,
  authBootstrap,
  allowDaemonFallback,
  allowHostOriginFallback
} = {}) {
  const collectOpts = {
    force,
    ...(origin ? { origin } : {}),
    ...(csrfToken ? { csrfToken } : {}),
    ...(typeof resolveCsrfToken === 'function' ? { resolveCsrfToken } : {}),
    ...(capturedCsrfToken ? { capturedCsrfToken } : {}),
    ...(capturedCsrfOrigin !== undefined ? { capturedCsrfOrigin } : {}),
    ...(typeof getCapturedCsrfToken === 'function' ? { getCapturedCsrfToken } : {}),
    ...(typeof refreshCapturedCsrfToken === 'function' ? { refreshCapturedCsrfToken } : {}),
    ...(typeof onCapturedCsrfRejected === 'function' ? { onCapturedCsrfRejected } : {}),
    ...(typeof sessionFetch === 'function' ? { sessionFetch } : {}),
    ...(authBootstrap !== undefined ? { authBootstrap } : {}),
    ...(allowDaemonFallback !== undefined ? { allowDaemonFallback } : {}),
    ...(allowHostOriginFallback !== undefined ? { allowHostOriginFallback } : {})
  };
  const data = await collectTokenHistoryAsync(collectOpts);
  const accountKey = data?.accountKey ? String(data.accountKey) : null;
  if (shouldSkipTokenHistoryRefresh({
    force,
    knownRevision,
    revision: data?.revision,
    knownAccountKey,
    accountKey
  })) {
    return { ok: true, unchanged: true, revision: data.revision, accountKey };
  }
  return { ok: true, data };
}

/**
 * 异步收集历史 Token 用量与成本汇总（优先后台 Worker 线程执行，避免阻塞宿主主进程事件循环）
 * @param {object} options
 */
/**
 * 计算 Token 历史相关磁盘目录与账本文件的极轻量 stat 签名（<1ms），
 * 用于判定 60 秒后台例行刷新时磁盘是否存在真实增量变化，避免唤醒 Worker 线程全盘重读造成主进程 900MB 内存跳变。
 */
function resolveCollectorCustomModelsPath(options = {}, resolvedDirs = null) {
  if (options && typeof options.customModelsFile === 'string' && options.customModelsFile.trim()) {
    return path.resolve(options.customModelsFile.trim());
  }
  const envFile = String(process.env.AG_METER_CUSTOM_MODELS_FILE || '').trim();
  if (envFile) return path.resolve(envFile);
  const dirs = resolvedDirs || resolvePrimaryGeminiDirs(options);
  const realHome = os.homedir();
  const normCmp = (p) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));
  if (dirs.home && normCmp(dirs.home) !== normCmp(realHome)) {
    return path.join(dirs.home, '.gemini', 'config', 'context-viewer-models.json');
  }
  const defaultAgDir = path.join(realHome, '.gemini', 'antigravity');
  if (dirs.agDir && normCmp(dirs.agDir) !== normCmp(defaultAgDir)) {
    return path.join(path.dirname(path.resolve(dirs.agDir)), 'config', 'context-viewer-models.json');
  }
  const envState = String(process.env.AG_METER_STATE_DIR || '').trim();
  if (envState) {
    return path.join(path.resolve(envState), 'context-viewer-models.json');
  }
  return path.join(dirs.home || realHome, '.gemini', 'config', 'context-viewer-models.json');
}

/**
 * 判断 conversations 目录中的文件名是否属于宿主高频抖动的摘要/WAL/锁/临时文件，不应触发历史快照缓存失效。
 */
function isTransientConversationsEntry(name) {
  if (!name || typeof name !== 'string' || name.startsWith('.')) return true;
  const lower = name.toLowerCase();
  if (
    lower === 'conversation_summaries.db'
    || lower.startsWith('conversation_summaries.db-')
    || lower.startsWith('conversation_summaries.db.')
    || lower === 'agyhub_summaries_proto.pb'
    || lower.startsWith('agyhub_summaries_proto.pb-')
    || lower.startsWith('agyhub_summaries_proto.pb.')
  ) {
    return true;
  }
  return lower.endsWith('-wal')
    || lower.endsWith('-shm')
    || lower.endsWith('-journal')
    || lower.endsWith('.tmp')
    || lower.endsWith('.lock');
}

function finalizeConversationsStableSig(pbNames, statPairs) {
  if (!pbNames.length) return 'pb:0';
  const hash = crypto.createHash('sha1').update(statPairs.join('|')).digest('hex').slice(0, 16);
  return `pb:${pbNames.length}:${pbNames[0]}:${pbNames[pbNames.length - 1]}:${hash}`;
}

/**
 * 同步计算 conversations 目录的稳定内容签名：
 * 显式跳过 conversation_summaries.db*、agyhub_summaries_proto.pb* 与 -wal/-shm/-journal/.tmp/.lock，
 * 仅对真实会话 .pb 文件的有序列表及 size:mtimeMs 计算摘要，免疫目录级 mtimeMs 抖动。
 */
function computeConversationsDirStableSigSync(convDir, statOne) {
  try {
    if (!convDir || !origFsMethods.existsSync(convDir)) return '0';
    const names = origFsMethods.readdirSync(convDir);
    const pbNames = [];
    for (const name of names) {
      if (isTransientConversationsEntry(name)) continue;
      if (name.toLowerCase().endsWith('.pb')) {
        pbNames.push(name);
      }
    }
    pbNames.sort();
    if (!pbNames.length) return 'pb:0';
    const statPairs = pbNames.map((name) => `${name}:${statOne(path.join(convDir, name))}`);
    return finalizeConversationsStableSig(pbNames, statPairs);
  } catch {
    return 'e';
  }
}

/**
 * 异步分批计算 conversations 目录的稳定内容签名（与同步版口径完全一致）。
 */
async function computeConversationsDirStableSigAsync(convDir, statOneAsync) {
  try {
    if (!convDir) return '0';
    let names;
    try {
      names = await fs.promises.readdir(convDir);
    } catch (err) {
      return err && err.code === 'ENOENT' ? '0' : 'e';
    }
    const pbNames = [];
    for (const name of names) {
      if (isTransientConversationsEntry(name)) continue;
      if (name.toLowerCase().endsWith('.pb')) {
        pbNames.push(name);
      }
    }
    pbNames.sort();
    if (!pbNames.length) return 'pb:0';
    const statPairs = [];
    const batchSize = 32;
    for (let i = 0; i < pbNames.length; i += batchSize) {
      const slice = pbNames.slice(i, i + batchSize);
      const batch = await Promise.all(slice.map(async (name) => {
        const st = await statOneAsync(path.join(convDir, name));
        return `${name}:${st}`;
      }));
      for (const item of batch) statPairs.push(item);
    }
    return finalizeConversationsStableSig(pbNames, statPairs);
  } catch {
    return 'e';
  }
}

function computeTokenHistoryFastDiskSig(options = {}) {
  try {
    const resolvedDirs = resolvePrimaryGeminiDirs(options);
    const { agDir, agCliDir } = resolvedDirs;
    const customModelsPath = resolveCollectorCustomModelsPath(options, resolvedDirs);
    const statOne = (p) => {
      try {
        if (!p || !origFsMethods.existsSync(p)) return '0';
        const s = origFsMethods.statSync(p);
        // 忽略 SQLite 0 字节空 -wal 文件，防止只读连接关闭自动清理空 WAL 引发缓存假失效
        if (p.endsWith('-wal') && s.size === 0) return '0';
        return `${s.size}:${Math.trunc(s.mtimeMs)}`;
      } catch {
        return 'e';
      }
    };
    // 移除 brain 与 conversations 文件夹自身 mtimeMs，避免 Windows 上 SQLite -wal/-shm 与临时锁抖动击穿缓存
    const parts = [
      statOne(customModelsPath),
      statOne(path.join(agDir, 'pricing_ledger_v1.json')),
      statOne(path.join(agDir, 'pricing_ledger_v1.sqlite')),
      statOne(path.join(agDir, 'pricing_ledger_v1.sqlite-wal')),
      statOne(path.join(agDir, 'pricing_ledger_v1.cold-archive.sqlite')),
      statOne(path.join(agDir, 'pricing_ledger_v1.cold-archive.sqlite-wal')),
      statOne(path.join(agDir, 'token_usage_archive_v2.json')),
      computeConversationsDirStableSigSync(path.join(agDir, 'conversations'), statOne),
      statOne(path.join(agCliDir, 'pricing_ledger_v1.json')),
      statOne(path.join(agCliDir, 'pricing_ledger_v1.sqlite')),
      statOne(path.join(agCliDir, 'pricing_ledger_v1.sqlite-wal')),
      statOne(path.join(agCliDir, 'pricing_ledger_v1.cold-archive.sqlite')),
      statOne(path.join(agCliDir, 'pricing_ledger_v1.cold-archive.sqlite-wal'))
    ];
    // 轻量 stat 扫描 brain 下各会话的 transcript.jsonl（仅 stat 元数据，零文件内容读取，确保任一会话追加写入均能立即穿透缓存）
    for (const rootDir of [agDir, agCliDir]) {
      const brainDir = path.join(rootDir, 'brain');
      try {
        if (!origFsMethods.existsSync(brainDir)) continue;
        const dirs = origFsMethods.readdirSync(brainDir);
        dirs.sort();
        for (const name of dirs) {
          if (!name || name.startsWith('.')) continue;
          const p1 = path.join(brainDir, name, '.system_generated', 'logs', 'transcript.jsonl');
          const p2 = path.join(brainDir, name, 'transcript.jsonl');
          const s1 = statOne(p1);
          const s2 = s1 === '0' ? statOne(p2) : '0';
          if (s1 !== '0' || s2 !== '0') {
            parts.push(`${name}:${s1}:${s2}`);
          }
        }
      } catch { }
    }
    for (const entry of conversations.values()) {
      const cid = entry?.result?.conversation;
      if (!cid) continue;
      parts.push(`db:${cid}:${statOne(path.join(agDir, 'conversations', `${cid}.db`))}`);
    }
    return parts.join('|');
  } catch {
    return '';
  }
}

const TOKEN_HISTORY_SNAPSHOT_CACHE_VERSION = 1;
const TOKEN_HISTORY_SNAPSHOT_FILENAME = 'token_history_snapshot_cache_v1.json';

function resetTokenHistoryMemoryCacheForTest() {
  cachedTokenHistory = null;
  cachedTokenHistoryAt = 0;
  cachedTokenHistoryScope = '';
  cachedTokenHistoryDiskSig = '';
  cachedTokenHistoryBaseSig = '';
  cachedTokenHistoryTranscriptSigs = null;
  cachedTokenHistoryTodayKey = '';
}

function expireTokenHistoryTtlForTest() {
  cachedTokenHistoryAt = 0;
}

let cachedTokenHistoryTodayKey = '';

function getTokenHistorySnapshotCachePath(options = {}) {
  const { agDir } = resolvePrimaryGeminiDirs(options);
  return path.join(agDir, TOKEN_HISTORY_SNAPSHOT_FILENAME);
}

/**
 * 异步分批计算 Token 历史相关目录与账本的轻量 stat 状态（拆分为 baseSig 与逐文件 transcriptSigs）。
 */
async function computeTokenHistoryDiskStateAsync(options = {}) {
  try {
    const resolvedDirs = resolvePrimaryGeminiDirs(options);
    const { agDir, agCliDir } = resolvedDirs;
    const customModelsPath = resolveCollectorCustomModelsPath(options, resolvedDirs);
    const statOneAsync = async (p) => {
      if (!p) return '0';
      try {
        const s = await fs.promises.stat(p);
        if (p.endsWith('-wal') && s.size === 0) return '0';
        return `${s.size}:${Math.trunc(s.mtimeMs)}`;
      } catch (err) {
        return err && err.code === 'ENOENT' ? '0' : 'e';
      }
    };

    // 移除 brain 与 conversations 文件夹自身 mtimeMs，避免 Windows 上 SQLite -wal/-shm 抖动击穿缓存
    const baseTargets = [
      customModelsPath,
      path.join(agDir, 'pricing_ledger_v1.json'),
      path.join(agDir, 'pricing_ledger_v1.sqlite'),
      path.join(agDir, 'pricing_ledger_v1.sqlite-wal'),
      path.join(agDir, 'pricing_ledger_v1.cold-archive.sqlite'),
      path.join(agDir, 'pricing_ledger_v1.cold-archive.sqlite-wal'),
      path.join(agDir, 'token_usage_archive_v2.json'),
      path.join(agDir, 'custom_plan_v1.json'),
      path.join(agCliDir, 'pricing_ledger_v1.json'),
      path.join(agCliDir, 'pricing_ledger_v1.sqlite'),
      path.join(agCliDir, 'pricing_ledger_v1.sqlite-wal'),
      path.join(agCliDir, 'pricing_ledger_v1.cold-archive.sqlite'),
      path.join(agCliDir, 'pricing_ledger_v1.cold-archive.sqlite-wal')
    ];
    const [baseParts, convStableSig] = await Promise.all([
      Promise.all(baseTargets.map(statOneAsync)),
      computeConversationsDirStableSigAsync(path.join(agDir, 'conversations'), statOneAsync)
    ]);
    const parts = [...baseParts, convStableSig];
    // coreBaseParts 仅含账本/SQLite/冷归档/归档/配置与 conversations 真实 .pb 稳定摘要（不含任何目录自身 mtimeMs）
    const coreBaseParts = [...parts];
    const transcriptSigs = new Map();

    for (const rootDir of [agDir, agCliDir]) {
      const brainDir = path.join(rootDir, 'brain');
      let dirs = [];
      try {
        dirs = (await fs.promises.readdir(brainDir)).filter(name => name && !name.startsWith('.')).sort();
      } catch {
        continue;
      }
      const batchSize = 32;
      for (let i = 0; i < dirs.length; i += batchSize) {
        const slice = dirs.slice(i, i + batchSize);
        const batchEntries = await Promise.all(slice.map(async (name) => {
          const p1 = path.join(brainDir, name, '.system_generated', 'logs', 'transcript.jsonl');
          const s1 = await statOneAsync(p1);
          if (s1 !== '0') return { sigPart: `${name}:${s1}:0`, filePath: p1, fileSig: s1 };
          const p2 = path.join(brainDir, name, 'transcript.jsonl');
          const s2 = await statOneAsync(p2);
          return s2 !== '0' ? { sigPart: `${name}:0:${s2}`, filePath: p2, fileSig: s2 } : null;
        }));
        for (const item of batchEntries) {
          if (!item) continue;
          parts.push(item.sigPart);
          transcriptSigs.set(item.filePath, item.fileSig);
        }
      }
    }

    const activeConvIds = [];
    for (const entry of conversations.values()) {
      const cid = entry?.result?.conversation;
      if (cid) activeConvIds.push(cid);
    }
    if (activeConvIds.length > 0) {
      const dbSigs = await Promise.all(activeConvIds.map(async (cid) => {
        const st = await statOneAsync(path.join(agDir, 'conversations', `${cid}.db`));
        return `db:${cid}:${st}`;
      }));
      for (const item of dbSigs) {
        parts.push(item);
        coreBaseParts.push(item);
      }
    }
    return {
      sig: parts.join('|'),
      baseSig: coreBaseParts.join('|'),
      transcriptSigs
    };
  } catch {
    return { sig: '', baseSig: '', transcriptSigs: new Map() };
  }
}

/**
 * 异步分批计算 Token 历史相关目录与账本的轻量 stat 签名，不阻塞主线程事件循环。
 */
async function computeTokenHistoryFastDiskSigAsync(options = {}) {
  const st = await computeTokenHistoryDiskStateAsync(options);
  return st.sig;
}

/**
 * 仅检查少量发生纯追加变更的 transcript.jsonl 新增字节片段是否包含实质用量、工具或标题变动。
 * 若确认 0 实质变更，返回 true 以直接复用缓存聚合结果，避免为普通日志/心跳重读数十 MB 账本。
 */
async function checkChangedTranscriptsAreNoopAsync(prevTranscriptSigs, nextTranscriptSigs, existingTotalConversations = 0) {
  if (!(prevTranscriptSigs instanceof Map) || !(nextTranscriptSigs instanceof Map)) return false;
  // 若有会话文件被删除，走常规重算以准确更新会话统计
  for (const prevPath of prevTranscriptSigs.keys()) {
    if (!nextTranscriptSigs.has(prevPath)) return false;
  }
  const changedFiles = [];
  for (const [filePath, nextSig] of nextTranscriptSigs.entries()) {
    const prevSig = prevTranscriptSigs.get(filePath);
    if (prevSig === nextSig) continue;
    const prevSize = prevSig ? Number(String(prevSig).split(':')[0]) : 0;
    const nextSize = Number(String(nextSig).split(':')[0]);
    if (!Number.isFinite(nextSize) || nextSize < 0) return false;
    // 文件截断或重写时走常规重算
    if (prevSig && nextSize < prevSize) return false;
    // 新增文件如果会推高 totalConversations，走常规重算
    if (!prevSig && nextTranscriptSigs.size > Number(existingTotalConversations || 0)) return false;
    changedFiles.push({ filePath, prevSize: prevSig ? prevSize : 0, nextSize, isNew: !prevSig });
    if (changedFiles.length > 16) return false;
  }
  if (changedFiles.length === 0) return true;

  for (const item of changedFiles) {
    const deltaBytes = item.nextSize - item.prevSize;
    if (deltaBytes <= 0) continue;
    // 单次增量超过 512 KB 时直接走子进程完整重算，避免主线程解析大块文本
    if (deltaBytes > 512 * 1024) return false;
    let chunk = '';
    let handle = null;
    try {
      handle = await fs.promises.open(item.filePath, 'r');
      const buf = Buffer.allocUnsafe(deltaBytes);
      const { bytesRead } = await handle.read(buf, 0, deltaBytes, item.prevSize);
      chunk = buf.subarray(0, bytesRead).toString('utf8');
    } catch {
      return false;
    } finally {
      if (handle) {
        try { await handle.close(); } catch { }
      }
    }
    const cidMatch = String(item.filePath || '').match(/[\\/]brain[\\/]([^\\/]+)[\\/]/i);
    const defaultCid = cidMatch ? cidMatch[1] : path.basename(item.filePath, '.jsonl');
    const lines = chunk.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      let rec = null;
      try {
        rec = parseTranscriptLineRecord(line, defaultCid, -1);
      } catch {
        return false;
      }
      if (!rec) continue;
      if ((rec.tot > 0 && rec.eventId)
        || (Array.isArray(rec.toolNames) && rec.toolNames.length > 0)
        || (Array.isArray(rec.commandPrograms) && rec.commandPrograms.length > 0)
        || (Array.isArray(rec.skillNames) && rec.skillNames.length > 0)
        || rec.explicitTitle
        || rec.workspaceHint) {
        return false;
      }
    }
  }
  return true;
}

async function readTokenHistorySnapshotCacheAsync(options, expectedScopeKey, expectedDiskState, todayKey) {
  const expectedDiskSig = typeof expectedDiskState === 'string' ? expectedDiskState : (expectedDiskState?.sig || '');
  const expectedBaseSig = typeof expectedDiskState === 'object' ? (expectedDiskState?.baseSig || '') : '';
  if (!expectedDiskSig || options.fs || options.customPlan) return null;
  try {
    const snapPath = getTokenHistorySnapshotCachePath(options);
    const raw = await fs.promises.readFile(snapPath, 'utf8');
    const parsed = JSON.parse(raw);
    if (
      !parsed
      || parsed.version !== TOKEN_HISTORY_SNAPSHOT_CACHE_VERSION
      || parsed.schemaVersion !== PROJECT_VERSION
      || parsed.scopeKey !== expectedScopeKey
      || parsed.todayKey !== todayKey
      || !parsed.out
      || !parsed.out.summary
    ) {
      return null;
    }
    if (parsed.diskSig === expectedDiskSig) {
      return {
        out: parsed.out,
        exactMatch: true,
        baseSig: parsed.baseSig || expectedBaseSig,
        transcriptSigs: (parsed.transcriptSigs && typeof parsed.transcriptSigs === 'object')
          ? new Map(Object.entries(parsed.transcriptSigs))
          : null
      };
    }
    if (
      expectedBaseSig
      && parsed.baseSig === expectedBaseSig
      && parsed.transcriptSigs
      && typeof parsed.transcriptSigs === 'object'
    ) {
      return {
        out: parsed.out,
        exactMatch: false,
        baseSig: parsed.baseSig,
        transcriptSigs: new Map(Object.entries(parsed.transcriptSigs))
      };
    }
    return null;
  } catch {
    return null;
  }
}

function writeTokenHistorySnapshotCacheSafe(options, { scopeKey, diskSig, baseSig, transcriptSigs, todayKey, out }) {
  if (!diskSig || !out || options.readOnly || options.fs || options.customPlan) return;
  try {
    const snapPath = getTokenHistorySnapshotCachePath(options);
    const serializedTranscriptSigs = transcriptSigs instanceof Map
      ? Object.fromEntries(transcriptSigs.entries())
      : (transcriptSigs && typeof transcriptSigs === 'object' ? transcriptSigs : undefined);
    safeWriteJsonSync(snapPath, {
      version: TOKEN_HISTORY_SNAPSHOT_CACHE_VERSION,
      schemaVersion: PROJECT_VERSION,
      scopeKey,
      todayKey,
      diskSig,
      ...(baseSig ? { baseSig } : {}),
      ...(serializedTranscriptSigs ? { transcriptSigs: serializedTranscriptSigs } : {}),
      savedAt: Date.now(),
      out
    }, { indent: 0 });
  } catch { }
}

async function collectTokenHistoryAsync(options = {}) {
  const scopeKey = getEffectiveScanScopeKey(options);
  const canCacheByScope = !options.fs && !options.hostFetcher && !options.customPlan;
  const canUseDiskSnapshot = !options.fs && !options.customPlan && (!options.hostFetcher || Boolean(options.agDir));
  const todayKeyNow = formatLocalDateKey(new Date());

  if (!options.force && canCacheByScope && cachedTokenHistory && cachedTokenHistoryScope === scopeKey && cachedTokenHistoryTodayKey === todayKeyNow && Date.now() - cachedTokenHistoryAt < 15000) {
    return cachedTokenHistory;
  }
  if (!options.force && canUseDiskSnapshot) {
    const curDiskState = await computeTokenHistoryDiskStateAsync(options);
    const curDiskSig = curDiskState.sig;
    if (curDiskSig) {
      if (
        canCacheByScope
        && cachedTokenHistory
        && cachedTokenHistoryScope === scopeKey
        && cachedTokenHistoryTodayKey === todayKeyNow
        && cachedTokenHistoryDiskSig
        && curDiskSig === cachedTokenHistoryDiskSig
      ) {
        incrementalReadStats.tokenHistoryDiskSigHits += 1;
        cachedTokenHistoryAt = Date.now();
        return cachedTokenHistory;
      }
      if (
        canCacheByScope
        && cachedTokenHistory
        && cachedTokenHistoryScope === scopeKey
        && cachedTokenHistoryTodayKey === todayKeyNow
        && cachedTokenHistoryBaseSig
        && curDiskState.baseSig === cachedTokenHistoryBaseSig
        && cachedTokenHistoryTranscriptSigs
      ) {
        const isNoopTranscriptDelta = await checkChangedTranscriptsAreNoopAsync(
          cachedTokenHistoryTranscriptSigs,
          curDiskState.transcriptSigs,
          cachedTokenHistory?.summary?.totalConversations || 0
        );
        if (isNoopTranscriptDelta) {
          incrementalReadStats.transcriptNoopFastPathHits += 1;
          cachedTokenHistoryDiskSig = curDiskSig;
          cachedTokenHistoryTranscriptSigs = curDiskState.transcriptSigs;
          cachedTokenHistoryAt = Date.now();
          return cachedTokenHistory;
        }
      }
      if (!cachedTokenHistory || cachedTokenHistoryScope !== scopeKey || cachedTokenHistoryTodayKey !== todayKeyNow) {
        const diskSnap = await readTokenHistorySnapshotCacheAsync(options, scopeKey, curDiskState, todayKeyNow);
        if (diskSnap && diskSnap.out) {
          let usable = diskSnap.exactMatch === true;
          if (!usable && diskSnap.transcriptSigs) {
            usable = await checkChangedTranscriptsAreNoopAsync(
              diskSnap.transcriptSigs,
              curDiskState.transcriptSigs,
              diskSnap.out?.summary?.totalConversations || 0
            );
            if (usable) {
              incrementalReadStats.transcriptNoopFastPathHits += 1;
            }
          }
          if (usable) {
            incrementalReadStats.tokenHistoryDiskSigHits += 1;
            if (canCacheByScope) {
              cachedTokenHistory = diskSnap.out;
              cachedTokenHistoryScope = scopeKey;
              cachedTokenHistoryAt = Date.now();
              cachedTokenHistoryDiskSig = curDiskSig;
              cachedTokenHistoryBaseSig = curDiskState.baseSig;
              cachedTokenHistoryTranscriptSigs = curDiskState.transcriptSigs;
              cachedTokenHistoryTodayKey = todayKeyNow;
            }
            return diskSnap.out;
          }
        }
      }
    }
  }
  if (!options.force && !options.agDir && activeScanPromise && activeScanScope === scopeKey) {
    return activeScanPromise;
  }

  const thisScanSeq = ++currentScanSequence;
  const runner = (async () => {
    const livePlanStatus = await fetchUserStatusFromHost(options);
    const prevAccountEmail = collectTokenHistoryAsync._lastAccountEmail || null;
    const prevArchiveSig = collectTokenHistoryAsync._lastArchiveSig || null;

    let result = null;
    if (canUseHistoryWorker(options)) {
      const workerPayload = {
        options: cloneCollectorOptionsForWorker(options),
        livePlanStatus,
        prevAccountEmail,
        prevArchiveSig
      };
      // 优先走短生命周期独立子进程，彻底隔离 600MB 级大账本重算堆峰值，避免拉高 Electron 主进程内存峰值
      const subResp = await runHistorySubprocessTask(workerPayload, 'collectTokenHistory', {
        ...options,
        knownRevision: (!options.force && cachedTokenHistory?.revision) ? cachedTokenHistory.revision : (options._knownRevision || null),
        knownAccountKey: (!options.force && cachedTokenHistory?.accountKey) ? cachedTokenHistory.accountKey : (options._knownAccountKey || null)
      });
      if (subResp && subResp._workerHandled) {
        if (subResp._unchangedByRevision && cachedTokenHistory && cachedTokenHistoryScope === scopeKey) {
          result = {
            out: cachedTokenHistory,
            archiveSig: subResp.result?.archiveSig || prevArchiveSig,
            accountKey: subResp.result?.accountKey || cachedTokenHistory.accountKey || null,
            stale: false,
            _snapshotWrittenInSubproc: true
          };
        } else if (subResp.result && subResp.result.out) {
          result = subResp.result;
        }
      }
      if (!result) {
        const workerResp = await runHistoryWorkerTask(workerPayload, 'collectTokenHistory', options);
        if (workerResp && workerResp._workerHandled && workerResp.result && workerResp.result.out) {
          result = workerResp.result;
        }
      }
    }

    if (!result) {
      result = await collectTokenHistoryCoreAsync(options, {
        livePlanStatus,
        prevAccountEmail,
        prevArchiveSig,
        isStale: () => !options.agDir && thisScanSeq !== currentScanSequence
      });
    }

    if (!options.agDir && thisScanSeq !== currentScanSequence) {
      return result.out;
    }
    if (result.archiveSig) {
      collectTokenHistoryAsync._lastArchiveSig = result.archiveSig;
    }
    if (canUseDiskSnapshot) {
      // 在扫描及归档写入完成之后异步采集磁盘指纹，确保下次空闲或重启可精确命中
      const nextDiskState = await computeTokenHistoryDiskStateAsync(options);
      const nextDiskSig = nextDiskState.sig;
      const nextTodayKey = formatLocalDateKey(new Date());
      if (canCacheByScope) {
        if (!options.agDir && result.accountKey) collectTokenHistoryAsync._lastAccountEmail = result.accountKey;
        cachedTokenHistory = result.out;
        cachedTokenHistoryScope = scopeKey;
        cachedTokenHistoryAt = Date.now();
        cachedTokenHistoryDiskSig = nextDiskSig;
        cachedTokenHistoryBaseSig = nextDiskState.baseSig;
        cachedTokenHistoryTranscriptSigs = nextDiskState.transcriptSigs;
        cachedTokenHistoryTodayKey = nextTodayKey;
      }
      if (nextDiskSig && !result._snapshotWrittenInSubproc) {
        const snapPath = getTokenHistorySnapshotCachePath(options);
        if (options.force || isDiskFileDueForThrottledWrite(snapPath, TOKEN_HISTORY_SNAPSHOT_WRITE_INTERVAL_MS)) {
          writeTokenHistorySnapshotCacheSafe(options, {
            scopeKey,
            diskSig: nextDiskSig,
            baseSig: nextDiskState.baseSig,
            transcriptSigs: nextDiskState.transcriptSigs,
            todayKey: nextTodayKey,
            out: result.out
          });
        }
      }
    }
    return result.out;
  })();

  if (!options.agDir) {
    activeScanScope = scopeKey;
    const tracked = runner.finally(() => {
      if (activeScanPromise === tracked) {
        activeScanPromise = null;
        activeScanScope = '';
      }
    });
    activeScanPromise = tracked;
    return tracked;
  }
  return runner;
}

/**
 * 从单个 transcript.jsonl 提取用户轮次标记、模型调用记录与可验证的子代理调用关联。
 */
function unwrapToolArg(raw) {
  if (raw === undefined || raw === null) return '';
  if (typeof raw !== 'string') return raw;
  const trimmed = raw.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (typeof parsed === 'string') return parsed;
    } catch { }
    return trimmed.slice(1, -1);
  }
  return raw;
}

function estimateTextLinesCount(str) {
  const s = String(str || '');
  if (!s) return 0;
  let count = 0;
  for (let i = 0; i < s.length; i++) {
    if (s.charCodeAt(i) === 10) count++;
  }
  return s.endsWith('\n') ? count : count + 1;
}

const READ_TOOL_NAMES = new Set(['read_file', 'view_file', 'view_file_outline', 'view_code_item', 'read', 'read_image']);
const WRITE_TOOL_NAMES = new Set(['write_file', 'edit_file', 'replace_file_content', 'multi_replace_file_content', 'write_to_file', 'write', 'edit', 'str_replace_editor']);
const SEARCH_TOOL_NAMES = new Set(['grep_search', 'find_by_name', 'list_dir', 'grep', 'glob']);
const IMAGE_TOOL_NAMES = new Set(['read_image', 'generate_image', 'image_gen', 'view_image', 'edit_image']);
const IMAGE_EXT_RE = /\.(?:png|jpe?g|webp|gif|bmp|svg|ico|tiff?)$/i;
const COMMAND_TOOL_NAMES = new Set(['run_command', 'execute_command', 'bash', 'powershell', 'pwsh', 'run_shell_command']);
const TASK_TOOL_NAMES = new Set(['manage_task', 'schedule', 'invoke_subagent', 'send_message']);

function resolveToolTurnNumber(stepIdx, ts, sortedTurns) {
  if (!Array.isArray(sortedTurns) || !sortedTurns.length) return null;
  let matched = null;
  for (const t of sortedTurns) {
    if (stepIdx !== null && t.stepIndex !== null) {
      if (t.stepIndex <= stepIdx) matched = t.turnIndex;
    } else if (ts && t.timestamp && t.timestamp <= ts + 2000) {
      matched = t.turnIndex;
    }
  }
  return matched;
}

/**
 * 从会话步骤或 transcript 事件中提取文件活动 (读/写/搜/图)、脱敏命令执行与轻量任务调度记录
 * 数据完全源自 Antigravity 本地步骤与 transcript
 */
function extractSessionToolInsights(rawToolEntries = [], turns = [], extraInsights = {}) {
  const fileMap = new Map();
  const commands = [];
  const taskEvents = [];
  const toolExecEvents = [];
  const seenKeys = new Set();
  const toolResultsByStep = extraInsights.toolResultsByStep instanceof Map ? extraInsights.toolResultsByStep : new Map();

  let totalFileOps = 0;
  let readCount = 0;
  let writeCount = 0;
  let searchCount = 0;
  let imageCount = 0;
  let totalAddedLines = 0;
  let totalRemovedLines = 0;

  for (let idx = 0; idx < rawToolEntries.length; idx++) {
    const entry = rawToolEntries[idx];
    if (!entry || !entry.name) continue;
    const toolName = String(entry.name).trim();
    const args = entry.args && typeof entry.args === 'object' ? entry.args : {};
    const stepIndex = (entry.stepIndex !== null && entry.stepIndex !== undefined && entry.stepIndex !== '' && Number.isInteger(Number(entry.stepIndex))) ? Number(entry.stepIndex) : null;
    const timestamp = Number.isFinite(Number(entry.timestamp)) && Number(entry.timestamp) > 0 ? Number(entry.timestamp) : null;
    const turnNumber = resolveToolTurnNumber(stepIndex, timestamp, turns);
    const statusUpper = String(entry.status || '').trim().toUpperCase();
    const isError = Boolean(entry.error || statusUpper === 'ERROR' || statusUpper === 'FAILED' || statusUpper === 'CANCELED' || statusUpper === 'CANCELLED');
    const durationSec = (entry.durationSec != null && Number.isFinite(Number(entry.durationSec)) && Number(entry.durationSec) >= 0)
      ? Number(Number(entry.durationSec).toFixed(2))
      : null;
    const rawOut = entry.output || (stepIndex !== null ? toolResultsByStep.get(stepIndex) : '') || '';
    const outputPreview = rawOut ? sanitizeCompositionPreview(String(rawOut), 600) : '';

    if (TASK_TOOL_NAMES.has(toolName)) {
      const action = String(unwrapToolArg(args.Action ?? args.action ?? args.TypeName ?? '') || '').trim();
      const role = String(unwrapToolArg(args.Role ?? args.role ?? '') || '').trim();
      const rawPrompt = String(unwrapToolArg(args.Prompt ?? args.Message ?? args.TaskId ?? '') || '').trim();
      const summaryText = rawPrompt ? sanitizeCommandPreview(rawPrompt.replace(/\s+/g, ' '), 96) : '';
      const promptDetail = rawPrompt ? sanitizeCompositionPreview(rawPrompt, 1200) : '';
      const taskKey = `task:${stepIndex ?? idx}:${toolName}:${action}:${role}`;
      if (!seenKeys.has(taskKey)) {
        seenKeys.add(taskKey);
        taskEvents.push({
          id: `task-${stepIndex ?? idx}-${taskEvents.length}`,
          toolName,
          stepIndex,
          turnNumber,
          action,
          role,
          subagentType: String(unwrapToolArg(args.TypeName ?? '') || '').trim(),
          summary: summaryText || `${toolName}${action ? ` · ${action}` : ''}${role ? ` · ${role}` : ''}`,
          promptDetail,
          outputPreview,
          status: isError ? 'failed' : (statusUpper === 'RUNNING' ? 'running' : 'completed'),
          durationSec,
          timestamp
        });
      }
      if (durationSec !== null) toolExecEvents.push({ stepIndex, durationSec, toolName });
      continue;
    }

    if (COMMAND_TOOL_NAMES.has(toolName)) {
      const rawCmd = String(unwrapToolArg(args.CommandLine ?? args.command ?? args.cmd ?? '') || '').trim();
      if (!rawCmd) continue;
      const dedupKey = `cmd:${stepIndex ?? idx}:${rawCmd.slice(0, 80)}`;
      if (seenKeys.has(dedupKey)) continue;
      seenKeys.add(dedupKey);

      const safeCmd = sanitizeCommandPreview(rawCmd, 220);
      const program = extractCommandProgram(rawCmd);
      const summary = String(unwrapToolArg(args.toolSummary ?? args.description ?? '') || '').trim();
      const rawDaemon = unwrapToolArg(args.IsDaemon ?? args.run_in_background ?? false);
      const waitMs = Number(unwrapToolArg(args.WaitMsBeforeAsync ?? NaN));
      const isBackground = rawDaemon === true || rawDaemon === 'true' || (Number.isFinite(waitMs) && waitMs > 0 && waitMs <= 600);
      const isSlow = Boolean(durationSec !== null && durationSec >= 5);
      let exitCode = entry.exitCode ?? null;
      if (exitCode == null && outputPreview) {
        const ecMatch = outputPreview.match(/exit(?:ed with)? code[:\s]+(-?\d+)/i);
        if (ecMatch) exitCode = Number(ecMatch[1]);
      }
      const hasExitCode = exitCode !== null && exitCode !== undefined && Number.isFinite(Number(exitCode));
      const cmdStatus = (isError || (hasExitCode && Number(exitCode) !== 0))
        ? 'failed'
        : (statusUpper === 'RUNNING'
          ? 'running'
          : (isBackground
            ? 'background'
            : (hasExitCode && Number(exitCode) === 0 ? 'completed' : 'unknown')));

      commands.push({
        id: `cmd-${stepIndex ?? idx}-${commands.length}`,
        toolName,
        stepIndex,
        turnNumber,
        program,
        command: safeCmd,
        summary,
        exitCode,
        outputPreview,
        durationSec,
        status: cmdStatus,
        isSlow,
        isBackground,
        timestamp
      });
      if (durationSec !== null) toolExecEvents.push({ stepIndex, durationSec, toolName });
      continue;
    }

    let opKind = null;
    if (IMAGE_TOOL_NAMES.has(toolName)) opKind = 'image';
    else if (WRITE_TOOL_NAMES.has(toolName)) opKind = 'write';
    else if (SEARCH_TOOL_NAMES.has(toolName)) opKind = 'search';
    else if (READ_TOOL_NAMES.has(toolName)) opKind = 'read';
    else continue;

    let rawPath = '';
    for (const k of ['Path', 'TargetFile', 'AbsolutePath', 'SearchPath', 'SearchDirectory', 'DirectoryPath', 'file_path', 'filePath', 'path']) {
      const v = unwrapToolArg(args[k]);
      if (typeof v === 'string' && v.trim()) { rawPath = v.trim(); break; }
    }
    if (!rawPath && opKind === 'search') {
      const q = unwrapToolArg(args.Query ?? args.Pattern ?? args.pattern ?? '');
      if (typeof q === 'string' && q.trim()) rawPath = `[search] ${q.trim().slice(0, 80)}`;
    }
    if (!rawPath && opKind === 'image') {
      rawPath = String(unwrapToolArg(args.ImageName ?? args.Prompt ?? '') || '[image]').slice(0, 80);
    }
    if (!rawPath) continue;
    if (opKind === 'read' && IMAGE_EXT_RE.test(rawPath)) {
      opKind = 'image';
    }

    const normPath = rawPath.replace(/\\/g, '/');
    const dedupKey = `file:${opKind}:${stepIndex ?? idx}:${normPath.toLowerCase()}`;
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);

    let addedLines = 0;
    let removedLines = 0;
    if (opKind === 'write') {
      if (toolName === 'write_file' || toolName === 'write_to_file' || toolName === 'write') {
        addedLines = estimateTextLinesCount(unwrapToolArg(args.Content ?? args.CodeContent ?? args.content ?? ''));
      } else if (toolName === 'edit_file' || toolName === 'replace_file_content' || toolName === 'edit') {
        addedLines = estimateTextLinesCount(unwrapToolArg(args.Replacement ?? args.ReplacementContent ?? args.new_string ?? ''));
        removedLines = estimateTextLinesCount(unwrapToolArg(args.Target ?? args.TargetContent ?? args.old_string ?? ''));
      } else if (toolName === 'multi_replace_file_content' && Array.isArray(args.ReplacementChunks)) {
        for (const ch of args.ReplacementChunks) {
          addedLines += estimateTextLinesCount(ch?.ReplacementContent || '');
          removedLines += estimateTextLinesCount(ch?.TargetContent || '');
        }
      }
    }

    totalFileOps++;
    if (opKind === 'read') readCount++;
    else if (opKind === 'write') writeCount++;
    else if (opKind === 'search') searchCount++;
    else if (opKind === 'image') imageCount++;
    totalAddedLines += addedLines;
    totalRemovedLines += removedLines;

    const mapKey = normPath.toLowerCase();
    let rec = fileMap.get(mapKey);
    if (!rec) {
      rec = {
        path: rawPath,
        basename: rawPath.split(/[\\/]/).pop() || rawPath,
        readCount: 0,
        writeCount: 0,
        searchCount: 0,
        imageCount: 0,
        totalCount: 0,
        addedLines: 0,
        removedLines: 0,
        lastStepIndex: stepIndex,
        lastTimestamp: timestamp,
        hasError: false,
        turnNumbers: [],
        operations: []
      };
      fileMap.set(mapKey, rec);
    }
    if (opKind === 'read') rec.readCount++;
    else if (opKind === 'write') rec.writeCount++;
    else if (opKind === 'search') rec.searchCount++;
    else if (opKind === 'image') rec.imageCount++;
    rec.totalCount++;
    rec.addedLines += addedLines;
    rec.removedLines += removedLines;
    if (isError) rec.hasError = true;
    if (stepIndex !== null && (rec.lastStepIndex === null || stepIndex > rec.lastStepIndex)) {
      rec.lastStepIndex = stepIndex;
    }
    if (timestamp !== null && (rec.lastTimestamp === null || timestamp > rec.lastTimestamp)) {
      rec.lastTimestamp = timestamp;
    }
    if (turnNumber !== null && !rec.turnNumbers.includes(turnNumber)) {
      rec.turnNumbers.push(turnNumber);
    }
    if (rec.operations.length < 24) {
      rec.operations.push({
        stepIndex,
        turnNumber,
        kind: opKind,
        toolName,
        addedLines,
        removedLines,
        status: isError ? 'failed' : 'ok',
        outputPreview: outputPreview ? outputPreview.slice(0, 260) : '',
        timestamp
      });
    }
    if (durationSec !== null) toolExecEvents.push({ stepIndex, durationSec, toolName });
  }

  const fileActivities = Array.from(fileMap.values())
    .map(r => ({
      ...r,
      primaryKind: r.writeCount > 0 ? 'write' : (r.imageCount > 0 ? 'image' : (r.searchCount > 0 && r.readCount === 0 ? 'search' : 'read'))
    }))
    .sort((a, b) => (b.lastStepIndex ?? -1) - (a.lastStepIndex ?? -1) || b.totalCount - a.totalCount)
    .slice(0, 400);

  const fileActivitySummary = {
    totalOps: totalFileOps,
    uniqueFiles: fileMap.size,
    readCount,
    writeCount,
    searchCount,
    imageCount,
    totalAddedLines,
    totalRemovedLines
  };

  const recentCommands = commands.slice(-400);
  const progCounts = new Map();
  let failedCount = 0;
  let unknownCount = 0;
  let slowCount = 0;
  let backgroundCount = 0;
  for (const c of recentCommands) {
    if (c.status === 'failed') failedCount++;
    else if (c.status === 'unknown') unknownCount++;
    if (c.isSlow) slowCount++;
    if (c.isBackground) backgroundCount++;
    progCounts.set(c.program, (progCounts.get(c.program) || 0) + 1);
  }
  const topPrograms = Array.from(progCounts.entries())
    .map(([program, count]) => ({ program, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  const commandSummary = {
    totalCount: recentCommands.length,
    failedCount,
    unknownCount,
    slowCount,
    backgroundCount,
    topPrograms
  };

  return {
    fileActivities,
    fileActivitySummary,
    commandExecutions: recentCommands,
    commandSummary,
    taskEvents: taskEvents.slice(-80),
    toolExecEvents
  };
}

const transcriptTimelineIncrementalCache = new Map();
const MAX_TRANSCRIPT_TIMELINE_CACHE_ENTRIES = 12;
const sessionTimelineResultCache = new Map();
const MAX_SESSION_TIMELINE_RESULT_CACHE_ENTRIES = 6;

function buildDbMetaCacheSig(convDir, cascadeId, extraOpts = {}) {
  if (!convDir || extraOpts.fs || isFsMonkeyPatched()) return 'none';
  try {
    const sig = getDbFileCacheSig(path.join(convDir, `${cascadeId}.db`));
    return sig ? String(sig.sig || '') : 'missing';
  } catch {
    return 'err';
  }
}

const TIMELINE_CHILD_UUID_RE = /"conversationId"\s*:\s*"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})"/gi;

/**
 * 将单条原始 JSON 事件对象瘦身为轻量语义投影后再存入 parsedEvents：
 * - 完整保留所有用量/计费/时间/模型/工具/子代理关联字段；
 * - 裁剪 TOOL_RESULT 超过 2500 字符的巨型 stdout/content（下游最多取 2400 字符），
 *   并在超大会话已超出 rawSteps 上限 (1500) 后裁剪巨型正文/思考/工具输出副本，显著削峰 V8 堆内存常驻占用。
 */
function compactTimelineEventForCache(event, currentParsedCount = 0) {
  if (!event || typeof event !== 'object') return event;
  const isToolRes = event.type === 'TOOL_RESULT' || event.source === 'TOOL_RESULT';
  const beyondRawCap = currentParsedCount >= 1600;
  const hasBigContent = typeof event.content === 'string' && event.content.length > 2600;
  const hasBigOutput = typeof event.output === 'string' && event.output.length > 2600;
  const hasBigResponse = typeof event.response === 'string' && event.response.length > 2600;
  const hasBigThinking = typeof event.thinking === 'string' && event.thinking.length > 2600;
  const hasBigPlanner = Boolean(
    event.plannerResponse
    && ((typeof event.plannerResponse.response === 'string' && event.plannerResponse.response.length > 2600)
      || (typeof event.plannerResponse.modifiedResponse === 'string' && event.plannerResponse.modifiedResponse.length > 2600)
      || (typeof event.plannerResponse.thinking === 'string' && event.plannerResponse.thinking.length > 2600))
  );
  const hasBigToolCalls = Array.isArray(event.tool_calls) && event.tool_calls.some(tc => tc && typeof tc.output === 'string' && tc.output.length > 4096);
  const needCompact = (isToolRes && (hasBigContent || hasBigOutput))
    || (beyondRawCap && (hasBigContent || hasBigOutput || hasBigResponse || hasBigThinking || hasBigPlanner))
    || hasBigToolCalls;

  if (!needCompact) return event;

  incrementalReadStats.transcriptCompactedEvents += 1;
  const copy = { ...event };

  // 裁剪前先无损提取所有子代理 conversationId（避免截断后丢失子代理关联）
  if (typeof event.content === 'string' && event.content.includes('conversationId')) {
    const cids = [];
    TIMELINE_CHILD_UUID_RE.lastIndex = 0;
    let m;
    while ((m = TIMELINE_CHILD_UUID_RE.exec(event.content)) !== null) {
      if (m[1]) cids.push(m[1]);
    }
    if (cids.length) copy._preExtractedChildCids = cids;
  }

  const maxStrLen = isToolRes ? 2500 : (beyondRawCap ? 2100 : 2500);
  if (typeof copy.content === 'string' && copy.content.length > maxStrLen) {
    copy.content = copy.content.slice(0, maxStrLen);
  }
  if (typeof copy.output === 'string' && copy.output.length > maxStrLen) {
    copy.output = copy.output.slice(0, maxStrLen);
  }
  if (beyondRawCap) {
    if (typeof copy.response === 'string' && copy.response.length > 512) {
      copy.response = copy.response.slice(0, 512);
    }
    if (typeof copy.thinking === 'string' && copy.thinking.length > 512) {
      copy.thinking = copy.thinking.slice(0, 512);
    }
    if (copy.plannerResponse && typeof copy.plannerResponse === 'object') {
      copy.plannerResponse = {
        ...copy.plannerResponse,
        ...(typeof copy.plannerResponse.response === 'string' && copy.plannerResponse.response.length > 512
          ? { response: copy.plannerResponse.response.slice(0, 512) } : {}),
        ...(typeof copy.plannerResponse.modifiedResponse === 'string' && copy.plannerResponse.modifiedResponse.length > 512
          ? { modifiedResponse: copy.plannerResponse.modifiedResponse.slice(0, 512) } : {}),
        ...(typeof copy.plannerResponse.thinking === 'string' && copy.plannerResponse.thinking.length > 512
          ? { thinking: copy.plannerResponse.thinking.slice(0, 512) } : {})
      };
    }
  }
  if (hasBigToolCalls) {
    copy.tool_calls = event.tool_calls.map(tc => {
      if (!tc || typeof tc !== 'object' || typeof tc.output !== 'string' || tc.output.length <= 4096) return tc;
      return { ...tc, output: tc.output.slice(0, 4096) };
    });
  }
  return copy;
}

/**
 * 将单条已解析的事件对象直接写入 parsedEvents，免去二次 JSON.parse 与单元素数组分配。
 */
function ingestParsedTranscriptEventIntoState(stateObj, rawEvent, cascadeId, lineIdx) {
  const { parsedEvents, stepUsageCounts, lastStepUsageByStep } = stateObj;
  let touchedPrevEmission = false;
  let replacedParsedIdx = -1;
  let replacedStepIndex = null;
  let isMultiOccExpansion = false;
  if (!rawEvent || typeof rawEvent !== 'object') {
    return { touchedPrevEmission, replacedParsedIdx, replacedStepIndex, isMultiOccExpansion };
  }

  const event = compactTimelineEventForCache(rawEvent, parsedEvents.length);
  const parsedIdx = parsedEvents.length;
  const evEntry = { event, lineIdx, _skipCallEmission: false };
  parsedEvents.push(evEntry);

  const rawS = event.step_index ?? event.stepIndex;
  const ps = rawS !== undefined && rawS !== null && rawS !== '' ? Number(rawS) : NaN;
  const si = Number.isInteger(ps) && ps >= 0 ? ps : null;
  if (si !== null && !(event.type === 'USER_INPUT' || event.type === 'user' || event.role === 'user')) {
    const evU = event.chatModel?.usage || null;
    const evInp = event.input_tokens != null ? Number(event.input_tokens || 0) : (evU?.inputTokens != null ? Number(evU.inputTokens || 0) : null);
    const evOut = event.output_tokens != null ? Number(event.output_tokens || 0) : (evU?.outputTokens != null ? Number(evU.outputTokens || 0) : null);
    const evCap = event.cache_read_tokens != null
      ? Number(event.cache_read_tokens || 0)
      : (evU?.cacheReadTokens != null ? Number(evU.cacheReadTokens || 0) : (evU?.cacheTokens != null ? Number(evU.cacheTokens || 0) : null));
    const evCw = event.cache_creation_tokens != null
      ? Number(event.cache_creation_tokens || 0)
      : (event.cache_creation_input_tokens != null
        ? Number(event.cache_creation_input_tokens || 0)
        : (evU?.cacheCreationInputTokens != null
          ? Number(evU.cacheCreationInputTokens || 0)
          : (evU?.cache_creation_input_tokens != null
            ? Number(evU.cache_creation_input_tokens || 0)
            : (evU?.cache_creation_tokens != null
              ? Number(evU.cache_creation_tokens || 0)
              : (evU?.cacheWriteTokens != null ? Number(evU.cacheWriteTokens || 0) : null)))));
    if (evInp !== null || evCap !== null || evOut !== null || evCw !== null) {
      const evRawId = extractCallId(event, cascadeId, si);
      const isFallback = isStepFallbackCallId(evRawId, cascadeId);
      const explicitId = isFallback ? '' : evRawId;
      const evCreated = event.created_at || event.createdAt || null;
      const evTs = evCreated ? Date.parse(evCreated) : NaN;
      const evModelRaw = event.chatModel?.model || event.chatModel?.responseModel || event.model || event.modelId || '';
      const evNormModel = String(normalizeModelId(evModelRaw) || evModelRaw || '').trim().toLowerCase();
      const evStatus = event.status === 'RUNNING' ? 'streaming' : 'final';
      const prev = lastStepUsageByStep.get(si);
      let isSameInvocation = false;
      if (prev) {
        if (explicitId && prev.explicitId && explicitId === prev.explicitId) {
          isSameInvocation = true;
        } else if (!explicitId && !prev.explicitId) {
          const exactSame =
            prev.normModel === evNormModel &&
            prev.inp === (evInp || 0) &&
            (prev.cw || 0) === (evCw || 0) &&
            prev.cap === (evCap || 0) &&
            prev.outp === (evOut || 0) &&
            prev.createdAt === evCreated;
          const modelsCompat = !prev.normModel || !evNormModel || prev.normModel === evNormModel;
          const timeClose = Number.isFinite(evTs) && Number.isFinite(prev.tsMs)
            ? Math.abs(evTs - prev.tsMs) <= 120000
            : prev.createdAt === evCreated;
          if (exactSame) {
            isSameInvocation = true;
          } else if (modelsCompat && timeClose) {
            if (prev.status === 'streaming') {
              isSameInvocation = true;
            } else if (evStatus === 'final' && prev.inp === (evInp || 0) && (prev.cw || 0) === (evCw || 0) && prev.cap === (evCap || 0) && (evOut || 0) >= prev.outp && prev.createdAt === evCreated) {
              isSameInvocation = true;
            }
          }
        }
      }
      if (isSameInvocation) {
        parsedEvents[prev.parsedIdx]._skipCallEmission = true;
        touchedPrevEmission = true;
        replacedParsedIdx = prev.parsedIdx;
        replacedStepIndex = si;
      } else {
        stepUsageCounts.set(si, (stepUsageCounts.get(si) || 0) + 1);
        if ((stepUsageCounts.get(si) || 0) > 1) {
          touchedPrevEmission = true;
          isMultiOccExpansion = true;
        }
      }
      lastStepUsageByStep.set(si, {
        parsedIdx,
        explicitId,
        createdAt: evCreated,
        tsMs: evTs,
        normModel: evNormModel,
        inp: evInp || 0,
        cw: evCw || 0,
        cap: evCap || 0,
        outp: evOut || 0,
        status: evStatus
      });
    }
  }
  return { touchedPrevEmission, replacedParsedIdx, replacedStepIndex, isMultiOccExpansion };
}

function ingestSingleTranscriptLineIntoState(stateObj, line, cascadeId) {
  const lineIdx = stateObj.lineCount++;
  if (!line || !line.trim()) {
    return { touchedPrevEmission: false, replacedParsedIdx: -1, replacedStepIndex: null, isMultiOccExpansion: false };
  }
  let event = null;
  try { event = JSON.parse(line); } catch {
    return { touchedPrevEmission: false, replacedParsedIdx: -1, replacedStepIndex: null, isMultiOccExpansion: false };
  }
  return ingestParsedTranscriptEventIntoState(stateObj, event, cascadeId, lineIdx);
}

/**
 * 将一批新解析的事件追加进 parsedEvents，并维护同一步骤流式覆盖与重复统计状态。
 */
function ingestTranscriptLinesIntoState(stateObj, rawLines, cascadeId) {
  let touchedPrevEmission = false;
  for (let idx = 0; idx < rawLines.length; idx++) {
    const res = ingestSingleTranscriptLineIntoState(stateObj, rawLines[idx], cascadeId);
    if (res.touchedPrevEmission) touchedPrevEmission = true;
  }
  return { touchedPrevEmission };
}

function parseTranscriptForSessionTimeline(transcriptPath, cascadeId, convDir, sourceName = 'desktop', extraOpts = {}) {
  const fsImpl = extraOpts.fs || fs;
  const uuidExtractRe = /"conversationId"\s*:\s*"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})"/gi;

  if (!transcriptPath || !fsImpl.existsSync(transcriptPath)) {
    return { turns: [], calls: [], subagentLinks: [], rawSteps: [], toolEntries: [] };
  }

  const canIncrementalIo = Boolean(
    typeof fsImpl.statSync === 'function'
    && typeof fsImpl.openSync === 'function'
    && typeof fsImpl.readSync === 'function'
    && typeof fsImpl.closeSync === 'function'
    && !isFsMonkeyPatched()
  );

  const curDbSig = buildDbMetaCacheSig(convDir, cascadeId, extraOpts);
  const normKeyPath = process.platform === 'win32' ? String(transcriptPath).toLowerCase() : String(transcriptPath);
  const cacheKey = `${normKeyPath}|${cascadeId}|${sourceName}`;

  let stateObj = null;
  let startEventIdx = 0;
  let needRebuildOutputs = true;

  if (canIncrementalIo) {
    let stat = null;
    try { stat = fsImpl.statSync(transcriptPath); } catch { stat = null; }
    if (stat) {
      const cached = transcriptTimelineIncrementalCache.get(cacheKey);
      const sameIno = stat.ino == null || cached?.ino == null || cached.ino === stat.ino;
      // 1. 文件字节大小、inode 与修改时间均未变且 db 签名一致：零磁盘 I/O、零 JSON.parse 直接命中缓存
      if (cached && sameIno && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs && cached.dbSig === curDbSig && cached.lastOutput) {
        incrementalReadStats.transcriptCacheHits += 1;
        incrementalReadStats.transcriptLastBytesRead = 0;
        const o = cached.lastOutput;
        return {
          turns: o.turns.slice(),
          calls: o.calls.slice(),
          subagentLinks: o.subagentLinks.slice(),
          rawSteps: o.rawSteps.slice(),
          toolEntries: o.toolEntries.slice(),
          toolResultsByStep: new Map(o.toolResultsByStep),
          subagentReceipts: o.subagentReceipts.slice(),
          dbMeta: o.dbMeta
        };
      }
      // 2. 文件仅在尾部追加字节：校验 ino + 头部 256B + 旧偏移前 32B 锚点后，以 1MB 块流式续读新增字节
      if (cached && sameIno && stat.size > cached.byteOffset) {
        const deltaBytes = stat.size - cached.byteOffset;
        const prevParsedLen = cached.parsedEvents.length;
        let touchedAnyPrev = false;
        let touchedOutsideLastCall = false;
        let replacedLastCallStep = null;
        let replacedLastCallHit = false;
        const noteIngestRes = (res) => {
          if (!res || !res.touchedPrevEmission) return;
          touchedAnyPrev = true;
          if (res.isMultiOccExpansion) {
            touchedOutsideLastCall = true;
            return;
          }
          // 仅覆盖本次增量之前最后一条已发射调用（或本次新增批次内部刚写入的临时流式行）时可走 O(1) 原地刷新
          if (res.replacedParsedIdx >= prevParsedLen) {
            // 覆盖的是本批次内刚追加的流式行，未触碰任何历史已发射输出
            return;
          }
          if (!replacedLastCallHit
            && cached.lastEmittedCallParsedIdx != null
            && res.replacedParsedIdx === cached.lastEmittedCallParsedIdx
            && (cached.stepUsageCounts.get(res.replacedStepIndex) || 1) === 1) {
            replacedLastCallHit = true;
            replacedLastCallStep = res.replacedStepIndex;
          } else {
            touchedOutsideLastCall = true;
          }
        };
        let streamRes = null;
        let verifyBytesRead = 0;
        let fd = null;
        try {
          fd = fsImpl.openSync(transcriptPath, 'r');
          let canResumeTimeline = true;
          if (cached.byteOffset > 0) {
            if (Buffer.isBuffer(cached.headBuf) && cached.headBuf.length > 0) {
              const curHead = readFdExactRange(fd, 0, cached.headBuf.length, fsImpl);
              verifyBytesRead += curHead.length;
              if (!curHead.equals(cached.headBuf)) {
                canResumeTimeline = false;
              }
            }
            if (canResumeTimeline && Buffer.isBuffer(cached.anchorBuf) && cached.anchorBuf.length > 0) {
              const anchorLen = cached.anchorBuf.length;
              const curAnchor = readFdExactRange(fd, cached.byteOffset - anchorLen, anchorLen, fsImpl);
              verifyBytesRead += curAnchor.length;
              if (!curAnchor.equals(cached.anchorBuf)) {
                canResumeTimeline = false;
              }
            }
          }
          if (canResumeTimeline) {
            const leftoverPrefixBuf = cached.leftoverBuf && Buffer.isBuffer(cached.leftoverBuf) && cached.leftoverBuf.length > 0
              ? cached.leftoverBuf
              : (cached.leftover ? Buffer.from(String(cached.leftover), 'utf8') : null);
            streamRes = streamFdLinesSync(
              fd,
              cached.byteOffset,
              deltaBytes,
              (lineStr) => {
                if (cached.pendingTrailingNewline) {
                  cached.pendingTrailingNewline = false;
                  if (!lineStr.trim()) return;
                }
                noteIngestRes(ingestSingleTranscriptLineIntoState(cached, lineStr, cascadeId));
              },
              {
                fsImpl,
                initialPrefixBuf: leftoverPrefixBuf,
                captureHeadBytes: (!cached.headBuf || cached.headBuf.length === 0) ? 256 : 0,
                captureAnchorBytes: 32,
                initialAnchorBuf: Buffer.isBuffer(cached.anchorBuf) ? cached.anchorBuf : Buffer.alloc(0)
              }
            );
          }
        } catch {
          streamRes = null;
        } finally {
          if (fd !== null) { try { fsImpl.closeSync(fd); } catch { } }
        }
        if (streamRes !== null) {
          incrementalReadStats.transcriptIncrementalReads += 1;
          incrementalReadStats.transcriptLastBytesRead = streamRes.bytesRead;
          cached.size = stat.size;
          cached.mtimeMs = stat.mtimeMs;
          cached.ino = stat.ino ?? cached.ino ?? null;
          cached.byteOffset = cached.byteOffset + streamRes.bytesRead;
          if ((!cached.headBuf || cached.headBuf.length === 0) && streamRes.headSample.length > 0) {
            cached.headBuf = streamRes.headSample;
          }
          if (streamRes.bytesRead > 0) {
            cached.anchorBuf = streamRes.endAnchorBuf;
          }
          if (streamRes.tailBuf.length > 0) {
            const tailStr = streamRes.tailBuf.toString('utf8');
            cached.leftoverBuf = streamRes.tailBuf;
            cached.leftover = tailStr;
            if (tailStr.trim()) {
              try {
                const parsedTailEvent = JSON.parse(tailStr);
                incrementalReadStats.transcriptDoubleParseAvoided += 1;
                if (cached.pendingTrailingNewline) {
                  cached.pendingTrailingNewline = false;
                }
                const tailLineIdx = cached.lineCount++;
                noteIngestRes(ingestParsedTranscriptEventIntoState(cached, parsedTailEvent, cascadeId, tailLineIdx));
                cached.leftover = '';
                cached.leftoverBuf = Buffer.alloc(0);
                cached.pendingTrailingNewline = true;
              } catch {
                // 半截行保留原始字节留待下次增量拼接，防止多字节 UTF-8 被截断污染
              }
            }
          } else {
            cached.leftoverBuf = Buffer.alloc(0);
            cached.leftover = '';
          }
          stateObj = cached;
          if (cached.dbSig === curDbSig && cached.lastOutput && (!touchedAnyPrev || !touchedOutsideLastCall)) {
            if (touchedAnyPrev && replacedLastCallHit && cached.calls.length > 0) {
              // O(1) 原地弹出末尾被流式新行取代的旧调用并回退 stepUsageSeen，免去全量 500 轮重建
              cached.calls.pop();
              if (replacedLastCallStep !== null) {
                const prevSeen = cached.stepUsageSeen.get(replacedLastCallStep) || 0;
                if (prevSeen <= 1) cached.stepUsageSeen.delete(replacedLastCallStep);
                else cached.stepUsageSeen.set(replacedLastCallStep, prevSeen - 1);
              }
              cached.lastEmittedCallParsedIdx = null;
              cached.lastEmittedCallStepIndex = null;
              incrementalReadStats.timelineStreamingInPlaceUpdates += 1;
            }
            startEventIdx = prevParsedLen;
            needRebuildOutputs = false;
          } else {
            cached.dbSig = curDbSig;
            startEventIdx = 0;
            needRebuildOutputs = true;
          }
        }
      } else if (cached && sameIno && stat.size === cached.size && stat.mtimeMs === cached.mtimeMs && cached.dbSig !== curDbSig) {
        // 文件未变但 .db 元数据有更新：复用已解析的 parsedEvents，无需重新读盘与 JSON.parse
        incrementalReadStats.transcriptCacheHits += 1;
        incrementalReadStats.transcriptLastBytesRead = 0;
        cached.dbSig = curDbSig;
        stateObj = cached;
        startEventIdx = 0;
        needRebuildOutputs = true;
      }
    }
  }

  if (!stateObj) {
    let stat = null;
    try {
      if (canIncrementalIo) stat = fsImpl.statSync(transcriptPath);
    } catch {
      return { turns: [], calls: [], subagentLinks: [], rawSteps: [], toolEntries: [] };
    }
    if (canIncrementalIo && stat) {
      const byteLen = stat.size;
      const nextState = {
        size: byteLen,
        mtimeMs: stat.mtimeMs,
        ino: stat.ino ?? null,
        byteOffset: 0,
        headBuf: Buffer.alloc(0),
        anchorBuf: Buffer.alloc(0),
        leftover: '',
        leftoverBuf: Buffer.alloc(0),
        pendingTrailingNewline: false,
        dbSig: curDbSig,
        lineCount: 0,
        parsedEvents: [],
        stepUsageCounts: new Map(),
        lastStepUsageByStep: new Map(),
        explicitUserTurns: [],
        fallbackUserTurns: [],
        pendingInvokes: [],
        calls: [],
        subagentLinks: [],
        rawSteps: [],
        toolEntries: [],
        toolResultsByStep: new Map(),
        subagentReceipts: [],
        stepUsageSeen: new Map(),
        lastOutput: null
      };
      let fd = null;
      let streamRes = null;
      try {
        fd = fsImpl.openSync(transcriptPath, 'r');
        streamRes = streamFdLinesSync(
          fd,
          0,
          byteLen,
          (lineStr) => {
            ingestSingleTranscriptLineIntoState(nextState, lineStr, cascadeId);
          },
          { fsImpl, captureHeadBytes: 256, captureAnchorBytes: 32 }
        );
      } catch {
        return { turns: [], calls: [], subagentLinks: [], rawSteps: [], toolEntries: [] };
      } finally {
        if (fd !== null) { try { fsImpl.closeSync(fd); } catch { } }
      }
      nextState.byteOffset = streamRes ? streamRes.bytesRead : byteLen;
      nextState.headBuf = streamRes ? streamRes.headSample : Buffer.alloc(0);
      nextState.anchorBuf = streamRes ? streamRes.endAnchorBuf : Buffer.alloc(0);
      incrementalReadStats.transcriptFullReads += 1;
      incrementalReadStats.transcriptLastBytesRead = nextState.byteOffset;
      if (streamRes && streamRes.tailBuf.length > 0) {
        const tailStr = streamRes.tailBuf.toString('utf8');
        nextState.leftover = tailStr;
        nextState.leftoverBuf = streamRes.tailBuf;
        if (tailStr.trim()) {
          try {
            const parsedTailEvent = JSON.parse(tailStr);
            incrementalReadStats.transcriptDoubleParseAvoided += 1;
            const tailLineIdx = nextState.lineCount++;
            ingestParsedTranscriptEventIntoState(nextState, parsedTailEvent, cascadeId, tailLineIdx);
            nextState.leftover = '';
            nextState.leftoverBuf = Buffer.alloc(0);
            nextState.pendingTrailingNewline = true;
          } catch {
            // 半截行保留原始字节留待下次增量拼接，防止多字节 UTF-8 被截断污染
          }
        }
      }
      stateObj = nextState;
      startEventIdx = 0;
      needRebuildOutputs = true;
      setBoundedMap(transcriptTimelineIncrementalCache, cacheKey, stateObj, MAX_TRANSCRIPT_TIMELINE_CACHE_ENTRIES);
    } else {
      let content = '';
      try {
        content = fsImpl.readFileSync(transcriptPath, 'utf8');
      } catch {
        return { turns: [], calls: [], subagentLinks: [], rawSteps: [], toolEntries: [] };
      }
      const byteLen = Buffer.byteLength(content, 'utf8');
      incrementalReadStats.transcriptFullReads += 1;
      incrementalReadStats.transcriptLastBytesRead = byteLen;
      const endsWithNl = content.endsWith('\n') || content.endsWith('\r');
      const lines = content.split(/\r?\n/);
      const leftover = (!endsWithNl && lines.length > 0) ? (lines.pop() || '') : '';
      stateObj = {
        size: byteLen,
        mtimeMs: 0,
        byteOffset: byteLen,
        leftover,
        leftoverBuf: leftover ? Buffer.from(leftover, 'utf8') : Buffer.alloc(0),
        dbSig: curDbSig,
        lineCount: 0,
        parsedEvents: [],
        stepUsageCounts: new Map(),
        lastStepUsageByStep: new Map(),
        explicitUserTurns: [],
        fallbackUserTurns: [],
        pendingInvokes: [],
        calls: [],
        subagentLinks: [],
        rawSteps: [],
        toolEntries: [],
        toolResultsByStep: new Map(),
        subagentReceipts: [],
        stepUsageSeen: new Map(),
        lastOutput: null
      };
      ingestTranscriptLinesIntoState(stateObj, lines, cascadeId);
      if (leftover && leftover.trim()) {
        try {
          const parsedLeftover = JSON.parse(leftover);
          incrementalReadStats.transcriptDoubleParseAvoided += 1;
          const leftoverLineIdx = stateObj.lineCount++;
          ingestParsedTranscriptEventIntoState(stateObj, parsedLeftover, cascadeId, leftoverLineIdx);
          stateObj.leftover = '';
          stateObj.leftoverBuf = Buffer.alloc(0);
        } catch {
          // 半截行留待下次增量拼接
        }
      }
      startEventIdx = 0;
      needRebuildOutputs = true;
    }
  }

  const dbMeta = convDir && !extraOpts.fs && !isFsMonkeyPatched()
    ? loadConversationDbMeta(path.join(convDir, `${cascadeId}.db`), cascadeId)
    : (stateObj.lastOutput?.dbMeta || null);

  if (needRebuildOutputs) {
    stateObj.explicitUserTurns = [];
    stateObj.fallbackUserTurns = [];
    stateObj.pendingInvokes = [];
    stateObj.calls = [];
    stateObj.subagentLinks = [];
    stateObj.rawSteps = [];
    stateObj.toolEntries = [];
    stateObj.toolResultsByStep = new Map();
    stateObj.subagentReceipts = [];
    stateObj.stepUsageSeen = new Map();
    stateObj.lastEmittedCallParsedIdx = null;
    stateObj.lastEmittedCallStepIndex = null;
  }

  const {
    parsedEvents,
    stepUsageCounts,
    explicitUserTurns,
    fallbackUserTurns,
    pendingInvokes,
    calls,
    subagentLinks,
    rawSteps,
    toolEntries,
    toolResultsByStep,
    subagentReceipts,
    stepUsageSeen
  } = stateObj;

  for (let idx = startEventIdx; idx < parsedEvents.length; idx++) {
    const { event, lineIdx: i, _skipCallEmission } = parsedEvents[idx];

    const rawStep = event.step_index ?? event.stepIndex;
    const parsedStep = rawStep !== undefined && rawStep !== null && rawStep !== '' ? Number(rawStep) : NaN;
    const stepIndex = Number.isInteger(parsedStep) && parsedStep >= 0 ? parsedStep : null;
    const createdAt = event.created_at || event.createdAt || null;
    const ts = createdAt ? Date.parse(createdAt) : NaN;
    const validTs = Number.isFinite(ts) && ts > 0 ? ts : null;

    if (event.type === 'TOOL_RESULT' || event.source === 'TOOL_RESULT') {
      const resBody = typeof event.content === 'string'
        ? event.content
        : (typeof event.output === 'string' ? event.output : JSON.stringify(event.content || event.output || ''));
      if (stepIndex !== null && resBody) {
        const prevTxt = toolResultsByStep.get(stepIndex) || '';
        toolResultsByStep.set(stepIndex, prevTxt ? `${prevTxt}\n${resBody}`.slice(0, 2400) : resBody.slice(0, 2400));
      }
      if (rawSteps.length < 1500) {
        rawSteps.push({
          stepIndex,
          createdAt,
          timestamp: validTs,
          type: 'TOOL_RESULT',
          status: event.status || null,
          error: event.error || null,
          content: resBody.slice(0, 2400)
        });
      }
    }

    if (event.type === 'USER_INPUT' || event.type === 'user' || event.role === 'user') {
      const textBody = typeof event.content === 'string'
        ? event.content
        : (typeof event.text === 'string' ? event.text : (typeof event.userInput === 'string' ? event.userInput : ''));
      const rawPreview = sanitizeTurnPreviewText(textBody, 120);
      if (rawSteps.length < 1500) {
        rawSteps.push({
          stepIndex,
          createdAt,
          timestamp: validTs,
          userInput: {
            userResponse: textBody,
            media: Array.isArray(event.media) ? event.media : []
          }
        });
      }
      const turnEntry = {
        stepIndex,
        timestamp: validTs,
        created_at: createdAt,
        source: event.source || 'USER_EXPLICIT',
        preview: rawPreview
      };
      if (event.source === 'SYSTEM_SDK') {
        fallbackUserTurns.push(turnEntry);
      } else {
        explicitUserTurns.push(turnEntry);
      }
      continue;
    }

    if (event.checkpoint || event.prune || event.contextPrune || event.systemMessage || event.injectSteps || event.injectedSteps || event.modeChange || event.modelChange) {
      if (rawSteps.length < 1500) {
        rawSteps.push({
          stepIndex,
          createdAt,
          timestamp: validTs,
          status: event.status,
          ...(event.checkpoint ? { checkpoint: event.checkpoint } : {}),
          ...(event.prune || event.contextPrune ? { prune: event.prune || event.contextPrune } : {}),
          ...(event.systemMessage ? { systemMessage: event.systemMessage } : {}),
          ...(event.injectSteps || event.injectedSteps ? { injectSteps: event.injectSteps || event.injectedSteps } : {}),
          ...(event.modeChange ? { modeChange: event.modeChange } : {}),
          ...(event.modelChange ? { modelChange: event.modelChange } : {})
        });
      }
    } else if (event.type === 'PLANNER_RESPONSE' || event.type === 'ASSISTANT' || event.role === 'assistant' || event.plannerResponse || typeof event.thinking === 'string') {
      const respTxt = typeof event.content === 'string'
        ? event.content
        : (event.plannerResponse?.modifiedResponse || event.plannerResponse?.response || (typeof event.response === 'string' ? event.response : ''));
      const thinkTxt = typeof event.thinking === 'string' ? event.thinking : (event.plannerResponse?.thinking || '');
      if (rawSteps.length < 1500) {
        rawSteps.push({
          stepIndex,
          createdAt,
          timestamp: validTs,
          status: event.status,
          error: event.error || null,
          plannerResponse: {
            response: respTxt,
            ...(thinkTxt ? { thinking: thinkTxt } : {})
          },
          ...(Array.isArray(event.tool_calls) && event.tool_calls.length ? { tool_calls: event.tool_calls } : {})
        });
      }
    } else if (Array.isArray(event.tool_calls) && event.tool_calls.length) {
      if (rawSteps.length < 1500) {
        rawSteps.push({
          stepIndex,
          createdAt,
          timestamp: validTs,
          status: event.status,
          error: event.error || null,
          tool_calls: event.tool_calls
        });
      }
    }

    if (Array.isArray(event.tool_calls)) {
      for (const tc of event.tool_calls) {
        if (!tc || !tc.name) continue;
        toolEntries.push({
          name: tc.name,
          args: tc.args || {},
          output: tc.output || (stepIndex !== null ? toolResultsByStep.get(stepIndex) : '') || '',
          stepIndex,
          timestamp: validTs,
          status: tc.status || event.status || null,
          error: tc.error || event.error || null,
          durationSec: tc.durationSec ?? tc.duration_sec ?? null
        });
        if (tc.name === 'invoke_subagent' || tc.name === 'send_message') {
          const cleanArg = (v) => (typeof v === 'string' ? v.replace(/^"|"$/g, '').trim() : '');
          const roleArg = cleanArg(tc.args?.Role);
          const typeArg = cleanArg(tc.args?.TypeName);
          const rcptArg = cleanArg(tc.args?.Recipient);
          const promptArg = cleanArg(tc.args?.Prompt ?? tc.args?.Message);
          pendingInvokes.push({
            stepIndex,
            toolName: tc.name,
            role: roleArg,
            typeName: typeArg,
            recipient: rcptArg
          });
          subagentReceipts.push({
            id: `rcpt-inv-${stepIndex ?? i}-${subagentReceipts.length}`,
            stepIndex,
            timestamp: validTs,
            fromAgent: 'main',
            toAgent: roleArg || typeArg || rcptArg || 'subagent',
            kind: tc.name,
            status: (tc.error || event.error) ? 'failed' : 'completed',
            summary: sanitizeCompositionPreview(`${tc.name} ${roleArg || typeArg || ''} ${promptArg}`.trim(), 110),
            detail: sanitizeCompositionPreview(promptArg || JSON.stringify(tc.args || {}), 1800)
          });
        }
      }
    }

    if ((Array.isArray(event._preExtractedChildCids) && event._preExtractedChildCids.length)
      || (typeof event.content === 'string' && event.content.includes('conversationId'))) {
      const matchedChildCids = [];
      if (Array.isArray(event._preExtractedChildCids) && event._preExtractedChildCids.length) {
        for (const cidVal of event._preExtractedChildCids) matchedChildCids.push(cidVal);
      } else {
        let m;
        uuidExtractRe.lastIndex = 0;
        while ((m = uuidExtractRe.exec(event.content)) !== null) {
          if (m[1]) matchedChildCids.push(m[1]);
        }
      }
      for (const childCid of matchedChildCids) {
        if (!childCid || childCid.toLowerCase() === String(cascadeId).toLowerCase()) continue;
        let matchedInvoke = null;
        for (let pIdx = pendingInvokes.length - 1; pIdx >= 0; pIdx--) {
          const inv = pendingInvokes[pIdx];
          if (inv.toolName === 'invoke_subagent' && (stepIndex === null || inv.stepIndex === null || Math.abs(stepIndex - inv.stepIndex) <= 15)) {
            matchedInvoke = inv;
            break;
          }
        }
        const alreadyLinked = subagentLinks.find(l => l.childCid.toLowerCase() === childCid.toLowerCase());
        if (!alreadyLinked) {
          subagentLinks.push({
            childCid,
            parentCascadeId: cascadeId,
            parentStepIndex: matchedInvoke?.stepIndex ?? stepIndex,
            subagentRole: matchedInvoke?.role || '',
            subagentType: matchedInvoke?.typeName || '',
            confidence: 'verified_tool_output'
          });
        }
      }
      if (subagentReceipts.length < 150 && typeof event.content === 'string') {
        subagentReceipts.push({
          id: `rcpt-ret-${stepIndex ?? i}-${subagentReceipts.length}`,
          stepIndex,
          timestamp: validTs,
          fromAgent: 'subagent',
          toAgent: 'main',
          kind: 'subagent_receipt',
          status: event.error ? 'failed' : 'completed',
          summary: sanitizeCompositionPreview(event.content, 110),
          detail: sanitizeCompositionPreview(event.content, 2000)
        });
      }
    }

    const u = event.chatModel?.usage || null;
    const hasTokenFields = event.input_tokens != null
      || event.output_tokens != null
      || event.cache_read_tokens != null
      || event.cache_creation_tokens != null
      || event.cache_creation_input_tokens != null
      || u != null;
    if (!hasTokenFields && !event.error && event.type !== 'PLANNER_RESPONSE') continue;

    const inp = event.input_tokens != null ? Number(event.input_tokens || 0) : (u?.inputTokens != null ? Number(u.inputTokens || 0) : null);
    const outp = event.output_tokens != null ? Number(event.output_tokens || 0) : (u?.outputTokens != null ? Number(u.outputTokens || 0) : null);
    const cap = event.cache_read_tokens != null
      ? Number(event.cache_read_tokens || 0)
      : (u?.cacheReadTokens != null ? Number(u.cacheReadTokens || 0) : (u?.cacheTokens != null ? Number(u.cacheTokens || 0) : null));
    const cacheWrite = event.cache_creation_tokens != null
      ? Number(event.cache_creation_tokens || 0)
      : (event.cache_creation_input_tokens != null
        ? Number(event.cache_creation_input_tokens || 0)
        : (u?.cacheCreationInputTokens != null
          ? Number(u.cacheCreationInputTokens || 0)
          : (u?.cache_creation_input_tokens != null
            ? Number(u.cache_creation_input_tokens || 0)
            : (u?.cache_creation_tokens != null
              ? Number(u.cache_creation_tokens || 0)
              : (u?.cacheWriteTokens != null ? Number(u.cacheWriteTokens || 0) : null)))));
    const thinking = event.thinking_output_tokens != null ? Number(event.thinking_output_tokens || 0) : (u?.thinkingOutputTokens != null ? Number(u.thinkingOutputTokens || 0) : 0);

    const hasUsageNums = inp !== null || cap !== null || outp !== null || cacheWrite !== null;
    const isModelErrorEvent = Boolean(
      event.error && (
        event.type === 'PLANNER_RESPONSE' ||
        event.type === 'MODEL_ERROR' ||
        event.type === 'LLM_ERROR' ||
        event.chatModel != null
      )
    );
    if (!hasUsageNums && !isModelErrorEvent) continue;
    if (_skipCallEmission) continue;

    const dbStep = (dbMeta && stepIndex !== null) ? dbMeta.stepMetaMap.get(stepIndex) : null;
    const model = event.chatModel?.model || event.chatModel?.responseModel || event.model || event.modelId || dbStep?.model || '';
    const modelExactId = event.chatModel?.modelId || event.modelId || dbStep?.modelExactId || '';
    const modelLabel = event.chatModel?.modelDisplayName || dbStep?.modelLabel || '';

    const stepTotalOcc = (stepIndex !== null && hasUsageNums) ? (stepUsageCounts.get(stepIndex) || 1) : 1;
    let occ = 1;
    if (stepIndex !== null && hasUsageNums) {
      occ = (stepUsageSeen.get(stepIndex) || 0) + 1;
      stepUsageSeen.set(stepIndex, occ);
    }
    const callId = (stepTotalOcc > 1 && stepIndex !== null)
      ? `${cascadeId}#${stepIndex}@${occ}`
      : (dbStep?.responseId || extractCallId(event, cascadeId, stepIndex ?? i));
    if (!callId) continue;

    const allowDbSpeed = stepTotalOcc === 1 || occ === stepTotalOcc;

    calls.push({
      callId,
      cascadeId,
      source: sourceName,
      stepIndex,
      model,
      ...(modelExactId ? { modelExactId } : {}),
      ...(modelLabel ? { modelLabel } : {}),
      inputTokens: inp,
      ...(cacheWrite !== null && cacheWrite > 0 ? { cacheCreationInputTokens: cacheWrite } : {}),
      cacheReadTokens: cap,
      cacheTokens: cap,
      outputTokens: outp,
      thinkingTokens: thinking,
      totalTokens: hasUsageNums ? ((inp || 0) + (cacheWrite || 0) + (cap || 0) + (outp || 0)) : null,
      hasInputCacheFields: inp !== null || cap !== null || cacheWrite !== null,
      ttftSec: allowDbSpeed ? (dbStep?.ttftSec ?? null) : null,
      streamingSec: allowDbSpeed ? (dbStep?.streamingSec ?? null) : null,
      status: event.status === 'RUNNING' ? 'streaming' : 'final',
      ...(event.error ? { error: String(event.error) } : {}),
      date: validTs ? formatLocalDateKey(new Date(validTs)) : null,
      dateSource: 'transcript',
      dateIsProvisional: false,
      created_at: createdAt,
      timestamp: validTs
    });
    stateObj.lastEmittedCallParsedIdx = idx;
    stateObj.lastEmittedCallStepIndex = stepIndex;
  }

  const chosenTurns = explicitUserTurns.length ? explicitUserTurns : fallbackUserTurns;
  const turns = chosenTurns.slice();
  const out = { turns, calls, subagentLinks, rawSteps, toolEntries, toolResultsByStep, subagentReceipts, dbMeta };
  if (canIncrementalIo) {
    stateObj.lastOutput = out;
  }
  return {
    turns: out.turns.slice(),
    calls: out.calls.slice(),
    subagentLinks: out.subagentLinks.slice(),
    rawSteps: out.rawSteps.slice(),
    toolEntries: out.toolEntries.slice(),
    toolResultsByStep: new Map(out.toolResultsByStep),
    subagentReceipts: out.subagentReceipts.slice(),
    dbMeta: out.dbMeta
  };
}

const subagentParentIndexCache = { dirMtimesKey: '', byParent: new Map(), at: 0 };
const subagentDbFileMetaCache = new Map();
const subagentDbScanStats = { dbOpens: 0, cacheHits: 0 };

function getSubagentDbScanStatsForTest() {
  return { ...subagentDbScanStats, cachedDbCount: subagentDbFileMetaCache.size };
}

/**
 * 仅从单库轻量表 trajectory_metadata_blob 读取父子会话关联，避免打开全表 gen_metadata 读取数百 MB BLOB。
 */
function readSubagentLinkMetaFromDb(dbPath, selfCascadeId = '') {
  const emptyMeta = { parentCascadeId: '', rootCascadeId: '', subagentType: '', subagentRole: '' };
  const sigInfo = getDbFileCacheSig(dbPath);
  if (!sigInfo || !sigInfo.dbSize) return emptyMeta;
  const cacheKey = process.platform === 'win32' ? String(dbPath).toLowerCase() : String(dbPath);
  const cached = subagentDbFileMetaCache.get(cacheKey);
  if (cached && cached.sig === sigInfo.sig) {
    subagentDbScanStats.cacheHits += 1;
    return cached.meta;
  }

  // 若 conversationDbMetaCache 已有现成解析结果，直接复用无需再开库
  const fullCached = conversationDbMetaCache.get(cacheKey);
  if (fullCached && fullCached.sig === sigInfo.sig && fullCached.value) {
    const reused = {
      parentCascadeId: fullCached.value.parentCascadeId || '',
      rootCascadeId: fullCached.value.rootCascadeId || '',
      subagentType: fullCached.value.subagentType || '',
      subagentRole: fullCached.value.subagentRole || ''
    };
    setBoundedMap(subagentDbFileMetaCache, cacheKey, { sig: sigInfo.sig, meta: reused }, MAX_SUBAGENT_DB_META_CACHE_ENTRIES);
    subagentDbScanStats.cacheHits += 1;
    return reused;
  }

  const DatabaseSync = getNodeDatabaseSync();
  if (!DatabaseSync) return emptyMeta;
  let targetUri = null;
  if (!sigInfo.hasWal || sigInfo.walSize === 0) {
    targetUri = buildSqliteImmutableUri(dbPath);
  } else if (sigInfo.hasShm) {
    targetUri = buildSqliteModeRoUri(dbPath);
  } else {
    return emptyMeta;
  }

  let parentCascadeId = '';
  let rootCascadeId = '';
  let subagentType = '';
  let subagentRole = '';
  let hasTrajectoryMetaTable = false;
  let db = null;
  try {
    subagentDbScanStats.dbOpens += 1;
    db = new DatabaseSync(targetUri, { readOnly: true });
    try {
      const tmbRows = db.prepare('SELECT data FROM trajectory_metadata_blob LIMIT 2').all();
      hasTrajectoryMetaTable = true;
      for (const row of tmbRows) {
        const tm = extractTrajectoryBlobMeta(row?.data, selfCascadeId);
        if (!parentCascadeId && tm.parentCascadeId) parentCascadeId = tm.parentCascadeId;
        if (!rootCascadeId && tm.rootCascadeId) rootCascadeId = tm.rootCascadeId;
        if (!subagentType && tm.subagentType) subagentType = tm.subagentType;
        if (!subagentRole && tm.subagentRole) subagentRole = tm.subagentRole;
      }
    } catch { }
    // 仅在缺失 trajectory_metadata_blob 表的极老小库 (< 10MB) 回退抽检前几行 gen_metadata
    if (!hasTrajectoryMetaTable && !parentCascadeId && sigInfo.dbSize < 10 * 1024 * 1024) {
      try {
        const rows = db.prepare('SELECT data FROM gen_metadata LIMIT 16').all();
        for (const row of rows) {
          const entries = extractStepMetaFromGenMetadataBlob(row?.data);
          for (const item of entries) {
            if (!item) continue;
            if (!parentCascadeId && item.parentCascadeId) parentCascadeId = item.parentCascadeId;
            if (!rootCascadeId && item.rootCascadeId) rootCascadeId = item.rootCascadeId;
            if (!subagentType && item.subagentType) subagentType = item.subagentType;
          }
        }
      } catch { }
    }
  } catch {
    return emptyMeta;
  } finally {
    if (db) {
      try { db.close(); } catch { }
    }
  }

  const meta = { parentCascadeId, rootCascadeId, subagentType, subagentRole };
  setBoundedMap(subagentDbFileMetaCache, cacheKey, { sig: sigInfo.sig, meta }, MAX_SUBAGENT_DB_META_CACHE_ENTRIES);
  return meta;
}

/**
 * 基于单库增量缓存扫描所有可用根目录 conversations/*.db，查找显式记录了 parentCascadeId / rootCascadeId 的子代理会话。
 */
function findSubagentChildrenFromConvDirs(parentCascadeId, convDirs = [], options = {}) {
  if (!parentCascadeId || options.fs || isFsMonkeyPatched()) return [];
  const normParent = String(parentCascadeId).trim().toLowerCase();
  const dirSigParts = [];
  const uniqueConvDirs = dedupeScanPaths(convDirs);
  for (const d of uniqueConvDirs) {
    try {
      if (origFsMethods.existsSync(d)) {
        const st = origFsMethods.statSync(d);
        dirSigParts.push(`${d}:${st.mtimeMs}`);
      }
    } catch { }
  }
  const dirKey = dirSigParts.join('|');
  const needsRebuild = Boolean(options.forceRecheckDir)
    || subagentParentIndexCache.dirMtimesKey !== dirKey
    || (Date.now() - subagentParentIndexCache.at) > 300000;
  if (needsRebuild) {
    const nextByParent = new Map();
    for (const cDir of uniqueConvDirs) {
      try {
        if (!origFsMethods.existsSync(cDir)) continue;
        for (const name of origFsMethods.readdirSync(cDir)) {
          if (!name.endsWith('.db')) continue;
          const cid = name.slice(0, -3);
          const dbMeta = readSubagentLinkMetaFromDb(path.join(cDir, name), cid);
          const pRaw = String(dbMeta.parentCascadeId || '').trim();
          const rRaw = String(dbMeta.rootCascadeId || '').trim();
          const parentKeys = new Set([pRaw.toLowerCase(), rRaw.toLowerCase()].filter(k => k && k !== cid.toLowerCase()));
          for (const pk of parentKeys) {
            let list = nextByParent.get(pk);
            if (!list) { list = []; nextByParent.set(pk, list); }
            if (!list.some(item => item.childCid === cid && item.convDir === cDir)) {
              list.push({
                childCid: cid,
                parentCascadeId: pRaw || rRaw,
                rootCascadeId: rRaw || pRaw,
                subagentType: dbMeta.subagentType || '',
                subagentRole: dbMeta.subagentRole || '',
                convDir: cDir
              });
            }
          }
        }
      } catch { }
    }
    subagentParentIndexCache.dirMtimesKey = dirKey;
    subagentParentIndexCache.byParent = nextByParent;
    subagentParentIndexCache.at = Date.now();
  }
  return subagentParentIndexCache.byParent.get(normParent) || [];
}

function findSessionTranscriptInRoots(targetCid, rootEntries = [], fsImpl = fs) {
  for (const r of rootEntries) {
    if (!r || !r.dir) continue;
    const candidates = [
      path.join(r.dir, 'brain', targetCid, '.system_generated', 'logs', 'transcript.jsonl'),
      path.join(r.dir, 'brain', targetCid, 'transcript.jsonl')
    ];
    for (const tp of candidates) {
      if (fsImpl.existsSync(tp)) {
        return { path: tp, convDir: path.join(r.dir, 'conversations'), source: r.source || 'desktop' };
      }
    }
  }
  return null;
}

/**
 * 同步收集与指定主会话明确关联的可验证子代理调用（仅只读访问本地目录与传入账本数组）
 */
function collectVerifiedSubagentCallsForSessionSync({ cascadeId, rootEntries = [], initialLinks = [], ledgerCalls = null, loadLedgerCallsByIds = null, parseOptions = {} } = {}) {
  const cid = String(cascadeId || '').trim();
  const fsImpl = parseOptions.fs || fs;
  const subagentMap = new Map();
  for (const link of (Array.isArray(initialLinks) ? initialLinks : [])) {
    if (link && link.childCid) {
      subagentMap.set(String(link.childCid).toLowerCase(), { ...link });
    }
  }

  const dbChildren = findSubagentChildrenFromConvDirs(cid, rootEntries.map(r => path.join(r.dir, 'conversations')), parseOptions);
  for (const dc of dbChildren) {
    const k = dc.childCid.toLowerCase();
    const existing = subagentMap.get(k);
    if (!existing) {
      subagentMap.set(k, {
        childCid: dc.childCid,
        parentCascadeId: dc.parentCascadeId || cid,
        parentStepIndex: null,
        subagentRole: dc.subagentRole || '',
        subagentType: dc.subagentType || '',
        confidence: 'verified_db_meta'
      });
    } else if (!existing.subagentType && dc.subagentType) {
      existing.subagentType = dc.subagentType;
    }
  }

  const subagentLinks = Array.from(subagentMap.values());
  let scopedLedgerCalls = Array.isArray(ledgerCalls) ? ledgerCalls : [];
  if (!Array.isArray(ledgerCalls) && typeof loadLedgerCallsByIds === 'function' && subagentLinks.length > 0) {
    try {
      scopedLedgerCalls = loadLedgerCallsByIds(subagentLinks.map(l => l.childCid)) || [];
    } catch {
      scopedLedgerCalls = [];
    }
  }
  const subagentCalls = [];
  for (const link of subagentLinks) {
    const childFile = findSessionTranscriptInRoots(link.childCid, rootEntries, fsImpl);
    const childNorm = link.childCid.toLowerCase();
    let childDbMeta = null;
    if (childFile) {
      const childParsed = parseTranscriptForSessionTimeline(childFile.path, link.childCid, childFile.convDir, childFile.source, parseOptions);
      childDbMeta = childParsed.dbMeta || null;
      for (const cc of childParsed.calls) {
        subagentCalls.push({
          ...cc,
          agentRole: 'subagent',
          parentCascadeId: link.parentCascadeId || cid,
          parentStepIndex: link.parentStepIndex ?? null,
          subagentType: link.subagentType || childDbMeta?.subagentType || '',
          subagentRole: link.subagentRole || childDbMeta?.subagentRole || '',
          attributionConfidence: link.confidence
        });
      }
    }
    for (const lc of scopedLedgerCalls) {
      if (!lc || !lc.cascadeId) continue;
      if (String(lc.cascadeId).toLowerCase() === childNorm) {
        subagentCalls.push({
          ...lc,
          agentRole: 'subagent',
          parentCascadeId: link.parentCascadeId || cid,
          parentStepIndex: link.parentStepIndex ?? null,
          subagentType: link.subagentType || childDbMeta?.subagentType || '',
          subagentRole: link.subagentRole || childDbMeta?.subagentRole || '',
          attributionConfidence: link.confidence
        });
      }
    }
  }
  return { subagentLinks, subagentCalls };
}

/**
 * 聚合指定会话的按用户轮次请求时间线与可验证子代理调用（仅只读访问，复用现有本地目录与账本）。
 */
async function collectSessionTimelineCoreAsync(cascadeId, options = {}) {
  const cid = String(cascadeId || '').trim();
  if (!cid || cid.includes('..') || cid.includes('/') || cid.includes('\\')) {
    return { cascadeId: cid, turns: [], unlinkedSubagentCalls: [], totalCalls: 0, mainCallsCount: 0, subagentCallsCount: 0, cacheSummary: summarizeCacheReadStats([]), latestCall: null, subagentLinks: [] };
  }

  const { agDir, agCliDir } = resolvePrimaryGeminiDirs(options);
  const extraWsl = await discoverWslGeminiDirsAsync(options);

  const rootEntries = [
    ...dedupeScanPaths([agDir, ...(Array.isArray(options.extraAgDirs) ? options.extraAgDirs : []), ...extraWsl.desktopDirs]).map(d => ({ dir: d, source: 'desktop' })),
    ...dedupeScanPaths([agCliDir, ...(Array.isArray(options.extraAgCliDirs) ? options.extraAgCliDirs : []), ...extraWsl.cliDirs]).map(d => ({ dir: d, source: 'cli' }))
  ];

  const mainFile = findSessionTranscriptInRoots(cid, rootEntries, options.fs || fs);
  // 基于磁盘文件 stat 签名与 liveCalls/liveSteps 签名命中缓存，杜绝静止长会话每 2 秒在 Worker 内全量重读并跨线程克隆大对象
  const canUseTimelineResultCache = !options.fs && !isFsMonkeyPatched() && !options.bypassTimelineCache;
  let timelineCacheKey = '';
  let timelineInputSig = '';
  if (canUseTimelineResultCache) {
    let trSig = 'none';
    if (mainFile?.path) {
      try {
        const st = origFsMethods.statSync(mainFile.path);
        trSig = `${mainFile.path}:${st.size}:${st.mtimeMs}`;
      } catch { trSig = 'err'; }
    }
    let dbSig = 'none';
    const dbConvDir = mainFile?.convDir || (rootEntries[0]?.dir ? path.join(rootEntries[0].dir, 'conversations') : '');
    if (dbConvDir) {
      try {
        const dbs = getDbFileCacheSig(path.join(dbConvDir, `${cid}.db`));
        dbSig = dbs ? String(dbs.sig || '') : 'missing';
      } catch { dbSig = 'err'; }
    }
    let ledgerSig = 'none';
    try {
      const lp = path.join(agDir, 'pricing_ledger_v1.json');
      const sp = getPricingLedgerSqlitePath(lp);
      const wp = sp ? `${sp}-wal` : '';
      const statPart = (fp) => {
        if (!fp || !origFsMethods.existsSync(fp)) return '0';
        const s = origFsMethods.statSync(fp);
        return `${s.size}:${Math.trunc(s.mtimeMs)}`;
      };
      ledgerSig = `${statPart(lp)}|s=${statPart(sp)}|w=${statPart(wp)}`;
    } catch { ledgerSig = 'err'; }
    const lcArr = Array.isArray(options.liveCalls) ? options.liveCalls : [];
    const lcTail = lcArr.slice(-2).map(c => `${c?.callId || ''}:${c?.status || ''}:${c?.totalTokens || 0}:${c?.outputTokens || 0}`).join(',');
    const lsArr = Array.isArray(options.liveSteps) ? options.liveSteps : [];
    const lsLast = lsArr.length ? lsArr[lsArr.length - 1] : null;
    const lsSig = `${lsArr.length}:${lsLast?.stepIndex ?? lsLast?.idx ?? ''}:${lsLast?.status || ''}`;
    timelineCacheKey = `${cid.toLowerCase()}|${agDir}`;
    timelineInputSig = `${trSig}|${dbSig}|${ledgerSig}|lc=${lcArr.length}:${lcTail}|ls=${lsSig}|t=${String(options.sessionTitle || '')}`;
    const cachedTl = sessionTimelineResultCache.get(timelineCacheKey);
    if (cachedTl && cachedTl.sig === timelineInputSig && cachedTl.result) {
      incrementalReadStats.timelineCacheHits += 1;
      return cachedTl.result;
    }
  }

  const allTurns = [];
  const allCalls = [];
  const mainRawSteps = [];
  const mainToolEntries = [];
  const subagentMap = new Map();
  let mainDbMeta = null;

  // 1. 解析主会话自身 transcript + .db
  let mainToolResultsByStep = new Map();
  let mainSubagentReceipts = [];
  if (mainFile) {
    const parsed = parseTranscriptForSessionTimeline(mainFile.path, cid, mainFile.convDir, mainFile.source, options);
    appendArrayItems(allTurns, parsed.turns);
    appendArrayItems(allCalls, parsed.calls);
    if (Array.isArray(parsed.rawSteps)) appendArrayItems(mainRawSteps, parsed.rawSteps);
    if (Array.isArray(parsed.toolEntries)) appendArrayItems(mainToolEntries, parsed.toolEntries);
    if (parsed.toolResultsByStep instanceof Map) mainToolResultsByStep = parsed.toolResultsByStep;
    if (Array.isArray(parsed.subagentReceipts)) mainSubagentReceipts = parsed.subagentReceipts;
    if (parsed.dbMeta) mainDbMeta = parsed.dbMeta;
    for (const link of parsed.subagentLinks) {
      subagentMap.set(link.childCid.toLowerCase(), link);
    }
  } else if (!options.fs && !isFsMonkeyPatched()) {
    for (const r of rootEntries) {
      const dbP = path.join(r.dir, 'conversations', `${cid}.db`);
      if (fs.existsSync(dbP)) {
        mainDbMeta = loadConversationDbMeta(dbP, cid);
        break;
      }
    }
  }

  // 2. 合并前端 / RPC 传入的 liveSteps（识别当前尚未写入磁盘的最新轮次、工具活动与 invoke_subagent 调用）
  if (Array.isArray(options.liveSteps) && options.liveSteps.length) {
    for (let idx = 0; idx < options.liveSteps.length; idx++) {
      const s = options.liveSteps[idx];
      if (!s || typeof s !== 'object') continue;
      const stepIndex = Number.isInteger(Number(s.stepIndex ?? s.idx)) ? Number(s.stepIndex ?? s.idx) : idx;
      const stepTs = s.timestamp || (s.createdAt ? Date.parse(s.createdAt) : null);
      if (Array.isArray(s.tool_calls)) {
        for (const tc of s.tool_calls) {
          if (tc?.name) {
            mainToolEntries.push({
              name: tc.name,
              args: tc.args || {},
              stepIndex,
              timestamp: stepTs,
              status: tc.status || s.status || null,
              error: tc.error || s.error || null,
              durationSec: tc.durationSec ?? null
            });
          }
        }
      } else if (s.runCommand) {
        mainToolEntries.push({
          name: 'run_command',
          args: { CommandLine: s.runCommand.commandLine || s.runCommand.command || '', toolSummary: s.runCommand.summary || '' },
          stepIndex,
          timestamp: stepTs,
          status: s.status || null,
          error: s.errorMessage || null
        });
      } else if (s.viewFile && (s.viewFile.absolutePathUri || s.viewFile.path)) {
        mainToolEntries.push({
          name: 'read_file',
          args: { Path: s.viewFile.absolutePathUri || s.viewFile.path },
          stepIndex,
          timestamp: stepTs,
          status: s.status || null
        });
      } else if (s.writeToFile && (s.writeToFile.targetFileUri || s.writeToFile.path)) {
        mainToolEntries.push({
          name: 'write_file',
          args: { Path: s.writeToFile.targetFileUri || s.writeToFile.path },
          stepIndex,
          timestamp: stepTs,
          status: s.status || null
        });
      }
      if (s.userInput) {
        const u = s.userInput;
        const rawText = String(u.userResponse || (u.items || []).map(item => item.text || '').join(' ') || '');
        const rawPreview = sanitizeTurnPreviewText(rawText, 120);
        const already = allTurns.some(t => t.stepIndex === stepIndex);
        if (!already) {
          allTurns.push({
            stepIndex,
            timestamp: s.timestamp || (s.createdAt ? Date.parse(s.createdAt) : null),
            created_at: s.createdAt || null,
            source: u.source || 'USER_EXPLICIT',
            preview: rawPreview
          });
        }
      }
    }
  }

  // 3. 合并来自当前会话 RPC / 前端传来的 liveCalls
  const cascadeConfigs = Array.isArray(options.cascadeModelConfigs) ? options.cascadeModelConfigs : [];
  if (Array.isArray(options.liveCalls)) {
    for (const c of options.liveCalls) {
      if (!c || typeof c !== 'object') continue;
      if (c.cascadeId && String(c.cascadeId).toLowerCase() !== cid.toLowerCase()) continue;
      const dbStep = (mainDbMeta && Number.isInteger(Number(c.stepIndex)))
        ? mainDbMeta.stepMetaMap.get(Number(c.stepIndex))
        : null;
      allCalls.push({
        ...c,
        cascadeId: c.cascadeId || cid,
        modelExactId: c.modelExactId || dbStep?.modelExactId || resolveStableModelId(c, cascadeConfigs) || undefined,
        modelLabel: c.modelLabel || dbStep?.modelLabel || undefined
      });
    }
  }

  // 4. 按会话偏移索引仅读取当前会话（及关联子代理）的持久化账本记录，避免加载整份百 MB 账本
  const ledgerSliceOpts = { ...(options.fs ? { fs: options.fs } : {}), ...(options.readOnly ? { readOnly: true } : {}) };
  const mainLedgerCalls = loadLedgerCallsForCascadeSync(agDir, [cid], ledgerSliceOpts);
  for (const lc of mainLedgerCalls) {
    if (lc) allCalls.push(lc);
  }

  // 5-6. 收集已验证关联子代理（tool output + .db 元数据）的 transcript + .db + ledger 调用
  const { subagentLinks, subagentCalls } = collectVerifiedSubagentCallsForSessionSync({
    cascadeId: cid,
    rootEntries,
    initialLinks: Array.from(subagentMap.values()),
    ledgerCalls: null,
    loadLedgerCallsByIds: (childIds) => loadLedgerCallsForCascadeSync(agDir, childIds, ledgerSliceOpts),
    parseOptions: options
  });
  for (const sc of subagentCalls) {
    allCalls.push(sc);
  }

  const prelimTurns = [...allTurns].sort((a, b) => ((a.stepIndex ?? 0) - (b.stepIndex ?? 0)) || ((a.timestamp || 0) - (b.timestamp || 0)))
    .map((t, i) => ({ ...t, turnIndex: i + 1 }));
  const toolInsights = extractSessionToolInsights(mainToolEntries, prelimTurns, { toolResultsByStep: mainToolResultsByStep });
  try {
    const touchedPaths = (toolInsights?.fileActivities || []).map(f => f?.path).filter(Boolean);
    const knownWs = conversationWorkspaces?.get?.(String(cid || '').toLowerCase()) || '';
    registerSessionTouchedFiles(cid, touchedPaths, knownWs);
  } catch { }

  const grouped = groupSessionCallsByTurns(allTurns, allCalls, {
    cascadeId: cid,
    sessionSource: mainFile?.source || mainLedgerCalls.find(call => call?.cascadeId === cid && call.source)?.source,
    cascadeModelConfigs: cascadeConfigs,
    userStatus: options.userStatus || null,
    budgetTokens: options.budgetTokens || null,
    toolExecEvents: toolInsights.toolExecEvents,
    taskEvents: toolInsights.taskEvents,
    subagentReceipts: mainSubagentReceipts
  });
  const combinedEventSteps = Array.isArray(options.liveSteps) && options.liveSteps.length
    ? options.liveSteps.map((s, idx) => ({ ...s, stepIndex: Number.isInteger(Number(s?.stepIndex ?? s?.idx)) ? Number(s?.stepIndex ?? s?.idx) : idx }))
    : mainRawSteps;
  const analyzedStepsSummary = combinedEventSteps.length ? analyzeSteps(combinedEventSteps) : null;
  const contextChangeEvents = detectContextChangeEvents(combinedEventSteps, allCalls, {
    cascadeId: cid,
    cascadeModelConfigs: cascadeConfigs,
    turns: grouped.turns
  });
  const executionTrace = buildExecutionTrace(combinedEventSteps, grouped.turns ? grouped.turns.flatMap(t => t.calls || []).concat(grouped.unlinkedSubagentCalls || []) : allCalls, {
    turns: grouped.turns,
    toolEntries: mainToolEntries
  });
  const attachmentsDetail = (analyzedStepsSummary?.media || []).map((m, idx) => {
    let meta = null;
    if (m.inlineData && String(m.mime || '').startsWith('image/')) {
      meta = inspectInlineImageMeta(m.uri, m.mime, m.inlineData);
    }
    const estLow = meta ? calcImageTokens(meta.width, meta.height)[0] : 0;
    return {
      id: `att-tl-${idx}`,
      name: m.name || 'attachment',
      mime: m.mime || '',
      sizeBytes: meta?.bytes || (typeof m.inlineData === 'string' ? Math.round(m.inlineData.length * 0.75) : 0),
      width: meta?.width || null,
      height: meta?.height || null,
      dimensions: meta?.width && meta?.height ? `${meta.width}×${meta.height}` : null,
      estimatedTokens: estLow || 258,
      references: Number(m.references || 1),
      source: m.source || 'user'
    };
  });
  const firstTurnTitle = grouped.turns?.[0]?.preview || mainTurnsFallbackTitle(combinedEventSteps) || '';
  const recentConversationTurns = (() => {
    try {
      const { extractTurnsFromRawSteps } = require('./meter-next-prompt');
      const srcSteps = combinedEventSteps.length ? combinedEventSteps : mainRawSteps;
      return extractTurnsFromRawSteps(srcSteps, 10).map(tr => ({
        role: tr.role,
        sourceType: tr.sourceType,
        text: typeof tr.text === 'string' ? tr.text.slice(-1600) : '',
        status: tr.status || 'completed',
        ...(tr.toolSummary ? { toolSummary: String(tr.toolSummary).slice(0, 360) } : {})
      }));
    } catch {
      return [];
    }
  })();
  const timelineResult = {
    ...grouped,
    sessionTitle: String(options.sessionTitle || firstTurnTitle || '').trim(),
    recentConversationTurns,
    compositionFromSteps: analyzedStepsSummary
      ? {
        groups: analyzedStepsSummary.groups,
        compositionSubgroups: analyzedStepsSummary.compositionSubgroups,
        stepCompositionItems: analyzedStepsSummary.stepCompositionItems,
        sequentialSlices: analyzedStepsSummary.sequentialSlices,
        userMessages: analyzedStepsSummary.userMessages,
        assistantMessages: analyzedStepsSummary.assistantMessages,
        checkpointCount: analyzedStepsSummary.checkpointCount
      }
      : null,
    sequentialSlices: analyzedStepsSummary?.sequentialSlices || [],
    attachmentsDetail,
    executionTrace,
    agentCollabHub: grouped.agentFleetSummary || null,
    contextChangeEvents,
    contextFromDb: mainDbMeta?.latestContext || null,
    contextByStep: mainDbMeta?.contextByStep || [],
    contextEnvInventory: (() => { try { return collectContextEnvInventory(); } catch { return null; } })(),
    fileActivities: toolInsights.fileActivities,
    fileActivitySummary: toolInsights.fileActivitySummary,
    commandExecutions: toolInsights.commandExecutions,
    commandSummary: toolInsights.commandSummary,
    subagentLinks,
    subagentNote: mainDbMeta?.skippedReason ? `db_${mainDbMeta.skippedReason}` : null
  };
  if (canUseTimelineResultCache && timelineCacheKey && timelineInputSig) {
    setBoundedMap(sessionTimelineResultCache, timelineCacheKey, { sig: timelineInputSig, result: timelineResult }, MAX_SESSION_TIMELINE_RESULT_CACHE_ENTRIES);
  }
  return timelineResult;
}

function mainTurnsFallbackTitle(steps) {
  if (!Array.isArray(steps)) return '';
  for (const s of steps) {
    if (s?.userInput) {
      const txt = s.userInput.userResponse || (s.userInput.items || []).map(it => it?.text || '').join(' ');
      const cleaned = sanitizeTurnPreviewText(txt, 56);
      if (cleaned) return cleaned;
    }
  }
  return '';
}

async function collectSessionTimelineAsync(cascadeId, options = {}) {
  if (canUseHistoryWorker(options)) {
    const workerResp = await runHistoryWorkerTask({
      cascadeId,
      options: cloneCollectorOptionsForWorker(options)
    }, 'collectSessionTimeline', options);
    if (workerResp && workerResp._workerHandled && workerResp.result) {
      return workerResp.result;
    }
  }
  return collectSessionTimelineCoreAsync(cascadeId, options);
}

if (process.env.AG_COLLECTOR_HISTORY_SUBPROC === '1' && process.env.AG_HIST_REQ_FILE && process.env.AG_HIST_RES_FILE && process.env.AG_HIST_META_FILE) {
  if (!String(__filename || '').toLowerCase().includes('.asar')) {
    process.noAsar = true;
  }
  (async () => {
    const reqFile = process.env.AG_HIST_REQ_FILE;
    const resFile = process.env.AG_HIST_RES_FILE;
    const metaFile = process.env.AG_HIST_META_FILE;
    try {
      const req = JSON.parse(fs.readFileSync(reqFile, 'utf8'));
      const env = req?.env;
      if (env && typeof env === 'object') {
        for (const [k, v] of Object.entries(env)) {
          if (v === undefined) delete process.env[k];
          else process.env[k] = v;
        }
      }
      const payload = req?.payload || {};
      const opts = { ...(payload.options || {}), _inWorker: true };
      const result = await collectTokenHistoryCoreAsync(opts, {
        livePlanStatus: payload.livePlanStatus ?? null,
        prevAccountEmail: payload.prevAccountEmail ?? null,
        prevArchiveSig: payload.prevArchiveSig ?? null
      });
      const outRev = result?.out?.revision || null;
      const outAcct = result?.out?.accountKey ? String(result.out.accountKey) : (result?.accountKey ? String(result.accountKey) : null);
      const unchangedByRevision = Boolean(
        req?.knownRevision
        && outRev
        && req.knownRevision === outRev
        && (!req.knownAccountKey || (outAcct && req.knownAccountKey === outAcct))
      );
      if (!unchangedByRevision) {
        fs.writeFileSync(resFile, JSON.stringify(result), 'utf8');
      }
      fs.writeFileSync(metaFile, JSON.stringify({
        ok: true,
        unchangedByRevision,
        revision: outRev,
        archiveSig: result?.archiveSig || null,
        accountKey: outAcct
      }), 'utf8');
      process.exit(0);
    } catch (err) {
      try {
        fs.writeFileSync(metaFile, JSON.stringify({
          ok: false,
          error: err?.message || String(err)
        }), 'utf8');
      } catch { }
      process.exit(1);
    }
  })();
}

if (!isMainThread && workerData && workerData.agCollectorHistoryWorker && parentPort) {
  parentPort.on('message', async (msg) => {
    const { id, cmd, payload, env } = msg || {};
    const prevEnv = {};
    if (env && typeof env === 'object') {
      for (const [k, v] of Object.entries(env)) {
        prevEnv[k] = process.env[k];
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
    try {
      if (cmd === 'collectTokenHistory') {
        const opts = { ...(payload?.options || {}), _inWorker: true };
        const result = await collectTokenHistoryCoreAsync(opts, {
          livePlanStatus: payload?.livePlanStatus ?? null,
          prevAccountEmail: payload?.prevAccountEmail ?? null,
          prevArchiveSig: payload?.prevArchiveSig ?? null
        });
        parentPort.postMessage({ id, ok: true, result });
      } else if (cmd === 'recordModelCalls') {
        const opts = { ...(payload?.options || {}), _inWorker: true };
        const result = recordModelCalls(payload?.newCalls || [], opts);
        // createRecordResult 附带 valueOf 函数，跨 Worker 边界时须剥离函数属性避免 StructuredClone 抛 DataCloneError
        const plainResult = {
          ok: result ? result.ok !== false : false,
          changed: Boolean(result && result.changed),
          ...(result?.error ? { error: result.error } : {}),
          ...(result?.phase ? { phase: result.phase } : {}),
          ...(result?.code ? { code: result.code } : {})
        };
        parentPort.postMessage({ id, ok: true, result: plainResult });
      } else if (cmd === 'collectSessionTimeline') {
        const opts = { ...(payload?.options || {}), _inWorker: true };
        const result = await collectSessionTimelineCoreAsync(payload?.cascadeId || '', opts);
        parentPort.postMessage({ id, ok: true, result });
      } else {
        throw new Error(`Unknown collector worker command: ${cmd}`);
      }
    } catch (err) {
      parentPort.postMessage({ id, ok: false, error: err?.message || String(err) });
    } finally {
      for (const [k, oldV] of Object.entries(prevEnv)) {
        if (oldV === undefined) delete process.env[k];
        else process.env[k] = oldV;
      }
    }
  });
}

function collectTokenHistory(options = {}) {
  const scopeKey = getEffectiveScanScopeKey(options);
  const canCacheByScope = !options.fs && !options.hostFetcher && !options.customPlan;
  // 同步封装：如果缓存可用直接返回，否则启动异步刷新并返回缓存或空壳
  if (!options.force && canCacheByScope && cachedTokenHistory && cachedTokenHistoryScope === scopeKey && Date.now() - cachedTokenHistoryAt < 15000) {
    return cachedTokenHistory;
  }
  // 触发异步更新
  void collectTokenHistoryAsync(options);
  return (cachedTokenHistory && cachedTokenHistoryScope === scopeKey) ? cachedTokenHistory : {
    schemaVersion: PROJECT_VERSION,
    version: PROJECT_VERSION,
    loading: true,
    updatedAt: '',
    firstUseDate: null,
    planStatus: parseUserPlanStatus(null),
    costEstimate: { pricedCostUSD: 0, coveragePercent: 0, byModel: {} },
    summary: { grandTotalTokens: 0, todayTokens: 0, monthTokens: 0, yearTokens: 0, totalConversations: 0, activeDaysCount: 0 },
    quotaUsageCoverageStartMs: null,
    quotaUsageAccounting: 'raw_input_cache_output',
    recentModelUsage: [],
    dailyMap: {},
    dailyMapBySource: { all: {}, desktop: {}, cli: {} }
  };
}

// ============================================================================
// 一键启动 CLI 模式已抽离至 meter-cli-launcher.js，当前文件保持完全兼容导出
// ============================================================================

// ============================================================================
// 在线更新模块 (GitHub Releases 探测、SHA-256 校验与仅使用标准库热安装)
// ============================================================================

const OFFICIAL_REPO = 'elviscjn-cjn/antigravity-context-viewer';
const OFFICIAL_RELEASES_API = `https://api.github.com/repos/${OFFICIAL_REPO}/releases`;
const OFFICIAL_RELEASES_WEB_BASE = `https://github.com/${OFFICIAL_REPO}/releases`;
const OFFICIAL_RELEASES_ATOM = `${OFFICIAL_RELEASES_WEB_BASE}.atom`;
const OFFICIAL_RELEASES_LATEST = `${OFFICIAL_RELEASES_WEB_BASE}/latest`;
const MAX_GITHUB_TEXT_BYTES = 4 * 1024 * 1024;
const MAX_GITHUB_STREAM_BYTES = 100 * 1024 * 1024;

let cachedUpdateCheck = null;
let cachedUpdateCheckAt = 0;
let cachedUpdateCheckKey = null;
let isApplyingUpdate = false;

/**
 * 校验下载重定向地址是否属于受信任的 GitHub / 官方资产 CDN（支持相对路径按 baseUrl 解析）
 */
function isAllowedDownloadRedirectUrl(targetUrlStr, baseUrlStr = null) {
  try {
    if (!targetUrlStr || typeof targetUrlStr !== 'string') return false;
    const u = baseUrlStr ? new URL(targetUrlStr, baseUrlStr) : new URL(targetUrlStr);
    if (u.protocol !== 'https:') return false;
    if (u.username || u.password) return false;
    const host = u.hostname.toLowerCase();
    if (host === 'github.com' || host.endsWith('.github.com')) return true;
    if (host === 'objects.githubusercontent.com' || host.endsWith('.githubusercontent.com')) return true;
    if (host.endsWith('.amazonaws.com') && host.includes('github-production-release-asset')) return true;
    return false;
  } catch {
    return false;
  }
}

/**
 * 严格校验资产下载地址是否归属于官方仓库发布路径，阻止路径穿越与外站跳转
 */
function isOfficialAssetDownloadUrl(urlStr, filename, expectedTag = null) {
  if (!urlStr || typeof urlStr !== 'string') return false;
  if (urlStr.includes('\\') || urlStr.includes('..') || /%2e%2e|%2f|%5c/i.test(urlStr)) return false;
  try {
    const u = new URL(urlStr);
    if (u.protocol !== 'https:' || u.hostname !== 'github.com') return false;
    if (u.username || u.password || u.search || u.hash) return false;
    const expectedPrefix = `/${OFFICIAL_REPO}/releases/download/`;
    if (!u.pathname.startsWith(expectedPrefix)) return false;
    const rest = u.pathname.slice(expectedPrefix.length);
    const segments = rest.split('/');
    if (segments.length !== 2 || !segments[0] || !segments[1]) return false;
    if (segments.some(seg => seg === '.' || seg === '..' || seg.includes('..'))) return false;
    if (expectedTag && decodeURIComponent(segments[0]) !== expectedTag && segments[0] !== expectedTag) return false;
    if (filename && segments[1] !== filename) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * 区分 Node 与 Electron 运行环境，解析可用的 Node CLI 执行环境
 */
function resolveNodeRuntime() {
  const isElectron = Boolean(process.versions && process.versions.electron);
  if (isElectron) {
    return {
      runtime: process.execPath,
      args: [],
      env: Object.assign({}, process.env, { ELECTRON_RUN_AS_NODE: '1' }),
      isElectron: true
    };
  }
  const cleanEnv = Object.assign({}, process.env);
  delete cleanEnv.ELECTRON_RUN_AS_NODE;
  return {
    runtime: process.execPath || 'node',
    args: [],
    env: cleanEnv,
    isElectron: false
  };
}

// 隧道建立与超时分类助手已统一收敛至 meter-proxy.js 导出并在本文件顶部引入复用。


function requestGithubUrl(rawUrl, options = {}) {
  return new Promise((resolve, reject) => {
    try {
      const startMs = Date.now();
      const timeoutMs = options.timeout || 8000;
      const redirectCount = options.redirectCount || 0;
      const parsedUrl = new URL(rawUrl);
      const isApiHost = parsedUrl.hostname.toLowerCase() === 'api.github.com';
      const maxBytes = Number.isFinite(options.maxBytes) && options.maxBytes > 0
        ? options.maxBytes
        : (options.streamTo ? MAX_GITHUB_STREAM_BYTES : MAX_GITHUB_TEXT_BYTES);
      const phase = options.phase || (isApiHost ? 'release_query' : (options.streamTo ? 'download_asset' : 'request'));
      const hopTrace = Array.isArray(options._hopTrace) ? options._hopTrace : [];

      // 认证信息仅允许发送至 api.github.com，不透传给网页、重定向目标或外部 CDN
      const rawHeaders = Object.assign({}, options.headers || {});
      for (const hKey of Object.keys(rawHeaders)) {
        if (!isApiHost && hKey.toLowerCase() === 'authorization') {
          delete rawHeaders[hKey];
        }
      }
      const headers = Object.assign({
        'User-Agent': `AntigravityContextMeter/${PROJECT_VERSION}`,
        'Accept': isApiHost ? 'application/vnd.github.v3+json' : (options.accept || '*/*')
      }, rawHeaders);
      const token = options.token || process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
      if (isApiHost && token && !Object.keys(headers).some(k => k.toLowerCase() === 'authorization')) {
        headers.Authorization = `Bearer ${String(token).trim()}`;
      }

      const proxyInfo = options.useProxy === false
        ? null
        : detectProxyConfig(options.proxyConfigOptions || {});
      const pluginProxyConfigured = Boolean(proxyInfo && proxyInfo.enabled && proxyInfo.httpProxy);
      const bypassMatched = pluginProxyConfigured
        ? Boolean(matchesNoProxy(parsedUrl.hostname, proxyInfo.noProxy))
        : false;
      const parsedProxy = pluginProxyConfigured && !bypassMatched
        ? parseAndValidateProxyUrl(proxyInfo.httpProxy)
        : null;
      const willUseProxyTunnel = Boolean(pluginProxyConfigured && !bypassMatched);
      const hopEntry = {
        phase,
        hop: redirectCount + 1,
        host: parsedUrl.hostname,
        port: Number(parsedUrl.port) || 443,
        proxySource: willUseProxyTunnel
          ? 'plugin_config'
          : (bypassMatched ? 'plugin_bypass' : (options.useProxy === false ? 'disabled' : 'direct')),
        proxyProtocol: parsedProxy?.ok ? parsedProxy.protocol : 'direct',
        proxyEndpoint: (pluginProxyConfigured && !bypassMatched) ? redactProxyUrl(proxyInfo.httpProxy) : null,
        bypassMatched,
        outcome: 'pending',
        timeoutPhase: null,
        durationMs: 0,
        error: null
      };
      hopTrace.push(hopEntry);

      let settledOuter = false;
      const finishResolve = val => {
        if (settledOuter) return;
        settledOuter = true;
        hopEntry.durationMs = Date.now() - startMs;
        if (hopEntry.outcome === 'pending') hopEntry.outcome = 'ok';
        resolve(val);
      };
      const finishReject = err => {
        if (settledOuter) return;
        settledOuter = true;
        hopEntry.durationMs = Date.now() - startMs;
        hopEntry.outcome = 'error';
        hopEntry.timeoutPhase = hopEntry.timeoutPhase || classifyRequestTimeoutPhase(err, willUseProxyTunnel);
        hopEntry.error = sanitizeDiagnosticErrorText(err);
        if (err && typeof err === 'object' && !err.diagnostics) {
          err.diagnostics = {
            phase,
            targetHost: hopEntry.host,
            targetPort: hopEntry.port,
            proxySource: hopEntry.proxySource,
            proxyProtocol: hopEntry.proxyProtocol,
            proxyEndpoint: hopEntry.proxyEndpoint,
            bypassMatched: hopEntry.bypassMatched,
            timeoutPhase: hopEntry.timeoutPhase,
            hops: hopTrace.map(h => ({ ...h }))
          };
        }
        try {
          console.warn('[Update Diagnostics]', JSON.stringify({
            phase: hopEntry.phase,
            hop: hopEntry.hop,
            host: hopEntry.host,
            port: hopEntry.port,
            proxySource: hopEntry.proxySource,
            proxyProtocol: hopEntry.proxyProtocol,
            proxyEndpoint: hopEntry.proxyEndpoint,
            bypassMatched: hopEntry.bypassMatched,
            timeoutPhase: hopEntry.timeoutPhase,
            durationMs: hopEntry.durationMs,
            error: hopEntry.error
          }));
        } catch { }
        reject(err);
      };

      if (willUseProxyTunnel) {
        if (!parsedProxy || !parsedProxy.ok) {
          return finishReject(new Error(`代理配置无效: ${parsedProxy?.error || '无法解析代理地址'}`));
        }
        const targetPort = Number(parsedUrl.port) || 443;
        const tunnelPromise = (parsedProxy.protocol === 'socks5:' || parsedProxy.protocol === 'socks5h:')
          ? openSocks5Tunnel(parsedProxy, parsedUrl.hostname, targetPort, timeoutMs)
          : openHttpConnectTunnel(parsedProxy, parsedUrl.hostname, targetPort, timeoutMs, {
            ca: options.proxyCa || options.ca,
            rejectUnauthorized: options.proxyRejectUnauthorized
          });
        // 代理已启用且未命中绕过规则时，隧道失败必须立即报错，不静默改走直连
        tunnelPromise.then(
          socket => doRequest(socket),
          err => {
            hopEntry.timeoutPhase = 'proxy_tunnel_connect';
            finishReject(err);
          }
        );
        return;
      }

      doRequest(null);

      function doRequest(tunnelSocket) {
        let tunnelConsumed = false;
        const releaseUnusedTunnel = () => {
          if (tunnelSocket && !tunnelConsumed && !tunnelSocket.destroyed) {
            try { tunnelSocket.destroy(); } catch { }
          }
        };
        const settleResolve = val => {
          releaseUnusedTunnel();
          finishResolve(val);
        };
        const settleReject = err => {
          releaseUnusedTunnel();
          finishReject(err);
        };
        const reqOpts = {
          hostname: parsedUrl.hostname,
          port: parsedUrl.port || 443,
          path: parsedUrl.pathname + parsedUrl.search,
          method: options.method || 'GET',
          headers
        };
        if (options.ca) reqOpts.ca = options.ca;
        if (typeof options.rejectUnauthorized === 'boolean') {
          reqOpts.rejectUnauthorized = options.rejectUnauthorized;
        }
        if (tunnelSocket) {
          const tls = require('tls');
          // Node https.request 在 agent:false 时会忽略 reqOpts.createConnection，必须绑定带 createConnection 的专属 Agent
          const tunnelAgent = new https.Agent({ keepAlive: false, proxyEnv: {} });
          tunnelAgent.createConnection = () => {
            tunnelConsumed = true;
            const tlsOpts = { socket: tunnelSocket, servername: parsedUrl.hostname };
            if (options.ca) tlsOpts.ca = options.ca;
            if (typeof options.rejectUnauthorized === 'boolean') {
              tlsOpts.rejectUnauthorized = options.rejectUnauthorized;
            }
            return tls.connect(tlsOpts);
          };
          reqOpts.agent = tunnelAgent;
        } else {
          // 显式屏蔽 Node 24 NODE_USE_ENV_PROXY 对直连或 bypass 命中请求的自动劫持
          reqOpts.agent = new https.Agent({ keepAlive: false, proxyEnv: {} });
        }

        const req = https.request(reqOpts, res => {
          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            const rawLocation = String(res.headers.location);
            let nextUrlStr = null;
            try {
              nextUrlStr = new URL(rawLocation, parsedUrl).toString();
            } catch {
              nextUrlStr = null;
            }
            res.resume();
            if (redirectCount >= 5) {
              if (options.streamTo) { try { options.streamTo.destroy(); } catch { } }
              return settleReject(new Error('GitHub 请求重定向次数过多 (>5)'));
            }
            const redirectOk = typeof options._isAllowedRedirectUrl === 'function'
              ? options._isAllowedRedirectUrl(nextUrlStr, parsedUrl.toString())
              : isAllowedDownloadRedirectUrl(nextUrlStr, parsedUrl.toString());
            if (!nextUrlStr || !redirectOk) {
              if (options.streamTo) { try { options.streamTo.destroy(); } catch { } }
              return settleReject(new Error(`下载重定向地址不受信任或协议不安全: ${rawLocation}`));
            }
            // 剥离旧 headers 与 Authorization，按新目标域名重新决定是否附带凭据与代理绕过
            hopEntry.outcome = 'redirect';
            hopEntry.durationMs = Date.now() - startMs;
            try { hopEntry.redirectToHost = new URL(nextUrlStr).hostname; } catch { }
            const nextHeaders = Object.assign({}, options.headers || {});
            for (const hKey of Object.keys(nextHeaders)) {
              if (hKey.toLowerCase() === 'authorization') delete nextHeaders[hKey];
            }
            const nextOptions = Object.assign({}, options, {
              headers: nextHeaders,
              redirectCount: redirectCount + 1,
              phase,
              _hopTrace: hopTrace
            });
            releaseUnusedTunnel();
            return requestGithubUrl(nextUrlStr, nextOptions).then(finishResolve, finishReject);
          }
          if (res.statusCode !== 200) {
            if (options.streamTo) { try { options.streamTo.destroy(); } catch { } }
            let errBody = '';
            res.on('data', c => {
              if (errBody.length < 1024) errBody += c;
            });
            res.on('end', () => {
              const err = new Error(`GitHub HTTP ${res.statusCode}: ${errBody.slice(0, 150)}`);
              err.statusCode = res.statusCode;
              err.responseBody = errBody;
              settleReject(err);
            });
            return;
          }
          let totalBytes = 0;
          let abortedOrInvalid = false;
          const rawContentLen = !res.headers['content-encoding'] ? res.headers['content-length'] : null;
          const expectedContentLen = (rawContentLen != null && /^\d+$/.test(String(rawContentLen).trim()))
            ? Number(String(rawContentLen).trim())
            : null;

          const validateResponseComplete = () => {
            if (res.complete === false || res.aborted) {
              return new Error('响应流未完整结束，连接可能已提前中断');
            }
            if (expectedContentLen !== null && totalBytes !== expectedContentLen) {
              return new Error(`响应长度不完整 (期望 ${expectedContentLen} 字节，实际接收 ${totalBytes} 字节)`);
            }
            return null;
          };

          if (options.streamTo) {
            let resEnded = false;
            let streamFinished = false;
            const tryResolveStream = () => {
              if (abortedOrInvalid || !resEnded || !streamFinished) return;
              const integrityErr = validateResponseComplete();
              if (integrityErr) {
                abortedOrInvalid = true;
                try { options.streamTo.destroy(integrityErr); } catch { }
                return settleReject(integrityErr);
              }
              settleResolve();
            };

            res.on('data', chunk => {
              totalBytes += chunk.length;
              if (totalBytes > maxBytes && !abortedOrInvalid) {
                abortedOrInvalid = true;
                const err = new Error(`响应体超出大小限制 (>${maxBytes} 字节)`);
                err.code = 'RESPONSE_TOO_LARGE';
                if (typeof res.destroy === 'function') res.destroy(err);
                try { options.streamTo.destroy(err); } catch { }
                settleReject(err);
              }
            });
            res.on('aborted', () => {
              if (abortedOrInvalid) return;
              abortedOrInvalid = true;
              const err = new Error('下载响应流意外中断 (aborted)');
              try { options.streamTo.destroy(err); } catch { }
              settleReject(err);
            });
            res.on('end', () => {
              resEnded = true;
              tryResolveStream();
            });
            res.on('close', () => {
              if (!resEnded && !abortedOrInvalid && !res.complete) {
                abortedOrInvalid = true;
                const err = new Error('下载连接未完整结束即关闭');
                try { options.streamTo.destroy(err); } catch { }
                settleReject(err);
              }
            });
            res.on('error', err => {
              abortedOrInvalid = true;
              try { options.streamTo.destroy(err); } catch { }
              settleReject(err);
            });
            options.streamTo.on('finish', () => {
              streamFinished = true;
              tryResolveStream();
            });
            options.streamTo.on('error', err => {
              abortedOrInvalid = true;
              settleReject(err);
            });
            res.pipe(options.streamTo);
          } else {
            const chunks = [];
            res.on('data', chunk => {
              const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
              totalBytes += buf.length;
              if (totalBytes > maxBytes) {
                abortedOrInvalid = true;
                const err = new Error(`响应体超出大小限制 (>${maxBytes} 字节)`);
                err.code = 'RESPONSE_TOO_LARGE';
                if (typeof res.destroy === 'function') res.destroy(err);
                settleReject(err);
                return;
              }
              chunks.push(buf);
            });
            res.on('aborted', () => {
              if (abortedOrInvalid) return;
              abortedOrInvalid = true;
              settleReject(new Error('响应流意外中断 (aborted)'));
            });
            res.on('end', () => {
              if (abortedOrInvalid) return;
              const integrityErr = validateResponseComplete();
              if (integrityErr) {
                abortedOrInvalid = true;
                return settleReject(integrityErr);
              }
              const data = Buffer.concat(chunks).toString('utf8');
              if (options.resolveWithMeta) {
                settleResolve({ data, finalUrl: parsedUrl.toString(), statusCode: res.statusCode });
              } else {
                settleResolve(data);
              }
            });
            res.on('close', () => {
              if (!abortedOrInvalid && !res.complete) {
                abortedOrInvalid = true;
                settleReject(new Error('响应连接未完整结束即关闭'));
              }
            });
            res.on('error', err => {
              if (!abortedOrInvalid) settleReject(err);
            });
          }
        });

        req.setTimeout(timeoutMs, () => {
          if (options.streamTo) { try { options.streamTo.destroy(); } catch { } }
          req.destroy(new Error(`请求超时 (${timeoutMs}ms)`));
        });
        req.on('error', err => {
          if (options.streamTo) { try { options.streamTo.destroy(); } catch { } }
          settleReject(err);
        });
        if (options.body) req.write(options.body);
        req.end();
      }
    } catch (e) {
      reject(e);
    }
  });
}

function getInstalledMeterVersion(options = {}) {
  try {
    if (options && options.installedVersion) return String(options.installedVersion);
    const { getStateDir, findAsarPath } = require('./asar-engine');
    const stateDir = getStateDir();

    let targetAsar = null;
    try {
      targetAsar = options.asarPath || findAsarPath(options.customPath || null);
    } catch { }

    const candidatePaths = [
      options && options.installationJsonPath,
      path.join(stateDir, 'installation.json'),
      path.join(__dirname, 'installation.json')
    ].filter(Boolean);

    for (const p of candidatePaths) {
      if (fs.existsSync(p)) {
        const manifest = JSON.parse(fs.readFileSync(p, 'utf8'));
        if (manifest && manifest.meterVersion) {
          // 严格核对清单中记录的安装目标是否与当前宿主目标一致
          if (targetAsar && manifest.installed) {
            try {
              const manifestTarget = path.resolve(manifest.installed).toLowerCase();
              const currentTarget = path.resolve(targetAsar).toLowerCase();
              if (manifestTarget !== currentTarget) {
                continue; // 属于其他宿主路径的陈旧记录，不要采信
              }
            } catch {
              continue;
            }
          }
          if (manifest.installed && !fs.existsSync(manifest.installed)) {
            continue; // 记录的物理文件已不存在，属于失效记录
          }
          const diskAsar = targetAsar || manifest.installed;
          if (diskAsar && !require('./modules-config').inspectDiskModules(diskAsar).meter) continue;
          return String(manifest.meterVersion);
        }
      }
    }
  } catch { }
  return null;
}

function formatReleaseNotesPreview(body) {
  const notes = String(body || '');
  const sections = [...notes.matchAll(/<details\b([^>]*)>([\s\S]*?)<\/details\s*>/gi)];
  const section = sections.find(match => /(?:^|\s)open(?:[\s=]|$)/i.test(match[1])) || sections[0];
  const content = (section?.[2] ?? notes)
    .replace(/<summary\b[^>]*>[\s\S]*?<\/summary\s*>/gi, '')
    .replace(/<\/?(?:details|summary|b|strong|i|em)\b[^>]*>/gi, '');
  return content.split(/\r?\n/).map(line => line.trim()).filter(Boolean).slice(0, 8).join('\n');
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&amp;/g, '&');
}

function stripHtmlToPlainText(rawHtml) {
  const decoded = decodeHtmlEntities(rawHtml);
  return decoded
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/\s*(?:p|div|li|h[1-6]|tr)\s*>/gi, '\n')
    .replace(/<\s*li[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseReleasesAtom(xmlText) {
  if (!xmlText || typeof xmlText !== 'string' || !/<feed\b/i.test(xmlText) || !/<entry\b/i.test(xmlText)) {
    throw new Error('releases.atom 响应结构异常，未能解析版本条目');
  }
  const releases = [];
  const entryRegex = /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi;
  let match;
  while ((match = entryRegex.exec(xmlText)) !== null) {
    const entryXml = match[1];
    const linkMatch = entryXml.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*>/i);
    const titleMatch = entryXml.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const idMatch = entryXml.match(/<id\b[^>]*>([\s\S]*?)<\/id>/i);
    const updatedMatch = entryXml.match(/<updated\b[^>]*>([\s\S]*?)<\/updated>/i);
    const contentMatch = entryXml.match(/<content\b[^>]*>([\s\S]*?)<\/content>/i);

    let tagName = '';
    let htmlUrl = '';
    if (linkMatch) {
      try {
        const u = new URL(decodeHtmlEntities(linkMatch[1]), 'https://github.com');
        const expectedPrefix = `/${OFFICIAL_REPO}/releases/tag/`;
        if (u.protocol === 'https:' && u.hostname === 'github.com' && u.pathname.startsWith(expectedPrefix)) {
          tagName = decodeURIComponent(u.pathname.slice(expectedPrefix.length).split('/')[0] || '').trim();
          htmlUrl = `${OFFICIAL_RELEASES_WEB_BASE}/tag/${encodeURIComponent(tagName)}`;
        }
      } catch { }
    }
    if (!tagName && idMatch) {
      const idText = decodeHtmlEntities(idMatch[1]).trim();
      const parts = idText.split('/');
      const cand = parts[parts.length - 1]?.trim();
      if (cand && /^v?\d+\.\d+\.\d+/.test(cand)) tagName = cand;
    }
    if (!tagName && titleMatch) {
      const titleText = decodeHtmlEntities(titleMatch[1]).trim();
      const verToken = titleText.match(/\bv?\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?\b/);
      if (verToken) tagName = verToken[0];
    }
    if (!tagName) continue;
    if (!htmlUrl) htmlUrl = `${OFFICIAL_RELEASES_WEB_BASE}/tag/${encodeURIComponent(tagName)}`;

    const title = titleMatch ? decodeHtmlEntities(titleMatch[1]).trim() : tagName;
    const body = contentMatch ? stripHtmlToPlainText(contentMatch[1]) : '';
    const publishedAt = updatedMatch ? decodeHtmlEntities(updatedMatch[1]).trim() : '';
    const isPre = /alpha|beta|rc|pre-?release|draft/i.test(tagName) || /pre-?release/i.test(title);
    releases.push({
      tag_name: tagName,
      name: title,
      html_url: htmlUrl,
      body,
      published_at: publishedAt,
      draft: false,
      prerelease: isPre,
      assets: []
    });
  }
  if (!releases.length) {
    throw new Error('releases.atom 未包含有效的官方版本条目');
  }
  return releases;
}

function parseLatestReleaseHtml(htmlText, finalUrl = '') {
  const candidates = [];
  if (finalUrl) candidates.push(String(finalUrl));
  if (htmlText && typeof htmlText === 'string') {
    const canonicalMatch = htmlText.match(/<link\b[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)["']/i);
    if (canonicalMatch) candidates.push(decodeHtmlEntities(canonicalMatch[1]));
    const ogMatch = htmlText.match(/<meta\b[^>]*property=["']og:url["'][^>]*content=["']([^"']+)["']/i);
    if (ogMatch) candidates.push(decodeHtmlEntities(ogMatch[1]));
    const tagLinkRegex = new RegExp(`href=["'](?:https://github\\.com)?/${OFFICIAL_REPO}/releases/tag/([^"'?#\\s]+)["']`, 'i');
    const tagLinkMatch = htmlText.match(tagLinkRegex);
    if (tagLinkMatch) candidates.push(`https://github.com/${OFFICIAL_REPO}/releases/tag/${tagLinkMatch[1]}`);
  }
  const expectedPrefix = `/${OFFICIAL_REPO}/releases/tag/`;
  for (const cand of candidates) {
    try {
      const u = new URL(cand, 'https://github.com');
      if (u.protocol === 'https:' && u.hostname === 'github.com' && u.pathname.startsWith(expectedPrefix)) {
        const rawTag = u.pathname.slice(expectedPrefix.length).split('/')[0];
        const tagName = decodeURIComponent(rawTag || '').trim();
        if (tagName && !tagName.includes('..') && tagName !== 'latest') {
          return [{
            tag_name: tagName,
            name: tagName,
            html_url: `${OFFICIAL_RELEASES_WEB_BASE}/tag/${encodeURIComponent(tagName)}`,
            body: '',
            published_at: '',
            draft: false,
            prerelease: /alpha|beta|rc|pre-?release/i.test(tagName),
            assets: []
          }];
        }
      }
    } catch { }
  }
  throw new Error('releases/latest 页面结构异常，未能解析最新版本号');
}

function parseExpandedAssetsHtml(htmlText, tagName) {
  if (!htmlText || typeof htmlText !== 'string' || !tagName) {
    throw new Error('expanded_assets 响应为空或缺少版本标签');
  }
  const assets = [];
  const seen = new Set();
  const hrefRegex = /<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>/gi;
  let match;
  while ((match = hrefRegex.exec(htmlText)) !== null) {
    const rawHref = decodeHtmlEntities(match[1]).trim();
    if (!rawHref) continue;
    let absUrl;
    try {
      absUrl = new URL(rawHref, 'https://github.com').toString();
    } catch {
      continue;
    }
    const u = new URL(absUrl);
    if (u.protocol !== 'https:' || u.hostname !== 'github.com') continue;
    const expectedPrefix = `/${OFFICIAL_REPO}/releases/download/`;
    if (!u.pathname.startsWith(expectedPrefix)) continue;
    const rest = u.pathname.slice(expectedPrefix.length);
    const segments = rest.split('/');
    if (segments.length !== 2) continue;
    const fileName = segments[1];
    if (!isOfficialAssetDownloadUrl(absUrl, fileName, tagName)) continue;
    if (seen.has(absUrl)) continue;
    seen.add(absUrl);
    assets.push({
      name: fileName,
      browser_download_url: absUrl
    });
  }
  return assets;
}

function shouldUseWebFallback(err, rawData) {
  if (err) {
    if (err.statusCode === 403 || err.statusCode === 429) return true;
    if (/403|429|rate limit|HTTP (?:403|429|5\d\d)|ENOTFOUND|ECONN|ETIMEDOUT|超时/i.test(String(err.message || ''))) {
      return true;
    }
    return true;
  }
  try {
    const parsed = typeof rawData === 'string' ? JSON.parse(rawData) : rawData;
    return !Array.isArray(parsed);
  } catch {
    return true;
  }
}

async function fetchOfficialReleasesWithFallback(options = {}) {
  const effectiveCurrentVersion = options.currentVersion || PROJECT_VERSION;
  const fetcher = options._requestGithubUrl || requestGithubUrl;
  const timeout = options.timeout || 8000;
  let primaryErr = null;
  let usedSource = 'api';
  let releasesList = null;

  try {
    const rawData = await fetcher(OFFICIAL_RELEASES_API, { timeout });
    const parsed = typeof rawData === 'string' ? JSON.parse(rawData) : rawData;
    if (Array.isArray(parsed)) {
      releasesList = parsed;
    } else {
      primaryErr = new Error(parsed?.message ? `GitHub API 返回异常: ${parsed.message}` : 'GitHub API 未返回版本列表');
    }
  } catch (err) {
    primaryErr = err;
  }

  if (!releasesList && shouldUseWebFallback(primaryErr)) {
    const fallbackErrors = [];
    try {
      const atomXml = await fetcher(OFFICIAL_RELEASES_ATOM, { timeout, accept: 'application/atom+xml, application/xml, text/xml, */*' });
      const atomText = typeof atomXml === 'object' && atomXml?.data ? atomXml.data : atomXml;
      releasesList = parseReleasesAtom(atomText);
      usedSource = 'atom';
    } catch (atomErr) {
      fallbackErrors.push(`releases.atom: ${atomErr.message}`);
    }

    if (!releasesList) {
      try {
        const latestRes = await fetcher(OFFICIAL_RELEASES_LATEST, {
          timeout,
          accept: 'text/html, */*',
          resolveWithMeta: true
        });
        const htmlBody = typeof latestRes === 'object' && latestRes !== null ? (latestRes.data || '') : latestRes;
        const finalUrl = typeof latestRes === 'object' && latestRes !== null ? (latestRes.finalUrl || '') : '';
        releasesList = parseLatestReleaseHtml(htmlBody, finalUrl);
        usedSource = 'latest';
      } catch (latestErr) {
        fallbackErrors.push(`releases/latest: ${latestErr.message}`);
      }
    }

    if (!releasesList) {
      const primaryMsg = primaryErr ? primaryErr.message : 'GitHub REST API 不可用';
      throw new Error(`${primaryMsg}（官方网页通道回退亦失败: ${fallbackErrors.join('; ')}；请前往发布页手动下载）`);
    }
  } else if (!releasesList) {
    throw primaryErr || new Error('未能获取有效的官方版本列表');
  }

  const valid = filterReleases(releasesList, effectiveCurrentVersion, {
    allowBetaUpdates: options.allowBetaUpdates === true
  });
  return {
    releases: valid,
    source: usedSource,
    rawCount: Array.isArray(releasesList) ? releasesList.length : 0
  };
}

async function resolveAssetsForWebRelease(targetRelease, fetcher, timeout = 8000) {
  if (!targetRelease || !targetRelease.tagName) return targetRelease;
  if (Array.isArray(targetRelease.assets) && targetRelease.assets.length > 0) return targetRelease;
  const assetsUrl = `${OFFICIAL_RELEASES_WEB_BASE}/expanded_assets/${encodeURIComponent(targetRelease.tagName)}`;
  const rawHtml = await fetcher(assetsUrl, { timeout, accept: 'text/html, */*' });
  const htmlBody = typeof rawHtml === 'object' && rawHtml?.data ? rawHtml.data : rawHtml;
  const parsedAssets = parseExpandedAssetsHtml(htmlBody, targetRelease.tagName);
  if (!parsedAssets.length) {
    throw new Error(`发布页资产列表解析为空或结构异常 (${targetRelease.tagName})，请前往官方发布页手动下载`);
  }
  return Object.assign({}, targetRelease, { assets: parsedAssets });
}

function isInstalledNativePluginFolder(dirPath) {
  if (!dirPath) return false;
  try {
    const resolved = path.resolve(String(dirPath));
    if (fs.existsSync(path.join(resolved, '.git'))) return false;
    if (!fs.existsSync(path.join(resolved, 'plugin.json'))) return false;
    if (!fs.existsSync(path.join(resolved, 'sidecars', 'panel', 'sidecar.json'))) return false;
    const base = path.basename(resolved).toLowerCase();
    const parentBase = path.basename(path.dirname(resolved)).toLowerCase();
    if ((base === 'context-meter' || base === 'context-viewer') && parentBase === 'plugins') {
      return true;
    }
    return fs.existsSync(path.join(resolved, '.context-meter-native-plugin.json'))
      || fs.existsSync(path.join(resolved, '.managed-by-context-meter'));
  } catch {
    return false;
  }
}

function resolveRunningNativePluginDir(options = {}) {
  const { resolveNativePluginDir } = require('./native-plugin-installer');
  if (options.pluginDir) return path.resolve(String(options.pluginDir));
  if (process.env.AG_METER_PLUGIN_DIR && String(process.env.AG_METER_PLUGIN_DIR).trim()) {
    return path.resolve(String(process.env.AG_METER_PLUGIN_DIR).trim());
  }
  const candidates = [];
  if (options.runningPluginDir) candidates.push(options.runningPluginDir);
  if (options.bundleDir) candidates.push(options.bundleDir);
  const defaultRoot = (!fs.existsSync(path.join(__dirname, 'cli.js')) && fs.existsSync(path.join(__dirname, '..', 'cli.js')))
    ? path.resolve(__dirname, '..')
    : __dirname;
  candidates.push(defaultRoot);
  if (defaultRoot !== __dirname) candidates.push(__dirname);
  try {
    const cwd = process.cwd();
    if (path.basename(cwd).toLowerCase() === 'panel' && path.basename(path.dirname(cwd)).toLowerCase() === 'sidecars') {
      candidates.push(path.resolve(cwd, '..', '..'));
    }
    candidates.push(cwd);
  } catch { }
  for (const cand of candidates) {
    if (isInstalledNativePluginFolder(cand)) {
      return path.resolve(String(cand));
    }
  }
  return resolveNativePluginDir({ homeDir: options.homeDir });
}

async function checkUpdateAsync(options = {}) {
  const runtimeVersion = options.currentVersion || PROJECT_VERSION;
  let diskVersion = null;
  if (options.nativePlugin === true) {
    try {
      const { inspectNativeMigrationStatus } = require('./native-plugin-installer');
      diskVersion = inspectNativeMigrationStatus({
        pluginDir: resolveRunningNativePluginDir(options),
        homeDir: options.homeDir,
        stateDir: options.stateDir
      })?.installedVersion || null;
    } catch { }
  } else {
    diskVersion = options.liveOnly ? getStagedLiveRuntime(options)?.version : getInstalledMeterVersion(options);
  }
  const effectiveCurrentVersion = (diskVersion && compareVersions(diskVersion, runtimeVersion) > 0)
    ? diskVersion
    : runtimeVersion;
  const installedVersion = diskVersion || runtimeVersion;
  const resolvedAllowBeta = typeof options.allowBetaUpdates === 'boolean'
    ? options.allowBetaUpdates
    : getPluginSettings(options).allowBetaUpdates === true;
  const cacheKey = JSON.stringify([options.liveOnly === true, options.nativePlugin === true, runtimeVersion, installedVersion, resolvedAllowBeta]);

  const now = Date.now();
  const cacheTtl = 6 * 3600 * 1000;
  if (!options.force && cachedUpdateCheck && cachedUpdateCheckKey === cacheKey && now - cachedUpdateCheckAt < cacheTtl) {
    return cachedUpdateCheck;
  }

  try {
    const fetcher = options._requestGithubUrl || requestGithubUrl;
    const { releases: valid, source } = await fetchOfficialReleasesWithFallback({
      currentVersion: effectiveCurrentVersion,
      allowBetaUpdates: resolvedAllowBeta,
      _requestGithubUrl: fetcher,
      timeout: 8000
    });
    if (valid.length > 0) {
      let latest = valid[0];
      let assetsWarning = null;
      if (source !== 'api' && (!latest.assets || latest.assets.length === 0)) {
        try {
          latest = await resolveAssetsForWebRelease(latest, fetcher, 8000);
        } catch (assetErr) {
          assetsWarning = assetErr.message;
        }
      }
      const bodyLines = formatReleaseNotesPreview(latest.body);
      cachedUpdateCheck = {
        ok: true,
        hasUpdate: true,
        currentVersion: runtimeVersion,
        installedVersion,
        latestVersion: latest.version,
        prerelease: Boolean(latest.prerelease),
        allowBetaUpdates: resolvedAllowBeta,
        tagName: latest.tagName,
        releaseNotes: bodyLines,
        htmlUrl: latest.htmlUrl || `${OFFICIAL_RELEASES_WEB_BASE}/tag/${encodeURIComponent(latest.tagName)}`,
        publishedAt: latest.publishedAt,
        assets: latest.assets,
        source,
        ...(assetsWarning ? { assetsWarning } : {})
      };
      cachedUpdateCheckAt = now;
      cachedUpdateCheckKey = cacheKey;
      return cachedUpdateCheck;
    }
    cachedUpdateCheck = {
      ok: true,
      hasUpdate: false,
      currentVersion: runtimeVersion,
      installedVersion,
      latestVersion: effectiveCurrentVersion,
      allowBetaUpdates: resolvedAllowBeta,
      diskPendingRestart: !options.liveOnly && compareVersions(installedVersion, runtimeVersion) > 0,
      ...(options.liveOnly && compareVersions(installedVersion, runtimeVersion) > 0 ? { livePendingReload: true } : {}),
      source
    };
    cachedUpdateCheckAt = now;
    cachedUpdateCheckKey = cacheKey;
    return cachedUpdateCheck;
  } catch (err) {
    return {
      ok: false,
      hasUpdate: false,
      currentVersion: runtimeVersion,
      installedVersion,
      htmlUrl: OFFICIAL_RELEASES_WEB_BASE,
      error: sanitizeDiagnosticErrorText(err),
      ...(err?.diagnostics ? { diagnostics: err.diagnostics } : {})
    };
  }
}

function safeCloseStream(stream) {
  return new Promise(resolve => {
    if (!stream || stream.destroyed || stream.closed) {
      return setImmediate(resolve);
    }
    let resolved = false;
    const done = () => {
      if (!resolved) {
        resolved = true;
        resolve();
      }
    };
    const timer = setTimeout(done, 1500);
    stream.once('close', () => { clearTimeout(timer); done(); });
    stream.once('error', () => { clearTimeout(timer); done(); });
    try {
      stream.destroy();
    } catch {
      clearTimeout(timer);
      done();
    }
  });
}

/**
 * 等待可写文件流完成刷盘与自动关闭，避免测试替身或自定义下载器提前返回导致读取竞态。
 * @param {import('fs').WriteStream} stream
 * @returns {Promise<void>}
 */
function waitWritableStreamClose(stream) {
  return new Promise((resolve, reject) => {
    if (!stream || stream.closed || stream.destroyed) {
      return resolve();
    }
    const onClose = () => {
      cleanup();
      resolve();
    };
    const onError = (err) => {
      cleanup();
      reject(err);
    };
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, 3000);
    function cleanup() {
      clearTimeout(timer);
      stream.removeListener('close', onClose);
      stream.removeListener('error', onError);
    }
    stream.once('close', onClose);
    stream.once('error', onError);
    if (stream.writableFinished && !stream.closed) {
      // writableFinished 为 true 时 autoClose 会紧接着 emit close
    }
  });
}

const LIVE_RUNTIME_FILES = [
  'package.json',
  'plugin.json',
  'mcp_config.json',
  'cli.js',
  'autostart.js',
  'install.js',
  'restore.js',
  'native-plugin-installer.js',
  'launcher-config.js',
  'launch-proxy-probe.js',
  'cloudcode-proxy.js',
  'custom-generation.js',
  'model-pricing.js',
  'provider-catalog.js',
  'custom-models.js',
  'model-icons.js',
  'role-picker.js',
  'swarm-native-bridge.js',
  'live-host.js',
  'live-i18n.js',
  'host-recovery.js',
  'host-guard.js',
  'local-api.js',
  'meter-main.js',
  'meter-core.js',
  'meter-renderer.js',
  'meter-collector.js',
  'meter-storage.js',
  'meter-proxy.js',
  'meter-cli-launcher.js',
  'meter-cli-monitor.js',
  'meter-cli-adapter.js',
  'meter-cli-companion.js',
  'meter-cli-ui.js',
  'meter-rehydrate.js',
  'native-bin.js',
  'meter-autoguard.js',
  'meter-context-unlock.js',
  'meter-enhance.js',
  'meter-accounts.js',
  'meter-webhook.js',
  'meter-mcp.js',
  'meter-task-quota.js',
  'meter-next-prompt.js',
  'meter-step-translator.js',
  'meter-session-export.js',
  'meter-file-reveal.js',
  'macos-binary-utils.js',
  'wsl-bridge-utils.js',
  'attachment_scan.py',
  'asar-engine.js',
  'modules-config.js',
  'modular-installer.js',
  'sidecars/panel/sidecar.json',
  'sidecars/panel/main.mjs',
  'sidecars/panel/mcp-entry.mjs',
  'sidecars/panel/sidecar-ui.html',
  'sidecars/panel/sidecar-ui.js',
  'sidecars/panel/sidecar-ui.css',
  'sidecars/panel/sidecar-i18n.json',
  'rehydrate/rehydrate_after_compact.py',
  'rehydrate/silent_turn_nudge.py',
  'autoguard/auto_guard_hook.js',
  'i18n/zh-CN.json',
  'i18n/i18n-runtime.js'
];

function getLiveRuntimeDir(customStateDir = null) {
  const { getStateDir } = require('./asar-engine');
  const stateDir = customStateDir || getStateDir();
  return path.join(stateDir, 'live-runtime');
}

function getStagedLiveRuntime(options = {}) {
  const stateDir = options.stateDir || require('./asar-engine').getStateDir();
  const root = path.join(stateDir, 'live-updates');
  try {
    const { version, bundle } = JSON.parse(fs.readFileSync(path.join(root, 'current.json'), 'utf8'));
    if (typeof bundle !== 'string' || !/^bundle-[a-zA-Z0-9]+$/.test(bundle)) return null;
    const dir = path.join(root, bundle);
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    if (pkg.version !== version || pkg.name !== 'antigravity-context-viewer' || !fs.statSync(path.join(dir, 'cli.js')).isFile()) return null;
    return { version, dir };
  } catch {
    return null;
  }
}

async function stageLiveUpdate(sourceDir, version, options) {
  const stateDir = options.stateDir || require('./asar-engine').getStateDir();
  const root = path.join(stateDir, 'live-updates');
  const pointer = path.join(root, 'current.json');
  await fs.promises.mkdir(root, { recursive: true });
  return withFileLockAsync(pointer, async () => {
    const existing = getStagedLiveRuntime({ stateDir });
    if (existing && compareVersions(existing.version, version) >= 0) return existing;
    const pkg = JSON.parse(await fs.promises.readFile(path.join(sourceDir, 'package.json'), 'utf8'));
    if (pkg.name !== 'antigravity-context-viewer' || pkg.version !== version) {
      throw new Error('免改盘更新包的版本与发行版本不一致');
    }
    const dir = await fs.promises.mkdtemp(path.join(root, 'bundle-'));
    try {
      for (const file of LIVE_RUNTIME_FILES) {
        const directSrc = path.join(sourceDir, file);
        const libSrc = path.join(sourceDir, 'lib', file);
        const source = fs.existsSync(directSrc) ? directSrc : (fs.existsSync(libSrc) ? libSrc : directSrc);
        if (!(await fs.promises.lstat(source)).isFile()) throw new Error(`更新包包含不支持的文件: ${file}`);
        const target = path.join(dir, file);
        await fs.promises.mkdir(path.dirname(target), { recursive: true });
        await fs.promises.copyFile(source, target);
      }
      const saved = safeWriteJsonSync(pointer, { version, bundle: path.basename(dir) });
      if (!saved.ok) throw new Error('无法保存免改盘更新指针');
      return { version, dir };
    } catch (error) {
      await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
      throw error;
    }
  });
}

/**
 * 将运行外置 live-host 所需的纯 JS/配置运行时文件原子同步至 stateDir/live-runtime。
 * 保证在线更新清理临时目录或安装目录变动后，热加载后台进程仍能稳定运行至客户端重启。
 */
function resolveLiveRuntimeSourceFile(sourceDir, rel) {
  const candidates = [
    path.join(sourceDir, rel),
    path.join(sourceDir, 'lib', rel),
    path.join(sourceDir, '..', rel)
  ];
  for (const cand of candidates) {
    if (fs.existsSync(cand)) return cand;
  }
  return null;
}

function syncLiveRuntimeBundle(sourceDir, options = {}) {
  try {
    if (!sourceDir) return null;
    let effectiveRoot = path.resolve(String(sourceDir));
    if (!fs.existsSync(path.join(effectiveRoot, 'cli.js')) && fs.existsSync(path.join(effectiveRoot, '..', 'cli.js'))) {
      effectiveRoot = path.resolve(effectiveRoot, '..');
    }
    const hasLiveHost = fs.existsSync(path.join(effectiveRoot, 'live-host.js')) || fs.existsSync(path.join(effectiveRoot, 'lib', 'live-host.js'));
    const hasMeterCore = fs.existsSync(path.join(effectiveRoot, 'meter-core.js')) || fs.existsSync(path.join(effectiveRoot, 'lib', 'meter-core.js'));
    if (!hasLiveHost || !hasMeterCore) {
      return null;
    }
    const { getStateDir } = require('./asar-engine');
    const stateDir = options.stateDir || getStateDir();
    if ((process.env.AG_METER_TEST_MODE === '1' || process.env.NODE_ENV === 'test') && !options.stateDir) {
      const lowerState = stateDir.toLowerCase();
      const lowerTmp = os.tmpdir().toLowerCase();
      if (!lowerState.includes(lowerTmp)) {
        return null;
      }
    }
    const targetDir = getLiveRuntimeDir(stateDir);
    fs.mkdirSync(targetDir, { recursive: true });
    let copiedCount = 0;
    for (const rel of LIVE_RUNTIME_FILES) {
      const src = resolveLiveRuntimeSourceFile(effectiveRoot, rel);
      if (!src) continue;
      const dst = path.join(targetDir, rel);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      const tmpDst = `${dst}.tmp-${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
      try {
        fs.copyFileSync(src, tmpDst);
        renameFileWithTransientRetrySync(fs, tmpDst, dst);
      } finally {
        try { if (fs.existsSync(tmpDst)) fs.unlinkSync(tmpDst); } catch { }
      }
      copiedCount++;
    }
    let pkgVersion = options.version || null;
    try {
      const pkgJsonPath = resolveLiveRuntimeSourceFile(effectiveRoot, 'package.json');
      if (!pkgVersion && pkgJsonPath) {
        pkgVersion = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8')).version || null;
      }
    } catch { }
    safeWriteJsonSync(path.join(targetDir, '.runtime-manifest.json'), {
      version: pkgVersion || PROJECT_VERSION,
      copiedCount,
      updatedAt: new Date().toISOString()
    });
    return targetDir;
  } catch {
    return null;
  }
}

function parseInstallStdoutMeta(stdout = '') {
  try {
    const lines = String(stdout || '').split(/\r?\n/);
    for (let i = lines.length - 1; i >= 0; i--) {
      const idx = lines[i].indexOf('__AG_INSTALL_META__=');
      if (idx >= 0) {
        const jsonPart = lines[i].slice(idx + '__AG_INSTALL_META__='.length).trim();
        return JSON.parse(jsonPart);
      }
    }
  } catch { }
  return null;
}

function isTransientUpdateDownloadError(err) {
  const msg = String(err?.message || err || '');
  const code = String(err?.code || '').toUpperCase();
  if (/代理配置无效|认证失败|不受信任|协议不安全|checksums|sha-?256|拒绝安装/i.test(msg)) {
    return false;
  }
  const statusCode = Number(err?.statusCode);
  if ([400, 401, 403, 404, 410, 451].includes(statusCode)) {
    return false;
  }
  if ([429, 500, 502, 503, 504].includes(statusCode)) {
    return true;
  }
  return ['ETIMEDOUT', 'ESOCKETTIMEDOUT', 'ECONNRESET', 'EPIPE', 'EAI_AGAIN'].includes(code) ||
    /ETIMEDOUT|ECONNRESET|EPIPE|ESOCKETTIMEDOUT|请求超时|意外中断|意外关闭|未完整结束|长度不完整|socket hang up/i.test(msg);
}

async function downloadAssetFileWithRetry(url, filePath, fetcher, options = {}) {
  const maxRetries = Number.isInteger(options.maxRetries) ? Math.max(0, options.maxRetries) : 2;
  const baseRetryDelayMs = Number.isFinite(Number(options.retryDelayMs))
    ? Number(options.retryDelayMs)
    : ((process.env.NODE_ENV === 'test' || process.env.AG_METER_TEST_MODE === '1') ? 10 : 600);
  const attempts = [];
  let lastErr = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try { if (fs.existsSync(filePath)) fs.unlinkSync(filePath); } catch { }
    const stream = fs.createWriteStream(filePath);
    stream.on('error', () => { });
    const hopTrace = [];
    try {
      await fetcher(url, {
        timeout: options.timeout || 15000,
        streamTo: stream,
        phase: options.phase || 'download_asset',
        _hopTrace: hopTrace,
        ...(options.proxyConfigOptions ? { proxyConfigOptions: options.proxyConfigOptions } : {})
      });
      await waitWritableStreamClose(stream);
      return {
        stream,
        attemptsCount: attempt + 1,
        diagnostics: {
          phase: options.phase || 'download_asset',
          attemptsCount: attempt + 1,
          hops: hopTrace
        }
      };
    } catch (err) {
      lastErr = err;
      await safeCloseStream(stream).catch(() => { });
      try { if (fs.existsSync(filePath)) fs.unlinkSync(filePath); } catch { }
      attempts.push({
        attempt: attempt + 1,
        error: sanitizeDiagnosticErrorText(err),
        diagnostics: err?.diagnostics || (hopTrace.length ? { phase: options.phase, hops: hopTrace } : null)
      });
      if (attempt < maxRetries && isTransientUpdateDownloadError(err)) {
        const delayMs = baseRetryDelayMs * (attempt + 1);
        if (delayMs > 0) await new Promise(r => setTimeout(r, delayMs));
        continue;
      }
      if (lastErr && typeof lastErr === 'object') {
        lastErr.diagnostics = {
          ...(lastErr.diagnostics || {}),
          phase: options.phase || lastErr.diagnostics?.phase || 'download_asset',
          attemptsCount: attempt + 1,
          attempts
        };
      }
      throw lastErr;
    }
  }
  throw lastErr;
}

/**
 * 对更新解压阶段返回的报错文本执行脱敏处理（清理凭据、令牌与本机用户名路径片段）。
 */
function sanitizeUpdateErrorText(raw) {
  const cleaned = sanitizeDiagnosticErrorText(raw)
    .replace(/([A-Za-z]:\\Users\\)[^\\/\s"']+/gi, '$1<USER>')
    .replace(/(\/(?:Users|home)\/)[^/\s"']+/g, '$1<USER>')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, 220);
}

const DEFAULT_UPDATE_INSTALL_TIMEOUT_MS = 180000;
const DEFAULT_UPDATE_EXTRACT_TIMEOUT_MS = 120000;
const MIN_UPDATE_SUBPROCESS_TIMEOUT_MS = 30000;
const MAX_UPDATE_SUBPROCESS_TIMEOUT_MS = 1800000;

/**
 * 解析更新安装子进程超时阈值：
 * 默认 180s (180000ms)，支持环境变量 AG_UPDATE_INSTALL_TIMEOUT_MS 在 [30s, 30min] 范围内覆盖，
 * 并保留测试专用 options._timeoutMs 优先覆盖能力 (#263)。
 */
function resolveUpdateInstallTimeoutMs(options = {}) {
  if (Number.isFinite(Number(options?._timeoutMs)) && Number(options._timeoutMs) > 0) {
    return Number(options._timeoutMs);
  }
  const env = options?.env || process.env;
  const raw = env && env.AG_UPDATE_INSTALL_TIMEOUT_MS;
  if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
    const num = Number(String(raw).trim());
    if (Number.isFinite(num)) {
      return Math.max(MIN_UPDATE_SUBPROCESS_TIMEOUT_MS, Math.min(MAX_UPDATE_SUBPROCESS_TIMEOUT_MS, Math.round(num)));
    }
  }
  return DEFAULT_UPDATE_INSTALL_TIMEOUT_MS;
}

/**
 * 解析更新压缩包解压超时阈值：
 * 默认 120s (120000ms)，支持环境变量 AG_UPDATE_EXTRACT_TIMEOUT_MS 在 [30s, 30min] 范围内覆盖，
 * 并保留测试专用 options._extractTimeoutMs 优先覆盖能力 (#263)。
 */
function resolveUpdateExtractTimeoutMs(options = {}) {
  if (Number.isFinite(Number(options?._extractTimeoutMs)) && Number(options._extractTimeoutMs) > 0) {
    return Number(options._extractTimeoutMs);
  }
  const env = options?.env || process.env;
  const raw = env && env.AG_UPDATE_EXTRACT_TIMEOUT_MS;
  if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
    const num = Number(String(raw).trim());
    if (Number.isFinite(num)) {
      return Math.max(MIN_UPDATE_SUBPROCESS_TIMEOUT_MS, Math.min(MAX_UPDATE_SUBPROCESS_TIMEOUT_MS, Math.round(num)));
    }
  }
  return DEFAULT_UPDATE_EXTRACT_TIMEOUT_MS;
}

/**
 * 超时或非零退出临界点写盘成功自愈校验：
 * 若安装子进程在超时/退出前已实际完成目标版本 ASAR 原子写盘与 installation.json 落盘，
 * 且磁盘 app.asar 的实时 SHA-256 与 installation.json 的 patchedSha256 完全一致、核心模块完好，
 * 则自动判定为磁盘更新成功，消除低压 CPU / Windows Defender 扫描尾段误报超时假失败 (#263)。
 */
function verifyDiskInstallSucceededForTarget(targetVersion, recordedInstalledPath, options = {}) {
  try {
    const expectedVer = String(targetVersion || '').trim();
    if (!expectedVer) return null;
    const crypto = require('crypto');
    const { getStateDir } = require('./asar-engine');
    const stateDir = options.stateDir || getStateDir();
    const candidateManifests = [
      options.installationJsonPath,
      stateDir ? path.join(stateDir, 'installation.json') : null,
      path.join(__dirname, 'installation.json')
    ].filter(Boolean);

    for (const manifestPath of candidateManifests) {
      if (!fs.existsSync(manifestPath)) continue;
      let manifest = null;
      try {
        manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      } catch {
        continue;
      }
      if (!manifest || String(manifest.meterVersion || '').trim() !== expectedVer) {
        continue;
      }
      const manifestTarget = typeof manifest.installed === 'string' && manifest.installed.trim()
        ? manifest.installed.trim()
        : null;
      const expectedAsar = recordedInstalledPath || options.targetPath || options.asarPath || manifestTarget;
      if (!expectedAsar || !fs.existsSync(expectedAsar)) {
        continue;
      }
      if (recordedInstalledPath && manifestTarget) {
        try {
          const normA = path.resolve(recordedInstalledPath).toLowerCase();
          const normB = path.resolve(manifestTarget).toLowerCase();
          if (normA !== normB) continue;
        } catch {
          continue;
        }
      }
      const expectedPatchedSha = typeof manifest.patchedSha256 === 'string'
        ? manifest.patchedSha256.trim().toLowerCase()
        : '';
      if (!/^[0-9a-f]{64}$/.test(expectedPatchedSha)) {
        continue;
      }
      const actualDiskSha = crypto.createHash('sha256').update(fs.readFileSync(expectedAsar)).digest('hex').toLowerCase();
      if (actualDiskSha !== expectedPatchedSha) {
        continue;
      }
      if (options._skipModuleInspectForSelfHeal !== true) {
        const diskMods = require('./modules-config').inspectDiskModules(expectedAsar);
        if (!diskMods || diskMods.meter !== true) {
          continue;
        }
      }
      return {
        verified: true,
        installedVersion: expectedVer,
        asarPath: expectedAsar,
        patchedSha256: actualDiskSha,
        manifestPath
      };
    }
  } catch { }
  return null;
}

/**
 * 解压官方更新 zip 安装包：
 * - Windows 优先显式调用 %SystemRoot%\System32\tar.exe (bsdtar)，避免 PATH 中 Git/MSYS2 GNU tar 抢占失败；
 * - 若 System32\tar.exe 不存在或执行失败，先清空半解压目录再回退 PowerShell Expand-Archive（经环境变量安全传参）；
 * - 若全部路径失败则清理半解压目录并返回脱敏错误摘要，确保不完整目录不进入安装流程。
 */
function runUpdateExtractor(executable, args, options = {}) {
  const extractTimeoutMs = (Number.isFinite(Number(options?.timeout)) && Number(options.timeout) > 0)
    ? Number(options.timeout)
    : resolveUpdateExtractTimeoutMs(options);
  return new Promise(resolve => {
    execFile(executable, args, { windowsHide: true, ...options, timeout: extractTimeoutMs, maxBuffer: 512 * 1024 }, (error, stdout, stderr) => {
      resolve({ status: error ? (typeof error.code === 'number' ? error.code : null) : 0, error, stdout, stderr });
    });
  });
}

async function extractUpdateZip(zipPath, extractDir, options = {}) {
  const platform = options.platform || process.platform;
  const runExtractor = options._spawnAsync || options._spawnSync || runUpdateExtractor;
  const existsSyncFn = options._existsSync || fs.existsSync;
  const removeDir = options._rmSync || fs.promises.rm;
  const createDir = options._mkdirSync || fs.promises.mkdir;
  const env = options.env || process.env;
  const isMockSpawn = Boolean(options._spawnSync || options._spawnAsync);

  const resetDirIfPresent = async (recreate) => {
    if (!extractDir || (isMockSpawn && !options._resetOnMock && !fs.existsSync(extractDir))) {
      return;
    }
    try {
      if (existsSyncFn(extractDir)) {
        await removeDir(extractDir, { recursive: true, force: true });
      }
      if (recreate) {
        await createDir(extractDir, { recursive: true });
      }
    } catch { }
  };

  const formatResultError = (res) => {
    if (!res) return '未返回执行结果';
    const raw = (res.stderr && String(res.stderr).trim()) ||
      (res.stdout && String(res.stdout).trim()) ||
      (res.error && (res.error.message || String(res.error))) ||
      (res.status !== null && res.status !== undefined ? `exit code ${res.status}` : '');
    return raw ? sanitizeUpdateErrorText(raw) : '';
  };

  if (platform === 'win32') {
    const systemRoot = env.SystemRoot || env.SYSTEMROOT || env.WINDIR || env.windir || 'C:\\Windows';
    const systemTarPath = path.win32.join(systemRoot, 'System32', 'tar.exe');
    const systemPowerShellPath = path.win32.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const attempts = [];

    if (existsSyncFn(systemTarPath)) {
      const tarRes = await runExtractor(systemTarPath, ['-xf', zipPath, '-C', extractDir], {
        encoding: 'utf8',
        windowsHide: true
      });
      if (tarRes && tarRes.status === 0 && !tarRes.error) {
        return { status: 0, method: 'system32-tar' };
      }
      attempts.push(`system32-tar: ${formatResultError(tarRes) || 'failed'}`);
      // 回退 PowerShell 前清除 System32\tar.exe 可能遗留的半解压脏文件
      await resetDirIfPresent(true);
    }

    const psExe = existsSyncFn(systemPowerShellPath) ? systemPowerShellPath : 'powershell.exe';
    const psFallbackScript = [
      'try {',
      '  Expand-Archive -LiteralPath $env:AG_UPDATE_ZIP_PATH -DestinationPath $env:AG_UPDATE_EXTRACT_DIR -Force -ErrorAction Stop',
      '} catch {',
      '  try {',
      '    if (Test-Path -LiteralPath $env:AG_UPDATE_EXTRACT_DIR) { Remove-Item -LiteralPath $env:AG_UPDATE_EXTRACT_DIR -Recurse -Force -ErrorAction SilentlyContinue }',
      '    Add-Type -AssemblyName System.IO.Compression.FileSystem -ErrorAction Stop',
      '    [System.IO.Compression.ZipFile]::ExtractToDirectory($env:AG_UPDATE_ZIP_PATH, $env:AG_UPDATE_EXTRACT_DIR)',
      '  } catch {',
      '    Write-Error $_',
      '    exit 1',
      '  }',
      '}'
    ].join('; ');
    const psRes = await runExtractor(
      psExe,
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        psFallbackScript
      ],
      {
        encoding: 'utf8',
        windowsHide: true,
        env: {
          ...env,
          AG_UPDATE_ZIP_PATH: zipPath,
          AG_UPDATE_EXTRACT_DIR: extractDir
        }
      }
    );
    if (psRes && psRes.status === 0 && !psRes.error) {
      return { status: 0, method: 'powershell-expand-archive' };
    }
    attempts.push(`powershell: ${formatResultError(psRes) || 'failed'}`);

    // 全部解压方式失败：完全销毁半解压目录，杜绝进入安装步骤
    await resetDirIfPresent(false);
    return {
      status: (psRes && Number.isInteger(psRes.status) && psRes.status !== 0) ? psRes.status : 1,
      error: psRes?.error || null,
      detail: attempts.join('; ')
    };
  }

  const unzipRes = await runExtractor('unzip', ['-qo', zipPath, '-d', extractDir], {
    encoding: 'utf8'
  });
  if (unzipRes && unzipRes.status === 0 && !unzipRes.error) {
    return { status: 0, method: 'unzip' };
  }
  await resetDirIfPresent(false);
  return {
    status: (unzipRes && Number.isInteger(unzipRes.status) && unzipRes.status !== 0) ? unzipRes.status : 1,
    error: unzipRes?.error || null,
    detail: formatResultError(unzipRes)
  };
}

async function applyUpdateAsync(options = {}) {
  if (isApplyingUpdate) {
    return { ok: false, error: '更新任务正在执行中，请勿重复操作' };
  }
  isApplyingUpdate = true;

  const currentVersion = options.currentVersion || PROJECT_VERSION;
  let tmpDir = null;
  let checksumStream = null;
  let zipStream = null;

  try {
    // 渲染层仅传版本标识，不传递外部资产 URL 或下载地址
    const requestedVersion = typeof options === 'string'
      ? options
      : (options?.version || options?.release?.latestVersion || null);

    const fetcher = options._requestGithubUrl || requestGithubUrl;
    const requestedHasPre = /alpha|beta|rc|pre-?release/i.test(String(requestedVersion || ''));
    let allowBeta = options.allowBetaUpdates === true || requestedHasPre;
    if (!allowBeta && options.allowBetaUpdates === undefined) {
      try {
        allowBeta = getPluginSettings({ agDir: options.agDir }).allowBetaUpdates === true;
      } catch { }
    }
    let releaseQuery;
    try {
      releaseQuery = await fetchOfficialReleasesWithFallback({
        currentVersion,
        allowBetaUpdates: allowBeta,
        _requestGithubUrl: fetcher,
        timeout: 10000
      });
    } catch (e) {
      return { ok: false, error: `查询官方发布信息失败: ${e.message}`, htmlUrl: OFFICIAL_RELEASES_WEB_BASE };
    }

    const validReleases = releaseQuery.releases;
    if (!validReleases || validReleases.length === 0) {
      return { ok: false, error: '未获取到可用的官方发布版本', htmlUrl: OFFICIAL_RELEASES_WEB_BASE };
    }

    let targetRelease = null;
    if (requestedVersion) {
      targetRelease = validReleases.find(r => r.version === requestedVersion || r.tagName === requestedVersion || r.tagName === `v${requestedVersion}`);
      if (!targetRelease) {
        return { ok: false, error: `未在官方仓库中找到版本 ${requestedVersion}`, htmlUrl: OFFICIAL_RELEASES_WEB_BASE };
      }
    } else {
      targetRelease = validReleases[0];
    }

    if (releaseQuery.source !== 'api' && (!targetRelease.assets || targetRelease.assets.length === 0)) {
      try {
        targetRelease = await resolveAssetsForWebRelease(targetRelease, fetcher, 10000);
      } catch (assetErr) {
        return {
          ok: false,
          error: assetErr.message,
          htmlUrl: targetRelease.htmlUrl || OFFICIAL_RELEASES_WEB_BASE
        };
      }
    }

    const effectivePlatform = options.platform || options._platform || process.platform;
    const effectiveArch = options.arch || options._arch || process.arch;
    const preferNativePluginAsset = options.nativePlugin === true || options.backendSource === 'native-sidecar';
    const targetNativePluginDir = preferNativePluginAsset ? resolveRunningNativePluginDir(options) : null;
    const isLegacyNativeFolder = Boolean(
      targetNativePluginDir && path.basename(targetNativePluginDir).toLowerCase() === 'context-meter'
    );
    let { packageAsset, checksumAsset, targetOs, targetArch } = findReleaseAsset(targetRelease.assets, effectivePlatform, effectiveArch);
    let isNativePluginPackage = false;
    if (preferNativePluginAsset && Array.isArray(targetRelease.assets)) {
      const pluginAssetName = `antigravity-context-viewer_${targetRelease.version}_plugin.zip`;
      const nativeAssetName = `antigravity-context-viewer_${targetRelease.version}_native-plugin.zip`;
      const preferredAsset = isLegacyNativeFolder
        ? (targetRelease.assets.find(a => a && a.name === nativeAssetName)
          || targetRelease.assets.find(a => a && a.name === pluginAssetName))
        : (targetRelease.assets.find(a => a && a.name === pluginAssetName)
          || targetRelease.assets.find(a => a && a.name === nativeAssetName));
      if (preferredAsset) {
        packageAsset = preferredAsset;
        isNativePluginPackage = true;
      }
    }
    if (!packageAsset || !checksumAsset) {
      return {
        ok: false,
        error: '当前版本未提供对应系统架构资产或缺少 checksums.txt 校验文件，请前往发布页手动下载',
        htmlUrl: targetRelease.htmlUrl || `https://github.com/${OFFICIAL_REPO}/releases`
      };
    }

    // 严格验证资产文件名是否符合规范（对齐官方打包脚本，同时向下兼容带 v 前缀与 native-plugin 双轨包）
    if (checksumAsset.name !== 'checksums.txt') {
      return { ok: false, error: '校验资产文件名异常，拒绝安装', htmlUrl: targetRelease.htmlUrl };
    }
    const standardPackageName = `antigravity-context-viewer_${targetRelease.version}_${targetOs}_${targetArch}.zip`;
    const legacyPackageName = `antigravity-context-viewer_v${targetRelease.version}_${targetOs}_${targetArch}.zip`;
    const pluginPackageName = `antigravity-context-viewer_${targetRelease.version}_plugin.zip`;
    const nativePluginPackageName = `antigravity-context-viewer_${targetRelease.version}_native-plugin.zip`;
    const validPackageNames = [standardPackageName, legacyPackageName, pluginPackageName, nativePluginPackageName];
    if (!validPackageNames.includes(packageAsset.name)) {
      return { ok: false, error: `安装包文件名 (${packageAsset.name}) 不符合官方命名规范 (${standardPackageName})，拒绝安装`, htmlUrl: targetRelease.htmlUrl };
    }

    // 严格验证下载地址的官方仓库归属
    if (!isOfficialAssetDownloadUrl(checksumAsset.browser_download_url, 'checksums.txt')) {
      return { ok: false, error: '校验文件下载地址不属于官方仓库，拒绝安装', htmlUrl: targetRelease.htmlUrl };
    }
    if (!isOfficialAssetDownloadUrl(packageAsset.browser_download_url, packageAsset.name)) {
      return { ok: false, error: '安装包下载地址不属于官方仓库，拒绝安装', htmlUrl: targetRelease.htmlUrl };
    }

    const crypto = require('crypto');
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-meter-update-'));
    const zipPath = path.join(tmpDir, packageAsset.name);
    const checksumPath = path.join(tmpDir, 'checksums.txt');
    const extractDir = path.join(tmpDir, 'extracted');

    const checksumDl = await downloadAssetFileWithRetry(
      checksumAsset.browser_download_url,
      checksumPath,
      fetcher,
      {
        timeout: options._checksumTimeoutMs || 15000,
        phase: 'download_checksums',
        maxRetries: options._maxDownloadRetries,
        retryDelayMs: options._retryDelayMs,
        proxyConfigOptions: options.proxyConfigOptions
      }
    );
    checksumStream = checksumDl.stream;

    const packageDl = await downloadAssetFileWithRetry(
      packageAsset.browser_download_url,
      zipPath,
      fetcher,
      {
        timeout: options._packageTimeoutMs || 60000,
        phase: 'download_package',
        maxRetries: options._maxDownloadRetries,
        retryDelayMs: options._retryDelayMs,
        proxyConfigOptions: options.proxyConfigOptions
      }
    );
    zipStream = packageDl.stream;

    const checksumContent = await fs.promises.readFile(checksumPath, 'utf8');
    const lines = checksumContent.split(/\r?\n/);
    let expectedSha = null;
    for (const line of lines) {
      const parts = line.trim().split(/\s+/);
      if (parts.length >= 2 && parts[1] === packageAsset.name) {
        const candSha = parts[0].toLowerCase();
        if (/^[0-9a-f]{64}$/.test(candSha)) {
          expectedSha = candSha;
        }
        break;
      }
    }
    if (!expectedSha) {
      return { ok: false, error: 'checksums.txt 中未找到合法的 64 位 SHA-256 校验记录，拒绝安装', htmlUrl: targetRelease.htmlUrl };
    }

    const fileBuf = await fs.promises.readFile(zipPath);
    const actualSha = crypto.createHash('sha256').update(fileBuf).digest('hex').toLowerCase();
    if (actualSha !== expectedSha) {
      return { ok: false, error: `SHA-256 校验失败 (期望: ${expectedSha}, 实际: ${actualSha})，拒绝安装`, htmlUrl: targetRelease.htmlUrl };
    }

    fs.mkdirSync(extractDir, { recursive: true });
    let extractRes;
    if (typeof options._extractZip === 'function') {
      try {
        extractRes = await options._extractZip(zipPath, extractDir);
        if (extractRes === undefined) extractRes = { status: 0 };
      } catch (err) {
        extractRes = { status: 1, error: err };
      }
    } else {
      extractRes = await extractUpdateZip(zipPath, extractDir, {
        platform: process.platform,
        _spawnSync: options._spawnSync,
        _existsSync: options._existsSync,
        env: options.env || process.env
      });
    }
    if (!extractRes || extractRes.status !== 0 || extractRes.error) {
      try { await fs.promises.rm(extractDir, { recursive: true, force: true }); } catch { }
      const detail = extractRes?.detail ||
        (extractRes?.error ? sanitizeUpdateErrorText(extractRes.error) : '');
      return {
        ok: false,
        error: detail ? `解压更新安装包失败，终止安装 (${detail})` : '解压更新安装包失败，终止安装',
        htmlUrl: targetRelease.htmlUrl
      };
    }

    const nestedViewerRoot = path.join(extractDir, 'context-viewer');
    const nestedLegacyRoot = path.join(extractDir, 'context-meter');
    const resolvedExtractRoot = (isNativePluginPackage && fs.existsSync(path.join(nestedViewerRoot, 'cli.js')))
      ? nestedViewerRoot
      : ((isNativePluginPackage && fs.existsSync(path.join(nestedLegacyRoot, 'cli.js')))
        ? nestedLegacyRoot
        : extractDir);
    const cliPath = path.join(resolvedExtractRoot, 'cli.js');
    if (!fs.existsSync(cliPath)) {
      return { ok: false, error: '解压包中缺少 cli.js 安装入口', htmlUrl: targetRelease.htmlUrl };
    }

    if (preferNativePluginAsset) {
      const sidecarManifest = path.join(resolvedExtractRoot, 'sidecars', 'panel', 'sidecar.json');
      if (!fs.existsSync(sidecarManifest)) {
        return {
          ok: false,
          error: '目标版本未包含插件运行清单 (sidecars/panel/sidecar.json)，已中止覆盖安装以保护当前插件目录',
          htmlUrl: targetRelease.htmlUrl
        };
      }
      // 优先委托已通过官方域名与 SHA-256 校验的新版包内安装器，确保新版新增文件完整部署
      let installNativePluginFn = null;
      let delegatedInstallerPath = null;
      const extractedInstallerCandidates = [
        path.join(resolvedExtractRoot, 'native-plugin-installer.js'),
        path.join(resolvedExtractRoot, 'lib', 'native-plugin-installer.js')
      ];
      for (const candPath of extractedInstallerCandidates) {
        if (!fs.existsSync(candPath)) continue;
        try {
          const resolvedCand = require.resolve(candPath);
          delete require.cache[resolvedCand];
          const extractedInstaller = require(resolvedCand);
          if (extractedInstaller && typeof extractedInstaller.installNativePlugin === 'function') {
            installNativePluginFn = extractedInstaller.installNativePlugin;
            delegatedInstallerPath = resolvedCand;
            break;
          }
        } catch {
          // 新版安装器不可加载时安全回退内置安装器
        }
      }
      if (!installNativePluginFn) {
        installNativePluginFn = require('./native-plugin-installer').installNativePlugin;
      }
      let nativeRes;
      try {
        nativeRes = await installNativePluginFn({
          sourceDir: resolvedExtractRoot,
          pluginDir: targetNativePluginDir,
          pluginName: isLegacyNativeFolder ? 'context-meter' : 'context-viewer',
          skipLegacyFolderMigration: true,
          stateDir: options.stateDir,
          homeDir: options.homeDir,
          platform: effectivePlatform,
          version: targetRelease.version,
          configureLauncher: false,
          disableLegacyAutostart: false,
          allowNonIsolatedInTest: options.allowNonIsolatedInTest
        });
      } finally {
        if (delegatedInstallerPath) {
          try { delete require.cache[delegatedInstallerPath]; } catch { }
        }
      }
      cachedUpdateCheck = null;
      cachedUpdateCheckAt = 0;
      return {
        ok: Boolean(nativeRes && nativeRes.ok),
        diskInstalled: false,
        nativePluginUpdated: true,
        downloaded: true,
        targetVersion: targetRelease.version,
        version: targetRelease.version,
        pluginDir: nativeRes?.pluginDir || null,
        updateState: 'installed',
        mode: 'native-plugin',
        restartRequired: false,
        replugRequired: true
      };
    }

    if (options.liveOnly === true) {
      const staged = await stageLiveUpdate(resolvedExtractRoot, targetRelease.version, options);
      try {
        const { installNativeBinary } = require('./native-bin');
        installNativeBinary({ sourceRoot: resolvedExtractRoot, stateDir: options.stateDir });
      } catch { }
      cachedUpdateCheck = null;
      cachedUpdateCheckAt = 0;
      return {
        ok: true,
        diskInstalled: false,
        liveStaged: true,
        downloaded: true,
        stagedVersion: staged.version,
        targetVersion: targetRelease.version,
        version: staged.version,
        updateState: 'downloaded',
        mode: 'live',
        liveInjected: false
      };
    }

    // 检查是否存在已记录的自定义安装路径，确保更新子进程继续更新原目标
    let recordedInstalledPath = options.targetPath || null;
    if (!recordedInstalledPath) {
      try {
        const { getStateDir } = require('./asar-engine');
        const stateDir = options.stateDir || getStateDir();
        const candidatePaths = [
          path.join(stateDir, 'installation.json'),
          path.join(__dirname, 'installation.json')
        ];
        for (const p of candidatePaths) {
          if (fs.existsSync(p)) {
            const manifestData = JSON.parse(fs.readFileSync(p, 'utf8'));
            if (manifestData && manifestData.installed && typeof manifestData.installed === 'string') {
              recordedInstalledPath = manifestData.installed;
              break;
            }
          }
        }
      } catch { }
    }

    // 改盘更新执行前执行 macOS 签名与 ElectronAsarIntegrity 前置保护
    try {
      let checkAsarPath = recordedInstalledPath;
      if (!checkAsarPath && (effectivePlatform === 'darwin' || options.enforceMacIntegrityCheck === true)) {
        try {
          const { findAsarPath } = require('./install');
          checkAsarPath = findAsarPath(null);
        } catch { }
      }
      if (checkAsarPath) {
        const { inspectMacAsarIntegrity } = require('./macos-binary-utils');
        const macCheck = inspectMacAsarIntegrity(checkAsarPath, {
          _platform: effectivePlatform,
          _existsSync: options._existsSync,
          _readFileSync: options._readFileSync,
          _execFileSync: options._execFileSync
        });
        if (
          macCheck.isMacAppBundle &&
          (effectivePlatform === 'darwin' || options.enforceMacIntegrityCheck === true) &&
          (macCheck.patchRisk === 'blocked_integrity' || macCheck.patchRisk === 'blocked_signature') &&
          !options.allowIntegrityOverride
        ) {
          if (options.allowLiveFallback === true) {
            const staged = await stageLiveUpdate(extractDir, targetRelease.version, options);
            cachedUpdateCheck = null;
            cachedUpdateCheckAt = 0;
            return {
              ok: true,
              diskInstalled: false,
              liveStaged: true,
              version: staged.version,
              liveInjected: false,
              macIntegrityProtected: true
            };
          }
          return {
            ok: false,
            blocked: true,
            reason: macCheck.patchRisk === 'blocked_integrity' ? 'macos_asar_integrity_blocked' : 'macos_bundle_signature_blocked',
            recommendedEntry: macCheck.recommendedEntry || 'node cli.js watch',
            error: `[macOS 完整性保护] ${macCheck.reason}。已中止改盘更新，请改用免改盘 watch 更新`,
            htmlUrl: targetRelease.htmlUrl
          };
        }
      }
    } catch { }

    const runtimeResolver = options._resolveNodeRuntime || resolveNodeRuntime;
    const runtimeInfo = runtimeResolver();
    const subArgs = [...runtimeInfo.args, cliPath, 'install'];
    if (options.diskOnly === true) subArgs.push('--disk-only');
    if (recordedInstalledPath && typeof recordedInstalledPath === 'string') {
      subArgs.push('--path', recordedInstalledPath);
    }

    const spawner = options._spawn || spawn;
    let execRes = null;
    let subprocErr = null;
    try {
      execRes = await new Promise((resolve, reject) => {
        let child;
        let stdout = '';
        let stderr = '';
        let timedOut = false;
        const timeoutMs = resolveUpdateInstallTimeoutMs(options);
        const timer = setTimeout(() => {
          timedOut = true;
          const timeoutError = new Error(`更新安装子进程执行超时 (${timeoutMs}ms)`);
          timeoutError.isInstallTimeout = true;
          if (child) {
            try { child.kill('SIGKILL'); } catch { }
            const closeGraceTimer = setTimeout(() => {
              reject(timeoutError);
            }, 3000);
            child.once('close', () => {
              clearTimeout(closeGraceTimer);
              reject(timeoutError);
            });
          } else {
            reject(timeoutError);
          }
        }, timeoutMs);

        try {
          child = spawner(runtimeInfo.runtime, subArgs, {
            cwd: extractDir,
            env: { ...(runtimeInfo.env || {}), AG_EMIT_INSTALL_META: '1' },
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true
          });
        } catch (err) {
          clearTimeout(timer);
          return reject(err);
        }

        child.stdout?.on('data', d => { stdout += d.toString('utf8'); });
        child.stderr?.on('data', d => { stderr += d.toString('utf8'); });
        child.on('error', err => {
          clearTimeout(timer);
          reject(err);
        });
        child.on('close', (code, signal) => {
          clearTimeout(timer);
          if (timedOut) return;
          resolve({ code, signal, stdout, stderr });
        });
      });
    } catch (err) {
      subprocErr = err;
    }

    if (subprocErr || !execRes || execRes.code !== 0) {
      const selfHealed = verifyDiskInstallSucceededForTarget(targetRelease.version, recordedInstalledPath, options);
      if (selfHealed && selfHealed.verified) {
        cachedUpdateCheck = null;
        cachedUpdateCheckAt = 0;
        let healedLiveRuntimeDir = null;
        if (options.diskOnly !== true) {
          try {
            healedLiveRuntimeDir = syncLiveRuntimeBundle(resolvedExtractRoot, {
              version: targetRelease.version,
              stateDir: options.stateDir
            });
          } catch { }
        }
        return {
          ok: true,
          diskInstalled: true,
          downloaded: true,
          liveInjected: false,
          backendHotReloaded: false,
          backendVersion: null,
          backendSource: null,
          hotReloadReport: null,
          recoveredFromTimeout: Boolean(subprocErr?.isInstallTimeout),
          selfHealedDiskVerify: true,
          liveRuntimeDir: healedLiveRuntimeDir || null,
          targetVersion: targetRelease.version,
          version: targetRelease.version,
          installedVersion: selfHealed.installedVersion,
          diagnostics: {
            checksums: checksumDl.diagnostics,
            package: packageDl.diagnostics
          }
        };
      }
      if (subprocErr) {
        throw subprocErr;
      }
      const detail = (execRes.stderr || execRes.stdout || `退出码 ${execRes.code}`).trim();
      return { ok: false, error: `热安装执行失败: ${detail}` };
    }

    cachedUpdateCheck = null;
    cachedUpdateCheckAt = 0;

    const liveRuntimeDir = options.diskOnly === true ? null : syncLiveRuntimeBundle(extractDir, {
      version: targetRelease.version,
      stateDir: options.stateDir
    });
    const installMeta = parseInstallStdoutMeta(execRes.stdout);
    const liveInjected = Boolean(
      installMeta?.liveInjected === true ||
      execRes.stdout.includes('已即时生效（无需重启）') ||
      execRes.stdout.includes('"liveInjected": true')
    );
    const finalInstalledVer = getInstalledMeterVersion(options) || targetRelease.version;
    return {
      ok: true,
      diskInstalled: true,
      downloaded: true,
      liveInjected,
      backendHotReloaded: Boolean(installMeta?.backendHotReloaded),
      backendVersion: installMeta?.backendVersion || null,
      backendSource: installMeta?.backendSource || null,
      hotReloadReport: installMeta || null,
      liveRuntimeDir: liveRuntimeDir || null,
      targetVersion: targetRelease.version,
      version: targetRelease.version,
      installedVersion: finalInstalledVer,
      diagnostics: {
        checksums: checksumDl.diagnostics,
        package: packageDl.diagnostics
      }
    };
  } catch (err) {
    return {
      ok: false,
      error: `更新安装异常: ${sanitizeDiagnosticErrorText(err)}`,
      ...(err?.diagnostics ? { diagnostics: err.diagnostics } : {})
    };
  } finally {
    isApplyingUpdate = false;
    try {
      if (checksumStream) await safeCloseStream(checksumStream);
      if (zipStream) await safeCloseStream(zipStream);
      if (tmpDir && fs.existsSync(tmpDir)) {
        await fs.promises.rm(tmpDir, { recursive: true, force: true });
      }
    } catch { }
  }
}

// A named workspace must resolve to one local folder. Never borrow the last active chat's path.
function projectMemoryScope(trajectory, summary = {}) {
  const sources = [trajectory, trajectory?.metadata, trajectory?.trajectoryMetadata, summary, summary.trajectoryMetadata].filter(Boolean);
  if (sources.some(s => s.isRemote === true || s.cloud === true)) return null;
  const folders = new Set(), ids = new Set();
  for (const source of sources) {
    if (source.projectId) ids.add(source.projectId);
    const uris = [...(Array.isArray(source.workspaceUris) ? source.workspaceUris : []),
      ...(source.workspaces || []).map(ws => ws.workspaceFolderAbsoluteUri || ws.gitRootAbsoluteUri)];
    for (const uri of uris.filter(Boolean)) {
      const dir = extractWorkspacePathFromUri(uri);
      try {
        if (!dir || !fs.statSync(dir).isDirectory()) return null;
        folders.add(fs.realpathSync(dir));
      } catch { return null; }
    }
  }
  if (ids.size > 1 || folders.size > 1) return null;
  if (folders.size) return {kind:'project', path:[...folders][0]};
  if (ids.has('outside-of-project')) return {kind:'standalone'};
  return null;
}

function standaloneMemoryPath() {
  const root = process.env.AG_DIR || path.join(os.homedir(), '.gemini', 'antigravity');
  return path.join(root, 'scratch', '.agy-outside-of-project');
}

function useMemoryScope(scope, request) {
  if (!scope) return {ok:false, code:'no-project'};
  const standalone = scope.kind === 'standalone';
  const folder = standalone ? standaloneMemoryPath() : scope.path;
  if (standalone) {
    try {
      // Keep the rule out of scratch/.agents/rules, which is an ancestor of other projects.
      for (const dir of [path.dirname(folder),folder]) {
        const stat = fs.lstatSync(dir, {throwIfNoEntry:false});
        if (stat && (stat.isSymbolicLink() || !stat.isDirectory())) return {ok:false,code:'conflict'};
        if (!stat) {
          if (request.action === 'toggle' && request.enabled === true) fs.mkdirSync(dir,{recursive:true});
          else return {ok:true, scopeKind:'standalone', enabled:false, notes:[]};
        }
      }
    } catch { return {ok:false,code:'io'}; }
  }
  const res = require('./meter-storage').manageProjectMemory(folder, request);
  return {...res, scopeKind:scope.kind};
}

async function resolveDraftMemory(origin, draft, options) {
  if (!normalizeLoopbackOrigin(origin) || !draft || draft.remote !== false) return null;
  if (draft.kind === 'standalone') return {kind:'standalone'};
  if (draft.kind !== 'project' || typeof draft.name !== 'string' || !draft.name || draft.name.length > 250) return null;
  const token = await resolveCollectCsrfToken(origin,null,options);
  const call = (method, body) => request(origin,method,body,token,null,options);
  const {projectIds = []} = await call('ListProjects',{});
  const matches = [];
  for (const id of projectIds) {
    const {project} = await call('ReadProject',{id});
    if (project?.name === draft.name) matches.push(project);
  }
  if (matches.length !== 1) return null;
  const [project] = matches;
  if (/CLOUD|REMOTE|SSH/i.test(String(project.backendType)) || [2,3].includes(project.backendType)) return null;
  const resources = project.projectResources?.resources || [];
  if (resources.length !== 1) return null;
  const uri = resources[0].folderUri || resources[0].gitFolder?.folderUri;
  return uri ? projectMemoryScope({workspaceUris:[uri]}) : null;
}

function captureProjectPreferences(scope, remote, steps) {
  if (!scope || remote !== false) return;
  const turns = steps.filter(s => s?.userInput).map(s => ({
    at: parseStepTimeMs(s, ['createdAt', 'viewableAt']),
    text: s.userInput.userResponse || (s.userInput.items || []).map(it => it?.text || '').join(' ')
  }));
  if (turns.length) useMemoryScope(scope, { action: 'capture', turns, quiet:true });
}

async function projectMemoryRequest(origin, payload, options) {
  if (payload?.action === 'standalone-status') {
    if (options?.pluginMode === true) return { ok: true, enabled: false, supported: false };
    const activeRule = path.join(standaloneMemoryPath(), '.agents', 'rules', 'agy-project-memory.md');
    let enabled = false;
    try {
      const st = fs.lstatSync(activeRule, { throwIfNoEntry: false });
      enabled = Boolean(st && st.isFile() && !st.isSymbolicLink() && st.nlink === 1);
    } catch { enabled = false; }
    return { ok: true, enabled, supported: true };
  }
  const verifyExpectedWorkspace = (scope) => {
    if (!scope || !payload?.expectedWorkspacePath) return true;
    const expected = String(payload.expectedWorkspacePath || '');
    const actual = scope.kind === 'standalone' ? standaloneMemoryPath() : scope.path;
    if (!actual) return false;
    try {
      return fs.realpathSync(actual) === fs.realpathSync(expected);
    } catch {
      return path.resolve(actual) === path.resolve(expected);
    }
  };
  const runScoped = (scope, req) => {
    if (!scope) return { ok: false, code: 'no-project' };
    if (options?.pluginMode === true && scope.kind === 'standalone') {
      return { ok: false, code: 'standalone-unsupported', scopeKind: 'standalone' };
    }
    if (!verifyExpectedWorkspace(scope)) {
      return { ok: false, code: 'scope-changed' };
    }
    return useMemoryScope(scope, req);
  };
  const memoryAction = ['read', 'toggle', 'edit', 'delete', 'consolidate'].includes(payload?.action);
  if (memoryAction && !payload.conversation && payload.draft) {
    try { return runScoped(await resolveDraftMemory(origin, payload.draft, options), payload); }
    catch { return { ok: false, code: 'no-project' }; }
  }
  if (payload?.action === 'standalone-prompt') {
    if (options?.pluginMode === true) return { ok: true };
    // All ordinary sends take the cheap path while standalone memory is disabled.
    if (!fs.existsSync(path.join(standaloneMemoryPath(), '.agents', 'rules', 'agy-project-memory.md'))) return { ok: true };
    if (!normalizeLoopbackOrigin(origin) || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(payload.conversation || '')) return { ok: true };
    try {
      const token = await resolveCollectCsrfToken(origin, null, options);
      const head = await request(origin, 'GetCascadeTrajectory', { cascadeId: payload.conversation, trajectoryVerbosity: 0 }, token, null, options);
      const trajectory = head?.trajectory;
      if (!trajectory || (trajectory.cascadeId && trajectory.cascadeId !== payload.conversation) || head.isRemote || head.cloud) return { ok: true };
      if (projectMemoryScope(trajectory)?.kind !== 'standalone') return { ok: true };
      const memory = useMemoryScope({ kind: 'standalone' }, { action: 'read' });
      if (!memory.enabled) return { ok: true, notes: [] };
      const directory = path.join(standaloneMemoryPath(), '.agents', 'project-memory');
      const marker = path.join(standaloneMemoryPath(), '.agents', 'rules', 'agy-project-memory.md');
      const guide = require('./meter-storage').AGENT_MEMORY_GUIDE + '\nActive rule: ' + marker + '\nProject memory directory: ' + directory;
      return { ok: true, guide, notes: memory.notes.filter(n => n.source !== 'agent').map(n => n.text) };
    } catch { return { ok: true }; }
  }
  if (!memoryAction ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(payload.conversation || '')) return { ok: false, code: 'no-project' };
  const consolidate = payload.action === 'consolidate';
  const scan = await collect(origin, payload.conversation, consolidate ? { ...options, force: true, fullRescan: true } : options);
  if (scan?.session?.isRemote !== false || scan.conversation !== payload.conversation) return { ok: false, code: 'no-project' };
  if (scan.session.trajectoryCascadeId && scan.session.trajectoryCascadeId.toLowerCase() !== payload.conversation.toLowerCase()) {
    return { ok: false, code: 'no-project' };
  }
  return runScoped(scan.session.memoryScope, consolidate ? { action: 'read' } : payload);
}

/**
 * 冷归档：将超过 retentionDays 天的热账本明细迁出至 .cold-archive.sqlite，
 * 释放热账本空间，全量历史聚合与会话查询会自动合并读取冷归档明细。
 */
function archiveColdPricingLedger(overridePathOrDir, options = {}) {
  const resolvedLedgerPath = path.resolve(getPricingLedgerPath(overridePathOrDir));
  const mig = ensureSqliteLedgerMigratedSync(resolvedLedgerPath, { force: true });
  if (!mig.ok) return { ok: false, error: mig.error || mig.reason || 'sqlite_migration_failed' };
  const res = archiveOldSqliteLedgerCallsSync(resolvedLedgerPath, options);
  if (res.ok) {
    ledgerCacheByPath.delete(normalizeLedgerKey(resolvedLedgerPath));
    coldArchiveCacheByPath.delete(normalizeLedgerKey(resolvedLedgerPath));
    ledgerCascadeIndexMemCache.delete(normalizeLedgerKey(resolvedLedgerPath));
    cachedTokenHistoryAt = 0;
    cachedTokenHistoryDiskSig = '';
    cachedAccountApiUsageSummary = { sig: '', atMs: 0, value: null };
  }
  return res;
}

let cachedAccountApiUsageSummary = { sig: '', atMs: 0, value: null };

function classifyLedgerCallQuotaPoolKey(call) {
  if (!call || typeof call !== 'object') return null;
  const extraHint = String(call.rawPlaceholderId || call.modelLabel || '').trim();
  if (typeof getSharedQuotaGroupKey === 'function') {
    const sharedKey = getSharedQuotaGroupKey(call, extraHint);
    if (
      sharedKey === 'shared_gemini_main'
      || sharedKey === 'shared_3p_pool'
      || sharedKey === 'shared_gemini_carbon'
      || sharedKey === 'shared_gemini_argon'
    ) {
      return sharedKey;
    }
  }
  const raw = String(
    call.model
    || call.modelExactId
    || call.modelLabel
    || call.rawPlaceholderId
    || ''
  ).trim().toLowerCase();
  if (!raw) return null;
  if (/(claude|anthropic|opus|sonnet|haiku|gpt|openai|codex|\bo1\b|\bo3\b|\bo4\b|chatgpt)/i.test(raw)) {
    return 'shared_3p_pool';
  }
  if (/(carbon|\bm670\b)/i.test(raw)) {
    return 'shared_gemini_carbon';
  }
  if (/(argon|\bm417\b|\bm668\b)/i.test(raw)) {
    return 'shared_gemini_argon';
  }
  if (/(gemini|neon|hydrogen|flash|google)/i.test(raw)) {
    return 'shared_gemini_main';
  }
  return null;
}

function resolveLedgerCallTimestampMs(call) {
  if (!call || typeof call !== 'object') return 0;
  const candidates = [
    call.timestampMs,
    call.tsMs,
    call.recordedAtMs,
    call.timestamp,
    call.recordedAt,
    call.createdAt,
    call.created_at,
    call.date
  ];
  for (const c of candidates) {
    if (typeof c === 'number' && Number.isFinite(c) && c > 0) {
      return c > 1e11 ? c : c * 1000;
    }
    if (typeof c === 'string' && c.trim()) {
      const n = Number(c);
      if (Number.isFinite(n) && n > 1e9) return n > 1e11 ? n : n * 1000;
      const parsed = Date.parse(c);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  }
  return 0;
}

function resolveLedgerCallCostDetail(call) {
  if (!call || typeof call !== 'object') {
    return { costUsd: 0, isPriced: false, modelKey: null, inputUsd: 0, cacheCreationUsd: 0, cacheReadUsd: 0, outputUsd: 0, cacheSavingsUsd: 0 };
  }
  const direct = Number(call.costUsd ?? call.costUSD);
  const hasDirectPositive = Number.isFinite(direct) && direct > 0;
  let calc = null;
  try {
    calc = calculateRequestApiCost(call);
  } catch {
    calc = null;
  }
  if (calc && calc.isPriced && Number.isFinite(calc.costUSD) && calc.costUSD >= 0) {
    // 若账本预存了非零权威 costUsd（如历史冻结定价或单测夹具），以该总价为准并按分项比例保留拆解
    const effectiveCost = hasDirectPositive ? direct : calc.costUSD;
    const scale = (calc.costUSD > 0 && hasDirectPositive) ? (direct / calc.costUSD) : 1;
    return {
      costUsd: effectiveCost,
      isPriced: true,
      modelKey: calc.modelKey || null,
      inputUsd: (calc.inputCostUSD || 0) * scale,
      cacheCreationUsd: (calc.cacheWriteCostUSD || 0) * scale,
      cacheReadUsd: (calc.cacheReadCostUSD || 0) * scale,
      outputUsd: (calc.outputCostUSD || 0) * scale,
      cacheSavingsUsd: calc.cacheSavingsUSD || 0
    };
  }
  if (hasDirectPositive) {
    const rawM = String(extractModelString(call) || call.model || '').trim() || null;
    return {
      costUsd: direct,
      isPriced: true,
      modelKey: rawM,
      inputUsd: 0,
      cacheCreationUsd: 0,
      cacheReadUsd: 0,
      outputUsd: 0,
      cacheSavingsUsd: 0
    };
  }
  if (Number.isFinite(direct) && direct === 0) {
    return { costUsd: 0, isPriced: false, modelKey: null, inputUsd: 0, cacheCreationUsd: 0, cacheReadUsd: 0, outputUsd: 0, cacheSavingsUsd: 0 };
  }
  return { costUsd: 0, isPriced: false, modelKey: null, inputUsd: 0, cacheCreationUsd: 0, cacheReadUsd: 0, outputUsd: 0, cacheSavingsUsd: 0 };
}

function resolveLedgerCallCostUsd(call) {
  return resolveLedgerCallCostDetail(call).costUsd;
}

function computeAccountApiUsageSummary(accounts = [], options = {}) {
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const targetDir = options.agDir || options.stateDir || options.targetDir || undefined;
  const acctList = Array.isArray(accounts) ? accounts.filter(Boolean) : [];
  const hasExplicitCalls = Array.isArray(options.calls) || (options.calls && typeof options.calls === 'object');

  const ledgerPath = path.resolve(getPricingLedgerPath(targetDir));
  const statSig = (filePath) => {
    try {
      if (!fs.existsSync(filePath)) return '0';
      const st = fs.statSync(filePath);
      if (filePath.endsWith('-wal') && st.size === 0) return '0';
      return `${st.size}:${Math.round(st.mtimeMs)}`;
    } catch { return '0'; }
  };
  const hotSqlPath = ledgerPath.replace(/\.json$/i, '.sqlite');
  const coldSqlPath = ledgerPath.replace(/\.json$/i, '.cold-archive.sqlite');
  const hotEpoch = typeof getSqliteWriteEpoch === 'function' ? getSqliteWriteEpoch(hotSqlPath) : 0;
  const coldEpoch = typeof getSqliteWriteEpoch === 'function' ? getSqliteWriteEpoch(coldSqlPath) : 0;
  const tzOffsetMin = (options.tzOffsetMinutes !== undefined && options.tzOffsetMinutes !== null && Number.isFinite(Number(options.tzOffsetMinutes)))
    ? Number(options.tzOffsetMinutes)
    : null;
  const winSigParts = acctList.map(a => {
    const sc = String(a.accountScopeKey || a.email || '').trim().toLowerCase();
    const pools = Array.isArray(a.quotaSnapshot?.pools) ? a.quotaSnapshot.pools : [];
    const rs = pools.map(p => (Array.isArray(p?.buckets) ? p.buckets.map(b => `${b.windowKey || b.windowShort || ''}:${b.resetAtMs || 0}`).join(',') : '')).join(';');
    return `${sc}=${rs}`;
  }).join('|');
  const cacheSig = hasExplicitCalls
    ? ''
    : `${ledgerPath}|${statSig(ledgerPath)}|ep=${hotEpoch}:${coldEpoch}|${statSig(hotSqlPath)}|${statSig(`${hotSqlPath}-wal`)}|${statSig(coldSqlPath)}|${statSig(`${coldSqlPath}-wal`)}|tz=${tzOffsetMin ?? 'local'}|nosql=${options.disableSqlite ? '1' : '0'}|${Math.floor(nowMs / 30000)}|${winSigParts}`;

  if (cacheSig && cachedAccountApiUsageSummary.sig === cacheSig && cachedAccountApiUsageSummary.value) {
    return cachedAccountApiUsageSummary.value;
  }

  // 构建各账号各配额池/窗口的本周期时间窗 [windowStartMs, nowMs]
  const accountWindowsByScope = new Map();
  const scopeAliases = new Map();
  const registerAlias = (rawKey, canonical) => {
    const clean = String(rawKey || '').trim().toLowerCase();
    if (clean && canonical) scopeAliases.set(clean, canonical);
  };
  for (const acc of acctList) {
    const scopeKey = String(acc.accountScopeKey || acc.email || '').trim().toLowerCase();
    if (!scopeKey) continue;
    registerAlias(scopeKey, scopeKey);
    if (acc.email) {
      const normEmail = String(acc.email).trim().toLowerCase();
      registerAlias(normEmail, scopeKey);
      registerAlias(buildAccountScopeKey(normEmail), scopeKey);
    }
    const winMap = new Map();
    const pools = Array.isArray(acc.quotaSnapshot?.pools) ? acc.quotaSnapshot.pools : [];
    for (const pl of pools) {
      const poolKey = String(pl?.poolKey || '').trim();
      if (!poolKey) continue;
      const bkts = Array.isArray(pl?.buckets) ? pl.buckets : [];
      for (const bk of bkts) {
        const wkRaw = String(bk?.windowKey || bk?.windowShort || '').trim().toLowerCase();
        const winKey = (
          wkRaw === '5h'
          || wkRaw === 'five_hour'
          || wkRaw === 'five-hour'
          || wkRaw === 'fivehour'
          || wkRaw === '5hour'
          || wkRaw === '5_hour'
          || wkRaw.endsWith(':5h')
        )
          ? '5h'
          : ((wkRaw === 'weekly' || wkRaw === '7d' || wkRaw === '7day' || wkRaw === 'week' || wkRaw.endsWith(':7d') || wkRaw.endsWith(':weekly')) ? 'weekly' : '');
        if (!winKey) continue;
        const durationMs = winKey === '5h' ? (5 * 3600 * 1000) : (7 * 86400 * 1000);
        let resetAtMs = Number(bk?.resetAtMs);
        if (Number.isFinite(resetAtMs) && resetAtMs > 1e9 && resetAtMs < 1e11) {
          resetAtMs *= 1000;
        }
        if ((!Number.isFinite(resetAtMs) || resetAtMs <= 0) && typeof (bk?.resetTimeIso || bk?.resetTime || bk?.reset_time) === 'string') {
          const parsedReset = Date.parse(String(bk.resetTimeIso || bk.resetTime || bk.reset_time));
          if (Number.isFinite(parsedReset) && parsedReset > 0) resetAtMs = parsedReset;
        }
        const resetPassed = bk?.isResetPassed === true || (Number.isFinite(resetAtMs) && resetAtMs > 0 && resetAtMs <= nowMs);
        const windowStartMs = resetPassed
          ? ((Number.isFinite(resetAtMs) && resetAtMs > 0) ? resetAtMs : nowMs)
          : ((Number.isFinite(resetAtMs) && resetAtMs > nowMs && (resetAtMs - nowMs) <= durationMs + 3600 * 1000)
            ? (resetAtMs - durationMs)
            : (nowMs - durationMs));
        winMap.set(`${poolKey}::${winKey}`, {
          poolKey,
          winKey,
          windowStartMs,
          windowEndMs: nowMs,
          windowLedgerTokens: 0,
          windowInputTokens: 0,
          windowCacheCreationTokens: 0,
          windowCacheReadTokens: 0,
          windowOutputTokens: 0,
          windowCostUsd: 0,
          windowCacheSavingsUsd: 0,
          windowCallCount: 0
        });
      }
    }
    accountWindowsByScope.set(scopeKey, winMap);
  }

  let todayStartMs;
  if (tzOffsetMin !== null) {
    const shifted = new Date(nowMs + tzOffsetMin * 60000);
    const shiftedMidnightUtc = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate());
    todayStartMs = shiftedMidnightUtc - tzOffsetMin * 60000;
  } else {
    const todayDate = new Date(nowMs);
    todayStartMs = new Date(todayDate.getFullYear(), todayDate.getMonth(), todayDate.getDate()).getTime();
  }
  const rolling7dStartMs = nowMs - (7 * 86400 * 1000);

  const accAggMap = new Map();
  const ensureAgg = (scopeKey) => {
    let cur = accAggMap.get(scopeKey);
    if (!cur) {
      cur = {
        accountScopeKey: scopeKey,
        totalApiCostUsd: 0,
        rolling7dApiCostUsd: 0,
        todayApiCostUsd: 0,
        cacheSavingsUsd: 0,
        inputCostUsd: 0,
        cacheCreationCostUsd: 0,
        cacheReadCostUsd: 0,
        outputCostUsd: 0,
        inputTokens: 0,
        cacheCreationTokens: 0,
        cacheReadTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        rolling7dTokens: 0,
        todayTokens: 0,
        callCount: 0,
        pricedCallCount: 0,
        unpricedCallCount: 0,
        _byModel: Object.create(null),
        _poolTotTokens: Object.create(null),
        _poolTotCostUsd: Object.create(null)
      };
      accAggMap.set(scopeKey, cur);
    }
    return cur;
  };

  // 先确保所有传入账号都有初始条目（无本机记录时为 0）
  for (const scopeKey of accountWindowsByScope.keys()) {
    ensureAgg(scopeKey);
  }

  const processCall = (call) => {
    if (!call || typeof call !== 'object') return;
    if (call.accountAttributionConfidence === 'unattributed') return;
    const rawScope = String(call.accountScopeKey || call.accountEmail || call.email || '').trim().toLowerCase();
    if (!rawScope || rawScope === 'unattributed') return;
    const canonicalScope = scopeAliases.get(rawScope)
      || (rawScope.includes('@') ? scopeAliases.get(buildAccountScopeKey(rawScope)) : null)
      || rawScope;

    const u = getCallTokenBreakdown(call);
    const tot = u.tot || (u.inp + u.cacheWrite + u.cap + u.out);
    const costDetail = resolveLedgerCallCostDetail(call);
    const costUsd = costDetail.costUsd;
    if (tot <= 0 && costUsd <= 0) return;

    const tsMs = resolveLedgerCallTimestampMs(call);
    const agg = ensureAgg(canonicalScope);
    agg.inputTokens += u.inp;
    agg.cacheCreationTokens += u.cacheWrite;
    agg.cacheReadTokens += u.cap;
    agg.outputTokens += u.out;
    agg.totalTokens += tot;
    agg.totalApiCostUsd += costUsd;
    agg.cacheSavingsUsd += costDetail.cacheSavingsUsd;
    agg.inputCostUsd += costDetail.inputUsd;
    agg.cacheCreationCostUsd += costDetail.cacheCreationUsd;
    agg.cacheReadCostUsd += costDetail.cacheReadUsd;
    agg.outputCostUsd += costDetail.outputUsd;
    agg.callCount += 1;
    if (costDetail.isPriced) {
      agg.pricedCallCount += 1;
      const mk = costDetail.modelKey || 'unknown';
      if (!agg._byModel[mk]) {
        agg._byModel[mk] = {
          modelKey: mk,
          calls: 0,
          costUsd: 0,
          cacheSavingsUsd: 0,
          inputTokens: 0,
          cacheCreationTokens: 0,
          cacheReadTokens: 0,
          outputTokens: 0,
          totalTokens: 0
        };
      }
      const mRec = agg._byModel[mk];
      mRec.calls += 1;
      mRec.costUsd += costUsd;
      mRec.cacheSavingsUsd += costDetail.cacheSavingsUsd;
      mRec.inputTokens += u.inp;
      mRec.cacheCreationTokens += u.cacheWrite;
      mRec.cacheReadTokens += u.cap;
      mRec.outputTokens += u.out;
      mRec.totalTokens += tot;
    } else {
      agg.unpricedCallCount += 1;
    }
    if (tsMs >= rolling7dStartMs && tsMs <= nowMs + 60000) {
      agg.rolling7dTokens += tot;
      agg.rolling7dApiCostUsd += costUsd;
    }
    if (tsMs >= todayStartMs && tsMs <= nowMs + 60000) {
      agg.todayTokens += tot;
      agg.todayApiCostUsd += costUsd;
    }

    const poolKey = classifyLedgerCallQuotaPoolKey(call);
    if (poolKey) {
      agg._poolTotTokens[poolKey] = (agg._poolTotTokens[poolKey] || 0) + tot;
      agg._poolTotCostUsd[poolKey] = (agg._poolTotCostUsd[poolKey] || 0) + costUsd;
      const winMap = accountWindowsByScope.get(canonicalScope);
      if (winMap && tsMs > 0) {
        for (const winKey of ['5h', 'weekly']) {
          const w = winMap.get(`${poolKey}::${winKey}`);
          if (w && tsMs >= w.windowStartMs && tsMs <= w.windowEndMs + 60000) {
            w.windowLedgerTokens += tot;
            w.windowInputTokens += u.inp;
            w.windowCacheCreationTokens += u.cacheWrite;
            w.windowCacheReadTokens += u.cap;
            w.windowOutputTokens += u.out;
            w.windowCostUsd += costUsd;
            w.windowCacheSavingsUsd += costDetail.cacheSavingsUsd;
            w.windowCallCount += 1;
          }
        }
      }
    }
  };

  if (hasExplicitCalls) {
    const callsIterable = Array.isArray(options.calls) ? options.calls : Object.values(options.calls);
    for (let i = 0; i < callsIterable.length; i++) {
      processCall(callsIterable[i]);
    }
  } else {
    // 优先通过 SQLite 流式迭代直接合并热库 + 冷归档（O(1) 堆内存 + 杜绝冷归档后累计 API 价值缩水）；
    // requireHot: true 确保热库不存在或损坏时不提前消耗冷归档，无副作用回退到 JSON + 流式冷归档合并路径
    let usedSqliteStream = false;
    if (!options.disableSqlite && !isFsMonkeyPatched() && typeof forEachSqliteLedgerCallSync === 'function') {
      try {
        const streamRes = forEachSqliteLedgerCallSync(ledgerPath, processCall, { includeColdArchive: true, requireHot: true });
        if (streamRes && streamRes.ok && streamRes.hotOk) {
          usedSqliteStream = true;
        }
      } catch {
        usedSqliteStream = false;
      }
    }
    if (!usedSqliteStream) {
      try {
        const ledger = loadPricingLedger(targetDir, { readOnly: true });
        const seenKeys = new Set();
        if (ledger && ledger.calls && typeof ledger.calls === 'object') {
          for (const k in ledger.calls) {
            if (!Object.prototype.hasOwnProperty.call(ledger.calls, k)) continue;
            seenKeys.add(k);
            processCall(ledger.calls[k]);
          }
        }
        // 若 JSON 模式下仍存在独立冷归档文件，改为 O(1) 流式合并冷归档，避免全表反序列化峰值内存
        if (!options.disableSqlite && !isFsMonkeyPatched() && typeof forEachSqliteLedgerCallSync === 'function') {
          forEachSqliteLedgerCallSync(
            ledgerPath,
            (c, k) => {
              if (!seenKeys.has(k)) processCall(c);
            },
            { includeHot: false, includeColdArchive: true }
          );
        }
      } catch { }
    }
  }

  const result = {};
  for (const [scopeKey, agg] of accAggMap.entries()) {
    const poolAvgUsdPerM = {};
    for (const pk of Object.keys(agg._poolTotTokens)) {
      const pTok = agg._poolTotTokens[pk] || 0;
      const pUsd = agg._poolTotCostUsd[pk] || 0;
      if (pTok > 0 && pUsd > 0) {
        poolAvgUsdPerM[pk] = Number(((pUsd / pTok) * 1e6).toFixed(4));
      }
    }
    const poolWindows = {};
    const winMap = accountWindowsByScope.get(scopeKey);
    let currentCycleApiCostUsd = 0;
    const poolCycleCostAdded = new Set();
    if (winMap) {
      for (const [subKey, w] of winMap.entries()) {
        poolWindows[subKey] = {
          poolKey: w.poolKey,
          winKey: w.winKey,
          windowStartMs: w.windowStartMs,
          windowLedgerTokens: Math.round(w.windowLedgerTokens),
          windowInputTokens: Math.round(w.windowInputTokens),
          windowCacheCreationTokens: Math.round(w.windowCacheCreationTokens),
          windowCacheReadTokens: Math.round(w.windowCacheReadTokens),
          windowOutputTokens: Math.round(w.windowOutputTokens),
          windowCostUsd: Number(w.windowCostUsd.toFixed(4)),
          windowCacheSavingsUsd: Number(w.windowCacheSavingsUsd.toFixed(4)),
          windowCallCount: w.windowCallCount,
          poolAvgUsdPerM: poolAvgUsdPerM[w.poolKey] ?? null
        };
      }
      // 汇总本周期等值美元：每个池优先取 weekly 周期窗口（避免同池 5h 与 weekly 重复叠加），缺失 weekly 时取 5h
      for (const w of winMap.values()) {
        if (w.winKey === 'weekly' && !poolCycleCostAdded.has(w.poolKey)) {
          currentCycleApiCostUsd += w.windowCostUsd;
          poolCycleCostAdded.add(w.poolKey);
        }
      }
      for (const w of winMap.values()) {
        if (w.winKey === '5h' && !poolCycleCostAdded.has(w.poolKey)) {
          currentCycleApiCostUsd += w.windowCostUsd;
          poolCycleCostAdded.add(w.poolKey);
        }
      }
    }
    if (currentCycleApiCostUsd === 0 && agg.rolling7dApiCostUsd > 0 && poolCycleCostAdded.size === 0) {
      currentCycleApiCostUsd = agg.rolling7dApiCostUsd;
    }
    const byModel = {};
    for (const [mk, mv] of Object.entries(agg._byModel)) {
      byModel[mk] = {
        ...mv,
        costUsd: Number(mv.costUsd.toFixed(4)),
        cacheSavingsUsd: Number(mv.cacheSavingsUsd.toFixed(4))
      };
    }
    const totalUsdRounded = Number(agg.totalApiCostUsd.toFixed(4));
    const coveragePercent = agg.callCount > 0
      ? (agg.unpricedCallCount === 0 ? 100 : (agg.pricedCallCount === 0 ? 0 : Number(Math.min(99.9, (agg.pricedCallCount / agg.callCount) * 100).toFixed(1))))
      : null;
    result[scopeKey] = {
      accountScopeKey: scopeKey,
      totalApiCostUsd: totalUsdRounded,
      equivalentApiSpendUsd: totalUsdRounded,
      currentCycleApiCostUsd: Number(currentCycleApiCostUsd.toFixed(4)),
      rolling7dApiCostUsd: Number(agg.rolling7dApiCostUsd.toFixed(4)),
      todayApiCostUsd: Number(agg.todayApiCostUsd.toFixed(4)),
      cacheSavingsUsd: Number(agg.cacheSavingsUsd.toFixed(4)),
      totalTokens: Math.round(agg.totalTokens),
      rolling7dTokens: Math.round(agg.rolling7dTokens),
      todayTokens: Math.round(agg.todayTokens),
      callCount: agg.callCount,
      pricedCallCount: agg.pricedCallCount,
      unpricedCallCount: agg.unpricedCallCount,
      coveragePercent,
      tokenBreakdown: {
        inputTokens: Math.round(agg.inputTokens),
        cacheCreationTokens: Math.round(agg.cacheCreationTokens),
        cacheReadTokens: Math.round(agg.cacheReadTokens),
        outputTokens: Math.round(agg.outputTokens),
        totalTokens: Math.round(agg.totalTokens)
      },
      costBreakdown: {
        inputUsd: Number(agg.inputCostUsd.toFixed(4)),
        cacheCreationUsd: Number(agg.cacheCreationCostUsd.toFixed(4)),
        cacheReadUsd: Number(agg.cacheReadCostUsd.toFixed(4)),
        outputUsd: Number(agg.outputCostUsd.toFixed(4))
      },
      byModel,
      avgUsdPerMillionTokens: (agg.totalTokens > 0 && agg.totalApiCostUsd > 0)
        ? Number(((agg.totalApiCostUsd / agg.totalTokens) * 1e6).toFixed(4))
        : null,
      poolAvgUsdPerM,
      poolWindows
    };
  }

  if (cacheSig) {
    cachedAccountApiUsageSummary = { sig: cacheSig, atMs: nowMs, value: result };
  }
  return result;
}

module.exports = {
  projectMemoryRequest,
  getInstalledMeterVersion,
  getTokenHistoryResponse,
  shouldSkipTokenHistoryRefresh,
  sanitizeCascadeModelConfig,
  parseAvailableModelsResponse,
  extractObservedModelInfoFromSteps,
  mergeModelCapabilitiesIntoConfigs,
  fetchUserStatusFromHost,
  fetchQuotaSnapshotFromHost,
  getSharedAutoQuotaGate,
  evaluateSharedAutoQuotaGate,
  resetSharedAutoQuotaGateForTest,
  buildAccountScopeKey,
  resetQuotaHostCacheForTest,
  getQuotaBackoffState,
  BLOCKED_REMOTE_FORCE_SOURCES,
  getTaskQuotaTracker: () => sharedTaskQuotaTracker,
  // 逐轮额度历史持久化钩子：路径解析 / 载入 / 落盘 / 测试重置
  getSessionTaskQuotaHistory: () => sessionTaskQuotaHistory,
  resolveTaskQuotaHistoryPath,
  ensureTaskQuotaHistoryLoaded,
  flushTaskQuotaHistoryToDisk,
  scheduleTaskQuotaHistorySave,
  resetTaskQuotaHistoryForTest,
  seedTaskQuotaBaselineFromCache,
  rememberQuotaFetchForTaskQuota,
  recordRetroTaskQuota,
  refreshPendingTaskQuotaHistory,
  mergeRendererTaskQuotaObservation,
  setCachedQuotaStateForTest: (originScope, state) => { if (state == null) cachedQuotaStateByOrigin.delete(originScope); else setBoundedMap(cachedQuotaStateByOrigin, originScope, state, MAX_QUOTA_ORIGIN_CACHE_ENTRIES); },
  collect,
  mergeAnalyzedStepDelta,
  clearIncrementalReadCachesForTest,
  getIncrementalReadStatsForTest,
  collectTurnState,
  collectTokenHistory,
  collectTokenHistoryAsync,
  parseLxssRegistryOutput,
  parseRunningWslOutput,
  listRunningWslDistros,
  listRegisteredWslDistros,
  resolveWslDistroUncRoot,
  collectGeminiDirsFromLinuxRoot,
  discoverWslGeminiDirs,
  discoverWslGeminiDirsAsync,
  getEffectiveScanScopeKey,
  buildSqliteImmutableUri,
  extractStepModelsFromGenMetadataBlob,
  extractStepMetaFromGenMetadataBlob,
  selectStepContexts,
  extractTrajectoryBlobMeta,
  loadConversationDbMeta,
  readLatestDbContextForConversation,
  collectContextEnvInventory,
  resolveContextInventoryItemPathById,
  readContextInventoryItemById,
  revealContextInventoryItemById,
  registerSessionTouchedFiles,
  readSessionTouchedFile,
  loadStepModelMapFromSqlite,
  needsDbLabelEnrichment,
  backfillMissingModelsFromConversationDb,
  buildDailyModelBreakdown,
  collectSessionTimelineCoreAsync,
  collectSessionTimelineAsync,
  collectVerifiedSubagentCallsForSessionSync,
  findSubagentChildrenFromConvDirs,
  getSubagentDbScanStatsForTest,
  computeTokenHistoryFastDiskSig,
  computeTokenHistoryFastDiskSigAsync,
  computeTokenHistoryDiskStateAsync,
  SQLITE_LEDGER_AUTO_MIGRATE_BYTES,
  resetTokenHistoryMemoryCacheForTest,
  expireTokenHistoryTtlForTest,
  runHistorySubprocessTask,
  getIncrementalReadStats,
  parseTranscriptForSessionTimeline,
  extractSessionToolInsights,
  buildSessionCompositionBreakdown,
  sanitizeCommandPreview,
  extractCommandProgram,
  scanFiles,
  getImageDimensions,
  inspectInlineImageMeta,
  INLINE_IMAGE_DIMS_CACHE,
  parseEventDurSec,
  parseTranscriptLineRecord,
  streamFdLinesSync,
  loadIncrementalTranscriptRecords,
  transcriptFileCache,
  parseStepFallbackKey,
  pythonScan,
  resolvePython,
  isCompanionOrTempFile,
  formatLocalDateKey,
  recordModelCalls,
  recordModelCallsAsync,
  recordModelCallsLockedAsync,
  resolveCallAccountAttribution,
  syncAccountLedgerPartitions,
  buildAccountUsageBreakdown,
  summarizeAccountWindowUsage,
  repairAndMigrateAccountLedger,
  repairAndMigrateAccountLedgerAsync,
  MAX_LEDGER_REPAIR_BACKUPS,
  listLedgerRepairBackups,
  pruneLedgerRepairBackups,
  cleanupUpgradeLedgerBackups,
  loadPricingLedger,
  computeAccountApiUsageSummary,
  savePricingLedger,
  archiveColdPricingLedger,
  exportSqliteLedgerToJsonSync,
  getPricingLedgerPath,
  getLedgerMemoryCacheStats,
  loadOrBuildLedgerCascadeIndexSync,
  loadLedgerCallsForCascadeSync,
  isSyntheticCall,
  quarantineSyntheticCalls,
  getCustomPlanPath,
  getPricingCatalogCachePath,
  getCustomPricingPath,
  loadPersistedPricingCatalog,
  repriceUnpricedLedgerCalls,
  repriceUnpricedLedgerCallsAsync,
  syncPricingCatalogAsync,
  sanitizeAccountPlanEntry,
  loadCustomPlanSettings,
  saveCustomPlanSettings,
  saveCustomPlanSettingsDetailed,
  setCustomPlanForAccount,
  clearCustomPlanForAccount,
  resolveAccountCustomPlan,
  getPluginSettings,
  savePluginSettings,
  loadRawWebhookNotificationConfig,
  DEFAULT_VIEW_PREFS,
  sanitizeDefaultViewPrefs,
  sanitizeSessionCockpitLayout,
  sanitizeFullPanelLayoutV1,
  COMPOSER_GLOW_DEFAULTS,
  sanitizeComposerGlowPrefs,
  TYPING_PREDICTION_FX_DEFAULTS,
  sanitizeTypingPredictionFxPrefs,
  DYNAMIC_BG_DEFAULTS,
  sanitizeDynamicBgPrefs,
  sanitizeContextPreferenceEntry,
  resolveCliExecutable,
  resolveCliWorkspace,
  buildCliProxyEnv,
  launchCliSession,
  SUBSCRIPTION_ACQUISITION_PRESETS,
  checkUpdateAsync,
  applyUpdateAsync,
  DEFAULT_UPDATE_INSTALL_TIMEOUT_MS,
  DEFAULT_UPDATE_EXTRACT_TIMEOUT_MS,
  resolveUpdateInstallTimeoutMs,
  resolveUpdateExtractTimeoutMs,
  verifyDiskInstallSucceededForTarget,
  getStagedLiveRuntime,
  extractUpdateZip,
  sanitizeUpdateErrorText,
  LIVE_RUNTIME_FILES,
  getLiveRuntimeDir,
  syncLiveRuntimeBundle,
  parseReleasesAtom,
  parseLatestReleaseHtml,
  parseExpandedAssetsHtml,
  requestGithubUrl,
  isAllowedDownloadRedirectUrl,
  isOfficialAssetDownloadUrl,
  OFFICIAL_RELEASES_API,
  OFFICIAL_RELEASES_ATOM,
  OFFICIAL_RELEASES_LATEST,
  OFFICIAL_RELEASES_WEB_BASE,
  resolveNodeRuntime,
  OFFICIAL_REPO,
  openHttpConnectTunnel,
  openSocks5Tunnel,
  getContextUnlockStatus,
  applyContextUnlock,
  applyContextUnlockAsync,
  restoreContextUnlock,
  restoreContextUnlockAsync,
  CONTEXT_UNLOCK_AUTHOR,
  parseAnnotationPbtxtArchived,
  loadAnnotationsArchivedIndex,
  loadConversationSummariesIndex,
  classifyBillingToolBucket,
  extractDirectCallToolBuckets,
  distributeToolBucketsToCallIndices,
  extractCleanBillingTitle,
  readFirstUserTitleFromTranscriptCached,
  getSessionStatusStorePath,
  sanitizeSessionStatusMap,
  sanitizeSidebarStatusFilter,
  getRuntimeCacheBoundsStatsForTest,
  loadSessionStatusStore,
  saveSessionStatusStore,
  DAILY_USAGE_COMPARE_FILE,
  resolveDailyUsageComparePath,
  loadDailyUsageCompareState,
  syncDailyUsageCompareState,
  mergeDailyUsageCompareStates,
  collectTaskQuotaIntradayBuckets,
  resolveCallPreciseTimestampMs
};
