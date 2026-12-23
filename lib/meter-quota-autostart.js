'use strict';

const {
  getSharedQuotaGroupKey, classifyModelQuotaAvailability, ledgerBillingSource, normalizeModelId,
  QUOTA_AUTOSTART_POOLS, QUOTA_AUTOSTART_TAG, QUOTA_AUTOSTART_TITLE,
  isQuotaAutoStartProbeConversation, isQuotaAutoStartProbeCall, summarizeQuotaAutoStartStatus,
  isQuotaAutoStartTrusted: trusted, isQuotaAutoStartWindowUnstarted: isBucketUnstarted,
  isQuotaAutoStartWindowActive: isBucketActive, selectQuotaAutoStartWindow
} = require('./meter-core');

const POOLS = QUOTA_AUTOSTART_POOLS;
const SOURCE = 'host_quota_summary';
const MINUTE = 60000;
const QUOTA_AUTOSTART_STATE_FILE = 'quota_autostart_state_v1.json';
const MAX_PROBE_IDS = 200;

function normalizeQuotaAutoStartConfig(raw) {
  const weeklyEnabled = raw?.weeklyEnabled === true;
  const limit = (n, min, max, fallback) => Number.isFinite(n)
    ? Math.min(max, Math.max(min, Math.trunc(n))) : fallback;
  return {
    weeklyEnabled,
    fiveHourEnabled: weeklyEnabled && raw?.fiveHourEnabled === true,
    enabledPools: Array.isArray(raw?.enabledPools) ? POOLS.filter(key => raw.enabledPools.includes(key)) : [],
    channel: raw?.channel === 'get_model_response' ? raw.channel : 'conversation_ls',
    cooldownMinutes: limit(raw?.cooldownMinutes, 15, 180, 30),
    maxAttemptsPerCycle: limit(raw?.maxAttemptsPerCycle, 1, 3, 2)
  };
}

function quotaAutoStartBlock(cfg) {
  if (!cfg.weeklyEnabled) return 'weekly_disabled';
  if (!cfg.enabledPools.length) return 'no_pools_selected';
  if (cfg.channel !== 'conversation_ls') return 'channel_unverified';
  return '';
}

module.exports = {
  QUOTA_AUTOSTART_POOLS, QUOTA_AUTOSTART_TAG, QUOTA_AUTOSTART_TITLE, QUOTA_AUTOSTART_STATE_FILE,
  isQuotaAutoStartProbeConversation, isQuotaAutoStartProbeCall, readKnownProbeConversationIds,
  summarizeQuotaAutoStartStatus, quotaAutoStartBlock, httpStop, blockedAccount,
  createQuotaAutoStartController, createQuotaAutoStartScheduler, createConversationChannel, selectMinimalModelForPool,
  detectUnstartedQuotaTargets, isBucketActive, isBucketUnstarted, normalizeQuotaAutoStartConfig
};

function blockedAccount(account) {
  if (!account) return false;
  if (account.suspended || account.validationRequired || account.isValidationRequired || account.authInvalid
      || account.validation_required || account.auth_invalid || account.isActive === false) return true;
  if ([account.accountStatus, account.status, account.code, account.errorCode].some(value =>
    /^(?:VALIDATION_REQUIRED|AUTH_INVALID|SUSPENDED|ACCOUNT_SUSPENDED|ACCOUNT_DISABLED|USER_DISABLED|TOS_VIOLATION)$/i.test(String(value || '').trim()))) return true;
  return Boolean(require('./meter-accounts').detectAccountSuspendedSignal(account));
}

function isCurrent(snapshot, nowMs) {
  return snapshot?.source === SOURCE && snapshot.isFresh === true && snapshot.identityVerified !== false
    && !blockedAccount(snapshot) && !blockedAccount(snapshot.account)
    && (snapshot.fetchedAtMs === undefined || (Number.isFinite(snapshot.fetchedAtMs)
      && snapshot.fetchedAtMs <= nowMs + 5000 && nowMs - snapshot.fetchedAtMs <= 3 * MINUTE));
}

function detectUnstartedQuotaTargets(snapshot, config, nowMs = Date.now()) {
  const cfg = normalizeQuotaAutoStartConfig(config);
  if (!cfg.weeklyEnabled || !isCurrent(snapshot, nowMs)) return [];
  const targets = [];
  for (const poolKey of cfg.enabledPools) {
    const pool = snapshot.pools?.[poolKey];
    if (!trusted(pool)) continue;
    const selected = selectQuotaAutoStartWindow(pool.buckets?.weekly, pool.buckets?.['5h'], nowMs);
    if (selected === 'weekly') {
      targets.push({ poolKey, windowKey: 'weekly', reason: 'weekly_unstarted' });
    } else if (selected === '5h' && cfg.fiveHourEnabled) {
      targets.push({ poolKey, windowKey: '5h', reason: 'five_hour_unstarted' });
    }
  }
  return targets;
}

const MODEL_ID = /^[a-z0-9][a-z0-9._:/+-]{0,127}$/i;

function effort(config, name) {
  const meta = config.modelInfo || config.model_info || config;
  // ConversationService chooses effort by variant, even when every variant
  // advertises the same family-wide list of supported effort levels.
  const variant = name + ' ' + String(meta.thinkingLevel || meta.thinking_level || '').toLowerCase();
  if (/minimal|non[- ]?thinking|no[- ]?thinking/.test(variant)) return { rank: 0, hint: { thinkingLevel: 'MINIMAL' } };
  if (/\blow\b/.test(variant)) return { rank: 1, hint: { thinkingLevel: 'LOW' } };
  if (/\b(?:high|max|xhigh)\b/.test(variant)) return { rank: 4, hint: null };
  if (/\b(?:thinking|medium)\b/.test(variant)) return { rank: 3, hint: null };
  const levels = config.supportedThinkingLevels || meta.supportedThinkingLevels || meta.supported_thinking_levels;
  const supported = Array.isArray(levels) ? levels.map(x => String(x).toUpperCase()) : [];
  if (meta.supportsThinking === false || meta.thinkingBudget === 0 || meta.thinking_budget === 0) {
    return { rank: 0, hint: { thinkingBudget: 0 } };
  }
  for (const level of ['MINIMAL', 'LOW']) {
    if (supported.includes(level)) return { rank: 2, hint: { thinkingLevel: level } };
  }
  return { rank: 2, hint: null }; // A model without an effort knob uses its own default.
}

function familyRank(pool, name, rank) {
  // A family without a Low variant must not tie with an expensive default.
  // High-only OSS is a fallback after lighter third-party options.
  // Multi-agent orchestrators and flagship Opus/Ultra stay at the very bottom.
  if (/\b(opus|ultra|orchestrator)\b/.test(name)) return 6;
  if (pool === 'shared_gemini_main') {
    if (/flash[- ]?lite/.test(name)) return 0;
    if (/flash/.test(name)) return 1;
    if (/hydrogen/.test(name)) return 2;
    if (/helium/.test(name)) return 3;
    if (/neon/.test(name)) return 4;
  }
  if (pool === 'shared_3p_pool') {
    if (/gpt[- ]?oss[- ]?120b/.test(name)) return rank === 4 ? 3 : 0;
    if (/haiku/.test(name)) return 1;
    if (/sonnet/.test(name)) return 2;
  }
  if (pool === 'shared_gemini_carbon' && /carbon/.test(name)) return 0;
  return 5;
}

function selectMinimalModelForPool(clientModelConfigs, poolKey, planStatus = null, isExternal = null) {
  if (!Array.isArray(clientModelConfigs) || !POOLS.includes(poolKey)) return null;
  const choices = [];
  for (const cfg of clientModelConfigs) {
    if (!cfg || typeof cfg !== 'object' || cfg.noPermission || cfg.no_permission || cfg.isInternal || cfg.is_internal
        || cfg.isHistorical || cfg.is_historical || cfg.isCustom || cfg.is_custom || cfg.isExternal || cfg.is_external
        || cfg.externalModel || cfg.external_model || cfg.externalProvider || isExternal?.(cfg)
        || cfg.quotaInfo?.disabled || cfg.quota_info?.disabled) continue;
    const availability = classifyModelQuotaAvailability(cfg, planStatus);
    if (availability.noPermission || availability.unavailable) continue;
    const aliases = [cfg.modelId, cfg.model_id, cfg.modelOrAlias?.model, cfg.model_or_alias?.model, cfg.model, cfg.id]
      .filter(id => typeof id === 'string' && id.trim()).map(id => id.trim());
    const modelId = aliases[0];
    if (!modelId || !MODEL_ID.test(modelId) || aliases.some(id => /^(?:chat_|tab_|gemini-2\.5-)/i.test(id))) continue;
    // A provider slug or placeholder can keep its old native display label.
    // Generic GPT strings do not prove access to the native GPT-OSS pool.
    if (!['account_quota', 'unknown'].includes(ledgerBillingSource(cfg))
        || aliases.some(id => /^(?:models\/)?(?:cv-|custom-hermes-)/i.test(id)
          || (/gpt/i.test(id) && !/gpt[-_ ]?oss[-_ ]?120b/i.test(id))
          || isExternal?.({ model: id, modelExactId: id }))) continue;
    const label = String(cfg.label || cfg.displayName || modelId);
    if (/gpt/i.test(label) && !/gpt[-_ ]?oss[-_ ]?120b/i.test(label)) continue;
    const name = (aliases.join(' ') + ' ' + label).toLowerCase().replace(/_/g, '-');
    const declared = [cfg.sharedGroupKey, cfg.shared_group_key, cfg.poolKey, cfg.pool_key,
      cfg.quotaPoolKey, cfg.quota_pool_key].filter(key => typeof key === 'string' && key.startsWith('shared_'));
    if (declared.some(key => key !== poolKey)) continue;
    // A friendly label must never override the model ID that will be billed.
    const mapped = [...aliases, label].map(id => /(?:^|[^a-z0-9])haiku(?:$|[^a-z0-9])/i.test(id) ? 'shared_3p_pool' : getSharedQuotaGroupKey(id));
    if (mapped.some(key => /^shared_(deepseek|qwen|grok|kimi|minimax|zhipu|mistral)$/.test(key))) continue;
    const inferred = mapped.filter(key => POOLS.includes(key) || key === 'shared_gemini_argon');
    const route = mapped[0] === poolKey || getSharedQuotaGroupKey(normalizeModelId(modelId)) === poolKey;
    if (inferred.some(key => key !== poolKey) || (!route && !declared.length)) continue;
    const { rank, hint } = effort(cfg, name);
    choices.push({ modelId, label, hint, rank, family: familyRank(poolKey, name, rank) });
  }
  choices.sort((a, b) => a.family - b.family || a.rank - b.rank
    || a.modelId.localeCompare(b.modelId, 'en', { numeric: true }));
  const best = choices[0];
  return best ? { modelId: best.modelId, label: best.label, thinkingHint: best.hint, reason: 'minimum_available' } : null;
}

const TAG = QUOTA_AUTOSTART_TAG;
const TITLE = QUOTA_AUTOSTART_TITLE;
const validId = id => typeof id === 'string' && /^[a-z0-9][a-z0-9._:-]{0,159}$/i.test(id);
const sleep = ms => new Promise(resolve => {
  const timer = setTimeout(resolve, ms);
  if (typeof timer.unref === 'function') timer.unref();
});

function conversationId(c) { return c?.id || c?.conversationId || c?.conversation_id; }
function idle(c) {
  const run = c?.state?.runState ?? c?.state?.run_state ?? c?.runState ?? c?.run_state;
  return run === 'RUN_STATE_IDLE' || run === 1;
}
function tagged(c) {
  const title = c?.annotations?.title ?? c?.title;
  return title === TITLE && [c?.annotations?.tags, c?.metadata?.tags, c?.tags]
    .some(tags => Array.isArray(tags) && tags.includes(TAG));
}

function changedConversation(c) {
  return [c?.annotations?.title, c?.title].some(title => title != null && title !== TITLE)
    || [c?.annotations?.tags, c?.metadata?.tags, c?.tags].some(tags => tags != null
      && (!Array.isArray(tags) || !tags.includes(TAG)));
}

function createConversationChannel({ call, nowFn = Date.now, delay = sleep,
  canDelete = async () => true, sameContext = async () => true, stillAllowed = () => true }) {
  async function rpc(method, body, timeoutMs) {
    const response = await call(method, body, timeoutMs);
    if (!response || typeof response !== 'object' || Array.isArray(response)
        || response.error || response.ok === false || Number(response.status) >= 400) {
      throw Object.assign(new Error('conversation_unavailable'), { status: response?.status || response?.statusCode });
    }
    return response;
  }

  async function list(filter = {}) {
    const conversations = [];
    const seen = new Set();
    const ids = new Set();
    let next, total;
    do {
      const page = await rpc('ListConversations', { ...filter, pageSize: 100, ...(next ? { pageToken: next } : {}) });
      // A protobuf response may omit an empty repeated field.
      next = page.nextPageToken ?? page.next_page_token;
      if (next != null && typeof next !== 'string') throw Error('invalid_list');
      if (page.nextPageToken != null && page.next_page_token != null && page.nextPageToken !== page.next_page_token) {
        throw Error('invalid_list');
      }
      for (const value of [page.totalSize, page.total_size]) {
        if (value === undefined) continue;
        const count = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
        if (!Number.isSafeInteger(count) || count < 0 || (total !== undefined && count !== total)) {
          throw Error('invalid_list');
        }
        total = count;
      }
      if (page.conversations === undefined) {
        const known = ['nextPageToken', 'next_page_token', 'totalSize', 'total_size'];
        if (Object.keys(page).some(key => !known.includes(key))) throw Error('invalid_list');
      } else {
        if (!Array.isArray(page.conversations)) throw Error('invalid_list');
        for (const conversation of page.conversations) {
          const id = conversationId(conversation);
          if (!validId(id) || ids.has(id)) throw Error('incomplete_list');
          ids.add(id);
          conversations.push(conversation);
        }
      }
      if (next && (seen.has(next) || seen.size >= 50)) throw Error('incomplete_list');
      if (next) seen.add(next);
    } while (next);
    // Partial pages can hide a running conversation or an owned probe.
    if (total !== undefined && ids.size !== total) throw Error('incomplete_list');
    return conversations;
  }

  async function listRunningConversations() {
    // Treat unknown, starting and cancelling states as busy.
    return (await list()).filter(c => !idle(c));
  }

  async function removeOwned(id, onDeleted, onRelease) {
    if (!await canDelete()) return false;
    // Account and origin checks can take seconds. The final host read must
    // be of the conversation itself, after those checks, on both paths.
    const request = { conversationId: id };
    const response = await rpc('GetConversation', request, 5000);
    const current = response.conversation || response;
    // No more host RPCs before deletion. Revalidate the local account and
    // origin in case the user switched while the final read was pending.
    if (conversationId(current) !== id || !await sameContext() || !stillAllowed()) return false;
    if (changedConversation(current)) {
      await onRelease?.(id, 'ownership_changed');
      return false;
    }
    if (!tagged(current) || !idle(current) || !stillAllowed()) return false;
    await rpc('DeleteConversation', request);
    await onDeleted?.(id);
    return true;
  }

  async function invokeTrigger({ modelId, onCreated, onDeleted, onRelease }) {
    if (typeof modelId !== 'string' || !MODEL_ID.test(modelId)) throw Error('invalid_model');
    // 经核验宿主二进制内嵌 third_party/jetski/product_api_pb/v1/conversation.proto（及 conversation_service.proto）：
    // jetski.product.v1.CreateConversationRequest 仅定义 project_id、environment_id、title、tags、model、prompt
    // 共 6 个字段，不支持 thinkingLevel 或 thinkingBudget；严禁向请求体硬塞未知字段。
    // 思考开销继续通过选模阶段挑选最低思考档变体 modelId 控制，并用闭合极短提示词「只回复ok」锁死输出长度且避免触发工具调用。
    const response = await rpc('CreateConversation', {
      title: TITLE, model: modelId, tags: [TAG], prompt: [{ text: '只回复ok' }]
    });
    const id = conversationId(response.conversation || response);
    if (!validId(id)) throw Error('missing_probe_id');
    const request = { conversationId: id };
    const deadline = nowFn() + 20000;
    let pollError;
    let uncertainId = false;
    let keep = changedConversation(response.conversation || response);
    try {
      await onCreated?.(id);
      for (let n = 0; n < 20 && nowFn() < deadline; n++) {
        await delay(Math.max(1, Math.min(1000, deadline - nowFn())));
        const left = deadline - nowFn();
        if (left <= 0) break;
        const result = await rpc('GetConversation', request, Math.min(left, 5000));
        const current = result.conversation || result;
        if (conversationId(current) !== id) {
          // An incomplete poll says nothing about ownership of our id.
          // Keep it for a later tagged scan, without deleting anything now.
          uncertainId = true;
          throw Error('probe_id_unconfirmed');
        }
        if (changedConversation(current)) keep = true;
        if (keep) throw Error('probe_ownership_changed');
        if (idle(current)) return { ok: true };
      }
      throw Error('probe_timeout');
    } catch (error) {
      pollError = error;
      throw error;
    } finally {
      // Renaming hands the chat to the user permanently. A temporary
      // deletion failure must not erase a successful poll or cause a retry.
      if (keep) await onRelease?.(id, 'ownership_changed');
      else if (!uncertainId && !httpStop(pollError) && !blockedAccount(pollError)) {
        try {
          await removeOwned(id, onDeleted, onRelease);
        } catch (error) {
          if (httpStop(error) || blockedAccount(error)) throw error;
          // Leave this id on disk for later, verified cleanup.
        }
      }
    }
  }

  async function cleanupOrphans(owned, onDeleted, onRelease) {
    const ids = new Set(owned.filter(validId));
    const removed = [];
    if (!ids.size) return removed;
    // Only a complete listing lets us release absent ids. Never count
    // releasing ownership of a user-edited chat as deleting that chat.
    const listed = await list({ tags: [TAG] });
    const present = new Set(listed.map(conversationId));
    // A list taken across an account change can look empty. Recheck the
    // remote identity before releasing a missing or visibly repurposed id.
    const releasing = [...ids].some(id => !present.has(id))
      || listed.some(c => ids.has(conversationId(c)) && changedConversation(c));
    if ((releasing && !await canDelete()) || !await sameContext() || !stillAllowed()) return removed;
    for (const id of ids) if (!present.has(id)) await onRelease?.(id, 'missing');
    for (const entry of listed) {
      const id = conversationId(entry);
      if (!ids.has(id)) continue;
      ids.delete(id);
      if (changedConversation(entry)) {
        await onRelease?.(id, 'ownership_changed');
        continue;
      }
      // A summary may omit tags or a title. Retain the id for a future
      // complete listing instead of deleting it or silently losing track.
      if (tagged(entry) && idle(entry) && await removeOwned(id, onDeleted, onRelease)) removed.push(id);
    }
    return removed;
  }
  return { invokeTrigger, listRunningConversations, cleanupOrphans };
}

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { safeWriteJsonSync, withFileLockSync } = require('./meter-storage');

const validScope = key => typeof key === 'string' && /^acct_[0-9a-f]{16}$/.test(key);
const BLOCK_MS = 6 * 60 * MINUTE;
const mask = key => '…' + key.slice(-4);
const keyFor = (scope, target) => [scope, target.poolKey, target.windowKey].join('/');
const retryFailure = 'reset_time_not_advanced_after_retries';

const validMap = value => value && typeof value === 'object' && !Array.isArray(value);
function validWindowKey(key) {
  const parts = key.split('/');
  return parts.length === 3 && validScope(parts[0]) && POOLS.includes(parts[1]) && ['weekly', '5h'].includes(parts[2]);
}

function validState(data) {
  if (data?.schemaVersion !== 1 || !validMap(data.windows) || !validMap(data.blocks)
      || !Array.isArray(data.orphans) || !Array.isArray(data.audit) || data.audit.length > 30) return false;
  const halt = reason => ['account_blocked', 'http_401', 'http_403', 'http_429'].includes(reason);
  const known = reason => halt(reason) || [retryFailure, 'verified', 'not_started', 'verification_cancelled',
    'no_eligible_model_in_pool', 'trigger_failed'].includes(reason);
  for (const [scope, block] of Object.entries(data.blocks)) {
    if (!validScope(scope) || !Number.isFinite(block?.untilMs) || !halt(block.reason)) return false;
  }
  for (const [key, entry] of Object.entries(data.windows)) {
    if (!validWindowKey(key) || !Number.isFinite(entry?.untilMs) || !Number.isInteger(entry.attempts)
        || entry.attempts < 0 || entry.untilMs < 0) return false;
    if (entry.reason === 'pending') {
      if (!validId(entry.nonce) || !Number.isFinite(entry.sentAtMs) || !Number.isFinite(entry.leaseUntilMs)) return false;
    } else if (!known(entry.reason)) return false;
  }
  const probeIdsValid = data.probeIds === undefined || (
    Array.isArray(data.probeIds) && data.probeIds.length <= MAX_PROBE_IDS
    && data.probeIds.every(p => p && typeof p === 'object' && !Array.isArray(p)
      && validId(p.id) && Number.isFinite(p.atMs) && Object.keys(p).length === 2)
  );
  return probeIdsValid
    && data.orphans.every(o => validId(o?.id) && validScope(o.scope) && Number.isFinite(o.atMs)
      && typeof o.key === 'string' && validWindowKey(o.key) && o.key.startsWith(o.scope + '/'))
    && data.audit.every(a => /^…[a-f0-9]{4}$/.test(a?.account) && Number.isFinite(a.atMs)
      && POOLS.includes(a.poolKey) && ['weekly', '5h'].includes(a.windowKey)
      && Number.isFinite(a.durationMs) && known(a.result) && typeof a.verified === 'boolean'
      && (a.modelId === null || (typeof a.modelId === 'string' && MODEL_ID.test(a.modelId)))
      && Object.keys(a).length === 8);
}

function recordProbeId(data, id, atMs) {
  if (!validId(id)) return;
  const list = Array.isArray(data.probeIds) ? data.probeIds : [];
  data.probeIds = [{ id, atMs }, ...list.filter(p => p?.id !== id)].slice(0, MAX_PROBE_IDS);
}

function forgetProbeId(data, id) {
  if (!Array.isArray(data.probeIds)) return;
  data.probeIds = data.probeIds.filter(p => p?.id !== id);
}

function readKnownProbeConversationIds(stateDir, options = {}) {
  const ids = new Set();
  if (!stateDir || typeof stateDir !== 'string') return ids;
  const fsImpl = options?.fs || fs;
  const file = path.join(stateDir, QUOTA_AUTOSTART_STATE_FILE);
  try {
    if (!fsImpl.existsSync(file)) return ids;
    const data = JSON.parse(fsImpl.readFileSync(file, 'utf8'));
    if (!data || typeof data !== 'object') return ids;
    for (const o of (Array.isArray(data.orphans) ? data.orphans : [])) {
      if (validId(o?.id)) ids.add(o.id.toLowerCase());
    }
    for (const p of (Array.isArray(data.probeIds) ? data.probeIds : [])) {
      if (validId(p?.id)) ids.add(p.id.toLowerCase());
    }
  } catch { /* Read-only analytics guard must never block history scans on state I/O errors. */ }
  return ids;
}

function createStateStore(stateDir) {
  const file = path.join(stateDir, QUOTA_AUTOSTART_STATE_FILE);
  function read() {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!validState(data)) throw Error('invalid_state');
      return data;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error; // Never discard a possibly active reservation.
      return { schemaVersion: 1, windows: {}, blocks: {}, orphans: [], audit: [], probeIds: [] };
    }
  }
  function change(fn) {
    fs.mkdirSync(stateDir, { recursive: true });
    return withFileLockSync(file, () => {
      const data = read();
      const result = fn(data);
      if (!safeWriteJsonSync(file, data).ok) throw Error('state_write_failed');
      return result;
    }, { timeoutMs: 250 });
  }
  return { read, change };
}

function waitReason(data, scope, target, now) {
  if (data.blocks[scope]?.untilMs > now) return 'account_blocked';
  const entry = data.windows[keyFor(scope, target)];
  if (entry?.leaseUntilMs > now) return 'in_flight';
  if (entry?.untilMs > now) return entry.reason === retryFailure ? 'circuit_open' : 'cooldown';
  // A 7D probe also starts 5H. A partially updated server response must
  // not cause an immediate second charge for the same pool.
  if (target.windowKey === '5h') {
    const weekly = data.windows[keyFor(scope, { ...target, windowKey: 'weekly' })];
    if (weekly?.sentAtMs && weekly.untilMs > now) return 'cooldown';
  }
  return '';
}

function appendAudit(data, scope, target, modelId, atMs, now, result, verified) {
  data.audit.unshift({
    atMs, account: mask(scope), poolKey: target.poolKey, windowKey: target.windowKey,
    modelId, durationMs: Math.max(0, now - atMs), result, verified
  });
  data.audit.length = Math.min(30, data.audit.length);
}

function httpStop(error) {
  const status = Number(error?.status || error?.statusCode || error?.response?.status
    || /^HTTP (401|403|429)\b/.exec(String(error?.message || ''))?.[1]);
  return [401, 403, 429].includes(status) ? 'http_' + status : '';
}

function createQuotaAutoStartScheduler({
  intervalMs = MINUTE,
  onTick,
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval
} = {}) {
  const safeIntervalMs = Number.isFinite(Number(intervalMs)) && Number(intervalMs) >= 10
    ? Math.round(Number(intervalMs))
    : MINUTE;
  let timer = null;
  let disposed = false;
  let inFlight = false;
  let activeRun = null;

  async function runTick() {
    if (disposed || inFlight || typeof onTick !== 'function') {
      return { skipped: disposed ? 'disposed' : 'in_flight' };
    }
    inFlight = true;
    activeRun = (async () => {
      try {
        return await onTick();
      } catch (err) {
        return { ok: false, error: err?.message || String(err) };
      } finally {
        inFlight = false;
        activeRun = null;
      }
    })();
    return activeRun;
  }

  function start() {
    if (disposed || timer) return false;
    timer = setIntervalFn(() => {
      runTick();
    }, safeIntervalMs);
    if (timer && typeof timer.unref === 'function') timer.unref();
    return true;
  }

  function stop() {
    if (!timer) return false;
    clearIntervalFn(timer);
    timer = null;
    return true;
  }

  function dispose() {
    disposed = true;
    stop();
  }

  return {
    start,
    stop,
    dispose,
    runTick,
    isRunning: () => Boolean(timer),
    isInFlight: () => inFlight
  };
}

function createQuotaAutoStartController({
  stateDir, loadConfig, fetchQuota, listRunningConversations, invokeTrigger, cleanupOrphans,
  nowFn = Date.now, delay = sleep, verifyAfterMs = 15000, resolveAccount, isGenerating, prepareTrigger, contextOk
}) {
  const store = createStateStore(stateDir);
  const running = new Set();
  const activeScopes = new Set();
  const activeTimers = new Set();
  const useManagedSleep = delay === sleep;
  const config = () => normalizeQuotaAutoStartConfig(loadConfig());
  const eligible = (cfg, target) => cfg.weeklyEnabled && cfg.enabledPools.includes(target.poolKey)
    && (target.windowKey === 'weekly' || cfg.fiveHourEnabled);
  let stopped = false;
  let scheduler = null;

  function waitWithDispose(ms) {
    if (!useManagedSleep) return delay(ms);
    if (stopped) return Promise.resolve();
    return new Promise((resolve) => {
      const entry = { timer: null, resolve };
      entry.timer = setTimeout(() => {
        activeTimers.delete(entry);
        resolve();
      }, ms);
      if (typeof entry.timer.unref === 'function') entry.timer.unref();
      activeTimers.add(entry);
    });
  }

  function stopScheduler() {
    if (!scheduler) return false;
    scheduler.dispose();
    scheduler = null;
    return true;
  }

  function startScheduler(onTick, intervalMs = MINUTE) {
    if (stopped || typeof onTick !== 'function') return false;
    stopScheduler();
    scheduler = createQuotaAutoStartScheduler({ intervalMs, onTick });
    return scheduler.start();
  }

  function getStatus(scope = null, { includeHistory = false } = {}) {
    if (scope !== null && !validScope(scope)) return { ok: false, reason: 'invalid_scope' };
    try {
      const data = store.read();
      const now = nowFn();
      const cfg = config();
      const history = !scope || includeHistory;
      // A suffix is safe to display but not unique. Match full keys while
      // still inside the host, then redact the rows that leave this process.
      const cooldowns = [], matching = [];
      function addCooldown(entryScope, row) {
        if (history || entryScope === scope) cooldowns.push(row);
        if (scope && entryScope === scope) matching.push(row);
      }
      for (const [key, entry] of Object.entries(data.windows)) {
        if (!(entry.untilMs > now)) continue;
        const [entryScope, poolKey, windowKey] = key.split('/');
        addCooldown(entryScope, {
          account: mask(entryScope), poolKey, windowKey, untilMs: entry.untilMs, reason: entry.reason,
          ...(Number.isFinite(entry.leaseUntilMs) ? { leaseUntilMs: entry.leaseUntilMs } : {})
        });
      }
      for (const [entryScope, block] of Object.entries(data.blocks)) {
        if (block.untilMs > now) addCooldown(entryScope, { account: mask(entryScope), untilMs: block.untilMs, reason: block.reason });
      }
      // Historical audit entries only store masks and cannot identify an account.
      const audit = history ? data.audit.slice(0, 30) : [];
      const pending = scope ? data.orphans.filter(o => o.scope === scope).length : data.orphans.length;
      const summary = summarizeQuotaAutoStartStatus(
        { config: cfg, cooldowns: scope ? matching : cooldowns, audit: scope ? [] : audit, pendingCleanup: pending },
        { nowMs: now }
      );
      return { ok: true, config: cfg, audit, cooldowns, pendingCleanup: history ? data.orphans.length : pending,
        summary, scoped: Boolean(scope && !includeHistory) };
    } catch { return { ok: false, reason: 'state_unavailable', cooldowns: [], audit: [], summary: null }; }
  }

  function select(snap, opts, target) {
    return selectMinimalModelForPool(opts.clientModelConfigs || snap.clientModelConfigs, target.poolKey, opts.planStatus || snap.planStatus, snap.isExternal);
  }

  async function dryRunCheck(snapshot, opts = {}) {
    const cfg = config();
    const skipped = quotaAutoStartBlock(cfg);
    if (skipped) return { ok: true, skipped, targets: [] };
    const snap = snapshot || await fetchQuota({ dryRun: true });
    const now = nowFn();
    if (!validScope(snap?.accountScopeKey) || !isCurrent(snap, now)) {
      return { ok: false, skipped: 'snapshot_unavailable', targets: [] };
    }
    const data = store.read();
    const targets = detectUnstartedQuotaTargets(snap, cfg, now).map(target => {
      const model = select(snap, opts, target);
      const skipped = waitReason(data, snap.accountScopeKey, target, now)
        || (!model && 'no_eligible_model_in_pool');
      return { ...target, modelId: model?.modelId || null, ...(skipped ? { skipped } : {}) };
    });
    return { ok: true, targets };
  }

  function canDispatch(snap, target, cfg) {
    return !stopped && eligible(cfg, target) && cfg.channel === 'conversation_ls'
      && isCurrent(snap, nowFn()) && (!contextOk || contextOk());
  }

  function reserve(scope, target, snap) {
    return store.change(data => {
      const cfg = config();
      if (!canDispatch(snap, target, cfg)) return { skipped: 'context_changed' };
      const atMs = nowFn();
      const skip = waitReason(data, scope, target, atMs);
      if (skip) return { skipped: skip };
      const key = keyFor(scope, target);
      const prev = data.windows[key];
      const exhausted = prev?.reason === retryFailure || prev?.attempts >= cfg.maxAttemptsPerCycle;
      const attempts = (exhausted ? 0 : prev?.attempts || 0) + 1;
      // Persist the worst case before dispatch. A crash after the last
      // charge must not turn a six-hour stop into a short cooldown.
      const stopFor = attempts >= cfg.maxAttemptsPerCycle ? BLOCK_MS : cfg.cooldownMinutes * MINUTE;
      const reservation = {
        nonce: randomUUID(), attempts, sentAtMs: atMs, leaseUntilMs: atMs + 2 * MINUTE,
        untilMs: atMs + stopFor, reason: 'pending'
      };
      data.windows[key] = reservation;
      return { ...reservation, cfg, prev };
    });
  }

  // Settings use a different lock. Consent or retry limits may have changed
  // even while waiting for the state lock or flushing the reservation.
  function confirmReservation(key, scope, target, snap, claim) {
    try {
      const data = store.read();
      if (data.windows[key]?.nonce !== claim.nonce) return false;
      const cfg = config();
      if (!(data.blocks[scope]?.untilMs > nowFn()) && canDispatch(snap, target, cfg)
          && cfg.cooldownMinutes === claim.cfg.cooldownMinutes
          && cfg.maxAttemptsPerCycle === claim.cfg.maxAttemptsPerCycle) return true;
    } catch { /* No dispatch on an unreadable state or settings file. */ }
    store.change(data => {
      if (data.windows[key]?.nonce !== claim.nonce) return;
      if (claim.prev) data.windows[key] = claim.prev;
      else delete data.windows[key];
    });
    return false;
  }

  function finish(scope, target, model, claim, cfg, result, verified) {
    const now = nowFn();
    return store.change(data => {
      const entry = data.windows[keyFor(scope, target)];
      if (entry?.nonce !== claim.nonce) return { skipped: 'reservation_changed' };
      const halt = result.startsWith('http_') || result === 'account_blocked';
      if (halt) data.blocks[scope] = { untilMs: now + BLOCK_MS, reason: result };
      if (verified) {
        entry.attempts = 0;
        entry.untilMs = claim.sentAtMs + cfg.cooldownMinutes * MINUTE;
      }
      if (!verified && (halt || entry.attempts >= cfg.maxAttemptsPerCycle)) {
        entry.untilMs = now + BLOCK_MS;
        if (!halt) result = retryFailure;
      }
      delete entry.leaseUntilMs;
      delete entry.nonce;
      entry.reason = result;
      appendAudit(data, scope, target, model.modelId, claim.sentAtMs, now, result, verified);
      return { ...target, result, verified };
    });
  }

  async function accountOk(scope) {
    if (!resolveAccount) return true;
    const active = await resolveAccount();
    return active?.accountScopeKey === scope && !blockedAccount(active);
  }

  async function attempt(snap, opts, target, cfg, cycle) {
    const scope = snap.accountScopeKey;
    const key = keyFor(scope, target);
    if (running.has(key)) return { skipped: 'in_flight' };
    running.add(key);
    try {
      const wait = waitReason(store.read(), scope, target, nowFn());
      if (wait) return { skipped: wait };
      if (cfg.channel !== 'conversation_ls') return { skipped: 'channel_unverified' };
      const model = select(snap, opts, target);
      if (!model) {
        const reason = 'no_eligible_model_in_pool';
        store.change(data => {
          const at = nowFn();
          if (waitReason(data, scope, target, at)) return;
          data.windows[key] = { untilMs: at + cfg.cooldownMinutes * MINUTE, attempts: data.windows[key]?.attempts || 0, reason };
          appendAudit(data, scope, target, null, at, at, reason, false);
        });
        return { skipped: reason };
      }
      const list = opts.listRunningConversations || listRunningConversations;
      const send = opts.invokeTrigger || invokeTrigger;
      if (!list || !send || !fetchQuota) return { skipped: 'channel_unavailable' };
      if (await isGenerating?.() || opts.isGenerating === true) return { skipped: 'user_busy' };
      if (!await accountOk(scope)) return { skipped: 'account_unavailable' };
      const active = await list();
      if (!Array.isArray(active)) return { skipped: active === true ? 'user_busy' : 'activity_unknown' };
      if (active.some(c => !idle(c)) || await isGenerating?.()) return { skipped: 'user_busy' };
      if (!await accountOk(scope) || (prepareTrigger && !await prepareTrigger(target, model))) {
        return { skipped: 'context_changed' };
      }
      if (!canDispatch(snap, target, config())) return { skipped: 'context_changed' };
      const claim = reserve(scope, target, snap);
      if (claim.skipped) return claim;
      if (!confirmReservation(key, scope, target, snap, claim)) return { skipped: 'context_changed' };
      // Never hold a lock across a host request or await between the final
      // consent check and dispatch.
      const current = claim.cfg;
      cycle.latest = null;
      try {
        const forgetOrphan = (id, releaseReason = '') => store.change(data => {
          data.orphans = data.orphans.filter(item => item.scope !== scope || item.id !== id);
          // Only release accounting isolation when the user explicitly adopts/renames the chat.
          if (releaseReason === 'ownership_changed') forgetProbeId(data, id);
        });
        const sent = await send({
          ...target, modelId: model.modelId, thinkingHint: model.thinkingHint,
          onCreated: id => store.change(data => {
            if (!validId(id)) throw Error('invalid_probe_id');
            const atMs = nowFn();
            data.orphans.push({ scope, id, key, atMs });
            recordProbeId(data, id, atMs);
          }),
          onDeleted: id => forgetOrphan(id, 'deleted'),
          onRelease: (id, releaseReason) => forgetOrphan(id, releaseReason || 'ownership_changed')
        });
        if (httpStop(sent) || sent?.ok === false) throw sent;
        await waitWithDispose(verifyAfterMs);
        if (stopped || !eligible(config(), target) || !await accountOk(scope)) {
          return finish(scope, target, model, claim, current, 'verification_cancelled', false);
        }
        const refreshed = await fetchQuota({ accountScopeKey: scope, target, verify: true });
        if (httpStop(refreshed) || blockedAccount(refreshed)) throw refreshed;
        const refreshedPool = refreshed?.pools?.[target.poolKey];
        if (refreshed?.accountScopeKey === scope && isCurrent(refreshed, nowFn())
            && refreshed.fetchedAtMs >= claim.sentAtMs) cycle.latest = refreshed;
        const verified = Boolean(cycle.latest && trusted(refreshedPool)
          && isBucketActive(refreshedPool.buckets?.[target.windowKey], nowFn()));
        return finish(scope, target, model, claim, current, verified ? 'verified' : 'not_started', verified);
      } catch (error) {
        const reason = httpStop(error) || (blockedAccount(error) ? 'account_blocked' : 'trigger_failed');
        return finish(scope, target, model, claim, current, reason, false);
      }
    } finally { running.delete(key); }
  }

  function blockAccount(scope, reason) {
    if (!validScope(scope)) return;
    store.change(data => { data.blocks[scope] = { untilMs: nowFn() + BLOCK_MS, reason }; });
  }

  async function evaluateAndTrigger(snapshot, opts = {}) {
    const cfg = config();
    if (!cfg.weeklyEnabled || stopped) return { skipped: 'weekly_disabled' };
    const scope = snapshot?.accountScopeKey;
    if (!validScope(scope)) return { skipped: 'invalid_scope' };
    if (activeScopes.has(scope)) return { ok: true, skipped: 'in_flight', results: [] };
    activeScopes.add(scope);
    try {
      const blocked = httpStop(snapshot) || (blockedAccount(snapshot) || blockedAccount(opts.account)
        || blockedAccount(snapshot.account) ? 'account_blocked' : '');
      if (blocked) {
        blockAccount(scope, blocked);
        return { skipped: blocked };
      }
      const results = [];
      const cycle = { latest: snapshot };
      for (const target of detectUnstartedQuotaTargets(snapshot, cfg, nowFn())) {
        // Verification supersedes the initial frame, including other pools.
        // Do not continue on an uncertain dispatch or a missing refresh.
        if (!cycle.latest) break;
        const fresh = detectUnstartedQuotaTargets(cycle.latest, config(), nowFn());
        if (!fresh.some(t => t.poolKey === target.poolKey && t.windowKey === target.windowKey)) continue;
        const outcome = await attempt(cycle.latest, cycle.latest === snapshot ? opts : {}, target, cfg, cycle);
        results.push({ ...target, ...outcome });
        if (outcome.result?.startsWith('http_') || outcome.result === 'account_blocked') break;
      }
      return { ok: true, results };
    } catch (error) {
      const reason = httpStop(error) || (blockedAccount(error) ? 'account_blocked' : '');
      if (reason) { try { blockAccount(scope, reason); } catch {} }
      return { ok: false, skipped: reason || 'preflight_failed' };
    } finally {
      activeScopes.delete(scope);
    }
  }

  // A manual reset is not consent to override account blocks, in-flight
  // reservations or the retry cap. Never clear another account's cooldown.
  function clearCooldown(scope) {
    if (!validScope(scope)) return { ok: false, reason: 'invalid_scope' };
    try {
      store.change(data => {
        for (const [key, entry] of Object.entries(data.windows)) {
          if (!key.startsWith(scope + '/') || entry.reason === 'pending' || entry.reason === retryFailure) continue;
          entry.untilMs = 0;
        }
      });
      return getStatus(scope, { includeHistory: true });
    } catch { return { ok: false, reason: 'state_unavailable' }; }
  }

  async function cleanupOrphanProbeConversations(scope, cleanup = cleanupOrphans) {
    if (stopped || !config().weeklyEnabled || !validScope(scope) || !cleanup) return { removed: 0 };
    const guard = 'cleanup/' + scope;
    if (running.has(guard)) return { removed: 0 };
    running.add(guard);
    const removed = new Set();
    try {
      const data = store.read();
      const now = nowFn();
      const owned = data.orphans.filter(o => o.scope === scope && validId(o.id) && !(data.windows[o.key]?.leaseUntilMs > now));
      if (!owned.length || data.blocks[scope]?.untilMs > now || !await accountOk(scope)) return { removed: 0 };
      const ids = owned.map(o => o.id);
      // A later deletion can fail. Commit each acknowledgment immediately.
      const release = (id, releaseReason = '') => {
        if (!ids.includes(id) || removed.has(id)) return;
        store.change(s => {
          s.orphans = s.orphans.filter(o => o.scope !== scope || o.id !== id);
          if (releaseReason === 'ownership_changed') forgetProbeId(s, id);
        });
      };
      const acknowledge = id => {
        if (!ids.includes(id) || removed.has(id)) return;
        release(id, 'deleted');
        removed.add(id);
      };
      for (const id of await cleanup(ids, acknowledge, release)) acknowledge(id);
      return { removed: removed.size };
    } catch (error) {
      const reason = httpStop(error) || (blockedAccount(error) ? 'account_blocked' : '');
      if (reason) { try { blockAccount(scope, reason); } catch {} }
      return { removed: removed.size, skipped: reason || 'cleanup_failed' };
    } finally { running.delete(guard); }
  }

  return {
    evaluateAndTrigger, dryRunCheck, getStatus, clearCooldown, blockAccount, cleanupOrphanProbeConversations,
    startScheduler, stopScheduler,
    isBlocked: scope => store.read().blocks[scope]?.untilMs > nowFn(),
    dispose() {
      stopped = true;
      stopScheduler();
      for (const entry of [...activeTimers]) {
        clearTimeout(entry.timer);
        activeTimers.delete(entry);
        try { entry.resolve(); } catch { }
      }
    }
  };
}
