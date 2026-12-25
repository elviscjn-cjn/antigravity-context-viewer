'use strict';

const fs = require('node:fs');
const { normalizePredictionGeneration } = require('./meter-core');
const path = require('node:path');
const crypto = require('node:crypto');
const {
  isLoopbackHost,
  isIpLiteralHost,
  isDirectLocalOrPrivateHost
} = require('./custom-models');

const {
  CLOUDCODE_DAILY_URL,
  CLOUDCODE_PROD_URL,
  fetchJsonWithProxy,
  getSharedAccountsManager,
  normalizeEmail,
  refreshOAuthAccessToken
} = require('./meter-accounts');

const VALID_PREDICT_BACKENDS = Object.freeze(['host_account', 'external_models', 'custom_endpoint', 'local_only']);
const DEFAULT_EXTERNAL_TIMEOUT_MS = 5000;
const LIGHTWEIGHT_MODEL_RE = /(?:flash|mini|deepseek-chat|deepseek-v4-flash|haiku|turbo|nano|lite|fast|glm-4-flash|qwen[^\s]*turbo|1\.5b|3b|7b|8b)/i;
const STANDARD_MODEL_RE = /(?:sonnet|gpt-4o|deepseek-v|gemini)/i;
const HEAVY_MODEL_RE = /(?:reasoner|\br1\b|opus|\bpro\b)/i;

const DEFAULT_MAX_USER_CHARS = 800;
const DEFAULT_MAX_ASSISTANT_CHARS = 1500;
const DEFAULT_ASSISTANT_TAIL_CHARS = 500;
const DEFAULT_MAX_HISTORY_TURNS = 6;
const DEFAULT_TIMEOUT_MS = 6000;
const CLOUDCODE_COOLDOWN_MS = 15 * 60 * 1000;
let cloudCodeCooldownUntil = 0;
const DEFAULT_PREDICTION_MODEL = 'gemini-3-flash';
const DEFAULT_CACHE_MAX_ENTRIES = 64;
const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1000;

const predictionLruCache = new Map();
const inFlightPredictionMap = new Map();
let predictionCacheHits = 0;
let predictionSingleFlightHits = 0;

function computeNextPromptContextHash(ctx, requestedMode = 'enhanced', inlinePrompts = null) {
  const payload = requestedMode === 'inline'
    ? {
        m: 'inline',
        p: inlinePrompts?.draftPrefix || '',
        u: inlinePrompts?.userPrompt || ''
      }
    : {
        m: requestedMode === 'baseline' ? 'baseline' : 'enhanced',
        u: ctx?.lastUserText || '',
        a: ctx?.lastAssistantText || '',
        g: Array.isArray(ctx?.recentGoals) ? ctx.recentGoals : [],
        o: Array.isArray(ctx?.olderTurns) ? ctx.olderTurns : [],
        t: ctx?.lastToolSummary || '',
        v: ctx?.verificationEvidence || '',
        c: ctx?.taskChecklist || null,
        p: Array.isArray(ctx?.preferences) ? ctx.preferences : []
      };
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 32);
}

function hashShortFingerprint(rawValue) {
  return crypto.createHash('sha256').update(String(rawValue || '')).digest('hex').slice(0, 12);
}

function resolveExplicitAccountIdentity(options = {}) {
  const candidates = [
    options.activeAccountKey,
    options.accountScopeKey,
    options.accountKey,
    options.activeAccountEmail,
    options.accountEmail,
    options.email
  ];
  for (const raw of candidates) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    return trimmed.includes('@') ? normalizeEmail(trimmed) : trimmed.toLowerCase();
  }
  return '';
}

function resolveStoreAccountIdentity(options = {}) {
  const explicit = resolveExplicitAccountIdentity(options);
  if (explicit) return explicit;
  try {
    const mgr = options.accountsManager || getSharedAccountsManager(options.managerOpts || {});
    const ov = mgr?.getOverviewState?.() || {};
    const store = mgr?.loadStore?.() || { accounts: {} };
    const activeEmail = normalizeEmail(ov.activeAccountEmail || store.activeAccountEmail || '');
    const activeScope = String(ov.activeAccountScopeKey || '').trim().toLowerCase();
    const rec = activeEmail ? store.accounts?.[activeEmail] : null;
    const recScope = String(rec?.accountScopeKey || rec?.accountId || '').trim().toLowerCase();
    const recProject = String(rec?.projectId || '').trim().toLowerCase();
    const parts = [];
    if (activeScope) parts.push(activeScope);
    if (activeEmail && !parts.includes(activeEmail)) parts.push(activeEmail);
    if (recScope && !parts.includes(recScope)) parts.push(recScope);
    if (recProject) parts.push(`p:${recProject}`);
    return parts.join('|');
  } catch {
    return '';
  }
}

function buildNextPromptAuthFingerprint(backend, options = {}, resolvedExt = null) {
  const strictIsolation = options.predictStrictIsolation !== false;
  const fallbackAllowed = options.allowGetModelResponseFallback === true;
  const directAllowed = isDirectGoogleApiAllowedForNextPrompt(options);
  const tokenStr = typeof options.accessToken === 'string' ? options.accessToken.trim() : '';
  const explicitAccount = resolveExplicitAccountIdentity(options);
  let accessTokenFp = 'store:anonymous';
  if (tokenStr) {
    accessTokenFp = explicitAccount
      ? `${hashShortFingerprint(tokenStr)}:${hashShortFingerprint(explicitAccount)}`
      : hashShortFingerprint(tokenStr);
  } else if (backend === 'host_account' || !strictIsolation || explicitAccount || options.managerOpts || options.accountsManager) {
    const storeIdentity = resolveStoreAccountIdentity(options);
    accessTokenFp = storeIdentity ? `store:${hashShortFingerprint(storeIdentity)}` : 'store:anonymous';
  }
  const projectIdFp = String(options.projectId || '').trim().toLowerCase();
  const baseUrlFp = String(options.baseUrl || '').trim().toLowerCase();
  let extApiKey = '';
  let extProto = '';
  if (backend === 'external_models') {
    extApiKey = typeof resolvedExt?.candidate?.apiKey === 'string' ? resolvedExt.candidate.apiKey.trim() : '';
    extProto = String(resolvedExt?.candidate?.protocol || '').trim().toLowerCase();
  } else if (backend === 'custom_endpoint') {
    extApiKey = typeof options.predictCustomApiKey === 'string' ? options.predictCustomApiKey.trim() : '';
  }
  const extKeyFp = extApiKey ? hashShortFingerprint(extApiKey) : 'nokey';
  const genMode = typeof options.generateFn === 'function' ? 'genfn' : 'net';
  const strictTag = strictIsolation ? 'strict' : 'fallback';
  const authFingerprint = crypto
    .createHash('sha256')
    .update(JSON.stringify({
      strictTag,
      fallbackAllowed,
      directAllowed,
      accessTokenFp,
      projectIdFp,
      baseUrlFp,
      extKeyFp,
      extProto,
      genMode
    }))
    .digest('hex')
    .slice(0, 16);
  return { strictTag, authFingerprint };
}

function buildNextPromptCacheKey(ctx, requestedMode = 'enhanced', options = {}, inlinePrompts = null) {
  const backend = VALID_PREDICT_BACKENDS.includes(options.predictBackend)
    ? options.predictBackend
    : 'host_account';
  let modelDim = String(options.model || DEFAULT_PREDICTION_MODEL).trim().toLowerCase();
  let resolvedExt = null;
  if (backend === 'external_models') {
    resolvedExt = resolveExternalModelProviderCandidate(options);
    if (resolvedExt.ok && resolvedExt.candidate) {
      modelDim = `ext:${resolvedExt.candidate.providerId}|${resolvedExt.candidate.url}|${resolvedExt.candidate.model}`.toLowerCase();
    } else {
      modelDim = `ext:${String(options.predictExternalModel || 'auto').trim().toLowerCase()}|unconfigured`;
    }
  } else if (backend === 'custom_endpoint') {
    modelDim = `custom:${String(options.predictCustomBaseUrl || '').trim().toLowerCase()}|${String(options.predictCustomModel || '').trim().toLowerCase()}`;
  }
  if (backend === 'custom_endpoint') {
    const generation = normalizePredictionGeneration(options);
    modelDim += '|' + (requestedMode === 'inline' ? generation.predictInlineMaxTokens : generation.predictMaxTokens)
      + '|' + generation.predictReasoningEffort;
  }
  const lang = String(
    (requestedMode === 'inline' ? inlinePrompts?.language : ctx?.language)
    || options.language
    || 'en'
  ).trim().toLowerCase();
  const contextHash = computeNextPromptContextHash(ctx, requestedMode, inlinePrompts);
  const { strictTag, authFingerprint } = buildNextPromptAuthFingerprint(backend, options, resolvedExt);
  return `${requestedMode}|${backend}|${strictTag}|${authFingerprint}|${contextHash}|${modelDim}|${lang}`;
}

function readNextPromptLru(cacheKey, nowMs = Date.now()) {
  const entry = predictionLruCache.get(cacheKey);
  if (!entry) return null;
  if (entry.expiresAt <= nowMs) {
    predictionLruCache.delete(cacheKey);
    return null;
  }
  predictionLruCache.delete(cacheKey);
  predictionLruCache.set(cacheKey, entry);
  return entry.result;
}

function writeNextPromptLru(cacheKey, result, opts = {}) {
  if (!cacheKey || !result || result.ok !== true) return;
  if (result.cloudCodeError || result.externalError) return;
  const maxEntries = Number.isFinite(Number(opts.cacheMaxEntries)) && Number(opts.cacheMaxEntries) > 0
    ? Math.floor(Number(opts.cacheMaxEntries))
    : DEFAULT_CACHE_MAX_ENTRIES;
  const ttlMs = Number.isFinite(Number(opts.cacheTtlMs)) && Number(opts.cacheTtlMs) > 0
    ? Number(opts.cacheTtlMs)
    : DEFAULT_CACHE_TTL_MS;
  const nowMs = Number.isFinite(Number(opts.nowMs)) ? Number(opts.nowMs) : Date.now();
  if (predictionLruCache.has(cacheKey)) predictionLruCache.delete(cacheKey);
  predictionLruCache.set(cacheKey, {
    result: { ...result },
    expiresAt: nowMs + ttlMs
  });
  while (predictionLruCache.size > maxEntries) {
    const oldestKey = predictionLruCache.keys().next().value;
    if (oldestKey === undefined) break;
    predictionLruCache.delete(oldestKey);
  }
}

function resetNextPromptCacheForTest() {
  predictionLruCache.clear();
  inFlightPredictionMap.clear();
  predictionCacheHits = 0;
  predictionSingleFlightHits = 0;
}

function getNextPromptCacheStats() {
  return {
    size: predictionLruCache.size,
    inFlight: inFlightPredictionMap.size,
    cacheHits: predictionCacheHits,
    singleFlightHits: predictionSingleFlightHits
  };
}

const ABSTENTION_RE = /^(?:no_suggestion|none|n\/a|null|empty|skip|\(none\)|无建议|留空)$/i;
const GENERIC_FILLER_RE = /^(?:继续|继续吧|请继续|好的|好|行|收到|谢谢|感谢|明白|ok|okay|continue|go ahead|proceed|thanks|thank you|looks good|sounds good|yes|no|done)\s*[。.!！?？]*$/i;
const INLINE_REASONING_RE = /<(think|thought)(?:\s[^>]*)?>[\s\S]*?<\/\1\s*>/gi;
const INLINE_UNCLOSED_REASONING_RE = /^\s*<(?:think|thought)(?:\s[^>]*)?>[\s\S]*$/i;
const INLINE_META_PREFIX_RE = /^(?:(?:inline\s+)?continuation|suffix|completion|suggestion|next|续写(?:结果|建议)?|补全)\s*[:：-]\s*/i;
const INLINE_REFUSAL_RE = /^(?:i\s+(?:cannot|can't|am\s+unable)|as\s+an\s+ai|sorry,?\s+i\b|no_suggestion|none|n\/a|null|抱歉|对不起|无法(?:预测|续写|生成)|无建议|留空)/i;
const ASSISTANT_PERSONA_LEAK_RE = /^(?:其实你在|其实当时|其实这(?:是|个)|我已经(?:帮你|为你|把|将)|我已(?:帮你|为你|把|将|完成|修复|处理|更新)|不用担心|别担心|放心吧|抱歉[，,\s]*我|对不起[，,\s]*我|作为\s*(?:AI|助手|语言模型)|根据你(?:提供|刚才)的|I(?:'ve| have) already\b|Here(?:'s| is) (?:why|what|how) I\b|Don't worry,\s*I\b|Sorry,\s*I\b|As an AI\b)/i;

function redactPredictionText(rawText) {
  if (typeof rawText !== 'string' || !rawText) return '';
  return rawText
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]{12,}/gi, 'Bearer [REDACTED]')
    .replace(/\b(?:ya29\.[A-Za-z0-9_-]{16,}|AIza[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{16,}|xox[baprs]-[A-Za-z0-9-]{12,}|1\/\/[A-Za-z0-9_-]{16,})\b/g, '[REDACTED_SECRET]')
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[REDACTED_EMAIL]')
    .replace(/\r\n/g, '\n')
    .trim();
}

function truncateKeepHeadAndTail(text, maxChars, tailChars = 400) {
  const clean = redactPredictionText(text);
  if (!clean || clean.length <= maxChars) return clean;
  const safeTail = Math.max(80, Math.min(tailChars, Math.floor(maxChars * 0.48)));
  const headChars = Math.max(40, maxChars - safeTail - 16);
  return `${clean.slice(0, headChars).trimEnd()}\n…[中间省略]…\n${clean.slice(-safeTail).trimStart()}`;
}

function truncateKeepTail(text, maxChars) {
  const clean = redactPredictionText(text);
  if (!clean || clean.length <= maxChars) return clean;
  return `…${clean.slice(-maxChars).trimStart()}`;
}

function parseTaskChecklist(markdown) {
  const pending = [];
  const inProgress = [];
  const completed = [];
  if (typeof markdown !== 'string' || !markdown.trim()) {
    return { pending, inProgress, completed };
  }
  const lines = markdown.split(/\r?\n/);
  for (const line of lines) {
    const m = line.match(/^\s*[-*]\s*\[( |x|X|\/)\]\s+(.+?)\s*$/);
    if (!m) continue;
    const mark = m[1].toLowerCase();
    const text = redactPredictionText(m[2]).slice(0, 140);
    if (!text) continue;
    if (mark === 'x') completed.push(text);
    else if (mark === '/') inProgress.push(text);
    else pending.push(text);
  }
  return { pending, inProgress, completed };
}

function readTaskChecklistForSession(cascadeId, opts = {}) {
  const fsImpl = opts.fs || fs;
  const rawId = String(cascadeId || '').trim();
  if (!rawId || !/^[A-Za-z0-9_-]{4,128}$/.test(rawId)) return { pending: [], inProgress: [], completed: [] };

  const candidates = [];
  if (opts.taskFilePath) candidates.push(opts.taskFilePath);
  if (opts.agDir) candidates.push(path.join(opts.agDir, 'brain', rawId, 'task.md'));
  for (const rootDir of (Array.isArray(opts.rootDirs) ? opts.rootDirs : [])) {
    if (rootDir) candidates.push(path.join(rootDir, 'brain', rawId, 'task.md'));
  }
  if (!candidates.length) {
    try {
      const { getAppDataDir } = require('./asar-engine');
      const homeGemini = path.join(require('node:os').homedir(), '.gemini', 'antigravity');
      candidates.push(path.join(homeGemini, 'brain', rawId, 'task.md'));
      const appDir = getAppDataDir();
      if (appDir) candidates.push(path.join(appDir, 'Antigravity', 'brain', rawId, 'task.md'));
    } catch { }
  }

  for (const p of candidates) {
    try {
      if (p && fsImpl.existsSync(p)) {
        const md = fsImpl.readFileSync(p, 'utf8');
        return parseTaskChecklist(md);
      }
    } catch { }
  }
  return { pending: [], inProgress: [], completed: [] };
}

function detectDominantLanguage(text) {
  const clean = String(text || '');
  if (!clean) return 'en';
  const cjk = (clean.match(/[\u4e00-\u9fff]/g) || []).length;
  const asciiWords = (clean.match(/[a-zA-Z]{2,}/g) || []).length;
  if (cjk >= 4 || (cjk > 0 && cjk >= asciiWords)) {
    if (/[請這與體檢視頁設定執行測試確]/u.test(clean) && !/[请这与体查看页设置执行测试确]/u.test(clean)) {
      return 'zh-TW';
    }
    return 'zh-CN';
  }
  return 'en';
}

function normalizeCortexStepType(step) {
  if (!step || typeof step !== 'object') return '';
  let raw = String(step.type || '').trim().toUpperCase();
  if (raw.startsWith('CORTEX_STEP_TYPE_')) {
    raw = raw.slice('CORTEX_STEP_TYPE_'.length);
  }
  if (!raw) {
    const oneofCase = String(step.step?.case || '').trim();
    if (oneofCase === 'userInput' || step.userInput) return 'USER_INPUT';
    if (oneofCase === 'plannerResponse' || step.plannerResponse) return 'PLANNER_RESPONSE';
    if (oneofCase === 'toolResult') return 'TOOL_RESULT';
    if (oneofCase === 'toolCall' || step.toolCall) return 'TOOL_CALL';
    if (oneofCase === 'errorMessage' || step.errorMessage) return 'ERROR_MESSAGE';
  }
  return raw;
}

function normalizeCortexStepStatus(step) {
  let raw = String(step?.status || step?.metadata?.status || '').trim().toUpperCase();
  if (raw.startsWith('CORTEX_STEP_STATUS_')) {
    raw = raw.slice('CORTEX_STEP_STATUS_'.length);
  }
  if (raw === 'RUNNING' || raw === 'GENERATING' || raw === 'STREAMING' || raw === 'PENDING' || raw === 'WAITING' || raw === 'IN_PROGRESS') {
    return 'streaming';
  }
  if (raw === 'ERROR' || raw === 'FAILED' || raw === 'CANCELED' || raw === 'CANCELLED' || raw === 'ABORTED' || Boolean(step?.error)) {
    return 'error';
  }
  return 'completed';
}

function isBackgroundNotificationStep(step) {
  const sources = [step?.source, step?.userInput?.source];
  for (const src of sources) {
    let raw = String(src || '').trim().toUpperCase();
    if (raw.startsWith('CORTEX_STEP_SOURCE_')) {
      raw = raw.slice('CORTEX_STEP_SOURCE_'.length);
    }
    if (raw === 'BACKGROUND_NOTIFICATION') return true;
  }
  return false;
}

function collectStructuredStepTexts(value, out, depth = 0) {
  if (value === null || value === undefined || depth > 8) return;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed) out.push(trimmed);
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      collectStructuredStepTexts(value[i], out, depth + 1);
    }
    return;
  }
  if (typeof value !== 'object') return;
  const kind = String(value.type || value.kind || '').trim().toLowerCase();
  if (value.thought === true || kind === 'thinking' || kind === 'thought' || kind === 'reasoning') return;
  if (kind === 'tool_use' || kind === 'tool_call' || kind === 'function_call' || value.functionCall) return;
  if (value.item && typeof value.item === 'object') {
    const itemCase = String(value.item.case || '').trim().toLowerCase();
    if (itemCase && itemCase !== 'thinking' && itemCase !== 'thought') {
      collectStructuredStepTexts(value.item.value ?? value.item.text ?? value.item, out, depth + 1);
    }
  }
  if (typeof value.text === 'string' && value.text.trim()) {
    out.push(value.text.trim());
  }
  if (typeof value.markdown === 'string' && value.markdown.trim() && value.markdown.trim() !== String(value.text || '').trim()) {
    out.push(value.markdown.trim());
  }
  if (typeof value.value === 'string' && value.value.trim() && value.value.trim() !== String(value.text || '').trim()) {
    out.push(value.value.trim());
  }
  if (value.content !== undefined && value.content !== value) {
    collectStructuredStepTexts(value.content, out, depth + 1);
  }
  if (Array.isArray(value.parts)) {
    collectStructuredStepTexts(value.parts, out, depth + 1);
  }
  if (Array.isArray(value.items)) {
    collectStructuredStepTexts(value.items, out, depth + 1);
  }
}

function extractTextFromStructuredStepItems(value) {
  const pieces = [];
  collectStructuredStepTexts(value, pieces, 0);
  if (!pieces.length) return '';
  return pieces.join(' ').replace(/\s+/g, ' ').trim();
}

function isToolLikeCortexStep(stepType, step) {
  if (step.toolName || step.toolCall) return true;
  if (!stepType) return false;
  if (
    stepType === 'TOOL_RESULT'
    || stepType === 'TOOL_CALL'
    || stepType === 'RUN_COMMAND'
    || stepType === 'VIEW_FILE'
    || stepType === 'CODE_ACTION'
    || stepType === 'FIND_BY_NAME'
    || stepType === 'GREP_SEARCH'
    || stepType === 'MCP_TOOL'
    || stepType.endsWith('_TOOL')
  ) {
    return true;
  }
  return false;
}

function extractTurnsFromRawSteps(rawSteps, maxTurns = 8) {
  if (!Array.isArray(rawSteps) || rawSteps.length === 0) return [];
  const extracted = [];
  let pendingToolSummary = [];
  for (const step of rawSteps) {
    if (!step || typeof step !== 'object') continue;
    const stepType = normalizeCortexStepType(step);
    const userPayload = step.userInput && typeof step.userInput === 'object'
      ? step.userInput
      : (step.step?.case === 'userInput' && step.step?.value && typeof step.step.value === 'object' ? step.step.value : null);
    let userText = '';
    if (typeof userPayload?.userResponse === 'string' && userPayload.userResponse.trim()) {
      userText = userPayload.userResponse.trim();
    } else if (userPayload) {
      userText = extractTextFromStructuredStepItems(userPayload.items)
        || extractTextFromStructuredStepItems(userPayload.parts)
        || extractTextFromStructuredStepItems(userPayload.content);
    }
    if (!userText && typeof step.userResponse === 'string' && step.userResponse.trim()) {
      userText = step.userResponse.trim();
    }
    if (!userText && (stepType === 'USER_INPUT' || step.role === 'user')) {
      userText = extractTextFromStructuredStepItems(step.items)
        || extractTextFromStructuredStepItems(step.parts)
        || extractTextFromStructuredStepItems(step.content);
    }
    if (userText) {
      pendingToolSummary = [];
      extracted.push({
        role: 'user',
        sourceType: isBackgroundNotificationStep(step) ? 'background_notification' : 'user',
        text: userText,
        status: 'completed'
      });
      continue;
    }
    if (isToolLikeCortexStep(stepType, step)) {
      const toolLabel = String(
        step.toolName
        || step.toolCall?.name
        || (stepType && stepType !== 'TOOL_RESULT' && stepType !== 'TOOL_CALL' ? stepType.toLowerCase() : 'tool')
      ).trim();
      const snippet = extractTextFromStructuredStepItems(
        step.content ?? step.output ?? step.result ?? step.items ?? step.parts
      ).slice(0, 120);
      if (toolLabel || snippet) {
        pendingToolSummary.push(snippet ? `${toolLabel}: ${snippet}` : toolLabel);
      }
      continue;
    }
    const plannerPayload = step.plannerResponse && typeof step.plannerResponse === 'object'
      ? step.plannerResponse
      : (step.step?.case === 'plannerResponse' && step.step?.value && typeof step.step.value === 'object' ? step.step.value : null);
    let assistantText = '';
    if (typeof plannerPayload?.modifiedResponse === 'string' && plannerPayload.modifiedResponse.trim()) {
      assistantText = plannerPayload.modifiedResponse.trim();
    } else if (typeof plannerPayload?.response === 'string' && plannerPayload.response.trim()) {
      assistantText = plannerPayload.response.trim();
    } else if (plannerPayload) {
      assistantText = extractTextFromStructuredStepItems(plannerPayload.items)
        || extractTextFromStructuredStepItems(plannerPayload.parts)
        || extractTextFromStructuredStepItems(plannerPayload.content);
    }
    if (!assistantText && typeof step.response === 'string' && step.response.trim()) {
      assistantText = step.response.trim();
    }
    if (!assistantText && (step.role === 'assistant' || stepType === 'ASSISTANT' || stepType === 'PLANNER_RESPONSE')) {
      assistantText = extractTextFromStructuredStepItems(step.items)
        || extractTextFromStructuredStepItems(step.parts)
        || extractTextFromStructuredStepItems(step.content);
    }
    if (!assistantText && Array.isArray(plannerPayload?.toolCalls) && plannerPayload.toolCalls.length > 0) {
      for (const tc of plannerPayload.toolCalls) {
        const tcName = String(tc?.name || tc?.toolName || '').trim();
        if (tcName) pendingToolSummary.push(tcName);
      }
      continue;
    }
    if (assistantText) {
      const status = normalizeCortexStepStatus(step);
      const toolSummary = pendingToolSummary.slice(-4).join(' | ').slice(0, 360);
      pendingToolSummary = [];
      if (extracted.length > 0 && extracted[extracted.length - 1].role === 'assistant') {
        const prev = extracted[extracted.length - 1];
        prev.text = `${prev.text}\n${assistantText}`.trim();
        prev.status = status;
        if (toolSummary) prev.toolSummary = prev.toolSummary ? `${prev.toolSummary} | ${toolSummary}`.slice(0, 360) : toolSummary;
      } else {
        extracted.push({
          role: 'assistant',
          sourceType: 'assistant',
          text: assistantText,
          status,
          ...(toolSummary ? { toolSummary } : {})
        });
      }
    }
  }
  return extracted.slice(-Math.max(2, Number(maxTurns) || 8));
}

function buildPredictionContext(input = {}) {
  const rawTurns = Array.isArray(input.turns) ? input.turns : [];
  const hasStructuredAssistant = rawTurns.some(t => t && (t.role === 'assistant' || t.sourceType === 'assistant') && (t.text || t.content));
  const turns = (!hasStructuredAssistant && Array.isArray(input.rawSteps) && input.rawSteps.length > 0)
    ? extractTurnsFromRawSteps(input.rawSteps)
    : rawTurns;
  const taskChecklist = input.taskMarkdown !== undefined
    ? parseTaskChecklist(input.taskMarkdown)
    : readTaskChecklistForSession(input.cascadeId, input);

  const normalizedTurns = turns
    .filter(t => t && typeof t === 'object')
    .map(t => ({
      sourceType: ['user', 'assistant', 'forwarded', 'background_notification', 'tool_summary'].includes(t.sourceType)
        ? t.sourceType
        : (t.role === 'assistant' ? 'assistant' : 'user'),
      role: t.role === 'assistant' ? 'assistant' : 'user',
      text: redactPredictionText(t.text || t.content || ''),
      status: t.status || 'completed',
      toolSummary: redactPredictionText(t.toolSummary || ''),
      verificationEvidence: redactPredictionText(t.verificationEvidence || '')
    }))
    .filter(t => t.text || t.toolSummary || t.verificationEvidence);

  const realUserTurns = normalizedTurns.filter(t => t.sourceType === 'user');
  const lastTurn = normalizedTurns[normalizedTurns.length - 1] || null;
  const lastNonAssistantTurn = normalizedTurns.slice().reverse().find(t => t.sourceType !== 'assistant') || null;
  const lastRealUser = realUserTurns[realUserTurns.length - 1] || null;
  const lastAssistant = normalizedTurns.slice().reverse().find(t => t.sourceType === 'assistant') || null;

  const recentGoals = realUserTurns.slice(-3).map(t => truncateKeepHeadAndTail(t.text, 280, 120)).filter(Boolean);
  const preferences = Array.isArray(input.preferences)
    ? input.preferences.map(redactPredictionText).filter(Boolean).slice(0, 6)
    : [];

  const olderTurns = normalizedTurns
    .slice(Math.max(0, normalizedTurns.length - (DEFAULT_MAX_HISTORY_TURNS + 2)), -2)
    .map(t => {
      const tag = t.sourceType === 'user'
        ? '[REAL_USER]'
        : t.sourceType === 'forwarded'
          ? '[FORWARDED]'
          : t.sourceType === 'background_notification'
            ? '[BACKGROUND_NOTIFICATION]'
            : t.sourceType === 'tool_summary'
              ? '[TOOL_SUMMARY]'
              : '[ASSISTANT]';
      return `${tag} ${truncateKeepHeadAndTail(t.text || t.toolSummary, 220, 100)}`;
    });

  const lastUserText = lastRealUser ? truncateKeepTail(lastRealUser.text, input.maxUserChars || DEFAULT_MAX_USER_CHARS) : '';
  const lastAssistantText = lastAssistant
    ? truncateKeepHeadAndTail(lastAssistant.text, input.maxAssistantChars || DEFAULT_MAX_ASSISTANT_CHARS, DEFAULT_ASSISTANT_TAIL_CHARS)
    : '';
  const lastToolSummary = (lastAssistant?.toolSummary || normalizedTurns.slice().reverse().find(t => t.toolSummary)?.toolSummary || '').slice(0, 360);
  const verificationEvidence = redactPredictionText(input.verificationEvidence || lastAssistant?.verificationEvidence || '').slice(0, 420);

  const preferredLang = input.language || detectDominantLanguage(lastUserText || lastAssistantText);

  return {
    cascadeId: input.cascadeId || null,
    turnId: input.turnId || null,
    language: preferredLang,
    lastTurnSourceType: lastTurn?.sourceType || null,
    lastNonAssistantSourceType: lastNonAssistantTurn?.sourceType || null,
    lastTurnStatus: lastTurn?.status || 'completed',
    recentGoals,
    preferences,
    olderTurns,
    lastUserText,
    lastAssistantText,
    lastToolSummary,
    verificationEvidence,
    taskChecklist
  };
}

function shouldPreAbstain(ctx) {
  if (!ctx) return { abstain: true, reason: 'missing_assistant_reply' };
  if (ctx.lastTurnSourceType === 'user') {
    return { abstain: true, reason: 'last_turn_is_user' };
  }
  if (!ctx.lastAssistantText) return { abstain: true, reason: 'missing_assistant_reply' };
  if (ctx.lastTurnStatus === 'error' || ctx.lastTurnStatus === 'aborted' || ctx.lastTurnStatus === 'streaming') {
    return { abstain: true, reason: `turn_status_${ctx.lastTurnStatus}` };
  }
  if (ctx.lastTurnSourceType === 'background_notification' || ctx.lastNonAssistantSourceType === 'background_notification') {
    return { abstain: true, reason: 'background_notification_turn' };
  }
  if (!ctx.lastUserText) {
    return { abstain: true, reason: 'missing_real_user_turn' };
  }
  return { abstain: false, reason: null };
}

function buildPredictionPrompts(ctx, mode = 'enhanced') {
  const langLabel = ctx.language === 'zh-CN' ? 'Simplified Chinese' : (ctx.language === 'zh-TW' ? 'Traditional Chinese' : 'English');

  if (mode === 'baseline') {
    return {
      systemPrompt: 'Predict the user\'s next short message based only on the previous turn. Reply with a single short sentence in the user\'s language, or NO_SUGGESTION if nothing clear follows.',
      userPrompt: `Last user message:\n${ctx.lastUserText || '(none)'}\n\nLast assistant reply:\n${ctx.lastAssistantText || '(none)'}`
    };
  }

  const systemPrompt = [
    'You predict the single most likely next message the USER will type into the chat box after a completed assistant turn.',
    `Output language MUST match the user's language (${langLabel}) and concise direct tone.`,
    'Selection priority (prefer giving a helpful concrete suggestion rather than abstaining whenever a practical follow-up exists):',
    '1. First priority: the smallest concrete next step the user explicitly asked for in recent goals or pending task items that has NOT been done yet.',
    '2. Second priority: a natural answer or confirmation to a question/proposal in the assistant reply (if options were given, prefer the recommended or lowest-risk option).',
    '3. Third priority: a practical, specific next workflow step grounded in the current task (e.g., verifying a related page/edge case, checking logs/status, submitting/committing code, or checking online effects after a fix/release).',
    'Strict abstention rules (output ONLY the exact token NO_SUGGESTION only in these narrow cases):',
    '- The conversation has no actionable context (e.g., pure greeting or empty/broken reply).',
    '- The only possible reply would be generic filler like "continue", "ok", "thanks", or "继续".',
    'Hard constraints:',
    '- Suggest ONLY ONE short, directly sendable user-voiced sentence (no quotes, no bullets, no markdown framing, max 120 chars / 22 words).',
    '- Role boundary: You ONLY write what the human developer (USER) will type next to command, verify, or ask the AI. NEVER write from the AI assistant\'s perspective (never explain past actions, reassure, comfort, apologize, answer the user\'s question, or report what the assistant already did). If no natural user command/follow-up exists, output ONLY NO_SUGGESTION.',
    '- Ignore [BACKGROUND_NOTIFICATION] entries as user intent. Never repeat items already marked completed [x] in task checklist.'
  ].join('\n');

  const blocks = [];
  if (ctx.recentGoals.length) {
    blocks.push(`Confirmed recent user goals:\n- ${ctx.recentGoals.join('\n- ')}`);
  }
  if (ctx.preferences.length) {
    blocks.push(`Explicit user preferences:\n- ${ctx.preferences.join('\n- ')}`);
  }
  if (ctx.taskChecklist.completed.length || ctx.taskChecklist.inProgress.length || ctx.taskChecklist.pending.length) {
    const todoLines = [];
    if (ctx.taskChecklist.completed.length) todoLines.push(`Already completed [x] (DO NOT suggest again): ${ctx.taskChecklist.completed.join('; ')}`);
    if (ctx.taskChecklist.inProgress.length) todoLines.push(`In progress [/]: ${ctx.taskChecklist.inProgress.join('; ')}`);
    if (ctx.taskChecklist.pending.length) todoLines.push(`Remaining pending [ ]: ${ctx.taskChecklist.pending.join('; ')}`);
    blocks.push(`Task checklist state:\n${todoLines.join('\n')}`);
  }
  if (ctx.olderTurns.length) {
    blocks.push(`Earlier trimmed turns:\n${ctx.olderTurns.join('\n')}`);
  }
  blocks.push(`[REAL_USER] Last user request:\n${ctx.lastUserText}`);
  if (ctx.lastToolSummary) {
    blocks.push(`[TOOL_SUMMARY]\n${ctx.lastToolSummary}`);
  }
  if (ctx.verificationEvidence) {
    blocks.push(`[VERIFICATION_EVIDENCE]\n${ctx.verificationEvidence}`);
  }
  blocks.push(`[ASSISTANT] Last assistant reply tail:\n${ctx.lastAssistantText}`);

  return {
    systemPrompt,
    userPrompt: blocks.join('\n\n')
  };
}

function sanitizeAndValidateSuggestion(rawOutput, ctx) {
  if (typeof rawOutput !== 'string') return '';
  const rawOutputClean = String(rawOutput || '')
    .replace(/\r\n/g, '\n')
    .replace(INLINE_REASONING_RE, '')
    .replace(INLINE_UNCLOSED_REASONING_RE, '');
  const nonEmptyLines = rawOutputClean.split('\n').map(l => l.trim()).filter(Boolean);
  const firstLine = nonEmptyLines.find(l => !/^(?:(?:next|suggested|recommended|predicted)\s+(?:user\s+)?(?:prompt|message|question|follow[- ]?up)|下一步(?:建议|提问)?|建议|追问)\s*[:：]?\s*$/i.test(l)) || '';
  let text = firstLine
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return '';
  if (ABSTENTION_RE.test(text)) return '';

  text = text
    .replace(/^[-*•\d.)]+\s+/, '')
    .replace(/^(?:(?:next|suggested|recommended|predicted)\s+(?:user\s+)?(?:prompt|message|question|follow[- ]?up)|follow[- ]?up|suggestion|prompt|下一步(?:建议|提问|指令)?|建议(?:提问|输入)?|追问)\s*[:：-]\s*/i, '')
    .replace(/^["'`「『]+|["'`」』]+$/g, '')
    .trim();

  if (!text || ABSTENTION_RE.test(text) || GENERIC_FILLER_RE.test(text) || ASSISTANT_PERSONA_LEAK_RE.test(text)) return '';
  if (text.length > 140) {
    const firstSentence = text.match(/^.{6,120}?[。！？.!?]/)?.[0];
    if (firstSentence && firstSentence.length <= 140) {
      text = firstSentence.trim();
    } else {
      return '';
    }
  }

  const normSug = text.toLowerCase().replace(/[\s，。,.!！?？]/g, '');
  for (const doneItem of (ctx?.taskChecklist?.completed || [])) {
    const normDone = String(doneItem || '').toLowerCase().replace(/[\s，。,.!！?？]/g, '');
    if (normDone && normDone.length >= 6 && (normSug === normDone || normSug.includes(normDone) || normDone.includes(normSug))) {
      return '';
    }
  }

  return text;
}

function isDirectGoogleApiAllowedForNextPrompt(options = {}) {
  if (typeof options.directGoogleInternalApiEnabled === 'boolean') return options.directGoogleInternalApiEnabled;
  if (typeof options.directBackupAccountQuotaQueryEnabled === 'boolean') return options.directBackupAccountQuotaQueryEnabled;
  try {
    const collectorMod = require('./meter-collector');
    if (typeof collectorMod?.getPluginSettings === 'function') {
      const saved = collectorMod.getPluginSettings(options.stateDir || options.agDir);
      return saved?.directBackupAccountQuotaQueryEnabled === true;
    }
  } catch { }
  return false;
}

function parseTokenExpiresAtMs(rawValue) {
  if (typeof rawValue === 'number' && Number.isFinite(rawValue)) return rawValue;
  if (typeof rawValue === 'string' && rawValue.trim()) {
    const asNum = Number(rawValue);
    if (Number.isFinite(asNum) && asNum > 0) return asNum;
    const parsed = Date.parse(rawValue);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function persistRefreshedAccountToken(sharedMgr, accountEmail, refreshed) {
  if (!sharedMgr || !accountEmail || !refreshed?.accessToken) return false;
  if (typeof sharedMgr.saveStore !== 'function') return false;
  const mergeAndSave = () => {
    if (typeof sharedMgr.loadStore !== 'function') return false;
    const latestStore = sharedMgr.loadStore();
    if (!latestStore || typeof latestStore !== 'object' || !latestStore.accounts || typeof latestStore.accounts !== 'object') {
      return false;
    }
    const targetRec = latestStore.accounts[accountEmail];
    if (!targetRec || typeof targetRec !== 'object' || !targetRec.credential || typeof targetRec.credential !== 'object') {
      return false;
    }
    targetRec.credential = {
      ...targetRec.credential,
      accessToken: refreshed.accessToken,
      ...(refreshed.expiresAt !== undefined && refreshed.expiresAt !== null ? { expiresAt: refreshed.expiresAt } : {}),
      ...(refreshed.refreshToken ? { refreshToken: refreshed.refreshToken } : {})
    };
    if (refreshed.oauthClientId) targetRec.oauthClientId = refreshed.oauthClientId;
    if (refreshed.oauthClientKey) targetRec.oauthClientKey = refreshed.oauthClientKey;
    sharedMgr.saveStore(latestStore);
    return true;
  };
  try {
    if (typeof sharedMgr.withStoreLock === 'function') {
      return Boolean(sharedMgr.withStoreLock(mergeAndSave));
    }
    return mergeAndSave();
  } catch {
    return false;
  }
}

async function callCloudCodeGenerateContent(prompts, options = {}) {
  if (!isDirectGoogleApiAllowedForNextPrompt(options)) {
    return {
      ok: false,
      blockedByPolicy: true,
      transport: 'cloudcode_generate_content',
      error: 'direct_query_disabled',
      latencyMs: 0
    };
  }
  const customFetch = options.fetch || null;
  const timeoutMs = Number(options.timeoutMs) || DEFAULT_TIMEOUT_MS;
  const model = String(options.model || DEFAULT_PREDICTION_MODEL).trim().replace(/^models\//i, '');
  const refreshTokenFn = typeof options.refreshOAuthAccessToken === 'function'
    ? options.refreshOAuthAccessToken
    : refreshOAuthAccessToken;

  let accessToken = options.accessToken || null;
  let refreshToken = '';
  let projectId = options.projectId || '';
  let didPreRefresh = false;
  let sharedMgr = null;
  let activeEmailForSave = '';
  if (!accessToken) {
    sharedMgr = options.accountsManager || getSharedAccountsManager(options.managerOpts || {});
    const ov = sharedMgr.getOverviewState?.() || {};
    const store = sharedMgr.loadStore?.() || { accounts: {} };
    activeEmailForSave = normalizeEmail(ov.activeAccountEmail || store.activeAccountEmail || '');
    const rec = activeEmailForSave ? store.accounts?.[activeEmailForSave] : null;
    if (activeEmailForSave && rec && typeof sharedMgr.ensureFreshTokenForAccount === 'function') {
      try {
        const freshCred = await sharedMgr.ensureFreshTokenForAccount(activeEmailForSave);
        accessToken = freshCred?.accessToken || null;
        if (accessToken && accessToken !== rec?.credential?.accessToken) didPreRefresh = true;
      } catch {
        accessToken = rec?.credential?.accessToken || null;
      }
    } else {
      accessToken = rec?.credential?.accessToken || null;
    }
    refreshToken = rec?.credential?.refreshToken || '';
    projectId = projectId || rec?.projectId || '';
    const expiresAt = parseTokenExpiresAtMs(rec?.credential?.expiresAt);
    const isExpired = expiresAt > 0 && Date.now() >= (expiresAt - 60000);
    if ((!accessToken || isExpired) && refreshToken && typeof refreshTokenFn === 'function') {
      try {
        const refreshed = await refreshTokenFn(refreshToken, customFetch, null, options.proxyConfigOptions || {});
        if (refreshed?.accessToken) {
          accessToken = refreshed.accessToken;
          didPreRefresh = true;
          persistRefreshedAccountToken(sharedMgr, activeEmailForSave, refreshed);
        }
      } catch { }
    }
  }

  if (!accessToken) {
    return { ok: false, error: 'missing_oauth_credential', reason: 'missing_oauth_credential' };
  }

  const ua = `antigravity/2.34.0 ${process.platform === 'win32' ? 'windows' : process.platform}/${process.arch === 'x64' ? 'amd64' : process.arch}`;
  const buildHeaders = (tok) => ({
    Authorization: `Bearer ${tok}`,
    'User-Agent': ua,
    'Content-Type': 'application/json'
  });

  const payload = {
    ...(projectId ? { project: projectId } : {}),
    model,
    request: {
      systemInstruction: { parts: [{ text: prompts.systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: prompts.userPrompt }] }],
      tools: [],
      toolConfig: { functionCallingConfig: { mode: 'NONE' } },
      generationConfig: {
        temperature: 0.15,
        maxOutputTokens: Number(options.maxOutputTokens) || 96,
        candidateCount: 1
      }
    }
  };

  const baseUrls = options.baseUrl
    ? [options.baseUrl]
    : [CLOUDCODE_DAILY_URL, CLOUDCODE_PROD_URL];

  let lastErr = null;
  let didRefreshAfter401 = false;
  const startedAt = Date.now();
  for (const baseUrl of baseUrls) {
    try {
      let res = await fetchJsonWithProxy(`${baseUrl}/v1internal:generateContent`, {
        method: 'POST',
        stage: 'next_prompt_predict',
        timeoutMs,
        headers: buildHeaders(accessToken),
        body: JSON.stringify(payload)
      }, customFetch, options.proxyConfigOptions || {});

      if (res.status === 401 && !didRefreshAfter401 && refreshToken && typeof refreshTokenFn === 'function') {
        didRefreshAfter401 = true;
        try {
          const refreshed = await refreshTokenFn(refreshToken, customFetch, null, options.proxyConfigOptions || {});
          if (refreshed?.accessToken) {
            accessToken = refreshed.accessToken;
            persistRefreshedAccountToken(sharedMgr, activeEmailForSave, refreshed);
            res = await fetchJsonWithProxy(`${baseUrl}/v1internal:generateContent`, {
              method: 'POST',
              stage: 'next_prompt_predict',
              timeoutMs,
              headers: buildHeaders(accessToken),
              body: JSON.stringify(payload)
            }, customFetch, options.proxyConfigOptions || {});
          }
        } catch { }
      }

      if (res.ok && res.json) {
        const respRoot = res.json.response || res.json;
        const candText = respRoot?.candidates?.[0]?.content?.parts
          ?.map(p => (typeof p?.text === 'string' ? p.text : ''))
          .join('')
          .trim() || '';
        const usageMeta = respRoot?.usageMetadata || res.json.usageMetadata || null;
        return {
          ok: true,
          transport: 'cloudcode_generate_content',
          model,
          rawText: candText,
          authRefreshed: Boolean(didPreRefresh || didRefreshAfter401),
          latencyMs: Date.now() - startedAt,
          usage: usageMeta ? {
            inputTokens: Number(usageMeta.promptTokenCount) || 0,
            outputTokens: Number(usageMeta.candidatesTokenCount) || 0,
            totalTokens: Number(usageMeta.totalTokenCount) || 0
          } : null
        };
      }
      const errMsg = String(res.json?.error?.message || res.json?.[0]?.error?.message || '').replace(/\s+/g, ' ').slice(0, 160);
      lastErr = new Error(`CloudCode generateContent HTTP ${res.status}${errMsg ? ` · ${errMsg}` : ''}`);
      lastErr.httpStatus = res.status;
      if (res.status === 401 || res.status === 403 || res.status === 400) break;
    } catch (e) {
      lastErr = e;
      if (/abort|timeout|timed out/i.test(String(e?.name || '') + ' ' + String(e?.message || ''))) break;
    }
  }

  return {
    ok: false,
    httpStatus: lastErr?.httpStatus || null,
    transport: 'cloudcode_generate_content',
    model,
    error: lastErr?.message || 'cloudcode_failed',
    latencyMs: Date.now() - startedAt
  };
}

async function callControlledGetModelResponseFallback(prompts, options = {}) {
  if (options.allowGetModelResponseFallback !== true) {
    return { ok: false, error: 'fallback_disabled' };
  }
  const startedAt = Date.now();
  try {
    const connector = typeof options.connect === 'function' ? options.connect : require('./local-api').connect;
    const api = await connector(options.origin ? { origin: options.origin } : undefined);
    const res = await api.call('GetModelResponse', {
      prompt: `${prompts.systemPrompt}\n\n${prompts.userPrompt}`,
      model: options.model || DEFAULT_PREDICTION_MODEL,
      tools: [],
      disableTools: true
    });
    const text = String(res?.response || res?.text || res?.candidates?.[0]?.text || '').trim();
    return {
      ok: true,
      transport: 'get_model_response_fallback',
      model: options.model || DEFAULT_PREDICTION_MODEL,
      rawText: text,
      latencyMs: Date.now() - startedAt,
      usage: null
    };
  } catch (e) {
    return {
      ok: false,
      transport: 'get_model_response_fallback',
      error: e?.message || 'get_model_response_failed',
      latencyMs: Date.now() - startedAt
    };
  }
}

function sanitizeInlineContinuation(rawOutput, draftPrefix = '') {
  if (typeof rawOutput !== 'string') return '';
  const stripped = rawOutput
    .replace(/\r\n/g, '\n')
    .replace(INLINE_REASONING_RE, '')
    .replace(INLINE_UNCLOSED_REASONING_RE, '');
  const lines = stripped.split('\n').filter(l => l.trim().length > 0);
  if (!lines.length) return '';
  const firstLine = lines[0];
  const hadLeadingSpace = /^\s+/.test(firstLine);
  let text = firstLine.trim()
    .replace(/^[-*•\d.)]+\s+/, '')
    .replace(/^["'`「『]+|["'`」』]+$/g, '')
    .replace(INLINE_META_PREFIX_RE, '')
    .replace(/^["'`「『]+|["'`」』]+$/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
  if (!text || ABSTENTION_RE.test(text) || INLINE_REFUSAL_RE.test(text)) return '';

  const prefix = String(draftPrefix || '');
  if (prefix) {
    const pLower = prefix.toLowerCase();
    const tLower = text.toLowerCase();
    if (tLower.startsWith(pLower)) {
      text = text.slice(prefix.length);
    } else {
      const pTrim = prefix.trimEnd();
      if (pTrim.length >= 2 && tLower.startsWith(pTrim.toLowerCase())) {
        text = text.slice(pTrim.length);
      } else {
        const maxOv = Math.min(prefix.length, text.length, 48);
        for (let len = maxOv; len >= 2; len--) {
          if (pLower.endsWith(tLower.slice(0, len))) {
            text = text.slice(len);
            break;
          }
        }
      }
    }
    if (prefix.endsWith(' ') && text.startsWith(' ')) {
      text = text.replace(/^ +/, '');
    }
    if (hadLeadingSpace && !text.startsWith(' ') && /[A-Za-z0-9]$/.test(prefix) && /^[A-Za-z0-9]/.test(text)) {
      text = ' ' + text;
    }
  }

  const trimmed = text.trim();
  if (!trimmed || ABSTENTION_RE.test(trimmed) || INLINE_REFUSAL_RE.test(trimmed)) return '';
  const cjkCount = (trimmed.match(/[\u4e00-\u9fff]/g) || []).length;
  const maxLen = cjkCount >= 2 ? 36 : 84;
  if (text.length > maxLen) {
    text = text.slice(0, maxLen).replace(/[,:;，：；\s]+$/, '');
  }
  return text.trim() ? text : '';
}

function buildInlineContinuationPrompts(input = {}, ctx = null) {
  const draftPrefix = redactPredictionText(String(input.draftPrefix || '')).slice(-260);
  const lang = input.language || detectDominantLanguage(draftPrefix || ctx?.lastUserText || ctx?.lastAssistantText || '');
  const langLabel = lang === 'zh-CN' ? 'Simplified Chinese' : (lang === 'zh-TW' ? 'Traditional Chinese' : 'English');
  const systemPrompt = [
    'You are an inline typeahead autocomplete engine inside a developer AI chat composer.',
    `Continue the user's partial draft naturally in ${langLabel}.`,
    'Output ONLY the continuation suffix that immediately follows the draft prefix.',
    'Rules:',
    '- NEVER repeat any part of the draft prefix.',
    '- Output a single short natural clause (Chinese 4-30 chars, English 2-15 words).',
    '- No newlines, no quotes, no markdown, no bullets, no explanation.',
    '- If no natural continuation exists, output ONLY NO_SUGGESTION.'
  ].join('\n');

  const blocks = [];
  const rawSummary = typeof input.contextSummary === 'string' && input.contextSummary.trim()
    ? redactPredictionText(input.contextSummary).slice(-1800)
    : '';
  if (rawSummary) {
    blocks.push(`Recent conversation context:\n${rawSummary}`);
  } else if (ctx && (ctx.lastUserText || ctx.lastAssistantText)) {
    const fallbackLines = [];
    if (ctx.lastUserText) fallbackLines.push(`User: ${truncateKeepHeadAndTail(ctx.lastUserText, 360, 120)}`);
    if (ctx.lastAssistantText) fallbackLines.push(`Assistant: ${truncateKeepHeadAndTail(ctx.lastAssistantText, 900, 320)}`);
    blocks.push(`Recent conversation context:\n${fallbackLines.join('\n')}`);
  }
  blocks.push(`Current draft prefix (complete immediately after this text without repeating it):\n${draftPrefix}`);
  return {
    systemPrompt,
    userPrompt: blocks.join('\n\n'),
    draftPrefix,
    language: lang
  };
}

function isLoopbackHostname(hostname) {
  return isLoopbackHost(hostname);
}

function isAllowedExternalUrl(url, allowLanHttp = true) {
  if (!url || typeof url !== 'object') return false;
  if (url.username || url.password || url.search || url.hash) return false;
  if (url.protocol === 'https:') return true;
  if (url.protocol === 'http:') {
    if (isLoopbackHost(url.hostname)) return true;
    if (allowLanHttp && isIpLiteralHost(url.hostname)) return true;
  }
  return false;
}

function scoreExternalPredictModel(modelObj, modelId) {
  const probe = `${String(modelId || '')} ${String(modelObj?.id || '')} ${String(modelObj?.label || '')}`;
  if (LIGHTWEIGHT_MODEL_RE.test(probe)) return 100;
  if (HEAVY_MODEL_RE.test(probe)) return 10;
  if (STANDARD_MODEL_RE.test(probe)) return 50;
  return 30;
}

function isOpenAiCompatBaseUrl(baseUrl) {
  return /\/openai(?:\/|$)/i.test(String(baseUrl || ''));
}

function buildGeminiGenerateContentUrl(baseUrl, modelId) {
  const cleanBase = String(baseUrl || '').trim().replace(/\/+$/, '');
  const cleanModel = String(modelId || '').trim().replace(/^models\//i, '');
  const encodedModel = encodeURIComponent(cleanModel);
  if (/:generateContent$/i.test(cleanBase)) {
    return cleanBase;
  }
  if (/\/models$/i.test(cleanBase)) {
    return `${cleanBase}/${encodedModel}:generateContent`;
  }
  if (/\/v1(?:beta|alpha)?$/i.test(cleanBase)) {
    return `${cleanBase}/models/${encodedModel}:generateContent`;
  }
  return `${cleanBase}/v1beta/models/${encodedModel}:generateContent`;
}

function resolveExternalModelProviderCandidate(options = {}) {
  let cfg = null;
  if (options.customModelsConfig && typeof options.customModelsConfig === 'object') {
    cfg = options.customModelsConfig;
  } else {
    try {
      const customModelsMod = require('./custom-models');
      cfg = customModelsMod.readConfig(options.customModelsFile);
    } catch {
      return { ok: false, error: 'external_models_config_unreadable' };
    }
  }

  const providers = Array.isArray(cfg?.providers) ? cfg.providers : [];
  const endpointByProtocol = {
    claude: 'messages',
    responses: 'responses',
    chat: 'chat/completions',
    openai: 'chat/completions',
    deepseek: 'chat/completions'
  };

  const candidates = [];
  for (const p of providers) {
    if (!p || typeof p !== 'object' || p.enabled === false) continue;
    const providerId = String(p.id || '').trim();
    const rawBaseUrl = String(p.baseUrl || '').trim().replace(/\/+$/, '');
    if (!providerId || !rawBaseUrl) continue;

    const rawProtocol = String(p.protocol || 'chat').trim().toLowerCase();
    const isNativeGemini = rawProtocol === 'gemini' && !isOpenAiCompatBaseUrl(rawBaseUrl);
    const ep = endpointByProtocol[rawProtocol] || 'chat/completions';
    const normProtocol = isNativeGemini
      ? 'gemini'
      : ((rawProtocol === 'deepseek' || rawProtocol === 'openai') ? 'chat' : (endpointByProtocol[rawProtocol] ? rawProtocol : 'chat'));

    let baseParsedUrl;
    try {
      const normalizedBase = isNativeGemini
        ? rawBaseUrl
        : (rawBaseUrl.endsWith('/' + ep) ? rawBaseUrl : `${rawBaseUrl}/${ep}`);
      baseParsedUrl = new URL(normalizedBase);
      if (!isNativeGemini && baseParsedUrl.origin === 'https://api.deepseek.com' && baseParsedUrl.pathname === '/anthropic/messages') {
        baseParsedUrl.pathname = '/anthropic/v1/messages';
      }
    } catch {
      continue;
    }

    const allowLan = p.allowLanHttp !== false;
    if (!isAllowedExternalUrl(baseParsedUrl, allowLan)) continue;
    const loopback = isLoopbackHostname(baseParsedUrl.hostname);
    const directLocal = isDirectLocalOrPrivateHost(baseParsedUrl.hostname);
    const apiKey = typeof p.apiKey === 'string' ? p.apiKey.trim() : '';
    const allowKeylessLocalHttp = baseParsedUrl.protocol === 'http:' && (loopback || (allowLan && isIpLiteralHost(baseParsedUrl.hostname)));
    if (!allowKeylessLocalHttp && !apiKey) continue;

    const models = Array.isArray(p.models) ? p.models : [];
    for (const m of models) {
      if (!m || typeof m !== 'object' || m.enabled === false) continue;
      const upstreamId = String(m.upstreamId || m.id || '').trim();
      const rawId = String(m.id || upstreamId).trim();
      if (!upstreamId) continue;
      let modelParsedUrl = baseParsedUrl;
      if (isNativeGemini) {
        try {
          modelParsedUrl = new URL(buildGeminiGenerateContentUrl(rawBaseUrl, upstreamId));
        } catch {
          continue;
        }
        if (!isAllowedExternalUrl(modelParsedUrl, allowLan)) continue;
      }
      candidates.push({
        url: modelParsedUrl.toString(),
        hostname: modelParsedUrl.hostname,
        isLoopback: loopback,
        isDirectLocal: directLocal,
        protocol: normProtocol,
        model: upstreamId,
        rawId,
        label: String(m.label || upstreamId).trim(),
        apiKey,
        providerId,
        providerName: String(p.name || providerId).trim(),
        compositeId: `${providerId}::${upstreamId}`,
        altCompositeId: `${providerId}::${rawId}`,
        score: scoreExternalPredictModel(m, upstreamId)
      });
    }
  }

  if (!candidates.length) {
    return { ok: false, error: 'external_models_not_configured' };
  }

  const wanted = typeof options.predictExternalModel === 'string' ? options.predictExternalModel.trim() : 'auto';
  if (wanted && wanted.toLowerCase() !== 'auto') {
    const wantedLower = wanted.toLowerCase();
    const exact = candidates.find(
      c => c.compositeId === wanted || c.altCompositeId === wanted || c.model === wanted || c.rawId === wanted
    ) || candidates.find(
      c => c.compositeId.toLowerCase() === wantedLower
        || c.altCompositeId.toLowerCase() === wantedLower
        || c.model.toLowerCase() === wantedLower
        || c.rawId.toLowerCase() === wantedLower
    );
    if (!exact) {
      return { ok: false, error: 'specified_external_model_not_found' };
    }
    return { ok: true, candidate: exact };
  }

  let best = candidates[0];
  for (let i = 1; i < candidates.length; i++) {
    if (candidates[i].score > best.score) best = candidates[i];
  }
  return { ok: true, candidate: best };
}

function resolveCustomEndpointCandidate(options = {}) {
  const rawBaseUrl = typeof options.predictCustomBaseUrl === 'string'
    ? options.predictCustomBaseUrl.trim().replace(/\/+$/, '')
    : '';
  const rawModel = typeof options.predictCustomModel === 'string'
    ? options.predictCustomModel.trim()
    : '';
  const rawApiKey = typeof options.predictCustomApiKey === 'string'
    ? options.predictCustomApiKey.trim()
    : '';

  if (!rawBaseUrl || !rawModel) {
    return { ok: false, error: 'custom_endpoint_not_configured' };
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(rawBaseUrl);
  } catch {
    return { ok: false, error: 'invalid_custom_endpoint_url' };
  }

  if (!isAllowedExternalUrl(parsedUrl, true)) {
    return { ok: false, error: 'invalid_custom_endpoint_url' };
  }

  const cleanPath = String(parsedUrl.pathname || '').replace(/\/+$/, '');
  const requestedProto = String(options.predictCustomProtocol || '').trim().toLowerCase();
  const isNativeGeminiCustom = (requestedProto === 'gemini' && !isOpenAiCompatBaseUrl(rawBaseUrl))
    || /:generateContent$/i.test(cleanPath);
  if (isNativeGeminiCustom) {
    try {
      parsedUrl = new URL(buildGeminiGenerateContentUrl(rawBaseUrl, rawModel));
    } catch {
      return { ok: false, error: 'invalid_custom_endpoint_url' };
    }
    if (!isAllowedExternalUrl(parsedUrl, true)) {
      return { ok: false, error: 'invalid_custom_endpoint_url' };
    }
  } else if (cleanPath.endsWith('/chat/completions')) {
    parsedUrl.pathname = cleanPath;
  } else if (cleanPath === '') {
    parsedUrl.pathname = '/v1/chat/completions';
  } else {
    parsedUrl.pathname = `${cleanPath}/chat/completions`;
  }

  return {
    ok: true,
    candidate: {
      url: parsedUrl.toString(),
      hostname: parsedUrl.hostname,
      isLoopback: isLoopbackHostname(parsedUrl.hostname),
      isDirectLocal: isDirectLocalOrPrivateHost(parsedUrl.hostname),
      protocol: isNativeGeminiCustom ? 'gemini' : 'chat',
      model: rawModel,
      apiKey: rawApiKey,
      providerId: 'custom_endpoint',
      providerName: 'Custom Endpoint'
    }
  };
}

function extractTextFromContentField(content) {
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) {
    return content
      .map(part => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && typeof part.text === 'string') return part.text;
        return '';
      })
      .join('')
      .trim();
  }
  return '';
}

function extractGeminiCandidateText(json) {
  const respRoot = json?.response || json;
  const parts = respRoot?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts
    .filter(part => part && typeof part === 'object' && part.thought !== true && typeof part.text === 'string')
    .map(part => part.text)
    .join('')
    .trim();
}

function extractExternalPredictionText(json, protocol = 'chat') {
  if (!json || typeof json !== 'object') return '';
  if (protocol === 'gemini') {
    const geminiTxt = extractGeminiCandidateText(json);
    if (geminiTxt) return geminiTxt;
  }
  if (protocol === 'claude') {
    const claudeTxt = extractTextFromContentField(json.content);
    if (claudeTxt) return claudeTxt;
  }
  if (protocol === 'responses') {
    if (typeof json.output_text === 'string' && json.output_text.trim()) {
      return json.output_text.trim();
    }
    if (Array.isArray(json.output)) {
      const pieces = [];
      for (const item of json.output) {
        if (!item || typeof item !== 'object') continue;
        const t = extractTextFromContentField(item.content);
        if (t) pieces.push(t);
      }
      if (pieces.length) return pieces.join('\n').trim();
    }
  }
  const choice = Array.isArray(json.choices) ? json.choices[0] : null;
  if (choice && typeof choice === 'object') {
    const msgTxt = extractTextFromContentField(choice.message?.content);
    if (msgTxt) return msgTxt;
    if (typeof choice.text === 'string' && choice.text.trim()) return choice.text.trim();
  }
  const fallbackGemini = extractGeminiCandidateText(json);
  if (fallbackGemini) return fallbackGemini;
  const fallbackClaude = extractTextFromContentField(json.content);
  if (fallbackClaude) return fallbackClaude;
  if (typeof json.output_text === 'string' && json.output_text.trim()) return json.output_text.trim();
  return '';
}

async function callExternalPrediction(prompts, candidate, options = {}) {
  const transport = options.predictBackend === 'custom_endpoint' ? 'custom_endpoint' : 'external_models';
  if (!candidate || !candidate.url || !candidate.model) {
    return {
      ok: false,
      attempted: false,
      transport,
      error: 'external_candidate_missing',
      latencyMs: 0
    };
  }

  const customChat = transport === 'custom_endpoint' && candidate.protocol === 'chat';
  const generation = normalizePredictionGeneration(customChat ? options : {});
  const maxOut = options.mode === 'inline' ? generation.predictInlineMaxTokens : generation.predictMaxTokens;
  const timeoutMs = Math.max(500, Number(options.externalTimeoutMs) || DEFAULT_EXTERNAL_TIMEOUT_MS);
  const protocol = candidate.protocol || 'chat';
  const apiKey = typeof candidate.apiKey === 'string' ? candidate.apiKey.trim() : '';

  let headers;
  let body;
  if (protocol === 'claude') {
    headers = {
      'Content-Type': 'application/json',
      'anthropic-version': '2023-06-01',
      ...(apiKey ? { 'x-api-key': apiKey } : {})
    };
    body = {
      model: candidate.model,
      max_tokens: maxOut,
      temperature: 0.2,
      system: prompts.systemPrompt,
      messages: [{ role: 'user', content: prompts.userPrompt }]
    };
  } else if (protocol === 'responses') {
    headers = {
      'Content-Type': 'application/json',
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {})
    };
    body = {
      model: candidate.model,
      max_output_tokens: maxOut,
      temperature: 0.2,
      instructions: prompts.systemPrompt,
      input: prompts.userPrompt
    };
  } else if (protocol === 'gemini') {
    headers = {
      'Content-Type': 'application/json',
      ...(apiKey ? { 'x-goog-api-key': apiKey } : {})
    };
    body = {
      systemInstruction: { parts: [{ text: prompts.systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: prompts.userPrompt }] }],
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: maxOut,
        candidateCount: 1
      }
    };
  } else {
    headers = {
      'Content-Type': 'application/json',
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {})
    };
    body = {
      model: candidate.model,
      max_tokens: maxOut,
      ...(generation.predictReasoningEffort ? { reasoning_effort: generation.predictReasoningEffort } : {}),
      temperature: 0.2,
      stream: false,
      messages: [
        { role: 'system', content: prompts.systemPrompt },
        { role: 'user', content: prompts.userPrompt }
      ]
    };
  }

  const startedAt = Date.now();
  try {
    let status = 0;
    let ok = false;
    let json = null;

    if (candidate.isLoopback || candidate.isDirectLocal) {
      const fetchImpl = options.fetch || globalThis.fetch;
      if (typeof fetchImpl !== 'function') {
        return {
          ok: false,
          attempted: false,
          transport,
          model: candidate.model,
          providerId: candidate.providerId || null,
          error: 'fetch_unavailable',
          latencyMs: Date.now() - startedAt
        };
      }
      const reqInit = {
        method: 'POST',
        headers,
        body: JSON.stringify(body)
      };
      if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
        reqInit.signal = AbortSignal.timeout(timeoutMs);
      }
      const res = await fetchImpl(candidate.url, reqInit);
      status = Number(res?.status || 0);
      ok = Boolean(res?.ok);
      try {
        if (typeof res?.json === 'function') {
          json = await res.json();
        } else if (typeof res?.text === 'function') {
          const rawTxt = await res.text();
          json = rawTxt ? JSON.parse(rawTxt) : null;
        }
      } catch {
        json = null;
      }
    } else {
      const res = await fetchJsonWithProxy(candidate.url, {
        method: 'POST',
        stage: 'external_predict',
        timeoutMs,
        headers,
        body: JSON.stringify(body)
      }, options.fetch || null, options.proxyConfigOptions || {});
      status = Number(res?.status || 0);
      ok = Boolean(res?.ok);
      json = res?.json || null;
    }

    if (ok && json) {
      const rawText = extractExternalPredictionText(json, protocol);
      if (customChat && !rawText && json.choices?.[0]?.finish_reason === 'length') {
        return {
          ok: false, attempted: true, transport, model: candidate.model,
          error: 'prediction_output_limit', latencyMs: Date.now() - startedAt
        };
      }
      const u = json.usage || null;
      const gMeta = (json.response || json)?.usageMetadata || null;
      const usage = u
        ? {
            inputTokens: Number(u.prompt_tokens ?? u.input_tokens) || 0,
            outputTokens: Number(u.completion_tokens ?? u.output_tokens) || 0,
            totalTokens: Number(u.total_tokens) || ((Number(u.prompt_tokens ?? u.input_tokens) || 0) + (Number(u.completion_tokens ?? u.output_tokens) || 0))
          }
        : (gMeta
            ? {
                inputTokens: Number(gMeta.promptTokenCount) || 0,
                outputTokens: Number(gMeta.candidatesTokenCount) || 0,
                totalTokens: Number(gMeta.totalTokenCount) || ((Number(gMeta.promptTokenCount) || 0) + (Number(gMeta.candidatesTokenCount) || 0))
              }
            : null);
      return {
        ok: true,
        attempted: true,
        transport,
        model: candidate.model,
        providerId: candidate.providerId || null,
        rawText,
        latencyMs: Date.now() - startedAt,
        usage
      };
    }

    const errMsg = String(json?.error?.message || json?.error || '').replace(/\s+/g, ' ').slice(0, 160);
    return {
      ok: false,
      attempted: true,
      httpStatus: status || null,
      transport,
      model: candidate.model,
      providerId: candidate.providerId || null,
      error: `external_http_${status || 0}${errMsg ? `: ${errMsg}` : ''}`,
      latencyMs: Date.now() - startedAt
    };
  } catch (e) {
    const isTimeout = /abort|timeout|timed out/i.test(`${String(e?.name || '')} ${String(e?.message || '')}`);
    return {
      ok: false,
      attempted: true,
      transport,
      model: candidate.model,
      providerId: candidate.providerId || null,
      error: isTimeout ? 'external_timeout' : (e?.message || 'external_request_failed'),
      latencyMs: Date.now() - startedAt
    };
  }
}

async function dispatchPredictionGeneration(prompts, ctx, callOpts = {}) {
  if (typeof callOpts.generateFn === 'function') {
    return callOpts.generateFn(prompts, ctx, callOpts);
  }

  const backend = VALID_PREDICT_BACKENDS.includes(callOpts.predictBackend)
    ? callOpts.predictBackend
    : 'host_account';
  const strictIsolation = callOpts.predictStrictIsolation !== false;

  if (backend === 'external_models' || backend === 'custom_endpoint') {
    const resolved = backend === 'external_models'
      ? resolveExternalModelProviderCandidate(callOpts)
      : resolveCustomEndpointCandidate(callOpts);

    let extRes;
    if (!resolved.ok) {
      extRes = {
        ok: false,
        attempted: false,
        transport: backend,
        error: resolved.error || 'external_backend_not_configured',
        latencyMs: 0
      };
    } else {
      extRes = await callExternalPrediction(prompts, resolved.candidate, {
        ...callOpts,
        predictBackend: backend
      });
    }

    // An empty, truncated completion is a configuration issue. Never retry it on the host account.
    if (extRes && (extRes.ok || extRes.error === 'prediction_output_limit')) {
      return extRes;
    }

    if (strictIsolation) {
      return {
        ok: false,
        strictIsolated: true,
        attempted: Boolean(extRes?.attempted),
        transport: backend,
        model: extRes?.model || resolved?.candidate?.model || '',
        providerId: extRes?.providerId || resolved?.candidate?.providerId || null,
        error: extRes?.error || 'external_backend_failed',
        latencyMs: extRes?.latencyMs || 0
      };
    }
    const externalErr = extRes?.error || 'external_backend_failed';
    const fallbackRes = await dispatchHostAccountGeneration(prompts, callOpts);
    if (fallbackRes && typeof fallbackRes === 'object') {
      fallbackRes.externalError = externalErr;
    }
    return fallbackRes;
  }

  return dispatchHostAccountGeneration(prompts, callOpts);
}

async function dispatchHostAccountGeneration(prompts, callOpts = {}) {
  const fallbackAllowed = callOpts.allowGetModelResponseFallback === true;
  const nowMs = Number.isFinite(Number(callOpts.nowMs)) ? Number(callOpts.nowMs) : Date.now();
  const inCooldown = nowMs < cloudCodeCooldownUntil && callOpts.ignoreCooldown !== true;
  const cloudOpts = callOpts.mode === 'inline' ? { ...callOpts, maxOutputTokens: 64 } : callOpts;
  let genRes = inCooldown
    ? {
        ok: false,
        attempted: false,
        cooldownActive: true,
        error: 'cloudcode_cooldown',
        transport: 'cloudcode_generate_content',
        latencyMs: 0
      }
    : await callCloudCodeGenerateContent(prompts, cloudOpts);
  if (!genRes.ok && genRes.httpStatus === 429) {
    const cooldownMs = Number.isFinite(Number(callOpts.cooldownMs)) && Number(callOpts.cooldownMs) > 0
      ? Number(callOpts.cooldownMs)
      : CLOUDCODE_COOLDOWN_MS;
    cloudCodeCooldownUntil = nowMs + cooldownMs;
  }
  if (!genRes.ok && fallbackAllowed) {
    const cloudErr = genRes.error;
    genRes = await callControlledGetModelResponseFallback(prompts, callOpts);
    if (genRes && cloudErr) genRes.cloudCodeError = cloudErr;
  }
  return genRes;
}

async function predictNextPromptAsync(input = {}, options = {}) {
  const requestedMode = options.mode || input.mode || 'enhanced';
  const backend = VALID_PREDICT_BACKENDS.includes(options.predictBackend)
    ? options.predictBackend
    : 'host_account';
  const ctx = buildPredictionContext(input);

  if (backend === 'local_only') {
    return {
      ok: true,
      abstained: true,
      suggestion: '',
      reason: 'local_only_mode',
      cascadeId: ctx.cascadeId,
      turnId: ctx.turnId,
      mode: requestedMode,
      transport: 'local_only',
      requestCount: 0
    };
  }

  if (requestedMode === 'inline') {
    const rawPrefix = typeof input.draftPrefix === 'string' ? input.draftPrefix : '';
    if (!rawPrefix || rawPrefix.trim().length < 2) {
      return {
        ok: true,
        abstained: true,
        suggestion: '',
        reason: 'prefix_too_short',
        cascadeId: ctx.cascadeId,
        turnId: ctx.turnId,
        mode: 'inline',
        requestCount: 0,
        transport: 'pre_abstain'
      };
    }
    const inlinePrompts = buildInlineContinuationPrompts(input, ctx);
    const cacheKey = buildNextPromptCacheKey(ctx, 'inline', options, inlinePrompts);
    const useCache = options.bypassCache !== true && options.noCache !== true;
    if (useCache) {
      const cached = readNextPromptLru(cacheKey, options.nowMs);
      if (cached) {
        predictionCacheHits += 1;
        return {
          ...cached,
          cascadeId: ctx.cascadeId,
          turnId: ctx.turnId,
          cacheHit: true,
          singleFlightHit: false,
          requestCount: 0,
          latencyMs: 0
        };
      }
    }
    if (options.bypassSingleFlight !== true && inFlightPredictionMap.has(cacheKey)) {
      predictionSingleFlightHits += 1;
      const sharedRes = await inFlightPredictionMap.get(cacheKey);
      return {
        ...sharedRes,
        cascadeId: ctx.cascadeId,
        turnId: ctx.turnId,
        deduped: true,
        singleFlightHit: true,
        requestCount: 0
      };
    }

    const executeInline = async () => {
      const genRes = await dispatchPredictionGeneration(inlinePrompts, ctx, { ...options, mode: 'inline' });
      if (!genRes || !genRes.ok) {
        return {
          ok: false,
          abstained: true,
          suggestion: '',
          reason: genRes?.error || 'prediction_unavailable',
          cascadeId: ctx.cascadeId,
          turnId: ctx.turnId,
          mode: 'inline',
          model: genRes?.model || (genRes?.strictIsolated ? '' : (options.model || DEFAULT_PREDICTION_MODEL)),
          transport: genRes?.transport || (backend === 'host_account' ? 'cloudcode_generate_content' : backend),
          ...(genRes?.strictIsolated ? { strictIsolated: true } : {}),
          ...(genRes?.cooldownActive ? { cooldownActive: true } : {}),
          requestCount: genRes?.attempted === false ? 0 : (genRes?.strictIsolated ? (genRes.attempted ? 1 : 0) : 1),
          latencyMs: genRes?.latencyMs || 0
        };
      }
      const cleaned = sanitizeInlineContinuation(genRes.rawText, rawPrefix);
      const finalRes = {
        ok: true,
        abstained: !cleaned,
        suggestion: cleaned,
        rawText: genRes.rawText,
        reason: cleaned ? 'predicted' : 'filtered_or_abstained',
        cascadeId: ctx.cascadeId,
        turnId: ctx.turnId,
        mode: 'inline',
        model: genRes.model || options.model || DEFAULT_PREDICTION_MODEL,
        transport: genRes.transport || 'cloudcode_generate_content',
        cloudCodeError: genRes.cloudCodeError || null,
        ...(genRes.externalError ? { externalError: genRes.externalError } : {}),
        authRefreshed: Boolean(genRes.authRefreshed),
        requestCount: 1,
        latencyMs: genRes.latencyMs || 0,
        usage: genRes.usage || null
      };
      if (useCache) writeNextPromptLru(cacheKey, finalRes, options);
      return finalRes;
    };

    const inlinePromise = executeInline();
    if (options.bypassSingleFlight !== true) inFlightPredictionMap.set(cacheKey, inlinePromise);
    try {
      return await inlinePromise;
    } finally {
      if (inFlightPredictionMap.get(cacheKey) === inlinePromise) {
        inFlightPredictionMap.delete(cacheKey);
      }
    }
  }

  const pre = shouldPreAbstain(ctx);
  if (pre.abstain) {
    return {
      ok: true,
      abstained: true,
      suggestion: '',
      reason: pre.reason,
      cascadeId: ctx.cascadeId,
      turnId: ctx.turnId,
      requestCount: 0,
      transport: 'pre_abstain'
    };
  }

  const mode = options.mode === 'baseline' ? 'baseline' : 'enhanced';
  const cacheKey = buildNextPromptCacheKey(ctx, mode, options);
  const useCache = options.bypassCache !== true && options.noCache !== true;
  if (useCache) {
    const cached = readNextPromptLru(cacheKey, options.nowMs);
    if (cached) {
      predictionCacheHits += 1;
      return {
        ...cached,
        cascadeId: ctx.cascadeId,
        turnId: ctx.turnId,
        cacheHit: true,
        singleFlightHit: false,
        requestCount: 0,
        latencyMs: 0
      };
    }
  }
  if (options.bypassSingleFlight !== true && inFlightPredictionMap.has(cacheKey)) {
    predictionSingleFlightHits += 1;
    const sharedRes = await inFlightPredictionMap.get(cacheKey);
    return {
      ...sharedRes,
      cascadeId: ctx.cascadeId,
      turnId: ctx.turnId,
      deduped: true,
      singleFlightHit: true,
      requestCount: 0
    };
  }

  const prompts = buildPredictionPrompts(ctx, mode);

  const executePredict = async () => {
    const genRes = await dispatchPredictionGeneration(prompts, ctx, { ...options, mode });

    if (!genRes || !genRes.ok) {
      return {
        ok: false,
        abstained: true,
        suggestion: '',
        reason: genRes?.error || 'prediction_unavailable',
        cascadeId: ctx.cascadeId,
        turnId: ctx.turnId,
        model: genRes?.model || (genRes?.strictIsolated ? '' : (options.model || DEFAULT_PREDICTION_MODEL)),
        transport: genRes?.transport || (backend === 'host_account' ? 'cloudcode_generate_content' : backend),
        ...(genRes?.strictIsolated ? { strictIsolated: true } : {}),
        ...(genRes?.cooldownActive ? { cooldownActive: true } : {}),
        requestCount: genRes?.attempted === false ? 0 : (genRes?.strictIsolated ? (genRes.attempted ? 1 : 0) : 1),
        latencyMs: genRes?.latencyMs || 0
      };
    }

    const cleaned = sanitizeAndValidateSuggestion(genRes.rawText, ctx);
    const finalRes = {
      ok: true,
      abstained: !cleaned,
      suggestion: cleaned,
      rawText: genRes.rawText,
      reason: cleaned ? 'predicted' : 'filtered_or_abstained',
      cascadeId: ctx.cascadeId,
      turnId: ctx.turnId,
      model: genRes.model || options.model || DEFAULT_PREDICTION_MODEL,
      transport: genRes.transport || 'cloudcode_generate_content',
      cloudCodeError: genRes.cloudCodeError || null,
      ...(genRes.externalError ? { externalError: genRes.externalError } : {}),
      authRefreshed: Boolean(genRes.authRefreshed),
      assistantChars: ctx.lastAssistantText ? ctx.lastAssistantText.length : 0,
      requestCount: 1,
      latencyMs: genRes.latencyMs || 0,
      usage: genRes.usage || null
    };
    if (useCache) writeNextPromptLru(cacheKey, finalRes, options);
    return finalRes;
  };

  const predictPromise = executePredict();
  if (options.bypassSingleFlight !== true) inFlightPredictionMap.set(cacheKey, predictPromise);
  try {
    return await predictPromise;
  } finally {
    if (inFlightPredictionMap.get(cacheKey) === predictPromise) {
      inFlightPredictionMap.delete(cacheKey);
    }
  }
}

function resetCloudCodeCooldownForTest() { cloudCodeCooldownUntil = 0; }

module.exports = {
  VALID_PREDICT_BACKENDS,
  DEFAULT_PREDICTION_MODEL,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_EXTERNAL_TIMEOUT_MS,
  CLOUDCODE_COOLDOWN_MS,
  DEFAULT_CACHE_MAX_ENTRIES,
  DEFAULT_CACHE_TTL_MS,
  ASSISTANT_PERSONA_LEAK_RE,
  resetCloudCodeCooldownForTest,
  resetNextPromptCacheForTest,
  getNextPromptCacheStats,
  computeNextPromptContextHash,
  buildNextPromptCacheKey,
  buildGeminiGenerateContentUrl,
  extractExternalPredictionText,
  persistRefreshedAccountToken,
  redactPredictionText,
  truncateKeepHeadAndTail,
  truncateKeepTail,
  parseTaskChecklist,
  readTaskChecklistForSession,
  detectDominantLanguage,
  extractTurnsFromRawSteps,
  buildPredictionContext,
  shouldPreAbstain,
  buildPredictionPrompts,
  buildInlineContinuationPrompts,
  sanitizeAndValidateSuggestion,
  sanitizeInlineContinuation,
  resolveExternalModelProviderCandidate,
  resolveCustomEndpointCandidate,
  isAllowedExternalUrl,
  callExternalPrediction,
  callCloudCodeGenerateContent,
  callControlledGetModelResponseFallback,
  predictNextPromptAsync
};
